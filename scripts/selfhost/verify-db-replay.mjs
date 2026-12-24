#!/usr/bin/env node
/**
 * verify-db-replay.mjs — 用一次性 pgvector 容器真实回放「db 容器会执行的那套 SQL」。
 *
 * 为什么必须先渲染：deploy/db/*.sql 是维护者仓库里的生成物（列固定 vector(1024)），
 * 客户机上由 db 容器的 initdb-render.sh 按 LLM_EMBED_DIMS 现场渲染（改列维度、
 * >2000 维时把 HNSW 整条注释）。直接回放原始文件等于验一份客户机不会执行的 SQL：
 * 维度超 2000 时仍会报 `column cannot have more than 2000 dimensions for hnsw index`。
 * 因此本脚本先跑与容器同款的 render-initdb.sh，再回放其产物。
 *
 * 回放顺序取自 `render-initdb.sh --list`，与 compose 的 initdb 脚本同一来源，避免两处漂移。
 *
 * 用法：
 *   node scripts/selfhost/verify-db-replay.mjs                  # 维度取 LLM_EMBED_DIMS，缺省 1024
 *   LLM_EMBED_DIMS=4096 node scripts/selfhost/verify-db-replay.mjs
 *   node scripts/selfhost/verify-db-replay.mjs --dims 1024,4096  # 两种维度都验一遍
 *   可选：--with-rls 追加 04-rls-policies.sql；--shadow 验证影子列场景（仅维度 > 2000 生效）；
 *         --keep 保留容器；--image <image>
 *
 * 退出码：0 通过；1 回放或断言失败；2 本机缺 docker（CI 里应视为失败，不要静默跳过）。
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DB_DIR = join(ROOT, 'deploy', 'db');
const RENDER = join(DB_DIR, 'render-initdb.sh');
const HNSW_MAX_DIMENSIONS = 2000;
const ANN_HNSW_MAX_DIMENSIONS = 4000;

const args = process.argv.slice(2);
// 影子列场景：--shadow 或 EMBED_ANN_SHADOW=on；仅维度 > 2000 时才会真的生成
const shadowRequested =
  args.includes('--shadow') ||
  ['on', 'true', '1'].includes(
    (process.env.EMBED_ANN_SHADOW ?? '').trim().toLowerCase(),
  );
const withRls = args.includes('--with-rls');
const keep = args.includes('--keep');
const image = valueOf('--image') ?? 'pgvector/pgvector:pg16';

function valueOf(flag) {
  const index = args.indexOf(flag);
  return index === -1 ? undefined : args[index + 1];
}

const db = { name: 'beidou', user: 'postgres', password: 'replay-only' };

function run(command, options = {}) {
  const result = spawnSync(command[0], command.slice(1), {
    encoding: 'utf8',
    ...options,
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function fail(message, detail) {
  console.error(`✗ ${message}`);
  if (detail) console.error(String(detail).trim().slice(0, 4000));
  process.exitCode = 1;
}

function requireDocker() {
  const version = run(['docker', 'version', '--format', '{{.Server.Version}}']);
  if (version.status !== 0) {
    console.error(
      '✗ 本机没有可用的 docker（本脚本必须真实回放），CI 里请把这条当失败：\n' +
        version.stderr.trim(),
    );
    process.exit(2);
  }
}

/** --dims a,b 优先，其次 LLM_EMBED_DIMS / EMBED_DIMS，缺省 1024 */
function requestedDimensions() {
  const raw =
    valueOf('--dims') ??
    process.env.LLM_EMBED_DIMS ??
    process.env.EMBED_DIMS ??
    '1024';
  const list = raw
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => Number(value));
  const invalid = list.filter(
    (value) => !Number.isInteger(value) || value <= 0 || value > 16000,
  );
  if (list.length === 0 || invalid.length > 0) {
    console.error(`✗ 维度非法：${raw}（期望正整数，逗号分隔可多个，如 1024,4096）`);
    process.exit(1);
  }
  return [...new Set(list)];
}

function listArgs() {
  return ['bash', RENDER, '--list', ...(withRls ? ['--with-rls'] : [])];
}

/** 渲染与 --list 必须看到同一套环境变量，否则回放序列与渲染产物会错位 */
function renderEnv(dims) {
  return {
    ...process.env,
    LLM_EMBED_DIMS: String(dims),
    EMBED_ANN_SHADOW: shadowRequested ? 'on' : 'off',
  };
}

/** 按维度渲染到临时目录，并自检渲染产物（列维度、未注释的 HNSW 条数） */
function renderFixture(dims) {
  const outDir = join(tmpdir(), `beidou-replay-${process.pid}-${dims}`);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const rendered = run(
    ['bash', RENDER, ...(withRls ? ['--with-rls'] : []), outDir],
    { env: renderEnv(dims) },
  );
  if (rendered.status !== 0) {
    fail(`按 ${dims} 维渲染失败`, rendered.stderr || rendered.stdout);
    return null;
  }

  const listed = run(listArgs(), { env: renderEnv(dims) });
  const sequence = listed.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (listed.status !== 0 || sequence.length === 0) {
    fail('读取回放顺序失败（render-initdb.sh --list）', listed.stderr);
    return null;
  }

  const expectedHnsw = dims <= HNSW_MAX_DIMENSIONS ? 3 : 0;
  const live = readFileSync(join(outDir, '01-tables.sql'), 'utf8')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');
  const declared = [
    ...new Set(
      [...live.matchAll(/embedding\s+[\w.]*vector\((\d+)\)/g)].map((match) =>
        Number(match[1]),
      ),
    ),
  ];
  if (declared.length !== 1 || declared[0] !== dims) {
    fail(`渲染产物 embedding 列维度是 ${declared.join('/') || '(缺失)'}，期望 vector(${dims})`);
    return null;
  }
  const liveHnsw = live.split('\n').filter((line) => /USING hnsw/i.test(line))
    .length;
  if (liveHnsw !== expectedHnsw) {
    fail(`渲染产物未注释的 HNSW 语句 ${liveHnsw} 条，${dims} 维应为 ${expectedHnsw} 条`);
    return null;
  }

  const expectShadow = shadowRequested && dims > HNSW_MAX_DIMENSIONS;
  const annDims = Math.min(dims, ANN_HNSW_MAX_DIMENSIONS);
  if (expectShadow) {
    if (!sequence.includes('local/ann-shadow.sql')) {
      fail(
        `影子列已开启但回放序列缺少 local/ann-shadow.sql（实际：${sequence.join(' → ')}）`,
      );
      return null;
    }
    const shadowSql = readFileSync(
      join(outDir, 'local', 'ann-shadow.sql'),
      'utf8',
    );
    if (shadowSql.includes('__ANN_') || shadowSql.includes('__EMBED_')) {
      fail('影子列片段存在未替换的占位符（渲染逻辑漏改）');
      return null;
    }
    if (!shadowSql.includes(`halfvec(${annDims})`)) {
      fail(`影子列片段未出现 halfvec(${annDims})`);
      return null;
    }
  } else if (sequence.some((name) => name.includes('ann-shadow'))) {
    fail('未开启影子列却渲染了 local/ann-shadow.sql');
    return null;
  }

  return { outDir, sequence, dims, expectedHnsw, expectShadow, annDims };
}

function psql(container, sqlText, { label } = {}) {
  const result = run(
    [
      'docker',
      'exec',
      '-i',
      container,
      'psql',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      db.user,
      '-d',
      db.name,
      '-q',
      '-f',
      '-',
    ],
    { input: sqlText },
  );
  if (result.status !== 0) {
    fail(`${label ?? 'SQL'} 回放失败`, result.stderr || result.stdout);
    return false;
  }
  return true;
}

function query(container, sqlText) {
  const result = run([
    'docker',
    'exec',
    container,
    'psql',
    '-v',
    'ON_ERROR_STOP=1',
    '-U',
    db.user,
    '-d',
    db.name,
    '-t',
    '-A',
    '-c',
    sqlText,
  ]);
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return result.stdout.trim();
}

function waitReady(container, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ready = run([
      'docker',
      'exec',
      container,
      'pg_isready',
      '-U',
      db.user,
      '-d',
      db.name,
    ]);
    if (ready.status === 0) return true;
    run(['sleep', '2']);
  }
  return false;
}

function startContainer(container) {
  const started = run([
    'docker',
    'run',
    '-d',
    '--rm',
    '--name',
    container,
    '-e',
    `POSTGRES_PASSWORD=${db.password}`,
    '-e',
    `POSTGRES_DB=${db.name}`,
    '-e',
    'POSTGRES_USER=' + db.user,
    image,
  ]);
  if (started.status !== 0) {
    console.error(`✗ 启动容器失败：\n${started.stderr.trim()}`);
    process.exit(1);
  }
  if (!waitReady(container)) {
    const logs = run(['docker', 'logs', '--tail', '50', container]);
    console.error(`✗ 数据库 90s 内未就绪：\n${logs.stderr || logs.stdout}`);
    process.exit(1);
  }
}

function assertContract(container, { dims, expectedHnsw, expectShadow, annDims }) {
  const actualDims = query(
    container,
    "select distinct format_type(atttypid, atttypmod) from pg_attribute " +
      "where attname = 'embedding' and attrelid in " +
      "('world_facts'::regclass, 'experiences'::regclass, 'observations'::regclass)",
  )
    .split('\n')
    .filter(Boolean);
  if (actualDims.length !== 1 || actualDims[0] !== `vector(${dims})`) {
    fail(
      `回放后 embedding 列类型是 ${actualDims.join('/') || '(缺失)'}，期望 vector(${dims})`,
    );
    return false;
  }

  const indexes = query(
    container,
    "select indexname from pg_indexes where indexname like 'idx_%_embedding' order by indexname",
  )
    .split('\n')
    .filter(Boolean);
  if (indexes.length !== expectedHnsw) {
    fail(
      `回放后 idx_*_embedding 有 ${indexes.length} 个，期望 ${expectedHnsw}（向量通道将退化或建库中断）`,
    );
    return false;
  }

  // 影子列（v1.57.0）：>2000 维 + EMBED_ANN_SHADOW=on 时才应有列/函数/触发器，且索引必须为 0
  const annColumns = query(
    container,
    "select distinct format_type(atttypid, atttypmod) from pg_attribute " +
      "where attname = 'embedding_ann' and attrelid in " +
      "('world_facts'::regclass, 'experiences'::regclass, 'observations'::regclass)",
  )
    .split('\n')
    .filter(Boolean);

  if (expectShadow) {
    if (annColumns.length !== 1 || annColumns[0] !== `halfvec(${annDims})`) {
      fail(
        `影子列类型是 ${annColumns.join('/') || '(缺失)'}，期望 halfvec(${annDims})`,
      );
      return false;
    }
    const triggers = query(
      container,
      "select tgname from pg_trigger where not tgisinternal " +
        "and tgname like 'tg\\_zz\\_%\\_ann\\_shadow' order by tgname",
    )
      .split('\n')
      .filter(Boolean);
    if (triggers.length !== 3) {
      fail(
        `影子列触发器 ${triggers.length} 个，期望 3 个（写入路径不通会静默漏召回）`,
      );
      return false;
    }
    const triggerOrder = query(
      container,
      "select string_agg(tgname, ',' order by tgname) from pg_trigger " +
        "where not tgisinternal and (tgname like 'tg\\_zz\\_%\\_ann\\_shadow' " +
        "or tgname like 'tg\\_%\\_embedding')",
    );
    if (
      triggerOrder.includes('_embedding') &&
      triggerOrder.indexOf('tg_zz_') < triggerOrder.indexOf('_embedding')
    ) {
      fail(
        `触发器字典序错误：tg_zz_* 必须排在 tg_*_embedding 之后（${triggerOrder}）`,
      );
      return false;
    }
    const annIndexes = query(
      container,
      "select count(*) from pg_index i join pg_class c on c.oid = i.indexrelid " +
        "where c.relname like 'idx\\_%\\_embedding\\_ann' and i.indisvalid",
    );
    if (annIndexes !== '3') {
      fail(
        `影子索引 ${annIndexes} 个，期望 3 个且 indisvalid：initdb 必须建好（空表秒级）` +
          '——否则启动自检要求 3 个索引，全新空卷会一直重启（v1.57.2 修）',
      );
      return false;
    }
  } else if (annColumns.length !== 0) {
    fail(
      `未开启影子列却存在 embedding_ann 列（${annColumns.join('/')}）：物理隔离被破坏`,
    );
    return false;
  }

  const planSettings = query(
    container,
    'select coalesce(array_to_string(setconfig, \',\'), \'\') from pg_db_role_setting s ' +
      'join pg_database d on d.oid = s.setdatabase ' +
      'where d.datname = current_database() and s.setrole = 0',
  );
  if (!planSettings.includes('random_page_cost=1.1')) {
    fail(
      `计划参数未固化（${planSettings || '(空)'}），期望含 random_page_cost=1.1` +
        '——不设时 planner 会绕过 HNSW 走 btree+Sort（实测 1518 ms vs 13 ms）',
    );
    return false;
  }

  console.log(
    `✓ [${dims} 维] 回放通过：embedding = vector(${dims})，HNSW 索引 ${indexes.length} 个` +
      (expectedHnsw === 0
        ? `（> ${HNSW_MAX_DIMENSIONS}，按设计跳过，向量通道为顺序扫描）`
        : ''),
  );
  return true;
}

function cleanup(container) {
  if (keep) {
    console.log(
      `容器保留：docker exec -it ${container} psql -U ${db.user} -d ${db.name}`,
    );
    return;
  }
  run(['docker', 'rm', '-f', container]);
}

function verifyOne(dims) {
  const container = `beidou-replay-${process.pid}-${dims}`;
  const fixture = renderFixture(dims);
  if (!fixture) return false;

  try {
    console.log(
      `\n[${dims} 维] ${image}：渲染产物 vector(${dims})、HNSW ${fixture.expectedHnsw} 条，` +
        `按 ${fixture.sequence.join(' → ')} 回放`,
    );
    startContainer(container);
    for (const name of fixture.sequence) {
      const text = readFileSync(join(fixture.outDir, name), 'utf8');
      if (!psql(container, text, { label: name })) return false;
      console.log(`  ✓ ${name}`);
    }
    return assertContract(container, fixture);
  } finally {
    cleanup(container);
    rmSync(fixture.outDir, { recursive: true, force: true });
  }
}

function main() {
  requireDocker();
  const dimsList = requestedDimensions();
  let ok = true;
  for (const dims of dimsList) {
    if (!verifyOne(dims)) ok = false;
  }
  if (!ok) process.exitCode = 1;
}

main();
