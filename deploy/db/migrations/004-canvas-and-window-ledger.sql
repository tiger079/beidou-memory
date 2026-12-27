-- 004-canvas-and-window-ledger.sql — v1.96.0 常驻小画布 + 窗口小账本
--
-- 只增不改；每条语句自身幂等（IF NOT EXISTS），可重复执行。
-- 禁止在本文件里使用 CONCURRENTLY（runner 在事务内执行，25001 会直接失败）。
--
-- 对应基线：deploy/db/01-tables.sql 末尾「v1.96.0 新增表」段；RLS/策略在
-- 04-rls-policies.sql 末尾（自部署升级如启用 RLS，需按该段手工补一次策略）。
--
-- 表职责：
--   memory_canvas            每库一份常驻小画布（硬字符预算，默认 16000）
--   memory_canvas_revisions  每次 promote/rewrite/evict/rollback 的前像与完整快照
--   window_ledgers           按 window_key 的窗口小账本（硬字符预算，默认 8000）
--   window_ledger_revisions  command_id 幂等回执 + 前后快照（可按 revision 还原）

CREATE TABLE IF NOT EXISTS memory_canvas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  content text NOT NULL DEFAULT '',
  revision integer NOT NULL DEFAULT 1,
  max_chars integer NOT NULL DEFAULT 16000,
  _created_at TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by user_profile,
  _updated_at TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by user_profile,
  CONSTRAINT memory_canvas_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES banks(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_memory_canvas_bank ON memory_canvas(bank_id);

CREATE TABLE IF NOT EXISTS memory_canvas_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  revision integer NOT NULL,
  action varchar(16) NOT NULL,
  section varchar(255),
  previous_text text,
  new_text text,
  content text NOT NULL,
  reason text,
  source_ref varchar(255),
  refs_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  unverified_refs_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  operation_id varchar(128),
  _created_at TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by user_profile,
  _updated_at TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by user_profile,
  CONSTRAINT memory_canvas_revisions_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES banks(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_memory_canvas_revisions_bank_revision
  ON memory_canvas_revisions(bank_id, revision);
CREATE UNIQUE INDEX IF NOT EXISTS uq_memory_canvas_revisions_bank_operation
  ON memory_canvas_revisions(bank_id, operation_id);
CREATE INDEX IF NOT EXISTS idx_memory_canvas_revisions_bank_created
  ON memory_canvas_revisions(bank_id, _created_at DESC);

CREATE TABLE IF NOT EXISTS window_ledgers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  window_key varchar(100) NOT NULL DEFAULT 'default',
  content text NOT NULL DEFAULT '',
  revision integer NOT NULL DEFAULT 1,
  max_chars integer NOT NULL DEFAULT 8000,
  _created_at TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by user_profile,
  _updated_at TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by user_profile,
  CONSTRAINT window_ledgers_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES banks(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_window_ledgers_bank_window
  ON window_ledgers(bank_id, window_key);

CREATE TABLE IF NOT EXISTS window_ledger_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL,
  window_key varchar(100) NOT NULL,
  revision integer NOT NULL,
  mode varchar(16) NOT NULL,
  section varchar(255),
  summary text,
  reason varchar(255),
  previous_content text,
  content text NOT NULL,
  command_id varchar(128),
  _created_at TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by user_profile,
  _updated_at TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by user_profile,
  CONSTRAINT window_ledger_revisions_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES banks(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_window_ledger_revisions_bank_window_revision
  ON window_ledger_revisions(bank_id, window_key, revision);
CREATE UNIQUE INDEX IF NOT EXISTS uq_window_ledger_revisions_bank_window_command
  ON window_ledger_revisions(bank_id, window_key, command_id);
CREATE INDEX IF NOT EXISTS idx_window_ledger_revisions_bank_window_created
  ON window_ledger_revisions(bank_id, window_key, _created_at DESC);

COMMENT ON TABLE memory_canvas IS '每库一份常驻小画布（SELF 画布）：Agent 主动 promote/rewrite/evict 的长期常驻上下文，带硬字符预算';
COMMENT ON TABLE memory_canvas_revisions IS '常驻画布修订留痕：每次 promote/rewrite/evict/rollback 的完整快照与前像，可按 revision 还原';
COMMENT ON COLUMN memory_canvas_revisions.refs_json IS '@type string[]';
COMMENT ON COLUMN memory_canvas_revisions.unverified_refs_json IS '@type string[]';
COMMENT ON TABLE window_ledgers IS '窗口小账本：按 window_key 保存当前窗口的进度/结论/避坑点，带硬字符预算与版本 CAS';
COMMENT ON TABLE window_ledger_revisions IS '窗口小账本修订留痕：command_id 幂等回执 + 前后快照，可按 revision 还原';
