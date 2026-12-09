/* 管理端 — 出餐记录 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['admin-meals'] = function (ctx) {
    ctx = ctx || {};
    var state = {
      date: U.today(),
      status: 'all',
      keyword: '',
      page: 1,
      pageSize: 20,
      total: 0,
      summary: {}
    };
    var content = U.el('div');
    content.appendChild(U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '出餐流水。出餐取餐播报已统一到「播报设置」，由常驻播报页面按取餐号与餐品播放。' })
    ]));

    var bodyBox = U.el('div');
    content.appendChild(bodyBox);
    Layout.adminShell({ title: '出餐记录', active: 'admin-meals' }, content);

    renderMeals();

    function renderMeals() {
      bodyBox.innerHTML = '';
      var card = U.el('div', { class: 'card' });
      var toolbar = U.el('div', { class: 'toolbar' });
      var dateInput = U.el('input', { class: 'input', type: 'date', value: state.date, style: { width: '150px' } });
      dateInput.addEventListener('change', function () { state.date = this.value; state.page = 1; loadMeals(); });
      toolbar.appendChild(dateInput);

      var statusSel = U.el('select', { class: 'select' });
      [['all', '全部'], ['done', '已出餐'], ['pending', '待出餐'], ['delayed', '延迟'], ['cancelled', '已取消']].forEach(function (o) {
        statusSel.appendChild(U.el('option', { value: o[0], text: o[1], selected: state.status === o[0] }));
      });
      statusSel.addEventListener('change', function () { state.status = this.value; state.page = 1; loadMeals(); });
      toolbar.appendChild(statusSel);

      var search = U.el('input', { class: 'input', type: 'search', placeholder: '取餐号 / 订单号', value: state.keyword, style: { width: '220px' } });
      search.addEventListener('input', U.debounce(function () { state.keyword = this.value.trim(); state.page = 1; loadMeals(); }, 300));
      toolbar.appendChild(search);

      toolbar.appendChild(U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: UI.icon('refresh', 15) + '<span>刷新</span>', onclick: function () { loadMeals(); } }));
      toolbar.appendChild(U.el('span', { class: 'spacer' }));
      var summary = U.el('span', { class: 'muted small' });
      toolbar.appendChild(summary);
      card.appendChild(toolbar);

      var listBox = U.el('div');
      card.appendChild(listBox);
      bodyBox.appendChild(card);

      loadMeals();

      function loadMeals() {
        listBox.innerHTML = '';
        listBox.appendChild(U.el('div', { class: 'card-body' }, [UI.skeleton(3)]));
        api.orderMeals({ date: state.date, status: state.status, keyword: state.keyword, page: state.page, pageSize: state.pageSize }).then(function (res) {
          state.total = res.total || 0;
          state.summary = res.summary || {};
          summary.textContent = '共 ' + state.total + ' 条 · 已出餐 ' + (state.summary.done || 0) + ' · 待出餐 ' + (state.summary.pending || 0);
          paintMeals(listBox, res.list || []);
        }).catch(function (e) {
          listBox.innerHTML = '';
          listBox.appendChild(UI.errorState({ message: e.message, onRetry: loadMeals }));
        });
      }
    }

    function paintMeals(listBox, rows) {
      listBox.innerHTML = '';
      if (!rows.length) {
        listBox.appendChild(UI.emptyState({ icon: 'clock', title: '暂无出餐记录', desc: '请确认后台「订单同步」已启用，或切换日期查看历史数据。' }));
        return;
      }
      var wrap = U.el('div', { class: 'table-wrap' });
      var table = U.el('table', { class: 'data-table', style: { minWidth: '900px' } });
      table.innerHTML = '<thead><tr><th>出餐时间</th><th>取餐号</th><th>订单号</th><th>平台</th><th>状态</th><th>操作来源</th><th>预计出餐</th></tr></thead>';
      var tbody = U.el('tbody');
      rows.forEach(function (m) {
        var tr = U.el('tr');
        tr.appendChild(U.el('td', { class: 'small', text: U.fmtTime(m.mealTime || m.syncedAt) || '—' }));
        tr.appendChild(U.el('td', {}, [U.el('span', { class: 'strong', text: m.pickUpNo || (m.daySn ? String(m.daySn) : '—') })]));
        tr.appendChild(U.el('td', { class: 'small' }, [
          U.el('a', { href: 'admin-order-detail.html?orderId=' + encodeURIComponent(m.orderId) + '&date=' + encodeURIComponent(state.date), text: m.orderId || '—' })
        ]));
        tr.appendChild(U.el('td', { text: m.platformName }));
        tr.appendChild(U.el('td', {}, [UI.badge(m.mealStatusName, mealTone(m.mealStatus))]));
        tr.appendChild(U.el('td', { class: 'small', text: [m.operate, m.mealSource].filter(Boolean).join(' / ') || '—' }));
        tr.appendChild(U.el('td', { class: 'small', text: U.fmtTime(m.predictMealTime) || '—' }));
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      wrap.appendChild(table);
      listBox.appendChild(wrap);
      if (state.total > state.pageSize) {
        listBox.appendChild(UI.pagination({
          page: state.page, pageSize: state.pageSize, total: state.total,
          onChange: function (p) { state.page = p; loadMeals(); }
        }));
      }
    }

    function mealTone(s) {
      if (s === 2 || s === 4) return 'success';
      if (s === 3) return 'muted';
      return 'warn';
    }
  };
})();
