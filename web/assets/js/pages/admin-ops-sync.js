/* 管理端 — 运营通配置（仅超管） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['admin-ops-sync'] = function () {
    var content = U.el('div');
    var head = U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '配置塔塔运营通登录账号与只读同步策略。账号密码使用 AES-256-GCM 加密存库，页面不回显；环境变量存在时优先于页面配置。同步只调用运营通只读接口，不会触发写操作。原「飞书群提醒」已并入「系统设置 → 飞书推送」，本页只保留账号与同步策略。' }),
      U.el('div', { class: 'page-actions' }, [])
    ]);
    var refreshBtn = U.el('button', {
      class: 'btn btn-ghost btn-sm', type: 'button',
      html: UI.icon('refresh', 15) + '<span>刷新</span>',
      onclick: function () { load(); }
    });
    head.querySelector('.page-actions').appendChild(refreshBtn);
    content.appendChild(head);
    var body = U.el('div');
    content.appendChild(body);
    Layout.adminShell({ title: '运营通', active: 'admin-ops-sync' }, content);

    load();

    function load() {
      body.innerHTML = '';
      body.appendChild(U.el('div', { class: 'card-body' }, [UI.skeleton(4)]));
      api.opsConfig().then(function (res) {
        body.innerHTML = '';
        render(res || {});
      }).catch(function (e) {
        body.innerHTML = '';
        body.appendChild(UI.errorState({ message: e.message, onRetry: load }));
      });
    }

    function render(res) {
      var cfg = res.config || {};
      if (!cfg.configReady) {
        body.appendChild(migrationCard());
        return;
      }
      var notice = envNotice(cfg);
      if (notice) body.appendChild(notice);
      body.appendChild(statusCard(cfg, res.states || []));
      body.appendChild(configCard(cfg));
      body.appendChild(manualCard(cfg));
      body.appendChild(statesCard(res.states || []));
      body.appendChild(logsCard(res.logs || []));
      body.appendChild(priorityCard());
    }

    function migrationCard() {
      return card('需要先执行数据库迁移', [
        U.el('p', { text: '运营通配置文件尚未创建。请在数据库中依次执行：' }),
        U.el('pre', {
          class: 'small',
          style: { background: 'var(--card-2)', padding: '10px', borderRadius: '8px', overflow: 'auto' },
          text: 'web/migrations/20261207_ops_reminder_diagnostic.sql\nweb/migrations/20261207_ops_sync_config.sql\nweb/migrations/20261208_ops_feishu_reminder.sql'
        }),
        U.el('p', { class: 'muted small', text: '执行完成后点击右上角「刷新」。新安装站点直接使用更新后的 schema.sql 即可。' })
      ]);
    }

    function envNotice(cfg) {
      var e = cfg.envOverrides || {};
      var names = [];
      if (e.account) names.push('OPS_GZT_ACCOUNT');
      if (e.password) names.push('OPS_GZT_PASSWORD');
      if (e.token) names.push('OPS_GZT_TOKEN');
      if (e.enabled) names.push('OPS_SYNC_ENABLED');
      if (e.intervalSec) names.push('OPS_SYNC_INTERVAL_SEC');
      if (e.baseUrl) names.push('OPS_GZT_BASE');
      if (e.shopId) names.push('OPS_GZT_SHOP_ID');
      if (!names.length) return null;
      return U.el('div', { class: 'alert alert-warn', style: { marginBottom: '14px' } }, [
        U.el('span', { class: 'alert-icon', html: UI.icon('alert', 17) }),
        U.el('div', {}, [
          U.el('div', { class: 'alert-title', text: '检测到环境变量，优先级高于页面配置' }),
          U.el('div', { text: '已设置：' + names.join('、') + '。页面保存的对应项暂不生效；如需改用页面配置，请先在服务器移除这些环境变量并重启 PHP-FPM。' })
        ])
      ]);
    }

    function statusCard(cfg, states) {
      var lastSync = '';
      states.forEach(function (s) {
        if (s.lastSuccessAt && s.lastSuccessAt > lastSync) lastSync = s.lastSuccessAt;
      });
      var items = [
        ['同步开关', cfg.enabled ? '已启用' : '未启用', cfg.enabled ? 'success' : 'muted', '来源：' + sourceLabel((cfg.sources || {}).enabled)],
        ['运营通账号', cfg.hasAccount ? '已配置' : '未配置', cfg.hasAccount ? 'success' : 'danger', '来源：' + credentialLabel(cfg.credentialSource)],
        ['登录密码', cfg.hasPassword ? '已配置' : '未配置', cfg.hasPassword ? 'success' : 'danger', '页面不回显'],
        ['最近同步', lastSync ? U.fmtTime(lastSync) : '暂无', lastSync ? 'success' : 'muted', '间隔 ' + (cfg.intervalSec || 0) + ' 秒'],
        ['最近校验', cfg.lastVerifyAt ? (cfg.lastVerifyOk ? '通过' : '失败') : '尚未校验', cfg.lastVerifyAt ? (cfg.lastVerifyOk ? 'success' : 'danger') : 'muted', cfg.lastVerifyAt ? ('时间：' + U.fmtTime(cfg.lastVerifyAt)) : '保存配置后自动校验']
      ];
      var grid = U.el('div', { class: 'stat-grid', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' } });
      items.forEach(function (it) {
        grid.appendChild(U.el('div', { class: 'stat-card' }, [
          U.el('div', { class: 'stat-label', text: it[0] }),
          U.el('div', { style: { margin: '8px 0 4px' } }, [UI.badge(it[1], it[2])]),
          U.el('div', { class: 'stat-sub', text: it[3] || '' })
        ]));
      });
      var b = U.el('div', { class: 'card-body' });
      b.appendChild(grid);
      if (cfg.lastVerifyMessage) {
        var ok = cfg.lastVerifyOk === true;
        b.appendChild(U.el('p', {
          class: 'badge ' + (ok ? 'badge-success' : 'badge-danger'),
          style: { display: 'inline-block', marginTop: '10px', whiteSpace: 'normal', lineHeight: '1.6' },
          text: '最近校验：' + cfg.lastVerifyMessage
        }));
      }
      if (cfg.updatedAt) {
        b.appendChild(U.el('p', { class: 'small muted', style: { margin: '8px 0 0' }, text: '配置保存于 ' + U.fmtTime(cfg.updatedAt) + (cfg.updatedBy ? '（' + cfg.updatedBy + '）' : '') }));
      }
      return card('当前状态', [b]);
    }

    function configCard(cfg) {
      var form = U.el('div', { class: 'form-grid two' });
      var account = input('text', '');
      account.autocomplete = 'off';
      account.placeholder = cfg.hasAccount ? '已配置，留空不修改' : '运营通登录手机号';

      var password = input('password', '');
      password.autocomplete = 'new-password';
      password.placeholder = cfg.hasPassword ? '已配置，留空不修改' : '运营通登录密码';

      var enabledInput = U.el('input', { type: 'checkbox', checked: !!cfg.enabled });
      var enabledWrap = U.el('label', { class: 'switch', style: { marginTop: '6px' } }, [
        enabledInput,
        U.el('span', { text: '启用定时同步' })
      ]);

      var interval = input('number', cfg.intervalSec || 900);

      var fields = [
        ['运营通账号', account, '11 位登录手机号；保存后立即登录校验一次。环境变量 OPS_GZT_ACCOUNT 存在时以环境变量为准。'],
        ['运营通密码', password, '只在保存时加密写入，页面与接口均不回显。环境变量 OPS_GZT_PASSWORD 存在时以环境变量为准。'],
        ['同步开关', enabledWrap, '关闭后计划任务不再自动同步；手动「立即同步」不受影响'],
        ['同步间隔（秒）', interval, '建议 900（15 分钟），范围 60–86400；诊断周报至少每小时检查一次']
      ];
      fields.forEach(function (f) { form.appendChild(field(f[0], f[1], f[2])); });

      var actions = U.el('div', { class: 'toolbar', style: { marginTop: '8px' } });
      var saveBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', html: UI.icon('check', 15) + '<span>保存并校验</span>' });
      saveBtn.addEventListener('click', function () {
        var payload = {
          enabled: enabledInput.checked,
          interval_sec: numberOr(interval.value, 900)
        };
        if (account.value.trim() !== '') payload.account = account.value.trim();
        if (password.value !== '') payload.password = password.value;
        UI.btnLoading(saveBtn, true, '保存中…');
        api.opsSaveConfig({ config: payload }).then(function (r) {
          UI.btnLoading(saveBtn, false);
          var probe = r.probe || {};
          if (probe.ok) {
            UI.toast('配置已保存，登录校验通过' + ((r.config || {}).credentialSource === 'env' ? '（当前使用环境变量账号）' : ''), 'success', 5200);
          } else {
            UI.toast('配置已保存，但登录校验失败：' + (probe.message || '请点击测试连接'), 'error', 8000);
          }
          load();
        }).catch(function (e) {
          UI.btnLoading(saveBtn, false);
          UI.toast(e.message, 'error', 8000);
        });
      });

      var testBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: UI.icon('refresh', 15) + '<span>测试连接</span>' });
      testBtn.addEventListener('click', function () {
        UI.btnLoading(testBtn, true, '校验中…');
        api.opsTest().then(function (r) {
          UI.btnLoading(testBtn, false);
          var probe = r.probe || {};
          if (probe.ok) UI.toast('连接成功：' + (probe.message || '只读接口可用'), 'success', 5200);
          else UI.toast('连接失败：' + (probe.message || '请检查账号密码'), 'error', 8000);
          load();
        }).catch(function (e) {
          UI.btnLoading(testBtn, false);
          UI.toast('连接失败：' + e.message, 'error', 8000);
        });
      });
      actions.appendChild(saveBtn);
      actions.appendChild(testBtn);

      return card('账号与同步配置', [
        form,
        actions,
        U.el('p', { class: 'small muted', style: { margin: '10px 0 0', lineHeight: '1.7' }, text: '凭据来源：' + credentialLabel(cfg.credentialSource) + '。保存后系统会立即使用当前生效配置登录一次，结果记录在「当前状态」与日志中。' })
      ]);
    }

    function manualCard(cfg) {
      var b = U.el('div', { class: 'card-body' });
      b.appendChild(U.el('p', { class: 'small muted', style: { margin: '0 0 10px' }, text: '手动同步会立即拉取提醒与诊断周报，不受同步开关限制。自动同步由计划任务按 ' + (cfg.intervalSec || 900) + ' 秒间隔执行。' }));
      var runBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', html: UI.icon('refresh', 15) + '<span>立即同步</span>' });
      runBtn.addEventListener('click', function () {
        UI.btnLoading(runBtn, true, '同步中…');
        api.opsRun().then(function (r) {
          UI.btnLoading(runBtn, false);
          UI.toast(formatRunResult(r.result), r.result && r.result.ok ? 'success' : 'error', 8000);
          load();
        }).catch(function (e) {
          UI.btnLoading(runBtn, false);
          UI.toast('同步失败：' + e.message, 'error', 8000);
        });
      });
      b.appendChild(runBtn);
      return card('手动同步', [b]);
    }

    function statesCard(states) {
      var table = U.el('table', { class: 'data-table' });
      table.innerHTML = '<thead><tr><th>任务</th><th>最近开始</th><th>最近成功</th><th>拉取</th><th>写入</th><th>处理</th><th>耗时</th><th>备注</th></tr></thead>';
      var tbody = U.el('tbody');
      states.forEach(function (s) {
        var tr = U.el('tr');
        tr.appendChild(U.el('td', { text: taskName(s.task) }));
        tr.appendChild(U.el('td', { class: 'small', text: U.fmtTime(s.lastStartedAt) || '—' }));
        tr.appendChild(U.el('td', { class: 'small', text: U.fmtTime(s.lastSuccessAt) || '—' }));
        tr.appendChild(U.el('td', { text: String(s.fetched || 0) }));
        tr.appendChild(U.el('td', { text: String(s.upserted || 0) }));
        tr.appendChild(U.el('td', { text: String(s.resolved || 0) }));
        tr.appendChild(U.el('td', { text: (s.durationMs || 0) + ' ms' }));
        tr.appendChild(U.el('td', { class: 'small', text: s.lastError || stateDetail(s.detail) }));
        tbody.appendChild(tr);
      });
      if (!states.length) {
        tbody.appendChild(U.el('tr', {}, [U.el('td', { colspan: '8', class: 'muted small', text: '暂无同步记录，保存账号后点击「立即同步」测试。' })]));
      }
      table.appendChild(tbody);
      return card('同步状态', [U.el('div', { class: 'table-wrap' }, [table])]);
    }

    function logsCard(logs) {
      var table = U.el('table', { class: 'data-table' });
      table.innerHTML = '<thead><tr><th>时间</th><th>任务</th><th>结果</th><th>耗时</th><th>消息</th></tr></thead>';
      var tbody = U.el('tbody');
      logs.forEach(function (l) {
        var tr = U.el('tr');
        tr.appendChild(U.el('td', { class: 'small', text: U.fmtTime(l.createdAt) || '—' }));
        tr.appendChild(U.el('td', { text: taskName(l.task) }));
        tr.appendChild(U.el('td', {}, [UI.badge(l.ok ? '成功' : '失败', l.ok ? 'success' : 'danger')]));
        tr.appendChild(U.el('td', { text: (l.durationMs || 0) + ' ms' }));
        tr.appendChild(U.el('td', { class: 'small', text: l.message || '—' }));
        tbody.appendChild(tr);
      });
      if (!logs.length) {
        tbody.appendChild(U.el('tr', {}, [U.el('td', { colspan: '5', class: 'muted small', text: '暂无同步日志。' })]));
      }
      table.appendChild(tbody);
      return card('最近同步日志', [U.el('div', { class: 'table-wrap' }, [table])]);
    }

    function priorityCard() {
      return card('配置优先级与安全说明', [
        U.el('div', { class: 'info-list' }, [
          kv('优先级', '环境变量 > 后台页面配置（数据库） > config.php 的 app.opsSync > 默认值'),
          kv('环境变量', 'OPS_GZT_ACCOUNT / OPS_GZT_PASSWORD / OPS_GZT_TOKEN / OPS_SYNC_ENABLED / OPS_SYNC_INTERVAL_SEC 等'),
          kv('账号密码', 'AES-256-GCM 加密存库（config.ops-sync.php 保存密钥），页面只显示是否已配置'),
          kv('飞书群提醒', '已迁移到「系统设置 → 飞书推送」，本页不再重复配置 Webhook'),
          kv('飞书提醒范围', '非日任务 24 / 12 / 3 / 1 小时各一次；日任务仅 1 小时节点一次；逾期每天最多一次。历史日志可在飞书推送页查看'),
          kv('校验', '保存配置后立即登录运营通一次；只调用待办计数与诊断周期两个只读接口'),
          kv('权限', '本页与接口仅超管可访问；店长 / 店助不可见')
        ])
      ]);
    }

    function stateDetail(detail) {
      if (!detail || typeof detail !== 'object') return '—';
      var parts = [];
      if (detail.noticeUnread !== undefined) parts.push('未读通知 ' + detail.noticeUnread);
      if (detail.hasDiagnostic !== undefined) parts.push(detail.hasDiagnostic ? '诊断已获取' : '诊断暂无');
      return parts.length ? parts.join(' · ') : '—';
    }

    function formatRunResult(r) {
      if (!r) return '同步完成';
      if (r.skipped) return '已跳过：' + reasonText(r.reason);
      var parts = [];
      Object.keys(r.tasks || {}).forEach(function (k) {
        var t = r.tasks[k] || {};
        if (t.skipped) { parts.push(taskName(k) + '未到间隔'); return; }
        if (t.error) { parts.push(taskName(k) + '失败：' + t.error); return; }
        var line = taskName(k) + '：拉取 ' + (t.fetched || 0) + '，写入 ' + (t.upserted || 0) + '，处理 ' + (t.resolved || 0);
        if (t.errors && t.errors.length) line += '，错误：' + t.errors[0];
        parts.push(line);
      });
      return parts.length ? parts.join('；') : '同步完成';
    }

    function reasonText(reason) {
      if (reason === 'disabled') return '同步开关已关闭';
      if (reason === 'locked') return '已有同步任务在运行';
      if (reason === 'tables_missing') return '数据表尚未创建';
      return reason || '未到执行时间';
    }

    function taskName(task) {
      if (task === 'reminders') return '运营通待办任务';
      if (task === 'reports') return '诊断周报';
      return task || '—';
    }

    function sourceLabel(s) {
      if (s === 'env') return '环境变量';
      if (s === 'db') return '页面配置';
      if (s === 'config') return 'config.php';
      if (s === 'none') return '未配置';
      return '默认值';
    }

    function credentialLabel(s) {
      if (s === 'env') return '环境变量（优先）';
      if (s === 'db') return '页面配置';
      return '未配置';
    }

    function input(type, value) {
      return U.el('input', { class: 'input', type: type, value: value === undefined || value === null ? '' : String(value) });
    }

    function numberOr(v, d) {
      var n = parseInt(v, 10);
      return isNaN(n) ? d : n;
    }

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
