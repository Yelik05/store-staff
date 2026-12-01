/* 员工端 — 月底盘点：导入物料、录入数量与到期时间、导出盘点单 */
(function () {
  'use strict';

  window.InventoryView = { mount: mount };

  function mount(root) {
    var state = {
      month: monthFromUrl() || currentMonth(),
      sheetId: '',
      items: [],
      search: '',
      dirty: false,
      loading: true,
      error: ''
    };
    load();
    function currentMonth() {
      var d = new Date();
      return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
    }

    function monthFromUrl() {
      var m = /[?&]month=(\d{4}-\d{2})/.exec(location.search);
      return m ? m[1] : '';
    }

    function load() {
      state.loading = true;
      state.error = '';
      paint();
      api.inventoryGet({ month: state.month }).then(function (res) {
        state.sheetId = res.id || '';
        state.items = (res.items || []).slice();
        state.dirty = false;
        state.loading = false;
        paint();
      }).catch(function (e) {
        state.loading = false;
        state.error = e.message || '加载失败';
        paint();
      });
    }

    function paint() {
      root.innerHTML = '';
      var card = U.el('div', { class: 'card', style: { marginBottom: '12px' } });
      var head = U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '月底盘点' }),
        U.el('span', { class: 'small muted', text: state.dirty ? '有未保存修改' : (state.sheetId ? '已保存' : '未建立') })
      ]);
      card.appendChild(head);
      var body = U.el('div', { class: 'card-body' });

      var monthRow = U.el('div', { class: 'inv-toolbar' });
      var monthInput = U.el('input', { class: 'input', type: 'month', style: { width: '150px' }, value: state.month });
      monthInput.addEventListener('change', function () {
        var next = monthInput.value || currentMonth();
        if (state.dirty) {
          UI.confirm({ title: '切换月份', message: '当前盘点单有未保存修改，切换后将丢失，是否继续？', confirmText: '继续切换' }).then(function (ok) {
            if (ok) { state.month = next; load(); }
            else monthInput.value = state.month;
          });
          return;
        }
        state.month = next;
        load();
      });
      monthRow.appendChild(monthInput);

      var fileInput = U.el('input', { type: 'file', accept: '.xlsx,.csv', style: { display: 'none' } });
      var importBtn = U.el('label', { class: 'btn btn-ghost btn-sm', style: { cursor: 'pointer', margin: 0 } }, [
        U.el('span', { text: '导入盘点表' }), fileInput
      ]);
      fileInput.addEventListener('change', function () {
        var f = this.files && this.files[0];
        if (!f) return;
        UI.toast('正在导入…');
        api.uploadFile(f, 'inventory', 'inventory').then(function (res) {
          return api.inventoryImport({ key: res.key });
        }).then(function (res) {
          state.items = (res.items || []).slice();
          state.dirty = true;
          paint();
          UI.toast('已导入 ' + res.count + ' 项物料，请补充数量与到期时间', 'success');
        }).catch(function (e) {
          UI.toast(e.message || '导入失败', 'error');
        }).then(function () { fileInput.value = ''; });
      });
      monthRow.appendChild(importBtn);

      var addBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '添加物料' });
      addBtn.addEventListener('click', function () {
        state.items.push({ category: '', name: '', spec: '', unit: '', qty: '', expiry1: '', expiry2: '', locked: 0 });
        state.dirty = true;
        paint();
      });
      monthRow.appendChild(addBtn);

      var saveBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '保存盘点单' });
      saveBtn.addEventListener('click', function () {
        if (!state.items.length) { UI.toast('请先导入或添加物料', 'error'); return; }
        UI.btnLoading(saveBtn, true, '保存中…');
        api.inventorySave({ month: state.month, items: state.items }).then(function (res) {
          UI.btnLoading(saveBtn, false);
          state.sheetId = res.id;
          state.items = (res.items || []).slice();
          state.dirty = false;
          location.href = 'inventory-preview.html?month=' + encodeURIComponent(state.month);
        }).catch(function (e) {
          UI.btnLoading(saveBtn, false);
          UI.toast(e.message || '保存失败', 'error');
        });
      });
      monthRow.appendChild(saveBtn);

      var previewBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '盘点预览' });
      previewBtn.addEventListener('click', function () {
        if (state.dirty) { UI.toast('请先保存盘点单再预览', 'error'); return; }
        location.href = 'inventory-preview.html?month=' + encodeURIComponent(state.month);
      });
      monthRow.appendChild(previewBtn);

      var exportBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '导出 Excel' });
      exportBtn.addEventListener('click', function () {
        if (state.dirty) { UI.toast('请先保存盘点单再导出', 'error'); return; }
        if (!state.sheetId) { UI.toast('当前月份还没有盘点单', 'error'); return; }
        window.location.href = 'inventory-export.php?id=' + encodeURIComponent(state.sheetId);
      });
      monthRow.appendChild(exportBtn);
      body.appendChild(monthRow);

      var tip = U.el('p', {
        class: 'hint',
        style: { margin: '8px 0 0' },
        text: '支持导入 .xlsx / .csv（需包含货品名、规格，可选最小单位、数量、首批/第二批到期时间）；本页只显示并保存你本人录入的明细，其他人提交的内容不会互相覆盖。'
      });
      body.appendChild(tip);
      card.appendChild(body);
      root.appendChild(card);

      if (state.loading) {
        root.appendChild(U.el('div', { class: 'card' }, [U.el('div', { class: 'card-body', text: '加载中…' })]));
        return;
      }
      if (state.error) {
        root.appendChild(UI.errorState({ message: state.error, onRetry: load }));
        return;
      }
      if (!state.items.length) {
        root.appendChild(UI.emptyState({
          icon: 'clipboard',
          title: '本月你还没有盘点明细',
          desc: '点击「导入盘点表」上传物料清单，或手动「添加物料」开始盘点；保存后可在盘点预览查看全员汇总。'
        }));
        return;
      }

      var listCard = U.el('div', { class: 'card' });
      var countEl = U.el('span', { class: 'small muted' });
      listCard.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: state.month.replace('-', ' 年 ') + ' 月盘点' }),
        countEl
      ]));
      var searchBox = U.el('div', { class: 'inv-search-wrap' }, [
        U.el('input', { class: 'input inv-search', type: 'search', placeholder: '搜索货品名', value: state.search })
      ]);
      listCard.appendChild(searchBox);
      var listBody = U.el('div');
      listCard.appendChild(listBody);
      root.appendChild(listCard);

      var searchInput = searchBox.querySelector('input');
      searchInput.addEventListener('input', function () {
        state.search = searchInput.value.trim();
        renderList();
      });
      renderList();

      function renderList() {
        listBody.innerHTML = '';
        var kw = state.search.toLowerCase();
        var visible = [];
        state.items.forEach(function (it, idx) {
          if (kw && String(it.name || '').toLowerCase().indexOf(kw) < 0) return;
          visible.push({ item: it, index: idx });
        });
        var groups = [];
        var map = {};
        visible.forEach(function (r) {
          var cat = r.item.category || '未分类';
          if (!map[cat]) { map[cat] = { name: cat, rows: [] }; groups.push(map[cat]); }
          map[cat].rows.push(r);
        });
        countEl.textContent = (kw ? '匹配 ' + visible.length + ' 项' : '共 ' + state.items.length + ' 项') + ' · ' + groups.length + ' 类';
        if (!visible.length) {
          listBody.appendChild(U.el('div', { class: 'inv-empty', text: '没有匹配「' + state.search + '」的货品' }));
          return;
        }
        groups.forEach(function (g) {
          listBody.appendChild(U.el('div', { class: 'inv-group', text: g.name + ' · ' + g.rows.length + ' 项' }));
          g.rows.forEach(function (r) {
            listBody.appendChild(itemRow(r.item, r.index));
          });
        });
      }
    }

    function isExpiringThisMonth(it) {
      return [it.expiry1, it.expiry2].some(function (v) {
        var s = isoDate(v);
        return !!s && s.slice(0, 7) === state.month;
      });
    }

    function isoDate(value) {
      var s = String(value || '').trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
      var m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(s);
      if (!m) return '';
      return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    }

    function itemRow(it, index) {
      var expiring = isExpiringThisMonth(it);
      var wrap = U.el('div', { class: 'inv-row' + (expiring ? ' is-expiring' : '') });
      var locked = Number(it.locked || 0) === 1;
      function field(label, key, placeholder, opts) {
        opts = opts || {};
        var input = U.el('input', {
          class: 'input ' + (opts.cls || ''),
          type: opts.date ? 'date' : 'text',
          placeholder: placeholder || '',
          value: opts.date ? isoDate(it[key]) : (it[key] || '')
        });
        if (opts.locked) {
          input.readOnly = true;
          input.classList.add('is-readonly');
        }
        input.addEventListener('input', function () {
          it[key] = input.value;
          state.dirty = true;
          updateDirty();
        });
        var box = U.el('label', { class: 'inv-field' + (opts.wide ? ' inv-field-wide' : '') }, [
          U.el('span', { class: 'inv-label', text: label }),
          input
        ]);
        if (opts.badge && expiring) box.appendChild(U.el('span', { class: 'inv-exp-badge', text: '当月到期' }));
        return box;
      }
      wrap.appendChild(field('货品名', 'name', '必填', { locked: locked, cls: 'inv-name', badge: true, wide: true }));
      wrap.appendChild(field('规格', 'spec', '如 500个*6袋/件', { locked: locked, wide: true }));
      wrap.appendChild(field('单位', 'unit', '个/袋'));
      wrap.appendChild(field('数量', 'qty', '如 2件3包'));
      wrap.appendChild(field('首批到期', 'expiry1', '', { date: true }));
      wrap.appendChild(field('第二批到期', 'expiry2', '', { date: true }));
      wrap.appendChild(field('分类', 'category', '如 包材', { wide: true }));
      var del = U.el('button', {
        class: 'btn btn-ghost btn-sm inv-del', type: 'button', text: '删除',
        onclick: function () {
          state.items.splice(index, 1);
          state.dirty = true;
          paint();
        }
      });
      wrap.appendChild(del);
      return wrap;
    }

    function updateDirty() {
      var hint = root.querySelector('.card-head .small.muted');
      if (hint) hint.textContent = state.dirty ? '有未保存修改' : (state.sheetId ? '已保存' : '未建立');
    }
  }
  window.Pages = window.Pages || {};
  window.Pages['inventory'] = function () {
    var main = Layout.staffShell({ title: '月底盘点', active: 'tasks', back: 'profile.html' });
    var pane = U.el('div');
    main.appendChild(pane);
    window.InventoryView.mount(pane);
  };
})();
