/* P07 管理端 — 工作台（v10 移动优先） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['admin-dashboard'] = function () {
    var wrap = U.el('div', UI.skeleton(4));
    Layout.adminShell({
      title: '工作台', active: 'admin-dashboard',
      stats: [
        { value: '—', label: '待审批' },
        { value: '—', label: '待发布' },
        { value: '—', label: '风险提醒' }
      ]
    }, wrap);

    api.getDashboard().then(function (d) {
      wrap.innerHTML = '';
      wrap.appendChild(render(d));
    }).catch(function (e) {
      wrap.innerHTML = '';
      wrap.appendChild(UI.errorState({ message: e.message, onRetry: function () { location.reload(); } }));
    });

    function render(d) {
      var isSuper = Auth.isSuper && Auth.isSuper();
      var healthSoon = (d.expiry.list || []).filter(function (x) { return x.type === '健康证' && x.state === 'soon'; }).length;
      var healthExpired = (d.expiry.list || []).filter(function (x) { return x.type === '健康证' && x.state === 'expired'; }).length;
      var corrections = (d.corrections.list || []).filter(function (c) { return isSuper || !c.superOnly; });
      var pendingApprovals = (d.pending.count || 0) + (d.leaves.pending || 0) + corrections.length;
      var pendingPublish = (d.salary.published < d.salary.total ? 1 : 0) + (d.score.published < d.score.total ? 1 : 0);
      var risks = healthExpired + (d.pending.overdue || 0) + (d.leaves.pending > 0 ? 1 : 0);

      Layout.setAdminStats([
        { value: pendingApprovals, label: '待审批' },
        { value: pendingPublish, label: '待发布' },
        { value: risks, label: '风险提醒' }
      ]);

      var box = U.el('div');
      box.appendChild(U.el('div', { class: 'admin-sheet-head' }, [
        U.el('strong', { text: '今日概览' }),
        U.el('span', { text: U.today() + ' · ' + api.storeInfo().shortName })
      ]));

      var kpis = U.el('div', { class: 'admin-kpi-grid' });
      kpis.appendChild(kpi({
        icon: 'users', value: d.pending.count, unit: '份',
        label: '待审核档案',
        sub: d.pending.overdue ? d.pending.overdue + ' 份已超过 24 小时' : '暂无超时',
        cls: d.pending.overdue ? 'alert' : 'warn',
        href: 'admin-staff.html?status=pending'
      }));
      kpis.appendChild(kpi({
        icon: 'shield', value: healthSoon, unit: '人',
        label: '健康证 30 天内到期',
        sub: healthExpired ? healthExpired + ' 人已过期' : '暂无过期',
        cls: healthExpired ? 'alert' : (healthSoon ? 'warn' : 'ok'),
        href: 'admin-staff.html?expiry=health'
      }));
      kpis.appendChild(kpi({
        icon: 'money', value: d.salary.entered, unit: '/ ' + d.salary.total + ' 已录',
        label: '本月薪资录入',
        sub: d.salary.published ? '已发布 ' + d.salary.published + ' 人' : '尚未整月发布',
        cls: d.salary.published ? 'ok' : 'warn',
        href: 'admin-salary.html?month=' + d.month
      }));
      kpis.appendChild(kpi({
        icon: 'star', value: d.score.entered, unit: '/ ' + d.score.total + ' 已打',
        label: '本月量化分',
        sub: d.score.published ? '已发布 ' + d.score.published + ' 人' : '尚未整月发布',
        cls: d.score.published ? 'ok' : 'warn',
        href: 'admin-score.html?month=' + d.month
      }));
      box.appendChild(kpis);

      var grid = U.el('div', { class: 'admin-dash-grid' });

      /* 待办审批 */
      var todo = U.el('section', { class: 'card' });
      todo.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('h2', { class: 'card-title', text: '待办审批' }),
        U.el('a', { class: 'card-link', href: 'admin-approvals.html', text: '全部 ' + pendingApprovals + ' 项' })
      ]));
      var todoBody = U.el('div', { class: 'card-body tight' });

      (d.pending.list || []).slice(0, 2).forEach(function (p) {
        var over = p.waitedHours > 24;
        todoBody.appendChild(approval({
          name: p.name, title: p.name + ' 的入职资料待审核',
          meta: p.position + ' · 已等待 ' + Math.max(p.waitedHours, 0) + ' 小时',
          tag: over ? '已超时' : '待审核', tagCls: over ? 'red' : 'amber',
          href: 'admin-staff-detail.html?id=' + p.id
        }));
      });

      if (d.leaves.pending) {
        todoBody.appendChild(approval({
          name: '休', title: '有 ' + d.leaves.pending + ' 条排休申请待审批',
          meta: d.leaves.cancel ? '另有 ' + d.leaves.cancel + ' 条取消申请待确认' : '通过后自动计入当月已休天数',
          tag: '待处理', tagCls: 'red',
          href: 'admin-approvals.html'
        }));
      }

      corrections.slice(0, 1).forEach(function (c) {
        todoBody.appendChild(approval({
          name: c.staffName || '更', title: (c.staffName || '员工') + ' 申请更正' + (c.fieldLabel || '资料'),
          meta: '更正为 ' + (c.newValue || '—') + ' · ' + U.fmtTime(c.createdAt),
          tag: '待处理', tagCls: 'red',
          href: 'admin-staff-detail.html?id=' + c.staffId
        }));
      });

      if (!todoBody.children.length) {
        todoBody.appendChild(UI.emptyState({
          icon: 'check', title: '暂无待办', desc: '档案、审批与数据都已处理完毕。'
        }));
      }
      todo.appendChild(todoBody);
      grid.appendChild(todo);

      var side = U.el('div', { class: 'admin-dash-side' });

      /* 快捷管理 */
      var quick = U.el('section', { class: 'card' });
      quick.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('h2', { class: 'card-title', text: '快捷管理' }),
        U.el('a', { class: 'card-link', href: 'admin-more.html', text: '更多' })
      ]));
      var qbody = U.el('div', { class: 'card-body tight' });
      var qgrid = U.el('div', { class: 'quick-grid admin-quick' }, [
        quickItem('users', '员工档案', 'admin-staff.html'),
        quickItem('check', '审批中心', 'admin-approvals.html'),
        quickItem('clipboard', '任务管理', 'admin-tasks.html'),
        quickItem('money', '薪资管理', 'admin-salary.html'),
        quickItem('star', '量化分', 'admin-score.html'),
        quickItem('bell', '通知管理', 'admin-notices.html')
      ]);
      if (isSuper) qgrid.appendChild(quickItem('settings', '系统设置', 'admin-settings.html'));
      qbody.appendChild(qgrid);
      quick.appendChild(qbody);
      side.appendChild(quick);

      /* 门店风险 */
      var risk = U.el('section', { class: 'card' });
      risk.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('h2', { class: 'card-title', text: '门店风险' }),
        U.el('span', { class: 'card-link', text: risks + ' 项' })
      ]));
      var rbody = U.el('div', { class: 'card-body tight' });
      (d.expiry.list || []).slice(0, 2).forEach(function (x) {
        rbody.appendChild(riskRow({
          icon: 'shield', title: x.name + ' 的' + x.type + (x.state === 'expired' ? '已过期' : '即将到期'),
          sub: x.state === 'expired' ? '已过期 ' + Math.abs(x.days) + ' 天' : '剩余 ' + x.days + ' 天',
          tag: x.state === 'expired' ? '过期' : '临期',
          cls: x.state === 'expired' ? 'red' : 'amber',
          href: 'admin-staff-detail.html?id=' + x.id
        }));
      });
      if (d.salary.published < d.salary.total) {
        rbody.appendChild(riskRow({
          icon: 'money', title: '本月薪资尚未整月发布',
          sub: '已录入 ' + d.salary.entered + ' / ' + d.salary.total + ' 人',
          tag: '待发布', cls: 'blue', href: 'admin-salary.html?month=' + d.month
        }));
      }
      if (d.score.published < d.score.total) {
        rbody.appendChild(riskRow({
          icon: 'star', title: '本月量化分尚未完成',
          sub: '已打分 ' + d.score.entered + ' / ' + d.score.total + ' 人',
          tag: '待发布', cls: 'blue', href: 'admin-score.html?month=' + d.month
        }));
      }
      if (!rbody.children.length) {
        rbody.appendChild(UI.emptyState({ icon: 'check', title: '暂无风险', desc: '当前没有需要提醒的证件或数据。' }));
      }
      risk.appendChild(rbody);
      side.appendChild(risk);
      grid.appendChild(side);
      box.appendChild(grid);
      box.appendChild(certSummary(d.certificates));
      return box;
    }

    /* 证书获得统计与未获得名单 */
    function certSummary(c) {
      if (!c) return U.el('span');
      var card = U.el('section', { class: 'card' });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('h2', { class: 'card-title', text: '证书获得情况' }),
        U.el('a', { class: 'card-link', href: 'admin-staff.html', text: '共 ' + c.total + ' 本' })
      ]));
      var body = U.el('div', { class: 'card-body' });

      var stats = U.el('div', { class: 'flex gap-8 wrap', style: { marginBottom: '10px' } });
      [['岗位证书', c.post], ['进阶证书', c.advanced], ['其他证书', c.other]].forEach(function (x) {
        stats.appendChild(UI.badge(x[0] + ' ' + x[1] + ' 本', 'muted'));
      });
      body.appendChild(stats);

      var missing = c.missing || [];
      if (!missing.length) {
        body.appendChild(U.el('p', { class: 'small muted', style: { margin: 0 }, text: '所有在职员工均已获得证书。' }));
      } else {
        body.appendChild(U.el('div', { class: 'small', style: { marginBottom: '6px' } }, [
          U.el('strong', { text: '未获得证书 ' + missing.length + ' 人' }),
          U.el('span', { class: 'muted', text: '（共 ' + c.staffTotal + ' 名在职员工，' + c.staffWith + ' 人已有证书）' })
        ]));
        var names = U.el('div', { class: 'flex gap-8 wrap' });
        missing.slice(0, 20).forEach(function (m) {
          names.appendChild(U.el('a', {
            class: 'link small', href: 'admin-staff-detail.html?id=' + m.id,
            text: (m.name || '') + (m.position ? '（' + m.position + '）' : '')
          }));
        });
        if (missing.length > 20) names.appendChild(U.el('span', { class: 'small muted', text: '等 ' + missing.length + ' 人' }));
        body.appendChild(names);
      }
      card.appendChild(body);
      return card;
    }

    function kpi(o) {
      return U.el('a', { class: 'admin-kpi ' + (o.cls || ''), href: o.href }, [
        U.el('div', { class: 'admin-kpi-top' }, [
          U.el('span', { class: 'admin-kpi-icon', html: UI.icon(o.icon, 18) }),
          U.el('span', { class: 'admin-kpi-num' }, [
            U.el('span', { text: String(o.value) }),
            U.el('small', { text: o.unit || '' })
          ])
        ]),
        U.el('div', { class: 'admin-kpi-label', text: o.label }),
        U.el('div', { class: 'admin-kpi-sub', text: o.sub })
      ]);
    }

    function approval(o) {
      return U.el('div', { class: 'admin-approval' }, [
        U.el('div', { class: 'admin-approval-top' }, [
          U.el('span', { class: 'admin-approval-avatar', text: (o.name || '?').slice(0, 1) }),
          U.el('div', { class: 'admin-approval-main' }, [
            U.el('strong', { text: o.title }),
            U.el('span', { text: o.meta })
          ]),
          U.el('span', { class: 'tag ' + (o.tagCls || ''), text: o.tag })
        ]),
        U.el('div', { class: 'admin-approval-acts' }, [
          U.el('a', { class: 'admin-mini-btn primary', href: o.href, text: '去处理' })
        ])
      ]);
    }

    function quickItem(icon, label, href) {
      return U.el('a', { class: 'icon-cell', href: href }, [
        U.el('span', { class: 'icon-tile', html: UI.icon(icon, 20) }),
        U.el('span', { class: 'icon-label', text: label })
      ]);
    }

    function riskRow(o) {
      return U.el('a', { class: 'admin-risk-row', href: o.href }, [
        U.el('span', { class: 'admin-risk-ico', html: UI.icon(o.icon, 16) }),
        U.el('div', { class: 'admin-risk-main' }, [
          U.el('strong', { text: o.title }),
          U.el('span', { text: o.sub })
        ]),
        U.el('span', { class: 'tag ' + (o.cls || ''), text: o.tag })
      ]);
    }
  };
})();
