/* 顾客取餐进度 — 免登录，手机号查询本店近 30 天订单，停留期间自动刷新 */
(function () {
  'use strict';

  var API = 'api.php';
  var UNIFIED = '未查询到订单，请确认手机号或稍后再试；仍查不到请联系门店';
  var state = {
    store: null, days: 30, featured: null, history: [], banner: null,
    token: '', refreshSec: 20, phone: '', shop: '',
    timer: null, sig: '', prev: null, liveTimer: null, refreshing: false
  };
  var els = {};

  init();

  function init() {
    els.phone = document.getElementById('q-phone');
    els.search = document.getElementById('q-search-card');
    els.submit = document.getElementById('q-submit');
    els.error = document.getElementById('q-error');
    els.progress = document.getElementById('q-progress');
    els.featured = document.getElementById('q-featured');
    els.status = document.getElementById('q-status');
    els.pickup = document.getElementById('q-pickup');
    els.ahead = document.getElementById('q-ahead');
    els.live = document.getElementById('q-live');
    els.info = document.getElementById('q-featured-info');
    els.historyList = document.getElementById('q-history-list');
    els.historyCount = document.getElementById('q-history-count');
    els.empty = document.getElementById('q-empty');
    els.reset = document.getElementById('q-reset');
    els.store = document.getElementById('q-store');
    els.heroStore = document.getElementById('q-hero-store');
    els.footerStore = document.getElementById('q-footer-store');
    els.banner = document.getElementById('q-banner');
    els.bannerImg = document.getElementById('q-banner-img');
    if (els.bannerImg) {
      els.bannerImg.addEventListener('error', function () {
        if (els.banner) els.banner.hidden = true;
      });
    }

    try {
      state.shop = new URLSearchParams(window.location.search).get('shop') || '';
    } catch (e) {
      state.shop = '';
    }

    els.phone.addEventListener('input', function () {
      var v = this.value.replace(/\D/g, '').slice(0, 11);
      if (v !== this.value) this.value = v;
      hideError();
    });
    els.phone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); query(); }
    });
    els.submit.addEventListener('click', query);
    els.reset.addEventListener('click', reset);

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.token) refreshNow();
    });

    api('customer.meta', {}).then(function (d) {
      if (!d) return;
      state.store = d.store || null;
      state.days = d.days || 30;
      state.banner = d.banner || null;
      paintStore();
      renderBanner();
    }).catch(function () {});
  }

  function paintStore() {
    var s = state.store || {};
    var name = s.shortName || s.name || '本店';
    els.store.textContent = name + ' · 近 ' + state.days + ' 天订单';
    if (els.heroStore) els.heroStore.textContent = name;
    els.footerStore.textContent = [s.name || name, s.code || ''].filter(Boolean).join(' · ');
  }

  function query() {
    var phone = els.phone.value.trim();
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      showError('请输入正确的 11 位手机号');
      els.phone.focus();
      return;
    }

    stopRefresh();
    clearLive();
    hideError();
    els.progress.hidden = true;
    els.empty.hidden = true;
    setLoading(true);
    state.phone = phone;

    api('customer.query', { phone: phone, shop: state.shop }).then(function (d) {
      setLoading(false);
      if (!d || !d.featured) {
        showError(UNIFIED);
        return;
      }
      state.token = d.token || '';
      state.refreshSec = d.refreshSec || 20;
      state.sig = '';
      state.prev = null;
      render(d, false);
      startRefresh();
    }).catch(function () {
      setLoading(false);
      showError(UNIFIED);
    });
  }

  function reset() {
    stopRefresh();
    clearLive();
    state.phone = '';
    state.token = '';
    state.featured = null;
    state.history = [];
    state.sig = '';
    state.prev = null;
    state.refreshing = false;
    els.phone.value = '';
    els.phone.disabled = false;
    if (els.search) els.search.hidden = false;
    els.progress.hidden = true;
    els.empty.hidden = true;
    hideError();
    els.phone.focus();
  }

  function setLoading(loading) {
    els.submit.disabled = loading;
    els.phone.disabled = loading;
    els.submit.textContent = loading ? '查询中…' : '查询';
  }

  function showError(msg) {
    if (els.search) els.search.hidden = false;
    els.error.textContent = msg;
    els.error.hidden = false;
    els.progress.hidden = true;
  }

  function hideError() {
    els.error.hidden = true;
    els.error.textContent = '';
  }

  function render(d, isRefresh) {
    if (d.store) state.store = d.store;
    if (d.days) state.days = d.days;
    if (d.banner !== undefined) state.banner = d.banner;
    state.featured = d.featured;
    state.history = d.history || [];
    paintStore();
    renderBanner();

    var sig = JSON.stringify({
      f: [d.featured.orderId, d.featured.statusLabel, d.featured.pickUpNo, d.featured.aheadCount, d.featured.mealTime, d.featured.items],
      h: (d.history || []).map(function (o) {
        return [o.orderId, o.statusLabel, o.pickUpNo, o.userPaidAmount];
      })
    });
    if (isRefresh && sig === state.sig) return;

    renderFeatured(d.featured);
    renderInfo(d.featured);
    renderHistory(d.history || []);

    if (isRefresh && state.prev) {
      if (state.prev.orderId !== d.featured.orderId) {
        showLive('已更新为最新订单，取餐号 ' + pickupText(d.featured));
      } else if (state.prev.pickUpNo !== d.featured.pickUpNo) {
        showLive('取餐号已更新为 ' + pickupText(d.featured));
      } else if (state.prev.statusLabel !== d.featured.statusLabel) {
        showLive('订单状态已更新：' + d.featured.statusLabel);
      }
    }

    state.sig = sig;
    state.prev = d.featured;
    if (els.search) els.search.hidden = true;
    els.progress.hidden = false;
    els.empty.hidden = true;
    hideError();
  }

  function renderBanner() {
    var a = els.banner;
    var img = els.bannerImg;
    if (!a || !img) return;
    var b = state.banner;
    if (!b || !b.enabled || !b.image || !/^https?:\/\//i.test(b.link || '')) {
      a.hidden = true;
      a.removeAttribute('href');
      img.removeAttribute('src');
      return;
    }
    a.href = b.link;
    a.hidden = false;
    if (img.getAttribute('src') !== b.image) img.src = b.image;
  }

  function renderFeatured(f) {
    els.status.textContent = f.statusLabel || '备餐中';
    els.status.className = 'q-status-pill is-' + (f.progressState || 'preparing');
    els.pickup.textContent = pickupText(f);

    var active = f.progressState === 'preparing' || f.progressState === 'pending';
    if (active && f.aheadCount !== null && f.aheadCount !== undefined) {
      els.ahead.hidden = false;
      els.ahead.textContent = Number(f.aheadCount) > 0
        ? '前方还有 ' + f.aheadCount + ' 单'
        : '前方暂无排队，请稍候';
    } else {
      els.ahead.hidden = true;
      els.ahead.textContent = '';
    }
  }

  function renderInfo(f) {
    els.info.innerHTML = '';
    var items = f.items || [];

    var itemBox = U.el('div', { class: 'q-info-section' });
    itemBox.appendChild(U.el('div', { class: 'card-title', text: '商品明细' }));
    items.forEach(function (it) {
      itemBox.appendChild(U.el('div', { class: 'q-detail-item' }, [
        U.el('span', { class: 'q-detail-item-name', text: it.name + ' ×' + it.count }),
        U.el('span', { class: 'q-detail-item-amount', text: '¥' + U.money(it.total || 0) })
      ]));
    });
    if (f.itemCount > items.length) {
      itemBox.appendChild(U.el('div', { class: 'q-more', text: '另有 ' + (f.itemCount - items.length) + ' 项商品未显示' }));
    }
    els.info.appendChild(itemBox);

    var payBox = U.el('div', { class: 'q-info-section' });
    payBox.appendChild(U.el('div', { class: 'card-title', text: '金额' }));
    payBox.appendChild(infoRow('商品总额', '¥' + U.money(f.totalAmount || 0)));
    payBox.appendChild(infoRow('优惠金额', '¥' + U.money(f.discountAmount || 0)));
    payBox.appendChild(infoRow('实付金额', '¥' + U.money(f.userPaidAmount || 0), true));
    els.info.appendChild(payBox);

    var s = state.store || {};
    var infoBox = U.el('div', { class: 'q-info-section' });
    infoBox.appendChild(U.el('div', { class: 'card-title', text: '订单信息' }));
    infoBox.appendChild(infoRow('下单时间', fmtFull(f.estimatedTime)));
    infoBox.appendChild(infoRow('取餐方式', f.fulfillment || f.orderTypeName || '—'));
    infoBox.appendChild(infoRow('门店', [s.shortName || s.name, s.code].filter(Boolean).join(' · ') || '—'));
    infoBox.appendChild(infoRow('取餐号', pickupText(f)));
    if (f.mealTime) infoBox.appendChild(infoRow('出餐时间', fmtFull(f.mealTime)));
    els.info.appendChild(infoBox);
  }

  function renderHistory(list) {
    els.historyList.innerHTML = '';
    els.historyCount.textContent = list.length ? list.length + ' 单' : '';
    if (!list.length) {
      els.historyList.appendChild(U.el('p', { class: 'q-muted q-history-empty', text: '暂无其他历史订单' }));
      return;
    }
    list.forEach(function (o) {
      els.historyList.appendChild(historyCard(o));
    });
  }

  function historyCard(o) {
    var items = o.items || [];
    var shown = items.slice(0, 2);
    var box = U.el('div', { class: 'q-items' });
    shown.forEach(function (it) {
      box.appendChild(U.el('div', { class: 'q-item' }, [
        U.el('span', { class: 'q-item-name', title: it.name, text: it.name }),
        U.el('span', { class: 'q-item-qty', text: '×' + it.count })
      ]));
    });

    var card = U.el('article', { class: 'card q-order', role: 'button', tabindex: '0' }, [
      U.el('div', { class: 'q-order-head' }, [
        U.el('span', { class: 'q-order-time', text: fmtDateTime(o.estimatedTime) }),
        U.el('span', { class: 'badge ' + statusBadgeClass(o.progressState), text: o.statusLabel || o.statusName || '—' })
      ]),
      U.el('div', { class: 'q-order-tags' }, [
        U.el('span', { class: 'badge ' + channelBadgeClass(o.channel), text: o.channelName || '其他' }),
        U.el('span', { class: 'badge badge-muted', text: '取餐号 ' + pickupText(o) }),
        o.refunded ? U.el('span', { class: 'badge badge-danger', text: '已退款' }) : null
      ]),
      box,
      U.el('div', { class: 'q-order-foot' }, [
        U.el('span', { text: '共 ' + (Number(o.totalQuantity || 0) || Number(o.itemCount || 0) || 0) + ' 件' }),
        U.el('span', { class: 'q-pay', text: '实付 ¥' + U.money(o.userPaidAmount || 0) })
      ])
    ]);
    if (o.itemCount > shown.length) {
      card.appendChild(U.el('div', { class: 'q-more', text: '另有 ' + (o.itemCount - shown.length) + ' 项商品，点击查看详情' }));
    }
    card.addEventListener('click', function () { openDetail(o); });
    card.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(o); }
    });
    return card;
  }

  function openDetail(o) {
    var items = o.items || [];
    var body = U.el('div');

    body.appendChild(U.el('div', { class: 'q-detail-head' }, [
      U.el('div', {}, [
        U.el('div', { class: 'q-detail-amount', text: '实付 ¥' + U.money(o.userPaidAmount || 0) }),
        U.el('div', { class: 'q-detail-meta', text: [o.channelName, o.orderTypeName, o.statusLabel || o.statusName].filter(Boolean).join(' · ') })
      ]),
      U.el('div', { class: 'q-detail-meta' }, [
        U.el('div', { text: '下单 ' + fmtDateTime(o.estimatedTime) }),
        U.el('div', { text: '取餐号 ' + pickupText(o) })
      ])
    ]));

    var itemSection = U.el('div', { class: 'q-detail-section' });
    itemSection.appendChild(U.el('div', { class: 'q-detail-title', text: '商品明细' }));
    items.forEach(function (it) {
      itemSection.appendChild(U.el('div', { class: 'q-detail-item' }, [
        U.el('span', { class: 'q-detail-item-name', text: it.name + ' ×' + it.count }),
        U.el('span', { class: 'q-detail-item-amount', text: '¥' + U.money(it.total || 0) })
      ]));
    });
    if (o.itemCount > items.length) {
      itemSection.appendChild(U.el('div', { class: 'q-more', text: '另有 ' + (o.itemCount - items.length) + ' 项商品未显示' }));
    }
    body.appendChild(itemSection);

    var paySection = U.el('div', { class: 'q-detail-section' });
    paySection.appendChild(U.el('div', { class: 'q-detail-title', text: '金额' }));
    paySection.appendChild(infoRow('商品总额', '¥' + U.money(o.totalAmount || 0)));
    paySection.appendChild(infoRow('优惠金额', '¥' + U.money(o.discountAmount || 0)));
    paySection.appendChild(infoRow('实付金额', '¥' + U.money(o.userPaidAmount || 0), true));
    body.appendChild(paySection);

    var orderSection = U.el('div', { class: 'q-detail-section' });
    orderSection.appendChild(U.el('div', { class: 'q-detail-title', text: '订单信息' }));
    orderSection.appendChild(infoRow('下单时间', fmtFull(o.estimatedTime)));
    orderSection.appendChild(infoRow('取餐方式', o.fulfillment || o.orderTypeName || '—'));
    if (o.mealTime) orderSection.appendChild(infoRow('出餐时间', fmtFull(o.mealTime)));
    orderSection.appendChild(infoRow('订单状态', o.statusLabel || o.statusName || '—'));
    orderSection.appendChild(infoRow('订单编号', o.orderId || '—'));
    body.appendChild(orderSection);

    UI.openModal({
      title: '订单详情',
      subtitle: o.channelName || '',
      body: body,
      footer: [{ text: '关闭', class: 'btn-ghost' }]
    });
  }

  function infoRow(label, value, strong) {
    return U.el('div', { class: 'info-row' + (strong ? ' q-info-total' : '') }, [
      U.el('span', { class: 'info-label', text: label }),
      U.el('span', { class: 'info-value', text: value })
    ]);
  }

  /* ---------------- 自动刷新 ---------------- */

  function startRefresh() {
    stopRefresh();
    if (!state.token) return;
    var sec = Math.max(15, Math.min(30, Number(state.refreshSec) || 20));
    state.timer = setTimeout(function () {
      if (document.hidden) { startRefresh(); return; }
      refreshNow();
    }, sec * 1000);
  }

  function stopRefresh() {
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
  }

  function refreshNow() {
    if (!state.token || state.refreshing) return;
    stopRefresh();
    state.refreshing = true;
    api('customer.refresh', { token: state.token }).then(function (d) {
      state.refreshing = false;
      if (!d || !d.featured) {
        stopRefresh();
        showLive('订单已不在查询范围内，请重新输入手机号');
        return;
      }
      render(d, true);
      startRefresh();
    }).catch(function (e) {
      state.refreshing = false;
      if (e && e.code === 'REFRESH_EXPIRED') {
        stopRefresh();
        showLive('查询已过期，请重新输入手机号');
      } else {
        startRefresh();
      }
    });
  }

  function showLive(msg) {
    if (!msg) return;
    els.live.textContent = msg;
    els.live.hidden = false;
    if (state.liveTimer) clearTimeout(state.liveTimer);
    state.liveTimer = setTimeout(function () {
      els.live.hidden = true;
      els.live.textContent = '';
    }, 8000);
  }

  function clearLive() {
    if (state.liveTimer) clearTimeout(state.liveTimer);
    state.liveTimer = null;
    if (els.live) {
      els.live.hidden = true;
      els.live.textContent = '';
    }
  }

  /* ---------------- 工具 ---------------- */

  function pickupText(o) {
    return o.pickUpNo || (o.daySn ? String(o.daySn) : '—');
  }

  function channelBadgeClass(channel) {
    if (channel === 'delivery') return 'badge-info';
    if (channel === 'groupbuy') return 'badge-warn';
    if (channel === 'miniapp') return 'badge-brand';
    return 'badge-muted';
  }

  function statusBadgeClass(state) {
    if (state === 'completed') return 'badge-success';
    if (state === 'served') return 'badge-info';
    if (state === 'cancelled' || state === 'refunded') return 'badge-muted';
    if (state === 'pending') return 'badge-warn';
    return 'badge-brand';
  }

  function fmtDateTime(v) {
    if (!v) return '—';
    var d = new Date(String(v).replace(' ', 'T'));
    if (isNaN(d.getTime())) return String(v);
    function p(n) { return n < 10 ? '0' + n : String(n); }
    return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function fmtFull(v) {
    if (!v) return '—';
    var d = new Date(String(v).replace(' ', 'T'));
    if (isNaN(d.getTime())) return String(v);
    function p(n) { return n < 10 ? '0' + n : String(n); }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function api(action, params) {
    return fetch(API + '?action=' + encodeURIComponent(action), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params || {})
    }).then(function (res) {
      return res.text().then(function (text) {
        var json = null;
        try { json = JSON.parse(text); } catch (e) { json = null; }
        if (!json || !json.ok) {
          var err = new Error(UNIFIED);
          err.code = json && json.code;
          throw err;
        }
        return json.data;
      });
    }).catch(function (e) {
      if (e && e.code) throw e;
      var err = new Error(UNIFIED);
      throw err;
    });
  }
})();
