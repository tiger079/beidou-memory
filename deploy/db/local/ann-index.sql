-- =====================================================================
-- deploy/db/local/ann-index.sql — ANN 影子列：存量回填 + 建索引 + 计划断言
--
-- 适用范围：**已有历史数据的卷**（initdb 不会重跑）。全新空卷由 initdb 回放的
--   local/ann-shadow.sql 末尾直接建好三条索引（空表秒级），无需本脚本。
--
-- 这是运维手工步骤，**不参与 initdb 自动回放**：2 万行存量回填 + 建索引 ≈ 9 分钟，
-- 需要专门的 maintenance_work_mem 与并行 worker 设置，不能拖住首次启动。
--
-- 用法：
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/db/local/ann-index.sql
--   # 不要加 --single-transaction：回填过程按批 COMMIT，包在单事务里会退化成
--   # 90 秒级长事务 + WAL 膨胀（10 万行实测风险）
--
-- 前置：
--   * 已开启 EMBED_ANN_SHADOW=on 并完成一次 initdb（存在 embedding_ann 列与触发器）
--   * pgvector >= 0.7（halfvec），>= 0.8 才有 hnsw.iterative_scan
--   * 容器 /dev/shm >= 512m（compose 已加 shm_size: 512m）
-- 设计依据：docs/embedding-ann-shadow-design.md §8 / §9
-- =====================================================================

\set ON_ERROR_STOP on

-- ---------------------------------------------------------------------
-- 0) 前置检查：pgvector 版本 / 影子列是否存在
-- ---------------------------------------------------------------------
SELECT extversion AS pgvector_version FROM pg_extension WHERE extname = 'vector';

DO $do$
DECLARE
  missing int;
BEGIN
  SELECT count(*) INTO missing
    FROM pg_attribute
   WHERE attrelid = 'world_facts'::regclass
     AND attname = 'embedding_ann'
     AND NOT attisdropped;
  IF missing = 0 THEN
    RAISE EXCEPTION
      '[ann-index] world_facts.embedding_ann 不存在：请先用 EMBED_ANN_SHADOW=on 完成建库（initdb）';
  END IF;
END
$do$;

-- ---------------------------------------------------------------------
-- 1) 存量回填：游标分批，每批独立事务
--
--    为什么不用一条 UPDATE ... WHERE embedding_ann IS NULL：
--    10 万行会变成 90 秒级长事务，持锁 + WAL 膨胀 + 阻断 vacuum。
--    这里用过程内的 COMMIT 逐批提交（PG11+ 支持，前提是 CALL 不在事务块里）。
--    实测速度：2 万行 ≈ 18 秒（4096 维）。
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE tmp_ann_backfill(batch_size int DEFAULT 2000)
LANGUAGE plpgsql
AS $proc$
DECLARE
  tbl text;
  done_rows bigint;
  total_rows bigint := 0;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['world_facts', 'experiences', 'observations'] LOOP
    LOOP
      EXECUTE format(
        'WITH batch AS (
           SELECT id FROM %I
            WHERE embedding IS NOT NULL AND embedding_ann IS NULL
            LIMIT $1
         )
         UPDATE %I t
            SET embedding_ann = fn_memory_ann_shadow(t.embedding)
           FROM batch
          WHERE t.id = batch.id',
        tbl, tbl
      ) USING batch_size;
      GET DIAGNOSTICS done_rows = ROW_COUNT;
      COMMIT;
      total_rows := total_rows + done_rows;
      RAISE NOTICE '[ann-backfill] % 本批 % 行（累计 %）', tbl, done_rows, total_rows;
      EXIT WHEN done_rows = 0;
    END LOOP;
  END LOOP;
  RAISE NOTICE '[ann-backfill] 完成，共回填 % 行', total_rows;
END
$proc$;

CALL tmp_ann_backfill(2000);
DROP PROCEDURE tmp_ann_backfill(int);

-- 回填后自检：影子列不应再有「有向量但影子列空」的行
SELECT 'world_facts' AS tbl, count(*) AS null_gap
  FROM world_facts WHERE embedding IS NOT NULL AND embedding_ann IS NULL
UNION ALL
SELECT 'experiences', count(*)
  FROM experiences WHERE embedding IS NOT NULL AND embedding_ann IS NULL
UNION ALL
SELECT 'observations', count(*)
  FROM observations WHERE embedding IS NOT NULL AND embedding_ann IS NULL;

-- ---------------------------------------------------------------------
-- 2) 建索引（并发，不阻塞写入）
--    会话级参数只影响本 psql 连接，与 enable_seqscan 的「会话污染」不同：
--    这里是一次性维护会话，用完即退出。
--    512MB 会撞 /dev/shm 动态共享内存（不是单纯 work_mem 大），128–256MB + 关闭并行维护 worker 才稳。
-- ---------------------------------------------------------------------
SET maintenance_work_mem = '256MB';
SET max_parallel_maintenance_workers = 0;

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

-- 索引验收：三条都应 indisvalid = true；记录 size 作为内存预算依据
-- （4000 维 halfvec 索引约 1.2–1.5× 原始向量，20k ≈ 200–250MB，100k ≈ 1–1.2GB）
SELECT c.relname, i.indisvalid, pg_size_pretty(pg_relation_size(c.oid)) AS size
  FROM pg_index i
  JOIN pg_class c ON c.oid = i.indexrelid
 WHERE c.relname LIKE 'idx_%_embedding_ann'
 ORDER BY c.relname;

-- ---------------------------------------------------------------------
-- 3) 计划参数（幂等；已有数据卷不重跑 initdb 时这一步必须补）
--    实测：默认 random_page_cost=4 时 planner 选 idx_*_bank + Sort（1518 ms）
--    绕过 13 ms 的 HNSW，且不报错。enable_seqscan=off 无效。
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- 4) 计划断言：必须看到 Index Scan using idx_*_embedding_ann
--    （默认参数下会是 Seq Scan 或 idx_*_bank + Sort —— 那就是没生效）
--    说明：EXPLAIN 只做规划、不执行，用一条真实存在的向量当查询向量。
--    SET LOCAL 必须包在事务里，事务结束自动失效；禁止会话级 SET enable_seqscan。
-- ---------------------------------------------------------------------
BEGIN;
SET LOCAL hnsw.ef_search = 100;
SET LOCAL hnsw.iterative_scan = relaxed_order;
-- 仅当上面 EXPLAIN 仍不走 HNSW 时才打开本行（诊断兜底，不是常规配置）
-- SET LOCAL enable_seqscan = off;

EXPLAIN (COSTS OFF)
SELECT id
  FROM world_facts
 WHERE embedding_ann IS NOT NULL
   AND bank_id = (SELECT bank_id FROM world_facts
                   WHERE embedding_ann IS NOT NULL
                   GROUP BY bank_id ORDER BY count(*) DESC LIMIT 1)
 ORDER BY embedding_ann <=> (
            SELECT fn_memory_ann_shadow(embedding) FROM world_facts
             WHERE embedding IS NOT NULL LIMIT 1)
 LIMIT 20;

COMMIT;
