/* 管理端 — 审批中心（排休 / 报销 / 涨薪 / 任务 / 信息修改） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  function approvalCenterPage(ctx) {
    var frontend = document.body.getAttribute('data-page') === 'approval-center';
    var isSuper = Auth.isSuper && Auth.isSuper();
    var state = {
      tab: (ctx && ctx.params && ctx.params.tab) || 'leave',
      leaves: [], reimburse: [], raise: [], tasks: [], corrections: [],
      loaded: false
    };
    var content = U.el('div');
    var tabs = U.el('div', { class: 'admin-module-tabs' });
    var listBox = U.el('div');
    content.appendChild(tabs);
    content.appendChild(listBox);
    var heroStats = [
      { value: '—', label: '待处理' },
      { value: '—', label: '今日新增' },
      { value: '—', label: '已逾期' }
    ];
    if (frontend) {
      Layout.staffShell({
        title: '审批中心', active: 'profile',
        chips: ['超级管理员', '审批中心'],
        stats: heroStats
      }, content);
    } else {
      Layout.adminShell({ title: '审批中心', active: 'admin-approvals', stats: heroStats }, content);
    }

    load();

    function load() {
      listBox.innerHTML = '';
      listBox.appendChild(UI.skeleton(3));
      var jobs = [
        api.listLeaves({ month: U.curMonth(), status: 'pending', position: 'all' }).catch(function () { return { list: [] }; }),
        api.getDashboard().catch(function () { return { corrections: { list: [] } }; }),
        api.raiseList({}).catch(function () { return { list: [] }; }),
        api.adminTaskApprovals({ page: 1, pageSize: 50 }).catch(function () { return { list: [] }; })
      ];
      if (isSuper) {
        jobs.push(api.adminReimbursements({ status: 'pending' }).catch(function () { return { list: [] }; }));
      }
      Promise.all(jobs).then(function (res) {
        state.leaves = (res[0].list || []).slice();
        state.corrections = ((res[1].corrections && res[1].corrections.list) || []).filter(function (c) {
          return isSuper || !c.superOnly;
        });
        state.raise = (res[2].list || []).filter(function (r) { return r.status === 'pending'; });
        state.tasks = (res[3].list || []).slice();
        state.reimburse = isSuper ? ((res[4] && res[4].list) || []).slice() : [];
        state.loaded = true;
        paintStats();
        paintTabs();
        paint();
      }).catch(function (e) {
        listBox.innerHTML = '';
        listBox.appendChild(UI.errorState({ message: e.message, onRetry: load }));
      });
    }

    function total() {
      return state.leaves.length + state.reimburse.length + state.raise.length + state.tasks.length + state.corrections.length;
    }

    function paintStats() {
      var overdue = state.leaves.filter(function (r) { return r.waitedHours > 24; }).length;
      var today = state.leaves.concat(state.reimburse, state.raise, state.tasks, state.corrections).filter(function (r) {
        return String(r.createdAt || r.submittedAt || '').slice(0, 10) === U.today();
      }).length;
      var stats = [
        { value: total(), label: '待处理' },
        { value: today, label: '今日新增' },
        { value: overdue, label: '已逾期' }
      ];
      if (frontend) Layout.updateHero({ stats: stats });
      else Layout.setAdminStats(stats);
    }

    function paintTabs() {
      tabs.innerHTML = '';
      [
        { key: 'leave', label: '排休', count: state.leaves.length },
        { key: 'reimburse', label: '报销', count: state.reimburse.length },
        { key: 'raise', label: '涨薪', count: state.raise.length },
        { key: 'task', label: '任务', count: state.tasks.length },
        { key: 'correct', label: '信息修改', count: state.corrections.length }
      ].forEach(function (t) {
        if (t.key === 'reimburse' && !isSuper) return;
        tabs.appendChild(U.el('button', {
          class: t.key === state.tab ? 'active' : '',
          type: 'button',
          text: t.label + (t.count ? ' ' + t.count : ''),
          onclick: function () {
            state.tab = t.key;
            paintTabs();
            paint();
          }
        }));
      });
    }

    function rows() {
      if (state.tab === 'leave') return state.leaves;
      if (state.tab === 'reimburse') return state.reimburse;
      if (state.tab === 'raise') return state.raise;
      if (state.tab === 'task') return state.tasks;
      return state.corrections;
    }

    function paint() {
      listBox.innerHTML = '';
      if (!state.loaded) return;
      var list = rows();
      if (!list.length) {
        listBox.appendChild(UI.emptyState({
          icon: 'check', title: '暂无待处理',
          desc: state.tab === 'task' ? '当前没有待审核的任务返图。' : '当前没有待处理的审批。'
        }));
        return;
      }
      var card = U.el('section', { class: 'card' });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('h2', { class: 'card-title', text: tabTitle() }),
        U.el('span', { class: 'card-link', text: list.length + ' 项' })
      ]));
      var body = U.el('div', { class: 'card-body tight' });
      list.forEach(function (r) {
        if (state.tab === 'leave') body.appendChild(leaveRow(r));
        else if (state.tab === 'reimburse') body.appendChild(reimburseRow(r));
        else if (state.tab === 'raise') body.appendChild(raiseRow(r));
        else if (state.tab === 'task') body.appendChild(taskRow(r));
        else body.appendChild(correctRow(r));
      });
      card.appendChild(body);
      listBox.appendChild(card);
    }

    function tabTitle() {
      return {
        leave: '排休待审批', reimburse: '报销待审核', raise: '涨薪待审批',
        task: '任务待审核', correct: '信息修改待处理'
      }[state.tab];
    }

    function leaveRow(r) {
      var name = r.staffDisplayName || r.staffName || '员工';
      var over = r.waitedHours > 24;
      return approval({
        name: name,
        title: name + ' · ' + (r.type || '排休'),
        meta: (r.date || '') + ' · 已等待 ' + Math.max(r.waitedHours || 0, 0) + ' 小时',
        tag: over ? '已超时' : '待审批',
        tagCls: over ? 'red' : 'amber',
        onApprove: function () { review('leave', r, 'approve'); },
        onReject: function () { rejectWithReason('驳回排休', name + ' · ' + (r.type || ''), function (why) { review('leave', r, 'reject', why); }); },
        detailHref: 'admin-leave.html?month=' + String(r.date || U.curMonth()).slice(0, 7)
      });
    }

    function reimburseRow(r) {
      return approval({
        name: r.staffName || '员工',
        title: (r.staffName || '员工') + ' · ' + (r.categoryName || '报销'),
        meta: U.money(r.amount) + ' · ' + U.fmtTime(r.createdAt),
        tag: '待审核', tagCls: 'red',
        onApprove: function () { review('reimburse', r, 'approve'); },
        onReject: function () { rejectWithReason('驳回报销', (r.staffName || '') + ' · ' + U.money(r.amount), function (why) { review('reimburse', r, 'reject', why); }); },
        detailHref: 'admin-reimburse.html'
      });
    }

    function raiseRow(r) {
      return approval({
        name: r.staffName || '员工',
        title: (r.staffName || '员工') + ' · 涨薪申请',
        meta: (r.post || '未选择岗位') + ' · ' + U.fmtTime(r.createdAt),
        tag: '待审批', tagCls: 'red',
        onApprove: function () { review('raise', r, 'approve'); },
        onReject: function () { review('raise', r, 'reject'); },
        detailHref: 'raise-apply.html'
      });
    }

    function taskRow(r) {
      return approval({
        name: r.submitterName || '员工',
        title: r.title || '任务返图待审核',
        meta: (r.kindName || '系统任务') + ' · ' + (r.submittedAt ? U.fmtTime(r.submittedAt) : '—'),
        tag: '待审核', tagCls: 'red',
        onApprove: function () { review('task', r, 'approve'); },
        onReject: function () { rejectWithReason('驳回任务', r.title || '', function (why) { review('task', r, 'reject', why); }); },
        detailHref: 'admin-tasks.html'
      });
    }

    function correctRow(c) {
      return approval({
        name: c.staffName || '员工',
        title: (c.staffName || '员工') + ' 申请修改' + (c.fieldLabel || '资料'),
        meta: '改为 ' + (c.newValue || '—') + ' · ' + U.fmtTime(c.createdAt),
        tag: '待处理', tagCls: 'red',
        onApprove: function () { review('correct', c, 'accept'); },
        onReject: function () {
          review('correct', c, 'reject', '请本人到店核对后联系店长');
        },
        detailHref: 'admin-staff-detail.html?id=' + c.staffId
      });
    }

    function approval(o) {
      var row = U.el('div', { class: 'admin-approval' });
      var top = U.el('div', { class: 'admin-approval-top' }, [
        U.el('span', { class: 'admin-approval-avatar', text: String(o.name || '?').slice(0, 1) }),
        U.el('div', { class: 'admin-approval-main' }, [
          U.el('strong', { text: o.title }),
          U.el('span', { text: o.meta })
        ]),
        U.el('span', { class: 'tag ' + (o.tagCls || ''), text: o.tag })
      ]);
      row.appendChild(top);
      row.appendChild(U.el('div', { class: 'admin-approval-acts' }, [
        U.el('button', {
          class: 'admin-mini-btn primary', type: 'button', text: '通过',
          onclick: o.onApprove
        }),
        U.el('button', {
          class: 'admin-mini-btn ghost', type: 'button', text: '驳回',
          onclick: o.onReject
        }),
        U.el('a', { class: 'admin-mini-btn ghost', href: o.detailHref, text: '详情' })
      ]));
      return row;
    }

    function review(type, r, action, reason) {
      var job;
      if (type === 'leave') job = api.reviewLeave({ id: r.id, action: action, reason: reason || '' });
      else if (type === 'reimburse') job = api.reviewReimbursement({ id: r.id, action: action, reason: reason || '' });
      else if (type === 'raise') job = api.raiseReview({ id: r.id, status: action === 'approve' ? 'approved' : 'rejected' });
      else if (type === 'task') job = api.reviewTaskApproval({ id: r.id, action: action, reason: reason || '' });
      else job = api.resolveCorrection({ id: r.id, action: action, reason: reason || '' });
      job.then(function () {
        UI.toast(action === 'reject' ? '已驳回' : '已通过', 'success');
        load();
      }).catch(function (e) {
        UI.toast(e.message, 'error');
      });
    }

    function rejectWithReason(title, subtitle, cb) {
      var ta = U.el('textarea', {
        class: 'textarea', rows: 3, maxlength: 200,
        placeholder: '请填写驳回原因（至少 2 个字）'
      });
      UI.openModal({
        title: title,
        subtitle: subtitle,
        body: U.el('div', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: '驳回原因' }),
          ta
        ]),
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '确认驳回', class: 'btn-danger',
            onClick: function (btn, close) {
              var why = String(ta.value || '').trim();
              if (why.length < 2) { UI.toast('请填写驳回原因（至少 2 个字）', 'error'); return false; }
              close();
              cb(why);
              return false;
            }
          }
        ]
      });
    }
  }

  window.Pages['admin-approvals'] = approvalCenterPage;
  window.Pages['approval-center'] = approvalCenterPage;
})();
