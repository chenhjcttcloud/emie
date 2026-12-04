import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { runRegressions, SUITES } from './run-regressions.mjs';

const RUNTIME = { node: process.version, playwright: 'fixture', chromeVersion: 'fixture Chrome 1' };
const FAKE_SUITE = `
import fs from 'node:fs';
import path from 'node:path';
const root = process.env.RUNNER_FIXTURE;
const name = path.basename(process.argv[1]);
const settings = JSON.parse(fs.readFileSync(path.join(root, '.codex-build/control.json'), 'utf8'));
const events = path.join(root, '.codex-build/events.jsonl');
fs.appendFileSync(events, JSON.stringify({ name, event: 'start', pid: process.pid }) + '\\n');
console.log('fixture output ' + name);
if (settings.mutate === name) fs.appendFileSync(path.join(root, 'src/example.js'), 'changed');
await new Promise(resolve => setTimeout(resolve, settings.delay ?? 35));
fs.appendFileSync(events, JSON.stringify({ name, event: 'end', pid: process.pid }) + '\\n');
process.exitCode = settings.fail === name ? 7 : 0;
`;

async function fixture(t, settings = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'emie-regression-runner-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const directory = path.join(root, 'scripts/modal-e2e');
  await fs.mkdir(directory, { recursive: true });
  await fs.mkdir(path.join(root, 'src'));
  await fs.mkdir(path.join(root, 'target'));
  await fs.mkdir(path.join(root, '.codex-build'));
  await fs.writeFile(path.join(root, 'src/example.js'), 'fixture source');
  await fs.writeFile(path.join(root, 'target/design-pm-1.0.0.jar'), 'fixture jar');
  await fs.writeFile(path.join(directory, 'package-lock.json'), '{"fixture":true}');
  for (const suite of SUITES) await fs.writeFile(path.join(directory, suite), FAKE_SUITE);
  const control = path.join(root, '.codex-build/control.json');
  await fs.writeFile(control, JSON.stringify(settings));
  const receipt = path.join(root, '.codex-build/browser-regressions.json');
  const jarSha = createHash('sha256').update('fixture jar').digest('hex');
  const environment = { ...process.env, RUNNER_FIXTURE: root };
  const output = [];
  return { root, directory, receipt, jarSha, environment, output,
    configure: value => fs.writeFile(control, JSON.stringify(value)),
    async events() {
      try { return (await fs.readFile(path.join(root, '.codex-build/events.jsonl'), 'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse); }
      catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    },
    run: options => runRegressions({ root, environment, runtimeInfo: RUNTIME, output: value => output.push(value), ...options }),
  };
}

test('all configured suites run with bounded parallelism and grouped output', async t => {
  const f = await fixture(t, { delay: 80 });
  const result = await f.run();
  assert.equal(result.success, true);
  const events = await f.events();
  let active = 0, maximum = 0;
  for (const event of events) {
    active += event.event === 'start' ? 1 : -1;
    maximum = Math.max(maximum, active);
  }
  assert.equal(active, 0);
  assert.equal(maximum, 2);
  assert.deepEqual(events.filter(event => event.event === 'start').map(event => event.name).sort(), [...SUITES].sort());
  assert.equal(f.output.filter(chunk => chunk.includes('duration_seconds=')).length, SUITES.length);
  assert.ok(f.output.filter(chunk => chunk.includes('duration_seconds=')).every(chunk => chunk.includes('fixture output')));
});

test('a failed suite does not skip remaining suites or create a successful receipt', async t => {
  const f = await fixture(t, { fail: SUITES[0] });
  const result = await f.run();
  assert.equal(result.success, false);
  assert.equal(result.results.length, SUITES.length);
  assert.equal(result.results.filter(result => result.code === 7).length, 1);
  await assert.rejects(fs.access(f.receipt));
});

test('explicit concurrency one and three stay within their requested limits', async t => {
  for (const jobs of [1, 3]) {
    const f = await fixture(t, { delay: 80 });
    assert.equal((await f.run({ jobs })).success, true);
    let active = 0, maximum = 0;
    for (const event of await f.events()) {
      active += event.event === 'start' ? 1 : -1;
      maximum = Math.max(maximum, active);
    }
    assert.equal(maximum, jobs);
    assert.equal(active, 0);
  }
});

test('suite timeout fails the run while other suites still execute', async t => {
  const f = await fixture(t, { delay: 250 });
  const result = await f.run({ timeoutMs: 80 });
  assert.equal(result.success, false);
  assert.equal(result.results.length, SUITES.length);
  assert.ok(result.results.some(result => result.timedOut));
  for (const event of (await f.events()).filter(event => event.event === 'start')) {
    assert.throws(() => process.kill(event.pid, 0), /ESRCH/);
  }
  await assert.rejects(fs.access(f.receipt));
});

test('default invocation always executes even with a valid previous receipt', async t => {
  const f = await fixture(t);
  assert.equal((await f.run()).success, true);
  assert.equal((await f.run()).reused, false);
  assert.equal((await f.events()).filter(event => event.event === 'start').length, SUITES.length * 2);
});

test('explicit verified reuse skips all configured suites and states that results were reused', async t => {
  const f = await fixture(t);
  await f.run();
  const result = await f.run({ reuseVerified: true, expectedJarSha: f.jarSha });
  assert.equal(result.success, true);
  assert.equal(result.reused, true);
  assert.equal((await f.events()).length, SUITES.length * 2);
  assert.equal(f.output.filter(chunk => chunk.includes('reused（')).length, SUITES.length);
});

test('changed source, suite, dependency lock, runtime, UI environment and target require a real run', async t => {
  const f = await fixture(t);
  await f.run();
  const options = { reuseVerified: true, expectedJarSha: f.jarSha };
  for (const file of ['src/example.js', 'scripts/modal-e2e/modal-regression.mjs', 'scripts/modal-e2e/package-lock.json']) {
    await fs.appendFile(path.join(f.root, file), '\n');
    assert.equal((await f.run(options)).reused, false, file);
  }
  assert.equal((await f.run({ ...options, runtimeInfo: { ...RUNTIME, chromeVersion: 'changed Chrome' } })).reused, false);
  assert.equal((await f.run({ ...options, environment: { ...f.environment, MODAL_E2E_REPEAT: '2' } })).reused, false);
  assert.equal((await f.run({ ...options, environment: { ...f.environment, EMIE_BASE_URL: 'http://localhost:8080' } })).reused, false);
});

test('test results and installed dependency caches do not change source fingerprint', async t => {
  const f = await fixture(t);
  await f.run();
  for (const name of ['test-results/output.png', 'node_modules/package/cache.txt']) {
    const file = path.join(f.directory, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, 'generated data');
  }
  const result = await f.run({ reuseVerified: true, expectedJarSha: f.jarSha });
  assert.equal(result.reused, true);
});

test('expired, future, malformed and failed receipts cannot be reused', async t => {
  const f = await fixture(t);
  await f.run();
  const options = { reuseVerified: true, expectedJarSha: f.jarSha };
  for (const modify of [
    receipt => { receipt.createdAt -= 24 * 60 * 60 * 1000 + 1; },
    receipt => { receipt.createdAt += 60_000; },
    receipt => { receipt.results[0].code = 1; },
    receipt => { receipt.signature = 'tampered'; },
  ]) {
    const receipt = JSON.parse(await fs.readFile(f.receipt, 'utf8'));
    modify(receipt);
    await fs.writeFile(f.receipt, JSON.stringify(receipt));
    assert.equal((await f.run(options)).reused, false);
  }
  await fs.writeFile(f.receipt, '{malformed');
  assert.equal((await f.run(options)).reused, false);
});

test('JAR mismatch rejects reuse before any child executes', async t => {
  const f = await fixture(t);
  await f.run();
  await fs.writeFile(path.join(f.root, 'target/design-pm-1.0.0.jar'), 'tampered jar');
  await assert.rejects(f.run({ reuseVerified: true, expectedJarSha: f.jarSha }), /JAR/);
  assert.equal((await f.events()).length, SUITES.length * 2);
});

test('failure invalidates a previous success receipt', async t => {
  const f = await fixture(t);
  await f.run();
  await f.configure({ fail: SUITES[2] });
  assert.equal((await f.run()).success, false);
  await assert.rejects(fs.access(f.receipt));
  await f.configure({});
  assert.equal((await f.run({ reuseVerified: true, expectedJarSha: f.jarSha })).reused, false);
});

test('source changes during a run prevent success and receipt signing', async t => {
  const f = await fixture(t, { mutate: SUITES[0] });
  assert.equal((await f.run()).success, false);
  await assert.rejects(fs.access(f.receipt));
});

test('unavailable runtime versions cause real execution and disable receipt signing', async t => {
  const f = await fixture(t);
  await f.run();
  const result = await f.run({ reuseVerified: true, expectedJarSha: f.jarSha, runtimeInfo: null });
  assert.equal(result.reused, false);
  assert.equal(result.success, true);
  await assert.rejects(fs.access(f.receipt));
});

test('invalid concurrency and incomplete reuse requests are rejected', async t => {
  const f = await fixture(t);
  for (const jobs of [0, 4, 1.5]) await assert.rejects(f.run({ jobs }), /jobs/);
  await assert.rejects(f.run({ reuseVerified: true }), /expected-jar-sha/);
  await assert.rejects(f.run({ reuseVerified: true, expectedJarSha: 'invalid' }), /格式/);
});

test('termination cleans up active suite children and fails the overall run', async t => {
  const f = await fixture(t, { delay: 30_000 });
  const runnerUrl = new URL('./run-regressions.mjs', import.meta.url).href;
  const harness = path.join(f.root, '.codex-build/signal-harness.mjs');
  await fs.writeFile(harness, `import { runRegressions } from ${JSON.stringify(runnerUrl)};
const result = await runRegressions({ root: ${JSON.stringify(f.root)}, runtimeInfo: ${JSON.stringify(RUNTIME)}, environment: process.env });
process.exitCode = result.success ? 0 : 1;`);
  const child = spawn(process.execPath, [harness], { env: f.environment, stdio: ['ignore', 'pipe', 'pipe'] });
  const closed = new Promise(resolve => child.on('close', (code, signal) => resolve({ code, signal })));
  let events;
  for (let attempt = 0; attempt < 100; attempt++) {
    events = await f.events();
    if (events.filter(event => event.event === 'start').length === 2) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(events.filter(event => event.event === 'start').length, 2);
  child.kill('SIGTERM');
  const result = await closed;
  assert.equal(result.code, 1);
  for (const event of events.filter(event => event.event === 'start')) {
    assert.throws(() => process.kill(event.pid, 0), /ESRCH/);
  }
  await assert.rejects(fs.access(f.receipt));
});
