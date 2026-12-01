<?php
/* 综合星级：平台中差评汇总、星级设置与逐条回复（差评复盘溯源） */

function review_out($r, $acc)
{
    $replies = json_field(isset($r['replies_json']) ? $r['replies_json'] : '', array());
    if (!is_array($replies)) $replies = array();
    return array(
        'id' => (string)$r['id'],
        'stars' => (int)$r['stars'],
        'platform' => (string)$r['platform'],
        'contacted' => (int)$r['contacted'] === 1,
        'content' => (string)$r['content'],
        'operator' => (string)$r['operator'],
        'replies' => array_values($replies),
        'canDelete' => ((string)$r['created_by'] === (string)$acc['id']) || $acc['role'] === 'superadmin',
        'createdAt' => iso($r['created_at'])
    );
}

/* 列表 + 当前综合星级 */
function api_review_list($in)
{
    $acc = require_login();
    $settings = settings_data();
    $rating = isset($settings['platformRating']) ? (float)$settings['platformRating'] : 0;
    $st = db()->query('SELECT * FROM platform_reviews ORDER BY created_at DESC LIMIT 100');
    $list = array();
    foreach ($st->fetchAll() as $r) $list[] = review_out($r, $acc);
    return array('rating' => $rating, 'list' => $list);
}

/* ---------- 综合星级：结构与写入自检 ---------- */

/* 读取 store_settings 实际列名（兼容早期只有 id + settings_json 的库） */
function review_store_columns($pdo)
{
    $cols = array();
    $rows = $pdo->query('SHOW COLUMNS FROM store_settings')->fetchAll(PDO::FETCH_ASSOC);
    foreach ($rows as $c) {
        if (isset($c['Field'])) $cols[] = (string)$c['Field'];
    }
    return $cols;
}

/* 自检：返回缺失项（用于把失败原因直接告诉前端，不依赖 debug 开关） */
function review_schema_issues($pdo)
{
    $issues = array();
    try {
        $cols = review_store_columns($pdo);
        foreach (array('id', 'settings_json') as $need) {
            if (!in_array($need, $cols, true)) $issues[] = 'store_settings 缺少列 ' . $need;
        }
    } catch (Throwable $e) {
        $issues[] = 'store_settings 表不存在或不可读';
    }
    try {
        $pdo->query('SELECT 1 FROM platform_reviews LIMIT 1');
    } catch (Throwable $e) {
        $issues[] = 'platform_reviews 表不存在（请执行 migrations/20261203_platform_reviews.sql）';
    }
    return $issues;
}

/* 设置综合星级（0-5，保留一位小数）
 * 1) 不依赖 SQL JSON 函数：PHP 解析 settings_json（非法/为空回退默认设置整段重写）
 * 2) 按实际列写入：早期库只有 id + settings_json 也能保存，updated_at 不存在就不写
 * 3) 统一写 id = 1（与 settings_data() 读取一致）；id = 1 不存在时插入，沿用已有行内容
 * 4) 不用 ON DUPLICATE KEY（id 未建唯一键时不会触发）：先查存在性，再 UPDATE / INSERT
 * 5) 失败时把可读的数据库错误、自检结果与实际列直接返回前端，不依赖 debug 开关 */
function api_review_set_rating($in)
{
    /* 仅店长（超级管理员）可设置综合星级 */
    $acc = require_super();
    $raw = isset($in['rating']) ? $in['rating'] : '';
    if (!is_numeric($raw)) throw new ApiException('请输入有效星级');
    $rating = round((float)$raw, 1);
    if ($rating < 0 || $rating > 5) throw new ApiException('星级需在 0 ~ 5 之间');

    $pdo = db();
    $cols = array();
    $sqlLog = '';
    $paramsLog = array();
    try {
        $cols = review_store_columns($pdo);
        foreach (array('id', 'settings_json') as $need) {
            if (!in_array($need, $cols, true)) {
                throw new RuntimeException('store_settings 缺少必需列 ' . $need . '（实际列：' . (empty($cols) ? '无' : implode(', ', $cols)) . '）');
            }
        }

        /* 读出全部行：用于识别「多行 / 主键不是 1」，并复用已有设置，避免覆盖门店配置 */
        $st = $pdo->query('SELECT * FROM store_settings ORDER BY id');
        $rows = $st ? $st->fetchAll(PDO::FETCH_ASSOC) : array();
        $hasRow1 = false;
        $pick = null;
        foreach ($rows as $r) {
            if ((string)$r['id'] === '1' || (int)$r['id'] === 1) { $hasRow1 = true; $pick = $r; break; }
        }
        if (!$pick && !empty($rows)) $pick = $rows[0];

        /* 优先用 id = 1 的 settings_json；解析失败时再尝试其他行，最后才回退默认设置 */
        $order = array();
        if ($pick !== null) $order[] = $pick;
        foreach ($rows as $i => $r) {
            if ($pick !== null && $r === $pick) continue;
            $order[] = $r;
        }
        $settings = null;
        foreach ($order as $r) {
            $txt = isset($r['settings_json']) ? trim((string)$r['settings_json']) : '';
            if ($txt === '') continue;
            $decoded = json_decode($txt, true);
            if (is_array($decoded)) { $settings = $decoded; break; }
        }
        $jsonBroken = !is_array($settings);
        if ($jsonBroken) $settings = default_settings();
        $settings['platformRating'] = $rating;
        $json = json_encode($settings, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($json === false) throw new RuntimeException('settings_json 序列化失败：' . json_last_error_msg());

        $now = now_dt();
        $hasUpdatedAt = in_array('updated_at', $cols, true);
        $paramsLog = array();

        if ($hasRow1) {
            /* 统一更新 id = 1（多行时也只会命中这一行；无唯一键时同样安全） */
            $sets = array('settings_json = ?');
            $params = array($json);
            $paramsLog[] = '[settings_json ' . strlen($json) . ' bytes]';
            if ($hasUpdatedAt) {
                $sets[] = 'updated_at = ?';
                $params[] = $now;
                $paramsLog[] = $now;
            }
            $params[] = 1;
            $paramsLog[] = 1;
            $sql = 'UPDATE store_settings SET ' . implode(', ', $sets) . ' WHERE id = ?';
            $sqlLog = $sql;
            $upd = $pdo->prepare($sql);
            $upd->execute($params);
        } else {
            /* 早期库 / 无 id = 1：插入一行 id = 1，复制已有行的门店信息 */
            $insertCols = array('id', 'settings_json');
            $insertVals = array(1, $json);
            $paramsLog[] = 1;
            $paramsLog[] = '[settings_json ' . strlen($json) . ' bytes]';
            foreach (array('store_name', 'short_name', 'code') as $c) {
                if (!in_array($c, $cols, true)) continue;
                $cv = ($pick !== null && isset($pick[$c])) ? (string)$pick[$c] : '';
                $insertCols[] = $c;
                $insertVals[] = $cv;
                $paramsLog[] = $cv;
            }
            if ($hasUpdatedAt) {
                $insertCols[] = 'updated_at';
                $insertVals[] = $now;
                $paramsLog[] = $now;
            }
            $sql = 'INSERT INTO store_settings (' . implode(', ', $insertCols) . ') VALUES ('
                . implode(', ', array_fill(0, count($insertCols), '?')) . ')';
            $sqlLog = $sql;
            $upd = $pdo->prepare($sql);
            $upd->execute($insertVals);
        }

        /* 回读校验：避免驱动/权限导致写入未生效却返回成功（多行时任意一行匹配即视为成功） */
        $chk = $pdo->prepare('SELECT settings_json FROM store_settings WHERE id = ?');
        $chk->execute(array(1));
        $okRead = false;
        foreach ($chk->fetchAll() as $saved) {
            $savedJson = json_decode((string)$saved['settings_json'], true);
            if (is_array($savedJson) && isset($savedJson['platformRating'])
                && abs((float)$savedJson['platformRating'] - $rating) <= 0.001) {
                $okRead = true;
                break;
            }
        }
        if (!$okRead) {
            throw new RuntimeException('星级写入后回读不一致（可能缺少写入权限、id=1 行不可写或 settings_json 列类型不支持）');
        }

        audit_log('综合星级设置', (string)$acc['name'], '综合星级 ' . (string)$rating . ($jsonBroken ? '（原 settings_json 不可解析，已按默认设置重写）' : ''));
        return array('rating' => $rating, 'rowId' => 1);
    } catch (Throwable $e) {
        if ($e instanceof ApiException) throw $e;
        error_log('review.setRating failed | SQL: ' . $sqlLog . ' | params: ' . json_encode($paramsLog, JSON_UNESCAPED_UNICODE)
            . ' | cols: ' . implode(',', $cols) . ' | error: ' . $e->getMessage());
        $issues = review_schema_issues($pdo);
        $detail = preg_replace('~\s+~', ' ', (string)$e->getMessage());
        if ($detail === null || $detail === '') $detail = get_class($e);
        $detail = str_limit($detail, 200);
        $msg = '保存星级失败：' . $detail;
        if (!empty($cols)) $msg .= '；store_settings 实际列：' . implode(', ', $cols);
        if ($issues) $msg .= '；自检：' . implode('；', $issues);
        $msg .= '（已写入 PHP 错误日志）';
        throw new ApiException($msg, 'DB_ERROR', 500);
    }
}

/* 新增中差评 */
function api_review_add($in)
{
    /* 仅店长（超级管理员）可录入中差评 */
    $acc = require_super();
    $content = str_limit(trim((string)(isset($in['content']) ? $in['content'] : '')), 1000);
    if ($content === '') throw new ApiException('请填写评价原文');
    $stars = (int)(isset($in['stars']) ? $in['stars'] : 3);
    if ($stars < 1 || $stars > 3) throw new ApiException('评价星级仅支持 1 ~ 3 星（中差评）');
    $platform = str_limit(trim((string)(isset($in['platform']) ? $in['platform'] : '')), 20);
    if ($platform === '') $platform = '其他';
    $contacted = !empty($in['contacted']) ? 1 : 0;

    $now = now_dt();
    $id = 'RV' . date('YmdHis') . substr(md5($content . $now . $acc['id'] . mt_rand()), 0, 6);
    $ins = db()->prepare('INSERT INTO platform_reviews (id, stars, platform, contacted, content, replies_json, created_by, operator, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    $ins->execute(array($id, $stars, $platform, $contacted, $content, '[]', (string)$acc['id'], (string)$acc['name'], $now, $now));

    audit_log('中差评登记', (string)$acc['name'], $platform . ' ' . $stars . '星 ' . str_limit($content, 40));

    $st = db()->prepare('SELECT * FROM platform_reviews WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $row = $st->fetch();
    return array('record' => $row ? review_out($row, $acc) : null);
}

/* 追加回复（可多次，用于复盘溯源） */
function api_review_reply($in)
{
    $acc = require_login();
    $id = trim((string)(isset($in['id']) ? $in['id'] : ''));
    if ($id === '') throw new ApiException('记录不存在');
    $content = str_limit(trim((string)(isset($in['content']) ? $in['content'] : '')), 500);
    if ($content === '') throw new ApiException('请填写回复内容');

    $st = db()->prepare('SELECT * FROM platform_reviews WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $row = $st->fetch();
    if (!$row) throw new ApiException('记录不存在或已被删除');

    $replies = json_field($row['replies_json'], array());
    if (!is_array($replies)) $replies = array();
    $now = now_dt();
    $replies[] = array(
        'id' => 'RP' . date('YmdHis') . substr(md5($content . $now . mt_rand()), 0, 4),
        'content' => $content,
        'by' => (string)$acc['name'],
        'createdAt' => $now
    );
    $upd = db()->prepare('UPDATE platform_reviews SET replies_json = ?, updated_at = ? WHERE id = ?');
    $upd->execute(array(json_encode($replies, JSON_UNESCAPED_UNICODE), $now, $id));

    audit_log('中差评回复', (string)$acc['name'], $row['platform'] . ' ' . $row['stars'] . '星 ' . str_limit($content, 40));

    $st = db()->prepare('SELECT * FROM platform_reviews WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $row2 = $st->fetch();
    return array('record' => $row2 ? review_out($row2, $acc) : null);
}

/* 删除本人登记（店长可删除全部） */
function api_review_remove($in)
{
    $acc = require_login();
    $id = trim((string)(isset($in['id']) ? $in['id'] : ''));
    if ($id === '') throw new ApiException('记录不存在');
    $st = db()->prepare('SELECT * FROM platform_reviews WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $row = $st->fetch();
    if (!$row) throw new ApiException('记录不存在或已被删除');
    if ((string)$row['created_by'] !== (string)$acc['id'] && $acc['role'] !== 'superadmin') {
        throw new ApiException('只能删除本人登记的记录', 'FORBIDDEN', 403);
    }
    $del = db()->prepare('DELETE FROM platform_reviews WHERE id = ?');
    $del->execute(array($id));
    audit_log('中差评删除', (string)$acc['name'], $row['platform'] . ' ' . $row['stars'] . '星');
    return array('ok' => true, 'id' => $id);
}
