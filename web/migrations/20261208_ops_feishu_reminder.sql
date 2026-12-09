-- 20261208_ops_feishu_reminder.sql
-- 运营通非每日待办飞书群提醒配置
-- Webhook 地址使用 AES-256-GCM 加密后存库；页面不回显完整地址。

CREATE TABLE IF NOT EXISTS ops_feishu_config (
  id TINYINT UNSIGNED NOT NULL DEFAULT 1,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  webhook_enc TEXT NULL,
  window_start VARCHAR(5) NOT NULL DEFAULT '09:00',
  window_end VARCHAR(5) NOT NULL DEFAULT '21:00',
  last_test_at DATETIME NULL,
  last_test_ok TINYINT(1) NOT NULL DEFAULT 0,
  last_test_message VARCHAR(500) NOT NULL DEFAULT '',
  last_error VARCHAR(500) NOT NULL DEFAULT '',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by VARCHAR(40) NOT NULL DEFAULT '',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO ops_feishu_config (id, enabled, window_start, window_end) VALUES (1, 0, '09:00', '21:00');
