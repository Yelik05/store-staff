/* 管理端 — 效期配置（超级管理员） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['admin-expiry'] = function () {
    var state = { categories: [], materials: [], printMaterials: [], printError: '', closeTime: '23:00', selected: {}, loaded: false, tab: 'base' };
    var content = U.el('div');
    content.appendChild(Layout.adminTabs([
      { key: 'tasks', label: '任务管理', href: 'admin-tasks.html' },
      { key: 'expiry', label: '效期管理', href: 'admin-expiry.html' }
    ], 'expiry'));
    content.appendChild(U.el('div', { class: 'page-head' }, [
      U.el('h1', { text: '效期配置' }),
      U.el('p', { text: '仅店长（超级管理员）可维护：门店默认打烊时间、效期分类、原物料到期方式、启用状态与排序；「效期打印物料」在独立页签中维护。停用后不再出现在员工端，历史记录保留。' })
    ]));
    var body = U.el('div');
    content.appendChild(body);
    Layout.adminShell({ title: '效期配置', active: 'admin-expiry' }, content);
    load();

    function load() {
      body.innerHTML = '';
      body.appendChild(UI.skeleton(3));
      state.printError = '';
      Promise.all([
        api.expiryAdminData(),
        api.expiryPrintAdminData().catch(function (e) {
          state.printError = e.message || '打印物料加载失败';
          return { materials: [] };
        })
      ]).then(function (res) {
        state.categories = res[0].categories || [];
        state.materials = res[0].materials || [];
        state.closeTime = res[0].closeTime || '23:00';
        state.printMaterials = res[1].materials || [];
        state.selected = {};
        state.loaded = true;
        render();
      }).catch(function (e) {
        body.innerHTML = '';
        body.appendChild(UI.errorState({ message: e.message, onRetry: load }));
      });
    }

    function catName(id) {
      var c = state.categories.filter(function (x) { return x.id === id; })[0];
      return c ? c.name : '—';
    }

    function render() {
      body.innerHTML = '';
      var tabs = U.el('div', { class: 'tabs' });
      [['base', '效期管理'], ['print', '效期打印物料']].forEach(function (x) {
        var b = U.el('button', {
          class: 'tab' + (state.tab === x[0] ? ' active' : ''), type: 'button', text: x[1],
          onclick: function () { state.tab = x[0]; render(); }
        });
        tabs.appendChild(b);
      });
      body.appendChild(tabs);
      if (state.tab === 'print') {
        body.appendChild(printMaterialCard());
        return;
      }
      body.appendChild(closeTimeCard());
      body.appendChild(categoryCard());
      body.appendChild(materialCard());
    }

    /* 门店默认打烊时间：仅「默认打烊到期」的原物料使用，员工端只需选日期 */
    function closeTimeCard() {
      var card = U.el('div', { class: 'card' });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', {}, [
          U.el('div', { class: 'card-title', text: '门店默认打烊时间' }),
          U.el('div', { class: 'small muted', text: '标记「默认打烊到期」的原物料，员工端只需选择到期日期，时间自动取该时刻；修改后新登记按新时间生效，已登记记录不变。' })
        ])
      ]));
      var input = U.el('input', { class: 'input', type: 'time', value: state.closeTime || '23:00', style: { maxWidth: '150px' } });
      var save = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '保存' });
      save.addEventListener('click', function () {
        if (!input.value) { UI.toast('请选择打烊时间', 'error'); return; }
        UI.btnLoading(save, true, '保存中…');
        api.expirySaveCloseTime({ closeTime: input.value }).then(function (res) {
          UI.btnLoading(save, false);
          state.closeTime = res.closeTime || input.value;
          UI.toast('已保存默认打烊时间', 'success');
          load();
        }).catch(function (e) { UI.btnLoading(save, false); UI.toast(e.message, 'error'); });
      });
      card.appendChild(U.el('div', { class: 'card-body flex gap-8 wrap', style: { alignItems: 'center' } }, [input, save]));
      return card;
    }

    function categoryCard() {
      var card = U.el('div', { class: 'card' });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '效期分类' }),
        U.el('button', {
          class: 'btn btn-primary btn-sm', type: 'button', text: '新增分类',
          onclick: function () { openCategory(null); }
        })
      ]));
      var wrap = U.el('div', { class: 'table-wrap' });
      var table = U.el('table', { class: 'data-table' });
      table.innerHTML = '<thead><tr><th>排序</th><th>置顶</th><th>分类名称</th><th>状态</th><th>操作</th></tr></thead>';
      var tbody = U.el('tbody');
      if (!state.categories.length) {
        tbody.appendChild(U.el('tr', {}, [U.el('td', { colspan: 5, class: 'small muted', text: '暂无分类' })]));
      }
      state.categories.forEach(function (c) {
        tbody.appendChild(U.el('tr', {}, [
          U.el('td', { class: 'mono', text: String(c.sortOrder || 0) }),
          U.el('td', {}, [UI.badge(c.pinned ? '置顶' : '普通', c.pinned ? 'warn' : 'muted')]),
          U.el('td', { text: c.name }),
          U.el('td', {}, [UI.badge(c.enabled ? '启用' : '停用', c.enabled ? 'success' : 'muted')]),
          U.el('td', {}, [U.el('div', { class: 'table-actions' }, [
            U.el('button', { class: 'btn btn-text', type: 'button', text: '编辑', onclick: function () { openCategory(c); } }),
            U.el('button', {
              class: 'btn btn-text', type: 'button', text: c.pinned ? '取消置顶' : '置顶',
              onclick: function () { toggleCategoryPinned(c); }
            }),
            U.el('button', {
              class: 'btn btn-text', type: 'button', text: c.enabled ? '停用' : '启用',
              onclick: function () { toggleCategory(c); }
            }),
            U.el('button', { class: 'btn-text danger', type: 'button', text: '删除', onclick: function () { removeCategory(c); } })
          ])])
        ]));
      });
      table.appendChild(tbody);
      wrap.appendChild(table);
      card.appendChild(wrap);
      return card;
    }

    function materialCard() {
      var card = U.el('div', { class: 'card' });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '原物料' }),
        U.el('div', { class: 'flex gap-8' }, [
          U.el('button', {
            class: 'btn btn-ghost btn-sm', type: 'button', text: '批量维护',
            onclick: function () { openBulk(); }
          }),
          U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '新增原物料', onclick: function () { openMaterial(null); } })
        ])
      ]));
      var wrap = U.el('div', { class: 'table-wrap' });
      var table = U.el('table', { class: 'data-table' });
      table.innerHTML = '<thead><tr><th style="width:36px;"></th><th>分类</th><th>原物料</th><th>效期方式</th><th>排序</th><th>状态</th><th>操作</th></tr></thead>';
      var tbody = U.el('tbody');
      if (!state.materials.length) {
        tbody.appendChild(U.el('tr', {}, [U.el('td', { colspan: 7, class: 'small muted', text: '暂无原物料' })]));
      }
      state.materials.forEach(function (m) {
        var cb = U.el('input', { type: 'checkbox', checked: !!state.selected[m.id] });
        cb.addEventListener('change', function () { state.selected[m.id] = cb.checked; });
        var rule = m.closeDue ? '打烊到期' : '手动选择';
        tbody.appendChild(U.el('tr', {}, [
          U.el('td', {}, [cb]),
          U.el('td', { text: catName(m.categoryId) }),
          U.el('td', {}, [
            U.el('div', { text: m.name }),
            m.remark ? U.el('div', { class: 'small muted', text: m.remark }) : null
          ]),
          U.el('td', { text: rule }),
          U.el('td', { class: 'mono', text: String(m.sortOrder || 0) }),
          U.el('td', {}, [UI.badge(m.enabled ? '启用' : '停用', m.enabled ? 'success' : 'muted')]),
          U.el('td', {}, [U.el('div', { class: 'table-actions' }, [
            U.el('button', { class: 'btn btn-text', type: 'button', text: '编辑', onclick: function () { openMaterial(m); } }),
            U.el('button', {
              class: 'btn btn-text', type: 'button', text: m.enabled ? '停用' : '启用',
              onclick: function () { toggleMaterial(m); }
            }),
            U.el('button', { class: 'btn-text danger', type: 'button', text: '删除', onclick: function () { removeMaterial(m); } })
          ])])
        ]));
      });
      table.appendChild(tbody);
      wrap.appendChild(table);
      card.appendChild(wrap);
      return card;
    }

    /* 效期打印物料：独立于扫一扫录入的效期分类与原物料 */
    function printShelfText(m) {
      if (m.expiryMode === 'closing') {
        var d = Number(m.shelfLifeDays) || 0;
        if (d === 0) return '当日打烊';
        return (d === 1 ? '次日' : d + '天后') + '打烊';
      }
      var h = Number(m.shelfLifeHours) || 0;
      return h > 0 && h % 24 === 0 ? '打印后' + (h / 24) + '天' : '打印后' + h + '小时';
    }

    function printLabelTypeText(t) {
      return t === 'marinate' ? '腌制' : t === 'thaw' ? '解冻产品' : t === 'thaw_water' ? '解冻出水' : t === 'sauce' ? '开封' : '基础';
    }

    function printFormatText(m) {
      if (m.expiryMode !== 'closing') return '';
      return '打烊';
    }

    function printMaterialCard() {
      var card = U.el('div', { class: 'card' });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', {}, [
          U.el('div', { class: 'card-title', text: '效期打印物料' }),
          U.el('div', { class: 'small muted', text: '仅用于「效期打印」页面，与扫一扫录入使用的效期分类、原物料完全独立。' })
        ]),
        U.el('button', {
          class: 'btn btn-primary btn-sm', type: 'button', text: '新增打印物料',
          onclick: function () { openPrintMaterial(null); }
        })
      ]));
      if (state.printError) {
        card.appendChild(U.el('div', { class: 'card-body' }, [
          U.el('div', { class: 'alert alert-warn', text: '打印物料数据加载失败：' + state.printError + '，请确认已执行最新数据库迁移。' })
        ]));
        return card;
      }
      var wrap = U.el('div', { class: 'table-wrap' });
      var table = U.el('table', { class: 'data-table' });
      table.innerHTML = '<thead><tr><th>物料</th><th>储存</th><th>标签内容</th><th>有效期</th><th>味道最佳显示</th><th>排序</th><th>状态</th><th>操作</th></tr></thead>';
      var tbody = U.el('tbody');
      if (!state.printMaterials.length) {
        tbody.appendChild(U.el('tr', {}, [U.el('td', { colspan: 8, class: 'small muted', text: '暂无打印物料，点击右上角新增' })]));
      }
      var groups = [];
      var groupMap = {};
      var groupOrder = [];
      state.categories.forEach(function (c) {
        if (!groupMap[c.name]) { groupMap[c.name] = []; groupOrder.push(c.name); }
      });
      state.printMaterials.forEach(function (m) {
        var names = m.categoryNames && m.categoryNames.length ? m.categoryNames : [m.categoryName || '未分类'];
        names.forEach(function (name) {
          name = name || '未分类';
          if (!groupMap[name]) { groupMap[name] = []; groupOrder.push(name); }
          groupMap[name].push(m);
        });
      });
      groupOrder.forEach(function (name) {
        if (groupMap[name].length) groups.push({ name: name, items: groupMap[name] });
      });
      groups.forEach(function (g) {
        tbody.appendChild(U.el('tr', { class: 'table-group-row' }, [
          U.el('td', { colspan: 8, text: g.name + ' · ' + g.items.length + ' 项' })
        ]));
        g.items.forEach(function (m) {
          tbody.appendChild(U.el('tr', {}, [
            U.el('td', { text: m.name }),
            U.el('td', { text: m.storage || '—' }),
            U.el('td', { text: printLabelTypeText(m.labelType) }),
            U.el('td', { text: printShelfText(m) }),
            U.el('td', { text: printFormatText(m) || '—' }),
            U.el('td', { class: 'mono', text: String(m.sortOrder || 0) }),
            U.el('td', {}, [UI.badge(m.enabled ? '启用' : '停用', m.enabled ? 'success' : 'muted')]),
            U.el('td', {}, [U.el('div', { class: 'table-actions' }, [
              U.el('button', { class: 'btn btn-text', type: 'button', text: '预览', onclick: function () { previewPrintMaterial(m); } }),
              U.el('button', { class: 'btn btn-text', type: 'button', text: '编辑', onclick: function () { openPrintMaterial(m); } }),
              U.el('button', {
                class: 'btn btn-text', type: 'button', text: m.enabled ? '停用' : '启用',
                onclick: function () { togglePrintMaterial(m); }
              }),
              U.el('button', { class: 'btn-text danger', type: 'button', text: '删除', onclick: function () { removePrintMaterial(m); } })
            ])])
          ]));
        });
      });
      table.appendChild(tbody);
      wrap.appendChild(table);
      card.appendChild(wrap);
      return card;
    }

    /* 标签版式预览：按 50×30mm 标签的实际排版比例展示文字与二维码位置 */
    function previewPrintMaterial(m) {
      function pad(n) { return n < 10 ? '0' + n : '' + n; }
      function fmt(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
      function fmtDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
      function roleText(type) {
        return { marinate: '腌制完成', thaw: '解冻时间', thaw_water: '解冻出水', sauce: '开封时间' }[type] || '';
      }
      var now = new Date();
      var nowText = fmt(now);
      var close = state.closeTime || '23:00';
      var dueText = '';
      var bestText = '';
      if (m.expiryMode === 'closing') {
        var dueDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (Number(m.shelfLifeDays) || 0));
        var date = fmtDate(dueDay);
        dueText = date + ' ' + close;
        bestText = (dueDay.getFullYear() + '年' + (dueDay.getMonth() + 1) + '月' + dueDay.getDate() + '日') + ' 打烊';
      } else {
        dueText = fmt(new Date(now.getTime() + (Number(m.shelfLifeHours) || 0) * 3600000));
        bestText = dueText;
      }
      var readyText = fmt(new Date(now.getTime() + (Number(m.readyHours) || 0) * 3600000));
      var title = m.name;
      var label = U.el('div', {
        style: {
          width: '330px', maxWidth: '100%', aspectRatio: '5 / 3', boxSizing: 'border-box',
          background: '#fff', color: '#111', border: '1px solid var(--line)', borderRadius: '6px',
          padding: '12px 16px', fontFamily: 'monospace', overflow: 'hidden'
        }
      });
      var rows = [];
      if (m.labelType && m.labelType !== 'basic') {
        rows = [
          { text: title, size: '14px', bold: true },
          { text: roleText(m.labelType) + '：' + nowText, size: '11px' }
        ];
        if (Number(m.readyHours) > 0) rows.push({ text: '可用时间：' + readyText, size: '11px' });
        rows.push({ text: '味道最佳：' + bestText, size: '11px' });
      } else {
        rows = [
          { text: m.name, size: '12px', bold: true },
          { text: '到期 ' + (m.expiryMode === 'closing' ? bestText : dueText), size: '11px' },
          { text: '储存 ' + (m.storage || '—'), size: '11px' },
          { text: (m.categoryNames && m.categoryNames.length ? m.categoryNames : [m.categoryName || '—']).join('、'), size: '11px' },
          { text: '本门店', size: '11px' },
          { text: '打印 ' + nowText, size: '11px' }
        ];
      }
      rows.forEach(function (r) {
        label.appendChild(U.el('div', { text: r.text, style: { fontSize: r.size, fontWeight: r.bold ? '700' : '400', lineHeight: '1.45' } }));
      });
      if (m.labelType && m.labelType !== 'basic') {
        var qr = U.el('div', {
          style: {
            width: '58px', height: '58px', margin: '6px auto 0', border: '1px solid #ddd',
            backgroundImage: 'repeating-conic-gradient(#111 0% 25%, #fff 0% 50%)',
            backgroundSize: '10px 10px'
          }
        });
        label.appendChild(qr);
        label.appendChild(U.el('div', { text: '二维码示意', style: { fontSize: '10px', textAlign: 'center', color: '#888', marginTop: '2px' } }));
      }
      UI.openModal({
        title: '标签预览',
        subtitle: '50×30mm · 以实际打印时间为准，二维码实际打印时生成',
        body: U.el('div', { style: { display: 'flex', justifyContent: 'center', padding: '6px 0 2px' } }, [label]),
        footer: [{ text: '关闭', class: 'btn-ghost' }]
      });
    }

    function openPrintMaterial(m) {
      var isNew = !m;
      if (!state.categories.length) { UI.toast('请先在「效期管理」中新增效期分类', 'error'); return; }
      var mode = !isNew && m.expiryMode === 'closing' ? 'closing' : 'hours';
      var hours = isNew ? 72 : (Number(m.shelfLifeHours) || 24);
      var unit = hours > 0 && hours % 24 === 0 ? 'day' : 'hour';
      var val = unit === 'day' ? hours / 24 : hours;
      var days = !isNew ? (Number(m.shelfLifeDays) || 0) : 0;
      var labelType = !isNew && m.labelType ? m.labelType : 'basic';
      var readyHours = !isNew && m.readyHours !== undefined ? Number(m.readyHours) : 3;
      var selectedCats = !isNew && m.categoryNames && m.categoryNames.length
        ? m.categoryNames.slice()
        : (!isNew && m.categoryName ? [m.categoryName] : []);
      var catBoxes = state.categories.map(function (c) {
        var checked = selectedCats.indexOf(c.name) >= 0;
        return '<label class="checkbox"><input type="checkbox" name="categoryNames" value="' + U.esc(c.name) + '"' + (checked ? ' checked' : '') + '> ' + U.esc(c.name) + (c.enabled ? '' : '（已停用）') + '</label>';
      }).join('');
      var form = U.el('form', { class: 'form-stack', onsubmit: function (e) { e.preventDefault(); } });
      form.innerHTML =
        '<div class="field" data-field="categoryNames"><label class="field-label">分类（可多选） <i class="req">*</i></label>' +
        '<div class="flex gap-8 wrap">' + catBoxes + '</div><div class="error-text"></div></div>' +
        '<div class="field" data-field="name"><label class="field-label">物料名称 <i class="req">*</i></label>' +
        '<input class="input" name="name" maxlength="40" value="' + U.esc(isNew ? '' : m.name) + '"><div class="error-text"></div></div>' +
        '<div class="field"><label class="field-label">二维码名称</label>' +
        '<input class="input" name="qrName" maxlength="60" value="' + U.esc(isNew ? '' : (m.qrName || '')) + '" placeholder="二维码内 boomName 显示的名称，留空则与物料名称一致"></div>' +
        '<div class="form-grid two">' +
        '<div class="field"><label class="field-label">效期类型</label><select class="select" name="expiryMode">' +
        '<option value="hours"' + (mode === 'hours' ? ' selected' : '') + '>按小时</option>' +
        '<option value="closing"' + (mode === 'closing' ? ' selected' : '') + '>打烊到期</option></select></div>' +
        '<div class="field"><label class="field-label">标签内容</label><select class="select" name="labelType">' +
        '<option value="basic"' + (labelType === 'basic' ? ' selected' : '') + '>基础</option>' +
        '<option value="marinate"' + (labelType === 'marinate' ? ' selected' : '') + '>腌制</option>' +
        '<option value="thaw"' + (labelType === 'thaw' ? ' selected' : '') + '>解冻产品</option>' +
        '<option value="thaw_water"' + (labelType === 'thaw_water' ? ' selected' : '') + '>解冻出水</option>' +
        '<option value="sauce"' + (labelType === 'sauce' ? ' selected' : '') + '>开封（酱料/浓浆）</option></select></div>' +
        '</div>' +
        '<div class="field" data-box="hoursBox"><label class="field-label">效期时长</label><div class="flex gap-8">' +
        '<input class="input mono" type="number" min="1" name="lifeValue" value="' + val + '" style="flex:1;">' +
        '<select class="select" name="lifeUnit" style="width:80px;"><option value="day"' + (unit === 'day' ? ' selected' : '') + '>天</option><option value="hour"' + (unit === 'hour' ? ' selected' : '') + '>小时</option></select>' +
        '</div></div>' +
        '<div class="field" data-box="closingBox"><label class="field-label">打烊到期</label><div class="flex gap-8">' +
        '<input class="input mono" type="number" min="0" max="365" name="lifeDays" value="' + days + '" style="flex:1;">' +
        '<span class="small muted" style="align-self:center;">天后打烊（0=当日打烊，按门店打烊时间到期）</span>' +
        '</div></div>' +
        '<div class="field" data-box="readyBox"><label class="field-label">可用时间</label><div class="flex gap-8">' +
        '<span class="small muted" style="align-self:center;">打印后</span>' +
        '<input class="input mono" type="number" min="0" max="72" name="readyHours" value="' + readyHours + '" style="max-width:110px;">' +
        '<span class="small muted" style="align-self:center;">小时可用（填 0 则标签不显示可用时间）</span></div></div>' +
        '<div class="form-grid two">' +
        '<div class="field"><label class="field-label">储存要求</label><input class="input" name="storage" maxlength="20" value="' + U.esc(isNew ? '' : (m.storage || '')) + '" placeholder="如：冷藏"></div>' +
        '<div class="field"><label class="field-label">排序</label><input class="input mono" type="number" name="sortOrder" value="' + (isNew ? (state.printMaterials.length + 1) : (m.sortOrder || 0)) + '"></div>' +
        '</div>' +
        '<div class="field"><label class="field-label">状态</label><label class="checkbox"><input type="checkbox" name="enabled" ' + (!isNew && !m.enabled ? '' : 'checked') + '> 启用</label></div>';

      var modeSel = form.querySelector('[name="expiryMode"]');
      var typeSel = form.querySelector('[name="labelType"]');
      function syncForm() {
        var closing = modeSel.value === 'closing';
        form.querySelector('[data-box="hoursBox"]').style.display = closing ? 'none' : '';
        form.querySelector('[data-box="closingBox"]').style.display = closing ? '' : 'none';
        form.querySelector('[data-box="readyBox"]').style.display = typeSel.value !== 'basic' ? '' : 'none';
      }
      modeSel.addEventListener('change', syncForm);
      typeSel.addEventListener('change', syncForm);
      syncForm();

      UI.openModal({
        title: isNew ? '新增打印物料' : '编辑打印物料',
        body: form,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '保存', class: 'btn-primary',
            onClick: function (btn, close) {
              var fd = new FormData(form);
              var categoryNames = [];
              U.$$('input[name="categoryNames"]:checked', form).forEach(function (cb) { categoryNames.push(cb.value); });
              var name = String(fd.get('name') || '').trim();
              var modeVal = String(fd.get('expiryMode') || 'hours');
              var isClosing = modeVal === 'closing';
              var lifeValue = Number(fd.get('lifeValue')) || 0;
              var lifeUnit = fd.get('lifeUnit');
              var labelTypeVal = String(fd.get('labelType') || 'basic');
              var readyVal = parseInt(fd.get('readyHours'), 10);
              if (isNaN(readyVal)) readyVal = 2;
              var shelfLifeDays = isClosing ? Math.round(Number(fd.get('lifeDays')) || 0) : 0;
              var shelfLifeHours = isClosing ? 0 : (lifeUnit === 'day' ? Math.round(lifeValue * 24) : Math.round(lifeValue));
              if (!categoryNames.length) { V.applyFieldError(form, 'categoryNames', '请至少选择一个分类'); return false; }
              if (!name) { V.applyFieldError(form, 'name', '请填写物料名称'); return false; }
              if (!isClosing && (shelfLifeHours < 1 || shelfLifeHours > 8760)) { UI.toast('效期时长需在 1 小时到 365 天之间', 'error'); return false; }
              if (isClosing && (shelfLifeDays < 0 || shelfLifeDays > 365)) { UI.toast('打烊到期天数需在 0 到 365 天之间', 'error'); return false; }
              if (readyVal < 0 || readyVal > 72) { UI.toast('可用时间需在 0 到 72 小时之间', 'error'); return false; }
              UI.btnLoading(btn, true, '保存中…');
              api.expiryPrintMaterialSave({
                id: isNew ? '' : m.id,
                categoryNames: categoryNames,
                name: name,
                qrName: String(fd.get('qrName') || '').trim(),
                storage: String(fd.get('storage') || '').trim(),
                expiryMode: modeVal,
                shelfLifeHours: shelfLifeHours,
                shelfLifeDays: shelfLifeDays,
                readyHours: readyVal,
                labelType: labelTypeVal,
                sortOrder: Number(fd.get('sortOrder')) || 0,
                enabled: fd.get('enabled') === 'on'
              }).then(function () {
                UI.btnLoading(btn, false);
                close();
                UI.toast('已保存', 'success');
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
    }

    function togglePrintMaterial(m) {
      api.expiryPrintMaterialSave({
        id: m.id,
        categoryNames: m.categoryNames && m.categoryNames.length ? m.categoryNames : [m.categoryName],
        name: m.name, qrName: m.qrName || '', storage: m.storage,
        expiryMode: m.expiryMode || 'hours', shelfLifeHours: m.shelfLifeHours || 0,
        shelfLifeDays: m.shelfLifeDays || 0, readyHours: m.readyHours || 0,
        labelType: m.labelType || 'basic', sortOrder: m.sortOrder, enabled: !m.enabled
      }).then(function () {
        UI.toast(m.enabled ? '已停用' : '已启用', 'success');
        load();
      }).catch(function (e) { UI.toast(e.message, 'error'); });
    }

    function removePrintMaterial(m) {
      UI.confirm({
        title: '删除打印物料',
        message: '确认删除「' + m.name + '」？删除后员工端不再显示该物料。',
        detail: '历史打印记录会保留物料名称，不受影响。',
        confirmText: '删除', danger: true
      }).then(function (ok) {
        if (!ok) return;
        api.expiryPrintMaterialDelete({ id: m.id }).then(function () {
          UI.toast('已删除', 'success');
          load();
        }).catch(function (e) { UI.toast(e.message, 'error'); });
      });
    }

    function openCategory(c) {
      var isNew = !c;
      var form = U.el('form', { class: 'form-stack', onsubmit: function (e) { e.preventDefault(); } });
      form.innerHTML =
        '<div class="field" data-field="name"><label class="field-label">分类名称 <i class="req">*</i></label>' +
        '<input class="input" name="name" maxlength="20" value="' + U.esc(isNew ? '' : c.name) + '" placeholder="如：冷藏 / 常温 / 冷冻"><div class="error-text"></div></div>' +
        '<div class="field"><label class="field-label">置顶</label><label class="checkbox"><input type="checkbox" name="pinned" ' + (!isNew && c.pinned ? 'checked' : '') + '> 在打印效期页置顶显示</label></div>' +
        '<div class="form-grid two">' +
        '<div class="field"><label class="field-label">排序</label><input class="input mono" type="number" name="sortOrder" value="' + (isNew ? (state.categories.length + 1) : (c.sortOrder || 0)) + '"></div>' +
        '<div class="field"><label class="field-label">状态</label><label class="checkbox"><input type="checkbox" name="enabled" ' + (!isNew && !c.enabled ? '' : 'checked') + '> 启用</label></div>' +
        '</div>';
      UI.openModal({
        title: isNew ? '新增效期分类' : '编辑效期分类',
        body: form,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '保存', class: 'btn-primary',
            onClick: function (btn, close) {
              var fd = new FormData(form);
              var payload = {
                id: isNew ? '' : c.id,
                name: String(fd.get('name') || '').trim(),
                sortOrder: Number(fd.get('sortOrder')) || 0,
                pinned: fd.get('pinned') === 'on',
                enabled: fd.get('enabled') === 'on'
              };
              if (!payload.name) { V.applyFieldError(form, 'name', '请填写分类名称'); return false; }
              UI.btnLoading(btn, true, '保存中…');
              api.expirySaveCategory(payload).then(function () {
                UI.btnLoading(btn, false);
                close();
                UI.toast('已保存', 'success');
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
    }

    function openMaterial(m) {
      var isNew = !m;
      var opts = state.categories.map(function (c) {
        return '<option value="' + c.id + '"' + (!isNew && m.categoryId === c.id ? ' selected' : '') + '>' + U.esc(c.name) + (c.enabled ? '' : '（已停用）') + '</option>';
      }).join('');
      if (!opts) { UI.toast('请先新增效期分类', 'error'); return; }
      var form = U.el('form', { class: 'form-stack', onsubmit: function (e) { e.preventDefault(); } });
      form.innerHTML =
        '<div class="field"><label class="field-label">所属分类 <i class="req">*</i></label><select class="select" name="categoryId">' + opts + '</select></div>' +
        '<div class="field" data-field="name"><label class="field-label">原物料名称 <i class="req">*</i></label>' +
        '<input class="input" name="name" maxlength="40" value="' + U.esc(isNew ? '' : m.name) + '"><div class="error-text"></div></div>' +
        '<div class="field"><label class="field-label">到期方式</label>' +
        '<label class="checkbox"><input type="checkbox" name="closeDue" ' + (!isNew && m.closeDue ? 'checked' : '') + '> 默认打烊到期（员工端只需选日期，时间取门店默认打烊时间）</label></div>' +
        '<div class="form-grid two">' +
        '<div class="field"><label class="field-label">排序</label><input class="input mono" type="number" name="sortOrder" value="' + (isNew ? (state.materials.length + 1) : (m.sortOrder || 0)) + '"></div>' +
        '<div class="field"><label class="field-label">状态</label><label class="checkbox"><input type="checkbox" name="enabled" ' + (!isNew && !m.enabled ? '' : 'checked') + '> 启用</label></div>' +
        '</div>' +
        '<div class="field"><label class="field-label">备注</label><input class="input" name="remark" maxlength="200" value="' + U.esc(isNew ? '' : (m.remark || '')) + '"></div>';
      UI.openModal({
        title: isNew ? '新增原物料' : '编辑原物料',
        body: form,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '保存', class: 'btn-primary',
            onClick: function (btn, close) {
              var fd = new FormData(form);
              var payload = {
                id: isNew ? '' : m.id,
                categoryId: fd.get('categoryId'),
                name: String(fd.get('name') || '').trim(),
                closeDue: fd.get('closeDue') === 'on',
                sortOrder: Number(fd.get('sortOrder')) || 0,
                enabled: fd.get('enabled') === 'on',
                remark: fd.get('remark') || ''
              };
              if (!payload.name) { V.applyFieldError(form, 'name', '请填写原物料名称'); return false; }
              UI.btnLoading(btn, true, '保存中…');
              api.expirySaveMaterial(payload).then(function () {
                UI.btnLoading(btn, false);
                close();
                UI.toast('已保存', 'success');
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
    }

    function openBulk() {
      var ids = Object.keys(state.selected).filter(function (id) { return state.selected[id]; });
      if (!ids.length) { UI.toast('请先勾选原物料', 'error'); return; }
      var opts = state.categories.map(function (c) {
        return '<option value="' + c.id + '">' + U.esc(c.name) + '</option>';
      }).join('');
      var form = U.el('form', { class: 'form-stack', onsubmit: function (e) { e.preventDefault(); } });
      form.innerHTML =
        '<div class="alert alert-info">已选择 ' + ids.length + ' 项原物料，可批量启用/停用或调整所属分类。</div>' +
        '<div class="field"><label class="field-label">批量操作</label>' +
        '<select class="select" name="action"><option value="enable">启用</option><option value="disable">停用</option><option value="category">调整分类</option></select></div>' +
        '<div class="field"><label class="field-label">目标分类（调整分类时必选）</label><select class="select" name="categoryId">' + opts + '</select></div>';
      UI.openModal({
        title: '批量维护原物料',
        body: form,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '应用', class: 'btn-primary',
            onClick: function (btn, close) {
              var fd = new FormData(form);
              var action = fd.get('action');
              var payload = { ids: ids };
              if (action === 'category') payload.categoryId = fd.get('categoryId');
              else payload.enabled = action === 'enable';
              UI.btnLoading(btn, true, '处理中…');
              api.expiryBulkMaterials(payload).then(function (res) {
                UI.btnLoading(btn, false);
                close();
                UI.toast('已更新 ' + res.updated + ' 项', 'success');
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
    }

    function toggleCategory(c) {
      api.expiryToggleCategory({ id: c.id, enabled: !c.enabled }).then(function () {
        UI.toast(c.enabled ? '已停用' : '已启用', 'success');
        load();
      }).catch(function (e) { UI.toast(e.message, 'error'); });
    }

    /* 置顶分类在打印效期页排在所有分类前面 */
    function toggleCategoryPinned(c) {
      api.expirySaveCategory({
        id: c.id, name: c.name, sortOrder: c.sortOrder || 0,
        enabled: c.enabled, pinned: !c.pinned
      }).then(function () {
        UI.toast(c.pinned ? '已取消置顶' : '已置顶', 'success');
        load();
      }).catch(function (e) { UI.toast(e.message, 'error'); });
    }

    function toggleMaterial(m) {
      api.expiryBulkMaterials({ ids: [m.id], enabled: !m.enabled }).then(function () {
        UI.toast(m.enabled ? '已停用' : '已启用', 'success');
        load();
      }).catch(function (e) { UI.toast(e.message, 'error'); });
    }

    /* 删除：二次确认；有登记记录或被引用时后端会拒绝，提示改为停用 */
    function removeCategory(c) {
      UI.confirm({
        title: '删除效期分类',
        message: '确认删除分类「' + c.name + '」？删除后不可恢复。',
        detail: '分类下仍有原物料或被登记记录引用时无法删除，请改用「停用」，历史记录将保留分类名称。',
        confirmText: '删除', danger: true
      }).then(function (ok) {
        if (!ok) return;
        api.expiryDeleteCategory({ id: c.id }).then(function () {
          UI.toast('已删除分类', 'success');
          load();
        }).catch(function (e) { UI.toast(e.message, 'error'); });
      });
    }

    function removeMaterial(m) {
      UI.confirm({
        title: '删除原物料',
        message: '确认删除原物料「' + m.name + '」？删除后不可恢复。',
        detail: '该原物料已有登记记录时无法删除，请改用「停用」，历史记录将保留原物料名称。',
        confirmText: '删除', danger: true
      }).then(function (ok) {
        if (!ok) return;
        api.expiryDeleteMaterial({ id: m.id }).then(function () {
          UI.toast('已删除原物料', 'success');
          load();
        }).catch(function (e) { UI.toast(e.message, 'error'); });
      });
    }
  };
})();
