<?php
/* broadcast_actions.php — 播报设置 / 待播报队列 / 测试 / 补报接口（仅超管） */

require_once __DIR__ . '/broadcast.php';

function broadcast_meta_response()
{
    $cfg = broadcast_config();
    return array(
        'config' => $cfg,
        'types' => broadcast_type_defs(),
        'tableReady' => broadcast_tables_ready(),
        'migration' => 'migrations/20261209_broadcast_queue.sql',
        'serverTime' => now_dt(),
        'silentNow' => broadcast_in_silent($cfg),
        'ignoredMealCount' => broadcast_meal_ignored_count(),
        'devboard' => array(
            'enabled' => (bool)$cfg['channelDevboard'],
            'endpoint' => (string)$cfg['devboardEndpoint'],
            'note' => '开发板播报为预留能力：页面保存开关与接口地址，服务端接入点为 lib/broadcast.php 的 broadcast_devboard_push()，当前未接实物。'
        )
    );
}

function api_broadcast_config($in)
{
    require_super();
    return broadcast_meta_response();
}

function api_broadcast_save($in)
{
    require_super();
    $input = isset($in['config']) && is_array($in['config']) ? $in['config'] : $in;
    broadcast_save_config($input);
    $resp = broadcast_meta_response();
    $resp['saved'] = true;
    return $resp;
}

function api_broadcast_queue($in)
{
    require_super();
    broadcast_require_tables();
    broadcast_prune_invalid_meal_queue();

    $status = isset($in['status']) ? (string)$in['status'] : 'all';
    $source = isset($in['source']) ? (string)$in['source'] : 'all';
    $page = max(1, (int)(isset($in['page']) ? $in['page'] : 1));
    $pageSize = max(1, min(100, (int)(isset($in['pageSize']) ? $in['pageSize'] : 20)));
    $offset = ($page - 1) * $pageSize;

    $where = array('1=1');
    $params = array();
    if (in_array($status, array('pending', 'playing', 'done', 'failed', 'ignored'), true)) {
        $where[] = 'status = ?';
        $params[] = $status;
    }
    $defs = broadcast_type_defs();
    if ($source !== '' && $source !== 'all' && isset($defs[$source])) {
        $where[] = 'source = ?';
        $params[] = $source;
    }
    /* 非白名单出餐项保留在库中审计，但不在任何队列视图中显示 */
    $where[] = "NOT (source = 'meal_pickup' AND last_error = '来源不在播报范围')";
    $whereSql = implode(' AND ', $where);

    $st = db()->prepare('SELECT COUNT(*) FROM broadcast_queue WHERE ' . $whereSql);
    $st->execute($params);
    $total = (int)$st->fetchColumn();

    $st = db()->prepare('SELECT * FROM broadcast_queue WHERE ' . $whereSql . ' ORDER BY id DESC LIMIT ' . $pageSize . ' OFFSET ' . $offset);
    $st->execute($params);
    $list = array();
    foreach ($st->fetchAll() as $r) $list[] = broadcast_queue_out($r);

    return array(
        'total' => $total,
        'page' => $page,
        'pageSize' => $pageSize,
        'counts' => broadcast_queue_counts(),
        'list' => $list
    );
}

/* 页面轮询：先补扫再返回待播列表 */
function api_broadcast_pending($in)
{
    require_super();
    if (!broadcast_tables_ready()) {
        return array(
            'list' => array(),
            'counts' => broadcast_queue_counts(),
            'serverTime' => now_dt(),
            'silentNow' => broadcast_in_silent(),
            'migrationRequired' => true
        );
    }
    $limit = max(1, min(50, (int)(isset($in['limit']) ? $in['limit'] : 20)));
    $sweep = broadcast_sweep();
    $st = db()->prepare("SELECT * FROM broadcast_queue WHERE status = 'pending' ORDER BY COALESCE(scheduled_at, created_at) ASC, id ASC LIMIT " . $limit);
    $st->execute();
    $list = array();
    foreach ($st->fetchAll() as $r) $list[] = broadcast_queue_out($r);

    return array(
        'list' => $list,
        'counts' => broadcast_queue_counts(),
        'serverTime' => now_dt(),
        'silentNow' => broadcast_in_silent(),
        'sweep' => $sweep
    );
}

/* 播报结果回写：done / failed / ignored / pending（重试） */
function api_broadcast_mark($in)
{
    require_super();
    broadcast_require_tables();
    $id = (int)(isset($in['id']) ? $in['id'] : 0);
    if ($id <= 0) throw new ApiException('缺少播报记录 id', 'BAD_REQUEST', 400);
    $status = isset($in['status']) ? (string)$in['status'] : '';
    if (!in_array($status, array('done', 'failed', 'ignored', 'pending'), true)) {
        throw new ApiException('不支持的播报状态', 'BAD_REQUEST', 400);
    }
    $error = isset($in['error']) ? str_limit(trim((string)$in['error']), 255) : '';
    $now = now_dt();

    $st = db()->prepare('SELECT * FROM broadcast_queue WHERE id = ?');
    $st->execute(array($id));
    $row = $st->fetch();
    if (!$row) throw new ApiException('播报记录不存在', 'NOT_FOUND', 404);

    if ($status === 'done') {
        $up = db()->prepare("UPDATE broadcast_queue SET status = 'done', attempts = attempts + 1, last_error = '', played_at = ?, updated_at = ? WHERE id = ?");
        $up->execute(array($now, $now, $id));
    } elseif ($status === 'failed') {
        $up = db()->prepare("UPDATE broadcast_queue SET status = 'failed', attempts = attempts + 1, last_error = ?, updated_at = ? WHERE id = ?");
        $up->execute(array($error !== '' ? $error : '浏览器播报失败', $now, $id));
    } elseif ($status === 'ignored') {
        $up = db()->prepare("UPDATE broadcast_queue SET status = 'ignored', updated_at = ? WHERE id = ?");
        $up->execute(array($now, $id));
    } else {
        $up = db()->prepare("UPDATE broadcast_queue SET status = 'pending', attempts = 0, last_error = '', updated_at = ? WHERE id = ?");
        $up->execute(array($now, $id));
    }

    $st = db()->prepare('SELECT * FROM broadcast_queue WHERE id = ?');
    $st->execute(array($id));
    $fresh = $st->fetch();
    return array(
        'item' => $fresh ? broadcast_queue_out($fresh) : null,
        'counts' => broadcast_queue_counts()
    );
}

/* 手动触发一次补扫（不播报，仅入队） */
function api_broadcast_sweep($in)
{
    require_super();
    broadcast_require_tables();
    $sweep = broadcast_sweep();
    return array(
        'sweep' => $sweep,
        'counts' => broadcast_queue_counts(),
        'serverTime' => now_dt()
    );
}

/* 恢复被「来源不在播报范围」误忽略的出餐播报（小程序订单历史误判） */
function api_broadcast_restore_meal($in)
{
    require_super();
    broadcast_require_tables();
    $res = broadcast_restore_meal_ignored();
    $res['counts'] = broadcast_queue_counts();
    $res['serverTime'] = now_dt();
    return $res;
}

/* 补报：按时间范围重新入队，业务主键去重；已播 / 手动忽略不重复，自动忽略的误判出餐项可重新入队 */
function api_broadcast_backfill($in)
{
    require_super();
    $start = isset($in['start']) ? str_replace('T', ' ', (string)$in['start']) : '';
    $end = isset($in['end']) ? str_replace('T', ' ', (string)$in['end']) : '';
    $result = broadcast_backfill($start, $end);
    $result['counts'] = broadcast_queue_counts();
    return $result;
}

/* 开发板预留接口自检：返回占位结果与预期报文，便于后续对接 */
function api_broadcast_devboard_test($in)
{
    require_super();
    $sample = isset($in['content']) && trim((string)$in['content']) !== ''
        ? str_limit(trim((string)$in['content']), 500)
        : '开发板播报自检，这是一条测试内容';
    $res = broadcast_devboard_push(array('content' => $sample));
    $res['sampleContent'] = $sample;
    return $res;
}
