<?php
/* 效期打印：独立物料配置、打印记录与补打 */

function expiry_print_uid($prefix)
{
    return $prefix . date('YmdHis') . substr(md5(uniqid('', true)), 0, 6);
}

function expiry_print_material_out($r)
{
    $mode = isset($r['expiry_mode']) && $r['expiry_mode'] === 'closing' ? 'closing' : 'hours';
    $format = isset($r['display_format']) ? (string)$r['display_format'] : 'time';
    if (!in_array($format, array('closing', 'time', 'custom'), true)) $format = 'time';
    $labelType = isset($r['label_type']) ? (string)$r['label_type'] : 'basic';
    if (!in_array($labelType, array('basic', 'marinate', 'thaw', 'thaw_water', 'sauce'), true)) $labelType = 'basic';
    $cats = array();
    if (isset($r['category_names']) && $r['category_names'] !== '') {
        $decoded = json_decode($r['category_names'], true);
        if (is_array($decoded)) $cats = array_values(array_filter($decoded, 'strlen'));
    }
    if (!$cats && isset($r['category_name']) && $r['category_name'] !== '') $cats = array($r['category_name']);
    return array(
        'id' => $r['id'],
        'categoryName' => $r['category_name'],
        'categoryNames' => $cats,
        'name' => $r['name'],
        'qrName' => isset($r['qr_name']) ? (string)$r['qr_name'] : '',
        'storage' => $r['storage'],
        'status' => isset($r['status']) ? (string)$r['status'] : '',
        'shelfLifeHours' => (int)$r['shelf_life_hours'],
        'expiryMode' => $mode,
        'shelfLifeDays' => isset($r['shelf_life_days']) ? (int)$r['shelf_life_days'] : 0,
        'readyHours' => isset($r['ready_hours']) ? (int)$r['ready_hours'] : 2,
        'displayFormat' => $format,
        'customFormat' => isset($r['custom_format']) ? (string)$r['custom_format'] : '',
        'labelType' => $labelType,
        'sortOrder' => (int)$r['sort_order'],
        'enabled' => (bool)$r['enabled'],
        'createdAt' => iso($r['created_at']),
        'updatedAt' => iso($r['updated_at'])
    );
}

function expiry_print_record_out($r)
{
    return array(
        'id' => $r['id'],
        'materialId' => $r['material_id'],
        'materialName' => $r['material_name'],
        'qrName' => isset($r['qr_name']) ? $r['qr_name'] : '',
        'categoryName' => $r['category_name'],
        'storage' => $r['storage'],
        'printedAt' => iso($r['printed_at']),
        'expiryAt' => iso($r['expiry_at']),
        'copies' => (int)$r['copies'],
        'operator' => $r['operator'],
        'labelType' => isset($r['label_type']) ? $r['label_type'] : 'basic',
        'expiryMode' => isset($r['expiry_mode']) ? $r['expiry_mode'] : 'hours',
        'bestText' => isset($r['best_text']) ? $r['best_text'] : '',
        'status' => isset($r['status']) ? $r['status'] : '',
        'readyAt' => isset($r['ready_at']) ? iso($r['ready_at']) : '',
        'createdAt' => iso($r['created_at'])
    );
}

function expiry_print_material_row($id)
{
    $st = db()->prepare('SELECT * FROM expiry_print_materials WHERE id = ?');
    $st->execute(array($id));
    $row = $st->fetch();
    return $row ? $row : null;
}

function expiry_print_record_row($id)
{
    $st = db()->prepare('SELECT * FROM expiry_print_records WHERE id = ?');
    $st->execute(array($id));
    $row = $st->fetch();
    return $row ? $row : null;
}

/* 标签二维码 id：9 位数字，与实物标签的 id:xxxxxxxxx 格式一致 */
function expiry_print_qr_id()
{
    for ($i = 0; $i < 5; $i++) {
        $id = (string)mt_rand(100000000, 999999999);
        if (!expiry_print_record_row($id)) return $id;
    }
    return (string)time();
}

/* 打印时间：未传或格式异常时使用服务器当前时间 */
function expiry_print_time($in)
{
    $raw = in_str($in, 'printedAt', 19);
    if ($raw !== '') {
        $ts = strtotime(str_replace('T', ' ', $raw));
        if ($ts !== false) return date('Y-m-d H:i:s', $ts);
    }
    return now_dt();
}

/* 到期时间：按小时累加，或取指定日期的门店打烊时间 */
function expiry_print_due($row, $printedAt)
{
    $ts = strtotime($printedAt);
    if (isset($row['expiry_mode']) && $row['expiry_mode'] === 'closing') {
        $days = max(0, (int)$row['shelf_life_days']);
        $day = date('Y-m-d', strtotime('+' . $days . ' day', strtotime(date('Y-m-d', $ts))));
        return $day . ' ' . expiry_close_time() . ':00';
    }
    $hours = max(1, (int)$row['shelf_life_hours']);
    return date('Y-m-d H:i:s', $ts + $hours * 3600);
}

/* 味道最佳文案：打烊类固定显示「x年x月x日 打烊」 */
function expiry_print_best_text($expiryAt, $mode, $format, $custom)
{
    $ts = strtotime($expiryAt);
    if ($ts === false) return '';
    if ($mode !== 'closing') return date('Y-m-d H:i', $ts);
    return date('Y年n月j日', $ts) . ' 打烊';
}

/* 打印页分类信息：名称、是否置顶、排序；供前端按置顶优先排列分类分组 */
function expiry_print_category_info()
{
    $list = array();
    foreach (db()->query('SELECT name, pinned, sort_order FROM expiry_categories WHERE enabled = 1 ORDER BY pinned DESC, sort_order ASC, name ASC')->fetchAll() as $r) {
        $list[] = array(
            'name' => (string)$r['name'],
            'pinned' => !empty($r['pinned']),
            'sortOrder' => (int)$r['sort_order']
        );
    }
    return $list;
}

function api_expiry_print_config($in)
{
    require_login();
    $st = db()->query('SELECT * FROM expiry_print_materials WHERE enabled = 1 ORDER BY sort_order ASC, category_name ASC, name ASC');
    $materials = array();
    foreach ($st->fetchAll() as $r) $materials[] = expiry_print_material_out($r);
    return array('materials' => $materials, 'categories' => expiry_print_category_info(), 'closeTime' => expiry_close_time());
}

function api_expiry_print_records($in)
{
    require_login();
    $st = db()->query('SELECT * FROM expiry_print_records ORDER BY printed_at DESC, created_at DESC LIMIT 200');
    $list = array();
    foreach ($st->fetchAll() as $r) $list[] = expiry_print_record_out($r);
    return array('list' => $list);
}

/* 发送标签并写入打印记录 */
function expiry_print_send($fields, $copies, $printedAt, $expiryAt, $acc)
{
    $cfg = feie_printer_config();
    if (!$cfg['enabled']) throw new ApiException('店长尚未开启效期打印');
    if ($cfg['user'] === '' || $cfg['ukey'] === '' || $cfg['sn'] === '') {
        throw new ApiException('飞鹅打印机配置不完整，请联系店长');
    }
    $store = store_info();
    $readyAt = isset($fields['readyAt']) && $fields['readyAt'] !== '' ? $fields['readyAt'] : '';
    $labelType = isset($fields['labelType']) ? $fields['labelType'] : 'basic';
    $bestText = isset($fields['bestText']) ? $fields['bestText'] : '';
    $expiryMode = isset($fields['expiryMode']) ? $fields['expiryMode'] : 'hours';
    $status = isset($fields['status']) ? (string)$fields['status'] : '';
    $id = expiry_print_qr_id();
    /* 与实物标签一致的二维码格式：id:...,boomName:...,expirationTime:...,Name:打印人
     * 明文中文字符串由飞鹅按 GB18030 生成二维码，扫码端按 GBK/GB18030 还原 */
    $qrName = isset($fields['qrName']) && trim((string)$fields['qrName']) !== '' ? trim((string)$fields['qrName']) : $fields['name'];
    $qrName = str_replace(array('（', '）'), array('(', ')'), $qrName);
    $operatorName = isset($acc['name']) ? trim((string)$acc['name']) : '';
    $operatorName = str_replace(array(',', ':', '，', '：'), '', $operatorName);
    $qr = 'id:' . $id . ',boomName:' . $qrName . ',expirationTime:' . strtotime($expiryAt);
    if ($operatorName !== '') $qr .= ',Name:' . $operatorName;
    $data = array(
        'name' => $fields['name'],
        'status' => $status,
        'dueAt' => substr($expiryAt, 0, 16),
        'bestText' => $bestText,
        'printedAt' => substr($printedAt, 0, 16),
        'readyAt' => $readyAt !== '' ? substr($readyAt, 0, 16) : '',
        'categoryName' => $fields['categoryName'],
        'storage' => $fields['storage'],
        'storeName' => $store['shortName'],
        'expiryMode' => $expiryMode,
        'labelType' => $labelType,
        'qrText' => $qr
    );
    $data['dueText'] = ($data['expiryMode'] === 'closing' && $data['bestText'] !== '') ? $data['bestText'] : $data['dueAt'];
    $content = feie_is_label($cfg['paper'])
        ? feie_build_label_content($cfg, $data)
        : feie_build_ticket_content($cfg, $data);
    $cfg['copies'] = $copies;
    $res = feie_send($cfg, $content);
    if (empty($res['ok'])) {
        error_log('feie print failed: ' . $res['error'] . ' · ' . $fields['name']);
        throw new ApiException('打印失败：' . $res['error']);
    }
    $st = db()->prepare('INSERT INTO expiry_print_records (id, material_id, material_name, qr_name, category_name, storage, printed_at, expiry_at, copies, operator, expiry_mode, label_type, best_text, status, ready_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    $st->execute(array(
        $id, isset($fields['id']) ? $fields['id'] : '', $fields['name'], $qrName, $fields['categoryName'], $fields['storage'],
        $printedAt, $expiryAt, $copies, $acc['name'],
        $expiryMode,
        $labelType,
        $bestText,
        $status,
        $readyAt !== '' ? $readyAt : null,
        now_dt()
    ));
    audit_log('打印效期标签', $fields['name'], $printedAt . ' → ' . $expiryAt . ' · ' . $copies . '份');
    return expiry_print_record_out(expiry_print_record_row($id));
}

function expiry_print_do_material($row, $copies, $printedAt, $acc)
{
    $expiryAt = expiry_print_due($row, $printedAt);
    $labelType = isset($row['label_type']) ? (string)$row['label_type'] : 'basic';
    $readyAt = '';
    if ($labelType !== 'basic') {
        $readyHours = max(0, (int)(isset($row['ready_hours']) ? $row['ready_hours'] : 3));
        if ($readyHours > 0) $readyAt = date('Y-m-d H:i:s', strtotime($printedAt) + $readyHours * 3600);
    }
    $bestText = expiry_print_best_text(
        $expiryAt,
        isset($row['expiry_mode']) ? $row['expiry_mode'] : 'hours',
        'time',
        ''
    );
    $record = expiry_print_send(array(
        'id' => $row['id'],
        'name' => $row['name'],
        'qrName' => isset($row['qr_name']) ? (string)$row['qr_name'] : '',
        'status' => isset($row['status']) ? $row['status'] : '',
        'categoryName' => $row['category_name'],
        'storage' => $row['storage'],
        'labelType' => $labelType,
        'expiryMode' => isset($row['expiry_mode']) ? $row['expiry_mode'] : 'hours',
        'bestText' => $bestText,
        'readyAt' => $readyAt
    ), $copies, $printedAt, $expiryAt, $acc);
    return array('ok' => true, 'record' => $record, 'copies' => $copies, 'bestText' => $bestText);
}

function api_expiry_print_material($in)
{
    $acc = require_login();
    $id = in_str($in, 'id', 32);
    $row = expiry_print_material_row($id);
    if (!$row || !$row['enabled']) throw new ApiException('打印物料不存在或已停用');
    $copies = isset($in['copies']) ? max(1, min(10, (int)$in['copies'])) : 1;
    return expiry_print_do_material($row, $copies, expiry_print_time($in), $acc);
}

/* 门店收银端（免登录）：只返回已启用的打印物料 */
function api_public_expiry_print_data($in)
{
    $cfg = feie_printer_config();
    if (empty($cfg['enabled'])) return array('enabled' => false, 'materials' => array());
    $stmt = db()->query('SELECT * FROM expiry_print_materials WHERE enabled = 1 ORDER BY category_name, sort_order, id');
    $materials = array();
    foreach ($stmt->fetchAll() as $row) $materials[] = expiry_print_material_out($row);
    return array('enabled' => true, 'materials' => $materials, 'categories' => expiry_print_category_info(), 'closeTime' => expiry_close_time());
}

/* 门店收银端打印：打印时间固定为服务器当前时间，操作人记为收银端 */
function api_public_expiry_print($in)
{
    $cfg = feie_printer_config();
    if (empty($cfg['enabled'])) throw new ApiException('店长尚未开启效期打印');
    $id = in_str($in, 'id', 32);
    $row = expiry_print_material_row($id);
    if (!$row || !$row['enabled']) throw new ApiException('打印物料不存在或已停用');
    $copies = isset($in['copies']) ? max(1, min(10, (int)$in['copies'])) : 1;
    return expiry_print_do_material($row, $copies, now_dt(), array('name' => '收银端'));
}

/* 补打：沿用原记录的到期时间与标签文案，打印时间默认当前时间 */
function expiry_print_do_reprint($rec, $copies, $printedAt, $acc)
{
    $labelType = isset($rec['label_type']) ? (string)$rec['label_type'] : 'basic';
    $bestText = isset($rec['best_text']) ? (string)$rec['best_text'] : '';
    if ($bestText === '') {
        $bestText = expiry_print_best_text($rec['expiry_at'], 'hours', 'time', '');
    }
    $record = expiry_print_send(array(
        'id' => $rec['material_id'],
        'name' => $rec['material_name'],
        'qrName' => isset($rec['qr_name']) ? (string)$rec['qr_name'] : '',
        'status' => isset($rec['status']) ? $rec['status'] : '',
        'categoryName' => $rec['category_name'],
        'storage' => $rec['storage'],
        'labelType' => $labelType,
        'expiryMode' => isset($rec['expiry_mode']) ? $rec['expiry_mode'] : 'hours',
        'bestText' => $bestText,
        'readyAt' => isset($rec['ready_at']) ? $rec['ready_at'] : ''
    ), $copies, $printedAt, $rec['expiry_at'], $acc);
    return array('ok' => true, 'record' => $record, 'copies' => $copies);
}

function api_expiry_print_reprint($in)
{
    $acc = require_login();
    $id = in_str($in, 'id', 32);
    $rec = expiry_print_record_row($id);
    if (!$rec) throw new ApiException('打印记录不存在', 'NOT_FOUND', 404);
    $copies = isset($in['copies']) ? max(1, min(10, (int)$in['copies'])) : (int)$rec['copies'];
    return expiry_print_do_reprint($rec, $copies, expiry_print_time($in), $acc);
}

/* 门店收银端：历史打印记录与补打（免登录） */
function api_public_expiry_print_records($in)
{
    $st = db()->query('SELECT * FROM expiry_print_records ORDER BY printed_at DESC, created_at DESC LIMIT 200');
    $list = array();
    foreach ($st->fetchAll() as $r) $list[] = expiry_print_record_out($r);
    return array('list' => $list);
}

function api_public_expiry_print_reprint($in)
{
    $cfg = feie_printer_config();
    if (empty($cfg['enabled'])) throw new ApiException('店长尚未开启效期打印');
    $id = in_str($in, 'id', 32);
    $rec = expiry_print_record_row($id);
    if (!$rec) throw new ApiException('打印记录不存在', 'NOT_FOUND', 404);
    $copies = isset($in['copies']) ? max(1, min(10, (int)$in['copies'])) : (int)$rec['copies'];
    return expiry_print_do_reprint($rec, $copies, now_dt(), array('name' => '收银端'));
}

/* ---------- 超管配置 ---------- */

function api_expiry_print_admin_data($in)
{
    require_super();
    $st = db()->query('SELECT * FROM expiry_print_materials ORDER BY sort_order ASC, category_name ASC, name ASC');
    $materials = array();
    foreach ($st->fetchAll() as $r) $materials[] = expiry_print_material_out($r);
    return array('materials' => $materials, 'closeTime' => expiry_close_time());
}

function api_expiry_print_material_save($in)
{
    require_super();
    $id = in_str($in, 'id', 32, '');
    $categoryName = trim(in_str($in, 'categoryName', 40, ''));
    $categoryNames = array();
    if (isset($in['categoryNames']) && is_array($in['categoryNames'])) {
        foreach ($in['categoryNames'] as $cn) {
            $cn = trim((string)$cn);
            if ($cn !== '' && !in_array($cn, $categoryNames, true)) $categoryNames[] = $cn;
        }
    }
    if (!$categoryNames && $categoryName !== '') $categoryNames = array($categoryName);
    if (!$categoryNames) throw new ApiException('请选择分类');
    $plh = implode(',', array_fill(0, count($categoryNames), '?'));
    $st = db()->prepare('SELECT name FROM expiry_categories WHERE name IN (' . $plh . ')');
    $st->execute($categoryNames);
    $validNames = array();
    foreach ($st->fetchAll() as $row) $validNames[] = $row['name'];
    if (count($validNames) !== count($categoryNames)) throw new ApiException('分类不存在，请刷新后重试');
    $categoryName = $categoryNames[0];
    $categoryNamesJson = json_encode($categoryNames, JSON_UNESCAPED_UNICODE);
    $name = trim(in_str($in, 'name', 100, ''));
    $qrName = trim(in_str($in, 'qrName', 60, ''));
    $storage = trim(in_str($in, 'storage', 40, ''));
    $sortOrder = isset($in['sortOrder']) ? (int)$in['sortOrder'] : 0;
    $enabled = !isset($in['enabled']) || $in['enabled'] !== false;

    $mode = isset($in['expiryMode']) ? (string)$in['expiryMode'] : 'hours';
    if (!in_array($mode, array('hours', 'closing'), true)) $mode = 'hours';
    $labelType = isset($in['labelType']) ? (string)$in['labelType'] : 'basic';
    if (!in_array($labelType, array('basic', 'marinate', 'thaw', 'thaw_water', 'sauce'), true)) $labelType = 'basic';
    $hours = isset($in['shelfLifeHours']) ? (int)$in['shelfLifeHours'] : 24;
    $days = isset($in['shelfLifeDays']) ? (int)$in['shelfLifeDays'] : 0;
    $readyHours = isset($in['readyHours']) ? (int)$in['readyHours'] : 3;

    if ($categoryName === '') throw new ApiException('请填写分类名称');
    if ($name === '') throw new ApiException('请填写物料名称');
    if (mb_strlen($name) > 40) throw new ApiException('物料名称不能超过 40 个字');
    if (mb_strlen($qrName) > 60) throw new ApiException('二维码名称不能超过 60 个字');
    if ($mode === 'closing') {
        if ($days < 0 || $days > 365) throw new ApiException('打烊到期天数需在 0 到 365 天之间');
        $hours = 0;
    } else {
        if ($hours < 1 || $hours > 8760) throw new ApiException('效期时长需在 1 小时到 365 天之间');
        $days = 0;
    }
    if ($readyHours < 0 || $readyHours > 72) throw new ApiException('可用时间需在 0 到 72 小时之间');

    $st = db()->prepare('SELECT id FROM expiry_print_materials WHERE category_name = ? AND name = ? AND id <> ?');
    $st->execute(array($categoryName, $name, $id));
    if ($st->fetchColumn()) throw new ApiException('该分类下已存在同名物料');

    if ($id !== '') {
        $old = expiry_print_material_row($id);
        if (!$old) throw new ApiException('打印物料不存在', 'NOT_FOUND', 404);
        $st = db()->prepare('UPDATE expiry_print_materials SET category_name=?, category_names=?, name=?, qr_name=?, storage=?, status=?, shelf_life_hours=?, expiry_mode=?, shelf_life_days=?, ready_hours=?, display_format=?, custom_format=?, label_type=?, sort_order=?, enabled=?, updated_at=? WHERE id=?');
        $st->execute(array($categoryName, $categoryNamesJson, $name, $qrName, $storage, '', $hours, $mode, $days, $readyHours, 'time', '', $labelType, $sortOrder, $enabled ? 1 : 0, now_dt(), $id));
        audit_log('修改打印物料', $name, $categoryName . ' · ' . ($mode === 'closing' ? $days . ' 天后打烊' : $hours . ' 小时'));
    } else {
        $id = expiry_print_uid('pm');
        $st = db()->prepare('INSERT INTO expiry_print_materials (id, category_name, category_names, name, qr_name, storage, status, shelf_life_hours, expiry_mode, shelf_life_days, ready_hours, display_format, custom_format, label_type, sort_order, enabled, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
        $st->execute(array($id, $categoryName, $categoryNamesJson, $name, $qrName, $storage, '', $hours, $mode, $days, $readyHours, 'time', '', $labelType, $sortOrder, $enabled ? 1 : 0, now_dt(), now_dt()));
        audit_log('新增打印物料', $name, $categoryName . ' · ' . ($mode === 'closing' ? $days . ' 天后打烊' : $hours . ' 小时'));
    }
    return array('id' => $id);
}

function api_expiry_print_material_delete($in)
{
    require_super();
    $id = in_str($in, 'id', 32);
    $row = expiry_print_material_row($id);
    if (!$row) throw new ApiException('打印物料不存在', 'NOT_FOUND', 404);
    $st = db()->prepare('DELETE FROM expiry_print_materials WHERE id = ?');
    $st->execute(array($id));
    audit_log('删除打印物料', $row['name'], $row['category_name']);
    return array('ok' => true);
}
