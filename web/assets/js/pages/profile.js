/* P04 员工端 — 主页 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  /* 从排班表返回时刷新，确保今日排班是最新数据 */
  window.addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); });

  window.Pages['profile'] = function () {
    var ses = Auth.current();
    var cached = Store.getStaff(ses.staffId) || {};
    var main = Layout.staffShell({
      title: '今日进度',
      active: 'profile',
      subtitle: UI.displayName(cached.name || ses.name, cached.nickname),
      stats: [
        { value: '—', label: '待办任务' },
        { value: '—', label: '已逾期' },
        { value: '—', label: '量化分' }
      ],
      hideBanner: true
    }, UI.skeleton(3));

    api.cached('staff.me:' + cacheScope(), 30000, api.getMe).then(function (staff) {
      return Promise.all([loadSalaryCard(), loadTaskCard(), loadScoreCard(), loadDueToday(), loadHealthSoon()]).then(function (r) {
        return { staff: staff, salary: r[0], task: r[1], score: r[2], due: r[3], health: r[4] };
      });
    }).then(function (data) {
      var staff = data.staff;
      Layout.updateHero({
        subtitle: UI.displayName(staff.name, staff.nickname),
        stats: [
          { value: data.task ? data.task.pending : '—', label: '待办任务' },
          { value: data.task ? data.task.overdue : '—', label: '已逾期' },
          { value: data.score ? data.score.total : '—', label: '量化分' }
        ]
      });
      main.innerHTML = '';
      main.appendChild(render(data.staff, data.salary, data.task, data.due, data.health));
      U.defer(maybeShowUnread);
    }).catch(function (e) {
      main.innerHTML = '';
      main.appendChild(UI.errorState({ message: e.message, onRetry: function () { location.reload(); } }));
    });

    function cacheScope() {
      var ses = Auth.current() || {};
      return String(ses.accountId || ses.staffId || '');
    }

    function loadSalaryCard() {
      var cur = U.curMonth();
      var uid = cacheScope();
      /* 月份列表与当月薪资并行请求；如果当月未发布，再补取最近一个月 */
      return Promise.all([
        api.cached('salary.months:' + uid, 60000, api.getMySalaryMonths).catch(function () { return null; }),
        api.cached('salary.get:' + uid + ':' + cur, 60000, function () { return api.getSalary(cur); }).catch(function () { return null; })
      ]).then(function (r) {
        var months = r[0] || [];
        var currentSal = r[1];
        if (!months.length) return null;
        var m = months.indexOf(cur) >= 0 ? cur : months[0];
        if (m === cur && currentSal) return { salary: currentSal, month: m };
        return api.cached('salary.get:' + uid + ':' + m, 60000, function () { return api.getSalary(m); }).then(function (sal) {
          return sal ? { salary: sal, month: m } : null;
        }).catch(function () { return null; });
      });
    }

    function loadTaskCard() {
      /* 与底栏角标共用同一份短缓存，避免首页重复请求任务列表 */
      return Layout.getTaskSummary(20000).then(function (summary) {
        return { pending: summary.pending, overdue: summary.overdue };
      }).catch(function () { return null; });
    }

    function loadScoreCard() {
      return api.cached('score.my:' + cacheScope(), 60000, api.getMyScores).then(function (list) {
        if (!list || !list.length) return null;
        var cur = U.curMonth();
        return list.filter(function (x) { return x.month === cur; })[0] || list[list.length - 1] || null;
      }).catch(function () { return null; });
    }

    function loadDueToday() {
      var day = U.today();
      return api.cached('expiry.due:' + cacheScope() + ':' + day, 30000, function () {
        return api.expiryDueList({ date: day });
      }).then(function (res) {
        return (res && res.list) || [];
      }).catch(function () { return null; });
    }

    /* 萌新站未完成名单：仅超管需要全店名单；普通员工用 getMe 返回的本人 files 判断 */
    function loadHealthSoon() {
      if (!(Auth.isSuper && Auth.isSuper())) return Promise.resolve(null);
      return api.cached('fs.health:' + cacheScope(), 60000, api.foodSafetyHealthList).then(function (res) {
        var list = (res && res.list) || [];
        return {
          rookieMissing: list.filter(function (x) { return !x.rookieKey; })
        };
      }).catch(function () { return null; });
    }

    function render(staff, salary, task, due, health) {
      var wrap = U.el('div');
      var info = api.expiryInfo(staff);
      var isSuper = !!(Auth.isSuper && Auth.isSuper());

      /* 顶部轮播公告：优先展示未读通知，无通知时展示食安提醒 */
      var noticeSlot = U.el('div', { class: 'v10-notice-slot' });
      wrap.appendChild(noticeSlot);
      Layout.mountNoticeBar(noticeSlot);

      /* 分组宫格紧跟在公告模块下方；公告为空时公告槽自动隐藏，不留空白 */
      appendHomeNav();

      if (info.health.state === 'expired') {
        wrap.appendChild(U.el('div', { class: 'alert alert-danger' }, [
          U.el('span', { class: 'alert-icon', html: UI.icon('alert', 17) }),
          U.el('div', {}, [
            U.el('div', { class: 'alert-title', text: '健康证已过期 ' + Math.abs(info.health.days) + ' 天' }),
            U.el('div', { text: '请立即补办，并在「信息修改」提交新的健康证，避免影响排班与卫生检查。' })
          ])
        ]));
      } else if (info.health.state === 'soon') {
        wrap.appendChild(U.el('div', { class: 'alert alert-danger' }, [
          U.el('span', { class: 'alert-icon', html: UI.icon('alert', 17) }),
          U.el('div', {}, [
            U.el('div', { class: 'alert-title', text: '健康证临期提醒：剩余 ' + info.health.days + ' 天' }),
            U.el('div', { text: '你的健康证将于 ' + U.fmtDate(staff.healthCertExpiry) + ' 到期，请及时更新并在「信息修改」重新提交。' })
          ])
        ]));
      }

      if (staff.status === 'pending') {
        wrap.appendChild(U.el('div', { class: 'alert alert-info' }, [
          U.el('span', { class: 'alert-icon', html: UI.icon('clock', 17) }),
          U.el('div', { text: '资料正在审核中，审核通过后即可查看薪资与量化分。' })
        ]));
      } else if (staff.status === 'rejected') {
        wrap.appendChild(U.el('div', { class: 'alert alert-danger' }, [
          U.el('span', { class: 'alert-icon', html: UI.icon('alert', 17) }),
          U.el('div', { class: 'flex-between' }, [
            U.el('span', { text: '资料已被驳回，请修改后重新提交。' }),
            U.el('a', { class: 'link', href: 'pending.html', text: '去处理' })
          ])
        ]));
      }

      /* 常用入口：只保留 6–8 个高频功能；其余统一收进「全部功能」二级页 */
      function appendHomeNav() {
        var isManager = isSuper || staff.position === '店长';
        var isPartTime = !!(staff.employmentType && staff.employmentType !== '全职');
        var entries = [];

        if (isSuper) entries.push({ href: 'approval-center.html', icon: 'check', label: '审批中心' });
        entries.push({ href: 'food-safety-inspection.html', icon: 'clipboard', label: '门店巡检' });
        if (!isPartTime) entries.push({ href: 'expiry.html', icon: 'clock', label: '效期管理' });
        entries.push({ href: 'orders.html', icon: 'file', label: '门店订单' });
        entries.push({ href: 'attendance.html', icon: 'clock', label: '我的考勤' });
        entries.push({ href: 'schedule.html', icon: 'calendar', label: '我的日程' });
        if (isManager) entries.push({ href: 'contacts.html', icon: 'users', label: '门店人员' });
        entries.push({ href: 'reviews.html', icon: 'star', label: '差评复盘' });
        if (!isManager) entries.push({ href: 'reimburse.html', icon: 'money', label: '我的报销' });
        entries = entries.slice(0, 8);

        var section = U.el('section', { class: 'card tight home-common' });
        section.appendChild(U.el('div', { class: 'card-head' }, [
          U.el('div', { class: 'card-title', text: '常用功能' }),
          U.el('a', { class: 'link small', href: 'features.html', text: '全部功能' })
        ]));
        var body = U.el('div', { class: 'card-body tight' });
        var entryNav = U.el('nav', { class: 'icon-grid v10-icon-grid', 'aria-label': '常用功能' });
        entries.forEach(function (x) {
          entryNav.appendChild(U.el('a', { class: 'icon-cell', href: x.href }, [
            U.el('span', { class: 'icon-tile', html: UI.icon(x.icon, 22) }),
            U.el('span', { class: 'icon-label', text: x.label })
          ]));
        });
        body.appendChild(entryNav);
        section.appendChild(body);
        wrap.appendChild(section);
      }

      /* 待办任务与薪资同一行并排 */
      var duo = U.el('div', { class: 'profile-duo v10-duo' });

      /* 待办任务卡片 */
      var taskCard = U.el('div', { class: 'card card-white' });
      taskCard.appendChild(cardHead('待办任务', 'tasks.html'));
      var tb = U.el('div', { class: 'card-body v10-todo-body' });
      if (task) {
        tb.appendChild(todoRow('red', '待处理', task.pending));
        tb.appendChild(todoRow('amber', '已逾期', task.overdue));
      } else {
        tb.appendChild(U.el('p', { class: 'small muted', style: { margin: 0 }, text: '暂无待办任务' }));
      }
      taskCard.appendChild(tb);
      duo.appendChild(taskCard);

      /* 薪资卡片 */
      var salaryCard = U.el('div', { class: 'card' });
      salaryCard.appendChild(cardHead('薪资', 'salary.html'));
      var sb = U.el('div', { class: 'card-body' });
      if (salary) {
        var masked = true;
        var amountEl = U.el('div', {
          class: 'sum-value salary-amount', role: 'button', tabindex: '0', title: '点击显示 / 隐藏金额'
        });
        function paintAmount() {
          amountEl.textContent = masked ? '****' : U.money(salary.salary.netPay);
          amountEl.classList.toggle('is-masked', masked);
        }
        paintAmount();
        amountEl.addEventListener('click', function () { masked = !masked; paintAmount(); });
        amountEl.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); masked = !masked; paintAmount(); }
        });
        sb.appendChild(amountEl);
        sb.appendChild(U.el('p', { class: 'small muted', style: { margin: '2px 0 0' }, text: U.monthLabel(salary.month) + ' 实发工资' }));
      } else {
        sb.appendChild(U.el('p', { class: 'small muted', style: { margin: 0 }, text: '暂无已发布薪资' }));
      }
      salaryCard.appendChild(sb);
      duo.appendChild(salaryCard);

      /* 生日关怀横幅：位于薪资卡片之前 */
      var bdaySlot = U.el('div', { class: 'birthday-slot birthday-slot-inline' });
      wrap.appendChild(bdaySlot);
      Layout.mountBirthdayBanner(bdaySlot);

      wrap.appendChild(duo);

      /* 当天到期产品：待办任务与薪资下方，按到期时间展示，未处理优先 */
      wrap.appendChild(dueTodayCard(due));

      /* 萌新站未完成提醒 */
      var rookie = rookieCard(health, staff, isSuper);
      if (rookie) wrap.appendChild(rookie);

      wrap.appendChild(U.el('p', { class: 'text-center small muted', text: '如对分数或薪资有疑问，请当面联系店长核对' }));
      return wrap;
    }

    /* 萌新站未完成提醒：超管看全店未完成人数，普通员工看个人状态 */
    function rookieCard(health, staff, isSuper) {
      if (isSuper) {
        var missing = health && health.rookieMissing;
        if (!missing || !missing.length) return null;
        var card = U.el('div', { class: 'card' });
        card.appendChild(cardHead('萌新站未完成提醒', 'fs-health.html'));
        var body = U.el('div', { class: 'card-body' });
        var box = U.el('div', { class: 'health-soon-list' });
        missing.slice(0, 4).forEach(function (x) {
          box.appendChild(U.el('div', { class: 'health-soon-row' }, [
            U.el('span', { class: 'health-soon-name', text: x.name }),
            U.el('span', { class: 'health-soon-meta', text: '萌新站未完成' })
          ]));
        });
        body.appendChild(box);
        body.appendChild(U.el('p', {
          class: 'health-soon-foot',
          text: missing.length > 4 ? '共 ' + missing.length + ' 名员工未完成萌新站上传' : '请提醒员工尽快完成萌新站学习并上传截图'
        }));
        card.appendChild(body);
        return card;
      }

      var done = !!((staff && staff.files) || {}).rookieCert;
      if (done) return null;
      var mine = U.el('div', { class: 'card' });
      mine.appendChild(cardHead('萌新站未完成提醒', 'profile-edit.html'));
      var mb = U.el('div', { class: 'card-body' });
      mb.appendChild(U.el('p', { class: 'small muted', style: { margin: 0 }, text: '请完成萌新站学习并上传截图，上传后需店长审核。' }));
      mine.appendChild(mb);
      return mine;
    }

    function dueTodayCard(list) {
      var card = U.el('div', { class: 'card' });
      card.appendChild(cardHead('当天到期产品', 'expiry.html'));
      var body = U.el('div', { class: 'card-body' });
      if (list === null) {
        body.appendChild(U.el('p', { class: 'small muted', style: { margin: 0 }, text: '暂无法获取当天到期产品' }));
        card.appendChild(body);
        return card;
      }
      if (!list.length) {
        var empty = U.el('div', { class: 'expiry-today-empty' }, [
          U.el('span', { class: 'expiry-today-empty-icon', html: UI.icon('check', 16) }),
          U.el('span', { text: '今天没有到期产品' })
        ]);
        body.appendChild(empty);
        card.appendChild(body);
        return card;
      }
      var rows = list.slice().sort(function (a, b) {
        var ap = a.status === 'processed' || a.status === 'scrapped' ? 1 : 0;
        var bp = b.status === 'processed' || b.status === 'scrapped' ? 1 : 0;
        if (ap !== bp) return ap - bp;
        return String(a.dueAt).localeCompare(String(b.dueAt));
      });
      var pending = rows.filter(function (r) {
        return r.status !== 'processed' && r.status !== 'scrapped';
      }).length;
      var wrapList = U.el('div', { class: 'expiry-today-list' });
      rows.forEach(function (r) {
        var m = /(\d{1,2}):(\d{2})/.exec(String(r.dueAt || ''));
        var time = m ? (U.pad(Number(m[1])) + ':' + m[2]) : '闭店';
        wrapList.appendChild(U.el('div', { class: 'expiry-today-row' }, [
          U.el('span', { class: 'expiry-today-name' }, [
            U.el('span', { class: 'expiry-today-text', text: r.materialName || '未命名产品' }),
            dueStatusBadge(r.status)
          ]),
          U.el('span', { class: 'expiry-today-time', text: time })
        ]));
      });
      body.appendChild(wrapList);
      body.appendChild(U.el('p', {
        class: 'expiry-today-foot',
        text: '共 ' + rows.length + ' 项' + (pending ? ' · 待处理 ' + pending + ' 项' : ' · 已全部处理')
      }));
      card.appendChild(body);
      return card;
    }

    function dueStatusBadge(status) {
      if (status === 'scrapped') return UI.badge('已报废', 'danger');
      if (status === 'processed') return UI.badge('已处理', 'success');
      return UI.badge('未处理', 'danger');
    }

    /* 进入主页只弹未读「公告通知」：系统、任务、私信等类型不弹窗，仅保留小红点/角标；
       点条目或「查看」会标记已读，「稍后再读」保持未读 */
    var UNREAD_TYPE = { task: '任务', notice: '公告', system: '系统', birthday: '生日', leave: '排休', shift: '排班', reimburse: '报销', salary: '薪资', score: '积分', feedback: '反馈' };

    /* 标记单条已读并同步角标/轮播；失败不阻断用户查看详情 */
    function markUnreadRead(m) {
      if (!m || !m.id || typeof api.messageRead !== 'function') return null;
      return api.messageRead(m.id).then(function () {
        if (Layout.invalidateUnread) {
          Layout.invalidateUnread('message');
          Layout.invalidateUnread('notice');
          api.invalidate('notice.bar:');
          api.invalidate('unreadList:');
        }
        if (Layout.refreshMessageUnread) Layout.refreshMessageUnread();
        if (Layout.refreshNoticeUnread) Layout.refreshNoticeUnread();
        if (Layout.refreshBanner) Layout.refreshBanner();
      }).catch(function () {});
    }

    /* 先标记已读，再跳转；无接口时直接跳转 */
    function openUnread(m) {
      var go = function () { location.href = m.link; };
      var mark = markUnreadRead(m);
      if (mark) mark.then(go); else go();
    }

    /* 每次进入主页（点击底栏主页 / 刷新 / 登录落地）有未读公告即弹；其它消息类型只走角标 */
    function maybeShowUnread() {
      if (!api.messageUnreadList) return;
      api.cached('unreadList:' + cacheScope(), 15000, api.messageUnreadList).then(function (res) {
        var all = (res && res.list) || [];
        var list = all.filter(function (m) { return m && m.type === 'notice'; });
        if (!list.length) return;
        var layer = null;
        var wrap = U.el('div', { class: 'unread-list' });
        list.slice(0, 50).forEach(function (m) {
          var row = U.el('button', { class: 'unread-item', type: 'button' }, [
            U.el('div', { class: 'unread-title', text: m.title || '（无标题）' }),
            U.el('div', { class: 'unread-meta', text: (UNREAD_TYPE[m.type] || '通知') + ' · ' + U.fmtTime(m.createdAt) })
          ]);
          row.addEventListener('click', function () {
            if (!m.link) return;
            if (layer) layer.close();
            openUnread(m);
          });
          wrap.appendChild(row);
        });
        layer = UI.openModal({
          title: '公告通知（' + list.length + '）',
          subtitle: '仅展示未读公告；点「查看」会打开详情并标记为已读，「稍后再读」保留未读提醒',
          body: wrap,
          footer: [
            { text: '稍后再读', class: 'btn-ghost' },
            {
              text: '查看', class: 'btn-primary', onClick: function () {
                var first = list.filter(function (m) { return m.link; })[0];
                if (!first) { location.href = 'notices.html'; return false; }
                openUnread(first);
                return false;
              }
            }
          ]
        });
      }).catch(function () {});
    }

    function todoRow(color, label, value) {
      return U.el('div', { class: 'todo-row' }, [
        U.el('span', { class: 'todo-dot ' + color }),
        U.el('span', { text: label }),
        U.el('b', { text: String(Math.max(0, Number(value) || 0)) })
      ]);
    }

    function cardHead(title, href) {
      return U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: title }),
        U.el('a', { class: 'link small', href: href, text: '查看详情' })
      ]);
    }
  };
})();
