package com.emie.designpm.points.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

import com.emie.designpm.auth.AuthSession;
import com.emie.designpm.entity.ActivityLog;
import com.emie.designpm.entity.DesignRequirement;
import com.emie.designpm.entity.PointAdjustmentLedger;
import com.emie.designpm.entity.PointLedger;
import com.emie.designpm.entity.PointRule;
import com.emie.designpm.entity.PointTaskForecast;
import com.emie.designpm.entity.Project;
import com.emie.designpm.entity.SubTask;
import com.emie.designpm.entity.SubTaskDeliveryVersion;
import com.emie.designpm.entity.SubTaskRejectionCycle;
import com.emie.designpm.points.repository.PointLedgerRepository;
import com.emie.designpm.points.repository.PointRuleRepository;
import com.emie.designpm.points.repository.PointTaskForecastRepository;
import com.emie.designpm.scoring.repository.ScoringRepository;
import jakarta.persistence.EntityManager;
import java.time.LocalDateTime;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.domain.EntityScan;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@DataJpaTest(
        properties = {"spring.flyway.enabled=false", "spring.jpa.hibernate.ddl-auto=create-drop"},
        showSql = false)
@ContextConfiguration(classes = PointRuleLifecycleTest.Persistence.class)
class PointRuleLifecycleTest {
    @Configuration
    @EnableJpaRepositories(basePackageClasses = PointRuleRepository.class)
    @EntityScan(basePackageClasses = PointRule.class)
    static class Persistence {}

    @Autowired
    EntityManager entities;

    @Autowired
    PointRuleRepository rules;

    @Autowired
    PointLedgerRepository ledgers;

    @Autowired
    PointTaskForecastRepository forecasts;

    @Autowired
    PlatformTransactionManager transactions;

    @Test
    void permanentDeletionPreservesDisabledRulesReferencedByBusinessOrHistory() {
        List<String> referenced = List.of(
                "TASK",
                "PENDING",
                "DELIVERY",
                "LEDGER",
                "ADJUSTMENT",
                "REQUIREMENT",
                "FORECAST",
                "REJECTION",
                "ACTIVITY");
        referenced.forEach(code -> createRule(code, false));
        createRule("LED", false);

        var project = new Project();
        project.setType("regular");
        project.setDeadline("2026-11-30");
        entities.persist(project);
        var task = new SubTask();
        task.setProject(project);
        task.setName("已绑定积分的任务");
        task.setPlannedDate("2026-11-30");
        task.setPointRuleCode("TASK");
        task.setPendingChangeRuleCode("PENDING");
        entities.persist(task);

        var delivery = new SubTaskDeliveryVersion();
        delivery.setSubTask(task);
        delivery.setVersionNo(1);
        delivery.setSubmissionType("initial");
        delivery.setPointRuleCode("DELIVERY");
        entities.persist(delivery);

        var ledger = new PointLedger();
        ledger.setSubTaskId(task.getId());
        ledger.setUserId("designer-1");
        ledger.setRuleCode("LEDGER:CHANGE:legacy-request");
        ledger.setPoints(1d);
        entities.persist(ledger);

        var adjustment = new PointAdjustmentLedger();
        adjustment.setSourceType("DESIGN_REQUIREMENT");
        adjustment.setSourceId(1L);
        adjustment.setUserId("designer-1");
        adjustment.setRuleCode("ADJUSTMENT");
        adjustment.setPoints(1d);
        adjustment.setReason("旧流水");
        adjustment.setCreatedBy("test-admin");
        entities.persist(adjustment);

        var requirement = new DesignRequirement();
        requirement.setName("已绑定积分的需求");
        requirement.setPointRuleCode("REQUIREMENT");
        entities.persist(requirement);

        var forecast = new PointTaskForecast();
        forecast.setMonthKey("2026-11");
        forecast.setTitle("已绑定积分的预告");
        forecast.setPointRuleCode("FORECAST");
        entities.persist(forecast);

        var cycle = new SubTaskRejectionCycle();
        cycle.setSubTask(task);
        cycle.setSequenceNo(1);
        cycle.setRejectionRole("planner");
        cycle.setRejectedAt(LocalDateTime.of(2026, 11, 10, 9, 0));
        cycle.setPriorTaskStatus("submitted_for_review");
        cycle.setPriorReviewSnapshotJson("{\"rejection\":{\"pointRuleCode\":\"REJECTION\"}}");
        entities.persist(cycle);
        entities.persist(new ActivityLog(
                "已取消的修改",
                "测试企划",
                "planner",
                project,
                "sub_task",
                task.getId(),
                "{\"pendingChangeRuleCode\":\"ACTIVITY\"}",
                null,
                "pendingChangeRuleCode"));
        entities.flush();
        entities.clear();

        var service = pointsService();
        for (String code : referenced) {
            var error = assertThrows(IllegalArgumentException.class, () -> service.deleteRule(code), code);
            assertTrue(error.getMessage().contains("引用"), code);
            assertTrue(rules.findByRuleCode(code).isPresent(), code);
        }
        service.deleteRule(" led ");
        assertTrue(rules.findByRuleCode("LED").isEmpty());
    }

    @Test
    void protectsSystemRulesAndAllowsAnEnabledUnusedCustomRuleToBeDeleted() {
        var service = pointsService();
        for (String code : List.of("M1", "M2", "VIS_V3_05")) {
            createRule(code, true);
            assertThrows(IllegalArgumentException.class, () -> service.deleteRule(code));
        }
        for (String code : List.of("M1", "M2")) {
            assertThrows(
                    IllegalArgumentException.class,
                    () -> service.updateRule(code, 7d, false, null, null, null, null, null, null, null, null, null));
            var rule = rules.findByRuleCode(code).orElseThrow();
            assertTrue(rule.isEnabled());
            assertEquals(1d, rule.getPoints());
        }
        createRule("CUSTOM", true);
        service.deleteRule("CUSTOM");
        assertTrue(rules.findByRuleCode("CUSTOM").isEmpty());
    }

    @Test
    void forecastsValidateNewReferencesAndKeepPreviouslyStoredMissingCodes() {
        var service = new PointProgramOperationsService(forecasts, rules);
        var actor = new AuthSession("planner-1", "planner", "测试企划");
        var legacy = new PointTaskForecast();
        legacy.setMonthKey("2026-11");
        legacy.setTitle("历史预告");
        legacy.setPointRuleCode("MISSING");
        forecasts.saveAndFlush(legacy);
        assertEquals(
                "MISSING",
                service.saveForecast(legacy.getId(), "2026-11", "保留历史编码", "描述", "missing", 1, actor)
                        .getPointRuleCode());
        assertThrows(
                IllegalArgumentException.class,
                () -> service.saveForecast(null, "2026-11", "无效预告", "描述", "MISSING", 1, actor));
        createRule("FORECAST_RULE", true);
        assertEquals(
                "FORECAST_RULE",
                service.saveForecast(null, "2026-11", "有效预告", "描述", " forecast_rule ", 1, actor)
                        .getPointRuleCode());
    }

    @Test
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    void deletionWaitsForAnInFlightRuleBindingBeforeCheckingReferences() throws Exception {
        var transaction = new TransactionTemplate(transactions);
        transaction.executeWithoutResult(status -> createRule("RACING_FORECAST", true));
        var bound = new CountDownLatch(1);
        var startDeletion = new CountDownLatch(1);
        var commitBinding = new CountDownLatch(1);
        var forecastService = new PointProgramOperationsService(forecasts, rules);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var binding = pool.submit(() -> transaction.executeWithoutResult(status -> {
                forecastService.saveForecast(
                        null,
                        "2026-11",
                        "并发绑定",
                        "描述",
                        "RACING_FORECAST",
                        1,
                        new AuthSession("planner-1", "planner", "测试企划"));
                bound.countDown();
                await(commitBinding);
            }));
            await(bound);
            var deletion = pool.submit(() -> transaction.executeWithoutResult(status -> {
                startDeletion.countDown();
                pointsService().deleteRule("RACING_FORECAST");
            }));
            try {
                await(startDeletion);
                assertThrows(TimeoutException.class, () -> deletion.get(150, TimeUnit.MILLISECONDS));
            } finally {
                commitBinding.countDown();
            }
            binding.get(5, TimeUnit.SECONDS);
            var error = assertThrows(ExecutionException.class, () -> deletion.get(5, TimeUnit.SECONDS));
            assertInstanceOf(IllegalArgumentException.class, error.getCause());
            assertTrue(error.getCause().getMessage().contains("引用"));
        }
    }

    private PointsService pointsService() {
        return new PointsService(rules, ledgers, mock(ScoringRepository.class));
    }

    private void createRule(String code, boolean enabled) {
        var rule = new PointRule();
        rule.setRuleCode(code);
        rule.setPoints(1d);
        rule.setEnabled(enabled);
        rules.saveAndFlush(rule);
    }

    private static void await(CountDownLatch latch) {
        try {
            assertTrue(latch.await(5, TimeUnit.SECONDS), "等待并发事务超时");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new AssertionError(error);
        }
    }
}
