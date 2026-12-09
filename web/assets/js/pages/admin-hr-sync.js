/* 管理端 — HR 平台排班 / 考勤日报同步配置（仅店长/超级管理员） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['admin-hr-sync'] = function () {
    var content = U.el('div');
    var head = U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '从塔斯汀 HR 平台同步门店排班与门店考勤日报。登录由你在浏览器中手动完成（含滑块验证码），系统只保存登录 Cookie，并且只调用排班、考勤日报、统计进度三个只读接口，不会触发统计、导出或任何写操作。' }),
      U.el('div', { class: 'page-actions' }, [])
    ]);
    var refreshBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: UI.icon('refresh', 15) + '<span>刷新</span>', onclick: function () { load(); } });
    head.querySelector('.page-actions').appendChild(refreshBtn);
    content.appendChild(head);
    var body = U.el('div');
    content.appendChild(body);
    Layout.adminShell({ title: 'HR 同步', active: 'admin-hr-sync' }, content);

    load();

    function load() {
      body.innerHTML = '';
      body.appendChild(U.el('div', { class: 'card-body' }, [UI.skeleton(4)]));
      api.hrSyncConfig().then(function (res) {
        body.innerHTML = '';
        render(res || {});
      }).catch(function (e) {
        body.innerHTML = '';
        body.appendChild(UI.errorState({ message: e.message, onRetry: load }));
      });
    }

    function render(res) {
      var cfg = res.config || {};
      var states = res.states || [];
      var logs = res.logs || [];
      var pending = res.pendingDays || [];

      if (!cfg.ready) {
        body.appendChild(card('需要先执行数据库迁移', [
          U.el('p', { text: 'HR 同步的数据表尚未创建或未升级。请在数据库中依次执行：' }),
          U.el('pre', { class: 'small', style: { background: 'var(--card-2)', padding: '10px', borderRadius: '8px', overflow: 'auto' }, text: 'web/migrations/20261225_hr_schedule_attendance.sql\nweb/migrations/20261226_hr_sync_keepalive_webhook.sql' }),
          U.el('p', { class: 'muted small', text: '执行完成后点击右上角「刷新」。新安装站点直接使用更新后的 schema.sql 即可。' })
        ]));
        return;
      }

      body.appendChild(statusCard(cfg));
      body.appendChild(configForm(cfg));
      body.appendChild(cookieCard(cfg));
      body.appendChild(keepaliveCard(cfg));
      body.appendChild(notifyCard(cfg));
      body.appendChild(manualCard(cfg));
      body.appendChild(pendingCard(pending));
      body.appendChild(statesCard(states));
      body.appendChild(logsCard(logs));
      body.appendChild(scheduleCard(cfg));
    }

    function statusCard(cfg) {
      var sched = cfg.scheduleState || {};
      var att = cfg.attendanceState || {};
      var ka = cfg.keepaliveState || {};
      var items = [
        ['同步开关', cfg.enabled ? '已启用' : '未启用', cfg.enabled ? 'success' : 'muted'],
        ['登录 Cookie', cfg.hasCookie ? ('已保存（' + (cfg.cookieLength || 0) + ' 字符）') : '未配置', cfg.hasCookie ? 'success' : 'danger'],
        ['登录保活', cfg.keepaliveEnabled ? (ka.lastSuccessAt ? U.fmtTime(ka.lastSuccessAt) : '待运行') : '未启用', cfg.keepaliveEnabled && ka.lastSuccessAt ? 'success' : 'muted'],
        ['排班最近成功', sched.lastSuccessAt ? U.fmtTime(sched.lastSuccessAt) : '暂无', sched.lastSuccessAt ? 'success' : 'muted'],
        ['考勤最近成功', att.lastSuccessAt ? U.fmtTime(att.lastSuccessAt) : '暂无', att.lastSuccessAt ? 'success' : 'muted']
      ];
      var grid = U.el('div', { class: 'stat-grid', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' } });
      items.forEach(function (it) {
        grid.appendChild(U.el('div', { class: 'stat-card' }, [
          U.el('div', { class: 'stat-label', text: it[0] }),
          U.el('div', { style: { margin: '8px 0 4px' } }, [UI.badge(it[1], it[2])]),
          U.el('div', { class: 'stat-sub', text: it[0] === '登录 Cookie' && cfg.cookieUpdatedAt ? ('保存于 ' + U.fmtTime(cfg.cookieUpdatedAt)) : (it[0] === '登录保活' ? ((ka.lastError || ka.lastDetail) || '') : '') })
        ]));
      });

      var b = U.el('div', { class: 'card-body' });
      b.appendChild(grid);
      b.appendChild(U.el('p', { class: 'small muted', text: '组织：' + (cfg.orgAlias || '—') + ' · 组织树编码：' + (cfg.treeCode || '—') }));
      if (cfg.lastCookieError) {
        b.appendChild(U.el('p', { class: 'badge badge-danger', style: { display: 'inline-block', marginTop: '10px', whiteSpace: 'normal', lineHeight: '1.6' }, text: '最近连接错误：' + cfg.lastCookieError }));
        b.appendChild(U.el('p', { class: 'small', style: { color: 'var(--danger)', margin: '8px 0 0' }, text: '请按下方「Cookie 获取步骤」重新复制浏览器 Cookie，粘贴后保存并点击「测试连接」。' }));
      }
      return card('当前状态', [b]);
    }

    function configForm(cfg) {
      var form = U.el('div', { class: 'form-grid two' });
      var enabledInput = U.el('input', { type: 'checkbox', checked: !!cfg.enabled });
      var enabledWrap = U.el('label', { class: 'switch', style: { marginTop: '6px' } }, [enabledInput, U.el('span', { text: '启用定时同步' })]);

      var baseUrl = input('text', cfg.baseUrl || 'https://hr.tastien-external.com');
      var treeCode = input('text', cfg.treeCode || '');
      var struId = input('text', cfg.struId || '');
      var belongUnit = input('text', cfg.belongUnitStruId || '');
      var orgAlias = input('text', cfg.orgAlias || '');
      var rootId = input('text', cfg.rootId || 'tst');
      var orgTypeCode = input('text', cfg.orgTypeCode || '49');
      var scheduleInterval = input('number', cfg.scheduleIntervalSec || 600);
      var attendanceInterval = input('number', cfg.attendanceIntervalSec || 1800);
      var scheduleBack = input('number', cfg.scheduleLookbackDays === undefined ? 1 : cfg.scheduleLookbackDays);
      var scheduleAhead = input('number', cfg.scheduleAheadDays === undefined ? 7 : cfg.scheduleAheadDays);
      var attendanceBack = input('number', cfg.attendanceLookbackDays || 3);
      var schedulePageSize = input('number', cfg.schedulePageSize || 500);
      var attendancePageSize = input('number', cfg.attendancePageSize || 100);
      var maxPages = input('number', cfg.maxPages || 20);
      var retryTimes = input('number', cfg.retryTimes === undefined ? 2 : cfg.retryTimes);
      var timeout = input('number', cfg.httpTimeoutSec || 20);

      var fields = [
        ['启用状态', enabledWrap, '关闭后定时任务不会拉取；手动「立即同步」不受影响'],
        ['HR 平台地址', baseUrl, '只填写域名，必须是 https://hr.tastien-external.com'],
        ['组织树编码 treeCode', treeCode, '门店排班/考勤日报接口用 treeCode 定位门店'],
        ['门店 struId', struId, '可留空；填错时排班 deptStruId 可能查不到数据'],
        ['所属单位 struId', belongUnit, '可留空，仅记录'],
        ['组织别名 orgAlias', orgAlias, '用于页面展示与日志'],
        ['根组织 rootId', rootId, '默认 tst'],
        ['组织类型 orgTypeCode', orgTypeCode, '默认 49（门店）'],
        ['排班同步间隔（秒）', scheduleInterval, '建议 600，范围 60–86400'],
        ['考勤日报同步间隔（秒）', attendanceInterval, '建议 1800，范围 60–86400'],
        ['排班向前回补天数', scheduleBack, '0–31'],
        ['排班向后预取天数', scheduleAhead, '0–31'],
        ['考勤回补天数（含当天）', attendanceBack, '1–31；「统计中」的日期会在下次自动补拉'],
        ['排班每页条数', schedulePageSize, '10–500'],
        ['考勤每页条数', attendancePageSize, '10–500'],
        ['单任务最大翻页数', maxPages, '1–100，防止异常分页'],
        ['失败重试次数', retryTimes, '0–5；仅对网络/5xx 重试，Cookie 失效不重试'],
        ['请求超时（秒）', timeout, '5–120']
      ];
      fields.forEach(function (f) { form.appendChild(field(f[0], f[1], f[2])); });

      var actions = U.el('div', { class: 'toolbar', style: { marginTop: '8px' } });
      var saveBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', html: UI.icon('check', 15) + '<span>保存配置</span>' });
      saveBtn.addEventListener('click', function () {
        var payload = {
          enabled: enabledInput.checked,
          base_url: baseUrl.value.trim(),
          tree_code: treeCode.value.trim(),
          stru_id: struId.value.trim(),
          belong_unit_stru_id: belongUnit.value.trim(),
          org_alias: orgAlias.value.trim(),
          root_id: rootId.value.trim(),
          org_type_code: orgTypeCode.value.trim(),
          schedule_interval_sec: numberOr(scheduleInterval.value, 600),
          attendance_interval_sec: numberOr(attendanceInterval.value, 1800),
          schedule_lookback_days: numberOr(scheduleBack.value, 1),
          schedule_ahead_days: numberOr(scheduleAhead.value, 7),
          attendance_lookback_days: numberOr(attendanceBack.value, 3),
          schedule_page_size: numberOr(schedulePageSize.value, 500),
          attendance_page_size: numberOr(attendancePageSize.value, 100),
          max_pages: numberOr(maxPages.value, 20),
          retry_times: numberOr(retryTimes.value, 2),
          http_timeout_sec: numberOr(timeout.value, 20)
        };
        var cookie = cookieInputValue();
        if (cookie) payload.cookie = cookie;

        UI.btnLoading(saveBtn, true, '保存中…');
        api.hrSyncSave({ config: payload }).then(function (r) {
          UI.btnLoading(saveBtn, false);
          var probe = r.probe || {};
          if (probe.ok) UI.toast('配置已保存，连接正常', 'success', 4200);
          else UI.toast('配置已保存，但连接未通过：' + (probe.message || '请点击测试连接'), 'error', 6000);
          load();
        }).catch(function (e) {
          UI.btnLoading(saveBtn, false);
          UI.toast(e.message, 'error', 6000);
        });
      });
      actions.appendChild(saveBtn);
      return card('同步配置', [form, actions]);
    }

    function cookieCard(cfg) {
      var wrap = U.el('div');
      var ta = U.el('textarea', {
        class: 'input', rows: '4',
        placeholder: cfg.hasCookie ? '已保存 Cookie；如需更新，请粘贴新的 Cookie 值（留空表示不修改）' : '粘贴浏览器 Network → 任一 RedseaPlatform 请求中的 Cookie 请求头值',
        style: { width: '100%', minHeight: '96px', fontFamily: 'monospace', fontSize: '12px', lineHeight: '1.5', boxSizing: 'border-box' }
      });
      ta.id = 'hr-cookie-input';
      wrap.appendChild(ta);

      var actions = U.el('div', { class: 'toolbar', style: { marginTop: '8px' } });
      var testBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: UI.icon('check', 15) + '<span>测试连接</span>' });
      testBtn.addEventListener('click', function () {
        var params = {};
        var cookie = cookieInputValue();
        if (cookie) params.cookie = cookie;
        UI.btnLoading(testBtn, true, '连接中…');
        api.hrSyncTest(params).then(function (r) {
          UI.btnLoading(testBtn, false);
          UI.toast('连接成功：' + (r.orgAlias || '') + '，今日排班 ' + (r.scheduleTotal || 0) + ' 条，统计待处理 ' + (r.pendingStats || 0) + ' 条', 'success', 5200);
        }).catch(function (e) {
          UI.btnLoading(testBtn, false);
          UI.toast('连接失败：' + e.message, 'error', 7000);
        });
      });
      actions.appendChild(testBtn);
      wrap.appendChild(actions);

      var steps = U.el('ol', { class: 'small', style: { margin: '14px 0 0', paddingLeft: '20px', lineHeight: '1.9' } });
      [
        '用 Chrome / Edge 打开 https://hr.tastien-external.com/，用你的账号密码登录，并手动完成滑块拼图验证码（系统不会自动破解）。',
        '登录后进入「门店排班」或「门店考勤日报」任一页面。',
        '按 F12 打开开发者工具 → Network（网络）→ 刷新页面或切换日期/翻页。',
        '在请求列表筛选 redmagicapi，点击任一 getExecutePageResult.mc / getExecuteResult.mc 请求。',
        '在 Headers → Request Headers 中找到 Cookie，复制整行的值（不要复制“Cookie:”前缀也可以，系统会自动清理）。',
        '回到本页粘贴到上方输入框 → 点击「保存配置」→ 再点击「测试连接」。'
      ].forEach(function (t) { steps.appendChild(U.el('li', { text: t })); });
      wrap.appendChild(steps);
      wrap.appendChild(U.el('p', { class: 'small muted', style: { marginTop: '8px' }, text: 'Cookie 含登录态，属于敏感信息：系统使用 AES-256-GCM 加密后存库，页面不会回显完整 Cookie。浏览器退出登录或长时间未访问后 Cookie 会失效，按同样步骤重新获取即可。' }));
      return card('登录 Cookie', [wrap]);
    }

    function keepaliveCard(cfg) {
      var state = cfg.keepaliveState || {};
      var enabled = U.el('input', { type: 'checkbox', checked: cfg.keepaliveEnabled !== false });
      var enabledWrap = U.el('label', { class: 'switch', style: { marginTop: '6px' } }, [enabled, U.el('span', { text: '启用登录保活' })]);
      var interval = input('number', cfg.keepaliveIntervalSec || 300);

      var form = U.el('div', { class: 'form-grid two' }, [
        field('登录保活', enabledWrap, '已确认 HR 服务端为滑动续期：每次只读请求会刷新登录态时间戳'),
        field('保活间隔（秒）', interval, '建议 300（5 分钟）；范围 60–3600，需小于服务端空闲超时')
      ]);

      var actions = U.el('div', { class: 'toolbar', style: { marginTop: '8px' } });
      var saveBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', html: UI.icon('check', 15) + '<span>保存保活设置</span>' });
      saveBtn.addEventListener('click', function () {
        UI.btnLoading(saveBtn, true, '保存中…');
        api.hrSyncSave({ config: {
          keepalive_enabled: enabled.checked,
          keepalive_interval_sec: numberOr(interval.value, 300)
        } }).then(function () {
          UI.btnLoading(saveBtn, false);
          UI.toast('保活设置已保存', 'success');
          load();
        }).catch(function (e) {
          UI.btnLoading(saveBtn, false);
          UI.toast(e.message, 'error', 6000);
        });
      });
      var pingBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: UI.icon('refresh', 15) + '<span>立即续期</span>' });
      pingBtn.addEventListener('click', function () {
        UI.btnLoading(pingBtn, true, '续期中…');
        api.hrSyncRun({ task: 'keepalive' }).then(function (r) {
          UI.btnLoading(pingBtn, false);
          UI.toast(formatRunResult(r), r.ok ? 'success' : 'error', 6000);
          load();
        }).catch(function (e) {
          UI.btnLoading(pingBtn, false);
          UI.toast('续期失败：' + e.message, 'error', 6000);
        });
      });
      actions.appendChild(saveBtn);
      actions.appendChild(pingBtn);

      var note = U.el('p', { class: 'small muted', style: { margin: '10px 0 0', lineHeight: '1.7' }, text: '结论：HR 登录 Cookie（JSESSIONID）是会话 Cookie，服务端按最后访问时间滑动续期。抓包观察到每次请求 SERVERID 的时间戳都会前移，未发现固定 Expires/Max-Age；按 Java 会话常见默认约 30 分钟无请求会断。保活每 5 分钟发一次只读排班查询，可稳定延续登录态。' });
      var status = U.el('p', { class: 'small', style: { margin: '8px 0 0' }, text: state.lastSuccessAt ? ('最近续期：' + U.fmtTime(state.lastSuccessAt) + (state.lastDetail ? '（' + state.lastDetail + '）' : '')) : '尚未执行过保活。' });
      return card('登录保活', [form, actions, status, note]);
    }

    function notifyCard(cfg) {
      var type = U.el('select', { class: 'input' }, [
        U.el('option', { value: 'none', text: '不通知' }),
        U.el('option', { value: 'wecom', text: '企业微信机器人' }),
        U.el('option', { value: 'feishu', text: '飞书机器人' })
      ]);
      type.value = cfg.webhookType || 'none';
      var url = input('text', '');
      url.placeholder = cfg.hasWebhook ? ('已保存（' + (cfg.webhookHost || 'webhook') + '），留空不修改') : 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=... 或飞书机器人地址';
      url.style.width = '100%';

      var form = U.el('div', { class: 'form-grid two' }, [
        field('通知方式', type, '支持企业微信机器人、飞书自定义机器人'),
        field('Webhook 地址', url, '加密存库；页面不回显完整地址。修改后需重新发送测试通知')
      ]);

      var actions = U.el('div', { class: 'toolbar', style: { marginTop: '8px' } });
      var saveBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', html: UI.icon('check', 15) + '<span>保存通知设置</span>' });
      saveBtn.addEventListener('click', function () {
        var payload = { webhook_type: type.value };
        if (url.value.trim() !== '') payload.webhook_url = url.value.trim();
        UI.btnLoading(saveBtn, true, '保存中…');
        api.hrSyncSave({ config: payload }).then(function () {
          UI.btnLoading(saveBtn, false);
          UI.toast('通知设置已保存', 'success');
          load();
        }).catch(function (e) {
          UI.btnLoading(saveBtn, false);
          UI.toast(e.message, 'error', 6000);
        });
      });
      var testBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: UI.icon('check', 15) + '<span>发送测试通知</span>' });
      testBtn.addEventListener('click', function () {
        UI.btnLoading(testBtn, true, '发送中…');
        api.hrSyncTestWebhook({}).then(function (r) {
          UI.btnLoading(testBtn, false);
          UI.toast(r.message || '测试通知已发送', 'success', 5200);
        }).catch(function (e) {
          UI.btnLoading(testBtn, false);
          UI.toast('测试失败：' + e.message, 'error', 7000);
        });
      });
      actions.appendChild(saveBtn);
      actions.appendChild(testBtn);

      var stateText = '失效通知：同一天只发一次；Cookie 恢复后自动补发一条恢复通知。';
      if (cfg.lastInvalidNoticeDay) stateText += ' 最近失效通知日期：' + cfg.lastInvalidNoticeDay + '。';
      if (cfg.noticeState === 'invalid') stateText += ' 当前状态：等待恢复。';
      else if (cfg.noticeState === 'recovered') stateText += ' 当前状态：已恢复。';
      if (cfg.webhookLastError) stateText += ' 最近通知错误：' + cfg.webhookLastError;
      return card('Cookie 失效通知', [
        form,
        actions,
        U.el('p', { class: 'small muted', style: { margin: '10px 0 0', lineHeight: '1.7' }, text: stateText })
      ]);
    }

    function manualCard() {
      var today = U.today();
      var begin = U.el('input', { class: 'input', type: 'date', value: shiftDate(today, -1) });
      var end = U.el('input', { class: 'input', type: 'date', value: shiftDate(today, 7) });
      var day = U.el('input', { class: 'input', type: 'date', value: today });

      var wrap = U.el('div', { class: 'form-grid two' });
      wrap.appendChild(field('排班开始日期', begin, '手动拉取指定日期范围的排班'));
      wrap.appendChild(field('排班结束日期', end, '最多 62 天'));
      wrap.appendChild(field('考勤日期', day, '手动拉取某一天的考勤日报'));

      var actions = U.el('div', { class: 'toolbar', style: { marginTop: '8px' } });
      [['schedule', '立即同步排班'], ['attendance', '立即同步考勤'], ['all', '全部立即同步']].forEach(function (o) {
        var btn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: o[1] });
        btn.addEventListener('click', function () {
          var params = { task: o[0] };
          if (o[0] === 'schedule') { params.beginDate = begin.value; params.endDate = end.value; }
          if (o[0] === 'attendance') { params.day = day.value; }
          UI.btnLoading(btn, true, '同步中…');
          api.hrSyncRun(params).then(function (r) {
            UI.btnLoading(btn, false);
            UI.toast(formatRunResult(r), r.ok ? 'success' : 'error', 7000);
            load();
          }).catch(function (e) {
            UI.btnLoading(btn, false);
            UI.toast('同步失败：' + e.message, 'error', 7000);
          });
        });
        actions.appendChild(btn);
      });
      wrap.appendChild(actions);
      return card('手动同步', [wrap]);
    }

    function pendingCard(pending) {
      var table = U.el('table', { class: 'data-table' });
      table.innerHTML = '<thead><tr><th>日期</th><th>原因</th><th>尝试次数</th><th>首次发现</th><th>最近检查</th></tr></thead>';
      var tbody = U.el('tbody');
      pending.forEach(function (p) {
        var tr = U.el('tr');
        tr.appendChild(U.el('td', { class: 'mono', text: p.workDay }));
        tr.appendChild(U.el('td', { class: 'small', text: p.reason || '统计处理中' }));
        tr.appendChild(U.el('td', { text: String(p.attempts || 0) }));
        tr.appendChild(U.el('td', { class: 'small', text: U.fmtTime(p.firstSeenAt) || '—' }));
        tr.appendChild(U.el('td', { class: 'small', text: U.fmtTime(p.lastSeenAt) || '—' }));
        tbody.appendChild(tr);
      });
      if (!pending.length) {
        tbody.appendChild(U.el('tr', {}, [U.el('td', { colspan: '5', class: 'muted small', text: '没有等待补拉的日期。' })]));
      }
      table.appendChild(tbody);
      return card('统计中 / 待补拉日期', [
        U.el('p', { class: 'small muted', style: { margin: '0 0 8px' }, text: '考勤日报由 HR 平台异步统计。遇到「处理中」时系统会跳过该日期并记录在这里，待统计完成后的下一次定时任务会自动补拉。' }),
        U.el('div', { class: 'table-wrap' }, [table])
      ]);
    }

    function statesCard(states) {
      var table = U.el('table', { class: 'data-table' });
      table.innerHTML = '<thead><tr><th>任务</th><th>最近开始</th><th>最近成功</th><th>拉取</th><th>新增</th><th>更新</th><th>跳过</th><th>耗时</th><th>错误/范围</th></tr></thead>';
      var tbody = U.el('tbody');
      states.forEach(function (s) {
        var tr = U.el('tr');
        tr.appendChild(U.el('td', { text: taskName(s.task) }));
        tr.appendChild(U.el('td', { class: 'small', text: U.fmtTime(s.lastStartedAt) || '—' }));
        tr.appendChild(U.el('td', { class: 'small', text: U.fmtTime(s.lastSuccessAt) || '—' }));
        tr.appendChild(U.el('td', { text: String(s.lastFetched || 0) }));
        tr.appendChild(U.el('td', { text: String(s.lastInserted || 0) }));
        tr.appendChild(U.el('td', { text: String(s.lastUpdated || 0) }));
        tr.appendChild(U.el('td', { text: String(s.lastSkipped || 0) }));
        tr.appendChild(U.el('td', { text: (s.lastDurationMs || 0) + ' ms' }));
        tr.appendChild(U.el('td', { class: 'small', text: s.lastError || s.lastDetail || '—' }));
        tbody.appendChild(tr);
      });
      if (!states.length) {
        tbody.appendChild(U.el('tr', {}, [U.el('td', { colspan: '9', class: 'muted small', text: '暂无同步记录，保存 Cookie 后点击「立即同步」测试。' })]));
      }
      table.appendChild(tbody);
      return card('同步状态', [U.el('div', { class: 'table-wrap' }, [table])]);
    }

    function logsCard(logs) {
      var table = U.el('table', { class: 'data-table' });
      table.innerHTML = '<thead><tr><th>时间</th><th>任务</th><th>结果</th><th>拉取</th><th>新增</th><th>更新</th><th>跳过</th><th>耗时</th><th>消息</th></tr></thead>';
      var tbody = U.el('tbody');
      logs.forEach(function (l) {
        var tr = U.el('tr');
        tr.appendChild(U.el('td', { class: 'small', text: U.fmtTime(l.createdAt) || '—' }));
        tr.appendChild(U.el('td', { text: taskName(l.task) }));
        tr.appendChild(U.el('td', {}, [UI.badge(l.ok ? '成功' : '失败', l.ok ? 'success' : 'danger')]));
        tr.appendChild(U.el('td', { text: String(l.fetched || 0) }));
        tr.appendChild(U.el('td', { text: String(l.inserted || 0) }));
        tr.appendChild(U.el('td', { text: String(l.updated || 0) }));
        tr.appendChild(U.el('td', { text: String(l.skipped || 0) }));
        tr.appendChild(U.el('td', { text: (l.durationMs || 0) + ' ms' }));
        tr.appendChild(U.el('td', { class: 'small', text: l.message || '—' }));
        tbody.appendChild(tr);
      });
      if (!logs.length) {
        tbody.appendChild(U.el('tr', {}, [U.el('td', { colspan: '9', class: 'muted small', text: '暂无同步日志。' })]));
      }
      table.appendChild(tbody);
      return card('最近同步日志', [U.el('div', { class: 'table-wrap' }, [table])]);
    }

    function scheduleCard(cfg) {
      var rows = [
        kv('HTTP 循环（宝塔每分钟任务）', cfg.entryUrl + '?token=' + encodeURIComponent(cfg.syncToken || '') + '&mode=loop&seconds=55'),
        kv('HTTP 单次', cfg.entryUrl + '?token=' + encodeURIComponent(cfg.syncToken || '') + '&mode=tick'),
        kv('CLI 常驻循环', cfg.cliCommand || ''),
        kv('说明', 'HTTP 循环脚本内部运行 55 秒，按上方排班/考勤间隔判断是否到期；宝塔计划任务选择「访问 URL」并设为每分钟一次即可。')
      ];
      var note = U.el('p', { class: 'muted small', text: 'Token 相当于定时入口密码，请勿发到公开群或写入前端代码。修改 config.php 的 sync_token 后需要同步更新计划任务 URL。' });
      return card('定时任务', rows.concat([note]));
    }

    function cookieInputValue() {
      var el = document.getElementById('hr-cookie-input');
      return el ? String(el.value || '').trim() : '';
    }

    function formatRunResult(r) {
      if (!r) return '同步完成';
      if (r.skipped) return '已跳过：' + (r.reason || '未到间隔');
      if (r.error) return '同步失败：' + (r.message || r.error);
      var parts = [];
      Object.keys(r.tasks || {}).forEach(function (k) {
        var t = r.tasks[k] || {};
        if (t.skipped === true) { parts.push(taskName(k) + '跳过'); return; }
        if (t.skippedTask) { parts.push(taskName(k) + '跳过'); return; }
        var line = taskName(k) + '：拉取 ' + (t.fetched || 0) + '，新增 ' + (t.inserted || 0) + '，更新 ' + (t.updated || 0);
        if (t.skipped) line += '，跳过日期 ' + (t.skipped || 0);
        if (t.errors && t.errors.length) line += '，错误：' + t.errors[0];
        parts.push(line);
      });
      return parts.join('；') || '同步完成';
    }

    function taskName(task) {
      if (task === 'schedule') return '排班';
      if (task === 'attendance') return '考勤日报';
      if (task === 'keepalive') return '登录保活';
      return task || '—';
    }

    function input(type, value) {
      return U.el('input', { class: 'input', type: type, value: value === undefined || value === null ? '' : String(value) });
    }

    function numberOr(v, d) {
      var n = parseInt(v, 10);
      return isNaN(n) ? d : n;
    }

    function shiftDate(date, days) {
      var d = U.parseDate(date) || new Date();
      d.setDate(d.getDate() + days);
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    }

    function pad(n) { return n < 10 ? '0' + n : '' + n; }

    function field(label, control, hint) {
      var f = U.el('div', { class: 'field' }, [U.el('label', { class: 'field-label', text: label }), control]);
      if (hint) f.appendChild(U.el('p', { class: 'muted small', style: { margin: '4px 0 0' }, text: hint }));
      return f;
    }

    function kv(label, value) {
      return U.el('div', { class: 'info-row' }, [
        U.el('span', { class: 'info-label', text: label }),
        U.el('span', { class: 'info-value small', style: { wordBreak: 'break-all' }, text: value || '—' })
      ]);
    }

    function card(title, children) {
      var c = U.el('div', { class: 'card', style: { marginBottom: '14px' } });
      c.appendChild(U.el('div', { class: 'card-head' }, [U.el('h3', { class: 'card-title', text: title })]));
      var b = U.el('div', { class: 'card-body' });
      children.forEach(function (x) { if (x) b.appendChild(x); });
      c.appendChild(b);
      return c;
    }
  };
})();
