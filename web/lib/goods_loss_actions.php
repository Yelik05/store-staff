<?php
/* 货损货赔：一次录入可登记多个货品，记录货损金额与赔付金额，按日期归档 */

function goods_loss_item_out($it)
{
    if (!is_array($it)) $it = array();
    return array(
        'name' => (string)(isset($it['name']) ? $it['name'] : ''),
        'spec' => (string)(isset($it['spec']) ? $it['spec'] : ''),
        'qty' => (string)(isset($it['qty']) ? $it['qty'] : '1'),
        'unit' => (string)(isset($it['unit']) ? $it['unit'] : '个'),
        'loss' => round((float)(isset($it['loss']) ? $it['loss'] : 0), 2),
        'comp' => round((float)(isset($it['comp']) ? $it['comp'] : 0), 2),
        'reason' => (string)(isset($it['reason']) ? $it['reason'] : ''),
        'person' => (string)(isset($it['person']) ? $it['person'] : ''),
        'note' => (string)(isset($it['note']) ? $it['note'] : '')
    );
}

function goods_loss_out($r, $acc)
{
    $items = json_field(isset($r['items_json']) ? $r['items_json'] : '', array());
    if (!is_array($items)) $items = array();
    $lossTotal = 0;
    $compTotal = 0;
    $out = array();
    foreach ($items as $it) {
        $item = goods_loss_item_out($it);
        $lossTotal += $item['loss'];
        $compTotal += $item['comp'];
        $out[] = $item;
    }
    $canDelete = ((string)$r['created_by'] === (string)$acc['id']) || $acc['role'] === 'superadmin';
    return array(
        'id' => (string)$r['id'],
        'date' => substr((string)$r['record_date'], 0, 10),
        'items' => $out,
        'note' => (string)$r['note'],
        'paid' => (int)$r['paid'] === 1,
        'operator' => (string)$r['operator'],
        'lossTotal' => round($lossTotal, 2),
        'compTotal' => round($compTotal, 2),
        'canDelete' => $canDelete,
        'createdAt' => iso($r['created_at'])
    );
}

/* 员工端：货损货赔记录列表，可按月份筛选 */
function api_goods_loss_list($in)
{
    $acc = require_login();
    $month = trim((string)(isset($in['month']) ? $in['month'] : ''));
    if ($month !== '' && preg_match('~^\d{4}-\d{2}$~', $month)) {
        $st = db()->prepare('SELECT * FROM goods_loss_records WHERE DATE_FORMAT(record_date, "%Y-%m") = ? ORDER BY record_date DESC, created_at DESC LIMIT 60');
        $st->execute(array($month));
    } else {
        $st = db()->query('SELECT * FROM goods_loss_records ORDER BY record_date DESC, created_at DESC LIMIT 60');
    }
    $list = array();
    $lossTotal = 0;
    $compTotal = 0;
    $unpaidTotal = 0;
    foreach ($st->fetchAll() as $r) {
        $row = goods_loss_out($r, $acc);
        $lossTotal += $row['lossTotal'];
        $compTotal += $row['compTotal'];
        if (!$row['paid']) $unpaidTotal += $row['compTotal'];
        $list[] = $row;
    }
    return array(
        'month' => $month,
        'list' => $list,
        'totals' => array(
            'loss' => round($lossTotal, 2),
            'comp' => round($compTotal, 2),
            'unpaid' => round($unpaidTotal, 2)
        )
    );
}

/* 员工端：提交一次货损货赔登记（含多个货品） */
function api_goods_loss_save($in)
{
    $acc = require_login();

    $date = trim((string)(isset($in['date']) ? $in['date'] : ''));
    if (!preg_match('~^\d{4}-\d{2}-\d{2}$~', $date)) throw new ApiException('请选择有效日期');

    $rawItems = (isset($in['items']) && is_array($in['items'])) ? $in['items'] : array();
    if (!$rawItems) throw new ApiException('请至少填写一个货品');
    if (count($rawItems) > 50) throw new ApiException('一次最多登记 50 个货品');

    $items = array();
    foreach ($rawItems as $it) {
        if (!is_array($it)) continue;
        $name = str_limit(trim((string)(isset($it['name']) ? $it['name'] : '')), 60);
        if ($name === '') continue;
        $qty = str_limit(trim((string)(isset($it['qty']) ? $it['qty'] : '')), 20);
        if ($qty === '') $qty = '1';
        $loss = round((float)(isset($it['loss']) ? $it['loss'] : 0), 2);
        $comp = round((float)(isset($it['comp']) ? $it['comp'] : 0), 2);
        if ($loss < 0 || $comp < 0) throw new ApiException('金额不能为负数');
        $items[] = array(
            'name' => $name,
            'spec' => str_limit(trim((string)(isset($it['spec']) ? $it['spec'] : '')), 40),
            'qty' => $qty,
            'unit' => str_limit(trim((string)(isset($it['unit']) ? $it['unit'] : '')), 10),
            'loss' => $loss,
            'comp' => $comp,
            'reason' => str_limit(trim((string)(isset($it['reason']) ? $it['reason'] : '')), 20),
            'person' => str_limit(trim((string)(isset($it['person']) ? $it['person'] : '')), 40),
            'note' => str_limit(trim((string)(isset($it['note']) ? $it['note'] : '')), 100)
        );
    }
    if (!$items) throw new ApiException('请至少填写一个有效的货品名称');

    $operator = str_limit(trim((string)(isset($in['operator']) ? $in['operator'] : '')), 40);
    if ($operator === '') $operator = (string)$acc['name'];
    $note = str_limit(trim((string)(isset($in['note']) ? $in['note'] : '')), 200);

    $now = now_dt();
    $id = 'GL' . date('YmdHis') . substr(md5($date . $now . $acc['id'] . mt_rand()), 0, 6);
    $ins = db()->prepare('INSERT INTO goods_loss_records (id, record_date, items_json, note, paid, operator, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)');
    $ins->execute(array($id, $date, json_encode($items, JSON_UNESCAPED_UNICODE), $note, $operator, (string)$acc['id'], $now, $now));

    $names = array();
    foreach ($items as $it) $names[] = $it['name'];
    audit_log('货损货赔登记', $operator, $date . ' ' . implode('、', array_slice($names, 0, 5)) . (count($names) > 5 ? ' 等' : ''));

    $st = db()->prepare('SELECT * FROM goods_loss_records WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $row = $st->fetch();
    return array('record' => $row ? goods_loss_out($row, $acc) : null);
}

/* 员工端：删除本人登记（店长可删除全部） */
function api_goods_loss_remove($in)
{
    $acc = require_login();
    $id = trim((string)(isset($in['id']) ? $in['id'] : ''));
    if ($id === '') throw new ApiException('记录不存在');

    $st = db()->prepare('SELECT * FROM goods_loss_records WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $row = $st->fetch();
    if (!$row) throw new ApiException('记录不存在或已被删除');
    if ((string)$row['created_by'] !== (string)$acc['id'] && $acc['role'] !== 'superadmin') {
        throw new ApiException('只能删除本人登记的记录', 'FORBIDDEN', 403);
    }

    $del = db()->prepare('DELETE FROM goods_loss_records WHERE id = ?');
    $del->execute(array($id));
    audit_log('货损货赔删除', (string)$acc['name'], substr((string)$row['record_date'], 0, 10));
    return array('ok' => true, 'id' => $id);
}

/* 店长：标记赔付状态（待赔付 / 已赔付） */
function api_goods_loss_paid($in)
{
    $acc = require_super();
    $id = trim((string)(isset($in['id']) ? $in['id'] : ''));
    if ($id === '') throw new ApiException('记录不存在');
    $paid = !empty($in['paid']) ? 1 : 0;

    $st = db()->prepare('SELECT * FROM goods_loss_records WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $row = $st->fetch();
    if (!$row) throw new ApiException('记录不存在或已被删除');

    $upd = db()->prepare('UPDATE goods_loss_records SET paid = ?, updated_at = ? WHERE id = ?');
    $upd->execute(array($paid, now_dt(), $id));
    audit_log('货损货赔赔付状态', (string)$acc['name'], substr((string)$row['record_date'], 0, 10) . ' ' . ($paid ? '已赔付' : '待赔付'));

    $st = db()->prepare('SELECT * FROM goods_loss_records WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $fresh = $st->fetch();
    return array('record' => $fresh ? goods_loss_out($fresh, $acc) : null);
}
