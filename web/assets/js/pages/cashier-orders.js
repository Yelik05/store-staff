/* 门店收银端 — 门店订单（登录后查看；顶部状态 Tab + 卡片列表 + 点击弹窗详情 + 自动增量更新） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  var FILTER_TABS = [
    { key: 'all', label: '全部', channel: 'all', stage: 'all' },
    { key: 'delivery', label: '外卖', channel: 'delivery', stage: 'all' },
    { key: 'groupbuy', label: '团购', channel: 'groupbuy', stage: 'all' },
    { key: 'miniapp', label: '小程序', channel: 'miniapp', stage: 'all' },
    { key: 'refund', label: '退款', channel: 'all', stage: 'refund' },
    { key: 'meal_preparing', label: '备餐中', channel: 'all', stage: 'meal_preparing' },
    { key: 'meal_done', label: '已出餐', channel: 'all', stage: 'meal_done' }
  ];

  var STATUS_OPTIONS = [
    ['all', '全部状态'],
    ['ongoing', '进行中'],
    ['done', '已完成'],
    ['cancelled', '已取消'],
    ['unpaid', '待支付']
  ];

  function orderTone(s) {
    return OrderCenter.orderTone(s);
  }

  function stageTone(stage) {
    if (stage === 'done') return 'success';
    if (stage === 'cancelled') return 'muted';
    if (stage === 'preparing') return 'warn';
    return 'info';
  }

  function titleOf(o) {
    return OrderCenter.titleOf(o);
  }

  window.Pages['cashier-orders'] = function () {
    var root = document.getElementById('app');
    if (!Auth.current()) renderLogin();
    else renderOrders();

    function shell() {
      root.innerHTML = '';
      var ses = Auth.current();
      var app = U.el('div', { class: 'staff-app no-bottom-nav' });

      var actions = U.el('div', { class: 'topbar-actions' });
      actions.appendChild(U.el('a', {
        class: 'btn btn-ghost btn-sm', href: 'cashier-expiry.html',
        html: UI.icon('arrowLeft', 15) + '<span>返回打印</span>'
      }));
      if (ses) {
        actions.appendChild(U.el('button', {
          class: 'btn btn-ghost btn-sm', type: 'button',
          html: UI.icon('download', 15) + '<span>查询码</span>',
          onclick: showShareQr
        }));
        actions.appendChild(U.el('button', {
          class: 'btn btn-ghost btn-sm', type: 'button', text: '切换账号',
          onclick: function () { api.logout().then(function () { renderLogin(); }); }
        }));
      }
      actions.appendChild(U.el('button', {
        class: 'icon-btn theme-toggle-btn', type: 'button', 'data-theme-toggle': '', 'aria-label': '外观：跟随系统',
        title: '外观：跟随系统 (点击切换)',
        onclick: function () { if (window.Theme) window.Theme.cycle(); }
      }, [U.el('span', { 'data-theme-glyph': '', html: window.Theme ? window.Theme.icon() : '' })]));

      var head = U.el('header', { class: 'topbar' }, [
        U.el('img', { class: 'hero-logo', src: 'assets/img/brand-mark-mask.png', alt: '', 'aria-hidden': 'true' }),
        U.el('div', { class: 'hero-top' }, [
          U.el('div', { class: 'topbar-left hero-store-row' }, [
            U.el('span', { class: 'store-pill', html: UI.icon('store', 15) + '<span class="store-pill-name">门店收银端</span>' })
          ]),
          actions
        ]),
        U.el('h1', { class: 'topbar-title', text: '门店订单' }),
        U.el('p', {
          class: 'topbar-sub',
          text: ses ? ('已登录：' + (ses.name || '') + ' · 订单自动更新') : '请使用门店员工账号登录后查看'
        })
      ]);
      app.appendChild(head);
      if (window.Theme) window.Theme.sync();

      var main = U.el('main', { class: 'staff-main no-nav' });
      app.appendChild(main);
      root.appendChild(app);
      return main;
    }

    function showShareQr() {
      api.customerShare().then(function (d) {
        QrShare.modal(d);
      }).catch(function (e) {
        UI.toast(e.message || '二维码加载失败', 'error');
      });
    }

    function renderLogin() {
      var main = shell();
      var card = U.el('div', { class: 'card' });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '员工登录' })
      ]));
      var body = U.el('div', { class: 'card-body' });
      body.appendChild(U.el('p', {
        class: 'small muted', style: { margin: '0 0 12px' },
        text: '订单包含顾客与金额信息，需使用门店员工账号登录后查看。登录状态仅保留在当前浏览器标签页。'
      }));

      var form = U.el('form', { class: 'form-stack', novalidate: true });
      var phone = U.el('input', { class: 'input', type: 'tel', inputmode: 'numeric', maxlength: '11', autocomplete: 'username', placeholder: '11 位手机号' });
      var pwd = U.el('input', { class: 'input', type: 'password', autocomplete: 'current-password', placeholder: '登录密码' });
      var err = U.el('p', { class: 'small', style: { color: 'var(--danger)', display: 'none', margin: '0' } });
      var btn = U.el('button', { class: 'btn btn-primary btn-block', type: 'submit', text: '登录并查看订单' });

      form.appendChild(U.el('div', { class: 'field' }, [U.el('label', { class: 'field-label', text: '手机号' }), phone]));
      form.appendChild(U.el('div', { class: 'field' }, [U.el('label', { class: 'field-label', text: '密码' }), pwd]));
      form.appendChild(err);
      form.appendChild(btn);

      phone.addEventListener('input', function () {
        if (!/^\d+$/.test(phone.value)) phone.value = phone.value.replace(/\D/g, '');
      });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var p = phone.value.trim();
        var pass = pwd.value;
        err.style.display = 'none';
        if (!/^1[3-9]\d{9}$/.test(p)) { showErr('请输入正确的 11 位手机号'); return; }
        if (!pass) { showErr('请输入密码'); return; }
        UI.btnLoading(btn, true, '登录中…');
        api.login({ phone: p, password: pass, remember: false }).then(function () {
          return api.bootstrap().catch(function () { return null; });
        }).then(function () {
          UI.btnLoading(btn, false);
          UI.toast('登录成功', 'success');
          renderOrders();
        }).catch(function (e2) {
          UI.btnLoading(btn, false);
          showErr(e2.message || '登录失败');
        });
      });
      function showErr(msg) { err.textContent = msg; err.style.display = ''; }

      body.appendChild(form);
      card.appendChild(body);
      main.appendChild(card);
    }

    function renderOrders() {
      var state = {
        date: U.today(), channel: 'all', stage: 'all', status: 'all', keyword: '', draftKeyword: '',
        page: 1, pageSize: 20, total: 0, canAmount: false, summary: {}, list: [],
        newCount: 0, lastUpdated: null
      };
      var els = {};
      var poller = null;
      var loadSeq = 0;
      var searchInput = null;
      var searchClear = null;
      var main = shell();

      load(true);

      function filterKey() {
        return [state.date, state.channel, state.stage, state.status, state.keyword, state.page, state.pageSize].join('|');
      }

      function params() {
        return {
          date: state.date, channel: state.channel, stage: state.stage, status: state.status,
          keyword: state.keyword, page: state.page, pageSize: state.pageSize
        };
      }

      function activeTabKey() {
        for (var i = 0; i < FILTER_TABS.length; i++) {
          var t = FILTER_TABS[i];
          if (t.channel === state.channel && t.stage === state.stage) return t.key;
        }
        return 'all';
      }

      function load(initial) {
        var seq = ++loadSeq;
        stopPolling();
        if (initial) {
          main.innerHTML = '';
          main.appendChild(UI.skeleton(3));
        }
        api.orderPortalList(params()).then(function (res) {
          if (seq !== loadSeq) return;
          if (initial) paintShell();
          applyData(res, initial);
          startPolling(res && res.refreshSec);
        }).catch(function (e) {
          if (e && (e.code === 'UNAUTHORIZED' || e.status === 401)) {
            Auth.logout();
            renderLogin();
            return;
          }
          if (initial) {
            main.innerHTML = '';
            main.appendChild(UI.errorState({ message: e.message || '加载失败', onRetry: function () { load(true); } }));
          } else {
            markUpdatedError();
          }
        });
      }

      function startPolling(sec) {
        stopPolling();
        poller = OrderCenter.poller({
          intervalSec: sec || 8,
          canRun: function () { return !searchInput || document.activeElement !== searchInput; },
          fetch: function () {
            var key = filterKey();
            return api.orderPortalList(params()).then(function (res) { res.__key = key; return res; });
          },
          onData: function (res) {
            if (res.__key !== filterKey()) return;
            applyData(res, false);
            if (res.refreshSec) poller.setIntervalSec(res.refreshSec);
          },
          onError: markUpdatedError
        });
      }

      function stopPolling() { if (poller) { poller.stop(); poller = null; } }

      function markUpdatedError() {
        if (!els.updated) return;
        els.updated.textContent = '更新失败，稍后自动重试';
        els.updated.classList.add('is-error');
      }

      function applyData(res, initial) {
        res = res || {};
        var rows = res.list || [];
        state.total = res.total || 0;
        state.canAmount = !!res.canViewAmount;
        state.summary = res.summary || {};
        state.lastUpdated = new Date();

        if (!initial && els.listBody) {
          var known = {};
          state.list.forEach(function (o) { known[o.orderId] = true; });
          var added = 0;
          rows.forEach(function (o) { if (!known[o.orderId]) added++; });
          if (added > 0) { state.newCount += added; showNewBanner(); }
        }

        state.list = rows;
        if (els.updated) {
          els.updated.textContent = OrderCenter.updatedText(state.lastUpdated);
          els.updated.classList.remove('is-error');
        }
        updateStats();

        if (!rows.length) {
          if (els.listBody) els.listBody.innerHTML = '';
          if (els.empty) els.empty.style.display = '';
          if (els.pager) els.pager.innerHTML = '';
          return;
        }
        if (els.empty) els.empty.style.display = 'none';

        OrderCenter.renderList(els.listBody, rows, {
          key: function (o) { return o.orderId; },
          signature: OrderCenter.listSignature,
          highlightNew: !initial,
          row: function (o) { return OrderCenter.buildCard(o, { canAmount: state.canAmount }); }
        });

        renderPager();
      }

      function updateStats() {
        if (els.allTab) {
          els.allTab.textContent = '全部' + (state.total ? ' (' + state.total + ')' : '');
        }
        if (!els.summary) return;
        var sum = state.summary || {};
        var parts = ['共 ' + (state.total || 0) + ' 单', '已出餐 ' + (sum.meals || 0), '退款 ' + (sum.refunded || 0)];
        parts.push(state.canAmount ? '实收 ¥' + U.money(sum.income || 0) : '实收金额仅店长 / 店助可见');
        els.summary.textContent = parts.join(' · ');
      }

      function paintShell() {
        main.innerHTML = '';
        main.appendChild(U.el('p', {
          class: 'small muted', style: { margin: '0 0 8px' },
          text: '订单自动更新，点击卡片查看详情；金额与顾客电话按角色显示。'
        }));

        var top = U.el('div', { class: 'card oc-topbar' });
        var topBody = U.el('div', { class: 'card-body' });

        var tabs = U.el('div', { class: 'oc-tabs', role: 'tablist' });
        FILTER_TABS.forEach(function (t) {
          var active = activeTabKey() === t.key;
          var btn = U.el('button', {
            class: 'oc-tab' + (active ? ' active' : ''),
            type: 'button', role: 'tab', 'aria-selected': active ? 'true' : 'false',
            text: t.label,
            onclick: function () { setTab(t); }
          });
          if (t.key === 'all') els.allTab = btn;
          tabs.appendChild(btn);
        });
        topBody.appendChild(tabs);

        var tools = U.el('div', { class: 'oc-toolbar' });

        var date = U.el('input', { class: 'input oc-date', type: 'date', value: state.date });
        date.addEventListener('change', function () { state.date = this.value; reload(); });
        tools.appendChild(date);

        var status = U.el('select', { class: 'select oc-status' });
        STATUS_OPTIONS.forEach(function (s) {
          status.appendChild(U.el('option', { value: s[0], text: s[1], selected: s[0] === state.status }));
        });
        status.addEventListener('change', function () { state.status = this.value; reload(); });
        tools.appendChild(status);

        var searchForm = U.el('form', { class: 'oc-search-row', novalidate: true });
        var searchBox = U.el('div', { class: 'oc-search-box' });
        searchInput = U.el('input', {
          class: 'input', type: 'text', value: state.draftKeyword,
          placeholder: '订单号 / 取餐号 / 手机号', enterkeyhint: 'search', autocomplete: 'off'
        });
        searchClear = U.el('button', {
          class: 'oc-search-clear' + (state.draftKeyword ? ' is-visible' : ''),
          type: 'button', 'aria-label': '清空搜索', text: '×', onclick: clearSearch
        });
        searchInput.addEventListener('input', function () {
          state.draftKeyword = this.value.trim();
          searchClear.classList.toggle('is-visible', this.value.length > 0);
        });
        searchBox.appendChild(searchInput);
        searchBox.appendChild(searchClear);
        searchForm.appendChild(searchBox);
        searchForm.appendChild(U.el('button', {
          class: 'btn btn-primary btn-sm oc-search-btn', type: 'submit', text: '查找'
        }));
        searchForm.addEventListener('submit', function (e) {
          e.preventDefault();
          state.keyword = state.draftKeyword;
          searchInput.blur();
          reload();
        });
        tools.appendChild(searchForm);

        els.summary = U.el('span', { class: 'oc-summary' });
        tools.appendChild(els.summary);

        els.updated = U.el('span', { class: 'oc-updated', text: '正在更新…' });
        tools.appendChild(els.updated);
        topBody.appendChild(tools);
        top.appendChild(topBody);
        main.appendChild(top);

        els.banner = U.el('div', { class: 'oc-new-banner', style: { display: 'none' }, onclick: onBannerClick });
        main.appendChild(els.banner);

        els.listBody = U.el('div', { class: 'oc-cards' });
        main.appendChild(els.listBody);

        els.empty = UI.emptyState({
          icon: 'file', title: '暂无订单数据',
          desc: '请确认后台「订单同步」已启用，或切换日期 / 渠道查看。'
        });
        els.empty.style.display = 'none';
        main.appendChild(els.empty);

        els.pager = U.el('div');
        main.appendChild(els.pager);

        els.listBody.addEventListener('click', function (e) {
          var card = e.target.closest && e.target.closest('[data-order-id]');
          if (card) selectOrder(card.getAttribute('data-order-id'));
        });
        els.listBody.addEventListener('keydown', function (e) {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          var card = e.target.closest && e.target.closest('[data-order-id]');
          if (card) { e.preventDefault(); selectOrder(card.getAttribute('data-order-id')); }
        });
      }

      function setTab(t) {
        state.channel = t.channel;
        state.stage = t.stage;
        reload();
      }

      function clearSearch() {
        state.draftKeyword = '';
        state.keyword = '';
        if (searchInput) {
          searchInput.value = '';
          searchInput.blur();
        }
        if (searchClear) searchClear.classList.remove('is-visible');
        reload();
      }

      function reload() {
        state.page = 1;
        state.newCount = 0;
        hideNewBanner();
        load(true);
      }

      function renderPager() {
        if (!els.pager) return;
        els.pager.innerHTML = '';
        if (state.total <= state.pageSize) return;
        els.pager.appendChild(UI.pagination({
          page: state.page, pageSize: state.pageSize, total: state.total,
          onChange: function (p) { state.page = p; load(true); window.scrollTo({ top: 0, behavior: 'smooth' }); }
        }));
      }

      function showNewBanner() {
        if (!els.banner) return;
        els.banner.style.display = '';
        els.banner.innerHTML = UI.icon('bell', 15) + '<span>有 ' + state.newCount + ' 条新订单</span>';
        clearTimeout(showNewBanner._t);
        showNewBanner._t = setTimeout(hideNewBanner, 15000);
      }

      function hideNewBanner() {
        state.newCount = 0;
        if (els.banner) els.banner.style.display = 'none';
      }

      function onBannerClick() {
        hideNewBanner();
        var first = els.listBody && els.listBody.querySelector('[data-order-id]');
        if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }

      function selectOrder(id) {
        if (!findOrder(id)) return;
        openDetailModal(id);
      }

      function findOrder(id) {
        for (var i = 0; i < state.list.length; i++) if (state.list[i].orderId === id) return state.list[i];
        return null;
      }

      function openDetailModal(id) {
        var o = findOrder(id) || {};
        var body = U.el('div');
        body.appendChild(UI.loading('加载订单详情…'));
        UI.openModal({
          title: '订单详情',
          subtitle: [o.platformName, o.pickUpNo ? '取餐号 ' + o.pickUpNo : '', o.orderId].filter(Boolean).join(' · '),
          size: 'lg', body: body,
          footer: [{ text: '关闭', class: 'btn-ghost' }]
        });
        api.orderPortalGet(id).then(function (res) {
          body.innerHTML = '';
          paintDetail(body, res || {});
        }).catch(function (e) {
          body.innerHTML = '';
          body.appendChild(UI.errorState({ message: e.message || '加载失败', onRetry: function () { openDetailModal(id); } }));
        });
      }

      function paintDetail(box, res) {
        var o = res.order || {};
        var can = !!res.canViewAmount;
        var tags = [UI.badge(o.statusName || '—', orderTone(o.status))];
        if (o.refunded) tags.push(UI.badge('已退款', 'danger'));
        tags.push(UI.badge(o.mealStageName || '—', stageTone(o.mealStage)));

        box.appendChild(U.el('div', { class: 'flex-between', style: { alignItems: 'flex-start', gap: '10px', marginBottom: '10px' } }, [
          U.el('div', {}, [
            U.el('div', { class: 'strong', style: { fontSize: '18px' }, text: titleOf(o) }),
            U.el('div', { class: 'small muted mono', text: o.orderId }),
            U.el('div', { class: 'small muted', text: [o.channelName, o.platformName].filter(Boolean).join(' · ') })
          ]),
          U.el('div', { class: 'chip-line' }, tags)
        ]));

        var info = infoList();
        addRow(info, '下单时间', OrderCenter.fmtTime(o.estimatedTime));
        addRow(info, '完成时间', OrderCenter.fmtTime(o.completedTime));
        addRow(info, '平台 / 类型', [o.platformName, o.orderTypeName].filter(Boolean).join(' / '));
        addRow(info, '实收金额', can ? '¥' + U.money(o.income || 0) : '仅店长 / 店助可见');
        addRow(info, '出餐阶段', o.mealStageName || '—');
        addRow(info, '出餐时间', OrderCenter.fmtTime(o.mealTime));
        addRow(info, '备注', o.desc || '—');
        addRow(info, '桌号', [o.deskName, o.deccaName].filter(Boolean).join(' / ') || '—');
        box.appendChild(section('订单信息', info));

        var items = res.items || [];
        var itemBox = U.el('div');
        if (!items.length) {
          itemBox.appendChild(U.el('p', { class: 'small muted', text: '暂无菜品明细；该订单可能尚未同步详情。' }));
        } else {
          items.forEach(function (it) {
            itemBox.appendChild(U.el('div', { class: 'data-row' }, [
              U.el('div', { class: 'data-row-main' }, [
                U.el('div', { class: 'data-row-title', text: it.name }),
                U.el('div', {
                  class: 'data-row-meta',
                  text: [it.groupName, '×' + it.count, can ? '单价 ¥' + U.money(it.price || 0) : ''].filter(Boolean).join(' · ')
                })
              ]),
              U.el('div', { class: 'data-row-actions' }, [
                U.el('strong', { text: can ? '¥' + U.money(it.total || 0) : '—' })
              ])
            ]));
          });
        }
        box.appendChild(section('菜品明细', itemBox));

        var pay = res.pay || {};
        var payBox = infoList();
        addRow(payBox, '支付方式', pay.payMethod || '—');
        addRow(payBox, '商品件数', pay.totalQuantity !== null && pay.totalQuantity !== undefined ? String(pay.totalQuantity) : '—');
        addRow(payBox, '商品总额', can ? '¥' + U.money(pay.totalAmount || 0) : '仅店长 / 店助可见');
        addRow(payBox, '用户实付', can ? '¥' + U.money(pay.userPaidAmount || 0) : '仅店长 / 店助可见');
        addRow(payBox, '优惠金额', can ? '¥' + U.money(pay.discountAmount || 0) : '仅店长 / 店助可见');
        box.appendChild(section('支付信息', payBox));

        var meals = res.meals || [];
        var mealBox = U.el('div');
        if (!meals.length) {
          mealBox.appendChild(U.el('p', { class: 'small muted', text: '暂无出餐记录。' }));
        } else {
          meals.forEach(function (m) {
            mealBox.appendChild(U.el('div', { class: 'data-row' }, [
              U.el('div', { class: 'data-row-main' }, [
                U.el('div', { class: 'chip-line', style: { marginBottom: '4px' } }, [
                  UI.badge(m.mealStatusName || '—', m.mealStatus === 2 || m.mealStatus === 4 ? 'success' : (m.mealStatus === 3 ? 'muted' : 'warn')),
                  m.delayComplete ? UI.badge('延迟', 'warn') : null
                ]),
                U.el('div', { class: 'data-row-meta', text: '预计 ' + OrderCenter.fmtTime(m.predictMealTime) + ' · 实际 ' + OrderCenter.fmtTime(m.mealTime) }),
                U.el('div', { class: 'data-row-meta', text: [m.operate, m.mealSource].filter(Boolean).join(' · ') || '—' })
              ])
            ]));
          });
        }
        box.appendChild(section('出餐记录', mealBox));

        var user = res.user || {};
        var delivery = res.delivery || {};
        var userBox = infoList();
        addRow(userBox, '顾客', user.name || (can ? '—' : '无权限查看'));
        addRow(userBox, '电话', (user.phone || (can ? '—' : '无权限查看')) + (user.phonePrivacy ? '（平台隐私号）' : ''));
        addRow(userBox, '配送方式', delivery.type || '—');
        addRow(userBox, '配送地址', delivery.address || (can ? '—' : '无权限查看'));
        addRow(userBox, '配送员', [delivery.name, delivery.phone].filter(Boolean).join(' / ') || '—');
        box.appendChild(section('顾客与配送', userBox));

        if (!can) {
          box.appendChild(U.el('p', {
            class: 'small muted', style: { marginTop: '10px' },
            text: '金额与顾客联系方式仅店长 / 店助可见，普通员工仅可查看订单与出餐进度。'
          }));
        }
      }

      function section(title, content) {
        var box = U.el('div', { style: { marginTop: '14px' } });
        box.appendChild(U.el('div', { class: 'strong', style: { marginBottom: '6px' }, text: title }));
        box.appendChild(content);
        return box;
      }

      function infoList() { return U.el('div', { class: 'info-list' }); }

      function addRow(list, label, value) {
        list.appendChild(U.el('div', { class: 'info-row' }, [
          U.el('span', { class: 'info-label', text: label }),
          U.el('span', { class: 'info-value', text: value === null || value === undefined || value === '' ? '—' : String(value) })
        ]));
      }
    }
  };
})();
