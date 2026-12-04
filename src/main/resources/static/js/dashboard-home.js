const EMIE = window.EMIE;
const roleLabel = (...args) => EMIE.actions.roleLabel(...args);
const getCurrentUserName = (...args) => EMIE.actions.getCurrentUserName(...args);
const getCurrentUserId = (...args) => EMIE.actions.getCurrentUserId(...args);
const apiGet = (...args) => EMIE.actions.apiGet(...args);
const swrFetch = (...args) => EMIE.actions.swrFetch(...args);
const navigate = (...args) => EMIE.actions.navigate(...args);
const navigateProjectList = (...args) => EMIE.actions.navigateProjectList(...args);
const navigateTaskBucket = (...args) => EMIE.actions.navigateTaskBucket(...args);
const getProjectStatusInfo = (...args) => EMIE.actions.getProjectStatusInfo(...args);
const getTaskStatusInfo = (...args) => EMIE.actions.getTaskStatusInfo(...args);
const formatDate = (...args) => EMIE.actions.formatDate(...args);
const renderScore = (...args) => EMIE.actions.renderScore(...args);
const escHtml = (...args) => EMIE.actions.escHtml(...args);
const displayText = (...args) => EMIE.actions.displayText(...args);
const closeM = (...args) => EMIE.actions.closeM(...args);
const openProjectDetail = (...args) => EMIE.actions.openProjectDetail(...args);
const openDesignRequirementDetail = (...args) => EMIE.actions.openDesignRequirementDetail(...args);
const refreshNavigationBadges = (...args) => EMIE.actions.refreshNavigationBadges(...args);
let plannerBoardScope = 'mine';
let plannerScopeUserId = '';

function plannerCanViewTeamProjects() {
  const scopes = EMIE.state.permissionScopes?.['project.view'] || [];
  return scopes.some(scope => ['all', 'role_team', 'department'].includes(scope));
}

function plannerTeamScopeLabel() {
  const scopes = EMIE.state.permissionScopes?.['project.view'] || [];
  return scopes.includes('department') && !scopes.some(scope => ['all', 'role_team'].includes(scope))
    ? '本部门企划' : '全部产品企划';
}

function dashboardPermissionKey() {
  return JSON.stringify([EMIE.state.permissionVersion, EMIE.state.permissionScopes || {}]);
}

function navigateMyProjects() {
  const role = EMIE.state.currentRole;
  const uid = EMIE.state.currentUserId;
  if (role === 'admin') return navigateProjectList('orders', {});
  if (role === 'planner' && plannerBoardScope === 'all') {
    return navigateProjectList('orders', {});
  }
  if (role === 'planner' && !plannerCanViewTeamProjects()) return navigateProjectList('orders', {});
  if (['planner', 'sales'].includes(role) && uid) {
    return navigateProjectList('orders', { ownerRole: role, ownerId: uid });
  }
  return navigateProjectList('orders', {});
}

function projectCardFilters(extra = {}) {
  const role = EMIE.state.currentRole;
  const uid = EMIE.state.currentUserId;
  if (role === 'planner' && plannerBoardScope === 'all') return { ...extra };
  if (role === 'planner' && !plannerCanViewTeamProjects()) return { ...extra };
  if (['planner', 'sales'].includes(role) && uid) return { ownerRole: role, ownerId: uid, ...extra };
  return { ...extra };
}

function navigateChannelCard() { navigateProjectList('channel', projectCardFilters({})); }
function navigateRegularCard() { navigateProjectList('regular', projectCardFilters({})); }
function navigateInProgressCard() { navigateProjectList('orders', projectCardFilters({ status: 'in_progress' })); }

async function updateBadges(role, uid) {
  return refreshNavigationBadges();
}

// ==================== 工作台 ====================
async function renderDashboard(main, role, uid) {
  // 统一入口已更新 renderId，导航或刷新后丢弃旧的工作台响应。
  const renderId = EMIE.state.renderId;
  if (role === 'planner' && (plannerScopeUserId !== uid || !plannerCanViewTeamProjects())) {
    plannerScopeUserId = uid;
    plannerBoardScope = 'mine';
  }
  // 使用 SWR 缓存 + 聚合端点（1次API替代8次）
  const scopeParam = role === 'planner' ? plannerBoardScope : 'mine';
  const permissionKey = dashboardPermissionKey();
  const cacheKey = `dashboard_${role}_${uid}_${scopeParam}_${permissionKey}`;
  const data = await swrFetch(cacheKey,
    () => apiGet(`/dashboard/full?role=${role}&userId=${uid}&scope=${scopeParam}&includeRoleStatus=false`),
    30000
  );
  if (EMIE.state.renderId !== renderId || dashboardPermissionKey() !== permissionKey) return;

  const orders = data.orders || [];
  const stats = data.stats || {};
  EMIE.state.departments = data.departments || [];

  // 更新全局缓存
  EMIE.state.cache.orders = orders;

  // 工作台只展示可继续推进的项目；终止/待终止/已完成项目进入项目历史，不占用行动视图。
  const activeOrders = orders.filter(o => !['terminated', 'pending_terminate', 'completed'].includes(String(o.status || '').toLowerCase()) && (o.actionableTaskCount || 0) > 0);
  const channel = activeOrders.filter(o => o.type === 'channel_custom');
  const regular = activeOrders.filter(o => o.type === 'regular');

  const myDept = EMIE.state.departments.find(d => d.headUserId === uid);
  const executionRole = ['designer', 'supplychain', 'promotion'].includes(EMIE.state.currentRole);
  const rolePanelsHtml = `<div id="dashboardRoleStatus" class="dashboard-role-status-loading">正在加载状态面板…</div>`;

  main.innerHTML = `
    <h2 style="font-size:22px;margin-bottom:20px;">📊 工作台 <span style="font-size:13px;color:var(--gray-400);font-weight:400;">— ${EMIE.state.currentRole === 'planner' && plannerCanViewTeamProjects() ? `<select class="form-input" aria-label="工作台项目范围" style="display:inline-block;width:auto;min-width:130px;padding:4px 28px 4px 8px;font-size:13px;vertical-align:middle;"><option value="mine" ${plannerBoardScope === 'mine' ? 'selected' : ''}>${escHtml(EMIE.state.authUser?.name || getCurrentUserName())}</option><option value="all" ${plannerBoardScope === 'all' ? 'selected' : ''}>${plannerTeamScopeLabel()}</option></select>` : `${escHtml(EMIE.state.authUser?.name || getCurrentUserName())}（${roleLabel(EMIE.state.currentRole)}）`}</span></h2>
    ${!executionRole ? `<div class="stats-grid dashboard-stats-row">
      <div class="stat-card" style="cursor:pointer" data-emie-action="click:home-my-projects"><div class="stat-icon blue">📁</div><div><div class="stat-value">${stats.totalProjects}</div><div class="stat-label">${EMIE.state.currentRole === 'admin' ? '全部项目' : (plannerBoardScope === 'all' ? plannerTeamScopeLabel() + '项目' : '我的项目')}</div></div></div>
      <div class="stat-card" style="cursor:pointer" data-emie-action="click:home-channel"><div class="stat-icon blue">📦</div><div><div class="stat-value">${stats.channelProjects}</div><div class="stat-label">渠道定制单</div></div></div>
      <div class="stat-card" style="cursor:pointer" data-emie-action="click:home-regular"><div class="stat-icon green">🏭</div><div><div class="stat-value">${stats.regularProjects}</div><div class="stat-label">公司常规品</div></div></div>
      <div class="stat-card" style="cursor:pointer" data-emie-action="click:home-in-progress"><div class="stat-icon yellow">🔄</div><div><div class="stat-value">${stats.inProgress}</div><div class="stat-label">进行中项目</div></div></div>
    </div>
    <div class="stats-grid dashboard-stats-row">
      <div class="stat-card" style="cursor:pointer" data-emie-action="click:home-tasks-all"><div class="stat-icon blue">📌</div><div><div class="stat-value">${stats.allTasks ?? 0}</div><div class="stat-label">子任务总数</div></div></div>
      <div class="stat-card" style="cursor:pointer" data-emie-action="click:home-tasks-pending"><div class="stat-icon yellow">⏳</div><div><div class="stat-value">${stats.pendingTasks}</div><div class="stat-label">待处理子任务</div></div></div>
      <div class="stat-card" style="cursor:pointer" data-emie-action="click:home-tasks-completed"><div class="stat-icon green">✅</div><div><div class="stat-value">${stats.approvedTasks}</div><div class="stat-label">已完成子任务</div></div></div>
    </div>` : ''}
    ${rolePanelsHtml}
    ${!executionRole && orders.length === 0 ? `<div class="empty"><div class="empty-icon">📭</div><p>暂无您负责的项目</p></div>` : ''}
    ${role === 'planner' ? '<section class="dashboard-zone dashboard-task-zone"><div class="dashboard-zone-heading"><div><h3>🧩 我的子任务</h3><p>P2 / P3 · 按状态处理具体执行事项</p></div></div><div id="dashboardPlannerTasks"><div class="empty" style="padding:24px;"><p>正在加载子任务面板…</p></div></div></section><section class="dashboard-zone dashboard-project-zone"><div class="dashboard-zone-heading"><div><h3>📁 我的项目</h3><p>P1 · 查看项目整体进度与协作状态</p></div></div><div id="dashboardDesignRequirements"><div class="empty" style="padding:20px;"><p>正在加载设计/送审需求…</p></div></div>' + renderProjectSummary(channel, '📦 渠道定制单') + renderProjectSummary(regular, '🏭 公司常规品') + '</section>' : executionRole ? '<section class="dashboard-zone dashboard-task-zone"><div class="dashboard-zone-heading"><div><h3>🧩 我的子任务</h3><p>P2 / P3 · 按状态处理具体执行事项</p></div></div><div id="dashboardExecutionTasks"><div class="empty" style="padding:24px;"><p>正在加载关联子任务…</p></div></div><div id="dashboardDesignRequirements"><div class="empty" style="padding:20px;"><p>正在加载设计/送审需求…</p></div></div></section>' : '<section class="dashboard-zone dashboard-project-zone"><div class="dashboard-zone-heading"><div><h3>📁 我的项目</h3><p>P1 · 查看项目整体进度与协作状态</p></div></div><div id="dashboardDesignRequirements"><div class="empty" style="padding:20px;"><p>正在加载设计/送审需求…</p></div></div>' + renderProjectSummary(channel, '📦 渠道定制单') + renderProjectSummary(regular, '🏭 公司常规品') + '</section>'}
  `;
  const plannerScopeSelect = main.querySelector('select[aria-label="工作台项目范围"]');
  if (plannerScopeSelect) plannerScopeSelect.addEventListener('change', e => changePlannerBoardScope(e.target.value));
  loadDashboardRoleStatus(role, uid, myDept);
  loadDashboardDesignRequirements(uid, role);
  if (role === 'planner') loadDashboardPlannerTasks(uid);
  if (executionRole) loadDashboardExecutionTasks(uid, EMIE.state.currentRole);
}

async function loadDashboardDesignRequirements(uid, role) {
  const container = document.getElementById('dashboardDesignRequirements');
  if (!container) return;
  try {
    const rows = await apiGet('/design-requirements/dashboard');
    const actionable = (rows || []).filter(item => {
      if (role === 'designer') return item.designerId === uid
        && ['draft', 'in_progress', 'rejected'].includes(item.status);
      if (role === 'planner') return item.plannerId === uid;
      if (role === 'sales' || role === 'promotion') return (item.ownerId === uid || item.responsibleId === uid) && (!item.ownerAccepted || item.status === 'rejected');
      return role === 'admin';
    });
    if (!actionable.length) {
      container.innerHTML = '';
      syncExecutionTaskZoneVisibility();
      return;
    }
    const labels = {
      draft: '待设计交付', in_progress: '设计中', rejected: '驳回修改',
      pending_acceptance: '待验收', terminated: '已终止'
    };
    container.innerHTML = `<div class="type-section"><div class="card" style="padding:0;">
      <div style="padding:20px 20px 0;"><div class="type-section-title">🎨 设计/送审需求 <span class="count">共 ${actionable.length} 个</span></div></div>
      <div style="padding:0 20px 20px;"><div class="table-wrap"><table>
        <thead><tr><th>需求</th><th>需求负责人</th><th>设计师</th><th>产品企划</th><th>要求完成时间</th><th>状态</th></tr></thead>
        <tbody>${actionable.slice(0, 8).map(item => `<tr style="cursor:pointer" data-emie-action="click:home-design-detail" data-requirement-id="${item.id}">
          <td><strong>${escHtml(item.productName || '-')}</strong><div style="font-size:11px;color:var(--gray-400)">${escHtml(item.projectCode || ('#' + item.id))}</div></td>
          <td>${escHtml(item.responsibleName || item.ownerName || '-')}</td><td>${escHtml(item.designerName || '-')}</td><td>${escHtml(item.plannerName || '-')}</td>
          <td>${formatDate(item.deadline)}</td><td><span class="badge ${item.status === 'rejected' ? 'badge-rejected' : 'badge-progress'}">${escHtml(labels[item.status] || item.status)}</span></td>
        </tr>`).join('')}</tbody></table></div>
        ${actionable.length > 8 ? '<div style="text-align:center;margin-top:8px;"><button class="btn btn-outline btn-sm" data-emie-action="click:home-design-list">查看全部设计需求 →</button></div>' : ''}
      </div></div></div>`;
    syncExecutionTaskZoneVisibility();
  } catch (error) {
    container.innerHTML = `<div class="empty"><p>设计需求加载失败：${escHtml(error.message)}</p></div>`;
  }
}

function syncExecutionTaskZoneVisibility() {
  const task = document.getElementById('dashboardExecutionTasks');
  const requirements = document.getElementById('dashboardDesignRequirements');
  const zone = task?.closest('.dashboard-task-zone');
  if (!zone) return;
  const hasTaskContent = Boolean(task.innerHTML.trim());
  const hasRequirementContent = Boolean(requirements?.innerHTML.trim());
  zone.style.display = hasTaskContent || hasRequirementContent ? '' : 'none';
}

async function loadDashboardPlannerTasks(uid) {
  const container = document.getElementById('dashboardPlannerTasks');
  if (!container) return;
  const permissionKey = dashboardPermissionKey();
  const renderId = EMIE.state.renderId;
  try {
    const endpoint = plannerBoardScope === 'all' ? '/projects/department-subtasks' : '/projects/my-subtasks';
    const rows = await apiGet(endpoint);
    if (!container.isConnected || EMIE.state.renderId !== renderId || EMIE.state.currentUserId !== uid
        || dashboardPermissionKey() !== permissionKey) return;
    const tasks = (rows || []).filter(t => !['completed', 'approved', 'terminated', 'pending_terminate'].includes(String(t.projectStatus || '').toLowerCase()));
    EMIE.dashboardState.designerTaskCache = tasks;
    const groups = [
      ['pending', '📥 待接单', '待接单'],
      ['active', '🔄 进行中', '进行中'],
      ['review', '✅ 待验收', '待验收']
    ];
    const grouped = key => tasks.filter(t => key === 'active' ? ['accepted', 'rejected', 'revision_requested'].includes(t.status) : key === 'review' ? ['delivered', 'submitted_for_review'].includes(t.status) : t.status === key);
    const renderGroup = ([key, title, label]) => {
      const list = grouped(key);
      return `<div class="type-section"><div class="card" style="padding:0;"><div style="padding:16px 20px 0;"><div class="type-section-title">${title} <span class="count">共 ${list.length} 个</span></div></div><div style="padding:0 20px 16px;">${list.length ? `<div class="table-wrap"><table class="dashboard-uniform-task-table"><thead><tr><th>子任务</th><th>所属项目</th><th>负责人</th><th>要求完成时间</th><th>状态</th></tr></thead><tbody>${list.slice(0, 8).map(t => `<tr style="cursor:pointer" data-emie-action="click:home-subtask-detail" data-task-id="${t.id}"><td><strong>${escHtml(t.name || '-')}</strong><div style="font-size:11px;color:var(--gray-400)">#${t.id}</div></td><td>${escHtml(t.projectName || '-')}</td><td>${escHtml(t.designerName || t.assigneeName || '待接单')}</td><td>${formatDate(t.plannedDate)}</td><td><span class="badge ${getTaskStatusInfo(t.status).cls}">${getTaskStatusInfo(t.status).label}</span></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty-state" style="padding:14px">暂无子任务</div>'}</div></div></div>`;
    };
    container.innerHTML = groups.map(renderGroup).join('');
  } catch (error) {
    if (container.isConnected && EMIE.state.renderId === renderId && dashboardPermissionKey() === permissionKey) {
      container.innerHTML = `<div class="empty"><p>子任务面板加载失败：${escHtml(error.message)}</p></div>`;
    }
  }
}

async function loadDashboardExecutionTasks(uid, role) {
  const container = document.getElementById('dashboardExecutionTasks');
  if (!container) return;
  try {
    const rows = await apiGet('/projects/my-subtasks');
    const tasks = (rows || []).filter(t => {
      const roleMatches = role === 'designer'
        ? (!t.assigneeRole || t.assigneeRole === 'designer')
        : t.assigneeRole === role;
      const projectIsActive = !['completed', 'pending_terminate', 'terminated']
        .includes(String(t.projectStatus || '').toLowerCase());
      return roleMatches && (t.designerId === uid || t.relation === 'assignee')
        && projectIsActive
        && ['pending', 'accepted', 'rejected', 'revision_requested'].includes(t.status);
    });
    tasks.sort(EMIE.actions.compareTaskPriority);
    EMIE.dashboardState.designerTaskCache = tasks;
    if (!tasks.length) {
      container.innerHTML = '';
      const taskHeading = container.closest('.dashboard-task-zone')?.querySelector('.dashboard-zone-heading');
      if (taskHeading) taskHeading.style.display = 'none';
      syncExecutionTaskZoneVisibility();
      return;
    }
    const taskHeading = container.closest('.dashboard-task-zone')?.querySelector('.dashboard-zone-heading');
    if (taskHeading) taskHeading.style.display = '';
    syncExecutionTaskZoneVisibility();
    const renderGroup = (groupTasks, title) => {
      if (!groupTasks.length) return '';
      const display = groupTasks.slice(0, 5);
      return `
        <div class="type-section">
          <div class="card" style="padding:0;">
            <div style="padding:20px 20px 0;">
              <div class="type-section-title">${title} <span class="count">共 ${groupTasks.length} 个</span></div>
            </div>
            <div style="padding:0 20px 20px;">
              <div class="table-wrap"><table>
                <thead><tr><th>子任务</th><th>所属项目</th><th>发布人</th><th>发布时间</th><th>要求完成时间</th><th>状态</th><th>驳回意见</th><th>操作</th></tr></thead>
                <tbody>${display.map(t => {
                  const statusInfo = getTaskStatusInfo(t.status);
                  if (String(role || '').toLowerCase().replace(/[-_]/g, '') === 'supplychain'
                      && ['accepted', 'rejected', 'revision_requested'].includes(t.status)) {
                    statusInfo.label = '进行中';
                    statusInfo.icon = '🔧';
                  }
                  return `
                    <tr style="cursor:pointer;" data-emie-action="click:home-subtask-detail" data-task-id="${t.id}">
                      <td><strong>${escHtml(t.name || '-')}</strong><div style="font-size:11px;color:var(--gray-400);margin-top:2px;">#${t.id}</div></td>
                      <td>${escHtml(t.projectName || '未命名项目')}</td>
                      <td>${escHtml(t.publisherName || '-')}</td>
                      <td>${EMIE.actions.fmtDT(t.createdAt) || '-'}</td><td>${formatDate(t.plannedDate)}</td>
                      <td><span class="badge ${statusInfo.cls}">${statusInfo.icon} ${statusInfo.label}</span></td>
                      <td style="max-width:260px;white-space:normal;">${t.status === 'rejected' ? escHtml(t.reviewComments || '待查看详情') : '—'}</td>
                      <td>${EMIE.actions.canWithdrawAcceptedTask(t) ? `<button class="btn btn-warning btn-sm" data-emie-action="click:designer-withdraw" data-project-id="${t.projectId}" data-task-id="${t.id}">↩️ 退单</button> ` : ''}<button class="btn btn-outline btn-sm" data-emie-action="click:home-subtask-detail" data-task-id="${t.id}">查看</button></td>
                    </tr>`;
                }).join('')}
                </tbody>
              </table></div>
              ${groupTasks.length > 5 ? '<div style="text-align:center;margin-top:8px;"><button class="btn btn-outline btn-sm" data-emie-action="click:home-task-list">查看全部关联子任务 →</button></div>' : ''}
            </div>
          </div>
        </div>`;
    };
    const pendingTasks = tasks.filter(t => t.status === 'pending');
    const designingTasks = tasks.filter(t => ['accepted', 'rejected', 'revision_requested'].includes(t.status));
    const activeTitle = String(role || '').toLowerCase().replace(/[-_]/g, '') === 'supplychain' ? '🔧 进行中' : '🎨 设计中';
    container.innerHTML = renderGroup(pendingTasks, '📥 待接单')
      + renderGroup(designingTasks, activeTitle);
  } catch (error) {
    container.innerHTML = `<div class="empty"><p>关联子任务加载失败：${escHtml(error.message)}</p></div>`;
  }
}

async function loadDashboardRoleStatus(role, uid, myDept) {
  const container = document.getElementById('dashboardRoleStatus');
  if (!container) return;
  const permissionKey = dashboardPermissionKey();
  const renderId = EMIE.state.renderId;
  try {
    const response = await apiGet('/dashboard/role-status?scope=' + (EMIE.state.currentRole === 'planner' ? plannerBoardScope : 'all'));
    if (!container.isConnected || EMIE.state.renderId !== renderId || dashboardPermissionKey() !== permissionKey) return;
    const roleStatus = response || {};
    let html = '';
    if (EMIE.state.currentRole === 'admin') {
      html = '<div class="dashboard-role-panels-grid dashboard-role-panels-masonry"><div class="dashboard-role-panel-column">'
        + renderRolePanelFromData(roleStatus.sales || {}, 'sales')
        + renderRolePanelFromData(roleStatus.promotion || {}, 'promotion')
        + '</div><div class="dashboard-role-panel-column">'
        + renderRolePanelFromData(roleStatus.planner || {}, 'planner')
        + renderRolePanelFromData(roleStatus.supplychain || {}, 'supplychain')
        + renderRolePanelFromData(roleStatus.designer || {}, 'designer')
        + '</div></div>';
    } else if (EMIE.state.currentRole === 'planner') {
      // 状态面板使用服务端按当前成员项目范围过滤后的数据。
      html = '<div class="dashboard-role-panels-grid dashboard-role-panels-masonry"><div class="dashboard-role-panel-column">'
        + renderRolePanelFromData(roleStatus.planner || {}, 'planner')
        + renderRolePanelFromData(roleStatus.promotion || {}, 'promotion')
        + renderRolePanelFromData(roleStatus.supplychain || {}, 'supplychain')
        + '</div><div class="dashboard-role-panel-column">'
        + renderRolePanelFromData(roleStatus.designer || {}, 'designer')
        + '</div></div>';
    } else if (myDept) {
      html = renderRolePanelFromData(roleStatus[myDept.role] || {}, myDept.role, myDept.id, uid);
    }
  container.innerHTML = html;
  container.querySelectorAll('[data-user-card-id]').forEach(card => {
    card.addEventListener('click', () => showUserTasksPopup(card.dataset.userCardId, card.dataset.userCardName || '', card.dataset.userCardRole || ''));
  });
  } catch (error) {
    container.innerHTML = '<div class="empty" style="padding:20px;"><p>状态面板暂时无法加载</p></div>';
  }
}

async function changePlannerBoardScope(scope) {
  const nextScope = scope === 'all' && plannerCanViewTeamProjects() ? 'all' : 'mine';
  if (nextScope === plannerBoardScope && document.querySelector('#dashboardRoleStatus')) return;
  plannerBoardScope = nextScope;
  EMIE.projectListPreset = null;
  if (EMIE.state.currentView === 'dashboard') await EMIE.actions.render();
}

/** 在 dashboard 底部加载工作量看板 */
async function loadDashboardWorkloadSection() {
  const container = document.getElementById('dashboardWorkloadSection');
  if (!container) return;
  try {
    const data = await apiGet('/admin/workload/timeline?range=' + EMIE.dashboardState.workloadRange);
    const summary = data._summary || {};

    const rangeOpts = [
      { k: 'day', l: '今日' }, { k: 'week', l: '本周' }, { k: 'month', l: '本月' },
      { k: 'quarter', l: '本季度' }, { k: 'half-year', l: '本半年' }, { k: 'year', l: '本年度' }, { k: 'all', l: '总览' }
    ];

    const isWorker = r => r === 'designer' || r === 'supplychain';
    const roleOrder = ['sales', 'planner', 'designer', 'supplychain'];

    let html = `<div style="margin-top:24px;border-top:2px solid var(--gray-200);padding-top:20px;">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:16px;flex-wrap:wrap;">
        <span style="font-size:16px;font-weight:600;color:#1f2937;">工作量概览</span>
        <span style="font-size:12px;color:var(--gray-400);margin-left:4px;">时间范围:</span>
        ${rangeOpts.map(o => `
          <button data-emie-action="click:home-workload-range" data-workload-range="${escHtml(o.k)}"
            style="padding:4px 12px;border-radius:6px;border:${o.k === EMIE.dashboardState.workloadRange ? '2px solid #3370FF' : '1px solid var(--gray-200)'};
            background:${o.k === EMIE.dashboardState.workloadRange ? '#E6F1FB' : '#fff'};
            color:${o.k === EMIE.dashboardState.workloadRange ? '#1E40AF' : '#374151'};
            font-size:12px;cursor:pointer;">${o.l}</button>
        `).join('')}
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-bottom:16px;">
        <div class="stat-card" style="cursor:default;"><div><div class="stat-value">${summary.totalProjectsCreated}</div><div class="stat-label">新建项目</div></div></div>
        <div class="stat-card" style="cursor:default;"><div><div class="stat-value">${summary.totalProjectsCompleted}</div><div class="stat-label">完成项目</div></div></div>
        <div class="stat-card" style="cursor:default;"><div><div class="stat-value">${summary.totalTasksAssigned}</div><div class="stat-label">新分任务</div></div></div>
        <div class="stat-card" style="cursor:default;"><div><div class="stat-value">${summary.totalTasksCompleted}</div><div class="stat-label">完成任务</div></div></div>
      </div>`;

    for (const role of roleOrder) {
      const r = data[role];
      if (!r || !r.users || r.users.length === 0) continue;
      const w = isWorker(role);
      const roleTone = { sales: ['#2563EB', '#EFF6FF'], planner: ['#D97706', '#FFFBEB'], designer: ['#7C3AED', '#F5F3FF'], supplychain: ['#0F766E', '#F0FDFA'] }[role] || ['#475569', '#F8FAFC'];
      const roleTotal = r.users.reduce((sum, u) => sum + Number(u.created || u.assigned || 0), 0);
      const roleDone = r.users.reduce((sum, u) => sum + Number(u.completed || 0), 0);
      const roleChannel = r.users.reduce((sum, u) => sum + Number(u.channelCustomProjects || 0), 0);
      const roleRegular = r.users.reduce((sum, u) => sum + Number(u.regularProjects || 0), 0);
      const completedRoleChannel = r.users.reduce((sum, u) => sum + Number(u.completedChannelProjects || 0), 0);
      const completedRoleRegular = r.users.reduce((sum, u) => sum + Number(u.completedRegularProjects || 0), 0);
      const categoryHeader = `<span style="flex:1;color:#7C3AED;font-weight:600;">${w ? '渠道定制任务' : '渠道定制'}</span><span style="flex:1;color:#B45309;font-weight:600;">${w ? '常规品任务' : '公司常规品'}</span>`;
      html += `<div class="card" style="margin-bottom:12px;">
        <div style="display:grid;grid-template-columns:120px repeat(5,minmax(0,1fr)) 140px;gap:12px;align-items:center;padding:14px 16px;border-top:3px solid ${roleTone[0]};border-bottom:1px solid var(--gray-200);background:linear-gradient(90deg,${roleTone[1]},#fff 55%);">
          <div style="display:flex;align-items:center;gap:10px;"><div><strong style="font-size:15px;color:#1f2937;">${r.label||role}</strong><div style="font-size:11px;color:#94a3b8;margin-top:2px;">成员工作量分布 · ${r.totalUsers}人</div></div></div>
          <div style="grid-column:2 / span 5;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;align-items:center;font-size:12px;color:#64748B;text-align:center;"><span>总量 <strong style="color:#2563EB;font-size:15px;">${roleTotal}</strong></span><span>${w ? '渠道定制任务' : '渠道定制项目'} <strong style="color:#7C3AED;font-size:15px;">${roleChannel}</strong></span><span>${w ? '常规品任务' : '公司常规品项目'} <strong style="color:#B45309;font-size:15px;">${roleRegular}</strong></span><span style="white-space:nowrap;">完成 <strong style="color:#047857;font-size:15px;">${roleDone}</strong><small style="font-size:11px;color:#64748B;">（${w ? '渠道定制任务' : '渠道定制项目'}：${completedRoleChannel}个、${w ? '常规品任务' : '公司常规品项目'}：${completedRoleRegular}个）</small></span><span></span></div>
        </div>
        <div style="display:grid;grid-template-columns:120px repeat(5,minmax(0,1fr)) 140px;gap:12px;padding:6px 16px;font-size:11px;color:var(--gray-400);border-bottom:1px solid var(--gray-100);">
          <div>姓名</div>
          <div style="grid-column:2 / span 5;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;text-align:center;"><span style="color:#2563EB;font-weight:600;">${w?'新分配':'新建'}</span>${categoryHeader}<span style="color:#047857;font-weight:600;">完成</span><span style="color:#475569;font-weight:600;">完成率</span></div>
        </div>`;
      for (const u of r.users) {
        const cr = u.created || u.assigned || 0;
        const cp = u.completed || 0;
        const rate = cr > 0 ? Math.round((cp / cr) * 100) + '%' : '-';
        html += `<div style="display:grid;grid-template-columns:120px repeat(5,minmax(0,1fr)) 140px;gap:12px;align-items:center;padding:8px 16px;border-bottom:1px solid var(--gray-100);">
          <div>
            <div style="font-size:13px;font-weight:500;color:#1f2937;">${escHtml(u.name)}</div>
          </div>
          <div style="grid-column:2 / span 5;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;align-items:center;text-align:center;">
            <span style="font-size:13px;font-weight:700;color:#2563EB;background:#EFF6FF;border-radius:6px;padding:3px 8px;">${cr}</span>
            <span style="font-size:13px;font-weight:700;color:#6D28D9;background:#F5F3FF;border-radius:6px;padding:3px 8px;">${u.channelCustomProjects || 0}</span>
            <span style="font-size:13px;font-weight:700;color:#B45309;background:#FFFBEB;border-radius:6px;padding:3px 8px;">${u.regularProjects || 0}</span>
            <span style="font-size:13px;font-weight:700;color:#047857;background:#ECFDF5;border-radius:6px;padding:3px 8px;white-space:nowrap;">${cp}<small style="font-size:10px;font-weight:500;color:#64748B;margin-left:4px;">（${w ? '渠道定制任务' : '渠道定制项目'}：${u.completedChannelProjects || 0}个、${w ? '常规品任务' : '公司常规品项目'}：${u.completedRegularProjects || 0}个）</small></span>
            <span style="font-size:12px;font-weight:600;color:${rate === '-' ? 'var(--gray-400)' : '#475569'};">${rate}</span>
          </div>
          <div style="background:var(--gray-200);border-radius:4px;height:6px;overflow:hidden;">
            <div style="background:#639922;width:${cr > 0 ? Math.min(100, (cp / cr) * 100) : 0}%;height:100%;border-radius:4px;"></div>
          </div>
        </div>`;
      }
      html += '</div>';
    }
    html += '</div>';
    container.innerHTML = html;
  } catch(e) { /* silently ignore - workload section is optional */ }
}

function switchDashWorkload(range) {
  EMIE.dashboardState.workloadRange = range;
  EMIE.rememberWorkloadRange('emie_dash_workload_range', range);
  loadDashboardWorkloadSection();
}

/** 通用角色状态面板（支持按部门分组）
 *  @param {string} role - 角色名
 *  @param {number|null} deptId - 可选，部门ID，只显示该部门成员
 *  @param {string|null} excludeUserId - 可选，排除某个用户ID（如部门负责人不显示自己）
 */
async function renderRolePanel(role, deptId, excludeUserId) {
  const roleEmoji = { sales: '💼', planner: '📋', promotion: '📣', supplychain: '🛒', designer: '👥' };
  const roleLabel_ = { sales: '销售', planner: '产品企划', promotion: '产品推广', supplychain: '供应链', designer: '设计师' };
  try {
    const status = await apiGet(`/projects/role-status?role=${role}`);
    let users = Object.values(status);

    // 排除指定用户（如部门负责人不显示自己）
    if (excludeUserId) {
      users = users.filter(u => u.id !== excludeUserId);
    }

    // 获取最新的用户数据（包含部门分配信息）
    let allUsersFlat;
    if (deptId || EMIE.state.departments.length > 0) {
      try {
        const freshUsers = await apiGet('/users');
        allUsersFlat = Object.values(freshUsers).flat();
        EMIE.state.users = freshUsers; // 更新全局缓存
      } catch(e) {
        allUsersFlat = Object.values(EMIE.state.users).flat();
      }
    } else {
      allUsersFlat = Object.values(EMIE.state.users).flat();
    }
    // 如果指定了部门ID，只保留该部门的用户
    if (deptId) {
      users = users.filter(u => {
        const userObj = allUsersFlat.find(us => us.userId === u.id);
        return userObj && String(userObj.departmentId) === String(deptId);
      });
    }
    const busy = users.filter(u => u.busy);
    const idle = users.filter(u => !u.busy);

    // 按部门分组（如果有组织架构）
    const roleDepts = EMIE.state.departments.filter(d => d.role === role && d.active);
    let bodyHtml = '';
    if (roleDepts.length > 0) {
      // 找出所有未分配部门的用户
      const unknownUsers = users.filter(u => {
        const userObj = allUsersFlat.find(us => us.userId === u.id);
        return !userObj || !userObj.departmentId;
      });
      // 有部门：按部门分组展示
      for (const dept of roleDepts) {
        const deptUsers = users.filter(u => {
          const userObj = allUsersFlat.find(us => us.userId === u.id);
          return userObj && String(userObj.departmentId) === String(dept.id);
        });
        if (deptUsers.length > 0) {
          bodyHtml += `
            <div style="margin-bottom:12px;">
              <div style="font-size:13px;font-weight:600;color:var(--gray-500);margin-bottom:8px;padding:0 4px;">
                🏢 ${escHtml(dept.name)}
                ${dept.headUserId ? `<span style="font-weight:400;font-size:12px;color:var(--gray-400);">（负责人：${(() => { const h = users.find(u => u.id === dept.headUserId); return h ? h.name : '—'; })()})</span>` : ''}
              </div>
              <div class="designer-grid">${deptUsers.map(u => renderUserCard(u, role)).join('')}</div>
            </div>`;
        }
      }
      // 尾部显示未分配部门的人员
      if (unknownUsers.length > 0) {
        bodyHtml += `
          <div style="margin-bottom:12px;">
            <div style="font-size:13px;font-weight:600;color:var(--gray-400);margin-bottom:8px;padding:0 4px;">📋 未分配部门</div>
            <div class="designer-grid">${unknownUsers.map(u => renderUserCard(u, role)).join('')}</div>
          </div>`;
      }
    } else {
      // 无部门：平铺展示
      bodyHtml = `<div class="designer-grid">${users.map(u => renderUserCard(u, role)).join('')}</div>`;
    }

    return `<div class="designer-status-panel">
      <div class="card-header">
        <div class="card-title">${roleEmoji[role] || '👤'} ${roleLabel_[role] || role}状态看板</div>
        <div style="display:flex;gap:12px;font-size:13px;">
          <span><span class="badge badge-busy" style="margin-right:4px;">🟡</span>忙碌 ${busy.length}人</span>
          <span><span class="badge badge-idle" style="margin-right:4px;">🟢</span>空闲 ${idle.length}人</span>
        </div>
      </div>
      ${bodyHtml}
    </div>`;
  } catch (e) {
    return '';
  }
}

/** 从预取数据渲染角色面板（替代 API 调用） */
function renderRolePanelFromData(statusData, role, deptId, excludeUserId) {
  const roleEmoji = { sales: '💼', planner: '📋', promotion: '📣', supplychain: '🛒', designer: '👥' };
  const roleLabel_ = { sales: '销售', planner: '产品企划', promotion: '产品推广', supplychain: '供应链', designer: '设计师' };
  let users = Object.values(statusData);

  // 过滤部门
  if (deptId) {
    const allUsers = Object.values(EMIE.state.users).flat();
    users = users.filter(u => {
      const userObj = allUsers.find(us => us.userId === u.id);
      return userObj && String(userObj.departmentId) === String(deptId);
    });
  }
  // 排除自己
  if (excludeUserId) {
    users = users.filter(u => u.id !== excludeUserId);
  }

  // 没有可展示成员时不渲染空面板，避免工作台出现大块无效留白。
  if (!users.length) return '';

  const busy = users.filter(u => u.busy);
  const idle = users.filter(u => !u.busy);

  // 按部门分组
  const roleDepts = EMIE.state.departments.filter(d => d.role === role && d.active);
  let bodyHtml = '';
  if (roleDepts.length > 0) {
    const allUsersFlat = Object.values(EMIE.state.users).flat();
    const unknownUsers = users.filter(u => {
      const userObj = allUsersFlat.find(us => us.userId === u.id);
      return !userObj || !userObj.departmentId;
    });
    for (const dept of roleDepts) {
      const deptUsers = users.filter(u => {
        const userObj = allUsersFlat.find(us => us.userId === u.id);
        return userObj && String(userObj.departmentId) === String(dept.id);
      });
      if (deptUsers.length > 0) {
        bodyHtml += `<div style="margin-bottom:12px;">
          <div style="font-size:13px;font-weight:600;color:var(--gray-500);margin-bottom:8px;padding:0 4px;">
            🏢 ${escHtml(dept.name)}
            ${dept.headUserId ? `<span style="font-weight:400;font-size:12px;color:var(--gray-400);">（负责人：${(() => { const h = users.find(u => u.id === dept.headUserId); return h ? h.name : '—'; })()})</span>` : ''}
          </div>
          <div class="designer-grid">${deptUsers.map(u => renderUserCard(u, role)).join('')}</div>
        </div>`;
      }
    }
    if (unknownUsers.length > 0) {
      bodyHtml += `<div style="margin-bottom:12px;">
        <div style="font-size:13px;font-weight:600;color:var(--gray-400);margin-bottom:8px;padding:0 4px;">📋 未分配部门</div>
        <div class="designer-grid">${unknownUsers.map(u => renderUserCard(u, role)).join('')}</div>
      </div>`;
    }
  } else {
    bodyHtml = `<div class="designer-grid">${users.map(u => renderUserCard(u, role)).join('')}</div>`;
  }

  return `<div class="designer-status-panel role-${role}">
    <div class="card-header">
      <div class="card-title">${roleEmoji[role] || '👤'} ${roleLabel_[role] || role}状态看板</div>
      <div style="display:flex;gap:12px;font-size:13px;">
        <span><span class="badge badge-busy" style="margin-right:4px;">🟡</span>忙碌 ${busy.length}人</span>
        <span><span class="badge badge-idle" style="margin-right:4px;">🟢</span>空闲 ${idle.length}人</span>
      </div>
    </div>
    ${bodyHtml}
  </div>`;
}

/** 渲染单个用户卡片 */
function renderUserCard(u, cardRole) {
  // 忙碌的用户整个卡片可点击，弹出任务列表
  const clickAttr = u.busy ? `data-user-card-id="${escHtml(u.id)}" data-user-card-name="${escHtml(u.name || '')}" data-user-card-role="${escHtml(cardRole || '')}" style="cursor:pointer;"` : '';
  return `<div class="designer-card ${u.busy ? 'busy' : 'idle'}" ${clickAttr}>
    <div class="designer-avatar">${u.name.charAt(0)}</div>
    <div class="designer-info">
      <div class="designer-name">${escHtml(u.name || '')}</div>
      <div class="designer-title">${escHtml(displayText(u.title, '未设置职级'))}</div>
      <div class="designer-tasks">
        ${u.busy
          ? (cardRole === 'planner'
            ? `进行中：${(u.activeProjects || []).length}个项目`
            : `进行中：${(u.activeTasks || []).length}个子任务`)
          : `🟢 空闲`}
      </div>
    </div>
  </div>`;
}

/** 弹出用户任务/项目列表 */
function showUserTasksPopup(userId, userName, cardRole) {
  if (document.getElementById('userTasksPopup')) return;
  // 从页面上的角色状态数据中获取该用户的任务列表
  // 重新拉取角色状态数据
  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.id = 'userTasksPopup';
  modal.onclick = function(e) { if (e.target === this) closeM('userTasksPopup'); };
  modal.innerHTML = `
    <div class="modal" style="max-width:500px;">
      <div class="modal-header"><div class="modal-header-left"><div class="modal-title">📋 ${escHtml(userName)} 的进行中${cardRole === 'planner' ? '项目' : '任务'}</div></div><button class="modal-close" data-emie-action="click:home-close-user-tasks">✕</button></div>
      <div class="modal-body" id="userTasksPopupBody">
        <div style="text-align:center;padding:20px;color:var(--gray-400);">加载中...</div>
      </div>
    </div>`;
  document.body.appendChild(modal);
  loadUserTasksPopup(userId, cardRole);
}

async function loadUserTasksPopup(userId, cardRole) {
  try {
    // 从 EMIE.state.users 缓存中找到该用户的角色
    const allUsers = Object.values(EMIE.state.users).flat();
    const userInfo = allUsers.find(u => u.userId === userId);
    let role = userInfo ? userInfo.role : 'designer';

    const data = await apiGet(`/projects/role-status?role=${role}`);
    const userData = Object.values(data).find(u => u.id === userId);
    if (!userData) {
      document.getElementById('userTasksPopupBody').innerHTML = '<div style="text-align:center;padding:20px;color:var(--gray-500);">暂无数据</div>';
      return;
    }
    const tasks = cardRole === 'planner' ? [] : (userData.activeTasks || []);
    const projects = userData.activeProjects || [];
    const body = document.getElementById('userTasksPopupBody');
    if (tasks.length === 0 && projects.length === 0) {
      body.innerHTML = '<div style="text-align:center;padding:20px;color:var(--success);">🟢 当前空闲，无进行中的任务</div>';
      return;
    }
    let html = '';
    if (tasks.length > 0) {
      html += `<div style="font-size:13px;font-weight:600;color:var(--gray-500);margin-bottom:8px;">子任务（${tasks.length}）</div>
        <div style="display:flex;flex-direction:column;gap:6px;">`;
      tasks.forEach(t => {
        const statusLabels = { pending: '⏳ 待接单', accepted: '🔄 进行中', rejected: '↩️ 已驳回', delivered: '✅ 待验收', submitted_for_review: '✅ 待验收' };
        html += `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;background:var(--gray-50);border:1px solid var(--gray-200);border-radius:6px;cursor:pointer;" data-emie-action="click:home-user-project" data-project-id="${t.projectId}">
          <span style="font-size:13px;">${escHtml(t.name)}</span>
          <span style="font-size:11px;color:var(--gray-500);">${statusLabels[t.status] || t.status}</span>
        </div>`;
      });
      html += `</div>`;
    }
    if (projects.length > 0) {
      html += `<div style="font-size:13px;font-weight:600;color:var(--gray-500);margin-top:12px;margin-bottom:8px;">项目（${projects.length}）</div>
        <div style="display:flex;flex-direction:column;gap:6px;">`;
      projects.forEach(p => {
        html += `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;background:var(--gray-50);border:1px solid var(--gray-200);border-radius:6px;cursor:pointer;" data-emie-action="click:home-user-project" data-project-id="${p.id}">
          <span style="font-size:13px;"><strong>${escHtml(p.projectCode || ('#' + p.id))}</strong> · ${escHtml(p.productName || p.name || '未命名项目')}</span>
          <span style="font-size:11px;color:var(--gray-500);">${p.type === 'channel_custom' ? '📦 渠道定制' : '🏭 常规品'}</span>
        </div>`;
      });
      html += `</div>`;
    }
    body.innerHTML = html;
  } catch(e) {
    document.getElementById('userTasksPopupBody').innerHTML = `<div style="text-align:center;padding:20px;color:var(--danger);">加载失败: ${escHtml(e.message || '未知错误')}</div>`;
  }
}

function renderProjectSummary(projects, title) {
  if (projects.length === 0) return '';
  const display = projects.slice(0, 5);
  return `
    <div class="type-section">
      <div class="card" style="padding:0;">
        <div style="padding:20px 20px 0 20px;">
          <div class="type-section-title">${title} <span class="count">共 ${projects.length} 个</span></div>
        </div>
        <div style="padding:0 20px 20px 20px;">
          <div class="table-wrap"><table>
        <thead><tr><th>项目编号</th><th>产品名称</th><th>需求方</th><th>产品企划</th><th>产品类目</th><th>目标市场</th><th>子任务数</th><th>进度</th><th>评分</th><th>要求完成时间</th><th>状态</th></tr></thead>
        <tbody>${display.map(o => {
          const st = getProjectStatusInfo(o.status);
          return `<tr style="cursor:pointer;" data-emie-action="click:home-project-detail" data-project-id="${o.id}">
            <td><strong>${escHtml(o.projectCode || ('#' + o.id))}</strong></td>
            <td>${escHtml(displayText(o.productName, '未设置'))}</td>
            <td>${o.salesName ? escHtml(o.salesName) : '-'}</td>
            <td>${o.plannerName ? escHtml(o.plannerName) : '<span style="color:var(--gray-400);">未指定</span>'}</td>
            <td>${o.productCategory ? escHtml(o.productCategory) : '-'}</td>
            <td>${o.targetMarket ? (() => { try { return JSON.parse(o.targetMarket).map(escHtml).join('/'); } catch(e) { return escHtml(o.targetMarket); } })() : '-'}</td>
            <td>${o.taskCount}（完成${o.approvedTaskCount}）</td>
            <td><div class="progress-bar" style="width:80px;"><div class="progress-fill" style="width:${o.progressPercent}%;"></div></div></td>
            <td>${renderScore(o.score)}</td>
            <td>${formatDate(o.deadline)}</td>
            <td><span class="badge ${st.cls}">${st.label}</span></td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>
      ${projects.length > 5 ? `<div style="text-align:center;margin-top:8px;"><button class="btn btn-outline btn-sm" data-emie-action="click:home-project-list" data-project-list="${title.includes('渠道') ? 'channel' : 'regular'}">查看全部 →</button></div>` : ''}
      </div></div></div>`;
}

// ==================== 项目列表 ====================

EMIE.registerActions({
  changePlannerBoardScope,
  updateBadges,
  renderDashboard,
  loadDashboardWorkloadSection,
  loadDashboardPlannerTasks,
  loadDashboardExecutionTasks,
  switchDashWorkload,
  renderRolePanel,
  renderRolePanelFromData,
  renderUserCard,
  showUserTasksPopup,
  loadUserTasksPopup,
  renderProjectSummary,
  navigateMyProjects,
  navigateChannelCard,
  navigateRegularCard,
  navigateInProgressCard,
});

EMIE.registerModule('dashboardHome', {
  changePlannerBoardScope,
  updateBadges,
  renderDashboard,
  loadDashboardWorkloadSection,
  loadDashboardPlannerTasks,
  loadDashboardExecutionTasks,
  switchDashWorkload,
  renderRolePanel,
  renderUserCard,
  showUserTasksPopup,
  loadUserTasksPopup,
  renderProjectSummary,
  navigateMyProjects,
  navigateChannelCard,
  navigateRegularCard,
  navigateInProgressCard,
});

const registerEventAction = EMIE.actions.registerEventAction;
if (registerEventAction) {
  registerEventAction('home-my-projects', () => navigateMyProjects());
  registerEventAction('home-channel', () => navigateChannelCard());
  registerEventAction('home-regular', () => navigateRegularCard());
  registerEventAction('home-in-progress', () => navigateInProgressCard());
  registerEventAction('home-tasks-all', () => EMIE.actions.navigateTaskBucket('all'));
  registerEventAction('home-tasks-pending', () => EMIE.actions.navigateTaskBucket('pending'));
  registerEventAction('home-tasks-completed', () => EMIE.actions.navigateTaskBucket('completed'));
  registerEventAction('home-workload-range', (_event, element) =>
    switchDashWorkload(element.dataset.workloadRange));
  registerEventAction('home-project-detail', (_event, element) =>
    openProjectDetail(Number(element.dataset.projectId)));
  registerEventAction('home-project-list', (_event, element) =>
    navigate(element.dataset.projectList));
  registerEventAction('home-design-detail', (_event, element) =>
    openDesignRequirementDetail(Number(element.dataset.requirementId)));
  registerEventAction('home-design-list', () => navigate('design-needs'));
  registerEventAction('home-subtask-detail', (_event, element) =>
    EMIE.actions.openPublishedSubTaskDetail(Number(element.dataset.taskId)));
  registerEventAction('home-task-list', () => navigate('tasks'));
  registerEventAction('home-close-user-tasks', () => closeM('userTasksPopup'));
  registerEventAction('home-user-project', (_event, element) => {
    closeM('userTasksPopup');
    openProjectDetail(Number(element.dataset.projectId));
  });
}
