import { chromium } from 'playwright';

const started = performance.now();
const url = new URL(process.env.EMIE_BASE_URL || 'http://127.0.0.1:8080');
if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.username || url.password) {
  throw new Error('入口检查仅允许本地测试地址');
}
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BIN });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', () => errors.push('页面运行异常'));
  page.on('console', message => {
    if (message.type() === 'error' && /Failed to load module script|SyntaxError|Uncaught/.test(message.text())) {
      errors.push('模块加载异常');
    }
  });
  await page.route('**/api/**', route => route.request().method() === 'GET'
    ? route.continue() : route.abort());
  const response = await page.goto(url.href, { waitUntil: 'load', timeout: 20000 });
  if (!response.ok()) throw new Error('首页 HTTP 检查失败');
  await page.waitForFunction(() => ['login', 'authenticated', 'pending'].includes(
    document.documentElement.dataset.appReady), null, { timeout: 20000 });
  if (errors.length) throw new Error(errors.join('；'));
  console.log(`entry_smoke=ok elapsed_seconds=${((performance.now() - started) / 1000).toFixed(2)}`);
} finally {
  await browser.close();
}
