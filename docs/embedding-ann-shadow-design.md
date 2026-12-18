# 4096 维嵌入的 ANN 适配设计：影子列 + 精确重排

状态：**设计稿 v1（2026-12-09），未实现**
适用范围：自部署（`AI_PROVIDER=openai-compat`，`LLM_EMBED_DIMS > 2000`）
不适用：托管（Doubao 1024 维，直接对原列建 HNSW，本文改动全部不生效）

## 0. 结论摘要

1. **走影子列**：`embedding vector(4096)` 语义不变（最终打分仍用它），新增 `embedding_ann halfvec(4000)` 建 HNSW；查询先用 `embedding_ann` 取 K 个候选，再用 `embedding` 精确算距离并过既有 `0.6` 闸门，取 20 条。最终排序与「全表精确扫描」一致，退化的只是候选集。
2. **4000 而非 1024**：`0.6` 硬闸与 `1 - distance` 出口分数都校准在当前几何上，4000/4096 只丢 2.3% 维度 + float16 量化，分布几乎不变；截到 1024 必须重标定阈值，否则是静默漏召回。
3. **物理隔离**：影子列/函数/触发器/HNSW 索引只存在于 `deploy/db/local/` 专属片段，`deploy/db/*.sql` 与 `server/database/schema.ts` **零改动**；所有影子列访问收在一个 raw SQL 模块里，由 `EMBED_ANN_SHADOW` 门控。
4. **写入零改动**：影子列由 `BEFORE INSERT OR UPDATE OF embedding` 触发器维护，应用侧三处写入路径（扫描补齐 / 原地重生成 / retain 后触发）一行不改。
5. **索引由运维显式建**：`initdb` 只建列与触发器，不建索引（建索引 2 万行 ≈ 9 分钟，且要调 `maintenance_work_mem` 与并行 worker）。
6. **`random_page_cost` 是硬前提，不是调优项**：默认 4 时 planner 选 `bank_id` btree + Sort（1.5 s），索引建了也不被使用且**不报错**；`initdb` 与 compose 默认写入 `random_page_cost=1.1` 与 `effective_cache_size`。
7. **过滤不是首要矛盾**：目标库占 4% 时 planner 直接走 btree + Sort（63 ms、与 exact top20 重合 20/20）；`iterative_scan` 只补大库/高占比下的后过滤召回，不能替代计划修正。
8. **先做超时分级 / `finish_reason` 识别，再做影子列**（见 §12）：18 tok/s 下截断会污染重嵌期间的写入质量，两件事不能并行开工。

## 1. 问题与实测基线

客户可用端点只提供 `Qwen3-Embedding-8B`（4096 维），且上游不接受 `dimensions` 参数（无 matryoshka 降维）。pgvector 的 HNSW 上限是 2000 维，`halfvec` 是 4000 维。

| 方案 | 2 万行召回延迟 | 单行存储 | 备注 |
|---|---|---|---|
| `vector(4096)`，无索引（现状） | 1300–1900 ms | 16 KB | 客户常态下不可接受 |
| `vector(1024)` + HNSW | 3–6 ms | 4 KB | 丢 75% 维度 |
| `halfvec(4000)` + HNSW | 14 ms | 8 KB | 丢 2.3% 维度 + fp16 |

### 1.1 计划选择实测（2 万行、4096 维，`embedding_hv halfvec(4000)` 索引已建好）

| 配置 | 实际计划 | 耗时 |
|---|---|---|
| 默认 + `enable_seqscan=off` | `Index Scan idx_world_facts_bank` + Sort | **1518 ms** |
| 再 `enable_sort=off` | `Index Scan idx_bench_hv`（HNSW） | **13.3 ms** |
| `random_page_cost=1.1` + `effective_cache_size=4GB` | `Index Scan idx_bench_hv`（HNSW） | **13.0 ms** |
| 去掉 bank 过滤 + 默认参数 | Seq Scan + Sort | **1584 ms** |

四条结论（已并入 §6.2、§6.3、§8.4、§9.1、§10）：

1. **`random_page_cost` 是硬前提**：默认 4 时 planner 宁可 btree + Sort（1.5 s）也不用 13 ms 的 HNSW——索引建了等于白建，且不报任何错。
2. **`enable_seqscan=off` 解决不了**：第一组仍是 btree + Sort。有效手段是 `random_page_cost`（正解）或 `enable_sort=off`（仅诊断用）。
3. **过滤不是首要矛盾**：目标库占 4%（800/20002）时 planner 走 btree + Sort，63 ms，返回 20 条与 exact 4096 top20 重合 20/20。`iterative_scan` 仍要配（大库 + 高占比时的后过滤），但它不能替代计划修正；问题顺序是「先保证走 HNSW，再谈召回补全」。
4. **单库部署等于无过滤**：`bankId` 覆盖全表时就是第 4 行（Seq Scan 1.58 s），只有调 `random_page_cost` 才会切到 HNSW。

实测坑（复述，供实现轮对照）：

- 4000 维建索引时 `maintenance_work_mem=512MB` 触发 `could not resize shared memory segment`：根因是**并行维护 worker 申请动态共享内存撞上容器 64MB `/dev/shm`**，不只是 work_mem 大；
- 索引建好后默认计划仍走 Seq Scan，需 `ANALYZE` + 计划调参，必要时在事务内 `SET LOCAL enable_seqscan=off`；
- 4096 维向量字面量约 12.7 KB/条，批量 UPDATE 语句会很大 → 回填必须分批。

## 2. 设计约束（不可协商）

| # | 约束 | 落地方式 |
|---|---|---|
| C1 | 物理隔离 | 影子对象只在 `deploy/db/local/`；`deploy/db/*.sql`、`server/database/schema.ts` 不改 |
| C2 | 写入零改动 | DB 触发器维护影子列，应用侧无写入代码 |
| C3 | 契约不含影子列 | 导出/导入显式排除 + 单测断言 |
| C4 | 索引由运维显式建 | 不默认建、不进 initdb；两条路径写进运维手册 |
| C5 | 运行参数一次写全 | `ef_search`、`iterative_scan`、`random_page_cost`、`SET LOCAL` |
| C6 | 自检 fail-loud | 托管必须打印 disabled；自部署「开关开但索引缺」直接退出 |
| C7 | 验收分三栏 | 延迟 / 召回 / 托管零影响，各自可执行 |
| C8 | 可回滚 | 关开关立即回 exact；建坏索引有恢复步骤 |

明确不做：不改生成物、不改托管触发器、不加全局会话参数、不默认建索引、不在 initdb 里自动建索引。

## 3. 为什么是 4000 halfvec，不是 1024

### 3.1 打分链路的三个事实（决定选型）

1. **候选池很小**：`server/modules/memory/recall/channel-vector.ts` 里 `VECTOR_LIMIT = 20`，每网络 `ORDER BY embedding <=> q LIMIT 20`，合并后 `CHANNEL_LIMIT = 20`。所以「ANN top-200 → 精确 top-50」在当前链路没有落点，正确形态是 **ANN 取 K（默认 100，可配）→ 精确距离 → 过 0.6 → 取 20**，一次 CTE 完成。
2. **融合是排名制**：`recall/fusion.ts` 是加权 RRF（k=60，只用 rank），向量通道的**距离幅度**不影响最终分，只影响组内排序与下面这条闸门。
3. **`0.6` 是 SQL 内硬闸**：`recall.shared.ts` 的 `VECTOR_DISTANCE_MAX = 0.6` 写在 `WHERE embedding <=> q < 0.6` 里，是在 Doubao 1024 维几何上校准出来的。

### 3.2 阈值可复用性才是决定项

- `halfvec(4000)`：维度 4000/4096（97.7%）+ fp16 量化，距离偏差在 `1e-3` 量级，`0.6` 与 `score = 1 - distance` 都可以原样复用；且**精确重排用的是 4096 全量距离**，闸门语义与今天完全一致。
- `vector(1024)`：截断改变方向与距离分布，`0.6` 必须重标定；标定错的表现是「不报错、指标慢慢掉」，属于最难排查的一类故障。省下的 4 KB/行与 9 ms 延迟换不来这个风险。

### 3.3 速度不是约束

向量通道只出 20 条；开启重排时整条链路是秒级 LLM，14 ms 与 5 ms 的差异在端到端 P95 里看不见。延迟验收只针对向量通道那条 SQL（§10）。

### 3.4 存储与索引内存

存储差 4 KB/行在 10 万行是 400 MB，但真正吃内存的是 HNSW 索引本体（约 1.2–1.5× 原始向量）：20k ≈ 200–250 MB，100k ≈ 1–1.2 GB，两种方案都要靠 RAM 才能保持 14 ms 量级。因此存储不是选型的分水岭，且 100k 行量级要单独做内存预算（§14）。

## 4. 数据模型与物理隔离

### 4.1 维度规则（渲染期决定，应用只看结果）

| `LLM_EMBED_DIMS` | 影子列 | ANN 索引 | 行为 |
|---|---|---|---|
| ≤ 2000（托管 1024） | **不生成** | 用既有 `idx_*_embedding`（渲染脚本已保留） | 与今天完全一致 |
| 2001–4000（如 3072） | `halfvec(DIMS)`，**无截断** | `idx_*_embedding_ann` | 精确等价于原列（只多一次 fp16 量化） |
| > 4000（如 4096） | `halfvec(4000)`，截断 `4000/DIMS` | `idx_*_embedding_ann` | 截断比例写入启动日志 |

4096 落在第三行：截断 96 维。

### 4.2 文件落点与渲染点

| 对象 | 位置 | 是否生成物 |
|---|---|---|
| 影子列 + 变换函数 + 触发器 | `deploy/db/local/ann-shadow.sql`（新增） | 否，手写 |
| 建索引 / 回填脚本 | `deploy/db/local/ann-index.sql`（新增） | 否，手写，运维手动执行 |
| 渲染与纳入逻辑 | `deploy/db/render-initdb.sh`（追加条件分支） | 否，手写 |
| 建库 SQL、`schema.ts` | **不动** | 是 |

渲染点具体形态（实现轮照此改）：

1. `render-initdb.sh` 读两个变量：`LLM_EMBED_DIMS`（已有）与 `EMBED_ANN_SHADOW`（新增，缺省 `off`）。
2. 判定：`EMBED_ANN_SHADOW=on && LLM_EMBED_DIMS > 2000` 时，把 `local/ann-shadow.sql` 纳入 `FILES` 列表末尾（`03-triggers.sql` 之后），并对片段做两处替换：`__ANN_DIMS__` → `min(DIMS, 4000)`、`__ANN_TYPE__` → `halfvec(<ANN_DIMS>)`。
3. `--list` 是回放顺序单点（`initdb-render.sh` 与 `scripts/selfhost/verify-db-replay.mjs` 都调它），条件纳入后两处自动同步，不需要第二份清单。
4. 维度 ≤ 2000 或开关 off 时**不纳入**，渲染日志打印原因（`影子列不适用：维度 ≤ 2000，使用原列索引` / `影子列未启用（EMBED_ANN_SHADOW=off）`）。
5. **compose 的 db 服务必须也拿到 `EMBED_ANN_SHADOW`**：initdb 在 db 容器里跑，只给 app 传这个变量会导致「应用以为开着、库里没有列」。这是实现轮最容易漏的一处。

### 4.3 为什么不能进生成物

- `deploy/db/00..04` 由 `scripts/selfhost/check-db-render.mjs` 从托管元数据快照生成，写进 `01-tables.sql` 就等于**托管库多一列**，托管零影响直接破功，且下次重导出会被覆盖；
- `server/database/schema.ts` 同理是平台生成物，且它决定 drizzle 的类型面；影子列属于物理优化，不属于数据契约；
- 因此所有影子列访问走 raw SQL，集中在 `server/modules/ai-providers/embedding-ann.service.ts`（新增），文件头一条常量门控，托管分支永远走不到。

## 5. 触发器与写入零改动

### 5.1 覆盖的写路径

| 路径 | 是否被覆盖 | 说明 |
|---|---|---|
| `EmbeddingHelperService.backfillViaProvider`（扫描补齐） | 是 | `UPDATE ... SET embedding = $1` 触发 |
| `EmbeddingHelperService.refreshTable`（原地重生成） | 是 | 同上 |
| retain 后的 `EMBED_SWEEP` 扫描 | 是 | 同一批量 UPDATE 路径 |
| 整库导入 `bank-import` | 是 | 行插入后由扫描补齐时触发 |
| 运维手工 psql 改向量 | 是 | 触发器兜住 |

结论：应用侧写入代码 **0 处改动**，这也是选触发器而不是「三处应用代码各写一遍」的理由——三处里只要有一处漏写，症状是「大部分行能召回、少数行永不进 ANN 候选」，且没有任何报错。

### 5.2 命名陷阱：必须叫 `tg_zz_*`

PostgreSQL 对同一表的多个 `BEFORE ROW` 触发器按**名字字典序**依次执行。

- 宿主托管侧的嵌入触发器是 `tg_world_facts_embedding` / `tg_experiences_embedding` / `tg_observations_embedding`（`tg_*_embedding`）。
- 若影子触发器命名为 `tg_memory_ann_shadow`，`m < o/e/w`，它会**先于** `tg_*_embedding` 执行。
- **当前自部署路径下这不构成 bug**：自部署没有 `rds_ai`，向量是应用显式 `SET embedding = ...` 进来的，`BEFORE` 阶段 `NEW.embedding` 已是新值，顺序无关。
- **但一旦有人启用 rds_ai（或未来把「DB 侧算向量」接回自部署）**，`NEW.embedding` 在嵌入触发器执行前还是旧值/NULL，影子列会被固化成 NULL 或滞后值，且没有任何报错——只表现为「新记忆永远不进向量通道」。
- 因此命名规则不是修当前 bug，而是**消除一个零成本的顺序假设**：统一 `tg_zz_<table>_ann_shadow`，字典序稳定排在 `tg_*_embedding` 之后。

### 5.3 NULL 语义

`embedding IS NULL`（降级行、尚未扫描的新行）时影子列同步置 NULL；HNSW 索引天然跳过 NULL，查询侧再加 `AND embedding_ann IS NOT NULL` 显式过滤，避免 `LIMIT` 被 NULL 行占位。

## 6. 查询形态

### 6.1 单表 SQL（三表各一次，并行执行）

```sql
-- $1 = bankId 数组，$2 = 查询向量（4096 维全量字面量），$3 = ANN 候选数 K
SELECT id, content, exact_distance
FROM (
  SELECT id, content, embedding <=> $2::vector AS exact_distance
  FROM (
    SELECT id, content, embedding
    FROM world_facts
    WHERE bank_id = ANY($1::text[])
      AND embedding_ann IS NOT NULL
    ORDER BY embedding_ann <=> fn_memory_ann_shadow($2::vector)   -- 与写入侧同一函数
    LIMIT $3
  ) ann
  WHERE embedding <=> $2::vector < 0.6                            -- 既有硬闸，作用在 4096 全量距离上
) reranked
ORDER BY exact_distance
LIMIT 20;
```

要点：

- **一个查询向量参数**，ANN 侧由 `fn_memory_ann_shadow()` 派生，与触发器调用同一个函数 → 写入/查询口径不可能漂移（这是把变换做成 DB 函数而不是应用侧复制两行代码的原因）。
- **阈值与出口分数不变**：`0.6` 与 `1 - distance` 都作用在 4096 全量距离上，不需要重标定；1024 方案恰恰做不到这一点。
- 三层子查询的 `LIMIT 20` 与现状 `VECTOR_LIMIT` 对齐，`score = max(0.01, 1 - distance)` 由 TS 侧沿用现有逻辑。
- 若 `EXPLAIN` 显示没走索引（`fn_...` 被判定为非 immutable 时会发生），实现轮的备选是**在应用侧调同一函数算一次半精度字面量**传入（函数仍单点），此时右操作数是常量，必定走索引。两种形态二选一，不许各写一份变换。

### 6.2 运行参数

参数分两类：**库级固化**（建库时写入，所有连接生效，不能留给运维自己发现）与**查询时事务级**（只包住 ANN 查询）。

#### 6.2.1 库级固化（`initdb` + compose 默认值，`deploy/db/local/plan-settings.sql`）

| 参数 | 值 | 为什么必须固化 |
|---|---|---|
| `random_page_cost` | **1.1** | 实测：默认 4 时 planner 选 `bank_id` btree + Sort **1518 ms**；设 1.1 后走 HNSW **13.0 ms**。相差两个数量级，且不设时**不报错、只是慢** |
| `effective_cache_size` | 物理内存 50–75%（缺省 `4GB`） | 与上一项共同决定 planner 是否认为随机 IO 可接受；只调一个不稳定 |

固化方式：`ALTER DATABASE <当前库> SET ...`，在 initdb 回放末尾执行（`deploy/db/local/plan-settings.sql`，用 `\gexec` 取 `current_database()`，无需传库名），compose 用 `PG_RANDOM_PAGE_COST` / `PG_EFFECTIVE_CACHE_SIZE` 覆盖缺省值。**已有数据卷的部署不会重跑 initdb**，需手工执行同一个文件一次（幂等，重复执行等于重设）。

说明：`ALTER DATABASE ... SET` 只对**新连接**生效，所以必须放在应用启动之前（initdb 天然满足）；应用侧连接池新建连接会自动继承，不需要改连接串。

#### 6.2.2 查询时事务级（只包住 ANN 那条查询）

| 参数 | 建议值 | 作用 |
|---|---|---|
| `hnsw.ef_search` | 100（100–200 调） | 候选质量；默认 40 偏小 |
| `hnsw.iterative_scan` | `relaxed_order` | 大库/高占比下的后过滤补全，pgvector ≥ 0.8 |
| `hnsw.max_scan_tuples` | 20000（默认），大表再抬 | 迭代扫描上限，抬升换召回、耗延迟 |

三条关键解释：

- **`enable_seqscan=off` 不是解药**。实测第一组就是反例：设了它仍然走 `idx_*_bank` + Sort（1518 ms）。它只能排除「全表扫描」这一种错误计划，排不掉「btree + Sort」。要强制走 HNSW 只有两条路：改 `random_page_cost`（正解）、或 `enable_sort=off`（**仅诊断用**，会让所有排序查询失去排序路径，禁止进生产配置）。
- **`iterative_scan` 是补全项，不是首选修复**。目标库占 4% 时 planner 走 btree + Sort，63 ms、结果与 exact top20 完全一致，后过滤问题根本不会触发；只有大库 + 高占比（planner 选 HNSW 且过滤选择性高）时才需要它。顺序是「先保证走 HNSW，再谈补全」。`relaxed_order` 允许轻微乱序，对本场景零代价（后面还有 4096 精确重排）；pgvector < 0.8 无此参数，降级为「K 放大 3–4 倍 + trace 标 `annShortfallRisk`」。
- **禁止会话级 `SET`**：drizzle 是长连接池，一次 `SET` 会残留到该连接后续所有查询，症状是「某个无关页面突然变慢」且看不出与本次改动的关系。查询级参数一律 `SET LOCAL` 包在事务里；库级参数走 `ALTER DATABASE SET`。

### 6.3 计划判定（建索引后的固定义务，不是可选调优）

建完索引必须按顺序做完这四步，缺一步就可能白建：

1. `ANALYZE` 三张表；
2. 确认库级参数已生效：`SHOW random_page_cost` = `1.1`、`SHOW effective_cache_size` = 目标值（**新连接**才看到，老连接需重连）；
3. `EXPLAIN (ANALYZE, BUFFERS)` 跑两种形态：**最大库**（占比 > 50%）与**小库**（占比 3–5%）；
4. 按期望计划判定（下表），不符则先修参数，不要先改 SQL。

| 场景 | 期望计划 | 说明 |
|---|---|---|
| 大库（> 50%）/ 单库部署 | `Index Scan using idx_*_embedding_ann` | 若仍 Seq Scan 或 btree + Sort → `random_page_cost` 未生效 |
| 小库（3–5%） | `Index Scan using idx_*_bank` + Sort，或 HNSW | 两者都可接受；实测 btree 路径 63 ms、top20 重合 20/20 |

`enable_sort=off` 只在诊断「到底能不能走 HNSW」时临时用，确认后立即退出会话；不得写进任何持久配置。

## 7. 导入导出与契约

约束 C3：**导出的 JSON 不能带 `embeddingAnn`，导入遇到该字段必须忽略**，否则自部署导出的文件里有托管不认识的字段（反向同理，托管导出被自部署导入时也不能因缺字段报错）。

实现要点（实现轮第一步先核对现状，再补断言）：

1. `server/modules/memory/export.service.ts`：导出分类固定为 `profile / networks / graph / skills`，构建对象时**不新增任何向量字段**；在文件头注释标注「影子列不属契约」。核对点：确认现有导出载荷确实不含向量列（`shared/api.interface.ts` 的导出类型里没有 embedding 字段），若已含则本次一并移除。
2. `server/modules/memory/bank-import.service.ts`：DTO/校验遇到 `embeddingAnn` 静默忽略（计入 `ignoredFields` 并 warn 一次，不要静默到无法发现），不写入、不因未知字段 400。
3. 单测 `server/tests/ann-shadow-contract.test.ts`：用一个小 bank 的导出结果断言 `JSON.stringify(payload).includes('embeddingAnn') === false`；再断言导入一个带 `embeddingAnn` 的载荷成功且库内该列为 NULL（由触发器/扫描补齐）。

## 8. 建索引与一次性回填（运维手册）

### 8.1 前提参数

| 项 | 值 | 说明 |
|---|---|---|
| `maintenance_work_mem` | 128–256 MB | 512 MB 会触发共享内存不足 |
| `max_parallel_maintenance_workers` | 0 | **真正的 OOM 源**：并行 worker 申请动态共享内存撞 `/dev/shm` |
| 容器 `/dev/shm` | `shm_size: 512m` | compose 已加；不加则上面的问题会复现 |
| `ef_construction` / `m` | 64 / 16 | 默认值，2 万行 9 分钟量级 |
| `random_page_cost` / `effective_cache_size` | 1.1 / 内存 50–75% | **不属于建索引参数，但建完必须已生效**（见 §8.4） |

### 8.2 回填（可在线上跑，幂等）

```sql
-- 每批 2000 行；重复执行只补 NULL 行
WITH batch AS (
  SELECT id FROM world_facts
  WHERE embedding IS NOT NULL AND embedding_ann IS NULL
  LIMIT 2000
)
UPDATE world_facts t
   SET embedding_ann = fn_memory_ann_shadow(t.embedding)
  FROM batch
 WHERE t.id = batch.id;
```

三张表循环执行直到影响行数为 0。实测 2 万行约 6 秒；10 万行估 30 秒左右。回填与写入可并发（触发器只写单行，回填的 `WHERE ... IS NULL` 保证不覆盖新写入）。

### 8.3 建索引两条路径

**路径 A：`CREATE INDEX CONCURRENTLY`（默认推荐，不阻塞写入）**

```sql
SET maintenance_work_mem = '256MB';
SET max_parallel_maintenance_workers = 0;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_world_facts_embedding_ann
  ON world_facts USING hnsw (embedding_ann halfvec_cosine_ops)
  WITH (m = 16, ef_construction = 64);
```

- **不能在事务里**：`CONCURRENTLY` 不允许在事务块内执行。用 `psql -f` 直接跑，不要包进 `BEGIN/COMMIT`，也不要放进应用的事务封装。
- **失败会留 INVALID 索引**：中断后索引存在但 `indisvalid = false`，查询用不了、写入还要维护它。必须 `DROP INDEX CONCURRENTLY idx_...` 后重试，不能 `REINDEX` 期望自动修复。
- 建完执行 `ANALYZE <table>`。

**路径 B：维护窗口非并发建（更快，独占写）**

去掉 `CONCURRENTLY`，其余相同；适合首次上线、库还没接入业务写入的时点。

建完核对：

```sql
SELECT c.relname, i.indisvalid, pg_size_pretty(pg_relation_size(c.oid)) AS size
FROM pg_index i
JOIN pg_class c ON c.oid = i.indexrelid
WHERE c.relname LIKE 'idx_%_embedding_ann';
```

三条都应为 `indisvalid = true`，并记录 size 作为内存预算依据。

### 8.4 建完必须固化计划参数（否则索引白建）

索引建好 ≠ 会被使用。实测：默认参数下 planner 走 `idx_*_bank` + Sort（1518 ms），完全绕开 13 ms 的 HNSW，**不报错**。因此把这一步写成建索引流程的固定第 4 步：

```sql
-- deploy/db/local/plan-settings.sql（initdb 已自动执行；已有数据卷手工执行一次）
SELECT format('ALTER DATABASE %I SET random_page_cost = %s', current_database(), 1.1) \gexec
SELECT format('ALTER DATABASE %I SET effective_cache_size = %L', current_database(), '4GB') \gexec
```

- 生效范围：**新连接**。应用重启后自动继承；`psql` 手工验证要重开连接才看得到。
- 幂等：重复执行等于重设，不会报错。
- `effective_cache_size` 缺省 `4GB`，按物理内存 50–75% 通过 `PG_EFFECTIVE_CACHE_SIZE` 覆盖。
- 验证：`SHOW random_page_cost` + §6.3 的两种库占比 `EXPLAIN`。

## 9. 自检与可观测

### 9.1 启动期三条断言

| 形态 | 条件 | 行为 |
|---|---|---|
| 托管（`AI_PROVIDER != openai-compat`） | 恒成立 | 打印一次 `ANN shadow: disabled (provider=hosted)`，不查任何影子对象 |
| 自部署 + `EMBED_ANN_SHADOW` 未开 | — | 打印 `ANN shadow: disabled (EMBED_ANN_SHADOW=<实际读到的原始值>)`（未设置时为「EMBED_ANN_SHADOW 未设置（默认 off）」），向量通道走 exact |
| 自部署 + `EMBED_ANN_SHADOW=on` | `LLM_EMBED_DIMS ≤ 2000` | 打印 `ANN shadow: n/a (dims ≤ 2000, 使用原列索引)`，不查影子对象 |
| 自部署 + `EMBED_ANN_SHADOW=on` | `DIMS > 2000` 且缺 `embedding_ann` 列 | **进程直接退出**（列是纯 DDL 错误，建库就没走对） |
| 自部署 + `EMBED_ANN_SHADOW=on` | 库内无向量 | 打印 `enabled（表内暂无向量，跳过计划断言）` 并继续启动（开箱体验） |
| 自部署 + `EMBED_ANN_SHADOW=on` | 有向量且 `pg_indexes` 无有效 `idx_%_embedding_ann` | 打印**告警**（不退出）：说明运行期已退回精确扫描、执行 `ann-index.sql` 后重启才生效 |
| 自部署 + `EMBED_ANN_SHADOW=on` | 库级 `random_page_cost` ≠ 1.1（读 `pg_db_role_setting`） | 打印告警并给出 §8.4 的修法；`ANN_SHADOW_STRICT=true`（缺省）时退出 |

#### 9.1.1 计划断言（不再断言 GUC 被设过）

实测证明「设了 `enable_seqscan=off`」与「真的走 HNSW」是两件事（前者仍 1518 ms）。因此自检**只认计划**：

1. 取该库最大 `bank_id` 的行数与全表行数，算出占比；
2. 用一条真实存在的向量（`SELECT embedding FROM world_facts WHERE embedding IS NOT NULL LIMIT 1`）作查询，对该库跑 `EXPLAIN`（不 `ANALYZE`，只做规划，开销可忽略）；
3. 判定：
   - 占比 > 50% 或单库部署 → 计划必须出现 `Index Scan using idx_*_embedding_ann`；出现 `Seq Scan` 或 `idx_*_bank` + `Sort` 即视为失败；
   - 占比 3–5% → 允许 `idx_*_bank` + `Sort`（实测 63 ms、结果与 exact top20 一致），但必须打印实际选取的计划与耗时预估，供人工核对；
4. 失败处置：打印完整 plan、`SHOW random_page_cost`、`SHOW effective_cache_size`，并给出 `deploy/db/local/plan-settings.sql` 指引；`ANN_SHADOW_STRICT=true` 时退出（缺省），设 `false` 只告警。

落点：`server/modules/ai-providers/ann-shadow.check.ts`（新增），由 `server/main.local.ts` 在既有 `embedding-contract.check.ts` 之后调用；与三方探测同一套「宁可起不来，不要静默退化」的策略。**启动期不执行任何 `SET`**（会话级设置会污染连接池），只读 `SHOW` 与 `EXPLAIN`。

### 9.2 一致性探针（启动一次或 `/ops` 手动）

采样 50 行做 2500 对交叉比较，断言截断+fp16 引起偏差在阈值内：

```sql
SELECT count(*) AS pairs,
       count(*) FILTER (WHERE abs(d_full - d_ann) > 0.05) AS mismatches
FROM (
  SELECT a.embedding <=> b.embedding AS d_full,
         a.embedding_ann <=> fn_memory_ann_shadow(b.embedding) AS d_ann
  FROM (SELECT embedding, embedding_ann FROM world_facts
        WHERE embedding IS NOT NULL AND embedding_ann IS NOT NULL LIMIT 50) a
  CROSS JOIN (SELECT embedding FROM world_facts
              WHERE embedding IS NOT NULL LIMIT 50) b
) s;
```

`mismatches > 0` → error 日志 + 计数透出；`embedding_ann` 与 `embedding` 的 NULL 行数差应为 0（`count(embedding) FILTER (WHERE embedding_ann IS NULL)` = 0）。

### 9.3 召回 trace 增字段

`recall` 的 trace 增 `annUsed`（走 ANN 还是 exact）与 `annShortfallRisk`（迭代扫描不可用或 `scannedTuples` 触顶）。这是「多租户少召回」唯一的可观测信号，不加等于关灯开车。

## 10. 验收表

数据构造：2 万行压测库，**目标库只占全表 3–5%**（否则过滤短召回测不出来）；先 `ANALYZE`。

| 维度 | 指标 | 门槛 | 测法 |
|---|---|---|---|
| 延迟 | 向量通道单条 SQL（三表并行合计）P95 | **< 50 ms** | ≥ 200 次采样；热缓存与冷缓存分开记录；不量整个 `/recall`（含 LLM 重排是秒级，会掩盖问题） |
| 召回 | ANN+精确重排 vs exact 4096 全表扫描的 `recall@5` | **差 ≤ 1pp** | 评测库先重嵌为 4096；同口径各跑 3 次，`scripts/eval-recall.mjs --out` + `scripts/eval/lib/paired-compare.mjs`（仅开发仓）看 ties 比例 |
| 召回（附加） | `MRR` | 不劣化 | 同上 |
| 托管零影响 | ① 库内无 `embedding_ann` 列 ② `pg_indexes` 无 `idx_%_embedding_ann` ③ 评测集逐题结果与改前**逐位一致 ×3** ④ 启动日志含 `ANN shadow: disabled` | 全部满足 | 托管库跑一遍评测 + 启动日志断言 |
| 计划（大库 > 50% / 单库） | `EXPLAIN (ANALYZE)` 含 `Index Scan using idx_*_embedding_ann`，且 `SHOW random_page_cost = 1.1` | 必须 | `ANALYZE` 后复跑；不符先修参数 |
| 计划（小库 3–5%） | `idx_*_bank` + Sort 或 HNSW 均可，P95 ≤ 100 ms 且 top20 与 exact 重合 20/20 | 必须 | 实测基线 63 ms |
| GUC 固化 | `pg_db_role_setting` 中该库有 `random_page_cost=1.1`、`effective_cache_size=<目标>` | 必须 | 新连接 `SHOW` |
| 一致性 | §9.2 探针 `mismatches = 0`，NULL 差 = 0 | 必须 | 启动自检 + `/ops` |

只卡延迟可以通过「把 K 调到 20」作弊，所以召回那栏是方案成立的必要条件。

## 11. 回滚与恢复

### 11.1 关闭（保留数据）

1. `.env` 设 `EMBED_ANN_SHADOW=off`，重启 app；
2. 立即回到 exact 4096 扫描（1.3–1.9 s/2 万行），数据无损，影子列留空不影响任何读写；
3. `docker compose` 中 db 的 `EMBED_ANN_SHADOW` 也设为 off（否则下次空卷重建仍会建列）。

### 11.2 彻底清理（顺序不能颠倒）

```sql
DROP INDEX CONCURRENTLY IF EXISTS idx_world_facts_embedding_ann;   -- 先索引
DROP TRIGGER IF EXISTS tg_zz_world_facts_ann_shadow ON world_facts;
DROP FUNCTION IF EXISTS fn_memory_ann_shadow_apply();
DROP FUNCTION IF EXISTS fn_memory_ann_shadow(vector);
-- 观察 7 天后再删列（删列会一并删掉依赖它的索引，且不可逆）
ALTER TABLE world_facts DROP COLUMN IF EXISTS embedding_ann;
```

### 11.3 索引建坏

| 症状 | 判据 | 处置 |
|---|---|---|
| 建索引中断 | `pg_index.indisvalid = false` | `DROP INDEX CONCURRENTLY` → 重试；连续 2 次失败改用路径 B |
| 重启后写入变慢 | 存在 INVALID 索引（写入仍维护） | 同上 |
| 计划不走索引 | `EXPLAIN` 显示 Seq Scan | `ANALYZE` → `random_page_cost=1.1` → 仍不行则 ANN 事务内 `SET LOCAL` |
| 召回明显变少 | trace `annShortfallRisk=true` | 确认 `iterative_scan` 生效（pgvector 版本）；或临时把 K ×4 |

回滚后重新开启：只需重跑 §8.2 回填（幂等）与 §8.3 建索引，触发器若在则不必重建。

计划参数**不随回滚撤销**：`random_page_cost=1.1` 对无 HNSW 的查询也无害（SSD 上更接近真实代价），保留即可；确需恢复缺省：

```sql
SELECT format('ALTER DATABASE %I RESET random_page_cost', current_database()) \gexec
SELECT format('ALTER DATABASE %I RESET effective_cache_size', current_database()) \gexec
```

## 12. 与「超时分级 / `finish_reason` 改造」的先后依赖

**必须先做超时分级与截断识别，再做影子列**，理由三条（都与数据质量直接相关）：

1. **重嵌期间写入密集**：启用 4096 意味着一次全量重嵌（1.7k 条几分钟，10 万行按小时排），期间 `embedding` 频繁更新 → 触发器持续写影子列。若同一时段 consolidate/reflect 还在用 120 s 单点超时打同一端点（18 tok/s），大量调用会超时、重试，把端点占满，重嵌排队 → 影子列 NULL 比例上升，而症状会被误读成「影子列实现有问题」。
2. **截断会污染数据**：18 tok/s 下提取/整合很容易撞 `max_tokens`，返回 `finish_reason: length` 时 JSON 是残的，现有实现会落到降级/分诊失败；不先识别截断，就无法区分「模型输出被截断」与「影子列回填异常」两类日志。
3. **参数要一次配对**：embedding 与 chat 共用端点但接口不同（`/embeddings` vs `/chat/completions`），超时/重试要分开配（建议 embedding 30 s + 重试，chat 按任务分级：提取/整合/反思长，分类/去重短），否则重嵌会挤掉在线召回。

因此实施顺序：**① 超时分级 + `finish_reason` 识别 → ② 影子列（本文）→ ③ 索引与压测**。两件事改的文件基本不重叠（`ai.service.ts` / `openai-compat-llm.provider.ts` vs `embedding-ann.service.ts` / `channel-vector.ts`），但发布节奏必须串行。

## 13. 工作量评估

| 文件 | 动作 | 处数 | 估算行数 | 备注 |
|---|---|---|---|---|
| `deploy/db/local/ann-shadow.sql` | 新增 | 1 | 70 | 含维度断言与三个触发器 |
| `deploy/db/local/ann-index.sql` | 新增 | 1 | 45 | 回填 + 两条建索引路径注释 |
| `deploy/db/local/plan-settings.sql` | 新增 | 1 | 25 | 库级 `random_page_cost` / `effective_cache_size`（initdb 无条件纳入） |
| `deploy/db/render-initdb.sh` | 改 | 4 | +30 | 新变量、无条件纳入 plan-settings、子目录输出、日志 |
| `scripts/selfhost/verify-db-replay.mjs` | 改 | 3 | +35 | 4096 + shadow 时断言列/触发器存在、索引为 0；断言 GUC 已固化 |
| `scripts/lib/db-export/templates.mjs` | 改 | 2 | +22 | 更新 >2000 行文案 + 新增指向本文的段落（`deploy/db/README.md` 是生成物） |
| `deploy/db/README.md` | 重生成 | 1 | ~ | 由导出器产出，不手改 |
| `deploy/docker/README.md` | 改 | 2 | +28 | 维度表文案 + 影子列运维段 |
| `deploy/docker/docker-compose.yml` | 改 | 2 | +8 | `shm_size: 512m` + `EMBED_ANN_SHADOW` + 两个计划参数 |
| `deploy/docker/env.example` | 改 | 1 | +9 | 影子列开关、计划参数与注释 |
| `server/modules/ai-providers/embedding-ann.service.ts` | 新增 | 1 | 170 | 配置、索引探测、ANN SQL、一致性探针 |
| `server/modules/memory/recall/channel-vector.ts` | 改 | 3 | ~50 改动 | 二选一路径 + trace 字段 |
| `server/modules/ai-providers/ann-shadow.check.ts` | 新增 | 1 | 90 | 启动四条断言 |
| `server/main.local.ts` | 改 | 1 | +6 | 挂自检 |
| `server/modules/memory/export.service.ts` | 改 | 1 | +6 | 注释 + 不新增字段 |
| `server/modules/memory/bank-import.service.ts` | 改 | 1 | +10 | 忽略 `embeddingAnn` + warn |
| `server/tests/ann-shadow-contract.test.ts` | 新增 | 1 | 80 | 导出无字段 / 导入忽略 |
| `server/tests/ann-shadow-sql.test.ts` | 新增 | 1 | 70 | 变换口径与 SQL 形态（纯函数级） |
| `client/src/version-notes/index.ts` + `client/src/version-notes/index.ts` | 新增 | 2 | +60 | 版本说明（实现轮） |

合计约 **18 个文件、25 处改动、680–780 行**（含测试与部署资产，不含本文）。

**必须真实数据才能定的参数**（不要拍脑袋写死）：

| 项 | 为什么需要实测 | 建议探索范围 |
|---|---|---|
| ANN 候选 K | 受库占比与 `0.6` 闸门通过率共同影响 | 50 / 100 / 200 |
| `ef_search` | 与 K 共同决定召回，抬太高白耗延迟 | 40 / 100 / 200 |
| `max_scan_tuples` | 只在过滤选择性高时才起作用 | 20k / 100k |
| 4000 截断是否够（兜底 1024 判定） | 若 recall@5 差 > 1pp 需重新评估 | — |
| 大库（> 50%）下的 HNSW 延迟 | 已验小库 63 ms；大库与单库部署还没测过 P95 | 20k / 100k |
| `iterative_scan` 真正触发的边界 | 4% 时 planner 不走 HNSW，需构造 30–70% 占比才看得到后过滤 | 30% / 50% / 70% |
| 索引内存与大表延迟 | 100k 行是否仍 < 50 ms，受 RAM 影响 | 20k / 100k |
| 回填与建索引时长在客户机型 | 决定是否必须低峰窗口 | — |

已由客户端实测消掉的不确定项：`random_page_cost=1.1` + `effective_cache_size` 足以让 planner 选 HNSW（13.0 ms）；4% 库占比下 btree + Sort 是合理计划（63 ms、top20 全对），不需要强行纠正。

## 14. 待验证清单（客户侧压测轮）

1. 2 万行 + 目标库占 3–5%，分别测 `iterative_scan = off / relaxed_order` 的候选命中数与 P95 → 量化后过滤严重程度；
2. `EXPLAIN (ANALYZE, BUFFERS)` 记录 Seq Scan 与 Index Scan 两种计划的实际落点（`random_page_cost=1.1` 是否足够）；
3. 索引构建时间与峰值内存（`maintenance_work_mem=128/256`、`max_parallel_maintenance_workers=0`）；
4. 索引 size / 表 size / 可用内存三者比值，给出 10 万行是否仍需 1024 的结论；
5. 同口径评测：exact4096 / halfvec4000+重排 / 1024 截断+重排 各 3 次，落 评测基线。

## 附录 A：`deploy/db/local/ann-shadow.sql`（完整骨架，待评审）

```sql
-- =====================================================================
-- deploy/db/local/ann-shadow.sql — 自部署专属：超长嵌入维度的 ANN 影子列
--
-- 纳入条件（render-initdb.sh 判定）：EMBED_ANN_SHADOW=on 且 LLM_EMBED_DIMS > 2000
-- 渲染占位符：
--   __ANN_DIMS__  影子列维度 = min(LLM_EMBED_DIMS, 4000)
--   __ANN_TYPE__  影子列完整类型 = halfvec(<ANN_DIMS__>)
--
-- 本文件不是 deploy/db/*.sql 生成物，不进 server/database/schema.ts；
-- 回放顺序：紧跟 03-triggers.sql 之后（先有列，再有触发器）。
-- 设计依据：docs/embedding-ann-shadow-design.md
-- =====================================================================

\echo '[ann-shadow] 影子列维度 __ANN_DIMS__（原列维度 __EMBED_DIMS__）'

-- 1) 影子列（可空；不参与导出/导入契约）
ALTER TABLE world_facts  ADD COLUMN IF NOT EXISTS embedding_ann __ANN_TYPE__;
ALTER TABLE experiences  ADD COLUMN IF NOT EXISTS embedding_ann __ANN_TYPE__;
ALTER TABLE observations ADD COLUMN IF NOT EXISTS embedding_ann __ANN_TYPE__;

-- 2) 维度断言：换维度重建时若 IF NOT EXISTS 静默跳过，必须由这里 fail-loud
DO $do$
DECLARE
  tbl text;
  actual text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['world_facts', 'experiences', 'observations'] LOOP
    SELECT format_type(a.atttypid, a.atttypmod) INTO actual
      FROM pg_attribute a
     WHERE a.attrelid = tbl::regclass
       AND a.attname = 'embedding_ann'
       AND NOT a.attisdropped;
    IF actual IS DISTINCT FROM '__ANN_TYPE__' THEN
      RAISE EXCEPTION '[ann-shadow] %.embedding_ann 实际类型为 %，期望 %；换维度必须先清理影子列',
        tbl, coalesce(actual, '不存在'), '__ANN_TYPE__';
    END IF;
  END LOOP;
END
$do$;

-- 3) 变换函数：写入触发器与查询 SQL 的唯一实现（禁止应用侧复制）
CREATE OR REPLACE FUNCTION fn_memory_ann_shadow(embedding vector)
RETURNS halfvec
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT (subvector($1, 1, __ANN_DIMS__))::halfvec
$$;

COMMENT ON FUNCTION fn_memory_ann_shadow(vector) IS
  'ANN 影子向量：取前 __ANN_DIMS__ 维并降为 halfvec；触发器与查询共用，保证口径一致';

-- 4) 触发器函数（三表共用；embedding 为 NULL 时影子列同步 NULL）
CREATE OR REPLACE FUNCTION fn_memory_ann_shadow_apply()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.embedding_ann := fn_memory_ann_shadow(NEW.embedding);
  RETURN NEW;
END
$$;

-- 5) 触发器：名字必须 tg_zz_*，字典序排在 tg_*_embedding 之后（见设计文档 §5.2）
DROP TRIGGER IF EXISTS tg_zz_world_facts_ann_shadow ON world_facts;
CREATE TRIGGER tg_zz_world_facts_ann_shadow
  BEFORE INSERT OR UPDATE OF embedding ON world_facts
  FOR EACH ROW EXECUTE FUNCTION fn_memory_ann_shadow_apply();

DROP TRIGGER IF EXISTS tg_zz_experiences_ann_shadow ON experiences;
CREATE TRIGGER tg_zz_experiences_ann_shadow
  BEFORE INSERT OR UPDATE OF embedding ON experiences
  FOR EACH ROW EXECUTE FUNCTION fn_memory_ann_shadow_apply();

DROP TRIGGER IF EXISTS tg_zz_observations_ann_shadow ON observations;
CREATE TRIGGER tg_zz_observations_ann_shadow
  BEFORE INSERT OR UPDATE OF embedding ON observations
  FOR EACH ROW EXECUTE FUNCTION fn_memory_ann_shadow_apply();

-- 6) 刻意不在此建 HNSW 索引：
--    2 万行 ≈ 9 分钟，且需 maintenance_work_mem / max_parallel_maintenance_workers 调参；
--    由运维在低峰执行 deploy/db/local/ann-index.sql。
--    存量回填同理（initdb 阶段表为空，回填无意义）。
```

## 附录 B：`deploy/db/local/ann-index.sql`（运维手动执行）

```sql
-- 手动执行：psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/db/local/ann-index.sql
-- 不要放进 initdb，不要包在 BEGIN/COMMIT 里（CONCURRENTLY 不允许事务块）。
\set ON_ERROR_STOP on

-- 0) 前置：pgvector 版本（halfvec ≥ 0.7；iterative_scan ≥ 0.8）
SELECT extversion AS pgvector_version FROM pg_extension WHERE extname = 'vector';

-- 1) 建索引参数（会话级，只影响本 psql 连接）
SET maintenance_work_mem = '256MB';
SET max_parallel_maintenance_workers = 0;

-- 2) 并发建索引（三条；失败留 INVALID 索引 → 先 DROP INDEX CONCURRENTLY 再重试）
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_world_facts_embedding_ann
  ON world_facts USING hnsw (embedding_ann halfvec_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_experiences_embedding_ann
  ON experiences USING hnsw (embedding_ann halfvec_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_observations_embedding_ann
  ON observations USING hnsw (embedding_ann halfvec_cosine_ops)
  WITH (m = 16, ef_construction = 64);

ANALYZE world_facts;
ANALYZE experiences;
ANALYZE observations;

-- 3) 验收：三条均 indisvalid = true，并记录 size 作内存预算
SELECT c.relname, i.indisvalid, pg_size_pretty(pg_relation_size(c.oid)) AS size
FROM pg_index i
JOIN pg_class c ON c.oid = i.indexrelid
WHERE c.relname LIKE 'idx_%_embedding_ann'
ORDER BY c.relname;
```

建完索引必须紧接着固化计划参数（否则实测 1518 ms，索引不被选中）：

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/db/local/plan-settings.sql
psql "$DATABASE_URL" -c 'show random_page_cost' -c 'show effective_cache_size'  # 新连接才看得到
```

存量回填（若在建索引前需要先回填，三表各跑一遍直到影响行数为 0）：

```sql
WITH batch AS (
  SELECT id FROM world_facts
  WHERE embedding IS NOT NULL AND embedding_ann IS NULL
  LIMIT 2000
)
UPDATE world_facts t
   SET embedding_ann = fn_memory_ann_shadow(t.embedding)
  FROM batch
 WHERE t.id = batch.id;
```

## 附录 C：查询与自检 SQL

查询（三表各一次，并行）：

```sql
SELECT id, content, exact_distance
FROM (
  SELECT id, content, embedding <=> $2::vector AS exact_distance
  FROM (
    SELECT id, content, embedding
    FROM world_facts
    WHERE bank_id = ANY($1::text[])
      AND embedding_ann IS NOT NULL
    ORDER BY embedding_ann <=> fn_memory_ann_shadow($2::vector)
    LIMIT $3
  ) ann
  WHERE embedding <=> $2::vector < 0.6
) reranked
ORDER BY exact_distance
LIMIT 20;
```

事务内的参数设置（只包住 ANN 查询）：

```sql
BEGIN;
SET LOCAL hnsw.ef_search = 100;
SET LOCAL hnsw.iterative_scan = relaxed_order;
SET LOCAL hnsw.max_scan_tuples = 20000;
SET LOCAL enable_seqscan = off;   -- 仅此事务；禁止会话级
-- ...上述查询...
COMMIT;
```

## 附录 D：`deploy/db/local/plan-settings.sql`（initdb 无条件执行，幂等）

```sql
\set ON_ERROR_STOP on

-- 环境变量缺省由 \getenv + \if 兜住，文件本身可直接 psql -f 执行（psql >= 15）
\getenv rpc PG_RANDOM_PAGE_COST
\if :{?rpc}
\else
\set rpc 1.1
\endif

\getenv ecs PG_EFFECTIVE_CACHE_SIZE
\if :{?ecs}
\else
\set ecs 4GB
\endif

SELECT format('ALTER DATABASE %I SET random_page_cost = %s',
              current_database(), :'rpc') \gexec
SELECT format('ALTER DATABASE %I SET effective_cache_size = %s',
              current_database(), :'ecs') \gexec

SELECT d.datname, s.setconfig
FROM pg_db_role_setting s
JOIN pg_database d ON d.oid = s.setdatabase
WHERE d.datname = current_database() AND s.setrole = 0;
```

为什么用 `\getenv` 而不是渲染占位符：该文件需要**既能被 initdb 自动回放、又能被运维手工 `psql -f` 执行**（已有数据卷不重跑 initdb）。`\getenv` 让同一个文件在两种场景都成立——容器里有 `PG_*` 环境变量就采用，没有就落到缺省值，不需要先渲染。`ALTER DATABASE ... SET` 只对**新连接**生效，initdb 在应用启动前完成天然满足，应用连接池新建连接自动继承；手工执行后需重开连接才看得到 `show`。

一致性探针见 §9.2。
