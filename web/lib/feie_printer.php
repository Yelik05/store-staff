<?php
/* 飞鹅云打印机：效期标签打印 */

function feie_printer_config()
{
    $s = settings_data();
    $c = isset($s['feiePrinter']) && is_array($s['feiePrinter']) ? $s['feiePrinter'] : array();
    $paper = isset($c['paper']) ? (string)$c['paper'] : 'label50x30';
    $allowed = array('label40x30', 'label50x30', 'label60x40', 'ticket58', 'ticket80');
    if (!in_array($paper, $allowed, true)) $paper = 'label50x30';
    /* 效期标签统一按 50×30mm 排版，旧配置的 40×30 自动升级 */
    if ($paper === 'label40x30') $paper = 'label50x30';
    return array(
        'enabled' => !empty($c['enabled']),
        'user' => isset($c['user']) ? trim((string)$c['user']) : '',
        'ukey' => isset($c['ukey']) ? trim((string)$c['ukey']) : '',
        'sn' => isset($c['sn']) ? trim((string)$c['sn']) : '',
        'paper' => $paper,
        'copies' => isset($c['copies']) ? max(1, min(10, (int)$c['copies'])) : 1
    );
}

function feie_paper_label($paper)
{
    $map = array(
        'label40x30' => '标签纸 40×30mm',
        'label50x30' => '标签纸 50×30mm',
        'label60x40' => '标签纸 60×40mm',
        'ticket58' => '小票机 58mm',
        'ticket80' => '小票机 80mm'
    );
    return isset($map[$paper]) ? $map[$paper] : $map['label40x30'];
}

function feie_printer_status()
{
    $c = feie_printer_config();
    return array(
        'enabled' => $c['enabled'],
        'configured' => $c['enabled'] && $c['user'] !== '' && $c['ukey'] !== '' && $c['sn'] !== '',
        'paper' => $c['paper'],
        'paperLabel' => feie_paper_label($c['paper']),
        'copies' => $c['copies']
    );
}

function feie_is_label($paper)
{
    return strpos((string)$paper, 'label') === 0;
}

function feie_label_size($paper)
{
    $map = array(
        'label40x30' => array(40, 30),
        'label50x30' => array(50, 30),
        'label60x40' => array(60, 40)
    );
    return isset($map[$paper]) ? $map[$paper] : array(40, 30);
}

function feie_escape($text)
{
    return htmlspecialchars((string)$text, ENT_QUOTES, 'UTF-8');
}

function feie_cut_text($text, $max)
{
    $text = trim((string)$text);
    if (function_exists('mb_strlen') && function_exists('mb_substr')) {
        return mb_strlen($text, 'UTF-8') > $max ? mb_substr($text, 0, $max, 'UTF-8') : $text;
    }
    return strlen($text) > $max ? substr($text, 0, $max) : $text;
}

/* 标签机排版：<SIZE> + 若干 <TEXT>，坐标单位为点（1mm = 8dots）
 * 按标签模板输出：basic=基础 / thaw=解冻产品 / sauce=酱料 */
/* 效期标签：品名-状态，三行时间，二维码居中 */
function feie_build_label_content($cfg, $data)
{
    $type = isset($data['labelType']) ? $data['labelType'] : 'basic';
    if ($type === 'basic') return feie_build_basic_label($cfg, $data);
    return feie_build_period_label($cfg, $data);
}

/* 首行时间名称：腌制完成 / 解冻时间 / 解冻出水 / 开封时间 */
function feie_start_label($type)
{
    if ($type === 'thaw') return '解冻时间';
    if ($type === 'thaw_water') return '解冻出水';
    if ($type === 'sauce') return '开封时间';
    return '腌制完成';
}

function feie_label_head($cfg)
{
    list($w, $h) = feie_label_size($cfg['paper']);
    return array($w, $h, '<SIZE>' . $w . ',' . $h . '</SIZE><GAP>2,0</GAP>');
}

function feie_label_line($x, $y, $text, $font)
{
    if ($text === '') return '';
    return '<TEXT x="' . $x . '" y="' . $y . '" font="' . $font . '" w="1" h="1">' . feie_escape($text) . '</TEXT>';
}

function feie_short_dt($v)
{
    $ts = strtotime((string)$v);
    return $ts === false ? '' : date('Y-m-d H:i', $ts);
}

/* 二维码：居中放在文字下方（按标签宽度动态居中）
 * 飞鹅标签接口使用 <QR> 标签，e 为纠错级别，w 为模块宽度 */
function feie_label_qr($data, $y, $x, $moduleWidth = 3)
{
    if (!isset($data['qrText']) || $data['qrText'] === '') return '';
    return '<QR x="' . $x . '" y="' . $y . '" e="L" w="' . (int)$moduleWidth . '">' . feie_escape($data['qrText']) . '</QR>';
}

function feie_build_basic_label($cfg, $data)
{
    list($w, $h, $out) = feie_label_head($cfg);
    $maxChars = max(6, (int)floor(($w * 8 - 16) / 24));
    $dueText = isset($data['dueText']) && $data['dueText'] !== '' ? $data['dueText'] : $data['dueAt'];
    $lines = array(
        feie_cut_text($data['name'], $maxChars),
        feie_cut_text('到期 ' . $dueText, 20),
        isset($data['storage']) && $data['storage'] !== '' ? '储存 ' . feie_cut_text($data['storage'], $maxChars) : '',
        $data['categoryName'] !== '' ? feie_cut_text($data['categoryName'], $maxChars) : '',
        feie_cut_text($data['storeName'], $maxChars),
        '打印 ' . (isset($data['printedAt']) && $data['printedAt'] !== '' ? $data['printedAt'] : date('Y-m-d H:i'))
    );
    $y = 8;
    foreach ($lines as $line) {
        if ($line === '') continue;
        if ($y + 30 > $h * 8) break;
        $out .= feie_label_line(8, $y, $line, 12);
        $y += 34;
    }
    return $out;
}

/* 时效标签：品名-状态、起始时间、可用时间、味道最佳、二维码居中 */
function feie_build_period_label($cfg, $data)
{
    list($w, $h, $out) = feie_label_head($cfg);
    $type = isset($data['labelType']) ? $data['labelType'] : 'marinate';
    $best = isset($data['bestText']) && $data['bestText'] !== '' ? $data['bestText'] : $data['dueAt'];
    $display = $data['name'];
    if (isset($data['status']) && $data['status'] !== '') $display .= '-' . $data['status'];
    $nameChars = $w >= 50 ? 26 : 21;
    $rowChars = $w >= 50 ? 30 : 24;
    $out .= feie_label_line(8, 6, feie_cut_text($display, $nameChars), 14);
    $out .= feie_label_line(8, 38, feie_cut_text(feie_start_label($type) . '：' . feie_short_dt(isset($data['printedAt']) ? $data['printedAt'] : ''), $rowChars), 12);
    $out .= feie_label_line(8, 64, feie_cut_text('可用时间：' . feie_short_dt(isset($data['readyAt']) ? $data['readyAt'] : ''), $rowChars), 12);
    $out .= feie_label_line(8, 90, feie_cut_text('味道最佳：' . $best, $rowChars), 12);
    $out .= feie_label_qr($data, 120, 145, 3);
    return $out;
}

/* 小票机排版：按标签模板输出文字行 */
function feie_build_ticket_content($cfg, $data)
{
    $type = isset($data['labelType']) ? $data['labelType'] : 'basic';
    $best = isset($data['bestText']) && $data['bestText'] !== '' ? $data['bestText'] : '—';
    if ($type !== 'basic') {
        $display = $data['name'];
        if (isset($data['status']) && $data['status'] !== '') $display .= '-' . $data['status'];
        $lines = array(
            '<C>效期标签</C>',
            '货品：' . $display,
            feie_start_label($type) . '：' . feie_short_dt(isset($data['printedAt']) ? $data['printedAt'] : ''),
            '可用时间：' . feie_short_dt(isset($data['readyAt']) ? $data['readyAt'] : ''),
            '味道最佳：' . $best,
            '门店：' . $data['storeName']
        );
    } else {
        $lines = array(
            '<C>效期标签</C>',
            '货品：' . $data['name'],
            ($data['categoryName'] !== '' ? '分类：' . $data['categoryName'] : ''),
            (isset($data['storage']) && $data['storage'] !== '' ? '储存：' . $data['storage'] : ''),
            '到期：' . (isset($data['dueText']) && $data['dueText'] !== '' ? $data['dueText'] : $data['dueAt']),
            '门店：' . $data['storeName'],
            '打印：' . (isset($data['printedAt']) && $data['printedAt'] !== '' ? $data['printedAt'] : date('Y-m-d H:i'))
        );
    }
    return implode('<BR>', array_filter($lines, function ($v) { return $v !== ''; })) . '<BR><BR>';
}

function feie_http_post($url, $params, $timeout = 8)
{
    $body = http_build_query($params);
    $headers = array('Content-Type: application/x-www-form-urlencoded');
    $response = '';
    $status = 0;
    $error = '';
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        if ($ch === false) {
            return array('ok' => false, 'error' => '环境异常：cURL 初始化失败', 'response' => '', 'status' => 0);
        }
        curl_setopt_array($ch, array(
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 4,
            CURLOPT_TIMEOUT => max(4, (int)$timeout),
            CURLOPT_NOSIGNAL => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2
        ));
        $resp = curl_exec($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        if ($resp === false) {
            $error = curl_error($ch);
            if ($error === '') $error = '连接失败（cURL 错误 ' . curl_errno($ch) . '）';
        } else {
            $response = (string)$resp;
        }
        curl_close($ch);
    } elseif (!in_array(strtolower(trim((string)ini_get('allow_url_fopen'))), array('0', 'off', 'no', 'false'), true) && function_exists('file_get_contents')) {
        $ctx = stream_context_create(array('http' => array(
            'method' => 'POST',
            'header' => implode("\r\n", $headers),
            'content' => $body,
            'timeout' => max(4, (int)$timeout),
            'ignore_errors' => true
        )));
        $resp = @file_get_contents($url, false, $ctx);
        if ($resp === false) {
            $error = '连接失败（无法连接飞鹅接口，请检查服务器网络）';
        } else {
            $response = (string)$resp;
            if (isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m)) {
                $status = (int)$m[1];
            }
        }
    } else {
        return array('ok' => false, 'error' => '环境不支持：未安装 cURL 且 allow_url_fopen 已关闭', 'response' => '', 'status' => 0);
    }
    if ($error === '' && ($status < 200 || $status >= 300)) {
        $error = $status === 0 ? '未收到有效响应' : 'HTTP ' . $status;
    }
    return array('ok' => $error === '', 'error' => $error, 'response' => $response, 'status' => $status);
}

/* 调用飞鹅接口；新接口失败时回退到旧统一入口 */
function feie_send($cfg, $content)
{
    $label = feie_is_label($cfg['paper']);
    $apiname = $label ? 'Open_printLabelMsg' : 'Open_printMsg';
    $endpoints = $label
        ? array('https://api.feieyun.cn/Api/Open/printLabelMsg', 'https://api.feieyun.cn/Api/Open/')
        : array('https://api.feieyun.cn/Api/Open/printMsg', 'https://api.feieyun.cn/Api/Open/');
    $stime = time();
    $params = array(
        'user' => $cfg['user'],
        'stime' => $stime,
        'sig' => sha1($cfg['user'] . $cfg['ukey'] . $stime),
        'apiname' => $apiname,
        'sn' => $cfg['sn'],
        'content' => $content,
        'times' => $cfg['copies']
    );
    $lastError = '打印失败';
    foreach ($endpoints as $url) {
        $r = feie_http_post($url, $params);
        $json = json_decode(ltrim($r['response'], "\xEF\xBB\xBF"), true);
        if (is_array($json) && isset($json['ret'])) {
            if ((int)$json['ret'] === 0) {
                return array('ok' => true, 'orderId' => isset($json['data']) ? (string)$json['data'] : '');
            }
            return array('ok' => false, 'error' => isset($json['msg']) ? (string)$json['msg'] : '飞鹅接口返回失败');
        }
        $lastError = $r['error'] !== '' ? $r['error'] : '飞鹅接口返回异常';
    }
    return array('ok' => false, 'error' => $lastError);
}

function api_expiry_printer_status($in)
{
    require_login();
    return feie_printer_status();
}

function api_expiry_print_label($in)
{
    $acc = require_login();
    $cfg = feie_printer_config();
    if (!$cfg['enabled']) throw new ApiException('店长尚未开启效期打印');
    if ($cfg['user'] === '' || $cfg['ukey'] === '' || $cfg['sn'] === '') {
        throw new ApiException('飞鹅打印机配置不完整，请联系店长');
    }
    $name = in_str($in, 'name', 80);
    if ($name === '') throw new ApiException('缺少货品名称');
    $dueAt = in_str($in, 'dueAt', 40);
    $categoryName = in_str($in, 'categoryName', 40);
    $storage = in_str($in, 'storage', 40);
    if (isset($in['copies'])) $cfg['copies'] = max(1, min(10, (int)$in['copies']));
    $store = store_info();
    $data = array(
        'name' => $name,
        'dueAt' => $dueAt !== '' ? $dueAt : '—',
        'categoryName' => $categoryName,
        'storage' => $storage,
        'storeName' => $store['shortName']
    );
    $content = feie_is_label($cfg['paper'])
        ? feie_build_label_content($cfg, $data)
        : feie_build_ticket_content($cfg, $data);
    $res = feie_send($cfg, $content);
    if (empty($res['ok'])) {
        error_log('feie print failed: ' . $res['error'] . ' · ' . $name);
        throw new ApiException('打印失败：' . $res['error']);
    }
    audit_log('打印效期标签', $name, $data['dueAt'] . ' · ' . $cfg['copies'] . '份 · ' . $acc['name']);
    return array(
        'ok' => true,
        'copies' => $cfg['copies'],
        'paperLabel' => feie_paper_label($cfg['paper']),
        'orderId' => isset($res['orderId']) ? $res['orderId'] : ''
    );
}
