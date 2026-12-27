-- =============================================================================
-- 01-tables.sql — 23 张业务表 + 主键/外键/CHECK/索引/COMMENT（回放顺序 2/5）
-- 由 scripts/export-db-assets.mjs 从 deploy/db/raw/（导出时间 2026-12-09）生成。
-- =============================================================================
-- 幂等性：表用 CREATE TABLE IF NOT EXISTS、索引用 CREATE INDEX IF NOT EXISTS，
--         重复回放安全。CHECK 约束内联在 CREATE TABLE 中，已存在的表不会补加。
-- 建表顺序：按 FOREIGN KEY 依赖拓扑排序（banks 最先；content_refs 早于
--         world_facts / experiences，后者 FK 指向 content_refs）。
-- COMMENT 原文逐字保留（含 @type JSONB 注释，schema 生成依赖它）。
-- 尾部 CREATE TRIGGER 已剔除 → 见 03-triggers.sql。
-- =============================================================================

-- ---------------------------------------------------------------------------
-- [01/23] banks   (无 FK 依赖)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.banks (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name character varying(100) NOT NULL,
  background text NOT NULL DEFAULT ''::text,
  skepticism integer NOT NULL DEFAULT 50,
  literalism integer NOT NULL DEFAULT 50,
  empathy integer NOT NULL DEFAULT 50,
  is_shared boolean NOT NULL DEFAULT false,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  recall_prune_enabled boolean NOT NULL DEFAULT true,
  recall_dedup_enabled boolean NOT NULL DEFAULT true,
  prefer_observations boolean NOT NULL DEFAULT false,
  recall_gate_enabled boolean NOT NULL DEFAULT true,
  recall_min_score real NULL,
  recall_skill_gate_enabled boolean NOT NULL DEFAULT false,
  recall_graph_enabled boolean NOT NULL DEFAULT false,
  link_incremental_on_retain boolean NOT NULL DEFAULT false,
  link_semantic_threshold double precision NULL,
  embed_model character varying(128) NULL,
  CONSTRAINT banks_pkey PRIMARY KEY (id)
);
COMMENT ON COLUMN public.banks.recall_skill_gate_enabled IS 'L1 技能门控：开启后召回仅返回 status∈(candidate,active) 且 η≥minEtaForRetrieval 的技能卡，archived 永不返回；默认关闭';
COMMENT ON COLUMN public.banks.link_semantic_threshold IS 'link-build 实测语义距离阈值（P90），增量建边复用';
COMMENT ON COLUMN public.banks.link_incremental_on_retain IS 'retain 写入路径增量建边开关（默认关闭）';

-- ---------------------------------------------------------------------------
-- [02/23] content_refs   (FK 依赖: banks)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.content_refs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  ref_type character varying(30) NOT NULL DEFAULT 'degraded_fulltext'::character varying,
  source character varying(255) NULL,
  content_hash character varying(128) NULL,
  fulltext text NOT NULL,
  char_count integer NOT NULL DEFAULT 0,
  token_estimate integer NOT NULL DEFAULT 0,
  last_referenced_at timestamp(3) with time zone NULL,
  speaker character varying(20) NULL,
  context text NULL,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  CONSTRAINT content_refs_pkey PRIMARY KEY (id),
  CONSTRAINT ck_content_refs_speaker CHECK (((speaker IS NULL) OR ((speaker)::text = ANY ((ARRAY['user'::character varying, 'assistant'::character varying, 'system'::character varying, 'tool'::character varying, 'external'::character varying])::text[])))),
  CONSTRAINT content_refs_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id)
);
CREATE INDEX IF NOT EXISTS idx_content_refs_bank ON public.content_refs USING btree (bank_id);
CREATE INDEX IF NOT EXISTS idx_content_refs_last_referenced ON public.content_refs USING btree (last_referenced_at);

-- ---------------------------------------------------------------------------
-- [03/23] skill_cards   (无 FK 依赖)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.skill_cards (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  name character varying(255) NOT NULL,
  invocation_guide text NULL,
  procedure_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  parameters_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  examples_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  decision_guidance_json jsonb NULL,
  eta real NOT NULL DEFAULT 0.5,
  trials_attempted integer NOT NULL DEFAULT 0,
  trials_passed integer NOT NULL DEFAULT 0,
  status character varying(20) NOT NULL DEFAULT 'candidate'::character varying,
  source_memory_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  version integer NOT NULL DEFAULT 1,
  last_used_at timestamp with time zone NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  content_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  trigger_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  context_json jsonb NULL,
  io_json jsonb NULL,
  preconditions_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  verification_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  evidence_json jsonb NULL,
  invalidators_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  origin character varying(20) NOT NULL DEFAULT 'manual'::character varying,
  provenance_json jsonb NULL,
  superseded_by uuid NULL,
  CONSTRAINT skill_cards_pkey PRIMARY KEY (id),
  CONSTRAINT skill_cards_status_check CHECK (((status)::text = ANY ((ARRAY['candidate'::character varying, 'active'::character varying, 'archived'::character varying])::text[])))
);
CREATE INDEX IF NOT EXISTS idx_skill_cards_bank ON public.skill_cards USING btree (bank_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_skill_cards_bank_lower_name ON public.skill_cards USING btree (bank_id, lower((name)::text));
COMMENT ON COLUMN public.skill_cards.verification_json IS '@type { type: string, content?: string }[]';
COMMENT ON COLUMN public.skill_cards.trigger_json IS '@type string[]';
COMMENT ON COLUMN public.skill_cards.source_memory_ids IS '@type string[]';
COMMENT ON COLUMN public.skill_cards.provenance_json IS '@type { candidateId?: string, classifier?: { action: string, reason: string }, repairCount?: number, rediscovery?: number }';
COMMENT ON COLUMN public.skill_cards.procedure_json IS '@type { step: string, detail?: string }[]';
COMMENT ON COLUMN public.skill_cards.preconditions_json IS '@type string[]';
COMMENT ON COLUMN public.skill_cards.parameters_json IS '@type { name: string, description?: string }[]';
COMMENT ON COLUMN public.skill_cards.origin IS 'manual=人工上报 auto=自动生成 repair=失败修复 merge=同名归并';
COMMENT ON COLUMN public.skill_cards.io_json IS '@type { inputs?: { name: string, type?: string, required?: boolean }[], outputs?: { name: string, type?: string }[] }';
COMMENT ON COLUMN public.skill_cards.invalidators_json IS '@type string[]';
COMMENT ON COLUMN public.skill_cards.examples_json IS '@type string[]';
COMMENT ON COLUMN public.skill_cards.evidence_json IS '@type { memoryIds?: string[], episodeIds?: string[], toolWhitelist?: string[], support?: number, gain?: number }';
COMMENT ON COLUMN public.skill_cards.decision_guidance_json IS '@type { preference: string[], antiPattern: string[] }';
COMMENT ON COLUMN public.skill_cards.context_json IS '@type { project?: string, tools?: string[], env?: string, tags?: string[] }';
COMMENT ON COLUMN public.skill_cards.content_history IS '@type { version: number, invocationGuide?: string, procedure?: { step: string, detail?: string }[], parameters?: { name: string, description?: string }[], examples?: unknown[], decisionGuidance?: { preference: string[], antiPattern: string[] }, capturedAt: string, reason: string }[]';

-- ---------------------------------------------------------------------------
-- [04/23] agents   (FK 依赖: banks)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agents (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  agent_name character varying(100) NOT NULL,
  agent_type character varying(50) NOT NULL,
  bank_id uuid NOT NULL,
  channel character varying(10) NOT NULL DEFAULT 'B'::character varying,
  status character varying(20) NOT NULL DEFAULT 'pending'::character varying,
  skepticism integer NOT NULL DEFAULT 50,
  literalism integer NOT NULL DEFAULT 50,
  empathy integer NOT NULL DEFAULT 50,
  onboarded_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  api_key_ref character varying(255) NULL,
  CONSTRAINT agents_pkey PRIMARY KEY (id),
  CONSTRAINT agents_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id)
);
CREATE INDEX IF NOT EXISTS idx_agents_bank ON public.agents USING btree (bank_id);
COMMENT ON COLUMN public.agents.api_key_ref IS '智能体持有的 OpenAPI Key 标识（登记用，非密钥本身）';

-- ---------------------------------------------------------------------------
-- [05/23] belief_events   (FK 依赖: banks)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.belief_events (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  subject character varying(255) NOT NULL,
  event_type character varying(20) NOT NULL,
  old_id uuid NULL,
  old_hash character varying(128) NULL,
  new_id uuid NULL,
  new_hash character varying(128) NULL,
  preimage text NULL,
  detail text NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  CONSTRAINT belief_events_pkey PRIMARY KEY (id),
  CONSTRAINT belief_events_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id)
);
CREATE INDEX IF NOT EXISTS idx_belief_events_bank ON public.belief_events USING btree (bank_id);
CREATE INDEX IF NOT EXISTS idx_belief_events_old ON public.belief_events USING btree (old_id);

-- ---------------------------------------------------------------------------
-- [06/23] consolidation_runs   (无 FK 依赖)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.consolidation_runs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  candidates integer NOT NULL DEFAULT 0,
  merged integer NOT NULL DEFAULT 0,
  invalidated integer NOT NULL DEFAULT 0,
  detail text NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  CONSTRAINT consolidation_runs_pkey PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS idx_consolidation_runs_bank ON public.consolidation_runs USING btree (bank_id);

-- ---------------------------------------------------------------------------
-- [07/23] contradiction_pairs   (FK 依赖: banks)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contradiction_pairs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  side_a_id uuid NOT NULL,
  side_a_network character varying(20) NOT NULL,
  side_b_id uuid NOT NULL,
  side_b_network character varying(20) NOT NULL,
  side_a_excerpt text NOT NULL,
  side_b_excerpt text NOT NULL,
  llm_reason text NULL,
  status character varying(20) NOT NULL DEFAULT 'pending'::character varying,
  resolved_by character varying(255) NULL,
  resolved_at timestamp(3) with time zone NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  CONSTRAINT contradiction_pairs_pkey PRIMARY KEY (id),
  CONSTRAINT contradiction_pairs_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id),
  CONSTRAINT contradiction_pairs_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'keep_a'::character varying, 'keep_b'::character varying, 'dismissed'::character varying])::text[])))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_contradiction_pairs_unordered ON public.contradiction_pairs USING btree (bank_id, LEAST(side_a_id, side_b_id), GREATEST(side_a_id, side_b_id));
CREATE INDEX IF NOT EXISTS idx_contradiction_pairs_bank ON public.contradiction_pairs USING btree (bank_id);
COMMENT ON TABLE public.contradiction_pairs IS 'L5 一致性巡检矛盾对：候选对经 LLM 判定为 contradiction 后落库，pending 等待人工裁决（keep_a/keep_b/dismissed），无序对唯一索引保证同对只上报一次';

-- ---------------------------------------------------------------------------
-- [08/23] documents   (FK 依赖: banks)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.documents (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  name character varying(255) NOT NULL,
  status character varying(20) NOT NULL DEFAULT 'pending'::character varying,
  chunk_count integer NOT NULL DEFAULT 0,
  retained_count integer NOT NULL DEFAULT 0,
  error text NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  content_hash character varying(64) NULL,
  CONSTRAINT documents_pkey PRIMARY KEY (id),
  CONSTRAINT documents_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id)
);
CREATE INDEX IF NOT EXISTS idx_documents_bank ON public.documents USING btree (bank_id);
CREATE INDEX IF NOT EXISTS idx_documents_bank_hash ON public.documents USING btree (bank_id, content_hash);

-- ---------------------------------------------------------------------------
-- [09/23] entities   (FK 依赖: banks)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.entities (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  name character varying(255) NOT NULL,
  aliases jsonb NOT NULL DEFAULT '[]'::jsonb,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  CONSTRAINT entities_pkey PRIMARY KEY (id),
  CONSTRAINT entities_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_entities_bank_name ON public.entities USING btree (bank_id, name);
COMMENT ON COLUMN public.entities.aliases IS '@type string[]';

-- ---------------------------------------------------------------------------
-- [10/23] entity_merge_decisions   (FK 依赖: banks)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.entity_merge_decisions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  canonical character varying(255) NOT NULL,
  variants jsonb NOT NULL DEFAULT '[]'::jsonb,
  cluster_key character varying(64) NOT NULL,
  status character varying(20) NOT NULL DEFAULT 'dismissed'::character varying,
  reason text NULL,
  preimage jsonb NULL,
  preimage_complete boolean NOT NULL DEFAULT true,
  result jsonb NULL,
  resolved_by character varying(255) NULL,
  resolved_at timestamp(3) with time zone NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  CONSTRAINT entity_merge_decisions_pkey PRIMARY KEY (id),
  CONSTRAINT entity_merge_decisions_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id),
  CONSTRAINT entity_merge_decisions_status_check CHECK (((status)::text = ANY ((ARRAY['dismissed'::character varying, 'merged'::character varying, 'restored'::character varying])::text[])))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_entity_merge_decisions_cluster ON public.entity_merge_decisions USING btree (bank_id, cluster_key);
CREATE INDEX IF NOT EXISTS idx_entity_merge_decisions_bank_status ON public.entity_merge_decisions USING btree (bank_id, status);
COMMENT ON TABLE public.entity_merge_decisions IS '实体合并人工裁决留痕：dismissed 否决出队 / merged 已合并含前像 / restored 已还原';
COMMENT ON COLUMN public.entity_merge_decisions.variants IS '@type string[]';
COMMENT ON COLUMN public.entity_merge_decisions.result IS '@type { entitiesMerged: number, relationsRewritten: number, relationsDeduped: number, memoriesRetagged: number }';
COMMENT ON COLUMN public.entity_merge_decisions.preimage IS '@type { entities: Array<{ name: string, aliases: string[] }>, relationsRewritten: Array<{ id: string, src: string, dst: string }>, relationsDeleted: Array<{ src: string, dst: string, relation: string, relationType: string|null, linkFamily: string|null, weight: number|null, validFrom: string|null }>, memories: Array<{ network: string, id: string, entities: string[] }> }';

-- ---------------------------------------------------------------------------
-- [11/23] experiences   (FK 依赖: banks, content_refs)
-- ---------------------------------------------------------------------------
-- 注：embedding 列为 vector(1024)（平台 DDL 快照会丢 typmod，由 core.mjs 还原）；
--     HNSW 索引要求 ≤2000 维，当前 1024 维可建。
CREATE TABLE IF NOT EXISTS public.experiences (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  content text NOT NULL,
  agent character varying(255) NOT NULL DEFAULT ''::character varying,
  task_id character varying(255) NULL,
  occurred_at timestamp(3) with time zone NULL,
  entities jsonb NOT NULL DEFAULT '[]'::jsonb,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  embedding public.vector(1024) NULL,
  bm25_terms text NULL,
  ref_id uuid NULL,
  entities_backfilled_at timestamp with time zone NULL,
  occurred_end timestamp(3) with time zone NULL,
  speaker character varying(20) NULL,
  context text NULL,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  CONSTRAINT experiences_pkey PRIMARY KEY (id),
  CONSTRAINT ck_experiences_speaker CHECK (((speaker IS NULL) OR ((speaker)::text = ANY ((ARRAY['user'::character varying, 'assistant'::character varying, 'system'::character varying, 'tool'::character varying, 'external'::character varying])::text[])))),
  CONSTRAINT experiences_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id),
  CONSTRAINT experiences_ref_id_fkey FOREIGN KEY (ref_id) REFERENCES public.content_refs(id)
);
CREATE INDEX IF NOT EXISTS idx_experiences_bank ON public.experiences USING btree (bank_id);
CREATE INDEX IF NOT EXISTS idx_experiences_occurred ON public.experiences USING btree (bank_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_experiences_embedding ON public.experiences USING hnsw (embedding public.vector_cosine_ops);
CREATE INDEX IF NOT EXISTS idx_experiences_bm25 ON public.experiences USING gin (to_tsvector('simple'::regconfig, bm25_terms));
CREATE INDEX IF NOT EXISTS idx_experiences_entities_gin ON public.experiences USING gin (entities);
CREATE INDEX IF NOT EXISTS idx_experiences_entities_backfill ON public.experiences USING btree (id) WHERE (entities_backfilled_at IS NULL);
COMMENT ON COLUMN public.experiences.occurred_end IS '跨期事件区间终点（v1.47.0）：NULL=单点事件；提取链路暂不产出，预留与 world_facts 同构';
COMMENT ON COLUMN public.experiences.entities IS '@type string[]';
COMMENT ON COLUMN public.experiences.embedding IS 'AI embedding：由 rds_ai.ai_embed 根据 content 生成；模型 Doubao-embedding-vision，1024 维。';

-- ---------------------------------------------------------------------------
-- [12/23] invalidated_memory_units   (无 FK 依赖)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invalidated_memory_units (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  source_table character varying(20) NOT NULL,
  source_id uuid NOT NULL,
  content text NOT NULL,
  reason character varying(50) NOT NULL,
  detail text NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  causal_links jsonb NOT NULL DEFAULT '[]'::jsonb,
  preimage jsonb NULL,
  restored_at timestamp(3) with time zone NULL,
  CONSTRAINT invalidated_memory_units_pkey PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS idx_invalidated_bank ON public.invalidated_memory_units USING btree (bank_id);
CREATE INDEX IF NOT EXISTS idx_invalidated_source ON public.invalidated_memory_units USING btree (source_table, source_id);
COMMENT ON COLUMN public.invalidated_memory_units.source_table IS 'world_facts | experiences | observations';
COMMENT ON COLUMN public.invalidated_memory_units.reason IS 'duplicate | stale | reflect_revision';
COMMENT ON COLUMN public.invalidated_memory_units.preimage IS '@type { [key: string]: unknown } | null 撤回前原行完整快照（ camelCase 字段），还原必需；旧存档行为 NULL';
COMMENT ON COLUMN public.invalidated_memory_units.causal_links IS '@type { srcId: string; dstId: string; srcNetwork: string; dstNetwork: string; linkType: string; family: string; relation: string | null; weight: number; validFrom: string | null }[] 撤回时该记忆全部端点边描述符（含四族），还原时按此重建';

-- ---------------------------------------------------------------------------
-- [13/23] link_build_runs   (FK 依赖: banks)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.link_build_runs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  family character varying(32) NOT NULL,
  started_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at timestamp(3) with time zone NULL,
  edges integer NOT NULL DEFAULT 0,
  status character varying(16) NOT NULL DEFAULT 'running'::character varying,
  error text NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  mode character varying(16) NOT NULL DEFAULT 'incremental'::character varying,
  bank_name character varying(255) NOT NULL DEFAULT ''::character varying,
  switches jsonb NULL,
  CONSTRAINT link_build_runs_pkey PRIMARY KEY (id),
  CONSTRAINT link_build_runs_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id),
  CONSTRAINT link_build_runs_status_check CHECK (((status)::text = ANY ((ARRAY['running'::character varying, 'ok'::character varying, 'failed'::character varying])::text[]))),
  CONSTRAINT link_build_runs_family_check CHECK (((family)::text = ANY ((ARRAY['temporal'::character varying, 'semantic'::character varying, 'entity'::character varying, 'causal'::character varying])::text[])))
);
CREATE INDEX IF NOT EXISTS idx_link_build_runs_bank ON public.link_build_runs USING btree (bank_id, started_at DESC);
COMMENT ON TABLE public.link_build_runs IS '链接层构造运行记录：每库每族一条，失败留痕';
COMMENT ON COLUMN public.link_build_runs.switches IS '@type { recallGraphEnabled: boolean; linkIncrementalOnRetain: boolean; linkSemanticThreshold: number | null }';
COMMENT ON COLUMN public.link_build_runs.mode IS '构建模式：incremental=按族增量补建（默认）/ full=全量重建（需显式确认）';
COMMENT ON COLUMN public.link_build_runs.bank_name IS '触发时目标库名快照';

-- ---------------------------------------------------------------------------
-- [14/23] memory_links   (FK 依赖: banks)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.memory_links (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  src_memory_id uuid NOT NULL,
  dst_memory_id uuid NOT NULL,
  src_network character varying(20) NOT NULL,
  dst_network character varying(20) NOT NULL,
  link_family character varying(32) NOT NULL,
  relation text NULL,
  weight double precision NOT NULL DEFAULT 1.0,
  valid_from timestamp(3) with time zone NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  link_type character varying(32) NOT NULL,
  CONSTRAINT memory_links_pkey PRIMARY KEY (id),
  CONSTRAINT memory_links_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id)
);
CREATE INDEX IF NOT EXISTS idx_memory_links_bank ON public.memory_links USING btree (bank_id);
CREATE INDEX IF NOT EXISTS idx_memory_links_src ON public.memory_links USING btree (src_memory_id);
CREATE INDEX IF NOT EXISTS idx_memory_links_dst ON public.memory_links USING btree (dst_memory_id);
CREATE INDEX IF NOT EXISTS idx_memory_links_family ON public.memory_links USING btree (link_family);
CREATE UNIQUE INDEX IF NOT EXISTS uq_memory_links_typed_edge ON public.memory_links USING btree (src_memory_id, dst_memory_id, link_type, COALESCE(relation, ''::text));
CREATE INDEX IF NOT EXISTS idx_memory_links_type ON public.memory_links USING btree (link_type);
COMMENT ON COLUMN public.memory_links.src_network IS '边起点所在网络表：world_facts / experiences / observations';
COMMENT ON COLUMN public.memory_links.link_type IS 'v1.23.0 七型边：temporal/semantic/entity/causes/caused_by/enables/prevents；caused_by 有向 src=结果记忆 dst=原因记忆；link_family 为派生统计列';
COMMENT ON COLUMN public.memory_links.link_family IS '链接族：temporal / semantic / entity / causal';
COMMENT ON COLUMN public.memory_links.dst_network IS '边终点所在网络表：world_facts / experiences / observations';

-- ---------------------------------------------------------------------------
-- [15/23] mental_models   (FK 依赖: banks)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mental_models (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  question text NOT NULL,
  answer text NOT NULL DEFAULT ''::text,
  refreshed_at timestamp(3) with time zone NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  history jsonb NOT NULL DEFAULT '[]'::jsonb,
  speaker character varying(20) NULL,
  context text NULL,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  CONSTRAINT mental_models_pkey PRIMARY KEY (id),
  CONSTRAINT ck_mental_models_speaker CHECK (((speaker IS NULL) OR ((speaker)::text = ANY ((ARRAY['user'::character varying, 'assistant'::character varying, 'system'::character varying, 'tool'::character varying, 'external'::character varying])::text[])))),
  CONSTRAINT mental_models_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id)
);
CREATE INDEX IF NOT EXISTS idx_mental_models_bank ON public.mental_models USING btree (bank_id);
COMMENT ON COLUMN public.mental_models.history IS '@type { answer: string; refreshedAt: string | null; capturedAt: string }[] 答案覆盖前前像（最多保留最近 20 条，TS 侧截断）';

-- ---------------------------------------------------------------------------
-- [16/23] observations   (FK 依赖: banks)
-- ---------------------------------------------------------------------------
-- 注：embedding 列为 vector(1024)（平台 DDL 快照会丢 typmod，由 core.mjs 还原）；
--     HNSW 索引要求 ≤2000 维，当前 1024 维可建。
CREATE TABLE IF NOT EXISTS public.observations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  statement text NOT NULL,
  confidence real NOT NULL DEFAULT 0.5,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  proof_count integer NOT NULL DEFAULT 1,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  embedding public.vector(1024) NULL,
  source_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  bm25_terms text NULL,
  entities jsonb NOT NULL DEFAULT '[]'::jsonb,
  entities_backfilled_at timestamp with time zone NULL,
  occurred_at timestamp(3) with time zone NULL,
  speaker character varying(20) NULL,
  context text NULL,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  CONSTRAINT observations_pkey PRIMARY KEY (id),
  CONSTRAINT ck_observations_speaker CHECK (((speaker IS NULL) OR ((speaker)::text = ANY ((ARRAY['user'::character varying, 'assistant'::character varying, 'system'::character varying, 'tool'::character varying, 'external'::character varying])::text[])))),
  CONSTRAINT observations_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id)
);
CREATE INDEX IF NOT EXISTS idx_observations_bank ON public.observations USING btree (bank_id);
CREATE INDEX IF NOT EXISTS idx_observations_embedding ON public.observations USING hnsw (embedding public.vector_cosine_ops);
CREATE INDEX IF NOT EXISTS idx_observations_bm25 ON public.observations USING gin (to_tsvector('simple'::regconfig, bm25_terms));
CREATE INDEX IF NOT EXISTS idx_observations_entities_backfill ON public.observations USING btree (id) WHERE (entities_backfilled_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_observations_entities_gin ON public.observations USING gin (entities);
CREATE INDEX IF NOT EXISTS idx_observations_occurred_at ON public.observations USING btree (occurred_at);
CREATE INDEX IF NOT EXISTS idx_observations_bank_created ON public.observations USING btree (bank_id, _created_at);
COMMENT ON COLUMN public.observations.source_ids IS '@type string[]';
COMMENT ON COLUMN public.observations.evidence IS '@type string[]';
COMMENT ON COLUMN public.observations.entities IS '@type string[]';
COMMENT ON COLUMN public.observations.embedding IS 'AI embedding：由 rds_ai.ai_embed 根据 statement 生成；模型 Doubao-embedding-vision，1024 维。';

-- ---------------------------------------------------------------------------
-- [17/23] relations   (FK 依赖: banks)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.relations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  src character varying(255) NOT NULL,
  dst character varying(255) NOT NULL,
  relation character varying(255) NOT NULL,
  valid_from timestamp(3) with time zone NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  relation_type character varying(64) NULL,
  link_family character varying(32) NULL,
  CONSTRAINT relations_pkey PRIMARY KEY (id),
  CONSTRAINT relations_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id)
);
CREATE INDEX IF NOT EXISTS idx_relations_bank ON public.relations USING btree (bank_id);
CREATE INDEX IF NOT EXISTS idx_relations_relation_type ON public.relations USING btree (relation_type);
CREATE INDEX IF NOT EXISTS idx_relations_link_family ON public.relations USING btree (link_family);

-- ---------------------------------------------------------------------------
-- [18/23] retain_audit   (FK 依赖: banks)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.retain_audit (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  source character varying(255) NOT NULL,
  raw_digest text NOT NULL,
  hash character varying(128) NOT NULL,
  status character varying(20) NOT NULL,
  detail text NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  CONSTRAINT retain_audit_pkey PRIMARY KEY (id),
  CONSTRAINT retain_audit_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id)
);
CREATE INDEX IF NOT EXISTS idx_retain_audit_bank ON public.retain_audit USING btree (bank_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_retain_audit_inflight ON public.retain_audit USING btree (bank_id, hash) WHERE ((status)::text = ANY ((ARRAY['processing'::character varying, 'extracting'::character varying])::text[]));

-- ---------------------------------------------------------------------------
-- [19/23] skill_candidates   (FK 依赖: banks)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.skill_candidates (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  status character varying(20) NOT NULL DEFAULT 'pending'::character varying,
  fingerprint character varying(64) NOT NULL,
  name character varying(255) NOT NULL,
  draft_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  classifier_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  verifier_json jsonb NULL,
  evidence_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  decided_by public.user_profile NULL,
  decided_at timestamp(3) with time zone NULL,
  reject_reason character varying(500) NULL,
  skill_id uuid NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  CONSTRAINT skill_candidates_pkey PRIMARY KEY (id),
  CONSTRAINT skill_candidates_bank_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id),
  CONSTRAINT skill_candidates_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'accepted'::character varying, 'rejected'::character varying, 'merged'::character varying, 'superseded'::character varying, 'verify_failed'::character varying])::text[])))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_skill_candidates_bank_fp ON public.skill_candidates USING btree (bank_id, fingerprint) WHERE ((status)::text = 'pending'::text);
CREATE INDEX IF NOT EXISTS idx_skill_candidates_status ON public.skill_candidates USING btree (bank_id, status, _created_at);
COMMENT ON COLUMN public.skill_candidates.verifier_json IS '@type { toolCoverage: number, resonance: number, structural: boolean, refsAlive: boolean, passed: boolean }';
COMMENT ON COLUMN public.skill_candidates.evidence_json IS '@type { memoryIds: string[], episodeIds: string[], toolWhitelist: string[] }';
COMMENT ON COLUMN public.skill_candidates.draft_json IS '@type { name: string, trigger: string[], steps: { step: string, detail?: string, tool?: string, onFail?: string }[], parameters: { name: string, description?: string }[], examples: string[], preconditions: string[], preference: string[], antiPattern: string[], verification: { type: string, content: string }[], invalidators: string[] }';
COMMENT ON COLUMN public.skill_candidates.classifier_json IS '@type { action: string, reason: string, similarCardIds?: string[], similarity?: number, support: number, gain: number, targetId?: string }';

-- ---------------------------------------------------------------------------
-- [20/23] skill_events   (FK 依赖: skill_cards)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.skill_events (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  skill_id uuid NOT NULL,
  event_type character varying(20) NOT NULL,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  CONSTRAINT skill_events_pkey PRIMARY KEY (id),
  CONSTRAINT skill_events_skill_fkey FOREIGN KEY (skill_id) REFERENCES public.skill_cards(id),
  CONSTRAINT skill_events_type_check CHECK (((event_type)::text = ANY ((ARRAY['created'::character varying, 'trial'::character varying, 'promoted'::character varying, 'archived'::character varying, 'rehabbed'::character varying, 'note'::character varying, 'thumbs_up'::character varying, 'thumbs_down'::character varying, 'revised'::character varying, 'restored'::character varying, 'extracted'::character varying, 'classified'::character varying, 'verified'::character varying, 'verify_failed'::character varying, 'candidate_rejected'::character varying, 'repaired'::character varying, 'retired'::character varying, 'superseded'::character varying])::text[])))
);
CREATE INDEX IF NOT EXISTS idx_skill_events_bank ON public.skill_events USING btree (bank_id);
CREATE INDEX IF NOT EXISTS idx_skill_events_skill ON public.skill_events USING btree (skill_id);
COMMENT ON COLUMN public.skill_events.payload_json IS '@type { [key: string]: unknown }';

-- ---------------------------------------------------------------------------
-- [21/23] task_episodes   (FK 依赖: banks)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task_episodes (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  agent character varying(255) NULL,
  task_id character varying(255) NULL,
  goal text NOT NULL,
  outcome character varying(20) NOT NULL DEFAULT 'unknown'::character varying,
  steps_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  reward_json jsonb NULL,
  source character varying(30) NOT NULL DEFAULT 'openapi'::character varying,
  outcome_reason character varying(120) NULL,
  processed_at timestamp(6) with time zone NULL,
  occurred_at timestamp(3) with time zone NULL,
  fingerprint character varying(64) NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  CONSTRAINT task_episodes_pkey PRIMARY KEY (id),
  CONSTRAINT task_episodes_bank_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id),
  CONSTRAINT task_episodes_outcome_check CHECK (((outcome)::text = ANY ((ARRAY['success'::character varying, 'failure'::character varying, 'unknown'::character varying])::text[])))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_task_episodes_bank_task ON public.task_episodes USING btree (bank_id, task_id) WHERE (task_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_task_episodes_scan ON public.task_episodes USING btree (bank_id, processed_at);
CREATE INDEX IF NOT EXISTS idx_task_episodes_occurred ON public.task_episodes USING btree (bank_id, occurred_at);
COMMENT ON COLUMN public.task_episodes.steps_json IS '@type { obs: string, action: string, tool?: string, ok?: boolean, detail?: string }[]';
COMMENT ON COLUMN public.task_episodes.reward_json IS '@type { goalAchievement?: number, processQuality?: number, userSatisfaction?: number, rHuman?: number, vMean?: number }';
COMMENT ON COLUMN public.task_episodes.processed_at IS '候选扫描行级已处理标记，NULL=未扫描';
COMMENT ON COLUMN public.task_episodes.outcome_reason IS '准入门拒收原因，NULL=通过';

-- ---------------------------------------------------------------------------
-- [22/23] usage_metrics   (无 FK 依赖)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.usage_metrics (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NULL,
  phase character varying(40) NOT NULL,
  plugin_key character varying(100) NULL,
  call_count integer NOT NULL DEFAULT 1,
  prompt_tokens integer NOT NULL DEFAULT 0,
  completion_tokens integer NOT NULL DEFAULT 0,
  duration_ms integer NOT NULL DEFAULT 0,
  success boolean NOT NULL DEFAULT true,
  detail text NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  CONSTRAINT usage_metrics_pkey PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS idx_usage_metrics_phase ON public.usage_metrics USING btree (phase);
CREATE INDEX IF NOT EXISTS idx_usage_metrics_created ON public.usage_metrics USING btree (_created_at);

-- ---------------------------------------------------------------------------
-- [23/23] world_facts   (FK 依赖: banks, content_refs)
-- ---------------------------------------------------------------------------
-- 注：embedding 列为 vector(1024)（平台 DDL 快照会丢 typmod，由 core.mjs 还原）；
--     HNSW 索引要求 ≤2000 维，当前 1024 维可建。
CREATE TABLE IF NOT EXISTS public.world_facts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  content text NOT NULL,
  source character varying(255) NOT NULL,
  occurred_at timestamp(3) with time zone NULL,
  entities jsonb NOT NULL DEFAULT '[]'::jsonb,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL DEFAULT
CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL::public.user_profile
    ELSE (concat('(', current_setting('app.user_id'::text, true), ')'))::public.user_profile
END,
  embedding public.vector(1024) NULL,
  bm25_terms text NULL,
  ref_id uuid NULL,
  entities_backfilled_at timestamp with time zone NULL,
  date_precision character varying(10) NULL,
  caused_by jsonb NOT NULL DEFAULT '[]'::jsonb,
  occurred_end timestamp(3) with time zone NULL,
  speaker character varying(20) NULL,
  context text NULL,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  CONSTRAINT world_facts_pkey PRIMARY KEY (id),
  CONSTRAINT ck_world_facts_speaker CHECK (((speaker IS NULL) OR ((speaker)::text = ANY ((ARRAY['user'::character varying, 'assistant'::character varying, 'system'::character varying, 'tool'::character varying, 'external'::character varying])::text[])))),
  CONSTRAINT world_facts_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id),
  CONSTRAINT world_facts_ref_id_fkey FOREIGN KEY (ref_id) REFERENCES public.content_refs(id)
);
CREATE INDEX IF NOT EXISTS idx_world_facts_bank ON public.world_facts USING btree (bank_id);
CREATE INDEX IF NOT EXISTS idx_world_facts_occurred ON public.world_facts USING btree (bank_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_world_facts_embedding ON public.world_facts USING hnsw (embedding public.vector_cosine_ops);
CREATE INDEX IF NOT EXISTS idx_world_facts_bm25 ON public.world_facts USING gin (to_tsvector('simple'::regconfig, bm25_terms));
CREATE INDEX IF NOT EXISTS idx_world_facts_entities_gin ON public.world_facts USING gin (entities);
CREATE INDEX IF NOT EXISTS idx_world_facts_entities_backfill ON public.world_facts USING btree (id) WHERE (entities_backfilled_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_world_facts_bank_created ON public.world_facts USING btree (bank_id, _created_at);
CREATE INDEX IF NOT EXISTS idx_world_facts_occurred_end ON public.world_facts USING btree (bank_id, occurred_end) WHERE (occurred_end IS NOT NULL);
COMMENT ON COLUMN public.world_facts.occurred_end IS '跨期事件区间终点（v1.47.0）：NULL=单点事件；非空时与 occurred_at 构成闭区间，temporal 召回按区间与查询窗重叠判定';
COMMENT ON COLUMN public.world_facts.entities IS '@type string[]';
COMMENT ON COLUMN public.world_facts.embedding IS 'AI embedding：由 rds_ai.ai_embed 根据 content 生成；模型 Doubao-embedding-vision，1024 维。';
COMMENT ON COLUMN public.world_facts.date_precision IS '日期粒度 day/month/year，NULL=未知不参与 recency 封顶';
COMMENT ON COLUMN public.world_facts.caused_by IS '@type string[] 导致该事实的原因描述列表（AI 提取，优先复用原因事实原文），无因果为空数组';

-- CHECK 约束：快照中 8 条全部内联在 CREATE TABLE 内（无需补充 ALTER）：
--   contradiction_pairs.contradiction_pairs_status_check
--   link_build_runs.link_build_runs_family_check
--   link_build_runs.link_build_runs_status_check
--   skill_cards.skill_cards_status_check
--   skill_events.skill_events_type_check
--   task_episodes.task_episodes_outcome_check
--   skill_candidates.skill_candidates_status_check
--   entity_merge_decisions.entity_merge_decisions_status_check

-- 唯一索引：快照中 10 个全部已在各表 DDL 内联（CREATE UNIQUE INDEX IF NOT EXISTS）：
--   contradiction_pairs.idx_contradiction_pairs_unordered
--   entities.idx_entities_bank_name
--   memory_links.uq_memory_links_typed_edge
--   retain_audit.uq_retain_audit_inflight
--   skill_cards.uq_skill_cards_bank_lower_name
--   skill_candidates.skill_candidates_pkey
--   skill_candidates.uq_skill_candidates_bank_fp
--   task_episodes.task_episodes_pkey
--   task_episodes.uq_task_episodes_bank_task
--   entity_merge_decisions.uq_entity_merge_decisions_cluster

-- ---------------------------------------------------------------------------
-- v1.94.0 结构化说话人归属：tags GIN 索引与列注释（列已内联在各建表块）
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_world_facts_tags ON public.world_facts USING gin (tags jsonb_path_ops);
CREATE INDEX IF NOT EXISTS idx_experiences_tags ON public.experiences USING gin (tags jsonb_path_ops);
CREATE INDEX IF NOT EXISTS idx_observations_tags ON public.observations USING gin (tags jsonb_path_ops);
CREATE INDEX IF NOT EXISTS idx_mental_models_tags ON public.mental_models USING gin (tags jsonb_path_ops);
CREATE INDEX IF NOT EXISTS idx_content_refs_tags ON public.content_refs USING gin (tags jsonb_path_ops);
COMMENT ON COLUMN public.world_facts.speaker IS '说话人：user/assistant/system/tool/external，NULL=未标注';
COMMENT ON COLUMN public.world_facts.context IS '写入时调用方给出的自由上下文';
COMMENT ON COLUMN public.world_facts.tags IS '@type string[]';
COMMENT ON COLUMN public.experiences.speaker IS '说话人：user/assistant/system/tool/external，NULL=未标注';
COMMENT ON COLUMN public.experiences.context IS '写入时调用方给出的自由上下文';
COMMENT ON COLUMN public.experiences.tags IS '@type string[]';
COMMENT ON COLUMN public.observations.speaker IS '说话人：user/assistant/system/tool/external，NULL=未标注';
COMMENT ON COLUMN public.observations.context IS '写入时调用方给出的自由上下文';
COMMENT ON COLUMN public.observations.tags IS '@type string[]';
COMMENT ON COLUMN public.mental_models.speaker IS '说话人：user/assistant/system/tool/external，NULL=未标注';
COMMENT ON COLUMN public.mental_models.context IS '写入时调用方给出的自由上下文';
COMMENT ON COLUMN public.mental_models.tags IS '@type string[]';
COMMENT ON COLUMN public.content_refs.speaker IS '说话人：user/assistant/system/tool/external，NULL=未标注';
COMMENT ON COLUMN public.content_refs.context IS '写入时调用方给出的自由上下文';
COMMENT ON COLUMN public.content_refs.tags IS '@type string[]';

-- ---------------------------------------------------------------------------
-- v1.93.0 / 002-console-gaps.sql 的基线补齐（此前只写了迁移、基线缺表缺列）
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.api_keys (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NULL,
  agent_id uuid NULL,
  label character varying(100) NOT NULL,
  key_prefix character varying(16) NOT NULL,
  key_hash character varying(128) NOT NULL,
  status character varying(20) NOT NULL DEFAULT 'active'::character varying,
  last_used_at timestamp(3) with time zone NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL,
  CONSTRAINT api_keys_pkey PRIMARY KEY (id),
  CONSTRAINT api_keys_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE,
  CONSTRAINT api_keys_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_api_keys_hash ON public.api_keys USING btree (key_hash);
CREATE INDEX IF NOT EXISTS idx_api_keys_bank ON public.api_keys USING btree (bank_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_agent ON public.api_keys USING btree (agent_id);

CREATE TABLE IF NOT EXISTS public.api_call_logs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NULL,
  agent_id uuid NULL,
  channel character varying(20) NOT NULL,
  operation character varying(64) NOT NULL,
  status character varying(20) NOT NULL,
  latency_ms integer NOT NULL DEFAULT 0,
  key_id uuid NULL,
  detail text NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL,
  CONSTRAINT api_call_logs_pkey PRIMARY KEY (id),
  CONSTRAINT api_call_logs_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_api_call_logs_bank_created ON public.api_call_logs USING btree (bank_id, _created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_call_logs_key_created ON public.api_call_logs USING btree (key_id, _created_at DESC);

CREATE TABLE IF NOT EXISTS public.bank_snapshots (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  reason character varying(32) NOT NULL,
  counts jsonb NOT NULL DEFAULT '{}'::jsonb,
  payload jsonb NOT NULL,
  restored_bank_id uuid NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL,
  CONSTRAINT bank_snapshots_pkey PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS idx_bank_snapshots_bank ON public.bank_snapshots USING btree (bank_id, _created_at DESC);
COMMENT ON COLUMN public.api_keys.key_hash IS 'API Key 的 sha256；明文只在签发响应中返回一次';
COMMENT ON COLUMN public.api_call_logs.detail IS '调用摘要（不记正文与密钥）';
COMMENT ON COLUMN public.bank_snapshots.payload IS '@type { bank: object; networks: object[]; skills: object[] } 快照内容';

-- ---------------------------------------------------------------------------
-- v1.96.0 新增表（004-canvas-and-window-ledger.sql / 005-evolution-ledger.sql）
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.memory_canvas (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  content text NOT NULL DEFAULT ''::text,
  revision integer NOT NULL DEFAULT 1,
  max_chars integer NOT NULL DEFAULT 16000,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL,
  CONSTRAINT memory_canvas_pkey PRIMARY KEY (id),
  CONSTRAINT memory_canvas_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_memory_canvas_bank ON public.memory_canvas USING btree (bank_id);
CREATE TABLE IF NOT EXISTS public.memory_canvas_revisions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  revision integer NOT NULL,
  action character varying(16) NOT NULL,
  section character varying(255) NULL,
  previous_text text NULL,
  new_text text NULL,
  content text NOT NULL,
  reason text NULL,
  source_ref character varying(255) NULL,
  refs_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  unverified_refs_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  operation_id character varying(128) NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL,
  CONSTRAINT memory_canvas_revisions_pkey PRIMARY KEY (id),
  CONSTRAINT memory_canvas_revisions_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_memory_canvas_revisions_bank_revision ON public.memory_canvas_revisions USING btree (bank_id, revision);
CREATE UNIQUE INDEX IF NOT EXISTS uq_memory_canvas_revisions_bank_operation ON public.memory_canvas_revisions USING btree (bank_id, operation_id);
CREATE INDEX IF NOT EXISTS idx_memory_canvas_revisions_bank_created ON public.memory_canvas_revisions USING btree (bank_id, _created_at DESC);
CREATE TABLE IF NOT EXISTS public.window_ledgers (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  window_key character varying(100) NOT NULL DEFAULT 'default'::character varying,
  content text NOT NULL DEFAULT ''::text,
  revision integer NOT NULL DEFAULT 1,
  max_chars integer NOT NULL DEFAULT 8000,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL,
  CONSTRAINT window_ledgers_pkey PRIMARY KEY (id),
  CONSTRAINT window_ledgers_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_window_ledgers_bank_window ON public.window_ledgers USING btree (bank_id, window_key);
CREATE TABLE IF NOT EXISTS public.window_ledger_revisions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  window_key character varying(100) NOT NULL,
  revision integer NOT NULL,
  mode character varying(16) NOT NULL,
  section character varying(255) NULL,
  summary text NULL,
  reason character varying(255) NULL,
  previous_content text NULL,
  content text NOT NULL,
  command_id character varying(128) NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL,
  CONSTRAINT window_ledger_revisions_pkey PRIMARY KEY (id),
  CONSTRAINT window_ledger_revisions_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_window_ledger_revisions_bank_window_revision ON public.window_ledger_revisions USING btree (bank_id, window_key, revision);
CREATE UNIQUE INDEX IF NOT EXISTS uq_window_ledger_revisions_bank_window_command ON public.window_ledger_revisions USING btree (bank_id, window_key, command_id);
CREATE INDEX IF NOT EXISTS idx_window_ledger_revisions_bank_window_created ON public.window_ledger_revisions USING btree (bank_id, window_key, _created_at DESC);
CREATE TABLE IF NOT EXISTS public.evolution_trials (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  proposal_id character varying(128) NOT NULL DEFAULT 'manual'::character varying,
  category character varying(64) NOT NULL DEFAULT 'manual'::character varying,
  target_type character varying(32) NOT NULL DEFAULT 'skill_card'::character varying,
  target_id uuid NOT NULL,
  action character varying(64) NOT NULL,
  status character varying(20) NOT NULL DEFAULT 'registered'::character varying,
  baseline_hash character varying(64) NOT NULL,
  candidate_hash character varying(64) NOT NULL,
  baseline_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  candidate_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  prediction_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  rollback_thresholds_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  guardrails_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  measured_delta_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  decision_reasons_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  evaluated_at timestamp(3) with time zone NULL,
  _created_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by public.user_profile NULL,
  _updated_at timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by public.user_profile NULL,
  CONSTRAINT evolution_trials_pkey PRIMARY KEY (id),
  CONSTRAINT evolution_trials_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evolution_trials_bank_status ON public.evolution_trials USING btree (bank_id, status);
CREATE INDEX IF NOT EXISTS idx_evolution_trials_bank_target ON public.evolution_trials USING btree (bank_id, target_id);
CREATE INDEX IF NOT EXISTS idx_evolution_trials_bank_created ON public.evolution_trials USING btree (bank_id, _created_at DESC);
COMMENT ON TABLE public.memory_canvas IS '每库一份常驻小画布（SELF 画布）：Agent 主动 promote/rewrite/evict 的长期常驻上下文，带硬字符预算';
COMMENT ON TABLE public.memory_canvas_revisions IS '常驻画布修订留痕：每次 promote/rewrite/evict/rollback 的完整快照与前像，可按 revision 还原';
COMMENT ON COLUMN public.memory_canvas_revisions.refs_json IS '@type string[]';
COMMENT ON COLUMN public.memory_canvas_revisions.unverified_refs_json IS '@type string[]';
COMMENT ON TABLE public.window_ledgers IS '窗口小账本：按 window_key 保存当前窗口的进度/结论/避坑点，带硬字符预算与版本 CAS';
COMMENT ON TABLE public.window_ledger_revisions IS '窗口小账本修订留痕：command_id 幂等回执 + 前后快照，可按 revision 还原';
COMMENT ON TABLE public.evolution_trials IS '可验证自我进化账本：预注册（基线/候选快照、预测、回滚阈值、红线保护）→ 回放/消融裁决 → 接受或回滚';
COMMENT ON COLUMN public.evolution_trials.baseline_snapshot IS '@type { [key: string]: unknown }';
COMMENT ON COLUMN public.evolution_trials.candidate_snapshot IS '@type { [key: string]: unknown }';
COMMENT ON COLUMN public.evolution_trials.prediction_json IS '@type { [key: string]: unknown }';
COMMENT ON COLUMN public.evolution_trials.rollback_thresholds_json IS '@type { maxEtaDrop?: number; minNewTrials?: number; minPassRate?: number; maxTokenIncrease?: number }';
COMMENT ON COLUMN public.evolution_trials.guardrails_json IS '@type { protectedRedline?: boolean; requiresReplayAcceptance?: boolean }';
COMMENT ON COLUMN public.evolution_trials.measured_delta_json IS '@type { [key: string]: unknown }';
COMMENT ON COLUMN public.evolution_trials.decision_reasons_json IS '@type string[]';
