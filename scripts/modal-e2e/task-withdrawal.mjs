import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const baseURL = process.env.EMIE_BASE_URL || 'http://127.0.0.1:8080';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), '退单模拟回归仅允许本地测试地址');
const screenshot = process.env.EMIE_WITHDRAWAL_SCREENSHOT || '/tmp/emie-task-withdrawal-ui.png';
const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
let executablePath = process.env.CHROME_BIN;
if (!executablePath) { try { await fs.access(macChrome); executablePath = macChrome; } catch { /* use Playwright browser */ } }
const browser = await chromium.launch({ headless: true, executablePath });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const errors = [], networkMutations = [];
page.on('pageerror', error => errors.push(error.message));

// All API traffic stays in this browser context; no business records are read or changed.
await page.route('**/api/**', async route => {
  const request = route.request();
  if (request.method() !== 'GET') networkMutations.push(`${request.method()} ${new URL(request.url()).pathname}`);
  return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
});
if (process.env.EMIE_E2E_LOCAL_STATIC === '1') {
  for (const [pattern, directory, contentType] of [['**/js/*.js*', 'js', 'text/javascript'], ['**/css/*.css*', 'css', 'text/css']]) {
    await page.route(pattern, async route => {
      const name = path.basename(new URL(route.request().url()).pathname);
      await route.fulfill({ contentType, body: await fs.readFile(new URL(`../../src/main/resources/static/${directory}/${name}`, import.meta.url), 'utf8') });
    });
  }
  await page.route(baseURL + '/', async route => route.fulfill({
    contentType: 'text/html', body: await fs.readFile(new URL('../../src/main/resources/static/index.html', import.meta.url), 'utf8'),
  }));
}

const withdrawSelector = '[data-emie-action="click:designer-withdraw"]';
async function resetFixture() {
  await page.evaluate(() => {
    const e = window.EMIE, f = window.withdrawalFixture;
    e.state.currentRole = 'designer';
    e.state.currentUserId = '12345';
    e.state.authUser = { userId: '12345', name: 'UI模拟设计师', role: 'designer' };
    f.permission = true; f.confirm = true; f.failPost = false;
    f.posts = []; f.refreshes = []; f.alerts = []; f.confirms = [];
    f.task = structuredClone(f.originalTask);
    e.dashboardState.designerTasksReadOnly = false;
    e.dashboardState.designerTaskCache = [f.task];
    e.projectState.currentProjectDetail = { ...f.project, tasks: [f.task] };
  });
}

async function openDetail(kind) {
  await page.evaluate(kind => {
    const e = window.EMIE, f = window.withdrawalFixture;
    if (kind === 'published') e.actions.openPublishedSubTaskDetail(f.task.id);
    else e.actions.openProjectSubTaskDetail(null, f.task.id);
  }, kind);
  const detail = page.locator(kind === 'published' ? '#publishedSubTaskDetailModal' : '#projectSubTaskDetailModal');
  await detail.waitFor({ state: 'visible' });
  assert.equal(await detail.locator(withdrawSelector).count(), 1, `${kind} 详情应提供退单入口`);
  return detail;
}

try {
  await page.goto(baseURL, { waitUntil: 'domcontentloaded' });
  await page.locator('html[data-app-ready]').waitFor({ timeout: 20_000 });
  await page.waitForFunction(() => window.EMIE?.actions?.renderDesignerTaskCards
    && window.EMIE?.actions?.loadDashboardExecutionTasks
    && window.EMIE?.actions?.renderSubTaskCard
    && window.EMIE?.actions?.renderSubTaskDetailBody
    && window.EMIE?.actions?.canWithdrawAcceptedTask);
  await page.evaluate(() => {
    const e = window.EMIE;
    document.getElementById('loginPage').style.display = 'none';
    document.getElementById('appContainer').style.display = '';
    document.getElementById('mainContent').innerHTML = '<h1>UI 模拟 · 设计师退单</h1><p>全部接口已截获；不读取、不写入真实任务。</p><div id="withdrawalCards"></div><div class="dashboard-task-zone"><div class="dashboard-zone-heading">工作台子任务</div><div id="dashboardExecutionTasks"></div></div><div id="withdrawalProjectCard"></div><div id="withdrawalDetailBody"></div>';
    const task = {
      id: 97301, projectId: 97401, name: 'UI模拟 · 设计送审', projectName: 'UI模拟 · 泳池加湿器',
      projectType: 'regular', projectStatus: 'in_progress', workflowStage: 'design_review',
      status: 'accepted', assigneeRole: 'designer', designerId: '12345', designerName: 'UI模拟设计师',
      relation: 'assignee', publisherName: 'UI模拟企划', plannerId: 'ui-planner',
      createdAt: '2026-11-01T09:00:00', plannedDate: '2026-12-20',
      details: '核对退单入口与确认流程。', rejectionRecords: [], deliveryVersions: [],
      referenceImagesJson: '[]', attachmentsJson: '[]', pointRuleCode: 'A1', basePointSnapshot: 15,
    };
    const f = window.withdrawalFixture = {
      originalTask: task, task, permission: true, confirm: true, failPost: false,
      posts: [], refreshes: [], alerts: [], confirms: [], gets: [],
      project: { id: task.projectId, name: task.projectName, type: 'regular', status: 'in_progress', plannerId: 'ui-planner' },
    };
    e.actions.hasPermission = permission => permission !== 'subtask.accept' || f.permission;
    e.actions.apiGet = async url => {
      f.gets.push(url);
      if (url === '/projects/my-subtasks') return [f.task];
      throw new Error(`UI模拟禁止访问业务接口：${url}`);
    };
    e.actions.apiPost = async (url, body) => {
      f.posts.push({ url, body });
      if (f.failPost) throw new Error('UI模拟退单失败');
      return { ...f.project, tasks: [] };
    };
    e.actions.refreshAfterMutation = async projectId => { f.refreshes.push(projectId); };
    e.actions.showSystemConfirm = async message => { f.confirms.push(message); return f.confirm; };
    e.actions.showSystemAlert = message => { f.alerts.push(message); };
  });

  const variants = [
    { name: '本人已接单', patch: {}, expected: 1 },
    { name: '负责人ID数字与字符串归一', patch: { designerId: 12345 }, expected: 1 },
    { name: '其他负责人', patch: { designerId: 'another-designer' }, expected: 0 },
    { name: '没有接单权限', patch: {}, permission: false, expected: 0 },
    { name: '待接单', patch: { status: 'pending' }, expected: 0 },
    { name: '已经交付', patch: { status: 'delivered' }, expected: 0 },
    { name: '修改后待重新交付', patch: { pendingChangeBonusRequestId: 'change-request' }, expected: 0 },
    { name: '驳回后返工', patch: { rejectionRecords: [{ attemptNo: 1, cancelled: false, reason: '调整设计' }] }, expected: 0 },
    { name: '已取消的驳回不阻止退单', patch: { rejectionRecords: [{ attemptNo: 1, cancelled: true }] }, expected: 1 },
  ];
  for (const variant of variants) {
    await resetFixture();
    const counts = await page.evaluate(async ({ patch, permission }) => {
      const e = window.EMIE, f = window.withdrawalFixture;
      Object.assign(f.task, patch); f.permission = permission !== false;
      document.getElementById('withdrawalCards').innerHTML = e.actions.renderDesignerTaskCards([f.task]);
      document.getElementById('withdrawalProjectCard').innerHTML = e.actions.renderSubTaskCard({ ...f.project, tasks: [f.task] }, f.task, 0);
      document.getElementById('withdrawalDetailBody').innerHTML = e.actions.renderSubTaskDetailBody(f.task);
      await e.actions.loadDashboardExecutionTasks(e.state.currentUserId, 'designer');
      const selector = '[data-emie-action="click:designer-withdraw"]';
      return Object.fromEntries(['withdrawalCards', 'dashboardExecutionTasks', 'withdrawalProjectCard', 'withdrawalDetailBody']
        .map(id => [id, document.getElementById(id).querySelectorAll(selector).length]));
    }, variant);
    for (const [entry, count] of Object.entries(counts)) assert.equal(count, variant.expected, `${variant.name} / ${entry}`);
  }

  await resetFixture();
  const readOnly = await page.evaluate(() => {
    const e = window.EMIE, task = window.withdrawalFixture.task;
    const count = html => {
      const element = document.createElement('div'); element.innerHTML = html;
      return element.querySelectorAll('[data-emie-action="click:designer-withdraw"]').length;
    };
    return {
      cards: count(e.actions.renderDesignerTaskCards([task], true)),
      detail: count(e.actions.renderSubTaskDetailBody(task, { readOnly: true })),
      allowed: e.actions.canWithdrawAcceptedTask(task, { readOnly: true }),
    };
  });
  assert.deepEqual(readOnly, { cards: 0, detail: 0, allowed: false }, '只读页面不提供退单');

  // Cancel leaves the detail open and never submits a mutation.
  let detail = await openDetail('published');
  await page.evaluate(() => { window.withdrawalFixture.confirm = false; });
  await detail.locator(withdrawSelector).click();
  await page.waitForFunction(() => window.withdrawalFixture.confirms.length === 1);
  const confirmationText = await page.evaluate(() => window.withdrawalFixture.confirms[0]);
  assert.match(confirmationText, /确认退单.*任务返回接单市场/);
  assert.doesNotMatch(confirmationText, /扣分|免罚|小时|处罚/);
  assert.equal(await detail.isVisible(), true);
  assert.deepEqual(await page.evaluate(() => [window.withdrawalFixture.posts, window.withdrawalFixture.refreshes]), [[], []]);
  await detail.locator('[data-emie-action="click:designer-detail-close"]').first().click();
  await detail.waitFor({ state: 'detached' });

  // An API failure preserves the detail and its retry action, and reports the failure.
  await resetFixture();
  detail = await openDetail('project');
  await page.evaluate(() => { window.withdrawalFixture.failPost = true; });
  await detail.locator(withdrawSelector).click();
  await page.waitForFunction(() => window.withdrawalFixture.alerts.length === 1);
  assert.equal(await detail.isVisible(), true);
  assert.equal(await detail.locator(withdrawSelector).count(), 1);
  assert.match(await page.evaluate(() => window.withdrawalFixture.alerts[0]), /退单失败.*UI模拟退单失败/);
  assert.deepEqual(await page.evaluate(() => window.withdrawalFixture.refreshes), []);
  await detail.locator('[data-emie-action="click:detail-subtask-close"]').first().click();
  await detail.waitFor({ state: 'detached' });

  // Both detail entry points close only after a successful submission and refresh once.
  for (const kind of ['published', 'project']) {
    await resetFixture();
    detail = await openDetail(kind);
    if (kind === 'published') await page.screenshot({ path: screenshot, fullPage: true, animations: 'disabled' });
    await detail.locator(withdrawSelector).click();
    await detail.waitFor({ state: 'detached' });
    await page.waitForFunction(() => window.withdrawalFixture.refreshes.length === 1);
    const result = await page.evaluate(() => {
      const f = window.withdrawalFixture;
      return { posts: f.posts, refreshes: f.refreshes, alerts: f.alerts, confirms: f.confirms.length };
    });
    assert.deepEqual(result.posts, [{ url: '/projects/97401/tasks/97301/withdraw', body: {} }]);
    assert.deepEqual(result.refreshes, [97401]);
    assert.deepEqual(result.alerts, []);
    assert.equal(result.confirms, 1);
  }
  assert.deepEqual(networkMutations, [], '所有退单提交都由内存模拟接收');
  assert.deepEqual(errors, [], `browser errors: ${errors.join('; ')}`);
  console.log(`task withdrawal browser checks passed: four entry points, permission/status/read-only guards, confirmation, failure retention, and successful close/refresh; screenshot: ${screenshot}`);
} catch (error) {
  await page.screenshot({ path: '/tmp/emie-task-withdrawal-failure.png', fullPage: true }).catch(() => {});
  throw error;
} finally {
  await context.close(); await browser.close();
}
