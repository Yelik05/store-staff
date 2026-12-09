<?php
/* broadcast.php — 门店播报设置、播报队列、补报与开发板预留
 *
 * 设计要点：
 *   1. 播报配置保存在 store_settings.settings_json 的 broadcast 节点，只对超管开放。
 *   2. 队列独立建表 broadcast_queue，按业务主键 biz_key 去重：
 *        order:订单号           美团在线点 / 美团外卖到店自取 / 小程序订单
 *        ops:运营通业务键       运营通任务截止前 1 小时仍未完成
 *   3. 浏览器端（Web Speech API）轮询待播队列并播报；播报结果回写 done / failed。
 *   4. 开发板播报仅预留开关、接口地址与服务端接入函数 broadcast_devboard_push()，
 *      当前不接实物，默认由浏览器端播报。
 */

if (!defined('APP_ROOT')) define('APP_ROOT', dirname(__DIR__));

/* ---------------- 配置 ---------------- */

function broadcast_type_defs()
{
    return array(
        'meal_pickup' => array(
            'label' => '出餐取餐',
            'short' => '出餐取餐',
            'desc' => '出餐完成时播报取餐号与餐品；仅美团在线点、美团外卖到店自取、小程序订单',
            'placeholders' => array('{store}', '{no}', '{pickUpNo}', '{daySn}', '{platform}', '{mealTime}', '{orderId}', '{items}', '{itemCount}', '{totalQty}'),
            'defaultTemplate' => '请 {no} 号取餐，{items}',
            'sample' => array(
                'store' => '塔斯汀 农大金山校区店',
                'no' => '128',
                'pickUpNo' => '128',
                'daySn' => '128',
                'platform' => '美团外卖',
                'mealTime' => '12:35',
                'orderId' => '202612091234',
                'items' => '香辣鸡腿堡 2份、可乐 1份',
                'itemCount' => '2',
                'totalQty' => '3'
            )
        ),
        'order_meituan_online' => array(
            'label' => '美团在线点订单',
            'short' => '美团在线点',
            'desc' => '美团在线点渠道产生的订单',
            'placeholders' => array('{store}', '{platform}', '{orderNo}', '{no}', '{amount}', '{time}'),
            'defaultTemplate' => '美团在线点新订单，单号{orderNo}，金额{amount}元',
            'sample' => array(
                'store' => '塔斯汀 农大金山校区店',
                'platform' => '美团在线点',
                'orderNo' => '1024001',
                'no' => '18',
                'amount' => '39.90',
                'time' => '12:30'
            )
        ),
        'order_meituan_pickup' => array(
            'label' => '美团外卖·到店自取',
            'short' => '美团到店自取',
            'desc' => '美团外卖订单中配送方式为「到店自取」的订单',
            'placeholders' => array('{store}', '{platform}', '{orderNo}', '{no}', '{amount}', '{time}'),
            'defaultTemplate' => '美团到店自取订单，取餐号{no}，金额{amount}元',
            'sample' => array(
                'store' => '塔斯汀 农大金山校区店',
                'platform' => '美团外卖',
                'orderNo' => '1024002',
                'no' => '26',
                'amount' => '26.00',
                'time' => '12:36'
            )
        ),
        'order_miniapp' => array(
            'label' => '小程序订单',
            'short' => '小程序',
            'desc' => '微信 / 支付宝小程序等小程序渠道订单',
            'placeholders' => array('{store}', '{platform}', '{orderNo}', '{no}', '{amount}', '{time}'),
            'defaultTemplate' => '小程序新订单，单号{orderNo}，金额{amount}元',
            'sample' => array(
                'store' => '塔斯汀 农大金山校区店',
                'platform' => '微信小程序',
                'orderNo' => '1024003',
                'no' => '31',
                'amount' => '45.50',
                'time' => '12:41'
            )
        ),
        'ops_due_1h' => array(
            'label' => '运营通逾期提醒',
            'short' => '运营通提醒',
            'desc' => '运营通任务在截止前 1 小时仍未完成时播报',
            'placeholders' => array('{store}', '{taskName}', '{remain}', '{deadline}', '{typeLabel}'),
            'defaultTemplate' => '运营通任务提醒，{taskName}，剩余{remain}，请尽快完成',
            'sample' => array(
                'store' => '塔斯汀 农大金山校区店',
                'taskName' => '今日闭店清洁检查',
                'remain' => '45 分钟',
                'deadline' => '2026-12-09 22:00',
                'typeLabel' => '待办任务'
            )
        )
    );
}

function broadcast_default_config()
{
    $types = array();
    foreach (broadcast_type_defs() as $key => $def) {
        $types[$key] = array('enabled' => true, 'template' => $def['defaultTemplate']);
    }
    return array(
        'enabled' => true,
        'channelBrowser' => true,
        'channelDevboard' => false,
        'devboardEndpoint' => '',
        'voiceRate' => 1,
        'voiceVolume' => 1,
        'voiceName' => '',
        'voiceURI' => '',
        'voiceLang' => 'zh-CN',
        'beepEnabled' => true,
        'repeat' => 1,
        'intervalSec' => 2,
        'silentStart' => '22:00',
        'silentEnd' => '08:00',
        'types' => $types
    );
}

function broadcast_valid_hm($v, $default)
{
    $v = trim((string)$v);
    if (preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $v)) return $v;
    return $default;
}

/* 合并默认值，保证旧配置升级后新增字段仍有值 */
function broadcast_normalize_config($saved)
{
    $base = broadcast_default_config();
    if (!is_array($saved)) return $base;
    $out = $base;
    foreach (array('enabled', 'channelBrowser', 'channelDevboard', 'beepEnabled') as $k) {
        if (array_key_exists($k, $saved)) $out[$k] = !empty($saved[$k]);
    }
    if (isset($saved['devboardEndpoint'])) $out['devboardEndpoint'] = str_limit(trim((string)$saved['devboardEndpoint']), 255);
    if (isset($saved['voiceName'])) $out['voiceName'] = str_limit(trim((string)$saved['voiceName']), 120);
    if (isset($saved['voiceURI'])) $out['voiceURI'] = str_limit(trim((string)$saved['voiceURI']), 255);
    if (isset($saved['voiceLang']) && trim((string)$saved['voiceLang']) !== '') $out['voiceLang'] = str_limit(trim((string)$saved['voiceLang']), 24);
    if (isset($saved['voiceRate'])) $out['voiceRate'] = max(0.5, min(2, round((float)$saved['voiceRate'], 2)));
    if (isset($saved['voiceVolume'])) $out['voiceVolume'] = max(0, min(1, round((float)$saved['voiceVolume'], 2)));
    if (isset($saved['repeat'])) $out['repeat'] = max(1, min(5, (int)$saved['repeat']));
    if (isset($saved['intervalSec'])) $out['intervalSec'] = max(1, min(30, (int)$saved['intervalSec']));
    $out['silentStart'] = broadcast_valid_hm(isset($saved['silentStart']) ? $saved['silentStart'] : '', $base['silentStart']);
    $out['silentEnd'] = broadcast_valid_hm(isset($saved['silentEnd']) ? $saved['silentEnd'] : '', $base['silentEnd']);
    if (isset($saved['types']) && is_array($saved['types'])) {
        foreach (broadcast_type_defs() as $key => $def) {
            if (!isset($saved['types'][$key]) || !is_array($saved['types'][$key])) continue;
            if (array_key_exists('enabled', $saved['types'][$key])) {
                $out['types'][$key]['enabled'] = !empty($saved['types'][$key]['enabled']);
            }
            if (isset($saved['types'][$key]['template'])) {
                $tpl = trim((string)$saved['types'][$key]['template']);
                $out['types'][$key]['template'] = $tpl !== '' ? str_limit($tpl, 255) : $def['defaultTemplate'];
            }
        }
    }
    return $out;
}

function broadcast_config($reload = false)
{
    static $cache = null;
    if ($cache !== null && !$reload) return $cache;
    $settings = settings_data();
    $cache = broadcast_normalize_config(isset($settings['broadcast']) ? $settings['broadcast'] : array());
    return $cache;
}

function broadcast_config_public()
{
    return broadcast_config();
}

/* 将页面提交的配置写回 store_settings.settings_json */
function broadcast_save_config($input)
{
    $cfg = broadcast_config(true);
    if (!is_array($input)) $input = array();
    foreach (array('enabled', 'channelBrowser', 'channelDevboard', 'beepEnabled') as $k) {
        if (array_key_exists($k, $input)) $cfg[$k] = !empty($input[$k]);
    }
    if (isset($input['devboardEndpoint'])) $cfg['devboardEndpoint'] = str_limit(trim((string)$input['devboardEndpoint']), 255);
    if (isset($input['voiceName'])) $cfg['voiceName'] = str_limit(trim((string)$input['voiceName']), 120);
    if (isset($input['voiceURI'])) $cfg['voiceURI'] = str_limit(trim((string)$input['voiceURI']), 255);
    if (isset($input['voiceLang']) && trim((string)$input['voiceLang']) !== '') $cfg['voiceLang'] = str_limit(trim((string)$input['voiceLang']), 24);
    if (isset($input['voiceRate'])) $cfg['voiceRate'] = max(0.5, min(2, round((float)$input['voiceRate'], 2)));
    if (isset($input['voiceVolume'])) $cfg['voiceVolume'] = max(0, min(1, round((float)$input['voiceVolume'], 2)));
    if (isset($input['repeat'])) $cfg['repeat'] = max(1, min(5, (int)$input['repeat']));
    if (isset($input['intervalSec'])) $cfg['intervalSec'] = max(1, min(30, (int)$input['intervalSec']));
    $cfg['silentStart'] = broadcast_valid_hm(isset($input['silentStart']) ? $input['silentStart'] : '', $cfg['silentStart']);
    $cfg['silentEnd'] = broadcast_valid_hm(isset($input['silentEnd']) ? $input['silentEnd'] : '', $cfg['silentEnd']);
    if (isset($input['types']) && is_array($input['types'])) {
        foreach (broadcast_type_defs() as $key => $def) {
            if (!isset($input['types'][$key]) || !is_array($input['types'][$key])) continue;
            if (array_key_exists('enabled', $input['types'][$key])) $cfg['types'][$key]['enabled'] = !empty($input['types'][$key]['enabled']);
            if (isset($input['types'][$key]['template'])) {
                $tpl = trim((string)$input['types'][$key]['template']);
                $cfg['types'][$key]['template'] = $tpl !== '' ? str_limit($tpl, 255) : $def['defaultTemplate'];
            }
        }
    }
    $settings = settings_data();
    $settings['broadcast'] = $cfg;
    save_settings_data($settings);
    broadcast_config(true);
    return broadcast_config();
}

/* 当前是否处于静默时段（按服务器时间判断，跨天生效） */
function broadcast_in_silent($cfg = null)
{
    if ($cfg === null) $cfg = broadcast_config();
    $now = date('H:i');
    $start = $cfg['silentStart'];
    $end = $cfg['silentEnd'];
    if ($start === $end) return false;
    if ($start < $end) return $now >= $start && $now < $end;
    return $now >= $start || $now < $end;
}

/* ---------------- 数据表 ---------------- */

function broadcast_tables_ready()
{
    static $ready = null;
    if ($ready !== null) return $ready;
    try {
        $rows = db()->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
        $have = array_flip(array_map('strval', $rows));
        $ready = isset($have['broadcast_queue']);
    } catch (Throwable $e) {
        $ready = false;
    }
    return $ready;
}

function broadcast_require_tables()
{
    if (!broadcast_tables_ready()) {
        throw new ApiException(
            '播报数据表尚未创建，请先在数据库中执行 migrations/20261209_broadcast_queue.sql',
            'BROADCAST_TABLE_MISSING',
            500
        );
    }
}

/* ---------------- 模板渲染 ---------------- */

function broadcast_money_text($n)
{
    $n = round((float)$n, 2);
    if (abs($n - round($n)) < 0.001) return (string)(int)round($n);
    return rtrim(rtrim(number_format($n, 2, '.', ''), '0'), '.');
}

function broadcast_render($template, $vars)
{
    $template = (string)$template;
    $map = array();
    foreach ((array)$vars as $k => $v) {
        $map['{' . $k . '}'] = (string)$v;
    }
    /* 兼容常见别名 */
    $alias = array(
        '{storeName}' => '{store}',
        '{orderId}' => '{orderNo}',
        '{pickUpNo}' => '{no}',
        '{task}' => '{taskName}',
        '{remaining}' => '{remain}',
        '{amountText}' => '{amount}'
    );
    foreach ($alias as $from => $to) {
        if (isset($map[$to])) $map[$from] = $map[$to];
    }
    return str_limit(trim(strtr($template, $map)), 500);
}

function broadcast_human_remain($deadline)
{
    $deadline = trim((string)$deadline);
    if ($deadline === '') return '';
    $ts = strtotime($deadline);
    if (!$ts) return '';
    $diff = $ts - time();
    $overdue = $diff < 0;
    $mins = (int)ceil(abs($diff) / 60);
    if ($mins >= 1440) $text = ((int)floor($mins / 1440)) . ' 天';
    elseif ($mins >= 60) {
        $h = (int)floor($mins / 60);
        $m = $mins % 60;
        $text = $h . ' 小时' . ($m > 0 ? ' ' . $m . ' 分钟' : '');
    } else {
        $text = $mins . ' 分钟';
    }
    return ($overdue ? '已逾期 ' : '') . $text;
}

/* ---------------- 来源判定与入队 ---------------- */

function broadcast_source_label($source)
{
    $defs = broadcast_type_defs();
    return isset($defs[$source]) ? $defs[$source]['label'] : (string)$source;
}

/* 根据 tastien_orders 行判断是否属于需要播报的订单类型；不匹配返回空串
 *
 * 多字段综合判定，避免单一字段误判（小程序订单曾被 platform 默认值 0 误判成美团）：
 *   1. platform_str：接口原样返回的平台名称，最直观（微信小程序 / 支付宝小程序 / 美团在线点…）；
 *   2. platform 编码：0/4 美团外卖、24 美团在线点、10 微信小程序、11 本 App、12 POS、14 小程序；
 *   3. channel：落库时按平台名与编码归组，miniapp 与订单列表页的「小程序」一致；
 *   4. 原始报文兜底：到店自取 / 自取 / 外带 / 在线点 关键词。
 * 判定顺序：美团在线点 → 美团外卖（到店自取）→ 小程序。
 */
function broadcast_order_source($o)
{
    $status = isset($o['status']) ? (int)$o['status'] : 0;
    if ($status === 20 || $status === 99) return '';
    if (!empty($o['refunded'])) return '';
    $platformStr = isset($o['platform_str']) ? trim((string)$o['platform_str']) : '';
    /* 兼容平台字段为非数字字符串（mini / xcx / wechat…）的历史数据 */
    $platform = function_exists('order_sync_platform_code')
        ? order_sync_platform_code(isset($o['platform']) ? $o['platform'] : 0, $platformStr)
        : (int)(isset($o['platform']) ? $o['platform'] : 0);
    $channel = isset($o['channel']) ? trim((string)$o['channel']) : '';
    $orderType = isset($o['order_type']) ? (int)$o['order_type'] : 0;
    $pay = isset($o['pay_method']) ? trim((string)$o['pay_method']) : '';
    $raw = '';
    if (isset($o['raw_json']) && $o['raw_json'] !== null && $o['raw_json'] !== '') $raw = (string)$o['raw_json'];
    elseif (isset($o['raw']) && is_array($o['raw'])) $raw = (string)json_encode($o['raw'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($raw === '' && isset($o['order_desc'])) $raw = (string)$o['order_desc'];

    $hasMeituanText = $platformStr !== '' && strpos($platformStr, '美团') !== false;
    /* 平台名称里的小程序 / 微信 / 支付宝 / 抖音等字样，以及 mini / xcx / wechat 等英文写法 */
    $hasMiniText = false;
    $miniKeywords = array('小程序', '微信', '支付宝', '抖音', 'miniapp', 'mini', 'xcx', 'wechat', 'weixin');
    foreach ($miniKeywords as $kw) {
        if ($platformStr !== '' && stripos($platformStr, $kw) !== false) { $hasMiniText = true; break; }
    }
    if (!$hasMiniText && $platformStr !== '' && (preg_match('/\bapp\b/i', $platformStr) || preg_match('/\bpos\b/i', $platformStr))) {
        $hasMiniText = true;
    }
    /* 美团在线点：platform=24 或名称 / 支付方式含「在线点」 */
    $isOnline = $platform === 24 || strpos($platformStr, '在线点') !== false || strpos($pay, '在线点') !== false;
    /* 小程序：排除美团文本与在线点后，名称 / 编码 / 渠道任一命中即认定 */
    $isMini = !$isOnline && !$hasMeituanText && (
        $hasMiniText
        || in_array($platform, array(10, 11, 12, 14), true)
        || $channel === 'miniapp'
    );
    /* 订单行缺少 channel 时按同一套归组规则补算，保持与订单列表页一致 */
    if (!$isMini && !$isOnline && !$hasMeituanText && $channel === '' && function_exists('order_sync_channel_code')) {
        $isMini = order_sync_channel_code($platform, $platformStr, $pay) === 'miniapp';
    }
    $isMeituan = !$isMini && !$isOnline && (in_array($platform, array(0, 4), true) || $hasMeituanText);
    /* 配送方式：接口已映射为 order_type=4（外带），原始报文含“到店自取 / 自取 / 外带”时同样识别 */
    $isPickup = $orderType === 4
        || strpos($raw, '到店自取') !== false
        || strpos($raw, '自取') !== false
        || strpos($raw, '外带') !== false;

    if ($isOnline) return 'order_meituan_online';
    /* 到店自取：仅美团外卖渠道（channel=delivery）且配送方式为外带 / 自取 */
    if ($isMeituan && $channel === 'delivery' && $isPickup) return 'order_meituan_pickup';
    if ($isMini) return 'order_miniapp';
    return '';
}

/* 出餐取餐播报的来源白名单：仅美团在线点 / 美团外卖到店自取 / 小程序 */
function broadcast_meal_allowed_sources()
{
    return array('order_meituan_online', 'order_meituan_pickup', 'order_miniapp');
}

function broadcast_meal_source_allowed($source)
{
    return in_array((string)$source, broadcast_meal_allowed_sources(), true);
}

/* 取得出餐记录对应订单的来源；优先使用联表带出的 order_* 字段，避免逐条回查。
 * 联表字段为空（出餐记录先于订单同步落库）时，回查订单，仍查不到则用出餐记录自身的 platform 兜底。 */
function broadcast_meal_order_source($m)
{
    if (isset($m['order_source']) && is_string($m['order_source']) && $m['order_source'] !== '') return $m['order_source'];

    $mealPlatform = 0;
    if (isset($m['platform'])) {
        $mealPlatform = function_exists('order_sync_platform_code')
            ? order_sync_platform_code($m['platform'])
            : (int)$m['platform'];
    }

    $joined = false;
    foreach (array('order_platform', 'order_platform_str', 'order_channel', 'order_pay_method', 'order_order_type', 'order_status', 'order_order_desc', 'order_raw_json') as $k) {
        if (array_key_exists($k, $m) && $m[$k] !== null && $m[$k] !== '') { $joined = true; break; }
    }
    if ($joined) {
        $joinedPlatform = $mealPlatform;
        if (array_key_exists('order_platform', $m) && $m['order_platform'] !== null) {
            $joinedPlatform = function_exists('order_sync_platform_code')
                ? order_sync_platform_code($m['order_platform'], isset($m['order_platform_str']) ? $m['order_platform_str'] : '')
                : (int)$m['order_platform'];
        }
        $o = array(
            'platform' => $joinedPlatform,
            'platform_str' => isset($m['order_platform_str']) ? (string)$m['order_platform_str'] : '',
            'channel' => isset($m['order_channel']) ? (string)$m['order_channel'] : '',
            'order_type' => isset($m['order_order_type']) ? (int)$m['order_order_type'] : 0,
            'pay_method' => isset($m['order_pay_method']) ? (string)$m['order_pay_method'] : '',
            'status' => isset($m['order_status']) ? (int)$m['order_status'] : 0,
            'refunded' => !empty($m['order_refunded']),
            'order_desc' => isset($m['order_order_desc']) ? (string)$m['order_order_desc'] : '',
            'raw_json' => isset($m['order_raw_json']) ? $m['order_raw_json'] : null
        );
        return broadcast_order_source($o);
    }

    $orderId = isset($m['order_id']) ? trim((string)$m['order_id']) : '';
    if ($orderId !== '') {
        try {
            $st = db()->prepare('SELECT * FROM tastien_orders WHERE order_id = ? LIMIT 1');
            $st->execute(array($orderId));
            $row = $st->fetch();
            if ($row) return broadcast_order_source($row);
        } catch (Throwable $e) {
            /* ignore */
        }
    }
    /* 出餐记录自带 platform（mealLog.platform）；订单未同步时用它兜底，避免小程序出餐被漏判 */
    if ($mealPlatform > 0) {
        return broadcast_order_source(array('platform' => $mealPlatform, 'platform_str' => '', 'channel' => '', 'status' => 0));
    }
    return '';
}

function broadcast_order_vars($o)
{
    $store = store_info();
    $daySn = isset($o['day_sn']) && $o['day_sn'] !== null && $o['day_sn'] !== '' ? (string)$o['day_sn'] : '';
    $orderId = isset($o['order_id']) ? (string)$o['order_id'] : '';
    $no = isset($o['pick_up_no']) ? trim((string)$o['pick_up_no']) : '';
    if ($no === '' || $no === '-1' || $no === '0') $no = $daySn;
    if ($no === '') $no = substr($orderId, -4);
    $orderNo = $daySn !== '' ? $daySn : $orderId;
    $amount = 0;
    if (isset($o['total_amount']) && (float)$o['total_amount'] > 0) $amount = (float)$o['total_amount'];
    elseif (isset($o['user_paid_amount']) && (float)$o['user_paid_amount'] > 0) $amount = (float)$o['user_paid_amount'];
    elseif (isset($o['income'])) $amount = (float)$o['income'];
    $time = '';
    if (!empty($o['estimated_time'])) $time = substr(str_replace('T', ' ', (string)$o['estimated_time']), 11, 5);
    if ($time === '') $time = date('H:i');
    return array(
        'store' => $store['shortName'],
        'storeName' => $store['name'],
        'platform' => isset($o['platform_str']) && trim((string)$o['platform_str']) !== ''
            ? trim((string)$o['platform_str'])
            : (function_exists('order_sync_platform_name') ? order_sync_platform_name(isset($o['platform']) ? $o['platform'] : 0) : ''),
        'orderNo' => $orderNo,
        'orderId' => $orderId,
        'no' => $no,
        'pickUpNo' => isset($o['pick_up_no']) ? (string)$o['pick_up_no'] : '',
        'amount' => broadcast_money_text($amount),
        'time' => $time
    );
}

function broadcast_order_content($o, $source, $cfg = null)
{
    if ($cfg === null) $cfg = broadcast_config();
    $tpl = isset($cfg['types'][$source]['template']) ? $cfg['types'][$source]['template'] : '';
    if ($tpl === '') {
        $defs = broadcast_type_defs();
        $tpl = isset($defs[$source]) ? $defs[$source]['defaultTemplate'] : '';
    }
    return broadcast_render($tpl, broadcast_order_vars($o));
}

/* 从订单原始报文提取餐品摘要，用于「出餐取餐」播报 */
function broadcast_meal_items($orderId, $rawJson = null)
{
    $out = array('text' => '', 'count' => 0, 'qty' => 0);
    $orderId = trim((string)$orderId);
    if ($rawJson === null) {
        if ($orderId === '' || !broadcast_tables_ready()) return $out;
        try {
            $st = db()->prepare('SELECT raw_json FROM tastien_orders WHERE order_id = ?');
            $st->execute(array($orderId));
            $rawJson = $st->fetchColumn();
        } catch (Throwable $e) {
            return $out;
        }
    }
    if (!$rawJson) return $out;
    $raw = json_decode((string)$rawJson, true);
    if (!is_array($raw)) return $out;

    $products = array();
    foreach (array('productInfo', 'products', 'orderProducts') as $k) {
        if (isset($raw[$k]) && is_array($raw[$k])) { $products = $raw[$k]; break; }
    }
    $names = array();
    $count = 0;
    $qty = 0;
    foreach ($products as $p) {
        if (!is_array($p)) continue;
        $count++;
        $spuName = trim((string)(isset($p['spuName']) ? $p['spuName'] : ''));
        $skuName = trim((string)(isset($p['skuName']) ? $p['skuName'] : ''));
        $name = $spuName !== '' && $skuName !== '' ? $spuName . '·' . $skuName : ($spuName !== '' ? $spuName : $skuName);
        if ($name === '') $name = '餐品';
        $n = isset($p['skuCount']) ? (int)$p['skuCount']
            : (isset($p['count']) ? (int)$p['count']
            : (isset($p['quantity']) ? (int)$p['quantity'] : (isset($p['num']) ? (int)$p['num'] : 1)));
        if ($n < 0) $n = 0;
        $qty += $n;
        if (count($names) < 4) $names[] = $name . ($n > 1 ? ' ' . $n . '份' : '');
    }
    $text = implode('、', $names);
    if ($count > count($names)) $text .= '等' . $count . '种';
    return array('text' => $text, 'count' => $count, 'qty' => $qty);
}

function broadcast_meal_vars($m)
{
    $store = store_info();
    $orderId = isset($m['order_id']) ? (string)$m['order_id'] : '';
    $daySn = isset($m['day_sn']) && $m['day_sn'] !== null ? (string)$m['day_sn'] : '';
    $pickUpNo = isset($m['pick_up_no']) ? trim((string)$m['pick_up_no']) : '';
    $no = $pickUpNo;
    if ($no === '' || $no === '-1' || $no === '0') $no = $daySn;
    if ($no === '') $no = substr($orderId, -4);
    $mealTime = '';
    if (!empty($m['meal_time'])) {
        $ts = strtotime((string)$m['meal_time']);
        if ($ts) $mealTime = date('H:i', $ts);
    }
    $platform = '';
    if (function_exists('order_sync_platform_name')) {
        $platform = order_sync_platform_name(isset($m['platform']) ? $m['platform'] : 0);
    }
    $items = broadcast_meal_items($orderId, isset($m['order_raw_json']) ? $m['order_raw_json'] : null);
    return array(
        'store' => $store['shortName'],
        'storeName' => $store['name'],
        'no' => $no,
        'pickUpNo' => $pickUpNo,
        'daySn' => $daySn,
        'platform' => $platform,
        'mealTime' => $mealTime,
        'orderId' => $orderId,
        'orderNo' => $daySn !== '' ? $daySn : $orderId,
        'items' => $items['text'],
        'itemCount' => (string)$items['count'],
        'totalQty' => (string)$items['qty']
    );
}

function broadcast_meal_content($m, $cfg = null, $vars = null)
{
    if ($cfg === null) $cfg = broadcast_config();
    if ($vars === null) $vars = broadcast_meal_vars($m);
    $tpl = isset($cfg['types']['meal_pickup']['template']) ? $cfg['types']['meal_pickup']['template'] : '';
    if ($tpl === '') {
        $defs = broadcast_type_defs();
        $tpl = isset($defs['meal_pickup']) ? $defs['meal_pickup']['defaultTemplate'] : '请 {no} 号取餐';
    }
    $content = broadcast_render($tpl, $vars);
    /* 没有餐品占位数据时，去掉模板尾部悬空的逗号 */
    $content = preg_replace('/[，,、\s]+$/u', '', trim($content));
    if ($content === null) $content = '';
    return str_limit($content, 500);
}

/* 出餐完成记录入队：已出餐 / 被动出餐 */
function broadcast_enqueue_meal($m, $cfg = null, $requeueFailed = false)
{
    if ($cfg === null) $cfg = broadcast_config();
    if (empty($cfg['types']['meal_pickup']['enabled'])) return 'skipped';
    $status = isset($m['meal_status']) ? (int)$m['meal_status'] : 0;
    if ($status !== 2 && $status !== 4) return 'skipped';
    $mealId = isset($m['id']) ? (int)$m['id'] : 0;
    if ($mealId <= 0) return 'skipped';
    /* 来源限定：外卖配送单、堂食非在线点等不产生取餐播报 */
    $source = broadcast_meal_order_source($m);
    if (!broadcast_meal_source_allowed($source)) return 'skipped';
    $vars = broadcast_meal_vars($m);
    $content = broadcast_meal_content($m, $cfg, $vars);
    if (trim($content) === '') return 'skipped';
    $title = '出餐取餐 · ' . broadcast_source_label($source) . ' · 取餐号 ' . ($vars['no'] !== '' ? $vars['no'] : (string)$mealId);
    return broadcast_enqueue('meal:' . $mealId, 'meal_pickup', (string)$mealId, $title, $content, null, $requeueFailed);
}

/* 新记录仅在出餐时间足够新时入队，避免首次全量同步补播历史 */
function broadcast_meal_is_fresh($m, $maxAgeSec = 600)
{
    if (empty($m['meal_time'])) return false;
    $ts = strtotime((string)$m['meal_time']);
    if (!$ts) return false;
    return abs(time() - $ts) <= max(60, (int)$maxAgeSec);
}

/* 入队。返回 inserted / requeued / exists / skipped */
function broadcast_enqueue($bizKey, $source, $refId, $title, $content, $scheduledAt = null, $requeueFailed = false)
{
    $bizKey = str_limit(trim((string)$bizKey), 160);
    if ($bizKey === '') return 'skipped';
    if (!broadcast_tables_ready()) return 'skipped';
    $st = db()->prepare('SELECT id, status, last_error FROM broadcast_queue WHERE biz_key = ?');
    $st->execute(array($bizKey));
    $row = $st->fetch();
    if ($row) {
        $status = (string)$row['status'];
        /* failed 重试；被「来源不在播报范围」自动忽略的记录在补报时允许重新入队（修复误判后可恢复） */
        $canRequeue = $status === 'failed'
            || ($status === 'ignored' && (string)$row['last_error'] === '来源不在播报范围');
        if ($canRequeue && $requeueFailed) {
            $up = db()->prepare("UPDATE broadcast_queue SET status = 'pending', attempts = 0, last_error = '', content = ?, title = ?, updated_at = ? WHERE id = ?");
            $up->execute(array(str_limit($content, 500), str_limit($title, 255), now_dt(), $row['id']));
            return 'requeued';
        }
        return 'exists';
    }
    $now = now_dt();
    $st = db()->prepare('INSERT IGNORE INTO broadcast_queue (biz_key, source, ref_id, title, content, status, attempts, last_error, scheduled_at, played_at, created_at, updated_at) VALUES (?,?,?,?,?,?,0,\'\',?,NULL,?,?)');
    $st->execute(array(
        $bizKey,
        str_limit($source, 32),
        str_limit($refId, 80),
        str_limit($title, 255),
        str_limit($content, 500),
        'pending',
        $scheduledAt !== null && $scheduledAt !== '' ? $scheduledAt : $now,
        $now,
        $now
    ));
    return $st->rowCount() > 0 ? 'inserted' : 'exists';
}

/* 新订单入队（订单同步写入新订单后调用） */
function broadcast_enqueue_order($o, $cfg = null)
{
    if ($cfg === null) $cfg = broadcast_config();
    /* 总开关只控制是否自动播报，队列仍照常记录，便于恢复后补播 / 补报 */
    $source = broadcast_order_source($o);
    if ($source === '' || empty($cfg['types'][$source]['enabled'])) return 'skipped';
    $orderId = isset($o['order_id']) ? (string)$o['order_id'] : '';
    if ($orderId === '') return 'skipped';
    $content = broadcast_order_content($o, $source, $cfg);
    if ($content === '') return 'skipped';
    $title = broadcast_source_label($source) . ' · ' . (isset($o['pick_up_no']) && trim((string)$o['pick_up_no']) !== '' ? ('取餐号 ' . $o['pick_up_no']) : ('单号 ' . $orderId));
    return broadcast_enqueue('order:' . $orderId, $source, $orderId, $title, $content);
}

function broadcast_ops_content($row, $cfg = null)
{
    if ($cfg === null) $cfg = broadcast_config();
    $tpl = isset($cfg['types']['ops_due_1h']['template']) ? $cfg['types']['ops_due_1h']['template'] : '';
    if ($tpl === '') {
        $defs = broadcast_type_defs();
        $tpl = $defs['ops_due_1h']['defaultTemplate'];
    }
    $store = store_info();
    return broadcast_render($tpl, array(
        'store' => $store['shortName'],
        'storeName' => $store['name'],
        'taskName' => isset($row['title']) ? (string)$row['title'] : '',
        'remain' => broadcast_human_remain(isset($row['deadline_at']) ? $row['deadline_at'] : ''),
        'deadline' => isset($row['deadline_at']) ? (string)$row['deadline_at'] : '',
        'typeLabel' => isset($row['type_label']) ? (string)$row['type_label'] : '待办任务'
    ));
}

function broadcast_enqueue_ops($row, $cfg = null, $requeueFailed = false)
{
    if ($cfg === null) $cfg = broadcast_config();
    /* 总开关只控制是否自动播报，队列仍照常记录 */
    if (empty($cfg['types']['ops_due_1h']['enabled'])) return 'skipped';
    $key = isset($row['business_key']) ? trim((string)$row['business_key']) : '';
    if ($key === '') $key = 'id:' . (isset($row['id']) ? $row['id'] : '');
    $content = broadcast_ops_content($row, $cfg);
    if ($content === '') return 'skipped';
    $title = '运营通 · ' . (isset($row['title']) ? (string)$row['title'] : '待办任务');
    return broadcast_enqueue('ops:' . $key, 'ops_due_1h', $key, $title, $content, null, $requeueFailed);
}

/* ---------------- 扫描与补报 ---------------- */

/* 旧版可能已入队的非白名单出餐记录：标记隐藏，保留审计但不再出现在列表 */
function broadcast_prune_invalid_meal_queue()
{
    if (!broadcast_tables_ready()) return 0;
    if (!function_exists('order_sync_tables_ready') || !order_sync_tables_ready()) return 0;
    try {
        $rows = db()->query("SELECT q.id AS queue_id, m.id AS meal_id, o.raw_json AS order_raw_json, o.platform AS order_platform, o.platform_str AS order_platform_str, o.channel AS order_channel, o.order_type AS order_order_type, o.pay_method AS order_pay_method, o.status AS order_status, o.refunded AS order_refunded, o.order_desc AS order_order_desc FROM broadcast_queue q LEFT JOIN tastien_meal_logs m ON m.id = CAST(q.ref_id AS UNSIGNED) LEFT JOIN tastien_orders o ON o.order_id = m.order_id WHERE q.source = 'meal_pickup' AND q.status IN ('pending','failed') LIMIT 500")->fetchAll();
    } catch (Throwable $e) {
        return 0;
    }
    $ids = array();
    foreach ($rows as $r) {
        if (empty($r['meal_id'])) { $ids[] = (int)$r['queue_id']; continue; }
        if (!broadcast_meal_source_allowed(broadcast_meal_order_source($r))) $ids[] = (int)$r['queue_id'];
    }
    if (!$ids) return 0;
    $in = implode(',', array_map('intval', $ids));
    db()->exec("UPDATE broadcast_queue SET status = 'ignored', last_error = '来源不在播报范围', updated_at = NOW() WHERE id IN (" . $in . ")");
    return count($ids);
}

/* 被「来源不在播报范围」自动忽略的出餐项数量（不在任何队列视图中显示） */
function broadcast_meal_ignored_count()
{
    if (!broadcast_tables_ready()) return 0;
    try {
        $n = db()->query("SELECT COUNT(*) FROM broadcast_queue WHERE source = 'meal_pickup' AND status = 'ignored' AND last_error = '来源不在播报范围'")->fetchColumn();
        return (int)$n;
    } catch (Throwable $e) {
        return 0;
    }
}

/* 恢复被「来源不在播报范围」误忽略的出餐播报。
 * 典型场景：小程序订单曾因平台编码识别不全被误判，修正判定后可用本方法重新置为待播；
 * 只处理自动忽略项（last_error 为该固定标记），手动「忽略」的记录不受影响。 */
function broadcast_restore_meal_ignored()
{
    $out = array('scanned' => 0, 'restored' => 0, 'skipped' => 0);
    if (!broadcast_tables_ready()) return $out;
    if (!function_exists('order_sync_tables_ready') || !order_sync_tables_ready()) return $out;
    $cfg = broadcast_config();
    try {
        $rows = db()->query("SELECT q.id AS queue_id, q.ref_id AS queue_ref_id, m.*, o.raw_json AS order_raw_json, o.platform AS order_platform, o.platform_str AS order_platform_str, o.channel AS order_channel, o.order_type AS order_order_type, o.pay_method AS order_pay_method, o.status AS order_status, o.refunded AS order_refunded, o.order_desc AS order_order_desc FROM broadcast_queue q JOIN tastien_meal_logs m ON m.id = CAST(q.ref_id AS UNSIGNED) LEFT JOIN tastien_orders o ON o.order_id = m.order_id WHERE q.source = 'meal_pickup' AND q.status = 'ignored' AND q.last_error = '来源不在播报范围' ORDER BY q.id ASC LIMIT 1000")->fetchAll();
    } catch (Throwable $e) {
        return $out;
    }
    if (!$rows) return $out;
    $now = now_dt();
    foreach ($rows as $r) {
        $out['scanned']++;
        $source = broadcast_meal_order_source($r);
        if (!broadcast_meal_source_allowed($source)) { $out['skipped']++; continue; }
        $vars = broadcast_meal_vars($r);
        $content = broadcast_meal_content($r, $cfg, $vars);
        if (trim($content) === '') { $out['skipped']++; continue; }
        $title = '出餐取餐 · ' . broadcast_source_label($source) . ' · 取餐号 ' . ($vars['no'] !== '' ? $vars['no'] : (string)$r['queue_ref_id']);
        $up = db()->prepare("UPDATE broadcast_queue SET status = 'pending', attempts = 0, last_error = '', source = ?, title = ?, content = ?, updated_at = ? WHERE id = ? AND status = 'ignored' AND last_error = '来源不在播报范围'");
        $up->execute(array($source, str_limit($title, 255), str_limit($content, 500), $now, (int)$r['queue_id']));
        if ($up->rowCount() > 0) $out['restored']++; else $out['skipped']++;
    }
    return $out;
}

/* 扫描最近同步的订单 + 即将到期的运营通任务，补齐队列 */
function broadcast_sweep()
{
    $out = array('orders' => 0, 'meals' => 0, 'ops' => 0, 'skipped' => 0, 'pruned' => 0);
    if (!broadcast_tables_ready()) return $out;
    $out['pruned'] = broadcast_prune_invalid_meal_queue();
    $cfg = broadcast_config();

    /* 最近 15 分钟同步的订单 + 最近 10 分钟出餐：兜底同步钩子未触发的情况 */
    try {
        if (function_exists('order_sync_tables_ready') && order_sync_tables_ready()) {
            $rows = db()->query("SELECT * FROM tastien_orders WHERE synced_at >= DATE_SUB(NOW(), INTERVAL 15 MINUTE) AND status NOT IN (20,99) AND refunded = 0 ORDER BY synced_at DESC LIMIT 200")->fetchAll();
            foreach ($rows as $o) {
                $r = broadcast_enqueue_order($o, $cfg);
                if ($r === 'inserted') $out['orders']++;
            }
            $meals = db()->query("SELECT m.*, o.raw_json AS order_raw_json, o.platform AS order_platform, o.platform_str AS order_platform_str, o.channel AS order_channel, o.order_type AS order_order_type, o.pay_method AS order_pay_method, o.status AS order_status, o.refunded AS order_refunded, o.order_desc AS order_order_desc FROM tastien_meal_logs m LEFT JOIN tastien_orders o ON o.order_id = m.order_id WHERE m.meal_status IN (2,4) AND m.meal_time IS NOT NULL AND m.meal_time >= DATE_SUB(NOW(), INTERVAL 10 MINUTE) ORDER BY m.meal_time DESC LIMIT 200")->fetchAll();
            foreach ($meals as $m) {
                $r = broadcast_enqueue_meal($m, $cfg);
                if ($r === 'inserted') $out['meals']++;
            }
        }
    } catch (Throwable $e) {
        error_log('broadcast sweep orders/meals failed: ' . $e->getMessage());
    }

    /* 运营通：截止时间在未来 1 小时内且仍未完成 */
    try {
        if (function_exists('ops_sync_tables_ready') && ops_sync_tables_ready()) {
            $st = db()->query("SELECT * FROM ops_reminders WHERE category IN ('todo','rectify') AND is_active = 1 AND resolved_at IS NULL AND deadline_at IS NOT NULL AND deadline_at >= NOW() AND deadline_at <= DATE_ADD(NOW(), INTERVAL 60 MINUTE) ORDER BY deadline_at ASC LIMIT 200");
            foreach ($st->fetchAll() as $row) {
                $r = broadcast_enqueue_ops($row, $cfg);
                if ($r === 'inserted') $out['ops']++;
            }
        }
    } catch (Throwable $e) {
        error_log('broadcast sweep ops failed: ' . $e->getMessage());
    }
    return $out;
}

function broadcast_range($start, $end)
{
    $start = trim((string)$start);
    $end = trim((string)$end);
    $s = strtotime($start);
    $e = strtotime($end);
    if (!$s || !$e || $s >= $e) {
        throw new ApiException('请选择正确的时间范围', 'BAD_RANGE', 400);
    }
    if ($e - $s > 31 * 86400) {
        throw new ApiException('补报时间范围最长 31 天', 'BAD_RANGE', 400);
    }
    return array(date('Y-m-d H:i:s', $s), date('Y-m-d H:i:s', $e));
}

/* 补报：按业务主键去重，已播 / 已忽略不重复入队；失败项重新排队 */
function broadcast_backfill($start, $end)
{
    broadcast_require_tables();
    list($start, $end) = broadcast_range($start, $end);
    $cfg = broadcast_config();
    $result = array(
        'start' => $start,
        'end' => $end,
        'orders' => array('scanned' => 0, 'inserted' => 0, 'requeued' => 0, 'skippedPlayed' => 0, 'skippedQueued' => 0, 'skippedDisabled' => 0, 'skippedOther' => 0),
        'meals' => array('scanned' => 0, 'inserted' => 0, 'requeued' => 0, 'skippedPlayed' => 0, 'skippedQueued' => 0, 'skippedDisabled' => 0, 'skippedOther' => 0),
        'ops' => array('scanned' => 0, 'inserted' => 0, 'requeued' => 0, 'skippedPlayed' => 0, 'skippedQueued' => 0, 'skippedDisabled' => 0, 'skippedOther' => 0)
    );

    /* 订单：按订单时间（预计出餐/取餐时间，缺失时用首次同步时间）落在范围内 */
    try {
        if (function_exists('order_sync_tables_ready') && order_sync_tables_ready()) {
            $st = db()->prepare("SELECT * FROM tastien_orders WHERE COALESCE(estimated_time, first_seen_at) >= ? AND COALESCE(estimated_time, first_seen_at) <= ? AND status NOT IN (20,99) AND refunded = 0 ORDER BY first_seen_at ASC LIMIT 5000");
            $st->execute(array($start, $end));
            foreach ($st->fetchAll() as $o) {
                $result['orders']['scanned']++;
                $source = broadcast_order_source($o);
                if ($source === '') { $result['orders']['skippedOther']++; continue; }
                if (empty($cfg['types'][$source]['enabled'])) { $result['orders']['skippedDisabled']++; continue; }
                $orderId = (string)$o['order_id'];
                $r = broadcast_enqueue('order:' . $orderId, $source, $orderId, broadcast_source_label($source) . ' · 单号 ' . $orderId, broadcast_order_content($o, $source, $cfg), null, true);
                if ($r === 'inserted') $result['orders']['inserted']++;
                elseif ($r === 'requeued') $result['orders']['requeued']++;
                elseif ($r === 'exists') {
                    if (broadcast_queue_played('order:' . $orderId)) $result['orders']['skippedPlayed']++;
                    else $result['orders']['skippedQueued']++;
                } else $result['orders']['skippedOther']++;
            }
        }
    } catch (Throwable $e) {
        error_log('broadcast backfill orders failed: ' . $e->getMessage());
    }

    /* 出餐取餐：出餐时间落在范围内且已出餐 / 被动出餐 */
    try {
        if (function_exists('order_sync_tables_ready') && order_sync_tables_ready()) {
            $st = db()->prepare("SELECT m.*, o.raw_json AS order_raw_json, o.platform AS order_platform, o.platform_str AS order_platform_str, o.channel AS order_channel, o.order_type AS order_order_type, o.pay_method AS order_pay_method, o.status AS order_status, o.refunded AS order_refunded, o.order_desc AS order_order_desc FROM tastien_meal_logs m LEFT JOIN tastien_orders o ON o.order_id = m.order_id WHERE m.meal_status IN (2,4) AND m.meal_time IS NOT NULL AND m.meal_time >= ? AND m.meal_time <= ? ORDER BY m.meal_time ASC LIMIT 5000");
            $st->execute(array($start, $end));
            foreach ($st->fetchAll() as $m) {
                $result['meals']['scanned']++;
                if (empty($cfg['types']['meal_pickup']['enabled'])) { $result['meals']['skippedDisabled']++; continue; }
                $mealId = (int)$m['id'];
                $r = broadcast_enqueue_meal($m, $cfg, true);
                if ($r === 'inserted') $result['meals']['inserted']++;
                elseif ($r === 'requeued') $result['meals']['requeued']++;
                elseif ($r === 'exists') {
                    if (broadcast_queue_played('meal:' . $mealId)) $result['meals']['skippedPlayed']++;
                    else $result['meals']['skippedQueued']++;
                } else $result['meals']['skippedOther']++;
            }
        }
    } catch (Throwable $e) {
        error_log('broadcast backfill meals failed: ' . $e->getMessage());
    }

    /* 运营通：截止时间落在范围内且仍未完成 */
    try {
        if (function_exists('ops_sync_tables_ready') && ops_sync_tables_ready()) {
            $st = db()->prepare("SELECT * FROM ops_reminders WHERE category IN ('todo','rectify') AND is_active = 1 AND resolved_at IS NULL AND deadline_at IS NOT NULL AND deadline_at >= ? AND deadline_at <= ? ORDER BY deadline_at ASC LIMIT 5000");
            $st->execute(array($start, $end));
            foreach ($st->fetchAll() as $row) {
                $result['ops']['scanned']++;
                if (empty($cfg['types']['ops_due_1h']['enabled'])) { $result['ops']['skippedDisabled']++; continue; }
                $key = isset($row['business_key']) ? trim((string)$row['business_key']) : 'id:' . $row['id'];
                $r = broadcast_enqueue_ops($row, $cfg, true);
                if ($r === 'inserted') $result['ops']['inserted']++;
                elseif ($r === 'requeued') $result['ops']['requeued']++;
                elseif ($r === 'exists') {
                    if (broadcast_queue_played('ops:' . $key)) $result['ops']['skippedPlayed']++;
                    else $result['ops']['skippedQueued']++;
                } else $result['ops']['skippedOther']++;
            }
        }
    } catch (Throwable $e) {
        error_log('broadcast backfill ops failed: ' . $e->getMessage());
    }

    return $result;
}

/* 该业务主键是否已播过 / 已忽略 */
function broadcast_queue_played($bizKey)
{
    try {
        $st = db()->prepare("SELECT status FROM broadcast_queue WHERE biz_key = ? LIMIT 1");
        $st->execute(array($bizKey));
        $status = $st->fetchColumn();
        return $status === 'done' || $status === 'ignored';
    } catch (Throwable $e) {
        return false;
    }
}

/* ---------------- 队列读取 ---------------- */

function broadcast_status_label($status)
{
    $map = array('pending' => '待播报', 'playing' => '播报中', 'done' => '已播报', 'failed' => '播报失败', 'ignored' => '已忽略');
    return isset($map[$status]) ? $map[$status] : (string)$status;
}

function broadcast_queue_out($r)
{
    return array(
        'id' => (int)$r['id'],
        'bizKey' => (string)$r['biz_key'],
        'source' => (string)$r['source'],
        'sourceLabel' => broadcast_source_label($r['source']),
        'refId' => (string)$r['ref_id'],
        'title' => (string)$r['title'],
        'content' => (string)$r['content'],
        'status' => (string)$r['status'],
        'statusLabel' => broadcast_status_label($r['status']),
        'attempts' => (int)$r['attempts'],
        'lastError' => (string)$r['last_error'],
        'scheduledAt' => iso($r['scheduled_at']),
        'playedAt' => iso($r['played_at']),
        'createdAt' => iso($r['created_at']),
        'updatedAt' => iso($r['updated_at'])
    );
}

function broadcast_queue_counts()
{
    $empty = array('pending' => 0, 'done' => 0, 'failed' => 0, 'ignored' => 0, 'ignoredMeal' => 0);
    if (!broadcast_tables_ready()) return $empty;
    try {
        $rows = db()->query("SELECT status, COUNT(*) AS n FROM broadcast_queue WHERE NOT (source = 'meal_pickup' AND last_error = '来源不在播报范围') GROUP BY status")->fetchAll();
        foreach ($rows as $r) {
            if (isset($empty[$r['status']])) $empty[$r['status']] = (int)$r['n'];
        }
        $empty['ignoredMeal'] = broadcast_meal_ignored_count();
    } catch (Throwable $e) {
        /* ignore */
    }
    return $empty;
}

/* ---------------- 开发板预留 ----------------
 *
 * 接入点：broadcast_devboard_push()
 * 后续接入实体开发板 / 网络喇叭时，在 TODO 处实现 HTTP（或串口网关）推送协议即可，
 * 例如 POST JSON：{ "content": "...", "repeat": 2, "rate": 1.0, "volume": 1.0 }。
 * 当前未接实物，固定返回“尚未接入”，播报由浏览器 Web Speech API 完成。
 */
function broadcast_devboard_push($row)
{
    $cfg = broadcast_config();
    if (empty($cfg['channelDevboard'])) {
        return array('ok' => false, 'skipped' => true, 'message' => '开发板播报未启用');
    }
    $endpoint = trim((string)$cfg['devboardEndpoint']);
    if ($endpoint === '') {
        return array('ok' => false, 'skipped' => true, 'message' => '未配置开发板接口地址');
    }
    /* TODO: 在此实现开发板播报协议（HTTP POST / WebSocket / 串口网关）。
     * 建议请求体：
     *   {"content":"播报内容","repeat":2,"rate":1.0,"volume":1.0}
     * 成功时返回 array('ok'=>true,'message'=>'已推送')。*/
    return array(
        'ok' => false,
        'skipped' => true,
        'message' => '开发板接口尚未接入实物，当前仅保留配置与调用入口',
        'endpoint' => $endpoint,
        'payload' => array(
            'content' => isset($row['content']) ? (string)$row['content'] : '',
            'repeat' => (int)$cfg['repeat'],
            'rate' => (float)$cfg['voiceRate'],
            'volume' => (float)$cfg['voiceVolume']
        )
    );
}
