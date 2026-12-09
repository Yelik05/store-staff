/* 员工端 — 全部功能（信息架构二级页：冷门功能统一收口，按业务分组） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['features'] = function () {
    var ses = Auth.current() || {};
    var me = (Store.getStaff && Store.getStaff(ses.staffId)) || {};
    var isSuper = !!(Auth.isSuper && Auth.isSuper());
    var isAdmin = !!(Auth.isAdmin && Auth.isAdmin());
    var isPartTime = !!(me.employmentType && me.employmentType !== '全职');
    var hasDorm = !!me.dorm;

    var GROUPS = [
      {
        title: '审批管理',
        superOnly: true,
        icon: 'check',
        items: [
          { href: 'approval-center.html', icon: 'check', label: '审批中心', desc: '排班、报销、涨薪、任务、信息修改' }
        ]
      },
      {
        title: '食安管理',
        icon: 'shield',
        items: [
          { href: 'food-safety-inspection.html', icon: 'clipboard', label: '门店巡检', desc: '巡检任务与不合格项整改' },
          { href: 'food-safety.html', icon: 'shield', label: '食安档案', desc: '制冰、测油、滤芯、留样、添加剂' },
          { href: 'expiry.html', icon: 'clock', label: '效期管理', desc: '临期与当天到期产品', partTimeHidden: true },
          { href: 'fs-health.html', icon: 'users', label: '员工健康证公示', desc: '健康证有效期与萌新站' }
        ]
      },
      {
        title: '货品管控',
        icon: 'file',
        items: [
          { href: 'inventory.html', icon: 'clipboard', label: '月底盘点', desc: '盘点录入与差异预览' },
          { href: 'scrap.html', icon: 'trash', label: '物料报废', desc: '报废登记与历史' },
          { href: 'goods-loss.html', icon: 'alert', label: '货损货赔', desc: '货损登记与赔付', partTimeHidden: true }
        ]
      },
      {
        title: '门店运营',
        icon: 'bell',
        items: [
          { href: 'orders.html', icon: 'file', label: '门店订单', desc: '订单查询与出餐记录' },
          { href: 'ops.html', icon: 'bell', label: '运营通待办', desc: '待办、整改与预警（只读同步）' },
          { href: 'ops-report.html', icon: 'file', label: '诊断周报', desc: '门店诊断评分与改进建议', adminOnly: true },
          { href: 'reviews.html', icon: 'star', label: '差评复盘', desc: '平台差评与回复' }
        ]
      },
      {
        title: '我的事务',
        icon: 'users',
        items: [
          { href: 'salary.html', icon: 'money', label: '我的薪资', desc: '工资条与发放记录' },
          { href: 'attendance.html', icon: 'clock', label: '我的考勤', desc: '出勤、请假与月休台账' },
          { href: 'score.html', icon: 'star', label: '我的量化分', desc: '本月得分与明细' },
          { href: 'reimburse.html', icon: 'money', label: '我的报销', desc: '报销申请与进度' },
          { href: 'raise-apply.html', icon: 'spark', label: '涨薪申请', desc: '岗位/进阶鉴定与涨薪' },
          { href: 'certificates.html', icon: 'file', label: '我的证书', desc: '岗位、进阶与其他证书' },
          { href: 'schedule.html', icon: 'calendar', label: '我的日程', desc: '排班与日程安排' },
          { href: 'contacts.html', icon: 'users', label: '门店人员', desc: '同事联系方式' }
        ]
      },
      {
        title: '其他',
        icon: 'bell',
        items: [
          { href: 'dorm-manage.html', icon: 'home', label: '宿舍管理', desc: '宿舍与水电费', dormOnly: true }
        ]
      }
    ];

    function visible(item) {
      if (item.superOnly && !isSuper) return false;
      if (item.adminOnly && !isAdmin) return false;
      if (item.dormOnly && !hasDorm) return false;
      if (item.partTimeHidden && isPartTime) return false;
      return true;
    }

    var main = Layout.staffShell({ title: '全部功能', active: 'profile' }, UI.skeleton(3));

    var wrap = U.el('div');
    wrap.appendChild(U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '常用功能已放在首页；这里按业务分组收口全部入口，找不到时可按分组逐项查看。' })
    ]));

    GROUPS.forEach(function (g) {
      var items = g.items.filter(visible);
      if (g.superOnly && !isSuper) return;
      if (!items.length) return;

      var card = U.el('section', { class: 'card tight feat-group' });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: g.title })
      ]));
      var body = U.el('div', { class: 'card-body tight' });
      items.forEach(function (x) {
        body.appendChild(U.el('a', { class: 'feat-row', href: x.href }, [
          U.el('span', { class: 'feat-icon', html: UI.icon(x.icon || 'file', 20) }),
          U.el('span', { class: 'feat-main' }, [
            U.el('b', { class: 'feat-name', text: x.label }),
            U.el('small', { class: 'feat-desc', text: x.desc || '' })
          ]),
          U.el('span', { class: 'feat-arrow', html: UI.icon('chevronRight', 16) })
        ]));
      });
      card.appendChild(body);
      wrap.appendChild(card);
    });

    main.innerHTML = '';
    main.appendChild(wrap);
  };
})();
