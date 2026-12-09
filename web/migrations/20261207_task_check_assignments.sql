-- 20261207_task_check_assignments.sql
-- 任务题库子分类分配：一条记录 = 某期任务下某个子分类指派给某位员工
-- 规则：
-- 1) 同一期任务下，一个子分类只能有一个负责人（唯一键 instance_id + subcategory_id）；
-- 2) 一个员工可被分配多个子分类；
-- 3) 员工提交后，本人该期所有分配记录置为 submitted；
-- 4) 全部负责人提交后，任务实例进入 submitted（待审核）。

CREATE TABLE IF NOT EXISTS task_check_assignments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  instance_id BIGINT UNSIGNED NOT NULL,
  subcategory_id VARCHAR(24) NOT NULL,
  staff_id VARCHAR(16) NOT NULL,
  assigned_by VARCHAR(16) NULL,
  status ENUM('assigned','submitted') NOT NULL DEFAULT 'assigned',
  submitted_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_task_check_assign_sub (instance_id, subcategory_id),
  KEY idx_task_check_assign_staff (instance_id, staff_id),
  KEY idx_task_check_assign_subcat (subcategory_id),
  CONSTRAINT fk_task_check_assign_inst FOREIGN KEY (instance_id) REFERENCES task_instances (id) ON DELETE CASCADE,
  CONSTRAINT fk_task_check_assign_sub FOREIGN KEY (subcategory_id) REFERENCES task_subcategories (id) ON DELETE CASCADE,
  CONSTRAINT fk_task_check_assign_staff FOREIGN KEY (staff_id) REFERENCES staff (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_task_check_assign_by FOREIGN KEY (assigned_by) REFERENCES staff (id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
