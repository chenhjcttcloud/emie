# EMIE 代码推送与生产发布手册

本文档用于规范 EMIE 本地代码推送、生产部署、数据库变更、验证和回滚。目标是让每次发布都可检查、可追溯、可恢复。

## 1. 文档职责

| 文档 | 用途 |
|---|---|
| `CHANGELOG.md` | 记录版本包含的产品功能和缺陷修复 |
| `docs/deployment.md` | 记录生产环境结构、服务组成和固定部署信息 |
| `docs/release-runbook.md` | 记录每次发布必须遵循的标准流程 |
| `docs/release-records.md` | 按时间追加实际执行记录、提交号、迁移、验证和结果 |

功能完成不等于生产发布完成。只有代码已推送、生产部署已验证，并在 `docs/release-records.md` 中留下记录，才算完成一次发布。

## 2. 当前发布基线

- 代码托管：`<REPOSITORY_URL>`
- 本地开发/生产构建分支：`master`
- Gitee 发布分支：`master`
- GitHub 发布分支：`main`
- 目标生产应用：Spring Boot 3.2、Java 21（当前生产切换前仍为 Java 17）
- 生产数据库：MySQL
- 生产运行方式：Docker Compose
- 应用容器：`emie-app`
- 预览转换容器：`emie-preview-converter`
- 应用端口：`8080`
- 预览服务端口：仅监听 `127.0.0.1:3000`

注意：推送时必须进行分支映射：本地 `master` → Gitee `master`、GitHub `main`。生产发布前以 Gitee `master` 校验精确提交。

## 3. 发布权限和安全边界

默认只完成本地修改、测试和容器验证，不自动提交、推送或发布生产。只有用户对当前变更明确授权后，才进入本手册的仓库和生产阶段。

1. 不提交 `.env`、`.server.local.env`、数据库密码、服务器密码、令牌或私钥。
2. 不使用 `git add .`；只暂存本次确认过的文件。
3. 不使用强制推送，不改写已经推送的共享分支历史。
4. 不从有未确认改动的生产工作目录构建。
5. 生产数据库变更前必须备份，并记录备份位置。
6. 部署时必须记录旧提交和新提交的完整 SHA。
7. 发现破坏性迁移、无法备份、磁盘不足或健康检查失败时立即停止。

## 4. 发布前检查

### 4.1 规则和工作区

- 确认项目根目录的 `RTK.md` 存在并已阅读。
- 运行 `git status --short --branch`，逐项识别修改和未跟踪文件。
- 确认 `.sheet-work/`、`outputs/`、上传文件、日志和本地备份不会误入提交。
- 确认当前分支是 `master`。

### 4.2 同步远端

```bash
git fetch emie
git status --short --branch
git rev-list --left-right --count HEAD...emie/master
```

推送前必须确认不存在未处理的远端新提交。若分支已分叉，先检查差异，不直接覆盖远端。

### 4.3 检查提交内容

```bash
git diff --check
git diff --stat
git diff
```

重点检查：

- 是否混入生成文件、临时文件或用户数据；
- 是否包含密码、令牌、内网凭据或真实 `.env`；
- 数据库实体变更是否有对应迁移；
- 配置、Dockerfile 和 Compose 变更是否同步更新文档。

### 4.4 构建和测试

```bash
./mvnw clean package
```

测试必须全部通过。若因明确原因跳过测试，必须在发布记录中写明原因和风险，不能只记录“构建成功”。

完整交付时建议直接运行 `./scripts/test-update.sh --full`：先更新缓存版本，再一次完成完整 Java 构建及本地容器、静态资源、浏览器验证。它生成可校验的完整测试构建收据；后续发布在源码、工具链及 JAR 均一致时直接复用，避免重新测试同一份代码。收据失效时发布脚本自动重新完整构建，不能使用日常跳过 Java 测试的打包收据代替。

## 5. 提交与推送

本地测试确认后，发布流程才进入仓库/生产阶段。统一入口如下：

```bash
./scripts/publish.sh --repository   # 仅推送已提交的业务分支
./scripts/publish.sh --production   # 仅发布已与远端一致的提交
./scripts/publish.sh --all          # 先推送仓库，再执行生产原子发布
```

发布脚本会拒绝非 `master` 分支和脏工作区，并将其推送到 Gitee `master`、GitHub `main`，不会自动提交未经确认的改动。生产发布仍由 `release-production.sh` 完成候选容器预检、数据库备份、原子切换、健康检查和失败回滚；本地测试脚本与发布脚本互不调用。

实际生产切换后，`publish.sh` 自动执行固定只读验收并打印结构化报告，私有发布日志保存到 `.codex-build/release-logs/`。验收失败会让编排退出失败；`limited` 表示未覆盖的检查仍需补充，不得记录为完整验收。需要独立重查时使用 `python3 scripts/verify-production.py --release-log <本次发布日志>`，不再为每次版本临时编写脚本。只同步发布记录等文档后再运行本地标准更新，可在代码/产物/工具链完全相同时复用此前交互回归，但容器重启、健康及真实浏览器入口检查仍会实际执行。

只暂存明确属于本次发布的文件：

```bash
git add <确认过的文件>
git diff --cached --check
git diff --cached --stat
git diff --cached
git commit -m "<类型>: <清晰说明>"
git push emie HEAD:master
git push github HEAD:main
```

推送后执行：

```bash
git rev-parse HEAD
git ls-remote emie refs/heads/master
git ls-remote github refs/heads/main
```

两个提交号必须一致，并把提交号写入发布记录。

## 6. 生产部署前检查

首次接管生产环境时，需要先只读确认以下信息，并补充到 `docs/deployment.md`：

- 生产项目绝对路径；
- Docker 和 Docker Compose 版本；
- 当前运行提交；
- 数据库备份命令与备份目录；
- 可用磁盘、内存和容器状态；
- 生产 `.env` 的保存位置和权限；
- 对外访问地址及关键业务验收入口。

每次部署前必须记录：

```bash
git rev-parse HEAD
docker compose ps
docker images --digests
df -h
free -h
```

不得在 Markdown 或终端回传中打印任何密码值。

## 7. 数据库备份与迁移

生产使用 `spring.jpa.hibernate.ddl-auto=validate`，因此实体结构变化必须先完成数据库迁移，应用才能正常启动。

标准顺序：

1. 记录数据库名称和迁移脚本文件名；
2. 生成带时间戳的数据库备份；
3. 验证备份文件存在、非空且权限正确；
4. 检查迁移是否已经执行；
5. 执行迁移；
6. 验证表、字段、索引和关键数据；
7. 在发布记录中填写备份位置和迁移结果。

当前应用迁移脚本位于 `src/main/resources/db/migration/`，由 Flyway 按 `V__` 版本执行。根目录 `db/migrations/` 仅保留历史导入/一次性脚本。新迁移应具备唯一编号，优先设计为可检测、可安全重复执行；禁止修改已经在生产执行过的历史迁移。

若迁移包含删表、删字段、类型收窄、大批量数据重写或不可逆数据变更，必须单独评审回滚方案，不能跟随普通应用发布直接执行。

## 8. 应用部署

生产部署必须基于已经推送并记录的精确提交：

当前生产 `/home/emie/emie-deploy` 是产物目录而不是 Git 工作区。标准发布必须使用仓库脚本：

```bash
./scripts/release-production.sh --preflight-only
./scripts/release-production.sh
```

脚本执行顺序：

1. 读取被 Git 忽略的 `.server.production.local.env`，要求 `SERVER_ROLE=production-local`。先从独立外网节点检查公网 HTTPS，再验证 SSH、sudo、当前容器、本机健康接口和域名入口；
2. 要求当前分支为 `master`、工作区干净，且本地完整 SHA 与 Gitee `master` 一致；
3. 校验已有完整测试构建收据；缺失或源码、工具链、JAR 不匹配时执行 Java 21 `clean package`，随后在构建锁内复制独立上传产物并记录 SHA-256；
4. 优先以服务器当前版本化 JAR 作为 rsync 基础，增量上传新 JAR 并再次校验 SHA-256；
5. 服务器生成并校验数据库备份；首次迁移到版本化 JAR 时额外备份旧容器内 JAR；
6. 在旧容器在线期间创建候选容器，并完整复用环境变量、网络、重启策略和持久化挂载；
7. 候选容器创建及挂载校验成功后，才停止并保留旧容器，启动新容器；
8. 健康检查、容器 JAR 校验及重启次数均通过后，原子更新 `release-sha.txt`。容器切换阶段失败时恢复旧容器并以失败状态退出；
9. 切换后重新从独立外网节点检查公网 HTTPS，并核对实际版本。外网验收失败时，发布命令返回失败，并明确提示应用已切换。

切换前后的外网检查均要求香港和波兰两个 Check-Host 节点访问 `SERVER_PUBLIC_URL` 的 HTTPS 首页并返回 HTTP 200。探测失败、缺少节点结果或超时均视为未通过。保留两次 `external_https_status` 输出的报告链接，分别记录外网可达性、本机证书与应用版本检查结果。[Check-Host API](https://check-host.net/about/api#http)

业务版本由 `releases/<完整提交>/app.jar` 只读挂载，不再每次执行 `docker commit` 或构建新应用镜像。首次发布仍需导出一次旧容器 JAR；后续发布直接复用版本化 JAR 作为回滚点，减少约 107MB 的服务器内部复制。

部署过程中保留上传、日志、Redis、MySQL、OpenResty及其他未纳入范围的服务，不清理未确认的持久化数据。

禁止使用会删除卷或用户数据的命令，例如未经确认的 `docker compose down -v`。

## 9. 发布后验证

至少完成以下检查（标准脚本已自动完成基础检查，仍需结合本次业务人工验收）：

```bash
docker ps --filter name=emie-app
docker logs --tail=200 emie-app
curl --fail --silent --show-error http://127.0.0.1:8080/api/admin/public-config
```

还需人工抽查：

- 登录页和登录流程；
- 工作台或项目列表；
- 本次变更涉及的核心功能；
- 数据库读写；
- 文件上传或预览功能（相关版本）；
- `emie-app` 与 `emie-preview-converter` 是否持续正常运行。

验证通过后才把发布状态记为“成功”。仅容器启动不代表业务验证通过。

## 10. 回滚

发布前必须记录 `OLD_SHA`。标准脚本会把旧容器重命名为带时间戳的 `emie-app-old-*` 并保持停止状态；新容器失败时自动恢复该容器。自动回滚也失败时，停止继续操作，按本次脚本输出的 `old_container`、`backup_dir` 和旧版本化 JAR 路径人工恢复，不临时猜测版本。

回滚后重新执行容器、日志、接口和核心业务检查，并记录回滚原因与结果。

数据库是否回滚必须单独判断：

- 兼容性新增表、字段通常可保留；
- 删除或改写数据的迁移必须使用事先验证的恢复方案；
- 未确认影响前，不直接恢复整个数据库覆盖生产数据。

## 11. 发布完成标准

同时满足以下条件才可宣布完成：

- 本地测试通过；
- 推送后的远端 SHA 与本地一致；
- 数据库备份和迁移有记录；
- 生产运行 SHA 与计划发布 SHA 一致；
- 容器、日志、接口和核心业务验证通过；
- `docs/release-records.md` 已追加本次记录；
- 若有用户可见变化，`CHANGELOG.md` 已同步更新。

## 12. 当前待补齐项

- [x] 恢复缺失的 `RTK.md`
- [ ] 明确生产项目绝对路径
- [ ] 核验服务器 Docker Compose 和数据库备份能力
- [ ] 从代码配置中移除测试数据库密码默认值并轮换密码
- [x] 为 `.sheet-work/` 和 `outputs/` 制定忽略或归档规则
- [ ] 将数据库迁移改造成可追踪、可检测重复执行的机制
- [ ] 增加专用健康检查端点
- [ ] 建立自动发布前检查和生产回滚脚本
- [ ] 治理远端默认分支和失效的本地跟踪分支
