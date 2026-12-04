package com.emie.designpm.performance.service;

import com.emie.designpm.admin.repository.SystemConfigRepository;
import com.emie.designpm.admin.repository.UserRepository;
import com.emie.designpm.admin.service.PermissionCatalog;
import com.emie.designpm.designrequirement.repository.DesignRequirementRepository;
import com.emie.designpm.entity.*;
import com.emie.designpm.performance.repository.MonthlyPerformanceConfigRepository;
import com.emie.designpm.performance.repository.MonthlyUserPointTargetRepository;
import com.emie.designpm.points.repository.PointAdjustmentLedgerRepository;
import com.emie.designpm.points.repository.PointLedgerRepository;
import com.emie.designpm.points.repository.PointRuleRepository;
import com.emie.designpm.points.repository.StandardPointConfigRepository;
import com.emie.designpm.points.service.MonthlyPointArchiveSource;
import com.emie.designpm.project.repository.SubTaskRepository;
import com.emie.designpm.util.TextEncodingUtil;
import java.io.IOException;
import java.time.*;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
public class PerformanceService implements MonthlyPointArchiveSource {
    private static final Set<String> DESIGNER_TASK_RULE_VERSIONS = Set.of("2.0", "3.0", "legacy", "unbound");

    private final PointLedgerRepository ledgers;
    private final PointAdjustmentLedgerRepository adjustments;
    private final UserRepository users;
    private final StandardPointConfigRepository standards;
    private final MonthlyPerformanceConfigRepository months;
    private final SystemConfigRepository configs;
    private final SubTaskRepository subTasks;
    private final PointRuleRepository rules;
    private MonthlyUserPointTargetRepository userTargets;
    private DesignRequirementRepository requirements;
    private MonthlyPointReportService pointReports;

    public PerformanceService(
            PointLedgerRepository ledgers,
            PointAdjustmentLedgerRepository adjustments,
            UserRepository users,
            StandardPointConfigRepository standards,
            MonthlyPerformanceConfigRepository months,
            SystemConfigRepository configs,
            SubTaskRepository subTasks,
            PointRuleRepository rules) {
        this.ledgers = ledgers;
        this.adjustments = adjustments;
        this.users = users;
        this.standards = standards;
        this.months = months;
        this.configs = configs;
        this.subTasks = subTasks;
        this.rules = rules;
    }

    @org.springframework.beans.factory.annotation.Autowired
    void monthlyUserTargets(MonthlyUserPointTargetRepository userTargets) {
        this.userTargets = userTargets;
    }

    @org.springframework.beans.factory.annotation.Autowired
    void designRequirements(DesignRequirementRepository requirements) {
        this.requirements = requirements;
    }

    @org.springframework.beans.factory.annotation.Autowired
    void pointReports(MonthlyPointReportService pointReports) {
        this.pointReports = pointReports;
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> leaderboard(String month) {
        return leaderboard(month, false);
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> activeDesignerLeaderboard(String month) {
        return leaderboard(month, true);
    }

    private List<Map<String, Object>> leaderboard(String month, boolean activeDesignersOnly) {
        YearMonth selected = month == null || month.isBlank() ? null : YearMonth.parse(month);
        LocalDateTime from = selected == null ? null : selected.atDay(1).atStartOfDay();
        LocalDateTime to =
                selected == null ? null : selected.plusMonths(1).atDay(1).atStartOfDay();
        String monthKey = selected == null ? null : selected.toString();
        Map<String, Double> sums = new HashMap<>();
        ledgers.sumPerformancePointsByMonth(monthKey, from, to)
                .forEach(row -> sums.put((String) row[0], ((Number) row[1]).doubleValue()));
        // P1-4：调账与流水统一按 accounting_month 归月，月度统计/排行榜口径一致。
        // 调账缺省即入账当月（APPEAL 异议调账、TASK_WITHDRAWAL 退单扣分为当月事件，
        // 实体 @PrePersist 兜底）；PO_PROGRESS 履职积分按进展所属月 month_key 落账。
        adjustments
                .sumPointsByMonth(monthKey, from, to)
                .forEach(row -> sums.merge((String) row[0], ((Number) row[1]).doubleValue(), Double::sum));
        // 聚合结果为空即该月份没有积分，不回退扫描历史流水。
        Map<String, User> rankedUsers = sums.isEmpty()
                ? Map.of()
                : users.findByUserIdIn(sums.keySet()).stream()
                        .filter(user -> !activeDesignersOnly
                                || ("designer".equals(user.getRole())
                                        && (user.getStatus() == null
                                                || user.getStatus().isBlank()
                                                || "active".equalsIgnoreCase(user.getStatus()))))
                        .collect(Collectors.toMap(User::getUserId, user -> user));
        // 展示榜只列在职设计师；历史核算保留离职、转岗和已删除账号的积分。
        return sums.entrySet().stream()
                .filter(entry -> !activeDesignersOnly || rankedUsers.containsKey(entry.getKey()))
                .sorted(Map.Entry.<String, Double>comparingByValue().reversed())
                .map(entry -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("userId", entry.getKey());
                    row.put("points", entry.getValue());
                    User user = rankedUsers.get(entry.getKey());
                    if (user != null) row.put("name", user.getName());
                    return row;
                })
                .toList();
    }

    @Override
    @Transactional(readOnly = true)
    public MonthData archiveData(String month) {
        Map<String, Integer> earned = new HashMap<>();
        for (Map<String, Object> row : leaderboard(month))
            earned.put(String.valueOf(row.get("userId")), ((Number) row.get("points")).intValue());
        boolean shortage = months.findByMonthKey(month)
                .map(MonthlyPerformanceConfig::isSupplyShortage)
                .orElse(false);
        Map<String, Integer> targets = new LinkedHashMap<>();
        for (MonthlyUserPointTarget target : userTargets.findByMonthKeyOrderByUserNameAscUserIdAsc(month))
            targets.put(target.getUserId(), target.getTargetPoints());
        return new MonthData(shortage, earned, targets);
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> designerLeaderboard(String month) {
        String selected = month == null || month.isBlank() ? null : month;
        if (selected != null) MonthlyDesignerEvaluationService.validatePeriod(selected, true);
        Map<String, Double> points = new HashMap<>();
        for (var row : leaderboard(selected))
            points.put((String) row.get("userId"), ((Number) row.get("points")).doubleValue());
        Map<String, User> designers = new LinkedHashMap<>();
        for (String role : List.of("designer", "设计师")) {
            for (User user : users.findByRole(role)) {
                if (!"designer".equals(PermissionCatalog.normalizeRole(user.getRole()))
                        || (user.getStatus() != null && !"active".equalsIgnoreCase(user.getStatus()))
                        || user.getUserId() == null
                        || user.getUserId().isBlank()) continue;
                designers.putIfAbsent(user.getUserId(), user);
            }
        }
        return designers.values().stream()
                .sorted(Comparator.<User>comparingDouble(user -> points.getOrDefault(user.getUserId(), 0d))
                        .reversed()
                        .thenComparing(User::getUserId))
                .map(user -> Map.<String, Object>of(
                        "userId", user.getUserId(),
                        "name",
                                user.getName() == null || user.getName().isBlank()
                                        ? user.getUserId()
                                        : TextEncodingUtil.repairUtf8Mojibake(user.getName()),
                        "points", points.getOrDefault(user.getUserId(), 0d)))
                .toList();
    }

    @Transactional(readOnly = true)
    public Map<String, Object> designerMonthlyReport(String month) {
        MonthlyDesignerEvaluationService.validatePeriod(month, false);
        return designerMonthlyReport(month, users.findByRole("designer"));
    }

    @Transactional(readOnly = true)
    public Map<String, Object> designerPointDetails(String month, String userId) {
        MonthlyDesignerEvaluationService.validatePeriod(month, false);
        if (userId == null || userId.isBlank()) throw new IllegalArgumentException("设计师不能为空");
        User designer = users.findByUserId(userId)
                .filter(user -> "designer".equals(user.getRole()))
                .orElseThrow(() -> new IllegalArgumentException("设计师不存在"));
        var items = pointReports.entries(month, List.of(userId));
        return Map.of(
                "month", month,
                "userId", userId,
                "designer", TextEncodingUtil.repairUtf8Mojibake(designer.getName()),
                "score", MonthlyPointReportService.total(items),
                "items", items);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> designerMonthlyReport(String month, String userId) {
        MonthlyDesignerEvaluationService.validatePeriod(month, false);
        if (userId == null || userId.isBlank()) throw new IllegalArgumentException("设计师不能为空");
        User designer = users.findByUserId(userId)
                .filter(user -> "designer".equals(user.getRole()))
                .orElseThrow(() -> new IllegalArgumentException("设计师不存在"));
        return designerMonthlyReport(month, List.of(designer));
    }

    private Map<String, Object> designerMonthlyReport(String month, List<User> selectedDesigners) {
        boolean annual = month.length() == 4;
        YearMonth selected = annual ? Year.parse(month).atMonth(1) : YearMonth.parse(month);
        LocalDateTime from = selected.atDay(1).atStartOfDay();
        LocalDateTime to = selected.plusMonths(annual ? 12 : 1).atDay(1).atStartOfDay();
        List<User> designers = selectedDesigners.stream()
                .filter(user -> user.getStatus() == null || "active".equalsIgnoreCase(user.getStatus()))
                .toList();
        Map<String, Double> monthlyPoints = new HashMap<>();
        if (annual) {
            ledgers.sumPerformancePointsBetweenMonths(month + "-01", month + "-12")
                    .forEach(row -> monthlyPoints.put((String) row[0], ((Number) row[1]).doubleValue()));
            adjustments
                    .sumPointsBetweenMonths(month + "-01", month + "-12")
                    .forEach(row -> monthlyPoints.merge((String) row[0], ((Number) row[1]).doubleValue(), Double::sum));
        } else {
            leaderboard(month)
                    .forEach(row ->
                            monthlyPoints.put((String) row.get("userId"), ((Number) row.get("points")).doubleValue()));
        }
        Map<String, Map<String, Object>> reports = new LinkedHashMap<>();
        designers.forEach(user -> {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("userId", user.getUserId());
            row.put("designer", TextEncodingUtil.repairUtf8Mojibake(user.getName()));
            row.put("month", month);
            row.put("completedCount", 0);
            row.put("score", monthlyPoints.getOrDefault(user.getUserId(), 0d));
            row.put("categoryCounts", new LinkedHashMap<String, Integer>());
            row.put("tasks", new ArrayList<Map<String, Object>>());
            reports.put(user.getUserId(), row);
        });
        List<SubTask> completed = subTasks.findDesignerTasksCompletedBetween(from, to).stream()
                .filter(task -> task.getDesignerId() != null && reports.containsKey(task.getDesignerId()))
                .toList();
        Map<String, String> categories = rules.findAll().stream()
                .collect(Collectors.toMap(
                        rule -> rule.getRuleCode().toUpperCase(Locale.ROOT),
                        rule -> Optional.ofNullable(rule.getCategory())
                                .filter(value -> !value.isBlank())
                                .orElse("未分类"),
                        (first, ignored) -> first));
        if (!completed.isEmpty()) {
            Map<Long, Map<String, Double>> taskPoints = new HashMap<>();
            ledgers.findBySubTaskIdIn(completed.stream().map(SubTask::getId).toList()).stream()
                    .filter(PointLedger::isCountInPerformance)
                    .forEach(ledger -> taskPoints
                            .computeIfAbsent(ledger.getSubTaskId(), ignored -> new HashMap<>())
                            .merge(
                                    ledger.getUserId(),
                                    Optional.ofNullable(ledger.getPoints()).orElse(0d),
                                    Double::sum));
            for (SubTask task : completed) {
                Map<String, Object> report = reports.get(task.getDesignerId());
                String ruleCode = Objects.toString(task.getPointRuleCode(), "");
                String category = categories.getOrDefault(ruleCode.toUpperCase(Locale.ROOT), "未分类");
                Map<String, Integer> categoryCounts = (Map<String, Integer>) report.get("categoryCounts");
                categoryCounts.merge(category, 1, Integer::sum);
                double score = taskPoints.getOrDefault(task.getId(), Map.of()).getOrDefault(task.getDesignerId(), 0d);
                report.put("completedCount", (Integer) report.get("completedCount") + 1);
                ((List<Map<String, Object>>) report.get("tasks"))
                        .add(Map.of(
                                "id",
                                task.getId(),
                                "kind",
                                "task",
                                "name",
                                task.getName(),
                                "completedAt",
                                task.getCompletedAt(),
                                "category",
                                category,
                                "ruleCode",
                                ruleCode,
                                "ruleVersion",
                                designerTaskRuleVersion(ruleCode),
                                "project",
                                Optional.ofNullable(task.getProject().getProductName())
                                        .orElse(""),
                                "projectType",
                                Optional.ofNullable(task.getProject().getType()).orElse(""),
                                "score",
                                score));
            }
        }
        if (requirements != null) {
            List<DesignRequirement> completedRequirements =
                    requirements.findCompletedDesignerRequirementsBetween(from, to).stream()
                            .filter(item -> reports.containsKey(item.getDesignerId()))
                            .toList();
            Map<String, Double> requirementPoints = completedRequirements.isEmpty()
                    ? Map.of()
                    : Optional.ofNullable(adjustments.findBySourceTypeAndSourceIdIn(
                                    "DESIGN_REQUIREMENT",
                                    completedRequirements.stream()
                                            .map(DesignRequirement::getId)
                                            .toList()))
                            .orElse(List.of())
                            .stream()
                            .collect(Collectors.groupingBy(
                                    item -> item.getSourceId() + ":" + item.getUserId(),
                                    Collectors.summingDouble(
                                            item -> item.getPoints() == null ? 0d : item.getPoints())));
            for (DesignRequirement requirement : completedRequirements) {
                Map<String, Object> report = reports.get(requirement.getDesignerId());
                String category = categories.getOrDefault(
                        Optional.ofNullable(requirement.getPointRuleCode())
                                .orElse("")
                                .toUpperCase(Locale.ROOT),
                        "未分类");
                ((Map<String, Integer>) report.get("categoryCounts")).merge(category, 1, Integer::sum);
                report.put("completedCount", (Integer) report.get("completedCount") + 1);
                ((List<Map<String, Object>>) report.get("tasks"))
                        .add(Map.of(
                                "id",
                                requirement.getId(),
                                "kind",
                                "requirement",
                                "name",
                                requirement.getName(),
                                "completedAt",
                                requirement.getDeliveredAt() != null
                                        ? requirement.getDeliveredAt()
                                        : requirement.getUpdatedAt(),
                                "category",
                                category,
                                "ruleCode",
                                Optional.ofNullable(requirement.getPointRuleCode())
                                        .orElse(""),
                                "ruleVersion",
                                designerTaskRuleVersion(Objects.toString(requirement.getPointRuleCode(), "")),
                                "project",
                                "设计/送审需求",
                                "projectType",
                                "requirement",
                                "score",
                                requirementPoints.getOrDefault(
                                        requirement.getId() + ":" + requirement.getDesignerId(), 0d)));
            }
        }
        var report = Map.<String, Object>of(
                "month", month, "from", from, "to", to, "designers", new ArrayList<>(reports.values()));
        if (pointReports != null) pointReports.enrich(report);
        return report;
    }

    private static String designerTaskRuleVersion(String ruleCode) {
        String code = ruleCode.strip().toUpperCase(Locale.ROOT);
        if (code.isEmpty()) return "unbound";
        if (code.startsWith("D20_")) return "2.0";
        if (code.startsWith(PointRule.VISUAL_V3_PREFIX)) return "3.0";
        return "legacy";
    }

    @Transactional(readOnly = true)
    public byte[] exportDesignerMonthlyReport(String month, String ruleVersion) throws IOException {
        MonthlyDesignerEvaluationService.validatePeriod(month, true);
        String filter = ruleVersion == null ? "" : ruleVersion.trim();
        if (!filter.isEmpty() && !DESIGNER_TASK_RULE_VERSIONS.contains(filter)) {
            throw new IllegalArgumentException("无效的规则版本");
        }
        return DesignerMonthlyReportWorkbook.write(designerMonthlyReport(month), filter);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> preview(String userId, String month) {
        double points = month == null
                ? ledgers.sumPerformancePointsByUserId(userId) + adjustments.sumPointsByUserId(userId)
                : leaderboard(month).stream()
                        .filter(row -> userId.equals(row.get("userId")))
                        .mapToDouble(row -> ((Number) row.get("points")).doubleValue())
                        .findFirst()
                        .orElse(0);
        StandardPointConfig personal = standards
                .findByConfigCode(userId)
                .filter(StandardPointConfig::isEnabled)
                .orElse(null);
        MonthlyUserPointTarget assignedTarget = userTargets == null
                ? null
                : userTargets.findByMonthKeyAndUserId("PERMANENT", userId).orElse(null);
        int target =
                assignedTarget != null ? assignedTarget.getTargetPoints() : personal != null ? personal.getPoints() : 0;
        double companyCoefficient = 1d;
        double attainmentRate = target > 0 ? (double) points / target : 0d;
        double performanceBase =
                personal == null || personal.getPerformanceBase() == null ? 0d : personal.getPerformanceBase();
        double simulatedSalary = performanceBase * companyCoefficient * attainmentRate;
        String mode = config("points.program.mode", "TRIAL").toUpperCase(Locale.ROOT);
        boolean officiallyApplied = "ACTIVE".equals(mode)
                || ("AUTO".equals(mode)
                        && !LocalDate.now()
                                .isBefore(LocalDate.parse(config("points.program.active_start", "2026-10-01"))));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("userId", userId);
        out.put("month", month);
        out.put("points", points);
        // 保留接口兼容字段；前端不再展示或使用自动绩效结果。
        out.put("targetPoints", target);
        out.put("attainmentRate", attainmentRate);
        out.put("multiplier", companyCoefficient);
        out.put("companyCoefficient", companyCoefficient);
        out.put("performanceFactor", attainmentRate * companyCoefficient);
        out.put("performanceBase", performanceBase);
        out.put("simulatedPerformanceSalary", simulatedSalary);
        out.put("officiallyApplied", officiallyApplied);
        out.put("payablePerformanceSalary", officiallyApplied ? simulatedSalary : null);
        out.put("programMode", mode);
        out.put("performanceDisabled", true);
        out.put("manualCalculationMessage", "当前仅记录积分，绩效由管理员根据积分人工核算");
        return out;
    }

    private double companyCoefficient(double salesAmount, String departmentType) {
        double low = numberConfig("points.performance.sales.lt200.max", 200);
        double mid = numberConfig("points.performance.sales.mid.max", 300);
        double normal = numberConfig("points.performance.sales.normal.max", 350);
        double high = numberConfig("points.performance.sales.high.max", 400);
        if (salesAmount < low) return 0d;
        if (salesAmount < mid)
            return numberConfig(
                    "BUSINESS".equalsIgnoreCase(departmentType)
                            ? "points.performance.coefficient.mid.business"
                            : "points.performance.coefficient.mid.support",
                    "BUSINESS".equalsIgnoreCase(departmentType) ? .6 : 1d);
        if (salesAmount < normal) return numberConfig("points.performance.coefficient.normal", 1d);
        if (salesAmount < high) return numberConfig("points.performance.coefficient.high", 1.5d);
        return numberConfig("points.performance.coefficient.top", 2d);
    }

    private String config(String key, String fallback) {
        return configs.findByConfigKey(key)
                .map(SystemConfig::getConfigValue)
                .filter(value -> !value.isBlank())
                .orElse(fallback);
    }

    private double numberConfig(String key, double fallback) {
        try {
            return Double.parseDouble(config(key, String.valueOf(fallback)));
        } catch (Exception ignored) {
            return fallback;
        }
    }

    public StandardPointConfig saveStandard(StandardPointConfig config) {
        if (config.getConfigCode() == null || config.getConfigCode().isBlank())
            throw new IllegalArgumentException("配置编码不能为空");
        users.findByUserId(config.getConfigCode())
                .filter(user -> "designer".equalsIgnoreCase(user.getRole()))
                .orElseThrow(() -> new IllegalArgumentException("个人积分配置仅支持设计师"));
        if (config.getPoints() == null || config.getPoints() < 0) throw new IllegalArgumentException("标准积分不能小于0");
        if (config.getPerformanceBase() == null || config.getPerformanceBase() < 0)
            throw new IllegalArgumentException("绩效基数不能小于0");
        String type = Optional.ofNullable(config.getDepartmentType())
                .orElse("SUPPORT")
                .toUpperCase(Locale.ROOT);
        if (!List.of("SUPPORT", "BUSINESS").contains(type))
            throw new IllegalArgumentException("岗位类型仅支持SUPPORT或BUSINESS");
        config.setDepartmentType(type);
        if (config.getCreatedAt() == null) config.setCreatedAt(LocalDateTime.now());
        if (config.getUpdatedAt() == null) config.setUpdatedAt(LocalDateTime.now());
        return standards.save(config);
    }

    public List<StandardPointConfig> standards() {
        Map<String, StandardPointConfig> existing = standards.findAll().stream()
                .collect(Collectors.toMap(
                        StandardPointConfig::getConfigCode, item -> item, (a, b) -> a, LinkedHashMap::new));
        List<User> activeDesigners = users.findByRole("designer").stream()
                .filter(user -> user.getStatus() == null || "active".equalsIgnoreCase(user.getStatus()))
                .toList();
        Set<String> activeDesignerIds =
                activeDesigners.stream().map(User::getUserId).collect(Collectors.toSet());
        existing.keySet().removeIf(id -> !activeDesignerIds.contains(id));
        activeDesigners.forEach(user -> existing.computeIfAbsent(user.getUserId(), id -> {
            StandardPointConfig config = new StandardPointConfig();
            config.setConfigCode(id);
            config.setPoints(100);
            config.setPerformanceBase(0d);
            config.setDepartmentType("SUPPORT");
            config.setEnabled(true);
            config.setDescription("自动生成的设计师个人绩效配置");
            return standards.save(config);
        }));
        return new ArrayList<>(existing.values());
    }

    public void deleteStandard(Long id) {
        if (id == null || !standards.existsById(id)) throw new IllegalArgumentException("配置不存在");
        standards.deleteById(id);
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> designerTargets(String month) {
        Map<String, MonthlyUserPointTarget> configured = userTargets.findAll().stream()
                .filter(item -> "PERMANENT".equals(item.getMonthKey()))
                .collect(Collectors.toMap(MonthlyUserPointTarget::getUserId, item -> item, (a, b) -> b));
        return users.findByRole("designer").stream()
                .filter(user -> user.getStatus() == null || "active".equalsIgnoreCase(user.getStatus()))
                .map(user -> {
                    MonthlyUserPointTarget target = configured.get(user.getUserId());
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("id", target == null ? null : target.getId());
                    row.put("userId", user.getUserId());
                    row.put("feishuUserId", user.getFeishuUserId());
                    row.put("userName", TextEncodingUtil.repairUtf8Mojibake(user.getName()));
                    row.put("targetPoints", target == null ? 0 : target.getTargetPoints());
                    row.put("configured", target != null);
                    return row;
                })
                .toList();
    }

    public MonthlyUserPointTarget saveDesignerTarget(
            String month, String userId, Integer targetPoints, String adminId) {
        if (userId == null || userId.isBlank()) throw new IllegalArgumentException("设计师不能为空");
        if (targetPoints == null || targetPoints <= 0) throw new IllegalArgumentException("目标积分必须大于0");
        User user = users.findByUserId(userId)
                .filter(item -> "designer".equalsIgnoreCase(item.getRole()))
                .orElseThrow(() -> new IllegalArgumentException("请选择有效的设计师"));
        MonthlyUserPointTarget target =
                userTargets.findByMonthKeyAndUserId("PERMANENT", userId).orElseGet(MonthlyUserPointTarget::new);
        target.setMonthKey("PERMANENT");
        target.setUserId(userId);
        target.setUserName(user.getName());
        target.setTargetPoints(targetPoints);
        target.setUpdatedBy(adminId);
        return userTargets.save(target);
    }

    private void validateMonth(String month) {
        if (month == null || !month.matches("\\d{4}-\\d{2}")) throw new IllegalArgumentException("月份格式应为YYYY-MM");
    }

    /** 月度绩效配置（供单不足标记/目标积分/销售额/系数）列表，供管理端维护入口展示。 */
    @Transactional(readOnly = true)
    public List<MonthlyPerformanceConfig> monthlyConfigs() {
        return months.findAll().stream()
                .sorted(Comparator.comparing(MonthlyPerformanceConfig::getMonthKey)
                        .reversed())
                .toList();
    }

    /** 新增或更新某月的绩效配置；核心是供单不足（supplyShortage）标记，供月度归档保护计算使用。 */
    public MonthlyPerformanceConfig saveMonthlyConfig(
            String month, Integer targetPoints, Double multiplier, Double salesAmount, Boolean supplyShortage) {
        validateMonth(month);
        MonthlyPerformanceConfig config = months.findByMonthKey(month).orElseGet(() -> {
            MonthlyPerformanceConfig created = new MonthlyPerformanceConfig();
            created.setMonthKey(month);
            return created;
        });
        if (targetPoints != null) {
            if (targetPoints < 0) throw new IllegalArgumentException("目标积分不能小于0");
            config.setTargetPoints(targetPoints);
        }
        if (multiplier != null) {
            if (multiplier < 0) throw new IllegalArgumentException("绩效系数不能小于0");
            config.setMultiplier(multiplier);
        }
        if (salesAmount != null && salesAmount < 0) throw new IllegalArgumentException("销售额不能小于0");
        config.setSalesAmount(salesAmount);
        if (supplyShortage != null) config.setSupplyShortage(supplyShortage);
        return months.save(config);
    }
}
