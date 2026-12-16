-- =====================================================================
-- deploy/db/local/ann-shadow.sql — 自部署专属：超长嵌入维度的 ANN 影子列
--
-- 纳入条件（render-initdb.sh 判定）：EMBED_ANN_SHADOW=on 且 LLM_EMBED_DIMS > 2000
-- 渲染占位符：
--   __ANN_DIMS__   影子列维度 = min(LLM_EMBED_DIMS, 4000)
--   __ANN_TYPE__   影子列完整类型 = halfvec(min(LLM_EMBED_DIMS, 4000))
--   __EMBED_DIMS__ 原列维度（仅用于日志）
--
-- 本文件不是 deploy/db/*.sql 生成物，也不进 server/database/schema.ts：
-- 它是物理层优化，不属于数据契约。回放顺序：紧跟 03-triggers.sql 之后
-- （先有列，才有触发器），并由 render-initdb.sh --list 单点维护。
--
-- 完整方案、验收与回滚：docs/embedding-ann-shadow-design.md
-- =====================================================================

\echo '[ann-shadow] 影子列维度 __ANN_DIMS__（原列维度 __EMBED_DIMS__）'

-- 1) 影子列（可空；不参与导出/导入契约）
ALTER TABLE world_facts  ADD COLUMN IF NOT EXISTS embedding_ann __ANN_TYPE__;
ALTER TABLE experiences  ADD COLUMN IF NOT EXISTS embedding_ann __ANN_TYPE__;
ALTER TABLE observations ADD COLUMN IF NOT EXISTS embedding_ann __ANN_TYPE__;

-- 2) 维度断言：换维度重建时 ADD COLUMN IF NOT EXISTS 会静默跳过，必须由这里 fail-loud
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
      RAISE EXCEPTION
        '[ann-shadow] %.embedding_ann 实际类型为 %，期望 %；换维度必须先清理影子列',
        tbl, coalesce(actual, '不存在'), '__ANN_TYPE__';
    END IF;
  END LOOP;
END
$do$;

-- 3) 变换函数：写入触发器与查询 SQL 的唯一实现（禁止应用侧复制一份）
--    降为 halfvec 只影响存储精度；取前 N 维是唯一的近似来源，最终排序仍用全量原列。
CREATE OR REPLACE FUNCTION fn_memory_ann_shadow(embedding vector)
RETURNS halfvec
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT (subvector($1, 1, __ANN_DIMS__))::halfvec
$$;

COMMENT ON FUNCTION fn_memory_ann_shadow(vector) IS
  'ANN 影子向量：取前 __ANN_DIMS__ 维并降为 halfvec；写入触发器与查询共用，保证口径一致';

-- 4) 触发器函数（三表共用；embedding 为 NULL 时影子列同步置 NULL）
CREATE OR REPLACE FUNCTION fn_memory_ann_shadow_apply()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.embedding_ann := fn_memory_ann_shadow(NEW.embedding);
  RETURN NEW;
END
$$;

-- 5) 触发器：名字必须 tg_zz_*，字典序排在 tg_*_embedding 之后
--    （自部署当前是应用显式 SET embedding，顺序无关；但一旦有 DB 侧算向量，
--     排在前面会读到旧值/NULL 且没有任何报错 —— 见设计文档 §5.2）
--    只监听 embedding 列，其他列更新不产生影子列写放大。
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

-- 6) HNSW 索引：**必须在 initdb 里建**
--    initdb 阶段三张表都是空的，建索引是秒级（客户实测 world_facts 7.9ms /
--    experiences 1.8ms / observations 1.6ms）；此前设计成「运维低峰手工执行
--    ann-index.sql」，而启动自检（ANN_SHADOW_STRICT 缺省 true）要求 3 个有效影子索引，
--    导致全新空卷 docker compose up 陷入重启循环（v1.57.2 修）。
--    「2 万行 ≈ 9 分钟」是存量数据场景，不适用于 initdb。
--    已有历史数据的库不会重跑 initdb，仍用 deploy/db/local/ann-index.sql
--    （游标分批回填 + CONCURRENTLY 建索引 + 计划断言）。
--    参数与 ann-index.sql 保持一致（m=16 / ef_construction=64），否则两条路径建出的索引形状不同。
CREATE INDEX IF NOT EXISTS idx_world_facts_embedding_ann
  ON world_facts USING hnsw (embedding_ann halfvec_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS idx_experiences_embedding_ann
  ON experiences USING hnsw (embedding_ann halfvec_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS idx_observations_embedding_ann
  ON observations USING hnsw (embedding_ann halfvec_cosine_ops)
  WITH (m = 16, ef_construction = 64);

ANALYZE world_facts;
ANALYZE experiences;
ANALYZE observations;
