-- 002-console-gaps.sql — v1.93.0 控制台缺口补齐所需的三张表与一列
--
-- 只增不改；每条语句自身幂等（IF NOT EXISTS），可重复执行。
-- 禁止在本文件里使用 CONCURRENTLY（runner 在事务内执行，25001 会直接失败）。
--
-- 与托管库（以及 server/database/schema.ts）的对应关系：
--   api_keys         接入凭证，只存 sha256 与前 12 位前缀
--   api_call_logs    通道调用记录（openapi / mcp / console）
--   bank_snapshots   清空/删除前的快照，故意不设外键（库删掉快照仍要留）
--   banks.embed_model 库级嵌入模型覆盖（空=继承环境变量）

CREATE TABLE IF NOT EXISTS api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_id uuid REFERENCES banks(id) ON DELETE CASCADE,
  agent_id uuid REFERENCES agents(id) ON DELETE CASCADE,
  label varchar(100) NOT NULL,
  key_prefix varchar(16) NOT NULL,
  key_hash varchar(128) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'active',
  last_used_at TIMESTAMP(3) WITH TIME ZONE,
  _created_at TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by user_profile,
  _updated_at TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by user_profile
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_api_keys_hash ON api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_api_keys_bank ON api_keys(bank_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_agent ON api_keys(agent_id);

CREATE TABLE IF NOT EXISTS api_call_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_id uuid REFERENCES banks(id) ON DELETE CASCADE,
  agent_id uuid,
  channel varchar(20) NOT NULL,
  operation varchar(64) NOT NULL,
  status varchar(20) NOT NULL,
  latency_ms integer NOT NULL DEFAULT 0,
  key_id uuid,
  detail text,
  _created_at TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by user_profile,
  _updated_at TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by user_profile
);

CREATE INDEX IF NOT EXISTS idx_api_call_logs_bank_created
  ON api_call_logs(bank_id, _created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_call_logs_key_created
  ON api_call_logs(key_id, _created_at DESC);

CREATE TABLE IF NOT EXISTS bank_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  reason varchar(32) NOT NULL,
  counts jsonb NOT NULL DEFAULT '{}'::jsonb,
  payload jsonb NOT NULL,
  restored_bank_id uuid,
  _created_at TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by user_profile,
  _updated_at TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by user_profile
);

CREATE INDEX IF NOT EXISTS idx_bank_snapshots_bank
  ON bank_snapshots(bank_id, _created_at DESC);

ALTER TABLE banks ADD COLUMN IF NOT EXISTS embed_model varchar(128);
