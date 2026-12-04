const EMIE = window.EMIE;
const renderAdmin = (...args) => EMIE.actions.renderAdmin(...args);
const renderAdminWorkload = (...args) => EMIE.actions.renderAdminWorkload(...args);
const getCurrentUserId = (...args) => EMIE.actions.getCurrentUserId(...args);
const apiGet = (...args) => EMIE.actions.apiGet(...args);
const getProjectStatusInfo = (...args) => EMIE.actions.getProjectStatusInfo(...args);
const formatDate = (...args) => EMIE.actions.formatDate(...args);
const renderScore = (...args) => EMIE.actions.renderScore(...args);
const escHtml = (...args) => EMIE.actions.escHtml(...args);
const displayText = (...args) => EMIE.actions.displayText(...args);
const renderDashboard = (...args) => EMIE.actions.renderDashboard(...args);
const renderOrderList = (...args) => EMIE.actions.renderOrderList(...args);
const renderProjectTable = (...args) => EMIE.actions.renderProjectTable(...args);
const renderMyTasks = (...args) => EMIE.actions.renderMyTasks(...args);
const renderTaskMarket = (...args) => EMIE.actions.renderTaskMarket(...args);
const renderDepartmentTasks = (...args) => EMIE.actions.renderDepartmentTasks(...args);
const renderScoringView = (...args) => EMIE.actions.renderScoringView(...args);
const renderPointsView = (...args) => EMIE.actions.renderPointsView(...args);
const openProjectDetail = (...args) => EMIE.actions.openProjectDetail(...args);
const openListItemDetail = (...args) => EMIE.actions.openListItemDetail(...args);
const renderProjectDetailContent = (...args) => EMIE.actions.renderProjectDetailContent(...args);
const renderProjectActions = (...args) => EMIE.actions.renderProjectActions(...args);
const pauseProject = (...args) => EMIE.actions.pauseProject(...args);
const resumeProject = (...args) => EMIE.actions.resumeProject(...args);
const plannerAcceptFromList = (...args) => EMIE.actions.plannerAcceptFromList(...args);
const clearSWRCache = (...args) => EMIE.actions.clearSWRCache(...args);
const renderMaterialMarket = (...args) => EMIE.actions.renderMaterialMarket(...args);
let renderedPageKey;
let pageOwner;
const pendingProjectRefreshes = new Map();

// EMIE 工作台：主渲染、状态看板、项目列表、任务列表与待评分视图
/** 左侧导航只允许由此函数写入，避免页面缓存、详情操作和工作台互相覆盖数据。 */
async function refreshNavigationBadges() {
  const renderId = EMIE.state.renderId;
  const badgeStats = await apiGet('/projects/badge-stats');
  if (EMIE.state.renderId !== renderId) return badgeStats;
  const values = {
    badgeTotal: badgeStats.totalCount,
    badgeChannel: badgeStats.channelCount,
    badgeRegular: badgeStats.regularCount,
    badgeMyTasks: badgeStats.myTaskCount,
    badgeScoring: badgeStats.pendingScoreCount,
  };
  Object.entries(values).forEach(([id, value]) => {
    const element = document.getElementById(id);
    if (element) element.textContent = Number.isFinite(Number(value)) ? String(value) : '0';
  });
  return badgeStats;
}

/** 操作后刷新当前页面和仍在查看的项目详情。 */
async function refreshAfterMutation(pid) {
  EMIE.state.cache.orders = [];
  clearSWRCache();

  const refreshPage = ['home', 'dashboard', 'orders', 'channel', 'regular', 'design-needs', 'tasks',
    'task-market', 'materials', 'scoring', 'points'].includes(EMIE.state.currentView);
  const modal = pid ? projectDetailModalFor(pid) : null;
  const refreshes = [refreshNavigationBadges().catch(() => {})];
  if (refreshPage) refreshes.push(render());
  if (pid && (!refreshPage || modal)) refreshes.push(refreshProjectAfterMutation(pid, !refreshPage, modal));
  await Promise.all(refreshes);
}

function projectDetailModalFor(projectId) {
  const modal = document.getElementById('projectDetailModal');
  return modal?.dataset.assistantProjectId === String(projectId) && modal.dataset.modalClosing !== '1' ? modal : null;
}

async function refreshProjectAfterMutation(projectId, refreshRow, modal) {
  const key = String(projectId);
  const renderId = EMIE.state.renderId;
  const request = Symbol();
  pendingProjectRefreshes.set(key, request);
  try {
    const detail = await apiGet(`/projects/${projectId}`, { fresh: true });
    if (pendingProjectRefreshes.get(key) !== request || String(detail?.id) !== key) return;
    if (refreshRow && EMIE.state.renderId === renderId) updateProjectRow(projectId, detail);
    if (modal && modal === projectDetailModalFor(projectId)) {
      const body = modal.querySelector('.modal-body');
      const footer = modal.querySelector('#detailActions');
      if (body) body.innerHTML = renderProjectDetailContent(detail);
      if (footer) footer.innerHTML = renderProjectActions(detail);
    }
  } catch (error) {
    if (modal && modal === projectDetailModalFor(projectId)) console.warn('刷新项目详情失败', error);
  } finally {
    if (pendingProjectRefreshes.get(key) === request) pendingProjectRefreshes.delete(key);
  }
}

/** 更新列表中单个项目的行数据 */
function updateProjectRow(pid, detail) {
  const container = document.getElementById('projectListContainer');
  if (!container) return;
  // 从缓存中找到对应的项目数据并更新
  if (EMIE.state.cache.currentFilterData) {
    const idx = EMIE.state.cache.currentFilterData.findIndex(o => String(o.id) === String(pid));
    if (idx >= 0) {
      // 用最新的 detail 数据合并到列表缓存中
      const st = getProjectStatusInfo(detail.status);
      EMIE.state.cache.currentFilterData[idx] = {
        ...EMIE.state.cache.currentFilterData[idx],
        status: detail.status,
        statusLabel: st.label,
        statusCls: st.cls,
        taskCount: detail.tasks?.length || 0,
        approvedTaskCount: detail.tasks?.filter(t => t.status === 'completed' || t.status === 'approved' || t.status === 'sales_approved' || t.status === 'admin_approved').length || 0,
        progressPercent: detail.progressPercent || 0,
        plannerName: detail.plannerName,
        salesName: detail.salesName,
      };
      // 如果当前表格可见，只替换对应行
      const rows = container.querySelectorAll('tbody tr');
      const targetRow = Array.from(rows).find(r => r.cells[0]?.textContent?.trim() === `#${pid}`);
      if (targetRow) {
        // 只是重新渲染这一行
        const newRowHtml = renderProjectRow(EMIE.state.cache.currentFilterData[idx]);
        targetRow.outerHTML = newRowHtml;
      } else {
        // 如果找不到行，整表重绘（兜底）
        container.innerHTML = renderProjectTable(EMIE.state.cache.currentFilterData);
      }
    }
  }
}

/** 渲染单行项目 */
function renderProjectRow(o, compact = false, showType = true) {
  const fallbackStatus = getProjectStatusInfo(o.status);
  // 独立业务类型可返回自己的状态文案（如设计需求 draft=待设计交付），
  // 不应再被通用项目状态字典覆盖。
  const st = {
    label: o.statusLabel || fallbackStatus.label,
    cls: o.statusCls || fallbackStatus.cls,
  };
  const rowOpen = `openListItemDetail('${o.type}',${o.id})`;
  if (compact) {
    const market = o.targetMarket ? (() => { try { return JSON.parse(o.targetMarket).join('/'); } catch(e) { return o.targetMarket; } })() : '-';
    return `<tr style="cursor:pointer;" tabindex="0" data-emie-action="click:project-row-open" data-emie-keydown-action="project-row-open" data-project-type="${escHtml(o.type)}" data-project-id="${o.id}">
      <td><strong>#${o.id}</strong></td>
      ${showType ? `<td>${o.type === 'channel_custom' ? '📦 渠道' : '🏭 常规'}</td>` : ''}
      <td class="project-name-cell" title="${escHtml(displayText(o.productName, '未设置'))}">${escHtml(displayText(o.productName, '未设置'))}</td>
      <td><div>${escHtml(o.salesName || '-')}</div><div class="project-muted">${escHtml(o.plannerName || '未指定')}</div></td>
      <td><div>${escHtml(o.productCategory || '-')}</div><div class="project-muted">${escHtml(market)} · ${escHtml(o.priceRange || '-')}</div></td>
      <td>${o.approvedTaskCount}/${o.taskCount}<span class="project-muted"> · ${renderScore(o.score)}</span></td>
      <td>${formatDate(o.createdAt, true)}</td>
      <td>${formatDate(o.deadline)}</td>
      <td><span class="badge ${st.cls}">${st.label}</span></td>
      <td class="project-action-cell"><button class="btn btn-outline btn-sm" data-emie-action="click:project-row-open" data-project-type="${escHtml(o.type)}" data-project-id="${o.id}">查看</button></td>
    </tr>`;
  }
  return `<tr style="cursor:pointer;" tabindex="0" data-emie-action="click:project-row-open" data-emie-keydown-action="project-row-open" data-project-type="${escHtml(o.type)}" data-project-id="${o.id}">
    <td><strong>#${o.id}</strong></td>
    <td style="font-size:12px;">${o.type === 'channel_custom' ? '📦 渠道' : '🏭 常规'}</td>
    <td>${escHtml(displayText(o.productName, '未设置'))}</td>
    <td>${o.salesName ? escHtml(o.salesName) : '-'}</td>
    <td>${o.plannerName ? escHtml(o.plannerName) : '<span style="color:var(--gray-400);">未指定</span>'}</td>
    <td>${o.productCategory ? escHtml(o.productCategory) : '-'}</td>
    <td>${o.targetMarket ? (() => { try { return JSON.parse(o.targetMarket).map(escHtml).join('/'); } catch(e) { return escHtml(o.targetMarket); } })() : '-'}</td>
    <td style="font-size:12px;">${o.priceRange ? escHtml(o.priceRange) : '-'}</td>
    <td style="font-size:12px;">${o.approvedTaskCount}/${o.taskCount}</td>
    <td style="font-size:12px;">${renderScore(o.score)}</td>
    <td style="font-size:12px;">${formatDate(o.createdAt, true)}</td>
    <td style="font-size:12px;">${formatDate(o.deadline)}</td>
    <td><span class="badge ${st.cls}" style="font-size:11px;">${st.label}</span></td>
    <td style="white-space:nowrap;">
      <button class="btn btn-outline btn-sm" data-emie-action="click:project-row-open" data-project-type="${escHtml(o.type)}" data-project-id="${o.id}">查看</button>
      ${o.status === 'pending_planner' && EMIE.state.currentRole === 'planner' ? `<button class="btn btn-outline btn-sm" data-emie-action="click:project-planner-accept" data-project-id="${o.id}" style="color:var(--success);border-color:var(--success);margin-left:4px;">接单</button>` : ''}
      ${['planner_accepted','in_progress','paused'].includes(o.status) ? `<button class="btn btn-outline btn-sm" data-emie-action="click:project-pause-toggle" data-project-id="${o.id}" data-project-status="${o.status}" style="font-size:11px;margin-left:4px;color:${o.status === 'paused' ? 'var(--success)' : 'var(--primary)'};border-color:${o.status === 'paused' ? 'var(--success)' : 'var(--primary)'};">${o.status === 'paused' ? '▶ 继续' : '⏸ 暂停'}</button>` : ''}
    </td>
  </tr>`;
}

function resetPageRender() {
  EMIE.state.renderId = (EMIE.state.renderId || 0) + 1;
  renderedPageKey = undefined;
  pageOwner = undefined;
  const main = document.getElementById('mainContent');
  if (main) {
    main.replaceChildren();
    main.classList.remove('page-entered');
    main.removeAttribute('aria-busy');
    main.inert = false;
  }
  const loadingStatus = document.getElementById('pageLoadingStatus');
  if (loadingStatus) loadingStatus.hidden = true;
}

async function render({ imageLibraryItemId, resetScroll = false } = {}) {
  const main = document.getElementById('mainContent');
  if (!main) return;
  const renderId = (EMIE.state.renderId || 0) + 1;
  EMIE.state.renderId = renderId;
  const view = EMIE.state.currentView;
  const role = EMIE.state.currentRole;
  const uid = getCurrentUserId();
  const owner = JSON.stringify([role, uid]);
  const pageKey = JSON.stringify([role, uid, view, view === 'tasks' ? EMIE.state.taskBucket || 'all' : '']);
  const loadingStatus = document.getElementById('pageLoadingStatus');
  const firstPaint = pageOwner !== owner || !main.firstElementChild;
  main.classList.remove('page-entered');
  main.setAttribute('aria-busy', 'true');
  // 图档定位由目标卡片接管焦点与滚动。
  main.inert = !imageLibraryItemId;
  if (firstPaint) {
    main.innerHTML = '<div class="page-loading-placeholder" aria-hidden="true"><span></span><span></span><span></span></div>';
  }
  pageOwner = owner;
  const loadingTimer = setTimeout(() => {
    if (loadingStatus && EMIE.state.renderId === renderId) loadingStatus.hidden = false;
  }, firstPaint ? 0 : 140);
  let pageReady = false;
  const contentObserver = new MutationObserver(finishPageRender);
  contentObserver.observe(main, { childList: true });

  function finishPageRender() {
    clearTimeout(loadingTimer);
    contentObserver.disconnect();
    if (pageReady || EMIE.state.renderId !== renderId) return;
    pageReady = true;
    main.removeAttribute('aria-busy');
    main.inert = false;
    if (loadingStatus) loadingStatus.hidden = true;
    if (resetScroll && !imageLibraryItemId) {
      main.scrollTo({ top: 0, behavior: 'instant' });
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    const isNavigation = renderedPageKey !== pageKey || resetScroll || imageLibraryItemId;
    if (isNavigation && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      main.classList.add('page-entered');
    }
    renderedPageKey = pageKey;
  }

  try {
    await EMIE.loadViewModules?.(view);
    if (EMIE.state.renderId !== renderId) return;

    // 每个页面自行请求所需数据，导航不预加载未被使用的全量项目。
    if (view === 'dashboard') {
      await renderDashboard(main, role, uid);
    } else if (view === 'workload') {
      main.innerHTML = '<div class="admin-section-heading" style="margin-bottom:16px;"><span>📈</span><div><h3>工作量分析</h3><p>按时间范围查看员工项目与子任务工作量</p></div></div>';
      const workloadContent = document.createElement('div');
      main.appendChild(workloadContent);
      await renderAdminWorkload(workloadContent);
    } else if (view === 'orders') {
      await renderOrderList(main, null, role, uid, '', '/projects/page', renderId);
    } else if (view === 'channel') {
      await renderOrderList(main, 'channel_custom', role, uid, '', '/projects/page', renderId);
    } else if (view === 'regular') {
      await renderOrderList(main, 'regular', role, uid, '', '/projects/page', renderId);
    } else if (view === 'design-needs') {
      await renderOrderList(main, 'design_requirement', role, uid, '🎨 设计/送审需求', '/design-requirements/page', renderId);
    } else if (view === 'tasks') {
      await renderMyTasks(main, role, uid, EMIE.state.taskBucket || 'all');
    } else if (view === 'task-market') {
      await renderTaskMarket(main, role, uid);
    } else if (view === 'materials') {
      await renderMaterialMarket(main);
    } else if (view === 'image-library') {
      await EMIE.actions.renderImageLibrary(main, renderId, imageLibraryItemId);
    } else if (view === 'other-tasks') {
      await renderDepartmentTasks(main, role, uid, EMIE.state.taskBucket || 'all');
    } else if (view === 'scoring') {
      await renderScoringView(main, role, uid);
    } else if (view === 'points') {
      await renderPointsView(main);
    } else if (view === 'designer-performance') {
      if (role === 'designer') await EMIE.actions.renderDesignerPersonalPerformance(main);
      else await EMIE.actions.renderAdminDesignerPerformance(main);
    } else if (view === 'admin' || view === 'logs') {
      await renderAdmin(main, role, uid);
    } else main.replaceChildren();
  } catch (e) {
    if (EMIE.state.renderId !== renderId) return;
    console.error('渲染错误:', e);
    main.innerHTML = `<div class="empty"><div class="empty-icon">❌</div><p>加载失败: ${escHtml(e.message)}</p></div>`;
    return;
  } finally {
    finishPageRender();
  }

  // 徽章刷新失败时保留已完成的页面。
  if (EMIE.state.renderId === renderId) await refreshNavigationBadges().catch(() => {});
}

document.getElementById('mainContent')?.addEventListener('animationend', event => {
  if (event.target === event.currentTarget && event.animationName === 'pageEnter') {
    event.currentTarget.classList.remove('page-entered');
  }
});

// ==================== 徽章更新 ====================

EMIE.registerActions({
  refreshNavigationBadges,
  refreshAfterMutation,
  updateProjectRow,
  renderProjectRow,
  resetPageRender,
  render,
});

const registerEventAction = EMIE.actions.registerEventAction;
if (registerEventAction) {
  registerEventAction('project-row-open', (event, element) => {
    if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return;
    event.stopPropagation();
    if (event.type === 'keydown') event.preventDefault();
    openListItemDetail(element.dataset.projectType, Number(element.dataset.projectId));
  });
  registerEventAction('project-planner-accept', (event, element) => {
    event.stopPropagation();
    plannerAcceptFromList(Number(element.dataset.projectId));
  });
  registerEventAction('project-pause-toggle', (event, element) => {
    event.stopPropagation();
    const action = element.dataset.projectStatus === 'paused' ? resumeProject : pauseProject;
    action(Number(element.dataset.projectId));
  });
}

EMIE.registerModule('dashboardProjects', {
  refreshAfterMutation,
  updateProjectRow,
  renderProjectRow,
  render,
});
