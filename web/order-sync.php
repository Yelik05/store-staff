<?php
/* order-sync.php — 塔斯汀门店助手订单 / 出餐同步入口
 *
 * 推荐运行方式（二选一）：
 *   CLI 常驻：php /www/wwwroot/站点目录/order-sync.php --loop
 *   HTTP 循环：https://你的域名/order-sync.php?token=密钥&mode=loop&seconds=55
 *              宝塔计划任务设置为「每 1 分钟」，脚本内部循环 55 秒，
 *              即可实现订单约 60 秒、出餐约 15 秒的同步频率。
 *
 * 其它命令：
 *   php order-sync.php --tick              执行一次（按配置间隔判断是否到期）
 *   php order-sync.php --tick --force      强制执行一次（忽略间隔）
 *   php order-sync.php --status            查看同步状态
 *   php order-sync.php --show              查看入口 Token、URL 与命令
 *
 * 安全说明：只调用只读接口；不调用 confirm / notifyPickOut 等变更接口。
 */

@ini_set('display_errors', '0');
error_reporting(E_ALL);
define('ORDER_SYNC_ENTRY', true);

require_once __DIR__ . '/lib/bootstrap.php';
require_once __DIR__ . '/lib/order_sync.php';
require_once __DIR__ . '/lib/order_sync_actions.php';

function order_sync_entry_out($payload, $status = 200)
{
    if (!headers_sent()) {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
    }
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function order_sync_entry_is_cli()
{
    return PHP_SAPI === 'cli';
}

function order_sync_entry_status()
{
    return array(
        'ok' => true,
        'time' => now_dt(),
        'ready' => order_sync_tables_ready(),
        'enabled' => order_sync_config(false)['enabled'],
        'config' => order_sync_public_config(),
        'states' => order_sync_states_out(order_sync_state_all()),
        'queue' => order_sync_queue_counts()
    );
}

function order_sync_entry_show($skipAuth = false)
{
    if (!$skipAuth) {
        try {
            require_super();
        } catch (Throwable $e) {
            order_sync_entry_out(array('ok' => false, 'error' => '请先使用超级管理员账号登录后再查看'), 401);
        }
    }

    $token = order_sync_entry_token();
    $base = app_public_url('order-sync.php');
    $cli = 'php ' . str_replace('\\', '/', __DIR__) . '/order-sync.php';
    $rows = array(
        'Token 已配置' => $token !== '' ? '是' : '否',
        'Token' => $token !== '' ? $token : '（未配置，请在 config.php 的 app 数组增加 sync_token）',
        'HTTP 循环（推荐，配合每分钟计划任务）' => $base . '?token=' . rawurlencode($token) . '&mode=loop&seconds=55',
        'HTTP 单次' => $base . '?token=' . rawurlencode($token) . '&mode=tick',
        'CLI 常驻循环' => $cli . ' --loop',
        'CLI 单次' => $cli . ' --tick',
        'CLI 状态' => $cli . ' --status',
        '建议频率' => '订单约 60 秒、出餐约 15 秒，可在后台「订单同步」中修改'
    );

    if (order_sync_entry_is_cli()) {
        foreach ($rows as $k => $v) echo $k . ': ' . $v . "\n";
        exit;
    }

    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><meta charset="utf-8"><title>订单同步入口配置</title>';
    echo '<style>body{font:14px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:24px;max-width:980px;margin:0 auto;color:#222}'
        . 'h1{font-size:18px}table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #eee;padding:10px 8px;vertical-align:top}'
        . 'td:first-child{width:280px;color:#666}code{background:#f5f5f5;padding:2px 6px;border-radius:4px;word-break:break-all}'
        . 'p{color:#666}</style>';
    echo '<h1>订单同步入口配置</h1><p>把 HTTP 循环地址填入宝塔「计划任务 → 访问 URL」，间隔选择 1 分钟；或使用 CLI 常驻循环。</p><table>';
    foreach ($rows as $k => $v) {
        echo '<tr><td>' . htmlspecialchars($k, ENT_QUOTES, 'UTF-8') . '</td><td><code>'
            . htmlspecialchars($v, ENT_QUOTES, 'UTF-8') . '</code></td></tr>';
    }
    echo '</table>';
    exit;
}

$isCli = order_sync_entry_is_cli();
$cliArgs = ($isCli && isset($argv) && is_array($argv)) ? $argv : array();

/* CLI 查看入口配置 */
if ($isCli && in_array('--show', $cliArgs, true)) {
    order_sync_entry_show(true);
}

/* 浏览器查看入口配置：仅超级管理员 */
if (!$isCli && isset($_GET['view'])) {
    order_sync_entry_show(false);
}

/* 入口 Token 校验：CLI 免校验；HTTP 必须带 token */
$expected = order_sync_entry_token();
if (!$isCli) {
    if ($expected === '') {
        order_sync_entry_out(array('ok' => false, 'error' => '尚未配置 sync_token 或 cron_token，请在 config.php 的 app 数组中补充'), 403);
    }
    $given = isset($_GET['token']) ? (string)$_GET['token'] : '';
    if (!hash_equals($expected, $given)) {
        order_sync_entry_out(array('ok' => false, 'error' => 'token 无效'), 403);
    }
}

/* 解析运行模式 */
$mode = 'tick';
$task = 'all';
$force = false;
$seconds = 0;

if ($isCli) {
    foreach ($cliArgs as $i => $arg) {
        if ($i === 0) continue;
        if ($arg === '--loop') $mode = 'loop';
        elseif ($arg === '--tick') $mode = 'tick';
        elseif ($arg === '--status') $mode = 'status';
        elseif ($arg === '--force') $force = true;
        elseif (strpos($arg, '--task=') === 0) $task = substr($arg, 7);
        elseif (strpos($arg, '--seconds=') === 0) $seconds = (int)substr($arg, 10);
    }
} else {
    $mode = isset($_GET['mode']) ? (string)$_GET['mode'] : 'tick';
    $task = isset($_GET['task']) ? (string)$_GET['task'] : 'all';
    $force = !empty($_GET['force']);
    $seconds = isset($_GET['seconds']) ? (int)$_GET['seconds'] : 0;
}

if ($mode === 'status') {
    order_sync_entry_out(order_sync_entry_status());
}

$tasks = array('meal', 'order');
if ($task === 'order') $tasks = array('order');
elseif ($task === 'meal') $tasks = array('meal');

/* 防止多个循环进程同时运行；单次 tick 的内部锁由 order_sync_tick 负责 */
$loopLock = null;
if ($mode === 'loop') {
    $loopLock = order_sync_acquire_lock('loop');
    if ($loopLock === false) {
        order_sync_entry_out(array('ok' => true, 'skipped' => true, 'reason' => '已有订单同步循环在运行'));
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
        /* 每秒重新读取配置，后台修改间隔/启停后无需重启循环 */
        order_sync_config_reset();
        $result = order_sync_tick(false, $tasks);
        $ticks++;
        $last = $result;
        if ($deadline > 0 && time() >= $deadline) break;
        sleep(1);
    }

    order_sync_release_lock($loopLock);
    order_sync_entry_out(array(
        'ok' => true,
        'time' => now_dt(),
        'mode' => 'loop',
        'ticks' => $ticks,
        'seconds' => $seconds,
        'last' => $last
    ));
}

order_sync_release_lock($loopLock);
$result = order_sync_tick($force, $tasks);
order_sync_entry_out($result);
