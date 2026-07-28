/* ================================================================
   EduMatch · 中介端 Web · Application Logic v4
   7-page SPA + CloudBase + Tesseract.js OCR + AI Parse + Chart.js + Tencent Maps
   ================================================================ */

// ---- CloudBase Init ----
const ENV_ID = 'cloud1-d7g1xa55a6ed3d807';
let app, auth, db, _;

async function initCloudBase() {
  app = cloudbase.init({ env: ENV_ID });
  auth = app.auth({ persistence: 'local' });
  db = app.database();
  _ = db.command;

  const loginState = await auth.getLoginState();
  if (!loginState) { await auth.anonymousAuthProvider().signIn(); }
}

// ---- Global State ----
let currentPage = 'dashboard';
let allOrders = [];
let allStudents = [];
let allIntentions = [];
let currentDetailOrder = null;
let currentEditOrder = null;
let orderViewMode = 'kanban';
let orderFilterStatus = 'all';
let publishMode = 'ai';
let publishFormRendered = false;
let globalSearchTerm = '';
let libFilters = { subjects: {}, grades: {} };
let dashboardWatcher = null;
let ordersWatcher = null;
let messagesWatcher = null;
let _pendingOrders = {}; // 本地已创建但DB可能未同步的订单（桥接最终一致性）

// ---- Navigation ----
function navigateTo(page) {
  /* 关闭离开页面的 watcher */
  if (currentPage === 'dashboard' && page !== 'dashboard') closeDashboardWatcher();
  if (currentPage === 'orders' && page !== 'orders') closeOrdersWatcher();
  if (currentPage === 'messages' && page !== 'messages') closeMessagesWatcher();

  currentPage = page;
  document.querySelectorAll('.nav-item').forEach(function(n) { n.classList.remove('active'); });
  document.querySelectorAll('.page').forEach(function(p) { p.classList.remove('active'); });
  var navEl = document.querySelector('.nav-item[data-page="' + page + '"]');
  if (navEl) navEl.classList.add('active');
  var pageEl = document.getElementById('page-' + page);
  if (pageEl) pageEl.classList.add('active');

  if (page === 'dashboard') { loadDashboard(); startDashboardWatch(); }
  if (page === 'orders') { loadOrders(); startOrdersWatch(); }
  if (page === 'publish') { if (!publishFormRendered) renderPublishForm(); switchPublishMode(publishMode); loadRecentOrders(); }
  if (page === 'match') loadMatchPage();
  if (page === 'library') loadLibrary();
  if (page === 'messages') { loadMessages(); startMessagesWatch(); }
  if (page === 'settings') loadSettings();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ====== 实时监听 ====== */
function startDashboardWatch() {
  closeDashboardWatcher();
  try {
    dashboardWatcher = db.collection('orders')
      .limit(100)
      .watch({
        onChange: function(snapshot) {
          var docs = snapshot.docs || [];
          /* 跳过空快照，避免覆盖已加载的数据 */
          if (docs.length === 0 && allOrders.length > 0) return;
          var mapped = docs.map(function(o) { o.timeText = formatTime(o.createTime); return o; });
          allOrders = _mergePendingOrders(mapped);
          if (currentPage === 'dashboard') renderDashboardStats();
        },
        onError: function(err) {
          console.warn('Dashboard watch error:', err);
          setTimeout(function() { if (currentPage === 'dashboard') startDashboardWatch(); }, 30000);
        }
      });
  } catch (e) { console.warn('Dashboard watch init failed:', e); }
}

function closeDashboardWatcher() {
  if (dashboardWatcher) { try { dashboardWatcher.close(); } catch (e) {} dashboardWatcher = null; }
}

function startOrdersWatch() {
  closeOrdersWatcher();
  try {
    ordersWatcher = db.collection('orders')
      .limit(100)
      .watch({
        onChange: function(snapshot) {
          var docs = snapshot.docs || [];
          console.log('[ordersWatcher] onChange, docs:' + docs.length + ' currentPage:' + currentPage);
          /* 跳过空快照，避免覆盖已加载的数据 */
          if (docs.length === 0 && allOrders.length > 0) return;
          var mapped = docs.map(function(o) { o.timeText = formatTime(o.createTime); return o; });
          mapped.sort(function(a, b) { return new Date(b.createTime) - new Date(a.createTime); });
          allOrders = _mergePendingOrders(mapped);
          if (currentPage === 'orders') renderOrders();
          updateNavBadges();
        },
        onError: function(err) {
          console.warn('Orders watch error:', err);
          setTimeout(function() { if (currentPage === 'orders') startOrdersWatch(); }, 30000);
        }
      });
  } catch (e) { console.warn('Orders watch init failed:', e); }
}

function closeOrdersWatcher() {
  if (ordersWatcher) { try { ordersWatcher.close(); } catch (e) {} ordersWatcher = null; }
}

function startMessagesWatch() {
  closeMessagesWatcher();
  try {
    messagesWatcher = db.collection('intentions')
      .orderBy('created_at', 'desc')
      .limit(100)
      .watch({
        onChange: function(snapshot) {
          var docs = snapshot.docs || [];
          /* 跳过空快照，避免覆盖 loadMessages() 已加载的数据 */
          if (docs.length === 0 && allIntentions.length > 0) return;
          allIntentions = docs.map(function(item) {
            item.timeText = formatTime(item.created_at);
            return item;
          });
          if (currentPage === 'messages') loadMessages();
          updateNavBadges();
        },
        onError: function(err) {
          console.warn('Messages watch error:', err);
          setTimeout(function() { if (currentPage === 'messages') startMessagesWatch(); }, 30000);
        }
      });
  } catch (e) { console.warn('Messages watch init failed:', e); }
}

function closeMessagesWatcher() {
  if (messagesWatcher) { try { messagesWatcher.close(); } catch (e) {} messagesWatcher = null; }
}

// ---- Toast ----
var toastTimer;
function showToast(title, msg, type) {
  var el = document.getElementById('toast');
  clearTimeout(toastTimer);
  document.getElementById('toastTitle').textContent = title || '';
  document.getElementById('toastMsg').textContent = msg || '';
  el.className = 'toast ' + (type || '') + ' show';
  toastTimer = setTimeout(function() { el.className = 'toast'; }, 2800);
}

// ---- Confirm Dialog ----
function showConfirm(title, msg, confirmText, danger) {
  return new Promise(function(resolve) {
    var overlay = document.createElement('div');
    overlay.className = 'modal-overlay visible';
    overlay.style.cssText = 'display:flex;align-items:center;z-index:2000;';
    overlay.innerHTML =
      '<div class="confirm-dialog" onclick="event.stopPropagation()">' +
        '<h3 style="font-size:16px;font-weight:700;margin-bottom:8px;">' + escHtml(title) + '</h3>' +
        '<p style="font-size:13px;color:var(--slate-500);margin-bottom:20px;line-height:1.5;">' + escHtml(msg) + '</p>' +
        '<div style="display:flex;gap:10px;">' +
          '<button class="btn btn-secondary" style="flex:1;" id="cfmCancel">取消</button>' +
          '<button style="flex:1;padding:8px 16px;border-radius:var(--radius-sm);font-size:13px;font-weight:600;border:none;cursor:pointer;color:#fff;background:' + (danger ? 'var(--red)' : 'var(--primary)') + ';" id="cfmOk">' + (confirmText || '确认') + '</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);
    overlay.querySelector('#cfmCancel').onclick = function() { overlay.remove(); resolve(false); };
    overlay.querySelector('#cfmOk').onclick = function() { overlay.remove(); resolve(true); };
    overlay.onclick = function() { overlay.remove(); resolve(false); };
  });
}

// ---- Utilities ----
function escHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function formatTime(date) {
  if (!date) return '';
  var d = new Date(date), now = Date.now(), diff = now - d.getTime();
  var min = Math.floor(diff / 60000), hour = Math.floor(diff / 3600000), day = Math.floor(diff / 86400000);
  if (min < 1) return '刚刚';
  if (min < 60) return min + '分钟前';
  if (hour < 24) return hour + '小时前';
  if (day < 30) return day + '天前';
  return (d.getMonth() + 1) + '/' + d.getDate();
}
function statusLabel(s) {
  var map = { recruiting: '招募中', trial: '招募中', '待匹配': '招募中', in_progress: '进行中', '试课中': '进行中', completed: '已完成', '已出单': '已完成', cancelled: '已取消' };
  return map[s] || map[s] || '招募中';
}
function statusClass(s) {
  var map = { recruiting: 'status-recruiting', trial: 'status-recruiting', '待匹配': 'status-recruiting', in_progress: 'status-in_progress', '试课中': 'status-in_progress', completed: 'status-completed', '已出单': 'status-completed', cancelled: 'status-cancelled' };
  return map[s] || 'status-recruiting';
}

// ---- Global Search ----
function handleGlobalSearch() {
  globalSearchTerm = document.getElementById('globalSearch').value.trim().toLowerCase();
  if (currentPage === 'orders') renderOrders();
  if (currentPage === 'library') loadLibrary();
}

// ================================================================
//  Dashboard (工作台)
// ================================================================

async function loadDashboard() {
  try {
    var res = await db.collection('orders').limit(100).get();
    var dbOrders = (res.data || []).map(function(o) { o.timeText = formatTime(o.createTime); return o; });
    dbOrders.sort(function(a, b) { return new Date(b.createTime) - new Date(a.createTime); });
    allOrders = _mergePendingOrders(dbOrders);
  } catch (e) { console.error('加载订单失败:', e); allOrders = []; }

  try {
    var sRes = await db.collection('users').where({ role: 'student' }).count();
    document.getElementById('statStudents').textContent = sRes.total || 0;
  } catch (e) { document.getElementById('statStudents').textContent = '-'; }

  var active = allOrders.filter(function(o) { return o.status !== 'cancelled' && o.status !== 'completed'; }).length;
  var done = allOrders.filter(function(o) { return o.status === 'completed'; }).length;
  var pending = allOrders.filter(function(o) { return o.status === 'recruiting'; }).length;
  document.getElementById('statActive').textContent = active;
  document.getElementById('statDone').textContent = done;
  document.getElementById('statPending').textContent = pending;

  // Welcome
  var u = await getCurrentUser();
  document.getElementById('dashWelcome').textContent = '欢迎回来' + (u ? '，' + (u.nickname || '中介用户') : '') + '！今日有 ' + pending + ' 个订单待匹配';

  // Recent orders
  var recent = allOrders.slice(0, 5);
  document.getElementById('dashRecentOrders').innerHTML = recent.map(function(o) {
    return '<tr><td>' + (o.orderNumber ? '#' + escHtml(o.orderNumber) : '--') + '</td><td><strong>' + escHtml(o.subject) + '</strong></td><td>' + escHtml(o.grade) + '</td><td style="color:var(--orange);font-weight:600;">¥' + (o.price_min != null ? o.price_min : '?') + '~' + (o.price_max != null ? o.price_max : '?') + '</td><td><span class="status ' + statusClass(o.status) + '"><span class="status-dot"></span>' + statusLabel(o.status) + '</span></td></tr>';
  }).join('') || '<tr><td colspan="5" style="text-align:center;color:var(--slate-400);">暂无订单</td></tr>';

  // Alerts
  var alerts = [];
  if (pending === 0 && active === 0) alerts.push({ cls: 'info', title: '开始使用', desc: '发布第一个订单，开始匹配学生' });
  if (pending > 0) alerts.push({ cls: 'warn', title: pending + ' 个订单待匹配', desc: '前往智能匹配页面推荐学生' });
  if (active > 20) alerts.push({ cls: 'info', title: '订单量较大', desc: '当前活跃订单超过20个，建议及时跟进' });
  document.getElementById('alertList').innerHTML = alerts.map(function(a) {
    return '<div class="alert-item ' + a.cls + '"><div class="alert-title">' + a.title + '</div><div class="alert-desc">' + a.desc + '</div></div>';
  }).join('') || '<div class="alert-item info"><div class="alert-title">一切正常</div><div class="alert-desc">暂无需要处理的事项</div></div>';

  // Charts
  renderCharts();
  updateNavBadges();
}

function renderCharts() {
  // Order trend (last 7 days)
  var days = []; var added = []; var doned = [];
  for (var i = 6; i >= 0; i--) {
    var d = new Date(); d.setDate(d.getDate() - i);
    var ds = d.toLocaleDateString('zh-CN', { weekday: 'short' });
    days.push(ds);
    var dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0);
    var dayEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
    added.push(allOrders.filter(function(o) { var t = new Date(o.createTime); return t >= dayStart && t <= dayEnd; }).length);
    doned.push(allOrders.filter(function(o) { return o.status === 'completed' && new Date(o.updated_at || o.createTime) >= dayStart && new Date(o.updated_at || o.createTime) <= dayEnd; }).length);
  }

  var trendCtx = document.getElementById('trendChart');
  if (trendCtx._chart) trendCtx._chart.destroy();
  trendCtx._chart = new Chart(trendCtx, {
    type: 'line', data: { labels: days, datasets: [
      { label: '新增', data: added, borderColor: '#4f46e5', backgroundColor: 'rgba(79,70,229,0.08)', borderWidth: 2, fill: true, tension: 0.4, pointRadius: 3 },
      { label: '成交', data: doned, borderColor: '#10b981', backgroundColor: 'rgba(16,185,129,0.08)', borderWidth: 2, fill: true, tension: 0.4, pointRadius: 3 }
    ]},
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'top', labels: { usePointStyle: true, padding: 16, font: { size: 11 } } } }, scales: { y: { beginAtZero: true, grid: { color: '#f1f5f9' } }, x: { grid: { display: false } } } }
  });

  // Subject distribution
  var subjects = {}; allOrders.forEach(function(o) { var s = o.subject || '其他'; subjects[s] = (subjects[s] || 0) + 1; });
  var subKeys = Object.keys(subjects).sort(function(a, b) { return subjects[b] - subjects[a]; });
  var colors = ['#4f46e5', '#10b981', '#f59e0b', '#ef4444', '#a855f7', '#3b82f6', '#ec4899', '#64748b'];
  var subCtx = document.getElementById('subjectChart');
  if (subCtx._chart) subCtx._chart.destroy();
  subCtx._chart = new Chart(subCtx, {
    type: 'doughnut', data: { labels: subKeys, datasets: [{ data: subKeys.map(function(k) { return subjects[k]; }), backgroundColor: colors.slice(0, subKeys.length), borderWidth: 0 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, padding: 10, font: { size: 11 } } } }, cutout: '65%' }
  });
}

// ================================================================
//  Orders (订单管理)
// ================================================================

function switchOrderView(mode) {
  orderViewMode = mode;
  document.querySelectorAll('#page-orders .view-toggle button').forEach(function(b) { b.classList.remove('active'); });
  /* 给被点击的按钮加上 active 类 */
  var clickedBtn = document.querySelector('#page-orders .view-toggle button[onclick*="' + mode + '"]');
  if (clickedBtn) clickedBtn.classList.add('active');
  document.getElementById('orderViewKanban').style.display = mode === 'kanban' ? 'block' : 'none';
  document.getElementById('orderViewTable').style.display = mode === 'table' ? 'block' : 'none';
  renderOrders();
}

async function loadOrders() {
  try {
    /* 不用 .orderBy() —— CloudBase 可能因缺少 createTime 索引而静默返回空 */
    var res = await db.collection('orders').limit(100).get();
    var dbOrders = (res.data || []).map(function(o) { o.timeText = formatTime(o.createTime); return o; });
    dbOrders.sort(function(a, b) { return new Date(b.createTime) - new Date(a.createTime); });
    allOrders = _mergePendingOrders(dbOrders);
    console.log('[loadOrders] DB=' + dbOrders.length + ' allOrders=' + allOrders.length);
  } catch (e) { console.error('[loadOrders] 加载订单失败:', e); }
  renderOrders();
  updateNavBadges();
}

function getFilteredOrders() {
  var list = allOrders;
  /* 状态筛选 */
  if (orderFilterStatus !== 'all') {
    var recruitingSet = { recruiting: true, trial: true, '待匹配': true };
    var inProgressSet = { in_progress: true, '试课中': true };
    var completedSet = { completed: true, '已出单': true };
    var matchSet = orderFilterStatus === 'recruiting' ? recruitingSet
      : orderFilterStatus === 'in_progress' ? inProgressSet
      : orderFilterStatus === 'completed' ? completedSet
      : null;
    list = list.filter(function(o) {
      if (matchSet) {
        var s = o.status || '';
        return matchSet[s] || (orderFilterStatus === 'recruiting' && !s);
      }
      return o.status === orderFilterStatus;
    });
  }
  /* 科目筛选 */
  var subjEl = document.getElementById('orderSubjectFilter');
  var subjFilter = subjEl ? subjEl.value : '';
  if (subjFilter && subjFilter !== '无要求') {
    list = list.filter(function(o) { return o.subject === subjFilter; });
  }
  /* 年级筛选 */
  var gradeEl = document.getElementById('orderGradeFilter');
  var gradeFilter = gradeEl ? gradeEl.value : '';
  if (gradeFilter && gradeFilter !== '无要求') {
    list = list.filter(function(o) { return o.grade === gradeFilter; });
  }
  /* 全局搜索 */
  if (globalSearchTerm) list = list.filter(function(o) {
    return (o.subject || '').toLowerCase().includes(globalSearchTerm) ||
           (o.grade || '').toLowerCase().includes(globalSearchTerm) ||
           (o.address_detail || o.address || '').toLowerCase().includes(globalSearchTerm) ||
           (o.orderNumber || '').toLowerCase().includes(globalSearchTerm);
  });
  return list;
}

/**
 * 获取本地删除清单（localStorage，跨刷新持久化）
 */
function _getDeletedSet() {
  try {
    return JSON.parse(localStorage.getItem('paipai_deleted') || '[]');
  } catch (e) { return []; }
}
function _addToDeletedSet(orderId) {
  var list = _getDeletedSet();
  if (list.indexOf(orderId) === -1) {
    list.push(orderId);
    localStorage.setItem('paipai_deleted', JSON.stringify(list));
  }
}

/**
 * 将 DB 结果与本地待同步订单合并，同时过滤已取消/软删除的订单。
 * 过滤来源有三层：
 *   1. DB 中 status='cancelled' 或 deleted=true 的文档
 *   2. localStorage 中记录的已删除 ID（防御 DB 更新失败的情况）
 *   3. 本地待同步的新订单（桥接最终一致性）
 */
function _mergePendingOrders(dbOrders) {
  /* 收集所有需要过滤的 ID */
  var localDeleted = _getDeletedSet();
  var deletedSet = {};
  localDeleted.forEach(function(id) { deletedSet[id] = true; });

  var active = dbOrders.filter(function(o) {
    if (o.status === 'cancelled' || o.deleted) return false; // DB 层
    if (deletedSet[o._id]) return false;                      // localStorage 层
    return true;
  });

  var dbIdSet = {};
  active.forEach(function(o) { if (o._id) dbIdSet[o._id] = true; });
  var localOnly = [];
  for (var id in _pendingOrders) {
    if (_pendingOrders.hasOwnProperty(id) && _pendingOrders[id]) {
      if (dbIdSet[id]) {
        delete _pendingOrders[id]; // DB 已同步，清理
      } else {
        localOnly.push(_pendingOrders[id]);
      }
    }
  }
  return active.concat(localOnly);
}

function renderOrders() {
  try {
  // ★ 诊断 DOM 可见性
  var pageOrders = document.getElementById('page-orders');
  var kanbanEl = document.getElementById('orderViewKanban');
  var tableEl = document.getElementById('orderViewTable');
  console.log('[renderOrders] page-orders存在=' + !!pageOrders + ' active=' + (pageOrders ? pageOrders.classList.contains('active') : 'N/A'));
  console.log('[renderOrders] kanban存在=' + !!kanbanEl + ' style.display=' + (kanbanEl ? kanbanEl.style.display : 'N/A'));
  console.log('[renderOrders] table存在=' + !!tableEl + ' style.display=' + (tableEl ? tableEl.style.display : 'N/A'));

  // 强制确保可见性
  if (kanbanEl) kanbanEl.style.display = 'block';
  if (tableEl && orderViewMode === 'table') tableEl.style.display = ''; // 默认隐藏，仅表模式显示

  // Populate subject & grade filters dynamically
  var subjects = {}; var grades = {};
  allOrders.forEach(function(o) {
    if (o.subject) subjects[o.subject] = true;
    if (o.grade) grades[o.grade] = true;
  });
  var subjEl = document.getElementById('orderSubjectFilter');
  if (subjEl) {
    var curSubj = subjEl.value;
    subjEl.innerHTML = '<option value="">无要求</option>' + Object.keys(subjects).sort().map(function(s) { return '<option' + (s === curSubj ? ' selected' : '') + '>' + escHtml(s) + '</option>'; }).join('');
  }
  var gradeEl = document.getElementById('orderGradeFilter');
  if (gradeEl) {
    var curGrade = gradeEl.value;
    gradeEl.innerHTML = '<option value="">无要求</option>' + Object.keys(grades).sort().map(function(g) { return '<option' + (g === curGrade ? ' selected' : '') + '>' + escHtml(g) + '</option>'; }).join('');
  }

  var filtered = getFilteredOrders();
  console.log('[renderOrders] allOrders=' + allOrders.length + ' filtered=' + filtered.length + ' orderViewMode=' + orderViewMode + ' orderFilterStatus=' + orderFilterStatus);
  if (allOrders.length > 0) {
    console.log('[renderOrders] 第一条订单:', JSON.stringify({ _id: allOrders[0]._id, status: allOrders[0].status, subject: allOrders[0].subject, orderNumber: allOrders[0].orderNumber }));
  }

  // Kanban
  var byStatus = { recruiting: [], in_progress: [], completed: [], other: [] };
  filtered.forEach(function(o) {
    var s = o.status || '';
    if (s === 'recruiting' || s === 'trial' || s === '待匹配') byStatus.recruiting.push(o);
    else if (s === 'in_progress' || s === '试课中') byStatus.in_progress.push(o);
    else if (s === 'completed' || s === '已出单') byStatus.completed.push(o);
    else byStatus.other.push(o);
  });
  // 未识别的状态统一归入招募中
  byStatus.recruiting = byStatus.recruiting.concat(byStatus.other);
  console.log('[renderOrders] kanban byStatus: recruiting=' + byStatus.recruiting.length + ' in_progress=' + byStatus.in_progress.length + ' completed=' + byStatus.completed.length);

  var colMap = { recruiting: 'colRecruiting', in_progress: 'colInProgress', completed: 'colCompleted' };
  var countMap = { recruiting: 'countRecruiting', in_progress: 'countInProgress', completed: 'countCompleted' };
  Object.keys(byStatus).forEach(function(status) {
    var col = document.getElementById(colMap[status]);
    var countEl = document.getElementById(countMap[status]);
    var orders = byStatus[status];
    if (countEl) countEl.textContent = orders.length;
    if (!col) { console.error('[renderOrders] DOM元素不存在: #' + colMap[status]); return; }
    if (orders.length === 0) {
      col.innerHTML = '<div class="column-empty-state">暂无' + statusLabel(status) + '订单</div>';
    } else {
      col.innerHTML = orders.map(function(o) {
        var hasTeacher = o.teacherName && o.teacherName.trim();
        return '<div class="kanban-card" draggable="true" data-order-id="' + (o._id || '') + '" onclick="openDetail(\'' + (o._id || '') + '\')" ondragstart="handleDragStart(event,\'' + (o._id || '') + '\')" ondragend="handleDragEnd(event)">' +
          '<div class="kc-header">' + (o.orderNumber ? '<span class="kc-no">' + escHtml(o.orderNumber) + '</span>' : '') + '<span class="kc-subject">' + escHtml(o.subject) + '</span><span class="kc-grade">' + escHtml(o.grade) + '</span></div>' +
          (o.address_detail ? '<div class="kc-row">📍 ' + escHtml(o.address_detail) + '</div>' : '') +
          '<div class="kc-row"><span class="kc-price">¥' + (o.price_min != null ? o.price_min : '?') + '~' + (o.price_max != null ? o.price_max : '?') + '/h</span></div>' +
          ((o.frequency || o.duration) ? '<div class="kc-row">⏰ ' + (o.frequency || '') + ' · ' + (o.duration || '') + '</div>' : '') +
          (hasTeacher ? '<div class="kc-row">👤 ' + escHtml(o.teacherName.trim()) + '</div>' : '') +
          '<div class="kc-footer"><span class="kc-time">' + (o.timeText || '') + '</span></div>' +
        '</div>';
      }).join('');
      console.log('[renderOrders] 已渲染 ' + orders.length + ' 张卡片到 #' + colMap[status]);
    }
  });

  // Table
  var tableBody = document.getElementById('orderTableBody');
  if (!tableBody) { console.error('[renderOrders] DOM元素不存在: #orderTableBody'); return; }
  tableBody.innerHTML = filtered.length === 0 ? '<tr><td colspan="8" style="text-align:center;padding:32px;color:var(--slate-400);">暂无订单</td></tr>' :
    filtered.map(function(o) {
      var tpMin = o.price_min != null ? o.price_min : '?';
      var tpMax = o.price_max != null ? o.price_max : '?';
      return '<tr><td>' + (o.orderNumber ? '#' + escHtml(o.orderNumber) : '--') + '</td><td><strong>' + escHtml(o.subject) + '</strong></td><td>' + escHtml(o.grade) + '</td><td>' + escHtml(o.address_detail || '') + '</td><td style="color:var(--orange);font-weight:600;">¥' + tpMin + '~' + tpMax + '</td><td>' + (o.timeText || '') + '</td><td><span class="status ' + statusClass(o.status) + '"><span class="status-dot"></span>' + statusLabel(o.status) + '</span></td><td><button class="btn btn-sm btn-ghost" onclick="openDetail(\'' + o._id + '\')"><i class="fas fa-eye"></i></button></td></tr>';
    }).join('') + '<tr><td colspan="8" style="text-align:center;padding:8px;color:var(--slate-400);font-size:11px;">共 ' + filtered.length + ' 条订单</td></tr>';
  console.log('[renderOrders] 已渲染 ' + filtered.length + ' 行到 #orderTableBody');
  } catch (e) { console.error('[renderOrders] 渲染异常:', e); }
}

// ---- Filter chips ----
document.addEventListener('DOMContentLoaded', function() {
  var filterBar = document.getElementById('orderFilters');
  if (filterBar) {
    filterBar.addEventListener('click', function(e) {
      if (e.target.classList.contains('filter-chip')) {
        filterBar.querySelectorAll('.filter-chip').forEach(function(c) { c.classList.remove('active'); });
        e.target.classList.add('active');
        orderFilterStatus = e.target.dataset.filter;
        renderOrders();
      }
    });
  }
  var subjEl = document.getElementById('orderSubjectFilter');
  if (subjEl) { subjEl.addEventListener('change', renderOrders); }
  var gradeEl = document.getElementById('orderGradeFilter');
  if (gradeEl) { gradeEl.addEventListener('change', renderOrders); }
});

// ---- Kanban DnD ----
var draggedOrderId = null;
function handleDragStart(e, orderId) { draggedOrderId = orderId; e.target.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; }
function handleDragEnd(e) { e.target.classList.remove('dragging'); draggedOrderId = null; document.querySelectorAll('.column-body').forEach(function(c) { c.classList.remove('column-drop-hover'); }); }
function handleDragOver(e) { e.preventDefault(); e.currentTarget.classList.add('column-drop-hover'); }
async function handleDrop(e, newStatus) {
  e.preventDefault(); e.currentTarget.classList.remove('column-drop-hover');
  var orderId = e.dataTransfer.getData('text/plain') || draggedOrderId;
  if (!orderId) return;
  var order = allOrders.find(function(o) { return o._id === orderId; });
  if (!order) return;
  var confirmed = await showConfirm('更新状态', '将「' + order.subject + ' · ' + order.grade + '」移至「' + statusLabel(newStatus) + '」？', '确认');
  if (!confirmed) return;
  try {
    await db.collection('orders').doc(orderId).update({ status: newStatus, updated_at: new Date() });
    showToast('状态已更新', '', '');
    loadOrders();
  } catch (err) { console.error('更新失败:', err); showToast('操作失败', '', 'error'); }
}

// ---- Order Detail Modal (Apple-style) ----
function openDetail(orderId) {
  if (!orderId) {
    console.warn('[openDetail] orderId 为空');
    showToast('订单数据异常', '请刷新页面后重试', 'error');
    return;
  }
  var order = allOrders.find(function(o) { return o._id === orderId; });
  if (!order) {
    console.warn('[openDetail] 未在 allOrders 中找到订单:', orderId, '当前共', allOrders.length, '条');
    showToast('订单未找到', '订单可能已被删除，请刷新页面', 'error');
    return;
  }
  currentDetailOrder = order;

  /* 顶部：订单编号 */
  document.getElementById('detailNo').textContent = '订单编号: ' + (order.orderNumber || '--');

  /* 标题 */
  document.getElementById('detailSubject').textContent = (order.subject || '') + ' ' + (order.grade || '') + ' 辅导';

  /* 四格信息 */
  document.getElementById('dSubject').textContent = order.subject || '--';
  document.getElementById('dGrade').textContent = order.grade || '--';
  var pMin = order.price_min != null ? order.price_min : '?';
  var pMax = order.price_max != null ? order.price_max : '?';
  document.getElementById('dPrice').textContent = '¥' + pMin + '~' + pMax + '/h';

  /* 状态徽章 */
  var stLabel = statusLabel(order.status);
  var stCls = statusClass(order.status);
  document.getElementById('dStatusBadge').innerHTML = '<span class="status ' + stCls + '"><span class="status-dot"></span>' + stLabel + '</span>';

  /* 地址 */
  document.getElementById('dAddr').textContent = order.address_detail || order.address || '未填写';

  /* 地图位置（经纬度有值时展示） */
  var lat = order.latitude != null ? order.latitude : null;
  var lng = order.longitude != null ? order.longitude : null;
  var locSection = document.getElementById('dLocationSection');
  var locText = document.getElementById('dLocation');
  if (lat && lng) {
    if (locSection) locSection.style.display = 'block';
    if (locText) locText.textContent = lat.toFixed(6) + ', ' + lng.toFixed(6) + '（已记录坐标）';
  } else {
    if (locSection) locSection.style.display = 'none';
  }

  /* 上课时间 */
  var freq = order.frequency || '';
  var dur = order.duration || '';
  var schedule = [freq, dur].filter(Boolean).join(' · ');
  document.getElementById('dSchedule').textContent = schedule || '未填写';

  /* 备注 */
  document.getElementById('dRemark').textContent = order.remark || order.requirements || '无';

  /* 接单老师 */
  var teacherSection = document.getElementById('dTeacherSection');
  var teacherText = document.getElementById('dTeacher');
  if (order.teacherName && order.teacherName.trim()) {
    if (teacherSection) teacherSection.style.display = 'block';
    if (teacherText) teacherText.textContent = order.teacherName.trim() + (order.teacherId ? ' (ID: ' + order.teacherId.substring(0, 12) + '...)' : '');
  } else {
    if (teacherSection) teacherSection.style.display = 'none';
  }

  /* 发布信息 + 浏览统计 */
  var publisher = order.agencyName && order.agencyName.trim() ? order.agencyName.trim() : '中介';
  var pubTime = order.createTime ? formatTime(order.createTime) : '';
  var updateTime = (order.updateTime || order.updated_at) ? formatTime(order.updateTime || order.updated_at) : '';
  var metaParts = ['发布人：' + publisher];
  if (pubTime) metaParts.push('发布时间：' + pubTime);
  if (updateTime && updateTime !== pubTime) metaParts.push('更新时间：' + updateTime);
  if (order.viewCount != null) metaParts.push('浏览：' + order.viewCount + '次');
  if (order.collectCount != null) metaParts.push('收藏：' + order.collectCount + '次');
  document.getElementById('dMeta').textContent = metaParts.join('  ·  ');

  document.getElementById('detailOverlay').classList.add('visible');
}
function closeDetail() { document.getElementById('detailOverlay').classList.remove('visible'); currentDetailOrder = null; }
async function changeOrderStatus(newStatus) {
  if (!currentDetailOrder) return;
  await db.collection('orders').doc(currentDetailOrder._id).update({ status: newStatus, updated_at: new Date() });
  showToast('已更新', '', '');
  closeDetail(); loadOrders();
}
async function deleteCurrentOrder() {
  if (!currentDetailOrder) return;
  var orderId = currentDetailOrder._id;
  var orderSubject = currentDetailOrder.subject;
  var c = await showConfirm('删除订单', '确定要删除「' + orderSubject + ' · ' + currentDetailOrder.grade + '」吗？此操作不可撤销。', '删除', true);
  if (!c) return;

  /* 1. 写入 localStorage（防刷新回魂的最后防线） */
  _addToDeletedSet(orderId);

  /* 2. 立即从本地移除（UI 瞬间响应） */
  allOrders = allOrders.filter(function(o) { return o._id !== orderId; });
  delete _pendingOrders[orderId];
  closeDetail();
  if (currentPage === 'orders') renderOrders();
  if (currentPage === 'dashboard') renderDashboardStats();
  updateNavBadges();
  showToast('已删除', '', '');

  /* 3. 异步写库（尽力而为，失败也不影响本地效果） */
  try {
    await db.collection('orders').doc(orderId).update({ status: 'cancelled', deleted: true, updated_at: new Date() });
    console.log('[deleteOrder] DB标记成功:', orderId);
  } catch (e1) {
    console.warn('[deleteOrder] update失败:', e1.message);
    try {
      await db.collection('orders').doc(orderId).remove();
      console.log('[deleteOrder] 物理删除成功:', orderId);
    } catch (e2) {
      console.warn('[deleteOrder] remove也失败:', e2.message, '→ 已由localStorage兜底');
    }
  }
}

// ---- Edit Order ----
function editCurrentOrder() {
  if (!currentDetailOrder) return;
  currentEditOrder = currentDetailOrder;
  document.getElementById('editNo').textContent = currentDetailOrder.orderNumber ? '#' + currentDetailOrder.orderNumber : '';
  document.getElementById('eSubject').value = currentDetailOrder.subject || '';
  document.getElementById('eGrade').value = currentDetailOrder.grade || '';
  document.getElementById('eAddress').value = currentDetailOrder.address_detail || currentDetailOrder.address || '';
  document.getElementById('ePriceMin').value = currentDetailOrder.price_min || '';
  document.getElementById('ePriceMax').value = currentDetailOrder.price_max || '';
  document.getElementById('eFrequency').value = currentDetailOrder.frequency || '';
  document.getElementById('eDuration').value = currentDetailOrder.duration || '';
  document.getElementById('eRemark').value = currentDetailOrder.remark || '';

  /* 恢复地图坐标（如果有的话） */
  if (currentDetailOrder.latitude != null && currentDetailOrder.longitude != null) {
    mapModalLat = Number(currentDetailOrder.latitude);
    mapModalLng = Number(currentDetailOrder.longitude);
    mapModalAddress = currentDetailOrder.address_detail || currentDetailOrder.address || '';
  } else {
    mapModalLat = null;
    mapModalLng = null;
    mapModalAddress = currentDetailOrder.address_detail || currentDetailOrder.address || '';
  }

  closeDetail();
  document.getElementById('editOverlay').classList.add('visible');
}
function closeEdit() { document.getElementById('editOverlay').classList.remove('visible'); currentEditOrder = null; }
async function saveEdit() {
  if (!currentEditOrder) return;
  var data = {
    subject: document.getElementById('eSubject').value.trim(),
    grade: document.getElementById('eGrade').value.trim(),
    address: document.getElementById('eAddress').value.trim(),
    address_detail: document.getElementById('eAddress').value.trim(),
    price_min: Number(document.getElementById('ePriceMin').value),
    price_max: Number(document.getElementById('ePriceMax').value),
    frequency: document.getElementById('eFrequency').value.trim(),
    duration: document.getElementById('eDuration').value.trim(),
    remark: document.getElementById('eRemark').value.trim(),
    updated_at: new Date()
  };
  /* 如果编辑时有地图坐标，一并更新 */
  if (mapModalLat != null && mapModalLng != null) {
    data.latitude = Number(mapModalLat);
    data.longitude = Number(mapModalLng);
    try {
      data.location = db.Geo.Point(Number(mapModalLng), Number(mapModalLat));
    } catch (geoErr) { console.warn('[saveEdit] Geo.Point 创建失败:', geoErr); }
  }
  if (!data.subject || !data.grade || !data.address) { showToast('请填写完整', '', 'error'); return; }
  await db.collection('orders').doc(currentEditOrder._id).update(data);
  showToast('已保存', '', '');
  closeEdit(); loadOrders();
}

// ================================================================
//  Publish Order (发布订单) - AI + OCR
// ================================================================

function switchPublishMode(mode) {
  publishMode = mode;

  // Update mode buttons
  document.querySelectorAll('.publish-mode-btn').forEach(function(b) {
    b.classList.toggle('active', b.dataset.mode === mode);
  });

  // Slide the background indicator
  var slider = document.getElementById('modeSliderBg');
  if (slider) { slider.classList.toggle('right', mode === 'ocr'); }

  // Update body wrap background
  var bodyWrap = document.getElementById('publishBodyWrap');
  if (bodyWrap) { bodyWrap.className = 'publish-body-wrap' + (mode === 'ocr' ? ' mode-ocr' : ''); }

  // Show/hide input panels
  document.getElementById('publishInputAI').classList.toggle('active', mode === 'ai');
  document.getElementById('publishInputOCR').classList.toggle('active', mode === 'ocr');
  document.getElementById('publishInputAI').style.display = mode === 'ai' ? 'block' : 'none';
  document.getElementById('publishInputOCR').style.display = mode === 'ocr' ? 'block' : 'none';

  // Render shared form once
  if (!publishFormRendered) renderPublishForm();
}

function renderPublishForm() {
  publishFormRendered = true;
  var card = document.getElementById('publishFormCard');
  card.innerHTML =
    '<div class="card">' +
      '<div class="card-header"><div class="card-title">订单详情</div><span class="status status-recruiting"><span class="status-dot"></span>草稿</span></div>' +
      '<div class="form-row">' +
        '<div class="form-group"><label class="form-label">科目 <span class="required">*</span></label><input class="form-input" id="fSubject" placeholder="数学、英语、物理..." maxlength="20" /><span class="field-error" id="errSubject"></span></div>' +
        '<div class="form-group"><label class="form-label">年级 <span class="required">*</span></label><input class="form-input" id="fGrade" placeholder="高一、初三、小学五年级..." maxlength="20" /><span class="field-error" id="errGrade"></span></div>' +
      '</div>' +
      '<div class="form-group"><label class="form-label">上课地址 <span class="required">*</span></label><div class="map-box" onclick="openMapModal()"><i class="fas fa-map-marker-alt"></i><div class="map-box-text" id="locText">点击选择上课地址（自动定位 / 地图选点）</div></div><span class="field-error" id="errAddress"></span><button class="btn btn-sm btn-ghost" onclick="openMapModal()" style="margin-top:4px;"><i class="fas fa-location-dot"></i> 地图选点</button></div>' +
      '<div class="form-row">' +
        '<div class="form-group"><label class="form-label">最低价格 <span class="required">*</span></label><div class="price-inline"><input class="form-input" id="fPriceMin" type="number" placeholder="下限" /><span>/h</span></div><span class="field-error" id="errPrice"></span></div>' +
        '<div class="form-group"><label class="form-label">最高价格 <span class="required">*</span></label><div class="price-inline"><input class="form-input" id="fPriceMax" type="number" placeholder="上限" /><span>/h</span></div></div>' +
      '</div>' +
      '<div class="form-row">' +
        '<div class="form-group"><label class="form-label">上课频率 <span class="required">*</span></label><input class="form-input" id="fFrequency" placeholder="每周2次" /><span class="field-error" id="errFrequency"></span></div>' +
        '<div class="form-group"><label class="form-label">每次时长 <span class="required">*</span></label><input class="form-input" id="fDuration" placeholder="2小时" /><span class="field-error" id="errDuration"></span></div>' +
      '</div>' +
      '<div class="form-group"><label class="form-label">备注 <span class="optional">选填</span></label><textarea class="form-input" id="fRemark" rows="2" placeholder="如有要求请在此说明..." maxlength="200"></textarea></div>' +
      '<div style="display:flex;gap:10px;margin-top:8px;">' +
        '<button class="btn btn-primary" style="flex:1;" id="submitBtn" onclick="submitOrder()"><i class="fas fa-paper-plane"></i>发布订单</button>' +
        '<button class="btn btn-secondary" onclick="resetForm()"><i class="fas fa-redo"></i>重置</button>' +
      '</div>' +
    '</div>';
}

// ---- 腾讯地图 Key（替换为你实际的 Key）----
var TENCENT_MAP_KEY = 'TV7BZ-SOJHQ-MAH5E-2ZQAR-3DJKS-K4FTJ';

// ---- Map & Geolocation (腾讯地图) ----
var mapModalMap = null;
var mapModalMarker = null;
var mapModalGeocoder = null;
var mapModalAddress = '';
var mapModalLat = null;
var mapModalLng = null;
var mapSugTimer = null;
var mapSugIndex = -1;
var mapSugData = [];

function openMapModal() {
  document.getElementById('mapOverlay').classList.add('visible');
  setTimeout(function() {
    if (!mapModalMap) {
      initTencentMap();
    } else {
      // 地图已存在，刷新尺寸
      mapModalMap.setCenter(new TMap.LatLng(mapModalLat || 39.9042, mapModalLng || 116.4074));
    }

    // 绑定搜索输入联想事件
    var searchInput = document.getElementById('mapSearchInput');
    if (searchInput && !searchInput._sugBound) {
      searchInput._sugBound = true;
      searchInput.addEventListener('input', onMapSearchInput);
      searchInput.addEventListener('keydown', function(e) {
        var sugEl = document.getElementById('mapSearchSuggestions');
        if (!sugEl || !sugEl.classList.contains('show')) {
          if (e.key === 'Enter') { e.preventDefault(); searchMapAddress(); }
          return;
        }
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          mapSugIndex = Math.min(mapSugIndex + 1, mapSugData.length - 1);
          highlightMapSuggestion(mapSugIndex);
          // 滚动到可见区域
          var items = sugEl.querySelectorAll('.map-sug-item');
          if (items[mapSugIndex]) items[mapSugIndex].scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          mapSugIndex = Math.max(mapSugIndex - 1, 0);
          highlightMapSuggestion(mapSugIndex);
          var items = sugEl.querySelectorAll('.map-sug-item');
          if (items[mapSugIndex]) items[mapSugIndex].scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (mapSugIndex >= 0 && mapSugIndex < mapSugData.length) {
            selectMapSuggestion(mapSugIndex);
          } else {
            searchMapAddress();
          }
        } else if (e.key === 'Escape') {
          closeMapSuggestions();
        }
      });
      // 点击外部关闭建议
      searchInput.addEventListener('blur', function() {
        setTimeout(function() { closeMapSuggestions(); }, 200);
      });
    }
  }, 150);
}

function closeMapModal() {
  document.getElementById('mapOverlay').classList.remove('visible');
  closeMapSuggestions();
  // 清空搜索框
  var searchInput = document.getElementById('mapSearchInput');
  if (searchInput) searchInput.value = '';
}

function initTencentMap() {
  // 检查 SDK 是否已加载
  if (typeof TMap === 'undefined') {
    showToast('地图 SDK 加载失败', '请确认腾讯地图 Key 已正确配置', 'error');
    return;
  }

  var defaultLat = mapModalLat || 39.9042;
  var defaultLng = mapModalLng || 116.4074;
  var center = new TMap.LatLng(defaultLat, defaultLng);

  // 初始化地图
  mapModalMap = new TMap.Map(document.getElementById('mapContainer'), {
    center: center,
    zoom: 15,
    mapStyleId: 'style1'  // 标准地图样式
  });

  // ⚠️ 点击事件必须在 Geocoder 之前绑定，避免 Geocoder 构造失败阻断事件注册
  mapModalMap.on('click', function(evt) {
    var lat, lng;
    // 兼容不同版本的 TMap.LatLng：方法调用或属性访问
    if (evt.latLng) {
      if (typeof evt.latLng.getLat === 'function') {
        lat = evt.latLng.getLat();
        lng = evt.latLng.getLng();
      } else {
        lat = evt.latLng.lat;
        lng = evt.latLng.lng;
      }
    }
    if (lat == null || lng == null) return;
    placeMarker(lat, lng);
    reverseGeocode(lat, lng);
  });

  // 初始化逆地理编码服务（可能失败，不影响点击选点功能）
  try {
    mapModalGeocoder = new TMap.service.Geocoder();
  } catch (e) {
    console.warn('TMap.service.Geocoder 初始化失败，将使用 WebService API 降级:', e.message);
    mapModalGeocoder = null;
  }

  // 如果已有选中坐标，恢复标记和地址
  if (mapModalLat && mapModalLng) {
    placeMarker(mapModalLat, mapModalLng);
    if (mapModalAddress) {
      document.getElementById('mapAddrText').textContent = mapModalAddress;
    }
  }

  // 地图加载后自动定位
  locateMe();
}

function placeMarker(lat, lng) {
  mapModalLat = lat;
  mapModalLng = lng;

  // 移除旧标记
  if (mapModalMarker) {
    mapModalMarker.setMap(null);
    mapModalMarker = null;
  }

  // 创建新标记（使用 MultiMarker 支持拖拽）
  mapModalMarker = new TMap.MultiMarker({
    map: mapModalMap,
    styles: {
      'pin': new TMap.MarkerStyle({
        width: 32,
        height: 42,
        anchor: { x: 16, y: 42 },
        src: 'data:image/svg+xml,' + encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="42" viewBox="0 0 32 42">' +
          '<path d="M16 0C7.164 0 0 7.164 0 16c0 12 16 26 16 26s16-14 16-26C32 7.164 24.836 0 16 0z" fill="#ef4444"/>' +
          '<circle cx="16" cy="14" r="6" fill="#fff"/>' +
          '</svg>'
        )
      })
    },
    geometries: [{
      id: 'picker',
      styleId: 'pin',
      position: new TMap.LatLng(lat, lng),
      properties: { draggable: false }
    }]
  });

  // 尝试启用拖拽（如果 API 支持）
  try {
    mapModalMarker.on('dragend', function(evt) {
      if (evt.geometry && evt.geometry.position) {
        var pos = evt.geometry.position;
        mapModalLat = pos.getLat();
        mapModalLng = pos.getLng();
        reverseGeocode(mapModalLat, mapModalLng);
      }
    });
  } catch (e) {
    // 拖拽不支持则仅支持点击选点
  }
}

function locateMe() {
  if (!navigator.geolocation) {
    showToast('您的浏览器不支持定位', '请手动点击地图选点或搜索地址', 'error');
    return;
  }

  showToast('正在获取位置...', '', '');

  navigator.geolocation.getCurrentPosition(
    function(pos) {
      var lat = pos.coords.latitude;
      var lng = pos.coords.longitude;
      mapModalMap.setCenter(new TMap.LatLng(lat, lng));
      mapModalMap.setZoom(16);
      placeMarker(lat, lng);
      reverseGeocode(lat, lng);
    },
    function(err) {
      var msg = '定位失败：';
      switch (err.code) {
        case err.PERMISSION_DENIED: msg += '请在浏览器设置中允许位置访问，或手动搜索地址'; break;
        case err.POSITION_UNAVAILABLE: msg += '无法获取位置信息'; break;
        case err.TIMEOUT: msg += '定位超时，请重试'; break;
        default: msg += '未知错误';
      }
      showToast(msg, '请手动点击地图选点或搜索地址', 'error');
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 }
  );
}

function reverseGeocode(lat, lng) {
  document.getElementById('mapAddrText').textContent = '正在解析地址...';

  // 优先使用 JS SDK Geocoder（已成功初始化时）
  if (mapModalGeocoder) {
    mapModalGeocoder.getAddress({
      location: new TMap.LatLng(lat, lng)
    }).then(function(result) {
      applyReverseGeocodeResult(result, lat, lng);
    }).catch(function(e) {
      console.warn('JS SDK 逆地理编码失败，降级到 WebService API:', e.message);
      reverseGeocodeViaWebService(lat, lng);
    });
  } else {
    // Geocoder 不可用，直接用 WebService API
    reverseGeocodeViaWebService(lat, lng);
  }
}

function applyReverseGeocodeResult(result, lat, lng) {
  if (result && result.result && result.result.address) {
    var addr = result.result.address;
    var comp = result.result.address_component || {};
    var parts = [];
    if (comp.province) parts.push(comp.province);
    if (comp.city && comp.city !== comp.province) parts.push(comp.city);
    if (comp.district) parts.push(comp.district);
    if (comp.street) parts.push(comp.street);
    if (comp.street_number) parts.push(comp.street_number);
    mapModalAddress = parts.length >= 2 ? parts.join('') : addr;
  } else {
    var recommend = result && result.result && result.result.formatted_addresses && result.result.formatted_addresses.recommend;
    mapModalAddress = recommend || (lat.toFixed(6) + ', ' + lng.toFixed(6));
  }
  document.getElementById('mapAddrText').textContent = mapModalAddress;
}

function reverseGeocodeViaWebService(lat, lng) {
  // JSONP 降级：调用腾讯地图 WebService 逆地理编码 API
  var cbName = '_mapRevGeoCb_' + Date.now();
  var url = 'https://apis.map.qq.com/ws/geocoder/v1/?location='
    + lat + ',' + lng
    + '&key=' + TENCENT_MAP_KEY
    + '&output=jsonp'
    + '&callback=' + cbName;

  window[cbName] = function(resp) {
    delete window[cbName];
    var oldScript = document.getElementById('_mapRevGeoScript');
    if (oldScript) oldScript.remove();

    if (resp && resp.status === 0 && resp.result) {
      applyReverseGeocodeResult({ result: resp.result }, lat, lng);
    } else {
      mapModalAddress = lat.toFixed(6) + ', ' + lng.toFixed(6);
      document.getElementById('mapAddrText').textContent = '已选择坐标：' + mapModalAddress;
    }
  };

  var oldScript = document.getElementById('_mapRevGeoScript');
  if (oldScript) oldScript.remove();

  var script = document.createElement('script');
  script.id = '_mapRevGeoScript';
  script.src = url;
  script.onerror = function() {
    delete window[cbName];
    script.remove();
    mapModalAddress = lat.toFixed(6) + ', ' + lng.toFixed(6);
    document.getElementById('mapAddrText').textContent = '已选择坐标：' + mapModalAddress;
  };
  document.head.appendChild(script);
}

// ---- 地图搜索联想（腾讯地图 WebService Suggestion API JSONP）----
function onMapSearchInput() {
  var query = document.getElementById('mapSearchInput').value.trim();
  clearTimeout(mapSugTimer);
  mapSugIndex = -1;

  if (!query || query.length < 1) {
    closeMapSuggestions();
    return;
  }

  // 300ms 防抖后请求建议
  mapSugTimer = setTimeout(function() {
    fetchMapSuggestions(query);
  }, 300);
}

function fetchMapSuggestions(query) {
  // JSONP 方式调用腾讯地图地点建议 API
  var cbName = '_mapSugCb_' + Date.now();
  var url = 'https://apis.map.qq.com/ws/place/v1/suggestion/?keyword='
    + encodeURIComponent(query)
    + '&region=%E5%85%A8%E5%9B%BD'
    + '&key=' + TENCENT_MAP_KEY
    + '&output=jsonp'
    + '&callback=' + cbName;

  window[cbName] = function(resp) {
    delete window[cbName];
    var oldScript = document.getElementById('_mapSugScript');
    if (oldScript) oldScript.remove();

    if (resp && resp.status === 0 && resp.data && resp.data.length > 0) {
      mapSugData = resp.data;
      renderMapSuggestions();
    } else {
      mapSugData = [];
      closeMapSuggestions();
    }
  };

  // 清理旧 script 标签
  var oldScript = document.getElementById('_mapSugScript');
  if (oldScript) oldScript.remove();

  var script = document.createElement('script');
  script.id = '_mapSugScript';
  script.src = url;
  script.onerror = function() {
    delete window[cbName];
    script.remove();
    mapSugData = [];
    closeMapSuggestions();
  };
  document.head.appendChild(script);
}

function renderMapSuggestions() {
  var el = document.getElementById('mapSearchSuggestions');
  if (!el) return;

  if (mapSugData.length === 0) {
    closeMapSuggestions();
    return;
  }

  el.innerHTML = mapSugData.map(function(item, i) {
    var title = item.title || '';
    var addr = item.address || '';
    var district = '';
    if (item.ad_info) {
      district = [item.ad_info.province, item.ad_info.city, item.ad_info.district]
        .filter(Boolean).join(' ');
    }
    return '<div class="map-sug-item" data-index="' + i + '" data-lat="' + (item.location ? item.location.lat : '') + '" data-lng="' + (item.location ? item.location.lng : '') + '" data-title="' + escHtml(title) + '" data-addr="' + escHtml(addr || title) + '" onmousedown="selectMapSuggestion(' + i + ')" onmouseenter="highlightMapSuggestion(' + i + ')">'
      + '<div class="sug-title">' + escHtml(title)
      + (district ? '<span class="sug-district">' + escHtml(district) + '</span>' : '')
      + '</div>'
      + (addr && addr !== title ? '<div class="sug-addr">' + escHtml(addr) + '</div>' : '')
      + '</div>';
  }).join('');

  el.classList.add('show');
}

function highlightMapSuggestion(index) {
  mapSugIndex = index;
  var items = document.querySelectorAll('#mapSearchSuggestions .map-sug-item');
  items.forEach(function(item, i) {
    item.classList.toggle('active', i === index);
  });
}

function selectMapSuggestion(index) {
  var item = mapSugData[index];
  if (!item || !item.location) return;

  var lat = item.location.lat;
  var lng = item.location.lng;
  var title = item.title || '';
  var addr = item.address || title;
  var fullAddr = addr || title;

  // 组装地址
  if (item.ad_info) {
    var parts = [item.ad_info.province, item.ad_info.city, item.ad_info.district].filter(Boolean);
    if (parts.length > 0) {
      fullAddr = parts.join('') + (addr && addr !== title ? addr : '') + title;
    }
  }

  // 更新地图
  mapModalMap.setCenter(new TMap.LatLng(lat, lng));
  mapModalMap.setZoom(16);
  placeMarker(lat, lng);

  // 更新地址显示
  mapModalAddress = fullAddr;
  document.getElementById('mapAddrText').textContent = fullAddr;
  document.getElementById('mapSearchInput').value = title;

  closeMapSuggestions();
}

function closeMapSuggestions() {
  var el = document.getElementById('mapSearchSuggestions');
  if (el) el.classList.remove('show');
  mapSugData = [];
  mapSugIndex = -1;
}

function searchMapAddress() {
  var query = document.getElementById('mapSearchInput').value.trim();
  if (!query) { showToast('请输入地址关键词', '', 'error'); return; }
  document.getElementById('mapAddrText').textContent = '搜索中...';

  // 关闭建议下拉
  closeMapSuggestions();

  // 优先使用 JS SDK Geocoder
  if (mapModalGeocoder) {
    mapModalGeocoder.getLocation({
      address: query,
      region: '全国'
    }).then(function(result) {
      applySearchResult(result, query);
    }).catch(function(e) {
      console.warn('JS SDK 地理编码失败，降级到 WebService API:', e.message);
      searchAddressViaWebService(query);
    });
  } else {
    // 尝试初始化，再失败则降级
    try {
      mapModalGeocoder = new TMap.service.Geocoder();
      mapModalGeocoder.getLocation({
        address: query,
        region: '全国'
      }).then(function(result) {
        applySearchResult(result, query);
      }).catch(function(e) {
        console.warn('JS SDK 地理编码失败，降级到 WebService API:', e.message);
        searchAddressViaWebService(query);
      });
    } catch (e) {
      console.warn('Geocoder 不可用，使用 WebService API:', e.message);
      searchAddressViaWebService(query);
    }
  }
}

function applySearchResult(result, query) {
  if (result && result.result && result.result.location) {
    var loc = result.result.location;
    var lat = loc.lat;
    var lng = loc.lng;

    mapModalMap.setCenter(new TMap.LatLng(lat, lng));
    mapModalMap.setZoom(16);
    placeMarker(lat, lng);

    var addr = result.result.address || '';
    var title = result.result.title || '';
    mapModalAddress = addr || title || query;
    document.getElementById('mapAddrText').textContent = mapModalAddress;
  } else {
    showToast('未搜索到该地址', '请尝试更精确的关键词（如"朝阳大悦城"）', 'error');
    document.getElementById('mapAddrText').textContent = '点击地图选择位置，或使用定位按钮';
  }
}

function searchAddressViaWebService(query) {
  // JSONP 降级：调用腾讯地图 WebService 地理编码 API
  var cbName = '_mapGeoSearchCb_' + Date.now();
  var url = 'https://apis.map.qq.com/ws/geocoder/v1/?address='
    + encodeURIComponent(query)
    + '&key=' + TENCENT_MAP_KEY
    + '&output=jsonp'
    + '&callback=' + cbName;

  window[cbName] = function(resp) {
    delete window[cbName];
    var oldScript = document.getElementById('_mapGeoSearchScript');
    if (oldScript) oldScript.remove();

    if (resp && resp.status === 0 && resp.result && resp.result.location) {
      applySearchResult({ result: resp.result }, query);
    } else {
      showToast('未搜索到该地址', '请尝试更精确的关键词（如"朝阳大悦城"）', 'error');
      document.getElementById('mapAddrText').textContent = '点击地图选择位置，或使用定位按钮';
    }
  };

  var oldScript = document.getElementById('_mapGeoSearchScript');
  if (oldScript) oldScript.remove();

  var script = document.createElement('script');
  script.id = '_mapGeoSearchScript';
  script.src = url;
  script.onerror = function() {
    delete window[cbName];
    script.remove();
    showToast('搜索失败', '请检查网络连接', 'error');
    document.getElementById('mapAddrText').textContent = '点击地图选择位置，或使用定位按钮';
  };
  document.head.appendChild(script);
}

function confirmMapLocation() {
  if (!mapModalAddress || mapModalAddress.indexOf('点击地图') === 0 || mapModalAddress.indexOf('搜索中') > -1) {
    showToast('请先在地图上选择或搜索一个地址', '', 'error');
    return;
  }
  var lt = document.getElementById('locText');
  if (lt) { lt.textContent = mapModalAddress; }
  var errEl = document.getElementById('errAddress');
  if (errEl) { errEl.textContent = ''; }
  closeMapModal();
  showToast('地址已设置', mapModalAddress.substring(0, 30) + (mapModalAddress.length > 30 ? '...' : ''), '');
}

// 保留旧接口兼容
function pickLocation() {
  openMapModal();
}

function getFormData() {
  return {
    subject: document.getElementById('fSubject') ? document.getElementById('fSubject').value.trim() : '',
    grade: document.getElementById('fGrade') ? document.getElementById('fGrade').value.trim() : '',
    address: document.getElementById('locText') ? document.getElementById('locText').textContent : '',
    priceMin: document.getElementById('fPriceMin') ? document.getElementById('fPriceMin').value : '',
    priceMax: document.getElementById('fPriceMax') ? document.getElementById('fPriceMax').value : '',
    frequency: document.getElementById('fFrequency') ? document.getElementById('fFrequency').value.trim() : '',
    duration: document.getElementById('fDuration') ? document.getElementById('fDuration').value.trim() : '',
    remark: document.getElementById('fRemark') ? document.getElementById('fRemark').value.trim() : '',
    latitude: mapModalLat,
    longitude: mapModalLng
  };
}

function validate() {
  var f = getFormData(), valid = true;
  var errs = { errSubject: '', errGrade: '', errAddress: '', errPrice: '', errFrequency: '', errDuration: '' };
  if (!f.subject) { errs.errSubject = '请输入科目'; valid = false; }
  if (!f.grade) { errs.errGrade = '请输入年级'; valid = false; }
  if (!f.address || f.address.indexOf('点击选择') === 0) { errs.errAddress = '请选择上课地址'; valid = false; }
  if (!f.priceMin || Number(f.priceMin) <= 0) { errs.errPrice = '请输入价格下限'; valid = false; }
  else if (!f.priceMax || Number(f.priceMax) <= 0) { errs.errPrice = '请输入价格上限'; valid = false; }
  else if (Number(f.priceMin) > Number(f.priceMax)) { errs.errPrice = '上限不能低于下限'; valid = false; }
  if (!f.frequency) { errs.errFrequency = '请输入上课频率'; valid = false; }
  if (!f.duration) { errs.errDuration = '请输入每次时长'; valid = false; }
  Object.keys(errs).forEach(function(k) { var el = document.getElementById(k); if (el) el.textContent = errs[k]; });
  return valid;
}

async function generateOrderNumber() {
  var now = new Date();
  var prefix = String(now.getFullYear()).slice(2) + String(now.getMonth() + 1).padStart(2, '0') + String(now.getDate()).padStart(2, '0');
  var start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
  var end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  var cnt = await db.collection('orders').where(_.and([{ createTime: _.gte(start) }, { createTime: _.lte(end) }])).count();
  return prefix + String(cnt.total + 1).padStart(2, '0');
}

async function submitOrder() {
  if (!validate()) { showToast('请完善订单信息', '', 'error'); return; }
  var btn = document.getElementById('submitBtn');
  btn.disabled = true; btn.textContent = '发布中...';

  var f = getFormData();
  var ls = await auth.getLoginState();
  var uid = ls?.user?.uid || 'web_agency';

  /* 尝试获取当前用户昵称 */
  var agencyName = '';
  try {
    var currentUser = await getCurrentUser();
    if (currentUser && currentUser.nickname) {
      agencyName = currentUser.nickname.trim();
    }
  } catch (e) { /* 非阻塞 */ }

  /* 生成订单编号（客户端生成，读库计数的竞态可忽略） */
  var orderNumber = '';
  try {
    orderNumber = await generateOrderNumber();
  } catch (e) {
    console.warn('[submitOrder] 订单编号生成失败，使用时间戳:', e);
    var n = new Date();
    orderNumber = String(n.getFullYear()).slice(2)
      + String(n.getMonth() + 1).padStart(2, '0')
      + String(n.getDate()).padStart(2, '0')
      + String(n.getTime() % 100000).padStart(5, '0');
  }

  /* 构建订单数据 */
  var pMin = Number(f.priceMin) || 0;
  var pMax = Number(f.priceMax) || 0;
  var orderData = {
    orderNumber: orderNumber,
    subject: f.subject.trim(),
    grade: f.grade.trim(),
    address: f.address,
    address_detail: f.address,
    price_min: pMin,
    price_max: pMax,
    salaryRange: pMin + '-' + pMax + '元/小时',
    frequency: f.frequency,
    duration: f.duration,
    remark: f.remark,
    requirements: f.remark,
    status: 'recruiting',
    teacherId: '',
    teacherName: '',
    agencyId: uid,
    agencyName: agencyName,
    createTime: new Date(),
    updateTime: new Date(),
    updated_at: new Date(),
    viewCount: 0,
    collectCount: 0
  };

  if (f.latitude && f.longitude) {
    try {
      orderData.location = db.Geo.Point(Number(f.longitude), Number(f.latitude));
    } catch (geoErr) { console.warn('[submitOrder] Geo.Point 创建失败:', geoErr); }
    orderData.latitude = Number(f.latitude);
    orderData.longitude = Number(f.longitude);
  }

  try {
    /* 客户端直写数据库（不需要云函数调用权限） */
    var addRes = await db.collection('orders').add({ data: orderData });
    orderData._id = addRes._id || addRes.id;
    orderData.timeText = formatTime(orderData.createTime);
    console.log('[submitOrder] 写库成功, _id:', orderData._id);

    /* 加入本地待同步缓存，桥接最终一致性空窗期 */
    _pendingOrders[orderData._id] = orderData;

    /* 更新全局状态 */
    allOrders.unshift(orderData);
    if (currentPage === 'orders') renderOrders();
    if (currentPage === 'dashboard') renderDashboardStats();

    /* 尝试调用 matchPush 云函数（非阻塞，失败不影响发布） */
    app.callFunction({
      name: 'matchPush',
      data: {
        orderId: orderData._id,
        subject: orderData.subject,
        grade: orderData.grade,
        address: orderData.address,
        latitude: orderData.latitude || f.latitude,
        longitude: orderData.longitude || f.longitude,
        price_min: orderData.price_min,
        price_max: orderData.price_max
      }
    }).catch(function(e) { console.warn('[submitOrder] matchPush 失败（不影响发布）:', e); });

    showToast('发布成功', '#' + orderNumber + ' 已发布', '');
    resetForm(); loadRecentOrders();
  } catch (err) {
    console.error('[submitOrder] 写库失败:', err);
    var errMsg = (err && err.message) || String(err);
    if (errMsg.indexOf('PERMISSION_DENIED') !== -1) {
      showToast('数据库无写入权限',
        '请到云开发控制台 → 数据库 → orders → 权限设置 →「所有用户可读，仅创建者可写」',
        'error');
    } else {
      showToast('发布失败', errMsg.substring(0, 100), 'error');
    }
  } finally {
    btn.disabled = false; btn.textContent = '发布订单';
  }
}

/* 刷新看板统计（供 submitOrder 内部调用，不重新拉取 DB） */
function renderDashboardStats() {
  var active = allOrders.filter(function(o) { return o.status !== 'cancelled' && o.status !== 'completed'; }).length;
  var done = allOrders.filter(function(o) { return o.status === 'completed'; }).length;
  var pending = allOrders.filter(function(o) { return o.status === 'recruiting'; }).length;
  document.getElementById('statActive').textContent = active;
  document.getElementById('statDone').textContent = done;
  document.getElementById('statPending').textContent = pending;

  // 最近订单
  var recent = allOrders.slice(0, 5);
  document.getElementById('dashRecentOrders').innerHTML = recent.map(function(o) {
    return '<tr><td>' + (o.orderNumber ? '#' + escHtml(o.orderNumber) : '--') + '</td><td><strong>' + escHtml(o.subject) + '</strong></td><td>' + escHtml(o.grade) + '</td><td style="color:var(--orange);font-weight:600;">¥' + (o.price_min != null ? o.price_min : '?') + '~' + (o.price_max != null ? o.price_max : '?') + '</td><td><span class="status ' + statusClass(o.status) + '"><span class="status-dot"></span>' + statusLabel(o.status) + '</span></td></tr>';
  }).join('') || '<tr><td colspan="5" style="text-align:center;color:var(--slate-400);">暂无订单</td></tr>';

  updateNavBadges();
  renderCharts();
}

function resetForm() {
  ['fSubject','fGrade','fPriceMin','fPriceMax','fFrequency','fDuration','fRemark'].forEach(function(id) {
    var el = document.getElementById(id); if (el) el.value = '';
  });
  var lt = document.getElementById('locText'); if (lt) lt.textContent = '点击选择上课地址（自动定位 / 地图选点）';
  ['errSubject','errGrade','errAddress','errPrice','errFrequency','errDuration'].forEach(function(id) {
    var el = document.getElementById(id); if (el) el.textContent = '';
  });
}

function fillForm(extracted) {
  var map = { subject: 'fSubject', grade: 'fGrade', priceMin: 'fPriceMin', priceMax: 'fPriceMax', frequency: 'fFrequency', duration: 'fDuration', remark: 'fRemark' };
  Object.keys(map).forEach(function(field) {
    var el = document.getElementById(map[field]);
    if (el && extracted[field] && !el.value) el.value = extracted[field];
  });
  if (extracted.address) {
    var lt = document.getElementById('locText');
    if (lt && (!lt.textContent || lt.textContent.indexOf('点击选择') === 0)) { lt.textContent = extracted.address; }
    var errEl = document.getElementById('errAddress');
    if (errEl) errEl.textContent = '';
  }
}

async function loadRecentOrders() {
  try {
    var res = await db.collection('orders').limit(5).get();
    var orders = res.data || [];
    orders.sort(function(a, b) { return new Date(b.createTime) - new Date(a.createTime); });
    var sec = document.getElementById('recentSection');
    sec.style.display = orders.length ? 'block' : 'none';
    document.getElementById('recentCount').textContent = orders.length + ' 个订单';
    document.getElementById('recentList').innerHTML = orders.map(function(o) {
      return '<div class="recent-card" onclick="navigateTo(\'orders\')"><div><span class="rc-subject">' + escHtml(o.subject) + '</span><span class="rc-grade">' + escHtml(o.grade) + '</span></div><div><span class="rc-price">¥' + (o.price_min != null ? o.price_min : '?') + '~' + (o.price_max != null ? o.price_max : '?') + '</span><span class="rc-time">' + formatTime(o.createTime) + '</span></div></div>';
    }).join('');
  } catch (e) {}
}

// ---- AI Parse ----
function clearAI() { document.getElementById('aiInput').value = ''; document.getElementById('aiResult').style.display = 'none'; }

function parseAI() {
  var input = document.getElementById('aiInput').value.trim();
  if (!input) { showToast('请先输入需求', '', 'error'); return; }

  var result = { subject: '', grade: '', address: '', priceMin: '', priceMax: '', frequency: '', duration: '', remark: '' };
  var t = input;

  // Subject
  var subs = ['数学','物理','化学','英语','语文','生物','历史','地理','政治','科学','奥数','编程','美术','音乐','体育','日语','韩语','法语'];
  for (var i = 0; i < subs.length; i++) { if (t.includes(subs[i])) { result.subject = subs[i]; break; } }

  // Grade
  var grades = [/高[一二三]/,/初[一二三]/,/小学[一二三四五六]年级/,/小[一二三四五六]/,/大[一二三四]/,/幼儿园/,/学前/];
  for (var j = 0; j < grades.length; j++) { var m = t.match(grades[j]); if (m) { result.grade = m[0]; break; } }

  // Address
  var addrM = t.match(/在\s*(\S{2,20}(?:附近|路|街|道|巷|区|小区|花园|苑|城|广场|大厦|中心|学校|学院|大学)\S{0,10})/) || t.match(/(\S{2,}(?:附近|路|街|道|巷|区|小区|花园|苑|城|广场|大厦|中心))\S{0,10}上课/);
  if (addrM) result.address = addrM[1].trim();

  // Price
  var priceM = t.match(/(\d{2,4})\s*[-~至到—]\s*(\d{2,4})\s*元?\s*[\/／每]?\s*(?:小时|时|h)/i) || t.match(/时薪\s*(\d{2,4})/) || t.match(/(\d{2,4})\s*[-~—]\s*(\d{2,4})/);
  if (priceM) { result.priceMin = priceM[1]; result.priceMax = priceM[2] || priceM[1]; }

  // Frequency
  var freqM = t.match(/(每[周天日]\s*\d\s*次)/) || t.match(/(每周\s*[一二三四五六七1-7]\s*次)/);
  if (freqM) result.frequency = freqM[1] || freqM[0];

  // Duration
  var durM = t.match(/(\d+\.?\d*)\s*(?:小时|个?小?时|h)/i);
  if (durM) result.duration = durM[1] + '小时';

  // Show result
  var tags = [];
  if (result.subject) tags.push('<span class="ai-tag success"><i class="fas fa-book"></i>' + result.subject + '</span>');
  if (result.grade) tags.push('<span class="ai-tag success"><i class="fas fa-graduation-cap"></i>' + result.grade + '</span>');
  if (result.address) tags.push('<span class="ai-tag success"><i class="fas fa-map-marker-alt"></i>' + result.address + '</span>');
  if (result.priceMin) tags.push('<span class="ai-tag success"><i class="fas fa-yen-sign"></i>¥' + result.priceMin + (result.priceMax ? '~' + result.priceMax : '') + '/h</span>');
  if (result.frequency) tags.push('<span class="ai-tag success"><i class="fas fa-clock"></i>' + result.frequency + '</span>');
  if (result.duration) tags.push('<span class="ai-tag success"><i class="fas fa-hourglass"></i>' + result.duration + '</span>');
  document.getElementById('aiTags').innerHTML = tags.join('');
  document.getElementById('aiResult').style.display = 'block';

  fillForm(result);

  var hasContent = result.subject || result.grade || result.address || result.priceMin;
  if (hasContent) {
    if (!publishFormRendered) renderPublishForm();
    switchPublishMode('ai');
    setTimeout(function() { fillForm(result); }, 100);
    showToast('AI 解析成功', '已自动填充表单，请核对后发布', '');
  } else {
    showToast('未能提取到有效信息', '请尝试更详细的描述', 'error');
  }
}

// ---- OCR ----
var ocrFile = null;
function fileToDataUrl(file) {
  return new Promise(function(resolve, reject) {
    var reader = new FileReader();
    reader.onload = function() { resolve(reader.result); };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function handleOCRFile(event) {
  var file = event.target.files[0];
  if (!file) return;
  ocrFile = file;
  document.getElementById('ocrUploadArea').style.display = 'none';
  document.getElementById('ocrProcessing').style.display = 'block';
  try {
    var imageUrl = await fileToDataUrl(file);
    document.getElementById('ocrPreview').src = imageUrl;
    showToast('正在识别文字，首次加载需几秒...', '', '');
    var worker = await Tesseract.createWorker('chi_sim');
    var ret = await worker.recognize(imageUrl);
    var text = ret.data.text || '';
    await worker.terminate();
    handleOCRResult(text);
  } catch (err) {
    console.error('OCR失败:', err);
    showToast('识别失败', '请重试', 'error');
    document.getElementById('ocrUploadArea').style.display = 'block';
    document.getElementById('ocrProcessing').style.display = 'none';
  }
  event.target.value = '';
}

function handleOCRResult(text) {
  document.getElementById('ocrUploadArea').style.display = 'block';
  document.getElementById('ocrProcessing').style.display = 'none';
  if (!text) { showToast('未检测到文字', '', 'error'); return; }

  var result = { subject: '', grade: '', address: '', priceMin: '', priceMax: '', frequency: '', duration: '', remark: '' };
  var t = text.replace(/\s+/g, ' ').trim();

  var subs = ['数学','物理','化学','英语','语文','生物','历史','地理','政治','科学','奥数','编程','美术','音乐','体育','日语','韩语','法语'];
  for (var i = 0; i < subs.length; i++) { if (t.includes(subs[i])) { result.subject = subs[i]; break; } }

  var grades = [/高[一二三]/,/初[一二三]/,/小学[一二三四五六]年级/,/小[一二三四五六]/,/大[一二三四]/];
  for (var j = 0; j < grades.length; j++) { var m = t.match(grades[j]); if (m) { result.grade = m[0]; break; } }

  var addrM = t.match(/地址[：:]\s*([^\n，。,\.]{2,40})/) || t.match(/地点[：:]\s*([^\n，。,\.]{2,40})/) || t.match(/上课[：:]\s*([^\n，。,\.]{2,40})/) || t.match(/(\S{2,}(?:路|街|道|巷|区|小区|花园|苑|城|广场|大厦|中心|学校|学院|大学)\S{0,10})/);
  if (addrM) result.address = (addrM[1] || addrM[0]).trim();

  var priceM = t.match(/(\d{2,4})\s*[-~至到—]\s*(\d{2,4})\s*元?\s*[\/／每]?\s*(?:小?时|h)/i) || t.match(/价格[：:]\s*(\d{2,4})\s*[-~至到—]\s*(\d{2,4})/) || t.match(/(\d{2,4})\s*[-~—]\s*(\d{2,4})/);
  if (priceM) { result.priceMin = priceM[1]; result.priceMax = priceM[2]; }

  var freqM = t.match(/(每[周天日]\s*\d\s*次)/) || t.match(/(每周\s*[一二三四五六七1-7]?\s*次)/);
  if (freqM) result.frequency = freqM[1] || freqM[0];

  var hasContent = result.subject || result.grade || result.priceMin;
  if (hasContent) {
    if (!publishFormRendered) renderPublishForm();
    switchPublishMode('ocr');
    setTimeout(function() { fillForm(result); }, 100);
    showToast('识别成功', '请核对信息后发布', '');
  } else {
    showToast('未能提取到有效字段', '请尝试 AI 智能解析', 'error');
  }
}

// ================================================================
//  Match (智能匹配)
// ================================================================

async function loadMatchPage() {
  var sel = document.getElementById('matchOrderSelect');
  try {
    var res = await db.collection('orders').where({ status: 'recruiting' }).limit(50).get();
    var orders = res.data || [];
    orders.sort(function(a, b) { return new Date(b.createTime) - new Date(a.createTime); });
    sel.innerHTML = '<option value="">-- 请选择要匹配的订单 --</option>' + orders.map(function(o) {
      return '<option value="' + o._id + '">' + (o.orderNumber ? '#' + o.orderNumber + ' ' : '') + o.subject + ' · ' + o.grade + ' (¥' + o.price_min + '~' + o.price_max + ')</option>';
    }).join('');
  } catch (e) { sel.innerHTML = '<option value="">加载失败</option>'; }
}

async function loadMatchForOrder() {
  var orderId = document.getElementById('matchOrderSelect').value;
  if (!orderId) {
    document.getElementById('matchContent').innerHTML = '<div class="empty-state"><div class="empty-icon">🧠</div><div class="empty-title">选择订单开始匹配</div><div class="empty-desc">选择一个待匹配订单，系统将根据距离、科目、价格筛选合适的学生</div></div>';
    return;
  }
  var order = allOrders.find(function(o) { return o._id === orderId; });
  if (!order) { showToast('未找到订单', '', 'error'); return; }

  try {
    var sRes = await db.collection('users').where({ role: 'student' }).limit(100).get();
    var students = sRes.data || [];
    // Calculate match score for each student
    var matched = students.map(function(s) {
      var score = 0;
      var reasons = [];
      // Subject match (40%)
      if (s.teach_subjects && s.teach_subjects.indexOf(order.subject) !== -1) { score += 40; reasons.push('科目匹配'); }
      // Grade match (20%)
      if (s.teach_grades && s.teach_grades.indexOf(order.grade) !== -1) { score += 20; reasons.push('年级匹配'); }
      // Price match (25%)
      if (s.min_price && s.min_price <= order.price_max && s.min_price >= order.price_min - 50) { score += 25; reasons.push('价格匹配'); }
      else if (s.min_price && s.min_price <= order.price_max) { score += 10; reasons.push('价格可接受'); }
      // Distance bonus (15%) - estimated based on address text match
      if (s.address && order.address_detail && (s.address.includes(order.address_detail.substring(0, 2)) || order.address_detail.includes(s.address.substring(0, 2)))) { score += 15; reasons.push('距离较近'); }
      return { student: s, score: score, reasons: reasons };
    });
    matched.sort(function(a, b) { return b.score - a.score; });
    matched = matched.slice(0, 20);

    document.getElementById('matchContent').innerHTML =
      '<div class="match-header">' +
        '<div class="order-detail-card">' +
          '<div class="order-id">' + (order.orderNumber ? '#' + order.orderNumber + ' · ' : '') + '发布于 ' + formatTime(order.createTime) + '</div>' +
          '<div class="order-title">' + escHtml(order.subject) + ' · ' + escHtml(order.grade) + '</div>' +
          '<div class="order-meta">' +
            '<div class="meta-item"><i class="fas fa-map-marker-alt"></i>' + escHtml(order.address_detail || order.address || '') + '</div>' +
            '<div class="meta-item"><i class="fas fa-yen-sign"></i>¥' + order.price_min + '~' + order.price_max + '/h</div>' +
            '<div class="meta-item"><i class="fas fa-clock"></i>' + (order.frequency || '') + ' · ' + (order.duration || '') + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="match-stats">' +
          '<div class="match-stat-item"><div class="match-stat-value">' + matched.length + '</div><div class="match-stat-label">匹配学生数</div></div>' +
          '<div class="match-stat-item"><div class="match-stat-value" style="color:var(--green);">' + (matched.length > 0 ? matched[0].score + '%' : '--') + '</div><div class="match-stat-label">最高匹配度</div></div>' +
          '<div class="match-stat-item"><div class="match-stat-value" style="color:var(--purple);">' + (matched.length > 0 ? Math.round(matched.reduce(function(s, m) { return s + m.score; }, 0) / matched.length) + '%' : '--') + '</div><div class="match-stat-label">平均匹配度</div></div>' +
        '</div>' +
      '</div>' +
      '<div class="tutor-grid" id="matchTutorGrid">' + matched.map(function(m) {
        var color = m.score >= 80 ? 'var(--green)' : m.score >= 50 ? 'var(--orange)' : 'var(--red)';
        return '<div class="tutor-card">' +
          '<div class="match-score"><div class="score-value" style="color:' + color + ';">' + m.score + '%</div><div class="score-label">综合匹配</div></div>' +
          '<div class="tutor-top">' +
            '<div class="tutor-avatar"><i class="fas fa-user"></i></div>' +
            '<div class="tutor-info">' +
              '<div class="tutor-name">' + escHtml(m.student.nickname || '未命名') + '</div>' +
              '<div class="tutor-school">' + escHtml(m.student.school || '') + '</div>' +
              '<div class="tutor-tags">' + m.reasons.map(function(r) { return '<span class="tag tag-blue">' + r + '</span>'; }).join('') + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="tutor-specs">' +
            '<div class="spec-item"><div class="spec-label">期望薪资</div><div class="spec-value">' + (m.student.min_price ? '¥' + m.student.min_price + '/h' : '未设置') + '</div></div>' +
            '<div class="spec-item"><div class="spec-label">可教科目</div><div class="spec-value">' + (m.student.teach_subjects ? m.student.teach_subjects.join('、') : '未设置') + '</div></div>' +
          '</div>' +
          '<div class="score-bar"><div class="score-bar-label"><span>匹配度</span><span>' + (m.score >= 80 ? '优秀' : m.score >= 50 ? '良好' : '一般') + '</span></div><div class="score-bar-track"><div class="score-bar-fill" style="width:' + m.score + '%;background:' + (m.score >= 80 ? 'linear-gradient(90deg, var(--green), #34d399)' : m.score >= 50 ? 'linear-gradient(90deg, var(--orange), #fbbf24)' : 'linear-gradient(90deg, var(--red), #f87171)') + ';"></div></div></div>' +
          '<div class="tutor-actions">' +
            '<button class="btn btn-primary btn-sm" style="flex:1;"><i class="fas fa-paper-plane"></i>邀请</button>' +
            '<button class="btn btn-secondary btn-sm" style="flex:1;"><i class="fas fa-eye"></i>详情</button>' +
          '</div>' +
        '</div>';
      }).join('') + '</div>';
  } catch (e) { console.error('匹配失败:', e); showToast('加载失败', '', 'error'); }
}

// ================================================================
//  Library (教员库)
// ================================================================

async function loadLibrary() {
  // Build filter checkboxes
  var subjects = ['数学','英语','语文','物理','化学','生物','政治','历史','地理','奥数','编程','科学'];
  document.getElementById('libSubjectFilters').innerHTML = subjects.map(function(s) {
    return '<label class="checkbox-item"><input type="checkbox" value="' + s + '" onchange="libFilters.subjects[\'' + s + '\'] = this.checked; loadLibrary();">' + s + '</label>';
  }).join('');
  var grades = ['小学一年级','小学二年级','小学三年级','小学四年级','小学五年级','小学六年级','初一','初二','初三','高一','高二','高三'];
  document.getElementById('libGradeFilters').innerHTML = grades.map(function(g) {
    return '<label class="checkbox-item"><input type="checkbox" value="' + g + '" onchange="libFilters.grades[\'' + g + '\'] = this.checked; loadLibrary();">' + g + '</label>';
  }).join('');

  try {
    var res = await db.collection('users').where({ role: 'student' }).limit(100).get();
    allStudents = res.data || [];
  } catch (e) { allStudents = []; }

  var filtered = allStudents.filter(function(s) {
    // Subject filter
    var subjs = Object.keys(libFilters.subjects).filter(function(k) { return libFilters.subjects[k]; });
    if (subjs.length > 0 && (!s.teach_subjects || !subjs.some(function(sub) { return s.teach_subjects.indexOf(sub) !== -1; }))) return false;
    // Grade filter
    var grds = Object.keys(libFilters.grades).filter(function(k) { return libFilters.grades[k]; });
    if (grds.length > 0 && (!s.teach_grades || !grds.some(function(g) { return s.teach_grades.indexOf(g) !== -1; }))) return false;
    // Global search
    if (globalSearchTerm) {
      var str = (s.nickname || '') + (s.school || '') + (s.teach_subjects || []).join('') + (s.teach_grades || []).join('');
      if (!str.toLowerCase().includes(globalSearchTerm)) return false;
    }
    return true;
  });

  document.getElementById('libCount').textContent = '共找到 ' + filtered.length + ' 位教员';
  document.getElementById('libTutorGrid').innerHTML = filtered.length === 0 ? '<div class="empty-state"><div class="empty-icon">👤</div><div class="empty-title">暂无教员</div></div>' :
    filtered.map(function(s) {
      return '<div class="tutor-card">' +
        '<div class="tutor-top">' +
          '<div class="tutor-avatar"><i class="fas fa-user-graduate"></i></div>' +
          '<div class="tutor-info">' +
            '<div class="tutor-name">' + escHtml(s.nickname || '未命名') + '</div>' +
            '<div class="tutor-school">' + escHtml(s.school || '') + '</div>' +
            '<div class="tutor-tags">' + (s.teach_subjects || []).slice(0, 3).map(function(sub) { return '<span class="tag tag-blue">' + escHtml(sub) + '</span>'; }).join('') + '</div>' +
         '</div>' +
        '</div>' +
        '<div class="tutor-specs">' +
          '<div class="spec-item"><div class="spec-label">期望薪资</div><div class="spec-value">' + (s.min_price ? '¥' + s.min_price + '/h' : '未设置') + '</div></div>' +
          '<div class="spec-item"><div class="spec-label">可教年级</div><div class="spec-value">' + ((s.teach_grades || []).join('、') || '未设置') + '</div></div>' +
          '<div class="spec-item"><div class="spec-label">最大距离</div><div class="spec-value">' + (s.max_distance ? s.max_distance + 'km' : '不限') + '</div></div>' +
        '</div>' +
        '<div class="tutor-actions">' +
          '<button class="btn btn-secondary btn-sm" style="flex:1;"><i class="fas fa-eye"></i>查看</button>' +
        '</div>' +
      '</div>';
    }).join('');
}

// ================================================================
//  Messages (消息中心)
// ================================================================

async function loadMessages() {
  try {
    var res = await db.collection('intentions').orderBy('created_at', 'desc').limit(100).get();
    allIntentions = res.data || [];
  } catch (e) { allIntentions = []; }

  var convMap = {};
  allIntentions.forEach(function(item) {
    var key = item.order_id || 'unknown';
    if (!convMap[key]) {
      convMap[key] = {
        orderId: key,
        orderSubject: item.order_subject || item.subject || '未知',
        orderGrade: item.order_grade || item.grade || '',
        status: item.status || 'in_progress',
        students: [],
        lastMsg: '',
        lastTime: item.created_at,
        unread: 0
      };
    }
    // 去重：按 student_id
    var exists = convMap[key].students.some(function(s) { return s.id === item.student_id; });
    if (!exists) {
      convMap[key].students.push({
        id: item._id,
        studentId: item.student_id,
        name: item.student_name || '学生',
        phone: item.student_phone || '',
        status: item.status
      });
    }
    if (item.created_at > convMap[key].lastTime) {
      convMap[key].lastTime = item.created_at;
      convMap[key].lastMsg = item.remark || '';
    }
    if (item.status === 'in_progress') convMap[key].unread++;
  });

  var convs = Object.values(convMap);
  document.getElementById('navBadgeMsgs').textContent = convs.length || '0';

  document.getElementById('msgList').innerHTML = convs.length === 0
    ? '<div class="empty-state"><div class="empty-icon">💬</div><div class="empty-title">暂无消息</div><div class="empty-desc">学生接单后，意向消息将显示在这里</div></div>'
    : convs.map(function(c, i) {
      return '<div class="msg-item ' + (i === 0 ? 'active' : '') + '" onclick="showConversation(\'' + c.orderId + '\')" data-order-id="' + c.orderId + '">' +
        '<div class="msg-avatar"><i class="fas fa-user-graduate"></i></div>' +
        '<div class="msg-content">' +
          '<div class="msg-name">' + escHtml(c.orderSubject) + (c.orderGrade ? ' · ' + escHtml(c.orderGrade) : '') + '<span class="msg-time">' + formatTime(c.lastTime) + '</span></div>' +
          '<div class="msg-preview">' + c.students.length + '位学生表达了意向 · ' + escHtml(c.lastMsg || '暂无消息').substring(0, 30) + '</div>' +
          (c.unread > 0 ? '<span class="msg-unread">' + c.unread + '新</span>' : '') +
        '</div>' +
      '</div>';
    }).join('');

  updateNavBadges();
}

function showConversation(orderId) {
  var convMap = {};
  allIntentions.forEach(function(item) {
    var key = item.order_id || 'unknown';
    if (!convMap[key]) {
      convMap[key] = {
        students: [],
        msgs: [],
        orderSubject: item.order_subject || item.subject || '',
        orderGrade: item.order_grade || item.grade || '',
        status: item.status || 'in_progress'
      };
    }
    // 去重 student
    var dup = convMap[key].students.some(function(s) { return s.studentId === item.student_id; });
    if (!dup) {
      convMap[key].students.push({
        studentId: item.student_id,
        name: item.student_name || '学生',
        phone: item.student_phone || ''
      });
    }
    convMap[key].msgs.push({
      name: item.student_name || '学生',
      text: item.remark || '表达了意向',
      time: formatTime(item.created_at)
    });
  });

  var c = convMap[orderId];
  if (!c) return;

  // Highlight active item in sidebar
  document.querySelectorAll('.msg-item').forEach(function(el) { el.classList.remove('active'); });
  var activeItem = document.querySelector('.msg-item[data-order-id="' + orderId + '"]');
  if (activeItem) activeItem.classList.add('active');

  var statusLabelMap = { recruiting: '招募中', in_progress: '进行中', completed: '已完成', cancelled: '已取消' };
  var currentStatus = c.status || 'in_progress';

  document.getElementById('msgWindow').innerHTML =
    '<div class="msg-header">' +
      '<div style="font-weight:600;">' + escHtml(c.orderSubject) + (c.orderGrade ? ' · ' + escHtml(c.orderGrade) : '') + '</div>' +
      '<span class="status ' + statusClass(currentStatus) + '" style="margin-left:auto;"><span class="status-dot"></span>' + (statusLabelMap[currentStatus] || currentStatus) + '</span>' +
    '</div>' +
    '<div class="msg-body">' +
      // 意向学生列表
      '<div style="background:#fff;border-radius:var(--radius);padding:12px;margin-bottom:10px;border:1px solid var(--slate-100);">' +
        '<div style="font-size:12px;font-weight:600;color:var(--slate-500);margin-bottom:8px;">📋 已报名学生（' + c.students.length + '人）</div>' +
        c.students.map(function(s) {
          return '<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--slate-50);">' +
            '<div><span style="font-weight:600;font-size:13px;">' + escHtml(s.name) + '</span>' +
            (s.phone ? ' <span style="font-size:11px;color:var(--slate-400);">📱 ' + escHtml(s.phone) + '</span>' : '') +
            '</div>' +
            '<div style="display:flex;gap:4px;">' +
              '<button class="btn btn-sm btn-primary" onclick="updateIntentionStatus(\'' + s.studentId + '\',\'' + orderId + '\',\'completed\')" style="font-size:10px;">✅ 出单</button>' +
              '<button class="btn btn-sm btn-secondary" onclick="updateIntentionStatus(\'' + s.studentId + '\',\'' + orderId + '\',\'cancelled\')" style="font-size:10px;">❌ 放弃</button>' +
            '</div>' +
          '</div>';
        }).join('') +
      '</div>' +
      // 操作记录
      '<div style="font-size:12px;font-weight:600;color:var(--slate-500);margin-bottom:6px;">📝 操作记录</div>' +
      c.msgs.map(function(m) {
        return '<div class="chat-bubble received"><strong>' + escHtml(m.name) + '</strong> · <span style="font-size:10px;color:var(--slate-400);">' + m.time + '</span><br>' + escHtml(m.text) + '</div>';
      }).join('') +
    '</div>' +
    '<div class="msg-input">' +
      '<input type="text" id="msgReplyInput" placeholder="回复学生（短信通知功能接入选配）..." disabled />' +
      '<button class="btn btn-primary btn-sm" disabled>发送</button>' +
    '</div>';
}

/**
 * 从消息中心更新订单状态（中介确认出单/放弃学生）
 */
async function updateIntentionStatus(studentId, orderId, newStatus) {
  try {
    // 更新 intentions 记录状态
    var intentions = allIntentions.filter(function(item) {
      return item.order_id === orderId && item.student_id === studentId;
    });

    var updatePromises = intentions.map(function(item) {
      return db.collection('intentions').doc(item._id).update({
        data: { status: newStatus, updated_at: new Date() }
      });
    });

    // 同时更新对应订单状态
    if (newStatus === 'completed') {
      updatePromises.push(
        db.collection('orders').doc(orderId).update({
          data: { status: 'completed', updated_at: new Date() }
        })
      );
    }

    await Promise.all(updatePromises);

    // 更新本地数据
    allIntentions.forEach(function(item) {
      if (item.order_id === orderId && item.student_id === studentId) {
        item.status = newStatus;
      }
    });

    showToast(newStatus === 'completed' ? '已标记为出单' : '已取消该学生意向', '', '');
    showConversation(orderId);
    loadOrders();
  } catch (err) {
    console.error('更新意向状态失败:', err);
    showToast('操作失败', '', 'error');
  }
}

// ================================================================
//  Settings (系统设置)
// ================================================================

function loadSettings() {
  var ls = auth.getLoginState();
  document.getElementById('sUid').value = (ls?.user?.uid) || '未登录';
  document.getElementById('sEnvId').value = ENV_ID;

  // Settings sub-nav
  document.querySelectorAll('.settings-nav-item').forEach(function(item) {
    item.onclick = function() {
      document.querySelectorAll('.settings-nav-item').forEach(function(i) { i.classList.remove('active'); });
      document.querySelectorAll('.settings-section').forEach(function(s) { s.classList.remove('active'); });
      this.classList.add('active');
      var sec = document.getElementById('sec-' + this.dataset.section);
      if (sec) sec.classList.add('active');
    };
  });
}

function updateWeightDisplay() {
  ['Distance','Price','Subject','Grade'].forEach(function(k) {
    var el = document.getElementById('sl' + k);
    var label = document.getElementById('wt' + k);
    if (el && label) label.textContent = el.value + '%';
  });
}

// ================================================================
//  Helpers
// ================================================================

async function getCurrentUser() {
  try {
    var ls = await auth.getLoginState();
    if (!ls) return null;
    var res = await db.collection('users').where({ _openid: ls.user.uid }).limit(1).get();
    return res.data && res.data.length > 0 ? res.data[0] : null;
  } catch (e) { return null; }
}

function updateNavBadges() {
  var pending = allOrders.filter(function(o) { return o.status === 'recruiting'; }).length;
  document.getElementById('navBadgeOrders').textContent = pending || '0';
}

// ---- Logout ----
async function handleLogout() { location.reload(); }

// ---- Init ----
(function init() {
  // Filter click handler
  document.addEventListener('click', function(e) {
    if (e.target.classList.contains('filter-chip') && !e.target.closest('#orderFilters')) {
      var bar = e.target.closest('.filter-bar');
      if (bar) { bar.querySelectorAll('.filter-chip').forEach(function(c) { c.classList.remove('active'); }); e.target.classList.add('active'); }
    }
  });

  // Sidebar nav
  document.querySelectorAll('.nav-item').forEach(function(item) {
    item.addEventListener('click', function() {
      var page = this.dataset.page;
      if (page) navigateTo(page);
    });
  });

  // Settings nav
  document.querySelectorAll('.settings-nav-item').forEach(function(item) {
    item.addEventListener('click', function() {
      document.querySelectorAll('.settings-nav-item').forEach(function(i) { i.classList.remove('active'); });
      document.querySelectorAll('.settings-section').forEach(function(s) { s.classList.remove('active'); });
      this.classList.add('active');
      var sec = document.getElementById('sec-' + this.dataset.section);
      if (sec) sec.classList.add('active');
    });
  });

  // Close modals on Escape
  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') { closeDetail(); closeEdit(); }
  });
  document.getElementById('editOverlay').addEventListener('click', function(e) { if (e.target === this) closeEdit(); });
  document.getElementById('detailOverlay').addEventListener('click', function(e) { if (e.target === this) closeDetail(); });
  var mapOv = document.getElementById('mapOverlay');
  if (mapOv) mapOv.addEventListener('click', function(e) { if (e.target === this) closeMapModal(); });

  /* 全局调试工具：在 Console 运行 paipaiDebug() 查看完整数据流 */
  window.paipaiDebug = async function() {
    console.group('🔍 EduMatch数据诊断');
    console.log('currentPage:', currentPage);
    console.log('allOrders.length:', allOrders.length);
    console.log('_pendingOrders keys:', Object.keys(_pendingOrders));
    console.log('orderViewMode:', orderViewMode);
    console.log('orderFilterStatus:', orderFilterStatus);
    console.log('auth loginState:', await auth.getLoginState().catch(function(e) { return e.message; }));
    console.log('env:', ENV_ID);
    console.log('--- 直接查库 ---');
    try {
      var res = await db.collection('orders').limit(100).get();
      console.log('DB orders raw count:', (res.data || []).length);
      (res.data || []).forEach(function(o, i) {
        console.log('  [' + i + '] _id=' + o._id + ' status=' + o.status + ' subject=' + o.subject + ' createTime=' + o.createTime);
      });
    } catch (e) { console.error('DB查询失败:', e); }
    console.log('--- DOM 状态 ---');
    console.log('#page-orders.active:', document.getElementById('page-orders')?.classList.contains('active'));
    console.log('#orderViewKanban display:', document.getElementById('orderViewKanban')?.style.display);
    console.log('#orderViewTable display:', document.getElementById('orderViewTable')?.style.display);
    console.log('#colRecruiting innerHTML length:', (document.getElementById('colRecruiting')?.innerHTML || '').length);
    console.log('#orderTableBody innerHTML length:', (document.getElementById('orderTableBody')?.innerHTML || '').length);
    console.groupEnd();
    return '诊断完成，请截图以上输出发给我';
  };

  // Initialize
  initCloudBase().then(function() {
    navigateTo('dashboard');
  }).catch(function(e) {
    console.error('初始化失败:', e);
    var msg = '无法连接到云开发';
    if (e.message) {
      if (e.message.indexOf('ENV') !== -1 || e.message.indexOf('env') !== -1) msg = '环境ID配置错误';
      else if (e.message.indexOf('domain') !== -1 || e.message.indexOf('CORS') !== -1) msg = '请将当前域名加入云开发Web安全域名';
    }
    document.querySelector('.content').innerHTML =
      '<div class="empty-state" style="padding:120px 20px;"><div class="empty-icon">⚠️</div><div class="empty-title">连接失败</div><div class="empty-desc">' + msg + '</div><button class="btn btn-primary" onclick="location.reload()" style="margin-top:16px;">刷新页面</button></div>';
  });
})();
