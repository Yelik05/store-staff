/* order-center.js — 门店订单列表公共能力：自动轮询、增量行更新、时间格式化 */
(function (global) {
  'use strict';

  var OrderCenter = {};

  /* 自动轮询：页面隐藏时暂停，回到前台立即补一次；支持 5–60 秒间隔 */
  function Poller(opts) {
    opts = opts || {};
    this.opts = opts;
    this.interval = Math.max(5, Math.min(60, Number(opts.intervalSec) || 8)) * 1000;
    this.timer = null;
    this.running = false;
    this.stopped = false;
    this.onVisibility = this.onVisibility.bind(this);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.schedule();
  }

  Poller.prototype.schedule = function () {
    if (this.stopped) return;
    var self = this;
    clearTimeout(this.timer);
    this.timer = setTimeout(function () { self.tick(); }, this.interval);
  };

  Poller.prototype.tick = function () {
    if (this.stopped) return;
    /* canRun 返回 false 时只重新排程，不发请求（例如正在输入搜索词） */
    if (document.hidden || this.running || (this.opts.canRun && !this.opts.canRun())) {
      this.schedule();
      return;
    }
    var self = this;
    this.running = true;
    Promise.resolve().then(function () {
      return self.opts.fetch();
    }).then(function (res) {
      if (!self.stopped) self.opts.onData(res);
    }).catch(function (e) {
      if (!self.stopped && self.opts.onError) self.opts.onError(e);
    }).then(function () {
      self.running = false;
      self.schedule();
    });
  };

  Poller.prototype.onVisibility = function () {
    if (!document.hidden && !this.stopped) {
      clearTimeout(this.timer);
      this.tick();
    }
  };

  Poller.prototype.refreshNow = function () {
    if (this.stopped) return;
    clearTimeout(this.timer);
    this.tick();
  };

  Poller.prototype.setIntervalSec = function (sec) {
    /* 只更新间隔，下一次 tick 结束后按新间隔重新排程，避免重复定时器 */
    this.interval = Math.max(5, Math.min(60, Number(sec) || 8)) * 1000;
  };

  Poller.prototype.stop = function () {
    this.stopped = true;
    clearTimeout(this.timer);
    document.removeEventListener('visibilitychange', this.onVisibility);
  };

  OrderCenter.poller = function (opts) { return new Poller(opts); };

  /* 增量更新列表：新增置顶并高亮，变化行只替换内容，消失行移除 */
  OrderCenter.renderList = function (container, rows, opts) {
    var existing = {};
    Array.prototype.forEach.call(container.querySelectorAll('[data-order-id]'), function (el) {
      existing[el.getAttribute('data-order-id')] = el;
    });

    var seen = {};
    var prev = null;
    var added = 0;
    var changed = 0;

    rows.forEach(function (item) {
      var key = String(opts.key(item));
      seen[key] = true;
      var sig = String(opts.signature ? opts.signature(item) : JSON.stringify(item));
      var el = existing[key];

      if (!el) {
        el = opts.row(item, true);
        el.setAttribute('data-order-id', key);
        el.setAttribute('data-sig', sig);
        if (opts.highlightNew !== false) {
          el.classList.add('oc-new');
          setTimeout(function () { el.classList.remove('oc-new'); }, 3000);
        }
        added++;
      } else if (el.getAttribute('data-sig') !== sig) {
        var fresh = opts.row(item, false);
        el.innerHTML = fresh.innerHTML;
        el.className = fresh.className;
        el.setAttribute('data-sig', sig);
        changed++;
      }

      var target = prev ? prev.nextSibling : container.firstChild;
      if (target !== el) container.insertBefore(el, target);
      prev = el;
    });

    Object.keys(existing).forEach(function (key) {
      if (seen[key]) return;
      var el = existing[key];
      if (el.parentNode) el.parentNode.removeChild(el);
    });

    return { added: added, changed: changed };
  };

  /* ---------- 订单卡片（三端共用） ---------- */

  OrderCenter.orderTone = function (s) {
    if (s === 80) return 'success';
    if (s === 20 || s === 99) return 'muted';
    if (s === 10) return 'info';
    return 'warn';
  };

  OrderCenter.channelClass = function (channel) {
    if (channel === 'delivery' || channel === 'groupbuy' || channel === 'miniapp') return 'is-' + channel;
    return 'is-other';
  };

  OrderCenter.titleOf = function (o) {
    if (o.pickUpNo) return '取餐号 ' + o.pickUpNo;
    if (o.daySn) return '当日序号 ' + o.daySn;
    return '订单 ' + String(o.orderId || '').slice(-4);
  };

  OrderCenter.fmtClock = function (v) {
    if (!v) return '—';
    var d = new Date(String(v).replace(' ', 'T'));
    if (isNaN(d.getTime())) return String(v);
    function pad(n) { return n < 10 ? '0' + n : String(n); }
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  };

  /* 卡片信息层级：渠道徽标 + 平台/取餐号 + 状态 → 配送/出餐提示 → 顾客 → 备注 → 商品行 → 合计 → 时间 */
  OrderCenter.buildCard = function (o, opts) {
    opts = opts || {};
    var can = !!opts.canAmount;
    var items = o.items || [];
    var qty = Number(o.totalQuantity || 0) || Number(o.itemCount || items.length || 0);

    var parts = [
      U.el('div', { class: 'oc-card-head' }, [
        U.el('div', { class: 'oc-card-title' }, [
          U.el('span', { class: 'oc-channel-badge ' + OrderCenter.channelClass(o.channel), text: o.channelName || '其他' }),
          U.el('span', { class: 'oc-card-platform', text: o.platformName || '' }),
          U.el('span', { class: 'oc-card-sep', text: '·' }),
          U.el('strong', { class: 'oc-card-pickup', text: OrderCenter.titleOf(o) })
        ]),
        U.el('div', { class: 'oc-card-status' }, [
          UI.badge(o.statusName || '—', OrderCenter.orderTone(o.status))
        ])
      ]),
      U.el('div', { class: 'oc-card-hint' }, [
        U.el('span', { text: o.orderTypeName || '' }),
        o.mealStageName ? U.el('span', { text: ' · ' + o.mealStageName }) : null
      ]),
      U.el('div', { class: 'oc-card-user' }, [
        U.el('span', { class: 'oc-card-user-name', text: o.userName || '顾客信息待同步' }),
        U.el('span', { class: 'oc-card-user-phone', text: o.phone || '—' })
      ])
    ];

    if (o.desc) {
      parts.push(U.el('div', { class: 'oc-card-remark', title: o.desc }, [
        U.el('span', { class: 'oc-card-remark-label', text: '备注：' }),
        U.el('span', { text: o.desc })
      ]));
    }

    if (items.length) {
      var itemBox = U.el('div', { class: 'oc-card-items' + (can ? '' : ' no-amount') });
      items.forEach(function (it) {
        var row = U.el('div', { class: 'oc-item' }, [
          U.el('div', { class: 'oc-item-name', title: it.name, text: it.name }),
          U.el('div', { class: 'oc-item-qty', text: '×' + it.count })
        ]);
        if (can) {
          row.appendChild(U.el('div', {
            class: 'oc-item-amt',
            text: it.total === null || it.total === undefined ? '—' : '¥' + U.money(it.total)
          }));
        }
        itemBox.appendChild(row);
      });
      if (o.itemCount > items.length) {
        itemBox.appendChild(U.el('div', {
          class: 'oc-item-more small muted',
          text: '另有 ' + (o.itemCount - items.length) + ' 项商品，点击查看详情'
        }));
      }
      parts.push(itemBox);
    }

    parts.push(U.el('div', { class: 'oc-card-total' }, [
      U.el('span', { class: 'oc-card-qty', text: '共 ' + qty + ' 件' }),
      can
        ? U.el('span', { class: 'oc-card-money' }, [
            U.el('span', { class: 'oc-money-total', text: '合计 ¥' + U.money(o.totalAmount || 0) }),
            U.el('strong', { class: 'oc-money-income', text: '预计收入 ¥' + U.money(o.income || 0) })
          ])
        : U.el('span', { class: 'oc-card-money is-muted', text: '金额仅店长 / 店助可见' })
    ]));

    parts.push(U.el('div', { class: 'oc-card-meta' }, [
      U.el('span', { text: '下单 ' + OrderCenter.fmtClock(o.estimatedTime) }),
      U.el('span', { text: '出餐 ' + (o.mealTime ? OrderCenter.fmtClock(o.mealTime) : '—') }),
      U.el('span', { class: 'oc-meta-order mono', text: '订单号 ' + (o.orderId || '') })
    ]));

    return U.el('article', {
      class: 'oc-card', role: 'button', tabindex: '0',
      'aria-label': '查看订单 ' + (o.orderId || '')
    }, parts);
  };

  OrderCenter.fmtTime = function (v) {
    if (!v) return '—';
    return U.fmtTime(String(v).replace(' ', 'T')) || String(v);
  };

  OrderCenter.updatedText = function (date) {
    var d = date || new Date();
    function pad(n) { return n < 10 ? '0' + n : String(n); }
    return '最后更新 ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  };

  OrderCenter.listSignature = function (o) {
    return [
      o.status, o.statusName, o.refunded ? 1 : 0,
      o.mealStage, o.mealStageName, o.estimatedTime, o.mealTime,
      o.income === null || o.income === undefined ? '' : o.income,
      o.totalAmount === null || o.totalAmount === undefined ? '' : o.totalAmount,
      o.totalQuantity || 0, o.itemCount || 0,
      o.userName || '', o.phone || '', o.desc || '',
      o.payMethod || '', o.channel || '',
      o.items ? JSON.stringify(o.items) : ''
    ].join('|');
  };

  global.OrderCenter = OrderCenter;
})(window);
