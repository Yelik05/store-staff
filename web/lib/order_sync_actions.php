<?php
/* order_sync_actions.php — 订单同步配置、门店订单、出餐记录与播报队列接口 */

require_once __DIR__ . '/order_sync.php';

function order_sync_order_out($r)
{
    $channel = order_sync_row_channel($r);
    $mealStage = order_sync_row_meal_stage($r);
    return array(
        'orderId' => (string)$r['order_id'],
        'shopId' => (int)$r['shop_id'],
        'brandId' => (int)$r['brand_id'],
        'platform' => (int)$r['platform'],
        'platformName' => order_sync_platform_name($r['platform'], isset($r['platform_str']) ? $r['platform_str'] : ''),
        'channel' => $channel,
        'channelName' => order_sync_channel_name($channel),
        'orderType' => (int)$r['order_type'],
        'orderTypeName' => order_sync_order_type_name($r['order_type']),
        'status' => (int)$r['status'],
        'statusName' => order_sync_order_status_name($r['status']),
        'refunded' => !empty($r['refunded']),
        'mealStage' => $mealStage,
        'mealStageName' => order_sync_meal_stage_name($mealStage),
        'daySn' => $r['day_sn'] !== null ? (int)$r['day_sn'] : null,
        'pickUpNo' => (string)$r['pick_up_no'],
        'income' => (float)$r['income'],
        'totalAmount' => (float)$r['total_amount'],
        'userPaidAmount' => (float)$r['user_paid_amount'],
        'discountAmount' => (float)$r['discount_amount'],
        'estimatedTime' => iso($r['estimated_time']),
        'completedTime' => iso($r['completed_time']),
        'book' => (bool)$r['book'],
        'desc' => (string)$r['order_desc'],
        'phone' => (string)$r['phone'],
        'userName' => order_sync_customer_display_name($r['user_name']),
        'deskName' => (string)$r['desk_name'],
        'deccaName' => (string)$r['decca_name'],
        'mealStatus' => (int)$r['meal_status'],
        'mealStatusName' => order_sync_meal_status_name($r['meal_status']),
        'mealTime' => iso($r['meal_time']),
        'mealOperate' => (string)$r['meal_operate'],
        'bizDate' => (string)$r['biz_date'],
        'detailSyncedAt' => iso($r['detail_synced_at']),
        'syncedAt' => iso($r['synced_at']),
        'firstSeenAt' => iso($r['first_seen_at'])
    );
}

function order_sync_meal_out($r)
{
    $out = array(
        'id' => (int)$r['id'],
        'orderId' => (string)$r['order_id'],
        'daySn' => $r['day_sn'] !== null ? (int)$r['day_sn'] : null,
        'pickUpNo' => (string)$r['pick_up_no'],
        'platform' => (int)$r['platform'],
        'platformName' => order_sync_platform_name($r['platform']),
        'mealStatus' => (int)$r['meal_status'],
        'mealStatusName' => order_sync_meal_status_name($r['meal_status']),
        'delayComplete' => (bool)$r['delay_complete'],
        'predictMealTime' => iso($r['predict_meal_time']),
        'mealTime' => iso($r['meal_time']),
        'operate' => (string)$r['operate'],
        'mealSource' => (string)$r['meal_source'],
        'bizDate' => (string)$r['biz_date'],
        'syncedAt' => iso($r['synced_at'])
    );
    return $out;
}

function order_sync_states_out($rows)
{
    $out = array();
    foreach ($rows as $r) {
        $out[] = array(
            'task' => (string)$r['task'],
            'lastStartedAt' => iso($r['last_started_at']),
            'lastFinishedAt' => iso($r['last_finished_at']),
            'lastSuccessAt' => iso($r['last_success_at']),
            'lastError' => (string)$r['last_error'],
            'lastDurationMs' => (int)$r['last_duration_ms'],
            'lastFetched' => (int)$r['last_fetched'],
            'lastInserted' => (int)$r['last_inserted'],
            'lastUpdated' => (int)$r['last_updated'],
            'lastQueued' => (int)$r['last_queued']
        );
    }
    return $out;
}

function order_sync_logs_out($rows)
{
    $out = array();
    foreach ($rows as $r) {
        $out[] = array(
            'id' => (int)$r['id'],
            'task' => (string)$r['task'],
            'ok' => (bool)$r['ok'],
            'fetched' => (int)$r['fetched'],
            'inserted' => (int)$r['inserted'],
            'updated' => (int)$r['updated'],
            'queued' => (int)$r['queued'],
            'durationMs' => (int)$r['duration_ms'],
            'message' => (string)$r['message'],
            'createdAt' => iso($r['created_at'])
        );
    }
    return $out;
}

/* 登录并读取一次待出餐数量，验证账号密码、Token 与只读接口是否可用 */
function order_sync_probe()
{
    $cfg = order_sync_config(true);
    /* 复用有效 Token；没有 Token 或已过期时 order_sync_api_call 会自动登录 */
    $sum = order_sync_api_call('/api/orderMeal/sumOrderMealLog', array(
        'brandId' => (int)$cfg['brand_id'],
        'shopId' => (int)$cfg['shop_id']
    ));
    $state = order_sync_auth_state();
    return array(
        'ok' => true,
        'account' => order_sync_mask_account($cfg['username']),
        'tokenExpiresAt' => $state['token_expires_at'] ? iso($state['token_expires_at']) : '',
        'pendingMeals' => isset($sum['count']) ? (int)$sum['count'] : 0
    );
}

function api_order_sync_config($in)
{
    require_super();
    $logs = array();
    if (order_sync_tables_ready()) {
        try {
            $logs = order_sync_logs_out(db()->query('SELECT * FROM tastien_sync_logs ORDER BY id DESC LIMIT 30')->fetchAll());
        } catch (Throwable $e) {
            $logs = array();
        }
    }
    return array(
        'config' => order_sync_public_config(),
        'states' => order_sync_states_out(order_sync_state_all()),
        'queue' => order_sync_queue_counts(),
        'logs' => $logs
    );
}

function api_order_sync_save($in)
{
    $acc = require_super();
    order_sync_require_tables();
    $patch = isset($in['config']) && is_array($in['config']) ? $in['config'] : $in;
    $before = order_sync_config(true);
    $newUsername = isset($patch['username']) ? trim((string)$patch['username']) : '';
    $credentialChanged = ($newUsername !== '' && $newUsername !== $before['username'])
        || (isset($patch['password']) && (string)$patch['password'] !== '');
    order_sync_save_config($patch, $acc['name']);

    /* 只有账号/密码发生变化时才重新登录，避免频繁保存间隔时挤掉门店助手 App 的登录态 */
    $login = array('ok' => false, 'skipped' => true, 'message' => '凭据未变更，沿用已缓存 Token；可点击「测试连接」验证');
    if ($credentialChanged) {
        try {
            $login = order_sync_probe();
        } catch (Throwable $e) {
            $login = array('ok' => false, 'message' => $e->getMessage());
        }
    } else {
        $state = order_sync_auth_state();
        $login['ok'] = !empty($state['token_enc']) && !empty($state['token_expires_at']) && strtotime($state['token_expires_at']) > time();
        if ($login['ok']) {
            $login['message'] = '已保存，沿用已缓存 Token';
        } else {
            $login['message'] = '已保存，但当前没有有效 Token，请点击「测试连接」登录';
        }
    }

    audit_log('保存订单同步设置', '订单同步', '账号：' . order_sync_mask_account(order_sync_config(true)['username']));
    return array(
        'ok' => true,
        'config' => order_sync_public_config(),
        'login' => $login
    );
}

function api_order_sync_test($in)
{
    require_super();
    order_sync_require_tables();
    return order_sync_probe();
}

function api_order_sync_run($in)
{
    require_super();
    order_sync_require_tables();
    $task = isset($in['task']) ? (string)$in['task'] : 'all';
    if ($task === 'order') $tasks = array('order');
    elseif ($task === 'meal') $tasks = array('meal');
    else $tasks = array('meal', 'order');
    $res = order_sync_tick(true, $tasks);
    audit_log('手动执行订单同步', '订单同步', $task);
    return $res;
}

function api_order_sync_logs($in)
{
    require_super();
    $logs = array();
    if (order_sync_tables_ready()) {
        $logs = order_sync_logs_out(db()->query('SELECT * FROM tastien_sync_logs ORDER BY id DESC LIMIT 100')->fetchAll());
    }
    return array(
        'states' => order_sync_states_out(order_sync_state_all()),
        'queue' => order_sync_queue_counts(),
        'logs' => $logs
    );
}

/* ---------------- 门店订单 ---------------- */

function order_sync_valid_date($v)
{
    $v = trim((string)$v);
    return preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) ? $v : '';
}

function order_sync_valid_channel($v)
{
    $v = (string)$v;
    return in_array($v, array('all', 'delivery', 'groupbuy', 'miniapp', 'other'), true) ? $v : 'all';
}

function order_sync_valid_stage($v)
{
    $v = (string)$v;
    return in_array($v, array('all', 'refund', 'meal_done', 'meal_preparing'), true) ? $v : 'all';
}

/* 渠道 Tab + 二级状态筛选：统一在服务端落 SQL，前端不猜 */
function order_sync_apply_list_filters(&$where, &$params, $channel, $stage)
{
    if ($channel !== 'all') {
        $where[] = 'channel = ?';
        $params[] = $channel;
    }
    if ($stage === 'refund') {
        $where[] = 'refunded = 1';
    } elseif ($stage === 'meal_done') {
        $where[] = "meal_stage = 'done'";
    } elseif ($stage === 'meal_preparing') {
        $where[] = "meal_stage = 'preparing'";
    }
}

function order_sync_portal_refresh_sec()
{
    $cfg = order_sync_config(false);
    return max(5, min(60, (int)$cfg['portal_refresh_sec']));
}

function api_order_list($in)
{
    require_admin();
    order_sync_require_tables();
    order_sync_require_columns();

    $date = order_sync_valid_date(isset($in['date']) ? $in['date'] : today_d());
    $status = isset($in['status']) ? (string)$in['status'] : 'all';
    $channel = order_sync_valid_channel(isset($in['channel']) ? $in['channel'] : 'all');
    $stage = order_sync_valid_stage(isset($in['stage']) ? $in['stage'] : 'all');
    $keyword = str_limit(trim((string)(isset($in['keyword']) ? $in['keyword'] : '')), 60);
    $page = max(1, (int)(isset($in['page']) ? $in['page'] : 1));
    $pageSize = max(1, min(100, (int)(isset($in['pageSize']) ? $in['pageSize'] : 20)));
    $offset = ($page - 1) * $pageSize;

    $where = array('1=1');
    $params = array();
    if ($date !== '') {
        $where[] = 'biz_date = ?';
        $params[] = $date;
    }
    if ($status === 'ongoing') $where[] = 'status IN (60,66,70)';
    elseif ($status === 'done') $where[] = 'status = 80';
    elseif ($status === 'cancelled') $where[] = 'status IN (20,99)';
    elseif ($status === 'unpaid') $where[] = 'status = 10';
    order_sync_apply_list_filters($where, $params, $channel, $stage);

    if ($keyword !== '') {
        $where[] = '(order_id LIKE ? OR pick_up_no LIKE ? OR order_desc LIKE ? OR phone LIKE ? OR user_name LIKE ?)';
        $like = '%' . $keyword . '%';
        array_push($params, $like, $like, $like, $like, $like);
    }
    $whereSql = implode(' AND ', $where);

    $st = db()->prepare('SELECT COUNT(*) AS n, COALESCE(SUM(income),0) AS income, COALESCE(SUM(CASE WHEN meal_stage = \'done\' THEN 1 ELSE 0 END),0) AS meals, COALESCE(SUM(refunded),0) AS refunded FROM tastien_orders WHERE ' . $whereSql);
    $st->execute($params);
    $sum = $st->fetch();
    $total = (int)$sum['n'];

    $st = db()->prepare('SELECT * FROM tastien_orders WHERE ' . $whereSql . ' ORDER BY estimated_time DESC, synced_at DESC LIMIT ' . $pageSize . ' OFFSET ' . $offset);
    $st->execute($params);
    $rows = $st->fetchAll();

    $list = array();
    foreach ($rows as $r) {
        $item = order_sync_order_out($r);
        $raw = json_field($r['raw_json'], array());
        $prod = order_sync_products_from_raw($raw, true, 6);
        $item['items'] = $prod['items'];
        $item['itemCount'] = $prod['itemCount'];
        $item['totalQuantity'] = order_sync_products_quantity($raw, $prod['totalQuantity']);
        $list[] = $item;
    }

    return array(
        'total' => $total,
        'page' => $page,
        'pageSize' => $pageSize,
        'refreshSec' => order_sync_portal_refresh_sec(),
        'summary' => array(
            'income' => (float)$sum['income'],
            'meals' => (int)$sum['meals'],
            'refunded' => (int)$sum['refunded']
        ),
        'list' => $list
    );
}

function api_order_get($in)
{
    require_admin();
    order_sync_require_tables();
    order_sync_require_columns();
    $orderId = str_limit(trim((string)(isset($in['orderId']) ? $in['orderId'] : '')), 40);
    if ($orderId === '') throw new ApiException('缺少 orderId', 'BAD_REQUEST', 400);

    $st = db()->prepare('SELECT * FROM tastien_orders WHERE order_id = ?');
    $st->execute(array($orderId));
    $row = $st->fetch();
    if (!$row) throw new ApiException('订单不存在或尚未同步', 'NOT_FOUND', 404);

    $raw = json_field($row['raw_json'], array());
    return array(
        'order' => order_sync_order_out($row),
        'raw' => $raw,
        'detail' => order_sync_detail_out($row, $raw, true)
    );
}

/* ---------------- 员工端 / 收银端订单门户（登录后可读，金额按角色脱敏） ---------------- */

/* 金额可见范围：管理组账号，或员工档案岗位为店长 / 店助 */
function order_sync_portal_can_view_amount($acc)
{
    if (!$acc) return false;
    if ($acc['role'] === 'admin' || $acc['role'] === 'superadmin') return true;
    try {
        $st = db()->prepare('SELECT position FROM staff WHERE id = ?');
        $st->execute(array($acc['staff_id']));
        $pos = (string)$st->fetchColumn();
    } catch (Throwable $e) {
        return false;
    }
    return in_array($pos, array('店长', '店助'), true);
}

function order_sync_portal_mask_name($name)
{
    $name = trim((string)$name);
    if ($name === '') return '';
    if (function_exists('mb_strlen') && function_exists('mb_substr')) {
        $len = mb_strlen($name, 'UTF-8');
        if ($len <= 1) return $name;
        return mb_substr($name, 0, 1, 'UTF-8') . str_repeat('*', $len - 1);
    }
    return substr($name, 0, 1) . str_repeat('*', max(1, strlen($name) - 1));
}

function order_sync_portal_mask_phone($phone)
{
    /* 只取第一段数字，避免 #分机号 影响掩码结果 */
    $digits = '';
    if (preg_match('/\d+/', (string)$phone, $m)) $digits = $m[0];
    if ($digits === '') return '';
    if (strlen($digits) > 11) $digits = substr($digits, 0, 11);
    if (strlen($digits) >= 7) return substr($digits, 0, 3) . '****' . substr($digits, -4);
    return str_repeat('*', strlen($digits));
}

function order_sync_portal_mask_address($address)
{
    $address = trim((string)$address);
    if ($address === '') return '';
    if (function_exists('mb_strlen') && function_exists('mb_substr')) {
        $len = mb_strlen($address, 'UTF-8');
        if ($len <= 6) return str_repeat('*', $len);
        return mb_substr($address, 0, 6, 'UTF-8') . '****';
    }
    $len = strlen($address);
    return $len <= 6 ? str_repeat('*', $len) : substr($address, 0, 6) . '****';
}

/* 平台占位昵称统一视为「未留名」，避免详情显示「美团客人」这类无意义名字 */
function order_sync_customer_display_name($name)
{
    $name = trim((string)$name);
    if ($name === '') return '未留名';
    $placeholders = array(
        '美团客人', '美团用户', '美团顾客', '饿了么顾客', '饿了么用户',
        '微信用户', '支付宝用户', '平台用户', '匿名用户', '匿名', '顾客', '客人', '用户'
    );
    return in_array($name, $placeholders, true) ? '未留名' : $name;
}

/* 地址清洗：兼容 @#、# 分隔，去掉空段与重复段 */
function order_sync_clean_address($address)
{
    $address = trim((string)$address);
    if ($address === '') return '';
    $parts = preg_split('/[#@]+/u', $address);
    if (!is_array($parts)) $parts = array($address);
    $out = array();
    foreach ($parts as $p) {
        $p = trim(preg_replace('/\s+/u', ' ', (string)$p));
        if ($p === '') continue;
        if (!in_array($p, $out, true)) $out[] = $p;
    }
    return implode(' ', $out);
}

/* 配送方式：优先可读字符串；否则按地址/订单类型判断，避免直接显示 4 这类状态码 */
function order_sync_delivery_type_name($deliveryCfg, $delivery, $addr, $orderTypeName)
{
    foreach (array($deliveryCfg, $delivery) as $src) {
        foreach (array('deliveryTypeStr', 'deliveryTypeName', 'deliveryType') as $k) {
            if (!isset($src[$k])) continue;
            $v = trim((string)$src[$k]);
            if ($v !== '' && !preg_match('/^\d+$/', $v)) return $v;
        }
    }

    $addrText = '';
    if (isset($addr['recipientAddress'])) $addrText = order_sync_clean_address($addr['recipientAddress']);
    if ($addrText === '' && isset($delivery['deliveryAddress'])) $addrText = order_sync_clean_address($delivery['deliveryAddress']);
    if ($addrText !== '') {
        if (strpos($addrText, '自取') !== false || strpos($addrText, '自提') !== false) return '到店自取';
        return '外卖配送';
    }

    if ($orderTypeName === '外卖') return '外卖配送';
    if ($orderTypeName === '外带') return '到店自取';
    if ($orderTypeName === '堂食') return '堂食';
    return $orderTypeName !== '' ? $orderTypeName : '—';
}

/* 详情页统一的顾客 / 配送字段（员工、收银、后台共用） */
function order_sync_detail_out($row, $raw, $canAmount)
{
    $base = (isset($raw['orderBaseInfo']) && is_array($raw['orderBaseInfo'])) ? $raw['orderBaseInfo'] : array();
    $addr = (isset($base['addressDTO']) && is_array($base['addressDTO'])) ? $base['addressDTO'] : array();
    $user = (isset($raw['userInfo']) && is_array($raw['userInfo'])) ? $raw['userInfo'] : array();
    $delivery = (isset($raw['deliveryInfo']) && is_array($raw['deliveryInfo'])) ? $raw['deliveryInfo'] : array();
    if (isset($delivery[0]) && is_array($delivery[0])) $delivery = $delivery[0];
    $deliveryCfg = (isset($raw['deliveryConfig']) && is_array($raw['deliveryConfig'])) ? $raw['deliveryConfig'] : array();

    $basePhone = isset($base['phone']) && trim((string)$base['phone']) !== '' ? trim((string)$base['phone']) : '';
    $basePrivacy = isset($base['privacyPhone']) && trim((string)$base['privacyPhone']) !== '' ? trim((string)$base['privacyPhone']) : '';
    $addrPhone = isset($addr['recipientPhone']) && trim((string)$addr['recipientPhone']) !== '' ? trim((string)$addr['recipientPhone']) : '';
    $rawUserPhone = isset($user['phone']) && trim((string)$user['phone']) !== '' ? trim((string)$user['phone']) : '';
    $addrName = isset($addr['recipientName']) && trim((string)$addr['recipientName']) !== '' ? trim((string)$addr['recipientName']) : '';

    $userName = isset($user['userName']) && trim((string)$user['userName']) !== '' ? trim((string)$user['userName']) : (string)$row['user_name'];
    if ($userName === '') $userName = $addrName;
    $displayName = order_sync_customer_display_name($userName);
    $nameOut = $displayName === '未留名' ? $displayName : ($canAmount ? $displayName : order_sync_portal_mask_name($displayName));

    $userPhone = $rawUserPhone !== '' ? $rawUserPhone : (string)$row['phone'];
    if ($userPhone === '') $userPhone = $addrPhone;
    if ($userPhone === '') $userPhone = $basePrivacy;
    /* 美团外卖：base/user phone 为空，号码来自 addressDTO，标记为平台隐私号 */
    $phonePrivacy = $userPhone !== '' && $basePhone === '' && $rawUserPhone === ''
        && ($userPhone === $addrPhone || $userPhone === $basePrivacy);

    $deliveryAddress = '';
    if (isset($delivery['deliveryAddress'])) $deliveryAddress = (string)$delivery['deliveryAddress'];
    elseif (isset($delivery['address'])) $deliveryAddress = (string)$delivery['address'];
    if ($deliveryAddress === '' && $addr) {
        $addrLine = isset($addr['recipientAddress']) ? trim((string)$addr['recipientAddress']) : '';
        $house = isset($addr['recipientHouseNumber']) ? trim((string)$addr['recipientHouseNumber']) : '';
        if ($addrLine === '') {
            $addrLine = trim(implode('', array(
                isset($addr['recipientProvince']) ? (string)$addr['recipientProvince'] : '',
                isset($addr['recipientCity']) ? (string)$addr['recipientCity'] : '',
                isset($addr['recipientArea']) ? (string)$addr['recipientArea'] : ''
            )));
        }
        if ($addrLine !== '' && $house !== '' && strpos($addrLine, $house) === false) $addrLine .= ' ' . $house;
        $deliveryAddress = $addrLine;
    }
    $deliveryAddress = order_sync_clean_address($deliveryAddress);

    $orderTypeName = order_sync_order_type_name(isset($row['order_type']) ? $row['order_type'] : 0);
    $deliveryType = order_sync_delivery_type_name($deliveryCfg, $delivery, $addr, $orderTypeName);
    $deliveryName = isset($delivery['deliveryName']) ? trim((string)$delivery['deliveryName']) : '';
    $deliveryPhone = isset($delivery['deliveryPhone']) ? trim((string)$delivery['deliveryPhone']) : '';

    return array(
        'user' => array(
            'name' => $nameOut,
            'phone' => $canAmount ? $userPhone : order_sync_portal_mask_phone($userPhone),
            'phonePrivacy' => $phonePrivacy
        ),
        'delivery' => array(
            'type' => $deliveryType,
            'address' => $canAmount ? $deliveryAddress : order_sync_portal_mask_address($deliveryAddress),
            'name' => $canAmount ? $deliveryName : order_sync_portal_mask_name($deliveryName),
            'phone' => $canAmount ? $deliveryPhone : order_sync_portal_mask_phone($deliveryPhone)
        )
    );
}

/* 从订单快照的 payInfo 中取支付方式（列表与详情共用） */
function order_sync_portal_pay_method($raw)
{
    $pay = (isset($raw['payInfo']) && is_array($raw['payInfo'])) ? $raw['payInfo'] : array();
    foreach (array('payTypeStr', 'payType', 'payChannelName') as $k) {
        if (isset($pay[$k]) && trim((string)$pay[$k]) !== '') return trim((string)$pay[$k]);
    }
    $base = (isset($raw['orderBaseInfo']) && is_array($raw['orderBaseInfo'])) ? $raw['orderBaseInfo'] : array();
    foreach (array('payTypeStr', 'payType') as $k) {
        if (isset($base[$k]) && trim((string)$base[$k]) !== '') return trim((string)$base[$k]);
    }
    return '';
}

/* 从订单快照提取商品行（列表与详情共用）；$canAmount=false 时不返回单价与金额 */
function order_sync_products_from_raw($raw, $canAmount, $limit = 0)
{
    $products = array();
    foreach (array('productInfo', 'products', 'orderProducts') as $k) {
        if (isset($raw[$k]) && is_array($raw[$k])) { $products = $raw[$k]; break; }
    }

    $items = array();
    $countAll = 0;
    $totalQty = 0;
    foreach ($products as $p) {
        if (!is_array($p)) continue;
        $countAll++;
        $spuName = trim((string)(isset($p['spuName']) ? $p['spuName'] : ''));
        $skuName = trim((string)(isset($p['skuName']) ? $p['skuName'] : ''));
        $name = $spuName !== '' && $skuName !== '' ? $spuName . ' · ' . $skuName : ($spuName !== '' ? $spuName : $skuName);
        if ($name === '') $name = '商品 ' . (isset($p['spuId']) ? $p['spuId'] : '');
        $count = isset($p['skuCount']) ? (int)$p['skuCount']
            : (isset($p['count']) ? (int)$p['count']
            : (isset($p['quantity']) ? (int)$p['quantity'] : (isset($p['num']) ? (int)$p['num'] : 1)));
        if ($count < 0) $count = 0;
        $totalQty += $count;
        if ($limit > 0 && count($items) >= $limit) continue;

        $price = isset($p['skuPrice']) ? (float)$p['skuPrice']
            : (isset($p['price']) ? (float)$p['price']
            : (isset($p['unitPrice']) ? (float)$p['unitPrice'] : 0));
        $total = isset($p['itemTotalPrice']) ? (float)$p['itemTotalPrice']
            : (isset($p['totalPrice']) ? (float)$p['totalPrice']
            : (isset($p['amount']) ? (float)$p['amount'] : $price * $count));

        $items[] = array(
            'name' => $name,
            'groupName' => isset($p['groupName']) ? (string)$p['groupName'] : '',
            'count' => $count,
            'price' => $canAmount ? $price : null,
            'total' => $canAmount ? $total : null
        );
    }
    return array('items' => $items, 'itemCount' => $countAll, 'totalQuantity' => $totalQty);
}

/* 商品件数：优先 payInfo.totalQuantity，否则按商品行数量求和 */
function order_sync_products_quantity($raw, $fallback)
{
    $pay = (isset($raw['payInfo']) && is_array($raw['payInfo'])) ? $raw['payInfo'] : array();
    $q = isset($pay['totalQuantity']) ? (int)$pay['totalQuantity'] : 0;
    return $q > 0 ? $q : (int)$fallback;
}

function api_order_portal_list($in)
{
    $acc = require_login();
    order_sync_require_tables();
    order_sync_require_columns();
    $canAmount = order_sync_portal_can_view_amount($acc);

    $date = order_sync_valid_date(isset($in['date']) ? $in['date'] : today_d());
    $status = isset($in['status']) ? (string)$in['status'] : 'all';
    $channel = order_sync_valid_channel(isset($in['channel']) ? $in['channel'] : 'all');
    $stage = order_sync_valid_stage(isset($in['stage']) ? $in['stage'] : 'all');
    $keyword = str_limit(trim((string)(isset($in['keyword']) ? $in['keyword'] : '')), 60);
    $page = max(1, (int)(isset($in['page']) ? $in['page'] : 1));
    $pageSize = max(1, min(50, (int)(isset($in['pageSize']) ? $in['pageSize'] : 20)));
    $offset = ($page - 1) * $pageSize;

    $where = array('1=1');
    $params = array();
    if ($date !== '') {
        $where[] = 'biz_date = ?';
        $params[] = $date;
    }
    if ($status === 'ongoing') $where[] = 'status IN (60,66,70)';
    elseif ($status === 'done') $where[] = 'status = 80';
    elseif ($status === 'cancelled') $where[] = 'status IN (20,99)';
    elseif ($status === 'unpaid') $where[] = 'status = 10';
    order_sync_apply_list_filters($where, $params, $channel, $stage);

    if ($keyword !== '') {
        /* 支持手机号检索；返回结果仍按角色脱敏，不返回顾客手机号 */
        $where[] = '(order_id LIKE ? OR pick_up_no LIKE ? OR order_desc LIKE ? OR phone LIKE ? OR user_name LIKE ?)';
        $like = '%' . $keyword . '%';
        array_push($params, $like, $like, $like, $like, $like);
    }
    $whereSql = implode(' AND ', $where);

    $sumCols = 'COUNT(*) AS n, COALESCE(SUM(CASE WHEN meal_stage = \'done\' THEN 1 ELSE 0 END),0) AS meals, COALESCE(SUM(refunded),0) AS refunded';
    if ($canAmount) $sumCols .= ', COALESCE(SUM(income),0) AS income';
    $st = db()->prepare('SELECT ' . $sumCols . ' FROM tastien_orders WHERE ' . $whereSql);
    $st->execute($params);
    $sum = $st->fetch();
    $total = (int)$sum['n'];

    $st = db()->prepare('SELECT * FROM tastien_orders WHERE ' . $whereSql . ' ORDER BY estimated_time DESC, synced_at DESC LIMIT ' . $pageSize . ' OFFSET ' . $offset);
    $st->execute($params);
    $rows = $st->fetchAll();

    $list = array();
    foreach ($rows as $r) {
        $raw = json_field($r['raw_json'], array());
        $channelCode = order_sync_row_channel($r);
        $mealStage = order_sync_row_meal_stage($r);
        $prod = order_sync_products_from_raw($raw, $canAmount, 6);
        $userName = (string)$r['user_name'];
        $userPhone = (string)$r['phone'];
        $displayName = order_sync_customer_display_name($userName);
        $item = array(
            'orderId' => (string)$r['order_id'],
            'pickUpNo' => (string)$r['pick_up_no'],
            'daySn' => $r['day_sn'] !== null ? (int)$r['day_sn'] : null,
            'platformName' => order_sync_platform_name($r['platform'], isset($r['platform_str']) ? $r['platform_str'] : ''),
            'channel' => $channelCode,
            'channelName' => order_sync_channel_name($channelCode),
            'orderType' => (int)$r['order_type'],
            'orderTypeName' => order_sync_order_type_name($r['order_type']),
            'status' => (int)$r['status'],
            'statusName' => order_sync_order_status_name($r['status']),
            'refunded' => !empty($r['refunded']),
            'mealStage' => $mealStage,
            'mealStageName' => order_sync_meal_stage_name($mealStage),
            'estimatedTime' => iso($r['estimated_time']),
            'bizDate' => (string)$r['biz_date'],
            'mealStatus' => (int)$r['meal_status'],
            'mealStatusName' => order_sync_meal_status_name($r['meal_status']),
            'mealTime' => iso($r['meal_time']),
            'payMethod' => order_sync_portal_pay_method($raw),
            'userName' => $displayName === '未留名' ? $displayName : ($canAmount ? $displayName : order_sync_portal_mask_name($displayName)),
            'phone' => $canAmount ? $userPhone : order_sync_portal_mask_phone($userPhone),
            'desc' => (string)$r['order_desc'],
            'items' => $prod['items'],
            'itemCount' => $prod['itemCount'],
            'totalQuantity' => order_sync_products_quantity($raw, $prod['totalQuantity']),
            'income' => $canAmount ? (float)$r['income'] : null,
            'totalAmount' => $canAmount ? (float)$r['total_amount'] : null,
            'hasDetail' => !empty($r['detail_synced_at'])
        );
        $list[] = $item;
    }

    return array(
        'total' => $total,
        'page' => $page,
        'pageSize' => $pageSize,
        'refreshSec' => order_sync_portal_refresh_sec(),
        'canViewAmount' => $canAmount,
        'summary' => array(
            'income' => $canAmount ? (float)$sum['income'] : null,
            'meals' => (int)$sum['meals'],
            'refunded' => (int)$sum['refunded']
        ),
        'list' => $list
    );
}

function api_order_portal_get($in)
{
    $acc = require_login();
    order_sync_require_tables();
    order_sync_require_columns();
    $canAmount = order_sync_portal_can_view_amount($acc);

    $orderId = str_limit(trim((string)(isset($in['orderId']) ? $in['orderId'] : '')), 40);
    if ($orderId === '') throw new ApiException('缺少 orderId', 'BAD_REQUEST', 400);

    $st = db()->prepare('SELECT * FROM tastien_orders WHERE order_id = ?');
    $st->execute(array($orderId));
    $row = $st->fetch();
    if (!$row) throw new ApiException('订单不存在或尚未同步', 'NOT_FOUND', 404);

    $raw = json_field($row['raw_json'], array());
    $base = (isset($raw['orderBaseInfo']) && is_array($raw['orderBaseInfo'])) ? $raw['orderBaseInfo'] : array();
    $addr = (isset($base['addressDTO']) && is_array($base['addressDTO'])) ? $base['addressDTO'] : array();
    $pay = (isset($raw['payInfo']) && is_array($raw['payInfo'])) ? $raw['payInfo'] : array();
    $user = (isset($raw['userInfo']) && is_array($raw['userInfo'])) ? $raw['userInfo'] : array();
    $delivery = (isset($raw['deliveryInfo']) && is_array($raw['deliveryInfo'])) ? $raw['deliveryInfo'] : array();
    if (isset($delivery[0]) && is_array($delivery[0])) $delivery = $delivery[0];
    $deliveryCfg = (isset($raw['deliveryConfig']) && is_array($raw['deliveryConfig'])) ? $raw['deliveryConfig'] : array();

    $channelCode = order_sync_row_channel($row);
    $mealStage = order_sync_row_meal_stage($row);
    $order = array(
        'orderId' => (string)$row['order_id'],
        'pickUpNo' => (string)$row['pick_up_no'],
        'daySn' => $row['day_sn'] !== null ? (int)$row['day_sn'] : null,
        'platformName' => order_sync_platform_name($row['platform'], isset($row['platform_str']) ? $row['platform_str'] : ''),
        'channel' => $channelCode,
        'channelName' => order_sync_channel_name($channelCode),
        'orderTypeName' => order_sync_order_type_name($row['order_type']),
        'status' => (int)$row['status'],
        'statusName' => order_sync_order_status_name($row['status']),
        'refunded' => !empty($row['refunded']),
        'mealStage' => $mealStage,
        'mealStageName' => order_sync_meal_stage_name($mealStage),
        'estimatedTime' => iso($row['estimated_time']),
        'completedTime' => iso($row['completed_time']),
        'bizDate' => (string)$row['biz_date'],
        'desc' => (string)$row['order_desc'],
        'deskName' => (string)$row['desk_name'],
        'deccaName' => (string)$row['decca_name'],
        'mealStatus' => (int)$row['meal_status'],
        'mealStatusName' => order_sync_meal_status_name($row['meal_status']),
        'mealTime' => iso($row['meal_time']),
        'mealOperate' => (string)$row['meal_operate'],
        'income' => $canAmount ? (float)$row['income'] : null,
        'totalAmount' => $canAmount ? (float)$row['total_amount'] : null,
        'userPaidAmount' => $canAmount ? (float)$row['user_paid_amount'] : null,
        'discountAmount' => $canAmount ? (float)$row['discount_amount'] : null
    );

    $prod = order_sync_products_from_raw($raw, $canAmount);
    $items = $prod['items'];

    $payOut = array(
        'payMethod' => order_sync_portal_pay_method($raw),
        'totalQuantity' => isset($pay['totalQuantity']) ? (int)$pay['totalQuantity'] : null,
        'totalAmount' => $canAmount ? (isset($pay['totalAmount']) ? (float)$pay['totalAmount'] : (float)$row['total_amount']) : null,
        'userPaidAmount' => $canAmount ? (isset($pay['userPaidAmount']) ? (float)$pay['userPaidAmount'] : (float)$row['user_paid_amount']) : null,
        'discountAmount' => $canAmount ? (isset($pay['discountAmount']) ? (float)$pay['discountAmount'] : (float)$row['discount_amount']) : null,
        'income' => $canAmount ? (isset($pay['income']) ? (float)$pay['income'] : (float)$row['income']) : null
    );

    $detailOut = order_sync_detail_out($row, $raw, $canAmount);
    $userOut = $detailOut['user'];
    $deliveryOut = $detailOut['delivery'];

    $st = db()->prepare('SELECT * FROM tastien_meal_logs WHERE order_id = ? ORDER BY COALESCE(meal_time, predict_meal_time) ASC, id ASC');
    $st->execute(array($orderId));
    $meals = array();
    foreach ($st->fetchAll() as $m) {
        $meals[] = array(
            'id' => (int)$m['id'],
            'mealStatus' => (int)$m['meal_status'],
            'mealStatusName' => order_sync_meal_status_name($m['meal_status']),
            'predictMealTime' => iso($m['predict_meal_time']),
            'mealTime' => iso($m['meal_time']),
            'operate' => (string)$m['operate'],
            'delayComplete' => (bool)$m['delay_complete'],
            'mealSource' => (string)$m['meal_source']
        );
    }

    return array(
        'canViewAmount' => $canAmount,
        'order' => $order,
        'items' => $items,
        'pay' => $payOut,
        'user' => $userOut,
        'delivery' => $deliveryOut,
        'meals' => $meals
    );
}

/* ---------------- 出餐记录 ---------------- */

function api_order_meals($in)
{
    require_admin();
    order_sync_require_tables();

    $date = order_sync_valid_date(isset($in['date']) ? $in['date'] : today_d());
    $status = isset($in['status']) ? (string)$in['status'] : 'all';
    $keyword = str_limit(trim((string)(isset($in['keyword']) ? $in['keyword'] : '')), 60);
    $page = max(1, (int)(isset($in['page']) ? $in['page'] : 1));
    $pageSize = max(1, min(100, (int)(isset($in['pageSize']) ? $in['pageSize'] : 20)));
    $offset = ($page - 1) * $pageSize;

    $where = array('1=1');
    $params = array();
    if ($date !== '') {
        $where[] = 'm.biz_date = ?';
        $params[] = $date;
    }
    if ($status === 'done') $where[] = 'm.meal_status IN (2,4)';
    elseif ($status === 'pending') $where[] = 'm.meal_status IN (0,1,5)';
    elseif ($status === 'cancelled') $where[] = 'm.meal_status = 3';
    elseif ($status === 'delayed') $where[] = 'm.meal_status = 5';

    if ($keyword !== '') {
        $where[] = '(m.order_id LIKE ? OR m.pick_up_no LIKE ? OR m.operate LIKE ? OR m.meal_source LIKE ?)';
        $like = '%' . $keyword . '%';
        array_push($params, $like, $like, $like, $like);
    }
    $whereSql = implode(' AND ', $where);

    $st = db()->prepare('SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN m.meal_status IN (2,4) THEN 1 ELSE 0 END),0) AS done, COALESCE(SUM(CASE WHEN m.meal_status IN (0,1,5) THEN 1 ELSE 0 END),0) AS pending, COALESCE(SUM(CASE WHEN m.meal_status = 3 THEN 1 ELSE 0 END),0) AS cancelled, COALESCE(SUM(CASE WHEN m.meal_status = 5 THEN 1 ELSE 0 END),0) AS delayed FROM tastien_meal_logs m WHERE ' . $whereSql);
    $st->execute($params);
    $sum = $st->fetch();
    $total = (int)$sum['n'];

    $st = db()->prepare('SELECT m.* FROM tastien_meal_logs m WHERE ' . $whereSql . ' ORDER BY COALESCE(m.meal_time, m.predict_meal_time, m.synced_at) DESC LIMIT ' . $pageSize . ' OFFSET ' . $offset);
    $st->execute($params);
    $rows = $st->fetchAll();

    $list = array();
    foreach ($rows as $r) $list[] = order_sync_meal_out($r);

    return array(
        'total' => $total,
        'page' => $page,
        'pageSize' => $pageSize,
        'summary' => array(
            'done' => (int)$sum['done'],
            'pending' => (int)$sum['pending'],
            'cancelled' => (int)$sum['cancelled'],
            'delayed' => (int)$sum['delayed']
        ),
        'list' => $list
    );
}

/* ---------------- 旧出餐播报队列（已废弃，仅保留历史数据查询） ---------------- */

function order_sync_queue_out($r)
{
    return array(
        'id' => (int)$r['id'],
        'mealLogId' => (int)$r['meal_log_id'],
        'orderId' => (string)$r['order_id'],
        'pickUpNo' => (string)$r['pick_up_no'],
        'daySn' => $r['day_sn'] !== null ? (int)$r['day_sn'] : null,
        'platform' => (int)$r['platform'],
        'platformName' => order_sync_platform_name($r['platform']),
        'mealTime' => iso($r['meal_time']),
        'content' => (string)$r['content'],
        'status' => (string)$r['status'],
        'attempts' => (int)$r['attempts'],
        'lastError' => (string)$r['last_error'],
        'createdAt' => iso($r['created_at']),
        'processedAt' => iso($r['processed_at'])
    );
}

function api_order_broadcast_queue($in)
{
    require_admin();
    order_sync_require_tables();

    $status = isset($in['status']) ? (string)$in['status'] : 'all';
    $page = max(1, (int)(isset($in['page']) ? $in['page'] : 1));
    $pageSize = max(1, min(100, (int)(isset($in['pageSize']) ? $in['pageSize'] : 20)));
    $offset = ($page - 1) * $pageSize;

    $where = '1=1';
    $params = array();
    if (in_array($status, array('pending', 'processing', 'done', 'failed'), true)) {
        $where = 'status = ?';
        $params[] = $status;
    }

    $st = db()->prepare('SELECT COUNT(*) AS n FROM tastien_broadcast_queue WHERE ' . $where);
    $st->execute($params);
    $total = (int)$st->fetchColumn();

    $st = db()->prepare('SELECT * FROM tastien_broadcast_queue WHERE ' . $where . ' ORDER BY id DESC LIMIT ' . $pageSize . ' OFFSET ' . $offset);
    $st->execute($params);
    $rows = $st->fetchAll();

    $list = array();
    foreach ($rows as $r) $list[] = order_sync_queue_out($r);

    return array(
        'total' => $total,
        'page' => $page,
        'pageSize' => $pageSize,
        'counts' => order_sync_queue_counts(),
        'list' => $list
    );
}
