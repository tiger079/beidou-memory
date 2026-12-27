/* eslint-disable */
/** auto generated, do not edit */
import { sql } from 'drizzle-orm';
import { boolean, doublePrecision, foreignKey, index, integer, jsonb, pgTable, real, text, uniqueIndex, uuid, varchar, customType } from "drizzle-orm/pg-core"

export const customTimestamptz = customType<{
  data: Date;
  driverData: string;
  config: { precision?: number };
}>({
  dataType(config) {
    const precision = typeof config?.precision !== 'undefined'
      ? ` (${config.precision})`
      : '';
    return `timestamptz${precision}`;
  },
  toDriver(value: Date | string | number) {
    if (value == null) return value as any;
    if (typeof value === 'number') return new Date(value).toISOString();
    if (typeof value === 'string') return value;
    if (value instanceof Date) return value.toISOString();
    throw new Error('Invalid timestamp value');
  },
  fromDriver(value: string | Date): Date {
    if (value instanceof Date) return value;
    return new Date(value);
  },
});

export const userProfile = customType<{
  data: string;
  driverData: string;
}>({
  dataType() {
    return 'user_profile';
  },
  toDriver(value: string) {
    return sql`ROW(${value})::user_profile`;
  },
  fromDriver(value: string) {
    const [userId] = value.slice(1, -1).split(',');
    return userId.trim();
  },
});

export type FileAttachment = {
  bucket_id: string;
  file_path: string;
};

export const fileAttachment = customType<{
  data: FileAttachment;
  driverData: string;
}>({
  dataType() {
    return 'file_attachment';
  },
  toDriver(value: FileAttachment) {
    return sql`ROW(${value.bucket_id},${value.file_path})::file_attachment`;
  },
  fromDriver(value: string): FileAttachment {
    const [bucketId, filePath] = value.slice(1, -1).split(',');
    return { bucket_id: bucketId.trim(), file_path: filePath.trim() };
  },
});

export function escapeLiteral(str: string): string {
  return "'" + str.replace(/'/g, "''") + "'";
}

export const userProfileArray = customType<{
  data: string[];
  driverData: string;
}>({
  dataType() {
    return 'user_profile[]';
  },
  toDriver(value: string[]) {
    if (!value || value.length === 0) {
      return sql`'{}'::user_profile[]`;
    }
    const elements = value.map(id => `ROW(${escapeLiteral(id)})::user_profile`).join(',');
    return sql.raw(`ARRAY[${elements}]::user_profile[]`);
  },
  fromDriver(value: string): string[] {
    if (!value || value === '{}') return [];
    const inner = value.slice(1, -1);
    const matches = inner.match(/\([^)]*\)/g) || [];
    return matches.map(m => m.slice(1, -1).split(',')[0].trim());
  },
});

export const fileAttachmentArray = customType<{
  data: FileAttachment[];
  driverData: string;
}>({
  dataType() {
    return 'file_attachment[]';
  },
  toDriver(value: FileAttachment[]) {
    if (!value || value.length === 0) {
      return sql`'{}'::file_attachment[]`;
    }
    const elements = value.map(f =>
      `ROW(${escapeLiteral(f.bucket_id)},${escapeLiteral(f.file_path)})::file_attachment`
    ).join(',');
    return sql.raw(`ARRAY[${elements}]::file_attachment[]`);
  },
  fromDriver(value: string): FileAttachment[] {
    if (!value || value === '{}') return [];
    const inner = value.slice(1, -1);
    const matches = inner.match(/\([^)]*\)/g) || [];
    return matches.map(m => {
      const [bucketId, filePath] = m.slice(1, -1).split(',');
      return { bucket_id: bucketId.trim(), file_path: filePath.trim() };
    });
  },
});

export const evolutionTrials = pgTable("evolution_trials", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  proposalId: varchar("proposal_id", { length: 128 }).notNull().default('manual'),
  category: varchar("category", { length: 64 }).notNull().default('manual'),
  targetType: varchar("target_type", { length: 32 }).notNull().default('skill_card'),
  targetId: uuid("target_id").notNull(),
  action: varchar("action", { length: 64 }).notNull(),
  status: varchar("status", { length: 20 }).notNull().default('registered'),
  baselineHash: varchar("baseline_hash", { length: 64 }).notNull(),
  candidateHash: varchar("candidate_hash", { length: 64 }).notNull(),
  /**
   * @type { [key: string]: unknown }
   */
  baselineSnapshot: jsonb("baseline_snapshot").notNull().default('{}'),
  /**
   * @type { [key: string]: unknown }
   */
  candidateSnapshot: jsonb("candidate_snapshot").notNull().default('{}'),
  /**
   * @type { [key: string]: unknown }
   */
  predictionJson: jsonb("prediction_json").notNull().default('{}'),
  /**
   * @type { maxEtaDrop?: number; minNewTrials?: number; minPassRate?: number; maxTokenIncrease?: number }
   */
  rollbackThresholdsJson: jsonb("rollback_thresholds_json").notNull().default('{}'),
  /**
   * @type { protectedRedline?: boolean; requiresReplayAcceptance?: boolean }
   */
  guardrailsJson: jsonb("guardrails_json").notNull().default('{}'),
  /**
   * @type { [key: string]: unknown }
   */
  measuredDeltaJson: jsonb("measured_delta_json").notNull().default('{}'),
  /**
   * @type string[]
   */
  decisionReasonsJson: jsonb("decision_reasons_json").notNull().default('[]'),
  evaluatedAt: customTimestamptz("evaluated_at", { precision: 3 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_evolution_trials_bank_status").on(table.bankId, table.status),
  index("idx_evolution_trials_bank_target").on(table.bankId, table.targetId),
  index("idx_evolution_trials_bank_created").on(table.bankId, table.createdAt),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "evolution_trials_bank_id_fkey",
  }).onDelete("cascade"),
]);

export const windowLedgerRevisions = pgTable("window_ledger_revisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  windowKey: varchar("window_key", { length: 100 }).notNull(),
  revision: integer("revision").notNull(),
  mode: varchar("mode", { length: 16 }).notNull(),
  section: varchar("section", { length: 255 }),
  summary: text("summary"),
  reason: varchar("reason", { length: 255 }),
  previousContent: text("previous_content"),
  content: text("content").notNull(),
  commandId: varchar("command_id", { length: 128 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  uniqueIndex("uq_window_ledger_revisions_bank_window_revision").on(table.bankId, table.windowKey, table.revision),
  uniqueIndex("uq_window_ledger_revisions_bank_window_command").on(table.bankId, table.windowKey, table.commandId),
  index("idx_window_ledger_revisions_bank_window_created").on(table.bankId, table.windowKey, table.createdAt),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "window_ledger_revisions_bank_id_fkey",
  }).onDelete("cascade"),
]);

export const windowLedgers = pgTable("window_ledgers", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  windowKey: varchar("window_key", { length: 100 }).notNull().default('default'),
  content: text("content").notNull().default(''),
  revision: integer("revision").notNull().default(1),
  maxChars: integer("max_chars").notNull().default(8000),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  uniqueIndex("uq_window_ledgers_bank_window").on(table.bankId, table.windowKey),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "window_ledgers_bank_id_fkey",
  }).onDelete("cascade"),
]);

export const memoryCanvasRevisions = pgTable("memory_canvas_revisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  revision: integer("revision").notNull(),
  action: varchar("action", { length: 16 }).notNull(),
  section: varchar("section", { length: 255 }),
  previousText: text("previous_text"),
  newText: text("new_text"),
  content: text("content").notNull(),
  reason: text("reason"),
  sourceRef: varchar("source_ref", { length: 255 }),
  /**
   * @type string[]
   */
  refsJson: jsonb("refs_json").notNull().default('[]'),
  /**
   * @type string[]
   */
  unverifiedRefsJson: jsonb("unverified_refs_json").notNull().default('[]'),
  operationId: varchar("operation_id", { length: 128 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  uniqueIndex("uq_memory_canvas_revisions_bank_revision").on(table.bankId, table.revision),
  uniqueIndex("uq_memory_canvas_revisions_bank_operation").on(table.bankId, table.operationId),
  index("idx_memory_canvas_revisions_bank_created").on(table.bankId, table.createdAt),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "memory_canvas_revisions_bank_id_fkey",
  }).onDelete("cascade"),
]);

export const memoryCanvas = pgTable("memory_canvas", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull().unique(),
  content: text("content").notNull().default(''),
  revision: integer("revision").notNull().default(1),
  maxChars: integer("max_chars").notNull().default(16000),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  uniqueIndex("uq_memory_canvas_bank").on(table.bankId),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "memory_canvas_bank_id_fkey",
  }).onDelete("cascade"),
]);

export const bankSnapshots = pgTable("bank_snapshots", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  reason: varchar("reason", { length: 32 }).notNull(),
  /**
   * @type { worldFacts?: number, experiences?: number, observations?: number, mentalModels?: number, skillCards?: number, entities?: number, relations?: number }
   */
  counts: jsonb("counts").notNull().default('{}'),
  /**
   * @type { bank: object, networks: object }
   */
  payload: jsonb("payload").notNull(),
  restoredBankId: uuid("restored_bank_id"),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_bank_snapshots_bank").on(table.bankId, table.createdAt),
]);

export const apiCallLogs = pgTable("api_call_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id"),
  agentId: uuid("agent_id"),
  channel: varchar("channel", { length: 20 }).notNull(),
  operation: varchar("operation", { length: 64 }).notNull(),
  status: varchar("status", { length: 20 }).notNull(),
  latencyMs: integer("latency_ms").notNull().default(0),
  keyId: uuid("key_id"),
  detail: text("detail"),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_api_call_logs_bank_created").on(table.bankId, table.createdAt),
  index("idx_api_call_logs_key_created").on(table.keyId, table.createdAt),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "api_call_logs_bank_id_fkey",
  }).onDelete("cascade"),
]);

export const apiKeys = pgTable("api_keys", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id"),
  agentId: uuid("agent_id"),
  label: varchar("label", { length: 100 }).notNull(),
  keyPrefix: varchar("key_prefix", { length: 16 }).notNull(),
  keyHash: varchar("key_hash", { length: 128 }).notNull().unique(),
  status: varchar("status", { length: 20 }).notNull().default('active'),
  lastUsedAt: customTimestamptz("last_used_at", { precision: 3 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  uniqueIndex("uq_api_keys_hash").on(table.keyHash),
  index("idx_api_keys_bank").on(table.bankId),
  index("idx_api_keys_agent").on(table.agentId),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "api_keys_bank_id_fkey",
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.agentId],
    foreignColumns: [agents.id],
    name: "api_keys_agent_id_fkey",
  }).onDelete("cascade"),
]);

export const entityMergeDecisions = pgTable("entity_merge_decisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  canonical: varchar("canonical", { length: 255 }).notNull(),
  /**
   * @type string[]
   */
  variants: jsonb("variants").notNull().default('[]'),
  clusterKey: varchar("cluster_key", { length: 64 }).notNull(),
  status: varchar("status", { length: 20 }).notNull().default('dismissed'),
  reason: text("reason"),
  /**
   * @type { entities: Array<{ name: string, aliases: string[] }>, relationsRewritten: Array<{ id: string, src: string, dst: string }>, relationsDeleted: Array<{ src: string, dst: string, relation: string, relationType: string|null, linkFamily: string|null, weight: number|null, validFrom: string|null }>, memories: Array<{ network: string, id: string, entities: string[] }> }
   */
  preimage: jsonb("preimage"),
  preimageComplete: boolean("preimage_complete").notNull().default(true),
  /**
   * @type { entitiesMerged: number, relationsRewritten: number, relationsDeduped: number, memoriesRetagged: number }
   */
  result: jsonb("result"),
  resolvedBy: varchar("resolved_by", { length: 255 }),
  resolvedAt: customTimestamptz("resolved_at", { precision: 3 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  uniqueIndex("uq_entity_merge_decisions_cluster").on(table.bankId, table.clusterKey),
  index("idx_entity_merge_decisions_bank_status").on(table.bankId, table.status),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "entity_merge_decisions_bank_id_fkey",
  }),
]);

export const skillCandidates = pgTable("skill_candidates", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  status: varchar("status", { length: 20 }).notNull().default('pending'),
  fingerprint: varchar("fingerprint", { length: 64 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  /**
   * @type { name: string, trigger: string[], steps: { step: string, detail?: string, tool?: string, onFail?: string }[], parameters: { name: string, description?: string }[], examples: string[], preconditions: string[], preference: string[], antiPattern: string[], verification: { type: string, content: string }[], invalidators: string[] }
   */
  draftJson: jsonb("draft_json").notNull().default('{}'),
  /**
   * @type { action: string, reason: string, similarCardIds?: string[], similarity?: number, support: number, gain: number, targetId?: string }
   */
  classifierJson: jsonb("classifier_json").notNull().default('{}'),
  /**
   * @type { toolCoverage: number, resonance: number, structural: boolean, refsAlive: boolean, passed: boolean }
   */
  verifierJson: jsonb("verifier_json"),
  /**
   * @type { memoryIds: string[], episodeIds: string[], toolWhitelist: string[] }
   */
  evidenceJson: jsonb("evidence_json").notNull().default('{}'),
  decidedBy: userProfile("decided_by"),
  decidedAt: customTimestamptz("decided_at", { precision: 3 }),
  rejectReason: varchar("reject_reason", { length: 500 }),
  skillId: uuid("skill_id"),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  uniqueIndex("uq_skill_candidates_bank_fp").on(table.bankId, table.fingerprint),
  index("idx_skill_candidates_status").on(table.bankId, table.status, table.createdAt),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "skill_candidates_bank_fkey",
  }),
]);

export const taskEpisodes = pgTable("task_episodes", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  agent: varchar("agent", { length: 255 }),
  taskId: varchar("task_id", { length: 255 }),
  goal: text("goal").notNull(),
  outcome: varchar("outcome", { length: 20 }).notNull().default('unknown'),
  /**
   * @type { obs: string, action: string, tool?: string, ok?: boolean, detail?: string }[]
   */
  stepsJson: jsonb("steps_json").notNull().default('[]'),
  /**
   * @type { goalAchievement?: number, processQuality?: number, userSatisfaction?: number, rHuman?: number, vMean?: number }
   */
  rewardJson: jsonb("reward_json"),
  source: varchar("source", { length: 30 }).notNull().default('openapi'),
  outcomeReason: varchar("outcome_reason", { length: 120 }),
  processedAt: customTimestamptz("processed_at", { precision: 6 }),
  occurredAt: customTimestamptz("occurred_at", { precision: 3 }),
  fingerprint: varchar("fingerprint", { length: 64 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  uniqueIndex("uq_task_episodes_bank_task").on(table.bankId, table.taskId),
  index("idx_task_episodes_scan").on(table.bankId, table.processedAt),
  index("idx_task_episodes_occurred").on(table.bankId, table.occurredAt),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "task_episodes_bank_fkey",
  }),
]);

export const linkBuildRuns = pgTable("link_build_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  family: varchar("family", { length: 32 }).notNull(),
  startedAt: customTimestamptz("started_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  finishedAt: customTimestamptz("finished_at", { precision: 3 }),
  edges: integer("edges").notNull().default(0),
  status: varchar("status", { length: 16 }).notNull().default('running'),
  error: text("error"),
  mode: varchar("mode", { length: 16 }).notNull().default('incremental'),
  bankName: varchar("bank_name", { length: 255 }).notNull().default(''),
  /**
   * @type { recallGraphEnabled: boolean; linkIncrementalOnRetain: boolean; linkSemanticThreshold: number | null }
   */
  switches: jsonb("switches"),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_link_build_runs_bank").on(table.bankId, table.startedAt),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "link_build_runs_bank_id_fkey",
  }),
]);

export const memoryLinks = pgTable("memory_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  srcMemoryId: uuid("src_memory_id").notNull(),
  dstMemoryId: uuid("dst_memory_id").notNull(),
  srcNetwork: varchar("src_network", { length: 20 }).notNull(),
  dstNetwork: varchar("dst_network", { length: 20 }).notNull(),
  linkFamily: varchar("link_family", { length: 32 }).notNull(),
  relation: text("relation"),
  weight: doublePrecision("weight").notNull().default(1.0),
  validFrom: customTimestamptz("valid_from", { precision: 3 }),
  linkType: varchar("link_type", { length: 32 }).notNull(),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_memory_links_bank").on(table.bankId),
  index("idx_memory_links_src").on(table.srcMemoryId),
  index("idx_memory_links_dst").on(table.dstMemoryId),
  index("idx_memory_links_family").on(table.linkFamily),
  // Complex index: CREATE UNIQUE INDEX uq_memory_links_typed_edge ON memory_links USING btree (src_memory_id, dst_memory_id, link_type, COALESCE(relation, ''::text)),
  index("idx_memory_links_type").on(table.linkType),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "memory_links_bank_id_fkey",
  }),
]);

export const contradictionPairs = pgTable("contradiction_pairs", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  sideAId: uuid("side_a_id").notNull(),
  sideANetwork: varchar("side_a_network", { length: 20 }).notNull(),
  sideBId: uuid("side_b_id").notNull(),
  sideBNetwork: varchar("side_b_network", { length: 20 }).notNull(),
  sideAExcerpt: text("side_a_excerpt").notNull(),
  sideBExcerpt: text("side_b_excerpt").notNull(),
  llmReason: text("llm_reason"),
  status: varchar("status", { length: 20 }).notNull().default('pending'),
  resolvedBy: varchar("resolved_by", { length: 255 }),
  resolvedAt: customTimestamptz("resolved_at", { precision: 3 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  // Complex index: CREATE UNIQUE INDEX idx_contradiction_pairs_unordered ON contradiction_pairs USING btree (bank_id, LEAST(side_a_id, side_b_id), GREATEST(side_a_id, side_b_id)),
  index("idx_contradiction_pairs_bank").on(table.bankId),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "contradiction_pairs_bank_id_fkey",
  }),
]);

export const skillEvents = pgTable("skill_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  skillId: uuid("skill_id").notNull(),
  eventType: varchar("event_type", { length: 20 }).notNull(),
  /**
   * @type { [key: string]: unknown }
   */
  payloadJson: jsonb("payload_json").notNull().default('{}'),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_skill_events_bank").on(table.bankId),
  index("idx_skill_events_skill").on(table.skillId),
  foreignKey({
    columns: [table.skillId],
    foreignColumns: [skillCards.id],
    name: "skill_events_skill_fkey",
  }),
]);

export const skillCards = pgTable("skill_cards", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  invocationGuide: text("invocation_guide"),
  /**
   * @type { step: string, detail?: string }[]
   */
  procedureJson: jsonb("procedure_json").notNull().default('[]'),
  /**
   * @type { name: string, description?: string }[]
   */
  parametersJson: jsonb("parameters_json").notNull().default('[]'),
  /**
   * @type string[]
   */
  examplesJson: jsonb("examples_json").notNull().default('[]'),
  /**
   * @type { preference: string[], antiPattern: string[] }
   */
  decisionGuidanceJson: jsonb("decision_guidance_json"),
  eta: real("eta").notNull().default(0.5),
  trialsAttempted: integer("trials_attempted").notNull().default(0),
  trialsPassed: integer("trials_passed").notNull().default(0),
  status: varchar("status", { length: 20 }).notNull().default('candidate'),
  /**
   * @type string[]
   */
  sourceMemoryIds: jsonb("source_memory_ids").notNull().default('[]'),
  version: integer("version").notNull().default(1),
  lastUsedAt: customTimestamptz("last_used_at", { precision: 6 }),
  /**
   * @type { version: number, invocationGuide?: string, procedure?: { step: string, detail?: string }[], parameters?: { name: string, description?: string }[], examples?: unknown[], decisionGuidance?: { preference: string[], antiPattern: string[] }, capturedAt: string, reason: string }[]
   */
  contentHistory: jsonb("content_history").notNull().default('[]'),
  /**
   * @type string[]
   */
  triggerJson: jsonb("trigger_json").notNull().default('[]'),
  /**
   * @type { project?: string, tools?: string[], env?: string, tags?: string[] }
   */
  contextJson: jsonb("context_json"),
  /**
   * @type { inputs?: { name: string, type?: string, required?: boolean }[], outputs?: { name: string, type?: string }[] }
   */
  ioJson: jsonb("io_json"),
  /**
   * @type string[]
   */
  preconditionsJson: jsonb("preconditions_json").notNull().default('[]'),
  /**
   * @type { type: string, content?: string }[]
   */
  verificationJson: jsonb("verification_json").notNull().default('[]'),
  /**
   * @type { memoryIds?: string[], episodeIds?: string[], toolWhitelist?: string[], support?: number, gain?: number }
   */
  evidenceJson: jsonb("evidence_json"),
  /**
   * @type string[]
   */
  invalidatorsJson: jsonb("invalidators_json").notNull().default('[]'),
  origin: varchar("origin", { length: 20 }).notNull().default('manual'),
  /**
   * @type { candidateId?: string, classifier?: { action: string, reason: string }, repairCount?: number, rediscovery?: number }
   */
  provenanceJson: jsonb("provenance_json"),
  supersededBy: uuid("superseded_by"),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_skill_cards_bank").on(table.bankId),
  // Complex index: CREATE UNIQUE INDEX uq_skill_cards_bank_lower_name ON skill_cards USING btree (bank_id, lower((name)::text)),
]);

export const contentRefs = pgTable("content_refs", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  refType: varchar("ref_type", { length: 30 }).notNull().default('degraded_fulltext'),
  source: varchar("source", { length: 255 }),
  contentHash: varchar("content_hash", { length: 128 }),
  fulltext: text("fulltext").notNull(),
  charCount: integer("char_count").notNull().default(0),
  tokenEstimate: integer("token_estimate").notNull().default(0),
  lastReferencedAt: customTimestamptz("last_referenced_at", { precision: 3 }),
  speaker: varchar("speaker", { length: 20 }),
  context: text("context"),
  /**
   * @type { string[] }
   */
  tags: jsonb("tags").notNull().default('[]'),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_content_refs_bank").on(table.bankId),
  index("idx_content_refs_last_referenced").on(table.lastReferencedAt),
  index("idx_content_refs_tags").using("gin", table.tags),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "content_refs_bank_id_fkey",
  }),
]);

export const beliefEvents = pgTable("belief_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  subject: varchar("subject", { length: 255 }).notNull(),
  eventType: varchar("event_type", { length: 20 }).notNull(),
  oldId: uuid("old_id"),
  oldHash: varchar("old_hash", { length: 128 }),
  newId: uuid("new_id"),
  newHash: varchar("new_hash", { length: 128 }),
  preimage: text("preimage"),
  detail: text("detail"),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_belief_events_bank").on(table.bankId),
  index("idx_belief_events_old").on(table.oldId),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "belief_events_bank_id_fkey",
  }),
]);

export const usageMetrics = pgTable("usage_metrics", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id"),
  phase: varchar("phase", { length: 40 }).notNull(),
  pluginKey: varchar("plugin_key", { length: 100 }),
  callCount: integer("call_count").notNull().default(1),
  promptTokens: integer("prompt_tokens").notNull().default(0),
  completionTokens: integer("completion_tokens").notNull().default(0),
  durationMs: integer("duration_ms").notNull().default(0),
  success: boolean("success").notNull().default(true),
  detail: text("detail"),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_usage_metrics_phase").on(table.phase),
  index("idx_usage_metrics_created").on(table.createdAt),
]);

export const consolidationRuns = pgTable("consolidation_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  candidates: integer("candidates").notNull().default(0),
  merged: integer("merged").notNull().default(0),
  invalidated: integer("invalidated").notNull().default(0),
  detail: text("detail"),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_consolidation_runs_bank").on(table.bankId),
]);

export const invalidatedMemoryUnits = pgTable("invalidated_memory_units", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  sourceTable: varchar("source_table", { length: 20 }).notNull(),
  sourceId: uuid("source_id").notNull(),
  content: text("content").notNull(),
  reason: varchar("reason", { length: 50 }).notNull(),
  detail: text("detail"),
  /**
   * @type { srcId: string; dstId: string; srcNetwork: string; dstNetwork: string; linkType: string; family: string; relation: string | null; weight: number; validFrom: string | null }[]
   */
  causalLinks: jsonb("causal_links").notNull().default('[]'),
  /**
   * @type { [key: string]: unknown }
   */
  preimage: jsonb("preimage"),
  restoredAt: customTimestamptz("restored_at", { precision: 3 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_invalidated_bank").on(table.bankId),
  index("idx_invalidated_source").on(table.sourceTable, table.sourceId),
]);

export const documents = pgTable("documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  status: varchar("status", { length: 20 }).notNull().default('pending'),
  chunkCount: integer("chunk_count").notNull().default(0),
  retainedCount: integer("retained_count").notNull().default(0),
  error: text("error"),
  contentHash: varchar("content_hash", { length: 64 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_documents_bank").on(table.bankId),
  index("idx_documents_bank_hash").on(table.bankId, table.contentHash),
  uniqueIndex("uq_documents_bank_hash_active").on(table.bankId, table.contentHash),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "documents_bank_id_fkey",
  }),
]);

export const retainAudit = pgTable("retain_audit", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  source: varchar("source", { length: 255 }).notNull(),
  rawDigest: text("raw_digest").notNull(),
  hash: varchar("hash", { length: 128 }).notNull(),
  status: varchar("status", { length: 20 }).notNull(),
  detail: text("detail"),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_retain_audit_bank").on(table.bankId),
  uniqueIndex("uq_retain_audit_inflight").on(table.bankId, table.hash),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "retain_audit_bank_id_fkey",
  }),
]);

export const relations = pgTable("relations", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  src: varchar("src", { length: 255 }).notNull(),
  dst: varchar("dst", { length: 255 }).notNull(),
  relation: varchar("relation", { length: 255 }).notNull(),
  validFrom: customTimestamptz("valid_from", { precision: 3 }),
  relationType: varchar("relation_type", { length: 64 }),
  linkFamily: varchar("link_family", { length: 32 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_relations_bank").on(table.bankId),
  index("idx_relations_relation_type").on(table.relationType),
  index("idx_relations_link_family").on(table.linkFamily),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "relations_bank_id_fkey",
  }),
]);

export const entities = pgTable("entities", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  /**
   * @type string[]
   */
  aliases: jsonb("aliases").notNull().default('[]'),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  uniqueIndex("idx_entities_bank_name").on(table.bankId, table.name),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "entities_bank_id_fkey",
  }),
]);

export const mentalModels = pgTable("mental_models", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  question: text("question").notNull(),
  answer: text("answer").notNull().default(''),
  refreshedAt: customTimestamptz("refreshed_at", { precision: 3 }),
  /**
   * @type { answer: string; refreshedAt: string | null; capturedAt: string }[]
   */
  history: jsonb("history").notNull().default('[]'),
  speaker: varchar("speaker", { length: 20 }),
  context: text("context"),
  /**
   * @type { string[] }
   */
  tags: jsonb("tags").notNull().default('[]'),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_mental_models_bank").on(table.bankId),
  index("idx_mental_models_tags").using("gin", table.tags),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "mental_models_bank_id_fkey",
  }),
]);

export const observations = pgTable("observations", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  statement: text("statement").notNull(),
  confidence: real("confidence").notNull().default(0.5),
  /**
   * @type string[]
   */
  evidence: jsonb("evidence").notNull().default('[]'),
  proofCount: integer("proof_count").notNull().default(1),
  embedding: text("embedding"),
  /**
   * @type string[]
   */
  sourceIds: jsonb("source_ids").notNull().default('[]'),
  bm25Terms: text("bm25_terms"),
  /**
   * @type string[]
   */
  entities: jsonb("entities").notNull().default('[]'),
  entitiesBackfilledAt: customTimestamptz("entities_backfilled_at", { precision: 6 }),
  occurredAt: customTimestamptz("occurred_at", { precision: 3 }),
  speaker: varchar("speaker", { length: 20 }),
  context: text("context"),
  /**
   * @type { string[] }
   */
  tags: jsonb("tags").notNull().default('[]'),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_observations_bank").on(table.bankId),
  index("idx_observations_embedding").using("hnsw", table.embedding),
  // Complex index: CREATE INDEX idx_observations_bm25 ON observations USING gin (to_tsvector('simple'::regconfig, bm25_terms)),
  index("idx_observations_entities_backfill").on(table.id),
  index("idx_observations_entities_gin").using("gin", table.entities),
  index("idx_observations_occurred_at").on(table.occurredAt),
  index("idx_observations_bank_created").on(table.bankId, table.createdAt),
  index("idx_observations_tags").using("gin", table.tags),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "observations_bank_id_fkey",
  }),
]);

export const experiences = pgTable("experiences", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  content: text("content").notNull(),
  agent: varchar("agent", { length: 255 }).notNull().default(''),
  taskId: varchar("task_id", { length: 255 }),
  occurredAt: customTimestamptz("occurred_at", { precision: 3 }),
  /**
   * @type string[]
   */
  entities: jsonb("entities").notNull().default('[]'),
  embedding: text("embedding"),
  bm25Terms: text("bm25_terms"),
  refId: uuid("ref_id"),
  entitiesBackfilledAt: customTimestamptz("entities_backfilled_at", { precision: 6 }),
  occurredEnd: customTimestamptz("occurred_end", { precision: 3 }),
  speaker: varchar("speaker", { length: 20 }),
  context: text("context"),
  /**
   * @type { string[] }
   */
  tags: jsonb("tags").notNull().default('[]'),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_experiences_bank").on(table.bankId),
  index("idx_experiences_occurred").on(table.bankId, table.occurredAt),
  index("idx_experiences_embedding").using("hnsw", table.embedding),
  // Complex index: CREATE INDEX idx_experiences_bm25 ON experiences USING gin (to_tsvector('simple'::regconfig, bm25_terms)),
  index("idx_experiences_entities_gin").using("gin", table.entities),
  index("idx_experiences_entities_backfill").on(table.id),
  index("idx_experiences_tags").using("gin", table.tags),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "experiences_bank_id_fkey",
  }),
  foreignKey({
    columns: [table.refId],
    foreignColumns: [contentRefs.id],
    name: "experiences_ref_id_fkey",
  }),
]);

export const worldFacts = pgTable("world_facts", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankId: uuid("bank_id").notNull(),
  content: text("content").notNull(),
  source: varchar("source", { length: 255 }).notNull(),
  occurredAt: customTimestamptz("occurred_at", { precision: 3 }),
  /**
   * @type string[]
   */
  entities: jsonb("entities").notNull().default('[]'),
  embedding: text("embedding"),
  bm25Terms: text("bm25_terms"),
  refId: uuid("ref_id"),
  entitiesBackfilledAt: customTimestamptz("entities_backfilled_at", { precision: 6 }),
  datePrecision: varchar("date_precision", { length: 10 }),
  /**
   * @type string[] 导致该事实的原因描述列表（AI 提取，优先复用原因事实原文），无因果为空数组
   */
  causedBy: jsonb("caused_by").notNull().default('[]'),
  occurredEnd: customTimestamptz("occurred_end", { precision: 3 }),
  speaker: varchar("speaker", { length: 20 }),
  context: text("context"),
  /**
   * @type { string[] }
   */
  tags: jsonb("tags").notNull().default('[]'),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_world_facts_bank").on(table.bankId),
  index("idx_world_facts_occurred").on(table.bankId, table.occurredAt),
  index("idx_world_facts_embedding").using("hnsw", table.embedding),
  // Complex index: CREATE INDEX idx_world_facts_bm25 ON world_facts USING gin (to_tsvector('simple'::regconfig, bm25_terms)),
  index("idx_world_facts_entities_gin").using("gin", table.entities),
  index("idx_world_facts_entities_backfill").on(table.id),
  index("idx_world_facts_bank_created").on(table.bankId, table.createdAt),
  index("idx_world_facts_occurred_end").on(table.bankId, table.occurredEnd),
  index("idx_world_facts_tags").using("gin", table.tags),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "world_facts_bank_id_fkey",
  }),
  foreignKey({
    columns: [table.refId],
    foreignColumns: [contentRefs.id],
    name: "world_facts_ref_id_fkey",
  }),
]);

export const agents = pgTable("agents", {
  id: uuid("id").primaryKey().defaultRandom(),
  agentName: varchar("agent_name", { length: 100 }).notNull(),
  agentType: varchar("agent_type", { length: 50 }).notNull(),
  bankId: uuid("bank_id").notNull(),
  channel: varchar("channel", { length: 10 }).notNull().default('B'),
  status: varchar("status", { length: 20 }).notNull().default('pending'),
  skepticism: integer("skepticism").notNull().default(50),
  literalism: integer("literalism").notNull().default(50),
  empathy: integer("empathy").notNull().default(50),
  onboardedAt: customTimestamptz("onboarded_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  apiKeyRef: varchar("api_key_ref", { length: 255 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  index("idx_agents_bank").on(table.bankId),
  foreignKey({
    columns: [table.bankId],
    foreignColumns: [banks.id],
    name: "agents_bank_id_fkey",
  }),
]);

export const banks = pgTable("banks", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 100 }).notNull(),
  background: text("background").notNull().default(''),
  skepticism: integer("skepticism").notNull().default(50),
  literalism: integer("literalism").notNull().default(50),
  empathy: integer("empathy").notNull().default(50),
  isShared: boolean("is_shared").notNull().default(false),
  recallPruneEnabled: boolean("recall_prune_enabled").notNull().default(true),
  recallDedupEnabled: boolean("recall_dedup_enabled").notNull().default(true),
  preferObservations: boolean("prefer_observations").notNull().default(false),
  recallGateEnabled: boolean("recall_gate_enabled").notNull().default(true),
  recallMinScore: real("recall_min_score"),
  recallSkillGateEnabled: boolean("recall_skill_gate_enabled").notNull().default(false),
  recallGraphEnabled: boolean("recall_graph_enabled").notNull().default(false),
  linkIncrementalOnRetain: boolean("link_incremental_on_retain").notNull().default(false),
  linkSemanticThreshold: doublePrecision("link_semantic_threshold"),
  embedModel: varchar("embed_model", { length: 128 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
});

// table aliases
export const agentsTable = agents;
export const apiCallLogsTable = apiCallLogs;
export const apiKeysTable = apiKeys;
export const bankSnapshotsTable = bankSnapshots;
export const banksTable = banks;
export const beliefEventsTable = beliefEvents;
export const consolidationRunsTable = consolidationRuns;
export const contentRefsTable = contentRefs;
export const contradictionPairsTable = contradictionPairs;
export const documentsTable = documents;
export const entitiesTable = entities;
export const entityMergeDecisionsTable = entityMergeDecisions;
export const evolutionTrialsTable = evolutionTrials;
export const experiencesTable = experiences;
export const invalidatedMemoryUnitsTable = invalidatedMemoryUnits;
export const linkBuildRunsTable = linkBuildRuns;
export const memoryCanvasTable = memoryCanvas;
export const memoryCanvasRevisionsTable = memoryCanvasRevisions;
export const memoryLinksTable = memoryLinks;
export const mentalModelsTable = mentalModels;
export const observationsTable = observations;
export const relationsTable = relations;
export const retainAuditTable = retainAudit;
export const skillCandidatesTable = skillCandidates;
export const skillCardsTable = skillCards;
export const skillEventsTable = skillEvents;
export const taskEpisodesTable = taskEpisodes;
export const usageMetricsTable = usageMetrics;
export const windowLedgerRevisionsTable = windowLedgerRevisions;
export const windowLedgersTable = windowLedgers;
export const worldFactsTable = worldFacts;
