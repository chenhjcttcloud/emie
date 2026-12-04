package com.emie.designpm.project.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

import com.emie.designpm.admin.repository.SystemConfigRepository;
import com.emie.designpm.admin.service.UserService;
import com.emie.designpm.entity.PointLedger;
import com.emie.designpm.entity.PointRule;
import com.emie.designpm.entity.Project;
import com.emie.designpm.entity.ScoringRecord;
import com.emie.designpm.entity.SubTask;
import com.emie.designpm.entity.SubTaskDeliveryVersion;
import com.emie.designpm.entity.SubTaskRejectionCycle;
import com.emie.designpm.file.service.FileArchiveService;
import com.emie.designpm.notification.service.NotificationWorkflowService;
import com.emie.designpm.points.repository.PointLedgerRepository;
import com.emie.designpm.points.repository.PointRuleRepository;
import com.emie.designpm.points.service.PointsService;
import com.emie.designpm.project.repository.ProjectRepository;
import com.emie.designpm.project.repository.SubTaskDeliveryVersionRepository;
import com.emie.designpm.project.repository.SubTaskRejectionCycleRepository;
import com.emie.designpm.project.repository.SubTaskRepository;
import com.emie.designpm.reference.repository.IpOptionRepository;
import com.emie.designpm.reference.repository.ProductCategoryRepository;
import com.emie.designpm.scoring.repository.ScoringRepository;
import com.emie.designpm.sync.service.SyncQueueService;
import java.nio.charset.StandardCharsets;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.support.EncodedResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;

class ProjectReviewWorkflowTest {

    private ProjectRepository projects;
    private SubTaskRepository subTasks;
    private ScoringRepository scoring;
    private SubTaskDeliveryVersionRepository deliveryVersions;
    private SystemConfigRepository configs;
    private ProjectAccessService access;
    private NotificationWorkflowService notifications;
    private FileArchiveService files;
    private SubTaskRejectionCycleRepository rejectionCycles;
    private UserService users;
    private DefaultSubTaskCommandService service;
    private ProjectService queryService;

    @BeforeEach
    void setUp() {
        projects = mock(ProjectRepository.class);
        subTasks = mock(SubTaskRepository.class);
        scoring = mock(ScoringRepository.class);
        deliveryVersions = mock(SubTaskDeliveryVersionRepository.class);
        configs = mock(SystemConfigRepository.class);
        access = mock(ProjectAccessService.class);
        notifications = mock(NotificationWorkflowService.class);
        files = mock(FileArchiveService.class);
        users = mock(UserService.class);
        rejectionCycles = mock(SubTaskRejectionCycleRepository.class);
        when(configs.findByConfigKey(anyString())).thenReturn(Optional.empty());
        service = new DefaultSubTaskCommandService(
                projects,
                subTasks,
                scoring,
                deliveryVersions,
                users,
                mock(ProductCategoryRepository.class),
                mock(IpOptionRepository.class),
                configs,
                mock(SyncQueueService.class),
                files,
                access,
                notifications);
        service.setRejectionCycleRepository(rejectionCycles);
        queryService = new ProjectService(
                projects,
                subTasks,
                deliveryVersions,
                users,
                mock(ProductCategoryRepository.class),
                mock(IpOptionRepository.class),
                mock(SyncQueueService.class),
                mock(FileArchiveService.class),
                access,
                notifications,
                new ProjectScoringService(scoring, configs, access));
    }

    @Test
    void publishingAssignedSubTaskSchedulesNotificationForExactAssignee() {
        Project project = projectWithTask("regular", "completed");
        project.getTasks().clear();
        when(projects.findById(1L)).thenReturn(Optional.of(project));
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(users.getUserByUserId("designer-2"))
                .thenReturn(com.emie.designpm.entity.User.builder()
                        .userId("designer-2")
                        .name("设计师乙")
                        .role("designer")
                        .status("active")
                        .build());
        when(users.getUserName("designer-2")).thenReturn("设计师乙");
        when(subTasks.saveAndFlush(any(SubTask.class))).thenAnswer(invocation -> {
            SubTask saved = invocation.getArgument(0);
            saved.setId(22L);
            return saved;
        });
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(invocation -> {
            return invocation.getArgument(0);
        });

        service.addSubTask(
                1L,
                Map.ofEntries(
                        Map.entry("name", "包装延展"),
                        Map.entry("plannedDate", "2026-08-10"),
                        Map.entry("designerId", "designer-2"),
                        Map.entry("assigneeRole", "designer"),
                        Map.entry("pointRuleCode", "A1"),
                        Map.entry("workflowStage", "design"),
                        Map.entry("currentRole", "planner"),
                        Map.entry("currentUserId", "planner-1"),
                        Map.entry("currentUser", "企划甲"),
                        Map.entry("referenceImagesJson", "[]"),
                        Map.entry("attachmentsJson", "[]")));

        verify(notifications)
                .notifyUserAfterCommit(
                        eq("TASK_ASSIGNED"), eq("designer-2"), eq("sub_task"), eq(22L), eq("planner-1"), anyMap());
        verify(subTasks).saveAndFlush(any(SubTask.class));
    }

    @Test
    void createsSubTaskWithoutPointRule() {
        Project project = projectWithTask("regular", "completed");
        project.getTasks().clear();
        when(projects.findById(1L)).thenReturn(Optional.of(project));
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(users.getUserByUserId("designer-2"))
                .thenReturn(com.emie.designpm.entity.User.builder()
                        .userId("designer-2")
                        .name("设计师乙")
                        .role("designer")
                        .status("active")
                        .build());
        when(users.getUserName("designer-2")).thenReturn("设计师乙");
        when(subTasks.saveAndFlush(any(SubTask.class))).thenAnswer(invocation -> {
            SubTask saved = invocation.getArgument(0);
            saved.setId(23L);
            return saved;
        });
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));

        assertThrows(
                IllegalArgumentException.class,
                () -> service.addSubTask(
                        1L,
                        Map.ofEntries(
                                Map.entry("name", "不计积分任务"),
                                Map.entry("plannedDate", "2026-08-10"),
                                Map.entry("designerId", "designer-2"),
                                Map.entry("assigneeRole", "designer"),
                                Map.entry("pointRuleCode", ""),
                                Map.entry("workflowStage", "design"),
                                Map.entry("currentRole", "planner"),
                                Map.entry("currentUserId", "planner-1"),
                                Map.entry("currentUser", "企划甲"),
                                Map.entry("referenceImagesJson", "[]"),
                                Map.entry("attachmentsJson", "[]"))));
        verify(subTasks, never()).saveAndFlush(any(SubTask.class));
    }

    @Test
    void createsNonDesignerSubTaskWithoutBindingPointRule() {
        Project project = projectWithTask("regular", "completed");
        project.getTasks().clear();
        when(projects.findById(1L)).thenReturn(Optional.of(project));
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(users.getUserByUserId("planner-2"))
                .thenReturn(com.emie.designpm.entity.User.builder()
                        .userId("planner-2")
                        .name("企划乙")
                        .role("planner")
                        .status("active")
                        .build());
        when(users.getUserName("planner-2")).thenReturn("企划乙");
        when(subTasks.saveAndFlush(any(SubTask.class))).thenAnswer(invocation -> {
            SubTask saved = invocation.getArgument(0);
            saved.setId(24L);
            return saved;
        });
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));
        PointsService points = mock(PointsService.class);
        service.setPointsService(points);

        service.addSubTask(
                1L,
                Map.ofEntries(
                        Map.entry("name", "企划跟进"),
                        Map.entry("plannedDate", "2026-08-10"),
                        Map.entry("designerId", "planner-2"),
                        Map.entry("assigneeRole", "planner"),
                        Map.entry("workflowStage", "design"),
                        Map.entry("currentRole", "admin"),
                        Map.entry("currentUserId", "admin-1"),
                        Map.entry("currentUser", "管理员甲"),
                        Map.entry("referenceImagesJson", "[]"),
                        Map.entry("attachmentsJson", "[]")));

        ArgumentCaptor<SubTask> task = ArgumentCaptor.forClass(SubTask.class);
        verify(subTasks).saveAndFlush(task.capture());
        assertEquals("planner", task.getValue().getAssigneeRole());
        assertNull(task.getValue().getPointRuleCode());
        verify(points, never()).bindRuleSnapshot(any(), anyString());
    }

    @Test
    void batchesDeliveryVersionsForMultipleTasks() {
        SubTask first = new SubTask();
        first.setId(11L);
        SubTask second = new SubTask();
        second.setId(12L);
        SubTaskDeliveryVersion newer = deliveryVersion(first, 2);
        SubTaskDeliveryVersion older = deliveryVersion(first, 1);
        newer.setExpectedPoints(6d);
        newer.setPointRuleCode("B2");
        newer.setPointRuleDescription("复杂设计");
        newer.setConfirmedAt(java.time.LocalDateTime.of(2026, 9, 3, 10, 0));
        SubTaskDeliveryVersion other = deliveryVersion(second, 1);
        when(deliveryVersions.findBySubTaskIdInOrderBySubTaskIdAscVersionNoDesc(List.of(11L, 12L)))
                .thenReturn(List.of(newer, older, other));

        Map<Long, List<Map<String, Object>>> result = service.getDeliveryVersionsByTaskIds(List.of(11L, 12L));

        assertEquals(
                List.of(2, 1),
                result.get(11L).stream().map(item -> item.get("versionNo")).toList());
        assertEquals(1, result.get(12L).size());
        assertEquals(6d, result.get(11L).getFirst().get("expectedPoints"));
        assertEquals("B2", result.get(11L).getFirst().get("pointRuleCode"));
        assertEquals("复杂设计", result.get(11L).getFirst().get("pointRuleDescription"));
        assertNotNull(result.get(11L).getFirst().get("confirmedAt"));
        verify(deliveryVersions).findBySubTaskIdInOrderBySubTaskIdAscVersionNoDesc(List.of(11L, 12L));
    }

    @Test
    void updatePendingSubTaskCanClearPointRuleSnapshot() {
        Project project = projectWithTask("regular", "pending");
        SubTask task = project.getTasks().get(0);
        task.setPointRuleCode("A1");
        task.setBasePointSnapshot(20d);
        task.setDifficultyMultiplierSnapshot(1.5);
        task.setQualityBonusThresholdSnapshot(90);
        task.setQualityBonusRatioSnapshot(.3);
        task.setQualityTopThresholdSnapshot(97);
        task.setQualityTopRatioSnapshot(.6);
        task.setMaxTotalMultiplierSnapshot(3d);
        task.setCountInPerformanceSnapshot(true);
        PointsService points = mock(PointsService.class);
        service.setPointsService(points);
        when(users.getUserByUserId("designer-1"))
                .thenReturn(com.emie.designpm.entity.User.builder()
                        .userId("designer-1")
                        .name("设计师甲")
                        .role("designer")
                        .status("active")
                        .build());
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));

        service.updateSubTask(
                1L,
                11L,
                Map.of("currentRole", "admin", "currentUserId", "admin-1", "currentUser", "管理员甲", "pointRuleCode", ""));

        assertNull(task.getPointRuleCode());
        assertNull(task.getBasePointSnapshot());
        assertNull(task.getDifficultyMultiplierSnapshot());
        assertNull(task.getCountInPerformanceSnapshot());
        verify(points, never()).bindRuleSnapshot(any(), anyString());
    }

    @Test
    void updateSubTaskNormalizesNullBlankAndAliasAssigneeRoleToDesigner() {
        Project project = projectWithTask("regular", "pending");
        when(users.getUserByUserId("designer-1"))
                .thenReturn(com.emie.designpm.entity.User.builder()
                        .userId("designer-1")
                        .name("设计师甲")
                        .role("designer")
                        .status("active")
                        .build());
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));

        Map<String, Object> nullRole = new java.util.HashMap<>(
                Map.of("currentRole", "admin", "currentUserId", "admin-1", "currentUser", "管理员甲"));
        nullRole.put("assigneeRole", null);
        service.updateSubTask(1L, 11L, nullRole);
        assertEquals("designer", project.getTasks().get(0).getAssigneeRole());

        service.updateSubTask(
                1L,
                11L,
                Map.of("currentRole", "admin", "currentUserId", "admin-1", "currentUser", "管理员甲", "assigneeRole", ""));
        assertEquals("designer", project.getTasks().get(0).getAssigneeRole());

        service.updateSubTask(
                1L,
                11L,
                Map.of(
                        "currentRole",
                        "admin",
                        "currentUserId",
                        "admin-1",
                        "currentUser",
                        "管理员甲",
                        "assigneeRole",
                        "设计师"));
        assertEquals("designer", project.getTasks().get(0).getAssigneeRole());
    }

    @Test
    void correctionBeforeAcceptanceCreatesVersionAndReturnsToAcceptanceQueue() {
        Project project = projectWithTask("channel_custom", "delivered");
        ScoringRecord planner = review(project.getTasks().get(0), "planner", "first");
        planner.setReviewStatus("pending");
        when(projects.findById(1L)).thenReturn(Optional.of(project));
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(scoring.findBySubTaskIdAndRole(11L, "planner")).thenReturn(Optional.of(planner));
        when(scoring.findBySubTaskIdAndRole(11L, "sales")).thenReturn(Optional.empty());
        when(deliveryVersions.findMaxVersionNoBySubTaskId(11L)).thenReturn(1);

        Map<String, Object> body = new java.util.HashMap<>(deliveryBody());
        body.put("changeSummary", "补充源文件并移除错误附件");
        body.put("deliverables", "V2 完整交付");
        service.taskCorrectDelivery(1L, 11L, body);

        assertEquals("submitted_for_review", project.getTasks().get(0).getStatus());
        assertReview(planner, "planner", "first", "pending", null);
        ArgumentCaptor<com.emie.designpm.entity.SubTaskDeliveryVersion> version =
                ArgumentCaptor.forClass(com.emie.designpm.entity.SubTaskDeliveryVersion.class);
        verify(deliveryVersions).save(version.capture());
        assertEquals(2, version.getValue().getVersionNo());
        assertEquals("correction", version.getValue().getSubmissionType());
        assertEquals("补充源文件并移除错误附件", version.getValue().getChangeSummary());
        verify(notifications)
                .notifyUserAfterCommit(
                        eq("TASK_CORRECTED"), eq("planner-1"), eq("sub_task"), eq(11L), eq("designer-1"), anyMap());
        verify(notifications, never())
                .notifyUserAfterCommit(
                        eq("TASK_CORRECTED"), eq("sales-1"), eq("sub_task"), eq(11L), eq("designer-1"), anyMap());
    }

    @ParameterizedTest
    @ValueSource(
            strings = {
                "completed",
                "planner_approved",
                "sales_approved",
                "admin_approved",
                "rejected",
                "revision_requested",
                "accepted",
                "pending"
            })
    void correctionIsBlockedOutsideUnconfirmedDeliveryStates(String status) {
        SubTask task = projectWithTask("channel_custom", status).getTasks().get(0);
        task.setDeliverables("原成果");

        Map<String, Object> body = new java.util.HashMap<>(deliveryBody());
        body.put("changeSummary", "尝试替换文件");

        RuntimeException error = assertThrows(RuntimeException.class, () -> service.taskCorrectDelivery(1L, 11L, body));

        assertEquals("仅企划确认前的已交付任务可以更正", error.getMessage());
        assertEquals(status, task.getStatus());
        assertEquals("原成果", task.getDeliverables());
        verify(deliveryVersions, never()).save(any());
    }

    @ParameterizedTest
    @ValueSource(strings = {"delivered", "submitted_for_review"})
    void onlyCurrentAssigneeCanCorrectDelivery(String status) {
        SubTask task = projectWithTask("regular", status).getTasks().get(0);
        task.setDeliverables("原成果");
        Map<String, Object> body = new java.util.HashMap<>(deliveryBody());
        body.put("currentUserId", "designer-2");
        body.put("changeSummary", "替换他人成果");

        RuntimeException error = assertThrows(RuntimeException.class, () -> service.taskCorrectDelivery(1L, 11L, body));

        assertEquals("仅当前子任务负责人可修正交付", error.getMessage());
        assertEquals(status, task.getStatus());
        assertEquals("原成果", task.getDeliverables());
        verify(deliveryVersions, never()).save(any());
    }

    @ParameterizedTest
    @CsvSource({"initial, false", "redelivery, false", "revision, true", "revision, false"})
    void eachDeliveryRoundCanBeCorrectedRepeatedlyBeforeConfirmation(String submissionType, boolean withPoints) {
        Project project = projectWithTask("regular", "accepted");
        SubTask task = project.getTasks().get(0);
        task.setPointRuleCode("A1");
        task.setBasePointSnapshot(20d);
        boolean revision = "revision".equals(submissionType);
        String requestId = revision ? "change-request-1" : null;
        String ruleCode = revision ? (withPoints ? "B2" : null) : "A1";
        double expectedPoints = revision ? (withPoints ? 8d : 0d) : 20d;
        if (revision) {
            task.setPendingChangeBonusRequestId(requestId);
            task.setPendingChangeRuleCode(ruleCode);
            task.setPendingChangeBonusPoints(expectedPoints);
            task.setPendingChangeBonusReason("本轮修改要求");
        }
        PointsService points = mock(PointsService.class);
        service.setPointsService(points);
        when(points.baseAlreadyAwarded(task)).thenReturn(revision);
        List<SubTaskDeliveryVersion> versions = new ArrayList<>();
        SubTaskDeliveryVersion earlier = deliveryVersion(task, 1);
        earlier.setDeliverables("前轮成果");
        earlier.setReferenceImagesJson("前轮图片快照");
        earlier.setAttachmentsJson("前轮附件快照");
        if (revision) earlier.setConfirmedAt(java.time.LocalDateTime.of(2026, 10, 1, 9, 0));
        if (!"initial".equals(submissionType)) versions.add(earlier);
        when(deliveryVersions.findMaxVersionNoBySubTaskId(11L)).thenAnswer(invocation -> versions.size());
        when(deliveryVersions.save(any(SubTaskDeliveryVersion.class))).thenAnswer(invocation -> {
            SubTaskDeliveryVersion version = invocation.getArgument(0);
            if (!versions.contains(version)) {
                version.setId((long) versions.size() + 1);
                versions.add(version);
            }
            return version;
        });
        when(deliveryVersions.findFirstBySubTaskIdOrderByVersionNoDesc(11L))
                .thenAnswer(invocation -> Optional.of(versions.get(versions.size() - 1)));
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(projects.save(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));

        Map<String, Object> body = new java.util.HashMap<>(deliveryBody());
        body.put("deliverables", "本轮提交成果");
        body.put("referenceImagesJson", "[{\"name\":\"round.png\",\"url\":\"/api/files/download/round.png\"}]");
        body.put("attachmentsJson", "[{\"name\":\"round.pdf\",\"url\":\"/api/files/download/round.pdf\"}]");
        if ("initial".equals(submissionType)) service.taskDeliver(1L, 11L, body);
        else service.taskRedeliver(1L, 11L, body);
        SubTaskDeliveryVersion original = versions.get(versions.size() - 1);
        String originalImages = original.getReferenceImagesJson();
        String originalAttachments = original.getAttachmentsJson();
        assertEquals(submissionType, original.getSubmissionType());

        body.put("changeSummary", "第一次更正说明");
        body.put("deliverables", "第一次更正成果");
        body.put("referenceImagesJson", "[{\"name\":\"corrected.png\",\"url\":\"/api/files/download/corrected.png\"}]");
        body.put("attachmentsJson", "[]");
        service.taskCorrectDelivery(1L, 11L, body);
        SubTaskDeliveryVersion firstCorrection = versions.get(versions.size() - 1);
        String firstCorrectionImages = firstCorrection.getReferenceImagesJson();
        body.put("changeSummary", "第二次更正说明");
        body.put("deliverables", "第二次更正成果");
        body.put("referenceImagesJson", "[]");
        service.taskCorrectDelivery(1L, 11L, body);
        SubTaskDeliveryVersion latest = versions.get(versions.size() - 1);

        assertEquals("submitted_for_review", task.getStatus());
        assertEquals(original.getVersionNo() + 2, latest.getVersionNo());
        assertEquals("本轮提交成果", original.getDeliverables());
        assertEquals(originalImages, original.getReferenceImagesJson());
        assertEquals(originalAttachments, original.getAttachmentsJson());
        assertEquals("第一次更正成果", firstCorrection.getDeliverables());
        assertEquals(firstCorrectionImages, firstCorrection.getReferenceImagesJson());
        assertEquals("[]", firstCorrection.getAttachmentsJson());
        assertEquals("前轮成果", earlier.getDeliverables());
        assertEquals("前轮图片快照", earlier.getReferenceImagesJson());
        assertEquals("前轮附件快照", earlier.getAttachmentsJson());
        assertEquals("第二次更正成果", latest.getDeliverables());
        assertEquals("[]", latest.getReferenceImagesJson());
        assertEquals(requestId, task.getPendingChangeBonusRequestId());
        for (SubTaskDeliveryVersion version : List.of(original, firstCorrection, latest)) {
            assertEquals(requestId, version.getPointRequestId());
            assertEquals(ruleCode, version.getPointRuleCode());
            assertEquals(expectedPoints, version.getExpectedPoints());
            assertNull(version.getConfirmedAt());
        }
        assertEquals("correction", firstCorrection.getSubmissionType());
        assertEquals("correction", latest.getSubmissionType());
        assertEquals("第二次更正说明", latest.getChangeSummary());
        verify(points, never()).awardBaseSubmission(any(), nullable(SubTaskDeliveryVersion.class), anyString());
        verify(points, never()).awardPendingChangeBonus(any(), nullable(SubTaskDeliveryVersion.class), anyString());
        verify(points, never()).awardLegacyManualApproval(any(), any(), anyDouble(), anyString());

        service.taskApprove(
                1L,
                11L,
                Map.of(
                        "currentRole",
                        "planner",
                        "currentUserId",
                        "planner-1",
                        "expectedDeliveryVersionId",
                        latest.getId()));
        assertEquals("completed", task.getStatus());
        assertNotNull(latest.getConfirmedAt());
        int savedVersions = versions.size();
        assertThrows(RuntimeException.class, () -> service.taskCorrectDelivery(1L, 11L, body));
        assertEquals(savedVersions, versions.size());
        assertEquals("第二次更正成果", task.getDeliverables());
        InOrder lockOrder = inOrder(projects, subTasks);
        for (int operation = 0; operation < 5; operation++) {
            lockOrder.verify(projects).findByIdForUpdate(1L);
            lockOrder.verify(subTasks).findByIdForUpdate(11L);
        }
    }

    @Test
    void rejectedTaskRedeliveryResetsReviewsAndPreservesNewDeliveryVersion() {
        Project project = projectWithTask("channel_custom", "accepted");
        ScoringRecord planner = review(project.getTasks().get(0), "planner", "first");
        planner.setReviewStatus("rejected");
        planner.setComment("请补充源文件");
        ScoringRecord sales = review(project.getTasks().get(0), "sales", "second");
        sales.setReviewStatus("waiting");
        when(projects.findById(1L)).thenReturn(Optional.of(project));
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(projects.save(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(scoring.findBySubTaskIdAndRole(11L, "planner")).thenReturn(Optional.of(planner));
        when(scoring.findBySubTaskIdAndRole(11L, "sales")).thenReturn(Optional.of(sales));
        when(deliveryVersions.findMaxVersionNoBySubTaskId(11L)).thenReturn(1);

        Map<String, Object> body = new java.util.HashMap<>(deliveryBody());
        body.put("changeSummary", "补交源文件");
        service.taskRedeliver(1L, 11L, body);

        assertEquals("submitted_for_review", project.getTasks().get(0).getStatus());
        assertReview(planner, "planner", "first", "rejected", null);
        assertReview(sales, "sales", "second", "waiting", null);
        ArgumentCaptor<com.emie.designpm.entity.SubTaskDeliveryVersion> version =
                ArgumentCaptor.forClass(com.emie.designpm.entity.SubTaskDeliveryVersion.class);
        verify(deliveryVersions).save(version.capture());
        assertEquals(2, version.getValue().getVersionNo());
        assertEquals("redelivery", version.getValue().getSubmissionType());
        assertEquals("补交源文件", version.getValue().getChangeSummary());
    }

    @Test
    void plannerApprovalCompletesChannelTaskAndAwardsBase() {
        Project project = projectWithTask("channel_custom", "submitted_for_review");
        PointsService points = mock(PointsService.class);
        service.setPointsService(points);
        when(projects.findById(1L)).thenReturn(Optional.of(project));
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(projects.save(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));

        service.taskApprove(
                1L,
                11L,
                Map.of(
                        "currentRole",
                        "planner",
                        "currentUserId",
                        "planner-1",
                        "currentUser",
                        "企划甲",
                        "comments",
                        "验收通过"));

        assertEquals("completed", project.getTasks().get(0).getStatus());
        verify(points)
                .awardBaseSubmission(
                        same(project.getTasks().get(0)), nullable(SubTaskDeliveryVersion.class), anyString());
        verify(scoring, never()).save(any());
        verify(notifications, never())
                .notifyUser(eq("REVIEW_PENDING"), eq("sales-1"), eq("sub_task"), eq(11L), eq("system"), anyMap());
    }

    @Test
    void regularPlannerApprovalCompletesWithoutNotifyingAdmins() {
        Project project = projectWithTask("regular", "submitted_for_review");
        project.getTasks().get(0).setAssigneeRole(null);
        when(projects.findById(1L)).thenReturn(Optional.of(project));
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(projects.save(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));

        service.taskApprove(
                1L,
                11L,
                Map.of(
                        "currentRole",
                        "planner",
                        "currentUserId",
                        "planner-1",
                        "currentUser",
                        "企划甲",
                        "comments",
                        "验收通过"));

        assertEquals("completed", project.getTasks().get(0).getStatus());
        verify(scoring, never()).save(any());
        verify(notifications, never()).notifyRoleAfterCommit(any(), any(), any(), any(), any(), anyMap());
    }

    @Test
    void plannerRejectionDoesNotBookPoints() {
        Project project = projectWithTask("channel_custom", "planner_approved");
        when(projects.findById(1L)).thenReturn(Optional.of(project));
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));

        service.taskReject(
                1L,
                11L,
                Map.of(
                        "currentRole",
                        "planner",
                        "currentUserId",
                        "planner-1",
                        "currentUser",
                        "销售甲",
                        "comments",
                        "二审需修改",
                        "requiredCompletionDate",
                        "2026-08-15"));

        assertEquals("rejected", project.getTasks().get(0).getStatus());
        verify(scoring, never()).save(any());
        assertEquals("sub_task", project.getLogs().get(0).getEntityType());
    }

    @Test
    void paidRejectionKeepsBasePointsAndClearsBonusWhenCancelled() {
        Project project = projectWithTask("regular", "delivered");
        SubTask task = project.getTasks().get(0);
        var submittedVersion = new SubTaskDeliveryVersion();
        submittedVersion.setId(71L);
        submittedVersion.setDeliverables("本轮上传成果");
        when(deliveryVersions.findFirstBySubTaskIdOrderByVersionNoDesc(11L)).thenReturn(Optional.of(submittedVersion));
        task.setAssigneeRole("designer");
        task.setPointRuleCode("BASE");
        task.setBasePointSnapshot(5d);
        PointsService points = mock(PointsService.class);
        service.setPointsService(points);
        doAnswer(invocation -> {
                    SubTask snapshot = invocation.getArgument(0);
                    snapshot.setPointRuleCode("BONUS");
                    snapshot.setBasePointSnapshot(3d);
                    return null;
                })
                .when(points)
                .bindRuleSnapshot(any(SubTask.class), eq("BONUS"));
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(i -> i.getArgument(0));
        when(projects.save(any(Project.class))).thenAnswer(i -> i.getArgument(0));
        when(rejectionCycles.save(any(SubTaskRejectionCycle.class))).thenAnswer(i -> {
            SubTaskRejectionCycle cycle = i.getArgument(0);
            if (cycle.getId() == null) cycle.setId(201L);
            return cycle;
        });
        service.taskReject(
                1L,
                11L,
                Map.of(
                        "currentRole",
                        "planner",
                        "currentUserId",
                        "planner-1",
                        "comments",
                        "新增修改范围",
                        "requiredCompletionDate",
                        "2026-10-10",
                        "withPoints",
                        true,
                        "pointRuleCode",
                        "BONUS"));
        assertEquals("BONUS", task.getPendingChangeRuleCode());
        assertEquals(3d, task.getPendingChangeBonusPoints());
        assertTrue(project.getLogs().get(0).getAfterData().contains("\"withPoints\":true"));
        assertTrue(project.getLogs().get(0).getAfterData().contains("\"points\":3.0"));
        SubTaskRejectionCycle cycle = mockingDetails(rejectionCycles).getInvocations().stream()
                .filter(i -> i.getMethod().getName().equals("save"))
                .map(i -> (SubTaskRejectionCycle) i.getArgument(0))
                .findFirst()
                .orElseThrow();
        assertTrue(cycle.getPriorReviewSnapshotJson().contains("\"deliveryVersionId\":71"));
        assertTrue(cycle.getPriorReviewSnapshotJson().contains("本轮上传成果"));
        assertTrue(cycle.getPriorReviewSnapshotJson().contains("\"points\":3.0"));
        when(rejectionCycles.findById(201L)).thenReturn(Optional.of(cycle));
        when(rejectionCycles.findFirstBySubTaskIdAndStatusOrderBySequenceNoDesc(11L, "ACTIVE"))
                .thenReturn(Optional.of(cycle));
        service.taskCancelReject(1L, 11L, 201L, Map.of("currentRole", "planner", "currentUserId", "planner-1"));
        assertNull(task.getPendingChangeBonusRequestId());
        assertNull(task.getPendingChangeBonusPoints());
        assertEquals("delivered", task.getStatus());
    }

    @Test
    void cancellingPlannerRejectionRestoresTaskState() {
        Project project = projectWithTask("channel_custom", "planner_approved");
        SubTask task = project.getTasks().get(0);
        task.setPlannedDate("2026-08-01");
        task.setReviewComments("一审通过");
        when(projects.save(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(rejectionCycles.findFirstBySubTaskIdOrderBySequenceNoDesc(11L)).thenReturn(Optional.empty());
        when(rejectionCycles.save(any(SubTaskRejectionCycle.class))).thenAnswer(invocation -> {
            SubTaskRejectionCycle cycle = invocation.getArgument(0);
            if (cycle.getId() == null) cycle.setId(201L);
            return cycle;
        });
        service.taskReject(
                1L,
                11L,
                Map.of(
                        "currentRole",
                        "planner",
                        "currentUserId",
                        "planner-1",
                        "currentUser",
                        "销售甲",
                        "comments",
                        "二审需修改",
                        "requiredCompletionDate",
                        "2026-08-15"));
        ArgumentCaptor<SubTaskRejectionCycle> cycleCaptor = ArgumentCaptor.forClass(SubTaskRejectionCycle.class);
        verify(rejectionCycles).save(cycleCaptor.capture());
        SubTaskRejectionCycle cycle = cycleCaptor.getValue();
        when(rejectionCycles.findById(201L)).thenReturn(Optional.of(cycle));
        when(rejectionCycles.findFirstBySubTaskIdAndStatusOrderBySequenceNoDesc(11L, "ACTIVE"))
                .thenReturn(Optional.of(cycle));

        service.taskCancelReject(
                1L, 11L, 201L, Map.of("currentRole", "planner", "currentUserId", "planner-1", "currentUser", "销售甲"));

        assertEquals("planner_approved", task.getStatus());
        assertEquals("2026-08-01", task.getPlannedDate());
        assertEquals("一审通过", task.getReviewComments());
        verify(scoring, never()).save(any());
    }

    @Test
    void cancelRejectionIsRejectedAfterAssigneeStartsRevision() {
        Project project = projectWithTask("regular", "rejected");
        SubTaskRejectionCycle cycle = new SubTaskRejectionCycle();
        cycle.setId(202L);
        cycle.setSubTask(project.getTasks().get(0));
        cycle.setSequenceNo(1);
        cycle.setStatus("ACTIVE");
        cycle.setRejectionRole("planner");
        cycle.setPriorTaskStatus("delivered");
        when(rejectionCycles.findById(202L)).thenReturn(Optional.of(cycle));

        project.getTasks().get(0).setStatus("accepted");
        RuntimeException error = assertThrows(
                RuntimeException.class,
                () -> service.taskCancelReject(
                        1L,
                        11L,
                        202L,
                        Map.of("currentRole", "planner", "currentUserId", "planner-1", "currentUser", "企划甲")));

        assertTrue(error.getMessage().contains("已开始修改"));
        verify(rejectionCycles, never()).save(any());
    }

    @Test
    void regularAdminCannotPerformSubtaskReview() {
        Project project = projectWithTask("regular", "planner_approved");
        project.getTasks().get(0).setWorkflowStage("bulk");
        when(projects.findById(1L)).thenReturn(Optional.of(project));
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(projects.save(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));

        assertThrows(
                RuntimeException.class,
                () -> service.taskApprove(
                        1L,
                        11L,
                        Map.of(
                                "currentRole",
                                "admin",
                                "currentUserId",
                                "admin-1",
                                "currentUser",
                                "管理员甲",
                                "comments",
                                "二审通过")));

        assertEquals("planner_approved", project.getTasks().get(0).getStatus());
        verify(scoring, never()).save(any());
    }

    @Test
    void projectOnlyCompletesAfterBulkStageTasksAreComplete() {
        Project project = projectWithTask("regular", "completed");
        project.getTasks().get(0).setWorkflowStage("design");
        assertEquals("in_progress", ProjectService.computeProjectStatusStatic(project));

        project.getTasks().get(0).setWorkflowStage("bulk");
        assertEquals("completed", ProjectService.computeProjectStatusStatic(project));
    }

    @Test
    void deliveryLocksProjectBeforeTaskAndRejectsTaskFromAnotherProject() {
        Project project = projectWithTask("regular", "accepted");
        Project otherProject = new Project();
        otherProject.setId(2L);
        SubTask foreignTask = project.getTasks().get(0);
        foreignTask.setProject(otherProject);
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(subTasks.findByIdForUpdate(11L)).thenReturn(Optional.of(foreignTask));

        RuntimeException error =
                assertThrows(RuntimeException.class, () -> service.taskDeliver(1L, 11L, deliveryBody()));

        assertEquals("子任务不属于当前项目", error.getMessage());
        InOrder lockOrder = inOrder(projects, subTasks);
        lockOrder.verify(projects).findByIdForUpdate(1L);
        lockOrder.verify(subTasks).findByIdForUpdate(11L);
        verify(deliveryVersions, never()).save(any());
    }

    @Test
    void designerDeliveryQueuesAcceptanceWithoutBookingPoints() {
        Project project = projectWithTask("regular", "accepted");
        project.getTasks().get(0).setAssigneeRole("designer");
        PointsService points = mock(PointsService.class);
        service.setPointsService(points);
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(deliveryVersions.findMaxVersionNoBySubTaskId(11L)).thenReturn(0);

        service.taskDeliver(1L, 11L, deliveryBody());

        assertEquals("submitted_for_review", project.getTasks().get(0).getStatus());
        assertNotNull(project.getTasks().get(0).getSubmittedForReviewAt());
        verify(points, never()).awardBaseSubmission(any(), nullable(SubTaskDeliveryVersion.class), anyString());
    }

    @Test
    void plannerAcceptanceAwardsPointsOnce() {
        Project project = projectWithTask("regular", "submitted_for_review");
        PointsService points = mock(PointsService.class);
        service.setPointsService(points);
        SubTaskDeliveryVersion version = deliveryVersion(project.getTasks().get(0), 1);
        version.setId(101L);
        when(deliveryVersions.findFirstBySubTaskIdOrderByVersionNoDesc(11L)).thenReturn(Optional.of(version));
        when(projects.save(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));

        service.taskApprove(
                1L,
                11L,
                Map.of(
                        "currentRole",
                        "planner",
                        "currentUserId",
                        "planner-1",
                        "currentUser",
                        "企划甲",
                        "expectedDeliveryVersionId",
                        101L,
                        "comments",
                        "验收通过"));

        assertEquals("completed", project.getTasks().get(0).getStatus());
        assertTrue(project.getLogs().get(0).getAfterData().contains("\"reviewComments\":\"验收通过\""));
        Map<String, Object> delivery = new LinkedHashMap<>();
        delivery.put("id", version.getId());
        delivery.put("expectedPoints", version.getExpectedPoints());
        delivery.put("confirmedAt", version.getConfirmedAt().toString());
        SubTaskPointView.enrich(11L, List.of(delivery), List.of(), Map.of(), project.getLogs());
        assertEquals("验收通过", delivery.get("reviewComments"));
        verify(points)
                .awardBaseSubmission(
                        same(project.getTasks().get(0)), nullable(SubTaskDeliveryVersion.class), anyString());
        service.taskApprove(1L, 11L, Map.of("currentRole", "planner", "currentUserId", "planner-1"));
        verify(points, times(1)).awardBaseSubmission(any(), nullable(SubTaskDeliveryVersion.class), anyString());
        verify(deliveryVersions, times(1)).findFirstBySubTaskIdOrderByVersionNoDesc(11L);
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(longs = {100L})
    void plannerCannotConfirmAnUnseenUpdatedDelivery(Long expectedVersionId) {
        Project project = projectWithTask("regular", "submitted_for_review");
        SubTask task = project.getTasks().get(0);
        task.setDeliverables("设计师最新成果");
        task.setReviewComments("原验收备注");
        task.setPendingChangeBonusRequestId("change-request-1");
        task.setPendingChangeRuleCode("B2");
        task.setPendingChangeBonusPoints(8d);
        PointsService points = mock(PointsService.class);
        service.setPointsService(points);
        SubTaskDeliveryVersion latest = deliveryVersion(task, 2);
        latest.setId(102L);
        when(deliveryVersions.findFirstBySubTaskIdOrderByVersionNoDesc(11L)).thenReturn(Optional.of(latest));
        Map<String, Object> body = new java.util.HashMap<>();
        body.put("currentRole", "planner");
        body.put("currentUserId", "planner-1");
        body.put("comments", "验收通过");
        if (expectedVersionId != null) body.put("expectedDeliveryVersionId", expectedVersionId);

        RuntimeException error = assertThrows(RuntimeException.class, () -> service.taskApprove(1L, 11L, body));

        assertEquals("成果已更新，请重新查看最新成果后确认", error.getMessage());
        assertEquals("submitted_for_review", task.getStatus());
        assertNull(task.getCompletedAt());
        assertNull(task.getActualDate());
        assertEquals("设计师最新成果", task.getDeliverables());
        assertEquals("原验收备注", task.getReviewComments());
        assertEquals("change-request-1", task.getPendingChangeBonusRequestId());
        assertEquals("B2", task.getPendingChangeRuleCode());
        assertEquals(8d, task.getPendingChangeBonusPoints());
        assertNull(latest.getConfirmedAt());
        assertNull(latest.getConfirmedBy());
        assertNull(latest.getExpectedPoints());
        assertTrue(project.getLogs().isEmpty());
        verifyNoInteractions(points, notifications);
        verify(deliveryVersions, never()).save(any());
        verify(projects, never()).save(any());
        verify(projects, never()).saveAndFlush(any());
        InOrder lockOrder = inOrder(projects, subTasks, deliveryVersions);
        lockOrder.verify(projects).findByIdForUpdate(1L);
        lockOrder.verify(subTasks).findByIdForUpdate(11L);
        lockOrder.verify(deliveryVersions).findFirstBySubTaskIdOrderByVersionNoDesc(11L);
    }

    @Test
    void legacyTaskWithoutDeliveryVersionCanStillBeConfirmedWithNullVersionId() {
        Project project = projectWithTask("regular", "submitted_for_review");
        PointsService points = mock(PointsService.class);
        service.setPointsService(points);
        when(projects.save(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));
        Map<String, Object> body = new java.util.HashMap<>();
        body.put("currentRole", "planner");
        body.put("currentUserId", "planner-1");
        body.put("expectedDeliveryVersionId", null);

        service.taskApprove(1L, 11L, body);

        assertEquals("completed", project.getTasks().get(0).getStatus());
        verify(points).awardBaseSubmission(same(project.getTasks().get(0)), isNull(), eq("planner-1"));
        verify(deliveryVersions, never()).save(any());
    }

    @Test
    void legacyDesignerTaskUsesManualPointsAndDoesNotAwardSelectedRejectionBonus() {
        Project project = projectWithTask("regular", "submitted_for_review");
        SubTask task = project.getTasks().get(0);
        task.setAssigneeRole("designer");
        task.setCreatedAt(java.time.LocalDateTime.of(2026, 9, 30, 23, 59));
        task.setPendingChangeBonusRequestId("change-1");
        task.setPendingChangeBonusPoints(8d);
        task.setPendingChangeRuleCode("D30_8");
        PointsService points = mock(PointsService.class);
        service.setPointsService(points);
        SubTaskDeliveryVersion version = deliveryVersion(task, 2);
        version.setId(102L);
        when(deliveryVersions.findFirstBySubTaskIdOrderByVersionNoDesc(11L)).thenReturn(Optional.of(version));
        when(projects.save(any(Project.class))).thenAnswer(i -> i.getArgument(0));

        service.taskApprove(
                1L,
                11L,
                Map.of(
                        "currentRole",
                        "planner",
                        "currentUserId",
                        "planner-1",
                        "manualPoints",
                        12.5,
                        "expectedDeliveryVersionId",
                        102L));

        verify(points).awardLegacyManualApproval(same(task), same(version), eq(12.5d), eq("planner-1"));
        verify(points, never()).awardBaseSubmission(any(), nullable(SubTaskDeliveryVersion.class), anyString());
        verify(points, never()).awardPendingChangeBonus(any(), nullable(SubTaskDeliveryVersion.class), anyString());
        assertNull(task.getPendingChangeBonusRequestId());
        assertEquals("completed", task.getStatus());
        assertTrue(project.getLogs().get(0).getAfterData().contains("\"manualPoints\":12.5"));
    }

    @Test
    void confirmationCompletesMissingPointSnapshotBeforeWritingLedger() {
        Project project = projectWithTask("regular", "submitted_for_review");
        SubTask task = project.getTasks().get(0);
        task.setPointRuleCode("D30_45");
        task.setBasePointSnapshot(2d);
        PointsService points = mock(PointsService.class);
        service.setPointsService(points);
        SubTaskDeliveryVersion version = deliveryVersion(task, 1);
        version.setId(101L);
        when(deliveryVersions.findFirstBySubTaskIdOrderByVersionNoDesc(11L)).thenReturn(Optional.of(version));
        when(deliveryVersions.save(any())).thenAnswer(i -> i.getArgument(0));
        when(projects.save(any(Project.class))).thenAnswer(i -> i.getArgument(0));

        service.taskApprove(
                1L,
                11L,
                Map.of("currentRole", "planner", "currentUserId", "planner-1", "expectedDeliveryVersionId", 101L));

        assertEquals(2d, version.getExpectedPoints());
        assertEquals("D30_45", version.getPointRuleCode());
        assertEquals("planner-1", version.getConfirmedBy());
        assertNotNull(version.getConfirmedAt());
        verify(points).awardBaseSubmission(same(task), same(version), eq("planner-1"));
        verify(deliveryVersions).save(same(version));
    }

    @Test
    void taskCreatedOnRuleStartDateKeepsRuleBasedScoring() {
        Project project = projectWithTask("regular", "submitted_for_review");
        project.getTasks().get(0).setCreatedAt(java.time.LocalDateTime.of(2026, 10, 1, 0, 0));
        PointsService points = mock(PointsService.class);
        service.setPointsService(points);
        when(projects.save(any(Project.class))).thenAnswer(i -> i.getArgument(0));

        service.taskApprove(1L, 11L, Map.of("currentRole", "planner", "currentUserId", "planner-1"));

        verify(points)
                .awardBaseSubmission(
                        same(project.getTasks().get(0)), nullable(SubTaskDeliveryVersion.class), anyString());
        verify(points, never())
                .awardLegacyManualApproval(any(), nullable(SubTaskDeliveryVersion.class), anyDouble(), anyString());
    }

    @Test
    void regularPlannerAcceptanceCompletesWithoutAdminReview() {
        Project project = projectWithTask("regular", "planner_approved");
        PointsService points = mock(PointsService.class);
        service.setPointsService(points);
        when(projects.save(any(Project.class))).thenAnswer(invocation -> invocation.getArgument(0));

        assertThrows(
                RuntimeException.class,
                () -> service.taskApprove(
                        1L,
                        11L,
                        Map.of(
                                "currentRole",
                                "admin",
                                "currentUserId",
                                "admin-1",
                                "currentUser",
                                "管理员甲",
                                "comments",
                                "验收通过")));

        assertEquals("planner_approved", project.getTasks().get(0).getStatus());
        verify(points, never()).awardBaseSubmission(any(), nullable(SubTaskDeliveryVersion.class), anyString());
        verify(points, never()).awardQualityCompletion(any());
    }

    @Test
    void paidRevisionRequiresPlannerSelectionAndOnlyAwardsAfterConfirmedResubmission() {
        Project project = projectWithTask("channel_custom", "completed");
        project.setStatus("completed");
        SubTask task = project.getTasks().get(0);
        task.setAssigneeRole("designer");
        task.setPointRuleCode("original");
        task.setBasePointSnapshot(2.5d);
        task.setCompletedAt(java.time.LocalDateTime.now());
        task.setActualDate("2026-09-01");
        PointsService points = mock(PointsService.class);
        service.setPointsService(points);
        doAnswer(invocation -> {
                    SubTask revision = invocation.getArgument(0);
                    revision.setPointRuleCode("D30_8");
                    revision.setBasePointSnapshot(15d);
                    return null;
                })
                .when(points)
                .bindRuleSnapshot(any(SubTask.class), eq("D30_8"));
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(i -> i.getArgument(0));
        when(projects.save(any(Project.class))).thenAnswer(i -> i.getArgument(0));
        String request = "fa8dc57e-0902-4fc7-8a6d-aee662a6369d";
        Map<String, Object> modification = Map.of(
                "currentRole",
                "planner",
                "currentUserId",
                "planner-1",
                "requestId",
                request,
                "reason",
                "增加原创设计",
                "changeReferenceImagesJson",
                "[{\"name\":\"修改参考.png\",\"url\":\"/api/files/download/change.png\",\"storedName\":\"change.png\"}]",
                "changeAttachmentsJson",
                "[{\"name\":\"修改说明.pdf\",\"url\":\"/api/files/download/change.pdf\",\"storedName\":\"change.pdf\"}]",
                "withPoints",
                true,
                "pointRuleCode",
                "D30_8");
        service.requestChangeBonus(1L, 11L, modification);
        service.requestChangeBonus(1L, 11L, modification);
        assertEquals("revision_requested", task.getStatus());
        assertNull(task.getCompletedAt());
        assertNull(task.getActualDate());
        assertEquals("in_progress", project.getStatus());
        assertEquals("original", task.getPointRuleCode());
        assertEquals(2.5d, task.getBasePointSnapshot());
        assertEquals("D30_8", task.getPendingChangeRuleCode());
        assertEquals(15d, task.getPendingChangeBonusPoints());
        assertTrue(task.getPendingChangeReferenceImagesJson().contains("修改参考.png"));
        assertTrue(task.getPendingChangeAttachmentsJson().contains("修改说明.pdf"));
        verify(files).bindFilesFromJson(task.getPendingChangeAttachmentsJson(), "sub_task", 11L);
        assertTrue(project.getLogs().getFirst().getAfterData().contains("changeAttachmentsJson"));
        assertTrue(project.getLogs().get(0).getAfterData().contains("\"pointRequestId\":\"" + request + "\""));
        assertTrue(project.getLogs().get(0).getAfterData().contains("\"points\":15.0"));
        assertThrows(RuntimeException.class, () -> service.taskRedeliver(1L, 11L, deliveryBody()));
        service.taskConfirmRevision(1L, 11L, deliveryBody());
        service.taskRedeliver(1L, 11L, deliveryBody());
        verify(points, never()).awardBaseSubmission(any(), nullable(SubTaskDeliveryVersion.class), anyString());
        verify(points, never()).awardPendingChangeBonus(any(), nullable(SubTaskDeliveryVersion.class), anyString());
        service.taskReject(
                1L,
                11L,
                Map.of(
                        "currentRole",
                        "planner",
                        "currentUserId",
                        "planner-1",
                        "comments",
                        "补充内容",
                        "requiredCompletionDate",
                        "2026-10-10"));
        assertEquals(request, task.getPendingChangeBonusRequestId());
        service.taskConfirmRevision(1L, 11L, deliveryBody());
        service.taskRedeliver(1L, 11L, deliveryBody());
        service.taskApprove(1L, 11L, Map.of("currentRole", "planner", "currentUserId", "planner-1"));
        service.taskApprove(1L, 11L, Map.of("currentRole", "planner", "currentUserId", "planner-1"));
        assertEquals("completed", task.getStatus());
        assertEquals("[]", task.getPendingChangeReferenceImagesJson());
        assertEquals("[]", task.getPendingChangeAttachmentsJson());
        verify(points, times(1))
                .awardPendingChangeBonus(same(task), nullable(SubTaskDeliveryVersion.class), anyString());
        verify(points, times(1)).awardBaseSubmission(same(task), isNull(), anyString());
    }

    @Test
    void unpaidRevisionDoesNotSelectRuleAndUnauthorizedPlannerCannotModifyOrConfirm() {
        Project project = projectWithTask("regular", "completed");
        SubTask task = project.getTasks().get(0);
        task.setAssigneeRole("designer");
        PointsService points = mock(PointsService.class);
        service.setPointsService(points);
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(i -> i.getArgument(0));
        assertThrows(
                IllegalArgumentException.class,
                () -> service.requestChangeBonus(
                        1L, 11L, Map.of("currentRole", "planner", "currentUserId", "another-planner")));
        service.requestChangeBonus(
                1L,
                11L,
                Map.of(
                        "currentRole",
                        "planner",
                        "currentUserId",
                        "planner-1",
                        "requestId",
                        "fa8dc57e-0902-4fc7-8a6d-aee662a6369d",
                        "reason",
                        "调整文字",
                        "withPoints",
                        false));
        assertEquals(0d, task.getPendingChangeBonusPoints());
        assertEquals("[]", task.getPendingChangeAttachmentsJson());
        assertNull(task.getPendingChangeRuleCode());
        verify(points, never()).bindRuleSnapshot(any(), anyString());
        task.setStatus("submitted_for_review");
        assertThrows(
                RuntimeException.class,
                () -> service.taskApprove(
                        1L, 11L, Map.of("currentRole", "planner", "currentUserId", "another-planner")));
        assertThrows(
                RuntimeException.class,
                () -> service.taskApprove(1L, 11L, Map.of("currentRole", "sales", "currentUserId", "sales-1")));
    }

    @Test
    void modificationAttachmentsAreValidatedAndKeptSeparateFromDeliveredFiles() throws Exception {
        Project project = projectWithTask("regular", "completed");
        SubTask task = project.getTasks().getFirst();
        task.setAssigneeRole("designer");
        task.setAttachmentsJson("[{\"name\":\"原交付.pdf\",\"url\":\"/original.pdf\"}]");
        String deliveredFiles = task.getAttachmentsJson();
        service.setPointsService(mock(PointsService.class));
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(i -> i.getArgument(0));
        List<Map<String, String>> attachments = new ArrayList<>();
        attachments.add(Map.of("name", "blocked.exe", "url", "/blocked.exe"));
        attachments.add(Map.of("name", "not-uploaded.pdf"));
        for (int i = 1; i <= 6; i++) {
            attachments.add(Map.of("name", "需求" + i + ".pdf", "url", "/change-" + i + ".pdf"));
        }
        service.requestChangeBonus(
                1L,
                11L,
                Map.of(
                        "currentRole", "planner",
                        "currentUserId", "planner-1",
                        "requestId", "fa8dc57e-0902-4fc7-8a6d-aee662a6369d",
                        "reason", "补充尺寸文件",
                        "changeAttachmentsJson",
                                new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(attachments)));

        var cleaned =
                new com.fasterxml.jackson.databind.ObjectMapper().readTree(task.getPendingChangeAttachmentsJson());
        assertEquals(5, cleaned.size());
        assertEquals("需求1.pdf", cleaned.get(0).get("name").asText());
        assertEquals("需求5.pdf", cleaned.get(4).get("name").asText());
        assertEquals(deliveredFiles, task.getAttachmentsJson());
        verify(files).bindFilesFromJson(task.getPendingChangeAttachmentsJson(), "sub_task", 11L);
        assertTrue(project.getLogs().getFirst().getAfterData().contains("需求5.pdf"));
        assertFalse(project.getLogs().getFirst().getAfterData().contains("blocked.exe"));
    }

    @Test
    void changeAttachmentMigrationPreservesExistingTasksAndDefaultsTheirRequirementsToEmpty() throws Exception {
        try (var connection = DriverManager.getConnection("jdbc:h2:mem:task_change_attachments;MODE=MySQL");
                var statement = connection.createStatement()) {
            statement.execute("CREATE TABLE sub_tasks (id BIGINT PRIMARY KEY, attachments_json LONGTEXT)");
            statement.execute("INSERT INTO sub_tasks (id, attachments_json) VALUES (11, '[original]')");
            ScriptUtils.executeSqlScript(
                    connection,
                    new EncodedResource(
                            new ClassPathResource("db/migration/V103__task_change_attachments.sql"),
                            StandardCharsets.UTF_8));
            try (var rows = statement.executeQuery("SELECT * FROM sub_tasks WHERE id = 11")) {
                assertTrue(rows.next());
                assertEquals("[original]", rows.getString("attachments_json"));
                assertEquals("[]", rows.getString("pending_change_attachments_json"));
            }
        }
    }

    @Test
    void completedTaskCannotBypassModificationByDirectResubmission() {
        projectWithTask("regular", "completed");
        assertThrows(RuntimeException.class, () -> service.taskDeliver(1L, 11L, deliveryBody()));
        assertThrows(RuntimeException.class, () -> service.taskRedeliver(1L, 11L, deliveryBody()));
        verify(deliveryVersions, never()).save(any());
    }

    @ParameterizedTest(name = "{0} / {2} awards {3} points")
    @MethodSource("visualRevisionCases")
    void visualRevisionUsesTheBoundRuleFromRequestThroughLedger(
            String ruleCode, double expectedBase, String tier, double expectedRevision, PointRule catalogRule) {
        Project project = projectWithTask("regular", "completed");
        SubTask task = project.getTasks().getFirst();
        task.setCreatedAt(LocalDateTime.of(2026, 10, 2, 10, 0));
        PointRuleRepository rules = mock(PointRuleRepository.class);
        PointLedgerRepository ledgers = mock(PointLedgerRepository.class);
        PointsService points = new PointsService(rules, ledgers, scoring);
        service.setPointsService(points);
        when(rules.findByRuleCode(ruleCode)).thenReturn(Optional.of(catalogRule));
        when(rules.findByRuleCodeForBinding(ruleCode)).thenReturn(Optional.of(catalogRule));
        points.bindNewTaskRuleSnapshot(task, ruleCode);
        assertEquals(expectedBase, task.getBasePointSnapshot());
        assertEquals(catalogRule.getSmallChangeNote(), task.getSmallChangeNoteSnapshot());
        assertEquals(catalogRule.getLargeChangeNote(), task.getLargeChangeNoteSnapshot());
        points.awardBaseSubmission(task);
        String baseLedgerCode = ruleCode + ":BASE";
        verify(ledgers)
                .save(argThat(
                        ledger -> baseLedgerCode.equals(ledger.getRuleCode()) && ledger.getPoints() == expectedBase));
        when(ledgers.existsByUserIdAndSubTaskIdAndRuleCode("designer-1", 11L, baseLedgerCode))
                .thenReturn(true);
        clearInvocations(ledgers);

        // Even a later directory edit must leave the already-bound task amounts intact.
        PointRule edited = new PointRule();
        edited.setRuleCode(ruleCode);
        edited.setDescription(catalogRule.getDescription());
        edited.setPoints(99d);
        edited.setSmallChangePoints(98d);
        edited.setLargeChangePoints(97d);
        when(rules.findByRuleCode(ruleCode)).thenReturn(Optional.of(edited));
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(i -> i.getArgument(0));
        when(projects.save(any(Project.class))).thenAnswer(i -> i.getArgument(0));
        when(deliveryVersions.save(any(SubTaskDeliveryVersion.class))).thenAnswer(i -> {
            SubTaskDeliveryVersion version = i.getArgument(0);
            version.setId(71L);
            version.setSubmittedAt(LocalDateTime.of(2026, 11, 9, 10, 0));
            return version;
        });

        String requestId = "fa8dc57e-0902-4fc7-8a6d-aee662a6369d";
        Map<String, Object> request = Map.of(
                "currentRole",
                "planner",
                "currentUserId",
                "planner-1",
                "requestId",
                requestId,
                "reason",
                "新版修改验收",
                "changeTier",
                tier,
                "points",
                10000,
                "withPoints",
                false,
                "pointRuleCode",
                "D30_11");
        service.requestChangeBonus(1L, 11L, request);
        assertEquals(expectedRevision, task.getPendingChangeBonusPoints());
        assertEquals(expectedRevision > 0 ? ruleCode : null, task.getPendingChangeRuleCode());
        service.taskConfirmRevision(1L, 11L, deliveryBody());
        service.taskRedeliver(1L, 11L, deliveryBody());
        ArgumentCaptor<SubTaskDeliveryVersion> submitted = ArgumentCaptor.forClass(SubTaskDeliveryVersion.class);
        verify(deliveryVersions).save(submitted.capture());
        SubTaskDeliveryVersion version = submitted.getValue();
        assertEquals(expectedRevision, version.getExpectedPoints());
        assertEquals(requestId, version.getPointRequestId());
        verify(ledgers, never()).save(any());

        when(deliveryVersions.findFirstBySubTaskIdOrderByVersionNoDesc(11L)).thenReturn(Optional.of(version));
        Map<String, Object> confirmation =
                Map.of("currentRole", "planner", "currentUserId", "planner-1", "expectedDeliveryVersionId", "71");
        service.taskApprove(1L, 11L, confirmation);
        service.taskApprove(1L, 11L, confirmation);
        assertNotNull(version.getConfirmedAt());
        assertNull(task.getPendingChangeBonusRequestId());
        assertEquals(expectedBase, task.getBasePointSnapshot());
        if (expectedRevision > 0) {
            ArgumentCaptor<PointLedger> award = ArgumentCaptor.forClass(PointLedger.class);
            verify(ledgers, times(1)).save(award.capture());
            assertEquals(expectedRevision, award.getValue().getPoints());
            assertEquals(ruleCode + ":CHANGE:" + requestId, award.getValue().getRuleCode());
            assertEquals(71L, award.getValue().getDeliveryVersionId());
        } else {
            verify(ledgers, never()).save(any());
        }
        when(deliveryVersions.existsBySubTaskIdAndPointRequestIdAndConfirmedAtIsNotNull(11L, requestId))
                .thenReturn(true);
        service.requestChangeBonus(1L, 11L, request);
        assertEquals("completed", task.getStatus());
        assertNull(task.getPendingChangeBonusRequestId());
    }

    @Test
    void visualRevisionRequiresAnExplicitValidTierEvenWithALegacyRuleSelection() {
        Project project = projectWithTask("regular", "completed");
        SubTask task = project.getTasks().getFirst();
        task.setPointRuleCode("VIS_V3_11");
        task.setSmallChangePointsSnapshot(1d);
        task.setLargeChangePointsSnapshot(3d);
        service.setPointsService(
                new PointsService(mock(PointRuleRepository.class), mock(PointLedgerRepository.class), scoring));
        Map<String, Object> request = new LinkedHashMap<>(Map.of(
                "currentRole",
                "planner",
                "currentUserId",
                "planner-1",
                "requestId",
                "fa8dc57e-0902-4fc7-8a6d-aee662a6369d",
                "reason",
                "修改图案",
                "withPoints",
                true,
                "pointRuleCode",
                "D30_11"));
        assertThrows(IllegalArgumentException.class, () -> service.requestChangeBonus(1L, 11L, request));
        request.put("changeTier", "other");
        assertThrows(IllegalArgumentException.class, () -> service.requestChangeBonus(1L, 11L, request));
        assertEquals("completed", task.getStatus());
        assertNull(task.getPendingChangeBonusRequestId());
        verify(projects, never()).saveAndFlush(any(Project.class));
    }

    @Test
    void ordinaryEditKeepsTheRetiredRuleAndItsFrozenBasePoints() {
        SubTask task = projectWithTask("regular", "pending").getTasks().getFirst();
        task.setPointRuleCode("D30_11");
        task.setBasePointSnapshot(15d);
        PointsService points = mock(PointsService.class);
        service.setPointsService(points);
        when(users.getUserByUserId("designer-1"))
                .thenReturn(com.emie.designpm.entity.User.builder()
                        .userId("designer-1")
                        .role("designer")
                        .status("active")
                        .build());
        when(projects.saveAndFlush(any(Project.class))).thenAnswer(i -> i.getArgument(0));
        service.updateSubTask(
                1L,
                11L,
                Map.of(
                        "currentRole",
                        "planner",
                        "currentUserId",
                        "planner-1",
                        "pointRuleCode",
                        "D30_11",
                        "plannedDate",
                        "2026-11-20"));
        assertEquals("2026-11-20", task.getPlannedDate());
        assertEquals("D30_11", task.getPointRuleCode());
        assertEquals(15d, task.getBasePointSnapshot());
        verifyNoInteractions(points);
    }

    @Test
    void legacyDeliveryUsesRetiredRuleWhenNoSnapshotWasEverCaptured() {
        SubTask task =
                projectWithTask("regular", "submitted_for_review").getTasks().getFirst();
        task.setCreatedAt(LocalDateTime.of(2026, 10, 2, 10, 0));
        task.setPointRuleCode("D30_11");
        SubTaskDeliveryVersion version = deliveryVersion(task, 1);
        version.setId(71L);
        version.setSubmittedById("designer-1");
        PointRule retired = new PointRule();
        retired.setRuleCode("D30_11");
        retired.setEnabled(false);
        retired.setPoints(15d);
        PointRuleRepository rules = mock(PointRuleRepository.class);
        PointLedgerRepository ledgers = mock(PointLedgerRepository.class);
        when(rules.findByRuleCode("D30_11")).thenReturn(Optional.of(retired));
        when(deliveryVersions.findFirstBySubTaskIdOrderByVersionNoDesc(11L)).thenReturn(Optional.of(version));
        when(projects.save(any(Project.class))).thenAnswer(i -> i.getArgument(0));
        service.setPointsService(new PointsService(rules, ledgers, scoring));

        service.taskApprove(
                1L,
                11L,
                Map.of("currentRole", "planner", "currentUserId", "planner-1", "expectedDeliveryVersionId", "71"));

        assertEquals(15d, task.getBasePointSnapshot());
        assertEquals(15d, version.getExpectedPoints());
        verify(ledgers)
                .save(argThat(ledger -> "D30_11:BASE".equals(ledger.getRuleCode()) && ledger.getPoints() == 15d));
    }

    private static Stream<Arguments> visualRevisionCases() throws SQLException {
        // Independent expected values transcribed from the workbook's F:H columns, rows 5–34.
        int[][] expected = {
            {4, 1, 3},
            {6, 1, 3},
            {8, 1, 3},
            {2, 1, 3},
            {2, 1, 3},
            {5, 1, 3},
            {4, 1, 3},
            {6, 1, 3},
            {2, 1, 2},
            {20, 3, 6},
            {10, 3, 6},
            {15, 3, 6},
            {5, 1, 3},
            {2, 1, 3},
            {1, 1, 2},
            {4, 1, 2},
            {6, 1, 3},
            {15, 3, 6},
            {20, 3, 6},
            {30, 3, 6},
            {40, 3, 6},
            {20, 1, 3},
            {10, 1, 3},
            {5, 1, 3},
            {5, 1, 2},
            {5, 1, 3},
            {5, 1, 3},
            {4, 1, 3},
            {6, 1, 3},
            {2, 1, 2}
        };
        List<Arguments> cases = new ArrayList<>();
        try (var connection = DriverManager.getConnection("jdbc:h2:mem:visual_points_v3;MODE=MySQL");
                var statement = connection.createStatement()) {
            statement.execute(
                    """
                    CREATE TABLE point_rules (
                      rule_code VARCHAR(80) PRIMARY KEY, category VARCHAR(50), subcategory VARCHAR(50),
                      description VARCHAR(255), points DECIMAL(12,2), quality_bonus_threshold INT,
                      quality_bonus_ratio DECIMAL(12,2), quality_top_threshold INT, quality_top_ratio DECIMAL(12,2),
                      max_total_multiplier DECIMAL(12,2), count_in_performance BOOLEAN, enabled BOOLEAN,
                      created_at TIMESTAMP, updated_at TIMESTAMP
                    )
                    """);
            statement.execute("CREATE TABLE sub_tasks (id BIGINT PRIMARY KEY)");
            ScriptUtils.executeSqlScript(
                    connection,
                    new EncodedResource(
                            new ClassPathResource("db/migration/V99__visual_points_rules_v3.sql"),
                            StandardCharsets.UTF_8));
            try (var rows = statement.executeQuery("SELECT * FROM point_rules ORDER BY rule_code")) {
                for (int i = 0; i < expected.length; i++) {
                    String code = "VIS_V3_%02d".formatted(i + 5);
                    assertTrue(rows.next(), code);
                    assertEquals(code, rows.getString("rule_code"));
                    PointRule rule = new PointRule();
                    rule.setRuleCode(code);
                    rule.setEnabled(rows.getBoolean("enabled"));
                    rule.setDescription(rows.getString("description"));
                    rule.setPoints(rows.getDouble("points"));
                    rule.setSmallChangePoints(rows.getDouble("small_change_points"));
                    rule.setLargeChangePoints(rows.getDouble("large_change_points"));
                    rule.setSmallChangeNote(rows.getString("small_change_note"));
                    rule.setLargeChangeNote(rows.getString("large_change_note"));
                    assertEquals(expected[i][1], rule.getSmallChangePoints(), code + " small");
                    assertEquals(expected[i][2], rule.getLargeChangePoints(), code + " large");
                    cases.add(Arguments.of(code, (double) expected[i][0], "none", 0d, rule));
                    cases.add(Arguments.of(code, (double) expected[i][0], "small", (double) expected[i][1], rule));
                    cases.add(Arguments.of(code, (double) expected[i][0], "large", (double) expected[i][2], rule));
                }
                assertFalse(rows.next(), "The migration should introduce exactly 30 visual rules");
            }
        }
        return cases.stream();
    }

    private Project projectWithTask(String type, String taskStatus) {
        Project project = new Project();
        project.setId(1L);
        project.setType(type);
        project.setStatus("in_progress");
        project.setPlannerId("planner-1");
        project.setPlannerName("企划甲");
        project.setSalesId("sales-1");
        project.setSalesName("销售甲");

        SubTask task = new SubTask();
        task.setId(11L);
        task.setCreatedAt(java.time.LocalDateTime.now());
        task.setName("包装设计");
        task.setStatus(taskStatus);
        task.setAssigneeRole("designer");
        task.setDesignerId("designer-1");
        task.setDesignerName("设计师甲");
        task.setPlannedDate("2026-07-20");
        task.setProject(project);
        project.getTasks().add(task);
        when(projects.findByIdForUpdate(1L)).thenReturn(Optional.of(project));
        when(subTasks.findByIdForUpdate(11L)).thenReturn(Optional.of(task));
        return project;
    }

    private Map<String, Object> deliveryBody() {
        return Map.of(
                "currentRole", "designer",
                "currentUserId", "designer-1",
                "currentUser", "设计师甲",
                "actualDate", "2026-07-15",
                "deliverables", "已交付",
                "referenceImagesJson", "[]",
                "attachmentsJson", "[]",
                "selfScore", 88);
    }

    private SubTaskDeliveryVersion deliveryVersion(SubTask task, int versionNo) {
        SubTaskDeliveryVersion version = new SubTaskDeliveryVersion();
        version.setSubTask(task);
        version.setVersionNo(versionNo);
        version.setSubmissionType("initial");
        version.setSubmittedAt(java.time.LocalDateTime.of(2026, 9, 1, 9, 0));
        return version;
    }

    private ScoringRecord review(SubTask task, String role, String stage) {
        ScoringRecord record = new ScoringRecord();
        record.setId("first".equals(stage) ? 101L : 102L);
        record.setRole(role);
        record.setScoreType(role);
        record.setReviewStage(stage);
        record.setReviewStatus("pending");
        record.setWeight(0.25);
        record.setSubTask(task);
        return record;
    }

    private List<ScoringRecord> savedScoringRecords() {
        ArgumentCaptor<ScoringRecord> captor = ArgumentCaptor.forClass(ScoringRecord.class);
        verify(scoring, times(2)).save(captor.capture());
        return captor.getAllValues();
    }

    private void assertReview(ScoringRecord record, String role, String stage, String status, Integer score) {
        assertEquals(role, record.getRole());
        assertEquals(stage, record.getReviewStage());
        assertEquals(status, record.getReviewStatus());
        assertEquals(score, record.getScore());
        assertNotNull(record.getWeight());
        assertNotNull(record.getSubTask());
    }
}
