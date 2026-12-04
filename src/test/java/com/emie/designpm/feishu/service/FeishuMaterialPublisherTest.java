package com.emie.designpm.feishu.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.emie.designpm.admin.repository.UserRepository;
import com.emie.designpm.entity.MaterialMarketItem;
import com.emie.designpm.entity.User;
import com.emie.designpm.file.service.FileArchiveService;
import com.emie.designpm.materialmarket.service.MaterialMarketService;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

class FeishuMaterialPublisherTest {
    private final ObjectMapper json = new ObjectMapper();
    private final UserRepository users = mock(UserRepository.class);
    private final FileArchiveService archive = mock(FileArchiveService.class);
    private final MaterialMarketService materials = mock(MaterialMarketService.class);
    private final FeishuMaterialGateway gateway = mock(FeishuMaterialGateway.class);
    private final FeishuMaterialPublisher publisher = new FeishuMaterialPublisher(users, archive, materials, gateway);

    @TempDir
    Path uploads;

    private User creator;

    @BeforeEach
    void setup() {
        creator = user("employee", "active", "sales", "ou_employee");
        when(users.findByFeishuOpenId("ou_employee")).thenReturn(Optional.of(creator));
        when(users.findByUserIdForUpdate("employee")).thenReturn(Optional.of(creator));
        when(archive.getUploadPath()).thenReturn(uploads);
    }

    @AfterEach
    void clearTransactionSynchronization() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void publishesImageForMappedEmployeeWithOriginalLinkAndCover() throws Exception {
        var message = message("便携香薰\nhttps://item.example.com/item?id=42", "img_one");
        byte[] bytes = png();
        // 类型以实际图像内容为准，不信任接口提供的 MIME。
        when(gateway.downloadImage("om_message", "img_one"))
                .thenReturn(new FeishuMaterialGateway.Image(bytes, "image/jpeg"));
        MaterialMarketItem expected = new MaterialMarketItem();
        expected.setId(42L);
        when(materials.publish(anyMap(), eq("employee"))).thenReturn(expected);

        var prepared = publisher.prepare(message);
        assertEquals(1, storedFiles().size());
        assertArrayEquals(bytes, Files.readAllBytes(storedFiles().getFirst()));
        assertSame(expected, publisher.publish(message, prepared));

        ArgumentCaptor<Map<String, Object>> body = bodyCaptor();
        verify(materials).publish(body.capture(), eq("employee"));
        assertEquals("free", body.getValue().get("postType"));
        assertEquals("brainstorming", body.getValue().get("freeCategory"));
        assertEquals("便携香薰", body.getValue().get("title"));
        var content = json.readTree((String) body.getValue().get("freeContentJson"));
        assertEquals("图片参考", content.path("materialType").asText());
        assertEquals(
                "https://item.example.com/item?id=42",
                content.path("relatedLinks").asText());
        assertEquals(message.text(), content.path("inspirationSource").asText());
        assertEquals(body.getValue().get("filesJson"), body.getValue().get("referenceImagesJson"));
        verify(archive)
                .recordUpload(
                        endsWith(".png"),
                        eq("飞书分享-1.png"),
                        eq((long) bytes.length),
                        eq("image/png"),
                        isNull(),
                        isNull(),
                        eq("employee"));
        assertEquals(1, storedFiles().size());
    }

    @Test
    void linkOnlyShareCreatesRealSourceAttachmentWithoutFetchingWebsite() throws Exception {
        var message = message("值得参考 https://item.example.com/42\nhttps://shop.example.org/a?b=1");

        var prepared = publisher.prepare(message);
        assertEquals(1, storedFiles().size());
        Path source = storedFiles().getFirst();
        assertTrue(source.toString().endsWith(".txt"));
        String contents = Files.readString(source);
        assertTrue(contents.contains(message.text()));
        assertTrue(contents.contains("未抓取商品信息"));
        publisher.publish(message, prepared);

        ArgumentCaptor<Map<String, Object>> body = bodyCaptor();
        verify(materials).publish(body.capture(), eq("employee"));
        var content = json.readTree((String) body.getValue().get("freeContentJson"));
        assertEquals("链接分享", content.path("materialType").asText());
        assertEquals(
                "https://item.example.com/42\nhttps://shop.example.org/a?b=1",
                content.path("relatedLinks").asText());
        assertTrue(content.path("inspirationSource").asText().contains("未抓取商品信息"));
        assertEquals("[]", body.getValue().get("referenceImagesJson"));
        verifyNoInteractions(gateway);
    }

    @Test
    void unknownSenderIsRejectedBeforeAnyDownloadOrFileWrite() throws IOException {
        when(users.findByFeishuOpenId("ou_employee")).thenReturn(Optional.empty());

        assertThrows(SecurityException.class, () -> publisher.prepare(message("", "img_one")));

        assertTrue(storedFiles().isEmpty());
        verifyNoInteractions(gateway, materials);
    }

    @Test
    void inactivePendingAndUnknownRolesCannotPublish() throws IOException {
        for (User rejected : List.of(
                user("employee", "disabled", "sales", "ou_employee"),
                user("employee", "pending", "sales", "ou_employee"),
                user("employee", "active", "pending", "ou_employee"),
                user("employee", "active", "invented_role", "ou_employee"))) {
            when(users.findByFeishuOpenId("ou_employee")).thenReturn(Optional.of(rejected));
            assertThrows(SecurityException.class, () -> publisher.prepare(message("", "img_one")));
        }
        verifyNoInteractions(gateway, materials);
        assertTrue(storedFiles().isEmpty());
    }

    @Test
    void rechecksAccountUnderLockAndRemovesPreparedFilesIfDisabled() throws IOException {
        var message = message("https://source.example.com/a");
        var prepared = publisher.prepare(message);
        when(users.findByUserIdForUpdate("employee"))
                .thenReturn(Optional.of(user("employee", "disabled", "sales", "ou_employee")));

        assertThrows(SecurityException.class, () -> publisher.publish(message, prepared));

        verify(users, times(1)).findByFeishuOpenId("ou_employee");
        verify(users).findByUserIdForUpdate("employee");
        verifyNoInteractions(materials);
        verify(archive, never()).recordUpload(any(), any(), anyLong(), any(), any(), any(), any());
        assertTrue(storedFiles().isEmpty());
    }

    @Test
    void rejectsReboundAccountAndDoesNotAttributeToAnotherEmployee() throws IOException {
        var message = message("https://source.example.com/a");
        var prepared = publisher.prepare(message);
        when(users.findByUserIdForUpdate("employee"))
                .thenReturn(Optional.of(user("employee", "active", "sales", "ou_rebound")));

        assertThrows(SecurityException.class, () -> publisher.publish(message, prepared));

        verify(users, times(1)).findByFeishuOpenId("ou_employee");
        verify(users).findByUserIdForUpdate("employee");
        verifyNoInteractions(materials);
        assertTrue(storedFiles().isEmpty());
    }

    @Test
    void differentMessageCannotUsePreparedFiles() throws IOException {
        var prepared = publisher.prepare(message("https://source.example.com/a"));
        var another = new FeishuMaterialMessage("om_other", "ou_employee", "https://source.example.com/a", List.of());

        assertThrows(SecurityException.class, () -> publisher.publish(another, prepared));

        verifyNoInteractions(materials);
        assertTrue(storedFiles().isEmpty());
    }

    @Test
    void rejectsTooManyImagesBeforeDownloading() throws IOException {
        assertThrows(
                IllegalArgumentException.class,
                () -> publisher.prepare(message("", "one", "two", "three", "four", "five", "six")));

        verifyNoInteractions(gateway);
        assertTrue(storedFiles().isEmpty());
    }

    @Test
    void rejectsNonImageContentAndOversizedImage() throws IOException {
        when(gateway.downloadImage("om_message", "img_one"))
                .thenReturn(new FeishuMaterialGateway.Image("not an image".getBytes(), "image/png"));
        assertThrows(IllegalArgumentException.class, () -> publisher.prepare(message("", "img_one")));
        when(gateway.downloadImage("om_message", "img_one"))
                .thenReturn(new FeishuMaterialGateway.Image(new byte[10 * 1024 * 1024 + 1], "image/png"));
        assertThrows(IllegalArgumentException.class, () -> publisher.prepare(message("", "img_one")));

        assertTrue(storedFiles().isEmpty());
        verifyNoInteractions(materials);
    }

    @Test
    void partialDownloadFailureCleansOnlyFilesCreatedForThisShare() throws Exception {
        Path existing = uploads.resolve("existing-upload.png");
        Files.write(existing, png());
        when(gateway.downloadImage("om_message", "img_one"))
                .thenReturn(new FeishuMaterialGateway.Image(png(), "image/png"));
        when(gateway.downloadImage("om_message", "img_two")).thenThrow(new IllegalStateException("飞书暂时不可用"));

        assertThrows(IllegalStateException.class, () -> publisher.prepare(message("", "img_one", "img_two")));

        assertEquals(List.of(existing), storedFiles());
    }

    @Test
    void rollbackAfterPublishingRemovesFilesButCommitKeepsThem() throws IOException {
        var message = message("https://source.example.com/a");
        TransactionSynchronizationManager.initSynchronization();
        publisher.publish(message, publisher.prepare(message));
        assertEquals(1, storedFiles().size());
        for (var synchronization : TransactionSynchronizationManager.getSynchronizations()) {
            synchronization.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK);
        }
        assertTrue(storedFiles().isEmpty());
        TransactionSynchronizationManager.clearSynchronization();

        TransactionSynchronizationManager.initSynchronization();
        publisher.publish(message, publisher.prepare(message));
        for (var synchronization : TransactionSynchronizationManager.getSynchronizations()) {
            synchronization.afterCompletion(TransactionSynchronization.STATUS_COMMITTED);
        }
        assertEquals(1, storedFiles().size());
    }

    @Test
    void publishFailureCleansFilesAndExplicitDiscardIsIdempotent() throws IOException {
        var message = message("https://source.example.com/a");
        var prepared = publisher.prepare(message);
        when(materials.publish(anyMap(), eq("employee"))).thenThrow(new IllegalArgumentException("校验失败"));

        assertThrows(IllegalArgumentException.class, () -> publisher.publish(message, prepared));
        publisher.discard(prepared);

        assertTrue(storedFiles().isEmpty());
    }

    @Test
    void limitsTitleAndKeepsFullOriginalText() {
        String text = "长".repeat(180) + "\nhttps://source.example.com/a";
        var prepared = publisher.prepare(message(text));

        assertEquals(120, prepared.title().length());
        assertTrue(prepared.inspirationSource().contains(text));
    }

    @Test
    void ordinaryTextDoesNotInventAnAttachmentOrProductDetails() throws IOException {
        assertThrows(IllegalArgumentException.class, () -> publisher.prepare(message("这个产品很好看")));

        assertTrue(storedFiles().isEmpty());
        verifyNoInteractions(gateway, materials);
    }

    @Test
    void batchDownloadsEachImageFromItsOriginalMessageAndPublishesOneMaterial() throws Exception {
        var first = new FeishuMaterialMessage("om_first", "ou_employee", "", List.of("img_first"));
        var second = new FeishuMaterialMessage("om_second", "ou_employee", "", List.of("img_second"));
        when(gateway.downloadImage("om_first", "img_first"))
                .thenReturn(new FeishuMaterialGateway.Image(png(), "image/png"));
        when(gateway.downloadImage("om_second", "img_second"))
                .thenReturn(new FeishuMaterialGateway.Image(png(), "image/png"));

        var prepared = publisher.prepareBatch(List.of(first, second));
        assertEquals(2, storedFiles().size());
        assertEquals("om_first", prepared.messageId());
        assertEquals("employee", prepared.creatorId());
        assertEquals("飞书图片分享（共2张）", prepared.inspirationSource());
        publisher.publish(first, prepared);

        verify(gateway).downloadImage("om_first", "img_first");
        verify(gateway).downloadImage("om_second", "img_second");
        verify(gateway, never()).downloadImage("om_first", "img_second");
        ArgumentCaptor<Map<String, Object>> body = bodyCaptor();
        verify(materials, times(1)).publish(body.capture(), eq("employee"));
        assertEquals("飞书图片分享", body.getValue().get("title"));
        assertEquals(2, json.readTree((String) body.getValue().get("filesJson")).size());
        assertEquals(body.getValue().get("filesJson"), body.getValue().get("referenceImagesJson"));
    }

    @Test
    void batchFailureRemovesAllPreparedImagesAndPreservesExistingUploads() throws Exception {
        Path existing = uploads.resolve("existing-upload.png");
        Files.write(existing, png());
        var first = new FeishuMaterialMessage("om_first", "ou_employee", "", List.of("img_first"));
        var second = new FeishuMaterialMessage("om_second", "ou_employee", "", List.of("img_second"));
        when(gateway.downloadImage("om_first", "img_first"))
                .thenReturn(new FeishuMaterialGateway.Image(png(), "image/png"));
        when(gateway.downloadImage("om_second", "img_second")).thenThrow(new IllegalStateException("下载失败"));

        assertThrows(IllegalStateException.class, () -> publisher.prepareBatch(List.of(first, second)));

        assertEquals(List.of(existing), storedFiles());
        verifyNoInteractions(materials);
    }

    @Test
    void batchRejectsMixedSendersOrTextBeforeDownloadingAnything() throws IOException {
        var first = new FeishuMaterialMessage("om_first", "ou_employee", "", List.of("img_first"));
        var anotherSender = new FeishuMaterialMessage("om_other", "ou_other", "", List.of("img_other"));
        var textMessage = new FeishuMaterialMessage("om_text", "ou_employee", "图片说明", List.of("img_text"));

        assertThrows(IllegalArgumentException.class, () -> publisher.prepareBatch(List.of(first, anotherSender)));
        assertThrows(IllegalArgumentException.class, () -> publisher.prepareBatch(List.of(first, textMessage)));

        verifyNoInteractions(gateway, materials);
        assertTrue(storedFiles().isEmpty());
    }

    @Test
    void batchEnforcesCombinedImageLimitBeforeDownloading() throws IOException {
        var first = new FeishuMaterialMessage("om_first", "ou_employee", "", List.of("img_1", "img_2", "img_3"));
        var second = new FeishuMaterialMessage("om_second", "ou_employee", "", List.of("img_4", "img_5", "img_6"));

        assertThrows(IllegalArgumentException.class, () -> publisher.prepareBatch(List.of(first, second)));

        verifyNoInteractions(gateway, materials);
        assertTrue(storedFiles().isEmpty());
    }

    private static FeishuMaterialMessage message(String text, String... imageKeys) {
        return new FeishuMaterialMessage("om_message", "ou_employee", text, List.of(imageKeys));
    }

    private static User user(String id, String status, String role, String openId) {
        return User.builder()
                .userId(id)
                .name("员工")
                .status(status)
                .role(role)
                .feishuOpenId(openId)
                .build();
    }

    private List<Path> storedFiles() throws IOException {
        try (var paths = Files.list(uploads)) {
            return paths.sorted().toList();
        }
    }

    private static byte[] png() throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), "png", output);
        return output.toByteArray();
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private static ArgumentCaptor<Map<String, Object>> bodyCaptor() {
        return ArgumentCaptor.forClass((Class) Map.class);
    }
}
