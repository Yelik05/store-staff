/* 管理端 — 订单详情（含菜品、支付、出餐记录与原始数据） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['admin-order-detail'] = function (ctx) {
    ctx = ctx || {};
    var orderId = (ctx.params && ctx.params.orderId) || '';
    var backDate = (ctx.params && ctx.params.date) || U.today();
    var content = U.el('div');
    var head = U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '订单 ' + (orderId || '—') }),
      U.el('div', { class: 'page-actions' }, [
        U.el('a', { class: 'btn btn-ghost btn-sm', href: 'admin-orders.html?date=' + encodeURIComponent(backDate), text: '返回订单列表' })
      ])
    ]);
    content.appendChild(head);
    var body = U.el('div');
    content.appendChild(body);
    Layout.adminShell({ title: '订单详情', active: 'admin-orders' }, content);

    if (!orderId) {
      body.appendChild(UI.errorState({ message: '缺少订单号，请从门店订单列表进入。', onRetry: function () { location.href = 'admin-orders.html'; } }));
      return;
    }

    body.appendChild(U.el('div', { class: 'card-body' }, [UI.skeleton(5)]));
    api.orderGet(orderId).then(function (res) {
      body.innerHTML = '';
      paint(res.order || {}, res.raw || {}, res.detail || {});
    }).catch(function (e) {
      body.innerHTML = '';
      body.appendChild(UI.errorState({ message: e.message, onRetry: function () { location.reload(); } }));
    });

    function paint(order, raw, detail) {
      var base = raw.orderBaseInfo || {};
      var pay = raw.payInfo || {};
      var user = raw.userInfo || {};
      var meal = raw.mealLog || {};
      var userOut = detail.user || {};
      var deliveryOut = detail.delivery || {};

      var stats = U.el('div', { class: 'stat-grid' });
      stats.appendChild(stat('实收金额', '¥' + U.money(order.income), order.statusName));
      stats.appendChild(stat('用户实付', '¥' + U.money(order.userPaidAmount), order.platformName + ' · ' + order.orderTypeName));
      stats.appendChild(stat('商品总额', '¥' + U.money(order.totalAmount), '优惠 ¥' + U.money(order.discountAmount)));
      stats.appendChild(stat('出餐状态', order.mealStatusName, order.mealTime ? U.fmtTime(order.mealTime) : '暂无出餐时间'));
      body.appendChild(stats);

      body.appendChild(card('订单信息', [
        kv('订单号', order.orderId),
        kv('取餐号', order.pickUpNo || (order.daySn ? String(order.daySn) : '—')),
        kv('平台 / 类型', order.platformName + ' / ' + order.orderTypeName),
        kv('订单状态', order.statusName),
        kv('下单时间', U.fmtTime(order.estimatedTime) || '—'),
        kv('完成时间', U.fmtTime(order.completedTime) || '—'),
        kv('备注', order.desc || '—'),
        kv('用户 / 电话', [userOut.name, userOut.phone].filter(Boolean).join(' / ') || [order.userName, order.phone].filter(Boolean).join(' / ') || '—'),
        kv('桌号', [order.deskName, order.deccaName].filter(Boolean).join(' / ') || '—'),
        kv('详情同步', U.fmtTime(order.detailSyncedAt) || '尚未同步详情')
      ]));

      var products = raw.productInfo || raw.products || raw.orderProducts || [];
      if (Array.isArray(products) && products.length) {
        var table = U.el('table', { class: 'data-table' });
        table.innerHTML = '<thead><tr><th>商品</th><th>分组</th><th>数量</th><th>单价</th><th>小计</th></tr></thead>';
        var tbody = U.el('tbody');
        products.forEach(function (p) {
          var name = [p.spuName || p.name || '', p.skuName || ''].filter(Boolean).join(' · ') || ('商品 ' + (p.spuId || ''));
          var count = p.skuCount !== undefined ? p.skuCount : (p.count || p.quantity || p.num || 1);
          var price = p.skuPrice !== undefined ? p.skuPrice : (p.price !== undefined ? p.price : (p.unitPrice !== undefined ? p.unitPrice : 0));
          var total = p.itemTotalPrice !== undefined ? p.itemTotalPrice : (p.totalPrice !== undefined ? p.totalPrice : (p.amount !== undefined ? p.amount : Number(price) * Number(count)));
          var tr = U.el('tr');
          tr.appendChild(U.el('td', { text: name }));
          tr.appendChild(U.el('td', { class: 'small', text: p.groupName || '—' }));
          tr.appendChild(U.el('td', { text: String(count) }));
          tr.appendChild(U.el('td', { text: '¥' + U.money(price) }));
          tr.appendChild(U.el('td', { text: '¥' + U.money(total) }));
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        body.appendChild(card('菜品明细', [table]));
      } else {
        body.appendChild(card('菜品明细', [U.el('p', { class: 'muted small', text: '暂无菜品明细；该订单可能尚未同步详情，或接口未返回菜品字段。' })]));
      }

      body.appendChild(card('支付信息', [
        kv('商品总额', '¥' + U.money(pay.totalAmount !== undefined ? pay.totalAmount : order.totalAmount)),
        kv('用户实付', '¥' + U.money(pay.userPaidAmount !== undefined ? pay.userPaidAmount : order.userPaidAmount)),
        kv('优惠金额', '¥' + U.money(pay.discountAmount !== undefined ? pay.discountAmount : order.discountAmount)),
        kv('实收金额', '¥' + U.money(pay.income !== undefined ? pay.income : order.income)),
        kv('平台服务费', pay.platformServiceFee !== undefined ? '¥' + U.money(pay.platformServiceFee) : '—'),
        kv('支付方式', pay.payTypeStr || pay.payType || '—'),
        kv('商品件数', pay.totalQuantity !== undefined ? String(pay.totalQuantity) : '—'),
        kv('余额信息', pay.balanceInfo ? JSON.stringify(pay.balanceInfo) : '—')
      ]));

      var delivery = Array.isArray(raw.deliveryInfo) ? (raw.deliveryInfo[0] || {}) : (raw.deliveryInfo || {});
      var deliveryCfg = raw.deliveryConfig || {};
      var addr = base.addressDTO || {};
      var userName = userOut.name || user.userName || base.userName || addr.recipientName || order.userName || '未留名';
      var userPhone = userOut.phone || user.phone || base.phone || addr.recipientPhone || base.privacyPhone || order.phone || '';
      var phonePrivacy = userOut.phonePrivacy !== undefined
        ? !!userOut.phonePrivacy
        : (!!userPhone && !base.phone && !user.phone && (userPhone === addr.recipientPhone || userPhone === base.privacyPhone));
      var deliveryType = deliveryOut.type || deliveryCfg.deliveryTypeStr || deliveryCfg.deliveryTypeName || order.orderTypeName || '—';
      var deliveryAddress = deliveryOut.address || delivery.deliveryAddress || delivery.address || addr.recipientAddress || '';
      if (!deliveryAddress) deliveryAddress = [addr.recipientProvince, addr.recipientCity, addr.recipientArea].filter(Boolean).join('');
      var deliveryName = deliveryOut.name || delivery.deliveryName || '';
      var deliveryPhone = deliveryOut.phone || delivery.deliveryPhone || '';
      body.appendChild(card('用户与配送', [
        kv('用户', userName),
        kv('电话', userPhone ? (userPhone + (phonePrivacy ? '（平台隐私号）' : '')) : '—'),
        kv('配送方式', deliveryType),
        kv('配送地址', deliveryAddress || '—'),
        kv('配送员', [deliveryName, deliveryPhone].filter(Boolean).join(' / ') || '—')
      ]));

      body.appendChild(card('出餐记录', [
        kv('出餐状态', meal.mealStatus !== undefined ? order.mealStatusName : '—'),
        kv('预计出餐', fmtTs(meal.predictMealTime)),
        kv('实际出餐', fmtTs(meal.mealTime)),
        kv('操作来源', meal.operate || '—'),
        kv('是否延迟', meal.delayComplete ? '是' : '否'),
        kv('出餐来源', meal.mealSource || '—')
      ]));

      var rawBox = U.el('pre', { class: 'small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: '420px', overflow: 'auto' }, text: JSON.stringify(raw, null, 2) });
      var details = U.el('details', {}, [U.el('summary', { text: '查看原始 JSON（排障用）' }), rawBox]);
      body.appendChild(card('原始数据', [details]));
    }

    function card(title, children) {
      var c = U.el('div', { class: 'card', style: { marginBottom: '14px' } });
      c.appendChild(U.el('div', { class: 'card-head' }, [U.el('h3', { class: 'card-title', text: title })]));
      var b = U.el('div', { class: 'card-body' });
      children.forEach(function (x) { if (x) b.appendChild(x); });
      c.appendChild(b);
      return c;
    }

    function kv(label, value) {
      return U.el('div', { class: 'info-row' }, [
        U.el('span', { class: 'info-label', text: label }),
        U.el('span', { class: 'info-value', text: value === null || value === undefined || value === '' ? '—' : String(value) })
      ]);
    }

    function stat(label, value, sub) {
      return U.el('div', { class: 'stat-card' }, [
        U.el('div', { class: 'stat-label', text: label }),
        U.el('div', { class: 'stat-value', text: value }),
        U.el('div', { class: 'stat-sub', text: sub || '' })
      ]);
    }

    function fmtTs(v) {
      if (v === null || v === undefined || v === '') return '—';
      if (typeof v === 'number' || /^\d{10,}$/.test(String(v))) {
        var n = Number(v);
        if (n > 1e12) n = n / 1000;
        return U.fmtTime(new Date(n * 1000).toISOString());
      }
      return U.fmtTime(String(v).replace(' ', 'T')) || String(v);
    }
  };
})();
