<?php
/* cron.php — 服务端计划任务入口（宝塔「计划任务」定时访问）
 *
 * 用途：不再依赖员工打开网页才补发飞书通知。由服务器按固定间隔主动推进：
 *   1) 定时公告到点发布
 *   2) 任务实例补齐、按服务端时间发布/转逾期
 *   3) 任务即将到期、提醒逾期、效期临期、效期日报
 *   4) 日程提醒、生日关怀
 *   5) 失败推送重试队列
 *
 * 调用方式：
 *   CLI： php /www/wwwroot/站点目录/cron.php
 *   HTTP：https://你的域名/cron.php?token=密钥
 *   查看密钥与命令（需超管登录）：https://你的域名/cron.php?view=1
 *
 * 密钥保存在 config.php 的 app.cron_token。未配置时 HTTP 调用会被拒绝，CLI 仍可执行。
 * 前端页面原有的惰性触发保留，但 webhook_push_logs.dedupe_key 唯一键会保证同一条通知只发一次。
 */

@ini_set('display_errors', '0');
error_reporting(E_ALL);
define('CRON_RUNNING', true);

require_once __DIR__ . '/lib/bootstrap.php';

function cron_json($payload, $status = 200)
{
    if (!headers_sent()) {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
    }
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function cron_is_cli()
{
    return PHP_SAPI === 'cli';
}

function cron_config_value($key)
{
    try {
        $cfg = app_config();
        return isset($cfg['app'][$key]) ? (string)$cfg['app'][$key] : '';
    } catch (Throwable $e) {
        return '';
    }
}

function cron_public_base()
{
    $configured = cron_config_value('public_url');
    if ($configured !== '') return rtrim($configured, '/');
    $https = (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
        || (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && strtolower((string)$_SERVER['HTTP_X_FORWARDED_PROTO']) === 'https');
    $host = isset($_SERVER['HTTP_HOST']) ? (string)$_SERVER['HTTP_HOST'] : '';
    if ($host === '') return '';
    $dir = isset($_SERVER['SCRIPT_NAME']) ? rtrim(str_replace('\\', '/', dirname((string)$_SERVER['SCRIPT_NAME'])), '/') : '';
    return ($https ? 'https' : 'http') . '://' . $host . $dir;
}

function cron_random_token()
{
    /* 候选密钥由本机配置派生，刷新页面不会变化；确认后请写入 config.php 固定下来 */
    try {
        return substr(hash_hmac('sha256', 'tastien-cron-entry', remember_secret()), 0, 32);
    } catch (Throwable $e) {
        return substr(md5(uniqid('cron', true) . mt_rand()), 0, 32);
    }
}

/* 查看计划任务配置：网页端仅超管登录后可访问；CLI 使用 --show 直接查看 */
function cron_show_config($skipAuth = false)
{
    if (!$skipAuth) {
        try {
            require_super();
        } catch (Throwable $e) {
            cron_json(array('ok' => false, 'error' => '请先使用超级管理员账号登录后再查看'), 401);
        }
    }

    $token = cron_config_value('cron_token');
    $candidate = $token !== '' ? $token : cron_random_token();
    $base = cron_public_base();
    $url = $base !== '' ? $base . '/cron.php?token=' . rawurlencode($candidate) : 'https://你的域名/cron.php?token=' . rawurlencode($candidate);
    $cli = 'php ' . str_replace('\\', '/', __DIR__) . '/cron.php';

    $rows = array(
        '密钥已配置' => $token !== '' ? '是' : '否',
        '密钥' => $candidate,
        'HTTP 计划任务 URL' => $url,
        'CLI 计划任务命令' => $cli,
        '建议间隔' => '每 1 分钟'
    );
    if ($token === '') {
        $rows['配置方法'] = "在 config.php 的 app 数组中增加：'cron_token' => '" . $candidate . "',";
    }
    if (cron_config_value('public_url') === '') {
        $rows['建议补充'] = "在 config.php 的 app 数组中增加：'public_url' => 'https://你的域名',（CLI 计划任务生成消息按钮时需要）";
    }

    if (cron_is_cli()) {
        foreach ($rows as $k => $v) echo $k . ': ' . $v . "\n";
        exit;
    }

    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><meta charset="utf-8"><title>计划任务配置</title>';
    echo '<style>body{font:14px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:24px;max-width:900px;margin:0 auto;color:#222}'
        . 'h1{font-size:18px}table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #eee;padding:10px 8px;vertical-align:top}'
        . 'td:first-child{width:180px;color:#666;white-space:nowrap}code{background:#f5f5f5;padding:2px 6px;border-radius:4px;word-break:break-all}'
        . 'p{color:#666}</style>';
    echo '<h1>计划任务配置</h1><p>把下面的 URL 填入宝塔「计划任务 → 访问 URL」，间隔选择 1 分钟。密钥请勿外传。</p><table>';
    foreach ($rows as $k => $v) {
        echo '<tr><td>' . htmlspecialchars($k, ENT_QUOTES, 'UTF-8') . '</td><td><code>'
            . htmlspecialchars($v, ENT_QUOTES, 'UTF-8') . '</code></td></tr>';
    }
    echo '</table>';
    exit;
}

$isCli = cron_is_cli();

/* CLI 查看密钥与命令：php cron.php --show */
if ($isCli && isset($argv[1]) && $argv[1] === '--show') {
    cron_show_config(true);
}

/* 超管登录后的浏览器访问：显示密钥与命令，不执行任务 */
if (!$isCli && isset($_GET['view'])) {
    cron_show_config();
}

/* 密钥校验：CLI 免密钥；HTTP 必须带 token */
$expected = cron_config_value('cron_token');
$given = isset($_GET['token']) ? (string)$_GET['token'] : (isset($_POST['token']) ? (string)$_POST['token'] : '');
if (!$isCli) {
    if ($expected === '') {
        cron_json(array('ok' => false, 'error' => '尚未配置 cron_token，请在 config.php 的 app 数组中增加 cron_token 后重试'), 403);
    }
    if (!hash_equals($expected, $given)) {
        cron_json(array('ok' => false, 'error' => 'token 无效'), 403);
    }
}

/* 防止计划任务重叠执行 */
$lockFile = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'store_cron_' . md5(APP_ROOT) . '.lock';
$lock = @fopen($lockFile, 'c');
if ($lock) {
    if (!flock($lock, LOCK_EX | LOCK_NB)) {
        if ($isCli) echo "上一次计划任务仍在执行，本次跳过\n";
        else cron_json(array('ok' => true, 'skipped' => true, 'reason' => '上一次计划任务仍在执行'));
        exit;
    }
}

@set_time_limit(120);
@ini_set('max_execution_time', '120');

/* 标记 cron 正在生效，前端惰性触发据此自动降载，避免与计划任务重复扫描 */
if (function_exists('cron_mark_run')) cron_mark_run();

require_once __DIR__ . '/lib/api_routes.php';
require_once __DIR__ . '/lib/order_sync.php';
require_once __DIR__ . '/lib/hr_sync.php';
require_once __DIR__ . '/lib/ops_sync.php';
require_once __DIR__ . '/lib/broadcast.php';

$start = microtime(true);
$result = array(
    'ok' => true,
    'time' => now_dt(),
    'tasks' => array('created' => 0, 'published' => 0, 'overdue' => 0),
    'notify' => array('noticeActivated' => 0, 'birthday' => 0, 'webhookCreated' => 0, 'scheduleCreated' => 0, 'opsFeishu' => null),
    'orders' => null,
    'hr' => null,
    'ops' => null,
    'broadcast' => null,
    'errors' => array()
);

try {
    if (function_exists('notice_activate_due')) {
        $result['notify']['noticeActivated'] = (int)notice_activate_due();
    }
    if (function_exists('birthday_tick')) {
        $result['notify']['birthday'] = (int)birthday_tick();
    }
    if (function_exists('task_ensure_instances')) {
        $result['tasks']['created'] = (int)task_ensure_instances();
    }
    if (function_exists('task_advance_states')) {
        $adv = task_advance_states();
        $result['tasks']['published'] = isset($adv['published']) ? (int)$adv['published'] : 0;
        $result['tasks']['overdue'] = isset($adv['overdue']) ? (int)$adv['overdue'] : 0;
    }
    if (function_exists('feishu_webhook_tick')) {
        $result['notify']['webhookCreated'] = (int)feishu_webhook_tick();
    }
    if (function_exists('feishu_personal_schedule_tick')) {
        $result['notify']['scheduleCreated'] = (int)feishu_personal_schedule_tick();
    }
    /* 订单 / 出餐同步：作为兜底，每小时计划任务也会按配置间隔推进；
     * 需要 15 秒级出餐同步时，请另外运行 order-sync.php --loop 或 HTTP loop。 */
    if (function_exists('order_sync_tick')) {
        $result['orders'] = order_sync_tick(false, array('meal', 'order'));
    }
    /* HR 平台排班 / 考勤日报同步：按后台配置的间隔判断是否到期；
     * 需要更高实时性时，请另外运行 hr-sync.php --loop 或 HTTP loop。 */
    if (function_exists('hr_sync_tick')) {
        $result['hr'] = hr_sync_tick(false, array('schedule', 'attendance', 'keepalive'));
    }
    /* 运营通待办提醒 / 诊断周报：只读同步，按 OPS_SYNC_INTERVAL_SEC 判断是否到期。 */
    if (function_exists('ops_sync_tick')) {
        $result['ops'] = ops_sync_tick(false);
    }
    /* 运营通非每日待办飞书群提醒：同步完成后再扫描，避免把已完成任务推出去。 */
    if (function_exists('ops_feishu_tick')) {
        $result['notify']['opsFeishu'] = ops_feishu_tick();
    }
    /* 播报队列补扫：订单、出餐取餐与运营通截止前 1 小时提醒入队（实际播放由常驻播报页面完成）。 */
    if (function_exists('broadcast_sweep')) {
        $result['broadcast'] = broadcast_sweep();
    }
} catch (Throwable $e) {
    $result['ok'] = false;
    $result['errors'][] = $e->getMessage();
    error_log('cron.php failed: ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
}

$result['elapsedMs'] = (int)round((microtime(true) - $start) * 1000);

if ($lock) {
    flock($lock, LOCK_UN);
    fclose($lock);
}

if ($isCli) {
    echo json_encode($result, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n";
    exit($result['ok'] ? 0 : 1);
}
cron_json($result, $result['ok'] ? 200 : 500);
