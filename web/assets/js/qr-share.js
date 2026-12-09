/* qr-share.js — 顾客订单查询二维码：渲染到 Canvas、下载 PNG、弹窗展示 */
(function (global) {
  'use strict';

  function ensure() {
    if (typeof global.qrcode !== 'function') throw new Error('二维码组件未加载');
    return global.qrcode;
  }

  /* 生成二维码 Canvas；size 为期望像素，margin 为静区模块数 */
  function canvas(text, size, margin) {
    var qr = ensure()(0, 'M');
    qr.addData(String(text));
    qr.make();

    var count = qr.getModuleCount();
    margin = margin === undefined ? 4 : margin;
    size = size || 320;
    var cell = Math.max(2, Math.floor(size / (count + margin * 2)));
    var px = cell * (count + margin * 2);

    var c = document.createElement('canvas');
    c.width = px;
    c.height = px;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = '#111111';
    for (var r = 0; r < count; r++) {
      for (var col = 0; col < count; col++) {
        if (qr.isDark(r, col)) {
          ctx.fillRect((col + margin) * cell, (r + margin) * cell, cell, cell);
        }
      }
    }
    c.setAttribute('data-qr', String(text));
    return c;
  }

  function download(c, name) {
    var a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = name || 'qr.png';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); }, 0);
  }

  /* data: { url, shopId, store: { name, shortName } } */
  function modal(data) {
    data = data || {};
    var url = data.url || '';
    if (!url) return;

    var c = canvas(url, 260, 4);
    c.style.width = '220px';
    c.style.height = '220px';
    c.style.maxWidth = '70vw';
    c.style.maxHeight = '70vw';

    var store = (data.store && (data.store.shortName || data.store.name)) || '本店';
    var body = U.el('div', { class: 'qr-share' }, [
      U.el('div', { class: 'qr-share-canvas' }, [c]),
      U.el('div', { class: 'qr-share-store', text: store }),
      U.el('div', { class: 'qr-share-hint', text: '顾客扫码后输入下单手机号，查询本店近 30 天订单。' }),
      U.el('div', { class: 'qr-share-url mono', text: url })
    ]);

    UI.openModal({
      title: '顾客订单查询码',
      subtitle: '打印张贴在收银台或取餐区',
      body: body,
      footer: [
        {
          text: '下载 PNG',
          class: 'btn-primary',
          close: false,
          onClick: function () {
            download(c, 'customer-query-' + (data.shopId || 'store') + '.png');
          }
        },
        { text: '关闭', class: 'btn-ghost' }
      ]
    });
  }

  global.QrShare = { canvas: canvas, download: download, modal: modal };
})(window);
