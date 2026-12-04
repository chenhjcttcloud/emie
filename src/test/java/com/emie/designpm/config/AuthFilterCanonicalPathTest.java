package com.emie.designpm.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import com.emie.designpm.admin.service.PermissionService;
import com.emie.designpm.auth.AuthSessions;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class AuthFilterCanonicalPathTest {
    @ParameterizedTest
    @ValueSource(strings = {"/api;probe/admin/configs", "/%61pi/admin/configs", "/api/admin;probe/configs"})
    void requiresAuthenticationForMvcPathAliases(String uri) throws Exception {
        var request = new MockHttpServletRequest("GET", uri);
        var response = new MockHttpServletResponse();
        var chain = new MockFilterChain();

        new AuthFilter().doFilter(request, response, chain);

        assertEquals(401, response.getStatus());
        assertNull(chain.getRequest());
    }

    @ParameterizedTest
    @CsvSource({
        "GET, /api/%61dmin/configs, admin.config.view",
        "PUT, /api/admin;probe/configs, admin.config.edit",
        "DELETE, /%61pi/admin/clear-data, admin.data.clear"
    })
    void checksTheSamePermissionForMvcPathAliases(String method, String uri, String permission) throws Exception {
        PermissionService permissions = mock(PermissionService.class);
        String token = AuthSessions.generateToken("path-permission-fixture", "designer", "权限测试");
        try {
            var request = new MockHttpServletRequest(method, uri);
            request.addHeader("X-Auth-Token", token);
            var response = new MockHttpServletResponse();
            var chain = new MockFilterChain();

            new AuthFilter(permissions).doFilter(request, response, chain);

            assertEquals(403, response.getStatus());
            assertNull(chain.getRequest());
            verify(permissions).has("designer", permission);
        } finally {
            AuthSessions.remove(token);
        }
    }

    @Test
    void appliesAuthenticationUnderAContextPath() throws Exception {
        var request = new MockHttpServletRequest("GET", "/workspace/api;probe/admin/configs");
        request.setContextPath("/workspace");
        var response = new MockHttpServletResponse();
        var chain = new MockFilterChain();

        new AuthFilter().doFilter(request, response, chain);

        assertEquals(401, response.getStatus());
        assertNull(chain.getRequest());
    }

    @Test
    void preservesAnonymousPublicConfigUnderAContextPath() throws Exception {
        var request = new MockHttpServletRequest("GET", "/workspace/api/admin/public-config");
        request.setContextPath("/workspace");
        var response = new MockHttpServletResponse();
        var chain = new MockFilterChain();

        new AuthFilter().doFilter(request, response, chain);

        assertEquals(200, response.getStatus());
        assertNotNull(chain.getRequest());
        assertEquals("no-store, no-cache, must-revalidate", response.getHeader("Cache-Control"));
    }

    @Test
    void rejectsInvalidPercentEscapesBeforeCallingMvc() throws Exception {
        var request = new MockHttpServletRequest("GET", "/api/%not-encoded/configs");
        var response = new MockHttpServletResponse();
        var chain = new MockFilterChain();

        new AuthFilter().doFilter(request, response, chain);

        assertEquals(400, response.getStatus());
        assertNull(chain.getRequest());
    }
}
