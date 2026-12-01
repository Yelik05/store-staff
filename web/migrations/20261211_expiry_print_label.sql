-- 效期打印：打烊到期、味道最佳显示格式、按类别标签模板
ALTER TABLE expiry_print_materials
  ADD COLUMN expiry_mode VARCHAR(10) NOT NULL DEFAULT 'hours' COMMENT 'hours=按小时, closing=打烊到期',
  ADD COLUMN shelf_life_days INT NOT NULL DEFAULT 0 COMMENT '打烊到期天数，0=当日打烊',
  ADD COLUMN ready_hours INT NOT NULL DEFAULT 2 COMMENT '解冻后可用小时数',
  ADD COLUMN display_format VARCHAR(20) NOT NULL DEFAULT 'time' COMMENT 'closing=打烊, time=具体时刻, custom=自定义',
  ADD COLUMN custom_format VARCHAR(60) NOT NULL DEFAULT '' COMMENT '自定义写法，支持 {date} {time} {closing}',
  ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT '' COMMENT '品名后缀状态，如 腌制完成',
  ADD COLUMN label_type VARCHAR(20) NOT NULL DEFAULT 'basic' COMMENT 'basic=基础, marinate=腌制, thaw=解冻产品, thaw_water=解冻出水, sauce=开封';

ALTER TABLE expiry_print_records
  ADD COLUMN expiry_mode VARCHAR(10) NOT NULL DEFAULT 'hours',
  ADD COLUMN label_type VARCHAR(20) NOT NULL DEFAULT 'basic',
  ADD COLUMN best_text VARCHAR(80) NOT NULL DEFAULT '' COMMENT '味道最佳显示文案快照',
  ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT '' COMMENT '品名后缀状态快照',
  ADD COLUMN ready_at DATETIME NULL COMMENT '可用时间（解冻类）';
