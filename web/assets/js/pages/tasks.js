/* P18 员工端 — 我的任务（两级：任务列表 / 任务详情） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['tasks'] = function () {
    var TABS = [
      { key: 'todo', label: '待执行' },
      { key: 'rectify', label: '待整改' },
      { key: 'confirm', label: '待确认' }
    ];
    var STATUS = {
      wait: { text: '待开始', cls: 'wait' },
      doing: { text: '进行中', cls: 'doing' },
      overdue: { text: '已逾期', cls: 'overdue' },
      confirm: { text: '待确认', cls: 'confirm' },
      done: { text: '已完成', cls: 'done' }
    };
    var state = {
      tab: 'todo',
      data: null,
      rect: null,
      rectAt: 0,
      rectLoading: false,
      rectError: '',
      confirm: null,
      confirmAt: 0,
      confirmLoading: false,
      confirmError: '',
      detail: null
    };

    var main = Layout.staffShell({ title: '任务', active: 'tasks' });
    var pane = U.el('div', { class: 'page-pane tk2' });
    main.appendChild(pane);

    var queryTab = '';
    try {
      queryTab = new URLSearchParams(location.search).get('tab') || '';
    } catch (e) { queryTab = ''; }
    if (queryTab === 'rectify' || queryTab === 'confirm') state.tab = queryTab;

    load();

    function load() {
      pane.innerHTML = '';
      pane.appendChild(UI.skeleton(3));
      loadRectify(true);
      api.taskMyList().then(function (res) {
        state.data = res || {};
        if (api.invalidate) api.invalidate('task.summary:');
        Layout.setTaskPending(state.data.todayPending || 0);
        Layout.setTaskOverdue((state.data.overdueCount || 0) > 0);
        Layout.updateHero({
          stats: [
            { value: state.data.overdueCount || 0, label: '逾期' },
            { value: state.data.todayPending || 0, label: '待完成' },
            { value: state.data.reviewPending || 0, label: '待审核' }
          ]
        });
        render();
      }).catch(function (e) {
        pane.innerHTML = '';
        pane.appendChild(UI.errorState({ message: (e && e.message) || '任务加载失败', onRetry: load }));
      });
    }

    function loadRectify(force) {
      if (state.rectLoading) return;
      if (!force && state.rect) return;
      state.rectLoading = true;
      state.rectError = '';
      api.inspectionRectifyReports().then(function (res) {
        state.rectLoading = false;
        state.rect = (res && res.list) || [];
        state.rectAt = Date.now();
        if (state.tab === 'rectify' && !state.detail) paintCurrent();
        if (state._paintTabs) state._paintTabs();
      }).catch(function (e) {
        state.rectLoading = false;
        state.rectError = (e && e.message) || '整改任务加载失败';
        if (state.tab === 'rectify' && !state.detail) paintCurrent();
      });
    }

    function paintCurrent() {
      if (state._paintContent) state._paintContent();
    }

    function render() {
      pane.innerHTML = '';
      var wrap = U.el('div', { class: 'tk2-wrap' });

      if (state.data && state.data.isSuper) {
        var actions = U.el('div', { class: 'tk2-admin' });
        actions.appendChild(U.el('button', {
          class: 'btn btn-ghost btn-sm', type: 'button',
          html: UI.icon('check', 15) + '<span>任务审批</span>',
          onclick: openApprovals
        }));
        actions.appendChild(U.el('button', {
          class: 'btn btn-primary btn-sm', type: 'button',
          html: UI.icon('plus', 15) + '<span>添加任务</span>',
          onclick: openQuickCreate
        }));
        wrap.appendChild(actions);
      }

      var tabBar = U.el('div', { class: 'tk2-tabs', role: 'tablist' });
      var tabBtns = {};
      TABS.forEach(function (t) {
        var btn = U.el('button', { class: 'tk2-tab', type: 'button', role: 'tab' });
        btn.appendChild(U.el('span', { text: t.label }));
        btn.appendChild(U.el('span', { class: 'tk2-tab-n', 'data-count': '0', text: ' (0)' }));
        btn.addEventListener('click', function () {
          if (state.tab === t.key) return;
          state.tab = t.key;
          paintTabs();
          paint();
        });
        tabBtns[t.key] = btn;
        tabBar.appendChild(btn);
      });
      wrap.appendChild(tabBar);

      var content = U.el('div', { class: 'tk2-content' });
      wrap.appendChild(content);
      pane.appendChild(wrap);

      function paintTabs() {
        TABS.forEach(function (t) {
          var on = state.tab === t.key;
          tabBtns[t.key].classList.toggle('active', on);
          tabBtns[t.key].setAttribute('aria-selected', on ? 'true' : 'false');
          var n = countOf(t.key);
          var node = tabBtns[t.key].querySelector('[data-count]');
          if (node) node.textContent = ' (' + (n === null ? '…' : n) + ')';
        });
      }

      function paint() {
        content.innerHTML = '';
        if (state.tab === 'todo') paintTodo(content);
        else if (state.tab === 'rectify') paintRectify(content);
        else paintConfirm(content);
        paintTabs();
      }

      function countOf(key) {
        if (!state.data) return null;
        if (key === 'todo') return todoEntries().length;
        if (key === 'rectify') {
          if (!state.rect) return null;
          return state.rect.filter(function (r) { return Number(r.pending || 0) > 0; }).length;
        }
        if (state.confirm) return state.confirm.filter(function (x) { return x.status === 'submitted'; }).length;
        return Number(state.data.reviewPending || 0);
      }

      state._paintTabs = paintTabs;
      state._paintContent = paint;
      paintTabs();
      paint();
    }

    /* ---------------- 一级：待执行 ---------------- */

    function todoEntries() {
      var d = state.data || {};
      var today = d.today || '';
      var groups = Array.isArray(d.groups) ? d.groups : [];
      var list = Array.isArray(d.list) ? d.list : [];
      var out = [];

      groups.forEach(function (g) {
        if (g.periodDate && g.periodDate !== today && !(Number(g.overdue || 0) > 0)) return;
        var pending = Number(g.total || 0) - Number(g.approved || 0) - Number(g.submitted || 0);
        if (pending <= 0) return;
        var children = g.children || [];
        var deadline = maxDeadline(children);
        out.push({
          kind: 'group',
          group: g,
          title: g.title || '任务分组',
          typeName: groupKindName(g),
          deadlineAt: deadline,
          count: pending,
          tags: children.map(function (c) { return c.title; }).filter(Boolean),
          status: groupStatus(g)
        });
      });

      list.forEach(function (t) {
        if (t.parentId) return;
        if (t.status !== 'pending' && t.status !== 'rejected' && t.status !== 'overdue') return;
        if (t.periodDate && t.periodDate !== today && t.status !== 'overdue') return;
        var cl = t.checklist;
        out.push({
          kind: 'single',
          task: t,
          title: t.title || '任务',
          typeName: t.kindName || '任务',
          deadlineAt: t.deadlineAt || '',
          count: cl ? cl.unfinishedCount : 1,
          checklist: cl || null,
          tags: cl && cl.subcategories && cl.subcategories.length
            ? cl.subcategories.map(function (s) { return s.name; })
            : [t.title || '任务'],
          status: taskStatus(t)
        });
      });

      out.sort(function (a, b) {
        var ao = a.status.cls === 'overdue' ? 0 : 1;
        var bo = b.status.cls === 'overdue' ? 0 : 1;
        if (ao !== bo) return ao - bo;
        return String(a.deadlineAt || '9999').localeCompare(String(b.deadlineAt || '9999'));
      });
      return out;
    }

    function paintTodo(content) {
      var entries = todoEntries();
      if (!entries.length) {
        content.appendChild(UI.emptyState({
          icon: 'check',
          title: '今天没有待执行任务',
          desc: '已提交的任务会进入「待确认」，巡检不合格项会进入「待整改」。'
        }));
        return;
      }
      entries.forEach(function (entry) { content.appendChild(entryCard(entry)); });
    }

    function entryCard(entry) {
      var box = U.el('div', { class: 'tk2-card-wrap' });
      var btn = U.el('button', { class: 'tk2-card', type: 'button' });
      btn.appendChild(cardTop(entry.title, entry.status));
      btn.appendChild(U.el('div', { class: 'tk2-meta', text: '任务类型：' + entry.typeName }));
      btn.appendChild(U.el('div', {
        class: 'tk2-meta',
        text: '截止时间：' + (entry.deadlineAt ? fmtFull(entry.deadlineAt) : '—')
      }));
      if (entry.tags && entry.tags.length) {
        var chips = U.el('div', { class: 'tk2-chips' });
        entry.tags.forEach(function (tag) {
          chips.appendChild(U.el('span', { class: 'tk2-chip', title: tag, text: tag }));
        });
        btn.appendChild(chips);
      }
      var foot = U.el('div', { class: 'tk2-card-foot' });
      var countText;
      if (entry.checklist && Number(entry.count) === 0) countText = '待提交';
      else countText = entry.count + '项未完成';
      foot.appendChild(U.el('span', { class: 'tk2-unfinished', text: countText }));
      foot.appendChild(U.el('span', { class: 'tk2-arrow', html: UI.icon('chevronRight', 16) }));
      btn.appendChild(foot);
      btn.addEventListener('click', function () {
        if (entry.kind === 'group') openGroup(entry.group);
        else openTask(entry.task, false);
      });
      box.appendChild(btn);
      var action = cardAssignAction(entry);
      if (action) box.appendChild(action);
      return box;
    }

    /* 详情页已收起「更多信息」，把分配入口放到任务卡片下方 */
    function cardAssignAction(entry) {
      if (!state.data || !state.data.canManage) return null;
      if (entry.kind !== 'single' || !entry.task) return null;
      var t = entry.task;
      if (t.status === 'submitted' || t.status === 'approved') return null;
      var label = '';
      if (entry.checklist) label = '分配子分类';
      else if (!t.assigneeId && t.completionScope !== 'all') label = '分配任务';
      if (!label) return null;
      var row = U.el('div', { class: 'tk2-card-actions' });
      var action = U.el('button', { class: 'tk2-card-assign', type: 'button', text: label });
      action.addEventListener('click', function (e) {
        e.stopPropagation();
        if (entry.checklist) openChecklistAssign(t);
        else openAssign(t);
      });
      row.appendChild(action);
      return row;
    }

    function cardTop(title, status) {
      var top = U.el('div', { class: 'tk2-card-top' });
      top.appendChild(U.el('div', { class: 'tk2-card-title', text: title }));
      top.appendChild(U.el('span', { class: 'tk2-status tk2-status-' + status.cls, text: status.text }));
      return top;
    }

    /* ---------------- 一级：待整改 ---------------- */

    function paintRectify(content) {
      if (state.rectError) {
        content.appendChild(UI.errorState({
          message: state.rectError,
          onRetry: function () {
            state.rect = null;
            state.rectError = '';
            content.innerHTML = '';
            content.appendChild(UI.skeleton(2));
            loadRectify(true);
          }
        }));
        return;
      }
      if (!state.rect) {
        content.appendChild(UI.skeleton(2));
        loadRectify(true);
        return;
      }
      var list = state.rect || [];
      var open = list.filter(function (r) { return Number(r.pending || 0) > 0; });
      if (!open.length) {
        content.appendChild(UI.emptyState({
          icon: 'check',
          title: '暂无待整改任务',
          desc: '巡检提交后，不合格项会自动出现在这里。'
        }));
        return;
      }
      open.forEach(function (r) { content.appendChild(rectifyEntryCard(r)); });
    }

    function rectifyEntryCard(r) {
      var st = rectifyStatus(r);
      var btn = U.el('button', { class: 'tk2-card', type: 'button' });
      btn.appendChild(cardTop((r.date || '') + ' ' + (r.cycle || '巡检') + '整改', st));
      btn.appendChild(U.el('div', { class: 'tk2-meta', text: '任务类型：巡检整改' }));
      btn.appendChild(U.el('div', { class: 'tk2-meta', text: '巡检日期：' + (r.date || '—') }));
      var chips = U.el('div', { class: 'tk2-chips' });
      chips.appendChild(U.el('span', { class: 'tk2-chip', text: '不合格 ' + (r.total || 0) + ' 项' }));
      chips.appendChild(U.el('span', { class: 'tk2-chip', text: '已整改 ' + (r.done || 0) + ' 项' }));
      btn.appendChild(chips);
      var foot = U.el('div', { class: 'tk2-card-foot' });
      foot.appendChild(U.el('span', { class: 'tk2-unfinished', text: (r.pending || 0) + '项未整改' }));
      foot.appendChild(U.el('span', { class: 'tk2-arrow', html: UI.icon('chevronRight', 16) }));
      btn.appendChild(foot);
      btn.addEventListener('click', function () { openRectify(r); });
      return btn;
    }

    function rectifyStatus(r) {
      if (!Number(r.pending || 0)) return { text: '已完成', cls: 'done' };
      if (Number(r.done || 0) > 0) return { text: '整改中', cls: 'doing' };
      return { text: '待整改', cls: 'wait' };
    }

    /* ---------------- 一级：待确认 ---------------- */

    function paintConfirm(content) {
      var fresh = state.confirm && (Date.now() - state.confirmAt) < 30000;
      if (!fresh && !state.confirmLoading) {
        state.confirmLoading = true;
        content.innerHTML = '';
        content.appendChild(UI.skeleton(2));
        api.taskCompleted({ date: (state.data && state.data.today) || U.today() }).then(function (res) {
          state.confirmLoading = false;
          state.confirm = (res && res.list) || [];
          state.confirmAt = Date.now();
          state.confirmError = '';
          if (state.tab === 'confirm') {
            content.innerHTML = '';
            paintConfirm(content);
            if (state._paintTabs) state._paintTabs();
          }
        }).catch(function (e) {
          state.confirmLoading = false;
          state.confirmError = (e && e.message) || '待确认任务加载失败';
          content.innerHTML = '';
          content.appendChild(UI.errorState({
            message: state.confirmError,
            onRetry: function () {
              state.confirmError = '';
              state.confirm = null;
              paintConfirm(content);
            }
          }));
        });
        return;
      }
      if (state.confirmError) {
        content.appendChild(UI.errorState({
          message: state.confirmError,
          onRetry: function () {
            state.confirmError = '';
            state.confirm = null;
            paintConfirm(content);
          }
        }));
        return;
      }

      var entries = confirmEntries();
      if (!entries.length) {
        content.appendChild(UI.emptyState({
          icon: 'check',
          title: '暂无待确认任务',
          desc: '提交后的任务会出现在这里，等待店长审核确认。'
        }));
        return;
      }
      entries.forEach(function (entry) { content.appendChild(confirmEntryCard(entry)); });
    }

    function confirmEntries() {
      var list = (state.confirm || []).filter(function (t) { return t.status === 'submitted'; });
      var groups = {};
      var singles = [];
      list.forEach(function (t) {
        if (t.parentId) {
          var key = t.parentId + '|' + t.periodDate;
          if (!groups[key]) {
            groups[key] = {
              kind: 'confirmGroup',
              parentId: t.parentId,
              periodDate: t.periodDate,
              title: t.groupTitle || '任务分组',
              typeName: t.kindName || '任务',
              deadlineAt: '',
              children: []
            };
          }
          groups[key].children.push(t);
          groups[key].deadlineAt = maxDeadline([{ deadlineAt: groups[key].deadlineAt }, t]);
          return;
        }
        singles.push({
          kind: 'confirmSingle',
          task: t,
          title: t.title || '任务',
          typeName: t.kindName || '任务',
          deadlineAt: t.deadlineAt || '',
          tags: [t.title || '任务']
        });
      });
      var out = [];
      Object.keys(groups).forEach(function (k) {
        var g = groups[k];
        g.tags = g.children.map(function (c) { return c.title; }).filter(Boolean);
        g.count = g.children.length;
        out.push(g);
      });
      return out.concat(singles);
    }

    function confirmEntryCard(entry) {
      var btn = U.el('button', { class: 'tk2-card', type: 'button' });
      btn.appendChild(cardTop(entry.title, STATUS.confirm));
      btn.appendChild(U.el('div', { class: 'tk2-meta', text: '任务类型：' + entry.typeName }));
      btn.appendChild(U.el('div', {
        class: 'tk2-meta',
        text: '截止时间：' + (entry.deadlineAt ? fmtFull(entry.deadlineAt) : '—')
      }));
      if (entry.tags && entry.tags.length) {
        var chips = U.el('div', { class: 'tk2-chips' });
        entry.tags.forEach(function (tag) {
          chips.appendChild(U.el('span', { class: 'tk2-chip', title: tag, text: tag }));
        });
        btn.appendChild(chips);
      }
      var foot = U.el('div', { class: 'tk2-card-foot' });
      foot.appendChild(U.el('span', { class: 'tk2-unfinished', text: entry.count + '项待确认' }));
      foot.appendChild(U.el('span', { class: 'tk2-arrow', html: UI.icon('chevronRight', 16) }));
      btn.appendChild(foot);
      btn.addEventListener('click', function () {
        if (entry.kind === 'confirmGroup') openConfirmGroup(entry);
        else openTask(entry.task, true);
      });
      return btn;
    }

    /* ---------------- 二级：任务详情 ---------------- */

    function openTask(task, readOnly) {
      api.taskCheckGet({ instanceId: task.id }).then(function (res) {
        if (res && res.checklist && res.checklist.subcategories && res.checklist.subcategories.length) {
          openChecklistTask(res, readOnly);
        } else {
          openLegacyTask(task, readOnly);
        }
      }).catch(function () {
        openLegacyTask(task, readOnly);
      });
    }

    function openChecklistTask(res, readOnly) {
      var ins = res.instance;
      var answers = res.answers || {};
      var cats = (res.checklist.subcategories || []).map(function (s) {
        return {
          id: s.id,
          name: s.name,
          reviewStatus: s.reviewStatus || '',
          assignmentStatus: s.assignmentStatus || '',
          reviewNote: s.reviewNote || '',
          items: (s.items || []).map(function (it) {
            var ans = answers[it.id] || {};
            return {
              item: it,
              result: ans.result || '',
              photos: (ans.photos || []).slice(0, 9)
            };
          })
        };
      });
      var model = {
        mode: 'checklist',
        instance: ins,
        title: ins.title || '任务',
        typeName: ins.kindName || '任务',
        content: ins.content || '',
        owner: ins.completionScope === 'all' ? '全员任务' : (ins.assigneeDisplayName || (ins.assigneeId ? '同事' : '未分配')),
        deadlineAt: ins.deadlineAt || '',
        status: taskStatus(ins),
        periodText: periodTextOf([{ task: ins }]),
        subcategories: cats,
        active: 0,
        more: false,
        readOnly: !!readOnly || ins.status === 'submitted' || ins.status === 'approved' || !!res.assignmentSubmitted,
        assignmentScoped: !!res.assignmentScoped,
        assignmentSubmitted: !!res.assignmentSubmitted,
        assignTask: (!readOnly && !res.assignmentSubmitted && ins.status !== 'submitted' && ins.status !== 'approved') ? ins : null,
        draftSavedAt: ''
      };
      openDetail(model);
    }

    function openLegacyTask(task, readOnly) {
      var cats = [ensureCategory(task, null)];
      var model = {
        title: task.title || '任务',
        typeName: task.kindName || '任务',
        content: task.content || '',
        owner: task.completionScope === 'all' ? '全员任务' : (task.assigneeDisplayName || (task.assigneeId ? '同事' : '未分配')),
        deadlineAt: task.deadlineAt || '',
        status: taskStatus(task),
        periodText: periodTextOf(cats),
        categories: cats,
        active: 0,
        more: false,
        readOnly: !!readOnly,
        assignTask: (!readOnly && task.status !== 'submitted' && task.status !== 'approved') ? task : null
      };
      openDetail(model);
    }

    function openGroup(g) {
      var model = buildGroupModel(g);
      openDetail(model);
      api.taskCompleted({ date: g.periodDate }).then(function (res) {
        var rows = (res && res.list) || [];
        var want = rows.filter(function (x) { return x.parentId === g.parentId; });
        if (!want.length) return;
        mergeCategories(model, want);
        model.deadlineAt = maxDeadline(model.categories.map(function (c) { return c.task; }));
        model.periodText = periodTextOf(model.categories);
        if (state.detail === model) paintDetail();
      }).catch(function () {});
    }

    function buildGroupModel(g) {
      var cats = (g.children || []).map(function (c) { return ensureCategory(c, null); });
      return {
        title: g.title || '任务分组',
        typeName: groupKindName(g),
        content: g.content || '',
        owner: g.defaultAssigneeDisplayName || '组内成员',
        deadlineAt: maxDeadline(g.children || []),
        status: groupStatus(g),
        periodText: periodTextOf(cats),
        categories: cats,
        active: 0,
        more: false,
        readOnly: false,
        assignTask: null
      };
    }

    function openConfirmGroup(entry) {
      var cats = (entry.children || []).map(function (c) { return ensureCategory(c, null); });
      var model = {
        title: entry.title,
        typeName: entry.typeName,
        content: '',
        owner: '组内成员',
        deadlineAt: entry.deadlineAt,
        status: STATUS.confirm,
        periodText: periodTextOf(cats),
        categories: cats,
        active: 0,
        more: false,
        readOnly: true,
        assignTask: null
      };
      openDetail(model);
    }

    function openDetail(model) {
      state.detail = model;
      var app = document.querySelector('.staff-app');
      if (app) app.classList.add('tk2-detail-open');
      paintDetail();
      window.scrollTo(0, 0);
    }

    function exitDetail() {
      state.detail = null;
      var app = document.querySelector('.staff-app');
      if (app) app.classList.remove('tk2-detail-open');
      render();
      window.scrollTo(0, 0);
    }

    function mergeCategories(model, rows) {
      var map = {};
      model.categories.forEach(function (c, idx) { map[String(c.task.id)] = idx; });
      rows.forEach(function (item) {
        var idx = map[String(item.id)];
        if (idx === undefined) {
          model.categories.push(ensureCategory(item, null));
          map[String(item.id)] = model.categories.length - 1;
        } else {
          model.categories[idx] = ensureCategory(item, model.categories[idx]);
        }
      });
    }

    function ensureCategory(task, old) {
      var questions = splitQuestions(task);
      var cat = old || {};
      cat.task = task;
      cat.questions = questions;
      cat.photos = cat.photos || [];
      cat.answers = cat.answers || [];
      cat.notes = cat.notes || [];
      for (var i = 0; i < questions.length; i++) {
        if (!Array.isArray(cat.photos[i])) cat.photos[i] = [];
        if (cat.answers[i] === undefined) cat.answers[i] = '';
        if (cat.notes[i] === undefined) cat.notes[i] = '';
      }
      cat.photos.length = questions.length;
      cat.answers.length = questions.length;
      cat.notes.length = questions.length;
      return cat;
    }

    function splitQuestions(task) {
      var raw = String(task.content || '').replace(/\r/g, '');
      var lines = raw.split('\n').map(function (s) {
        return s.replace(/^\s*(?:\d+[.、)）]|[-•·*])\s*/, '').trim();
      }).filter(Boolean);
      if (!lines.length) lines = [String(task.title || '完成本项检查')];
      return lines;
    }

    function modelStatus(model) {
      if (model.mode === 'checklist') {
        if (model.readOnly) return STATUS.confirm;
        return taskStatus(model.instance);
      }
      if (model.readOnly) return STATUS.confirm;
      var cats = model.categories || [];
      if (!cats.length) return model.status || STATUS.wait;
      var total = 0, approved = 0, submitted = 0, overdue = 0;
      cats.forEach(function (c) {
        if (!c.task) return;
        total++;
        if (c.task.status === 'approved') approved++;
        else if (c.task.status === 'submitted') submitted++;
        else if (c.task.status === 'overdue') overdue++;
      });
      if (total && approved === total) return STATUS.done;
      if (total && approved + submitted === total) return STATUS.confirm;
      if (overdue > 0) return STATUS.overdue;
      if (approved + submitted > 0) return STATUS.doing;
      return STATUS.wait;
    }

    function paintDetail() {
      var model = state.detail;
      if (!model) { render(); return; }
      pane.innerHTML = '';
      var wrap = U.el('div', { class: 'tk2-detail' });

      /* 顶部：返回 + 任务名 + 执行时段 + 更多信息；红色头图由 CSS 在详情页隐藏 */
      var head = U.el('div', { class: 'tk2-detail-head' });
      var back = U.el('button', {
        class: 'tk2-back', type: 'button', 'aria-label': '返回任务列表',
        html: UI.icon('arrowLeft', 20)
      });
      back.addEventListener('click', exitDetail);
      head.appendChild(back);
      var headMain = U.el('div', { class: 'tk2-detail-main' });
      var titleRow = U.el('div', { class: 'tk2-detail-title-row' }, [
        U.el('h1', { class: 'tk2-detail-title', text: model.title })
      ]);
      var st = modelStatus(model);
      titleRow.appendChild(U.el('span', { class: 'tk2-status tk2-status-' + st.cls, text: st.text }));
      headMain.appendChild(titleRow);
      headMain.appendChild(U.el('div', { class: 'tk2-detail-period', text: '执行时段：' + (model.periodText || '—') }));
      var moreBtn = U.el('button', {
        class: 'tk2-more', type: 'button',
        html: '<span>更多信息</span>' + UI.icon(model.more ? 'chevronDown' : 'chevronRight', 14)
      });
      moreBtn.addEventListener('click', function () {
        model.more = !model.more;
        paintDetail();
      });
      headMain.appendChild(moreBtn);
      head.appendChild(headMain);
      wrap.appendChild(head);

      if (model.more) wrap.appendChild(moreInfo(model));

      if (model.mode === 'checklist') paintChecklistDetail(wrap, model);
      else paintLegacyDetail(wrap, model);

      pane.appendChild(wrap);
    }

    /* 旧版：任务说明按行拆题（未配置题库的任务继续使用） */
    function paintLegacyDetail(wrap, model) {
      var split = U.el('div', { class: 'tk2-split' });
      var cats = U.el('div', { class: 'tk2-cats', role: 'tablist' });
      model.categories.forEach(function (cat, idx) {
        var catSt = taskStatus(cat.task);
        var btn = U.el('button', {
          class: 'tk2-cat' + (idx === model.active ? ' active' : ''),
          type: 'button', role: 'tab'
        });
        btn.appendChild(U.el('span', { class: 'tk2-cat-name', text: cat.task.title || ('检查表 ' + (idx + 1)) }));
        btn.appendChild(U.el('span', { class: 'tk2-cat-st tk2-status-' + catSt.cls, text: catSt.text }));
        btn.addEventListener('click', function () {
          model.active = idx;
          paintDetail();
        });
        cats.appendChild(btn);
      });
      split.appendChild(cats);

      var qlist = U.el('div', { class: 'tk2-qlist' });
      var active = model.categories[model.active] || model.categories[0];
      if (active) {
        var catTask = active.task;
        var catHead = U.el('div', { class: 'tk2-q-head' });
        catHead.appendChild(U.el('h2', { class: 'tk2-q-title', text: catTask.title || '检查表' }));
        catHead.appendChild(U.el('span', { class: 'tk2-status tk2-status-' + taskStatus(catTask).cls, text: taskStatus(catTask).text }));
        qlist.appendChild(catHead);
        active.questions.forEach(function (q, qIdx) {
          qlist.appendChild(questionCard(model, active, q, qIdx, model.readOnly || isDone(catTask)));
        });
        if (catTask.sampleImages && catTask.sampleImages.length) {
          qlist.appendChild(sampleStrip(catTask));
        }
        if (catTask.images && catTask.images.length) {
          qlist.appendChild(submittedPhotos(catTask));
        }
        if (catTask.rejectReason) {
          qlist.appendChild(U.el('p', {
            class: 'tk2-reject',
            text: '驳回原因：' + catTask.rejectReason
          }));
        }
      }
      split.appendChild(qlist);
      wrap.appendChild(split);

      var editable = model.categories.filter(function (c) {
        return c.task && ['pending', 'rejected', 'overdue'].indexOf(c.task.status) >= 0;
      });
      var bar = U.el('div', { class: 'tk2-submitbar' });
      var btn;
      if (model.readOnly || !editable.length) {
        btn = U.el('button', { class: 'btn btn-primary tk2-submit', type: 'button', text: model.readOnly ? '已提交 · 待确认' : '已完成', disabled: 'disabled' });
      } else {
        btn = U.el('button', {
          class: 'btn btn-primary tk2-submit', type: 'button',
          text: editable.length > 1 ? ('提交（' + editable.length + ' 项）') : '提交'
        });
        btn.addEventListener('click', function () { submitDetail(model, btn); });
      }
      bar.appendChild(btn);
      wrap.appendChild(bar);
    }

    /* 新版：子分类 + 题库题目，左右并排 */
    function paintChecklistDetail(wrap, model) {
      var split = U.el('div', { class: 'tk2-split tk2-split-check' });
      var cats = U.el('div', { class: 'tk2-cats', role: 'tablist' });
      model.subcategories.forEach(function (sub, idx) {
        var done = checklistSubDone(sub);
        var btn = U.el('button', {
          class: 'tk2-cat' + (idx === model.active ? ' active' : ''),
          type: 'button', role: 'tab'
        });
        btn.appendChild(U.el('span', { class: 'tk2-cat-name', text: sub.name || ('子分类 ' + (idx + 1)) }));
        btn.appendChild(U.el('span', {
          class: 'tk2-cat-st ' + (done ? 'tk2-status-done' : 'tk2-status-wait'),
          text: done ? '已填' : (answeredCount(sub) + '/' + sub.items.length)
        }));
        btn.addEventListener('click', function () {
          model.active = idx;
          paintDetail();
        });
        cats.appendChild(btn);
      });
      split.appendChild(cats);

      var qlist = U.el('div', { class: 'tk2-qlist' });
      var active = model.subcategories[model.active] || model.subcategories[0];
      if (active) {
        var head = U.el('div', { class: 'tk2-q-head' });
        head.appendChild(U.el('h2', { class: 'tk2-q-title', text: active.name || '检查项' }));
        head.appendChild(U.el('span', {
          class: 'tk2-draft-status',
          text: model.draftSavedAt ? ('草稿已保存 ' + model.draftSavedAt) : (model.readOnly ? '' : '草稿自动保存')
        }));
        qlist.appendChild(head);
        if (!model.readOnly) {
          qlist.appendChild(U.el('div', {
            class: 'tk2-hint',
            text: model.assignmentScoped
              ? '本任务按子分类分配：只显示分给你的子分类，提交后等待其他负责人完成。点选或上传后自动保存草稿。'
              : '点选或上传后自动保存草稿；未完成的题目可以留空，确认全部完成后点底部「提交」。'
          }));
        } else if (model.assignmentScoped && model.assignmentSubmitted) {
          qlist.appendChild(U.el('div', {
            class: 'tk2-hint',
            text: '你负责的子分类已提交，等待其他负责人完成后由店长审核。'
          }));
        }
        var subReadOnly = model.readOnly || active.reviewStatus === 'approved' || active.assignmentStatus === 'submitted';
        active.items.forEach(function (entry, idx) {
          qlist.appendChild(checklistItemCard(model, entry, idx, subReadOnly));
        });
        if (active.reviewStatus === 'approved') {
          qlist.appendChild(U.el('div', { class: 'tk2-hint', text: '该子分类已审核通过，不能继续修改。' }));
        } else if (active.assignmentStatus === 'submitted') {
          qlist.appendChild(U.el('div', { class: 'tk2-hint', text: '该子分类已提交审核，等待店长处理。' }));
        } else if (active.reviewStatus === 'rejected' && active.reviewNote) {
          qlist.appendChild(U.el('p', { class: 'tk2-reject', text: '子任务驳回原因：' + active.reviewNote }));
        }
        if (model.instance.images && model.instance.images.length) {
          qlist.appendChild(submittedPhotos(model.instance));
        }
        if (model.instance.rejectReason) {
          qlist.appendChild(U.el('p', { class: 'tk2-reject', text: '驳回原因：' + model.instance.rejectReason }));
        }
      }
      split.appendChild(qlist);
      wrap.appendChild(split);

      var bar = U.el('div', { class: 'tk2-submitbar' });
      var btn;
      var remain = checklistRemaining(model);
      if (model.readOnly) {
        var roText = (model.assignmentScoped && model.assignmentSubmitted && model.instance.status !== 'submitted' && model.instance.status !== 'approved')
          ? '已提交 · 等待其他负责人'
          : '已提交 · 待确认';
        btn = U.el('button', { class: 'btn btn-primary tk2-submit', type: 'button', text: roText, disabled: 'disabled' });
      } else if (remain > 0) {
        btn = U.el('button', {
          class: 'btn btn-primary tk2-submit', type: 'button',
          text: '还剩 ' + remain + ' 项未完成', disabled: 'disabled'
        });
      } else {
        btn = U.el('button', {
          class: 'btn btn-primary tk2-submit', type: 'button',
          text: model.assignmentScoped ? '提交我的子分类' : '提交'
        });
        btn.addEventListener('click', function () { submitChecklist(model, btn); });
      }
      bar.appendChild(btn);
      wrap.appendChild(bar);
    }

    function checklistRemaining(model) {
      var n = 0;
      (model.subcategories || []).forEach(function (sub) {
        n += Math.max(0, (sub.items || []).length - answeredCount(sub));
      });
      return n;
    }

    function refreshCheckSubmit(model) {
      var btn = pane.querySelector('.tk2-submit');
      if (!btn || model.readOnly) return;
      var remain = checklistRemaining(model);
      if (remain > 0) {
        btn.disabled = true;
        btn.textContent = '还剩 ' + remain + ' 项未完成';
      } else {
        btn.disabled = false;
        btn.textContent = model.assignmentScoped ? '提交我的子分类' : '提交';
      }
    }

    function answeredCount(sub) {
      var n = 0;
      (sub.items || []).forEach(function (e) {
        if ((e.item.requiresPhoto && e.photos.length) || (!e.item.requiresPhoto && e.result === 'pass')) n++;
      });
      return n;
    }

    function checklistSubDone(sub) {
      return (sub.items || []).length > 0 && answeredCount(sub) === sub.items.length;
    }

    function checklistItemCard(model, entry, idx, readOnly) {
      var item = entry.item;
      var card = U.el('div', { class: 'tk2-q' });
      card.appendChild(U.el('span', { class: 'tk2-req', text: '任务 ' + (idx + 1) }));

      var head = U.el('div', { class: 'tk2-item-head' });
      head.appendChild(U.el('div', { class: 'tk2-item-title', text: item.title || '' }));
      if (item.sampleImages && item.sampleImages.length) {
        var sampleBtn = U.el('button', { class: 'tk2-sample-link', type: 'button', text: '任务示例' });
        sampleBtn.addEventListener('click', function () { openSampleImages(item.sampleImages, item.title); });
        head.appendChild(sampleBtn);
      }
      card.appendChild(head);
      if (item.description) {
        card.appendChild(U.el('div', { class: 'tk2-item-desc', text: item.description }));
      }
      if (item.linkUrl) {
        card.appendChild(U.el('a', {
          class: 'tk2-item-link',
          href: item.linkUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
          style: { display: 'inline-block', marginTop: '4px', color: 'var(--red)', fontSize: '12.5px', wordBreak: 'break-all' },
          text: item.linkUrl
        }));
      }

      if (item.requiresPhoto) {
        card.appendChild(checklistPhotoArea(model, entry, readOnly));
      } else {
        var only = U.el('button', {
          class: 'tk2-choice-btn pass tk2-pass-only' + (entry.result === 'pass' ? ' on' : ''),
          type: 'button', text: '合格', disabled: readOnly ? 'disabled' : null
        });
        only.addEventListener('click', function () {
          if (readOnly) return;
          entry.result = entry.result === 'pass' ? '' : 'pass';
          only.classList.toggle('on', entry.result === 'pass');
          saveCheckDraft(model, entry);
          refreshCheckSubmit(model);
        });
        card.appendChild(only);
      }
      return card;
    }

    function checklistPhotoArea(model, entry, readOnly) {
      var box = U.el('div', { class: 'tk2-photos' });
      entry.photos.forEach(function (key, idx) {
        var ph = U.el('div', { class: 'tk2-photo' });
        var img = U.el('img', { alt: '检查照片', loading: 'lazy' });
        api.getFileUrl(key).then(function (url) {
          if (!url) return;
          img.src = url;
          ph.addEventListener('click', function () { UI.imageViewer({ url: url, title: '检查照片' }); });
        }).catch(function () {});
        ph.appendChild(img);
        if (!readOnly) {
          var del = U.el('button', { class: 'tk2-photo-del', type: 'button', text: '×', 'aria-label': '删除照片' });
          del.addEventListener('click', function (e) {
            e.stopPropagation();
            entry.photos.splice(idx, 1);
            paintDetail();
            saveCheckDraft(model, entry);
          });
          ph.appendChild(del);
        }
        box.appendChild(ph);
      });
      if (!readOnly && entry.photos.length < 9) {
        var input = U.el('input', { type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' } });
        var add = U.el('button', { class: 'tk2-photo-add', type: 'button' }, [
          U.el('span', { html: UI.icon('image', 16) }),
          U.el('span', { text: '拍照/上传' })
        ]);
        add.addEventListener('click', function () { input.click(); });
        input.addEventListener('change', function () {
          var files = [].slice.call(input.files || []).slice(0, 9 - entry.photos.length);
          input.value = '';
          if (!files.length) return;
          add.disabled = true;
          var chain = Promise.resolve();
          files.forEach(function (file) {
            chain = chain.then(function () {
              return api.uploadFile(file, 'photo', 'task').then(function (res) {
                if (res && res.key) entry.photos.push(res.key);
              }).catch(function (e) {
                UI.toast((e && e.message) || '照片上传失败', 'error');
              });
            });
          });
          chain.then(function () {
            paintDetail();
            saveCheckDraft(model, entry);
          });
        });
        box.appendChild(add);
        box.appendChild(input);
      }
      return box;
    }

    function saveCheckDraft(model, entry) {
      if (model.readOnly) return;
      var payload = { instanceId: model.instance.id, itemId: entry.item.id };
      if (entry.item.requiresPhoto) {
        payload.photos = entry.photos.slice(0, 9);
      } else {
        payload.result = entry.result || '';
      }
      setDraftSaved('保存中…');
      api.saveTaskCheckDraft(payload).then(function () {
        var t = new Date();
        setDraftSaved('草稿已保存 ' + pad2(t.getHours()) + ':' + pad2(t.getMinutes()));
      }).catch(function (e) {
        setDraftSaved('草稿保存失败');
        UI.toast((e && e.message) || '草稿保存失败', 'error');
      });
    }

    function setDraftSaved(text) {
      var el = pane.querySelector('.tk2-draft-status');
      if (el) el.textContent = text;
      if (state.detail) state.detail.draftSavedAt = text.replace(/^草稿已保存 /, '');
    }

    function pad2(n) { return (n < 10 ? '0' : '') + n; }

    function openSampleImages(keys, title) {
      var body = U.el('div', { class: 'tk2-sample-grid' });
      (keys || []).forEach(function (key, i) {
        var img = U.el('img', { alt: '任务示例', loading: 'lazy' });
        api.getFileUrl(key).then(function (url) {
          if (!url) return;
          img.src = url;
          img.addEventListener('click', function () { UI.imageViewer({ url: url, title: (title || '任务示例') + ' · ' + (i + 1) }); });
        }).catch(function () {});
        body.appendChild(img);
      });
      UI.openModal({ title: '任务示例', body: body, footer: [{ text: '关闭', class: 'btn-ghost' }] });
    }

    function submitChecklist(model, btn) {
      var msg = model.assignmentScoped
        ? '将提交你负责的子分类。已填写的草稿会转为正式提交；全部负责人提交后再流转店长审核。'
        : '将提交「' + model.title + '」。已填写的草稿会转为正式提交；未完成的题目允许留空。';
      UI.confirm({
        title: '提交任务',
        message: msg,
        confirmText: '确认提交'
      }).then(function (ok) {
        if (!ok) return;
        UI.btnLoading(btn, true, '保存草稿…');
        flushCheckDrafts(model).then(function () {
          UI.btnLoading(btn, true, '提交中…');
          return api.submitTaskCheck({ id: model.instance.id });
        }).then(function () {
          UI.btnLoading(btn, false);
          UI.toast(model.assignmentScoped ? '已提交，等待其他负责人' : '已提交', 'success');
          exitDetail();
          load();
        }).catch(function (e) {
          UI.btnLoading(btn, false);
          UI.toast((e && e.message) || '提交失败', 'error');
        });
      });
    }

    function flushCheckDrafts(model) {
      var chain = Promise.resolve();
      (model.subcategories || []).forEach(function (sub) {
        (sub.items || []).forEach(function (entry) {
          var has = entry.item.requiresPhoto ? entry.photos.length > 0 : entry.result === 'pass';
          if (!has) return;
          var payload = { instanceId: model.instance.id, itemId: entry.item.id };
          if (entry.item.requiresPhoto) payload.photos = entry.photos.slice(0, 9);
          else payload.result = entry.result;
          chain = chain.then(function () { return api.saveTaskCheckDraft(payload); });
        });
      });
      return chain;
    }

    function moreInfo(model) {
      var box = U.el('div', { class: 'tk2-info' });
      var list = U.el('div', { class: 'info-list' });
      infoRow(list, '任务类型', model.typeName || '任务');
      if (model.content) infoRow(list, '任务说明', model.content, true);
      infoRow(list, '执行人', model.owner || '—');
      infoRow(list, '截止时间', model.deadlineAt ? fmtFull(model.deadlineAt) : '—');
      infoRow(list, '执行时段', model.periodText || '—');
      var links = [];
      (model.categories || []).forEach(function (c) {
        if (c.task && c.task.linkUrl) links.push(c.task.linkUrl);
      });
      if (links.length) {
        var linkRow = U.el('div', { class: 'info-row' });
        linkRow.appendChild(U.el('span', { class: 'info-label', text: '关联链接' }));
        var val = U.el('span', { class: 'info-value' });
        val.appendChild(U.el('a', {
          href: links[0], target: '_blank', rel: 'noopener', text: '打开链接'
        }));
        linkRow.appendChild(val);
        list.appendChild(linkRow);
      }
      box.appendChild(list);
      if (model.assignTask) {
        var canAssign = !!(state.data && state.data.canManage);
        var t = model.assignTask;
        var editable = canAssign && t.status !== 'submitted' && t.status !== 'approved';
        if (model.mode === 'checklist' && editable) {
          box.appendChild(U.el('button', {
            class: 'btn btn-ghost btn-sm', type: 'button', text: '分配子分类',
            style: { marginTop: '8px' },
            onclick: function () { openChecklistAssign(t); }
          }));
        } else if (editable && !t.assigneeId && t.completionScope !== 'all') {
          box.appendChild(U.el('button', {
            class: 'btn btn-ghost btn-sm', type: 'button', text: '分配任务',
            style: { marginTop: '8px' },
            onclick: function () { openAssign(t); }
          }));
        }
      }
      return box;
    }

    function infoRow(list, label, value, block) {
      list.appendChild(U.el('div', { class: 'info-row' + (block ? ' block' : '') }, [
        U.el('span', { class: 'info-label', text: label }),
        U.el('span', { class: 'info-value', style: block ? { whiteSpace: 'pre-wrap' } : null, text: value })
      ]));
    }

    function isDone(task) {
      return !task || task.status === 'submitted' || task.status === 'approved';
    }

    function questionCard(model, cat, text, qIdx, readOnly) {
      var card = U.el('div', { class: 'tk2-q' });
      card.appendChild(U.el('span', { class: 'tk2-req', text: '必检项' }));
      card.appendChild(U.el('p', { class: 'tk2-q-text', text: text }));

      var seg = U.el('div', { class: 'tk2-choice' });
      [['pass', '合格'], ['fail', '不合格']].forEach(function (o) {
        var btn = U.el('button', {
          class: 'tk2-choice-btn ' + o[0] + (cat.answers[qIdx] === o[0] ? ' on' : ''),
          type: 'button', text: o[1], disabled: readOnly ? 'disabled' : null
        });
        btn.addEventListener('click', function () {
          if (readOnly) return;
          cat.answers[qIdx] = cat.answers[qIdx] === o[0] ? '' : o[0];
          U.$$('button', seg).forEach(function (x) {
            x.classList.toggle('on', x.getAttribute('data-v') === cat.answers[qIdx]);
          });
        });
        btn.setAttribute('data-v', o[0]);
        seg.appendChild(btn);
      });
      card.appendChild(seg);

      card.appendChild(photoArea(cat, qIdx, readOnly));

      if (!readOnly) {
        var input = U.el('input', {
          class: 'input tk2-input', type: 'text', maxlength: '200',
          placeholder: '请输入填写'
        });
        input.value = cat.notes[qIdx] || '';
        input.addEventListener('input', function () { cat.notes[qIdx] = input.value; });
        card.appendChild(input);
      } else if (cat.notes[qIdx]) {
        card.appendChild(U.el('div', { class: 'tk2-note-read', text: cat.notes[qIdx] }));
      }
      return card;
    }

    function photoArea(cat, qIdx, readOnly) {
      var box = U.el('div', { class: 'tk2-photos' });
      (cat.photos[qIdx] || []).forEach(function (key, idx) {
        var ph = U.el('div', { class: 'tk2-photo' });
        var img = U.el('img', { alt: '检查照片', loading: 'lazy' });
        api.getFileUrl(key).then(function (url) {
          if (!url) return;
          img.src = url;
          ph.addEventListener('click', function () {
            UI.imageViewer({ url: url, title: '检查照片' });
          });
        }).catch(function () {});
        ph.appendChild(img);
        if (!readOnly) {
          var del = U.el('button', {
            class: 'tk2-photo-del', type: 'button', text: '×', 'aria-label': '删除照片'
          });
          del.addEventListener('click', function (e) {
            e.stopPropagation();
            cat.photos[qIdx].splice(idx, 1);
            paintDetail();
          });
          ph.appendChild(del);
        }
        box.appendChild(ph);
      });
      if (!readOnly && (cat.photos[qIdx] || []).length < 9) {
        var input = U.el('input', {
          type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' }
        });
        var add = U.el('button', { class: 'tk2-photo-add', type: 'button' }, [
          U.el('span', { html: UI.icon('image', 16) }),
          U.el('span', { text: '拍照/上传' })
        ]);
        add.addEventListener('click', function () { input.click(); });
        input.addEventListener('change', function () {
          var files = [].slice.call(input.files || []).slice(0, 9 - (cat.photos[qIdx] || []).length);
          input.value = '';
          if (!files.length) return;
          add.disabled = true;
          var chain = Promise.resolve();
          files.forEach(function (file) {
            chain = chain.then(function () {
              return api.uploadFile(file, 'photo', 'task').then(function (res) {
                if (res && res.key) cat.photos[qIdx].push(res.key);
              }).catch(function (e) {
                UI.toast((e && e.message) || '照片上传失败', 'error');
              });
            });
          });
          chain.then(function () { paintDetail(); });
        });
        box.appendChild(add);
        box.appendChild(input);
      }
      return box;
    }

    function sampleStrip(task) {
      var box = U.el('div', { class: 'tk2-sample' });
      box.appendChild(U.el('span', { class: 'tk2-sample-label', text: '拍摄示例' }));
      task.sampleImages.forEach(function (key) {
        var img = U.el('img', { alt: '拍摄示例', loading: 'lazy' });
        api.getFileUrl(key).then(function (url) {
          if (!url) return;
          img.src = url;
          img.addEventListener('click', function () { UI.imageViewer({ url: url, title: '拍摄示例' }); });
        }).catch(function () {});
        box.appendChild(img);
      });
      return box;
    }

    function submittedPhotos(task) {
      var box = U.el('div', { class: 'tk2-photos tk2-submitted-photos' });
      box.appendChild(U.el('div', { class: 'tk2-submitted-label', text: '已提交照片' }));
      task.images.forEach(function (key) {
        var ph = U.el('div', { class: 'tk2-photo' });
        var img = U.el('img', { alt: '已提交照片', loading: 'lazy' });
        api.getFileUrl(key).then(function (url) {
          if (!url) return;
          img.src = url;
          ph.addEventListener('click', function () { UI.imageViewer({ url: url, title: '已提交照片' }); });
        }).catch(function () {});
        ph.appendChild(img);
        box.appendChild(ph);
      });
      return box;
    }

    function submitDetail(model, btn) {
      var jobs = [];
      var missing = [];
      model.categories.forEach(function (cat) {
        var t = cat.task;
        if (!t || ['pending', 'rejected', 'overdue'].indexOf(t.status) < 0) return;
        var keys = [];
        (cat.photos || []).forEach(function (arr) {
          (arr || []).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });
        });
        var confirmMode = t.completionMode === 'confirm';
        if (!confirmMode && !keys.length) {
          missing.push(t.title || '检查表');
          return;
        }
        jobs.push({ id: t.id, images: confirmMode ? [] : keys, confirm: confirmMode });
      });
      if (!jobs.length) { UI.toast('当前没有可提交的任务', 'error'); return; }
      if (missing.length) {
        UI.toast('「' + missing[0] + '」请至少上传 1 张照片', 'error');
        return;
      }
      UI.confirm({
        title: '提交任务',
        message: '将提交 ' + jobs.length + ' 项检查任务。逐题判定与填写暂不随提交保存，照片会一并提交给店长审核。',
        confirmText: '确认提交'
      }).then(function (ok) {
        if (!ok) return;
        UI.btnLoading(btn, true, '提交中…');
        var chain = Promise.resolve();
        jobs.forEach(function (job) {
          chain = chain.then(function () { return api.submitTask(job); });
        });
        chain.then(function () {
          UI.btnLoading(btn, false);
          UI.toast('已提交，等待确认', 'success');
          exitDetail();
          load();
        }).catch(function (e) {
          UI.btnLoading(btn, false);
          UI.toast((e && e.message) || '提交失败', 'error');
        });
      });
    }

    /* ---------------- 二级：巡检整改 ---------------- */

    function openRectify(r) {
      state.rectDetail = r;
      state.rectIssues = null;
      state.rectIssueError = '';
      var app = document.querySelector('.staff-app');
      if (app) app.classList.add('tk2-detail-open');
      paintRectifyDetail();
    }

    function exitRectify() {
      state.rectDetail = null;
      state.rectIssues = null;
      var app = document.querySelector('.staff-app');
      if (app) app.classList.remove('tk2-detail-open');
      render();
    }

    function paintRectifyDetail() {
      var r = state.rectDetail;
      if (!r) { render(); return; }
      pane.innerHTML = '';
      var wrap = U.el('div', { class: 'tk2-detail' });
      var head = U.el('div', { class: 'tk2-detail-head' });
      var back = U.el('button', { class: 'tk2-back', type: 'button', 'aria-label': '返回', html: UI.icon('arrowLeft', 20) });
      back.addEventListener('click', exitRectify);
      head.appendChild(back);
      var mainBox = U.el('div', { class: 'tk2-detail-main' });
      mainBox.appendChild(U.el('div', { class: 'tk2-detail-title-row' }, [
        U.el('h1', { class: 'tk2-detail-title', text: (r.date || '') + ' ' + (r.cycle || '巡检') + '整改' }),
        U.el('span', { class: 'tk2-status tk2-status-' + rectifyStatus(r).cls, text: rectifyStatus(r).text })
      ]));
      mainBox.appendChild(U.el('div', { class: 'tk2-detail-period', text: '巡检日期：' + (r.date || '—') + ' · 得分 ' + Number(r.score || 0).toFixed(1) }));
      head.appendChild(mainBox);
      wrap.appendChild(head);
      pane.appendChild(wrap);
      paintRectifyIssues(wrap);
    }

    function paintRectifyIssues(wrap) {
      var r = state.rectDetail;
      if (state.rectIssueError) {
        wrap.appendChild(UI.errorState({
          message: state.rectIssueError,
          onRetry: function () {
            state.rectIssueError = '';
            state.rectIssues = null;
            pane.innerHTML = '';
            paintRectifyDetail();
          }
        }));
        return;
      }
      if (!state.rectIssues) {
        wrap.appendChild(UI.skeleton(2));
        api.inspectionIssues({ recordId: r.recordId, scope: 'all' }).then(function (res) {
          state.rectIssues = (res && res.list) || [];
          if (state.rectDetail === r) {
            pane.innerHTML = '';
            paintRectifyDetail();
          }
        }).catch(function (e) {
          state.rectIssueError = (e && e.message) || '整改明细加载失败';
          if (state.rectDetail === r) {
            pane.innerHTML = '';
            paintRectifyDetail();
          }
        });
        return;
      }
      var issues = state.rectIssues.filter(function (x) { return x.status !== 'done' && x.status !== 'closed'; });
      if (!issues.length) {
        wrap.appendChild(UI.emptyState({
          icon: 'check',
          title: '本场巡检已全部整改',
          desc: '返回列表可查看最新进度。'
        }));
        return;
      }
      var list = U.el('div', { class: 'tk2-rect-list' });
      issues.forEach(function (issue) { list.appendChild(rectifyIssueCard(issue)); });
      wrap.appendChild(list);
    }

    function rectifyIssueCard(issue) {
      var after = [];
      var card = U.el('article', { class: 'ins-issue-card ins-rect-issue' });
      card.appendChild(U.el('div', { class: 'ins-issue-head' }, [
        U.el('div', { class: 'ins-issue-head-main' }, [
          U.el('span', { class: 'ins-issue-kicker', text: '检查项' }),
          U.el('h4', { class: 'ins-issue-title', text: issue.sectionName || '巡检项目' }),
          issue.zoneName ? U.el('div', { class: 'ins-issue-sub', text: issue.zoneName }) : null
        ]),
        U.el('span', { class: 'ins-pill red', text: issue.status === 'rectifying' ? '整改中' : '待整改' })
      ]));
      card.appendChild(U.el('div', { class: 'ins-issue-block' }, [
        U.el('span', { class: 'ins-issue-label', text: '检查内容 / 标准' }),
        U.el('p', { class: 'ins-issue-text', text: issue.content || '—' })
      ]));
      card.appendChild(U.el('div', { class: 'ins-issue-block' }, [
        U.el('span', { class: 'ins-issue-label', text: '机会点' }),
        U.el('p', { class: 'ins-issue-text' + (issue.description ? '' : ' muted'), text: issue.description || '未填写机会点描述' })
      ]));
      if ((issue.beforePhotos || []).length) {
        var before = U.el('div', { class: 'ins-issue-photo-group' });
        before.appendChild(U.el('span', { class: 'ins-issue-label', text: '整改前' }));
        var beforeBox = U.el('div', { class: 'ins-photos' });
        issue.beforePhotos.forEach(function (key) {
          var ph = U.el('div', { class: 'ins-photo' });
          var img = U.el('img', { alt: '整改前', loading: 'lazy' });
          api.getFileUrl(key).then(function (url) {
            if (!url) return;
            img.src = url;
            ph.addEventListener('click', function () { UI.imageViewer({ url: url, title: '整改前照片' }); });
          }).catch(function () {});
          ph.appendChild(img);
          beforeBox.appendChild(ph);
        });
        before.appendChild(beforeBox);
        card.appendChild(before);
      }

      var photoWrap = U.el('div', { class: 'ins-photos' });
      var fileInput = U.el('input', { type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' } });
      var submitBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '提交整改', disabled: 'disabled' });
      var uploading = false;

      function setBusy() {
        submitBtn.disabled = uploading || !after.length;
        submitBtn.textContent = uploading ? '照片上传中…' : '提交整改';
      }

      function paintPhotos() {
        photoWrap.innerHTML = '';
        after.forEach(function (key, idx) {
          var ph = U.el('div', { class: 'ins-photo' });
          var img = U.el('img', { alt: '', loading: 'lazy' });
          ph.appendChild(img);
          api.getFileUrl(key).then(function (url) {
            if (!url) return;
            img.src = url;
            ph.addEventListener('click', function () { UI.imageViewer({ url: url, title: '整改后照片' }); });
          }).catch(function () {});
          var del = U.el('button', { class: 'del', type: 'button', text: '×' });
          del.addEventListener('click', function (e) {
            e.stopPropagation();
            after.splice(idx, 1);
            paintPhotos();
            setBusy();
          });
          ph.appendChild(del);
          photoWrap.appendChild(ph);
        });
        var add = U.el('button', { class: 'ins-photo-add', type: 'button', disabled: uploading ? 'disabled' : null }, [
          U.el('span', { html: UI.icon('upload', 15) }), U.el('span', { text: uploading ? '上传中' : '上传' })
        ]);
        add.addEventListener('click', function () { if (!uploading) fileInput.click(); });
        photoWrap.appendChild(add);
        photoWrap.appendChild(fileInput);
      }

      fileInput.addEventListener('change', function () {
        var files = [].slice.call(fileInput.files || []).slice(0, 9 - after.length);
        fileInput.value = '';
        if (!files.length) return;
        uploading = true;
        setBusy();
        var idx = 0;
        function next() {
          if (idx >= files.length) {
            uploading = false;
            paintPhotos();
            setBusy();
            return;
          }
          var file = files[idx++];
          api.uploadFile(file, 'photo', 'foodSafety').then(function (res) {
            if (res && res.key) after.push(res.key);
            paintPhotos();
            setBusy();
          }).catch(function (e) {
            UI.toast((e && e.message) || '照片上传失败', 'error');
          }).then(next);
        }
        next();
      });

      submitBtn.addEventListener('click', function () {
        if (!after.length) { UI.toast('请上传整改后照片（必传）', 'error'); return; }
        UI.btnLoading(submitBtn, true);
        api.inspectionIssueRectify({ issueId: issue.id, afterPhotos: after.slice() }).then(function () {
          var r = state.rectDetail;
          if (r) {
            r.pending = Math.max(0, (r.pending || 1) - 1);
            r.done = (r.done || 0) + 1;
          }
          state.rect = null;
          state.rectAt = 0;
          state.rectIssues = null;
          UI.toast('整改已提交');
          pane.innerHTML = '';
          paintRectifyDetail();
        }).catch(function (e) {
          UI.btnLoading(submitBtn, false);
          UI.toast((e && e.message) || '整改提交失败', 'error');
        });
      });

      paintPhotos();
      card.appendChild(U.el('div', { class: 'ins-rect-form' }, [
        U.el('div', { class: 'ins-issue-label', text: '整改后照片（必传）' }),
        U.el('div', { class: 'ins-muted', text: '最多 9 张，上传前自动压缩' }),
        photoWrap,
        submitBtn
      ]));
      return card;
    }

    /* ---------------- 通用 ---------------- */

    function maxDeadline(list) {
      var best = '';
      (list || []).forEach(function (x) {
        var v = x && x.deadlineAt ? String(x.deadlineAt) : '';
        if (v && (!best || v > best)) best = v;
      });
      return best;
    }

    function periodTextOf(cats) {
      var pubs = [];
      var deadlines = [];
      (cats || []).forEach(function (c) {
        if (!c.task) return;
        if (c.task.publishAt) pubs.push(String(c.task.publishAt));
        if (c.task.deadlineAt) deadlines.push(String(c.task.deadlineAt));
      });
      pubs.sort();
      deadlines.sort();
      var from = pubs.length ? fmtPeriod(pubs[0]) : '';
      var to = deadlines.length ? fmtPeriod(deadlines[deadlines.length - 1]) : '';
      if (!from && !to) return '—';
      return (from || '—') + ' ~ ' + (to || '—');
    }

    function fmtPeriod(v) {
      var s = String(v || '').replace('T', ' ');
      var m = /^(\d{4})-(\d{2})-(\d{2})[ ](\d{2}):(\d{2})/.exec(s);
      if (!m) return s.slice(0, 16);
      return m[1] + '/' + m[2] + '/' + m[3] + ' ' + m[4] + ':' + m[5];
    }

    function fmtFull(v) {
      var s = String(v || '').replace('T', ' ');
      var m = /^(\d{4})-(\d{2})-(\d{2})[ ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s);
      if (!m) return s;
      return m[1] + '-' + m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5] + (m[6] ? ':' + m[6] : ':00');
    }

    function taskStatus(task) {
      if (!task) return STATUS.wait;
      if (task.status === 'approved') return STATUS.done;
      if (task.status === 'submitted') return STATUS.confirm;
      if (task.status === 'overdue') return STATUS.overdue;
      if (task.status === 'rejected') return STATUS.doing;
      return STATUS.wait;
    }

    function groupKindName(g) {
      var c = (g.children || [])[0];
      return g.kindName || (c && c.kindName) || '任务';
    }

    function groupStatus(g) {
      var total = Number(g.total || 0);
      var approved = Number(g.approved || 0);
      var submitted = Number(g.submitted || 0);
      if (total && approved === total) return STATUS.done;
      if (total && approved + submitted === total) return STATUS.confirm;
      if (Number(g.overdue || 0) > 0) return STATUS.overdue;
      if (approved + submitted > 0) return STATUS.doing;
      return STATUS.wait;
    }

    /* ---------------- 超管：任务审批 ---------------- */

    /* 超管任务审批：全屏弹层，按提交时间倒序分批加载；通过 / 驳回复用后台审核流转 */
    function openApprovals() {
      var pageSize = 8;
      var page = 0;
      var total = 0;
      var loading = false;
      var done = false;
      var seen = {};
      var listBox = U.el('div');
      var emptyBox = U.el('div', { style: { display: 'none' } });
      var summary = U.el('p', { class: 'small muted', style: { margin: '0 0 10px' }, text: '加载中…' });
      var moreBtn = U.el('button', {
        class: 'btn btn-ghost btn-sm', type: 'button',
        style: { width: '100%', marginTop: '2px' }, text: '加载更多'
      });
      moreBtn.addEventListener('click', loadMore);
      var body = U.el('div');
      body.appendChild(summary);
      body.appendChild(listBox);
      body.appendChild(emptyBox);
      body.appendChild(moreBtn);
      moreBtn.style.display = 'none';
      UI.openModal({
        title: '任务审批',
        subtitle: '待审核的任务提交，按提交时间倒序；通过或驳回后即时移出列表',
        body: body,
        size: 'lg',
        footer: [{ text: '关闭', class: 'btn-ghost' }]
      });
      loadMore();

      function displayed() {
        return listBox.children.length;
      }

      function paint() {
        var left = Math.max(0, total - displayed());
        summary.textContent = total === 0
          ? '暂无待审核任务'
          : '共 ' + total + ' 条待审核 · 已显示 ' + displayed() + ' 条' + (left > 0 ? '，还有 ' + left + ' 条' : '');
        moreBtn.style.display = (left > 0 && !done) ? '' : 'none';
        emptyBox.style.display = total === 0 ? '' : 'none';
        if (total === 0 && !emptyBox.firstChild) {
          emptyBox.appendChild(UI.emptyState({
            icon: 'check', title: '已全部审核完成', desc: '店员新提交的任务返图会出现在这里。'
          }));
        }
      }

      function loadMore() {
        if (loading || done) return;
        loading = true;
        moreBtn.disabled = true;
        moreBtn.textContent = '加载中…';
        fetchPage(page + 1);
      }

      function fetchPage(p) {
        api.adminTaskApprovals({ page: p, pageSize: pageSize }).then(function (res) {
          page = res.page || p;
          total = Number(res.total) || 0;
          var list = res.list || [];
          var fresh = 0;
          list.forEach(function (r) {
            if (seen[r.id]) return;
            seen[r.id] = true;
            fresh++;
            listBox.appendChild(reviewCard(r));
          });
          var pages = Number(res.totalPages) || 1;
          var reachedEnd = page >= pages || !list.length || displayed() >= total;
          if (!fresh && !reachedEnd && page < pages) { fetchPage(page + 1); return; }
          done = reachedEnd;
          loading = false;
          moreBtn.disabled = false;
          moreBtn.textContent = '加载更多';
          paint();
        }).catch(function (e) {
          loading = false;
          done = false;
          moreBtn.disabled = false;
          moreBtn.textContent = '重试加载';
          moreBtn.style.display = '';
          summary.textContent = '加载失败：' + e.message;
          UI.toast(e.message, 'error');
        });
      }

      function removeCard(card) {
        if (card && card.parentNode) card.parentNode.removeChild(card);
        total = Math.max(0, total - 1);
        page = 0;
        done = false;
        paint();
        if (total > 0 && displayed() === 0) loadMore();
      }

      function reviewCard(r) {
        var card = U.el('div', { class: 'card', style: { marginBottom: '10px' } });
        var body = U.el('div', { class: 'card-body' });
        var info = U.el('div', { style: { minWidth: '0' } });
        info.appendChild(U.el('div', {
          style: { fontSize: '15px', fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
          text: r.title
        }));
        var tags = [r.kindName || '系统任务'];
        if (r.cycleLabel) tags.push(r.cycleLabel);
        if (r.groupTitle) tags.push('分组：' + r.groupTitle);
        tags.push('期间 ' + U.fmtDate(r.periodDate));
        info.appendChild(U.el('div', {
          class: 'small muted',
          style: { marginTop: '3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
          text: tags.join(' · ')
        }));
        info.appendChild(U.el('div', {
          class: 'small muted', style: { marginTop: '3px' },
          text: '提交人 ' + (r.submitterName || '—') + ' · ' + (r.submittedAt ? U.fmtTime(r.submittedAt) : '—')
        }));
        body.appendChild(info);
        if (r.content) {
          body.appendChild(U.el('div', {
            class: 'small muted',
            style: {
              marginTop: '6px', overflow: 'hidden', display: '-webkit-box',
              WebkitLineClamp: '2', WebkitBoxOrient: 'vertical', lineHeight: '1.45'
            },
            text: r.content
          }));
        }
        if (r.images && r.images.length) body.appendChild(reviewThumbs(r));
        var ops = U.el('div', { class: 'data-row-actions', style: { justifyContent: 'flex-end', marginTop: '10px' } });
        var rejectBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '驳回' });
        rejectBtn.addEventListener('click', function () { openReject(r, card); });
        var approveBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '通过' });
        approveBtn.addEventListener('click', function () { approve(r, card, approveBtn); });
        ops.appendChild(rejectBtn);
        ops.appendChild(approveBtn);
        body.appendChild(ops);
        card.appendChild(body);
        return card;
      }

      function reviewThumbs(r) {
        var box = U.el('div', { class: 'chip-line', style: { marginTop: '8px' } });
        r.images.forEach(function (key, i) {
          var img = U.el('img', { alt: '返图', class: 'thumb-52', style: { width: '56px', height: '56px' } });
          api.getFileUrl(key).then(function (url) { if (url) img.src = url; });
          img.addEventListener('click', function () {
            api.getFileUrl(key).then(function (url) {
              if (url) UI.imageViewer({ url: url, title: r.title + ' · 返图 ' + (i + 1) });
            });
          });
          box.appendChild(img);
        });
        return box;
      }

      function approve(r, card, btn) {
        UI.btnLoading(btn, true, '提交中…');
        api.reviewTaskApproval({ id: r.id, action: 'approve' }).then(function () {
          UI.btnLoading(btn, false);
          removeCard(card);
          UI.toast('已通过，已移出待审列表', 'success');
        }).catch(function (e) {
          UI.btnLoading(btn, false);
          UI.toast(e.message, 'error');
        });
      }

      function openReject(r, card) {
        var form = U.el('form', { class: 'form-stack', onsubmit: function (e) { e.preventDefault(); } });
        form.innerHTML = '<div class="field"><label class="field-label">驳回原因 <i class="req">*</i></label>' +
          '<textarea class="textarea" name="reason" rows="3" maxlength="200" placeholder="如：返图不清晰，请重新拍摄操作台"></textarea></div>';
        UI.openModal({
          title: '驳回任务',
          subtitle: r.title,
          body: form,
          footer: [
            { text: '取消', class: 'btn-ghost' },
            {
              text: '确认驳回', class: 'btn-danger',
              onClick: function (btn, close) {
                var reason = String(new FormData(form).get('reason') || '').trim();
                if (reason.length < 2) { UI.toast('驳回请填写原因（至少 2 个字）', 'error'); return false; }
                UI.btnLoading(btn, true, '提交中…');
                api.reviewTaskApproval({ id: r.id, action: 'reject', reason: reason }).then(function (res) {
                  UI.btnLoading(btn, false);
                  close();
                  removeCard(card);
                  UI.toast(res && res.status === 'overdue' ? '已驳回；该期已过截止时间，转为逾期' : '已驳回，已移出待审列表', 'success');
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
    }

    /* ---------------- 超管：快捷添加任务 ---------------- */

    function openQuickCreate() {
      api.staffContacts().then(function (res) {
        var staff = (res.list || []).filter(function (s) { return s.id; });
        var kinds = ((state.data && state.data.taskKinds) || []).filter(function (k) { return k.enabled !== false; });
        var escHtml = function (v) {
          return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        };
        var kindOpts = kinds.map(function (k) {
          return '<option value="' + escHtml(k.id) + '"' + (k.id === 'sys' ? ' selected' : '') + '>' + escHtml(k.name) + '</option>';
        }).join('');
        if (!kindOpts) kindOpts = '<option value="sys">系统任务</option>';
        var staffOpts = staff.map(function (s) {
          return '<option value="' + escHtml(s.id) + '">' + escHtml(s.displayName || s.name) +
            (s.position ? ' · ' + escHtml(s.position) : '') + '</option>';
        }).join('');
        var wd = [[1, '周一'], [2, '周二'], [3, '周三'], [4, '周四'], [5, '周五'], [6, '周六'], [7, '周日']];
        var form = U.el('form', { class: 'form-stack', onsubmit: function (e) { e.preventDefault(); } });
        form.innerHTML =
          '<div class="field"><label class="field-label">任务标题 <i class="req">*</i></label>' +
          '<input class="input" name="title" maxlength="60" placeholder="如：晚班闭店清洁"></div>' +
          '<div class="field"><label class="field-label">具体内容 <i class="req">*</i></label>' +
          '<textarea class="textarea" name="content" rows="3" maxlength="2000" placeholder="写清完成标准与注意事项；每行一条会展示为一道必检题"></textarea></div>' +
          '<div class="field"><label class="field-label">类型</label>' +
          '<select class="select" name="kindId">' + kindOpts + '</select></div>' +
          '<div class="field"><label class="field-label">循环方式 <i class="req">*</i></label>' +
          '<select class="select" name="cycle">' +
          '<option value="once">一次性</option><option value="daily" selected>日循环</option>' +
          '<option value="weekly">周循环</option><option value="monthly">月循环</option></select></div>' +
          '<div class="field" data-weekly style="display:none"><label class="field-label">星期几（可多选） <i class="req">*</i></label>' +
          '<div style="display:flex;flex-wrap:wrap;gap:8px 12px;">' + wd.map(function (w) {
            return '<label style="font-weight:400;"><input type="checkbox" name="wd" value="' + w[0] + '"> ' + w[1] + '</label>';
          }).join('') + '</div></div>' +
          '<div class="field" data-monthly style="display:none"><label class="field-label">每月几号 <i class="req">*</i></label>' +
          '<select class="select" name="monthDay">' + (function () {
            var out = '';
            for (var i = 1; i <= 31; i++) out += '<option value="' + i + '">' + i + ' 号</option>';
            return out;
          })() + '</select></div>' +
          '<div class="field"><label class="field-label">生效日期 <i class="req">*</i></label>' +
          '<div style="display:flex;gap:8px;align-items:center;">' +
          '<input class="input" type="date" name="startDate" value="' + U.today() + '">' +
          '<span class="small muted">至</span>' +
          '<input class="input" type="date" name="endDate"></div>' +
          '<div class="hint">结束日期留空表示长期有效。</div></div>' +
          '<div class="field"><label class="field-label">发布与截止时间 <i class="req">*</i></label>' +
          '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">' +
          '<input class="input" type="time" name="publishTime" value="00:00" style="max-width:120px">' +
          '<span class="small muted">发布</span>' +
          '<input class="input" type="time" name="deadlineTime" value="23:59" style="max-width:120px">' +
          '<span class="small muted">截止</span></div></div>' +
          '<div class="field"><label class="field-label">执行人</label>' +
          '<select class="select" name="assigneeId"><option value="">公共任务（全店可见）</option>' + staffOpts + '</select></div>' +
          '<div class="field"><label class="field-label">完成方式</label>' +
          '<select class="select" name="completionMode">' +
          '<option value="upload">上传附件完成（需上传返图）</option>' +
          '<option value="confirm">点击完成（员工点击即可完成）</option></select></div>' +
          '<div class="field"><label class="field-label">关联链接（可选）</label>' +
          '<input class="input" name="linkUrl" maxlength="500" placeholder="https://…">' +
          '<div class="hint">员工任务卡片会在完成按钮旁显示「关联链接」按钮。</div></div>';

        var sampleKeys = [];
        var sampleField = U.el('div', { class: 'field' });
        sampleField.appendChild(U.el('span', { class: 'field-label', text: '拍摄示例图' }));
        sampleField.appendChild(U.el('div', { class: 'hint', text: '供员工参考，不参与完成判定；支持 JPG / PNG / WEBP，最多 3 张。' }));
        var sampleRow = U.el('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' } });
        var sampleInput = U.el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true, style: { display: 'none' } });
        var sampleAdd = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: UI.icon('upload', 15) + '<span>添加示例图</span>' });
        sampleAdd.addEventListener('click', function () { sampleInput.click(); });
        sampleField.appendChild(sampleAdd);
        sampleField.appendChild(sampleInput);
        sampleField.appendChild(sampleRow);
        function paintSamples() {
          sampleRow.innerHTML = '';
          sampleKeys.forEach(function (key, i) {
            var cell = U.el('div', { style: { position: 'relative', width: '54px' } });
            var img = U.el('img', { alt: '示例图', style: { width: '54px', height: '54px', objectFit: 'cover', borderRadius: '6px', border: '1px solid var(--line)' } });
            api.getFileUrl(key).then(function (url) { if (url) img.src = url; });
            var del = U.el('button', {
              type: 'button', text: '×',
              style: { position: 'absolute', top: '-6px', right: '-6px', width: '18px', height: '18px', padding: '0', borderRadius: '50%', border: '1px solid var(--line)', background: '#fff', color: 'var(--danger)', fontSize: '12px', lineHeight: '16px', cursor: 'pointer' }
            });
            del.addEventListener('click', function () { sampleKeys.splice(i, 1); paintSamples(); });
            cell.appendChild(img);
            cell.appendChild(del);
            sampleRow.appendChild(cell);
          });
          sampleAdd.disabled = sampleKeys.length >= 3;
        }
        sampleInput.addEventListener('change', function () {
          var files = Array.prototype.slice.call(sampleInput.files || []);
          sampleInput.value = '';
          var chain = Promise.resolve();
          files.forEach(function (file) {
            chain = chain.then(function () {
              if (sampleKeys.length >= 3) return null;
              var ext = String(file.name || '').split('.').pop().toLowerCase();
              if (['jpg', 'jpeg', 'png', 'webp'].indexOf(ext) < 0) { UI.toast('示例图仅支持 JPG / PNG / WEBP', 'error'); return null; }
              if (file.size > 10 * 1024 * 1024) { UI.toast('示例图单张不能超过 10MB', 'error'); return null; }
              return api.uploadFile(file, 'photo', 'task').then(function (r) {
                if (r && r.key && sampleKeys.indexOf(r.key) < 0) sampleKeys.push(r.key);
                paintSamples();
              }).catch(function (e) { UI.toast(e.message, 'error'); });
            });
          });
          chain.then(paintSamples);
        });
        paintSamples();
        form.appendChild(sampleField);
        form.appendChild(U.el('p', {
          class: 'hint',
          text: '已支持：标题、内容、类型、循环与生效日期、发布/截止时间、执行人或公共任务、完成方式、示例图。分组母/子任务、门店范围、启停状态请到后台「任务管理」设置。'
        }));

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
          title: '添加任务',
          body: form,
          footer: [
            { text: '取消', class: 'btn-ghost' },
            {
              text: '创建任务', class: 'btn-primary',
              onClick: function (btn, close) {
                var fd = new FormData(form);
                var cycle = fd.get('cycle');
                var weekdays = Array.prototype.slice.call(form.querySelectorAll('[name=wd]'))
                  .filter(function (x) { return x.checked; })
                  .map(function (x) { return parseInt(x.value, 10); });
                var payload = {
                  title: String(fd.get('title') || '').trim(),
                  content: String(fd.get('content') || '').trim(),
                  kindId: String(fd.get('kindId') || 'sys'),
                  cycle: cycle,
                  weekdays: weekdays,
                  monthDay: parseInt(fd.get('monthDay'), 10) || 0,
                  startDate: fd.get('startDate'),
                  endDate: fd.get('endDate') || '',
                  publishTime: fd.get('publishTime') || '00:00',
                  deadlineTime: fd.get('deadlineTime') || '23:59',
                  assigneeId: String(fd.get('assigneeId') || ''),
                  completionMode: fd.get('completionMode') || 'upload',
                  linkUrl: String(fd.get('linkUrl') || '').trim(),
                  sampleImages: sampleKeys.slice(0, 3)
                };
                if (payload.title.length < 2) { UI.toast('任务标题至少 2 个字', 'error'); return false; }
                if (payload.content.length < 2) { UI.toast('请填写任务具体内容', 'error'); return false; }
                if (payload.linkUrl && !/^https?:\/\//i.test(payload.linkUrl)) { UI.toast('关联链接必须以 http:// 或 https:// 开头', 'error'); return false; }
                if (!payload.startDate) { UI.toast('请选择生效开始日期', 'error'); return false; }
                if (payload.deadlineTime <= payload.publishTime) { UI.toast('截止时间必须晚于发布时间（同一天内）', 'error'); return false; }
                if (cycle === 'weekly' && !weekdays.length) { UI.toast('周循环请至少选择一个星期', 'error'); return false; }
                if (cycle === 'monthly' && !payload.monthDay) { UI.toast('月循环请选择每月几号', 'error'); return false; }
                UI.btnLoading(btn, true, '创建中…');
                api.quickCreateTask(payload).then(function () {
                  UI.btnLoading(btn, false);
                  close();
                  UI.toast('任务已创建', 'success');
                  load();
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

    /* ---------------- 超管/店长：就地分配 ---------------- */

    function openAssign(t) {
      openAssigneeDialog({
        title: '分配任务',
        subject: '任务：' + t.title + ' · ' + U.fmtDate(t.periodDate) + ' · 当前：未分配',
        currentId: '',
        hint: '分配后仅被分配的员工可见并可完成；员工端不能修改分配，如需调整请到管理后台操作。',
        actionText: '确认分配',
        params: { id: t.id }
      });
    }

    /* 题库任务：按子分类分配 / 整体分配 */
    function openChecklistAssign(t) {
      Promise.all([
        api.taskCheckAssignInfo({ id: t.id }),
        api.staffContacts()
      ]).then(function (arr) {
        var info = arr[0] || {};
        var staffList = (arr[1] && arr[1].list) || [];
        if (info.locked) { UI.toast('该任务已提交或已完成，不能修改分配', 'error'); return; }
        if (!staffList.length) { UI.toast('没有可分配的员工', 'error'); return; }

        var body = U.el('div');
        body.appendChild(U.el('p', {
          class: 'small muted', style: { margin: '0 0 10px' },
          text: '任务：' + ((info.instance && info.instance.title) || t.title) + ' · ' + U.fmtDate((info.instance && info.instance.periodDate) || t.periodDate)
        }));

        if (info.scope === 'all') {
          body.appendChild(U.el('p', {
            class: 'hint',
            text: '全员任务：所有在职员工都需要完成全部子分类，不能拆分给个人；员工端按全员任务整体执行。'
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
                  exitDetail();
                  load();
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

    function openAssigneeDialog(o) {
      api.staffContacts().then(function (res) {
        var candidates = (res.list || []).filter(function (s) { return s.id !== o.currentId; });
        if (!candidates.length) {
          UI.toast('没有可指派的其他在职员工', 'error');
          return;
        }
        var select = U.el('select', { class: 'input' });
        select.appendChild(U.el('option', { value: '', text: '请选择指派人' }));
        candidates.forEach(function (s) {
          select.appendChild(U.el('option', {
            value: s.id,
            text: (s.displayName || s.name) + (s.position ? ' · ' + s.position : '')
          }));
        });
        var body = U.el('div');
        body.appendChild(U.el('p', {
          class: 'small muted', style: { margin: '0 0 10px' },
          text: o.subject
        }));
        body.appendChild(U.el('div', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: '指派给' }),
          select
        ]));
        body.appendChild(U.el('p', { class: 'hint', text: o.hint }));
        UI.openModal({
          title: o.title,
          body: body,
          footer: [
            { text: '取消', class: 'btn-ghost' },
            {
              text: o.actionText, class: 'btn-primary',
              onClick: function (btn, close) {
                if (!select.value) { UI.toast('请选择指派人', 'error'); return false; }
                var target = candidates.filter(function (s) { return s.id === select.value; })[0];
                var payload = { assigneeId: select.value };
                Object.keys(o.params).forEach(function (k) { payload[k] = o.params[k]; });
                UI.btnLoading(btn, true, '提交中…');
                api.assignTask(payload).then(function () {
                  UI.btnLoading(btn, false);
                  close();
                  UI.toast('已分配给 ' + ((target && (target.displayName || target.name)) || '新执行人'), 'success');
                  exitDetail();
                  load();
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
  };
})();
