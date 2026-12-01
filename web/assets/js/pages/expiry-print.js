/* 员工端 — 效期打印：独立物料、打印记录与补打 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  function pad2(n) {
    return ('0' + n).slice(-2);
  }

  function nowInput() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function shelfText(m) {
    if (m.expiryMode === 'closing') {
      var d = Number(m.shelfLifeDays) || 0;
      if (d === 0) return '当日打烊';
      return (d === 1 ? '次日' : d + '天后') + '打烊';
    }
    var h = Number(m.shelfLifeHours) || 0;
    if (h > 0 && h % 24 === 0) return '打印后' + (h / 24) + '天';
    return '打印后' + (h || 0) + '小时';
  }

  function cnDate(d) {
    if (!d || isNaN(d.getTime())) return '';
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  function hhmm(d) {
    if (!d || isNaN(d.getTime())) return '';
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function isoText(s) {
    return String(s || '').replace('T', ' ').slice(0, 16);
  }

  function materialExpiryAt(m, printedAt, closeTime) {
    var d = new Date(printedAt);
    if (isNaN(d.getTime())) return null;
    if (m.expiryMode === 'closing') {
      var day = new Date(d.getFullYear(), d.getMonth(), d.getDate() + (Number(m.shelfLifeDays) || 0));
      var t = String(closeTime || '23:00').split(':');
      day.setHours(Number(t[0]) || 23, Number(t[1]) || 0, 0, 0);
      return day;
    }
    return new Date(d.getTime() + (Number(m.shelfLifeHours) || 0) * 3600 * 1000);
  }

  function bestTextOf(expiry, m) {
    if (!expiry || isNaN(expiry.getTime())) return '';
    if (m.expiryMode !== 'closing') return cnDate(expiry) + ' ' + hhmm(expiry);
    var date = cnDate(expiry);
    var time = hhmm(expiry);
    if (m.displayFormat === 'time') return date + ' ' + time;
    if (m.displayFormat === 'custom' && m.customFormat) {
      return m.customFormat.replace(/\{date\}/g, date).replace(/\{time\}/g, time).replace(/\{closing\}/g, '打烊');
    }
    return date + ' 打烊';
  }

  window.Pages['expiry-print'] = function () {
    var main = Layout.staffShell({ title: '效期打印', active: 'tasks', back: 'profile.html' });
    var content = U.el('div');
    main.appendChild(content);

    var state = {
      loading: true,
      error: '',
      tab: 'manage',
      search: '',
      materials: [],
      records: [],
      recordsLoading: false,
      recordsError: '',
      catId: '',
      selectedId: '',
      printerEnabled: null,
      closeTime: '23:00'
    };

    content.appendChild(U.el('p', { class: 'small muted', style: { margin: '0 0 8px' }, text: '点击物料打印效期标签，打印时间默认为当前时间。' }));

    var tabDefs = [
      { key: 'manage', label: '打印效期' },
      { key: 'records', label: '打印记录' }
    ];
    var tabs = U.el('div', { class: 'tabs', style: { padding: '0 0 2px', marginBottom: '0' } });
    tabDefs.forEach(function (t) {
      tabs.appendChild(U.el('button', {
        class: 'tab' + (state.tab === t.key ? ' active' : ''),
        type: 'button', text: t.label, dataset: { tab: t.key },
        onclick: function () {
          state.tab = t.key;
          U.$$('.tab', tabs).forEach(function (x) { x.classList.toggle('active', x.dataset.tab === t.key); });
          if (t.key === 'records') loadRecords();
          renderBody();
        }
      }));
    });
    content.appendChild(tabs);

    var searchInput = U.el('input', {
      class: 'input ep-search', type: 'search',
      placeholder: '搜索物料名称或编号', value: state.search
    });
    searchInput.addEventListener('input', function () {
      state.search = searchInput.value.trim();
      ensureSelection();
      renderBody();
    });
    content.appendChild(searchInput);

    var body = U.el('div', { class: 'ep-body', style: { marginTop: '10px' } });
    content.appendChild(body);

    load();
    api.expiryPrinterStatus().then(function (r) {
      state.printerEnabled = !!(r && r.enabled);
    }).catch(function () {
      state.printerEnabled = null;
    });

    function load() {
      renderBody();
      api.expiryPrintConfig().then(function (res) {
        state.materials = (res.materials || []).slice();
        state.closeTime = res.closeTime || '23:00';
        state.loading = false;
        ensureSelection();
        renderBody();
      }).catch(function (e) {
        state.loading = false;
        state.error = e.message || '加载失败';
        renderBody();
      });
    }

    function loadRecords() {
      state.recordsLoading = true;
      state.recordsError = '';
      api.expiryPrintRecords().then(function (res) {
        state.records = (res.list || []).slice();
        state.recordsLoading = false;
        if (state.tab === 'records') renderBody();
      }).catch(function (e) {
        state.recordsLoading = false;
        state.recordsError = e.message || '加载失败';
        if (state.tab === 'records') renderBody();
      });
    }

    function matchedMaterials() {
      var kw = state.search.toLowerCase();
      if (!kw) return state.materials.slice();
      return state.materials.filter(function (m) {
        return String(m.name || '').toLowerCase().indexOf(kw) >= 0
          || String(m.id || '').toLowerCase().indexOf(kw) >= 0;
      });
    }

    function matchedRecords() {
      var kw = state.search.toLowerCase();
      if (!kw) return state.records.slice();
      return state.records.filter(function (r) {
        return String(r.materialName || '').toLowerCase().indexOf(kw) >= 0;
      });
    }

    function categoriesOf(list) {
      var seen = {};
      var cats = [];
      list.forEach(function (m) {
        var name = m.categoryName || '未分类';
        if (!seen[name]) { seen[name] = true; cats.push(name); }
      });
      return cats;
    }

    function materialsOf(catName) {
      return matchedMaterials().filter(function (m) { return (m.categoryName || '未分类') === catName; });
    }

    function ensureSelection() {
      var cats = categoriesOf(matchedMaterials());
      if (!cats.length) { state.catId = ''; state.selectedId = ''; return; }
      if (cats.indexOf(state.catId) < 0) state.catId = cats[0];
      var list = materialsOf(state.catId);
      if (!list.length) { state.selectedId = ''; return; }
      if (!list.filter(function (m) { return m.id === state.selectedId; }).length) {
        state.selectedId = list[0].id;
      }
    }

    function renderBody() {
      body.innerHTML = '';
      if (state.tab === 'records') { renderRecords(); return; }
      if (state.loading) {
        body.appendChild(U.el('div', { class: 'card' }, [U.el('div', { class: 'card-body', text: '加载中…' })]));
        return;
      }
      if (state.error) {
        body.appendChild(UI.errorState({ message: state.error, onRetry: load }));
        return;
      }
      if (!state.materials.length) {
        body.appendChild(UI.emptyState({
          icon: 'clock',
          title: '暂无效期打印物料',
          desc: '请超管在后台「效期配置 → 打印物料」中单独配置，与扫一扫录入的效期数据互不影响。'
        }));
        return;
      }
      renderManage();
    }

    function materialCard(m) {
      var card = U.el('div', {
        class: 'ep-material' + (m.id === state.selectedId ? ' active' : ''),
        dataset: { materialId: m.id }
      }, [
        U.el('div', { class: 'ep-material-name', text: m.name }),
        U.el('div', { class: 'ep-material-sub', text: '储存要求：' + (m.storage || '—') }),
        U.el('div', { class: 'ep-material-sub', text: '效期要求：' + shelfText(m) })
      ]);
      card.addEventListener('click', function () { pickMaterial(m); });
      return card;
    }

    function pickMaterial(m) {
      state.selectedId = m.id;
      renderBody();
      if (state.printerEnabled === false) { UI.toast('店长尚未开启效期打印', 'error'); return; }
      openPrintSheet(m);
    }

    function renderManage() {
      ensureSelection();
      var cats = categoriesOf(matchedMaterials());
      if (!cats.length) {
        body.appendChild(U.el('div', { class: 'ep-end', text: '没有匹配「' + state.search + '」的物料' }));
        return;
      }
      var aside = U.el('aside', { class: 'ep-cats' });
      cats.forEach(function (name) {
        aside.appendChild(U.el('button', {
          class: 'ep-cat' + (name === state.catId ? ' active' : ''),
          type: 'button', text: name,
          onclick: function () {
            state.catId = name;
            state.selectedId = '';
            ensureSelection();
            renderBody();
          }
        }));
      });

      var pane = U.el('section', { class: 'ep-main' });
      var list = materialsOf(state.catId);
      if (!list.length) {
        pane.appendChild(U.el('div', { class: 'ep-end', text: '该分类暂无物料' }));
      } else {
        list.forEach(function (m) { pane.appendChild(materialCard(m)); });
        pane.appendChild(U.el('div', { class: 'ep-end', text: '已经到底了' }));
      }
      body.appendChild(U.el('div', { class: 'ep-layout' }, [aside, pane]));
    }

    function renderRecords() {
      if (state.recordsLoading) {
        body.appendChild(U.el('div', { class: 'card' }, [U.el('div', { class: 'card-body', text: '加载中…' })]));
        return;
      }
      if (state.recordsError) {
        body.appendChild(UI.errorState({ message: state.recordsError, onRetry: loadRecords }));
        return;
      }
      var list = matchedRecords();
      if (!list.length) {
        body.appendChild(U.el('div', { class: 'ep-end', text: state.search ? '没有匹配的打印记录' : '暂无打印记录' }));
        return;
      }
      list.forEach(function (r) {
        var card = U.el('div', { class: 'ep-record' }, [
          U.el('div', { class: 'ep-record-main' }, [
            U.el('div', { class: 'ep-material-name', text: r.materialName + (r.status ? '-' + r.status : '') }),
            U.el('div', { class: 'ep-material-sub', text: '打印 ' + isoText(r.printedAt) + ' · 味道最佳 ' + (r.bestText || isoText(r.expiryAt)) }),
            U.el('div', { class: 'ep-material-sub', text: (r.categoryName || '未分类') + ' · ' + (r.storage || '—') + ' · ' + r.copies + ' 份 · ' + (r.operator || '—') })
          ]),
          U.el('button', {
            class: 'btn btn-ghost btn-sm', type: 'button', text: '补打',
            onclick: function () { openReprintSheet(r); }
          })
        ]);
        body.appendChild(card);
      });
    }

    function openPrintSheet(m) {
      var chosen = 1;
      var mask = U.el('div', { class: 'ep-sheet-mask' });
      var sheet = U.el('div', { class: 'ep-sheet' });
      sheet.appendChild(U.el('div', { class: 'ep-sheet-title', text: '打印效期' }));

      var timeInput = U.el('input', { class: 'input ep-sheet-time', type: 'datetime-local', value: nowInput() });
      var expiryEl = U.el('strong', { class: 'ep-sheet-expiry' });
      var readyEl = U.el('strong', { class: 'ep-sheet-expiry' });
      function refreshExpiry() {
        var expiry = materialExpiryAt(m, timeInput.value, state.closeTime);
        expiryEl.textContent = bestTextOf(expiry, m) || '—';
        var d = new Date(timeInput.value);
        if (!isNaN(d.getTime())) {
          var ready = new Date(d.getTime() + (Number(m.readyHours) || 0) * 3600 * 1000);
          readyEl.textContent = cnDate(ready) + ' ' + hhmm(ready);
        }
      }
      timeInput.addEventListener('change', refreshExpiry);
      sheet.appendChild(U.el('div', { class: 'ep-sheet-row' }, [
        U.el('span', { text: '打印时间' }), timeInput
      ]));
      sheet.appendChild(U.el('div', { class: 'ep-sheet-row' }, [
        U.el('span', { text: m.labelType === 'basic' ? '有效期至' : '味道最佳' }), expiryEl
      ]));
      if (m.labelType !== 'basic') {
        sheet.appendChild(U.el('div', { class: 'ep-sheet-row' }, [
          U.el('span', { text: '可用时间' }), readyEl
        ]));
      }
      refreshExpiry();

      var opts = U.el('div', { class: 'ep-copies' });
      [1, 2, 3].forEach(function (n) {
        var row = U.el('div', { class: 'ep-copy' + (n === chosen ? ' active' : ''), dataset: { copies: String(n) } }, [
          U.el('span', { text: n + '份' }),
          U.el('span', { class: 'ep-copy-check', html: n === chosen ? UI.icon('check', 16) : '' })
        ]);
        row.addEventListener('click', function () {
          chosen = n;
          U.$$('.ep-copy', opts).forEach(function (x) {
            var on = Number(x.dataset.copies) === chosen;
            x.classList.toggle('active', on);
            x.querySelector('.ep-copy-check').innerHTML = on ? UI.icon('check', 16) : '';
          });
        });
        opts.appendChild(row);
      });
      sheet.appendChild(opts);

      var ok = U.el('button', { class: 'btn btn-primary ep-sheet-ok', type: 'button', text: '确定' });
      ok.addEventListener('click', function () {
        if (!timeInput.value) { UI.toast('请选择打印时间', 'error'); return; }
        close();
        printMaterial(m, chosen, timeInput.value);
      });
      sheet.appendChild(ok);
      mask.appendChild(sheet);
      mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
      document.body.appendChild(mask);
      document.body.classList.add('no-scroll');
      requestAnimationFrame(function () { mask.classList.add('show'); });

      function close() {
        mask.classList.remove('show');
        setTimeout(function () {
          mask.remove();
          document.body.classList.remove('no-scroll');
        }, 200);
      }
    }

    function openReprintSheet(r) {
      var chosen = Number(r.copies) >= 1 && Number(r.copies) <= 3 ? Number(r.copies) : 1;
      var mask = U.el('div', { class: 'ep-sheet-mask' });
      var sheet = U.el('div', { class: 'ep-sheet' });
      sheet.appendChild(U.el('div', { class: 'ep-sheet-title', text: '补打效期' }));
      sheet.appendChild(U.el('div', { class: 'ep-sheet-row' }, [
        U.el('span', { text: '物料' }), U.el('strong', { text: r.materialName + (r.status ? '-' + r.status : '') })
      ]));
      sheet.appendChild(U.el('div', { class: 'ep-sheet-row' }, [
        U.el('span', { text: '味道最佳' }), U.el('strong', { text: r.bestText || isoText(r.expiryAt) || '—' })
      ]));
      if (r.readyAt) {
        sheet.appendChild(U.el('div', { class: 'ep-sheet-row' }, [
          U.el('span', { text: '可用时间' }), U.el('strong', { text: isoText(r.readyAt) })
        ]));
      }

      var opts = U.el('div', { class: 'ep-copies' });
      [1, 2, 3].forEach(function (n) {
        var row = U.el('div', { class: 'ep-copy' + (n === chosen ? ' active' : ''), dataset: { copies: String(n) } }, [
          U.el('span', { text: n + '份' }),
          U.el('span', { class: 'ep-copy-check', html: n === chosen ? UI.icon('check', 16) : '' })
        ]);
        row.addEventListener('click', function () {
          chosen = n;
          U.$$('.ep-copy', opts).forEach(function (x) {
            var on = Number(x.dataset.copies) === chosen;
            x.classList.toggle('active', on);
            x.querySelector('.ep-copy-check').innerHTML = on ? UI.icon('check', 16) : '';
          });
        });
        opts.appendChild(row);
      });
      sheet.appendChild(opts);

      var ok = U.el('button', { class: 'btn btn-primary ep-sheet-ok', type: 'button', text: '补打' });
      ok.addEventListener('click', function () {
        close();
        reprint(r, chosen);
      });
      sheet.appendChild(ok);
      mask.appendChild(sheet);
      mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
      document.body.appendChild(mask);
      document.body.classList.add('no-scroll');
      requestAnimationFrame(function () { mask.classList.add('show'); });

      function close() {
        mask.classList.remove('show');
        setTimeout(function () {
          mask.remove();
          document.body.classList.remove('no-scroll');
        }, 200);
      }
    }

    function printMaterial(m, copies, printedAt) {
      UI.toast('正在发送打印…', '', 1500);
      api.expiryPrintMaterial({ id: m.id, copies: copies, printedAt: printedAt }).then(function (r) {
        UI.toast('已发送到打印机（' + (r.copies || copies) + ' 份）', 'success', 2600);
      }).catch(function (e) {
        UI.toast(e.message || '打印失败', 'error', 6000);
      });
    }

    function reprint(r, copies) {
      UI.toast('正在补打…', '', 1500);
      api.expiryPrintReprint({ id: r.id, copies: copies }).then(function (res) {
        UI.toast('补打已发送（' + (res.copies || copies) + ' 份）', 'success', 2600);
        loadRecords();
      }).catch(function (e) {
        UI.toast(e.message || '补打失败', 'error', 6000);
      });
    }
  };
})();
