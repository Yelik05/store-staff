<?php
/* hr_sync_actions.php — HR 平台同步配置、手动同步、考勤日报与门店排班读取接口 */

require_once __DIR__ . '/hr_sync.php';

function hr_sync_config_payload()
{
    $cfg = hr_sync_public_config();
    return array(
        'config' => $cfg,
        'states' => array_map('hr_sync_state_out', hr_sync_state_all()),
        'pendingDays' => hr_sync_pending_skips(),
        'logs' => hr_sync_logs(50)
    );
}

function api_hr_sync_config($in)
{
    require_super();
    if (!hr_sync_tables_ready()) {
        return array(
            'config' => hr_sync_public_config(),
            'states' => array(),
            'pendingDays' => array(),
            'logs' => array()
        );
    }
    return hr_sync_config_payload();
}

function api_hr_sync_save($in)
{
    $acc = require_super();
    hr_sync_require_tables();
    $patch = isset($in['config']) && is_array($in['config']) ? $in['config'] : $in;
    $cookieChanged = hr_sync_save_config($patch, $acc['name']);

    $probe = array('ok' => false, 'skipped' => true, 'message' => 'Cookie 未变更，已保存配置；可点击「测试连接」验证');
    if ($cookieChanged) {
        try {
            $probe = hr_sync_probe();
        } catch (Throwable $e) {
            $probe = array('ok' => false, 'message' => $e->getMessage());
        }
    } else {
        $after = hr_sync_config(true);
        $probe['ok'] = $after['cookie'] !== '';
        if ($probe['ok']) $probe['message'] = '已保存，Cookie 已加密存库';
    }

    audit_log('保存 HR 同步设置', 'HR 同步', '组织树：' . str_limit(hr_sync_config(false)['tree_code'], 80));
    return array(
        'ok' => true,
        'config' => hr_sync_public_config(),
        'probe' => $probe
    );
}

function api_hr_sync_test($in)
{
    require_super();
    hr_sync_require_tables();
    $cookie = isset($in['cookie']) ? (string)$in['cookie'] : '';
    return hr_sync_probe($cookie);
}

function api_hr_sync_test_webhook($in)
{
    require_super();
    hr_sync_require_tables();
    $cfg = hr_sync_config(true);
    if (!hr_sync_webhook_ready($cfg)) {
        throw new ApiException('请先选择通知类型并保存 Webhook 地址', 'HR_SYNC_WEBHOOK_REQUIRED', 400);
    }
    $text = "【HR 同步】通知测试\n时间：" . now_dt() . "\n门店：" . (string)$cfg['org_alias'] . "\n收到本条消息说明 Webhook 配置可用。";
    $res = hr_sync_webhook_send($cfg, $text);
    if (empty($res['ok'])) {
        throw new ApiException('通知发送失败：' . (isset($res['message']) ? $res['message'] : '未知错误'), 'HR_WEBHOOK_FAILED', 502);
    }
    audit_log('测试 HR 同步通知', 'HR 同步', (string)$cfg['webhook_type']);
    return array('ok' => true, 'message' => '测试通知已发送');
}

function api_hr_sync_run($in)
{    require_super();
    hr_sync_require_tables();
    $task = isset($in['task']) ? (string)$in['task'] : 'all';
    if ($task === 'schedule') $tasks = array('schedule');
    elseif ($task === 'attendance') $tasks = array('attendance');
    elseif ($task === 'keepalive') $tasks = array('keepalive');
    else $tasks = array('schedule', 'attendance');

    $opts = array();
    if (isset($in['beginDate'])) $opts['beginDate'] = (string)$in['beginDate'];
    if (isset($in['endDate'])) $opts['endDate'] = (string)$in['endDate'];
    if (isset($in['day'])) $opts['day'] = (string)$in['day'];

    $res = hr_sync_tick(true, $tasks, $opts);
    audit_log('手动执行 HR 同步', 'HR 同步', $task . (isset($opts['day']) ? ' ' . $opts['day'] : ''));
    return $res;
}

function api_hr_sync_logs($in)
{
    require_super();
    return array(
        'states' => array_map('hr_sync_state_out', hr_sync_state_all()),
        'pendingDays' => hr_sync_pending_skips(),
        'logs' => hr_sync_logs(200)
    );
}

/* 考勤日报：店长/店助与后台可见全部，普通员工只能看自己 */
function api_hr_sync_attendance($in)
{
    $acc = require_login();
    $staff = staff_by_id($acc['staff_id']);
    $canAll = hr_sync_can_view_all_attendance($acc, $staff);

    $month = in_str($in, 'month', 7);
    if (!preg_match('/^\d{4}-\d{2}$/', $month)) $month = date('Y-m');
    $day = hr_sync_valid_date(isset($in['day']) ? $in['day'] : '');
    $staffId = $canAll ? in_str($in, 'staffId', 16) : (string)$acc['staff_id'];

    $rows = hr_sync_attendance_flat($month, $day, $staffId);
    return array(
        'ready' => hr_sync_tables_ready(),
        'month' => $month,
        'day' => $day,
        'canViewAll' => $canAll,
        'source' => hr_sync_attendance_source(),
        'total' => count($rows),
        'list' => $rows,
        'pendingDays' => $canAll ? hr_sync_pending_skips() : array()
    );
}

/* 门店排班：按日期范围读取，供排班表页面展示 */
function api_hr_sync_schedule($in)
{
    require_login();
    $begin = isset($in['beginDate']) ? (string)$in['beginDate'] : '';
    $end = isset($in['endDate']) ? (string)$in['endDate'] : '';
    $data = hr_sync_schedule_list($begin, $end);
    $data['ready'] = hr_sync_tables_ready();
    return $data;
}
