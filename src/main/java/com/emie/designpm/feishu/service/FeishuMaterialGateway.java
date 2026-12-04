package com.emie.designpm.feishu.service;

import com.emie.designpm.admin.repository.SystemConfigRepository;
import com.emie.designpm.entity.SystemConfig;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lark.oapi.Client;
import com.lark.oapi.core.httpclient.IHttpTransport;
import com.lark.oapi.core.request.RawRequest;
import com.lark.oapi.core.response.RawResponse;
import com.lark.oapi.core.utils.Jsons;
import com.lark.oapi.service.im.v1.model.GetMessageResourceReq;
import com.lark.oapi.service.im.v1.model.ReplyMessageReq;
import com.lark.oapi.service.im.v1.model.ReplyMessageReqBody;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.Flow;
import java.util.concurrent.TimeUnit;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.MemoryCacheImageInputStream;
import org.springframework.stereotype.Service;

/** 飞书素材收件箱唯一的远程边界；端点固定为官方 API，回复只指向原消息。 */
@Service
public class FeishuMaterialGateway {
    static final int MAX_IMAGE_BYTES = 10 * 1024 * 1024;
    private static final long MAX_IMAGE_PIXELS = 20_000_000;
    private static final String API = "https://open.feishu.cn";
    private final SystemConfigRepository configs;

    public FeishuMaterialGateway(SystemConfigRepository configs) {
        this.configs = configs;
    }

    public record Image(byte[] bytes, String mimeType) {}

    public String appId() {
        return cfg("feishu.ssoAppId");
    }

    public Image downloadImage(String messageId, String imageKey) {
        requireIdentifier(messageId, 128);
        requireIdentifier(imageKey, 256);
        try {
            var response = client().im()
                    .v1()
                    .messageResource()
                    .get(GetMessageResourceReq.newBuilder()
                            .messageId(messageId)
                            .fileKey(imageKey)
                            .type("image")
                            .build());
            if (!response.success() || response.getData() == null) {
                throw new IllegalStateException("飞书图片下载失败");
            }
            var raw = response.getRawResponse();
            if (raw != null && raw.getStatusCode() / 100 != 2) {
                throw new IllegalStateException("飞书图片下载失败");
            }
            return validateImage(response.getData().toByteArray());
        } catch (IllegalArgumentException | IllegalStateException ex) {
            throw ex;
        } catch (Exception ex) {
            // SDK 异常可能包含原始响应；不将远端内容或应用凭据拼入业务错误。
            if (ex instanceof InterruptedException) Thread.currentThread().interrupt();
            throw new IllegalStateException("飞书图片下载失败");
        }
    }

    public void reply(String messageId, String text) {
        requireIdentifier(messageId, 128);
        if (text == null || text.isBlank() || text.length() > 4000) {
            throw new IllegalArgumentException("飞书回复内容无效");
        }
        try {
            var response = client().im()
                    .v1()
                    .message()
                    .reply(ReplyMessageReq.newBuilder()
                            .messageId(messageId)
                            .replyMessageReqBody(ReplyMessageReqBody.newBuilder()
                                    .msgType("text")
                                    .content(new ObjectMapper().writeValueAsString(Map.of("text", text)))
                                    .uuid(UUID.nameUUIDFromBytes(
                                                    ("material-inbox:" + messageId).getBytes(StandardCharsets.UTF_8))
                                            .toString())
                                    .build())
                            .build());
            if (!response.success()) throw new IllegalStateException("飞书收录回复失败");
        } catch (IllegalArgumentException | IllegalStateException ex) {
            throw ex;
        } catch (Exception ex) {
            if (ex instanceof InterruptedException) Thread.currentThread().interrupt();
            throw new IllegalStateException("飞书收录回复失败");
        }
    }

    Client client() {
        String id = appId();
        String secret = cfg("feishu.ssoAppSecret");
        if (id.isBlank() || secret.isBlank()) throw new IllegalStateException("飞书统一应用尚未配置");
        return Client.newBuilder(id, secret)
                .openBaseUrl(API)
                .logReqAtDebug(false)
                .requestTimeout(20, TimeUnit.SECONDS)
                .httpTransport(new BoundedOfficialTransport())
                .build();
    }

    private String cfg(String key) {
        return configs.findByConfigKey(key)
                .map(SystemConfig::getConfigValue)
                .map(String::trim)
                .orElse("");
    }

    private static void requireIdentifier(String value, int max) {
        if (value == null || value.length() > max || !value.matches("[A-Za-z0-9_-]{1,256}")) {
            throw new IllegalArgumentException("飞书消息资源标识无效");
        }
    }

    static Image validateImage(byte[] bytes) {
        if (bytes == null || bytes.length == 0 || bytes.length > MAX_IMAGE_BYTES) {
            throw new IllegalArgumentException("飞书图片须小于等于 10MB");
        }
        try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw new IllegalArgumentException("飞书素材须为有效的 PNG、JPEG 或 GIF 图片");
            ImageReader reader = readers.next();
            try {
                String format = reader.getFormatName().toLowerCase(Locale.ROOT);
                String mime =
                        switch (format) {
                            case "png" -> "image/png";
                            case "jpeg", "jpg" -> "image/jpeg";
                            case "gif" -> "image/gif";
                            default -> throw new IllegalArgumentException("飞书素材须为 PNG、JPEG 或 GIF 图片");
                        };
                reader.setInput(input, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width <= 0 || height <= 0 || (long) width * height > MAX_IMAGE_PIXELS) {
                    throw new IllegalArgumentException("飞书图片尺寸过大");
                }
                if (reader.read(0) == null) throw new IllegalArgumentException("飞书图片无法解码");
                return new Image(bytes, mime);
            } finally {
                reader.dispose();
            }
        } catch (IOException ex) {
            throw new IllegalArgumentException("飞书图片无法解码");
        }
    }

    /** SDK 保留 token/接口协议处理，传输层对响应流设硬上限并禁止重定向。 */
    static final class BoundedOfficialTransport implements IHttpTransport {
        private static final HttpClient HTTP = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();

        @Override
        public RawResponse execute(RawRequest request) throws Exception {
            URI uri = URI.create(request.getReqUrl());
            if (!"https".equals(uri.getScheme())
                    || !"open.feishu.cn".equals(uri.getHost())
                    || uri.getUserInfo() != null
                    || (uri.getPort() != -1 && uri.getPort() != 443)) {
                throw new IllegalArgumentException("飞书请求端点无效");
            }
            var builder = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(20));
            if (request.getHeaders() != null) {
                request.getHeaders().forEach((name, values) -> values.forEach(value -> builder.header(name, value)));
            }
            if (request.getBody() == null) {
                builder.method(request.getHttpMethod(), HttpRequest.BodyPublishers.noBody());
            } else {
                builder.setHeader("Content-Type", "application/json; charset=utf-8");
                String json =
                        (request.isSupportLong2String() ? Jsons.LONG_TO_STR : Jsons.DEFAULT).toJson(request.getBody());
                builder.method(
                        request.getHttpMethod(), HttpRequest.BodyPublishers.ofString(json, StandardCharsets.UTF_8));
            }
            var response = HTTP.send(builder.build(), ignored -> new BoundedResponse());
            if (response.statusCode() / 100 == 3) throw new IllegalStateException("飞书请求不接受重定向");
            RawResponse result = new RawResponse();
            result.setStatusCode(response.statusCode());
            result.setHeaders(response.headers().map());
            result.setContentType(response.headers().firstValue("Content-Type").orElse("application/octet-stream"));
            result.setBody(response.body());
            return result;
        }
    }

    static final class BoundedResponse implements HttpResponse.BodySubscriber<byte[]> {
        private final CompletableFuture<byte[]> body = new CompletableFuture<>();
        private final ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        private Flow.Subscription subscription;

        @Override
        public CompletionStage<byte[]> getBody() {
            return body;
        }

        @Override
        public void onSubscribe(Flow.Subscription value) {
            subscription = value;
            value.request(1);
        }

        @Override
        public void onNext(List<ByteBuffer> buffers) {
            if (body.isDone()) return;
            for (ByteBuffer buffer : buffers) {
                if ((long) bytes.size() + buffer.remaining() > MAX_IMAGE_BYTES) {
                    subscription.cancel();
                    body.completeExceptionally(new IOException("飞书图片超过 10MB"));
                    return;
                }
                byte[] chunk = new byte[buffer.remaining()];
                buffer.get(chunk);
                bytes.writeBytes(chunk);
            }
            subscription.request(1);
        }

        @Override
        public void onError(Throwable error) {
            body.completeExceptionally(error);
        }

        @Override
        public void onComplete() {
            body.complete(bytes.toByteArray());
        }
    }
}
