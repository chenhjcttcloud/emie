CREATE TABLE feishu_material_inbox (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    message_id VARCHAR(128) NOT NULL,
    payload TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    material_id BIGINT NULL,
    processing_token VARCHAR(255) NULL,
    processing_at DATETIME(6) NULL,
    last_error VARCHAR(255) NULL,
    attempts INT NOT NULL DEFAULT 0,
    replied BIT NOT NULL DEFAULT 0,
    reply_attempts INT NOT NULL DEFAULT 0,
    available_at DATETIME(6) NOT NULL,
    created_at DATETIME(6) NOT NULL,
    CONSTRAINT uk_feishu_material_message UNIQUE (message_id),
    INDEX idx_feishu_material_pending (status, available_at)
);
