package com.emie.designpm.points.service;

import com.emie.designpm.admin.service.PermissionCatalog;
import com.emie.designpm.auth.AuthSession;
import com.emie.designpm.entity.PointAdjustmentLedger;
import com.emie.designpm.points.repository.PointAdjustmentLedgerRepository;
import com.emie.designpm.points.repository.PointLedgerRepository;
import com.emie.designpm.project.repository.SubTaskRepository;
import java.time.LocalDateTime;
import java.util.List;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SubTaskManualAdjustmentService {
    private static final String SOURCE_TYPE = "MANUAL";
    private static final int CANDIDATE_LIMIT = 50;

    private final SubTaskRepository tasks;
    private final PointLedgerRepository awards;
    private final PointAdjustmentLedgerRepository adjustments;

    public SubTaskManualAdjustmentService(
            SubTaskRepository tasks, PointLedgerRepository awards, PointAdjustmentLedgerRepository adjustments) {
        this.tasks = tasks;
        this.awards = awards;
        this.adjustments = adjustments;
    }

    @Transactional(readOnly = true)
    public List<Adjustment> candidates(Long taskId, AuthSession session) {
        requireAdmin(session);
        if (!tasks.existsById(taskId)) throw new IllegalArgumentException("子任务不存在");
        return adjustments
                .findUnlinkedDebitsForSubTask(SOURCE_TYPE, taskId, PageRequest.of(0, CANDIDATE_LIMIT))
                .stream()
                .map(Adjustment::from)
                .toList();
    }

    @Transactional
    public Adjustment link(Long taskId, Long adjustmentId, AuthSession session) {
        requireAdmin(session);
        tasks.findByIdForUpdate(taskId).orElseThrow(() -> new IllegalArgumentException("子任务不存在"));
        PointAdjustmentLedger adjustment =
                adjustments.findByIdForUpdate(adjustmentId).orElseThrow(() -> new IllegalArgumentException("调账记录不存在"));
        if (!SOURCE_TYPE.equals(adjustment.getSourceType()) || adjustment.getPoints() >= 0) {
            throw new IllegalArgumentException("只能关联已有的手动扣分记录");
        }
        if (taskId.equals(adjustment.getSubTaskId())) return Adjustment.from(adjustment);
        if (adjustment.getSubTaskId() != null) throw new IllegalStateException("该扣分记录已关联到其他子任务");
        if (!awards.existsBySubTaskIdAndUserIdAndPointsGreaterThan(taskId, adjustment.getUserId(), 0d)) {
            throw new IllegalArgumentException("该扣分记录的人员没有在此子任务获得积分");
        }
        adjustment.setSubTaskId(taskId);
        return Adjustment.from(adjustment);
    }

    private void requireAdmin(AuthSession session) {
        if (!"admin".equals(PermissionCatalog.normalizeRole(session.role()))) {
            throw new SecurityException("仅管理员可操作");
        }
    }

    public record Adjustment(Long id, Double points, String reason, LocalDateTime createdAt, String userId) {
        private static Adjustment from(PointAdjustmentLedger ledger) {
            return new Adjustment(
                    ledger.getId(), ledger.getPoints(), ledger.getReason(), ledger.getCreatedAt(), ledger.getUserId());
        }
    }
}
