<?php
/* ops_sync.php — 塔塔运营通（com.tastien.helper）只读同步
 *
 * 目标：
 *   1) 待办提醒：拉取未完成自查任务、未完成整改、个人待办、今日整改、效期预警、消息卡、通知公告；
 *   2) 诊断周报：拉取门店当前诊断周期（评分 / 等级 / 周期），按周留档；
 *   3) 去重：业务主键 upsert；源端不再返回的提醒标记为「已处理」；
 *   4) 逾期：优先使用源端 hasExpired/status，缺失时按截止时间计算，并记录逾期天数；
 *   5) 安全：只读接口白名单；账号密码可后台配置（AES-256-GCM 加密存库），环境变量存在时优先；日志不写 token / 手机号。
 *
 * 配置优先级：环境变量 > 后台「运营通配置」数据库 > config.php 的 app.opsSync > 默认值。
 *
 * 环境变量（服务器 / PHP-FPM / 计划任务中配置）：
 *   OPS_GZT_ACCOUNT       运营通登录手机号（设置后优先于后台配置）
 *   OPS_GZT_PASSWORD      运营通登录密码（设置后优先于后台配置）
 *   OPS_GZT_TOKEN         可选：已有会话 token（设置后优先使用，失效自动回退密码登录）
 *   OPS_GZT_BASE          默认 https://gzt.tastientech.com
 *   OPS_GZT_SHOP_ID       可选：门店编码，默认从登录用户信息自动识别
 *   OPS_SYNC_ENABLED      1/0，默认 1
 *   OPS_SYNC_INTERVAL_SEC 默认 900（15 分钟）
 *   OPS_SYNC_RETRY        默认 2
 *   OPS_SYNC_TIMEOUT      默认 20
 */

function ops_env_lookup($key)
{
    $v = getenv($key);
    if ($v === false || $v === null || $v === '') {
        if (isset($_SERVER[$key]) && $_SERVER[$key] !== '') {
            $v = $_SERVER[$key];
        } else {
            return null;
        }
    }
    return (string)$v;
}

function ops_env($key, $default = '')
{
    $v = ops_env_lookup($key);
    return $v === null ? $default : $v;
}

/* ---------------- 配置加密（AES-256-GCM） ---------------- */

function ops_sync_secret_file()
{
    $root = defined('APP_ROOT') ? APP_ROOT : dirname(__DIR__);
    return rtrim($root, '/\\') . '/config.ops-sync.php';
}

function ops_sync_secret($create = false)
{
    static $secret = null;
    if (is_array($secret)) return $secret;
    $file = ops_sync_secret_file();
    if (is_file($file)) {
        $loaded = @include $file;
        if (is_array($loaded) && !empty($loaded['key'])) {
            $secret = array('key' => (string)$loaded['key']);
            return $secret;
        }
    }
    if (!$create) return null;
    $key = base64_encode(random_bytes(32));
    $php = "<?php\n/* 运营通配置加密密钥，请勿泄露或提交到代码库。 */\nreturn array('key' => " . var_export($key, true) . ");\n";
    if (@file_put_contents($file, $php, LOCK_EX) === false) {
        throw new ApiException('无法写入配置密钥文件，请检查 web 目录写权限', 'OPS_CONFIG_KEY_WRITE_FAILED', 500);
    }
    @chmod($file, 0600);
    $secret = array('key' => $key);
    return $secret;
}

function ops_sync_crypto_key($create = false)
{
    $secret = ops_sync_secret($create);
    if (!$secret) return null;
    $raw = base64_decode((string)$secret['key'], true);
    if ($raw === false || strlen($raw) !== 32) return null;
    return $raw;
}

function ops_sync_encrypt($plain, $create = false)
{
    $plain = (string)$plain;
    if ($plain === '') return '';
    $key = ops_sync_crypto_key($create);
    if (!$key) throw new ApiException('运营通配置密钥不可用，无法加密保存', 'OPS_CONFIG_KEY_MISSING', 500);
    $iv = random_bytes(12);
    $tag = '';
    $cipher = openssl_encrypt($plain, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
    if ($cipher === false) throw new ApiException('运营通配置加密失败', 'OPS_CONFIG_ENCRYPT_FAILED', 500);
    return 'v1:' . base64_encode($iv . $tag . $cipher);
}

function ops_sync_decrypt($payload, $create = false)
{
    $payload = (string)$payload;
    if ($payload === '') return '';
    $key = ops_sync_crypto_key($create);
    if (!$key) return '';
    if (strpos($payload, 'v1:') !== 0) return '';
    $raw = base64_decode(substr($payload, 3), true);
    if ($raw === false || strlen($raw) < 29) return '';
    $iv = substr($raw, 0, 12);
    $tag = substr($raw, 12, 16);
    $cipher = substr($raw, 28);
    $plain = openssl_decrypt($cipher, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
    return $plain === false ? '' : (string)$plain;
}

function ops_sync_config_table_ready()
{
    static $ready = null;
    if ($ready !== null) return $ready;
    try {
        $ready = (bool)db()->query("SHOW TABLES LIKE 'ops_sync_config'")->fetchColumn();
    } catch (Throwable $e) {
        $ready = false;
    }
    return $ready;
}

function ops_sync_config_require_table()
{
    if (!ops_sync_config_table_ready()) {
        throw new ApiException('运营通配置文件尚未初始化，请先执行 migrations/20261207_ops_sync_config.sql', 'OPS_CONFIG_TABLE_MISSING', 503);
    }
}

function ops_sync_config_row()
{
    if (!ops_sync_config_table_ready()) return null;
    try {
        $row = db()->query('SELECT * FROM ops_sync_config WHERE id = 1')->fetch();
        return $row ? $row : null;
    } catch (Throwable $e) {
        return null;
    }
}

function ops_sync_db_credentials()
{
    $out = array('account' => '', 'password' => '');
    $row = ops_sync_config_row();
    if (!$row) return $out;
    $out['account'] = ops_sync_decrypt(isset($row['account_enc']) ? $row['account_enc'] : '');
    $out['password'] = ops_sync_decrypt(isset($row['password_enc']) ? $row['password_enc'] : '');
    return $out;
}

function ops_sync_config_reset()
{
    $GLOBALS['__ops_sync_config_reset'] = true;
}

function ops_sync_config()
{
    static $cfg = null;
    if (!empty($GLOBALS['__ops_sync_config_reset'])) {
        $cfg = null;
        $GLOBALS['__ops_sync_config_reset'] = false;
    }
    if ($cfg !== null) return $cfg;

    $cfg = array(
        'enabled' => true,
        'base_url' => 'https://gzt.tastientech.com',
        'account' => '',
        'password' => '',
        'token' => '',
        'shop_id' => '',
        'brand_id' => '105717',
        'role_type' => 'SHOP',
        'terminal_id' => 'store-staff-ops-sync',
        'interval_sec' => 900,
        'retry' => 2,
        'timeout' => 20,
        'page_size' => 100
    );
    $sources = array(
        'enabled' => 'default', 'base_url' => 'default', 'account' => 'none',
        'password' => 'none', 'token' => 'none', 'shop_id' => 'default',
        'brand_id' => 'default', 'role_type' => 'default', 'terminal_id' => 'default',
        'interval_sec' => 'default', 'retry' => 'default', 'timeout' => 'default'
    );
    $envFlags = array();

    /* 1. config.php 中的 app.opsSync（兼容旧部署） */
    try {
        $app = app_config();
        if (isset($app['app']['opsSync']) && is_array($app['app']['opsSync'])) {
            $override = $app['app']['opsSync'];
            foreach (array('enabled', 'base_url', 'shop_id', 'brand_id', 'role_type', 'terminal_id', 'interval_sec', 'retry', 'timeout', 'page_size') as $k) {
                if (array_key_exists($k, $override) && $override[$k] !== '') {
                    $cfg[$k] = $override[$k];
                    $sources[$k] = 'config';
                }
            }
        }
    } catch (Throwable $e) {
        /* 安装未完成时仍允许 CLI 报错，不在这里中断 */
    }

    /* 2. 后台「运营通配置」保存到数据库的值 */
    $dbAccount = '';
    $dbPassword = '';
    $row = ops_sync_config_row();
    if ($row) {
        $cfg['enabled'] = (bool)$row['enabled'];
        $sources['enabled'] = 'db';
        $cfg['interval_sec'] = max(60, min(86400, (int)$row['interval_sec']));
        $sources['interval_sec'] = 'db';
        $dbAccount = ops_sync_decrypt(isset($row['account_enc']) ? $row['account_enc'] : '');
        if ($dbAccount !== '') {
            $cfg['account'] = $dbAccount;
            $sources['account'] = 'db';
        }
        $dbPassword = ops_sync_decrypt(isset($row['password_enc']) ? $row['password_enc'] : '');
        if ($dbPassword !== '') {
            $cfg['password'] = $dbPassword;
            $sources['password'] = 'db';
        }
    }

    /* 3. 环境变量优先级最高 */
    $envMap = array(
        'enabled' => 'OPS_SYNC_ENABLED',
        'base_url' => 'OPS_GZT_BASE',
        'account' => 'OPS_GZT_ACCOUNT',
        'password' => 'OPS_GZT_PASSWORD',
        'token' => 'OPS_GZT_TOKEN',
        'shop_id' => 'OPS_GZT_SHOP_ID',
        'brand_id' => 'OPS_GZT_BRAND_ID',
        'role_type' => 'OPS_GZT_ROLE_TYPE',
        'terminal_id' => 'OPS_GZT_TERMINAL_ID',
        'interval_sec' => 'OPS_SYNC_INTERVAL_SEC',
        'retry' => 'OPS_SYNC_RETRY',
        'timeout' => 'OPS_SYNC_TIMEOUT'
    );
    foreach ($envMap as $key => $envKey) {
        $value = ops_env_lookup($envKey);
        if ($value === null) continue;
        if ($key === 'enabled') {
            $cfg[$key] = in_array(strtolower($value), array('1', 'true', 'yes', 'on'), true);
        } elseif ($key === 'interval_sec') {
            $cfg[$key] = max(60, min(86400, (int)$value));
        } elseif ($key === 'retry') {
            $cfg[$key] = max(0, min(10, (int)$value));
        } elseif ($key === 'timeout') {
            $cfg[$key] = max(5, min(120, (int)$value));
        } elseif ($key === 'base_url') {
            $cfg[$key] = rtrim($value, '/');
        } else {
            $cfg[$key] = (string)$value;
        }
        $sources[$key] = 'env';
        $envFlags[$key] = true;
    }

    $cfg['base_url'] = rtrim((string)$cfg['base_url'], '/');
    $cfg['interval_sec'] = max(60, min(86400, (int)$cfg['interval_sec']));
    $cfg['retry'] = max(0, (int)$cfg['retry']);
    $cfg['timeout'] = max(5, (int)$cfg['timeout']);
    $cfg['page_size'] = max(1, (int)$cfg['page_size']);

    $dbConfigured = ($dbAccount !== '' && $dbPassword !== '');
    if (!empty($envFlags['account']) || !empty($envFlags['password']) || !empty($envFlags['token'])) {
        $cfg['_credential_source'] = 'env';
    } elseif ($dbConfigured) {
        $cfg['_credential_source'] = 'db';
    } else {
        $cfg['_credential_source'] = 'none';
    }
    $cfg['_db_configured'] = $dbConfigured;
    $cfg['_env'] = $envFlags;
    $cfg['_sources'] = $sources;
    return $cfg;
}

function ops_sync_save_config($patch, $actor)
{
    ops_sync_config_require_table();
    $row = ops_sync_config_row();
    $account = $row ? ops_sync_decrypt(isset($row['account_enc']) ? $row['account_enc'] : '') : '';
    $password = $row ? ops_sync_decrypt(isset($row['password_enc']) ? $row['password_enc'] : '') : '';
    $enabled = $row ? (bool)$row['enabled'] : true;
    $interval = $row ? max(60, min(86400, (int)$row['interval_sec'])) : 900;
    $credentialChanged = false;

    if (array_key_exists('enabled', $patch)) $enabled = !empty($patch['enabled']);
    if (isset($patch['interval_sec']) && $patch['interval_sec'] !== '') {
        $interval = max(60, min(86400, (int)$patch['interval_sec']));
    }

    if (isset($patch['account'])) {
        $next = trim((string)$patch['account']);
        if ($next !== '') {
            if (!preg_match('/^1[3-9]\d{9}$/', $next)) {
                throw new ApiException('运营通账号应为 11 位手机号', 'OPS_ACCOUNT_INVALID', 422);
            }
            if ($next !== $account) {
                $account = $next;
                $credentialChanged = true;
            }
        }
    }
    if (isset($patch['password'])) {
        $next = (string)$patch['password'];
        if ($next !== '') {
            if (strlen($next) > 128) {
                throw new ApiException('运营通密码长度不能超过 128 位', 'OPS_PASSWORD_INVALID', 422);
            }
            $password = $next;
            $credentialChanged = true;
        }
    }

    $envAccount = ops_env_lookup('OPS_GZT_ACCOUNT') !== null;
    $envPassword = ops_env_lookup('OPS_GZT_PASSWORD') !== null;
    $envToken = ops_env_lookup('OPS_GZT_TOKEN') !== null;
    if (($account === '' || $password === '') && !($envAccount || $envPassword || $envToken)) {
        if ($account === '') throw new ApiException('请填写运营通账号', 'OPS_ACCOUNT_REQUIRED', 422);
        throw new ApiException('请填写运营通密码', 'OPS_PASSWORD_REQUIRED', 422);
    }

    $accountEnc = $account !== '' ? ops_sync_encrypt($account, true) : '';
    $passwordEnc = $password !== '' ? ops_sync_encrypt($password, true) : '';
    $st = db()->prepare('INSERT INTO ops_sync_config (id, enabled, interval_sec, account_enc, password_enc, updated_at, updated_by) VALUES (1, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), interval_sec = VALUES(interval_sec), account_enc = VALUES(account_enc), password_enc = VALUES(password_enc), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by)');
    $st->execute(array($enabled ? 1 : 0, $interval, $accountEnc, $passwordEnc, now_dt(), (string)$actor));
    ops_sync_config_reset();
    return $credentialChanged;
}


function ops_sync_tables_ready()
{
    static $ready = null;
    if ($ready !== null) return $ready;
    try {
        $rows = db()->query("SHOW TABLES LIKE 'ops\\_%'")->fetchAll(PDO::FETCH_COLUMN);
        $need = array('ops_reminders', 'ops_diagnostic_reports', 'ops_sync_state', 'ops_sync_logs');
        $ready = !array_diff($need, $rows);
    } catch (Throwable $e) {
        $ready = false;
    }
    return $ready;
}

function ops_sync_require_tables()
{
    if (!ops_sync_tables_ready()) {
        throw new ApiException('运营通同步表尚未创建，请先执行 migrations/20261207_ops_reminder_diagnostic.sql', 'OPS_TABLES_MISSING', 503);
    }
}

/* ---------------- 时间 / 文本 ---------------- */

function ops_iso_local($iso)
{
    $iso = trim((string)$iso);
    if ($iso === '') return null;
    try {
        $dt = new DateTime($iso);
        $dt->setTimezone(new DateTimeZone(date_default_timezone_get()));
        return $dt->format('Y-m-d H:i:s');
    } catch (Throwable $e) {
        $ts = strtotime($iso);
        return $ts ? date('Y-m-d H:i:s', $ts) : null;
    }
}

function ops_local_ts($local)
{
    if (!$local) return 0;
    $ts = strtotime($local);
    return $ts ? $ts : 0;
}

function ops_mask_account($account)
{
    $account = (string)$account;
    if ($account === '') return '';
    if (strlen($account) >= 7) return substr($account, 0, 3) . '****' . substr($account, -4);
    return substr($account, 0, 1) . '***';
}

function ops_status_label($status)
{
    static $map = array(
        'WAITING_CONFIRM_ARRIVE' => '执行确认中',
        'WAITING_START' => '待开始',
        'RUNNING' => '进行中',
        'AUDITING' => '待确认',
        'TRANSFER_AUDIT' => '转办审核中',
        'COMPLETED' => '已完成',
        'CANCELED' => '已作废',
        'AUDIT_EXPIRED' => '审核逾期',
        'EXPIRED' => '已逾期',
        'EXPIRED_RUNNING' => '逾期进行中',
        'EXPIRED_WAITING_COMPLETE' => '逾期待完成',
        'EXPIRED_COMPLETE' => '逾期已完成',
        'RECTIFICATION_OVERDUE' => '整改逾期',
        'AUDITED_OVERDUE' => '审核逾期',
        'OVERDUE' => '已逾期',
        'PENDING' => '待处理',
        'UNREAD' => '未读'
    );
    $status = strtoupper((string)$status);
    return isset($map[$status]) ? $map[$status] : ($status === '' ? '待处理' : $status);
}

function ops_cycle_label($cycle)
{
    static $map = array(
        'DAILY' => '每日',
        'WEEKLY' => '每周',
        'MONTHLY' => '每月',
        'QUARTERLY' => '每季度',
        'YEARLY' => '每年',
        'ONCE' => '一次性',
        'AT_ONCE' => '一次性'
    );
    $cycle = strtoupper((string)$cycle);
    return isset($map[$cycle]) ? $map[$cycle] : '待办';
}

function ops_level_label($level)
{
    static $map = array(
        'GREEN' => '绿灯 · 良好',
        'YELLOW' => '黄灯 · 需关注',
        'RED' => '红灯 · 预警',
        'BLUE' => '蓝灯'
    );
    $level = strtoupper((string)$level);
    return isset($map[$level]) ? $map[$level] : ($level === '' ? '未评级' : $level);
}

/* ---------------- HTTP ---------------- */

function ops_http_request($method, $url, $headers, $body, $timeout)
{
    $method = strtoupper($method);
    if ($body === null) {
        $payload = null;
    } elseif (is_array($body) && empty($body)) {
        $payload = '{}';
    } else {
        $payload = json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, $timeout);
        curl_setopt($ch, CURLOPT_TIMEOUT, $timeout);
        curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
        curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 2);
        curl_setopt($ch, CURLOPT_ENCODING, 'gzip');
        curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
        if ($payload !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, $payload);
        curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
        $raw = curl_exec($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        return array('status' => $status, 'raw' => (string)$raw, 'error' => $err);
    }

    $ctx = stream_context_create(array('http' => array(
        'method' => $method,
        'header' => implode("\r\n", $headers),
        'content' => $payload === null ? '' : $payload,
        'timeout' => $timeout,
        'ignore_errors' => true
    )));
    $raw = @file_get_contents($url, false, $ctx);
    $status = 0;
    if (isset($http_response_header) && is_array($http_response_header)) {
        foreach ($http_response_header as $line) {
            if (preg_match('#^HTTP/\S+\s+(\d{3})#', $line, $m)) $status = (int)$m[1];
        }
    }
    return array('status' => $status, 'raw' => (string)$raw, 'error' => $raw === false ? '请求失败' : '');
}

/** 运营通只读白名单：任何不在列表中的写接口都会被拒绝调用。 */
function ops_assert_readonly($method, $path)
{
    static $allow = array(
        'POST /cc-api/userlogin/teminalLogin',
        'POST /cc-api/user/app/info',
        'GET /tm-api/shop/uncompletedSelfTaskList/v2',
        'POST /tm-api/shop/uncompletedSelfTaskList',
        'POST /tm-api/shop/uncompletedIssueTaskList',
        'POST /tm-api/shop/task/person/waiting-list',
        'POST /om-api/shop-owner/task/today/rectification/list',
        'GET /om-api/announcement/v2/banner/query',
        'GET /om-api/announcement/v2/unread/num',
        'POST /om-api/shop/message-card/unread-list',
        'POST /om-api/shop/material/period/pageList',
        'GET /tm-api/shop/task/self/item-validity/today-remind-list',
        'GET /tm-api/shop/diagnostic/period/current',
        'GET /om-api/shop/diagnostic/period/current',
        'GET /tm-api/shop/task/home-page/self/todo-count'
    );
    $key = strtoupper($method) . ' ' . $path;
    if (!in_array($key, $allow, true)) {
        throw new ApiException('运营通同步只允许调用只读接口：' . $key, 'OPS_READONLY_BLOCKED', 500);
    }
}

function ops_http_json($cfg, $method, $path, $params, $body, $ctx, $allowRetry)
{
    ops_assert_readonly($method, $path);
    $url = $cfg['base_url'] . $path;
    if (!empty($params)) $url .= '?' . http_build_query($params);

    $headers = array(
        'platform: SHM_APP',
        'version: 3.3.1',
        'Role-type: ' . (isset($cfg['role_type']) ? $cfg['role_type'] : 'SHOP'),
        'Content-Type: application/json',
        'Accept: application/json',
        'Teminal-Id: ' . (isset($cfg['terminal_id']) ? $cfg['terminal_id'] : 'store-staff-ops-sync'),
        'Brand-Id: ' . (isset($cfg['brand_id']) ? $cfg['brand_id'] : '105717')
    );
    if ($ctx && !empty($ctx['token'])) {
        $headers[] = 'Authorization: ' . $ctx['token'];
        $headers[] = 'User-Token: ' . $ctx['token'];
    }

    $attempts = $allowRetry ? (1 + (int)$cfg['retry']) : 1;
    $last = null;
    for ($i = 0; $i < $attempts; $i++) {
        $res = ops_http_request($method, $url, $headers, $body, (int)$cfg['timeout']);
        $last = $res;
        if ($res['error'] !== '' || $res['status'] >= 500 || $res['status'] === 0) {
            if ($i + 1 < $attempts) usleep(600000 * ($i + 1));
            continue;
        }
        break;
    }

    if ($last['error'] !== '' && $last['raw'] === '') {
        throw new ApiException('运营通网络请求失败：' . $last['error'], 'OPS_NETWORK', 502);
    }
    $json = json_decode($last['raw'], true);
    if (!is_array($json)) {
        throw new ApiException('运营通返回格式异常（HTTP ' . $last['status'] . '）', 'OPS_BAD_RESPONSE', 502);
    }
    $code = isset($json['code']) ? (int)$json['code'] : (isset($json['status']) ? (int)$json['status'] : $last['status']);
    $msg = isset($json['msg']) ? $json['msg'] : (isset($json['message']) ? $json['message'] : '');
    if ($last['status'] >= 400 || ($code !== 0 && $code !== 200)) {
        $text = $msg !== '' ? $msg : ('HTTP ' . $last['status']);
        if ((int)$code === 403 || $last['status'] === 403) $text = '无权限：' . $text;
        throw new ApiException('运营通接口失败[' . $path . ']：' . $text, 'OPS_API_ERROR', 502);
    }
    if (array_key_exists('data', $json)) return $json['data'];
    if (array_key_exists('result', $json)) return $json['result'];
    return $json;
}

/* ---------------- 登录 / 门店上下文 ---------------- */

function ops_real_login($cfg)
{
    if ($cfg['account'] === '' || $cfg['password'] === '') {
        throw new ApiException('未配置运营通账号：请在后台「运营通配置」填写，或设置环境变量 OPS_GZT_ACCOUNT / OPS_GZT_PASSWORD', 'OPS_NO_CREDENTIALS', 503);
    }
    $body = array(
        'username' => $cfg['account'],
        'password' => hash('sha256', $cfg['password']),
        'loginManner' => 1,
        'checkCode' => '',
        'checkCodeKey' => '',
        'loginDeviceName' => 'StoreStaff Sync',
        'loginOs' => 2,
        'loginChannel' => 7
    );
    $json = ops_http_json($cfg, 'POST', '/cc-api/userlogin/teminalLogin', array(), $body, null, true);
    $token = is_array($json) && isset($json['token']) ? (string)$json['token'] : '';
    if ($token === '') {
        throw new ApiException('运营通登录失败：未返回 token（如提示验证码，请改设 OPS_GZT_TOKEN）', 'OPS_LOGIN_FAILED', 502);
    }
    $brandId = $cfg['brand_id'];
    if (isset($json['brandBaseInfoList'][0]['brandId'])) $brandId = (string)$json['brandBaseInfoList'][0]['brandId'];
    if (isset($json['brandId']) && $json['brandId']) $brandId = (string)$json['brandId'];
    return array('token' => $token, 'brand_id' => $brandId, 'user_id' => isset($json['userId']) ? $json['userId'] : 0);
}

function ops_context($cfg)
{
    $ctx = null;
    if ($cfg['token'] !== '') {
        $ctx = array('token' => $cfg['token'], 'brand_id' => $cfg['brand_id'], 'user_id' => 0);
    } else {
        $ctx = ops_real_login($cfg);
    }
    if (!empty($cfg['brand_id']) && empty($ctx['brand_id'])) $ctx['brand_id'] = $cfg['brand_id'];

    $shopId = (string)$cfg['shop_id'];
    try {
        $info = ops_http_json($cfg, 'POST', '/cc-api/user/app/info', array(), array(), $ctx, true);
        if (is_array($info) && isset($info['shopInfoList'][0]) && is_array($info['shopInfoList'][0])) {
            $shop = $info['shopInfoList'][0];
            if ($shopId === '') $shopId = isset($shop['shopId']) ? (string)$shop['shopId'] : (isset($shop['id']) ? (string)$shop['id'] : '');
            $ctx['shop_name'] = isset($shop['shopName']) ? (string)$shop['shopName'] : (isset($shop['name']) ? (string)$shop['name'] : '');
        }
    } catch (Throwable $e) {
        /* user/app/info 失败不阻断同步；优先使用显式配置的门店编码 */
        if ($shopId === '') throw new ApiException('无法识别运营通门店：' . $e->getMessage(), 'OPS_SHOP_UNKNOWN', 502);
    }
    if ($shopId === '') {
        throw new ApiException('无法识别运营通门店，请设置 OPS_GZT_SHOP_ID', 'OPS_SHOP_UNKNOWN', 503);
    }
    $ctx['shop_id'] = $shopId;
    return $ctx;
}

/* ---------------- 提醒入库 ---------------- */

function ops_list_items($data)
{
    if (is_array($data)) {
        if (isset($data['data']) && is_array($data['data'])) return $data['data'];
        if (isset($data['list']) && is_array($data['list'])) return $data['list'];
        if (isset($data['records']) && is_array($data['records'])) return $data['records'];
        if (isset($data['rows']) && is_array($data['rows'])) return $data['rows'];
        if (isset($data['items']) && is_array($data['items'])) return $data['items'];
        if (isset($data['selfTaskCenterDetailDtoList']) && is_array($data['selfTaskCenterDetailDtoList'])) return $data['selfTaskCenterDetailDtoList'];
        if (array_keys($data) === range(0, count($data) - 1)) return $data;
    }
    return array();
}

function ops_pick($item, $keys, $default = '')
{
    foreach ($keys as $k) {
        if (isset($item[$k]) && $item[$k] !== null && $item[$k] !== '') return $item[$k];
    }
    return $default;
}

function ops_build_reminder($item, $source, $category, $typeLabel, $shopId)
{
    if (!is_array($item)) return null;
    $id = (string)ops_pick($item, array('id', 'taskId', 'businessId', 'noticeId', 'messageId', 'productId'), '');
    $title = (string)ops_pick($item, array('taskName', 'taskTitle', 'title', 'productName', 'content', 'name'), '');
    if ($title === '' && $id === '') return null;
    if ($title === '') $title = $typeLabel;

    $deadline = ops_iso_local((string)ops_pick($item, array('expiredTime', 'allowExpiredTime', 'expirationDate', 'endTime', 'deadline', 'deadlineAt', 'reformLimit', 'planEndTime', 'deadlineTime', 'limitTime'), ''));
    $begin = ops_iso_local((string)ops_pick($item, array('beginTime', 'startTime', 'createTime', 'publishTime', 'planStartTime'), ''));
    $status = strtoupper((string)ops_pick($item, array('status', 'taskStatus'), ''));
    $expiredRaw = ops_pick($item, array('hasExpired', 'isExpired', 'overdue'), false);
    $hasExpired = is_bool($expiredRaw) ? $expiredRaw : in_array(strtolower((string)$expiredRaw), array('1', 'true', 'yes'), true);
    $now = time();
    $deadlineTs = ops_local_ts($deadline);
    $overdue = false;
    if (!in_array($status, array('COMPLETED', 'CANCELED', 'FINISHED'), true)) {
        if ($hasExpired || in_array($status, array('EXPIRED', 'EXPIRED_RUNNING', 'AUDIT_EXPIRED', 'EXPIRED_WAITING_COMPLETE', 'RECTIFICATION_OVERDUE', 'AUDITED_OVERDUE', 'OVERDUE'), true)) {
            $overdue = true;
        } elseif ($deadlineTs > 0 && $deadlineTs < $now) {
            $overdue = true;
        }
    }
    $overdueDays = 0;
    if ($overdue && $deadlineTs > 0 && $deadlineTs < $now) {
        $overdueDays = max(1, (int)ceil(($now - $deadlineTs) / 86400));
    }

    $detailKeys = array(
        'taskCycleType', 'taskKind', 'taskType', 'taskSubType', 'worksheetCount', 'finishWorksheetCount',
        'noFinishWorksheetCount', 'alarmLevel', 'taskDesc', 'businessType', 'sourceBusinessId', 'sourceSystemId',
        'actionKey', 'pendingItemCount', 'productName', 'productionDate', 'expirationDate', 'content',
        'publisher', 'noticeType', 'messageType', 'level'
    );
    $detail = array();
    foreach ($detailKeys as $k) {
        if (isset($item[$k]) && $item[$k] !== null && $item[$k] !== '' && !is_array($item[$k])) {
            $detail[$k] = $item[$k];
        }
    }
    if (isset($item['worksheetList']) && is_array($item['worksheetList'])) {
        $names = array();
        foreach (array_slice($item['worksheetList'], 0, 10) as $w) {
            if (is_array($w) && isset($w['worksheetName'])) $names[] = (string)$w['worksheetName'];
        }
        if ($names) $detail['worksheetNames'] = $names;
    }

    $jumpUrl = (string)ops_pick($item, array('jumpUrl', 'jump_url', 'url'), '');
    $actionKey = (string)ops_pick($item, array('actionKey', 'action_key'), '');
    if ($source === 'SELF_TASK') {
        $typeLabel = ops_cycle_label((string)ops_pick($item, array('taskCycleType'), ''));
        /* 自查任务源端不给 jumpUrl；按 APK linking 配置拼 App 深链：
         * om-fundation://taskdetail/{任务id}/{检查表id} */
        if ($jumpUrl === '' && $id !== '' && isset($item['worksheetList']) && is_array($item['worksheetList'])) {
            $worksheetId = 0;
            foreach ($item['worksheetList'] as $w) {
                if (is_array($w) && !empty($w['worksheetId'])) {
                    if (empty($w['isSubmit'])) { $worksheetId = (int)$w['worksheetId']; break; }
                    if ($worksheetId === 0) $worksheetId = (int)$w['worksheetId'];
                }
            }
            if ($worksheetId > 0) $jumpUrl = 'om-fundation://taskdetail/' . $id . '/' . $worksheetId;
        }
    } elseif ($source === 'MATERIAL_EXPIRY') {
        if ($status === '' || $status === '0') $status = 'PENDING';
    }

    /* 源端 web 相对路径转为 App 深链；任务类拿不到具体路径时回退到 App 首页。 */
    if ($jumpUrl !== '' && $jumpUrl[0] === '/') {
        $jumpUrl = 'om-fundation://' . ltrim($jumpUrl, '/');
    }
    if ($jumpUrl === '' && in_array($category, array('todo', 'rectify'), true)) {
        $jumpUrl = 'om-fundation://';
    }

    $key = strtolower($source) . ':' . ($id !== '' ? $id : md5($title . '|' . $deadline));

    return array(
        'business_key' => $key,
        'source' => $source,
        'category' => $category,
        'title' => str_limit($title, 250),
        'type_label' => str_limit($typeLabel, 60),
        'status' => str_limit($status, 40),
        'status_label' => str_limit(ops_status_label($status), 60),
        'deadline_at' => $deadline,
        'begin_at' => $begin,
        'overdue' => $overdue ? 1 : 0,
        'overdue_days' => $overdueDays,
        'shop_id' => (string)$shopId,
        'jump_url' => str_limit($jumpUrl, 500),
        'action_key' => str_limit($actionKey, 60),
        'detail_json' => $detail ? json_encode($detail, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null
    );
}

function ops_upsert_reminder($row)
{
    $now = now_dt();
    $st = db()->prepare('INSERT INTO ops_reminders (business_key, source, category, title, type_label, status, status_label, deadline_at, begin_at, overdue, overdue_days, shop_id, jump_url, action_key, detail_json, is_active, first_seen_at, last_seen_at, resolved_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,NULL,?) ON DUPLICATE KEY UPDATE source=VALUES(source), category=VALUES(category), title=VALUES(title), type_label=VALUES(type_label), status=VALUES(status), status_label=VALUES(status_label), deadline_at=VALUES(deadline_at), begin_at=VALUES(begin_at), overdue=VALUES(overdue), overdue_days=VALUES(overdue_days), shop_id=VALUES(shop_id), jump_url=VALUES(jump_url), action_key=VALUES(action_key), detail_json=VALUES(detail_json), is_active=1, last_seen_at=VALUES(last_seen_at), resolved_at=NULL, updated_at=VALUES(updated_at)');
    $st->execute(array(
        $row['business_key'], $row['source'], $row['category'], $row['title'], $row['type_label'],
        $row['status'], $row['status_label'], $row['deadline_at'], $row['begin_at'], $row['overdue'],
        $row['overdue_days'], $row['shop_id'], $row['jump_url'], $row['action_key'], $row['detail_json'],
        $now, $now, $now
    ));
}

function ops_resolve_missing($source, $seenKeys)
{
    $now = now_dt();
    $sql = 'UPDATE ops_reminders SET is_active = 0, resolved_at = ?, updated_at = ? WHERE source = ? AND is_active = 1';
    $args = array($now, $now, $source);
    if (!empty($seenKeys)) {
        $ph = implode(',', array_fill(0, count($seenKeys), '?'));
        $sql .= ' AND business_key NOT IN (' . $ph . ')';
        $args = array_merge($args, $seenKeys);
    }
    $st = db()->prepare($sql);
    $st->execute($args);
    return (int)$st->rowCount();
}

/* ---------------- 拉取 ---------------- */

function ops_pull_reminders($ctx, $cfg)
{
    $shop = (string)$ctx['shop_id'];
    $stat = array('fetched' => 0, 'upserted' => 0, 'resolved' => 0, 'sources' => array(), 'errors' => array(), 'noticeUnread' => 0);
    $jobs = array(
        array('source' => 'SELF_TASK', 'category' => 'todo', 'type' => '日常待办', 'method' => 'GET', 'path' => '/tm-api/shop/uncompletedSelfTaskList/v2', 'params' => array('shopId' => $shop, 'pageNo' => 1, 'pageSize' => $cfg['page_size']), 'body' => null),
        array('source' => 'ISSUE_TASK', 'category' => 'rectify', 'type' => '问题整改', 'method' => 'POST', 'path' => '/tm-api/shop/uncompletedIssueTaskList', 'params' => array(), 'body' => array('shopId' => $shop, 'pageNo' => 1, 'pageSize' => $cfg['page_size'])),
        array('source' => 'PERSON_TASK', 'category' => 'todo', 'type' => '个人待办', 'method' => 'POST', 'path' => '/tm-api/shop/task/person/waiting-list', 'params' => array(), 'body' => array('shopId' => $shop, 'pageNo' => 1, 'pageSize' => $cfg['page_size'])),
        array('source' => 'RECTIFY_TASK', 'category' => 'rectify', 'type' => '今日整改', 'method' => 'POST', 'path' => '/om-api/shop-owner/task/today/rectification/list', 'params' => array(), 'body' => array('shopId' => $shop, 'pageNo' => 1, 'pageSize' => $cfg['page_size'])),
        array('source' => 'MESSAGE_CARD', 'category' => 'alert', 'type' => '预警消息', 'method' => 'POST', 'path' => '/om-api/shop/message-card/unread-list', 'params' => array(), 'body' => array('shopId' => $shop)),
        array('source' => 'MATERIAL_EXPIRY', 'category' => 'alert', 'type' => '效期预警', 'method' => 'POST', 'path' => '/om-api/shop/material/period/pageList', 'params' => array(), 'body' => array('shopId' => $shop, 'pageNum' => 1, 'pageSize' => $cfg['page_size'])),
        array('source' => 'ANNOUNCEMENT', 'category' => 'notice', 'type' => '通知公告', 'method' => 'GET', 'path' => '/om-api/announcement/v2/banner/query', 'params' => array('shopId' => $shop, 'pageNum' => 1, 'pageSize' => 50), 'body' => null)
    );

    foreach ($jobs as $job) {
        try {
            $data = ops_http_json($cfg, $job['method'], $job['path'], $job['params'], $job['body'], $ctx, true);
            $items = ops_list_items($data);
            $keys = array();
            foreach ($items as $item) {
                $row = ops_build_reminder($item, $job['source'], $job['category'], $job['type'], $shop);
                if ($row === null) continue;
                ops_upsert_reminder($row);
                $keys[] = $row['business_key'];
                $stat['upserted']++;
            }
            $resolved = ops_resolve_missing($job['source'], $keys);
            $stat['fetched'] += count($items);
            $stat['resolved'] += $resolved;
            $stat['sources'][$job['source']] = array('items' => count($items), 'resolved' => $resolved);
        } catch (Throwable $e) {
            $stat['errors'][] = $job['source'] . '：' . $e->getMessage();
        }
    }

    try {
        $unread = ops_http_json($cfg, 'GET', '/om-api/announcement/v2/unread/num', array('shopId' => $shop), null, $ctx, true);
        if (is_array($unread) && isset($unread['unreadTotal'])) $stat['noticeUnread'] = (int)$unread['unreadTotal'];
    } catch (Throwable $e) {
        /* 未读公告数失败不影响主流程 */
    }
    return $stat;
}

function ops_pull_reports($ctx, $cfg)
{
    $shop = (string)$ctx['shop_id'];
    $stat = array('fetched' => 0, 'upserted' => 0, 'resolved' => 0, 'sources' => array(), 'errors' => array());
    $data = null;
    $firstError = '';
    try {
        $data = ops_http_json($cfg, 'GET', '/tm-api/shop/diagnostic/period/current', array('shopId' => $shop), null, $ctx, true);
    } catch (Throwable $e) {
        $firstError = $e->getMessage();
    }
    if (!is_array($data) || empty($data['cycleStart'])) {
        try {
            $alt = ops_http_json($cfg, 'GET', '/om-api/shop/diagnostic/period/current', array('shopId' => $shop), null, $ctx, true);
            if (is_array($alt) && !empty($alt['cycleStart'])) $data = $alt;
        } catch (Throwable $e2) {
            if ($firstError !== '') {
                $stat['errors'][] = 'DIAGNOSTIC：' . $firstError . ' / ' . $e2->getMessage();
                return $stat;
            }
        }
    }
    if (!is_array($data) || empty($data['cycleStart'])) {
        $stat['sources']['DIAGNOSTIC'] = array('items' => 0);
        return $stat;
    }
    $periodStart = date('Y-m-d', strtotime((string)$data['cycleStart']));
    $periodEnd = !empty($data['cycleEnd']) ? date('Y-m-d', strtotime((string)$data['cycleEnd'])) : $periodStart;
    $level = isset($data['level']) ? (string)$data['level'] : '';
    $score = isset($data['score']) && $data['score'] !== '' ? (float)$data['score'] : null;
    $key = 'diag:' . $shop . ':' . $periodStart;
    $whitelist = array('id', 'score', 'level', 'cycleStart', 'cycleEnd');
    $report = array();
    foreach ($whitelist as $k) {
        if (isset($data[$k])) $report[$k] = $data[$k];
    }
    foreach (array('items', 'dimensions', 'indicators', 'conclusion', 'summary', 'suggestions') as $k) {
        if (isset($data[$k]) && (is_array($data[$k]) || is_string($data[$k]))) $report[$k] = $data[$k];
    }
    $now = now_dt();
    $st = db()->prepare('INSERT INTO ops_diagnostic_reports (business_key, shop_id, period_start, period_end, score, level, level_label, report_json, first_seen_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE period_end=VALUES(period_end), score=VALUES(score), level=VALUES(level), level_label=VALUES(level_label), report_json=VALUES(report_json), updated_at=VALUES(updated_at)');
    $st->execute(array($key, $shop, $periodStart, $periodEnd, $score, $level, ops_level_label($level), json_encode($report, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $now, $now));
    $stat['fetched'] = 1;
    $stat['upserted'] = 1;
    $stat['sources']['DIAGNOSTIC'] = array('items' => 1, 'period' => $periodStart . '~' . $periodEnd);
    return $stat;
}

/* ---------------- 同步状态 / 日志 ---------------- */

function ops_sync_state_get($task)
{
    $st = db()->prepare('SELECT * FROM ops_sync_state WHERE task = ?');
    $st->execute(array($task));
    $row = $st->fetch();
    return $row ? $row : null;
}

function ops_sync_state_all()
{
    return db()->query('SELECT * FROM ops_sync_state ORDER BY task')->fetchAll();
}

function ops_sync_state_start($task)
{
    $st = db()->prepare('INSERT INTO ops_sync_state (task, last_started_at) VALUES (?,?) ON DUPLICATE KEY UPDATE last_started_at=VALUES(last_started_at)');
    $st->execute(array($task, now_dt()));
}

function ops_sync_state_finish($task, $ok, $stat, $error, $startedAt, $durationMs)
{
    $now = now_dt();
    $detail = json_encode($stat, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $st = db()->prepare('INSERT INTO ops_sync_state (task, last_started_at, last_finished_at, last_success_at, last_error, last_duration_ms, last_fetched, last_upserted, last_resolved, last_detail) VALUES (?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE last_finished_at=VALUES(last_finished_at), last_success_at=IF(VALUES(last_success_at) IS NULL, last_success_at, VALUES(last_success_at)), last_error=VALUES(last_error), last_duration_ms=VALUES(last_duration_ms), last_fetched=VALUES(last_fetched), last_upserted=VALUES(last_upserted), last_resolved=VALUES(last_resolved), last_detail=VALUES(last_detail)');
    $st->execute(array(
        $task, $startedAt, $now, $ok ? $now : null, str_limit((string)$error, 2000), (int)$durationMs,
        isset($stat['fetched']) ? (int)$stat['fetched'] : 0,
        isset($stat['upserted']) ? (int)$stat['upserted'] : 0,
        isset($stat['resolved']) ? (int)$stat['resolved'] : 0,
        $detail
    ));
}

function ops_sync_log_write($task, $ok, $stat, $message, $durationMs)
{
    try {
        $detail = json_encode($stat, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $st = db()->prepare('INSERT INTO ops_sync_logs (task, ok, message, detail, duration_ms, created_at) VALUES (?,?,?,?,?,?)');
        $st->execute(array($task, $ok ? 1 : 0, str_limit((string)$message, 500), $detail, (int)$durationMs, now_dt()));
    } catch (Throwable $e) {
        error_log('ops_sync_log_write failed: ' . $e->getMessage());
    }
}

function ops_sync_logs($limit = 100)
{
    $limit = max(1, min(500, (int)$limit));
    return db()->query('SELECT id, task, ok, message, detail, duration_ms, created_at FROM ops_sync_logs ORDER BY id DESC LIMIT ' . $limit)->fetchAll();
}

function ops_sync_state_out($row)
{
    $detail = isset($row['last_detail']) ? json_decode((string)$row['last_detail'], true) : null;
    return array(
        'task' => $row['task'],
        'lastStartedAt' => $row['last_started_at'],
        'lastFinishedAt' => $row['last_finished_at'],
        'lastSuccessAt' => $row['last_success_at'],
        'lastError' => $row['last_error'],
        'durationMs' => (int)$row['last_duration_ms'],
        'fetched' => (int)$row['last_fetched'],
        'upserted' => (int)$row['last_upserted'],
        'resolved' => (int)$row['last_resolved'],
        'detail' => is_array($detail) ? $detail : null
    );
}

function ops_sync_public_config($full = true)
{
    $cfg = ops_sync_config();
    $row = ops_sync_config_row();
    $db = ops_sync_db_credentials();
    $env = isset($cfg['_env']) ? $cfg['_env'] : array();
    $sources = isset($cfg['_sources']) ? $cfg['_sources'] : array();
    $out = array(
        'enabled' => (bool)$cfg['enabled'],
        'baseUrl' => $cfg['base_url'],
        'account' => ops_mask_account($cfg['account']),
        'configured' => ($cfg['account'] !== '' && $cfg['password'] !== '') || $cfg['token'] !== '',
        'shopId' => (string)$cfg['shop_id'],
        'intervalSec' => (int)$cfg['interval_sec'],
        'retry' => (int)$cfg['retry'],
        'readonly' => true,
        'tablesReady' => ops_sync_tables_ready(),
        'configReady' => ops_sync_config_table_ready(),
        'credentialSource' => (string)$cfg['_credential_source'],
        'dbConfigured' => (bool)$cfg['_db_configured'],
        'dbAccountMasked' => ops_mask_account($db['account']),
        'hasAccount' => $cfg['account'] !== '',
        'hasPassword' => $cfg['password'] !== '',
        'envOverrides' => array(
            'account' => !empty($env['account']),
            'password' => !empty($env['password']),
            'token' => !empty($env['token']),
            'enabled' => !empty($env['enabled']),
            'intervalSec' => !empty($env['interval_sec']),
            'baseUrl' => !empty($env['base_url']),
            'shopId' => !empty($env['shop_id'])
        ),
        'sources' => array(
            'enabled' => isset($sources['enabled']) ? $sources['enabled'] : 'default',
            'intervalSec' => isset($sources['interval_sec']) ? $sources['interval_sec'] : 'default',
            'account' => isset($sources['account']) ? $sources['account'] : 'none',
            'password' => isset($sources['password']) ? $sources['password'] : 'none',
            'baseUrl' => isset($sources['base_url']) ? $sources['base_url'] : 'default',
            'shopId' => isset($sources['shop_id']) ? $sources['shop_id'] : 'default'
        ),
        'updatedAt' => $row && !empty($row['updated_at']) ? iso($row['updated_at']) : '',
        'updatedBy' => $row ? (string)$row['updated_by'] : '',
        'lastVerifyAt' => $row && !empty($row['last_verify_at']) ? iso($row['last_verify_at']) : '',
        'lastVerifyOk' => $row && !empty($row['last_verify_at']) ? ((int)$row['last_verify_ok'] === 1) : null,
        'lastVerifyMessage' => $row ? (string)$row['last_verify_message'] : ''
    );
    if (!$full) {
        return array(
            'enabled' => $out['enabled'],
            'baseUrl' => $out['baseUrl'],
            'configured' => $out['configured'],
            'shopId' => $out['shopId'],
            'intervalSec' => $out['intervalSec'],
            'tablesReady' => $out['tablesReady'],
            'configReady' => $out['configReady']
        );
    }
    return $out;
}

/* ---------------- 计划任务入口 ---------------- */

function ops_sync_tick($force = false)
{
    $cfg = ops_sync_config();
    if (!$cfg['enabled'] && !$force) {
        return array('ok' => true, 'skipped' => true, 'reason' => 'disabled');
    }
    if (!ops_sync_tables_ready()) {
        if (!$force) return array('ok' => true, 'skipped' => true, 'reason' => 'tables_missing');
        ops_sync_require_tables();
    }

    $lock = 0;
    try {
        $lock = (int)db()->query("SELECT GET_LOCK('store_staff_ops_sync', 0)")->fetchColumn();
    } catch (Throwable $e) {
        $lock = 1;
    }
    if ($lock !== 1) {
        return array('ok' => true, 'skipped' => true, 'reason' => 'locked');
    }

    $out = array('ok' => true, 'time' => now_dt(), 'tasks' => array());
    $ctx = null;
    try {
        foreach (array('reminders', 'reports') as $task) {
            $state = ops_sync_state_get($task);
            $interval = $task === 'reports' ? max(3600, (int)$cfg['interval_sec'] * 4) : (int)$cfg['interval_sec'];
            if (!$force && $state && !empty($state['last_started_at'])) {
                $last = strtotime($state['last_started_at']);
                if ($last && $last > time() - $interval) {
                    $out['tasks'][$task] = array('skipped' => true, 'reason' => 'not_due');
                    continue;
                }
            }

            $startedAt = now_dt();
            $t0 = microtime(true);
            ops_sync_state_start($task);
            try {
                if ($ctx === null) $ctx = ops_context($cfg);
                $stat = $task === 'reminders' ? ops_pull_reminders($ctx, $cfg) : ops_pull_reports($ctx, $cfg);
                $errors = isset($stat['errors']) ? $stat['errors'] : array();
                $ok = empty($errors);
                $duration = (int)round((microtime(true) - $t0) * 1000);
                ops_sync_state_finish($task, $ok, $stat, implode('；', $errors), $startedAt, $duration);
                ops_sync_log_write($task, $ok, $stat, $ok ? '同步成功' : '同步部分失败：' . implode('；', $errors), $duration);
                $out['tasks'][$task] = $stat;
            } catch (Throwable $e) {
                $duration = (int)round((microtime(true) - $t0) * 1000);
                $stat = array('fetched' => 0, 'upserted' => 0, 'resolved' => 0, 'errors' => array($e->getMessage()));
                ops_sync_state_finish($task, false, $stat, $e->getMessage(), $startedAt, $duration);
                ops_sync_log_write($task, false, $stat, $e->getMessage(), $duration);
                $out['tasks'][$task] = array('error' => $e->getMessage());
                $out['ok'] = false;
            }
        }
    } finally {
        try {
            db()->query("SELECT RELEASE_LOCK('store_staff_ops_sync')");
        } catch (Throwable $e) {
            /* ignore */
        }
    }
    return $out;
}

/** 连接测试：只读，不写库、不调用写接口。 */
function ops_sync_probe()
{
    $cfg = ops_sync_config();
    $ctx = ops_context($cfg);
    $todo = ops_http_json($cfg, 'GET', '/tm-api/shop/task/home-page/self/todo-count', array('shopId' => $ctx['shop_id']), null, $ctx, true);
    $diag = null;
    try {
        $diag = ops_http_json($cfg, 'GET', '/tm-api/shop/diagnostic/period/current', array('shopId' => $ctx['shop_id']), null, $ctx, true);
    } catch (Throwable $e) {
        $diag = null;
    }
    return array(
        'ok' => true,
        'shopId' => $ctx['shop_id'],
        'shopName' => isset($ctx['shop_name']) ? $ctx['shop_name'] : '',
        'selfCount' => is_array($todo) && isset($todo['selfCount']) ? (int)$todo['selfCount'] : 0,
        'hasDiagnostic' => is_array($diag) && !empty($diag['cycleStart']),
        'message' => '连接成功（只读）'
    );
}

function ops_sync_record_verify($probe)
{
    if (!ops_sync_config_table_ready()) return;
    $message = isset($probe['message']) ? (string)$probe['message'] : '';
    if (function_exists('mb_substr')) {
        $message = mb_substr($message, 0, 180, 'UTF-8');
    } elseif (strlen($message) > 500) {
        $message = substr($message, 0, 500);
    }
    try {
        $st = db()->prepare('INSERT INTO ops_sync_config (id, enabled, interval_sec, last_verify_at, last_verify_ok, last_verify_message, updated_at) VALUES (1, 1, 900, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE last_verify_at = VALUES(last_verify_at), last_verify_ok = VALUES(last_verify_ok), last_verify_message = VALUES(last_verify_message)');
        $st->execute(array(now_dt(), !empty($probe['ok']) ? 1 : 0, $message, now_dt()));
    } catch (Throwable $e) {
        /* 校验结果落库失败不影响接口返回 */
    }
}

function ops_sync_probe_safe()
{
    try {
        $probe = ops_sync_probe();
        if (!isset($probe['ok'])) $probe['ok'] = true;
        if (empty($probe['message'])) $probe['message'] = '连接成功（只读）';
    } catch (Throwable $e) {
        $probe = array('ok' => false, 'message' => $e->getMessage());
    }
    ops_sync_record_verify($probe);
    return $probe;
}
