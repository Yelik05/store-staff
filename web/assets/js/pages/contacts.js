/* P19 员工端 — 门店人员 */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['contacts'] = function () {
    var state = { list: [], keyword: '', store: null };
    var main = Layout.staffShell({ title: '门店人员', active: 'profile', back: 'profile.html' }, UI.skeleton(2));

    var ses = Auth.current() || {};
    api.cached('staff.contacts:' + String(ses.accountId || ses.staffId || ''), 60000, api.staffContacts).then(function (res) {
      /* 飞书工号为「测试账号」的内部测试账号不在通讯录展示 */
      state.list = (res.list || []).filter(function (s) {
        return String(s.feishuEmpNo || '').trim() !== '测试账号';
      });
      state.store = res.store || null;
      render();
    }).catch(function (e) {
      main.innerHTML = '';
      main.appendChild(UI.errorState({ message: e.message, onRetry: function () { location.reload(); } }));
    });

    function render() {
      main.innerHTML = '';
      var head = U.el('div', { class: 'page-head' }, [
        U.el('p', { text: (state.store && state.store.name ? state.store.name : '本门店') + ' · 共 ' + state.list.length + ' 位在职同事' })
      ]);
      var search = U.el('div', { class: 'search-box', style: { marginBottom: '12px' } }, [
        U.el('span', { html: UI.icon('search', 17) }),
        U.el('input', { class: 'input', type: 'search', placeholder: '搜索姓名 / 岗位 / 手机号 / 飞书工号' })
      ]);
      head.appendChild(search);
      main.appendChild(head);

      var listBox = U.el('div');
      main.appendChild(listBox);

      search.querySelector('input').addEventListener('input', U.debounce(function () {
        state.keyword = this.value.trim();
        paint();
      }, 200));

      function paint() {
        listBox.innerHTML = '';
        var kw = state.keyword;
        var list = state.list.filter(function (s) {
          if (!kw) return true;
          return (s.displayName || s.name).indexOf(kw) >= 0 || (s.position || '').indexOf(kw) >= 0 || (s.phone || '').indexOf(kw) >= 0 || U.empNoOf(s).indexOf(kw) >= 0;
        });
        if (!list.length) {
          listBox.appendChild(UI.emptyState({ icon: 'users', title: '没有匹配的同事', desc: '换个姓名、岗位或手机号试试。' }));
          return;
        }
        var card = U.el('div', { class: 'card' });
        UI.renderChunked(card, list, function (s) {
          var profileHref = 'user-profile.html?id=' + encodeURIComponent(s.id);
          var main = U.el('div', { class: 'data-row-main data-row-link', role: 'button', tabindex: '0' }, [
            U.el('div', { class: 'data-row-title' }, [
              U.el('span', { text: s.displayName || s.name }),
              s.position ? UI.badge(s.position, s.position === '店长' ? 'brand' : (s.position === '店助' ? 'info' : 'muted')) : null
            ]),
            U.el('div', { class: 'data-row-meta', text: (U.empNoOf(s) ? U.empNoOf(s) + ' · ' : '') + (s.employmentType || '') }),
            U.el('div', {
              class: 'data-row-meta',
              text: '入职 ' + (s.hireDate || '未登记') + ' · 健康证 ' + (s.healthCertExpiry || '未登记') + ' · 萌新站 ' + (s.rookieDone ? '已完成' : '未完成')
            })
          ]);
          main.addEventListener('click', function () { location.href = profileHref; });
          main.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); location.href = profileHref; }
          });
          return U.el('div', { class: 'data-row' }, [
            U.el('a', { href: profileHref, 'aria-label': '查看' + (s.displayName || s.name) + '的主页' }, [
              UI.userAvatar(s.name, s.avatar, 'avatar-sm')
            ]),
            main
          ]);
        }, { chunk: 20 });
        listBox.appendChild(card);
        listBox.appendChild(U.el('p', { class: 'small muted', style: { marginTop: '10px', textAlign: 'center' }, text: '人员信息仅限门店内部使用，请勿外传。' }));
      }
      paint();
    }
  };
})();
