-- 外挂原文（content_refs）安全与生命周期审计（只读，可直接 psql -f 执行）
--
-- 用途：给「外挂原文是否覆盖了泄漏风险」「库里有没有该回收的孤儿」提供可复现证据。
-- 三组查询都不写库；第 3 组是回收任务的预演（看会删多少，不真删）。
--
-- 用法：
--   psql "$DATABASE_URL" -f deploy/db/local/content-refs-audit.sql
--   docker compose exec -T db psql -U "$DB_USER" -d "$DB_NAME" -f /opt/beidou-db/local/content-refs-audit.sql

\echo '=== 1. 规模与引用分布 ==='
SELECT
  count(*) AS refs_total,
  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM world_facts w WHERE w.ref_id = c.id)) AS used_by_world_facts,
  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM experiences e WHERE e.ref_id = c.id)) AS used_by_experiences,
  count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM world_facts w WHERE w.ref_id = c.id)
                     AND NOT EXISTS (SELECT 1 FROM experiences e WHERE e.ref_id = c.id)) AS orphan_refs,
  count(*) FILTER (WHERE last_referenced_at IS NOT NULL) AS ever_retrieved
FROM content_refs c;

\echo '=== 2. 明文凭据形态（应为 0；非 0 说明脱敏链被绕过）==='
SELECT
  count(*) AS refs_total,
  count(*) FILTER (WHERE fulltext ~* '(password|passwd|pwd|api_key|apikey|token|secret|access_key)\s*[=:]') AS kv_hits,
  count(*) FILTER (WHERE fulltext ~* 'bearer[[:space:]]+\S') AS bearer_hits,
  count(*) FILTER (WHERE fulltext ~ '[A-Za-z0-9+/]{32,}') AS long_token_hits,
  count(*) FILTER (WHERE fulltext LIKE '%[REDACTED]%') AS redacted_marker_rows
FROM content_refs;

\echo '=== 3. 回收预演（只统计，不删除；与周任务同一套判定）==='
SELECT count(*) AS gc_candidates
FROM content_refs c
WHERE COALESCE(c.last_referenced_at, c._created_at) < now() - interval '180 days'
  AND NOT EXISTS (SELECT 1 FROM world_facts w WHERE w.ref_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM experiences e WHERE e.ref_id = c.id)
  AND NOT EXISTS (
    SELECT 1 FROM invalidated_memory_units a
    WHERE a.preimage ->> 'refId' = c.id::text
  );
-- 上面固定 180 天是缺省 TTL；部署里改了 CONTENT_REFS_TTL_DAYS 就按该值替换。
