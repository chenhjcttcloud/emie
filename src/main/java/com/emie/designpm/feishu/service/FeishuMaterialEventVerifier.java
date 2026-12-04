package com.emie.designpm.feishu.service;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.StreamReadConstraints;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.util.Arrays;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/** 独立验证原始请求，不调用会记录完整事件正文的 SDK dispatcher。 */
@Service
public class FeishuMaterialEventVerifier {
    public static final int MAX_BODY_BYTES = 64 * 1024;
    private final boolean enabled;
    private final String verificationToken;
    private final String encryptKey;
    private final FeishuMaterialGateway gateway;
    private final ObjectMapper mapper;
    private final Clock clock;

    @Autowired
    public FeishuMaterialEventVerifier(
            @Value("${app.feishu.material-inbox.enabled:false}") boolean enabled,
            @Value("${app.feishu.material-inbox.verification-token:}") String verificationToken,
            @Value("${app.feishu.material-inbox.encrypt-key:}") String encryptKey,
            FeishuMaterialGateway gateway,
            ObjectMapper mapper) {
        this(enabled, verificationToken, encryptKey, gateway, mapper, Clock.systemUTC());
    }

    FeishuMaterialEventVerifier(
            boolean enabled,
            String verificationToken,
            String encryptKey,
            FeishuMaterialGateway gateway,
            ObjectMapper mapper,
            Clock clock) {
        this.enabled = enabled;
        this.verificationToken = verificationToken == null ? "" : verificationToken.trim();
        this.encryptKey = encryptKey == null ? "" : encryptKey.trim();
        this.gateway = gateway;
        this.mapper = mapper.copy()
                .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                .enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION);
        this.mapper
                .getFactory()
                .setStreamReadConstraints(StreamReadConstraints.builder()
                        .maxNestingDepth(24)
                        .maxStringLength(MAX_BODY_BYTES)
                        .maxNumberLength(32)
                        .build());
        this.clock = clock;
    }

    public record Verification(String challenge, FeishuMaterialMessage message) {}

    public Verification verify(byte[] rawBody, HttpHeaders headers) {
        if (!enabled) throw status(HttpStatus.NOT_FOUND, "素材收件箱未启用");
        String appId = gateway.appId();
        if (verificationToken.isBlank() || encryptKey.isBlank() || appId == null || appId.isBlank()) {
            throw status(HttpStatus.SERVICE_UNAVAILABLE, "素材收件箱认证配置不完整");
        }
        if (rawBody == null || rawBody.length == 0) throw invalid();
        if (rawBody.length > MAX_BODY_BYTES) throw status(HttpStatus.PAYLOAD_TOO_LARGE, "飞书事件正文超过限制");
        JsonNode body = object(rawBody);
        if (body.has("encrypt")) body = object(decrypt(requiredText(body, "encrypt", MAX_BODY_BYTES)));

        if ("url_verification".equals(body.path("type").asText())) {
            // 飞书初次 URL 校验没有事件签名；此分支只回传随机 challenge，不产生任何业务写入。
            if (headers != null && headers.containsKey("X-Lark-Signature")) verifySignature(rawBody, headers);
            requireEqual(verificationToken, body.path("token").asText());
            if (body.has("app_id")) requireEqual(appId, body.path("app_id").asText());
            if (body.path("header").has("app_id"))
                requireEqual(appId, body.path("header").path("app_id").asText());
            return new Verification(requiredText(body, "challenge", 1024), null);
        }

        verifySignature(rawBody, headers);
        if (!"2.0".equals(body.path("schema").asText())) throw invalid();
        JsonNode header = body.path("header");
        requireEqual(verificationToken, header.path("token").asText());
        requireEqual(appId, header.path("app_id").asText());
        if (!"im.message.receive_v1".equals(header.path("event_type").asText())) {
            return new Verification(null, null);
        }
        JsonNode event = body.path("event");
        JsonNode sender = event.path("sender");
        if (!"user".equals(sender.path("sender_type").asText())) throw invalid();
        String openId = identifier(sender.path("sender_id"), "open_id", 128);
        JsonNode message = event.path("message");
        if (!"p2p".equals(message.path("chat_type").asText())) return new Verification(null, null);
        String messageId = identifier(message, "message_id", 128);
        String type = requiredText(message, "message_type", 32);
        JsonNode content =
                object(requiredText(message, "content", MAX_BODY_BYTES).getBytes(StandardCharsets.UTF_8));
        Set<String> images = new LinkedHashSet<>();
        StringBuilder text = new StringBuilder();
        switch (type) {
            case "image" -> images.add(identifier(content, "image_key"));
            case "text" -> {
                String value = requiredText(content, "text", 8000);
                if (!java.util.regex.Pattern.compile("https?://\\S+", java.util.regex.Pattern.CASE_INSENSITIVE)
                        .matcher(value)
                        .find()) return new Verification(null, null);
                appendText(text, value);
            }
            case "post" -> parsePost(content, text, images);
            default -> throw invalid();
        }
        if (text.isEmpty() && images.isEmpty()) throw invalid();
        return new Verification(
                null,
                new FeishuMaterialMessage(messageId, openId, text.toString().trim(), List.copyOf(images)));
    }

    private void verifySignature(byte[] rawBody, HttpHeaders headers) {
        if (headers == null) throw unauthorized();
        String timestamp = headers.getFirst("X-Lark-Request-Timestamp");
        String nonce = headers.getFirst("X-Lark-Request-Nonce");
        String signature = headers.getFirst("X-Lark-Signature");
        if (timestamp == null
                || !timestamp.matches("[0-9]{1,12}")
                || nonce == null
                || nonce.isBlank()
                || nonce.length() > 256
                || signature == null
                || !signature.matches("[a-fA-F0-9]{64}")) throw unauthorized();
        long seconds = Long.parseLong(timestamp);
        long now = clock.instant().getEpochSecond();
        if (seconds < now - 300 || seconds > now + 300) throw unauthorized();
        try {
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            sha.update((timestamp + nonce + encryptKey).getBytes(StandardCharsets.UTF_8));
            if (!MessageDigest.isEqual(sha.digest(rawBody), HexFormat.of().parseHex(signature))) throw unauthorized();
        } catch (java.security.NoSuchAlgorithmException ex) {
            throw status(HttpStatus.SERVICE_UNAVAILABLE, "素材收件箱认证不可用");
        }
    }

    private byte[] decrypt(String encrypted) {
        try {
            byte[] payload = Base64.getDecoder().decode(encrypted);
            if (payload.length < 32 || payload.length % 16 != 0) throw unauthorized();
            byte[] key = MessageDigest.getInstance("SHA-256").digest(encryptKey.getBytes(StandardCharsets.UTF_8));
            Cipher aes = Cipher.getInstance("AES/CBC/PKCS5Padding");
            aes.init(
                    Cipher.DECRYPT_MODE,
                    new SecretKeySpec(key, "AES"),
                    new IvParameterSpec(Arrays.copyOf(payload, 16)));
            return aes.doFinal(payload, 16, payload.length - 16);
        } catch (ResponseStatusException ex) {
            throw ex;
        } catch (Exception ex) {
            throw unauthorized();
        }
    }

    private void parsePost(JsonNode content, StringBuilder text, Set<String> images) {
        if (!content.has("content")) {
            JsonNode localized = null;
            for (String locale : List.of("zh_cn", "en_us", "zh_hk", "zh_tw", "ja_jp")) {
                if (content.path(locale).isObject()) {
                    localized = content.path(locale);
                    break;
                }
            }
            if (localized == null) throw invalid();
            content = localized;
        }
        if (content.has("title")) appendText(text, postText(content, "title", 1000));
        JsonNode lines = content.path("content");
        if (!lines.isArray() || lines.size() > 100) throw invalid();
        int elements = 0;
        for (JsonNode line : lines) {
            if (!line.isArray()) throw invalid();
            for (JsonNode element : line) {
                if (++elements > 300) throw invalid();
                switch (element.path("tag").asText()) {
                    case "img" -> images.add(identifier(element, "image_key"));
                    case "text" -> appendText(text, postText(element, "text", 8000));
                    case "a" -> {
                        if (element.has("text")) appendText(text, postText(element, "text", 2000));
                        if (element.has("href")) appendText(text, requiredText(element, "href", 2000));
                    }
                        // 富文本中的样式、表情和 @ 不引入额外抓取或执行行为。
                    default -> {}
                }
                if (images.size() > 5) throw status(HttpStatus.BAD_REQUEST, "单条素材消息最多包含 5 张图片");
            }
        }
    }

    private static void appendText(StringBuilder target, String value) {
        if (value.isBlank()) return;
        if (!target.isEmpty()) target.append('\n');
        target.append(value);
        if (target.length() > 8000) throw invalid();
    }

    private JsonNode object(byte[] bytes) {
        try {
            JsonNode node = mapper.readTree(bytes);
            if (node == null || !node.isObject()) throw invalid();
            return node;
        } catch (ResponseStatusException ex) {
            throw ex;
        } catch (Exception ex) {
            throw invalid();
        }
    }

    private static String identifier(JsonNode parent, String field) {
        return identifier(parent, field, 256);
    }

    private static String identifier(JsonNode parent, String field, int max) {
        String value = requiredText(parent, field, max);
        if (!value.matches("[A-Za-z0-9_-]{1,256}")) throw invalid();
        return value;
    }

    private static String postText(JsonNode parent, String field, int max) {
        JsonNode value = parent.path(field);
        if (!value.isTextual() || value.asText().length() > max) throw invalid();
        return value.asText();
    }

    private static String requiredText(JsonNode parent, String field, int max) {
        JsonNode value = parent.path(field);
        if (!value.isTextual() || value.asText().isBlank() || value.asText().length() > max) throw invalid();
        return value.asText();
    }

    private static void requireEqual(String expected, String supplied) {
        if (!MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8), supplied.getBytes(StandardCharsets.UTF_8))) {
            throw unauthorized();
        }
    }

    private static ResponseStatusException invalid() {
        return status(HttpStatus.BAD_REQUEST, "飞书素材消息格式不受支持");
    }

    private static ResponseStatusException unauthorized() {
        return status(HttpStatus.UNAUTHORIZED, "飞书事件认证失败");
    }

    private static ResponseStatusException status(HttpStatus status, String reason) {
        return new ResponseStatusException(status, reason);
    }
}
