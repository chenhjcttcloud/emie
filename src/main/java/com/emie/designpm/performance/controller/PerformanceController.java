package com.emie.designpm.performance.controller;

import com.emie.designpm.admin.service.PermissionCatalog;
import com.emie.designpm.auth.AuthSession;
import com.emie.designpm.entity.*;
import com.emie.designpm.performance.service.DesignerMonthlyDeliveryService;
import com.emie.designpm.performance.service.PerformanceService;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.*;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/performance")
public class PerformanceController {
    private static final MediaType XLSX =
            MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

    private final PerformanceService service;
    private final DesignerMonthlyDeliveryService deliveries;

    public PerformanceController(PerformanceService s, DesignerMonthlyDeliveryService deliveries) {
        service = s;
        this.deliveries = deliveries;
    }

    @GetMapping("/leaderboard")
    public List<Map<String, Object>> leaderboard(@RequestParam(required = false) String month) {
        return service.activeDesignerLeaderboard(month);
    }

    @GetMapping("/designer-leaderboard")
    public ResponseEntity<?> designerLeaderboard(
            @RequestParam(required = false) String month, HttpServletRequest request) {
        AuthSession current = (AuthSession) request.getAttribute("authSession");
        String role = current == null ? "" : PermissionCatalog.normalizeRole(current.role());
        if (!Set.of("admin", "planner").contains(role))
            return ResponseEntity.status(403).body(Map.of("error", "仅管理员和产品企划可查看设计师积分总览"));
        try {
            return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.designerLeaderboard(month));
        } catch (IllegalArgumentException | java.time.format.DateTimeParseException e) {
            return ResponseEntity.badRequest().body(Map.of("error", "月份格式应为 YYYY-MM"));
        }
    }

    @GetMapping("/designer-monthly-report")
    public ResponseEntity<?> designerMonthlyReport(@RequestParam String month, HttpServletRequest r) {
        if (!admin(r)) return ResponseEntity.status(403).body(Map.of("error", "仅管理员可查看设计师月度绩效表"));
        try {
            if (month.length() == 4) java.time.Year.parse(month);
            else java.time.YearMonth.parse(month);
            return ResponseEntity.ok(service.designerMonthlyReport(month));
        } catch (java.time.format.DateTimeParseException e) {
            return ResponseEntity.badRequest().body(Map.of("error", "时间格式应为 YYYY-MM 或 YYYY"));
        } catch (RuntimeException e) {
            return ResponseEntity.internalServerError().body(Map.of("error", "月度绩效加载失败，请稍后重试"));
        }
    }

    @GetMapping("/designer-monthly-report/export")
    public ResponseEntity<?> exportDesignerMonthlyReport(
            @RequestParam String month, @RequestParam(required = false) String ruleVersion, HttpServletRequest r) {
        if (!admin(r)) return ResponseEntity.status(403).body(Map.of("error", "仅管理员可导出设计师月度绩效表"));
        try {
            byte[] workbook = service.exportDesignerMonthlyReport(month, ruleVersion);
            return ResponseEntity.ok()
                    .contentType(XLSX)
                    .cacheControl(CacheControl.noStore())
                    .header(
                            HttpHeaders.CONTENT_DISPOSITION,
                            ContentDisposition.attachment()
                                    .filename("designer-monthly-report-" + month + ".xlsx")
                                    .build()
                                    .toString())
                    .body(workbook);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (IOException | RuntimeException e) {
            return ResponseEntity.internalServerError().body(Map.of("error", "导出失败，请稍后重试"));
        }
    }

    @GetMapping("/designer-monthly-report/{userId}/points")
    public ResponseEntity<?> designerPointDetails(
            @PathVariable String userId, @RequestParam String month, HttpServletRequest r) {
        if (!admin(r)) return ResponseEntity.status(403).body(Map.of("error", "仅管理员可查看设计师积分明细"));
        try {
            return ResponseEntity.ok()
                    .cacheControl(CacheControl.noStore())
                    .body(service.designerPointDetails(month, userId));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/designer-monthly-report/{kind}/{taskId}/deliveries")
    public ResponseEntity<?> designerTaskDeliveries(
            @PathVariable String kind, @PathVariable Long taskId, @RequestParam String month, HttpServletRequest r) {
        if (!admin(r)) return ResponseEntity.status(403).body(Map.of("error", "仅管理员可查看设计师交付成果"));
        try {
            java.time.YearMonth selected = java.time.YearMonth.parse(month);
            return ResponseEntity.ok(Map.of(
                    "versions",
                    switch (kind) {
                        case "task" -> deliveries.forCompletedTask(selected, taskId);
                        case "requirement" -> deliveries.forCompletedRequirement(selected, taskId);
                        default -> throw new IllegalArgumentException("不支持的交付类型");
                    }));
        } catch (java.time.format.DateTimeParseException e) {
            return ResponseEntity.badRequest().body(Map.of("error", "月份格式应为 YYYY-MM"));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/preview")
    public ResponseEntity<?> preview(
            @RequestParam(required = false) String userId,
            @RequestParam(required = false) String month,
            HttpServletRequest r) {
        AuthSession s = session(r);
        String target = "admin".equals(s.role()) && userId != null && !userId.isBlank() ? userId : s.userId();
        try {
            return ResponseEntity.ok(service.preview(target, month));
        } catch (RuntimeException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/standard")
    public ResponseEntity<?> standards(HttpServletRequest r) {
        if (!admin(r)) return ResponseEntity.status(403).body(Map.of("error", "仅管理员可查看个人标准积分配置"));
        return ResponseEntity.ok(service.standards());
    }

    @PutMapping("/standard")
    public ResponseEntity<?> standard(@RequestBody StandardPointConfig c, HttpServletRequest r) {
        if (!admin(r)) return ResponseEntity.status(403).body(Map.of("error", "仅管理员可修改配置"));
        try {
            return ResponseEntity.ok(service.saveStandard(c));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @DeleteMapping("/standard/{id}")
    public ResponseEntity<?> deleteStandard(@PathVariable Long id, HttpServletRequest r) {
        if (!admin(r)) return ResponseEntity.status(403).body(Map.of("error", "仅管理员可删除配置"));
        service.deleteStandard(id);
        return ResponseEntity.ok(Map.of("message", "已删除"));
    }

    @GetMapping("/designer-targets")
    public ResponseEntity<?> designerTargets(@RequestParam String month, HttpServletRequest r) {
        if (!admin(r)) return ResponseEntity.status(403).body(Map.of("error", "仅管理员可查看设计师月度目标"));
        try {
            return ResponseEntity.ok(service.designerTargets(month));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/designer-targets/{userId}")
    public ResponseEntity<?> designerTarget(
            @PathVariable String userId, @RequestBody Map<String, Object> body, HttpServletRequest r) {
        AuthSession s = session(r);
        if (!"admin".equals(s.role())) return ResponseEntity.status(403).body(Map.of("error", "仅管理员可设置设计师月度目标"));
        try {
            String month = String.valueOf(body.get("monthKey"));
            Integer points = body.get("targetPoints") instanceof Number n ? n.intValue() : null;
            return ResponseEntity.ok(service.saveDesignerTarget(month, userId, points, s.userId()));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/monthly")
    public ResponseEntity<?> monthlyConfigs(HttpServletRequest r) {
        if (!admin(r)) return ResponseEntity.status(403).body(Map.of("error", "仅管理员可查看月度绩效配置"));
        return ResponseEntity.ok(service.monthlyConfigs());
    }

    @PutMapping("/monthly/{month}")
    public ResponseEntity<?> saveMonthlyConfig(
            @PathVariable String month, @RequestBody Map<String, Object> body, HttpServletRequest r) {
        if (!admin(r)) return ResponseEntity.status(403).body(Map.of("error", "仅管理员可修改月度绩效配置"));
        try {
            Integer target = body.get("targetPoints") instanceof Number n ? n.intValue() : null;
            Double multiplier = body.get("multiplier") instanceof Number n ? n.doubleValue() : null;
            Double sales = body.get("salesAmount") instanceof Number n ? n.doubleValue() : null;
            Boolean shortage = body.get("supplyShortage") instanceof Boolean b ? b : null;
            return ResponseEntity.ok(service.saveMonthlyConfig(month, target, multiplier, sales, shortage));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    private boolean admin(HttpServletRequest r) {
        AuthSession s = (AuthSession) r.getAttribute("authSession");
        return s != null && "admin".equals(s.role());
    }

    private AuthSession session(HttpServletRequest r) {
        AuthSession s = (AuthSession) r.getAttribute("authSession");
        if (s == null) throw new IllegalStateException("未登录或会话已过期");
        return s;
    }
}
