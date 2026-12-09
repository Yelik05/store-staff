<?php
/* order_sync.php — 塔斯汀门店助手（com.tastien.app）订单 / 出餐只读同步
 *
 * 设计要点：
 *   1. 只调用登录、订单分页、订单详情、出餐记录等只读接口；
 *      绝不调用 confirm / notifyPickOut / completeOrder / cancelOrder 等变更接口。
 *   2. 账号密码（SHA-256 值）与 JWT 全部 AES-256-GCM 加密后存库；
 *      独立密钥保存在根目录 config.order-sync.php，由系统自动生成，不随代码提交。
 *   3. Token 过期或接口返回 401 时自动重新登录并重试一次。
 *   4. 订单/出餐均按业务主键去重；出餐完成记录写入播报队列，供后续喇叭设备消费。
 */

if (!defined('APP_ROOT')) define('APP_ROOT', dirname(__DIR__));

/* 播报入队：新订单写入后由 broadcast_enqueue_order() 判定渠道并加入播报队列 */
require_once __DIR__ . '/broadcast.php';

function order_sync_default_config()
{
    return array(
        'enabled' => false,
        'base_url' => 'https://sss-app.tastientech.com',
        'username' => '',
        'password_hash' => '',
        'unique_code' => '',
        'brand_id' => 105717,
        'shop_id' => 17400,
        'channel' => 4,
        'order_interval_sec' => 60,
        'meal_interval_sec' => 15,
        'order_page_size' => 50,
        'order_pages' => 2,
        'order_lookback_days' => 1,
        'meal_page_size' => 50,
        'meal_pages' => 2,
        'portal_refresh_sec' => 8,
        'updated_at' => '',
        'updated_by' => ''
    );
}

function order_sync_tables_ready()
{
    static $ready = null;
    if ($ready !== null) return $ready;
    try {
        $required = array(
            'tastien_sync_config', 'tastien_auth_state', 'tastien_orders',
            'tastien_meal_logs', 'tastien_broadcast_queue', 'tastien_sync_state', 'tastien_sync_logs'
        );
        $rows = db()->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
        $have = array_flip(array_map('strval', $rows));
        $ready = true;
        foreach ($required as $t) {
            if (!isset($have[$t])) { $ready = false; break; }
        }
    } catch (Throwable $e) {
        $ready = false;
    }
    return $ready;
}

function order_sync_require_tables()
{
    if (!order_sync_tables_ready()) {
        throw new ApiException(
            '订单同步数据表尚未创建，请先在数据库中执行 migrations/20261216_tastien_order_sync.sql',
            'SYNC_TABLE_MISSING',
            500
        );
    }
}

/* 渠道 / 出餐阶段 / 退款标记字段（20261217 迁移新增） */
function order_sync_columns_ready()
{
    static $ready = null;
    if ($ready !== null) return $ready;
    try {
        $rows = db()->query("SHOW COLUMNS FROM tastien_orders")->fetchAll(PDO::FETCH_ASSOC);
        $have = array();
        foreach ($rows as $r) $have[(string)$r['Field']] = true;
        $ready = isset($have['channel']) && isset($have['refunded']) && isset($have['meal_stage']);
    } catch (Throwable $e) {
        $ready = false;
    }
    return $ready;
}

function order_sync_require_columns()
{
    if (!order_sync_columns_ready()) {
        throw new ApiException(
            '订单渠道 / 出餐阶段字段尚未创建，请先执行 migrations/20261217_tastien_order_channel_stage.sql',
            'SYNC_COLUMN_MISSING',
            500
        );
    }
}

/* ---------------- 独立密钥与加解密 ---------------- */

function order_sync_secret_file()
{
    return APP_ROOT . '/config.order-sync.php';
}

/* 读取独立密钥；$create=true 时若不存在则自动生成。返回空串表示未配置。 */
function order_sync_secret($create = false)
{
    static $cache = null;
    if ($cache !== null) return $cache;

    $file = order_sync_secret_file();
    if (is_file($file)) {
        $cfg = @include $file;
        if (is_array($cfg) && !empty($cfg['key'])) {
            $cache = (string)$cfg['key'];
            return $cache;
        }
    }
    if (!$create) return '';

    $key = bin2hex(random_bytes(32));
    $content = "<?php\n"
        . "/* 订单同步加密密钥（独立密钥），由系统自动生成于 " . date('Y-m-d H:i:s') . "。\n"
        . " * 请勿提交到代码仓库，也不要通过 Web 直接访问。删除本文件会导致已保存的账号密码与 Token 无法解密。 */\n"
        . "return array('key' => '" . $key . "');\n";
    if (@file_put_contents($file, $content, LOCK_EX) === false) {
        throw new ApiException('无法创建订单同步密钥文件 config.order-sync.php，请确认网站根目录可写', 'SYNC_SECRET_WRITE_FAILED', 500);
    }
    @chmod($file, 0600);
    $cache = $key;
    return $cache;
}

function order_sync_crypto_key($create = false)
{
    $secret = order_sync_secret($create);
    if ($secret === '') {
        throw new ApiException('订单同步独立加密密钥尚未生成，请在后台保存一次账号配置', 'SYNC_SECRET_MISSING', 500);
    }
    return hash('sha256', 'tastien-order-sync|' . $secret, true);
}

function order_sync_encrypt($plain, $create = false)
{
    $plain = (string)$plain;
    if ($plain === '') return '';
    if (!function_exists('openssl_encrypt')) {
        throw new ApiException('服务器未启用 OpenSSL 扩展，无法加密保存凭据', 'SYNC_OPENSSL_MISSING', 500);
    }
    $key = order_sync_crypto_key($create);
    $iv = random_bytes(12);
    $tag = '';
    $cipher = openssl_encrypt($plain, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag, '', 16);
    if ($cipher === false) {
        throw new ApiException('凭据加密失败，请检查 OpenSSL 配置', 'SYNC_ENCRYPT_FAILED', 500);
    }
    return 'v1:' . base64_encode($iv . $tag . $cipher);
}

function order_sync_decrypt($payload, $create = false)
{
    $payload = (string)$payload;
    if ($payload === '' || strpos($payload, 'v1:') !== 0) return '';
    if (!function_exists('openssl_decrypt')) return '';
    if (!$create && order_sync_secret(false) === '') return '';
    $raw = base64_decode(substr($payload, 3), true);
    if ($raw === false || strlen($raw) < 29) return '';
    $iv = substr($raw, 0, 12);
    $tag = substr($raw, 12, 16);
    $cipher = substr($raw, 28);
    $key = order_sync_crypto_key($create);
    $plain = openssl_decrypt($cipher, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
    return $plain === false ? '' : $plain;
}

/* ---------------- 配置读写 ---------------- */

/* 返回配置；$withCredentials=true 时返回解密后的 username / password_hash，仅限服务端内部使用。 */
function order_sync_config($withCredentials = false)
{
    static $cache = array();
    if (!empty($GLOBALS['__order_sync_config_reset'])) {
        $cache = array();
        $GLOBALS['__order_sync_config_reset'] = false;
    }
    $key = $withCredentials ? 'full' : 'public';
    if (isset($cache[$key])) return $cache[$key];

    $defaults = order_sync_default_config();
    if (!order_sync_tables_ready()) {
        $cache[$key] = $defaults;
        return $cache[$key];
    }

    $row = null;
    try {
        $st = db()->query('SELECT * FROM tastien_sync_config WHERE id = 1');
        $row = $st->fetch();
    } catch (Throwable $e) {
        $row = false;
    }
    if (!$row) {
        $cache[$key] = $defaults;
        return $cache[$key];
    }

    $cfg = $defaults;
    $cfg['enabled'] = (bool)$row['enabled'];
    $cfg['base_url'] = (string)$row['base_url'];
    $cfg['unique_code'] = (string)$row['unique_code'];
    $cfg['brand_id'] = (int)$row['brand_id'];
    $cfg['shop_id'] = (int)$row['shop_id'];
    $cfg['channel'] = (int)$row['channel'];
    $cfg['order_interval_sec'] = (int)$row['order_interval_sec'];
    $cfg['meal_interval_sec'] = (int)$row['meal_interval_sec'];
    $cfg['order_page_size'] = (int)$row['order_page_size'];
    $cfg['order_pages'] = (int)$row['order_pages'];
    $cfg['order_lookback_days'] = (int)$row['order_lookback_days'];
    $cfg['meal_page_size'] = (int)$row['meal_page_size'];
    $cfg['meal_pages'] = (int)$row['meal_pages'];
    $cfg['portal_refresh_sec'] = isset($row['portal_refresh_sec']) ? max(5, min(60, (int)$row['portal_refresh_sec'])) : 8;
    $cfg['updated_at'] = (string)$row['updated_at'];
    $cfg['updated_by'] = (string)$row['updated_by'];

    if ($withCredentials) {
        $cfg['username'] = order_sync_decrypt((string)$row['username_enc']);
        $cfg['password_hash'] = order_sync_decrypt((string)$row['password_hash_enc']);
    } else {
        $cfg['username'] = '';
        $cfg['password_hash'] = '';
    }
    $cache[$key] = $cfg;
    return $cache[$key];
}

function order_sync_config_reset()
{
    $GLOBALS['__order_sync_config_reset'] = true;
}

function order_sync_mask_account($username)
{
    $s = trim((string)$username);
    if ($s === '') return '';
    if (strlen($s) <= 7) return substr($s, 0, 1) . '***';
    return substr($s, 0, 3) . '****' . substr($s, -4);
}

/* 保存配置。$patch 中的 username / password 为明文，password 只在本次请求内使用。 */
function order_sync_save_config($patch, $actor)
{
    order_sync_require_tables();
    $old = order_sync_config(true);
    $cfg = order_sync_config(true);

    if (array_key_exists('enabled', $patch)) $cfg['enabled'] = !empty($patch['enabled']);

    if (isset($patch['base_url'])) {
        $url = rtrim(trim((string)$patch['base_url']), '/');
        $host = parse_url($url, PHP_URL_HOST);
        $path = parse_url($url, PHP_URL_PATH);
        if (!$host || !preg_match('/(^|\.)tastientech\.com$/i', $host) || stripos($url, 'https://') !== 0) {
            throw new ApiException('接口地址必须是以 https:// 开头的 tastientech.com 域名', 'SYNC_BAD_BASE_URL', 400);
        }
        if ($path !== null && trim((string)$path, '/') !== '') {
            throw new ApiException('接口地址只填写域名，不要带 /api 等路径', 'SYNC_BAD_BASE_URL', 400);
        }
        $cfg['base_url'] = str_limit($url, 160);
    }

    $newUsername = isset($patch['username']) ? trim((string)$patch['username']) : '';
    $password = isset($patch['password']) ? (string)$patch['password'] : '';
    $usernameChanged = false;

    if ($newUsername !== '') {
        $usernameChanged = $newUsername !== $old['username'];
        if (!preg_match('/^1[3-9]\d{9}$/', $newUsername)) {
            throw new ApiException('登录账号需为 11 位手机号', 'SYNC_BAD_USERNAME', 400);
        }
        if ($old['username'] !== '' && $newUsername !== $old['username'] && $password === '') {
            throw new ApiException('修改登录账号时请同时填写密码，以便重新验证', 'SYNC_PASSWORD_REQUIRED', 400);
        }
        $cfg['username'] = $newUsername;
    }

    if ($password !== '') {
        $cfg['password_hash'] = hash('sha256', $password);
    }

    if ($cfg['username'] === '' || $cfg['password_hash'] === '') {
        throw new ApiException('请填写登录账号与密码', 'SYNC_CREDENTIALS_REQUIRED', 400);
    }

    if (isset($patch['brand_id'])) $cfg['brand_id'] = max(1, (int)$patch['brand_id']);
    if (isset($patch['shop_id'])) $cfg['shop_id'] = max(1, (int)$patch['shop_id']);
    if (isset($patch['channel'])) $cfg['channel'] = max(1, min(9, (int)$patch['channel']));
    if (isset($patch['order_interval_sec'])) $cfg['order_interval_sec'] = max(30, min(3600, (int)$patch['order_interval_sec']));
    if (isset($patch['meal_interval_sec'])) $cfg['meal_interval_sec'] = max(5, min(600, (int)$patch['meal_interval_sec']));
    if (isset($patch['order_page_size'])) $cfg['order_page_size'] = max(10, min(100, (int)$patch['order_page_size']));
    if (isset($patch['order_pages'])) $cfg['order_pages'] = max(1, min(20, (int)$patch['order_pages']));
    if (isset($patch['order_lookback_days'])) $cfg['order_lookback_days'] = max(1, min(7, (int)$patch['order_lookback_days']));
    if (isset($patch['meal_page_size'])) $cfg['meal_page_size'] = max(10, min(100, (int)$patch['meal_page_size']));
    if (isset($patch['meal_pages'])) $cfg['meal_pages'] = max(1, min(20, (int)$patch['meal_pages']));
    if (isset($patch['portal_refresh_sec'])) $cfg['portal_refresh_sec'] = max(5, min(60, (int)$patch['portal_refresh_sec']));

    if ($cfg['unique_code'] === '') $cfg['unique_code'] = bin2hex(random_bytes(8));

    $usernameEnc = order_sync_encrypt($cfg['username'], true);
    $hashEnc = order_sync_encrypt($cfg['password_hash'], true);

    $st = db()->prepare('INSERT INTO tastien_sync_config (id, enabled, base_url, username_enc, password_hash_enc, unique_code, brand_id, shop_id, channel, order_interval_sec, meal_interval_sec, order_page_size, order_pages, order_lookback_days, meal_page_size, meal_pages, portal_refresh_sec, updated_at, updated_by) VALUES (1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE enabled=VALUES(enabled), base_url=VALUES(base_url), username_enc=VALUES(username_enc), password_hash_enc=VALUES(password_hash_enc), unique_code=VALUES(unique_code), brand_id=VALUES(brand_id), shop_id=VALUES(shop_id), channel=VALUES(channel), order_interval_sec=VALUES(order_interval_sec), meal_interval_sec=VALUES(meal_interval_sec), order_page_size=VALUES(order_page_size), order_pages=VALUES(order_pages), order_lookback_days=VALUES(order_lookback_days), meal_page_size=VALUES(meal_page_size), meal_pages=VALUES(meal_pages), portal_refresh_sec=VALUES(portal_refresh_sec), updated_at=VALUES(updated_at), updated_by=VALUES(updated_by)');
    $st->execute(array(
        $cfg['enabled'] ? 1 : 0,
        $cfg['base_url'],
        $usernameEnc,
        $hashEnc,
        $cfg['unique_code'],
        $cfg['brand_id'],
        $cfg['shop_id'],
        $cfg['channel'],
        $cfg['order_interval_sec'],
        $cfg['meal_interval_sec'],
        $cfg['order_page_size'],
        $cfg['order_pages'],
        $cfg['order_lookback_days'],
        $cfg['meal_page_size'],
        $cfg['meal_pages'],
        $cfg['portal_refresh_sec'],
        now_dt(),
        str_limit($actor, 40)
    ));

    /* 账号或密码变化后旧 Token 立即失效 */
    if ($usernameChanged || $password !== '') {
        try {
            db()->exec('DELETE FROM tastien_auth_state WHERE id = 1');
        } catch (Throwable $e) {
            /* 忽略 */
        }
    }

    order_sync_config_reset();
    return true;
}

/* ---------------- 公共配置输出（不含密文） ---------------- */

function order_sync_public_config()
{
    $tables = order_sync_tables_ready();
    $cfg = order_sync_config(false);
    $full = order_sync_config(true);
    $secretReady = order_sync_secret(false) !== '';
    $state = $tables ? order_sync_auth_state() : array('token_enc' => '', 'token_expires_at' => null, 'logged_in_at' => null, 'login_error' => '');

    $tokenValid = false;
    if (!empty($state['token_enc']) && !empty($state['token_expires_at'])) {
        $tokenValid = strtotime($state['token_expires_at']) > time();
    }

    return array(
        'ready' => $tables,
        'enabled' => (bool)$cfg['enabled'],
        'baseUrl' => $cfg['base_url'],
        'usernameMasked' => order_sync_mask_account($full['username']),
        'hasCredentials' => $full['username'] !== '' && $full['password_hash'] !== '',
        'brandId' => (int)$cfg['brand_id'],
        'shopId' => (int)$cfg['shop_id'],
        'channel' => (int)$cfg['channel'],
        'orderIntervalSec' => (int)$cfg['order_interval_sec'],
        'mealIntervalSec' => (int)$cfg['meal_interval_sec'],
        'orderPageSize' => (int)$cfg['order_page_size'],
        'orderPages' => (int)$cfg['order_pages'],
        'orderLookbackDays' => (int)$cfg['order_lookback_days'],
        'mealPageSize' => (int)$cfg['meal_page_size'],
        'mealPages' => (int)$cfg['meal_pages'],
        'portalRefreshSec' => (int)$cfg['portal_refresh_sec'],
        'secretReady' => $secretReady,
        'tokenValid' => $tokenValid,
        'tokenExpiresAt' => $state['token_expires_at'] ? iso($state['token_expires_at']) : '',
        'lastLoginAt' => $state['logged_in_at'] ? iso($state['logged_in_at']) : '',
        'loginError' => (string)$state['login_error'],
        'updatedAt' => $cfg['updated_at'] ? iso($cfg['updated_at']) : '',
        'updatedBy' => (string)$cfg['updated_by'],
        'syncToken' => order_sync_entry_token(),
        'entryUrl' => app_public_url('order-sync.php'),
        'cliCommand' => 'php ' . str_replace('\\', '/', APP_ROOT) . '/order-sync.php --loop'
    );
}

/* ---------------- HTTP 客户端 ---------------- */

function order_sync_http($path, $body, $token = '', $timeout = 20)
{
    $cfg = order_sync_config(true);
    $base = rtrim($cfg['base_url'], '/');
    $url = $base . '/' . ltrim($path, '/');
    $urlHost = parse_url($url, PHP_URL_HOST);
    if (!$urlHost || !preg_match('/(^|\.)tastientech\.com$/i', $urlHost)) {
        throw new ApiException('接口地址不在允许的 tastientech.com 域名内', 'SYNC_BAD_BASE_URL', 400);
    }

    $headers = array(
        'Content-Type: application/json',
        'Accept: application/json',
        'User-Agent: okhttp/3.12.12'
    );
    if ($token !== '') {
        $headers[] = 'user-token: ' . $token;
        $headers[] = 'brand-id: ' . (int)$cfg['brand_id'];
        $headers[] = 'shop-id: ' . (int)$cfg['shop_id'];
        $headers[] = 'channel: ' . (int)$cfg['channel'];
    }
    $payload = json_encode($body === null ? new stdClass() : $body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($payload === false) $payload = '{}';

    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, array(
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $payload,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_FOLLOWLOCATION => false
        ));
        $resp = curl_exec($ch);
        $err = curl_error($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($resp === false) {
            throw new ApiException('请求塔斯汀接口失败：' . str_limit($err, 200), 'SYNC_HTTP_ERROR', 502);
        }
        return order_sync_decode_response($resp, $status);
    }

    $opts = array('http' => array(
        'method' => 'POST',
        'header' => implode("\r\n", $headers),
        'content' => $payload,
        'timeout' => $timeout,
        'ignore_errors' => true
    ));
    $resp = @file_get_contents($url, false, stream_context_create($opts));
    if ($resp === false) {
        throw new ApiException('请求塔斯汀接口失败，请确认服务器已启用 cURL 或 allow_url_fopen', 'SYNC_HTTP_ERROR', 502);
    }
    $status = 0;
    if (isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m)) $status = (int)$m[1];
    return order_sync_decode_response($resp, $status);
}

function order_sync_decode_response($raw, $status)
{
    $json = json_decode((string)$raw, true);
    if (!is_array($json)) {
        throw new ApiException('塔斯汀接口返回格式异常（HTTP ' . (int)$status . '）', 'SYNC_BAD_RESPONSE', 502);
    }
    $json['_http_status'] = (int)$status;
    return $json;
}

function order_sync_api_call($path, $body, $allowRelogin = true)
{
    /* 只读接口白名单：从代码层面阻止误调 confirm / notifyPickOut / completeOrder 等变更接口 */
    $allowed = array(
        '/api/app/order/page/v3',
        '/api/app/order/detail',
        '/api/orderMeal/selectLogs',
        '/api/orderMeal/sumOrderMealLog'
    );
    if (!in_array($path, $allowed, true)) {
        throw new ApiException('已拦截非只读接口：' . $path, 'SYNC_READONLY_GUARD', 500);
    }

    $token = order_sync_token();
    $res = order_sync_http($path, $body, $token);
    $code = isset($res['code']) ? (int)$res['code'] : 0;

    if (($code === 401 || (isset($res['_http_status']) && (int)$res['_http_status'] === 401)) && $allowRelogin) {
        order_sync_token(true);
        $res = order_sync_http($path, $body, order_sync_token());
        $code = isset($res['code']) ? (int)$res['code'] : 0;
    }

    if ($code !== 200) {
        $msg = isset($res['msg']) && $res['msg'] !== null ? (string)$res['msg'] : '接口返回异常';
        throw new ApiException('塔斯汀接口错误：' . str_limit($msg, 180) . '（code=' . $code . '）', 'SYNC_API_ERROR', 502);
    }
    return isset($res['result']) && is_array($res['result']) ? $res['result'] : array();
}

/* ---------------- 登录与 Token 缓存 ---------------- */

function order_sync_auth_state()
{
    if (!order_sync_tables_ready()) {
        return array('token_enc' => '', 'token_expires_at' => null, 'logged_in_at' => null, 'login_error' => '');
    }
    try {
        $st = db()->query('SELECT * FROM tastien_auth_state WHERE id = 1');
        $row = $st->fetch();
        if (!$row) return array('token_enc' => '', 'token_expires_at' => null, 'logged_in_at' => null, 'login_error' => '');
        return $row;
    } catch (Throwable $e) {
        return array('token_enc' => '', 'token_expires_at' => null, 'logged_in_at' => null, 'login_error' => '');
    }
}

function order_sync_jwt_exp($token)
{
    $parts = explode('.', (string)$token);
    if (count($parts) < 2) return null;
    $payload = strtr($parts[1], '-_', '+/');
    $pad = strlen($payload) % 4;
    if ($pad) $payload .= str_repeat('=', 4 - $pad);
    $json = json_decode(base64_decode($payload), true);
    if (is_array($json) && !empty($json['exp'])) return date('Y-m-d H:i:s', (int)$json['exp']);
    return null;
}

function order_sync_save_auth_state($token, $expiresAt, $error = '')
{
    if (!order_sync_tables_ready()) return;
    $tokenEnc = $token !== '' ? order_sync_encrypt($token, true) : '';
    $st = db()->prepare('INSERT INTO tastien_auth_state (id, token_enc, token_expires_at, logged_in_at, login_error, updated_at) VALUES (1,?,?,?,?,?) ON DUPLICATE KEY UPDATE token_enc=VALUES(token_enc), token_expires_at=VALUES(token_expires_at), logged_in_at=VALUES(logged_in_at), login_error=VALUES(login_error), updated_at=VALUES(updated_at)');
    $st->execute(array($tokenEnc, $expiresAt, $token !== '' ? now_dt() : null, str_limit($error, 255), now_dt()));
}

/* 使用指定账号与密码 SHA-256 值登录，成功后写入加密 Token。 */
function order_sync_login($username, $passwordHash, $forceSave = true)
{
    $cfg = order_sync_config(true);
    if ($username === '' || $passwordHash === '') {
        throw new ApiException('订单同步账号或密码未配置', 'SYNC_CREDENTIALS_REQUIRED', 400);
    }
    $body = array(
        'username' => $username,
        'password' => $passwordHash,
        'loginOs' => 2,
        'loginDeviceName' => 'Android SDK built for x86_64',
        'uniqueCode' => $cfg['unique_code'] !== '' ? $cfg['unique_code'] : substr(hash('sha256', 'tastien-' . $cfg['shop_id']), 0, 16),
        'loginChannel' => 1
    );
    $res = order_sync_http('/api/userLogin/login', $body, '', 25);
    $code = isset($res['code']) ? (int)$res['code'] : 0;
    if ($code !== 200) {
        $msg = isset($res['msg']) && $res['msg'] !== null ? (string)$res['msg'] : '登录失败';
        if ($forceSave) order_sync_save_auth_state('', null, $msg);
        throw new ApiException('塔斯汀登录失败：' . str_limit($msg, 180) . '（code=' . $code . '）', 'SYNC_LOGIN_FAILED', 502);
    }
    $result = isset($res['result']) && is_array($res['result']) ? $res['result'] : array();
    $token = isset($result['token']) ? (string)$result['token'] : '';
    if ($token === '') {
        if ($forceSave) order_sync_save_auth_state('', null, '登录响应缺少 token');
        throw new ApiException('塔斯汀登录响应缺少 token', 'SYNC_LOGIN_FAILED', 502);
    }
    $expires = order_sync_jwt_exp($token);
    if (!$expires) $expires = date('Y-m-d H:i:s', time() + 29 * 86400);
    if ($forceSave) order_sync_save_auth_state($token, $expires, '');
    $user = isset($result['shUserResponse']) && is_array($result['shUserResponse']) ? $result['shUserResponse'] : array();
    return array('token' => $token, 'expiresAt' => $expires, 'user' => $user);
}

function order_sync_token($forceRefresh = false)
{
    static $token = null;
    static $expires = 0;
    static $lastStateCheck = 0;
    static $stateMarker = '';

    if (!$forceRefresh && $token !== null && $token !== '' && $expires > time() + 120) {
        /* CLI 常驻进程每 30 秒检查一次 Token 是否被后台/其它进程更新或清除 */
        if (time() - $lastStateCheck < 30) return $token;
        $state = order_sync_auth_state();
        $marker = md5((string)$state['token_enc'] . '|' . (string)$state['token_expires_at'] . '|' . (isset($state['updated_at']) ? (string)$state['updated_at'] : ''));
        $lastStateCheck = time();
        if ($marker === $stateMarker) return $token;
        $token = null;
        $expires = 0;
    }

    if (!$forceRefresh) {
        $state = order_sync_auth_state();
        if (!empty($state['token_enc']) && !empty($state['token_expires_at'])) {
            $stateExp = strtotime($state['token_expires_at']);
            if ($stateExp > time() + 120) {
                $cached = order_sync_decrypt((string)$state['token_enc']);
                if ($cached !== '') {
                    $token = $cached;
                    $expires = $stateExp;
                    $lastStateCheck = time();
                    $stateMarker = md5((string)$state['token_enc'] . '|' . (string)$state['token_expires_at'] . '|' . (isset($state['updated_at']) ? (string)$state['updated_at'] : ''));
                    return $token;
                }
            }
        }
    }

    $cfg = order_sync_config(true);
    if ($cfg['username'] === '' || $cfg['password_hash'] === '') {
        throw new ApiException('订单同步账号或密码未配置', 'SYNC_CREDENTIALS_REQUIRED', 400);
    }
    $login = order_sync_login($cfg['username'], $cfg['password_hash'], true);
    $token = $login['token'];
    $expires = strtotime($login['expiresAt']);
    $lastStateCheck = time();
    $stateMarker = '';
    return $token;
}

/* ---------------- 枚举与字段映射 ---------------- */

/* 平台编码统一：接口正常返回数字；若返回 mini / xcx / wechat / app / pos 等字符串，
 * 先映射成与 Platforms 枚举一致的编码，避免 (int) 强转成 0 被误判成美团。 */
function order_sync_platform_code($p, $platformStr = '')
{
    if (is_numeric($p)) return (int)$p;
    $v = strtolower(trim((string)$p));
    $map = array(
        'mini' => 10, 'miniapp' => 10, 'wechat' => 10, 'weixin' => 10, 'wx' => 10, 'xcx' => 10,
        'alipay' => 10, 'douyin' => 14, 'tt' => 14,
        'app' => 11, 'pos' => 12, 'ops' => 13, 'center' => 13,
        'meituan' => 0, 'mt' => 0, 'wm' => 0, 'eleme' => 1, 'online' => 24
    );
    if ($v !== '' && isset($map[$v])) return $map[$v];
    if ($v !== '') {
        if (strpos($v, 'online') !== false) return 24;
        if (strpos($v, 'mini') !== false || strpos($v, 'xcx') !== false || strpos($v, 'wechat') !== false || strpos($v, 'weixin') !== false) return 10;
        if (strpos($v, 'pos') !== false) return 12;
        if (strpos($v, 'app') !== false) return 11;
        if (strpos($v, 'meituan') !== false || strpos($v, 'mt') !== false) return 0;
    }
    /* 数字 / 英文都取不到时，按接口返回的平台名称兜底 */
    $s = trim((string)$platformStr);
    if ($s !== '') {
        if (strpos($s, '在线点') !== false) return 24;
        if (strpos($s, '小程序') !== false || strpos($s, '微信') !== false || strpos($s, '支付宝') !== false) return 10;
        if (strpos($s, '美团') !== false || strpos($s, '饿了么') !== false) return 0;
    }
    return 0;
}

function order_sync_platform_name($p, $platformStr = '')
{
    /* 接口返回的 platformStr 最准确（含支付宝小程序等未枚举平台），优先使用 */
    $platformStr = trim((string)$platformStr);
    if ($platformStr !== '') return $platformStr;
    $map = array(0 => '美团', 4 => '美团', 1 => '饿了么', 10 => '微信小程序', 11 => '本 App', 12 => 'POS', 13 => '运营中心', 24 => '美团在线点');
    $p = (int)$p;
    return isset($map[$p]) ? $map[$p] : ('平台' . $p);
}

/* 支付方式：优先取 payTypeStr，其次 payChannelName */
function order_sync_pay_method_from_pay($pay)
{
    foreach (array('payTypeStr', 'payChannelName') as $k) {
        if (isset($pay[$k]) && trim((string)$pay[$k]) !== '') return trim((string)$pay[$k]);
    }
    return '';
}

/* 渠道分组：delivery 外卖 / groupbuy 团购 / miniapp 小程序 / other 其他
 * 支付方式优先：美团在线点支付 → 团购；美团支付-在线支付 → 外卖；platform 仅兜底。 */
function order_sync_channel_code($platform, $platformStr = '', $payMethod = '')
{
    $str = trim((string)$platformStr);
    $pay = trim((string)$payMethod);
    $p = (int)$platform;
    if ($pay !== '') {
        if (strpos($pay, '在线点') !== false) return 'groupbuy';
        if (strpos($pay, '美团') !== false) return 'delivery';
    }
    /* 平台名优先于编码；枚举：0/4 美团外卖，1 饿了么，24 美团在线点 */
    if ($str !== '') {
        if (strpos($str, '在线点') !== false || strpos($str, '团购') !== false) return 'groupbuy';
        if (strpos($str, '美团') !== false || strpos($str, '饿了么') !== false) return 'delivery';
        if (strpos($str, '微信') !== false || strpos($str, '支付宝') !== false
            || strpos($str, '小程序') !== false || stripos($str, 'pos') !== false || stripos($str, 'app') !== false) {
            return 'miniapp';
        }
    }
    if ($p === 24) return 'groupbuy';
    if (in_array($p, array(0, 1, 4), true)) return 'delivery';
    if (in_array($p, array(10, 11, 12, 14), true)) return 'miniapp';
    return 'other';
}

function order_sync_channel_name($code)
{
    $map = array('all' => '全部', 'delivery' => '外卖', 'groupbuy' => '团购', 'miniapp' => '小程序', 'other' => '其他');
    $code = (string)$code;
    return isset($map[$code]) ? $map[$code] : '其他';
}

/* 出餐阶段：done 已出餐 / preparing 备餐中 / cancelled 出餐取消 / none 未出餐 */
function order_sync_meal_stage($mealStatus)
{
    $s = (int)$mealStatus;
    if ($s === 2 || $s === 4) return 'done';
    if ($s === 0 || $s === 1 || $s === 5) return 'preparing';
    if ($s === 3) return 'cancelled';
    return 'none';
}

function order_sync_meal_stage_name($stage)
{
    $map = array('done' => '已出餐', 'preparing' => '备餐中', 'cancelled' => '出餐取消', 'none' => '未出餐');
    $stage = (string)$stage;
    return isset($map[$stage]) ? $map[$stage] : '未出餐';
}

/* 订单列表尚未带回 mealLog 时，用订单状态推断出餐阶段 */
function order_sync_meal_stage_from_order_status($status)
{
    $s = (int)$status;
    if ($s === 70 || $s === 80) return 'done';
    if ($s === 60 || $s === 66) return 'preparing';
    if ($s === 20 || $s === 99) return 'cancelled';
    return 'none';
}

/* 数据行出餐阶段：优先使用已落库字段；旧数据按出餐状态 / 出餐时间兜底 */
function order_sync_row_meal_stage($r)
{
    if (!empty($r['meal_stage'])) return (string)$r['meal_stage'];
    $status = isset($r['meal_status']) ? (int)$r['meal_status'] : 0;
    if ($status === 2 || $status === 4) return 'done';
    if ($status === 3) return 'cancelled';
    if ($status === 1 || $status === 5 || !empty($r['meal_time']) || !empty($r['meal_operate'])) return 'preparing';
    return order_sync_meal_stage_from_order_status(isset($r['status']) ? $r['status'] : 0);
}

/* 数据行渠道：优先使用已落库字段；旧数据按平台编码回收 */
function order_sync_row_channel($r)
{
    if (!empty($r['channel'])) return (string)$r['channel'];
    return order_sync_channel_code(isset($r['platform']) ? $r['platform'] : 0, isset($r['platform_str']) ? $r['platform_str'] : '');
}

function order_sync_order_status_name($s)
{
    $map = array(10 => '待支付', 20 => '已取消', 60 => '已下单', 66 => '已接单', 70 => '制作完成', 80 => '已完成', 99 => '已退款');
    $s = (int)$s;
    return isset($map[$s]) ? $map[$s] : ('状态' . $s);
}

function order_sync_meal_status_name($s)
{
    $map = array(0 => '待出餐', 1 => '备餐中', 2 => '已出餐', 3 => '已取消', 4 => '被动出餐', 5 => '延迟');
    $s = (int)$s;
    return isset($map[$s]) ? $map[$s] : ('出餐状态' . $s);
}

function order_sync_order_type_name($t)
{
    $map = array(2 => '堂食', 3 => '外卖', 4 => '外带');
    $t = (int)$t;
    return isset($map[$t]) ? $map[$t] : ('类型' . $t);
}

function order_sync_num($v)
{
    if ($v === null || $v === '') return 0;
    return is_numeric($v) ? (float)$v : 0;
}

/* 毫秒/秒时间戳或字符串 → 'Y-m-d H:i:s'；无效返回 null */
function order_sync_dt($v)
{
    if ($v === null || $v === '' || $v === false) return null;
    if (is_numeric($v)) {
        $n = (float)$v;
        if ($n <= 0) return null;
        if ($n > 100000000000) $n = $n / 1000;
        return date('Y-m-d H:i:s', (int)$n);
    }
    $t = strtotime((string)$v);
    return $t ? date('Y-m-d H:i:s', $t) : null;
}

function order_sync_date_of($dt, $fallback = '')
{
    if ($dt && preg_match('/^(\d{4}-\d{2}-\d{2})/', (string)$dt, $m)) return $m[1];
    $f = (string)$fallback;
    return preg_match('/^\d{4}-\d{2}-\d{2}$/', $f) ? $f : today_d();
}

/* ---------------- 字段提取与入库 ---------------- */

function order_sync_extract_order($item)
{
    $base = isset($item['orderBaseInfo']) && is_array($item['orderBaseInfo']) ? $item['orderBaseInfo'] : array();
    $pay = isset($item['payInfo']) && is_array($item['payInfo']) ? $item['payInfo'] : array();
    $user = isset($item['userInfo']) && is_array($item['userInfo']) ? $item['userInfo'] : array();
    $meal = isset($item['mealLog']) && is_array($item['mealLog']) ? $item['mealLog'] : array();
    $address = isset($base['addressDTO']) && is_array($base['addressDTO']) ? $base['addressDTO'] : array();

    $estimated = order_sync_dt(isset($base['estimatedTime']) ? $base['estimatedTime'] : null);
    $completed = order_sync_dt(isset($base['completedTime']) ? $base['completedTime'] : null);
    $bizDate = order_sync_date_of($estimated ? $estimated : $completed);

    $mealTime = order_sync_dt(isset($meal['mealTime']) ? $meal['mealTime'] : null);
    $platformStr = isset($base['platformStr']) ? str_limit((string)$base['platformStr'], 40) : '';
    $platform = order_sync_platform_code(isset($base['platform']) ? $base['platform'] : 0, $platformStr);
    $status = isset($base['status']) ? (int)$base['status'] : 0;
    $mealStatus = isset($meal['mealStatus']) ? (int)$meal['mealStatus'] : 0;
    $hasMeal = !empty($meal);
    $payMethod = order_sync_pay_method_from_pay($pay);
    if ($payMethod === '' && isset($base['payTypeStr']) && trim((string)$base['payTypeStr']) !== '') {
        $payMethod = trim((string)$base['payTypeStr']);
    }

    /* 外卖订单（如美团）base/user 的 phone 为 null，号码在 addressDTO.recipientPhone / privacyPhone */
    $phone = '';
    foreach (array(
        isset($base['phone']) ? $base['phone'] : null,
        isset($user['phone']) ? $user['phone'] : null,
        isset($address['recipientPhone']) ? $address['recipientPhone'] : null,
        isset($base['privacyPhone']) ? $base['privacyPhone'] : null
    ) as $v) {
        if ($v !== null && trim((string)$v) !== '' && trim((string)$v) !== 'null') {
            $phone = str_limit(trim((string)$v), 40);
            break;
        }
    }

    $userName = '';
    foreach (array(
        isset($base['userName']) ? $base['userName'] : null,
        isset($user['userName']) ? $user['userName'] : null,
        isset($address['recipientName']) ? $address['recipientName'] : null
    ) as $v) {
        if ($v !== null && trim((string)$v) !== '' && trim((string)$v) !== 'null') {
            $userName = str_limit(trim((string)$v), 60);
            break;
        }
    }

    return array(
        'order_id' => isset($base['orderId']) ? (string)$base['orderId'] : '',
        'shop_id' => isset($base['shopId']) ? (int)$base['shopId'] : 0,
        'brand_id' => isset($base['brandId']) ? (int)$base['brandId'] : (int)order_sync_config(false)['brand_id'],
        'platform' => $platform,
        'platform_str' => $platformStr,
        'channel' => order_sync_channel_code($platform, $platformStr, $payMethod),
        'pay_method' => $payMethod,
        'order_type' => isset($base['orderType']) ? (int)$base['orderType'] : 0,
        'status' => $status,
        'refunded' => $status === 99 ? 1 : 0,
        'day_sn' => isset($base['daySn']) && $base['daySn'] !== null ? (int)$base['daySn'] : null,
        'pick_up_no' => isset($base['pickUpNo']) ? str_limit((string)$base['pickUpNo'], 20) : '',
        'income' => order_sync_num(isset($base['income']) ? $base['income'] : (isset($pay['income']) ? $pay['income'] : 0)),
        'total_amount' => order_sync_num(isset($pay['totalAmount']) ? $pay['totalAmount'] : 0),
        'user_paid_amount' => order_sync_num(isset($pay['userPaidAmount']) ? $pay['userPaidAmount'] : 0),
        'discount_amount' => order_sync_num(isset($pay['discountAmount']) ? $pay['discountAmount'] : 0),
        'estimated_time' => $estimated,
        'completed_time' => $completed,
        'book' => !empty($base['book']) ? 1 : 0,
        'order_desc' => isset($base['desc']) ? str_limit((string)$base['desc'], 255) : '',
        'phone' => $phone,
        'user_name' => $userName,
        'desk_name' => isset($base['deskName']) ? str_limit((string)$base['deskName'], 40) : '',
        'decca_name' => isset($base['deccaName']) ? str_limit((string)$base['deccaName'], 40) : '',
        'meal_status' => $mealStatus,
        'meal_time' => $mealTime,
        'meal_operate' => isset($meal['operate']) ? str_limit((string)$meal['operate'], 80) : '',
        'meal_stage' => $hasMeal ? order_sync_meal_stage($mealStatus) : order_sync_meal_stage_from_order_status($status),
        'biz_date' => $bizDate,
        'has_meal' => $hasMeal,
        'meal' => $meal,
        'raw' => $item
    );
}

function order_sync_extract_meal($meal)
{
    $mealTime = order_sync_dt(isset($meal['mealTime']) ? $meal['mealTime'] : null);
    $predict = order_sync_dt(isset($meal['predictMealTime']) ? $meal['predictMealTime'] : null);
    return array(
        'id' => isset($meal['id']) ? (int)$meal['id'] : 0,
        'brand_id' => isset($meal['brandId']) ? (int)$meal['brandId'] : 0,
        'shop_id' => isset($meal['shopId']) ? (int)$meal['shopId'] : 0,
        'order_id' => isset($meal['orderId']) ? (string)$meal['orderId'] : '',
        'day_sn' => isset($meal['daySn']) && $meal['daySn'] !== null ? (int)$meal['daySn'] : null,
        'pick_up_no' => isset($meal['pickUpNo']) ? str_limit((string)$meal['pickUpNo'], 20) : '',
        'platform' => order_sync_platform_code(isset($meal['platform']) ? $meal['platform'] : 0),
        'meal_status' => isset($meal['mealStatus']) ? (int)$meal['mealStatus'] : 0,
        'delay_complete' => !empty($meal['delayComplete']) ? 1 : 0,
        'predict_meal_time' => $predict,
        'meal_time' => $mealTime,
        'operate' => isset($meal['operate']) ? str_limit((string)$meal['operate'], 80) : '',
        'meal_source' => isset($meal['mealSource']) ? str_limit((string)$meal['mealSource'], 80) : '',
        'biz_date' => order_sync_date_of($mealTime ? $mealTime : $predict),
        'raw' => $meal
    );
}

function order_sync_upsert_order($item, $isDetail = false)
{
    $o = order_sync_extract_order($item);
    if ($o['order_id'] === '') {
        return array('orderId' => '', 'new' => false, 'updated' => false, 'detailSynced' => false, 'queued' => 0);
    }

    $exists = false;
    $detailSynced = false;
    $st = db()->prepare('SELECT detail_synced_at FROM tastien_orders WHERE order_id = ?');
    $st->execute(array($o['order_id']));
    $row = $st->fetch();
    if ($row) {
        $exists = true;
        $detailSynced = !empty($row['detail_synced_at']);
    }

    $now = now_dt();
    $hasMeal = $o['has_meal'] ? 1 : 0;
    $isDetailFlag = $isDetail ? 1 : 0;

    $sql = 'INSERT INTO tastien_orders (order_id, shop_id, brand_id, platform, platform_str, channel, order_type, status, refunded, day_sn, pick_up_no, income, total_amount, user_paid_amount, discount_amount, estimated_time, completed_time, book, order_desc, phone, user_name, desk_name, decca_name, meal_status, meal_time, meal_operate, meal_stage, biz_date, raw_json, detail_synced_at, first_seen_at, synced_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE shop_id=VALUES(shop_id), brand_id=VALUES(brand_id), platform=VALUES(platform), platform_str=VALUES(platform_str), channel=IF(? <> \'\', ?, channel), order_type=VALUES(order_type), status=VALUES(status), refunded=VALUES(refunded), day_sn=VALUES(day_sn), pick_up_no=VALUES(pick_up_no), income=VALUES(income), total_amount=VALUES(total_amount), user_paid_amount=VALUES(user_paid_amount), discount_amount=VALUES(discount_amount), estimated_time=VALUES(estimated_time), completed_time=VALUES(completed_time), book=VALUES(book), order_desc=VALUES(order_desc), phone=IF(VALUES(phone) <> \'\', VALUES(phone), phone), user_name=IF(VALUES(user_name) <> \'\', VALUES(user_name), user_name), desk_name=VALUES(desk_name), decca_name=VALUES(decca_name), meal_status=IF(?=1, VALUES(meal_status), meal_status), meal_time=IF(?=1, VALUES(meal_time), meal_time), meal_operate=IF(?=1, VALUES(meal_operate), meal_operate), meal_stage=IF(?=1, VALUES(meal_stage), meal_stage), biz_date=VALUES(biz_date), raw_json=IF(detail_synced_at IS NULL OR ?=1, VALUES(raw_json), raw_json), detail_synced_at=IF(?=1, VALUES(detail_synced_at), detail_synced_at), synced_at=VALUES(synced_at)';

    $params = array(
        /* INSERT：32 个字段，顺序必须与列名严格一致 */
        $o['order_id'], $o['shop_id'], $o['brand_id'], $o['platform'], $o['platform_str'], $o['channel'], $o['order_type'], $o['status'], $o['refunded'],
        $o['day_sn'], $o['pick_up_no'], $o['income'], $o['total_amount'], $o['user_paid_amount'], $o['discount_amount'],
        $o['estimated_time'], $o['completed_time'], $o['book'], $o['order_desc'], $o['phone'], $o['user_name'],
        $o['desk_name'], $o['decca_name'], $o['meal_status'], $o['meal_time'], $o['meal_operate'], $o['meal_stage'], $o['biz_date'],
        json_encode($o['raw'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        $isDetail ? $now : null, $now, $now,
        /* ON DUPLICATE KEY UPDATE：channel=IF(? <> '', ?, channel) */
        $o['pay_method'], $o['channel'],
        /* meal_status / meal_time / meal_operate / meal_stage 的 IF(?=1, ...) */
        $hasMeal, $hasMeal, $hasMeal, $hasMeal,
        /* raw_json / detail_synced_at 的 IF(?=1, ...) */
        $isDetailFlag, $isDetailFlag
    );
    db()->prepare($sql)->execute($params);

    /* 新订单进入播报队列（美团在线点 / 美团到店自取 / 小程序），按订单号去重 */
    if (!$exists) {
        try {
            if (function_exists('broadcast_enqueue_order')) {
                $o['first_seen_at'] = $now;
                broadcast_enqueue_order($o);
            }
        } catch (Throwable $e) {
            error_log('order broadcast enqueue failed: ' . $e->getMessage());
        }
    }

    $queued = 0;
    if ($o['has_meal'] && !empty($o['meal']['id'])) {
        $r = order_sync_upsert_meal_log($o['meal'], 'order_detail');
        $queued = $r['queued'];
    }

    return array(
        'orderId' => $o['order_id'],
        'new' => !$exists,
        'updated' => $exists,
        'detailSynced' => $detailSynced || $isDetail,
        'queued' => $queued
    );
}

function order_sync_upsert_meal_log($meal, $source = 'selectLogs')
{
    $m = order_sync_extract_meal($meal);
    if ($m['id'] <= 0) {
        return array('id' => 0, 'new' => false, 'changed' => false, 'queued' => 0);
    }

    $exists = false;
    $oldStatus = null;
    $st = db()->prepare('SELECT meal_status FROM tastien_meal_logs WHERE id = ?');
    $st->execute(array($m['id']));
    $row = $st->fetch();
    if ($row) {
        $exists = true;
        $oldStatus = (int)$row['meal_status'];
    }

    $now = now_dt();
    $sql = 'INSERT INTO tastien_meal_logs (id, brand_id, shop_id, order_id, day_sn, pick_up_no, platform, meal_status, delay_complete, predict_meal_time, meal_time, operate, meal_source, biz_date, raw_json, first_seen_at, synced_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE brand_id=VALUES(brand_id), shop_id=VALUES(shop_id), order_id=VALUES(order_id), day_sn=VALUES(day_sn), pick_up_no=VALUES(pick_up_no), platform=VALUES(platform), meal_status=VALUES(meal_status), delay_complete=VALUES(delay_complete), predict_meal_time=VALUES(predict_meal_time), meal_time=VALUES(meal_time), operate=VALUES(operate), meal_source=VALUES(meal_source), biz_date=VALUES(biz_date), raw_json=VALUES(raw_json), synced_at=VALUES(synced_at)';
    db()->prepare($sql)->execute(array(
        $m['id'], $m['brand_id'], $m['shop_id'], $m['order_id'], $m['day_sn'], $m['pick_up_no'], $m['platform'],
        $m['meal_status'], $m['delay_complete'], $m['predict_meal_time'], $m['meal_time'], $m['operate'],
        $m['meal_source'], $m['biz_date'], json_encode($m['raw'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        $now, $now
    ));

    $changed = $exists && $oldStatus !== (int)$m['meal_status'];
    $queued = 0;
    /* 出餐播报统一入口：新出餐，或状态变为已出餐 / 被动出餐时写入新播报队列。
     * 首次全量同步的历史出餐用 meal_time 新鲜度拦截，避免集中补播。 */
    if ((!$exists || $changed) && function_exists('broadcast_enqueue_meal')) {
        $status = (int)$m['meal_status'];
        if (($status === 2 || $status === 4) && broadcast_meal_is_fresh($m)) {
            try {
                if (broadcast_enqueue_meal($m) === 'inserted') $queued = 1;
            } catch (Throwable $e) {
                error_log('meal broadcast enqueue failed: ' . $e->getMessage());
            }
        }
    }

    return array('id' => $m['id'], 'new' => !$exists, 'changed' => $changed, 'queued' => $queued);
}

/* ---------------- 同步任务 ---------------- */

function order_sync_fetch_orders($force = false)
{
    $started = microtime(true);
    $cfg = order_sync_config(false);
    $stat = array('fetched' => 0, 'inserted' => 0, 'updated' => 0, 'queued' => 0, 'details' => 0, 'errors' => array());
    $detailIds = array();

    $days = max(1, min(7, (int)$cfg['order_lookback_days']));
    $dates = array();
    for ($i = 0; $i < $days; $i++) $dates[] = date('Y-m-d', strtotime('-' . $i . ' day'));

    foreach ($dates as $date) {
        $startMs = strtotime($date . ' 00:00:00') * 1000;
        $endMs = strtotime($date . ' 23:59:59') * 1000 + 999;
        for ($page = 1; $page <= (int)$cfg['order_pages']; $page++) {
            $body = array(
                'firstQueryType' => 7,
                'brandId' => (int)$cfg['brand_id'],
                'pageNum' => $page,
                'pageSize' => (int)$cfg['order_page_size'],
                'platform' => 11,
                'orderQueryParams' => array('startTime' => $startMs, 'endTime' => $endMs)
            );
            try {
                $result = order_sync_api_call('/api/app/order/page/v3', $body);
            } catch (Throwable $e) {
                $stat['errors'][] = $date . ' 第' . $page . '页：' . $e->getMessage();
                break;
            }
            $rows = isset($result['result']) && is_array($result['result']) ? $result['result'] : array();
            $total = isset($result['total']) ? (int)$result['total'] : count($rows);
            foreach ($rows as $item) {
                $stat['fetched']++;
                try {
                    $r = order_sync_upsert_order($item, false);
                    if ($r['new']) $stat['inserted']++; else $stat['updated']++;
                    $stat['queued'] += $r['queued'];
                    if (!$r['detailSynced']) $detailIds[$r['orderId']] = true;
                } catch (Throwable $e) {
                    $stat['errors'][] = '订单入库失败：' . $e->getMessage();
                }
            }
            if (count($rows) < (int)$cfg['order_page_size'] || $page * (int)$cfg['order_page_size'] >= $total) break;
        }
    }

    /* 进行中的订单：即使跨日期也补拉一次，避免状态变化遗漏 */
    for ($page = 1; $page <= (int)$cfg['order_pages']; $page++) {
        $body = array(
            'firstQueryType' => 1,
            'secondQueryType' => 1,
            'brandId' => (int)$cfg['brand_id'],
            'pageNum' => $page,
            'pageSize' => (int)$cfg['order_page_size'],
            'platform' => 11
        );
        try {
            $result = order_sync_api_call('/api/app/order/page/v3', $body);
        } catch (Throwable $e) {
            $stat['errors'][] = '进行中订单第' . $page . '页：' . $e->getMessage();
            break;
        }
        $rows = isset($result['result']) && is_array($result['result']) ? $result['result'] : array();
        $total = isset($result['total']) ? (int)$result['total'] : count($rows);
        foreach ($rows as $item) {
            $stat['fetched']++;
            try {
                $r = order_sync_upsert_order($item, false);
                if ($r['new']) $stat['inserted']++; else $stat['updated']++;
                $stat['queued'] += $r['queued'];
                if (!$r['detailSynced']) $detailIds[$r['orderId']] = true;
            } catch (Throwable $e) {
                $stat['errors'][] = '进行中订单入库失败：' . $e->getMessage();
            }
        }
        if (count($rows) < (int)$cfg['order_page_size'] || $page * (int)$cfg['order_page_size'] >= $total) break;
    }

    /* 详情补全：每次最多 20 单，避免一次同步耗时过长 */
    $limit = 20;
    $done = 0;
    foreach (array_keys($detailIds) as $orderId) {
        if ($orderId === '' || $done >= $limit) break;
        $done++;
        try {
            $detail = order_sync_api_call('/api/app/order/detail', array('orderId' => $orderId, 'platform' => 11));
            if (is_array($detail) && !empty($detail['orderBaseInfo'])) {
                $r = order_sync_upsert_order($detail, true);
                $stat['details']++;
                $stat['queued'] += $r['queued'];
            }
        } catch (Throwable $e) {
            $stat['errors'][] = '订单详情 ' . $orderId . '：' . $e->getMessage();
        }
    }

    $errText = implode('；', array_slice($stat['errors'], 0, 5));
    order_sync_state_finish('order', empty($stat['errors']) || $stat['fetched'] > 0, $stat, $errText, $started);
    return $stat;
}

function order_sync_fetch_meals($force = false)
{
    $started = microtime(true);
    $cfg = order_sync_config(false);
    $stat = array('fetched' => 0, 'inserted' => 0, 'updated' => 0, 'queued' => 0, 'errors' => array());

    for ($page = 1; $page <= (int)$cfg['meal_pages']; $page++) {
        $body = array(
            'shopId' => (int)$cfg['shop_id'],
            'brandId' => (int)$cfg['brand_id'],
            'pageNum' => $page,
            'pageSize' => (int)$cfg['meal_page_size']
        );
        try {
            $result = order_sync_api_call('/api/orderMeal/selectLogs', $body);
        } catch (Throwable $e) {
            $stat['errors'][] = '出餐记录第' . $page . '页：' . $e->getMessage();
            break;
        }
        $rows = isset($result['result']) && is_array($result['result']) ? $result['result'] : array();
        foreach ($rows as $meal) {
            $stat['fetched']++;
            try {
                $r = order_sync_upsert_meal_log($meal, 'selectLogs');
                if ($r['new']) $stat['inserted']++;
                elseif ($r['changed']) $stat['updated']++;
                $stat['queued'] += $r['queued'];
            } catch (Throwable $e) {
                $stat['errors'][] = '出餐记录入库失败：' . $e->getMessage();
            }
        }
        if (count($rows) < (int)$cfg['meal_page_size']) break;
    }

    $errText = implode('；', array_slice($stat['errors'], 0, 5));
    order_sync_state_finish('meal', empty($stat['errors']) || $stat['fetched'] > 0, $stat, $errText, $started);
    return $stat;
}

function order_sync_state_start($task)
{
    if (!order_sync_tables_ready()) return;
    try {
        $st = db()->prepare('INSERT INTO tastien_sync_state (task, last_started_at, last_finished_at, last_success_at, last_error, last_duration_ms, last_fetched, last_inserted, last_updated, last_queued) VALUES (?,?,NULL,NULL,\'\',0,0,0,0,0) ON DUPLICATE KEY UPDATE last_started_at=VALUES(last_started_at)');
        $st->execute(array($task, now_dt()));
    } catch (Throwable $e) {
        error_log('order_sync state start failed: ' . $e->getMessage());
    }
}

function order_sync_state_finish($task, $ok, $stat, $error, $startedAt)
{
    if (!order_sync_tables_ready()) return;
    $duration = (int)round((microtime(true) - $startedAt) * 1000);
    $error = str_limit((string)$error, 500);
    try {
        $st = db()->prepare('INSERT INTO tastien_sync_state (task, last_started_at, last_finished_at, last_success_at, last_error, last_duration_ms, last_fetched, last_inserted, last_updated, last_queued) VALUES (?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE last_finished_at=VALUES(last_finished_at), last_success_at=VALUES(last_success_at), last_error=VALUES(last_error), last_duration_ms=VALUES(last_duration_ms), last_fetched=VALUES(last_fetched), last_inserted=VALUES(last_inserted), last_updated=VALUES(last_updated), last_queued=VALUES(last_queued)');
        $st->execute(array(
            $task,
            date('Y-m-d H:i:s', (int)$startedAt),
            now_dt(),
            $ok ? now_dt() : null,
            $error,
            $duration,
            (int)$stat['fetched'],
            (int)$stat['inserted'],
            (int)$stat['updated'],
            (int)$stat['queued']
        ));
    } catch (Throwable $e) {
        error_log('order_sync state finish failed: ' . $e->getMessage());
    }
    order_sync_log_write($task, $ok, $stat, $error, $duration);
}

function order_sync_log_write($task, $ok, $stat, $message, $duration)
{
    if (!order_sync_tables_ready()) return;
    try {
        $st = db()->prepare('INSERT INTO tastien_sync_logs (task, ok, fetched, inserted, updated, queued, duration_ms, message, created_at) VALUES (?,?,?,?,?,?,?,?,?)');
        $st->execute(array(
            $task,
            $ok ? 1 : 0,
            (int)$stat['fetched'],
            (int)$stat['inserted'],
            (int)$stat['updated'],
            (int)$stat['queued'],
            (int)$duration,
            str_limit((string)$message, 500),
            now_dt()
        ));
        if (mt_rand(1, 20) === 1) {
            db()->exec("DELETE FROM tastien_sync_logs WHERE created_at < DATE_SUB(NOW(), INTERVAL 14 DAY)");
        }
    } catch (Throwable $e) {
        error_log('order_sync log write failed: ' . $e->getMessage());
    }
}

function order_sync_state_all()
{
    if (!order_sync_tables_ready()) return array();
    try {
        return db()->query('SELECT * FROM tastien_sync_state ORDER BY task')->fetchAll();
    } catch (Throwable $e) {
        return array();
    }
}

function order_sync_due($task, $cfg = null)
{
    if ($cfg === null) $cfg = order_sync_config(false);
    $interval = $task === 'meal' ? (int)$cfg['meal_interval_sec'] : (int)$cfg['order_interval_sec'];
    $interval = max(5, $interval);
    $state = null;
    if (order_sync_tables_ready()) {
        try {
            $st = db()->prepare('SELECT last_started_at FROM tastien_sync_state WHERE task = ?');
            $st->execute(array($task));
            $state = $st->fetch();
        } catch (Throwable $e) {
            $state = null;
        }
    }
    if (!$state || empty($state['last_started_at'])) return true;
    $last = strtotime($state['last_started_at']);
    if (!$last) return true;
    return (time() - $last) >= $interval;
}

/* ---------------- 锁与入口 Token ---------------- */

function order_sync_acquire_lock($name)
{
    $file = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'store_order_sync_' . md5(APP_ROOT) . '_' . preg_replace('/[^a-z0-9_]/i', '', $name) . '.lock';
    $fh = @fopen($file, 'c');
    if (!$fh) return null;
    if (!flock($fh, LOCK_EX | LOCK_NB)) {
        fclose($fh);
        return false;
    }
    return $fh;
}

function order_sync_release_lock($fh)
{
    if (is_resource($fh)) {
        flock($fh, LOCK_UN);
        fclose($fh);
    }
}

function order_sync_entry_token()
{
    try {
        $cfg = app_config();
    } catch (Throwable $e) {
        return '';
    }
    $app = isset($cfg['app']) && is_array($cfg['app']) ? $cfg['app'] : array();
    $token = isset($app['sync_token']) ? trim((string)$app['sync_token']) : '';
    if ($token === '' && isset($app['cron_token'])) $token = trim((string)$app['cron_token']);
    return $token;
}

/**
 * 执行一次同步。$force=true 时忽略“是否启用”和间隔。
 * $tasks 可传 array('order')、array('meal') 或 array('order','meal')。
 */
function order_sync_tick($force = false, $tasks = array('meal', 'order'))
{
    $out = array('ok' => true, 'time' => now_dt(), 'tasks' => array());
    if (!order_sync_tables_ready()) {
        return array('ok' => false, 'time' => now_dt(), 'error' => 'SYNC_TABLE_MISSING', 'tasks' => array());
    }
    if (!order_sync_columns_ready()) {
        return array('ok' => false, 'time' => now_dt(), 'error' => 'SYNC_COLUMN_MISSING', 'tasks' => array());
    }
    $cfg = order_sync_config(false);
    if (!$cfg['enabled'] && !$force) {
        return array('ok' => true, 'skipped' => true, 'reason' => '同步未启用', 'tasks' => array());
    }

    $lock = order_sync_acquire_lock('tick');
    if ($lock === false) {
        return array('ok' => true, 'skipped' => true, 'reason' => '上一次同步仍在执行', 'tasks' => array());
    }

    try {
        foreach ($tasks as $task) {
            if ($task !== 'order' && $task !== 'meal') continue;
            if (!$force && !order_sync_due($task, $cfg)) {
                $out['tasks'][$task] = array('skipped' => true, 'reason' => '未到间隔');
                continue;
            }
            order_sync_state_start($task);
            try {
                $out['tasks'][$task] = $task === 'order' ? order_sync_fetch_orders($force) : order_sync_fetch_meals($force);
            } catch (Throwable $e) {
                $stat = array('fetched' => 0, 'inserted' => 0, 'updated' => 0, 'queued' => 0, 'errors' => array($e->getMessage()));
                order_sync_state_finish($task, false, $stat, $e->getMessage(), microtime(true));
                $out['ok'] = false;
                $out['tasks'][$task] = $stat;
            }
        }
    } finally {
        order_sync_release_lock($lock);
    }

    return $out;
}

/* 供后台展示：队列表按状态统计 */
function order_sync_queue_counts()
{
    $counts = array('pending' => 0, 'processing' => 0, 'done' => 0, 'failed' => 0);
    if (!order_sync_tables_ready()) return $counts;
    try {
        $rows = db()->query('SELECT status, COUNT(*) AS n FROM tastien_broadcast_queue GROUP BY status')->fetchAll();
        foreach ($rows as $r) {
            $k = (string)$r['status'];
            if (isset($counts[$k])) $counts[$k] = (int)$r['n'];
        }
    } catch (Throwable $e) {
        /* 忽略 */
    }
    return $counts;
}

