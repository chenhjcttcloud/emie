package com.emie.designpm.entity;

import jakarta.persistence.*;
import java.time.LocalDateTime;
import lombok.Data;

/** Durable receipt: message identity, publication and completion commit together. */
@Data
@Entity
@Table(
        name = "feishu_material_inbox",
        indexes = {
            @Index(name = "idx_feishu_material_pending", columnList = "status,availableAt"),
            @Index(name = "idx_feishu_material_sender", columnList = "senderOpenId,status,availableAt"),
            @Index(name = "idx_feishu_material_batch", columnList = "batchKey")
        })
public class FeishuMaterialInbox {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 128)
    private String messageId;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String payload;

    @Column(length = 128)
    private String senderOpenId;

    @Column(length = 36)
    private String batchKey;

    @Column(nullable = false, length = 20)
    private String status = "pending";

    private Long materialId;
    private String processingToken;
    private LocalDateTime processingAt;
    private String lastError;

    @Column(nullable = false)
    private int attempts;

    @Column(nullable = false)
    private boolean replied;

    @Column(nullable = false)
    private int replyAttempts;

    @Column(nullable = false)
    private LocalDateTime availableAt = LocalDateTime.now();

    @Column(nullable = false)
    private LocalDateTime createdAt = LocalDateTime.now();
}
