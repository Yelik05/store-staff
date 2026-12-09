/* ui-polish.js — 员工端视觉增强：数字滚动与克制动效编排
   仅做表现增强，不修改业务数据与交互逻辑；用户关闭动效时完全不执行。 */
(function () {
  'use strict';

  var reduce = false;
  try { reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { reduce = false; }
  if (reduce || !window.MutationObserver || !window.requestAnimationFrame) return;

  var SELECTOR = [
    '.hero-stat strong',
    '.sum-value',
    '.salary-amount',
    'body[data-page="ops-report"] .card-body strong'
  ].join(',');

  var DURATION = 440;
  var running = new WeakMap();

  function parseNumber(text) {
    var raw = String(text == null ? '' : text).trim();
    if (!raw || raw.indexOf('*') >= 0) return null;
    var m = /^([^\d\-+]*)(-?[\d,]+(?:\.\d+)?)(%?)(.*)$/.exec(raw);
    if (!m) return null;
    var num = Number(m[2].replace(/,/g, ''));
    if (!isFinite(num)) return null;
    return {
      prefix: m[1], number: num, percent: m[3], suffix: m[4],
      decimals: (m[2].split('.')[1] || '').length,
      grouped: m[2].indexOf(',') >= 0, raw: raw
    };
  }

  function format(value, info) {
    var n = info.decimals
      ? Number(value).toFixed(info.decimals)
      : String(Math.round(value));
    if (info.grouped) {
      var parts = n.split('.');
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      n = parts.join('.');
    }
    return info.prefix + n + info.percent + info.suffix;
  }

  function ease(t) { return 1 - Math.pow(1 - t, 3); }

  function animate(el, info) {
    var prev = running.get(el);
    if (prev) window.cancelAnimationFrame(prev.raf);

    var from = 0;
    var prevRaw = el.getAttribute('data-count-value');
    if (prevRaw) {
      var p = parseNumber(prevRaw);
      if (p) from = p.number;
    }
    if (Math.abs(info.number - from) < 0.001) {
      el.textContent = info.raw;
      el.setAttribute('data-count-value', info.raw);
      return;
    }

    var start = null;
    var state = { raf: 0 };
    running.set(el, state);
    el.setAttribute('data-counting', '1');

    function frame(ts) {
      if (!el.isConnected) {
        running.delete(el);
        el.removeAttribute('data-counting');
        return;
      }
      if (start === null) start = ts;
      var p = Math.min(1, (ts - start) / DURATION);
      el.textContent = format(from + (info.number - from) * ease(p), info);
      if (p < 1) {
        state.raf = window.requestAnimationFrame(frame);
      } else {
        el.textContent = info.raw;
        el.setAttribute('data-count-value', info.raw);
        el.removeAttribute('data-counting');
        running.delete(el);
      }
    }
    state.raf = window.requestAnimationFrame(frame);
  }

  function scan(root) {
    var nodes;
    try { nodes = root.querySelectorAll(SELECTOR); } catch (e) { return; }
    Array.prototype.forEach.call(nodes, function (el) {
      if (el.getAttribute('data-counting') === '1') return;
      var info = parseNumber(el.textContent);
      if (!info || info.raw.length > 14) return;
      if (el.getAttribute('data-count-value') === info.raw) return;
      animate(el, info);
    });
  }

  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    window.requestAnimationFrame(function () {
      queued = false;
      scan(document.body);
    });
  }

  function boot() {
    scan(document.body);
    var mo = new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var r = records[i];
        if (r.type === 'childList') { schedule(); return; }
        if (r.type === 'characterData') {
          var p = r.target && r.target.parentNode;
          if (p && p.closest && p.closest(SELECTOR)) { schedule(); return; }
        }
      }
    });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
