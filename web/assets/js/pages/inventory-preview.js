/* 员工端 — 盘点预览：汇总当月全体成员提交的盘点明细（含提交人），并单独列出当月到期货品；支持切换历史月份 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  /* 门店/顾客时区固定为 Asia/Shanghai（UTC+8，无夏令时），
     避免手机系统时区不同导致“当月”落在错误的月份。 */
  var CN_TZ_OFFSET = 8 * 60 * 60 * 1000;

  function cnDate(date) {
    return new Date(date.getTime() + CN_TZ_OFFSET);
  }

  function currentMonth() {
    var d = cnDate(new Date());
    return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2);
  }

  function pad2(n) {
    return ('0' + n).slice(-2);
  }

  /* 统一把到期日归一为 YYYY-MM-DD：
     - 日期字符串按“字面日历日”解析，避免 UTC/本地时区互相换算造成月初月末偏移；
     - 纯时间戳（秒/毫秒）按浏览器本地时区换算成自然日。 */
  function isoDate(value) {
    var s = String(value == null ? '' : value).trim();
    if (!s) return '';

    if (/^\d{10}(\d{3})?$/.test(s)) {
      var ts = s.length === 10 ? Number(s) * 1000 : Number(s);
      var td = new Date(ts);
      if (!isNaN(td.getTime())) {
        var bd = cnDate(td);
        return bd.getUTCFullYear() + '-' + pad2(bd.getUTCMonth() + 1) + '-' + pad2(bd.getUTCDate());
      }
    }

    var m = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/.exec(s);
    if (!m) return '';
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    var dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return '';
    return y + '-' + pad2(mo) + '-' + pad2(d);
  }

  function monthLabel(month) {
    return month.replace('-', ' 年 ') + ' 月';
  }

  function textOf(v) {
    return String(v == null ? '' : v).trim();
  }

  window.Pages['inventory-preview'] = function (ctx) {
    var params = (ctx && ctx.params) || {};
    var month = /^\d{4}-\d{2}$/.test(params.month || '') ? params.month : currentMonth();
    var editorUrl = 'inventory.html?month=' + encodeURIComponent(month);
    var main = Layout.staffShell({ title: '盘点预览', active: 'tasks', back: editorUrl });
    var pane = U.el('div');
    main.appendChild(pane);

    var state = { loading: true, error: '', sheetId: '', items: [] };
    load();

    function load() {
      state.loading = true;
      state.error = '';
      paint();
      var ses = Auth.current() || {};
      var key = 'inventory.overview:' + (ses.accountId || ses.staffId || '') + ':' + month;
      api.cached(key, 30000, function () {
        return api.inventoryOverview({ month: month });
      }).then(function (res) {
        state.sheetId = res.id || '';
        state.items = (res.items || []).slice();
        state.loading = false;
        paint();
      }).catch(function (e) {
        state.loading = false;
        state.error = e.message || '加载失败';
        paint();
      });
    }

    function monthOf(value) {
      var s = isoDate(value);
      return s ? s.slice(0, 7) : '';
    }

    /* 「当月到期」按当前自然月统计，与所选盘点月份无关；
       首/第二批到期日任一落在该月内即计入，不区分是否已完成盘点。 */
    function isExpiring(it, monthKey) {
      var key = monthKey || currentMonth();
      return monthOf(it.expiry1) === key || monthOf(it.expiry2) === key;
    }

    function filledCount() {
      return state.items.filter(function (it) { return textOf(it.qty) !== ''; }).length;
    }

    function submitterName(it) {
      var name = textOf(it.staffName);
      if (name) return name;
      var sid = textOf(it.staffId);
      return sid || '—';
    }

    function isDone(it) {
      return textOf(it.qty) !== '';
    }

    function expiringItems(monthKey) {
      var key = monthKey || currentMonth();
      return state.items.filter(function (it) { return isExpiring(it, key); });
    }

    function paint() {
      pane.innerHTML = '';
      pane.appendChild(toolbar());
      if (state.loading) {
        pane.appendChild(UI.skeleton(3));
        return;
      }
      if (state.error) {
        pane.appendChild(UI.errorState({ message: state.error, onRetry: load }));
        return;
      }
      if (!state.items.length) {
        pane.appendChild(UI.emptyState({
          icon: 'clipboard',
          title: monthLabel(month) + '还没有盘点数据',
          desc: '成员在录入页导入物料或添加货品并保存后，这里会按单品汇总展示提交人与盘点内容。',
          actionText: '去录入盘点',
          onAction: function () { location.href = editorUrl; }
        }));
        return;
      }
      pane.appendChild(summaryCard());
      pane.appendChild(expiringCard());
      pane.appendChild(detailCard());
    }

    function toolbar() {
      var card = U.el('div', { class: 'card', style: { marginBottom: '12px' } });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: monthLabel(month) + '盘点预览' }),
        U.el('span', {
          class: 'small muted',
          text: state.loading ? '加载中…' : (state.items.length ? '已保存' : '未建立')
        })
      ]));
      var body = U.el('div', { class: 'card-body' });
      var row = U.el('div', { class: 'inv-toolbar' });

      var monthInput = U.el('input', { class: 'input', type: 'month', style: { width: '150px' }, value: month });
      monthInput.addEventListener('change', function () {
        var next = monthInput.value;
        if (!/^\d{4}-\d{2}$/.test(next) || next === month) { monthInput.value = month; return; }
        location.href = 'inventory-preview.html?month=' + encodeURIComponent(next);
      });
      row.appendChild(monthInput);

      var backBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '返回修改' });
      backBtn.addEventListener('click', function () { location.href = editorUrl; });
      row.appendChild(backBtn);

      var exportBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '导出 Excel' });
      exportBtn.addEventListener('click', function () {
        if (!state.sheetId) { UI.toast('当前月份还没有盘点单', 'error'); return; }
        window.location.href = 'inventory-export.php?id=' + encodeURIComponent(state.sheetId);
      });
      row.appendChild(exportBtn);

      body.appendChild(row);
      body.appendChild(U.el('p', {
        class: 'hint',
        style: { margin: '8px 0 0' },
        text: '汇总本月全员已保存的盘点明细；录入页只显示你本人提交的内容，修改后再次保存不会覆盖他人数据。'
      }));
      card.appendChild(body);
      return card;
    }

    function summaryCell(value, label, cls) {
      return U.el('div', { class: 'inv-summary-cell ' + (cls || '') }, [
        U.el('div', { class: 'inv-summary-value', text: String(value) }),
        U.el('div', { class: 'inv-summary-label', text: label })
      ]);
    }

    function summaryCard() {
      var total = state.items.length;
      var filled = filledCount();
      var dueMonth = currentMonth();
      var due = expiringItems(dueMonth).length;
      var card = U.el('div', { class: 'card', style: { marginBottom: '12px' } });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '盘点总览' })
      ]));
      var grid = U.el('div', { class: 'inv-summary-grid', style: { paddingTop: '12px' } });
      grid.appendChild(summaryCell(total, '物料总数', ''));
      grid.appendChild(summaryCell(filled, '已完成', ''));
      grid.appendChild(summaryCell(total - filled, '未完成', total - filled > 0 ? 'is-warn' : ''));
      grid.appendChild(summaryCell(due, '当月到期', due > 0 ? 'is-danger' : ''));
      card.appendChild(grid);
      return card;
    }

    function qtyText(it) {
      var qty = textOf(it.qty);
      if (!qty) return '数量未填';
      var unit = textOf(it.unit);
      return qty + (unit ? ' ' + unit : '');
    }

    function expiringCard() {
      var dueMonth = currentMonth();
      var list = expiringItems(dueMonth);
      var card = U.el('div', { class: 'card', style: { marginBottom: '12px' } });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '当月到期' }),
        U.el('span', { class: 'small muted', text: '共 ' + list.length + ' 项' })
      ]));
      if (!list.length) {
        card.appendChild(U.el('div', { class: 'inv-empty', text: '当月没有到期货品' }));
        return card;
      }
      list.forEach(function (it) {
        var dates = [isoDate(it.expiry1), isoDate(it.expiry2)].filter(function (s) {
          return s.slice(0, 7) === dueMonth;
        });
        var row = U.el('div', { class: 'inv-due-row' });
        row.appendChild(U.el('div', {}, [
          U.el('div', { class: 'inv-pv-name', text: textOf(it.name) || '未命名货品' }),
          U.el('div', { class: 'inv-pv-sub', text: [textOf(it.category) || '未分类', textOf(it.spec) || '无规格'].join(' · ') })
        ]));
        row.appendChild(U.el('div', { class: 'inv-pv-sub', text: qtyText(it) }));
        row.appendChild(U.el('div', { class: 'inv-pv-sub', text: dates.join(' / ') }));
        row.appendChild(U.el('span', { class: 'inv-exp-badge', text: '当月到期' }));
        card.appendChild(row);
      });
      return card;
    }

    function cell(value, label) {
      var text = textOf(value);
      return U.el('div', {
        class: 'inv-pv-cell' + (text ? '' : ' is-empty'),
        'data-label': label || '',
        text: text || '—'
      });
    }

    function detailCard() {
      var card = U.el('div', { class: 'card' });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '全部录入数据' }),
        U.el('span', { class: 'small muted', text: '共 ' + state.items.length + ' 项' })
      ]));
      var groups = [];
      var map = {};
      state.items.forEach(function (it) {
        var cat = textOf(it.category) || '未分类';
        if (!map[cat]) { map[cat] = { name: cat, rows: [] }; groups.push(map[cat]); }
        map[cat].rows.push(it);
      });
      card.appendChild(U.el('div', { class: 'inv-pv-head' }, [
        U.el('span', { text: '货品名' }),
        U.el('span', { text: '提交人' }),
        U.el('span', { text: '规格' }),
        U.el('span', { text: '单位' }),
        U.el('span', { text: '数量' }),
        U.el('span', { text: '首批到期' }),
        U.el('span', { text: '第二批到期' })
      ]));
      var units = [];
      groups.forEach(function (g) {
        units.push({ group: g.name, count: g.rows.length });
        g.rows.forEach(function (it) { units.push({ item: it }); });
      });
      var cursor = 0;
      var CHUNK = 30;
      var moreBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '加载更多' });
      var observer = null;
      moreBtn.addEventListener('click', appendMore);

      function detailRow(it) {
        var expiring = isExpiring(it);
        var done = isDone(it);
        var row = U.el('div', {
          class: 'inv-pv-row' + (done ? ' is-done' : '') + (expiring ? ' is-expiring' : '')
        });
        var nameCell = U.el('div', { class: 'inv-pv-name', 'data-label': '货品名' }, [
          U.el('span', { text: textOf(it.name) || '—' })
        ]);
        if (done) nameCell.appendChild(U.el('span', { class: 'inv-done-badge', text: '已完成' }));
        if (expiring) nameCell.appendChild(U.el('span', { class: 'inv-exp-badge', text: '当月到期' }));
        row.appendChild(nameCell);
        row.appendChild(cell(submitterName(it), '提交人'));
        row.appendChild(cell(it.spec, '规格'));
        row.appendChild(cell(it.unit, '单位'));
        row.appendChild(cell(it.qty, '数量'));
        row.appendChild(cell(isoDate(it.expiry1), '首批到期'));
        row.appendChild(cell(isoDate(it.expiry2), '第二批到期'));
        return row;
      }

      function appendMore() {
        var end = Math.min(units.length, cursor + CHUNK);
        for (; cursor < end; cursor++) {
          var u = units[cursor];
          if (u.item) card.appendChild(detailRow(u.item));
          else card.appendChild(U.el('div', { class: 'inv-group', text: u.group + ' · ' + u.count + ' 项' }));
        }
        if (moreBtn.parentNode === card) card.appendChild(moreBtn);
        if (cursor >= units.length) {
          if (moreBtn.parentNode) moreBtn.parentNode.removeChild(moreBtn);
          if (observer) { observer.disconnect(); observer = null; }
        } else if (!moreBtn.parentNode) {
          card.appendChild(moreBtn);
        }
      }

      appendMore();
      if (cursor < units.length && typeof IntersectionObserver !== 'undefined') {
        observer = new IntersectionObserver(function (entries) {
          if (entries.some(function (e) { return e.isIntersecting; })) appendMore();
        }, { rootMargin: '400px 0px' });
        observer.observe(moreBtn);
      }
      return card;
    }
  };
})();
