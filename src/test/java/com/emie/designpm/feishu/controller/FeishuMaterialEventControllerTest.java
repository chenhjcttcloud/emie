package com.emie.designpm.feishu.controller;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.emie.designpm.feishu.service.FeishuMaterialEventVerifier;
import com.emie.designpm.feishu.service.FeishuMaterialInboxService;
import com.emie.designpm.feishu.service.FeishuMaterialMessage;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;

class FeishuMaterialEventControllerTest {
    private final FeishuMaterialEventVerifier verifier = mock(FeishuMaterialEventVerifier.class);
    private final FeishuMaterialInboxService inbox = mock(FeishuMaterialInboxService.class);
    private final org.springframework.test.web.servlet.MockMvc mvc = MockMvcBuilders.standaloneSetup(
                    new FeishuMaterialEventController(verifier, inbox))
            .build();

    @Test
    void acknowledgesOnlyAfterAuthenticatedMessageIsPersisted() throws Exception {
        var message = new FeishuMaterialMessage("om_test", "ou_sender", "", List.of("img_test"));
        when(verifier.verify(any(), any())).thenReturn(new FeishuMaterialEventVerifier.Verification(null, message));
        mvc.perform(post("/api/feishu/material-inbox/events")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0));
        verify(inbox).enqueue(message);
    }

    @Test
    void challengeNeverEnqueuesMaterialAndAuthenticationFailureNeverReachesQueue() throws Exception {
        when(verifier.verify(any(), any())).thenReturn(new FeishuMaterialEventVerifier.Verification("challenge", null));
        mvc.perform(post("/api/feishu/material-inbox/events")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.challenge").value("challenge"));
        verifyNoInteractions(inbox);
        when(verifier.verify(any(), any())).thenThrow(new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        mvc.perform(post("/api/feishu/material-inbox/events")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(inbox);
    }

    @Test
    void rejectsOversizedRequestBeforeVerifierAndDoesNotAcknowledgeQueueFailures() throws Exception {
        mvc.perform(post("/api/feishu/material-inbox/events")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(new byte[FeishuMaterialEventVerifier.MAX_BODY_BYTES + 1]))
                .andExpect(status().isPayloadTooLarge());
        verifyNoInteractions(verifier, inbox);
        var message = new FeishuMaterialMessage("om_test", "ou_sender", "", List.of("img_test"));
        when(verifier.verify(any(), any())).thenReturn(new FeishuMaterialEventVerifier.Verification(null, message));
        doThrow(new IllegalStateException("database unavailable")).when(inbox).enqueue(message);
        assertThrows(
                Exception.class,
                () -> mvc.perform(post("/api/feishu/material-inbox/events")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}")));
    }
}
