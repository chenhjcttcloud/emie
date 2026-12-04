const EMIE = window.EMIE;
const roleLabel = (...args) => EMIE.actions.roleLabel(...args);
const taskDeliveryLabel = (...args) => EMIE.actions.taskDeliveryLabel(...args);
const apiGet = (...args) => EMIE.actions.apiGet(...args);
const getTaskStatusInfo = (...args) => EMIE.actions.getTaskStatusInfo(...args);
const formatDate = (...args) => EMIE.actions.formatDate(...args);
const fmtDT = (...args) => EMIE.actions.fmtDT(...args);
const getCurrentUserId = (...args) => EMIE.actions.getCurrentUserId(...args);
const openProjectDetail = (...args) => EMIE.actions.openProjectDetail(...args);
const taskAccept = (...args) => EMIE.actions.taskAccept(...args);
const taskDeliver = (...args) => EMIE.actions.taskDeliver(...args);
const taskRedeliver = (...args) => EMIE.actions.taskRedeliver(...args);
const taskCorrectDelivery = (...args) => EMIE.actions.taskCorrectDelivery(...args);
const taskConfirmRevision = (...args) => EMIE.actions.taskConfirmRevision(...args);
const taskCancelReject = (...args) => EMIE.actions.taskCancelReject(...args);
const taskApprove = (...args) => EMIE.actions.taskApprove(...args);
const closeM = (...args) => EMIE.actions.closeM(...args);
const escHtml = (...args) => EMIE.actions.escHtml(...args);
const matchesSearchText = (...args) => EMIE.actions.matchesSearchText(...args);
const isDateInRange = (...args) => EMIE.actions.isDateInRange(...args);
const compareTaskPriority = (...args) => EMIE.actions.compareTaskPriority(...args);

function latestTaskSubmissionTime(task) {
  return task.deliveryVersions?.[0]?.submittedAt || task.submittedForReviewAt;
}

async function renderDesignerTasks(main, uid, bucket = 'all', role = EMIE.state.currentRole,
                                   endpoint = '/projects/my-subtasks', readOnly = false) {
  const renderId = EMIE.state.renderId;
  const marketView = endpoint === '/projects/task-market';
  let rows = await apiGet(endpoint);
  if (EMIE.state.renderId !== renderId) return;
  if (!readOnly && role === 'designer' && endpoint === '/projects/my-subtasks') {
    const marketRows = await apiGet('/projects/task-market');
    if (EMIE.state.renderId !== renderId) return;
    const known = new Set(rows.map(task => Number(task.id)));
    rows = rows.concat(marketRows.filter(task => !known.has(Number(task.id))));
  }
  let myTasks = rows.map(task => ({
    ...task,
    projectName: (task.projectName || '').substring(0, 30),
    _unassigned: task.allocationStatus === 'market_open'
  }));

  if (bucket === 'pending') myTasks = myTasks.filter(t => ['pending', 'delivered', 'submitted_for_review', 'planner_approved'].includes(t.status));
  if (bucket === 'completed') myTasks = myTasks.filter(t => ['approved', 'completed'].includes(t.status));
  myTasks.sort(compareTaskPriority);

  EMIE.dashboardState.designerTasksReadOnly = readOnly;
  const taskEmoji = role === 'promotion' ? '📣' : role === 'supplychain' ? '🛒' : role === 'planner' ? '📋' : '🎨';
  const pageTitle = marketView ? '接单市场' : endpoint === '/projects/department-subtasks' ? '其他子任务' : bucket === 'pending' ? '待处理子任务' : bucket === 'completed' ? '已完成子任务' : '我的子任务';
  main.innerHTML = `
    <h2 style="font-size:22px;margin-bottom:20px;">${taskEmoji} ${pageTitle} <span style="font-size:14px;color:var(--gray-400);font-weight:400;">(${myTasks.length})</span></h2>
    <div class="filter-bar">
      ${marketView ? '<button class="btn btn-primary btn-sm" data-emie-action="click:task-market-refresh">↻ 刷新</button>' : ''}
      ${!marketView && bucket !== 'completed' ? `<select class="form-select" data-emie-action="change:designer-filter" style="min-width:120px;" id="designerTaskFilter" aria-label="任务归属">
        <option value="all">全部任务</option>
        <option value="unassigned">待认领</option>
        <option value="mine">我的任务</option>
      </select>` : ''}
      ${bucket === 'all' ? `<select class="form-select" data-emie-action="change:designer-filter" style="min-width:120px;" id="designerTaskStatusFilter">
        <option value="all">全部状态</option>
        <option value="pending">待接单</option>
        <option value="accepted">进行中</option>
        <option value="delivered">待验收</option>
        <option value="planner_approved">待企划确认（历史）</option>
        <option value="sales_approved">销售已验收</option>
        <option value="admin_approved">管理员已验收</option>
        <option value="rejected">已驳回</option><option value="revision_requested">待修改</option>
        <option value="completed">已完成</option>
        <option value="approved">已通过</option>
      </select>` : ''}
      <select class="form-select" data-emie-action="change:designer-filter" style="min-width:120px;" id="designerTaskTypeFilter">
        <option value="all">全部项目类型</option>
        <option value="channel_custom">渠道定制单</option>
        <option value="regular">公司常规品</option>
      </select>
      <input class="form-input" placeholder="🔍 搜索任务名/项目号..." data-emie-action="input:designer-filter" style="min-width:180px;" id="designerTaskSearch">
      <div class="designer-task-date-filter" role="group" aria-label="日期筛选">
        ${marketView ? '' : `<div class="designer-task-date-basis" id="designerTaskDateBasis" role="radiogroup" aria-label="日期筛选依据">
          <label><input type="radio" name="designerTaskDateBasis" value="submitted" data-emie-action="change:designer-filter" checked><span>最新提交</span></label>
          <label><input type="radio" name="designerTaskDateBasis" value="planned" data-emie-action="change:designer-filter"><span>计划完成</span></label>
        </div>`}
        <div class="designer-task-date-range">
          <input type="date" class="form-input" id="designerTaskDateStart" data-emie-action="change:designer-filter" title="${marketView ? '计划完成日期起' : '筛选开始日期'}" aria-label="${marketView ? '计划完成日期起' : '筛选开始日期'}">
          <span aria-hidden="true">至</span>
          <input type="date" class="form-input" id="designerTaskDateEnd" data-emie-action="change:designer-filter" title="${marketView ? '计划完成日期止' : '筛选结束日期'}" aria-label="${marketView ? '计划完成日期止' : '筛选结束日期'}">
        </div>
      </div>
      <button class="btn btn-outline btn-sm" data-emie-action="click:designer-reset">↺ 重置</button>
    </div>
    <div id="designerTaskContainer">${renderDesignerTaskCards(myTasks, readOnly)}</div>
    ${endpoint === '/projects/department-subtasks' ? '<div id="designerTaskPagination" class="project-pagination"></div>' : ''}
  `;
  EMIE.dashboardState.designerTaskCache = myTasks;
  EMIE.dashboardState.designerTaskFilteredCache = myTasks;
  EMIE.dashboardState.designerTaskPage = 0;
  if (endpoint === '/projects/department-subtasks') renderDesignerTaskPage();
}

function renderDesignerTaskPage(list = EMIE.dashboardState.designerTaskFilteredCache || EMIE.dashboardState.designerTaskCache || []) {
  const pageSize = 10;
  const pages = Math.max(1, Math.ceil(list.length / pageSize));
  const page = Math.min(Math.max(EMIE.dashboardState.designerTaskPage || 0, 0), pages - 1);
  EMIE.dashboardState.designerTaskPage = page;
  const container = document.getElementById('designerTaskContainer');
  if (container) container.innerHTML = renderDesignerTaskCards(list.slice(page * pageSize, (page + 1) * pageSize), EMIE.dashboardState.designerTasksReadOnly === true);
  const pagination = document.getElementById('designerTaskPagination');
  if (pagination) pagination.innerHTML = list.length > pageSize ? `<span>共 ${list.length} 个子任务 · ${page + 1} / ${pages} 页</span><div><button class="btn btn-outline btn-sm" ${page <= 0 ? 'disabled' : ''} data-emie-action="click:designer-page" data-page="${page - 1}">上一页</button><button class="btn btn-outline btn-sm" ${page >= pages - 1 ? 'disabled' : ''} data-emie-action="click:designer-page" data-page="${page + 1}">下一页</button></div>` : '';
}

async function renderTaskMarket(main, role, uid) {
  const readOnly = role !== 'designer';
  await renderDesignerTasks(main, uid, 'all', role, '/projects/task-market', readOnly);
}

function filterDesignerTasks() {
  clearTimeout(filterDesignerTasks._timer);
  const renderId = EMIE.state.renderId;
  filterDesignerTasks._timer = setTimeout(() => {
    if (EMIE.state.renderId === renderId) applyFilterDesignerTasks();
  }, 350);
}

function applyFilterDesignerTasks() {
  const filter = document.getElementById('designerTaskFilter')?.value || 'all';
  const status = document.getElementById('designerTaskStatusFilter')?.value || 'all';
  const projectType = document.getElementById('designerTaskTypeFilter')?.value || 'all';
  const q = document.getElementById('designerTaskSearch')?.value || '';
  const filterBySubmission = document.querySelector('#designerTaskDateBasis input:checked')?.value === 'submitted';
  const dateStart = document.getElementById('designerTaskDateStart')?.value;
  const dateEnd = document.getElementById('designerTaskDateEnd')?.value;
  let list = EMIE.dashboardState.designerTaskCache || [];

  if (filter === 'unassigned') list = list.filter(t => t._unassigned);
  else if (filter === 'mine') list = list.filter(t => !t._unassigned);
  if (status !== 'all') list = list.filter(t => status === 'delivered'
    ? ['delivered', 'submitted_for_review', 'planner_approved'].includes(t.status)
    : t.status === status);
  if (projectType !== 'all') list = list.filter(t => t.projectType === projectType);

  if (q) list = list.filter(t => matchesSearchText(q, t.id, t.projectId, t.name, t.projectName, t.details, t.designerName));
  if (dateStart || dateEnd) {
    list = list.filter(t => isDateInRange(filterBySubmission ? latestTaskSubmissionTime(t) : t.plannedDate, dateStart, dateEnd));
  }
  EMIE.dashboardState.designerTaskFilteredCache = list;

  const c = document.getElementById('designerTaskContainer');
  if (EMIE.dashboardState.designerTasksReadOnly && document.getElementById('designerTaskPagination')) {
    EMIE.dashboardState.designerTaskPage = 0;
    renderDesignerTaskPage(list);
  } else if (c) c.innerHTML = renderDesignerTaskCards(list, EMIE.dashboardState.designerTasksReadOnly === true);
}

function resetDesignerTaskFilters() {
  const filterEl = document.getElementById('designerTaskFilter');
  const statusEl = document.getElementById('designerTaskStatusFilter');
  const typeEl = document.getElementById('designerTaskTypeFilter');
  const searchEl = document.getElementById('designerTaskSearch');
  const defaultDateBasisEl = document.querySelector('#designerTaskDateBasis input[value="submitted"]');
  const dateStartEl = document.getElementById('designerTaskDateStart');
  const dateEndEl = document.getElementById('designerTaskDateEnd');
  if (filterEl) filterEl.value = 'all';
  if (statusEl) statusEl.value = 'all';
  if (typeEl) typeEl.value = 'all';
  if (searchEl) searchEl.value = '';
  if (defaultDateBasisEl) defaultDateBasisEl.checked = true;
  if (dateStartEl) dateStartEl.value = '';
  if (dateEndEl) dateEndEl.value = '';
  filterDesignerTasks();
}

function renderDesignerTaskCards(tasks, readOnly = false) {
  if (!tasks.length) return `<div class="empty"><div class="empty-icon">🎉</div><p>暂无子任务</p></div>`;
  const groups = [
    { icon: '📥', label: '待接单', cls: 'task-group-pending', open: true, statuses: ['pending'] },
    { icon: '🔄', label: '进行中', cls: 'task-group-active', open: true, statuses: ['accepted', 'rejected', 'revision_requested'] },
    { icon: '📤', label: '待验收', cls: 'task-group-delivered', open: true, statuses: ['delivered', 'submitted_for_review', 'planner_approved', 'sales_approved', 'admin_approved'] },
    { icon: '✅', label: '已完成', cls: 'task-group-done', open: false, statuses: ['approved', 'completed'] },
  ];
  const visibleGroups = groups.map(group => ({ ...group, tasks: tasks.filter(task => group.statuses.includes(task.status)) })).filter(group => group.tasks.length);
  return `<div class="designer-task-summary">${visibleGroups.map(group => `<div class="designer-task-summary-item ${group.cls}"><span>${group.icon}</span><strong>${group.tasks.length}</strong><small>${group.label}</small></div>`).join('')}</div>
    <div class="designer-task-groups">${visibleGroups.map(group => `<details class="designer-task-group ${group.cls}" ${group.open ? 'open' : ''}><summary><span class="designer-task-group-title">${group.icon} ${group.label}</span><span class="designer-task-group-count">${group.tasks.length} 个</span><span class="designer-task-group-chevron">⌄</span></summary><div class="designer-task-group-body">${renderDesignerTaskCardsFlat(group.tasks, readOnly)}</div></details>`).join('')}</div>`;
}

function renderDesignerTaskCardsFlat(tasks, readOnly = false) {
  if (!tasks.length) return `<div class="empty"><div class="empty-icon">🎉</div><p>暂无子任务</p></div>`;
  const plannerView = EMIE.state.currentRole === 'planner';
  return `<div class="subtask-list">
      ${tasks.map(t => {
        const tsi = getTaskStatusInfo(t.status);
        const modificationCount = Array.isArray(t.rejectionRecords) ? t.rejectionRecords.length : 0;
        const deliveryVersions = Array.isArray(t.deliveryVersions) ? t.deliveryVersions : [];
        const latestDelivery = deliveryVersions[0];
        const latestSubmittedAt = latestTaskSubmissionTime(t);
        const rejectionRecords = Array.isArray(t.rejectionRecords) ? t.rejectionRecords : [];
        const activeRejection = [...rejectionRecords].reverse().find(record => !record.cancelled && record.cycleId);
        const isRedelivering = t.status === 'accepted' && (t.pendingChangeBonusRequestId || rejectionRecords.some(record => !record.cancelled));
        const canCancelRejection = !readOnly && t.status === 'rejected' && activeRejection?.reviewerRole === EMIE.state.currentRole && (
          (EMIE.state.currentRole === 'planner' && String(t.plannerId || '') === String(getCurrentUserId()))
          || (EMIE.state.currentRole === 'sales' && t.projectType === 'channel_custom' && String(t.salesId || '') === String(getCurrentUserId()))
          || (EMIE.state.currentRole === 'admin' && t.projectType !== 'channel_custom')
        );
        return `<div class="subtask-card" style="${t._unassigned ? 'border-left:3px solid var(--warning);' : ''}">
          <div class="subtask-header">
            <div class="subtask-name">${t._unassigned ? '📋' : tsi.icon} 子任务：${escHtml(t.name || '-')} <span class="subtask-project-inline">（所属项目：${escHtml(t.projectName || '未命名项目')}）</span> <span style="font-size:11px;color:var(--gray-400);font-weight:400;">#${t.id}</span></div>
            <span class="badge ${t._unassigned ? 'badge-pending' : tsi.cls}">${t._unassigned ? '待接单' : tsi.label}</span>
          </div>
          <div class="subtask-meta">
            <div class="subtask-meta-item">👤 ${plannerView ? '产品企划' : '负责人'}：<strong>${plannerView ? (t.plannerName || '<span style="color:var(--warning);">待指定</span>') : (t.designerName || '<span style="color:var(--warning);">待认领</span>')}</strong>${!plannerView && t.assigneeRole ? `<span style="display:inline-block;margin-left:6px;padding:1px 6px;border-radius:8px;font-size:10px;font-weight:500;${t.assigneeRole === 'supplychain' ? 'background:#F0FDFA;color:#0D9488;' : t.assigneeRole === 'planner' ? 'background:#EFF6FF;color:#1D4ED8;' : t.assigneeRole === 'promotion' ? 'background:#F5F3FF;color:#7C3AED;' : t.assigneeRole === 'sales' ? 'background:#FFF7ED;color:#C2410C;' : 'background:#FEF2F2;color:#DC2626;'}">${t.assigneeRole === 'supplychain' ? '供应链' : t.assigneeRole === 'planner' ? '企划' : t.assigneeRole === 'promotion' ? '产品推广' : t.assigneeRole === 'sales' ? '销售' : '设计师'}</span>` : ''}</div>
            ${t.relation ? `<div class="subtask-meta-item">🔗 我的关系：<strong>${t.relationLabel || (t.relation === 'publisher' ? '我发布的任务' : t.relation === 'market' ? '接单市场' : t.relation === 'department_member' ? '部门成员关联任务' : '我负责的任务')}</strong></div>` : ''}
            <div class="subtask-meta-item">🕒 发布时间：<strong>${fmtDT(t.relation === 'market' && t.marketPublishedAt ? t.marketPublishedAt : t.createdAt) || '-'}</strong></div>
            <div class="subtask-meta-item">📅 ${t.status === 'rejected' && t.rejectionRecords?.length && t.rejectionRecords[t.rejectionRecords.length - 1]?.requiredCompletionDate ? '驳回后要求完成' : '计划完成'}：<strong>${formatDate(t.status === 'rejected' && t.rejectionRecords?.length ? (t.rejectionRecords[t.rejectionRecords.length - 1].requiredCompletionDate || t.plannedDate) : t.plannedDate)}</strong></div>
            ${latestSubmittedAt ? `<div class="subtask-meta-item">最新成果提交：<strong>${fmtDT(latestSubmittedAt)}</strong></div>` : ''}
            ${t.actualDate ? `<div class="subtask-meta-item">✅ 实际完成：<strong>${formatDate(t.actualDate)}</strong></div>` : ''}
          </div>
          ${renderTaskPointSummary(t)}
          ${t.details ? `<div style="font-size:13px;color:var(--gray-600);margin-top:8px;">📝 ${escHtml(t.details)}</div>` : ''}
          ${renderTaskReviewComment(t)}
          ${renderTaskRejectionHistory(t, { compact: true })}
          ${taskDetailFiles(t.pendingChangeReferenceImagesJson, true)}
          ${taskDetailFiles(t.pendingChangeAttachmentsJson, false, '修改附件')}
          ${latestDelivery ? `<div style="margin-top:12px;padding:10px 12px;border:1px solid var(--gray-200);border-radius:8px;background:var(--gray-50);"><div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;"><strong style="font-size:13px;">${escHtml(taskDeliveryRounds(deliveryVersions, rejectionRecords).at(-1)?.label || '最新提交')} · 最新成果</strong><span style="font-size:11px;color:var(--gray-400);">${fmtDT(latestDelivery.submittedAt)}</span></div><div style="font-size:12px;color:var(--gray-700);white-space:pre-wrap;">${escHtml(latestDelivery.deliverables || '未填写文字交付内容')}</div>${taskDetailFiles(latestDelivery.referenceImagesJson, true, taskDeliveryLabel(t, latestDelivery))}${taskDetailFiles(latestDelivery.attachmentsJson, false)}</div>` : ''}
          <div class="subtask-actions">
            ${!readOnly && t.status === 'pending' && !t._unassigned && String(t.designerId || '') === String(getCurrentUserId()) ? `<button class="btn btn-primary btn-sm" data-emie-action="click:designer-accept" data-project-id="${t.projectId}" data-task-id="${t.id}">✅ 接单</button>` : ''}
            ${!readOnly && t._unassigned ? `<button class="btn btn-success btn-sm" data-emie-action="click:designer-accept-market" data-project-id="${t.projectId}" data-task-id="${t.id}" data-task-snapshot="${escHtml(JSON.stringify(t))}">⚡ 抢单</button>` : ''}
            ${EMIE.actions.canWithdrawAcceptedTask(t, { readOnly }) ? `<button class="btn btn-warning btn-sm" data-emie-action="click:designer-withdraw" data-project-id="${t.projectId}" data-task-id="${t.id}">↩️ 退单</button>` : ''}
            ${!readOnly && t.status === 'accepted' && t.designerId === getCurrentUserId() ? (isRedelivering ? `<button class="btn btn-primary btn-sm" data-emie-action="click:designer-redeliver" data-project-id="${t.projectId}" data-task-id="${t.id}">📤 重新交付</button>` : `<button class="btn btn-primary btn-sm" data-emie-action="click:designer-deliver" data-project-id="${t.projectId}" data-task-id="${t.id}">📤 交付成果</button>`) : ''}
            ${!readOnly && EMIE.state.currentRole === 'designer' && String(t.designerId || '') === String(getCurrentUserId()) && ['rejected', 'revision_requested'].includes(t.status) ? `<button class="btn btn-warning btn-sm" data-emie-action="click:designer-revision" data-project-id="${t.projectId}" data-task-id="${t.id}">🛠️ 确认修改</button>` : ''}
            ${canCancelRejection ? `<button class="btn btn-outline btn-sm" data-emie-action="click:designer-cancel-reject" data-project-id="${t.projectId}" data-task-id="${t.id}" data-cycle-id="${activeRejection.cycleId}">↩️ 撤销驳回</button>` : ''}
        ${!readOnly && ['delivered', 'submitted_for_review'].includes(t.status) && t.designerId === getCurrentUserId() ? `<button class="btn btn-outline btn-sm" data-emie-action="click:designer-correct" data-project-id="${t.projectId}" data-task-id="${t.id}">📝 更正当前交付</button>` : ''}
            ${plannerView && String(t.plannerId || '') === String(getCurrentUserId()) && (!t.assigneeRole || t.assigneeRole === 'designer') && t.status === 'completed' ? `<button class="btn btn-outline btn-sm" data-emie-action="click:designer-request-change" data-project-id="${t.projectId}" data-task-id="${t.id}">修改</button>` : ''}
            ${t.status !== 'completed' ? `<button class="btn btn-outline btn-sm" data-emie-action="click:designer-detail" data-task-id="${t.id}"${readOnly ? ' data-read-only="true"' : ''}>查看子任务详情${modificationCount ? `（${modificationCount}）` : ''}</button>` : ''}
            ${t.status !== 'completed' ? `<button class="btn btn-outline btn-sm" data-emie-action="click:designer-detail-project" data-project-id="${t.projectId}">查看项目</button>` : ''}
          </div>
        </div>`;
      }).join('')}
    </div>`;
}

function taskDetailFiles(json, images, label) {
  const renderer = images ? EMIE.actions.renderSubTaskImages : EMIE.actions.renderTaskAttachments;
  return typeof renderer === 'function' && json ? renderer(json, label) : '';
}

function rejectionPointInfo(record) {
  if (record.withPoints === true) {
    return `本次加分：${record.pointRuleDescription || record.pointRuleCode || '积分规则'}（${record.pointRuleCode || '未知编号'}） · ${Number(record.points || 0)} 分`;
  }
  return record.withPoints === false ? '本次不加分' : '';
}

const rejectionRoleNames = {
  planner: '产品企划', sales: '销售', admin: '管理员', designer: '设计师', supplychain: '供应链', promotion: '产品推广',
};

function taskRejectionRecords(task) {
  return Array.isArray(task.rejectionRecords) ? task.rejectionRecords : [];
}

function renderTaskReviewComment(task, { redelivery = false } = {}) {
  const comment = task.reviewComments;
  if (!comment) return '';
  const records = taskRejectionRecords(task);
  const latest = [...records].reverse().find(record => !record.cancelled);
  const rejected = task.status === 'rejected' || (task.status === 'accepted' && latest?.reason === comment);
  if (rejected && latest?.reason === comment) return '';
  const revision = !rejected && (task.status === 'revision_requested' || task.pendingChangeBonusRequestId);
  if (redelivery && latest?.reason === comment) return '';
  const label = revision ? '当前修改意见' : rejected || redelivery ? '驳回意见' : '验收意见';
  return `<div class="review-box ${rejected || redelivery ? 'rejected' : 'approved'}"><strong>${label}：</strong>${escHtml(comment)}</div>`;
}

function renderRejectionSnapshot(record, task) {
  const submittedFiles = taskDetailFiles(record.referenceImagesJson, true, taskDeliveryLabel(task, record)) + taskDetailFiles(record.attachmentsJson, false);
  const rejectionFiles = taskDetailFiles(record.rejectionReferenceImagesJson, true) + taskDetailFiles(record.rejectionAttachmentsJson, false);
  if (!record.deliverables && !submittedFiles && !rejectionFiles) return '';
  return `<details class="task-rejection-snapshot"><summary>查看当轮提交与附件</summary>
    ${record.deliverables || submittedFiles ? `<div class="task-rejection-snapshot-content"><div class="detail-label">当轮提交内容 · ${escHtml(record.submittedByName || task.designerName || '-')}</div>
      ${record.legacy ? '<small>历史记录创建时未保存独立快照，附件展示为当前可恢复内容。</small>' : ''}
      ${record.deliverables ? `<p>${escHtml(record.deliverables)}</p>` : ''}${submittedFiles}</div>` : ''}
    ${rejectionFiles ? `<div class="task-rejection-snapshot-content"><div class="detail-label">驳回参考图与附件</div>${rejectionFiles}</div>` : ''}
  </details>`;
}

function renderTaskRejectionHistory(task, { compact = false, showDetails } = {}) {
  const records = [...taskRejectionRecords(task)].reverse();
  if (!records.length) return '';
  const renderRecord = record => {
    const reviewer = [rejectionRoleNames[record.reviewerRole] || record.reviewerRole, record.reviewerName]
      .filter(Boolean).join(' · ');
    const metadata = [reviewer, record.reviewedAt ? fmtDT(record.reviewedAt) : '',
      record.requiredCompletionDate ? `要求完成：${formatDate(record.requiredCompletionDate)}` : '',
      rejectionPointInfo(record)].filter(Boolean);
    const attempt = record.attemptNo == null ? '驳回意见' : `第 ${record.attemptNo} 次驳回`;
    const cancellation = [record.cancelledByName, record.cancelledAt ? fmtDT(record.cancelledAt) : '']
      .filter(Boolean).join(' · ');
    return `<article class="task-rejection-record${record.cancelled ? ' is-cancelled' : ''}">
      <div class="task-rejection-heading"><strong>${escHtml(attempt)}</strong>${record.cancelled ? '<span>已撤销</span>' : ''}</div>
      ${metadata.length ? `<div class="task-rejection-meta">${escHtml(metadata.join(' · '))}</div>` : ''}
      <p class="task-rejection-reason">${escHtml(record.reason || '未填写驳回意见')}</p>
      ${record.cancelled && cancellation ? `<div class="task-rejection-meta">撤销：${escHtml(cancellation)}</div>` : ''}
      ${compact ? '' : typeof showDetails === 'function' ? showDetails(record) : renderRejectionSnapshot(record, task)}
    </article>`;
  };
  if (compact) {
    const latest = records.find(record => !record.cancelled) || records[0];
    const earlier = records.filter(record => record !== latest);
    return `<section class="task-rejection-history is-compact" aria-label="驳回记录">${renderRecord(latest)}
      ${earlier.length ? `<details class="task-rejection-previous"><summary>其他驳回记录（${earlier.length}）</summary>${earlier.map(renderRecord).join('')}</details>` : ''}
    </section>`;
  }
  return `<section class="task-rejection-history" aria-label="驳回记录"><div class="delivery-section-heading">驳回记录（${records.length}）</div>
    ${records.map(renderRecord).join('')}
  </section>`;
}

function deliveryPointNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? String(Math.round((number + Number.EPSILON) * 100) / 100) : '0';
}

function deliveryPointAmount(value) {
  return `${Number(value) > 0 ? '+' : ''}${deliveryPointNumber(value)} 分`;
}

function taskDeliveryRounds(versions = [], rejectionRecords = []) {
  const chronological = [...versions].reverse();
  if (chronological.every(version => version.versionNo != null)) {
    chronological.sort((left, right) => Number(left.versionNo) - Number(right.versionNo));
  }
  const rounds = [];
  chronological.forEach(version => {
    if (version.submissionType !== 'correction' || !rounds.length) rounds.push({ versions: [] });
    rounds[rounds.length - 1].versions.push(version);
  });
  const activeRecords = rejectionRecords.filter(record => !record.cancelled);
  const newestActiveRecords = [...activeRecords].reverse();
  const sameId = (left, right) => left != null && right != null && String(left) === String(right);
  const linksToRejection = (version, record) => sameId(version.rejectionCycleId, record.cycleId)
    || sameId(version.rejectionRecordId, record.id);
  const rejectsVersion = (record, round) => round?.versions.some(version => sameId(record.rejectedDeliveryVersionId, version.id));
  const timestamp = value => value ? Date.parse(String(value).replace(' ', 'T')) : NaN;
  rounds.forEach((round, index) => {
    round.first = round.versions[0];
    round.current = round.versions[round.versions.length - 1];
    round.confirmation = [...round.versions].reverse().find(version => version.confirmedAt) || round.current;
    round.revisionNo = round.versions.find(version => Number(version.revisionNo) > 0)?.revisionNo;
    round.origin = [...round.versions].reverse().find(version => ['initial', 'revision', 'rejection'].includes(version.submissionOrigin))?.submissionOrigin
      || (round.revisionNo ? 'revision' : round.first.submissionType === 'initial' ? 'initial'
        : round.first.submissionType === 'redelivery' ? 'rejection' : 'unknown');
    const previous = rounds[index - 1];
    const next = rounds[index + 1];
    const hasRequirementLink = round.versions.some(version => version.rejectionCycleId != null || version.rejectionRecordId != null);
    const linkedRequirement = hasRequirementLink
      ? rejectionRecords.find(record => round.versions.some(version => linksToRejection(version, record))) : null;
    round.cancelledRequirement = linkedRequirement?.cancelled === true;
    // A points request can survive several rejections. Delivery, cycle and record IDs identify the round.
    round.requirement = hasRequirementLink ? (round.cancelledRequirement ? null : linkedRequirement)
      : round.origin === 'rejection' ? newestActiveRecords.find(record => rejectsVersion(record, previous))
        || newestActiveRecords.find(record => record.rejectedDeliveryVersionId == null
          && timestamp(record.reviewedAt) <= timestamp(round.first.submittedAt)
          && (!previous || timestamp(record.reviewedAt) >= timestamp(previous.current.submittedAt))) : null;
    if (linkedRequirement && !round.cancelledRequirement) round.origin = 'rejection';
    round.rejection = newestActiveRecords.find(record => rejectsVersion(record, round))
      || newestActiveRecords.find(record => record.rejectedDeliveryVersionId == null && record !== round.requirement
        && next?.versions.some(version => linksToRejection(version, record)))
      || activeRecords.find(record => record.rejectedDeliveryVersionId == null && record !== round.requirement
        && timestamp(record.reviewedAt) >= timestamp(round.current.submittedAt)
        && (!next || timestamp(record.reviewedAt) < timestamp(next.versions[0].submittedAt)));
    const awarded = round.versions.filter(version => version.pointStatus === 'awarded');
    round.awardedPoints = awarded.reduce((total, version) => total + Number(version.awardedPoints || 0), 0);
    round.pointStatus = awarded.length ? 'awarded' : round.current.pointStatus || 'unrecorded';
    round.label = round.origin === 'revision' && round.revisionNo ? `第 ${round.revisionNo} 次修改`
      : round.origin === 'initial' ? '首次交付'
      : round.origin === 'rejection' ? '驳回后重交'
      : round.origin === 'revision' ? '修改后提交' : '历史交付';
  });
  return rounds;
}

function deliveryRoundPointsText(round) {
  if (round.pointStatus === 'awarded') return `已入账 ${deliveryPointAmount(round.awardedPoints)}`;
  if (round.pointStatus === 'no_points') return '本次无积分';
  if (round.rejection && !round.confirmation.confirmedAt) return '未入账';
  if (round.pointStatus === 'missing') return '未查到入账';
  if (round.pointStatus === 'unrecorded') return '历史积分未记录';
  const expected = round.current.expectedPoints;
  return expected == null ? '分数未记录'
    : Number(expected) === 0 && !round.current.pointRuleCode ? '本次无积分'
    : `预计 ${deliveryPointAmount(expected)}`;
}

function deliveryRoundStatus(round) {
  const points = deliveryRoundPointsText(round);
  if (round.pointStatus === 'awarded') return points;
  if (round.rejection && !round.confirmation.confirmedAt) return `已驳回 · ${points}`;
  if (round.pointStatus === 'missing') return `已验收 · ${points}`;
  if (round.pointStatus === 'unrecorded' || round.confirmation.confirmedAt) return points;
  return `待验收 · ${points}`;
}

function deliveryConfirmationText(version) {
  if (!version.confirmedAt) return '';
  const name = version.confirmedByName || version.confirmedBy || '确认人未记录';
  return `${name} · ${fmtDT(version.confirmedAt)}`;
}

function renderTaskPointSummary(task, options = {}) {
  const summary = task.pointSummary;
  const manualDeduction = Math.abs(Number(summary?.manualAdjustmentPoints) || 0);
  const canLinkDeduction = EMIE.state.currentRole === 'admin' && summary?.hasPositiveAwards === true;
  const rounds = taskDeliveryRounds(task.deliveryVersions || [], task.rejectionRecords || []);
  const latest = rounds[rounds.length - 1];
  const pendingRequest = task.pendingChangeBonusRequestId;
  const pendingDelivery = latest && ['pending', 'no_points'].includes(latest.pointStatus)
    && !latest.confirmation.confirmedAt && !latest.rejection;
  const pendingSubmitted = pendingRequest && latest?.current.pointRequestId === pendingRequest && pendingDelivery;
  let pending = '';
  if (pendingRequest) {
    const revisionNo = pendingSubmitted ? latest.revisionNo : null;
    const label = Number(revisionNo) > 0 ? `第 ${revisionNo} 次修改` : '本次修改';
    const expected = pendingSubmitted ? latest.current.expectedPoints : task.pendingChangeBonusPoints;
    const points = task.pendingChangeRuleCode || (pendingSubmitted && latest.current.pointRuleCode)
      ? (expected == null ? '积分待确认' : `预计 ${deliveryPointAmount(expected)}`) : '本次无积分';
    const stage = pendingSubmitted ? '待验收' : task.status === 'revision_requested' || task.status === 'rejected' ? '待修改' : '修改中';
    pending = `${label} · ${stage} · ${points}`;
  } else if (pendingDelivery) {
    pending = `${latest.label} · ${deliveryRoundStatus(latest)}`;
  } else if (!rounds.length && task.basePointSnapshot != null) {
    pending = `预计基础积分 ${deliveryPointNumber(task.basePointSnapshot)} 分 · 验收后入账`;
  }
  const breakdown = summary ? [
    `首次 ${deliveryPointNumber(summary.basePoints)} 分`,
    `修改 ${deliveryPointNumber(summary.changePoints)} 分`,
    ...(Number(summary.otherPoints) ? [`其他 ${deliveryPointNumber(summary.otherPoints)} 分`] : []),
  ].join(' + ') : '';
  return `<div class="task-point-summary" data-point-task-id="${escHtml(task.id)}"${summary ? ` data-awarded-points="${deliveryPointNumber(summary.awardedPoints)}"` : ''}>
    <div class="task-point-total"><span>累计已入账</span><strong>${summary ? `${deliveryPointNumber(summary.awardedPoints)}<small> 分</small>` : '记录待补充'}</strong>${rounds.length && options.historyLink !== false ? `<button type="button" class="task-point-history-link" data-emie-action="click:designer-history" data-task-id="${task.id}">交付与积分记录 ›</button>` : ''}</div>
    ${breakdown ? `<div class="task-point-breakdown">${escHtml(breakdown)}${manualDeduction ? ` − 手动扣回 ${deliveryPointNumber(manualDeduction)} 分` : ''}</div>` : ''}
    ${pending ? `<div class="task-point-pending">${escHtml(pending)}</div>` : latest ? `<div class="task-point-latest">最近：${escHtml(latest.label)} · ${escHtml(deliveryRoundStatus(latest))}</div>` : ''}
    ${summary?.hasUntrackedAwards ? `<div class="task-point-note">原始发分中有 ${deliveryPointNumber(summary.untrackedPoints)} 分未关联具体交付。</div>` : ''}
    ${canLinkDeduction ? `<div class="task-point-note"><button type="button" class="task-point-history-link" data-emie-action="click:designer-link-adjustment" data-task-id="${escHtml(task.id)}">关联已有扣分</button></div>` : ''}
  </div>`;
}

function renderDeliveryRounds(versions, rejectionRecords = [], task = {},
  { showLatestDelivery = true, expandLatest = true } = {}) {
  const rounds = taskDeliveryRounds(versions, rejectionRecords);
  const reviewerMeta = record => [rejectionRoleNames[record?.reviewerRole] || record?.reviewerRole,
    record?.reviewerName, record?.reviewedAt ? fmtDT(record.reviewedAt) : ''].filter(Boolean).join(' · ');
  const submittedMeta = version => [version.submittedByName || task.designerName || '提交人未记录',
    version.submittedAt ? fmtDT(version.submittedAt) : '时间未记录'].join(' · ');
  return rounds.length ? `<div class="delivery-round-list">${[...rounds].reverse().map((round, index) => {
    const latest = index === 0;
    const current = round.current;
    const confirmation = round.confirmation;
    const history = round.versions.slice(0, -1).reverse();
    const requirement = round.origin === 'rejection'
      ? (round.cancelledRequirement ? '' : round.requirement?.reason || current.rejectionReason || round.first.rejectionReason)
      : current.changeReason || round.first.changeReason;
    const requirementImages = round.origin === 'rejection' ? round.requirement?.rejectionReferenceImagesJson
      : current.changeReferenceImagesJson || round.first.changeReferenceImagesJson;
    const requirementAttachments = round.origin === 'rejection' ? round.requirement?.rejectionAttachmentsJson
      : current.changeAttachmentsJson || round.first.changeAttachmentsJson;
    const requirementMeta = reviewerMeta(round.requirement);
    const rule = current.pointRuleDescription || current.pointRuleCode;
    const awaitingConfirmation = ['pending', 'no_points'].includes(round.pointStatus) && !confirmation.confirmedAt;
    const confirmationText = deliveryConfirmationText(confirmation);
    const rejection = round.rejection;
    const rejectionMeta = reviewerMeta(rejection);
    const reviewState = confirmationText || round.pointStatus === 'awarded' || round.pointStatus === 'missing' ? 'confirmed'
      : rejection ? 'rejected' : awaitingConfirmation ? 'pending' : 'unrecorded';
    const reviewLabel = { confirmed: '已验收', rejected: '已驳回', pending: '待验收', unrecorded: '验收未记录' }[reviewState];
    const currentLabel = current.versionNo != null ? `第 ${current.versionNo} 版` : '本轮最新版本';
    const pointsClass = `delivery-point-status is-${escHtml(round.pointStatus)}`;
    const pointsText = escHtml(deliveryRoundPointsText(round));
    const reviewMeta = confirmationText || (rejection ? rejectionMeta || '驳回人和时间未记录'
      : reviewState === 'pending' ? '等待企划验收' : '历史验收人和时间未记录');
    return `<details class="delivery-round${latest ? ' is-latest' : ''}" data-delivery-round="${escHtml(String(round.first.versionNo || round.first.id || index))}" data-point-status="${escHtml(round.pointStatus)}"${latest && expandLatest ? ' open' : ''}>
      <summary class="delivery-round-summary">
        <div class="delivery-round-heading"><span class="delivery-round-number">第 ${rounds.length - index} 轮</span><strong>${escHtml(round.label)}</strong>
          <span class="delivery-round-outcome"><span class="delivery-round-review-status is-${reviewState}">${reviewLabel}</span> <span class="${pointsClass}">${pointsText}</span></span>
          ${history.length ? `<span class="delivery-correction-count">含 ${history.length} 次更正</span>` : ''}</div>
        <div class="delivery-round-meta"><span>提交 ${escHtml(submittedMeta(current))}</span>${confirmationText ? `<span>验收 ${escHtml(confirmationText)}</span>`
          : rejectionMeta ? `<span>驳回 ${escHtml(rejectionMeta)}</span>` : ''}</div>
      </summary>
      <div class="delivery-round-body">
        ${requirement ? `<section class="delivery-round-step is-requirement"><h4>${round.origin === 'rejection' ? '重交依据 · 上一轮驳回理由' : '本轮修改要求'}</h4>
          ${requirementMeta ? `<div class="delivery-step-meta">${escHtml(requirementMeta)}</div>` : ''}
          <p>${escHtml(requirement)}</p>${taskDetailFiles(requirementImages, true)}${taskDetailFiles(requirementAttachments, false, round.origin === 'rejection' ? '驳回附件' : '修改附件')}</section>` : ''}
        ${latest && !showLatestDelivery ? `<div class="delivery-round-current-note">${escHtml(currentLabel)}的成果和附件见上方「交付进度」</div>`
          : `<section class="delivery-round-step is-delivery"><h4>本轮成果 · ${escHtml(currentLabel)}</h4>
            ${current.changeSummary ? `<p>修正说明：${escHtml(current.changeSummary)}</p>` : ''}
            <p>${escHtml(current.deliverables || '未填写文字交付内容')}</p>${taskDetailFiles(current.referenceImagesJson, true, taskDeliveryLabel(task, current))}${taskDetailFiles(current.attachmentsJson, false)}</section>`}
        <section class="delivery-round-step${rejection ? ' is-rejection' : ''}"><h4>${rejection ? '本轮驳回理由' : '本轮验收'}</h4>
          <div class="delivery-step-meta">${escHtml(reviewMeta)}</div>
          ${confirmation.reviewComments && confirmation.reviewComments !== rejection?.reason ? `<p>${escHtml(confirmation.reviewComments)}</p>` : ''}
          ${rejection ? `<p class="delivery-rejection-reason">${escHtml(rejection.reason || '未填写驳回理由')}</p>` : ''}</section>
        <section class="delivery-round-step is-points"><h4>本轮积分</h4><strong class="${pointsClass}">${pointsText}</strong>
          ${rule ? `<div class="delivery-step-meta">规则：${escHtml(rule)}${current.pointRuleCode && current.pointRuleDescription ? `（${escHtml(current.pointRuleCode)}）` : ''}</div>` : ''}
          ${confirmation.awardedAt ? `<div class="delivery-step-meta">入账时间 ${fmtDT(confirmation.awardedAt)}</div>` : ''}
          ${round.pointStatus === 'missing' ? '<p class="task-point-note">本轮验收已记录，积分流水待核对。</p>' : ''}</section>
        ${history.length ? `<details class="delivery-correction-history"><summary>查看本轮旧版本（${history.length}）</summary>
          ${history.map(version => `<div class="delivery-correction-item">
            <strong class="delivery-correction-heading">${version.versionNo != null ? `第 ${escHtml(String(version.versionNo))} 版 · ` : ''}${version.submissionType === 'correction' ? '更正提交' : '本轮原始提交'}</strong>
            <div class="delivery-step-meta">${escHtml(submittedMeta(version))}</div>
            ${version.changeSummary ? `<p>修正说明：${escHtml(version.changeSummary)}</p>` : ''}
            <p>${escHtml(version.deliverables || '未填写文字交付内容')}</p>${taskDetailFiles(version.referenceImagesJson, true, taskDeliveryLabel(task, version))}${taskDetailFiles(version.attachmentsJson, false)}</div>`).join('')}
        </details>` : ''}
      </div>
    </details>`;
  }).join('')}</div>` : '';
}

function findDeliveryTask(taskId) {
  const projectTask = EMIE.projectState.currentProjectDetail?.tasks?.find(item => Number(item.id) === Number(taskId));
  const dashboardTask = (EMIE.dashboardState.designerTaskCache || []).find(item => Number(item.id) === Number(taskId));
  return document.getElementById('projectDetailModal') ? projectTask || dashboardTask : dashboardTask || projectTask;
}

function openDeliveryHistory(taskId) {
  if (document.getElementById('deliveryHistoryModal')) return;
  const task = findDeliveryTask(taskId);
  if (!task) return;
  const versions = Array.isArray(task.deliveryVersions) ? task.deliveryVersions : [];
  const records = Array.isArray(task.rejectionRecords) ? task.rejectionRecords : [];
  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.id = 'deliveryHistoryModal';
  modal.innerHTML = `<div class="modal delivery-history-modal"><div class="modal-header"><button class="modal-close" data-emie-action="click:designer-history-close">✕</button><div class="modal-header-left"><div class="modal-title">交付与积分记录 · ${escHtml(task.name || '-')}</div><div class="delivery-history-hint">从最近一轮开始显示。每轮可查看成果、验收结果和旧版本。</div></div></div><div class="modal-body">${renderTaskPointSummary(task, { historyLink: false })}${renderTaskRejectionHistory(task)}${renderDeliveryRounds(versions, records, task) || '<div class="empty"><p>暂无交付记录</p></div>'}</div><div class="modal-footer"><button class="btn btn-primary" data-emie-action="click:designer-history-close">关闭</button></div></div>`;
  document.body.appendChild(modal);
}

const manualAdjustmentModalId = 'taskManualAdjustmentModal';
const taskManualAdjustmentPath = taskId => `/point-governance/sub-tasks/${taskId}/manual-adjustments`;

async function openTaskManualAdjustment(taskId) {
  if (EMIE.state.currentRole !== 'admin' || document.getElementById(manualAdjustmentModalId)) return;
  const task = findDeliveryTask(taskId);
  if (!task?.pointSummary?.hasPositiveAwards) return;
  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.id = manualAdjustmentModalId;
  modal.dataset.taskId = taskId;
  modal.dataset.projectId = task.projectId ?? EMIE.projectState.currentProjectDetail?.id ?? '';
  modal.innerHTML = `<div class="modal">
    <div class="modal-header"><div class="modal-header-left"><div class="modal-title">关联已有扣分</div><div class="modal-subtitle">${escHtml(task.name || '子任务')}</div></div><button class="modal-close" type="button" data-emie-action="click:designer-link-adjustment-close">✕</button></div>
    <div class="modal-body">
      <div data-adjustment-options role="status">正在加载扣分记录…</div>
      <p class="task-detail-text" data-adjustment-reason aria-live="polite" hidden></p>
      <p class="task-detail-text" data-adjustment-error role="alert" hidden></p>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" type="button" data-emie-action="click:designer-link-adjustment-close">关闭</button><button class="btn btn-primary" type="button" data-emie-action="click:designer-link-adjustment-submit" disabled>确认关联</button></div>
  </div>`;
  document.body.appendChild(modal);
  const options = modal.querySelector('[data-adjustment-options]');
  try {
    const adjustments = await apiGet(taskManualAdjustmentPath(taskId), { fresh: true });
    if (!modal.isConnected || modal.dataset.modalClosing === '1') return;
    if (!adjustments.length) {
      options.textContent = '暂无可关联的手动扣分记录。';
      return;
    }
    options.removeAttribute('role');
    options.innerHTML = `<label class="form-label" for="taskManualAdjustmentSelect">选择扣分记录</label>
      <select class="form-select" id="taskManualAdjustmentSelect" data-emie-action="change:designer-link-adjustment-select">
        <option value="">请选择</option>
        ${adjustments.map(adjustment => {
          const date = String(adjustment.createdAt ?? '时间未记录').replace('T', ' ').slice(0, 16);
          const label = `${deliveryPointAmount(adjustment.points)} · ${date} · ${adjustment.userId} · #${adjustment.id}`;
          return `<option value="${escHtml(adjustment.id)}" data-reason="${escHtml(adjustment.reason || '未填写')}">${escHtml(label)}</option>`;
        }).join('')}
      </select>
      <p class="form-hint">关联后按扣回后的分数显示，使用已经入账的扣分记录。</p>`;
  } catch (error) {
    options.textContent = `扣分记录加载失败：${error.message}`;
  }
}

function selectTaskManualAdjustment(select) {
  const modal = select.closest('.modal-overlay');
  const reason = modal.querySelector('[data-adjustment-reason]');
  reason.hidden = !select.value;
  reason.textContent = select.value ? `备注：${select.selectedOptions[0].dataset.reason}` : '';
  modal.querySelector('[data-adjustment-error]').hidden = true;
  modal.querySelector('[data-emie-action="click:designer-link-adjustment-submit"]').disabled = !select.value;
}

async function submitTaskManualAdjustment(button) {
  const modal = button.closest('.modal-overlay');
  const select = modal.querySelector('#taskManualAdjustmentSelect');
  if (button.disabled || !select?.value) return;
  const taskId = Number(modal.dataset.taskId);
  const projectId = Number(modal.dataset.projectId);
  const errorMessage = modal.querySelector('[data-adjustment-error]');
  errorMessage.hidden = true;
  select.disabled = button.disabled = true;
  button.textContent = '关联中…';
  try {
    await EMIE.actions.apiPut(`${taskManualAdjustmentPath(taskId)}/${encodeURIComponent(select.value)}`, {});
  } catch (error) {
    errorMessage.textContent = `关联失败：${error.message}`;
    errorMessage.hidden = false;
    select.disabled = button.disabled = false;
    button.textContent = '确认关联';
    return;
  }
  closeM(manualAdjustmentModalId);
  try {
    await EMIE.actions.refreshAfterMutation(projectId);
    await refreshVisibleTaskPointSummaries(projectId, taskId);
  } catch (error) {
    EMIE.actions.showSystemAlert('扣分已关联。请重新打开子任务查看积分。');
  }
}

async function refreshVisibleTaskPointSummaries(projectId, taskId) {
  const summaries = document.querySelectorAll(`[data-point-task-id="${taskId}"]`);
  if (!summaries.length) return;
  const projectModal = document.getElementById('projectDetailModal');
  const detail = projectModal?.dataset.assistantProjectId === String(projectId)
    ? EMIE.projectState.currentProjectDetail : await apiGet(`/projects/${projectId}`, { fresh: true });
  const task = detail?.tasks?.find(item => Number(item.id) === taskId);
  if (!task) return;
  const cachedTask = (EMIE.dashboardState.designerTaskCache || []).find(item => Number(item.id) === taskId);
  if (cachedTask) cachedTask.pointSummary = task.pointSummary;
  summaries.forEach(summary => {
    if (summary.closest('#projectDetailModal')) return;
    const historyLink = Boolean(summary.querySelector('[data-emie-action="click:designer-history"]'));
    summary.outerHTML = renderTaskPointSummary(task, { historyLink });
  });
}

function renderSubTaskDetailBody(task, { projectId = task.projectId, projectStatus = task.projectStatus,
  readOnly = false, showRejectionDetails, collaborationSummary } = {}) {
  const versions = Array.isArray(task.deliveryVersions) ? task.deliveryVersions : [];
  const records = taskRejectionRecords(task);
  const latestRound = taskDeliveryRounds(versions, records).at(-1);
  const latest = latestRound?.current;
  const awaitingReview = ['delivered', 'submitted_for_review'].includes(task.status);
  const canCorrect = awaitingReview && !readOnly && projectId != null
    && ['designer', 'supplychain', 'planner', 'promotion'].includes(EMIE.state.currentRole)
    && EMIE.actions.hasPermission('subtask.redeliver')
    && task.designerId && String(task.designerId) === String(getCurrentUserId())
    && !['paused', 'terminated', 'pending_terminate'].includes(projectStatus);
  const redelivering = task.status === 'accepted' && (task.pendingChangeBonusRequestId || records.some(record => !record.cancelled));
  const reworking = redelivering || ['rejected', 'revision_requested'].includes(task.status);
  const status = getTaskStatusInfo(task.status);
  const statusText = awaitingReview ? '等待企划验收' : redelivering ? '待重新交付' : status.label || '状态未记录';
  const statusHint = canCorrect ? '本轮验收前可多次更正，企划将看到最新版本。' : ({
    rejected: '请查看下方驳回意见，再提交新的成果。',
    planner_approved: '产品企划已确认，等待后续验收。',
    completed: versions.length ? '本轮交付已完成，历史成果可在下方查看。' : '本轮交付已完成。',
  }[task.status] || '');
  const submittedAt = latest?.submittedAt || task.submittedForReviewAt;
  const confirmation = latestRound?.confirmation;
  const reviewedBy = confirmation?.confirmedByName || confirmation?.confirmedBy;
  const deliverables = task.deliverables ?? latest?.deliverables;
  const { referenceImages, deliveryImages } = EMIE.actions.getSubTaskImageGroups(task);
  const attachments = task.attachmentsJson ?? latest?.attachmentsJson;
  const files = taskDetailFiles(deliveryImages, true, taskDeliveryLabel(task, latest)) + taskDetailFiles(attachments, false);
  const matchesLatest = latest && (latest.deliverables == null || latest.deliverables === deliverables)
    && (latest.referenceImagesJson == null || latest.referenceImagesJson === versions[0]?.referenceImagesJson)
    && (latest.attachmentsJson == null || latest.attachmentsJson === attachments);
  const reviewComment = renderTaskReviewComment(task);
  const changeFiles = taskDetailFiles(task.pendingChangeReferenceImagesJson, true)
    + taskDetailFiles(task.pendingChangeAttachmentsJson, false, '修改附件');
  const basicDetails = [
    ['负责人', task.designerName || '待分配'],
    ...(task.publisherName ? [['发布人', task.publisherName]] : []),
    ['计划完成', formatDate(task.plannedDate)],
    ...(task.actualDate ? [['实际完成', formatDate(task.actualDate)]] : []),
  ];
  const pointDetails = task.pointRuleCode ? [
    ['积分规则', task.pointRuleCode], ['预计基础积分', `${deliveryPointNumber(task.basePointSnapshot)} 分`],
    ...(collaborationSummary ? [['合作分配', collaborationSummary]] : []),
    ['积分归属月份', task.milestoneMonth || '按实际入账月份'],
  ] : [];
  const renderDetails = fields => `<dl class="task-detail-fields">${fields.map(([label, value]) =>
    `<div><dt>${escHtml(label)}</dt><dd>${escHtml(value)}</dd></div>`).join('')}</dl>`;
  return `<section class="task-detail-panel task-detail-current">
    <div class="task-detail-progress">
      <div><h2>交付进度</h2><span class="badge task-detail-state ${status.cls}">${escHtml(statusText)}</span></div>
      ${canCorrect ? `<button type="button" class="btn btn-primary" data-emie-action="click:designer-correct" data-project-id="${escHtml(projectId)}" data-task-id="${escHtml(task.id)}">更正当前交付</button>` : ''}
      ${EMIE.actions.canWithdrawAcceptedTask(task, { readOnly }) ? `<button type="button" class="btn btn-warning" data-emie-action="click:designer-withdraw" data-project-id="${escHtml(projectId)}" data-task-id="${escHtml(task.id)}">↩️ 退单</button>` : ''}
    </div>
    ${statusHint ? `<p class="task-detail-hint">${escHtml(statusHint)}</p>` : ''}
    <div class="task-detail-output">
      <div class="task-detail-output-heading"><h3>${reworking ? '最近提交 · ' : ''}${escHtml(taskDeliveryLabel(task, latest))}</h3>${matchesLatest && latest.versionNo != null ? `<span class="task-detail-version">第 ${escHtml(latest.versionNo)} 版</span>` : ''}</div>
      ${submittedAt ? `<div class="task-detail-meta">${escHtml(latest?.submittedByName || task.designerName || '提交人未记录')} 提交于 ${escHtml(fmtDT(submittedAt))}</div>` : ''}
      ${confirmation?.confirmedAt ? `<div class="task-detail-meta">${reviewedBy ? `${escHtml(reviewedBy)} 验收于 ` : '验收时间 '}${escHtml(fmtDT(confirmation.confirmedAt))}</div>` : ''}
      ${deliverables ? `<p class="task-detail-text">${escHtml(deliverables)}</p>` : ''}
      ${latest?.submissionType === 'correction' && latest.changeSummary ? `<div class="task-detail-meta">更正说明 · ${escHtml(latest.changeSummary)}</div>` : ''}
      ${files || (deliverables ? '' : `<p class="task-detail-hint">${submittedAt ? '暂无文字说明或附件' : '暂无交付成果'}</p>`)}
    </div>
  </section>
  ${records.length || reviewComment || changeFiles ? `<section class="task-detail-panel task-detail-feedback">
    <h2>验收与反馈</h2>${reviewComment}${changeFiles}${renderTaskRejectionHistory(task, { showDetails: showRejectionDetails })}
  </section>` : ''}
  <section class="task-detail-panel task-detail-points">
    <h2>积分</h2>${renderTaskPointSummary(task, { historyLink: false })}
    ${pointDetails.length ? `<details class="task-detail-rule"><summary>查看积分规则与分配</summary>${renderDetails(pointDetails)}</details>` : ''}
  </section>
  ${versions.length ? `<section class="task-detail-panel task-detail-history">
    <h2>历次交付</h2><p class="task-detail-hint">按最近提交排序，展开可查看本轮验收、积分和旧版本。</p>
    ${renderDeliveryRounds(versions, records, task, { showLatestDelivery: !matchesLatest, expandLatest: false })}
  </section>` : ''}
  <section class="task-detail-panel task-detail-info">
    <h2>任务信息</h2>${renderDetails(basicDetails)}
    <h3>任务要求</h3><p class="task-detail-text">${escHtml(task.details || '未填写')}</p>
    ${taskDetailFiles(referenceImages, true)}
    ${task.assignmentReason ? `<h3>指派／立项说明</h3><p class="task-detail-text">${escHtml(task.assignmentReason)}</p>` : ''}
  </section>`;
}

function openPublishedSubTaskDetail(taskId, { readOnly = false } = {}) {
  if (document.getElementById('publishedSubTaskDetailModal')) return;
  const task = (EMIE.dashboardState.designerTaskCache || []).find(item => Number(item.id) === Number(taskId));
  if (!task) return;
  const deliveryVersions = Array.isArray(task.deliveryVersions) ? task.deliveryVersions : [];
  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.id = 'publishedSubTaskDetailModal';
  modal.dataset.assistantProjectId = String(task.projectId);
  modal.dataset.assistantTaskId = String(task.id);
  modal.innerHTML = `
    <div class="modal task-detail-drawer">
      <div class="modal-header">
        <button class="modal-close" data-emie-action="click:designer-detail-close">✕</button>
        <div class="modal-header-left">
          <div class="task-detail-kicker">子任务 #${task.id} · ${escHtml(task.projectName || '未命名项目')}</div>
          <div class="modal-title">${escHtml(task.name || '子任务详情')}</div>
        </div>
      </div>
      <div class="modal-body task-detail-body">${renderSubTaskDetailBody(task, { readOnly })}</div>
      <div class="modal-footer">
        <button class="btn btn-outline" data-emie-action="click:designer-detail-project" data-project-id="${task.projectId}">查看所属项目</button>
        ${deliveryVersions.length ? `<button class="btn btn-outline" data-emie-action="click:designer-history" data-task-id="${task.id}">交付与积分记录</button>` : ''}
        ${EMIE.state.currentRole === 'designer' && task.status === 'pending' ? `<button class="btn btn-primary" data-emie-action="click:designer-accept" data-project-id="${task.projectId}" data-task-id="${task.id}">✅ 接单</button>` : ''}
        ${EMIE.state.currentRole === 'planner' && ['delivered', 'submitted_for_review', 'planner_approved'].includes(task.status) ? `<button class="btn btn-success" data-emie-action="click:designer-approve" data-project-id="${task.projectId}" data-task-id="${task.id}" data-project-type="${escHtml(task.projectType || 'regular')}">✅ 验收通过</button>` : ''}
        <button class="btn btn-primary" data-emie-action="click:designer-detail-close">关闭</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  // 详情抽屉的关闭按钮直接绑定兜底事件，兼容部分旧页面缓存未加载声明式事件运行时的情况。
  modal.querySelector('.modal-close')?.addEventListener('click', () => closeM('publishedSubTaskDetailModal'));
  modal.addEventListener('click', event => {
    if (event.target === modal) closeM('publishedSubTaskDetailModal');
  });
}




EMIE.registerActions({
  renderDesignerTasks,
  renderTaskMarket,
  filterDesignerTasks,
  applyFilterDesignerTasks,
  resetDesignerTaskFilters,
  renderDesignerTaskCards,
  renderDesignerTaskPage,
  renderDesignerTaskPage,
  openPublishedSubTaskDetail,
  openDeliveryHistory,
  renderTaskPointSummary,
  renderDeliveryRounds,
  renderSubTaskDetailBody,
  renderTaskReviewComment,
  renderTaskRejectionHistory,
});

EMIE.registerModule('dashboardDesigner', {
  renderDesignerTasks,
  renderTaskMarket,
  filterDesignerTasks,
  resetDesignerTaskFilters,
  renderDesignerTaskCards,
  openPublishedSubTaskDetail,
  openDeliveryHistory,
});

const registerEventAction = EMIE.actions.registerEventAction;
if (registerEventAction) {
  registerEventAction('designer-filter', () => filterDesignerTasks());
  registerEventAction('designer-reset', () => resetDesignerTaskFilters());
  registerEventAction('task-market-refresh', () => {
    const main = document.querySelector('#mainContent, main');
    if (main) renderTaskMarket(main, EMIE.state.currentRole, getCurrentUserId());
  });
  registerEventAction('designer-accept', (_event, el) => taskAccept(Number(el.dataset.projectId), Number(el.dataset.taskId)));
  registerEventAction('designer-withdraw', (_event, el) => EMIE.actions.withdrawAcceptedTask(Number(el.dataset.projectId), Number(el.dataset.taskId)));
  registerEventAction('designer-deliver', (_event, el) => taskDeliver(Number(el.dataset.projectId), Number(el.dataset.taskId)));
  registerEventAction('designer-redeliver', (_event, el) => taskRedeliver(Number(el.dataset.projectId), Number(el.dataset.taskId)));
  registerEventAction('designer-revision', (_event, el) => taskConfirmRevision(Number(el.dataset.projectId), Number(el.dataset.taskId)));
  registerEventAction('designer-cancel-reject', (_event, el) => taskCancelReject(Number(el.dataset.projectId), Number(el.dataset.taskId), Number(el.dataset.cycleId)));
  registerEventAction('designer-detail-close', () => closeM('publishedSubTaskDetailModal'));
  registerEventAction('designer-history-close', () => closeM('deliveryHistoryModal'));
  registerEventAction('designer-request-change', (_event, el) => EMIE.actions.openTaskChangeBonus(Number(el.dataset.projectId), Number(el.dataset.taskId)));
  registerEventAction('designer-history', (_event, el) => openDeliveryHistory(Number(el.dataset.taskId)));
  registerEventAction('designer-link-adjustment', (_event, el) => openTaskManualAdjustment(Number(el.dataset.taskId)));
  registerEventAction('designer-link-adjustment-close', () => closeM(manualAdjustmentModalId));
  registerEventAction('designer-link-adjustment-select', (_event, el) => selectTaskManualAdjustment(el));
  registerEventAction('designer-link-adjustment-submit', (_event, el) => submitTaskManualAdjustment(el));
  registerEventAction('designer-detail-project', (_event, el) => openProjectDetail(Number(el.dataset.projectId)));
  registerEventAction('designer-approve', (_event, el) =>
    taskApprove(Number(el.dataset.projectId), Number(el.dataset.taskId), el.dataset.projectType));
  registerEventAction('designer-accept-market', (_event, el) => {
    let snapshot;
    try { snapshot = JSON.parse(el.dataset.taskSnapshot || '{}'); } catch (_) { snapshot = undefined; }
    taskAccept(Number(el.dataset.projectId), Number(el.dataset.taskId), snapshot);
  });
  registerEventAction('designer-correct', (_event, el) => taskCorrectDelivery(
    Number(el.dataset.projectId), Number(el.dataset.taskId), el.closest('.task-detail-drawer')?.parentElement));
  registerEventAction('designer-detail', (_event, el) => openPublishedSubTaskDetail(
    Number(el.dataset.taskId), { readOnly: el.dataset.readOnly === 'true' }));
  registerEventAction('designer-page', (_event, el) => { EMIE.dashboardState.designerTaskPage = Number(el.dataset.page); renderDesignerTaskPage(); });
}
