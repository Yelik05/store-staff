/* 员工端 — 诊断周报（塔塔运营通只读同步） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  var LEVEL_CLS = { GREEN: 'success', YELLOW: 'warn', RED: 'danger', BLUE: 'info' };

  window.Pages['ops-report'] = function () {
    var state = { list: [], idx: 0, loading: true, error: '', migrationRequired: false, updatedAt: null };
    var main = Layout.staffShell({ title: '诊断周报', active: 'profile' }, UI.skeleton(3));

    api.opsReportList().then(function (res) {
      res = res || {};
      state.list = res.list || [];
      state.updatedAt = res.updatedAt || null;
      state.migrationRequired = !!res.migrationRequired;
      state.loading = false;
      paint();
    }).catch(function (e) {
      state.loading = false;
      state.error = e.message || '加载失败';
      paint();
    });

    function paint() {
      main.innerHTML = '';
      main.appendChild(renderHeader());
      if (state.error) {
        main.appendChild(UI.errorState({ message: state.error, onRetry: function () { location.reload(); } }));
        return;
      }
      if (state.migrationRequired) {
        main.appendChild(migrationCard());
        return;
      }
      if (state.loading) {
        main.appendChild(UI.skeleton(3));
        return;
      }
      if (!state.list.length) {
        main.appendChild(UI.emptyState({
          icon: 'file',
          title: '暂无诊断周报',
          desc: '运营通生成诊断周期后会自动同步到这里，请稍后再查看。'
        }));
        return;
      }
      if (state.idx >= state.list.length) state.idx = 0;
      main.appendChild(renderWeekTabs());
      main.appendChild(renderPager());
      main.appendChild(renderReport(state.list[state.idx]));
    }

    function renderHeader() {
      var head = U.el('div', { class: 'page-head' }, [
        U.el('p', { text: '门店诊断评分与等级由运营通按周期生成，本页只读展示，可按周切换查看。' }),
        U.el('div', { class: 'page-actions' }, [
          U.el('a', { class: 'btn btn-ghost btn-sm', href: 'ops.html', text: '运营通待办任务' })
        ])
      ]);
      return head;
    }

    function renderWeekTabs() {
      var tabs = U.el('div', { class: 'tabs', style: { padding: '0 12px', marginBottom: '10px' } });
      state.list.forEach(function (r, i) {
        tabs.appendChild(U.el('button', {
          class: 'tab' + (i === state.idx ? ' active' : ''),
          type: 'button',
          text: periodLabel(r),
          onclick: function () {
            state.idx = i;
            paint();
          }
        }));
      });
      return tabs;
    }

    function renderPager() {
      var bar = U.el('div', {
        style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '10px' }
      });
      var older = U.el('button', {
        class: 'btn btn-ghost btn-sm',
        type: 'button',
        text: '上一周',
        disabled: state.idx >= state.list.length - 1
      });
      older.addEventListener('click', function () {
        if (state.idx >= state.list.length - 1) return;
        state.idx += 1;
        paint();
      });
      var newer = U.el('button', {
        class: 'btn btn-ghost btn-sm',
        type: 'button',
        text: '下一周',
        disabled: state.idx <= 0
      });
      newer.addEventListener('click', function () {
        if (state.idx <= 0) return;
        state.idx -= 1;
        paint();
      });
      bar.appendChild(older);
      bar.appendChild(U.el('span', {
        class: 'small muted',
        text: state.updatedAt ? '更新于 ' + U.fmtTime(state.updatedAt) : ''
      }));
      bar.appendChild(newer);
      return bar;
    }

    function renderReport(r) {
      if (!r) return U.el('div');
      var card = U.el('div', { class: 'card' });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '门店诊断 · ' + periodLabel(r) }),
        UI.badge(r.levelLabel || '未评级', LEVEL_CLS[String(r.level || '').toUpperCase()] || 'muted')
      ]));

      var body = U.el('div', { class: 'card-body' });
      body.appendChild(U.el('div', { style: { display: 'flex', alignItems: 'baseline', gap: '8px' } }, [
        U.el('strong', {
          style: { fontSize: '34px', lineHeight: '1', color: 'var(--brand)' },
          text: r.score === null || r.score === undefined ? '—' : String(r.score)
        }),
        U.el('span', { class: 'small muted', text: '分' })
      ]));
      body.appendChild(U.el('p', {
        class: 'small muted',
        style: { margin: '8px 0 0' },
        text: '诊断周期 ' + U.fmtDate(r.periodStart) + ' ~ ' + U.fmtDate(r.periodEnd)
          + (r.updatedAt ? ' · 更新于 ' + U.fmtTime(r.updatedAt) : '')
      }));

      var report = r.report || {};
      var dims = dimensionRows(report.dimensions || report.indicators);
      if (dims.length) {
        var list = U.el('div', { class: 'info-list', style: { marginTop: '10px' } });
        dims.forEach(function (d) {
          list.appendChild(U.el('div', { class: 'info-row' }, [
            U.el('span', { class: 'info-label', text: d.name }),
            U.el('span', {
              class: 'info-value',
              text: d.score === null || d.score === undefined || d.score === '' ? '—' : String(d.score)
            })
          ]));
        });
        body.appendChild(list);
      }

      appendText(body, '诊断结论', report.conclusion || report.summary);
      appendText(body, '改进建议', report.suggestions);

      card.appendChild(body);
      return card;
    }

    function periodLabel(r) {
      var s = U.fmtDate(r.periodStart);
      var e = U.fmtDate(r.periodEnd);
      if (!s || s === '—') return '未命名周期';
      return s.slice(5) + ' ~ ' + (e && e !== '—' ? e.slice(5) : s.slice(5));
    }

    function appendText(body, title, value) {
      if (value === null || value === undefined || value === '') return;
      var text = Array.isArray(value) ? value.map(function (x) {
        return typeof x === 'string' ? x : JSON.stringify(x);
      }).join('\n') : String(value);
      if (!text) return;
      body.appendChild(U.el('div', { class: 'small', style: { marginTop: '12px', fontWeight: '600' }, text: title }));
      body.appendChild(U.el('div', {
        class: 'small muted',
        style: { marginTop: '4px', whiteSpace: 'pre-wrap', lineHeight: '1.6' },
        text: text
      }));
    }

    /* 维度兼容数组 / 对象两种结构，只读取名称与分值 */
    function dimensionRows(dims) {
      var rows = [];
      if (Array.isArray(dims)) {
        dims.forEach(function (d) {
          if (typeof d === 'string') {
            rows.push({ name: d, score: null });
          } else if (d && typeof d === 'object') {
            rows.push({
              name: d.name || d.dimensionName || d.title || d.dimension || '维度',
              score: d.score !== undefined ? d.score : (d.value !== undefined ? d.value : null)
            });
          }
        });
      } else if (dims && typeof dims === 'object') {
        Object.keys(dims).forEach(function (k) {
          var v = dims[k];
          if (v && typeof v === 'object') {
            rows.push({
              name: v.name || k,
              score: v.score !== undefined ? v.score : (v.value !== undefined ? v.value : null)
            });
          } else {
            rows.push({ name: k, score: v });
          }
        });
      }
      return rows;
    }

    function migrationCard() {
      var card = U.el('div', { class: 'card' });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '需要完成数据库迁移' })
      ]));
      card.appendChild(U.el('div', { class: 'card-body' }, [
        U.el('p', {
          class: 'small muted',
          style: { margin: 0 },
          text: '诊断周报数据表尚未创建，请先执行 web/migrations/20261207_ops_reminder_diagnostic.sql，再刷新本页。'
        })
      ]));
      return card;
    }
  };
})();
