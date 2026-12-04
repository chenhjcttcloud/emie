package com.emie.designpm.entity;

import jakarta.persistence.*;
import java.time.LocalDateTime;
import lombok.*;

@Data
@NoArgsConstructor
@Entity
@Table(
        name = "point_adjustment_ledgers",
        uniqueConstraints =
                @UniqueConstraint(
                        name = "uk_point_adjustment_source",
                        columnNames = {"source_type", "source_id"}))
public class PointAdjustmentLedger {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false, length = 100)
    private String userId;

    @Column(name = "source_type", nullable = false, length = 40)
    private String sourceType;

    @Column(name = "source_id", nullable = false)
    private Long sourceId;

    @Column(name = "sub_task_id")
    private Long subTaskId;

    @Column(nullable = false, columnDefinition = "DECIMAL(12,2)")
    private Double points;

    public void setPoints(Integer points) {
        this.points = points == null ? null : points.doubleValue();
    }

    public void setPoints(Double points) {
        this.points = points;
    }

    @Column(nullable = false, length = 500)
    private String reason;

    @Column(name = "created_by", nullable = false, length = 100)
    private String createdBy;

    @Column(length = 80)
    private String ruleCode;

    @Column(length = 255)
    private String ruleDescription;

    private LocalDateTime submittedAt;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;
    /** 会计归属月（P1-4）：月度排行榜/统计与 point_ledgers 统一按 accounting_month 归月；缺省即入账当月。 */
    @Column(name = "accounting_month", length = 7)
    private String accountingMonth;

    @PrePersist
    void c() {
        if (createdAt == null) createdAt = LocalDateTime.now();
        if (accountingMonth == null || accountingMonth.isBlank())
            accountingMonth = java.time.YearMonth.from(createdAt).toString();
    }
}
