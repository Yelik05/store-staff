<?php
/* ops_feishu.php — 运营通非每日待办飞书群提醒
 *
 * 规则：
 *  - 仅非每日任务：明确标记 DAILY 的不推；周/月/季/年及无周期整改待办纳入。
 *  - 到期节点：截止前 24h / 12h / 3h 各一次；同步跑晚时按当前剩余时间归到最近节点，不补推历史节点。
 *  - 逾期：同一任务同一截止时间每天最多一次。
 *  - 任务已完成 / 已提交后，尚未发送的节点在发送前复核并取消。
 *  - 推送时间窗、开关、Webhook 由超管后台配置；Webhook 加密存库。
 *  - 复用 webhook_push_logs 的唯一键去重、失败重试与日志。
 */

function ops_feishu_config_table_ready()
{
    static $ready = null;
    if ($ready !== null) return $ready;
    try {
        $ready = (bool)db()->query("SHOW TABLES LIKE 'ops_feishu_config'")->fetchColumn();
    } catch (Throwable $e) {
        $ready = false;
    }
    return $ready;
}

function ops_feishu_config_row()
{
    if (!ops_feishu_config_table_ready()) return null;
    try {
        $row = db()->query('SELECT * FROM ops_feishu_config WHERE id = 1')->fetch();
        return $row ? $row : null;
    } catch (Throwable $e) {
        return null;
    }
}

function ops_feishu_defaults()
{
    return array(
        'enabled' => false,
        'url' => '',
        'window_start' => '09:00',
        'window_end' => '21:00',
        'max_retries' => 3
    );
}

function ops_feishu_config()
{
    static $cfg = null;
    if (!empty($GLOBALS['__ops_feishu_config_reset'])) {
        $cfg = null;
        $GLOBALS['__ops_feishu_config_reset'] = false;
    }
    if ($cfg !== null) return $cfg;

    $cfg = ops_feishu_defaults();
    $row = ops_feishu_config_row();
    if ($row) {
        $cfg['enabled'] = !empty($row['enabled']);
        $cfg['url'] = ops_sync_decrypt(isset($row['webhook_enc']) ? $row['webhook_enc'] : '');
        $cfg['window_start'] = ops_feishu_time_value(isset($row['window_start']) ? $row['window_start'] : '', '09:00');
        $cfg['window_end'] = ops_feishu_time_value(isset($row['window_end']) ? $row['window_end'] : '', '21:00');
    }
    $cfg['max_retries'] = 3;
    return $cfg;
}

function ops_feishu_time_value($value, $default)
{
    $value = trim((string)$value);
    return preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $value) ? $value : $default;
}

function ops_feishu_minutes($hhmm)
{
    $parts = explode(':', (string)$hhmm);
    return ((int)$parts[0]) * 60 + (int)(isset($parts[1]) ? $parts[1] : 0);
}

/* 支持跨夜时间窗；开始等于结束时视为全天 */
function ops_feishu_in_window($cfg, $ts = null)
{
    $start = ops_feishu_minutes(isset($cfg['window_start']) ? $cfg['window_start'] : '09:00');
    $end = ops_feishu_minutes(isset($cfg['window_end']) ? $cfg['window_end'] : '21:00');
    if ($start === $end) return true;
    $now = $ts === null ? time() : (int)$ts;
    $cur = ((int)date('H', $now)) * 60 + (int)date('i', $now);
    if ($start < $end) return $cur >= $start && $cur <= $end;
    return $cur >= $start || $cur <= $end;
}

function ops_feishu_public_config()
{
    $cfg = ops_feishu_config();
    $row = ops_feishu_config_row();
    $host = '';
    if ($cfg['url'] !== '') {
        $parsed = parse_url($cfg['url']);
        if (is_array($parsed) && !empty($parsed['host'])) $host = (string)$parsed['host'];
    }
    $lastError = $row ? (string)$row['last_error'] : '';
    if ($lastError === '') {
        try {
            $st = db()->query("SELECT error FROM webhook_push_logs WHERE channel = 'ops' AND status = 'failed' AND error <> '' ORDER BY id DESC LIMIT 1");
            $lastError = (string)$st->fetchColumn();
        } catch (Throwable $e) {
            $lastError = '';
        }
    }
    return array(
        'tableReady' => ops_feishu_config_table_ready(),
        'enabled' => (bool)$cfg['enabled'],
        'configured' => $cfg['url'] !== '',
        'urlHost' => $host,
        'windowStart' => $cfg['window_start'],
        'windowEnd' => $cfg['window_end'],
        'lastTestAt' => $row && !empty($row['last_test_at']) ? iso($row['last_test_at']) : '',
        'lastTestOk' => $row && !empty($row['last_test_at']) ? ((int)$row['last_test_ok'] === 1) : null,
        'lastTestMessage' => $row ? (string)$row['last_test_message'] : '',
        'lastError' => $lastError,
        'updatedAt' => $row && !empty($row['updated_at']) ? iso($row['updated_at']) : '',
        'updatedBy' => $row ? (string)$row['updated_by'] : ''
    );
}

function ops_feishu_config_reset()
{
    $GLOBALS['__ops_feishu_config_reset'] = true;
}

function ops_feishu_save_config($input, $actor = '')
{
    if (!ops_feishu_config_table_ready()) {
        throw new ApiException('飞书群提醒配置表尚未创建，请先执行 migrations/20261208_ops_feishu_reminder.sql', 'OPS_FEISHU_TABLE_MISSING', 503);
    }
    $input = is_array($input) ? $input : array();
    $row = ops_feishu_config_row();
    $cfg = ops_feishu_config();
    $enabled = $row ? !empty($row['enabled']) : $cfg['enabled'];
    $url = $row ? ops_sync_decrypt(isset($row['webhook_enc']) ? $row['webhook_enc'] : '') : '';
    $windowStart = $row ? ops_feishu_time_value(isset($row['window_start']) ? $row['window_start'] : '', '09:00') : $cfg['window_start'];
    $windowEnd = $row ? ops_feishu_time_value(isset($row['window_end']) ? $row['window_end'] : '', '21:00') : $cfg['window_end'];
    $urlChanged = false;

    if (array_key_exists('enabled', $input)) $enabled = !empty($input['enabled']);
    if (!empty($input['clear_webhook'])) {
        $url = '';
        $urlChanged = true;
    } elseif (isset($input['webhook_url']) && trim((string)$input['webhook_url']) !== '') {
        $next = trim((string)$input['webhook_url']);
        if (!feishu_url_allowed($next)) {
            throw new ApiException('飞书群机器人 Webhook 地址不合法：仅支持公网 http/https 地址');
        }
        if ($next !== $url) {
            $url = $next;
            $urlChanged = true;
        }
    }
    if (isset($input['window_start']) && trim((string)$input['window_start']) !== '') {
        $windowStart = ops_feishu_time_value((string)$input['window_start'], '');
        if ($windowStart === '') throw new ApiException('推送开始时间格式应为 HH:MM');
    }
    if (isset($input['window_end']) && trim((string)$input['window_end']) !== '') {
        $windowEnd = ops_feishu_time_value((string)$input['window_end'], '');
        if ($windowEnd === '') throw new ApiException('推送结束时间格式应为 HH:MM');
    }
    if ($enabled && $url === '') {
        throw new ApiException('启用飞书群提醒前请填写 Webhook 地址');
    }

    $urlEnc = $url !== '' ? ops_sync_encrypt($url, true) : '';
    $now = now_dt();
    $st = db()->prepare('INSERT INTO ops_feishu_config (id, enabled, webhook_enc, window_start, window_end, last_test_at, last_test_ok, last_test_message, last_error, updated_at, updated_by) VALUES (1,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE enabled=VALUES(enabled), webhook_enc=VALUES(webhook_enc), window_start=VALUES(window_start), window_end=VALUES(window_end), last_test_at=VALUES(last_test_at), last_test_ok=VALUES(last_test_ok), last_test_message=VALUES(last_test_message), last_error=VALUES(last_error), updated_at=VALUES(updated_at), updated_by=VALUES(updated_by)');
    $st->execute(array(
        $enabled ? 1 : 0,
        $urlEnc,
        $windowStart,
        $windowEnd,
        $urlChanged ? null : ($row ? $row['last_test_at'] : null),
        $urlChanged ? 0 : ($row ? (int)$row['last_test_ok'] : 0),
        $urlChanged ? '' : ($row ? (string)$row['last_test_message'] : ''),
        $urlChanged ? '' : ($row ? (string)$row['last_error'] : ''),
        $now,
        str_limit((string)$actor, 40)
    ));
    ops_feishu_config_reset();
    return array('urlChanged' => $urlChanged, 'enabled' => $enabled);
}

function ops_feishu_text_payload($text)
{
    return array('msg_type' => 'text', 'content' => array('text' => (string)$text));
}

function ops_feishu_cycle_label($cycle)
{
    return $cycle !== '' ? ops_cycle_label($cycle) : '';
}

function ops_feishu_due_node($remainingSec)
{
    $remainingSec = (int)$remainingSec;
    if ($remainingSec <= 0) return '';
    if ($remainingSec <= 1 * 3600) return '1h';
    if ($remainingSec <= 3 * 3600) return '3h';
    if ($remainingSec <= 12 * 3600) return '12h';
    if ($remainingSec <= 24 * 3600) return '24h';
    return '';
}

function ops_feishu_node_label($node)
{
    if ($node === '1h') return '截止前 1 小时';
    if ($node === '3h') return '截止前 3 小时';
    if ($node === '12h') return '截止前 12 小时';
    if ($node === '24h') return '截止前 24 小时';
    return $node;
}

function ops_feishu_remain_text($seconds)
{
    $seconds = max(1, (int)$seconds);
    $hours = (int)floor($seconds / 3600);
    $minutes = (int)ceil(($seconds % 3600) / 60);
    if ($minutes >= 60) {
        $hours++;
        $minutes = 0;
    }
    if ($hours > 0) return $hours . ' 小时' . ($minutes > 0 ? ' ' . $minutes . ' 分钟' : '');
    return max(1, $minutes) . ' 分钟';
}

function ops_feishu_message_text($row, $kind, $node = '', $remainingSec = 0, $overdueDays = 0)
{
    $info = store_info();
    $store = isset($info['shortName']) ? $info['shortName'] : (isset($info['name']) ? $info['name'] : '门店');
    $detail = json_field(isset($row['detail_json']) ? $row['detail_json'] : '', array());
    $cycle = isset($detail['taskCycleType']) ? strtoupper((string)$detail['taskCycleType']) : '';
    $cycleLabel = ops_feishu_cycle_label($cycle);
    $type = trim((string)(isset($row['type_label']) ? $row['type_label'] : ''));
    $typeText = $type !== '' ? $type : '运营通待办';
    if ($cycleLabel !== '') $typeText .= ' · ' . $cycleLabel;
    $deadline = !empty($row['deadline_at']) ? substr((string)$row['deadline_at'], 0, 16) : '未设置';

    $lines = array();
    $lines[] = $kind === 'overdue' ? '【运营通待办·已逾期】' . $store : '【运营通待办·即将到期】' . $store;
    $lines[] = '任务：' . (string)$row['title'];
    $lines[] = '任务类型：' . $typeText;
    $lines[] = '截止时间：' . $deadline;
    if ($kind === 'overdue') {
        $lines[] = '逾期天数：' . max(1, (int)$overdueDays) . ' 天';
    } else {
        $lines[] = '剩余时间：' . ops_feishu_remain_text($remainingSec);
        if ($node !== '') $lines[] = '提醒节点：' . ops_feishu_node_label($node);
    }
    $jump = trim((string)(isset($row['jump_url']) ? $row['jump_url'] : ''));
    if ($jump !== '') $lines[] = '任务链接：' . $jump;
    $lines[] = '（由门店人员管理系统推送）';
    return implode("\n", $lines);
}

function ops_feishu_logs_out($limit = 20)
{
    $out = array();
    if (!ops_feishu_config_table_ready()) return $out;
    $limit = max(1, min(100, (int)$limit));
    try {
        $rows = db()->query("SELECT id, event, status, attempts, max_attempts, http_status, error, sent_at, created_at FROM webhook_push_logs WHERE channel = 'ops' ORDER BY id DESC LIMIT " . $limit)->fetchAll();
        foreach ($rows as $r) {
            $out[] = array(
                'id' => (int)$r['id'],
                'event' => (string)$r['event'],
                'eventLabel' => $r['event'] === 'ops.task.due' ? '即将到期' : ($r['event'] === 'ops.task.overdue' ? '已逾期' : ($r['event'] === 'ops.test' ? '测试消息' : (string)$r['event'])),
                'status' => (string)$r['status'],
                'attempts' => (int)$r['attempts'],
                'maxAttempts' => (int)$r['max_attempts'],
                'httpStatus' => (int)$r['http_status'],
                'error' => (string)$r['error'],
                'sentAt' => !empty($r['sent_at']) ? iso($r['sent_at']) : '',
                'createdAt' => !empty($r['created_at']) ? iso($r['created_at']) : ''
            );
        }
    } catch (Throwable $e) {
        /* ignore */
    }
    return $out;
}

function ops_feishu_record_last_error($message)
{
    if (!ops_feishu_config_table_ready()) return;
    $message = str_limit((string)$message, 500);
    try {
        $st = db()->prepare('UPDATE ops_feishu_config SET last_error = ?, updated_at = ? WHERE id = 1');
        $st->execute(array($message, now_dt()));
    } catch (Throwable $e) {
        /* ignore */
    }
}

function ops_feishu_send_test($actor = '')
{
    if (!ops_feishu_config_table_ready()) {
        throw new ApiException('飞书群提醒配置表尚未创建，请先执行 migrations/20261208_ops_feishu_reminder.sql', 'OPS_FEISHU_TABLE_MISSING', 503);
    }
    $cfg = ops_feishu_config();
    if ($cfg['url'] === '') throw new ApiException('请先保存飞书群机器人 Webhook 地址');
    if (!feishu_url_allowed($cfg['url'])) throw new ApiException('飞书群机器人 Webhook 地址不合法');

    $info = store_info();
    $store = isset($info['shortName']) ? $info['shortName'] : '门店';
    $now = now_dt();
    $text = "【运营通待办·测试消息】" . $store . "\n"
        . "这是飞书群提醒的测试消息，收到即表示 Webhook 可用。\n"
        . "发送时间：" . $now . "\n"
        . "提醒范围：非每日任务，截止前 24 / 12 / 3 小时及逾期每日提醒。\n"
        . "（由门店人员管理系统推送）";
    $key = 'ops.test|' . date('YmdHis') . '|' . substr(md5(uniqid('', true)), 0, 8);
    if (!feishu_webhook_insert('ops.test', $key, ops_feishu_text_payload($text), '', '', 1, $now, 'ops')) {
        throw new ApiException('写入推送记录失败，请确认已执行最新数据库迁移');
    }
    $st = db()->prepare('SELECT * FROM webhook_push_logs WHERE dedupe_key = ?');
    $st->execute(array($key));
    $row = $st->fetch();
    if (!$row) throw new ApiException('推送记录写入失败');

    $res = feishu_webhook_deliver($row, $cfg['url'], 3, 8);
    $ok = !empty($res['ok']);
    $message = $ok ? '测试消息已发送' : ('发送失败：' . (isset($res['error']) ? $res['error'] : '未知错误'));
    try {
        $up = db()->prepare('UPDATE ops_feishu_config SET last_test_at = ?, last_test_ok = ?, last_test_message = ?, last_error = ?, updated_at = ? WHERE id = 1');
        $up->execute(array($now, $ok ? 1 : 0, str_limit($message, 500), $ok ? '' : str_limit($message, 500), $now));
    } catch (Throwable $e) {
        /* ignore */
    }
    ops_feishu_config_reset();
    return array(
        'ok' => $ok,
        'httpStatus' => isset($res['httpStatus']) ? (int)$res['httpStatus'] : 0,
        'error' => isset($res['error']) ? (string)$res['error'] : '',
        'response' => isset($res['response']) ? (string)$res['response'] : '',
        'elapsedMs' => isset($res['elapsedMs']) ? (int)$res['elapsedMs'] : 0,
        'message' => $message
    );
}

function ops_feishu_tick()
{
    $out = array('ok' => true, 'queued' => 0, 'sent' => 0, 'skipped' => '');
    if (!ops_feishu_config_table_ready()) {
        $out['skipped'] = 'table_missing';
        return $out;
    }
    $push = feishu_push_effective();
    $typeMap = array('1h' => 'opsDue1h', '3h' => 'opsDue3h', '12h' => 'opsDue12h', '24h' => 'opsDue24h');
    $anyEnabled = false;
    foreach (array('opsDue24h', 'opsDue12h', 'opsDue3h', 'opsDue1h', 'opsOverdue') as $type) {
        if (!empty($push['types'][$type]['enabled']) && $push['types'][$type]['webhookUrl'] !== '') {
            $anyEnabled = true;
            break;
        }
    }
    if (!$anyEnabled) {
        $out['skipped'] = 'disabled';
        try {
            db()->exec("UPDATE webhook_push_logs SET status = 'failed', error = '运营通飞书推送未启用，取消待发送', updated_at = " . db()->quote(now_dt()) . " WHERE channel = 'ops' AND status = 'pending'");
        } catch (Throwable $e) {
            /* ignore */
        }
        return $out;
    }

    $now = time();
    $nowDt = now_dt();
    try {
        $rows = db()->query("SELECT * FROM ops_reminders WHERE is_active = 1 AND category IN ('todo','rectify') AND deadline_at IS NOT NULL AND UPPER(status) NOT IN ('COMPLETED','SUBMITTED','CANCELED','FINISHED','RESOLVED') ORDER BY deadline_at ASC")->fetchAll();
    } catch (Throwable $e) {
        $out['ok'] = false;
        $out['error'] = $e->getMessage();
        return $out;
    }

    foreach ($rows as $row) {
        $detail = json_field(isset($row['detail_json']) ? $row['detail_json'] : '', array());
        $cycle = isset($detail['taskCycleType']) ? strtoupper((string)$detail['taskCycleType']) : '';
        $isDaily = ($cycle === 'DAILY');

        $deadlineTs = strtotime((string)$row['deadline_at']);
        if (!$deadlineTs) continue;
        $businessKey = (string)$row['business_key'];
        if ($businessKey === '') $businessKey = 'id:' . $row['id'];
        $base = substr(sha1($businessKey . '|' . $deadlineTs), 0, 24);

        if ($deadlineTs > $now) {
            $remaining = $deadlineTs - $now;
            $node = ops_feishu_due_node($remaining);
            if ($node === '') continue;
            /* 日任务只在到期前 1 小时提醒一次；非日任务按 24 / 12 / 3 / 1 小时四节点 */
            if ($isDaily && $node !== '1h') continue;
            $type = isset($typeMap[$node]) ? $typeMap[$node] : 'opsDue24h';
            if (empty($push['types'][$type]['enabled']) || $push['types'][$type]['webhookUrl'] === '') continue;
            if (!feishu_push_window_allows($type)) continue;
            $key = 'ops.due|' . $base . '|' . $node;
            $payloadData = ops_feishu_placeholders($row, 'due', $node, $remaining, 0);
            $text = ops_feishu_render_text($push['types'][$type], $payloadData);
            if (feishu_webhook_insert('ops.task.due', $key, ops_feishu_text_payload($text), 'ops_reminder', (string)$row['id'], 3, $nowDt, 'ops', $node)) {
                $out['queued']++;
            }
        } else {
            $type = 'opsOverdue';
            if (empty($push['types'][$type]['enabled']) || $push['types'][$type]['webhookUrl'] === '') continue;
            if (!feishu_push_window_allows($type)) continue;
            $overdueDays = max(1, (int)ceil(($now - $deadlineTs) / 86400));
            $day = date('Ymd', $now);
            $key = 'ops.overdue|' . $base . '|' . $day;
            $payloadData = ops_feishu_placeholders($row, 'overdue', '', 0, $overdueDays);
            $text = ops_feishu_render_text($push['types'][$type], $payloadData);
            if (feishu_webhook_insert('ops.task.overdue', $key, ops_feishu_text_payload($text), 'ops_reminder', (string)$row['id'], 3, $nowDt, 'ops', 'overdue:' . $day)) {
                $out['queued']++;
            }
        }
    }

    $GLOBALS['feishu_webhook_budget_until'] = 0;
    $flushCfg = array('url' => '');
    $out['sent'] = (int)feishu_webhook_flush($flushCfg, 20, 'ops');
    try {
        $st = db()->query("SELECT error FROM webhook_push_logs WHERE channel = 'ops' AND status = 'failed' AND error <> '' ORDER BY id DESC LIMIT 1");
        $error = (string)$st->fetchColumn();
        if ($error !== '') ops_feishu_record_last_error($error);
    } catch (Throwable $e) {
        /* ignore */
    }
    return $out;
}

/* 实际推送使用的占位符数据，字段与后台「飞书推送」展示的一致 */
function ops_feishu_placeholders($row, $kind, $node = '', $remainingSec = 0, $overdueDays = 0)
{
    $info = store_info();
    $detail = json_field(isset($row['detail_json']) ? $row['detail_json'] : '', array());
    $cycle = isset($detail['taskCycleType']) ? strtoupper((string)$detail['taskCycleType']) : '';
    $cycleLabel = ops_feishu_cycle_label($cycle);
    $type = trim((string)(isset($row['type_label']) ? $row['type_label'] : ''));
    $typeText = $type !== '' ? $type : '运营通待办';
    if ($cycleLabel !== '') $typeText .= ' · ' . $cycleLabel;
    $deadline = !empty($row['deadline_at']) ? substr((string)$row['deadline_at'], 0, 16) : '未设置';
    $jump = trim((string)(isset($row['jump_url']) ? $row['jump_url'] : ''));
    $isOverdue = $kind === 'overdue';
    $payload = array(
        'event' => $isOverdue ? 'ops.task.overdue' : 'ops.task.due',
        'eventLabel' => $isOverdue ? '运营通待办·已逾期' : '运营通待办·即将到期',
        'title' => $isOverdue ? '运营通待办已逾期' : '运营通待办即将到期',
        'taskTitle' => (string)$row['title'],
        'typeLabel' => $type,
        'typeText' => $typeText,
        'deadlineAt' => !empty($row['deadline_at']) ? (string)$row['deadline_at'] : '',
        'deadlineText' => $deadline,
        'node' => $node,
        'nodeLabel' => $node !== '' ? ops_feishu_node_label($node) : ($isOverdue ? '已逾期' : ''),
        'remainMinutes' => $isOverdue ? 0 : (int)ceil(max(1, $remainingSec) / 60),
        'remainText' => $isOverdue ? '已逾期' : ops_feishu_remain_text($remainingSec),
        'overdueDays' => $isOverdue ? max(1, (int)$overdueDays) : 0,
        'jumpUrl' => $jump,
        'storeName' => isset($info['shortName']) ? $info['shortName'] : (isset($info['name']) ? $info['name'] : '门店'),
        'storeCode' => isset($info['code']) ? $info['code'] : '',
        'page' => 'tasks',
        'link' => 'tasks.html',
        'sentAt' => now_dt()
    );
    $payload['text'] = ops_feishu_message_text($row, $kind, $node, $remainingSec, $overdueDays);
    return $payload;
}

/* 文案为空时沿用系统默认消息；有文案时只替换占位符，其余字符原样保留 */
function ops_feishu_render_text($typeCfg, $payload)
{
    $default = isset($payload['text']) ? (string)$payload['text'] : '';
    $tpl = isset($typeCfg['template']) ? (string)$typeCfg['template'] : '';
    if ($tpl === '') return $default;
    return feishu_render_template_exact($tpl, $payload);
}
