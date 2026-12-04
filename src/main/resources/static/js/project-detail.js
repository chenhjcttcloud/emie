const EMIE = window.EMIE;
const getCurrentUserName = (...args) => EMIE.actions.getCurrentUserName(...args);
const getCurrentUserId = (...args) => EMIE.actions.getCurrentUserId(...args);
const apiGet = (...args) => EMIE.actions.apiGet(...args);
const apiPost = (...args) => EMIE.actions.apiPost(...args);
const apiPut = (...args) => EMIE.actions.apiPut(...args);
const openEditProject = (...args) => EMIE.actions.openEditProject(...args);
const tryOpenModal = (...args) => EMIE.actions.tryOpenModal(...args);
const doneOpenModal = (...args) => EMIE.actions.doneOpenModal(...args);
const apiDelete = (...args) => EMIE.actions.apiDelete(...args);
const getTaskStatusInfo = (...args) => EMIE.actions.getTaskStatusInfo(...args);
const formatDate = (...args) => EMIE.actions.formatDate(...args);
const fmtDT = (...args) => EMIE.actions.fmtDT(...args);
const fmtSize = (...args) => EMIE.actions.fmtSize(...args);
const escHtml = (...args) => EMIE.actions.escHtml(...args);
const displayText = (...args) => EMIE.actions.displayText(...args);
const escJsString = (...args) => EMIE.actions.escJsString(...args);
const closeM = (...args) => EMIE.actions.closeM(...args);
const refreshAfterMutation = (...args) => EMIE.actions.refreshAfterMutation(...args);
const render = (...args) => EMIE.actions.render(...args);
const openFilePreview = (...args) => EMIE.actions.openFilePreview(...args);
const showDownloadOptions = (...args) => EMIE.actions.showDownloadOptions(...args);
const shareProject = (...args) => EMIE.actions.shareProject(...args);
const addSubTask = (...args) => EMIE.actions.addSubTask(...args);
const editTask = (...args) => EMIE.actions.editTask(...args);
const deleteTask = (...args) => EMIE.actions.deleteTask(...args);
const withdrawMarketTask = (...args) => EMIE.actions.withdrawMarketTask(...args);
const taskAccept = (...args) => EMIE.actions.taskAccept(...args);
const taskDeliver = (...args) => EMIE.actions.taskDeliver(...args);
const taskRedeliver = (...args) => EMIE.actions.taskRedeliver(...args);
const taskConfirmRevision = (...args) => EMIE.actions.taskConfirmRevision(...args);
const taskApprove = (...args) => EMIE.actions.taskApprove(...args);
const taskReject = (...args) => EMIE.actions.taskReject(...args);
const taskCancelReject = (...args) => EMIE.actions.taskCancelReject(...args);
const taskCorrectDelivery = (...args) => EMIE.actions.taskCorrectDelivery(...args);
const renderTaskPointSummary = (...args) => EMIE.actions.renderTaskPointSummary(...args);
const renderSubTaskDetailBody = (...args) => EMIE.actions.renderSubTaskDetailBody(...args);
const clearSWRCache = (...args) => EMIE.actions.clearSWRCache(...args);

function projectViewerKey() {
  return `${EMIE.state.currentRole}:${getCurrentUserId()}`;
}

function isProjectPlannerOwner(detail) {
  return EMIE.state.currentRole === 'planner'
    && !!getCurrentUserId() && String(detail.plannerId || '') === String(getCurrentUserId());
}

function isProjectCollaborator(detail) {
  return EMIE.state.currentRole === 'planner' && !!getCurrentUserId()
    && (detail.collaborators || []).some(user => String(user.userId) === String(getCurrentUserId()));
}

function canCreateProjectSubTasks(detail) {
  return (isProjectPlannerOwner(detail) || isProjectCollaborator(detail))
    && EMIE.actions.hasPermission('subtask.create');
}

function canManageProjectTask(detail, task) {
  return EMIE.state.currentRole === 'admin' || isProjectPlannerOwner(detail)
    || (isProjectCollaborator(detail) && String(task.publisherId || '') === String(getCurrentUserId()));
}

function canReviewProjectTask(detail, task) {
  return isProjectPlannerOwner(detail)
    || (isProjectCollaborator(detail) && String(task.publisherId || '') === String(getCurrentUserId()));
}

function canEditProjectCollaborators(detail) {
  return EMIE.state.currentRole === 'admin' || isProjectPlannerOwner(detail);
}

function renderProjectCollaborators(detail) {
  const collaborators = detail.collaborators || [];
  return `<section class="detail-section">
    <div class="detail-section-title">协作企划
      ${canEditProjectCollaborators(detail) ? `<button type="button" class="btn btn-outline btn-sm" style="margin-left:auto;" data-emie-action="click:detail-collaborators-edit" data-project-id="${detail.id}">编辑协作企划</button>` : ''}
    </div>
    <p style="font-size:13px;color:var(--gray-600);">${collaborators.length ? collaborators.map(user => escHtml(user.name || user.userId)).join('、') : '尚未设置协作企划'}</p>
    ${collaborators.length ? '<p class="form-hint">协作企划可创建、管理并审核自己发布的子任务；项目负责人仍可审核全部子任务。</p>' : ''}
  </section>`;
}

async function openProjectCollaborators(projectId) {
  if (!tryOpenModal('projectCollaboratorsModal')) return;
  const viewer = projectViewerKey();
  try {
    const [detail, users] = await Promise.all([apiGet(`/projects/${projectId}`), apiGet('/users')]);
    if (projectViewerKey() !== viewer) { doneOpenModal('projectCollaboratorsModal'); return; }
    if (!canEditProjectCollaborators(detail)) throw new Error('仅项目负责人或管理员可调整协作企划');
    const selected = new Set((detail.collaborators || []).map(user => String(user.userId)));
    const candidates = new Map((users.planner || []).filter(user => user.userId !== detail.plannerId
      && (!user.status || user.status === 'active')).map(user => [String(user.userId), user]));
    for (const user of detail.collaborators || []) {
      if (!candidates.has(String(user.userId))) candidates.set(String(user.userId), user);
    }
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.id = 'projectCollaboratorsModal';
    modal.dataset.viewerKey = viewer;
    modal.innerHTML = `<div class="modal">
      <div class="modal-header"><button class="modal-close" data-emie-action="click:detail-collaborators-close">✕</button><div class="modal-header-left"><div class="modal-title">编辑协作企划</div></div></div>
      <div class="modal-body">
        <p class="form-hint" style="margin-bottom:16px;">选中的企划可查看本项目，创建、分配、管理并审核自己发布的子任务。新增协作人会收到通知，项目负责人仍可审核全部子任务。</p>
        <div id="projectCollaboratorsError" role="alert" style="color:var(--danger);margin-bottom:12px;" hidden></div>
        <div class="checkbox-group">${[...candidates.values()].map(user => `<label class="checkbox-item ${selected.has(String(user.userId)) ? 'checked' : ''}">
          <input type="checkbox" name="projectCollaborator" value="${escHtml(user.userId)}" style="display:block;accent-color:var(--primary);" ${selected.has(String(user.userId)) ? 'checked' : ''} data-emie-action="change:detail-collaborator-toggle"><span>${escHtml(user.name || user.userId)}</span>
        </label>`).join('')}</div>
        ${candidates.size ? '' : '<p class="form-hint">暂无其他在职产品企划。</p>'}
      </div>
      <div class="modal-footer"><button class="btn btn-outline" data-emie-action="click:detail-collaborators-close">取消</button><button class="btn btn-primary" data-emie-action="click:detail-collaborators-save" data-project-id="${projectId}">保存协作企划</button></div>
    </div>`;
    document.body.appendChild(modal);
    doneOpenModal('projectCollaboratorsModal');
  } catch (error) {
    doneOpenModal('projectCollaboratorsModal');
    if (projectViewerKey() === viewer) EMIE.actions.showSystemAlert('加载协作企划失败：' + error.message);
  }
}

async function saveProjectCollaborators(projectId) {
  const modal = document.getElementById('projectCollaboratorsModal');
  const viewer = projectViewerKey();
  if (!modal || modal.dataset.viewerKey !== viewer) return;
  const error = modal.querySelector('#projectCollaboratorsError');
  const userIds = [...modal.querySelectorAll('input[name="projectCollaborator"]:checked')].map(input => input.value);
  error.hidden = true;
  try {
    const detail = await apiPut(`/projects/${projectId}/collaborators`, { userIds });
    if (projectViewerKey() !== viewer || !modal.isConnected) return;
    closeM('projectCollaboratorsModal');
    clearSWRCache();
    const body = document.querySelector('#projectDetailModal .modal-body');
    const actions = document.getElementById('detailActions');
    if (body) body.innerHTML = renderProjectDetailContent(detail);
    if (actions) actions.innerHTML = renderProjectActions(detail);
    await refreshAfterMutation(projectId);
  } catch (failure) {
    if (projectViewerKey() !== viewer || !modal.isConnected) return;
    error.textContent = failure.message || '协作企划保存失败，请重试';
    error.hidden = false;
  }
}

function formatProjectIp(ipName, ipSubOptions) {
  if (!ipName) return '无IP';
  try {
    const subOptions = JSON.parse(ipSubOptions || '[]');
    return Array.isArray(subOptions) && subOptions.length ? `${ipName} / ${subOptions.join('、')}` : ipName;
  } catch (e) {
    return ipName;
  }
}

function taskPointSummary(task) {
  if (!task?.pointRuleCode) return '';
  const base = Number(task.basePointSnapshot || 0);
  const estimated = base;
  const labels = { TASK_APPROVED: '通用任务（验收完成）', A1: '包装整套设计', A2: '包装单项设计', A3: '包装修改/刀模/箱规', A4: '包装多语言版', A5: '详情页全套设计', A6: '详情页局部/改版', A7: '主图/单张卖点图', A8: '海报/立牌/单页', A9: '展会物料整套', A10: 'UI界面/灯珠图案/待机页', A11: 'AI生图/场景图/推广图', B1: '原创产品设计', B2: '外采产品IP化设计', B3: '新增SKU/配色衍生', B4: '展会样品/客户定制产品', B5: '3D建模渲染出图', B6: '3D公仔建模/输出', E1: '执行类任务', E2: '执行类任务', E3: '执行类任务', E4: '执行类任务', S1: '特殊专项任务' };
  const code = String(task.pointRuleCode).toUpperCase();
  if (code.startsWith('D20_')) return `${code} · ${estimated} 分`;
  return `${code}（${labels[code] || '积分任务'}） · ${estimated} 分`;
}

function taskCollaborationSummary(task) {
  try {
    const rows = JSON.parse(task?.collaboratorAllocationsJson || '[]');
    if (!Array.isArray(rows) || !rows.length) return '主负责人 100%';
    const used = rows.reduce((sum, item) => sum + Number(item.ratio || 0), 0);
    return [`主负责人 ${100 - used}%`, ...rows.map(item => `${item.name || item.userId} ${Number(item.ratio || 0)}%`)].join(' · ');
  } catch (_) { return '比例快照异常'; }
}

function renderProjectRelatedRoles(detail) {
  const groups = { designer: [], supplychain: [], promotion: [] };
  const seen = { designer: new Set(), supplychain: new Set(), promotion: new Set() };
  (detail.tasks || []).forEach(task => {
    const role = String(task.assigneeRole || 'designer').toLowerCase();
    if (!groups[role]) return;
    const name = task.designerName || task.designerId;
    const key = String(task.designerId || name || '').trim();
    if (name && key && !seen[role].has(key)) {
      seen[role].add(key);
      groups[role].push(name);
    }
  });
  const entries = [];
  groups.designer.forEach((name, index) => entries.push({ label: `设计师${index + 1}`, name, tone: 'blue' }));
  if (groups.supplychain.length) entries.push({ label: '供应链', name: groups.supplychain.join('、'), tone: 'teal' });
  if (groups.promotion.length) entries.push({ label: '产品推广', name: groups.promotion.join('、'), tone: 'purple' });
  if (!entries.length) return '';
  const tones = { blue: ['#EFF6FF', '#1D4ED8'], teal: ['#F0FDFA', '#0D9488'], purple: ['#F5F3FF', '#7C3AED'] };
  return `<div class="detail-section" style="margin-top:14px;"><div class="detail-section-title">👥 项目关联角色</div><div style="display:flex;flex-wrap:wrap;gap:10px;">${entries.map(entry => { const tone = tones[entry.tone]; return `<div style="display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:10px;background:${tone[0]};color:${tone[1]};min-width:150px;"><span style="font-size:12px;font-weight:700;">${entry.label}</span><span style="font-size:13px;font-weight:600;">${escHtml(entry.name)}</span></div>`; }).join('')}</div></div>`;
}

// ==================== 项目详情 ====================
async function openProjectDetail(pid, taskId) {
  if (!tryOpenModal('projectDetailModal')) return;
  try {
    const detail = await apiGet(`/projects/${pid}`);

    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.id = 'projectDetailModal';
    modal.dataset.assistantProjectId = String(detail.id);
    modal.innerHTML = `
    <button class="modal-close-float" data-emie-action="click:detail-close">✕</button>
      <div class="modal modal-lg">
        <div class="modal-header">
          <div class="modal-header-left"><div class="modal-title">#${detail.id} ${detail.type === 'channel_custom' ? '📦 渠道定制项目' : '🏭 常规品设计项目'}${detail.projectCode ? ' ' + escHtml(detail.projectCode) : ''}</div></div>
        </div>
        <div class="modal-body">${renderProjectDetailContent(detail)}</div>
        <div class="modal-footer" id="detailActions">${renderProjectActions(detail)}</div>
      </div>`;
    document.body.appendChild(modal);
    doneOpenModal('projectDetailModal');
    if (taskId) setTimeout(() => openProjectSubTaskDetail(null, taskId), 0);
  } catch (e) {
    doneOpenModal('projectDetailModal');
    window.EMIE.actions.showSystemAlert('加载失败: ' + e.message);
  }
}

function renderProjectDetailContent(detail) {
  EMIE.projectState.currentProjectDetail = detail;
  const isChannel = detail.type === 'channel_custom';
  const canManageSubTasks = canCreateProjectSubTasks(detail);
  const canEditInformation = (isChannel
      && EMIE.state.currentRole === 'sales' && detail.salesId === getCurrentUserId()
      && EMIE.actions.hasPermission('project.channel.edit'))
    || (!isChannel
      && EMIE.state.currentRole === 'planner' && detail.plannerId === getCurrentUserId()
      && EMIE.actions.hasPermission('project.regular.edit'));
  // 子任务只有完成验收后才计为完成，已交付仍属于待验收。
  const totalTasks = detail.tasks.length;
  const doneStatuses = ['planner_approved', 'sales_approved', 'admin_approved', 'completed'];
  const doneTasks = detail.tasks.filter(t => {
    return doneStatuses.includes(t.status);
  }).length;

  return `
    ${detail.complianceItems ? (() => { try {
      const items = JSON.parse(detail.complianceItems);
      return `<div style="background:#FEF3C7;border:1px solid #FDE68A;border-radius:8px;padding:12px 16px;margin-bottom:16px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <span style="font-size:14px;font-weight:600;color:#92400E;white-space:nowrap;">⚠️ 合规处罚提醒</span>
        <span style="font-size:12px;color:#92400E;white-space:nowrap;">该产品涉及以下合规事项，请关注供应商资质：</span>
        ${items.map(i => `<span style="display:inline-block;padding:3px 10px;border-radius:10px;font-size:12px;font-weight:500;background:#FDE68A;color:#92400E;">${escHtml(i)}</span>`).join('')}
      </div>`;
    } catch(e) { return ''; } })() : ''}
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:20px;">
      <span class="badge ${escHtml(detail.statusCls)}" style="font-size:13px;padding:5px 14px;">${escHtml(detail.statusLabel)}</span>
      <span style="font-size:12px;color:var(--gray-400);">创建：${fmtDT(detail.createdAt)}</span>
      <span style="font-size:12px;color:var(--gray-400);">更新：${fmtDT(detail.updatedAt)}</span>
    </div>

    <div class="detail-section">
      <div class="detail-section-title">📋 项目信息
        ${canEditInformation ? `<button class="btn btn-outline btn-sm" style="margin-left:auto;" data-emie-action="click:detail-project-edit" data-project-id="${detail.id}">✏️ 编辑项目信息</button>` : ''}
      </div>
      <div class="detail-grid">
        <div class="detail-item"><div class="detail-label">项目类型</div><div class="detail-value">${isChannel ? '渠道定制单' : '公司常规品'}</div></div>
        <div class="detail-item"><div class="detail-label">产品名称</div><div class="detail-value">${escHtml(displayText(detail.productName, '未设置'))}</div></div>
        <div class="detail-item"><div class="detail-label">IP</div><div class="detail-value">${escHtml(formatProjectIp(detail.ipName, detail.ipSubOptions))}</div></div>
        ${isChannel ? `<div class="detail-item"><div class="detail-label">需求方（销售）</div><div class="detail-value">${escHtml(detail.salesName || '-')}</div></div>` : ''}
        <div class="detail-item"><div class="detail-label">产品企划</div><div class="detail-value">${escHtml(detail.plannerName || '-')}</div></div>
        ${detail.creativeAuthorName || detail.creativeAuthor ? `<div class="detail-item"><div class="detail-label">创意作者</div><div class="detail-value">${escHtml(detail.creativeAuthorName || detail.creativeAuthor)}</div></div>` : ''}
        ${detail.source === '素材广场' || detail.sourceType === 'material_market' || detail.materialId ? `<div class="detail-item"><div class="detail-label">来源</div><div class="detail-value">素材广场</div></div>` : ''}
        ${detail.productCategory ? `<div class="detail-item"><div class="detail-label">产品类目</div><div class="detail-value">${escHtml(detail.productCategory)}${detail.productCategory === '其他' && detail.productCategoryNote ? `（${escHtml(detail.productCategoryNote)}）` : ''}</div></div>` : ''}
        ${detail.priceRange ? `<div class="detail-item"><div class="detail-label">参考零售价</div><div class="detail-value">${escHtml(detail.priceRange)}</div></div>` : ''}
        ${detail.targetMarket ? `<div class="detail-item"><div class="detail-label">目标市场</div><div class="detail-value">${(() => { try { return JSON.parse(detail.targetMarket).map(escHtml).join('、'); } catch(e) { return escHtml(detail.targetMarket); } })()}</div></div>` : ''}
        ${detail.complianceItems ? `<div class="detail-item" style="grid-column:1/-1;background:linear-gradient(135deg,#FFFBEB,#FFF7ED);border:1px solid #FDE68A;border-radius:10px;padding:12px 14px;"><div style="display:flex;align-items:center;gap:7px;color:#92400E;font-weight:700;font-size:13px;">⚠️ 合规事项 <span style="font-size:11px;font-weight:400;color:#A16207;">请确认相关供应商资质</span></div><div class="detail-value" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;">${(() => { try { return JSON.parse(detail.complianceItems).map(i => `<span style="display:inline-flex;align-items:center;padding:5px 10px;border-radius:8px;font-size:12px;font-weight:600;background:#FEF3C7;color:#92400E;border:1px solid #FCD34D;">${escHtml(i)}</span>`).join(''); } catch(e) { return escHtml(detail.complianceItems); } })()}</div></div>` : ''}
        <div class="detail-item"><div class="detail-label">要求完成时间</div><div class="detail-value">${formatDate(detail.deadline)}</div></div>
      </div>
      <div style="margin-top:8px;"><div class="detail-label">产品要求</div><div class="detail-value" style="white-space:pre-wrap;">${escHtml(detail.productRequirements || '-')}</div></div>
      ${detail.description ? `<div style="margin-top:4px;"><div class="detail-label">细节描述</div><div class="detail-value" style="white-space:pre-wrap;">${escHtml(detail.description)}</div></div>` : ''}
      ${renderProjectReferenceImages(detail)}
      ${renderProjectAttachments(detail)}
    </div>

    ${renderProjectFileOverview(detail.tasks)}

    ${renderProductArchiveSection(detail)}

    ${renderProjectRelatedRoles(detail)}

    ${renderProjectCollaborators(detail)}

    <div class="detail-section">
      <div class="detail-section-title">
        📌 子任务列表
        <span style="font-size:12px;color:var(--gray-400);font-weight:400;">${doneTasks}/${detail.tasks.length} 完成</span>
        ${canManageSubTasks && (detail.status === 'draft' || detail.status === 'planner_accepted' || detail.status === 'in_progress' || detail.status === 'completed' || detail.status === 'completed_pending_score') ? `<button class="btn btn-primary btn-sm" style="margin-left:auto;" data-emie-action="click:detail-subtask-add" data-project-id="${detail.id}">➕ 添加子任务</button>` : ''}
      </div>
      ${detail.tasks.length === 0 ? `<div class="empty" style="padding:30px;"><div class="empty-icon">📭</div><p>暂无子任务，等待产品企划添加</p></div>` : ''}
      ${detail.tasks.map((t, i) => renderSubTaskCard(detail, t, i)).join('')}
    </div>


    ${renderSubTaskProgress(detail)}

    ${renderProjectPipeline(detail)}

    <div class="detail-section">
      <div class="detail-section-title">📜 操作日志</div>
      <div class="timeline">${detail.logs.map(l => `
        <div class="timeline-item"><div class="timeline-dot done"></div><div class="timeline-content"><div class="timeline-title">${escHtml(cleanLogAction(l.action))}</div><div class="timeline-time">${renderLogLabel(l)} · ${fmtDT(l.time)}</div>${renderSubTaskAuditDetail(l)}</div></div>
      `).join('')}</div>
    </div>`;
}

function renderSubTaskAuditDetail(log) {
  if (log.entityType !== 'sub_task' || !log.afterData) return '';
  let data;
  try { data = JSON.parse(log.afterData); } catch (_) { return ''; }
  if (!data || typeof data !== 'object') return '';
  const parts = [];
  if (data.reason) parts.push(`原因：${data.reason}`);
  if (typeof data.withPoints === 'boolean') {
    parts.push(`本次修改加分：${data.withPoints ? '是' : '否'}`);
    if (data.withPoints) parts.push(`积分规则：${data.pointRuleDescription || data.pointRuleCode || '未知'}（${data.pointRuleCode || '未知'}） · ${Number(data.points || 0)} 分`);
  }
  if (data.deliveryVersionId) parts.push(`交付版本 ID：${data.deliveryVersionId}`);
  if (data.legacyManualScoring === true) parts.push(`旧任务本次验收手动给分：${Number(data.manualPoints || 0)} 分`);
  if (Array.isArray(data.ledgerIds)) parts.push(`本次确认规则：${data.pointRuleCode || '无'}；预期积分：${Number(data.points || 0)} 分`);
  if (Array.isArray(data.ledgerIds)) parts.push(`实际入账：${Number(data.awardedPoints || 0)} 分；积分流水 ID：${data.ledgerIds.length ? data.ledgerIds.join('、') : '本次无新增积分'}`);
  if (data.pointRequestId) parts.push(`修改请求 ID：${data.pointRequestId}`);
  return parts.length ? `<div class="timeline-time" style="margin-top:4px;white-space:pre-wrap;">${parts.map(escHtml).join('<br>')}</div>` : '';
}

const projectFileSourceLabels = {
  planner: '企划参考',
  designer: '设计师交付',
  delivery: '交付成果',
  change: '修改参考',
  rejection: '驳回资料',
};

function parseProjectFileTime(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().replace(' ', 'T');
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})?$/i);
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  const daysInMonth = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > daysInMonth
      || Number(hour) > 23 || Number(minute) > 59 || Number(second || 0) > 59) return null;
  // 服务端无时区的 LocalDateTime 使用北京时间，带时区的记录按其实际时刻排序。
  const stamp = Date.parse(value + (match[7] ? '' : '+08:00'));
  return Number.isFinite(stamp) ? { value, stamp } : null;
}

function latestProjectFileTime(first, second) {
  return second && (!first || second.stamp > first.stamp) ? second : first;
}

function setProjectFileTime(item) {
  const time = item.submittedAt || item.uploadedAt;
  item.timestamp = time?.stamp ?? null;
  item.timeKind = item.submittedAt ? 'submitted' : item.uploadedAt ? 'uploaded' : 'unknown';
}

function renderProjectFileTime(item) {
  const time = item.submittedAt || item.uploadedAt;
  if (!time) return '<span class="project-file-time">时间未记录</span>';
  const text = new Date(time.stamp + 8 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
  return `<time class="project-file-time" datetime="${new Date(time.stamp).toISOString()}">${item.timeKind === 'submitted' ? '提交于' : '上传于'} ${text}</time>`;
}

function collectTaskOverviewFiles(task) {
  const files = new Map();
  const collect = (value, source, kind, submittedAt) => {
    let entries = value;
    if (typeof entries === 'string') {
      try { entries = JSON.parse(entries); } catch (_) { return; }
    }
    if (!Array.isArray(entries)) return;
    for (const entry of entries) {
      const raw = typeof entry === 'string' ? { url: entry } : entry;
      if (!raw || typeof raw !== 'object') continue;
      const storedName = typeof raw.storedName === 'string' ? raw.storedName.trim() : '';
      const path = [raw.url, raw.fileUrl, raw.path].find(value => typeof value === 'string' && value.trim())?.trim();
      if (!storedName && (!path || !path.split('?')[0].split('/').pop() || /^(?:javascript|data|blob):/i.test(path))) continue;
      const name = [raw.name, raw.originalName].find(value => typeof value === 'string' && value.trim());
      const file = { storedName, url: path, name, size: Math.max(0, Number(raw.size) || 0) };
      const url = normalizeFileUrl(file);
      if (!url.startsWith('/api/files/download/') && !url.startsWith('/api/files/download-by-original?name=')) continue;
      if (!files.has(url)) {
        files.set(url, {
          file: { ...file, name: name || storedNameFromFile(file) }, url,
          sources: new Set(), kinds: new Set(), plannerUpload: !source && raw.plannerUpload === true,
          submittedAt: null, uploadedAt: null,
        });
      }
      const item = files.get(url);
      if (source) item.sources.add(source);
      if (kind) item.kinds.add(kind);
      item.submittedAt = latestProjectFileTime(item.submittedAt, parseProjectFileTime(submittedAt));
      item.uploadedAt = latestProjectFileTime(item.uploadedAt, parseProjectFileTime(raw.createdAt) || parseProjectFileTime(raw.uploadedAt));
    }
  };

  const versions = task.deliveryVersions || [];
  const deliveryKind = role => (role || task.assigneeRole || 'designer') === 'designer' ? 'designer' : 'delivery';
  collect(task.uploadedFiles);
  const { referenceImages, deliveryImages, hasDelivery } = getSubTaskImageGroups(task);
  const legacyKind = !versions.length && hasDelivery ? 'legacyDelivery' : undefined;
  collect(referenceImages, '当前参考图');
  const legacySubmittedAt = !versions.length && hasDelivery ? task.submittedForReviewAt : null;
  collect(deliveryImages, legacyKind ? '当前图片' : '当前交付图片', legacyKind, legacySubmittedAt);
  collect(task.attachmentsJson, '当前附件', legacyKind, legacySubmittedAt);
  collect(task.pendingChangeReferenceImagesJson, '本轮修改参考', 'change', task.pendingChangeRequestedAt);
  collect(task.pendingChangeAttachmentsJson, '本轮修改附件', 'change', task.pendingChangeRequestedAt);
  for (const version of versions) {
    const label = version.versionNo == null ? '历史交付' : `交付第 ${version.versionNo} 版`;
    const kind = deliveryKind(version.submittedByRole);
    collect(version.referenceImagesJson, label, kind, version.submittedAt);
    collect(version.attachmentsJson, label, kind, version.submittedAt);
    collect(version.changeReferenceImagesJson, `${label}的修改参考`, 'change', version.changeRequestedAt);
    collect(version.changeAttachmentsJson, `${label}的修改附件`, 'change', version.changeRequestedAt);
  }
  for (const record of task.rejectionRecords || []) {
    const label = record.attemptNo == null ? '历史驳回' : `第 ${record.attemptNo} 次驳回`;
    if (!record.legacy) {
      const version = versions.find(item => item.id != null && item.id === record.rejectedDeliveryVersionId);
      const kind = deliveryKind(version?.submittedByRole);
      const submittedAt = parseProjectFileTime(record.submittedAt) ? record.submittedAt : version?.submittedAt;
      collect(record.referenceImagesJson, `${label}前的成果`, kind, submittedAt);
      collect(record.attachmentsJson, `${label}前的成果`, kind, submittedAt);
    }
    collect(record.rejectionReferenceImagesJson, `${label}的参考`, 'rejection', record.reviewedAt);
    collect(record.rejectionAttachmentsJson, `${label}的附件`, 'rejection', record.reviewedAt);
  }
  for (const { kinds, plannerUpload } of files.values()) {
    if (kinds.delete('legacyDelivery') && !kinds.size && !plannerUpload) kinds.add(deliveryKind());
    if (!kinds.size && plannerUpload) kinds.add('planner');
  }
  return [...files.values()].map(item => { setProjectFileTime(item); return item; });
}

function renderProjectFileOverview(tasks) {
  const groups = tasks.map(task => ({ task, files: collectTaskOverviewFiles(task) })).filter(group => group.files.length);
  // 同项目复用文件仍可显示原上传时间，但不继承其他子任务的交付时间。
  const uploads = new Map();
  for (const { files } of groups) {
    for (const item of files) uploads.set(item.url, latestProjectFileTime(uploads.get(item.url), item.uploadedAt));
  }
  for (const group of groups) {
    for (const item of group.files) {
      item.uploadedAt = latestProjectFileTime(item.uploadedAt, uploads.get(item.url));
      setProjectFileTime(item);
    }
    group.files.sort((a, b) => (b.timestamp ?? -Infinity) - (a.timestamp ?? -Infinity) || 0);
    group.timestamp = group.files[0].timestamp;
  }
  groups.sort((a, b) => (b.timestamp ?? -Infinity) - (a.timestamp ?? -Infinity) || 0);
  const count = groups.reduce((sum, group) => sum + group.files.length, 0);
  return `<section class="detail-section project-file-overview">
    <div class="detail-section-title">📁 文件总览 <span class="project-file-overview-count">${count} 个文件</span></div>
    ${count ? `<p class="project-file-overview-hint">按子任务查看上传文件、历次交付和驳回附件，最新提交的文件排在前面；无提交记录时显示上传时间。</p>
      ${groups.map(({ task, files }, index) => `<details class="project-file-group" data-file-task-id="${escHtml(task.id)}" ${index === 0 ? 'open' : ''}>
        <summary><strong>${escHtml(task.name || '未命名子任务')}</strong><span>${files.length} 个文件</span></summary>
        <ul class="project-file-group-list">${files.map(item => { const { file, url, sources, kinds } = item; return `<li class="project-file-row" data-file-source="${[...kinds].map(kind => projectFileSourceLabels[kind]).join(' · ')}" data-file-time="${escHtml((item.submittedAt || item.uploadedAt)?.value || '')}" data-file-time-kind="${item.timeKind}" data-file-timestamp="${item.timestamp ?? ''}">
          <div class="project-file-row-info">
            <div class="project-file-row-title"><strong>${escHtml(file.name)}</strong>${[...kinds].map(kind => `<span class="project-file-source ${kind}">${projectFileSourceLabels[kind]}</span>`).join('')}</div>
            <small>${escHtml([...sources].join(' · ') || '子任务上传')}${file.size ? ` · ${fmtSize(file.size)}` : ''}</small>
            ${renderProjectFileTime(item)}
          </div>
          <div class="project-file-row-actions">${isRasterImageFile(file.name) ? `<button type="button" class="attachment-action-btn preview" data-emie-action="click:detail-overview-image" data-file-url="${escHtml(url)}" data-file-name="${escHtml(file.name)}">👁 预览</button>` : ''}${renderAttachmentActions(file)}</div>
        </li>`; }).join('')}</ul>
      </details>`).join('')}` : '<p class="project-file-overview-hint">子任务上传文件后会在这里显示。</p>'}
  </section>`;
}

function renderProductArchiveSection(detail) {
  let raw = {}; try { raw = JSON.parse(detail.productArchiveJson || '{}') || {}; } catch (e) {}
  const types = [['production_config','生产配置表（盖章）'],['manual','说明书'],['quality_report','质检报告'],['ccc_report','3C报告'],['business_license','制造商营业执照'],['packaging_sign','包装签字表'],['specification_box','规格箱'],['packaging_pdf','包装PDF']];
  const hasFiles = types.some(([key]) => Array.isArray(raw[key]?.files) && raw[key].files.length);
  return `<div class="detail-section"><div class="detail-section-title">📦 产品档案资料 <span style="font-size:12px;color:var(--gray-400);font-weight:400;">（可选）</span></div>
    ${!hasFiles && !raw.remark ? '<div class="empty" style="padding:18px;">暂无档案资料</div>' : `<div class="detail-grid">${types.map(([key,label]) => { const files = Array.isArray(raw[key]?.files) ? raw[key].files : []; return files.length ? `<div class="detail-item"><div class="detail-label">${label}</div><div class="detail-value">${files.map(f => `<a href="${escHtml(normalizeFileUrl(f.url))}" target="_blank" rel="noopener">📎 ${escHtml(f.name)}</a>`).join('<br>')}</div></div>` : ''; }).join('')}</div>
    <div style="margin-top:10px;display:flex;gap:20px;font-size:13px;"><span>是否齐全：${raw.complete ? '是' : '未标记'}</span>${raw.remark ? `<span>备注：${escHtml(raw.remark)}</span>` : ''}</div>`}</div>`;
}

// 清理操作日志文本：删除末尾的（xxx）、（planner已评）等
function cleanLogAction(action) {
  if (!action) return '';
  return action.replace(/\s*（[^）]*）\s*$/, '').trim();
}

function renderLogLabel(l) {
  const roleName = l.role === 'sales' ? '销售' : l.role === 'planner' ? '产品企划' : l.role === 'designer' ? '设计师' : l.role === 'supplychain' ? '供应链' : l.role === 'admin' ? '管理员' : l.role;
  const isScore = l.action && l.action.includes('评分');
  // 评分日志特殊格式
  if (isScore) {
    // 提取角色名: "子任务评分：xxx（planner已评）"
    const match = l.action.match(/（(.+?)已评/);
    const scoreRole = match ? match[1] : l.role;
    const scoreRoleName = scoreRole === 'sales' ? '销售' : scoreRole === 'planner' ? '产品企划' : scoreRole === 'designer' ? '设计师' : scoreRole === 'supplychain' ? '供应链' : scoreRole;
    return `（${escHtml(scoreRoleName)}：${escHtml(l.user)} 已评）`;
  }
  return `（${escHtml(roleName)}：${escHtml(l.user)}）`;
}

function renderSubTaskCard(detail, task, idx) {
  const tsi = getTaskStatusInfo(task.status);
  const isOwner = isProjectPlannerOwner(detail);
  const canManageTask = canManageProjectTask(detail, task);
  const canEditTask = canManageTask && EMIE.actions.hasPermission('subtask.edit');
  const canDeleteTask = canManageTask && EMIE.actions.hasPermission('subtask.delete');
  const canReviewTask = canReviewProjectTask(detail, task)
    && !['paused', 'terminated', 'pending_terminate'].includes(detail.status);
  const reviewable = ['delivered', 'submitted_for_review', 'planner_approved'].includes(task.status);
  const myTask = ['designer', 'supplychain', 'planner', 'promotion'].includes(EMIE.state.currentRole) && task.designerId === getCurrentUserId();
  const doneStatuses = ['delivered', 'planner_approved', 'sales_approved', 'admin_approved', 'completed'];
  const isDone = doneStatuses.includes(task.status);
  const workflowStageLabel = {
    design: '设计',
    design_review: '设计送审',
    three_d_review: '3D送审',
    sample_review: '打样送审',
    promotion: '产品宣发',
    bulk: '大货',
  }[task.workflowStage] || '未设置阶段';
  const rejectionRecords = Array.isArray(task.rejectionRecords) ? task.rejectionRecords : [];
  const latestRejection = rejectionRecords.length ? rejectionRecords[rejectionRecords.length - 1] : null;
  const isRedelivering = task.status === 'accepted' && (task.pendingChangeBonusRequestId || (latestRejection && !latestRejection.cancelled));
  const deliveryVersions = Array.isArray(task.deliveryVersions) ? task.deliveryVersions : [];
  const { referenceImages, deliveryImages } = getSubTaskImageGroups(task);
  const visibleDeadline = task.status === 'rejected' && latestRejection?.requiredCompletionDate
    ? latestRejection.requiredCompletionDate : task.plannedDate;

  return `<div class="subtask-card${isDone ? ' completed' : ''}" role="button" tabindex="0"
    data-emie-action="click:detail-subtask-open"
    data-emie-keydown-action="detail-subtask-open"
    data-task-id="${task.id}"
    style="cursor:pointer;">
    <div class="subtask-header">
      <div class="subtask-name"><span class="subtask-number">${idx + 1}</span> ${escHtml(task.name)}</div>
      <span class="badge ${tsi.cls}">${tsi.label}</span>
    </div>
    <div class="subtask-meta">
      <div class="subtask-meta-item">📍 所属阶段：<strong>${escHtml(workflowStageLabel)}</strong></div>
      <div class="subtask-meta-item">👤 负责人：<strong>${escHtml(task.designerName || '待分配')}</strong>${task.assigneeRole ? `<span style="display:inline-block;margin-left:6px;padding:1px 6px;border-radius:8px;font-size:10px;font-weight:500;${task.assigneeRole === 'supplychain' ? 'background:#F0FDFA;color:#0D9488;' : task.assigneeRole === 'planner' ? 'background:#EFF6FF;color:#1D4ED8;' : task.assigneeRole === 'promotion' ? 'background:#F5F3FF;color:#7C3AED;' : 'background:#FEF2F2;color:#DC2626;'}">${task.assigneeRole === 'supplychain' ? '供应链' : task.assigneeRole === 'planner' ? '企划' : task.assigneeRole === 'promotion' ? '产品推广' : task.assigneeRole === 'sales' ? '销售' : '设计师'}</span>` : ''}</div>
      <div class="subtask-meta-item">📅 ${task.status === 'rejected' && latestRejection?.requiredCompletionDate ? '驳回后要求完成' : '计划完成'}：<strong>${formatDate(visibleDeadline)}</strong></div>
      ${task.submittedForReviewAt || deliveryVersions[0]?.submittedAt ? `<div class="subtask-meta-item">成果提交：<strong>${fmtDT(deliveryVersions[0]?.submittedAt || task.submittedForReviewAt)}</strong></div>` : ''}
      ${task.actualDate ? `<div class="subtask-meta-item">✅ 实际完成：<strong>${formatDate(task.actualDate)}</strong></div>` : ''}
    </div>
    ${renderTaskPointSummary(task)}
    ${task.details ? `<div style="font-size:13px;color:var(--gray-600);margin-top:6px;white-space:pre-wrap;">📝 ${escHtml(task.details)}</div>` : ''}
    ${renderSubTaskImages(referenceImages)}
    ${renderSubTaskImages(deliveryImages, taskDeliveryLabel(task, deliveryVersions[0]))}
    ${task.attachmentsJson ? renderTaskAttachments(task.attachmentsJson) : ''}

    ${['delivered', 'submitted_for_review', 'planner_approved', 'sales_approved', 'admin_approved', 'approved', 'completed', 'rejected'].includes(task.status) ? `
    <div class="subtask-deliver">
      ${task.deliverables ? `<div class="detail-item"><div class="detail-label">交付成果</div><div class="detail-value" style="white-space:pre-wrap;">${escHtml(task.deliverables)}</div></div>` : ''}
    </div>` : ''}

    ${EMIE.actions.renderTaskReviewComment(task)}
    ${EMIE.actions.renderTaskRejectionHistory(task, { compact: true })}
    ${renderSubTaskImages(task.pendingChangeReferenceImagesJson, '修改参考图片（企划/销售提供）')}
    ${renderTaskAttachments(task.pendingChangeAttachmentsJson, '修改附件')}


    <div class="subtask-actions${task.pendingChangeBonusRequestId ? ' has-change-note' : ''}">
      ${/* 企划验收（首轮）：常规品直接通过；渠道定制单进入企划确认状态 */''}
      ${canReviewTask && reviewable && EMIE.actions.hasPermission('subtask.review.first.approve') ? `
        <button class="btn btn-success btn-sm" data-emie-action="click:detail-task-approve" data-project-id="${detail.id}" data-task-id="${task.id}" data-project-type="${escHtml(detail.type)}">✅ 确认</button>
      ` : ''}
      ${canReviewTask && reviewable && EMIE.actions.hasPermission('subtask.review.first.reject') ? `
        <button class="btn btn-danger btn-sm" data-emie-action="click:detail-task-reject" data-project-id="${detail.id}" data-task-id="${task.id}">↩️ 驳回</button>
      ` : ''}
      ${/* 渠道定制单：销售第二轮确认 */''}
      ${isOwner && (!task.assigneeRole || task.assigneeRole === 'designer') && task.status === 'completed' ? `<button class="btn btn-outline btn-sm" data-emie-action="click:detail-task-change-bonus" data-project-id="${detail.id}" data-task-id="${task.id}">修改</button>` : ''}
      ${myTask && task.status === 'pending' ? `<button class="btn btn-primary btn-sm" data-emie-action="click:detail-task-accept" data-project-id="${detail.id}" data-task-id="${task.id}">✅ 接单</button>` : ''}
      ${EMIE.actions.canWithdrawAcceptedTask(task) ? `<button class="btn btn-warning btn-sm" data-emie-action="click:designer-withdraw" data-project-id="${detail.id}" data-task-id="${task.id}">↩️ 退单</button>` : ''}
      ${myTask && task.status === 'accepted' ? (isRedelivering ? `<button class="btn btn-primary btn-sm" data-emie-action="click:detail-task-redeliver" data-project-id="${detail.id}" data-task-id="${task.id}">📤 重新交付</button>` : `<button class="btn btn-primary btn-sm" data-emie-action="click:detail-task-deliver" data-project-id="${detail.id}" data-task-id="${task.id}">📤 交付成果</button>`) : ''}
      ${task.status === 'rejected' && task.activeRejectionCycleId && task.activeRejectionRole === EMIE.state.currentRole && (
        (canReviewTask && task.activeRejectionRole === 'planner' && EMIE.actions.hasPermission('subtask.review.first.reject'))
        || (EMIE.state.currentRole === 'sales' && detail.type === 'channel_custom' && String(detail.salesId || '') === String(getCurrentUserId()))
        || (EMIE.state.currentRole === 'admin' && detail.type !== 'channel_custom')
      ) ? `<button class="btn btn-outline btn-sm" data-emie-action="click:detail-task-cancel-reject" data-project-id="${detail.id}" data-task-id="${task.id}" data-cycle-id="${task.activeRejectionCycleId}">↩️ 取消驳回</button>` : ''}
      ${myTask && ['rejected', 'revision_requested'].includes(task.status) ? `<button class="btn btn-warning btn-sm" data-emie-action="click:detail-task-confirm-revision" data-project-id="${detail.id}" data-task-id="${task.id}">🛠️ 确认修改</button>` : ''}
      ${myTask && ['delivered', 'submitted_for_review'].includes(task.status) ? `<button class="btn btn-outline btn-sm" data-emie-action="click:detail-task-correct" data-project-id="${detail.id}" data-task-id="${task.id}">📝 更正当前交付</button>` : ''}
      ${canManageTask && !['paused', 'terminated', 'pending_terminate'].includes(detail.status) && (task.status === 'pending' || task.status === 'accepted') ? `
        ${canEditTask && task.allocationStatus === 'market_open' ? `<button class="btn btn-warning btn-sm" data-emie-action="click:detail-task-withdraw" data-project-id="${detail.id}" data-task-id="${task.id}">撤回市场</button>` : ''}
        ${canEditTask && task.status === 'accepted' ? `<button class="btn btn-warning btn-sm" data-emie-action="click:detail-task-cancel-accept" data-project-id="${detail.id}" data-task-id="${task.id}">取消接单</button>` : ''}
        ${canEditTask ? `<button class="btn btn-outline btn-sm" data-emie-action="click:detail-task-edit" data-project-id="${detail.id}" data-task-id="${task.id}">✏️ 编辑</button>` : ''}
        ${canDeleteTask && task.status === 'pending' ? `<button class="btn btn-outline btn-sm" data-emie-action="click:detail-task-delete" data-project-id="${detail.id}" data-task-id="${task.id}" style="color:var(--danger);border-color:var(--danger);">🗑️ 删除</button>` : ''}
      ` : ''}
    </div>
  </div>`;
}

function openProjectSubTaskDetail(event, taskId) {
  if (event?.target?.closest('button,a,input,textarea,select,details,summary,[data-emie-no-card-open]')) return;
  if (event?.type === 'keydown') event.preventDefault();
  if (document.getElementById('projectSubTaskDetailModal')) return;
  const project = EMIE.projectState.currentProjectDetail;
  const task = project?.tasks?.find(item => Number(item.id) === Number(taskId));
  if (!task) return;
  const deliveryVersions = Array.isArray(task.deliveryVersions) ? task.deliveryVersions : [];
  const workflowStageLabel = {
    design: '设计', design_review: '设计送审', three_d_review: '3D送审',
    sample_review: '打样送审', promotion: '产品宣发', bulk: '大货',
  }[task.workflowStage] || '未设置阶段';
  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.id = 'projectSubTaskDetailModal';
  modal.dataset.assistantProjectId = String(project.id);
  modal.dataset.assistantTaskId = String(task.id);
  modal.innerHTML = `
    <div class="modal task-detail-drawer">
      <div class="modal-header">
        <button class="modal-close" data-emie-action="click:detail-subtask-close">✕</button>
        <div class="modal-header-left">
          <div class="task-detail-kicker">子任务 #${task.id} · ${escHtml(workflowStageLabel)}</div>
          <div class="modal-title">${escHtml(task.name || '子任务详情')}</div>
        </div>
      </div>
      <div class="modal-body task-detail-body">${renderSubTaskDetailBody(task, {
        projectId: project.id,
        projectStatus: project.status,
        collaborationSummary: taskCollaborationSummary(task),
        showRejectionDetails: record => `<button type="button" class="btn btn-outline btn-sm" data-emie-action="click:detail-rejection-record" data-task-id="${escHtml(task.id)}" data-attempt-no="${escHtml(record.attemptNo)}">查看当轮成果与附件</button>`,
      })}</div>
      <div class="modal-footer">${deliveryVersions.length ? `<button class="btn btn-outline" data-emie-action="click:designer-history" data-task-id="${task.id}">交付与积分记录</button>` : ''}<button class="btn btn-primary" data-emie-action="click:detail-subtask-close">关闭</button></div>
    </div>`;
  document.body.appendChild(modal);
}

function openTaskRejectionRecord(taskId, attemptNo) {
  if (document.getElementById('taskRejectionRecordModal')) return;
  const task = EMIE.projectState.currentProjectDetail?.tasks?.find(item => Number(item.id) === Number(taskId));
  const record = task?.rejectionRecords?.find(item => Number(item.attemptNo) === Number(attemptNo));
  if (!task || !record) return;
  const roleNames = { planner: '产品企划', sales: '销售', admin: '管理员', designer: '设计师', supplychain: '供应链', promotion: '产品推广' };
  const submittedImages = record.referenceImagesJson ? renderSubTaskImages(record.referenceImagesJson, taskDeliveryLabel(task, record)) : '';
  const submittedAttachments = record.attachmentsJson ? renderTaskAttachments(record.attachmentsJson) : '';
  const rejectionImages = record.rejectionReferenceImagesJson ? renderSubTaskImages(record.rejectionReferenceImagesJson) : '';
  const rejectionAttachments = record.rejectionAttachmentsJson ? renderTaskAttachments(record.rejectionAttachmentsJson) : '';
  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.id = 'taskRejectionRecordModal';
  modal.innerHTML = `
    <div class="modal" style="max-width:700px;">
      <div class="modal-header">
        <button class="modal-close" data-emie-action="click:detail-rejection-close">✕</button>
        <div class="modal-header-left">
          <div class="modal-title">↩ 第 ${record.attemptNo} 次驳回详情${record.cancelled ? '（已取消）' : ''}</div>
          <div style="font-size:12px;color:var(--gray-400);margin-top:3px;">${escHtml(task.name)} · ${fmtDT(record.reviewedAt)}</div>
        </div>
      </div>
      <div class="modal-body">
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:14px;">
          <div class="detail-item"><div class="detail-label">本次提交人</div><div class="detail-value">${escHtml(record.submittedByName || task.designerName || '-')}</div></div>
          <div class="detail-item"><div class="detail-label">实际提交时间</div><div class="detail-value">${record.actualDate ? formatDate(record.actualDate) : '-'}</div></div>
        </div>
        <div style="padding:14px 16px;background:var(--gray-50);border:1px solid var(--gray-200);border-radius:9px;">
          <div class="detail-label">本次提交内容</div>
          <div class="detail-value" style="white-space:pre-wrap;margin-top:5px;">${escHtml(record.deliverables || '未填写文字交付内容')}</div>
          ${submittedImages}
          ${submittedAttachments}
          ${record.legacy ? '<div style="font-size:11px;color:var(--gray-400);margin-top:8px;">历史记录创建时未保存独立快照，附件展示为当前可恢复内容。</div>' : ''}
        </div>
        <div style="margin-top:14px;padding:14px 16px;background:#FFF8F8;border:1px solid #F7C1C1;border-radius:9px;">
          <div style="display:flex;gap:8px;align-items:center;margin-bottom:7px;">
            <span style="font-size:12px;font-weight:600;color:#A32D2D;">驳回意见</span>
            <span style="font-size:11px;color:var(--gray-500);">${escHtml(roleNames[record.reviewerRole] || record.reviewerRole || '')} · ${escHtml(record.reviewerName || '-')}</span>
          </div>
          <div class="detail-label" style="color:#A32D2D;margin-bottom:4px;">要求完成时间：${record.requiredCompletionDate ? formatDate(record.requiredCompletionDate) : '-'}</div>
          <div style="font-size:13px;line-height:1.7;color:var(--gray-700);white-space:pre-wrap;">${escHtml(record.reason || '未填写驳回意见')}</div>
          ${typeof record.withPoints === 'boolean' ? `<div style="margin-top:10px;padding-top:10px;border-top:1px solid #F7C1C1;font-size:13px;color:var(--gray-700);">${record.withPoints ? `本次修改积分：${escHtml(record.pointRuleDescription || record.pointRuleCode || '积分规则')}（${escHtml(record.pointRuleCode || '未知编号')}） · ${Number(record.points || 0)} 分` : '本次修改不加分'}</div>` : ''}
          ${rejectionImages ? `<div style="margin-top:14px;"><div class="detail-label">驳回参考图</div>${rejectionImages}</div>` : ''}
          ${rejectionAttachments ? `<div style="margin-top:14px;"><div class="detail-label">驳回附件</div>${rejectionAttachments}</div>` : ''}
          ${record.cancelled ? `<div style="margin-top:10px;font-size:12px;color:var(--success);">该次驳回已由 ${escHtml(record.cancelledByName || '审核人')} 于 ${fmtDT(record.cancelledAt)} 取消，历史记录保留。</div>` : ''}
        </div>
      </div>
      <div class="modal-footer"><button class="btn btn-outline" data-emie-action="click:detail-rejection-close">关闭</button></div>
    </div>`;
  document.body.appendChild(modal);
}

function renderProjectActions(detail) {
  let actions = '';
  // 与 ProjectAccessPolicy.canManage 保持一致：角色本身不代表拥有当前项目的操作权。
  // 产品企划只能管理自己负责的常规品项目，销售只能管理自己负责的渠道定制项目；管理员可管理全部项目。
  const currentUserId = getCurrentUserId();
  const canManageProject = EMIE.state.currentRole === 'admin'
    || (EMIE.state.currentRole === 'planner'
      && ((detail.type !== 'channel_custom'
        && detail.plannerId != null
        && String(detail.plannerId) === String(currentUserId))
        || (detail.type === 'channel_custom'
          && detail.status === 'pending_planner'
          && !detail.plannerId)))
    || (EMIE.state.currentRole === 'sales'
      && detail.type === 'channel_custom'
      && detail.salesId != null
      && String(detail.salesId) === String(currentUserId));
  const canCreateProjectChat = EMIE.state.currentRole === 'admin' || isProjectPlannerOwner(detail)
    || canManageProject;

  if (EMIE.state.currentRole === 'planner' && detail.status === 'pending_planner' && detail.type === 'channel_custom'
      && (isProjectPlannerOwner(detail) || !detail.plannerId)) {
    actions += `<button class="btn btn-primary" data-emie-action="click:detail-project-accept" data-project-id="${detail.id}">✅ 接单</button>`;
  }
  if (EMIE.state.currentRole === 'planner' && detail.status === 'draft' && detail.type === 'regular'
      && String(detail.plannerId) === String(currentUserId)) {
    actions += `<button class="btn btn-primary" data-emie-action="click:detail-project-accept" data-project-id="${detail.id}">✅ 接单并开始</button>`;
  }

  if (canManageProject) {
    const activeStatuses = ['pending_planner', 'planner_accepted', 'in_progress'];

    // 终止按钮（含暂停状态，暂停也可终止）
    if (activeStatuses.includes(detail.status) || detail.status === 'paused') {
      actions += `<button class="btn btn-danger btn-sm" data-emie-action="click:detail-project-terminate" data-project-id="${detail.id}">终止项目</button>`;
    }
    // 终止确认中 - 对方可以确认
    if (detail.status === 'pending_terminate') {
      actions += `<button class="btn btn-danger btn-sm" data-emie-action="click:detail-project-terminate" data-project-id="${detail.id}">确认终止</button>`;
      actions += `<button class="btn btn-outline btn-sm" data-emie-action="click:detail-project-cancel-terminate" data-project-id="${detail.id}" style="color:var(--gray-600);border-color:var(--gray-300);">↩️ 取消终止</button>`;
    }

    // 暂停 / 继续
    if (activeStatuses.includes(detail.status)) {
      actions += `<button class="btn btn-outline btn-sm" data-emie-action="click:detail-project-pause" data-project-id="${detail.id}" style="color:var(--primary);border-color:var(--primary);">暂停</button>`;
    }
    if (detail.status === 'paused') {
      actions += `<button class="btn btn-outline btn-sm" data-emie-action="click:detail-project-resume" data-project-id="${detail.id}" style="color:var(--success);border-color:var(--success);">继续</button>`;
    }
  }

  if (detail.status === 'terminated') {
    actions += `<span style="color:var(--danger);font-size:13px;font-weight:600;">⛔ 该项目已终止，无法进行任何操作</span>`;
  }
  // 群 ID 才是群聊是否已创建的权威依据。成员同步失败会把状态记为 failed，
  // 但群本身仍然存在，此时必须继续保留“进入项目群”入口。
  const hasProjectChat = !!String(detail.feishuChatId || '').trim();
  if (hasProjectChat) {
    actions += `<button class="btn btn-outline btn-sm" data-emie-action="click:detail-chat-open" data-chat-id="${escHtml(detail.feishuChatId)}">💬 进入项目群</button>`;
  } else if (canCreateProjectChat && !['terminated', 'pending_terminate'].includes(detail.status)
      && (!detail.feishuChatStatus || ['not_created', 'failed', 'dissolved'].includes(detail.feishuChatStatus))) {
    actions += `<button class="btn btn-outline btn-sm" data-emie-action="click:detail-chat-create" data-project-id="${detail.id}">💬 创建项目群</button>`;
  }
  if (hasProjectChat && canCreateProjectChat && ['completed', 'terminated', 'pending_terminate'].includes(detail.status)) {
    actions += `<button class="btn btn-danger btn-sm" data-emie-action="click:detail-chat-dissolve" data-project-id="${detail.id}">解散项目群</button>`;
  }
  // 管理员可永久删除项目
  if (EMIE.state.currentRole === 'admin') {
    actions += `<button class="btn btn-danger btn-sm" data-emie-action="click:detail-project-delete" data-project-id="${detail.id}" title="永久删除项目和所有关联数据">🗑️ 删除</button>`;
  }
  actions += `<button class="btn btn-outline btn-sm" data-emie-action="click:detail-project-share" data-project-id="${detail.id}">🔗 分享</button>`;
  actions += `<button class="btn btn-outline" data-emie-action="click:detail-close">关闭</button>`;
  return actions;
}

async function createProjectFeishuChat(id) {
  try { await apiPost(`/projects/${id}/feishu-chat/create`, {}); window.EMIE.actions.showSystemAlert('项目群创建成功'); await refreshAfterMutation(id); }
  catch (e) { window.EMIE.actions.showSystemAlert('创建项目群失败：' + e.message); }
}
async function dissolveProjectFeishuChat(id) {
  if (!await EMIE.actions.showSystemConfirm('确认解散项目群？解散后无法恢复。')) return;
  try { await apiPost(`/projects/${id}/feishu-chat/dissolve`, {}); window.EMIE.actions.showSystemAlert('项目群已解散'); await refreshAfterMutation(id); }
  catch (e) { window.EMIE.actions.showSystemAlert('解散项目群失败：' + e.message); }
}
function openProjectFeishuChat(chatId) {
  const url = `https://applink.feishu.cn/client/chat/open?openChatId=${encodeURIComponent(chatId)}`;
  // 新窗口打开飞书，保留当前项目管理系统页面和填写状态。
  const opened = window.open(url, '_blank');
  if (!opened) window.EMIE.actions.showSystemAlert('浏览器拦截了新窗口，请允许本站弹窗后重试。');
}

// 飞书兼容的确认弹窗
function showConfirmDialog(message, onConfirm, confirmText, cancelText) {
  if (document.getElementById('confirmDialogOverlay')) return;
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'confirmDialogOverlay';
  overlay.style.zIndex = '300';
  overlay.innerHTML = `
    <div class="modal" style="max-width:380px;">
      <div class="modal-header">
        <button class="modal-close" data-emie-action="click:detail-confirm-close">✕</button>
        <div class="modal-header-left"><div class="modal-title">⚠️ 确认操作</div></div>
      </div>
      <div class="modal-body" style="text-align:center;padding:28px 20px;">
        <p style="font-size:14px;color:var(--gray-700);margin:0;line-height:1.6;">${message}</p>
      </div>
      <div class="modal-footer" style="justify-content:center;gap:12px;padding:12px 20px;">
        <button class="btn btn-outline" data-emie-action="click:detail-confirm-close" style="padding:8px 20px;">${cancelText || '取消'}</button>
        <button class="btn btn-danger" id="confirmDialogOk" style="padding:8px 20px;">${confirmText || '确定'}</button>
      </div>
    </div>`;
  overlay.querySelector('#confirmDialogOk').onclick = function() { overlay.remove(); onConfirm(); };
  document.body.appendChild(overlay);
}

async function terminateProject(pid) {
  showConfirmDialog('确定要终止该项目吗？终止后项目将无法恢复。', async () => {
    try {
      await apiPost(`/projects/${pid}/terminate`, { currentUser: getCurrentUserName(), currentRole: EMIE.state.currentRole });
      await refreshAfterMutation(pid);
    } catch(e) { window.EMIE.actions.showSystemAlert('操作失败: ' + e.message); }
  });
}

async function cancelTerminate(pid) {
  showConfirmDialog('确定要取消终止吗？', async () => {
    try {
      await apiPost(`/projects/${pid}/cancel-terminate`, { currentUser: getCurrentUserName(), currentRole: EMIE.state.currentRole });
      await refreshAfterMutation(pid);
    } catch(e) { window.EMIE.actions.showSystemAlert('操作失败: ' + e.message); }
  });
}

async function deleteProject(pid) {
  showConfirmDialog('⚠️ 确定要永久删除项目 #' + pid + ' 吗？<br>此操作不可恢复！<br>子任务、日志、评分记录将一并删除。', async () => {
    try {
      await apiDelete(`/projects/${pid}`);
      closeM('projectDetailModal');
      EMIE.state.cache.orders = [];
      clearSWRCache();
      render();
    } catch(e) { window.EMIE.actions.showSystemAlert('删除失败: ' + e.message); }
  });
}

async function pauseProject(pid) {
  showConfirmDialog('确定要暂停该项目吗？暂停期间无法进行任何操作。', async () => {
    try {
      await apiPost(`/projects/${pid}/pause`, { currentUser: getCurrentUserName(), currentRole: EMIE.state.currentRole });
      await refreshAfterMutation(pid);
    } catch(e) { window.EMIE.actions.showSystemAlert('操作失败: ' + e.message); }
  });
}

async function resumeProject(pid) {
  try {
    await apiPost(`/projects/${pid}/resume`, { currentUser: getCurrentUserName(), currentRole: EMIE.state.currentRole });
    await refreshAfterMutation(pid);
  } catch(e) { window.EMIE.actions.showSystemAlert('操作失败: ' + e.message); }
}

// 渲染项目参考图片
// 兼容历史数据中的旧域名、/uploads 路径和缺少当前下载路径的记录。
function normalizeFileUrl(fileOrUrl) {
  const raw = typeof fileOrUrl === 'string'
    ? fileOrUrl
    : (fileOrUrl?.url || fileOrUrl?.fileUrl || fileOrUrl?.path || fileOrUrl?.storedName || '');
  const originalName = typeof fileOrUrl === 'object'
    ? (fileOrUrl?.name || fileOrUrl?.originalName || '')
    : '';
  const storedName = typeof fileOrUrl === 'object' && fileOrUrl?.storedName
    ? fileOrUrl.storedName
    : raw.split('?')[0].split('/').pop();
  if (!storedName) return raw;
  // 历史数据可能把原始文件名直接写进 url；交给后端按 originalName 找回真实存储名。
  if (typeof fileOrUrl === 'object' && !fileOrUrl?.storedName && originalName && storedName === originalName) {
    return '/api/files/download-by-original?name=' + encodeURIComponent(originalName);
  }
  return '/api/files/download/' + encodeURIComponent(storedName);
}

function storedNameFromFile(fileOrUrl) {
  if (typeof fileOrUrl === 'object' && fileOrUrl?.storedName) return fileOrUrl.storedName;
  const normalized = normalizeFileUrl(fileOrUrl).split('?')[0];
  const rawName = normalized.split('/').pop() || '';
  try { return decodeURIComponent(rawName); } catch (e) { return rawName; }
}

function originalFileUrl(fileOrUrl, kind) {
  const name = typeof fileOrUrl === 'object' ? (fileOrUrl?.name || fileOrUrl?.originalName || '') : '';
  if (name && typeof fileOrUrl === 'object' && !fileOrUrl?.storedName) {
    return '/api/files/' + kind + '-by-original?name=' + encodeURIComponent(name);
  }
  const storedName = storedNameFromFile(fileOrUrl);
  if (!storedName || storedName === 'download-by-original') {
    return name ? '/api/files/' + kind + '-by-original?name=' + encodeURIComponent(name) : '';
  }
  return '/api/files/' + kind + '/' + encodeURIComponent(storedName);
}

function protectedFileUrl(url) {
  // 原生图片请求会自动携带 HttpOnly 会话 Cookie。
  return url;
}

function isPreviewableFile(fileName) {
  return /\.(ai|pdf|ppt|pptx)$/i.test(fileName || '');
}

function isRasterImageFile(fileName) {
  return /\.(png|jpe?g|gif|webp|bmp)$/i.test(fileName || '');
}

function renderAttachmentActions(fileOrUrl, compact = false) {
  const fileName = typeof fileOrUrl === 'object'
    ? (fileOrUrl?.name || storedNameFromFile(fileOrUrl))
    : storedNameFromFile(fileOrUrl);
  const fileSize = typeof fileOrUrl === 'object' ? (fileOrUrl?.size || 0) : 0;
  const fileUrl = normalizeFileUrl(fileOrUrl);
  const previewButton = isPreviewableFile(fileName)
    ? `<button class="attachment-action-btn preview" data-emie-action="click:detail-file-preview" data-file-url="${escHtml(fileUrl)}" data-file-name="${escHtml(fileName)}" data-file-size="${fileSize}" title="在线预览">${compact ? '👁' : '👁 预览'}</button>`
    : '';
  return `<span class="attachment-actions">${previewButton}<button class="attachment-action-btn download" data-emie-action="click:detail-file-download" data-file-url="${escHtml(fileUrl)}" data-file-name="${escHtml(fileName)}" data-file-size="${fileSize}" title="下载选项">${compact ? '⬇' : '⬇ 下载'}</button></span>`;
}

function renderProjectReferenceImages(detail, label = '参考图片（企划/销售提供）') {
  if (!detail.referenceImagesJson) return '';
  let imgs;
  try { imgs = JSON.parse(detail.referenceImagesJson); } catch(e) { return ''; }
  if (!imgs || !imgs.length) return '';
  const authUrl = u => normalizeFileUrl(u);
  const thumbUrl = u => protectedFileUrl(originalFileUrl(u, 'thumbnail'));
  return `<div style="margin-top:8px;"><div class="detail-label">🖼️ ${escHtml(label)}</div>
    <div class="image-preview" style="margin-top:4px;">
      ${imgs.map(img => isRasterImageFile(img.name || storedNameFromFile(img)) ? `<div style="position:relative;display:inline-block;">
          <img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" data-auth-src="${escHtml(thumbUrl(img))}" data-full-src="${escHtml(authUrl(img))}" alt="${escHtml(img.name || '')}" title="${escHtml(img.name || '')}" class="img-clickable" loading="lazy" decoding="async" style="cursor:pointer;">
          <button data-emie-action="click:detail-file-download" data-file-url="${escHtml(normalizeFileUrl(img))}" data-file-name="${escHtml(img.name || 'image.png')}" data-file-size="${img.size || 0}" title="下载选项" style="position:absolute;bottom:2px;right:2px;width:22px;height:22px;border-radius:4px;background:rgba(0,0,0,.5);color:#fff;font-size:11px;display:flex;align-items:center;justify-content:center;text-decoration:none;border:none;cursor:pointer;">⬇</button>
      </div>` : `<div class="attachment-item" style="width:100%;display:flex;align-items:center;gap:8px;"><span>📐</span><span class="attachment-name" style="flex:1;">${escHtml(img.name || storedNameFromFile(img))}</span>${renderAttachmentActions(img)}</div>`).join('')}
    </div></div>`;
}

function parseSubTaskImages(value) {
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch (_) { return []; }
  }
  return Array.isArray(value) ? value.filter(Boolean) : [];
}

function getSubTaskImageGroups(task) {
  const currentImages = parseSubTaskImages(task.referenceImagesJson);
  const latest = task.deliveryVersions?.[0];
  // 交付会覆盖任务图片，但后续编辑任务不会改写交付版本。
  if (latest?.referenceImagesJson != null) {
    const deliveryImages = parseSubTaskImages(latest.referenceImagesJson);
    const deliveryUrls = new Set(deliveryImages.map(normalizeFileUrl));
    return { referenceImages: currentImages.filter(image => !deliveryUrls.has(normalizeFileUrl(image))), deliveryImages, hasDelivery: true };
  }
  const hasDelivery = latest || task.submittedForReviewAt || task.actualDate || task.deliverables?.trim()
    || task.pendingChangeBonusRequestId || task.rejectionRecords?.length
    || ['delivered', 'submitted_for_review', 'planner_approved', 'scoring_planner', 'sales_approved', 'admin_approved',
      'approved', 'completed', 'rejected', 'revision_requested'].includes(task.status);
  return hasDelivery ? { referenceImages: [], deliveryImages: currentImages, hasDelivery: true }
    : { referenceImages: currentImages, deliveryImages: [], hasDelivery: false };
}

function taskDeliveryLabel(task = {}, version) {
  const role = version?.submittedByRole || task.assigneeRole || 'designer';
  const names = { designer: '设计师', planner: '企划', supplychain: '供应链', promotion: '推广', sales: '销售' };
  return `${names[role] || ''}交付成果`;
}

function renderSubTaskImages(value, label = '参考图片（企划/销售提供）') {
  const imgs = parseSubTaskImages(value);
  if (!imgs.length) return '';
  const authUrl = u => normalizeFileUrl(u);
  const thumbUrl = u => protectedFileUrl(originalFileUrl(u, 'thumbnail'));
  return `<div style="margin-top:8px;padding-left:4px;"><div class="detail-label">🖼️ ${escHtml(label)}</div>
    <div class="image-preview" style="margin-top:4px;">
      ${imgs.map(img => isRasterImageFile(img.name || storedNameFromFile(img)) ? `<div style="position:relative;display:inline-block;">
          <img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" data-auth-src="${escHtml(thumbUrl(img))}" data-full-src="${escHtml(authUrl(img))}" alt="${escHtml(img.name || '')}" class="img-clickable" loading="lazy" decoding="async" style="cursor:pointer;">
          <button data-emie-action="click:detail-file-download" data-file-url="${escHtml(normalizeFileUrl(img))}" data-file-name="${escHtml(img.name || 'image.png')}" data-file-size="${img.size || 0}" title="下载选项" style="position:absolute;bottom:2px;right:2px;width:22px;height:22px;border-radius:4px;background:rgba(0,0,0,.5);color:#fff;font-size:11px;display:flex;align-items:center;justify-content:center;text-decoration:none;border:none;cursor:pointer;">⬇</button>
      </div>` : `<div class="attachment-item" style="width:100%;display:flex;align-items:center;gap:8px;"><span>📐</span><span class="attachment-name" style="flex:1;">${escHtml(img.name || storedNameFromFile(img))}</span>${renderAttachmentActions(img)}</div>`).join('')}
    </div></div>`;
}

// 渲染项目附件
function renderProjectAttachments(detail) {
  if (!detail.attachmentsJson) return '';
  let atts;
  try { atts = JSON.parse(detail.attachmentsJson); } catch(e) { return ''; }
  if (!atts || !atts.length) return '';
  return `<div style="margin-top:8px;"><div class="detail-label">📎 附件</div>
    ${atts.map(a => `<div class="attachment-item" style="margin-top:4px;display:flex;align-items:center;gap:8px;">
      <span>📎</span><span class="attachment-name" style="flex:1;">${escHtml(a.name)}</span>
      ${a.size ? `<span class="attachment-size">${fmtSize(a.size)}</span>` : ''}
      ${renderAttachmentActions(a)}
    </div>`).join('')}
    </div>`;
}

// 渲染子任务交付附件
function renderTaskAttachments(jsonStr, label) {
  if (!jsonStr) return '';
  let atts;
  try { atts = JSON.parse(jsonStr); } catch(e) { return ''; }
  if (!atts || !atts.length) return '';

  // 分离图片和附件文件
  const images = atts.filter(a => a.name && a.name.match(/\.(png|jpe?g|gif|webp|svg|bmp)$/i));
  const files = atts.filter(a => !a.name || !a.name.match(/\.(png|jpe?g|gif|webp|svg|bmp)$/i));

  let html = '';
  const authUrl = u => normalizeFileUrl(u);
  const thumbUrl = u => protectedFileUrl(originalFileUrl(u, 'thumbnail'));
  // 图片预览
  if (images.length) {
    html += `<div style="margin-top:8px;"><div class="detail-label">🖼️ ${escHtml(label || '交付图片')}</div>
      <div class="image-preview" style="margin-top:4px;">
        ${images.map(img => `<div style="position:relative;display:inline-block;">
          <img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" data-auth-src="${escHtml(thumbUrl(img))}" data-full-src="${escHtml(authUrl(img))}" alt="${escHtml(img.name || '')}" class="img-clickable img-preview-large" draggable="true" loading="lazy" decoding="async" style="cursor:grab;">
            <button data-emie-action="click:detail-file-download" data-file-url="${escHtml(normalizeFileUrl(img))}" data-file-name="${escHtml(img.name || 'image.png')}" data-file-size="${img.size || 0}" style="position:absolute;bottom:2px;right:2px;width:22px;height:22px;border-radius:4px;background:rgba(0,0,0,.5);color:#fff;font-size:11px;display:flex;align-items:center;justify-content:center;text-decoration:none;border:none;cursor:pointer;">⬇</button>
        </div>`).join('')}
      </div></div>`;
  }
  // 附件下载
  if (files.length) {
    html += `<div style="margin-top:8px;"><div class="detail-label">📎 ${escHtml(label || '交付附件')}</div>
      ${files.map(a => `<div class="attachment-item" style="margin-top:4px;display:flex;align-items:center;gap:8px;">
        <span>📎</span><span class="attachment-name" style="flex:1;">${escHtml(a.name)}</span>
        ${a.size ? `<span class="attachment-size">${fmtSize(a.size)}</span>` : ''}
        ${renderAttachmentActions(a)}
      </div>`).join('')}
      </div>`;
  }
  return html;
}

// ===== 子任务进度 =====
function renderSubTaskProgress(detail) {
  const workflow = detail.subTaskWorkflow || {};
  const stages = workflow.stages || [
    { key: 'design', label: '设计' },
    { key: 'design_review', label: '设计送审' },
    { key: 'three_d_review', label: '3D送审' },
    { key: 'sample_review', label: '打样送审' },
    { key: 'promotion', label: '产品宣发' },
    { key: 'bulk', label: '大货' },
  ];
  const tasks = Array.isArray(detail.tasks) ? detail.tasks : [];
  const completedStatuses = ['completed'];

  const stageHtml = stages.map((stage, index) => {
    const stageTasks = tasks.filter(task => (task.workflowStage || 'design') === stage.key);
    const completedCount = stageTasks.filter(task => completedStatuses.includes(task.status)).length;
    const rejectedCount = stageTasks.filter(task => task.status === 'rejected').length;
    const state = stageTasks.length === 0 ? 'pending'
      : rejectedCount > 0 ? 'error'
        : completedCount === stageTasks.length ? 'done' : 'current';
    const dotStyle = state === 'done'
      ? 'background:#3B6D11;'
      : state === 'current'
        ? 'background:#EF9F27;box-shadow:0 0 0 4px #FAEEDA;'
        : state === 'error'
          ? 'background:#E24B4A;box-shadow:0 0 0 4px #FCEBEB;'
          : 'background:var(--gray-50);border:2px solid var(--gray-300);';
    const labelColor = state === 'done' ? '#3B6D11'
      : state === 'error' ? '#A32D2D'
        : state === 'current' ? '#854F0B' : 'var(--gray-400)';
    let summary = state === 'pending' ? '待进行'
      : state === 'error' ? `${rejectedCount} 个被驳回`
        : state === 'done' ? `${completedCount}/${stageTasks.length} 已完成`
          : `${completedCount}/${stageTasks.length} 已完成`;
    const connector = index < stages.length - 1
      ? `<div style="position:absolute;top:14px;left:56%;right:-16px;height:3px;background:${state === 'done' ? '#3B6D11' : 'var(--gray-200)'};z-index:-1;"></div>`
      : '';
    const dotInner = state === 'done' ? '<span style="color:#fff;font-size:11px;">✓</span>'
      : state === 'error' ? '<span style="color:#fff;font-size:12px;">!</span>'
        : state === 'current' ? '<span style="color:#fff;font-size:12px;">●</span>'
          : `<span style="color:var(--gray-500);font-size:11px;font-weight:600;">${index + 1}</span>`;
    return `<div style="flex:1;text-align:center;position:relative;min-width:92px;">
      <div style="width:28px;height:28px;border-radius:50%;margin:0 auto 6px;display:flex;align-items:center;justify-content:center;${dotStyle}">${dotInner}</div>
      <div style="font-size:11px;color:${labelColor};font-weight:${state === 'current' || state === 'error' ? '600' : '500'};">${escHtml(stage.label)}</div>
      <div style="font-size:10px;color:${labelColor};margin-top:2px;">${summary}</div>
      ${connector}
    </div>`;
  }).join('');

  return `<div class="detail-section">
    <div class="detail-section-title">📌 子任务进度
      <span style="font-size:12px;color:var(--gray-400);font-weight:400;">按各阶段子任务的实际完成情况自动更新</span>
    </div>
    <div style="padding:20px 8px 8px;overflow-x:auto;">
      <div style="display:flex;gap:0;min-width:520px;">${stageHtml}</div>
    </div>
  </div>`;
}

async function completeWorkflowExecution(projectId) {
  if (!await EMIE.actions.showSystemConfirm('确认完成当前阶段并进入下一阶段？')) return;
  try {
    await apiPost(`/projects/${projectId}/workflow/complete-execution`, {});
    await refreshAfterMutation(projectId);
  } catch (e) { window.EMIE.actions.showSystemAlert('操作失败：' + e.message); }
}

async function submitWorkflowReview(projectId) {
  if (!await EMIE.actions.showSystemConfirm('确认提交本轮审核？提交后将等待审核人处理。')) return;
  try {
    await apiPost(`/projects/${projectId}/workflow/submit-review`, {});
    await refreshAfterMutation(projectId);
  } catch (e) { window.EMIE.actions.showSystemAlert('提交失败：' + e.message); }
}

function openWorkflowReviewModal(projectId, decision, stageLabel) {
  if (document.getElementById('workflowReviewModal')) return;
  const isReject = decision === 'rejected';
  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.id = 'workflowReviewModal';
  modal.innerHTML = `<div class="modal" style="max-width:480px;">
    <div class="modal-header"><button class="modal-close" data-emie-action="click:detail-workflow-close">
      <div class="modal-header-left"><div class="modal-title">${isReject ? '↩️ 驳回' : '✅ 通过'}：${escHtml(stageLabel)}</div></div>
    </div>
    <div class="modal-body">
      <label class="form-label">${isReject ? '<span class="required">*</span>驳回原因' : '审核说明（选填）'}</label>
      <textarea class="form-textarea" id="workflowReviewComment" rows="4" maxlength="1000" placeholder="${isReject ? '请说明需要修改的内容，便于下一轮准确处理' : '可填写本轮审核说明'}"></textarea>
    </div>
    <div class="modal-footer">
      <button class="btn btn-outline" data-emie-action="click:detail-workflow-close">取消</button>
      <button class="btn ${isReject ? 'btn-danger' : 'btn-primary'}" data-emie-action="click:detail-workflow-submit" data-project-id="${projectId}" data-decision="${escHtml(decision)}">确认${isReject ? '驳回' : '通过'}</button>
    </div>
  </div>`;
  document.body.appendChild(modal);
}

async function submitWorkflowDecision(projectId, decision) {
  const comment = document.getElementById('workflowReviewComment')?.value?.trim() || '';
  if (decision === 'rejected' && !comment) { window.EMIE.actions.showSystemAlert('请填写驳回原因'); return; }
  try {
    await apiPost(`/projects/${projectId}/workflow/review`, { decision, comment });
    closeM('workflowReviewModal');
    await refreshAfterMutation(projectId);
  } catch (e) { window.EMIE.actions.showSystemAlert('审核失败：' + e.message); }
}

// ===== 项目总进度管道 =====
function renderProjectPipeline(detail) {
  const isChannel = detail.type === 'channel_custom';
  const tasks = detail.tasks || [];

  // 项目总进度只展示项目生命周期；评分属于子任务验收细节，不作为项目节点。
  const stages = [
    { key: 'create', label: '创建项目', detail: isChannel ? '销售 ' + (detail.salesName || '') : '' },
    { key: 'accept', label: '企划接单', detail: detail.plannerName || '' },
    { key: 'execute', label: '子任务进行中', detail: '' },
    { key: 'complete', label: '项目完结', detail: '' },
  ];

  // 计算各阶段状态: done / current / pending / error
  const status = detail.status;
  const taskStatuses = tasks.map(t => t.status);
  const bulkTasks = tasks.filter(t => t.workflowStage === 'bulk');
  const bulkStageCompleted = bulkTasks.length > 0 && bulkTasks.every(t => t.status === 'completed');
  const allTasksCompleted = tasks.length > 0 && tasks.every(t => t.status === 'completed');

  function stageState(key) {
    switch (key) {
      case 'create':
        return 'done';
      case 'accept':
        return !['pending_planner'].includes(status) ? 'done' : 'current';
      case 'execute': {
        if (taskStatuses.length === 0) return status === 'completed' ? 'done' : 'current';
        if (status === 'completed' || (bulkStageCompleted && allTasksCompleted)) return 'done';
        return !['pending_planner'].includes(status) ? 'current' : 'pending';
      }
      case 'complete': {
        if (status === 'completed') return 'done';
        return bulkStageCompleted && allTasksCompleted ? 'current' : 'pending';
      }
    }
    return 'pending';
  }

  // 构建下一步提示
  function getNextHint() {
    if (['terminated', 'pending_terminate'].includes(status)) {
      return { color: '#E24B4A', bg: '#FCEBEB', border: '#F7C1C1', icon: '⛔', title: '项目已终止', text: '该项目已被终止，无法继续操作。' };
    }
    if (status === 'paused') {
      return { color: '#854F0B', bg: '#FAEEDA', border: '#FAC775', icon: '⏸️', title: '项目已暂停', text: '点击"继续"按钮可恢复项目。' };
    }
    if (status === 'completed') {
      return { color: '#3B6D11', bg: '#EAF3DE', border: '#C0DD97', icon: '🎉', title: '项目已完成', text: '所有子任务已确认完成。' };
    }

    if (status === 'pending_planner') {
      return { color: '#854F0B', bg: '#FAEEDA', border: '#FAC775', icon: '💡', title: '等待企划接单', text: '产品企划 ' + (detail.plannerName || '待指定') + ' 需要先接单才能开始工作。' };
    }

    // 子任务层面分析
    const pendingTasks = tasks.filter(t => t.status === 'pending');
    const unassignedTasks = tasks.filter(t => t.status === 'pending' && (!t.designerId || t.designerId === ''));
    const acceptedTasks = tasks.filter(t => t.status === 'accepted');
    const deliveredTasks = tasks.filter(t => t.status === 'delivered');
    const plannerApprovedTasks = tasks.filter(t => t.status === 'planner_approved');
    const rejectedTasks = tasks.filter(t => t.status === 'rejected');

    if (rejectedTasks.length > 0) {
      const names = rejectedTasks.map(t => t.name).join('、');
      return { color: '#E24B4A', bg: '#FCEBEB', border: '#F7C1C1', icon: '⚠️', title: '有子任务被驳回', text: '子任务「' + names + '」需要设计师重新交付。' };
    }
    // 优先级：已企划评分 → 已交付 → 执行中 → 待分配
    if (plannerApprovedTasks.length > 0) {
      const names = plannerApprovedTasks.map(t => t.name).join('、');
      const confirmer = '企划';
      return { color: '#854F0B', bg: '#FAEEDA', border: '#FAC775', icon: '💡', title: '等待' + confirmer + '验收', text: '子任务「' + names + '」已通过企划验收，等待' + confirmer + '验收。' };
    }
    if (deliveredTasks.length > 0) {
      const names = deliveredTasks.map(t => t.name).join('、');
      const role = isChannel ? '企划' : '企划';
      return { color: '#854F0B', bg: '#FAEEDA', border: '#FAC775', icon: '💡', title: '等待验收', text: '子任务「' + names + '」已交付，等待' + role + '验收。' };
    }
    if (acceptedTasks.length > 0) {
      const names = acceptedTasks.map(t => t.name).join('、');
      return { color: '#854F0B', bg: '#FAEEDA', border: '#FAC775', icon: '💡', title: '等待交付', text: '子任务「' + names + '」正在执行中，等待子任务负责人交付成果。' };
    }
    if (unassignedTasks.length > 0) {
      return { color: '#854F0B', bg: '#FAEEDA', border: '#FAC775', icon: '💡', title: '等待分配子任务', text: '还有 ' + unassignedTasks.length + ' 个子任务未指派，请先指派负责人。' };
    }
    return null;
  }

  // 生成管道圆点 HTML
  const stageHtml = stages.map((s, i) => {
    const st = stageState(s.key);
    const isLast = i === stages.length - 1;
    let dotStyle, labelColor, detailColor;
    if (st === 'done') {
      dotStyle = 'background:#3B6D11;';
      labelColor = 'color:#3B6D11;';
      detailColor = 'color:var(--color-text-tertiary);';
    } else if (st === 'current') {
      dotStyle = 'background:#EF9F27;box-shadow:0 0 0 4px #FAEEDA;';
      labelColor = 'color:#854F0B;font-weight:600;';
      detailColor = 'color:#854F0B;';
    } else if (st === 'error') {
      dotStyle = 'background:#E24B4A;';
      labelColor = 'color:#A32D2D;';
      detailColor = 'color:#A32D2D;';
    } else {
      dotStyle = 'background:var(--gray-50);border:2px solid var(--gray-300);';
      labelColor = 'color:var(--gray-400);';
      detailColor = 'color:var(--gray-400);';
    }
    const connector = !isLast ? `<div style="position:absolute;top:14px;left:56%;right:-16px;height:3px;background:${st === 'done' ? '#3B6D11' : 'var(--gray-200)'};z-index:-1;"></div>` : '';
    const dotInner = st === 'done' ? '<span style="color:#fff;font-size:11px;">✓</span>'
      : st === 'current' ? '<span style="color:#fff;font-size:12px;">●</span>'
        : st === 'error' ? '<span style="color:#fff;font-size:12px;">!</span>'
          : `<span style="color:var(--gray-500);font-size:11px;font-weight:600;">${i + 1}</span>`;
    return `<div style="flex:1;text-align:center;position:relative;">
      <div style="width:28px;height:28px;border-radius:50%;margin:0 auto 6px;display:flex;align-items:center;justify-content:center;${dotStyle}">${dotInner}</div>
      <div style="font-size:11px;${labelColor}">${s.label}</div>
      <div style="font-size:10px;${detailColor};margin-top:2px;">${st === 'done' ? '已完成' : st === 'current' ? '进行中' : '待进行'}${s.detail ? ' · ' + escHtml(s.detail) : ''}</div>
      ${connector}
    </div>`;
  }).join('');

  const hint = getNextHint();
  const hintHtml = hint ? `
    <div style="margin-top:16px;background:${hint.bg};border-radius:8px;padding:12px 16px;border:0.5px solid ${hint.border};">
      <div style="display:flex;align-items:center;gap:8px;">
        <span style="font-size:16px;">${hint.icon}</span>
        <div>
          <div style="font-size:12px;font-weight:500;color:${hint.color};">${hint.title}</div>
          <div style="font-size:12px;color:${hint.color};opacity:0.85;">${escHtml(hint.text)}</div>
        </div>
      </div>
    </div>` : '';

  return `<div class="detail-section">
    <div class="detail-section-title">🔵 项目总进度 <span style="font-size:12px;color:var(--gray-400);font-weight:400;">${isChannel ? '渠道定制单' : '公司常规品'}</span></div>
    <div style="padding:20px 8px 8px;">
      <div style="display:flex;gap:0;">${stageHtml}</div>
      ${hintHtml}
    </div>
    <div style="margin-top:8px;font-size:11px;color:var(--color-text-tertiary);display:flex;gap:16px;padding:0 4px;">
      <span><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:#3B6D11;vertical-align:middle;margin-right:4px;"></span>已完成</span>
      <span><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:#EF9F27;vertical-align:middle;margin-right:4px;"></span>进行中</span>
      <span><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--gray-50);border:1px solid var(--gray-300);vertical-align:middle;margin-right:4px;"></span>待进行</span>
      <span><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:#E24B4A;vertical-align:middle;margin-right:4px;"></span>异常</span>
    </div>
  </div>`;
}
async function plannerAcceptProject(pid) {
  try {
    await apiPost(`/projects/${pid}/accept`, { currentUser: getCurrentUserName(), currentRole: EMIE.state.currentRole, userId: getCurrentUserId() });
    await refreshAfterMutation(pid);
  } catch (e) {
    window.EMIE.actions.showSystemAlert('操作失败: ' + e.message);
  }
}

// 从列表直接接单（不需要打开弹窗）
async function plannerAcceptFromList(pid) {
  try {
    await apiPost(`/projects/${pid}/accept`, { currentUser: getCurrentUserName(), currentRole: EMIE.state.currentRole, userId: getCurrentUserId() });
    EMIE.state.cache.orders = [];
    await refreshAfterMutation(pid);
  } catch (e) {
    window.EMIE.actions.showSystemAlert('操作失败: ' + e.message);
  }
}


EMIE.registerActions({
  canCreateProjectSubTasks,
  canManageProjectTask,
  openProjectCollaborators,
  saveProjectCollaborators,
  openProjectDetail,
  renderProjectDetailContent,
  collectTaskOverviewFiles,
  parseProjectFileTime,
  latestProjectFileTime,
  setProjectFileTime,
  renderProjectFileTime,
  cleanLogAction,
  renderLogLabel,
  renderSubTaskCard,
  openProjectSubTaskDetail,
  openTaskRejectionRecord,
  renderProjectActions,
  showConfirmDialog,
  terminateProject,
  cancelTerminate,
  deleteProject,
  pauseProject,
  resumeProject,
  normalizeFileUrl,
  storedNameFromFile,
  isPreviewableFile,
  renderAttachmentActions,
  renderProjectReferenceImages,
  renderSubTaskImages,
  getSubTaskImageGroups,
  taskDeliveryLabel,
  renderProjectAttachments,
  renderProductArchiveSection,
  renderTaskAttachments,
  renderSubTaskProgress,
  completeWorkflowExecution,
  submitWorkflowReview,
  openWorkflowReviewModal,
  submitWorkflowDecision,
  renderProjectPipeline,
  plannerAcceptProject,
  plannerAcceptFromList,
  createProjectFeishuChat,
  dissolveProjectFeishuChat,
  openProjectFeishuChat,
});

EMIE.registerModule('projectDetail', {
  canCreateProjectSubTasks,
  canManageProjectTask,
  openProjectCollaborators,
  saveProjectCollaborators,
  openProjectDetail,
  renderProjectDetailContent,
  renderProjectActions,
  terminateProject,
  cancelTerminate,
  deleteProject,
  pauseProject,
  resumeProject,
  normalizeFileUrl,
  renderAttachmentActions,
  plannerAcceptProject,
  plannerAcceptFromList,
  createProjectFeishuChat,
  dissolveProjectFeishuChat,
  openProjectFeishuChat,
});

const registerEventAction = EMIE.actions.registerEventAction;
if (registerEventAction) {
  registerEventAction('detail-collaborators-edit', (_event, element) => openProjectCollaborators(Number(element.dataset.projectId)));
  registerEventAction('detail-collaborators-close', () => closeM('projectCollaboratorsModal'));
  registerEventAction('detail-collaborator-toggle', (_event, element) => element.closest('.checkbox-item')?.classList.toggle('checked', element.checked));
  registerEventAction('detail-collaborators-save', (_event, element) => EMIE.actions.submitGuard(element, () => saveProjectCollaborators(Number(element.dataset.projectId))));
  registerEventAction('detail-close', () => closeM('projectDetailModal'));
  registerEventAction('detail-subtask-close', () => closeM('projectSubTaskDetailModal'));
  registerEventAction('detail-rejection-close', () => closeM('taskRejectionRecordModal'));
  registerEventAction('detail-file-preview', (_event, element) =>
    openFilePreview(element.dataset.fileUrl, element.dataset.fileName, Number(element.dataset.fileSize) || 0,
      false, false, element.closest('[data-file-source]')?.dataset.fileSource));
  registerEventAction('detail-overview-image', (_event, element) =>
    EMIE.actions.previewImage(EMIE.actions.authenticatedFileUrl(element.dataset.fileUrl), element.dataset.fileName,
      undefined, undefined, element.closest('.project-file-row')?.dataset.fileSource));
  registerEventAction('detail-file-download', (_event, element) => {
    _event.stopPropagation();
    showDownloadOptions(element.dataset.fileUrl, element.dataset.fileName, Number(element.dataset.fileSize) || 0);
  });
  registerEventAction('detail-project-accept', (_event, element) => plannerAcceptProject(Number(element.dataset.projectId)));
  registerEventAction('detail-project-terminate', (_event, element) => terminateProject(Number(element.dataset.projectId)));
  registerEventAction('detail-project-cancel-terminate', (_event, element) => cancelTerminate(Number(element.dataset.projectId)));
  registerEventAction('detail-project-pause', (_event, element) => pauseProject(Number(element.dataset.projectId)));
  registerEventAction('detail-project-resume', (_event, element) => resumeProject(Number(element.dataset.projectId)));
  registerEventAction('detail-chat-open', (_event, element) => openProjectFeishuChat(element.dataset.chatId));
  registerEventAction('detail-chat-create', (_event, element) => createProjectFeishuChat(Number(element.dataset.projectId)));
  registerEventAction('detail-chat-dissolve', (_event, element) => dissolveProjectFeishuChat(Number(element.dataset.projectId)));
  registerEventAction('detail-project-delete', (_event, element) => deleteProject(Number(element.dataset.projectId)));
  registerEventAction('detail-project-share', (_event, element) => shareProject(Number(element.dataset.projectId)));
  registerEventAction('detail-subtask-open', (event, element) =>
    openProjectSubTaskDetail(event, Number(element.dataset.taskId)));
  registerEventAction('detail-task-approve', (_event, element) =>
    taskApprove(Number(element.dataset.projectId), Number(element.dataset.taskId), element.dataset.projectType));
  registerEventAction('detail-task-reject', (_event, element) =>
    taskReject(Number(element.dataset.projectId), Number(element.dataset.taskId)));
  registerEventAction('detail-task-change-bonus', (_event, element) =>
    EMIE.actions.openTaskChangeBonus(Number(element.dataset.projectId), Number(element.dataset.taskId)));
  registerEventAction('detail-task-cancel-reject', (_event, element) =>
    taskCancelReject(Number(element.dataset.projectId), Number(element.dataset.taskId), Number(element.dataset.cycleId)));
  registerEventAction('detail-task-accept', (_event, element) =>
    taskAccept(Number(element.dataset.projectId), Number(element.dataset.taskId)));
  registerEventAction('detail-task-deliver', (_event, element) =>
    taskDeliver(Number(element.dataset.projectId), Number(element.dataset.taskId)));
  registerEventAction('detail-task-redeliver', (_event, element) =>
    taskRedeliver(Number(element.dataset.projectId), Number(element.dataset.taskId)));
  registerEventAction('detail-task-confirm-revision', (_event, element) =>
    taskConfirmRevision(Number(element.dataset.projectId), Number(element.dataset.taskId)));
  registerEventAction('detail-task-correct', (_event, element) =>
    taskCorrectDelivery(Number(element.dataset.projectId), Number(element.dataset.taskId)));
  registerEventAction('detail-task-withdraw', (_event, element) =>
    withdrawMarketTask(Number(element.dataset.projectId), Number(element.dataset.taskId)));
  registerEventAction('detail-task-cancel-accept', (_event, element) =>
    EMIE.actions.cancelAcceptedTask(Number(element.dataset.projectId), Number(element.dataset.taskId)));
  registerEventAction('detail-task-edit', (_event, element) =>
    editTask(Number(element.dataset.projectId), Number(element.dataset.taskId)));
  registerEventAction('detail-task-delete', (_event, element) =>
    deleteTask(Number(element.dataset.projectId), Number(element.dataset.taskId)));
  registerEventAction('detail-project-edit', (_event, element) => openEditProject(Number(element.dataset.projectId)));
  registerEventAction('detail-subtask-add', (_event, element) => addSubTask(Number(element.dataset.projectId)));
  registerEventAction('detail-rejection-record', (_event, element) =>
    openTaskRejectionRecord(Number(element.dataset.taskId), Number(element.dataset.attemptNo)));
  registerEventAction('detail-confirm-close', (_event, element) => element.closest('.modal-overlay')?.remove());
  registerEventAction('detail-workflow-close', () => closeM('workflowReviewModal'));
  registerEventAction('detail-workflow-submit', (_event, element) =>
    submitWorkflowDecision(Number(element.dataset.projectId), element.dataset.decision));
}
