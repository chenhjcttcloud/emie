package com.emie.designpm.points.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.emie.designpm.admin.repository.SystemConfigRepository;
import com.emie.designpm.auth.AuthSession;
import com.emie.designpm.entity.PointAdjustmentLedger;
import com.emie.designpm.entity.PointLedger;
import com.emie.designpm.entity.SubTask;
import com.emie.designpm.points.repository.PointAdjustmentLedgerRepository;
import com.emie.designpm.points.repository.PointLedgerRepository;
import com.emie.designpm.points.repository.PointRuleRepository;
import com.emie.designpm.project.repository.SubTaskRepository;
import com.emie.designpm.scoring.repository.ScoringRepository;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.domain.EntityScan;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.autoconfigure.orm.jpa.TestEntityManager;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.test.context.ContextConfiguration;

@DataJpaTest(properties = {"spring.flyway.enabled=false", "spring.jpa.hibernate.ddl-auto=create-drop"})
@ContextConfiguration(classes = PointsBalancePrecisionTest.Persistence.class)
class PointsBalancePrecisionTest {
    @Configuration
    @EnableJpaRepositories(basePackageClasses = PointAdjustmentLedgerRepository.class)
    @EntityScan(basePackageClasses = PointAdjustmentLedger.class)
    static class Persistence {}

    @Autowired
    PointAdjustmentLedgerRepository adjustments;

    @Autowired
    PointLedgerRepository ledgers;

    @Autowired
    TestEntityManager entityManager;

    @Test
    void balancePreservesFractionalCreditsAndDebits() {
        adjustment(1L, 2.5d);
        adjustment(2L, -0.25d);
        assertEquals(2.25d, adjustments.sumPointsByUserId("precision-designer"));
        PointsService service = new PointsService(
                mock(PointRuleRepository.class),
                ledgers,
                mock(ScoringRepository.class),
                adjustments,
                mock(SystemConfigRepository.class));
        assertEquals(2.25d, service.balance("precision-designer"));
    }

    @Test
    void linksAnExistingDebitOnceWithoutChangingTheBalance() {
        long taskId = 101L;
        long otherTaskId = 102L;
        var admin = new AuthSession("admin", "admin", "管理员");
        var planner = new AuthSession("planner", "planner", "企划");
        var tasks = mock(SubTaskRepository.class);
        when(tasks.existsById(taskId)).thenReturn(true);
        when(tasks.findByIdForUpdate(taskId)).thenReturn(Optional.of(new SubTask()));
        when(tasks.findByIdForUpdate(otherTaskId)).thenReturn(Optional.of(new SubTask()));
        var service = new SubTaskManualAdjustmentService(tasks, ledgers, adjustments);
        award(taskId, "precision-designer", "LEGACY:BASE", 10d);
        award(taskId, "precision-designer", "LEGACY_MANUAL:APPROVAL:1", 10d);
        award(taskId, "other-designer", "LEGACY:BASE", 0d);
        var debit = adjustment(1L, -10d);
        var credit = adjustment(2L, 3d);
        var unrelated = adjustment(3L, -10d, "other-designer", "MANUAL");
        var withdrawal = adjustment(4L, -2d, "precision-designer", "TASK_WITHDRAWAL");
        double before = adjustments.sumPointsByUserId("precision-designer");

        assertEquals(
                List.of(debit.getId()),
                service.candidates(taskId, admin).stream()
                        .map(SubTaskManualAdjustmentService.Adjustment::id)
                        .toList());
        assertThrows(SecurityException.class, () -> service.candidates(taskId, planner));
        assertThrows(SecurityException.class, () -> service.link(taskId, debit.getId(), planner));
        for (var invalid : List.of(credit, unrelated, withdrawal)) {
            assertThrows(IllegalArgumentException.class, () -> service.link(taskId, invalid.getId(), admin));
            assertNull(invalid.getSubTaskId());
        }

        service.link(taskId, debit.getId(), admin);
        entityManager.flush();
        entityManager.clear();
        assertEquals(-10d, service.link(taskId, debit.getId(), admin).points());
        assertThrows(IllegalStateException.class, () -> service.link(otherTaskId, debit.getId(), admin));
        var linked = adjustments.findBySourceTypeAndSubTaskIdIn("MANUAL", List.of(taskId));
        debit.setSubTaskId(taskId);
        assertEquals(List.of(debit), linked);
        assertEquals(List.of(), service.candidates(taskId, admin));
        assertEquals(4, adjustments.count());
        assertEquals(before, adjustments.sumPointsByUserId("precision-designer"));
        assertEquals(20d, ledgers.sumPointsByUserId("precision-designer"));
    }

    private void award(long taskId, String userId, String ruleCode, double points) {
        PointLedger row = new PointLedger();
        row.setSubTaskId(taskId);
        row.setUserId(userId);
        row.setRuleCode(ruleCode);
        row.setPoints(points);
        ledgers.saveAndFlush(row);
    }

    private PointAdjustmentLedger adjustment(long sourceId, double points) {
        return adjustment(sourceId, points, "precision-designer", "MANUAL");
    }

    private PointAdjustmentLedger adjustment(long sourceId, double points, String userId, String sourceType) {
        PointAdjustmentLedger row = new PointAdjustmentLedger();
        row.setUserId(userId);
        row.setSourceType(sourceType);
        row.setSourceId(sourceId);
        row.setPoints(points);
        row.setReason("小数余额回归");
        row.setCreatedBy("test-admin");
        row.setCreatedAt(java.time.LocalDateTime.of(2026, 1, 1, 0, 0));
        return adjustments.saveAndFlush(row);
    }
}
