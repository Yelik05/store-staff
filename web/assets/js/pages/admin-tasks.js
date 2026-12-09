/* P19 管理端 — 任务管理 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['admin-tasks'] = function (ctx) {
    var focusTask = (ctx && ctx.params && ctx.params.task) || '';
    var state = {
      tab: focusTask ? 'instances' : 'templates',
      templates: [],
      cycle: '',
      kindId: '',
      kinds: [],
      isSuper: false,
      collapsed: {},
      pendingReview: 0,
      date: '',
      status: focusTask ? 'all' : 'submitted',
      rows: [],
      counts: {},
      staffOptions: [],
      historyDate: U.today(),
      historyRows: [],
      historyCounts: {},
      store: api.storeInfo() || { code: '', shortName: '' }
    };

    var content = U.el('div');
    var moduleTabs = [{ key: 'tasks', label: '任务管理', href: 'admin-tasks.html' }];
    if (Auth.isSuper && Auth.isSuper()) moduleTabs.push({ key: 'expiry', label: '效期管理', href: 'admin-expiry.html' });
    content.appendChild(Layout.adminTabs(moduleTabs, 'tasks'));
    var head = U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '按一次性/日/周/月循环下发门店任务，店员上传返图后在此审核；管理组与店长均可创建与审核。' }),
      U.el('div', { class: 'page-actions' })
    ]);
    var newBtn = U.el('button', {
      class: 'btn btn-primary btn-sm', type: 'button',
      html: UI.icon('plus', 15) + '<span>新建任务</span>',
      onclick: function () { openForm(null); }
    });
    head.querySelector('.page-actions').appendChild(newBtn);
    content.appendChild(head);

    var tabs = U.el('div', { class: 'tabs' });
    var tabTpl = U.el('button', { class: 'tab' + (focusTask ? '' : ' active'), type: 'button', 'data-tab': 'templates', text: '任务模板' });
    var tabRun = U.el('button', { class: 'tab' + (focusTask ? ' active' : ''), type: 'button', 'data-tab': 'instances' });
    tabRun.appendChild(U.el('span', { text: '执行与审核' }));
    var tabBadge = U.el('span', { class: 'badge badge-danger', style: { marginLeft: '4px', display: 'none' }, text: '0' });
    tabRun.appendChild(tabBadge);
    var tabHistory = U.el('button', { class: 'tab', type: 'button', 'data-tab': 'history', text: '历史完成' });
    var tabKind = U.el('button', { class: 'tab', type: 'button', 'data-tab': 'kinds', text: '任务类型' });
    tabKind.style.display = 'none';
    tabTpl.addEventListener('click', function () { switchTab('templates'); });
    tabRun.addEventListener('click', function () { switchTab('instances'); });
    tabHistory.addEventListener('click', function () { switchTab('history'); });
    tabKind.addEventListener('click', function () { switchTab('kinds'); });
    tabs.appendChild(tabTpl);
    tabs.appendChild(tabRun);
    tabs.appendChild(tabHistory);
    tabs.appendChild(tabKind);
    content.appendChild(tabs);

    var panel = U.el('div');
    content.appendChild(panel);

    Layout.adminShell({ title: '任务管理', active: 'admin-tasks' }, content);

    if (focusTask) loadInstances(); else loadTemplates();

    /* 个人任务指派对象：在职员工 */
    api.listStaff({ status: 'active', includeResigned: false, page: 1, pageSize: 999 }).then(function (res) {
      state.staffOptions = res.list || [];
    }).catch(function () {});
    api.getMe().then(function (me) { state.me = me; }).catch(function () {});
    /* 类型页签仅超管可见：直接落到「执行与审核」时也要先取一次权限 */
    api.taskKinds().then(function (res) {
      state.kinds = res.list || [];
      state.isSuper = !!res.isSuper;
      tabKind.style.display = state.isSuper ? '' : 'none';
    }).catch(function () {});

    function switchTab(tab) {
      if (state.tab === tab) return;
      state.tab = tab;
      Array.prototype.forEach.call(tabs.children, function (b) {
        b.className = 'tab' + (b.getAttribute('data-tab') === tab ? ' active' : '');
      });
      if (tab === 'templates') loadTemplates();
      else if (tab === 'kinds') loadKinds();
      else if (tab === 'history') loadHistory();
      else loadInstances();
    }

    function loadTemplates() {
      panel.innerHTML = '';
      panel.appendChild(UI.skeleton(3));
      api.adminTaskTemplates().then(function (res) {
        state.templates = res.list || [];
        state.pendingReview = res.pendingReview || 0;
        state.store = res.store || state.store;
        state.kinds = res.kinds || [];
        state.isSuper = !!res.isSuper;
        tabKind.style.display = state.isSuper ? '' : 'none';
        paintPending(state.pendingReview);
        paintTemplates(res);
      }).catch(function (e) {
        panel.innerHTML = '';
        panel.appendChild(UI.errorState({ message: e.message, onRetry: loadTemplates }));
      });
    }

    function paintPending(n) {
      if (n > 0) {
        tabBadge.textContent = n > 99 ? '99+' : String(n);
        tabBadge.style.display = '';
      } else {
        tabBadge.style.display = 'none';
      }
    }

    function paintTemplates(res) {
      panel.innerHTML = '';
      var card = U.el('div', { class: 'card' });
      /* 循环类型筛选：按母任务 cycle 过滤，整组（含子任务）一起显示 */
      var filtered = state.templates.filter(function (t) {
        if (state.kindId && (t.kindId || 'sys') !== state.kindId) return false;
        return !state.cycle || t.cycle === state.cycle;
      });
      var childTotal = 0;
      filtered.forEach(function (t) { childTotal += (t.children || []).length; });
      var kindSel = U.el('select', { class: 'select', style: { maxWidth: '150px' } });
      var kindOpts = [{ id: '', name: '全部类型' }].concat(state.kinds.map(function (k) {
        return { id: k.id, name: k.name + (k.enabled === false ? '（已停用）' : '') };
      }));
      kindOpts.forEach(function (o) {
        kindSel.appendChild(U.el('option', { value: o.id, text: o.name }));
      });
      kindSel.value = state.kindId || '';
      kindSel.addEventListener('change', function () {
        state.kindId = this.value;
        paintTemplates();
      });
      var cycleSel = U.el('select', { class: 'select', style: { maxWidth: '150px' } });
      [['', '全部循环'], ['daily', '日任务'], ['weekly', '周任务'], ['monthly', '月任务'], ['once', '次任务']].forEach(function (o) {
        cycleSel.appendChild(U.el('option', { value: o[0], text: o[1] }));
      });
      cycleSel.value = state.cycle || '';
      cycleSel.addEventListener('change', function () {
        state.cycle = this.value;
        paintTemplates();
      });
      var toolbar = U.el('div', { class: 'toolbar' }, [
        U.el('span', { class: 'small muted', text: '共 ' + (filtered.length + childTotal) + ' 个任务（含 ' + childTotal + ' 个子任务）· 近 30 天完成率按已通过期数计算' }),
        U.el('span', { class: 'spacer' }),
        kindSel,
        cycleSel,
        U.el('button', {
          class: 'btn btn-ghost btn-sm', type: 'button', html: UI.icon('refresh', 15),
          onclick: function () { loadTemplates(); }
        })
      ]);
      card.appendChild(toolbar);

      if (!state.templates.length) {
        card.appendChild(UI.emptyState({
          icon: 'clipboard', title: '还没有任务模板',
          desc: '点击右上角「新建任务」创建第一条循环任务。'
        }));
        panel.appendChild(card);
        return;
      }

      if (!filtered.length) {
        card.appendChild(UI.emptyState({
          icon: 'clipboard', title: '没有符合条件的任务',
          desc: '当前循环类型下没有任务模板，切换为「全部循环」或新建任务。'
        }));
        panel.appendChild(card);
        return;
      }

      var wrap = U.el('div', { class: 'table-wrap' });
      var table = U.el('table', { class: 'data-table', style: { minWidth: '980px' } });
      table.innerHTML = '<thead><tr><th>任务</th><th>循环规则</th><th>生效日期</th><th>适用门店</th><th>状态</th>' +
        '<th>近 30 天</th><th>本期</th><th>操作</th></tr></thead>';
      var tbody = U.el('tbody');

      filtered.forEach(function (t) {
        tbody.appendChild(templateRow(t, false));
        if (t.isGroup && !state.collapsed[t.id]) {
          (t.children || []).forEach(function (c) { tbody.appendChild(templateRow(c, true)); });
        }
      });

      table.appendChild(tbody);
      wrap.appendChild(table);
      card.appendChild(wrap);
      panel.appendChild(card);
    }

    /* ---------- 任务类型字典（仅超管） ---------- */
    function loadKinds() {
      panel.innerHTML = '';
      panel.appendChild(UI.skeleton(3));
      api.taskKinds().then(function (res) {
        state.kinds = res.list || [];
        state.isSuper = !!res.isSuper;
        tabKind.style.display = state.isSuper ? '' : 'none';
        paintKinds();
      }).catch(function (e) {
        panel.innerHTML = '';
        panel.appendChild(UI.errorState({ message: e.message, onRetry: loadKinds }));
      });
    }

    function paintKinds() {
      panel.innerHTML = '';
      var card = U.el('div', { class: 'card' });
      card.appendChild(U.el('div', { class: 'toolbar' }, [
        U.el('span', {
          class: 'small muted',
          text: '共 ' + state.kinds.length + ' 个类型 · 内置「系统任务」不可删除、不可停用；被任务模板引用时只能停用。'
        }),
        U.el('span', { class: 'spacer' }),
        U.el('button', {
          class: 'btn btn-ghost btn-sm', type: 'button', html: UI.icon('refresh', 15),
          onclick: function () { loadKinds(); }
        })
      ]));

      var nameInput = U.el('input', {
        class: 'input', maxLength: 20, placeholder: '新类型名称（2–20 字）', style: { maxWidth: '220px' }
      });
      var sortInput = U.el('input', {
        class: 'input', type: 'number', min: 0, max: 999,
        value: state.kinds.reduce(function (m, k) { return Math.max(m, Number(k.sortOrder) || 0); }, 0) + 1,
        style: { maxWidth: '100px' }
      });
      var addBtn = U.el('button', {
        class: 'btn btn-primary btn-sm', type: 'button', text: '新增类型',
        onclick: function () {
          var name = String(nameInput.value || '').trim();
          if (name.length < 2 || name.length > 20) { UI.toast('类型名称需 2–20 个字', 'error'); return; }
          UI.btnLoading(addBtn, true, '保存中…');
          api.saveTaskKind({ name: name, sortOrder: parseInt(sortInput.value, 10) || 0 }).then(function () {
            UI.btnLoading(addBtn, false);
            UI.toast('类型已新增', 'success');
            loadKinds();
          }).catch(function (e) {
            UI.btnLoading(addBtn, false);
            UI.toast(e.message, 'error');
          });
        }
      });
      card.appendChild(U.el('div', {
        class: 'toolbar', style: { alignItems: 'flex-end', flexWrap: 'wrap' }
      }, [
        U.el('div', { class: 'field', style: { margin: '0' } }, [U.el('span', { class: 'field-label', text: '类型名称' }), nameInput]),
        U.el('div', { class: 'field', style: { margin: '0' } }, [U.el('span', { class: 'field-label', text: '排序' }), sortInput]),
        addBtn
      ]));

      var wrap = U.el('div', { class: 'table-wrap' });
      var table = U.el('table', { class: 'data-table', style: { minWidth: '640px' } });
      table.innerHTML = '<thead><tr><th>类型名称</th><th>排序</th><th>状态</th><th>引用模板</th><th>操作</th></tr></thead>';
      var tbody = U.el('tbody');
      var sorted = state.kinds.slice().sort(function (a, b) {
        var sa = Number(a.sortOrder) || 0, sb = Number(b.sortOrder) || 0;
        if (sa !== sb) return sa - sb;
        return String(a.name).localeCompare(String(b.name));
      });

      sorted.forEach(function (k, idx) {
        var tr = U.el('tr');
        var nameCell = U.el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, [
          U.el('span', { class: 'strong', text: k.name })
        ]);
        if (k.builtin) nameCell.appendChild(UI.badge('内置', 'brand'));
        tr.appendChild(U.el('td', {}, [nameCell]));
        tr.appendChild(U.el('td', { class: 'small', text: String(k.sortOrder) }));
        tr.appendChild(U.el('td', {}, [
          UI.badge(k.enabled ? '启用' : '停用', k.enabled ? 'success' : 'muted')
        ]));
        tr.appendChild(U.el('td', {
          class: 'small',
          text: k.usage > 0 ? k.usage + ' 个模板' : '未被引用'
        }));

        var ops = U.el('div', { class: 'table-actions' });
        ops.appendChild(U.el('button', {
          class: 'btn-text', type: 'button', text: '上移',
          onclick: function () { moveKind(k, -1); }
        }));
        ops.appendChild(U.el('button', {
          class: 'btn-text', type: 'button', text: '下移',
          onclick: function () { moveKind(k, 1); }
        }));
        ops.appendChild(U.el('button', {
          class: 'btn-text', type: 'button', text: '改名',
          onclick: function () { renameKind(k); }
        }));
        ops.appendChild(U.el('button', {
          class: 'btn-text', type: 'button', text: k.enabled ? '停用' : '启用',
          style: k.builtin ? { opacity: '.45', cursor: 'not-allowed' } : null,
          onclick: function () { toggleKind(k); }
        }));
        ops.appendChild(U.el('button', {
          class: 'btn-text danger', type: 'button', text: '删除',
          style: k.builtin ? { opacity: '.45', cursor: 'not-allowed' } : null,
          onclick: function () { removeKind(k); }
        }));
        tr.appendChild(U.el('td', {}, [ops]));
        tbody.appendChild(tr);
      });

      table.appendChild(tbody);
      wrap.appendChild(table);
      card.appendChild(wrap);
      panel.appendChild(card);
    }

    function moveKind(k, dir) {
      var sorted = state.kinds.slice().sort(function (a, b) {
        var sa = Number(a.sortOrder) || 0, sb = Number(b.sortOrder) || 0;
        if (sa !== sb) return sa - sb;
        return String(a.name).localeCompare(String(b.name));
      });
      var idx = sorted.map(function (x) { return x.id; }).indexOf(k.id);
      var other = sorted[idx + dir];
      if (!other) return;
      var a = Number(k.sortOrder) || 0;
      var b = Number(other.sortOrder) || 0;
      var bs = a === b ? (dir < 0 ? a - 1 : a + 1) : b;
      api.saveTaskKind({ id: k.id, name: k.name, sortOrder: bs, enabled: k.enabled }).then(function () {
        return api.saveTaskKind({ id: other.id, name: other.name, sortOrder: a, enabled: other.enabled });
      }).then(function () {
        loadKinds();
      }).catch(function (e) { UI.toast(e.message, 'error'); });
    }

    function renameKind(k) {
      var form = U.el('form', { class: 'form-stack', onsubmit: function (e) { e.preventDefault(); } });
      form.innerHTML = '<div class="field"><label class="field-label">类型名称 <i class="req">*</i></label>' +
        '<input class="input" name="name" maxlength="20" value="' + esc(k.name) + '">' +
        '<div class="hint">2–20 个字，名称不可重复。</div></div>';
      UI.openModal({
        title: '修改类型名称',
        body: form,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '保存', class: 'btn-primary',
            onClick: function (btn, close) {
              var name = String(new FormData(form).get('name') || '').trim();
              if (name.length < 2 || name.length > 20) { UI.toast('类型名称需 2–20 个字', 'error'); return false; }
              UI.btnLoading(btn, true, '保存中…');
              api.saveTaskKind({ id: k.id, name: name, sortOrder: k.sortOrder, enabled: k.enabled }).then(function () {
                UI.btnLoading(btn, false);
                close();
                UI.toast('已保存', 'success');
                loadKinds();
              }).catch(function (e) {
                UI.btnLoading(btn, false);
                UI.toast(e.message, 'error');
              });
              return false;
            }
          }
        ]
      });
    }

    function toggleKind(k) {
      if (k.builtin) { UI.toast('内置类型不可停用', 'error'); return; }
      var next = !k.enabled;
      UI.confirm({
        title: next ? '启用类型' : '停用类型',
        message: next
          ? '启用后新建任务时可在该类型下选择。'
          : '停用后新建任务时不可选择该类型，已有任务仍照常展示其类型名。',
        confirmText: next ? '启用' : '停用'
      }).then(function (yes) {
        if (!yes) return;
        api.saveTaskKind({ id: k.id, name: k.name, sortOrder: k.sortOrder, enabled: next }).then(function () {
          UI.toast(next ? '已启用' : '已停用', 'success');
          loadKinds();
        }).catch(function (e) { UI.toast(e.message, 'error'); });
      });
    }

    function removeKind(k) {
      if (k.builtin) { UI.toast('内置类型不可删除', 'error'); return; }
      if (k.usage > 0) { UI.toast('该类型已被 ' + k.usage + ' 个任务模板引用，不能删除，请改为停用', 'error'); return; }
      UI.confirm({
        title: '删除类型',
        message: '确认删除类型「' + k.name + '」？删除后不可恢复。',
        confirmText: '删除'
      }).then(function (yes) {
        if (!yes) return;
        api.deleteTaskKind(k.id).then(function () {
          UI.toast('已删除', 'success');
          loadKinds();
        }).catch(function (e) { UI.toast(e.message, 'error'); });
      });
    }

    /* 单行模板：isChild 为子任务（缩进展示），母任务可折叠展开 */
    function templateRow(t, isChild) {
      var tr = U.el('tr');
      var titleBox = U.el('div', { style: isChild ? { paddingLeft: '22px', position: 'relative' } : null });
      if (isChild) {
        titleBox.appendChild(U.el('span', {
          class: 'small muted',
          style: { position: 'absolute', left: '4px', top: '0' },
          text: '└'
        }));
      }
      var titleLine = U.el('div', { class: 'strong', style: { display: 'flex', alignItems: 'center', gap: '6px' } });
      if (!isChild && t.isGroup) {
        var caret = U.el('button', {
          class: 'btn-text', type: 'button',
          style: { padding: '0 2px', fontSize: '12px', minWidth: '16px' },
          text: state.collapsed[t.id] ? '▸' : '▾'
        });
        caret.addEventListener('click', function () {
          state.collapsed[t.id] = !state.collapsed[t.id];
          paintTemplates();
        });
        titleLine.appendChild(caret);
      }
      titleLine.appendChild(U.el('span', { text: t.title }));
      if (t.kindId && t.kindId !== 'sys') titleLine.appendChild(UI.badge(t.kindName || '类型', 'info'));
      if (!isChild && t.isGroup) titleLine.appendChild(UI.badge('分组 ' + t.childCount, 'brand'));
      if (t.completionMode === 'confirm') titleLine.appendChild(UI.badge('点击完成', 'info'));
      if (t.checklistEnabled) titleLine.appendChild(UI.badge('题库', 'info'));
      titleLine.appendChild(UI.badge(t.completionScope === 'all' ? '全员提交' : '任意一人', t.completionScope === 'all' ? 'warn' : 'muted'));
      if (t.assigneeName && t.completionScope !== 'all') {
        var assigneeLabel = (!isChild && t.isGroup)
          ? '组默认 · ' + t.assigneeName
          : (isChild
            ? (t.assigneeOverride ? '单独 · ' : '继承 · ') + t.assigneeName
            : '个人 · ' + t.assigneeName);
        titleLine.appendChild(UI.badge(assigneeLabel, 'warn'));
      }
      titleBox.appendChild(titleLine);
      titleBox.appendChild(U.el('div', {
        class: 'small muted',
        style: { maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        text: t.content
      }));
      tr.appendChild(U.el('td', {}, [titleBox]));
      tr.appendChild(U.el('td', { class: 'small' }, [
        U.el('div', { text: t.cycleLabel }),
        U.el('div', { class: 'muted', style: { marginTop: '2px' }, text: '发布 ' + (t.publishTime || '00:00') + ' · 截止 ' + (t.deadlineTime || '23:59') })
      ]));
      tr.appendChild(U.el('td', { class: 'small', text: t.startDate + (t.endDate ? ' ~ ' + t.endDate : ' 起长期') }));
      tr.appendChild(U.el('td', { class: 'small', text: t.storeCodes ? t.storeCodes : '全部门店' }));
      tr.appendChild(U.el('td', {}, [
        UI.badge(t.status === 'enabled' ? '启用' : '停用', t.status === 'enabled' ? 'success' : 'muted')
      ]));

      var agg = t.stats || { total: 0, approved: 0 };
      if (!isChild && t.isGroup) {
        agg = { total: 0, approved: 0 };
        (t.children || []).forEach(function (c) {
          agg.total += (c.stats || {}).total || 0;
          agg.approved += (c.stats || {}).approved || 0;
        });
      }
      tr.appendChild(U.el('td', {
        class: 'small',
        text: agg.total ? (Math.round(agg.approved * 1000 / agg.total) / 10 + '%（' + agg.approved + '/' + agg.total + '）') : '—'
      }));
      tr.appendChild(U.el('td', {}, [isChild ? todayBadge(t) : groupTodayBadge(t)]));

      var ops = U.el('div', { class: 'table-actions' });
      if (!isChild) {
        ops.appendChild(U.el('button', {
          class: 'btn-text', type: 'button', text: '题库',
          onclick: function () { openChecklist(t); }
        }));
      }
      if (!isChild && t.isGroup) {
        ops.appendChild(U.el('button', {
          class: 'btn-text', type: 'button', text: '新建子任务',
          onclick: function () { openForm(null, t.id); }
        }));
      } else {
        ops.appendChild(U.el('button', {
          class: 'btn-text', type: 'button', text: '完成率',
          onclick: function () { openStats(t); }
        }));
      }
      ops.appendChild(U.el('button', {
        class: 'btn-text', type: 'button', text: '编辑',
        onclick: function () { openForm(t); }
      }));
      ops.appendChild(U.el('button', {
        class: 'btn-text', type: 'button', text: t.status === 'enabled' ? '停用' : '启用',
        onclick: function () { toggle(t); }
      }));
      ops.appendChild(U.el('button', {
        class: 'btn-text danger', type: 'button', text: '删除',
        onclick: function () { remove(t); }
      }));
      var td = U.el('td');
      td.appendChild(ops);
      tr.appendChild(td);
      return tr;
    }

    /* 母任务本期进度：子任务当日已通过数 / 当日子任务实例总数 */
    function groupTodayBadge(t) {
      var g = t.groupToday || { total: 0, approved: 0, done: false, text: '—' };
      if (!g.total) return U.el('span', { class: 'small muted', text: '今日无任务' });
      return UI.badge(g.done ? ('已完成 ' + g.text) : ('进度 ' + g.text), g.done ? 'success' : 'info');
    }

    function todayBadge(t) {
      if (!t.todayStatus) return U.el('span', { class: 'small muted', text: '今日无任务' });
      var map = { pending: ['待完成', 'warn'], submitted: ['待审核', 'info'], approved: ['已通过', 'success'], rejected: ['已驳回', 'danger'], overdue: ['已逾期', 'danger'] };
      var m = map[t.todayStatus] || ['—', 'muted'];
      var box = U.el('div', {}, [UI.badge(m[0], m[1])]);
      if (t.todaySubmitter) box.appendChild(U.el('div', { class: 'small muted', style: { marginTop: '2px' }, text: t.todaySubmitter }));
      return box;
    }

    /* 当前页签对应的列表刷新：历史完成页签不跳回执行与审核 */
    function refreshList() {
      if (state.tab === 'history') loadHistory();
      else loadInstances();
    }

    function loadInstances() {
      panel.innerHTML = '';
      panel.appendChild(UI.skeleton(3));
      api.adminTaskInstances({ date: state.date, status: state.status }).then(function (res) {
        state.rows = res.list || [];
        state.counts = res.counts || {};
        paintPending(res.pendingReview || 0);
        paintInstances(res);
      }).catch(function (e) {
        panel.innerHTML = '';
        panel.appendChild(UI.errorState({ message: e.message, onRetry: loadInstances }));
      });
    }

    function paintInstances(res) {
      panel.innerHTML = '';
      var card = U.el('div', { class: 'card' });
      var toolbar = U.el('div', { class: 'toolbar' });

      var dateInput = U.el('input', { class: 'input', type: 'date', value: state.date, style: { maxWidth: '170px' } });
      dateInput.addEventListener('change', function () {
        state.date = this.value;
        loadInstances();
      });
      toolbar.appendChild(U.el('span', { class: 'small muted', text: '期间日期' }));
      toolbar.appendChild(dateInput);
      toolbar.appendChild(U.el('button', {
        class: 'btn-text', type: 'button', text: '全部日期',
        onclick: function () { state.date = ''; loadInstances(); }
      }));

      var statusSel = U.el('select', { class: 'select', style: { maxWidth: '150px' } });
      [['submitted', '待审核'], ['all', '全部状态'], ['pending', '待完成'], ['overdue', '已逾期'], ['approved', '已通过'], ['rejected', '已驳回']].forEach(function (o) {
        statusSel.appendChild(U.el('option', { value: o[0], text: o[1], selected: state.status === o[0] }));
      });
      statusSel.addEventListener('change', function () {
        state.status = this.value;
        loadInstances();
      });
      toolbar.appendChild(statusSel);
      toolbar.appendChild(U.el('span', { class: 'spacer' }));
      toolbar.appendChild(U.el('span', {
        class: 'small muted',
        text: '待完成 ' + (state.counts.pending || 0) + ' · 逾期 ' + (state.counts.overdue || 0) +
          ' · 待审核 ' + (state.counts.submitted || 0) +
          ' · 已通过 ' + (state.counts.approved || 0) + ' · 已驳回 ' + (state.counts.rejected || 0)
      }));
      card.appendChild(toolbar);

      if (!state.rows.length) {
        card.appendChild(UI.emptyState({
          icon: 'check', title: '没有符合条件的任务',
          desc: '调整期间日期或状态筛选后再试。'
        }));
        panel.appendChild(card);
        return;
      }

      var wrap = U.el('div', { class: 'table-wrap' });
      var table = U.el('table', { class: 'data-table', style: { minWidth: '960px' } });
      table.innerHTML = '<thead><tr><th>任务</th><th>期间</th><th>状态</th><th>提交人</th><th>提交时间</th>' +
        '<th>返图</th><th>审核</th><th>操作</th></tr></thead>';
      var tbody = U.el('tbody');

      state.rows.forEach(function (r) {
        var tr = U.el('tr');
        tr.setAttribute('data-task-id', r.id);
        if (focusTask && String(r.id) === String(focusTask)) {
          tr.style.background = 'rgba(225,6,0,0.06)';
          setTimeout(function () {
            if (tr.scrollIntoView) tr.scrollIntoView({ block: 'center', behavior: 'smooth' });
          }, 80);
        }
        tr.appendChild(U.el('td', {}, [
          U.el('div', { class: 'strong', text: r.title }),
          r.groupTitle ? U.el('div', { class: 'small muted', text: '分组：' + r.groupTitle }) : null,
          U.el('div', { class: 'small muted', text: r.cycleLabel })
        ]));
        tr.appendChild(U.el('td', { class: 'small', text: U.fmtDate(r.periodDate) }));
        tr.appendChild(U.el('td', {}, [UI.badge(r.statusLabel, statusCls(r.status))]));
        tr.appendChild(U.el('td', { class: 'small', text: r.submitterName || '—' }));
        tr.appendChild(U.el('td', { class: 'small', text: r.submittedAt ? U.fmtTime(r.submittedAt) : '—' }));
        tr.appendChild(U.el('td', {}, [thumbCell(r)]));
        tr.appendChild(U.el('td', {}, [
          r.reviewedBy
            ? U.el('div', {}, [
              U.el('div', { class: 'small', text: r.reviewedBy }),
              U.el('div', { class: 'small muted', text: U.fmtTime(r.reviewedAt) }),
              r.rejectReason ? U.el('div', { class: 'small', style: { color: 'var(--danger)' }, text: r.rejectReason }) : null
            ])
            : U.el('span', { class: 'small muted', text: '—' })
        ]));

        var ops = U.el('div', { class: 'table-actions' });
        if (r.status === 'submitted' && r.hasAssignments) {
          ops.appendChild(U.el('button', {
            class: 'btn-text', type: 'button', text: '逐条审核',
            onclick: function () { openDetail(r); }
          }));
        } else if (r.status === 'submitted') {
          ops.appendChild(U.el('button', {
            class: 'btn-text', type: 'button', text: '通过',
            onclick: function () { review(r, 'approve'); }
          }));
          ops.appendChild(U.el('button', {
            class: 'btn-text danger', type: 'button', text: '驳回',
            onclick: function () { openReject(r); }
          }));
        }
        ops.appendChild(U.el('button', {
          class: 'btn-text', type: 'button', text: '详情',
          onclick: function () { openDetail(r); }
        }));
        var td = U.el('td');
        td.appendChild(ops);
        tr.appendChild(td);
        tbody.appendChild(tr);
      });

      table.appendChild(tbody);
      wrap.appendChild(table);
      card.appendChild(wrap);
      panel.appendChild(card);
    }

    /* ---------- 历史完成：按日期查询当天任务与子任务 ---------- */
    function loadHistory() {
      panel.innerHTML = '';
      panel.appendChild(UI.skeleton(3));
      api.adminTaskHistory({ date: state.historyDate }).then(function (res) {
        state.historyRows = res.rows || [];
        state.historyCounts = res.counts || {};
        paintHistory();
      }).catch(function (e) {
        panel.innerHTML = '';
        panel.appendChild(UI.errorState({ message: e.message, onRetry: loadHistory }));
      });
    }

    function paintHistory() {
      panel.innerHTML = '';
      var card = U.el('div', { class: 'card' });
      var toolbar = U.el('div', { class: 'toolbar' });
      var dateInput = U.el('input', { class: 'input', type: 'date', value: state.historyDate, style: { maxWidth: '170px' } });
      dateInput.addEventListener('change', function () {
        state.historyDate = this.value || U.today();
        loadHistory();
      });
      toolbar.appendChild(U.el('span', { class: 'small muted', text: '查看日期' }));
      toolbar.appendChild(dateInput);
      toolbar.appendChild(U.el('button', {
        class: 'btn-text', type: 'button', text: '今天',
        onclick: function () { state.historyDate = U.today(); loadHistory(); }
      }));
      toolbar.appendChild(U.el('span', { class: 'spacer' }));
      var c = state.historyCounts || {};
      toolbar.appendChild(U.el('span', {
        class: 'small muted',
        text: '共 ' + (c.total || 0) + ' 条 · 已通过 ' + (c.approved || 0) + ' · 待审核 ' + ((c.pending || 0) + (c.submitted || 0)) +
          ' · 已驳回 ' + (c.rejected || 0) + ' · 未完成 ' + (c.unsubmitted || 0) + ' · 逾期 ' + (c.overdue || 0)
      }));
      card.appendChild(toolbar);

      if (!state.historyRows.length) {
        card.appendChild(UI.emptyState({
          icon: 'check', title: '当天没有任务记录',
          desc: '切换日期查看其他日期的完成情况。'
        }));
        panel.appendChild(card);
        return;
      }

      var wrap = U.el('div', { class: 'table-wrap' });
      var table = U.el('table', { class: 'data-table', style: { minWidth: '940px' } });
      table.innerHTML = '<thead><tr><th>任务 / 子任务</th><th>执行人</th><th>完成时间</th><th>审批状态</th><th>返图</th><th>操作</th></tr></thead>';
      var tbody = U.el('tbody');
      state.historyRows.forEach(function (row) {
        var tr = U.el('tr');
        tr.appendChild(U.el('td', {}, [
          U.el('div', { class: 'strong', text: row.title }),
          row.subcategoryName ? U.el('div', { class: 'small muted', text: '子任务：' + row.subcategoryName }) : null,
          row.groupTitle ? U.el('div', { class: 'small muted', text: '分组：' + row.groupTitle }) : null
        ]));
        tr.appendChild(U.el('td', { class: 'small', text: row.staffName || '—' }));
        tr.appendChild(U.el('td', { class: 'small', text: row.submittedAt ? U.fmtTime(row.submittedAt) : '—' }));
        tr.appendChild(U.el('td', {}, [
          UI.badge(row.statusLabel || '—', historyCls(row.status)),
          row.reviewNote ? U.el('div', { class: 'small', style: { color: 'var(--danger)', marginTop: '2px' }, text: row.reviewNote }) : null
        ]));
        tr.appendChild(U.el('td', {}, [thumbCell({ images: row.photos, title: row.title })]));
        var ops = U.el('div', { class: 'table-actions' });
        ops.appendChild(U.el('button', {
          class: 'btn-text', type: 'button', text: '详情',
          onclick: function () { openDetail({ id: row.instanceId }); }
        }));
        tr.appendChild(U.el('td', {}, [ops]));
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      wrap.appendChild(table);
      card.appendChild(wrap);
      panel.appendChild(card);
    }

    function historyCls(s) {
      if (s === 'approved') return 'success';
      if (s === 'rejected' || s === 'overdue') return 'danger';
      if (s === 'submitted' || s === 'pending') return 'warn';
      return 'muted';
    }

    function statusCls(s) {
      return s === 'approved' ? 'success'
        : (s === 'rejected' || s === 'overdue' ? 'danger' : (s === 'submitted' ? 'info' : 'warn'));
    }

    function thumbCell(r) {
      if (!r.images || !r.images.length) return U.el('span', { class: 'small muted', text: '—' });
      var box = U.el('div', { style: { display: 'flex', gap: '4px' } });
      r.images.slice(0, 3).forEach(function (key, i) {
        var img = U.el('img', {
          alt: '返图',
          style: { width: '38px', height: '38px', objectFit: 'cover', borderRadius: '4px', cursor: 'pointer', border: '1px solid var(--line)' }
        });
        api.getFileUrl(key).then(function (url) { if (url) img.src = url; });
        img.addEventListener('click', function () {
          api.getFileUrl(key).then(function (url) {
            if (url) UI.imageViewer({ url: url, title: r.title + ' · 返图 ' + (i + 1) });
          });
        });
        box.appendChild(img);
      });
      if (r.images.length > 3) box.appendChild(U.el('span', { class: 'small muted', text: '+' + (r.images.length - 3) }));
      return box;
    }

    /* ---------- 模板表单 ---------- */
    /* 新建任务：只保留标题、分类、完成时间/周期；题库可关联已有题库，也可留空稍后维护 */
    function openSimpleForm() {
      /* 从「执行与审核 / 历史完成」直接点新建时，先补齐题库下拉所需的任务列表 */
      if (!state.templates.length && !state._bankTried) {
        state._bankTried = true;
        api.adminTaskTemplates().then(function (res) {
          state.templates = res.list || [];
          state.kinds = res.kinds || state.kinds;
          state.isSuper = !!res.isSuper;
          state.store = res.store || state.store;
          openSimpleForm();
        }).catch(function () { openSimpleForm(); });
        return;
      }
      var cycles = [['once', '一次性'], ['daily', '日循环'], ['weekly', '周循环'], ['monthly', '月循环']];
      var wd = [[1, '周一'], [2, '周二'], [3, '周三'], [4, '周四'], [5, '周五'], [6, '周六'], [7, '周日']];
      var kindOpts = state.kinds.filter(function (k) {
        return k.enabled !== false && k.enabled !== 0 && k.enabled !== '0';
      });
      if (!kindOpts.length) kindOpts = [{ id: 'sys', name: '系统任务' }];
      var banks = state.templates.filter(function (t) {
        return t.checklistEnabled && !t.isGroup && !t.parentId;
      });
      var form = U.el('form', { class: 'form-stack', onsubmit: function (e) { e.preventDefault(); } });
      form.innerHTML =
        '<div class="field"><label class="field-label">任务标题 <i class="req">*</i></label>' +
        '<input class="input" name="title" maxlength="60" placeholder="如：晚班闭店清洁"></div>' +
        '<div class="field"><label class="field-label">任务分类 <i class="req">*</i></label>' +
        '<select class="select" name="kindId">' + kindOpts.map(function (k) {
          return '<option value="' + esc(k.id) + '"' + (k.id === 'sys' ? ' selected' : '') + '>' + esc(k.name) + '</option>';
        }).join('') + '</select>' +
        '<div class="hint">任务分类由超管在「任务类型」页签维护；新建任务默认使用当前启用分类。</div></div>' +
        '<div class="field"><label class="field-label">关联题库（可选）</label>' +
        '<select class="select" name="bankTemplateId">' +
        '<option value="">不关联，稍后在「题库」中维护内容</option>' +
        banks.map(function (b) {
          return '<option value="' + esc(b.id) + '">' + esc(b.title) + '</option>';
        }).join('') + '</select>' +
        '<div class="hint">选择已有题库后，会把其中的子分类、题目、示例图复制到本任务；也可以先创建空任务，再点任务行的「题库」维护。</div></div>' +
        '<div class="field"><label class="field-label">任务完成时间 / 周期 <i class="req">*</i></label>' +
        '<select class="select" name="cycle">' + cycles.map(function (c) {
          return '<option value="' + c[0] + '"' + (c[0] === 'daily' ? ' selected' : '') + '>' + c[1] + '</option>';
        }).join('') + '</select></div>' +
        '<div class="field" data-weekly style="display:none"><label class="field-label">星期几（可多选） <i class="req">*</i></label>' +
        '<div style="display:flex;flex-wrap:wrap;gap:10px 14px;">' + wd.map(function (w) {
          return '<label style="font-weight:400;"><input type="checkbox" name="wd" value="' + w[0] + '"> ' + w[1] + '</label>';
        }).join('') + '</div></div>' +
        '<div class="field" data-monthly style="display:none"><label class="field-label">每月几号 <i class="req">*</i></label>' +
        '<select class="select" name="monthDay">' + dayOptions(1) + '</select></div>' +
        '<div class="field"><label class="field-label">发布与截止时间 <i class="req">*</i></label>' +
        '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">' +
        '<input class="input" type="time" name="publishTime" value="00:00" style="max-width:130px">' +
        '<span class="small muted">发布</span>' +
        '<input class="input" type="time" name="deadlineTime" value="23:59" style="max-width:130px">' +
        '<span class="small muted">截止</span>' +
        '</div></div>' +
        '<div class="field"><label class="field-label">生效日期 <i class="req">*</i></label>' +
        '<div style="display:flex;gap:8px;align-items:center;">' +
        '<input class="input" type="date" name="startDate" value="' + esc(U.today()) + '">' +
        '<span class="small muted">至</span>' +
        '<input class="input" type="date" name="endDate" value="">' +
        '</div><div class="hint">结束日期留空表示长期有效。</div></div>';

      var cycleSel = form.querySelector('[name=cycle]');
      var weeklyBox = form.querySelector('[data-weekly]');
      var monthlyBox = form.querySelector('[data-monthly]');
      function syncCycle() {
        weeklyBox.style.display = cycleSel.value === 'weekly' ? '' : 'none';
        monthlyBox.style.display = cycleSel.value === 'monthly' ? '' : 'none';
      }
      cycleSel.addEventListener('change', syncCycle);
      syncCycle();

      UI.openModal({
        title: '新建任务',
        subtitle: '填写标题、分类和完成时间即可创建；内容在题库中维护',
        body: form,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '保存', class: 'btn-primary',
            onClick: function (btn, close) {
              var fd = new FormData(form);
              var title = String(fd.get('title') || '').trim();
              if (title.length < 2) { UI.toast('任务标题至少 2 个字', 'error'); return false; }
              var cycle = String(fd.get('cycle') || 'daily');
              var weekdays = Array.prototype.slice.call(form.querySelectorAll('[name=wd]')).filter(function (x) { return x.checked; })
                .map(function (x) { return parseInt(x.value, 10); });
              var startDate = String(fd.get('startDate') || '');
              if (!startDate) { UI.toast('请选择生效开始日期', 'error'); return false; }
              var publishTime = String(fd.get('publishTime') || '00:00');
              var deadlineTime = String(fd.get('deadlineTime') || '23:59');
              if (deadlineTime <= publishTime) { UI.toast('截止时间必须晚于发布时间（同一天内）', 'error'); return false; }
              if (cycle === 'weekly' && !weekdays.length) { UI.toast('周循环请至少选择一个星期', 'error'); return false; }
              var monthDay = parseInt(fd.get('monthDay'), 10) || 0;
              if (cycle === 'monthly' && !monthDay) { UI.toast('月循环请选择每月几号', 'error'); return false; }
              UI.btnLoading(btn, true, '保存中…');
              api.saveTaskTemplate({
                id: '',
                parentId: '',
                title: title,
                content: '',
                kindId: String(fd.get('kindId') || 'sys'),
                bankTemplateId: String(fd.get('bankTemplateId') || ''),
                cycle: cycle,
                weekdays: weekdays,
                monthDay: monthDay,
                startDate: startDate,
                endDate: String(fd.get('endDate') || ''),
                publishTime: publishTime,
                deadlineTime: deadlineTime,
                storeCodes: '',
                status: 'enabled',
                completionMode: 'upload',
                completionScope: 'any',
                assigneeMode: 'self',
                assigneeId: '',
                linkUrl: '',
                sampleImages: []
              }).then(function () {
                UI.btnLoading(btn, false);
                close();
                UI.toast('任务已创建', 'success');
                loadTemplates();
              }).catch(function (e) {
                UI.btnLoading(btn, false);
                UI.toast(e.message, 'error');
              });
              return false;
            }
          }
        ]
      });
    }

    function openForm(t, presetParentId) {
      if (!t && !presetParentId) { openSimpleForm(); return; }
      var editing = !!t;
      var canBeChild = !(t && t.isGroup);
      var currentParent = t ? (t.parentId || '') : (presetParentId || '');
      var topLevel = state.templates.filter(function (x) { return !t || x.id !== t.id; });
      var parentField;
      if (canBeChild) {
        parentField =
          '<div class="field"><label class="field-label">任务归属</label>' +
          '<select class="select" name="parentId">' +
          '<option value=""' + (currentParent ? '' : ' selected') + '>独立任务（顶层）</option>' +
          topLevel.map(function (x) {
            return '<option value="' + esc(x.id) + '"' + (currentParent === x.id ? ' selected' : '') + '>作为子任务 · ' + esc(x.title) +
              (x.isGroup ? '（已有 ' + x.childCount + ' 个子任务）' : '') + '</option>';
          }).join('') +
          '</select>' +
          '<div class="hint" data-parent-hint>选择母任务后本任务不再生成独立实例，循环规则、生效日期、适用门店与启停状态全部继承母任务。</div></div>';
      } else {
        parentField = '<div class="field"><label class="field-label">任务归属</label>' +
          '<input type="hidden" name="parentId" value="">' +
          '<div class="hint">该任务已有子任务，只能作为母任务；新增子任务请在该行点击「新建子任务」。</div></div>';
      }
      var canAssign = !!(state.me && (state.me.position === '店长' || state.me.position === '店助'));
      var modeField =
        '<div class="field"><label class="field-label">完成方式</label>' +
        '<select class="select" name="completionMode">' +
        '<option value="upload"' + ((!t || t.completionMode !== 'confirm') ? ' selected' : '') + '>上传附件完成（需上传返图，管理员审核）</option>' +
        '<option value="confirm"' + (t && t.completionMode === 'confirm' ? ' selected' : '') + '>点击完成（员工点击即可完成）</option>' +
        '</select>' +
        '<div class="hint">上传附件完成适用于需要留档的任务；点击完成适用于检查、签到等无需返图的任务。</div></div>';
      var currentIsChild = !!currentParent;
      var parentRow = currentIsChild ? state.templates.filter(function (x) { return x.id === currentParent; })[0] : null;
      var scopeVal = (t && t.completionScope) ? t.completionScope
        : (parentRow && parentRow.completionScope === 'all' ? 'all' : 'any');
      var scopeField =
        '<div class="field" data-own="scope"><label class="field-label">提交方式</label>' +
        '<select class="select" name="completionScope">' +
        '<option value="any"' + (scopeVal !== 'all' ? ' selected' : '') + '>任意一人提交即可（默认）</option>' +
        '<option value="all"' + (scopeVal === 'all' ? ' selected' : '') + '>全员提交才算完成</option>' +
        '</select>' +
        '<div class="hint">全员模式：每位执行人都需提交，全部完成后整条任务才完成；已提交的人不再看到该任务。全员任务不支持分配，子任务强制继承母任务。</div></div>';
      var inheritSelected = currentIsChild && (!t || !t.assigneeOverride);
      var assigneeField = canAssign
        ? '<div class="field" data-assignee-field><label class="field-label">指派给</label>' +
          '<select class="select" name="assigneeId">' +
          '<option value="inherit" data-role="inherit"' + (inheritSelected ? ' selected' : '') + '>继承母任务（默认：公共任务）</option>' +
          '<option value="" data-role="public"' + (!inheritSelected && !(t && t.assigneeId) ? ' selected' : '') + '>全店员工（公共任务）</option>' +
          state.staffOptions.map(function (s) {
            return '<option value="' + esc(s.id) + '"' + (!inheritSelected && t && t.assigneeId === s.id ? ' selected' : '') + '>' +
              esc(s.displayName || s.name) + ' · ' + esc(s.position) + '</option>';
          }).join('') +
          '</select>' +
          '<div class="hint" data-assignee-hint></div></div>'
        : '<input type="hidden" name="assigneeId" value="' + esc(inheritSelected ? '' : (t ? (t.assigneeId || '') : '')) + '">' +
          '<input type="hidden" name="assigneeMode" value="' + (inheritSelected ? 'inherit' : 'self') + '">';
      var form = U.el('form', { class: 'form-stack', onsubmit: function (e) { e.preventDefault(); } });
      var cycles = [['once', '一次性'], ['daily', '日循环'], ['weekly', '周循环'], ['monthly', '月循环']];
      var wd = [[1, '周一'], [2, '周二'], [3, '周三'], [4, '周四'], [5, '周五'], [6, '周六'], [7, '周日']];
      var pickedWd = (t && t.cycle === 'weekly' && t.weekdays) ? t.weekdays : [];
      var currentKindId = t ? (t.kindId || 'sys') : 'sys';
      var kindSelectHtml = state.kinds.filter(function (k) {
        return k.enabled !== false || (t && (t.kindId || 'sys') === k.id);
      }).map(function (k) {
        return '<option value="' + esc(k.id) + '"' + (currentKindId === k.id ? ' selected' : '') + '>' +
          esc(k.name) + (k.enabled === false ? '（已停用）' : '') + '</option>';
      }).join('');
      if (!kindSelectHtml) kindSelectHtml = '<option value="sys">系统任务</option>';

      form.innerHTML =
        '<div class="field"><label class="field-label">任务标题 <i class="req">*</i></label>' +
        '<input class="input" name="title" maxlength="60" placeholder="如：晚班闭店清洁" value="' + esc(t ? t.title : '') + '"></div>' +
        '<div class="field"><label class="field-label">具体内容（可选）</label>' +
        '<textarea class="textarea" name="content" rows="4" maxlength="2000" placeholder="可留空；任务内容可在「题库」中按子分类和题目维护">' + esc(t ? t.content : '') + '</textarea></div>' +
        '<div class="field" data-own="kind"><label class="field-label">类型</label>' +
        '<select class="select" name="kindId">' + kindSelectHtml + '</select>' +
        '<div class="hint">类型由超管在「任务类型」页签维护；停用类型不出现在新建选项中，已有任务仍展示原类型名。</div></div>' +
        parentField +
        modeField +
        scopeField +
        '<div class="field" data-own="schedule"><label class="field-label">发布与截止时间 <i class="req">*</i></label>' +
        '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">' +
        '<input class="input" type="time" name="publishTime" value="' + esc(t ? (t.publishTime || '00:00') : '00:00') + '" style="max-width:130px">' +
        '<span class="small muted">发布</span>' +
        '<input class="input" type="time" name="deadlineTime" value="' + esc(t ? (t.deadlineTime || '23:59') : '23:59') + '" style="max-width:130px">' +
        '<span class="small muted">截止</span>' +
        '</div><div class="hint">按任务期次当天生效；截止必须晚于发布（同一天内）。到点后员工端才可见，超过截止未完成自动转逾期。</div></div>' +
        assigneeField +
        '<div class="field" data-own="cycle"><label class="field-label">循环规则 <i class="req">*</i></label>' +
        '<select class="select" name="cycle">' + cycles.map(function (c) {
          return '<option value="' + c[0] + '"' + ((t ? t.cycle === c[0] : c[0] === 'daily') ? ' selected' : '') + '>' + c[1] + '</option>';
        }).join('') + '</select></div>' +
        '<div class="field" data-weekly><label class="field-label">星期几（可多选） <i class="req">*</i></label>' +
        '<div style="display:flex;flex-wrap:wrap;gap:10px 14px;">' + wd.map(function (w) {
          var checked = pickedWd.indexOf(w[0]) >= 0 ? ' checked' : '';
          return '<label style="font-weight:400;"><input type="checkbox" name="wd" value="' + w[0] + '"' + checked + '> ' + w[1] + '</label>';
        }).join('') + '</div>' +
        '<div class="hint">可多选，如同时勾选周一、周四，则每周生成两期任务。</div></div>' +
        '<div class="field" data-monthly><label class="field-label">每月几号 <i class="req">*</i></label>' +
        '<select class="select" name="monthDay">' + dayOptions(t ? t.monthDay : 1) + '</select>' +
        '<div class="hint">当月没有该日期时自动取当月最后一天（如 31 号在小月按 30 号）。</div></div>' +
        '<div class="field" data-own="dates"><label class="field-label">生效日期 <i class="req">*</i></label>' +
        '<div style="display:flex;gap:8px;align-items:center;">' +
        '<input class="input" type="date" name="startDate" value="' + esc(t ? t.startDate : U.today()) + '">' +
        '<span class="small muted">至</span>' +
        '<input class="input" type="date" name="endDate" value="' + esc(t ? t.endDate : '') + '">' +
        '</div><div class="hint">结束日期留空表示长期有效。</div></div>' +
        '<div class="field" data-own="store"><label class="field-label">适用门店</label>' +
        '<select class="select" name="storeCodes">' +
        '<option value=""' + ((!t || !t.storeCodes) ? ' selected' : '') + '>全部门店</option>' +
        '<option value="' + esc(state.store.code || '') + '"' + (t && t.storeCodes === state.store.code ? ' selected' : '') + '>' +
        esc((state.store.shortName || '本门店') + '（' + (state.store.code || '') + '）') + '</option>' +
        '</select></div>' +
        '<div class="field" data-own="status"><label class="field-label">状态</label>' +
        '<select class="select" name="status">' +
        '<option value="enabled"' + ((!t || t.status === 'enabled') ? ' selected' : '') + '>启用</option>' +
        '<option value="disabled"' + (t && t.status === 'disabled' ? ' selected' : '') + '>停用</option>' +
        '</select></div>';

      /* 拍摄示例图：供员工参考，最多 3 张；不参与完成 / 逾期判定 */
      var sampleKeys = (t && t.sampleImages) ? t.sampleImages.slice(0, 3) : [];
      var sampleField = U.el('div', { class: 'field' });
      sampleField.appendChild(U.el('span', { class: 'field-label', text: '拍摄示例图' }));
      sampleField.appendChild(U.el('div', {
        class: 'hint',
        text: '供员工拍摄时参考，不参与完成 / 逾期判定；支持 JPG / PNG / WEBP，单张不超过 10MB，最多 3 张（建议 1 张）。'
      }));
      var sampleRow = U.el('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' } });
      var sampleInput = U.el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true, style: { display: 'none' } });
      var sampleAdd = U.el('button', {
        class: 'btn btn-ghost btn-sm', type: 'button',
        html: UI.icon('upload', 15) + '<span>添加示例图</span>'
      });
      sampleAdd.addEventListener('click', function () { sampleInput.click(); });
      sampleField.appendChild(sampleAdd);
      sampleField.appendChild(sampleInput);
      sampleField.appendChild(sampleRow);

      function paintSamples() {
        sampleRow.innerHTML = '';
        sampleKeys.forEach(function (key, i) {
          var cell = U.el('div', { style: { position: 'relative', width: '62px' } });
          var img = U.el('img', {
            alt: '示例图',
            style: { width: '62px', height: '62px', objectFit: 'cover', borderRadius: '8px', border: '1px solid var(--line)', background: '#F4F5F6', cursor: 'pointer' }
          });
          api.getFileUrl(key).then(function (url) { if (url) img.src = url; });
          img.addEventListener('click', function () {
            api.getFileUrl(key).then(function (url) {
              if (url) UI.imageViewer({ url: url, title: '拍摄示例图 ' + (i + 1) });
            });
          });
          var del = U.el('button', {
            type: 'button', text: '×', title: '移除',
            style: {
              position: 'absolute', top: '-6px', right: '-6px', width: '20px', height: '20px', padding: '0',
              borderRadius: '50%', border: '1px solid var(--line)', background: '#fff', color: 'var(--danger)',
              fontSize: '13px', lineHeight: '18px', cursor: 'pointer'
            }
          });
          del.addEventListener('click', function () {
            sampleKeys.splice(i, 1);
            paintSamples();
          });
          cell.appendChild(img);
          cell.appendChild(del);
          sampleRow.appendChild(cell);
        });
        sampleAdd.disabled = sampleKeys.length >= 3;
      }
      paintSamples();

      sampleInput.addEventListener('change', function () {
        var files = Array.prototype.slice.call(sampleInput.files || []);
        sampleInput.value = '';
        if (!files.length) return;
        sampleAdd.disabled = true;
        var chain = Promise.resolve();
        files.forEach(function (file) {
          chain = chain.then(function () {
            if (sampleKeys.length >= 3) return null;
            var ext = String(file.name || '').split('.').pop().toLowerCase();
            if (['jpg', 'jpeg', 'png', 'webp'].indexOf(ext) < 0) {
              UI.toast('示例图仅支持 JPG / PNG / WEBP', 'error');
              return null;
            }
            if (file.size > 10 * 1024 * 1024) {
              UI.toast('示例图单张不能超过 10MB', 'error');
              return null;
            }
            return api.uploadFile(file, 'photo', 'task').then(function (res) {
              if (!res || !res.key) return null;
              if (sampleKeys.indexOf(res.key) < 0) sampleKeys.push(res.key);
              paintSamples();
              return null;
            }).catch(function (e) { UI.toast(e.message, 'error'); });
          });
        });
        chain.then(function () { paintSamples(); });
      });

      /* 关联链接：可选，展示在员工完成任务按钮旁边 */
      var linkField = U.el('div', { class: 'field', 'data-link-field': '' });
      linkField.innerHTML =
        '<label class="field-label">关联链接（可选）</label>' +
        '<input class="input" name="linkUrl" maxlength="500" placeholder="https://…" value="' + esc(t ? (t.linkUrl || '') : '') + '">' +
        '<div class="hint">员工任务卡片会在完成按钮旁显示「关联链接」按钮，点击后在新窗口打开；链接需以 http:// 或 https:// 开头。</div>';

      var modeEl = form.querySelector('[name=completionMode]');
      var modeWrap = modeEl ? modeEl.closest('.field') : null;
      if (modeWrap && modeWrap.parentNode) {
        modeWrap.parentNode.insertBefore(linkField, modeWrap.nextSibling);
        modeWrap.parentNode.insertBefore(sampleField, linkField.nextSibling);
      } else {
        form.appendChild(linkField);
        form.appendChild(sampleField);
      }

      var cycleSel = form.querySelector('[name=cycle]');
      var weeklyBox = form.querySelector('[data-weekly]');
      var monthlyBox = form.querySelector('[data-monthly]');
      function syncCycle() {
        weeklyBox.style.display = cycleSel.value === 'weekly' ? '' : 'none';
        monthlyBox.style.display = cycleSel.value === 'monthly' ? '' : 'none';
      }
      cycleSel.addEventListener('change', syncCycle);
      syncCycle();

      /* 选了母任务则隐藏自有循环/日期/门店/状态，展示继承说明 */
      var parentSel = form.querySelector('[name=parentId]');
      var parentHint = form.querySelector('[data-parent-hint]');
      var ownFields = ['kind', 'cycle', 'dates', 'store', 'status', 'schedule', 'scope'].map(function (k) {
        return form.querySelector('[data-own=' + k + ']');
      }).concat([weeklyBox, monthlyBox]);
      var assigneeSel = form.querySelector('[name=assigneeId]');
      var assigneeHint = form.querySelector('[data-assignee-hint]');
      var scopeSel = form.querySelector('[name=completionScope]');
      var assigneeFieldEl = form.querySelector('[data-assignee-field]');
      function syncParent() {
        var has = !!(parentSel && parentSel.value);
        ownFields.forEach(function (el) { if (el) el.style.display = has ? 'none' : ''; });
        if (!has) syncCycle();
        if (assigneeSel && assigneeSel.tagName === 'SELECT') {
          var inheritOpt = assigneeSel.querySelector('[data-role=inherit]');
          var publicOpt = assigneeSel.querySelector('[data-role=public]');
          var parentRow = has ? state.templates.filter(function (x) { return x.id === parentSel.value; })[0] : null;
          var defName = parentRow && parentRow.assigneeName ? parentRow.assigneeName : '公共任务';
          if (inheritOpt) {
            inheritOpt.style.display = has ? '' : 'none';
            inheritOpt.textContent = '继承母任务（默认：' + defName + '）';
          }
          if (publicOpt) publicOpt.style.display = has ? 'none' : '';
          var val = assigneeSel.value;
          if (has && (val === '' || val === 'inherit')) assigneeSel.value = inheritOpt ? 'inherit' : '';
          if (!has && val === 'inherit') assigneeSel.value = '';
          if (assigneeHint) {
            assigneeHint.textContent = (scopeSel && scopeSel.value === 'all')
              ? '全员任务不支持分配。'
              : (has
                ? '默认继承母任务指派人；单独选择员工后以本子任务为准，母任务调整时不再覆盖。留空继承母任务的公共/个人设置。'
                : (t && t.isGroup
                  ? '作为组内未单独指定子任务的默认指派人；已单独指定的子任务不受影响。留空为公共分组。'
                  : '个人任务仅被指派人可见并可完成；留空为全店公共任务。'));
          }
        }
        if (parentHint) {
          var opt = parentSel && parentSel.options[parentSel.selectedIndex];
          parentHint.textContent = has
            ? '子任务将继承「' + String(opt.text).replace('作为子任务 · ', '').replace(/（已有 \d+ 个子任务）$/, '') +
              '」的循环规则、生效日期、适用门店与启停状态，保存后自动补齐当期实例。'
            : '选择母任务后本任务不再生成独立实例，循环规则、生效日期、适用门店与启停状态全部继承母任务。';
        }
      }
      if (parentSel) parentSel.addEventListener('change', syncParent);
      if (assigneeSel) assigneeSel.addEventListener('change', function () {
        if (assigneeSel.value === 'inherit' && assigneeHint) assigneeHint.textContent = '该子任务继承母任务默认指派人。';
      });
      function syncScope() {
        var all = !!(scopeSel && scopeSel.value === 'all');
        if (assigneeFieldEl) assigneeFieldEl.style.display = all ? 'none' : '';
        if (all && assigneeSel && assigneeSel.tagName === 'SELECT') assigneeSel.value = '';
        if (all && assigneeHint) assigneeHint.textContent = '全员任务不支持分配。';
      }
      if (scopeSel) scopeSel.addEventListener('change', syncScope);
      syncParent();
      syncScope();

      UI.openModal({
        title: editing ? '编辑任务' : '新建任务',
        body: form,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '保存', class: 'btn-primary',
            onClick: function (btn, close) {
              var fd = new FormData(form);
              var cycle = fd.get('cycle');
              var parentId = String(fd.get('parentId') || '');
              var wdChecked = Array.prototype.slice.call(form.querySelectorAll('[name=wd]')).filter(function (x) { return x.checked; });
              var weekdays = wdChecked.map(function (x) { return parseInt(x.value, 10); });
              var scopeAll = fd.get('completionScope') === 'all';
              var assigneeRaw = scopeAll ? '' : String(fd.get('assigneeId') || '');
              var assigneeMode = scopeAll || (parentId && (assigneeRaw === 'inherit' || String(fd.get('assigneeMode') || '') === 'inherit')) ? 'inherit' : 'self';
              var kindId = String(fd.get('kindId') || 'sys');
              var payload = {
                id: t ? t.id : '',
                parentId: parentId,
                title: String(fd.get('title') || '').trim(),
                content: String(fd.get('content') || '').trim(),
                cycle: cycle,
                weekdays: weekdays,
                monthDay: parseInt(fd.get('monthDay'), 10) || 0,
                startDate: fd.get('startDate'),
                endDate: fd.get('endDate'),
                storeCodes: fd.get('storeCodes') || '',
                status: fd.get('status'),
                completionMode: fd.get('completionMode') || 'upload',
                linkUrl: String(fd.get('linkUrl') || '').trim(),
                completionScope: fd.get('completionScope') === 'all' ? 'all' : 'any',
                publishTime: fd.get('publishTime') || '00:00',
                deadlineTime: fd.get('deadlineTime') || '23:59',
                assigneeMode: assigneeMode,
                assigneeId: assigneeMode === 'inherit' ? '' : assigneeRaw,
                sampleImages: sampleKeys.slice(0, 3),
                kindId: kindId
              };
              if (payload.title.length < 2) { UI.toast('任务标题至少 2 个字', 'error'); return false; }
              if (payload.linkUrl && !/^https?:\/\//i.test(payload.linkUrl)) {
                UI.toast('关联链接必须以 http:// 或 https:// 开头', 'error');
                return false;
              }
              if (!parentId) {
                if (!payload.startDate) { UI.toast('请选择生效开始日期', 'error'); return false; }
                if (!payload.publishTime || !payload.deadlineTime) { UI.toast('请设置发布时间与截止时间', 'error'); return false; }
                if (payload.deadlineTime <= payload.publishTime) { UI.toast('截止时间必须晚于发布时间（同一天内）', 'error'); return false; }
                if (cycle === 'weekly' && !weekdays.length) { UI.toast('周循环请至少选择一个星期', 'error'); return false; }
                if (cycle === 'monthly' && !payload.monthDay) { UI.toast('月循环请选择每月几号', 'error'); return false; }
              }
              UI.btnLoading(btn, true, '保存中…');
              api.saveTaskTemplate(payload).then(function () {
                UI.btnLoading(btn, false);
                close();
                UI.toast(editing ? '已保存' : '任务已创建', 'success');
                loadTemplates();
              }).catch(function (e) {
                UI.btnLoading(btn, false);
                UI.toast(e.message, 'error');
              });
              return false;
            }
          }
        ]
      });
    }

    function dayOptions(current) {
      var out = '';
      for (var i = 1; i <= 31; i++) {
        out += '<option value="' + i + '"' + (Number(current) === i ? ' selected' : '') + '>每月 ' + i + ' 号</option>';
      }
      return out;
    }

    /* ---------- 审核 ---------- */
    function review(r, action, reason) {
      api.reviewTask({ id: r.id, action: action, reason: reason || '' }).then(function () {
        UI.toast(action === 'approve' ? '已通过' : '已驳回', 'success');
        loadInstances();
      }).catch(function (e) { UI.toast(e.message, 'error'); });
    }

    function openReject(r) {
      var form = U.el('form', { class: 'form-stack', onsubmit: function (e) { e.preventDefault(); } });
      form.innerHTML = '<div class="field"><label class="field-label">驳回原因 <i class="req">*</i></label>' +
        '<textarea class="textarea" name="reason" rows="3" maxlength="200" placeholder="如：返图不清晰，请重新拍摄操作台"></textarea></div>';
      UI.openModal({
        title: '驳回任务',
        body: form,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '确认驳回', class: 'btn-danger',
            onClick: function (btn, close) {
              var reason = String(new FormData(form).get('reason') || '').trim();
              if (reason.length < 2) { UI.toast('驳回请填写原因（至少 2 个字）', 'error'); return false; }
              UI.btnLoading(btn, true, '提交中…');
              api.reviewTask({ id: r.id, action: 'reject', reason: reason }).then(function (res) {
                UI.btnLoading(btn, false);
                close();
                UI.toast(res && res.status === 'overdue' ? '已驳回；该期已过截止时间，转为逾期' : '已驳回，店员可重新提交', 'success');
                loadInstances();
              }).catch(function (e) {
                UI.btnLoading(btn, false);
                UI.toast(e.message, 'error');
              });
              return false;
            }
          }
        ]
      });
    }

    /* 后台：题库任务按子分类分配 / 整体分配 */
    function openChecklistAssign(ins) {
      Promise.all([
        api.taskCheckAssignInfo({ id: ins.id }),
        api.staffContacts()
      ]).then(function (arr) {
        var info = arr[0] || {};
        var staffList = (arr[1] && arr[1].list) || [];
        if (info.locked) { UI.toast('该任务已提交或已完成，不能修改分配', 'error'); return; }
        if (!staffList.length) { UI.toast('没有可分配的员工', 'error'); return; }

        var body = U.el('div');
        body.appendChild(U.el('p', {
          class: 'small muted', style: { margin: '0 0 10px' },
          text: '任务：' + ((info.instance && info.instance.title) || ins.title) + ' · ' + U.fmtDate((info.instance && info.instance.periodDate) || ins.periodDate)
        }));

        if (info.scope === 'all') {
          body.appendChild(U.el('p', {
            class: 'hint',
            text: '全员任务：所有在职员工都需要完成全部子分类，不能拆分给个人。'
          }));
          UI.openModal({ title: '分配任务', body: body, footer: [{ text: '关闭', class: 'btn-ghost' }] });
          return;
        }

        var subs = info.subcategories || [];
        var current = (!info.hasAssignments && info.assigneeId) ? 'whole' : 'subcategories';
        var wholeSelect = null;
        var tabs = U.el('div', { class: 'tk2-assign-tabs' });
        var tabSub = U.el('button', { class: 'btn btn-sm', type: 'button', text: '按子分类分配' });
        var tabWhole = U.el('button', { class: 'btn btn-sm', type: 'button', text: '整体分配' });
        tabs.appendChild(tabSub);
        tabs.appendChild(tabWhole);
        body.appendChild(tabs);
        var panelWrap = U.el('div');
        body.appendChild(panelWrap);

        function staffSelect(value) {
          var sel = U.el('select', { class: 'input' });
          sel.appendChild(U.el('option', { value: '', text: '未分配' }));
          staffList.forEach(function (s) {
            sel.appendChild(U.el('option', {
              value: s.id,
              text: (s.displayName || s.name) + (s.position ? ' · ' + s.position : '')
            }));
          });
          sel.value = value || '';
          return sel;
        }

        function render() {
          panelWrap.innerHTML = '';
          tabSub.className = 'btn btn-sm ' + (current === 'subcategories' ? 'btn-primary' : 'btn-ghost');
          tabWhole.className = 'btn btn-sm ' + (current === 'whole' ? 'btn-primary' : 'btn-ghost');
          if (current === 'subcategories') {
            panelWrap.appendChild(U.el('p', {
              class: 'hint',
              text: '同一子分类只能指定一名员工；同一员工可以负责多个子分类。未指定的子分类不会出现在员工端。'
            }));
            var list = U.el('div', { class: 'tk2-assign-list' });
            subs.forEach(function (sub) {
              var row = U.el('div', { class: 'tk2-assign-row' });
              var left = U.el('div', { class: 'tk2-assign-name' });
              left.appendChild(U.el('div', { text: sub.name }));
              left.appendChild(U.el('div', {
                class: 'small muted',
                text: sub.itemCount + ' 项 · ' + (sub.status === 'submitted' ? '已提交' : (sub.status ? '待完成' : '未分配'))
              }));
              row.appendChild(left);
              var sel = staffSelect(sub.staffId);
              sel.setAttribute('data-sub', sub.id);
              row.appendChild(sel);
              list.appendChild(row);
            });
            panelWrap.appendChild(list);
            wholeSelect = null;
          } else {
            panelWrap.appendChild(U.el('p', {
              class: 'hint',
              text: '整条任务交给一名员工，全部子分类都由该员工完成。'
            }));
            wholeSelect = staffSelect(info.assigneeId || '');
            panelWrap.appendChild(U.el('div', { class: 'field' }, [
              U.el('span', { class: 'field-label', text: '执行人' }),
              wholeSelect
            ]));
          }
        }
        tabSub.addEventListener('click', function () { current = 'subcategories'; render(); });
        tabWhole.addEventListener('click', function () { current = 'whole'; render(); });
        render();

        UI.openModal({
          title: '分配任务',
          body: body,
          footer: [
            { text: '取消', class: 'btn-ghost' },
            {
              text: '保存分配', class: 'btn-primary',
              onClick: function (btn, close) {
                var payload = { id: info.instance.id };
                if (current === 'subcategories') {
                  var assignments = [];
                  var selects = panelWrap.querySelectorAll('select[data-sub]');
                  Array.prototype.forEach.call(selects, function (sel) {
                    if (sel.value) assignments.push({ subcategoryId: sel.getAttribute('data-sub'), staffId: sel.value });
                  });
                  if (!assignments.length) { UI.toast('请至少给一个子分类指定员工', 'error'); return false; }
                  payload.mode = 'subcategories';
                  payload.assignments = assignments;
                } else {
                  if (!wholeSelect || !wholeSelect.value) { UI.toast('请选择执行人', 'error'); return false; }
                  payload.mode = 'whole';
                  payload.assigneeId = wholeSelect.value;
                }
                UI.btnLoading(btn, true, '保存中…');
                api.assignTaskCheck(payload).then(function () {
                  UI.btnLoading(btn, false);
                  close();
                  UI.toast('分配已保存', 'success');
                  refreshList();
                }).catch(function (e) {
                  UI.btnLoading(btn, false);
                  UI.toast(e.message, 'error');
                });
                return false;
              }
            }
          ]
        });
      }).catch(function (e) { UI.toast(e.message, 'error'); });
    }

    function openDetail(r) {
      api.taskDetail(r.id).then(function (res) {
        var modal = null;

        function reload() {
          api.taskDetail(r.id).then(function (next) {
            paint(next);
            refreshList();
          }).catch(function (e) { UI.toast(e.message, 'error'); });
        }

        function paint(data) {
          var ins = data.instance;
          var hasAssignments = !!data.hasAssignments;
          var body = U.el('div');
          body.appendChild(U.el('div', { style: { display: 'flex', gap: '6px', marginBottom: '8px', flexWrap: 'wrap' } }, [
            UI.badge(ins.cycleLabel, 'info'),
            UI.badge(ins.statusLabel, statusCls(ins.status)),
            UI.badge('期间 ' + U.fmtDate(ins.periodDate), 'muted'),
            UI.badge(ins.completionLabel, 'info'),
            hasAssignments ? UI.badge('按子任务审批', 'warn') : null,
            ins.assigneeId ? UI.badge((ins.assigneeSourceLabel || '指派') + ' · ' + (ins.assigneeDisplayName || ins.assigneeName), 'warn') : null
          ]));
          body.appendChild(U.el('h3', { style: { margin: '0 0 6px' }, text: ins.title }));
          if (ins.content) {
            body.appendChild(U.el('div', { class: 'small', style: { whiteSpace: 'pre-wrap', lineHeight: '1.7', marginBottom: '10px' }, text: ins.content }));
          }

          if (hasAssignments) {
            body.appendChild(U.el('div', { class: 'card-title', style: { margin: '6px 0' }, text: '逐条子任务审批' }));
            var list = U.el('div');
            (data.assignmentReviews || []).forEach(function (a) {
              list.appendChild(subtaskReviewCard(a, reload));
            });
            body.appendChild(list);
          } else if (data.checklist && data.checklist.length) {
            body.appendChild(U.el('div', { class: 'card-title', style: { margin: '6px 0' }, text: '检查题库作答' }));
            var clBox = U.el('div', { class: 'info-list', style: { marginBottom: '10px' } });
            data.checklist.forEach(function (a) {
              var row = U.el('div', { style: { padding: '8px 0', borderBottom: '1px solid var(--line-hair)' } });
              row.appendChild(U.el('div', {
                style: { fontSize: '13px', fontWeight: '600', whiteSpace: 'pre-wrap', lineHeight: '1.55' },
                text: (a.subcategoryName ? a.subcategoryName + ' · ' : '') + a.itemTitle
              }));
              row.appendChild(U.el('div', {
                class: 'small muted',
                style: { marginTop: '2px' },
                text: (a.requiresPhoto
                  ? ('拍照题 · ' + a.photos.length + ' 张' + (a.staffName ? ' · ' + a.staffName : ''))
                  : (a.result === 'pass' ? '已选合格' : '未选合格') + (a.staffName ? ' · ' + a.staffName : '')) +
                  (a.submittedAt ? ' · ' + U.fmtTime(a.submittedAt) : '')
              }));
              if (a.linkUrl) row.appendChild(linkAnchor(a.linkUrl));
              if (a.photos && a.photos.length) row.appendChild(photoGrid(a.photos, a.itemTitle || '题库返图'));
              clBox.appendChild(row);
            });
            body.appendChild(clBox);
          }

          var s = data.stats || { total: 0, approved: 0, rate: 0 };
          body.appendChild(U.el('div', { class: 'info-list', style: { marginBottom: '10px' } }, [
            infoRow('历史完成率', (s.rate || 0) + '%（已通过 ' + s.approved + ' / 共 ' + s.total + ' 期）'),
            infoRow('发布 / 截止', (ins.publishText || '—') + ' 发布 · ' + (ins.deadlineText || '—') + ' 截止'),
            infoRow('提交人', ins.submitterName ? ins.submitterName + ' · ' + U.fmtTime(ins.submittedAt) : '尚未提交'),
            infoRow('审核', ins.reviewedBy ? ins.reviewedBy + ' · ' + U.fmtTime(ins.reviewedAt) + (ins.rejectReason ? ' · ' + ins.rejectReason : '') : '待审核')
          ]));

          if (ins.images && ins.images.length) body.appendChild(photoGrid(ins.images, ins.title + ' · 返图', 72));

          body.appendChild(U.el('div', { class: 'card-title', style: { margin: '6px 0' }, text: '近 12 期记录' }));
          var hist = U.el('div', { class: 'info-list' });
          (data.history || []).forEach(function (h) {
            hist.appendChild(U.el('div', { class: 'info-row' }, [
              U.el('span', { class: 'info-label', text: U.fmtDate(h.periodDate) }),
              U.el('span', { class: 'info-value' }, [
                UI.badge(h.statusLabel, statusCls(h.status)),
                h.submitterName ? U.el('span', { class: 'small muted', style: { marginLeft: '6px' }, text: h.submitterName }) : null
              ])
            ]));
          });
          body.appendChild(hist);

          if (modal) {
            modal.body.innerHTML = '';
            modal.body.appendChild(body);
            return;
          }
          var footer = [{ text: '关闭', class: 'btn-ghost' }];
          if (data.checklistEnabled && ins.status !== 'submitted' && ins.status !== 'approved') {
            footer.push({
              text: '分配子分类', class: 'btn-ghost',
              onClick: function (btn, close) {
                close();
                openChecklistAssign(ins);
                return false;
              }
            });
          }
          /* 无子任务分配的任务仍按整单审核；按子任务提交时只能在上方逐条通过/驳回 */
          if (!hasAssignments && ins.status === 'submitted') {
            footer.push({
              text: '通过', class: 'btn-primary',
              onClick: function (btn, close) {
                UI.btnLoading(btn, true, '提交中…');
                api.reviewTask({ id: ins.id, action: 'approve' }).then(function () {
                  UI.btnLoading(btn, false);
                  close();
                  UI.toast('已通过', 'success');
                  refreshList();
                }).catch(function (e) {
                  UI.btnLoading(btn, false);
                  UI.toast(e.message, 'error');
                });
                return false;
              }
            });
          }
          modal = UI.openModal({ title: '任务详情', body: body, size: 'lg', footer: footer });
        }

        paint(res);
      }).catch(function (e) { UI.toast(e.message, 'error'); });
    }

    /* 单条子任务审批卡：内容、照片、提交人、提交时间、逐条通过/驳回 */
    function subtaskReviewCard(a, reload) {
      var card = U.el('div', {
        class: 'tk2-review-card',
        style: { border: '1px solid var(--line)', borderRadius: '12px', padding: '12px', marginBottom: '10px', background: '#fff' }
      });
      var map = { pending: ['待审核', 'warn'], approved: ['已通过', 'success'], rejected: ['已驳回', 'danger'] };
      var head = U.el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } });
      head.appendChild(U.el('strong', { style: { fontSize: '14px' }, text: a.subcategoryName || '子任务' }));
      if (a.reviewStatus === 'approved' || a.reviewStatus === 'rejected') {
        var m = map[a.reviewStatus];
        head.appendChild(UI.badge(m[0], m[1]));
      } else if (a.status !== 'submitted') {
        head.appendChild(UI.badge('待提交', 'muted'));
      } else {
        head.appendChild(UI.badge('待审核', 'warn'));
      }
      card.appendChild(head);
      card.appendChild(U.el('div', {
        class: 'small muted',
        style: { marginTop: '3px' },
        text: '提交人：' + (a.staffName || '—') +
          ' · 提交时间：' + (a.submittedAt ? U.fmtTime(a.submittedAt) : '—') +
          ' · ' + (a.itemCount || 0) + ' 项'
      }));

      if (a.items && a.items.length && (a.status === 'submitted' || a.reviewStatus === 'approved' || a.reviewStatus === 'rejected')) {
        var itemsBox = U.el('div', { style: { marginTop: '8px' } });
        a.items.forEach(function (it) {
          var row = U.el('div', { style: { padding: '7px 0', borderTop: '1px solid var(--line-hair)' } });
          row.appendChild(U.el('div', { style: { fontSize: '13px', whiteSpace: 'pre-wrap', lineHeight: '1.55' }, text: it.title }));
          if (it.description) row.appendChild(U.el('div', { class: 'small muted', style: { whiteSpace: 'pre-wrap' }, text: it.description }));
          row.appendChild(U.el('div', {
            class: 'small muted',
            style: { marginTop: '2px' },
            text: it.requiresPhoto ? ('拍照题 · ' + (it.photos ? it.photos.length : 0) + ' 张') : (it.result === 'pass' ? '已选合格' : '未选合格')
          }));
          if (it.linkUrl) row.appendChild(linkAnchor(it.linkUrl));
          if (it.photos && it.photos.length) row.appendChild(photoGrid(it.photos, it.title || '子任务返图', 56));
          itemsBox.appendChild(row);
        });
        card.appendChild(itemsBox);
      } else if (a.reviewStatus !== 'approved' && a.reviewStatus !== 'rejected') {
        card.appendChild(U.el('div', { class: 'small muted', style: { marginTop: '6px' }, text: '该子任务尚未提交，暂不能审核。' }));
      } else {
        card.appendChild(U.el('div', { class: 'small muted', style: { marginTop: '6px' }, text: '未找到该子任务的已提交作答。' }));
      }

      if (a.reviewNote) {
        card.appendChild(U.el('div', { class: 'small', style: { color: 'var(--danger)', marginTop: '4px' }, text: '驳回原因：' + a.reviewNote }));
      }

      if (a.status === 'submitted' && a.reviewStatus === 'pending') {
        var acts = U.el('div', { style: { display: 'flex', gap: '8px', marginTop: '10px' } });
        var okBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '通过' });
        var noBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '驳回' });
        okBtn.addEventListener('click', function () {
          UI.btnLoading(okBtn, true, '提交中…');
          api.reviewTaskAssignment({ id: a.id, action: 'approve' }).then(function () {
            UI.btnLoading(okBtn, false);
            UI.toast('子任务已通过', 'success');
            reload();
          }).catch(function (e) {
            UI.btnLoading(okBtn, false);
            UI.toast(e.message, 'error');
          });
        });
        noBtn.addEventListener('click', function () { openSubtaskReject(a, reload); });
        acts.appendChild(okBtn);
        acts.appendChild(noBtn);
        card.appendChild(acts);
      }
      return card;
    }

    function openSubtaskReject(a, reload) {
      var ta = U.el('textarea', {
        class: 'textarea', rows: 3, maxlength: 200,
        placeholder: '请填写驳回原因（至少 2 个字）'
      });
      UI.openModal({
        title: '驳回子任务',
        subtitle: (a.subcategoryName || '') + (a.staffName ? ' · ' + a.staffName : ''),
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
              if (why.length < 2) { UI.toast('驳回请填写原因（至少 2 个字）', 'error'); return false; }
              UI.btnLoading(btn, true, '提交中…');
              api.reviewTaskAssignment({ id: a.id, action: 'reject', reason: why }).then(function (res) {
                UI.btnLoading(btn, false);
                close();
                UI.toast(res && res.status === 'overdue' ? '已驳回；该期已过截止时间，转为逾期' : '已驳回，员工可修改后重新提交', 'success');
                reload();
              }).catch(function (e) {
                UI.btnLoading(btn, false);
                UI.toast(e.message, 'error');
              });
              return false;
            }
          }
        ]
      });
    }

    function linkAnchor(url) {
      return U.el('a', {
        href: url, target: '_blank', rel: 'noopener noreferrer',
        class: 'small', style: { display: 'inline-block', marginTop: '3px', color: 'var(--red)', wordBreak: 'break-all' },
        text: url
      });
    }

    function photoGrid(keys, title, size) {
      var px = size || 56;
      var grid = U.el('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' } });
      (keys || []).forEach(function (key, i) {
        var img = U.el('img', {
          alt: '返图',
          style: { width: px + 'px', height: px + 'px', objectFit: 'cover', borderRadius: '6px', cursor: 'pointer', border: '1px solid var(--line)' }
        });
        api.getFileUrl(key).then(function (url) { if (url) img.src = url; });
        img.addEventListener('click', function () {
          api.getFileUrl(key).then(function (url) {
            if (url) UI.imageViewer({ url: url, title: (title || '返图') + ' · ' + (i + 1) });
          });
        });
        grid.appendChild(img);
      });
      return grid;
    }

    function infoRow(label, value) {
      return U.el('div', { class: 'info-row' }, [
        U.el('span', { class: 'info-label', text: label }),
        U.el('span', { class: 'info-value', text: value })
      ]);
    }

    /* ---------- 检查题库维护 ---------- */

    function openChecklist(t) {
      api.adminTaskChecklist(t.id).then(function (res) {
        var subs = (res.subcategories || []).map(function (s) {
          return {
            id: s.id || '',
            name: s.name || '',
            items: (s.items || []).map(function (it) {
              return {
                id: it.id || '',
                title: it.title || '',
                description: it.description || '',
                linkUrl: it.linkUrl || '',
                requiresPhoto: !!it.requiresPhoto,
                sampleImages: (it.sampleImages || []).slice(0, 3)
              };
            })
          };
        });
        var body = U.el('div', { class: 'tkq-editor' });
        var head = U.el('div', { class: 'tkq-head' }, [
          U.el('p', {
            class: 'hint',
            style: { margin: '0 0 8px' },
            text: '子分类只属于当前任务。每道题二选一：需要上传图片 → 员工端只显示图片上传位；不需要上传图片 → 员工端只显示「合格」按钮。题目与说明支持换行。'
          })
        ]);
        body.appendChild(head);
        if (t.isGroup) {
          body.appendChild(U.el('p', {
            class: 'hint',
            style: { margin: '0 0 8px', color: 'var(--danger)' },
            text: '该任务已有子任务，题库不会在员工端生效。请先在模板中删除子任务，或新建一个独立任务后再维护题库。'
          }));
        }
        var list = U.el('div');
        body.appendChild(list);
        var addSubBtn = U.el('button', {
          class: 'btn btn-ghost btn-sm', type: 'button',
          html: UI.icon('plus', 15) + '<span>添加子分类</span>',
          style: { marginTop: '4px' }
        });
        addSubBtn.addEventListener('click', function () {
          subs.push({ id: '', name: '', items: [] });
          paint();
        });
        body.appendChild(addSubBtn);

        var modal = UI.openModal({
          title: '检查题库 · ' + t.title,
          subtitle: '维护子分类、题目、是否需传图与任务示例图；保存后员工端即时生效',
          body: body,
          size: 'lg',
          footer: [
            { text: '取消', class: 'btn-ghost' },
            {
              text: '保存题库', class: 'btn-primary',
              onClick: function (btn, close) {
                if (!subs.length) { UI.toast('请至少添加 1 个子分类', 'error'); return false; }
                for (var i = 0; i < subs.length; i++) {
                  var s = subs[i];
                  if (!String(s.name || '').trim()) { UI.toast('第 ' + (i + 1) + ' 个子分类未填写名称', 'error'); return false; }
                  if (!s.items.length) { UI.toast('子分类「' + s.name + '」至少添加 1 道题', 'error'); return false; }
                  for (var j = 0; j < s.items.length; j++) {
                    if (!String(s.items[j].title || '').trim()) {
                      UI.toast('子分类「' + s.name + '」第 ' + (j + 1) + ' 道题未填写名称', 'error');
                      return false;
                    }
                    var link = String(s.items[j].linkUrl || '').trim();
                    if (link && !/^https?:\/\//i.test(link)) {
                      UI.toast('子分类「' + s.name + '」第 ' + (j + 1) + ' 道题的关联链接必须以 http:// 或 https:// 开头', 'error');
                      return false;
                    }
                  }
                }
                UI.btnLoading(btn, true, '保存中…');
                api.saveTaskChecklist({ templateId: t.id, subcategories: subs }).then(function () {
                  UI.btnLoading(btn, false);
                  close();
                  UI.toast('题库已保存', 'success');
                  loadTemplates();
                }).catch(function (e) {
                  UI.btnLoading(btn, false);
                  UI.toast(e.message, 'error');
                });
                return false;
              }
            }
          ]
        });
        paint();

        function paint() {
          list.innerHTML = '';
          if (!subs.length) {
            list.appendChild(UI.emptyState({
              icon: 'clipboard', title: '还没有子分类',
              desc: '先添加子分类，再在该子分类下添加题目。'
            }));
            return;
          }
          subs.forEach(function (sub, si) {
            list.appendChild(subCard(sub, si));
          });
        }

        function subCard(sub, si) {
          var card = U.el('div', { class: 'tkq-sub' });
          var top = U.el('div', { class: 'tkq-sub-head' });
          top.appendChild(U.el('span', { class: 'tkq-sub-no', text: '子分类 ' + (si + 1) }));
          var nameInput = U.el('input', {
            class: 'input', maxlength: '60', placeholder: '如：打烊检查 / 效期检查表',
            value: sub.name || ''
          });
          nameInput.style.flex = '1';
          nameInput.addEventListener('input', function () { sub.name = nameInput.value; });
          top.appendChild(nameInput);
          top.appendChild(miniBtn('↑', si > 0, function () {
            var tmp = subs[si - 1]; subs[si - 1] = subs[si]; subs[si] = tmp; paint();
          }));
          top.appendChild(miniBtn('↓', si < subs.length - 1, function () {
            var tmp = subs[si + 1]; subs[si + 1] = subs[si]; subs[si] = tmp; paint();
          }));
          top.appendChild(miniBtn('删除', true, function () {
            subs.splice(si, 1); paint();
          }, 'danger'));
          card.appendChild(top);

          var items = U.el('div', { class: 'tkq-items' });
          sub.items.forEach(function (it, ii) {
            items.appendChild(itemCard(sub, it, ii));
          });
          card.appendChild(items);

          var addItem = U.el('button', {
            class: 'btn btn-ghost btn-sm', type: 'button',
            html: UI.icon('plus', 14) + '<span>添加题目</span>'
          });
          addItem.addEventListener('click', function () {
            sub.items.push({ id: '', title: '', description: '', linkUrl: '', requiresPhoto: true, sampleImages: [] });
            paint();
          });
          card.appendChild(addItem);
          return card;
        }

        function itemCard(sub, it, ii) {
          var box = U.el('div', { class: 'tkq-item' });
          var top = U.el('div', { class: 'tkq-item-head' });
          top.appendChild(U.el('span', { class: 'tkq-item-no', text: '任务 ' + (ii + 1) }));
          top.appendChild(miniBtn('↑', ii > 0, function () {
            var tmp = sub.items[ii - 1]; sub.items[ii - 1] = sub.items[ii]; sub.items[ii] = tmp; paint();
          }));
          top.appendChild(miniBtn('↓', ii < sub.items.length - 1, function () {
            var tmp = sub.items[ii + 1]; sub.items[ii + 1] = sub.items[ii]; sub.items[ii] = tmp; paint();
          }));
          top.appendChild(miniBtn('删除', true, function () {
            sub.items.splice(ii, 1); paint();
          }, 'danger'));
          box.appendChild(top);

          var title = U.el('textarea', {
            class: 'textarea', rows: '2', maxlength: '200',
            placeholder: '题目 / 检查项名称，可换行'
          });
          title.value = it.title || '';
          title.addEventListener('input', function () { it.title = title.value; });
          box.appendChild(title);

          var desc = U.el('textarea', {
            class: 'textarea', rows: '2', maxlength: '500',
            placeholder: '补充说明（可选，可换行）'
          });
          desc.value = it.description || '';
          desc.addEventListener('input', function () { it.description = desc.value; });
          box.appendChild(desc);

          var link = U.el('input', {
            class: 'input', maxlength: '500',
            placeholder: '关联链接（可选）：https://…，员工端在新窗口打开'
          });
          link.value = it.linkUrl || '';
          link.addEventListener('input', function () { it.linkUrl = link.value; });
          box.appendChild(link);

          var modeLine = U.el('label', { class: 'tkq-switch' });
          var chk = U.el('input', { type: 'checkbox' });
          chk.checked = !!it.requiresPhoto;
          chk.addEventListener('change', function () {
            it.requiresPhoto = chk.checked;
            syncModeText();
          });
          modeLine.appendChild(chk);
          var modeText = U.el('span');
          modeLine.appendChild(modeText);
          box.appendChild(modeLine);
          function syncModeText() {
            modeText.textContent = it.requiresPhoto
              ? '需要上传图片：员工端只显示图片上传位'
              : '不需要上传图片：员工端只显示「合格」按钮';
          }
          syncModeText();

          var sampleLine = U.el('div', { class: 'tkq-samples' });
          sampleLine.appendChild(U.el('span', { class: 'small muted', text: '任务示例图（最多 3 张，员工端显示「任务示例」）' }));
          var sampleRow = U.el('div', { class: 'tkq-sample-row' });
          (it.sampleImages || []).forEach(function (key, ki) {
            var cell = U.el('div', { class: 'tkq-sample-cell' });
            var img = U.el('img', { alt: '示例图' });
            api.getFileUrl(key).then(function (url) { if (url) img.src = url; });
            cell.appendChild(img);
            var del = U.el('button', { class: 'tkq-del', type: 'button', text: '×' });
            del.addEventListener('click', function () {
              it.sampleImages.splice(ki, 1); paint();
            });
            cell.appendChild(del);
            sampleRow.appendChild(cell);
          });
          if ((it.sampleImages || []).length < 3) {
            var sampleInput = U.el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', style: { display: 'none' } });
            var addSample = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '上传示例图' });
            addSample.addEventListener('click', function () { sampleInput.click(); });
            sampleInput.addEventListener('change', function () {
              var files = Array.prototype.slice.call(sampleInput.files || []).slice(0, 3 - it.sampleImages.length);
              sampleInput.value = '';
              if (!files.length) return;
              addSample.disabled = true;
              var chain = Promise.resolve();
              files.forEach(function (file) {
                chain = chain.then(function () {
                  return api.uploadFile(file, 'photo', 'task').then(function (r) {
                    if (r && r.key && it.sampleImages.length < 3) it.sampleImages.push(r.key);
                  }).catch(function (e) { UI.toast(e.message, 'error'); });
                });
              });
              chain.then(function () { paint(); });
            });
            sampleRow.appendChild(addSample);
            sampleRow.appendChild(sampleInput);
          }
          sampleLine.appendChild(sampleRow);
          box.appendChild(sampleLine);
          return box;
        }

        function miniBtn(text, enabled, fn, cls) {
          var b = U.el('button', {
            class: 'btn-text' + (cls === 'danger' ? ' danger' : ''),
            type: 'button', text: text
          });
          b.disabled = !enabled;
          b.addEventListener('click', fn);
          return b;
        }
      }).catch(function (e) {
        UI.toast(e.message, 'error');
      });
    }

    function openStats(t) {
      var body = U.el('div');
      var s = t.stats || { total: 0, approved: 0, submitted: 0, rejected: 0, pending: 0, overdue: 0 };
      body.appendChild(U.el('div', { class: 'info-list', style: { marginBottom: '10px' } }, [
        infoRow('任务', t.title),
        infoRow('循环规则', t.cycleLabel),
        infoRow('发布 / 截止', (t.publishTime || '00:00') + ' 发布 · ' + (t.deadlineTime || '23:59') + ' 截止（随期次日期生效）'),
        infoRow('完成方式', t.completionLabel),
        infoRow('提交方式', t.completionScopeLabel || (t.completionScope === 'all' ? '全员提交' : '任意一人提交')),
        infoRow('指派对象', t.completionScope === 'all'
          ? '全员任务（不支持分配）'
          : (t.assigneeName
            ? ((!t.parentId && t.isGroup) ? '组默认：' : (t.parentId ? (t.assigneeOverride ? '单独指定：' : '继承母任务：') : '个人：')) + t.assigneeName
            : (t.isGroup ? '公共分组' : '全店员工（公共任务）'))),
        infoRow('近 30 天', '共 ' + s.total + ' 期 · 已通过 ' + s.approved + ' · 待审核 ' + s.submitted + ' · 已逾期 ' + (s.overdue || 0) + ' · 已驳回 ' + s.rejected + ' · 待完成 ' + s.pending),
        infoRow('完成率', t.rate + '%')
      ]));
      body.appendChild(U.el('p', { class: 'small muted', text: '完成率 = 近 30 天已通过期数 ÷ 应完成期数。查看某一期的返图请在「执行与审核」中打开详情。' }));
      UI.openModal({ title: '完成情况', body: body, size: 'sm', footer: [{ text: '关闭', class: 'btn-ghost' }] });
    }

    function toggle(t) {
      UI.confirm({
        title: t.status === 'enabled' ? '停用任务' : '启用任务',
        message: t.status === 'enabled'
          ? '停用后将不再生成新的任务实例' + (t.isGroup ? '（母任务下的子任务会一并停用）' : '') + '，已有实例仍可在「执行与审核」中审核。'
          : '启用后将立即补齐当期任务实例' + (t.isGroup ? '，母任务下的子任务会一并启用。' : '。'),
        confirmText: t.status === 'enabled' ? '停用' : '启用'
      }).then(function (yes) {
        if (!yes) return;
        api.toggleTaskTemplate(t.id).then(function (r) {
          UI.toast(r.status === 'enabled' ? '已启用' : '已停用', 'success');
          loadTemplates();
        }).catch(function (e) { UI.toast(e.message, 'error'); });
      });
    }

    function remove(t) {
      UI.confirm({
        title: '删除任务',
        message: '删除「' + t.title + '」将同时删除' + (t.isGroup ? '其下 ' + t.childCount + ' 个子任务、' : '') + '该模板的全部任务实例与返图记录，且不可恢复。',
        confirmText: '删除'
      }).then(function (yes) {
        if (!yes) return;
        api.deleteTaskTemplate(t.id).then(function () {
          UI.toast('已删除', 'success');
          loadTemplates();
        }).catch(function (e) { UI.toast(e.message, 'error'); });
      });
    }

    function esc(s) {
      return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
  };
})();
