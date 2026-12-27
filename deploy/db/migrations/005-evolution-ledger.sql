-- 005-evolution-ledger.sql — v1.96.0 可验证自我进化账本（技能卡预注册 trial）
--
-- 只增不改；每条语句自身幂等（IF NOT EXISTS），可重复执行。
-- 禁止在本文件里使用 CONCURRENTLY（runner 在事务内执行，25001 会直接失败）。
--
-- 对应基线：deploy/db/01-tables.sql 末尾「v1.96.0 新增表」段；RLS/策略在
-- 04-rls-policies.sql 末尾。
--
-- 语义：所有候选改版先预注册（基线/候选快照 + 预测 + 回滚阈值 + 红线保护），
-- 经确定性回放/消融裁决后 accepted / rejected / rolled_back；接受后的试验若
-- 触发回滚阈值（η 下跌、新试验通过率不达标）由 trial 生命周期自动回滚基线。

CREATE TABLE IF NOT EXISTS evolution_trials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  proposal_id varchar(128) NOT NULL DEFAULT 'manual',
  category varchar(64) NOT NULL DEFAULT 'manual',
  target_type varchar(32) NOT NULL DEFAULT 'skill_card',
  target_id uuid NOT NULL,
  action varchar(64) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'registered',
  baseline_hash varchar(64) NOT NULL,
  candidate_hash varchar(64) NOT NULL,
  baseline_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  candidate_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  prediction_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  rollback_thresholds_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  guardrails_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  measured_delta_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  decision_reasons_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  evaluated_at TIMESTAMP(3) WITH TIME ZONE,
  _created_at TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by user_profile,
  _updated_at TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by user_profile,
  CONSTRAINT evolution_trials_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES banks(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evolution_trials_bank_status
  ON evolution_trials(bank_id, status);
CREATE INDEX IF NOT EXISTS idx_evolution_trials_bank_target
  ON evolution_trials(bank_id, target_id);
CREATE INDEX IF NOT EXISTS idx_evolution_trials_bank_created
  ON evolution_trials(bank_id, _created_at DESC);

COMMENT ON TABLE evolution_trials IS '可验证自我进化账本：预注册（基线/候选快照、预测、回滚阈值、红线保护）→ 回放/消融裁决 → 接受或回滚';
COMMENT ON COLUMN evolution_trials.baseline_snapshot IS '@type { [key: string]: unknown }';
COMMENT ON COLUMN evolution_trials.candidate_snapshot IS '@type { [key: string]: unknown }';
COMMENT ON COLUMN evolution_trials.prediction_json IS '@type { [key: string]: unknown }';
COMMENT ON COLUMN evolution_trials.rollback_thresholds_json IS '@type { maxEtaDrop?: number; minNewTrials?: number; minPassRate?: number; maxTokenIncrease?: number }';
COMMENT ON COLUMN evolution_trials.guardrails_json IS '@type { protectedRedline?: boolean; requiresReplayAcceptance?: boolean }';
COMMENT ON COLUMN evolution_trials.measured_delta_json IS '@type { [key: string]: unknown }';
COMMENT ON COLUMN evolution_trials.decision_reasons_json IS '@type string[]';
