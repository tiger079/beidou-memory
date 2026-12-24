-- 001 — 外挂原文（content_refs）生命周期：新增「最近一次被取回」时间
--
-- 背景：外挂原文只增不减（无 TTL / 无孤儿回收），降级原文与孤儿引用会永久占库。
-- 回收任务按 COALESCE(last_referenced_at, _created_at) 判过期，因此需要这一列。
--
-- 幂等：重复执行无副作用；不使用 CONCURRENTLY（runner 在事务内执行，25001 会直接失败）。
-- 空卷不重放：新建库由基线 01-tables.sql 直接带该列，走 baseline 模式不执行本文件。

ALTER TABLE public.content_refs
  ADD COLUMN IF NOT EXISTS last_referenced_at timestamp(3) with time zone;

CREATE INDEX IF NOT EXISTS idx_content_refs_last_referenced
  ON public.content_refs USING btree (last_referenced_at);
