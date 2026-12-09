<?php
/* ops-sync.php — 运营通待办提醒 / 诊断周报 只读同步入口
 *
 * 推荐：由 cron.php 每分钟触发一次，内部按 OPS_SYNC_INTERVAL_SEC（默认 15 分钟）判断是否到期。
 * 也可单独运行：
 *   php ops-sync.php --tick            按间隔执行一次
 *   php ops-sync.php --tick --force    忽略间隔强制执行一次
 *   php ops-sync.php --status          查看同步状态
 *   php ops-sync.php --show            查看入口 Token 与命令
 *   php ops-sync.php --loop            常驻循环（每分钟 tick）
 *
 * 安全：只调用运营通只读接口；账号密码仅从环境变量读取，不落库、不写日志。
 */

@ini_set('display_errors', '0');
error_reporting(E_ALL);
define('OPS_SYNC_ENTRY', true);

require_once __DIR__ . '/lib/bootstrap.php';
require_once __DIR__ . '/lib/ops_sync.php';

function ops_entry_out($payload, $status = 200)
{
    if (!headers_sent()) {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
    }
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function ops_entry_is_cli()
{
    return PHP_SAPI === 'cli';
}

function ops_entry_token()
{
    try {
        $cfg = app_config();
        if (!empty($cfg['app']['sync_token'])) return (string)$cfg['app']['sync_token'];
        if (!empty($cfg['app']['cron_token'])) return (string)$cfg['app']['cron_token'];
    } catch (Throwable $e) {
        /* ignore */
    }
    return '';
}

function ops_entry_show($skipAuth = false)
{
    if (!$skipAuth) {
        try {
            require_super();
        } catch (Throwable $e) {
            ops_entry_out(array('ok' => false, 'error' => '请先使用超级管理员账号登录后再查看'), 401);
        }
    }
    $token = ops_entry_token();
    $base = function_exists('app_public_url') ? app_public_url('ops-sync.php') : 'https://你的域名/ops-sync.php';
    $cli = 'php ' . str_replace('\\', '/', __DIR__) . '/ops-sync.php';
    $rows = array(
        'Token 已配置' => $token !== '' ? '是' : '否（请在 config.php 的 app 数组配置 sync_token 或 cron_token）',
        'HTTP 单次' => $base . '?token=' . rawurlencode($token) . '&mode=tick',
        'HTTP 状态' => $base . '?token=' . rawurlencode($token) . '&mode=status',
        'CLI 单次' => $cli . ' --tick',
        'CLI 强制执行' => $cli . ' --tick --force',
        'CLI 状态' => $cli . ' --status',
        '建议频率' => '计划任务每 1 分钟触发；同步间隔由 OPS_SYNC_INTERVAL_SEC 控制（默认 15 分钟）'
    );
    if (ops_entry_is_cli()) {
        foreach ($rows as $k => $v) echo $k . ': ' . $v . "\n";
        exit;
    }
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><meta charset="utf-8"><title>运营通同步入口</title>';
    echo '<style>body{font:14px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:24px;max-width:980px;margin:0 auto;color:#222}'
        . 'h1{font-size:18px}table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #eee;padding:10px 8px;vertical-align:top}'
        . 'td:first-child{width:220px;color:#666}code{background:#f5f5f5;padding:2px 6px;border-radius:4px;word-break:break-all}'
        . 'p{color:#666}</style>';
    echo '<h1>运营通同步入口</h1><p>只读同步待办提醒与诊断周报。把 HTTP 单次地址填入计划任务，每 1 分钟访问一次即可。</p><table>';
    foreach ($rows as $k => $v) {
        echo '<tr><td>' . htmlspecialchars($k, ENT_QUOTES, 'UTF-8') . '</td><td><code>' . htmlspecialchars($v, ENT_QUOTES, 'UTF-8') . '</code></td></tr>';
    }
    echo '</table>';
    exit;
}

$isCli = ops_entry_is_cli();
$args = ($isCli && isset($argv) && is_array($argv)) ? $argv : array();

if ($isCli && in_array('--show', $args, true)) ops_entry_show(true);
if (!$isCli && isset($_GET['view'])) ops_entry_show(false);

$expected = ops_entry_token();
if (!$isCli) {
    if ($expected === '') ops_entry_out(array('ok' => false, 'error' => '尚未配置 sync_token / cron_token'), 403);
    $given = isset($_GET['token']) ? (string)$_GET['token'] : '';
    if (!hash_equals($expected, $given)) ops_entry_out(array('ok' => false, 'error' => 'token 无效'), 403);
}

$mode = 'tick';
$force = false;
$seconds = 0;
foreach ($args as $i => $arg) {
    if ($i === 0) continue;
    if ($arg === '--status') $mode = 'status';
    elseif ($arg === '--force') $force = true;
    elseif ($arg === '--loop') $mode = 'loop';
    elseif (strpos($arg, '--seconds=') === 0) $seconds = (int)substr($arg, 10);
}
if (!$isCli) {
    $mode = isset($_GET['mode']) ? (string)$_GET['mode'] : 'tick';
    $force = !empty($_GET['force']);
    $seconds = isset($_GET['seconds']) ? (int)$_GET['seconds'] : 0;
}

if ($mode === 'status') {
    ops_entry_out(array(
        'ok' => true,
        'time' => now_dt(),
        'tablesReady' => ops_sync_tables_ready(),
        'config' => ops_sync_public_config(),
        'states' => ops_sync_tables_ready() ? array_map('ops_sync_state_out', ops_sync_state_all()) : array(),
        'logs' => ops_sync_tables_ready() ? ops_sync_logs(20) : array()
    ));
}

@ignore_user_abort(true);

if ($mode === 'loop') {
    $seconds = $seconds > 0 ? max(30, min(600, $seconds)) : 0;
    @set_time_limit($seconds > 0 ? $seconds + 30 : 0);
    $deadline = $seconds > 0 ? time() + $seconds : 0;
    $ticks = 0;
    $last = null;
    while (true) {
        $last = ops_sync_tick(false);
        $ticks++;
        if ($deadline > 0 && time() >= $deadline) break;
        sleep(30);
    }
    ops_entry_out(array('ok' => true, 'time' => now_dt(), 'mode' => 'loop', 'ticks' => $ticks, 'last' => $last));
}

@set_time_limit(120);
$force = $force || (!$isCli && !empty($_GET['force']));
ops_entry_out(ops_sync_tick($force));
