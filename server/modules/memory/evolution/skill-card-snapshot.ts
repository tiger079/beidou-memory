/**
 * 技能卡可变状态快照（进化账本的基线与候选快照）。
 * 只覆盖内容 + 生命周期可变字段；id / bankId / name 等身份字段不入快照。
 * 红线：origin='manual'（人工上报）或 pinned=true 的卡视为安全红线，不参与自动进化。
 */
import {
  isSkillCardOrigin,
  isSkillCardStatus,
  type SkillCardContext,
  type SkillCardDecisionGuidance,
  type SkillCardEvidence,
  type SkillCardIo,
  type SkillCardParameter,
  type SkillCardProcedureStep,
  type SkillCardStatus,
  type SkillCardOrigin,
  type SkillVerificationItem,
} from '@shared/api.interface';
import { skillCards } from '@server/database/schema';
import {
  coerceDecisionGuidance,
  coerceExamples,
  coerceParameters,
  coerceProcedure,
} from '../skill-card.util';

export interface SkillCardSnapshot {
  version: number;
  status: SkillCardStatus;
  eta: number;
  trialsAttempted: number;
  trialsPassed: number;
  invocationGuide: string | null;
  procedure: SkillCardProcedureStep[];
  parameters: SkillCardParameter[];
  examples: unknown[];
  decisionGuidance: SkillCardDecisionGuidance | null;
  trigger: string[];
  context: SkillCardContext | null;
  io: SkillCardIo | null;
  preconditions: string[];
  verification: SkillVerificationItem[];
  evidence: SkillCardEvidence | null;
  invalidators: string[];
  origin: SkillCardOrigin;
  pinned?: boolean;
  /** 仅 restore_version 候选快照记录：还原自哪个 contentHistory 版本 */
  restoredFromVersion?: number;
}

type SkillCardRow = typeof skillCards.$inferSelect;

function stringArrayOf(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item: unknown): item is string => typeof item === 'string')
    : [];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function toContext(value: unknown): SkillCardContext | null {
  const record = asRecord(value);
  if (record === null) return null;
  const context: SkillCardContext = {};
  if (typeof record.project === 'string') context.project = record.project;
  if (typeof record.env === 'string') context.env = record.env;
  const tools = stringArrayOf(record.tools);
  if (tools.length > 0) context.tools = tools;
  const tags = stringArrayOf(record.tags);
  if (tags.length > 0) context.tags = tags;
  return context;
}

function toIo(value: unknown): SkillCardIo | null {
  const record = asRecord(value);
  if (record === null) return null;
  const io: SkillCardIo = {};
  const inputs = Array.isArray(record.inputs)
    ? record.inputs.flatMap(
        (
          item: unknown,
        ): { name: string; type?: string; required?: boolean }[] => {
          const row = asRecord(item);
          if (row === null || typeof row.name !== 'string') return [];
          const input: { name: string; type?: string; required?: boolean } = {
            name: row.name,
          };
          if (typeof row.type === 'string') input.type = row.type;
          if (typeof row.required === 'boolean') input.required = row.required;
          return [input];
        },
      )
    : [];
  const outputs = Array.isArray(record.outputs)
    ? record.outputs.flatMap(
        (item: unknown): { name: string; type?: string }[] => {
          const row = asRecord(item);
          if (row === null || typeof row.name !== 'string') return [];
          const output: { name: string; type?: string } = { name: row.name };
          if (typeof row.type === 'string') output.type = row.type;
          return [output];
        },
      )
    : [];
  if (inputs.length > 0) io.inputs = inputs;
  if (outputs.length > 0) io.outputs = outputs;
  return io;
}

function toVerification(value: unknown): SkillVerificationItem[] {
  if (!Array.isArray(value)) return [];
  const items: SkillVerificationItem[] = [];
  for (const entry of value) {
    const record = asRecord(entry);
    if (record === null || typeof record.type !== 'string') continue;
    items.push({
      type: record.type,
      ...(typeof record.content === 'string'
        ? { content: record.content }
        : {}),
    });
  }
  return items;
}

function toEvidence(value: unknown): SkillCardEvidence | null {
  const record = asRecord(value);
  if (record === null) return null;
  const evidence: SkillCardEvidence = {};
  const memoryIds = stringArrayOf(record.memoryIds);
  if (memoryIds.length > 0) evidence.memoryIds = memoryIds;
  const episodeIds = stringArrayOf(record.episodeIds);
  if (episodeIds.length > 0) evidence.episodeIds = episodeIds;
  const toolWhitelist = stringArrayOf(record.toolWhitelist);
  if (toolWhitelist.length > 0) evidence.toolWhitelist = toolWhitelist;
  if (typeof record.support === 'number') evidence.support = record.support;
  if (typeof record.gain === 'number') evidence.gain = record.gain;
  return evidence;
}

function coerceStatus(value: unknown): SkillCardStatus {
  return typeof value === 'string' && isSkillCardStatus(value)
    ? value
    : 'candidate';
}

function coerceOrigin(value: unknown): SkillCardOrigin {
  return typeof value === 'string' && isSkillCardOrigin(value)
    ? value
    : 'manual';
}

export function captureSkillCardSnapshot(row: SkillCardRow): SkillCardSnapshot {
  return {
    version: row.version,
    status: coerceStatus(row.status),
    eta: row.eta,
    trialsAttempted: row.trialsAttempted,
    trialsPassed: row.trialsPassed,
    invocationGuide: row.invocationGuide,
    procedure: coerceProcedure(row.procedureJson),
    parameters: coerceParameters(row.parametersJson),
    examples: coerceExamples(row.examplesJson),
    decisionGuidance: coerceDecisionGuidance(row.decisionGuidanceJson),
    trigger: stringArrayOf(row.triggerJson),
    context: toContext(row.contextJson),
    io: toIo(row.ioJson),
    preconditions: stringArrayOf(row.preconditionsJson),
    verification: toVerification(row.verificationJson),
    evidence: toEvidence(row.evidenceJson),
    invalidators: stringArrayOf(row.invalidatorsJson),
    origin: coerceOrigin(row.origin),
  };
}

/** 从进化账本 JSONB 快照还原（缺字段用安全默认值，非法返回 null） */
export function coerceSkillCardSnapshot(
  value: unknown,
): SkillCardSnapshot | null {
  const record = asRecord(value);
  if (record === null) return null;
  if (typeof record.version !== 'number') return null;
  return {
    version: Math.max(1, Math.floor(record.version)),
    status: coerceStatus(record.status),
    eta: typeof record.eta === 'number' ? record.eta : 0.5,
    trialsAttempted:
      typeof record.trialsAttempted === 'number' ? record.trialsAttempted : 0,
    trialsPassed:
      typeof record.trialsPassed === 'number' ? record.trialsPassed : 0,
    invocationGuide:
      typeof record.invocationGuide === 'string'
        ? record.invocationGuide
        : null,
    procedure: coerceProcedure(record.procedure),
    parameters: coerceParameters(record.parameters),
    examples: coerceExamples(record.examples),
    decisionGuidance: coerceDecisionGuidance(record.decisionGuidance),
    trigger: stringArrayOf(record.trigger),
    context: toContext(record.context),
    io: toIo(record.io),
    preconditions: stringArrayOf(record.preconditions),
    verification: toVerification(record.verification),
    evidence: toEvidence(record.evidence),
    invalidators: stringArrayOf(record.invalidators),
    origin: coerceOrigin(record.origin),
    ...(record.pinned === true ? { pinned: true } : {}),
    ...(typeof record.restoredFromVersion === 'number'
      ? { restoredFromVersion: record.restoredFromVersion }
      : {}),
  };
}

/** 快照 → skill_cards 可更新字段（写库与回滚共用） */
export function snapshotToSkillCardUpdate(snapshot: SkillCardSnapshot): {
  invocationGuide: string | null;
  procedureJson: SkillCardProcedureStep[];
  parametersJson: SkillCardParameter[];
  examplesJson: unknown[];
  decisionGuidanceJson: SkillCardDecisionGuidance | null;
  triggerJson: string[];
  contextJson: SkillCardContext | null;
  ioJson: SkillCardIo | null;
  preconditionsJson: string[];
  verificationJson: SkillVerificationItem[];
  evidenceJson: SkillCardEvidence | null;
  invalidatorsJson: string[];
  status: SkillCardStatus;
  eta: number;
  trialsAttempted: number;
  trialsPassed: number;
} {
  return {
    invocationGuide: snapshot.invocationGuide,
    procedureJson: snapshot.procedure,
    parametersJson: snapshot.parameters,
    examplesJson: snapshot.examples,
    decisionGuidanceJson: snapshot.decisionGuidance,
    triggerJson: snapshot.trigger,
    contextJson: snapshot.context,
    ioJson: snapshot.io,
    preconditionsJson: snapshot.preconditions,
    verificationJson: snapshot.verification,
    evidenceJson: snapshot.evidence,
    invalidatorsJson: snapshot.invalidators,
    status: snapshot.status,
    eta: snapshot.eta,
    trialsAttempted: snapshot.trialsAttempted,
    trialsPassed: snapshot.trialsPassed,
  };
}

/** 安全红线：人工上报或显式 pinned 的技能卡不参与自动演进/消融 */
export function isProtectedSkillCard(snapshot: {
  origin: SkillCardOrigin;
  pinned?: boolean;
}): boolean {
  return snapshot.origin === 'manual' || snapshot.pinned === true;
}
