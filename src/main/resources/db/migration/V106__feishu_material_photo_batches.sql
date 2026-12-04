ALTER TABLE feishu_material_inbox
    ADD COLUMN sender_open_id VARCHAR(128) NULL,
    ADD COLUMN batch_key VARCHAR(36) NULL,
    ADD INDEX idx_feishu_material_sender (sender_open_id, status, available_at),
    ADD INDEX idx_feishu_material_batch (batch_key);
