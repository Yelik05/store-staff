<?php
/* 涨薪申请：员工提交与查看进度，店长（超级管理员）审批 */

function raise_out($r)
{
    return array(
        'id' => (string)$r['id'],
        'staffId' => (string)$r['staff_id'],
        'staffName' => (string)$r['staff_name'],
        'post' => (string)$r['post'],
        'advanced' => (string)$r['advanced'],
        'postCertKey' => isset($r['post_cert_key']) ? (string)$r['post_cert_key'] : '',
        'advancedCertKey' => isset($r['advanced_cert_key']) ? (string)$r['advanced_cert_key'] : '',
        'note' => (string)$r['note'],
        'status' => (string)$r['status'],
        'reviewer' => (string)$r['reviewer'],
        'reviewNote' => (string)$r['review_note'],
        'reviewedAt' => iso($r['reviewed_at']),
        'createdAt' => iso($r['created_at'])
    );
}

/* 列表：员工只看自己的；超管可看全部，并可按状态筛选 */
function api_raise_list($in)
{
    $acc = require_login();
    $isSuper = $acc['role'] === 'superadmin';
    if ($isSuper) {
        $status = in_str($in, 'status', 16);
        $sql = 'SELECT * FROM raise_requests';
        $params = array();
        if (in_array($status, array('pending', 'approved', 'rejected'), true)) {
            $sql .= ' WHERE status = ?';
            $params[] = $status;
        }
        $sql .= " ORDER BY FIELD(status, 'pending', 'approved', 'rejected'), created_at DESC LIMIT 200";
        $st = db()->prepare($sql);
        $st->execute($params);
    } else {
        $st = db()->prepare('SELECT * FROM raise_requests WHERE staff_id = ? ORDER BY created_at DESC LIMIT 50');
        $st->execute(array($acc['staff_id']));
    }
    $list = array();
    foreach ($st->fetchAll() as $r) $list[] = raise_out($r);
    return array('isSuper' => $isSuper, 'list' => $list);
}

/* 提交申请：岗位鉴定必选并上传岗位证书；进阶鉴定可选，选了就必须上传对应证书 */
function api_raise_submit($in)
{
    $acc = require_login();
    if ($acc['role'] === 'superadmin') throw new ApiException('店长账号仅审批涨薪申请，不提交申请', 'FORBIDDEN_SUPER', 403);
    $posts = cert_post_options();
    $advanceds = cert_advanced_options();
    $post = in_str($in, 'post', 20);
    $advanced = in_str($in, 'advanced', 20);
    $note = isset($in['note']) && !is_array($in['note']) ? str_limit(trim((string)$in['note']), 500) : '';
    if (!in_array($post, $posts, true)) throw new ApiException('请选择岗位鉴定方向');
    if ($advanced !== '' && !in_array($advanced, $advanceds, true)) throw new ApiException('进阶鉴定方向无效');

    $postCert = cert_key_valid(isset($in['postCert']) ? $in['postCert'] : '');
    if ($postCert === '') throw new ApiException('请上传岗位证书图片');
    $advancedCert = '';
    if ($advanced !== '') {
        $advancedCert = cert_key_valid(isset($in['advancedCert']) ? $in['advancedCert'] : '');
        if ($advancedCert === '') throw new ApiException('请上传进阶证书图片');
    }

    $chk = db()->prepare("SELECT id FROM raise_requests WHERE staff_id = ? AND status = 'pending' LIMIT 1");
    $chk->execute(array($acc['staff_id']));
    if ($chk->fetch()) throw new ApiException('你已有待审批的申请，请等待审批结果');

    $now = now_dt();
    $id = 'RS' . date('YmdHis') . substr(md5($acc['staff_id'] . $now . mt_rand()), 0, 6);
    $ins = db()->prepare('INSERT INTO raise_requests (id, staff_id, staff_name, post, advanced, post_cert_key, advanced_cert_key, note, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    $ins->execute(array($id, (string)$acc['staff_id'], (string)$acc['name'], $post, $advanced, $postCert, $advancedCert, $note, 'pending', $now, $now));

    /* 证书同步进入员工证书库，员工端个人主页公开展示（未迁移证书表时不阻断申请） */
    try {
        cert_upsert((string)$acc['staff_id'], 'post', $post, $postCert, 'raise', (string)$acc['name']);
        if ($advanced !== '') {
            cert_upsert((string)$acc['staff_id'], 'advanced', $advanced, $advancedCert, 'raise', (string)$acc['name']);
        }
    } catch (Exception $e) {
    }

    audit_log('涨薪申请提交', (string)$acc['name'], $post . ($advanced !== '' ? ' / ' . $advanced : ''));

    $st = db()->prepare('SELECT * FROM raise_requests WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $row = $st->fetch();
    return array('record' => $row ? raise_out($row) : null);
}

/* 审批：通过 / 驳回 */
function api_raise_review($in)
{
    $acc = require_super();
    $id = in_str($in, 'id', 32);
    $status = in_str($in, 'status', 16);
    if ($id === '') throw new ApiException('申请不存在');
    if (!in_array($status, array('approved', 'rejected'), true)) throw new ApiException('审批结果无效');
    $note = isset($in['reviewNote']) && !is_array($in['reviewNote']) ? str_limit(trim((string)$in['reviewNote']), 200) : '';

    $st = db()->prepare('SELECT * FROM raise_requests WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $row = $st->fetch();
    if (!$row) throw new ApiException('申请不存在或已被删除', 'NOT_FOUND', 404);
    if ((string)$row['status'] !== 'pending') throw new ApiException('该申请已审批，无需重复操作');

    $now = now_dt();
    $upd = db()->prepare('UPDATE raise_requests SET status = ?, reviewer = ?, review_note = ?, reviewed_at = ?, updated_at = ? WHERE id = ?');
    $upd->execute(array($status, (string)$acc['name'], $note, $now, $now, $id));

    audit_log($status === 'approved' ? '涨薪申请通过' : '涨薪申请驳回', (string)$row['staff_name'], $row['post'] . ($row['advanced'] !== '' ? ' / ' . $row['advanced'] : ''));

    $st2 = db()->prepare('SELECT * FROM raise_requests WHERE id = ? LIMIT 1');
    $st2->execute(array($id));
    $row2 = $st2->fetch();
    return array('record' => $row2 ? raise_out($row2) : null);
}
