/* P17 员工端 — 我的（个人信息一览：健康证、证书、实名资料） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['account'] = function () {
    var ses = Auth.current();
    var main = Layout.staffShell({ title: '我的', active: 'account' }, UI.skeleton(2));
    var scope = String(ses.accountId || ses.staffId || '');
    var staffId = String(ses.staffId || '');

    /* 个人信息与证书并行请求；两者都是只读数据，加 60 秒短缓存 */
    Promise.all([
      api.cached('staff.me:' + scope, 60000, api.getMe),
      staffId
        ? api.cached('cert.list:' + scope + ':' + staffId, 60000, function () { return api.certList(staffId); })
          .catch(function () { return { list: [] }; })
        : Promise.resolve({ list: [] })
    ]).then(function (r) {
      var staff = r[0];
      var certs = (r[1] && r[1].list) || [];
      var info = api.expiryInfo(staff);
      Layout.updateHero({
        subtitle: UI.displayName(staff.name, staff.nickname),
        stats: [
          { value: hireDays(staff.hireDate), label: '入职天数' },
          { value: certs.length, label: '证书' },
          { value: info.health.state === 'none' ? '—' : Math.max(0, info.health.days), label: '健康证剩余' }
        ]
      });
      main.innerHTML = '';
      main.appendChild(render(staff, certs, info));
    }).catch(function (e) {
      main.innerHTML = '';
      main.appendChild(UI.errorState({ message: e.message, onRetry: function () { location.reload(); } }));
    });

    function hireDays(v) {
      if (!v) return '—';
      var d = new Date(v + 'T00:00:00');
      if (isNaN(d.getTime())) return '—';
      return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
    }

    function render(staff, certs, info) {
      var wrap = U.el('div');
      var isSuper = !!(Auth.isSuper && Auth.isSuper());

      /* 个人名片 */
      var card = U.el('div', { class: 'card' });
      var body = U.el('div', { class: 'card-body' });
      var avatar = UI.userAvatar(staff.name, staff.avatar || '', '');
      avatar.style.width = '64px';
      avatar.style.height = '64px';
      avatar.style.fontSize = '20px';

      var nameBox = U.el('div', { style: { minWidth: 0 } }, [
        U.el('div', { class: 'flex gap-8', style: { alignItems: 'center', flexWrap: 'wrap' } }, [
          U.el('strong', { style: { fontSize: '18px' }, text: UI.displayName(staff.name, staff.nickname) }),
          UI.statusBadge(staff.status)
        ]),
        U.el('div', {
          class: 'small muted', style: { marginTop: '4px' },
          text: [staff.position, staff.employmentType, U.empNoOf(staff) ? '飞书工号 ' + U.empNoOf(staff) : ''].filter(Boolean).join(' · ')
        }),
        U.el('div', { class: 'small muted', text: '入职时间 ' + (staff.hireDate || '—') })
      ]);
      body.appendChild(U.el('div', { class: 'flex gap-12', style: { alignItems: 'center' } }, [avatar, nameBox]));

      var acts = U.el('div', { class: 'flex gap-8', style: { marginTop: '14px', flexWrap: 'wrap' } });
      acts.appendChild(U.el('a', { class: 'btn btn-primary btn-sm', href: 'profile-edit.html', text: '编辑资料' }));
      acts.appendChild(U.el('a', { class: 'btn btn-ghost btn-sm', href: 'certificates.html', text: '我的证书' }));
      acts.appendChild(U.el('a', { class: 'btn btn-ghost btn-sm', href: 'features.html', text: '全部功能' }));
      body.appendChild(acts);
      card.appendChild(body);
      wrap.appendChild(card);

      /* 健康证信息 */
      var healthCard = U.el('div', { class: 'card' });
      healthCard.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '健康证信息' }),
        U.el('a', { class: 'link small', href: 'fs-health.html', text: '员工健康证公示' })
      ]));
      var hb = U.el('div', { class: 'card-body tight' });
      hb.appendChild(row('健康证有效期', staff.healthCertExpiry || '未登记'));
      hb.appendChild(row('健康证状态', UI.healthBadge(info.health)));
      if (info.health.state === 'soon' || info.health.state === 'expired') {
        hb.appendChild(U.el('p', { class: 'small', style: { margin: '4px 0 0', color: 'var(--danger)' }, text: '健康证需要尽快更新，请到「编辑资料」重新提交。' }));
      }

      var rookieKey = (staff.files && staff.files.rookieCert) || '';
      var rookieValue = U.el('span', { class: 'flex gap-8', style: { alignItems: 'center' } });
      rookieValue.appendChild(rookieKey ? UI.badge('已完成', 'success') : UI.badge('未完成', 'warn'));
      if (rookieKey) {
        var viewRookie = U.el('button', { class: 'btn-text', type: 'button', text: '查看截图' });
        viewRookie.addEventListener('click', function () {
          api.getFileUrl(rookieKey).then(function (url) {
            if (!url) { UI.toast('截图已失效，请重新上传', 'error'); return; }
            UI.imageViewer({ url: url, title: '萌新站截图' });
          });
        });
        rookieValue.appendChild(viewRookie);
      } else {
        rookieValue.appendChild(U.el('a', { class: 'link small', href: 'profile-edit.html', text: '去上传' }));
      }
      hb.appendChild(row('萌新站', rookieValue));
      healthCard.appendChild(hb);
      wrap.appendChild(healthCard);

      /* 证书信息 */
      var certCard = U.el('div', { class: 'card' });
      certCard.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '证书信息' }),
        U.el('a', { class: 'link small', href: 'certificates.html', text: '查看全部' })
      ]));
      var cb = U.el('div', { class: 'card-body tight' });
      [['岗位证书', 'post'], ['进阶证书', 'advanced'], ['其他证书', 'other']].forEach(function (x) {
        var names = certs.filter(function (c) { return c.category === x[1]; }).map(function (c) { return c.name; });
        cb.appendChild(row(x[0], names.length ? names.join('、') : '—'));
      });
      if (!certs.length) {
        cb.appendChild(U.el('p', { class: 'small muted', style: { margin: '4px 0 0' }, text: '暂未获得证书，可完成岗位/进阶鉴定后在涨薪申请中上传。' }));
      }
      certCard.appendChild(cb);
      wrap.appendChild(certCard);

      /* 实名资料 */
      var realCard = U.el('div', { class: 'card' });
      realCard.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '实名资料' })
      ]));
      var rb = U.el('div', { class: 'card-body tight' });
      rb.appendChild(row('姓名', staff.name));
      rb.appendChild(row('昵称', staff.nickname || '未设置'));
      rb.appendChild(row('身份证号', maskId(staff.idCard)));
      rb.appendChild(row('身份证有效期', staff.idCardExpiry || '—'));
      rb.appendChild(row('出生日期', staff.birth || '—'));
      rb.appendChild(row('手机号', maskPhone(staff.phone)));
      rb.appendChild(row('入职时间', staff.hireDate || '—'));
      var addr = U.el('div', { class: 'info-value', text: staff.address || '—' });
      rb.appendChild(U.el('div', { class: 'info-row block' }, [
        U.el('span', { class: 'info-label', text: '现居住地址' }),
        addr
      ]));
      rb.appendChild(row('住宿', staff.dorm ? '住宿舍' : '不住宿舍'));
      rb.appendChild(row('紧急联系人', staff.emergency || '—'));
      realCard.appendChild(rb);
      wrap.appendChild(realCard);

      wrap.appendChild(U.el('p', {
        class: 'text-center small muted',
        text: isSuper ? '如需修改资料，请点击「编辑资料」。' : '资料修改需提交店长审核，审核通过后生效。'
      }));
      return wrap;
    }

    function row(label, value) {
      var v = U.el('span', { class: 'info-value' });
      if (value instanceof Node) v.appendChild(value);
      else v.textContent = value === '' || value === null || value === undefined ? '—' : String(value);
      return U.el('div', { class: 'info-row' }, [U.el('span', { class: 'info-label', text: label }), v]);
    }

    function maskId(v) {
      v = String(v || '');
      if (!v) return '—';
      return v.length > 8 ? v.slice(0, 4) + '**********' + v.slice(-4) : v;
    }

    function maskPhone(v) {
      v = String(v || '');
      return v.length === 11 ? v.slice(0, 3) + '****' + v.slice(-4) : (v || '—');
    }
  };
})();
