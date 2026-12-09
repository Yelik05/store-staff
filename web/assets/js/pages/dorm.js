/* 员工端 — 宿舍水电：查看月度公示账单、弹窗扫码支付并提交支付记录 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  var STATUS = {
    pending: { text: '待店长确认', cls: 'warn' },
    confirmed: { text: '已确认收款', cls: 'success' },
    rejected: { text: '已被驳回', cls: 'danger' }
  };

  function rateText(n) {
    return Number(n || 0).toFixed(4);
  }

  window.Pages['dorm'] = function () {
    var content = U.el('div');
    Layout.staffShell({ title: '水电费公示', back: 'dorm-manage.html', active: 'profile' }, content);

    content.appendChild(U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '查看每月宿舍水电费应缴与支付状态；扫码支付后提交，店长确认收款。' })
    ]));

    var listWrap = U.el('div');
    content.appendChild(listWrap);

    load();

    function load() {
      listWrap.innerHTML = '';
      listWrap.appendChild(U.el('div', { class: 'card-body' }, [UI.skeleton(3)]));
      api.dormMy().then(function (res) {
        listWrap.innerHTML = '';
        if (!res || !res.dorm) {
          listWrap.appendChild(U.el('div', { class: 'card' }, [
            U.el('div', { class: 'card-body' }, [
              UI.emptyState({
                icon: 'home',
                title: '尚未登记住宿',
                desc: '如需使用宿舍水电功能，请先到「我的 → 编辑资料 → 住宿登记」勾选住宿舍。'
              })
            ])
          ]));
          return;
        }
        var list = res.list || [];
        if (!list.length) {
          listWrap.appendChild(U.el('div', { class: 'card' }, [
            U.el('div', { class: 'card-body' }, [
              UI.emptyState({ icon: 'home', title: '暂无账单', desc: '店长公示宿舍水电费后，这里会显示每月账单。' })
            ])
          ]));
          return;
        }
        list.forEach(function (b) { listWrap.appendChild(billCard(b)); });
      }).catch(function (e) {
        listWrap.innerHTML = '';
        listWrap.appendChild(UI.errorState({ message: e.message, onRetry: load }));
      });
    }

    function billCard(b) {
      var p = b.payment;
      var share = b.share;
      var meta = p ? (STATUS[p.status] || { text: p.status, cls: 'muted' })
        : (share ? { text: '待支付', cls: 'warn' } : { text: '未参与分摊', cls: 'muted' });

      var card = U.el('div', { class: 'card' });

      /* 头部：月份 + 状态 + 截止日 */
      var head = U.el('div', { class: 'card-head stack' }, [
        U.el('div', { class: 'flex gap-8', style: { alignItems: 'center', flexWrap: 'wrap' } }, [
          U.el('div', { class: 'card-title', text: U.monthLabel(b.month) + ' 水电费' }),
          UI.badge(meta.text, meta.cls)
        ]),
        b.deadline ? U.el('span', { class: 'small muted', text: '请于 ' + U.fmtDate(b.deadline) + ' 前完成支付' }) : null
      ]);
      card.appendChild(head);

      var body = U.el('div', { class: 'card-body' });

      if (!share) {
        body.appendChild(U.el('div', { class: 'alert alert-info' }, [
          U.el('div', { text: '本期账单未包含你的住宿分摊（可能在你入住前已公示），请联系店长核对入职时间。' })
        ]));
        card.appendChild(body);
        return card;
      }

      /* 应缴金额主区块 */
      var hero = U.el('div', {
        style: {
          padding: '14px 16px', borderRadius: '14px', background: 'var(--surface-2)',
          display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap'
        }
      }, [
        U.el('div', {}, [
          U.el('div', { class: 'small muted', text: '本期应缴' }),
          U.el('div', { style: { fontSize: '26px', fontWeight: '700', color: 'var(--brand)', lineHeight: '1.3' }, text: U.money(share.amount) + ' 元' })
        ]),
        U.el('div', { class: 'small muted', style: { textAlign: 'right', lineHeight: '1.6' } }, [
          U.el('div', { text: '住宿 ' + share.days + ' 天' }),
          U.el('div', { text: '单价 ' + rateText(b.dayRate) + ' 元/人天' })
        ])
      ]);
      body.appendChild(hero);

      /* 费用摘要 */
      var fees = U.el('div', { class: 'flex gap-8', style: { marginTop: '10px', flexWrap: 'wrap' } }, [
        feeChip('水费', b.waterFee),
        feeChip('电费', b.electricFee),
        Number(b.otherFee) > 0 ? feeChip('其他', b.otherFee) : null,
        feeChip('本期合计', b.totalFee, true)
      ]);
      body.appendChild(fees);
      body.appendChild(U.el('p', {
        class: 'small muted',
        style: { margin: '8px 0 0' },
        text: '住宿人数 ' + b.headcount + ' 人 · 总人天 ' + b.totalDays + ' 人天'
      }));

      if (b.note) {
        body.appendChild(U.el('p', {
          class: 'small',
          style: { margin: '10px 0 0', padding: '8px 10px', borderLeft: '3px solid var(--line-2)', color: 'var(--ink-2)' },
          text: b.note
        }));
      }

      if (p && p.status === 'rejected' && p.reviewNote) {
        body.appendChild(U.el('div', { class: 'alert alert-danger', style: { marginTop: '10px' } }, [
          U.el('div', { text: '驳回原因：' + p.reviewNote })
        ]));
      }

      /* 支付记录状态 */
      if (p && p.status === 'pending') {
        body.appendChild(U.el('p', {
          class: 'small muted', style: { margin: '10px 0 0' },
          text: '已于 ' + U.fmtTime(p.paidAt) + ' 提交支付记录，等待店长确认收款。'
        }));
      } else if (p && p.status === 'confirmed') {
        body.appendChild(U.el('p', {
          class: 'small muted', style: { margin: '10px 0 0' },
          text: '已于 ' + U.fmtTime(p.confirmedAt || p.paidAt) + ' 完成缴纳，感谢配合。'
        }));
      }

      var action;
      if (!p || p.status === 'rejected') {
        action = U.el('button', { class: 'btn btn-primary btn-block', type: 'button', text: p ? '重新支付水电费' : '支付水电费', style: { marginTop: '14px' } });
      } else {
        action = U.el('button', { class: 'btn btn-ghost btn-block', type: 'button', text: '查看支付状态', style: { marginTop: '14px' } });
      }
      action.addEventListener('click', function () { openPayment(b); });
      body.appendChild(action);

      card.appendChild(body);
      return card;
    }

    function feeChip(label, value, strong) {
      return U.el('div', {
        style: {
          flex: '1 1 70px', padding: '8px 10px', borderRadius: '10px',
          background: strong ? 'rgba(225,6,0,0.06)' : 'var(--surface-2)'
        }
      }, [
        U.el('span', { class: 'small muted', style: { display: 'block' }, text: label }),
        U.el('strong', { style: { fontSize: '14px', color: strong ? 'var(--brand)' : 'inherit' }, text: U.money(value) + ' 元' })
      ]);
    }

    /* 支付弹窗：二维码 + 我已支付 + 状态 */
    function openPayment(b) {
      var p = b.payment;
      var canPay = !p || p.status === 'rejected';
      var proofKey = '';
      var body = U.el('div', { class: 'form-stack' });

      /* 状态 */
      if (p) {
        var meta = STATUS[p.status] || { text: p.status, cls: 'muted' };
        var statusBox = U.el('div', {
          class: 'flex gap-8',
          style: { alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }
        }, [
          UI.badge(meta.text, meta.cls),
          U.el('span', { class: 'small muted', text: p.status === 'confirmed' ? '确认人 ' + (p.confirmedBy || '—') : '提交于 ' + U.fmtTime(p.paidAt) })
        ]);
        body.appendChild(statusBox);
        if (p.status === 'rejected' && p.reviewNote) {
          body.appendChild(U.el('div', { class: 'alert alert-danger' }, [
            U.el('div', { text: '驳回原因：' + p.reviewNote })
          ]));
        }
      }

      /* 应缴金额 */
      body.appendChild(U.el('div', {
        style: { padding: '12px 14px', borderRadius: '12px', background: 'var(--surface-2)' }
      }, [
        U.el('div', { class: 'flex gap-8', style: { justifyContent: 'space-between', alignItems: 'baseline' } }, [
          U.el('span', { class: 'small muted', text: '应缴金额' }),
          U.el('strong', { style: { fontSize: '22px', color: 'var(--brand)' }, text: U.money(b.share.amount) + ' 元' })
        ]),
        U.el('div', { class: 'small muted', style: { marginTop: '4px', textAlign: 'right' }, text: b.share.days + ' 天 × ' + rateText(b.dayRate) + ' 元/人天' })
      ]));

      /* 收款二维码 */
      if (b.payQrKey) {
        var qrBox = U.el('div', { style: { textAlign: 'center', padding: '6px 0 0' } });
        var qr = U.el('img', {
          alt: '收款二维码',
          style: { width: '200px', maxWidth: '100%', borderRadius: '10px', cursor: 'zoom-in', border: '1px solid var(--line-2)' }
        });
        api.getFileUrl(b.payQrKey).then(function (url) {
          if (!url) return;
          qr.src = url;
          qr.addEventListener('click', function () { UI.imageViewer({ url: url, title: '收款二维码 · ' + b.month }); });
        });
        qrBox.appendChild(qr);
        if (b.payeeName) qrBox.appendChild(U.el('p', { class: 'small muted', style: { margin: '6px 0 0' }, text: '收款人：' + b.payeeName }));
        body.appendChild(qrBox);
      } else if (b.payeeName) {
        body.appendChild(U.el('p', { class: 'small muted', text: '收款人：' + b.payeeName + '，请联系店长获取收款方式。' }));
      }

      /* 已提交记录 */
      if (p) {
        var info = U.el('div', { class: 'small muted', style: { lineHeight: '1.7' } }, [
          U.el('div', { text: '提交金额：' + U.money(p.amount) + ' 元' }),
          p.paidAt ? U.el('div', { text: '提交时间：' + U.fmtTime(p.paidAt) }) : null,
          p.note ? U.el('div', { text: '备注：' + p.note }) : null
        ]);
        body.appendChild(info);
        if (p.proofKey) {
          var viewProof = U.el('button', { class: 'btn-text', type: 'button', text: '查看支付凭证' });
          viewProof.addEventListener('click', function () {
            api.getFileUrl(p.proofKey).then(function (url) {
              if (!url) { UI.toast('凭证已失效', 'error'); return; }
              UI.imageViewer({ url: url, title: '支付凭证 · ' + b.month });
            });
          });
          body.appendChild(viewProof);
        }
      }

      /* 支付动作：上传凭证 + 备注 + 我已经支付 */
      var footer = [{ text: '关闭', class: 'btn-ghost' }];
      if (canPay) {
        var proofTip = U.el('div', { class: 'small muted', text: '可选：上传支付截图，便于店长核对。' });
        var fileInput = U.el('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
        var pick = U.el('label', { class: 'btn btn-ghost btn-sm', style: { cursor: 'pointer', margin: 0 } }, [
          U.el('span', { text: '上传支付截图' }), fileInput
        ]);
        fileInput.addEventListener('change', function () {
          var f = fileInput.files && fileInput.files[0];
          if (!f) return;
          proofTip.textContent = '上传中…';
          api.uploadFile(f, 'photo', 'other').then(function (res) {
            proofKey = res.key;
            proofTip.textContent = '截图已上传，提交后店长可查看。';
          }).catch(function (e) {
            proofTip.textContent = '上传失败，请重试';
            UI.toast(e.message, 'error');
          });
        });

        var noteInput = U.el('textarea', { class: 'textarea', rows: 2, maxlength: 255, placeholder: '支付备注（可选，如微信/支付宝尾号）' });
        body.appendChild(U.el('div', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: '支付截图' }),
          U.el('div', { class: 'flex gap-8', style: { alignItems: 'center' } }, [pick, proofTip])
        ]));
        body.appendChild(U.el('div', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: '备注' }),
          noteInput
        ]));

        footer.push({
          text: p && p.status === 'rejected' ? '重新提交支付' : '我已支付',
          class: 'btn-primary',
          onClick: function (btn, close) {
            UI.btnLoading(btn, true, '提交中…');
            api.dormPay({ billId: b.id, note: noteInput.value.trim(), proofKey: proofKey }).then(function () {
              UI.btnLoading(btn, false);
              close();
              UI.toast('已提交，等待店长确认收款', 'success');
              load();
            }).catch(function (e) {
              UI.btnLoading(btn, false);
              UI.toast(e.message, 'error');
            });
            return false;
          }
        });
      } else if (p && p.status === 'confirmed') {
        body.appendChild(U.el('p', { class: 'small muted', style: { textAlign: 'center', margin: 0 }, text: '本期费用已完成缴纳，感谢配合。' }));
      } else if (p && p.status === 'pending') {
        body.appendChild(U.el('p', { class: 'small muted', style: { textAlign: 'center', margin: 0 }, text: '支付记录已提交，等待店长确认收款。' }));
      }

      UI.openModal({
        title: U.monthLabel(b.month) + ' 水电费',
        subtitle: '扫码支付后点击「我已支付」，店长确认后完成',
        size: 'sm',
        body: body,
        footer: footer
      });
    }
  };
})();
