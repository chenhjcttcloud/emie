package com.emie.designpm.feishu.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.web.server.ResponseStatusException;

class FeishuMaterialEventVerifierTest {
    private static final String TOKEN = "test-verification-token";
    private static final String KEY = "test-encryption-key";
    private static final long NOW = 1_800_000_000;
    private final ObjectMapper json = new ObjectMapper();
    private final FeishuMaterialGateway gateway = mock(FeishuMaterialGateway.class);

    private FeishuMaterialEventVerifier verifier(boolean enabled, String token, String key) {
        when(gateway.appId()).thenReturn("cli_material_test");
        return new FeishuMaterialEventVerifier(
                enabled, token, key, gateway, json, Clock.fixed(Instant.ofEpochSecond(NOW), ZoneOffset.UTC));
    }

    private FeishuMaterialEventVerifier verifier() {
        return verifier(true, TOKEN, KEY);
    }

    @Test
    void verifiesImageIdentityAndEncryptedEvent() throws Exception {
        byte[] plain = json.writeValueAsBytes(event("image", Map.of("image_key", "img_test")));
        var verified = verifier().verify(plain, signed(plain, NOW));
        assertNull(verified.challenge());
        assertEquals(new FeishuMaterialMessage("om_message", "ou_sender", "", List.of("img_test")), verified.message());

        byte[] encrypted = encrypt(plain);
        assertEquals(
                verified.message(),
                verifier().verify(encrypted, signed(encrypted, NOW)).message());
    }

    @Test
    void acceptsUnsignedChallengeOnlyWithCorrectTokenAndOptionalAppIdentity() throws Exception {
        byte[] challenge =
                json.writeValueAsBytes(Map.of("type", "url_verification", "challenge", "nonce", "token", TOKEN));
        var result = verifier().verify(challenge, new HttpHeaders());
        assertEquals("nonce", result.challenge());
        assertNull(result.message());
        assertEquals(
                "nonce",
                verifier().verify(encrypt(challenge), new HttpHeaders()).challenge());

        byte[] wrongToken =
                json.writeValueAsBytes(Map.of("type", "url_verification", "challenge", "nonce", "token", "bad"));
        assertStatus(401, () -> verifier().verify(wrongToken, new HttpHeaders()));
        byte[] wrongApp = json.writeValueAsBytes(
                Map.of("type", "url_verification", "challenge", "nonce", "token", TOKEN, "app_id", "another-app"));
        assertStatus(401, () -> verifier().verify(wrongApp, new HttpHeaders()));
        HttpHeaders invalidSignature = signed(challenge, NOW);
        invalidSignature.set("X-Lark-Signature", "0".repeat(64));
        assertStatus(401, () -> verifier().verify(challenge, invalidSignature));
    }

    @Test
    void rejectsDisabledUnconfiguredUnsignedStaleAndTamperedEvents() throws Exception {
        byte[] body = json.writeValueAsBytes(event("image", Map.of("image_key", "img_test")));
        assertStatus(404, () -> verifier(false, TOKEN, KEY).verify(body, signed(body, NOW)));
        assertStatus(503, () -> verifier(true, "", KEY).verify(body, signed(body, NOW)));
        assertStatus(503, () -> verifier(true, TOKEN, "").verify(body, signed(body, NOW)));
        assertStatus(401, () -> verifier().verify(body, new HttpHeaders()));
        assertStatus(401, () -> verifier().verify(body, signed(body, NOW - 301)));
        assertStatus(401, () -> verifier().verify(body, signed(body, NOW + 301)));
        HttpHeaders signature = signed(body, NOW);
        byte[] tampered = new String(body, StandardCharsets.UTF_8)
                .replace("img_test", "img_fake")
                .getBytes(StandardCharsets.UTF_8);
        assertStatus(401, () -> verifier().verify(tampered, signature));
        assertStatus(413, () -> verifier().verify(new byte[65537], signature));
    }

    @Test
    void rejectsWrongAppTokenSenderAndUnsupportedTypes() throws Exception {
        ObjectNode wrongApp = event("image", Map.of("image_key", "img_test"));
        ((ObjectNode) wrongApp.path("header")).put("app_id", "another_app");
        assertEventStatus(401, wrongApp);
        ObjectNode wrongToken = event("image", Map.of("image_key", "img_test"));
        ((ObjectNode) wrongToken.path("header")).put("token", "not-token");
        assertEventStatus(401, wrongToken);
        ObjectNode bot = event("image", Map.of("image_key", "img_test"));
        ((ObjectNode) bot.path("event").path("sender")).put("sender_type", "app");
        assertEventStatus(400, bot);
        ObjectNode missingIdentity = event("image", Map.of("image_key", "img_test"));
        ((ObjectNode) missingIdentity.path("event").path("sender").path("sender_id")).remove("open_id");
        assertEventStatus(400, missingIdentity);
        assertEventStatus(400, event("file", Map.of("file_key", "file_test")));
        ObjectNode longId = event("image", Map.of("image_key", "img_test"));
        ((ObjectNode) longId.path("event").path("message")).put("message_id", "m".repeat(129));
        assertEventStatus(400, longId);
    }

    @Test
    void preservesLinksDeduplicatesPostImagesAndIgnoresOrdinaryChat() throws Exception {
        var ordinary = event("text", Map.of("text", "你好，在吗"));
        assertNull(verifyEvent(ordinary).message());
        var link = event("text", Map.of("text", "这个包装好看 https://example.com/item/1"));
        assertEquals(
                "这个包装好看 https://example.com/item/1", verifyEvent(link).message().text());

        var post = Map.of(
                "zh_cn",
                Map.of(
                        "title",
                        "",
                        "content",
                        List.of(List.of(
                                Map.of("tag", "text", "text", "设计参考"),
                                Map.of("tag", "img", "image_key", "img_one"),
                                Map.of("tag", "img", "image_key", "img_one"),
                                Map.of("tag", "img", "image_key", "img_two")))));
        var received = verifyEvent(event("post", post)).message();
        assertEquals("设计参考", received.text());
        assertEquals(List.of("img_one", "img_two"), received.imageKeys());

        var group = event("image", Map.of("image_key", "img_test"));
        ((ObjectNode) group.path("event").path("message")).put("chat_type", "group");
        assertNull(verifyEvent(group).message());
        var otherEvent = event("image", Map.of("image_key", "img_test"));
        ((ObjectNode) otherEvent.path("header")).put("event_type", "im.message.read_v1");
        assertNull(verifyEvent(otherEvent).message());
    }

    @Test
    void rejectsTooManyImagesDuplicateJsonAndInvalidEncryption() throws Exception {
        var images = java.util.stream.IntStream.range(0, 6)
                .mapToObj(i -> Map.of("tag", "img", "image_key", "img_" + i))
                .toList();
        assertEventStatus(400, event("post", Map.of("title", "参考", "content", List.of(images))));
        byte[] duplicate = "{\"schema\":\"2.0\",\"schema\":\"2.0\"}".getBytes(StandardCharsets.UTF_8);
        assertStatus(400, () -> verifier().verify(duplicate, signed(duplicate, NOW)));
        byte[] invalidEncryption = json.writeValueAsBytes(Map.of("encrypt", "invalid-base64"));
        assertStatus(401, () -> verifier().verify(invalidEncryption, signed(invalidEncryption, NOW)));
    }

    private ObjectNode event(String type, Object content) throws Exception {
        return json.valueToTree(Map.of(
                "schema", "2.0",
                "header", Map.of("event_type", "im.message.receive_v1", "token", TOKEN, "app_id", "cli_material_test"),
                "event",
                        Map.of(
                                "sender", Map.of("sender_type", "user", "sender_id", Map.of("open_id", "ou_sender")),
                                "message",
                                        Map.of(
                                                "message_id",
                                                "om_message",
                                                "chat_type",
                                                "p2p",
                                                "message_type",
                                                type,
                                                "content",
                                                json.writeValueAsString(content)))));
    }

    private FeishuMaterialEventVerifier.Verification verifyEvent(ObjectNode event) throws Exception {
        byte[] bytes = json.writeValueAsBytes(event);
        return verifier().verify(bytes, signed(bytes, NOW));
    }

    private void assertEventStatus(int status, ObjectNode event) throws Exception {
        byte[] bytes = json.writeValueAsBytes(event);
        assertStatus(status, () -> verifier().verify(bytes, signed(bytes, NOW)));
    }

    private HttpHeaders signed(byte[] body, long timestamp) throws Exception {
        String time = Long.toString(timestamp);
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        digest.update((time + "test-nonce" + KEY).getBytes(StandardCharsets.UTF_8));
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-Lark-Request-Timestamp", time);
        headers.set("X-Lark-Request-Nonce", "test-nonce");
        headers.set("X-Lark-Signature", HexFormat.of().formatHex(digest.digest(body)));
        return headers;
    }

    private byte[] encrypt(byte[] plain) throws Exception {
        byte[] key = MessageDigest.getInstance("SHA-256").digest(KEY.getBytes(StandardCharsets.UTF_8));
        byte[] iv = "test-iv-16-bytes".getBytes(StandardCharsets.UTF_8);
        Cipher cipher = Cipher.getInstance("AES/CBC/PKCS5Padding");
        cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new IvParameterSpec(iv));
        byte[] encrypted = cipher.doFinal(plain);
        byte[] envelope = new byte[iv.length + encrypted.length];
        System.arraycopy(iv, 0, envelope, 0, iv.length);
        System.arraycopy(encrypted, 0, envelope, iv.length, encrypted.length);
        return json.writeValueAsBytes(Map.of("encrypt", Base64.getEncoder().encodeToString(envelope)));
    }

    private static void assertStatus(int status, org.junit.jupiter.api.function.Executable action) {
        assertEquals(
                status,
                assertThrows(ResponseStatusException.class, action)
                        .getStatusCode()
                        .value());
    }
}
