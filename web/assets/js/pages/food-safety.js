/* P25 员工端 — 食安档案：入口列表 + 六个独立模块页 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  /* 各模块字段配置：字段与默认值集中在此，便于后续调整 */
  var MODULES = [
    {
      page: 'fs-ice', type: 'ice', title: '制冰机消毒记录', icon: 'spark',
      desc: '清洗日期、除垢/消毒（可多选）、操作人',
      monthFilter: true,
      fields: [
        { k: 'date', label: '清洗日期', type: 'date', required: true },
        { k: 'works', label: '除垢/消毒（可多选）', type: 'multiselect', options: ['除垢', '消毒'], required: true },
        { k: 'operator', label: '操作人', type: 'staff', def: '@me' }
      ],
      summary: function (d) { return (d.works || []).join('、') || '—'; }
    },
    {
      page: 'fs-oil', type: 'oil', title: '测油换油记录', icon: 'refresh',
      desc: '一次登记多个炸炉，按日期横向汇总',
      monthFilter: true,
      fields: [
        { k: 'date', label: '日期', type: 'date', required: true },
        { k: 'fryers', label: '各炸炉处理', type: 'fryerGrid', options: ['大炸炉', '小炸炉左', '小炸炉右'], wide: true },
        { k: 'operator', label: '操作人', type: 'staff', def: '@me' }
      ],
      summary: function (d) {
        var f = d.fryers || {};
        var parts = [];
        Object.keys(f).forEach(function (k) { if (f[k]) parts.push(k + ' ' + f[k]); });
        return parts.join(' · ');
      },
      dateFrom: function (d) { return String(d.date || ''); }
    },
    {
      page: 'fs-filter', type: 'filter', title: '滤芯更换记录', icon: 'file',
      desc: '滤芯名称、更换日期、下单截图',
      fields: [
        { k: 'name', label: '滤芯名称', type: 'select', options: ['1道 PP滤芯', '2道 活性炭', '3道 超滤膜'] },
        { k: 'date', label: '更换日期', type: 'date', required: true },
        { k: 'screenshot', label: '上传滤芯下单截图', type: 'upload', wide: true, hint: '支持 JPG、PNG、WEBP，单个不超过 10MB' },
        { k: 'operator', label: '操作人', type: 'staff', def: '@me' }
      ],
      summary: function (d) { return d.name || '滤芯更换'; }
    },
    {
      page: 'fs-sample', type: 'sample', title: '产品留样记录', icon: 'clipboard',
      desc: '留样时间、保存期间、操作人',
      monthFilter: true,
      fields: [
        { k: 'sampledAt', label: '留样时间', type: 'datetime', required: true },
        { k: 'keep', label: '保存期间', type: 'select', options: ['48 小时', '24 小时', '72 小时'], def: '48 小时' },
        { k: 'status', label: '留样状态', type: 'seg', options: ['保存中', '已销毁'], wide: true },
        { k: 'operator', label: '操作人', type: 'staff', def: '@me' }
      ],
      hint: '留样产品默认：香辣腿肉1片、藤椒腿肉1片、香酥鸡柳4条、生菜片20克、翅根1支、鸡块3颗。',
      summary: function (d) {
        return '留样 ' + String(d.sampledAt || '').replace('T', ' ').slice(5, 16) + ' · 保存 ' + (d.keep || '—') +
          (d.status === '已销毁' ? ' · 已销毁' : '');
      },
      dateFrom: function (d) { return String(d.sampledAt || '').slice(0, 10); }
    },
    {
      page: 'fs-additive', type: 'additive', title: '食品添加剂使用记录', icon: 'star',
      desc: '日期、添加剂名称、使用量、用途、操作人',
      monthFilter: true,
      fields: [
        { k: 'date', label: '日期', type: 'date', required: true },
        {
          k: 'name', label: '添加剂名称', type: 'select',
          options: ['二氧化碳气瓶', '滤油粉'],
          onChange: function (v, refs) {
            if (!refs.usage) return;
            if (v === '二氧化碳气瓶') refs.usage.value = '饮品制作';
            else if (v === '滤油粉') refs.usage.value = '降低油脂酸价';
          }
        },
        { k: 'amount', label: '使用量', type: 'text', placeholder: '如：1 瓶 / 200 g' },
        { k: 'usage', label: '用途', type: 'text', placeholder: '选择添加剂后自动带出，可修改' },
        { k: 'operator', label: '操作人', type: 'staff', def: '@me' }
      ],
      summary: function (d) {
        return (d.name || '—') + (d.amount ? ' · ' + d.amount : '') + (d.usage ? ' · ' + d.usage : '');
      }
    },
    {
      page: 'fs-health', type: 'health', title: '员工健康证公示', icon: 'shield',
      desc: '展示健康证、核验图片与门店执照证件'
    }
  ];

  function findModule(page) {
    for (var i = 0; i < MODULES.length; i++) if (MODULES[i].page === page) return MODULES[i];
    return null;
  }

  function myName() {
    var ses = Auth.current() || {};
    var me = (Store.getStaff && Store.getStaff(ses.staffId)) || {};
    return (window.UI && UI.displayName)
      ? UI.displayName(me.name || ses.name || '', me.nickname)
      : (me.name || ses.name || '');
  }

  /* 系统人员名单（操作人下拉），默认登录人 */
  var staffNamesCache = null;
  function loadStaffNames() {
    if (staffNamesCache) return Promise.resolve(staffNamesCache);
    return api.staffContacts().then(function (res) {
      var list = (res && res.list) || [];
      var names = list.map(function (s) { return s.displayName || s.name; }).filter(Boolean);
      staffNamesCache = names;
      return names;
    }).catch(function () { return []; });
  }

  function nowDatetime() {
    var d = new Date();
    return d.getFullYear() + '-' + U.pad(d.getMonth() + 1) + '-' + U.pad(d.getDate()) +
      'T' + U.pad(d.getHours()) + ':' + U.pad(d.getMinutes());
  }

  function shortDate(v) {
    var s = String(v || '');
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.slice(5).replace('-', '/') : s;
  }

  /* 测油换油：按日期合并，炸炉作为列；新记录覆盖旧记录 */
  function groupOil(list) {
    var map = {};
    var order = [];
    list.slice().reverse().forEach(function (r) {
      var date = String(r.date || '');
      if (!map[date]) {
        map[date] = { date: date, operator: '', fryers: {}, ids: [], canDeleteAll: true };
        order.push(date);
      }
      var g = map[date];
      g.ids.push(r.id);
      if (r.operator) g.operator = r.operator;
      if (!r.canDelete) g.canDeleteAll = false;
      var d = r.data || {};
      if (d.fryers && typeof d.fryers === 'object') {
        var keys = Object.keys(d.fryers);
        var legacy = keys.length && keys.every(function (k) { return /^\d+$/.test(k); });
        if (legacy) {
          ['大炸炉', '小炸炉左', '小炸炉右'].forEach(function (n, i) {
            if (d.fryers[i]) g.fryers[n] = String(d.fryers[i]);
          });
        } else {
          keys.forEach(function (k) { if (d.fryers[k]) g.fryers[k] = String(d.fryers[k]); });
        }
      } else if (d.fryer) {
        g.fryers[d.fryer] = String(d.action || '');
      }
    });
    return order.sort().reverse().map(function (k) { return map[k]; });
  }

  /* ---------- 入口列表页 ---------- */
  window.Pages['food-safety'] = function () {
    var content = U.el('div');
    Layout.staffShell({ title: '食安档案', active: 'profile' }, content);

    content.appendChild(U.el('div', { class: 'card fs-intro-card' }, [
      U.el('div', { class: 'card-body' }, [
        U.el('div', { class: 'fs-intro-title' }, [
          U.el('span', { class: 'fs-intro-icon', html: UI.icon('shield', 19) }),
          U.el('span', { text: '食安档案' })
        ]),
        U.el('p', {
          class: 'small muted', style: { marginTop: '6px' },
          text: '门店日常食安操作登记，按模块进入填写与查看。'
        })
      ])
    ]));

    var menu = U.el('div', { class: 'card fs-menu' });
    MODULES.forEach(function (m) {
      menu.appendChild(U.el('a', { class: 'fs-menu-row', href: m.page + '.html' }, [
        U.el('span', { class: 'fs-menu-icon', html: UI.icon(m.icon, 19) }),
        U.el('div', { class: 'fs-menu-main' }, [
          U.el('div', { class: 'fs-menu-title', text: m.title }),
          U.el('div', { class: 'fs-menu-desc', text: m.desc || '' })
        ]),
        U.el('span', { class: 'fs-menu-arrow', html: UI.icon('arrowRight', 16) })
      ]));
    });
    content.appendChild(menu);

    content.appendChild(U.el('p', {
      class: 'text-center small muted',
      text: '记录仅用于门店内部食安管理，请如实填写。'
    }));
  };

  /* ---------- 模块页 ---------- */
  MODULES.forEach(function (m) {
    if (m.type === 'inspection') return; /* 巡检页由 food-safety-inspection.js 独立注册 */
    window.Pages[m.page] = function () {
      if (m.type === 'health') renderHealth(m);
      else renderModule(m);
    };
  });

  function renderModule(m) {
    var content = U.el('div');
    Layout.staffShell({ title: m.title, active: 'profile' }, content);

    var statusText = U.el('div', { class: 'card-sub', text: '加载中…' });
    var listWrap = U.el('div', { class: 'fs-list' });
    var toggleBtn = U.el('button', { class: 'btn btn-soft btn-sm', type: 'button', text: '录入' });
    var currentList = [];
    var staffNames = [];
    var modalRef = null;

    var monthInput = null;
    var monthBar = null;
    if (m.monthFilter) {
      monthInput = U.el('input', { class: 'input fs-month-input', type: 'month', value: U.curMonth() });
      monthInput.addEventListener('change', function () { if (monthInput.value) load(); });
      monthBar = U.el('div', { class: 'fs-month-bar' }, [
        U.el('span', { class: 'small muted', text: '月份' }),
        monthInput
      ]);
    }

    var handlers = {
      onSaved: function (date) {
        if (modalRef) { modalRef.close(); modalRef = null; }
        var mm = String(date || '').slice(0, 7);
        if (m.monthFilter && monthInput && mm && monthInput.value !== mm) monthInput.value = mm;
        load();
      },
      onCancel: function () {
        if (modalRef) { modalRef.close(); modalRef = null; }
      },
      beforeSave: function (date) {
        if (m.type !== 'oil') return null;
        var dup = currentList.filter(function (r) { return r.date === date; });
        if (!dup.length) return null;
        var blocked = dup.filter(function (r) { return !r.canDelete; });
        if (blocked.length) return Promise.reject(new Error('该日期已有他人登记，请联系店长处理'));
        return deleteIds(dup.map(function (r) { return r.id; }));
      }
    };
    toggleBtn.disabled = true;
    loadStaffNames().then(function (names) {
      staffNames = names || [];
      toggleBtn.disabled = false;
    });

    toggleBtn.addEventListener('click', function () { openForm(); });

    function openForm() {
      if (toggleBtn.disabled || modalRef) return;
      var wrap = U.el('div', { class: 'fs-modal-form' });
      wrap.appendChild(U.el('div', { class: 'fs-form-tip', text: m.desc }));
      if (m.hint) wrap.appendChild(U.el('div', { class: 'fs-form-hint', text: m.hint }));
      wrap.appendChild(buildForm(m, handlers, staffNames));
      modalRef = UI.openModal({
        title: '录入 · ' + m.title,
        subtitle: m.desc,
        size: 'md',
        body: wrap,
        dismissible: false,
        onClose: function () { modalRef = null; }
      });
      setTimeout(function () {
        var first = wrap.querySelector('input, select, textarea');
        if (first) first.focus();
      }, 220);
    }

    content.appendChild(U.el('div', { class: 'card fs-card' }, [
      U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'fs-head-main' }, [
          U.el('div', { class: 'fs-head-title' }, [
            U.el('span', { class: 'fs-head-icon', html: UI.icon(m.icon, 16) }),
            U.el('span', { class: 'card-title', text: m.title })
          ]),
          statusText
        ]),
        toggleBtn
      ]),
      monthBar,
      listWrap
    ]));

    function load() {
      statusText.textContent = '加载中…';
      listWrap.innerHTML = '';
      listWrap.appendChild(U.el('div', { class: 'fs-empty', text: '正在读取记录…' }));
      var params = { type: m.type };
      if (m.monthFilter && monthInput && monthInput.value) params.month = monthInput.value;
      var ses = Auth.current() || {};
      var key = 'foodSafety.list:' + (ses.accountId || ses.staffId || '') + ':' + m.type + ':' + (params.month || '');
      api.cached(key, 30000, function () {
        return api.foodSafetyList(params);
      }).then(function (res) {
        setList((res && res.list) || []);
      }).catch(function () {
        statusText.textContent = '读取失败';
        listWrap.innerHTML = '';
        listWrap.appendChild(U.el('div', { class: 'fs-empty', text: '记录加载失败，请稍后刷新重试' }));
      });
    }

    function setList(list) {
      currentList = list;
      listWrap.innerHTML = '';
      var scope = (m.monthFilter && monthInput && monthInput.value) ? '本月' : '';
      if (!list.length) {
        statusText.textContent = scope ? scope + '暂无记录' : '暂无记录';
        listWrap.appendChild(U.el('div', {
          class: 'fs-empty',
          text: scope ? '本月还没有记录，可在上方切换月份或点击「录入」添加' : '还没有记录，点击右上角「录入」添加第一条'
        }));
        return;
      }
      if (m.type === 'oil') { setOilTable(list); return; }
      if (m.type === 'filter') { setFilterGroups(list); return; }
      statusText.textContent = '共 ' + list.length + ' 条 · 最近 ' + shortDate(list[0].date);
      UI.renderChunked(listWrap, list, function (r) { return recordRow(m, r, load); }, { chunk: 15 });
    }

    /* 滤芯更换：按滤芯名称分组展示 */
    function setFilterGroups(list) {
      var groups = [];
      var map = {};
      list.forEach(function (r) {
        var name = (r.data && r.data.name) || '未填写滤芯名称';
        if (!map[name]) {
          map[name] = { name: name, list: [] };
          groups.push(map[name]);
        }
        map[name].list.push(r);
      });
      statusText.textContent = '共 ' + list.length + ' 条 · ' + groups.length + ' 种滤芯 · 最近 ' + shortDate(list[0].date);
      groups.forEach(function (g) {
        listWrap.appendChild(U.el('div', {
          class: 'fs-group-title',
          text: g.name + ' · ' + g.list.length + ' 条'
        }));
        g.list.forEach(function (r) {
          listWrap.appendChild(recordRow(m, r, load));
        });
      });
    }

    /* 测油换油：同一天合并为一行，炸炉作为列 */
    function setOilTable(list) {
      var groups = groupOil(list);
      var names = (m.fields.filter(function (f) { return f.type === 'fryerGrid'; })[0] || {}).options || [];
      statusText.textContent = '共 ' + groups.length + ' 天 · 最近 ' + shortDate(groups[0].date);

      var table = U.el('table', { class: 'fs-table' });
      var hr = U.el('tr');
      hr.appendChild(U.el('th', { class: 'fs-td-date', text: '日期' }));
      names.forEach(function (n) { hr.appendChild(U.el('th', { text: n })); });
      hr.appendChild(U.el('th', { text: '操作人' }));
      hr.appendChild(U.el('th', { class: 'fs-td-act', text: '' }));
      table.appendChild(U.el('thead', {}, [hr]));

      var tbody = U.el('tbody');
      groups.forEach(function (g) {
        var tr = U.el('tr');
        tr.appendChild(U.el('td', { class: 'fs-td-date', text: shortDate(g.date) }));
        names.forEach(function (n) {
          var act = g.fryers[n] || '';
          tr.appendChild(U.el('td', { class: 'fs-td-cell' }, [
            act
              ? U.el('span', { class: 'oil-tag ' + (act === '换油' ? 'is-bad' : 'is-ok'), text: act })
              : U.el('span', { class: 'muted', text: '—' })
          ]));
        });
        tr.appendChild(U.el('td', { class: 'fs-td-op', text: g.operator || '—' }));
        var tdAct = U.el('td', { class: 'fs-td-act' });
        if (g.canDeleteAll) {
          var del = U.el('button', {
            class: 'fs-row-del', type: 'button', title: '删除当天记录', html: UI.icon('trash', 15)
          });
          del.addEventListener('click', function () {
            UI.confirm({
              title: '删除记录', message: '确认删除 ' + shortDate(g.date) + ' 的测油换油记录？', confirmText: '删除'
            }).then(function (yes) {
              if (!yes) return;
              deleteIds(g.ids).then(function () {
                api.invalidate('foodSafety.list:');
                UI.toast('已删除');
                load();
              }).catch(function (err) { UI.toast((err && err.message) || '删除失败', 'error'); });
            });
          });
          tdAct.appendChild(del);
        }
        tr.appendChild(tdAct);
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);

      listWrap.appendChild(U.el('div', { class: 'fs-table-wrap' }, [table]));
      listWrap.appendChild(U.el('div', {
        class: 'fs-table-note', text: '同一天的记录合并为一行，横向按炸炉展示；再次录同一天会覆盖当天记录。'
      }));
    }

    function deleteIds(ids) {
      var p = Promise.resolve();
      ids.forEach(function (id) {
        p = p.then(function () { return api.foodSafetyRemove({ type: m.type, id: id }); });
      });
      return p;
    }

    load();
  }

  /* ---------- 表单 ---------- */
  function buildForm(m, handlers, staffNames) {
    var form = U.el('form', { class: 'fs-form' });
    var grid = U.el('div', { class: 'form-grid two' });
    var refs = {};

    m.fields.forEach(function (f) {
      var wrap = U.el('div', { class: 'field' + (f.wide ? ' field-wide' : '') });
      wrap.appendChild(U.el('span', { class: 'field-label', text: f.label + (f.required ? ' *' : '') }));

      if (f.type === 'multiselect') {
        var box = U.el('div', { class: 'fs-checks' });
        (f.options || []).forEach(function (o) {
          var cb = U.el('input', { type: 'checkbox', value: o });
          box.appendChild(U.el('label', { class: 'radio-chip' }, [cb, U.el('span', { text: o })]));
        });
        refs[f.k] = { multi: true, box: box };
        wrap.appendChild(box);
      } else if (f.type === 'upload') {
        var up = buildUpload(f);
        refs[f.k] = up;
        wrap.appendChild(up.el);
      } else if (f.type === 'fryerGrid') {
        var fryerBox = U.el('div', { class: 'fs-fryer-grid' });
        var values = {};
        (f.options || []).forEach(function (name) {
          values[name] = '滤油';
          var seg = U.el('div', { class: 'fs-seg' });
          ['滤油', '换油'].forEach(function (o) {
            var active = o === '滤油';
            var b = U.el('button', { class: 'fs-seg-btn' + (active ? ' active' : ''), type: 'button', text: o });
            b.addEventListener('click', function () {
              values[name] = o;
              U.$$('.fs-seg-btn', seg).forEach(function (x) { x.classList.toggle('active', x === b); });
              seg.classList.toggle('is-bad', o === '换油');
            });
            seg.appendChild(b);
          });
          fryerBox.appendChild(U.el('div', { class: 'fs-fryer-row' }, [
            U.el('span', { class: 'fs-fryer-name', text: name }),
            seg
          ]));
        });
        refs[f.k] = { fryerGrid: true, values: values, box: fryerBox };
        wrap.appendChild(fryerBox);
      } else if (f.type === 'staff') {
        var me = myName();
        var names = (staffNames || []).slice();
        if (me && names.indexOf(me) < 0) names.unshift(me);
        var ssel = U.el('select', { class: 'select' });
        names.forEach(function (n) { ssel.appendChild(U.el('option', { value: n, text: n })); });
        ssel.value = me || (names[0] || '');
        refs[f.k] = ssel;
        wrap.appendChild(ssel);
      } else if (f.type === 'seg') {
        var segState = { value: (f.options && f.options[0]) || '' };
        var seg2 = U.el('div', { class: 'fs-seg' });
        (f.options || []).forEach(function (o) {
          var active = o === segState.value;
          var b2 = U.el('button', { class: 'fs-seg-btn' + (active ? ' active' : ''), type: 'button', text: o });
          b2.addEventListener('click', function () {
            segState.value = o;
            U.$$('.fs-seg-btn', seg2).forEach(function (x) { x.classList.toggle('active', x === b2); });
            seg2.classList.toggle('is-bad', o === '已销毁');
          });
          seg2.appendChild(b2);
        });
        seg2.classList.toggle('is-bad', segState.value === '已销毁');
        refs[f.k] = { seg: true, state: segState, box: seg2 };
        wrap.appendChild(seg2);
      } else if (f.type === 'select') {
        var sel = U.el('select', { class: 'select' });
        (f.options || []).forEach(function (o) { sel.appendChild(U.el('option', { value: o, text: o })); });
        sel.value = (f.def && f.options && f.options.indexOf(f.def) >= 0) ? f.def : ((f.options && f.options[0]) || '');
        if (f.onChange) sel.addEventListener('change', function () { f.onChange(sel.value, refs); });
        refs[f.k] = sel;
        wrap.appendChild(sel);
      } else {
        var type = f.type === 'date' ? 'date' : (f.type === 'datetime' ? 'datetime-local' : 'text');
        var attrs = { class: 'input', type: type, placeholder: f.placeholder || '' };
        var input = U.el('input', attrs);
        if (f.def === '@me') input.value = myName();
        else if (f.def) input.value = f.def;
        else if (f.type === 'date') input.value = U.today();
        else if (f.type === 'datetime') input.value = nowDatetime();
        refs[f.k] = input;
        wrap.appendChild(input);
      }

      if (f.hint) wrap.appendChild(U.el('div', { class: 'hint', text: f.hint }));
      grid.appendChild(wrap);
    });

    form.appendChild(grid);

    var saveBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'submit', text: '保存记录' });
    var cancelBtn = U.el('button', {
      class: 'btn btn-ghost btn-sm', type: 'button', text: '取消',
      onclick: function () { if (handlers.onCancel) handlers.onCancel(); }
    });
    form.appendChild(U.el('div', { class: 'fs-form-actions' }, [saveBtn, cancelBtn]));

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var data = {};
      var missing = '';
      m.fields.forEach(function (f) {
        if (f.type === 'multiselect') {
          var vals = [];
          U.$$('input[type="checkbox"]', refs[f.k].box).forEach(function (cb) {
            if (cb.checked) vals.push(cb.value);
          });
          data[f.k] = vals;
          if (f.required && !vals.length) missing = f.label;
        } else if (f.type === 'upload') {
          data[f.k] = refs[f.k].value || '';
        } else if (f.type === 'fryerGrid') {
          var map = {};
          Object.keys(refs[f.k].values).forEach(function (name) { map[name] = refs[f.k].values[name]; });
          data[f.k] = map;
        } else if (f.type === 'seg') {
          data[f.k] = refs[f.k].state.value;
        } else {
          var v = String((refs[f.k] && refs[f.k].value) || '').trim();
          data[f.k] = v;
          if (f.required && !v) missing = f.label;
        }
      });
      if (missing) { UI.toast('请填写' + missing, 'error'); return; }

      var date = m.dateFrom ? m.dateFrom(data) : String(data.date || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { UI.toast('请选择有效日期', 'error'); return; }

      UI.btnLoading(saveBtn, true, '保存中…');
      var payload = {
        type: m.type,
        date: date,
        operator: data.operator || myName(),
        summary: m.summary(data),
        data: data
      };
      var pre = handlers.beforeSave ? handlers.beforeSave(date, payload) : null;
      var chain = (pre && pre.then) ? pre : Promise.resolve();
      chain.then(function () {
        return api.foodSafetySave(payload);
      }).then(function () {
        UI.btnLoading(saveBtn, false);
        api.invalidate('foodSafety.list:');
        UI.toast('记录已保存', 'success');
        form.reset();
        m.fields.forEach(function (f) {
          if (f.type === 'multiselect') {
            U.$$('input[type="checkbox"]', refs[f.k].box).forEach(function (cb) { cb.checked = false; });
          } else if (f.type === 'upload') {
            refs[f.k].clear();
          } else if (f.type === 'fryerGrid') {
            Object.keys(refs[f.k].values).forEach(function (k) { refs[f.k].values[k] = '滤油'; });
            U.$$('.fs-seg', refs[f.k].box).forEach(function (sg) { sg.classList.remove('is-bad'); });
            U.$$('.fs-seg-btn', refs[f.k].box).forEach(function (b) {
              b.classList.toggle('active', b.textContent === '滤油');
            });
          } else if (f.type === 'seg') {
            var dv = (f.options && f.options[0]) || '';
            refs[f.k].state.value = dv;
            refs[f.k].box.classList.toggle('is-bad', dv === '已销毁');
            U.$$('.fs-seg-btn', refs[f.k].box).forEach(function (b) {
              b.classList.toggle('active', b.textContent === dv);
            });
          } else if (refs[f.k] && refs[f.k].tagName === 'INPUT') {
            if (f.def === '@me') refs[f.k].value = myName();
            else if (f.type === 'date') refs[f.k].value = U.today();
            else if (f.type === 'datetime') refs[f.k].value = nowDatetime();
            else refs[f.k].value = f.def || '';
          } else if (refs[f.k] && refs[f.k].tagName === 'SELECT') {
            if (f.type === 'staff') refs[f.k].value = myName() || refs[f.k].value;
            else if (f.def && f.options && f.options.indexOf(f.def) >= 0) refs[f.k].value = f.def;
            if (f.onChange) f.onChange(refs[f.k].value, refs);
          }
        });
        if (handlers.onSaved) handlers.onSaved(date);
      }).catch(function (err) {
        UI.btnLoading(saveBtn, false);
        UI.toast((err && err.message) || '保存失败', 'error');
      });
    });

    return form;
  }

  function buildUpload(f) {
    var value = '';
    var fileInput = U.el('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
    var preview = U.el('div', { class: 'fs-upload-preview hidden' });
    var btn = U.el('button', {
      class: 'btn btn-ghost btn-sm', type: 'button',
      html: UI.icon('upload', 15) + '<span>选择图片</span>',
      onclick: function () { fileInput.click(); }
    });
    var el = U.el('div', { class: 'fs-upload' }, [btn, fileInput, preview]);

    function clear() {
      value = '';
      preview.innerHTML = '';
      preview.classList.add('hidden');
      btn.disabled = false;
    }

    fileInput.addEventListener('change', function () {
      var file = (fileInput.files || [])[0];
      fileInput.value = '';
      if (!file) return;
      btn.disabled = true;
      btn.innerHTML = UI.icon('upload', 15) + '<span>上传中…</span>';
      api.uploadFile(file, 'photo', 'foodSafety').then(function (res) {
        value = res.key;
        btn.disabled = false;
        btn.innerHTML = UI.icon('upload', 15) + '<span>重新选择</span>';
        preview.innerHTML = '';
        preview.classList.remove('hidden');
        var img = U.el('img', { class: 'fs-upload-img', alt: '下单截图' });
        img.src = res.url || '';
        preview.appendChild(img);
        preview.appendChild(U.el('button', {
          class: 'fs-upload-remove', type: 'button', text: '移除',
          onclick: function () { clear(); }
        }));
        if (!res.url) {
          api.getFileUrl(value).then(function (url) { if (url) img.src = url; }).catch(function () {});
        }
      }).catch(function (err) {
        btn.disabled = false;
        btn.innerHTML = UI.icon('upload', 15) + '<span>选择图片</span>';
        UI.toast((err && err.message) || '上传失败', 'error');
      });
    });

    return { el: el, get value() { return value; }, clear: clear };
  }

  function recordRow(m, r, onDeleted) {
    var delBtn = null;
    if (r.canDelete) {
      delBtn = U.el('button', {
        class: 'fs-row-del', type: 'button', title: '删除记录', 'aria-label': '删除记录',
        html: UI.icon('trash', 15)
      });
      delBtn.addEventListener('click', function () {
        UI.confirm({
          title: '删除记录',
          message: '确认删除 ' + shortDate(r.date) + ' 的这条记录？',
          confirmText: '删除'
        }).then(function (yes) {
          if (!yes) return;
          api.foodSafetyRemove({ type: m.type, id: r.id }).then(function () {
            api.invalidate('foodSafety.list:');
            UI.toast('已删除');
            if (onDeleted) onDeleted();
          }).catch(function (err) { UI.toast((err && err.message) || '删除失败', 'error'); });
        });
      });
    }

    var actions = U.el('div', { class: 'fs-row-actions' });
    /* 产品留样：列表右侧「报废」按钮，标记为已销毁 */
    if (m.type === 'sample' && (!r.data || r.data.status !== '已销毁')) {
      var scrapBtn = U.el('button', {
        class: 'btn btn-ghost btn-sm fs-row-scrap', type: 'button', text: '报废'
      });
      scrapBtn.addEventListener('click', function () {
        UI.confirm({
          title: '确认报废',
          message: '确认将该留样标记为「已销毁」？记录会保留。',
          confirmText: '确认报废'
        }).then(function (yes) {
          if (!yes) return;
          api.foodSafetyScrap({ type: m.type, id: r.id }).then(function () {
            api.invalidate('foodSafety.list:');
            UI.toast('已报废');
            if (onDeleted) onDeleted();
          }).catch(function (err) { UI.toast((err && err.message) || '报废失败', 'error'); });
        });
      });
      actions.appendChild(scrapBtn);
    }
    if (delBtn) actions.appendChild(delBtn);

    var meta = [];
    if (r.operator) meta.push(r.operator);
    if (r.note) meta.push(r.note);

    var main = U.el('div', { class: 'fs-row-main' }, [
      U.el('div', { class: 'fs-row-summary', text: r.summary || '（无摘要）' }),
      meta.length ? U.el('div', { class: 'fs-row-meta', text: meta.join(' · ') }) : null
    ]);

    /* 滤芯下单截图：列表内展示缩略图，点击放大 */
    var shotKey = r.data && r.data.screenshot ? String(r.data.screenshot) : '';
    if (shotKey) {
      var thumb = U.el('button', { class: 'fs-thumb', type: 'button', title: '查看下单截图' }, [
        U.el('img', { class: 'fs-thumb-img', alt: '下单截图' })
      ]);
      api.getFileUrl(shotKey).then(function (url) {
        if (!url) return;
        var img = thumb.querySelector('img');
        if (img) img.src = url;
      }).catch(function () {});
      thumb.addEventListener('click', function () {
        api.getFileUrl(shotKey).then(function (url) {
          if (!url) { UI.toast('图片已失效', 'error'); return; }
          UI.imageViewer({ url: url, title: '滤芯下单截图' });
        }).catch(function () { UI.toast('图片加载失败', 'error'); });
      });
      main.appendChild(thumb);
    }

    return U.el('div', { class: 'fs-row' }, [
      U.el('span', { class: 'fs-row-date', text: shortDate(r.date) }),
      main,
      actions.children.length ? actions : null
    ]);
  }

  /* ---------- 健康证公示 ---------- */
  function renderHealth(m) {
    var content = U.el('div');
    Layout.staffShell({ title: m.title, active: 'profile' }, content);

    var all = [];
    var tab = 'all';
    var statusText = U.el('div', { class: 'card-sub', text: '加载中…' });
    var listWrap = U.el('div', { class: 'fs-list' });
    var tabs = U.el('div', { class: 'tabs', style: { padding: '0 12px', marginBottom: '0' } });
    [
      { key: 'all', label: '全部' },
      { key: 'soon', label: '临期' },
      { key: 'expired', label: '过期' }
    ].forEach(function (t) {
      tabs.appendChild(U.el('button', {
        class: 'tab' + (tab === t.key ? ' active' : ''), type: 'button', text: t.label,
        dataset: { tab: t.key },
        onclick: function () {
          tab = t.key;
          U.$$('.tab', tabs).forEach(function (x) { x.classList.toggle('active', x.dataset.tab === t.key); });
          renderRows();
        }
      }));
    });

    var licenseBlock = buildLicenseCard();
    content.appendChild(licenseBlock.el);
    licenseBlock.load();

    content.appendChild(U.el('div', { class: 'card fs-card' }, [
      U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'fs-head-main' }, [
          U.el('div', { class: 'fs-head-title' }, [
            U.el('span', { class: 'fs-head-icon', html: UI.icon('shield', 16) }),
            U.el('span', { class: 'card-title', text: m.title })
          ]),
          statusText
        ]),
        U.el('span', { class: 'badge badge-muted', text: '只读' })
      ]),
      tabs,
      listWrap
    ]));

    listWrap.appendChild(U.el('div', { class: 'fs-empty', text: '正在读取健康证信息…' }));
    api.foodSafetyHealthList().then(function (res) {
      all = (res && res.list) || [];
      renderRows();
    }).catch(function () {
      statusText.textContent = '读取失败';
      listWrap.innerHTML = '';
      listWrap.appendChild(U.el('div', { class: 'fs-empty', text: '健康证信息加载失败，请稍后刷新重试' }));
    });

    function renderRows() {
      var list = all.filter(function (x) {
        if (tab === 'soon') return x.state === 'soon';
        if (tab === 'expired') return x.state === 'expired';
        return true;
      });
      listWrap.innerHTML = '';
      if (!list.length) {
        statusText.textContent = '暂无记录';
        listWrap.appendChild(U.el('div', { class: 'fs-empty', text: tab === 'all' ? '暂无在职员工健康证信息' : (tab === 'soon' ? '暂无临期健康证' : '暂无过期健康证') }));
        return;
      }
      var expired = all.filter(function (x) { return x.state === 'expired'; }).length;
      var soon = all.filter(function (x) { return x.state === 'soon'; }).length;
      statusText.textContent = '在职 ' + all.length + ' 人'
        + (expired ? ' · 已过期 ' + expired : '')
        + (soon ? ' · 临期 ' + soon : '');

      list.forEach(function (s) {
        var actions = U.el('div', { class: 'fs-health-actions' });
        if (s.certKey) {
          actions.appendChild(U.el('button', {
            class: 'btn btn-ghost btn-sm', type: 'button', text: '健康证',
            onclick: function () { openFile(s.certKey, '健康证 · ' + s.name, 'pdf'); }
          }));
        }
        if (s.materialKey) {
          actions.appendChild(U.el('button', {
            class: 'btn btn-soft btn-sm', type: 'button', text: '核验图片',
            onclick: function () { openFile(s.materialKey, '核验图片 · ' + s.name, s.materialKind || 'image'); }
          }));
        }
        if (s.rookieKey) {
          actions.appendChild(U.el('button', {
            class: 'btn btn-soft btn-sm', type: 'button', text: '萌新站',
            onclick: function () { openFile(s.rookieKey, '萌新站 · ' + s.name, s.rookieKind || 'image'); }
          }));
        } else {
          actions.appendChild(U.el('span', { class: 'fs-row-meta', text: '萌新站未完成' }));
        }
        if (!s.certKey && !s.materialKey) {
          actions.appendChild(U.el('span', { class: 'fs-row-meta', text: '未上传' }));
        }

        listWrap.appendChild(U.el('div', { class: 'fs-row fs-health-row' }, [
          U.el('div', { class: 'fs-row-main' }, [
            U.el('div', { class: 'fs-health-name' }, [
              U.el('span', { class: 'fs-row-summary', text: s.name }),
              s.position ? UI.badge(s.position, 'muted') : null
            ]),
            U.el('div', {
              class: 'fs-row-meta',
              text: s.hireDate ? ('入职时间 ' + s.hireDate) : '未登记入职时间'
            }),
            U.el('div', {
              class: 'fs-row-meta',
              text: s.healthCertExpiry ? ('健康证有效期至 ' + s.healthCertExpiry) : '未登记健康证有效期'
            })
          ]),
          U.el('div', { class: 'fs-health-side' }, [
            UI.healthBadge({ state: s.state, days: s.days }),
            actions
          ])
        ]));
      });
    }

    function openFile(key, title, kind) {
      api.getFileUrl(key).then(function (url) {
        if (!url) { UI.toast('文件不存在或已失效', 'error'); return; }
        if (kind === 'pdf') UI.pdfViewer({ url: url, title: title });
        else UI.imageViewer({ url: url, title: title });
      }).catch(function () { UI.toast('文件加载失败', 'error'); });
    }
  }

  /* ---------- 执照证件公示（嵌入员工健康证公示页） ---------- */
  function buildLicenseCard() {
    var statusText = U.el('div', { class: 'card-sub', text: '加载中…' });
    var roleBadge = U.el('span', { class: 'badge badge-muted', text: '只读' });
    var grid = U.el('div', { class: 'fs-license-grid' });

    var el = U.el('div', { class: 'card fs-card' }, [
      U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'fs-head-main' }, [
          U.el('div', { class: 'fs-head-title' }, [
            U.el('span', { class: 'fs-head-icon', html: UI.icon('file', 16) }),
            U.el('span', { class: 'card-title', text: '执照证件' })
          ]),
          statusText
        ]),
        roleBadge
      ]),
      U.el('div', { class: 'card-body fs-license-body' }, [
        U.el('p', { class: 'small muted', text: '营业执照与食品经营许可证公示，供门店员工随时查看。' }),
        grid
      ])
    ]);

    var items = [];

    function openFile(key, title, kind) {
      api.getFileUrl(key).then(function (url) {
        if (!url) { UI.toast('文件不存在或已失效', 'error'); return; }
        if (kind === 'pdf') UI.pdfViewer({ url: url, title: title });
        else UI.imageViewer({ url: url, title: title });
      }).catch(function () { UI.toast('文件加载失败', 'error'); });
    }

    function load() {
      statusText.textContent = '加载中…';
      grid.innerHTML = '';
      grid.appendChild(U.el('div', { class: 'fs-empty', text: '正在读取证照信息…' }));
      api.foodSafetyLicenseGet().then(function (res) {
        items = (res && res.list) || [];
        var canEdit = !!(res && res.canEdit);
        roleBadge.textContent = canEdit ? '可编辑' : '只读';
        roleBadge.className = 'badge ' + (canEdit ? 'badge-brand' : 'badge-muted');
        renderGrid(canEdit);
      }).catch(function () {
        statusText.textContent = '读取失败';
        grid.innerHTML = '';
        grid.appendChild(U.el('div', { class: 'fs-empty', text: '证照信息加载失败，请稍后刷新重试' }));
      });
    }

    function renderGrid(canEdit) {
      grid.innerHTML = '';
      var uploaded = items.filter(function (x) { return x.key; }).length;
      statusText.textContent = '共 ' + items.length + ' 项 · 已上传 ' + uploaded + ' 项';
      items.forEach(function (item) { grid.appendChild(licenseCard(item, canEdit)); });
    }

    function licenseCard(item, canEdit) {
      var key = item.key || '';
      var isPdf = /\.pdf$/i.test(key);
      var btn = null;

      var preview = U.el('div', { class: 'fs-license-preview' });
      if (!key) {
        preview.appendChild(U.el('div', { class: 'fs-license-empty', text: '暂未上传' }));
      } else if (isPdf) {
        preview.appendChild(U.el('div', { class: 'fs-license-doc' }, [
          U.el('span', { class: 'fs-license-doc-icon', html: UI.icon('file', 34) }),
          U.el('span', { class: 'small muted', text: 'PDF 证照文件' })
        ]));
      } else {
        var img = U.el('img', { class: 'fs-license-img', alt: item.title });
        api.getFileUrl(key).then(function (url) { if (url) img.src = url; }).catch(function () {});
        preview.appendChild(img);
      }
      if (key) {
        preview.classList.add('is-clickable');
        preview.addEventListener('click', function () {
          openFile(key, item.title, isPdf ? 'pdf' : 'image');
        });
      }

      var meta = key
        ? ('更新于 ' + ((item.updatedAt || '').slice(0, 16).replace('T', ' ') || '—') + (item.updatedBy ? ' · ' + item.updatedBy : ''))
        : '仅店长可上传与更换';

      var actions = U.el('div', { class: 'fs-license-actions' });
      if (canEdit) {
        var fileInput = U.el('input', { type: 'file', accept: 'image/*,application/pdf', style: { display: 'none' } });
        btn = U.el('button', {
          class: 'btn btn-primary btn-sm', type: 'button',
          html: UI.icon('upload', 15) + '<span>' + (key ? '更换证照' : '上传证照') + '</span>',
          onclick: function () { fileInput.click(); }
        });
        fileInput.addEventListener('change', function () {
          var file = (fileInput.files || [])[0];
          fileInput.value = '';
          if (!file) return;
          if (key) {
            UI.confirm({
              title: '更换证照',
              message: '确认更换「' + item.title + '」？原文件将被替换。',
              confirmText: '确认更换'
            }).then(function (yes) { if (yes) doUpload(file); });
          } else {
            doUpload(file);
          }
        });
        actions.appendChild(btn);
        actions.appendChild(fileInput);
      } else if (key) {
        actions.appendChild(U.el('button', {
          class: 'btn btn-ghost btn-sm', type: 'button', text: '查看证照',
          onclick: function () { openFile(key, item.title, isPdf ? 'pdf' : 'image'); }
        }));
      }

      function doUpload(file) {
        UI.btnLoading(btn, true, '上传中…');
        api.uploadFile(file, 'license', 'foodSafety').then(function (res) {
          return api.foodSafetyLicenseSave({ type: item.type, key: res.key });
        }).then(function () {
          UI.btnLoading(btn, false);
          UI.toast('证照已更新', 'success');
          load();
        }).catch(function (err) {
          UI.btnLoading(btn, false);
          UI.toast((err && err.message) || '上传失败', 'error');
        });
      }

      return U.el('div', { class: 'fs-license-card' }, [
        U.el('div', { class: 'fs-license-head' }, [
          U.el('span', { class: 'fs-license-title', text: item.title }),
          U.el('span', { class: 'badge ' + (key ? 'badge-success' : 'badge-muted'), text: key ? '已上传' : '未上传' })
        ]),
        preview,
        U.el('div', { class: 'fs-license-meta', text: meta }),
        actions
      ]);
    }

    load();
    return { el: el, load: load };
  }
})();
