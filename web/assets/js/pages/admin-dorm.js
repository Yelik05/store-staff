/* 管理端 — 宿舍水电：按月公示账单、查看缴费明细并确认收款 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  var PAY_STATUS = {
    pending: ['待确认', 'warn'],
    confirmed: ['已确认', 'success'],
    rejected: ['已驳回', 'danger']
  };

  function rateText(n) {
    return Number(n || 0).toFixed(4);
  }

  window.Pages['admin-dorm'] = function () {
    var state = { list: [], dormCount: 0 };
    var content = U.el('div');
    var head = U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '公示每月宿舍水电费：总费用 ÷ 当月住宿人天总数 = 每人每天单价，再按每人实际住宿天数（从入职日期起算）分摊；员工扫码支付后提交，店长在此确认收款。' }),
      U.el('div', { class: 'page-actions' }, [])
    ]);
    var newBtn = U.el('button', {
      class: 'btn btn-primary btn-sm', type: 'button',
      html: UI.icon('plus', 15) + '<span>公示新账单</span>',
      onclick: function () { openForm(null); }
    });
    head.querySelector('.page-actions').appendChild(newBtn);
    content.appendChild(head);

    var summary = U.el('div', { class: 'card' });
    var summaryBody = U.el('div', { class: 'card-body tight' });
    summary.appendChild(summaryBody);
    content.appendChild(summary);

    var listWrap = U.el('div');
    content.appendChild(listWrap);
    Layout.adminShell({ title: '宿舍水电', active: 'admin-dorm' }, content);

    load();

    function load() {
      listWrap.innerHTML = '';
      listWrap.appendChild(U.el('div', { class: 'card-body' }, [UI.skeleton(2)]));
      api.dormAdminList().then(function (res) {
        state.list = (res && res.list) || [];
        state.dormCount = (res && res.dormCount) || 0;
        summaryBody.innerHTML = '';
        summaryBody.appendChild(U.el('div', { class: 'flex gap-8', style: { alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' } }, [
          U.el('span', { class: 'small muted', text: '当前住宿员工' }),
          U.el('strong', { style: { fontSize: '20px', color: 'var(--brand)' }, text: state.dormCount + ' 人' })
        ]));
        if (!state.dormCount) {
          summaryBody.appendChild(U.el('p', { class: 'small muted', style: { margin: '8px 0 0' }, text: '暂无员工勾选住宿，请提醒员工在「信息修改 → 住宿登记」中勾选。' }));
        }
        paintList();
      }).catch(function (e) {
        listWrap.innerHTML = '';
        listWrap.appendChild(UI.errorState({ message: e.message, onRetry: load }));
      });
    }

    function paintList() {
      listWrap.innerHTML = '';
      if (!state.list.length) {
        var card = U.el('div', { class: 'card' });
        card.appendChild(U.el('div', { class: 'card-body' }, [
          UI.emptyState({ icon: 'home', title: '暂无宿舍水电账单', desc: '点击右上角「公示新账单」发布第一期水电费。' })
        ]));
        listWrap.appendChild(card);
        return;
      }
      state.list.forEach(function (b) {
        listWrap.appendChild(billCard(b));
      });
    }

    function billCard(b) {
      var card = U.el('div', { class: 'card' });
      var st = b.stats || { confirmed: 0, pending: 0, rejected: 0 };
      var headEl = U.el('div', { class: 'card-head stack' }, [
        U.el('div', { class: 'flex gap-8', style: { alignItems: 'center', flexWrap: 'wrap' } }, [
          U.el('div', { class: 'card-title', text: U.monthLabel(b.month) }),
          UI.badge(b.status === 'published' ? '已公示' : '已停止', b.status === 'published' ? 'success' : 'muted'),
          b.deadline ? UI.badge('截止 ' + U.fmtDate(b.deadline), 'info') : null
        ]),
        U.el('span', { class: 'small muted', text: '创建人 ' + (b.createdBy || '—') })
      ]);
      card.appendChild(headEl);

      var body = U.el('div', { class: 'card-body' });
      var grid = U.el('div', { class: 'info-list' });
      grid.appendChild(infoRow('水费 / 电费', U.money(b.waterFee) + ' / ' + U.money(b.electricFee) + ' 元'));
      if (Number(b.otherFee) > 0) grid.appendChild(infoRow('其他费用', U.money(b.otherFee) + ' 元'));
      grid.appendChild(infoRow('本期合计', U.money(b.totalFee) + ' 元'));
      grid.appendChild(infoRow('住宿人数 / 总人天', b.shareCount + ' 人 / ' + b.totalDays + ' 人天'));
      grid.appendChild(infoRow('每人每天单价', rateText(b.dayRate) + ' 元'));
      grid.appendChild(infoRow('人均应缴', U.money(b.perPerson) + ' 元'));
      grid.appendChild(infoRow('已收款', U.money(b.collected) + ' 元（' + st.confirmed + ' 人）'));
      if (b.note) grid.appendChild(infoRow('说明', b.note, true));
      body.appendChild(grid);

      var statsBox = U.el('div', { class: 'flex gap-8', style: { marginTop: '10px', flexWrap: 'wrap' } }, [
        UI.badge('已确认 ' + st.confirmed, 'success'),
        UI.badge('待确认 ' + st.pending, 'warn'),
        UI.badge('已驳回 ' + st.rejected, 'danger'),
        UI.badge('未提交 ' + b.unpaidCount, 'muted')
      ]);
      body.appendChild(statsBox);

      var ops = U.el('div', { class: 'flex gap-8', style: { marginTop: '12px', flexWrap: 'wrap' } }, [
        actionBtn('缴费明细', 'btn btn-primary btn-sm', function () { openDetail(b); }),
        actionBtn('编辑', 'btn btn-ghost btn-sm', function () { openForm(b); }),
        actionBtn('删除', 'btn btn-ghost btn-sm', function () { remove(b); })
      ]);
      body.appendChild(ops);

      card.appendChild(body);
      return card;
    }

    function actionBtn(text, cls, fn) {
      var btn = U.el('button', { class: cls, type: 'button', text: text });
      btn.addEventListener('click', fn);
      return btn;
    }

    /* ---------- 新建 / 编辑 ---------- */
    function openForm(bill) {
      var editing = !!bill;
      var qrKey = bill ? bill.payQrKey : '';
      var form = U.el('form', { class: 'form-stack', onsubmit: function (e) { e.preventDefault(); } });

      var monthInput = U.el('input', { class: 'input', type: 'month', value: bill ? bill.month : U.curMonth() });
      var waterInput = U.el('input', { class: 'input mono', type: 'number', min: '0', step: '0.01', value: bill ? bill.waterFee : '' });
      var electricInput = U.el('input', { class: 'input mono', type: 'number', min: '0', step: '0.01', value: bill ? bill.electricFee : '' });
      var otherInput = U.el('input', { class: 'input mono', type: 'number', min: '0', step: '0.01', value: bill ? bill.otherFee : '' });
      var payeeInput = U.el('input', { class: 'input', maxlength: '40', value: bill ? bill.payeeName : '', placeholder: '如：店长微信 / 支付宝姓名' });
      var deadlineInput = U.el('input', { class: 'input', type: 'date', value: bill ? bill.deadline : '' });
      var noteInput = U.el('textarea', { class: 'textarea', rows: 3, maxlength: 500 });
      noteInput.value = bill ? bill.note : '';

      var preview = U.el('p', { class: 'small muted', style: { margin: '6px 0 0' } });
      var previewList = U.el('div', { class: 'small muted', style: { marginTop: '4px', lineHeight: '1.7' } });
      var previewInfo = { totalDays: 0, headcount: 0, residents: [] };
      function updatePreview() {
        var total = Number(waterInput.value || 0) + Number(electricInput.value || 0) + Number(otherInput.value || 0);
        if (!previewInfo.totalDays) {
          preview.textContent = '该月暂无可分摊的住宿员工，请检查住宿登记与入职时间。';
          return;
        }
        var rate = total / previewInfo.totalDays;
        var avg = previewInfo.headcount > 0 ? total / previewInfo.headcount : 0;
        preview.textContent = '总人天 ' + previewInfo.totalDays + '，每人每天 ' + rateText(rate) + ' 元，人均参考 ' + U.money(avg) + ' 元。';
      }
      function refreshPreview() {
        preview.textContent = '正在计算当月住宿人天…';
        previewList.textContent = '';
        api.dormAdminPreview(monthInput.value).then(function (res) {
          previewInfo = res || { totalDays: 0, headcount: 0, residents: [] };
          updatePreview();
          var parts = (previewInfo.residents || []).map(function (r) {
            return r.displayName + ' ' + r.days + ' 天';
          });
          previewList.textContent = parts.length ? '住宿天数：' + parts.join('、') : '';
        }).catch(function (e) {
          previewInfo = { totalDays: 0, headcount: 0, residents: [] };
          preview.textContent = '人天计算失败：' + e.message;
        });
      }
      [waterInput, electricInput, otherInput].forEach(function (el) {
        el.addEventListener('input', updatePreview);
      });
      monthInput.addEventListener('change', refreshPreview);
      refreshPreview();

      var qrPreview = U.el('div', { class: 'small muted', text: qrKey ? '二维码已上传，可重新选择' : '未上传收款二维码' });
      var qrThumb = U.el('img', {
        alt: '收款二维码',
        style: { width: '96px', height: '96px', objectFit: 'cover', borderRadius: '8px', border: '1px solid var(--line-2)', display: qrKey ? '' : 'none', marginTop: '8px' }
      });
      if (qrKey) {
        api.getFileUrl(qrKey).then(function (url) { if (url) qrThumb.src = url; });
      }
      var qrInput = U.el('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
      var qrPick = U.el('label', { class: 'btn btn-ghost btn-sm', style: { cursor: 'pointer', margin: 0 } }, [
        U.el('span', { text: '上传收款二维码' }), qrInput
      ]);
      qrInput.addEventListener('change', function () {
        var f = qrInput.files && qrInput.files[0];
        if (!f) return;
        qrPreview.textContent = '上传中…';
        api.uploadFile(f, 'photo', 'other').then(function (res) {
          qrKey = res.key;
          qrPreview.textContent = '二维码已上传';
          api.getFileUrl(qrKey).then(function (url) {
            if (!url) return;
            qrThumb.src = url;
            qrThumb.style.display = '';
          });
        }).catch(function (e) {
          qrPreview.textContent = '上传失败，请重试';
          UI.toast(e.message, 'error');
        });
      });

      form.appendChild(U.el('div', { class: 'form-grid two' }, [
        U.el('div', { class: 'field' }, [U.el('span', { class: 'field-label', text: '账单月份' }), monthInput]),
        U.el('div', { class: 'field' }, [U.el('span', { class: 'field-label', text: '缴费截止日期' }), deadlineInput])
      ]));
      form.appendChild(U.el('div', { class: 'form-grid two' }, [
        U.el('div', { class: 'field' }, [U.el('span', { class: 'field-label', text: '水费（元）' }), waterInput]),
        U.el('div', { class: 'field' }, [U.el('span', { class: 'field-label', text: '电费（元）' }), electricInput])
      ]));
      form.appendChild(U.el('div', { class: 'field' }, [U.el('span', { class: 'field-label', text: '其他费用（元）' }), otherInput]));
      form.appendChild(preview);
      form.appendChild(previewList);
      form.appendChild(U.el('div', { class: 'field' }, [U.el('span', { class: 'field-label', text: '收款人' }), payeeInput]));
      form.appendChild(U.el('div', { class: 'field' }, [
        U.el('span', { class: 'field-label', text: '收款二维码' }),
        U.el('div', { class: 'flex gap-8', style: { alignItems: 'center' } }, [qrPick, qrPreview]),
        qrThumb
      ]));
      form.appendChild(U.el('div', { class: 'field' }, [U.el('span', { class: 'field-label', text: '费用说明' }), noteInput]));

      UI.openModal({
        title: editing ? '编辑账单 · ' + bill.month : '公示新账单',
        subtitle: '保存后按当月住宿人天重新计算并公示',
        size: 'md',
        body: form,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '保存并公示', class: 'btn-primary',
            onClick: function (btn, close) {
              var payload = {
                id: bill ? bill.id : '',
                month: monthInput.value,
                waterFee: waterInput.value,
                electricFee: electricInput.value,
                otherFee: otherInput.value,
                payeeName: payeeInput.value.trim(),
                deadline: deadlineInput.value,
                note: noteInput.value.trim(),
                payQrKey: qrKey
              };
              if (!payload.month) { UI.toast('请选择账单月份', 'error'); return false; }
              if (Number(waterInput.value || 0) + Number(electricInput.value || 0) + Number(otherInput.value || 0) <= 0) {
                UI.toast('请填写水费、电费或其他费用金额', 'error');
                return false;
              }
              UI.btnLoading(btn, true, '保存中…');
              api.dormAdminSave(payload).then(function () {
                UI.btnLoading(btn, false);
                close();
                UI.toast(editing ? '账单已更新' : '账单已公示', 'success');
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

    function remove(bill) {
      UI.confirm({
        title: '删除账单',
        message: '确认删除 ' + bill.month + ' 的宿舍水电账单？该期全部支付记录也会一并删除。',
        confirmText: '删除',
        danger: true
      }).then(function (yes) {
        if (!yes) return;
        api.dormAdminDelete(bill.id).then(function () {
          UI.toast('账单已删除', 'success');
          load();
        }).catch(function (e) { UI.toast(e.message, 'error'); });
      });
    }

    /* ---------- 缴费明细 ---------- */
    function openDetail(bill) {
      var body = U.el('div');
      body.appendChild(U.el('div', { class: 'card-body' }, [UI.skeleton(2)]));
      var layer = UI.openModal({
        title: '缴费明细 · ' + bill.month,
        subtitle: '逐人确认收款或驳回支付记录',
        size: 'lg',
        body: body,
        footer: [{ text: '关闭', class: 'btn-ghost' }]
      });
      renderDetail(layer, bill.id);
    }

    function renderDetail(layer, billId) {
      layer.body.innerHTML = '';
      api.dormAdminDetail(billId).then(function (res) {
        layer.body.innerHTML = '';
        var rows = (res && res.rows) || [];
        var stats = (res && res.stats) || { confirmed: 0, pending: 0, rejected: 0 };
        layer.body.appendChild(U.el('div', { class: 'flex gap-8', style: { marginBottom: '12px', flexWrap: 'wrap' } }, [
          UI.badge('已确认 ' + stats.confirmed, 'success'),
          UI.badge('待确认 ' + stats.pending, 'warn'),
          UI.badge('已驳回 ' + stats.rejected, 'danger')
        ]));
        if (!rows.length) {
          layer.body.appendChild(UI.emptyState({ icon: 'users', title: '暂无住宿员工', desc: '请先在员工信息中勾选住宿。' }));
          return;
        }
        rows.forEach(function (r) {
          var p = r.payment;
          var meta = p ? (PAY_STATUS[p.status] || [p.status, 'muted']) : null;
          var row = U.el('div', {
            style: {
              borderBottom: '1px solid var(--line-2)', padding: '10px 0',
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap'
            }
          });
          var left = U.el('div', { style: { minWidth: '0' } }, [
            U.el('div', { class: 'flex gap-8', style: { alignItems: 'center', flexWrap: 'wrap' } }, [
              U.el('strong', { text: r.displayName }),
              r.position ? UI.badge(r.position, 'brand') : null,
              meta ? UI.badge(meta[0], meta[1]) : UI.badge('未提交', 'muted')
            ]),
            U.el('div', { class: 'small muted', style: { marginTop: '3px' }, text: '住宿 ' + r.dormDays + ' 天 · 应缴 ' + U.money(r.amount) + ' 元' }),
            p ? U.el('div', { class: 'small muted', style: { marginTop: '3px' }, text: '提交 ' + U.money(p.amount) + ' 元 · ' + U.fmtTime(p.paidAt) + (p.note ? ' · ' + p.note : '') }) : null,
            p && p.reviewNote ? U.el('div', { class: 'small', style: { marginTop: '3px', color: 'var(--danger)' }, text: '驳回原因：' + p.reviewNote }) : null
          ]);
          row.appendChild(left);

          if (p && p.proofKey) {
            var viewProof = U.el('button', { class: 'btn-text', type: 'button', text: '支付凭证' });
            viewProof.addEventListener('click', function () {
              api.getFileUrl(p.proofKey).then(function (url) {
                if (!url) { UI.toast('凭证已失效', 'error'); return; }
                UI.imageViewer({ url: url, title: '支付凭证 · ' + r.displayName });
              });
            });
            left.appendChild(viewProof);
          }

          if (p && p.status === 'pending') {
            var ops = U.el('div', { class: 'table-actions' });
            var ok = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '确认收款' });
            ok.addEventListener('click', function () { confirmPay(layer, billId, p.id, 'confirm', ''); });
            var no = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '驳回' });
            no.addEventListener('click', function () { askReject(layer, billId, p.id); });
            ops.appendChild(ok);
            ops.appendChild(no);
            row.appendChild(ops);
          } else if (p && p.status === 'confirmed') {
            row.appendChild(U.el('span', { class: 'small muted', text: '确认人 ' + (p.confirmedBy || '—') }));
          }
          layer.body.appendChild(row);
        });
      }).catch(function (e) {
        layer.body.innerHTML = '';
        layer.body.appendChild(UI.errorState({ message: e.message, onRetry: function () { renderDetail(layer, billId); } }));
      });
    }

    function confirmPay(layer, billId, paymentId, action, reviewNote) {
      api.dormAdminConfirm({ paymentId: paymentId, action: action, reviewNote: reviewNote }).then(function () {
        UI.toast(action === 'confirm' ? '已确认收款' : '已驳回支付记录', 'success');
        renderDetail(layer, billId);
        load();
      }).catch(function (e) { UI.toast(e.message, 'error'); });
    }

    function askReject(layer, billId, paymentId) {
      var input = U.el('textarea', { class: 'textarea', rows: 3, maxlength: 200, placeholder: '填写驳回原因，员工可在宿舍水电页看到' });
      var box = U.el('div', { class: 'form-stack' }, [
        U.el('div', { class: 'field' }, [U.el('span', { class: 'field-label', text: '驳回原因' }), input])
      ]);
      var modal = UI.openModal({
        title: '驳回支付记录',
        size: 'sm',
        body: box,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '确认驳回', class: 'btn-danger',
            onClick: function (btn) {
              var note = input.value.trim();
              if (!note) { UI.toast('请填写驳回原因', 'error'); return false; }
              UI.btnLoading(btn, true, '提交中…');
              api.dormAdminConfirm({ paymentId: paymentId, action: 'reject', reviewNote: note }).then(function () {
                UI.btnLoading(btn, false);
                modal.close();
                UI.toast('已驳回', 'success');
                renderDetail(layer, billId);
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

    function infoRow(label, value, block) {
      return U.el('div', { class: 'info-row' + (block ? ' block' : '') }, [
        U.el('span', { class: 'info-label', text: label }),
        U.el('span', { class: 'info-value', text: value })
      ]);
    }
  };
})();
