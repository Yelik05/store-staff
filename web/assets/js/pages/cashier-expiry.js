/* 门店收银端（免登录）：效期标签打印，界面与员工端「效期打印」一致 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  function pad2(n) { return ('0' + n).slice(-2); }

  function fmtDateTime(d) {
    if (!d || isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function nowText() { return fmtDateTime(new Date()); }

  function isoText(s) { return String(s || '').replace('T', ' ').slice(0, 16); }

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
    return cnDate(expiry) + ' 打烊';
  }

  function qrMock() {
    return U.el('div', {
      style: {
        width: '56px', height: '56px', margin: '6px auto 0', border: '1px solid #ddd',
        backgroundImage: 'repeating-conic-gradient(#111 0% 25%, #fff 0% 50%)',
        backgroundSize: '10px 10px'
      }
    });
  }

  window.Pages['cashier-expiry'] = function (ctx) {
    var root = ctx.root || document.getElementById('app');
    root.innerHTML = '';

    var app = U.el('div', { class: 'staff-app no-bottom-nav' });
    var head = U.el('header', { class: 'topbar' }, [
      U.el('img', { class: 'hero-logo', src: 'assets/img/brand-mark-mask.png', alt: '', 'aria-hidden': 'true' }),
      U.el('div', { class: 'hero-top' }, [
        U.el('div', { class: 'topbar-left hero-store-row' }, [
          U.el('span', { class: 'store-pill', html: UI.icon('store', 15) + '<span class="store-pill-name">门店收银端</span>' })
        ]),
        U.el('div', { class: 'topbar-actions' }, [
          U.el('a', {
            class: 'btn btn-ghost btn-sm', href: 'cashier-orders.html',
            html: UI.icon('clipboard', 15) + '<span>门店订单</span>'
          }),
          U.el('button', {
            class: 'icon-btn theme-toggle-btn', type: 'button', 'data-theme-toggle': '', 'aria-label': '外观：跟随系统',
            title: '外观：跟随系统 (点击切换)',
            onclick: function () { if (window.Theme) window.Theme.cycle(); }
          }, [U.el('span', { 'data-theme-glyph': '', html: window.Theme ? window.Theme.icon() : '' })])
        ])
      ]),
      U.el('h1', { class: 'topbar-title', text: '门店收银端' }),
      U.el('p', { class: 'topbar-sub', text: '效期标签打印 · 打印时间为当前时间' })
    ]);
    app.appendChild(head);
    if (window.Theme) window.Theme.sync();

    var main = U.el('main', { class: 'staff-main no-nav' });
    app.appendChild(main);
    root.appendChild(app);

    var content = U.el('div');
    main.appendChild(content);
    var state = {
      loading: true, error: '', tab: 'manage', search: '',
      materials: [], categories: [], records: [], recordsLoading: false, recordsError: '',
      catId: '', selectedId: '', closeTime: '23:00', enabled: true
    };

    content.appendChild(U.el('p', { class: 'small muted', style: { margin: '0 0 8px' }, text: '点击物料打印效期标签，打印时间固定为当前时间。' }));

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
      placeholder: '搜索物料名称或二维码名称', value: state.search
    });
    searchInput.addEventListener('input', function () {
      state.search = searchInput.value.trim();
      ensureSelection();
      renderBody();
    });
    content.appendChild(searchInput);

    var body = U.el('div', { class: 'ep-body', style: { marginTop: '10px' } });
    content.appendChild(body);

    var groupEls = {};
    var catButtons = {};
    var spyHandler = null;
    var spyTimer = null;
    var spyLockUntil = 0;

    load();

    function load() {
      renderBody();
      api.publicExpiryPrintData().then(function (res) {
        state.enabled = !!(res && res.enabled);
        state.materials = ((res && res.materials) || []).slice();
        state.categories = ((res && res.categories) || []).slice();
        state.closeTime = (res && res.closeTime) || '23:00';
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
      api.publicExpiryPrintRecords().then(function (res) {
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
          || String(m.qrName || '').toLowerCase().indexOf(kw) >= 0
          || String(m.id || '').toLowerCase().indexOf(kw) >= 0;
      });
    }

    function matchedRecords() {
      var kw = state.search.toLowerCase();
      if (!kw) return state.records.slice();
      return state.records.filter(function (r) {
        return String(r.materialName || '').toLowerCase().indexOf(kw) >= 0
          || String(r.qrName || '').toLowerCase().indexOf(kw) >= 0;
      });
    }

    function categoryNamesOf(m) {
      var names = m.categoryNames && m.categoryNames.length ? m.categoryNames : [m.categoryName || '未分类'];
      return names.length ? names : ['未分类'];
    }

    /* 分类排序：置顶分类优先，其次按后台排序，未知分类追加在后 */
    function categoriesOf(list) {
      var seen = {};
      var cats = [];
      list.forEach(function (m) {
        categoryNamesOf(m).forEach(function (name) {
          if (!seen[name]) { seen[name] = true; cats.push(name); }
        });
      });
      var rank = {};
      state.categories.forEach(function (c, i) { rank[c.name] = i; });
      cats.sort(function (a, b) {
        var ra = rank[a] === undefined ? 99999 : rank[a];
        var rb = rank[b] === undefined ? 99999 : rank[b];
        return ra - rb;
      });
      return cats;
    }

    function materialsOf(catName) {
      return matchedMaterials().filter(function (m) { return categoryNamesOf(m).indexOf(catName) >= 0; });
    }

    function ensureSelection() {
      var cats = categoriesOf(matchedMaterials());
      if (!cats.length) { state.catId = ''; state.selectedId = ''; return; }
      if (cats.indexOf(state.catId) < 0) state.catId = cats[0];
      var list = materialsOf(state.catId);
      if (!list.length) { state.selectedId = ''; return; }
      if (!list.filter(function (m) { return m.id === state.selectedId; }).length) state.selectedId = list[0].id;
    }

    function renderBody() {
      if (spyHandler) { window.removeEventListener('scroll', spyHandler); spyHandler = null; }
      if (spyTimer) { cancelAnimationFrame(spyTimer); spyTimer = null; }
      groupEls = {};
      catButtons = {};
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
      if (!state.enabled) {
        body.appendChild(UI.emptyState({
          icon: 'clock',
          title: '暂未开启效期打印',
          desc: '请联系店长在「效期配置」中开启效期打印并维护打印物料。'
        }));
        return;
      }
      if (!state.materials.length) {
        body.appendChild(UI.emptyState({
          icon: 'clock',
          title: '暂无效期打印物料',
          desc: '请联系店长在后台「效期配置 → 效期打印物料」中配置。'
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
      card.addEventListener('click', function () {
        state.selectedId = m.id;
        renderBody();
        openPrintSheet(m);
      });
      return card;
    }

    function setActiveCat(name) {
      state.catId = name;
      Object.keys(catButtons).forEach(function (n) {
        catButtons[n].classList.toggle('active', n === name);
      });
      var btn = catButtons[name];
      if (!btn || !btn.parentNode) return;
      var aside = btn.parentNode;
      var br = btn.getBoundingClientRect();
      var ar = aside.getBoundingClientRect();
      if (br.top < ar.top) aside.scrollTop += br.top - ar.top - 6;
      else if (br.bottom > ar.bottom) aside.scrollTop += br.bottom - ar.bottom + 6;
    }

    function scrollToCat(name) {
      var el = groupEls[name];
      if (!el) return;
      spyLockUntil = Date.now() + 700;
      setActiveCat(name);
      var top = el.getBoundingClientRect().top + window.pageYOffset - 10;
      try { window.scrollTo({ top: top, behavior: 'smooth' }); }
      catch (e) { window.scrollTo(0, top); }
    }

    /* 滚动右侧列表时，按分组位置自动高亮左侧分类 */
    function updateActiveByScroll() {
      if (Date.now() < spyLockUntil) return;
      var names = Object.keys(groupEls);
      if (!names.length) return;
      var current = names[0];
      for (var i = 0; i < names.length; i++) {
        if (groupEls[names[i]].getBoundingClientRect().top - 24 <= 0) current = names[i];
        else break;
      }
      if (window.innerHeight + window.pageYOffset >= document.documentElement.scrollHeight - 4) {
        current = names[names.length - 1];
      }
      if (current !== state.catId) setActiveCat(current);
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
        var btn = U.el('button', {
          class: 'ep-cat' + (name === state.catId ? ' active' : ''),
          type: 'button', text: name,
          onclick: function () { scrollToCat(name); }
        });
        catButtons[name] = btn;
        aside.appendChild(btn);
      });

      var pane = U.el('section', { class: 'ep-main' });
      cats.forEach(function (name) {
        var group = U.el('div', { class: 'ep-group' });
        materialsOf(name).forEach(function (m) { group.appendChild(materialCard(m)); });
        pane.appendChild(group);
        groupEls[name] = group;
      });
      pane.appendChild(U.el('div', { class: 'ep-end', text: '已经到底了' }));
      body.appendChild(U.el('div', { class: 'ep-layout' }, [aside, pane]));

      spyHandler = function () {
        if (spyTimer) return;
        spyTimer = requestAnimationFrame(function () {
          spyTimer = null;
          updateActiveByScroll();
        });
      };
      window.addEventListener('scroll', spyHandler, { passive: true });
      updateActiveByScroll();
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
        var actions = U.el('div', { class: 'flex gap-8' }, [
          U.el('button', {
            class: 'btn btn-ghost btn-sm', type: 'button', text: '预览',
            onclick: function () { previewRecord(r); }
          }),
          U.el('button', {
            class: 'btn btn-ghost btn-sm', type: 'button', text: '补打',
            onclick: function () { openReprintSheet(r); }
          })
        ]);
        body.appendChild(U.el('div', { class: 'ep-record' }, [
          U.el('div', { class: 'ep-record-main' }, [
            U.el('div', { class: 'ep-material-name', text: r.materialName }),
            U.el('div', { class: 'ep-material-sub', text: '打印 ' + isoText(r.printedAt) + ' · 味道最佳 ' + (r.bestText || isoText(r.expiryAt)) }),
            U.el('div', { class: 'ep-material-sub', text: (r.categoryName || '未分类') + ' · ' + (r.storage || '—') + ' · ' + r.copies + ' 份 · ' + (r.operator || '—') })
          ]),
          actions
        ]));
      });
    }

    function openPrintSheet(m) {
      var chosen = 1;
      var mask = U.el('div', { class: 'ep-sheet-mask' });
      var sheet = U.el('div', { class: 'ep-sheet' });
      sheet.appendChild(U.el('div', { class: 'ep-sheet-title', text: '打印效期' }));
      sheet.appendChild(U.el('div', { class: 'ep-sheet-row' }, [
        U.el('span', { text: '二维码名称' }),
        U.el('strong', { text: String(m.qrName || m.name).replace(/（/g, '(').replace(/）/g, ')') })
      ]));

      var printedAt = new Date();
      var expiry = materialExpiryAt(m, printedAt, state.closeTime);
      var ready = new Date(printedAt.getTime() + (Number(m.readyHours) || 0) * 3600 * 1000);

      sheet.appendChild(U.el('div', { class: 'ep-sheet-row' }, [
        U.el('span', { text: '打印时间' }), U.el('strong', { text: fmtDateTime(printedAt) + '（当前时间）' })
      ]));
      if (m.labelType !== 'basic' && Number(m.readyHours) > 0) {
        sheet.appendChild(U.el('div', { class: 'ep-sheet-row' }, [
          U.el('span', { text: '可用时间' }),
          U.el('strong', { class: 'ep-sheet-expiry', text: cnDate(ready) + ' ' + hhmm(ready) })
        ]));
      }
      sheet.appendChild(U.el('div', { class: 'ep-sheet-row' }, [
        U.el('span', { text: m.labelType === 'basic' ? '有效期至' : '味道最佳' }),
        U.el('strong', { class: 'ep-sheet-expiry', text: bestTextOf(expiry, m) || '—' })
      ]));

      var opts = U.el('div', { class: 'ep-copies' });
      var customInput = U.el('input', { class: 'input mono', type: 'number', min: '1', max: '10', value: String(chosen), style: { width: '72px', textAlign: 'center' } });
      function updateChecks() {
        U.$$('.ep-copy', opts).forEach(function (x) {
          var n = Number(x.dataset.copies);
          var on = n > 0 ? n === chosen : chosen > 3;
          x.classList.toggle('active', on);
          x.querySelector('.ep-copy-check').innerHTML = on ? UI.icon('check', 16) : '';
        });
      }
      function choose(n) {
        chosen = Math.max(1, Math.min(10, parseInt(n, 10) || 1));
        if (String(customInput.value) !== String(chosen)) customInput.value = String(chosen);
        updateChecks();
      }
      [1, 2, 3].forEach(function (n) {
        var row = U.el('div', { class: 'ep-copy' + (n === chosen ? ' active' : ''), dataset: { copies: String(n) } }, [
          U.el('span', { text: n + '份' }),
          U.el('span', { class: 'ep-copy-check', html: n === chosen ? UI.icon('check', 16) : '' })
        ]);
        row.addEventListener('click', function () { choose(n); });
        opts.appendChild(row);
      });
      var customRow = U.el('div', { class: 'ep-copy ep-copy-custom', dataset: { copies: '' } }, [
        U.el('span', { text: '其他数量' }),
        U.el('div', { class: 'flex gap-8', style: { alignItems: 'center' } }, [
          customInput, U.el('span', { class: 'small muted', text: '份（1-10）' })
        ]),
        U.el('span', { class: 'ep-copy-check', html: '' })
      ]);
      customInput.addEventListener('input', function () {
        var n = parseInt(customInput.value, 10);
        if (n >= 1 && n <= 10) choose(n);
      });
      customRow.addEventListener('click', function (e) {
        if (e.target === customInput) return;
        customInput.focus();
      });
      opts.appendChild(customRow);
      sheet.appendChild(U.el('div', { class: 'ep-copies-card' }, [
        U.el('div', { class: 'ep-copies-title', text: '打印数量' }),
        opts
      ]));
      updateChecks();

      var ok = U.el('button', { class: 'btn btn-primary ep-sheet-ok', type: 'button', text: '确定' });
      ok.addEventListener('click', function () { close(); printMaterial(m, chosen); });
      sheet.appendChild(ok);
      mask.appendChild(sheet);
      mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
      document.body.appendChild(mask);
      document.body.classList.add('no-scroll');
      requestAnimationFrame(function () { mask.classList.add('show'); });

      function close() {
        mask.classList.remove('show');
        setTimeout(function () { mask.remove(); document.body.classList.remove('no-scroll'); }, 200);
      }
    }

    function openReprintSheet(r) {
      var chosen = Number(r.copies) >= 1 && Number(r.copies) <= 3 ? Number(r.copies) : 1;
      var mask = U.el('div', { class: 'ep-sheet-mask' });
      var sheet = U.el('div', { class: 'ep-sheet' });
      sheet.appendChild(U.el('div', { class: 'ep-sheet-title', text: '补打效期' }));
      sheet.appendChild(U.el('div', { class: 'ep-sheet-row' }, [
        U.el('span', { text: '物料' }), U.el('strong', { text: r.materialName })
      ]));
      sheet.appendChild(U.el('div', { class: 'ep-sheet-row' }, [
        U.el('span', { text: '二维码名称' }),
        U.el('strong', { text: String(r.qrName || r.materialName).replace(/（/g, '(').replace(/）/g, ')') })
      ]));
      sheet.appendChild(U.el('div', { class: 'ep-sheet-row' }, [
        U.el('span', { text: '打印时间' }), U.el('strong', { text: nowText() + '（当前时间）' })
      ]));
      if (r.readyAt) {
        sheet.appendChild(U.el('div', { class: 'ep-sheet-row' }, [
          U.el('span', { text: '可用时间' }), U.el('strong', { text: isoText(r.readyAt) })
        ]));
      }
      sheet.appendChild(U.el('div', { class: 'ep-sheet-row' }, [
        U.el('span', { text: '味道最佳' }), U.el('strong', { text: r.bestText || isoText(r.expiryAt) || '—' })
      ]));

      var opts = U.el('div', { class: 'ep-copies' });
      var customInput = U.el('input', { class: 'input mono', type: 'number', min: '1', max: '10', value: String(chosen), style: { width: '72px', textAlign: 'center' } });
      function updateChecks() {
        U.$$('.ep-copy', opts).forEach(function (x) {
          var n = Number(x.dataset.copies);
          var on = n > 0 ? n === chosen : chosen > 3;
          x.classList.toggle('active', on);
          x.querySelector('.ep-copy-check').innerHTML = on ? UI.icon('check', 16) : '';
        });
      }
      function choose(n) {
        chosen = Math.max(1, Math.min(10, parseInt(n, 10) || 1));
        if (String(customInput.value) !== String(chosen)) customInput.value = String(chosen);
        updateChecks();
      }
      [1, 2, 3].forEach(function (n) {
        var row = U.el('div', { class: 'ep-copy' + (n === chosen ? ' active' : ''), dataset: { copies: String(n) } }, [
          U.el('span', { text: n + '份' }),
          U.el('span', { class: 'ep-copy-check', html: n === chosen ? UI.icon('check', 16) : '' })
        ]);
        row.addEventListener('click', function () { choose(n); });
        opts.appendChild(row);
      });
      var customRow = U.el('div', { class: 'ep-copy ep-copy-custom', dataset: { copies: '' } }, [
        U.el('span', { text: '其他数量' }),
        U.el('div', { class: 'flex gap-8', style: { alignItems: 'center' } }, [
          customInput, U.el('span', { class: 'small muted', text: '份（1-10）' })
        ]),
        U.el('span', { class: 'ep-copy-check', html: '' })
      ]);
      customInput.addEventListener('input', function () {
        var n = parseInt(customInput.value, 10);
        if (n >= 1 && n <= 10) choose(n);
      });
      customRow.addEventListener('click', function (e) {
        if (e.target === customInput) return;
        customInput.focus();
      });
      opts.appendChild(customRow);
      sheet.appendChild(U.el('div', { class: 'ep-copies-card' }, [
        U.el('div', { class: 'ep-copies-title', text: '打印数量' }),
        opts
      ]));
      updateChecks();

      var ok = U.el('button', { class: 'btn btn-primary ep-sheet-ok', type: 'button', text: '补打' });
      ok.addEventListener('click', function () { close(); reprint(r, chosen); });
      sheet.appendChild(ok);
      mask.appendChild(sheet);
      mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
      document.body.appendChild(mask);
      document.body.classList.add('no-scroll');
      requestAnimationFrame(function () { mask.classList.add('show'); });

      function close() {
        mask.classList.remove('show');
        setTimeout(function () { mask.remove(); document.body.classList.remove('no-scroll'); }, 200);
      }
    }

    /* 历史打印记录预览：按记录快照还原标签版式 */
    function previewRecord(r) {
      var isBasic = !r.labelType || r.labelType === 'basic';
      var label = U.el('div', {
        style: {
          width: '330px', maxWidth: '100%', aspectRatio: '5 / 3', boxSizing: 'border-box',
          background: '#fff', color: '#111', border: '1px solid var(--line)', borderRadius: '6px',
          padding: '12px 16px', fontFamily: 'monospace', overflow: 'hidden'
        }
      });
      var rows;
      if (isBasic) {
        rows = [
          { text: r.materialName, size: '12px', bold: true },
          { text: '到期 ' + isoText(r.expiryAt), size: '11px' },
          { text: '储存 ' + (r.storage || '—'), size: '11px' },
          { text: r.categoryName || '—', size: '11px' },
          { text: '本门店', size: '11px' },
          { text: '打印 ' + isoText(r.printedAt), size: '11px' }
        ];
      } else {
        var role = { marinate: '腌制完成', thaw: '解冻时间', thaw_water: '解冻出水', sauce: '开封时间' }[r.labelType] || '打印时间';
        rows = [
          { text: r.materialName, size: '14px', bold: true },
          { text: role + '：' + isoText(r.printedAt), size: '11px' },
          { text: '可用时间：' + (r.readyAt ? isoText(r.readyAt) : '—'), size: '11px' },
          { text: '味道最佳：' + (r.bestText || isoText(r.expiryAt)), size: '11px' }
        ];
      }
      rows.forEach(function (x) {
        label.appendChild(U.el('div', { text: x.text, style: { fontSize: x.size, fontWeight: x.bold ? '700' : '400', lineHeight: '1.45' } }));
      });
      if (!isBasic) {
        label.appendChild(qrMock());
        label.appendChild(U.el('div', { text: '二维码示意', style: { fontSize: '10px', textAlign: 'center', color: '#888', marginTop: '2px' } }));
      }
      UI.openModal({
        title: '标签预览',
        subtitle: '50×30mm · 历史打印记录',
        body: U.el('div', { style: { display: 'flex', justifyContent: 'center', padding: '6px 0 2px' } }, [label]),
        footer: [{ text: '关闭', class: 'btn-ghost' }]
      });
    }

    function printMaterial(m, copies) {
      UI.toast('正在发送打印…', '', 1500);
      api.publicExpiryPrint({ id: m.id, copies: copies }).then(function (res) {
        UI.toast('已发送到打印机（' + (res.copies || copies) + ' 份）', 'success', 2600);
      }).catch(function (e) {
        UI.toast(e.message || '打印失败', 'error', 6000);
      });
    }

    function reprint(r, copies) {
      UI.toast('正在补打…', '', 1500);
      api.publicExpiryPrintReprint({ id: r.id, copies: copies }).then(function (res) {
        UI.toast('补打已发送（' + (res.copies || copies) + ' 份）', 'success', 2600);
        loadRecords();
      }).catch(function (e) {
        UI.toast(e.message || '补打失败', 'error', 6000);
      });
    }
  };
})();
