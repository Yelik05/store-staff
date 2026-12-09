/* P18 员工端 — 我的证书（独立详情页） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['certificates'] = function () {
    var main = Layout.staffShell({ title: '我的证书', active: 'account', back: 'account.html' }, UI.skeleton(2));

    load();

    function load() {
      var ses = Auth.current() || {};
      var scope = String(ses.accountId || ses.staffId || '');
      var staffId = String(ses.staffId || '');
      Promise.all([
        api.cached('staff.me:' + scope, 60000, api.getMe),
        staffId
          ? api.cached('cert.list:' + scope + ':' + staffId, 60000, function () { return api.certList(staffId); })
            .catch(function () { return { list: [] }; })
          : Promise.resolve({ list: [] })
      ]).then(function (r) {
        main.innerHTML = '';
        main.appendChild(render((r[1] && r[1].list) || []));
      }).catch(function (e) {
        main.innerHTML = '';
        main.appendChild(UI.errorState({ message: e.message, onRetry: function () { location.reload(); } }));
      });
    }

    function render(list) {
      var wrap = U.el('div');
      wrap.appendChild(U.el('div', { class: 'page-head' }, [
        U.el('p', { text: '证书由店长审核后展示，所有员工均可查看。' })
      ]));

      var card = U.el('div', { class: 'card' });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '证书总览' }),
        U.el('span', { class: 'small muted', text: '共 ' + list.length + ' 本' })
      ]));
      if (!list.length) {
        card.appendChild(U.el('div', { class: 'card-body' }, [
          UI.emptyState({ icon: 'star', title: '暂未获得证书', desc: '完成岗位或进阶鉴定并通过审核后，证书会展示在这里。' })
        ]));
        wrap.appendChild(card);
        return wrap;
      }

      var body = U.el('div', { class: 'card-body' });
      var categories = [
        { key: 'post', label: '岗位证书' },
        { key: 'advanced', label: '进阶证书' },
        { key: 'other', label: '其他' }
      ];
      var active = 'post';
      var tabs = U.el('div', { class: 'tabs', style: { marginBottom: '12px' } });
      var gridBox = U.el('div');

      categories.forEach(function (t) {
        var count = list.filter(function (x) { return x.category === t.key; }).length;
        tabs.appendChild(U.el('button', {
          class: 'tab' + (active === t.key ? ' active' : ''), type: 'button',
          text: t.label + (count ? ' ' + count : ''),
          dataset: { tab: t.key },
          onclick: function () {
            active = t.key;
            U.$$('.tab', tabs).forEach(function (x) { x.classList.toggle('active', x.dataset.tab === active); });
            paint();
          }
        }));
      });
      body.appendChild(tabs);
      body.appendChild(gridBox);

      function paint() {
        gridBox.innerHTML = '';
        var items = list.filter(function (x) { return x.category === active; });
        if (!items.length) {
          gridBox.appendChild(U.el('p', { class: 'small muted', style: { margin: 0 }, text: '该分类暂无证书' }));
          return;
        }
        var grid = U.el('div', { class: 'cert-grid' });
        items.forEach(function (c) {
          var img = U.el('img', { alt: c.name, loading: 'lazy', decoding: 'async' });
          var item = U.el('button', { class: 'cert-item', type: 'button' }, [img, U.el('span', { text: c.name })]);
          api.getFileUrl(c.certKey).then(function (url) { if (url) img.src = url; });
          item.addEventListener('click', function () {
            api.getFileUrl(c.certKey).then(function (url) {
              if (!url) { UI.toast('证书图片已失效', 'error'); return; }
              UI.imageViewer({ url: url, title: c.name });
            });
          });
          grid.appendChild(item);
        });
        gridBox.appendChild(grid);
      }
      paint();
      card.appendChild(body);
      wrap.appendChild(card);
      return wrap;
    }
  };
})();
