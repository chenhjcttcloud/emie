package com.emie.designpm.performance.controller;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.emie.designpm.performance.service.DesignerMonthlyDeliveryService;
import com.emie.designpm.performance.service.PerformanceService;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class PerformanceLeaderboardControllerTest {
    private final PerformanceService performance = mock(PerformanceService.class);
    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(
                    new PerformanceController(performance, mock(DesignerMonthlyDeliveryService.class)))
            .build();

    @Test
    void selectedMonthUsesActiveDesignerLeaderboard() throws Exception {
        when(performance.activeDesignerLeaderboard("2026-11"))
                .thenReturn(List.of(Map.of("userId", "d1", "name", "在职设计师", "points", 42.5d)));

        mvc.perform(get("/api/performance/leaderboard").param("month", "2026-11"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].userId").value("d1"))
                .andExpect(jsonPath("$[0].name").value("在职设计师"))
                .andExpect(jsonPath("$[0].points").value(42.5d));

        verify(performance).activeDesignerLeaderboard("2026-11");
        verifyNoMoreInteractions(performance);
    }

    @Test
    void omittedMonthUsesActiveDesignerLeaderboard() throws Exception {
        when(performance.activeDesignerLeaderboard(null)).thenReturn(List.of());

        mvc.perform(get("/api/performance/leaderboard"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        verify(performance).activeDesignerLeaderboard(null);
        verifyNoMoreInteractions(performance);
    }
}
