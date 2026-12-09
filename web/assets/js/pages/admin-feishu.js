/* 超管后台 — 飞书推送：按推送类型逐条配置（开关 / 目标 / Webhook / 推送时间 / 文案） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  var PLACEHOLDER_LABELS = {
    storeName: '门店名称', storeCode: '门店代号', title: '消息标题', eventLabel: '事件名称',
    taskTitle: '任务名称', groupTitle: '任务分组', periodDate: '任务周期', deadlineAt: '截止时间(完整)',
    deadlineText: '截止时间(展示)', assignee: '执行人', pendingCount: '待完成数', approvedCount: '已通过数',
    totalCount: '总数', progressText: '进度', remainMinutes: '剩余分钟', advanceMinutes: '提前分钟',
    reminderId: '提醒编号', category: '通知分类', noticeTitle: '通知标题', summary: '摘要',
    publisher: '发布人', publishedAt: '发布时间', scheduledText: '发布方式', flags: '标记',
    noticeLink: '通知链接', categoryName: '物料分类', materialName: '物料名称', checkDate: '登记日期',
    dueAt: '到期时间(完整)', dueText: '到期时间(展示)', registeredBy: '登记人', note: '备注',
    recordId: '效期记录编号', date: '日期', slot: '时段', slotKey: '时段键', count: '数量',
    listText: '清单文本', sentAt: '发送时间', link: '页面链接', page: '页面键',
    noticeId: '通知编号', important: '是否重要', pinned: '是否置顶', scheduled: '是否定时',
    materialId: '物料编号', categoryId: '分类编号',
    typeLabel: '运营通任务类型', typeText: '任务类型(含周期)', node: '提醒节点', nodeLabel: '提醒节点名称',
    remainText: '剩余时间(展示)', overdueDays: '逾期天数', jumpUrl: '运营通任务链接'
  };

  var GROUP_LABELS = { public: '门店公共推送', ops: '运营通相关推送' };

  var TYPES = [
    {
      key: 'taskDueSoon', group: 'public', label: '任务临期提醒', desc: '任务进入截止前窗口时推送，按任务维度去重。',
      placeholders: ['storeName', 'storeCode', 'title', 'eventLabel', 'taskTitle', 'groupTitle', 'periodDate', 'deadlineAt', 'deadlineText', 'assignee', 'pendingCount', 'approvedCount', 'totalCount', 'progressText', 'remainMinutes', 'advanceMinutes', 'sentAt', 'link']
    },
    {
      key: 'noticePublished', group: 'public', label: '通知发布', desc: '通知立即发布或定时到点真正发布时推送；撤回后再发布可再推一次。',
      placeholders: ['storeName', 'storeCode', 'title', 'eventLabel', 'noticeId', 'category', 'noticeTitle', 'summary', 'publisher', 'publishedAt', 'scheduledText', 'flags', 'important', 'pinned', 'scheduled', 'noticeLink', 'sentAt', 'link']
    },
    {
      key: 'reminderOverdue', group: 'public', label: '逾期待办提醒', desc: '任务提醒超过截止时间进入逾期状态时推送。',
      placeholders: ['storeName', 'storeCode', 'title', 'eventLabel', 'taskTitle', 'groupTitle', 'periodDate', 'deadlineAt', 'deadlineText', 'assignee', 'reminderId', 'sentAt', 'link']
    },
    {
      key: 'expiryDue', group: 'public', label: '效期临期提醒', desc: '效期记录临近到期时推送。',
      placeholders: ['storeName', 'storeCode', 'title', 'eventLabel', 'recordId', 'categoryName', 'materialName', 'checkDate', 'dueAt', 'dueText', 'remainMinutes', 'registeredBy', 'note', 'sentAt', 'link']
    },
    {
      key: 'expiryDaily', group: 'public', label: '效期日报', desc: '按设置时间汇总当天到期且未处理的物料。',
      placeholders: ['storeName', 'storeCode', 'title', 'eventLabel', 'date', 'slot', 'slotKey', 'count', 'listText', 'sentAt', 'link']
    },
    {
      key: 'opsDue24h', group: 'ops', label: '运营通·任务临期 24 小时', desc: '非每日运营通待办，在截止前 24 小时窗口推送；同步跑晚时归到最近节点，不补推历史节点。',
      placeholders: ['storeName', 'storeCode', 'title', 'eventLabel', 'taskTitle', 'typeLabel', 'typeText', 'deadlineAt', 'deadlineText', 'node', 'nodeLabel', 'remainMinutes', 'remainText', 'jumpUrl', 'sentAt', 'link']
    },
    {
      key: 'opsDue12h', group: 'ops', label: '运营通·任务临期 12 小时', desc: '非每日运营通待办，在截止前 12 小时窗口推送；同一任务同一截止时间只推一次。',
      placeholders: ['storeName', 'storeCode', 'title', 'eventLabel', 'taskTitle', 'typeLabel', 'typeText', 'deadlineAt', 'deadlineText', 'node', 'nodeLabel', 'remainMinutes', 'remainText', 'jumpUrl', 'sentAt', 'link']
    },
    {
      key: 'opsDue3h', group: 'ops', label: '运营通·任务临期 3 小时', desc: '非每日运营通待办，在截止前 3 小时窗口推送；同节点只推一次。',
      placeholders: ['storeName', 'storeCode', 'title', 'eventLabel', 'taskTitle', 'typeLabel', 'typeText', 'deadlineAt', 'deadlineText', 'node', 'nodeLabel', 'remainMinutes', 'remainText', 'jumpUrl', 'sentAt', 'link']
    },
    {
      key: 'opsDue1h', group: 'ops', label: '运营通·任务临期 1 小时', desc: '非每日任务在截止前 1 小时推送；日任务也使用这一条，作为逾期前最后一次提醒。',
      placeholders: ['storeName', 'storeCode', 'title', 'eventLabel', 'taskTitle', 'typeLabel', 'typeText', 'deadlineAt', 'deadlineText', 'node', 'nodeLabel', 'remainMinutes', 'remainText', 'jumpUrl', 'sentAt', 'link']
    },
    {
      key: 'opsOverdue', group: 'ops', label: '运营通·逾期待办', desc: '运营通待办超过截止时间后推送，同一任务同一截止时间每天最多一次。',
      placeholders: ['storeName', 'storeCode', 'title', 'eventLabel', 'taskTitle', 'typeLabel', 'typeText', 'deadlineAt', 'deadlineText', 'overdueDays', 'jumpUrl', 'sentAt', 'link']
    }
  ];

  function blankType() {
    return { enabled: false, targetType: 'group', webhookUrl: '', pushHour: '', windowStart: '09:00', windowEnd: '21:00', template: '' };
  }

  function normalize(settings) {
    var out = {};
    TYPES.forEach(function (t) { out[t.key] = blankType(); });
    var fp = settings && settings.feishuPush;
    if (fp && fp.types) {
      TYPES.forEach(function (t) {
        var c = fp.types[t.key] || {};
        out[t.key] = {
          enabled: !!c.enabled,
          targetType: c.targetType === 'bitable' ? 'bitable' : 'group',
          webhookUrl: c.webhookUrl || '',
          pushHour: (c.pushHour === 0 || c.pushHour) ? String(c.pushHour) : '',
          windowStart: c.windowStart || '09:00',
          windowEnd: c.windowEnd || '21:00',
          template: c.template || ''
        };
      });
      return out;
    }
    /* 仅使用新的 feishuPush 配置；旧 webhook 字段不再由页面读取 */
    return out;
  }

  var PERSONAL_EVENTS = [
    ['system', '系统通知 / 审批结果（排休、排班、报销等）'],
    ['task', '任务指派、审核结果与逾期'],
    ['private', '私信'],
    ['schedule', '日程提醒（到点前按日程提醒设置推送）'],
    ['birthday', '生日关怀（员工生日当天自动发送）'],
    ['shift', '今日排班（超管保存某人当日排班后推送本人）']
  ];
  var PERSONAL_TPLS = [
    ['system', '系统通知 / 审批结果', 'system'],
    ['task', '任务指派、审核与逾期', 'task'],
    ['private', '私信', 'private'],
    ['test', '测试消息', 'test'],
    ['schedule', '日程提醒', 'schedule'],
    ['birthday', '生日关怀', 'birthday'],
    ['shift', '今日排班', 'shift']
  ];

  function normalizePersonal(settings) {
    var p = (settings && settings.personalWebhook) || {};
    var events = p.events || {};
    var templates = p.templates || {};
    var out = { enabled: !!p.enabled, url: p.url || '', maxRetries: Number(p.maxRetries) || 3, events: {}, templates: {} };
    PERSONAL_EVENTS.forEach(function (e) { out.events[e[0]] = events[e[0]] !== false; });
    PERSONAL_TPLS.forEach(function (t) { out.templates[t[0]] = templates[t[0]] || ''; });
    return out;
  }

  window.Pages['admin-feishu'] = function () {
    var state = { settings: null, types: normalize(null), personal: normalizePersonal(null) };
    state.personal = normalizePersonal({});
    var content = U.el('div');
    var body = U.el('div');
    var head = U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '仅超级管理员可配置。按推送类型逐条设置：开关、目标形式、Webhook 地址、推送时间与文案。门店公共推送与运营通相关推送分开展示；运营通旧配置会自动读入，无需重填。文案中的 {占位符} 在发送时替换为实际值，其余文字原样推送，不做裁剪或改写。' })
    ]);
    var saveAllBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '保存全部配置' });
    head.appendChild(U.el('div', { class: 'page-actions' }, [saveAllBtn]));
    content.appendChild(head);
    content.appendChild(U.el('div', { class: 'card', style: { marginBottom: '12px' } }, [
      U.el('div', { class: 'card-body' }, [
        U.el('div', { class: 'small muted', text: '说明：Webhook 支持公网 http/https 地址；「多维表格」目标形式为预留位，当前仍按 Webhook 投递。公共推送可按整点限制；运营通类型使用每日时间窗（支持跨夜），时间窗外不生成新提醒。' })
      ])
    ]));
    var saveMsg = U.el('div', {
      class: 'formula-note', style: { display: 'none', marginTop: '10px', whiteSpace: 'pre-wrap' }
    });
    content.appendChild(saveMsg);
    content.appendChild(body);
    function showSaveMsg(text, ok) {
      saveMsg.style.display = 'block';
      saveMsg.style.color = ok ? 'var(--success)' : 'var(--danger)';
      saveMsg.textContent = text;
    }
    Layout.adminShell({ title: '飞书推送', active: 'admin-feishu' }, content);

    saveAllBtn.addEventListener('click', function (e) { save(e.currentTarget, null); });

    load();

    function load() {
      body.innerHTML = '';
      body.appendChild(U.el('div', { class: 'card-body' }, [UI.skeleton(4)]));
      api.getSettings().then(function (s) {
        state.settings = s || {};
        state.types = normalize(state.settings);
        state.personal = normalizePersonal(state.settings);
        render();
      }).catch(function (e) {
        body.innerHTML = '';
        body.appendChild(UI.errorState({ message: e.message, onRetry: load }));
      });
    }
    function save(btn, onlyKey) {
      var payload = { configured: true, types: {} };
      var clientWarnings = [];
      TYPES.forEach(function (t) {
        var c = state.types[t.key];
        if (onlyKey && t.key !== onlyKey) {
          payload.types[t.key] = c;
          return;
        }
        var url = String(c.webhookUrl || '').trim();
        if (c.enabled && url === '') {
          c.enabled = false;
          clientWarnings.push('「' + t.label + '」未填写 Webhook，已自动停用。');
        }
        payload.types[t.key] = {
          enabled: !!c.enabled,
          targetType: c.targetType === 'bitable' ? 'bitable' : 'group',
          webhookUrl: url,
          pushHour: c.pushHour === '' ? '' : String(c.pushHour),
          windowStart: t.group === 'ops' ? String(c.windowStart || '09:00') : '',
          windowEnd: t.group === 'ops' ? String(c.windowEnd || '21:00') : '',
          template: String(c.template || '')
        };
      });
      UI.btnLoading(btn, true, '保存中…');
      showSaveMsg('正在保存…', true);
      api.saveSettings({ feishuPush: payload }).then(function (r) {
        var warnings = (r && r.warnings) || [];
        warnings = clientWarnings.concat(warnings);
        return api.getSettings().then(function (s) {
          UI.btnLoading(btn, false);
          state.settings = s || {};
          state.types = normalize(state.settings);
          state.personal = normalizePersonal(state.settings);
          if (warnings.length) {
            showSaveMsg('已保存，但有提示：\n- ' + warnings.join('\n- '), true);
            UI.toast('已保存（' + warnings.length + ' 条提示）', 'success', 6000);
          } else {
            showSaveMsg('已保存，并已回读服务器配置。', true);
            UI.toast('飞书推送配置已保存', 'success');
          }
        });
      }).catch(function (err) {
        UI.btnLoading(btn, false);
        showSaveMsg('保存失败：' + (err.message || '未知错误'), false);
        UI.toast(err.message || '保存失败', 'error', 8000);
      });
    }

    function insertAtCursor(input, text) {
      try {
        var start = input.selectionStart || 0;
        var end = input.selectionEnd || 0;
        var v = input.value;
        input.value = v.slice(0, start) + text + v.slice(end);
        input.selectionStart = input.selectionEnd = start + text.length;
        input.focus();
      } catch (e) { input.value += text; }
    }

    function render() {
      body.innerHTML = '';
      var lastGroup = '';
      TYPES.forEach(function (t) {
        if (t.group !== lastGroup) {
          lastGroup = t.group;
          body.appendChild(U.el('h3', {
            class: 'card-title',
            style: { margin: '18px 0 10px', fontSize: '15px' },
            text: GROUP_LABELS[t.group] || t.group
          }));
          if (t.group === 'ops') {
            body.appendChild(U.el('p', {
              class: 'small muted', style: { margin: '-4px 0 10px' },
              text: '以下类型由原「运营通配置 → 飞书群提醒」自动迁移：旧开关、Webhook、每日推送时间窗会预填；保存后以这里为准。规则：非日任务 24 / 12 / 3 / 1 小时各一次，日任务只在 1 小时节点提醒一次；逾期每天最多一次。时间窗外不生成新提醒。'
            }));
          }
        }
        body.appendChild(typeCard(t));
      });
      var logsHost = U.el('div');
      body.appendChild(logsHost);
      loadLogs(logsHost);
      body.appendChild(personalCard());
    }

    function loadLogs(host) {
      host.innerHTML = '';
      host.appendChild(U.el('div', { class: 'card-body' }, [UI.skeleton(2)]));
      api.feishuPushLogs({ page: 1, pageSize: 50 }).then(function (r) {
        host.innerHTML = '';
        host.appendChild(logsCard((r && r.list) || []));
      }).catch(function (e) {
        host.innerHTML = '';
        host.appendChild(U.el('section', { class: 'card' }, [
          U.el('div', { class: 'card-body' }, [
            U.el('div', { class: 'strong', text: '推送日志' }),
            U.el('p', { class: 'small muted', style: { margin: '6px 0 0' }, text: '日志读取失败：' + e.message })
          ])
        ]));
      });
    }

    function logsCard(logs) {
      var card = U.el('section', { class: 'card', style: { marginTop: '16px' } });
      var head = U.el('div', { class: 'flex-between', style: { alignItems: 'center', marginBottom: '8px' } }, [
        U.el('div', {}, [
          U.el('div', { class: 'strong', text: '推送日志（最近 50 条）' }),
          U.el('div', { class: 'small muted', style: { marginTop: '2px' }, text: '含公共推送与运营通旧日志；可按类型筛选。' })
        ])
      ]);
      var filter = U.el('select', { class: 'select', style: { width: '240px' } });
      filter.appendChild(U.el('option', { value: '', text: '全部类型' }));
      TYPES.forEach(function (t) { filter.appendChild(U.el('option', { value: t.key, text: t.label })); });
      head.appendChild(filter);
      card.appendChild(U.el('div', { class: 'card-body' }, [head]));

      var table = U.el('table', { class: 'data-table' });
      table.innerHTML = '<thead><tr><th>时间</th><th>类型</th><th>状态</th><th>尝试</th><th>错误</th></tr></thead>';
      var tbody = U.el('tbody');
      table.appendChild(tbody);
      var wrap = U.el('div', { class: 'table-wrap' }, [table]);
      card.appendChild(U.el('div', { class: 'card-body' }, [wrap]));

      function renderRows() {
        tbody.innerHTML = '';
        var key = filter.value;
        var shown = logs.filter(function (l) { return !key || l.type === key; });
        shown.forEach(function (l) {
          var tr = U.el('tr');
          tr.appendChild(U.el('td', { class: 'small', text: U.fmtTime(l.sentAt || l.createdAt) || '—' }));
          tr.appendChild(U.el('td', { class: 'small', text: l.typeLabel || l.event || '—' }));
          var label = l.status === 'success' ? '成功' : (l.status === 'pending' ? '待发送' : '失败');
          var cls = l.status === 'success' ? 'success' : (l.status === 'pending' ? 'warn' : 'danger');
          tr.appendChild(U.el('td', {}, [UI.badge(label, cls)]));
          tr.appendChild(U.el('td', { text: String(l.attempts || 0) + ' / ' + String(l.maxAttempts || 0) }));
          tr.appendChild(U.el('td', { class: 'small', text: l.error || (l.httpStatus ? ('HTTP ' + l.httpStatus) : '—') }));
          tbody.appendChild(tr);
        });
        if (!shown.length) {
          tbody.appendChild(U.el('tr', {}, [U.el('td', { colspan: '5', class: 'muted small', text: '暂无推送日志。' })]));
        }
      }
      filter.addEventListener('change', renderRows);
      renderRows();
      return card;
    }

    function personalCard() {
      var pw = state.personal;
      var card = U.el('section', { class: 'card', style: { marginTop: '16px' } });
      var box = U.el('div', { class: 'card-body' });
      card.appendChild(box);
      box.appendChild(U.el('div', { class: 'strong', text: '个人提醒通道' }));
      box.appendChild(U.el('p', {
        class: 'small muted', style: { margin: '4px 0 10px' },
        text: '给单个员工产生的站内消息：审批结果、任务指派与审核、任务逾期、私信、日程提醒，以及管理员定向发送的系统通知。与上方公共推送独立配置、独立去重；群发通知与全员任务提醒不走这里。'
      }));

      var enabledSel = U.el('select', { class: 'select' });
      enabledSel.appendChild(U.el('option', { value: '1', text: '启用', selected: !!pw.enabled }));
      enabledSel.appendChild(U.el('option', { value: '0', text: '关闭', selected: !pw.enabled }));
      enabledSel.addEventListener('change', function () { pw.enabled = this.value === '1'; });

      var urlInput = U.el('input', { class: 'input', value: pw.url || '', placeholder: 'https://…（个人提醒专用 Webhook 地址）' });
      urlInput.addEventListener('input', function () { pw.url = String(this.value || '').trim(); });

      var retryInput = U.el('input', { class: 'input', type: 'number', min: '1', max: '5', value: pw.maxRetries || 3, style: { maxWidth: '96px' } });
      retryInput.addEventListener('input', function () { pw.maxRetries = Number(this.value) || 1; });

      var form = U.el('div', { class: 'form-grid two' });
      form.appendChild(U.el('div', { class: 'field' }, [
        U.el('span', { class: 'field-label', text: '启用开关' }), enabledSel
      ]));
      form.appendChild(U.el('div', { class: 'field' }, [
        U.el('span', { class: 'field-label', text: '最多尝试次数（含首次）' }), retryInput
      ]));
      box.appendChild(U.el('div', { class: 'field' }, [
        U.el('span', { class: 'field-label', text: '个人提醒 Webhook 地址' }), urlInput,
        U.el('div', { class: 'hint', text: '与公共推送互不影响；仅支持公网 http/https 地址。' })
      ]));
      box.appendChild(form);

      box.appendChild(U.el('h4', { class: 'form-section-title', text: '个人提醒事件' }));
      var eventBox = U.el('div');
      PERSONAL_EVENTS.forEach(function (e) {
        var chk = U.el('input', { type: 'checkbox' });
        chk.checked = !!pw.events[e[0]];
        chk.addEventListener('change', function () { pw.events[e[0]] = this.checked; });
        eventBox.appendChild(U.el('label', { class: 'small', style: { display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '400', marginTop: '6px' } }, [
          chk, U.el('span', { text: e[1] })
        ]));
      });
      box.appendChild(eventBox);
      box.appendChild(U.el('div', { class: 'hint', text: '推送只针对消息接收人，携带员工 ID、姓名、手机号、飞书工号与可选飞书 ID；至少保留一个事件。' }));

      box.appendChild(U.el('h4', { class: 'form-section-title', text: '个人提醒文案模板' }));
      box.appendChild(U.el('div', { class: 'hint', text: '留空使用系统默认文案；各事件独立，测试消息使用「测试」模板。' }));
      PERSONAL_TPLS.forEach(function (t) {
        var key = t[0];
        var wrap = U.el('div', { class: 'field', style: { marginTop: '10px' } });
        wrap.appendChild(U.el('span', { class: 'field-label', text: t[1] + ' · text 模板' }));
        var ta = U.el('textarea', { class: 'input', rows: '3', maxlength: '1000' });
        ta.value = pw.templates[key] || '';
        ta.addEventListener('input', function () { pw.templates[key] = this.value; });
        var pv = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '预览' });
        var out = U.el('pre', { class: 'formula-note', style: { display: 'none', whiteSpace: 'pre-wrap', marginTop: '6px' } });
        pv.addEventListener('click', function (e) {
          var b = e.currentTarget;
          out.style.display = 'block';
          out.textContent = '正在渲染…';
          UI.btnLoading(b, true, '预览中…');
          api.previewWebhookTemplate({ channel: 'personal', event: t[2], template: ta.value })
            .then(function (r) { out.textContent = (r && r.text) || '（空）'; })
            .catch(function (err) { out.textContent = '预览失败：' + err.message; })
            .then(function () { UI.btnLoading(b, false); });
        });
        wrap.appendChild(ta);
        wrap.appendChild(U.el('div', { class: 'inline-form', style: { marginTop: '6px' } }, [pv]));
        wrap.appendChild(out);
        box.appendChild(wrap);
      });

      var result = U.el('div', { class: 'formula-note', style: { marginTop: '12px' } });
      result.textContent = '「发送测试」会以当前账号为接收人投递一条测试消息，记录写入下方推送日志。';
      var saveBtn = U.el('button', { class: 'btn btn-primary', type: 'button', text: '保存个人提醒配置' });
      var testBtn = U.el('button', { class: 'btn btn-ghost', type: 'button', text: '发送测试（个人）' });

      saveBtn.addEventListener('click', function (e) {
        var btn = e.currentTarget;
        var anyEvent = PERSONAL_EVENTS.some(function (x) { return !!pw.events[x[0]]; });
        if (pw.enabled && !String(pw.url || '').trim()) { UI.toast('启用个人提醒前请填写 Webhook 地址', 'error'); return; }
        if (!anyEvent) { UI.toast('请至少选择一个个人提醒事件', 'error'); return; }
        var tooLong = PERSONAL_TPLS.some(function (t) { return String(pw.templates[t[0]] || '').length > 1000; });
        if (tooLong) { UI.toast('文案模板不能超过 1000 字', 'error'); return; }
        UI.btnLoading(btn, true, '保存中…');
        showSaveMsg('正在保存个人提醒配置…', true);
        api.saveSettings({ personalWebhook: pw }).then(function () {
          return api.getSettings().then(function (s) {
            UI.btnLoading(btn, false);
            state.settings = s || {};
            state.personal = normalizePersonal(state.settings);
            showSaveMsg('个人提醒配置已保存，并已回读服务器配置。', true);
            UI.toast('个人提醒配置已保存', 'success');
          });
        }).catch(function (err) {
          UI.btnLoading(btn, false);
          showSaveMsg('保存失败：' + (err.message || '未知错误'), false);
          UI.toast(err.message || '保存失败', 'error', 8000);
        });
      });

      testBtn.addEventListener('click', function (e) {
        var btn = e.currentTarget;
        var url = String(pw.url || '').trim();
        if (!url) { UI.toast('请先填写个人提醒 Webhook 地址', 'error'); return; }
        UI.btnLoading(btn, true, '发送中…');
        result.style.color = 'var(--ink-3)';
        result.textContent = '正在发送测试，最长等待 15 秒…';
        var timer = setTimeout(function () { timer = null; }, 0);
        clearTimeout(timer);
        var settled = false;
        var to = setTimeout(function () {
          if (settled) return;
          settled = true;
          UI.btnLoading(btn, false);
          result.style.color = 'var(--danger)';
          result.textContent = '测试超时：15 秒内未收到服务器响应。';
        }, 15000);
        api.testPersonalWebhook({ url: url }).then(function (r) {
          if (settled) return;
          settled = true;
          clearTimeout(to);
          UI.btnLoading(btn, false);
          if (r.simulated) {
            result.style.color = 'var(--ink-3)';
            result.textContent = '静态演示版：已记录模拟个人提醒日志，未发起真实 HTTP 请求。';
          } else if (r.ok) {
            result.style.color = 'var(--success)';
            result.textContent = '测试成功：接收人 ' + (r.recipientName || '当前账号') + ' · HTTP ' + r.httpStatus + ' · 用时 ' + r.elapsedMs + 'ms';
          } else {
            result.style.color = 'var(--danger)';
            result.textContent = '测试失败：' + (r.error || ('HTTP ' + r.httpStatus));
          }
        }).catch(function (err) {
          if (settled) return;
          settled = true;
          clearTimeout(to);
          UI.btnLoading(btn, false);
          result.style.color = 'var(--danger)';
          result.textContent = '测试失败：' + (err.message || '未知错误');
        });
      });

      box.appendChild(U.el('div', { class: 'inline-form', style: { marginTop: '12px' } }, [saveBtn, testBtn]));
      box.appendChild(result);
      return card;
    }

    function typeCard(t) {
      var cfg = state.types[t.key];
      var card = U.el('section', { class: 'card', style: { marginBottom: '12px' } });
      var box = U.el('div', { class: 'card-body' });
      card.appendChild(box);

      box.appendChild(U.el('div', { class: 'flex-between', style: { alignItems: 'center', gap: '10px' } }, [
        U.el('div', {}, [
          U.el('div', { class: 'strong', text: t.label }),
          U.el('div', { class: 'small muted', style: { marginTop: '2px' }, text: t.desc })
        ])
      ]));

      var grid = U.el('div', { class: 'form-grid two', style: { marginTop: '10px' } });

      var enabledSel = U.el('select', { class: 'select' });
      enabledSel.appendChild(U.el('option', { value: '1', text: '启用', selected: !!cfg.enabled }));
      enabledSel.appendChild(U.el('option', { value: '0', text: '停用', selected: !cfg.enabled }));
      enabledSel.addEventListener('change', function () { cfg.enabled = this.value === '1'; });
      grid.appendChild(U.el('div', { class: 'field' }, [
        U.el('span', { class: 'field-label', text: '开关' }), enabledSel
      ]));

      var targetSel = U.el('select', { class: 'select' });
      targetSel.appendChild(U.el('option', { value: 'group', text: '群机器人 / 自动化 Webhook', selected: cfg.targetType !== 'bitable' }));
      targetSel.appendChild(U.el('option', { value: 'bitable', text: '多维表格自动化（预留）', selected: cfg.targetType === 'bitable' }));
      targetSel.addEventListener('change', function () { cfg.targetType = this.value; });
      grid.appendChild(U.el('div', { class: 'field' }, [
        U.el('span', { class: 'field-label', text: '目标形式' }), targetSel,
        U.el('div', { class: 'hint', text: '目标形式先留配置位；当前统一按 Webhook 地址投递。' })
      ]));

      var urlInput = U.el('input', { class: 'input', value: cfg.webhookUrl || '', placeholder: 'https://…（该类型的 Webhook 地址）' });
      urlInput.addEventListener('input', function () { cfg.webhookUrl = this.value; });
      grid.appendChild(U.el('div', { class: 'field' }, [
        U.el('span', { class: 'field-label', text: 'Webhook 地址' }), urlInput,
        U.el('div', { class: 'hint', text: '仅支持公网 http/https；每种类型可指向不同的群或自动化。' })
      ]));

      if (t.group === 'ops') {
        var startInput = U.el('input', { class: 'input', type: 'time', value: cfg.windowStart || '09:00' });
        startInput.addEventListener('input', function () { cfg.windowStart = this.value; });
        grid.appendChild(U.el('div', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: '推送开始时间' }), startInput,
          U.el('div', { class: 'hint', text: '每天只在该时间窗内生成并发送提醒。' })
        ]));
        var endInput = U.el('input', { class: 'input', type: 'time', value: cfg.windowEnd || '21:00' });
        endInput.addEventListener('input', function () { cfg.windowEnd = this.value; });
        grid.appendChild(U.el('div', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: '推送结束时间' }), endInput,
          U.el('div', { class: 'hint', text: '支持跨夜；开始与结束相同表示全天。' })
        ]));
      } else {
        var hourSel = U.el('select', { class: 'select' });
        hourSel.appendChild(U.el('option', { value: '', text: '不限（按事件触发）', selected: cfg.pushHour === '' }));
        for (var h = 0; h < 24; h++) {
          var hh = ('0' + h).slice(-2);
          hourSel.appendChild(U.el('option', { value: String(h), text: hh + ':00', selected: String(cfg.pushHour) === String(h) }));
        }
        hourSel.addEventListener('change', function () { cfg.pushHour = this.value; });
        grid.appendChild(U.el('div', { class: 'field' }, [
          U.el('span', { class: 'field-label', text: '推送时间' }), hourSel,
          U.el('div', { class: 'hint', text: '用于定时类推送；即时类（如通知发布）建议保持不限。' })
        ]));
      }
      box.appendChild(grid);

      box.appendChild(U.el('div', { class: 'field', style: { marginTop: '10px' } }, [
        U.el('span', { class: 'field-label', text: '推送文案' })
      ]));
      var ta = U.el('textarea', { class: 'input', rows: '4', placeholder: '留空使用系统默认文案；支持换行与 {占位符}。' });
      ta.value = cfg.template || '';
      ta.addEventListener('input', function () { cfg.template = this.value; });
      box.appendChild(ta);

      var chipWrap = U.el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' } });
      t.placeholders.forEach(function (k) {
        var chip = U.el('button', {
          class: 'btn btn-ghost btn-sm', type: 'button',
          title: (PLACEHOLDER_LABELS[k] || k) + '（点击插入）',
          text: '{' + k + '}'
        });
        chip.addEventListener('click', function () { insertAtCursor(ta, '{' + k + '}'); });
        chipWrap.appendChild(chip);
      });
      box.appendChild(chipWrap);
      box.appendChild(U.el('div', { class: 'hint', text: '可用占位符：' + t.placeholders.map(function (k) { return '{' + k + '} ' + (PLACEHOLDER_LABELS[k] || ''); }).join('；') }));

      var out = U.el('pre', {
        class: 'formula-note', style: { display: 'none', whiteSpace: 'pre-wrap', marginTop: '8px' }
      });
      var previewBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '预览' });
      var testBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: '发送测试' });
      var saveBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '保存本类型' });

      previewBtn.addEventListener('click', function (e) {
        var btn = e.currentTarget;
        out.style.display = 'block';
        out.textContent = '正在渲染…';
        UI.btnLoading(btn, true, '预览中…');
        api.feishuPushPreview({ type: t.key, template: cfg.template }).then(function (r) {
          out.textContent = (r && r.text) || '（空）';
        }).catch(function (err) {
          out.textContent = '预览失败：' + err.message;
        }).then(function () { UI.btnLoading(btn, false); });
      });

      testBtn.addEventListener('click', function (e) {
        var btn = e.currentTarget;
        var url = String(cfg.webhookUrl || '').trim();
        if (!url) { UI.toast('请先填写该类型的 Webhook 地址', 'error'); return; }
        out.style.display = 'block';
        out.textContent = '正在发送测试，最长等待 15 秒…';
        UI.btnLoading(btn, true, '发送中…');
        api.feishuPushTest({ type: t.key, url: url, template: cfg.template }).then(function (r) {
          UI.btnLoading(btn, false);
          if (r.ok) {
            out.textContent = '测试成功：HTTP ' + r.httpStatus + ' · 用时 ' + r.elapsedMs + 'ms' + (r.response ? '\n返回：' + r.response : '');
            UI.toast('测试消息已发送', 'success');
          } else {
            out.textContent = '测试失败：' + (r.error || ('HTTP ' + r.httpStatus)) + (r.response ? '\n返回：' + r.response : '');
            UI.toast('测试失败：' + (r.error || '请检查地址'), 'error', 6000);
          }
        }).catch(function (err) {
          UI.btnLoading(btn, false);
          out.textContent = '测试失败：' + err.message;
          UI.toast(err.message, 'error', 6000);
        });
      });

      saveBtn.addEventListener('click', function (e) { save(e.currentTarget, t.key); });

      box.appendChild(U.el('div', { class: 'inline-form', style: { marginTop: '10px' } }, [previewBtn, testBtn, saveBtn]));
      box.appendChild(out);
      return card;
    }
  };
})();
