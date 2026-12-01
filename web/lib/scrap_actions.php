<?php
/* 物料报废：一次录入可登记多个报废产品，按日期归档 */

function scrap_out($r, $acc)
{
    $items = json_field(isset($r['items_json']) ? $r['items_json'] : '', array());
    if (!is_array($items)) $items = array();
    $canDelete = ((string)$r['created_by'] === (string)$acc['id']) || $acc['role'] === 'superadmin';
    return array(
        'id' => (string)$r['id'],
        'date' => substr((string)$r['scrap_date'], 0, 10),
        'items' => array_values($items),
        'note' => (string)$r['note'],
        'operator' => (string)$r['operator'],
        'canDelete' => $canDelete,
        'createdAt' => iso($r['created_at'])
    );
}

/* 员工端：报废记录列表，可按月份筛选 */
function api_scrap_list($in)
{
    $acc = require_login();
    $month = trim((string)(isset($in['month']) ? $in['month'] : ''));
    if ($month !== '' && preg_match('~^\d{4}-\d{2}$~', $month)) {
        $st = db()->prepare('SELECT * FROM material_scraps WHERE DATE_FORMAT(scrap_date, "%Y-%m") = ? ORDER BY scrap_date DESC, created_at DESC LIMIT 60');
        $st->execute(array($month));
    } else {
        $st = db()->query('SELECT * FROM material_scraps ORDER BY scrap_date DESC, created_at DESC LIMIT 60');
    }
    $list = array();
    foreach ($st->fetchAll() as $r) $list[] = scrap_out($r, $acc);
    return array('month' => $month, 'list' => $list);
}

/* 员工端：提交一次报废登记（含多个产品） */
function api_scrap_save($in)
{
    $acc = require_login();

    $date = trim((string)(isset($in['date']) ? $in['date'] : ''));
    if (!preg_match('~^\d{4}-\d{2}-\d{2}$~', $date)) throw new ApiException('请选择有效日期');

    $rawItems = (isset($in['items']) && is_array($in['items'])) ? $in['items'] : array();
    if (!$rawItems) throw new ApiException('请至少填写一个报废产品');
    if (count($rawItems) > 50) throw new ApiException('一次最多登记 50 个产品');

    $items = array();
    foreach ($rawItems as $it) {
        if (!is_array($it)) continue;
        $name = str_limit(trim((string)(isset($it['name']) ? $it['name'] : '')), 60);
        if ($name === '') continue;
        $qty = str_limit(trim((string)(isset($it['qty']) ? $it['qty'] : '')), 20);
        if ($qty === '') $qty = '1';
        $items[] = array(
            'name' => $name,
            'qty' => $qty,
            'unit' => str_limit(trim((string)(isset($it['unit']) ? $it['unit'] : '')), 10),
            'reason' => str_limit(trim((string)(isset($it['reason']) ? $it['reason'] : '')), 20),
            'person' => str_limit(trim((string)(isset($it['person']) ? $it['person'] : '')), 40),
            'note' => str_limit(trim((string)(isset($it['note']) ? $it['note'] : '')), 100)
        );
    }
    if (!$items) throw new ApiException('请至少填写一个有效的产品名称');

    $operator = str_limit(trim((string)(isset($in['operator']) ? $in['operator'] : '')), 40);
    if ($operator === '') $operator = (string)$acc['name'];
    $note = str_limit(trim((string)(isset($in['note']) ? $in['note'] : '')), 200);

    $now = now_dt();
    $id = 'MS' . date('YmdHis') . substr(md5($date . $now . $acc['id'] . mt_rand()), 0, 6);
    $ins = db()->prepare('INSERT INTO material_scraps (id, scrap_date, items_json, note, operator, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    $ins->execute(array($id, $date, json_encode($items, JSON_UNESCAPED_UNICODE), $note, $operator, (string)$acc['id'], $now, $now));

    $names = array();
    foreach ($items as $it) $names[] = $it['name'];
    audit_log('物料报废登记', $operator, $date . ' ' . implode('、', array_slice($names, 0, 5)) . (count($names) > 5 ? ' 等' : ''));

    $st = db()->prepare('SELECT * FROM material_scraps WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $row = $st->fetch();
    return array('record' => $row ? scrap_out($row, $acc) : null);
}

/* 员工端：删除本人登记（店长可删除全部） */
function api_scrap_remove($in)
{
    $acc = require_login();
    $id = trim((string)(isset($in['id']) ? $in['id'] : ''));
    if ($id === '') throw new ApiException('记录不存在');

    $st = db()->prepare('SELECT * FROM material_scraps WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $row = $st->fetch();
    if (!$row) throw new ApiException('记录不存在或已被删除');
    if ((string)$row['created_by'] !== (string)$acc['id'] && $acc['role'] !== 'superadmin') {
        throw new ApiException('只能删除本人登记的记录', 'FORBIDDEN', 403);
    }

    $del = db()->prepare('DELETE FROM material_scraps WHERE id = ?');
    $del->execute(array($id));
    audit_log('物料报废删除', (string)$acc['name'], substr((string)$row['scrap_date'], 0, 10));
    return array('ok' => true, 'id' => $id);
}
