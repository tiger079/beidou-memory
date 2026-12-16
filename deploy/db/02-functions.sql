-- =============================================================================
-- 02-functions.sql — 4 个业务函数（回放顺序 3/5）
-- 由 scripts/export-db-assets.mjs 从 deploy/db/raw/functions.json（导出时间 2026-12-09）生成。
-- =============================================================================
-- 全部为 CREATE OR REPLACE，可重复回放。
-- 三个函数都依赖 rds_ai.ai_embed（托管侧扩展）：
--   * 目标库无 rds_ai 时本文件仍可创建成功（plpgsql 函数体延迟解析），
--     但调用即报错 → 必须改用 deploy/db/optional-no-rds-ai.sql 覆盖。
--   * 目标库有等价 rds_ai 时直接可用，写入侧向量由 03 的触发器同步生成。
-- vector 返回类型依赖 public schema 的 vector 扩展（见 00）。
-- =============================================================================

CREATE OR REPLACE FUNCTION public.fn_memory_backfill_embed(v_text text)
 RETURNS vector
 LANGUAGE plpgsql
AS $function$ BEGIN RETURN rds_ai.ai_embed(v_text)::vector; EXCEPTION WHEN OTHERS THEN RETURN NULL; END; $function$;

CREATE OR REPLACE FUNCTION public.fn_memory_embed_input(v_text text, v_occurred_at timestamp with time zone, v_entities jsonb)
 RETURNS text
 LANGUAGE sql
 STABLE
AS $function$
  SELECT nullif(
    trim(concat_ws(' ',
      to_char(v_occurred_at, 'YYYY-MM-DD'),
      (SELECT string_agg(elem, ' ')
       FROM jsonb_array_elements_text(coalesce(v_entities, '[]'::jsonb)) AS elem),
      v_text
    )),
    ''
  );
$function$;

CREATE OR REPLACE FUNCTION public.fn_memory_embed_query(v_text text)
 RETURNS vector
 LANGUAGE plpgsql
AS $function$ BEGIN RETURN rds_ai.ai_embed(v_text)::vector; EXCEPTION WHEN OTHERS THEN RETURN NULL; END; $function$;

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
  ELSE
    BEGIN
      NEW.embedding := rds_ai.ai_embed(v_text)::vector;
    EXCEPTION WHEN OTHERS THEN
      NEW.embedding := NULL;
    END;
  END IF;

  RETURN NEW;
END;
$function$;
