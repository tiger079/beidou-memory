# 开发手册（AI 自用）

> **这份文档的读者是接手本项目的 AI 编码助手，不是人类用户。**
> 人类用户看 `docs/beidou-product-overview.md`。
>
> **强制入口**：改本项目任何代码前先读第 2 章「改 X 必改 Y」对照表，改完按第 5 章收尾清单逐项核对。
> 本手册记录的都是**从代码里读不出来、或读出来也会漏**的联动关系与踩坑判据。
> 本手册是操作规程（怎么做、别漏什么）。
> 事实基准：v1.34.4 / 2026-12-05。条目优先给`路径:符号`锚点（函数/常量名），行号会随重构漂移；给行号处均已当轮核对。

---

## 1. 开工前必读的五条硬事实

这五条是最容易凭直觉搞错、且搞错就白干一轮的地方。

### 1.1 单环境：所有写入都是真实数据

`+env-list` 为空 → dev 与线上共用同一套 PG。**没有"测试库"这回事**，自测写入直接落在用户数据上。

- 自测前先读一次目标表已有数据，只用本来不存在的键，带 `[API_TEST]` 标记。
- 清理只删本轮自己写入的行。禁止 `TRUNCATE`、无 WHERE 的 `DELETE`、按月份/按库批量删。
- 链接构建缺省增量；全量重建需 `mode=full` + `confirmFull=true`（`console.controller.ts` 的 `link-build` 处理器，现 `:517`），前端走 AlertDialog。**不要为了"验证一下"顺手全量**。

### 1.2 智能体通道跑的是发布态代码

`/openapi` 的 retain 是异步受理，真正提取由 `retain_async_drain` 触发器在**发布运行态**执行。
只提交不发布 → 控制台看到新逻辑、智能体拿到旧逻辑，且**稳定复现**。

- 判据：`usage_metrics` 按 `phase='extract'` 比 `prompt_tokens` 与 `(_created_by).user_id`。同步路径 creator 是登录用户、token 含特质块；异步 creator 为 null、token 明显偏小。
- **不要用 LLM 随机性解释稳定差异**。先做同库同文本双路径对照，再比 `+release-list` 时间戳与 `git log` 提交时间。

### 1.3 平台已全局注册 ValidationPipe，但没开 whitelist

证据：`node_modules` 内平台框架源码

```js
new ValidationPipe({ transform: true, transformOptions: { enableImplicitConversion: true } })
```

**没有 `whitelist: true`**。所以未声明字段**不会**被剥离，会原样进 `@Body()` 对象。

新增请求参数失效的真实机制是：**controller 从 `dto.xxx` 逐字段解构透传**（`console.controller.ts` 的 `consolidate` 处理器，现 `:307` `incremental: dto.incremental`），DTO 没声明该字段 → 取到 `undefined` → service 走默认分支。

推论（重要）：
- 三处同改仍然必须：`shared/api.interface.ts` 契约 + `dto/*.dto.ts`（带校验装饰器）+ controller 透传。少任何一处都静默失效。
- 排查"参数没生效"时，**先查 controller 是不是从 dto 取值**，再查 DTO 声明，不要归因为白名单。
- `enableImplicitConversion: true` 会把 `'false'` 转 `true`、`''` 转 `0`。查询 DTO 的可选筛选/布尔字段必须按 coding-guide 用 `@Transform` 读 `obj[key]` 原始字符串。

### 1.4 DB 侧行为不在 schema.ts 里

三张网络表的向量由**数据库触发器**同步生成，`schema.ts` 完全看不到：

- `tg_world_facts_embedding` / `tg_experiences_embedding` / `tg_observations_embedding`
  → `fn_memory_refresh_embedding`，`BEFORE INSERT OR UPDATE OF content/statement, entities, occurred_at`（v1.37.0 扩列）先经 `fn_memory_embed_input(正文, occurred_at, entities jsonb)` 拼增强文本（`YYYY-MM-DD 实体名… 正文`）再调 `rds_ai.ai_embed`（失败留 NULL）。三表 entities 物理列是 **jsonb 不是 text[]**，函数签名按 jsonb 定义（v1.37.0 首次实施时按 text[] 建函数导致 INSERT 报函数不存在）。
- 所以**新记忆落库即对向量通道可见**，周任务的 embedding 回填只是失败行兜底。存量升级用 `POST ops/embeddings/refresh`（单表一批 + afterId 游标，原子 UPDATE 不经 NULL；降级占位行 `[ref:` 前缀排除），前端 /ops 治理面板「重生成向量」按钮自动循环。
- 还有只存在于 DB 侧的 `skill_events_type_check` CHECK 约束。

**规程**：涉及"向量/嵌入/约束/触发器"的改造，先 `+db-execute` 查 `pg_trigger` / `pg_proc` / `pg_constraint` 取证再定方案。历史上有过为"新记忆嵌入不及时"做补嵌入改造、实测永远 0 行命中的返工。

### 1.5 本地验证入口不经平台网关

`__runtime__/*` 与非 `/api` `/openapi` 路径在本地一律不可达（POST 404 / GET 200+HTML）。平台能力（选人、上传、身份）在本地验不了，用户侧正常。

- 测后端只用 `/api` `/openapi`，走接口测试工具。
- 判服务存活：`curl -s localhost:$CLIENT_DEV_PORT/dev/health`（不带 basePath）。
- 不要直连 NestJS `SERVER_PORT`（会绕开本地身份中间件，身份相关接口误判）。

---

## 2. 改 X 必改 Y —— 联动对照表（核心章节）

**每行都是历史上真实漏过的。** 改动落在左列时，右列全部要一起做完再提交。

### 2.1 数据层

| 你要改 | 必须同步 | 位置 / 判据 |
|---|---|---|
| **新增一张含 `bank_id` 的表** | ① `deleteBankCascade` 删除清单加该表（按 FK 依赖序，放在 agents/banks 之前）② 表总数口径（v1.96.0 起 31 张，其中 30 张含 bank_id，部分可空）③ docs/dev-handbook.md 数据边界段 ④ deploy/db 同步：写迁移 `deploy/db/migrations/NNN-*.sql` + 在 `01-tables.sql`（与 `04-rls-policies.sql` 若加 RLS）末尾补同一结构，跑 `node scripts/selfhost/check-migrations-baseline.mjs`；注意 `deploy/db/raw/` 自 v1.94.0 起已滞后于基线，重跑 `export-db-assets.mjs` 会回退 speaker/console-gaps 等手工补齐段，除非先把 raw 全量刷新，否则按 v1.93.0/v1.94.0 先例手工同步基线 ⑤ 若同步 raw，`scripts/lib/db-export/core.mjs` 的 `BUSINESS_TABLES` 白名单加表名 | `memory/bank-cascade.shared.ts`（v1.33.0 单点，AgentsService 与 tests/harness 均委托）。**已两次漏表**：v1.20.2 漏 skill 系 6 张、v1.26.0 漏 `link_build_runs`；v1.33.0 前 harness 手工副本第三份漂移已消灭。v1.49.0 新增 `task_episodes` / `skill_candidates` 需同步白名单与快照（policies/rls/unique-indexes/constraints 四份 JSON 都要补新表行）；v1.96.0 新增 `memory_canvas` / `memory_canvas_revisions` / `window_ledgers` / `window_ledger_revisions` / `evolution_trials` |
| **新增记忆写入路径**（任何 insert 三网络表） | 见 §3 副作用矩阵，逐列核对 | `retain.service.ts` / `reflect.service.ts` / `memory-archive.shared.ts` |
| **改 `bm25_terms` 生成逻辑** | 写入侧与查询侧必须同源：`bm25QueryOf` 与写入用同一分词函数，否则 BM25 路静默零命中 | `bm25-tokenize.ts`，7 处复用 |
| **改 `refCount` 口径** | `/entities` 列表「引用次数」与星座图节点半径**同时**变化，两处共用 `buildRefCountMap` | `entities.service.ts`，`graph.service.ts` 共用。**v1.34.2 口径：wf.entities + exp.entities + obs.entities 逐元素 + relations 两端点**（observations 已计入），不去重不归一。`names` 参数非空时只算这批名字（list 传当页名，graph 不传保全量）；名字过滤必须 `sql.join` 逐元素参数化，**禁用 sql.raw 拼接** |
| **改实体词表 `isOpsEntityName`** | 必须配真实名对正反例断言（正例+反例都跑） | `shared/`。排除词若是包含词的子串，该类**永远命中不了**：INCLUDE 有「巡检机」而 EXCLUDE 有「巡检」→ 已用 `巡检(?!机)` 修复 |
| **改关系谓语词表** | 同上，且不要写字面省略号 | `shared/relation-taxonomy.ts`。`由…组成`（U+2026）永不匹配，已改 `由.{0,20}组成` |
| **写 raw SQL 模板** | ① 别名必须 `AS "occurredAt"` 且**外层 SELECT 同步**引用带引号别名 ② 不要直接插值 JS 数组（展开成 record → 42846），批内 id 过滤用 `inArray` ③ Date 先 `.toISOString()` | 见 §4.2 |
| **改表结构** | `code_gen(database_schema)` 重新生成 → **重读** `server/database/schema.ts` → 才写业务代码。禁止手改生成文件 | — |

### 2.2 接口层

| 你要改 | 必须同步 | 位置 / 判据 |
|---|---|---|
| **新增/修改请求参数** | ① `shared/api.interface.ts` ② `dto/*.dto.ts`（带装饰器）③ controller 透传 ④ 前端 `client/src/api/memory/*` ⑤ 若对外还要改 `docs/openapi.json` | 机制见 §1.3。**少一处就静默失效，无任何报错** |
| **新增 `/openapi` 路由或改其入出参** | ① `docs/openapi.json` **手工**同步（`gen:openapi` 是 `echo UNSUPPORTED` 占位，无自动生成）② Key scope 原地扩枚举（`key_id` 与明文不变，不用轮换）③ 接入卡文案 | `docs/openapi.json` 现 5 条 path、`components.schemas` 为空（响应全内联） |
| **新增控制台 controller** | `server/app.module.ts` 注册，且 **ViewModule 必须保持最后**（fallback 路由） | `app.module.ts:11-24` |
| **新增分页接口** | 统一 `bankId/page/pageSize/keyword` 入参 + `PageResult{items,total,page,pageSize}` 出参；默认 page=1/pageSize=20/上限 100 | `dto/list-query.dto.ts`、`memory-console/console-mappers.ts` 的 `resolvePage`（v1.33.0 单点，两 controller 均引用）、`shared/api.interface.ts` |
| **改 `retain_audit.status` 词汇** | 写入点 9 处 + 判断点 10 处 + `audit.service.ts` 分组/筛选/统计/降级重试 + 前端徽章 + `docs/openapi.json` + 用户手册 7.4 | 现词汇 `ok/degraded/failed/processing/extracting`。**用户手册曾误写 `queued`** |
| **改接入卡任何口径** | ① `agents.service.ts` 的 `RETAIN_FIELDS_SPEC`(45) / `RECALL_INJECTION_SPEC`(39) / `channelGuide`(199) / `recallExample`(236) ② 前端 `AgentsPage` 的 `ACCESS_CARD_SPEC_VERSION` **升版本号** ③ `docs/openapi.json` ④ 用户手册第七章 | 版本号是持有方判断"要不要换卡"的唯一依据，停在旧版等于没通知 |
| **改写接口鉴权** | 个人/后台写入加 `@NeedLogin()`；`/openapi` 路由**不加**（网关 Key 鉴权）。`ledger.controller.ts` 是类级 `@NeedLogin()` | — |

### 2.3 前端

| 你要改 | 必须同步 | 位置 / 判据 |
|---|---|---|
| **新增页面** | 4 处：① `app.tsx` 顶部 `lazy()` ② `app.tsx:43-55` 加 `<Route>`（`page()` 包 Suspense）③ `Layout.tsx:34-67` `NAV_GROUPS` 加导航项 ④ `Layout.tsx:69-84` `ICONS` 登记新图标（复用既有图标可跳过） | index 路由（`/` ProfilePage）**必须静态 import**，其余一律懒加载 |
| **改库档案三特质** | 词表与分档在 `bank-disposition.ts` 单点；前端档位显示在 `ProfilePage` 的 `TRAIT_LEVEL_LABELS` / `snapTraitValue`，**两侧分档边界必须一致**（现 20 分一档） | 官方是 1-5 五档、默认全 3；本项目存 0-100 按 20 分一档映射，50 落中性。改分档要同步改滑杆 min/max/step |
| **改图的力参数/标签阈值/边配色/半径映射** | **只改 `graph-style.ts` 一个文件**，两图共用；不要在页面里另写一份 | `GRAPH_FORCE`(6-18) 记忆图 / `ENTITY_GRAPH_FORCE`(20-26) 星形图分开标定；`entitySymbolSize`(36) / `entityLabelTopThreshold`(41) / `escapeHtml`(28) |
| **改错误文案口径** | `utils/api-error.ts` `getErrorMessage` 是唯一出口（v1.28.1 已删 `memory-governance-error.ts`，清零全部本地副本含 `extractErrMsg` 变体），禁止再建本地副本；它必须能透出本地 Error（403 拦截抛的是普通 Error，只认 axios 会把定制文案全部吞成兜底） | 改口径只改这一处 |
| **改 bank 相关状态** | 增删库/智能体后调 `useBanks().refresh()`，否则全局选择器与列表不同步 | `BankContext.tsx:26-45`，localStorage key `beidou.selectedBankId` |
| **新增长耗时接口调用** | 显式设 `timeout`（现有：recall 180s / reflect 300s / refresh 180s / consolidate 300s / link-build 300s / 各 backfill 300s / offline-dedup 180s / export 120s） | `api/memory/core.ts:10,15`、`networks.ts:51`、`console.ts`。**v1.34.2 补 link-build**（此前漏设，全量重建时前端先超时、服务端仍在跑，操作者会重复触发） |
| **新增 LLM 任务或改其超时** | 超时在 `AiService.callPlugin` **单点**（`LLM_CALL_TIMEOUT_MS` 默认 120000），不要在业务 service 里再包一层；新任务必须确认其调用方有降级分支能接住 `LlmCallTimeoutError` | v1.34.2。此前只有 L5/M3 各自有 120s 硬超时，巩固主链路裸调，单次插件挂起拖死整条周任务 |
| **改整库导出取数 / 新增导出分类** | 必须走 keyset 游标（`PageCursor`，列表已支持可选 `cursor` 参数），禁止 offset 分页与 `out.length >= total` 收尾；新增分类沿用 `collectAll` 或在服务侧补 cursor 参数 | v1.50.1。DESC 排序下头部插入会把尾部旧行挤出 offset 窗口而静默漏行，去重救不了；同时会让 `check-invariants.mjs` 的「真悬空」断言误报（它靠导出清单判存没存，不查库） |
| **改巩固水位/运行记录** | 水位只认 detail 带 `[incremental]` 标记的运行（`INCREMENTAL_RUN_MARK`），且取标记内**候选读取开始时刻**而非运行落库时刻（v1.34.3）；新增运行记录写入点必须走 `markRunDetail`（调用方须传 `scanStartedAt`） | v1.34.2 修全量推水位死区；v1.34.3 修分诊 LLM 窗口（最长 120s）内新写入记忆被永久漏扫。链接层同理：`runs.ts` 的 `lastSuccessAt` 取上次成功运行的 `started_at`，不用 `finished_at` |
| **改链接层运行记录/孤儿判定** | 分族阈值表与心跳续期点必须同改：判龄列是 `_updated_at` 不是 `started_at`；新增族要在 `STALE_RUN_MINUTES_BY_FAMILY` 登记（现 semantic 180 分钟、entity/causal/temporal 10 分钟），否则新族长跑被 10 分钟阈值误判 failed | `console/link-builder/link-builder.shared.ts` 单点（`staleRunMinutesOf`）+ `runs.ts` 的 `cleanupStaleRuns` / `refreshRunHeartbeat`；心跳由 `runFamilyStage` 的 fn 第一参数逐批调用。动因：semantic 单族实测 32 分钟（v1.34.4） |
| **改分块重试/批量预算** | 预算必须按「不同单元」计（先去重/hash 判重再计名额），**禁止对可能含重复元素的数组直接 `slice`**；取批 limit 要按剩余预算收紧（`Math.min(batchSize, maxRows - scanned)`）防整批溢出 | v1.34.4 修 v1.34.3 的 `chunks.slice(0, 5)` 缺陷：同一原文切出的 6 块里前 5 块文本完全相同（同 hash），唯一真正未处理的不同块永排不进预算 → `deferredChunks` 恒为 1、占位行永不清理。位置 `audit.service.ts` / `ops.service.ts` |
| **改提取失败处理/输出超长二分** | 二分收口在 `degraded-path.ts` 的 `extractChunkWithBisect`（深度≤2、块长下限 300 字符，到底仍失败的子块进 `degradedChunkTexts`）；单块与分块路径都走 `extractInChunks`，不要在 `retain.service` 另写提取分支；改降级子块存储形态时同步核对降级重试扫描条件（见 v1.28.1 教训） | v1.36.0 前单块失败直接整段降级、分块失败整块降级；二分后降级重试入口（`audit.service`）经 retain 主流程自动享受，无需另接 |
| **改 PG 错误留痕** | SQLSTATE 与 constraint 诊断都走 `pg-errors.ts` 单点（`pgSqlStateOf` / `pgConstraintOf`），新增留痕点两处都要带；全局异常过滤器日志与运行记录同源 | `common/utils/pg-errors.ts` + `common/filters/exception.filter.ts` + `console/link-builder/runs.ts`（v1.34.4：此前 constraint 名只在 cause 链里、日志不可见） |
| **改 retain 审计状态收口** | 三处收口（`retain.service` ok、`degraded-path` degraded、`skill-card-write` ok）必须带 `status IN (processing,extracting)` 守卫，0 行记 warn；在途超窗判龄用 `_updated_at`（v1.34.3） | 不带守卫时被接替的旧执行流会覆盖新审计状态，配合 createdAt 判龄会造成同内容双份落库 |
| **给巩固/去重候选加 LIMIT** | 技能来源豁免必须 `skillSourceExclusionSql` 下推 WHERE，空正文/无效行也要 SQL 内过滤（v1.34.3 修 `loadFactCandidates` 先截断后内存剔除） | 先截断后剔除时保护行可占满预算 → kept 为空 → 增量空运行推水位 → 普通记忆永久漏扫 |
| **改 documents 导入/去重** | 部分唯一索引 `uq_documents_bank_hash_active` 兑底并发，INSERT 撞 23505 必须转 409（`isPgUniqueViolation`）；改索引后 `code_gen` + 重导出 deploy/db | check-then-insert 单独存在时并发双份提取（v1.34.3） |
| **改回填/重试类批量接口** | 循环排空必须带单次行数上限（回填 5000 行），超时类接口必须限制单次处理量（降级重试 5 块，且按**不同块**计预算；回填行数上限可用 `ENTITY_BACKFILL_MAX_ROWS` 调整，余量回传 `deferredChunks`/`remaining` 由前端再次触发） | 数万行同步排空、十余块同步重试都会超前端 300s 超时，用户看到超时但服务端继续写库 |
| **新增周期兜底任务** | 回收/重试类只挂 `record_change` 时，无新写入即不会触发；需 cron 兜底（`retain_stale_reclaim` 每 30 分钟）。cron 最小间隔 30 分钟，且自动化只在**发布后运行态**生效，开发态不触发 | 见 §2.5 触发器已有同理制约束；新触发器创建后为 inactive，需在自动化面板启用 |
| **改技能卡同名归并/还原路径（v1.48.0）** | ① 覆盖前必须存前像（`skill-card-history.ts` 单点 appendSkillCardHistory，限长 20）② LLM 融合必须在事务外预读 + 事务内乐观版本校验（**禁止 FOR UPDATE 内等 LLM**，最长 120s 持锁）③ 防丢失守卫在 `skill-card-merge.ts` 纯函数，改融合提示词后跑 `node scripts/run-v123-tests.mjs skill-card-merge.test.js` ④ revised/restored 事件与审计 detail 的 mergeMode 留痕不可丢 ⑤ 还原不刷 lastUsedAt（v1.28.2 教训：送回活跃态才刷，还原不是复用） | `retain/skill-card-write.ts` + `skill-cards.service.ts` restoreVersion |
| **改撤回/删除记忆的路径** | 「删边 + 快照 + 存档 + 删行」四步必须在**同一事务**内（主分诊与预筛两条路径都要） | v1.34.2 修预筛漏事务。四步非原子时中途失败会留下「边已删但无存档」，还原承诺破裂 |
| **加 403 处理** | 走 `api/memory/http-guard.ts` 的 `assertNotForbidden`（v1.28.2 起 console.ts **全部受保护接口含 GET** 已 100% 覆盖）。本栈 403 是 fulfilled response，必须先查 `response.status`，否则错误体被当数据 setState 直接崩页 | 不在业务 catch 里判断；新增任何读/写函数都必须套拦截 |
| **发版（有代码改动）** | ① `client/src/version-notes/index.ts` ② `client/src/version-notes/index.ts` 顶部 `import ... from '../../../client/src/version-notes/xxx.md?raw'` ③ 同文件 `VERSION_NOTES` 数组**最前面**插一项 | 数组顺序即展示顺序，首项默认展开。渲染页无需改 |
| **改 echarts 容器高度** | 用 `style={{ height: 'min(Xpx, Nvh)' }}`，**不要用 className** | echarts-for-react 注入行内 `height:300px`，优先级高于 Tailwind 类，className 高度永远不生效 |
| **改表格横向滚动** | `scroll={{ x: 固定像素 }}`（本项目 900~1410），**不要 `'max-content'`**；加列/改宽后重算 scroll.x ≥ 列宽合计 | 窄屏下 max-content 不生成滚动容器，列被裁切；scroll.x 小于列宽合计时固定操作列遮挡时间列 |

### 2.4 收尾（每轮必做，本轮曾整段漏掉）

| 你要改 | 必须同步 |
|---|---|
| **任何架构/行为变更** | `docs/dev-handbook.md` 对应段落 + 本手册（若产生了新的联动关系或踩坑） |
| **任何对外契约变更** | `docs/beidou-product-overview.md`（用户看的）+ `docs/openapi.json` + 接入卡 |
| **定位到非平凡 bug 根因并修复** | 提交信息 按「现象/根因/修复」三段写入 |
| **改 recall 检索链路 / 嵌入函数 / reflect 提示词** | 跑质量评测对照基线，见 §2.7 |
| **改说话人归属 / context / tags（v1.94.0）** | ① 五表三列（`deploy/db/01-tables.sql` 基线 + `migrations/003-*` + `schema.ts` 生成）三者同改，否则新客户缺列；② 抽取提示词改的是**线上插件实例**（`ai-text-to-json` 无 form actions，只能 `requirementsSummary`），改前把 prompt 与 facts 描述逐字备份进版本说明；③ 归属规则单点在 `shared/speaker-text.ts` + `retain/speaker-attribution.ts`，`facts.paramDescription` 已到 445/500 字符，再加字段先精简；④ 召回过滤在 `recall/filter.ts`（通道出口、融合前），改通道时别把过滤挪到预算后；⑤ 徽标只走 `components/memory/SpeakerBadge.tsx`，颜色用语义 token |
| **改 MCP 工具 / outputSchema / 界面 / 应用 Skill（v1.41.0，托管版）** | ① shared 的 Mcp* 契约与工具 shape 同步（双向键校验会报 TS）；② 改工具名/增删工具同步 `server/mcp/skills/memory-recall/SKILL.md` 与 app.module.ts instructions；③ 改界面后确认 dist/mcp-ui/ 重建 + UI 独立 tsc/eslint；④ mcp_inspect list_tools/call/read_resource + manifest 目录接口核对；⑤ zod 4.5.4 双泛型，键校验用 shape satisfies Record + Required<Exclude>，勿照抄指南 zod3 写法；⑥ 工具名按**方法名**拼接，多词方法名须 snake_case（mental_models），camelCase 会注册成 memory_mentalModels；⑦ memory-read.tools.ts 属 MemoryConsoleModule，新增依赖 memory 核心服务时先在 MemoryModule.exports 补导出，禁止 memory→console 反向依赖 |

### 2.5 AI 接入层（v1.31.0 Provider 抽象）

| 你要改 | 必须同步 |
|---|---|
| **新增 LLM 任务** | `server/capabilities/<instanceId>.json`（提示词唯一事实源，两实现共用）+ `ai.service.ts` INSTANCE_PHASE 映射（phase 枚举含 notify 平台通知，v1.34.1）；业务侧只走 `AiService.callPlugin` |
| **任何 service 需要 LLM/嵌入** | 禁止直连 `CapabilityService` 或 `fn_memory_*` SQL；LLM 走 `AiService`，嵌入走 `EmbeddingHelperService`（平台绑定只允许存在于 `ai-providers/hosted-*.provider.ts`） |
| **新增回填/扫描向量的入口** | 一律调 `EmbeddingHelperService.backfillTable`（按 Provider 自动分型），不要复制 DB 函数 SQL（v1.31.0 前三份重复副本已归一） |
| **docker 自部署分支** | 替换 `hosted-llm.provider.ts` / `hosted-embedding.provider.ts` 两文件 + 移除 DB 触发器依赖（写入侧向量改靠 `EMBED_SWEEP_MINUTES` 扫描）；NotifyService 平台通知非 LLM，需另行处理 |
| **换嵌入模型维度** | 嵌入列是 vector(1024)，需同步改列定义与 HNSW 索引 + `LLM_EMBED_DIMS` |

### 2.6 自部署数据库资产（v1.32.0）

| 你要改 | 必须同步 |
|---|---|
| **任何 DDL（建表/加列/加索引/改约束/改函数/改触发器）** | 托管库的函数/触发器/部分索引不在 schema.ts 里，docker 分支唯一事实源是 `deploy/db/`。DDL 落地后重新导出对应元数据到 `deploy/db/raw/` 并重跑 `node scripts/export-db-assets.mjs` 再生成 SQL；否则自部署库与托管库静默分叉 |
| **新增含 bank_id 的表** | 除 §2.1 的 ①②③ 外（导出已是其第 ④ 项），`deploy/db/01-tables.sql`（拓扑序）与 `04-rls-policies.sql`（RLS + 策略）同步新增 |
| **回放自部署库** | 顺序 00→01→02→03→04（详见 `deploy/db/README.md`）；无 rds_ai 环境在 02 之后、03 之前执行 `optional-no-rds-ai.sql` 覆盖占位函数（03 的触发器要求函数已存在，占位函数须在真实函数 02 之后覆写）+ `AI_PROVIDER=openai-compat` + `EMBED_SWEEP_MINUTES`；04 可整体跳过改由应用层隔离。CHECK/TRIGGER 仅首次回放（无 IF NOT EXISTS）。**回放后必须 `\d+ world_facts` 确认 `embedding vector(1024)` 与三个 `idx_*_embedding` 存在**（v1.56.1） |
| **导出资产里的 embedding 维度（v1.56.1/v1.56.2）** | 平台 DDL 渲染会丢 USER-DEFINED 类型 typmod：源库 `format_type` 实测 `vector(1024)`，快照只有 `vector`。`core.mjs` 的 `restoreVectorDimensions()` 负责还原（只改列声明，不动函数 `RETURNS public.vector`），维度由 `LLM_EMBED_DIMS`（缺省 1024，旧名 `EMBED_DIMS` 兼容）决定；`report.mjs` 断言「列维度 = LLM_EMBED_DIMS」与「HNSW 数 = 维度允许值」，不满足退出码 1。**不要手工改 01-tables.sql**，改导出器重跑 |
| **嵌入维度 ≠ 列维度（v1.56.2）** | 三处必须一致：`deploy/db` 的 `vector(N)`、`LLM_EMBED_DIMS`（compose/env.example 已透传）、模型实际输出。不符时运行期只把向量置 null 并 warn 一次（retain 正常、语义召回永远空），所以 `main.local.ts` 启动期调 `ai-providers/embedding-contract.check.ts` 三方校验，不符直接退出。**改维度 = 改 `LLM_EMBED_DIMS` + 清空数据卷重建**（客户机 initdb 按此值渲染列，v1.56.3；维护者仓库内才需重导出 SQL），只改一边会被启动期拦住 |
| **维度 >2000（v1.56.2，v1.56.3 客户机自动，v1.57.5 规则改为按语句）** | pgvector 的 HNSW 限 2000 维，调大后报 `column cannot have more than 2000 dimensions for hnsw index`。客户机由 `deploy/db/render-initdb.sh` 在 initdb 时按 `LLM_EMBED_DIMS` 注释掉三条原列 HNSW（向量通道退化顺序扫描）；维护者重导出时 `LLM_EMBED_DIMS=4096 node scripts/export-db-assets.mjs` 做同样的事。**跳过判定按语句、不看文件路径**：引用 `embedding_ann`（halfvec ≤4000）的语句必须放行，否则影子索引被一起注释、而启动自检要求 3 个有效索引 → 空卷重启死锁。**不要只改列维度不改索引** |
| **改任何建库 SQL 后（v1.56.2，v1.56.3 走渲染）** | 先跑 `node scripts/selfhost/verify-db-replay.mjs`（先跑与容器同一个 `render-initdb.sh`，再在一次性 pgvector 容器里按 `--list` 顺序回放 + 断言列维度与 `idx_*_embedding` 数量；`--dims 1024,4096` 两种都验）。静态校验查不出 `column does not have dimensions` / 超 2000 维这类只在真实 pgvector 上出现的问题；沙箱无 docker 时退出码 2，不能当通过 |
| **无 docker 环境（AI 沙箱）改 `deploy/db`（v1.57.5）** | 至少跑 `node scripts/selfhost/check-db-render.mjs`：三种组合（1024 / 4096 / 4096 + `EMBED_ANN_SHADOW=on`）断言「原列 HNSW 跳过 3 条且计数准确」「影子三条 `idx_*_embedding_ann` 未被注释」「未开影子列时不回放 ann-shadow.sql」。完整门禁 `scripts/selfhost/e2e-smoke.sh` 仍需 docker、由所有者跑；没跑就在版本说明里明写「未验证」 |
| **改自部署专属页面 / 接口（v1.57.6）** | 服务端放 `server/platform/adapters/local/setup/`（**不要放 `server/modules/`**，共享层禁止依赖自部署模块），前端 API 目录避开保留名 `setup/`（现为 `client/src/api/deploy-health`），导航入口用构建期 `__SELFHOST__`（不用运行时探测）；托管形态 `/api/setup/*` 必须 404（模块只在本地根注册） |
| **给已发布版本改表结构（v1.67.0，第二版起的唯一路径）** | 新增 `deploy/db/migrations/NNN-slug.sql`（三位递增、小写连字符、`IF NOT EXISTS`、**禁止 `CONCURRENTLY`**且只增不改），**同时**把基线 SQL 与 `server/database/schema.ts` 改到同一形态；否则新客户走 initdb 基线、老客户走迁移，两边结构分叉。启动时自动应用（`MIGRATE_ON_BOOT`），升级前自动 `pg_dump`，失败写 `schema_migration_failures` 并退出；体检第 12 组看状态、`retry-migrations` 续跑。**预检（v1.81.1 起）先剥注释与字符串字面量再匹配 `CONCURRENTLY`**（`migrate.sql-text.ts`）：注释里提这个词不会拦住升级，真语句必拦；新增迁移文件时补一条直接读真实文件的用例（v1.81.0 只造正例，客户升级启动即崩） |
| **动外挂原文（`content_refs`）相关代码（v1.80.2）** | 三条不变量：① 落库必经 `prepareContentRefText`（与受理阶段同一套扫描，命中数写进审计 `detail` 的 `外挂已脱敏 hits=N`）；② 取回即刷 `last_referenced_at`（GC 唯一依据）；③ 回收只删「无存活引用 + 超 TTL」的孤儿，`invalidated_memory_units.preimage->>'refId'` 也算引用（否则还原会得到取不回原文的占位行）。策略在 `deploy/db/README.md`「外挂原文生命周期」，只读审计 `deploy/db/local/content-refs-audit.sql`；新环境变量 `CONTENT_REFS_TTL_DAYS`（缺省 180）必须同步 `env.example`，否则 `check-parity` 报未声明；单测 `node scripts/run-v123-tests.mjs content-refs.test.js` |

### 2.7 质量评测纪律（v1.35.0，改检索/提示词前必读）

eval 体系在 `scripts/eval/`（黄金集与标注助手）+ `scripts/eval-*.mjs`（运行器，仅开发仓；发布快照不含），基线报告在 评测基线。

| 你要改 | 必须同步 |
|---|---|
| **recall 六通道 / RRF 融合 / 多样性截断 / token 预算截断 / M1 门槛** | 用内部评测运行器（未随发布快照分发）跑 **≥3 次**（见下方方差告警），与 评测基线 同口径报告对比，报告落 评测基线 |
| **看到指标掉点（先做这个，再谈改代码）** | 用 `paired-compare` 逐题对照，算「单题差额 / 题数」是否等于总差距：v1.52.0 实测仅 q16 变化且 `-0.5/17 = -2.94pp` 与总差距分毫对应，定点查库确认真值仍在、基线日后新增同主题记忆把真值挤出 top5 → **活库漂移非回退**。同日三次逐位一致 + 与上轮全 ties 才是「未改变召回集合」的硬证据。**切勿因活库新增就改黄金集真值**（改真值 = 改度量标准，历史可比性断裂） |
| **改 token 预算截断行为** | 三处同改：`post-process.ts`（break + 保底裁剪）、`shared` 的 `RecallTrace`（`clipped`/`skippedByBudget`）、前端 `RecallDebugPage` 展示；另同步 `docs/openapi.json` + 用户手册 + 接入卡（`ACCESS_CARD_SPEC_VERSION`）；跑单测 `reliability-flags.test.js` |
| **改分块/二分提取的并发度** | 只能改并发度，**不能改合并顺序**：结果必须按块序合并（`outcomes[i]` ↔ `chunks[i]`），`factsMap` 首个命中与 `occurredAt` 首个非空时间的语义才能与串行等价；改后跑 `output-bisect.test.js`。限并发原语是 `common/utils/map-limit.ts`，不要再写第二套 |
| **`fn_memory_refresh_embedding` / `fn_memory_embed_query`（嵌入输入文本变化）** | 同上；改完先对 1-2 个代表性库跑小批量回填验证新向量可召回，再全量 |
| **`beidou_reflect_1` 提示词** | 用内部评测运行器（未随发布快照分发）跑判分集，人工四维判分（groundedness/coverage/absence/hedging）与基线对比 |
| **黄金集维护** | 真值口径 = 事实关键词对三网络的 ilike 检索（与召回通道正交）；新增/修改黄金集用 `scripts/eval/build-golden.mjs` 辅助，人工复核后写回 `scripts/eval/golden-queries.json` |

⚠️ **方差根因已定位（v1.37.1）**：旧基线的「运行间非确定性」主因是 **LLM 判重（dedup）默认随 bank 配置开启**而评测只固定了 rerank=false：同参数对照实验 dedup=false 三次运行指标完全一致（recall@5 71.5%），dedup=true 单次即掉到 41.2%（LLM 把互补的真值事实判为重复剔除，且判定随运行摆动）。评测运行器已改双关闭口径（`EVAL_DEDUP=true` 可显式打开对照）。**旧基线（recall-baseline.md，dedup 随 bank=true）与新口径不可直接比数值**；确定性新基准见 `tmp/eval/recall-v137-dedupoff-run1.md`。前后对比仍用 ≥3 次运行均值，且必须同口径。

⚠️ **生产 dedup 已修（v1.37.2）**：吸收对豁免（loadAbsorptionPairs 单点，drop 命中「事实+吸收它的观察」对内任一侧即双侧保留）+ 提示词跨层级互补规则 + temperature 0。dedup=true 三次运行逐位一致 recall@5 68.7%（`tmp/eval/recall-v1372-final-run1.md`），与双关闭基准差 2.8pp。**残余误判来自无 source_ids 引用的语义级归纳（迁移存量观察 source_ids 为空），豁免集无法覆盖，属已知限制**；改 dedup 链路时先跑 `node scripts/run-v123-tests.mjs dedup-absorption.test.js`。

### 2.8 技能卡自动生成（v1.49.0）

| 你要改 | 必须同步 |
|---|---|
| **抽取/归并/修复三个 AI 能力实例** | `server/capabilities/beidou_skill_{extract,classify,repair}_1.json` 是提示词单一事实源；**`paramDescription` 硬上限 500 字符**（超限每次调用 INVALID_INPUT 全失败），长规则写进 `formValue.prompt`；修改后 `pkill -f "npm run dev:server"` 重载才生效（保存成功 ≠ 运行时生效） |
| **repair 能力实例** | 只输出扁平字段（type/action/reason/addAntiPattern/addInvalidators）；曾有嵌套 card 整卡输出导致模型返回空 JSON（completion 0），改为字段级确定性应用 |
| **候选分类器四值不是都实现了** | v1.49.2 前 `supersede` 只有分类器能输出、接受时按普通新建处理（旧卡永不退役，`superseded_by`/`superseded` 事件零写入）——**新增分类器动作时，必须同时实现接受侧的落库语义**（新卡独立 v1、旧卡 archived + superseded_by + version+1 + 事件，η/试验不继承不重置、不刷 lastUsedAt），否则用户在界面上看到「取代」却什么也没取代 |
| **LLM 判定门槛会让分支不可达** | `ignore` 提示词要求「完全等价」→ 实测步骤逐字相同的草稿仍被判 merge（「补充了操作步骤」）。**凡是靠 LLM 才能进入的分支，先用确定性判等/守卫兑底**（本项目惯例：LLM 产物先过 verifier）；判等只看稳定骨架（steps），**不能把每次都会变的措辞（参数/示例）当硬条件**，否则判等永不命中 |
| **supersede 同型不可达但不宜自动兜底** | 探针三次：同 goal 不同做法（旧卡 η=0.15）判 create、步骤一致判 merge，「互斥且更优」永远进不去。与 ignore 同型，但 supersede 会**退役旧卡（破坏性）**，不得用确定性规则自动触发；修法是提示词标定（明确同 goal 互斥时判 supersede 而非 create）需 A/B 待拍板。验证分类器行为用 `/api/capability/beidou_skill_classify_1` 探针（body 用 action/params，输入格式照 classify 拼装：draft.name/trigger/steps + existing.id/name/guide/eta/status） |
| **日预算会默默拦下整个验证** | `SKILL_AUTOGEN_DAILY_EXTRACT` 默认 20，测多轮后扫描在聚簇后直接返回（日志 `日预算用尽 used=20 limit=20`），表现为 `candidates=0` 且无任何落库——排查判定逻辑前先看这条日志，临时调高上限需重启生效 |
| **改实例输出结构时** | **服务侧拼装的输入尾部指令必须与实例 jsonStructure 逐字一致**。v1.49.1 空输出真因：实例已改扁平但 `buildRepairInput` 仍写「只输出 JSON：{...,card}」，契约冲突 → 模型返空串（~100ms，completion 0）。改实例后必须 grep 服务侧输入拼装同步；诊断时用 `/api/capability/<id>` 探针跑**服务真实输入**对照，先排除内容/身份因素再怀疑平台 |
| **相似旧卡预筛 findSimilarCards** | 卡名 trigram 对**中文异名同义几乎为 0**（实测「拦截日志排障」vs「拦截规则排障与生效验证」=0.062，阈值 0.4）→ 分类器看不到旧卡，merge/supersede/ignore 分支全不可达。已补嵌入余弦兜底（同 GOAL_COSINE=0.55，最多探 20 张）；改阈值前先算真实卡名对分数 |
| **本地验证 openapi 写入 / 黄金集评测** | 本地入口不经网关，**API Key 不生效**（user_id=null → RLS 拒写 500，手写 curl 同样）；自测用 `api_request`，脚本用 `EVAL_WEBUSER`（urlencode 的 `{user_id,app_id,env}` JSON，snake_case），生产用 `EVAL_AGENT_KEY`。黄金集 `expect=create` 隐含空库假设，**同库连跑多组互相污染**（已有同类卡时正确判 merge 却计 MISS），每组用独立新库 |
| **聚簇逻辑/阈值** | 向量余弦 `GOAL_COSINE`（实测同义 0.637 / 跨域 0.436，取 0.55）+ 词法 Jaccard 0.35 兜底；改阈值后用内部评测脚本（未随发布快照分发）跑黄金集（需真实调用方 API Key，无凭证请求会被 RLS 正确拒绝） |
| **verifier 守卫** | 分词必须 CJK 二元组（中文整句 token 永不命中证据）；名称合法性用 `\p{L}\p{N}`，**`\W` 会把中文判成纯符号**；改后跑 `node scripts/run-v123-tests.mjs skill-signal.test.js` |
| **自动生成开关/参数** | `SKILL_AUTOGEN_*` 全在 `skill-auto/skill-autogen.config.ts` 单点；**`mode=off` 必须零行为**（回滚承诺），任何新分支先过 mode 判定 |
| **写入自动卡** | 唯一入口 `writeSkillCard`（不写第二套 INSERT）；新卡强制 `status=candidate`，`η` 由 `seedEtaOf(support,gain)` 推导，不得让生成器自评置信度 |
| **repair 写回** | 两段式（LLM 事务外）+ FOR UPDATE 乐观校验 + 前像 `reason=repair`；**η/试验/status/lastUsedAt 一律不动** |

⚠️ **运行纪律（v1.37.0 踩过）**：评测运行期间**不要写任何项目文件**——md/ts 编辑都会触发 devServer 整体重启，进行中的长请求（reflect 单题 10-60s）被切断返回 502 空体；单题探针通过不代表全量可过（全量耗时跨越编辑窗口）。先改完所有文件再跑评测，或评测期间只读不写。

⚠️ **负例口径**：eval 固定 `rerank=false`，此时 M1 门槛不产生 lowRelevance 标记，负例必然 0 通过——这是现状语义不是评测 bug；负例指标只在引入 absence 机制或开启重排后才有判别力。

### 2.9 平台适配层与双版本（v1.54.0）

| 你要改 | 必须同步 |
|---|---|
| **新增一个依赖平台的能力** | ① 在 `server/platform/` 建端口（接口 + token）② 写托管适配与自部署适配（`platform/adapters/local/`）③ 托管根 `app.module.ts` 与自部署根 `app.local.module.ts` 各自注册 ④ 业务代码只 import 端口。**禁止业务文件直接 import 平台私有包** |
| **改登录/自动化装饰器** | 元数据键与值形状必须与平台一致：`authnpaas:needLogin`、`automation:controller`、`automation:action`。改键名 = 托管版守卫与发现服务静默失效（不会报错） |
| **改前端平台 import** | 只改到门面 `@client/src/platform/*`；门面实现切换靠 alias，**三处必须同步**：`vite.config.selfhost.ts`、`tsconfig.selfhost.client.json`、`scripts/selfhost/check-portability.mjs`。漏任一处表现为「构建过了但运行时缺能力/样式」 |
| **动 `client/src/index.tsx` / `server/main.ts` / `client/index.html` / `view.controller.ts`** | 禁止。它们是平台保护文件；自部署形态用平行入口（`main.local.ts` / `app.local.module.ts`）与构建期 alias 接管。确实要改时先确认托管版仍可用 |
| **新增 MCP 工具** | 只在 `server/mcp/tools/` 下加并注册到 `mcp-feature.module.ts`（托管专属）。自部署根不引入该模块，因此工具在自部署下不会加载 |
| **改自部署数据库连接** | 只改 `local-database.module.ts`；token 名 `DRIZZLE_DATABASE` 必须保持与平台一致，否则托管版注入找不到 provider |
| **改自部署调度** | 触发器发现读的是同一批 `automation:*` 元数据（DiscoveryService + Reflector）。新增触发器时在 `local-scheduler.service.ts` 的驱动表里登记轮询/cron，否则自部署下该任务永不执行 |
| **在业务模块里引托管适配（v1.55.0 硬约束）** | **禁止** `memory` / `memory-console` 等业务模块 import 托管适配目录——本地版导出包会剔除这些目录，包内会直接报「无法解析的模块」。需要平台实现时由平台入口（`app.module.ts`）向业务注册，参照 `platform/notifier-registry.ts` 的工厂注册模式。**v1.57.3 起反方向也禁**：共享层不得 import 自部署模块，见 §2.10 |
| **改前端门面或新增前端能力（v1.55.0）** | 默认实现写到 `client/src/platform/local/*`（仅公开依赖），平台增强写到托管适配（不在本仓库内）。**别名表只改 `scripts/platform-aliases.mjs` 一处** |
| **改本地版 AppContainer 签名** | 必须保留 `defaultTheme` / `enableAuth` / `disableToaster`（接受可忽略）：`client/src/index.tsx` 是保护文件，会传 `defaultTheme`，去掉即 TS2322 |
| **导出本地版包前** | `node scripts/selfhost/make-local-package.mjs` → `node scripts/selfhost/pack-local.mjs` → 进 `tmp/selfhost/package` 跑 `node scripts/selfhost/check-portability.mjs`。**包内校验必须通过**（它会抓出业务模块反向依赖托管适配、别名表漂移这类包内才会暴露的问题） |
| **改 tsconfig.selfhost.*.json** | **禁止 extends 平台预设**（不依赖外部预设包）；编译选项已内联。保护文件的平台直连点靠 `paths` 映射到 `platform/local/*`，新增直连点要同步补 `paths` |
| **交付自部署版本前** | `node scripts/selfhost/check-portability.mjs`（可移植性校验通过）→ `node scripts/selfhost/build.mjs` → 冒烟：`PLATFORM_RUNTIME=local DATABASE_URL=... node dist/server/main.local.js`，验 GET banks 200 + POST 无 CSRF 403 |
| **改 `deploy/docker/Dockerfile*` 或增减导出包文件（v1.56.0）** | 包内容清单只改 `scripts/selfhost/package-contents.mjs` 一处；`check-portability` 会断言两个 Dockerfile 的每条 COPY 源「仓库存在 + 在导出包清单内 + 已打包时包内存在」。**客户机镜像一律走 `Dockerfile.local`（导出包根为上下文）**，仓内 `Dockerfile` 仍依赖私有源 |
| **改自部署登录/口令（v1.56.0）** | `passwordHash`（bcrypt / `scrypt$salt$digest`）优先于明文；示例口令（`change-me` 类）与不认识的哈希格式启动即拒；登录限流在 `local-login-throttle.ts`（IP+账号 5 次/分钟 → 30 分钟 429，日志不记口令）；**会话吊销只有 `SESSION_EPOCH` 一条路**，改签名载荷时要同步 epoch 校验 |
| **改 openapi Key 配置（v1.56.0）** | 解析只在启动期（`assertOpenApiKeys`），运行期守卫读 `loadKeyBindings()` 缓存；**具体绑定在解析不出路径 agentId 时必须拒绝**（否则任何 Key 都能走不带 agentId 的路径）；匹配循环不能提前 `return null`（同一 Key 可绑多智能体） |
| **新增 API 路由或改前缀（v1.56.0）** | `/api`、`/openapi` 未匹配路径由 `LocalApiPrefixGuard` 转 404 JSON（不改 `view.controller.ts`）。新增守卫时注意：它必须排在鉴权守卫之前，且只在命中 `ViewController` 时生效 |

### 2.10 形态归属与共享层边界（v1.57.3）

托管（`main.ts` + hosted provider）与自部署（`main.local.ts` + openai-compat）**共用** `server/modules/**`、`shared/**`、`client/src/api/**`。共享层修的东西自动两边生效；但共享层里**新增自部署假设**不会当场报错，只会让线上每轮迭代都要先问「这行在托管下会怎样」。

三条纪律（改任何共享文件前先看一眼）：

1. **共享文件只允许「配置驱动 + 默认关闭」的钩子，且集中在单一模块**（port / facade / registry）。**禁止 import 自部署目录**：`platform/adapters/local/*`、`ann-shadow.*`、`setup/*` —— `check-portability` 已加**反向断言**（`checkSharedLayerLocalImports`），命中即失败。
2. **唯一白名单是 `ann-shadow.config`**（纯配置读取）：导入方文件头必须写「托管分支永不激活」，否则断言失败。注释不是形式主义，它是下一个人判断「要不要一起改」的唯一依据。
3. **每个改动在版本说明里标注形态归属** `hosted` / `local` / `shared` 并写默认值。**默认值就是托管行为的保证**：`LLM_TIMEOUT_PROFILE` 缺省 `legacy`、`EMBED_ANN_SHADOW` 缺省 `off`、`setup` 相关缺省不挂载。

**每轮线上迭代的验收加一条自部署 e2e 冒烟**：出包 → 建镜像 → 空卷起栈 → 登录 / 建库 / retain / recall → 体检全绿（脚本待接 `scripts/selfhost/e2e-smoke.sh`）。

典型反例（已修）：`memory.module.ts` 曾直接 `new LocalNotifier()`，共享业务模块 import 自部署适配目录。正确做法是注册表——`app.local.module.ts` 调 `registerLocalNotifierFactory`，共享层只在两边都未注册时降级到端口自带的 `LogOnlyNotifier`。

第二个反例（v1.57.4 收口）：`recall/channel-vector.ts` 曾在共享核心召回路径里直接读 `ann-shadow.config` 并 `config.active` 分流。现分派收在 `recall/vector-query-strategy.ts`（`VectorQueryPlan` + `decideVectorQuery` + `selectVectorQuery`），`channel-vector.ts` 只按 plan 执行。**改召回时不要直接把分支写回去**——`vector-query-strategy.test.ts` 有结构断言拦。（本次收口行为等价：A/B 同分钟跑评测，recall@5 / MRR / nDCG@10 逐位一致）

---

### 2.11 部署体检与修复（v1.58.0 后端 / v1.59.0 页面与契约，归属 `local`）

**只在自部署形态存在**：模块在 `server/platform/adapters/local/setup/`，只被 `app.local.module.ts` 注册、排在 `ViewModule` 之前；托管根不引入 → 托管线上 `/api/setup/*` 一律 404。页面据此显示「托管形态无此功能」，这是**形态判定不是错误**。

#### 入口与鉴权

| 项 | 值 |
|---|---|
| 页面 | `/setup`（导航项靠构建期 `__SELFHOST__` 注入，托管构建不显示） |
| 体检 | `GET /api/setup/health`（13 组，全链路只读） |
| 修复 | `POST /api/setup/fix` body `{action, confirm?}` → 返回任务态 |
| 任务态 | `GET /api/setup/fix/:jobId`、`GET /api/setup/fix?limit=`（默认 10，上限 20） |

鉴权看 `decideSetupWrite`（纯函数，单测覆盖）：

1. **配了 `CONSOLE_USERS`** → 必须是登录会话（未登录 401）。
2. **未配 `CONSOLE_USERS`** → 要求 `X-Setup-Confirm: <action>` 头，且服务端打 WARN（免登录模式仅靠此头把关）。
3. **破坏性动作**（`rebuild-ann-columns` / `reindex-ann-invalid`）另需 body `confirm === action`，否则 400 `confirm_required`。
4. `SETUP_TOKEN` **可选，默认空**（空 = 不校验）；配置后该头必须匹配，否则 401。
5. 读接口（`health`）由既有 `LocalReadAuthGuard` 把关：配了账号就要登录，未配置则放行。

#### 八个修复动作（`SETUP_FIX_ACTIONS`；要求文档里写「七个」，以代码为准是八个）

| 动作 | 风险 | 耗时 | 备注 |
|---|---|---|---|
| `create-ann-index` | 低（不阻塞读写） | 分钟级 | `CREATE INDEX CONCURRENTLY`，**在事务外独立连接执行** |
| `create-ann-index-fast` | 中（**锁写**） | 秒级 | 非并发建索引，需维护窗口；`maintenance_work_mem` 用 `SET LOCAL` 限在事务内 |
| `reindex-ann-invalid` | **破坏性**（需 confirm） | 分钟级 | `REINDEX INDEX CONCURRENTLY`，只处理 `indisvalid=false` 的影子索引 |
| `replay-plan-settings` | 低 | 毫秒级 | `ALTER DATABASE SET random_page_cost / effective_cache_size`，只对新连接生效 |
| `backfill-ann-columns` | 低 | 分钟级 | 每批 2000 行独立提交，避免长事务与 WAL 膨胀 |
| `rebuild-ann-columns` | **破坏性**（需 confirm，锁写） | 分钟级 | 只补建**缺失**的影子列与触发器；列存在但类型不符**只报错不 DROP** |
| `backfill-embeddings` | 低 | 分钟级 | 空向量按批补齐（自部署走应用侧 Provider） |
| `rebuild-triggers` | 中（锁写） | 秒级 | 重建 `tg_*_embedding` 三条触发器，幂等不动数据 |

#### 只读边界（体检）

体检全部是 catalog / `count` / `EXPLAIN` 查询：

- **不跑 `ANALYZE` / `VACUUM`**（会改统计信息，属写操作）；`ANALYZE` 只出现在建索引动作末尾。
- `ann-plan` 用 `EXPLAIN ANALYZE`，但必须在 `db.transaction` 内 `SET LOCAL statement_timeout`（`SETUP_EXPLAIN_TIMEOUT_MS` 缺省 5000）；捕获 `57014` 降级为纯 `EXPLAIN` 并标 `warn`（**不得标 fail**）。
- `world_facts` 行数 < `ANN_PLAN_MIN_ROWS`(1000) 时不跑 EXPLAIN，返回 `ok` + `plan-not-applicable`——**新部署必须能全绿**。
- 前置未就绪时后续组报 `unknown` + 「已跳过」，**不得谎报 ok**（`collectAnnShadowHealth()` 的 `checked` 标记就是为此）。

#### TLS 与 Cookie 组（`tls-cookie`，v1.78.4）

判定「这次请求的协议」vs `COOKIE_SECURE`：https 未开 Secure → `warn`；**开了 Secure 但请求是 http → `fail`**
（浏览器拒收 Secure cookie：登录 200、随后全 401、服务端日志无错，是本项目上线期最贵的一类误判）；
http + 未开 Secure + 带着 `X-Forwarded-For` 却缺 `X-Forwarded-Proto` → `warn`。请求事实由控制器
抽成 `SetupRequestFacts` 传入，修复任务的 before/after 快照没有请求 → 该组 `unknown`（不谎报 ok）。
**有意不给 `fixAction`**：改 `COOKIE_SECURE` 要重启，且「该开该关」取决于是不是真上 TLS，只给处置步骤。
反代 / 证书 / SSE / body 上限的完整做法见 `deploy/docker/README.md`「HTTPS / 反向代理」。

#### 前端交互纪律（v1.59.0）

- 轮询间隔 **2.5s**，只按 `phase` 停；**不得按时长停**（2 万行库建索引实测 9 分钟）。请求超时显式给足（体检 120s / 发起修复 60s / 轮询 60s），不用 axios 默认。
- **409 `fix_in_progress` 不是错误**：body 带 `jobId`，页面直接接管该任务的轮询并在页面顶部提示，不弹红 toast。
- **破坏性动作必须手打动作名**才能提交（提交值即 `confirm`），只点「确认」不够。
- 任务结束自动 `invalidateQueries(['setup','health'])` 重取体检，并用 `before/after` 差异高亮变化组；「重新体检」按钮必须真发请求（清高亮 + `refetch()`），不能用缓存。
- 失败展示必须含 `code / message / jobId` 三样（错误体是 `{error:{code,message,details}}`，业务码藏在 `details` 的 JSON 里——只读 `error.code` 只能拿到 `CONFLICT`）。
- 页面**不得显示任何密钥原文**：`SETUP_TOKEN` 只显示「已配置/未配置」。

#### 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `SETUP_TOKEN` | 空（不校验） | 设了就必须带 `X-Setup-Token` |
| `SETUP_EXPLAIN_TIMEOUT_MS` | 5000 | `ann-plan` 的 `SET LOCAL statement_timeout` |
| `SETUP_FIX_JOB_TTL_MS` | 1800000（30 分钟） | 任务态可见窗口，**从终态时刻算**；`running` 永不被清 |
| `SETUP_FIX_MAX_JOBS` | 20 | 超出裁最旧，`running` 不参与裁剪 |
| `SETUP_FIX_BATCH_SIZE` | 2000 | 回填批大小（每批独立提交） |
| `SETUP_FIX_MAX_BATCHES` | 50 | 单次动作最多批数 |
| `SETUP_MODEL_PROBE_TIMEOUT_MS` | 见 `setup-model-probe.ts` | 模型真实探测超时（缺省 30s；传输层 axios、失败重试 1 次；5 分钟缓存 + 单飞） |

**并发闸门**：`start()` 必须在**第一个 `await` 之前**用同步 `store.claim(job)` 占位（v1.58.1），否则并发请求会拿到多个 jobId 同时跑（实测 4 并发全 201）。结构断言在 `server/tests/setup-fix.test.ts`，回归直接红。

**改这一块的连带**：新增动作要在 `SETUP_FIX_ACTIONS` + `SETUP_ACTION_META`（`label/description/destructive/writeLocking/relatedChecks/longRunning`）+ `setup-fix.actions.ts` 三处同时登记；`relatedChecks` 决定修完自动复检哪几组，漏填会让 `after` 空转。

### 2.12 安装向导落盘与三态机（v1.60.0，归属 `local`）

配置三层，后者覆盖前者：compose `environment:`（只放 `DATABASE_URL`/`SERVER_PORT`/`PLATFORM_RUNTIME`/`AI_PROVIDER`/`TZ`）< `deploy/docker/.env`（app 服务 `env_file` 注入）< `deploy/docker/config/runtime.env`（`main.local.ts` 第一行 `loadRuntimeEnv()` 白名单写入 `process.env`）。

- **不要往 `environment:` 加用户可配键**：compose 的 `environment` 优先级高于 `env_file`，加回去就把 `.env` 与向导值一起盖掉（v1.59.0 及以前的老问题）。
- **不要用 shell `source` 读 `.env` / `runtime.env`**：`CONSOLE_USERS` 的 `$2b$12$...` 会被展开毁掉，只走 `runtime-env.ts` 的 `parseRuntimeEnv()`。
- 白名单 `RUNTIME_ENV_KEYS` 之外的键忽略并告警；`LLM_EMBED_DIMS` / `EMBED_ANN_SHADOW` 永远只在 `.env`（db initdb 的输入，只改应用侧会造成列与应用维度不一致）。
- 写文件必须原子（`.tmp` + `rename`）+ 0600；`mergeRuntimeEnv()` 只合并文件既有值，不把 compose 注入值固化进文件。

三态（v1.60.1 修过 P0，改这里先看 `server/tests/setup-state.test.ts` 的 12 条判定用例）：`initialized` 满足任一 —— ① `setup-state.json=initialized` ② `runtime.env` 四键齐全 ③ `CONSOLE_USERS` 能解析出账号（**存量部署最强信号**）④ `banks` 有行；`configuring` = 残留 marker，或 `runtime.env` 有向导键但不完整；其余 `uninitialized`；DB 不可达按 `initialized`。两条禁令：**`LLM_*` 永不算信号**（`env.example` 自带示例值）；**`banks` 为空不构成 `uninitialized`**（空库合法终态，客户清库不得弹回向导）。完整 `runtime.env` 优先于残留 `configuring` marker。状态读写单点 `setup-state.ts`：请求路径（`LocalNotInitializedGuard`）用 `cachedSetupState()`（TTL 2 秒，未定稿默认 `initialized`，绝不误 503）；启动与 `GET /api/setup/status` 用 `await resolveSetupState(probe)` 拿实时值，探针在 `setup-bank-probe.ts`。

未初始化最小启动面（`main.local.ts`）：加载 runtime.env → `ensureSessionSecret()`（缺失自动生成并落盘，重启不换密钥）→ 状态判定 → `state !== initialized` 时跳过 `assertEmbeddingDims` / `assertAnnShadow` 并打印一次性 `SETUP_URL_TOKEN`。业务接口由 `LocalNotInitializedGuard` 统一 503 `not_initialized`，白名单 `/api/setup/`、`/api/auth/`、`/api/health`（`/openapi/*` 不放行）。

**改动连带**：

- 新增可配变量 → `env.example` + `RUNTIME_ENV_KEYS`（若允许向导写）+ 代码兜底三处同步；只加 `environment:` 而不加 `env_file` 是无效改动（历史上 4 个幽灵变量就是这么来的）。
- 改 `setup-state.json` schema → 同步 `shared/setup-status.ts` 与向导页；**不要**给它加「可自动重置」逻辑（存在即视为已初始化）。
- 回退：`deploy/docker/docker-compose.legacy.yml` + 删除 `config/runtime.env` / `config/setup-state.json`。

### 2.13 安装向导后端（v1.61.0，轮 2/4，归属 `local`）

向导端点都在 `/api/setup/wizard/`（托管根不注册 `SetupModule` → 404）：

| 端点 | 作用 | 写盘 |
|---|---|---|
| `POST probe-model` | 用**请求体里的**配置探 chat 与 embed（可拆分两组服务；不写 env、不进缓存、不进单飞） | 否 |
| `POST list-models` | 服务端代理 `GET {baseUrl}/models`，返回可搜索模型名；不实现 `/models` 时给「手动填写」提示 | 否 |
| `POST probe-embedding` | 选中嵌入模型后只调一次 `/embeddings`，返回推荐维度 | 否 |
| `POST validate` | 静态校验 + 维度对照，返回 issues 与处置文案 | 否 |
| `POST apply` | 白名单写 runtime.env → 回读校验 → `setup-state.json=initialized` → 删 token | 是 |

**鉴权是 URL token 而不是会话**：请求头 `X-Setup-Token`（`SETUP_URL_TOKEN`，或首启落盘的容器内 `/app/config/setup-token`）。宿主机不能直读该文件（0600，Permission denied 属预期，不要放宽权限），用 `docker exec <app容器名> cat /app/config/setup-token` 取回。`decideWizardAccess()` 顺序（v1.62.0 调整）：**`initialized` → 409（不要求 token）**；`SETUP_WIZARD=off` → 403；锁定 → 429；无可用 token → 503；缺/错 header → 401。初始化判定走 `effectiveSetupState()`（绕过 2 秒缓存），保证 apply 成功后立刻重复提交拿到 409 而不是 401。失败按来源 IP 计数，**第 6 次起锁 30 分钟**（`SETUP_WIZARD_MAX_ATTEMPTS` / `SETUP_WIZARD_LOCK_MS`），内存实现、重启清零。

**`/api/setup/wizard/` 在 `LocalCsrfMiddleware` 里豁免**：鉴权不依赖 cookie，CSRF 的威胁模型不成立；不豁免则 `curl -H "X-Setup-Token: …"` 会被 403 挡住，自动化部署无从谈起。

**`apply` 六条铁律**：

1. 请求体出现 `LLM_EMBED_DIMS` / `EMBED_ANN_SHADOW` → 400 `denied_key`（维度只能改 `.env` 后重建或迁移）；
2. 没传 `modelDims` 就自己探一次，探不通直接 400 `model_unreachable` —— **不能因为调用方漏传就跳过维度闸门**；
3. 写盘后必须逐键回读比对，不一致 500 `write_verify_failed`；
4. 写盘顺序 `runtime.env` → 回读 → `setup-state.json` → 删 token（中途崩仍可恢复）；
5. 重复 apply（含并发第二发）409 `already_initialized`：守卫用 `effectiveSetupState()`（读状态文件，绕过 2 秒缓存）定稿，apply 内另有双重检查；
6. 成功后 `loadRuntimeEnv()` 立即把新值灌进当前进程，但仍回 `restartRequired: true`（重启才让 db 侧与进程环境完全一致）；
7. **示例口令必须在落盘前拦**（v1.91.0）：`CONSOLE_USERS` 里出现 `password` / `admin123` 这类值时 `validate` 就出 `sample_password` error，apply 紧贴写盘处再扫一道；黑名单只有一份（`shared/sample-secret.ts` 的 `isSampleSecret` / `samplePasswordNamesOf`），启动期 `assertConsoleUsers` 也读它。放行一次就等于「保存成功 → token 销毁 → 重启起不来 → 回不到向导」的死局。

**apply 之后自动重启（v1.91.0）**：`apply` 落盘成功后调 `setup/auto-restart.ts` 的 `scheduleAutoRestart()`，延迟 `AUTO_RESTART_DELAY_MS`（1500ms，留给响应落地）后 `process.exit(0)`，由 compose 的 `app: restart: unless-stopped` 拉起新进程。开关 `SETUP_AUTO_RESTART`：显式值优先；未配置时容器内（看 `/.dockerenv`）on、裸进程 off（没有重启策略，退出了就真起不来，交给页面提示手工重启）。`node --test` 下一律 off（不拦住的话 apply 用例会杀掉测试运行器），单测因此在 `server/tests/setup-auto-restart.test.ts` 里用注入的 `exit` 断言「会不会退、退几次」。

**维度分流**（`setup-wizard.validate.ts` 纯函数）：`dbDims !== modelDims` 必错；`banksCount > 0 → migrate`（只给迁移步骤，**绝不提 `down -v`**）；`banksCount === 0 → rebuild-volume`；`banksCount === null`（统计失败）→ 仍按 rebuild 但文案要求先查 count 再决定（不猜）。

**响应永不含密钥**：`probe` 只回 `keyHint.masked`（前 3 + 后 4）；`apply` 只回 `savedKeys` / `configRev` / `restartHint` / `autoRestart` / `restartDelayMs`。

**改这一块的连带**：契约在 `shared/setup-wizard.ts`（轮 3 前端向导页与后端同源）；库事实单点 `readSetupDbFacts()`（状态接口与向导共用，别再各写一份 SQL）；单测 `server/tests/setup-wizard.test.ts`（覆盖守卫/限流/分流/落盘/脱敏/默认超时/初始化优先 409）。

### 2.19 v1.93.0 控制台缺口接口（改这些必看联动）

| 你改了什么 | 还必须改 |
|---|---|
| 新增/调整 `api_keys` 签发规则 | `server/modules/memory/api-key.shared.ts`（哈希单点，控制台与鉴权共用）、`LocalOpenApiKeyGuard`（库内凭证通道）、`api_keys` 的 anon UPDATE 策略（刷新 last_used_at） |
| 新增通道调用埋点 | `server/modules/memory/api-call-log.shared.ts`（写入单点）、`api_call_logs` 的 anon INSERT 策略，否则匿名通道的记录会被 RLS 静默丢掉 |
| 改任务中心四类语义 | `operations.service.ts` 的 `cancellable`/`retryable` 与 `cancel`/`retry` 的 409 条件、`shared/api.interface.ts` 的 `OperationTask`、两个前端任务页 |
| 改危险动作 | `bank-snapshot.service.ts`（**先落快照再删**）、`bank-cascade.shared.ts`（删除清单单一事实源）、`bank_snapshots` 刻意无外键 |
| 改嵌入配置 | `bank-embedding.service.ts` 的 `modelEditable`/`dimsReason` 文案与 `banks.embed_model`；维度永远不在线改 |
| 新增/改这些表 | 托管库 DDL + `gen:db-schema` + `deploy/db/migrations/002-console-gaps.sql`（基线 SQL 待重新导出） |

## 2.14 安装向导前端（v1.62.0，轮 3/4，归属 `local`）

**路由分流**：`/setup` 由 `pages/setup/SetupEntryPage.tsx` 按 `GET /api/setup/status` 三态分流——未初始化/配置中渲染向导（**不套 Layout**，避免领头去拉 `/api/memory/banks` 撞 503）；已初始化 `navigate('/setup/health')` 进部署体检；托管形态（`/api/setup/status` 404 或回 HTML）直接渲染体检页，由它说明「托管形态无此功能」。`SetupEntryPage` 在 Layout 之外，体检页在 Layout 内的 `setup/health`。

**token 流转**：`?t=` → `sessionStorage`（键 `beidou.setup-wizard.token`）→ 立刻从地址栏删除 → 后续请求只走 `X-Setup-Token` 头。页面任何位置都不渲染 token 或 apiKey 原文；apiKey 只展示服务端回传的掩码。`api/setup-wizard/index.ts` 是唯一出口，所有请求带显式超时（探测 60s / apply 180s）。

**六个步骤**：环境（默认一组 baseUrl + apiKey；关闭「与对话模型使用同一服务」后展开对话/嵌入两组；**key 可留空**＝无鉴权调用，适配自部署 vLLM/Ollama，校验只 warn 不拦截；留空且有已保存值时沿用）→ 模型（**进入本步自动检测一次 `/models`**，也可手输或重新检测后搜索选择；选中嵌入模型自动探推荐维度；维度与库列不一致时第 2 步提前提示）→ 维度（与库列对照 + 分流文案）→ 账号（用户名/密码/确认密码表单，至少 1 个；高级 JSON 双向同步）→ 可选项（**只读说明**：维度/影子列只能改 `.env`、webhook/OpenAPI Key 可稍后手改 runtime.env）→ 确认（摘要 + 勾选 + apply）。表单是**一份 react-hook-form + zod**（`pages/setup/wizard/SetupWizardPage.tsx`），每步 `trigger` 对应字段；只有最后一步的 submit 真正写盘。

**探测提示**：`probe-model` 真实调用 chat 与 embedding（并行）；拆分服务时分别使用 `LLM_EMBED_BASE_URL` / `LLM_EMBED_API_KEY`。`list-models` 只做服务端代理，`probe-embedding` 只探嵌入维度。失败按 `errorKind` 分流：`timeout` 提示「首次调用可能较慢，可直接重试」、`connect` 提示查地址/网络/证书、`http`/`shape`/`config` 各自文案；默认超时 **30s**、传输失败（无 HTTP 响应）**自动重试 1 次**（`SETUP_MODEL_PROBE_TIMEOUT_MS` 可覆盖）。**传输层必须是 axios**：客户网关（`https://aiplus.example-airline.com.cn:8443/v1`）上 node 全局 `fetch` 会挂死（20s 仍 TimeoutError），axios 同一端点冷启动 10–14s 正常；`/models` 的 GET 同源。改配置后旧结果标为「已过期」，必须重测才能进入维度步。

**维度分流**：进入第 3 步与从该步前进时都调 `validate`，服务端 `dimsGuidanceTextOf()` 单点出文案；`rebuild-volume` 且 `banksCount === 0` 才渲染可复制的 `down -v` 命令，`migrate`（库里有数据）**只展示迁移说明、绝不出现 down -v**，`banksCount === null` 不给命令、要求先确认。`hasBanks` 在 `initialized` 后是 `null`（不适用），**前端不得当布尔用**，需要「库里有没有数据」一律看 `WizardDbFacts.banksCount` 的 `null` 分支。

**登录页是真实路由（v1.92.0）**：`/login`（`pages/login/LoginPage.tsx`，不在 `ShellFrame` 内，避免未登录时拉业务接口）负责会话判定与表单；`platform/local/auth-gate.tsx` 只做「判会话 + 未登录时 `Navigate` 到 `/login?next=<来源页>`」，**登录 UI 不再内嵌在门禁里**（内嵌表单给不了地址，向导重启后无法 `replace` 到登录页）。门禁在 `location.pathname` 变化时重判会话，否则登录成功后会被旧状态弹回登录页；`/login` 自身不吃门禁的会话检查（登录页自己判，避免双骨架）。`GET /api/auth/me` 拿不到结论（托管无该端点、重启窗口内服务未起）时一律放行，不能把用户锁在一个打不开的表单上。

**落盘后（v1.91.0 / v1.92.0）**：`WizardDonePanel` 是三态——`正在自动重启…` → `已自动重启生效`（检测到 `loadedRev === configRev` **且连续命中两次**后 1.2s 带用户离开）→ 兜底命令（`autoRestart=false` 或 60s 未等到就露出 `docker compose restart app` + `重新载入页面` + 「重启后可手动打开 /login」）。**落点必须整页导航（v1.92.1，所有者 18103 实测）**：`hardNavigate()` = `window.location.replace(resolveAppUrl(path))`，不能用 React Router `navigate` —— SPA 跳转会在刚重启的窗口里才去拉 `LoginPage-*.js`，失败被浏览器缓存后只能人工刷新（实测看到一个「Failed to fetch dynamically imported module」错误页）；`use-setup-restart-probe` 的 `CONFIRMATIONS_REQUIRED = 2` 保证跳转时端口已稳定应答。**重启生效后不再直进控制台**（v1.92.0）：先打一次 `GET /api/auth/me`——会话有效→ `replace('/')`；否则 `replace` 到 `loginHref({ setupDone: true, next: '/', carrySearch })`，即 `/login?setup=done&next=%2F`，登录页显示「初始化已完成，请用你在向导第 4 步设置的账号密码登录」。**不得自动替用户登录**（口令会因此进 URL 或 storage），也不得把安装 token 带进登录地址（`utils/login-target.ts` 的 `loginHref` 会剔除 `t`/`token`/`intro` 等保留参数）。轮询在 `use-setup-restart-probe.ts`：1s 一次、总时长 60s，**重启窗口内的连接失败必须静默重试**（进程已退出时请求必然失败，弹错就是噪声）；判据只能是 `loadedRev === configRev && loadedRev !== ''`，不要用 `state === 'initialized'`（apply 当场就是 initialized）。重复 apply 由服务端 409 `already_initialized` 拦截，前端转成「已完成初始化」卡片并引导去体检。

**鉴权连带**：`LocalReadAuthGuard` 对 `/api/setup/wizard/` 放行——向导自带 URL token 鉴权，存量部署已配账号时不能被登录墙先挡成 401；`/api/setup/health` 仍按登录态。

**沙箱限制**：托管形态不注册 `SetupModule`，开发态只能验到「托管形态无此功能」；真实向导流程（解锁 → 探测 → apply → 重启后 initialized）必须在自部署容器里验收。

### 2.15 向导轮 4 收口：维度口径 / 勾选框无障碍 / 门禁向导段（v1.63.0，归属 `local`）

**维度展示只有一个口径**：`shared/setup-wizard.ts` 的 `resolveDisplayDims()`，优先级 `validate` 结果 > **本次探测（未过期）** > `GET /api/setup/status` 的已保存配置。v1.62.0 第 5 步（可选项）直接读 `status.dims.model`，所以第 2 步刚探测成功、第 5 步仍显示「未探测」——**任何新页面/新步骤要展示维度都必须走这个函数**，不要再各自读 `status.dims`。探测过期（配置改过）时退回「已保存配置」并标注来源，绝不把过期值当本次探测；两侧都没有才是真的「未探测」。单测在 `server/tests/setup-wizard.test.ts`（本次探测/过期回退/无保存/校验优先四条）。

**确认勾选框的 DOM 契约**（改写前先读 Radix 源码，别按直觉改）：`@radix-ui/react-checkbox` 的 Root 渲染 `<button type="button" role="checkbox" aria-checked=…>`，**传进去的 `id` 落在这个 button 上**；另有一个 `aria-hidden="true"` + `tabIndex=-1` + `pointerEvents:none` 的原生 `<input>` 只负责表单提交。由此四条：

- 可访问名必须显式给（`aria-labelledby` 指向文案 id）——`<Label htmlFor>` 指向 button **不算关联**，读屏与 `getByRole('checkbox', { name })` 都拿不到名字；
- Space 由原生 button 语义触发 `click`（Radix 只拦 Enter），不需要自己写 keydown；
- `aria-checked` 与提交按钮的 `disabled` 必须从**同一个** state 派生，否则会出现「勾了仍不可提交」或反之；
- 自动化 / E2E 必须点 `role=checkbox`（或按可访问名），点那个隐藏原生 input **无效是设计行为**。

**两条分流文案的验证口径**：文案由服务端 `dimsGuidanceTextOf()` 单点生成，单测断言 `rebuild-volume` 含 `down -v`、`migrate` 含 `ALTER COLUMN` 且**不含** `down -v`，两者文案互异；页面只负责「`rebuild-volume` 且 `banksCount===0` 才渲染可复制命令」。浏览器侧复验只能在客户栈做（清单：空库换维度 → 出现命令；有库换维度 → 只出现迁移说明且无 `down -v`；`banksCount===null` → 不给命令）。

**门禁向导段**（`scripts/selfhost/e2e-smoke.sh` 第 6/8 段，`SKIP_WIZARD=1` 可跳过）：向导只对「未初始化」部署可见，所以脚本起**第二套空卷栈**——独立 `-p` project / 端口 / host `config` 目录，`.env` 里刻意不含 `CONSOLE_USERS` 与 `LLM_*`（否则状态直接算 initialized）。模型端点是脚本自带的 **sidecar stub 容器**（chat/embeddings 按 `$EMBED_DIMS` 返回，`/models` 故意 404）：**不能把 stub 跑在 app 容器里**，它会被 `restart app` 杀掉，重启后的启动自检与体检模型组立刻变红。流程：取容器内 token → `probe-model`（断言 chat.ok、embed.dims、响应无 apiKey）→ `validate`（dims 一致、banksCount=0）→ `apply`（同服务 5 键 / 拆分服务 7 键 + restartRequired）→ `restart app` → `status=initialized/missing=[]` → 用向导账号登录 → `health` 13 组全 ok（含 `tls-cookie` 必须 ok 且 `detail.cookieSecure=false`，本栈是明文 http）且 `model-connectivity.detail.timeoutMs=30000`。段末必须清理 stub 容器、`down -v` 第二套栈，并**把主栈 `.env` 与 override 恢复原样**（向导段复用了同一个 override 文件）。

**沙箱限制**：本机无 docker，只能验到 `bash -n` + 纯函数单测（`node scripts/run-v123-tests.mjs setup-wizard.test.js`）；向导段与浏览器复验必须在客户机/CI 跑一次，版本说明里要如实标注「e2e 门禁未在本机验证」。

---

## 3. 记忆写入副作用矩阵

**新增任何写入三网络表的路径，逐列核对。** ✓=已维护，✗=未维护，—=不适用。

| 写入点 | 位置 | bm25Terms | entities | entitiesBackfilledAt | refId/contentRefs | sourceIds | 建边 |
|---|---|---|---|---|---|---|---|
| retain 通用 facts | `retain/extraction-write.ts` `writeExtractedMemories` | ✓ | ✓ | ✓ | — | — | ✓ |
| retain 通用 experiences | 同上 | ✓ | ✓ | ✓ | — | — | ✓ |
| retain 观察整合 | `retain/observation-integration.ts` `integrateObservations` | ✓ | ✓ | ✓ | — | ✓ | ✓ |
| retain 技能卡 | `retain/skill-card-write.ts` `writeSkillCard` | ✓ | ✓ | ✓ | — | — | ✓ |
| retain 降级原文 | `retain/degraded-path.ts` `retainDegraded` | ✓ | `[]` | ✓ | ✓ | — | ✓（仅 temporal） |
| retain 部分分块降级（v1.28.0） | `retain.service.ts` chunk 分支 | ✓ | `[]` | ✓ | ✓（refType=degraded_chunk） | — | ✓（仅 temporal） |
| reflect 写回观察 | `reflect.service.ts:225` | ✓ | ✓ | ✓ | — | ✓ | — |
| 存档还原 | `memory-archive.shared.ts` `reinsertArchivedRow` | ✓ | 前像 | ✓ | 前像 | 前像 | 事务外 `rebuildArchivedLinks` |
| 巩固 merge 回写 | `consolidation.service.ts:278` | ✓ | ✓ | ✓ | — | ✓ | — |
| 离线去重 merge | `offline-dedup.service.ts:322` | ✓ | — | — | — | — | — |

**每列漏掉的后果**：

- `bm25Terms` 漏 → BM25 通道对该行**永久失明**（无报错）。
- `entities` 漏 → 实体通道召不到、图上不出现。
- `entitiesBackfilledAt` 漏 → 被 backfill 任务反复重扫（哨兵列 NULL = 未扫）。
- 降级路径漏 `contentRefs` + `refId` → 原文丢失且无法取回。
- 观察漏 `sourceIds` → `prefer_observations` 过滤失效。
- 撤回漏前像/边快照 → 无法还原。

**v1.27.0 已修复的三个历史缺口**（改到相关功能时不要退回去）：
1. `observations` 两条 insert（retain 整合 / reflect 写回）现已写 `entitiesBackfilledAt`。
2. 巩固 merge 的 `world_facts` 分支现已重打标（`mergedEntities` 泛化到两网络，keep ∪ drop 候选集经正文过滤）。
3. 降级路径现已接增量建边，但带 `skipSemantic: true`：**降级行的 content 是占位符**，DB 触发器据其生成的向量不代表真实语义，据此连语义边会产生噪声；temporal 只依赖发生时间，照常建。新增类似「内容不是真实语义」的写入路径时，记得带这个标记。

**残留死列**：`agents` 表也有 `skepticism/literalism/empathy` 三列（`schema.ts:723-725`），**全项目零引用**，真实生效的是 `banks` 上的同名列。改特质时不要误改 agents 那份（v1.28.0 已移除注册页三特质输入，改库档案页设置）。

**技能来源记忆保护铁律（v1.28.0，v1.28.1 补强）**：`skill_cards.sourceMemoryIds` 指向的 world_facts 行是技能门控/标注/分桶的锚点，**任何删除/吸收/改写记忆的路径都必须豁免它们**：豁免集单点 `memory/skill-source.shared.ts` 的 `loadSkillSourceIds`，已接入巩固分诊、M3 离线去重（精确+LLM）、reflect 撤回、recall preferObservations 四处。新增此类路径时先接豁免集；**带 LIMIT 的候选窗口用 `skillSourceExclusionSql` 在 WHERE 阶段下推豁免，禁止先截断后内存剔除**（有效候选被挤缩）。同理：实体合并（entity-merge）对卡名实体硬豁免；同名技能 retain 走归并更新不建平行卡（revised 事件，DB CHECK 已含该枚举），并发保护三层：查重 `FOR UPDATE` 行锁 + 唯一索引 `uq_skill_cards_bank_lower_name(bank_id, lower(name))` + INSERT 撞 23505 后 SAVEPOINT 回滚转归并；归并/新建均刷 `lastUsedAt`，闲置扫描活跃事件白名单含 `revised`。**手工复健同理（v1.28.2）**：`manualRehab` 事务内同步刷 `lastUsedAt`，闲置活跃白名单含 `rehabbed`——任何把卡送回 candidate 的路径都必须同时留下「使用痕迹」，否则超窗老卡下周被闲置扫描静默撤销。

**另外三条铁律**：
- 撤回/存档必须走 `memory-archive.shared.ts` 的 `captureAndDeleteLinks` + `capturePreimage`，不要自己写删除。
- 账本类变更（merge/duplicate/stale/裁决）必须写 `belief_events`。
- `retain_audit` 是幂等键来源，**TTL 清理只能 `UPDATE detail = NULL`，禁止物理删行**（否则 90 天后同内容重放会重复入库）。

---

## 4. 高频踩坑判据（症状 → 根因 → 动作）

### 4.1 静默失效类（无报错，最难查）

| 症状 | 根因 | 动作 |
|---|---|---|
| 新增可选参数无效果 | controller 从 `dto.xxx` 取到 undefined | 查 §1.3 三处同改 |
| BM25 路零命中 | 写/查分词不同源，或该行 `bm25_terms` 为空 | 查 `bm25-tokenize` 两侧调用 |
| 某类实体永远不入选 | 排除词是包含词的子串 | 加负向先行断言 + 正反例断言 |
| 补嵌入/回填永远 0 行 | 前提错了：DB 触发器已同步生成 | 先查 `pg_trigger` |
| 技能卡来源记忆 entities 被清空 | curated 卡名不出现在正文，被子串规则收窄掉 | 重打标需按 `sourceMemoryIds` 豁免卡名 |
| 增量建边整批 skipped | 该库 `link_semantic_threshold` 为 NULL（没跑过 link-build） | 先跑一次 link-build 落实测阈值 |
| 门槛"关不掉" | `recallMinScore=null` 是回退默认 0.35（`?? 0.35`），填 0 才是永不标记 | — |
| 回收出来的行永久滞留 | `record_change` 只认 INSERT，UPDATE 不会再触发 | 重置状态后必须显式重排空（`reclaimStaleExtracting` 返回 id 列表逐条 drainOne） |

### 4.2 SQL / Drizzle 类

| 症状 | 根因 | 动作 |
|---|---|---|
| `42846` cannot cast record | `sql` 模板直接插值 JS 数组 → 展开成多参数 record | 用 `inArray`，或 `sql.join` 逐元素 |
| SQL 参数凭空消失（`$8, ::timestamptz`） | 变量被 `undefined` 污染，模板渲染为空不报错 | 查变量链，**别名大小写是最常见源头** |
| column 不存在 | 内层别名改驼峰但外层 SELECT 没同步 | `AS "occurredAt"` + 外层 `SELECT id, "occurredAt"` 同批改 |
| `42601` syntax error at `$1` | `+db-execute` 把 jsonb `?|` 算子当参数占位符 | 改 `EXISTS (SELECT 1 FROM jsonb_array_elements_text(col) e WHERE e = ANY(...))` |
| `22021` 非法 UTF-8 | AI 产物含孤立代理项 | 写库前 `sanitizeUtf8` |
| `.length` / `.count` 与真实行数不符 | 平台 preSql 身份注入产生多结果集 | drizzle helper + `.returning()`，`Array.isArray(rows[0])` 时取末元素 |
| `23505` 被兜成 500 | 只查了顶层 `error.code` | 沿 `cause` 链找 SQLSTATE，命中预期唯一约束返 409 |

### 4.3 前端渲染类

| 症状 | 根因 | 动作 |
|---|---|---|
| 整幅星座图空白、页面无报错 | v1.74.0 起星座图为 force-graph：wrapper 只在数据就绪分支渲染，ResizeObserver effect 若 mount-only 会因 ref 为 null 永不 attach（canvas 不挂载，E2E 易误认全站星野 canvas）；/entities 关系图仍 ECharts，旧根因 `Graph nodes have duplicate name or id` 硬校验中止绘制 | effect 依赖分支状态重新 attach；ECharts 侧抓 console，图聚合出口按 id+name 双守卫 |
| 技能卡在星座图里"消失"（实为小孤点） | 保底只保节点不保边：卡名实体 refCount 低，关联边全被前 300 对截断；来源记忆被最新 60 条窗口挤出 | v1.39.0：每卡保底 ≤2 条边（与设备类同构、排其前）+ sourceMemoryIds 补入记忆节点 + isSkillCard 专属类别/常显标签；新增保底席类型时节点与边要一起保 |
| 全站白屏但 devserver 无编译错 | lucide-react 导入了不存在的图标（ESM 链接期失败） | `npx tsc --noEmit --project tsconfig.app.json` 直接定位 TS2724 |
| /entities 图：画布只有 300px 高 / 热区只在小范围 | echarts-for-react 行内 height 覆盖 className | 高度走 `style` prop |
| /entities 图：拖动松手回弹 / 边缘拖不动 | `dragend` 主动 `setUnfixed`；chart 级 mouseup 的 params 错位 | mousedown 记 dataIndex，mouseup 位移 >5px 时无条件重发新 state |
| /entities 图：空白处拖不动整幅图 | graph 的 roam 触发区默认是内容包围盒 | series 加 `roamTrigger: 'global'` |
| 手机端表格列被裁切 | `scroll.x: 'max-content'` | 改固定像素 |

### 4.4 验收 / 排查方法类

| 症状 | 根因 | 动作 |
|---|---|---|
| E2E 报"清空输入后不发请求" | 自动化用 JS 置 `input.value` 不触发 React onChange，**伪阳性** | 先用 puppeteer triple-click+Backspace 真实键入复现并监听网络，确认后才改代码 |
| 验证脚本间歇失败 | 依赖 LLM 对噪声短文本的提取结果（可能空提取） | 用真实重复对驱动撤回/还原链路，不依赖噪声提取 |
| 客户端超时判失败但库里有数据 | AbortController 只断连接，服务端继续跑完 | 重跑前按 `retain_audit` + `length(content)` 对账实际状态，删本轮自建重复行再重提 |
| `npm run build` 卡死 exit 130 | npx 解析到公共同名 `fullstack-cli` 1.2.4（非官方，进交互菜单） | 本地验收一律 `npm run build:prod`。**`scripts/build.sh` 禁改（用户明确要求）** |
| `/ops` 线上空表但 dev 正常 | 前端只提交未发布，线上是旧 bundle | 核用户端 bundle 对应的提交 hash |
| swc 产物 `.mjs` 脚本 SyntaxError | CJS 产物不能用命名导入 | `import pkg from ...` 再解构 |

### 2.16 自部署 MCP server（v1.64.0 / 修订 v1.64.1，归属 `local`）

**一句话**：托管版 MCP 是平台装饰器（`server/mcp/`，导出包剔除）；自部署版是**自己的 MCP server**（`server/platform/adapters/local/mcp/`，官方 SDK + Streamable HTTP），两者互不相干、不要互相 import。

| 路径 | 模式 | 作用域 |
|---|---|---|
| `POST /mcp` | 多库 | 工具参数里带 `bankId`（先 `memory_banks`） |
| `POST /mcp/<agentId>` | 单库 | 路径即库，等价 `/openapi/memory/agents/<agentId>/...`；传别的 `bankId` 直接 `isError` |
| `GET /mcp*` | SSE 流 | 必须带 `Mcp-Session-Id` |
| `DELETE /mcp*` | 结束会话 | 同上 |

会话表 `mcp-session.ts`：`Mcp-Session-Id`，空闲 **30 分钟**回收、上限 **200**（按最久未用淘汰）、每分钟扫一次（定时器 `unref`）。工具集固定 6 个：`memory_whoami|banks|recall|retain|retain_status|skill_trial`，业务全部复用 `MemoryModule` 导出服务，**禁止在工具层重写检索/提取**。

**两个开关，语义不同（排障靠它二分）**：

| 场景 | 现象 | 判定 |
|---|---|---|
| `MCP_ENABLED=false` | `/mcp*` **404** `mcp_disabled` | 通道整个不存在，与引入 MCP 前一致 |
| 启用但启动自检失败 | **503** `mcp_unavailable` + 原因 | SDK 装不起来（见下） |
| 启用、没有**任何** Key（env 与控制台签发都没有） | 503 `mcp_disabled`（key 维度） | fail-closed，与 openapi 一致；v1.94.2 起两份来源并列，只数 env 是 bug |
| Key 不在本 agent 绑定里 | 401 `agent_scope_denied` / `invalid_key` | 单库要绑定、多库任意有效 Key |
| 会话不存在/已回收 | JSON-RPC `-32000` + HTTP 404 | 重新 initialize |
| 容器反复重启 / 日志 `Nest can't resolve dependencies` | **缺 exports**：注入了只注册未导出的服务 | 补 `MemoryModule.exports`；先跑 `mcp-di.test.ts`，再见「DI 导出铁律」 |
| 体检 `mcp-endpoint` 红 | 握手失败 / 工具数不符 | 先看启动日志 error 行；改了工具集后期望数取 `MCP_TOOL_COUNT`，**别在断言里写死 6** |
| 想查「谁调了 MCP 工具」 | 需要调用轨迹（工具/作用域/耗时） | 过滤 `[MCP] tool=`（logger `McpToolAudit`）：每行含 `tool / scope / agent / bank / outcome / durationMs`；多库路径 `bank=-`（bankId 在工具参数里），对账看 `retain_audit` |

`MCP_REQUIRE_AUTH=false` 才是「开着但不验 Key」（纯内网）；不要和 `MCP_ENABLED` 混用。

**Key 两份来源（v1.94.2）**：`OPENAPI_API_KEYS` 与控制台 `/access` 签发的 `bdk_` 凭据同权，MCP 侧经可注入的 `McpKeySource`（`mcp/mcp-key-source.ts` 的 `createMcpKeySource(db)`）统一判定：env 命中不查库，未命中再 `resolveActiveApiKey`，查库失败 warn + 计 0（不 500）；路径带 agentId 时凭证必须绑定同一 agentId。改鉴权逻辑时同时跑 `local-key-auth.test.ts`（真实库）与 `mcp-http.test.ts`（HTTP 契约），两条都在 `run-v123-tests.mjs` 默认门禁里。

**ESM/CJS 的真相（改写前务必读）**：`@modelcontextprotocol/sdk@1.32.2` 包级是 `"type":"module"`、无 `main`、只给 `exports`，**但**它同时发布 CJS：`exports['./*'].require → ./dist/cjs/*`，且 `dist/cjs/package.json` 写明 `{"type":"commonjs"}` 覆盖包级 module。实测 nest/swc 的 CJS 产物 `require('@modelcontextprotocol/sdk/server/mcp.js')` 可用；本模块用到的 6 个子路径逐个 require 通过，两条契约测试本身就跑在 swc CJS 产物下。**所以不要为了「纯 ESM」改成动态 import / 单独 spawn ESM 进程**——那是没必要的复杂化。真正的约束是类型：服务端 tsconfig 是 `moduleResolution: node`（node10），读不到 `exports`，`dist/cjs/**` 深路径也解析不到 → 用 `mcp-sdk.d.ts` 手写类型桥（`declare module` 内只能手写接口，`export * from` 同样解析失败）。

**升级 SDK / 真遇到 `ERR_REQUIRE_ESM` 的处置**：把静态 import 换成启动期 `await import(...)` 并缓存（`mcp-server.factory.ts` 是唯一装配点，改一处即可）；`mcp-runtime.check.ts` 的启动自检已经把这类失败打成 **error 级日志**并把 `/mcp*` 置 503，不会静默成 404。若未来 SDK 删掉 CJS 产物，这是最小改动路径。

**启动期自检**（`mcp-runtime.check.ts`）：`LocalMcpService` 构造期调 `probeMcpRuntime()`（纯内存建 server + 注册 6 工具，**不连 DB、不连传输**），成功 `log`「MCP 就绪：6 个工具」，失败 `error` 并把原因写进 `status`；控制器每个方法第一件事就是读它。改动工具集后自检自动跟着变（工具数取 `MCP_TOOL_NAMES.length`）。

**改这里必须同步的四处**：① `shared/api.interface.ts` 的 `RetainReq` / `RecallReq` 字段变了，工具入参 schema 跟着改；② `server/tests/mcp-*.test.ts`（scope/session/sdk-client/http 四个文件）；③ 本手册与 `deploy/docker/README.md` 的开关说明；④ 版本说明（含体积与 SDK 版本）。**别用 `bankId`/`agentId` 之外的归属维度**——`skill_trial` 是多库模式唯一必须显式传 `agentId` 的工具。

**体积**：SDK 在 npmmirror、node:22 上实测 95 个包 / `node_modules` +29MB / 装 7 秒，纯 JS 无原生模块，离线包不受影响（`make-local-package` 把公共依赖指到 npmmirror），代价只是镜像略大。

**DI 导出铁律（v1.64.2，一次真实 P0）**：Nest 只把 `exports` 里的 provider 交给别的模块——**只注册 `providers` 不导出，别的模块照样拿不到**。v1.64.1 就是这样挂的：`LocalMcpService` 注入 `OpenApiAccessService`（`providers` 里有、`exports` 里没有）→ 启动即 `Nest can't resolve dependencies … at index [4]`，容器 ExceptionHandler 退出，`curl /mcp` 返 000。因为 `MCP_ENABLED` 默认 true，这不是「新功能不可用」而是**所有自部署升级上来整站起不来**。四条：

1. 业务服务要跨模块注入，**必须同时进 `providers` 与 `exports`**（`OpenApiAccessService` 已补）；
2. **禁止在 `LocalMcpModule` 重复 provide 业务服务**（会出第二个实例、各自的 agent 映射缓存分裂）；
3. 结构守卫 `server/tests/mcp-di.test.ts`：扫 `server/platform/adapters/local/**` 里所有 `*Service` 值导入，逐个比对 `MemoryModule.exports`，缺一个就红。**已实测有效**：临时删掉 `OpenApiAccessService` → 用例立即失败并报出注入点；还原后通过。改自部署模块注入关系先跑它（它抓不到的只剩「启动期才暴露的构造期异常」）；
4. **`MCP_ENABLED` 默认开启的一切改动（含以后新增的 local 模块）必须以真实起栈为交付条件**：沙箱无 docker 时明确声明「启动未在本机验证」，并在有 docker 的机器跑 `scripts/selfhost/e2e-smoke.sh` 的 `5b` 段（断言：日志无 `ExceptionHandler`、有「MCP 就绪」、`POST /mcp` initialize 200 且带 `Mcp-Session-Id`、`tools/list` ≥6 个 `memory_*`；脚本故意**不设** `MCP_ENABLED`，验的就是默认值这条路径）。

**接入通道 D 与体检组（v1.65.0，归属 `shared`+`local`）**：智能体接入通道枚举单点 `shared/api.interface.ts` 的 `AGENT_CHANNELS`（`A|B|C|D`）。**加通道只改这一处**：DTO 的 `@IsIn` 必须引用该常量——v1.65.0 前 DTO 手写 `['A','B','C']`，只改类型不改 `@IsIn` 会让前端选 D 直接 400（单测 `agent-channel-d.test.ts` 用 `validateSync` 兜住，含反向用例）。通道文案搬进纯函数 `memory-console/agent-channel-guide.ts` 的 `buildChannelGuide()`（A/B/C 逐字未变，D 给单库/多库两条 `claude mcp add`）；连接串唯一来源是 `shared/mcp-connections.ts`（`buildMcpConnections` / `slugAgentName`，单库 `/mcp/<agentId>`、多库 `/mcp`，中文名 slug 回退 `memory-<id 前 8>`——否则多智能体在同一台机器上同名覆盖），**页面和接入卡都不得自己拼 URL**（`server/tests/mcp-connections.test.ts` 固定这两条字符串）。

体检新增 `mcp-endpoint` 组：用官方 SDK `Client` + `InMemoryTransport` 对真实 `createMemoryMcpServer()` 做 **initialize + tools/list**（不连 DB、5 秒超时、可与库体检并发），报 `toolCount` / `handshakeMs` / `toolNames`，不可修（`fixActions` 空）。**`MCP_ENABLED=false` 时必须 `skip` 而不是 fail/warn**——关掉通道的部署不该永远黄（v1.65.0 用户明确要求）：新增状态 `skip` + `SetupHealthSummary.skipped`，前端镜像 `client/src/api/deploy-health/types.ts` 与服务端 `setup.types.ts` 两处同步（漏一处就是类型漂移）。

**反代要点**：MCP 的 POST 可能返回 SSE 流，反代必须关缓冲并放长读超时，否则客户端 initialize 后卡住。nginx：`proxy_buffering off; proxy_read_timeout 3600s; proxy_http_version 1.1;`；Caddy 默认不缓冲可直接用。示例见 `deploy/docker/README.md`「MCP 接入」。

**测试侧两个约束**：`scripts/run-v123-tests.mjs` 的 `walk()` 只跳过 `server/mcp`（平台版），**不要**改回按目录名跳过——否则 `platform/adapters/local/mcp/` 不会被编译，单测 require 直接失败。

### 2.17 新增模块必改清单与 parity 门禁（v1.79.0，归属 `shared`）

**一句话**：业务模块进 `server/app.features.ts`，只属于一根的差异进 `parity.allow.json` 并写理由。

- **两根装配**：`server/app.module.ts`（托管）与 `server/app.local.module.ts`（自部署）各写一行
  `...BUSINESS_MODULES`，且**必须在 `@route-section: business-modules` 锚点之外**——锚点内可能
  被脚手架整段重写，锚点外那行才是「我方的声明」。`ViewModule` 仍必须是 imports 末项。
- **新增共享模块**：只改 `server/app.features.ts` 的 `BUSINESS_MODULES`，**不要**写回两个根
  （写回会变成两份声明，下次漏改一个根就是半边功能缺失）。
- **新增只属于一根的模块**：留在对应根，并在 `scripts/selfhost/parity.allow.json` 登记
  `name` + `reason` + `since`（可选 `expires`），否则 `check-parity` 判红。
- **新增本地路由前缀**同样登记 `routes.localOnly.prefix`（前缀式匹配，`api/setup` 覆盖
  `api/setup/wizard` 这种子路径）。
- **门禁**：`node scripts/selfhost/check-parity.mjs`，已挂在 `scripts/selfhost/build.mjs`。
  退出码：`0` 通过（含「有差异但非 strict」）/ `1` 结构错误或 strict 下有未登记差异 / `2` 环境不适用
  （导出包内没有托管根 → SKIP，`build.mjs` 已放行 2）。
- **两类失败两种退出码（v1.80.0）**：**结构断言恒红**（清单缺失 / spread 不是恰好一处 /
  锚点丢失 / `ViewModule` 非末项 / `server/modules/**` 有模块没归属 / 守卫与中间件顺序≠声明 /
  白名单 stale、缺 reason、`expires` 到期）；**装配差集默认只报不拦**，`--strict` 才 exit 1。
  先让 `--strict` 跑一周再把它写进 build（当前 build 用默认模式）。
- **四个比对维度**：模块差集 / 全局守卫顺序（vs `LOCAL_GUARD_ORDER`）/ 中间件顺序（vs
  `LOCAL_MIDDLEWARE_ORDER`）/ 路由前缀差集 / 环境变量读取点（vs `env.example` +
  `RUNTIME_ENV_KEYS`）。守卫与中间件的声明只放**类名字符串**（`app.features.ts` 被两根共同 import，
  写类引用会让托管构建因剔除本地目录而失败）。
- **环境变量口径**：部署必须的键**写进 `env.example`**（不是塞白名单）；业务调参项登记
  `env.undeclared.pattern`（`SKILL_AUTOGEN_*` 这种后缀通配）。v1.80.0 已把 `AI_PROVIDER`、
  `PLATFORM_RUNTIME`、`SERVER_HOST/PORT`、`MCP_ENABLED`、`MCP_REQUIRE_AUTH`、`SETUP_TOKEN`、
  `SETUP_WIZARD_MAX_ATTEMPTS/LOCK_MS`、`SETUP_MODEL_PROBE_TIMEOUT_MS` 补进 `env.example`。
- **四条白名单防腐**：被使用才合法（stale 即红）、必填 reason/since、`expires` 到期即红、
  `--frozen` 下白名单不能单独改。
- **验收口径**（已实测）：从 `BUSINESS_MODULES` 删掉一个模块 → 红且报「托管根与本地根都没有它，
  两边都少」；从本地根删掉 spread 行 → 红；新模块只注册到托管根 → 默认告警、`--strict` 红；
  白名单塞过期条目 → 报 stale。`--frozen` 额外禁止白名单出现在本次 diff（门禁用）；
  `--self-test` 跑 11 条纯函数夹具（含 env 键抽取与 pattern 匹配）。
- **改业务代码前的门禁**：`node scripts/selfhost/check-portability.mjs`（可移植性 + 共享层隔离 + 别名一致性）。

---

## 5. 提交前收尾清单

- [ ] 改了模块装配（新增模块 / 改 `app.module.ts` 或 `app.local.module.ts` / 动 `app.features.ts`）：
      跑 `node scripts/selfhost/check-parity.mjs`（详见 §2.17）

按顺序做完再调提交工具。

1. **类型**：`npm run type:check`（两端并发 tsc --noEmit）。**不要**用 `tsc -b` / 带 emit 的构建（会污染 `dist/`）。
2. **lint**：`npm run check:portability`（可移植性静态校验）。
3. **接口自测**：改了服务端接口就测，覆盖写操作不只 GET。单环境纪律见 §1.1。
4. **运行时日志**：改了服务端逻辑读 `server-devserver`/`server`，改了前端运行时行为读 `client-devserver`。同一日志源无新改动不重复读。
5. **联动对账**：回到 §2，把本轮改动落到的每一行右列逐项核对。
5b. **质量评测**（§2.7）：改了 recall 检索链路/嵌入函数就用内部评测运行器 ≥3 次对比基线；改了 reflect 提示词就把判分集人工四维判分对比（评测工具未随发布快照分发）。评测报告落 评测基线。
5c. **业务不变量**（v1.40.0）：改了图接口（graph.service）/级联删除清单/技能来源豁免集/链接统计口径/观察写入路径，就 `node scripts/check-invariants.mjs` 复跑（只读零写入）。已知基准 FAIL：防火墙库 3 处历史遗留观察悬空引用（见 v1.40.0 报告，非新缺陷）；新增 FAIL 必须定位修复或写明理由。新增「保底/必须/豁免/幂等」类代码承诺时同步在脚本加断言。
6. **自部署资产**：本轮有任何 DDL（建表/加列/加索引/改约束/改函数/改触发器）就重跑 `node scripts/export-db-assets.mjs`（§2.6），确认 exit 0、problems 清零，且 `deploy/db/` 变化符合预期。
7. **文档三件套**：`docs/dev-handbook.md` + 用户手册 + `client/src/version-notes/` 新版本并登记。对外契约变更再加 `docs/openapi.json` + 接入卡（字段规范 **+ ACCESS_CARD_SPEC_VERSION 升版**）。
   **契约变更的判定不是「新增/删除接口」**：改输入长度上限、改超限行为（静默截断→400）、改统计口径（如 refCount）、改日期接受范围、改查询语义（通配符转义）**全部算**。判据：调用方不改代码就可能行为不同或看到不同数字。
   ⚠️ **v1.34.2 真实漏过**：只写了版本说明与 docs/dev-handbook.md/手册，漏了用户手册 + openapi.json + 接入卡三处（本轮改了长度上限与 refCount 口径）。接入卡版本号停在旧版 = 持有方永远不知道要换卡。
8. **记忆**：非平凡根因修复写 提交信息（现象/根因/修复三段）。
9. **提交**：一次提交合并同一轮改动，不要逐文件提交。
10. **发布**：**只在用户本轮明确要求时发布**。其余情况提交后直接总结，总结里不提发布。

---

## 6. 代码地图（按需补读，不要全读）

### 后端 `server/modules/memory/`

| 文件 | 职责 |
|---|---|
| `retain.service.ts` | 写入主链编排门面（v1.33.0 拆分）；受理/幂等 `retain/acceptance.ts`（acceptRetain 单点，同步/异步共用）、技能卡 `retain/skill-card-write.ts`（mergeIntoCard 单点）、实体归并 `retain/entity-resolution.ts`、落库 `retain/extraction-write.ts`、降级 `retain/degraded-path.ts`、观察整合 `retain/observation-integration.ts` |
| `recall.service.ts` | 召回编排门面（v1.33.0 拆分）；六通道 `recall/channel-*.ts`、融合 `recall/fusion.ts`、后处理 `recall/post-process.ts`（重排/去重/多样性/预算/recency）、元信息 `recall/row-meta.ts` |
| `reflect.service.ts` | 反思 + 修订闭环（`:103`，修订 `:355/:410`，撤回 `:498`） |
| `consolidation.service.ts` | 巩固分诊（`:76`，merge 回写 `:278`） |
| `offline-dedup.service.ts` | M3 离线去重（`:102`） |
| `contradiction.service.ts` | L5 矛盾巡检（`scanBank:136`，裁决 `:336`） |
| `skill-lifecycle.service.ts` | 技能卡状态机（`applyTrial:45` / `applyFeedback:188` / `manualArchive:257` / `manualRehab:299` / `idleScanForBank:348`） |
| `ai.service.ts` | LLM 任务统一出口 + 计量插桩（`callPlugin` 委托 ai-providers `LlmJsonProvider`；`mentalModelRefresh` v1.31.0 收口） |
| `link-incremental.service.ts` | retain 后增量建边（开关 `:65`） |
| `memory.automation.ts` | `retain_async_drain` / `retain_stale_reclaim`（v1.34.3 周期兜底回收，每 30 分钟）/ `weekly_reflect_beidou` |
| `openapi-access.service.ts` | agent 归属校验（`resolveActiveAgent:26`） |

**共享原语（改一处影响多方，改前先查复用方）**：

| 文件 | 复用方 |
|---|---|
| `link-edges.shared.ts` | link-incremental、memory-archive、console/link-builder |
| `memory-primitives.ts` | sha256Hex/clamp01/shanghaiWeekStart/countNetworkRows/formatMemoryDateLabel 单点（v1.33.0）：consolidation、offline-dedup、contradiction、reflect、ai.service、skill-lifecycle、ops、automation、mental-model-refresh、link-builder |
| `bank-cascade.shared.ts` | 级联删除单点：AgentsService、memory.automation、tests/harness |
| `entity-cluster.shared.ts` | union-find 聚类单点：retain/entity-resolution、console/entity-merge |
| `content-ref.shared.ts` | content_refs 取回单点：openapi controller、console/ledger |
| `common/utils/pg-errors.ts` | SQLSTATE cause 链探测单点：exception.filter、retain/acceptance、skill-card-write、link-builder |
| `common/utils/serialize.ts` / `bank-mapper.ts` | 通用序列化与 MemoryBank 16+1 字段单点：console/serialize.util re-export、banks.service、export.service |
| `database/database.provider.ts` | DB 注入 token/类型单点 re-export（v1.33.0）：全部业务文件只 import 本地，自部署换驱动改这一处 |
| `memory-archive.shared.ts` | consolidation、offline-dedup、reflect、console/audit |
| `entity-tag.ts` | retain、reflect、consolidation、skill-network、ops |
| `entity-retag.shared.ts` | merge 后重打标单点（v1.34.1）：consolidation merge 回写、offline-dedup merge（同一份「按正文命中收窄」逻辑） |
| `common/utils/env.ts` | 环境变量读取单点（v1.34.1 数值；v1.51.2 增 `readBoolEnv` 布尔开关）：contradiction、skill-lifecycle.config、retain/entity-resolution（`ENTITY_AUTO_MERGE`）、verify 脚本 |
| `entity-similarity.ts` | retain、console/entity-merge。**v1.51.2 起写入期默认只做 exact-lower，模糊判定仅 `ENTITY_AUTO_MERGE=true` 或人工合并预览使用** |
| `bm25-tokenize.ts` | retain、recall、reflect、consolidation、offline-dedup、archive、ops |
| `bank-disposition.ts` | extract / integrate / reflect 三处（**判别类调用有意不接入**） |

### AI 接入层 `server/modules/ai-providers/`（v1.31.0，平台绑定隔离区）

| 文件 | 职责 |
|---|---|
| `ai-providers.types.ts` | `LlmJsonProvider` / `EmbeddingProvider` 接口 + 注入 token + `resolveAiProviderKind()`（读 `AI_PROVIDER`） |
| `capabilities-config.ts` | 读取 `server/capabilities/<id>.json`（提示词/模型参数单一事实源，带缓存） |
| `openai-compat.config.ts` | OpenAI 兼容族连接参数读取单点（v1.34.1）：base url/key/model/timeout/batch/dims |
| `hosted-llm.provider.ts` / `hosted-embedding.provider.ts` | 托管平台实现（平台相关代码仅限这两个文件） |
| `openai-compat-llm.provider.ts` / `openai-compat-embedding.provider.ts` | OpenAI 兼容 HTTP 实现（vLLM/Ollama/OpenAI） |
| `embedding-helper.service.ts` | 嵌入统一出口：`embedTextAsVectorString`（查询侧）+ `backfillTable`（回填，按 Provider 分型）+ `EMBED_SWEEP_MINUTES` 应用内周期扫描 |
| `ai-providers.module.ts` | 按 `AI_PROVIDER` 装配实现，被 MemoryModule 与 MemoryConsoleModule 导入 |

### 后端 `server/modules/memory-console/`

`console.controller.ts`（主路由 `api/memory`）、`ledger.controller.ts`（`api/memory-console`，类级登录）、`agents.service.ts`（接入卡 + 级联删）、`link-builder.service.ts`（四族离线构造）、`link-builder/runs.ts`（运行记录：`cleanupStaleRuns` 孤儿清理按族阈值 + `refreshRunHeartbeat` 心跳续期，v1.34.4）、`graph.service.ts` / `entities.service.ts`（共用 `buildRefCountMap`）、`entity-merge.service.ts`、`audit.service.ts`、`ops.service.ts`。

### 前端

- 路由 `client/src/app.tsx`，导航 `components/Layout.tsx`
- 14 页在 `pages/memory/`；最大三页：ConsolidationPage 660 / EntitiesPage 639 / SkillCardsPage 565；AgentsPage v1.34.1 拆为 230 行 + `agents/` 子目录 6 文件（表单/接入卡文本/列定义/常量/两弹窗），Key 明文 60 秒自动过期
- API `client/src/api/memory/{core,banks,networks,agents,console}.ts`；403 拦截覆盖四模块全部 GET 与写接口（v1.34.1，服务端读接口未加 @NeedLogin 时为防御性空操作）
- 共享组件 `components/memory/`；两图样式常量单点 `graph-style.ts`（力参数/标签阈值/节点尺寸/边样式/escapeHtml，v1.34.1 收口）
- 全局库上下文 `components/memory/BankContext.tsx`
- 新页面最小范式照抄 `pages/memory/OpsPage.tsx:250-300`（PageShell + useBanks + 三态 + toast）；数据获取统一 react-query（queryKey 含 bankId、useMutation retry:false，v1.34.1）；日期时间格式化用 `utils/format.ts`

### 数据与配置

- `server/database/schema.ts`：20 张表，19 张含 `bank_id`。**无 RLS 定义**（隔离靠 API 层按 bank_id 过滤）
- 插件配置 `server/capabilities/*.json`（11 个实例），`nest-cli.json:17-23` 声明为 assets → `dist/server`。**插件配置必须放这里才能被运行时读到**
- 词表 `shared/api.interface.ts`（11 处 `as const`）+ `shared/relation-taxonomy.ts`

### 环境变量（全部有默认值，非法值静默回退）

| 变量 | 默认 | 位置 |
|---|---|---|
| `RECALL_ENTITY_TIMEOUT_MS` | 2000 | `recall/channel-entity.ts` |
| `LINK_INCREMENTAL_ON_RETAIN` | false（仅 `==='true'` 生效） | `link-incremental.service.ts:65` |
| `SKILL_LIFECYCLE_*`（CANDIDATE_TRIALS/MIN_ETA/ARCHIVE_ETA/ETA_DELTA/IDLE_DAYS） | 3 / 0.5 / 0.25 / 0.1 / 30 | `skill-lifecycle.config.ts`（经 `env.ts`，v1.34.1） |
| `CONTRADICTION_*`（WINDOW_DAYS/MAX_PAIRS/SAMPLE_ROWS/BATCH_SIZE/MIN_POOL/NEAR_MIN_DIST/MIN_DIST/MAX_DIST/BANK_TIMEOUT_MS） | 90/40/200/40/3/0.02/0.45/0.7/120000 | `contradiction-prescreen.ts`（经 `env.ts`；v1.94.3 起两段带：近重复带 `[NEAR_MIN_DIST, MIN_DIST)` 优先，中间带填余量） |
| `AI_PROVIDER` | `hosted`（仅 `==='openai-compat'` 切换） | `ai-providers.types.ts` resolveAiProviderKind |
| `LLM_BASE_URL` / `LLM_CHAT_MODEL` / `LLM_EMBED_MODEL` | 无（openai-compat 缺失即报错） | `openai-compat.config.ts` |
| `LLM_API_KEY` | 空（空 = 不带 Authorization 头，无鉴权 vLLM/Ollama） | `openai-compat.config.ts`；两个 provider 空 key 时省略鉴权头 |
| `LLM_EMBED_BASE_URL` / `LLM_EMBED_API_KEY` | 回落 `LLM_BASE_URL` / `LLM_API_KEY` | `openai-compat.config.ts`；嵌入 provider 优先读取 |
| `LLM_TIMEOUT_MS` / `LLM_EMBED_BATCH` / `LLM_EMBED_DIMS` | 120000 / 32 / 1024 | `openai-compat.config.ts` |
| `EMBED_SWEEP_MINUTES` | 关闭（>0 启用应用内周期扫描补向量，openai-compat 建议开） | `embedding-helper.service.ts` onModuleInit |
| `SETUP_*`（TOKEN / EXPLAIN_TIMEOUT_MS / FIX_JOB_TTL_MS / FIX_MAX_JOBS / FIX_BATCH_SIZE / FIX_MAX_BATCHES / MODEL_PROBE_TIMEOUT_MS） | 空 / 5000 / 1800000 / 20 / 2000 / 50 / 见探针 | §2.11 部署体检 |

改 env 后必须整进程重启（`pkill -f "npm run dev"`），单侧重启不会重新加载。

---

## 7. 不要做的事

- 不要改平台关键文件：`server/main.ts`、`client/src/index.tsx`、`client/index.html`、`client/src/app.tsx` 的平台 Provider、`business-ui/*`、`view.controller.ts`。
- 不要改 `scripts/build.sh`（用户明确要求）、`package.json`、锁文件、lint 配置、`node_modules/`。
- 不要手改 `server/database/schema.ts`（生成文件）。
- 不要用 `as any` / `{} as T` 绕过类型错误。
- 不要在 `onModuleInit` / `bootstrap` 里做 DDL、批量迁移、长任务（含 fire-and-forget）。
- 不要 mock 数据、不要硬编码 bank_id / agent_id。
- 不要为了"更完整"自行加用户没提的功能。
- 同一症状试过 3 种修法仍未解决 → **停手回溯根因**，不要叠第 4 种 hack。