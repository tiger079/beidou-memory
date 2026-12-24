-- deploy/db/local/plan-settings.sql — 查询计划固化（initdb 无条件执行，幂等）
--
-- 为什么必须有这一步（实测，2 万行、4096 维、HNSW 已建好）：
--   默认参数    → Index Scan idx_*_bank + Sort → 1518 ms（完全绕开 13 ms 的 HNSW，且不报错）
--   random_page_cost=1.1 + effective_cache_size → Index Scan idx_bench_hv（HNSW）→ 13.0 ms
-- 也就是说：索引建好但这两项没设，等于白建，而且没有任何错误提示。
--
-- 生效范围：ALTER DATABASE ... SET 只对**新连接**生效。initdb 在应用启动前完成，
-- 应用连接池新建连接会自动继承；psql 手工验证需重开连接。
-- 已有数据卷不会重跑 initdb：手工执行本文件一次即可（幂等，重复执行等于重设）。
-- 设计依据：docs/embedding-ann-shadow-design.md §6.2 / §8.4
--
-- 前置：psql >= 15（\getenv）；compose 的 pgvector:pg16 满足。

\set ON_ERROR_STOP on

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

-- 值一律用 %L（引用字面量）：effective_cache_size 是 '4GB' 这类字符串，
-- 用 %s 会拼成 `SET effective_cache_size = 4GB` → trailing junk after numeric
-- literal，initdb 带 ON_ERROR_STOP 直接中断（v1.57.0 实测）。
SELECT format('ALTER DATABASE %I SET random_page_cost = %L',
              current_database(), :'rpc') \gexec
SELECT format('ALTER DATABASE %I SET effective_cache_size = %L',
              current_database(), :'ecs') \gexec

\echo [plan-settings] random_page_cost = :rpc , effective_cache_size = :ecs （新连接生效）

SELECT d.datname, s.setconfig
FROM pg_db_role_setting s
JOIN pg_database d ON d.oid = s.setdatabase
WHERE d.datname = current_database() AND s.setrole = 0;
