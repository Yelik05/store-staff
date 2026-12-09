<?php
/* hr_sync.php — 塔斯汀 HR 平台「门店排班 / 门店考勤日报」只读同步
 *
 * 设计边界：
 *   1. 登录由用户在浏览器中手动完成（含滑块验证码），系统只接收浏览器 Cookie。
 *   2. 仅调用以下只读接口：
 *        - 排班列表 rf_skq_paiban_record_SelectByTreeCode/getExecutePageResult.mc
 *        - 日报明细 rf_skq_count_confirm_SelectDay/getExecutePageResult.mc
 *        - 统计进度 rf_skq_stat_queuq_total/getExecuteResult.mc
 *      不调用统计触发 rf_skq_stat_queue_insert、导出 PaiBan.mc?method=exportConfirmDetailData 等写操作。
 *   3. Cookie 使用 AES-256-GCM 加密后存库，独立密钥保存在 config.hr-sync.php。
 *   4. 排班按日期范围、日报按天拉取；按业务主键去重；日报「统计中」跳过并记录，下次自动补拉。
 */

if (!defined('APP_ROOT')) define('APP_ROOT', dirname(__DIR__));

define('HR_SYNC_PATH_SCHEDULE', '/RedseaPlatform/redmagicapi/rf_skq_paiban_record_SelectByTreeCode/getExecutePageResult.mc');
define('HR_SYNC_PATH_ATTENDANCE', '/RedseaPlatform/redmagicapi/rf_skq_count_confirm_SelectDay/getExecutePageResult.mc');
define('HR_SYNC_PATH_STATS', '/RedseaPlatform/redmagicapi/rf_skq_stat_queuq_total/getExecuteResult.mc');

function hr_sync_default_config()
{
    return array(
        'enabled' => false,
        'base_url' => 'https://hr.tastien-external.com',
        'cookie' => '',
        'cookie_updated_at' => '',
        'last_cookie_error' => '',
        'tree_code' => 'tst-00036-00065-00004-00017-00032-00023',
        'stru_id' => '',
        'belong_unit_stru_id' => '',
        'root_id' => 'tst',
        'org_type_code' => '49',
        'org_alias' => 'TA0051福州市农大金山校区店',
        'schedule_interval_sec' => 600,
        'attendance_interval_sec' => 1800,
        'schedule_lookback_days' => 1,
        'schedule_ahead_days' => 7,
        'attendance_lookback_days' => 3,
        'schedule_page_size' => 500,
        'attendance_page_size' => 100,
        'max_pages' => 20,
        'retry_times' => 2,
        'http_timeout_sec' => 20,
        'keepalive_enabled' => true,
        'keepalive_interval_sec' => 300,
        'webhook_type' => 'none',
        'webhook' => '',
        'webhook_url_enc' => '',
        'last_invalid_notice_day' => '',
        'notice_state' => '',
        'last_notice_at' => '',
        'webhook_last_error' => '',
        'updated_at' => '',
        'updated_by' => ''
    );
}

function hr_sync_tables_ready()
{
    static $ready = null;
    if ($ready !== null) return $ready;
    try {
        $required = array(
            'hr_sync_config', 'hr_schedules', 'hr_attendance_daily',
            'hr_sync_state', 'hr_sync_logs', 'hr_sync_skips'
        );
        $rows = db()->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
        $have = array_flip(array_map('strval', $rows));
        $ready = true;
        foreach ($required as $t) {
            if (!isset($have[$t])) { $ready = false; break; }
        }
        /* 保活/通知补丁新增列；未执行 20261226 迁移时按“未就绪”处理 */
        if ($ready) {
            $col = db()->query("SHOW COLUMNS FROM hr_sync_config LIKE 'keepalive_enabled'")->fetch();
            if (!$col) $ready = false;
        }
    } catch (Throwable $e) {
        $ready = false;
    }
    return $ready;
}

function hr_sync_require_tables()
{
    if (!hr_sync_tables_ready()) {
        throw new ApiException(
            'HR 同步数据表尚未创建或未升级，请依次执行 migrations/20261225_hr_schedule_attendance.sql 和 migrations/20261226_hr_sync_keepalive_webhook.sql',
            'HR_SYNC_TABLE_MISSING',
            500
        );
    }
}

/* ---------------- 独立密钥与加解密 ---------------- */

function hr_sync_secret_file()
{
    return APP_ROOT . '/config.hr-sync.php';
}

function hr_sync_secret($create = false)
{
    static $cache = null;
    if ($cache !== null) return $cache;

    $file = hr_sync_secret_file();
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
        . "/* HR 同步加密密钥（独立密钥），由系统自动生成于 " . date('Y-m-d H:i:s') . "。\n"
        . " * 请勿提交到代码仓库，也不要通过 Web 直接访问。删除本文件会导致已保存的 Cookie 无法解密。 */\n"
        . "return array('key' => '" . $key . "');\n";
    if (@file_put_contents($file, $content, LOCK_EX) === false) {
        throw new ApiException('无法创建 HR 同步密钥文件 config.hr-sync.php，请确认网站根目录可写', 'HR_SYNC_SECRET_WRITE_FAILED', 500);
    }
    @chmod($file, 0600);
    $cache = $key;
    return $cache;
}

function hr_sync_crypto_key($create = false)
{
    $secret = hr_sync_secret($create);
    if ($secret === '') {
        throw new ApiException('HR 同步独立加密密钥尚未生成，请在后台保存一次 Cookie 配置', 'HR_SYNC_SECRET_MISSING', 500);
    }
    return hash('sha256', 'tastien-hr-sync|' . $secret, true);
}

function hr_sync_encrypt($plain, $create = false)
{
    $plain = (string)$plain;
    if ($plain === '') return '';
    if (!function_exists('openssl_encrypt')) {
        throw new ApiException('服务器未启用 OpenSSL 扩展，无法加密保存 Cookie', 'HR_SYNC_OPENSSL_MISSING', 500);
    }
    $key = hr_sync_crypto_key($create);
    $iv = random_bytes(12);
    $tag = '';
    $cipher = openssl_encrypt($plain, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag, '', 16);
    if ($cipher === false) {
        throw new ApiException('Cookie 加密失败，请检查 OpenSSL 配置', 'HR_SYNC_ENCRYPT_FAILED', 500);
    }
    return 'v1:' . base64_encode($iv . $tag . $cipher);
}

function hr_sync_decrypt($payload, $create = false)
{
    $payload = (string)$payload;
    if ($payload === '' || strpos($payload, 'v1:') !== 0) return '';
    if (!function_exists('openssl_decrypt')) return '';
    if (!$create && hr_sync_secret(false) === '') return '';
    $raw = base64_decode(substr($payload, 3), true);
    if ($raw === false || strlen($raw) < 29) return '';
    $iv = substr($raw, 0, 12);
    $tag = substr($raw, 12, 16);
    $cipher = substr($raw, 28);
    $key = hr_sync_crypto_key($create);
    $plain = openssl_decrypt($cipher, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
    return $plain === false ? '' : $plain;
}

/* 浏览器粘贴的 Cookie 可能带 “Cookie: ” 前缀或换行，这里统一清洗 */
function hr_sync_clean_cookie($raw)
{
    $s = trim((string)$raw);
    if ($s === '') return '';
    $s = preg_replace('/^cookie\s*:\s*/i', '', $s);
    $s = preg_replace('/\s*[\r\n]+\s*/', ' ', $s);
    $s = preg_replace('/\s+/', ' ', $s);
    return trim($s);
}

/* ---------------- 配置读写 ---------------- */

function hr_sync_config($withCookie = false)
{
    static $cache = array();
    if (!empty($GLOBALS['__hr_sync_config_reset'])) {
        $cache = array();
        $GLOBALS['__hr_sync_config_reset'] = false;
    }
    $key = $withCookie ? 'full' : 'public';
    if (isset($cache[$key])) return $cache[$key];

    $defaults = hr_sync_default_config();
    if (!hr_sync_tables_ready()) {
        $cache[$key] = $defaults;
        return $cache[$key];
    }

    $row = null;
    try {
        $st = db()->query('SELECT * FROM hr_sync_config WHERE id = 1');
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
    $cfg['cookie_updated_at'] = (string)$row['cookie_updated_at'];
    $cfg['last_cookie_error'] = (string)$row['last_cookie_error'];
    $cfg['tree_code'] = (string)$row['tree_code'];
    $cfg['stru_id'] = (string)$row['stru_id'];
    $cfg['belong_unit_stru_id'] = (string)$row['belong_unit_stru_id'];
    $cfg['root_id'] = (string)$row['root_id'];
    $cfg['org_type_code'] = (string)$row['org_type_code'];
    $cfg['org_alias'] = (string)$row['org_alias'];
    $cfg['schedule_interval_sec'] = (int)$row['schedule_interval_sec'];
    $cfg['attendance_interval_sec'] = (int)$row['attendance_interval_sec'];
    $cfg['schedule_lookback_days'] = (int)$row['schedule_lookback_days'];
    $cfg['schedule_ahead_days'] = (int)$row['schedule_ahead_days'];
    $cfg['attendance_lookback_days'] = (int)$row['attendance_lookback_days'];
    $cfg['schedule_page_size'] = (int)$row['schedule_page_size'];
    $cfg['attendance_page_size'] = (int)$row['attendance_page_size'];
    $cfg['max_pages'] = (int)$row['max_pages'];
    $cfg['retry_times'] = (int)$row['retry_times'];
    $cfg['http_timeout_sec'] = (int)$row['http_timeout_sec'];
    $cfg['keepalive_enabled'] = isset($row['keepalive_enabled']) ? (bool)$row['keepalive_enabled'] : $defaults['keepalive_enabled'];
    $cfg['keepalive_interval_sec'] = isset($row['keepalive_interval_sec']) ? (int)$row['keepalive_interval_sec'] : $defaults['keepalive_interval_sec'];
    $cfg['webhook_type'] = isset($row['webhook_type']) ? (string)$row['webhook_type'] : $defaults['webhook_type'];
    $cfg['webhook_url_enc'] = isset($row['webhook_url_enc']) ? (string)$row['webhook_url_enc'] : '';
    $cfg['last_invalid_notice_day'] = isset($row['last_invalid_notice_day']) ? (string)$row['last_invalid_notice_day'] : '';
    $cfg['notice_state'] = isset($row['notice_state']) ? (string)$row['notice_state'] : '';
    $cfg['last_notice_at'] = isset($row['last_notice_at']) ? (string)$row['last_notice_at'] : '';
    $cfg['webhook_last_error'] = isset($row['webhook_last_error']) ? (string)$row['webhook_last_error'] : '';
    $cfg['updated_at'] = (string)$row['updated_at'];
    $cfg['updated_by'] = (string)$row['updated_by'];

    if ($withCookie) {
        $cfg['cookie'] = hr_sync_decrypt((string)$row['cookie_enc']);
        $cfg['webhook'] = $cfg['webhook_url_enc'] !== '' ? hr_sync_decrypt($cfg['webhook_url_enc']) : '';
    } else {
        $cfg['cookie'] = '';
        $cfg['webhook'] = '';
    }
    $cache[$key] = $cfg;
    return $cache[$key];
}

function hr_sync_config_reset()
{
    $GLOBALS['__hr_sync_config_reset'] = true;
}

function hr_sync_validate_base_url($url)
{
    $url = rtrim(trim((string)$url), '/');
    $host = parse_url($url, PHP_URL_HOST);
    $path = parse_url($url, PHP_URL_PATH);
    if (!$host || !preg_match('/(^|\.)tastien-external\.com$/i', $host) || stripos($url, 'https://') !== 0) {
        throw new ApiException('HR 平台地址必须是以 https:// 开头的 tastien-external.com 域名', 'HR_SYNC_BAD_BASE_URL', 400);
    }
    if ($path !== null && trim((string)$path, '/') !== '') {
        throw new ApiException('HR 平台地址只填写域名，不要带 /RedseaPlatform 等路径', 'HR_SYNC_BAD_BASE_URL', 400);
    }
    return str_limit($url, 160);
}

function hr_sync_validate_webhook_url($url)
{
    $url = trim((string)$url);
    if ($url === '') return '';
    $host = parse_url($url, PHP_URL_HOST);
    $scheme = strtolower((string)parse_url($url, PHP_URL_SCHEME));
    $allowed = array('qyapi.weixin.qq.com', 'open.feishu.cn', 'open.larksuite.com');
    if ($scheme !== 'https' || !$host || !in_array(strtolower($host), $allowed, true)) {
        throw new ApiException('Webhook 地址必须是企业微信或飞书机器人的 https 地址', 'HR_SYNC_BAD_WEBHOOK', 400);
    }
    if (strlen($url) > 500) throw new ApiException('Webhook 地址过长', 'HR_SYNC_BAD_WEBHOOK', 400);
    return $url;
}

function hr_sync_webhook_host_label($url)
{
    $host = parse_url((string)$url, PHP_URL_HOST);
    return $host ? (string)$host : '';
}

function hr_sync_webhook_ready($cfg)
{
    return isset($cfg['webhook_type']) && $cfg['webhook_type'] !== 'none'
        && isset($cfg['webhook']) && trim((string)$cfg['webhook']) !== '';
}

function hr_sync_save_config($patch, $actor)
{
    hr_sync_require_tables();
    $old = hr_sync_config(true);
    $cfg = hr_sync_config(true);

    if (array_key_exists('enabled', $patch)) $cfg['enabled'] = !empty($patch['enabled']);
    if (isset($patch['base_url'])) $cfg['base_url'] = hr_sync_validate_base_url($patch['base_url']);

    foreach (array('tree_code', 'stru_id', 'belong_unit_stru_id', 'root_id', 'org_type_code', 'org_alias') as $k) {
        if (isset($patch[$k])) $cfg[$k] = str_limit(trim((string)$patch[$k]), $k === 'org_alias' ? 120 : 120);
    }
    if ($cfg['tree_code'] === '') throw new ApiException('请填写组织树编码 treeCode', 'HR_SYNC_TREE_REQUIRED', 400);

    if (isset($patch['schedule_interval_sec'])) $cfg['schedule_interval_sec'] = max(60, min(86400, (int)$patch['schedule_interval_sec']));
    if (isset($patch['attendance_interval_sec'])) $cfg['attendance_interval_sec'] = max(60, min(86400, (int)$patch['attendance_interval_sec']));
    if (isset($patch['schedule_lookback_days'])) $cfg['schedule_lookback_days'] = max(0, min(31, (int)$patch['schedule_lookback_days']));
    if (isset($patch['schedule_ahead_days'])) $cfg['schedule_ahead_days'] = max(0, min(31, (int)$patch['schedule_ahead_days']));
    if (isset($patch['attendance_lookback_days'])) $cfg['attendance_lookback_days'] = max(1, min(31, (int)$patch['attendance_lookback_days']));
    if (isset($patch['schedule_page_size'])) $cfg['schedule_page_size'] = max(10, min(500, (int)$patch['schedule_page_size']));
    if (isset($patch['attendance_page_size'])) $cfg['attendance_page_size'] = max(10, min(500, (int)$patch['attendance_page_size']));
    if (isset($patch['max_pages'])) $cfg['max_pages'] = max(1, min(100, (int)$patch['max_pages']));
    if (isset($patch['retry_times'])) $cfg['retry_times'] = max(0, min(5, (int)$patch['retry_times']));
    if (isset($patch['http_timeout_sec'])) $cfg['http_timeout_sec'] = max(5, min(120, (int)$patch['http_timeout_sec']));

    if (array_key_exists('keepalive_enabled', $patch)) $cfg['keepalive_enabled'] = !empty($patch['keepalive_enabled']);
    if (isset($patch['keepalive_interval_sec'])) $cfg['keepalive_interval_sec'] = max(60, min(3600, (int)$patch['keepalive_interval_sec']));
    if (isset($patch['webhook_type'])) {
        $type = (string)$patch['webhook_type'];
        $cfg['webhook_type'] = in_array($type, array('none', 'wecom', 'feishu'), true) ? $type : 'none';
    }

    $webhook = isset($patch['webhook_url']) ? trim((string)$patch['webhook_url']) : '';
    $webhookChanged = false;
    if ($webhook !== '') {
        $webhook = hr_sync_validate_webhook_url($webhook);
        $webhookChanged = $webhook !== $old['webhook'];
        $cfg['webhook'] = $webhook;
    }
    if ($cfg['webhook_type'] !== 'none' && $cfg['webhook'] === '') {
        throw new ApiException('请填写企业微信或飞书机器人的 Webhook 地址', 'HR_SYNC_WEBHOOK_REQUIRED', 400);
    }
    if ($cfg['webhook_type'] === 'wecom' && hr_sync_webhook_host_label($cfg['webhook']) !== 'qyapi.weixin.qq.com') {
        throw new ApiException('企业微信通知的 Webhook 必须是 qyapi.weixin.qq.com 地址', 'HR_SYNC_BAD_WEBHOOK', 400);
    }
    if ($cfg['webhook_type'] === 'feishu' && !in_array(hr_sync_webhook_host_label($cfg['webhook']), array('open.feishu.cn', 'open.larksuite.com'), true)) {
        throw new ApiException('飞书通知的 Webhook 必须是 open.feishu.cn 或 open.larksuite.com 地址', 'HR_SYNC_BAD_WEBHOOK', 400);
    }
    $webhookEnc = $cfg['webhook'] !== '' ? hr_sync_encrypt($cfg['webhook'], true) : '';
    if ($webhookChanged) {
        $cfg['last_invalid_notice_day'] = '';
        $cfg['notice_state'] = '';
        $cfg['last_notice_at'] = '';
        $cfg['webhook_last_error'] = '';
    }

    $cookie = isset($patch['cookie']) ? hr_sync_clean_cookie($patch['cookie']) : '';
    $cookieChanged = false;
    if ($cookie !== '') {
        if (strlen($cookie) > 8192) throw new ApiException('Cookie 长度异常，请重新复制', 'HR_SYNC_BAD_COOKIE', 400);
        if (strpos($cookie, '=') === false) throw new ApiException('Cookie 格式不正确，应包含 name=value 形式的键值对', 'HR_SYNC_BAD_COOKIE', 400);
        $cookieChanged = $cookie !== $old['cookie'];
        $cfg['cookie'] = $cookie;
    }
    if ($cfg['cookie'] === '') {
        throw new ApiException('请粘贴浏览器中 HR 平台的登录 Cookie', 'HR_SYNC_COOKIE_REQUIRED', 400);
    }

    $cookieEnc = hr_sync_encrypt($cfg['cookie'], true);
    $cookieUpdatedAt = $cookieChanged ? now_dt() : ($old['cookie_updated_at'] !== '' ? $old['cookie_updated_at'] : now_dt());

    $st = db()->prepare('INSERT INTO hr_sync_config (id, enabled, base_url, cookie_enc, cookie_updated_at, last_cookie_error, tree_code, stru_id, belong_unit_stru_id, root_id, org_type_code, org_alias, schedule_interval_sec, attendance_interval_sec, schedule_lookback_days, schedule_ahead_days, attendance_lookback_days, schedule_page_size, attendance_page_size, max_pages, retry_times, http_timeout_sec, keepalive_enabled, keepalive_interval_sec, webhook_type, webhook_url_enc, last_invalid_notice_day, notice_state, last_notice_at, webhook_last_error, updated_at, updated_by) VALUES (1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE enabled=VALUES(enabled), base_url=VALUES(base_url), cookie_enc=VALUES(cookie_enc), cookie_updated_at=VALUES(cookie_updated_at), last_cookie_error=VALUES(last_cookie_error), tree_code=VALUES(tree_code), stru_id=VALUES(stru_id), belong_unit_stru_id=VALUES(belong_unit_stru_id), root_id=VALUES(root_id), org_type_code=VALUES(org_type_code), org_alias=VALUES(org_alias), schedule_interval_sec=VALUES(schedule_interval_sec), attendance_interval_sec=VALUES(attendance_interval_sec), schedule_lookback_days=VALUES(schedule_lookback_days), schedule_ahead_days=VALUES(schedule_ahead_days), attendance_lookback_days=VALUES(attendance_lookback_days), schedule_page_size=VALUES(schedule_page_size), attendance_page_size=VALUES(attendance_page_size), max_pages=VALUES(max_pages), retry_times=VALUES(retry_times), http_timeout_sec=VALUES(http_timeout_sec), keepalive_enabled=VALUES(keepalive_enabled), keepalive_interval_sec=VALUES(keepalive_interval_sec), webhook_type=VALUES(webhook_type), webhook_url_enc=VALUES(webhook_url_enc), last_invalid_notice_day=VALUES(last_invalid_notice_day), notice_state=VALUES(notice_state), last_notice_at=VALUES(last_notice_at), webhook_last_error=VALUES(webhook_last_error), updated_at=VALUES(updated_at), updated_by=VALUES(updated_by)');
    $st->execute(array(
        $cfg['enabled'] ? 1 : 0,
        $cfg['base_url'],
        $cookieEnc,
        $cookieUpdatedAt,
        $cookieChanged ? '' : $cfg['last_cookie_error'],
        $cfg['tree_code'],
        $cfg['stru_id'],
        $cfg['belong_unit_stru_id'],
        $cfg['root_id'],
        $cfg['org_type_code'],
        $cfg['org_alias'],
        $cfg['schedule_interval_sec'],
        $cfg['attendance_interval_sec'],
        $cfg['schedule_lookback_days'],
        $cfg['schedule_ahead_days'],
        $cfg['attendance_lookback_days'],
        $cfg['schedule_page_size'],
        $cfg['attendance_page_size'],
        $cfg['max_pages'],
        $cfg['retry_times'],
        $cfg['http_timeout_sec'],
        $cfg['keepalive_enabled'] ? 1 : 0,
        $cfg['keepalive_interval_sec'],
        $cfg['webhook_type'],
        $webhookEnc,
        $cfg['last_invalid_notice_day'] !== '' ? $cfg['last_invalid_notice_day'] : null,
        $cfg['notice_state'],
        $cfg['last_notice_at'] !== '' ? $cfg['last_notice_at'] : null,
        str_limit($cfg['webhook_last_error'], 500),
        now_dt(),
        str_limit($actor, 40)
    ));

    hr_sync_config_reset();
    return $cookieChanged;
}

function hr_sync_public_config()
{
    $tables = hr_sync_tables_ready();
    $cfg = hr_sync_config(false);
    $full = hr_sync_config(true);
    $states = $tables ? hr_sync_state_all() : array();
    $stateMap = array();
    foreach ($states as $s) $stateMap[(string)$s['task']] = $s;

    return array(
        'ready' => $tables,
        'enabled' => (bool)$cfg['enabled'],
        'baseUrl' => $cfg['base_url'],
        'hasCookie' => $full['cookie'] !== '',
        'cookieLength' => strlen($full['cookie']),
        'cookieUpdatedAt' => $cfg['cookie_updated_at'] ? iso($cfg['cookie_updated_at']) : '',
        'lastCookieError' => (string)$cfg['last_cookie_error'],
        'treeCode' => $cfg['tree_code'],
        'struId' => $cfg['stru_id'],
        'belongUnitStruId' => $cfg['belong_unit_stru_id'],
        'rootId' => $cfg['root_id'],
        'orgTypeCode' => $cfg['org_type_code'],
        'orgAlias' => $cfg['org_alias'],
        'scheduleIntervalSec' => (int)$cfg['schedule_interval_sec'],
        'attendanceIntervalSec' => (int)$cfg['attendance_interval_sec'],
        'scheduleLookbackDays' => (int)$cfg['schedule_lookback_days'],
        'scheduleAheadDays' => (int)$cfg['schedule_ahead_days'],
        'attendanceLookbackDays' => (int)$cfg['attendance_lookback_days'],
        'schedulePageSize' => (int)$cfg['schedule_page_size'],
        'attendancePageSize' => (int)$cfg['attendance_page_size'],
        'maxPages' => (int)$cfg['max_pages'],
        'retryTimes' => (int)$cfg['retry_times'],
        'httpTimeoutSec' => (int)$cfg['http_timeout_sec'],
        'keepaliveEnabled' => (bool)$cfg['keepalive_enabled'],
        'keepaliveIntervalSec' => (int)$cfg['keepalive_interval_sec'],
        'webhookType' => (string)$cfg['webhook_type'],
        'hasWebhook' => $full['webhook'] !== '',
        'webhookHost' => hr_sync_webhook_host_label($full['webhook']),
        'lastInvalidNoticeDay' => (string)$cfg['last_invalid_notice_day'],
        'noticeState' => (string)$cfg['notice_state'],
        'lastNoticeAt' => $cfg['last_notice_at'] ? iso($cfg['last_notice_at']) : '',
        'webhookLastError' => (string)$cfg['webhook_last_error'],
        'updatedAt' => $cfg['updated_at'] ? iso($cfg['updated_at']) : '',
        'updatedBy' => (string)$cfg['updated_by'],
        'scheduleState' => isset($stateMap['schedule']) ? hr_sync_state_out($stateMap['schedule']) : null,
        'attendanceState' => isset($stateMap['attendance']) ? hr_sync_state_out($stateMap['attendance']) : null,
        'keepaliveState' => isset($stateMap['keepalive']) ? hr_sync_state_out($stateMap['keepalive']) : null,
        'syncToken' => hr_sync_entry_token(),
        'entryUrl' => app_public_url('hr-sync.php'),
        'cliCommand' => 'php ' . str_replace('\\', '/', APP_ROOT) . '/hr-sync.php --loop'
    );
}

/* ---------------- HTTP 客户端 ---------------- */

function hr_sync_assert_readonly($path)
{
    $allowed = array(HR_SYNC_PATH_SCHEDULE, HR_SYNC_PATH_ATTENDANCE, HR_SYNC_PATH_STATS);
    if (!in_array($path, $allowed, true)) {
        throw new ApiException('已拦截非只读 HR 接口：' . $path, 'HR_SYNC_READONLY_GUARD', 500);
    }
}

function hr_sync_http($path, $params, $cookie, $timeout = 20)
{
    hr_sync_assert_readonly($path);
    $cfg = hr_sync_config(true);
    $base = rtrim($cfg['base_url'], '/');
    $url = $base . $path;
    $host = parse_url($url, PHP_URL_HOST);
    if (!$host || !preg_match('/(^|\.)tastien-external\.com$/i', $host)) {
        throw new ApiException('HR 平台地址不在允许的 tastien-external.com 域名内', 'HR_SYNC_BAD_BASE_URL', 400);
    }
    $cookie = hr_sync_clean_cookie($cookie);
    if ($cookie === '') {
        throw new ApiException('HR 平台登录 Cookie 未配置', 'HR_COOKIE_MISSING', 400);
    }

    $payload = http_build_query($params, '', '&');
    $headers = array(
        'Content-Type: application/x-www-form-urlencoded; charset=UTF-8',
        'Accept: application/json, text/javascript, */*; q=0.01',
        'X-Requested-With: XMLHttpRequest',
        'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
        'Referer: ' . $base . '/RedseaPlatform/jsp/kqV2/mdKq/kqPaiban/skq_paiban_record.jsp',
        'Cookie: ' . $cookie
    );

    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, array(
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $payload,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => max(5, (int)$timeout),
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_FOLLOWLOCATION => false
        ));
        $resp = curl_exec($ch);
        $err = curl_error($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($resp === false) {
            throw new ApiException('请求 HR 平台失败：' . str_limit($err, 200), 'HR_SYNC_HTTP_ERROR', 502);
        }
        return hr_sync_decode_response($resp, $status);
    }

    $opts = array('http' => array(
        'method' => 'POST',
        'header' => implode("\r\n", $headers),
        'content' => $payload,
        'timeout' => max(5, (int)$timeout),
        'ignore_errors' => true
    ));
    $resp = @file_get_contents($url, false, stream_context_create($opts));
    if ($resp === false) {
        throw new ApiException('请求 HR 平台失败，请确认服务器已启用 cURL 或 allow_url_fopen', 'HR_SYNC_HTTP_ERROR', 502);
    }
    $status = 0;
    $location = '';
    if (isset($http_response_header) && is_array($http_response_header)) {
        foreach ($http_response_header as $h) {
            if (preg_match('/^HTTP\/\S+\s(\d{3})\s/', $h, $m)) $status = (int)$m[1];
            if (stripos($h, 'Location:') === 0) $location = trim(substr($h, 9));
        }
    }
    if ($status >= 300 && $status < 400) {
        throw new ApiException('HR 平台登录 Cookie 已失效（跳转登录页），请重新从浏览器获取并保存 Cookie', 'HR_COOKIE_EXPIRED', 401);
    }
    return hr_sync_decode_response($resp, $status);
}

function hr_sync_decode_response($raw, $status)
{
    if ($status === 401 || $status === 403) {
        throw new ApiException('HR 平台登录 Cookie 已失效或无权限（HTTP ' . (int)$status . '），请重新获取 Cookie', 'HR_COOKIE_EXPIRED', 401);
    }
    if ($status >= 300 && $status < 400) {
        throw new ApiException('HR 平台登录 Cookie 已失效（跳转登录页），请重新从浏览器获取并保存 Cookie', 'HR_COOKIE_EXPIRED', 401);
    }

    $json = json_decode((string)$raw, true);
    if (!is_array($json)) {
        if (preg_match('/<html|<!doctype|login|登录|验证码|滑块/i', (string)$raw)) {
            throw new ApiException('HR 平台登录 Cookie 已失效（返回登录页），请重新从浏览器获取并保存 Cookie', 'HR_COOKIE_EXPIRED', 401);
        }
        throw new ApiException('HR 平台返回格式异常（HTTP ' . (int)$status . '）', 'HR_SYNC_BAD_RESPONSE', 502);
    }
    if (isset($json['code']) && (int)$json['code'] === 401) {
        throw new ApiException('HR 平台登录 Cookie 已失效（code=401），请重新获取 Cookie', 'HR_COOKIE_EXPIRED', 401);
    }
    $msg = '';
    foreach (array('message', 'msg', 'meg') as $k) {
        if (isset($json[$k]) && is_string($json[$k]) && $json[$k] !== '') { $msg = $json[$k]; break; }
    }
    if ($msg !== '' && preg_match('/未登录|登录已失效|登录失效|重新登录|session|token/i', $msg)
        && !isset($json['datas']) && !isset($json['data']) && !isset($json['rows'])) {
        throw new ApiException('HR 平台登录 Cookie 已失效：' . str_limit($msg, 120) . '，请重新从浏览器获取并保存 Cookie', 'HR_COOKIE_EXPIRED', 401);
    }
    $json['_http_status'] = (int)$status;
    return $json;
}

function hr_sync_request($path, $params, $cookieOverride = '')
{
    $cfg = hr_sync_config(true);
    $cookie = $cookieOverride !== '' ? hr_sync_clean_cookie($cookieOverride) : $cfg['cookie'];
    if ($cookie === '') {
        throw new ApiException('HR 平台登录 Cookie 未配置，请先在后台粘贴并保存', 'HR_COOKIE_MISSING', 400);
    }
    $attempts = max(0, min(5, (int)$cfg['retry_times'])) + 1;
    $last = null;
    for ($i = 0; $i < $attempts; $i++) {
        try {
            return hr_sync_http($path, $params, $cookie, (int)$cfg['http_timeout_sec']);
        } catch (Throwable $e) {
            $last = $e;
            $code = ($e instanceof ApiException) ? $e->apiCode : '';
            if (in_array($code, array('HR_COOKIE_EXPIRED', 'HR_COOKIE_MISSING', 'HR_SYNC_READONLY_GUARD', 'HR_SYNC_BAD_BASE_URL'), true)) {
                throw $e;
            }
            if ($i < $attempts - 1) usleep(700000);
        }
    }
    if ($last instanceof Throwable) throw $last;
    throw new ApiException('HR 平台请求失败', 'HR_SYNC_HTTP_ERROR', 502);
}

/* ---------------- HR 平台接口调用 ---------------- */

function hr_sync_payload_rows($json)
{
    $rows = array();
    if (isset($json['datas']) && is_array($json['datas'])) $rows = $json['datas'];
    elseif (isset($json['data']) && is_array($json['data'])) $rows = $json['data'];
    elseif (isset($json['rows']) && is_array($json['rows'])) $rows = $json['rows'];
    $count = null;
    if (isset($json['count']) && is_numeric($json['count'])) $count = (int)$json['count'];
    return array($rows, $count);
}

function hr_sync_api_schedule($beginDate, $endDate, $pageNo, $pageSize, $cookieOverride = '')
{
    $cfg = hr_sync_config(true);
    $params = array(
        'beginDate' => $beginDate,
        'endDate' => $endDate,
        'treeCode' => $cfg['tree_code'],
        'deptStruId' => $cfg['stru_id'],
        'start' => 0,
        'sortType' => 'desc',
        'sortName' => '',
        'pageNo' => (int)$pageNo,
        'pageSize' => (int)$pageSize
    );
    $json = hr_sync_request(HR_SYNC_PATH_SCHEDULE, $params, $cookieOverride);
    return hr_sync_payload_rows($json);
}

function hr_sync_api_attendance($day, $pageNo, $pageSize, $cookieOverride = '')
{
    $cfg = hr_sync_config(true);
    $params = array(
        'begin_work_day' => $day,
        'end_work_day' => $day,
        'isFullTime' => 0,
        'treecode' => $cfg['tree_code'],
        'in_use' => '',
        'start' => 0,
        'sortType' => 'desc',
        'sortName' => '',
        'pageNo' => (int)$pageNo,
        'pageSize' => (int)$pageSize
    );
    $json = hr_sync_request(HR_SYNC_PATH_ATTENDANCE, $params, $cookieOverride);
    return hr_sync_payload_rows($json);
}

function hr_sync_api_stats($cookieOverride = '', $noCache = false)
{
    static $cache = array();
    $key = md5($cookieOverride);
    if (!$noCache && isset($cache[$key]) && (time() - $cache[$key]['t']) < 20) return $cache[$key]['v'];

    $cfg = hr_sync_config(true);
    $json = hr_sync_request(HR_SYNC_PATH_STATS, array('treecode' => $cfg['tree_code']), $cookieOverride);
    $state = isset($json['state']) ? (string)$json['state'] : '';
    $message = isset($json['message']) ? (string)$json['message'] : '';
    $total = 0;
    if (isset($json['jsonList']) && is_array($json['jsonList']) && isset($json['jsonList'][0]['total'])) {
        $total = (int)$json['jsonList'][0]['total'];
    }
    $out = array('state' => $state, 'message' => $message, 'total' => $total);
    $cache[$key] = array('t' => time(), 'v' => $out);
    return $out;
}

/* ---------------- 员工匹配 ---------------- */

function hr_sync_clean_key($v)
{
    $s = (string)$v;
    $s = preg_replace('/[\x{FEFF}\x{200B}-\x{200D}\x{2060}]/u', '', $s);
    $s = str_replace(array("\xC2\xA0", "\xE3\x80\x80"), ' ', $s);
    $s = preg_replace('/\s+/u', ' ', $s);
    return trim($s);
}

function hr_sync_staff_index()
{
    static $index = null;
    if ($index !== null) return $index;
    $byCode = array();
    $byCodeNorm = array();
    $byName = array();
    foreach (db()->query('SELECT id, name, emp_no, feishu_emp_no, position, status FROM staff')->fetchAll() as $s) {
        foreach (array('feishu_emp_no', 'emp_no') as $k) {
            $code = strtoupper(hr_sync_clean_key(isset($s[$k]) ? $s[$k] : ''));
            if ($code === '') continue;
            if (!isset($byCode[$code])) $byCode[$code] = $s;
            $norm = preg_replace('/[^A-Z0-9]/', '', $code);
            if ($norm !== '' && !isset($byCodeNorm[$norm])) $byCodeNorm[$norm] = $s;
        }
        $name = hr_sync_clean_key($s['name']);
        if ($name !== '') {
            if (!isset($byName[$name])) $byName[$name] = array();
            $byName[$name][] = $s;
        }
    }
    $index = array('code' => $byCode, 'codeNorm' => $byCodeNorm, 'name' => $byName);
    return $index;
}

function hr_sync_match_staff($baseCode, $staffName)
{
    $index = hr_sync_staff_index();
    $code = strtoupper(hr_sync_clean_key($baseCode));
    if ($code !== '') {
        if (isset($index['code'][$code])) return array('staff' => $index['code'][$code], 'by' => 'code');
        $norm = preg_replace('/[^A-Z0-9]/', '', $code);
        if ($norm !== '' && isset($index['codeNorm'][$norm])) return array('staff' => $index['codeNorm'][$norm], 'by' => 'code');
    }
    $name = hr_sync_clean_key($staffName);
    if ($name !== '' && isset($index['name'][$name])) {
        $list = $index['name'][$name];
        if (count($list) === 1) return array('staff' => $list[0], 'by' => 'name');
        $active = array();
        foreach ($list as $s) {
            if ($s['status'] === 'active') $active[] = $s;
        }
        if (count($active) === 1) return array('staff' => $active[0], 'by' => 'name');
    }
    return array('staff' => null, 'by' => '');
}

/* ---------------- 数据入库 ---------------- */

function hr_sync_time_text($v)
{
    $s = trim((string)$v);
    if ($s === '' || $s === '--') return '';
    if (preg_match('/(\d{1,2}):(\d{2})/', $s, $m)) {
        $h = (int)$m[1];
        $mi = (int)$m[2];
        if ($h > 23 || $mi > 59) return '';
        return sprintf('%02d:%02d', $h, $mi);
    }
    return str_limit($s, 10);
}

function hr_sync_num($v)
{
    $s = trim((string)$v);
    if ($s === '' || $s === '--') return 0.0;
    if (preg_match('/-?\d+(\.\d+)?/', $s, $m)) return (float)$m[0];
    return 0.0;
}

function hr_sync_confirm_ok($state)
{
    $s = trim((string)$state);
    if ($s === '') return true;
    if (in_array($s, array('1', '是', '已确认', '通过', 'true', 'TRUE'), true)) return true;
    return strpos($s, '已确认') !== false || strpos($s, '通过') !== false;
}

function hr_sync_row_value($row, $keys, $default = '')
{
    foreach ($keys as $k) {
        if (isset($row[$k]) && !is_array($row[$k]) && $row[$k] !== null && $row[$k] !== '') return $row[$k];
    }
    return $default;
}

function hr_sync_upsert_schedule($row, $treeCode)
{
    $workDay = substr((string)hr_sync_row_value($row, array('work_day', 'workDay')), 0, 10);
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $workDay)) return array('ok' => false, 'message' => '排班日期无效');
    $paibanId = trim((string)hr_sync_row_value($row, array('paiban_id', 'paibanId')));
    if ($paibanId === '') $paibanId = 'S' . sha1($workDay . '|' . $treeCode);
    $paibanId = str_limit($paibanId, 80);
    $tree = trim((string)hr_sync_row_value($row, array('stru_tree_code', 'treeCode'), $treeCode));

    $sql = 'INSERT INTO hr_schedules (paiban_id, work_day, stru_tree_code, org_alias, manager_id, predict_turnover, total_workhours, manage_workhours, production_workhours, training_workhours, manage_workhours_hour, production_workhours_hour, training_workhours_hour, estimated_ratio, total_workhours_hour, direct_workhours_hour, indirect_workhours_hour, in_use, day_of_week, raw_json, first_seen_at, synced_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE work_day=VALUES(work_day), stru_tree_code=VALUES(stru_tree_code), org_alias=VALUES(org_alias), manager_id=VALUES(manager_id), predict_turnover=VALUES(predict_turnover), total_workhours=VALUES(total_workhours), manage_workhours=VALUES(manage_workhours), production_workhours=VALUES(production_workhours), training_workhours=VALUES(training_workhours), manage_workhours_hour=VALUES(manage_workhours_hour), production_workhours_hour=VALUES(production_workhours_hour), training_workhours_hour=VALUES(training_workhours_hour), estimated_ratio=VALUES(estimated_ratio), total_workhours_hour=VALUES(total_workhours_hour), direct_workhours_hour=VALUES(direct_workhours_hour), indirect_workhours_hour=VALUES(indirect_workhours_hour), in_use=VALUES(in_use), day_of_week=VALUES(day_of_week), raw_json=VALUES(raw_json), synced_at=VALUES(synced_at)';
    $st = db()->prepare($sql);
    $now = now_dt();
    $st->execute(array(
        $paibanId,
        $workDay,
        str_limit($tree, 120),
        str_limit((string)hr_sync_row_value($row, array('ORG_ALIAS', 'org_alias', 'orgAlias')), 120),
        str_limit((string)hr_sync_row_value($row, array('pb_manager_id', 'pbManagerId', 'manager_id')), 64),
        hr_sync_num(hr_sync_row_value($row, array('predict_turnover', 'predictTurnover'))),
        hr_sync_num(hr_sync_row_value($row, array('total_workhours', 'totalWorkhours'))),
        hr_sync_num(hr_sync_row_value($row, array('manage_workhours', 'manageWorkhours'))),
        hr_sync_num(hr_sync_row_value($row, array('production_workhours', 'productionWorkhours'))),
        hr_sync_num(hr_sync_row_value($row, array('training_workhours', 'trainingWorkhours'))),
        hr_sync_num(hr_sync_row_value($row, array('manage_workhours_hour', 'manageWorkhoursHour'))),
        hr_sync_num(hr_sync_row_value($row, array('production_workhours_hour', 'productionWorkhoursHour'))),
        hr_sync_num(hr_sync_row_value($row, array('training_workhours_hour', 'trainingWorkhoursHour'))),
        str_limit((string)hr_sync_row_value($row, array('estimated_ratio', 'estimatedRatio')), 20),
        hr_sync_num(hr_sync_row_value($row, array('total_workhours_hour', 'totalWorkhoursHour'))),
        hr_sync_num(hr_sync_row_value($row, array('direct_workhours_hour', 'directWorkhoursHour'))),
        hr_sync_num(hr_sync_row_value($row, array('indirect_workhours_hour', 'indirectWorkhoursHour'))),
        str_limit((string)hr_sync_row_value($row, array('in_use', 'inUse')), 4),
        str_limit((string)hr_sync_row_value($row, array('dayofWeek', 'dayOfWeek')), 10),
        json_encode($row, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        $now,
        $now
    ));
    $n = (int)$st->rowCount();
    if ($n === 1) return array('ok' => true, 'new' => true);
    if ($n === 2) return array('ok' => true, 'new' => false);
    return array('ok' => true, 'new' => false, 'unchanged' => true);
}

function hr_sync_upsert_attendance($row)
{
    $workDay = substr((string)hr_sync_row_value($row, array('work_day', 'workDate')), 0, 10);
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $workDay)) return array('ok' => false, 'message' => '考勤日期无效');
    $baseCode = trim((string)hr_sync_row_value($row, array('base_code', 'baseCode', 'emp_no', 'empNo')));
    $staffName = trim((string)hr_sync_row_value($row, array('staff_name', 'staffName', 'name')));
    $timeNum = trim((string)hr_sync_row_value($row, array('timeNum', 'time_num', 'segmentNo'), '1'));
    if ($timeNum === '') $timeNum = '1';
    $timeNum = str_limit($timeNum, 10);

    $hrKeyRaw = $baseCode !== '' ? strtoupper(hr_sync_clean_key($baseCode)) : 'NAME:' . hr_sync_clean_key($staffName);
    if ($hrKeyRaw === '' || $hrKeyRaw === 'NAME:') $hrKeyRaw = 'ROW:' . $workDay . ':' . $timeNum;
    $hrKey = str_limit($hrKeyRaw, 120);
    $id = 'A' . sha1($hrKey . '|' . $workDay . '|' . $timeNum);

    $match = hr_sync_match_staff($baseCode, $staffName);
    $staff = $match['staff'];

    $sql = 'INSERT INTO hr_attendance_daily (id, hr_staff_key, base_code, staff_name, staff_id, matched_by, pb_type, identity_name, post_org_name, post_grade_name, work_day, belong_unit_org_name, dept_org_name, kq_belong_stru_name, time_num, pb, pb_sb_time, pb_xb_time, pb_time, meal_time, pb_work_hour, dk, dk_sb_time, dk_xb_time, confirm_text, confirm_sb_time, confirm_xb_time, confirm_meal_time, sj_total_time, hour_diff, manager_confirm_state, employee_confirm_state, raw_json, first_seen_at, synced_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE base_code=VALUES(base_code), staff_name=VALUES(staff_name), staff_id=VALUES(staff_id), matched_by=VALUES(matched_by), pb_type=VALUES(pb_type), identity_name=VALUES(identity_name), post_org_name=VALUES(post_org_name), post_grade_name=VALUES(post_grade_name), work_day=VALUES(work_day), belong_unit_org_name=VALUES(belong_unit_org_name), dept_org_name=VALUES(dept_org_name), kq_belong_stru_name=VALUES(kq_belong_stru_name), time_num=VALUES(time_num), pb=VALUES(pb), pb_sb_time=VALUES(pb_sb_time), pb_xb_time=VALUES(pb_xb_time), pb_time=VALUES(pb_time), meal_time=VALUES(meal_time), pb_work_hour=VALUES(pb_work_hour), dk=VALUES(dk), dk_sb_time=VALUES(dk_sb_time), dk_xb_time=VALUES(dk_xb_time), confirm_text=VALUES(confirm_text), confirm_sb_time=VALUES(confirm_sb_time), confirm_xb_time=VALUES(confirm_xb_time), confirm_meal_time=VALUES(confirm_meal_time), sj_total_time=VALUES(sj_total_time), hour_diff=VALUES(hour_diff), manager_confirm_state=VALUES(manager_confirm_state), employee_confirm_state=VALUES(employee_confirm_state), raw_json=VALUES(raw_json), synced_at=VALUES(synced_at)';
    $st = db()->prepare($sql);
    $now = now_dt();
    $st->execute(array(
        $id,
        $hrKey,
        str_limit($baseCode, 40),
        str_limit($staffName, 40),
        $staff ? (string)$staff['id'] : null,
        $match['by'],
        str_limit((string)hr_sync_row_value($row, array('pb_type', 'pbType')), 40),
        str_limit((string)hr_sync_row_value($row, array('identity_name', 'identityName')), 40),
        str_limit((string)hr_sync_row_value($row, array('post_org_name', 'postOrgName')), 60),
        str_limit((string)hr_sync_row_value($row, array('PT_POST_GRADE_NAME', 'post_grade_name', 'postGradeName')), 60),
        $workDay,
        str_limit((string)hr_sync_row_value($row, array('BELONG_UNIT_ORG_NAME', 'belong_unit_org_name')), 120),
        str_limit((string)hr_sync_row_value($row, array('DEPT_ORG_NAME', 'dept_org_name')), 120),
        str_limit((string)hr_sync_row_value($row, array('kq_belong_stru_name', 'kqBelongStruName')), 120),
        $timeNum,
        str_limit((string)hr_sync_row_value($row, array('pb')), 40),
        hr_sync_time_text(hr_sync_row_value($row, array('pbSbTime', 'pb_sb_time'))),
        hr_sync_time_text(hr_sync_row_value($row, array('pbXbTime', 'pb_xb_time'))),
        hr_sync_num(hr_sync_row_value($row, array('pbTime', 'pb_time'))),
        hr_sync_num(hr_sync_row_value($row, array('mealTime', 'meal_time'))),
        hr_sync_num(hr_sync_row_value($row, array('pbWorkHour', 'pb_work_hour'))),
        str_limit((string)hr_sync_row_value($row, array('dk')), 40),
        hr_sync_time_text(hr_sync_row_value($row, array('dkSbTime', 'dk_sb_time'))),
        hr_sync_time_text(hr_sync_row_value($row, array('dkXbTime', 'dk_xb_time'))),
        str_limit((string)hr_sync_row_value($row, array('confimr', 'confirm', 'confirm_text')), 40),
        hr_sync_time_text(hr_sync_row_value($row, array('confirmSbTime', 'confirm_sb_time'))),
        hr_sync_time_text(hr_sync_row_value($row, array('confirmXbTime', 'confirm_xb_time'))),
        hr_sync_num(hr_sync_row_value($row, array('confirmMealTime', 'confirm_meal_time'))),
        hr_sync_num(hr_sync_row_value($row, array('sjTotalTime', 'sj_total_time'))),
        hr_sync_num(hr_sync_row_value($row, array('hourdiff', 'hourDiff', 'hour_diff'))),
        str_limit((string)hr_sync_row_value($row, array('managerConfirmState', 'manager_confirm_state')), 20),
        str_limit((string)hr_sync_row_value($row, array('confirmState', 'employee_confirm_state')), 20),
        json_encode($row, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        $now,
        $now
    ));
    $n = (int)$st->rowCount();
    if ($n === 1) return array('ok' => true, 'new' => true);
    if ($n === 2) return array('ok' => true, 'new' => false);
    return array('ok' => true, 'new' => false, 'unchanged' => true);
}

/* ---------------- 同步执行 ---------------- */

function hr_sync_fetch_schedule($beginDate, $endDate, $cookie)
{
    $cfg = hr_sync_config(true);
    $stat = array('fetched' => 0, 'inserted' => 0, 'updated' => 0, 'skipped' => 0, 'errors' => array(), 'detail' => '');
    $pageSize = max(10, min(500, (int)$cfg['schedule_page_size']));
    $maxPages = max(1, min(100, (int)$cfg['max_pages']));
    $total = null;
    for ($page = 1; $page <= $maxPages; $page++) {
        try {
            list($rows, $count) = hr_sync_api_schedule($beginDate, $endDate, $page, $pageSize, $cookie);
        } catch (Throwable $e) {
            if ($e instanceof ApiException && $e->apiCode === 'HR_COOKIE_EXPIRED') throw $e;
            $stat['errors'][] = '排班第' . $page . '页：' . $e->getMessage();
            break;
        }
        if ($total === null && $count !== null) $total = $count;
        foreach ($rows as $row) {
            $stat['fetched']++;
            try {
                $r = hr_sync_upsert_schedule($row, $cfg['tree_code']);
                if (!empty($r['new'])) $stat['inserted']++;
                elseif (!empty($r['ok'])) $stat['updated']++;
            } catch (Throwable $e) {
                $stat['errors'][] = '排班入库失败：' . $e->getMessage();
            }
        }
        if (count($rows) < $pageSize) break;
        if ($total !== null && $stat['fetched'] >= $total) break;
    }
    $stat['detail'] = $beginDate . ' 至 ' . $endDate;
    return $stat;
}

/* 返回 array('ok'=>bool,'processing'=>bool,'message'=>string) */
function hr_sync_fetch_attendance_day($day, $cookie, &$stat)
{
    $cfg = hr_sync_config(true);
    $pageSize = max(10, min(500, (int)$cfg['attendance_page_size']));
    $maxPages = max(1, min(100, (int)$cfg['max_pages']));

    try {
        list($rows, $count) = hr_sync_api_attendance($day, 1, $pageSize, $cookie);
    } catch (Throwable $e) {
        throw $e;
    }

    if (count($rows) === 0 && ($count === null || $count === 0)) {
        $stats = hr_sync_api_stats($cookie);
        if ($stats['total'] > 0) {
            return array('ok' => true, 'processing' => true, 'message' => '统计处理中（待处理 ' . $stats['total'] . ' 条）');
        }
        if ($stats['state'] !== '' && $stats['state'] !== '1') {
            return array('ok' => true, 'processing' => true, 'message' => '统计状态异常：' . ($stats['message'] !== '' ? $stats['message'] : ('state=' . $stats['state'])));
        }
        return array('ok' => true, 'processing' => false, 'message' => '无数据');
    }

    $total = $count;
    $dayFetched = 0;
    for ($page = 1; $page <= $maxPages; $page++) {
        if ($page > 1) {
            try {
                list($rows, $count) = hr_sync_api_attendance($day, $page, $pageSize, $cookie);
            } catch (Throwable $e) {
                throw $e;
            }
        }
        foreach ($rows as $row) {
            $dayFetched++;
            $stat['fetched']++;
            try {
                $r = hr_sync_upsert_attendance($row);
                if (!empty($r['new'])) $stat['inserted']++;
                elseif (!empty($r['ok'])) $stat['updated']++;
            } catch (Throwable $e) {
                $stat['errors'][] = '考勤入库失败：' . $e->getMessage();
            }
        }
        if (count($rows) < $pageSize) break;
        if ($total !== null && $dayFetched >= (int)$total) break;
    }
    return array('ok' => true, 'processing' => false, 'message' => '');
}

function hr_sync_fetch_attendance_days($days, $cookie)
{
    $stat = array('fetched' => 0, 'inserted' => 0, 'updated' => 0, 'skipped' => 0, 'errors' => array(), 'detail' => '', 'skippedDays' => array());
    foreach ($days as $day) {
        try {
            $r = hr_sync_fetch_attendance_day($day, $cookie, $stat);
        } catch (Throwable $e) {
            if ($e instanceof ApiException && $e->apiCode === 'HR_COOKIE_EXPIRED') throw $e;
            $stat['errors'][] = $day . '：' . $e->getMessage();
            hr_sync_skip_record($day, '同步失败：' . $e->getMessage());
            continue;
        }
        if (!empty($r['processing'])) {
            $stat['skipped']++;
            $stat['skippedDays'][] = $day;
            hr_sync_skip_record($day, $r['message']);
        } else {
            hr_sync_skip_resolve($day);
        }
    }
    $stat['detail'] = implode('、', $days);
    return $stat;
}

/* ---------------- 状态 / 日志 / 跳过记录 ---------------- */

function hr_sync_state_start($task)
{
    if (!hr_sync_tables_ready()) return;
    try {
        $st = db()->prepare('INSERT INTO hr_sync_state (task, last_started_at, last_finished_at, last_success_at, last_error, last_duration_ms, last_fetched, last_inserted, last_updated, last_skipped, last_detail) VALUES (?,?,NULL,NULL,\'\',0,0,0,0,0,\'\') ON DUPLICATE KEY UPDATE last_started_at=VALUES(last_started_at)');
        $st->execute(array($task, now_dt()));
    } catch (Throwable $e) {
        error_log('hr_sync state start failed: ' . $e->getMessage());
    }
}

function hr_sync_state_finish($task, $ok, $stat, $error, $startedAt)
{
    if (!hr_sync_tables_ready()) return;
    $duration = (int)round((microtime(true) - $startedAt) * 1000);
    $error = str_limit((string)$error, 500);
    try {
        $st = db()->prepare('INSERT INTO hr_sync_state (task, last_started_at, last_finished_at, last_success_at, last_error, last_duration_ms, last_fetched, last_inserted, last_updated, last_skipped, last_detail) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE last_finished_at=VALUES(last_finished_at), last_success_at=IF(VALUES(last_success_at) IS NULL, last_success_at, VALUES(last_success_at)), last_error=VALUES(last_error), last_duration_ms=VALUES(last_duration_ms), last_fetched=VALUES(last_fetched), last_inserted=VALUES(last_inserted), last_updated=VALUES(last_updated), last_skipped=VALUES(last_skipped), last_detail=VALUES(last_detail)');
        $st->execute(array(
            $task,
            date('Y-m-d H:i:s', (int)$startedAt),
            now_dt(),
            $ok ? now_dt() : null,
            $error,
            $duration,
            isset($stat['fetched']) ? (int)$stat['fetched'] : 0,
            isset($stat['inserted']) ? (int)$stat['inserted'] : 0,
            isset($stat['updated']) ? (int)$stat['updated'] : 0,
            isset($stat['skipped']) ? (int)$stat['skipped'] : 0,
            str_limit(isset($stat['detail']) ? (string)$stat['detail'] : '', 500)
        ));
    } catch (Throwable $e) {
        error_log('hr_sync state finish failed: ' . $e->getMessage());
    }
    hr_sync_log_write($task, $ok, $stat, $error, $duration);
}

function hr_sync_log_write($task, $ok, $stat, $message, $duration)
{
    if (!hr_sync_tables_ready()) return;
    try {
        $st = db()->prepare('INSERT INTO hr_sync_logs (task, ok, fetched, inserted, updated, skipped, duration_ms, message, created_at) VALUES (?,?,?,?,?,?,?,?,?)');
        $st->execute(array(
            $task,
            $ok ? 1 : 0,
            isset($stat['fetched']) ? (int)$stat['fetched'] : 0,
            isset($stat['inserted']) ? (int)$stat['inserted'] : 0,
            isset($stat['updated']) ? (int)$stat['updated'] : 0,
            isset($stat['skipped']) ? (int)$stat['skipped'] : 0,
            (int)$duration,
            str_limit((string)$message, 500),
            now_dt()
        ));
        if (mt_rand(1, 20) === 1) {
            db()->exec('DELETE FROM hr_sync_logs WHERE created_at < DATE_SUB(NOW(), INTERVAL 30 DAY)');
        }
    } catch (Throwable $e) {
        error_log('hr_sync log write failed: ' . $e->getMessage());
    }
}

function hr_sync_state_all()
{
    if (!hr_sync_tables_ready()) return array();
    try {
        return db()->query('SELECT * FROM hr_sync_state ORDER BY task')->fetchAll();
    } catch (Throwable $e) {
        return array();
    }
}

function hr_sync_state_out($r)
{
    if (!$r) return null;
    return array(
        'task' => (string)$r['task'],
        'lastStartedAt' => iso($r['last_started_at']),
        'lastFinishedAt' => iso($r['last_finished_at']),
        'lastSuccessAt' => iso($r['last_success_at']),
        'lastError' => (string)$r['last_error'],
        'lastDurationMs' => (int)$r['last_duration_ms'],
        'lastFetched' => (int)$r['last_fetched'],
        'lastInserted' => (int)$r['last_inserted'],
        'lastUpdated' => (int)$r['last_updated'],
        'lastSkipped' => (int)$r['last_skipped'],
        'lastDetail' => (string)$r['last_detail']
    );
}

function hr_sync_log_out($r)
{
    return array(
        'id' => (int)$r['id'],
        'task' => (string)$r['task'],
        'ok' => (bool)$r['ok'],
        'fetched' => (int)$r['fetched'],
        'inserted' => (int)$r['inserted'],
        'updated' => (int)$r['updated'],
        'skipped' => (int)$r['skipped'],
        'durationMs' => (int)$r['duration_ms'],
        'message' => (string)$r['message'],
        'createdAt' => iso($r['created_at'])
    );
}

function hr_sync_logs($limit = 100)
{
    if (!hr_sync_tables_ready()) return array();
    $limit = max(1, min(500, (int)$limit));
    try {
        $rows = db()->query('SELECT * FROM hr_sync_logs ORDER BY id DESC LIMIT ' . $limit)->fetchAll();
        return array_map('hr_sync_log_out', $rows);
    } catch (Throwable $e) {
        return array();
    }
}

function hr_sync_skip_record($day, $reason)
{
    if (!hr_sync_tables_ready()) return;
    try {
        $st = db()->prepare('INSERT INTO hr_sync_skips (work_day, reason, attempts, first_seen_at, last_seen_at, resolved_at) VALUES (?,?,1,NOW(),NOW(),NULL) ON DUPLICATE KEY UPDATE reason=VALUES(reason), attempts=attempts+1, last_seen_at=NOW(), resolved_at=NULL');
        $st->execute(array($day, str_limit($reason, 255)));
    } catch (Throwable $e) {
        error_log('hr_sync skip record failed: ' . $e->getMessage());
    }
}

function hr_sync_skip_resolve($day)
{
    if (!hr_sync_tables_ready()) return;
    try {
        $st = db()->prepare('UPDATE hr_sync_skips SET resolved_at=NOW(), last_seen_at=NOW() WHERE work_day = ? AND resolved_at IS NULL');
        $st->execute(array($day));
    } catch (Throwable $e) {
        /* 忽略 */
    }
}

function hr_sync_pending_skips()
{
    if (!hr_sync_tables_ready()) return array();
    try {
        $rows = db()->query('SELECT * FROM hr_sync_skips WHERE resolved_at IS NULL ORDER BY work_day ASC LIMIT 100')->fetchAll();
        $out = array();
        foreach ($rows as $r) {
            $out[] = array(
                'workDay' => (string)$r['work_day'],
                'reason' => (string)$r['reason'],
                'attempts' => (int)$r['attempts'],
                'firstSeenAt' => iso($r['first_seen_at']),
                'lastSeenAt' => iso($r['last_seen_at'])
            );
        }
        return $out;
    } catch (Throwable $e) {
        return array();
    }
}

function hr_sync_set_cookie_error($message)
{
    if (!hr_sync_tables_ready()) return;
    try {
        $st = db()->prepare('UPDATE hr_sync_config SET last_cookie_error = ? WHERE id = 1');
        $st->execute(array(str_limit($message, 255)));
        hr_sync_config_reset();
    } catch (Throwable $e) {
        /* 忽略 */
    }
}

function hr_sync_clear_cookie_error()
{
    if (!hr_sync_tables_ready()) return;
    try {
        db()->exec("UPDATE hr_sync_config SET last_cookie_error = '' WHERE id = 1");
        hr_sync_config_reset();
    } catch (Throwable $e) {
        /* 忽略 */
    }
}

/* ---------------- 调度判断 / 锁 / 入口 Token ---------------- */

function hr_sync_due($task, $cfg = null)
{
    if ($cfg === null) $cfg = hr_sync_config(false);
    if ($task === 'keepalive') $interval = (int)$cfg['keepalive_interval_sec'];
    elseif ($task === 'schedule') $interval = (int)$cfg['schedule_interval_sec'];
    else $interval = (int)$cfg['attendance_interval_sec'];
    $interval = max(60, $interval);
    $state = null;
    if (hr_sync_tables_ready()) {
        try {
            $st = db()->prepare('SELECT last_started_at, last_error FROM hr_sync_state WHERE task = ?');
            $st->execute(array($task));
            $state = $st->fetch();
        } catch (Throwable $e) {
            $state = null;
        }
    }
    if (!$state || empty($state['last_started_at'])) return true;
    $last = strtotime($state['last_started_at']);
    if (!$last) return true;
    /* 上次失败时用更短的 5 分钟重试间隔；Cookie/登录类错误按正常间隔，避免频繁无效请求 */
    $err = (string)$state['last_error'];
    if ($err !== '' && strpos($err, 'Cookie') === false && strpos($err, '登录') === false) {
        return (time() - $last) >= 300;
    }
    return (time() - $last) >= $interval;
}

function hr_sync_acquire_lock($name)
{
    $file = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'store_hr_sync_' . md5(APP_ROOT) . '_' . preg_replace('/[^a-z0-9_]/i', '', $name) . '.lock';
    $fh = @fopen($file, 'c');
    if (!$fh) return null;
    if (!flock($fh, LOCK_EX | LOCK_NB)) {
        fclose($fh);
        return false;
    }
    return $fh;
}

function hr_sync_release_lock($fh)
{
    if (is_resource($fh)) {
        flock($fh, LOCK_UN);
        fclose($fh);
    }
}

function hr_sync_entry_token()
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

function hr_sync_valid_date($v)
{
    $v = trim((string)$v);
    return preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) ? $v : '';
}

function hr_sync_resolve_schedule_range($cfg, $opts)
{
    $begin = isset($opts['beginDate']) ? hr_sync_valid_date($opts['beginDate']) : '';
    $end = isset($opts['endDate']) ? hr_sync_valid_date($opts['endDate']) : '';
    if ($begin !== '' && $end !== '') {
        if ($begin > $end) throw new ApiException('排班开始日期不能晚于结束日期', 'HR_SYNC_BAD_DATE', 400);
        if ((strtotime($end) - strtotime($begin)) > 62 * 86400) throw new ApiException('排班日期范围最多 62 天', 'HR_SYNC_BAD_DATE', 400);
        return array($begin, $end);
    }
    $back = max(0, min(31, (int)$cfg['schedule_lookback_days']));
    $ahead = max(0, min(31, (int)$cfg['schedule_ahead_days']));
    $begin = date('Y-m-d', strtotime('-' . $back . ' days'));
    $end = date('Y-m-d', strtotime('+' . $ahead . ' days'));
    return array($begin, $end);
}

function hr_sync_resolve_attendance_days($cfg, $opts)
{
    $day = isset($opts['day']) ? hr_sync_valid_date($opts['day']) : '';
    if ($day !== '') return array($day);

    $begin = isset($opts['beginDate']) ? hr_sync_valid_date($opts['beginDate']) : '';
    $end = isset($opts['endDate']) ? hr_sync_valid_date($opts['endDate']) : '';
    if ($begin !== '' && $end !== '') {
        if ($begin > $end) throw new ApiException('考勤开始日期不能晚于结束日期', 'HR_SYNC_BAD_DATE', 400);
        $days = array();
        $cursor = strtotime($begin);
        $last = strtotime($end);
        if (($last - $cursor) > 31 * 86400) throw new ApiException('考勤日期范围最多 31 天', 'HR_SYNC_BAD_DATE', 400);
        while ($cursor <= $last) {
            $days[] = date('Y-m-d', $cursor);
            $cursor += 86400;
        }
        return $days;
    }

    $n = max(1, min(31, (int)$cfg['attendance_lookback_days']));
    $days = array();
    for ($i = 0; $i < $n; $i++) $days[] = date('Y-m-d', strtotime('-' . $i . ' days'));

    /* 把仍在「统计中」的日期一并纳入补拉，避免超出回补窗口后一直不重试 */
    $floor = date('Y-m-d', strtotime('-31 days'));
    $today = date('Y-m-d');
    foreach (hr_sync_pending_skips() as $p) {
        $d = isset($p['workDay']) ? (string)$p['workDay'] : '';
        if ($d !== '' && $d >= $floor && $d <= $today) $days[] = $d;
    }
    $days = array_values(array_unique($days));
    sort($days);
    return $days;
}

/**
 * 执行一次同步。$force=true 时忽略“是否启用”和间隔。
 * $tasks 可传 array('schedule')、array('attendance')、array('keepalive') 或组合。
 * $opts 支持 beginDate / endDate / day，用于后台手动指定范围。
 */
function hr_sync_tick($force = false, $tasks = array('schedule', 'attendance', 'keepalive'), $opts = array())
{
    $out = array('ok' => true, 'time' => now_dt(), 'tasks' => array());
    if (!hr_sync_tables_ready()) {
        return array('ok' => false, 'time' => now_dt(), 'error' => 'HR_SYNC_TABLE_MISSING', 'tasks' => array());
    }
    $cfg = hr_sync_config(true);
    if (!$force && !$cfg['enabled']) {
        return array('ok' => true, 'skipped' => true, 'reason' => '同步未启用', 'tasks' => array());
    }
    if ($cfg['cookie'] === '') {
        $msg = 'HR 平台登录 Cookie 未配置，请在后台上传 Cookie';
        hr_sync_set_cookie_error($msg);
        hr_sync_notify_cookie_invalid($msg);
        return array('ok' => false, 'time' => now_dt(), 'error' => 'HR_COOKIE_MISSING', 'message' => $msg, 'tasks' => array());
    }

    $lock = hr_sync_acquire_lock('tick');
    if ($lock === false) {
        return array('ok' => true, 'skipped' => true, 'reason' => '上一次 HR 同步仍在执行', 'tasks' => array());
    }

    try {
        foreach ($tasks as $task) {
            if ($task !== 'schedule' && $task !== 'attendance' && $task !== 'keepalive') continue;
            if (!$force && !hr_sync_due($task, $cfg)) {
                $out['tasks'][$task] = array('skipped' => true, 'reason' => '未到间隔');
                continue;
            }
            hr_sync_state_start($task);
            $started = microtime(true);
            try {
                if ($task === 'schedule') {
                    list($begin, $end) = hr_sync_resolve_schedule_range($cfg, $opts);
                    $stat = hr_sync_fetch_schedule($begin, $end, $cfg['cookie']);
                } elseif ($task === 'attendance') {
                    $days = hr_sync_resolve_attendance_days($cfg, $opts);
                    $stat = hr_sync_fetch_attendance_days($days, $cfg['cookie']);
                } else {
                    $ka = hr_sync_keepalive($cfg['cookie']);
                    $stat = array(
                        'fetched' => isset($ka['fetched']) ? (int)$ka['fetched'] : 0,
                        'inserted' => 0,
                        'updated' => 0,
                        'skipped' => !empty($ka['skipped']) ? 1 : 0,
                        'errors' => isset($ka['errors']) ? $ka['errors'] : array(),
                        'detail' => isset($ka['detail']) ? $ka['detail'] : ''
                    );
                    if (!empty($ka['cookieExpired'])) $stat['cookieExpired'] = true;
                    if (!empty($ka['skipped'])) $stat['skippedTask'] = true;
                }
                $errText = implode('；', array_slice($stat['errors'], 0, 5));
                $ok = empty($stat['errors']);
                hr_sync_state_finish($task, $ok, $stat, $errText, $started);
                if ($ok && empty($stat['skippedTask'])) {
                    hr_sync_clear_cookie_error();
                    hr_sync_notify_cookie_recovered($task . ' 任务请求成功');
                } elseif (!empty($stat['cookieExpired'])) {
                    hr_sync_notify_cookie_invalid($errText);
                }
                $out['tasks'][$task] = $stat;
                if (!$ok) $out['ok'] = false;
            } catch (Throwable $e) {
                $stat = array('fetched' => 0, 'inserted' => 0, 'updated' => 0, 'skipped' => 0, 'errors' => array($e->getMessage()), 'detail' => '');
                $msg = $e->getMessage();
                if ($e instanceof ApiException && $e->apiCode === 'HR_COOKIE_EXPIRED') {
                    $msg = 'HR 平台登录 Cookie 已失效，请重新从浏览器获取并保存 Cookie';
                    hr_sync_set_cookie_error($msg);
                    hr_sync_notify_cookie_invalid($msg);
                    $stat['cookieExpired'] = true;
                }
                hr_sync_state_finish($task, false, $stat, $msg, $started);
                $out['ok'] = false;
                $out['tasks'][$task] = $stat;
            }
        }
    } finally {
        hr_sync_release_lock($lock);
    }

    return $out;
}

/* ---------------- 连接测试 ---------------- */

function hr_sync_probe($cookieOverride = '')
{
    hr_sync_require_tables();
    $cfg = hr_sync_config(true);
    $override = hr_sync_clean_cookie($cookieOverride);
    $cookie = $override !== '' ? $override : $cfg['cookie'];
    if ($cookie === '') throw new ApiException('请先粘贴并保存 HR 平台登录 Cookie', 'HR_COOKIE_MISSING', 400);

    $today = date('Y-m-d');
    try {
        list($rows, $count) = hr_sync_api_schedule($today, $today, 1, 1, $cookie);
        $stats = hr_sync_api_stats($cookie);
    } catch (Throwable $e) {
        $msg = $e->getMessage();
        if ($e instanceof ApiException && $e->apiCode === 'HR_COOKIE_EXPIRED') {
            $msg = 'HR 平台登录 Cookie 已失效，请重新从浏览器获取并保存 Cookie';
            /* 仅当测试的是已保存 Cookie 时才写入全局失效提示并通知，避免误伤 */
            if ($override === '' || $override === $cfg['cookie']) {
                hr_sync_set_cookie_error($msg);
                hr_sync_notify_cookie_invalid($msg);
            }
            throw new ApiException($msg, 'HR_COOKIE_EXPIRED', 401);
        }
        throw $e;
    }
    if ($override === '' || $override === $cfg['cookie']) {
        hr_sync_clear_cookie_error();
        hr_sync_notify_cookie_recovered('连接测试成功');
    }
    return array(
        'ok' => true,
        'orgAlias' => $cfg['org_alias'],
        'scheduleRows' => count($rows),
        'scheduleTotal' => $count !== null ? (int)$count : count($rows),
        'pendingStats' => (int)$stats['total'],
        'checkedAt' => now_dt()
    );
}

/* ---------------- 登录保活与失效通知 ---------------- */

function hr_sync_webhook_post_json($url, $payload)
{
    $url = hr_sync_validate_webhook_url($url);
    $body = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($body === false) throw new ApiException('通知内容编码失败', 'HR_WEBHOOK_ENCODE_FAILED', 500);

    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, array(
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_TIMEOUT => 8,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_HTTPHEADER => array('Content-Type: application/json; charset=utf-8')
        ));
        $raw = curl_exec($ch);
        $err = curl_error($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($raw === false) throw new ApiException('通知 Webhook 请求失败：' . $err, 'HR_WEBHOOK_HTTP_FAILED', 502);
        if ($status < 200 || $status >= 300) throw new ApiException('通知 Webhook 返回 HTTP ' . $status, 'HR_WEBHOOK_HTTP_FAILED', 502);
        $json = json_decode($raw, true);
        return is_array($json) ? $json : array();
    }

    $ctx = stream_context_create(array('http' => array(
        'method' => 'POST',
        'header' => "Content-Type: application/json; charset=utf-8\r\n",
        'content' => $body,
        'timeout' => 8,
        'ignore_errors' => true
    )));
    $raw = @file_get_contents($url, false, $ctx);
    if ($raw === false) throw new ApiException('通知 Webhook 请求失败', 'HR_WEBHOOK_HTTP_FAILED', 502);
    $status = 0;
    if (isset($http_response_header) && is_array($http_response_header)) {
        foreach ($http_response_header as $h) {
            if (preg_match('#^HTTP/\S+\s+(\d{3})#', $h, $m)) $status = (int)$m[1];
        }
    }
    if ($status < 200 || $status >= 300) throw new ApiException('通知 Webhook 返回 HTTP ' . $status, 'HR_WEBHOOK_HTTP_FAILED', 502);
    $json = json_decode($raw, true);
    return is_array($json) ? $json : array();
}

function hr_sync_webhook_send($cfg, $text)
{
    if (!hr_sync_webhook_ready($cfg)) {
        return array('ok' => false, 'skipped' => true, 'message' => '未配置通知 Webhook');
    }
    $type = (string)$cfg['webhook_type'];
    if ($type === 'wecom') {
        $payload = array('msgtype' => 'text', 'text' => array('content' => $text));
    } elseif ($type === 'feishu') {
        $payload = array('msg_type' => 'text', 'content' => array('text' => $text));
    } else {
        return array('ok' => false, 'skipped' => true, 'message' => '通知类型未配置');
    }

    $last = null;
    for ($i = 0; $i < 2; $i++) {
        try {
            $res = hr_sync_webhook_post_json($cfg['webhook'], $payload);
            if ($type === 'wecom' && isset($res['errcode']) && (int)$res['errcode'] !== 0) {
                throw new ApiException('企业微信通知失败：' . (isset($res['errmsg']) ? $res['errmsg'] : '未知错误'), 'HR_WEBHOOK_API_FAILED', 502);
            }
            if ($type === 'feishu') {
                $code = isset($res['code']) ? $res['code'] : (isset($res['StatusCode']) ? $res['StatusCode'] : 0);
                if ((int)$code !== 0) {
                    throw new ApiException('飞书通知失败：' . (isset($res['msg']) ? $res['msg'] : '未知错误'), 'HR_WEBHOOK_API_FAILED', 502);
                }
            }
            return array('ok' => true, 'message' => '已发送');
        } catch (Throwable $e) {
            $last = $e;
            if (!($e instanceof ApiException) || $e->apiCode !== 'HR_WEBHOOK_HTTP_FAILED') break;
            if ($i === 0) usleep(500000);
        }
    }
    throw $last;
}

function hr_sync_notice_update($fields)
{
    if (!hr_sync_tables_ready() || !is_array($fields) || !$fields) return;
    $allowed = array('notice_state', 'last_invalid_notice_day', 'last_notice_at', 'webhook_last_error');
    $sets = array();
    $args = array();
    foreach ($fields as $k => $v) {
        if (!in_array($k, $allowed, true)) continue;
        $sets[] = $k . ' = ?';
        $args[] = $v;
    }
    if (!$sets) return;
    $args[] = 1;
    try {
        $st = db()->prepare('UPDATE hr_sync_config SET ' . implode(', ', $sets) . ' WHERE id = ?');
        $st->execute($args);
        hr_sync_config_reset();
    } catch (Throwable $e) {
        /* 忽略 */
    }
}

function hr_sync_notify_cookie_invalid($reason)
{
    $cfg = hr_sync_config(true);
    if (!hr_sync_webhook_ready($cfg)) {
        return array('ok' => false, 'skipped' => true, 'message' => '未配置通知 Webhook');
    }
    $today = date('Y-m-d');
    if ((string)$cfg['last_invalid_notice_day'] === $today) {
        hr_sync_notice_update(array('notice_state' => 'invalid'));
        return array('ok' => true, 'skipped' => true, 'message' => '今日已发送过失效通知');
    }
    $lastAt = $cfg['last_notice_at'] !== '' ? strtotime($cfg['last_notice_at']) : 0;
    if ($cfg['webhook_last_error'] !== '' && $lastAt && (time() - $lastAt) < 3600) {
        return array('ok' => false, 'skipped' => true, 'message' => '上次通知失败，1 小时内不重复尝试');
    }

    $text = "【HR 同步】登录 Cookie 已失效\n"
        . "时间：" . now_dt() . "\n"
        . "门店：" . (string)$cfg['org_alias'] . "\n"
        . "原因：" . str_limit($reason, 200) . "\n"
        . "处理：请登录 HR 平台手动完成滑块，重新复制 Cookie 并在后台「HR 同步」保存。";
    try {
        hr_sync_webhook_send($cfg, $text);
        hr_sync_notice_update(array(
            'notice_state' => 'invalid',
            'last_invalid_notice_day' => $today,
            'last_notice_at' => now_dt(),
            'webhook_last_error' => ''
        ));
        return array('ok' => true, 'message' => '已发送失效通知');
    } catch (Throwable $e) {
        hr_sync_notice_update(array(
            'notice_state' => 'invalid',
            'last_notice_at' => now_dt(),
            'webhook_last_error' => str_limit($e->getMessage(), 500)
        ));
        return array('ok' => false, 'message' => $e->getMessage());
    }
}

function hr_sync_notify_cookie_recovered($detail)
{
    $cfg = hr_sync_config(true);
    if (!hr_sync_webhook_ready($cfg) || (string)$cfg['notice_state'] !== 'invalid') {
        return array('ok' => true, 'skipped' => true, 'message' => '无需发送恢复通知');
    }
    $text = "【HR 同步】登录 Cookie 已恢复\n"
        . "时间：" . now_dt() . "\n"
        . "门店：" . (string)$cfg['org_alias'] . "\n"
        . "说明：" . str_limit($detail, 200) . "，同步任务已恢复正常。";
    try {
        hr_sync_webhook_send($cfg, $text);
        hr_sync_notice_update(array(
            'notice_state' => 'recovered',
            'last_notice_at' => now_dt(),
            'webhook_last_error' => ''
        ));
        return array('ok' => true, 'message' => '已发送恢复通知');
    } catch (Throwable $e) {
        hr_sync_notice_update(array(
            'last_notice_at' => now_dt(),
            'webhook_last_error' => str_limit($e->getMessage(), 500)
        ));
        return array('ok' => false, 'message' => $e->getMessage());
    }
}

function hr_sync_keepalive($cookieOverride = '')
{
    $cfg = hr_sync_config(true);
    if (empty($cfg['keepalive_enabled'])) {
        return array('ok' => true, 'skipped' => true, 'message' => '登录保活未启用', 'fetched' => 0, 'inserted' => 0, 'updated' => 0, 'skippedRows' => 0, 'errors' => array(), 'detail' => '');
    }
    $cookie = $cookieOverride !== '' ? hr_sync_clean_cookie($cookieOverride) : $cfg['cookie'];
    if ($cookie === '') {
        $msg = 'HR 平台登录 Cookie 为空，无法保活';
        hr_sync_set_cookie_error($msg);
        return array('ok' => false, 'cookieExpired' => true, 'message' => $msg, 'fetched' => 0, 'inserted' => 0, 'updated' => 0, 'skippedRows' => 0, 'errors' => array($msg), 'detail' => '登录保活失败');
    }
    try {
        $stats = hr_sync_api_stats($cookie, true);
        hr_sync_clear_cookie_error();
        return array(
            'ok' => true,
            'message' => '登录态已续期',
            'fetched' => 1,
            'inserted' => 0,
            'updated' => 0,
            'skippedRows' => 0,
            'errors' => array(),
            'detail' => '登录保活成功（统计待处理 ' . (int)$stats['total'] . ' 条）'
        );
    } catch (Throwable $e) {
        if ($e instanceof ApiException && $e->apiCode === 'HR_COOKIE_EXPIRED') {
            $msg = 'HR 平台登录 Cookie 已失效，请重新从浏览器获取并保存 Cookie';
            hr_sync_set_cookie_error($msg);
            return array('ok' => false, 'cookieExpired' => true, 'message' => $msg, 'fetched' => 0, 'inserted' => 0, 'updated' => 0, 'skippedRows' => 0, 'errors' => array($msg), 'detail' => '登录保活失败');
        }
        return array('ok' => false, 'message' => $e->getMessage(), 'fetched' => 0, 'inserted' => 0, 'updated' => 0, 'skippedRows' => 0, 'errors' => array($e->getMessage()), 'detail' => '登录保活失败');
    }
}

/* ---------------- 展示数据 ---------------- */

function hr_sync_can_view_all_attendance($acc, $staff = null)
{
    if (!$acc) return false;
    if (in_array($acc['role'], array('admin', 'superadmin'), true)) return true;
    if ($staff === null && !empty($acc['staff_id'])) $staff = staff_by_id($acc['staff_id']);
    if (!$staff) return false;
    $pos = function_exists('normalize_position') ? normalize_position($staff['position']) : (string)$staff['position'];
    return in_array($pos, array('店长', '店助'), true);
}

function hr_sync_attendance_source()
{
    $syncedAt = '';
    if (hr_sync_tables_ready()) {
        try {
            $row = db()->query('SELECT MAX(synced_at) AS t FROM hr_attendance_daily')->fetch();
            if ($row && $row['t']) $syncedAt = (string)$row['t'];
        } catch (Throwable $e) {
            $syncedAt = '';
        }
    }
    return array(
        'name' => 'HR 平台门店考勤日报',
        'type' => 'hr',
        'syncedAt' => $syncedAt ? iso($syncedAt) : ''
    );
}

function hr_sync_attendance_staff_days($staffId, $month)
{
    if (!hr_sync_tables_ready()) return null;
    $month = preg_match('/^\d{4}-\d{2}$/', (string)$month) ? (string)$month : date('Y-m');
    try {
        $staff = staff_by_id($staffId);
        $sql = 'SELECT * FROM hr_attendance_daily WHERE (staff_id = ?';
        $args = array((string)$staffId);
        if ($staff) {
            foreach (array('feishu_emp_no', 'emp_no') as $k) {
                $code = strtoupper(hr_sync_clean_key(isset($staff[$k]) ? $staff[$k] : ''));
                if ($code !== '') {
                    $sql .= ' OR (staff_id IS NULL AND UPPER(base_code) = ?)';
                    $args[] = $code;
                }
            }
            $name = hr_sync_clean_key($staff['name']);
            if ($name !== '') {
                $sql .= ' OR (staff_id IS NULL AND staff_name = ?)';
                $args[] = $name;
            }
        }
        $sql .= ') AND work_day LIKE ? ORDER BY work_day DESC, time_num ASC';
        $args[] = $month . '-%';
        $st = db()->prepare($sql);
        $st->execute($args);
        $rows = $st->fetchAll();
    } catch (Throwable $e) {
        return null;
    }
    if (!$rows) {
        /* 本月已有 HR 同步数据但该员工无记录时，返回空结构，避免回退到旧的手工导入数据 */
        try {
            $chk = db()->prepare('SELECT COUNT(*) AS n FROM hr_attendance_daily WHERE work_day LIKE ?');
            $chk->execute(array($month . '-%'));
            $cnt = $chk->fetch();
            if (!$cnt || (int)$cnt['n'] === 0) return null;
        } catch (Throwable $e) {
            return null;
        }
        return array(
            'month' => $month,
            'source' => hr_sync_attendance_source(),
            'summary' => array('workDays' => 0, 'totalHours' => 0, 'abnormalCount' => 0),
            'days' => array()
        );
    }

    $days = array();
    foreach ($rows as $r) {
        $date = (string)$r['work_day'];
        if (!isset($days[$date])) {
            $days[$date] = array('date' => $date, 'totalHours' => 0, 'abnormal' => false, 'segments' => array());
        }
        $diff = round((float)$r['hour_diff'], 2);
        $tags = array();
        if (abs($diff) > 0.001) {
            $tags[] = array('text' => '工时差异 ' . ($diff > 0 ? '+' : '') . $diff . ' 小时', 'cls' => $diff > 0 ? 'warn' : 'danger');
        }
        $managerState = (string)$r['manager_confirm_state'];
        $employeeState = (string)$r['employee_confirm_state'];
        if ($managerState !== '' && !hr_sync_confirm_ok($managerState)) $tags[] = array('text' => '店长未确认', 'cls' => 'warn');
        if ($employeeState !== '' && !hr_sync_confirm_ok($employeeState)) $tags[] = array('text' => '员工未确认', 'cls' => 'warn');
        $actual = round((float)$r['sj_total_time'], 2);
        $days[$date]['totalHours'] = round($days[$date]['totalHours'] + $actual, 2);
        if (count($tags)) $days[$date]['abnormal'] = true;

        $seg = array(
            'id' => (string)$r['id'],
            'staffId' => (string)$r['staff_id'],
            'staffName' => (string)$r['staff_name'],
            'empNo' => (string)$r['base_code'],
            'workDate' => $date,
            'segmentNo' => max(1, (int)$r['time_num']),
            'storeCode' => '',
            'storeName' => (string)$r['kq_belong_stru_name'],
            'position' => (string)$r['post_org_name'],
            'employmentType' => (string)$r['identity_name'],
            'scheduleType' => (string)$r['pb_type'],
            'plannedIn' => (string)$r['pb_sb_time'],
            'plannedOut' => (string)$r['pb_xb_time'],
            'plannedHours' => (float)$r['pb_time'],
            'mealHours' => (float)$r['meal_time'],
            'plannedWorkHours' => (float)$r['pb_work_hour'],
            'clockIn' => (string)$r['dk_sb_time'],
            'clockOut' => (string)$r['dk_xb_time'],
            'confirmIn' => (string)$r['confirm_sb_time'],
            'confirmOut' => (string)$r['confirm_xb_time'],
            'confirmMealHours' => (float)$r['confirm_meal_time'],
            'actualHours' => $actual,
            'hourDiff' => $diff,
            'managerConfirm' => $managerState,
            'employeeConfirm' => $employeeState,
            'tags' => $tags
        );
        $days[$date]['segments'][] = $seg;
    }

    ksort($days);
    $list = array();
    $totalHours = 0;
    $abnormal = 0;
    foreach ($days as $d) {
        usort($d['segments'], function ($a, $b) { return $a['segmentNo'] - $b['segmentNo']; });
        $totalHours = round($totalHours + $d['totalHours'], 2);
        foreach ($d['segments'] as $s) {
            if (count($s['tags'])) $abnormal++;
        }
        $list[] = $d;
    }
    $list = array_reverse($list);

    return array(
        'month' => $month,
        'source' => hr_sync_attendance_source(),
        'summary' => array('workDays' => count($list), 'totalHours' => $totalHours, 'abnormalCount' => $abnormal),
        'days' => $list
    );
}

function hr_sync_attendance_flat($month, $day = '', $staffId = '')
{
    if (!hr_sync_tables_ready()) return array();
    $month = preg_match('/^\d{4}-\d{2}$/', (string)$month) ? (string)$month : date('Y-m');
    $day = hr_sync_valid_date($day);
    $sql = 'SELECT a.*, s.name AS sys_staff_name, s.emp_no AS sys_emp_no, s.position AS sys_position FROM hr_attendance_daily a LEFT JOIN staff s ON s.id = a.staff_id WHERE 1=1';
    $args = array();
    if ($day !== '') {
        $sql .= ' AND a.work_day = ?';
        $args[] = $day;
    } else {
        $sql .= ' AND a.work_day LIKE ?';
        $args[] = $month . '-%';
    }
    if ($staffId !== '') {
        $sql .= ' AND a.staff_id = ?';
        $args[] = $staffId;
    }
    $sql .= ' ORDER BY a.work_day DESC, a.time_num ASC, a.staff_name ASC LIMIT 5000';
    $st = db()->prepare($sql);
    $st->execute($args);
    $rows = $st->fetchAll();
    $out = array();
    foreach ($rows as $r) {
        $out[] = array(
            'id' => (string)$r['id'],
            'workDate' => (string)$r['work_day'],
            'empNo' => (string)$r['base_code'],
            'staffName' => (string)$r['staff_name'],
            'staffId' => (string)$r['staff_id'],
            'matched' => (string)$r['staff_id'] !== '',
            'matchedBy' => (string)$r['matched_by'],
            'position' => (string)$r['post_org_name'],
            'employmentType' => (string)$r['identity_name'],
            'scheduleType' => (string)$r['pb_type'],
            'segmentNo' => max(1, (int)$r['time_num']),
            'plannedIn' => (string)$r['pb_sb_time'],
            'plannedOut' => (string)$r['pb_xb_time'],
            'plannedHours' => (float)$r['pb_time'],
            'mealHours' => (float)$r['meal_time'],
            'plannedWorkHours' => (float)$r['pb_work_hour'],
            'clockIn' => (string)$r['dk_sb_time'],
            'clockOut' => (string)$r['dk_xb_time'],
            'confirmIn' => (string)$r['confirm_sb_time'],
            'confirmOut' => (string)$r['confirm_xb_time'],
            'confirmMealHours' => (float)$r['confirm_meal_time'],
            'actualHours' => (float)$r['sj_total_time'],
            'hourDiff' => (float)$r['hour_diff'],
            'managerConfirm' => (string)$r['manager_confirm_state'],
            'employeeConfirm' => (string)$r['employee_confirm_state'],
            'syncedAt' => iso($r['synced_at'])
        );
    }
    return $out;
}

function hr_sync_schedule_list($beginDate, $endDate)
{
    if (!hr_sync_tables_ready()) return array();
    $beginDate = hr_sync_valid_date($beginDate);
    $endDate = hr_sync_valid_date($endDate);
    if ($beginDate === '' || $endDate === '') {
        $beginDate = date('Y-m-d', strtotime('monday this week'));
        $endDate = date('Y-m-d', strtotime('sunday this week'));
    }
    $st = db()->prepare('SELECT * FROM hr_schedules WHERE work_day BETWEEN ? AND ? ORDER BY work_day ASC');
    $st->execute(array($beginDate, $endDate));
    $rows = $st->fetchAll();
    $out = array();
    foreach ($rows as $r) {
        $out[] = array(
            'workDay' => (string)$r['work_day'],
            'dayOfWeek' => (string)$r['day_of_week'],
            'orgAlias' => (string)$r['org_alias'],
            'predictTurnover' => (float)$r['predict_turnover'],
            'totalWorkhours' => (float)$r['total_workhours'],
            'manageWorkhours' => (float)$r['manage_workhours'],
            'productionWorkhours' => (float)$r['production_workhours'],
            'trainingWorkhours' => (float)$r['training_workhours'],
            'manageWorkhoursHour' => (float)$r['manage_workhours_hour'],
            'productionWorkhoursHour' => (float)$r['production_workhours_hour'],
            'trainingWorkhoursHour' => (float)$r['training_workhours_hour'],
            'estimatedRatio' => (string)$r['estimated_ratio'],
            'totalWorkhoursHour' => (float)$r['total_workhours_hour'],
            'directWorkhoursHour' => (float)$r['direct_workhours_hour'],
            'indirectWorkhoursHour' => (float)$r['indirect_workhours_hour'],
            'syncedAt' => iso($r['synced_at'])
        );
    }
    $syncedAt = '';
    foreach ($rows as $r) {
        if ((string)$r['synced_at'] > $syncedAt) $syncedAt = (string)$r['synced_at'];
    }
    return array(
        'beginDate' => $beginDate,
        'endDate' => $endDate,
        'source' => array('name' => 'HR 平台门店排班', 'type' => 'hr', 'syncedAt' => $syncedAt ? iso($syncedAt) : ''),
        'list' => $out
    );
}
