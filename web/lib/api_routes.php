<?php
/* api_routes.php — action 路由表 */

require_once __DIR__ . '/auth_actions.php';
require_once __DIR__ . '/staff_actions.php';
require_once __DIR__ . '/salary_actions.php';
require_once __DIR__ . '/attendance_actions.php';
require_once __DIR__ . '/score_actions.php';
require_once __DIR__ . '/leave_actions.php';
require_once __DIR__ . '/shift_actions.php';
require_once __DIR__ . '/notice_actions.php';
require_once __DIR__ . '/reimburse_actions.php';
require_once __DIR__ . '/task_actions.php';
require_once __DIR__ . '/care_actions.php';
require_once __DIR__ . '/schedule_actions.php';
require_once __DIR__ . '/webhook_actions.php';
require_once __DIR__ . '/public_actions.php';
require_once __DIR__ . '/health_verify_actions.php';
require_once __DIR__ . '/file_actions.php';
require_once __DIR__ . '/settings_actions.php';
require_once __DIR__ . '/feedback_actions.php';
require_once __DIR__ . '/expiry_actions.php';
require_once __DIR__ . '/daily_shift_actions.php';
require_once __DIR__ . '/push_actions.php';
require_once __DIR__ . '/food_safety_actions.php';
require_once __DIR__ . '/food_safety_inspection_actions.php';
require_once __DIR__ . '/scrap_actions.php';
require_once __DIR__ . '/goods_loss_actions.php';
require_once __DIR__ . '/review_actions.php';
require_once __DIR__ . '/new_product_actions.php';
require_once __DIR__ . '/certificate_actions.php';
require_once __DIR__ . '/raise_actions.php';
require_once __DIR__ . '/inventory_actions.php';
require_once __DIR__ . '/dorm_actions.php';
require_once __DIR__ . '/feie_printer.php';
require_once __DIR__ . '/expiry_print_actions.php';
require_once __DIR__ . '/order_sync_actions.php';
require_once __DIR__ . '/customer_query_actions.php';
require_once __DIR__ . '/hr_sync_actions.php';
require_once __DIR__ . '/ops_actions.php';
require_once __DIR__ . '/broadcast_actions.php';

function api_routes()
{
    return array(
        'auth.bootstrap' => 'api_auth_bootstrap',
        'auth.login' => 'api_auth_login',
        'auth.logout' => 'api_auth_logout',
        'auth.appLogin' => 'api_auth_app_login',
        'auth.appSession' => 'api_auth_app_session',
        'auth.appRefresh' => 'api_auth_app_refresh',
        'auth.appLogout' => 'api_auth_app_logout',
        'auth.register' => 'api_auth_register',
        'auth.checkUnique' => 'api_auth_check_unique',
        'auth.resubmit' => 'api_auth_resubmit',

        'staff.me' => 'api_staff_me',
        'staff.updateMe' => 'api_staff_update_me',
        'staff.saveMe' => 'api_staff_save_me',
        'staff.list' => 'api_staff_list',
        'staff.get' => 'api_staff_get',
        'staff.profile' => 'api_staff_profile',
        'staff.review' => 'api_staff_review',
        'staff.resign' => 'api_staff_resign',
        'staff.reactivate' => 'api_staff_reactivate',
        'staff.remark' => 'api_staff_remark',
        'staff.update' => 'api_staff_update',
        'staff.contacts' => 'api_staff_contacts',
        'staff.birthdays' => 'api_staff_birthdays',

        'shift.stations' => 'api_shift_stations',
        'shift.today' => 'api_daily_shift_today',
        'shift.get' => 'api_daily_shift_get',
        'shift.save' => 'api_daily_shift_save',
        'shift.board' => 'api_daily_shift_board',
        'shift.clear' => 'api_daily_shift_clear',

        'staff.corrections.list' => 'api_corrections_list',
        'staff.corrections.resolve' => 'api_corrections_resolve',

        'message.list' => 'api_message_list',
        'message.threads' => 'api_message_threads',
        'message.thread' => 'api_message_thread',
        'message.unread' => 'api_message_unread',
        'message.unreadList' => 'api_message_unread_list',
        'message.read' => 'api_message_read',
        'message.readAll' => 'api_message_read_all',
        'message.send' => 'api_message_send',
        'feedback.submit' => 'api_feedback_submit',
        'feedback.thread' => 'api_feedback_thread',
        'feedback.reply' => 'api_feedback_reply',

        'file.upload' => 'api_file_upload',
        'file.meta' => 'api_file_meta',

        'notify.feed' => 'api_notify_feed',
        'push.register' => 'api_push_register',
        'push.unregister' => 'api_push_unregister',
        'push.status' => 'api_push_status',

        'salary.get' => 'api_salary_get',
        'salary.myMonths' => 'api_salary_my_months',
        'salary.list' => 'api_salary_list',
        'salary.save' => 'api_salary_save',
        'salary.deleteDraft' => 'api_salary_delete_draft',
        'salary.publish' => 'api_salary_publish',
        'salary.withdraw' => 'api_salary_withdraw',
        'salary.markPaid' => 'api_salary_mark_paid',
        'salary.copyLastMonth' => 'api_salary_copy_last',
        'salary.import' => 'api_salary_import',

        'score.get' => 'api_score_get',
        'score.my' => 'api_score_my',
        'score.list' => 'api_score_list',
        'score.save' => 'api_score_save',
        'score.adjust' => 'api_score_adjust',
        'score.publish' => 'api_score_publish',
        'score.withdraw' => 'api_score_withdraw',
        'score.copyLastMonth' => 'api_score_copy_last',

        'settings.dimensions' => 'api_settings_dimensions',
        'settings.saveDimensions' => 'api_settings_save_dimensions',
        'settings.get' => 'api_settings_get',
        'settings.save' => 'api_settings_save',
        'schedule.list' => 'api_schedule_list',
        'schedule.save' => 'api_schedule_save',
        'schedule.cancel' => 'api_schedule_cancel',
        'schedule.remove' => 'api_schedule_remove',
        'settings.webhook.test' => 'api_webhook_test',
        'settings.webhook.testPersonal' => 'api_personal_webhook_test',
        'settings.webhook.preview' => 'api_webhook_preview',
        'settings.webhook.logs' => 'api_webhook_logs',
        'settings.feishuPush.preview' => 'api_feishu_push_preview',
        'settings.feishuPush.test' => 'api_feishu_push_test',
        'settings.feishuPush.logs' => 'api_feishu_push_logs',

        'leave.my' => 'api_leave_my',
        'leave.quick' => 'api_leave_quick',
        'leave.dayStats' => 'api_leave_day_stats',
        'leave.apply' => 'api_leave_apply',
        'leave.cancel' => 'api_leave_cancel',
        'leave.list' => 'api_leave_list',
        'leave.review' => 'api_leave_review',
        'leave.manual' => 'api_leave_manual',

        'shift.my' => 'api_shift_my',
        'shift.apply' => 'api_shift_apply',
        'shift.cancel' => 'api_shift_cancel',
        'shift.list' => 'api_shift_list',
        'shift.review' => 'api_shift_review',

        'notice.employee.list' => 'api_notice_employee_list',
        'notice.unread' => 'api_notice_unread',
        'notice.employee.get' => 'api_notice_employee_get',
        'notice.markRead' => 'api_notice_mark_read',
        'notice.admin.list' => 'api_notice_admin_list',
        'notice.admin.save' => 'api_notice_admin_save',
        'notice.admin.withdraw' => 'api_notice_admin_withdraw',
        'notice.admin.delete' => 'api_notice_admin_delete',
        'notice.admin.readers' => 'api_notice_admin_readers',

        'reimburse.categories' => 'api_reimburse_categories',
        'reimburse.category.save' => 'api_reimburse_category_save',
        'reimburse.payees' => 'api_reimburse_payees',
        'reimburse.payee.save' => 'api_reimburse_payee_save',
        'reimburse.payee.delete' => 'api_reimburse_payee_delete',
        'reimburse.payee.default' => 'api_reimburse_payee_default',
        'reimburse.my' => 'api_reimburse_my',
        'reimburse.get' => 'api_reimburse_get',
        'reimburse.create' => 'api_reimburse_create',
        'reimburse.admin.list' => 'api_reimburse_admin_list',
        'reimburse.admin.get' => 'api_reimburse_admin_get',
        'reimburse.review' => 'api_reimburse_review',
        'reimburse.pay' => 'api_reimburse_pay',

        'task.employee.list' => 'api_task_employee_list',
        'task.employee.summary' => 'api_task_employee_summary',
        'task.employee.overdue' => 'api_task_overdue',
        'task.completed' => 'api_task_completed',
        'task.employee.submit' => 'api_task_employee_submit',
        'task.check.get' => 'api_task_check_get',
        'task.check.draftSave' => 'api_task_check_draft_save',
        'task.check.submit' => 'api_task_check_submit',
        'task.check.assignInfo' => 'api_task_check_assign_info',
        'task.check.assign' => 'api_task_check_assign',
        'task.admin.checklist.get' => 'api_task_admin_checklist_get',
        'task.admin.checklist.save' => 'api_task_admin_checklist_save',
        'task.employee.assign' => 'api_task_employee_assign',
        'task.reassign' => 'api_task_reassign',
        'task.admin.templates' => 'api_task_admin_templates',
        'task.admin.template.save' => 'api_task_admin_template_save',
        'task.admin.template.toggle' => 'api_task_admin_template_toggle',
        'task.admin.template.delete' => 'api_task_admin_template_delete',
        'task.admin.instances' => 'api_task_admin_instances',
        'task.admin.review' => 'api_task_admin_review',
        'task.admin.approvals' => 'api_task_admin_approvals',
        'task.admin.subtask.approvals' => 'api_task_admin_subtask_approvals',
        'task.admin.assignment.review' => 'api_task_admin_assignment_review',
        'task.admin.history' => 'api_task_admin_history',
        'task.admin.approval.review' => 'api_task_admin_approval_review',
        'task.admin.detail' => 'api_task_admin_detail',
        'task.kinds' => 'api_task_kinds',
        'task.kind.save' => 'api_task_kind_save',
        'task.kind.delete' => 'api_task_kind_delete',
        'task.quick.create' => 'api_task_quick_create',
        'task.manage.complete' => 'api_task_manage_complete',
        'task.cron' => 'api_task_cron',

        'public.healthList' => 'api_public_health_list',
        'public.healthFile' => 'api_public_health_file',
        'public.healthMaterial' => 'api_public_health_material',
        'public.notice' => 'api_public_notice',
        'public.siteTitle' => 'api_public_site_title',
        'public.expiryPrintData' => 'api_public_expiry_print_data',
        'public.expiryPrint' => 'api_public_expiry_print',
        'public.expiryPrintRecords' => 'api_public_expiry_print_records',
        'public.expiryPrintReprint' => 'api_public_expiry_print_reprint',

        'health.verify.list' => 'api_health_verify_list',
        'health.verify.history' => 'api_health_verify_history',
        'health.verify.save' => 'api_health_verify_save',

        'attendance.list' => 'api_attendance_list',
        'attendance.save' => 'api_attendance_save',
        'attendance.detail' => 'api_attendance_detail',
        'attendance.my' => 'api_attendance_my',
        'attendance.import' => 'api_attendance_import',

        'dashboard.get' => 'api_dashboard',

        'accounts.list' => 'api_accounts_list',
        'accounts.create' => 'api_accounts_create',
        'accounts.toggle' => 'api_accounts_toggle',
        'accounts.resetPassword' => 'api_account_reset_password',
        'accounts.changePassword' => 'api_account_change_password',

        'audit.list' => 'api_audit_list',
        'audit.log' => 'api_audit_log_add',

        'expiry.adminData' => 'api_expiry_admin_data',
        'expiry.config' => 'api_expiry_config',
        'expiry.categorySave' => 'api_expiry_category_save',
        'expiry.closeTimeSave' => 'api_expiry_close_time_save',
        'expiry.categoryToggle' => 'api_expiry_category_toggle',
        'expiry.materialSave' => 'api_expiry_material_save',
        'expiry.categoryDelete' => 'api_expiry_category_delete',
        'expiry.materialDelete' => 'api_expiry_material_delete',
        'expiry.materialBulk' => 'api_expiry_material_bulk',
        'expiry.checkData' => 'api_expiry_check_data',
        'expiry.checkSave' => 'api_expiry_check_save',
        'expiry.dueList' => 'api_expiry_due_list',
        'expiry.dayList' => 'api_expiry_day_list',
        'expiry.process' => 'api_expiry_process',
        'expiry.printerStatus' => 'api_expiry_printer_status',
        'expiry.printLabel' => 'api_expiry_print_label',
        'expiry.printConfig' => 'api_expiry_print_config',
        'expiry.printRecords' => 'api_expiry_print_records',
        'expiry.printMaterial' => 'api_expiry_print_material',
        'expiry.printReprint' => 'api_expiry_print_reprint',
        'expiry.printAdminData' => 'api_expiry_print_admin_data',
        'expiry.printMaterialSave' => 'api_expiry_print_material_save',
        'expiry.printMaterialDelete' => 'api_expiry_print_material_delete',

        'foodSafety.list' => 'api_food_safety_list',
        'foodSafety.save' => 'api_food_safety_save',
        'foodSafety.remove' => 'api_food_safety_remove',
        'foodSafety.scrap' => 'api_food_safety_scrap',
        'foodSafety.healthList' => 'api_food_safety_health_list',
        'foodSafety.licenseGet' => 'api_food_safety_license_get',
        'foodSafety.licenseSave' => 'api_food_safety_license_save',
        'foodSafety.inspection.config' => 'api_food_safety_inspection_config',
        'foodSafety.inspection.list' => 'api_food_safety_inspection_list',
        'foodSafety.inspection.create' => 'api_food_safety_inspection_create',
        'foodSafety.inspection.get' => 'api_food_safety_inspection_get',
        'foodSafety.inspection.saveResult' => 'api_food_safety_inspection_save_result',
        'foodSafety.inspection.submit' => 'api_food_safety_inspection_submit',
        'foodSafety.inspection.revoke' => 'api_food_safety_inspection_revoke',
        'foodSafety.inspection.rectifyReports' => 'api_food_safety_inspection_rectify_reports',
        'foodSafety.inspection.issues' => 'api_food_safety_inspection_issues',
        'foodSafety.inspection.issueRectify' => 'api_food_safety_inspection_issue_rectify',
        'foodSafety.inspection.remove' => 'api_food_safety_inspection_remove',
        'inventory.get' => 'api_inventory_get',
        'inventory.overview' => 'api_inventory_overview',
        'inventory.save' => 'api_inventory_save',
        'inventory.import' => 'api_inventory_import',
        'dorm.my' => 'api_dorm_my',
        'dorm.pay' => 'api_dorm_pay',
        'dorm.admin.list' => 'api_dorm_admin_list',
        'dorm.admin.preview' => 'api_dorm_admin_preview',
        'dorm.admin.save' => 'api_dorm_admin_save',
        'dorm.admin.delete' => 'api_dorm_admin_delete',
        'dorm.admin.detail' => 'api_dorm_admin_detail',
        'dorm.admin.confirm' => 'api_dorm_admin_confirm',
        'scrap.list' => 'api_scrap_list',
        'scrap.save' => 'api_scrap_save',
        'scrap.remove' => 'api_scrap_remove',
        'goodsLoss.list' => 'api_goods_loss_list',
        'goodsLoss.save' => 'api_goods_loss_save',
        'goodsLoss.remove' => 'api_goods_loss_remove',
        'goodsLoss.paid' => 'api_goods_loss_paid',
        'review.list' => 'api_review_list',
        'review.add' => 'api_review_add',
        'review.reply' => 'api_review_reply',
        'review.remove' => 'api_review_remove',
        'review.setRating' => 'api_review_set_rating',

        'newProduct.list' => 'api_new_product_list',
        'newProduct.save' => 'api_new_product_save',
        'newProduct.remove' => 'api_new_product_remove',
        'raise.list' => 'api_raise_list',
        'raise.submit' => 'api_raise_submit',
        'raise.review' => 'api_raise_review',
        'certificate.list' => 'api_cert_list',
        'certificate.save' => 'api_cert_save',
        'certificate.delete' => 'api_cert_delete',
        'certificate.summary' => 'api_cert_summary',

        'orderSync.config' => 'api_order_sync_config',
        'orderSync.save' => 'api_order_sync_save',
        'orderSync.test' => 'api_order_sync_test',
        'orderSync.run' => 'api_order_sync_run',
        'orderSync.logs' => 'api_order_sync_logs',

        'hrSync.config' => 'api_hr_sync_config',
        'hrSync.save' => 'api_hr_sync_save',
        'hrSync.test' => 'api_hr_sync_test',
        'hrSync.testWebhook' => 'api_hr_sync_test_webhook',
        'hrSync.run' => 'api_hr_sync_run',
        'hrSync.logs' => 'api_hr_sync_logs',
        'hrSync.attendance' => 'api_hr_sync_attendance',
        'hrSync.schedule' => 'api_hr_sync_schedule',

        'ops.summary' => 'api_ops_summary',
        'ops.reminders' => 'api_ops_reminders',
        'ops.reportList' => 'api_ops_report_list',
        'ops.reportGet' => 'api_ops_report_get',
        'ops.syncStatus' => 'api_ops_sync_status',
        'ops.syncRun' => 'api_ops_sync_run',
        'ops.syncLogs' => 'api_ops_sync_logs',
        'ops.syncProbe' => 'api_ops_sync_probe',
        'ops.config' => 'api_ops_config',
        'ops.save' => 'api_ops_config_save',
        'ops.test' => 'api_ops_test',
        'ops.feishuTest' => 'api_ops_feishu_test',
        'ops.run' => 'api_ops_run',
        'ops.logs' => 'api_ops_logs',

        'broadcast.config' => 'api_broadcast_config',
        'broadcast.save' => 'api_broadcast_save',
        'broadcast.queue' => 'api_broadcast_queue',
        'broadcast.pending' => 'api_broadcast_pending',
        'broadcast.mark' => 'api_broadcast_mark',
        'broadcast.sweep' => 'api_broadcast_sweep',
        'broadcast.backfill' => 'api_broadcast_backfill',
        'broadcast.restoreMeal' => 'api_broadcast_restore_meal',
        'broadcast.devboardTest' => 'api_broadcast_devboard_test',

        'order.list' => 'api_order_list',
        'order.get' => 'api_order_get',
        'order.meals' => 'api_order_meals',
        'order.broadcast.queue' => 'api_order_broadcast_queue',
        'order.portalList' => 'api_order_portal_list',
        'order.portalGet' => 'api_order_portal_get',

        'customer.meta' => 'api_customer_query_meta',
        'customer.query' => 'api_customer_query_orders',
        'customer.refresh' => 'api_customer_query_refresh',
        'customer.saveBanner' => 'api_customer_query_save_banner',
        'customer.bannerUpload' => 'api_customer_query_banner_upload',
        'customer.share' => 'api_customer_share',
        'customer.config' => 'api_customer_query_config',

        'backup.export' => 'api_backup_export',
        'backup.restore' => 'api_backup_restore',
        'data.clear' => 'api_data_clear',
        'data.reset' => 'api_data_reset',

        'system.build' => 'api_system_build'
    );
}

/* 版本自检：供 version-check.html 确认线上后端是否已包含本次导入修复 */
function api_system_build($in)
{
    return array(
        'build' => '2026122502',
        'appToken' => true,
        'appPush' => true,
        'cronEntry' => is_file(APP_ROOT . '/cron.php'),
        'taskBatchCard' => function_exists('feishu_webhook_due_batch_payload'),
        'taskCheckAssign' => function_exists('api_task_check_assign'),
        'taskCheckComplete' => function_exists('task_checklist_ensure_complete'),
        'overdueRouteByAssignee' => function_exists('feishu_webhook_scan_reminder_overdue_personal'),
        'attendanceImportRow' => function_exists('attendance_import_row'),
        'salaryImportRow' => function_exists('salary_import_row'),
        'attendanceFeishuMatch' => true,
        'salaryFeishuMatch' => true,
        'orderSync' => function_exists('order_sync_tick'),
        'orderPortal' => function_exists('api_order_portal_list'),
        'orderSyncVersion' => '2026122001',
        'hrSync' => function_exists('hr_sync_tick'),
        'hrSyncVersion' => '2026122501',
        'opsSync' => function_exists('ops_sync_tick'),
        'opsSyncVersion' => '2026120701',
        'opsReminder' => function_exists('api_ops_reminders'),
        'opsReport' => function_exists('api_ops_report_list'),
        'broadcast' => function_exists('broadcast_sweep'),
        'broadcastVersion' => '2026120901',
        'customerQueryVersion' => '2026122301',
        'phpVersion' => PHP_VERSION
    );
}

function api_dispatch($action, $input)
{
    $routes = api_routes();
    if (!isset($routes[$action])) {
        throw new ApiException('接口不存在：' . $action, 'NOT_FOUND', 404);
    }
    $fn = $routes[$action];
    if (!function_exists($fn)) {
        throw new ApiException('接口加载失败：' . $action, 'SERVER_ERROR', 500);
    }
    return call_user_func($fn, $input);
}
