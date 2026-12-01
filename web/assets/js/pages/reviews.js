/* 员工端 — 综合星级：平台中差评汇总、星级设置与复盘回复 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  var PLATFORMS = ['美团外卖', '淘宝闪购', '大众点评', '美团团购'];

  function shortDate(v) {
    var s = String(v || '');
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(5, 10).replace('-', '/');
    return s;
  }
  function shortTime(v) {
    var s = String(v || '');
    return /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s) ? s.slice(5, 16).replace('-', '/').replace('T', ' ') : shortDate(s);
  }
  function starText(n) {
    var v = Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
    var out = '';
    for (var i = 0; i < 5; i++) out += i < v ? '★' : '☆';
    return out;
  }

  window.Pages['reviews'] = function () {
    var content = U.el('div');
    Layout.staffShell({ title: '综合星级', back: 'profile.html', active: 'profile' }, content);

    var state = { rating: 0, list: [] };

    /* 分值设置与中差评录入仅超级管理员可操作；后端接口同样校验角色 */
    function canManage() {
      return !!(typeof Auth !== 'undefined' && Auth.isSuper && Auth.isSuper());
    }
    var isSuper = canManage();

    /* ---------- 星级卡片 ---------- */
    var ratingNum = U.el('div', { class: 'rating-num', text: '—' });
    var ratingStars = U.el('div', { class: 'rating-stars', text: '☆☆☆☆☆' });
    var ratingSub = U.el('div', { class: 'rating-sub', text: '平台综合星级' });
    var countsText = U.el('div', { class: 'rating-counts', text: '' });
    var setBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '设置' });
    setBtn.addEventListener('click', openRating);

    var ratingCard = U.el('div', { class: 'card' }, [
      U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '综合星级' }),
        isSuper ? setBtn : null
      ]),
      U.el('div', { class: 'rating-hero' }, [ratingNum, ratingStars, ratingSub, countsText])
    ]);
    content.appendChild(ratingCard);

    /* ---------- 中差评列表 ---------- */
    var listStatus = U.el('div', { class: 'card-sub', text: '加载中…' });
    var addBtn = U.el('button', { class: 'btn btn-soft btn-sm', type: 'button', text: '录入' });
    addBtn.addEventListener('click', openAdd);
    var listWrap = U.el('div', { class: 'review-list' });
    content.appendChild(U.el('div', { class: 'card' }, [
      U.el('div', { class: 'card-head' }, [
        U.el('div', {}, [
          U.el('div', { class: 'card-title', text: '中差评记录' }),
          listStatus
        ]),
        isSuper ? addBtn : null
      ]),
      listWrap
    ]));
    content.appendChild(U.el('p', { class: 'text-center small muted', text: '中差评用于复盘溯源，回复会保留记录。' }));

    load();

    function load() {
      listStatus.textContent = '加载中…';
      listWrap.innerHTML = '';
      api.reviewList().then(function (res) {
        state.rating = Number((res && res.rating) || 0);
        state.list = (res && res.list) || [];
        renderRating();
        renderList();
      }).catch(function (e) {
        listStatus.textContent = '读取失败';
        listWrap.innerHTML = '';
        listWrap.appendChild(U.el('div', { class: 'fs-empty', text: (e && e.message) || '中差评加载失败，请稍后刷新重试' }));
      });
    }

    function renderRating() {
      ratingNum.textContent = state.rating ? state.rating.toFixed(1) : '未设置';
      ratingStars.textContent = starText(state.rating);
      var mid = state.list.filter(function (x) { return Number(x.stars) === 3; }).length;
      var bad = state.list.filter(function (x) { return Number(x.stars) < 3; }).length;
      var pending = state.list.filter(function (x) { return !(x.replies || []).length; }).length;
      countsText.textContent = '共 ' + state.list.length + ' 条 · 中评 ' + mid + ' · 差评 ' + bad + ' · 待回复 ' + pending;
    }

    function renderList() {
      listWrap.innerHTML = '';
      if (!state.list.length) {
        listStatus.textContent = '暂无记录';
        listWrap.appendChild(U.el('div', { class: 'fs-empty', text: isSuper ? '暂无中差评记录，点击右上角「录入」添加' : '暂无中差评记录' }));
        return;
      }
      listStatus.textContent = '共 ' + state.list.length + ' 条';
      state.list.forEach(function (r) {
        var tags = U.el('div', { class: 'review-tags' }, [
          U.el('span', { class: 'review-stars', text: starText(r.stars) }),
          U.el('span', { class: 'review-platform', text: r.platform || '其他' }),
          U.el('span', { class: 'review-contact ' + (r.contacted ? 'is-ok' : 'is-warn'), text: r.contacted ? '已联系顾客' : '未联系顾客' }),
          U.el('span', { class: 'review-date', text: shortDate(r.createdAt) })
        ]);
        var replyBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '回复' });
        replyBtn.addEventListener('click', function () { openReply(r); });

        var box = U.el('div', { class: 'review-item' });
        var head = U.el('div', { class: 'review-head' }, [tags]);
        if (r.canDelete) {
          var del = U.el('button', { class: 'review-del', type: 'button', title: '删除', html: UI.icon('trash', 15) });
          del.addEventListener('click', function () { removeRecord(r, del); });
          head.appendChild(del);
        }
        head.appendChild(replyBtn);
        box.appendChild(head);
        box.appendChild(U.el('p', { class: 'review-text', text: r.content }));

        if ((r.replies || []).length) {
          var replies = U.el('div', { class: 'review-replies' });
          r.replies.forEach(function (rp) {
            replies.appendChild(U.el('div', { class: 'review-reply' }, [
              U.el('div', { class: 'review-reply-meta', text: (rp.by || '') + ' · ' + shortTime(rp.createdAt) }),
              U.el('p', { class: 'review-reply-text', text: rp.content })
            ]));
          });
          box.appendChild(replies);
        }
        listWrap.appendChild(box);
      });
    }

    /* ---------- 设置星级 ---------- */
    function openRating() {
      if (!canManage()) { UI.toast('仅店长（超级管理员）可设置综合星级', 'error'); return; }
      var input = U.el('input', {
        class: 'input', type: 'number', min: '0', max: '5', step: '0.1',
        value: state.rating ? String(state.rating) : '', placeholder: '0 ~ 5，如 4.6'
      });
      var body = U.el('div', { class: 'review-form' }, [
        U.el('label', { class: 'scrap-field' }, [
          U.el('span', { class: 'small muted', text: '平台综合星级（0 ~ 5，支持一位小数）' }),
          input
        ])
      ]);
      UI.openModal({
        title: '设置综合星级',
        size: 'sm',
        body: body,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '保存', class: 'btn-primary',
            onClick: function (btn, close) {
              var v = Number(input.value);
              if (input.value === '' || isNaN(v) || v < 0 || v > 5) { UI.toast('请输入 0 ~ 5 的星级', 'error'); return false; }
              UI.btnLoading(btn, true, '保存中…');
              api.reviewSetRating(v).then(function () {
                UI.toast('星级已更新', 'success');
                close();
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
      setTimeout(function () { input.focus(); }, 220);
    }

    /* ---------- 录入中差评 ---------- */
    function openAdd() {
      if (!canManage()) { UI.toast('仅店长（超级管理员）可录入中差评', 'error'); return; }
      var textarea = U.el('textarea', { class: 'input', rows: '4', maxlength: '1000', placeholder: '粘贴评价原文' });
      var starsSel = U.el('select', { class: 'input' });
      [3, 2, 1].forEach(function (n) {
        starsSel.appendChild(U.el('option', { value: String(n), text: n + ' 星 · ' + (n === 3 ? '中评' : '差评') }));
      });
      var platformSel = U.el('select', { class: 'input' });
      PLATFORMS.forEach(function (p) { platformSel.appendChild(U.el('option', { value: p, text: p })); });

      var contacted = false;
      var yesBtn = U.el('button', { class: 'fs-seg-btn', type: 'button', text: '已联系' });
      var noBtn = U.el('button', { class: 'fs-seg-btn active', type: 'button', text: '未联系' });
      function paint() {
        yesBtn.classList.toggle('active', contacted);
        noBtn.classList.toggle('active', !contacted);
        yesBtn.classList.toggle('is-ok', contacted);
        noBtn.classList.toggle('is-warn', !contacted);
      }
      yesBtn.addEventListener('click', function () { contacted = true; paint(); });
      noBtn.addEventListener('click', function () { contacted = false; paint(); });
      paint();

      var body = U.el('div', { class: 'review-form' }, [
        U.el('label', { class: 'scrap-field' }, [
          U.el('span', { class: 'small muted', text: '评价原文' }), textarea
        ]),
        U.el('div', { class: 'review-form-row' }, [
          U.el('label', { class: 'scrap-field' }, [
            U.el('span', { class: 'small muted', text: '评价星级' }), starsSel
          ]),
          U.el('label', { class: 'scrap-field' }, [
            U.el('span', { class: 'small muted', text: '评价平台' }), platformSel
          ])
        ]),
        U.el('label', { class: 'scrap-field' }, [
          U.el('span', { class: 'small muted', text: '是否联系顾客' }),
          U.el('div', { class: 'fs-seg' }, [yesBtn, noBtn])
        ])
      ]);

      UI.openModal({
        title: '录入 · 中差评',
        size: 'md',
        body: body,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '保存', class: 'btn-primary',
            onClick: function (btn, close) {
              var text = String(textarea.value || '').trim();
              if (!text) { UI.toast('请填写评价原文', 'error'); return false; }
              UI.btnLoading(btn, true, '保存中…');
              api.reviewAdd({
                content: text,
                stars: Number(starsSel.value),
                platform: platformSel.value,
                contacted: contacted
              }).then(function () {
                UI.toast('已保存', 'success');
                close();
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
      setTimeout(function () { textarea.focus(); }, 220);
    }

    /* ---------- 回复 ---------- */
    function openReply(r) {
      var prev = U.el('div', { class: 'review-reply-prev' });
      if ((r.replies || []).length) {
        (r.replies || []).slice(-2).forEach(function (rp) {
          prev.appendChild(U.el('div', { class: 'review-reply' }, [
            U.el('div', { class: 'review-reply-meta', text: (rp.by || '') + ' · ' + shortTime(rp.createdAt) }),
            U.el('p', { class: 'review-reply-text', text: rp.content })
          ]));
        });
      }
      var textarea = U.el('textarea', { class: 'input', rows: '3', maxlength: '500', placeholder: '填写回复内容（复盘溯源）' });
      var body = U.el('div', { class: 'review-form' }, [
        U.el('p', { class: 'review-origin', text: r.content }),
        (r.replies || []).length ? prev : null,
        U.el('label', { class: 'scrap-field' }, [
          U.el('span', { class: 'small muted', text: '新增回复' }), textarea
        ])
      ]);
      UI.openModal({
        title: '回复 · ' + (r.platform || '其他') + ' ' + r.stars + ' 星',
        size: 'md',
        body: body,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '提交回复', class: 'btn-primary',
            onClick: function (btn, close) {
              var text = String(textarea.value || '').trim();
              if (!text) { UI.toast('请填写回复内容', 'error'); return false; }
              UI.btnLoading(btn, true, '提交中…');
              api.reviewReply({ id: r.id, content: text }).then(function () {
                UI.toast('回复已提交', 'success');
                close();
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
      setTimeout(function () { textarea.focus(); }, 220);
    }

    function removeRecord(r, btn) {
      UI.confirm({
        title: '删除中差评',
        message: '确认删除这条 ' + (r.platform || '其他') + ' ' + r.stars + ' 星评价？',
        confirmText: '删除'
      }).then(function (ok) {
        if (!ok) return;
        btn.disabled = true;
        api.reviewRemove({ id: r.id }).then(function () {
          UI.toast('已删除', 'success');
          load();
        }).catch(function (e) {
          btn.disabled = false;
          UI.toast(e.message, 'error');
        });
      });
    }
  };
})();
