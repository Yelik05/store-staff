/* 员工端 — 物料报废：右上角「录入」弹窗登记，一次可添加多个报废产品 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  var REASONS = ['打烊报废', '操作错误', '掉落地面'];
  var PERSON_REASONS = ['操作错误', '掉落地面'];
  var UNITS = ['个', '克', '份', '袋'];

  function shortDate(v) {
    var s = String(v || '');
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.slice(5).replace('-', '/') : s;
  }

  window.Pages['scrap'] = function () {
    var content = U.el('div');
    Layout.staffShell({ title: '物料报废', back: 'profile.html', active: 'profile' }, content);

    var state = { month: U.curMonth(), list: [] };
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

    var listWrap = U.el('div', { class: 'scrap-history' });

    content.appendChild(U.el('div', { class: 'card' }, [
      U.el('div', { class: 'card-head' }, [
        U.el('div', {}, [
          U.el('div', { class: 'card-title', text: '报废记录' }),
          histStatus
        ]),
        entryBtn
      ]),
      U.el('div', { class: 'fs-month-bar' }, [
        U.el('span', { class: 'small muted', text: '月份' }),
        monthInput
      ]),
      listWrap
    ]));
    content.appendChild(U.el('p', { class: 'text-center small muted', text: '报废记录仅本人可删除，店长可删除全部。' }));

    boot();

    function boot() {
      /* 历史记录优先渲染；人员名单非首屏关键路径，空闲时再取（60 秒短缓存） */
      loadHistory();
      U.defer(function () {
        api.cached('contacts.names:' + cacheScope(), 60000, api.staffContacts).then(function (res) {
          var ses = Auth.current() || {};
          staffNames = ((res && res.list) || []).map(function (s) { return s.displayName || s.name; }).filter(Boolean);
          if (ses.name && staffNames.indexOf(ses.name) < 0) staffNames.unshift(ses.name);
        }).catch(function () {
          staffNames = [];
        }).then(function () {
          entryBtn.disabled = false;
        });
      });
    }

    function cacheScope() {
      var ses = Auth.current() || {};
      return String(ses.accountId || ses.staffId || '');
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
      var noteInput = U.el('input', { class: 'input', placeholder: '本次报废说明（可选）', maxlength: '200' });
      var itemsBox = U.el('div', { class: 'scrap-items' });

      var body = U.el('div', { class: 'scrap-modal-form' }, [
        U.el('div', { class: 'scrap-meta' }, [
          U.el('div', { class: 'scrap-field' }, [
            U.el('span', { class: 'field-label', text: '报废日期' }), dateInput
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
        title: '录入 · 物料报废',
        subtitle: '同一次录入可添加多个产品',
        size: 'md',
        body: body,
        dismissible: false,
        onClose: function () { modalRef = null; },
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '提交报废',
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

    function addRow(itemsBox, names) {
      var row = U.el('div', { class: 'scrap-row no-person' });
      var nameI = U.el('input', { class: 'input scrap-name', placeholder: '产品名称', maxlength: '60' });
      var qtyI = U.el('input', { class: 'input scrap-qty', type: 'number', min: '0', step: '1', placeholder: '数量', value: '1' });
      var unitS = U.el('select', { class: 'input scrap-unit' });
      UNITS.forEach(function (u) { unitS.appendChild(U.el('option', { value: u, text: u, selected: u === '个' })); });
      var reasonS = U.el('select', { class: 'input scrap-reason' });
      REASONS.forEach(function (r) { reasonS.appendChild(U.el('option', { value: r, text: r })); });
      var personS = U.el('select', { class: 'input scrap-person hidden' });
      personS.appendChild(U.el('option', { value: '', text: '选择人员' }));
      (names.length ? names : []).forEach(function (n) {
        personS.appendChild(U.el('option', { value: n, text: n }));
      });
      var noteI = U.el('input', { class: 'input scrap-note', placeholder: '备注（可选）', maxlength: '100' });
      var delBtn = U.el('button', { class: 'scrap-del', type: 'button', title: '移除这一项', html: UI.icon('trash', 16) });
      delBtn.addEventListener('click', function () {
        row.parentNode.removeChild(row);
        if (!itemsBox.children.length) addRow(itemsBox, names);
      });
      reasonS.addEventListener('change', function () {
        var need = PERSON_REASONS.indexOf(reasonS.value) >= 0;
        personS.classList.toggle('hidden', !need);
        row.classList.toggle('no-person', !need);
        if (!need) personS.value = '';
      });
      row.appendChild(nameI);
      row.appendChild(qtyI);
      row.appendChild(unitS);
      row.appendChild(delBtn);
      row.appendChild(reasonS);
      row.appendChild(personS);
      row.appendChild(noteI);
      itemsBox.appendChild(row);
    }

    function submit(opts) {
      if (!opts.date) { UI.toast('请选择报废日期', 'error'); return; }
      var items = [];
      var invalid = '';
      U.$$('.scrap-row', opts.itemsBox).forEach(function (row) {
        var name = String(row.querySelector('.scrap-name').value || '').trim();
        if (!name) return;
        var reason = row.querySelector('.scrap-reason').value || '';
        var person = row.querySelector('.scrap-person').value || '';
        if (PERSON_REASONS.indexOf(reason) >= 0 && !person) invalid = name;
        items.push({
          name: name,
          qty: String(row.querySelector('.scrap-qty').value || '1').trim() || '1',
          unit: row.querySelector('.scrap-unit').value || '个',
          reason: reason,
          person: person,
          note: String(row.querySelector('.scrap-note').value || '').trim()
        });
      });
      if (!items.length) { UI.toast('请至少填写一个报废产品', 'error'); return; }
      if (invalid) { UI.toast('「' + invalid + '」需选择相关人员', 'error'); return; }

      UI.btnLoading(opts.btn, true, '提交中…');
      api.scrapSave({
        date: opts.date,
        items: items,
        note: opts.note,
        operator: opts.operator
      }).then(function () {
        UI.toast('已提交报废', 'success');
        var mm = String(opts.date).slice(0, 7);
        if (mm && monthInput.value !== mm) { monthInput.value = mm; state.month = mm; }
        api.invalidate('scrap.list:');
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
      listWrap.appendChild(UI.skeleton(2));
      var key = 'scrap.list:' + cacheScope() + ':' + state.month;
      api.cached(key, 30000, function () {
        return api.scrapList({ month: state.month });
      }).then(function (res) {
        state.list = (res && res.list) || [];
        renderHistory();
      }).catch(function () {
        histStatus.textContent = '读取失败';
        listWrap.innerHTML = '';
        listWrap.appendChild(U.el('div', { class: 'fs-empty', text: '记录加载失败，请稍后刷新重试' }));
      });
    }

    function renderHistory() {
      listWrap.innerHTML = '';
      if (!state.list.length) {
        histStatus.textContent = '本月暂无记录';
        listWrap.appendChild(U.el('div', { class: 'fs-empty', text: '本月还没有报废记录，点击右上角「录入」添加' }));
        return;
      }
      histStatus.textContent = '共 ' + state.list.length + ' 次 · 最近 ' + shortDate(state.list[0].date);

      /* 分片渲染：先展示最近 6 次，滚动到底部附近再追加，避免一次挂满多条明细 */
      var CHUNK = 6;
      var cursor = 0;
      var moreBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '加载更多' });
      var observer = null;
      moreBtn.style.display = 'block';
      moreBtn.style.margin = '10px auto 0';
      moreBtn.addEventListener('click', appendMore);

      function recordNode(r) {
        var items = r.items || [];
        var reasons = [];
        items.forEach(function (it) {
          if (it.reason && reasons.indexOf(it.reason) < 0) reasons.push(it.reason);
        });
        var uniformReason = reasons.length === 1 ? reasons[0] : '';

        var head = U.el('div', { class: 'scrap-hist-head' }, [
          U.el('span', { class: 'scrap-hist-date', text: shortDate(r.date) }),
          U.el('span', { class: 'scrap-hist-op', text: r.operator || '—' }),
          uniformReason ? U.el('span', { class: 'scrap-hist-reason', text: uniformReason }) : null,
          U.el('span', { class: 'scrap-hist-count', text: items.length + ' 项' })
        ]);
        if (r.canDelete) {
          var del = U.el('button', { class: 'scrap-hist-del', type: 'button', text: '删除' });
          del.addEventListener('click', function () { removeRecord(r, del); });
          head.appendChild(del);
        }

        var list = U.el('div', { class: 'scrap-items-list' });
        items.forEach(function (it) {
          var tile = U.el('div', { class: 'scrap-item' }, [
            U.el('div', { class: 'scrap-item-main' }, [
              U.el('span', { class: 'scrap-item-name', text: it.name }),
              U.el('span', { class: 'scrap-item-qty', text: '×' + (it.qty || '1') + (it.unit || '') })
            ])
          ]);
          var meta = [];
          if (!uniformReason && it.reason) meta.push(it.reason);
          if (it.person) meta.push(it.person);
          if (it.note) meta.push(it.note);
          if (meta.length) tile.appendChild(U.el('span', { class: 'scrap-item-meta', text: meta.join(' · ') }));
          list.appendChild(tile);
        });

        var box = U.el('div', { class: 'scrap-hist' }, [head, list]);
        if (r.note) box.appendChild(U.el('p', { class: 'scrap-hist-note', text: r.note }));
        return box;
      }

      function appendMore() {
        var end = Math.min(state.list.length, cursor + CHUNK);
        for (; cursor < end; cursor++) listWrap.appendChild(recordNode(state.list[cursor]));
        if (moreBtn.parentNode === listWrap) listWrap.appendChild(moreBtn);
        if (cursor >= state.list.length) {
          if (moreBtn.parentNode) moreBtn.parentNode.removeChild(moreBtn);
          if (observer) { observer.disconnect(); observer = null; }
        } else if (!moreBtn.parentNode) {
          listWrap.appendChild(moreBtn);
        }
      }

      appendMore();
      if (cursor < state.list.length && typeof IntersectionObserver !== 'undefined') {
        observer = new IntersectionObserver(function (entries) {
          if (entries.some(function (e) { return e.isIntersecting; })) appendMore();
        }, { rootMargin: '400px 0px' });
        observer.observe(moreBtn);
      }
    }

    function removeRecord(r, btn) {
      UI.confirm({
        title: '删除报废记录',
        message: '确认删除 ' + shortDate(r.date) + ' 的这条报废记录？',
        confirmText: '删除'
      }).then(function (ok) {
        if (!ok) return;
        btn.disabled = true;
        api.scrapRemove({ id: r.id }).then(function () {
          UI.toast('已删除', 'success');
          api.invalidate('scrap.list:');
          loadHistory();
        }).catch(function (e) {
          btn.disabled = false;
          UI.toast(e.message, 'error');
        });
      });
    }
  };
})();
