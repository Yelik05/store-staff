/* 员工端 — 宿舍管理：宿舍相关功能入口 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['dorm-manage'] = function () {
    var content = U.el('div');
    Layout.staffShell({ title: '宿舍管理', back: 'profile.html', active: 'profile' }, content);

    content.appendChild(U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '宿舍相关服务统一收在这里，点击入口查看详情。' })
    ]));

    var card = U.el('div', { class: 'card' });
    var link = U.el('a', {
      href: 'dorm.html',
      style: {
        display: 'flex', alignItems: 'center', gap: '12px',
        padding: '16px', textDecoration: 'none', color: 'inherit'
      }
    }, [
      U.el('span', { class: 'icon-tile', html: UI.icon('money', 22) }),
      U.el('div', { style: { flex: '1', minWidth: '0' } }, [
        U.el('strong', { text: '水电费公示', style: { display: 'block', fontSize: '15px' } }),
        U.el('span', { class: 'small muted', text: '查看每月宿舍水电费、扫码支付与支付记录' })
      ]),
      U.el('span', { class: 'muted', html: UI.icon('chevronRight', 18) })
    ]);
    card.appendChild(link);
    content.appendChild(card);
  };
})();
