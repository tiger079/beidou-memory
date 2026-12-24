# 北斗 品牌与命名标准（v1）

> 本文是**评审依据**：任何品牌改动先过第 7 章检查表；第 3 章「不变量清单」里的项被改动即为**破坏兼容**，评审直接拒绝。
> 自动断言：`node scripts/selfhost/check-brand-freeze.mjs`（挂在 `check-portability` 前，见 7.3）。

## 1. 产品名

| 项 | 取值 | 用在哪 |
|---|---|---|
| 中文名 | **北斗** | 页面标题、侧栏、登录页、关于页、导出文件名、文档标题 |
| 英文名 | **BEIDOU** | 登录页副标、英文语境 |
| 英文副标 | **BEIDOU MEMORY** | 侧栏品牌区（替代原 `AGENT MEMORY NETWORK`） |
| 一句话定位 | **知识如星，彼此相连。** | 关于页首段、登录页副标、品牌说明 |
| 隐喻副标 | 中文 `北斗 · 知识如星，彼此相连`；英文 `BEIDOU — knowledge, connected` | 登录页、关于页副标（替代 `AGENT MEMORY NETWORK`） |
| 版本展示 | `北斗 vX.Y.Z` | 关于页、侧栏底部、发布说明 |
| 形态差异 | **无**：托管与自部署同一品牌，品牌字符串一律无条件为「北斗」 | — |

**统一原则**：品牌不按形态分支。两套构建（`vite.config.ts` / `vite.config.selfhost.ts`）共用同一份前端代码与同一个 `appTitlePlugin`，`APP_TITLE` 缺省值统一为 `北斗`。**禁止**用 `SELF_HOST_BUILD` / `__SELFHOST__` / `resolvePlatformRuntime()` 做品牌文案分支——一旦分支，就会裂成两个品牌版本、每轮改动都要维护两套文案。

**产品面上不再出现的词**：`记忆中心`、`BEIDOU MEMORY`、`AGENT MEMORY NETWORK`、`beidou-memory`（作为服务名/镜像名时）。

**关于本项目**小节（关于页 `/about` 底部）：三行 = `开发`（tiger079）+ `许可`（MIT，https://github.com/tiger079/beidou-memory）+ `第三方`（`@modelcontextprotocol/sdk` MIT、`ph-graph` MIT，全文指向仓根 `THIRD-PARTY-NOTICES.md`）。**页面与文档不得出现任何单位名**；许可全文只在 `LICENSE` 与 `THIRD-PARTY-NOTICES.md`（随包随镜像）。

## 2. 一处判断：品牌层 vs 技术层

- **品牌层**（可改）：`<title>`、侧栏、登录页、关于页、favicon/图标、导出文件名标题、构建参数 `APP_TITLE` 的**缺省值**、镜像名、compose 项目名、发布包名、`serverInfo.name`、用户可见错误文案。
- **技术层**（不可改）：见第 3 章。客户 `.env`、已接客户端、已灌数据的库里都冻结着这些字符串，**改名即破坏兼容，且部分不可逆**。

## 3. 不变量清单（评审依据，逐条冻结）

| # | 冻结项 | 现状值 | 改了的后果 |
|---|---|---|---|
| 1 | 数据库 schema / 表名 / 列名 | `public`、21 张业务表、`embedding`/`entities`/`bm25_terms` 等 | 需全量数据迁移，客户库直接不可用 |
| 2 | DB 用户 / 库名缺省 | `DB_USER=beidou`、`DB_NAME=beidou` | 卷内数据「看不见」，等同丢库 |
| 3 | DB 触发器 / 函数 / 索引名 | `tg_*_embedding`、`tg_zz_*_ann_shadow`、`fn_memory_*`、`idx_*` | 写入路径静默失效 |
| 4 | 卷名语义 | compose 项目名派生的 `<project>_pgdata` | 换名 = 新空卷 = 看起来丢数据 |
| 5 | API 路由 | `/api/*`、`/openapi/*`、`/mcp`、`/mcp/<agentId>` | 已接入客户端全挂 |
| 6 | MCP 工具名 | `memory_whoami/banks/recall/retain/retain_status/skill_trial` | 已接 MCP 客户端工具解析失败 |
| 7 | 环境变量名 | `LLM_*`、`CONSOLE_USERS`、`OPENAPI_API_KEYS`、`EMBED_ANN_*`、`SETUP_*`、`MCP_*`、`SESSION_*`、`DB_*`、`PG_*` | 客户 `.env` 全部失效 |
| 8 | 导出/导入 JSON 字段与格式 | `bank` / `networks` / `skillCards` / `contentRefs` / `counts` … | 迁移与恢复链断裂 |
| 9 | capability 实例 ID | `beidou_extract_1` 等 8 个 | 提示词与调用链断开（且被平台同步覆盖） |
| 10 | 部署目录挂载点 | `/opt/beidou-db`、`/app/config` | initdb 渲染与向导落盘失效 |
| 11 | `docs/openapi.json` 路径与字段 | — | 对外契约 |
| 12 | 审计/测试标记 | `[API_TEST]`、`retain_audit.status` 五态 | 清理脚本与幂等逻辑失效 |

**若确需 `BEIDOU_*` 环境变量**：只能是**别名并存**（读取处两个 key 都认，写出侧仍写旧 key），**不得要求客户改配置**。当前无此需求，默认不做。

## 4. 版本规范

- **单一事实源**：`shared/version.ts` 的 `APP_VERSION`（v1.67.1 起；`client/src/version-notes/latest.ts` 只做转发，`index.ts` 数组首项 `version` 引用它），与 `client/src/version-notes/` 最新文件一致（当前 `v1.67.1`）。关于页读 `APP_VERSION`，不 import 整套版本说明。`package.json.version`（`2.3.0`）是平台模板值，**不用于对外展示**。
- 产品版本 = `vX.Y.Z`；功能性迭代 minor+1，缺陷修复 patch+1（沿用既有约定）。
- 发布 tag：`beidou/vX.Y.Z`；历史 `selfhost/v*` 保留不删、不再新增。
- 镜像 tag 与发布 tag 同名：`beidou-memory:beidou/v1.65.1`（`/` 在镜像 tag 中合法）；同时打 `beidou-memory:latest`。
- 发布包：`beidou-<version>.tar.gz`，目录同名 `beidou-<version>/`（`<version>` 不含 `v` 前缀的取舍见 §7.2 待办项，实施时统一）。

## 5. 文件与目录命名

- 新增**自部署专属**文件只能落在这四处，其余位置视为架构回归：
  `deploy/db/local/`、`server/platform/adapters/local/`、`scripts/selfhost/`、`client/src/platform/local/`
- 共享代码（`shared/`、`server/modules/`、`client/src/api/`）**禁止** import 上述自部署目录（`check-portability` 已断言）。
- 组件 `PascalCase`、模块目录 `kebab-case`、脚本 `kebab-case.mjs`。

## 6. 文档命名与品牌资源规范

**文档**：`docs/` 下英文 `kebab-case`；用户手册类统一 `docs/guide-*.md`（现有 `docs/beidou-product-overview.md` 计划改名 `docs/guide-user-manual.md`，改名须同步 docs/dev-handbook.md / dev-handbook / 手册内部链接）。

**品牌资源**：
- 定位：**知识如星，彼此相连**——单颗星没有方位，连成星座才能定位；单条记忆没有价值，连成网络才能导航。命名不是取天文意象，是取「连接」这层语义。
- 标识：**节点-连线星图**（不是「七星串珠」，也不是「勺子」）。节点 = 知识单元（记忆/事实/经验/实体），连线 = 关系，与 `entities` / `relations` / `memory_links` 同构——图标是数据模型的自解释，不是装饰。
  - **点径按连接数分级**：度数越高越大（≥ 1.6×），最重的点必须落在交汇处，孤点最小；
  - **连线少而准**：一张图 2–4 条，线宽 ≤ 点径 60%（发丝线）；线是语义，宁可少一条也不加密；
  - **允许未连完**：斗口留开口、连线伸出画布边缘，表示网络仍在生长；
  - **单色**（`currentColor`），无渐变、无描边光效；强调色最多用于 1 个节点（度数最高者）；
  - **最小尺寸 16px**：只保留「连接的最小证据」——3 个节点 + 2 条连线，允许是主图的局部，但轮廓须与主图属同一图形语言；最小间距 ≥ 宽度 0.5 倍。
- **定稿图形**：Phosphor Icons `ph-graph`（MIT，可商用），单色 `currentColor`，24 网格；组件入口 `client/src/components/BrandIcon.tsx`（props 只有 `size`/`className`），页面不得复制 SVG。
- favicon：`client/public/favicon.svg`（矢量，`rx=64` 圆角底 `#0fa2e6` + 白色图标）；`apple-touch-icon.svg` 180×180（`rx=44`，内边距 18%），位图版仍为待补项；`client/public/icon.svg` 为外部引用用的单色矢量。
- 对比度：深色底（`hsl(222 85% 5%)`）上主体亮度 ≥ 4.5:1；浅色底提供反向色（`text-foreground`）版本。
- 资源只进 `client/public/`（favicon / apple-touch / icon）与 `client/src/components/BrandIcon.tsx`（组件），**不引外部 CDN**。

## 7. 变更检查表

### 7.1 每轮改品牌时逐项过

| # | 检查 | 命令/位置 |
|---|---|---|
| 1 | 页面标题（构建期注入，两套构建同一缺省 `北斗`） | `vite-plugin-app-title.mjs` + 两套 vite 配置 |
| 2 | 侧栏品牌区（含移动端 Sheet）+ 登录页 + 关于页 | `Layout.tsx`、`auth-gate.tsx`、`about` 页 |
| 3 | favicon 与侧栏图标 | `client/public/favicon.svg`、`components/BrandIcon.tsx` |
| 4 | 导出文件名标题、用户可见错误文案 | `ExportMemoryDialog.tsx`、`bank-import.service.ts` |
| 5 | 分发物：镜像名 / compose 项目名 / 发布包名 / tag | `deploy/docker/*`、`scripts/selfhost/*`、`docs/selfhost-release.md` |
| 6 | `serverInfo.name`（统一 `beidou-memory`，version 不变） | `mcp-server.factory.ts` |
| 7 | 文档标题与手册改名 | `docs/*.md`、`docs/brand.md` |
| 8 | **不得触碰复查**：第 3 章十二条 + `check-brand-freeze.mjs` | 见 7.3 |
| 9 | **设计稿/评审页不进产品**：`docs/brand/**` 无 `client/src` import（含 `?raw`/`?url`/glob）、无路由；`?raw` 只到 `client/src/version-notes` | 见 7.6、`check-portability` |

### 7.2 存量部署保护（改 compose 前必读）

compose 项目名默认取目录名，改为 `name: beidou` 会让 `docker compose up` 认成**新项目** → 新空卷 `beidou_pgdata`、旧数据看起来消失。

- 新增部署：`name: beidou`，卷为 `beidou_pgdata`。
- **存量部署**：`.env` 里写 `COMPOSE_PROJECT_NAME=<原项目名>`（`-p` / 环境变量优先级高于文件里的 `name:`），README 必须给这一行迁移指引。
- 镜像换名同理：`beidou-memory` 为正式名，旧名 `beidou-local` 以一个版本周期为限，README 给 `docker tag` 一行说明，不做双构建。

### 7.3 自动断言（冻结清单可执行化）

`scripts/selfhost/check-brand-freeze.mjs` 扫描并断言：

1. `server/database/schema.ts` / `deploy/db/*.sql` 中不出现 `beidou` 前缀的表名/列名；
2. 路由装饰器仍为 `api/`、`openapi/`，MCP 路径仍 `/mcp`；
3. `mcp-tools.ts` 的六个工具名字面值未变（`memory_*`）；
4. 环境变量读取点（`readIntEnv`/`process.env.*`）无 `BEIDOU_` 前缀键（别名机制启用后再放宽）；
5. 导出/导入 JSON 的顶层键集合未变（对齐 `shared/api.interface.ts` 的 `BankExport*`）；
6. 品牌词在 `client/src`、`server` 中只允许出现在：注释、历史引用（`server/mcp/**`、`server/capabilities/**` 的提示词描述见 §7.5）、`version-notes` 历史条目；**不允许出现任何「按形态分支的品牌文案」**（检出 `SELF_HOST_BUILD ? … 记忆中心` 形态即失败）。

失败即以非零退出阻断 `check-portability`。

### 7.5 提示词里的品牌词（`server/capabilities/**`、`server/mcp/skills/**`）

这两处属**模型 / 智能体可见文案**，且 `server/capabilities/*.json` 由平台插件实例同步覆盖：

- 改本地文件只对自部署 `openai-compat` 分支生效，托管侧下次同步会被盖回；
- 因此单独列为一类，需在动手前确认「是否值得改」，改后不要指望长期保持；
- 它们**不属于**第 3 章不变量，改不改都不影响兼容性。

### 7.4 例外：不随品牌改的历史记录

`client/src/version-notes/index.ts`（含 `client/src/version-notes/index.ts` 中的历史条目）、评测基线、`docs/ref-analysis/**`、`reference/beidou-main/**`、`docs/beidou-official-comparison-and-improvement-research.md` —— 历史记录保持原文，**不回溯改名**（回溯会破坏「当时发生了什么」的可追溯性）。

### 7.6 设计/评审产物与包内存在性（与本检查表并列执行，v1.66.3）

- **设计/评审产物不得进产品**：`docs/brand/**`（`preview.html`、图标候选等）、任何评审页，**不得被 `client/src` import**（含 `?raw` / `?url` / `import.meta.glob`），也**不得注册路由**。要看就起静态服务器，或在 `docs/` 直接打开。
- `?raw` 引文档只有 `client/src/version-notes/index.ts` 允许（版本说明页在用，且在 `scripts/selfhost/package-contents.mjs` 的 `INCLUDE_DIRS` 内）。
- **新增前端页/组件前先问「它在包里吗」**：依据同上的 `INCLUDE_DIRS`；不在包里就改为不 import，或加进包并同步 `Dockerfile.local` 的 `COPY`，不要等构建期炸。
- **交付前最小自检**：涉及 `client/`、`docs/`、`deploy/`、`scripts/selfhost/` 的改动，至少跑 `make-local-package.mjs` + `pack-local.mjs` + **包目录内**的 `check-portability.mjs`（有 docker 再加 `docker build -f deploy/docker/Dockerfile.local`）。v1.66.2 的 `/brand-preview` 就是「仓库内 `type:check` 全绿、包内 `UNRESOLVED_IMPORT`」的反例。
