package com.emie.designpm.project.controller;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.emie.designpm.auth.AuthSession;
import com.emie.designpm.project.service.ProjectExcelImportService;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.multipart.MultipartFile;

class ProjectImportControllerTest {
    @Test
    void workbookLimitStaysAt200MbForPreviewAndExecution() throws Exception {
        var controller = new ProjectImportController(mock(ProjectExcelImportService.class));
        var request = new MockHttpServletRequest();
        request.setAttribute("authSession", new AuthSession("admin", "admin", "管理员"));
        MultipartFile file = mock(MultipartFile.class);
        when(file.getSize()).thenReturn(200L * 1024 * 1024 + 1);
        assertEquals(413, controller.preview(file, request).getStatusCode().value());
        assertEquals(413, controller.execute(file, request).getStatusCode().value());
        verify(file, never()).getInputStream();
    }
}
