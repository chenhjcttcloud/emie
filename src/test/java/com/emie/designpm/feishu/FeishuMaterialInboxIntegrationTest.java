package com.emie.designpm.feishu;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

import com.emie.designpm.admin.repository.UserRepository;
import com.emie.designpm.auth.AuthSessions;
import com.emie.designpm.auth.RedisSessionStore;
import com.emie.designpm.entity.FeishuMaterialInbox;
import com.emie.designpm.entity.FileRecord;
import com.emie.designpm.entity.MaterialMarketItem;
import com.emie.designpm.entity.User;
import com.emie.designpm.feishu.repository.FeishuMaterialInboxRepository;
import com.emie.designpm.feishu.service.FeishuMaterialGateway;
import com.emie.designpm.feishu.service.FeishuMaterialInboxService;
import com.emie.designpm.file.repository.FileRecordRepository;
import com.emie.designpm.materialmarket.repository.MaterialMarketItemRepository;
import com.emie.designpm.notification.service.NotificationBroadcastJobService;
import com.emie.designpm.notification.service.NotificationRetryService;
import com.emie.designpm.sync.service.SyncQueueService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.awt.Color;
import java.awt.Font;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

/** Only the Feishu network boundary is replaced; queue, publishing, files and HTTP use real beans. */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "spring.datasource.url=jdbc:h2:mem:feishu-material-inbox;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
            "spring.datasource.driver-class-name=org.h2.Driver",
            "spring.datasource.username=sa",
            "spring.datasource.password=",
            "spring.jpa.hibernate.ddl-auto=create-drop",
            "spring.jpa.open-in-view=false",
            "spring.flyway.enabled=false",
            "management.health.redis.enabled=false",
            "spring.task.scheduling.enabled=false",
            "app.feishu.sync-worker-enabled=false",
            "app.db.pool.isolation.enabled=false",
            "app.feishu.material-inbox.enabled=true",
            "app.feishu.material-inbox.worker-enabled=false",
            "app.feishu.material-inbox.verification-token=inbox-integration-verification-token",
            "app.feishu.material-inbox.encrypt-key=inbox-integration-encrypt-key",
            "app.feishu.material-inbox.reply-enabled=true"
        })
@ActiveProfiles("test")
class FeishuMaterialInboxIntegrationTest {
    private static final String VERIFICATION_TOKEN = "inbox-integration-verification-token";
    private static final String ENCRYPT_KEY = "inbox-integration-encrypt-key";
    private static final String APP_ID = "cli_test";
    private static final String USER_ID = "inbox-e2e-synthetic-user";
    private static final String OPEN_ID = "ou_inbox_e2e_synthetic";
    private static final String USER_NAME = "素材收集链路测试员";
    private static final String OTHER_USER_ID = "inbox-e2e-other-synthetic-user";
    private static final String OTHER_OPEN_ID = "ou_inbox_e2e_other_synthetic";
    private static final String SOURCE_URL = "https://item.taobao.com/item.htm?id=inbox-synthetic";
    private static final String EVENTS_PATH = "/api/feishu/material-inbox/events";
    private static final Path UPLOADS = temporaryDirectory();
    private static final ObjectMapper JSON = new ObjectMapper();

    @DynamicPropertySource
    static void storageProperties(DynamicPropertyRegistry registry) {
        registry.add("app.upload.dir", () -> UPLOADS.toString());
        registry.add(
                "app.preview.cache-dir", () -> UPLOADS.resolve("preview-cache").toString());
    }

    @Autowired
    TestRestTemplate http;

    @LocalServerPort
    int port;

    @Autowired
    FeishuMaterialInboxService service;

    @Autowired
    FeishuMaterialInboxRepository inbox;

    @Autowired
    MaterialMarketItemRepository materials;

    @Autowired
    FileRecordRepository files;

    @Autowired
    UserRepository users;

    @Autowired
    JdbcTemplate jdbc;

    @MockitoBean
    FeishuMaterialGateway gateway;

    @MockitoBean
    RedisSessionStore redisSessionStore;

    @MockitoBean
    SyncQueueService syncQueueService;

    @MockitoBean
    NotificationRetryService notificationRetryService;

    @MockitoBean
    NotificationBroadcastJobService notificationBroadcastJobService;

    private byte[] image;
    private String token;

    @BeforeEach
    void isolatedSyntheticEmployee() throws Exception {
        inbox.deleteAll();
        materials.deleteAll();
        files.deleteAll();
        users.findByUserId(USER_ID).ifPresent(users::delete);
        users.findByUserId(OTHER_USER_ID).ifPresent(users::delete);
        users.saveAndFlush(User.builder()
                .userId(USER_ID)
                .name(USER_NAME)
                .role("sales")
                .status("active")
                .feishuOpenId(OPEN_ID)
                .build());
        token = AuthSessions.generateToken(USER_ID, "sales", USER_NAME);
        image = sampleImage();
        when(gateway.appId()).thenReturn(APP_ID);
        when(gateway.downloadImage(anyString(), anyString()))
                .thenReturn(new FeishuMaterialGateway.Image(image, "image/png"));
    }

    @AfterEach
    void removeSession() {
        AuthSessions.remove(token);
    }

    @AfterAll
    static void removeTemporaryFiles() throws Exception {
        try (var paths = Files.walk(UPLOADS)) {
            for (Path path : paths.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(path);
        }
    }

    @Test
    void signedImagePublishesUnderEmployeeAndDuplicateDeliveryDoesNotPublishTwice() throws Exception {
        String body = event("om_inbox_image", OPEN_ID, "image", Map.of("image_key", "img_inbox_image"), APP_ID);
        accepted(body);
        accepted(body);
        assertEquals(1, inbox.count(), "Feishu redelivery must be deduplicated before download");

        processReadyInbox();
        processReadyInbox();

        MaterialMarketItem material = onlyMaterial();
        assertEquals(USER_ID, material.getCreatorId());
        assertEquals(USER_NAME, material.getCreatorName());
        assertEquals("free", material.getPostType());
        assertEquals("done", onlyJob().getStatus());
        assertEquals(material.getId(), onlyJob().getMaterialId());
        assertTrue(onlyJob().isReplied());
        assertEquals(1, files.count());
        FileRecord file = files.findAll().getFirst();
        assertEquals(USER_ID, file.getOwnerUserId());
        assertEquals("material_market", file.getTargetType());
        assertEquals(material.getId(), file.getTargetId());
        assertArrayEquals(image, Files.readAllBytes(UPLOADS.resolve(file.getStoredName())));
        assertMaterialVisibleAndImageDownloadable(material, file);
        verify(gateway, times(1)).downloadImage("om_inbox_image", "img_inbox_image");
        verify(gateway, times(1))
                .reply(eq("om_inbox_image"), contains(material.getId().toString()));
    }

    @Test
    void richTextRetainsDescriptionSourceAndRealImage() throws Exception {
        Map<String, Object> post = Map.of(
                "zh_cn",
                Map.of(
                        "title",
                        "绿色便携产品灵感",
                        "content",
                        List.of(List.of(
                                Map.of("tag", "text", "text", "希望收录这张绿色便携产品参考图"),
                                Map.of("tag", "a", "text", "原商品链接", "href", SOURCE_URL),
                                Map.of("tag", "img", "image_key", "img_inbox_post")))));
        accepted(event("om_inbox_post", OPEN_ID, "post", post, APP_ID));
        processReadyInbox();

        MaterialMarketItem material = onlyMaterial();
        assertEquals(USER_ID, material.getCreatorId());
        assertTrue(material.getFreeContentJson().contains(SOURCE_URL));
        assertTrue(material.getFreeContentJson().contains("绿色便携产品"));
        assertEquals("done", onlyJob().getStatus());
        assertEquals(1, files.count());
        assertMaterialVisibleAndImageDownloadable(material, files.findAll().getFirst());
        verify(gateway).downloadImage("om_inbox_post", "img_inbox_post");
    }

    @Test
    void textLinkIsStoredAsSourceAttachmentWithoutInventedProductImages() throws Exception {
        accepted(event("om_inbox_link", OPEN_ID, "text", Map.of("text", "参考这个商品 " + SOURCE_URL), APP_ID));
        processReadyInbox();

        MaterialMarketItem material = onlyMaterial();
        assertEquals(USER_ID, material.getCreatorId());
        assertEquals("brainstorming", material.getFreeCategory());
        assertTrue(material.getFreeContentJson().contains(SOURCE_URL));
        assertEquals(1, files.count());
        FileRecord source = files.findAll().getFirst();
        assertEquals(USER_ID, source.getOwnerUserId());
        assertTrue(Files.readString(UPLOADS.resolve(source.getStoredName())).contains(SOURCE_URL));
        assertEquals("done", onlyJob().getStatus());
        verify(gateway, never()).downloadImage(anyString(), anyString());
    }

    @Test
    void signedJdLinkOnlyMessageRetainsOriginalSourceWithoutDownloadingProductImages() throws Exception {
        assertLinkOnlySourcePreserved("om_inbox_jd_link", "https://item.jd.com/100123456789.html");
    }

    @Test
    void signedOtherHttpsLinkOnlyMessageRetainsOriginalSourceWithoutMarketplaceRestriction() throws Exception {
        assertLinkOnlySourcePreserved(
                "om_inbox_other_link", "https://design.example.org/inspiration/portable-object?color=green");
    }

    @Test
    void singleRichTextMessageWithTwoPhotosAndNoTitleTextOrLinksPublishesOneMaterial() throws Exception {
        assertTwoPhotoPost("om_inbox_two_photos_untitled", false);
    }

    @Test
    void singleRichTextMessageWithTwoPhotosAndEmptyTitlePublishesOneMaterial() throws Exception {
        assertTwoPhotoPost("om_inbox_two_photos_empty_title", true);
    }

    @Test
    void consecutiveSeparatePhotoMessagesFromSameEmployeeBecomeOneMaterialWithBothOriginalImages() throws Exception {
        byte[] secondPhoto = secondSamplePhoto();
        when(gateway.downloadImage("om_inbox_batch_second", "img_batch_second"))
                .thenReturn(new FeishuMaterialGateway.Image(secondPhoto, "image/png"));
        accepted(event("om_inbox_batch_first", OPEN_ID, "image", Map.of("image_key", "img_batch_first"), APP_ID));
        accepted(event("om_inbox_batch_second", OPEN_ID, "image", Map.of("image_key", "img_batch_second"), APP_ID));
        assertEquals(2, inbox.count());
        assertEquals(
                1,
                inbox.findAll().stream()
                        .map(FeishuMaterialInbox::getBatchKey)
                        .distinct()
                        .count());
        for (FeishuMaterialInbox receipt : inbox.findAll()) {
            assertNotNull(receipt.getBatchKey());
            assertTrue(receipt.getAvailableAt().isAfter(LocalDateTime.now()));
        }
        // Exercise the actual readiness gate before the helper advances persisted time.
        service.processPending();
        assertEquals(0, materials.count(), "Photos must wait for the collection window before publication");
        assertEquals(0, files.count());
        assertTrue(inbox.findAll().stream().allMatch(receipt -> "pending".equals(receipt.getStatus())));
        verify(gateway, never()).downloadImage(anyString(), anyString());
        verify(gateway, never()).reply(anyString(), anyString());

        processReadyInbox();

        MaterialMarketItem material = onlyMaterial();
        assertEquals(USER_ID, material.getCreatorId());
        assertTwoStoredPhotos(material, secondPhoto);
        for (FeishuMaterialInbox receipt : inbox.findAll()) {
            assertEquals("done", receipt.getStatus());
            assertEquals(material.getId(), receipt.getMaterialId());
        }
        verify(gateway, times(1)).downloadImage("om_inbox_batch_first", "img_batch_first");
        verify(gateway, times(1)).downloadImage("om_inbox_batch_second", "img_batch_second");
        verify(gateway, times(1))
                .reply(eq("om_inbox_batch_first"), contains(material.getId().toString()));
        verify(gateway, never()).reply(eq("om_inbox_batch_second"), anyString());
        verify(gateway, times(1)).reply(anyString(), anyString());
    }

    @Test
    void concurrentlyReceivedDifferentPhotosFromSameEmployeeJoinOneBatchAndPublishOnce() throws Exception {
        byte[] secondPhoto = secondSamplePhoto();
        when(gateway.downloadImage("om_inbox_concurrent_photo_2", "img_concurrent_photo_2"))
                .thenReturn(new FeishuMaterialGateway.Image(secondPhoto, "image/png"));
        var sequence = new java.util.concurrent.atomic.AtomicInteger();
        for (ResponseEntity<String> response : concurrently(2, () -> {
            int index = sequence.incrementAndGet();
            String body = event(
                    "om_inbox_concurrent_photo_" + index,
                    OPEN_ID,
                    "image",
                    Map.of("image_key", "img_concurrent_photo_" + index),
                    APP_ID);
            return post(body, signedHeaders(body, Long.toString(Instant.now().getEpochSecond())));
        })) {
            assertTrue(response.getStatusCode().is2xxSuccessful());
        }
        assertEquals(2, inbox.count());
        assertEquals(
                1,
                inbox.findAll().stream()
                        .map(FeishuMaterialInbox::getBatchKey)
                        .distinct()
                        .count());
        assertTrue(inbox.findAll().stream().allMatch(receipt -> receipt.getBatchKey() != null));
        String firstMessage = inbox.findAll().stream()
                .min(Comparator.comparing(FeishuMaterialInbox::getId))
                .orElseThrow()
                .getMessageId();

        processReadyInbox();

        MaterialMarketItem material = onlyMaterial();
        assertEquals(USER_ID, material.getCreatorId());
        assertEquals(2, files.count());
        JsonNode references = JSON.readTree(material.getReferenceImagesJson());
        assertEquals(2, references.size());
        assertEquals(2, JSON.readTree(material.getMaterialFilesJson()).size());
        var actualPhotos = new java.util.HashSet<String>();
        for (JsonNode reference : references) {
            FileRecord file = files.findByStoredName(
                            reference.path("storedName").asText())
                    .orElseThrow();
            assertEquals(USER_ID, file.getOwnerUserId());
            assertEquals(material.getId(), file.getTargetId());
            byte[] stored = Files.readAllBytes(UPLOADS.resolve(file.getStoredName()));
            assertArrayEquals(stored, download(file));
            actualPhotos.add(HexFormat.of().formatHex(stored));
        }
        assertEquals(
                java.util.Set.of(HexFormat.of().formatHex(image), HexFormat.of().formatHex(secondPhoto)), actualPhotos);
        assertTrue(inbox.findAll().stream()
                .allMatch(receipt ->
                        "done".equals(receipt.getStatus()) && material.getId().equals(receipt.getMaterialId())));
        verify(gateway, times(1)).downloadImage("om_inbox_concurrent_photo_1", "img_concurrent_photo_1");
        verify(gateway, times(1)).downloadImage("om_inbox_concurrent_photo_2", "img_concurrent_photo_2");
        verify(gateway, times(1))
                .reply(eq(firstMessage), contains(material.getId().toString()));
        verify(gateway, times(1)).reply(anyString(), anyString());
    }

    @Test
    void photoAfterCollectionWindowOpensAnotherBatchAndPublishesAnotherMaterial() throws Exception {
        accepted(event("om_inbox_expired_first", OPEN_ID, "image", Map.of("image_key", "img_expired_first"), APP_ID));
        FeishuMaterialInbox expired = onlyJob();
        String firstBatch = expired.getBatchKey();
        expired.setAvailableAt(LocalDateTime.now().minusSeconds(1));
        inbox.saveAndFlush(expired);
        accepted(event("om_inbox_expired_second", OPEN_ID, "image", Map.of("image_key", "img_expired_second"), APP_ID));
        FeishuMaterialInbox second = inbox.findAll().stream()
                .filter(receipt -> "om_inbox_expired_second".equals(receipt.getMessageId()))
                .findFirst()
                .orElseThrow();
        assertNotEquals(firstBatch, second.getBatchKey());

        processReadyInbox();

        assertEquals(2, materials.count());
        assertEquals(2, files.count());
        assertEquals(
                2,
                inbox.findAll().stream()
                        .map(FeishuMaterialInbox::getMaterialId)
                        .distinct()
                        .count());
        assertTrue(inbox.findAll().stream().allMatch(receipt -> "done".equals(receipt.getStatus())));
    }

    @Test
    void sixthConsecutivePhotoStartsAnotherBatchInsteadOfDroppingAnyPhoto() throws Exception {
        for (int index = 1; index <= 6; index++) {
            accepted(event(
                    "om_inbox_limit_" + index, OPEN_ID, "image", Map.of("image_key", "img_limit_" + index), APP_ID));
        }
        assertEquals(6, inbox.count());
        var batchSizes = inbox.findAll().stream()
                .collect(java.util.stream.Collectors.groupingBy(
                        FeishuMaterialInbox::getBatchKey, java.util.stream.Collectors.counting()));
        assertEquals(List.of(1L, 5L), batchSizes.values().stream().sorted().toList());

        processReadyInbox();

        assertEquals(2, materials.count());
        assertEquals(6, files.count());
        assertTrue(inbox.findAll().stream().allMatch(receipt -> "done".equals(receipt.getStatus())));
        assertEquals(
                List.of(1, 5),
                materials.findAll().stream()
                        .map(material -> {
                            try {
                                return JSON.readTree(material.getReferenceImagesJson())
                                        .size();
                            } catch (Exception failure) {
                                throw new AssertionError("Reference images must remain valid JSON", failure);
                            }
                        })
                        .sorted()
                        .toList());
        for (int index = 1; index <= 6; index++) {
            verify(gateway, times(1)).downloadImage("om_inbox_limit_" + index, "img_limit_" + index);
        }
    }

    @Test
    void photosFromDifferentEmployeesRemainSeparateBatchesAndKeepTheirOwnAuthors() throws Exception {
        users.saveAndFlush(User.builder()
                .userId(OTHER_USER_ID)
                .name("另一位素材链路测试员")
                .role("sales")
                .status("active")
                .feishuOpenId(OTHER_OPEN_ID)
                .build());
        accepted(event("om_inbox_author_first", OPEN_ID, "image", Map.of("image_key", "img_author_first"), APP_ID));
        accepted(event(
                "om_inbox_author_second", OTHER_OPEN_ID, "image", Map.of("image_key", "img_author_second"), APP_ID));
        assertEquals(
                2,
                inbox.findAll().stream()
                        .map(FeishuMaterialInbox::getBatchKey)
                        .distinct()
                        .count());

        processReadyInbox();

        assertEquals(2, materials.count());
        assertEquals(2, files.count());
        assertEquals(
                java.util.Set.of(USER_ID, OTHER_USER_ID),
                materials.findAll().stream()
                        .map(MaterialMarketItem::getCreatorId)
                        .collect(java.util.stream.Collectors.toSet()));
        for (FeishuMaterialInbox receipt : inbox.findAll()) {
            MaterialMarketItem material =
                    materials.findById(receipt.getMaterialId()).orElseThrow();
            String expectedAuthor = receipt.getSenderOpenId().equals(OPEN_ID) ? USER_ID : OTHER_USER_ID;
            assertEquals(expectedAuthor, material.getCreatorId());
            assertEquals("done", receipt.getStatus());
        }
        assertEquals(
                java.util.Set.of(USER_ID, OTHER_USER_ID),
                files.findAll().stream().map(FileRecord::getOwnerUserId).collect(java.util.stream.Collectors.toSet()));
    }

    @Test
    void invalidSignatureExpiredRequestAndWrongApplicationCannotQueueOrPublish() throws Exception {
        String body = event("om_inbox_rejected", OPEN_ID, "image", Map.of("image_key", "img_invalid"), APP_ID);
        String now = Long.toString(Instant.now().getEpochSecond());
        HttpHeaders invalid = signedHeaders(body, now);
        invalid.set("X-Lark-Signature", "0".repeat(64));
        assertTrue(post(body, invalid).getStatusCode().is4xxClientError());

        String old = Long.toString(Instant.now().minusSeconds(3600).getEpochSecond());
        assertTrue(post(body, signedHeaders(body, old)).getStatusCode().is4xxClientError());

        String wrongApp =
                event("om_inbox_wrong_app", OPEN_ID, "image", Map.of("image_key", "img_invalid"), "cli_wrong");
        assertTrue(post(wrongApp, signedHeaders(wrongApp, now)).getStatusCode().is4xxClientError());
        assertEquals(0, inbox.count());
        assertEquals(0, materials.count());
        assertEquals(0, files.count());
        verify(gateway, never()).downloadImage(anyString(), anyString());
        verify(gateway, never()).reply(anyString(), anyString());
    }

    @Test
    void unknownDisabledAndPendingSendersCannotPublishOrDownloadImages() throws Exception {
        assertRejectedSender("om_inbox_unknown", "ou_not_registered");
        User employee = users.findByUserId(USER_ID).orElseThrow();
        employee.setStatus("disabled");
        users.saveAndFlush(employee);
        assertRejectedSender("om_inbox_disabled", OPEN_ID);
        employee.setStatus("active");
        employee.setRole("pending");
        users.saveAndFlush(employee);
        assertRejectedSender("om_inbox_pending", OPEN_ID);
        assertEquals(0, materials.count());
        assertEquals(0, files.count());
        verify(gateway, never()).downloadImage(anyString(), anyString());
    }

    @Test
    void imageDownloadFailureRetriesWithoutHalfPublishedMaterialOrFileRecord() throws Exception {
        when(gateway.downloadImage("om_inbox_retry", "img_retry"))
                .thenThrow(new IllegalStateException("synthetic network failure"))
                .thenReturn(new FeishuMaterialGateway.Image(image, "image/png"));
        accepted(event("om_inbox_retry", OPEN_ID, "image", Map.of("image_key", "img_retry"), APP_ID));
        processReadyInbox();
        assertEquals(0, materials.count());
        assertEquals(0, files.count());
        FeishuMaterialInbox retry = onlyJob();
        assertEquals("pending", retry.getStatus());
        assertEquals(1, retry.getAttempts());
        assertNull(retry.getMaterialId());
        retry.setAvailableAt(LocalDateTime.now().minusMinutes(1));
        inbox.saveAndFlush(retry);

        processReadyInbox();
        assertEquals(1, materials.count());
        assertEquals(1, files.count());
        assertEquals("done", onlyJob().getStatus());
        verify(gateway, times(2)).downloadImage("om_inbox_retry", "img_retry");
        verify(gateway, times(1)).reply(eq("om_inbox_retry"), anyString());
    }

    @Test
    void databasePublicationFailureRollsBackRecordedUploadAndCleansPreparedImageBeforeRetry() throws Exception {
        // User.name permits 255 characters; MaterialMarketItem.creatorName permits only 200.
        // This triggers a real database failure after recordUpload has inserted the file row.
        User employee = users.findByUserId(USER_ID).orElseThrow();
        employee.setName("X".repeat(201));
        users.saveAndFlush(employee);
        long previousDiskFiles;
        try (var paths = Files.list(UPLOADS)) {
            previousDiskFiles = paths.filter(Files::isRegularFile).count();
        }
        accepted(event("om_inbox_db_rollback", OPEN_ID, "image", Map.of("image_key", "img_db_rollback"), APP_ID));
        processReadyInbox();

        assertEquals(0, materials.count(), "A failed publication must not leave a material");
        assertEquals(0, files.count(), "The preceding recordUpload insert must roll back with publication");
        try (var paths = Files.list(UPLOADS)) {
            assertEquals(
                    previousDiskFiles,
                    paths.filter(Files::isRegularFile).count(),
                    "The prepared image must be removed after the transaction rolls back");
        }
        FeishuMaterialInbox retry = onlyJob();
        assertEquals("pending", retry.getStatus());
        assertNull(retry.getMaterialId());
        verify(gateway, never()).reply(anyString(), anyString());

        employee.setName(USER_NAME);
        users.saveAndFlush(employee);
        retry.setAvailableAt(LocalDateTime.now().minusMinutes(1));
        inbox.saveAndFlush(retry);
        processReadyInbox();

        assertEquals(USER_NAME, onlyMaterial().getCreatorName());
        assertEquals(1, files.count());
        assertEquals("done", onlyJob().getStatus());
        verify(gateway, times(2)).downloadImage("om_inbox_db_rollback", "img_db_rollback");
        verify(gateway, times(1)).reply(eq("om_inbox_db_rollback"), anyString());
    }

    @Test
    void concurrentDeliveriesAndWorkersStillCreateOnlyOneMaterialAndFile() throws Exception {
        String body = event("om_inbox_concurrent", OPEN_ID, "image", Map.of("image_key", "img_concurrent"), APP_ID);
        for (ResponseEntity<String> response : concurrently(
                () -> post(body, signedHeaders(body, Long.toString(Instant.now().getEpochSecond()))))) {
            assertTrue(
                    response.getStatusCode().is2xxSuccessful(),
                    () -> "Concurrent redelivery rejected: " + response.getStatusCode());
        }
        assertEquals(1, inbox.count());

        concurrently(() -> {
            processReadyInbox();
            return true;
        });

        MaterialMarketItem material = onlyMaterial();
        assertEquals(material.getId(), onlyJob().getMaterialId());
        assertEquals("done", onlyJob().getStatus());
        assertEquals(1, files.count());
        verify(gateway, times(1)).downloadImage("om_inbox_concurrent", "img_concurrent");
        verify(gateway, times(1)).reply(eq("om_inbox_concurrent"), anyString());
    }

    @Test
    void failedReplyRetriesOnlyTheReceiptAndKeepsPublishedMaterial() throws Exception {
        doThrow(new IllegalStateException("synthetic reply transport failure"))
                .doNothing()
                .when(gateway)
                .reply(eq("om_inbox_reply_retry"), anyString());
        accepted(event("om_inbox_reply_retry", OPEN_ID, "image", Map.of("image_key", "img_reply_retry"), APP_ID));
        processReadyInbox();

        MaterialMarketItem material = onlyMaterial();
        FeishuMaterialInbox retry = onlyJob();
        assertEquals("done", retry.getStatus());
        assertEquals(material.getId(), retry.getMaterialId());
        assertFalse(retry.isReplied());
        assertEquals(1, retry.getReplyAttempts());
        retry.setAvailableAt(LocalDateTime.now().minusMinutes(1));
        inbox.saveAndFlush(retry);

        processReadyInbox();
        processReadyInbox();

        assertEquals(material.getId(), onlyMaterial().getId());
        assertEquals(1, files.count());
        assertEquals("done", onlyJob().getStatus());
        assertTrue(onlyJob().isReplied());
        assertEquals(2, onlyJob().getReplyAttempts());
        verify(gateway, times(1)).downloadImage("om_inbox_reply_retry", "img_reply_retry");
        verify(gateway, times(2)).reply(eq("om_inbox_reply_retry"), anyString());
    }

    @Test
    void callbackDoesNotBypassLoginForOtherMethodsAndPostStillRequiresSignature() throws Exception {
        assertEquals(
                401,
                http.getForEntity(EVENTS_PATH, String.class).getStatusCode().value());
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        String body = event("om_inbox_unsigned", OPEN_ID, "image", Map.of("image_key", "img_unsigned"), APP_ID);
        assertEquals(401, post(body, headers).getStatusCode().value());
        assertEquals(0, inbox.count());
        verify(gateway, never()).downloadImage(anyString(), anyString());
    }

    @Test
    @EnabledIfSystemProperty(named = "emie.feishu.inbox.browser", matches = "true")
    void actualBrowserShowsPublishedMaterialAuthorAndImageWithoutMockingBusinessApis() throws Exception {
        byte[] secondPhoto = secondSamplePhoto();
        when(gateway.downloadImage("om_inbox_browser_second", "img_browser_second"))
                .thenReturn(new FeishuMaterialGateway.Image(secondPhoto, "image/png"));
        accepted(event("om_inbox_browser", OPEN_ID, "image", Map.of("image_key", "img_browser"), APP_ID));
        accepted(event("om_inbox_browser_second", OPEN_ID, "image", Map.of("image_key", "img_browser_second"), APP_ID));
        processReadyInbox();
        MaterialMarketItem material = onlyMaterial();
        assertTwoStoredPhotos(material, secondPhoto);
        assertEquals(2, inbox.count());
        verify(gateway, times(1))
                .reply(eq("om_inbox_browser"), contains(material.getId().toString()));
        verify(gateway, times(1)).reply(anyString(), anyString());
        Path artifacts = Path.of("test-results").toAbsolutePath();
        Files.createDirectories(artifacts);
        Path output = artifacts.resolve("feishu-material-inbox-browser.log");
        ProcessBuilder command = new ProcessBuilder("node", "scripts/modal-e2e/feishu-material-inbox.mjs");
        command.environment().put("EMIE_INBOX_E2E_BASE_URL", "http://127.0.0.1:" + port);
        command.environment().put("EMIE_INBOX_E2E_TOKEN", token);
        command.environment().put("EMIE_INBOX_E2E_MATERIAL_ID", material.getId().toString());
        command.environment().put("EMIE_INBOX_E2E_MATERIAL_TITLE", material.getTitle());
        command.environment().put("EMIE_INBOX_E2E_AUTHOR", USER_NAME);
        command.environment().put("EMIE_INBOX_E2E_EXPECTED_IMAGES", "2");
        command.environment()
                .put(
                        "EMIE_INBOX_E2E_SCREENSHOT",
                        artifacts.resolve("feishu-material-inbox.png").toString());
        command.redirectErrorStream(true).redirectOutput(output.toFile());
        Process browser = command.start();
        if (!browser.waitFor(90, TimeUnit.SECONDS)) {
            browser.destroyForcibly();
            fail("Material inbox browser smoke timed out; see " + output);
        }
        assertEquals(0, browser.exitValue(), () -> "Material inbox browser smoke failed; see " + output);
        assertTrue(Files.size(artifacts.resolve("feishu-material-inbox.png")) > 0);
    }

    private void assertRejectedSender(String messageId, String sender) throws Exception {
        accepted(event(messageId, sender, "image", Map.of("image_key", "img_rejected"), APP_ID));
        processReadyInbox();
        assertEquals(
                "failed",
                inbox.findAll().stream()
                        .filter(job -> messageId.equals(job.getMessageId()))
                        .findFirst()
                        .orElseThrow()
                        .getStatus());
    }

    private void assertLinkOnlySourcePreserved(String messageId, String sourceUrl) throws Exception {
        accepted(event(messageId, OPEN_ID, "text", Map.of("text", sourceUrl), APP_ID));
        processReadyInbox();

        MaterialMarketItem material = onlyMaterial();
        assertEquals(USER_ID, material.getCreatorId());
        assertEquals(USER_NAME, material.getCreatorName());
        assertEquals("brainstorming", material.getFreeCategory());
        assertEquals(
                sourceUrl,
                JSON.readTree(material.getFreeContentJson())
                        .path("relatedLinks")
                        .asText());
        assertEquals(0, JSON.readTree(material.getReferenceImagesJson()).size());
        assertEquals(1, files.count());
        FileRecord source = files.findAll().getFirst();
        assertEquals(USER_ID, source.getOwnerUserId());
        assertEquals(material.getId(), source.getTargetId());
        assertTrue(new String(download(source), StandardCharsets.UTF_8).contains(sourceUrl));
        assertEquals("done", onlyJob().getStatus());
        verify(gateway, never()).downloadImage(anyString(), anyString());
        verify(gateway).reply(eq(messageId), contains(material.getId().toString()));
    }

    private void assertTwoPhotoPost(String messageId, boolean emptyTitle) throws Exception {
        byte[] secondPhoto = secondSamplePhoto();
        when(gateway.downloadImage(messageId, "img_two_photos_second"))
                .thenReturn(new FeishuMaterialGateway.Image(secondPhoto, "image/png"));
        Map<String, Object> content = new java.util.LinkedHashMap<>();
        if (emptyTitle) content.put("title", "");
        content.put(
                "content",
                List.of(List.of(
                        Map.of("tag", "img", "image_key", "img_two_photos_first"),
                        Map.of("tag", "img", "image_key", "img_two_photos_second"))));
        accepted(event(messageId, OPEN_ID, "post", Map.of("zh_cn", content), APP_ID));
        processReadyInbox();

        MaterialMarketItem material = onlyMaterial();
        assertEquals(USER_ID, material.getCreatorId());
        assertEquals(USER_NAME, material.getCreatorName());
        assertFalse(material.getTitle().isBlank());
        assertEquals(
                "",
                JSON.readTree(material.getFreeContentJson())
                        .path("relatedLinks")
                        .asText());
        assertEquals("done", onlyJob().getStatus());
        assertEquals(material.getId(), onlyJob().getMaterialId());
        assertTwoStoredPhotos(material, secondPhoto);
        verify(gateway, times(1)).downloadImage(messageId, "img_two_photos_first");
        verify(gateway, times(1)).downloadImage(messageId, "img_two_photos_second");
        verify(gateway, times(1)).reply(eq(messageId), contains(material.getId().toString()));
    }

    private void assertTwoStoredPhotos(MaterialMarketItem material, byte[] secondPhoto) throws Exception {
        assertEquals(2, files.count());
        JsonNode references = JSON.readTree(material.getReferenceImagesJson());
        assertEquals(2, references.size(), "Both photos must be reference images on the same material");
        assertEquals(2, JSON.readTree(material.getMaterialFilesJson()).size());
        assertNotEquals(
                references.get(0).path("storedName").asText(),
                references.get(1).path("storedName").asText());
        for (int index = 0; index < references.size(); index++) {
            FileRecord file = files.findByStoredName(
                            references.get(index).path("storedName").asText())
                    .orElseThrow();
            assertEquals(USER_ID, file.getOwnerUserId());
            assertEquals("material_market", file.getTargetType());
            assertEquals(material.getId(), file.getTargetId());
            byte[] expected = index == 0 ? image : secondPhoto;
            assertArrayEquals(expected, Files.readAllBytes(UPLOADS.resolve(file.getStoredName())));
            assertArrayEquals(expected, download(file));
        }
    }

    private void processReadyInbox() {
        // Atomic field-only update keeps concurrent workers from overwriting another worker's claim.
        // Tests advance the persisted quiet window instead of sleeping for eight real seconds.
        jdbc.update(
                "update feishu_material_inbox set available_at=? where status='pending'",
                Timestamp.valueOf(LocalDateTime.now().minusMinutes(1)));
        service.processPending();
    }

    private byte[] download(FileRecord file) {
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-Auth-Token", token);
        ResponseEntity<byte[]> response = http.exchange(
                "/api/files/download/" + file.getStoredName(), HttpMethod.GET, new HttpEntity<>(headers), byte[].class);
        assertTrue(response.getStatusCode().is2xxSuccessful(), "Stored source must be downloadable by its owner");
        return response.getBody();
    }

    private byte[] secondSamplePhoto() throws Exception {
        BufferedImage second = ImageIO.read(new ByteArrayInputStream(image));
        Graphics2D graphics = second.createGraphics();
        graphics.setColor(new Color(189, 133, 67));
        graphics.fillRoundRect(235, 80, 170, 230, 45, 45);
        graphics.dispose();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        assertTrue(ImageIO.write(second, "png", bytes));
        return bytes.toByteArray();
    }

    private void assertMaterialVisibleAndImageDownloadable(MaterialMarketItem material, FileRecord file)
            throws Exception {
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-Auth-Token", token);
        ResponseEntity<String> listing =
                http.exchange("/api/materials", HttpMethod.GET, new HttpEntity<>(headers), String.class);
        assertTrue(listing.getStatusCode().is2xxSuccessful());
        JsonNode item = JSON.readTree(listing.getBody()).get(0);
        assertEquals(material.getId().longValue(), item.path("id").asLong());
        assertEquals(USER_ID, item.path("creatorId").asText());
        assertEquals(USER_NAME, item.path("creatorName").asText());
        ResponseEntity<byte[]> download = http.exchange(
                "/api/files/download/" + file.getStoredName(), HttpMethod.GET, new HttpEntity<>(headers), byte[].class);
        assertTrue(download.getStatusCode().is2xxSuccessful());
        assertArrayEquals(image, download.getBody());
    }

    private MaterialMarketItem onlyMaterial() {
        assertEquals(1, materials.count());
        return materials.findAll().getFirst();
    }

    private FeishuMaterialInbox onlyJob() {
        assertEquals(1, inbox.count());
        return inbox.findAll().getFirst();
    }

    private static <T> List<T> concurrently(Callable<T> operation) throws Exception {
        return concurrently(6, operation);
    }

    private static <T> List<T> concurrently(int workers, Callable<T> operation) throws Exception {
        try (var executor = Executors.newFixedThreadPool(workers)) {
            CountDownLatch ready = new CountDownLatch(workers);
            CountDownLatch start = new CountDownLatch(1);
            List<Future<T>> results = new java.util.ArrayList<>();
            for (int index = 0; index < workers; index++) {
                results.add(executor.submit(() -> {
                    ready.countDown();
                    assertTrue(start.await(10, TimeUnit.SECONDS), "Concurrent request start timed out");
                    return operation.call();
                }));
            }
            assertTrue(ready.await(10, TimeUnit.SECONDS), "Concurrent request preparation timed out");
            start.countDown();
            List<T> values = new java.util.ArrayList<>();
            for (Future<T> result : results) values.add(result.get(30, TimeUnit.SECONDS));
            return values;
        }
    }

    private void accepted(String body) throws Exception {
        ResponseEntity<String> response =
                post(body, signedHeaders(body, Long.toString(Instant.now().getEpochSecond())));
        assertTrue(response.getStatusCode().is2xxSuccessful(), () -> "Event rejected: " + response.getStatusCode());
    }

    private ResponseEntity<String> post(String body, HttpHeaders headers) {
        return http.exchange(EVENTS_PATH, HttpMethod.POST, new HttpEntity<>(body, headers), String.class);
    }

    private HttpHeaders signedHeaders(String body, String timestamp) throws Exception {
        String nonce = "synthetic-integration-nonce";
        byte[] digest = MessageDigest.getInstance("SHA-256")
                .digest((timestamp + nonce + ENCRYPT_KEY + body).getBytes(StandardCharsets.UTF_8));
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.set("X-Lark-Request-Timestamp", timestamp);
        headers.set("X-Lark-Request-Nonce", nonce);
        headers.set("X-Lark-Signature", HexFormat.of().formatHex(digest));
        return headers;
    }

    private String event(String id, String sender, String type, Object content, String appId) throws Exception {
        return JSON.writeValueAsString(Map.of(
                "schema", "2.0",
                "header",
                        Map.of(
                                "event_id",
                                "event_" + id,
                                "event_type",
                                "im.message.receive_v1",
                                "create_time",
                                Long.toString(System.currentTimeMillis()),
                                "app_id",
                                appId,
                                "token",
                                VERIFICATION_TOKEN),
                "event",
                        Map.of(
                                "sender", Map.of("sender_type", "user", "sender_id", Map.of("open_id", sender)),
                                "message",
                                        Map.of(
                                                "message_id",
                                                id,
                                                "chat_type",
                                                "p2p",
                                                "message_type",
                                                type,
                                                "content",
                                                JSON.writeValueAsString(content)))));
    }

    private static Path temporaryDirectory() {
        try {
            return Files.createTempDirectory("emie-feishu-inbox-integration-");
        } catch (java.io.IOException failure) {
            throw new ExceptionInInitializerError(failure);
        }
    }

    private static byte[] sampleImage() throws Exception {
        BufferedImage image = new BufferedImage(640, 400, BufferedImage.TYPE_INT_RGB);
        Graphics2D graphics = image.createGraphics();
        graphics.setColor(new Color(241, 247, 243));
        graphics.fillRect(0, 0, 640, 400);
        graphics.setColor(new Color(65, 121, 98));
        graphics.fillRoundRect(235, 80, 170, 230, 45, 45);
        graphics.setColor(new Color(223, 239, 230));
        graphics.fillRoundRect(255, 105, 130, 65, 16, 16);
        graphics.setColor(new Color(40, 67, 56));
        graphics.setFont(new Font(Font.SANS_SERIF, Font.BOLD, 24));
        graphics.drawString("EMIE material inbox", 184, 355);
        graphics.dispose();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        assertTrue(ImageIO.write(image, "png", bytes));
        return bytes.toByteArray();
    }
}
