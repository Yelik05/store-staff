-- 20261209_task_item_link_subtask_review.sql
-- 1) 题库题目增加「关联链接」：后台可填可改，员工端详情按题目展示，新窗口打开；留空不展示。
-- 2) 子任务（子分类）逐条审批：为分配记录增加审核状态、审核人、审核时间、驳回原因。
-- 说明：本脚本可重复执行；历史数据 link_url 为空、分配记录默认 pending。

SET @db := DATABASE();

-- 题目关联链接
SET @sql := (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE task_check_items ADD COLUMN link_url VARCHAR(500) NOT NULL DEFAULT '''' COMMENT ''关联链接（可选，员工端新窗口打开）'' AFTER description',
  'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'task_check_items' AND COLUMN_NAME = 'link_url');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 子任务审核状态
SET @sql := (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE task_check_assignments ADD COLUMN review_status ENUM(''pending'',''approved'',''rejected'') NOT NULL DEFAULT ''pending'' COMMENT ''子任务审核状态'' AFTER status',
  'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'task_check_assignments' AND COLUMN_NAME = 'review_status');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE task_check_assignments ADD COLUMN reviewed_by VARCHAR(40) NOT NULL DEFAULT '''' COMMENT ''审核人'' AFTER review_status',
  'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'task_check_assignments' AND COLUMN_NAME = 'reviewed_by');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE task_check_assignments ADD COLUMN reviewed_at DATETIME NULL COMMENT ''审核时间'' AFTER reviewed_by',
  'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'task_check_assignments' AND COLUMN_NAME = 'reviewed_at');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE task_check_assignments ADD COLUMN review_note VARCHAR(255) NOT NULL DEFAULT '''' COMMENT ''审核备注 / 驳回原因'' AFTER reviewed_at',
  'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'task_check_assignments' AND COLUMN_NAME = 'review_note');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 待审核子任务查询索引（可选，失败不影响功能）
SET @sql := (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE task_check_assignments ADD KEY idx_task_check_assign_review (instance_id, status, review_status)',
  'SELECT 1')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'task_check_assignments' AND INDEX_NAME = 'idx_task_check_assign_review');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
