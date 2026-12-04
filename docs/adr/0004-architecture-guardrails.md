# ADR-0004 架构护栏（ArchUnit + 类体积上限 + CI 容器冒烟）

状态：已采纳

## 背景

`docs/architecture-stability-roadmap.md` 的原则是对的，但**没有任何机制拦得住
违反它的代码**——CI 原来只跑 `mvn clean package`。每条原则都靠人记住 = 会腐坏。

## 决定

把规则写成会失败的测试，放进 CI：

### `ArchitectureRulesTest`（ArchUnit）

- controller / service / repository 必须在 `<domain>.{controller|service|repository}`，
  扁平顶层包禁止再出现。
- 不向上依赖：service 不依赖 controller；repository 不依赖 service/controller；
  entity 不依赖 controller。
- controller 的历史仓储依赖按[具体类对](../../src/test/resources/controller-repository-dependencies.txt)冻结。新增查询经 service。拆除旧依赖时同步缩减清单。
- 月度归档从积分域定义的输入接口读取绩效数据，ArchUnit 拦截积分域直接依赖绩效域。
- 跨业务域循环依赖：`feature_domains_are_free_of_cycles` 目前 `@Disabled`
  （100+ 处既有债，需要真正解耦），解耦后删 `@Disabled`。

### `ClassSizeCeilingTest`

- 默认单类 ≤ 600 行。
- 历史超标类冻结在 [ClassSizeCeilingTest 的 `FROZEN_CEILINGS`](../../src/test/java/com/emie/designpm/architecture/ClassSizeCeilingTest.java)。低于 600 行后恢复默认上限。

### `RouteInventoryTest`

- 对比 Spring MVC 注册的 HTTP 方法和路径与[路由清单](../../src/test/resources/route-inventory.txt)。变更接口前定位调用方，并更新相应的权限、响应和流程用例。
- [接口分类与设计规范](../api-crud-standards.md)负责说明业务归属和权限边界。完整路由以测试快照为准。

### CI 容器冒烟（`scripts/container-smoke.sh`）

`java21-ci.yml` 新增 `container-smoke` job：`docker compose up` → 等健康 →
查静态资源 → 查启动错误日志。以前这步只在本地手动跑（AGENTS.md 要求），
现在每个 PR 都过。

## 后果

- 新 PR 违反结构 / 分层 / 体积约束，合并前就红。
- 白名单和 `FROZEN_CEILINGS` 是"债务台账"，会随重构逐条清空。
- god class 拆分（Stage 5）有了 600 行硬上限，会被持续推着做。
