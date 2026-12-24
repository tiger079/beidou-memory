-- =============================================================================
-- optional-no-rds-ai.sql — 无 rds_ai 环境的三个 fn_memory_* 空实现（按需执行）
-- 由 scripts/export-db-assets.mjs 生成（导出时间 2026-12-09）。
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
