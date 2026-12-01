<?php
/* certificate_actions.php — 员工证书：岗位证书 / 进阶证书 / 其他 */

function cert_post_options()
{
    return array('炸鸡站', '煎制站', '汉堡站', '服务站', '通岗');
}

function cert_advanced_options()
{
    return array('训练三步骤', '解冻腌制技能', '顾客服务技能', '值班管理');
}

function cert_category_label($category)
{
    if ($category === 'post') return '岗位证书';
    if ($category === 'advanced') return '进阶证书';
    return '其他';
}

function cert_out($r)
{
    return array(
        'id' => (string)$r['id'],
        'staffId' => (string)$r['staff_id'],
        'category' => (string)$r['category'],
        'categoryLabel' => cert_category_label((string)$r['category']),
        'name' => (string)$r['name'],
        'certKey' => (string)$r['cert_key'],
        'source' => (string)$r['source'],
        'createdBy' => (string)$r['created_by'],
        'createdAt' => iso($r['created_at']),
        'updatedAt' => iso($r['updated_at'])
    );
}

function next_certificate_id()
{
    $max = 0;
    foreach (db()->query('SELECT id FROM staff_certificates')->fetchAll(PDO::FETCH_COLUMN) as $id) {
        if (preg_match('/^C(\d+)$/', (string)$id, $m)) $max = max($max, (int)$m[1]);
    }
    return 'C' . str_pad((string)($max + 1), 4, '0', STR_PAD_LEFT);
}

/* 校验图片附件：必须为已上传的 JPG/PNG/WEBP 文件，返回规范后的 key */
function cert_key_valid($key)
{
    $key = trim((string)$key);
    if ($key === '' || strpos($key, '..') !== false) return '';
    if (!preg_match('/\.(jpe?g|png|webp)$/i', $key)) return '';
    $st = db()->prepare('SELECT 1 FROM files WHERE file_key = ?');
    $st->execute(array($key));
    return $st->fetchColumn() ? $key : '';
}

/* 新增或更新（同一员工 + 类别 + 名称视为同一本证书） */
function cert_upsert($staffId, $category, $name, $certKey, $source, $by)
{
    $now = now_dt();
    $st = db()->prepare('SELECT * FROM staff_certificates WHERE staff_id = ? AND category = ? AND name = ? LIMIT 1');
    $st->execute(array($staffId, $category, $name));
    $row = $st->fetch();
    if ($row) {
        $upd = db()->prepare('UPDATE staff_certificates SET cert_key = ?, source = ?, created_by = ?, updated_at = ? WHERE id = ?');
        $upd->execute(array($certKey, $source, $by, $now, $row['id']));
        return (string)$row['id'];
    }
    $id = next_certificate_id();
    $ins = db()->prepare('INSERT INTO staff_certificates (id, staff_id, category, name, cert_key, source, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)');
    $ins->execute(array($id, $staffId, $category, $name, $certKey, $source, $by, $now, $now));
    return $id;
}

/* 员工端 / 管理端：查看某位员工的全部证书 */
function api_cert_list($in)
{
    require_login();
    $staffId = in_str($in, 'staffId', 40);
    if ($staffId === '') throw new ApiException('请选择员工');
    $st = db()->prepare("SELECT * FROM staff_certificates WHERE staff_id = ? ORDER BY FIELD(category,'post','advanced','other'), created_at ASC");
    $st->execute(array($staffId));
    $list = array();
    foreach ($st->fetchAll() as $r) $list[] = cert_out($r);
    return array('list' => $list);
}

/* 后台新增 / 编辑证书 */
function api_cert_save($in)
{
    $acc = require_super();
    $staffId = in_str($in, 'staffId', 40);
    $staff = staff_by_id($staffId);
    if (!$staff) throw new ApiException('员工档案不存在', 'NOT_FOUND', 404);

    $id = in_str($in, 'id', 40);
    $category = in_str($in, 'category', 16);
    if (!in_array($category, array('post', 'advanced', 'other'), true)) throw new ApiException('证书类别无效');
    $name = in_str($in, 'name', 40);
    if ($name === '') throw new ApiException('请填写证书名称');
    if ($category === 'post' && !in_array($name, cert_post_options(), true)) throw new ApiException('岗位证书名称无效');
    if ($category === 'advanced' && !in_array($name, cert_advanced_options(), true)) throw new ApiException('进阶证书名称无效');

    $certKey = trim((string)(isset($in['certKey']) ? $in['certKey'] : ''));
    if ($certKey !== '') {
        $certKey = cert_key_valid($certKey);
        if ($certKey === '') throw new ApiException('证书图片不合法，请重新上传');
    }

    $now = now_dt();
    if ($id !== '') {
        $st = db()->prepare('SELECT * FROM staff_certificates WHERE id = ? LIMIT 1');
        $st->execute(array($id));
        $row = $st->fetch();
        if (!$row) throw new ApiException('证书不存在或已被删除', 'NOT_FOUND', 404);
        if ($certKey === '') $certKey = (string)$row['cert_key'];
        if ($certKey === '') throw new ApiException('请上传证书图片');
        $upd = db()->prepare('UPDATE staff_certificates SET category = ?, name = ?, cert_key = ?, updated_at = ? WHERE id = ?');
        $upd->execute(array($category, $name, $certKey, $now, $id));
        audit_log('编辑员工证书', (string)$staff['name'], cert_category_label($category) . ' ' . $name);
    } else {
        if ($certKey === '') throw new ApiException('请上传证书图片');
        $id = cert_upsert($staffId, $category, $name, $certKey, 'admin', (string)$acc['name']);
        audit_log('新增员工证书', (string)$staff['name'], cert_category_label($category) . ' ' . $name);
    }

    $st = db()->prepare('SELECT * FROM staff_certificates WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $row = $st->fetch();
    return array('record' => $row ? cert_out($row) : null);
}

/* 后台删除证书 */
function api_cert_delete($in)
{
    $acc = require_super();
    $id = in_str($in, 'id', 40);
    if ($id === '') throw new ApiException('证书不存在');
    $st = db()->prepare('SELECT c.*, s.name AS staff_name FROM staff_certificates c LEFT JOIN staff s ON s.id = c.staff_id WHERE c.id = ? LIMIT 1');
    $st->execute(array($id));
    $row = $st->fetch();
    if (!$row) throw new ApiException('证书不存在或已被删除', 'NOT_FOUND', 404);
    $del = db()->prepare('DELETE FROM staff_certificates WHERE id = ?');
    $del->execute(array($id));
    audit_log('删除员工证书', (string)$row['staff_name'], cert_category_label((string)$row['category']) . ' ' . (string)$row['name']);
    return array('ok' => true);
}

/* 统计：证书数量 + 未获得任何证书的在职员工（不含超管） */
function cert_summary_data()
{
    $out = array(
        'total' => 0, 'post' => 0, 'advanced' => 0, 'other' => 0,
        'staffTotal' => 0, 'staffWith' => 0, 'missing' => array()
    );
    try {
        $st = db()->query('SELECT category, COUNT(*) AS c FROM staff_certificates GROUP BY category');
        foreach ($st->fetchAll() as $r) {
            $c = (int)$r['c'];
            $out['total'] += $c;
            if (isset($out[$r['category']])) $out[$r['category']] += $c;
        }
        $rows = db()->query("SELECT s.id, s.name, s.position FROM staff s
            WHERE s.status = 'active'
              AND s.id NOT IN (SELECT staff_id FROM accounts WHERE role = 'superadmin')
            ORDER BY FIELD(s.position, '店长', '店助', '值班经理', '店员'), s.name ASC")->fetchAll();
        $have = array();
        foreach (db()->query('SELECT DISTINCT staff_id FROM staff_certificates')->fetchAll(PDO::FETCH_COLUMN) as $sid) {
            $have[(string)$sid] = true;
        }
        $out['staffTotal'] = count($rows);
        foreach ($rows as $r) {
            if (isset($have[(string)$r['id']])) {
                $out['staffWith']++;
            } else {
                $out['missing'][] = array(
                    'id' => (string)$r['id'],
                    'name' => (string)$r['name'],
                    'position' => normalize_position((string)$r['position'])
                );
            }
        }
    } catch (Exception $e) {
        /* 未执行迁移时不影响工作台其他数据 */
    }
    return $out;
}

function api_cert_summary($in)
{
    require_admin();
    return cert_summary_data();
}
