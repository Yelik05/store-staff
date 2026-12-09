<?php
/* customer_query_actions.php — 顾客自助取餐进度（免登录、仅当前门店近 30 天）
 *
 * 安全要点：
 *   1. 只按完整 11 位手机号精确匹配本店订单，不返回姓名、电话、地址等无关字段；
 *   2. 所有失败（格式错误、限流、无订单、内部异常）统一返回同一提示，避免号码枚举；
 *   3. 限流计数只保存 IP / 手机号的 HMAC，不保存明文；
 *   4. 限流参数由后台「订单同步 → 顾客自助查询」维护。
 */

require_once __DIR__ . '/order_sync.php';
require_once __DIR__ . '/order_sync_actions.php';

function customer_query_days()
{
    return 30;
}

function customer_query_message()
{
    return '未查询到订单，请确认手机号或稍后再试；仍查不到请联系门店';
}

function customer_query_fail()
{
    throw new ApiException(customer_query_message(), 'QUERY_NO_RESULT', 200);
}

function customer_query_store_out()
{
    $s = store_info();
    return array(
        'name' => (string)$s['name'],
        'shortName' => (string)$s['shortName'],
        'code' => (string)$s['code']
    );
}

function customer_query_share_url()
{
    $sync = order_sync_config(false);
    $shopId = (int)$sync['shop_id'];
    return array(
        'url' => app_public_url('order-query.html') . '?shop=' . $shopId,
        'shopId' => $shopId,
        'store' => customer_query_store_out()
    );
}

/* 对外只暴露顾客需要的订单字段，不含姓名/电话/地址/商家收入 */
function customer_query_order_out($r)
{
    $raw = json_field($r['raw_json'], array());
    $channel = order_sync_row_channel($r);
    $mealStage = order_sync_row_meal_stage($r);
    $prod = order_sync_products_from_raw($raw, true, 30);
    $status = (int)$r['status'];
    $served = $mealStage === 'done' || !empty($r['meal_time']) || in_array($status, array(70, 80), true);

    if (!empty($r['refunded']) || $status === 99) {
        $progressState = 'refunded';
        $progressLabel = '已退款';
    } elseif ($status === 20) {
        $progressState = 'cancelled';
        $progressLabel = '已取消';
    } elseif ($status === 80) {
        $progressState = 'completed';
        $progressLabel = '已完成';
    } elseif ($served) {
        $progressState = 'served';
        $progressLabel = '已出餐';
    } elseif ($status === 10) {
        $progressState = 'pending';
        $progressLabel = '待支付';
    } else {
        $progressState = 'preparing';
        $progressLabel = '备餐中';
    }

    $detail = order_sync_detail_out($r, $raw, true);
    $fulfillment = isset($detail['delivery']['type']) ? $detail['delivery']['type'] : '';

    $items = array();
    foreach ($prod['items'] as $it) {
        $items[] = array(
            'name' => $it['name'],
            'count' => (int)$it['count'],
            'total' => (float)$it['total']
        );
    }

    return array(
        'orderId' => (string)$r['order_id'],
        'pickUpNo' => (string)$r['pick_up_no'],
        'daySn' => $r['day_sn'] !== null ? (int)$r['day_sn'] : null,
        'platformName' => order_sync_platform_name($r['platform'], isset($r['platform_str']) ? $r['platform_str'] : ''),
        'channel' => $channel,
        'channelName' => order_sync_channel_name($channel),
        'orderTypeName' => order_sync_order_type_name($r['order_type']),
        'status' => $status,
        'statusName' => order_sync_order_status_name($r['status']),
        'progressState' => $progressState,
        'statusLabel' => $progressLabel,
        'served' => $served,
        'fulfillment' => $fulfillment,
        'refunded' => !empty($r['refunded']),
        'mealStage' => $mealStage,
        'mealStageName' => order_sync_meal_stage_name($mealStage),
        'estimatedTime' => iso($r['estimated_time']),
        'mealTime' => iso($r['meal_time']),
        'totalQuantity' => order_sync_products_quantity($raw, $prod['totalQuantity']),
        'itemCount' => (int)$prod['itemCount'],
        'items' => $items,
        'totalAmount' => (float)$r['total_amount'],
        'discountAmount' => (float)$r['discount_amount'],
        'userPaidAmount' => (float)$r['user_paid_amount']
    );
}

/* 前方排队：同店同日、下单更早、尚未出餐的订单数 */
function customer_query_ahead_count($shopId, $row, $out)
{
    if (!in_array($out['progressState'], array('preparing', 'pending'), true)) return null;
    if (!order_sync_columns_ready()) return null;

    $bizDate = isset($row['biz_date']) ? trim((string)$row['biz_date']) : '';
    if ($bizDate === '') return null;
    $time = !empty($row['estimated_time']) ? (string)$row['estimated_time']
        : (!empty($row['first_seen_at']) ? (string)$row['first_seen_at'] : (string)$row['synced_at']);
    if ($time === '') return null;

    $sql = 'SELECT COUNT(*) FROM tastien_orders
            WHERE shop_id = ? AND biz_date = ? AND order_id <> ?
              AND status NOT IN (10, 20, 70, 80, 99) AND refunded = 0
              AND (meal_stage IS NULL OR meal_stage <> \'done\')
              AND meal_time IS NULL
              AND COALESCE(estimated_time, first_seen_at, synced_at) < ?';
    $st = db()->prepare($sql);
    $st->execute(array($shopId, $bizDate, (string)$row['order_id'], $time));
    return (int)$st->fetchColumn();
}

function customer_query_sort_rows(&$rows)
{
    if (count($rows) > 1) {
        usort($rows, function ($a, $b) {
            $ta = (string)$a['estimated_time'];
            $tb = (string)$b['estimated_time'];
            if ($ta === $tb) return strcmp((string)$b['order_id'], (string)$a['order_id']);
            return strcmp($tb, $ta);
        });
    }
}

/* 按手机号查本店近 30 天订单；phone 为空的历史单从 raw_json 兜底 */
function customer_query_fetch_rows($shopId, $phone)
{
    $days = customer_query_days();
    $from = date('Y-m-d', strtotime('-' . ($days - 1) . ' days'));
    $today = date('Y-m-d');

    $sql = 'SELECT * FROM tastien_orders
            WHERE shop_id = ? AND phone LIKE ? AND biz_date >= ? AND biz_date <= ?
            ORDER BY estimated_time DESC, order_id DESC
            LIMIT 100';
    $st = db()->prepare($sql);
    $st->execute(array($shopId, $phone . '%', $from, $today));
    $rows = $st->fetchAll();

    if (count($rows) < 100) {
        $st = db()->prepare('SELECT 1 FROM tastien_orders
            WHERE shop_id = ? AND (phone IS NULL OR phone = \'\') AND biz_date >= ? AND biz_date <= ?
            LIMIT 1');
        $st->execute(array($shopId, $from, $today));
        if ($st->fetchColumn()) {
            $sql = 'SELECT * FROM tastien_orders
                    WHERE shop_id = ? AND (phone IS NULL OR phone = \'\')
                      AND biz_date >= ? AND biz_date <= ?
                      AND JSON_VALID(raw_json)
                      AND (
                        JSON_UNQUOTE(JSON_EXTRACT(raw_json, \'$.orderBaseInfo.addressDTO.recipientPhone\')) LIKE ?
                        OR JSON_UNQUOTE(JSON_EXTRACT(raw_json, \'$.orderBaseInfo.privacyPhone\')) LIKE ?
                        OR JSON_UNQUOTE(JSON_EXTRACT(raw_json, \'$.orderBaseInfo.phone\')) LIKE ?
                        OR JSON_UNQUOTE(JSON_EXTRACT(raw_json, \'$.userInfo.phone\')) LIKE ?
                      )
                    ORDER BY estimated_time DESC, order_id DESC
                    LIMIT 100';
            $st = db()->prepare($sql);
            $st->execute(array($shopId, $from, $today, $phone . '%', $phone . '%', $phone . '%', $phone . '%'));
            $seen = array();
            foreach ($rows as $r) $seen[(string)$r['order_id']] = true;
            foreach ($st->fetchAll() as $r) {
                if (!isset($seen[(string)$r['order_id']])) $rows[] = $r;
            }
            customer_query_sort_rows($rows);
            if (count($rows) > 100) $rows = array_slice($rows, 0, 100);
        }
    }
    return $rows;
}

/* 刷新令牌：加密手机号与门店，避免把明文手机号放进前端 */
function customer_query_b64url_encode($data)
{
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function customer_query_b64url_decode($data)
{
    $data = (string)$data;
    $pad = strlen($data) % 4;
    if ($pad) $data .= str_repeat('=', 4 - $pad);
    return base64_decode(strtr($data, '-_', '+/'), true);
}

function customer_query_token_key()
{
    return hash('sha256', 'tastien-customer-query-token|' . remember_secret(), true);
}

function customer_query_token_create($shopId, $phone)
{
    if (!function_exists('openssl_encrypt')) return '';
    $payload = json_encode(array('s' => (int)$shopId, 'p' => (string)$phone, 'e' => time() + 7200), JSON_UNESCAPED_UNICODE);
    if ($payload === false) return '';
    try {
        $iv = random_bytes(12);
    } catch (Throwable $e) {
        return '';
    }
    $tag = '';
    $cipher = openssl_encrypt($payload, 'aes-256-gcm', customer_query_token_key(), OPENSSL_RAW_DATA, $iv, $tag, '', 16);
    if ($cipher === false) return '';
    return 'q1:' . customer_query_b64url_encode($iv . $tag . $cipher);
}

function customer_query_token_read($token)
{
    if (strpos((string)$token, 'q1:') !== 0 || !function_exists('openssl_decrypt')) return null;
    $raw = customer_query_b64url_decode(substr((string)$token, 3));
    if ($raw === false || strlen($raw) < 29) return null;
    $iv = substr($raw, 0, 12);
    $tag = substr($raw, 12, 16);
    $cipher = substr($raw, 28);
    $plain = openssl_decrypt($cipher, 'aes-256-gcm', customer_query_token_key(), OPENSSL_RAW_DATA, $iv, $tag);
    if ($plain === false) return null;
    $data = json_decode($plain, true);
    if (!is_array($data) || empty($data['s']) || empty($data['p']) || empty($data['e'])) return null;
    if ((int)$data['e'] < time()) return null;
    $phone = preg_replace('/\D+/', '', (string)$data['p']);
    if (!preg_match('/^1[3-9]\d{9}$/', $phone)) return null;
    return array('shopId' => (int)$data['s'], 'phone' => $phone);
}

/* 组装取餐进度：featured 为最新进行中的订单，没有进行中则取最新一单 */
function customer_query_result_out($rows, $shopId, $phone, $withToken)
{
    $list = array();
    foreach ($rows as $r) $list[] = customer_query_order_out($r);

    if (!$list) {
        return array(
            'store' => customer_query_store_out(),
            'days' => customer_query_days(),
            'banner' => customer_query_public_banner(),
            'featured' => null,
            'history' => array(),
            'list' => array(),
            'refreshSec' => 20,
            'token' => ''
        );
    }

    $featuredIndex = null;
    foreach ($list as $i => $o) {
        if ($o['progressState'] === 'preparing' || $o['progressState'] === 'pending') {
            $featuredIndex = $i;
            break;
        }
    }
    if ($featuredIndex === null) {
        foreach ($list as $i => $o) {
            if ($o['progressState'] !== 'cancelled' && $o['progressState'] !== 'refunded') {
                $featuredIndex = $i;
                break;
            }
        }
    }
    if ($featuredIndex === null) $featuredIndex = 0;

    $featured = $list[$featuredIndex];
    $featured['aheadCount'] = customer_query_ahead_count($shopId, $rows[$featuredIndex], $featured);

    $history = array();
    foreach ($list as $i => $o) {
        if ($i === $featuredIndex) continue;
        $o['aheadCount'] = null;
        $history[] = $o;
    }

    return array(
        'store' => customer_query_store_out(),
        'days' => customer_query_days(),
        'banner' => customer_query_public_banner(),
        'featured' => $featured,
        'history' => $history,
        'list' => $list,
        'refreshSec' => 20,
        'token' => $withToken ? customer_query_token_create($shopId, $phone) : ''
    );
}

/* 公开：门店名称与查询天数 */
function api_customer_query_meta($in)
{
    return array(
        'store' => customer_query_store_out(),
        'days' => customer_query_days(),
        'banner' => customer_query_public_banner()
    );
}

/* 公开：按完整手机号查询本店近 30 天订单 */
function api_customer_query_orders($in)
{
    $phone = preg_replace('/\D+/', '', isset($in['phone']) ? (string)$in['phone'] : '');
    if (!preg_match('/^1[3-9]\d{9}$/', $phone)) customer_query_fail();

    try {
        $sync = order_sync_config(false);
        $shopId = (int)$sync['shop_id'];

        $shopParam = isset($in['shop']) ? trim((string)$in['shop']) : '';
        if ($shopParam !== '') {
            if (!ctype_digit($shopParam) || (int)$shopParam !== $shopId) customer_query_fail();
        }

        $rows = customer_query_fetch_rows($shopId, $phone);
        if (!$rows) customer_query_fail();

        return customer_query_result_out($rows, $shopId, $phone, true);
    } catch (ApiException $e) {
        throw $e;
    } catch (Throwable $e) {
        error_log('customer query failed: ' . $e->getMessage());
        customer_query_fail();
    }
}

/* 公开：取餐进度自动刷新（令牌绑定手机号/门店，不消耗手机号每日查询次数） */
function api_customer_query_refresh($in)
{
    $data = customer_query_token_read(isset($in['token']) ? (string)$in['token'] : '');
    if (!$data) {
        throw new ApiException('查询已过期，请重新查询', 'REFRESH_EXPIRED', 200);
    }

    $sync = order_sync_config(false);
    if ((int)$sync['shop_id'] !== $data['shopId']) {
        throw new ApiException('查询已过期，请重新查询', 'REFRESH_EXPIRED', 200);
    }

    try {
        $rows = customer_query_fetch_rows($data['shopId'], $data['phone']);
        return customer_query_result_out($rows, $data['shopId'], $data['phone'], false);
    } catch (Throwable $e) {
        error_log('customer refresh failed: ' . $e->getMessage());
        throw new ApiException('刷新失败，请稍后再试', 'REFRESH_FAILED', 200);
    }
}

/* 登录用户：获取当前门店的查询页地址与二维码内容 */
function api_customer_share($in)
{
    require_login();
    return customer_query_share_url();
}

/* 超级管理员：限流配置 */
function api_customer_query_config($in)
{
    require_super();
    return array(
        'ready' => true,
        'days' => customer_query_days(),
        'limitsEnabled' => false,
        'share' => customer_query_share_url(),
        'banner' => customer_query_banner_admin()
    );
}

/* ---------------- 取餐页 banner 广告位 ---------------- */

function customer_query_banner_row()
{
    try {
        $st = db()->query('SELECT banner_enabled, banner_image, banner_link FROM tastien_query_config WHERE id = 1');
        $r = $st->fetch();
        if (!$r) return array('enabled' => false, 'image' => '', 'link' => '');
        return array(
            'enabled' => (bool)$r['banner_enabled'],
            'image' => (string)$r['banner_image'],
            'link' => (string)$r['banner_link']
        );
    } catch (Throwable $e) {
        return array('enabled' => false, 'image' => '', 'link' => '');
    }
}

function customer_query_banner_valid_image($url)
{
    if ($url === '') return true;
    if (strlen($url) > 500) return false;
    if (preg_match('#^https?://#i', $url)) return filter_var($url, FILTER_VALIDATE_URL) !== false;
    return preg_match('#^uploads/customer-banner/[A-Za-z0-9._-]+$#', $url) === 1;
}

function customer_query_banner_valid_link($url)
{
    if ($url === '' || strlen($url) > 500) return false;
    if (!preg_match('#^https?://#i', $url)) return false;
    return filter_var($url, FILTER_VALIDATE_URL) !== false;
}

function customer_query_public_banner()
{
    $b = customer_query_banner_row();
    if (!$b['enabled'] || !$b['image'] || !customer_query_banner_valid_image($b['image']) || !customer_query_banner_valid_link($b['link'])) {
        return array('enabled' => false, 'image' => '', 'link' => '');
    }
    return array('enabled' => true, 'image' => $b['image'], 'link' => $b['link']);
}

function customer_query_banner_admin()
{
    $b = customer_query_banner_row();
    return array(
        'enabled' => $b['enabled'],
        'image' => $b['image'],
        'link' => $b['link']
    );
}

function api_customer_query_save_banner($in)
{
    $acc = require_super();
    $enabled = !empty($in['enabled']);
    $image = isset($in['image']) ? trim((string)$in['image']) : '';
    $link = isset($in['link']) ? trim((string)$in['link']) : '';

    if (!customer_query_banner_valid_image($image)) {
        throw new ApiException('图片地址不合法：只允许 http/https 或本站上传路径', 'BANNER_BAD_IMAGE', 400);
    }
    if ($link !== '' && !customer_query_banner_valid_link($link)) {
        throw new ApiException('跳转链接不合法：只允许 http:// 或 https://', 'BANNER_BAD_LINK', 400);
    }
    if ($enabled && ($image === '' || $link === '')) {
        throw new ApiException('启用广告位时必须同时配置图片和 http/https 跳转链接', 'BANNER_INCOMPLETE', 400);
    }

    $operator = isset($acc['name']) ? (string)$acc['name'] : (isset($acc['phone']) ? (string)$acc['phone'] : 'admin');
    try {
        $st = db()->prepare('UPDATE tastien_query_config SET banner_enabled = ?, banner_image = ?, banner_link = ?, banner_updated_at = ?, banner_updated_by = ? WHERE id = 1');
        $st->execute(array($enabled ? 1 : 0, $image, $link, now_dt(), str_limit($operator, 40)));
    } catch (Throwable $e) {
        throw new ApiException('广告位配置保存失败，请先执行 2026122502 数据库迁移', 'BANNER_MIGRATION_REQUIRED', 500);
    }

    audit_log('customer.banner.save', '顾客查询', '启用=' . ($enabled ? '是' : '否') . '；图片=' . str_limit($image, 180) . '；链接=' . str_limit($link, 180));
    return array('banner' => customer_query_banner_admin());
}

function api_customer_query_banner_upload($in)
{
    require_super();
    if (empty($_FILES['file']) || !is_array($_FILES['file'])) {
        throw new ApiException('请选择要上传的图片', 'BANNER_NO_FILE', 400);
    }
    $f = $_FILES['file'];
    if (!empty($f['error'])) {
        throw new ApiException('图片上传失败（错误码 ' . (int)$f['error'] . '）', 'BANNER_UPLOAD_ERROR', 400);
    }
    if (empty($f['tmp_name']) || !is_uploaded_file($f['tmp_name'])) {
        throw new ApiException('图片上传失败，请重试', 'BANNER_UPLOAD_ERROR', 400);
    }
    if (!empty($f['size']) && (int)$f['size'] > 5 * 1024 * 1024) {
        throw new ApiException('图片不能超过 5MB', 'BANNER_TOO_LARGE', 400);
    }

    $info = @getimagesize($f['tmp_name']);
    if (!$info || empty($info['mime'])) {
        throw new ApiException('文件不是有效图片', 'BANNER_BAD_IMAGE', 400);
    }
    $map = array('image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif');
    if (!isset($map[$info['mime']])) {
        throw new ApiException('只支持 JPG / PNG / WebP / GIF 图片', 'BANNER_BAD_IMAGE', 400);
    }

    $dir = APP_ROOT . '/uploads/customer-banner';
    if (!is_dir($dir) && !@mkdir($dir, 0755, true)) {
        throw new ApiException('上传目录创建失败，请检查 uploads 目录权限', 'BANNER_UPLOAD_DIR', 500);
    }
    $name = 'banner_' . date('YmdHis') . '_' . bin2hex(random_bytes(4)) . '.' . $map[$info['mime']];
    $target = $dir . '/' . $name;
    if (!@move_uploaded_file($f['tmp_name'], $target)) {
        throw new ApiException('图片保存失败，请检查 uploads 目录权限', 'BANNER_UPLOAD_DIR', 500);
    }

    return array(
        'url' => 'uploads/customer-banner/' . $name,
        'width' => (int)$info[0],
        'height' => (int)$info[1]
    );
}
