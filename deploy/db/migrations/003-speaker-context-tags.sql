-- 003-speaker-context-tags.sql
-- v1.94.0 结构化说话人归属 + context / tags 两个通道
--
-- 只增不改：五张表（world_facts / experiences / observations / mental_models /
-- content_refs）各加三列。speaker 可空、context 可空、tags 带默认空数组，
-- 存量行一律保持 NULL / []，老调用行为不变。
--
-- 本文件不使用 CONCURRENTLY（runner 在事务内执行，25001 会直接失败）；
-- 所有语句自身幂等，重复执行无副作用。

ALTER TABLE world_facts ADD COLUMN IF NOT EXISTS speaker varchar(20);
ALTER TABLE world_facts ADD COLUMN IF NOT EXISTS context text;
ALTER TABLE world_facts ADD COLUMN IF NOT EXISTS tags jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE experiences ADD COLUMN IF NOT EXISTS speaker varchar(20);
ALTER TABLE experiences ADD COLUMN IF NOT EXISTS context text;
ALTER TABLE experiences ADD COLUMN IF NOT EXISTS tags jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE observations ADD COLUMN IF NOT EXISTS speaker varchar(20);
ALTER TABLE observations ADD COLUMN IF NOT EXISTS context text;
ALTER TABLE observations ADD COLUMN IF NOT EXISTS tags jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE mental_models ADD COLUMN IF NOT EXISTS speaker varchar(20);
ALTER TABLE mental_models ADD COLUMN IF NOT EXISTS context text;
ALTER TABLE mental_models ADD COLUMN IF NOT EXISTS tags jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE content_refs ADD COLUMN IF NOT EXISTS speaker varchar(20);
ALTER TABLE content_refs ADD COLUMN IF NOT EXISTS context text;
ALTER TABLE content_refs ADD COLUMN IF NOT EXISTS tags jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ck_world_facts_speaker'
  ) THEN
    ALTER TABLE world_facts ADD CONSTRAINT ck_world_facts_speaker
      CHECK (speaker IS NULL OR speaker IN
        ('user', 'assistant', 'system', 'tool', 'external'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ck_experiences_speaker'
  ) THEN
    ALTER TABLE experiences ADD CONSTRAINT ck_experiences_speaker
      CHECK (speaker IS NULL OR speaker IN
        ('user', 'assistant', 'system', 'tool', 'external'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ck_observations_speaker'
  ) THEN
    ALTER TABLE observations ADD CONSTRAINT ck_observations_speaker
      CHECK (speaker IS NULL OR speaker IN
        ('user', 'assistant', 'system', 'tool', 'external'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ck_mental_models_speaker'
  ) THEN
    ALTER TABLE mental_models ADD CONSTRAINT ck_mental_models_speaker
      CHECK (speaker IS NULL OR speaker IN
        ('user', 'assistant', 'system', 'tool', 'external'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ck_content_refs_speaker'
  ) THEN
    ALTER TABLE content_refs ADD CONSTRAINT ck_content_refs_speaker
      CHECK (speaker IS NULL OR speaker IN
        ('user', 'assistant', 'system', 'tool', 'external'));
  END IF;
END
$migration$;

CREATE INDEX IF NOT EXISTS idx_world_facts_tags
  ON world_facts USING gin (tags jsonb_path_ops);
CREATE INDEX IF NOT EXISTS idx_experiences_tags
  ON experiences USING gin (tags jsonb_path_ops);
CREATE INDEX IF NOT EXISTS idx_observations_tags
  ON observations USING gin (tags jsonb_path_ops);
CREATE INDEX IF NOT EXISTS idx_mental_models_tags
  ON mental_models USING gin (tags jsonb_path_ops);
CREATE INDEX IF NOT EXISTS idx_content_refs_tags
  ON content_refs USING gin (tags jsonb_path_ops);

COMMENT ON COLUMN world_facts.speaker IS
  '说话人：user/assistant/system/tool/external，NULL=未标注';
COMMENT ON COLUMN world_facts.context IS '写入时调用方给出的自由上下文';
COMMENT ON COLUMN world_facts.tags IS '@type string[]';
COMMENT ON COLUMN experiences.speaker IS
  '说话人：user/assistant/system/tool/external，NULL=未标注';
COMMENT ON COLUMN experiences.context IS '写入时调用方给出的自由上下文';
COMMENT ON COLUMN experiences.tags IS '@type string[]';
COMMENT ON COLUMN observations.speaker IS
  '说话人：user/assistant/system/tool/external，NULL=未标注';
COMMENT ON COLUMN observations.context IS '写入时调用方给出的自由上下文';
COMMENT ON COLUMN observations.tags IS '@type string[]';
COMMENT ON COLUMN mental_models.speaker IS
  '说话人：user/assistant/system/tool/external，NULL=未标注';
COMMENT ON COLUMN mental_models.context IS '写入时调用方给出的自由上下文';
COMMENT ON COLUMN mental_models.tags IS '@type string[]';
COMMENT ON COLUMN content_refs.speaker IS
  '说话人：user/assistant/system/tool/external，NULL=未标注';
COMMENT ON COLUMN content_refs.context IS '写入时调用方给出的自由上下文';
COMMENT ON COLUMN content_refs.tags IS '@type string[]';
