/* 食安档案 · 巡检：创建 / 逐项判定自动保存 / 评分与分类统计 / 整改 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function resultLabel(r) {
    return r === 'pass' ? '合格' : r === 'fail' ? '不合格' : r === 'na' ? '不适用' : '未判定';
  }
  function statusLabel(s) {
    return s === 'draft' ? '草稿' : s === 'submitted' ? '已提交' : s === 'rectifying' ? '整改中' : s === 'completed' ? '已完成' : s;
  }
  function statusClass(s) {
    return s === 'completed' ? 'green' : s === 'rectifying' ? 'amber' : s === 'submitted' ? 'blue' : 'gray';
  }

  window.Pages['food-safety-inspection'] = function () {
    var content = U.el('div');
    Layout.staffShell({ title: '门店巡检', active: 'profile' }, content);
    var main = U.el('div', { class: 'ins-wrap' });
    content.appendChild(main);

    var state = {
      config: null,
      canManage: false,
      list: [],
      month: '',
      view: 'list',
      record: null,
      zones: [],
      issues: [],
      stats: null,
      canEdit: false,
      chains: {},
      summary: null
    };

    main.appendChild(UI.skeleton(3));

    api.inspectionConfig()
      .then(function (res) {
        state.config = res || {};
        state.canManage = !!state.config.canManage;
        return loadList();
      })
      .catch(function (e) {
        main.innerHTML = '';
        main.appendChild(UI.errorState({ message: (e && e.message) || '巡检加载失败', onRetry: function () { location.reload(); } }));
      });

    function loadList() {
      state.view = 'list';
      main.innerHTML = '';
      main.appendChild(UI.skeleton(2));
      return api.inspectionList({ month: state.month }).then(function (res) {
        state.list = (res && res.list) || [];
        state.canManage = !!(res && res.canManage);
        renderList();
      });
    }

    /* ---------------- 列表 ---------------- */
    function renderList() {
      main.innerHTML = '';
      var toolbar = U.el('div', { class: 'ins-toolbar' }, [
        U.el('div', { class: 'ins-title' }, [U.el('span', { class: 'ins-dot' }), U.el('span', { text: '巡检记录' })]),
        state.canManage ? U.el('button', {
          class: 'btn btn-primary btn-sm', type: 'button', text: '发起巡检',
          onclick: renderCreate
        }) : U.el('span', { class: 'ins-muted', text: '仅店助 / 店长可发起巡检' })
      ]);
      main.appendChild(toolbar);

      var monthInput = U.el('input', { type: 'month', value: state.month });
      monthInput.addEventListener('change', function () {
        state.month = monthInput.value;
        loadList();
      });
      main.appendChild(U.el('div', { class: 'ins-toolbar', style: { marginTop: '-4px' } }, [
        U.el('span', { class: 'ins-muted', text: '按月筛选' }), monthInput
      ]));

      if (!state.list.length) {
        main.appendChild(U.el('div', { class: 'ins-empty', text: state.month ? '该月暂无巡检记录' : '还没有巡检记录，发起第一场巡检吧' }));
        return;
      }

      var wrap = U.el('div', { class: 'ins-records' });
      state.list.forEach(function (r) {
        wrap.appendChild(recordCard(r));
      });
      main.appendChild(wrap);
    }

    function recordCard(r) {
      var card = U.el('div', { class: 'ins-record' });
      var top = U.el('div', { class: 'ins-record-top' }, [
        U.el('div', {}, [
          U.el('div', { class: 'ins-record-date', text: r.date }),
          U.el('div', { class: 'ins-record-meta' }, [
            U.el('span', { class: 'ins-pill gray', text: r.cycle || '日常巡检' }),
            U.el('span', { class: 'ins-pill gray', text: '巡检人 ' + (r.inspector || '—') }),
            U.el('span', { class: 'ins-pill ' + statusClass(r.status), text: statusLabel(r.status) }),
            r.pendingIssues ? U.el('span', { class: 'ins-pill red', text: '待整改 ' + r.pendingIssues }) : null
          ])
        ]),
        U.el('div', { class: 'ins-score' + (r.score >= 90 ? ' good' : ''), style: { width: '58px', height: '58px' } }, [
          U.el('b', { text: (r.score || 0).toFixed(1) }),
          U.el('small', { text: '得分' })
        ])
      ]);
      card.appendChild(top);
      card.appendChild(U.el('div', { class: 'ins-record-nums' }, [
        U.el('div', { class: 'pass' }, [U.el('b', { text: String(r.pass) }), U.el('small', { text: '合格' })]),
        U.el('div', { class: 'fail' }, [U.el('b', { text: String(r.fail) }), U.el('small', { text: '不合格' })]),
        U.el('div', {}, [U.el('b', { text: String(r.na) }), U.el('small', { text: '不适用' })]),
        U.el('div', {}, [U.el('b', { text: String(r.pending) }), U.el('small', { text: '未判定' })])
      ]));
      card.addEventListener('click', function () { openDetail(r.id); });
      return card;
    }

    /* ---------------- 创建 ---------------- */
    function renderCreate() {
      state.view = 'create';
      main.innerHTML = '';
      main.appendChild(U.el('div', { class: 'ins-toolbar' }, [
        U.el('button', { class: 'ins-link', type: 'button', text: '← 返回列表', onclick: loadList }),
        U.el('div', { class: 'ins-title' }, [U.el('span', { class: 'ins-dot' }), U.el('span', { text: '发起巡检' })])
      ]));

      var dateInput = U.el('input', { type: 'date', value: todayStr() });
      var cycleSel = U.el('select');
      (state.config.cycleOptions || ['日常巡检']).forEach(function (c) {
        cycleSel.appendChild(U.el('option', { value: c, text: c }));
      });

      var picked = {};
      var zoneBox = U.el('div', { class: 'ins-zone-pick' });
      (state.config.zones || []).forEach(function (z) {
        var cb = U.el('input', { type: 'checkbox' });
        var label = U.el('label', {}, [cb, U.el('span', { class: 'n', text: z.name }), U.el('span', { class: 'c', text: z.itemCount + ' 项' })]);
        cb.addEventListener('change', function () {
          if (cb.checked) picked[z.id] = true; else delete picked[z.id];
          label.classList.toggle('on', cb.checked);
          refreshSubmit();
        });
        zoneBox.appendChild(label);
      });

      var info = U.el('div', { class: 'ins-note', html: '巡检人默认为当前登录员工。每完成一项会自动保存草稿；提交后不合格项自动进入「任务 · 巡检整改」。' });
      var submit = U.el('button', { class: 'btn btn-primary', type: 'button', text: '开始巡检' });
      function refreshSubmit() {
        var n = Object.keys(picked).length;
        submit.disabled = n === 0;
        submit.textContent = n ? ('开始巡检（已选 ' + n + ' 个区域）') : '请选择巡检区域';
      }
      submit.addEventListener('click', function () {
        var zoneIds = Object.keys(picked);
        if (!zoneIds.length) { UI.toast('请至少选择一个区域', 'error'); return; }
        submit.disabled = true;
        api.inspectionCreate({ date: dateInput.value, cycle: cycleSel.value, zoneIds: zoneIds })
          .then(function (res) { renderDetailData(res, true); })
          .catch(function (e) { submit.disabled = false; UI.toast((e && e.message) || '发起失败', 'error'); });
      });
      refreshSubmit();

      main.appendChild(U.el('div', { class: 'card' }, [
        U.el('div', { class: 'card-body ins-create' }, [
          U.el('div', { class: 'ins-field' }, [U.el('label', { text: '巡检日期' }), dateInput]),
          U.el('div', { class: 'ins-field' }, [U.el('label', { text: '巡检周期' }), cycleSel]),
          U.el('div', { class: 'ins-field' }, [U.el('label', { text: '巡检区域（可只选部分区域）' }), zoneBox]),
          info,
          submit
        ])
      ]));
    }

    /* ---------------- 详情 / 执行 ---------------- */
    function openDetail(id) {
      main.innerHTML = '';
      main.appendChild(UI.skeleton(3));
      api.inspectionGet({ id: id }).then(function (res) {
        renderDetailData(res, false);
      }).catch(function (e) {
        main.innerHTML = '';
        main.appendChild(UI.errorState({ message: (e && e.message) || '巡检单加载失败', onRetry: function () { openDetail(id); } }));
      });
    }

    function renderDetailData(res, fresh) {
      state.view = 'detail';
      state.record = res.record || {};
      state.zones = res.zones || [];
      state.issues = res.issues || [];
      state.stats = res.stats || {};
      state.canEdit = !!state.record.canEdit;
      state.chains = {};
      main.innerHTML = '';

      state.filter = 'all';
      main.appendChild(detailHead());
      main.appendChild(renderScoreCard());
      main.appendChild(renderDetailCard());
      main.appendChild(renderSummaryCard());
      main.appendChild(renderFilterBar());

      var zoneWrap = U.el('div', { class: 'ins-zone-wrap' });
      state.zones.forEach(function (z, idx) {
        zoneWrap.appendChild(renderZone(z, idx === 0));
      });
      main.appendChild(zoneWrap);

      if (state.canEdit) {
        main.appendChild(U.el('div', { class: 'ins-footer' }, [
          U.el('button', {
            class: 'btn btn-ghost', type: 'button', text: '删除草稿',
            onclick: function () { removeDraft(); }
          }),
          U.el('button', {
            class: 'btn btn-primary', type: 'button', id: 'insSubmitBtn', text: '提交巡检',
            onclick: submitRecord
          })
        ]));
        updateSummary();
      }
      if (fresh) UI.toast('巡检已创建，开始逐项检查');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function fmtTime(v) {
      if (!v) return '—';
      return String(v).replace('T', ' ').slice(0, 16);
    }
    function fmtScore(v) {
      return (Math.round((Number(v) || 0) * 100) / 100).toFixed(2);
    }

    /* 现场数据实时统计：判定结果与分类关联均来自当前 zones */
    function categoryMap() {
      var map = {};
      state.zones.forEach(function (z) {
        z.sections.forEach(function (sec) {
          var names = (sec.refs || []).map(function (x) { return String(x.code || '').split('-')[0]; }).filter(Boolean);
          if (!names.length) names = ['未分类'];
          sec.items.forEach(function (it) {
            names.forEach(function (nm) {
              if (!map[nm]) map[nm] = { total: 0, pass: 0, fail: 0, na: 0, pending: 0 };
              map[nm].total++;
              map[nm][it.result] = (map[nm][it.result] || 0) + 1;
            });
          });
        });
      });
      return map;
    }

    function metrics() {
      var r = state.record;
      var pass = Number(r.pass) || 0;
      var fail = Number(r.fail) || 0;
      var rate = (pass + fail) ? pass * 100 / (pass + fail) : 0;
      var cats = categoryMap();
      var nonPass = 0, nonFail = 0, sFail = 0;
      Object.keys(cats).forEach(function (nm) {
        if (nm.indexOf('S项') === 0) sFail += cats[nm].fail;
        else { nonPass += cats[nm].pass; nonFail += cats[nm].fail; }
      });
      var nonScore = (nonPass + nonFail) ? nonPass * 100 / (nonPass + nonFail) : (Number(r.score) || 0);
      return {
        score: Number(r.score) || 0, rate: rate, nonScore: nonScore, sFail: sFail,
        pass: pass, fail: fail, na: Number(r.na) || 0, pending: Number(r.pending) || 0
      };
    }

    function summaryText(m) {
      var r = state.record;
      if (r.status === 'draft' && m.pending > 0) {
        return '当前还有 ' + m.pending + ' 项未判定，完成全部检查后可提交巡检。';
      }
      if (!m.fail) {
        return '本次巡检全部合格，得分 ' + fmtScore(m.score) + ' 分，整体表现良好，请继续保持。';
      }
      return '本次巡检得分 ' + fmtScore(m.score) + ' 分，共 ' + m.fail + ' 项不合格'
        + (m.sFail ? '（其中 S 项问题 ' + m.sFail + ' 个）' : '') + '，请及时完成整改。';
    }

    function metricEl(key, label, value, cls) {
      var v = U.el('b', { class: 'ins-metric-value ' + (cls || ''), text: value });
      var box = U.el('div', { class: 'ins-metric' }, [
        U.el('span', { class: 'ins-metric-label', text: label }),
        v
      ]);
      if (state.summary) state.summary.els[key] = v;
      return box;
    }

    function detailHead() {
      var r = state.record;
      var st = (Store.storeInfo && Store.storeInfo()) || {};
      var storeName = [st.code, st.name || st.shortName].filter(Boolean).join(' ') || '本门店';
      var period = r.status === 'draft'
        ? (r.date || '—') + ' · 巡检中'
        : (r.date || '—') + ' 00:00 ~ 23:59';
      var saved = U.el('span', { class: 'ins-saved' });
      state.summary = { saved: saved, els: {} };

      var wrap = U.el('div', { class: 'ins-detail-nav-wrap' });
      wrap.appendChild(U.el('div', { class: 'ins-detail-nav' }, [
        U.el('button', { class: 'ins-link', type: 'button', text: '← 返回列表', onclick: loadList })
      ]));
      var hero = U.el('section', { class: 'ins-hero' });
      hero.appendChild(U.el('div', { class: 'ins-hero-top' }, [
        U.el('div', { class: 'ins-hero-store', text: storeName }),
        U.el('span', { class: 'ins-seal ' + r.status, text: statusLabel(r.status) })
      ]));
      hero.appendChild(U.el('div', { class: 'ins-hero-task', text: '门店巡检 · ' + (r.cycle || '日常巡检') }));
      hero.appendChild(U.el('div', { class: 'ins-hero-meta' }, [
        U.el('div', { class: 'ins-hero-line' }, [U.el('span', { text: '创建时间' }), U.el('b', { text: fmtTime(r.createdAt) })]),
        U.el('div', { class: 'ins-hero-line' }, [U.el('span', { text: '执行时段' }), U.el('b', { text: period })]),
        U.el('div', { class: 'ins-hero-line' }, [U.el('span', { text: '巡检人' }), U.el('b', { text: r.inspector || '—' })]),
        saved
      ]));
      hero.appendChild(U.el('div', { class: 'ins-hero-foot' }, [
        U.el('button', { class: 'ins-hero-more', type: 'button', text: '更多', onclick: openMore }),
        U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '操作记录', onclick: openLogs })
      ]));
      wrap.appendChild(hero);
      return wrap;
    }

    function renderScoreCard() {
      var m = metrics();
      var card = U.el('section', { class: 'ins-card' });
      card.appendChild(U.el('div', { class: 'ins-card-h' }, [
        U.el('h3', { text: '分数统计' }),
        U.el('button', {
          class: 'ins-card-link', type: 'button',
          html: '完整报告' + UI.icon('chevronRight', 13),
          onclick: openFullReport
        })
      ]));
      card.appendChild(U.el('div', { class: 'ins-metric-grid' }, [
        metricEl('score', '报告得分', fmtScore(m.score), 'blue'),
        metricEl('rate', '合格率', m.rate.toFixed(2) + '%', 'blue'),
        metricEl('nonScore', '非S项得分汇总', fmtScore(m.nonScore), 'blue'),
        metricEl('sFail', 'S项问题个数', String(m.sFail), m.sFail ? 'red' : 'blue')
      ]));
      return card;
    }

    function detailRow(key, cls, label, count) {
      var num = U.el('span', { class: 'ins-detail-count', text: count + ' 项' });
      if (state.summary) state.summary.els[key] = num;
      var row = U.el('button', { class: 'ins-detail-row ' + cls, type: 'button' });
      row.appendChild(U.el('i', { class: 'dot' }));
      row.appendChild(U.el('span', { class: 'lb', text: label }));
      row.appendChild(num);
      row.appendChild(U.el('span', { class: 'arw', html: UI.icon('chevronRight', 14) }));
      return row;
    }

    function renderDetailCard() {
      var m = metrics();
      var card = U.el('section', { class: 'ins-card' });
      card.appendChild(U.el('div', { class: 'ins-card-h' }, [
        U.el('h3', { text: '巡检详情' }),
        U.el('button', { class: 'ins-card-link', type: 'button', html: '全部检查' + UI.icon('chevronRight', 13), onclick: function () { setFilter('all'); } })
      ]));
      var passRow = detailRow('passCount', 'pass', '合格', m.pass);
      var failRow = detailRow('failCount', 'fail', '不合格', m.fail);
      passRow.addEventListener('click', function () { setFilter('pass'); });
      failRow.addEventListener('click', function () { setFilter('fail'); });
      card.appendChild(U.el('div', { class: 'ins-detail-rows' }, [passRow, failRow]));
      card.appendChild(U.el('div', { class: 'ins-detail-note', text: '另有不适用 ' + m.na + ' 项 · 未判定 ' + m.pending + ' 项' }));
      return card;
    }

    function renderSummaryCard() {
      var m = metrics();
      var card = U.el('section', { class: 'ins-card' });
      card.appendChild(U.el('div', { class: 'ins-card-h' }, [U.el('h3', { text: '巡检总结' })]));
      var p = U.el('p', { class: 'ins-conclusion', text: summaryText(m) });
      if (state.summary) state.summary.els.conclusion = p;
      card.appendChild(U.el('div', { class: 'ins-summary-body' }, [
        U.el('div', { class: 'ins-summary-score' }, [U.el('span', { text: '得分为' }), U.el('b', { text: fmtScore(m.score) })]),
        p
      ]));
      return card;
    }

    function openMore() {
      var r = state.record;
      var footer = [{ text: '返回列表', class: 'btn-ghost', onClick: function (btn, close) { close(); loadList(); return false; } }];
      if (r.canRevoke) {
        footer.push({
          text: '撤销巡检', class: 'btn-ghost', onClick: function (btn, close) {
            close(); revokeRecord(); return false;
          }
        });
      }
      if (state.canEdit) {
        footer.push({
          text: '删除草稿', class: 'btn-ghost', onClick: function (btn, close) {
            close(); removeDraft(); return false;
          }
        });
      }
      UI.openModal({
        title: '更多操作',
        body: U.el('div', { class: 'ins-note', text: '撤销巡检会撤回本次生成的整改任务；删除草稿不可恢复。' }),
        footer: footer
      });
    }

    function openLogs() {
      var r = state.record;
      var rows = [
        ['创建巡检', fmtTime(r.createdAt)],
        ['提交巡检', r.submittedAt ? fmtTime(r.submittedAt) : '尚未提交'],
        ['完成巡检', r.completedAt ? fmtTime(r.completedAt) : '—'],
        ['巡检人', r.inspector || '—'],
        ['当前状态', statusLabel(r.status)]
      ];
      UI.openModal({
        title: '操作记录',
        subtitle: (r.date || '') + ' · ' + (r.cycle || '日常巡检'),
        body: U.el('div', { class: 'ins-log' }, rows.map(function (x) {
          return U.el('div', { class: 'ins-log-row' }, [
            U.el('span', { text: x[0] }),
            U.el('b', { text: x[1] })
          ]);
        })),
        footer: [{ text: '关闭', class: 'btn-ghost', onClick: function () { return true; } }]
      });
    }

    function openFullReport() {
      UI.openModal({
        title: '完整报告',
        subtitle: (state.record.date || '') + ' · ' + (state.record.cycle || '日常巡检'),
        size: 'md',
        body: statsBody(),
        footer: [{ text: '关闭', class: 'btn-ghost', onClick: function () { return true; } }]
      });
    }

    function renderFilterBar() {
      var c = { all: 0, pass: 0, fail: 0, na: 0, pending: 0 };
      state.zones.forEach(function (z) {
        z.sections.forEach(function (s) {
          s.items.forEach(function (it) { c.all++; c[it.result] = (c[it.result] || 0) + 1; });
        });
      });
      var bar = U.el('div', { class: 'ins-chips' });
      state.chipBar = bar;
      [['all', '全部'], ['fail', '不合格'], ['pass', '合格'], ['na', '不适用'], ['pending', '未判定']].forEach(function (o) {
        var b = U.el('button', { class: 'ins-chip' + (o[0] === 'all' ? ' on' : ''), type: 'button' });
        b.setAttribute('data-f', o[0]);
        b.appendChild(U.el('span', { text: o[1] }));
        b.appendChild(U.el('em', { text: String(c[o[0]] || 0) }));
        b.addEventListener('click', function () { setFilter(o[0]); });
        bar.appendChild(b);
      });
      return bar;
    }

    function setFilter(f) {
      state.filter = f || 'all';
      if (state.chipBar) {
        U.$$('.ins-chip', state.chipBar).forEach(function (x) {
          x.classList.toggle('on', x.getAttribute('data-f') === state.filter);
        });
      }
      applyItemFilter();
      var zoneWrap = main.querySelector('.ins-zone-wrap');
      if (zoneWrap) zoneWrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function applyItemFilter() {
      var f = state.filter || 'all';
      U.$$('.ins-zone', main).forEach(function (zoneEl) {
        var anyZone = false;
        U.$$('.ins-sec', zoneEl).forEach(function (secEl) {
          var anySec = false;
          U.$$('.ins-item', secEl).forEach(function (itemEl) {
            var show = f === 'all' || itemEl.getAttribute('data-result') === f;
            itemEl.style.display = show ? '' : 'none';
            if (show) anySec = true;
          });
          secEl.style.display = anySec ? '' : 'none';
          if (anySec) anyZone = true;
        });
        zoneEl.style.display = anyZone ? '' : 'none';
        if (f !== 'all' && zoneEl.children[1]) zoneEl.children[1].style.display = '';
      });
    }

    function statsBody() {
      var wrap = U.el('div', { class: 'ins-stats' });
      var zoneCard = U.el('div', { class: 'ins-stat-card' }, [U.el('h5', {}, [U.el('span', { text: '按区域' }), U.el('span', { text: '不合格 / 得分' })])]);
      state.zones.forEach(function (z) {
        var total = 0, pass = 0, fail = 0;
        z.sections.forEach(function (s) {
          s.items.forEach(function (it) {
            total++;
            if (it.result === 'pass') pass++;
            else if (it.result === 'fail') fail++;
          });
        });
        var denom = pass + fail;
        var score = denom ? Math.round(pass * 1000 / denom) / 10 : 0;
        var pct = total ? Math.round(fail * 100 / total) : 0;
        zoneCard.appendChild(U.el('div', { class: 'ins-stat-row' }, [
          U.el('span', { class: 'nm', text: z.name }),
          U.el('span', { class: 'bar' }, [U.el('i', { style: { width: pct + '%' } })]),
          U.el('span', { class: 'num', text: fail + ' · ' + score })
        ]));
      });
      var catCard = U.el('div', { class: 'ins-stat-card' }, [U.el('h5', {}, [U.el('span', { text: '按稽核项类别' }), U.el('span', { text: '不合格 / 项数' })])]);
      var cats = categoryMap();
      Object.keys(cats).sort(function (a, b) { return cats[b].total - cats[a].total; }).forEach(function (nm) {
        var c = cats[nm];
        catCard.appendChild(U.el('div', { class: 'ins-stat-row' }, [
          U.el('span', { class: 'nm', text: nm }),
          U.el('span', { class: 'bar' }, [U.el('i', { style: { width: (c.total ? Math.round(c.fail * 100 / c.total) : 0) + '%' } })]),
          U.el('span', { class: 'num', text: c.fail + ' / ' + c.total })
        ]));
      });
      wrap.appendChild(zoneCard);
      wrap.appendChild(catCard);
      return wrap;
    }

    function renderZone(zone, open) {
      var box = U.el('div', { class: 'ins-zone' });
      var body = U.el('div', { style: { display: open ? '' : 'none' } });
      var head = U.el('div', { class: 'ins-zone-h' }, [
        U.el('div', { class: 'nm' }, [U.el('span', { text: zone.name }), U.el('em', { text: zone.sections.length + ' 组' })]),
        U.el('div', { class: 'cnt', text: zone.itemCount + ' 项' })
      ]);
      head.addEventListener('click', function () {
        var hidden = body.style.display === 'none';
        body.style.display = hidden ? '' : 'none';
      });
      zone.sections.forEach(function (sec) {
        var secBox = U.el('div', { class: 'ins-sec' });
        secBox.appendChild(U.el('div', { class: 'ins-sec-h' }, [
          U.el('b', { text: sec.name }),
          U.el('span', { class: 'ins-muted', text: sec.refs && sec.refs.length ? sec.refs.map(function (x) { return x.code; }).join(' · ') : '' })
        ]));
        (sec.items || []).forEach(function (item, idx) {
          secBox.appendChild(buildItem(item, idx + 1));
        });
        body.appendChild(secBox);
      });
      box.appendChild(head);
      box.appendChild(body);
      return box;
    }

    function buildItem(item, index) {
      var row = U.el('div', { class: 'ins-item' + (item.result === 'fail' ? ' is-fail' : '') });
      row.setAttribute('data-result', item.result);
      var label = U.el('span', { class: 'ins-item-badge ' + item.result, text: resultLabel(item.result) });
      row.appendChild(U.el('div', { class: 'ins-item-head' }, [
        U.el('div', { class: 'ins-item-title' }, [
          U.el('span', { class: 'ins-item-idx', text: '#' + (index < 10 ? '0' : '') + index }),
          U.el('span', { class: 'ins-item-text', text: item.content })
        ]),
        label
      ]));

      var photoBox = null;
      var remarkBox = null;

      if (state.canEdit) {
        var seg = U.el('div', { class: 'ins-seg' });
        [['pass', '合格'], ['fail', '不合格'], ['na', '不适用']].forEach(function (o) {
          var btn = U.el('button', { class: 'seg-btn ' + o[0] + (item.result === o[0] ? ' on' : ''), type: 'button', text: o[1] });
          btn.addEventListener('click', function () {
            item.result = o[0];
            row.setAttribute('data-result', item.result);
            row.classList.toggle('is-fail', item.result === 'fail');
            U.$$('button', seg).forEach(function (x) { x.classList.remove('on'); });
            btn.classList.add('on');
            label.className = 'ins-item-badge ' + item.result;
            label.textContent = resultLabel(item.result);
            toggleFail();
            saveItem(item);
            if (state.filter !== 'all') applyItemFilter();
          });
          seg.appendChild(btn);
        });
        row.appendChild(U.el('div', { class: 'ins-item-tools' }, [seg]));

        remarkBox = U.el('div', { class: 'ins-remark ins-item-edit' });
        remarkBox.appendChild(U.el('span', { class: 'ins-item-label', text: '机会点 / 问题描述' }));
        var ta = U.el('textarea', { placeholder: '填写机会点 / 问题描述（自动保存）', maxlength: '500' });
        ta.value = item.remark || '';
        var timer = null;
        ta.addEventListener('input', function () {
          item.remark = ta.value;
          clearTimeout(timer);
          timer = setTimeout(function () {
            if (item.result === 'fail') saveItem(item);
          }, 700);
        });
        remarkBox.appendChild(ta);
        row.appendChild(remarkBox);

        photoBox = U.el('div', { class: 'ins-remark ins-item-edit' });
        photoBox.appendChild(U.el('span', { class: 'ins-item-label', text: '现场照片' }));
        photoBox.appendChild(U.el('div', { class: 'ins-muted', text: '可选，最多 9 张' }));
        photoBox.appendChild(buildPhotos(item.photos, { onChange: function () { saveItem(item); } }));
        row.appendChild(photoBox);

        function toggleFail() {
          remarkBox.classList.toggle('show', item.result === 'fail');
          photoBox.classList.toggle('show', item.result === 'fail');
        }
        toggleFail();
      } else {
        if (item.result === 'fail') {
          var opp = U.el('div', { class: 'ins-item-opp' });
          opp.appendChild(U.el('span', { class: 'lb', text: '机会点' }));
          opp.appendChild(U.el('p', { class: item.remark ? '' : 'muted', text: item.remark || '未填写机会点描述' }));
          row.appendChild(opp);
        }
        if (item.photos && item.photos.length) {
          row.appendChild(U.el('div', { class: 'ins-item-photos-head' }, [
            U.el('span', { class: 'lb', text: '现场照片' }),
            U.el('span', { class: 'cnt', text: item.photos.length + ' 张' })
          ]));
          var view = U.el('div', { class: 'ins-item-photos' });
          item.photos.forEach(function (k) { view.appendChild(photoThumb(k)); });
          row.appendChild(view);
        }
      }
      return row;
    }

    function saveItem(item) {
      var chain = state.chains[item.id] || Promise.resolve();
      state.chains[item.id] = chain.then(function () {
        return doSave(item);
      });
      return state.chains[item.id];
    }

    function doSave(item) {
      if (!state.canEdit) return;
      setSaved('保存中…', false);
      return api.inspectionSaveResult({
        recordId: state.record.id,
        itemId: item.id,
        result: item.result === 'pending' ? 'na' : item.result,
        remark: item.remark || '',
        photos: item.photos || []
      }).then(function (res) {
        if (res && res.counts) {
          state.record.pass = res.counts.pass;
          state.record.fail = res.counts.fail;
          state.record.na = res.counts.na;
          state.record.pending = res.counts.pending;
          state.record.score = res.counts.score;
          updateSummary();
        }
        setSaved('已自动保存 ' + new Date().toTimeString().slice(0, 8), false);
      }).catch(function (e) {
        setSaved('保存失败：' + ((e && e.message) || '请重试'), true);
      });
    }

    function setSaved(text, err) {
      if (!state.summary || !state.summary.saved) return;
      state.summary.saved.textContent = text;
      state.summary.saved.className = 'ins-saved' + (err ? ' err' : '');
    }

    function updateSummary() {
      var r = state.record;
      if (!state.summary) return;
      var m = metrics();
      var els = state.summary.els || {};
      if (els.score) els.score.textContent = fmtScore(m.score);
      if (els.rate) els.rate.textContent = m.rate.toFixed(2) + '%';
      if (els.nonScore) els.nonScore.textContent = fmtScore(m.nonScore);
      if (els.sFail) {
        els.sFail.textContent = String(m.sFail);
        els.sFail.classList.toggle('red', m.sFail > 0);
      }
      if (els.passCount) els.passCount.textContent = m.pass + ' 项';
      if (els.failCount) els.failCount.textContent = m.fail + ' 项';
      if (els.conclusion) els.conclusion.textContent = summaryText(m);
      var btn = document.getElementById('insSubmitBtn');
      if (btn) {
        btn.disabled = (r.pending || 0) > 0;
        btn.textContent = (r.pending || 0) > 0 ? ('还有 ' + r.pending + ' 项未判定') : '提交巡检';
      }
    }

    function submitRecord() {
      var r = state.record;
      if ((r.pending || 0) > 0) { UI.toast('还有 ' + r.pending + ' 项未判定', 'error'); return; }
      UI.confirm({
        title: '提交巡检',
        message: '提交后不可再修改，不合格项将生成「巡检整改」任务。确认提交？',
        confirmText: '确认提交'
      }).then(function (yes) {
        if (!yes) return;
        api.inspectionSubmit({ id: r.id }).then(function (res) {
          UI.toast('巡检已提交');
          renderDetailData(res, false);
        }).catch(function (e) { UI.toast((e && e.message) || '提交失败', 'error'); });
      });
    }

    function revokeRecord() {
      var r = state.record;
      UI.confirm({
        title: '撤销巡检',
        message: '撤销后该巡检回到草稿状态，本次生成的整改任务将一并撤回；可修改后重新提交。确认撤销？',
        confirmText: '撤销'
      }).then(function (yes) {
        if (!yes) return;
        api.inspectionRevoke({ id: r.id }).then(function (res) {
          UI.toast('巡检已撤销，可继续编辑或重新提交');
          renderDetailData(res, false);
        }).catch(function (e) { UI.toast((e && e.message) || '撤销失败', 'error'); });
      });
    }

    function removeDraft() {
      UI.confirm({ title: '删除巡检草稿', message: '确认删除该巡检单？草稿内容将不可恢复。', confirmText: '删除' })
        .then(function (yes) {
          if (!yes) return;
          api.inspectionRemove({ id: state.record.id }).then(function () {
            UI.toast('草稿已删除');
            loadList();
          }).catch(function (e) { UI.toast((e && e.message) || '删除失败', 'error'); });
        });
    }

    /* ---------------- 图片 ---------------- */
    function photoThumb(key) {
      var ph = U.el('div', { class: 'ph' });
      var img = U.el('img', { alt: '', loading: 'lazy', decoding: 'async' });
      ph.appendChild(img);
      api.getFileUrl(key).then(function (url) {
        if (!url) return;
        img.src = url;
        ph.addEventListener('click', function () { UI.imageViewer({ url: url, title: '巡检照片' }); });
      }).catch(function () {});
      return ph;
    }

    function buildPhotos(photos, opts) {
      opts = opts || {};
      var wrap = U.el('div', { class: 'ins-photos' });
      function render() {
        wrap.innerHTML = '';
        photos.forEach(function (key, idx) {
          var ph = U.el('div', { class: 'ins-photo' });
          var img = U.el('img', { alt: '', loading: 'lazy', decoding: 'async' });
          ph.appendChild(img);
          api.getFileUrl(key).then(function (url) {
            if (!url) return;
            img.src = url;
            ph.addEventListener('click', function () { UI.imageViewer({ url: url, title: '巡检照片' }); });
          }).catch(function () {});
          if (opts.editable !== false) {
            var del = U.el('button', { class: 'del', type: 'button', text: '×' });
            del.addEventListener('click', function (e) {
              e.stopPropagation();
              photos.splice(idx, 1);
              render();
              if (opts.onChange) opts.onChange();
            });
            ph.appendChild(del);
          }
          wrap.appendChild(ph);
        });
        if (opts.editable !== false) {
          var add = U.el('button', { class: 'ins-photo-add', type: 'button' }, [
            U.el('span', { html: UI.icon('upload', 15) }), U.el('span', { text: '上传' })
          ]);
          var inp = U.el('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
          inp.setAttribute('multiple', 'multiple');
          inp.addEventListener('change', function () {
            var files = [].slice.call(inp.files || []);
            inp.value = '';
            var chain = Promise.resolve();
            files.slice(0, 9 - photos.length).forEach(function (f) {
              chain = chain.then(function () {
                return api.uploadFile(f, 'photo', 'foodSafety').then(function (res) {
                  if (res && res.key) {
                    photos.push(res.key);
                    render();
                    if (opts.onChange) opts.onChange();
                  }
                });
              });
            });
            chain.catch(function (e) { UI.toast((e && e.message) || '上传失败', 'error'); });
          });
          add.addEventListener('click', function () { inp.click(); });
          wrap.appendChild(add);
          wrap.appendChild(inp);
        }
      }
      render();
      return wrap;
    }
  };
})();
