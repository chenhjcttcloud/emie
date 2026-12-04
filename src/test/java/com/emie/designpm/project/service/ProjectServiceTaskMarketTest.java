package com.emie.designpm.project.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

import com.emie.designpm.admin.repository.SystemConfigRepository;
import com.emie.designpm.admin.service.UserService;
import com.emie.designpm.entity.DesignerMarketEligibility;
import com.emie.designpm.entity.PointAppeal;
import com.emie.designpm.entity.PointLedger;
import com.emie.designpm.entity.Project;
import com.emie.designpm.entity.SubTask;
import com.emie.designpm.entity.SystemConfig;
import com.emie.designpm.entity.TaskWithdrawal;
import com.emie.designpm.entity.User;
import com.emie.designpm.file.repository.FileRecordRepository;
import com.emie.designpm.file.service.FileArchiveService;
import com.emie.designpm.materialmarket.repository.DesignerMarketEligibilityRepository;
import com.emie.designpm.notification.repository.NotificationRepository;
import com.emie.designpm.notification.service.NotificationWorkflowService;
import com.emie.designpm.points.repository.PointAdjustmentLedgerRepository;
import com.emie.designpm.points.repository.PointAppealRepository;
import com.emie.designpm.points.repository.PointLedgerRepository;
import com.emie.designpm.project.repository.ProjectRepository;
import com.emie.designpm.project.repository.SubTaskDeliveryVersionRepository;
import com.emie.designpm.project.repository.SubTaskRepository;
import com.emie.designpm.project.repository.TaskWithdrawalRepository;
import com.emie.designpm.reference.repository.IpOptionRepository;
import com.emie.designpm.reference.repository.ProductCategoryRepository;
import com.emie.designpm.scoring.repository.ScoringRepository;
import com.emie.designpm.sync.service.SyncQueueService;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.springframework.dao.DataIntegrityViolationException;

class ProjectServiceTaskMarketTest {

    @Test
    void openMarketTaskIsClaimedByCurrentDesigner() {
        Fixture fixture = fixture("market_open");

        fixture.service.taskAccept(
                1L,
                2L,
                Map.of(
                        "currentRole",
                        "designer",
                        "currentUser",
                        "张设计",
                        "currentUserId",
                        "designer-1",
                        "designerUserId",
                        "designer-1"));

        assertEquals("designer-1", fixture.task.getDesignerId());
        assertEquals("张设计", fixture.task.getDesignerName());
        assertEquals("claimed", fixture.task.getAllocationStatus());
        assertEquals("accepted", fixture.task.getStatus());
    }

    @Test
    void withdrawnTaskCannotBeClaimed() {
        Fixture fixture = fixture("withdrawn");

        RuntimeException error = assertThrows(
                RuntimeException.class,
                () -> fixture.service.taskAccept(
                        1L,
                        2L,
                        Map.of(
                                "currentRole",
                                "designer",
                                "currentUser",
                                "张设计",
                                "currentUserId",
                                "designer-1",
                                "designerUserId",
                                "designer-1")));

        assertEquals("该子任务未开放接单", error.getMessage());
    }

    @Test
    void configuredMainTaskLimitBlocksClaimBeforeMutation() {
        Fixture fixture = fixture("market_open");
        fixture.task.setPointRuleCode("A1");
        when(fixture.tasks.countActiveMainTasksByCategory("designer-1", "A")).thenReturn(2L);
        when(fixture.tasks.countActiveMainTasksByCategory("designer-1", "B")).thenReturn(1L);
        SystemConfig limit = new SystemConfig();
        limit.setConfigValue("3");
        when(fixture.configs.findByConfigKey("points.claim.max_main_tasks")).thenReturn(Optional.of(limit));

        RuntimeException error = assertThrows(
                RuntimeException.class,
                () -> fixture.service.taskAccept(
                        1L,
                        2L,
                        Map.of(
                                "currentRole",
                                "designer",
                                "currentUser",
                                "张设计",
                                "currentUserId",
                                "designer-1",
                                "designerUserId",
                                "designer-1")));

        assertEquals("当前设计任务已达接单上限（3个），请完成现有任务后再接单", error.getMessage());
        assertEquals(null, fixture.task.getDesignerId());
    }

    @Test
    void legacySkillTagsDoNotBlockDesignerClaim() {
        Fixture fixture = fixture("market_open");
        fixture.task.setRequiredSkillTagsJson("[\"包装\",\"3D\"]");
        SystemConfig skills = new SystemConfig();
        skills.setConfigValue("[\"包装\"]");
        when(fixture.configs.findByConfigKey("points.user.skills.designer-1")).thenReturn(Optional.of(skills));

        fixture.service.taskAccept(
                1L,
                2L,
                Map.of(
                        "currentRole",
                        "designer",
                        "currentUser",
                        "张设计",
                        "currentUserId",
                        "designer-1",
                        "designerUserId",
                        "designer-1"));
        assertEquals("designer-1", fixture.task.getDesignerId());
    }

    @Test
    void supplyChainWithdrawalRecordsEventWithoutPenaltyOrViolation() {
        ProjectRepository projects = mock(ProjectRepository.class);
        SubTaskRepository tasks = mock(SubTaskRepository.class);
        TaskWithdrawalRepository withdrawals = mock(TaskWithdrawalRepository.class);
        DesignerMarketEligibilityRepository eligibilityRepo = mock(DesignerMarketEligibilityRepository.class);
        PointAdjustmentLedgerRepository adjustments = mock(PointAdjustmentLedgerRepository.class);
        Project project = new Project();
        project.setId(1L);
        project.setStatus("in_progress");
        SubTask task = new SubTask();
        task.setId(2L);
        task.setName("包装采购");
        task.setStatus("accepted");
        task.setDesignerId("supply-1");
        task.setAssigneeRole("supplychain");
        task.setBasePointSnapshot(20d);
        task.setDifficultyMultiplierSnapshot(1.5);
        task.setClaimedAt(LocalDateTime.now().minusHours(3));
        task.setProject(project);
        project.getTasks().add(task);
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(tasks.findByIdForUpdate(2L)).thenReturn(Optional.of(task));
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));

        DefaultSubTaskCommandService service = new DefaultSubTaskCommandService(
                projects,
                tasks,
                mock(ScoringRepository.class),
                mock(SubTaskDeliveryVersionRepository.class),
                mock(UserService.class),
                mock(ProductCategoryRepository.class),
                mock(IpOptionRepository.class),
                mock(SystemConfigRepository.class),
                mock(SyncQueueService.class),
                mock(FileArchiveService.class),
                mock(ProjectAccessService.class),
                mock(NotificationWorkflowService.class));
        service.setTaskWithdrawalRepository(withdrawals);
        service.setMarketEligibilityRepository(eligibilityRepo);
        service.setPointAdjustmentLedgerRepository(adjustments);

        service.withdrawAcceptedTask(1L, 2L, Map.of("currentUserId", "supply-1", "currentUser", "供应链甲"));

        ArgumentCaptor<TaskWithdrawal> captor = ArgumentCaptor.forClass(TaskWithdrawal.class);
        verify(withdrawals).save(captor.capture());
        assertEquals(0, captor.getValue().getPenaltyPoints());
        assertEquals(0d, captor.getValue().getPenaltyRatio());
        assertEquals("负责人退单", captor.getValue().getReason());
        verifyNoInteractions(adjustments, eligibilityRepo);
        assertEquals("pending", task.getStatus());
        assertEquals("market_open", task.getAllocationStatus());
        assertNull(task.getDesignerId());
        assertNull(task.getDesignerName());
        assertNull(task.getClaimedAt());
    }

    @ParameterizedTest
    @CsvSource({"5,0,1", "180,0,1", "180,2,1", "180,2,3"})
    void designerWithdrawalDoesNotAdjustPointsOrEligibility(int elapsedMinutes, int previousViolations, int attempts) {
        ProjectRepository projects = mock(ProjectRepository.class);
        SubTaskRepository tasks = mock(SubTaskRepository.class);
        TaskWithdrawalRepository withdrawals = mock(TaskWithdrawalRepository.class);
        DesignerMarketEligibilityRepository eligibilityRepo = mock(DesignerMarketEligibilityRepository.class);
        PointAdjustmentLedgerRepository adjustments = mock(PointAdjustmentLedgerRepository.class);
        SystemConfigRepository configs = mock(SystemConfigRepository.class);
        DesignerMarketEligibility eligibility = new DesignerMarketEligibility();
        eligibility.setUserId("designer-1");
        eligibility.setViolationCount(previousViolations);
        LocalDateTime suspendedUntil = LocalDateTime.now().plusDays(2);
        eligibility.setSuspendedUntil(suspendedUntil);
        eligibility.setReason("管理员手动暂停");
        eligibility.setUpdatedBy("admin-1");
        when(eligibilityRepo.findByUserIdForUpdate("designer-1")).thenReturn(Optional.of(eligibility));
        Project project = new Project();
        project.setId(1L);
        project.setStatus("in_progress");
        SubTask task = new SubTask();
        task.setId(2L);
        task.setName("包装设计");
        task.setStatus("accepted");
        task.setDesignerId("designer-1");
        task.setAssigneeRole("designer");
        task.setBasePointSnapshot(20d);
        task.setDifficultyMultiplierSnapshot(1.5);
        task.setProject(project);
        project.getTasks().add(task);
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(tasks.findByIdForUpdate(2L)).thenReturn(Optional.of(task));
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));

        DefaultSubTaskCommandService service = new DefaultSubTaskCommandService(
                projects,
                tasks,
                mock(ScoringRepository.class),
                mock(SubTaskDeliveryVersionRepository.class),
                mock(UserService.class),
                mock(ProductCategoryRepository.class),
                mock(IpOptionRepository.class),
                configs,
                mock(SyncQueueService.class),
                mock(FileArchiveService.class),
                mock(ProjectAccessService.class),
                mock(NotificationWorkflowService.class));
        service.setTaskWithdrawalRepository(withdrawals);
        service.setMarketEligibilityRepository(eligibilityRepo);
        service.setPointAdjustmentLedgerRepository(adjustments);

        for (int attempt = 0; attempt < attempts; attempt++) {
            task.setStatus("accepted");
            task.setAllocationStatus("claimed");
            task.setDesignerId("designer-1");
            task.setDesignerName("张设计");
            task.setClaimedAt(LocalDateTime.now().minusMinutes(elapsedMinutes));

            assertEquals(
                    project,
                    service.withdrawAcceptedTask(1L, 2L, Map.of("currentUserId", "designer-1", "currentUser", "张设计")));

            assertEquals("pending", task.getStatus());
            assertEquals("market_open", task.getAllocationStatus());
            assertNull(task.getDesignerId());
            assertNull(task.getDesignerName());
            assertNull(task.getClaimedAt());
        }

        ArgumentCaptor<TaskWithdrawal> captor = ArgumentCaptor.forClass(TaskWithdrawal.class);
        verify(withdrawals, times(attempts)).save(captor.capture());
        for (TaskWithdrawal event : captor.getAllValues()) {
            assertEquals(2L, event.getSubTaskId());
            assertEquals("designer-1", event.getUserId());
            assertTrue(event.getElapsedMinutes() >= elapsedMinutes);
            assertEquals(0d, event.getPenaltyRatio());
            assertEquals(0, event.getPenaltyPoints());
            assertEquals("负责人退单", event.getReason());
        }
        verifyNoInteractions(adjustments, eligibilityRepo, configs);
        assertEquals(previousViolations, eligibility.getViolationCount());
        assertEquals(suspendedUntil, eligibility.getSuspendedUntil());
        assertEquals("管理员手动暂停", eligibility.getReason());
        assertEquals("admin-1", eligibility.getUpdatedBy());
        assertEquals(attempts, project.getLogs().size());
        project.getLogs().forEach(entry -> assertEquals("负责人退单：包装设计", entry.getAction()));
    }

    @ParameterizedTest
    @CsvSource({
        "accepted,other-designer,仅当前负责人可退单",
        "accepted,'',仅当前负责人可退单",
        "pending,designer-1,只有已接单且未交付的任务可以退单",
        "delivered,designer-1,只有已接单且未交付的任务可以退单"
    })
    void withdrawalStillRequiresCurrentAssigneeAndAcceptedStatus(String status, String userId, String error) {
        Fixture fixture = fixture("claimed");
        fixture.task.setStatus(status);
        fixture.task.setDesignerId("designer-1");
        TaskWithdrawalRepository withdrawals = mock(TaskWithdrawalRepository.class);
        DesignerMarketEligibilityRepository eligibilityRepo = mock(DesignerMarketEligibilityRepository.class);
        PointAdjustmentLedgerRepository adjustments = mock(PointAdjustmentLedgerRepository.class);
        fixture.service.setTaskWithdrawalRepository(withdrawals);
        fixture.service.setMarketEligibilityRepository(eligibilityRepo);
        fixture.service.setPointAdjustmentLedgerRepository(adjustments);

        RuntimeException denied = assertThrows(
                RuntimeException.class,
                () -> fixture.service.withdrawAcceptedTask(1L, 2L, Map.of("currentUserId", userId)));

        assertEquals(error, denied.getMessage());
        assertEquals(status, fixture.task.getStatus());
        assertEquals("designer-1", fixture.task.getDesignerId());
        verifyNoInteractions(withdrawals, adjustments, eligibilityRepo, fixture.configs);
    }

    private Fixture fixture(String allocationStatus) {
        ProjectRepository projects = mock(ProjectRepository.class);
        SubTaskRepository tasks = mock(SubTaskRepository.class);
        UserService users = mock(UserService.class);
        FileArchiveService files = mock(FileArchiveService.class);
        NotificationWorkflowService notifications = mock(NotificationWorkflowService.class);
        Project project = new Project();
        project.setId(1L);
        project.setStatus("in_progress");
        SubTask task = new SubTask();
        task.setId(2L);
        task.setName("包装设计");
        task.setStatus("pending");
        task.setAssigneeRole("designer");
        task.setAllocationStatus(allocationStatus);
        task.setProject(project);
        project.getTasks().add(task);
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(tasks.findByIdForUpdate(2L)).thenReturn(Optional.of(task));
        when(projects.saveAndFlush(project)).thenReturn(project);
        when(users.getUserName("designer-1")).thenReturn("张设计");
        SystemConfigRepository configs = mock(SystemConfigRepository.class);
        DefaultSubTaskCommandService service = new DefaultSubTaskCommandService(
                projects,
                tasks,
                mock(ScoringRepository.class),
                mock(SubTaskDeliveryVersionRepository.class),
                users,
                mock(ProductCategoryRepository.class),
                mock(IpOptionRepository.class),
                configs,
                mock(SyncQueueService.class),
                files,
                mock(ProjectAccessService.class),
                notifications);
        return new Fixture(service, task, tasks, configs);
    }

    private record Fixture(
            DefaultSubTaskCommandService service,
            SubTask task,
            SubTaskRepository tasks,
            SystemConfigRepository configs) {}

    @Test
    void deleteProjectPreservesBookedPointsAndNegativeAdjustments() {
        ProjectRepository projects = mock(ProjectRepository.class);
        SubTaskRepository tasks = mock(SubTaskRepository.class);
        ScoringRepository scoring = mock(ScoringRepository.class);
        SubTaskDeliveryVersionRepository versions = mock(SubTaskDeliveryVersionRepository.class);
        TaskWithdrawalRepository withdrawals = mock(TaskWithdrawalRepository.class);
        PointLedgerRepository ledgers = mock(PointLedgerRepository.class);
        PointAppealRepository appeals = mock(PointAppealRepository.class);
        PointAdjustmentLedgerRepository adjustments = mock(PointAdjustmentLedgerRepository.class);
        NotificationRepository notifications = mock(NotificationRepository.class);
        FileRecordRepository files = mock(FileRecordRepository.class);

        Project project = new Project();
        project.setId(1L);
        SubTask t1 = new SubTask();
        t1.setId(10L);
        t1.setProject(project);
        SubTask t2 = new SubTask();
        t2.setId(11L);
        t2.setProject(project);
        when(tasks.findByProjectIdOrderByCreatedAtAsc(1L)).thenReturn(List.of(t1, t2));
        TaskWithdrawal w = new TaskWithdrawal();
        w.setId(100L);
        when(withdrawals.findBySubTaskIdIn(List.of(10L, 11L))).thenReturn(List.of(w));
        PointLedger l1 = new PointLedger();
        l1.setId(200L);
        when(ledgers.findBySubTaskIdIn(List.of(10L, 11L))).thenReturn(List.of(l1));
        PointAppeal a1 = new PointAppeal();
        a1.setId(300L);
        when(appeals.findByPointLedgerIdIn(List.of(200L))).thenReturn(List.of(a1));

        DefaultProjectLifecycleCommandService service = new DefaultProjectLifecycleCommandService(
                projects,
                tasks,
                scoring,
                versions,
                mock(UserService.class),
                mock(ProductCategoryRepository.class),
                mock(IpOptionRepository.class),
                mock(SystemConfigRepository.class),
                mock(SyncQueueService.class),
                mock(FileArchiveService.class),
                mock(ProjectAccessService.class),
                mock(NotificationWorkflowService.class));
        service.setTaskWithdrawalRepository(withdrawals);
        service.setPointLedgerRepository(ledgers);
        service.setPointAppealRepository(appeals);
        service.setPointAdjustmentLedgerRepository(adjustments);
        service.setNotificationRepository(notifications);
        service.setFileRecordRepository(files);

        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        assertThrows(IllegalStateException.class, () -> service.deleteProject(1L));
        when(ledgers.findBySubTaskIdIn(List.of(10L, 11L))).thenReturn(List.of());
        when(adjustments.hasProjectRelated(List.of(), List.of(100L))).thenReturn(true);
        assertThrows(IllegalStateException.class, () -> service.deleteProject(1L));
        verify(projects, never()).deleteById(any());
        verify(ledgers, never()).deleteBySubTaskIds(any());
        verify(adjustments, never()).deleteProjectRelated(any(), any());
    }

    @Test
    void createProjectBumpsMonthSequenceWhenGeneratedCodeIsAlreadyTaken() {
        ProjectRepository projects = mock(ProjectRepository.class);
        UserService users = mock(UserService.class);
        when(users.getUserName(anyString())).thenReturn("企划甲");
        when(users.getUserByUserId(anyString())).thenReturn(plannerUser());
        ProjectService service = new ProjectService(
                projects,
                mock(SubTaskRepository.class),
                mock(SubTaskDeliveryVersionRepository.class),
                users,
                mock(ProductCategoryRepository.class),
                mock(IpOptionRepository.class),
                mock(SyncQueueService.class),
                mock(FileArchiveService.class),
                mock(ProjectAccessService.class),
                mock(NotificationWorkflowService.class),
                mock(ProjectScoringService.class));
        when(projects.countByCreatedAtGreaterThanEqualAndCreatedAtLessThan(any(), any()))
                .thenReturn(0L);

        LocalDateTime now = LocalDateTime.now();
        String taken = String.format("EMIE%04d%02d%04d", now.getYear(), now.getMonthValue(), 1);
        String free = String.format("EMIE%04d%02d%04d", now.getYear(), now.getMonthValue(), 2);
        when(projects.existsByProjectCode(taken)).thenReturn(true);
        when(projects.existsByProjectCode(free)).thenReturn(false);
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(invocation -> {
            Project saved = invocation.getArgument(0);
            saved.setId(99L);
            return saved;
        });

        Project created = service.createProject(regularProjectBody());

        assertEquals(free, created.getProjectCode());
        verify(projects).existsByProjectCode(taken);
        verify(projects).existsByProjectCode(free);
    }

    @Test
    void createProjectConvertsFinalUniqueConflictToChineseBusinessError() {
        ProjectRepository projects = mock(ProjectRepository.class);
        UserService users = mock(UserService.class);
        when(users.getUserName(anyString())).thenReturn("企划甲");
        when(users.getUserByUserId(anyString())).thenReturn(plannerUser());
        ProjectService service = new ProjectService(
                projects,
                mock(SubTaskRepository.class),
                mock(SubTaskDeliveryVersionRepository.class),
                users,
                mock(ProductCategoryRepository.class),
                mock(IpOptionRepository.class),
                mock(SyncQueueService.class),
                mock(FileArchiveService.class),
                mock(ProjectAccessService.class),
                mock(NotificationWorkflowService.class),
                mock(ProjectScoringService.class));
        when(projects.countByCreatedAtGreaterThanEqualAndCreatedAtLessThan(any(), any()))
                .thenReturn(0L);
        // 预检查与保存之间的跨实例竞态：查重通过但保存时唯一索引冲突
        when(projects.existsByProjectCode(anyString())).thenReturn(false);
        when(projects.saveAndFlush(any(Project.class)))
                .thenThrow(new DataIntegrityViolationException("uk_projects_project_code"));

        RuntimeException error =
                assertThrows(RuntimeException.class, () -> service.createProject(regularProjectBody()));

        assertEquals("项目编号生成冲突，请稍后重试", error.getMessage());
    }

    @Test
    void deleteSubTaskCleansWithdrawalAndAdjustmentDataBeforeRemovingSubTask() {
        ProjectRepository projects = mock(ProjectRepository.class);
        SubTaskRepository tasks = mock(SubTaskRepository.class);
        ScoringRepository scoring = mock(ScoringRepository.class);
        SubTaskDeliveryVersionRepository versions = mock(SubTaskDeliveryVersionRepository.class);
        TaskWithdrawalRepository withdrawals = mock(TaskWithdrawalRepository.class);
        PointAdjustmentLedgerRepository adjustments = mock(PointAdjustmentLedgerRepository.class);
        Project project = new Project();
        project.setId(1L);
        project.setStatus("pending_planner");
        SubTask task = new SubTask();
        task.setId(2L);
        task.setName("包装设计");
        task.setStatus("pending");
        task.setProject(project);
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(tasks.findByIdForUpdate(2L)).thenReturn(Optional.of(task));
        TaskWithdrawal withdrawal = new TaskWithdrawal();
        withdrawal.setId(7L);
        when(withdrawals.findBySubTaskIdIn(List.of(2L))).thenReturn(List.of(withdrawal));
        when(scoring.findBySubTaskId(2L)).thenReturn(List.of());
        when(projects.save(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));

        DefaultSubTaskCommandService service = new DefaultSubTaskCommandService(
                projects,
                tasks,
                scoring,
                versions,
                mock(UserService.class),
                mock(ProductCategoryRepository.class),
                mock(IpOptionRepository.class),
                mock(SystemConfigRepository.class),
                mock(SyncQueueService.class),
                mock(FileArchiveService.class),
                mock(ProjectAccessService.class),
                mock(NotificationWorkflowService.class));
        service.setTaskWithdrawalRepository(withdrawals);
        service.setPointAdjustmentLedgerRepository(adjustments);

        service.deleteSubTask(
                1L, 2L, Map.of("currentRole", "admin", "currentUserId", "admin-test", "currentUser", "管理员"));

        // 清理顺序必须满足 FK 依赖：退单调账 → 退单(FK→sub_tasks) → 交付版本(FK→sub_tasks) → 评分 → 子任务
        InOrder order = inOrder(adjustments, withdrawals, versions, scoring, tasks, projects);
        order.verify(adjustments).deleteProjectRelated(List.of(), List.of(7L));
        order.verify(withdrawals).deleteBySubTaskIds(List.of(2L));
        order.verify(versions).deleteBySubTaskIds(List.of(2L));
        order.verify(scoring).deleteAll(List.of());
        order.verify(tasks).delete(task);
        order.verify(projects).save(project);
    }

    @Test
    void deleteSubTaskRejectsWhenTaskIsNoLongerPendingAfterLockReload() {
        ProjectRepository projects = mock(ProjectRepository.class);
        SubTaskRepository tasks = mock(SubTaskRepository.class);
        ScoringRepository scoring = mock(ScoringRepository.class);
        SubTaskDeliveryVersionRepository versions = mock(SubTaskDeliveryVersionRepository.class);
        Project project = new Project();
        project.setId(1L);
        project.setStatus("in_progress");
        // 抢单并发：快照校验通过后、锁内重载时任务已被设计师认领（pending -> accepted）
        SubTask task = new SubTask();
        task.setId(2L);
        task.setName("包装设计");
        task.setStatus("accepted");
        task.setProject(project);
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(tasks.findByIdForUpdate(2L)).thenReturn(Optional.of(task));

        DefaultSubTaskCommandService service = new DefaultSubTaskCommandService(
                projects,
                tasks,
                scoring,
                versions,
                mock(UserService.class),
                mock(ProductCategoryRepository.class),
                mock(IpOptionRepository.class),
                mock(SystemConfigRepository.class),
                mock(SyncQueueService.class),
                mock(FileArchiveService.class),
                mock(ProjectAccessService.class),
                mock(NotificationWorkflowService.class));

        RuntimeException error = assertThrows(
                RuntimeException.class,
                () -> service.deleteSubTask(
                        1L, 2L, Map.of("currentRole", "admin", "currentUserId", "admin-test", "currentUser", "管理员")));

        assertEquals("项目已进入工作流程，无法删除子任务", error.getMessage());
        // 拒绝删除：任何 FK 清理与删除动作都不应发生
        verify(scoring, never()).findBySubTaskId(any());
        verify(versions, never()).deleteBySubTaskIds(any());
        verify(tasks, never()).delete(any());
        verify(projects, never()).save(any());
    }

    @Test
    void deleteSubTaskStillAllowsPendingTaskInInProgressProject() {
        ProjectRepository projects = mock(ProjectRepository.class);
        SubTaskRepository tasks = mock(SubTaskRepository.class);
        ScoringRepository scoring = mock(ScoringRepository.class);
        SubTaskDeliveryVersionRepository versions = mock(SubTaskDeliveryVersionRepository.class);
        Project project = new Project();
        project.setId(1L);
        project.setStatus("in_progress");
        // 与锁内重校验对照：项目已进入工作流程但任务仍为 pending，删除依然允许
        SubTask task = new SubTask();
        task.setId(2L);
        task.setName("包装设计");
        task.setStatus("pending");
        task.setProject(project);
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(tasks.findByIdForUpdate(2L)).thenReturn(Optional.of(task));
        when(scoring.findBySubTaskId(2L)).thenReturn(List.of());
        when(projects.save(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));

        DefaultSubTaskCommandService service = new DefaultSubTaskCommandService(
                projects,
                tasks,
                scoring,
                versions,
                mock(UserService.class),
                mock(ProductCategoryRepository.class),
                mock(IpOptionRepository.class),
                mock(SystemConfigRepository.class),
                mock(SyncQueueService.class),
                mock(FileArchiveService.class),
                mock(ProjectAccessService.class),
                mock(NotificationWorkflowService.class));

        service.deleteSubTask(
                1L, 2L, Map.of("currentRole", "admin", "currentUserId", "admin-test", "currentUser", "管理员"));

        verify(versions).deleteBySubTaskIds(List.of(2L));
        verify(tasks).delete(task);
        verify(projects).save(project);
    }

    @Test
    void deleteSubTaskSkipsWithdrawalCleanupWhenNoWithdrawalsExist() {
        ProjectRepository projects = mock(ProjectRepository.class);
        SubTaskRepository tasks = mock(SubTaskRepository.class);
        ScoringRepository scoring = mock(ScoringRepository.class);
        SubTaskDeliveryVersionRepository versions = mock(SubTaskDeliveryVersionRepository.class);
        TaskWithdrawalRepository withdrawals = mock(TaskWithdrawalRepository.class);
        PointAdjustmentLedgerRepository adjustments = mock(PointAdjustmentLedgerRepository.class);
        Project project = new Project();
        project.setId(1L);
        project.setStatus("pending_planner");
        SubTask task = new SubTask();
        task.setId(2L);
        task.setName("包装设计");
        task.setStatus("pending");
        task.setProject(project);
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(tasks.findByIdForUpdate(2L)).thenReturn(Optional.of(task));
        when(withdrawals.findBySubTaskIdIn(List.of(2L))).thenReturn(List.of());
        when(scoring.findBySubTaskId(2L)).thenReturn(List.of());
        when(projects.save(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));

        DefaultSubTaskCommandService service = new DefaultSubTaskCommandService(
                projects,
                tasks,
                scoring,
                versions,
                mock(UserService.class),
                mock(ProductCategoryRepository.class),
                mock(IpOptionRepository.class),
                mock(SystemConfigRepository.class),
                mock(SyncQueueService.class),
                mock(FileArchiveService.class),
                mock(ProjectAccessService.class),
                mock(NotificationWorkflowService.class));
        service.setTaskWithdrawalRepository(withdrawals);
        service.setPointAdjustmentLedgerRepository(adjustments);

        service.deleteSubTask(
                1L, 2L, Map.of("currentRole", "admin", "currentUserId", "admin-test", "currentUser", "管理员"));

        // 无退单记录：调账与退单清理被空集合守卫跳过，其余 FK 清理顺序保持不变
        verify(adjustments, never()).deleteProjectRelated(any(), any());
        verify(withdrawals, never()).deleteBySubTaskIds(any());
        InOrder order = inOrder(versions, scoring, tasks, projects);
        order.verify(versions).deleteBySubTaskIds(List.of(2L));
        order.verify(scoring).deleteAll(List.of());
        order.verify(tasks).delete(task);
        order.verify(projects).save(project);
    }

    @Test
    void deleteSubTaskSkipsWithdrawalRepositoriesWhenNotInjected() {
        ProjectRepository projects = mock(ProjectRepository.class);
        SubTaskRepository tasks = mock(SubTaskRepository.class);
        ScoringRepository scoring = mock(ScoringRepository.class);
        SubTaskDeliveryVersionRepository versions = mock(SubTaskDeliveryVersionRepository.class);
        Project project = new Project();
        project.setId(1L);
        project.setStatus("pending_planner");
        SubTask task = new SubTask();
        task.setId(2L);
        task.setName("包装设计");
        task.setStatus("pending");
        task.setProject(project);
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(tasks.findByIdForUpdate(2L)).thenReturn(Optional.of(task));
        when(scoring.findBySubTaskId(2L)).thenReturn(List.of());
        when(projects.save(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));

        // 未注入退单/调账仓库：空集合守卫兜底，不 NPE 且其余清理照常执行
        DefaultSubTaskCommandService service = new DefaultSubTaskCommandService(
                projects,
                tasks,
                scoring,
                versions,
                mock(UserService.class),
                mock(ProductCategoryRepository.class),
                mock(IpOptionRepository.class),
                mock(SystemConfigRepository.class),
                mock(SyncQueueService.class),
                mock(FileArchiveService.class),
                mock(ProjectAccessService.class),
                mock(NotificationWorkflowService.class));

        service.deleteSubTask(
                1L, 2L, Map.of("currentRole", "admin", "currentUserId", "admin-test", "currentUser", "管理员"));

        verify(versions).deleteBySubTaskIds(List.of(2L));
        verify(scoring).deleteAll(List.of());
        verify(tasks).delete(task);
        verify(projects).save(project);
    }

    private Map<String, Object> regularProjectBody() {
        Map<String, Object> body = new HashMap<>();
        body.put("type", "regular");
        body.put("currentRole", "admin");
        body.put("currentUserId", "admin-1");
        body.put("currentUser", "管理员");
        body.put("plannerId", "planner-1");
        body.put("productName", "测试产品");
        body.put("deadline", "2026-12-31");
        body.put("productRequirements", "设计要求");
        return body;
    }

    private static User plannerUser() {
        User planner = new User();
        planner.setUserId("planner-1");
        planner.setRole("planner");
        planner.setStatus("active");
        return planner;
    }
}
