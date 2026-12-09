-- 20261209_broadcast_queue.sql
-- 门店播报设置（配置存于 store_settings.settings_json.broadcast）+ 独立播报队列
-- 仅超级管理员可访问；业务主键 biz_key 去重：
--   order:订单号          美团在线点 / 美团外卖到店自取 / 小程序订单
--   ops:运营通业务键      运营通任务截止前 1 小时仍未完成

CREATE TABLE IF NOT EXISTS broadcast_queue (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  biz_key VARCHAR(160) NOT NULL DEFAULT '' COMMENT '业务主键：order:订单号 / ops:运营通业务键',
  source VARCHAR(32) NOT NULL DEFAULT '' COMMENT '来源：order_meituan_online / order_meituan_pickup / order_miniapp / ops_due_1h',
  ref_id VARCHAR(80) NOT NULL DEFAULT '' COMMENT '业务引用：订单号 / 运营通业务键',
  title VARCHAR(255) NOT NULL DEFAULT '' COMMENT '队列标题',
  content VARCHAR(500) NOT NULL DEFAULT '' COMMENT '渲染后的播报文案',
  status ENUM('pending','playing','done','failed','ignored') NOT NULL DEFAULT 'pending' COMMENT '待播/播报中/已播/失败/已忽略',
  attempts INT NOT NULL DEFAULT 0 COMMENT '播报尝试次数',
  last_error VARCHAR(255) NOT NULL DEFAULT '' COMMENT '失败原因',
  scheduled_at DATETIME NULL COMMENT '计划播报时间',
  played_at DATETIME NULL COMMENT '播报完成时间',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_broadcast_biz_key (biz_key),
  KEY idx_broadcast_status (status, created_at),
  KEY idx_broadcast_source (source),
  KEY idx_broadcast_scheduled (scheduled_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
