import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const assets = [
  '/',
  '/css/app.css',
  '/js/bootstrap.js',
  '/js/core-runtime.js',
  '/js/core-auth.js',
  '/js/core-shell.js',
  '/js/dashboard-projects.js',
  '/js/dashboard-designer.js',
  '/js/project-detail.js',
  '/js/project-tasks.js',
  '/js/dashboard-home.js',
  '/js/material-market.js',
  '/js/business-assistant.js',
  '/js/core-identity.js',
  '/js/event-runtime.js',
];
const expected = new Map();
const responses = [];
const observed = new Map();
const contexts = [];
const report = {
  status: 'failed',
  ok: false,
  anonymousLoginReady: false,
  authenticatedStatus: 'not_checked',
  authenticatedDashboardReady: false,
  versionMatches: false,
  assets: {},
  apiGetCount: 0,
  businessWriteAttempted: 0,
  otherWriteAttempted: 0,
  blockedExternalRequests: 0,
  blockedSensitiveReads: 0,
  pageErrorCount: 0,
};
let browser;
let origin;
let insecureTls;
let phase = 'configuration';
const digest = value => createHash('sha256').update(value).digest('hex');
const requireCheck = condition => { if (!condition) throw new Error('verification_failed'); };

async function guardedContext(token) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: insecureTls,
    serviceWorkers: 'block',
    viewport: { width: 1440, height: 1000 },
  });
  contexts.push(context);
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const api = url.pathname.startsWith('/api/');
    if (request.method() !== 'GET') {
      if (api) report.businessWriteAttempted++;
      else report.otherWriteAttempted++;
      await route.abort('blockedbyclient');
      return;
    }
    if (url.origin !== origin) {
      report.blockedExternalRequests++;
      await route.abort('blockedbyclient');
      return;
    }
    if (api && (/^\/api\/assistant(?:\/|$)/.test(url.pathname)
        || /\/(?:chat|analyze|analysis|discover)(?:\/|$)/.test(url.pathname))) {
      report.blockedSensitiveReads++;
      await route.abort('blockedbyclient');
      return;
    }
    if (api) report.apiGetCount++;
    await route.continue();
  });
  await context.addInitScript(({ sessionToken, expectedOrigin }) => {
    if (location.origin !== expectedOrigin) return;
    localStorage.clear();
    if (sessionToken) {
      localStorage.setItem('design_pm_token', sessionToken);
      localStorage.setItem('design_pm_lastView', 'dashboard');
    }
  }, { sessionToken: token || '', expectedOrigin: origin });
  context.on('page', page => {
    page.on('pageerror', () => { report.pageErrorCount++; });
    page.on('response', response => {
      const url = new URL(response.url());
      if (url.origin !== origin || !expected.has(url.pathname)) return;
      const type = response.request().resourceType();
      if (!['document', 'script', 'stylesheet'].includes(type)) return;
      const asset = url.pathname;
      responses.push((async () => {
        const valid = response.ok() && digest(await response.body()) === expected.get(asset);
        observed.set(asset, observed.get(asset) !== false && valid);
      })().catch(() => { observed.set(asset, false); }));
    });
  });
  return context;
}

async function visit(context, ready) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(origin + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForFunction(value => document.documentElement.dataset.appReady === value, ready);
  return page;
}

async function publicVersion(page) {
  return page.evaluate(async () => {
    const response = await fetch('/api/admin/public-config', {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return null;
    const config = await response.json();
    return config['system.version'] || null;
  });
}

try {
  const target = new URL(process.env.EMIE_VERIFY_URL || '');
  const version = process.env.EMIE_VERIFY_VERSION || '';
  const tls = process.env.EMIE_VERIFY_INSECURE_TLS || 'false';
  requireCheck(['https:', 'http:'].includes(target.protocol) && !target.username && !target.password
    && !target.search && !target.hash && target.pathname === '/');
  requireCheck(/^\d+\.\d+\.\d+$/.test(version) && ['true', 'false'].includes(tls));
  origin = target.origin;
  insecureTls = tls === 'true';
  const source = path.resolve(process.env.EMIE_VERIFY_SOURCE_ROOT || repository, 'src/main/resources/static');
  for (const asset of assets) {
    const relative = asset === '/' ? 'index.html' : asset.slice(1);
    expected.set(asset, digest(await fs.readFile(path.join(source, relative))));
  }

  phase = 'browser_launch';
  // Playwright debug logging can include request URLs and session headers.
  delete process.env.DEBUG;
  delete process.env.PWDEBUG;
  const { chromium } = await import('playwright');
  let executablePath = process.env.EMIE_VERIFY_CHROME_BIN || process.env.CHROME_BIN;
  if (!executablePath) {
    const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    try { await fs.access(macChrome); executablePath = macChrome; } catch { /* use an installed Playwright browser */ }
  }
  browser = await chromium.launch({ executablePath, headless: true, timeout: 15000 });

  phase = 'anonymous_login';
  const anonymous = await guardedContext();
  const login = await visit(anonymous, 'login');
  report.anonymousLoginReady = true;
  phase = 'public_version';
  report.versionMatches = await publicVersion(login) === version;
  requireCheck(report.versionMatches);
  await Promise.all(responses);
  await anonymous.close();

  const token = process.env.EMIE_VERIFY_TOKEN || '';
  if (token) {
    phase = 'authenticated_dashboard';
    const authenticated = await guardedContext(token);
    const page = await visit(authenticated, 'authenticated');
    await page.waitForFunction(() => window.EMIE?.state.currentView === 'dashboard'
      && document.querySelector('#mainContent')?.textContent.includes('工作台'));
    await page.waitForFunction(value => document.querySelector('.app-version')?.textContent === 'v' + value, version);
    report.authenticatedDashboardReady = true;
    report.authenticatedStatus = 'passed';
    await Promise.all(responses);
    await authenticated.close();
  } else {
    report.authenticatedStatus = 'skipped_no_session';
    report.limitations = ['authenticated_session_unavailable'];
  }

  phase = 'loaded_assets';
  for (const asset of assets) {
    report.assets[asset] = observed.get(asset) === true;
    requireCheck(report.assets[asset]);
  }
  phase = 'read_only_guards';
  requireCheck(report.businessWriteAttempted === 0 && report.otherWriteAttempted === 0 && report.pageErrorCount === 0);
  report.status = token ? 'passed' : 'limited';
  report.ok = true;
} catch {
  report.failedPhase = phase;
  process.exitCode = 1;
} finally {
  for (const context of contexts) await context.close().catch(() => {});
  if (browser) await browser.close().catch(() => {});
  console.log(JSON.stringify(report));
}
