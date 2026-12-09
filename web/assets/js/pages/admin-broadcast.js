(function () {
  'use strict';

  window.Pages = window.Pages || {};

  window.Pages['admin-broadcast'] = function () {
    var POLL_MS = 15000;
    var AUTO_PLAY_MAX_AGE_MIN = 30;
    var state = {
      tab: 'settings',
      config: null,
      types: null,
      draft: null,
      tableReady: true,
      counts: { pending: 0, done: 0, failed: 0, ignored: 0, ignoredMeal: 0 },
      queue: { status: 'all', source: 'all', page: 1, pageSize: 20, total: 0, busy: false },
      polling: false,
      playing: false,
      booted: false
    };

    /* ---------------- 语音播报（Web Speech API） ---------------- */
    var speechSupported = !!(window.speechSynthesis && window.SpeechSynthesisUtterance);
    var speechUnlocked = false;
    var audioCtx = null;
    var voicesCache = [];

    function refreshVoices() {
      if (!speechSupported) return;
      try { voicesCache = window.speechSynthesis.getVoices() || []; } catch (e) { voicesCache = []; }
    }
    if (speechSupported) {
      refreshVoices();
      try {
        window.speechSynthesis.onvoiceschanged = function () {
          refreshVoices();
          if (state.tab === 'settings' && state.draft) renderTab();
        };
      } catch (e) { /* ignore */ }
    }

    function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

    function pickVoice(cfg) {
      if (!speechSupported) return null;
      if (!voicesCache.length) refreshVoices();
      var i;
      if (cfg.voiceURI) {
        for (i = 0; i < voicesCache.length; i++) if (voicesCache[i].voiceURI === cfg.voiceURI) return voicesCache[i];
      }
      if (cfg.voiceName) {
        for (i = 0; i < voicesCache.length; i++) if (voicesCache[i].name === cfg.voiceName) return voicesCache[i];
      }
      for (i = 0; i < voicesCache.length; i++) if (/^zh/i.test(voicesCache[i].lang || '')) return voicesCache[i];
      return null;
    }

    function speechErrorText(code) {
      var map = {
        'not-allowed': '浏览器拦截了语音播报，请点击「启用播报」后再试',
        'audio-busy': '音频设备正在被占用，请关闭其他播报后重试',
        'audio-hardware': '未找到可用音频设备',
        'network': '语音合成需要网络，请检查网络后重试',
        'synthesis-unavailable': '当前浏览器无法使用语音合成',
        'synthesis-failed': '语音合成失败，请更换 Chrome / Edge 桌面版重试',
        'voice-unavailable': '所选音色不可用，请重新选择音色',
        'language-unavailable': '系统缺少中文语音包',
        'interrupted': '播报被其他任务打断',
        'canceled': '播报已取消',
        'text-too-long': '播报内容过长'
      };
      return map[code] || ('语音播报失败' + (code ? '（' + code + '）' : ''));
    }

    function ensureAudio() {
      try {
        if (!audioCtx) {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (AC) audioCtx = new AC();
        }
        if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
      } catch (e) { /* ignore */ }
    }

    function beep() {
      ensureAudio();
      if (!audioCtx) return;
      try {
        var osc = audioCtx.createOscillator();
        var gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        var t = audioCtx.currentTime;
        gain.gain.setValueAtTime(0.12, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        osc.start(t);
        osc.stop(t + 0.2);
      } catch (e) { /* ignore */ }
    }

    function speakOnce(text, cfg) {
      return new Promise(function (resolve, reject) {
        if (!speechSupported) { reject(new Error('当前浏览器不支持 Web Speech API 语音播报')); return; }
        var u;
        try { u = new SpeechSynthesisUtterance(String(text)); } catch (e) { reject(new Error('无法创建语音播报')); return; }
        u.lang = cfg.voiceLang || 'zh-CN';
        u.rate = clamp(Number(cfg.voiceRate) || 1, 0.5, 2);
        var vol = Number(cfg.voiceVolume);
        u.volume = isNaN(vol) ? 1 : clamp(vol, 0, 1);
        var voice = pickVoice(cfg);
        if (voice) u.voice = voice;
        var settled = false;
        var timer = setTimeout(function () {
          if (settled) return;
          settled = true;
          try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
          reject(new Error('播报超时，请检查浏览器语音服务是否正常'));
        }, Math.max(6000, String(text).length * 500 + 5000));
        u.onend = function () {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        u.onerror = function (ev) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (ev && (ev.error === 'canceled' || ev.error === 'interrupted')) {
            var ce = new Error('播报已取消');
            ce.cancelled = true;
            reject(ce);
            return;
          }
          reject(new Error(speechErrorText(ev && ev.error)));
        };
        try {
          if (window.speechSynthesis.paused) window.speechSynthesis.resume();
          window.speechSynthesis.speak(u);
        } catch (e) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(new Error('语音播报被浏览器拦截，请点击「启用播报」后重试'));
        }
      });
    }

    function wait(ms) {
      return new Promise(function (resolve) { setTimeout(resolve, ms); });
    }

    function speakText(text, cfg, repeat, intervalSec) {
      var times = clamp(parseInt(repeat, 10) || 1, 1, 5);
      var gap = clamp(parseInt(intervalSec, 10) || 2, 1, 30) * 1000;
      var chain = Promise.resolve();
      for (var i = 0; i < times; i++) {
        (function (idx) {
          chain = chain.then(function () {
            if (idx === 0) return speakOnce(text, cfg);
            return wait(gap).then(function () { return speakOnce(text, cfg); });
          });
        })(i);
      }
      return chain;
    }

    function unlockSpeech() {
      if (!speechSupported) {
        UI.toast('当前浏览器不支持语音播报，请使用 Chrome / Edge 桌面版', 'error');
        return;
      }
      ensureAudio();
      var test = new SpeechSynthesisUtterance('播报已启用');
      test.lang = (state.draft && state.draft.voiceLang) || 'zh-CN';
      test.rate = 1;
      test.volume = 1;
      test.onend = function () {
        speechUnlocked = true;
        UI.toast('播报已启用', 'success');
        updateHeader();
      };
      test.onerror = function (ev) {
        speechUnlocked = false;
        UI.toast(speechErrorText(ev && ev.error), 'error');
        updateHeader();
      };
      try {
        speechUnlocked = true;
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(test);
      } catch (e) {
        speechUnlocked = false;
        UI.toast('语音播报被浏览器拦截，请检查浏览器设置', 'error');
      }
      updateHeader();
    }

    function stopSpeech() {
      if (!speechSupported) return;
      try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    }

    /* ---------------- 页面骨架 ---------------- */
    var content = U.el('div');

    var speechPill = UI.badge(speechSupported ? '浏览器支持' : '不支持语音', speechSupported ? 'success' : 'danger');
    var unlockPill = UI.badge(speechUnlocked ? '播报已启用' : '待启用', speechUnlocked ? 'success' : 'muted');
    var silentPill = UI.badge('—', 'muted');
    var pendingPill = UI.badge('待播 0', 'muted');
    var unlockBtn = U.el('button', {
      class: 'btn btn-primary btn-sm', type: 'button',
      html: UI.icon('megaphone', 15) + '<span>启用播报</span>',
      onclick: unlockSpeech
    });
    var stopBtn = U.el('button', {
      class: 'btn btn-ghost btn-sm', type: 'button', text: '停止播报',
      onclick: function () { stopSpeech(); UI.toast('已停止播报', 'success'); }
    });
    var statusBar = U.el('div', { class: 'inline-form', style: { flexWrap: 'wrap', gap: '6px' } }, [
      speechPill, unlockPill, silentPill, pendingPill, unlockBtn, stopBtn
    ]);

    content.appendChild(U.el('div', { class: 'page-head' }, [
      U.el('p', { text: '仅店长（超级管理员）可见。浏览器播报依赖 Web Speech API，需要本页面在桌面浏览器中常驻；无权限或被浏览器拦截时会在下方明确提示。待播报、播报测试与补报均使用同一套文案与音色配置。' }),
      U.el('div', { class: 'page-actions' }, [statusBar])
    ]));

    var noticeBox = U.el('div', { style: { marginBottom: '12px' } });
    content.appendChild(noticeBox);

    var TABS = [
      { key: 'settings', label: '播报设置' },
      { key: 'queue', label: '待播报' },
      { key: 'test', label: '播报测试' },
      { key: 'backfill', label: '补报' }
    ];
    var tabBar = U.el('div', { class: 'tabs' });
    var tabBtns = {};
    TABS.forEach(function (t) {
      var btn = U.el('button', {
        class: 'tab' + (state.tab === t.key ? ' active' : ''), type: 'button', text: t.label,
        onclick: function () { switchTab(t.key); }
      });
      tabBtns[t.key] = btn;
      tabBar.appendChild(btn);
    });
    content.appendChild(tabBar);

    var bodyBox = U.el('div');
    content.appendChild(bodyBox);

    Layout.adminShell({ title: '播报设置', active: 'admin-broadcast' }, content);

    load();

    /* ---------------- 数据加载 ---------------- */
    function load() {
      bodyBox.innerHTML = '';
      bodyBox.appendChild(U.el('div', { class: 'card-body' }, [UI.skeleton(4)]));
      api.broadcastConfig().then(function (res) {
        state.config = res.config || {};
        state.types = res.types || {};
        state.tableReady = res.tableReady !== false;
        state.draft = clone(state.config);
        state.counts = state.counts || {};
        if (res.ignoredMealCount !== undefined) state.counts.ignoredMeal = res.ignoredMealCount;
        state.booted = true;
        updateHeader();
        renderTab();
        startPolling();
      }).catch(function (e) {
        bodyBox.innerHTML = '';
        bodyBox.appendChild(UI.errorState({ message: e.message, onRetry: load }));
      });
    }

    function clone(o) {
      try { return JSON.parse(JSON.stringify(o || {})); } catch (e) { return {}; }
    }

    function switchTab(tab) {
      if (state.tab === tab) return;
      state.tab = tab;
      Object.keys(tabBtns).forEach(function (k) { tabBtns[k].classList.toggle('active', k === tab); });
      renderTab();
    }

    function renderTab() {
      bodyBox.innerHTML = '';
      state.loadQueue = null;
      state.paintQueueStats = null;
      if (!state.booted) return;
      if (state.tab === 'settings') renderSettings();
      else if (state.tab === 'queue') renderQueue();
      else if (state.tab === 'test') renderTest();
      else renderBackfill();
      updateHeader();
    }

    /* ---------------- 顶部状态 ---------------- */
    function isSilentNow(cfg) {
      cfg = cfg || state.config || {};
      var start = cfg.silentStart || '';
      var end = cfg.silentEnd || '';
      if (!start || !end || start === end) return false;
      var d = new Date();
      var hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
      return start < end ? (hm >= start && hm < end) : (hm >= start || hm < end);
    }

    function pad(n) { return String(n).padStart(2, '0'); }

    function setBadge(node, text, cls) {
      node.className = 'badge badge-' + (cls || 'muted');
      node.textContent = text;
    }

    function updateHeader() {
      var displayCfg = state.draft || state.config || {};
      if (!speechSupported) setBadge(speechPill, '不支持语音', 'danger');
      else setBadge(speechPill, '浏览器支持', 'success');

      if (speechUnlocked) setBadge(unlockPill, '播报已启用', 'success');
      else setBadge(unlockPill, '待启用', 'muted');

      if (isSilentNow(displayCfg)) setBadge(silentPill, '静默时段', 'warn');
      else setBadge(silentPill, '正常播报', 'success');

      var pending = (state.counts && state.counts.pending) || 0;
      setBadge(pendingPill, '待播 ' + pending, pending > 0 ? 'warn' : 'muted');

      unlockBtn.style.display = speechSupported ? '' : 'none';

      /* 明确提示：能力、权限、静默、队列状态 */
      noticeBox.innerHTML = '';
      if (!speechSupported) {
        noticeBox.appendChild(alertBox('danger', '当前浏览器不支持 Web Speech API',
          '请使用 Chrome / Edge 桌面版打开本页；页面常驻时才能自动播报。不支持语音时，待播报与补报仍可正常入队，可手动查看文案。'));
        return;
      }
      if (!state.tableReady) {
        noticeBox.appendChild(alertBox('danger', '播报数据表尚未创建',
          '请在数据库中执行 migrations/20261209_broadcast_queue.sql，然后刷新本页。'));
      }
      if (!displayCfg.enabled) {
        noticeBox.appendChild(alertBox('warn', '播报总开关已关闭', '队列仍会记录待播内容，但不会自动播报。可在「播报设置」中重新开启。'));
        return;
      }
      if (!displayCfg.channelBrowser && !displayCfg.channelDevboard) {
        noticeBox.appendChild(alertBox('warn', '未启用任何播报渠道', '请在「播报设置」中至少启用本地浏览器播报或开发板播报。'));
        return;
      }
      if (displayCfg.channelBrowser && !speechUnlocked) {
        noticeBox.appendChild(alertBox('info', '浏览器要求先启用一次语音',
          '点击右上角「启用播报」完成一次用户手势授权后，才能自动播报。若浏览器仍拦截，请检查站点声音权限与系统音量。'));
      }
      if (isSilentNow(displayCfg)) {
        noticeBox.appendChild(alertBox('info', '当前处于静默时段',
          '静默时段 ' + displayCfg.silentStart + '–' + displayCfg.silentEnd + ' 内不会自动播报，队列会继续累积；结束后仅自动播报最近生成的待播内容，历史漏播可用「补报」处理。'));
      }
      if (document.visibilityState === 'hidden') {
        noticeBox.appendChild(alertBox('warn', '页面已切到后台',
          '桌面浏览器在后台可能暂停计时器或语音；请保持本页常驻前台，才能稳定播报。'));
      }
    }

    function alertBox(type, title, desc) {
      return U.el('div', { class: 'alert alert-' + type }, [
        U.el('span', { class: 'alert-icon', html: UI.icon(type === 'danger' ? 'alert' : (type === 'warn' ? 'alert' : 'info'), 17) }),
        U.el('div', {}, [
          U.el('div', { class: 'alert-title', text: title }),
          U.el('div', { class: 'small', text: desc })
        ])
      ]);
    }

    /* ---------------- 轮询与播报 ---------------- */
    function startPolling() {
      if (state.pollTimer) return;
      pollPending();
      state.pollTimer = setInterval(pollPending, POLL_MS);
      document.addEventListener('visibilitychange', updateHeader);
      window.addEventListener('beforeunload', function () { stopSpeech(); });
    }

    function pollPending() {
      if (!state.booted || state.polling) return;
      state.polling = true;
      api.broadcastPending({ limit: 20 }).then(function (res) {
        state.polling = false;
        state.counts = res.counts || state.counts;
        if (res.migrationRequired) state.tableReady = false;
        updateHeader();
        if (state.tab === 'queue' && state.loadQueue) state.loadQueue(true);
        var list = res.list || [];
        if (list.length) tryAutoPlay(list);
      }).catch(function (e) {
        state.polling = false;
        if (state.tab === 'queue' && !state.queue.busy) {
          /* 轮询失败不打断页面，仅在控制台留痕 */
          if (window.console) console.warn('broadcast poll failed:', e.message);
        }
      });
    }

    function canAutoPlay() {
      var cfg = state.config || {};
      if (!cfg.enabled || !cfg.channelBrowser) return false;
      if (!speechSupported || !speechUnlocked) return false;
      if (isSilentNow()) return false;
      return true;
    }

    function tryAutoPlay(list) {
      if (!canAutoPlay() || state.playing) return;
      var now = Date.now();
      var fresh = list.filter(function (it) {
        var t = it.createdAt ? new Date(it.createdAt).getTime() : 0;
        if (!t) return true;
        return (now - t) <= AUTO_PLAY_MAX_AGE_MIN * 60 * 1000;
      });
      if (!fresh.length) return;
      playBatch(fresh);
    }

    function playBatch(items) {
      if (state.playing) return;
      state.playing = true;
      var chain = Promise.resolve();
      items.forEach(function (item) {
        chain = chain.then(function () {
          if (!canAutoPlay()) return;
          return playOne(item, true).catch(function () { /* 已回写失败 */ });
        });
      });
      chain.then(function () {
        state.playing = false;
        refreshCounts();
      });
    }

    function playOne(item, auto) {
      var cfg = state.config || {};
      if (!speechSupported) return Promise.reject(new Error('当前浏览器不支持语音播报'));
      if (cfg.beepEnabled) beep();
      return speakText(item.content || '', cfg, cfg.repeat, cfg.intervalSec).then(function () {
        if (item.status === 'pending' || item.status === 'failed') {
          return api.broadcastMark({ id: item.id, status: 'done' }).then(function (res) {
            state.counts = res.counts || state.counts;
            updateHeader();
          });
        }
      }).catch(function (err) {
        if (err && err.cancelled) throw err;
        var msg = (err && err.message) || '播报失败';
        if (item.status === 'pending' || item.status === 'failed') {
          api.broadcastMark({ id: item.id, status: 'failed', error: msg }).then(function (res) {
            state.counts = res.counts || state.counts;
            updateHeader();
          }).catch(function () { /* ignore */ });
        }
        if (!auto) UI.toast(msg, 'error');
        throw err;
      });
    }

    function refreshCounts() {
      if (!state.tableReady) return;
      api.broadcastQueue({ status: 'all', page: 1, pageSize: 1 }).then(function (res) {
        state.counts = res.counts || state.counts;
        updateHeader();
        if (state.tab === 'queue' && state.loadQueue) state.loadQueue(true);
      }).catch(function () { /* ignore */ });
    }

    function manualPlay(item, markDone) {
      if (!speechSupported) { UI.toast('当前浏览器不支持语音播报，请使用 Chrome / Edge 桌面版', 'error'); return; }
      if (!speechUnlocked) { UI.toast('请先点击右上角「启用播报」完成授权', 'error'); return; }
      var cfg = state.config || {};
      if (cfg.beepEnabled) beep();
      var useMark = markDone !== false && (item.status === 'pending' || item.status === 'failed');
      speakText(item.content || '', cfg, cfg.repeat, cfg.intervalSec).then(function () {
        if (useMark) {
          return api.broadcastMark({ id: item.id, status: 'done' }).then(function (res) {
            state.counts = res.counts || state.counts;
            updateHeader();
            if (state.tab === 'queue' && state.loadQueue) state.loadQueue(true);
            UI.toast('已播报', 'success');
          });
        }
        UI.toast('已播报', 'success');
      }).catch(function (err) {
        if (err && err.cancelled) { UI.toast('已停止播报', 'success'); return; }
        UI.toast((err && err.message) || '播报失败', 'error');
      });
    }

    /* ---------------- 播报设置 ---------------- */
    function renderSettings() {
      var cfg = state.draft;
      var body = U.el('div', { class: 'card-body' });

      body.appendChild(U.el('div', { class: 'flex-between', style: { marginBottom: '10px' } }, [
        U.el('div', {}, [
          U.el('div', { class: 'strong', text: '播报渠道与参数' }),
          U.el('div', { class: 'small muted', text: '本地浏览器播报依赖本页常驻；开发板播报为预留能力，当前未接实物。' })
        ]),
        U.el('button', {
          class: 'btn btn-ghost btn-sm', type: 'button', html: UI.icon('megaphone', 15) + '<span>试听当前设置</span>',
          onclick: function () {
            var sample = sampleTextForType(firstEnabledType());
            if (!sample) { UI.toast('请先启用至少一种播报内容', 'error'); return; }
            if (!speechSupported) { UI.toast('当前浏览器不支持语音播报', 'error'); return; }
            if (!speechUnlocked) { UI.toast('请先点击右上角「启用播报」', 'error'); return; }
            if (cfg.beepEnabled) beep();
            speakText(sample, cfg, cfg.repeat, cfg.intervalSec).then(function () { UI.toast('试听完成（参数未保存也会生效）', 'success'); })
              .catch(function (e) { if (!(e && e.cancelled)) UI.toast(e.message, 'error'); });
          }
        })
      ]));

      var grid = U.el('div', { class: 'form-grid two' });

      var enabledSwitch = switchControl('启用播报总开关', cfg.enabled, function (v) { cfg.enabled = v; });
      var browserSwitch = switchControl('本地浏览器播报（Web Speech API）', cfg.channelBrowser, function (v) { cfg.channelBrowser = v; });
      var devboardSwitch = switchControl('开发板播报（预留，未接实物）', cfg.channelDevboard, function (v) { cfg.channelDevboard = v; });

      grid.appendChild(field('总开关', enabledSwitch, '关闭后不再自动播报，队列仍会记录。'));
      grid.appendChild(field('本地浏览器播报', browserSwitch, '需要本页面在桌面浏览器中常驻，关闭浏览器或关闭页面即停止。'));
      grid.appendChild(field('开发板播报', devboardSwitch, '仅保存开关与接口地址。服务端接入点见 lib/broadcast.php → broadcast_devboard_push()。'));

      var endpointInput = U.el('input', { class: 'input', type: 'text', value: cfg.devboardEndpoint || '', placeholder: '如 http://192.168.1.50:8080/broadcast', style: { flex: '1' } });
      endpointInput.addEventListener('input', function () { cfg.devboardEndpoint = this.value; });
      var devboardTestBtn = U.el('button', {
        class: 'btn btn-ghost btn-sm', type: 'button', text: '自检预留接口',
        onclick: function () {
          api.broadcastDevboardTest({ content: '开发板播报自检，这是一条测试内容' }).then(function (res) {
            UI.toast(res.message || '开发板接口已调用', res.ok ? 'success' : 'info');
            if (window.console && res.payload) console.info('broadcast devboard payload:', res.payload);
          }).catch(function (e) { UI.toast(e.message, 'error'); });
        }
      });
      grid.appendChild(field('开发板接口地址', U.el('div', { class: 'inline-form' }, [endpointInput, devboardTestBtn]), '预留字段，当前不会真正推送；接入实物后在此填写开发板 / 网络喇叭的 HTTP 接口，「自检预留接口」可查看占位返回。'));

      body.appendChild(grid);

      /* 音色与节奏 */
      body.appendChild(U.el('h4', { class: 'form-section-title', text: '语速、音量与提示音' }));
      var voiceGrid = U.el('div', { class: 'form-grid two' });

      var rateWrap = U.el('div', { class: 'inline-form' });
      var rateInput = U.el('input', { type: 'range', min: '0.5', max: '2', step: '0.1', value: String(cfg.voiceRate || 1), style: { flex: '1' } });
      var rateText = U.el('span', { class: 'small muted', text: Number(cfg.voiceRate || 1).toFixed(1) + '×' });
      rateInput.addEventListener('input', function () {
        cfg.voiceRate = Number(this.value) || 1;
        rateText.textContent = cfg.voiceRate.toFixed(1) + '×';
      });
      rateWrap.appendChild(rateInput);
      rateWrap.appendChild(rateText);
      voiceGrid.appendChild(field('语速', rateWrap, '0.5× – 2.0×，默认 1.0×。'));

      var volWrap = U.el('div', { class: 'inline-form' });
      var volInput = U.el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(cfg.voiceVolume === undefined ? 1 : cfg.voiceVolume), style: { flex: '1' } });
      var volText = U.el('span', { class: 'small muted', text: Math.round((Number(cfg.voiceVolume === undefined ? 1 : cfg.voiceVolume)) * 100) + '%' });
      volInput.addEventListener('input', function () {
        cfg.voiceVolume = Number(this.value);
        volText.textContent = Math.round(cfg.voiceVolume * 100) + '%';
      });
      volWrap.appendChild(volInput);
      volWrap.appendChild(volText);
      voiceGrid.appendChild(field('音量', volWrap, '0% – 100%。若系统静音，浏览器不会发出声音。'));

      var voiceSel = U.el('select', { class: 'select' });
      voiceSel.appendChild(U.el('option', { value: '', text: voicesCache.length ? '浏览器默认（推荐中文音色）' : '暂未读取到音色，稍后自动刷新' }));
      voicesCache.forEach(function (v) {
        var val = v.voiceURI || v.name;
        var selected = (cfg.voiceURI && val === cfg.voiceURI) || (!cfg.voiceURI && cfg.voiceName && v.name === cfg.voiceName);
        voiceSel.appendChild(U.el('option', { value: val, text: v.name + ' · ' + (v.lang || ''), selected: selected }));
      });
      voiceSel.addEventListener('change', function () {
        var val = this.value;
        cfg.voiceURI = '';
        cfg.voiceName = '';
        if (!val) return;
        for (var i = 0; i < voicesCache.length; i++) {
          if ((voicesCache[i].voiceURI || voicesCache[i].name) === val) {
            cfg.voiceURI = voicesCache[i].voiceURI || '';
            cfg.voiceName = voicesCache[i].name || '';
            cfg.voiceLang = voicesCache[i].lang || 'zh-CN';
            break;
          }
        }
      });
      voiceGrid.appendChild(field('音色', voiceSel, '音色列表来自浏览器与操作系统；不同电脑可选音色不同。'));

      var beepSwitch = switchControl('播报前加提示音', cfg.beepEnabled, function (v) { cfg.beepEnabled = v; });
      voiceGrid.appendChild(field('提示音', beepSwitch, '播放一段短提示音后再播报，便于在嘈杂环境中引起注意。'));

      var repeatInput = U.el('input', { class: 'input', type: 'number', min: '1', max: '5', value: String(cfg.repeat || 1), style: { width: '110px' } });
      repeatInput.addEventListener('input', function () { cfg.repeat = clamp(parseInt(this.value, 10) || 1, 1, 5); });
      voiceGrid.appendChild(field('重复播报次数', repeatInput, '1 – 5 次。'));

      var intervalInput = U.el('input', { class: 'input', type: 'number', min: '1', max: '30', value: String(cfg.intervalSec || 2), style: { width: '110px' } });
      intervalInput.addEventListener('input', function () { cfg.intervalSec = clamp(parseInt(this.value, 10) || 2, 1, 30); });
      voiceGrid.appendChild(field('重复间隔（秒）', intervalInput, '两次播报之间的间隔，1 – 30 秒。'));

      var silentWrap = U.el('div', { class: 'inline-form' });
      var silentStart = U.el('input', { class: 'input', type: 'time', value: cfg.silentStart || '22:00', style: { width: '120px' } });
      silentStart.addEventListener('change', function () { cfg.silentStart = this.value || '22:00'; updateHeader(); });
      var silentEnd = U.el('input', { class: 'input', type: 'time', value: cfg.silentEnd || '08:00', style: { width: '120px' } });
      silentEnd.addEventListener('change', function () { cfg.silentEnd = this.value || '08:00'; updateHeader(); });
      silentWrap.appendChild(U.el('span', { class: 'small muted', text: '从' }));
      silentWrap.appendChild(silentStart);
      silentWrap.appendChild(U.el('span', { class: 'small muted', text: '到' }));
      silentWrap.appendChild(silentEnd);
      silentWrap.appendChild(U.el('span', { class: 'small muted', text: '不自动播报' }));
      voiceGrid.appendChild(field('静默时段', silentWrap, '支持跨天，例如 22:00–08:00。静默期间队列继续累积。'));

      body.appendChild(voiceGrid);

      /* 播报内容 */
      body.appendChild(U.el('h4', { class: 'form-section-title', text: '播报内容与模板' }));
      body.appendChild(U.el('p', { class: 'small muted', text: '按类型勾选需要播报的内容，并编辑模板。占位符会在播报时替换为真实数据，未知占位符原样保留。' }));

      var typeBox = U.el('div');
      Object.keys(state.types || {}).forEach(function (key) {
        typeBox.appendChild(typeRow(key, state.types[key], cfg));
      });
      body.appendChild(typeBox);

      var foot = U.el('div', { class: 'card-foot text-right' }, [
        U.el('button', {
          class: 'btn btn-primary', type: 'button', text: '保存播报设置',
          onclick: function (e) {
            var btn = e.currentTarget;
            UI.btnLoading(btn, true, '保存中…');
            api.broadcastSave(cfg).then(function (res) {
              UI.btnLoading(btn, false);
              state.config = res.config || cfg;
              state.draft = clone(state.config);
              state.types = res.types || state.types;
              state.tableReady = res.tableReady !== false;
              UI.toast('播报设置已保存', 'success');
              renderTab();
            }).catch(function (err) {
              UI.btnLoading(btn, false);
              UI.toast(err.message, 'error');
            });
          }
        })
      ]);
      body.appendChild(foot);
      bodyBox.appendChild(body);
    }

    function firstEnabledType() {
      var cfg = state.draft || state.config || {};
      var keys = Object.keys(state.types || {});
      for (var i = 0; i < keys.length; i++) {
        if (cfg.types && cfg.types[keys[i]] && cfg.types[keys[i]].enabled) return keys[i];
      }
      return keys[0] || '';
    }

    function sampleTextForType(key) {
      var def = state.types && state.types[key];
      if (!def) return '';
      var cfg = state.draft || state.config || {};
      var tpl = cfg.types && cfg.types[key] && cfg.types[key].template ? cfg.types[key].template : def.defaultTemplate;
      return renderTemplate(tpl, def.sample || {});
    }

    function renderTemplate(tpl, vars) {
      return String(tpl || '').replace(/\{(\w+)\}/g, function (m, k) {
        return vars && vars[k] !== undefined ? String(vars[k]) : m;
      });
    }

    function typeRow(key, def, cfg) {
      var item = cfg.types && cfg.types[key] ? cfg.types[key] : { enabled: true, template: def.defaultTemplate };
      cfg.types = cfg.types || {};
      cfg.types[key] = item;

      var row = U.el('div', { style: { borderTop: '1px solid var(--line-2)', paddingTop: '12px', marginTop: '12px' } });
      var head = U.el('div', { class: 'flex-between', style: { gap: '10px', flexWrap: 'wrap' } }, [
        U.el('label', { class: 'switch' }, [
          (function () {
            var cb = U.el('input', { type: 'checkbox', checked: !!item.enabled });
            cb.addEventListener('change', function () { item.enabled = this.checked; });
            return cb;
          })(),
          U.el('span', {}, [
            U.el('strong', { text: def.label }),
            U.el('span', { class: 'small muted', text: '　' + (def.desc || '') })
          ])
        ]),
        U.el('span', { class: 'small muted', text: '示例：' + renderTemplate(item.template, def.sample) })
      ]);
      row.appendChild(head);

      var ta = U.el('textarea', {
        class: 'input', rows: '2', style: { marginTop: '8px', resize: 'vertical', minHeight: '54px' },
        placeholder: def.defaultTemplate
      });
      ta.value = item.template || def.defaultTemplate;
      ta.addEventListener('input', function () { item.template = this.value; preview.textContent = '预览：' + renderTemplate(this.value, def.sample); });
      row.appendChild(ta);

      var chips = U.el('div', { class: 'chip-list', style: { marginTop: '6px' } });
      (def.placeholders || []).forEach(function (ph) {
        chips.appendChild(U.el('button', {
          class: 'btn btn-ghost btn-sm', type: 'button', text: ph,
          style: { minHeight: '24px', padding: '0 8px', fontSize: '11px' },
          onclick: function () {
            var start = ta.selectionStart === undefined ? ta.value.length : ta.selectionStart;
            var end = ta.selectionEnd === undefined ? start : ta.selectionEnd;
            ta.value = ta.value.slice(0, start) + ph + ta.value.slice(end);
            item.template = ta.value;
            ta.focus();
            ta.selectionStart = ta.selectionEnd = start + ph.length;
            preview.textContent = '预览：' + renderTemplate(ta.value, def.sample);
          }
        }));
      });
      row.appendChild(chips);

      var preview = U.el('div', { class: 'small muted', style: { marginTop: '6px' }, text: '预览：' + renderTemplate(item.template, def.sample) });
      row.appendChild(preview);
      return row;
    }

    function switchControl(label, checked, onChange) {
      var cb = U.el('input', { type: 'checkbox', checked: !!checked });
      cb.addEventListener('change', function () { onChange(!!this.checked); updateHeader(); });
      return U.el('label', { class: 'switch' }, [cb, U.el('span', { text: label })]);
    }

    function field(label, control, hint) {
      return U.el('div', { class: 'field' }, [
        U.el('label', { class: 'label', text: label }),
        control,
        hint ? U.el('div', { class: 'hint', text: hint }) : null
      ]);
    }

    /* ---------------- 待播报 ---------------- */
    function renderQueue() {
      if (!state.tableReady) {
        bodyBox.appendChild(migrationCard());
        return;
      }
      var stats = U.el('div', { class: 'stat-grid', style: { gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' } });
      function paintStats() {
        stats.innerHTML = '';
        stats.appendChild(stat('待播报', state.counts.pending || 0, 'warn'));
        stats.appendChild(stat('已播报', state.counts.done || 0, 'success'));
        stats.appendChild(stat('播报失败', state.counts.failed || 0, 'danger'));
        stats.appendChild(stat('已忽略', state.counts.ignored || 0, 'muted'));
      }
      paintStats();
      state.paintQueueStats = paintStats;
      bodyBox.appendChild(stats);

      var card = U.el('div', { class: 'card' });
      var toolbar = U.el('div', { class: 'toolbar', style: { flexWrap: 'wrap' } });
      var statusSel = U.el('select', { class: 'select' });
      [['all', '全部状态'], ['pending', '待播报'], ['done', '已播报'], ['failed', '播报失败'], ['ignored', '已忽略']].forEach(function (o) {
        statusSel.appendChild(U.el('option', { value: o[0], text: o[1], selected: state.queue.status === o[0] }));
      });
      statusSel.addEventListener('change', function () { state.queue.status = this.value; state.queue.page = 1; loadQueue(); });
      toolbar.appendChild(statusSel);

      var sourceSel = U.el('select', { class: 'select' });
      sourceSel.appendChild(U.el('option', { value: 'all', text: '全部来源' }));
      Object.keys(state.types || {}).forEach(function (k) {
        sourceSel.appendChild(U.el('option', { value: k, text: state.types[k].label, selected: state.queue.source === k }));
      });
      sourceSel.addEventListener('change', function () { state.queue.source = this.value; state.queue.page = 1; loadQueue(); });
      toolbar.appendChild(sourceSel);

      toolbar.appendChild(U.el('button', {
        class: 'btn btn-ghost btn-sm', type: 'button', html: UI.icon('refresh', 15) + '<span>刷新</span>',
        onclick: function () { loadQueue(); }
      }));
      toolbar.appendChild(U.el('button', {
        class: 'btn btn-ghost btn-sm', type: 'button', html: UI.icon('search', 15) + '<span>立即扫描</span>',
        onclick: function (e) {
          var btn = e.currentTarget;
          UI.btnLoading(btn, true, '扫描中…');
          api.broadcastSweep().then(function (res) {
            UI.btnLoading(btn, false);
            state.counts = res.counts || state.counts;
            var s = res.sweep || {};
            var msg = '扫描完成：订单入队 ' + (s.orders || 0) + ' 条，出餐取餐入队 ' + (s.meals || 0) + ' 条，运营通提醒入队 ' + (s.ops || 0) + ' 条';
            if (s.pruned) msg += '，清理非白名单出餐 ' + s.pruned + ' 条';
            UI.toast(msg, 'success');
            loadQueue();
          }).catch(function (err) {
            UI.btnLoading(btn, false);
            UI.toast(err.message, 'error');
          });
        }
      }));
      var restoreBtn = U.el('button', {
        class: 'btn btn-ghost btn-sm', type: 'button',
        onclick: function (e) {
          var btn = e.currentTarget;
          UI.confirm({
            title: '恢复误忽略的出餐播报',
            message: '将重新检查被标记为「来源不在播报范围」的出餐记录，符合小程序 / 美团在线点 / 美团到店自取的单子会重新置为待播（旧记录不会自动播放，可手动播放或再次补报）。是否继续？',
            confirmText: '恢复'
          }).then(function (yes) {
            if (!yes) return;
            UI.btnLoading(btn, true, '恢复中…');
            api.broadcastRestoreMeal().then(function (res) {
              UI.btnLoading(btn, false);
              state.counts = res.counts || state.counts;
              updateHeader();
              var msg = '恢复完成：检查 ' + (res.scanned || 0) + ' 条，恢复 ' + (res.restored || 0) + ' 条';
              if (res.skipped) msg += '，仍不符合条件 ' + res.skipped + ' 条';
              UI.toast(msg, 'success');
              loadQueue();
            }).catch(function (err) {
              UI.btnLoading(btn, false);
              UI.toast(err.message, 'error');
            });
          });
        }
      });
      toolbar.appendChild(restoreBtn);
      function paintRestoreBtn() {
        var n = (state.counts && state.counts.ignoredMeal) || 0;
        restoreBtn.innerHTML = UI.icon('refresh', 15) + '<span>恢复误忽略出餐' + (n > 0 ? '（' + n + '）' : '') + '</span>';
      }
      paintRestoreBtn();
      toolbar.appendChild(U.el('span', { class: 'spacer' }));
      var totalBox = U.el('span', { class: 'muted small' });
      toolbar.appendChild(totalBox);
      card.appendChild(toolbar);

      var listBox = U.el('div');
      card.appendChild(listBox);
      bodyBox.appendChild(card);

      state.loadQueue = loadQueue;
      loadQueue();

      function loadQueue(silent) {
        if (state.queue.busy) return;
        state.queue.busy = true;
        if (!silent) {
          listBox.innerHTML = '';
          listBox.appendChild(U.el('div', { class: 'card-body' }, [UI.skeleton(3)]));
        }
        api.broadcastQueue({
          status: state.queue.status, source: state.queue.source,
          page: state.queue.page, pageSize: state.queue.pageSize
        }).then(function (res) {
          state.queue.busy = false;
          state.counts = res.counts || state.counts;
          state.queue.total = res.total || 0;
          totalBox.textContent = '共 ' + state.queue.total + ' 条';
          if (state.paintQueueStats) state.paintQueueStats();
          paintRestoreBtn();
          updateHeader();
          paintQueue(listBox, res.list || []);
        }).catch(function (e) {
          state.queue.busy = false;
          listBox.innerHTML = '';
          listBox.appendChild(UI.errorState({ message: e.message, onRetry: function () { loadQueue(); } }));
        });
      }

      function paintQueue(box, rows) {
        box.innerHTML = '';
        if (!rows.length) {
          box.appendChild(UI.emptyState({
            icon: 'megaphone',
            title: '暂无播报记录',
            desc: '新订单、出餐取餐与运营通截止前 1 小时提醒会自动进入队列；也可在「补报」中按时间范围重新入队。'
          }));
          return;
        }
        var wrap = U.el('div', { class: 'table-wrap' });
        var table = U.el('table', { class: 'data-table', style: { minWidth: '960px' } });
        table.innerHTML = '<thead><tr><th>时间</th><th>来源</th><th>内容摘要</th><th>状态</th><th>失败原因</th><th>操作</th></tr></thead>';
        var tbody = U.el('tbody');
        rows.forEach(function (item) {
          var tr = U.el('tr');
          tr.appendChild(U.el('td', { class: 'small', text: U.fmtTime(item.createdAt) || '—' }));
          tr.appendChild(U.el('td', { class: 'small' }, [
            U.el('div', { text: item.sourceLabel || item.source }),
            U.el('div', { class: 'muted', style: { fontSize: '11px' }, text: item.title || '' })
          ]));
          tr.appendChild(U.el('td', { class: 'small', text: item.content || '—' }));
          var stTd = U.el('td');
          stTd.appendChild(statusBade(item.status, item.statusLabel));
          if (item.attempts) stTd.appendChild(U.el('div', { class: 'muted', style: { fontSize: '11px' }, text: '尝试 ' + item.attempts + ' 次' }));
          tr.appendChild(stTd);
          tr.appendChild(U.el('td', { class: 'small', style: { color: item.lastError ? 'var(--danger)' : 'var(--ink-3)' }, text: item.lastError || '—' }));
          var opTd = U.el('td');
          var ops = U.el('div', { class: 'table-actions' });
          ops.appendChild(U.el('button', {
            class: 'btn-text', type: 'button', text: '播放',
            onclick: function () { manualPlay(item); }
          }));
          if (item.status === 'failed') {
            ops.appendChild(U.el('button', {
              class: 'btn-text', type: 'button', text: '重试',
              onclick: function () {
                api.broadcastMark({ id: item.id, status: 'pending' }).then(function (res) {
                  state.counts = res.counts || state.counts;
                  updateHeader();
                  UI.toast('已重新排队，下一次轮询会自动播报', 'success');
                  loadQueue(true);
                }).catch(function (e) { UI.toast(e.message, 'error'); });
              }
            }));
          }
          if (item.status === 'pending' || item.status === 'failed') {
            ops.appendChild(U.el('button', {
              class: 'btn-text', type: 'button', text: '忽略',
              onclick: function () {
                UI.confirm({ title: '忽略播报', message: '确认忽略这条播报？之后补报不会再次入队。', confirmText: '忽略', danger: true }).then(function (yes) {
                  if (!yes) return;
                  api.broadcastMark({ id: item.id, status: 'ignored' }).then(function (res) {
                    state.counts = res.counts || state.counts;
                    updateHeader();
                    loadQueue(true);
                  }).catch(function (e) { UI.toast(e.message, 'error'); });
                });
              }
            }));
          }
          opTd.appendChild(ops);
          tr.appendChild(opTd);
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
        box.appendChild(wrap);
        if (state.queue.total > state.queue.pageSize) {
          box.appendChild(UI.pagination({
            page: state.queue.page, pageSize: state.queue.pageSize, total: state.queue.total,
            onChange: function (p) { state.queue.page = p; loadQueue(); }
          }));
        }
      }
    }

    function statusBade(status, label) {
      var tone = status === 'done' ? 'success' : (status === 'failed' ? 'danger' : (status === 'pending' ? 'warn' : 'muted'));
      return UI.badge(label || status, tone);
    }

    function stat(label, value, tone) {
      return U.el('div', { class: 'stat-card' }, [
        U.el('div', { class: 'stat-label', text: label }),
        U.el('div', { style: { margin: '6px 0 2px' } }, [UI.badge(String(value), tone)]),
        U.el('div', { class: 'stat-sub', text: '条' })
      ]);
    }

    function migrationCard() {
      return U.el('div', { class: 'card' }, [
        U.el('div', { class: 'card-body' }, [
          U.el('h4', { class: 'form-section-title', text: '需要先执行数据库迁移' }),
          U.el('p', { text: '播报队列表尚未创建。请在数据库中执行：' }),
          U.el('pre', { class: 'small', style: { background: 'var(--card-2)', padding: '10px', borderRadius: '8px', overflow: 'auto' }, text: 'web/migrations/20261209_broadcast_queue.sql' }),
          U.el('p', { class: 'small muted', text: '执行完成后点击右上角「刷新」或重新打开本页。新安装站点直接使用更新后的 schema.sql 即可。' })
        ])
      ]);
    }

    /* ---------------- 播报测试 ---------------- */
    function renderTest() {
      var body = U.el('div', { class: 'card-body' });
      body.appendChild(U.el('h4', { class: 'form-section-title', text: '播报测试' }));
      body.appendChild(U.el('p', { class: 'small muted', text: '选择一种类型或直接输入文字，点击「播放测试」立刻播报一次。测试内容不会进入正式队列，也不改变待播报状态。' }));

      var sel = U.el('select', { class: 'select', style: { maxWidth: '320px' } });
      sel.appendChild(U.el('option', { value: 'custom', text: '自定义文字' }));
      Object.keys(state.types || {}).forEach(function (k) {
        sel.appendChild(U.el('option', { value: k, text: state.types[k].label }));
      });
      body.appendChild(field('类型', sel, '选择类型后会自动填入该类型的示例文案，可继续编辑。'));

      var ta = U.el('textarea', { class: 'input', rows: '4', style: { resize: 'vertical', minHeight: '90px' }, placeholder: '请输入要播报的文字，例如：测试播报，请忽略。' });
      ta.value = '测试播报，请忽略。';
      body.appendChild(U.el('div', { class: 'field' }, [U.el('label', { class: 'label', text: '播报文字' }), ta]));

      function fillByType(key) {
        if (key === 'custom') return;
        var def = state.types && state.types[key];
        if (!def) return;
        var cfg = state.draft || state.config || {};
        var tpl = cfg.types && cfg.types[key] && cfg.types[key].template ? cfg.types[key].template : def.defaultTemplate;
        ta.value = renderTemplate(tpl, def.sample || {});
      }
      sel.addEventListener('change', function () { fillByType(this.value); });

      body.appendChild(U.el('div', { class: 'inline-form', style: { marginTop: '4px' } }, [
        U.el('button', {
          class: 'btn btn-primary', type: 'button', html: UI.icon('megaphone', 15) + '<span>播放测试</span>',
          onclick: function () {
            var text = String(ta.value || '').trim();
            if (!text) { UI.toast('请先输入播报文字', 'error'); return; }
            if (!speechSupported) { UI.toast('当前浏览器不支持语音播报，请使用 Chrome / Edge 桌面版', 'error'); return; }
            if (!speechUnlocked) { UI.toast('请先点击右上角「启用播报」完成授权', 'error'); return; }
            var cfg = state.draft || state.config || {};
            if (cfg.beepEnabled) beep();
            speakText(text, cfg, cfg.repeat, cfg.intervalSec).then(function () { UI.toast('测试播报完成', 'success'); })
              .catch(function (e) { if (!(e && e.cancelled)) UI.toast(e.message, 'error'); });
          }
        }),
        U.el('button', {
          class: 'btn btn-ghost', type: 'button', text: '停止',
          onclick: function () { stopSpeech(); UI.toast('已停止', 'success'); }
        }),
        U.el('span', { class: 'small muted', text: '使用「播报设置」中当前页面上的参数（未保存也会生效）。' })
      ]));
      bodyBox.appendChild(body);
    }

    /* ---------------- 补报 ---------------- */
    function renderBackfill() {
      if (!state.tableReady) {
        bodyBox.appendChild(migrationCard());
        return;
      }
      var body = U.el('div', { class: 'card-body' });
      body.appendChild(U.el('h4', { class: 'form-section-title', text: '补报' }));
      body.appendChild(U.el('p', { class: 'small muted', text: '选择时间范围，把这段时间漏播的订单、出餐取餐与运营通逾期提醒重新加入播报队列。按业务主键去重：已播报 / 已忽略的不会重复入队，失败项会重新排队。' }));

      var now = new Date();
      var start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
      var startInput = U.el('input', { class: 'input', type: 'datetime-local', value: datetimeLocal(start), style: { maxWidth: '230px' } });
      var endInput = U.el('input', { class: 'input', type: 'datetime-local', value: datetimeLocal(now), style: { maxWidth: '230px' } });
      body.appendChild(U.el('div', { class: 'form-grid two' }, [
        field('开始时间', startInput, '按订单时间（预计出餐/取餐时间）、出餐时间与运营通截止时间筛选。'),
        field('结束时间', endInput, '范围最长 31 天。')
      ]));

      var quick = U.el('div', { class: 'inline-form', style: { margin: '4px 0 10px' } });
      function setRange(from, to) {
        startInput.value = datetimeLocal(from);
        endInput.value = datetimeLocal(to);
      }
      quick.appendChild(U.el('button', {
        class: 'btn btn-ghost btn-sm', type: 'button', text: '最近 1 小时',
        onclick: function () { var e = new Date(); setRange(new Date(e.getTime() - 3600000), e); }
      }));
      quick.appendChild(U.el('button', {
        class: 'btn btn-ghost btn-sm', type: 'button', text: '今天',
        onclick: function () { var e = new Date(); setRange(new Date(e.getFullYear(), e.getMonth(), e.getDate(), 0, 0, 0), e); }
      }));
      quick.appendChild(U.el('button', {
        class: 'btn btn-ghost btn-sm', type: 'button', text: '最近 24 小时',
        onclick: function () { var e = new Date(); setRange(new Date(e.getTime() - 86400000), e); }
      }));
      quick.appendChild(U.el('button', {
        class: 'btn btn-ghost btn-sm', type: 'button', text: '昨天',
        onclick: function () {
          var d = new Date(); var y = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 0, 0, 0);
          var y2 = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0);
          setRange(y, y2);
        }
      }));
      body.appendChild(quick);

      var resultBox = U.el('div');
      var runBtn = U.el('button', {
        class: 'btn btn-primary', type: 'button', html: UI.icon('refresh', 15) + '<span>开始补报</span>',
        onclick: function (e) {
          var btn = e.currentTarget;
          var s = String(startInput.value || '').trim();
          var en = String(endInput.value || '').trim();
          if (!s || !en) { UI.toast('请选择开始与结束时间', 'error'); return; }
          if (s >= en) { UI.toast('开始时间必须早于结束时间', 'error'); return; }
          UI.confirm({
            title: '确认补报',
            message: '将把 ' + s.replace('T', ' ') + ' 至 ' + en.replace('T', ' ') + ' 之间漏播的内容重新入队，是否继续？',
            confirmText: '开始补报'
          }).then(function (yes) {
            if (!yes) return;
            UI.btnLoading(btn, true, '补报中…');
            api.broadcastBackfill({ start: s.replace('T', ' '), end: en.replace('T', ' ') }).then(function (res) {
              UI.btnLoading(btn, false);
              state.counts = res.counts || state.counts;
              updateHeader();
              paintBackfillResult(resultBox, res);
              UI.toast('补报完成', 'success');
            }).catch(function (err) {
              UI.btnLoading(btn, false);
              UI.toast(err.message, 'error');
            });
          });
        }
      });
      body.appendChild(U.el('div', { class: 'inline-form' }, [runBtn]));
      body.appendChild(resultBox);
      bodyBox.appendChild(body);
    }

    function datetimeLocal(d) {
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    }

    function paintBackfillResult(box, res) {
      box.innerHTML = '';
      var card = U.el('div', { style: { marginTop: '14px', borderTop: '1px solid var(--line-2)', paddingTop: '12px' } });
      card.appendChild(U.el('div', { class: 'strong', text: '补报结果 · ' + (res.start || '') + ' 至 ' + (res.end || '') }));
      card.appendChild(resultTable('订单', res.orders || {}));
      card.appendChild(resultTable('出餐取餐', res.meals || {}));
      card.appendChild(resultTable('运营通提醒', res.ops || {}));
      box.appendChild(card);
    }

    function resultTable(label, r) {
      var wrap = U.el('div', { class: 'table-wrap', style: { marginTop: '8px' } });
      var table = U.el('table', { class: 'data-table', style: { minWidth: '620px' } });
      table.innerHTML = '<thead><tr><th>类型</th><th>扫描</th><th>新入队</th><th>失败重排</th><th>跳过（已播/已忽略）</th><th>跳过（队列中）</th><th>跳过（未启用）</th><th>跳过（不匹配）</th></tr></thead>';
      var tr = U.el('tr');
      [label, r.scanned || 0, r.inserted || 0, r.requeued || 0, r.skippedPlayed || 0, r.skippedQueued || 0, r.skippedDisabled || 0, r.skippedOther || 0].forEach(function (v, i) {
        tr.appendChild(U.el('td', { class: i === 0 ? 'strong' : '', text: String(v) }));
      });
      table.appendChild(U.el('tbody', {}, [tr]));
      wrap.appendChild(table);
      return wrap;
    }
  };
})();
