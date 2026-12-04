const EMIE = window.EMIE;
const roleLabel = (...args) => EMIE.actions.roleLabel(...args);
const apiGet = (...args) => EMIE.actions.apiGet(...args);
const apiPost = (...args) => EMIE.actions.apiPost(...args);
const renderSidebar = (...args) => EMIE.actions.renderSidebar(...args);
const escHtml = (...args) => EMIE.actions.escHtml(...args);
const escJsString = (...args) => EMIE.actions.escJsString(...args);
const render = (...args) => EMIE.actions.render(...args);

// ==================== 用户视角切换（天花板版） ====================
const ROLE_LABELS = { admin: '管理员', sales: '销售', planner: '产品企划', designer: '设计师', supplychain: '供应链', promotion: '产品推广' };
const ROLE_COLORS = { admin: 'admin', sales: 'sales', planner: 'planner', designer: 'designer', supplychain: 'supplychain' };
let _identityRoleLabels = { ...ROLE_LABELS };
let _identityRoleOrder = ['sales', 'planner', 'designer', 'supplychain', 'promotion', 'admin'];
let _roleSwitcherRenderToken = 0;
let identitySwitchInProgress = false;

function normalizeIdentityRole(role) {
  if (!role) return '';
  const normalized = String(role).trim().toLowerCase();
  if (['promotion', 'product_promotion', 'product-promotion'].includes(normalized)) return 'promotion';
  return normalized;
}

function identityRoleLabel(role) {
  const normalized = normalizeIdentityRole(role);
  return _identityRoleLabels[normalized] || roleLabel(normalized);
}

function identityRoleColor(role) {
  return ROLE_COLORS[normalizeIdentityRole(role)] || (normalizeIdentityRole(role) === 'promotion' ? 'promotion' : 'admin');
}

async function renderRoleSwitcher() {
  const headerRight = document.querySelector('.header-right');
  const renderToken = ++_roleSwitcherRenderToken;
  const authUser = EMIE.state.authUser;
  // 仅 admin 显示切换
  if (!EMIE.state.originalUser || (EMIE.state.originalUser.role !== 'admin')) {
    document.getElementById('identitySwitcher')?.remove();
    return;
  }
  // 同时刷新角色定义和用户列表，新增角色或用户后无需修改前端硬编码。
  let users = EMIE.state.users;
  let roles = [];
  try {
    [users, roles] = await Promise.all([
      apiGet('/users'),
      apiGet('/users/roles').catch(() => []),
    ]);
  } catch(e) {}
  // 丢弃旧的异步渲染，避免多个请求各自插入一个切换器。
  if (renderToken !== _roleSwitcherRenderToken || EMIE.state.authUser !== authUser) return;
  EMIE.state.users = users;
  if (!EMIE.state.users || Object.keys(EMIE.state.users).length === 0) {
    document.getElementById('identitySwitcher')?.remove();
    return;
  }

  document.getElementById('identitySwitcher')?.remove();

  _identityRoleLabels = { ...ROLE_LABELS };
  roles.forEach(role => {
    const key = normalizeIdentityRole(role.name);
    if (key) _identityRoleLabels[key] = roleDisplayName(key, role.displayName || role.name);
  });

  // 构建所有用户列表；后端为历史兼容可能同时返回 promotion/Promotion，按 userId 去重。
  const allUsers = [];
  const seenUserIds = new Set();
  for (const [groupRole, users] of Object.entries(EMIE.state.users)) {
    for (const u of users || []) {
      if (u.status && String(u.status).toLowerCase() !== 'active') continue;
      if (!u.userId || seenUserIds.has(u.userId)) continue;
      seenUserIds.add(u.userId);
      allUsers.push({
        userId: u.userId,
        feishuUserId: u.feishuUserId,
        name: u.name,
        role: normalizeIdentityRole(u.role || groupRole),
      });
    }
  }
  const preferredOrder = ['sales', 'planner', 'designer', 'supplychain', 'promotion', 'admin'];
  const configuredRoles = roles.map(role => normalizeIdentityRole(role.name)).filter(Boolean);
  const discoveredRoles = allUsers.map(user => user.role).filter(Boolean);
  _identityRoleOrder = [...new Set([...preferredOrder, ...configuredRoles, ...discoveredRoles])];

  const isSwitched = EMIE.state.currentUserId !== EMIE.state.originalUser.userId;
  const initial = EMIE.state.authUser.name.charAt(0);
  const roleKey = identityRoleColor(EMIE.state.authUser.role);

  const container = document.createElement('div');
  container.id = 'identitySwitcher';
  container.className = 'identity-switcher';
  container.innerHTML = `
    <button class="identity-trigger" data-emie-action="click:identity-toggle" aria-label="切换用户视角" title="切换用户视角">
      <span class="identity-avatar role-${roleKey}">${initial}</span>
      <span class="identity-info">
        <span class="identity-name">${escHtml(EMIE.state.authUser.name)}</span>
        <span class="identity-role-tag">${escHtml(identityRoleLabel(EMIE.state.authUser.role))}</span>
      </span>
      <svg class="identity-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
    </button>
    <div class="identity-panel" id="identityPanel">
      <div class="identity-search">
        <svg class="identity-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
        <input type="text" id="identitySearchInput" placeholder="搜索用户..." data-emie-action="input:identity-filter" autocomplete="off">
      </div>
      <div class="identity-current">
        <span>当前身份</span>
        <span class="identity-current-line"></span>
      </div>
      <div class="identity-list" id="identityUserList">
        ${renderUserList(allUsers)}
      </div>
      ${isSwitched ? `
      <div style="padding:4px 10px 10px;">
        <button class="identity-back-btn" data-emie-action="click:identity-back" data-userid="${escHtml(EMIE.state.originalUser.userId)}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>
          返回我的视角
        </button>
      </div>` : ''}
    </div>
  `;

  const userDisplay = document.getElementById('userDisplay');
  if (userDisplay && userDisplay.nextSibling) {
    headerRight.insertBefore(container, userDisplay.nextSibling);
  } else {
    headerRight.appendChild(container);
  }
}

function roleDisplayName(role, configuredName) {
  const standard = { admin: '管理员', sales: '销售', planner: '产品企划', designer: '设计师', supplychain: '供应链', promotion: '产品推广' };
  return standard[role] || configuredName;
}

function renderUserList(users) {
  const groups = {};
  for (const u of users) {
    if (!groups[u.role]) groups[u.role] = [];
    groups[u.role].push(u);
  }
  const roleOrder = [...new Set([..._identityRoleOrder, ...Object.keys(groups)])];
  let html = '';
  for (const role of roleOrder) {
    const group = groups[role];
    if (!group || group.length === 0) continue;
    const label = identityRoleLabel(role);
    const dotClass = 'g-' + identityRoleColor(role);
    html += `<div class="identity-group" data-role="${role}">
      <div class="identity-group-label">
        <span class="identity-group-dot ${dotClass}"></span>${escHtml(label)}
      </div>`;
    for (const u of group) {
      const isActive = u.userId === EMIE.state.currentUserId;
      const avatarInitial = u.name.charAt(0);
      const uClass = 'u-' + identityRoleColor(u.role);
      const rClass = 'r-' + identityRoleColor(u.role);
      html += `<div class="identity-user${isActive ? ' active' : ''}" data-userid="${escHtml(u.userId)}" data-emie-action="click:identity-user">
        <span class="identity-user-avatar ${uClass}">${avatarInitial}</span>
        <span class="identity-user-info">
          <div class="identity-user-name">${escHtml(u.name)}</div>
          <div class="identity-user-id">飞书ID：${u.feishuUserId ? escHtml(u.feishuUserId) : '待登录补齐'}</div>
        </span>
        <span class="identity-user-role ${rClass}">${escHtml(label)}</span>
        <svg class="identity-user-check${isActive ? ' show' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
      </div>`;
    }
    html += '</div>';
  }
  return html || '<div class="identity-empty">暂无用户</div>';
}

async function switchToUser(targetUserId) {
  // 初始化期间 currentUserId 可能尚未写入，以 authUser 作为第二重保护。
  if (identitySwitchInProgress || !targetUserId || targetUserId === EMIE.state.currentUserId
    || targetUserId === EMIE.state.authUser?.userId) return;
  identitySwitchInProgress = true;
  const previousIdentity = EMIE.state.authUser;
  closeIdentityPanel();
  try {
    const viewBeforeSwitch = EMIE.state.currentView || 'dashboard';
    EMIE.actions.invalidateApiSession();
    const result = await apiPost('/auth/impersonate', { userId: targetUserId });
    if (EMIE.state.authUser !== previousIdentity) return;
    document.dispatchEvent(new Event('emie:identity-changing'));
    const authUser = { userId: result.userId, name: result.name, role: result.role, title: result.title };
    EMIE.state.authUser = authUser;
    EMIE.state.currentRole = normalizeIdentityRole(result.role);
    EMIE.state.currentUserId = result.userId;
    EMIE.state.permissions = [];
    EMIE.state.permissionScopes = {};
    EMIE.state.users = {};
    EMIE.state.cache = { orders: [] };
    document.querySelectorAll('.modal-overlay').forEach(element => element.remove());
    EMIE.actions.resetPageRender();
    localStorage.setItem('design_pm_lastRole', EMIE.state.currentRole);
    const capabilities = await apiGet('/auth/permissions').catch(() => null);
    if (EMIE.state.authUser !== authUser) return;
    EMIE.state.permissions = Array.isArray(capabilities?.permissions) ? capabilities.permissions : null;
    EMIE.state.permissionScopes = capabilities?.scopes && typeof capabilities.scopes === 'object'
      ? capabilities.scopes : {};
    EMIE.state.permissionVersion = capabilities?.permissionVersion ?? null;
    EMIE.state.permissionMode = capabilities?.mode || 'unavailable';
    document.getElementById('userDisplay').textContent = `${authUser.name}（${identityRoleLabel(authUser.role)}）`;
    await renderRoleSwitcher();
    if (EMIE.state.authUser !== authUser) return;
    // 角色切换后保留当前业务页面，避免先渲染旧角色再被重置到工作台。
    EMIE.state.currentView = viewBeforeSwitch;
    localStorage.setItem('design_pm_lastView', EMIE.state.currentView);
    renderSidebar();
    await render();
  } catch (e) {
    if (e?.name !== 'AbortError') window.EMIE.actions.showSystemAlert(e.message || '切换失败');
  } finally {
    identitySwitchInProgress = false;
  }
}

async function toggleIdentityPanel(event) {
  event.stopPropagation();
  let panel = document.getElementById('identityPanel');
  if (!panel) return;
  const isOpen = panel.classList.contains('open');
  if (isOpen) {
    closeIdentityPanel();
  } else {
    // 管理员可能在其他页面/窗口新增用户或修改角色，打开面板时重新拉取。
    if (EMIE.state.originalUser?.role === 'admin') {
      try {
        await renderRoleSwitcher();
        panel = document.getElementById('identityPanel');
      } catch (e) {
        console.warn('刷新用户切换列表失败', e);
      }
    }
    if (!panel) return;
    const chevron = document.querySelector('.identity-chevron');
    panel.classList.add('open');
    if (chevron) chevron.classList.add('open');
    // 清除搜索
    const input = document.getElementById('identitySearchInput');
    if (input) { input.value = ''; filterUsers(''); }
    // 点击外部关闭
    setTimeout(() => document.addEventListener('click', closeIdentityPanel, { once: true }), 0);
  }
}

function closeIdentityPanel() {
  const panel = document.getElementById('identityPanel');
  const chevron = document.querySelector('.identity-chevron');
  if (panel) panel.classList.remove('open');
  if (chevron) chevron.classList.remove('open');
}

function filterUsers(query) {
  clearTimeout(filterUsers._timer);
  filterUsers._timer = setTimeout(() => applyFilterUsers(query), 80);
}

function applyFilterUsers(query) {
  const q = query.toLowerCase().trim();
  const items = document.querySelectorAll('.identity-user');
  const groups = document.querySelectorAll('.identity-group');
  let hasVisible = false;
  items.forEach(item => {
    const name = item.querySelector('.identity-user-name')?.textContent.toLowerCase() || '';
    const id = item.querySelector('.identity-user-id')?.textContent.toLowerCase() || '';
    const match = !q || name.includes(q) || id.includes(q);
    item.classList.toggle('hidden', !match);
    if (match) hasVisible = true;
  });
  groups.forEach(g => {
    const visible = [...g.querySelectorAll('.identity-user')].some(el => !el.classList.contains('hidden'));
    g.classList.toggle('hidden', !visible);
  });
}

function getCurrentUserName() {
  // EMIE.state.currentUserId 使用的是业务 userId（如 admin_liu），而不是数据库数字主键 id。
  // 优先使用当前会话，避免工作台错误显示该角色列表中的第一个用户。
  if (EMIE.state.authUser?.userId === EMIE.state.currentUserId && EMIE.state.authUser.name) {
    return EMIE.state.authUser.name;
  }
  if (EMIE.state.currentUserId && EMIE.state.users[EMIE.state.currentRole]) {
    const u = EMIE.state.users[EMIE.state.currentRole].find(x => x.userId === EMIE.state.currentUserId);
    if (u) return u.name;
  }
  return EMIE.state.authUser?.name || EMIE.state.users[EMIE.state.currentRole]?.[0]?.name || '未知';
}

function getCurrentUserId() {
  if (EMIE.state.currentUserId) return EMIE.state.currentUserId;
  return EMIE.state.users[EMIE.state.currentRole]?.[0]?.userId || '';
}

function getUserName(id) {
  for (const arr of Object.values(EMIE.state.users)) {
    const u = arr.find(x => x.userId === id);
    if (u) return u.name;
  }
  return id || '未知';
}


EMIE.registerActions({
  renderRoleSwitcher,
  renderUserList,
  switchToUser,
  toggleIdentityPanel,
  closeIdentityPanel,
  filterUsers,
  applyFilterUsers,
  getCurrentUserName,
  getCurrentUserId,
  getUserName,
});

const registerEventAction = EMIE.actions.registerEventAction;
if (registerEventAction) {
  registerEventAction('identity-toggle', event => toggleIdentityPanel(event));
  registerEventAction('identity-filter', (_event, element) => filterUsers(element.value));
  registerEventAction('identity-back', (_event, element) => switchToUser(element.dataset.userid));
  registerEventAction('identity-user', (_event, element) => switchToUser(element.dataset.userid));
}

EMIE.registerModule('coreIdentity', {
  renderRoleSwitcher,
  renderUserList,
  switchToUser,
  toggleIdentityPanel,
  closeIdentityPanel,
  filterUsers,
  getCurrentUserName,
  getCurrentUserId,
  getUserName,
});
