import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

export const SUITES = Object.freeze([
  'modal-regression.mjs', 'task-recommendations.mjs', 'business-assistant.mjs',
  'sync-permissions.mjs', 'point-logs.mjs', 'delivery-points.mjs', 'delivery-corrections.mjs',
  'planner-collaboration.mjs', 'monthly-point-reconciliation.mjs',
  'planner-points.mjs', 'task-withdrawal.mjs',
]);
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const INPUTS = ['src', 'pom.xml', 'mvnw', '.mvn', 'db', 'scripts'];
const CACHE_DIRECTORIES = new Set(['node_modules', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.cache']);
const UI_ENVIRONMENT = ['EMIE_BASE_URL', 'CHROME_BIN', 'EMIE_E2E_LOCAL_STATIC', 'MODAL_E2E_REPEAT',
  'MODAL_E2E_ARTIFACTS', 'EMIE_RECOMMENDATION_SCREENSHOT', 'NODE_OPTIONS', 'NODE_PATH',
  'TZ', 'LANG', 'LC_ALL', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY'];
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const runFile = promisify(execFile);

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

async function fileHash(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function sourceHash(root) {
  const hash = createHash('sha256');
  async function visit(relative) {
    const name = path.basename(relative);
    if (relative === 'scripts/modal-e2e/test-results' || CACHE_DIRECTORIES.has(name)
        || name === '.DS_Store' || /\.py[co]$/.test(name)) return;
    hash.update(relative + '\0');
    const file = path.join(root, relative);
    let info;
    try { info = await fs.lstat(file); }
    catch (error) { if (error.code === 'ENOENT') { hash.update('missing\0'); return; } throw error; }
    if (info.isSymbolicLink()) throw new Error('回归输入包含不支持的源码符号链接');
    if (info.isDirectory()) {
      hash.update('directory\0');
      for (const child of (await fs.readdir(file)).sort()) await visit(relative + '/' + child);
    } else if (info.isFile()) {
      hash.update(String(info.mode & 0o777) + '\0' + await fileHash(file) + '\0');
    } else throw new Error('回归输入包含不支持的文件类型');
  }
  for (const input of INPUTS) await visit(input);
  return hash.digest('hex');
}

async function runtimeVersions(root, environment) {
  try {
    const require = createRequire(path.join(root, 'scripts/modal-e2e/package.json'));
    const playwright = require('playwright');
    const playwrightVersion = require('playwright/package.json').version;
    const coreVersion = require('playwright-core/package.json').version;
    let chromePath = environment.CHROME_BIN;
    if (!chromePath) {
      const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
      try { await fs.access(macChrome); chromePath = macChrome; }
      catch { chromePath = playwright.chromium.executablePath(); }
    }
    const { stdout, stderr } = await runFile(chromePath, ['--version'], {
      env: environment, timeout: 10_000, maxBuffer: 64 * 1024,
    });
    const chromeVersion = (stdout + stderr).match(/(?:Google Chrome|Chromium|Chrome for Testing)\s+\d[^\r\n]*/)?.[0];
    if (!chromeVersion) return null;
    return { node: process.version, executable: process.execPath, platform: process.platform, arch: process.arch,
      playwright: playwrightVersion, playwrightCore: coreVersion, chromePath: await fs.realpath(chromePath), chromeVersion };
  } catch { return null; }
}

async function snapshot(root, environment, runtime, expectedJarSha) {
  let jarSha = null;
  try { jarSha = await fileHash(path.join(root, 'target/design-pm-1.0.0.jar')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (expectedJarSha && jarSha !== expectedJarSha) throw new Error('当前 JAR 校验值与预期不一致');
  const baseURL = new URL(environment.EMIE_BASE_URL || 'http://127.0.0.1:8080');
  if (!['127.0.0.1', 'localhost'].includes(baseURL.hostname) || baseURL.username || baseURL.password) {
    throw new Error('模拟回归仅允许本机测试地址');
  }
  const inputs = {
    source: await sourceHash(root), jarSha, runtime,
    environment: UI_ENVIRONMENT.map(name => [name, environment[name] ?? null]),
    target: baseURL.href, suites: SUITES,
  };
  return { signature: digest(JSON.stringify(inputs)), cacheable: Boolean(runtime && jarSha), jarSha };
}

async function cachedReceipt(receiptPath, signature, now) {
  try {
    const receipt = JSON.parse(await fs.readFile(receiptPath, 'utf8'));
    const age = now - receipt.createdAt;
    if (receipt.schema !== 1 || receipt.signature !== signature || !Number.isFinite(age) || age < 0 || age >= MAX_AGE_MS
        || !Array.isArray(receipt.results) || receipt.results.length !== SUITES.length) return null;
    if (!SUITES.every((suite, index) => receipt.results[index].suite === suite && receipt.results[index].code === 0
        && receipt.results[index].timedOut === false && receipt.results[index].cancelled === false)) return null;
    return receipt;
  } catch { return null; }
}

async function writeReceipt(receiptPath, receipt) {
  const temporary = receiptPath + '.' + process.pid + '.' + Date.now() + '.tmp';
  try {
    await fs.writeFile(temporary, JSON.stringify(receipt), { mode: 0o600, flag: 'wx' });
    await fs.rename(temporary, receiptPath);
  } finally { await fs.rm(temporary, { force: true }); }
}

function stopChild(child, signal = 'SIGTERM') {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  try {
    if (process.platform !== 'win32') process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch (error) { if (error.code !== 'ESRCH') child.kill(signal); }
}

async function executeSuite(suite, directory, environment, timeoutMs, children, isCancelled) {
  const started = performance.now();
  return new Promise(resolve => {
    const child = spawn(process.execPath, [suite], {
      cwd: directory, env: environment, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'],
    });
    children.add(child);
    const chunks = [];
    let length = 0, timedOut = false, overflow = false, spawnError = false, killTimer;
    function terminate() {
      stopChild(child);
      killTimer ??= setTimeout(() => stopChild(child, 'SIGKILL'), 3000);
    }
    function collect(chunk) {
      length += chunk.length;
      if (length <= MAX_OUTPUT_BYTES) chunks.push(chunk);
      else if (!overflow) { overflow = true; terminate(); }
    }
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', () => { spawnError = true; });
    const timer = setTimeout(() => { timedOut = true; terminate(); }, timeoutMs);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      children.delete(child);
      resolve({ suite, code: spawnError || overflow || code === null ? 1 : code, signal, timedOut,
        cancelled: isCancelled(), durationMs: Math.round(performance.now() - started),
        output: Buffer.concat(chunks).toString('utf8'), outputOverflow: overflow });
    });
  });
}

export async function runRegressions({ root = ROOT, jobs = 2, reuseVerified = false, expectedJarSha,
  timeoutMs = 180_000, environment = process.env, runtimeInfo, output = value => process.stdout.write(value), now = Date.now } = {}) {
  if (![1, 2, 3].includes(jobs)) throw new Error('--jobs 仅支持 1、2 或 3');
  if (expectedJarSha && !/^[0-9a-f]{64}$/i.test(expectedJarSha)) throw new Error('预期 JAR 校验值格式无效');
  if (reuseVerified && !expectedJarSha) throw new Error('--reuse-verified 必须同时提供 --expected-jar-sha');
  expectedJarSha = expectedJarSha?.toLowerCase();
  root = path.resolve(root);
  const directory = path.join(root, 'scripts/modal-e2e');
  const receiptPath = path.join(root, '.codex-build/browser-regressions.json');
  await fs.mkdir(path.dirname(receiptPath), { recursive: true });
  const runtime = runtimeInfo === undefined ? await runtimeVersions(root, environment) : runtimeInfo;
  const before = await snapshot(root, environment, runtime, expectedJarSha);
  if (reuseVerified && before.cacheable) {
    const receipt = await cachedReceipt(receiptPath, before.signature, now());
    if (receipt && before.signature === (await snapshot(root, environment, runtime, expectedJarSha)).signature) {
      for (const suite of SUITES) output(`[${suite}] reused（复用此前成功回归）\n`);
      output(`browser_regressions=reused suites=${SUITES.length}\n`);
      return { success: true, reused: true, results: receipt.results };
    }
  }
  await fs.rm(receiptPath, { force: true });
  if (!runtime) output('浏览器版本信息无法核验，本次执行全部回归。\n');
  const children = new Set();
  let next = 0, cancelled = false;
  const results = new Array(SUITES.length);
  const escalationTimers = [];
  function cancel() {
    if (cancelled) return;
    cancelled = true;
    for (const child of children) stopChild(child);
    escalationTimers.push(setTimeout(() => { for (const child of children) stopChild(child, 'SIGKILL'); }, 3000));
  }
  process.on('SIGINT', cancel);
  process.on('SIGTERM', cancel);
  async function worker() {
    while (!cancelled && next < SUITES.length) {
      const index = next++;
      const result = await executeSuite(SUITES[index], directory, environment, timeoutMs, children, () => cancelled);
      results[index] = result;
      const passed = result.code === 0 && !result.timedOut && !result.cancelled;
      output(`[${result.suite}] ${passed ? 'passed' : 'failed'} duration_seconds=${(result.durationMs / 1000).toFixed(3)}${result.timedOut ? ' timeout=true' : ''}\n`
        + result.output + (result.output && !result.output.endsWith('\n') ? '\n' : ''));
    }
  }
  try {
    await Promise.all(Array.from({ length: jobs }, worker));
  } finally {
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
    for (const timer of escalationTimers) clearTimeout(timer);
  }
  const completed = results.filter(Boolean);
  let success = !cancelled && completed.length === SUITES.length
    && completed.every(result => result.code === 0 && !result.timedOut && !result.cancelled);
  const after = await snapshot(root, environment, runtime, expectedJarSha);
  if (before.signature !== after.signature) {
    success = false;
    output('回归期间源码或 JAR 发生变化，验证结果未签收。\n');
  }
  if (success && before.cacheable) {
    const summaries = completed.map(({ output: capturedOutput, ...result }) => result);
    await writeReceipt(receiptPath, { schema: 1, signature: before.signature, createdAt: now(), results: summaries });
  }
  output(`browser_regressions=${success ? 'passed' : 'failed'} suites=${completed.length}/${SUITES.length}\n`);
  return { success, reused: false, results: completed };
}

async function main() {
  const { values } = parseArgs({ options: {
    jobs: { type: 'string', default: '2' }, 'reuse-verified': { type: 'boolean', default: false },
    'expected-jar-sha': { type: 'string' },
  } });
  if (!/^[1-3]$/.test(values.jobs)) throw new Error('--jobs 仅支持 1、2 或 3');
  const result = await runRegressions({ jobs: Number(values.jobs), reuseVerified: values['reuse-verified'], expectedJarSha: values['expected-jar-sha'] });
  process.exitCode = result.success ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error('浏览器回归失败：' + error.message); process.exitCode = 1; });
}
