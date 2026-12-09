<?php
/* dorm_actions.php — 宿舍水电：按入住（入职）人天分摊账单、员工支付、店长确认 */

function dorm_is_on($staff)
{
    return isset($staff['dorm']) && (int)$staff['dorm'] === 1;
}

function dorm_bill_out($r)
{
    return array(
        'id' => (string)$r['id'],
        'month' => (string)$r['month'],
        'waterFee' => (float)$r['water_fee'],
        'electricFee' => (float)$r['electric_fee'],
        'otherFee' => (float)$r['other_fee'],
        'totalFee' => (float)$r['total_fee'],
        'headcount' => (int)$r['headcount'],
        'totalDays' => isset($r['total_days']) ? (int)$r['total_days'] : 0,
        'dayRate' => isset($r['day_rate']) ? (float)$r['day_rate'] : 0,
        'perPerson' => (float)$r['per_person'],
        'note' => (string)$r['note'],
        'payeeName' => (string)$r['payee_name'],
        'payQrKey' => (string)$r['pay_qr_key'],
        'deadline' => $r['deadline'] ? (string)$r['deadline'] : '',
        'status' => (string)$r['status'],
        'createdBy' => (string)$r['created_by'],
        'createdAt' => iso($r['created_at']),
        'updatedAt' => iso($r['updated_at'])
    );
}

function dorm_payment_out($r)
{
    return array(
        'id' => (string)$r['id'],
        'billId' => (string)$r['bill_id'],
        'month' => (string)$r['month'],
        'staffId' => (string)$r['staff_id'],
        'staffName' => (string)$r['staff_name'],
        'amount' => (float)$r['amount'],
        'status' => (string)$r['status'],
        'proofKey' => (string)$r['proof_key'],
        'note' => (string)$r['note'],
        'reviewNote' => (string)$r['review_note'],
        'paidAt' => iso($r['paid_at']),
        'confirmedBy' => (string)$r['confirmed_by'],
        'confirmedAt' => iso($r['confirmed_at']),
        'createdAt' => iso($r['created_at'])
    );
}

/* 当前在职且勾选住宿的员工 */
function dorm_residents()
{
    $rows = db()->query("SELECT id, name, nickname, position, hire_date FROM staff WHERE status = 'active' AND dorm = 1 ORDER BY FIELD(position, '店长', '店助', '值班经理', '店员'), name")->fetchAll();
    $list = array();
    foreach ($rows as $r) {
        $list[] = array(
            'id' => (string)$r['id'],
            'name' => (string)$r['name'],
            'displayName' => display_name($r['name'], isset($r['nickname']) ? $r['nickname'] : ''),
            'position' => normalize_position($r['position']),
            'hireDate' => $r['hire_date'] ? (string)$r['hire_date'] : ''
        );
    }
    return $list;
}

function dorm_month_info($month)
{
    if (!preg_match('/^\d{4}-\d{2}$/', (string)$month)) throw new ApiException('请选择账单月份');
    $start = $month . '-01';
    if (!strtotime($start)) throw new ApiException('请选择有效账单月份');
    $days = (int)date('t', strtotime($start));
    return array('start' => $start, 'end' => $month . '-' . str_pad((string)$days, 2, '0', STR_PAD_LEFT), 'days' => $days);
}

/* 当月住宿天数：从入职日期（入住时间）起算，入职早于月初按整月 */
function dorm_staff_days($hireDate, $monthInfo)
{
    $start = $monthInfo['start'];
    $hire = trim((string)$hireDate);
    if ($hire !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $hire) && $hire > $start) {
        if ($hire > $monthInfo['end']) return 0;
        $start = $hire;
    }
    $a = strtotime($start . ' 00:00:00');
    $b = strtotime($monthInfo['end'] . ' 00:00:00');
    if ($a === false || $b === false) return 0;
    return (int)round(($b - $a) / 86400) + 1;
}

/**
 * 按当月实际住宿人天分摊：
 * 每人每天单价 = 总费用 / 所有人当月住宿人天总数；
 * 每人应缴 = 个人住宿天数 × 每人每天单价（尾差补到最后一人）。
 */
function dorm_build_shares($month, $totalFee)
{
    $info = dorm_month_info($month);
    $rows = array();
    $totalDays = 0;
    foreach (dorm_residents() as $r) {
        $days = dorm_staff_days($r['hireDate'], $info);
        if ($days <= 0) continue;
        $r['days'] = $days;
        $rows[] = $r;
        $totalDays += $days;
    }

    $rate = $totalDays > 0 ? round((float)$totalFee / $totalDays, 4) : 0;
    $calc = array();
    $allocated = 0;
    foreach ($rows as $r) {
        $amount = round($r['days'] * $rate, 2);
        $allocated += $amount;
        $r['amount'] = $amount;
        $calc[] = $r;
    }
    if ($calc) {
        $diff = round((float)$totalFee - $allocated, 2);
        if (abs($diff) >= 0.01) {
            $last = count($calc) - 1;
            $calc[$last]['amount'] = round($calc[$last]['amount'] + $diff, 2);
        }
    }

    return array(
        'month' => $month,
        'monthDays' => $info['days'],
        'totalDays' => $totalDays,
        'rate' => $rate,
        'rows' => $calc
    );
}

function dorm_check_file_key($key, $label)
{
    $key = trim((string)$key);
    if ($key === '') return '';
    if (!preg_match('/^[A-Za-z0-9_\-\/\.]+$/', $key) || strpos($key, '..') !== false) {
        throw new ApiException($label . '不合法，请重新上传');
    }
    $st = db()->prepare('SELECT 1 FROM files WHERE file_key = ?');
    $st->execute(array($key));
    if (!$st->fetchColumn()) throw new ApiException($label . '不存在，请重新上传');
    return $key;
}

function dorm_payment_stats($billId)
{
    $out = array('confirmed' => 0, 'pending' => 0, 'rejected' => 0);
    $st = db()->prepare('SELECT status, COUNT(*) AS n FROM dorm_payments WHERE bill_id = ? GROUP BY status');
    $st->execute(array($billId));
    foreach ($st->fetchAll() as $r) {
        $s = (string)$r['status'];
        if (isset($out[$s])) $out[$s] = (int)$r['n'];
    }
    return $out;
}

/* 员工端：我的宿舍水电账单 */
function api_dorm_my($in)
{
    $acc = require_login();
    $staff = staff_by_id($acc['staff_id']);
    if (!$staff) throw new ApiException('未找到档案', 'NOT_FOUND', 404);
    if (!dorm_is_on($staff)) return array('dorm' => false, 'list' => array());

    $st = db()->query("SELECT * FROM dorm_bills WHERE status = 'published' ORDER BY month DESC LIMIT 24");
    $list = array();
    foreach ($st->fetchAll() as $b) {
        $item = dorm_bill_out($b);

        $qs = db()->prepare('SELECT * FROM dorm_bill_shares WHERE bill_id = ? AND staff_id = ? LIMIT 1');
        $qs->execute(array($b['id'], $staff['id']));
        $share = $qs->fetch();
        $item['share'] = $share ? array(
            'days' => (int)$share['dorm_days'],
            'amount' => (float)$share['amount']
        ) : null;

        $q = db()->prepare('SELECT * FROM dorm_payments WHERE bill_id = ? AND staff_id = ? LIMIT 1');
        $q->execute(array($b['id'], $staff['id']));
        $p = $q->fetch();
        $item['payment'] = $p ? dorm_payment_out($p) : null;
        $list[] = $item;
    }
    return array('dorm' => true, 'list' => $list);
}

/* 员工端：提交「我已支付」，进入店长确认 */
function api_dorm_pay($in)
{
    $acc = require_login();
    $staff = staff_by_id($acc['staff_id']);
    if (!$staff) throw new ApiException('未找到档案', 'NOT_FOUND', 404);
    if (!dorm_is_on($staff)) throw new ApiException('你未登记住宿，无需缴纳宿舍水电费', 'FORBIDDEN', 403);

    $billId = in_str($in, 'billId', 40);
    $st = db()->prepare("SELECT * FROM dorm_bills WHERE id = ? AND status = 'published' LIMIT 1");
    $st->execute(array($billId));
    $bill = $st->fetch();
    if (!$bill) throw new ApiException('账单不存在或已停止公示', 'NOT_FOUND', 404);

    $qs = db()->prepare('SELECT * FROM dorm_bill_shares WHERE bill_id = ? AND staff_id = ? LIMIT 1');
    $qs->execute(array($billId, $staff['id']));
    $share = $qs->fetch();
    if (!$share) throw new ApiException('本期账单未包含你的住宿分摊，请联系店长核对入职时间');

    $q = db()->prepare('SELECT * FROM dorm_payments WHERE bill_id = ? AND staff_id = ? LIMIT 1');
    $q->execute(array($billId, $staff['id']));
    $exist = $q->fetch();
    if ($exist && $exist['status'] === 'confirmed') {
        throw new ApiException('本期费用已确认收款，无需重复提交');
    }

    $proofKey = dorm_check_file_key(isset($in['proofKey']) ? $in['proofKey'] : '', '支付凭证');
    $note = in_str($in, 'note', 255);
    $now = now_dt();
    $amount = round((float)$share['amount'], 2);

    if ($exist) {
        $up = db()->prepare("UPDATE dorm_payments SET amount = ?, status = 'pending', proof_key = ?, note = ?, review_note = '', paid_at = ?, updated_at = ? WHERE id = ?");
        $up->execute(array($amount, $proofKey, $note, $now, $now, $exist['id']));
        $id = (string)$exist['id'];
    } else {
        $id = 'DP' . date('YmdHis') . substr(md5($billId . $staff['id'] . $now . mt_rand()), 0, 6);
        $ins = db()->prepare("INSERT INTO dorm_payments (id, bill_id, month, staff_id, staff_name, amount, status, proof_key, note, review_note, paid_at, confirmed_by, confirmed_at, created_at, updated_at) VALUES (?,?,?,?,?,?,'pending',?,?,'',?,'',NULL,?,?)");
        $ins->execute(array($id, $billId, $bill['month'], $staff['id'], $staff['name'], $amount, $proofKey, $note, $now, $now, $now));
    }

    audit_log('提交宿舍水电支付', $staff['name'], $bill['month'] . ' ' . $share['dorm_days'] . ' 人天，应缴 ' . number_format($amount, 2, '.', '') . ' 元');
    $q = db()->prepare('SELECT * FROM dorm_payments WHERE id = ? LIMIT 1');
    $q->execute(array($id));
    $row = $q->fetch();
    return array('payment' => $row ? dorm_payment_out($row) : null);
}

/* 管理端：账单列表 */
function api_dorm_admin_list($in)
{
    require_super();
    $rows = db()->query('SELECT * FROM dorm_bills ORDER BY month DESC LIMIT 60')->fetchAll();
    $list = array();
    foreach ($rows as $b) {
        $item = dorm_bill_out($b);
        $stats = dorm_payment_stats($b['id']);
        $item['stats'] = $stats;

        $qs = db()->prepare('SELECT COUNT(*) FROM dorm_bill_shares WHERE bill_id = ?');
        $qs->execute(array($b['id']));
        $shareCount = (int)$qs->fetchColumn();
        $item['shareCount'] = $shareCount;
        $item['unpaidCount'] = max(0, $shareCount - $stats['confirmed'] - $stats['pending'] - $stats['rejected']);

        $qp = db()->prepare("SELECT COALESCE(SUM(amount), 0) FROM dorm_payments WHERE bill_id = ? AND status = 'confirmed'");
        $qp->execute(array($b['id']));
        $item['collected'] = round((float)$qp->fetchColumn(), 2);
        $list[] = $item;
    }
    return array('list' => $list, 'dormCount' => count(dorm_residents()));
}

/* 管理端：按月份预览每人住宿天数与人天总数 */
function api_dorm_admin_preview($in)
{
    require_super();
    $month = in_str($in, 'month', 7);
    $calc = dorm_build_shares($month, 0);
    $residents = array();
    foreach ($calc['rows'] as $r) {
        $residents[] = array(
            'id' => $r['id'],
            'name' => $r['name'],
            'displayName' => $r['displayName'],
            'days' => $r['days']
        );
    }
    return array(
        'month' => $calc['month'],
        'monthDays' => $calc['monthDays'],
        'totalDays' => $calc['totalDays'],
        'headcount' => count($residents),
        'residents' => $residents
    );
}

/* 管理端：新建 / 编辑月度账单（重新生成当期分摊明细） */
function api_dorm_admin_save($in)
{
    $acc = require_super();
    $id = in_str($in, 'id', 40);
    $month = in_str($in, 'month', 7);

    $water = round(max(0, in_num($in, 'waterFee', 0)), 2);
    $electric = round(max(0, in_num($in, 'electricFee', 0)), 2);
    $other = round(max(0, in_num($in, 'otherFee', 0)), 2);
    $total = round($water + $electric + $other, 2);
    if ($total <= 0) throw new ApiException('请填写水费、电费或其他费用金额');

    $calc = dorm_build_shares($month, $total);
    $headcount = count($calc['rows']);
    if ($headcount <= 0 || $calc['totalDays'] <= 0) {
        throw new ApiException('该月没有可分摊的住宿员工，请先确认员工住宿登记与入职时间');
    }
    $dayRate = round($calc['rate'], 4);
    $perPerson = round($total / $headcount, 2);

    $note = in_str($in, 'note', 500);
    $payee = in_str($in, 'payeeName', 40);
    $qrKey = dorm_check_file_key(isset($in['payQrKey']) ? $in['payQrKey'] : '', '收款二维码');
    $deadline = in_str($in, 'deadline', 10);
    if ($deadline !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $deadline)) $deadline = '';
    $now = now_dt();

    $st = db()->prepare('SELECT * FROM dorm_bills WHERE month = ? LIMIT 1');
    $st->execute(array($month));
    $exist = $st->fetch();
    $isNew = false;

    db()->beginTransaction();
    try {
        if ($id !== '') {
            $q = db()->prepare('SELECT * FROM dorm_bills WHERE id = ? LIMIT 1');
            $q->execute(array($id));
            if (!$q->fetch()) throw new ApiException('账单不存在，请刷新后重试', 'NOT_FOUND', 404);
            if ($exist && (string)$exist['id'] !== $id) throw new ApiException('该月份已有账单，请直接编辑原账单');
            $up = db()->prepare('UPDATE dorm_bills SET month = ?, water_fee = ?, electric_fee = ?, other_fee = ?, total_fee = ?, headcount = ?, total_days = ?, day_rate = ?, per_person = ?, note = ?, payee_name = ?, pay_qr_key = ?, deadline = ?, updated_at = ? WHERE id = ?');
            $up->execute(array($month, $water, $electric, $other, $total, $headcount, $calc['totalDays'], $dayRate, $perPerson, $note, $payee, $qrKey, $deadline ? $deadline : null, $now, $id));
        } else {
            if ($exist) throw new ApiException('该月份已有账单，请在列表中直接编辑');
            $id = 'DB' . date('YmdHis') . substr(md5($month . $now . mt_rand()), 0, 6);
            $ins = db()->prepare("INSERT INTO dorm_bills (id, month, water_fee, electric_fee, other_fee, total_fee, headcount, total_days, day_rate, per_person, note, payee_name, pay_qr_key, deadline, status, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'published', ?,?,?)");
            $ins->execute(array($id, $month, $water, $electric, $other, $total, $headcount, $calc['totalDays'], $dayRate, $perPerson, $note, $payee, $qrKey, $deadline ? $deadline : null, $acc['name'], $now, $now));
            $isNew = true;
        }

        /* 重新生成当期分摊明细，保证与当前住宿人员及入职时间一致 */
        $del = db()->prepare('DELETE FROM dorm_bill_shares WHERE bill_id = ?');
        $del->execute(array($id));
        $shareIns = db()->prepare('INSERT INTO dorm_bill_shares (bill_id, staff_id, staff_name, dorm_days, amount, created_at) VALUES (?,?,?,?,?,?)');
        foreach ($calc['rows'] as $r) {
            $shareIns->execute(array($id, $r['id'], $r['name'], $r['days'], $r['amount'], $now));
        }
        db()->commit();
    } catch (Exception $e) {
        db()->rollBack();
        throw $e;
    }

    if ($isNew) {
        $title = $month . ' 宿舍水电费已公示';
        $body = '本期合计 ' . number_format($total, 2, '.', '') . ' 元，按当月住宿人天分摊，每人每天 ' . number_format($dayRate, 4, '.', '') . ' 元。';
        foreach ($calc['rows'] as $r) {
            push_message($r['id'], 'system', $title, $body, 'dorm.html', $id);
        }
    }

    audit_log($isNew ? '公示宿舍水电费' : '修改宿舍水电费', $month, '合计 ' . $total . ' 元，' . $calc['totalDays'] . ' 人天，每人每天 ' . $dayRate . ' 元');
    $q = db()->prepare('SELECT * FROM dorm_bills WHERE id = ? LIMIT 1');
    $q->execute(array($id));
    return array('bill' => dorm_bill_out($q->fetch()));
}

/* 管理端：删除账单（同时删除分摊与支付记录） */
function api_dorm_admin_delete($in)
{
    require_super();
    $id = in_str($in, 'id', 40);
    $st = db()->prepare('SELECT * FROM dorm_bills WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $bill = $st->fetch();
    if (!$bill) throw new ApiException('账单不存在或已被删除', 'NOT_FOUND', 404);
    $del = db()->prepare('DELETE FROM dorm_bills WHERE id = ?');
    $del->execute(array($id));
    audit_log('删除宿舍水电账单', $bill['month'], '合计 ' . $bill['total_fee'] . ' 元');
    return array('ok' => true);
}

/* 管理端：某期账单的缴费明细（按分摊快照展示） */
function api_dorm_admin_detail($in)
{
    require_super();
    $id = in_str($in, 'id', 40);
    $st = db()->prepare('SELECT * FROM dorm_bills WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $bill = $st->fetch();
    if (!$bill) throw new ApiException('账单不存在', 'NOT_FOUND', 404);

    $payments = array();
    $q = db()->prepare('SELECT * FROM dorm_payments WHERE bill_id = ?');
    $q->execute(array($id));
    foreach ($q->fetchAll() as $p) $payments[(string)$p['staff_id']] = $p;

    $rows = array();
    $qs = db()->prepare('SELECT sh.*, st.nickname, st.position FROM dorm_bill_shares sh LEFT JOIN staff st ON st.id = sh.staff_id WHERE sh.bill_id = ?');
    $qs->execute(array($id));
    foreach ($qs->fetchAll() as $s) {
        $sid = (string)$s['staff_id'];
        $p = isset($payments[$sid]) ? $payments[$sid] : null;
        unset($payments[$sid]);
        $rows[] = array(
            'staffId' => $sid,
            'name' => (string)$s['staff_name'],
            'displayName' => display_name($s['staff_name'], isset($s['nickname']) ? $s['nickname'] : ''),
            'position' => normalize_position(isset($s['position']) ? $s['position'] : ''),
            'dormDays' => (int)$s['dorm_days'],
            'amount' => (float)$s['amount'],
            'payment' => $p ? dorm_payment_out($p) : null
        );
    }
    /* 已退出住宿但仍有支付记录的历史员工也一并展示 */
    foreach ($payments as $p) {
        $rows[] = array(
            'staffId' => (string)$p['staff_id'],
            'name' => (string)$p['staff_name'],
            'displayName' => (string)$p['staff_name'],
            'position' => '',
            'dormDays' => 0,
            'amount' => (float)$p['amount'],
            'payment' => dorm_payment_out($p)
        );
    }

    $order = array('' => 0, 'rejected' => 1, 'pending' => 2, 'confirmed' => 3);
    usort($rows, function ($a, $b) use ($order) {
        $sa = $a['payment'] ? $a['payment']['status'] : '';
        $sb = $b['payment'] ? $b['payment']['status'] : '';
        $oa = isset($order[$sa]) ? $order[$sa] : 9;
        $ob = isset($order[$sb]) ? $order[$sb] : 9;
        if ($oa !== $ob) return $oa - $ob;
        return strcmp($a['name'], $b['name']);
    });

    return array(
        'bill' => dorm_bill_out($bill),
        'stats' => dorm_payment_stats($id),
        'rows' => $rows
    );
}

/* 管理端：确认收款 / 驳回支付记录 */
function api_dorm_admin_confirm($in)
{
    $acc = require_super();
    $paymentId = in_str($in, 'paymentId', 40);
    $action = in_str($in, 'action', 12);
    $st = db()->prepare('SELECT * FROM dorm_payments WHERE id = ? LIMIT 1');
    $st->execute(array($paymentId));
    $p = $st->fetch();
    if (!$p) throw new ApiException('支付记录不存在', 'NOT_FOUND', 404);

    $now = now_dt();
    if ($action === 'confirm') {
        $up = db()->prepare("UPDATE dorm_payments SET status = 'confirmed', review_note = '', confirmed_by = ?, confirmed_at = ?, updated_at = ? WHERE id = ?");
        $up->execute(array($acc['name'], $now, $now, $paymentId));
        push_message($p['staff_id'], 'system', '宿舍水电已确认收款', $p['month'] . ' 水电费 ' . number_format((float)$p['amount'], 2, '.', '') . ' 元已确认，感谢配合。', 'dorm.html', $p['bill_id']);
        audit_log('确认宿舍水电收款', $p['staff_name'], $p['month'] . ' ' . $p['amount'] . ' 元');
    } else {
        $note = in_str($in, 'reviewNote', 200);
        if ($note === '') $note = '请重新核对后提交';
        $up = db()->prepare("UPDATE dorm_payments SET status = 'rejected', review_note = ?, confirmed_by = ?, confirmed_at = ?, updated_at = ? WHERE id = ?");
        $up->execute(array($note, $acc['name'], $now, $now, $paymentId));
        push_message($p['staff_id'], 'system', '宿舍水电支付被驳回', $p['month'] . ' 水电费支付记录未通过：' . $note, 'dorm.html', $p['bill_id']);
        audit_log('驳回宿舍水电支付', $p['staff_name'], $note);
    }

    $q = db()->prepare('SELECT * FROM dorm_payments WHERE id = ? LIMIT 1');
    $q->execute(array($paymentId));
    return array('payment' => dorm_payment_out($q->fetch()));
}
