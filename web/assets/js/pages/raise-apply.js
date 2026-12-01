/* 员工端 — 涨薪申请：员工弹窗提交并查看进度；店长（超级管理员）仅审批 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  var POSTS = ['炸鸡站', '煎制站', '汉堡站', '服务站', '通岗'];
  var ADVANCED = ['训练三步骤', '解冻腌制技能', '顾客服务技能', '值班管理'];

  var STATUS = {
    pending: { label: '待审批', type: 'warn' },
    approved: { label: '已通过', type: 'success' },
    rejected: { label: '已驳回', type: 'danger' }
  };

  var NOTES = [
    '涨薪申请请与18日前发起，28日前进行岗位鉴定，鉴定通过后次月生效涨薪。',
    '评审综合岗位技能、量化分、出勤与实际情况。',
    '薪资架构季度复核，持续2月量化分低于80分，则降薪0.5，次月生效',
    '若在门店运营中触犯S、M项则降薪0.5，次月生效。'
  ];

  window.Pages['raise-apply'] = function () {
    var content = U.el('div');
    Layout.staffShell({ title: '涨薪申请', back: 'profile.html', active: 'profile' }, content);

    var ses = (typeof Auth !== 'undefined' && Auth.current) ? Auth.current() : null;
    var myStaffId = ses ? ses.staffId : '';
    /* 角色以服务端返回为准，Auth.isSuper() 作为首屏兜底 */
    var canReview = !!(typeof Auth !== 'undefined' && Auth.isSuper && Auth.isSuper());
    var minePending = false;

    /* 超管只审批：不创建任何提交入口与提交表单 */
    var applyBtn = null;
    if (!canReview) {
      applyBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '提交申请' });
      applyBtn.addEventListener('click', function () {
        if (canReview) return;
        if (minePending) { UI.toast('你已有待审批的申请，请等待审批结果', 'error'); return; }
        openApply();
      });
    }

    var descEl = U.el('p', {
      text: canReview ? '查看并审批员工提交的涨薪申请。' : '涨薪按岗位技能、量化分与门店表现综合评估。提交后可在本页查看审批进度。'
    });

    content.appendChild(U.el('div', { class: 'page-head' }, [
      descEl,
      applyBtn ? U.el('div', { class: 'page-actions' }, [applyBtn]) : null
    ]));

    var listStatus = U.el('div', { class: 'card-sub', text: '加载中…' });
    var listTitle = U.el('div', { class: 'section-title', text: canReview ? '全部申请' : '我的申请进度' });
    var listWrap = U.el('div');
    /* 列表标题独立展示，申请记录各自成卡，不再外套一张大卡 */
    var listHeadEl = U.el('div', { class: 'section-head' }, [
      U.el('div', {}, [listTitle, listStatus])
    ]);
    content.appendChild(listHeadEl);
    content.appendChild(listWrap);

    /* 角色信息以接口返回的 isSuper 校准，避免前端会话字段异常时误显示提交入口 */
    function syncRoleUI() {
      descEl.textContent = canReview
        ? '查看并审批员工提交的涨薪申请。'
        : '涨薪按岗位技能、量化分与门店表现综合评估。提交后可在本页查看审批进度。';
      listTitle.textContent = canReview ? '全部申请' : '我的申请进度';
      if (canReview) {
        if (applyBtn && applyBtn.parentNode) {
          var box = applyBtn.parentNode;
          box.removeChild(applyBtn);
          if (box.classList.contains('page-actions') && !box.children.length && box.parentNode) {
            box.parentNode.removeChild(box);
          }
        }
        applyBtn = null;
      } else if (!applyBtn) {
        applyBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '提交申请' });
        applyBtn.addEventListener('click', function () {
          if (canReview) return;
          if (minePending) { UI.toast('你已有待审批的申请，请等待审批结果', 'error'); return; }
          openApply();
        });
        content.querySelector('.page-head').appendChild(U.el('div', { class: 'page-actions' }, [applyBtn]));
      }
    }

    content.appendChild(U.el('div', { class: 'card' }, [
      U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '评审说明' })
      ]),
      U.el('div', { class: 'card-body tight' }, NOTES.map(function (t, i) {
        return U.el('div', {
          style: {
            display: 'flex', alignItems: 'flex-start', gap: '8px', padding: '8px 0',
            borderBottom: i < NOTES.length - 1 ? '1px solid var(--line)' : '0'
          }
        }, [
          U.el('span', { style: { flex: '0 0 auto', marginTop: '1px', color: 'var(--ink-3)' }, html: UI.icon('info', 15) }),
          U.el('span', { class: 'small', style: { lineHeight: '1.7' }, text: t })
        ]);
      }))
    ]));

    load();

    /* ---------- 提交申请（弹窗，与其他页面「录入」一致） ---------- */
    function openApply() {
      if (canReview) return;
      var postSel = U.el('select', { class: 'input' });
      postSel.appendChild(U.el('option', { value: '', text: '请选择岗位鉴定方向' }));
      POSTS.forEach(function (p) { postSel.appendChild(U.el('option', { value: p, text: p })); });

      var advancedSel = U.el('select', { class: 'input' });
      advancedSel.appendChild(U.el('option', { value: '', text: '暂不申请进阶鉴定' }));
      ADVANCED.forEach(function (p) { advancedSel.appendChild(U.el('option', { value: p, text: p })); });

      var noteInput = U.el('textarea', {
        class: 'input', rows: '3', maxlength: '500',
        placeholder: '可补充当前岗位、掌握技能或希望申请的理由（选填）',
        style: { resize: 'vertical', minHeight: '72px' }
      });

      /* 证书图片上传：统一存入 uploads/certificate，提交后同步到个人证书库 */
      var certState = { post: '', advanced: '' };
      function uploadField(labelText, stateKey) {
        var tip = U.el('span', { class: 'small muted', text: '未上传（必传）' });
        var input = U.el('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
        var pick = U.el('label', { class: 'btn btn-ghost btn-sm', style: { cursor: 'pointer', margin: 0 } }, [
          U.el('span', { text: '上传图片' }), input
        ]);
        input.addEventListener('change', function () {
          var f = input.files && input.files[0];
          input.value = '';
          if (!f) return;
          tip.textContent = '上传中…';
          api.uploadFile(f, 'certificate', 'certificate').then(function (res) {
            certState[stateKey] = res.key;
            tip.textContent = '已上传，可重新选择';
          }).catch(function (e) {
            tip.textContent = '上传失败，请重试';
            UI.toast(e.message, 'error');
          });
        });
        return U.el('div', { class: 'field' }, [
          U.el('span', { class: 'field-label' }, [U.el('span', { text: labelText }), U.el('em', { class: 'req', text: '*' })]),
          U.el('div', { class: 'flex gap-8', style: { alignItems: 'center' } }, [pick, tip])
        ]);
      }
      var postCertField = uploadField('岗位证书', 'post');
      var advancedCertField = uploadField('进阶证书', 'advanced');
      advancedCertField.style.display = 'none';
      advancedSel.addEventListener('change', function () {
        var need = !!advancedSel.value;
        advancedCertField.style.display = need ? '' : 'none';
        if (!need) certState.advanced = '';
      });

      var body = U.el('div', { class: 'form-stack' }, [
        U.el('label', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: '岗位鉴定' }),
          postSel
        ]),
        postCertField,
        U.el('label', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: '进阶鉴定' }),
          advancedSel
        ]),
        advancedCertField,
        U.el('label', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: '补充说明' }),
          noteInput
        ])
      ]);

      UI.openModal({
        title: '涨薪申请',
        body: body,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '提交申请', class: 'btn-primary',
            onClick: function (btn, close) {
              if (!postSel.value) { UI.toast('请选择岗位鉴定方向', 'error'); return false; }
              if (!certState.post) { UI.toast('请上传岗位证书图片', 'error'); return false; }
              if (advancedSel.value && !certState.advanced) { UI.toast('请上传进阶证书图片', 'error'); return false; }
              UI.btnLoading(btn, true, '提交中…');
              api.raiseSubmit({
                post: postSel.value,
                advanced: advancedSel.value,
                postCert: certState.post,
                advancedCert: certState.advanced,
                note: String(noteInput.value || '').trim()
              }).then(function () {
                UI.btnLoading(btn, false);
                close();
                UI.toast('申请已提交，等待店长审批', 'success');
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
      setTimeout(function () { postSel.focus(); }, 220);
    }

    /* ---------- 列表与审批 ---------- */
    function load() {
      listStatus.textContent = '加载中…';
      listWrap.innerHTML = '';
      api.raiseList({}).then(function (res) {
        if (res && typeof res.isSuper === 'boolean' && res.isSuper !== canReview) {
          canReview = res.isSuper;
          syncRoleUI();
        }
        renderList((res && res.list) || []);
      }).catch(function (e) {
        listStatus.textContent = '读取失败';
        listWrap.innerHTML = '';
        listWrap.appendChild(U.el('div', { class: 'fs-empty', text: (e && e.message) || '申请记录加载失败，请稍后刷新重试' }));
      });
    }

    function renderList(list) {
      listWrap.innerHTML = '';
      listStatus.textContent = '共 ' + list.length + ' 条';

      minePending = list.filter(function (r) {
        return r.status === 'pending' && String(r.staffId) === String(myStaffId);
      }).length > 0;
      if (applyBtn) applyBtn.disabled = minePending;

      if (!list.length) {
        listWrap.appendChild(U.el('div', { class: 'card' }, [
          U.el('div', { class: 'fs-empty', text: canReview ? '暂无涨薪申请' : '还没有提交过涨薪申请' })
        ]));
        return;
      }

      /* 每条申请独立一张卡片，不再嵌套在「全部申请」大卡里 */
      list.forEach(function (r) {
        var st = STATUS[r.status] || STATUS.pending;
        var title = (canReview ? (r.staffName || '未署名') + ' · ' : '') + (r.post || '未选择岗位');

        var card = U.el('div', { class: 'card' });
        card.appendChild(U.el('div', { class: 'card-head' }, [
          U.el('div', { style: { flex: '1 1 auto', minWidth: '0' } }, [
            U.el('div', { class: 'card-title' }, [
              U.el('span', { text: title }),
              UI.badge(st.label, st.type)
            ]),
            U.el('div', { class: 'card-sub', text: '提交 ' + fmtTime(r.createdAt) })
          ])
        ]));

        var body = U.el('div', { class: 'card-body tight' });
        if (r.advanced) {
          body.appendChild(U.el('div', { class: 'data-row-meta', text: '进阶鉴定：' + r.advanced }));
        }
        if (r.postCertKey) body.appendChild(certLink('岗位证书', r.postCertKey));
        if (r.advancedCertKey) body.appendChild(certLink('进阶证书', r.advancedCertKey));
        if (r.note) {
          body.appendChild(U.el('div', { class: 'data-row-note', text: r.note }));
        }
        if (r.status !== 'pending' && (r.reviewer || r.reviewNote || r.reviewedAt)) {
          body.appendChild(U.el('div', {
            class: 'data-row-meta',
            text: '审批 ' + (r.reviewer || '店长') + ' · ' + fmtTime(r.reviewedAt) + (r.reviewNote ? ' · ' + r.reviewNote : '')
          }));
        }
        if (canReview && r.status === 'pending') {
          body.appendChild(U.el('div', {
            class: 'data-row-actions',
            style: { justifyContent: 'flex-end', marginTop: '10px' }
          }, [
            U.el('button', {
              class: 'btn btn-ghost btn-sm', type: 'button', text: '驳回',
              onclick: function () { review(r, 'rejected'); }
            }),
            U.el('button', {
              class: 'btn btn-primary btn-sm', type: 'button', text: '通过',
              onclick: function () { review(r, 'approved'); }
            })
          ]));
        }
        if (body.children.length) card.appendChild(body);
        listWrap.appendChild(card);
      });
    }

    function review(r, status) {
      var doReview = function () {
        api.raiseReview({ id: r.id, status: status }).then(function () {
          UI.toast(status === 'approved' ? '已通过' : '已驳回', 'success');
          load();
        }).catch(function (e) { UI.toast(e.message, 'error'); });
      };
      if (status === 'approved') { doReview(); return; }
      UI.confirm({
        title: '驳回申请',
        message: '确认驳回「' + (r.staffName || '') + ' · ' + (r.post || '') + '」的涨薪申请？',
        confirmText: '驳回'
      }).then(function (ok) { if (ok) doReview(); });
    }

    function certLink(label, key) {
      var a = U.el('a', { class: 'link small', href: 'javascript:void(0)', text: '查看' + label });
      a.addEventListener('click', function () {
        api.getFileUrl(key).then(function (url) {
          if (!url) { UI.toast('证书图片已失效', 'error'); return; }
          UI.imageViewer({ url: url, title: label });
        });
      });
      return U.el('div', { class: 'data-row-meta' }, [U.el('span', { text: label + '：' }), a]);
    }

    function fmtTime(v) {
      var s = String(v || '');
      return /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s) ? s.slice(0, 16).replace('T', ' ') : s;
    }
  };
})();
