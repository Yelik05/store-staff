/* 员工端 — 货损货赔：右上角「录入」弹窗登记，一次可添加多个货品 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  var REASONS = ['过期变质', '运输破损', '操作失误', '掉落破损', '库存丢失', '其他'];
  var UNITS = ['个', '克', '份', '袋', '箱', '盒'];

  function shortDate(v) {
    var s = String(v || '');
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.slice(5).replace('-', '/') : s;
  }
  function money(v) {
    var n = Number(v) || 0;
    return '¥' + n.toFixed(2);
  }

  window.Pages['goods-loss'] = function () {
    var content = U.el('div');
    Layout.staffShell({ title: '货损货赔', back: 'profile.html', active: 'profile' }, content);

    var canMarkPaid = !!(typeof Auth !== 'undefined' && Auth.isSuper && Auth.isSuper());
    var state = { month: U.curMonth(), list: [], totals: { loss: 0, comp: 0, unpaid: 0 } };
    var staffNames = [];
    var modalRef = null;

    var histStatus = U.el('div', { class: 'card-sub', text: '加载中…' });
    var entryBtn = U.el('button', { class: 'btn btn-soft btn-sm', type: 'button', text: '录入' });
    entryBtn.disabled = true;
    entryBtn.addEventListener('click', function () { openForm(); });

    var monthInput = U.el('input', { class: 'input fs-month-input', type: 'month', value: state.month });
    monthInput.addEventListener('change', function () {
      if (!monthInput.value) return;
      state.month = monthInput.value;
      loadHistory();
    });

    var sumLoss = U.el('span', { class: 'gl-sum-value', text: '—' });
    var sumComp = U.el('span', { class: 'gl-sum-value', text: '—' });
    var sumUnpaid = U.el('span', { class: 'gl-sum-value is-warn', text: '—' });
    var sumWrap = U.el('div', { class: 'gl-sum' }, [
      U.el('div', { class: 'gl-sum-item' }, [sumLoss, U.el('span', { class: 'gl-sum-label', text: '货损合计' })]),
      U.el('div', { class: 'gl-sum-item' }, [sumComp, U.el('span', { class: 'gl-sum-label', text: '赔付合计' })]),
      U.el('div', { class: 'gl-sum-item' }, [sumUnpaid, U.el('span', { class: 'gl-sum-label', text: '待赔付' })])
    ]);

    var listWrap = U.el('div', { class: 'gl-history' });

    content.appendChild(U.el('div', { class: 'card' }, [
      U.el('div', { class: 'card-head' }, [
        U.el('div', {}, [
          U.el('div', { class: 'card-title', text: '货损货赔记录' }),
          histStatus
        ]),
        entryBtn
      ]),
      U.el('div', { class: 'fs-month-bar' }, [
        U.el('span', { class: 'small muted', text: '月份' }),
        monthInput
      ]),
      sumWrap,
      listWrap
    ]));
    content.appendChild(U.el('p', { class: 'text-center small muted', text: '仅本人可删除登记，店长可删除全部并标记赔付状态。' }));

    boot();

    function boot() {
      api.staffContacts().then(function (res) {
        var ses = Auth.current() || {};
        staffNames = ((res && res.list) || []).map(function (s) { return s.displayName || s.name; }).filter(Boolean);
        if (ses.name && staffNames.indexOf(ses.name) < 0) staffNames.unshift(ses.name);
      }).catch(function () {
        staffNames = [];
      }).then(function () {
        entryBtn.disabled = false;
      });
      loadHistory();
    }

    /* ---------- 录入弹窗 ---------- */
    function openForm() {
      if (entryBtn.disabled || modalRef) return;
      var ses = Auth.current() || {};
      var dateInput = U.el('input', { class: 'input', type: 'date', value: U.today(), style: { maxWidth: '170px' } });
      var operatorSel = U.el('select', { class: 'input', style: { maxWidth: '170px' } });
      var names = staffNames.length ? staffNames : (ses.name ? [ses.name] : []);
      names.forEach(function (n) {
        operatorSel.appendChild(U.el('option', { value: n, text: n, selected: n === ses.name }));
      });
      var noteInput = U.el('input', { class: 'input', placeholder: '本次登记说明（可选）', maxlength: '200' });
      var itemsBox = U.el('div', { class: 'gl-items' });

      var body = U.el('div', { class: 'gl-modal-form' }, [
        U.el('div', { class: 'scrap-meta' }, [
          U.el('div', { class: 'scrap-field' }, [
            U.el('span', { class: 'field-label', text: '登记日期' }), dateInput
          ]),
          U.el('div', { class: 'scrap-field' }, [
            U.el('span', { class: 'field-label', text: '操作人' }), operatorSel
          ])
        ]),
        itemsBox
      ]);
      var addBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: UI.icon('plus', 14) + '<span> 添加一项</span>' });
      addBtn.addEventListener('click', function () { addRow(itemsBox, names); });
      body.appendChild(U.el('div', { class: 'scrap-actions' }, [addBtn]));
      body.appendChild(noteInput);

      addRow(itemsBox, names);

      modalRef = UI.openModal({
        title: '录入 · 货损货赔',
        subtitle: '同一次录入可添加多个货品',
        size: 'md',
        body: body,
        dismissible: false,
        onClose: function () { modalRef = null; },
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '提交登记',
            class: 'btn-primary',
            onClick: function (btn, close) {
              submit({
                date: dateInput.value,
                operator: operatorSel.value,
                note: noteInput.value,
                itemsBox: itemsBox,
                btn: btn,
                close: close
              });
              return false;
            }
          }
        ]
      });
    }

    function field(label, control) {
      return U.el('label', { class: 'gl-field' }, [
        U.el('span', { class: 'gl-field-label', text: label }),
        control
      ]);
    }

    function addRow(itemsBox, names) {
      var nameI = U.el('input', { class: 'input gl-name', placeholder: '货品名称', maxlength: '60' });
      var specI = U.el('input', { class: 'input gl-spec', placeholder: '规格', maxlength: '40' });
      var qtyI = U.el('input', { class: 'input gl-qty', type: 'number', min: '0', step: '1', placeholder: '数量', value: '1' });
      var unitS = U.el('select', { class: 'input gl-unit' });
      UNITS.forEach(function (u) { unitS.appendChild(U.el('option', { value: u, text: u, selected: u === '个' })); });
      var lossI = U.el('input', { class: 'input gl-loss', type: 'number', min: '0', step: '0.01', placeholder: '0.00' });
      var compI = U.el('input', { class: 'input gl-comp', type: 'number', min: '0', step: '0.01', placeholder: '0.00' });
      var reasonS = U.el('select', { class: 'input gl-reason' });
      REASONS.forEach(function (r) { reasonS.appendChild(U.el('option', { value: r, text: r })); });
      var personS = U.el('select', { class: 'input gl-person' });
      personS.appendChild(U.el('option', { value: '', text: '选择责任人（可选）' }));
      (names.length ? names : []).forEach(function (n) {
        personS.appendChild(U.el('option', { value: n, text: n }));
      });
      var noteI = U.el('input', { class: 'input gl-note', placeholder: '备注（可选）', maxlength: '100' });
      var delBtn = U.el('button', { class: 'scrap-del', type: 'button', title: '移除这一项', html: UI.icon('trash', 16) });
      delBtn.addEventListener('click', function () {
        row.parentNode.removeChild(row);
        if (!itemsBox.children.length) addRow(itemsBox, names);
      });

      var top = U.el('div', { class: 'gl-row-top' }, [
        nameI,
        specI,
        qtyI,
        unitS,
        delBtn
      ]);
      var mid = U.el('div', { class: 'gl-row-mid' }, [
        field('货损金额（元）', lossI),
        field('赔付金额（元）', compI),
        field('货损原因', reasonS)
      ]);
      var bot = U.el('div', { class: 'gl-row-bot' }, [
        field('责任人', personS),
        field('备注', noteI)
      ]);
      var row = U.el('div', { class: 'gl-row' }, [top, mid, bot]);
      itemsBox.appendChild(row);
    }

    function submit(opts) {
      if (!opts.date) { UI.toast('请选择登记日期', 'error'); return; }
      var items = [];
      var invalid = '';
      U.$$('.gl-row', opts.itemsBox).forEach(function (row) {
        var name = String(row.querySelector('.gl-name').value || '').trim();
        if (!name) return;
        var loss = String(row.querySelector('.gl-loss').value || '0').trim();
        var comp = String(row.querySelector('.gl-comp').value || '0').trim();
        if (Number(loss) < 0 || Number(comp) < 0) invalid = name;
        items.push({
          name: name,
          spec: String(row.querySelector('.gl-spec').value || '').trim(),
          qty: String(row.querySelector('.gl-qty').value || '1').trim() || '1',
          unit: row.querySelector('.gl-unit').value || '个',
          loss: loss || '0',
          comp: comp || '0',
          reason: row.querySelector('.gl-reason').value || '',
          person: row.querySelector('.gl-person').value || '',
          note: String(row.querySelector('.gl-note').value || '').trim()
        });
      });
      if (!items.length) { UI.toast('请至少填写一个货品', 'error'); return; }
      if (invalid) { UI.toast('「' + invalid + '」的金额不能为负数', 'error'); return; }

      UI.btnLoading(opts.btn, true, '提交中…');
      api.goodsLossSave({
        date: opts.date,
        items: items,
        note: opts.note,
        operator: opts.operator
      }).then(function () {
        UI.toast('已提交登记', 'success');
        var mm = String(opts.date).slice(0, 7);
        if (mm && monthInput.value !== mm) { monthInput.value = mm; state.month = mm; }
        opts.close();
        loadHistory();
      }).catch(function (e) {
        UI.btnLoading(opts.btn, false);
        UI.toast(e.message, 'error');
      });
    }

    /* ---------- 记录 ---------- */
    function loadHistory() {
      histStatus.textContent = '加载中…';
      listWrap.innerHTML = '';
      api.goodsLossList({ month: state.month }).then(function (res) {
        state.list = (res && res.list) || [];
        state.totals = (res && res.totals) || { loss: 0, comp: 0, unpaid: 0 };
        renderSummary();
        renderHistory();
      }).catch(function () {
        histStatus.textContent = '读取失败';
        listWrap.innerHTML = '';
        listWrap.appendChild(U.el('div', { class: 'fs-empty', text: '记录加载失败，请稍后刷新重试' }));
      });
    }

    function renderSummary() {
      sumLoss.textContent = money(state.totals.loss);
      sumComp.textContent = money(state.totals.comp);
      sumUnpaid.textContent = money(state.totals.unpaid);
    }

    function renderHistory() {
      listWrap.innerHTML = '';
      if (!state.list.length) {
        histStatus.textContent = '本月暂无记录';
        listWrap.appendChild(U.el('div', { class: 'fs-empty', text: '本月还没有货损货赔记录，点击右上角「录入」添加' }));
        return;
      }
      histStatus.textContent = '共 ' + state.list.length + ' 次 · 最近 ' + shortDate(state.list[0].date);
      state.list.forEach(function (r) {
        var items = r.items || [];

        var head = U.el('div', { class: 'gl-hist-head' }, [
          U.el('span', { class: 'gl-hist-date', text: shortDate(r.date) }),
          U.el('span', { class: 'gl-hist-op', text: r.operator || '—' })
        ]);
        if (r.compTotal > 0) {
          head.appendChild(U.el('span', {
            class: 'gl-hist-status' + (r.paid ? ' is-paid' : ''),
            text: r.paid ? '已赔付' : '待赔付'
          }));
          if (canMarkPaid) {
            var payBtn = U.el('button', { class: 'gl-hist-link', type: 'button', text: r.paid ? '恢复待赔付' : '标记已赔付' });
            payBtn.addEventListener('click', function () { togglePaid(r, payBtn); });
            head.appendChild(payBtn);
          }
        }
        if (r.canDelete) {
          var del = U.el('button', { class: 'gl-hist-del', type: 'button', text: '删除' });
          del.addEventListener('click', function () { removeRecord(r, del); });
          head.appendChild(del);
        }

        var list = U.el('div', { class: 'gl-items-list' });
        items.forEach(function (it) {
          var tile = U.el('div', { class: 'gl-item' }, [
            U.el('div', { class: 'gl-item-main' }, [
              U.el('span', { class: 'gl-item-name', text: it.name }),
              U.el('span', { class: 'gl-item-qty', text: '×' + (it.qty || '1') + (it.unit || '') })
            ])
          ]);
          var meta = [];
          if (it.spec) meta.push(it.spec);
          if (it.reason) meta.push(it.reason);
          if (it.person) meta.push(it.person);
          if (it.note) meta.push(it.note);
          if (meta.length) tile.appendChild(U.el('span', { class: 'gl-item-meta', text: meta.join(' · ') }));
          tile.appendChild(U.el('span', { class: 'gl-item-amount', text: '货损 ' + money(it.loss) + ' · 赔付 ' + money(it.comp) }));
          list.appendChild(tile);
        });

        var box = U.el('div', { class: 'gl-hist' }, [head, list]);
        box.appendChild(U.el('div', { class: 'gl-hist-total', text: '合计：货损 ' + money(r.lossTotal) + ' · 赔付 ' + money(r.compTotal) }));
        if (r.note) box.appendChild(U.el('p', { class: 'gl-hist-note', text: r.note }));
        listWrap.appendChild(box);
      });
    }

    function togglePaid(r, btn) {
      btn.disabled = true;
      api.goodsLossPaid({ id: r.id, paid: !r.paid }).then(function () {
        UI.toast(r.paid ? '已恢复待赔付' : '已标记赔付', 'success');
        loadHistory();
      }).catch(function (e) {
        btn.disabled = false;
        UI.toast(e.message, 'error');
      });
    }

    function removeRecord(r, btn) {
      UI.confirm({
        title: '删除货损货赔记录',
        message: '确认删除 ' + shortDate(r.date) + ' 的这条记录？',
        confirmText: '删除'
      }).then(function (ok) {
        if (!ok) return;
        btn.disabled = true;
        api.goodsLossRemove({ id: r.id }).then(function () {
          UI.toast('已删除', 'success');
          loadHistory();
        }).catch(function (e) {
          btn.disabled = false;
          UI.toast(e.message, 'error');
        });
      });
    }
  };
})();
