/**
 * 增量迁移 · 编排单测（v1.67.0，假 DB 端口，无需 docker/真库）。
 *
 * 沙箱没有 docker，真实「起栈 → 加迁移 → 重启 → 体检」演练跑不了；
 * 但**编排语义**可以用假端口逐条钉住，而这些正是最贵的错误：
 * - 基线只写记录、**一条业务 SQL 都不执行**（写错了会把老客户库重放一遍）；
 * - 逐文件事务 + 失败落记录 + 抛错（fail-loud）；
 * - 无待应用时不备份、不执行（否则每次重启都 dump 一次）；
 * - `MIGRATE_ON_BOOT=false` 时真的一行都不动；
 * - 含 `CONCURRENTLY` 在应用前就被拦（事务内跑不了 25001）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  pendingFingerprintOf,
  runMigrations,
  type MigrationDb,
  type MigrationParam,
  type RunMigrationsInput,
} from '../platform/adapters/local/migrate/migrate.runner';
import { backupBeforeMigrate } from '../platform/adapters/local/migrate/migrate.backup';
import {
  hasConcurrentStatement,
  stripSqlComments,
} from '../platform/adapters/local/migrate/migrate.sql-text';
import {
  checksumOf,
  type MigrationFile,
} from '../platform/adapters/local/migrate/migrate.files';

function fileFor(
  version: string,
  slug: string,
  content = 'select 1;',
): MigrationFile {
  return {
    version,
    slug,
    fileName: `${version}-${slug}.sql`,
    filePath: `/tmp/${version}-${slug}.sql`,
    content,
    checksum: checksumOf(content),
  };
}

interface FakeOptions {
  businessTable: boolean;
  historyTable: boolean;
  applied?: string[];
  /** 命中该子串的脚本抛错，模拟 SQL 语法错误 */
  failOn?: string;
  lockBusyTimes?: number;
}

interface FakeState {
  scripts: string[];
  inserts: string[];
  failures: { version: string; message: string }[];
  queries: string[];
  transactions: number;
  locks: number;
}

function fakeDb(options: FakeOptions): { db: MigrationDb; state: FakeState } {
  const state: FakeState = {
    scripts: [],
    inserts: [],
    failures: [],
    queries: [],
    transactions: 0,
    locks: 0,
  };
  let busy: number = options.lockBusyTimes ?? 0;

  const make = (inTx: boolean): MigrationDb => ({
    async query(
      text: string,
      params?: readonly MigrationParam[],
    ): Promise<Record<string, unknown>[]> {
      state.queries.push(text);
      if (text.includes('to_regclass')) {
        return [
          {
            business_table: options.businessTable,
            history_table: options.historyTable,
          },
        ];
      }
      if (text.includes('FROM schema_migrations ORDER BY version')) {
        return (options.applied ?? []).map((version: string) => ({ version }));
      }
      if (text.includes('INSERT INTO schema_migrations')) {
        state.inserts.push(String(params?.[0] ?? ''));
        return [];
      }
      if (text.includes('INSERT INTO schema_migration_failures')) {
        state.failures.push({
          version: String(params?.[0] ?? ''),
          message: String(params?.[4] ?? ''),
        });
        return [];
      }
      return [];
    },
    async script(text: string): Promise<void> {
      if (!inTx) {
        // 建表 DDL（runner 在事务外执行）
        state.scripts.push(`DDL:${text.trim().split('\n')[0]}`);
        return;
      }
      if (options.failOn !== undefined && text.includes(options.failOn)) {
        throw new Error(`syntax error at or near "${options.failOn}"`);
      }
      state.scripts.push(text.trim().split('\n')[0]);
    },
    async transaction(work: (tx: MigrationDb) => Promise<void>): Promise<void> {
      state.transactions += 1;
      await work(make(true));
    },
    async tryAdvisoryLock(): Promise<boolean> {
      state.locks += 1;
      if (busy > 0) {
        busy -= 1;
        return false;
      }
      return true;
    },
    async unlockAdvisory(): Promise<void> {
      return;
    },
  });

  return { db: make(false), state };
}

function inputOf(
  db: MigrationDb,
  dir: string,
  overrides: Partial<RunMigrationsInput> = {},
): RunMigrationsInput {
  return {
    db,
    dir,
    appVersion: 'v1.67.0',
    runPending: true,
    backup: {
      enabled: false,
      dir: '/tmp/backups',
      keep: 5,
      databaseUrl: '',
      reuseMinutes: 10,
    },
    lockTimeoutMs: 5000,
    log: (): void => undefined,
    warn: (): void => undefined,
    sleep: async (): Promise<void> => undefined,
    ...overrides,
  };
}

async function withMigrationsDir(
  files: { name: string; content: string }[],
  run: (dir: string) => Promise<void>,
): Promise<void> {
  const dir: string = await mkdtemp(join(tmpdir(), 'migrate-test-'));
  try {
    for (const file of files) {
      await writeFile(join(dir, file.name), file.content, 'utf8');
    }
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('基线：只写记录表与基线行，不执行任何业务 SQL', async () => {
  await withMigrationsDir(
    [
      { name: '001-add-note.sql', content: 'alter table world_facts add column if not exists note text;' },
      { name: '002-add-index.sql', content: 'create index if not exists ix on world_facts(note);' },
    ],
    async (dir: string): Promise<void> => {
      const { db, state } = fakeDb({ businessTable: true, historyTable: false });
      const result = await runMigrations(inputOf(db, dir));
      assert.equal(result.outcome, 'baseline');
      // 唯一执行的是建记录表 DDL，没有业务脚本
      const business: string[] = state.scripts.filter(
        (sql: string) => !sql.startsWith('DDL:'),
      );
      assert.deepEqual(business, []);
      assert.deepEqual(state.inserts, ['001', '002']);
      assert.equal(state.transactions, 0, '基线不进事务');
    },
  );
});

test('已有库：按序应用差额，逐文件单独事务', async () => {
  await withMigrationsDir(
    [
      { name: '001-a.sql', content: 'select 1;' },
      { name: '002-b.sql', content: 'select 2;' },
      { name: '003-c.sql', content: 'select 3;' },
    ],
    async (dir: string): Promise<void> => {
      const { db, state } = fakeDb({
        businessTable: true,
        historyTable: true,
        applied: ['001'],
      });
      const result = await runMigrations(inputOf(db, dir));
      assert.equal(result.outcome, 'applied');
      assert.deepEqual(result.applied, ['002', '003']);
      assert.deepEqual(state.inserts, ['002', '003']);
      assert.equal(state.transactions, 2, '一个文件一个事务');
    },
  );
});

test('无待应用：不备份、不执行、不写记录', async () => {
  let backups: number = 0;
  await withMigrationsDir(
    [{ name: '001-a.sql', content: 'select 1;' }],
    async (dir: string): Promise<void> => {
      const { db, state } = fakeDb({
        businessTable: true,
        historyTable: true,
        applied: ['001'],
      });
      const result = await runMigrations(
        inputOf(db, dir, {
          backup: {
            enabled: true,
            dir: '/tmp/does-not-matter',
            keep: 5,
            databaseUrl: 'postgres://u:p@db:5432/x',
            reuseMinutes: 10,
          },
        }),
      );
      backups += 1;
      assert.equal(result.outcome, 'up-to-date');
      assert.equal(result.backupPath, null);
      assert.deepEqual(state.inserts, []);
      assert.equal(state.transactions, 0);
      assert.equal(backups, 1);
    },
  );
});

test('失败：写失败记录并抛错，前面成功的版本保留（可续跑）', async () => {
  await withMigrationsDir(
    [
      { name: '001-ok.sql', content: 'select 1;' },
      { name: '002-broken.sql', content: 'alter table 表 add column;' },
    ],
    async (dir: string): Promise<void> => {
      const { db, state } = fakeDb({
        businessTable: true,
        historyTable: true,
        applied: [],
        failOn: 'alter table 表',
      });
      await assert.rejects(
        () => runMigrations(inputOf(db, dir)),
        /002-broken\.sql 应用失败/,
      );
      assert.deepEqual(state.inserts, ['001'], '001 已落版本，002 回滚');
      assert.equal(state.failures.length, 1);
      assert.equal(state.failures[0].version, '002');
    },
  );
});

test('MIGRATE_ON_BOOT=false：只检查，建表/执行/写入一律不动', async () => {
  await withMigrationsDir(
    [{ name: '001-a.sql', content: 'select 1;' }],
    async (dir: string): Promise<void> => {
      const { db, state } = fakeDb({ businessTable: true, historyTable: true });
      const result = await runMigrations(inputOf(db, dir, { runPending: false }));
      assert.equal(result.outcome, 'checked');
      assert.deepEqual(result.pending, ['001']);
      assert.deepEqual(state.scripts, []);
      assert.deepEqual(state.inserts, []);
    },
  );
});

test('库没建结构：拒绝并提示先起 db（不把空库改造成半套结构）', async () => {
  await withMigrationsDir(
    [{ name: '001-a.sql', content: 'select 1;' }],
    async (dir: string): Promise<void> => {
      const { db } = fakeDb({ businessTable: false, historyTable: false });
      await assert.rejects(
        () => runMigrations(inputOf(db, dir)),
        /还没完成 initdb/,
      );
    },
  );
});

test('含 CONCURRENTLY：应用前被拦，不产生任何写入', async () => {
  await withMigrationsDir(
    [
      {
        name: '001-concurrent.sql',
        content: 'create index concurrently if not exists ix on world_facts(id);',
      },
    ],
    async (dir: string): Promise<void> => {
      const { db, state } = fakeDb({ businessTable: true, historyTable: true });
      await assert.rejects(
        () => runMigrations(inputOf(db, dir)),
        /CONCURRENTLY/,
      );
      assert.deepEqual(state.inserts, []);
      assert.equal(state.transactions, 0);
    },
  );
});

test('注释里提到 CONCURRENTLY：不拦（预检先剥注释）', async () => {
  await withMigrationsDir(
    [
      {
        name: '001-add-note.sql',
        content:
          '-- 幂等：不使用 CONCURRENTLY（runner 在事务内执行，25001 会直接失败）。\n' +
          'alter table world_facts add column if not exists note text;',
      },
    ],
    async (dir: string): Promise<void> => {
      const { db, state } = fakeDb({ businessTable: true, historyTable: true });
      const result = await runMigrations(inputOf(db, dir));
      assert.equal(result.outcome, 'applied');
      assert.deepEqual(state.inserts, ['001']);
    },
  );
});

test('块注释里提到 CONCURRENTLY：不拦', async () => {
  await withMigrationsDir(
    [
      {
        name: '001-add-note.sql',
        content:
          "/* 别用 CREATE INDEX CONCURRENTLY：\n   事务内跑不了 25001 */\nselect 1;",
      },
    ],
    async (dir: string): Promise<void> => {
      const { db, state } = fakeDb({ businessTable: true, historyTable: true });
      const result = await runMigrations(inputOf(db, dir));
      assert.equal(result.outcome, 'applied');
      assert.deepEqual(state.inserts, ['001']);
    },
  );
});

test('真实 001 迁移文件（注释含 CONCURRENTLY）：通过预检并可应用', async () => {
  // 直接拿仓库里的迁移文件喂 runner：容器实测的启动崩溃就是这条
  // （v1.82.0 预检对整份文件做 /concurrently/i，第 9 行注释把升级拦死）。
  const content: string = await readFile(
    join(process.cwd(), 'deploy/db/migrations/001-content-refs-lifecycle.sql'),
    'utf8',
  );
  await withMigrationsDir(
    [{ name: '001-content-refs-lifecycle.sql', content }],
    async (dir: string): Promise<void> => {
      const { db, state } = fakeDb({ businessTable: true, historyTable: true });
      const result = await runMigrations(inputOf(db, dir));
      assert.equal(result.outcome, 'applied');
      assert.deepEqual(state.inserts, ['001']);
      assert.equal(state.failures.length, 0);
    },
  );
});

test('真实 004/005 迁移文件（v1.96.0）：通过预检并可应用', async () => {
  const names = [
    '004-canvas-and-window-ledger.sql',
    '005-evolution-ledger.sql',
  ];
  const contents: string[] = [];
  for (const name of names) {
    contents.push(
      await readFile(join(process.cwd(), 'deploy/db/migrations', name), 'utf8'),
    );
  }
  assert.equal(hasConcurrentStatement(contents[0]), false);
  assert.equal(hasConcurrentStatement(contents[1]), false);
  await withMigrationsDir(
    [
      { name: names[0], content: contents[0] },
      { name: names[1], content: contents[1] },
    ],
    async (dir: string): Promise<void> => {
      const { db, state } = fakeDb({ businessTable: true, historyTable: true });
      const result = await runMigrations(inputOf(db, dir));
      assert.equal(result.outcome, 'applied');
      assert.deepEqual(state.inserts, ['004', '005']);
      assert.equal(state.failures.length, 0);
    },
  );
});

test('预检词法：注释与字面量里的 CONCURRENTLY 不算语句', () => {
  assert.equal(
    hasConcurrentStatement('-- 不用 CONCURRENTLY\nselect 1;'),
    false,
    '行注释不算',
  );
  assert.equal(
    hasConcurrentStatement('/* 外层 /* 嵌套 CONCURRENTLY */ 仍在注释 */\nselect 1;'),
    false,
    '嵌套块注释不算',
  );
  assert.equal(
    hasConcurrentStatement("insert into t values ('CREATE INDEX CONCURRENTLY x on y');"),
    false,
    '单引号字面量不算',
  );
  assert.equal(
    hasConcurrentStatement('do $$ begin raise notice \'CONCURRENTLY\'; end $$;'),
    false,
    '美元引用不算',
  );
  assert.equal(
    hasConcurrentStatement(
      "insert into t values (E'a\\'-- not comment');\ncreate index concurrently ix on t(c);",
    ),
    true,
    "E'' 里的转义单引号不能把后半段吞掉",
  );
  assert.equal(
    hasConcurrentStatement('create index concurrently if not exists ix on t(c);'),
    true,
    '真语句必须拦',
  );
  assert.match(
    stripSqlComments('-- lead\nselect 1; -- trail'),
    /^\nselect 1; /,
    '注释抹成空格，换行保留便于定位行号',
  );
});

test('锁被占用：轮询后超时报错（多副本不会同时执行）', async () => {
  await withMigrationsDir(
    [{ name: '001-a.sql', content: 'select 1;' }],
    async (dir: string): Promise<void> => {
      const { db } = fakeDb({
        businessTable: true,
        historyTable: true,
        lockBusyTimes: 999,
      });
      const startedAt: number = Date.now();
      await assert.rejects(
        () =>
          runMigrations(
            inputOf(db, dir, {
              lockTimeoutMs: 50,
              sleep: async (): Promise<void> => {
                await new Promise<void>((resolve) => setTimeout(resolve, 20));
              },
            }),
          ),
        /等待迁移锁超时/,
      );
      assert.equal(Date.now() - startedAt >= 50, true, '确实等到了超时窗口');
    },
  );
});

test('备份：缺 DATABASE_URL 时明确失败（不静默跳过快照）', async () => {
  await assert.rejects(
    () =>
      backupBeforeMigrate({
        databaseUrl: '',
        appVersion: 'v1.67.0',
        dir: '/tmp/never-created',
        keep: 5,
      }),
    /缺少 DATABASE_URL/,
  );
});

test('文件名不合规：报错而不是静默跳过', async () => {
  await withMigrationsDir(
    [{ name: '1-add-note.sql', content: 'select 1;' }],
    async (dir: string): Promise<void> => {
      const { db } = fakeDb({ businessTable: true, historyTable: true });
      await assert.rejects(
        () => runMigrations(inputOf(db, dir)),
        /迁移文件名不合规/,
      );
    },
  );
});

test('P1 失败记录：upsert 累加 attempts 并清 resolved_at，不追加新行', async () => {
  await withMigrationsDir(
    [{ name: '001-bad.sql', content: 'alter table x add column;' }],
    async (dir: string): Promise<void> => {
      const { db, state } = fakeDb({
        businessTable: true,
        historyTable: true,
        failOn: 'alter table x',
      });
      await assert.rejects(() => runMigrations(inputOf(db, dir)));
      const upsert: string | undefined = state.queries.find((text: string) =>
        text.includes('INSERT INTO schema_migration_failures'),
      );
      assert.equal(
        upsert?.includes('ON CONFLICT (version) DO UPDATE'),
        true,
        '同一版本重复失败不能无限追加行',
      );
      assert.equal(
        upsert?.includes('attempts = schema_migration_failures.attempts + 1'),
        true,
      );
      assert.equal(upsert?.includes('resolved_at = NULL'), true, '再次失败要重新打开');
      assert.equal(state.inserts.length, 0, '失败版本不得落 schema_migrations');
    },
  );
});

test('P1 成功续跑：无待应用时把历史失败标记为已解决（否则体检永久红）', async () => {
  await withMigrationsDir(
    [{ name: '001-a.sql', content: 'select 1;' }],
    async (dir: string): Promise<void> => {
      const { db, state } = fakeDb({
        businessTable: true,
        historyTable: true,
        applied: ['001'],
      });
      const result = await runMigrations(inputOf(db, dir));
      assert.equal(result.outcome, 'up-to-date');
      const resolve: string | undefined = state.queries.find((text: string) =>
        text.includes('UPDATE schema_migration_failures SET resolved_at'),
      );
      assert.notEqual(resolve, undefined, '必须清理历史失败');
      assert.equal(
        resolve?.includes('WHERE resolved_at IS NULL'),
        true,
        '只动未解决的，不覆盖历史审计',
      );
    },
  );
});

test('P1 基线也清理历史失败（结构来自 initdb，旧失败不再相关）', async () => {
  await withMigrationsDir(
    [{ name: '001-a.sql', content: 'select 1;' }],
    async (dir: string): Promise<void> => {
      const { db, state } = fakeDb({ businessTable: true, historyTable: false });
      const result = await runMigrations(inputOf(db, dir));
      assert.equal(result.outcome, 'baseline');
      assert.notEqual(
        state.queries.find((text: string) =>
          text.includes('UPDATE schema_migration_failures SET resolved_at'),
        ),
        undefined,
      );
    },
  );
});

test('P3 待应用指纹：同集合稳定，内容一变就不同', () => {
  const first = fileFor('001', 'a', 'select 1;');
  const second = fileFor('002', 'b', 'select 2;');
  assert.equal(
    pendingFingerprintOf([first, second]),
    pendingFingerprintOf([first, second]),
  );
  assert.notEqual(
    pendingFingerprintOf([first, second]),
    pendingFingerprintOf([first, { ...second, checksum: 'deadbeef' }]),
  );
});

test('P3 备份沿用：同指纹 10 分钟内已备份则不再跑 pg_dump', async () => {
  const dir: string = await mkdtemp(join(tmpdir(), 'migrate-backup-'));
  try {
    const existing: string = join(
      dir,
      'pre-migrate-v1.67.1-20261210-145627-abcd1234.dump',
    );
    await writeFile(existing, 'dump-bytes', 'utf8');
    const result = await backupBeforeMigrate({
      databaseUrl: 'postgres://u:p@127.0.0.1:1/none',
      appVersion: 'v1.67.1',
      dir,
      keep: 5,
      fingerprint: 'abcd1234deadbeef',
      reuseMinutes: 10,
    });
    assert.equal(result.reused, true);
    assert.equal(result.file.filePath, existing);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
