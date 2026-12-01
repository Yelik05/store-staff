<?php
/* 上新学习：新品资料（仅店长/超级管理员可录入，其他角色只读） */

/* 统一整理新品扩展资料：物料准备 / 炸制条件 / 加热时间，兼容旧数据缺字段 */
function new_product_detail_norm($raw)
{
    if (!is_array($raw)) $raw = array();

    $materials = array();
    $inMaterials = isset($raw['materials']) && is_array($raw['materials']) ? $raw['materials'] : array();
    foreach ($inMaterials as $m) {
        if (!is_array($m)) continue;
        $name = isset($m['name']) && !is_array($m['name']) ? str_limit(trim((string)$m['name']), 100) : '';
        if ($name === '') continue;
        $materials[] = array(
            'name' => $name,
            'storage' => isset($m['storage']) && !is_array($m['storage']) ? str_limit(trim((string)$m['storage']), 100) : '',
            'rawCooked' => isset($m['rawCooked']) && !is_array($m['rawCooked']) ? str_limit(trim((string)$m['rawCooked']), 50) : '',
            'thaw' => isset($m['thaw']) && !is_array($m['thaw']) ? str_limit(trim((string)$m['thaw']), 100) : '',
            'shelfLife' => isset($m['shelfLife']) && !is_array($m['shelfLife']) ? str_limit(trim((string)$m['shelfLife']), 100) : ''
        );
        if (count($materials) >= 30) break;
    }

    $fry = isset($raw['fry']) && is_array($raw['fry']) ? $raw['fry'] : array();
    $heat = isset($raw['heat']) && is_array($raw['heat']) ? $raw['heat'] : array();
    $method = isset($heat['method']) && !is_array($heat['method']) ? (string)$heat['method'] : '';
    if ($method !== 'microwave') $method = 'fry';

    return array(
        'materials' => $materials,
        'fry' => array(
            'mixable' => isset($fry['mixable']) && !is_array($fry['mixable']) ? str_limit(trim((string)$fry['mixable']), 20) : '',
            'maxQty' => isset($fry['maxQty']) && !is_array($fry['maxQty']) ? str_limit(trim((string)$fry['maxQty']), 50) : '',
            'portionQty' => isset($fry['portionQty']) && !is_array($fry['portionQty']) ? str_limit(trim((string)$fry['portionQty']), 50) : ''
        ),
        'heat' => array(
            'method' => $method,
            'time' => isset($heat['time']) && !is_array($heat['time']) ? str_limit(trim((string)$heat['time']), 50) : '',
            'cradleTime' => isset($heat['cradleTime']) && !is_array($heat['cradleTime']) ? str_limit(trim((string)$heat['cradleTime']), 50) : ''
        )
    );
}

function new_product_out($r)
{
    $detail = array();
    if (!empty($r['detail_json'])) {
        $decoded = json_decode((string)$r['detail_json'], true);
        if (is_array($decoded)) $detail = $decoded;
    }
    return array(
        'id' => (string)$r['id'],
        'content' => (string)$r['content'],
        'info' => (string)$r['info'],
        'launchDate' => (string)$r['launch_date'],
        'operator' => (string)$r['operator'],
        'createdAt' => iso($r['created_at']),
        'detail' => new_product_detail_norm($detail)
    );
}

/* 列表：可按日期（YYYY-MM-DD）或月份（YYYY-MM）筛选 */
function api_new_product_list($in)
{
    $acc = require_login();
    $date = in_str($in, 'date', 10);
    $month = in_str($in, 'month', 7);
    $sql = 'SELECT * FROM new_products';
    $params = array();
    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
        $sql .= ' WHERE launch_date = ?';
        $params[] = $date;
    } elseif (preg_match('/^\d{4}-\d{2}$/', $month)) {
        $sql .= " WHERE DATE_FORMAT(launch_date, '%Y-%m') = ?";
        $params[] = $month;
    }
    $sql .= ' ORDER BY launch_date DESC, created_at DESC LIMIT 200';
    $st = db()->prepare($sql);
    $st->execute($params);
    $list = array();
    foreach ($st->fetchAll() as $r) $list[] = new_product_out($r);
    return array('list' => $list, 'canEdit' => $acc['role'] === 'superadmin');
}

/* 新增 / 更新新品资料 */
function api_new_product_save($in)
{
    $acc = require_super();
    $id = in_str($in, 'id', 32);
    $content = in_str($in, 'content', 200);
    $info = isset($in['info']) && !is_array($in['info']) ? str_limit(trim((string)$in['info']), 2000) : '';
    $launch = in_str($in, 'launchDate', 10);
    if ($content === '') throw new ApiException('请填写产品内容');
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $launch)) throw new ApiException('请选择上线时间');
    $detail = new_product_detail_norm(isset($in['detail']) ? $in['detail'] : array());
    $detailJson = json_encode($detail, JSON_UNESCAPED_UNICODE);

    $now = now_dt();
    if ($id !== '') {
        $st = db()->prepare('SELECT * FROM new_products WHERE id = ? LIMIT 1');
        $st->execute(array($id));
        if (!$st->fetch()) throw new ApiException('新品记录不存在或已被删除', 'NOT_FOUND', 404);
        $upd = db()->prepare('UPDATE new_products SET content = ?, info = ?, detail_json = ?, launch_date = ?, updated_at = ? WHERE id = ?');
        $upd->execute(array($content, $info, $detailJson, $launch, $now, $id));
        audit_log('更新新品资料', (string)$acc['name'], $content);
    } else {
        $id = 'NP' . date('YmdHis') . substr(md5($content . $now . mt_rand()), 0, 6);
        $ins = db()->prepare('INSERT INTO new_products (id, content, info, detail_json, launch_date, created_by, operator, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
        $ins->execute(array($id, $content, $info, $detailJson, $launch, (string)$acc['id'], (string)$acc['name'], $now, $now));
        audit_log('新增新品资料', (string)$acc['name'], $content);
    }

    $st = db()->prepare('SELECT * FROM new_products WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $row = $st->fetch();
    return array('record' => $row ? new_product_out($row) : null);
}

/* 删除新品资料 */
function api_new_product_remove($in)
{
    $acc = require_super();
    $id = in_str($in, 'id', 32);
    if ($id === '') throw new ApiException('记录不存在');
    $st = db()->prepare('SELECT * FROM new_products WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $row = $st->fetch();
    if (!$row) throw new ApiException('记录不存在或已被删除', 'NOT_FOUND', 404);
    $del = db()->prepare('DELETE FROM new_products WHERE id = ?');
    $del->execute(array($id));
    audit_log('删除新品资料', (string)$acc['name'], (string)$row['content']);
    return array('ok' => true);
}
