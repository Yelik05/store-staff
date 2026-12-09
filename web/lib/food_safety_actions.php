<?php
/* 食安档案：日常食安操作记录（通用结构，字段随前端配置演化，便于后续调整） */

function food_safety_types()
{
    return array('ice', 'oil', 'filter', 'sample', 'additive');
}

function food_safety_labels()
{
    return array(
        'ice' => '制冰机消毒记录',
        'oil' => '测油换油记录',
        'filter' => '滤芯更换记录',
        'sample' => '产品留样记录',
        'additive' => '食品添加剂使用记录'
    );
}

function food_safety_norm_type($v)
{
    $t = trim((string)$v);
    if (!in_array($t, food_safety_types(), true)) throw new ApiException('未知的食安档案类别');
    return $t;
}

function food_safety_label($type)
{
    $m = food_safety_labels();
    return isset($m[$type]) ? $m[$type] : $type;
}

function food_safety_out($r, $acc)
{
    $canDelete = ((string)$r['created_by'] === (string)$acc['id']) || $acc['role'] === 'superadmin';
    return array(
        'id' => (string)$r['id'],
        'type' => (string)$r['record_type'],
        'date' => substr((string)$r['work_date'], 0, 10),
        'summary' => (string)$r['summary'],
        'note' => (string)$r['note'],
        'data' => json_field(isset($r['data_json']) ? $r['data_json'] : ''),
        'operator' => (string)$r['operator'],
        'canDelete' => $canDelete,
        'createdAt' => iso($r['created_at'])
    );
}

/* 员工端：按类别读取记录，可按月份（YYYY-MM）筛选 */
function api_food_safety_list($in)
{
    $acc = require_login();
    $type = food_safety_norm_type(isset($in['type']) ? $in['type'] : '');
    $month = trim((string)(isset($in['month']) ? $in['month'] : ''));
    if ($month !== '' && preg_match('~^\d{4}-\d{2}$~', $month)) {
        $st = db()->prepare('SELECT * FROM food_safety_records WHERE record_type = ? AND DATE_FORMAT(work_date, "%Y-%m") = ? ORDER BY work_date DESC, created_at DESC LIMIT 60');
        $st->execute(array($type, $month));
    } else {
        $st = db()->prepare('SELECT * FROM food_safety_records WHERE record_type = ? ORDER BY work_date DESC, created_at DESC LIMIT 60');
        $st->execute(array($type));
    }
    $list = array();
    foreach ($st->fetchAll() as $r) $list[] = food_safety_out($r, $acc);
    return array('type' => $type, 'month' => $month, 'list' => $list);
}

/* 员工端：新增一条记录 */
function api_food_safety_save($in)
{
    $acc = require_login();
    $type = food_safety_norm_type(isset($in['type']) ? $in['type'] : '');

    $date = trim((string)(isset($in['date']) ? $in['date'] : ''));
    if (!preg_match('~^\d{4}-\d{2}-\d{2}$~', $date)) throw new ApiException('请选择有效日期');

    $raw = (isset($in['data']) && is_array($in['data'])) ? $in['data'] : array();
    $clean = array();
    foreach ($raw as $k => $v) {
        $key = preg_replace('~[^A-Za-z0-9_\-]~', '', substr((string)$k, 0, 24));
        if ($key === '') continue;
        if (is_array($v)) {
            $arr = array();
            foreach ($v as $ik => $item) {
                if (!is_scalar($item)) continue;
                $ikey = str_limit(trim((string)$ik), 32);
                if ($ikey === '') continue;
                $arr[$ikey] = str_limit(trim((string)$item), 40);
            }
            $clean[$key] = $arr;
            continue;
        }
        if ($v === null || is_object($v)) continue;
        $clean[$key] = str_limit(trim((string)$v), 200);
    }

    $summary = str_limit(trim((string)(isset($in['summary']) ? $in['summary'] : '')), 200);
    if ($summary === '') $summary = food_safety_label($type);

    $operator = str_limit(trim((string)(isset($in['operator']) ? $in['operator'] : '')), 40);
    if ($operator === '') $operator = (string)$acc['name'];

    $note = str_limit(trim((string)(isset($in['note']) ? $in['note'] : '')), 200);

    $now = now_dt();
    $id = 'FS' . date('YmdHis') . substr(md5($type . $date . $now . $acc['id'] . mt_rand()), 0, 6);
    $ins = db()->prepare('INSERT INTO food_safety_records (id, record_type, work_date, summary, note, data_json, operator, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    $ins->execute(array($id, $type, $date, $summary, $note, json_encode($clean), $operator, (string)$acc['id'], $now, $now));

    audit_log('食安档案登记', $operator, food_safety_label($type) . ' ' . $date . ' ' . $summary);

    $st = db()->prepare('SELECT * FROM food_safety_records WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $row = $st->fetch();
    return array('record' => $row ? food_safety_out($row, $acc) : null);
}

/* 员工端：删除本人记录（店长可删除全部） */
function api_food_safety_remove($in)
{
    $acc = require_login();
    $type = food_safety_norm_type(isset($in['type']) ? $in['type'] : '');
    $id = trim((string)(isset($in['id']) ? $in['id'] : ''));
    if ($id === '') throw new ApiException('记录不存在');

    $st = db()->prepare('SELECT * FROM food_safety_records WHERE id = ? AND record_type = ? LIMIT 1');
    $st->execute(array($id, $type));
    $row = $st->fetch();
    if (!$row) throw new ApiException('记录不存在或已被删除');
    if ((string)$row['created_by'] !== (string)$acc['id'] && $acc['role'] !== 'superadmin') {
        throw new ApiException('只能删除本人登记的记录', 'FORBIDDEN', 403);
    }

    $del = db()->prepare('DELETE FROM food_safety_records WHERE id = ?');
    $del->execute(array($id));
    audit_log('食安档案删除', (string)$acc['name'], food_safety_label($type) . ' ' . substr((string)$row['work_date'], 0, 10) . ' ' . (string)$row['summary']);
    return array('ok' => true, 'id' => $id);
}

/* 员工端：产品留样报废（标记为已销毁，保留记录） */
function api_food_safety_scrap($in)
{
    $acc = require_login();
    $type = food_safety_norm_type(isset($in['type']) ? $in['type'] : '');
    if ($type !== 'sample') throw new ApiException('仅产品留样支持报废');
    $id = trim((string)(isset($in['id']) ? $in['id'] : ''));
    if ($id === '') throw new ApiException('记录不存在');

    $st = db()->prepare('SELECT * FROM food_safety_records WHERE id = ? AND record_type = ? LIMIT 1');
    $st->execute(array($id, $type));
    $row = $st->fetch();
    if (!$row) throw new ApiException('记录不存在或已被删除');

    $data = json_field(isset($row['data_json']) ? $row['data_json'] : '');
    if (isset($data['status']) && (string)$data['status'] === '已销毁') {
        throw new ApiException('该留样已报废，无需重复操作');
    }
    $data['status'] = '已销毁';
    $summary = (string)$row['summary'];
    if (strpos($summary, '已销毁') === false) $summary = str_limit($summary . ' · 已销毁', 200);
    $upd = db()->prepare('UPDATE food_safety_records SET data_json = ?, summary = ?, updated_at = ? WHERE id = ?');
    $upd->execute(array(json_encode($data, JSON_UNESCAPED_UNICODE), $summary, now_dt(), $id));

    audit_log('产品留样报废', (string)$acc['name'], substr((string)$row['work_date'], 0, 10) . ' ' . (string)$row['summary']);
    $st = db()->prepare('SELECT * FROM food_safety_records WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $fresh = $st->fetch();
    return array('record' => $fresh ? food_safety_out($fresh, $acc) : null);
}

/* 执照证件：门店营业执照、食品经营许可证，店长上传，员工只读 */
function food_safety_license_labels()
{
    return array('business' => '营业执照', 'permit' => '食品经营许可证');
}

/* 员工端：读取执照证件公示信息 */
function api_food_safety_license_get($in)
{
    $acc = require_login();
    $canEdit = ($acc['role'] === 'admin' || $acc['role'] === 'superadmin');
    $s = settings_data();
    $saved = (isset($s['licenses']) && is_array($s['licenses'])) ? $s['licenses'] : array();
    $list = array();
    foreach (food_safety_license_labels() as $type => $title) {
        $item = (isset($saved[$type]) && is_array($saved[$type])) ? $saved[$type] : array();
        $list[] = array(
            'type' => $type,
            'title' => $title,
            'key' => isset($item['key']) ? (string)$item['key'] : '',
            'updatedAt' => isset($item['updatedAt']) ? iso($item['updatedAt']) : '',
            'updatedBy' => isset($item['updatedBy']) ? (string)$item['updatedBy'] : ''
        );
    }
    return array('canEdit' => $canEdit, 'list' => $list);
}

/* 店长：上传 / 更换执照证件 */
function api_food_safety_license_save($in)
{
    $acc = require_admin();
    $labels = food_safety_license_labels();
    $type = trim((string)(isset($in['type']) ? $in['type'] : ''));
    if (!isset($labels[$type])) throw new ApiException('未知的证照类型');

    $key = trim((string)(isset($in['key']) ? $in['key'] : ''));
    if ($key === '' || strpos($key, '..') !== false || !preg_match('~^[A-Za-z0-9_\-]+(/[A-Za-z0-9_\-\.]+)+$~', $key)) {
        throw new ApiException('请先上传证照文件');
    }
    if (strpos($key, 'food-safety/') !== 0) throw new ApiException('证照文件类别不正确，请重新上传');
    $st = db()->prepare('SELECT file_key FROM files WHERE file_key = ? LIMIT 1');
    $st->execute(array($key));
    if (!$st->fetch()) throw new ApiException('证照文件不存在，请重新上传');

    $s = settings_data();
    $lic = (isset($s['licenses']) && is_array($s['licenses'])) ? $s['licenses'] : array();
    $lic[$type] = array('key' => $key, 'updatedAt' => now_dt(), 'updatedBy' => (string)$acc['name']);
    $s['licenses'] = $lic;
    save_settings_data($s);

    audit_log('更新执照证件', (string)$acc['name'], $labels[$type]);
    return array('ok' => true, 'type' => $type, 'key' => $key);
}

/* 员工端：健康证公示（只读，展示健康证与核验图片） */
function api_food_safety_health_list($in)
{
    require_login();
    $rows = db()->query("SELECT s.id, s.name, s.position, s.hire_date, s.health_cert_expiry, s.files_json
        FROM staff s
        WHERE s.status = 'active'
          AND s.id NOT IN (SELECT staff_id FROM accounts WHERE role = 'superadmin')
        ORDER BY FIELD(s.position, '店长', '店助', '值班经理', '店员'), s.name ASC")->fetchAll();
    $today = today_d();
    $list = array();
    foreach ($rows as $r) {
        $exp = trim((string)$r['health_cert_expiry']);
        if ($exp !== '' && substr($exp, 0, 10) === '0000-00-00') $exp = '';
        $exp = $exp !== '' ? substr($exp, 0, 10) : '';
        $days = null;
        $state = 'none';
        if ($exp !== '') {
            $days = diff_days($exp, $today);
            $state = $days < 0 ? 'expired' : ($days <= 30 ? 'soon' : 'ok');
        }

        $files = json_field($r['files_json'], array());
        $certKey = isset($files['healthCert']) ? (string)$files['healthCert'] : '';
        $rookieKey = isset($files['rookieCert']) ? (string)$files['rookieCert'] : '';
        $rookieKind = '';
        if ($rookieKey !== '') {
            $rookieExt = strtolower(pathinfo($rookieKey, PATHINFO_EXTENSION));
            $rookieKind = $rookieExt === 'pdf' ? 'pdf' : 'image';
        }
        $latest = $certKey !== '' ? hcv_latest((string)$r['id'], $certKey) : null;
        $material = $latest ? hcv_material_out($latest) : null;
        $materialKey = $material ? (string)$material['key'] : '';
        $materialKind = '';
        if ($materialKey !== '') {
            $mtype = strtolower((string)$material['type']);
            $materialKind = (strpos($mtype, 'pdf') !== false || strtolower(pathinfo($materialKey, PATHINFO_EXTENSION)) === 'pdf') ? 'pdf' : 'image';
        }

        $list[] = array(
            'staffId' => (string)$r['id'],
            'name' => (string)$r['name'],
            'position' => (string)$r['position'],
            'hireDate' => (string)$r['hire_date'],
            'healthCertExpiry' => $exp,
            'days' => $days,
            'state' => $state,
            'certKey' => $certKey,
            'hasCert' => $certKey !== '',
            'materialKey' => $materialKey,
            'materialKind' => $materialKind,
            'rookieKey' => $rookieKey,
            'rookieDone' => $rookieKey !== '',
            'rookieKind' => $rookieKind
        );
    }
    return array('list' => $list);
}
