/* layout.js — 路由守卫、员工端外壳（底部导航）、管理端外壳（左侧导航） */
(function (global) {
  'use strict';

  var PAGES = {
    'login': { title: '登录', role: 'guest', shell: 'none' },
    'admin-login': { title: '管理端登录', role: 'guest', shell: 'none' },
    'register': { title: '入职登记', role: 'guest', shell: 'none' },
    'pending': { title: '资料审核', role: 'staff', shell: 'staff', hideNav: true },
    'profile': { title: '主页', role: 'staff', shell: 'staff', active: 'profile' },
    'approval-center': { title: '审批中心', role: 'super', shell: 'staff', active: 'profile' },
    'salary': { title: '我的薪资', role: 'staff', shell: 'staff', active: 'profile' },
    'attendance': { title: '我的考勤', role: 'staff', shell: 'staff', active: 'profile' },
    'score': { title: '我的量化分', role: 'staff', shell: 'staff', active: 'profile' },
    'leave': { title: '排休申请', role: 'staff', shell: 'staff', active: 'leave' },
    'expiry': { title: '效期管理', role: 'staff', shell: 'staff', active: 'tasks' },
    'expiry-print': { title: '效期打印', role: 'staff', shell: 'staff', active: 'tasks' },
    'inventory': { title: '月底盘点', role: 'staff', shell: 'staff', active: 'tasks' },
    'inventory-preview': { title: '盘点预览', role: 'staff', shell: 'staff', active: 'tasks' },
    'goods-loss': { title: '货损货赔', role: 'staff', shell: 'staff', active: 'profile' },
    'dorm-manage': { title: '宿舍管理', role: 'staff', shell: 'staff', active: 'profile' },
    'dorm': { title: '水电费公示', role: 'staff', shell: 'staff', active: 'profile' },
    'food-safety': { title: '食安档案', role: 'staff', shell: 'staff', active: 'profile' },
    'new-learn': { title: '上新学习', role: 'staff', shell: 'staff', active: 'profile' },
    'raise-apply': { title: '涨薪申请', role: 'staff', shell: 'staff', active: 'profile' },
    'fs-ice': { title: '制冰机消毒记录', role: 'staff', shell: 'staff', active: 'profile', parent: 'food-safety.html' },
    'fs-oil': { title: '测油换油记录', role: 'staff', shell: 'staff', active: 'profile', parent: 'food-safety.html' },
    'fs-filter': { title: '滤芯更换记录', role: 'staff', shell: 'staff', active: 'profile', parent: 'food-safety.html' },
    'fs-sample': { title: '产品留样记录', role: 'staff', shell: 'staff', active: 'profile', parent: 'food-safety.html' },
    'fs-additive': { title: '食品添加剂使用记录', role: 'staff', shell: 'staff', active: 'profile', parent: 'food-safety.html' },
    'fs-health': { title: '员工健康证公示', role: 'staff', shell: 'staff', active: 'profile', parent: 'food-safety.html' },
    'schedule': { title: '我的日程', role: 'staff', shell: 'staff', active: 'profile' },
    'overdue-tasks': { title: '逾期任务', role: 'staff', shell: 'staff', active: 'tasks' },
    'notices': { title: '通知', role: 'staff', shell: 'staff', active: 'notices' },
    'messages': { title: '信息通知', role: 'staff', shell: 'staff', active: 'profile' },
    'reimburse': { title: '我的报销', role: 'staff', shell: 'staff', active: 'profile' },
    'account': { title: '我的', role: 'staff', shell: 'staff', active: 'account' },
    'profile-edit': { title: '信息修改', role: 'staff', shell: 'staff', active: 'account', parent: 'account.html' },
    'certificates': { title: '我的证书', role: 'staff', shell: 'staff', active: 'account', parent: 'account.html' },
    'contacts': { title: '门店人员', role: 'staff', shell: 'staff', active: 'profile' },
    'user-profile': { title: '用户主页', role: 'staff', shell: 'staff', active: 'profile' },
    'tasks': { title: '我的任务', role: 'staff', shell: 'staff', active: 'tasks' },
    'ops': { title: '运营通待办任务', role: 'staff', shell: 'staff', active: 'profile', parent: 'profile.html' },
    'ops-report': { title: '诊断周报', role: 'admin', shell: 'staff', active: 'profile', parent: 'profile.html' },
    'orders': { title: '门店订单', role: 'staff', shell: 'staff', active: 'profile', parent: 'profile.html' },
    'features': { title: '全部功能', role: 'staff', shell: 'staff', active: 'profile', parent: 'profile.html' },
    'shift-board': { title: '排班表', role: 'super', shell: 'staff', hideNav: true },
    'completed-tasks': { title: '已完成任务', role: 'staff', shell: 'staff', active: 'tasks' },
    'admin-dashboard': { title: '工作台', role: 'admin', shell: 'admin', active: 'admin-dashboard' },
    'admin-staff': { title: '员工档案', role: 'admin', shell: 'admin', active: 'admin-staff' },
    'admin-health-verify': { title: '健康证核验', role: 'super', shell: 'admin', active: 'admin-health-verify' },
    'admin-staff-detail': { title: '档案详情', role: 'admin', shell: 'admin', active: 'admin-staff' },
    'admin-salary': { title: '薪资管理', role: 'admin', shell: 'admin', active: 'admin-salary' },
    'admin-score': { title: '量化分管理', role: 'admin', shell: 'admin', active: 'admin-score' },
    'admin-leave': { title: '排休审批', role: 'admin', shell: 'admin', active: 'admin-leave' },
    'admin-attendance': { title: '考勤与月休台账', role: 'admin', shell: 'admin', active: 'admin-attendance' },
    'admin-tasks': { title: '任务管理', role: 'admin', shell: 'admin', active: 'admin-tasks' },
    'admin-reimburse': { title: '报销管理', role: 'super', shell: 'admin', active: 'admin-reimburse' },
    'admin-settings': { title: '系统设置', role: 'super', shell: 'admin', active: 'admin-settings' },
    'admin-broadcast': { title: '播报设置', role: 'super', shell: 'admin', active: 'admin-broadcast' },
    'admin-expiry': { title: '效期配置', role: 'super', shell: 'admin', active: 'admin-expiry' },
    'admin-dorm': { title: '宿舍水电', role: 'super', shell: 'admin', active: 'admin-dorm' },
    'admin-approvals': { title: '审批中心', role: 'admin', shell: 'admin', active: 'admin-approvals' },
    'admin-more': { title: '管理', role: 'admin', shell: 'admin', active: 'admin-more' },
    'admin-notices': { title: '通知管理', role: 'admin', shell: 'admin', active: 'admin-notices' },
    'admin-orders': { title: '门店订单', role: 'admin', shell: 'admin', active: 'admin-orders' },
    'admin-order-detail': { title: '订单详情', role: 'admin', shell: 'admin', active: 'admin-orders', parent: 'admin-orders.html' },
    'admin-meals': { title: '出餐记录', role: 'admin', shell: 'admin', active: 'admin-meals' },
    'admin-order-sync': { title: '门店助手', role: 'super', shell: 'admin', active: 'admin-order-sync' },
    'admin-hr-sync': { title: 'HR 同步', role: 'super', shell: 'admin', active: 'admin-hr-sync' },
    'admin-ops-sync': { title: '运营通', role: 'super', shell: 'admin', active: 'admin-ops-sync' },
    'admin-feishu': { title: '飞书推送', role: 'super', shell: 'admin', active: 'admin-feishu' },
    'admin-feie': { title: '飞鹅配置', role: 'super', shell: 'admin', active: 'admin-feie' },
    'cashier-expiry': { title: '门店收银端', role: 'guest', shell: 'none' },
    'cashier-orders': { title: '收银端 · 门店订单', role: 'guest', shell: 'none', parent: 'cashier-expiry.html' }
  };

  /* 一级页：保留底栏、不显示返回；效期已并入任务页，不再作为一级页 */
  var PRIMARY_PAGES = { 'profile': true, 'tasks': true, 'leave': true, 'account': true };

  var Layout = {};

  Layout.meta = function (page) { return PAGES[page] || { title: '页面', role: 'staff', shell: 'staff' }; };

  Layout.isPrimaryPage = function (page) { return !!PRIMARY_PAGES[page]; };

  /* 二级页兜底返回：按所属一级页归位 */
  Layout.fallbackFor = function (page) {
    var meta = PAGES[page];
    if (!meta) return 'profile.html';
    if (meta.parent) return meta.parent;
    if (meta.active === 'tasks') return 'tasks.html';
    if (meta.active === 'leave') return 'leave.html';
    return 'profile.html';
  };

  /* 优先回退历史；无同源历史（直接打开/刷新/来自登录页）时回到所属一级页 */
  Layout.goBack = function (fallback) {
    var fb = fallback || 'profile.html';
    var ref = document.referrer || '';
    var sameOrigin = false;
    var refPath = '';
    try {
      if (ref) {
        var u = new URL(ref, location.href);
        sameOrigin = u.origin === location.origin;
        refPath = u.pathname.split('/').pop() || '';
      }
    } catch (e) { sameOrigin = false; }
    var fromAuth = /^(login|admin-login|register|pending)\.html$/.test(refPath);
    if (sameOrigin && !fromAuth && window.history.length > 1) {
      window.history.back();
      return;
    }
    location.replace(fb);
  };

  Layout.guard = function (page) {
    var meta = Layout.meta(page);
    var ses = Auth.current();

    if (meta.role === 'guest') {
      if ((page === 'login' || page === 'admin-login') && ses && location.search.indexOf('stay=1') < 0) {
        location.replace(Auth.home());
        return { ok: false, redirected: true };
      }
      return { ok: true, session: ses, meta: meta };
    }
    if (!ses) {
      location.replace(Auth.loginPage() + '?next=' + encodeURIComponent(page));
      return { ok: false, redirected: true };
    }
    var staff = Store.getStaff(ses.staffId);
    if ((meta.role === 'admin' || meta.role === 'super') && ses.role !== 'admin' && ses.role !== 'superadmin') {
      return { ok: false, denied: 'role', session: ses, meta: meta };
    }
    if (meta.role === 'super' && ses.role !== 'superadmin') {
      return { ok: false, denied: 'super', session: ses, meta: meta };
    }
    if (meta.role === 'staff' && ses.role === 'staff') {
      if (staff && (staff.status === 'resigned' || staff.status === 'disabled')) {
        return { ok: false, denied: 'disabled', session: ses, meta: meta, staff: staff };
      }
      if (staff && staff.status === 'pending' && ['profile', 'pending'].indexOf(page) < 0) {
        location.replace('pending.html');
        return { ok: false, redirected: true };
      }
    }
    return { ok: true, session: ses, meta: meta, staff: staff };
  };

  function navTo(page) { location.href = page + '.html'; }

  Layout.renderDenied = function (root, type, staff) {
    root.innerHTML = '';
    var wrap = U.el('div', { class: 'center-page' });
    var box = U.el('div', { class: 'state-box' }, [
      U.el('div', { class: 'state-icon danger', html: UI.icon('shield', 30) }),
      U.el('h3', { class: 'state-title', text: type === 'disabled' ? '账号已停用' : '无访问权限' }),
      U.el('p', {
        class: 'state-desc',
        text: type === 'super' ? '该页面仅店长（超级管理员）可访问。'
          : type === 'disabled' ? '账号已停用，如需查询历史薪资请联系店长。'
            : '该页面仅店长与门店管理组可访问。'
      })
    ]);
    if (staff && type === 'disabled') {
      box.appendChild(U.el('button', {
        class: 'btn btn-ghost', type: 'button', text: '退出登录',
        onclick: function () { var to = Auth.loginPage(); api.logout().then(function () { location.replace(to); }); }
      }));
    } else {
      box.appendChild(U.el('button', {
        class: 'btn btn-primary', type: 'button', text: '返回工作台',
        onclick: function () { location.href = Auth.isAdmin() ? 'admin-dashboard.html' : Auth.home(); }
      }));
    }
    wrap.appendChild(box);
    root.appendChild(wrap);
  };

  function storeBrand(compact) {
    return U.el('div', { class: 'brand' + (compact ? ' compact' : '') }, [
      U.el('div', { class: 'brand-mark', text: '塔' }),
      compact ? null : U.el('div', { class: 'brand-text' }, [
        U.el('strong', { text: '塔斯汀' }),
        U.el('span', { text: '门店人员管理系统' })
      ])
    ]);
  }

  function heroChips(list) {
    var box = U.el('div', { class: 'hero-chips' });
    (list || []).forEach(function (txt) {
      if (!txt) return;
      box.appendChild(U.el('span', { class: 'hero-chip', text: txt }));
    });
    box.style.display = box.children.length ? '' : 'none';
    return box;
  }

  function heroStats(list) {
    var box = U.el('div', { class: 'hero-stats' });
    (list || []).forEach(function (item) {
      box.appendChild(U.el('div', { class: 'hero-stat' }, [
        U.el('strong', { text: String(item.value === null || item.value === undefined ? '—' : item.value) }),
        U.el('span', { text: item.label || '' })
      ]));
    });
    box.style.display = box.children.length ? '' : 'none';
    return box;
  }

  /* 主页数据返回后更新头图信息，避免二次重建外壳 */
  Layout.updateHero = function (opts) {
    opts = opts || {};
    var head = document.querySelector('.staff-app > .topbar');
    if (!head) return;
    if (opts.subtitle !== undefined) {
      var sub = head.querySelector('.topbar-sub');
      if (sub) sub.textContent = opts.subtitle || '';
    }
    if (opts.chips) {
      var oldChips = head.querySelector('.hero-chips');
      var newChips = heroChips(opts.chips);
      if (oldChips) head.replaceChild(newChips, oldChips);
      else {
        var titleEl = head.querySelector('.topbar-title');
        if (titleEl) head.insertBefore(newChips, titleEl);
        else head.appendChild(newChips);
      }
    }
    if (opts.stats) {
      var oldStats = head.querySelector('.hero-stats');
      var newStats = heroStats(opts.stats);
      if (oldStats) head.replaceChild(newStats, oldStats);
      else head.appendChild(newStats);
    }
  };

  Layout.staffShell = function (opts, content) {
    var root = document.getElementById('app');
    root.innerHTML = '';
    var ses = Auth.current();
    var staff = Store.getStaff(ses.staffId) || {};
    var page = document.body.getAttribute('data-page') || '';
    /* 一级页保留底栏且不显示返回；pending 属公开流程页，维持原样 */
    var isSecondary = !!(page && !PRIMARY_PAGES[page] && page !== 'pending');
    var hideNav = !!opts.hideNav || isSecondary;
    var showBack = !!opts.back || isSecondary;
    var backTarget = opts.back || Layout.fallbackFor(page);
    var app = U.el('div', { class: 'staff-app' + (hideNav ? ' no-bottom-nav' : '') });
    var storeName = api.storeInfo().shortName || '门店';
    var subtitle = opts.subtitle || (storeName + ' · ' + (U.empNoOf(staff) || '待审核'));

    var backBtn = showBack ? U.el('button', {
      class: 'icon-btn', type: 'button', 'aria-label': '返回',
      html: UI.icon('arrowLeft', 20),
      onclick: function () {
        if (page === 'pending') { location.href = backTarget; return; }
        Layout.goBack(backTarget);
      }
    }) : null;

    var head = U.el('header', { class: 'topbar' }, [
      U.el('img', {
        class: 'hero-logo', src: 'assets/img/brand-mark-mask.png',
        alt: '', 'aria-hidden': 'true'
      }),
      U.el('div', { class: 'hero-top' }, [
        U.el('div', { class: 'topbar-left hero-store-row' }, [
          backBtn,
          U.el('span', {
            class: 'store-pill',
            html: UI.icon('store', 15) + '<span class="store-pill-name"></span>' + UI.icon('chevronDown', 14)
          })
        ]),
        (function () {
          var msgDot = U.el('span', { class: 'msg-dot', style: { display: 'none' } });
          msgDot.setAttribute('data-msg-dot', '');
          var msgBtn = U.el('button', {
            class: 'icon-btn msg-icon-btn', type: 'button', 'aria-label': '信箱',
            onclick: function () { location.href = 'messages.html'; }
          }, [U.el('span', { html: UI.icon('mail', 20) }), msgDot]);
          var themeBtn = U.el('button', {
            class: 'icon-btn theme-toggle-btn', type: 'button',
            'data-theme-toggle': '', 'aria-label': '外观：跟随系统',
            title: '外观：跟随系统 (点击切换)',
            onclick: function () { if (global.Theme) global.Theme.cycle(); }
          }, [U.el('span', { 'data-theme-glyph': '', html: global.Theme ? global.Theme.icon() : '' })]);
          var avatarBtn = U.el('button', {
            class: 'avatar-btn', type: 'button', 'aria-label': '账号',
            onclick: function () { openAccountSheet(staff); }
          }, [UI.userAvatar(staff.name || ses.name, staff.avatar, 'avatar-sm')]);
          return U.el('div', { class: 'topbar-actions' }, [msgBtn, themeBtn, avatarBtn]);
        })()
      ]),
      heroChips(opts.chips),
      U.el('h1', { class: 'topbar-title', text: opts.title || '' }),
      U.el('p', { class: 'topbar-sub', text: subtitle }),
      heroStats(opts.stats)
    ]);
    head.querySelector('.store-pill-name').textContent = storeName;
    app.appendChild(head);
    if (global.Theme) global.Theme.sync();
    Layout.startMessageWatch();

    /* 公告只在首页内容层展示；其他页面不再插入全局通知轮播 */
    if (opts.hideBanner === false) {
      var bannerSlot = U.el('div', { class: 'birthday-slot' });
      app.appendChild(bannerSlot);
      renderBannerCarousel(bannerSlot);
    }

    var main = U.el('main', { class: 'staff-main' + (hideNav ? ' no-nav' : '') });
    if (content) main.appendChild(content);
    app.appendChild(main);

    /* 底栏只保留在一级页；二级页与待审核账号不显示 */
    if (!hideNav && staff.status !== 'pending') {
      app.appendChild(buildBottomNav(opts.active));
    }
    root.appendChild(app);
    return main;
  };

  /*
   * 顶部轮播：仅承载未读公告通知，每条未读通知各占一屏，按时间倒序。
   * 生日关怀横幅只在主页「导航卡片」上方展示，不再进入全站轮播。
   * 轮播按“数据 -> 屏数”重算：任一数据源稍后返回或发生变化都会重建
   * 轨道、圆点与定时器，不会在数据未就绪时把“单屏隐藏圆点”的判断固化下来。
   */
  var MAX_NOTICE_SLIDES = 5; /* 未读过多时最多逐条展示 5 条，其余收进“查看全部”屏，避免无限增屏 */
  var banner = {
    slot: null,
    notices: null,
    sig: '',
    destroy: null,
    seq: 0,
    noticeSeq: 0,
    retries: 0,
    retryTimer: null,
    idx: 0
  };

  function renderBannerCarousel(slot) {
    banner.slot = slot;
    banner.notices = null;
    banner.sig = '';
    banner.idx = 0;
    banner.seq += 1;
    banner.retries = 0;
    if (banner.destroy) { banner.destroy(); banner.destroy = null; }
    slot.innerHTML = '';
    U.defer(loadBannerData);
  }

  function clearBannerRetry() {
    if (banner.retryTimer) { clearTimeout(banner.retryTimer); banner.retryTimer = null; }
  }

  function loadBannerData() {
    var slot = banner.slot;
    if (!slot) return;
    clearBannerRetry();
    var seq = ++banner.seq;
    var nseq = banner.noticeSeq;
    /* 轮播只需要最新未读：按页取前 5 条，避免无分页时把全部公告正文拉回 */
    api.noticeList('', 1, 5).then(function (r) {
      if (!banner.slot || banner.slot !== slot || seq !== banner.seq || nseq !== banner.noticeSeq) return;
      banner.notices = (r && r.list) || [];
      paintBanner();
      banner.retries = 0;
    }).catch(function () {
      if (!banner.slot || banner.slot !== slot || seq !== banner.seq) return;
      /* 接口未就绪（如登录态/网络抖动）时最多重试 3 次，避免一直停留在空白 */
      if (banner.retries < 3) {
        banner.retries += 1;
        clearBannerRetry();
        banner.retryTimer = setTimeout(function () {
          banner.retryTimer = null;
          if (banner.slot) loadBannerData();
        }, 1500);
      }
    });
  }

  function pickUnreadNotices(list) {
    return (list || []).filter(function (n) { return !n.read; })
      .sort(function (a, b) {
        return String(b.publishedAt || b.createdAt).localeCompare(String(a.publishedAt || a.createdAt));
      });
  }

  function paintBanner() {
    var slot = banner.slot;
    if (!slot) return;

    var slides = [];
    var unread = pickUnreadNotices(banner.notices);
    var shown = unread.slice(0, MAX_NOTICE_SLIDES);
    shown.forEach(function (n) {
      slides.push({ sig: 'n:' + n.id, el: noticeSlide(n) });
    });
    var overflow = unread.length - shown.length;
    if (overflow > 0) {
      slides.push({ sig: 'm:' + overflow, el: moreSlide(overflow) });
    }

    var sig = slides.map(function (s) { return s.sig; }).join('|');
    /* 屏数/内容没变时保留现有轮播与定时器，避免每次刷新都重置 5 秒计时 */
    if (sig === banner.sig) return;
    banner.sig = sig;

    if (banner.destroy) { banner.destroy(); banner.destroy = null; }
    slot.innerHTML = '';
    if (!slides.length) {
      banner.idx = 0;
      return;
    }

    /* 正在浏览的屏被移除时钳制到新的最后一屏，避免停在空白位置 */
    var startIdx = Math.min(banner.idx, slides.length - 1);
    var built = buildBannerCarousel(slides.map(function (s) { return s.el; }), startIdx, function (i) {
      banner.idx = i;
    });
    banner.idx = startIdx;
    banner.destroy = built.destroy;
    slot.appendChild(built.el);
  }

  /* 页面拿到自己的通知数据后可回灌轮播（信箱页用同一份数据，避免重复请求导致的口径不一致） */
  Layout.refreshBanner = function (notices) {
    if (!banner.slot) return;
    if (notices && typeof notices.length === 'number') {
      /* 页面数据优先：作废更早发起、尚未返回的通知请求，避免旧数据覆盖新口径 */
      banner.noticeSeq += 1;
      banner.notices = notices;
      paintBanner();
      return;
    }
    loadBannerData();
  };

  /* 生日关怀横幅：仅在主页「导航卡片」上方挂载，无生日时不占位；可按 X 隐藏当天 */
  var BIRTHDAY_DISMISS_KEY = 'ts_birthday_banner_dismissed';

  function birthdaySignature(list) {
    var ses = Auth.current ? Auth.current() : null;
    var ids = list.map(function (x) {
      return String(x.id || x.staffId || x.displayName || x.name || '') + ':' + String(x.birthday || '');
    }).join(',');
    return U.today() + '|' + (ses && ses.staffId ? ses.staffId : '') + '|' + ids;
  }

  function birthdayBanner(list, onClose) {
    var multi = list.length > 1;
    var chips = U.el('div', { class: 'bb-chips' });
    list.forEach(function (x) {
      chips.appendChild(U.el('span', { class: 'bb-chip' }, [
        U.el('span', { class: 'bb-chip-name', text: x.displayName || x.name }),
        U.el('span', { class: 'bb-chip-date', text: String(x.birthday).slice(5).replace('-', '/') })
      ]));
    });
    var main = U.el('div', { class: 'bb-main' });
    if (multi) {
      main.appendChild(chips);
    } else {
      var only = list[0];
      main.appendChild(U.el('div', { class: 'bb-name-row' }, [
        U.el('span', { class: 'bb-name', text: only.displayName || only.name }),
        U.el('span', { class: 'bb-date', text: String(only.birthday).slice(5).replace('-', '/') })
      ]));
    }
    main.appendChild(U.el('div', { class: 'bb-title', text: '愿今天和往后的每一天，都有好心情' }));
    main.appendChild(U.el('div', { class: 'bb-text', text: '谢谢你把认真和温柔带进店里，生日快乐。' }));
    var closeBtn = U.el('button', {
      class: 'bb-close', type: 'button', title: '隐藏', 'aria-label': '隐藏生日提醒',
      html: UI.icon('x', 14)
    });
    closeBtn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (onClose) onClose();
    });
    return U.el('div', { class: 'birthday-banner ' + (multi ? 'multi' : 'single') }, [
      U.el('div', { class: 'bb-stamp-wrap' }, [
        U.el('span', { class: 'bb-stamp', html: UI.icon('cake', 20) }),
        U.el('span', { class: 'bb-perf' })
      ]),
      main,
      closeBtn,
      U.el('span', { class: 'bb-mark' })
    ]);
  }

  /* 内容层顶部的紧凑公告轮播（商品/食安等提醒），样式对应 v10 模板 */
  Layout.mountNoticeBar = function (slot, opts) {
    if (!slot) return;
    opts = opts || {};
    if (slot._noticeTimer) { clearInterval(slot._noticeTimer); slot._noticeTimer = null; }

    function render(list) {
      if (!list.length) {
        slot.style.display = 'none';
        return;
      }
      slot.style.display = '';
      slot.innerHTML = '';
      var idx = 0;
      var text = U.el('span', { class: 'notice-bar-text' });
      var badge = U.el('span', { class: 'notice-bar-badge', html: UI.icon('megaphone', 19) });
      var root = U.el('div', { class: 'notice-bar' }, [
        badge,
        text,
        U.el('span', { class: 'notice-bar-go', html: UI.icon('chevronRight', 16) })
      ]);

      function paint() {
        var n = list[idx] || {};
        var title = n.title || String(n.body || '').replace(/\s+/g, ' ').trim() || '门店公告';
        text.textContent = title;
        root.setAttribute('title', title);
      }

      function open() {
        var n = list[idx] || {};
        if (n.id) { openNoticeFromBanner(n.id); return; }
        location.href = opts.href || 'food-safety.html';
      }

      root.addEventListener('click', open);
      paint();
      slot.appendChild(root);
      if (list.length > 1) {
        slot._noticeTimer = setInterval(function () {
          idx = (idx + 1) % list.length;
          paint();
        }, 4500);
      }
    }

    U.defer(function () {
      var ses = Auth.current() || {};
      var key = 'notice.bar:' + (ses.accountId || ses.staffId || '');
      api.cached(key, 60000, function () { return api.noticeList('', 1, 5); }).then(function (r) {
        var all = (r && r.list) || [];
        var unread = pickUnreadNotices(all);
        /* 有未读：轮播未读公告；全部已读：只展示最新一条 */
        var list = unread.length
          ? unread.slice(0, 5)
          : all.slice().sort(function (a, b) {
            return String(b.publishedAt || b.createdAt).localeCompare(String(a.publishedAt || a.createdAt));
          }).slice(0, 1);
        render(list);
      }).catch(function () { render([]); });
    });
  };

  Layout.mountBirthdayBanner = function (slot) {
    if (!slot) return;
    slot.innerHTML = '';
    U.defer(function () {
      var ses = Auth.current() || {};
      var key = 'birthday:' + (ses.accountId || ses.staffId || '');
      api.cached(key, 60000, api.birthdayList).then(function (r) {
        var list = (r && r.list) || [];
        if (!list.length) return;
        var sig = birthdaySignature(list);
        try {
          if (window.localStorage && localStorage.getItem(BIRTHDAY_DISMISS_KEY) === sig) return;
        } catch (e) { /* 无痕模式等场景忽略 */ }
        slot.appendChild(birthdayBanner(list, function () {
          try {
            if (window.localStorage) localStorage.setItem(BIRTHDAY_DISMISS_KEY, sig);
          } catch (e) { /* 忽略 */ }
          slot.innerHTML = '';
        }));
      }).catch(function () {});
    });
  };

  function noticeSlide(n) {
    var summary = String(n.body || '').replace(/\s+/g, ' ').trim();
    if (summary.length > 48) summary = summary.slice(0, 48) + '…';
    return U.el('div', { class: 'banner-slide' }, [
      U.el('div', {
        class: 'banner-notice', role: 'button', tabindex: '0',
        onclick: function () { openNoticeFromBanner(n.id); },
        onkeydown: function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openNoticeFromBanner(n.id); }
        }
      }, [
        U.el('div', { class: 'bn-icon', html: UI.icon('bell', 18) }),
        U.el('div', { class: 'bn-body' }, [
          U.el('div', { class: 'bn-head' }, [
            U.el('div', { class: 'bn-title', text: n.title }),
            U.el('span', { class: 'bn-time', text: U.fmtTime(n.publishedAt || n.createdAt) })
          ]),
          U.el('div', { class: 'bn-text', text: summary })
        ])
      ])
    ]);
  }

  /* 未读超过逐条展示上限时的收口屏：进入信箱查看全部 */
  function moreSlide(count) {
    var goAll = function () { location.href = 'messages.html?view=notices'; };
    return U.el('div', { class: 'banner-slide' }, [
      U.el('div', {
        class: 'banner-notice', role: 'button', tabindex: '0',
        onclick: goAll,
        onkeydown: function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goAll(); }
        }
      }, [
        U.el('div', { class: 'bn-icon', html: UI.icon('bell', 18) }),
        U.el('div', { class: 'bn-body' }, [
          U.el('div', { class: 'bn-head' }, [
            U.el('div', { class: 'bn-title', text: '还有 ' + count + ' 条未读通知' })
          ]),
          U.el('div', { class: 'bn-text', text: '进入信箱查看全部通知' })
        ])
      ])
    ]);
  }

  function openNoticeFromBanner(id) {
    var go = function () { location.href = 'messages.html?notice=' + encodeURIComponent(id); };
    api.markNoticeRead(id).then(function () {
      Layout.invalidateUnread('notice');
      api.invalidate('notice.bar:');
      Layout.refreshNoticeUnread();
      go();
    }).catch(go);
  }

  function buildBannerCarousel(slides, startIdx, onIndex) {
    var track = U.el('div', { class: 'banner-track' });
    slides.forEach(function (s) { track.appendChild(s); });
    var wrap = U.el('div', { class: 'banner-carousel', 'aria-label': '顶部推荐' }, [track]);
    var idx = startIdx || 0;
    var timer = null;
    var paused = false;
    var startX = 0;
    var deltaX = 0;
    var swiping = false;
    var suppressClick = false;
    var dots = null;

    function go(i) {
      idx = (i + slides.length) % slides.length;
      track.style.transform = 'translateX(-' + (idx * 100) + '%)';
      if (dots) {
        [].slice.call(dots.children).forEach(function (d, j) {
          d.classList.toggle('active', j === idx);
        });
      }
      if (onIndex) onIndex(idx);
    }
    function stop() { if (timer) { clearInterval(timer); timer = null; } }
    function start() {
      stop();
      if (slides.length < 2) return;
      timer = setInterval(function () {
        if (!paused && !document.hidden) go(idx + 1);
      }, 5000);
    }

    /* 圆点容器始终保留：单屏与多屏切换时高度不变，避免轮播跳动 */
    dots = U.el('div', { class: 'banner-dots' });
    if (slides.length > 1) {
      slides.forEach(function (_, i) {
        dots.appendChild(U.el('button', {
          class: 'banner-dot' + (i === idx ? ' active' : ''), type: 'button',
          'aria-label': '第 ' + (i + 1) + ' 屏',
          onclick: function () { go(i); start(); }
        }));
      });
    }
    wrap.appendChild(dots);
    go(idx);

    if (slides.length > 1) {
      wrap.addEventListener('mouseenter', function () { paused = true; });
      wrap.addEventListener('mouseleave', function () { paused = false; start(); });
      track.style.touchAction = 'pan-y';
      track.addEventListener('touchstart', function (e) {
        paused = true;
        swiping = true;
        suppressClick = false;
        startX = e.touches[0].clientX;
        deltaX = 0;
      }, { passive: true });
      track.addEventListener('touchmove', function (e) {
        if (!swiping) return;
        deltaX = e.touches[0].clientX - startX;
      }, { passive: true });
      track.addEventListener('touchend', function () {
        if (!swiping) return;
        swiping = false;
        paused = false;
        if (Math.abs(deltaX) > 40) {
          suppressClick = true;
          if (deltaX > 40) go(idx - 1); else go(idx + 1);
          setTimeout(function () { suppressClick = false; }, 300);
        }
        start();
      });
      wrap.addEventListener('click', function (e) {
        if (suppressClick) { e.preventDefault(); e.stopPropagation(); }
      }, true);
      start();
    }
    return {
      el: wrap,
      destroy: function () {
        stop();
      }
    };
  }

  /* 兼职/小时工走排班，全职走排休 */
  function leaveNavLabel() {
    var ses = Auth.current && Auth.current();
    if (ses && ses.role === 'superadmin') return '排班';
    var s = (ses && ses.staffId && Store.getStaff) ? Store.getStaff(ses.staffId) : null;
    return (s && s.employmentType && s.employmentType !== '全职') ? '排班' : '排休';
  }

  var noticeUnread = 0;

  /* 通知未读并入右上角信箱角标（底栏不再承载通知入口） */
  Layout.setNoticeUnread = function (n) {
    var prev = noticeUnread;
    noticeUnread = Math.max(0, parseInt(n, 10) || 0);
    syncMailboxBadge();

    /*
     * 未读数变化（读完某条、收到新通知）时重算轮播屏数：
     * 已读的那屏消失、新增未读补屏，并保持当前浏览位置不落在空白处。
     */
    if (banner.slot && prev !== noticeUnread && banner.notices !== null) {
      loadBannerData();
    }
  };

  var unreadPromise = null;
  function unreadCacheKey(kind) {
    var ses = Auth.current() || {};
    return 'unread.' + kind + ':' + (ses.accountId || ses.staffId || '');
  }
  /* 标记已读后立即失效缓存，保证角标即时刷新 */
  Layout.invalidateUnread = function (kind) {
    api.invalidate('unread.' + (kind || '') + ':');
  };
  Layout.refreshNoticeUnread = function (cb) {
    if (!unreadPromise) {
      unreadPromise = api.cached(unreadCacheKey('notice'), 10000, api.noticeUnread).then(function (r) {
        Layout.setNoticeUnread(r ? r.unreadTotal : 0);
        return r || { unreadTotal: 0 };
      }).catch(function () { return { unreadTotal: 0 }; }).then(function (r) {
        unreadPromise = null;
        return r;
      });
    }
    if (cb) unreadPromise.then(cb);
  };

  /* ---------- 站内消息提醒 ---------- */
  var messageUnread = 0;
  var messageListeners = [];
  var messagePromise = null;
  var messageWatchStarted = false;
  var messageEntered = false;

  function syncMailboxBadge() {
    var total = noticeUnread + messageUnread;
    U.$$('[data-msg-dot]').forEach(function (el) {
      el.style.display = total > 0 ? '' : 'none';
      el.setAttribute('aria-label', total > 0 ? '有未读消息' : '');
    });
    /* 入口角标统一只表达“有/无”；标题统一由 site-title.js 管理，这里不再改写，避免覆盖站点标题配置 */
  }

  /* 信箱角标 = 通知未读 + 消息未读；消息订阅仍只针对站内消息 */
  Layout.setMessageUnread = function (n) {
    var prev = messageUnread;
    messageUnread = Math.max(0, parseInt(n, 10) || 0);
    syncMailboxBadge();
    if (prev !== messageUnread) {
      messageListeners.forEach(function (fn) {
        try { fn(messageUnread, prev); } catch (e) { /* ignore */ }
      });
    }
  };

  Layout.messageUnread = function () { return messageUnread; };

  /* 页面内订阅未读数变化（信息通知页用于即时刷新列表） */
  Layout.onMessageRefresh = function (fn) {
    if (typeof fn === 'function' && messageListeners.indexOf(fn) < 0) messageListeners.push(fn);
  };

  Layout.refreshMessageUnread = function (cb) {
    if (!messagePromise) {
      messagePromise = api.cached(unreadCacheKey('message'), 8000, api.messageUnread).then(function (r) {
        Layout.setMessageUnread(r ? r.unreadCount : 0);
        return messageUnread;
      }).catch(function () { return messageUnread; }).then(function (n) {
        messagePromise = null;
        return n;
      });
    }
    if (cb) messagePromise.then(cb);
  };

  /*
   * 刷新策略：进入页面先拉一次；停留期间每 30 秒轮询（页面隐藏时跳过）；
   * 切回页面（visibilitychange）或窗口重新聚焦（focus）时立即拉取。
   */
  Layout.startMessageWatch = function () {
    Layout.refreshNoticeUnread();
    Layout.refreshMessageUnread(function () {
      if (messageEntered) return;
      messageEntered = true;
    });
    if (messageWatchStarted) return;
    messageWatchStarted = true;
    /* 降低轮询频率：未读接口本身有短缓存，60 秒足够，避免频繁触发服务端惰性扫描 */
    setInterval(function () {
      if (document.hidden) return;
      Layout.refreshNoticeUnread();
      Layout.refreshMessageUnread();
    }, 60000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        Layout.refreshNoticeUnread();
        Layout.refreshMessageUnread();
      }
    });
    window.addEventListener('focus', function () {
      Layout.refreshNoticeUnread();
      Layout.refreshMessageUnread();
    });
  };

  var taskPending = 0;
  var taskOverdue = false;

  /* 任务角标与逾期合并为一个红点：只表达“有/无”，不显示数量 */
  function syncTaskDot() {
    var show = taskPending > 0 || taskOverdue;
    U.$$('[data-task-badge]').forEach(function (el) {
      el.style.display = show ? '' : 'none';
      el.setAttribute('aria-label', '有待办任务');
    });
  }

  /* 任务待办角标：今日待完成 + 已驳回 */
  Layout.setTaskPending = function (n) {
    taskPending = Math.max(0, parseInt(n, 10) || 0);
    syncTaskDot();
  };

  var taskPromise = null;
  Layout.setTaskOverdue = function (has) {
    taskOverdue = !!has;
    syncTaskDot();
  };

  function taskCacheKey() {
    var ses = Auth.current() || {};
    return 'task.summary:' + (ses.accountId || ses.staffId || '');
  }

  /* 任务摘要（今日待完成/逾期）短缓存，底栏角标与首页共用，避免重复请求 */
  Layout.getTaskSummary = function (ttl) {
    var key = taskCacheKey();
    var fetcher = api.taskSummary || api.taskMyList;
    return api.cached(key, ttl || 20000, fetcher).catch(function (e) {
      /* 后端未更新到摘要接口时，自动退回完整任务列表，保证角标仍可用 */
      if (!api.taskSummary || fetcher === api.taskMyList) throw e;
      return api.taskMyList().then(function (r) {
        U.cache.set(key, r);
        return r;
      });
    }).then(function (r) {
      var todo = Math.max(0, Number(r && r.todayPending || 0));
      Layout.setTaskPending(todo);
      Layout.setTaskOverdue((r && r.overdueCount || 0) > 0);
      return { pending: todo, overdue: Math.max(0, Number(r && r.overdueCount || 0)) };
    });
  };

  Layout.refreshTaskPending = function (cb) {
    if (!taskPromise) {
      taskPromise = Layout.getTaskSummary().catch(function () { return null; }).then(function (r) {
        taskPromise = null;
        return r;
      });
    }
    if (cb) taskPromise.then(cb);
  };

  function buildBottomNav(active) {
    /* 所有员工（含兼职、小时工）均展示「任务」入口 */
    var tabs = [
      { key: 'profile', label: '首页', icon: 'home', href: 'profile.html' },
      { key: 'tasks', label: '任务', icon: 'clipboard', href: 'tasks.html', badge: 'task' },
      { key: 'leave', label: leaveNavLabel(), icon: 'calendar', href: 'leave.html' },
      { key: 'account', label: '我的', icon: 'user', href: 'account.html' }
    ];
    var nav = U.el('nav', { class: 'bottom-nav' }, tabs.map(function (t) {
      var iconWrap = U.el('span', { class: 'nav-icon', html: UI.icon(t.icon, 22) });
      if (t.badge === 'task') {
        var tdot = U.el('span', { class: 'nav-dot', style: { display: 'none' } });
        tdot.setAttribute('data-task-badge', '');
        tdot.setAttribute('aria-label', '有待办任务');
        iconWrap.appendChild(tdot);
      }
      return U.el('a', {
        class: 'nav-tab' + (active === t.key ? ' active' : ''), href: t.href
      }, [
        iconWrap,
        U.el('span', { class: 'nav-label', text: t.label })
      ]);
    }));
    /* 列数与实际入口数一致，2 列时仍等分居中，避免隐藏后左侧留空导致整体偏移 */
    nav.style.gridTemplateColumns = 'repeat(' + tabs.length + ', minmax(0, 1fr))';
    Layout.refreshTaskPending();
    return nav;
  }

  /* 超管后台：按 人员 / 门店运营 / 宿舍 / 系统设置 四组重建 */
  var ADMIN_GROUPS_SUPER = [
    {
      label: '人员管理',
      items: [
        { key: 'admin-staff', label: '档案', icon: 'users', href: 'admin-staff.html', related: ['admin-staff', 'admin-staff-detail'] },
        { key: 'admin-health-verify', label: '健康证', icon: 'shield', href: 'admin-health-verify.html' },
        { key: 'admin-attendance', label: '考勤', icon: 'clock', href: 'admin-attendance.html' },
        { key: 'admin-salary', label: '薪资', icon: 'money', href: 'admin-salary.html' },
        { key: 'admin-score', label: '量化分', icon: 'star', href: 'admin-score.html' },
        { key: 'admin-reimburse', label: '报销', icon: 'money', href: 'admin-reimburse.html' },
        { key: 'admin-approvals', label: '审批中心', icon: 'check', href: 'admin-approvals.html', related: ['admin-approvals', 'admin-leave'] }
      ]
    },
    {
      label: '门店运营',
      items: [
        { key: 'admin-orders', label: '门店订单', icon: 'file', href: 'admin-orders.html', related: ['admin-orders', 'admin-order-detail'] },
        { key: 'admin-expiry', label: '效期配置', icon: 'clock', href: 'admin-expiry.html' },
        { key: 'admin-notices', label: '通知消息', icon: 'bell', href: 'admin-notices.html' },
        { key: 'admin-tasks', label: '任务管理', icon: 'clipboard', href: 'admin-tasks.html' },
        { key: 'admin-meals', label: '出餐记录', icon: 'clock', href: 'admin-meals.html' }
      ]
    },
    {
      label: '宿舍管理',
      items: [
        { key: 'admin-dorm', label: '宿舍水电', icon: 'home', href: 'admin-dorm.html' }
      ]
    },
    {
      label: '系统设置',
      items: [
        { key: 'admin-order-sync', label: '门店助手', icon: 'refresh', href: 'admin-order-sync.html' },
        { key: 'admin-ops-sync', label: '运营通', icon: 'bell', href: 'admin-ops-sync.html' },
        { key: 'admin-broadcast', label: '播报设置', icon: 'bell', href: 'admin-broadcast.html' },
        { key: 'admin-feishu', label: '飞书推送', icon: 'bell', href: 'admin-feishu.html' },
        { key: 'admin-feie', label: '飞鹅配置', icon: 'settings', href: 'admin-feie.html' },
        { key: 'admin-settings', label: '系统设置', icon: 'settings', href: 'admin-settings.html' },
        { key: 'admin-hr-sync', label: 'HR 同步', icon: 'clock', href: 'admin-hr-sync.html' }
      ]
    }
  ];

  /* 普通管理员：保持原分组，仅隐藏超管专属入口 */
  var ADMIN_GROUPS = [
    {
      label: '概览',
      items: [
        { key: 'admin-dashboard', label: '工作台', icon: 'grid', href: 'admin-dashboard.html' }
      ]
    },
    {
      label: '人员',
      items: [
        { key: 'admin-staff', label: '员工档案', icon: 'users', href: 'admin-staff.html', related: ['admin-staff', 'admin-staff-detail'] },
        { key: 'admin-health-verify', label: '健康证核验', icon: 'shield', href: 'admin-health-verify.html', superOnly: true },
        { key: 'admin-attendance', label: '考勤台账', icon: 'clock', href: 'admin-attendance.html', related: ['admin-attendance'] }
      ]
    },
    {
      label: '审批',
      items: [
        { key: 'admin-approvals', label: '审批中心', icon: 'check', href: 'admin-approvals.html' }
      ]
    },
    {
      label: '运营',
      items: [
        { key: 'admin-tasks', label: '任务管理', icon: 'clipboard', href: 'admin-tasks.html' },
        { key: 'admin-orders', label: '门店订单', icon: 'file', href: 'admin-orders.html' },
        { key: 'admin-meals', label: '出餐记录', icon: 'clock', href: 'admin-meals.html' },
        { key: 'admin-expiry', label: '效期配置', icon: 'clock', href: 'admin-expiry.html', superOnly: true },
        { key: 'admin-salary', label: '薪资管理', icon: 'money', href: 'admin-salary.html' },
        { key: 'admin-score', label: '量化分管理', icon: 'star', href: 'admin-score.html' },
        { key: 'admin-notices', label: '通知管理', icon: 'bell', href: 'admin-notices.html' },
        { key: 'admin-dorm', label: '宿舍水电', icon: 'home', href: 'admin-dorm.html', superOnly: true }
      ]
    },
    {
      label: '系统',
      items: [
        { key: 'admin-order-sync', label: '订单同步', icon: 'refresh', href: 'admin-order-sync.html', superOnly: true },
        { key: 'admin-hr-sync', label: 'HR 同步', icon: 'clock', href: 'admin-hr-sync.html', superOnly: true },
        { key: 'admin-ops-sync', label: '运营通配置', icon: 'bell', href: 'admin-ops-sync.html', superOnly: true },
        { key: 'admin-broadcast', label: '播报设置', icon: 'bell', href: 'admin-broadcast.html', superOnly: true },
        { key: 'admin-settings', label: '系统设置', icon: 'settings', href: 'admin-settings.html', superOnly: true }
      ]
    }
  ];

  /* 管理端手机底栏：5 个一级模块 */
  var ADMIN_TABS = [
    { key: 'admin-dashboard', label: '工作台', icon: 'grid', href: 'admin-dashboard.html' },
    { key: 'admin-staff', label: '员工', icon: 'users', href: 'admin-staff.html', related: ['admin-staff', 'admin-staff-detail', 'admin-health-verify', 'admin-attendance'] },
    { key: 'admin-approvals', label: '审批', icon: 'check', href: 'admin-approvals.html', related: ['admin-approvals', 'admin-leave', 'admin-reimburse'] },
    { key: 'admin-tasks', label: '任务', icon: 'clipboard', href: 'admin-tasks.html', related: ['admin-tasks', 'admin-expiry'] },
    { key: 'admin-more', label: '管理', icon: 'settings', href: 'admin-more.html', related: ['admin-more', 'admin-salary', 'admin-score', 'admin-notices', 'admin-settings', 'admin-dorm', 'admin-orders', 'admin-order-detail', 'admin-meals', 'admin-order-sync', 'admin-hr-sync', 'admin-ops-sync', 'admin-broadcast', 'admin-feishu', 'admin-feie'] }
  ];

  function adminActive(item, active) {
    return item.key === active || (item.related && item.related.indexOf(active) >= 0);
  }

  function paintAdminStats(box, stats) {
    if (!box) return;
    box.innerHTML = '';
    if (!stats || !stats.length) { box.style.display = 'none'; return; }
    box.style.display = '';
    stats.forEach(function (s) {
      box.appendChild(U.el('div', { class: 'admin-hero-stat' }, [
        U.el('strong', { text: String(s.value) }),
        U.el('span', { text: s.label })
      ]));
    });
  }

  Layout.setAdminStats = function (stats) {
    paintAdminStats(document.querySelector('[data-admin-stats]'), stats);
  };

  /* 手机端把后台表格转成卡片，避免横向滚动 */
  function setupAdminTableCards(root) {
    var mq = window.matchMedia('(max-width: 899px)');
    function run() {
      if (!mq.matches) return;
      U.$$('.data-table', root).forEach(function (table) {
        var heads = U.$$('thead th', table).map(function (th) { return (th.textContent || '').trim(); });
        if (!heads.length) return;
        U.$$('tbody tr', table).forEach(function (tr) {
          U.$$('td', tr).forEach(function (td, i) {
            if (heads[i]) td.setAttribute('data-label', heads[i]);
          });
        });
        table.classList.add('admin-card-table');
      });
    }
    var mo = new MutationObserver(run);
    mo.observe(root, { childList: true, subtree: true });
    if (mq.addEventListener) mq.addEventListener('change', run); else mq.addListener(run);
    run();
  }

  /* 管理端二级模块切换（审批 / 任务） */
  Layout.adminTabs = function (items, active) {
    var box = U.el('div', { class: 'admin-module-tabs' });
    items.forEach(function (item) {
      box.appendChild(U.el('a', {
        class: item.key === active ? 'active' : '',
        href: item.href,
        text: item.label
      }));
    });
    return box;
  };

  Layout.adminShell = function (opts, content) {
    var root = document.getElementById('app');
    root.innerHTML = '';
    var ses = Auth.current();
    var staff = Store.getStaff(ses.staffId) || {};
    var info = api.storeInfo();
    var app = U.el('div', { class: 'admin-app' });

    var navGroups = ses.role === 'superadmin' ? ADMIN_GROUPS_SUPER : ADMIN_GROUPS;
    var nav = U.el('nav', { class: 'side-nav' });
    var collapseBtn = U.el('button', {
      class: 'icon-btn side-collapse-btn', type: 'button', 'aria-label': '收起侧边栏',
      title: '收起 / 展开侧边栏', html: UI.icon('menu', 18)
    });
    nav.appendChild(U.el('div', { class: 'side-brand' }, [
      U.el('div', { class: 'brand-mark', text: '塔' }),
      U.el('div', { class: 'side-brand-text' }, [
        U.el('strong', { text: '塔斯汀' }),
        U.el('span', { text: '门店人员管理系统' })
      ]),
      collapseBtn
    ]));
    nav.appendChild(U.el('div', { class: 'side-store' }, [
      U.el('div', { class: 'side-store-name', text: info.shortName }),
      U.el('div', { class: 'side-store-code', text: '门店代号 ' + info.code })
    ]));
    var navList = U.el('div', { class: 'side-list' });
    function navLink(item, extraClass) {
      var active = adminActive(item, opts.active);
      return U.el('a', {
        class: 'side-item' + (extraClass ? ' ' + extraClass : '') + (active ? ' active' : ''),
        href: item.href,
        onclick: function () {
          if (window.matchMedia && window.matchMedia('(max-width: 899px)').matches) {
            app.classList.remove('nav-open');
          }
        }
      }, [
        U.el('span', { class: 'side-item-icon', html: UI.icon(item.icon, 19) }),
        U.el('span', { class: 'side-item-label', text: item.label })
      ]);
    }
    if (ses.role === 'superadmin') {
      navList.appendChild(navLink({ key: 'admin-dashboard', label: '工作台', icon: 'grid', href: 'admin-dashboard.html' }, 'side-item-home'));
    }
    navGroups.forEach(function (group) {
      var items = group.items.filter(function (item) {
        return !(item.superOnly && ses.role !== 'superadmin');
      });
      if (!items.length) return;
      navList.appendChild(U.el('div', { class: 'side-group-label', text: group.label }));
      items.forEach(function (item) { navList.appendChild(navLink(item)); });
    });
    nav.appendChild(navList);

    /* 桌面端收起 / 展开；窄屏由顶栏菜单按钮打开抽屉 */
    var COLLAPSE_KEY = 'ts_admin_side_collapsed';
    try {
      if (localStorage.getItem(COLLAPSE_KEY) === '1') app.classList.add('side-collapsed');
    } catch (e) { /* 隐私模式下忽略 */ }
    collapseBtn.addEventListener('click', function () {
      var next = !app.classList.contains('side-collapsed');
      app.classList.toggle('side-collapsed', next);
      try { localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0'); } catch (e) { /* 忽略 */ }
    });
    var overlay = U.el('div', {
      class: 'side-overlay',
      onclick: function () { app.classList.remove('nav-open'); }
    });

    nav.appendChild(U.el('div', { class: 'side-user' }, [
      UI.userAvatar(staff.name || ses.name, staff.avatar, 'avatar-sm'),
      U.el('div', { class: 'side-user-text' }, [
        U.el('strong', { text: UI.displayName(staff.name || ses.name, staff.nickname) }),
        U.el('span', { text: api.roleLabel(ses.role) })
      ]),
      U.el('button', {
        class: 'icon-btn', type: 'button', 'aria-label': '退出登录', html: UI.icon('logout', 18),
        onclick: function () {
          UI.confirm({ title: '退出登录', message: '确认退出当前账号？', confirmText: '退出' }).then(function (yes) {
            if (!yes) return;
            var to = Auth.loginPage();
            api.logout().then(function () { location.replace(to); });
          });
        }
      })
    ]));

    /* 后台页面统一左上角返回：工作台回员工主页，其余页面回工作台；有历史时优先回退 */
    var adminPage = document.body.getAttribute('data-page') || '';
    var adminFallback = adminPage === 'admin-dashboard' ? 'profile.html' : 'admin-dashboard.html';

    var heroStats = U.el('div', { class: 'admin-hero-stats', 'data-admin-stats': '' });
    paintAdminStats(heroStats, opts.stats);

    var top = U.el('header', { class: 'admin-topbar' }, [
      U.el('img', {
        class: 'admin-logo', src: 'assets/img/brand-mark-mask.png',
        alt: '', 'aria-hidden': 'true'
      }),
      U.el('div', { class: 'admin-hero-top' }, [
        U.el('div', { class: 'admin-hero-left' }, [
          U.el('button', {
            class: 'icon-btn admin-menu-btn', type: 'button', 'aria-label': '打开菜单',
            html: UI.icon('menu', 20),
            onclick: function () { app.classList.toggle('nav-open'); }
          }),
          U.el('button', {
            class: 'icon-btn admin-back-btn', type: 'button', 'aria-label': '返回',
            html: UI.icon('arrowLeft', 20),
            onclick: function () { Layout.goBack(adminFallback); }
          }),
          U.el('div', { class: 'admin-crumb' }, [
            U.el('span', { text: '门店管理' }),
            U.el('span', { text: '/' }),
            U.el('b', { text: opts.title || '' })
          ])
        ]),
        U.el('div', { class: 'admin-topbar-right' }, [
          U.el('button', {
            class: 'icon-btn theme-toggle-btn', type: 'button',
            'data-theme-toggle': '', 'aria-label': '外观：跟随系统',
            title: '外观：跟随系统 (点击切换)',
            onclick: function () { if (global.Theme) global.Theme.cycle(); }
          }, [U.el('span', { 'data-theme-glyph': '', html: global.Theme ? global.Theme.icon() : '' })]),
          U.el('a', { class: 'top-link', href: 'profile.html', text: '员工端' }),
          U.el('button', {
            class: 'top-user', type: 'button',
            onclick: function () { openAccountSheet(staff); }
          }, [
            UI.userAvatar(staff.name || ses.name, staff.avatar, 'avatar-xs'),
            U.el('span', { text: UI.displayName(staff.name || ses.name, staff.nickname) })
          ])
        ])
      ]),
      U.el('div', { class: 'admin-hero-chips' }, [
        U.el('span', { class: 'admin-hero-chip', text: api.roleLabel(ses.role) }),
        U.el('span', { class: 'admin-hero-chip', text: '门店代号 ' + info.code })
      ]),
      U.el('h1', { class: 'admin-hero-title', text: opts.title || '' }),
      U.el('p', { class: 'admin-hero-sub', text: U.today() + ' · ' + info.shortName }),
      heroStats
    ]);

    var main = U.el('main', { class: 'admin-main' });
    var contentWrap = U.el('div', { class: 'admin-content' });
    if (content) contentWrap.appendChild(content);
    main.appendChild(contentWrap);

    var bottom = U.el('nav', { class: 'admin-bottom' });
    ADMIN_TABS.forEach(function (tab) {
      var active = adminActive(tab, opts.active);
      bottom.appendChild(U.el('a', {
        class: 'admin-tab' + (active ? ' active' : ''), href: tab.href
      }, [
        U.el('span', { class: 'admin-tab-icon', html: UI.icon(tab.icon, 20) }),
        U.el('span', { class: 'admin-tab-label', text: tab.label })
      ]));
    });

    app.appendChild(nav);
    app.appendChild(overlay);
    app.appendChild(U.el('div', { class: 'admin-body' }, [top, main]));
    app.appendChild(bottom);
    root.appendChild(app);
    if (global.Theme) global.Theme.sync();
    setupAdminTableCards(contentWrap);
    return contentWrap;
  };

  function openAccountSheet(staff) {
    var ses = Auth.current();
    var shiftValue = U.el('span', { text: '加载中…' });
    var scoreValue = U.el('span', { class: 'info-value', text: '加载中…' });
    var body = U.el('div', { class: 'account-sheet' }, [
      U.el('div', { class: 'account-head' }, [
        UI.userAvatar(staff.name || ses.name, staff.avatar, 'avatar-lg'),
        U.el('div', {}, [
          U.el('strong', { text: UI.displayName(staff.name || ses.name, staff.nickname) }),
          U.el('div', { class: 'muted', text: api.roleLabel(ses.role) + ' · ' + (staff.position || '') })
        ])
      ]),
      U.el('div', { class: 'info-list' }, [
        U.el('div', { class: 'info-row' }, [U.el('span', { class: 'info-label', text: '手机号' }), U.el('span', { class: 'info-value', text: ses.phone })]),
        U.el('div', { class: 'info-row' }, [U.el('span', { class: 'info-label', text: '飞书工号' }), U.el('span', { class: 'info-value', text: U.empNoOf(staff) || '待审核' })]),
        U.el('div', { class: 'info-row' }, [U.el('span', { class: 'info-label', text: '今日排班' }), U.el('span', { class: 'info-value' }, [
          shiftValue,
          Auth.isSuper() ? U.el('a', { class: 'link small', href: 'shift-board.html', style: { display: 'block', marginTop: '4px' }, text: '进入排班表' }) : null
        ])]),
        U.el('div', { class: 'info-row' }, [U.el('span', { class: 'info-label', text: '本月量化分' }), scoreValue]),
        U.el('div', { class: 'info-row' }, [U.el('span', { class: 'info-label', text: '本次登录' }), U.el('span', { class: 'info-value', text: U.fmtTime(ses.loginAt) })])
      ])
    ]);
    loadAccountExtras(shiftValue, scoreValue);
    UI.openModal({
      title: '账号信息',
      body: body,
      size: 'sm',
      footer: [
        { text: '修改密码', class: 'btn-ghost sheet-action', onClick: function (btn, close) { close(); setTimeout(openPasswordModal, 120); } },
        { text: '信息修改', class: 'btn-ghost sheet-action', onClick: function () { location.href = 'profile-edit.html'; } },
        {
          text: '退出登录', class: 'btn-danger sheet-action',
          onClick: function () {
            var to = Auth.loginPage();
            api.logout().then(function () { location.replace(to); });
          }
        }
      ]
    });
  }

  /* 账号信息内的今日排班与本月量化分：弹层打开后异步补数据，失败显示占位符 */
  function loadAccountExtras(shiftValue, scoreValue) {
    api.getTodayShift().then(function (d) {
      var recs = (d && d.records && d.records.length) ? d.records : ((d && d.record) ? [d.record] : []);
      if (!recs.length) { shiftValue.textContent = '今日暂无排班'; return; }
      shiftValue.textContent = recs.map(function (rec) {
        return rec.startTime + '—' + rec.endTime
          + (rec.stationName ? ' · ' + rec.stationName : '')
          + (rec.task ? ' · ' + rec.task : '');
      }).join('；');
    }).catch(function () { shiftValue.textContent = '—'; });

    api.getMyScores().then(function (list) {
      if (!list || !list.length) { scoreValue.textContent = '暂无已发布量化分'; return; }
      var cur = U.curMonth();
      var row = list.filter(function (x) { return x.month === cur; })[0] || list[list.length - 1];
      var delta = 0;
      if (row.adjust) {
        delta = row.adjust.reduce(function (sum, a) { return sum + Number(a.value || 0); }, 0);
      }
      var text = String(row.total) + ' 分';
      if (row.grade) text += ' · ' + row.grade + ' 级';
      if (delta) text += '（本月 ' + (delta > 0 ? '+' : '') + U.round2(delta) + ' 分）';
      scoreValue.textContent = text;
    }).catch(function () { scoreValue.textContent = '—'; });
  }

  function openPasswordModal() {
    var form = U.el('form', { class: 'form-stack', onsubmit: function (e) { e.preventDefault(); } });
    form.innerHTML =
      '<div class="field"><label class="label">原密码 <i class="req">*</i></label><input class="input" type="password" name="oldPassword" placeholder="请输入当前密码"></div>' +
      '<div class="field"><label class="label">新密码 <i class="req">*</i></label><input class="input" type="password" name="newPassword" placeholder="6—20 位，需包含字母和数字"><div class="hint">密码需 6—20 位，且包含字母和数字。</div></div>' +
      '<div class="field"><label class="label">确认新密码 <i class="req">*</i></label><input class="input" type="password" name="confirmPassword" placeholder="再次输入新密码"></div>';
    UI.openModal({
      title: '修改密码',
      body: form,
      size: 'sm',
      footer: [
        { text: '取消', class: 'btn-ghost' },
        {
          text: '保存', class: 'btn-primary',
          onClick: function (btn, close) {
            var fd = new FormData(form);
            var payload = {
              oldPassword: fd.get('oldPassword'), newPassword: fd.get('newPassword'),
              confirmPassword: fd.get('confirmPassword')
            };
            UI.btnLoading(btn, true, '保存中…');
            api.changePassword(payload).then(function () {
              UI.btnLoading(btn, false);
              UI.toast('密码已更新', 'success');
              close();
            }).catch(function (e) {
              UI.btnLoading(btn, false);
              UI.toast(e.message, 'error');
            });
            return false;
          }
        }
      ]
    });
  }

  Layout.openAccountSheet = openAccountSheet;
  Layout.openPasswordModal = openPasswordModal;
  global.Layout = Layout;
})(window);
