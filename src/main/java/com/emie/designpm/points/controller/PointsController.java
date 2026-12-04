package com.emie.designpm.points.controller;

import com.emie.designpm.admin.repository.SystemConfigRepository;
import com.emie.designpm.auth.AuthSession;
import com.emie.designpm.entity.DesignerMarketEligibility;
import com.emie.designpm.entity.PointRule;
import com.emie.designpm.entity.SystemConfig;
import com.emie.designpm.materialmarket.repository.DesignerMarketEligibilityRepository;
import com.emie.designpm.points.service.PointAuditService;
import com.emie.designpm.points.service.PointLedgerAssociationService;
import com.emie.designpm.points.service.PointsService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import java.time.DateTimeException;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/points")
public class PointsController {
    private final PointsService points;
    private final SystemConfigRepository systemConfigs;
    private final DesignerMarketEligibilityRepository marketEligibility;
    private final PointLedgerAssociationService associations;
    private final PointAuditService auditService;

    public PointsController(
            PointsService points,
            SystemConfigRepository systemConfigs,
            DesignerMarketEligibilityRepository marketEligibility,
            PointLedgerAssociationService associations,
            PointAuditService auditService) {
        this.points = points;
        this.systemConfigs = systemConfigs;
        this.marketEligibility = marketEligibility;
        this.associations = associations;
        this.auditService = auditService;
    }

    @GetMapping("/logs")
    public ResponseEntity<?> pointLogs(
            @RequestParam Map<String, String> filters,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            HttpServletRequest request) {
        return adminLogQuery(request, () -> auditService.logs(filters, page, size));
    }

    @GetMapping("/audit")
    public ResponseEntity<?> pointAudit(
            @RequestParam Map<String, String> filters,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            HttpServletRequest request) {
        return adminLogQuery(request, () -> auditService.audit(filters, page, size));
    }

    private ResponseEntity<?> adminLogQuery(HttpServletRequest request, Supplier<Map<String, Object>> query) {
        if (!"admin".equals(session(request).role()))
            return ResponseEntity.status(403).body(Map.of("error", "仅管理员可查看全系统积分日志"));
        try {
            return ResponseEntity.ok(query.get());
        } catch (DateTimeException e) {
            return ResponseEntity.badRequest().body(Map.of("error", "日期格式应为 yyyy-MM-dd"));
        }
    }

    @GetMapping("/me")
    public ResponseEntity<?> mine(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            HttpServletRequest request) {
        String userId = session(request).userId();
        int safePage = Math.max(0, page), safeSize = Math.min(50, Math.max(1, size));
        var ledger = points.ledgerPage(
                userId,
                PageRequest.of(
                        safePage,
                        safeSize,
                        Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by(Sort.Direction.DESC, "id"))));
        var adjustments = points.adjustmentLedger(userId);
        return ResponseEntity.ok(Map.of(
                "userId",
                userId,
                "balance",
                points.balance(userId),
                "ledger",
                ledger.getContent(),
                "ledgerPage",
                ledger.getNumber(),
                "ledgerSize",
                ledger.getSize(),
                "ledgerTotal",
                ledger.getTotalElements(),
                "ledgerPages",
                ledger.getTotalPages(),
                "adjustmentLedger",
                adjustments,
                "ledgerAssociations",
                associations.associations(
                        userId,
                        ledger.getContent().stream()
                                .map(com.emie.designpm.entity.PointLedger::getId)
                                .toList(),
                        adjustments.stream()
                                .map(com.emie.designpm.entity.PointAdjustmentLedger::getId)
                                .toList())));
    }

    @GetMapping("/rules")
    public List<PointRule> rules() {
        return points.rules();
    }

    @GetMapping("/categories")
    public ResponseEntity<?> categories() {
        try {
            Set<String> values = new LinkedHashSet<>();
            points.rules().forEach(rule -> {
                if (rule.getCategory() != null && !rule.getCategory().isBlank())
                    values.add(rule.getCategory().trim());
            });
            systemConfigs.findByConfigKey("points.rule.categories").ifPresent(config -> {
                try {
                    values.addAll(
                            new ObjectMapper().readValue(config.getConfigValue(), new TypeReference<Set<String>>() {}));
                } catch (Exception ignored) {
                }
            });
            return ResponseEntity.ok(values);
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of("error", "类别加载失败"));
        }
    }

    @PostMapping("/categories")
    public ResponseEntity<?> addCategory(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        if (!"admin".equals(session(request).role()))
            return ResponseEntity.status(403).body(Map.of("error", "仅管理员可管理积分类别"));
        String category = String.valueOf(body.getOrDefault("category", "")).trim();
        if (category.isBlank() || category.length() > 50)
            return ResponseEntity.badRequest().body(Map.of("error", "类别不能为空且不能超过50个字符"));
        try {
            Set<String> values = new LinkedHashSet<>();
            systemConfigs.findByConfigKey("points.rule.categories").ifPresent(c -> {
                try {
                    values.addAll(
                            new ObjectMapper().readValue(c.getConfigValue(), new TypeReference<Set<String>>() {}));
                } catch (Exception ignored) {
                }
            });
            values.add(category);
            SystemConfig c =
                    systemConfigs.findByConfigKey("points.rule.categories").orElseGet(SystemConfig::new);
            c.setConfigKey("points.rule.categories");
            c.setConfigGroup("points");
            c.setValueType("text");
            c.setDescription("积分规则类别");
            c.setUpdatedBy(session(request).userId());
            c.setConfigValue(new ObjectMapper().writeValueAsString(values));
            systemConfigs.save(c);
            return ResponseEntity.ok(values);
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of("error", "类别保存失败"));
        }
    }

    @DeleteMapping("/categories/{category}")
    public ResponseEntity<?> deleteCategory(@PathVariable String category, HttpServletRequest request) {
        if (!"admin".equals(session(request).role()))
            return ResponseEntity.status(403).body(Map.of("error", "仅管理员可管理积分类别"));
        if (points.rules().stream().anyMatch(rule -> category.equals(rule.getCategory())))
            return ResponseEntity.badRequest().body(Map.of("error", "该类别仍被积分规则使用，不能删除"));
        try {
            systemConfigs.findByConfigKey("points.rule.categories").ifPresent(c -> {
                try {
                    Set<String> values = new LinkedHashSet<>(
                            new ObjectMapper().readValue(c.getConfigValue(), new TypeReference<Set<String>>() {}));
                    values.remove(category);
                    c.setConfigValue(new ObjectMapper().writeValueAsString(values));
                    systemConfigs.save(c);
                } catch (Exception ignored) {
                }
            });
            return ResponseEntity.ok(Map.of("deleted", true));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of("error", "类别删除失败"));
        }
    }

    @GetMapping("/market-eligibility/{userId}")
    public ResponseEntity<?> marketEligibility(@PathVariable String userId, HttpServletRequest request) {
        AuthSession current = session(request);
        if (!"admin".equals(current.role()) && !userId.equals(current.userId()))
            return ResponseEntity.status(403).body(Map.of("error", "只能查看自己的接单资格"));
        return ResponseEntity.ok(marketEligibility.findByUserId(userId).orElseGet(() -> {
            DesignerMarketEligibility e = new DesignerMarketEligibility();
            e.setUserId(userId);
            return e;
        }));
    }

    @PutMapping("/market-eligibility/{userId}")
    public ResponseEntity<?> updateMarketEligibility(
            @PathVariable String userId, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        AuthSession current = session(request);
        if (!"admin".equals(current.role())) return ResponseEntity.status(403).body(Map.of("error", "仅管理员可管理接单资格"));
        DesignerMarketEligibility e = marketEligibility.findByUserId(userId).orElseGet(DesignerMarketEligibility::new);
        e.setUserId(userId);
        Object until = body.get("suspendedUntil");
        e.setSuspendedUntil(
                until == null || String.valueOf(until).isBlank()
                        ? null
                        : java.time.LocalDateTime.parse(String.valueOf(until)));
        e.setReason(
                body.get("reason") == null
                        ? null
                        : String.valueOf(body.get("reason")).trim());
        if (body.get("violationCount") instanceof Number n) e.setViolationCount(Math.max(0, n.intValue()));
        e.setUpdatedBy(current.userId());
        return ResponseEntity.ok(marketEligibility.save(e));
    }

    @GetMapping("/skills/{userId}")
    public ResponseEntity<?> skills(@PathVariable String userId, HttpServletRequest request) {
        AuthSession current = session(request);
        if (!"admin".equals(current.role()) && !userId.equals(current.userId())) {
            return ResponseEntity.status(403).body(Map.of("error", "只能查看自己的能力标签"));
        }
        String value = systemConfigs
                .findByConfigKey("points.user.skills." + userId)
                .map(SystemConfig::getConfigValue)
                .orElse("[]");
        return ResponseEntity.ok(Map.of("userId", userId, "skillsJson", value));
    }

    @PutMapping("/skills/{userId}")
    public ResponseEntity<?> updateSkills(
            @PathVariable String userId, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        AuthSession current = session(request);
        if (!"admin".equals(current.role())) {
            return ResponseEntity.status(403).body(Map.of("error", "仅管理员可配置能力标签"));
        }
        Object raw = body.get("skills");
        if (!(raw instanceof List<?> values)) {
            return ResponseEntity.badRequest().body(Map.of("error", "能力标签必须是数组"));
        }
        Set<String> normalized = new LinkedHashSet<>();
        for (Object value : values) {
            String tag = value == null ? "" : String.valueOf(value).trim();
            if (!tag.isEmpty()) normalized.add(tag.substring(0, Math.min(tag.length(), 40)));
            if (normalized.size() >= 20) break;
        }
        String json;
        try {
            json = new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(normalized);
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of("error", "能力标签格式无效"));
        }
        String key = "points.user.skills." + userId;
        SystemConfig config = systemConfigs.findByConfigKey(key).orElseGet(SystemConfig::new);
        config.setConfigKey(key);
        config.setConfigValue(json);
        config.setConfigGroup("points");
        config.setDescription("用户 " + userId + " 的接单能力标签");
        config.setValueType("text");
        config.setUpdatedBy(current.userId());
        systemConfigs.save(config);
        return ResponseEntity.ok(Map.of("userId", userId, "skills", normalized));
    }

    @PutMapping("/rules/{ruleCode}")
    public ResponseEntity<?> updateRule(
            @PathVariable String ruleCode, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        if (!"admin".equals(session(request).role()))
            return ResponseEntity.status(403).body(Map.of("error", "仅管理员可修改积分规则"));
        try {
            Double value = body.get("points") instanceof Number n ? n.doubleValue() : null;
            Boolean enabled = body.get("enabled") instanceof Boolean b ? b : null;
            String description = body.get("description") instanceof String s ? s : null;
            String category = body.get("category") instanceof String s ? s : null;
            String subcategory = body.get("subcategory") instanceof String s ? s : null;
            Integer threshold = body.get("qualityBonusThreshold") instanceof Number n ? n.intValue() : null;
            Double ratio = body.get("qualityBonusRatio") instanceof Number n ? n.doubleValue() : null;
            Integer topThreshold = body.get("qualityTopThreshold") instanceof Number n ? n.intValue() : null;
            Double topRatio = body.get("qualityTopRatio") instanceof Number n ? n.doubleValue() : null;
            Double maxTotalMultiplier = body.get("maxTotalMultiplier") instanceof Number n ? n.doubleValue() : null;
            Boolean performance = body.get("countInPerformance") instanceof Boolean b ? b : null;
            return ResponseEntity.ok(points.updateRule(
                    ruleCode,
                    value,
                    enabled,
                    description,
                    category,
                    subcategory,
                    threshold,
                    ratio,
                    topThreshold,
                    topRatio,
                    maxTotalMultiplier,
                    performance));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/rules")
    public ResponseEntity<?> createRule(@RequestBody PointRule rule, HttpServletRequest request) {
        if (!"admin".equals(session(request).role()))
            return ResponseEntity.status(403).body(Map.of("error", "仅管理员可新增积分规则"));
        try {
            return ResponseEntity.ok(points.createRule(rule));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @DeleteMapping("/rules/{ruleCode}")
    public ResponseEntity<?> deleteRule(@PathVariable String ruleCode, HttpServletRequest request) {
        if (!"admin".equals(session(request).role()))
            return ResponseEntity.status(403).body(Map.of("error", "仅管理员可删除积分规则"));
        try {
            points.deleteRule(ruleCode);
            return ResponseEntity.ok(Map.of("deleted", true));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    private AuthSession session(HttpServletRequest request) {
        AuthSession session = (AuthSession) request.getAttribute("authSession");
        if (session == null) throw new IllegalStateException("未登录或会话已过期");
        return session;
    }
}
