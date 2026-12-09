/* P18b 员工端 — 已完成任务（按日期查看已通过 / 待审核） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['completed-tasks'] = function () {
    var state = { date: '', today: '', rows: [], counts: {} };
    var main = Layout.staffShell({ title: '已完成任务', active: 'tasks' }, UI.skeleton(3));
    load('');

    function load(date) {
      main.innerHTML = '';
      main.appendChild(UI.skeleton(3));
      api.taskCompleted({ date: date || '' }).then(function (res) {
        state.date = res.date;
        state.today = res.today;
        state.rows = res.list || [];
        state.counts = res.counts || {};
        main.innerHTML = '';
        main.appendChild(render(res));
      }).catch(function (e) {
        main.innerHTML = '';
        main.appendChild(UI.errorState({ message: e.message, onRetry: function () { load(state.date); } }));
      });
    }

    function render(res) {
      var wrap = U.el('div');
      var head = U.el('div', { class: 'page-head' }, [
        U.el('p', { text: '按任务期次日期查看已审核通过与待审核的任务；默认显示今天。' }),
        U.el('div', { class: 'page-actions' }, [
          U.el('a', { class: 'btn btn-ghost btn-sm', href: 'tasks.html', text: '返回任务' })
        ])
      ]);
      wrap.appendChild(head);

      var bar = U.el('div', { class: 'card filter-bar', style: { marginBottom: '12px' } });
      bar.appendChild(U.el('span', { class: 'small muted', text: '日期' }));
      var dateInput = U.el('input', { class: 'input', type: 'date', value: state.date, style: { maxWidth: '170px' } });
      dateInput.addEventListener('change', function () { load(this.value); });
      bar.appendChild(dateInput);
      bar.appendChild(U.el('button', {
        class: 'btn-text', type: 'button', text: '今天',
        onclick: function () { load(state.today); }
      }));
      bar.appendChild(U.el('span', { class: 'spacer' }));
      bar.appendChild(U.el('span', {
        class: 'small muted',
        text: '已通过 ' + (state.counts.approved || 0) + ' · 待审核 ' + (state.counts.submitted || 0)
      }));
      wrap.appendChild(bar);

      var submitted = state.rows.filter(function (t) { return t.status === 'submitted'; });
      var approved = state.rows.filter(function (t) { return t.status === 'approved'; });

      if (!state.rows.length) {
        wrap.appendChild(UI.emptyState({
          icon: 'clipboard', title: '该日期没有已完成任务',
          desc: '换一个日期看看，或返回任务页处理今天与逾期的任务。'
        }));
        return wrap;
      }

      if (submitted.length) wrap.appendChild(section('待审核', submitted, 'info', '已提交，等待管理组审核（不计入已完成）'));
      if (approved.length) wrap.appendChild(section('已通过', approved, 'success', '审核通过的任务'));
      return wrap;
    }

    function section(title, list, tone, hint) {
      var card = U.el('div', { class: 'card', style: { marginBottom: '12px' } });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title' }, [
          U.el('span', { text: title }),
          UI.badge(String(list.length), tone)
        ]),
        U.el('span', { class: 'small muted', text: hint })
      ]));
      UI.renderChunked(card, list, function (t) { return item(t); }, { chunk: 20 });
      return card;
    }

    function item(t) {
      var left = U.el('div', { class: 'data-row-main' });
      left.appendChild(U.el('div', { class: 'data-row-title', text: t.title }));
      var statusLine = U.el('div', { class: 'chip-line', style: { marginTop: '4px' } }, [
        UI.badge(t.statusLabel, t.status === 'approved' ? 'success' : 'info')
      ]);
      var meta = ['期间 ' + U.fmtDate(t.periodDate)];
      if (t.groupTitle) meta.push('分组：' + t.groupTitle);
      if (t.completionMode === 'confirm') meta.push('点击完成');
      if (t.deadlineText) meta.push('截止 ' + String(t.deadlineText).slice(5));
      if (t.submitterName) meta.push('提交：' + t.submitterName);
      statusLine.appendChild(U.el('span', { class: 'small muted', text: meta.join(' · ') }));
      left.appendChild(statusLine);
      if (t.status === 'approved' && t.reviewedAt) {
        left.appendChild(U.el('div', { class: 'data-row-meta', text: '审核：' + (t.reviewedBy || '管理组') + ' · ' + U.fmtTime(t.reviewedAt) }));
      }
      if (t.sampleImages && t.sampleImages.length) left.appendChild(sampleThumbs(t.sampleImages, t.title));
      if (t.images && t.images.length) left.appendChild(thumbs(t.images, t.title));

      var right = U.el('div', { class: 'data-row-actions' });
      if (t.submittedAt) right.appendChild(U.el('span', { class: 'small muted nowrap', text: U.fmtTime(t.submittedAt) }));

      return U.el('div', { class: 'data-row' }, [left, right]);
    }

    /* 拍摄示例图：横向排列，点击放大（已完成期次同样可查看） */
    function sampleThumbs(images, title) {
      var box = U.el('div', {
        class: 'chip-line',
        style: { marginTop: '6px', flexWrap: 'nowrap', overflowX: 'auto', paddingBottom: '2px' }
      });
      box.appendChild(U.el('span', { class: 'small muted nowrap', text: '拍摄示例' }));
      images.forEach(function (key, i) {
        var img = U.el('img', { alt: '拍摄示例', class: 'thumb-52', style: { width: '46px', height: '46px', flex: '0 0 auto' } });
        api.getFileUrl(key).then(function (url) { if (url) img.src = url; });
        img.addEventListener('click', function () {
          api.getFileUrl(key).then(function (url) {
            if (url) UI.imageViewer({ url: url, title: title + ' · 拍摄示例 ' + (i + 1) });
          });
        });
        box.appendChild(img);
      });
      return box;
    }

    function thumbs(images, title) {
      var box = U.el('div', { class: 'chip-line', style: { marginTop: '6px' } });
      images.forEach(function (key, i) {
        var img = U.el('img', { alt: '返图', class: 'thumb-52', style: { width: '46px', height: '46px' } });
        api.getFileUrl(key).then(function (url) { if (url) img.src = url; });
        img.addEventListener('click', function () {
          api.getFileUrl(key).then(function (url) {
            if (url) UI.imageViewer({ url: url, title: title + ' · 返图 ' + (i + 1) });
          });
        });
        box.appendChild(img);
      });
      return box;
    }
  };
})();
