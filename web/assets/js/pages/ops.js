/* 员工端 — 运营提醒（塔塔运营通只读同步） */
(function () {
  'use strict';

  window.Pages = window.Pages || {};

  var CATS = [
    { key: 'all', label: '全部' },
    { key: 'todo', label: '待办' },
    { key: 'rectify', label: '整改' }
  ];
  var CAT_META = {
    todo: { label: '待办', cls: 'info' },
    rectify: { label: '整改', cls: 'warn' }
  };

  window.Pages['ops'] = function () {
    var state = {
      status: 'unread', category: 'all', overdueOnly: false,
      page: 1, pageSize: 50, rows: [], total: 0,
      counts: {}, categories: {},
      updatedAt: null, sync: null, canViewReports: false,
      migrationRequired: false, loading: true, error: ''
    };
    var main = Layout.staffShell({ title: '运营通待办任务', active: 'profile' }, UI.skeleton(3));

    /* 摘要用于同步时间、运营通域名与诊断周报入口权限 */
    api.cached('ops.summary:' + cacheScope(), 30000, api.opsSummary).then(function (res) {
      res = res || {};
      state.sync = res.sync || null;
      state.canViewReports = !!res.canViewReports;
      if (res.updatedAt) state.updatedAt = res.updatedAt;
      if (res.counts) state.counts = res.counts;
      if (res.categories) state.categories = res.categories;
      fetch();
    }).catch(function () {
      fetch();
    });

    function cacheScope() {
      var ses = Auth.current() || {};
      return String(ses.accountId || ses.staffId || '');
    }

    function fetch() {
      state.loading = true;
      if (!state.rows.length) paint();
      api.opsReminders({
        status: state.status,
        category: state.category,
        overdueOnly: state.overdueOnly,
        page: state.page,
        pageSize: state.pageSize
      }).then(function (res) {
        res = res || {};
        state.migrationRequired = !!res.migrationRequired;
        if (res.counts) state.counts = res.counts;
        if (res.categories) state.categories = res.categories;
        if (res.updatedAt) state.updatedAt = res.updatedAt;
        state.total = parseInt(res.total, 10) || 0;
        var list = res.list || [];
        state.rows = state.page === 1 ? list : state.rows.concat(list);
        state.loading = false;
        state.error = '';
        paint();
      }).catch(function (e) {
        state.loading = false;
        state.error = e.message || '加载失败';
        paint();
      });
    }

    function reload() {
      state.page = 1;
      state.rows = [];
      fetch();
    }

    function paint() {
      main.innerHTML = '';
      main.appendChild(renderHeader());
      if (state.error) {
        main.appendChild(UI.errorState({ message: state.error, onRetry: reload }));
        return;
      }
      if (state.migrationRequired) {
        main.appendChild(migrationCard());
        return;
      }
      main.appendChild(renderFilters());
      if (state.loading && !state.rows.length) {
        main.appendChild(UI.skeleton(4));
        return;
      }
      if (!state.rows.length) {
        main.appendChild(UI.emptyState({
          icon: 'check',
          title: state.status === 'handled' ? '暂无已处理待办任务' : '暂无运营通待办任务',
          desc: state.status === 'handled'
            ? '被运营通标记完成或已撤销的提醒会出现在这里。'
            : (state.overdueOnly ? '当前没有逾期提醒。' : '运营通暂未同步到待办，稍后再来看看。')
        }));
        return;
      }
      main.appendChild(renderList());
    }

    function renderHeader() {
      var wrap = U.el('div');
      var head = U.el('div', { class: 'page-head' }, [
        U.el('p', { text: '来自塔塔运营通的待办、整改、预警与通知，只读同步；处理仍需回到运营通完成。' })
      ]);
      if (state.canViewReports) {
        head.appendChild(U.el('div', { class: 'page-actions' }, [
          U.el('a', { class: 'btn btn-ghost btn-sm', href: 'ops-report.html', text: '诊断周报' })
        ]));
      }
      wrap.appendChild(head);

      if (state.sync && !state.sync.configured) {
        wrap.appendChild(U.el('div', { class: 'alert alert-info' }, [
          U.el('span', { class: 'alert-icon', html: UI.icon('alert', 17) }),
          U.el('div', {}, [
            U.el('div', { class: 'alert-title', text: '运营通账号未配置' }),
            U.el('div', { text: '请联系管理员在服务器环境变量中设置 OPS_GZT_ACCOUNT / OPS_GZT_PASSWORD 后再同步。' })
          ])
        ]));
      }

      var meta = U.el('div', { class: 'card', style: { marginBottom: '10px' } });
      var body = U.el('div', {
        class: 'card-body',
        style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }
      });
      body.appendChild(U.el('div', {}, [
        U.el('div', {
          class: 'small',
          style: { fontWeight: '600' },
          text: '未处理 ' + (state.counts.pending || 0) + ' · 已逾期 ' + (state.counts.overdue || 0)
        }),
        U.el('div', {
          class: 'small muted',
          text: '数据更新于 ' + (state.updatedAt ? U.fmtTime(state.updatedAt) : '尚未同步')
        })
      ]));
      body.appendChild(state.sync && state.sync.configured
        ? UI.badge('只读同步', 'info')
        : UI.badge('未配置账号', 'warn'));
      meta.appendChild(body);
      wrap.appendChild(meta);
      return wrap;
    }

    function renderFilters() {
      var card = U.el('div', { class: 'card', style: { marginBottom: '10px' } });

      var seg = U.el('div', { class: 'mail-seg' });
      [['unread', '未处理'], ['handled', '已处理']].forEach(function (t) {
        seg.appendChild(U.el('button', {
          class: 'mail-seg-btn' + (state.status === t[0] ? ' active' : ''),
          type: 'button',
          text: t[1] + '（' + (t[0] === 'unread' ? (state.counts.pending || 0) : (state.counts.resolved || 0)) + '）',
          onclick: function () {
            if (state.status === t[0]) return;
            state.status = t[0];
            reload();
          }
        }));
      });
      card.appendChild(U.el('div', { style: { padding: '12px 12px 0' } }, [seg]));

      var tabs = U.el('div', { class: 'tabs', style: { padding: '0 12px', margin: '8px 0 0' } });
      CATS.forEach(function (c) {
        var n = c.key === 'all' ? (state.counts.pending || 0) : ((state.categories[c.key] || {}).total || 0);
        tabs.appendChild(U.el('button', {
          class: 'tab' + (state.category === c.key ? ' active' : ''),
          type: 'button',
          text: c.label + (state.status === 'unread' && n ? ' ' + n : ''),
          onclick: function () {
            if (state.category === c.key) return;
            state.category = c.key;
            reload();
          }
        }));
      });
      card.appendChild(tabs);

      var bar = U.el('div', {
        style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '10px 12px' }
      });
      bar.appendChild(U.el('button', {
        class: 'btn btn-sm ' + (state.overdueOnly ? 'btn-primary' : 'btn-ghost'),
        type: 'button',
        html: UI.icon('alert', 14) + '<span>只看逾期</span>',
        onclick: function () {
          state.overdueOnly = !state.overdueOnly;
          reload();
        }
      }));
      bar.appendChild(U.el('span', {
        class: 'small muted',
        text: '共 ' + state.total + ' 条' + (state.status === 'handled' ? '（近 30 天）' : '')
      }));
      card.appendChild(bar);
      return card;
    }

    function renderList() {
      var wrap = U.el('div');
      var card = U.el('div', { class: 'card' });
      state.rows.slice().sort(sortRows).forEach(function (r) {
        card.appendChild(renderRow(r));
      });
      wrap.appendChild(card);

      if (state.rows.length < state.total) {
        var more = U.el('button', {
          class: 'btn btn-ghost btn-sm',
          type: 'button',
          style: { display: 'block', margin: '12px auto 0' },
          text: '加载更多'
        });
        more.addEventListener('click', function () {
          if (state.loading) return;
          more.disabled = true;
          more.textContent = '加载中…';
          state.page += 1;
          fetch();
        });
        wrap.appendChild(more);
      }
      return wrap;
    }

    function sortRows(a, b) {
      var aa = a.active ? 1 : 0;
      var bb = b.active ? 1 : 0;
      if (aa !== bb) return bb - aa;
      var ao = a.overdue ? 1 : 0;
      var bo = b.overdue ? 1 : 0;
      if (ao !== bo) return bo - ao;
      return String(a.deadlineAt || '9999-12-31').localeCompare(String(b.deadlineAt || '9999-12-31'));
    }

    function renderRow(r) {
      var cat = CAT_META[r.category] || { label: r.typeLabel || '提醒', cls: 'muted' };
      var left = U.el('div', { class: 'data-row-main' });
      left.appendChild(U.el('div', { class: 'data-row-title', text: r.title || '（无标题）' }));

      var chips = U.el('div', { class: 'chip-line', style: { marginTop: '5px' } });
      chips.appendChild(UI.badge(cat.label, cat.cls));
      if (r.typeLabel && r.typeLabel !== cat.label) chips.appendChild(UI.badge(r.typeLabel, 'muted'));
      if (r.overdue && r.active) chips.appendChild(UI.badge(r.overdueDays > 0 ? '逾期 ' + r.overdueDays + ' 天' : '已逾期', 'danger'));
      if (!r.active) chips.appendChild(UI.badge('已处理', 'success'));
      left.appendChild(chips);

      var meta = [r.deadlineAt ? '截止 ' + shortTime(r.deadlineAt) : '无截止时间'];
      var progress = progressText(r.detail);
      if (progress) meta.push(progress);
      if (!r.active && r.resolvedAt) meta.push('处理于 ' + shortTime(r.resolvedAt));
      left.appendChild(U.el('div', { class: 'data-row-meta', text: meta.join(' · ') }));

      var right = U.el('div', { class: 'data-row-actions' });
      if (r.jumpUrl) right.appendChild(U.el('span', { class: 'small muted nowrap', text: '运营通' }));
      right.appendChild(U.el('span', { class: 'muted', html: UI.icon('chevronRight', 16) }));

      var row = U.el('div', { class: 'data-row data-row-link', role: 'button', tabindex: '0' }, [left, right]);
      row.addEventListener('click', function () { openDetail(r); });
      row.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r); }
      });
      return row;
    }

    function openDetail(r) {
      var cat = CAT_META[r.category] || { label: r.typeLabel || '提醒', cls: 'muted' };
      var body = U.el('div');

      var chips = U.el('div', { class: 'chip-line', style: { marginBottom: '10px' } });
      chips.appendChild(UI.badge(cat.label, cat.cls));
      if (r.typeLabel && r.typeLabel !== cat.label) chips.appendChild(UI.badge(r.typeLabel, 'muted'));
      if (r.overdue && r.active) chips.appendChild(UI.badge(r.overdueDays > 0 ? '逾期 ' + r.overdueDays + ' 天' : '已逾期', 'danger'));
      body.appendChild(chips);

      body.appendChild(U.el('div', {
        style: { fontSize: '15px', fontWeight: '600', lineHeight: '1.5', marginBottom: '8px' },
        text: r.title || '（无标题）'
      }));

      var list = U.el('div', { class: 'info-list' });
      addInfo(list, '类型', cat.label + (r.typeLabel && r.typeLabel !== cat.label ? ' · ' + r.typeLabel : ''));
      addInfo(list, '状态', r.statusLabel || (r.active ? '待处理' : '已处理'));
      addInfo(list, '截止时间', r.deadlineAt ? U.fmtTime(r.deadlineAt) : '未提供');
      if (r.beginAt) addInfo(list, '开始时间', U.fmtTime(r.beginAt));
      var progress = progressText(r.detail);
      if (progress) addInfo(list, '清单进度', progress);
      if (!r.active && r.resolvedAt) addInfo(list, '处理时间', U.fmtTime(r.resolvedAt));
      var names = (r.detail && r.detail.worksheetNames) || [];
      if (names.length) addInfo(list, '检查表', names.join('、'), true);
      var desc = detailText(r.detail);
      if (desc) addInfo(list, '详情', desc, true);
      body.appendChild(list);

      var link = appLink(r);
      var scheme = /^om-fundation:/i.test(link);
      var detail = /^om-fundation:\/\/taskdetail\//i.test(link);
      if (detail) addInfo(list, '跳转方式', '运营通 App 任务详情（om-fundation://taskdetail/任务ID/检查表ID）', true);
      if (scheme) addInfo(list, '打开说明', '已安装运营通会直接打开 App；未安装请向门店管理获取安装包。', true);
      var footer = [];
      if (link) {
        footer.push({
          text: detail ? '前往运营通处理' : (scheme ? '打开运营通' : '查看原链接'),
          class: 'btn-primary',
          onClick: function () {
            openLink(link);
            return false;
          }
        });
        if (scheme && link !== 'om-fundation://') {
          footer.push({
            text: '打开运营通首页', class: 'btn-ghost',
            onClick: function () {
              openLink('om-fundation://');
              return false;
            }
          });
        }
      }
      footer.push({ text: '关闭', class: 'btn-ghost' });
      UI.openModal({ title: '提醒详情', body: body, footer: footer });
    }

    function addInfo(list, label, value, block) {
      list.appendChild(U.el('div', { class: 'info-row' + (block ? ' block' : '') }, [
        U.el('span', { class: 'info-label', text: label }),
        U.el('span', {
          class: 'info-value',
          style: block ? { whiteSpace: 'pre-wrap' } : null,
          text: value
        })
      ]));
    }

    function migrationCard() {
      var card = U.el('div', { class: 'card' });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('div', { class: 'card-title', text: '需要完成数据库迁移' })
      ]));
      card.appendChild(U.el('div', { class: 'card-body' }, [
        U.el('p', {
          class: 'small muted',
          style: { margin: 0 },
          text: '运营通待办任务数据表尚未创建，请先执行 web/migrations/20261207_ops_reminder_diagnostic.sql，再刷新本页。'
        })
      ]));
      return card;
    }

    function shortTime(v) {
      var s = U.fmtTime(v);
      return s ? s.slice(5) : '';
    }

    function progressText(detail) {
      if (!detail) return '';
      var total = Number(detail.worksheetCount);
      if (!isNaN(total) && total > 0) {
        var done = Number(detail.finishWorksheetCount);
        return '清单 ' + (isNaN(done) ? 0 : done) + '/' + total;
      }
      if (detail.pendingItemCount !== undefined && detail.pendingItemCount !== null && detail.pendingItemCount !== '') {
        return '待完成 ' + detail.pendingItemCount + ' 项';
      }
      return '';
    }

    function detailText(d) {
      if (!d) return '';
      var parts = [];
      if (d.taskDesc) parts.push(String(d.taskDesc));
      if (d.content) {
        var content = String(d.content);
        if (parts.indexOf(content) < 0) parts.push(content);
      }
      if (d.productName) parts.push('产品：' + d.productName);
      if (d.productionDate) parts.push('生产日期：' + d.productionDate);
      if (d.expirationDate) parts.push('到期时间：' + d.expirationDate);
      if (d.alarmLevel) parts.push('预警级别：' + d.alarmLevel);
      return parts.join('\n');
    }

    function appLink(r) {
      var jump = r && r.jumpUrl ? String(r.jumpUrl) : '';
      if (/^om-fundation:\/\//i.test(jump)) return jump;
      if (/^https?:\/\//i.test(jump)) return jump;
      if (jump) {
        var path = jump.replace(/^\/+/, '');
        if (/^(taskdetail\/|disinfectionTaskDetail\/|OnSiteDisinfectionTaskDetail\/|MaturityMaterialDeal(?:$|\?)|RectificationTask(?:$|\?)|SelfTaskDetailStrategy(?:$|\?)|PatrolTaskDetailStrategy(?:$|\?))/i.test(path)) {
          return 'om-fundation://' + path;
        }
      }
      if (r && (r.category === 'todo' || r.category === 'rectify')) return 'om-fundation://';
      return '';
    }

    function openLink(url) {
      if (!url) return;
      if (/^om-fundation:/i.test(url)) {
        window.location.href = url;
        return;
      }
      window.open(url, '_blank', 'noopener');
    }
  };
})();
