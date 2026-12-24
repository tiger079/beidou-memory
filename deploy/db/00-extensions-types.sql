-- =============================================================================
-- 00-extensions-types.sql — 扩展与复合类型（回放顺序 1/5）
-- 由 scripts/export-db-assets.mjs 从 deploy/db/raw/ 快照（导出时间 2026-12-09）生成。
-- 目标：自部署 PostgreSQL（已装 pgvector / plpgsql）。
-- =============================================================================
-- 扩展来源快照：pgcrypto 1.3 / plpgsql 1.0 / rds_ai 1.3 / vector 0.8.2_20260715
--
-- rds_ai 是托管侧扩展（提供 rds_ai.ai_embed），自部署有两条路：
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
-- 复合类型 user_profile：表列 _created_by / _updated_by 及对应 DEFAULT 依赖它。
-- 源库字段（以 user-profile-type.json 为准）：user_id character varying
-- 幂等：已存在则跳过。
-- -----------------------------------------------------------------------------
DO $ddl$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'user_profile' AND n.nspname = 'public'
  ) THEN
    CREATE TYPE public.user_profile AS (
    user_id varchar
    );
  END IF;
END $ddl$;
