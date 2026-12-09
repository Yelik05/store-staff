<?php
/* hr-sync.php — 塔斯汀 HR 平台门店排班 / 门店考勤日报 只读同步入口
 *
 * 推荐运行方式（二选一）：
 *   CLI 常驻：php /www/wwwroot/站点目录/hr-sync.php --loop
 *   HTTP 循环：https://你的域名/hr-sync.php?token=密钥&mode=loop&seconds=55
 *              宝塔计划任务设置为「每 1 分钟」，脚本内部循环 55 秒，
 *              排班默认每 10 分钟、考勤日报默认每 30 分钟按配置间隔判断是否到期。
 *
 * 其它命令：
 *   php hr-sync.php --tick                执行一次（按配置间隔判断是否到期）
 *   php hr-sync.php --tick --force        强制执行一次（忽略间隔）
 *   php hr-sync.php --status              查看同步状态
 *   php hr-sync.php --show                查看入口 Token、URL 与命令
 *
 * 安全说明：只调用排班、考勤日报、统计进度三个只读接口；
 *           不调用统计触发 rf_skq_stat_queue_insert、导出 PaiBan.mc?method=exportConfirmDetailData 等写操作。
 */

@ini_set('display_errors', '0');
error_reporting(E_ALL);
define('HR_SYNC_ENTRY', true);

require_once __DIR__ . '/lib/bootstrap.php';
require_once __DIR__ . '/lib/hr_sync.php';

function hr_sync_entry_out($payload, $status = 200)
{
    if (!headers_sent()) {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
    }
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function hr_sync_entry_is_cli()
{
    return PHP_SAPI === 'cli';
}

function hr_sync_entry_status()
{
    return array(
        'ok' => true,
        'time' => now_dt(),
        'ready' => hr_sync_tables_ready(),
        'enabled' => hr_sync_config(false)['enabled'],
        'config' => hr_sync_public_config(),
        'states' => array_map('hr_sync_state_out', hr_sync_state_all()),
        'pendingDays' => hr_sync_pending_skips()
    );
}

function hr_sync_entry_show($skipAuth = false)
{
    if (!$skipAuth) {
        try {
            require_super();
        } catch (Throwable $e) {
            hr_sync_entry_out(array('ok' => false, 'error' => '请先使用超级管理员账号登录后再查看'), 401);
        }
    }

    $token = hr_sync_entry_token();
    $base = app_public_url('hr-sync.php');
    $cli = 'php ' . str_replace('\\', '/', __DIR__) . '/hr-sync.php';
    $rows = array(
        'Token 已配置' => $token !== '' ? '是' : '否',
        'Token' => $token !== '' ? $token : '（未配置，请在 config.php 的 app 数组增加 sync_token）',
        'HTTP 循环（推荐，配合每分钟计划任务）' => $base . '?token=' . rawurlencode($token) . '&mode=loop&seconds=55',
        'HTTP 单次' => $base . '?token=' . rawurlencode($token) . '&mode=tick',
        'CLI 常驻循环' => $cli . ' --loop',
        'CLI 单次' => $cli . ' --tick',
        'CLI 状态' => $cli . ' --status',
        '建议频率' => '排班约 10 分钟、考勤日报约 30 分钟，可在后台「HR 同步」中修改'
    );

    if (hr_sync_entry_is_cli()) {
        foreach ($rows as $k => $v) echo $k . ': ' . $v . "\n";
        exit;
    }

    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><meta charset="utf-8"><title>HR 同步入口配置</title>';
    echo '<style>body{font:14px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:24px;max-width:980px;margin:0 auto;color:#222}'
        . 'h1{font-size:18px}table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #eee;padding:10px 8px;vertical-align:top}'
        . 'td:first-child{width:280px;color:#666}code{background:#f5f5f5;padding:2px 6px;border-radius:4px;word-break:break-all}'
        . 'p{color:#666}</style>';
    echo '<h1>HR 同步入口配置</h1><p>把 HTTP 循环地址填入宝塔「计划任务 → 访问 URL」，间隔选择 1 分钟；或使用 CLI 常驻循环。</p><table>';
    foreach ($rows as $k => $v) {
        echo '<tr><td>' . htmlspecialchars($k, ENT_QUOTES, 'UTF-8') . '</td><td><code>'
            . htmlspecialchars($v, ENT_QUOTES, 'UTF-8') . '</code></td></tr>';
    }
    echo '</table>';
    exit;
}

$isCli = hr_sync_entry_is_cli();
$cliArgs = ($isCli && isset($argv) && is_array($argv)) ? $argv : array();

/* CLI 查看入口配置 */
if ($isCli && in_array('--show', $cliArgs, true)) {
    hr_sync_entry_show(true);
}

/* 浏览器查看入口配置：仅超级管理员 */
if (!$isCli && isset($_GET['view'])) {
    hr_sync_entry_show(false);
}

/* 入口 Token 校验：CLI 免校验；HTTP 必须带 token */
$expected = hr_sync_entry_token();
if (!$isCli) {
    if ($expected === '') {
        hr_sync_entry_out(array('ok' => false, 'error' => '尚未配置 sync_token 或 cron_token，请在 config.php 的 app 数组中补充'), 403);
    }
    $given = isset($_GET['token']) ? (string)$_GET['token'] : '';
    if (!hash_equals($expected, $given)) {
        hr_sync_entry_out(array('ok' => false, 'error' => 'token 无效'), 403);
    }
}

/* 解析运行模式 */
$mode = 'tick';
$task = 'all';
$force = false;
$seconds = 0;
$beginDate = '';
$endDate = '';
$day = '';

if ($isCli) {
    foreach ($cliArgs as $i => $arg) {
        if ($i === 0) continue;
        if ($arg === '--loop') $mode = 'loop';
        elseif ($arg === '--tick') $mode = 'tick';
        elseif ($arg === '--status') $mode = 'status';
        elseif ($arg === '--force') $force = true;
        elseif (strpos($arg, '--task=') === 0) $task = substr($arg, 7);
        elseif (strpos($arg, '--seconds=') === 0) $seconds = (int)substr($arg, 10);
        elseif (strpos($arg, '--begin=') === 0) $beginDate = substr($arg, 8);
        elseif (strpos($arg, '--end=') === 0) $endDate = substr($arg, 6);
        elseif (strpos($arg, '--day=') === 0) $day = substr($arg, 6);
    }
} else {
    $mode = isset($_GET['mode']) ? (string)$_GET['mode'] : 'tick';
    $task = isset($_GET['task']) ? (string)$_GET['task'] : 'all';
    $force = !empty($_GET['force']);
    $seconds = isset($_GET['seconds']) ? (int)$_GET['seconds'] : 0;
    $beginDate = isset($_GET['beginDate']) ? (string)$_GET['beginDate'] : '';
    $endDate = isset($_GET['endDate']) ? (string)$_GET['endDate'] : '';
    $day = isset($_GET['day']) ? (string)$_GET['day'] : '';
}

if ($mode === 'status') {
    hr_sync_entry_out(hr_sync_entry_status());
}

$tasks = array('schedule', 'attendance', 'keepalive');
if ($task === 'schedule') $tasks = array('schedule');
elseif ($task === 'attendance') $tasks = array('attendance');
elseif ($task === 'keepalive') $tasks = array('keepalive');

$opts = array();
if ($beginDate !== '') $opts['beginDate'] = $beginDate;
if ($endDate !== '') $opts['endDate'] = $endDate;
if ($day !== '') $opts['day'] = $day;

/* 防止多个循环进程同时运行；单次 tick 的内部锁由 hr_sync_tick 负责 */
$loopLock = null;
if ($mode === 'loop') {
    $loopLock = hr_sync_acquire_lock('loop');
    if ($loopLock === false) {
        hr_sync_entry_out(array('ok' => true, 'skipped' => true, 'reason' => '已有 HR 同步循环在运行'));
    }
}

@ignore_user_abort(true);

if ($mode === 'loop') {
    if ($isCli && $seconds <= 0) $seconds = 0;           /* CLI 默认常驻，直到进程被停止 */
    if (!$isCli && $seconds <= 0) $seconds = 55;         /* HTTP 默认 55 秒，避免超过 Web 超时 */
    $seconds = $seconds > 0 ? max(5, min(300, $seconds)) : 0;
    @set_time_limit($seconds > 0 ? $seconds + 30 : 0);

    $deadline = $seconds > 0 ? time() + $seconds : 0;
    $ticks = 0;
    $last = null;
    while (true) {
        /* 每秒重新读取配置，后台修改间隔/启停/Cookie 后无需重启循环 */
        hr_sync_config_reset();
        $result = hr_sync_tick(false, $tasks, $opts);
        $ticks++;
        $last = $result;
        if ($deadline > 0 && time() >= $deadline) break;
        sleep(1);
    }

    hr_sync_release_lock($loopLock);
    hr_sync_entry_out(array(
        'ok' => true,
        'time' => now_dt(),
        'mode' => 'loop',
        'ticks' => $ticks,
        'seconds' => $seconds,
        'last' => $last
    ));
}

hr_sync_release_lock($loopLock);
$result = hr_sync_tick($force, $tasks, $opts);
hr_sync_entry_out($result);
