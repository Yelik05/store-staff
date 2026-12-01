/* 管理端 — 管理入口 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['admin-more'] = function () {
    var isSuper = Auth.isSuper && Auth.isSuper();
    var content = U.el('div');

    content.appendChild(U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '薪资、量化分、通知与门店设置统一收在这里；仅显示当前账号有权限的入口。' })
    ]));

    content.appendChild(group('人力', [
      item('money', '薪资管理', '每月录入、核对与批量发布', 'admin-salary.html'),
      item('star', '量化分管理', '打分、调整与批量发布', 'admin-score.html'),
      item('clock', '考勤台账', '月度出勤、月休与工时', 'admin-attendance.html')
    ]));

    var ops = [
      item('clipboard', '任务管理', '任务模板、执行与审核', 'admin-tasks.html'),
      item('bell', '通知管理', '发布公告、查看已读', 'admin-notices.html')
    ];
    if (isSuper) ops.push(item('clock', '效期配置', '效期规则与预警设置', 'admin-expiry.html'));
    content.appendChild(group('运营', ops));

    var sys = [item('shield', '健康证核验', '批量核验与到期提醒', 'admin-health-verify.html')];
    if (isSuper) sys.push(item('settings', '系统设置', '门店信息、权限与备份', 'admin-settings.html'));
    content.appendChild(group('系统', sys));

    var account = group('账号', [
      item('user', '员工端主页', '切换到员工端查看', 'profile.html')
    ]);
    var logout = U.el('button', {
      class: 'admin-menu-item', type: 'button',
      style: { width: '100%', background: 'transparent', border: '0', cursor: 'pointer', textAlign: 'left' },
      onclick: function () {
        UI.confirm({ title: '退出登录', message: '确认退出当前账号？', confirmText: '退出' }).then(function (yes) {
          if (!yes) return;
          var to = Auth.loginPage();
          api.logout().then(function () { location.replace(to); });
        });
      }
    }, [
      U.el('span', { class: 'admin-menu-ico', style: { background: '#6B625A' }, html: UI.icon('logout', 18) }),
      U.el('div', { class: 'admin-menu-main' }, [
        U.el('strong', { text: '退出登录' }),
        U.el('span', { text: '返回管理端登录页' })
      ]),
      U.el('span', { class: 'admin-menu-go', html: UI.icon('chevronRight', 16) })
    ]);
    account.appendChild(logout);
    content.appendChild(account);

    Layout.adminShell({ title: '管理', active: 'admin-more' }, content);

    function group(title, items) {
      var card = U.el('section', { class: 'card admin-menu-group' });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('h2', { class: 'card-title', text: title })
      ]));
      items.forEach(function (x) { card.appendChild(x); });
      return card;
    }

    function item(icon, title, desc, href) {
      return U.el('a', { class: 'admin-menu-item', href: href }, [
        U.el('span', { class: 'admin-menu-ico', html: UI.icon(icon, 18) }),
        U.el('div', { class: 'admin-menu-main' }, [
          U.el('strong', { text: title }),
          U.el('span', { text: desc })
        ]),
        U.el('span', { class: 'admin-menu-go', html: UI.icon('chevronRight', 16) })
      ]);
    }
  };
})();
