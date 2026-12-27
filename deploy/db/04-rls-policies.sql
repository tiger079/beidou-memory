-- =============================================================================
-- 04-rls-policies.sql — 业务表行级安全开关 + 69 条策略（回放顺序 5/5）
-- 由 scripts/export-db-assets.mjs 从 deploy/db/raw/{rls,policies}.json（导出时间 2026-12-09）生成。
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
-- 4. 已跳过 13 条平台注入的恒假占位策略（USING 含
--    = ANY (ARRAY[]::text[])），明细见下方「已跳过的策略」段。
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 已跳过的策略（13 条，未生成；平台注入的恒假占位策略，自部署无需）
-- 判据：USING / WITH CHECK 含 = ANY (ARRAY[]::text[]) 空数组恒假式——托管平台在
--       连接上把当前用户注入该数组，自部署没有这套注入，策略恒 false。
--   belief_events.修改本人数据 — 平台注入的恒假占位策略，自部署无需
--   consolidation_runs.修改本人数据 — 平台注入的恒假占位策略，自部署无需
--   content_refs.修改本人数据 — 平台注入的恒假占位策略，自部署无需
--   contradiction_pairs.修改本人数据 — 平台注入的恒假占位策略，自部署无需
--   invalidated_memory_units.修改本人数据 — 平台注入的恒假占位策略，自部署无需
--   link_build_runs.修改本人数据 — 平台注入的恒假占位策略，自部署无需
--   memory_links.修改本人数据 — 平台注入的恒假占位策略，自部署无需
--   skill_cards.修改本人数据 — 平台注入的恒假占位策略，自部署无需
--   skill_events.修改本人数据 — 平台注入的恒假占位策略，自部署无需
--   usage_metrics.修改本人数据 — 平台注入的恒假占位策略，自部署无需
--   skill_candidates.修改本人数据 — 平台注入的恒假占位策略，自部署无需
--   task_episodes.修改本人数据 — 平台注入的恒假占位策略，自部署无需
--   entity_merge_decisions.修改本人数据 — 平台注入的恒假占位策略，自部署无需
-- -----------------------------------------------------------------------------

-- -----------------------------------------------------------------------------
-- 角色准备（NOLOGIN 占位角色，供策略 TO 子句引用）
-- -----------------------------------------------------------------------------
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN;
  END IF;
END $roles$;

-- -----------------------------------------------------------------------------
-- 行级安全开关（源库 relrowsecurity / relforcerowsecurity 实际值；已剔除非业务表）
-- -----------------------------------------------------------------------------
ALTER TABLE public.agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.belief_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consolidation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.content_refs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contradiction_pairs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.experiences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invalidated_memory_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.link_build_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memory_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mental_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.relations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.retain_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.world_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_episodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_merge_decisions ENABLE ROW LEVEL SECURITY;
-- 源库 23 张业务表 relforcerowsecurity 均为 false → 无 FORCE 语句。

-- -----------------------------------------------------------------------------
-- 策略（源 policies.json 82 行 → 业务表 69 条；已剔除非业务表 0 条、恒假占位 13 条）
-- 策略名可能含中文，必须双引号；幂等性：PostgreSQL 无 CREATE POLICY IF NOT EXISTS，仅首次回放可执行。
-- -----------------------------------------------------------------------------
CREATE POLICY "service_role_bypass_policy" ON public.agents AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.agents AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.agents AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.banks AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.banks AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.banks AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.belief_events AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.belief_events AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.belief_events AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.consolidation_runs AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.consolidation_runs AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.consolidation_runs AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.content_refs AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.content_refs AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.content_refs AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.contradiction_pairs AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.contradiction_pairs AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.contradiction_pairs AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.documents AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.documents AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.documents AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.entities AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.entities AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.entities AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.experiences AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.experiences AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.experiences AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.invalidated_memory_units AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.invalidated_memory_units AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.invalidated_memory_units AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.link_build_runs AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.link_build_runs AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.link_build_runs AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.memory_links AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.memory_links AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.memory_links AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.mental_models AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.mental_models AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.mental_models AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.observations AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.observations AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.observations AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.relations AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.relations AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.relations AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.retain_audit AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.retain_audit AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.retain_audit AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.skill_cards AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.skill_cards AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.skill_cards AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.skill_events AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.skill_events AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.skill_events AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.usage_metrics AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.usage_metrics AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.usage_metrics AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.world_facts AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.world_facts AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.world_facts AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.skill_candidates AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.skill_candidates AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.skill_candidates AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.task_episodes AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.task_episodes AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.task_episodes AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.entity_merge_decisions AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.entity_merge_decisions AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.entity_merge_decisions AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);

-- -----------------------------------------------------------------------------
-- v1.93.0 新增表（002-console-gaps.sql）的 RLS 与策略：此前只建表、未补策略
--   api_call_logs 需要匿名 INSERT（openapi 请求是匿名身份写入埋点）
--   api_keys 需要匿名 UPDATE（刷新 last_used_at）
-- -----------------------------------------------------------------------------
ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_call_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_snapshots ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service_role_bypass_policy" ON public.api_keys AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.api_keys AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.api_keys AS PERMISSIVE FOR SELECT TO authenticated USING (true);
CREATE POLICY "刷新最近使用时间" ON public.api_keys AS PERMISSIVE FOR UPDATE TO anon USING (true) WITH CHECK (true);
CREATE POLICY "service_role_bypass_policy" ON public.api_call_logs AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.api_call_logs AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.api_call_logs AS PERMISSIVE FOR SELECT TO authenticated USING (true);
CREATE POLICY "匿名写入埋点" ON public.api_call_logs AS PERMISSIVE FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "service_role_bypass_policy" ON public.bank_snapshots AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.bank_snapshots AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.bank_snapshots AS PERMISSIVE FOR SELECT TO authenticated USING (true);

-- -----------------------------------------------------------------------------
-- v1.96.0 新增表（004/005）的 RLS 与默认策略
--   memory_canvas / memory_canvas_revisions / window_ledgers /
--   window_ledger_revisions / evolution_trials
-- -----------------------------------------------------------------------------
ALTER TABLE public.memory_canvas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memory_canvas_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.window_ledgers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.window_ledger_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evolution_trials ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service_role_bypass_policy" ON public.memory_canvas AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.memory_canvas AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.memory_canvas AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.memory_canvas_revisions AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.memory_canvas_revisions AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.memory_canvas_revisions AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.window_ledgers AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.window_ledgers AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.window_ledgers AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.window_ledger_revisions AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.window_ledger_revisions AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.window_ledger_revisions AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "service_role_bypass_policy" ON public.evolution_trials AS PERMISSIVE FOR ALL TO service_role USING (true);
CREATE POLICY "修改全部数据" ON public.evolution_trials AS PERMISSIVE FOR ALL TO authenticated USING (true);
CREATE POLICY "查看全部数据" ON public.evolution_trials AS PERMISSIVE FOR SELECT TO anon, authenticated USING (true);
