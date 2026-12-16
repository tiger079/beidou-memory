-- =============================================================================
-- 03-triggers.sql — 3 条业务触发器（回放顺序 4/5）
-- 由 scripts/export-db-assets.mjs 从 deploy/db/raw/triggers.json（导出时间 2026-12-09）生成。
-- =============================================================================
-- 幂等性边界：PostgreSQL 无 CREATE TRIGGER IF NOT EXISTS，本文件仅首次回放可执行。
-- 已丢弃的触发器（托管扩展内部 schema，非业务，共 2 条）：
--   apikey_cache_invalidate_trigger
--   proxy_cache_invalidate_trigger
-- 依赖：02-functions.sql 的 fn_memory_refresh_embedding。
-- =============================================================================

CREATE TRIGGER tg_experiences_embedding BEFORE INSERT OR UPDATE OF content, entities, occurred_at ON public.experiences FOR EACH ROW EXECUTE FUNCTION fn_memory_refresh_embedding();

CREATE TRIGGER tg_observations_embedding BEFORE INSERT OR UPDATE OF statement, entities, occurred_at ON public.observations FOR EACH ROW EXECUTE FUNCTION fn_memory_refresh_embedding();

CREATE TRIGGER tg_world_facts_embedding BEFORE INSERT OR UPDATE OF content, entities, occurred_at ON public.world_facts FOR EACH ROW EXECUTE FUNCTION fn_memory_refresh_embedding();
