<?php
/* 食安巡检：模板 → 巡检单 → 结果明细 → 机会点整改
 * 数据来源：lib/inspection_seed.json（食安巡检表-250801，7 区域 / 53 分组 / 151 项）
 */

function inspection_seed_data()
{
    static $data = null;
    if ($data === null) {
        $raw = @file_get_contents(__DIR__ . '/inspection_seed.json');
        $data = $raw ? json_decode($raw, true) : null;
        if (!is_array($data) || !isset($data['template']) || !isset($data['zones'])) {
            $data = array('template' => array(), 'zones' => array());
        }
    }
    return $data;
}

function inspection_cycle_options()
{
    return array('日常巡检', '周巡检', '月巡检', '专项巡检');
}

/* 首次访问时把模板写入数据库（幂等） */
function inspection_ensure_seed()
{
    static $done = false;
    if ($done) return;
    $done = true;

    $seed = inspection_seed_data();
    if (empty($seed['template']) || empty($seed['zones'])) return;
    $tpl = $seed['template'];

    $st = db()->prepare('SELECT COUNT(*) FROM inspection_items WHERE template_id = ?');
    $st->execute(array($tpl['id']));
    if ((int)$st->fetchColumn() > 0) return;

    $now = now_dt();
    try {
        db()->beginTransaction();
        $ins = db()->prepare('INSERT IGNORE INTO inspection_templates (id, name, standard, version, total_items, enabled, created_by, created_at, updated_at) VALUES (?,?,?,?,?,1,?,?,?)');
        $ins->execute(array($tpl['id'], $tpl['name'], $tpl['standard'], $tpl['version'], 0, 'system', $now, $now));

        $insSec = db()->prepare('INSERT IGNORE INTO inspection_sections (id, template_id, parent_id, name, sort_order, created_at) VALUES (?,?,?,?,?,?)');
        $insRef = db()->prepare('INSERT IGNORE INTO inspection_audit_refs (code, category, title, standard, enabled, created_at) VALUES (?,?,?,?,1,?)');
        $insItem = db()->prepare('INSERT IGNORE INTO inspection_items (id, template_id, section_id, content, result_type, photo_required_on_fail, sort_order, enabled, created_at, updated_at) VALUES (?,?,?,?,?,1,?,1,?,?)');
        $insLink = db()->prepare('INSERT IGNORE INTO inspection_item_refs (item_id, ref_code) VALUES (?,?)');

        $total = 0;
        foreach ($seed['zones'] as $zi => $zone) {
            $insSec->execute(array($zone['id'], $tpl['id'], null, $zone['name'], $zi + 1, $now));
            foreach ($zone['sections'] as $si => $sec) {
                $insSec->execute(array($sec['id'], $tpl['id'], $zone['id'], $sec['name'], ($zi + 1) * 100 + $si + 1, $now));
                $refCodes = array();
                foreach ($sec['refs'] as $ref) {
                    $parts = explode('-', $ref['code'], 2);
                    $category = isset($parts[0]) ? $parts[0] : $ref['code'];
                    $insRef->execute(array($ref['code'], $category, $ref['title'], $tpl['standard'], $now));
                    $refCodes[] = $ref['code'];
                }
                foreach ($sec['items'] as $ii => $text) {
                    $itemId = $sec['id'] . '_' . str_pad((string)($ii + 1), 2, '0', STR_PAD_LEFT);
                    $insItem->execute(array($itemId, $tpl['id'], $sec['id'], $text, 'pass_fail_na', $ii + 1, $now, $now));
                    foreach ($refCodes as $code) $insLink->execute(array($itemId, $code));
                    $total++;
                }
            }
        }
        db()->prepare('UPDATE inspection_templates SET total_items = ? WHERE id = ?')->execute(array($total, $tpl['id']));
        db()->commit();
    } catch (Exception $e) {
        if (db()->inTransaction()) db()->rollBack();
        error_log('inspection_ensure_seed failed: ' . $e->getMessage());
    }
}

/* 发起巡检 / 发起整改：仅店助、店长（及超管） */
function inspection_can_manage($acc)
{
    if (!$acc) return false;
    if (isset($acc['role']) && $acc['role'] === 'superadmin') return true;
    $staff = staff_by_id($acc['staff_id']);
    if (!$staff) return false;
    return in_array(normalize_position($staff['position']), array('店长', '店助'), true);
}

function inspection_template()
{
    $seed = inspection_seed_data();
    return isset($seed['template']) ? $seed['template'] : array('id' => '', 'name' => '', 'version' => '', 'standard' => '');
}

function inspection_zones($selectedIds = null)
{
    $seed = inspection_seed_data();
    $selected = is_array($selectedIds) ? array_flip($selectedIds) : null;
    $out = array();
    foreach ((isset($seed['zones']) ? $seed['zones'] : array()) as $zone) {
        if ($selected !== null && !isset($selected[$zone['id']])) continue;
        $sections = array();
        $count = 0;
        foreach ($zone['sections'] as $sec) {
            $count += count($sec['items']);
            $sections[] = array(
                'id' => $sec['id'],
                'name' => $sec['name'],
                'refs' => $sec['refs'],
                'items' => $sec['items']
            );
        }
        $out[] = array('id' => $zone['id'], 'name' => $zone['name'], 'itemCount' => $count, 'sections' => $sections);
    }
    return $out;
}

function inspection_counts($recordId)
{
    $st = db()->prepare('SELECT result, COUNT(*) AS c FROM inspection_results WHERE record_id = ? GROUP BY result');
    $st->execute(array($recordId));
    $c = array('pass' => 0, 'fail' => 0, 'na' => 0, 'pending' => 0);
    foreach ($st->fetchAll() as $r) {
        $k = (string)$r['result'];
        if (!isset($c[$k])) $c[$k] = 0;
        $c[$k] = (int)$r['c'];
    }
    $total = $c['pass'] + $c['fail'] + $c['na'] + $c['pending'];
    $denom = $c['pass'] + $c['fail'];
    $score = $denom > 0 ? round($c['pass'] * 100 / $denom, 1) : 0;
    return array(
        'total' => $total, 'pass' => $c['pass'], 'fail' => $c['fail'],
        'na' => $c['na'], 'pending' => $c['pending'], 'score' => $score
    );
}

function inspection_record_out($r, $acc, $issuePending = 0)
{
    $status = (string)$r['status'];
    $canRevoke = in_array($status, array('submitted', 'rectifying', 'completed'), true)
        && (((string)$r['created_by'] === (string)$acc['id']) || inspection_can_manage($acc));
    return array(
        'id' => (string)$r['id'],
        'templateId' => (string)$r['template_id'],
        'templateVersion' => (string)(isset($r['template_version']) ? $r['template_version'] : ''),
        'date' => substr((string)$r['inspect_date'], 0, 10),
        'cycle' => (string)(isset($r['cycle']) ? $r['cycle'] : ''),
        'inspectorId' => (string)(isset($r['inspector_id']) ? $r['inspector_id'] : ''),
        'inspector' => (string)$r['inspector_name'],
        'status' => (string)$r['status'],
        'rectificationStatus' => (string)$r['rectification_status'],
        'total' => (int)$r['total_items'],
        'pass' => (int)$r['pass_count'],
        'fail' => (int)$r['fail_count'],
        'na' => (int)$r['na_count'],
        'pending' => max(0, (int)$r['total_items'] - (int)$r['pass_count'] - (int)$r['fail_count'] - (int)$r['na_count']),
        'score' => (float)$r['score'],
        'summary' => (string)$r['summary'],
        'pendingIssues' => (int)$issuePending,
        'canEdit' => ($status === 'draft') && (((string)$r['created_by'] === (string)$acc['id']) || inspection_can_manage($acc)),
        'canRevoke' => $canRevoke,
        'createdAt' => iso($r['created_at']),
        'submittedAt' => iso($r['submitted_at']),
        'completedAt' => iso($r['completed_at'])
    );
}

function api_food_safety_inspection_config($in)
{
    $acc = require_login();
    inspection_ensure_seed();
    $tpl = inspection_template();
    return array(
        'template' => array(
            'id' => $tpl['id'], 'name' => $tpl['name'],
            'version' => $tpl['version'], 'standard' => $tpl['standard']
        ),
        'zones' => inspection_zones(),
        'cycleOptions' => inspection_cycle_options(),
        'canManage' => inspection_can_manage($acc)
    );
}

function api_food_safety_inspection_list($in)
{
    $acc = require_login();
    inspection_ensure_seed();
    $month = in_str($in, 'month', 7);
    if ($month !== '' && preg_match('~^\d{4}-\d{2}$~', $month)) {
        $st = db()->prepare('SELECT * FROM inspection_records WHERE DATE_FORMAT(inspect_date, "%Y-%m") = ? ORDER BY inspect_date DESC, created_at DESC LIMIT 100');
        $st->execute(array($month));
    } else {
        $st = db()->query('SELECT * FROM inspection_records ORDER BY inspect_date DESC, created_at DESC LIMIT 100');
    }
    $rows = $st->fetchAll();
    $issueMap = array();
    if ($rows) {
        $ids = array_map(function ($x) { return $x['id']; }, $rows);
        $ph = implode(',', array_fill(0, count($ids), '?'));
        $q = db()->prepare("SELECT record_id, COUNT(*) AS c FROM inspection_issues WHERE status IN ('pending','rectifying') AND record_id IN ($ph) GROUP BY record_id");
        $q->execute($ids);
        foreach ($q->fetchAll() as $x) $issueMap[$x['record_id']] = (int)$x['c'];
    }
    $list = array();
    foreach ($rows as $r) $list[] = inspection_record_out($r, $acc, isset($issueMap[$r['id']]) ? $issueMap[$r['id']] : 0);
    return array('list' => $list, 'canManage' => inspection_can_manage($acc));
}

function api_food_safety_inspection_create($in)
{
    $acc = require_login();
    if (!inspection_can_manage($acc)) throw new ApiException('仅店助、店长可发起巡检', 'FORBIDDEN', 403);
    inspection_ensure_seed();

    $date = in_str($in, 'date', 10);
    if (!preg_match('~^\d{4}-\d{2}-\d{2}$~', $date)) throw new ApiException('请选择有效的巡检日期');
    $cycle = in_str($in, 'cycle', 20);
    if (!in_array($cycle, inspection_cycle_options(), true)) $cycle = '日常巡检';
    $zoneIds = (isset($in['zoneIds']) && is_array($in['zoneIds'])) ? array_values(array_unique(array_map('strval', $in['zoneIds']))) : array();
    if (!$zoneIds) throw new ApiException('请至少选择一个巡检区域');

    $zones = inspection_zones($zoneIds);
    if (!$zones) throw new ApiException('所选巡检区域无效');
    $total = 0;
    foreach ($zones as $z) $total += $z['itemCount'];
    if ($total <= 0) throw new ApiException('所选区域没有检查项');

    $tpl = inspection_template();
    $staff = staff_by_id($acc['staff_id']);
    $staffId = $staff ? (string)$staff['id'] : (string)$acc['staff_id'];
    $inspector = $staff ? display_name($staff['name'], isset($staff['nickname']) ? $staff['nickname'] : '') : (string)$acc['name'];
    $now = now_dt();
    $id = 'INSP' . date('YmdHis') . substr(md5($date . $zoneIds[0] . $acc['id'] . mt_rand()), 0, 4);

    try {
        db()->beginTransaction();
        $ins = db()->prepare('INSERT INTO inspection_records (id, template_id, template_version, store_code, inspect_date, cycle, inspector_id, inspector_name, status, rectification_status, total_items, pass_count, fail_count, na_count, score, summary, zones_json, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,0,0,0,0,?,?,?,?,?)');
        $store = store_info();
        $ins->execute(array($id, $tpl['id'], $tpl['version'], $store['code'], $date, $cycle, $staffId, $inspector, 'draft', 'pending', $total, '', json_encode($zoneIds), (string)$acc['id'], $now, $now));

        $insRes = db()->prepare('INSERT INTO inspection_results (record_id, item_id, section_id, result, remark, photos_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)');
        foreach ($zones as $z) {
            foreach ($z['sections'] as $sec) {
                foreach ($sec['items'] as $ii => $text) {
                    $itemId = $sec['id'] . '_' . str_pad((string)($ii + 1), 2, '0', STR_PAD_LEFT);
                    $insRes->execute(array($id, $itemId, $sec['id'], 'pending', '', '[]', $now, $now));
                }
            }
        }
        db()->commit();
    } catch (Exception $e) {
        if (db()->inTransaction()) db()->rollBack();
        throw new ApiException('巡检单创建失败：' . $e->getMessage(), 'SERVER_ERROR', 500);
    }

    audit_log('发起食安巡检', $inspector, $date . ' ' . $cycle . ' ' . $total . ' 项');
    return api_food_safety_inspection_get(array('id' => $id));
}

function api_food_safety_inspection_get($in)
{
    $acc = require_login();
    inspection_ensure_seed();
    $id = in_str($in, 'id', 40);
    $st = db()->prepare('SELECT * FROM inspection_records WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $rec = $st->fetch();
    if (!$rec) throw new ApiException('巡检单不存在或已被删除', 'NOT_FOUND', 404);

    $zoneIds = json_field($rec['zones_json'], array());
    $zones = inspection_zones(is_array($zoneIds) ? $zoneIds : array());

    $st = db()->prepare('SELECT * FROM inspection_results WHERE record_id = ?');
    $st->execute(array($id));
    $resultMap = array();
    foreach ($st->fetchAll() as $r) {
        $resultMap[(string)$r['item_id']] = array(
            'result' => (string)$r['result'],
            'remark' => (string)$r['remark'],
            'photos' => array_values(json_field($r['photos_json'], array())),
            'signedBy' => (string)$r['signed_by'],
            'signedAt' => iso($r['signed_at'])
        );
    }
    foreach ($zones as &$z) {
        foreach ($z['sections'] as &$sec) {
            $items = array();
            foreach ($sec['items'] as $ii => $text) {
                $itemId = $sec['id'] . '_' . str_pad((string)($ii + 1), 2, '0', STR_PAD_LEFT);
                $res = isset($resultMap[$itemId]) ? $resultMap[$itemId] : array('result' => 'pending', 'remark' => '', 'photos' => array(), 'signedBy' => '', 'signedAt' => '');
                $items[] = array('id' => $itemId, 'content' => $text, 'result' => $res['result'], 'remark' => $res['remark'], 'photos' => $res['photos'], 'signedBy' => $res['signedBy'], 'signedAt' => $res['signedAt']);
            }
            $sec['items'] = $items;
        }
        unset($sec);
    }
    unset($z);

    $st = db()->prepare("SELECT i.*, it.content, sec.name AS section_name, parent.name AS zone_name
        FROM inspection_issues i
        LEFT JOIN inspection_items it ON it.id = i.item_id
        LEFT JOIN inspection_sections sec ON sec.id = it.section_id
        LEFT JOIN inspection_sections parent ON parent.id = sec.parent_id
        WHERE i.record_id = ? ORDER BY i.status ASC, i.created_at ASC");
    $st->execute(array($id));
    $issues = array();
    foreach ($st->fetchAll() as $r) {
        $issues[] = array(
            'id' => (string)$r['id'],
            'itemId' => (string)$r['item_id'],
            'sectionName' => (string)$r['section_name'],
            'zoneName' => (string)$r['zone_name'],
            'content' => (string)$r['content'],
            'description' => (string)$r['description'],
            'reason' => (string)$r['reason'],
            'action' => (string)$r['action'],
            'beforePhotos' => array_values(json_field($r['before_photos_json'], array())),
            'afterPhotos' => array_values(json_field($r['after_photos_json'], array())),
            'assigneeId' => (string)$r['assignee_id'],
            'assigneeName' => (string)$r['assignee_name'],
            'dueDate' => (string)$r['due_date'],
            'status' => (string)$r['status'],
            'signature' => (string)$r['signature'],
            'rectifiedAt' => iso($r['rectified_at']),
            'signedAt' => iso($r['signed_at'])
        );
    }

    $counts = inspection_counts($id);
    $record = inspection_record_out($rec, $acc, count(array_filter($issues, function ($x) { return $x['status'] === 'pending' || $x['status'] === 'rectifying'; })));
    $record['pass'] = $counts['pass'];
    $record['fail'] = $counts['fail'];
    $record['na'] = $counts['na'];
    $record['pending'] = $counts['pending'];
    $record['score'] = $counts['score'];

    return array(
        'record' => $record,
        'zones' => $zones,
        'issues' => $issues,
        'stats' => inspection_stats($zones, $resultMap),
        'canManage' => inspection_can_manage($acc)
    );
}

/* 统计分类：按区域、按关联稽核项类别、按判定结果 */
function inspection_stats($zones, $resultMap)
{
    $byZone = array();
    $byCategory = array();
    $byResult = array('pass' => 0, 'fail' => 0, 'na' => 0, 'pending' => 0);
    foreach ($zones as $z) {
        $zc = array('zoneId' => $z['id'], 'zoneName' => $z['name'], 'total' => 0, 'pass' => 0, 'fail' => 0, 'na' => 0, 'pending' => 0);
        foreach ($z['sections'] as $sec) {
            $refs = isset($sec['refs']) ? $sec['refs'] : array();
            foreach ($sec['items'] as $ii => $text) {
                $itemId = $sec['id'] . '_' . str_pad((string)($ii + 1), 2, '0', STR_PAD_LEFT);
                $res = isset($resultMap[$itemId]) ? $resultMap[$itemId]['result'] : 'pending';
                if (!isset($byResult[$res])) $byResult[$res] = 0;
                $byResult[$res]++;
                $zc['total']++;
                $zc[$res] = isset($zc[$res]) ? $zc[$res] + 1 : 1;
                if (!$refs) {
                    $byCategory['未分类']['total'] = (isset($byCategory['未分类']['total']) ? $byCategory['未分类']['total'] : 0) + 1;
                    $byCategory['未分类'][$res] = (isset($byCategory['未分类'][$res]) ? $byCategory['未分类'][$res] : 0) + 1;
                } else {
                    foreach ($refs as $ref) {
                        $parts = explode('-', $ref['code'], 2);
                        $cat = isset($parts[0]) ? $parts[0] : $ref['code'];
                        if (!isset($byCategory[$cat])) $byCategory[$cat] = array('total' => 0, 'pass' => 0, 'fail' => 0, 'na' => 0, 'pending' => 0);
                        $byCategory[$cat]['total']++;
                        $byCategory[$cat][$res] = (isset($byCategory[$cat][$res]) ? $byCategory[$cat][$res] : 0) + 1;
                    }
                }
            }
        }
        $denom = $zc['pass'] + $zc['fail'];
        $zc['score'] = $denom > 0 ? round($zc['pass'] * 100 / $denom, 1) : 0;
        $byZone[] = $zc;
    }
    $cats = array();
    foreach ($byCategory as $name => $c) {
        $denom = $c['pass'] + $c['fail'];
        $c['category'] = $name;
        $c['score'] = $denom > 0 ? round($c['pass'] * 100 / $denom, 1) : 0;
        $cats[] = $c;
    }
    usort($cats, function ($a, $b) { return $b['total'] - $a['total']; });
    return array('byZone' => $byZone, 'byCategory' => $cats, 'byResult' => $byResult);
}

function api_food_safety_inspection_save_result($in)
{
    $acc = require_login();
    inspection_ensure_seed();
    $id = in_str($in, 'recordId', 40);
    $itemId = in_str($in, 'itemId', 32);
    $result = in_str($in, 'result', 10);
    if (!in_array($result, array('pass', 'fail', 'na'), true)) throw new ApiException('请选择有效的判定结果');

    $st = db()->prepare('SELECT * FROM inspection_records WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $rec = $st->fetch();
    if (!$rec) throw new ApiException('巡检单不存在', 'NOT_FOUND', 404);
    if ((string)$rec['status'] !== 'draft') throw new ApiException('巡检单已提交，不能再修改');
    if ((string)$rec['created_by'] !== (string)$acc['id'] && !inspection_can_manage($acc)) {
        throw new ApiException('无权修改该巡检单', 'FORBIDDEN', 403);
    }

    $st = db()->prepare('SELECT * FROM inspection_results WHERE record_id = ? AND item_id = ? LIMIT 1');
    $st->execute(array($id, $itemId));
    $row = $st->fetch();
    if (!$row) throw new ApiException('检查项不属于该巡检单');

    $remark = in_str($in, 'remark', 500);
    $photos = (isset($in['photos']) && is_array($in['photos'])) ? array_slice(array_values(array_filter(array_map('strval', $in['photos']))), 0, 9) : array();
    $now = now_dt();
    $upd = db()->prepare('UPDATE inspection_results SET result = ?, remark = ?, photos_json = ?, updated_at = ? WHERE id = ?');
    $upd->execute(array($result, $remark, json_encode($photos), $now, $row['id']));

    if ($result === 'fail') {
        inspection_upsert_issue($rec, $row, $remark, $photos, $acc, $now);
    } else {
        db()->prepare("DELETE FROM inspection_issues WHERE result_id = ? AND status IN ('pending','rectifying')")->execute(array($row['id']));
    }

    $counts = inspection_counts($id);
    $upd = db()->prepare('UPDATE inspection_records SET pass_count = ?, fail_count = ?, na_count = ?, score = ?, updated_at = ? WHERE id = ?');
    $upd->execute(array($counts['pass'], $counts['fail'], $counts['na'], $counts['score'], $now, $id));

    return array(
        'itemId' => $itemId,
        'result' => $result,
        'counts' => $counts
    );
}

function inspection_upsert_issue($rec, $resultRow, $remark, $photos, $acc, $now)
{
    $st = db()->prepare('SELECT id FROM inspection_issues WHERE result_id = ? LIMIT 1');
    $st->execute(array($resultRow['id']));
    $exist = $st->fetch();
    $desc = $remark !== '' ? $remark : '';
    if ($desc === '') {
        $st = db()->prepare('SELECT content FROM inspection_items WHERE id = ? LIMIT 1');
        $st->execute(array($resultRow['item_id']));
        $desc = (string)$st->fetchColumn();
    }
    if ($exist) {
        db()->prepare("UPDATE inspection_issues SET description = ?, before_photos_json = ?, status = 'pending', updated_at = ? WHERE id = ?")
            ->execute(array($desc, json_encode($photos), $now, $exist['id']));
        return $exist['id'];
    }
    $issueId = 'INSPI' . date('YmdHis') . substr(md5($rec['id'] . $resultRow['item_id'] . mt_rand()), 0, 4);
    $ins = db()->prepare("INSERT INTO inspection_issues (id, record_id, result_id, item_id, description, reason, action, before_photos_json, after_photos_json, assignee_id, assignee_name, due_date, status, signature, created_by, created_at, updated_at) VALUES (?,?,?,?,?,'','',?,NULL,NULL,'',NULL,'pending','',?,?,?)");
    $ins->execute(array($issueId, $rec['id'], $resultRow['id'], $resultRow['item_id'], $desc, json_encode($photos), (string)$acc['id'], $now, $now));
    return $issueId;
}

function api_food_safety_inspection_submit($in)
{
    $acc = require_login();
    if (!inspection_can_manage($acc)) throw new ApiException('仅店助、店长可发起整改', 'FORBIDDEN', 403);
    $id = in_str($in, 'id', 40);
    $st = db()->prepare('SELECT * FROM inspection_records WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $rec = $st->fetch();
    if (!$rec) throw new ApiException('巡检单不存在', 'NOT_FOUND', 404);
    if ((string)$rec['status'] !== 'draft') throw new ApiException('该巡检单已提交');

    $counts = inspection_counts($id);
    if ($counts['pending'] > 0) throw new ApiException('还有 ' . $counts['pending'] . ' 项未判定，请全部检查后再提交');

    $st = db()->prepare("SELECT * FROM inspection_results WHERE record_id = ? AND result = 'fail'");
    $st->execute(array($id));
    foreach ($st->fetchAll() as $row) inspection_upsert_issue($rec, $row, (string)$row['remark'], json_field($row['photos_json'], array()), $acc, now_dt());

    $status = $counts['fail'] > 0 ? 'rectifying' : 'completed';
    $rect = $counts['fail'] > 0 ? 'pending' : 'completed';
    $now = now_dt();
    $upd = db()->prepare('UPDATE inspection_records SET status = ?, rectification_status = ?, pass_count = ?, fail_count = ?, na_count = ?, score = ?, submitted_at = ?, completed_at = ?, updated_at = ? WHERE id = ?');
    $upd->execute(array($status, $rect, $counts['pass'], $counts['fail'], $counts['na'], $counts['score'], $now, $counts['fail'] > 0 ? null : $now, $now, $id));
    audit_log('提交食安巡检', (string)$rec['inspector_name'], substr((string)$rec['inspect_date'], 0, 10) . ' 得分 ' . $counts['score']);
    return api_food_safety_inspection_get(array('id' => $id));
}

/* 撤销已提交巡检：回到草稿，并撤回本次生成的整改任务 */
function api_food_safety_inspection_revoke($in)
{
    $acc = require_login();
    $id = in_str($in, 'id', 40);
    $st = db()->prepare('SELECT * FROM inspection_records WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $rec = $st->fetch();
    if (!$rec) throw new ApiException('巡检单不存在', 'NOT_FOUND', 404);
    if (!in_array((string)$rec['status'], array('submitted', 'rectifying', 'completed'), true)) {
        throw new ApiException('仅已提交的巡检可撤销');
    }
    if ((string)$rec['created_by'] !== (string)$acc['id'] && !inspection_can_manage($acc)) {
        throw new ApiException('无权撤销该巡检单', 'FORBIDDEN', 403);
    }

    $now = now_dt();
    $removed = 0;
    try {
        db()->beginTransaction();
        $del = db()->prepare('DELETE FROM inspection_issues WHERE record_id = ?');
        $del->execute(array($id));
        $removed = (int)$del->rowCount();
        db()->prepare("UPDATE inspection_records SET status = 'draft', rectification_status = 'pending', submitted_at = NULL, completed_at = NULL, updated_at = ? WHERE id = ?")
            ->execute(array($now, $id));
        db()->commit();
    } catch (Exception $e) {
        if (db()->inTransaction()) db()->rollBack();
        throw new ApiException('巡检撤销失败：' . $e->getMessage(), 'SERVER_ERROR', 500);
    }

    audit_log('撤销食安巡检', (string)$rec['inspector_name'], substr((string)$rec['inspect_date'], 0, 10) . ' · 撤回整改任务 ' . $removed . ' 项');
    return api_food_safety_inspection_get(array('id' => $id));
}

function api_food_safety_inspection_issue_rectify($in)
{
    $acc = require_login();
    $id = in_str($in, 'issueId', 40);
    $st = db()->prepare('SELECT * FROM inspection_issues WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $issue = $st->fetch();
    if (!$issue) throw new ApiException('整改任务不存在', 'NOT_FOUND', 404);
    if (in_array((string)$issue['status'], array('done', 'closed'), true)) throw new ApiException('该整改任务已完成');

    $after = (isset($in['afterPhotos']) && is_array($in['afterPhotos'])) ? array_values(array_filter(array_map('strval', $in['afterPhotos']))) : array();
    if (!$after) throw new ApiException('请上传整改后照片（必传）');
    $now = now_dt();
    $upd = db()->prepare("UPDATE inspection_issues SET after_photos_json = ?, signature = '', signed_at = NULL, rectified_at = ?, status = 'done', updated_at = ? WHERE id = ?");
    $upd->execute(array(json_encode($after), $now, $now, $id));

    /* 整单整改状态回写 */
    $recId = (string)$issue['record_id'];
    $st = db()->prepare("SELECT COUNT(*) FROM inspection_issues WHERE record_id = ? AND status IN ('pending','rectifying')");
    $st->execute(array($recId));
    $left = (int)$st->fetchColumn();
    if ($left === 0) {
        db()->prepare("UPDATE inspection_records SET rectification_status = 'completed', status = 'completed', completed_at = ?, updated_at = ? WHERE id = ? AND status IN ('submitted','rectifying')")
            ->execute(array($now, $now, $recId));
    } else {
        db()->prepare("UPDATE inspection_records SET status = 'rectifying', updated_at = ? WHERE id = ? AND status = 'submitted'")
            ->execute(array($now, $recId));
    }
    $operator = isset($acc['name']) ? display_name($acc['name'], isset($acc['nickname']) ? $acc['nickname'] : '') : '';
    audit_log('完成巡检整改', $operator, (string)$issue['description']);
    return array('ok' => true, 'issueId' => $id);
}

function api_food_safety_inspection_remove($in)
{
    $acc = require_login();
    $id = in_str($in, 'id', 40);
    $st = db()->prepare('SELECT * FROM inspection_records WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $rec = $st->fetch();
    if (!$rec) throw new ApiException('巡检单不存在', 'NOT_FOUND', 404);
    if ((string)$rec['status'] !== 'draft') throw new ApiException('已提交的巡检单不能删除');
    if ((string)$rec['created_by'] !== (string)$acc['id'] && !inspection_can_manage($acc)) {
        throw new ApiException('无权删除该巡检单', 'FORBIDDEN', 403);
    }
    db()->prepare('DELETE FROM inspection_records WHERE id = ?')->execute(array($id));
    audit_log('删除巡检草稿', (string)$acc['name'], $id);
    return array('ok' => true, 'id' => $id);
}

/* 任务页「巡检整改」一级列表：按巡检单汇总，供轻量卡片展示 */
function api_food_safety_inspection_rectify_reports($in)
{
    $acc = require_login();
    $sql = "SELECT r.id, r.inspect_date, r.cycle, r.score, r.status, r.inspector_name,
            COUNT(i.id) AS total,
            SUM(CASE WHEN i.status IN ('done','closed') THEN 1 ELSE 0 END) AS done,
            SUM(CASE WHEN i.status IN ('pending','rectifying') THEN 1 ELSE 0 END) AS pending
        FROM inspection_issues i
        INNER JOIN inspection_records r ON r.id = i.record_id
        GROUP BY r.id, r.inspect_date, r.cycle, r.score, r.status, r.inspector_name
        ORDER BY r.inspect_date DESC, r.id DESC LIMIT 100";
    $list = array();
    foreach (db()->query($sql)->fetchAll() as $r) {
        $list[] = array(
            'recordId' => (string)$r['id'],
            'date' => substr((string)$r['inspect_date'], 0, 10),
            'cycle' => (string)$r['cycle'],
            'score' => (float)$r['score'],
            'recordStatus' => (string)$r['status'],
            'inspector' => (string)$r['inspector_name'],
            'total' => (int)$r['total'],
            'done' => (int)$r['done'],
            'pending' => (int)$r['pending']
        );
    }
    return array('list' => $list, 'canManage' => inspection_can_manage($acc));
}

/* 任务页「巡检整改」：读取机会点；传 recordId 时只取该巡检单全部明细 */
function api_food_safety_inspection_issues($in)
{
    $acc = require_login();
    $scope = in_str($in, 'scope', 10);
    $recordId = in_str($in, 'recordId', 40);
    if ($recordId !== '') {
        $where = 'i.record_id = ?';
        $order = "ORDER BY (i.status IN ('done','closed')) ASC, i.created_at ASC";
    } else {
        $where = $scope === 'done' ? "i.status IN ('done','closed')" : "i.status IN ('pending','rectifying')";
        $order = 'ORDER BY i.created_at DESC';
    }
    $sql = "SELECT i.*, r.inspect_date, r.cycle, r.inspector_name, it.content, it.section_id, sec.name AS section_name, parent.name AS zone_name
        FROM inspection_issues i
        LEFT JOIN inspection_records r ON r.id = i.record_id
        LEFT JOIN inspection_items it ON it.id = i.item_id
        LEFT JOIN inspection_sections sec ON sec.id = it.section_id
        LEFT JOIN inspection_sections parent ON parent.id = sec.parent_id
        WHERE $where
        $order LIMIT 300";
    $st = db()->prepare($sql);
    $st->execute($recordId !== '' ? array($recordId) : array());
    $list = array();
    foreach ($st->fetchAll() as $r) {
        $list[] = array(
            'id' => (string)$r['id'],
            'recordId' => (string)$r['record_id'],
            'itemId' => (string)$r['item_id'],
            'description' => (string)$r['description'],
            'content' => (string)$r['content'],
            'sectionName' => (string)$r['section_name'],
            'zoneName' => (string)$r['zone_name'],
            'date' => substr((string)$r['inspect_date'], 0, 10),
            'cycle' => (string)$r['cycle'],
            'inspector' => (string)$r['inspector_name'],
            'beforePhotos' => array_values(json_field($r['before_photos_json'], array())),
            'afterPhotos' => array_values(json_field($r['after_photos_json'], array())),
            'status' => (string)$r['status'],
            'signature' => (string)$r['signature'],
            'rectifiedAt' => iso($r['rectified_at'])
        );
    }
    $scopeSql = $recordId !== '' ? ' AND record_id = ?' : '';
    $params = $recordId !== '' ? array($recordId) : array();
    $st = db()->prepare("SELECT COUNT(*) FROM inspection_issues WHERE status IN ('pending','rectifying')" . $scopeSql);
    $st->execute($params);
    $open = (int)$st->fetchColumn();
    $st = db()->prepare("SELECT COUNT(*) FROM inspection_issues WHERE status IN ('done','closed')" . $scopeSql);
    $st->execute($params);
    $done = (int)$st->fetchColumn();
    return array('list' => $list, 'openCount' => $open, 'doneCount' => $done, 'canManage' => inspection_can_manage($acc));
}
