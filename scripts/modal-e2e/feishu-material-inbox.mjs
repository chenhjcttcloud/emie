import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

// Run against the isolated RANDOM_PORT Spring integration test; all business requests are real.
const baseURL = new URL(process.env.EMIE_INBOX_E2E_BASE_URL || '');
assert.ok(['127.0.0.1', 'localhost'].includes(baseURL.hostname)
  && baseURL.protocol === 'http:' && !baseURL.username && !baseURL.password,
'Material inbox browser smoke requires a local HTTP test server');
const token = process.env.EMIE_INBOX_E2E_TOKEN;
const materialId = process.env.EMIE_INBOX_E2E_MATERIAL_ID;
const title = process.env.EMIE_INBOX_E2E_MATERIAL_TITLE;
const author = process.env.EMIE_INBOX_E2E_AUTHOR;
const expectedImages = Number(process.env.EMIE_INBOX_E2E_EXPECTED_IMAGES || '2');
const screenshot = path.resolve(process.env.EMIE_INBOX_E2E_SCREENSHOT || 'test-results/feishu-material-inbox.png');
assert.ok(token && /^\d+$/.test(materialId) && title && author, 'Synthetic integration fixture is incomplete');
assert.ok(Number.isInteger(expectedImages) && expectedImages >= 1 && expectedImages <= 5);
const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
let executablePath = process.env.CHROME_BIN;
if (!executablePath) {
  try { await fs.access(macChrome); executablePath = macChrome; } catch { /* Use installed Playwright Chromium. */ }
}
const browser = await chromium.launch({ headless: true, executablePath });
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1380, height: 960 } });
  await context.route('**/*', route => {
    const destination = new URL(route.request().url());
    return destination.origin === baseURL.origin || ['data:', 'blob:'].includes(destination.protocol)
      ? route.continue() : route.abort();
  });
  await context.addInitScript(syntheticToken => {
    localStorage.setItem('design_pm_token', syntheticToken);
    localStorage.setItem('design_pm_lastView', 'materials');
  }, token);
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  const materialsResponse = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/materials' && response.status() === 200);
  const entry = await page.goto(baseURL.href, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  assert.ok(entry.ok(), 'Actual Spring static entry must load');
  await page.waitForSelector('html[data-app-ready="authenticated"]', { timeout: 30_000 });
  const listing = await (await materialsResponse).json();
  assert.equal(listing.filter(material => String(material.id) === materialId).length, 1);
  const card = page.locator(`.material-card[data-material-id="${materialId}"]`);
  await card.waitFor({ state: 'visible', timeout: 20_000 });
  assert.ok((await card.innerText()).includes(title), 'Saved title should render in the material card');
  assert.ok((await card.innerText()).includes(author), 'Mapped sender should render as the material author');
  await page.waitForFunction(id => {
    const element = document.querySelector(`.material-card[data-material-id="${id}"] .material-cover img`);
    return element?.complete && element.naturalWidth === 640 && element.naturalHeight === 400;
  }, materialId, { timeout: 20_000 });
  await fs.mkdir(path.dirname(screenshot), { recursive: true });
  const screenshotName = path.parse(screenshot);
  await page.screenshot({
    path: path.join(screenshotName.dir, `${screenshotName.name}-list${screenshotName.ext}`),
    fullPage: true, animations: 'disabled',
  });
  await card.click();
  const modal = page.locator('#materialDetailModal');
  await modal.waitFor({ state: 'visible' });
  assert.ok((await modal.innerText()).includes(author));
  const images = modal.locator('.material-reference-images img');
  assert.equal(await images.count(), expectedImages, 'Collected photos must appear in one material detail');
  await images.first().waitFor({ state: 'visible' });
  // A data-URI placeholder is a valid 1px image; require the actual fixture dimensions.
  await page.waitForFunction(expected => {
    const elements = [...document.querySelectorAll('#materialDetailModal .material-reference-images img')];
    return elements.length === expected && elements.every(element =>
      element.complete && element.naturalWidth === 640 && element.naturalHeight === 400);
  }, expectedImages, { timeout: 20_000 });
  await modal.evaluate(async element => {
    // Wait only for finite entry effects; unrelated infinite spinners must not block evidence capture.
    const entryEffects = element.getAnimations({ subtree: true }).filter(animation =>
      Number.isFinite(animation.effect?.getComputedTiming().endTime));
    await Promise.all(entryEffects.map(animation => animation.finished.catch(() => {})));
    await document.fonts.ready;
  });
  assert.deepEqual(errors, [], 'Actual page should not throw JavaScript errors');
  await page.screenshot({ path: screenshot, fullPage: true, animations: 'disabled' });
  console.log(`feishu_material_inbox_browser=ok real_material_api=true real_image_download=true images=${expectedImages}`);
} finally {
  await browser.close();
}
