/* 超管后台 — 飞鹅配置（沿用原系统设置中的飞鹅云打印机字段与保存逻辑） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['admin-feie'] = function () {
    var content = U.el('div');
    var body = U.el('div');
    content.appendChild(U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '飞鹅云打印机配置（仅超级管理员）。字段与保存结构沿用原系统设置，未改配置结构；员工端「效期打印」使用同一条配置。' })
    ]));
    content.appendChild(body);
    Layout.adminShell({ title: '飞鹅配置', active: 'admin-feie' }, content);

    load();

    function load() {
      body.innerHTML = '';
      body.appendChild(U.el('div', { class: 'card-body' }, [UI.skeleton(3)]));
      api.getSettings().then(function (s) {
        body.innerHTML = '';
        render(s || {});
      }).catch(function (e) {
        body.innerHTML = '';
        body.appendChild(UI.errorState({ message: e.message, onRetry: load }));
      });
    }

    function render(settings) {
      var cfg = Object.assign({
        enabled: false, user: '', ukey: '', sn: '', paper: 'label50x30', copies: 1
      }, settings.feiePrinter || {});
      var card = U.el('section', { class: 'card' });
      var box = U.el('div', { class: 'card-body' });
      card.appendChild(box);
      body.appendChild(card);

      box.appendChild(U.el('h4', { class: 'form-section-title', text: '飞鹅云打印机' }));
      box.appendChild(U.el('p', {
        class: 'small muted',
        text: '在 open.feieyun.cn 注册开发者账号并把打印机 SN 添加到账号下，然后填写下方信息。员工可在「效期打印」页面选择物料并打印效期标签。'
      }));

      var grid = U.el('div', { class: 'form-grid two', style: { marginTop: '10px' } });

      var enabledSel = U.el('select', { class: 'select' });
      enabledSel.appendChild(U.el('option', { value: '1', text: '开启', selected: !!cfg.enabled }));
      enabledSel.appendChild(U.el('option', { value: '0', text: '关闭', selected: !cfg.enabled }));
      enabledSel.addEventListener('change', function () { cfg.enabled = this.value === '1'; });
      grid.appendChild(U.el('div', { class: 'field' }, [
        U.el('span', { class: 'field-label', text: '打印开关' }), enabledSel,
        U.el('div', { class: 'hint', text: '关闭后员工端不显示打印入口。' })
      ]));

      function textField(label, key, placeholder, hint, type) {
        var input = U.el('input', { class: 'input', type: type || 'text', value: cfg[key] || '', placeholder: placeholder });
        input.addEventListener('input', function () { cfg[key] = this.value; });
        grid.appendChild(U.el('div', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: label }), input,
          U.el('div', { class: 'hint', text: hint })
        ]));
      }
      textField('飞鹅用户名', 'user', '登录飞鹅后台的用户名', '开发者账号（注册使用的账号）');
      textField('UKEY', 'ukey', '开发者 UKEY', '飞鹅开发者后台获取，仅超管可见', 'password');
      textField('打印机 SN', 'sn', '打印机机身 SN', '需先在飞鹅后台把该 SN 添加到账号下');

      var paperSel = U.el('select', { class: 'select' });
      [
        ['label40x30', '标签纸 40×30mm'],
        ['label50x30', '标签纸 50×30mm'],
        ['label60x40', '标签纸 60×40mm'],
        ['ticket58', '小票机 58mm'],
        ['ticket80', '小票机 80mm']
      ].forEach(function (o) {
        paperSel.appendChild(U.el('option', { value: o[0], text: o[1], selected: cfg.paper === o[0] }));
      });
      paperSel.addEventListener('change', function () { cfg.paper = this.value; });
      grid.appendChild(U.el('div', { class: 'field' }, [
        U.el('span', { class: 'field-label', text: '纸张规格' }), paperSel,
        U.el('div', { class: 'hint', text: '标签机走标签接口，小票机走小票接口。' })
      ]));

      var copiesIn = U.el('input', { class: 'input', type: 'number', min: '1', max: '10', value: cfg.copies || 1 });
      copiesIn.addEventListener('input', function () { cfg.copies = Number(this.value) || 1; });
      grid.appendChild(U.el('div', { class: 'field' }, [
        U.el('span', { class: 'field-label', text: '打印份数' }), copiesIn,
        U.el('div', { class: 'hint', text: '每次打印的张数，1–10 份。' })
      ]));
      box.appendChild(grid);

      var saveBtn = U.el('button', { class: 'btn btn-primary', type: 'button', text: '保存设置' });
      var testBtn = U.el('button', { class: 'btn btn-ghost', type: 'button', text: '测试打印' });
      saveBtn.addEventListener('click', function (e) {
        var btn = e.currentTarget;
        cfg.copies = Math.max(1, Math.min(10, Number(cfg.copies) || 1));
        UI.btnLoading(btn, true, '保存中…');
        api.saveSettings({ feiePrinter: cfg }).then(function () {
          UI.btnLoading(btn, false);
          UI.toast('打印设置已保存', 'success');
          return api.getSettings();
        }).then(function (s2) {
          settings = s2;
        }).catch(function (err) {
          UI.btnLoading(btn, false);
          UI.toast(err.message, 'error');
        });
      });
      testBtn.addEventListener('click', function (e) {
        var btn = e.currentTarget;
        if (!cfg.enabled) { UI.toast('请先开启打印并保存设置', 'error'); return; }
        var d = new Date(Date.now() + 86400000);
        var pad = function (n) { return ('0' + n).slice(-2); };
        var due = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' 23:00';
        UI.btnLoading(btn, true, '发送中…');
        api.expiryPrintLabel({ name: '效期打印测试', dueAt: due, categoryName: '测试' }).then(function (r) {
          UI.btnLoading(btn, false);
          UI.toast('测试标签已发送（' + (r.paperLabel || '') + ' · ' + (r.copies || 1) + ' 份）', 'success', 4000);
        }).catch(function (err) {
          UI.btnLoading(btn, false);
          UI.toast(err.message, 'error', 6000);
        });
      });
      box.appendChild(U.el('div', { class: 'inline-form mt-8' }, [saveBtn, testBtn]));
      box.appendChild(U.el('p', {
        class: 'small muted', style: { marginTop: '10px' },
        text: '说明：纸张规格与打印份数为通用配置；若后续飞鹅开放平台新增字段（如打印机型号、切刀/蜂鸣设置），在本页继续补充即可，不影响现有打印链路。'
      }));
    }
  };
})();
