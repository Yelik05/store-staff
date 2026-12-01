<?php
/* inventory_actions.php — 月底盘点单：按月保存、导入盘点表、导出盘点单 */

function inventory_norm_month($m)
{
    $m = trim((string)$m);
    if (preg_match('/^\d{4}-\d{2}$/', $m)) return $m;
    return date('Y-m');
}

function inventory_norm_item($raw)
{
    $raw = is_array($raw) ? $raw : array();
    $get = function ($k) use ($raw) {
        return isset($raw[$k]) ? trim((string)$raw[$k]) : '';
    };
    return array(
        'category' => str_limit($get('category'), 20),
        'name' => str_limit($get('name'), 80),
        'spec' => str_limit($get('spec'), 120),
        'unit' => str_limit($get('unit'), 16),
        'qty' => str_limit($get('qty'), 40),
        'expiry1' => str_limit($get('expiry1'), 20),
        'expiry2' => str_limit($get('expiry2'), 20),
        'locked' => !empty($raw['locked']) ? 1 : 0
    );
}

function inventory_norm_items($arr)
{
    $out = array();
    if (!is_array($arr)) return $out;
    foreach ($arr as $it) {
        $row = inventory_norm_item($it);
        if ($row['name'] === '' && $row['spec'] === '') continue;
        $out[] = $row;
        if (count($out) >= 500) break;
    }
    return $out;
}

function inventory_title($month)
{
    $p = explode('-', $month);
    return (isset($p[0]) ? $p[0] : date('Y')) . '年' . (int)(isset($p[1]) ? $p[1] : date('n')) . '月门店盘点表';
}

function inventory_sheet_row($row)
{
    return array(
        'id' => (string)$row['id'],
        'month' => (string)$row['month'],
        'title' => (string)$row['title'],
        'items' => array_values(json_field($row['items_json'], array())),
        'createdByName' => (string)$row['created_by_name'],
        'updatedAt' => isset($row['updated_at']) ? iso($row['updated_at']) : ''
    );
}

/* 当前登录人的归属标识：优先员工 ID，缺失时退回账号 ID */
function inventory_owner_id($acc)
{
    $sid = isset($acc['staff_id']) ? trim((string)$acc['staff_id']) : '';
    return $sid !== '' ? $sid : (string)(isset($acc['id']) ? $acc['id'] : '');
}

/* 盘点明细归属：新数据带 staffId；旧数据归属到该盘点单最初的创建人 */
function inventory_item_owner($it, $row)
{
    $sid = isset($it['staffId']) ? trim((string)$it['staffId']) : '';
    $sname = isset($it['staffName']) ? trim((string)$it['staffName']) : '';
    if ($sid === '') {
        $sid = isset($row['created_by']) ? trim((string)$row['created_by']) : '';
        if ($sname === '') $sname = isset($row['created_by_name']) ? (string)$row['created_by_name'] : '';
    }
    return array($sid, $sname);
}

/* 读取盘点单内全部明细，并补全提交人字段 */
function inventory_items_with_owner($row)
{
    $out = array();
    foreach (json_field($row['items_json'], array()) as $it) {
        if (!is_array($it)) continue;
        list($sid, $sname) = inventory_item_owner($it, $row);
        $it['staffId'] = $sid;
        $it['staffName'] = $sname;
        $out[] = $it;
    }
    return $out;
}

/* 录入页：只返回当前登录人自己录入的明细 */
function api_inventory_get($in)
{
    $acc = require_login();
    $uid = inventory_owner_id($acc);
    $month = inventory_norm_month(isset($in['month']) ? $in['month'] : '');
    $st = db()->prepare('SELECT * FROM inventory_sheets WHERE month = ? LIMIT 1');
    $st->execute(array($month));
    $row = $st->fetch();
    if (!$row) {
        return array(
            'id' => '', 'month' => $month, 'title' => inventory_title($month),
            'items' => array(), 'createdByName' => '', 'updatedAt' => '', 'hasSheet' => false
        );
    }
    $own = array();
    foreach (inventory_items_with_owner($row) as $it) {
        if ((string)$it['staffId'] === $uid) $own[] = $it;
    }
    $out = inventory_sheet_row($row);
    $out['items'] = $own;
    $out['hasSheet'] = count($own) > 0;
    if (!count($own)) $out['id'] = '';
    return $out;
}

/* 盘点总览：返回当月全部提交人的明细，按单品展示提交人与盘点内容 */
function api_inventory_overview($in)
{
    require_login();
    $month = inventory_norm_month(isset($in['month']) ? $in['month'] : '');
    $st = db()->prepare('SELECT * FROM inventory_sheets WHERE month = ? LIMIT 1');
    $st->execute(array($month));
    $row = $st->fetch();
    $items = $row ? inventory_items_with_owner($row) : array();
    return array(
        'id' => $row ? (string)$row['id'] : '',
        'month' => $month,
        'title' => $row ? (string)$row['title'] : inventory_title($month),
        'items' => $items,
        'hasSheet' => count($items) > 0
    );
}

function api_inventory_save($in)
{
    $acc = require_login();
    $uid = inventory_owner_id($acc);
    $month = inventory_norm_month(isset($in['month']) ? $in['month'] : '');
    $items = inventory_norm_items(isset($in['items']) ? $in['items'] : array());
    $title = inventory_title($month);
    $now = now_dt();

    /* 同一月份共用一行盘点单：仅替换当前登录人的明细，其他人已提交的内容原样保留 */
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $st = $pdo->prepare('SELECT * FROM inventory_sheets WHERE month = ? LIMIT 1 FOR UPDATE');
        $st->execute(array($month));
        $row = $st->fetch();
        $mine = array();
        foreach ($items as $it) {
            $it['staffId'] = $uid;
            $it['staffName'] = (string)$acc['name'];
            $mine[] = $it;
        }
        if ($row) {
            $merged = array();
            foreach (inventory_items_with_owner($row) as $it) {
                if ((string)$it['staffId'] !== $uid) $merged[] = $it;
            }
            $merged = array_merge($merged, $mine);
            $q = $pdo->prepare('UPDATE inventory_sheets SET title = ?, items_json = ?, updated_at = ? WHERE id = ?');
            $q->execute(array($title, json_encode($merged, JSON_UNESCAPED_UNICODE), $now, (string)$row['id']));
        } elseif (count($mine)) {
            $id = 'inv' . substr(sha1(uniqid('', true) . $month), 0, 20);
            $q = $pdo->prepare('INSERT INTO inventory_sheets (id, month, title, items_json, created_by, created_by_name, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)');
            $q->execute(array($id, $month, $title, json_encode($mine, JSON_UNESCAPED_UNICODE), $uid, (string)$acc['name'], $now, $now));
        }
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
    audit_log('保存月底盘点单', (string)$acc['name'], $month . ' · ' . count($items) . ' 项');
    return api_inventory_get(array('month' => $month));
}

/* 读取上传的盘点表（.xlsx / .csv），返回物料明细 */
function api_inventory_import($in)
{
    $acc = require_login();
    $key = trim((string)(isset($in['key']) ? $in['key'] : ''));
    if ($key === '') throw new ApiException('请先上传盘点表文件');
    $base = realpath(APP_ROOT . '/uploads');
    $path = realpath(APP_ROOT . '/uploads/' . ltrim($key, '/'));
    if (!$base || !$path || strpos($path, $base) !== 0 || !is_file($path)) {
        throw new ApiException('盘点表文件不存在或已失效');
    }
    $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
    if ($ext === 'xlsx') {
        $items = inventory_parse_xlsx($path);
    } elseif ($ext === 'csv') {
        $items = inventory_parse_csv($path);
    } else {
        throw new ApiException('盘点表仅支持 .xlsx 或 .csv 文件');
    }
    if (!count($items)) throw new ApiException('未识别到物料，请确认表头包含「货品名」「规格」等列');
    audit_log('导入盘点表', (string)$acc['name'], $key . ' · ' . count($items) . ' 项');
    return array('items' => $items, 'count' => count($items));
}

function inventory_parse_xlsx($path)
{
    if (!class_exists('ZipArchive')) {
        throw new ApiException('服务器未启用 zip 扩展，请改用 CSV 格式导入');
    }
    $zip = new ZipArchive();
    if ($zip->open($path) !== true) throw new ApiException('无法读取 Excel 文件，请重新导出后再试');
    $shared = array();
    $ssXml = $zip->getFromName('xl/sharedStrings.xml');
    if ($ssXml !== false) {
        $ss = @simplexml_load_string($ssXml);
        if ($ss) {
            foreach ($ss->si as $si) {
                $txt = '';
                if (isset($si->t)) $txt = (string)$si->t;
                elseif (isset($si->r)) {
                    foreach ($si->r as $r) $txt .= (string)$r->t;
                }
                $shared[] = $txt;
            }
        }
    }
    $sheetXml = $zip->getFromName('xl/worksheets/sheet1.xml');
    $zip->close();
    if ($sheetXml === false) throw new ApiException('Excel 中未找到工作表');
    $sheet = @simplexml_load_string($sheetXml);
    if (!$sheet) throw new ApiException('Excel 内容解析失败');

    $rows = array();
    foreach ($sheet->sheetData->row as $row) {
        $cells = array();
        foreach ($row->c as $c) {
            $ref = (string)$c['r'];
            $col = preg_replace('/[^A-Z]/', '', strtoupper($ref));
            if ($col === '') continue;
            $type = (string)$c['t'];
            $val = isset($c->v) ? (string)$c->v : '';
            if ($type === 's') {
                $idx = (int)$val;
                $val = isset($shared[$idx]) ? $shared[$idx] : '';
            } elseif ($type === 'inlineStr') {
                $val = isset($c->is->t) ? (string)$c->is->t : '';
            }
            $cells[$col] = trim($val);
        }
        if ($cells) $rows[] = $cells;
    }
    return inventory_rows_to_items($rows);
}

function inventory_parse_csv($path)
{
    $fh = @fopen($path, 'rb');
    if (!$fh) throw new ApiException('无法读取 CSV 文件');
    $rows = array();
    $first = true;
    while (($cols = fgetcsv($fh)) !== false) {
        if ($first) {
            $first = false;
            if ($cols && strpos((string)$cols[0], "\xEF\xBB\xBF") === 0) {
                $cols[0] = substr((string)$cols[0], 3);
            }
        }
        $cells = array();
        foreach ($cols as $i => $v) {
            $cells[chr(65 + $i)] = trim((string)$v);
        }
        if ($cells) $rows[] = $cells;
    }
    fclose($fh);
    return inventory_rows_to_items($rows);
}

function inventory_rows_to_items($rows)
{
    $map = array('name' => 'B', 'spec' => 'C', 'unit' => 'D', 'qty' => 'E', 'expiry1' => 'F', 'expiry2' => 'G');
    $start = 0;
    foreach ($rows as $i => $row) {
        foreach ($row as $txt) {
            if (strpos($txt, '货品名') !== false || strpos($txt, '品名') !== false || strpos($txt, '物料名称') !== false) {
                $map = inventory_header_map($row);
                $start = $i + 1;
                break 2;
            }
        }
    }
    $items = array();
    $category = '';
    for ($i = $start; $i < count($rows); $i++) {
        $row = $rows[$i];
        $a = isset($row['A']) ? $row['A'] : '';
        if (preg_match('/【(.+?)】/u', $a, $m)) {
            $category = trim($m[1]);
            continue;
        }
        $name = isset($row[$map['name']]) ? trim($row[$map['name']]) : '';
        if ($name === '') continue;
        if (strpos($name, '盘点表') !== false) continue;
        $items[] = array(
            'category' => str_limit($category, 20),
            'name' => str_limit($name, 80),
            'spec' => str_limit(isset($row[$map['spec']]) ? $row[$map['spec']] : '', 120),
            'unit' => str_limit(isset($row[$map['unit']]) ? $row[$map['unit']] : '', 16),
            'qty' => str_limit(isset($row[$map['qty']]) ? $row[$map['qty']] : '', 40),
            'expiry1' => inventory_date_text(isset($row[$map['expiry1']]) ? $row[$map['expiry1']] : ''),
            'expiry2' => inventory_date_text(isset($row[$map['expiry2']]) ? $row[$map['expiry2']] : ''),
            'locked' => 1
        );
        if (count($items) >= 500) break;
    }
    return $items;
}

function inventory_header_map($row)
{
    $map = array('name' => 'B', 'spec' => 'C', 'unit' => 'D', 'qty' => 'E', 'expiry1' => 'F', 'expiry2' => 'G');
    foreach ($row as $col => $txt) {
        $t = str_replace(array(' ', '　'), '', $txt);
        if (strpos($t, '货品名') !== false || strpos($t, '物料名称') !== false || $t === '品名') $map['name'] = $col;
        elseif (strpos($t, '规格') !== false) $map['spec'] = $col;
        elseif (strpos($t, '最小单位') !== false) $map['unit'] = $col;
        elseif (strpos($t, '数量') !== false) $map['qty'] = $col;
        elseif (strpos($t, '首批') !== false) $map['expiry1'] = $col;
        elseif (strpos($t, '第二批') !== false) $map['expiry2'] = $col;
    }
    return $map;
}

/* Excel 日期序列号转为 YYYY-MM-DD；普通文本原样保留 */
function inventory_date_text($v)
{
    $v = trim((string)$v);
    if ($v === '') return '';
    if (is_numeric($v) && (float)$v > 20000) {
        $ts = (int)round(((float)$v - 25569) * 86400);
        return gmdate('Y-m-d', $ts);
    }
    return str_limit($v, 20);
}
