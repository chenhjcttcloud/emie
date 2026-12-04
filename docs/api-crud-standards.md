# EMIE 接口分类与设计规范

## 目标

接口首先表达业务资源与权限边界，再表达页面需求。客户端只提交筛选条件和写入意图；身份、角色范围、审计主体均由服务端会话确定。

## 接口按业务归属查找

[路由清单](../src/test/resources/route-inventory.txt)记录 Spring MVC 的完整 HTTP 方法和路径。下表按负责业务和权限边界导航。路径前缀用于定位代码，实际授权还取决于 HTTP 方法、会话权限、业务对象归属和状态。

| 业务 | 路径范围 | 入口和边界 |
| --- | --- | --- |
| 登录与会话 | `/api/auth` | `AuthController` 和 `FeishuAuthController` 处理登录、飞书回调、会话和角色权限。登录回调入口校验各自的认证凭据，会话身份读取和代入按端点授权。 |
| 项目与子任务 | `/api/projects`、`/api/project-import` | `ProjectController` 负责项目查询和流程，`ProjectTaskController` 负责子任务操作。读取遵循项目可见范围，接单、修改和验收还校验人员归属与状态。历史导入由 `ProjectImportController` 负责，预览和执行均需导入权限。 |
| 设计／送审需求 | `/api/design-requirements` | `DesignRequirementController` 负责需求列表、详情、交付、验收和飞书群操作。需求权限由该业务的参与关系和状态决定。 |
| 工作台与评分 | `/api/dashboard`、`/api/scoring` | `DashboardController` 汇总当前会话可见数据，`ScoringController` 提供待评分查询。项目评审动作归在 `/api/projects`，旧子任务 `/score` 路径保留兼容提示，新流程走验收。 |
| 积分与绩效 | `/api/points`、`/api/point-governance`、`/api/point-program`、`/api/performance` | `points` 包负责规则、流水、审计、调账和积分治理，`performance` 包负责绩效、目标和报表。个人报表从会话取身份，管理写入与审计按各端点权限检查。子任务确认入口在项目域，入账由积分服务负责。 |
| 文件与图档 | `/api/files`、`/api/image-library`、`/api/admin/files` | `FileController` 和 `ImageLibraryController` 负责上传、预览、下载与图档。业务文件按资源权限或有效签名访问，登录页所需的管理图片按文件名白名单校验。归档和恢复由 `FileArchiveController` 管理，需 `admin.file_archive.manage`。 |
| 素材广场 | `/api/material-market`、`/api/materials` | `MaterialMarketController` 同时承接这两个前缀，涵盖素材读取、发帖、采纳、点赞和评分。新增调用统一用 `/api/material-market`，已有别名保留兼容。 |
| 分享 | `/api/share`、`/share/{token}` | `ShareLinkController` 管理分享及撤销。外部访问由 `PublicShareController` 校验分享令牌与配置的口令，`/api/share/admin` 另需 `admin.share.manage`。 |
| 组织与基础字典 | `/api/users`、`/api/departments`、`/api/categories`、`/api/compliance`、`/api/ip-options`、`/api/price-ranges` | 用户归 `admin` 域，部门和主要字典归 `reference` 域，合规字典归 `compliance` 域。读取按端点权限，字典和组织维护需相应管理权限。 |
| 小觅 | `/api/assistant` | `AssistantController` 负责对话、模型选择和配置。配置读取与写入有独立管理权限，聊天仍由服务端校验当前会话和访问范围。 |
| 后台与外部集成 | `/api/admin`、`/api/system` | 管理权限由过滤器按方法和路径映射。人员、角色、配置、通知、文件、飞书同步各归相应业务域，系统监控在 `/api/system`。飞书同步查看和执行是不同权限。 |
| 公共运行入口 | `/api/health/live`、`/api/admin/public-config`、`/api/admin/version/stream`、`/favicon.ico` | 健康探针、登录页配置、版本通知和图标属于匿名入口。`/api/files/permanent` 和 `/share/{token}` 属于持有效凭据的公开访问，签名、令牌和口令由对应端点检查。 |

## 接口按行为标注

- **资源读写**使用集合或单项路径。新增业务列表明确分页上限、排序和数据范围。有限的基础字典按各端点约定读取。
- **流程动作**使用明确的 `POST` 命令，例如交付、验收和发起修改。在业务服务里校验状态、归属和重复请求。3.0 子任务的 `change-bonus` 接收 `changeTier`，服务端读取任务快照决定分值。
- **聚合与导出**注明查询范围、月份归属、分页或导出约定。汇总响应和流水写入分别由各自的模块负责。
- **管理操作**标出权限编码和审计主体。导入执行、归档、同步执行和清理数据的权限应与预览、查看区分。
- **兼容入口**标明原调用方和替代入口。已有 `/tasks`、`/subtasks` 等路径按现有契约保留，变更路径时先迁移调用方和回归用例。

新增或变更接口时，在业务归属处记录用途、鉴权和数据范围、请求与响应、失败状态及重试语义。变更方法或路径时更新 [RouteInventoryTest 的快照](../src/test/java/com/emie/designpm/architecture/RouteInventoryTest.java)。快照只检查方法和路径，权限、响应结构和状态转换由对应测试覆盖。

鉴权入口在 [AuthFilter](../src/main/java/com/emie/designpm/config/AuthFilter.java)，权限编码在 [PermissionCatalog](../src/main/java/com/emie/designpm/admin/service/PermissionCatalog.java)。鉴权路径应与 Spring MVC 匹配到的业务路径一致。新增匿名入口时明确记录它所需的业务凭据及校验位置。

## 新增或迁移接口的统一约定

| 场景 | 规范 |
| --- | --- |
| 集合读取 | `GET /api/{resources}`；支持 `page`、`size` 与明确筛选参数，禁止默认全量读取 |
| 分页响应 | `{ items, page, size, total, totalPages }` |
| 单项读取 | `GET /api/{resources}/{id}` |
| 创建 | `POST /api/{resources}`，服务端校验并记录审计 |
| 更新 | `PUT /api/{resources}/{id}`，只接受可编辑字段，服务端校验归属/状态 |
| 删除 | `DELETE /api/{resources}/{id}`，需业务权限与审计；有历史关联时优先状态化删除 |
| 参数错误 | HTTP 400，`{ code, message }` |
| 未登录/无权 | 分别为 HTTP 401 / 403；不得通过客户端传入 role 或 userId 绕过 |

## 列表查询 SOP

1. 明确资源、排序、权限范围和每页上限。
2. 将筛选参数标准化并在控制器层拒绝非法值。
3. 仓储层只拼接实际使用的谓词；禁止 `:param IS NULL OR ...` 作为通用条件。
4. 内容查询与总数查询必须使用同一权限和筛选谓词。
5. 只补与实际 SQL 顺序一致的组合索引；发布前以生产副本或 `EXPLAIN` 验证。
6. 保留旧接口一个兼容周期，调用方全部迁移后再单独移除。

## 当前落地状态

- 项目列表 `GET /api/projects/page` 已符合上述分页响应、服务端筛选、会话权限范围和参数校验规范。
- 旧 `GET /api/projects` 仅作为旧页面兼容接口，不得在新增列表或筛选功能中使用。
- `GET /api/points/logs` 查询积分流水，`GET /api/points/audit` 查询送审与入账差异。两条路由分别处理，均需管理员身份。
- 管理员通过 `GET /api/performance/designer-monthly-report` 查询设计师完成事项。子任务的 `ruleVersion` 由原绑定规则编号决定，设计／送审需求沿用原响应。只读下载 `GET /api/performance/designer-monthly-report/export` 接收 `month`（`YYYY-MM`）和可选 `ruleVersion`（`2.0`、`3.0`、`legacy`、`unbound`），返回所选完成月份的子任务 Excel。无权限返回 403，参数错误返回 400，可用同一参数重试。
- 已被任务、流水或历史记录引用的积分规则保留原编号，可按业务允许的范围停用。素材采纳规则 `M1`、`M2` 需要保持启用，视觉 3.0 目录由版本迁移维护。
- 历史接口有不同的返回结构。迁移到统一格式前，先确认现有调用方和兼容测试。
- 其余 CRUD 资源按风险分批迁移：先管理配置类资源，再项目子任务/评分等状态机资源；不得在无回归验证的情况下批量改变既有响应结构。
