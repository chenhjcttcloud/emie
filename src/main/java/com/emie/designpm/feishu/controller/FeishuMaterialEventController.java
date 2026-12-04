package com.emie.designpm.feishu.controller;

import com.emie.designpm.feishu.service.FeishuMaterialEventVerifier;
import com.emie.designpm.feishu.service.FeishuMaterialInboxService;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
public class FeishuMaterialEventController {
    private final FeishuMaterialEventVerifier verifier;
    private final FeishuMaterialInboxService inbox;

    public FeishuMaterialEventController(FeishuMaterialEventVerifier verifier, FeishuMaterialInboxService inbox) {
        this.verifier = verifier;
        this.inbox = inbox;
    }

    @PostMapping(value = "/api/feishu/material-inbox/events", consumes = MediaType.APPLICATION_JSON_VALUE)
    public Map<String, Object> receive(HttpServletRequest request, @RequestHeader HttpHeaders headers)
            throws IOException {
        byte[] body = request.getInputStream().readNBytes(FeishuMaterialEventVerifier.MAX_BODY_BYTES + 1);
        if (body.length > FeishuMaterialEventVerifier.MAX_BODY_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "飞书事件正文超过限制");
        }
        var verified = verifier.verify(body, headers);
        if (verified.challenge() != null) return Map.of("challenge", verified.challenge());
        if (verified.message() != null) inbox.enqueue(verified.message());
        return Map.of("code", 0);
    }
}
