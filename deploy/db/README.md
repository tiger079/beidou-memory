# deploy/db — 自部署建库 SQL 资产

由 `node scripts/export-db-assets.mjs` 从平台托管 PG 元数据快照组装生成，**不要手工改 SQL**（改脚本重跑）。
客户机侧无需重生成：db 容器的 initdb 会按 `LLM_EMBED_DIMS` 渲染后再回放（见下文）。

## 文件与回放顺序

| 顺序 | 文件 | 内容 | 幂等 |
|---|---|---|---|
| 1 | `00-extensions-types.sql` | CREATE EXTENSION（pgcrypto/vector/plpgsql）+ `user_profile` 复合类型 | 是 |
| 2 | `01-tables.sql` | 23 张 CREATE TABLE IF NOT EXISTS（拓扑序）+ PK/FK + 8 条 CHECK + 全部索引 + COMMENT | 表/索引幂等；CHECK 内联，已存在的表不补加 |
| 3 | `02-functions.sql` | 4 个 `fn_memory_*` 函数（依赖 rds_ai.ai_embed） | 是（CREATE OR REPLACE） |
| 4 | `03-triggers.sql` | 3 条记忆网络向量触发器 | 否，仅首次 |
| 5 | `04-rls-policies.sql` | 23 张表 RLS 开关 + 69 条策略（可整体跳过；另 13 条恒假占位策略已跳过并在文件头披露） | 否，仅首次 |
| — | `optional-no-rds-ai.sql` | 无 rds_ai 时的三个函数空实现（覆盖 02） | 是 |
| — | `local/ann-shadow.sql` | 仅 `EMBED_ANN_SHADOW=on` 且 `LLM_EMBED_DIMS > 2000` 时纳入：ANN 影子列 + 触发器 | 是 |

实际回放顺序由 `render-initdb.sh --list` 决定（与上表一致）；`04-rls-policies.sql`
自部署默认不执行（隔离交给应用层），需要时加 `--with-rls` 走渲染。

```bash
# 1) 按目标维度渲染到临时目录（不渲染直接回放会建出 vector(1024) 的列）
LLM_EMBED_DIMS=1024 bash deploy/db/render-initdb.sh /tmp/beidou-db
# 2) 按渲染产物回放
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f /tmp/beidou-db/00-extensions-types.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f /tmp/beidou-db/01-tables.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f /tmp/beidou-db/02-functions.sql
# 无 rds_ai 的目标库，在此追加：
# psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f /tmp/beidou-db/optional-no-rds-ai.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f /tmp/beidou-db/03-triggers.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/db/04-rls-policies.sql   # 无需行级隔离可跳过
```

### 部署前自检（先跑这条）

```bash
LLM_EMBED_DIMS=<你的维度> node scripts/selfhost/verify-db-replay.mjs   # 例如 1024 / 4096
node scripts/selfhost/verify-db-replay.mjs --dims 1024,4096            # 两种维度都验（CI 推荐）
```

它用 `pgvector/pgvector:pg16` 起一次性容器，**先跑与 db 容器同款的渲染**（同一个
`render-initdb.sh`），再按 `render-initdb.sh --list` 的顺序回放
`00 → 01 → 02 → optional-no-rds-ai → 03`，断言 `embedding` 列维度与
`idx_*_embedding` 数量（≤2000 应 3 条，>2000 应 0 条）。不通过就别起栈——同一个失败
在起栈后只会表现为 db 容器 exit(3)、compose 报 `dependency failed to start`。
无 docker 的机器上退出码为 2（CI 应视为失败）；本仓沙箱无 docker，需在有 docker 的
机器 / CI 上跑。

### 回放后必须自检（pgvector）

`ON_ERROR_STOP=1` 下回放失败会立即中断；但用 `docker-entrypoint-initdb.d` 自动初始化时，
失败只表现为 db 容器 exit(3)、compose 报 `dependency failed to start`。回放/启容器后务必确认：

```bash
psql "$DATABASE_URL" -c "\d+ experiences" | grep -E 'embedding|idx_experiences_embedding'
psql "$DATABASE_URL" -c "select indexname from pg_indexes where indexname like 'idx_%_embedding'"
# 1024 维期望 3 行：idx_world_facts_embedding / idx_observations_embedding / idx_experiences_embedding
```

### embedding 维度与 HNSW 上限（选型硬限制）

本目录的 SQL 是**渲染模板**：db 容器首次初始化时由 `initdb-render.sh` 调用
`render-initdb.sh`，按 `LLM_EMBED_DIMS` 把 `embedding` 列的 `vector(1024)`
改成目标维度，再逐文件回放。**客户机不需要、也无法重生成 SQL**——重生成它的导出器
（`scripts/selfhost/check-db-render.mjs` 与 `scripts/lib/db-export`）不进导出包。

| 维度 | HNSW 索引 | 后果 |
|---|---|---|
| ≤2000（推荐 1024） | 3 条全部建 | 向量通道走索引，召回快 |
| 2001–4000（如 3072） | 原列索引渲染时注释；可开影子列 | 开 `EMBED_ANN_SHADOW=on` 时建 `halfvec(DIMS)` 影子列（无截断），HNSW 由运维显式建；不开则退化全表扫描 |
| >4000（如 Qwen3-Embedding-8B = 4096） | 同上，影子列取前 4000 维 | 不开：4096 float32 ≈ 16KB/行，1 万行 ≈ 160MB/次、10 万行 ≈ 1.6GB/次 |

三处必须同源：渲染出的列维度、应用 `LLM_EMBED_DIMS`、模型实际输出——都取自同一个
`LLM_EMBED_DIMS`；应用启动期会探测三方，不符直接退出（临时跳过：`EMBED_PROBE_ON_STARTUP=false`）。

### 超长维度（>2000）的 ANN 影子列（可选，默认关闭）

维度超过 HNSW 上限时，向量通道默认退化全表扫描。需要恢复 ANN 时按
`docs/embedding-ann-shadow-design.md` 开启 `EMBED_ANN_SHADOW=on`：initdb 在回放序列
末尾追加 `local/ann-shadow.sql`（影子列 `halfvec(min(DIMS,4000))` + 触发器 + **三条 HNSW 索引**，写入由 DB 维护、
应用零改动）。**索引必须在 initdb 建**：空表建索引是秒级（实测 7.9ms / 1.8ms / 1.6ms），
而启动自检（`ANN_SHADOW_STRICT` 缺省 true）要求三个有效影子索引——若把建索引留给手工步骤，
全新空卷 `docker compose up` 会陷入重启循环（v1.57.2 修）。存量数据的卷不重跑 initdb，
仍用 `deploy/db/local/ann-index.sql`（游标分批回填 + `CREATE INDEX CONCURRENTLY`，需 `maintenance_work_mem=128–256MB`、
`max_parallel_maintenance_workers=0`、容器 `shm_size: 512m`）。查询侧依赖
`hnsw.iterative_scan`（pgvector ≥ 0.8）补偿 `bank_id` 后过滤。托管形态（1024 维）
不生成任何影子对象，行为零变化。

**计划参数是固定义务**：initdb 末尾**无条件**回放 `local/plan-settings.sql`，把
`random_page_cost=1.1` 与 `effective_cache_size`（缺省 4GB）写成库级设置。原因：实测
默认参数下 planner 会选 `idx_*_bank` + Sort（1518 ms）绕过 13 ms 的 HNSW，且不报错。
已有数据卷不重跑 initdb，需手工执行一次该文件（幂等）。

**开启影子列后必须走完这三步**（否则索引可能建了也不用，且不报错）：

1. **存量库**：回填 + 建索引：`psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/db/local/ann-index.sql`
   （全新空卷无需执行，initdb 已建好索引且表为空，回填无意义）。
   脚本内按**每批 2000 行 `COMMIT`** 回填（单条 UPDATE 处理 10 万行会退化成 90 秒级长事务 + WAL 膨胀），
   再 `CREATE INDEX CONCURRENTLY`（不能在事务里；中断会留下 INVALID 索引，先 `DROP INDEX CONCURRENTLY` 再重试）。
   前置：`maintenance_work_mem=128–256MB`、`max_parallel_maintenance_workers=0`、容器 `shm_size: 512m`
   （512MB work_mem 会撞 `/dev/shm` 动态共享内存，不只是 work_mem 大小问题）。
2. 计划参数：脚本末尾会把 `random_page_cost=1.1` / `effective_cache_size` 写成库级设置。
3. **EXPLAIN 断言（不做这步等于没验收）**：对最大库执行与运行时同形的查询，期望计划出现
   `Index Scan using idx_*_embedding_ann`；看到 `Seq Scan` 或 `idx_*_bank` + `Sort` 都说明计划参数没生效
   （实测默认参数下 1518ms vs 13ms）。完整 SQL 见 `deploy/db/local/ann-index.sql` 第 4 节。

部署前可用 `node scripts/selfhost/verify-db-replay.mjs --dims 1024,4096 --shadow` 验证影子列场景的建库产物
（断言 `halfvec` 列、三个 `tg_zz_*` 触发器、三个影子索引有效；需 docker）。

**换维度 = 改 `.env` 的 `LLM_EMBED_DIMS` + 空数据卷重建**（initdb 只在数据目录为空时执行）：

```bash
# 改好 deploy/docker/.env 的 LLM_EMBED_DIMS=4096 后
docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env down -v
docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env up -d --build
```

已有数据的库不能 `down -v`（会清库）：先 `update <表> set embedding = null`（向量可由
`EMBED_SWEEP_MINUTES` 扫描补齐），再
`alter table <表> alter column embedding type vector(4096)`，最后按维度决定是否重建 HNSW。
维护者改源库结构后重导出才用 `LLM_EMBED_DIMS=<dims> node scripts/export-db-assets.mjs`
（旧名 `EMBED_DIMS` 仍兼容）。

## 外挂原文（content_refs）生命周期与清理策略（v1.80.2）

降级原文（提取失败时整段落库）与超长原文都存 `content_refs.fulltext`，记忆行只留占位摘要 + `ref_id` 指针。
这张表**会增长**，策略如下（三条都是硬规则，改代码前先读）：

| 事项 | 规则 |
|---|---|
| 保留起点 | `COALESCE(last_referenced_at, _created_at)`：没人取回就按创建时间算 |
| 保留时长 | `CONTENT_REFS_TTL_DAYS`，缺省 **180 天**（`env.example` 已文档化） |
| 谁能被删 | **仅孤儿**：`world_facts`/`experiences` 的 `ref_id` 都不指向它，且 `invalidated_memory_units.preimage->>'refId'` 也不指向它（撤回存档要能还原） |
| 清理时机 | 周任务（每周一 09:00）在保留清理之后执行；失败只告警，不阻断其他阶段 |
| 手动补跑 | `POST /api/memory/ops/content-refs-gc`（控制台通道，需登录）；返回本轮删除条数与 TTL |
| 单批上限 | 500 条/轮，剩余等下一次（避免一次长事务） |
| 取回即续期 | 每次成功取回（控制台与 openapi 两个入口）刷新 `last_referenced_at`；刷新失败不影响取回 |
| 库删除 | 级联删除（先删 `world_facts`/`experiences`，再删 `content_refs`，顺序不可颠倒，否则撞外键） |

**脱敏是硬约束**：`fulltext` 落库前必经敏感扫描（口令 / 密钥 / token / Bearer / 32+ 字符长串 → `[REDACTED]`），
受理阶段扫一次、外挂落库入口再扫一次（防绕过），命中次数写进写入审计的 `detail`（`外挂已脱敏 hits=N`）。
这意味「外挂原文里查不到明文凭据」是可断言的事实，不是口头承诺。

### 随时可跑的只读审计

```bash
# 规模/孤儿分布 + 明文凭据形态计数（应全为 0）+ 回收预演（只统计不删）
psql "$DATABASE_URL" -f deploy/db/local/content-refs-audit.sql
```

三条判定口径：
1. `kv_hits` / `bearer_hits` / `long_token_hits` 全为 0 → 脱敏链覆盖外挂原文；
2. `orphan_refs` 就是「已无人引用、等 TTL 到期回收」的量；
3. `gc_candidates` 与周任务同一套判定（含存档引用守卫），可先看数再决定要不要手动补跑。

## rds_ai 两条路线

源库依赖平台托管扩展 `rds_ai`（`rds_ai.ai_embed`，实测模型 Doubao-embedding-vision，1024 维）。

- **a. 目标库有等价 rds_ai**：启用 `00` 里注释掉的 `CREATE EXTENSION IF NOT EXISTS rds_ai;`，`02` 原样可用。写入/陈述变更由触发器同步生成向量，新记忆落库即对向量通道可见；`EMBED_SWEEP_MINUTES` 只是失败行兜底。
- **b. 目标库无 rds_ai**：不启用该扩展，执行 `optional-no-rds-ai.sql` 用空实现覆盖三个函数。写入侧无同步向量，向量通道（第四路召回）依赖应用侧扫描补齐 → 必须设 `AI_PROVIDER=openai-compat` 与 `EMBED_SWEEP_MINUTES`。关键词 / 实体图 / 时间过滤 / BM25 四路不受影响。

## 平台耦合清单（自部署需自行承担）

| 耦合项 | 出现位置 | 自部署处置 |
|---|---|---|
| `user_profile` 复合类型 | 各表 `_created_by` / `_updated_by` 列与其 DEFAULT | `00` 已按快照重建（字段 user_id varchar） |
| `app.user_id` 会话 GUC | 列 DEFAULT 的 `current_setting('app.user_id', true)`、`04` 策略 qual | 连接初始化时自行 `SET app.user_id`；或忽略（DEFAULT 走 NULL 分支、隔离交给应用层） |
| 平台角色（service_role / authenticated / anon） | `04` 策略 `TO` 子句 | `04` 内 DO 块补建 NOLOGIN 占位角色；真实授权需自行映射 |
| `rds_ai` 扩展 | `02` 三个函数体 | 见上「rds_ai 两条路线」 |
| 自动化定时任务（周反思 / 巩固 / 嵌入回填） | 不在库内（平台 automation 定义） | 用 cron / systemd 调对应 HTTP 接口重建 |
| 平台通知 | 不在库内 | 自实现 |

## 数据来源

原始快照存于 `deploy/db/raw/`（由导出脚本原样落地，勿手改），重跑 `node scripts/export-db-assets.mjs` 可再生成 SQL。
导出时间：**2026-12-09**；源 workspace schema 为平台托管 schema，全部限定符已映射为 `public.`。

## 幂等性边界

- **幂等**：CREATE EXTENSION、CREATE TABLE IF NOT EXISTS、CREATE INDEX IF NOT EXISTS、CREATE OR REPLACE FUNCTION、DO 块判存（类型 / 角色）。
- **仅首次**：CHECK 约束（内联在 CREATE TABLE 内，表已存在时不会补加）、CREATE TRIGGER、CREATE POLICY —— PostgreSQL 没有对应的 `IF NOT EXISTS`，重复执行会报 duplicate object，属预期。

## 生成计数（本次）

- 01-tables：23 张表、59 个索引（其中唯一索引 8）、20 个外键、8 条 CHECK、59 条 COMMENT
- 02-functions：4 个函数　03-triggers：3 条触发器
- 04-rls：23 条 ENABLE、69 条策略（跳过 13 条恒假占位）
