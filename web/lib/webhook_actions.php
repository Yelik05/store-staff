<?php
/* webhook_actions.php — 飞书多维表格自动化 webhook：任务即将到期推送、失败重试与推送记录 */

/* ---------------- 配置 ---------------- */

function feishu_webhook_defaults()
{
    return array(
        'enabled' => false,
        'url' => '',
        'advanceValue' => 30,
        'advanceUnit' => 'minute',
        'maxRetries' => 3,
        'events' => array('taskDueSoon' => true, 'noticePublished' => true, 'reminderOverdue' => true, 'expiryDue' => true, 'expiryDaily' => true),
        /* 空字符串表示使用默认文案，不改变既有行为 */
        'templates' => array('taskDueSoon' => '', 'noticePublished' => '', 'reminderOverdue' => '', 'expiryDue' => '', 'expiryDaily' => '')
    );
}

/* 模板清洗：允许换行，首尾空白裁掉，超长截断；空模板 = 使用默认文案 */
function feishu_template_clean($s)
{
    $s = trim((string)$s);
    return mb_strlen($s, 'UTF-8') > 1000 ? mb_substr($s, 0, 1000, 'UTF-8') : $s;
}

/* 占位符替换：未知占位符保留原样，便于发现拼写错误；数组/null 安全处理 */
function feishu_render_template($template, $payload)
{
    $t = trim((string)$template);
    if ($t === '') return '';
    return preg_replace_callback('/\{([A-Za-z0-9_]+)\}/', function ($m) use ($payload) {
        $k = $m[1];
        if (!array_key_exists($k, $payload)) return $m[0];
        $v = $payload[$k];
        if (is_array($v)) return $m[0];
        if (is_bool($v)) return $v ? '是' : '否';
        if ($v === null) return '';
        return (string)$v;
    }, $t);
}

function feishu_apply_template($template, $payload, $default)
{
    $text = feishu_render_template($template, $payload);
    return $text === '' ? $default : $text;
}

function feishu_webhook_normalize($raw)
{
    $cfg = array_merge(feishu_webhook_defaults(), is_array($raw) ? $raw : array());
    $cfg['enabled'] = !empty($cfg['enabled']);
    $cfg['url'] = trim((string)$cfg['url']);
    $cfg['advanceUnit'] = $cfg['advanceUnit'] === 'hour' ? 'hour' : 'minute';
    $cfg['advanceValue'] = (int)$cfg['advanceValue'];
    if ($cfg['advanceUnit'] === 'hour') {
        $cfg['advanceValue'] = max(1, min(168, $cfg['advanceValue']));
    } else {
        $cfg['advanceValue'] = max(1, min(10080, $cfg['advanceValue']));
    }
    $cfg['maxRetries'] = max(1, min(5, (int)$cfg['maxRetries']));
    $events = isset($cfg['events']) && is_array($cfg['events']) ? $cfg['events'] : array();
    $cfg['events'] = array(
        'taskDueSoon' => !empty($events['taskDueSoon']),
        /* 旧配置没有该键时默认开启，升级后无需重新保存即可使用 */
        'noticePublished' => array_key_exists('noticePublished', $events) ? !empty($events['noticePublished']) : true,
        'reminderOverdue' => array_key_exists('reminderOverdue', $events) ? !empty($events['reminderOverdue']) : true,
        'expiryDue' => array_key_exists('expiryDue', $events) ? !empty($events['expiryDue']) : true,
        'expiryDaily' => array_key_exists('expiryDaily', $events) ? !empty($events['expiryDaily']) : true
    );
    $tpl = isset($cfg['templates']) && is_array($cfg['templates']) ? $cfg['templates'] : array();
    $cfg['templates'] = array(
        'taskDueSoon' => feishu_template_clean(isset($tpl['taskDueSoon']) ? $tpl['taskDueSoon'] : ''),
        'noticePublished' => feishu_template_clean(isset($tpl['noticePublished']) ? $tpl['noticePublished'] : ''),
        'reminderOverdue' => feishu_template_clean(isset($tpl['reminderOverdue']) ? $tpl['reminderOverdue'] : ''),
        'expiryDue' => feishu_template_clean(isset($tpl['expiryDue']) ? $tpl['expiryDue'] : ''),
        'expiryDaily' => feishu_template_clean(isset($tpl['expiryDaily']) ? $tpl['expiryDaily'] : '')
    );
    return $cfg;
}

function feishu_webhook_config()
{
    $s = settings_data();
    $raw = isset($s['feishuWebhook']) ? $s['feishuWebhook'] : array();
    $cfg = feishu_webhook_normalize($raw);
    $push = feishu_push_effective();
    if (!empty($push['configured'])) {
        $any = false;
        $firstUrl = '';
        foreach (feishu_push_type_defs() as $k => $def) {
            if (isset($def['group']) && $def['group'] === 'ops') continue;
            $c = $push['types'][$k];
            $cfg['events'][$k] = !empty($c['enabled']);
            $cfg['templates'][$k] = (string)$c['template'];
            if (!empty($c['enabled'])) $any = true;
            if ($firstUrl === '' && $c['webhookUrl'] !== '') $firstUrl = $c['webhookUrl'];
        }
        $cfg['enabled'] = $any;
        if ($firstUrl !== '') $cfg['url'] = $firstUrl;
    }
    return $cfg;
}

function feishu_webhook_advance_minutes($cfg)
{
    return (int)$cfg['advanceValue'] * ($cfg['advanceUnit'] === 'hour' ? 60 : 1);
}

/* ---------------- 飞书推送：按类型独立配置 ---------------- */

function feishu_push_type_defs()
{
    return array(
        'taskDueSoon' => array('label' => '任务临期提醒', 'event' => 'task.due_soon', 'group' => 'public'),
        'noticePublished' => array('label' => '通知发布', 'event' => 'notices.published', 'group' => 'public'),
        'reminderOverdue' => array('label' => '逾期待办提醒', 'event' => 'reminder.overdue', 'group' => 'public'),
        'expiryDue' => array('label' => '效期临期提醒', 'event' => 'expiry.due_soon', 'group' => 'public'),
        'expiryDaily' => array('label' => '效期日报', 'event' => 'expiry.daily', 'group' => 'public'),
        'opsDue24h' => array('label' => '运营通·任务临期 24 小时', 'event' => 'ops.task.due', 'group' => 'ops', 'node' => '24h'),
        'opsDue12h' => array('label' => '运营通·任务临期 12 小时', 'event' => 'ops.task.due', 'group' => 'ops', 'node' => '12h'),
        'opsDue3h' => array('label' => '运营通·任务临期 3 小时', 'event' => 'ops.task.due', 'group' => 'ops', 'node' => '3h'),
        'opsDue1h' => array('label' => '运营通·任务临期 1 小时', 'event' => 'ops.task.due', 'group' => 'ops', 'node' => '1h'),
        'opsOverdue' => array('label' => '运营通·逾期待办', 'event' => 'ops.task.overdue', 'group' => 'ops', 'node' => 'overdue')
    );
}

function feishu_push_defaults()
{
    $types = array();
    foreach (feishu_push_type_defs() as $k => $def) {
        $types[$k] = array(
            'enabled' => false,
            'targetType' => 'group',
            'webhookUrl' => '',
            'pushHour' => '',
            'windowStart' => '',
            'windowEnd' => '',
            'template' => ''
        );
    }
    return array('configured' => false, 'opsMerged' => false, 'types' => $types);
}

function feishu_push_normalize($raw)
{
    $base = feishu_push_defaults();
    $raw = is_array($raw) ? $raw : array();
    $out = array(
        'configured' => !empty($raw['configured']),
        'opsMerged' => !empty($raw['opsMerged']),
        'types' => array()
    );
    $inTypes = isset($raw['types']) && is_array($raw['types']) ? $raw['types'] : array();
    foreach ($base['types'] as $k => $def) {
        $c = isset($inTypes[$k]) && is_array($inTypes[$k]) ? $inTypes[$k] : array();
        $hour = isset($c['pushHour']) ? (string)$c['pushHour'] : '';
        if ($hour !== '') {
            $hour = (string)max(0, min(23, (int)$hour));
        }
        $out['types'][$k] = array(
            'enabled' => !empty($c['enabled']),
            'targetType' => (isset($c['targetType']) && $c['targetType'] === 'bitable') ? 'bitable' : 'group',
            'webhookUrl' => isset($c['webhookUrl']) ? trim((string)$c['webhookUrl']) : '',
            'pushHour' => $hour,
            'windowStart' => feishu_push_time_or_empty(isset($c['windowStart']) ? $c['windowStart'] : ''),
            'windowEnd' => feishu_push_time_or_empty(isset($c['windowEnd']) ? $c['windowEnd'] : ''),
            'template' => isset($c['template']) ? (string)$c['template'] : ''
        );
    }
    return $out;
}

function feishu_push_time_or_empty($value)
{
    $value = trim((string)$value);
    return preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $value) ? $value : '';
}

function feishu_push_config()
{
    $s = settings_data();
    return feishu_push_normalize(isset($s['feishuPush']) ? $s['feishuPush'] : array());
}

/* 未保存过新配置时，用旧版公共通道 / 运营通群提醒的值回填，保证升级后界面与行为一致 */
function feishu_push_effective()
{
    $cfg = feishu_push_config();
    $s = settings_data();
    if (empty($cfg['configured'])) {
        $wh = feishu_webhook_normalize(isset($s['feishuWebhook']) ? $s['feishuWebhook'] : array());
        foreach ($cfg['types'] as $k => $def) {
            if (isset($def['group']) && $def['group'] === 'ops') continue;
            $cfg['types'][$k]['enabled'] = !empty($wh['events'][$k]) && (string)$wh['url'] !== '';
            $cfg['types'][$k]['webhookUrl'] = (string)$wh['url'];
            $cfg['types'][$k]['template'] = isset($wh['templates'][$k]) ? (string)$wh['templates'][$k] : '';
        }
    }
    /* 升级前已存在的运营通飞书群提醒：自动映射到四条运营通类型，无需重填 */
    if (empty($cfg['opsMerged']) && function_exists('ops_feishu_config')) {
        $legacy = ops_feishu_config();
        $opsDefaults = array(
            'opsDue24h' => '24h',
            'opsDue12h' => '12h',
            'opsDue3h' => '3h',
            'opsDue1h' => '1h',
            'opsOverdue' => 'overdue'
        );
        foreach ($opsDefaults as $type => $node) {
            if (!isset($cfg['types'][$type])) continue;
            $cfg['types'][$type]['enabled'] = !empty($legacy['enabled']) && (string)$legacy['url'] !== '';
            $cfg['types'][$type]['webhookUrl'] = (string)$legacy['url'];
            $cfg['types'][$type]['windowStart'] = (string)$legacy['window_start'];
            $cfg['types'][$type]['windowEnd'] = (string)$legacy['window_end'];
        }
    }
    return $cfg;
}

function feishu_push_from_input($input, $current, &$warnings = null)
{
    if (!is_array($warnings)) $warnings = array();
    $cfg = feishu_push_normalize($current);
    $cfg['configured'] = true;
    $inTypes = isset($input['types']) && is_array($input['types']) ? $input['types'] : array();
    foreach (feishu_push_type_defs() as $k => $def) {
        if (!isset($inTypes[$k]) || !is_array($inTypes[$k])) continue;
        $c = $inTypes[$k];
        if (array_key_exists('enabled', $c)) $cfg['types'][$k]['enabled'] = !empty($c['enabled']);
        if (isset($c['targetType'])) $cfg['types'][$k]['targetType'] = $c['targetType'] === 'bitable' ? 'bitable' : 'group';
        if (isset($c['webhookUrl'])) $cfg['types'][$k]['webhookUrl'] = trim(str_limit((string)$c['webhookUrl'], 500));
        if (array_key_exists('pushHour', $c)) {
            $h = (string)$c['pushHour'];
            $cfg['types'][$k]['pushHour'] = $h === '' ? '' : (string)max(0, min(23, (int)$h));
        }
        if (array_key_exists('windowStart', $c)) {
            $v = trim((string)$c['windowStart']);
            if ($v !== '' && feishu_push_time_or_empty($v) === '') {
                throw new ApiException('「' . $def['label'] . '」推送开始时间格式应为 HH:MM');
            }
            $cfg['types'][$k]['windowStart'] = $v;
        }
        if (array_key_exists('windowEnd', $c)) {
            $v = trim((string)$c['windowEnd']);
            if ($v !== '' && feishu_push_time_or_empty($v) === '') {
                throw new ApiException('「' . $def['label'] . '」推送结束时间格式应为 HH:MM');
            }
            $cfg['types'][$k]['windowEnd'] = $v;
        }
        if (isset($c['template'])) {
            $tpl = (string)$c['template'];
            if (mb_strlen($tpl, 'UTF-8') > 2000) {
                throw new ApiException('「' . $def['label'] . '」文案不能超过 2000 字');
            }
            $cfg['types'][$k]['template'] = $tpl;
        }
    }
    if (isset($inTypes['opsDue24h']) || isset($inTypes['opsDue12h']) || isset($inTypes['opsDue3h']) || isset($inTypes['opsDue1h']) || isset($inTypes['opsOverdue'])) {
        $cfg['opsMerged'] = true;
    }
    foreach (feishu_push_type_defs() as $k => $def) {
        $c = $cfg['types'][$k];
        if ($c['enabled'] && $c['webhookUrl'] === '') {
            $cfg['types'][$k]['enabled'] = false;
            $warnings[] = '「' . $def['label'] . '」未填写 Webhook，已自动停用；填写地址后可再次启用。';
        } elseif ($c['webhookUrl'] !== '' && !feishu_url_allowed($c['webhookUrl'])) {
            $warnings[] = '「' . $def['label'] . '」Webhook 地址不是可用的公网 http/https 地址，已保留但发送会失败。';
        }
    }
    return $cfg;
}

/* 精确渲染：只替换占位符，其余字符（含空格与换行）原样保留 */
function feishu_render_template_exact($template, $payload)
{
    $t = (string)$template;
    if ($t === '') return '';
    return preg_replace_callback('/\{([A-Za-z0-9_]+)\}/', function ($m) use ($payload) {
        $k = $m[1];
        if (!array_key_exists($k, $payload)) return $m[0];
        $v = $payload[$k];
        if (is_array($v)) return $m[0];
        if (is_bool($v)) return $v ? '是' : '否';
        if ($v === null) return '';
        return (string)$v;
    }, $t);
}

function feishu_push_event_of_type($type)
{
    $defs = feishu_push_type_defs();
    return isset($defs[$type]) ? $defs[$type]['event'] : '';
}

function feishu_push_type_of_event($event)
{
    $event = (string)$event;
    foreach (feishu_push_type_defs() as $k => $def) {
        if ($def['event'] === $event) return $k;
    }
    return '';
}

/* 推送时间：不限时空字符串；设置整点后只在该小时放行定时类推送 */
function feishu_push_hour_allows($type)
{
    $cfg = feishu_push_effective();
    if (!isset($cfg['types'][$type])) return true;
    $hour = (string)$cfg['types'][$type]['pushHour'];
    if ($hour === '') return true;
    return (int)date('G') === (int)$hour;
}

/* 运营通类型使用时间窗：开始等于结束或留空表示全天，支持跨夜 */
function feishu_push_window_allows($type, $ts = null)
{
    $cfg = feishu_push_effective();
    if (!isset($cfg['types'][$type])) return true;
    $c = $cfg['types'][$type];
    $start = (string)$c['windowStart'];
    $end = (string)$c['windowEnd'];
    if ($start === '' || $end === '') return true;
    return ops_feishu_in_window(array('window_start' => $start, 'window_end' => $end), $ts);
}

/* 同一事件可能有多个运营通节点，用接收人字段里的节点/逾期标记精确识别类型 */
function feishu_push_type_for_row($row)
{
    $event = isset($row['event']) ? (string)$row['event'] : '';
    $recipient = isset($row['recipient_id']) ? (string)$row['recipient_id'] : '';
    if ($event === 'ops.task.due') {
        if ($recipient === '24h') return 'opsDue24h';
        if ($recipient === '12h') return 'opsDue12h';
        if ($recipient === '3h') return 'opsDue3h';
        if ($recipient === '1h') return 'opsDue1h';
        return 'opsDue24h';
    }
    if ($event === 'ops.task.overdue') return 'opsOverdue';
    return feishu_push_type_of_event($event);
}

function feishu_push_url_for_row($row, $fallback)
{
    $type = feishu_push_type_for_row($row);
    if ($type === '') return $fallback;
    $cfg = feishu_push_effective();
    $c = isset($cfg['types'][$type]) ? $cfg['types'][$type] : null;
    if (!$c) return $fallback;
    if (strpos($type, 'ops') === 0) {
        if (empty($c['enabled']) || $c['webhookUrl'] === '') return '';
        return $c['webhookUrl'];
    }
    if (empty($c['enabled']) || $c['webhookUrl'] === '') return $fallback;
    return $c['webhookUrl'];
}

function feishu_push_url_for_event($event, $fallback)
{
    $type = feishu_push_type_of_event($event);
    if ($type === '') return $fallback;
    $cfg = feishu_push_effective();
    if (empty($cfg['configured'])) return $fallback;
    $c = isset($cfg['types'][$type]) ? $cfg['types'][$type] : null;
    if (!$c || empty($c['enabled']) || $c['webhookUrl'] === '') return $fallback;
    return $c['webhookUrl'];
}

/* 保存时校验：仅允许公网 http/https，避免被当作内网探测入口 */
function feishu_url_allowed($url)
{
    $url = trim((string)$url);
    if ($url === '' || strlen($url) > 500) return false;
    $u = parse_url($url);
    if (!$u || empty($u['host'])) return false;
    $scheme = strtolower(isset($u['scheme']) ? $u['scheme'] : '');
    if (!in_array($scheme, array('http', 'https'), true)) return false;
    $host = strtolower(trim((string)$u['host'], '[]'));
    if ($host === '' || $host === 'localhost' || $host === '::1') return false;
    if (preg_match('/^127\./', $host) || preg_match('/^10\./', $host) ||
        preg_match('/^192\.168\./', $host) || preg_match('/^169\.254\./', $host) ||
        preg_match('/^172\.(1[6-9]|2\d|3[01])\./', $host)) {
        return false;
    }
    if (strpos($host, ':') !== false) return false; /* IPv6 字面量 */
    return true;
}

function feishu_webhook_from_input($input, $current)
{
    $cfg = feishu_webhook_normalize($current);
    if (isset($input['enabled'])) $cfg['enabled'] = !empty($input['enabled']);
    if (isset($input['url'])) $cfg['url'] = trim(str_limit((string)$input['url'], 500));
    if (isset($input['advanceValue'])) $cfg['advanceValue'] = (int)$input['advanceValue'];
    if (isset($input['advanceUnit'])) $cfg['advanceUnit'] = (string)$input['advanceUnit'];
    if (isset($input['maxRetries'])) $cfg['maxRetries'] = (int)$input['maxRetries'];
    if (isset($input['events']) && is_array($input['events'])) {
        $cfg['events'] = array(
            'taskDueSoon' => !empty($input['events']['taskDueSoon']),
            'noticePublished' => !empty($input['events']['noticePublished']),
            'reminderOverdue' => !empty($input['events']['reminderOverdue']),
            'expiryDue' => !empty($input['events']['expiryDue']),
            'expiryDaily' => !empty($input['events']['expiryDaily'])
        );
    }
    if (isset($input['templates']) && is_array($input['templates'])) {
        $map = array('taskDueSoon' => '任务即将到期', 'noticePublished' => '通知发布', 'reminderOverdue' => '提醒逾期', 'expiryDue' => '效期临期', 'expiryDaily' => '效期日报');
        foreach ($map as $k => $label) {
            $v = isset($input['templates'][$k]) ? (string)$input['templates'][$k] : '';
            if (mb_strlen(trim($v), 'UTF-8') > 1000) throw new ApiException('「' . $label . '」模板不能超过 1000 字');
            $cfg['templates'][$k] = $v;
        }
    }
    $cfg = feishu_webhook_normalize($cfg);
    if ($cfg['url'] !== '' && !feishu_url_allowed($cfg['url'])) {
        throw new ApiException('webhook 地址不合法：仅支持公网 http/https 地址');
    }
    if ($cfg['enabled'] && $cfg['url'] === '') {
        throw new ApiException('启用推送前请填写 webhook 地址');
    }
    if (!$cfg['events']['taskDueSoon'] && !$cfg['events']['noticePublished'] && !$cfg['events']['reminderOverdue'] && !$cfg['events']['expiryDue'] && !$cfg['events']['expiryDaily']) {
        throw new ApiException('请至少选择一个事件类型');
    }
    return $cfg;
}

/* ---------------- 个人提醒通道配置 ---------------- */

function personal_webhook_defaults()
{
    return array(
        'enabled' => false,
        'url' => '',
        'maxRetries' => 3,
        'events' => array('system' => true, 'task' => true, 'private' => true, 'schedule' => true, 'birthday' => true),
        'templates' => array('system' => '', 'task' => '', 'private' => '', 'test' => '', 'schedule' => '', 'birthday' => '')
    );
}

function personal_webhook_normalize($raw)
{
    $cfg = array_merge(personal_webhook_defaults(), is_array($raw) ? $raw : array());
    $cfg['enabled'] = !empty($cfg['enabled']);
    $cfg['url'] = trim((string)$cfg['url']);
    $cfg['maxRetries'] = max(1, min(5, (int)$cfg['maxRetries']));
    $e = isset($cfg['events']) && is_array($cfg['events']) ? $cfg['events'] : array();
    $cfg['events'] = array(
        'system' => array_key_exists('system', $e) ? !empty($e['system']) : true,
        'task' => array_key_exists('task', $e) ? !empty($e['task']) : true,
        'private' => array_key_exists('private', $e) ? !empty($e['private']) : true,
        'schedule' => array_key_exists('schedule', $e) ? !empty($e['schedule']) : true,
        'birthday' => array_key_exists('birthday', $e) ? !empty($e['birthday']) : true,
        'shift' => array_key_exists('shift', $e) ? !empty($e['shift']) : true
    );
    $tpl = isset($cfg['templates']) && is_array($cfg['templates']) ? $cfg['templates'] : array();
    $cfg['templates'] = array(
        'system' => feishu_template_clean(isset($tpl['system']) ? $tpl['system'] : ''),
        'task' => feishu_template_clean(isset($tpl['task']) ? $tpl['task'] : ''),
        'private' => feishu_template_clean(isset($tpl['private']) ? $tpl['private'] : ''),
        'test' => feishu_template_clean(isset($tpl['test']) ? $tpl['test'] : ''),
        'schedule' => feishu_template_clean(isset($tpl['schedule']) ? $tpl['schedule'] : ''),
        'birthday' => feishu_template_clean(isset($tpl['birthday']) ? $tpl['birthday'] : ''),
        'shift' => feishu_template_clean(isset($tpl['shift']) ? $tpl['shift'] : '')
    );
    return $cfg;
}

function personal_webhook_config()
{
    $s = settings_data();
    return personal_webhook_normalize(isset($s['personalWebhook']) ? $s['personalWebhook'] : array());
}

function personal_webhook_from_input($input, $current)
{
    $cfg = personal_webhook_normalize($current);
    if (isset($input['enabled'])) $cfg['enabled'] = !empty($input['enabled']);
    if (isset($input['url'])) $cfg['url'] = trim(str_limit((string)$input['url'], 500));
    if (isset($input['maxRetries'])) $cfg['maxRetries'] = (int)$input['maxRetries'];
    if (isset($input['events']) && is_array($input['events'])) {
        $cfg['events'] = array(
            'system' => !empty($input['events']['system']),
            'task' => !empty($input['events']['task']),
            'private' => !empty($input['events']['private']),
            'schedule' => !empty($input['events']['schedule']),
            'birthday' => !empty($input['events']['birthday']),
            'shift' => !empty($input['events']['shift'])
        );
    }
    if (isset($input['templates']) && is_array($input['templates'])) {
        $map = array('system' => '系统通知/审批结果', 'task' => '任务指派与审核', 'private' => '私信', 'test' => '测试', 'schedule' => '日程提醒', 'birthday' => '生日关怀', 'shift' => '今日排班');
        foreach ($map as $k => $label) {
            $v = isset($input['templates'][$k]) ? (string)$input['templates'][$k] : '';
            if (mb_strlen(trim($v), 'UTF-8') > 1000) throw new ApiException('「' . $label . '」模板不能超过 1000 字');
            $cfg['templates'][$k] = $v;
        }
    }
    $cfg = personal_webhook_normalize($cfg);
    if ($cfg['url'] !== '' && !feishu_url_allowed($cfg['url'])) {
        throw new ApiException('个人提醒 webhook 地址不合法：仅支持公网 http/https 地址');
    }
    if ($cfg['enabled'] && $cfg['url'] === '') {
        throw new ApiException('启用个人提醒前请填写 webhook 地址');
    }
    if (!$cfg['events']['system'] && !$cfg['events']['task'] && !$cfg['events']['private'] && !$cfg['events']['schedule'] && !$cfg['events']['birthday'] && !$cfg['events']['shift']) {
        throw new ApiException('请至少选择一个个人提醒事件');
    }
    return $cfg;
}

/* ---------------- 推送内容 ---------------- */

function feishu_webhook_event_label($event)
{
    $map = array(
        'task.due_soon' => '任务即将到期',
        'reminder.overdue' => '提醒已逾期',
        'notices.published' => '通知发布',
        'expiry.due_soon' => '效期临期',
        'expiry.daily' => '效期日报',
        'personal.system' => '个人提醒 · 系统/审批',
        'personal.task' => '个人提醒 · 任务',
        'personal.private' => '个人提醒 · 私信',
        'personal.schedule' => '个人提醒 · 日程',
        'personal.birthday' => '个人提醒 · 生日关怀',
        'personal.shift' => '个人提醒 · 今日排班',
        'personal.test' => '个人提醒 · 测试',
        'test' => '测试推送'
    );
    return isset($map[$event]) ? $map[$event] : $event;
}

/* 通知正文摘要：压缩空白，最多 100 字 */
function notice_webhook_summary($body, $max = 100)
{
    $text = trim(preg_replace('/\s+/u', ' ', (string)$body));
    $len = function_exists('mb_strlen') ? mb_strlen($text, 'UTF-8') : strlen($text);
    if ($len <= $max) return $text;
    return (function_exists('mb_substr') ? mb_substr($text, 0, $max, 'UTF-8') : substr($text, 0, $max)) . '…';
}

function feishu_reminder_text($p)
{
    $lines = array();
    $lines[] = '【提醒已逾期】' . $p['storeName'];
    $lines[] = '提醒：' . $p['taskTitle'];
    if (!empty($p['groupTitle']) && $p['groupTitle'] !== $p['taskTitle']) $lines[] = '所属母提醒：' . $p['groupTitle'];
    $lines[] = '执行日期：' . $p['periodDate'];
    $lines[] = '截止时间：' . $p['deadlineAt'];
    if (!empty($p['assignee'])) $lines[] = '执行人：' . $p['assignee'];
    $lines[] = '状态：已逾期，请尽快处理';
    $lines[] = '（由门店人员管理系统推送）';
    return implode("\n", $lines);
}

function feishu_webhook_text($p)
{
    $lines = array();
    $lines[] = '【' . $p['eventLabel'] . '】' . $p['storeName'];
    $lines[] = '任务：' . $p['taskTitle'];
    if (!empty($p['groupTitle']) && $p['groupTitle'] !== $p['taskTitle']) $lines[] = '所属母任务：' . $p['groupTitle'];
    $lines[] = '执行日期：' . $p['periodDate'];
    $lines[] = '截止时间：' . $p['deadlineAt'];
    if (!empty($p['assignee'])) $lines[] = '指派人：' . $p['assignee'];
    $lines[] = '待完成数量：' . $p['pendingCount'];
    if (!empty($p['progressText'])) $lines[] = '整组进度：' . $p['progressText'];
    $lines[] = '距截止：约 ' . $p['remainMinutes'] . ' 分钟';
    $lines[] = '（由门店人员管理系统推送）';
    return implode("\n", $lines);
}

function feishu_notice_text($p)
{
    $lines = array();
    $lines[] = '【通知发布】' . $p['category'] . ' · ' . $p['noticeTitle'];
    if ($p['summary'] !== '') $lines[] = $p['summary'];
    $lines[] = '发布人：' . ($p['publisher'] !== '' ? $p['publisher'] : '门店管理组');
    $lines[] = '发布时间：' . $p['publishedAt'];
    $lines[] = '发布方式：' . $p['scheduledText'];
    if (!empty($p['noticeLink'])) $lines[] = '公告链接：' . $p['noticeLink'];
    if ($p['flags'] !== '') $lines[] = '标记：' . $p['flags'];
    $lines[] = '门店：' . $p['storeName'];
    $lines[] = '（由门店人员管理系统推送）';
    return implode("\n", $lines);
}

function feishu_personal_text($p)
{
    $lines = array();
    $lines[] = '【个人提醒】' . $p['recipientName'] . ' · ' . $p['title'];
    if ($p['summary'] !== '') $lines[] = $p['summary'];
    $lines[] = '消息类型：' . $p['messageTypeLabel'];
    $lines[] = '发送人：' . $p['sender'];
    $lines[] = '时间：' . $p['sentAt'];
    $lines[] = '门店：' . $p['storeName'];
    if ($p['link'] !== '') $lines[] = '跳转：' . $p['link'];
    $lines[] = '接收人：' . $p['recipientName'] . ' / ' . $p['recipientPhone']
        . ($p['recipientFeishuStaffNo'] !== '' ? ' / 飞书工号 ' . $p['recipientFeishuStaffNo'] : '')
        . ($p['recipientFeishuId'] !== '' ? ' / ' . $p['recipientFeishuId'] : '');
    $lines[] = '（由门店人员管理系统推送）';
    return implode("\n", $lines);
}

function feishu_expiry_text($p)
{
    $lines = array();
    $lines[] = '【效期临期】' . $p['categoryName'] . ' · ' . $p['materialName'];
    $lines[] = '到期时间：' . $p['dueText'] . '（剩余 ' . $p['remainMinutes'] . ' 分钟）';
    $lines[] = '检查日期：' . $p['checkDate'];
    if (!empty($p['registeredBy'])) $lines[] = '登记人：' . $p['registeredBy'];
    if (!empty($p['note'])) $lines[] = '备注：' . $p['note'];
    $lines[] = '处理方式：到期前请在「效期」页标记已处理';
    $lines[] = '门店：' . $p['storeName'];
    $lines[] = '（由门店人员管理系统推送）';
    return implode("\n", $lines);
}

function feishu_expiry_daily_text($p)
{
    $lines = array();
    $lines[] = '【效期日报】' . $p['date'] . ' ' . $p['slot'] . ' · 今日到期 ' . $p['count'] . ' 项';
    $lines[] = $p['listText'];
    $lines[] = '门店：' . $p['storeName'] . '（' . $p['storeCode'] . '）';
    $lines[] = '（由门店人员管理系统推送）';
    return implode("\n", $lines);
}

function feishu_expiry_status_label($status)
{
    if ($status === 'scrapped') return '已报废';
    if ($status === 'processed') return '已处理';
    return '未处理';
}

/* 日报清单限 30 行、1800 字，超出只提示总数，避免飞书消息过长 */
function feishu_expiry_daily_list_text($rows)
{
    $lines = array();
    $chars = 0;
    $shown = 0;
    $total = count($rows);
    foreach ($rows as $r) {
        if ($shown >= 30) break;
        $category = isset($r['category_name']) && (string)$r['category_name'] !== '' ? (string)$r['category_name'] : '未分类';
        $material = isset($r['material_name']) && (string)$r['material_name'] !== '' ? (string)$r['material_name'] : '未命名';
        $createdBy = isset($r['created_by']) && (string)$r['created_by'] !== '' ? (string)$r['created_by'] : '—';
        $checkDate = isset($r['check_date']) && (string)$r['check_date'] !== '' ? (string)$r['check_date'] : '—';
        $line = ($shown + 1) . '. ' . $category . ' / ' . $material
            . ' · ' . substr((string)$r['due_at'], 11, 5)
            . ' · 登记 ' . $createdBy . '（' . $checkDate . '）'
            . ' · ' . feishu_expiry_status_label((string)$r['status']);
        $len = mb_strlen($line, 'UTF-8');
        if ($chars + $len > 1800) break;
        $lines[] = $line;
        $chars += $len + 1;
        $shown++;
    }
    if ($shown < $total) $lines[] = '…另有 ' . ($total - $shown) . ' 项，请前往效期总览查看';
    return implode("\n", $lines);
}

function feishu_schedule_text($p)
{    $lines = array();
    $lines[] = '【日程提醒】' . $p['scheduleTitle'];
    $lines[] = '时间：' . $p['scheduleDate'] . ' ' . $p['scheduleStartTime'] . ($p['scheduleEndTime'] !== '' ? ' - ' . $p['scheduleEndTime'] : '');
    if ($p['scheduleLocation'] !== '') $lines[] = '地点：' . $p['scheduleLocation'];
    if ($p['scheduleRemark'] !== '') $lines[] = '备注：' . $p['scheduleRemark'];
    $lines[] = '创建人：' . $p['sender'];
    $lines[] = '提醒：' . $p['remindText'];
    $lines[] = '门店：' . $p['storeName'];
    $lines[] = '（由门店人员管理系统推送）';
    return implode("\n", $lines);
}

/* 日程提醒：访问时惰性扫描，创建者与全部关联人各推一次；按「日程 + 提醒档 + 接收人」去重 */
function feishu_personal_schedule_tick()
{
    /* 计划任务刚跑过时跳过前端惰性扫描，避免重复入队 */
    if (function_exists('cron_ran_within') && cron_ran_within(90)) return 0;
    $cfg = personal_webhook_config();
    if (!$cfg['enabled'] || empty($cfg['events']['schedule'])) return 0;
    if ($cfg['url'] === '' || !feishu_url_allowed($cfg['url'])) return 0;
    $now = now_dt();
    $nowTs = strtotime($now);
    $info = store_info();
    $inserted = 0;
    $staffMap = array();
    foreach (db()->query('SELECT * FROM staff')->fetchAll() as $s) $staffMap[$s['id']] = $s;
    $pmap = array();
    foreach (db()->query('SELECT schedule_id, staff_id FROM schedule_participants')->fetchAll() as $pr) {
        $pmap[(string)$pr['schedule_id']][] = (string)$pr['staff_id'];
    }
    try {
        $st = db()->prepare("SELECT * FROM schedules
                             WHERE status = 'active' AND remind_minutes <> 0
                               AND schedule_date BETWEEN ? AND ? LIMIT 100");
        $st->execute(array(date('Y-m-d', $nowTs - 86400), date('Y-m-d', $nowTs + 86400)));
        $rows = $st->fetchAll();
    } catch (Exception $e) {
        return 0;
    }
    foreach ($rows as $r) {
        $startTs = strtotime($r['schedule_date'] . ' ' . $r['start_time']);
        if ($startTs === false) continue;
        $remind = (int)$r['remind_minutes'];
        $remindAt = $startTs - max(0, $remind) * 60;
        /* 到点后 1 小时内仍可补发；再晚不打扰 */
        if ($nowTs < $remindAt || $nowTs > $startTs + 3600) continue;
        $ownerId = (string)$r['staff_id'];
        $owner = isset($staffMap[$ownerId]) ? $staffMap[$ownerId] : array();
        $senderDisplay = display_name(isset($owner['name']) ? $owner['name'] : '', isset($owner['nickname']) ? $owner['nickname'] : '');
        $remindText = $remind === -1 ? '到点提醒' : ('提前 ' . $remind . ' 分钟');
        $startText = substr((string)$r['start_time'], 0, 5);
        $endText = $r['end_time'] ? substr((string)$r['end_time'], 0, 5) : '';
        $recipients = array($ownerId);
        if (isset($pmap[(string)$r['id']])) {
            foreach ($pmap[(string)$r['id']] as $pid) $recipients[] = $pid;
        }
        $recipients = array_values(array_unique($recipients));
        foreach ($recipients as $rid) {
            $rcp = isset($staffMap[$rid]) ? $staffMap[$rid] : null;
            if (!$rcp || $rcp['status'] !== 'active') continue;
            $display = display_name((string)$rcp['name'], isset($rcp['nickname']) ? (string)$rcp['nickname'] : '');
            $payload = array(
                'event' => 'personal.schedule', 'eventLabel' => '个人提醒 · 日程', 'channel' => 'personal',
                'title' => '日程提醒：' . $r['title'],
                'messageType' => 'schedule', 'messageTypeLabel' => '日程提醒',
                'summary' => (string)$r['remark'],
                'sender' => $senderDisplay !== '' ? $senderDisplay : $display, 'sentAt' => $now,
                'storeName' => $info['shortName'], 'storeCode' => $info['code'],
                'link' => 'schedule.html', 'page' => 'schedule',
                'refId' => (string)$r['id'], 'messageId' => (string)$r['id'],
                'recipientId' => $rid, 'recipientName' => $display,
                'recipientRealName' => (string)$rcp['name'], 'recipientNickname' => (string)$rcp['nickname'],
                'recipientPhone' => (string)$rcp['phone'],
                'recipientFeishuId' => (string)$rcp['feishu_id'],
                'recipientFeishuStaffNo' => (string)$rcp['feishu_emp_no'],
                'scheduleId' => (string)$r['id'], 'scheduleTitle' => (string)$r['title'],
                'scheduleDate' => (string)$r['schedule_date'], 'scheduleStartTime' => $startText,
                'scheduleEndTime' => $endText, 'scheduleLocation' => (string)$r['location'],
                'scheduleRemark' => (string)$r['remark'], 'remindText' => $remindText,
                'creatorName' => $senderDisplay
            );
            $payload['text'] = feishu_apply_template(isset($cfg['templates']['schedule']) ? $cfg['templates']['schedule'] : '', $payload, feishu_schedule_text($payload));
            $key = 'personal.schedule|' . $r['id'] . '|' . $remind . '|' . $rid;
            if (feishu_webhook_insert('personal.schedule', $key, $payload, 'schedule', (string)$r['id'], $cfg['maxRetries'], $now, 'personal', $rid)) {
                $inserted++;
            }
        }
    }
    if ($inserted) feishu_webhook_flush($cfg, 3, 'personal');
    return $inserted;
}

function feishu_public_test_text($p)
{
    return '【测试推送】' . $p['storeName'] . "\n这是系统设置页发送的测试消息，收到即表示地址可达。\n发送时间：" . $p['sentAt'] . "\n（由门店人员管理系统推送）";
}

function feishu_personal_test_text($p)
{
    $lines = array();
    $lines[] = '【个人提醒 · 测试】' . $p['recipientName'] . ' · ' . $p['title'];
    $lines[] = $p['summary'];
    $lines[] = '接收人：' . $p['recipientName'] . ' / ' . $p['recipientPhone']
        . ($p['recipientFeishuStaffNo'] !== '' ? ' / 飞书工号 ' . $p['recipientFeishuStaffNo'] : '')
        . ($p['recipientFeishuId'] !== '' ? ' / ' . $p['recipientFeishuId'] : '');
    $lines[] = '时间：' . $p['sentAt'];
    $lines[] = '门店：' . $p['storeName'];
    $lines[] = '（由门店人员管理系统推送）';
    return implode("\n", $lines);
}

/* 模板预览用示例数据（不落库、不发请求） */
function feishu_webhook_sample_payload($event)
{
    $info = store_info();
    $now = now_dt();
    $today = date('Y-m-d');
    $staff = array();
    try {
        $st = db()->query("SELECT * FROM staff WHERE status = 'active' ORDER BY id LIMIT 1");
        $staff = $st ? $st->fetch() : array();
    } catch (Exception $e) {
        $staff = array();
    }
    if (!$staff) $staff = array('id' => 'S001', 'name' => '张明', 'nickname' => '', 'phone' => '13900000001', 'feishu_id' => '', 'feishu_emp_no' => '');
    $name = (string)$staff['name'];
    $nickname = isset($staff['nickname']) ? (string)$staff['nickname'] : '';
    $display = display_name($name, $nickname);
    $phone = isset($staff['phone']) ? (string)$staff['phone'] : '';
    $feishuId = isset($staff['feishu_id']) ? (string)$staff['feishu_id'] : '';
    $feishuNo = isset($staff['feishu_emp_no']) ? (string)$staff['feishu_emp_no'] : '';

    if (strpos($event, 'ops') === 0) {
        $isOverdue = $event === 'opsOverdue';
        $node = $isOverdue ? 'overdue' : substr($event, 6); /* opsDue24h -> 24h */
        $nodeLabel = $isOverdue ? '已逾期' : ('截止前 ' . (int)$node . ' 小时');
        $deadline = $today . ' 22:00';
        $text = $isOverdue
            ? "【运营通待办·已逾期】" . $info['shortName'] . "\n任务：晚班闭店检查\n任务类型：门店日常巡检 · 每月\n截止时间：" . $deadline . "\n逾期天数：1 天\n任务链接：https://example.com/ops-reminders?id=OR001\n（由门店人员管理系统推送）"
            : "【运营通待办·即将到期】" . $info['shortName'] . "\n任务：晚班闭店检查\n任务类型：门店日常巡检 · 每月\n截止时间：" . $deadline . "\n剩余时间：" . ((int)$node) . " 小时\n提醒节点：" . $nodeLabel . "\n任务链接：https://example.com/ops-reminders?id=OR001\n（由门店人员管理系统推送）";
        return array(
            'event' => $isOverdue ? 'ops.task.overdue' : 'ops.task.due',
            'eventLabel' => $isOverdue ? '运营通待办·已逾期' : '运营通待办·即将到期',
            'title' => $isOverdue ? '运营通待办已逾期' : '运营通待办即将到期',
            'taskTitle' => '晚班闭店检查',
            'typeLabel' => '门店日常巡检',
            'typeText' => '门店日常巡检 · 每月',
            'deadlineAt' => $deadline . ':00',
            'deadlineText' => $deadline,
            'node' => $node,
            'nodeLabel' => $nodeLabel,
            'remainMinutes' => $isOverdue ? 0 : ((int)$node) * 60,
            'remainText' => $isOverdue ? '已逾期' : ((int)$node) . ' 小时',
            'overdueDays' => $isOverdue ? 1 : 0,
            'jumpUrl' => 'https://example.com/ops-reminders?id=OR001',
            'storeName' => $info['shortName'], 'storeCode' => $info['code'],
            'page' => 'tasks', 'link' => 'tasks.html', 'sentAt' => $now,
            'text' => $text
        );
    }
    if ($event === 'taskDueSoon') {
        return array(
            'event' => 'task.due_soon', 'eventLabel' => '任务即将到期',
            'title' => '门店任务即将到期',
            'taskTitle' => '晚班闭店检查', 'groupTitle' => '门店日常巡检',
            'periodDate' => $today, 'deadlineAt' => $today . ' 22:00:00', 'deadlineText' => $today . ' 22:00',
            'assignee' => $display,
            'storeName' => $info['shortName'], 'storeCode' => $info['code'],
            'pendingCount' => 2, 'approvedCount' => 3, 'totalCount' => 5, 'progressText' => '3/5',
            'advanceMinutes' => 30, 'remainMinutes' => 30,
            'page' => 'tasks', 'link' => 'tasks.html', 'sentAt' => $now
        );
    }
    if ($event === 'reminderOverdue') {
        return array(
            'event' => 'reminder.overdue', 'eventLabel' => '提醒已逾期',
            'title' => '门店提醒已逾期',
            'taskTitle' => '每日闭店安全检查', 'groupTitle' => '',
            'reminderId' => 'T002', 'periodDate' => $today,
            'deadlineAt' => $today . ' 22:00:00', 'deadlineText' => $today . ' 22:00',
            'assignee' => $display,
            'storeName' => $info['shortName'], 'storeCode' => $info['code'],
            'page' => 'tasks', 'link' => 'tasks.html?tab=reminder', 'sentAt' => $now
        );
    }
    if ($event === 'noticePublished') {
        return array(
            'event' => 'notices.published', 'eventLabel' => '通知发布',
            'title' => '门店通知发布', 'noticeId' => 'N001',
            'category' => '门店通知', 'noticeTitle' => '关于秋季排班的通知',
            'summary' => '本周起门店晚间排班调整为两班制，请各位伙伴留意到岗时间。',
            'publisher' => $display, 'publishedAt' => $now,
            'important' => true, 'pinned' => false, 'scheduled' => false,
            'scheduledText' => '立即发布', 'flags' => '重要',
            'noticeLink' => 'https://example.com/notice.html?id=N001',
            'storeName' => $info['shortName'], 'storeCode' => $info['code'],
            'page' => 'notices', 'link' => 'notices.html', 'sentAt' => $now
        );
    }
    if ($event === 'expiryDue') {
        return array(
            'event' => 'expiry.due_soon', 'eventLabel' => '效期临期',
            'title' => '原物料即将到期',
            'recordId' => 'ER0001', 'materialId' => 'EM01', 'materialName' => '生菜',
            'categoryId' => 'EC01', 'categoryName' => '冷藏', 'checkDate' => $today,
            'dueAt' => $today . ' 23:00:00', 'dueText' => $today . ' 23:00',
            'remainMinutes' => 30, 'registeredBy' => $display, 'note' => '',
            'storeName' => $info['shortName'], 'storeCode' => $info['code'],
            'page' => 'expiry', 'link' => 'expiry.html', 'sentAt' => $now
        );
    }
    if ($event === 'expiryDaily') {
        $y = date('Y-m-d', strtotime($today . ' -1 day'));
        return array(
            'event' => 'expiry.daily', 'eventLabel' => '效期日报', 'title' => '今日到期物料汇总',
            'date' => $today, 'slot' => '09:00', 'slotKey' => '0900', 'count' => 2,
            'listText' => "1. 冷藏 / 生菜 · 23:00 · 登记 " . $display . "（" . $y . "） · 未处理\n"
                . "2. 冷冻 / 藤椒腿肉 · 18:00 · 登记 李婷（" . $y . "） · 已处理",
            'storeName' => $info['shortName'], 'storeCode' => $info['code'],
            'page' => 'expiry', 'link' => 'expiry.html', 'sentAt' => $now
        );
    }
    if ($event === 'birthday') {
        return array(
            'event' => 'personal.birthday', 'eventLabel' => '个人提醒 · 生日关怀', 'channel' => 'personal',
            'title' => '生日快乐', 'messageType' => 'birthday', 'messageTypeLabel' => '生日关怀',
            'summary' => $display . '，生日快乐！愿你今天被温柔以待，忙里也有甜。',
            'sender' => '门店管理组', 'sentAt' => $now,
            'storeName' => $info['shortName'], 'storeCode' => $info['code'],
            'link' => 'profile.html', 'page' => 'profile',
            'refId' => 'BIRTHDAY' . date('Y'), 'messageId' => 'BIRTHDAY' . date('Y'),
            'recipientId' => (string)$staff['id'], 'recipientName' => $display,
            'recipientRealName' => $name, 'recipientNickname' => $nickname,
            'recipientPhone' => $phone, 'recipientFeishuId' => $feishuId,
            'recipientFeishuStaffNo' => $feishuNo
        );
    }
    if ($event === 'shift') {
        $segText = "1. 10:00-14:00 前台站 · 补货与清洁\n2. 17:00-22:00 饮料站 · 备料与收档";
        return array(
            'event' => 'personal.shift', 'eventLabel' => '个人提醒 · 今日排班', 'channel' => 'personal',
            'title' => '今日排班已更新', 'messageType' => 'dailyShift', 'messageTypeLabel' => '今日排班',
            'summary' => '10:00-14:00 前台站 1. 10:00-14:00 前台站 · 补货与清洁 2. 17:00-22:00 饮料站 · 备料与收档',
            'sender' => '门店管理组', 'sentAt' => $now,
            'storeName' => $info['shortName'], 'storeCode' => $info['code'],
            'link' => 'profile.html', 'page' => 'profile',
            'refId' => 'SHIFT-' . $today . '-' . $staff['id'], 'messageId' => 'SHIFT-' . $today . '-' . $staff['id'],
            'recipientId' => (string)$staff['id'], 'recipientName' => $display,
            'recipientRealName' => $name, 'recipientNickname' => $nickname,
            'recipientPhone' => $phone, 'recipientFeishuId' => $feishuId,
            'recipientFeishuStaffNo' => $feishuNo,
            'shiftDate' => $today,
            'shiftSegments' => array(
                array('segmentNo' => 1, 'startTime' => '10:00', 'endTime' => '14:00', 'station' => '前台站', 'task' => '补货与清洁'),
                array('segmentNo' => 2, 'startTime' => '17:00', 'endTime' => '22:00', 'station' => '饮料站', 'task' => '备料与收档')
            ),
            'shiftSegmentsText' => $segText,
            'shiftStartTime' => '10:00', 'shiftEndTime' => '14:00',
            'shiftStation' => '前台站', 'shiftTask' => '补货与清洁',
            'shiftReminder' => '高峰转低峰请随手清洁，并检查岗位物料归位与密封'
        );
    }
    if ($event === 'schedule') {
        return array(
            'event' => 'personal.schedule', 'eventLabel' => '个人提醒 · 日程', 'channel' => 'personal',
            'title' => '日程提醒：门店周会', 'messageType' => 'schedule', 'messageTypeLabel' => '日程提醒',
            'summary' => '讨论本周排班与新品推广。', 'sender' => $display, 'sentAt' => $now,
            'storeName' => $info['shortName'], 'storeCode' => $info['code'],
            'link' => 'schedule.html', 'page' => 'schedule',
            'refId' => 'SC001', 'messageId' => 'SC001',
            'recipientId' => (string)$staff['id'], 'recipientName' => $display,
            'recipientRealName' => $name, 'recipientNickname' => $nickname,
            'recipientPhone' => $phone, 'recipientFeishuId' => $feishuId, 'recipientFeishuStaffNo' => $feishuNo,
            'scheduleId' => 'SC001', 'scheduleTitle' => '门店周会',
            'scheduleDate' => $today, 'scheduleStartTime' => '10:00', 'scheduleEndTime' => '11:00',
            'scheduleLocation' => '门店二楼', 'scheduleRemark' => '讨论本周排班与新品推广。',
            'remindText' => '提前 15 分钟', 'creatorName' => $display
        );
    }
    $eventKey = $event === 'test' ? 'test' : ($event === 'task' ? 'task' : ($event === 'private' ? 'private' : 'system'));
    $label = $eventKey === 'system' ? '系统/审批' : ($eventKey === 'task' ? '任务' : ($eventKey === 'private' ? '私信' : '测试'));
    return array(
        'event' => 'personal.' . $eventKey, 'eventLabel' => '个人提醒 · ' . $label,
        'channel' => 'personal',
        'title' => $eventKey === 'test' ? '个人提醒连通性测试' : ('个人提醒 · ' . $label),
        'messageType' => $eventKey === 'private' ? 'private' : ($eventKey === 'task' ? 'task' : 'system'),
        'messageTypeLabel' => $eventKey === 'private' ? '私信' : ($eventKey === 'task' ? '任务' : '系统通知'),
        'summary' => '这是一条示例摘要，用于预览模板渲染效果。',
        'sender' => '门店管理组', 'sentAt' => $now,
        'storeName' => $info['shortName'], 'storeCode' => $info['code'],
        'link' => 'messages.html', 'page' => 'messages',
        'refId' => 'TEST' . date('YmdHis'), 'messageId' => 'TEST' . date('YmdHis'),
        'recipientId' => (string)$staff['id'], 'recipientName' => $display,
        'recipientRealName' => $name, 'recipientNickname' => $nickname,
        'recipientPhone' => $phone, 'recipientFeishuId' => $feishuId,
        'recipientFeishuStaffNo' => $feishuNo
    );
}

function feishu_webhook_event_default_text($event, $payload)
{
    if (strpos($event, 'ops') === 0) return isset($payload['text']) ? (string)$payload['text'] : '';
    if ($event === 'taskDueSoon') return feishu_webhook_text($payload);
    if ($event === 'reminderOverdue') return feishu_reminder_text($payload);
    if ($event === 'noticePublished') return feishu_notice_text($payload);
    if ($event === 'expiryDue') return feishu_expiry_text($payload);
    if ($event === 'expiryDaily') return feishu_expiry_daily_text($payload);
    if ($event === 'test') {
        $p = $payload;
        $p['text'] = '';
        return feishu_personal_test_text($p);
    }
    if ($event === 'birthday') {
        return "【生日关怀】" . $payload['recipientName'] . "\n" . $payload['summary']
            . "\n发送人：" . $payload['sender'] . "\n时间：" . $payload['sentAt']
            . "\n门店：" . $payload['storeName'] . "\n（由门店人员管理系统推送）";
    }
    if ($event === 'shift') {
        $lines = array('【今日排班】' . $payload['recipientName'] . ' · ' . $payload['shiftDate'], $payload['shiftSegmentsText']);
        if (trim((string)$payload['shiftReminder']) !== '') $lines[] = '提醒：' . $payload['shiftReminder'];
        $lines[] = '发送人：' . $payload['sender'];
        $lines[] = '门店：' . $payload['storeName'];
        $lines[] = '（由门店人员管理系统推送）';
        return implode("\n", $lines);
    }
    if ($event === 'schedule') return feishu_schedule_text($payload);
    return feishu_personal_text($payload);
}

function api_webhook_preview($in)
{
    require_super();
    $event = in_str($in, 'event', 40, 'taskDueSoon');
    $allowed = array('taskDueSoon', 'reminderOverdue', 'noticePublished', 'expiryDue', 'expiryDaily', 'system', 'task', 'private', 'test', 'schedule', 'birthday', 'shift');
    if (!in_array($event, $allowed, true)) {
        throw new ApiException('未知的模板事件：' . ($event === '' ? '(空)' : $event) . '；允许的事件键：' . implode('、', $allowed));
    }
    $template = isset($in['template']) ? (string)$in['template'] : '';
    if (mb_strlen(trim($template), 'UTF-8') > 1000) throw new ApiException('模板不能超过 1000 字');
    $payload = feishu_webhook_sample_payload($event);
    $text = feishu_apply_template($template, $payload, feishu_webhook_event_default_text($event, $payload));
    $placeholders = array();
    foreach ($payload as $k => $v) {
        if (is_scalar($v) && $k !== 'text') $placeholders[] = $k;
    }
    sort($placeholders);
    return array('ok' => true, 'text' => $text, 'placeholders' => $placeholders);
}

function feishu_webhook_insert($event, $dedupeKey, $payload, $refType, $refId, $maxAttempts, $now, $channel = 'public', $recipientId = '')
{
    try {
        $st = db()->prepare('INSERT IGNORE INTO webhook_push_logs (event, channel, recipient_id, dedupe_key, ref_type, ref_id, status, attempts, max_attempts, payload_json, next_retry_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
        $st->execute(array(
            $event,
            in_array($channel, array('personal', 'ops'), true) ? $channel : 'public',
            str_limit((string)$recipientId, 40),
            str_limit($dedupeKey, 120),
            $refType,
            str_limit($refId, 40),
            'pending', 0, max(1, (int)$maxAttempts),
            json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            $now, $now, $now
        ));
        return $st->rowCount() > 0;
    } catch (Exception $e) {
        error_log('feishu_webhook_insert failed: ' . $e->getMessage());
        return false;
    }
}

function feishu_http_error_type($curlErrno, $error)
{
    $map = array(6 => 'dns', 7 => 'connect', 28 => 'timeout', 35 => 'ssl', 60 => 'ssl', 51 => 'ssl');
    if ($curlErrno && isset($map[$curlErrno])) return $map[$curlErrno];
    $e = strtolower((string)$error);
    if (strpos($e, 'timed out') !== false || strpos($e, 'timeout') !== false) return 'timeout';
    if (strpos($e, 'resolve') !== false || strpos($e, 'dns') !== false) return 'dns';
    if (strpos($e, 'ssl') !== false || strpos($e, 'certificate') !== false) return 'ssl';
    return 'connect';
}

/**
 * 投递一次 JSON POST。硬性超时：连接 2 秒 / 总计 4 秒。
 * 返回 ok、httpStatus、error、errorType、response、elapsedMs，任何环境都不允许无限等待。
 */
function feishu_webhook_http_post($url, $body, $connectTimeout = 2, $totalTimeout = 4)
{
    $start = microtime(true);
    $headers = array('Content-Type: application/json', 'Accept: application/json');
    $httpStatus = 0;
    $response = '';
    $error = '';
    $errorType = '';
    $connectTimeout = max(1, (int)$connectTimeout);
    $totalTimeout = max(2, (int)$totalTimeout);

    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        if ($ch === false) {
            return array(
                'ok' => false, 'httpStatus' => 0, 'response' => '',
                'error' => '环境异常：cURL 初始化失败', 'errorType' => 'unsupported',
                'elapsedMs' => (int)round((microtime(true) - $start) * 1000)
            );
        }
        curl_setopt_array($ch, array(
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => $connectTimeout,
            CURLOPT_TIMEOUT => $totalTimeout,
            CURLOPT_NOSIGNAL => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2
        ));
        $resp = curl_exec($ch);
        $httpStatus = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $errno = curl_errno($ch);
        if ($resp === false) {
            $error = curl_error($ch);
            if ($error === '') $error = '连接失败（cURL 错误 ' . $errno . '）';
            $errorType = feishu_http_error_type($errno, $error);
        } else {
            $response = (string)$resp;
        }
        curl_close($ch);
    } elseif (!in_array(strtolower(trim((string)ini_get('allow_url_fopen'))), array('0', 'off', 'no', 'false'), true) && function_exists('file_get_contents')) {
        $ctx = stream_context_create(array('http' => array(
            'method' => 'POST',
            'header' => implode("\r\n", $headers),
            'content' => $body,
            'timeout' => $totalTimeout,
            'ignore_errors' => true
        )));
        $resp = @file_get_contents($url, false, $ctx);
        if ($resp === false) {
            $error = '连接失败（stream 方式：无法连接目标地址或连接超时）';
            $errorType = 'connect';
        } else {
            $response = (string)$resp;
            if (isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m)) {
                $httpStatus = (int)$m[1];
            }
        }
    } else {
        return array(
            'ok' => false, 'httpStatus' => 0, 'response' => '',
            'error' => '环境不支持：未安装 cURL，且 allow_url_fopen 已关闭，无法发起 HTTP 请求',
            'errorType' => 'unsupported',
            'elapsedMs' => (int)round((microtime(true) - $start) * 1000)
        );
    }

    if ($error === '' && ($httpStatus < 200 || $httpStatus >= 300)) {
        if ($httpStatus === 0) {
            $error = '未收到有效 HTTP 响应';
            $errorType = 'response';
        } else {
            $error = 'HTTP ' . $httpStatus . '（目标返回非 2xx）';
            $errorType = 'http';
        }
    }
    return array(
        'ok' => $error === '',
        'httpStatus' => $httpStatus,
        'response' => str_limit(preg_replace('/\s+/', ' ', strip_tags($response)), 300),
        'error' => str_limit($error, 200),
        'errorType' => $error === '' ? '' : ($errorType === '' ? 'connect' : $errorType),
        'elapsedMs' => (int)round((microtime(true) - $start) * 1000)
    );
}

function feishu_webhook_encode_payload($payload)
{
    /* 标准 application/json：无 BOM、无外层包裹；非法 UTF-8 用替代字符，避免整包编码失败 */
    $flags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PARTIAL_OUTPUT_ON_ERROR;
    if (defined('JSON_INVALID_UTF8_SUBSTITUTE')) $flags |= JSON_INVALID_UTF8_SUBSTITUTE;
    $body = json_encode($payload, $flags);
    if ($body === false || $body === '') {
        $body = '{"event":"' . (isset($payload['event']) ? preg_replace('/[^A-Za-z0-9_.\-]/', '', (string)$payload['event']) : 'unknown')
            . '","title":"推送内容编码失败","text":"推送内容编码失败：请检查消息是否包含非法 UTF-8 字符"}';
    }
    return $body;
}

function feishu_webhook_post_payload($payload, $url, $connectTimeout = 2, $totalTimeout = 4)
{
    $res = feishu_webhook_http_post($url, feishu_webhook_encode_payload($payload), $connectTimeout, $totalTimeout);
    /* 飞书群机器人有时 HTTP 200 但 body 返回业务错误码，需要按失败处理并触发重试 */
    if (!empty($res['ok']) && !empty($res['response'])) {
        $json = json_decode($res['response'], true);
        if (is_array($json)) {
            $code = null;
            if (array_key_exists('code', $json)) $code = (int)$json['code'];
            elseif (array_key_exists('StatusCode', $json)) $code = (int)$json['StatusCode'];
            if ($code !== null && $code !== 0) {
                $msg = isset($json['msg']) ? $json['msg'] : (isset($json['StatusMessage']) ? $json['StatusMessage'] : '未知错误');
                $res['ok'] = false;
                $res['error'] = str_limit('飞书返回错误码 ' . $code . '：' . $msg, 200);
                $res['errorType'] = 'feishu';
            }
        }
    }
    return $res;
}

/* 把一次发送结果写回单条推送记录（含失败重试退避） */
function feishu_webhook_apply_result($row, $res)
{
    $attempts = (int)$row['attempts'] + 1;
    $maxAttempts = max(1, (int)$row['max_attempts']);
    $now = now_dt();
    try {
        if ($res['ok']) {
            $st = db()->prepare("UPDATE webhook_push_logs SET status = 'success', attempts = ?, http_status = ?, response_text = ?, error = '', next_retry_at = NULL, sent_at = ?, updated_at = ? WHERE id = ?");
            $st->execute(array($attempts, $res['httpStatus'], $res['response'], $now, $now, $row['id']));
        } else {
            $exhausted = $attempts >= $maxAttempts;
            $next = null;
            if (!$exhausted) {
                $delay = min(900, 60 * (int)pow(2, max(0, $attempts - 1)));
                $next = date('Y-m-d H:i:s', time() + $delay);
            }
            $st = db()->prepare('UPDATE webhook_push_logs SET status = ?, attempts = ?, http_status = ?, response_text = ?, error = ?, next_retry_at = ?, updated_at = ? WHERE id = ?');
            $st->execute(array(
                $exhausted ? 'failed' : 'pending',
                $attempts, $res['httpStatus'], $res['response'],
                str_limit($res['error'], 255), $next, $now, $row['id']
            ));
        }
    } catch (Exception $e) {
        error_log('feishu_webhook_deliver update failed: ' . $e->getMessage());
    }
    return $res;
}

function feishu_webhook_deliver($row, $url, $connectTimeout = 2, $totalTimeout = 4)
{
    $payload = json_field($row['payload_json'], array());
    $res = feishu_webhook_post_payload($payload, $url, $connectTimeout, $totalTimeout);
    return feishu_webhook_apply_result($row, $res);
}

/* 任务完成 / 审核通过后，撤销尚未发送的逾期或到期提醒，避免“已完成仍推送” */
function feishu_cancel_task_pending($instanceId)
{
    $instanceId = (string)$instanceId;
    if ($instanceId === '') return;
    try {
        $st = db()->prepare("DELETE FROM webhook_push_logs WHERE status = 'pending' AND ref_type = 'task_instance' AND ref_id = ? AND event IN ('task.due_soon','reminder.overdue','personal.task')");
        $st->execute(array($instanceId));
    } catch (Exception $e) { /* 忽略 */ }
}

/* 发送前复核目标状态：已完成 / 已提交的实例不再推送 */
function feishu_webhook_target_valid($row)
{
    $event = (string)$row['event'];
    if (!in_array($event, array('task.due_soon', 'reminder.overdue', 'personal.task', 'ops.task.due', 'ops.task.overdue'), true)) return true;
    $refType = isset($row['ref_type']) ? (string)$row['ref_type'] : '';
    $ref = isset($row['ref_id']) ? (string)$row['ref_id'] : '';
    if ($ref === '') return true;
    if (strpos($event, 'ops.task.') === 0) {
        try {
            $st = db()->prepare('SELECT is_active, status, deadline_at FROM ops_reminders WHERE id = ?');
            $st->execute(array($ref));
            $task = $st->fetch();
            if (!$task || (int)$task['is_active'] !== 1) return false;
            if (in_array(strtoupper((string)$task['status']), array('COMPLETED', 'SUBMITTED', 'CANCELED', 'FINISHED', 'RESOLVED'), true)) return false;
            $deadlineTs = strtotime((string)$task['deadline_at']);
            if (!$deadlineTs) return false;
            $now = time();
            $recipient = isset($row['recipient_id']) ? (string)$row['recipient_id'] : '';
            if ($event === 'ops.task.overdue') {
                return $deadlineTs <= $now && $recipient === 'overdue:' . date('Ymd', $now);
            }
            if ($deadlineTs <= $now || !function_exists('ops_feishu_due_node')) return false;
            $node = ops_feishu_due_node($deadlineTs - $now);
            return $node !== '' && $recipient === $node;
        } catch (Throwable $e) {
            return true;
        }
    }
    try {
        if ($refType === 'task_instance') {
            $st = db()->prepare('SELECT status FROM task_instances WHERE id = ?');
            $st->execute(array($ref));
            $status = $st->fetchColumn();
            if ($status === false || $status === null) return false;
            if ($event === 'reminder.overdue' || $event === 'personal.task') return $status === 'overdue';
            return in_array($status, array('pending', 'rejected'), true);
        }
        if ($event === 'task.due_soon' && $refType === 'task_group') {
            $p = json_decode(isset($row['payload_json']) ? (string)$row['payload_json'] : '', true);
            $period = is_array($p) && isset($p['periodDate']) ? (string)$p['periodDate'] : '';
            if ($period === '') return true;
            $st = db()->prepare("SELECT COUNT(*) FROM task_instances i INNER JOIN task_templates t ON t.id = i.template_id WHERE t.parent_id = ? AND i.period_date = ? AND i.status IN ('pending','rejected')");
            $st->execute(array($ref, $period));
            return (int)$st->fetchColumn() > 0;
        }
        if ($event === 'personal.task' && $refType === 'task_group') {
            $p = json_decode(isset($row['payload_json']) ? (string)$row['payload_json'] : '', true);
            $period = is_array($p) && isset($p['periodDate']) ? (string)$p['periodDate'] : '';
            $recipient = isset($row['recipient_id']) ? (string)$row['recipient_id'] : '';
            if ($period === '' || $recipient === '') return true;
            $st = db()->prepare("SELECT COUNT(*) FROM task_instances i INNER JOIN task_templates t ON t.id = i.template_id WHERE t.parent_id = ? AND i.period_date = ? AND i.assignee_id = ? AND i.completion_scope <> 'all' AND i.status = 'overdue'");
            $st->execute(array($ref, $period, $recipient));
            return (int)$st->fetchColumn() > 0;
        }
    } catch (Exception $e) {
        return true;
    }
    return true;
}

/**
 * 把同一批「任务即将到期」记录合并成一张卡片载荷。
 * 仅在一个批次超过 1 条任务时调用；单条任务仍使用原有单卡载荷。
 */
function feishu_webhook_due_batch_payload($rows)
{
    $tasks = array();
    $base = array();
    foreach ($rows as $row) {
        $p = json_field($row['payload_json'], array());
        if (!$base) $base = $p;
        $tasks[] = array(
            'taskId' => isset($p['taskId']) ? (int)$p['taskId'] : 0,
            'taskTitle' => isset($p['taskTitle']) ? (string)$p['taskTitle'] : '',
            'groupTitle' => isset($p['groupTitle']) ? (string)$p['groupTitle'] : '',
            'periodDate' => isset($p['periodDate']) ? (string)$p['periodDate'] : '',
            'deadlineAt' => isset($p['deadlineAt']) ? (string)$p['deadlineAt'] : '',
            'deadlineText' => isset($p['deadlineText']) ? (string)$p['deadlineText'] : '',
            'remainMinutes' => isset($p['remainMinutes']) ? (int)$p['remainMinutes'] : 0,
            'assignee' => isset($p['assignee']) ? (string)$p['assignee'] : '',
            'pendingCount' => isset($p['pendingCount']) ? (int)$p['pendingCount'] : 1,
            'approvedCount' => isset($p['approvedCount']) ? (int)$p['approvedCount'] : 0,
            'totalCount' => isset($p['totalCount']) ? (int)$p['totalCount'] : 1,
            'progressText' => isset($p['progressText']) ? (string)$p['progressText'] : ''
        );
    }
    usort($tasks, function ($a, $b) {
        $da = isset($a['deadlineAt']) ? (string)$a['deadlineAt'] : '';
        $db = isset($b['deadlineAt']) ? (string)$b['deadlineAt'] : '';
        if ($da === $db) return 0;
        return $da < $db ? -1 : 1;
    });

    $info = store_info();
    $storeName = !empty($base['storeName']) ? (string)$base['storeName'] : $info['shortName'];
    $storeCode = !empty($base['storeCode']) ? (string)$base['storeCode'] : $info['code'];
    $count = count($tasks);
    $url = app_public_url('tasks.html');
    $buttonText = ($storeCode !== '' ? $storeCode . ' ' : '') . '门店综合管理系统';

    $lines = array();
    $lines[] = '【任务即将到期】' . $storeName;
    $lines[] = '共 ' . $count . ' 项任务即将到期：';
    $listLines = array();
    $i = 0;
    foreach ($tasks as $t) {
        $i++;
        $rowLine = $i . '. ' . $t['taskTitle'] . ' · 剩余 ' . $t['remainMinutes'] . ' 分钟';
        $listLines[] = $rowLine;
        $lines[] = $rowLine;
    }
    $lines[] = '[' . $buttonText . '](' . $url . ')';
    $lines[] = '（由门店人员管理系统推送）';

    return array(
        'event' => 'task.due_soon',
        'eventLabel' => '任务即将到期',
        'title' => '门店任务即将到期（共 ' . $count . ' 项）',
        'taskTitle' => '共 ' . $count . ' 项任务即将到期',
        'taskCount' => $count,
        'tasks' => $tasks,
        'taskListText' => implode("\n", $listLines),
        'groupTitle' => '',
        'assignee' => '',
        'deadlineAt' => isset($tasks[0]['deadlineAt']) ? $tasks[0]['deadlineAt'] : '',
        'deadlineText' => isset($tasks[0]['deadlineText']) ? $tasks[0]['deadlineText'] : '',
        'remainMinutes' => isset($tasks[0]['remainMinutes']) ? $tasks[0]['remainMinutes'] : 0,
        'advanceMinutes' => isset($base['advanceMinutes']) ? (int)$base['advanceMinutes'] : 0,
        'storeName' => $storeName,
        'storeCode' => $storeCode,
        'page' => 'tasks',
        'link' => 'tasks.html',
        'buttonText' => $buttonText,
        'buttonUrl' => $url,
        'button' => array('text' => $buttonText, 'url' => $url),
        'text' => implode("\n", $lines),
        'sentAt' => now_dt()
    );
}

/* 推送类型被停用后，未发送记录标记失败，避免继续占用重试队列 */
function feishu_webhook_mark_disabled($row)
{
    try {
        $st = db()->prepare("UPDATE webhook_push_logs SET status = 'failed', error = '该推送类型已停用', updated_at = ? WHERE id = ?");
        $st->execute(array(now_dt(), $row['id']));
    } catch (Exception $e) {
        /* 忽略 */
    }
}

function feishu_webhook_flush($cfg, $limit = 20, $channel = 'public')
{
    $hasUrl = ($cfg['url'] !== '' && feishu_url_allowed($cfg['url']));
    if (!$hasUrl) {
        $push = feishu_push_effective();
        foreach ($push['types'] as $c) {
            if (!empty($c['enabled']) && $c['webhookUrl'] !== '' && feishu_url_allowed($c['webhookUrl'])) {
                $hasUrl = true;
                break;
            }
        }
    }
    if (!$hasUrl) return 0;
    $limit = max(1, min(50, (int)$limit));
    $channel = in_array($channel, array('personal', 'ops'), true) ? $channel : 'public';
    $now = now_dt();
    try {
        $st = db()->prepare("SELECT * FROM webhook_push_logs WHERE status = 'pending' AND channel = ? AND attempts < max_attempts AND (next_retry_at IS NULL OR next_retry_at <= ?) ORDER BY id ASC LIMIT " . $limit);
        $st->execute(array($channel, $now));
        $rows = $st->fetchAll();
    } catch (Exception $e) {
        return 0;
    }
    if (!$rows) return 0;

    $sent = 0;
    $budget = isset($GLOBALS['feishu_webhook_budget_until']) ? (float)$GLOBALS['feishu_webhook_budget_until'] : 0;
    if ($budget <= 0) {
        /* 单次请求内所有通道合计最多占用约 8 秒，避免目标不响应拖慢页面 */
        $budget = microtime(true) + 8;
        $GLOBALS['feishu_webhook_budget_until'] = $budget;
    }
    try {
        $claim = db()->prepare("UPDATE webhook_push_logs SET next_retry_at = ?, updated_at = ? WHERE id = ? AND status = 'pending' AND channel = ? AND (next_retry_at IS NULL OR next_retry_at <= ?)");
    } catch (Exception $e) {
        return 0;
    }
    /* 先占位再发送：并发访问时只有一个请求能拿到这条记录，避免重复推送 */
    $claimRow = function ($row) use ($claim, $now, $channel) {
        try {
            $claim->execute(array(date('Y-m-d H:i:s', time() + 120), $now, $row['id'], $channel, $now));
            return $claim->rowCount() > 0;
        } catch (Exception $e) {
            return false;
        }
    };
    $cancelRow = function ($row) {
        try {
            $cancel = db()->prepare("UPDATE webhook_push_logs SET status = 'failed', error = ?, updated_at = ? WHERE id = ?");
            $cancel->execute(array('目标已完成，取消推送', now_dt(), $row['id']));
        } catch (Exception $e) { /* 忽略 */ }
    };

    $dueRows = array();
    $otherRows = array();
    foreach ($rows as $row) {
        if ($channel === 'public' && (string)$row['event'] === 'task.due_soon') $dueRows[] = $row;
        else $otherRows[] = $row;
    }

    /* 任务即将到期：同一批合并为一张卡片；只有单条任务时保持原单卡样式 */
    if ($dueRows) {
        $claimedDue = array();
        foreach ($dueRows as $row) {
            if (microtime(true) >= $budget) break;
            if (!$claimRow($row)) continue;
            /* 发送前复核：任务已完成 / 已提交时撤销该条推送 */
            if (!feishu_webhook_target_valid($row)) {
                $cancelRow($row);
                continue;
            }
            $claimedDue[] = $row;
            if (count($claimedDue) >= 20) break;   /* 单卡最多 20 条，其余下一轮再发 */
        }
        if (count($claimedDue) === 1) {
            $url = feishu_push_url_for_row($claimedDue[0], $cfg['url']);
            if ($url === '') {
                feishu_webhook_mark_disabled($claimedDue[0]);
            } else {
                feishu_webhook_deliver($claimedDue[0], $url);
                $sent++;
            }
        } elseif (count($claimedDue) > 1) {
            $url = feishu_push_url_for_row($claimedDue[0], $cfg['url']);
            if ($url === '') {
                foreach ($claimedDue as $row) feishu_webhook_mark_disabled($row);
            } else {
                $res = feishu_webhook_post_payload(feishu_webhook_due_batch_payload($claimedDue), $url);
                foreach ($claimedDue as $row) feishu_webhook_apply_result($row, $res);
                if (!empty($res['ok'])) $sent += count($claimedDue);
            }
        }
    }

    foreach ($otherRows as $row) {
        if (microtime(true) >= $budget) break;
        if (!$claimRow($row)) continue;
        if (!feishu_webhook_target_valid($row)) {
            $cancelRow($row);
            continue;
        }
        $url = feishu_push_url_for_row($row, $cfg['url']);
        if ($url === '') {
            feishu_webhook_mark_disabled($row);
            continue;
        }
        feishu_webhook_deliver($row, $url);
        $sent++;
    }
    return $sent;
}

/* 扫描进入「截止前 N 分钟」窗口且仍未提交的实例，生成去重后的待发送记录 */
function feishu_webhook_scan_due($cfg, $from = null, $to = null)
{
    if (!feishu_push_hour_allows('taskDueSoon')) return 0;
    $minutes = feishu_webhook_advance_minutes($cfg);
    $now = now_dt();
    $until = date('Y-m-d H:i:s', strtotime($now) + $minutes * 60);

    $sql = "SELECT i.id, i.template_id, i.period_date, i.deadline_at, i.assignee_id,
                   t.title, t.parent_id, pt.title AS group_title,
                   sa.name AS assignee_name, sa.nickname AS assignee_nickname
            FROM task_instances i
            INNER JOIN task_templates t ON t.id = i.template_id
            LEFT JOIN task_templates pt ON pt.id = t.parent_id
            LEFT JOIN staff sa ON sa.id = i.assignee_id
            WHERE i.status IN ('pending','rejected')
              AND i.published_at IS NOT NULL
              AND i.deadline_at IS NOT NULL
              AND i.deadline_at > ?
              AND i.deadline_at <= ?
              AND t.status = 'enabled'
              AND (t.parent_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM task_templates c WHERE c.parent_id = t.id))";
    $args = array($now, $until);
    if ($from !== null && $to !== null) {
        $sql .= ' AND i.period_date >= ? AND i.period_date <= ?';
        $args[] = $from;
        $args[] = $to;
    }
    $sql .= ' ORDER BY i.deadline_at ASC LIMIT 80';

    try {
        $st = db()->prepare($sql);
        $st->execute($args);
        $rows = $st->fetchAll();
    } catch (Exception $e) {
        return 0;
    }

    $info = store_info();
    $inserted = 0;
    $groups = array();
    foreach ($rows as $r) {
        $isChild = isset($r['parent_id']) && $r['parent_id'] !== null && (string)$r['parent_id'] !== '';
        if ($isChild) {
            $gkey = (string)$r['parent_id'] . '|' . (string)$r['period_date'];
            if (!isset($groups[$gkey])) {
                $groups[$gkey] = array(
                    'parentId' => (string)$r['parent_id'],
                    'periodDate' => (string)$r['period_date'],
                    'groupTitle' => isset($r['group_title']) && $r['group_title'] !== '' ? (string)$r['group_title'] : (string)$r['title'],
                    'deadlineAt' => (string)$r['deadline_at']
                );
            }
            continue;
        }
        /* 独立任务（无子任务）：保持原有逐条推送 */
        $deadlineTs = strtotime($r['deadline_at']);
        $remain = $deadlineTs === false ? 0 : max(0, (int)floor(($deadlineTs - strtotime($now)) / 60));
        $payload = array(
            'event' => 'task.due_soon',
            'eventLabel' => '任务即将到期',
            'title' => '任务即将到期提醒',
            'taskTitle' => (string)$r['title'],
            'taskId' => (int)$r['id'],
            'groupId' => '',
            'groupTitle' => '',
            'periodDate' => (string)$r['period_date'],
            'deadlineAt' => (string)$r['deadline_at'],
            'deadlineText' => substr((string)$r['deadline_at'], 5, 11),
            'assignee' => isset($r['assignee_name']) ? display_name($r['assignee_name'], isset($r['assignee_nickname']) ? $r['assignee_nickname'] : '') : '',
            'storeName' => $info['shortName'],
            'storeCode' => $info['code'],
            'pendingCount' => 1,
            'approvedCount' => 0,
            'totalCount' => 1,
            'progressText' => '',
            'advanceMinutes' => $minutes,
            'remainMinutes' => $remain,
            'page' => 'tasks',
            'link' => 'tasks.html',
            'sentAt' => $now
        );
        $payload['text'] = feishu_apply_template($cfg['templates']['taskDueSoon'], $payload, feishu_webhook_text($payload));
        $key = 'task.due_soon|' . $r['id'] . '|' . $minutes;
        if (feishu_webhook_insert('task.due_soon', $key, $payload, 'task_instance', (string)$r['id'], $cfg['maxRetries'], $now)) {
            $inserted++;
        }
    }

    /* 分组任务：按「母任务 + 执行日期」聚合，只为整组推一条 */
    foreach ($groups as $g) {
        try {
            $gs = db()->prepare("SELECT COUNT(*) AS total, SUM(i2.status = 'approved') AS approved
                                 FROM task_instances i2 INNER JOIN task_templates t2 ON t2.id = i2.template_id
                                 WHERE t2.parent_id = ? AND i2.period_date = ?");
            $gs->execute(array($g['parentId'], $g['periodDate']));
            $sum = $gs->fetch();
        } catch (Exception $e) {
            continue;
        }
        $total = $sum ? (int)$sum['total'] : 0;
        $approved = $sum && $sum['approved'] !== null ? (int)$sum['approved'] : 0;
        if ($total <= 0 || $approved >= $total) continue;   /* 整组已完成：不再推送 */
        $deadlineAt = (string)$g['deadlineAt'];
        if ($deadlineAt === '') continue;
        $deadlineTs = strtotime($deadlineAt);
        if ($deadlineTs === false || $deadlineTs <= strtotime($now) || $deadlineTs > strtotime($until)) continue;

        /* 指派人：去重后列出整组所有执行人，空表示全店公共任务 */
        $assignee = '';
        try {
            $as = db()->prepare("SELECT DISTINCT i2.assignee_id, s.name, s.nickname
                                 FROM task_instances i2 INNER JOIN task_templates t2 ON t2.id = i2.template_id
                                 LEFT JOIN staff s ON s.id = i2.assignee_id
                                 WHERE t2.parent_id = ? AND i2.period_date = ? AND i2.assignee_id <> ''");
            $as->execute(array($g['parentId'], $g['periodDate']));
            $names = array();
            foreach ($as->fetchAll() as $a) {
                $n = display_name(isset($a['name']) ? $a['name'] : '', isset($a['nickname']) ? $a['nickname'] : '');
                if ($n !== '') $names[$n] = true;
            }
            $assignee = implode('、', array_keys($names));
        } catch (Exception $e) {
            $assignee = '';
        }

        $remain = max(0, (int)floor(($deadlineTs - strtotime($now)) / 60));
        $pending = $total - $approved;
        $payload = array(
            'event' => 'task.due_soon',
            'eventLabel' => '任务即将到期',
            'title' => '门店任务即将到期',
            'taskTitle' => $g['groupTitle'],
            'taskId' => 0,
            'groupId' => $g['parentId'],
            'groupTitle' => $g['groupTitle'],
            'periodDate' => $g['periodDate'],
            'deadlineAt' => $deadlineAt,
            'deadlineText' => substr($deadlineAt, 5, 11),
            'assignee' => $assignee,
            'storeName' => $info['shortName'],
            'storeCode' => $info['code'],
            'pendingCount' => $pending,
            'approvedCount' => $approved,
            'totalCount' => $total,
            'progressText' => $approved . '/' . $total,
            'advanceMinutes' => $minutes,
            'remainMinutes' => $remain,
            'page' => 'tasks',
            'link' => 'tasks.html',
            'sentAt' => $now
        );
        $payload['text'] = feishu_apply_template($cfg['templates']['taskDueSoon'], $payload, feishu_webhook_text($payload));
        $key = 'task.due_soon.group|' . $g['parentId'] . '|' . $g['periodDate'] . '|' . $minutes;
        if (feishu_webhook_insert('task.due_soon', $key, $payload, 'task_group', $g['parentId'], $cfg['maxRetries'], $now)) {
            $inserted++;
        }
    }
    return $inserted;
}

/* 扫描已逾期的「任务提醒」实例：仅处理全员/公共任务，走群通道；个人任务交给个人通道 */
function feishu_webhook_scan_reminder_overdue($cfg, $from = null, $to = null)
{
    if (!feishu_push_hour_allows('reminderOverdue')) return 0;
    $now = now_dt();
    $since = date('Y-m-d H:i:s', strtotime($now) - 30 * 86400);
    $sql = "SELECT i.id, i.template_id, i.period_date, i.deadline_at, i.assignee_id, i.completion_scope,
                   t.title, t.content, t.parent_id, pt.title AS group_title,
                   sa.name AS assignee_name, sa.nickname AS assignee_nickname
            FROM task_instances i
            INNER JOIN task_templates t ON t.id = i.template_id
            LEFT JOIN task_templates pt ON pt.id = t.parent_id
            LEFT JOIN staff sa ON sa.id = i.assignee_id
            WHERE i.status = 'overdue'
              AND i.published_at IS NOT NULL
              AND i.deadline_at IS NOT NULL
              AND i.deadline_at <= ?
              AND i.deadline_at >= ?
              AND t.kind = 'reminder'
              AND t.status = 'enabled'
              AND (i.assignee_id = '' OR i.completion_scope = 'all')
              AND (t.parent_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM task_templates c WHERE c.parent_id = t.id))";
    $args = array($now, $since);
    if ($from !== null && $to !== null) {
        $sql .= ' AND i.period_date >= ? AND i.period_date <= ?';
        $args[] = $from;
        $args[] = $to;
    }
    $sql .= ' ORDER BY i.deadline_at ASC LIMIT 80';

    try {
        $st = db()->prepare($sql);
        $st->execute($args);
        $rows = $st->fetchAll();
    } catch (Exception $e) {
        return 0;
    }

    $info = store_info();
    $inserted = 0;
    $groups = array();
    foreach ($rows as $r) {
        /* 分组提醒：按母提醒 + 执行日期聚合，交给下面的分组推送统一处理 */
        if (!empty($r['parent_id'])) {
            $gkey = (string)$r['parent_id'] . '|' . (string)$r['period_date'];
            if (!isset($groups[$gkey])) {
                $groups[$gkey] = array(
                    'parentId' => (string)$r['parent_id'],
                    'periodDate' => (string)$r['period_date'],
                    'groupTitle' => isset($r['group_title']) && $r['group_title'] !== '' ? (string)$r['group_title'] : (string)$r['title'],
                    'deadlineAt' => (string)$r['deadline_at'],
                    'assignees' => array()
                );
            }
            if (strtotime((string)$r['deadline_at']) > strtotime($groups[$gkey]['deadlineAt'])) {
                $groups[$gkey]['deadlineAt'] = (string)$r['deadline_at'];
            }
            $assigneeName = isset($r['assignee_name']) ? display_name($r['assignee_name'], isset($r['assignee_nickname']) ? $r['assignee_nickname'] : '') : '';
            if ($assigneeName !== '') $groups[$gkey]['assignees'][$assigneeName] = true;
            continue;
        }
        $payload = array(
            'event' => 'reminder.overdue',
            'eventLabel' => '提醒已逾期',
            'title' => '门店提醒已逾期',
            'taskTitle' => (string)$r['title'],
            'groupTitle' => isset($r['group_title']) ? (string)$r['group_title'] : '',
            'reminderId' => (string)$r['template_id'],
            'taskId' => (int)$r['id'],
            'periodDate' => (string)$r['period_date'],
            'deadlineAt' => (string)$r['deadline_at'],
            'deadlineText' => substr((string)$r['deadline_at'], 5, 11),
            'assignee' => isset($r['assignee_name']) ? display_name($r['assignee_name'], isset($r['assignee_nickname']) ? $r['assignee_nickname'] : '') : '',
            'storeName' => $info['shortName'],
            'storeCode' => $info['code'],
            'page' => 'tasks',
            'link' => 'tasks.html?tab=reminder',
            'sentAt' => $now
        );
        $payload['text'] = feishu_apply_template($cfg['templates']['reminderOverdue'], $payload, feishu_reminder_text($payload));
        $key = 'reminder.overdue|' . $r['template_id'] . '|' . $r['period_date'] . '|public';
        if (feishu_webhook_insert('reminder.overdue', $key, $payload, 'task_instance', (string)$r['id'], $cfg['maxRetries'], $now)) {
            $inserted++;
        }
    }

    /* 分组提醒逾期：整组只推一条，任务名称取母提醒标题，避免逐个子提醒推送时看不到母任务名称 */
    foreach ($groups as $g) {
        try {
            $gs = db()->prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN i2.status = 'approved' THEN 1 ELSE 0 END) AS approved FROM task_instances i2 INNER JOIN task_templates t2 ON t2.id = i2.template_id WHERE t2.parent_id = ? AND i2.period_date = ? AND (i2.assignee_id = '' OR i2.completion_scope = 'all')");
            $gs->execute(array($g['parentId'], $g['periodDate']));
            $sum = $gs->fetch();
        } catch (Exception $e) {
            continue;
        }
        $total = $sum ? (int)$sum['total'] : 0;
        $approved = ($sum && $sum['approved'] !== null) ? (int)$sum['approved'] : 0;
        if ($total <= 0 || $approved >= $total) continue;   /* 整组已完成：不再推送 */

        $payload = array(
            'event' => 'reminder.overdue',
            'eventLabel' => '提醒已逾期',
            'title' => '门店提醒已逾期',
            'taskTitle' => $g['groupTitle'],
            'groupTitle' => $g['groupTitle'],
            'reminderId' => $g['parentId'],
            'taskId' => 0,
            'groupId' => $g['parentId'],
            'periodDate' => $g['periodDate'],
            'deadlineAt' => $g['deadlineAt'],
            'deadlineText' => substr($g['deadlineAt'], 5, 11),
            'assignee' => implode('、', array_keys($g['assignees'])),
            'storeName' => $info['shortName'],
            'storeCode' => $info['code'],
            'pendingCount' => $total - $approved,
            'approvedCount' => $approved,
            'totalCount' => $total,
            'progressText' => $approved . '/' . $total,
            'page' => 'tasks',
            'link' => 'tasks.html?tab=reminder',
            'sentAt' => $now
        );
        $payload['text'] = feishu_apply_template($cfg['templates']['reminderOverdue'], $payload, feishu_reminder_text($payload));
        $key = 'reminder.overdue.group|' . $g['parentId'] . '|' . $g['periodDate'] . '|public';
        if (feishu_webhook_insert('reminder.overdue', $key, $payload, 'task_group', $g['parentId'], $cfg['maxRetries'], $now)) {
            $inserted++;
        }
    }
    return $inserted;
}

/* 个人逾期提醒载荷：只包含被分派员工本人，走 personal 通道 */
function feishu_personal_overdue_payload($pcfg, $r, $tasks, $now, $groupTitle = '', $deadlineAt = '')
{
    $info = store_info();
    $assigneeId = (string)$r['assignee_id'];
    $name = isset($r['assignee_name']) ? (string)$r['assignee_name'] : '';
    $nickname = isset($r['assignee_nickname']) ? (string)$r['assignee_nickname'] : '';
    $display = display_name($name, $nickname);

    $title = !empty($tasks) && $groupTitle !== '' ? $groupTitle : (string)$r['title'];
    $deadline = $deadlineAt !== '' ? $deadlineAt : (string)$r['deadline_at'];
    $deadlineText = substr($deadline, 5, 11);

    if (!empty($tasks)) {
        $lines = array();
        $i = 0;
        foreach ($tasks as $t) {
            $i++;
            $lines[] = $i . '. ' . $t['taskTitle'] . '（截止 ' . $t['deadlineText'] . '）';
        }
        $head = $groupTitle !== '' ? '「' . $groupTitle . '」' : '';
        $summary = $head . '以下 ' . count($tasks) . " 项任务已逾期，请尽快处理：\n" . implode("\n", $lines);
    } else {
        $summary = '任务「' . (string)$r['title'] . '」已于 ' . $deadlineText . ' 逾期，请尽快处理。';
    }

    $payload = array(
        'event' => 'personal.task',
        'eventLabel' => '个人提醒 · 任务',
        'channel' => 'personal',
        'title' => '任务已逾期',
        'messageType' => 'task',
        'messageTypeLabel' => '任务提醒',
        'summary' => $summary,
        'sender' => '门店管理组',
        'sentAt' => $now,
        'storeName' => $info['shortName'],
        'storeCode' => $info['code'],
        'link' => 'tasks.html?tab=reminder',
        'page' => 'tasks',
        'taskTitle' => $title,
        'groupTitle' => $groupTitle,
        'reminderId' => (string)$r['template_id'],
        'taskId' => (int)$r['id'],
        'periodDate' => (string)$r['period_date'],
        'refId' => (string)$r['id'],
        'messageId' => '',
        'deadlineAt' => $deadline,
        'deadlineText' => $deadlineText,
        'assignee' => $display,
        'taskCount' => !empty($tasks) ? count($tasks) : 1,
        'tasks' => $tasks,
        'recipientId' => $assigneeId,
        'recipientName' => $display,
        'recipientRealName' => $name,
        'recipientNickname' => $nickname,
        'recipientPhone' => isset($r['assignee_phone']) ? (string)$r['assignee_phone'] : '',
        'recipientFeishuId' => isset($r['assignee_feishu_id']) ? (string)$r['assignee_feishu_id'] : '',
        'recipientFeishuStaffNo' => isset($r['assignee_feishu_no']) ? (string)$r['assignee_feishu_no'] : ''
    );
    $payload['text'] = feishu_apply_template(
        isset($pcfg['templates']['task']) ? $pcfg['templates']['task'] : '',
        $payload,
        feishu_personal_text($payload)
    );
    return $payload;
}

/**
 * 扫描已逾期且已分派到个人的「任务提醒」，只推送给对应员工的个人通道。
 * 与公共通道互斥：assignee_id 非空且 completion_scope <> 'all' 才进入本函数。
 */
function feishu_webhook_scan_reminder_overdue_personal($pcfg, $from = null, $to = null)
{
    if (empty($pcfg['enabled']) || $pcfg['url'] === '' || !feishu_url_allowed($pcfg['url'])) return 0;
    if (empty($pcfg['events']['task'])) return 0;

    $now = now_dt();
    $since = date('Y-m-d H:i:s', strtotime($now) - 30 * 86400);
    $sql = "SELECT i.id, i.template_id, i.period_date, i.deadline_at, i.assignee_id, i.completion_scope,
                   t.title, t.content, t.parent_id, pt.title AS group_title,
                   sa.name AS assignee_name, sa.nickname AS assignee_nickname,
                   sa.phone AS assignee_phone, sa.feishu_id AS assignee_feishu_id,
                   sa.feishu_emp_no AS assignee_feishu_no
            FROM task_instances i
            INNER JOIN task_templates t ON t.id = i.template_id
            LEFT JOIN task_templates pt ON pt.id = t.parent_id
            INNER JOIN staff sa ON sa.id = i.assignee_id
            WHERE i.status = 'overdue'
              AND i.published_at IS NOT NULL
              AND i.deadline_at IS NOT NULL
              AND i.deadline_at <= ?
              AND i.deadline_at >= ?
              AND i.assignee_id <> ''
              AND i.completion_scope <> 'all'
              AND t.kind = 'reminder'
              AND t.status = 'enabled'
              AND (t.parent_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM task_templates c WHERE c.parent_id = t.id))
              AND sa.status = 'active'";
    $args = array($now, $since);
    if ($from !== null && $to !== null) {
        $sql .= ' AND i.period_date >= ? AND i.period_date <= ?';
        $args[] = $from;
        $args[] = $to;
    }
    $sql .= ' ORDER BY i.deadline_at ASC LIMIT 80';

    try {
        $st = db()->prepare($sql);
        $st->execute($args);
        $rows = $st->fetchAll();
    } catch (Exception $e) {
        return 0;
    }

    $inserted = 0;
    $groups = array();
    foreach ($rows as $r) {
        $assigneeId = (string)$r['assignee_id'];
        if ($assigneeId === '') continue;

        /* 分组提醒：同一员工 + 同一母提醒 + 同一执行日期合并为一条个人提醒 */
        if (!empty($r['parent_id'])) {
            $gkey = $assigneeId . '|' . (string)$r['parent_id'] . '|' . (string)$r['period_date'];
            if (!isset($groups[$gkey])) {
                $groups[$gkey] = array(
                    'assigneeId' => $assigneeId,
                    'parentId' => (string)$r['parent_id'],
                    'periodDate' => (string)$r['period_date'],
                    'groupTitle' => isset($r['group_title']) && $r['group_title'] !== '' ? (string)$r['group_title'] : (string)$r['title'],
                    'deadlineAt' => (string)$r['deadline_at'],
                    'row' => $r,
                    'tasks' => array()
                );
            }
            if (strtotime((string)$r['deadline_at']) > strtotime((string)$groups[$gkey]['deadlineAt'])) {
                $groups[$gkey]['deadlineAt'] = (string)$r['deadline_at'];
            }
            $groups[$gkey]['tasks'][] = array(
                'taskId' => (int)$r['id'],
                'taskTitle' => (string)$r['title'],
                'deadlineAt' => (string)$r['deadline_at'],
                'deadlineText' => substr((string)$r['deadline_at'], 5, 11)
            );
            continue;
        }

        $payload = feishu_personal_overdue_payload($pcfg, $r, array(), $now);
        $key = 'reminder.overdue.personal.instance|' . $r['id'];
        if (feishu_webhook_insert('personal.task', $key, $payload, 'task_instance', (string)$r['id'], $pcfg['maxRetries'], $now, 'personal', $assigneeId)) {
            $inserted++;
        }
    }

    foreach ($groups as $g) {
        $payload = feishu_personal_overdue_payload($pcfg, $g['row'], $g['tasks'], $now, $g['groupTitle'], $g['deadlineAt']);
        $key = 'reminder.overdue.personal.group|' . $g['parentId'] . '|' . $g['periodDate'] . '|' . $g['assigneeId'];
        if (feishu_webhook_insert('personal.task', $key, $payload, 'task_group', $g['parentId'], $pcfg['maxRetries'], $now, 'personal', $g['assigneeId'])) {
            $inserted++;
        }
    }
    return $inserted;
}

/**
 * 效期临期：登记的原物料到期前 30 分钟推送一次。
 * 去重键 = 记录ID + 到期时间（同日重填改了到期时间可再推一次）；已处理/已报废的不推。
 * 只取「到期前一天登记、次日到期」的记录，与当天到期页、日报同一口径。
 */
function feishu_webhook_scan_expiry($cfg)
{
    if (!feishu_push_hour_allows('expiryDue')) return 0;
    $now = now_dt();
    $nowTs = strtotime($now);
    if (!$nowTs) return 0;
    $until = date('Y-m-d H:i:s', $nowTs + 30 * 60);
    $st = db()->prepare("SELECT * FROM expiry_records WHERE status = 'normal' AND check_date = DATE_SUB(DATE(due_at), INTERVAL 1 DAY) AND due_at > ? AND due_at <= ? ORDER BY due_at ASC LIMIT 50");
    $st->execute(array($now, $until));
    $rows = $st->fetchAll();
    if (!$rows) return 0;
    $info = store_info();
    $created = 0;
    foreach ($rows as $r) {
        $dueAt = (string)$r['due_at'];
        $dueTs = strtotime($dueAt);
        $payload = array(
            'event' => 'expiry.due_soon', 'eventLabel' => '效期临期', 'title' => '原物料即将到期',
            'recordId' => $r['id'], 'materialId' => $r['material_id'],
            'materialName' => (string)$r['material_name'], 'categoryId' => (string)$r['category_id'],
            'categoryName' => (string)$r['category_name'], 'checkDate' => (string)$r['check_date'],
            'dueAt' => $dueAt, 'dueText' => substr($dueAt, 0, 16),
            'remainMinutes' => $dueTs ? max(0, (int)round(($dueTs - $nowTs) / 60)) : 0,
            'registeredBy' => (string)$r['created_by'], 'note' => (string)$r['note'],
            'storeName' => $info['shortName'], 'storeCode' => $info['code'],
            'page' => 'expiry', 'link' => 'expiry.html', 'sentAt' => $now
        );
        $payload['text'] = feishu_apply_template($cfg['templates']['expiryDue'], $payload, feishu_expiry_text($payload));
        feishu_webhook_insert('expiry.due_soon', 'expiry.due_soon|' . $r['id'] . '|' . $dueAt, $payload, 'expiry', $r['id'], $cfg['maxRetries'], $now);
        $created++;
    }
    return $created;
}

/**
 * 效期日报：每天 09:00、15:00 各推一次。
 * 取数口径与临期推送一致：到期前一天登记、当天到期，且排除已处理/已报废。
 * 无可用记录时该档不推；两档各自用 expiry.daily|{日期}|{0900/1500} 去重。
 */
function feishu_webhook_scan_expiry_daily($cfg)
{
    if (!feishu_push_hour_allows('expiryDaily')) return 0;
    $today = date('Y-m-d');
    $nowTs = time();
    $slots = array(
        array('key' => '0900', 'label' => '09:00'),
        array('key' => '1500', 'label' => '15:00')
    );
    $dueSlots = array();
    foreach ($slots as $s) {
        if (strtotime($today . ' ' . $s['label']) <= $nowTs) $dueSlots[] = $s;
    }
    if (!$dueSlots) return 0;

    try {
        $st = db()->prepare("SELECT * FROM expiry_records WHERE DATE(due_at) = ? AND check_date = DATE_SUB(?, INTERVAL 1 DAY) AND status NOT IN ('processed','scrapped') ORDER BY due_at ASC, id ASC");
        $st->execute(array($today, $today));
        $rows = $st->fetchAll();
    } catch (Exception $e) {
        return 0;
    }
    if (!$rows) return 0;

    $info = store_info();
    $now = now_dt();
    $listText = feishu_expiry_daily_list_text($rows);
    $count = count($rows);
    $created = 0;
    foreach ($dueSlots as $slot) {
        $key = 'expiry.daily|' . $today . '|' . $slot['key'];
        $payload = array(
            'event' => 'expiry.daily', 'eventLabel' => '效期日报', 'title' => '今日到期物料汇总',
            'date' => $today, 'slot' => $slot['label'], 'slotKey' => $slot['key'],
            'count' => $count, 'listText' => $listText,
            'storeName' => $info['shortName'], 'storeCode' => $info['code'],
            'page' => 'expiry', 'link' => 'expiry.html', 'sentAt' => $now
        );
        $payload['text'] = feishu_apply_template($cfg['templates']['expiryDaily'], $payload, feishu_expiry_daily_text($payload));
        if (feishu_webhook_insert('expiry.daily', $key, $payload, 'expiry_daily', $today, $cfg['maxRetries'], $now)) {
            $created++;
        }
    }
    return $created;
}

/**
 * 惰性推进入口：任务接口被访问时由 task_ensure_instances 调用。
 * 任何异常都吞掉，绝不影响任务主流程。
 */
function feishu_webhook_tick($from = null, $to = null)
{
    /* 同一请求内只推进一次，避免 task_ensure_instances 被多次调用时重复扫描/发送 */
    static $done = false;
    if ($done) return 0;
    $done = true;
    /* 计划任务刚跑过时跳过前端惰性扫描，避免重复入队 */
    if (function_exists('cron_ran_within') && cron_ran_within(90)) return 0;
    try {
        $created = 0;
        /* 个人提醒通道：补发失败/待重试队列，并推进“已分派个人任务”的逾期提醒。
         * 个人逾期只走个人通道，不进入下面的群通道扫描。 */
        try {
            $pcfg = personal_webhook_config();
            if ($pcfg['enabled'] && $pcfg['url'] !== '' && feishu_url_allowed($pcfg['url'])) {
                feishu_webhook_flush($pcfg, 1, 'personal');
                if (!empty($pcfg['events']['task'])) {
                    $created += feishu_webhook_scan_reminder_overdue_personal($pcfg, $from, $to);
                    if ($created > 0) feishu_webhook_flush($pcfg, 20, 'personal');
                }
            }
        } catch (Exception $e) {
            error_log('personal webhook retry failed: ' . $e->getMessage());
        }
        $cfg = feishu_webhook_config();
        if (!$cfg['enabled']) return $created;
        if ($cfg['url'] !== '' && feishu_url_allowed($cfg['url'])) {
            if (!empty($cfg['events']['taskDueSoon'])) {
                $created += feishu_webhook_scan_due($cfg, $from, $to);
            }
            if (!empty($cfg['events']['reminderOverdue'])) {
                $created += feishu_webhook_scan_reminder_overdue($cfg, $from, $to);
            }
            if (!empty($cfg['events']['expiryDue'])) {
                $created += feishu_webhook_scan_expiry($cfg);
            }
            if (!empty($cfg['events']['expiryDaily'])) {
                $created += feishu_webhook_scan_expiry_daily($cfg);
            }
        }
        feishu_webhook_flush($cfg);
        return $created;
    } catch (Exception $e) {
        error_log('feishu_webhook_tick failed: ' . $e->getMessage());
        return 0;
    }
}

/* ---------------- 通知发布事件 ---------------- */

/**
 * 通知真正发布时投递。
 * 去重代次 = 该通知已有的通知发布推送记录数 + 1：
 * - 首次发布 / 撤回后重新发布 → 代次递增，可以再推一次；
 * - 编辑标题或重复保存已发布通知 → 不调用本函数，不会重复推。
 */
function feishu_webhook_notice_publish($noticeId, $scheduled = false)
{
    try {
        $cfg = feishu_webhook_config();
        if (!$cfg['enabled'] || empty($cfg['events']['noticePublished'])) return false;
        if ($cfg['url'] === '' || !feishu_url_allowed($cfg['url'])) return false;

        $st = db()->prepare('SELECT * FROM notices WHERE id = ?');
        $st->execute(array((string)$noticeId));
        $r = $st->fetch();
        if (!$r || $r['status'] !== 'published') return false;

        $info = store_info();
        $summary = notice_webhook_summary($r['body'], 100);
        $publishedAt = !empty($r['published_at']) ? (string)$r['published_at'] : now_dt();
        $flagged = array();
        if (!empty($r['important'])) $flagged[] = '重要';
        if (!empty($r['pinned'])) $flagged[] = '置顶';
        $isScheduled = $scheduled || !empty($r['publish_at']);

        $payload = array(
            'event' => 'notices.published',
            'eventLabel' => '通知发布',
            'title' => '门店通知发布',
            'noticeId' => (string)$r['id'],
            'category' => notice_category_norm($r['category']),
            'noticeTitle' => (string)$r['title'],
            'summary' => $summary,
            'publisher' => (string)$r['publisher'],
            'publishedAt' => $publishedAt,
            'important' => !empty($r['important']),
            'pinned' => !empty($r['pinned']),
            'scheduled' => $isScheduled,
            'scheduledText' => $isScheduled ? '定时发布' : '立即发布',
            'noticeLink' => app_public_url('notice.html?id=' . rawurlencode((string)$r['id'])),
            'flags' => implode('、', $flagged),
            'storeName' => $info['shortName'],
            'storeCode' => $info['code'],
            'page' => 'notices',
            'link' => 'notices.html',
            'sentAt' => now_dt()
        );
        $payload['text'] = feishu_apply_template($cfg['templates']['noticePublished'], $payload, feishu_notice_text($payload));

        $st = db()->prepare("SELECT COUNT(*) FROM webhook_push_logs WHERE event = 'notices.published' AND ref_id = ?");
        $st->execute(array((string)$r['id']));
        $gen = (int)$st->fetchColumn() + 1;
        $key = 'notices.published|' . $r['id'] . '|' . $gen;
        $ok = feishu_webhook_insert('notices.published', $key, $payload, 'notice', (string)$r['id'], $cfg['maxRetries'], now_dt());
        if ($ok) feishu_webhook_flush($cfg);
        return $ok;
    } catch (Exception $e) {
        error_log('feishu_webhook_notice_publish failed: ' . $e->getMessage());
        return false;
    }
}

/* ---------------- 个人提醒事件 ---------------- */

function personal_webhook_event_of_type($type)
{
    if ($type === 'task') return 'task';
    if ($type === 'private') return 'private';
    if ($type === 'birthday') return 'birthday';
    if ($type === 'dailyShift') return 'shift';
    return 'system';
}

function personal_webhook_type_label($type)
{
    $map = array(
        'leave' => '排休审批',
        'shift' => '排班审批',
        'reimburse' => '报销状态',
        'task' => '任务指派与审核',
        'private' => '私信',
        'feedback' => '匿名反馈',
        'birthday' => '生日关怀',
        'dailyShift' => '今日排班',
        'system' => '系统通知'
    );
    return isset($map[$type]) ? $map[$type] : '站内消息';
}

function personal_webhook_page($link)
{
    $page = (string)$link;
    $q = strpos($page, '?');
    if ($q !== false) $page = substr($page, 0, $q);
    if (substr($page, -5) === '.html') $page = substr($page, 0, -5);
    return $page;
}

/**
 * 个人提醒：给单个员工产生的站内消息。
 * 失败只写日志，绝不抛出；同一条消息（messageId）只推一次。
 */
function personal_webhook_push($staffId, $type, $title, $body, $link, $messageId, $senderName = '', $extra = array())
{
    try {
        $cfg = personal_webhook_config();
        if (!$cfg['enabled'] || $cfg['url'] === '' || !feishu_url_allowed($cfg['url'])) return false;
        $eventKey = personal_webhook_event_of_type($type);
        if (empty($cfg['events'][$eventKey])) return false;

        $staff = staff_by_id((string)$staffId);
        if (!$staff) return false;
        $info = store_info();
        $now = now_dt();
        $name = isset($staff['name']) ? (string)$staff['name'] : '';
        $nickname = isset($staff['nickname']) ? (string)$staff['nickname'] : '';
        $displayName = display_name($name, $nickname);
        $phone = isset($staff['phone']) ? (string)$staff['phone'] : '';
        $feishuId = isset($staff['feishu_id']) ? (string)$staff['feishu_id'] : '';
        $feishuStaffNo = isset($staff['feishu_emp_no']) ? (string)$staff['feishu_emp_no'] : '';
        $summary = notice_webhook_summary($body, 100);
        $sender = trim((string)$senderName) !== '' ? (string)$senderName : '门店管理组';
        $typeLabel = personal_webhook_type_label($type);
        $eventLabels = array('system' => '系统/审批', 'task' => '任务', 'private' => '私信', 'schedule' => '日程', 'birthday' => '生日关怀', 'shift' => '今日排班');

        $payload = array(
            'event' => 'personal.' . $eventKey,
            'eventLabel' => '个人提醒 · ' . (isset($eventLabels[$eventKey]) ? $eventLabels[$eventKey] : $eventKey),
            'channel' => 'personal',
            'title' => (string)$title,
            'messageType' => (string)$type,
            'messageTypeLabel' => $typeLabel,
            'summary' => $summary,
            'sender' => $sender,
            'sentAt' => $now,
            'storeName' => $info['shortName'],
            'storeCode' => $info['code'],
            'link' => (string)$link,
            'page' => personal_webhook_page($link),
            'refId' => isset($extra['refId']) ? (string)$extra['refId'] : (string)$messageId,
            'messageId' => (string)$messageId,
            'recipientId' => (string)$staffId,
            'recipientName' => $displayName,
            'recipientRealName' => $name,
            'recipientNickname' => $nickname,
            'recipientPhone' => $phone,
            'recipientFeishuId' => $feishuId,
            'recipientFeishuStaffNo' => $feishuStaffNo
        );
        if (!empty($extra['payloadFields']) && is_array($extra['payloadFields'])) {
            foreach ($extra['payloadFields'] as $k => $v) {
                $payload[$k] = $v;
            }
        }
        $tplKey = in_array($eventKey, array('system', 'task', 'private', 'birthday', 'shift'), true) ? $eventKey : 'system';
        /* 预览与实际发送共用同一套默认文案（shift / birthday 已单独定义） */
        $payload['text'] = feishu_apply_template($cfg['templates'][$tplKey], $payload, feishu_webhook_event_default_text($tplKey, $payload));

        $key = !empty($extra['dedupeKey']) ? (string)$extra['dedupeKey'] : ('personal.message|' . ($messageId !== '' ? $messageId : uniqid('pm', true)));
        $ok = feishu_webhook_insert('personal.' . $eventKey, $key, $payload, 'message', (string)$messageId, $cfg['maxRetries'], $now, 'personal', (string)$staffId);
        if ($ok) feishu_webhook_flush($cfg, 2, 'personal');
        return $ok;
    } catch (Exception $e) {
        error_log('personal_webhook_push failed: ' . $e->getMessage());
        return false;
    }
}

/* ---------------- 接口 ---------------- */

function feishu_webhook_log_out($r)
{
    $payload = json_field($r['payload_json'], array());
    $labels = array('pending' => '待发送/重试中', 'success' => '成功', 'failed' => '失败');
    return array(
        'id' => (int)$r['id'],
        'event' => $r['event'],
        'eventLabel' => feishu_webhook_event_label($r['event']),
        'channel' => isset($r['channel']) && $r['channel'] === 'personal' ? 'personal' : 'public',
        'recipientId' => isset($r['recipient_id']) ? (string)$r['recipient_id'] : '',
        'recipientName' => isset($payload['recipientName']) ? (string)$payload['recipientName'] : '',
        'recipientPhone' => isset($payload['recipientPhone']) ? (string)$payload['recipientPhone'] : '',
        'recipientFeishuId' => isset($payload['recipientFeishuId']) ? (string)$payload['recipientFeishuId'] : '',
        'messageTypeLabel' => isset($payload['messageTypeLabel']) ? (string)$payload['messageTypeLabel'] : '',
        'status' => $r['status'],
        'statusLabel' => isset($labels[$r['status']]) ? $labels[$r['status']] : $r['status'],
        'attempts' => (int)$r['attempts'],
        'maxAttempts' => (int)$r['max_attempts'],
        'httpStatus' => (int)$r['http_status'],
        'error' => (string)$r['error'],
        'response' => (string)$r['response_text'],
        'simulated' => false,
        'taskTitle' => isset($payload['taskTitle']) ? (string)$payload['taskTitle'] : (isset($payload['noticeTitle']) ? (string)$payload['noticeTitle'] : (isset($payload['title']) ? (string)$payload['title'] : '')),
        'store' => isset($payload['storeName']) ? (string)$payload['storeName'] : '',
        'deadlineAt' => isset($payload['deadlineAt']) ? (string)$payload['deadlineAt'] : '',
        'nextRetryAt' => iso($r['next_retry_at']),
        'createdAt' => iso($r['created_at']),
        'sentAt' => iso($r['sent_at'])
    );
}

/* 测试接口专用：异常也必须落一条失败记录并返回结构化结果 */
function feishu_webhook_safe_deliver($row, $url, $connectTimeout = 2, $totalTimeout = 4)
{
    try {
        return feishu_webhook_deliver($row, $url, $connectTimeout, $totalTimeout);
    } catch (Exception $e) {
        $msg = '发送异常：' . $e->getMessage();
        try {
            $st = db()->prepare("UPDATE webhook_push_logs SET status = 'failed', attempts = 1, error = ?, updated_at = ? WHERE id = ?");
            $st->execute(array(str_limit($msg, 255), now_dt(), $row['id']));
        } catch (Exception $e2) {
            /* 忽略：记录更新失败不影响返回结果 */
        }
        return array(
            'ok' => false, 'httpStatus' => 0, 'response' => '',
            'error' => str_limit($msg, 200), 'errorType' => 'exception', 'elapsedMs' => 0
        );
    }
}

function api_webhook_test($in)
{
    @set_time_limit(20);
    @ini_set('max_execution_time', '20');
    require_super();
    $cfg = feishu_webhook_config();
    $url = trim((string)in_str($in, 'url', 500));
    if ($url === '') $url = $cfg['url'];
    if ($url === '') throw new ApiException('请先填写飞书多维表格自动化 webhook 地址');
    if (!feishu_url_allowed($url)) throw new ApiException('webhook 地址不合法：仅支持公网 http/https 地址');

    $info = store_info();
    $now = now_dt();
    $testId = 'TEST' . date('YmdHis');
    $payload = array(
        'event' => 'test',
        'eventLabel' => '测试推送',
        'channel' => 'public',
        'title' => '飞书 webhook 连通性测试',
        'messageType' => 'test',
        'messageTypeLabel' => '测试推送',
        'summary' => '这是系统设置页发送的公共通道测试消息，收到即表示地址可达。',
        'sender' => '门店管理组',
        'sentAt' => $now,
        'storeName' => $info['shortName'],
        'storeCode' => $info['code'],
        'link' => 'admin-settings.html',
        'page' => 'admin-settings',
        'refId' => $testId,
        'messageId' => $testId,
        'text' => "【测试推送】" . $info['shortName'] . "\n这是系统设置页发送的测试消息，收到即表示地址可达。\n发送时间：" . $now . "\n（由门店人员管理系统推送）"
    );
    $key = 'test|' . date('YmdHis') . '|' . substr(md5(uniqid('', true)), 0, 8);
    if (!feishu_webhook_insert('test', $key, $payload, '', '', 1, $now)) {
        throw new ApiException('写入推送记录失败，请确认已执行最新数据库迁移');
    }
    $st = db()->prepare('SELECT * FROM webhook_push_logs WHERE dedupe_key = ?');
    $st->execute(array($key));
    $row = $st->fetch();
    if (!$row) throw new ApiException('推送记录写入失败');

    $res = feishu_webhook_safe_deliver($row, $url, 3, 8);
    audit_log('发送飞书推送测试', '系统设置', ($res['ok'] ? '成功' : '失败') . ' · HTTP ' . $res['httpStatus'] . ' · ' . $res['elapsedMs'] . 'ms');
    return array(
        'ok' => $res['ok'],
        'simulated' => false,
        'httpStatus' => $res['httpStatus'],
        'errorType' => isset($res['errorType']) ? $res['errorType'] : '',
        'error' => $res['error'],
        'response' => $res['response'],
        'elapsedMs' => $res['elapsedMs'],
        'logId' => (int)$row['id']
    );
}

function api_personal_webhook_test($in)
{
    @set_time_limit(20);
    @ini_set('max_execution_time', '20');
    $acc = require_super();
    $cfg = personal_webhook_config();
    $url = trim((string)in_str($in, 'url', 500));
    if ($url === '') $url = $cfg['url'];
    if ($url === '') throw new ApiException('请先填写个人提醒 webhook 地址');
    if (!feishu_url_allowed($url)) throw new ApiException('个人提醒 webhook 地址不合法：仅支持公网 http/https 地址');

    $staff = staff_by_id(isset($acc['staff_id']) ? (string)$acc['staff_id'] : '');
    if (!$staff) throw new ApiException('未找到当前账号的员工档案');
    $info = store_info();
    $now = now_dt();
    $name = isset($staff['name']) ? (string)$staff['name'] : '';
    $nickname = isset($staff['nickname']) ? (string)$staff['nickname'] : '';
    $displayName = display_name($name, $nickname);
    $phone = isset($staff['phone']) ? (string)$staff['phone'] : '';
    $feishuId = isset($staff['feishu_id']) ? (string)$staff['feishu_id'] : '';
    $feishuStaffNo = isset($staff['feishu_emp_no']) ? (string)$staff['feishu_emp_no'] : '';
    $testId = 'TEST' . date('YmdHis');
    $payload = array(
        'event' => 'personal.test',
        'eventLabel' => '个人提醒 · 测试',
        'channel' => 'personal',
        'title' => '个人提醒连通性测试',
        'messageType' => 'system',
        'messageTypeLabel' => '系统通知',
        'summary' => '这是系统设置页发送的个人提醒测试消息，收到即表示地址可达。',
        'sender' => '门店管理组',
        'sentAt' => $now,
        'storeName' => $info['shortName'],
        'storeCode' => $info['code'],
        'link' => 'messages.html',
        'page' => 'messages',
        'refId' => $testId,
        'messageId' => $testId,
        'recipientId' => (string)$staff['id'],
        'recipientName' => $displayName,
        'recipientRealName' => $name,
        'recipientNickname' => $nickname,
        'recipientPhone' => $phone,
        'recipientFeishuId' => $feishuId,
        'recipientFeishuStaffNo' => $feishuStaffNo
    );
    $personalCfg = personal_webhook_config();
    $payload['text'] = feishu_apply_template($personalCfg['templates']['test'], $payload, feishu_personal_test_text($payload));

    $key = 'personal.test|' . date('YmdHis') . '|' . substr(md5(uniqid('', true)), 0, 8);
    if (!feishu_webhook_insert('personal.test', $key, $payload, '', '', 1, $now, 'personal', (string)$staff['id'])) {
        throw new ApiException('写入个人提醒记录失败，请确认已执行最新数据库迁移');
    }
    $st = db()->prepare('SELECT * FROM webhook_push_logs WHERE dedupe_key = ?');
    $st->execute(array($key));
    $row = $st->fetch();
    if (!$row) throw new ApiException('个人提醒记录写入失败');

    $res = feishu_webhook_safe_deliver($row, $url, 3, 8);
    audit_log('发送个人提醒测试', '系统设置', ($res['ok'] ? '成功' : '失败') . ' · HTTP ' . $res['httpStatus'] . ' · ' . $res['elapsedMs'] . 'ms');
    return array(
        'ok' => $res['ok'],
        'simulated' => false,
        'httpStatus' => $res['httpStatus'],
        'errorType' => isset($res['errorType']) ? $res['errorType'] : '',
        'error' => $res['error'],
        'response' => $res['response'],
        'elapsedMs' => $res['elapsedMs'],
        'logId' => (int)$row['id'],
        'recipientName' => $displayName
    );
}

function api_webhook_logs($in)
{
    require_super();
    /* 最近推送记录：后端分页，默认每页 10 条，按时间倒序 */
    $page = in_int($in, 'page', 10);
    if ($page < 1) $page = 1;
    $pageSize = in_int($in, 'pageSize', 10);
    if ($pageSize < 1 || $pageSize > 50) $pageSize = 10;
    $offset = ($page - 1) * $pageSize;
    $channel = in_str($in, 'channel', 16);
    $where = '';
    $args = array();
    if ($channel === 'public' || $channel === 'personal') {
        $where = ' WHERE channel = ?';
        $args[] = $channel;
    }
    $list = array();
    try {
        $cst = db()->prepare('SELECT COUNT(*) FROM webhook_push_logs' . $where);
        $cst->execute($args);
        $total = (int)$cst->fetchColumn();

        $st = db()->prepare('SELECT * FROM webhook_push_logs' . $where . ' ORDER BY created_at DESC, id DESC LIMIT ' . $pageSize . ' OFFSET ' . $offset);
        $st->execute($args);
        foreach ($st->fetchAll() as $r) $list[] = feishu_webhook_log_out($r);
    } catch (Exception $e) {
        return array('list' => array(), 'total' => 0, 'page' => 1, 'pageSize' => $pageSize, 'totalPages' => 1, 'simulated' => false, 'migrationRequired' => true);
    }
    return array(
        'list' => $list,
        'total' => $total,
        'page' => $page,
        'pageSize' => $pageSize,
        'totalPages' => $total > 0 ? (int)ceil($total / $pageSize) : 1,
        'simulated' => false
    );
}

/* ---------------- 飞书推送：按类型预览 / 测试 ---------------- */

function feishu_push_assert_type($type)
{
    $defs = feishu_push_type_defs();
    if (!isset($defs[$type])) {
        throw new ApiException('未知的推送类型：' . ($type === '' ? '(空)' : $type));
    }
    return $defs[$type];
}

function feishu_push_render_for_type($type, $template)
{
    $payload = feishu_webhook_sample_payload($type);
    $default = feishu_webhook_event_default_text($type, $payload);
    $tpl = (string)$template;
    if (mb_strlen($tpl, 'UTF-8') > 2000) throw new ApiException('推送文案不能超过 2000 字');
    return array(
        'payload' => $payload,
        'defaultText' => $default,
        'text' => $tpl === '' ? $default : feishu_render_template_exact($tpl, $payload)
    );
}

function api_feishu_push_logs($in)
{
    require_super();
    $page = in_int($in, 'page', 1);
    if ($page < 1) $page = 1;
    $pageSize = in_int($in, 'pageSize', 20);
    if ($pageSize < 1 || $pageSize > 100) $pageSize = 20;
    $offset = ($page - 1) * $pageSize;
    $defs = feishu_push_type_defs();
    $list = array();
    $total = 0;
    try {
        $total = (int)db()->query("SELECT COUNT(*) FROM webhook_push_logs WHERE channel IN ('public','ops','personal')")->fetchColumn();
        $rows = db()->query("SELECT id, event, status, attempts, max_attempts, http_status, error, sent_at, created_at, recipient_id FROM webhook_push_logs WHERE channel IN ('public','ops','personal') ORDER BY id DESC LIMIT " . $pageSize . " OFFSET " . $offset)->fetchAll();
    } catch (Throwable $e) {
        return array('list' => array(), 'total' => 0, 'page' => 1, 'pageSize' => $pageSize, 'totalPages' => 1, 'migrationRequired' => true);
    }
    foreach ($rows as $r) {
        $type = feishu_push_type_for_row($r);
        $label = isset($defs[$type]) ? $defs[$type]['label'] : (string)$r['event'];
        if ($type === '' && (string)$r['event'] === 'ops.test') $label = '运营通·测试消息';
        if ($type === '') {
            $pmap = array(
                'personal.system' => '个人提醒·系统通知/审批结果',
                'personal.task' => '个人提醒·任务指派/审核',
                'personal.private' => '个人提醒·私信',
                'personal.schedule' => '个人提醒·日程',
                'personal.birthday' => '个人提醒·生日关怀',
                'personal.shift' => '个人提醒·今日排班',
                'personal.test' => '个人提醒·测试'
            );
            if (isset($pmap[(string)$r['event']])) $label = $pmap[(string)$r['event']];
        }
        $list[] = array(
            'id' => (int)$r['id'],
            'type' => $type,
            'typeLabel' => $label,
            'event' => (string)$r['event'],
            'node' => (string)$r['recipient_id'],
            'status' => (string)$r['status'],
            'attempts' => (int)$r['attempts'],
            'maxAttempts' => (int)$r['max_attempts'],
            'httpStatus' => (int)$r['http_status'],
            'error' => (string)$r['error'],
            'sentAt' => !empty($r['sent_at']) ? iso($r['sent_at']) : '',
            'createdAt' => !empty($r['created_at']) ? iso($r['created_at']) : ''
        );
    }
    return array(
        'list' => $list,
        'total' => $total,
        'page' => $page,
        'pageSize' => $pageSize,
        'totalPages' => $total > 0 ? (int)ceil($total / $pageSize) : 1
    );
}

function api_feishu_push_preview($in)
{
    require_super();
    $type = in_str($in, 'type', 40, 'taskDueSoon');
    feishu_push_assert_type($type);
    $rendered = feishu_push_render_for_type($type, isset($in['template']) ? (string)$in['template'] : '');
    $placeholders = array();
    foreach ($rendered['payload'] as $k => $v) {
        if (is_scalar($v) && $k !== 'text') $placeholders[] = $k;
    }
    sort($placeholders);
    return array(
        'ok' => true,
        'text' => $rendered['text'],
        'defaultText' => $rendered['defaultText'],
        'placeholders' => $placeholders
    );
}

function api_feishu_push_test($in)
{
    @set_time_limit(20);
    @ini_set('max_execution_time', '20');
    require_super();
    $type = in_str($in, 'type', 40, 'taskDueSoon');
    $def = feishu_push_assert_type($type);
    $cfg = feishu_push_effective();
    $saved = isset($cfg['types'][$type]) ? $cfg['types'][$type] : array('webhookUrl' => '', 'template' => '');
    $url = trim((string)in_str($in, 'url', 500));
    if ($url === '') $url = (string)$saved['webhookUrl'];
    if ($url === '') throw new ApiException('请先填写「' . $def['label'] . '」的 Webhook 地址');
    if (!feishu_url_allowed($url)) throw new ApiException('Webhook 地址不合法：仅支持公网 http/https 地址');

    $template = array_key_exists('template', $in) ? (string)$in['template'] : (string)$saved['template'];
    $rendered = feishu_push_render_for_type($type, $template);
    $payload = $rendered['payload'];
    $payload['event'] = 'test';
    $payload['eventLabel'] = '测试推送 · ' . $def['label'];
    $payload['title'] = $def['label'] . '（测试）';
    $payload['summary'] = '这是一条按类型发送的飞书推送测试消息，收到即表示该类型的 Webhook 可达。';
    $payload['text'] = $rendered['text'];
    $payload['sentAt'] = now_dt();
    if (strpos($type, 'ops') === 0) {
        $payload = ops_feishu_text_payload($rendered['text']);
    }

    $res = feishu_webhook_post_payload($payload, $url, 3, 8);
    audit_log('发送飞书推送测试', '飞书推送 · ' . $def['label'], (empty($res['ok']) ? '失败' : '成功') . ' · HTTP ' . (isset($res['httpStatus']) ? $res['httpStatus'] : 0) . ' · ' . (isset($res['elapsedMs']) ? $res['elapsedMs'] : 0) . 'ms');
    return array(
        'ok' => !empty($res['ok']),
        'httpStatus' => isset($res['httpStatus']) ? (int)$res['httpStatus'] : 0,
        'errorType' => isset($res['errorType']) ? $res['errorType'] : '',
        'error' => isset($res['error']) ? $res['error'] : '',
        'response' => isset($res['response']) ? $res['response'] : '',
        'elapsedMs' => isset($res['elapsedMs']) ? (int)$res['elapsedMs'] : 0
    );
}

