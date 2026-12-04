package com.emie.designpm.feishu.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import com.emie.designpm.admin.repository.SystemConfigRepository;
import com.emie.designpm.entity.SystemConfig;
import com.lark.oapi.Client;
import com.lark.oapi.core.request.RawRequest;
import com.lark.oapi.service.im.v1.model.GetMessageResourceReq;
import com.lark.oapi.service.im.v1.model.GetMessageResourceResp;
import com.lark.oapi.service.im.v1.model.ReplyMessageReq;
import com.lark.oapi.service.im.v1.model.ReplyMessageResp;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.Flow;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class FeishuMaterialGatewayTest {
    @Test
    void validatesActualRasterBytesAndRejectsFakeOrLargeAttachments() throws Exception {
        for (String format : List.of("png", "jpeg", "gif")) {
            byte[] bytes = image(format);
            assertEquals(
                    "image/" + format,
                    FeishuMaterialGateway.validateImage(bytes).mimeType());
        }
        assertThrows(
                IllegalArgumentException.class,
                () -> FeishuMaterialGateway.validateImage("<svg onload='x'/>".getBytes(StandardCharsets.UTF_8)));
        assertThrows(
                IllegalArgumentException.class,
                () -> FeishuMaterialGateway.validateImage(new byte[FeishuMaterialGateway.MAX_IMAGE_BYTES + 1]));
        assertThrows(
                IllegalArgumentException.class,
                () -> FeishuMaterialGateway.validateImage(new byte[] {(byte) 0x89, 'P', 'N', 'G'}));
    }

    @Test
    void cancelsResponseBeforeAccumulatingMoreThanTenMegabytes() {
        var response = new FeishuMaterialGateway.BoundedResponse();
        Flow.Subscription subscription = mock(Flow.Subscription.class);
        response.onSubscribe(subscription);
        response.onNext(List.of(ByteBuffer.wrap(new byte[FeishuMaterialGateway.MAX_IMAGE_BYTES])));
        response.onNext(List.of(ByteBuffer.wrap(new byte[1])));
        verify(subscription).cancel();
        assertTrue(response.getBody().toCompletableFuture().isCompletedExceptionally());

        var small = new FeishuMaterialGateway.BoundedResponse();
        small.onSubscribe(mock(Flow.Subscription.class));
        small.onNext(List.of(ByteBuffer.wrap(new byte[] {1, 2}), ByteBuffer.wrap(new byte[] {3})));
        small.onComplete();
        assertArrayEquals(
                new byte[] {1, 2, 3}, small.getBody().toCompletableFuture().join());
    }

    @Test
    void rejectsNonOfficialEndpointsBeforeAnyNetworkRequest() {
        var transport = new FeishuMaterialGateway.BoundedOfficialTransport();
        for (String url : List.of(
                "http://open.feishu.cn/a",
                "https://example.com/a",
                "https://open.feishu.cn:444/a",
                "https://user:secret@open.feishu.cn/a")) {
            RawRequest request = new RawRequest();
            request.setReqUrl(url);
            assertThrows(IllegalArgumentException.class, () -> transport.execute(request));
        }
    }

    @Test
    void downloadsThroughSdkUsingTheOriginalMessageAndImageKey() throws Exception {
        var gateway = spy(new FeishuMaterialGateway(mock(SystemConfigRepository.class)));
        Client client = mock(Client.class, RETURNS_DEEP_STUBS);
        doReturn(client).when(gateway).client();
        var response = new GetMessageResourceResp();
        var data = new ByteArrayOutputStream();
        data.writeBytes(image("png"));
        response.setData(data);
        response.setCode(0);
        when(client.im().v1().messageResource().get(any(GetMessageResourceReq.class)))
                .thenReturn(response);
        assertEquals(
                "image/png", gateway.downloadImage("om_message", "img_test").mimeType());
        var request = ArgumentCaptor.forClass(GetMessageResourceReq.class);
        verify(client.im().v1().messageResource()).get(request.capture());
        assertEquals("om_message", request.getValue().getMessageId());
        assertEquals("img_test", request.getValue().getFileKey());
        assertEquals("image", request.getValue().getType());
        assertThrows(IllegalArgumentException.class, () -> gateway.downloadImage("../message", "img_test"));
        assertThrows(IllegalArgumentException.class, () -> gateway.downloadImage("m".repeat(129), "img_test"));
    }

    @Test
    void repliesOnlyToOriginalMessageWithStableDeduplicationUuid() throws Exception {
        var gateway = spy(new FeishuMaterialGateway(mock(SystemConfigRepository.class)));
        Client client = mock(Client.class, RETURNS_DEEP_STUBS);
        doReturn(client).when(gateway).client();
        var response = new ReplyMessageResp();
        response.setCode(0);
        when(client.im().v1().message().reply(any(ReplyMessageReq.class))).thenReturn(response);
        gateway.reply("om_message", "已收录：测试素材");
        var request = ArgumentCaptor.forClass(ReplyMessageReq.class);
        verify(client.im().v1().message()).reply(request.capture());
        assertEquals("om_message", request.getValue().getMessageId());
        var body = request.getValue().getReplyMessageReqBody();
        assertEquals("text", body.getMsgType());
        assertEquals(
                UUID.nameUUIDFromBytes("material-inbox:om_message".getBytes(StandardCharsets.UTF_8))
                        .toString(),
                body.getUuid());
        assertTrue(body.getContent().contains("已收录"));
    }

    @Test
    void readsAppIdentityFromExistingConfigurationAndFailsClosedWithoutCredentials() {
        var configs = mock(SystemConfigRepository.class);
        when(configs.findByConfigKey("feishu.ssoAppId"))
                .thenReturn(Optional.of(
                        SystemConfig.builder().configValue("cli_test").build()));
        when(configs.findByConfigKey("feishu.ssoAppSecret")).thenReturn(Optional.empty());
        var gateway = new FeishuMaterialGateway(configs);
        assertEquals("cli_test", gateway.appId());
        assertThrows(IllegalStateException.class, gateway::client);
    }

    private static byte[] image(String format) throws Exception {
        var image = new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB);
        var bytes = new ByteArrayOutputStream();
        assertTrue(ImageIO.write(image, format, bytes));
        return bytes.toByteArray();
    }
}
