/* P12 管理端 — 系统设置（超级管理员） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['admin-settings'] = function (ctx) {
    var ALL_TABS = ['site', 'rules', 'reimburse', 'accounts', 'dimensions', 'logs', 'backup', 'printer'];
    var initialTab = 'site';
    try {
      var q = (ctx && ctx.params) || {};
      if (q.tab && ALL_TABS.indexOf(q.tab) >= 0) initialTab = q.tab;
    } catch (e) { /* 忽略 */ }
    var state = { tab: initialTab, settings: null, accounts: [], logs: [] };
    var content = U.el('div');
    var head = U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '仅店长（超级管理员）可访问：基础信息、权限管理、数据安全三块。飞书推送与飞鹅配置已独立为系统设置分组下的页面。' })
    ]);
    content.appendChild(head);

    var SETTING_GROUPS = [
      {
        label: '基础信息', icon: 'store',
        items: [
          { key: 'site', label: '站点信息', desc: '门店名称、地址与联系方式' },
          { key: 'rules', label: '门店与规则', desc: '营业时间、排班与提醒规则' },
          { key: 'reimburse', label: '报销分类', desc: '报销类型、限额与凭证要求' }
        ]
      },
      {
        label: '权限管理', icon: 'users',
        items: [
          { key: 'accounts', label: '管理组账号', desc: '管理员账号与登录权限' },
          { key: 'dimensions', label: '量化维度', desc: '评分维度、等级与绩效系数' }
        ]
      },
      {
        label: '数据安全', icon: 'shield',
        items: [
          { key: 'logs', label: '操作日志', desc: '关键操作与变更记录' },
          { key: 'backup', label: '数据备份', desc: '导出与备份门店数据' }
        ]
      }
    ];

    var pickerLabel = U.el('strong', { text: '站点信息' });
    var picker = U.el('button', { class: 'settings-picker', type: 'button' }, [
      U.el('span', { class: 'settings-picker-ico', html: UI.icon('settings', 18) }),
      U.el('span', { class: 'settings-picker-main' }, [
        U.el('small', { text: '当前设置' }),
        pickerLabel
      ]),
      U.el('span', { class: 'settings-picker-go', html: UI.icon('chevronRight', 16) })
    ]);
    var navWrap = U.el('div', { class: 'settings-nav' });
    var card = U.el('div', { class: 'card' });
    var tabBody = U.el('div');
    card.appendChild(tabBody);
    content.appendChild(picker);
    content.appendChild(navWrap);
    content.appendChild(card);

    picker.addEventListener('click', function () {
      var modal = UI.openModal({
        title: '选择设置项',
        body: buildNav(function () { modal.close(); }),
        footer: [{ text: '关闭' }]
      });
    });

    Layout.adminShell({ title: '系统设置', active: 'admin-settings' }, content);

    api.getSettings().then(function (s) {
      state.settings = s;
      paintNav();
      renderTab();
    }).catch(function (e) {
      tabBody.innerHTML = '';
      tabBody.appendChild(UI.errorState({ message: e.message, onRetry: function () { location.reload(); } }));
    });

    function findSetting(key) {
      var hit = null;
      SETTING_GROUPS.forEach(function (g) {
        g.items.forEach(function (item) { if (item.key === key) hit = item; });
      });
      if (!hit && key === 'printer') hit = { key: 'printer', label: '飞鹅配置（旧版）', desc: '兼容入口' };
      return hit || SETTING_GROUPS[0].items[0];
    }

    function buildNav(close) {
      var box = U.el('div', { class: 'settings-nav' });
      SETTING_GROUPS.forEach(function (group) {
        var card = U.el('section', { class: 'settings-group' }, [
          U.el('div', { class: 'settings-group-head' }, [
            U.el('span', { class: 'settings-group-icon', html: UI.icon(group.icon, 17) }),
            U.el('strong', { text: group.label })
          ])
        ]);
        group.items.forEach(function (item) {
          card.appendChild(U.el('button', {
            class: 'settings-item' + (state.tab === item.key ? ' active' : ''),
            type: 'button',
            onclick: function () {
              state.tab = item.key;
              paintNav();
              renderTab();
              if (close) close();
            }
          }, [
            U.el('span', { class: 'settings-item-text' }, [
              U.el('strong', { text: item.label }),
              U.el('small', { text: item.desc })
            ]),
            U.el('span', { class: 'settings-item-go', html: UI.icon('chevronRight', 15) })
          ]));
        });
        box.appendChild(card);
      });
      return box;
    }

    function paintNav() {
      var current = findSetting(state.tab);
      pickerLabel.textContent = current.label;
      navWrap.innerHTML = '';
      navWrap.appendChild(buildNav());
    }

    function renderTab() {
      tabBody.innerHTML = '';
      if (!state.settings) { tabBody.appendChild(U.el('div', { class: 'card-body' }, [UI.skeleton(2)])); return; }
      if (state.tab === 'dimensions') tabDimensions();
      else if (state.tab === 'site') tabSite();
      else if (state.tab === 'accounts') tabAccounts();
      else if (state.tab === 'rules') tabRules();
      else if (state.tab === 'reimburse') tabReimburse();
      else if (state.tab === 'printer') tabPrinter();
      else if (state.tab === 'logs') tabLogs();
      else tabBackup();
    }

    /* ---------------- 量化维度 ---------------- */
    function tabDimensions() {
      var dims = state.settings.dimensions.map(function (d) { return Object.assign({}, d); });
      var grades = state.settings.grades.map(function (g) { return Object.assign({}, g); });
      var body = U.el('div', { class: 'card-body' });

      body.appendChild(U.el('div', { class: 'flex-between', style: { marginBottom: '10px' } }, [
        U.el('div', {}, [
          U.el('div', { class: 'strong', text: '维度配置' }),
          U.el('div', { class: 'small muted', text: '所有维度满分合计必须为 100 分，保存后按新配置渲染打分页与员工端。' })
        ]),
        U.el('button', {
          class: 'btn btn-ghost btn-sm', type: 'button', text: '新增维度',
          onclick: function () {
            dims.push({ key: '', name: '新维度', full: 5, desc: '' });
            paintDims();
          }
        })
      ]));

      var dimBox = U.el('div');
      body.appendChild(dimBox);
      var sumEl = U.el('div', { class: 'formula-note', style: { marginTop: '10px' } });
      body.appendChild(sumEl);

      function paintDims() {
        dimBox.innerHTML = '';
        dims.forEach(function (d, i) {
          var row = U.el('div', { class: 'dim-edit-row', style: { marginBottom: '10px' } });
          var nameInput = U.el('input', { class: 'input', value: d.name, placeholder: '维度名称' });
          nameInput.addEventListener('input', function () { d.name = this.value; });
          var fullInput = U.el('input', { class: 'input', type: 'number', min: '1', max: '100', value: d.full });
          fullInput.addEventListener('input', function () { d.full = Number(this.value) || 0; paintSum(); });
          var descInput = U.el('input', { class: 'input dim-desc-input', value: d.desc || '', placeholder: '评分说明' });
          descInput.addEventListener('input', function () { d.desc = this.value; });
          row.appendChild(nameInput);
          row.appendChild(fullInput);
          row.appendChild(descInput);
          row.appendChild(U.el('button', {
            class: 'btn btn-danger-ghost btn-sm', type: 'button', text: '删除',
            onclick: function () {
              if (dims.length <= 1) { UI.toast('至少保留一个维度', 'error'); return; }
              dims.splice(i, 1);
              paintDims();
            }
          }));
          dimBox.appendChild(row);
        });
        paintSum();
      }

      function paintSum() {
        var total = dims.reduce(function (a, b) { return a + Number(b.full || 0); }, 0);
        sumEl.textContent = '当前维度满分合计：' + U.round2(total) + ' 分' + (Math.abs(total - 100) < 0.001 ? '（符合要求）' : '（须为 100 分）');
        sumEl.style.color = Math.abs(total - 100) < 0.001 ? 'var(--ink-3)' : 'var(--danger)';
      }
      paintDims();

      body.appendChild(U.el('h4', { class: 'form-section-title', text: '等级与绩效系数' }));
      var gradeBox = U.el('div');
      grades.forEach(function (g) {
        var row = U.el('div', { class: 'inline-form', style: { marginBottom: '8px' } });
        row.appendChild(U.el('span', { class: 'badge badge-brand', text: g.key + ' 级' }));
        var minInput = U.el('input', { class: 'input', type: 'number', min: '0', max: '100', value: g.min, style: { width: '92px' } });
        minInput.addEventListener('input', function () { g.min = Number(this.value) || 0; });
        var coefInput = U.el('input', { class: 'input', type: 'number', min: '0', max: '3', step: '0.1', value: g.coef, style: { width: '92px' } });
        coefInput.addEventListener('input', function () { g.coef = Number(this.value) || 0; });
        var descInput = U.el('input', { class: 'input', value: g.desc || '', style: { maxWidth: '140px' } });
        descInput.addEventListener('input', function () { g.desc = this.value; });
        row.appendChild(U.el('span', { class: 'small muted', text: '最低分' }));
        row.appendChild(minInput);
        row.appendChild(U.el('span', { class: 'small muted', text: '绩效系数' }));
        row.appendChild(coefInput);
        row.appendChild(descInput);
        gradeBox.appendChild(row);
      });
      body.appendChild(gradeBox);
      body.appendChild(U.el('p', { class: 'small muted', style: { marginTop: '6px' }, text: '默认 A≥90（1.2）、B 80—89（1.0）、C 70—79（0.8）、D 70 分以下（0.5）。系数仅作参考，最终金额由管理组在薪资表中手工确认。' }));

      var foot = U.el('div', { class: 'card-foot text-right' }, [
        U.el('button', {
          class: 'btn btn-primary', type: 'button', text: '保存配置',
          onclick: function (e) {
            var btn = e.currentTarget;
            var total = dims.reduce(function (a, b) { return a + Number(b.full || 0); }, 0);
            if (Math.abs(total - 100) > 0.001) { UI.toast('维度满分合计须为 100 分，当前为 ' + U.round2(total) + ' 分', 'error'); return; }
            var sorted = grades.slice().sort(function (a, b) { return b.min - a.min; });
            if (sorted[0].min < sorted[sorted.length - 1].min) { UI.toast('等级区间配置不正确', 'error'); return; }
            UI.btnLoading(btn, true, '保存中…');
            api.saveDimensions(dims).then(function () {
              return api.saveSettings({ grades: grades });
            }).then(function () {
              UI.btnLoading(btn, false);
              UI.toast('量化维度与等级配置已保存', 'success');
              return api.getSettings();
            }).then(function (s) { state.settings = s; }).catch(function (err) {
              UI.btnLoading(btn, false);
              UI.toast(err.message, 'error');
            });
          }
        })
      ]);
      body.appendChild(foot);
      tabBody.appendChild(body);
    }

    /* ---------------- 管理组账号 ---------------- */
    function tabAccounts() {
      api.listAccounts().then(function (list) {
        state.accounts = list;
        var body = U.el('div', { class: 'card-body' });
        body.appendChild(U.el('div', { class: 'flex-between', style: { marginBottom: '12px' } }, [
          U.el('div', {}, [
            U.el('div', { class: 'strong', text: '管理组账号' }),
            U.el('div', { class: 'small muted', text: '管理组账号由店长创建，不能自助注册；店长本人账号不可停用。' })
          ]),
          U.el('button', {
            class: 'btn btn-primary btn-sm', type: 'button', text: '新增管理组',
            onclick: openAddAccount
          })
        ]));
        var tableWrap = U.el('div', { class: 'table-wrap' });
        var table = U.el('table', { class: 'data-table', style: { minWidth: '720px' } });
        table.innerHTML = '<thead><tr><th>姓名</th><th>手机号</th><th>角色</th><th>状态</th><th>最近登录</th><th>操作</th></tr></thead>';
        var tbody = U.el('tbody');
        list.forEach(function (a) {
          var tr = U.el('tr');
          tr.appendChild(U.el('td', {}, [
            U.el('div', { class: 'cell-user-name', text: a.name }),
            U.el('div', { class: 'cell-user-sub', text: a.position || '' })
          ]));
          tr.appendChild(U.el('td', { class: 'mono', text: a.phone }));
          tr.appendChild(U.el('td', { text: a.role === 'superadmin' ? '超级管理员（店长）' : '管理组' }));
          var tdSt = U.el('td');
          tdSt.appendChild(UI.badge(a.status === 'active' ? '启用' : '已停用', a.status === 'active' ? 'success' : 'muted'));
          tr.appendChild(tdSt);
          tr.appendChild(U.el('td', { class: 'small', text: a.lastLoginAt ? U.fmtTime(a.lastLoginAt) : '从未登录' }));
          var ops = U.el('td');
          var box = U.el('div', { class: 'table-actions' });
          box.appendChild(U.el('button', {
            class: 'btn-text', type: 'button', text: '重置密码',
            onclick: function () { openReset(a.name, { accountId: a.id }); }
          }));
          if (!a.isOwner) {
            box.appendChild(U.el('button', {
              class: 'btn-text', type: 'button', text: a.status === 'active' ? '停用' : '启用',
              onclick: function () {
                UI.confirm({
                  title: a.status === 'active' ? '停用账号' : '启用账号',
                  message: '确认' + (a.status === 'active' ? '停用 ' : '启用 ') + a.name + ' 的账号？',
                  danger: a.status === 'active',
                  confirmText: '确认'
                }).then(function (yes) {
                  if (!yes) return;
                  api.toggleAccount(a.id).then(function () {
                    UI.toast('账号状态已更新', 'success');
                    tabBody.innerHTML = '';
                    tabAccounts();
                  }).catch(function (e) { UI.toast(e.message, 'error'); });
                });
              }
            }));
          } else {
            box.appendChild(U.el('span', { class: 'small muted', text: '不可停用' }));
          }
          ops.appendChild(box);
          tr.appendChild(ops);
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        tableWrap.appendChild(table);
        body.appendChild(tableWrap);

        var staffCard = U.el('div', { style: { borderTop: '1px solid var(--line-2)', marginTop: '16px', paddingTop: '14px' } }, [
          U.el('div', { class: 'strong', text: '员工账号密码重置' }),
          U.el('p', { class: 'small muted', text: '员工忘记密码时，可由店长在此重置。本期不提供短信验证码找回。' })
        ]);
        staffCard.appendChild(U.el('button', {
          class: 'btn btn-ghost btn-sm mt-8', type: 'button', text: '重置员工密码',
          onclick: openResetStaff
        }));
        body.appendChild(staffCard);
        tabBody.appendChild(body);
      });
    }

    function openAddAccount() {
      var form = U.el('form', { class: 'form-stack', onsubmit: function (e) { e.preventDefault(); } });
      form.innerHTML =
        '<div class="field" data-field="name"><label class="field-label">姓名 <i class="req">*</i></label><input class="input" name="name" maxlength="20" placeholder="2—20 个字"><div class="error-text"></div></div>' +
        '<div class="field" data-field="phone"><label class="field-label">手机号 <i class="req">*</i></label><input class="input" name="phone" maxlength="11" inputmode="numeric" placeholder="作为登录账号"><div class="error-text"></div></div>' +
        '<div class="field"><label class="field-label">岗位</label><select class="select" name="position">' +
        V.POSITIONS.map(function (p) { return '<option value="' + p + '"' + (p === '店助' ? ' selected' : '') + '>' + p + '</option>'; }).join('') +
        '</select><div class="hint">管理组可查看全店档案、录入并发布薪资与量化分。</div></div>' +
        '<div class="field" data-field="password"><label class="field-label">初始密码 <i class="req">*</i></label><input class="input" name="password" type="text" placeholder="6—20 位，含字母和数字"><div class="error-text"></div></div>' +
        '<div class="hint">首次登录后建议提醒其修改密码。</div>';
      UI.openModal({
        title: '新增管理组账号',
        body: form,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '创建账号', class: 'btn-primary',
            onClick: function (btn, close) {
              var fd = new FormData(form);
              UI.btnLoading(btn, true, '创建中…');
              api.createAccount({
                name: fd.get('name'), phone: fd.get('phone'),
                position: fd.get('position'), password: fd.get('password')
              }).then(function () {
                UI.btnLoading(btn, false);
                close();
                UI.toast('管理组账号已创建', 'success');
                tabBody.innerHTML = '';
                tabAccounts();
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

    function openReset(title, params) {
      var form = U.el('form', { class: 'form-stack', onsubmit: function (e) { e.preventDefault(); } });
      form.innerHTML =
        '<div class="field"><label class="field-label">新密码 <i class="req">*</i></label><input class="input" name="password" type="text" placeholder="6—20 位，含字母和数字"></div>' +
        '<div class="hint">重置后请通知本人及时登录并修改密码；该操作会写入操作日志。</div>';
      UI.openModal({
        title: '重置密码 · ' + title,
        size: 'sm',
        body: form,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '确认重置', class: 'btn-primary',
            onClick: function (btn, close) {
              var pw = form.querySelector('[name="password"]').value;
              UI.btnLoading(btn, true, '重置中…');
              api.resetPassword(Object.assign({ password: pw }, params)).then(function () {
                UI.btnLoading(btn, false);
                close();
                UI.toast('密码已重置', 'success');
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

    function openResetStaff() {
      var form = U.el('form', { class: 'form-stack', onsubmit: function (e) { e.preventDefault(); } });
      form.innerHTML =
        '<div class="field" data-field="keyword"><label class="field-label">员工姓名或手机号 <i class="req">*</i></label><input class="input" name="keyword" placeholder="输入后精确匹配一名员工"><div class="error-text"></div></div>' +
        '<div class="field"><label class="field-label">新密码 <i class="req">*</i></label><input class="input" name="password" type="text" placeholder="6—20 位，含字母和数字"></div>';
      UI.openModal({
        title: '重置员工密码',
        size: 'sm',
        body: form,
        footer: [
          { text: '取消', class: 'btn-ghost' },
          {
            text: '确认重置', class: 'btn-primary',
            onClick: function (btn, close) {
              var fd = new FormData(form);
              var kw = String(fd.get('keyword') || '').trim();
              if (!kw) { V.applyFieldError(form, 'keyword', '请输入员工姓名或手机号'); return false; }
              UI.btnLoading(btn, true, '查找中…');
              api.listStaff({ keyword: kw, includeResigned: true, status: 'all', page: 1, pageSize: 50 }).then(function (res) {
                var exact = res.list.filter(function (s) { return s.phone === kw || s.name === kw; });
                if (exact.length !== 1) {
                  throw new Error(exact.length ? '匹配到多名员工，请输入完整手机号' : '未找到该员工');
                }
                return api.resetPassword({ staffId: exact[0].id, password: fd.get('password') });
              }).then(function () {
                UI.btnLoading(btn, false);
                close();
                UI.toast('员工密码已重置', 'success');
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

    /* ---------------- 站点信息 ---------------- */
    function tabSite() {
      var body = U.el('div', { class: 'card-body' });
      body.appendChild(U.el('h4', { class: 'form-section-title', text: '站点信息' }));
      body.appendChild(U.el('p', {
        class: 'small muted',
        text: '网站标题会统一套用到全部页面的浏览器标签标题（含登录、注册、待审核、健康证公示、公告与后台页面）。'
      }));
      var def = (window.SiteTitle && SiteTitle.DEFAULT) || '塔斯汀门店人员管理系统';
      var input = U.el('input', {
        class: 'input', type: 'text', maxlength: '40',
        value: state.settings.siteTitle || '', placeholder: def
      });
      body.appendChild(U.el('div', { class: 'field', style: { maxWidth: '420px', marginTop: '10px' } }, [
        U.el('span', { class: 'field-label', text: '网站标题' }),
        input,
        U.el('div', { class: 'hint', text: '留空时使用默认标题「' + def + '」；最长 40 个字符。' })
      ]));
      var reminderIn = U.el('input', {
        class: 'input', type: 'text', maxlength: '200',
        value: state.settings.shiftReminder || '',
        placeholder: '高峰转低峰请随手清洁，并检查岗位物料归位与密封'
      });
      body.appendChild(U.el('div', { class: 'field', style: { maxWidth: '420px', marginTop: '12px' } }, [
        U.el('span', { class: 'field-label', text: '今日排班提醒文案' }),
        reminderIn,
        U.el('div', { class: 'hint', text: '显示在员工主页「今日排班」卡片底部；留空使用默认文案。最长 200 字。' })
      ]));
      var saveBtn = U.el('button', { class: 'btn btn-primary', type: 'button', text: '保存' });
      saveBtn.addEventListener('click', function (e) {
        var btn = e.currentTarget;
        var title = String(input.value || '').replace(/\s+/g, ' ').trim();
        var reminder = String(reminderIn.value || '').replace(/\s+/g, ' ').trim();
        if (title.length > 40) { UI.toast('网站标题不能超过 40 个字符', 'error'); return; }
        if (reminder.length > 200) { UI.toast('今日排班提醒文案不能超过 200 字', 'error'); return; }
        UI.btnLoading(btn, true, '保存中…');
        api.saveSettings({ siteTitle: title, shiftReminder: reminder }).then(function () {
          state.settings.siteTitle = title;
          state.settings.shiftReminder = reminder;
          if (window.SiteTitle) SiteTitle.set(title);
          UI.btnLoading(btn, false);
          UI.toast('设置已保存', 'success');
        }).catch(function (err) {
          UI.btnLoading(btn, false);
          UI.toast(err.message, 'error');
        });
      });
      body.appendChild(U.el('div', { class: 'inline-form mt-8' }, [saveBtn]));
      tabBody.appendChild(body);
    }

    /* ---------------- 门店与规则 ---------------- */
    function tabRules() {
      var s = state.settings;
      var rules = Object.assign({}, s.restRules);
      var expiry = Object.assign({}, s.expiry);
      var notice = s.noticeText;
      var body = U.el('div', { class: 'card-body' });
      body.appendChild(U.el('div', { class: 'formula-note', style: { marginBottom: '14px' } }, [
        U.el('div', {}, [U.el('strong', { text: '门店：' }), U.el('span', { text: api.storeInfo().shortName + '（' + api.storeInfo().code + '）' })]),
        U.el('div', { class: 'mt-8', text: '门店名称与代号为系统内置，如需变更请联系管理员。品牌主色暂用 #E10600（CSS 变量，可在 theme.css 中替换）。' })
      ]));

      body.appendChild(U.el('h4', { class: 'form-section-title', text: '月休规则' }));
      var grid = U.el('div', { class: 'form-grid two' });
      function numField(label, key, hint, obj) {
        var wrap = U.el('div', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: label }),
          U.el('input', { class: 'input', type: 'number', min: '0', max: '31', value: obj[key] }),
          U.el('div', { class: 'hint', text: hint })
        ]);
        wrap.querySelector('input').addEventListener('input', function () { obj[key] = Number(this.value) || 0; });
        grid.appendChild(wrap);
      }
      numField('全职月休天数', 'fullTime', '默认 4 天/月，台账中可单独调整', rules);
      numField('兼职月休天数', 'partTime', '默认 2 天/月，可按出勤折算后手工调整', rules);
      numField('小时工月休天数', 'hourly', '默认 0 天', rules);
      numField('单岗位每日休息人数', 'maxPerPosition', '默认 1 人', rules);
      numField('全店每日休息人数', 'maxPerDay', '默认 3 人', rules);
      numField('连续休息上限', 'maxConsecutive', '超过需店长特批', rules);
      numField('审批时限（小时）', 'reviewHours', '超时在列表标红', rules);
      body.appendChild(grid);

      body.appendChild(U.el('h4', { class: 'form-section-title', text: '证照到期提醒' }));
      var egrid = U.el('div', { class: 'form-grid two' });
      [['健康证提前提醒（天）', 'healthCert'], ['身份证提前提醒（天）', 'idCard']].forEach(function (x) {
        var w = U.el('div', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: x[0] }),
          U.el('input', { class: 'input', type: 'number', min: '0', max: '365', value: expiry[x[1]] })
        ]);
        w.querySelector('input').addEventListener('input', function () { expiry[x[1]] = Number(this.value) || 0; });
        egrid.appendChild(w);
      });
      body.appendChild(egrid);

      body.appendChild(U.el('h4', { class: 'form-section-title', text: '个人信息处理告知' }));
      var ta = U.el('textarea', { class: 'textarea', style: { minHeight: '150px' } });
      ta.value = notice;
      ta.addEventListener('input', function () { notice = this.value; });
      body.appendChild(ta);

      body.appendChild(U.el('h4', { class: 'form-section-title', text: '健康证公示页' }));
      var hd = Object.assign({ enabled: false, fullName: false }, s.healthDisclosure || {});
      var hdGrid = U.el('div', { class: 'form-grid two' });
      var hdEnabled = U.el('select', { class: 'select' });
      hdEnabled.appendChild(U.el('option', { value: '1', text: '开启（免登录访问）', selected: !!hd.enabled }));
      hdEnabled.appendChild(U.el('option', { value: '0', text: '关闭（接口提示公示已关闭）', selected: !hd.enabled }));
      hdEnabled.addEventListener('change', function () { hd.enabled = this.value === '1'; });
      hdGrid.appendChild(U.el('div', { class: 'field' }, [
        U.el('span', { class: 'field-label', text: '公示页开关' }), hdEnabled,
        U.el('div', { class: 'hint', text: '地址：health.html，无需登录；关闭后公开接口只返回提示。' })
      ]));
      var hdName = U.el('select', { class: 'select' });
      hdName.appendChild(U.el('option', { value: '0', text: '脱敏（张*）', selected: !hd.fullName }));
      hdName.appendChild(U.el('option', { value: '1', text: '完整姓名', selected: !!hd.fullName }));
      hdName.addEventListener('change', function () { hd.fullName = this.value === '1'; });
      hdGrid.appendChild(U.el('div', { class: 'field' }, [
        U.el('span', { class: 'field-label', text: '姓名显示' }), hdName,
        U.el('div', { class: 'hint', text: '默认脱敏；只公开门店、姓名、岗位、健康证有效期与状态。' })
      ]));
      body.appendChild(hdGrid);
      body.appendChild(U.el('div', { class: 'hint', style: { marginBottom: '10px' } }, [
        U.el('a', { class: 'link', href: 'health.html', target: '_blank', rel: 'noopener', text: '打开健康证公示页预览 →' })
      ]));
      body.appendChild(U.el('div', { class: 'card-foot text-right', style: { margin: '14px -16px -16px' } }, [
        U.el('button', {
          class: 'btn btn-primary', type: 'button', text: '保存设置',
          onclick: function (e) {
            var btn = e.currentTarget;
            UI.btnLoading(btn, true, '保存中…');
            api.saveSettings({ restRules: rules, expiry: expiry, noticeText: notice, healthDisclosure: hd }).then(function () {
              UI.btnLoading(btn, false);
              UI.toast('设置已保存', 'success');
              return api.getSettings();
            }).then(function (s2) { state.settings = s2; }).catch(function (err) {
              UI.btnLoading(btn, false);
              UI.toast(err.message, 'error');
            });
          }
        })
      ]));
      tabBody.appendChild(body);
    }

    /* ---------------- 效期打印（飞鹅云） ---------------- */
    function tabPrinter() {
      var cfg = Object.assign({
        enabled: false, user: '', ukey: '', sn: '', paper: 'label50x30', copies: 1
      }, state.settings.feiePrinter || {});
      var body = U.el('div', { class: 'card-body' });
      body.appendChild(U.el('h4', { class: 'form-section-title', text: '飞鹅云打印机' }));
      body.appendChild(U.el('p', {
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
      body.appendChild(grid);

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
          state.settings = s2;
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
      body.appendChild(U.el('div', { class: 'inline-form mt-8' }, [saveBtn, testBtn]));
      tabBody.appendChild(body);
    }

    /* ---------------- 飞书推送 ---------------- */
    function tabLogs() {
      var filter = { operator: '', from: '', to: '' };
      var body = U.el('div', { class: 'card-body' });
      var bar = U.el('div', { class: 'inline-form', style: { marginBottom: '12px' } });
      var opInput = U.el('input', { class: 'input', placeholder: '操作人', style: { maxWidth: '140px' } });
      var fromInput = U.el('input', { class: 'input', type: 'date', style: { maxWidth: '160px' } });
      var toInput = U.el('input', { class: 'input', type: 'date', style: { maxWidth: '160px' } });
      var searchBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '查询' });
      bar.appendChild(opInput);
      bar.appendChild(U.el('span', { class: 'small muted', text: '至' }));
      bar.appendChild(fromInput);
      bar.appendChild(toInput);
      bar.appendChild(searchBtn);
      bar.appendChild(U.el('button', {
        class: 'btn btn-ghost btn-sm', type: 'button', text: '导出日志',
        onclick: function () {
          var headers = ['时间', '操作人', '角色', '对象', '动作', '详情'];
          var rows = state.logs.map(function (l) {
            return [U.fmtTime(l.time), l.operator, api.roleLabel(l.role), l.target, l.action, l.detail];
          });
          U.download('操作日志_' + api.storeInfo().code + '_' + U.today() + '.csv', U.toCSV(headers, rows), 'text/csv;charset=utf-8');
          Store.log('导出操作日志', '系统设置', '导出 ' + rows.length + ' 条');
          UI.toast('已导出操作日志', 'success');
        }
      }));
      body.appendChild(bar);
      var logBox = U.el('div');
      body.appendChild(logBox);

      function run() {
        logBox.innerHTML = '';
        logBox.appendChild(UI.skeleton(2));
        api.listAuditLogs({ operator: filter.operator, from: filter.from, to: filter.to }).then(function (res) {
          state.logs = res.list;
          logBox.innerHTML = '';
          if (!res.list.length) {
            logBox.appendChild(UI.emptyState({ icon: 'clipboard', title: '暂无操作日志', desc: '查看证件、审核、修改薪资、导出等动作都会记录在这里。' }));
            return;
          }
          var tableWrap = U.el('div', { class: 'table-wrap' });
          var table = U.el('table', { class: 'data-table', style: { minWidth: '820px' } });
          table.innerHTML = '<thead><tr><th>时间</th><th>操作人</th><th>操作</th><th>对象</th><th>详情</th></tr></thead>';
          var tbody = U.el('tbody');
          res.list.forEach(function (l) {
            var tr = U.el('tr');
            tr.appendChild(U.el('td', { class: 'small mono', text: U.fmtTime(l.time, true) }));
            tr.appendChild(U.el('td', {}, [
              U.el('div', { text: l.operator }),
              U.el('div', { class: 'cell-user-sub', text: api.roleLabel(l.role) })
            ]));
            tr.appendChild(U.el('td', { text: l.action }));
            tr.appendChild(U.el('td', { text: l.target }));
            tr.appendChild(U.el('td', { class: 'small', text: l.detail || '—' }));
            tbody.appendChild(tr);
          });
          table.appendChild(tbody);
          tableWrap.appendChild(table);
          logBox.appendChild(tableWrap);
          logBox.appendChild(U.el('p', { class: 'small muted', style: { padding: '0 0 4px' }, text: '共 ' + res.total + ' 条，按时间倒序显示。' }));
        }).catch(function (e) {
          logBox.innerHTML = '';
          logBox.appendChild(UI.errorState({ message: e.message, onRetry: run }));
        });
      }
      searchBtn.addEventListener('click', function () {
        filter.operator = opInput.value.trim();
        filter.from = fromInput.value;
        filter.to = toInput.value;
        run();
      });
      run();
      tabBody.appendChild(body);
    }

    /* ---------------- 报销分类 ---------------- */
    function tabReimburse() {
      var body = U.el('div', { class: 'card-body' });
      var listBox = U.el('div');
      var addName = U.el('input', { class: 'input', placeholder: '新分类名称（2-20 字）', style: { maxWidth: '220px' } });
      body.appendChild(U.el('div', { class: 'flex-between', style: { marginBottom: '10px', flexWrap: 'wrap', gap: '8px' } }, [
        U.el('div', {}, [
          U.el('div', { class: 'strong', text: '报销分类' }),
          U.el('div', { class: 'small muted', text: '停用后不再出现在员工提交表单；历史报销单仍显示提交时的分类名。' })
        ]),
        U.el('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } }, [
          addName,
          U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '新增分类', onclick: add })
        ])
      ]));
      body.appendChild(listBox);
      tabBody.appendChild(body);
      load();

      function add() {
        var name = String(addName.value || '').trim();
        if (name.length < 2) { UI.toast('分类名称至少 2 个字', 'error'); return; }
        api.saveReimburseCategory({ id: '', name: name, enabled: true }).then(function () {
          UI.toast('已新增分类', 'success');
          addName.value = '';
          load();
        }).catch(function (e) { UI.toast(e.message, 'error'); });
      }

      function load() {
        listBox.innerHTML = '';
        listBox.appendChild(UI.skeleton(3));
        api.reimburseCategories().then(function (r) {
          paint((r && r.list) || []);
        }).catch(function (e) {
          listBox.innerHTML = '';
          listBox.appendChild(UI.errorState({ message: e.message, onRetry: load }));
        });
      }

      function paint(list) {
        listBox.innerHTML = '';
        if (!list.length) {
          listBox.appendChild(U.el('p', { class: 'small muted', text: '暂无报销分类，请先新增。' }));
          return;
        }
        var wrap = U.el('div', { class: 'table-wrap' });
        var table = U.el('table', { class: 'data-table', style: { minWidth: '640px' } });
        table.innerHTML = '<thead><tr><th>分类名称</th><th>排序</th><th>启用</th><th>操作</th></tr></thead>';
        var tbody = U.el('tbody');
        list.forEach(function (c, i) {
          var tr = U.el('tr');
          var nameInput = U.el('input', { class: 'input', value: c.name, style: { maxWidth: '220px' } });
          tr.appendChild(U.el('td', {}, [nameInput]));
          tr.appendChild(U.el('td', { class: 'small', text: String(c.sortOrder) }));
          var chk = U.el('input', { type: 'checkbox' });
          chk.checked = !!c.enabled;
          tr.appendChild(U.el('td', {}, [U.el('label', { class: 'small', style: { fontWeight: '400' } }, [chk, U.el('span', { text: ' 启用' })])]));
          var ops = U.el('div', { class: 'table-actions' });
          ops.appendChild(U.el('button', {
            class: 'btn-text', type: 'button', text: '上移',
            onclick: function () { move(list, i, -1); }
          }));
          ops.appendChild(U.el('button', {
            class: 'btn-text', type: 'button', text: '下移',
            onclick: function () { move(list, i, 1); }
          }));
          ops.appendChild(U.el('button', {
            class: 'btn-text', type: 'button', text: '保存',
            onclick: function () {
              var name = String(nameInput.value || '').trim();
              if (name.length < 2) { UI.toast('分类名称至少 2 个字', 'error'); return; }
              api.saveReimburseCategory({ id: c.id, name: name, sortOrder: c.sortOrder, enabled: chk.checked }).then(function () {
                UI.toast('已保存', 'success');
                load();
              }).catch(function (e) { UI.toast(e.message, 'error'); });
            }
          }));
          var td = U.el('td');
          td.appendChild(ops);
          tr.appendChild(td);
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
        listBox.appendChild(wrap);
      }

      function move(list, index, dir) {
        var j = index + dir;
        if (j < 0 || j >= list.length) return;
        var a = list[index];
        var b = list[j];
        Promise.all([
          api.saveReimburseCategory({ id: a.id, name: a.name, sortOrder: b.sortOrder, enabled: a.enabled }),
          api.saveReimburseCategory({ id: b.id, name: b.name, sortOrder: a.sortOrder, enabled: b.enabled })
        ]).then(function () { load(); }).catch(function (e) { UI.toast(e.message, 'error'); });
      }
    }

    /* ---------------- 数据备份 ---------------- */
    function tabBackup() {
      var body = U.el('div', { class: 'card-body' });
      body.appendChild(U.el('div', { class: 'alert alert-info' }, [
        U.el('span', { class: 'alert-icon', html: UI.icon('shield', 17) }),
        U.el('div', { text: '数据保存在服务器 MySQL 数据库中。导出的 JSON 包含业务数据与账号密码散列，不包含 uploads 目录中的附件原文件，请同时备份该目录。' })
      ]));

      var grid = U.el('div', { class: 'quick-grid' });
      grid.appendChild(U.el('div', { class: 'card', style: { marginBottom: '0' } }, [
        U.el('div', { class: 'card-body' }, [
          U.el('div', { class: 'strong', text: '一键导出备份' }),
          U.el('p', { class: 'small muted', style: { margin: '6px 0 10px' }, text: '导出全量业务数据为 JSON 文件，可用于迁移或恢复。' }),
          U.el('button', {
            class: 'btn btn-primary btn-sm', type: 'button', text: '导出 JSON 备份',
            onclick: function (e) {
              var btn = e.currentTarget;
              UI.btnLoading(btn, true, '导出中…');
              api.backup().then(function (res) {
                U.download('门店人员数据备份_' + api.storeInfo().code + '_' + U.today() + '.json', res.json, 'application/json');
                UI.btnLoading(btn, false);
                UI.toast('已导出 ' + res.count + ' 份档案', 'success');
              }).catch(function (err) {
                UI.btnLoading(btn, false);
                UI.toast(err.message, 'error');
              });
            }
          })
        ])
      ]));
      grid.appendChild(U.el('div', { class: 'card', style: { marginBottom: '0' } }, [
        U.el('div', { class: 'card-body' }, [
          U.el('div', { class: 'strong', text: '导入恢复' }),
          U.el('p', { class: 'small muted', style: { margin: '6px 0 10px' }, text: '导入前会二次确认，恢复后当前数据将被覆盖。' }),
          U.el('button', {
            class: 'btn btn-ghost btn-sm', type: 'button', text: '选择备份文件',
            onclick: function () { openRestore(); }
          })
        ])
      ]));
      body.appendChild(grid);

      body.appendChild(U.el('h4', { class: 'form-section-title', text: '演示数据维护' }));
      body.appendChild(U.el('p', { class: 'small muted', text: '如果演示过程中数据被改乱，可重置为初始演示数据（会保留当前登录状态需要重新登录）。' }));
      body.appendChild(U.el('div', { class: 'inline-form mt-8' }, [
        U.el('button', {
          class: 'btn btn-danger-ghost btn-sm', type: 'button', text: '重置为初始演示数据',
          onclick: function () {
            UI.confirm({
              title: '重置演示数据',
              message: '确认将全部档案、薪资、量化分、排休与日志恢复为初始演示数据？此操作不可撤销。',
              danger: true, confirmText: '确认重置'
            }).then(function (yes) {
              if (!yes) return;
              api.resetData().then(function () {
                if (window.SiteTitle) SiteTitle.set(SiteTitle.DEFAULT);
                UI.toast('已重置演示数据，请重新登录', 'success');
                setTimeout(function () {
                  var to = Auth.loginPage();
                  api.logout().then(function () { location.replace(to); });
                }, 800);
              }).catch(function (e) { UI.toast(e.message, 'error'); });
            });
          }
        })
      ]));
      tabBody.appendChild(body);
    }

    function openRestore() {
      var input = U.el('input', { type: 'file', accept: '.json,application/json', class: 'hidden' });
      document.body.appendChild(input);
      input.addEventListener('change', function () {
        var file = input.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          var text = reader.result;
          UI.confirm({
            title: '导入并恢复数据',
            message: '恢复后当前全部业务数据将被备份文件覆盖，且不可撤销。如确认，请输入“确认恢复”。',
            requireText: '确认恢复',
            confirmText: '确认恢复',
            danger: true
          }).then(function (yes) {
            if (!yes) return;
            api.restore(text).then(function (res) {
              UI.toast('已恢复 ' + res.count + ' 份档案，即将刷新', 'success');
              setTimeout(function () { location.reload(); }, 800);
            }).catch(function (e) { UI.toast(e.message, 'error'); });
          });
        };
        reader.readAsText(file, 'utf-8');
        input.remove();
      });
      input.click();
    }
  };
})();
