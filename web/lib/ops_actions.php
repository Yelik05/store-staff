<?php
/* ops_actions.php — 运营通提醒 / 诊断周报 / 运营通配置 API */

require_once __DIR__ . '/ops_sync.php';
require_once __DIR__ . '/ops_feishu.php';

function ops_viewer_can_reports($acc)
{
    /* 店长（superadmin）与店助/管理组（admin）均可查看诊断周报。 */
    return $acc && in_array((string)$acc['role'], array('admin', 'superadmin'), true);
}

function ops_updated_at()
{
    try {
        $row = db()->query("SELECT MAX(last_success_at) AS t FROM ops_sync_state WHERE task IN ('reminders','reports')")->fetch();
        if ($row && !empty($row['t'])) return $row['t'];
        $row = db()->query("SELECT MAX(last_finished_at) AS t FROM ops_sync_state WHERE task IN ('reminders','reports')")->fetch();
        return $row && !empty($row['t']) ? $row['t'] : null;
    } catch (Throwable $e) {
        return null;
    }
}

function ops_counts()
{
    $empty = array('unread' => 0, 'overdue' => 0, 'pending' => 0, 'resolved' => 0);
    if (!ops_sync_tables_ready()) return $empty;
    try {
        $row = db()->query("SELECT COALESCE(SUM(is_active = 1 AND overdue = 0), 0) AS unread, COALESCE(SUM(is_active = 1 AND overdue = 1), 0) AS overdue, COALESCE(SUM(is_active = 1), 0) AS pending, COALESCE(SUM(is_active = 0 AND resolved_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)), 0) AS resolved FROM ops_reminders WHERE category IN ('todo','rectify')")->fetch();
        return array(
            'unread' => (int)$row['unread'],
            'overdue' => (int)$row['overdue'],
            'pending' => (int)$row['pending'],
            'resolved' => (int)$row['resolved']
        );
    } catch (Throwable $e) {
        return $empty;
    }
}

function ops_category_counts()
{
    $out = array();
    if (!ops_sync_tables_ready()) return $out;
    try {
        $rows = db()->query("SELECT category, COUNT(*) AS total, COALESCE(SUM(overdue = 1), 0) AS overdue FROM ops_reminders WHERE is_active = 1 AND category IN ('todo','rectify') GROUP BY category")->fetchAll();
        foreach ($rows as $r) {
            $out[$r['category']] = array('total' => (int)$r['total'], 'overdue' => (int)$r['overdue']);
        }
    } catch (Throwable $e) {
        /* ignore */
    }
    return $out;
}

function ops_notice_unread()
{
    if (!ops_sync_tables_ready()) return 0;
    try {
        $st = db()->prepare("SELECT last_detail FROM ops_sync_state WHERE task = 'reminders'");
        $st->execute();
        $raw = (string)$st->fetchColumn();
        $detail = $raw !== '' ? json_decode($raw, true) : null;
        return is_array($detail) && isset($detail['noticeUnread']) ? (int)$detail['noticeUnread'] : 0;
    } catch (Throwable $e) {
        return 0;
    }
}

function ops_reminder_out($row)
{
    $detail = null;
    if (!empty($row['detail_json'])) {
        $detail = json_decode((string)$row['detail_json'], true);
        if (!is_array($detail)) $detail = null;
    }
    return array(
        'id' => (int)$row['id'],
        'key' => $row['business_key'],
        'source' => $row['source'],
        'category' => $row['category'],
        'title' => $row['title'],
        'typeLabel' => $row['type_label'],
        'status' => $row['status'],
        'statusLabel' => $row['status_label'],
        'deadlineAt' => $row['deadline_at'],
        'beginAt' => $row['begin_at'],
        'overdue' => (int)$row['overdue'] === 1,
        'overdueDays' => (int)$row['overdue_days'],
        'shopId' => $row['shop_id'],
        'jumpUrl' => $row['jump_url'],
        'actionKey' => $row['action_key'],
        'active' => (int)$row['is_active'] === 1,
        'firstSeenAt' => $row['first_seen_at'],
        'lastSeenAt' => $row['last_seen_at'],
        'resolvedAt' => $row['resolved_at'],
        'updatedAt' => $row['updated_at'],
        'detail' => $detail
    );
}

function ops_report_out($row)
{
    $report = null;
    if (!empty($row['report_json'])) {
        $report = json_decode((string)$row['report_json'], true);
        if (!is_array($report)) $report = null;
    }
    return array(
        'id' => (int)$row['id'],
        'key' => $row['business_key'],
        'shopId' => $row['shop_id'],
        'periodStart' => $row['period_start'],
        'periodEnd' => $row['period_end'],
        'score' => $row['score'] === null ? null : (float)$row['score'],
        'level' => $row['level'],
        'levelLabel' => $row['level_label'],
        'report' => $report,
        'updatedAt' => $row['updated_at']
    );
}

function ops_latest_report()
{
    if (!ops_sync_tables_ready()) return null;
    try {
        $row = db()->query('SELECT * FROM ops_diagnostic_reports ORDER BY period_start DESC, id DESC LIMIT 1')->fetch();
        return $row ? ops_report_out($row) : null;
    } catch (Throwable $e) {
        return null;
    }
}

/* ---------------- API ---------------- */

function api_ops_summary($in)
{
    $acc = require_login();
    $canReports = ops_viewer_can_reports($acc);
    return array(
        'counts' => ops_counts(),
        'categories' => ops_category_counts(),
        'noticeUnread' => ops_notice_unread(),
        'updatedAt' => ops_updated_at(),
        'canViewReports' => $canReports,
        'latestReport' => $canReports ? ops_latest_report() : null,
        'sync' => ops_sync_public_config(false),
        'readonly' => true
    );
}

function api_ops_reminders($in)
{
    require_login();
    if (!ops_sync_tables_ready()) {
        return array(
            'list' => array(), 'total' => 0, 'page' => 1, 'pageSize' => 20,
            'counts' => ops_counts(), 'categories' => array(), 'updatedAt' => null,
            'migrationRequired' => true
        );
    }
    $status = isset($in['status']) ? (string)$in['status'] : 'unread';
    if (!in_array($status, array('unread', 'handled', 'all'), true)) $status = 'unread';
    $category = isset($in['category']) ? trim((string)$in['category']) : '';
    if (!in_array($category, array('', 'all', 'todo', 'rectify'), true)) $category = 'all';
    $overdueOnly = !empty($in['overdueOnly']);
    $keyword = isset($in['keyword']) ? trim((string)$in['keyword']) : '';
    $page = max(1, (int)($in['page'] ?? 1));
    $pageSize = max(1, min(100, (int)($in['pageSize'] ?? 20)));

    $where = array("category IN ('todo','rectify')");
    $args = array();
    if ($status === 'unread') $where[] = 'is_active = 1';
    if ($status === 'handled') $where[] = 'is_active = 0 AND resolved_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)';
    if ($category !== '' && $category !== 'all') {
        $where[] = 'category = ?';
        $args[] = $category;
    }
    if ($overdueOnly) $where[] = 'overdue = 1';
    if ($keyword !== '') {
        $where[] = 'title LIKE ?';
        $args[] = '%' . str_replace(array('%', '_'), array('\\%', '\\_'), $keyword) . '%';
    }
    $whereSql = implode(' AND ', $where);

    $countSt = db()->prepare('SELECT COUNT(*) FROM ops_reminders WHERE ' . $whereSql);
    $countSt->execute($args);
    $total = (int)$countSt->fetchColumn();

    $listSt = db()->prepare('SELECT * FROM ops_reminders WHERE ' . $whereSql . ' ORDER BY is_active DESC, overdue DESC, (deadline_at IS NULL), deadline_at ASC, updated_at DESC LIMIT ' . $pageSize . ' OFFSET ' . (($page - 1) * $pageSize));
    $listSt->execute($args);
    $rows = $listSt->fetchAll();
    $list = array();
    foreach ($rows as $row) $list[] = ops_reminder_out($row);

    return array(
        'list' => $list,
        'total' => $total,
        'page' => $page,
        'pageSize' => $pageSize,
        'counts' => ops_counts(),
        'categories' => ops_category_counts(),
        'updatedAt' => ops_updated_at(),
        'readonly' => true
    );
}

function api_ops_report_list($in)
{
    $acc = require_login();
    if (!ops_viewer_can_reports($acc)) throw new ApiException('仅店长/店助可查看诊断周报', 'FORBIDDEN', 403);
    if (!ops_sync_tables_ready()) {
        return array('list' => array(), 'canViewReports' => true, 'updatedAt' => null, 'migrationRequired' => true);
    }
    $rows = db()->query('SELECT * FROM ops_diagnostic_reports ORDER BY period_start DESC, id DESC LIMIT 52')->fetchAll();
    $list = array();
    foreach ($rows as $row) $list[] = ops_report_out($row);
    return array(
        'list' => $list,
        'canViewReports' => true,
        'updatedAt' => ops_updated_at()
    );
}

function api_ops_report_get($in)
{
    $acc = require_login();
    if (!ops_viewer_can_reports($acc)) throw new ApiException('仅店长/店助可查看诊断周报', 'FORBIDDEN', 403);
    if (!ops_sync_tables_ready()) return array('report' => null, 'migrationRequired' => true);
    $period = isset($in['period']) ? trim((string)$in['period']) : '';
    if ($period !== '') {
        $st = db()->prepare('SELECT * FROM ops_diagnostic_reports WHERE period_start = ? ORDER BY id DESC LIMIT 1');
        $st->execute(array($period));
    } elseif (!empty($in['id'])) {
        $st = db()->prepare('SELECT * FROM ops_diagnostic_reports WHERE id = ? LIMIT 1');
        $st->execute(array((int)$in['id']));
    } else {
        $st = db()->query('SELECT * FROM ops_diagnostic_reports ORDER BY period_start DESC, id DESC LIMIT 1');
    }
    $row = $st->fetch();
    return array('report' => $row ? ops_report_out($row) : null, 'updatedAt' => ops_updated_at());
}

/* ---------------- 运营通配置（仅超管） ---------------- */

function ops_sync_states_out()
{
    $states = array();
    if (!ops_sync_tables_ready()) return $states;
    foreach (ops_sync_state_all() as $row) $states[] = ops_sync_state_out($row);
    return $states;
}

function ops_sync_logs_out($limit = 50)
{
    $logs = array();
    if (!ops_sync_tables_ready()) return $logs;
    foreach (ops_sync_logs($limit) as $row) {
        $detail = null;
        if (!empty($row['detail'])) {
            $decoded = json_decode((string)$row['detail'], true);
            if (is_array($decoded)) $detail = $decoded;
        }
        $logs[] = array(
            'id' => (int)$row['id'],
            'task' => $row['task'],
            'ok' => (int)$row['ok'] === 1,
            'message' => $row['message'],
            'durationMs' => (int)$row['duration_ms'],
            'createdAt' => $row['created_at'],
            'detail' => $detail
        );
    }
    return $logs;
}

function api_ops_config($in)
{
    require_super();
    return array(
        'config' => ops_sync_public_config(),
        'feishu' => ops_feishu_public_config(),
        'feishuLogs' => ops_feishu_logs_out(20),
        'states' => ops_sync_states_out(),
        'logs' => ops_sync_logs_out(50),
        'readonly' => true
    );
}

function api_ops_config_save($in)
{
    $acc = require_super();
    $patch = isset($in['config']) && is_array($in['config']) ? $in['config'] : $in;
    $syncPatch = array_intersect_key($patch, array_flip(array('enabled', 'interval_sec', 'account', 'password')));
    $changed = $syncPatch ? ops_sync_save_config($patch, (string)$acc['name']) : false;
    $feishuChanged = false;
    if (isset($patch['feishu']) && is_array($patch['feishu'])) {
        $feishuResult = ops_feishu_save_config($patch['feishu'], (string)$acc['name']);
        $feishuChanged = !empty($feishuResult['urlChanged']);
    }
    $probe = ops_sync_probe_safe();
    audit_log('保存运营通配置', (string)$acc['name'], '账号变更：' . ($changed ? '是' : '否') . '；飞书提醒变更：' . ($feishuChanged ? '是' : '否') . '；校验：' . (!empty($probe['ok']) ? '成功' : '失败'));
    return array(
        'config' => ops_sync_public_config(),
        'feishu' => ops_feishu_public_config(),
        'feishuLogs' => ops_feishu_logs_out(20),
        'probe' => $probe,
        'credentialChanged' => $changed,
        'states' => ops_sync_states_out(),
        'logs' => ops_sync_logs_out(50)
    );
}

function api_ops_test($in)
{
    require_super();
    $probe = ops_sync_probe_safe();
    return array('probe' => $probe, 'config' => ops_sync_public_config());
}

function api_ops_feishu_test($in)
{
    $acc = require_super();
    $result = ops_feishu_send_test((string)$acc['name']);
    audit_log('发送运营通飞书群测试', (string)$acc['name'], !empty($result['ok']) ? '成功' : ('失败：' . (isset($result['message']) ? $result['message'] : '')));
    return array(
        'result' => $result,
        'feishu' => ops_feishu_public_config(),
        'feishuLogs' => ops_feishu_logs_out(20)
    );
}

function api_ops_run($in)
{
    $acc = require_super();
    $result = ops_sync_tick(true);
    audit_log('手动同步运营通', (string)$acc['name'], !empty($result['ok']) ? '完成' : '失败');
    return array(
        'result' => $result,
        'config' => ops_sync_public_config(),
        'states' => ops_sync_states_out(),
        'logs' => ops_sync_logs_out(50)
    );
}

function api_ops_logs($in)
{
    require_super();
    return array('states' => ops_sync_states_out(), 'logs' => ops_sync_logs_out(100));
}

/* 兼容旧接口，同样收紧为仅超管 */
function api_ops_sync_status($in)
{
    return api_ops_config($in);
}

function api_ops_sync_run($in)
{
    return api_ops_run($in);
}

function api_ops_sync_logs($in)
{
    return api_ops_logs($in);
}

function api_ops_sync_probe($in)
{
    require_super();
    return array('probe' => ops_sync_probe_safe(), 'config' => ops_sync_public_config());
}
