# 飞书素材收件（本地试验）

## 范围

入口为 `POST /api/feishu/material-inbox/events`，复用现有飞书 SSO 应用。
员工私聊机器人发送图片、图文或 HTTP(S) 来源链接后，系统按事件中的
`sender.open_id` 关联有效员工，以该员工身份发布素材广场的自由单（集思广益）。
未知、停用、待授权账号不能发布。正文里的姓名或 creatorId 不影响发布归属。

输入不限制购物平台：淘宝、京东及其他正常 HTTP(S) 网页链接均保留原始来源。
没有链接、说明或标题的照片也能直接收录。纯图片使用默认标题；图文使用消息文字
生成标题与说明。首版不调用 AI。仅有链接时保存为真实的来源文本附件，并明确
“未抓取商品信息”；首版不抓取各平台商品详情、主图，也不解析淘口令。
没有图片或链接的普通聊天不会被收录。自由单的评分与不能
直接采纳立项的现有规则保持原样。

同一员工连续发送的纯图片按批次合并：收到图片后等待八秒，窗口内有下一张时
重新等待八秒，再把这一批发布成一条素材。单条消息中的两张照片和连续两条图片
消息均支持。每批最多五张，超过上限另开一批；超过窗口、不同员工、包含文字或
链接的不同消息不会自动混入同一批。文字或链接消息会结束前面的照片收集窗口。
这是按发送节奏收集一批照片，不代表系统已识别两张照片是否为同一商品。

## 数据与失败处理

验签后的消息先保存至 `feishu_material_inbox`，HTTP 响应不等待下载或发布。
消息 ID 有唯一约束；下载与文件准备在数据库事务外完成，素材、文件归属和收件
成功状态在同一事务提交。失败/事务回滚清理本次准备的文件，临时故障最多尝试
三次，间隔按尝试次数递增。十分钟失效的处理租约可被重新领取；旧 worker 不能
覆盖新租约。账号/格式错误直接标记失败。

如果进程在准备文件后被强制终止，可能留下没有 FileRecord 的文件；首版尚未提供
这类文件的自动清理。普通异常和事务回滚会立即清理，消息恢复不会重复发布素材。

图片上限每条五张、每张 10 MB；仅接受可验证的 PNG/JPEG/GIF。首版仅处理单聊，
不接受群聊、合并转发及卡片消息。图片必须在机器人有权访问的消息中。

回执在素材提交后发送，失败最多重试三次，不重新发布素材。发送后服务意外退出
可能导致回执重发；素材本身按消息 ID 去重。默认关闭真实回执外发。

每张图片仍使用它自己的原消息 ID 与 image key 下载。一个批次内的所有消息记录
与同一素材原子提交，只有首条消息发送收录回执；重送其中任意一条不会增加素材。

## 本地配置

在不提交的本机 `.env` 中配置（模板见 `.env.example`）：

- `APP_FEISHU_MATERIAL_INBOX_ENABLED=true`
- `APP_FEISHU_MATERIAL_VERIFICATION_TOKEN` 和 `APP_FEISHU_MATERIAL_ENCRYPT_KEY`
- `APP_FEISHU_MATERIAL_REPLY_ENABLED=true`：仅在准备好回复真实消息时开启
- `APP_FEISHU_MATERIAL_SITE_URL`：回执中附带的系统入口地址
- `APP_FEISHU_MATERIAL_PHOTO_BATCH_WINDOW_SECONDS`：连续纯图片的静默收集秒数，默认 8，最大 30；设为 0 时逐条收录

App ID/Secret 仍读取系统配置中的 `feishu.ssoAppId` 和 `feishu.ssoAppSecret`。
开关默认关闭；开启时必须具备 Token、Encrypt Key 和 App ID。回调显式校验
签名、五分钟内请求时间戳、Token 和 App ID，支持 AES 加密事件；仅放行精确
回调 POST 路径，其余接口沿用原认证。

真实飞书联调还需要在该应用后台开通机器人能力、读取单聊消息和消息图片资源、
回复消息所需权限，并订阅 `im.message.receive_v1`。HTTP 接入需要飞书可访问的
HTTPS 回调地址。不要将本地试验结果视为已完成真实飞书后台配置或生产发布。

## 验证

```sh
./scripts/mvnw-java21.sh -Demie.feishu.inbox.browser=true -Dtest='FeishuMaterial*Test,MaterialMarketServiceTest,AuthFilterTokenTransportTest,AuthFilterCanonicalPathTest,RouteInventoryTest,ArchitectureRulesTest,ClassSizeCeilingTest' test
./scripts/test-update.sh
```

集成测试使用真实 HTTP、H2 数据库、临时磁盘文件和浏览器页面，仅替换外部
飞书资源与回复网关。它覆盖签名消息入队、员工归属、发布、图片下载、重复消息、
重试和浏览器可见性。浏览器截图保存在 `test-results/feishu-material-inbox.png`。
本地标准更新脚本进一步核对 MySQL 迁移、容器产物、HTTP 健康、静态资源及浏览器
回归。测试不发送真实飞书消息。

参考：[飞书接收消息事件](https://open.feishu.cn/document/server-docs/im-v1/message/events/receive)、
[图片资源下载](https://open.feishu.cn/document/server-docs/im-v1/message/get-2)、
[事件安全校验](https://open.feishu.cn/document/server-docs/event-subscription-guide/event-subscription-configure-/encrypt-key-encryption-configuration-case)。
