const EMIE = window.EMIE;
const REFERENCE_FILE_ACCEPT = EMIE.fileAccept?.reference || 'image/*';
const ATTACHMENT_FILE_ACCEPT = EMIE.fileAccept?.attachment
  || '.ai,.step,.stp,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.rar,.7z,image/*';
const roleLabel = (...args) => EMIE.actions.roleLabel(...args);
const taskDeliveryLabel = (...args) => EMIE.actions.taskDeliveryLabel(...args);
const getCurrentUserName = (...args) => EMIE.actions.getCurrentUserName(...args);
const getCurrentUserId = (...args) => EMIE.actions.getCurrentUserId(...args);
const formModified = (...args) => EMIE.actions.formModified(...args);
const apiGet = (...args) => EMIE.actions.apiGet(...args);
const apiPost = (...args) => EMIE.actions.apiPost(...args);
const apiPut = (...args) => EMIE.actions.apiPut(...args);
const tryOpenModal = (...args) => EMIE.actions.tryOpenModal(...args);
const doneOpenModal = (...args) => EMIE.actions.doneOpenModal(...args);
const showActionError = (...args) => EMIE.actions.showActionError(...args);
const submitGuard = (...args) => EMIE.actions.submitGuard(...args);
const apiDelete = (...args) => EMIE.actions.apiDelete(...args);
const renderDatePicker = (...args) => EMIE.actions.renderDatePicker(...args);
const escHtml = (...args) => EMIE.actions.escHtml(...args);
const displayText = (...args) => EMIE.actions.displayText(...args);
const closeM = (...args) => EMIE.actions.closeM(...args);
const refreshAfterMutation = (...args) => EMIE.actions.refreshAfterMutation(...args);
const clearSWRCache = (...args) => EMIE.actions.clearSWRCache(...args);
const renderProjectDetailContent = (...args) => EMIE.actions.renderProjectDetailContent(...args);
const renderProjectActions = (...args) => EMIE.actions.renderProjectActions(...args);
const switchAssigneeType = (...args) => EMIE.actions.switchAssigneeType(...args);
const switchEditAssigneeType = (...args) => EMIE.actions.switchEditAssigneeType(...args);
const handleFileUpload = (...args) => EMIE.actions.handleFileUpload(...args);
const renderFileList = (...args) => EMIE.actions.renderFileList(...args);
const handleDeliverImages = (...args) => EMIE.actions.handleDeliverImages(...args);
const handleDeliverAttachments = (...args) => EMIE.actions.handleDeliverAttachments(...args);

function enabledPointRules(rules) {
  // 素材广场采纳积分由采纳流程自动发放，不属于子任务积分；S1 内部建设规则已下线。
  const hiddenFromSubTasks = new Set(['S1', 'M1', 'M2', 'M3', 'MATERIAL_MARKET_LAUNCH', 'MATERIAL_MARKET_DESIGN_ADOPTION', 'MATERIAL_MARKET_DIRECT_ADOPTION']);
  return (Array.isArray(rules) ? rules : []).filter(rule => rule.enabled !== false && !hiddenFromSubTasks.has(String(rule.ruleCode || '').toUpperCase()));
}

function pointRulesForTaskBinding(catalog) {
  const isVisualRule = rule => String(rule.ruleCode).startsWith('VIS_V3_');
  const hasVisualCatalog = Array.isArray(catalog) && catalog.some(isVisualRule);
  const enabled = enabledPointRules(catalog);
  return { rules: hasVisualCatalog ? enabled.filter(isVisualRule) : enabled, hasVisualCatalog };
}

function pointRuleDisplayName(code, description) {
  if (String(code || '').startsWith('D20_')) return description || code;
  const labels = {
    TASK_APPROVED: '通用任务（验收完成）',
    A1: '包装整套设计', A2: '包装单项设计', A3: '包装修改 / 刀模 / 箱规', A4: '包装多语言版',
    A5: '详情页全套设计', A6: '详情页局部 / 改版', A7: '主图 / 单张卖点图', A8: '海报 / 立牌 / 单页',
    A9: '展会物料整套', A10: 'UI界面 / 灯珠图案 / 待机页', A11: 'AI生图 / 场景图 / 推广图',
    B1: '原创产品设计', B2: '外采产品IP化设计', B3: '新增SKU / 配色衍生', B4: '展会样品 / 客户定制产品',
    B5: '3D建模渲染出图', B6: '3D公仔建模 / 输出',
    E1: '送审文件 / 送审调整', E2: '打样文件输出', E3: '报价文件', E4: '工厂跟单调色 / 大货文件',
    S1: '内部建设（素材库 / 模板库 / 提示词库 / 竞品图库）',
  };
  return labels[String(code || '').toUpperCase()] || description || code;
}

const POINT_RULE_PAGE_SIZE = 10;

function pointRuleTabs(values, selected, action, dataName, disabled) {
  const attribute = dataName === 'category' ? 'data-point-category-tab' : 'data-point-subcategory-tab';
  const tabs = ['', ...values].map(value => `<button type="button" role="tab" aria-selected="${value === selected ? 'true' : 'false'}" class="${value === selected ? 'is-active' : ''}" ${attribute}="${escHtml(value)}" data-emie-action="click:${action}" ${disabled ? 'disabled' : ''}>${escHtml(value || '全部')}</button>`).join('');
  return `<div class="point-rule-tabs" role="tablist"><span>${dataName === 'category' ? '一级分类' : '二级分类'}</span>${tabs}</div>`;
}

function pointRuleSelectionText(rule) {
  if (!rule) return '请选择一条积分规则';
  const score = rule.points == null ? '' : ` · ${Number(rule.points)} 分`;
  const history = rule.historical ? '（历史绑定）' : '';
  return `已选：${pointRuleDisplayName(rule.ruleCode, rule.description)}${history}${score}`;
}

function pointRulePickerView(rules, category, subcategory, keyword, page, selectedCode, disabled, options = {}) {
  const { boundRule, preserveSelection } = options;
  const categories = [...new Set(rules.map(rule => rule.category || '其他'))];
  const subcategories = category ? [...new Set(rules.filter(rule => rule.category === category).map(rule => rule.subcategory).filter(Boolean))] : [];
  const query = keyword.trim().toLowerCase();
  const filtered = rules.filter(rule => (!category || (rule.category || '其他') === category)
    && (!subcategory || rule.subcategory === subcategory)
    && (!query || `${rule.ruleCode || ''} ${rule.category || ''} ${rule.subcategory || ''} ${rule.description || ''}`.toLowerCase().includes(query)));
  const pages = Math.max(1, Math.ceil(filtered.length / POINT_RULE_PAGE_SIZE));
  const currentPage = Math.max(0, Math.min(page, pages - 1));
  const visible = filtered.slice(currentPage * POINT_RULE_PAGE_SIZE, (currentPage + 1) * POINT_RULE_PAGE_SIZE);
  const selectedRule = boundRule?.ruleCode === selectedCode
    ? boundRule
    : (preserveSelection ? rules : filtered).find(rule => String(rule.ruleCode) === selectedCode);
  const ruleRows = visible.length ? visible.map(rule => {
    const code = String(rule.ruleCode || '');
    const active = code === selectedCode;
    const name = pointRuleDisplayName(code, rule.description);
    const [title, work] = code.startsWith('VIS_V3_') ? name.split('｜', 2) : [name];
    return `<button type="button" class="point-rule-row ${active ? 'is-selected' : ''}" data-point-rule-code="${escHtml(code)}" data-emie-action="click:task-point-select" aria-pressed="${active}" ${disabled ? 'disabled' : ''}><span class="point-rule-row-check">${active ? '✓' : ''}</span><span class="point-rule-row-name">${escHtml(title)}<small>${escHtml(work || code)}${!work && rule.subcategory ? ` · ${escHtml(rule.subcategory)}` : ''}</small></span><strong>${Number(rule.points || 0)} 分</strong></button>`;
  }).join('') : '<div class="point-rule-empty">没有匹配的积分规则，请调整分类或关键词</div>';
  const paginationHtml = `<div class="point-rule-pagination"><span>共 ${filtered.length} 条 · ${filtered.length ? currentPage + 1 : 0} / ${pages} 页</span><div><button type="button" data-emie-action="click:task-point-page" data-page="${currentPage - 1}" ${currentPage <= 0 || disabled ? 'disabled' : ''} aria-label="上一页">‹</button><button type="button" data-emie-action="click:task-point-page" data-page="${currentPage + 1}" ${currentPage >= pages - 1 || disabled ? 'disabled' : ''} aria-label="下一页">›</button></div></div>`;
  return {
    subcategories,
    page: currentPage,
    ruleRows,
    paginationHtml,
    selectedCode: selectedRule ? selectedCode : '',
    selectionText: pointRuleSelectionText(selectedRule),
    html: `<div class="point-rule-search"><span aria-hidden="true">⌕</span><input type="search" data-point-search data-emie-action="input:task-point-search" aria-label="搜索积分规则" placeholder="搜索规则名称或编号" value="${escHtml(keyword)}" ${disabled ? 'disabled' : ''}></div>${pointRuleTabs(categories, category, 'task-point-category-tab', 'category', disabled)}<div data-point-subcategory-tabs ${subcategories.length ? '' : 'hidden'}>${pointRuleTabs(subcategories, subcategory, 'task-point-subcategory-tab', 'subcategory', disabled)}</div><div class="point-rule-results"><div class="point-rule-list">${ruleRows}</div>${paginationHtml}</div><input type="hidden" name="pointRuleCode" value="${escHtml(selectedRule ? selectedCode : '')}"><div class="point-rule-selected">${escHtml(pointRuleSelectionText(selectedRule))}<button type="button" data-emie-action="click:task-point-clear" ${selectedRule && !disabled ? '' : 'hidden'}>清除选择</button></div>`
  };
}

function renderPointRulePicker(rules, selectedCode = '', disabled = false, options = {}) {
  const active = enabledPointRules(rules).sort((a, b) => String(a.ruleCode || '').localeCompare(String(b.ruleCode || ''), undefined, { numeric: true }));
  const selected = active.find(rule => String(rule.ruleCode) === String(selectedCode));
  const category = selected?.category || '';
  const subcategory = selected?.subcategory || '';
  const selectedIndex = selected ? active.filter(rule => (!category || rule.category === category) && (!subcategory || rule.subcategory === subcategory)).indexOf(selected) : -1;
  const initial = pointRulePickerView(active, category, subcategory, '', selectedIndex < 0 ? 0 : Math.floor(selectedIndex / POINT_RULE_PAGE_SIZE), String(selectedCode || ''), disabled, options);
  return `<div class="point-rule-picker" data-rules="${escHtml(JSON.stringify(active))}" data-options="${escHtml(JSON.stringify(options))}" data-category="${escHtml(category)}" data-subcategory="${escHtml(subcategory)}" data-page="${initial.page}">${initial.html}</div>`;
}

function updatePointRulePicker(element, resetListScroll = false) {
  const picker = element.closest('.point-rule-picker');
  const rules = JSON.parse(picker.dataset.rules);
  const options = JSON.parse(picker.dataset.options);
  const category = picker.dataset.category || '';
  const subcategory = picker.dataset.subcategory || '';
  const keyword = picker.querySelector('[data-point-search]').value;
  const selectedCode = picker.querySelector('[name="pointRuleCode"]').value;
  const view = pointRulePickerView(rules, category, subcategory, keyword, Number(picker.dataset.page || 0), selectedCode, false, options);
  picker.dataset.page = String(view.page);
  picker.querySelectorAll('[data-point-category-tab]').forEach(tab => {
    const active = tab.dataset.pointCategoryTab === category;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  picker.querySelector('[data-point-subcategory-tabs]').innerHTML = view.subcategories.length
    ? pointRuleTabs(view.subcategories, subcategory, 'task-point-subcategory-tab', 'subcategory', false)
    : '';
  picker.querySelector('[data-point-subcategory-tabs]').hidden = !view.subcategories.length;
  picker.querySelector('[name="pointRuleCode"]').value = view.selectedCode;
  const ruleList = picker.querySelector('.point-rule-list');
  ruleList.innerHTML = view.ruleRows;
  if (resetListScroll) ruleList.scrollTop = 0;
  picker.querySelector('.point-rule-pagination').outerHTML = view.paginationHtml;
  const selected = picker.querySelector('.point-rule-selected');
  selected.firstChild.textContent = view.selectionText;
  selected.querySelector('button').hidden = !view.selectedCode;
}

function pointRuleCategoryHint(category) {
  return ({ A: '常规设计执行类任务', B: '复杂/重点设计任务', E: '简单辅助类任务', S: '特殊或专项任务' }[String(category || '').toUpperCase()] || '按管理员配置的积分规则执行');
}


// ==================== 添加 / 编辑子任务 ====================

function handleSubTaskRefImages(input) {
  handleFileUpload(input, EMIE.projectState.subTaskRefImages, 6, '参考图片', true);
}
function handleSubTaskAttachments(input) {
  handleFileUpload(input, EMIE.projectState.subTaskAttachments, 5, '附件', false);
}

async function referenceSubTaskProjectFiles(pid, kind) {
  const parentModal = document.getElementById('addSubTaskModal');
  if (!parentModal || parentModal.dataset.projectId !== String(pid)) return;
  const reference = kind === 'reference';
  const selected = reference ? EMIE.projectState.subTaskRefImages : EMIE.projectState.subTaskAttachments;
  const files = await EMIE.actions.pickProjectFiles({
    projectId: pid, kind, selected, maxCount: reference ? 6 : 5, parentModal,
  });
  if (!files?.length || !parentModal.isConnected || parentModal.dataset.modalClosing === '1') return;
  selected.push(...files);
  renderFileList(selected, reference ? '参考图片' : '附件');
  formModified();
}

async function addSubTask(pid) {
  if (document.getElementById('addSubTaskModal')) return;
  if (!EMIE.actions.hasPermission('subtask.create')) {
    window.EMIE.actions.showSystemAlert('当前账号没有新建子任务的权限');
    return;
  }
  const currentDetail = EMIE.projectState.currentProjectDetail;
  if (Number(currentDetail?.id) === Number(pid) && !EMIE.actions.canCreateProjectSubTasks(currentDetail)) {
    window.EMIE.actions.showSystemAlert('仅项目负责人、协作企划或管理员可新建子任务');
    return;
  }
  const viewer = `${EMIE.state.currentRole}:${getCurrentUserId()}`;
  // 清理可能残留的其他弹窗，避免遮挡
  document.querySelectorAll('.modal-overlay').forEach(el => {
    if (el.id !== 'projectDetailModal' && el.id !== 'addSubTaskModal') el.remove();
  });
  EMIE.projectState.subTaskRefImages = [];
  EMIE.projectState.subTaskAttachments = [];
  let catalog;
  try {
    catalog = await apiGet('/points/rules');
  } catch (error) {
    window.EMIE.actions.showSystemAlert('积分规则加载失败：' + (error.message || '请稍后重试'));
    return;
  }
  if (viewer !== `${EMIE.state.currentRole}:${getCurrentUserId()}`) return;
  const { rules: pointRules, hasVisualCatalog } = pointRulesForTaskBinding(catalog);
  const designerOpts = `<option value="">请选择设计师</option>` +
    EMIE.state.users.designer.map(u => `<option value="${u.userId}">${escHtml(displayText(u.name))} (${escHtml(displayText(u.title, '未设置职级'))})</option>`).join('');
  const supplychainOpts = EMIE.state.users.supplychain && EMIE.state.users.supplychain.length
    ? `<option value="">请选择供应链</option>` +
    EMIE.state.users.supplychain.map(u => `<option value="${u.userId}">${escHtml(displayText(u.name))} (${escHtml(displayText(u.title, '未设置职级'))})</option>`).join('')
    : `<option value="">暂无供应链人员</option>`;
  const plannerOpts = EMIE.state.users.planner && EMIE.state.users.planner.length
    ? `<option value="">请选择企划</option>` +
    EMIE.state.users.planner.map(u => `<option value="${u.userId}">${escHtml(displayText(u.name))} (${escHtml(displayText(u.title, '未设置职级'))})</option>`).join('')
    : `<option value="">暂无企划人员</option>`;
  const salesOpts = EMIE.state.users.sales && EMIE.state.users.sales.length
    ? `<option value="">请选择销售</option>` +
      EMIE.state.users.sales.map(u => `<option value="${u.userId}">${escHtml(displayText(u.name))} (${escHtml(displayText(u.title, '未设置职级'))})</option>`).join('')
    : `<option value="">暂无销售人员</option>`;
  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.id = 'addSubTaskModal';
  modal.dataset.projectId = String(pid);
  modal.innerHTML = `
    <button class="modal-close-float" data-emie-action="click:task-add-close">✕</button>
    <div class="modal modal-lg">
      <div class="modal-header"><div class="modal-header-left"><div class="modal-title">➕ 添加子任务</div></div></div>
      <div class="modal-body">
        <form id="addSubTaskForm" data-viewer-key="${escHtml(viewer)}">
          <div class="form-group"><label class="form-label"><span class="required">*</span> 子任务名称</label><input type="text" class="form-input" name="name" required placeholder="如：首页Banner设计、详情页布局..." data-emie-action="input:task-clear-field-error"></div>
          <div class="form-row">
            <div class="form-group"><label class="form-label"><span class="required">*</span> 所属阶段</label>
              <select class="form-select" name="workflowStage" required>
                <option value="">请选择子任务所属阶段</option>
                <option value="design">设计</option>
                <option value="design_review">设计送审</option>
                <option value="three_d_review">3D送审</option>
                <option value="sample_review">打样送审</option>
                <option value="promotion">产品宣发</option>
                <option value="bulk">大货</option>
              </select>
            </div>
            <div class="form-group"><label class="form-label"><span class="required">*</span> 计划要求完成时间</label>${renderDatePicker('plannedDate', {required:true})}</div>
          </div>
          <div class="form-group" id="addSubTaskPointRuleGroup"><label class="form-label"><span class="required">*</span> ${hasVisualCatalog ? '任务类型' : '积分规则'}</label>
            ${renderPointRulePicker(pointRules)}
            <div style="font-size:12px;color:var(--gray-500);margin-top:5px;">创建后将锁定规则快照并参与积分计算。</div>
          </div>
          <div class="form-group"><label class="form-label"><span class="required">*</span> 负责人类型</label>
            <div style="display:flex;gap:16px;">
              <label class="checkbox-item checked" style="cursor:pointer;" data-emie-action="click:task-add-assignee" data-assignee-role="designer">
                <input type="radio" name="assigneeRole" value="designer" checked style="display:none;"> 👨‍🎨 设计师
              </label>
              <label class="checkbox-item" style="cursor:pointer;" data-emie-action="click:task-add-assignee" data-assignee-role="supplychain">
                <input type="radio" name="assigneeRole" value="supplychain" style="display:none;"> 🛒 供应链
              </label>
              <label class="checkbox-item" style="cursor:pointer;" data-emie-action="click:task-add-assignee" data-assignee-role="planner">
                <input type="radio" name="assigneeRole" value="planner" style="display:none;"> 📋 企划
              </label>
              <label class="checkbox-item" style="cursor:pointer;" data-emie-action="click:task-add-assignee" data-assignee-role="sales">
                <input type="radio" name="assigneeRole" value="sales" style="display:none;"> 💼 销售
              </label>
              <label class="checkbox-item" style="cursor:pointer;" data-emie-action="click:task-add-assignee" data-assignee-role="promotion">
                <input type="radio" name="assigneeRole" value="promotion" style="display:none;"> 📣 产品推广
              </label>
            </div>
          </div>
          <div class="form-group"><label class="form-label"><span class="required">*</span> 指派子任务负责人</label>
            <div id="addSubTaskAssignmentMode" style="display:flex;gap:12px;margin-bottom:10px;">
              <label class="checkbox-item checked"><input type="radio" name="assignmentMode" value="direct" checked data-emie-action="change:task-assignment-mode" data-market-mode="false"> 指定设计师</label>
              <label class="checkbox-item"><input type="radio" name="assignmentMode" value="market" data-emie-action="change:task-assignment-mode" data-market-mode="true"> 发布到接单市场</label>
            </div>
            <select class="form-select" name="designerId" id="addSubTaskDesignerId" data-emie-action="change:task-clear-field-error">${designerOpts}</select>
            <div id="addSubTaskMarketHint" style="display:none;margin-top:8px;font-size:12px;color:var(--gray-500);">发布后所有设计师均可查看，先抢先得。</div>
            <input type="hidden" name="assigneeRole" id="addSubTaskAssigneeRole" value="designer">
          </div>
          <div class="form-group"><label class="form-label">细节要求说明</label><textarea class="form-textarea" name="details" placeholder="子任务的具体要求说明..." data-emie-action="input:task-clear-field-error"></textarea></div>
        </form>
        <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--gray-200);">
          <div class="project-file-reference-heading"><span class="form-label">🖼️ 参考图片（企划/销售提供，可选）</span><button type="button" class="btn btn-outline btn-sm" data-emie-action="click:task-reference-project-files" data-project-id="${pid}" data-kind="reference">引用项目文件</button></div>
          <div class="upload-area" data-emie-action="click:task-open-file-input" data-input-id="subTaskRefImageInput">
            <div>📁 拖拽图片到此处，或点击选择图片</div>
            <input type="file" id="subTaskRefImageInput" multiple accept="${REFERENCE_FILE_ACCEPT}" style="display:none" data-emie-action="change:task-subtask-ref-images">
          </div>
          <div class="file-list" id="createRefImageList"></div>
        </div>
        <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--gray-200);">
          <div class="project-file-reference-heading"><span class="form-label">📎 附件（可选）</span><button type="button" class="btn btn-outline btn-sm" data-emie-action="click:task-reference-project-files" data-project-id="${pid}" data-kind="attachment">引用项目文件</button></div>
          <div class="upload-area" data-emie-action="click:task-open-file-input" data-input-id="subTaskAttachmentInput">
            <div>📁 拖拽文件到此处，或点击选择文件</div>
            <input type="file" id="subTaskAttachmentInput" multiple accept="${ATTACHMENT_FILE_ACCEPT}" style="display:none" data-emie-action="change:task-subtask-attachments">
          </div>
          <div class="file-list" id="createAttachmentList"></div>
        </div>
        <div style="margin-top:8px;padding:10px;background:var(--warning-light);border-radius:8px;font-size:12px;color:#92400E;">
          💡 提示：可多次添加子任务。所有子任务完成后，项目才算完成。
        </div>
      </div>
      <div class="modal-footer"><button class="btn btn-outline" data-emie-action="click:task-add-close">取消</button><button class="btn btn-outline" data-emie-action="click:task-save-draft" data-project-id="${pid}">保存草稿</button><button class="btn btn-primary" data-emie-action="click:task-submit-add" data-project-id="${pid}">确认添加</button></div>
    </div>`;
  document.body.appendChild(modal);
  try {
    const draft = JSON.parse(sessionStorage.getItem(`design_pm_subtask_draft_${pid}`) || 'null');
    if (draft) {
      Object.entries(draft).forEach(([name, value]) => {
        if (name === 'pointRuleCode') return;
        const fields = [...document.querySelectorAll(`#addSubTaskForm [name="${name}"]`)];
        if (fields[0]?.type === 'radio') {
          fields.forEach(field => { field.checked = field.value === value; });
        } else if (fields[0]?.type === 'checkbox') {
          fields[0].checked = value === 'true';
        } else if (fields[0] && typeof value === 'string') {
          fields[0].value = value;
        }
      });
      const rule = pointRules.find(item => item.ruleCode === draft.pointRuleCode);
      if (rule) {
        const picker = modal.querySelector('.point-rule-picker');
        const selection = picker.querySelector('[name="pointRuleCode"]');
        selection.value = rule.ruleCode;
        picker.dataset.category = rule.category || '';
        picker.dataset.subcategory = rule.subcategory || '';
        updatePointRulePicker(selection);
      }
      const market = document.querySelector('#addSubTaskForm [name="assignmentMode"]:checked')?.value === 'market';
      toggleSubTaskMarketMode(market);
    }
  } catch (e) { console.warn('恢复子任务草稿失败', e); }
}

function toggleSubTaskMarketMode(market) {
  const form = document.getElementById('addSubTaskForm');
  const select = document.getElementById('addSubTaskDesignerId');
  const hint = document.getElementById('addSubTaskMarketHint');
  if (form) form.dataset.assignmentMode = market ? 'market' : 'direct';
  if (select) {
    select.disabled = market;
    select.style.display = market ? 'none' : '';
    if (market) select.value = '';
  }
  if (hint) hint.style.display = market ? '' : 'none';
  document.querySelectorAll('#addSubTaskAssignmentMode .checkbox-item').forEach(label => {
    label.classList.toggle('checked', label.querySelector('input')?.checked === true);
  });
}

function saveSubTaskDraft(pid) {
  const form = document.getElementById('addSubTaskForm');
  if (!form || !pid) return;
  const draft = Object.fromEntries(new FormData(form).entries());
  sessionStorage.setItem(`design_pm_subtask_draft_${pid}`, JSON.stringify(draft));
  closeM('addSubTaskModal', true);
  showActionError('子任务草稿已保存');
}

async function submitAddSubTask(pid) {
  const openForm = document.getElementById('addSubTaskForm');
  if (openForm?.dataset.viewerKey && openForm.dataset.viewerKey !== `${EMIE.state.currentRole}:${getCurrentUserId()}`) {
    window.EMIE.actions.showSystemAlert('当前身份已变化，请重新打开子任务');
    return;
  }
  if (!pid) { window.EMIE.actions.showSystemAlert('项目ID无效'); return; }
  if (EMIE.projectState.uploadingCount > 0) { window.EMIE.actions.showSystemAlert('文件正在上传中，请等待上传完成'); return; }
  // 清除之前错误
  document.querySelectorAll('#addSubTaskForm .field-error').forEach(el => el.remove());
  document.querySelectorAll('#addSubTaskForm .form-input, #addSubTaskForm .form-select, #addSubTaskForm .form-textarea').forEach(el => el.style.borderColor = '');

  function showError(name, msg) {
    const input = document.querySelector(`#addSubTaskForm [name="${name}"]`);
    if (!input) return;
    const group = input.closest('.form-group');
    if (!group) return;
    const err = document.createElement('div');
    err.className = 'field-error';
    err.style.cssText = 'color:var(--danger);font-size:12px;margin-top:4px;';
    err.textContent = '❌ ' + msg;
    group.appendChild(err);
    input.style.borderColor = 'var(--danger)';
  }

  const fd = new FormData(document.getElementById('addSubTaskForm'));
  const data = Object.fromEntries(fd.entries());
  // 直接从当前选中的 radio 读取，避免事件代理或同名字段导致模式丢失。
  const form = document.getElementById('addSubTaskForm');
  data.publishToMarket = form?.dataset.assignmentMode === 'market'
    || document.querySelector('#addSubTaskForm [name="assignmentMode"]:checked')?.value === 'market';
  delete data.assignmentMode;
  data.requiredSkillTags = JSON.stringify(String(data.requiredSkillTagsText || '').split(/[,，]/).map(value => value.trim()).filter(Boolean));
  delete data.requiredSkillTagsText;
  let hasErr = false;

  if (!data.name) { showError('name', '请填写子任务名称'); hasErr = true; }
  if (!data.workflowStage) { showError('workflowStage', '请选择子任务所属阶段'); hasErr = true; }
  if (data.assigneeRole === 'designer' && !data.pointRuleCode) { showError('pointRuleCode', '请选择积分规则'); hasErr = true; }
  if (data.assigneeRole !== 'designer') data.pointRuleCode = '';
  if (!data.plannedDate) { showError('plannedDate', '请选择计划完成时间'); hasErr = true; }
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(data.plannedDate) || isNaN(new Date(data.plannedDate).getTime())) {
    showError('plannedDate', '日期格式不正确（yyyy-mm-dd）');
    hasErr = true;
  } else {
    const parts = data.plannedDate.split('-');
    const m = parseInt(parts[1]), day = parseInt(parts[2]);
    if (m < 1 || m > 12 || day < 1 || day > 31) {
      showError('plannedDate', '日期超出有效范围');
      hasErr = true;
    } else {
      // 禁止选择早于今天的日期
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const selected = new Date(data.plannedDate);
      if (selected < today) {
        showError('plannedDate', '计划完成时间不能早于今天');
        hasErr = true;
      }
    }
  }

  // 子任务负责人：未指定可以提交，但"请选择子任务负责人"不允许
  const designerSel = document.querySelector('#addSubTaskForm [name="designerId"]');
  if (!data.publishToMarket && designerSel && designerSel.selectedIndex === 0) {
    showError('designerId', '请选择子任务负责人');
    hasErr = true;
  }
  if (hasErr) return;

  data.currentUser = getCurrentUserName();
  data.currentRole = EMIE.state.currentRole;
  // 始终提交图片和附件列表
  data.referenceImagesJson = JSON.stringify(EMIE.projectState.subTaskRefImages.map(img => ({name: img.name, url: img.url, size: img.size, storedName: img.storedName})));
  data.attachmentsJson = JSON.stringify(EMIE.projectState.subTaskAttachments.map(a => ({name: a.name, url: a.url, size: a.size, storedName: a.storedName})));

  try {
    const detail = await apiPost(`/projects/${pid}/tasks`, data);
    sessionStorage.removeItem(`design_pm_subtask_draft_${pid}`);
    closeM('addSubTaskModal');
    const detailBody = document.querySelector('#projectDetailModal .modal-body');
    const detailActions = document.getElementById('detailActions');
    if (detailBody) detailBody.innerHTML = renderProjectDetailContent(detail);
    if (detailActions) detailActions.innerHTML = renderProjectActions(detail);
    await refreshAfterMutation(pid);
  } catch (e) {
    window.EMIE.actions.showSystemAlert('添加失败: ' + (e.message || '未知错误'));
  }
}

function editTask(pid, tid) {
  if (!EMIE.actions.hasPermission('subtask.edit')) {
    window.EMIE.actions.showSystemAlert('当前账号没有编辑子任务的权限');
    return;
  }
  if (!tryOpenModal('editTaskModal')) return;
  const viewer = `${EMIE.state.currentRole}:${getCurrentUserId()}`;
  Promise.all([apiGet(`/projects/${pid}`), apiGet('/points/rules')]).then(([detail, rules]) => {
    if (viewer !== `${EMIE.state.currentRole}:${getCurrentUserId()}`) { doneOpenModal('editTaskModal'); return; }
    const task = detail.tasks.find(t => t.id === tid);
    if (!task) { doneOpenModal('editTaskModal'); return; }
    if (!EMIE.actions.canManageProjectTask(detail, task)) {
      doneOpenModal('editTaskModal');
      window.EMIE.actions.showSystemAlert('当前账号没有管理该子任务的权限');
      return;
    }
    const selectedCode = task.pointRuleCode || '';
    const catalogRule = rules.find(rule => rule.ruleCode === selectedCode);
    const { rules: selectableRules } = pointRulesForTaskBinding(rules);
    const boundRule = selectedCode ? {
      ruleCode: selectedCode,
      description: catalogRule?.description,
      points: task.basePointSnapshot,
      historical: !catalogRule || catalogRule.enabled === false,
    } : null;
    let requiredSkillTagsText = '';
    try { requiredSkillTagsText = (JSON.parse(task.requiredSkillTagsJson || '[]') || []).join('、'); } catch (e) {}
    // 加载现有图片和附件
    EMIE.projectState.editTaskRefImages = [];
    EMIE.projectState.editTaskAttachments = [];
    if (task.referenceImagesJson) {
      try { EMIE.projectState.editTaskRefImages = JSON.parse(task.referenceImagesJson); } catch(e) {}
    }
    if (task.attachmentsJson) {
      try { EMIE.projectState.editTaskAttachments = JSON.parse(task.attachmentsJson); } catch(e) {}
    }

    const designerOpts = task.assigneeRole === 'promotion'
      ? (EMIE.state.users.promotion && EMIE.state.users.promotion.length
          ? '<option value="">请选择产品推广</option>' +
            EMIE.state.users.promotion.map(u => `<option value="${u.userId}" ${(task.designerId === u.userId) ? 'selected' : ''}>${escHtml(displayText(u.name))} (${escHtml(displayText(u.title, '未设置职级'))})</option>`).join('')
          : '<option value="">暂无产品推广人员</option>')
      : task.assigneeRole === 'planner'
      ? (EMIE.state.users.planner && EMIE.state.users.planner.length
          ? '<option value="">请选择企划</option>' +
            EMIE.state.users.planner.map(u => `<option value="${u.userId}" ${(task.designerId === u.userId) ? 'selected' : ''}>${escHtml(displayText(u.name))} (${escHtml(displayText(u.title, '未设置职级'))})</option>`).join('')
          : '<option value="">暂无企划人员</option>')
      : task.assigneeRole === 'sales'
        ? (EMIE.state.users.sales && EMIE.state.users.sales.length
            ? '<option value="">请选择销售</option>' +
              EMIE.state.users.sales.map(u => `<option value="${u.userId}" ${(task.designerId === u.userId) ? 'selected' : ''}>${escHtml(displayText(u.name))} (${escHtml(displayText(u.title, '未设置职级'))})</option>`).join('')
            : '<option value="">暂无销售人员</option>')
      : task.assigneeRole === 'supplychain'
        ? (EMIE.state.users.supplychain && EMIE.state.users.supplychain.length
            ? '<option value="">请选择供应链</option>' +
              EMIE.state.users.supplychain.map(u => `<option value="${u.userId}" ${(task.designerId === u.userId) ? 'selected' : ''}>${escHtml(displayText(u.name))} (${escHtml(displayText(u.title, '未设置职级'))})</option>`).join('')
            : '<option value="">暂无供应链人员</option>')
        : '<option value="">请选择设计师</option>' +
          (EMIE.state.users.designer || []).map(u => `<option value="${u.userId}" ${(task.designerId === u.userId) ? 'selected' : ''}>${escHtml(displayText(u.name))} (${escHtml(displayText(u.title, '未设置职级'))})</option>`).join('');

    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.id = 'editTaskModal';
    modal.innerHTML = `
    <button class="modal-close-float" data-emie-action="click:task-edit-close">✕</button>
      <div class="modal modal-lg">
        <div class="modal-header"><div class="modal-header-left"><div class="modal-title">✏️ 编辑子任务</div></div></div>
        <div class="modal-body">
          <form id="editTaskForm" data-original-point-rule="${escHtml(selectedCode)}" data-viewer-key="${escHtml(viewer)}">
            <div class="form-group"><label class="form-label">子任务名称</label><input type="text" class="form-input" name="name" value="${escHtml(task.name)}"></div>
            <div class="form-row">
              <div class="form-group"><label class="form-label"><span class="required">*</span> 所属阶段</label>
                <select class="form-select" name="workflowStage" required>
                  <option value="design" ${!task.workflowStage || task.workflowStage === 'design' ? 'selected' : ''}>设计</option>
                  <option value="design_review" ${task.workflowStage === 'design_review' ? 'selected' : ''}>设计送审</option>
                  <option value="three_d_review" ${task.workflowStage === 'three_d_review' ? 'selected' : ''}>3D送审</option>
                  <option value="sample_review" ${task.workflowStage === 'sample_review' ? 'selected' : ''}>打样送审</option>
                  <option value="promotion" ${task.workflowStage === 'promotion' ? 'selected' : ''}>产品宣发</option>
                  <option value="bulk" ${task.workflowStage === 'bulk' ? 'selected' : ''}>大货</option>
                </select>
              </div>
              <div class="form-group"><label class="form-label">计划完成时间</label>${renderDatePicker('plannedDate', {value: task.plannedDate || ''})}</div>
            </div>
            <input type="hidden" name="requiredSkillTagsText" value="">
            <div class="form-group" id="editSubTaskPointRuleGroup" style="${(task.assigneeRole || 'designer') === 'designer' ? '' : 'display:none;'}"><label class="form-label">积分规则（可选）</label>
              ${renderPointRulePicker(selectableRules, selectedCode, task.status !== 'pending', { preserveSelection: true, boundRule })}
              ${task.status !== 'pending' ? '<div style="font-size:12px;color:var(--gray-500);margin-top:5px;">任务已开始，积分规则快照不可修改。</div>' : '<div style="font-size:12px;color:var(--gray-500);margin-top:5px;">留空则不计积分；选择规则后，任务开始后不可修改。</div>'}
            </div>
            <div class="form-group"><label class="form-label"><span class="required">*</span> 负责人类型</label>
              <div style="display:flex;gap:16px;">
                <label class="checkbox-item ${task.assigneeRole === 'designer' || !task.assigneeRole ? 'checked' : ''}" style="cursor:pointer;" data-emie-action="click:task-edit-assignee" data-assignee-role="designer">
                  <input type="radio" name="assigneeRole" value="designer" ${task.assigneeRole === 'designer' || !task.assigneeRole ? 'checked' : ''} style="display:none;"> 👨‍🎨 设计师
                </label>
                <label class="checkbox-item ${task.assigneeRole === 'supplychain' ? 'checked' : ''}" style="cursor:pointer;" data-emie-action="click:task-edit-assignee" data-assignee-role="supplychain">
                  <input type="radio" name="assigneeRole" value="supplychain" ${task.assigneeRole === 'supplychain' ? 'checked' : ''} style="display:none;"> 🛒 供应链
                </label>
                <label class="checkbox-item ${task.assigneeRole === 'planner' ? 'checked' : ''}" style="cursor:pointer;" data-emie-action="click:task-edit-assignee" data-assignee-role="planner">
                  <input type="radio" name="assigneeRole" value="planner" ${task.assigneeRole === 'planner' ? 'checked' : ''} style="display:none;"> 📋 企划
                </label>
                <label class="checkbox-item ${task.assigneeRole === 'sales' ? 'checked' : ''}" style="cursor:pointer;" data-emie-action="click:task-edit-assignee" data-assignee-role="sales">
                  <input type="radio" name="assigneeRole" value="sales" ${task.assigneeRole === 'sales' ? 'checked' : ''} style="display:none;"> 💼 销售
                </label>
                <label class="checkbox-item ${task.assigneeRole === 'promotion' ? 'checked' : ''}" style="cursor:pointer;" data-emie-action="click:task-edit-assignee" data-assignee-role="promotion">
                  <input type="radio" name="assigneeRole" value="promotion" ${task.assigneeRole === 'promotion' ? 'checked' : ''} style="display:none;"> 📣 产品推广
                </label>
              </div>
            </div>
            <div class="form-group"><label class="form-label"><span class="required">*</span> 指派子任务负责人</label>
              <select class="form-select" name="designerId" id="editSubTaskDesignerId">${designerOpts}</select>
              <input type="hidden" name="assigneeRole" id="editSubTaskAssigneeRole" value="${task.assigneeRole || 'designer'}">
            </div>
            <div class="form-group"><label class="form-label">细节要求说明</label><textarea class="form-textarea" name="details">${escHtml(task.details)}</textarea></div>
          </form>
          <div style="margin-top:20px;padding-top:16px;border-top:1px solid var(--gray-200);">
            <div class="form-label" style="margin-bottom:8px;">🖼️ 参考图片（企划/销售提供，可选）</div>
            <div class="upload-area" data-emie-action="click:task-open-file-input" data-input-id="editRefImageInput">
              <div>📁 拖拽图片到此处，或点击选择图片</div>
              <input type="file" id="editRefImageInput" multiple accept="${REFERENCE_FILE_ACCEPT}" style="display:none" data-emie-action="change:task-edit-ref-images">
            </div>
            <div class="file-list" id="createRefImageList"></div>
          </div>
          <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--gray-200);">
            <div class="form-label" style="margin-bottom:8px;">📎 附件（可选）</div>
            <div class="upload-area" data-emie-action="click:task-open-file-input" data-input-id="editAttachmentInput">
              <div>📁 拖拽文件到此处，或点击选择文件</div>
            <input type="file" id="editAttachmentInput" multiple accept="${ATTACHMENT_FILE_ACCEPT}" style="display:none" data-emie-action="change:task-edit-attachments">
            </div>
            <div class="file-list" id="createAttachmentList"></div>
          </div>
        </div>
        <div class="modal-footer"><button class="btn btn-outline" data-emie-action="click:task-edit-close">取消</button><button class="btn btn-primary" data-emie-action="click:task-submit-edit" data-project-id="${pid}" data-task-id="${tid}">保存修改</button></div>
      </div>`;
    document.body.appendChild(modal);
    doneOpenModal('editTaskModal');
    // 渲染现有文件
    if (EMIE.projectState.editTaskRefImages.length) renderFileList(EMIE.projectState.editTaskRefImages, '编辑参考图片');
    if (EMIE.projectState.editTaskAttachments.length) renderFileList(EMIE.projectState.editTaskAttachments, '编辑附件');
  }).catch(() => doneOpenModal('editTaskModal'));
}

function handleEditRefImages(input) { handleFileUpload(input, EMIE.projectState.editTaskRefImages, 6, '编辑参考图片', true); }
function handleEditAttachments(input) { handleFileUpload(input, EMIE.projectState.editTaskAttachments, 9, '编辑附件', false); }

async function submitEditTask(pid, tid) {
  if (EMIE.projectState.uploadingCount > 0) { window.EMIE.actions.showSystemAlert('文件正在上传中，请等待上传完成'); return; }
  const form = document.getElementById('editTaskForm');
  if (form?.dataset.viewerKey && form.dataset.viewerKey !== `${EMIE.state.currentRole}:${getCurrentUserId()}`) {
    window.EMIE.actions.showSystemAlert('当前身份已变化，请重新打开子任务');
    return;
  }
  const fd = new FormData(form);
  const data = Object.fromEntries(fd.entries());
  if (data.assigneeRole !== 'designer' || data.pointRuleCode === form.dataset.originalPointRule) delete data.pointRuleCode;
  if (Object.prototype.hasOwnProperty.call(data, 'requiredSkillTagsText')) {
    data.requiredSkillTags = JSON.stringify(String(data.requiredSkillTagsText || '').split(/[,，、]/).map(value => value.trim()).filter(Boolean));
    delete data.requiredSkillTagsText;
  }

  // 验证计划时间不能早于今天
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (data.plannedDate && /^\d{4}-\d{2}-\d{2}$/.test(data.plannedDate)) {
    const selected = new Date(data.plannedDate);
    if (selected < today) {
      window.EMIE.actions.showSystemAlert('计划完成时间不能早于今天');
      return;
    }
  }

  data.currentUser = getCurrentUserName();
  data.currentRole = EMIE.state.currentRole;
  // 始终提交当前图片和附件列表（包含已有的和新上传的）
  data.referenceImagesJson = JSON.stringify(EMIE.projectState.editTaskRefImages.map(img => ({name: img.name, url: img.url, size: img.size, storedName: img.storedName})));
  data.attachmentsJson = JSON.stringify(EMIE.projectState.editTaskAttachments.map(a => ({name: a.name, url: a.url, size: a.size, storedName: a.storedName})));

  try {
    await apiPut(`/projects/${pid}/tasks/${tid}`, data);
    closeM('editTaskModal');
    await refreshAfterMutation(pid);
  } catch (e) {
    window.EMIE.actions.showSystemAlert('编辑失败: ' + e.message);
  }
}

async function deleteTask(pid, tid) {
  if (!EMIE.actions.hasPermission('subtask.delete')) {
    window.EMIE.actions.showSystemAlert('当前账号没有删除子任务的权限');
    return;
  }
  if (!await EMIE.actions.showSystemConfirm('确定要删除这个子任务吗？此操作不可恢复。')) return;
  try {
    await apiDelete(`/projects/${pid}/tasks/${tid}`);
    closeM('editTaskModal');
    await refreshAfterMutation(pid);
  } catch (e) {
    window.EMIE.actions.showSystemAlert('删除失败: ' + e.message);
  }
}

async function withdrawMarketTask(pid, tid) {
  if (!EMIE.actions.hasPermission('subtask.edit')) {
    window.EMIE.actions.showSystemAlert('当前账号没有编辑子任务的权限');
    return;
  }
  if (!await EMIE.actions.showSystemConfirm('确认将该任务撤出接单市场？撤回后设计师将无法抢单。')) return;
  try {
    await apiPost(`/projects/${pid}/tasks/${tid}/withdraw-market`, {});
    await refreshAfterMutation(pid);
  } catch (e) {
    window.EMIE.actions.showSystemAlert('撤回失败: ' + e.message);
  }
}

function canWithdrawAcceptedTask(task, { readOnly = false } = {}) {
  const userId = getCurrentUserId();
  return !readOnly && !!userId && !!task.designerId
    && String(task.designerId) === String(userId)
    && EMIE.actions.hasPermission('subtask.accept')
    && task.status === 'accepted'
    && !task.pendingChangeBonusRequestId
    && !(task.rejectionRecords || []).some(record => !record.cancelled);
}

async function withdrawAcceptedTask(pid, tid) {
  if (!await EMIE.actions.showSystemConfirm('确认退单？接单后1小时内退单免扣分，超过1小时将按累计退单次数比例扣分。')) return;
  try {
    await apiPost(`/projects/${pid}/tasks/${tid}/withdraw`, {});
    closeM('publishedSubTaskDetailModal');
    closeM('projectSubTaskDetailModal');
    await refreshAfterMutation(pid);
  }
  catch (e) { window.EMIE.actions.showSystemAlert('退单失败：' + e.message); }
}

async function cancelAcceptedTask(pid, tid) {
  if (!EMIE.actions.hasPermission('subtask.edit')) {
    window.EMIE.actions.showSystemAlert('当前账号没有编辑子任务的权限');
    return;
  }
  if (!await EMIE.actions.showSystemConfirm('确认取消该任务的接单吗？当前负责人将被释放，任务内容会保留并回到待处理。')) return;
  try { await apiPost(`/projects/${pid}/tasks/${tid}/cancel-accept`, {}); await refreshAfterMutation(pid); }
  catch (e) { window.EMIE.actions.showSystemAlert('取消接单失败：' + e.message); }
}

// ==================== 任务工作流 ====================
async function taskAccept(pid, tid, marketTask = null) {
  if (!tryOpenModal('taskAcceptModal')) return;
  try {
    // 接单市场只返回当前可接任务；设计师可能没有项目详情权限，不能为了打开确认框再请求项目详情。
    // 优先使用市场列表中的任务快照，旧入口未传快照时再兼容读取项目详情。
    let task = marketTask;
    if (!task) {
      const detail = await apiGet(`/projects/${pid}`);
      task = detail.tasks.find(t => t.id === tid);
    }
    if (!task) return;

    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.id = 'taskAcceptModal';
    modal.innerHTML = `
      <button class="modal-close-float" data-emie-action="click:task-accept-close">✕</button>
      <div class="modal">
        <div class="modal-header"><div class="modal-header-left"><div class="modal-title">✅ 接单：${escHtml(task.name)}</div></div></div>
        <div class="modal-body">
          ${marketTask ? '' : `<p style="margin-bottom:12px;color:var(--gray-500);">负责人：<strong>${escHtml(task.designerName || '未指定')}</strong></p>`}
          <form id="taskAcceptForm">
            <div class="form-group"><label class="form-label"><span class="required">*</span> 计划完成时间</label>${renderDatePicker('plannedDate', {required:true, value: task.plannedDate || ''})}</div>
          </form>
        </div>
        <div class="modal-footer"><button class="btn btn-outline" data-emie-action="click:task-accept-close">取消</button><button class="btn btn-primary" data-emie-action="click:task-submit-accept" data-project-id="${pid}" data-task-id="${tid}">确认接单</button></div>
      </div>`;
    document.body.appendChild(modal);
    doneOpenModal('taskAcceptModal');
  } catch (e) {
    doneOpenModal('taskAcceptModal');
    window.EMIE.actions.showSystemAlert('加载失败: ' + e.message);
  }
}

async function submitTaskAccept(pid, tid) {
  const fd = new FormData(document.getElementById('taskAcceptForm'));
  const plannedDate = fd.get('plannedDate');
  if (!plannedDate) { window.EMIE.actions.showSystemAlert('请选择计划完成时间'); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(plannedDate) || isNaN(new Date(plannedDate).getTime())) {
    window.EMIE.actions.showSystemAlert('日期格式不正确（yyyy-mm-dd）');
    return;
  }
  const today = new Date(); today.setHours(0, 0, 0, 0);
  if (new Date(plannedDate) < today) {
    window.EMIE.actions.showSystemAlert('计划完成时间不能早于今天');
    return;
  }

  try {
    await apiPost(`/projects/${pid}/tasks/${tid}/accept`, {
      plannedDate,
      currentUser: getCurrentUserName(),
      currentRole: EMIE.state.currentRole,
      designerUserId: getCurrentUserId(),
    });
    // 立即同步工作台缓存，避免列表仍显示旧的“待接单”状态。
    const cached = EMIE.dashboardState?.designerTaskCache;
    if (Array.isArray(cached)) {
      const current = cached.find(item => Number(item.id) === Number(tid));
      if (current) {
        current.status = 'accepted';
        current.designerId = getCurrentUserId();
        current.designerName = getCurrentUserName();
        current.plannedDate = plannedDate;
      }
      if (typeof EMIE.actions.applyFilterDesignerTasks === 'function') EMIE.actions.applyFilterDesignerTasks();
    }
    closeM('taskAcceptModal');
    closeM('publishedSubTaskDetailModal');
    await refreshAfterMutation(pid);
  } catch (e) {
    await refreshAfterMutation(pid);
    window.EMIE.actions.showSystemAlert('操作失败: ' + e.message);
  }
}

async function taskDeliver(pid, tid) {
  if (!tryOpenModal('taskDeliverModal')) return;
  try {
    const detail = await apiGet(`/projects/${pid}`);
    const task = detail.tasks.find(t => t.id === tid);
    if (!task) return;
    EMIE.projectState.deliverImages = [];
    EMIE.projectState.deliverLibraryImages = [];
    EMIE.projectState.deliverAttachments = [];

    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.id = 'taskDeliverModal';
    modal.innerHTML = `
    <button class="modal-close-float" data-emie-action="click:task-deliver-close">✕</button>
      <div class="modal modal-lg">
        <div class="modal-header"><div class="modal-header-left"><div class="modal-title">📤 交付：${escHtml(task.name)}</div></div></div>
        <div class="modal-body">
          <form id="taskDeliverForm">
            <input type="hidden" name="actualDate">
            <div class="form-group"><label class="form-label"><span class="required">*</span> 交付成果描述</label><textarea class="form-textarea" name="deliverables" required placeholder="描述交付的设计成果..." style="min-height:100px;"></textarea></div>
          </form>
          <p class="form-hint">提交后通知产品企划，企划确认前可更正成果，确认后发放基础分。</p>
          <div style="margin-top:20px;padding-top:16px;border-top:1px solid var(--gray-200);">
            <div class="form-label" style="margin-bottom:8px;">🖼️ ${escHtml(taskDeliveryLabel(task))}（本地上传）</div>
            <div class="upload-area" data-emie-action="click:task-open-file-input" data-input-id="deliverImageInput">
              <div>📁 拖拽图片到此处，或点击选择图片</div>
              <input type="file" id="deliverImageInput" multiple accept="${REFERENCE_FILE_ACCEPT}" style="display:none" data-emie-action="change:task-deliver-images">
            </div>
            <div class="file-list" id="deliverImageList"></div>
          </div>
          <div class="delivery-library-section"><div class="task-delivery-image-heading"><div><strong>🔗 关联图档库</strong><small>从团队图档库选择已有图片</small></div><button type="button" class="btn btn-outline btn-sm" data-emie-action="click:task-open-library-picker">选择图档</button></div><div id="deliveryLibraryImageList" class="delivery-library-selected-list"><span>暂未关联图档库图片</span></div></div>
          <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--gray-200);">
            <div class="form-label" style="margin-bottom:8px;">📎 交付附件</div>
            <div class="upload-area" data-emie-action="click:task-open-file-input" data-input-id="deliverAttachmentInput">
              <div>📁 拖拽文件到此处，或点击选择文件</div>
            <input type="file" id="deliverAttachmentInput" multiple accept="${ATTACHMENT_FILE_ACCEPT}" style="display:none" data-emie-action="change:task-deliver-attachments">
            </div>
            <div class="file-list" id="deliverAttachmentList"></div>
          </div>
        </div>
        <div class="modal-footer"><button class="btn btn-outline" data-emie-action="click:task-deliver-close">取消</button><button class="btn btn-primary" data-emie-action="click:task-submit-deliver" data-project-id="${pid}" data-task-id="${tid}">提交成果</button></div>
      </div>`;
    document.body.appendChild(modal);
  } catch (e) {
    window.EMIE.actions.showSystemAlert('加载失败: ' + e.message);
  }
}

async function openDeliveryLibraryPicker() {
  if (document.getElementById('deliveryLibraryPicker')) return;
  try {
    const items = await apiGet('/image-library');
    const images = items.flatMap(item => (item.images || []).filter(file => !String(file.name || '').toLowerCase().endsWith('.ai')).map(file => ({ ...file, libraryItemId: item.id, libraryName: item.name, ipName: item.ipName })));
    EMIE.deliveryLibraryPickerImages = images;
    const selectedNames = new Set((EMIE.projectState.deliverLibraryImages || []).map(file => file.storedName));
    const token = localStorage.getItem('design_pm_token');
    const authUrl = url => token ? `${url}${url.includes('?') ? '&' : '?'}authToken=${encodeURIComponent(token)}` : url;
    const overlay = document.createElement('div'); overlay.id = 'deliveryLibraryPicker'; overlay.className = 'modal-overlay modal-detail-drawer';
    overlay.innerHTML = `<div class="modal"><div class="modal-header"><div><div class="modal-title">关联图档库图片</div><div class="form-hint">选择后会作为本次交付成果图片，交付图片总数最多 6 张</div></div><button class="modal-close" data-emie-action="click:task-close-library-picker">✕</button></div><div class="modal-body"><div class="delivery-library-picker-grid">${images.length ? images.map((file, index) => { const thumb = `/api/files/thumbnail/${file.storedName}`; const selected = selectedNames.has(file.storedName); return `<button type="button" class="delivery-library-picker-card ${selected ? 'selected' : ''}" data-emie-action="click:task-toggle-library-image" data-file-index="${index}"><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" data-auth-src="${escHtml(authUrl(thumb))}" alt="${escHtml(file.name || file.libraryName)}"><strong>${escHtml(file.libraryName || file.name)}</strong><small>${escHtml(file.ipName || '')}</small><span>✓</span></button>`; }).join('') : '<div class="empty-state">图档库中暂无可关联的图片</div>'}</div></div><div class="modal-footer"><span id="deliveryLibrarySelectedCount" class="form-hint">已选择 ${selectedNames.size} 张</span><button class="btn btn-outline" data-emie-action="click:task-close-library-picker">取消</button><button class="btn btn-primary" data-emie-action="click:task-confirm-library-picker">确认关联</button></div></div>`;
    overlay.addEventListener('click', event => { if (event.target === overlay) closeDeliveryLibraryPicker(); }); document.body.appendChild(overlay);
  } catch (error) { window.EMIE.actions.showSystemAlert('图档库加载失败：' + error.message); }
}
function closeDeliveryLibraryPicker() { document.getElementById('deliveryLibraryPicker')?.remove(); EMIE.deliveryLibraryPickerImages = []; }
function toggleDeliveryLibraryImage(button) { button.classList.toggle('selected'); const count = document.querySelectorAll('#deliveryLibraryPicker .delivery-library-picker-card.selected').length; document.getElementById('deliveryLibrarySelectedCount').textContent = `已选择 ${count} 张`; }
function confirmDeliveryLibraryPicker() {
  const files = [...document.querySelectorAll('#deliveryLibraryPicker .delivery-library-picker-card.selected')].map(button => EMIE.deliveryLibraryPickerImages[Number(button.dataset.fileIndex)]).filter(Boolean);
  const selected = files.map(file => ({ name: file.name, url: file.url || `/api/files/download/${file.storedName}`, size: file.size, storedName: file.storedName, libraryItemId: file.libraryItemId, libraryName: file.libraryName }));
  if ((EMIE.projectState.deliverImages || []).length + selected.length > 6) return window.EMIE.actions.showSystemAlert('本地图片和关联图档合计最多 6 张，请减少选择');
  EMIE.projectState.deliverLibraryImages = selected; renderDeliveryLibrarySelection(); closeDeliveryLibraryPicker();
}

function removeDeliveryLibraryImage(index) { EMIE.projectState.deliverLibraryImages.splice(index, 1); renderDeliveryLibrarySelection(); }
function renderDeliveryLibrarySelection() {
  const container = document.getElementById('deliveryLibraryImageList'); if (!container) return;
  const token = localStorage.getItem('design_pm_token'), authUrl = url => token ? `${url}${url.includes('?') ? '&' : '?'}authToken=${encodeURIComponent(token)}` : url;
  const files = EMIE.projectState.deliverLibraryImages || [];
  container.innerHTML = files.length ? files.map((file, index) => `<article><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" data-auth-src="${escHtml(authUrl(`/api/files/thumbnail/${file.storedName}`))}" alt="${escHtml(file.name || '')}"><div><strong>${escHtml(file.libraryName || file.name || '图档库图片')}</strong><small>${escHtml(file.name || '')}</small></div><button type="button" data-emie-action="click:task-remove-library-image" data-index="${index}" aria-label="取消关联">✕</button></article>`).join('') : '<span>暂未关联图档库图片</span>';
}

async function submitTaskDeliver(pid, tid) {
  if (EMIE.projectState.uploadingCount > 0) { window.EMIE.actions.showSystemAlert('文件正在上传中，请等待上传完成'); return; }
  if (EMIE.projectState.deliverImages.length + EMIE.projectState.deliverLibraryImages.length > 6) { window.EMIE.actions.showSystemAlert('本地图片和关联图档合计最多 6 张'); return; }
  const fd = new FormData(document.getElementById('taskDeliverForm'));
  const data = Object.fromEntries(fd.entries());
  data.actualDate = new Date().toISOString().split('T')[0];
  if (!data.deliverables) { window.EMIE.actions.showSystemAlert('请填写交付成果描述'); return; }
  data.currentUser = getCurrentUserName();
  data.currentRole = EMIE.state.currentRole;
  data.currentUserId = EMIE.state.currentUserId;
  data.referenceImagesJson = JSON.stringify([...EMIE.projectState.deliverImages, ...EMIE.projectState.deliverLibraryImages].map(i => ({ name: i.name, url: i.url, size: i.size, storedName: i.storedName, libraryItemId: i.libraryItemId || null })));
  data.attachmentsJson = JSON.stringify(EMIE.projectState.deliverAttachments);

  try {
    await apiPost(`/projects/${pid}/tasks/${tid}/deliver`, data);
    closeM('taskDeliverModal');
    await refreshAfterMutation(pid);
  } catch (e) {
    window.EMIE.actions.showSystemAlert('交付失败: ' + e.message);
  }
}

async function taskRedeliver(pid, tid) {
  if (!tryOpenModal('taskRedeliverModal')) return;
  try {
    const detail = await apiGet(`/projects/${pid}`);
    const task = detail.tasks.find(t => t.id === tid);
    if (!task) return;
    EMIE.projectState.deliverImages = [];
    EMIE.projectState.deliverLibraryImages = [];
    EMIE.projectState.deliverAttachments = [];

    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.id = 'taskRedeliverModal';
    modal.innerHTML = `
    <button class="modal-close-float" data-emie-action="click:task-redeliver-close">✕</button>
      <div class="modal modal-lg">
        <div class="modal-header"><div class="modal-header-left"><div class="modal-title">📤 重新交付：${escHtml(task.name)}</div></div></div>
        <div class="modal-body">
          ${EMIE.actions.renderTaskReviewComment(task, { redelivery: true })}
          ${EMIE.actions.renderTaskRejectionHistory(task)}
          <form id="taskRedeliverForm">
            <input type="hidden" name="actualDate">
            <div class="form-group"><label class="form-label"><span class="required">*</span> 交付成果描述</label><textarea class="form-textarea" name="deliverables" required style="min-height:100px;"></textarea></div>
          </form>
          <div style="margin-top:20px;padding-top:16px;border-top:1px solid var(--gray-200);">
            <div class="form-label" style="margin-bottom:8px;">🖼️ ${escHtml(taskDeliveryLabel(task))}（本地上传）</div>
            <div class="upload-area" data-emie-action="click:task-open-file-input" data-input-id="deliverImageInput">
              <div>📁 拖拽图片到此处，或点击选择图片</div>
              <input type="file" id="deliverImageInput" multiple accept="${REFERENCE_FILE_ACCEPT}" style="display:none" data-emie-action="change:task-deliver-images">
            </div>
            <div class="file-list" id="deliverImageList"></div>
          </div>
          <div class="delivery-library-section"><div class="task-delivery-image-heading"><div><strong>🔗 关联图档库</strong><small>从团队图档库选择已有图片</small></div><button type="button" class="btn btn-outline btn-sm" data-emie-action="click:task-open-library-picker">选择图档</button></div><div id="deliveryLibraryImageList" class="delivery-library-selected-list"><span>暂未关联图档库图片</span></div></div>
          <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--gray-200);">
            <div class="form-label" style="margin-bottom:8px;">📎 交付附件</div>
            <div class="upload-area" data-emie-action="click:task-open-file-input" data-input-id="deliverAttachmentInput">
              <div>📁 拖拽文件到此处，或点击选择文件</div>
              <input type="file" id="deliverAttachmentInput" multiple accept="${ATTACHMENT_FILE_ACCEPT}" style="display:none" data-emie-action="change:task-deliver-attachments">
            </div>
            <div class="file-list" id="deliverAttachmentList"></div>
          </div>
        </div>
        <div class="modal-footer"><button class="btn btn-outline" data-emie-action="click:task-redeliver-close">取消</button><button class="btn btn-primary" data-emie-action="click:task-submit-redeliver" data-project-id="${pid}" data-task-id="${tid}">确认交付</button></div>
      </div>`;
    document.body.appendChild(modal);
    doneOpenModal('taskRedeliverModal');
  } catch (e) {
    doneOpenModal('taskRedeliverModal');
    window.EMIE.actions.showSystemAlert('加载失败: ' + e.message);
  }
}

async function taskConfirmRevision(pid, tid) {
  if (!await EMIE.actions.showSystemConfirm('确认开始修改该子任务吗？')) return;
  try {
    await apiPost(`/projects/${pid}/tasks/${tid}/confirm-revision`, {
      currentUser: getCurrentUserName(), currentRole: EMIE.state.currentRole, currentUserId: getCurrentUserId()
    });
    await refreshAfterMutation(pid);
  } catch (e) { window.EMIE.actions.showSystemAlert('确认修改失败: ' + e.message); }
}

async function taskCancelReject(pid, tid, cycleId) {
  if (!await EMIE.actions.showSystemConfirm('确认取消这次驳回吗？子任务将恢复到驳回前的状态、截止时间和审核进度。')) return;
  try {
    await apiPost(`/projects/${pid}/tasks/${tid}/rejections/${cycleId}/cancel`, {
      currentUser: getCurrentUserName(), currentRole: EMIE.state.currentRole, currentUserId: getCurrentUserId()
    });
    await refreshAfterMutation(pid);
  } catch (e) { window.EMIE.actions.showSystemAlert('取消驳回失败: ' + e.message); }
}

async function submitTaskRedeliver(pid, tid) {
  if (EMIE.projectState.uploadingCount > 0) { window.EMIE.actions.showSystemAlert('文件正在上传中，请等待上传完成'); return; }
  if (EMIE.projectState.deliverImages.length + EMIE.projectState.deliverLibraryImages.length > 6) { window.EMIE.actions.showSystemAlert('本地图片和关联图档合计最多 6 张'); return; }
  const fd = new FormData(document.getElementById('taskRedeliverForm'));
  const data = Object.fromEntries(fd.entries());
  data.actualDate = new Date().toISOString().split('T')[0];
  if (!data.deliverables) { window.EMIE.actions.showSystemAlert('请填写交付成果描述'); return; }
  data.currentUser = getCurrentUserName();
  data.currentRole = EMIE.state.currentRole;
  data.currentUserId = EMIE.state.currentUserId;
  data.referenceImagesJson = JSON.stringify([...EMIE.projectState.deliverImages, ...EMIE.projectState.deliverLibraryImages].map(i => ({ name: i.name, url: i.url, size: i.size, storedName: i.storedName, libraryItemId: i.libraryItemId || null })));
  data.attachmentsJson = JSON.stringify(EMIE.projectState.deliverAttachments);

  try {
    await apiPost(`/projects/${pid}/tasks/${tid}/redeliver`, data);
    closeM('taskRedeliverModal');
    await refreshAfterMutation(pid);
  } catch (e) {
    window.EMIE.actions.showSystemAlert('交付失败: ' + e.message);
  }
}

async function taskCorrectDelivery(pid, tid, detailDrawer) {
  if (!tryOpenModal('taskCorrectDeliveryModal')) return;
  try {
    const detail = await apiGet(`/projects/${pid}`);
    const task = detail.tasks.find(t => t.id === tid);
    if (!task || !['delivered', 'submitted_for_review'].includes(task.status)
        || String(task.designerId || '') !== String(getCurrentUserId())) {
      doneOpenModal('taskCorrectDeliveryModal');
      window.EMIE.actions.showSystemAlert('当前成果已确认或任务状态已变化，请刷新后查看。');
      return;
    }
    try { const allImages = JSON.parse(task.referenceImagesJson || '[]'); EMIE.projectState.deliverLibraryImages = allImages.filter(file => file.libraryItemId); EMIE.projectState.deliverImages = allImages.filter(file => !file.libraryItemId); } catch (_) { EMIE.projectState.deliverImages = []; EMIE.projectState.deliverLibraryImages = []; }
    try { EMIE.projectState.deliverAttachments = JSON.parse(task.attachmentsJson || '[]'); } catch (_) { EMIE.projectState.deliverAttachments = []; }
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.id = 'taskCorrectDeliveryModal';
    if (detailDrawer?.isConnected) modal.dataset.detailDrawer = detailDrawer.id;
    modal.innerHTML = `
      <button class="modal-close-float" data-emie-action="click:task-correct-close">✕</button>
      <div class="modal modal-lg">
        <div class="modal-header"><div class="modal-header-left">
          <div class="modal-title">📝 更正当前交付：${escHtml(task.name)}</div>
          <div style="font-size:12px;color:var(--gray-500);margin-top:4px;">本轮企划确认前可多次更正，每次更正都会保留历史版本。</div>
        </div></div>
        <div class="modal-body">
          <form id="taskCorrectDeliveryForm">
            <div class="form-group"><label class="form-label"><span class="required">*</span> 本次修正说明</label><textarea class="form-textarea" name="changeSummary" required maxlength="500" placeholder="例如：补充渲染源文件，移除误传的旧版包装图"></textarea></div>
            <div class="form-group"><label class="form-label"><span class="required">*</span> 交付成果描述</label><textarea class="form-textarea" name="deliverables" required style="min-height:100px;">${escHtml(task.deliverables || '')}</textarea></div>
          </form>
          <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--gray-200);">
            <div class="form-label">🖼️ ${escHtml(taskDeliveryLabel(task))}（可删除错误文件或补充文件）</div>
            <div class="upload-area" data-emie-action="click:task-open-file-input" data-input-id="correctDeliverImageInput"><div>📁 点击补充图片或模型文件</div><input type="file" id="correctDeliverImageInput" multiple accept="${REFERENCE_FILE_ACCEPT}" style="display:none" data-emie-action="change:task-deliver-images"></div>
            <div class="file-list" id="deliverImageList"></div>
          </div>
          <div class="delivery-library-section"><div class="task-delivery-image-heading"><div><strong>🔗 关联图档库</strong><small>独立管理本次交付关联的图库图片</small></div><button type="button" class="btn btn-outline btn-sm" data-emie-action="click:task-open-library-picker">选择图档</button></div><div id="deliveryLibraryImageList" class="delivery-library-selected-list"></div></div>
          <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--gray-200);">
            <div class="form-label">📎 当前交付附件（可删除错误文件或补充文件）</div>
            <div class="upload-area" data-emie-action="click:task-open-file-input" data-input-id="correctDeliverAttachmentInput"><div>📁 点击补充附件</div><input type="file" id="correctDeliverAttachmentInput" multiple accept="${ATTACHMENT_FILE_ACCEPT}" style="display:none" data-emie-action="change:task-deliver-attachments"></div>
            <div class="file-list" id="deliverAttachmentList"></div>
          </div>
        </div>
        <div class="modal-footer"><button class="btn btn-outline" data-emie-action="click:task-correct-close">取消</button><button class="btn btn-warning" data-emie-action="click:task-submit-correct" data-project-id="${pid}" data-task-id="${tid}">保存更正</button></div>
      </div>`;
    document.body.appendChild(modal);
    renderFileList(EMIE.projectState.deliverImages, taskDeliveryLabel(task));
    renderDeliveryLibrarySelection();
    renderFileList(EMIE.projectState.deliverAttachments, '交付附件');
    doneOpenModal('taskCorrectDeliveryModal');
  } catch (e) {
    doneOpenModal('taskCorrectDeliveryModal');
    window.EMIE.actions.showSystemAlert('加载失败: ' + e.message);
  }
}

async function submitTaskCorrectDelivery(pid, tid) {
  if (EMIE.projectState.uploadingCount > 0) { window.EMIE.actions.showSystemAlert('文件正在上传中，请等待上传完成'); return; }
  if (EMIE.projectState.deliverImages.length + EMIE.projectState.deliverLibraryImages.length > 6) { window.EMIE.actions.showSystemAlert('本地图片和关联图档合计最多 6 张'); return; }
  const form = document.getElementById('taskCorrectDeliveryForm');
  if (!form?.reportValidity()) return;
  const data = Object.fromEntries(new FormData(form).entries());
  data.actualDate = new Date().toISOString().split('T')[0];
  data.currentUser = getCurrentUserName();
  data.currentRole = EMIE.state.currentRole;
  data.currentUserId = getCurrentUserId();
  data.referenceImagesJson = JSON.stringify([...EMIE.projectState.deliverImages, ...EMIE.projectState.deliverLibraryImages]);
  data.attachmentsJson = JSON.stringify(EMIE.projectState.deliverAttachments);
  try {
    await apiPost(`/projects/${pid}/tasks/${tid}/correct-delivery`, data);
    const detailDrawerId = form.closest('#taskCorrectDeliveryModal')?.dataset.detailDrawer;
    if (detailDrawerId) closeM(detailDrawerId);
    closeM('taskCorrectDeliveryModal');
    await refreshAfterMutation(pid);
  } catch (e) {
    window.EMIE.actions.showSystemAlert('修正交付失败: ' + e.message);
  }
}

// ==================== 验收 ====================
function taskApprove(pid, tid, projectType) {
  if (!tryOpenModal('taskApproveModal')) return;
  apiGet(`/projects/${pid}`).then(detail => {
    const task = detail.tasks.find(t => t.id === tid);
    if (!task) {
      doneOpenModal('taskApproveModal');
      return;
    }
    const latestVersion = Array.isArray(task.deliveryVersions) ? task.deliveryVersions[0] : null;
    const currentDelivery = latestVersion || task;

    const title = '✅ 企划确认';
    const legacyManualScoring = task.assigneeRole === 'designer'
      && (!task.createdAt || String(task.createdAt).slice(0, 10) < '2026-10-01');

    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.id = 'taskApproveModal';
    modal.dataset.deliveryVersionId = latestVersion?.id == null ? '' : String(latestVersion.id);
    modal.innerHTML = `
      <div class="modal">
        <div class="modal-header"><div class="modal-header-left"><div class="modal-title">${title}：${escHtml(task.name)}</div></div></div>
        <div class="modal-body">
          <p>${legacyManualScoring ? '这是 2026 年 10 月 1 日前创建的旧任务，请按本次最终交付情况手动给分；驳回时登记的积分不会另行自动发放。' : '确认后完成该子任务，并按本轮规则结算积分；无积分修改轮次不发分。'}</p>
          ${legacyManualScoring ? '<div class="form-group"><label class="form-label"><span class="required">*</span> 本次验收积分</label><input type="number" class="form-input" id="approveManualPoints" min="0" max="100000" step="0.01" required placeholder="请输入 0 到 100000，可保留两位小数"></div>' : ''}
          <section class="delivery-confirmation-preview">
            <strong>${latestVersion ? `本次确认第 ${escHtml(String(latestVersion.versionNo))} 版成果` : '本次确认的成果'}</strong>
            <p style="white-space:pre-wrap;">${escHtml(currentDelivery.deliverables || '未填写文字交付内容')}</p>
            ${EMIE.actions.renderSubTaskImages(currentDelivery.referenceImagesJson, taskDeliveryLabel(task, currentDelivery))}
            ${EMIE.actions.renderTaskAttachments(currentDelivery.attachmentsJson)}
          </section>
          <div class="form-group"><label class="form-label">验收意见（可选）</label><textarea class="form-textarea" id="approveComments" placeholder="输入验收意见..."></textarea></div>
        </div>
        <div class="modal-footer"><button class="btn btn-outline" data-emie-action="click:task-approve-close">取消</button><button class="btn btn-success" data-emie-action="click:task-submit-approve" data-project-id="${pid}" data-task-id="${tid}" data-project-type="${escHtml(projectType)}">确认</button></div>
      </div>`;
    document.body.appendChild(modal);
    doneOpenModal('taskApproveModal');
  }).catch(error => {
    doneOpenModal('taskApproveModal');
    window.EMIE.actions.showSystemAlert('加载失败: ' + (error.message || '请稍后重试'));
  });
}

async function submitTaskApprove(pid, tid) {
  const comments = document.getElementById('approveComments')?.value || '';
  const manualPointsInput = document.getElementById('approveManualPoints');
  const manualPoints = manualPointsInput ? Number(manualPointsInput.value) : null;
  if (manualPointsInput && (!manualPointsInput.value || !Number.isFinite(manualPoints) || manualPoints < 0 || manualPoints > 100000)) {
    window.EMIE.actions.showSystemAlert('请输入 0 到 100000 之间的验收积分');
    return;
  }

  const deliveryVersionId = document.getElementById('taskApproveModal')?.dataset.deliveryVersionId;
  const data = {
    expectedDeliveryVersionId: deliveryVersionId ? Number(deliveryVersionId) : null,
    comments: comments,
    currentUser: getCurrentUserName(),
    currentRole: EMIE.state.currentRole,
  };
  if (manualPointsInput) data.manualPoints = manualPoints;

  try {
    await apiPost(`/projects/${pid}/tasks/${tid}/approve`, data);
    closeM('taskApproveModal');
    await refreshAfterMutation(pid);
  } catch (e) {
    window.EMIE.actions.showSystemAlert('操作失败: ' + (e.message || '未知错误'));
  }
}


async function taskReject(pid, tid) {
  if (document.getElementById('taskRejectModal')) return;
  let rules = [];
  try {
    rules = enabledPointRules(await apiGet('/points/rules'));
  } catch (error) {
    console.warn('积分规则加载失败，本次仍可选择不加分驳回', error);
  }
  EMIE.projectState.rejectionImages = [];
  EMIE.projectState.rejectionAttachments = [];
  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.id = 'taskRejectModal';
  modal.innerHTML = `
    <div class="modal">
      <div class="modal-header"><div class="modal-header-left"><div class="modal-title">↩️ 驳回修改</div></div></div>
      <div class="modal-body">
        <div class="form-group"><label class="form-label"><span class="required">*</span> 修改意见</label><textarea class="form-textarea" id="rejectComments" required placeholder="请详细说明修改意见..." style="min-height:100px;"></textarea></div>
        <div class="form-group"><label class="form-label"><span class="required">*</span> 要求完成时间</label><div class="date-picker" style="max-width:280px;"><input type="date" class="form-input" id="rejectDeadline" required min="${new Date().toISOString().slice(0, 10)}" aria-label="选择要求完成时间" autocomplete="off" style="width:100%;min-height:38px;cursor:pointer;"></div><div class="form-hint">设计师重新交付需在此日期前完成</div></div>
        <div class="form-group"><span class="form-label">本次驳回修改是否加分</span><div class="reject-points-choice" role="radiogroup" aria-label="本次驳回修改是否加分"><label><input type="radio" name="rejectWithPoints" value="false" checked data-emie-action="change:task-reject-points-mode">否</label><label><input type="radio" name="rejectWithPoints" value="true" data-emie-action="change:task-reject-points-mode">是</label></div><div class="form-hint">选择“是”后设置本次修改的积分规则；原任务基础分在验收通过后照常计算。</div></div>
        <div data-reject-point-rules hidden>${renderPointRulePicker(rules)}</div>
        <div class="form-group"><label class="form-label">参考图片（企划/销售提供，选填）</label><div class="upload-area" data-emie-action="click:task-open-file-input" data-input-id="rejectImageInput"><div>📁 拖拽图片到此处，或点击选择图片</div><input type="file" id="rejectImageInput" multiple accept="${REFERENCE_FILE_ACCEPT}" style="display:none" data-emie-action="change:task-reject-images"></div><div class="file-list" id="rejectImageList"></div></div>
        <div class="form-group"><label class="form-label">附件（选填）</label><div class="upload-area" data-emie-action="click:task-open-file-input" data-input-id="rejectAttachmentInput"><div>📁 拖拽文件到此处，或点击选择文件</div><input type="file" id="rejectAttachmentInput" multiple accept="${ATTACHMENT_FILE_ACCEPT}" style="display:none" data-emie-action="change:task-reject-attachments"></div><div class="file-list" id="rejectAttachmentList"></div></div>
      </div>
      <div class="modal-footer"><button class="btn btn-outline" data-emie-action="click:task-reject-close">取消</button><button class="btn btn-danger" data-emie-action="click:task-submit-reject" data-project-id="${pid}" data-task-id="${tid}">确认驳回</button></div>
    </div>`;
  document.body.appendChild(modal);
}

function handleRejectImages(input) {
  handleFileUpload(input, EMIE.projectState.rejectionImages, 6, '驳回参考图', true);
  setTimeout(() => renderFileList(EMIE.projectState.rejectionImages, '驳回参考图'), 0);
}

function handleRejectAttachments(input) {
  handleFileUpload(input, EMIE.projectState.rejectionAttachments, 5, '驳回附件', false);
  setTimeout(() => renderFileList(EMIE.projectState.rejectionAttachments, '驳回附件'), 0);
}

function updateRejectDeadlineLabel(input) {
  const label = document.querySelector('#rejectDeadlineButton span');
  if (label) label.textContent = input.value || '请选择日期';
}

async function submitTaskReject(pid, tid) {
  const modal = document.getElementById('taskRejectModal');
  const comments = document.getElementById('rejectComments')?.value || '';
  const requiredCompletionDate = document.getElementById('rejectDeadline')?.value || '';
  const withPoints = modal.querySelector('[name="rejectWithPoints"]:checked').value === 'true';
  const pointRuleCode = modal.querySelector('[name="pointRuleCode"]').value;
  if (!comments) { window.EMIE.actions.showSystemAlert('请填写修改意见'); return; }
  if (!requiredCompletionDate) { window.EMIE.actions.showSystemAlert('请选择要求完成时间'); return; }
  if (withPoints && !pointRuleCode) { window.EMIE.actions.showSystemAlert('请选择本次修改的积分规则'); return; }
  try {
    await apiPost(`/projects/${pid}/tasks/${tid}/reject`, {
      comments,
      requiredCompletionDate,
      withPoints,
      pointRuleCode: withPoints ? pointRuleCode : null,
      rejectionReferenceImagesJson: JSON.stringify(EMIE.projectState.rejectionImages),
      rejectionAttachmentsJson: JSON.stringify(EMIE.projectState.rejectionAttachments),
      currentUser: getCurrentUserName(),
      currentRole: EMIE.state.currentRole,
    });
    closeM('taskRejectModal');
    await refreshAfterMutation(pid);
  } catch (e) {
    window.EMIE.actions.showSystemAlert('操作失败: ' + e.message);
  }
}

async function openTaskChangeBonus(pid, tid) {
  if (document.getElementById('taskChangeBonusModal')) return;
  try {
    const project = await apiGet(`/projects/${pid}`);
    const task = project?.tasks?.find(item => Number(item.id) === Number(tid));
    const scoringOptions = task?.supportsChangeTiers
      ? renderTaskChangeTiers(task)
      : renderLegacyTaskChangePoints(await apiGet('/points/rules'));
    if (document.getElementById('taskChangeBonusModal')) return;
    EMIE.projectState.changeBonusImages = [];
    EMIE.projectState.changeBonusAttachments = [];
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.id = 'taskChangeBonusModal';
    modal.dataset.requestId = createChangeRequestId();
    modal.innerHTML = `
      <div class="modal" style="max-width:600px;">
        <div class="modal-header"><div class="modal-title">修改子任务</div><button class="modal-close" type="button" data-emie-action="click:task-change-bonus-close">✕</button></div>
        <div class="modal-body">
          <div class="form-group"><label class="form-label">修改意见</label><textarea class="form-textarea" name="reason" required maxlength="500"></textarea></div>
          <div class="form-group">
            <label class="form-label">修改参考图片（企划/销售提供，可选）</label>
            <div class="upload-area" data-emie-action="click:task-open-file-input" data-input-id="changeBonusImageInput">
              <div>📁 拖拽图片到此处，或点击选择图片</div>
              <input type="file" id="changeBonusImageInput" multiple accept="${REFERENCE_FILE_ACCEPT}" style="display:none" data-emie-action="change:task-change-bonus-images">
            </div>
            <div class="file-list" id="changeBonusImageList"></div>
          </div>
          <div class="form-group">
            <label class="form-label">修改附件（可选）</label>
            <div class="upload-area" data-emie-action="click:task-open-file-input" data-input-id="changeBonusAttachmentInput">
              <div>📁 拖拽文件到此处，或点击选择文件</div>
              <input type="file" id="changeBonusAttachmentInput" multiple accept="${ATTACHMENT_FILE_ACCEPT}" style="display:none" data-emie-action="change:task-change-bonus-attachments">
            </div>
            <div class="file-list" id="changeBonusAttachmentList"></div>
          </div>
          ${scoringOptions}
        </div>
        <div class="modal-footer">
          <button class="btn btn-outline" type="button" data-emie-action="click:task-change-bonus-close">取消</button>
          <button class="btn btn-primary" type="button" data-emie-action="click:task-change-bonus-submit" data-project-id="${Number(pid)}" data-task-id="${Number(tid)}">发起修改</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
  } catch (error) { window.EMIE.actions.showSystemAlert('加载子任务修改信息失败：' + error.message); }
}

function renderTaskChangeTiers(task) {
  const options = [
    { value: 'none', label: '不给积分' },
    { value: 'small', label: '小改', note: task.smallChangeNoteSnapshot },
    { value: 'large', label: '大改', note: task.largeChangeNoteSnapshot },
  ];
  return `<div class="form-group">
    <span class="form-label">本次修改类型</span>
    <div class="reject-points-choice task-change-tiers" role="radiogroup" aria-label="本次修改类型">
      ${options.map(({ value, label, note }) => `<label>
        <input type="radio" name="changeTier" value="${value}" aria-label="${label}" ${note ? `aria-describedby="task-change-note-${value}"` : ''} ${value === 'small' ? 'checked' : ''}>
        <span>${label}${note ? `<small class="task-change-tier-note" id="task-change-note-${value}">${escHtml(note)}</small>` : ''}</span>
      </label>`).join('')}
    </div>
  </div>`;
}

function renderLegacyTaskChangePoints(rules) {
  return `<div class="form-group">
    <span class="form-label">本次修改是否有积分</span>
    <div class="reject-points-choice" role="radiogroup" aria-label="本次修改是否有积分">
      <label><input type="radio" name="withPoints" value="false" checked data-emie-action="change:task-change-bonus-mode">否</label>
      <label><input type="radio" name="withPoints" value="true" data-emie-action="change:task-change-bonus-mode">是</label>
    </div>
  </div>
  <div data-change-point-rules hidden>${renderPointRulePicker(rules)}</div>`;
}

function createChangeRequestId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') globalThis.crypto.getRandomValues(bytes);
  else bytes.forEach((_, index, values) => { values[index] = Math.floor(Math.random() * 256); });
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function updateTaskChangeBonusMode(input) {
  input.closest('.modal').querySelector('[data-change-point-rules]').hidden = input.value !== 'true';
}

async function submitTaskChangeBonus(pid, tid) {
  const modal = document.getElementById('taskChangeBonusModal');
  if (EMIE.projectState.uploadingCount > 0) { window.EMIE.actions.showSystemAlert('文件正在上传中，请等待上传完成'); return; }
  const reason = modal.querySelector('[name="reason"]').value.trim();
  if (!reason) { window.EMIE.actions.showSystemAlert('请填写修改意见'); return; }
  let scoring;
  if (modal.querySelector('[name="changeTier"]')) {
    const changeTier = modal.querySelector('[name="changeTier"]:checked')?.value;
    if (!changeTier) { window.EMIE.actions.showSystemAlert('请选择本次修改类型'); return; }
    scoring = { changeTier };
  } else {
    const withPoints = modal.querySelector('[name="withPoints"]:checked').value === 'true';
    const pointRuleCode = modal.querySelector('[name="pointRuleCode"]').value;
    if (withPoints && !pointRuleCode) { window.EMIE.actions.showSystemAlert('请选择本次修改的积分规则'); return; }
    scoring = { withPoints, pointRuleCode: withPoints ? pointRuleCode : null };
  }
  try {
    await apiPost(`/projects/${pid}/subtasks/${tid}/change-bonus`, {
      ...scoring,
      reason,
      requestId: modal.dataset.requestId,
      changeReferenceImagesJson: JSON.stringify(EMIE.projectState.changeBonusImages),
      changeAttachmentsJson: JSON.stringify(EMIE.projectState.changeBonusAttachments),
    });
    modal.remove();
    await refreshAfterMutation(pid);
  } catch (error) { window.EMIE.actions.showSystemAlert('发起修改失败：' + error.message); }
}

function handleChangeBonusImages(input) {
  handleFileUpload(input, EMIE.projectState.changeBonusImages, 6, '修改参考图', true);
  setTimeout(() => renderFileList(EMIE.projectState.changeBonusImages, '修改参考图'), 0);
}

function handleChangeBonusAttachments(input) {
  handleFileUpload(input, EMIE.projectState.changeBonusAttachments, 5, '修改附件', false);
  setTimeout(() => renderFileList(EMIE.projectState.changeBonusAttachments, '修改附件'), 0);
}

EMIE.registerActions({
  renderPointRulePicker,
  handleSubTaskRefImages,
  handleSubTaskAttachments,
  addSubTask,
  saveSubTaskDraft,
  submitAddSubTask,
  editTask,
  handleEditRefImages,
  handleEditAttachments,
  submitEditTask,
  deleteTask,
  withdrawMarketTask,
  canWithdrawAcceptedTask,
  withdrawAcceptedTask,
  cancelAcceptedTask,
  taskAccept,
  submitTaskAccept,
  taskDeliver,
  submitTaskDeliver,
  taskRedeliver,
  taskConfirmRevision,
  taskCancelReject,
  taskCorrectDelivery,
  submitTaskCorrectDelivery,
  submitTaskRedeliver,
  taskApprove,
  submitTaskApprove,
  taskReject,
  openTaskChangeBonus,
  submitTaskChangeBonus,
  handleRejectImages,
  handleRejectAttachments,
  handleChangeBonusImages,
  handleChangeBonusAttachments,
  submitTaskReject,
  toggleSubTaskMarketMode,
});

EMIE.registerModule('projectTasks', {
  addSubTask,
  saveSubTaskDraft,
  submitAddSubTask,
  editTask,
  submitEditTask,
  deleteTask,
  withdrawMarketTask,
  canWithdrawAcceptedTask,
  withdrawAcceptedTask,
  cancelAcceptedTask,
  handleSubTaskRefImages,
  handleSubTaskAttachments,
  handleEditRefImages,
  handleEditAttachments,
  taskAccept,
  submitTaskAccept,
  taskDeliver,
  submitTaskDeliver,
  taskRedeliver,
  taskConfirmRevision,
  taskCancelReject,
  taskCorrectDelivery,
  submitTaskCorrectDelivery,
  submitTaskRedeliver,
  taskApprove,
  submitTaskApprove,
  taskReject,
  openTaskChangeBonus,
  submitTaskChangeBonus,
  handleRejectImages,
  handleRejectAttachments,
  handleChangeBonusImages,
  handleChangeBonusAttachments,
  submitTaskReject,
  toggleSubTaskMarketMode,
});

const registerEventAction = EMIE.actions.registerEventAction;
if (registerEventAction) {
  registerEventAction('task-add-close', () => closeM('addSubTaskModal'));
  registerEventAction('task-reference-project-files', (_event, element) =>
    referenceSubTaskProjectFiles(Number(element.dataset.projectId), element.dataset.kind));
  registerEventAction('task-clear-field-error', (_event, element) => {
    element.closest('.form-group')?.querySelector('.field-error')?.remove();
    element.style.borderColor = '';
  });
  registerEventAction('task-add-assignee', (_event, element) =>
    switchAssigneeType('add', element.dataset.assigneeRole, element));
  registerEventAction('task-assignment-mode', (_event, element) =>
    toggleSubTaskMarketMode(element.dataset.marketMode === 'true'));
  registerEventAction('task-open-file-input', (_event, element) =>
    document.getElementById(element.dataset.inputId)?.click());
  registerEventAction('task-subtask-ref-images', (_event, element) => handleSubTaskRefImages(element));
  registerEventAction('task-subtask-attachments', (_event, element) => handleSubTaskAttachments(element));
  registerEventAction('task-save-draft', (_event, element) => saveSubTaskDraft(element.dataset.projectId));
  registerEventAction('task-submit-add', (_event, element) =>
    submitGuard(element, () => submitAddSubTask(element.dataset.projectId)));
  registerEventAction('task-edit-close', () => closeM('editTaskModal'));
  registerEventAction('task-edit-assignee', (_event, element) =>
    switchEditAssigneeType(element.dataset.assigneeRole, element));
  registerEventAction('task-edit-ref-images', (_event, element) => handleEditRefImages(element));
  registerEventAction('task-edit-attachments', (_event, element) => handleEditAttachments(element));
  registerEventAction('task-submit-edit', (_event, element) =>
    submitGuard(element, () => submitEditTask(element.dataset.projectId, element.dataset.taskId)));
  registerEventAction('task-accept-close', () => closeM('taskAcceptModal'));
  registerEventAction('task-submit-accept', (_event, element) =>
    submitGuard(element, () => submitTaskAccept(element.dataset.projectId, element.dataset.taskId)));
  registerEventAction('task-deliver-close', () => closeM('taskDeliverModal'));
  registerEventAction('task-open-library-picker', () => openDeliveryLibraryPicker());
  registerEventAction('task-close-library-picker', () => closeDeliveryLibraryPicker());
  registerEventAction('task-toggle-library-image', (_event, element) => toggleDeliveryLibraryImage(element));
  registerEventAction('task-confirm-library-picker', () => confirmDeliveryLibraryPicker());
  registerEventAction('task-remove-library-image', (_event, element) => removeDeliveryLibraryImage(Number(element.dataset.index)));
  registerEventAction('task-deliver-images', (_event, element) => handleDeliverImages(element));
  registerEventAction('task-deliver-attachments', (_event, element) => handleDeliverAttachments(element));
  registerEventAction('task-submit-deliver', (_event, element) =>
    submitGuard(element, () => submitTaskDeliver(element.dataset.projectId, element.dataset.taskId)));
  registerEventAction('task-redeliver-close', () => closeM('taskRedeliverModal'));
  registerEventAction('task-submit-redeliver', (_event, element) =>
    submitGuard(element, () => submitTaskRedeliver(element.dataset.projectId, element.dataset.taskId)));
  registerEventAction('task-correct-close', () => closeM('taskCorrectDeliveryModal'));
  registerEventAction('task-submit-correct', (_event, element) =>
    submitGuard(element, () => submitTaskCorrectDelivery(element.dataset.projectId, element.dataset.taskId)));
  registerEventAction('task-approve-close', () => closeM('taskApproveModal'));
  registerEventAction('task-submit-approve', (_event, element) =>
    submitGuard(element, () => submitTaskApprove(element.dataset.projectId, element.dataset.taskId, element.dataset.projectType)));
  registerEventAction('task-reject-close', () => closeM('taskRejectModal'));
  registerEventAction('task-reject-points-mode', (_event, element) => {
    element.closest('#taskRejectModal').querySelector('[data-reject-point-rules]').hidden = element.value !== 'true';
  });
  registerEventAction('task-point-category-tab', (_event, element) => {
    const picker = element.closest('.point-rule-picker');
    picker.dataset.category = element.dataset.pointCategoryTab;
    picker.dataset.subcategory = '';
    picker.dataset.page = '0';
    updatePointRulePicker(element, true);
  });
  registerEventAction('task-point-subcategory-tab', (_event, element) => {
    const picker = element.closest('.point-rule-picker');
    picker.dataset.subcategory = element.dataset.pointSubcategoryTab;
    picker.dataset.page = '0';
    updatePointRulePicker(element, true);
  });
  registerEventAction('task-point-search', (_event, element) => {
    const picker = element.closest('.point-rule-picker');
    picker.dataset.page = '0';
    updatePointRulePicker(element, true);
  });
  registerEventAction('task-point-page', (_event, element) => {
    const picker = element.closest('.point-rule-picker');
    picker.dataset.page = element.dataset.page;
    updatePointRulePicker(element, true);
  });
  registerEventAction('task-point-select', (_event, element) => {
    const picker = element.closest('.point-rule-picker');
    picker.querySelector('[name="pointRuleCode"]').value = element.dataset.pointRuleCode;
    updatePointRulePicker(element);
  });
  registerEventAction('task-point-clear', (_event, element) => {
    element.closest('.point-rule-picker').querySelector('[name="pointRuleCode"]').value = '';
    updatePointRulePicker(element);
  });
  registerEventAction('task-change-bonus-close', () => closeM('taskChangeBonusModal'));
  registerEventAction('task-change-bonus-mode', (_event, element) => updateTaskChangeBonusMode(element));
  registerEventAction('task-change-bonus-images', (_event, element) => handleChangeBonusImages(element));
  registerEventAction('task-change-bonus-attachments', (_event, element) => handleChangeBonusAttachments(element));
  registerEventAction('task-change-bonus-submit', (_event, element) => submitGuard(element, () => submitTaskChangeBonus(Number(element.dataset.projectId), Number(element.dataset.taskId))));
  registerEventAction('task-reject-images', (_event, element) => handleRejectImages(element));
  registerEventAction('task-reject-attachments', (_event, element) => handleRejectAttachments(element));
  registerEventAction('task-submit-reject', (_event, element) =>
    submitGuard(element, () => submitTaskReject(element.dataset.projectId, element.dataset.taskId)));
}
