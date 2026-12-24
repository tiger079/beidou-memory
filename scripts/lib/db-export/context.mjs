/**
 * 读取 deploy/db/raw/ 快照并归一化成模板所需的上下文（纯数据，不写文件）。
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  BIZ_SET,
  BUSINESS_TABLES,
  DROP_TRIGGERS,
  KNOWN_MIN,
  OUT,
  RAW,
  ROOT,
  fkDeps,
  normalizeDdl,
  readData,
  readSchemaName,
  readSnapshotDate,
  readText,
  topoSort,
} from './core.mjs';

const FN_ORDER = ['fn_memory_backfill_embed', 'fn_memory_embed_input', 'fn_memory_embed_query', 'fn_memory_refresh_embedding'];

/** 平台注入的恒假占位策略：托管平台往该数组写当前用户，快照里为空数组 → 恒 false */
const DEAD_POLICY_RE = /=\s*ANY\s*\(\s*ARRAY\[\]::text\[\]\s*\)/i;
const isDeadPolicy = (p) => DEAD_POLICY_RE.test(`${p.qual ?? ''} ${p.with_check ?? ''}`);

function mapRoles(rawRoles, roleSuffix) {
  return rawRoles
    .replace(/^\{|\}$/g, '')
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => (r.endsWith(roleSuffix) ? r.slice(0, -roleSuffix.length) : r));
}

export function buildContext() {
  const problems = [];
  const warn = (msg) => problems.push(msg);

  if (!fs.existsSync(RAW)) throw new Error(`缺少输入目录 ${path.relative(ROOT, RAW)}`);
  fs.mkdirSync(OUT, { recursive: true });

  const schema = readSchemaName();
  const exportDate = readSnapshotDate();
  const roleSuffix = `_${schema}`;

  /* ---- 元数据快照 ---- */
  const functions = readData('functions.json');
  const triggers = readData('triggers.json');
  const uniqueIndexes = readData('unique-indexes.json');
  const constraints = readData('constraints.json');
  const policies = readData('policies.json');
  const rls = readData('rls.json');
  const extensions = readData('extensions.json');
  const profileType = readData('user-profile-type.json');

  /* ---- DDL 读入 ---- */
  const ddlFiles = fs.readdirSync(RAW).filter((f) => /^ddl-.+\.txt$/.test(f));
  const ddlByTable = new Map();
  for (const f of ddlFiles) {
    const table = f.replace(/^ddl-/, '').replace(/\.txt$/, '');
    ddlByTable.set(table, readText(f));
  }
  const missing = BUSINESS_TABLES.filter((t) => !ddlByTable.has(t));
  const extra = [...ddlByTable.keys()].filter((t) => !BIZ_SET.has(t));
  if (missing.length) warn(`快照缺 DDL：${missing.join(', ')}`);
  if (extra.length) warn(`快照含非业务表 DDL（已忽略）：${extra.join(', ')}`);

  const tables = BUSINESS_TABLES.filter((t) => ddlByTable.has(t));
  const norm = new Map();
  for (const t of tables) norm.set(t, normalizeDdl(ddlByTable.get(t), schema));

  const depMap = new Map(tables.map((t) => [t, fkDeps(norm.get(t).sql, schema)]));
  const { order } = topoSort(tables, depMap, warn);

  const idxOf = (t) => order.indexOf(t);
  if (idxOf('banks') !== 0) warn(`banks 不是首个建表：${order.join(' > ')}`);
  if (idxOf('content_refs') > idxOf('world_facts')) warn('content_refs 晚于 world_facts');
  if (idxOf('content_refs') > idxOf('experiences')) warn('content_refs 晚于 experiences');

  /* ---- 复合类型 / 扩展 ---- */
  const typeName = profileType[0]?.typname || 'user_profile';
  const typeFields = profileType.filter((r) => r.typname === typeName);
  if (!typeFields.length) warn('user-profile-type.json 无 user_profile 字段行');
  const extList = extensions.map((e) => `${e.extname} ${e.extversion}`);

  /* ---- 01：表内联约束 vs 需补充的约束/索引 ---- */
  const inlineCheck = tables.filter((t) => /CONSTRAINT\s+\w+\s+CHECK/i.test(norm.get(t).sql));
  const extraConstraints = constraints.filter((c) => {
    const sql = norm.get(c.tbl)?.sql || '';
    return !new RegExp(`\\b${c.conname}\\b`).test(sql);
  });
  const extraIndexes = uniqueIndexes.filter((i) => {
    const sql = norm.get(i.tbl)?.sql || '';
    return !new RegExp(`\\b${i.idxname}\\b`).test(sql);
  });
  const inlineUniqueIdx = uniqueIndexes.filter((i) => !extraIndexes.includes(i));
  if (constraints.length < KNOWN_MIN.constraints) {
    warn(`constraints.json 行数低于已知清单：${constraints.length} < ${KNOWN_MIN.constraints}`);
  }
  if (uniqueIndexes.length < KNOWN_MIN.uniqueIndexes) {
    warn(`unique-indexes.json 行数低于已知清单：${uniqueIndexes.length} < ${KNOWN_MIN.uniqueIndexes}`);
  }

  /* ---- 02：函数 ---- */
  const fnSorted = FN_ORDER.map((n) => functions.find((f) => f.proname === n)).filter(Boolean);
  const fnMissing = FN_ORDER.filter((n) => !functions.some((f) => f.proname === n));
  if (fnMissing.length) warn(`functions.json 缺少业务函数：${fnMissing.join(', ')}`);

  /* ---- 03：触发器 ---- */
  const bizTriggers = triggers.filter((t) => !DROP_TRIGGERS.has(t.tgname) && !/rds_ai_sys/i.test(t.def));
  const droppedTriggers = triggers.filter((t) => !bizTriggers.includes(t));
  if (bizTriggers.length < KNOWN_MIN.triggers) {
    warn(`业务触发器数低于已知清单：${bizTriggers.length} < ${KNOWN_MIN.triggers}`);
  }

  /* ---- 04：RLS 与策略 ---- */
  const bizPoliciesAll = policies.filter((p) => BIZ_SET.has(p.tablename));
  const skippedPolicies = bizPoliciesAll.filter(isDeadPolicy);
  const bizPolicies = bizPoliciesAll.filter((p) => !isDeadPolicy(p));
  const droppedPolicies = policies.filter((p) => !BIZ_SET.has(p.tablename));
  const quoteIdent = (s) => `"${s.replace(/"/g, '""')}"`;
  const roleList = new Set();
  const policyLines = bizPolicies.map((p) => {
    const roles = mapRoles(p.roles, roleSuffix);
    roles.forEach((r) => roleList.add(r));
    const using = p.qual == null ? '' : ` USING (${p.qual})`;
    const check = p.with_check == null ? '' : ` WITH CHECK (${p.with_check})`;
    return (
      `CREATE POLICY ${quoteIdent(p.policyname)} ON public.${p.tablename} ` +
      `AS ${p.permissive === 'RESTRICTIVE' ? 'RESTRICTIVE' : 'PERMISSIVE'} ` +
      `FOR ${p.cmd} TO ${roles.join(', ')}${using}${check};`
    );
  });

  const rlsBiz = rls.filter((r) => BIZ_SET.has(r.relname));
  const rlsMissing = BUSINESS_TABLES.filter((t) => !rlsBiz.some((r) => r.relname === t));
  const rlsEnable = rlsBiz.filter((r) => r.relrowsecurity).map((r) => r.relname);
  const rlsForce = rlsBiz.filter((r) => r.relforcerowsecurity).map((r) => r.relname);

  const ctx = {
    schema,
    exportDate,
    roleSuffix,
    typeName,
    typeFields,
    extList,
    tables,
    order,
    depMap,
    norm,
    inlineCheck,
    constraints,
    extraConstraints,
    uniqueIndexes,
    extraIndexes,
    inlineUniqueIdx,
    functions: fnSorted,
    bizTriggers,
    droppedTriggers,
    policies,
    bizPolicies,
    droppedPolicies,
    skippedPolicies,
    policyLines,
    roleList,
    rlsEnable,
    rlsForce,
    rlsMissing,
  };

  return { ctx, problems, warn };
}
