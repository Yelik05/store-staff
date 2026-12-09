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
        api.adminTaskSubtaskApprovals({ page: 1, pageSize: 50 }).catch(function () { return { list: [] }; })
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
      if (r.kind === 'subtask') {
        return approval({
          name: r.submitterName || '员工',
          title: r.title + ' · ' + (r.subcategoryName || '子任务'),
          meta: '子任务 · ' + (r.itemCount || 0) + ' 项 · ' + (r.submittedAt ? U.fmtTime(r.submittedAt) : '—'),
          photos: r.photos || [],
          tag: '待审核', tagCls: 'red',
          onApprove: function () { review('taskSubtask', r, 'approve'); },
          onReject: function () {
            rejectWithReason('驳回子任务', r.title + ' · ' + (r.subcategoryName || ''), function (why) {
              review('taskSubtask', r, 'reject', why);
            });
          },
          onDetail: function () { openSubtaskApprovalDetail(r); }
        });
      }
      return approval({
        name: r.submitterName || '员工',
        title: r.title || '任务返图待审核',
        meta: (r.kindName || '系统任务') + ' · ' + (r.submittedAt ? U.fmtTime(r.submittedAt) : '—'),
        photos: r.photos || [],
        tag: '待审核', tagCls: 'red',
        onApprove: function () { review('task', r, 'approve'); },
        onReject: function () { rejectWithReason('驳回任务', r.title || '', function (why) { review('task', r, 'reject', why); }); },
        onDetail: function () { openTaskApprovalDetail(r); }
      });
    }

    /* 子任务审批详情：只展示这一条子任务的内容、照片、提交人与时间 */
    function openSubtaskApprovalDetail(r) {
      var body = U.el('div');
      body.appendChild(U.el('div', {
        class: 'small muted', style: { marginBottom: '8px' },
        text: '提交人：' + (r.submitterName || '—') + ' · 提交时间：' + (r.submittedAt ? U.fmtTime(r.submittedAt) : '—')
      }));
      body.appendChild(U.el('h3', { style: { margin: '0 0 4px' }, text: r.title }));
      body.appendChild(U.el('div', {
        class: 'small', style: { color: 'var(--red)', fontWeight: '600', marginBottom: '8px' },
        text: '子任务：' + (r.subcategoryName || '—') + ' · ' + (r.itemCount || 0) + ' 项'
      }));

      var items = r.items || [];
      if (items.length) {
        items.forEach(function (it) {
          var row = U.el('div', { style: { padding: '8px 0', borderTop: '1px solid var(--line-hair)' } });
          row.appendChild(U.el('div', { style: { fontSize: '13px', fontWeight: '600', whiteSpace: 'pre-wrap', lineHeight: '1.55' }, text: it.title }));
          if (it.description) row.appendChild(U.el('div', { class: 'small muted', style: { whiteSpace: 'pre-wrap' }, text: it.description }));
          row.appendChild(U.el('div', {
            class: 'small muted', style: { marginTop: '2px' },
            text: it.requiresPhoto ? ('拍照题 · ' + ((it.photos || []).length) + ' 张') : (it.result === 'pass' ? '已选合格' : '未选合格')
          }));
          if (it.linkUrl) {
            row.appendChild(U.el('a', {
              href: it.linkUrl, target: '_blank', rel: 'noopener noreferrer',
              class: 'small', style: { display: 'inline-block', marginTop: '3px', color: 'var(--red)', wordBreak: 'break-all' }, text: it.linkUrl
            }));
          }
          if (it.photos && it.photos.length) {
            var grid = U.el('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' } });
            it.photos.forEach(function (key, i) {
              var img = U.el('img', {
                alt: '子任务返图',
                style: { width: '64px', height: '64px', objectFit: 'cover', borderRadius: '6px', cursor: 'pointer', border: '1px solid var(--line)' }
              });
              api.getFileUrl(key).then(function (url) {
                if (!url) return;
                img.src = url;
                img.addEventListener('click', function () {
                  UI.imageViewer({ url: url, title: (it.title || '子任务返图') + ' · ' + (i + 1) });
                });
              });
              grid.appendChild(img);
            });
            row.appendChild(grid);
          }
          body.appendChild(row);
        });
      } else {
        body.appendChild(U.el('p', { class: 'small muted', text: '暂无已提交作答。' }));
      }

      var footer = [
        { text: '关闭', class: 'btn-ghost' },
        {
          text: '驳回', class: 'btn-danger',
          onClick: function (btn, close) {
            close();
            rejectWithReason('驳回子任务', r.title + ' · ' + (r.subcategoryName || ''), function (why) {
              review('taskSubtask', r, 'reject', why);
            });
            return false;
          }
        },
        {
          text: '通过', class: 'btn-primary',
          onClick: function (btn, close) {
            UI.btnLoading(btn, true, '提交中…');
            api.reviewTaskAssignment({ id: r.assignmentId, action: 'approve' }).then(function () {
              UI.btnLoading(btn, false);
              close();
              UI.toast('子任务已通过', 'success');
              load();
            }).catch(function (e) {
              UI.btnLoading(btn, false);
              UI.toast(e.message, 'error');
            });
            return false;
          }
        }
      ];
      UI.openModal({ title: '子任务作答详情', body: body, size: 'lg', footer: footer });
    }

    /* 审批详情：逐题展示作答（合格/照片/提交人/提交时间），历史任务回落到任务内容 */
    function openTaskApprovalDetail(r) {
      api.taskDetail(r.id).then(function (res) {
        var ins = res.instance || {};
        var body = U.el('div');
        body.appendChild(U.el('div', {
          class: 'small muted', style: { marginBottom: '8px' },
          text: '提交人：' + (ins.submitterName || '—') + ' · 提交时间：' + (ins.submittedAt ? U.fmtTime(ins.submittedAt) : '—')
        }));

        if (res.assignments && res.assignments.length) {
          body.appendChild(U.el('div', { class: 'card-title', style: { margin: '6px 0' }, text: '子分类分配' }));
          var asBox = U.el('div', { class: 'info-list', style: { marginBottom: '10px' } });
          res.assignments.forEach(function (a) {
            var done = a.status === 'submitted';
            asBox.appendChild(U.el('div', { class: 'info-row' }, [
              U.el('span', { class: 'info-label', style: { minWidth: '120px' }, text: a.subcategoryName }),
              U.el('span', { class: 'info-value', text: (a.staffName || '未分配') + ' · ' + (a.progressText || ('0/' + a.itemCount)) + ' 项 · ' + (done ? '已提交' : '待完成') })
            ]));
          });
          body.appendChild(asBox);
        }

        if (res.checklist && res.checklist.length) {
          body.appendChild(U.el('div', { class: 'card-title', style: { margin: '6px 0' }, text: '逐题作答' }));
          var clBox = U.el('div', { class: 'info-list', style: { marginBottom: '10px' } });
          res.checklist.forEach(function (a) {
            var row = U.el('div', { style: { padding: '8px 0', borderBottom: '1px solid var(--line-hair)' } });
            row.appendChild(U.el('div', {
              style: { fontSize: '13px', fontWeight: '600', whiteSpace: 'pre-wrap', lineHeight: '1.55' },
              text: (a.subcategoryName ? a.subcategoryName + ' · ' : '') + a.itemTitle
            }));
            row.appendChild(U.el('div', {
              class: 'small muted',
              style: { marginTop: '2px' },
              text: (a.requiresPhoto ? ('拍照题 · ' + a.photos.length + ' 张') : (a.result === 'pass' ? '已选合格' : '未选合格')) +
                (a.staffName ? ' · 提交人 ' + a.staffName : '') +
                (a.submittedAt ? ' · ' + U.fmtTime(a.submittedAt) : '')
            }));
            if (a.photos && a.photos.length) {
              var grid = U.el('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' } });
              a.photos.forEach(function (key, i) {
                var img = U.el('img', {
                  alt: '题库返图',
                  style: { width: '56px', height: '56px', objectFit: 'cover', borderRadius: '6px', cursor: 'pointer', border: '1px solid var(--line)' }
                });
                api.getFileUrl(key).then(function (url) {
                  if (!url) return;
                  img.src = url;
                  img.addEventListener('click', function () {
                    UI.imageViewer({ url: url, title: (a.itemTitle || '题库返图') + ' · ' + (i + 1) });
                  });
                });
                grid.appendChild(img);
              });
              row.appendChild(grid);
            }
            clBox.appendChild(row);
          });
          body.appendChild(clBox);
        } else {
          body.appendChild(U.el('div', { class: 'card-title', style: { margin: '6px 0' }, text: '任务内容' }));
          body.appendChild(U.el('div', {
            class: 'small', style: { whiteSpace: 'pre-wrap', lineHeight: '1.7', marginBottom: '10px' },
            text: ins.content || '（无内容）'
          }));
          if (ins.images && ins.images.length) {
            var grid = U.el('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' } });
            ins.images.forEach(function (key, i) {
              var img = U.el('img', {
                alt: '返图',
                style: { width: '72px', height: '72px', objectFit: 'cover', borderRadius: '6px', cursor: 'pointer', border: '1px solid var(--line)' }
              });
              api.getFileUrl(key).then(function (url) {
                if (!url) return;
                img.src = url;
                img.addEventListener('click', function () {
                  UI.imageViewer({ url: url, title: (ins.title || '任务返图') + ' · ' + (i + 1) });
                });
              });
              grid.appendChild(img);
            });
            body.appendChild(grid);
          }
        }

        var footer = [
          { text: '关闭', class: 'btn-ghost' },
          {
            text: '驳回', class: 'btn-danger',
            onClick: function (btn, close) {
              close();
              rejectWithReason('驳回任务', ins.title || '', function (why) {
                review('task', { id: ins.id }, 'reject', why);
              });
              return false;
            }
          },
          {
            text: '通过', class: 'btn-primary',
            onClick: function (btn, close) {
              UI.btnLoading(btn, true, '提交中…');
              api.reviewTaskApproval({ id: ins.id, action: 'approve' }).then(function () {
                UI.btnLoading(btn, false);
                close();
                UI.toast('已通过', 'success');
                load();
              }).catch(function (e) {
                UI.btnLoading(btn, false);
                UI.toast(e.message, 'error');
              });
              return false;
            }
          }
        ];
        UI.openModal({ title: '任务作答详情', body: body, size: 'lg', footer: footer });
      }).catch(function (e) { UI.toast(e.message, 'error'); });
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
      if (o.photos && o.photos.length) {
        var strip = U.el('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', padding: '0 0 8px 44px' } });
        o.photos.slice(0, 6).forEach(function (key, i) {
          var img = U.el('img', {
            alt: '返图',
            style: { width: '46px', height: '46px', objectFit: 'cover', borderRadius: '6px', cursor: 'pointer', border: '1px solid var(--line)' }
          });
          api.getFileUrl(key).then(function (url) {
            if (!url) return;
            img.src = url;
            img.addEventListener('click', function () {
              UI.imageViewer({ url: url, title: (o.title || '返图') + ' · ' + (i + 1) });
            });
          });
          strip.appendChild(img);
        });
        row.appendChild(strip);
      }
      var detailBtn = o.onDetail
        ? U.el('button', {
            class: 'admin-mini-btn ghost', type: 'button', text: '查看作答',
            onclick: o.onDetail
          })
        : U.el('a', { class: 'admin-mini-btn ghost', href: o.detailHref, text: '详情' });
      row.appendChild(U.el('div', { class: 'admin-approval-acts' }, [
        U.el('button', {
          class: 'admin-mini-btn primary', type: 'button', text: '通过',
          onclick: o.onApprove
        }),
        U.el('button', {
          class: 'admin-mini-btn ghost', type: 'button', text: '驳回',
          onclick: o.onReject
        }),
        detailBtn
      ]));
      return row;
    }

    function review(type, r, action, reason) {
      var job;
      if (type === 'leave') job = api.reviewLeave({ id: r.id, action: action, reason: reason || '' });
      else if (type === 'reimburse') job = api.reviewReimbursement({ id: r.id, action: action, reason: reason || '' });
      else if (type === 'raise') job = api.raiseReview({ id: r.id, status: action === 'approve' ? 'approved' : 'rejected' });
      else if (type === 'task') job = api.reviewTaskApproval({ id: r.id, action: action, reason: reason || '' });
      else if (type === 'taskSubtask') job = api.reviewTaskAssignment({ id: r.assignmentId, action: action, reason: reason || '' });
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
