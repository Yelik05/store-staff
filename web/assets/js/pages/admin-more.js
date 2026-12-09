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

    var people = [
      item('users', '档案', '员工档案与详情', 'admin-staff.html'),
      item('clock', '考勤', '月度出勤、月休与工时', 'admin-attendance.html'),
      item('money', '薪资', '每月录入、核对与批量发布', 'admin-salary.html'),
      item('star', '量化分', '打分、调整与批量发布', 'admin-score.html'),
      item('check', '审批中心', '排休、报销、涨薪等审批', 'admin-approvals.html')
    ];
    if (isSuper) {
      people.splice(1, 0, item('shield', '健康证', '批量核验与到期提醒', 'admin-health-verify.html'));
      people.push(item('money', '报销', '报销单审核与管理', 'admin-reimburse.html'));
    }
    content.appendChild(group('人员管理', people));

    var ops = [
      item('file', '门店订单', '同步订单与出餐，按日期查看', 'admin-orders.html'),
      item('bell', '通知消息', '发布公告、查看已读', 'admin-notices.html'),
      item('clipboard', '任务管理', '任务模板、执行与审核', 'admin-tasks.html'),
      item('clock', '出餐记录', '出餐流水与播报队列', 'admin-meals.html')
    ];
    if (isSuper) ops.splice(1, 0, item('clock', '效期配置', '效期规则与预警设置', 'admin-expiry.html'));
    content.appendChild(group('门店运营', ops));

    if (isSuper) {
      content.appendChild(group('宿舍管理', [
        item('home', '宿舍水电', '公示账单、确认收款', 'admin-dorm.html')
      ]));
    }

    var sys = [];
    if (isSuper) {
      sys = [
        item('refresh', '门店助手', '账号、同步频率与同步状态', 'admin-order-sync.html'),
        item('bell', '运营通', '账号密码、同步开关与同步日志', 'admin-ops-sync.html'),
        item('megaphone', '播报设置', '出餐取餐、订单与运营通播报、队列与补报', 'admin-broadcast.html'),
        item('bell', '飞书推送', '按类型配置开关、目标与文案', 'admin-feishu.html'),
        item('settings', '飞鹅配置', '飞鹅云打印机、纸张与份数', 'admin-feie.html'),
        item('settings', '系统设置', '基础信息、权限管理与数据安全', 'admin-settings.html'),
        item('clock', 'HR 同步', '排班、考勤日报 Cookie 与同步状态', 'admin-hr-sync.html')
      ];
    }
    if (sys.length) content.appendChild(group('系统设置', sys));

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
