/* 管理端 — 订单同步配置（仅超级管理员） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['admin-order-sync'] = function (ctx) {
    var content = U.el('div');
    var head = U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '配置塔斯汀门店助手账号与同步频率。只调用登录、订单分页/详情、出餐记录等只读接口，不会确认出餐、通知取餐或修改订单状态。' }),
      U.el('div', { class: 'page-actions' }, [])
    ]);
    var refreshBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: UI.icon('refresh', 15) + '<span>刷新</span>', onclick: function () { load(); } });
    head.querySelector('.page-actions').appendChild(refreshBtn);
    content.appendChild(head);
    var body = U.el('div');
    content.appendChild(body);
    Layout.adminShell({ title: '门店助手', active: 'admin-order-sync' }, content);

    load();

    function load() {
      body.innerHTML = '';
      body.appendChild(U.el('div', { class: 'card-body' }, [UI.skeleton(4)]));
      api.orderSyncConfig().then(function (res) {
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

      if (!cfg.ready) {
        body.appendChild(card('需要先执行数据库迁移', [
          U.el('p', { text: '订单同步的数据表尚未创建。请在数据库中执行：' }),
          U.el('pre', { class: 'small', style: { background: 'var(--card-2)', padding: '10px', borderRadius: '8px', overflow: 'auto' }, text: 'web/migrations/20261216_tastien_order_sync.sql' }),
          U.el('p', { class: 'muted small', text: '执行完成后点击右上角「刷新」。新安装站点直接使用更新后的 schema.sql 即可。' })
        ]));
        return;
      }

      body.appendChild(statusCard(cfg));
      body.appendChild(formCard(cfg));
      body.appendChild(queryCard());
      body.appendChild(bannerCard());
      body.appendChild(scheduleCard(cfg));
      body.appendChild(statesCard(states));
      body.appendChild(logsCard(logs));
    }

    function statusCard(cfg) {
      var items = [
        ['同步开关', cfg.enabled ? '已启用' : '未启用', cfg.enabled ? 'success' : 'muted'],
        ['账号凭据', cfg.hasCredentials ? ('已保存 ' + (cfg.usernameMasked || '')) : '未配置', cfg.hasCredentials ? 'success' : 'danger'],
        ['JWT Token', cfg.tokenValid ? '有效' : '未登录/已过期', cfg.tokenValid ? 'success' : 'warn'],
        ['独立密钥', cfg.secretReady ? '已生成' : '未生成（保存时自动创建）', cfg.secretReady ? 'success' : 'warn']
      ];
      var grid = U.el('div', { class: 'stat-grid', style: { gridTemplateColumns: 'repeat(4, 1fr)' } });
      items.forEach(function (it) {
        var c = U.el('div', { class: 'stat-card' }, [
          U.el('div', { class: 'stat-label', text: it[0] }),
          U.el('div', { style: { margin: '8px 0 4px' } }, [UI.badge(it[1], it[2])]),
          U.el('div', { class: 'stat-sub', text: it[0] === 'JWT Token' && cfg.tokenExpiresAt ? ('到期 ' + U.fmtTime(cfg.tokenExpiresAt)) : '' })
        ]);
        grid.appendChild(c);
      });
      var c = U.el('div', { class: 'card', style: { marginBottom: '14px' } });
      c.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('h3', { class: 'card-title', text: '当前状态' }),
        U.el('span', { class: 'muted small', text: '出餐取餐播报已统一到「播报设置」，本页不再配置播报模板' })
      ]));
      var b = U.el('div', { class: 'card-body' });
      b.appendChild(grid);
      if (cfg.loginError) b.appendChild(U.el('p', { class: 'badge badge-danger', text: '最近登录错误：' + cfg.loginError }));
      c.appendChild(b);
      return c;
    }

    function formCard(cfg) {
      var form = U.el('div', { class: 'form-grid two' });

      var enabledInput = U.el('input', { type: 'checkbox', checked: !!cfg.enabled });
      var enabledWrap = U.el('label', { class: 'switch', style: { marginTop: '6px' } }, [enabledInput, U.el('span', { text: '启用定时同步' })]);

      var baseUrl = input('text', cfg.baseUrl || 'https://sss-app.tastientech.com');
      var username = input('text', '', '留空表示不修改');
      username.placeholder = cfg.usernameMasked ? ('当前 ' + cfg.usernameMasked) : '请输入登录手机号';
      var password = input('password', '', '留空表示不修改；仅用于本次验证，不会明文保存');
      password.placeholder = cfg.hasCredentials ? '留空表示不修改' : '请输入登录密码';

      var brandId = input('number', cfg.brandId || 105717);
      var shopId = input('number', cfg.shopId || 17400);
      var channel = input('number', cfg.channel || 4);
      var orderInterval = input('number', cfg.orderIntervalSec || 60);
      var mealInterval = input('number', cfg.mealIntervalSec || 15);
      var orderPageSize = input('number', cfg.orderPageSize || 50);
      var orderPages = input('number', cfg.orderPages || 2);
      var orderLookback = input('number', cfg.orderLookbackDays || 1);
      var mealPageSize = input('number', cfg.mealPageSize || 50);
      var mealPages = input('number', cfg.mealPages || 2);
      var portalRefresh = input('number', cfg.portalRefreshSec || 8);

      var fields = [
        ['启用状态', enabledWrap, '关闭后定时任务不会拉取数据；手动「立即同步」不受影响'],
        ['接口地址', baseUrl, '仅允许 https://*.tastientech.com'],
        ['登录账号', username, '手机号；留空保持原账号'],
        ['登录密码', password, '密码只在服务端做 SHA-256 后加密保存'],
        ['品牌 ID', brandId, '默认 105717'],
        ['门店 ID', shopId, '默认 17400'],
        ['渠道 channel', channel, '默认 4'],
        ['订单同步间隔（秒）', orderInterval, '建议 60，范围 30–3600'],
        ['出餐同步间隔（秒）', mealInterval, '建议 15，范围 5–600'],
        ['订单每页条数', orderPageSize, '10–100'],
        ['订单回补页数', orderPages, '1–20'],
        ['订单回补天数', orderLookback, '1=仅今天；最多 7 天'],
        ['出餐每页条数', mealPageSize, '10–100'],
        ['出餐回补页数', mealPages, '1–20'],
        ['订单列表刷新间隔（秒）', portalRefresh, '员工端/收银端订单列表自动刷新，建议 5–10 秒，范围 5–60']
      ];
      fields.forEach(function (f) { form.appendChild(field(f[0], f[1], f[2])); });

      var actions = U.el('div', { class: 'toolbar', style: { marginTop: '8px' } });
      var saveBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', html: UI.icon('check', 15) + '<span>保存配置</span>' });
      saveBtn.addEventListener('click', function () {
        var payload = {
          enabled: enabledInput.checked,
          base_url: baseUrl.value.trim(),
          brand_id: numberOr(brandId.value, 105717),
          shop_id: numberOr(shopId.value, 17400),
          channel: numberOr(channel.value, 4),
          order_interval_sec: numberOr(orderInterval.value, 60),
          meal_interval_sec: numberOr(mealInterval.value, 15),
          order_page_size: numberOr(orderPageSize.value, 50),
          order_pages: numberOr(orderPages.value, 2),
          order_lookback_days: numberOr(orderLookback.value, 1),
          meal_page_size: numberOr(mealPageSize.value, 50),
          meal_pages: numberOr(mealPages.value, 2),
          portal_refresh_sec: numberOr(portalRefresh.value, 8)
        };
        if (username.value.trim()) payload.username = username.value.trim();
        if (password.value) payload.password = password.value;

        UI.btnLoading(saveBtn, true, '保存中…');
        api.orderSyncSave({ config: payload }).then(function (r) {
          UI.btnLoading(saveBtn, false);
          var login = r.login || {};
          if (login.ok && login.skipped) UI.toast(login.message || '配置已保存', 'success', 4200);
          else if (login.ok) UI.toast('保存成功，连接正常，当前待出餐 ' + (login.pendingMeals || 0) + ' 单', 'success', 4200);
          else UI.toast('配置已保存，但登录/连接失败：' + (login.message || '请检查账号或网络'), 'error', 6000);
          load();
        }).catch(function (e) {
          UI.btnLoading(saveBtn, false);
          UI.toast(e.message, 'error', 6000);
        });
      });
      actions.appendChild(saveBtn);

      var testBtn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', html: UI.icon('check', 15) + '<span>测试连接</span>' });
      testBtn.addEventListener('click', function () {
        UI.btnLoading(testBtn, true, '连接中…');
        api.orderSyncTest().then(function (r) {
          UI.btnLoading(testBtn, false);
          UI.toast('连接成功：' + r.account + '，待出餐 ' + (r.pendingMeals || 0) + ' 单', 'success', 4800);
          load();
        }).catch(function (e) {
          UI.btnLoading(testBtn, false);
          UI.toast('连接失败：' + e.message, 'error', 6000);
        });
      });
      actions.appendChild(testBtn);

      [['order', '立即同步订单'], ['meal', '立即同步出餐'], ['all', '全部立即同步']].forEach(function (o) {
        var btn = U.el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: o[1] });
        btn.addEventListener('click', function () {
          UI.btnLoading(btn, true, '同步中…');
          api.orderSyncRun({ task: o[0] }).then(function (r) {
            UI.btnLoading(btn, false);
            UI.toast(formatRunResult(r), r.ok ? 'success' : 'error', 6000);
            load();
          }).catch(function (e) {
            UI.btnLoading(btn, false);
            UI.toast('同步失败：' + e.message, 'error', 6000);
          });
        });
        actions.appendChild(btn);
      });

      var c = card('同步配置', [form, actions]);
      return c;
    }

    function queryCard() {
      var c = U.el('div', { class: 'card', style: { marginBottom: '14px' } });
      c.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('h3', { class: 'card-title', text: '顾客自助查询' })
      ]));
      var b = U.el('div', { class: 'card-body' });
      b.appendChild(UI.skeleton(2));
      c.appendChild(b);

      api.customerConfig().then(function (res) {
        b.innerHTML = '';
        var share = (res && res.share) || {};
        var url = share.url || '';
        if (!url) {
          b.appendChild(U.el('p', { class: 'small', text: '二维码地址加载失败，请刷新页面重试。' }));
          return;
        }

        var days = res.days || 30;
        var qrCanvas = null;
        var preview = U.el('div', { class: 'qr-admin-preview' });
        try {
          qrCanvas = QrShare.canvas(url, 220, 4);
          preview.appendChild(qrCanvas);
        } catch (e) {
          preview.appendChild(U.el('p', { class: 'muted small', text: '二维码组件加载失败，请刷新页面' }));
        }
        preview.appendChild(U.el('p', { class: 'small muted', style: { margin: '6px 0' }, text: '扫码打开顾客查询页' }));
        var downloadBtn = U.el('button', {
          class: 'btn btn-ghost btn-sm', type: 'button',
          html: UI.icon('download', 15) + '<span>下载 PNG</span>'
        });
        downloadBtn.addEventListener('click', function () {
          if (qrCanvas) QrShare.download(qrCanvas, 'customer-query-' + (share.shopId || 'store') + '.png');
        });
        preview.appendChild(downloadBtn);

        var wrap = U.el('div', { class: 'qr-admin-form' });
        wrap.appendChild(U.el('p', { class: 'qr-admin-url', text: url }));
        wrap.appendChild(U.el('p', {
          class: 'muted small', style: { margin: '0 0 10px' },
          text: '当前为开放查询：不限查询次数，仅返回本店近 ' + days + ' 天订单；不返回姓名、电话、地址，查询失败统一提示。'
        }));
        wrap.appendChild(U.el('p', {
          class: 'muted small', style: { margin: 0 },
          text: '顾客扫码后输入下单手机号即可查看取餐进度；二维码可下载后张贴在收银台或取餐区。'
        }));

        b.appendChild(U.el('div', { class: 'qr-admin-card' }, [preview, wrap]));
      }).catch(function (e) {
        b.innerHTML = '';
        b.appendChild(U.el('p', { class: 'small', text: '加载失败：' + (e.message || '请稍后重试') }));
      });

      return c;
    }

    function bannerCard() {
      var c = U.el('div', { class: 'card', style: { marginBottom: '14px' } });
      c.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('h3', { class: 'card-title', text: '取餐页广告位' })
      ]));
      var b = U.el('div', { class: 'card-body' });
      b.appendChild(UI.skeleton(2));
      c.appendChild(b);

      api.customerConfig().then(function (res) {
        b.innerHTML = '';
        var banner = (res && res.banner) || {};
        var enabled = U.el('input', { type: 'checkbox' });
        enabled.checked = !!banner.enabled;
        var switchWrap = U.el('label', { class: 'switch' }, [enabled, U.el('span', { text: '启用广告位' })]);

        var imageInput = U.el('input', {
          class: 'input', type: 'url', autocomplete: 'off',
          placeholder: 'https://... 或上传后自动填入', value: banner.image || ''
        });
        var fileInput = U.el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', hidden: true });
        var uploadBtn = U.el('button', {
          class: 'btn btn-ghost btn-sm', type: 'button',
          html: UI.icon('upload', 15) + '<span>上传图片</span>'
        });
        var linkInput = U.el('input', {
          class: 'input', type: 'url', autocomplete: 'off',
          placeholder: 'https://...', value: banner.link || ''
        });
        var preview = U.el('div', { class: 'banner-admin-preview', hidden: true });
        var status = U.el('p', { class: 'muted small', style: { margin: '8px 0 0' }, text: '' });
        var saveBtn = U.el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '保存广告位' });

        function isHttpUrl(v) {
          try {
            var u = new URL(v);
            return u.protocol === 'http:' || u.protocol === 'https:';
          } catch (e) {
            return false;
          }
        }

        function imageUrlOk(v) {
          if (!v) return true;
          if (/^uploads\/customer-banner\/[A-Za-z0-9._-]+$/.test(v)) return true;
          return isHttpUrl(v);
        }

        function updatePreview() {
          var url = imageInput.value.trim();
          preview.innerHTML = '';
          if (!url || !imageUrlOk(url)) {
            preview.hidden = true;
            return;
          }
          var img = U.el('img', { src: url, alt: '广告位预览' });
          img.addEventListener('error', function () {
            preview.innerHTML = '';
            preview.hidden = true;
          });
          preview.appendChild(img);
          preview.hidden = false;
        }

        uploadBtn.addEventListener('click', function () { fileInput.click(); });
        fileInput.addEventListener('change', function () {
          var f = this.files && this.files[0];
          this.value = '';
          if (!f) return;
          if (!/^image\/(jpeg|png|webp|gif)$/.test(f.type || '')) {
            UI.toast('请选择 JPG / PNG / WebP / GIF 图片', 'error');
            return;
          }
          if (f.size > 5 * 1024 * 1024) {
            UI.toast('图片不能超过 5MB', 'error');
            return;
          }
          UI.btnLoading(uploadBtn, true, '上传中…');
          api.customerBannerUpload(f).then(function (r) {
            UI.btnLoading(uploadBtn, false);
            imageInput.value = (r && r.url) || '';
            updatePreview();
            UI.toast('图片已上传，保存后生效', 'success');
          }).catch(function (e) {
            UI.btnLoading(uploadBtn, false);
            UI.toast(e.message || '图片上传失败', 'error');
          });
        });
        imageInput.addEventListener('input', updatePreview);

        saveBtn.addEventListener('click', function () {
          var image = imageInput.value.trim();
          var link = linkInput.value.trim();
          if (!imageUrlOk(image)) {
            UI.toast('图片地址不合法：只允许 http/https 或本站上传路径', 'error');
            return;
          }
          if (link && !isHttpUrl(link)) {
            UI.toast('跳转链接只允许 http:// 或 https://', 'error');
            return;
          }
          if (enabled.checked && (!image || !link)) {
            UI.toast('启用时必须同时配置图片和跳转链接', 'error');
            return;
          }
          UI.btnLoading(saveBtn, true, '保存中…');
          api.customerSaveBanner({ enabled: enabled.checked, image: image, link: link }).then(function (r) {
            UI.btnLoading(saveBtn, false);
            status.textContent = '已保存 · ' + new Date().toLocaleTimeString();
            var nb = (r && r.banner) || {};
            enabled.checked = !!nb.enabled;
            imageInput.value = nb.image || '';
            linkInput.value = nb.link || '';
            updatePreview();
            UI.toast('广告位已保存', 'success');
          }).catch(function (e) {
            UI.btnLoading(saveBtn, false);
            status.textContent = '';
            UI.toast(e.message || '保存失败', 'error', 6000);
          });
        });

        b.appendChild(U.el('div', { class: 'field' }, [switchWrap]));
        b.appendChild(U.el('div', { class: 'field' }, [
          U.el('label', { class: 'label', text: '图片' }),
          U.el('div', { class: 'banner-admin-actions' }, [imageInput, uploadBtn, fileInput]),
          U.el('p', { class: 'muted small', style: { margin: '6px 0 0' }, text: '支持上传 JPG / PNG / WebP / GIF（≤5MB），也可填 http/https 图片地址；前端按原比例展示，不裁切。' })
        ]));
        b.appendChild(preview);
        b.appendChild(U.el('div', { class: 'field' }, [
          U.el('label', { class: 'label', text: '点击跳转链接' }),
          linkInput,
          U.el('p', { class: 'muted small', style: { margin: '6px 0 0' }, text: '只允许 http:// 或 https://；点击后新窗口打开。' })
        ]));
        b.appendChild(U.el('div', { class: 'banner-admin-actions' }, [saveBtn]));
        b.appendChild(status);
        b.appendChild(U.el('p', { class: 'muted small', style: { margin: '8px 0 0' }, text: '关闭开关或清空图片后，顾客取餐页不显示广告位，也不会留空白。' }));

        updatePreview();
      }).catch(function (e) {
        b.innerHTML = '';
        b.appendChild(U.el('p', { class: 'small', text: '加载失败：' + (e.message || '请稍后重试') }));
      });

      return c;
    }

    function scheduleCard(cfg) {
      var rows = [];
      rows.push(kv('HTTP 循环（宝塔每分钟任务）', cfg.entryUrl + '?token=' + encodeURIComponent(cfg.syncToken || '') + '&mode=loop&seconds=55'));
      rows.push(kv('HTTP 单次', cfg.entryUrl + '?token=' + encodeURIComponent(cfg.syncToken || '') + '&mode=tick'));
      rows.push(kv('CLI 常驻循环', cfg.cliCommand || ''));
      rows.push(kv('说明', 'HTTP 循环脚本内部运行 55 秒，订单按 60 秒、出餐按 15 秒判断到期；宝塔计划任务选择「访问 URL」并设为每分钟一次即可。'));
      var note = U.el('p', { class: 'muted small', text: 'Token 相当于定时入口密码，请勿发到公开群或写入前端代码。修改 config.php 的 sync_token 后需要同步更新计划任务 URL。' });
      return card('定时任务', rows.concat([note]));
    }

    function statesCard(states) {
      var table = U.el('table', { class: 'data-table' });
      table.innerHTML = '<thead><tr><th>任务</th><th>最近开始</th><th>最近成功</th><th>拉取</th><th>新增</th><th>更新</th><th>入队</th><th>耗时</th><th>错误</th></tr></thead>';
      var tbody = U.el('tbody');
      states.forEach(function (s) {
        var tr = U.el('tr');
        tr.appendChild(U.el('td', { text: s.task === 'order' ? '订单' : (s.task === 'meal' ? '出餐' : s.task) }));
        tr.appendChild(U.el('td', { class: 'small', text: U.fmtTime(s.lastStartedAt) || '—' }));
        tr.appendChild(U.el('td', { class: 'small', text: U.fmtTime(s.lastSuccessAt) || '—' }));
        tr.appendChild(U.el('td', { text: String(s.lastFetched || 0) }));
        tr.appendChild(U.el('td', { text: String(s.lastInserted || 0) }));
        tr.appendChild(U.el('td', { text: String(s.lastUpdated || 0) }));
        tr.appendChild(U.el('td', { text: String(s.lastQueued || 0) }));
        tr.appendChild(U.el('td', { text: (s.lastDurationMs || 0) + ' ms' }));
        tr.appendChild(U.el('td', { class: 'small', text: s.lastError || '—' }));
        tbody.appendChild(tr);
      });
      if (!states.length) {
        tbody.appendChild(U.el('tr', {}, [U.el('td', { colspan: '9', class: 'muted small', text: '暂无同步记录，保存配置后点击「立即同步」测试。' })]));
      }
      table.appendChild(tbody);
      return card('同步状态', [U.el('div', { class: 'table-wrap' }, [table])]);
    }

    function logsCard(logs) {
      var table = U.el('table', { class: 'data-table' });
      table.innerHTML = '<thead><tr><th>时间</th><th>任务</th><th>结果</th><th>拉取</th><th>新增</th><th>更新</th><th>入队</th><th>耗时</th><th>消息</th></tr></thead>';
      var tbody = U.el('tbody');
      logs.forEach(function (l) {
        var tr = U.el('tr');
        tr.appendChild(U.el('td', { class: 'small', text: U.fmtTime(l.createdAt) || '—' }));
        tr.appendChild(U.el('td', { text: l.task === 'order' ? '订单' : (l.task === 'meal' ? '出餐' : l.task) }));
        tr.appendChild(U.el('td', {}, [UI.badge(l.ok ? '成功' : '失败', l.ok ? 'success' : 'danger')]));
        tr.appendChild(U.el('td', { text: String(l.fetched || 0) }));
        tr.appendChild(U.el('td', { text: String(l.inserted || 0) }));
        tr.appendChild(U.el('td', { text: String(l.updated || 0) }));
        tr.appendChild(U.el('td', { text: String(l.queued || 0) }));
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

    function formatRunResult(r) {
      if (!r) return '同步完成';
      if (r.skipped) return '已跳过：' + (r.reason || '未到间隔');
      if (r.error) return '同步失败：' + r.error;
      var parts = [];
      Object.keys(r.tasks || {}).forEach(function (k) {
        var t = r.tasks[k];
        if (!t) return;
        if (t.skipped) {
          parts.push((k === 'order' ? '订单' : '出餐') + '跳过');
        } else {
          parts.push((k === 'order' ? '订单' : '出餐') + '：拉取 ' + (t.fetched || 0) + '，新增 ' + (t.inserted || 0) + '，更新 ' + (t.updated || 0) + '，入队 ' + (t.queued || 0));
        }
      });
      return parts.join('；') || '同步完成';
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
