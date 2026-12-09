/* 管理端 — 门店订单（顶部状态 Tab + 卡片列表 + 点击弹窗详情 + 自动增量更新） */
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

  window.Pages['admin-orders'] = function (ctx) {
    ctx = ctx || {};
    var state = {
      date: (ctx.params && ctx.params.date) || U.today(),
      channel: 'all', stage: 'all', status: 'all', keyword: '', draftKeyword: '',
      page: 1, pageSize: 20, total: 0, summary: {}, list: [],
      newCount: 0, lastUpdated: null
    };
    var els = {};
    var poller = null;
    var loadSeq = 0;
    var searchInput = null;
    var searchClear = null;

    var content = U.el('div');
    var head = U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '塔斯汀门店助手订单快照，自动更新；点击卡片查看详情，不会修改门店订单状态。' }),
      U.el('div', { class: 'page-actions' })
    ]);
    if (ctx.session && ctx.session.role === 'superadmin') {
      head.querySelector('.page-actions').appendChild(U.el('a', {
        class: 'btn btn-ghost btn-sm', href: 'admin-order-sync.html',
        html: UI.icon('settings', 15) + '<span>同步设置</span>'
      }));
    }
    content.appendChild(head);
    Layout.adminShell({ title: '门店订单', active: 'admin-orders' }, content);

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
        content.innerHTML = '';
        content.appendChild(head);
        content.appendChild(U.el('div', { class: 'card-body' }, [UI.skeleton(3)]));
      }
      api.orderList(params()).then(function (res) {
        if (seq !== loadSeq) return;
        if (initial) paintShell();
        applyData(res, initial);
        startPolling(res && res.refreshSec);
      }).catch(function (e) {
        if (seq !== loadSeq) return;
        if (initial) {
          content.innerHTML = '';
          content.appendChild(head);
          content.appendChild(UI.errorState({ message: e.message || '加载失败', onRetry: function () { load(true); } }));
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
          return api.orderList(params()).then(function (res) { res.__key = key; return res; });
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
        row: function (o) { return OrderCenter.buildCard(o, { canAmount: true }); }
      });

      renderPager();
    }

    function updateStats() {
      if (els.allTab) {
        els.allTab.textContent = '全部' + (state.total ? ' (' + state.total + ')' : '');
      }
      if (!els.summary) return;
      var sum = state.summary || {};
      els.summary.textContent = [
        '共 ' + (state.total || 0) + ' 单',
        '已出餐 ' + (sum.meals || 0),
        '退款 ' + (sum.refunded || 0),
        '实收 ¥' + U.money(sum.income || 0)
      ].join(' · ');
    }

    function paintShell() {
      content.innerHTML = '';
      content.appendChild(head);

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
      content.appendChild(top);

      els.banner = U.el('div', { class: 'oc-new-banner', style: { display: 'none' }, onclick: onBannerClick });
      content.appendChild(els.banner);

      els.listBody = U.el('div', { class: 'oc-cards' });
      content.appendChild(els.listBody);

      els.empty = UI.emptyState({
        icon: 'file', title: '暂无订单数据',
        desc: '请确认后台「订单同步」已启用，或切换日期 / 渠道查看。'
      });
      els.empty.style.display = 'none';
      content.appendChild(els.empty);

      els.pager = U.el('div');
      content.appendChild(els.pager);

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
      api.orderGet(id).then(function (res) {
        body.innerHTML = '';
        paintDetail(body, res || {});
      }).catch(function (e) {
        body.innerHTML = '';
        body.appendChild(UI.errorState({ message: e.message || '加载失败', onRetry: function () { openDetailModal(id); } }));
      });
    }

    function paintDetail(box, res) {
      var o = res.order || {};
      var raw = res.raw || {};
      var detail = res.detail || {};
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
      addRow(info, '渠道', o.channelName || '—');
      addRow(info, '平台 / 类型', [o.platformName, o.orderTypeName].filter(Boolean).join(' / '));
      addRow(info, '实收金额', '¥' + U.money(o.income || 0));
      addRow(info, '商品总额', '¥' + U.money(o.totalAmount || 0));
      addRow(info, '出餐阶段', o.mealStageName || '—');
      addRow(info, '出餐时间', OrderCenter.fmtTime(o.mealTime));
      addRow(info, '备注', o.desc || '—');
      box.appendChild(section('订单信息', info));

      var products = raw.productInfo || raw.products || raw.orderProducts || [];
      var itemBox = U.el('div');
      if (!products.length) {
        itemBox.appendChild(U.el('p', { class: 'small muted', text: '暂无菜品明细；该订单可能尚未同步详情。' }));
      } else {
        products.forEach(function (p) {
          var name = [p.spuName, p.skuName].filter(Boolean).join(' · ') || ('商品 ' + (p.spuId || ''));
          var count = p.skuCount || p.count || 1;
          var total = p.itemTotalPrice || p.totalPrice || ((p.skuPrice || p.price || 0) * count);
          itemBox.appendChild(U.el('div', { class: 'data-row' }, [
            U.el('div', { class: 'data-row-main' }, [
              U.el('div', { class: 'data-row-title', text: name }),
              U.el('div', { class: 'data-row-meta', text: [p.groupName, '×' + count].filter(Boolean).join(' · ') })
            ]),
            U.el('div', { class: 'data-row-actions' }, [U.el('strong', { text: '¥' + U.money(total) })])
          ]));
        });
      }
      box.appendChild(section('菜品明细', itemBox));

      var pay = raw.payInfo || {};
      var payBox = infoList();
      addRow(payBox, '支付方式', pay.payTypeStr || pay.payType || '—');
      addRow(payBox, '商品件数', pay.totalQuantity !== null && pay.totalQuantity !== undefined ? String(pay.totalQuantity) : '—');
      addRow(payBox, '商品总额', '¥' + U.money(pay.totalAmount || o.totalAmount || 0));
      addRow(payBox, '用户实付', '¥' + U.money(pay.userPaidAmount || o.userPaidAmount || 0));
      addRow(payBox, '优惠金额', '¥' + U.money(pay.discountAmount || o.discountAmount || 0));
      box.appendChild(section('支付信息', payBox));

      var meal = raw.mealLog || {};
      var mealBox = infoList();
      addRow(mealBox, '出餐状态', o.mealStageName || '—');
      addRow(mealBox, '预计出餐', OrderCenter.fmtTime(meal.predictMealTime));
      addRow(mealBox, '实际出餐', OrderCenter.fmtTime(meal.mealTime || o.mealTime));
      addRow(mealBox, '操作人', meal.operate || '—');
      box.appendChild(section('出餐信息', mealBox));

      var user = raw.userInfo || {};
      var base = raw.orderBaseInfo || {};
      var addr = base.addressDTO || {};
      var delivery = Array.isArray(raw.deliveryInfo) ? (raw.deliveryInfo[0] || {}) : (raw.deliveryInfo || {});
      var userOut = detail.user || {};
      var deliveryOut = detail.delivery || {};
      var userName = userOut.name || user.userName || base.userName || addr.recipientName || '未留名';
      var userPhone = userOut.phone || user.phone || base.phone || addr.recipientPhone || base.privacyPhone || '';
      var phonePrivacy = userOut.phonePrivacy !== undefined
        ? !!userOut.phonePrivacy
        : (!!userPhone && !base.phone && !user.phone && (userPhone === addr.recipientPhone || userPhone === base.privacyPhone));
      var deliveryType = deliveryOut.type || (raw.deliveryConfig && (raw.deliveryConfig.deliveryTypeStr || raw.deliveryConfig.deliveryTypeName)) || o.orderTypeName || '—';
      var deliveryAddress = deliveryOut.address || delivery.deliveryAddress || delivery.address || addr.recipientAddress || '';
      if (!deliveryAddress) deliveryAddress = [addr.recipientProvince, addr.recipientCity, addr.recipientArea].filter(Boolean).join('');
      var deliveryName = deliveryOut.name || delivery.deliveryName || '';
      var deliveryPhone = deliveryOut.phone || delivery.deliveryPhone || '';
      var userBox = infoList();
      addRow(userBox, '顾客', userName);
      addRow(userBox, '电话', userPhone ? (userPhone + (phonePrivacy ? '（平台隐私号）' : '')) : '—');
      addRow(userBox, '配送方式', deliveryType);
      addRow(userBox, '配送地址', deliveryAddress || '—');
      addRow(userBox, '配送员', [deliveryName, deliveryPhone].filter(Boolean).join(' / ') || '—');
      box.appendChild(section('顾客与配送', userBox));

      box.appendChild(U.el('div', { style: { marginTop: '12px' } }, [
        U.el('a', {
          class: 'btn btn-ghost btn-sm',
          href: 'admin-order-detail.html?orderId=' + encodeURIComponent(o.orderId) + '&date=' + encodeURIComponent(state.date),
          html: UI.icon('arrowRight', 15) + '<span>打开完整详情页</span>'
        })
      ]));
    }

    function section(title, inner) {
      var box = U.el('div', { style: { marginTop: '14px' } });
      box.appendChild(U.el('div', { class: 'strong', style: { marginBottom: '6px' }, text: title }));
      box.appendChild(inner);
      return box;
    }

    function infoList() { return U.el('div', { class: 'info-list' }); }

    function addRow(list, label, value) {
      list.appendChild(U.el('div', { class: 'info-row' }, [
        U.el('span', { class: 'info-label', text: label }),
        U.el('span', { class: 'info-value', text: value === null || value === undefined || value === '' ? '—' : String(value) })
      ]));
    }
  };
})();
