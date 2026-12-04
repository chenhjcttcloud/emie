package com.emie.designpm.points.controller;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.emie.designpm.auth.AuthSession;
import com.emie.designpm.points.service.PointAuditService;
import java.net.URI;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class PointLogRoutingTest {
    private final PointAuditService audit = mock(PointAuditService.class);
    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new PointsController(null, null, null, null, audit))
            .build();

    @ParameterizedTest
    @CsvSource({
        "/api/points/logs,logs",
        "/api/points/audit,audit",
        "/api/points/%61udit,audit",
        "/api/points/audit;test=1,audit"
    })
    void dispatchesByMatchedRoute(String path, String expected) throws Exception {
        when(audit.logs(anyMap(), eq(2), eq(10))).thenReturn(Map.of("kind", "logs"));
        when(audit.audit(anyMap(), eq(2), eq(10))).thenReturn(Map.of("kind", "audit"));

        mvc.perform(get(URI.create(path))
                        .param("page", "2")
                        .param("size", "10")
                        .requestAttr("authSession", new AuthSession("a1", "admin", "管理员")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.kind").value(expected));
    }

    @Test
    void requiresAnAdminBeforeQueryingEitherSource() throws Exception {
        for (String path : new String[] {"/api/points/logs", "/api/points/audit"}) {
            mvc.perform(get(path).requestAttr("authSession", new AuthSession("d1", "designer", "设计师")))
                    .andExpect(status().isForbidden());
        }
        verifyNoInteractions(audit);
    }
}
