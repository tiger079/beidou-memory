/**
 * 六个 SQL 资产文件 + README 的模板组装（纯函数：ctx → 文本，不碰文件系统）。
 */
import {
  BIZ_SET,
  ensureSemi,
  HNSW_MAX_DIMENSIONS,
  hnswSupported,
  normalizeIndexDef,
  toPublic,
  vectorDimensions,
} from './core.mjs';

export function buildFile00(ctx) {
  const { typeName, typeFields, extList, exportDate } = ctx;
  const typeFieldSql = typeFields
    .map((r) => `    ${r.attname} ${(r.coltype || '').replace(/^character varying.*/, 'varchar').trim()}`)
    .join(',\n');

  return `-- =============================================================================
-- 00-extensions-types.sql — 扩展与复合类型（回放顺序 1/5）
-- 由 scripts/export-db-assets.mjs 从 deploy/db/raw/ 快照（导出时间 ${exportDate}）生成。
-- 目标：自部署 PostgreSQL（已装 pgvector / plpgsql）。
-- =============================================================================
-- 扩展来源快照：${extList.join(' / ')}
--
-- rds_ai 是平台托管侧扩展（提供 rds_ai.ai_embed），自部署有两条路：
--   a. 目标库存在等价的 rds_ai 扩展 → 打开下面被注释的 CREATE EXTENSION rds_ai，
--      02-functions.sql 原样可用，写入侧由 DB 触发器同步生成向量；
--   b. 目标库没有 rds_ai → 不要启用该行，改为在任何时候执行
--      deploy/db/optional-no-rds-ai.sql 覆盖三个 fn_memory_* 函数为空实现，
--      并要求应用侧设 AI_PROVIDER=openai-compat + EMBED_SWEEP_MINUTES 周期补向量。
-- 本文件默认不包含 rds_ai 的 CREATE EXTENSION。
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS plpgsql;
-- 仅在目标库确有 rds_ai 时启用：
-- CREATE EXTENSION IF NOT EXISTS rds_ai;

-- -----------------------------------------------------------------------------
-- 复合类型 ${typeName}：表列 _created_by / _updated_by 及对应 DEFAULT 依赖它。
-- 源库字段（以 user-profile-type.json 为准）：${typeFields.map((r) => `${r.attname} ${r.coltype}`).join('; ') || '（缺失）'}
-- 幂等：已存在则跳过。
-- -----------------------------------------------------------------------------
DO $ddl$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = '${typeName}' AND n.nspname = 'public'
  ) THEN
    CREATE TYPE public.${typeName} AS (
${typeFieldSql}
    );
  END IF;
END $ddl$;
`;
}

export function buildFile01(ctx) {
  const {
    schema,
    exportDate,
    order,
    depMap,
    norm,
    constraints,
    uniqueIndexes,
    extraConstraints,
    extraIndexes,
    inlineUniqueIdx,
  } = ctx;

  let body01 = '';
  order.forEach((t, i) => {
    const deps = [...depMap.get(t)].filter((d) => BIZ_SET.has(d));
    body01 +=
      `-- ---------------------------------------------------------------------------\n` +
      `-- [${String(i + 1).padStart(2, '0')}/${order.length}] ${t}` +
      (deps.length ? `   (FK 依赖: ${deps.join(', ')})` : '   (无 FK 依赖)') +
      `\n` +
      `-- ---------------------------------------------------------------------------\n`;
    if (['world_facts', 'experiences', 'observations'].includes(t)) {
      const dims = vectorDimensions();
      body01 +=
        `-- 注：embedding 列为 vector(${dims})（平台 DDL 快照会丢 typmod，由 core.mjs 还原）；\n` +
        (hnswSupported(dims)
          ? `--     HNSW 索引要求 ≤${HNSW_MAX_DIMENSIONS} 维，当前 ${dims} 维可建。\n`
          : `--     维度 ${dims} > HNSW 上限 ${HNSW_MAX_DIMENSIONS}：本表 HNSW 索引已跳过，\n` +
            `--     向量通道退化为顺序扫描（见 deploy/db/README）。\n`);
    }
    body01 += norm.get(t).sql + '\n';
  });

  return `-- =============================================================================
-- 01-tables.sql — ${order.length} 张业务表 + 主键/外键/CHECK/索引/COMMENT（回放顺序 2/5）
-- 由 scripts/export-db-assets.mjs 从 deploy/db/raw/（导出时间 ${exportDate}）生成。
-- =============================================================================
-- 幂等性：表用 CREATE TABLE IF NOT EXISTS、索引用 CREATE INDEX IF NOT EXISTS，
--         重复回放安全。CHECK 约束内联在 CREATE TABLE 中，已存在的表不会补加。
-- 建表顺序：按 FOREIGN KEY 依赖拓扑排序（banks 最先；content_refs 早于
--         world_facts / experiences，后者 FK 指向 content_refs）。
-- COMMENT 原文逐字保留（含 @type JSONB 注释，schema 生成依赖它）。
-- 尾部 CREATE TRIGGER 已剔除 → 见 03-triggers.sql。
-- =============================================================================

${body01}${
    extraConstraints.length
      ? `-- ---------------------------------------------------------------------------\n-- 补充 CHECK 约束（快照中不在表定义内的）\n-- 注意：PostgreSQL 无 ADD CONSTRAINT IF NOT EXISTS，仅首次回放可执行。\n-- ---------------------------------------------------------------------------\n` +
        extraConstraints.map((c) => `ALTER TABLE public.${c.tbl} ADD CONSTRAINT ${c.conname} ${c.def};\n`).join('')
      : `-- CHECK 约束：快照中 ${constraints.length} 条全部内联在 CREATE TABLE 内（无需补充 ALTER）：\n` +
        constraints.map((c) => `--   ${c.tbl}.${c.conname}\n`).join('')
  }${
    extraIndexes.length
      ? `\n-- ---------------------------------------------------------------------------\n-- 补充唯一索引（快照中不在表定义内的）\n-- ---------------------------------------------------------------------------\n` +
        extraIndexes.map((i) => `${normalizeIndexDef(i.def, schema)}\n`).join('')
      : `\n-- 唯一索引：快照中 ${uniqueIndexes.length} 个全部已在各表 DDL 内联（CREATE UNIQUE INDEX IF NOT EXISTS）：\n` +
        inlineUniqueIdx.map((i) => `--   ${i.tbl}.${i.idxname}\n`).join('')
  }`;
}

export function buildFile02(ctx) {
  const { schema, exportDate, functions } = ctx;
  return `-- =============================================================================
-- 02-functions.sql — ${functions.length} 个业务函数（回放顺序 3/5）
-- 由 scripts/export-db-assets.mjs 从 deploy/db/raw/functions.json（导出时间 ${exportDate}）生成。
-- =============================================================================
-- 全部为 CREATE OR REPLACE，可重复回放。
-- 三个函数都依赖 rds_ai.ai_embed（平台托管扩展）：
--   * 目标库无 rds_ai 时本文件仍可创建成功（plpgsql 函数体延迟解析），
--     但调用即报错 → 必须改用 deploy/db/optional-no-rds-ai.sql 覆盖。
--   * 目标库有等价 rds_ai 时直接可用，写入侧向量由 03 的触发器同步生成。
-- vector 返回类型依赖 public schema 的 vector 扩展（见 00）。
-- =============================================================================

${functions.map((f) => ensureSemi(toPublic(f.def, schema).trim()) + '\n').join('\n')}`;
}

export function buildFile03(ctx) {
  const { schema, exportDate, bizTriggers, droppedTriggers } = ctx;
  return `-- =============================================================================
-- 03-triggers.sql — ${bizTriggers.length} 条业务触发器（回放顺序 4/5）
-- 由 scripts/export-db-assets.mjs 从 deploy/db/raw/triggers.json（导出时间 ${exportDate}）生成。
-- =============================================================================
-- 幂等性边界：PostgreSQL 无 CREATE TRIGGER IF NOT EXISTS，本文件仅首次回放可执行。
-- 已丢弃的触发器（托管扩展内部 schema，非业务，共 ${droppedTriggers.length} 条）：
${droppedTriggers.map((t) => `--   ${t.tgname}\n`).join('') || '--   （无）'}\
-- 依赖：02-functions.sql 的 fn_memory_refresh_embedding。
-- =============================================================================

${bizTriggers.map((t) => ensureSemi(toPublic(t.def, schema).trim()) + '\n').join('\n')}`;
}

export function buildFile04(ctx) {
  const {
    exportDate,
    order,
    bizPolicies,
    skippedPolicies,
    droppedPolicies,
    policies,
    policyLines,
    roleList,
    rlsEnable,
    rlsForce,
    rlsMissing,
  } = ctx;

  return `-- =============================================================================
-- 04-rls-policies.sql — 业务表行级安全开关 + ${bizPolicies.length} 条策略（回放顺序 5/5）
-- 由 scripts/export-db-assets.mjs 从 deploy/db/raw/{rls,policies}.json（导出时间 ${exportDate}）生成。
-- =============================================================================
-- ⚠️ 平台耦合（回放前必读）
-- 1. 策略 qual 依赖平台注入的会话变量 app.user_id
--    （current_setting('app.user_id', true)，由平台在每次连接上 SET）。
--    自部署需自行在连接初始化时注入身份，否则 qual 里 current_setting 返回 NULL/空串，
--    行级可见性会与预期不同。
-- 2. 策略 TO 子句里是平台角色，本文件已剥掉平台 workspace 后缀，
--    映射为通用角色 service_role / authenticated / anon（文件头 DO 块不存在则补建 NOLOGIN）。
--    应用连接若以表 owner 身份运行，owner 默认绕过 RLS，此时本文件近乎无效果。
-- 3. 不需要行级隔离的部署可整体跳过本文件，由应用层按 bank_id 做隔离。
-- 4. 已跳过 ${skippedPolicies.length} 条平台注入的恒假占位策略（USING 含
--    = ANY (ARRAY[]::text[])），明细见下方「已跳过的策略」段。
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 已跳过的策略（${skippedPolicies.length} 条，未生成；平台注入的恒假占位策略，自部署无需）
-- 判据：USING / WITH CHECK 含 = ANY (ARRAY[]::text[]) 空数组恒假式——托管平台在
--       连接上把当前用户注入该数组，自部署没有这套注入，策略恒 false。
${skippedPolicies
    .map((p) => `--   ${p.tablename}.${p.policyname} — 平台注入的恒假占位策略，自部署无需`)
    .join('\n')}
-- -----------------------------------------------------------------------------

-- -----------------------------------------------------------------------------
-- 角色准备（NOLOGIN 占位角色，供策略 TO 子句引用）
-- -----------------------------------------------------------------------------
DO $roles$
BEGIN
${[...roleList]
  .sort()
  .map(
    (r) =>
      `  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${r}') THEN\n    CREATE ROLE ${r} NOLOGIN;\n  END IF;`,
  )
  .join('\n')}
END $roles$;

-- -----------------------------------------------------------------------------
-- 行级安全开关（源库 relrowsecurity / relforcerowsecurity 实际值；已剔除非业务表）
-- -----------------------------------------------------------------------------
${rlsEnable.map((t) => `ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`).join('\n')}
${
  rlsForce.length
    ? '\n' + rlsForce.map((t) => `ALTER TABLE public.${t} FORCE ROW LEVEL SECURITY;`).join('\n') + '\n'
    : `-- 源库 ${order.length} 张业务表 relforcerowsecurity 均为 false → 无 FORCE 语句。\n`
}${
    rlsMissing.length
      ? `-- 快照 rls.json 中缺以下业务表行（未生成开关）：${rlsMissing.join(', ')}\n`
      : ''
  }
-- -----------------------------------------------------------------------------
-- 策略（源 policies.json ${policies.length} 行 → 业务表 ${bizPolicies.length} 条；已剔除非业务表 ${droppedPolicies.length} 条、恒假占位 ${skippedPolicies.length} 条）
-- 策略名可能含中文，必须双引号；幂等性：PostgreSQL 无 CREATE POLICY IF NOT EXISTS，仅首次回放可执行。
-- -----------------------------------------------------------------------------
${policyLines.join('\n')}
`;
}

export function buildOptional(ctx) {
  const { exportDate } = ctx;
  return `-- =============================================================================
-- optional-no-rds-ai.sql — 无 rds_ai 环境的三个 fn_memory_* 空实现（按需执行）
-- 由 scripts/export-db-assets.mjs 生成（导出时间 ${exportDate}）。
-- =============================================================================
-- 何时启用：目标库没有等价的 rds_ai 扩展（即 00 里 CREATE EXTENSION rds_ai 未启用）。
-- 启用后果：
--   * 写入侧不再同步生成向量（fn_memory_refresh_embedding 不调 ai_embed）：
--     新记忆落库后 embedding 为 NULL 或保留应用传入值；
--   * 向量通道（第四路召回）只能靠应用侧周期扫描补齐 → 必须设
--     AI_PROVIDER=openai-compat 与 EMBED_SWEEP_MINUTES（扫描间隔，分钟）；
--   * 关键词 / 实体图 / 时间过滤 / BM25 通道不依赖本文件，行为不变。
-- 注：fn_memory_embed_input（v1.37.0 嵌入文本拼装：日期+实体+正文）是纯 SQL
-- 函数不依赖 rds_ai，无需覆盖，02 里的定义直接可用。
-- 执行顺序：在任何时候（建议 02 之后）执行，CREATE OR REPLACE 覆盖 02 的同名函数。
-- 目标库有 rds_ai 时不要执行本文件。
-- =============================================================================

-- 无 rds_ai：不做同步向量生成，交由应用侧 EMBED_SWEEP_MINUTES 扫描补齐
CREATE OR REPLACE FUNCTION public.fn_memory_backfill_embed(v_text text)
 RETURNS public.vector
 LANGUAGE plpgsql
AS $function$
BEGIN
  RETURN NULL::public.vector;
END;
$function$;

-- 无 rds_ai：查询侧嵌入由应用侧 openai-compat Provider 承担，DB 函数返回 NULL
CREATE OR REPLACE FUNCTION public.fn_memory_embed_query(v_text text)
 RETURNS public.vector
 LANGUAGE plpgsql
AS $function$
BEGIN
  RETURN NULL::public.vector;
END;
$function$;

-- 无 rds_ai：空文本置 NULL 逻辑保留；非空文本保留 NEW.embedding 原值不覆盖（应用侧扫描负责补）
-- v1.37.0：与托管版同构地经 fn_memory_embed_input 拼装增强文本（日期+实体+正文）
CREATE OR REPLACE FUNCTION public.fn_memory_refresh_embedding()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_text text;
BEGIN
  IF TG_TABLE_NAME = 'observations' THEN
    v_text := nullif(trim(NEW.statement), '');
  ELSE
    v_text := nullif(trim(NEW.content), '');
  END IF;

  v_text := fn_memory_embed_input(v_text, NEW.occurred_at, NEW.entities);

  IF v_text IS NULL THEN
    NEW.embedding := NULL;
  END IF;

  RETURN NEW;
END;
$function$;
`;
}

const count = (text, re) => (text.match(re) || []).length;

export function buildReadme(ctx, files) {
  const { exportDate, order, rlsEnable, constraints, functions, bizTriggers, bizPolicies, skippedPolicies } = ctx;
  const file01 = files['01-tables.sql'];
  const file02 = files['02-functions.sql'];
  const file03 = files['03-triggers.sql'];
  const file04 = files['04-rls-policies.sql'];

  return `# deploy/db — 自部署建库 SQL 资产

由 \`node scripts/export-db-assets.mjs\` 从平台托管 PG 元数据快照组装生成，**不要手工改 SQL**（改脚本重跑）。
客户机侧无需重生成：db 容器的 initdb 会按 \`LLM_EMBED_DIMS\` 渲染后再回放（见下文）。

## 文件与回放顺序

| 顺序 | 文件 | 内容 | 幂等 |
|---|---|---|---|
| 1 | \`00-extensions-types.sql\` | CREATE EXTENSION（pgcrypto/vector/plpgsql）+ \`user_profile\` 复合类型 | 是 |
| 2 | \`01-tables.sql\` | ${order.length} 张 CREATE TABLE IF NOT EXISTS（拓扑序）+ PK/FK + ${constraints.length} 条 CHECK + 全部索引 + COMMENT | 表/索引幂等；CHECK 内联，已存在的表不补加 |
| 3 | \`02-functions.sql\` | ${functions.length} 个 \`fn_memory_*\` 函数（依赖 rds_ai.ai_embed） | 是（CREATE OR REPLACE） |
| 4 | \`03-triggers.sql\` | ${bizTriggers.length} 条记忆网络向量触发器 | 否，仅首次 |
| 5 | \`04-rls-policies.sql\` | ${rlsEnable.length} 张表 RLS 开关 + ${bizPolicies.length} 条策略（可整体跳过；另 ${skippedPolicies.length} 条恒假占位策略已跳过并在文件头披露） | 否，仅首次 |
| — | \`optional-no-rds-ai.sql\` | 无 rds_ai 时的三个函数空实现（覆盖 02） | 是 |
| — | \`local/ann-shadow.sql\` | 仅 \`EMBED_ANN_SHADOW=on\` 且 \`LLM_EMBED_DIMS > 2000\` 时纳入：ANN 影子列 + 触发器 | 是 |

实际回放顺序由 \`render-initdb.sh --list\` 决定（与上表一致）；\`04-rls-policies.sql\`
自部署默认不执行（隔离交给应用层），需要时加 \`--with-rls\` 走渲染。

\`\`\`bash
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
\`\`\`

### 部署前自检（先跑这条）

\`\`\`bash
LLM_EMBED_DIMS=<你的维度> node scripts/selfhost/verify-db-replay.mjs   # 例如 1024 / 4096
node scripts/selfhost/verify-db-replay.mjs --dims 1024,4096            # 两种维度都验（CI 推荐）
\`\`\`

它用 \`pgvector/pgvector:pg16\` 起一次性容器，**先跑与 db 容器同款的渲染**（同一个
\`render-initdb.sh\`），再按 \`render-initdb.sh --list\` 的顺序回放
\`00 → 01 → 02 → optional-no-rds-ai → 03\`，断言 \`embedding\` 列维度与
\`idx_*_embedding\` 数量（≤2000 应 3 条，>2000 应 0 条）。不通过就别起栈——同一个失败
在起栈后只会表现为 db 容器 exit(3)、compose 报 \`dependency failed to start\`。
无 docker 的机器上退出码为 2（CI 应视为失败）；本仓沙箱无 docker，需在有 docker 的
机器 / CI 上跑。

### 回放后必须自检（pgvector）

\`ON_ERROR_STOP=1\` 下回放失败会立即中断；但用 \`docker-entrypoint-initdb.d\` 自动初始化时，
失败只表现为 db 容器 exit(3)、compose 报 \`dependency failed to start\`。回放/启容器后务必确认：

\`\`\`bash
psql "$DATABASE_URL" -c "\\d+ experiences" | grep -E 'embedding|idx_experiences_embedding'
psql "$DATABASE_URL" -c "select indexname from pg_indexes where indexname like 'idx_%_embedding'"
# 1024 维期望 3 行：idx_world_facts_embedding / idx_observations_embedding / idx_experiences_embedding
\`\`\`

### embedding 维度与 HNSW 上限（选型硬限制）

本目录的 SQL 是**渲染模板**：db 容器首次初始化时由 \`initdb-render.sh\` 调用
\`render-initdb.sh\`，按 \`LLM_EMBED_DIMS\` 把 \`embedding\` 列的 \`vector(${vectorDimensions()})\`
改成目标维度，再逐文件回放。**客户机不需要、也无法重生成 SQL**——重生成它的导出器
（\`scripts/export-db-assets.mjs\` 与 \`scripts/lib/db-export\`）不进导出包。

| 维度 | HNSW 索引 | 后果 |
|---|---|---|
| ≤2000（推荐 1024） | 3 条全部建 | 向量通道走索引，召回快 |
| 2001–4000（如 3072） | 原列索引渲染时注释；可开影子列 | 开 \`EMBED_ANN_SHADOW=on\` 时建 \`halfvec(DIMS)\` 影子列（无截断），HNSW 由运维显式建；不开则退化全表扫描 |
| >4000（如 Qwen3-Embedding-8B = 4096） | 同上，影子列取前 4000 维 | 不开：4096 float32 ≈ 16KB/行，1 万行 ≈ 160MB/次、10 万行 ≈ 1.6GB/次 |

三处必须同源：渲染出的列维度、应用 \`LLM_EMBED_DIMS\`、模型实际输出——都取自同一个
\`LLM_EMBED_DIMS\`；应用启动期会探测三方，不符直接退出（临时跳过：\`EMBED_PROBE_ON_STARTUP=false\`）。

### 超长维度（>2000）的 ANN 影子列（可选，默认关闭）

维度超过 HNSW 上限时，向量通道默认退化全表扫描。需要恢复 ANN 时按
\`docs/embedding-ann-shadow-design.md\` 开启 \`EMBED_ANN_SHADOW=on\`：initdb 在回放序列
末尾追加 \`local/ann-shadow.sql\`（影子列 \`halfvec(min(DIMS,4000))\` + 触发器 + **三条 HNSW 索引**，写入由 DB 维护、
应用零改动）。**索引必须在 initdb 建**：空表建索引是秒级（实测 7.9ms / 1.8ms / 1.6ms），
而启动自检（\`ANN_SHADOW_STRICT\` 缺省 true）要求三个有效影子索引——若把建索引留给手工步骤，
全新空卷 \`docker compose up\` 会陷入重启循环（v1.57.2 修）。存量数据的卷不重跑 initdb，
仍用 \`deploy/db/local/ann-index.sql\`（游标分批回填 + \`CREATE INDEX CONCURRENTLY\`，需 \`maintenance_work_mem=128–256MB\`、
\`max_parallel_maintenance_workers=0\`、容器 \`shm_size: 512m\`）。查询侧依赖
\`hnsw.iterative_scan\`（pgvector ≥ 0.8）补偿 \`bank_id\` 后过滤。托管形态（1024 维）
不生成任何影子对象，行为零变化。

**计划参数是固定义务**：initdb 末尾**无条件**回放 \`local/plan-settings.sql\`，把
\`random_page_cost=1.1\` 与 \`effective_cache_size\`（缺省 4GB）写成库级设置。原因：实测
默认参数下 planner 会选 \`idx_*_bank\` + Sort（1518 ms）绕过 13 ms 的 HNSW，且不报错。
已有数据卷不重跑 initdb，需手工执行一次该文件（幂等）。

**开启影子列后必须走完这三步**（否则索引可能建了也不用，且不报错）：

1. **存量库**：回填 + 建索引：\`psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/db/local/ann-index.sql\`
   （全新空卷无需执行，initdb 已建好索引且表为空，回填无意义）。
   脚本内按**每批 2000 行 \`COMMIT\`** 回填（单条 UPDATE 处理 10 万行会退化成 90 秒级长事务 + WAL 膨胀），
   再 \`CREATE INDEX CONCURRENTLY\`（不能在事务里；中断会留下 INVALID 索引，先 \`DROP INDEX CONCURRENTLY\` 再重试）。
   前置：\`maintenance_work_mem=128–256MB\`、\`max_parallel_maintenance_workers=0\`、容器 \`shm_size: 512m\`
   （512MB work_mem 会撞 \`/dev/shm\` 动态共享内存，不只是 work_mem 大小问题）。
2. 计划参数：脚本末尾会把 \`random_page_cost=1.1\` / \`effective_cache_size\` 写成库级设置。
3. **EXPLAIN 断言（不做这步等于没验收）**：对最大库执行与运行时同形的查询，期望计划出现
   \`Index Scan using idx_*_embedding_ann\`；看到 \`Seq Scan\` 或 \`idx_*_bank\` + \`Sort\` 都说明计划参数没生效
   （实测默认参数下 1518ms vs 13ms）。完整 SQL 见 \`deploy/db/local/ann-index.sql\` 第 4 节。

部署前可用 \`node scripts/selfhost/verify-db-replay.mjs --dims 1024,4096 --shadow\` 验证影子列场景的建库产物
（断言 \`halfvec\` 列、三个 \`tg_zz_*\` 触发器、三个影子索引有效；需 docker）。

**换维度 = 改 \`.env\` 的 \`LLM_EMBED_DIMS\` + 空数据卷重建**（initdb 只在数据目录为空时执行）：

\`\`\`bash
# 改好 deploy/docker/.env 的 LLM_EMBED_DIMS=4096 后
docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env down -v
docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env up -d --build
\`\`\`

已有数据的库不能 \`down -v\`（会清库）：先 \`update <表> set embedding = null\`（向量可由
\`EMBED_SWEEP_MINUTES\` 扫描补齐），再
\`alter table <表> alter column embedding type vector(4096)\`，最后按维度决定是否重建 HNSW。
维护者改源库结构后重导出才用 \`LLM_EMBED_DIMS=<dims> node scripts/export-db-assets.mjs\`
（旧名 \`EMBED_DIMS\` 仍兼容）。

## rds_ai 两条路线

源库依赖平台托管扩展 \`rds_ai\`（\`rds_ai.ai_embed\`，实测模型 Doubao-embedding-vision，1024 维）。

- **a. 目标库有等价 rds_ai**：启用 \`00\` 里注释掉的 \`CREATE EXTENSION IF NOT EXISTS rds_ai;\`，\`02\` 原样可用。写入/陈述变更由触发器同步生成向量，新记忆落库即对向量通道可见；\`EMBED_SWEEP_MINUTES\` 只是失败行兜底。
- **b. 目标库无 rds_ai**：不启用该扩展，执行 \`optional-no-rds-ai.sql\` 用空实现覆盖三个函数。写入侧无同步向量，向量通道（第四路召回）依赖应用侧扫描补齐 → 必须设 \`AI_PROVIDER=openai-compat\` 与 \`EMBED_SWEEP_MINUTES\`。关键词 / 实体图 / 时间过滤 / BM25 四路不受影响。

## 平台耦合清单（自部署需自行承担）

| 耦合项 | 出现位置 | 自部署处置 |
|---|---|---|
| \`user_profile\` 复合类型 | 各表 \`_created_by\` / \`_updated_by\` 列与其 DEFAULT | \`00\` 已按快照重建（字段 user_id varchar） |
| \`app.user_id\` 会话 GUC | 列 DEFAULT 的 \`current_setting('app.user_id', true)\`、\`04\` 策略 qual | 连接初始化时自行 \`SET app.user_id\`；或忽略（DEFAULT 走 NULL 分支、隔离交给应用层） |
| 平台角色（service_role / authenticated / anon） | \`04\` 策略 \`TO\` 子句 | \`04\` 内 DO 块补建 NOLOGIN 占位角色；真实授权需自行映射 |
| \`rds_ai\` 扩展 | \`02\` 三个函数体 | 见上「rds_ai 两条路线」 |
| 自动化定时任务（周反思 / 巩固 / 嵌入回填） | 不在库内（平台 automation 定义） | 用 cron / systemd 调对应 HTTP 接口重建 |
| 平台通知 | 不在库内 | 自实现 |

## 数据来源

原始快照存于 \`deploy/db/raw/\`（由导出脚本原样落地，勿手改），重跑 \`node scripts/export-db-assets.mjs\` 可再生成 SQL。
导出时间：**${exportDate}**；源 workspace schema 为平台托管 schema，全部限定符已映射为 \`public.\`。

## 幂等性边界

- **幂等**：CREATE EXTENSION、CREATE TABLE IF NOT EXISTS、CREATE INDEX IF NOT EXISTS、CREATE OR REPLACE FUNCTION、DO 块判存（类型 / 角色）。
- **仅首次**：CHECK 约束（内联在 CREATE TABLE 内，表已存在时不会补加）、CREATE TRIGGER、CREATE POLICY —— PostgreSQL 没有对应的 \`IF NOT EXISTS\`，重复执行会报 duplicate object，属预期。

## 生成计数（本次）

- 01-tables：${count(file01, /^CREATE TABLE IF NOT EXISTS/gm)} 张表、${count(file01, /^CREATE (?:UNIQUE )?INDEX IF NOT EXISTS/gm)} 个索引（其中唯一索引 ${count(file01, /^CREATE UNIQUE INDEX IF NOT EXISTS/gm)}）、${count(file01, /FOREIGN KEY \(/g)} 个外键、${count(file01, /CONSTRAINT \w+ CHECK/g)} 条 CHECK、${count(file01, /^COMMENT ON /gm)} 条 COMMENT
- 02-functions：${count(file02, /^CREATE OR REPLACE FUNCTION/gm)} 个函数　03-triggers：${count(file03, /^CREATE TRIGGER/gm)} 条触发器
- 04-rls：${count(file04, /^ALTER TABLE .* ENABLE ROW LEVEL SECURITY/gm)} 条 ENABLE、${count(file04, /^CREATE POLICY/gm)} 条策略${skippedPolicies.length ? `（跳过 ${skippedPolicies.length} 条恒假占位）` : ''}
`;
}

export function buildFiles(ctx) {
  const files = {
    '00-extensions-types.sql': buildFile00(ctx),
    '01-tables.sql': buildFile01(ctx),
    '02-functions.sql': buildFile02(ctx),
    '03-triggers.sql': buildFile03(ctx),
    '04-rls-policies.sql': buildFile04(ctx),
    'optional-no-rds-ai.sql': buildOptional(ctx),
  };
  files['README.md'] = buildReadme(ctx, files);
  return files;
}
