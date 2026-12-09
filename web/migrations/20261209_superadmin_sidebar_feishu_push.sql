-- 20261209_superadmin_sidebar_feishu_push.sql
-- 超管后台侧栏改版：飞书推送按类型配置的初始占位（可选执行）
--
-- 说明：
-- 1. 本次改版不新增数据库表、不修改字段；飞书推送配置存放在 store_settings.settings_json。
-- 2. PHP 端 default_settings() 已内置 feishuPush 默认值，未执行本脚本也能正常打开页面。
-- 3. 本脚本仅用于把默认结构显式写入 settings_json，方便运维直接查看/备份；需要 MySQL 5.7+。
-- 4. 执行前请先备份 store_settings 表。

UPDATE `store_settings`
SET `settings_json` = JSON_SET(
  IFNULL(`settings_json`, '{}'),
  '$.feishuPush',
  JSON_OBJECT(
    'configured', FALSE,
    'types', JSON_OBJECT(
      'taskDueSoon', JSON_OBJECT('enabled', FALSE, 'targetType', 'group', 'webhookUrl', '', 'pushHour', '', 'template', ''),
      'noticePublished', JSON_OBJECT('enabled', FALSE, 'targetType', 'group', 'webhookUrl', '', 'pushHour', '', 'template', ''),
      'reminderOverdue', JSON_OBJECT('enabled', FALSE, 'targetType', 'group', 'webhookUrl', '', 'pushHour', '', 'template', ''),
      'expiryDue', JSON_OBJECT('enabled', FALSE, 'targetType', 'group', 'webhookUrl', '', 'pushHour', '', 'template', ''),
      'expiryDaily', JSON_OBJECT('enabled', FALSE, 'targetType', 'group', 'webhookUrl', '', 'pushHour', '', 'template', '')
    )
  )
)
WHERE `id` = 1
  AND (`settings_json` IS NULL OR JSON_EXTRACT(`settings_json`, '$.feishuPush') IS NULL);
