/* 员工端 — 上新学习：按月/按日查看新品资料；店长（超级管理员）可录入、编辑、删除 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  var STEPS = [
    { title: '看资料', desc: '阅读新品内容与产品信息，先弄清楚配料克重、出餐标准与卖点。' },
    { title: '记配方', desc: '不看资料复述一遍配料与用量，记不住的地方重点标记。' },
    { title: '做实操', desc: '在带教师傅陪同下完成 2 次实操，按 SOP 逐步核对。' },
    { title: '做自测', desc: '完成上岗前自检，全部通过后由店长确认可独立操作。' }
  ];

  var CHECKS = [
    '能独立复述新品配方、克重与出餐时限',
    '能按 SOP 独立完成一次完整制作',
    '知道过敏原、保存条件与效期要求',
    '会用一句话向顾客介绍新品卖点'
  ];

  window.Pages['new-learn'] = function () {
    var content = U.el('div');
    Layout.staffShell({ title: '上新学习', subtitle: '新品资料与操作要点', back: 'profile.html', active: 'profile' }, content);

    var canEdit = !!(typeof Auth !== 'undefined' && Auth.isSuper && Auth.isSuper());
    var state = { month: todayStr().slice(0, 7), date: '', list: [] };

    var statusText = U.el('div', { class: 'card-sub', text: '加载中…' });
    var listWrap = U.el('div');
    var monthInput = U.el('input', { class: 'input', type: 'month', value: state.month, style: { maxWidth: '160px' } });
    var dateInput = U.el('input', { class: 'input', type: 'date', style: { maxWidth: '160px' } });

    content.appendChild(U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '新品上市前先在这里完成资料学习。可按月份或具体日期筛选查看对应周期上新的产品。' })
    ]));

    var addBtn = null;
    if (canEdit) {
      addBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '录入新品' });
      addBtn.addEventListener('click', function () { openForm(null); });
    }

    var bar = U.el('div', {
      class: 'card filter-bar',
      style: { marginBottom: '12px' }
    }, [
      U.el('span', { class: 'small muted', text: '月份' }),
      monthInput,
      U.el('span', { class: 'small muted', text: '日期' }),
      dateInput,
      U.el('button', {
        class: 'btn-text', type: 'button', text: '全部',
        onclick: function () {
          state.month = '';
          state.date = '';
          monthInput.value = '';
          dateInput.value = '';
          load();
        }
      }),
      U.el('span', { class: 'spacer' }),
      statusText,
      addBtn
    ]);
    content.appendChild(bar);

    monthInput.addEventListener('change', function () {
      state.month = this.value || '';
      state.date = '';
      dateInput.value = '';
      load();
    });
    dateInput.addEventListener('change', function () {
      state.date = this.value || '';
      if (state.date) {
        state.month = '';
        monthInput.value = '';
      }
      load();
    });

    content.appendChild(listWrap);

    content.appendChild(U.el('div', { class: 'card', style: { marginTop: '12px', marginBottom: '12px' } }, [
      U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '学习四步法' })
      ]),
      U.el('div', { class: 'card-body tight' }, STEPS.map(function (s, i) {
        return U.el('div', {
          style: {
            display: 'flex', gap: '10px', padding: '10px 0',
            borderBottom: i < STEPS.length - 1 ? '1px solid var(--line)' : '0'
          }
        }, [
          U.el('span', {
            style: {
              flex: '0 0 auto', width: '22px', height: '22px', borderRadius: '50%',
              background: 'var(--red)', color: '#fff', fontSize: '12px', fontWeight: '600',
              display: 'flex', alignItems: 'center', justifyContent: 'center'
            },
            text: String(i + 1)
          }),
          U.el('div', { style: { flex: '1 1 auto', minWidth: '0' } }, [
            U.el('div', { style: { fontSize: '14px', fontWeight: '600' }, text: s.title }),
            U.el('div', { class: 'small muted', style: { marginTop: '2px', lineHeight: '1.6' }, text: s.desc })
          ])
        ]);
      }))
    ]));

    content.appendChild(U.el('div', { class: 'card' }, [
      U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '上岗前自检' })
      ]),
      U.el('div', { class: 'card-body tight' }, CHECKS.map(function (t) {
        return U.el('div', {
          style: { display: 'flex', alignItems: 'flex-start', gap: '8px', padding: '7px 0' }
        }, [
          U.el('span', { style: { flex: '0 0 auto', marginTop: '1px' }, html: UI.icon('check', 15) }),
          U.el('span', { class: 'small', style: { lineHeight: '1.6' }, text: t })
        ]);
      }))
    ]));

    load();

    function load() {
      statusText.textContent = '加载中…';
      listWrap.innerHTML = '';
      api.newProductList({ month: state.month, date: state.date }).then(function (res) {
        state.list = (res && res.list) || [];
        renderList();
      }).catch(function (e) {
        statusText.textContent = '读取失败';
        listWrap.innerHTML = '';
        listWrap.appendChild(U.el('div', { class: 'card' }, [
          U.el('div', { class: 'fs-empty', text: (e && e.message) || '新品资料加载失败，请稍后刷新重试' })
        ]));
      });
    }

    function renderList() {
      listWrap.innerHTML = '';
      statusText.textContent = '共 ' + state.list.length + ' 条';
      if (!state.list.length) {
        listWrap.appendChild(U.el('div', { class: 'card' }, [
          U.el('div', {
            class: 'fs-empty',
            text: canEdit ? '该时段暂无新品资料，点击右上角「录入新品」添加' : '该时段暂无新品资料'
          })
        ]));
        return;
      }
      UI.renderChunked(listWrap, state.list, function (p) {
        var right = U.el('div', { class: 'nl-head-right' }, [
          U.el('span', { class: 'nl-launch', text: '上市 ' + String(p.launchDate || '').slice(0, 10) })
        ]);
        if (canEdit) {
          var actions = U.el('div', { class: 'nl-actions' });
          var edit = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '编辑' });
          edit.addEventListener('click', function () { openForm(p); });
          var del = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '删除' });
          del.addEventListener('click', function () { removeProduct(p); });
          actions.appendChild(edit);
          actions.appendChild(del);
          right.appendChild(actions);
        }
        var card = U.el('div', { class: 'card nl-card' }, [
          U.el('div', { class: 'nl-head' }, [
            U.el('h2', { class: 'nl-title', text: p.content || '（未命名产品）' }),
            right
          ])
        ]);
        if (p.info) {
          card.appendChild(U.el('div', { class: 'nl-info', text: p.info }));
        }
        appendDetail(card, p.detail);
        return card;
      }, { chunk: 10 });
    }

    /* 扩展资料兜底：旧数据没有 detail 时按空结构处理，展示层不报错 */
    function normDetail(d) {
      d = (d && typeof d === 'object') ? d : {};
      return {
        materials: Array.isArray(d.materials) ? d.materials : [],
        fry: (d.fry && typeof d.fry === 'object') ? d.fry : {},
        heat: (d.heat && typeof d.heat === 'object') ? d.heat : {}
      };
    }

    function appendDetail(card, raw) {
      var d = normDetail(raw);

      if (d.materials.length) {
        card.appendChild(U.el('div', { class: 'nl-subtitle', text: '物料准备' }));
        var mats = U.el('div', { class: 'nl-materials' });
        d.materials.forEach(function (m) {
          var parts = [m.name || '未命名原料'];
          if (m.storage) parts.push('存放 ' + m.storage);
          if (m.thaw) parts.push('解冻 ' + m.thaw);
          if (m.shelfLife) parts.push('效期 ' + m.shelfLife);
          mats.appendChild(U.el('div', { class: 'nl-material', text: parts.join(' · ') }));
        });
        card.appendChild(mats);
      }

      /* 操作要点统一用徽章展示 */
      var chips = [];
      if (d.fry.maxQty) chips.push('单锅上限 ' + d.fry.maxQty);
      if (d.fry.portionQty) chips.push('每份 ' + d.fry.portionQty);
      if (d.heat.time) chips.push('加热 ' + d.heat.time);
      if (d.fry.mixable) chips.push('混炸 ' + d.fry.mixable);
      if (d.heat.cradleTime) chips.push('摇篮 ' + d.heat.cradleTime);
      if (chips.length) {
        var row = U.el('div', { class: 'nl-chips' });
        chips.forEach(function (t) {
          row.appendChild(U.el('span', { class: 'nl-chip', text: t }));
        });
        card.appendChild(row);
      }
    }

    function openForm(rec) {
      var contentInput = U.el('input', {
        class: 'input', maxlength: '200', value: rec ? rec.content : '',
        placeholder: '如：藤椒鸡腿堡'
      });
      var launchInput = U.el('input', {
        class: 'input', type: 'date',
        value: rec ? rec.launchDate : (state.date || todayStr())
      });
      var infoInput = U.el('textarea', {
        class: 'input', rows: '4', maxlength: '2000',
        placeholder: '配料与克重、出餐标准、推荐话术等',
        style: { resize: 'vertical', minHeight: '88px' }
      });
      if (rec && rec.info) infoInput.value = rec.info;

      var d = normDetail(rec && rec.detail);
      var matRows = [];
      var matsWrap = U.el('div', { class: 'stack-8' });

      function addMaterialRow(m) {
        m = m || {};
        var nameInput = U.el('input', { class: 'input', maxlength: '100', value: m.name || '', placeholder: '原物料名称' });
        var storageInput = U.el('input', { class: 'input', maxlength: '100', value: m.storage || '', placeholder: '储存条件，如：冷冻 -18℃' });
        var rawInput = U.el('input', { class: 'input', maxlength: '50', value: m.rawCooked || '', placeholder: '生熟定义，如：生 / 熟' });
        var thawInput = U.el('input', { class: 'input', maxlength: '100', value: m.thaw || '', placeholder: '解冻方式（选填）' });
        var shelfInput = U.el('input', { class: 'input', maxlength: '100', value: m.shelfLife || '', placeholder: '开封效期（选填）' });
        var delBtn = U.el('button', { class: 'btn-text', type: 'button', text: '删除' });

        var box = U.el('div', { class: 'card', style: { margin: '0' } });
        var inner = U.el('div', { class: 'card-body tight stack-8' }, [
          U.el('div', { class: 'flex-between' }, [
            U.el('span', { class: 'field-label', text: '原料 ' + (matRows.length + 1) }),
            delBtn
          ]),
          nameInput,
          U.el('div', { class: 'form-grid two' }, [storageInput, rawInput]),
          U.el('div', { class: 'form-grid two' }, [thawInput, shelfInput])
        ]);
        box.appendChild(inner);
        matsWrap.appendChild(box);

        var row = { box: box, name: nameInput, storage: storageInput, rawCooked: rawInput, thaw: thawInput, shelfLife: shelfInput };
        matRows.push(row);
        delBtn.addEventListener('click', function () {
          var idx = matRows.indexOf(row);
          if (idx >= 0) matRows.splice(idx, 1);
          if (box.parentNode) box.parentNode.removeChild(box);
          Array.prototype.forEach.call(matsWrap.children, function (el, i) {
            var label = el.querySelector('.field-label');
            if (label) label.textContent = '原料 ' + (i + 1);
          });
        });
      }

      if (d.materials.length) d.materials.forEach(function (m) { addMaterialRow(m); });

      var addMatBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '添加原料' });
      addMatBtn.addEventListener('click', function () { addMaterialRow(null); });

      var mixableSel = U.el('select', { class: 'input' }, [
        U.el('option', { value: '', text: '请选择' }),
        U.el('option', { value: '可以', text: '可以' }),
        U.el('option', { value: '不可以', text: '不可以' })
      ]);
      if (d.fry.mixable) mixableSel.value = d.fry.mixable;
      var maxQtyInput = U.el('input', { class: 'input', maxlength: '50', value: d.fry.maxQty || '', placeholder: '最大量，如：6 个/篮' });
      var portionInput = U.el('input', { class: 'input', maxlength: '50', value: d.fry.portionQty || '', placeholder: '单份数量，如：1 份' });

      var methodSel = U.el('select', { class: 'input' }, [
        U.el('option', { value: 'fry', text: '炸制' }),
        U.el('option', { value: 'microwave', text: '微波' })
      ]);
      methodSel.value = d.heat.method === 'microwave' ? 'microwave' : 'fry';
      var heatTimeLabel = U.el('span', { class: 'field-label', text: '炸制时间' });
      var heatTimeInput = U.el('input', { class: 'input', maxlength: '50', value: d.heat.time || '', placeholder: '如：3 分钟' });
      var cradleInput = U.el('input', { class: 'input', maxlength: '50', value: d.heat.cradleTime || '', placeholder: '摇篮时间，如：30 秒' });
      function syncHeatLabel() {
        var micro = methodSel.value === 'microwave';
        heatTimeLabel.textContent = micro ? '微波时间' : '炸制时间';
        heatTimeInput.placeholder = micro ? '如：45 秒' : '如：3 分钟';
      }
      methodSel.addEventListener('change', syncHeatLabel);
      syncHeatLabel();

      var body = U.el('div', { class: 'form-stack' }, [
        U.el('label', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: '产品内容' }),
          contentInput
        ]),
        U.el('label', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: '上线时间' }),
          launchInput
        ]),
        U.el('label', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: '产品信息' }),
          infoInput
        ]),
        U.el('div', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: '物料准备' }),
          matsWrap,
          addMatBtn
        ]),
        U.el('div', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: '炸制条件' }),
          U.el('div', { class: 'form-grid two' }, [mixableSel, maxQtyInput]),
          portionInput
        ]),
        U.el('div', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: '炸制 / 微波时间' }),
          U.el('div', { class: 'form-grid two' }, [
            U.el('div', { class: 'field' }, [U.el('span', { class: 'field-label', text: '方式' }), methodSel]),
            U.el('div', { class: 'field' }, [heatTimeLabel, heatTimeInput])
          ]),
          cradleInput
        ])
      ]);

      UI.openModal({
        title: rec ? '编辑新品' : '录入新品',
        size: 'lg',
        body: body,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '保存', class: 'btn-primary',
            onClick: function (btn, close) {
              var text = String(contentInput.value || '').trim();
              if (!text) { UI.toast('请填写产品内容', 'error'); return false; }
              if (!launchInput.value) { UI.toast('请选择上线时间', 'error'); return false; }

              var materials = [];
              var incomplete = false;
              matRows.forEach(function (r) {
                if (!r.box.parentNode) return;
                var mm = {
                  name: String(r.name.value || '').trim(),
                  storage: String(r.storage.value || '').trim(),
                  rawCooked: String(r.rawCooked.value || '').trim(),
                  thaw: String(r.thaw.value || '').trim(),
                  shelfLife: String(r.shelfLife.value || '').trim()
                };
                if (!mm.name && !mm.storage && !mm.rawCooked && !mm.thaw && !mm.shelfLife) return;
                if (!mm.name || !mm.storage || !mm.rawCooked) { incomplete = true; return; }
                materials.push(mm);
              });
              if (incomplete) {
                UI.toast('请完整填写每条原料的原物料名称、储存条件与生熟定义', 'error');
                return false;
              }

              UI.btnLoading(btn, true, '保存中…');
              api.newProductSave({
                id: rec ? rec.id : '',
                content: text,
                info: String(infoInput.value || '').trim(),
                launchDate: launchInput.value,
                detail: {
                  materials: materials,
                  fry: {
                    mixable: mixableSel.value,
                    maxQty: String(maxQtyInput.value || '').trim(),
                    portionQty: String(portionInput.value || '').trim()
                  },
                  heat: {
                    method: methodSel.value === 'microwave' ? 'microwave' : 'fry',
                    time: String(heatTimeInput.value || '').trim(),
                    cradleTime: String(cradleInput.value || '').trim()
                  }
                }
              }).then(function () {
                UI.btnLoading(btn, false);
                close();
                UI.toast(rec ? '已保存' : '已录入', 'success');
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
      setTimeout(function () { contentInput.focus(); }, 220);
    }

    function removeProduct(p) {
      UI.confirm({
        title: '删除新品',
        message: '确认删除「' + (p.content || '') + '」？删除后无法恢复。',
        confirmText: '删除'
      }).then(function (ok) {
        if (!ok) return;
        api.newProductRemove(p.id).then(function () {
          UI.toast('已删除', 'success');
          load();
        }).catch(function (e) { UI.toast(e.message, 'error'); });
      });
    }
  };
})();
