-- Some existing installations already contain the nullable association column.
-- Preserve their data and only add the missing schema objects.
SET @adjustment_column_sql = (
    SELECT IF(COUNT(*) = 0,
        'ALTER TABLE point_adjustment_ledgers ADD COLUMN sub_task_id BIGINT NULL',
        'SELECT 1')
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'point_adjustment_ledgers'
      AND column_name = 'sub_task_id'
);
PREPARE adjustment_column_stmt FROM @adjustment_column_sql;
EXECUTE adjustment_column_stmt;
DEALLOCATE PREPARE adjustment_column_stmt;

SET @adjustment_index_sql = (
    SELECT IF(COUNT(*) = 0,
        'ALTER TABLE point_adjustment_ledgers ADD INDEX idx_point_adjustment_sub_task (sub_task_id, source_type)',
        'SELECT 1')
    FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'point_adjustment_ledgers'
      AND index_name = 'idx_point_adjustment_sub_task'
);
PREPARE adjustment_index_stmt FROM @adjustment_index_sql;
EXECUTE adjustment_index_stmt;
DEALLOCATE PREPARE adjustment_index_stmt;

SET @adjustment_foreign_key_sql = (
    SELECT IF(COUNT(*) = 0,
        'ALTER TABLE point_adjustment_ledgers ADD CONSTRAINT fk_point_adjustment_sub_task FOREIGN KEY (sub_task_id) REFERENCES sub_tasks (id) ON DELETE SET NULL',
        'SELECT 1')
    FROM information_schema.table_constraints
    WHERE constraint_schema = DATABASE()
      AND table_name = 'point_adjustment_ledgers'
      AND constraint_name = 'fk_point_adjustment_sub_task'
      AND constraint_type = 'FOREIGN KEY'
);
PREPARE adjustment_foreign_key_stmt FROM @adjustment_foreign_key_sql;
EXECUTE adjustment_foreign_key_stmt;
DEALLOCATE PREPARE adjustment_foreign_key_stmt;
