/**
 * 增量迁移 · 纯逻辑单测（无 DB、无 docker，v1.67.0）。
 *
 * 覆盖三块最容易写错、又最难在真机上复现的判定：
 * 1. 文件名校验与排序——`1-foo.sql` 被静默跳过 = 「以为升级了、库没动」；
 * 2. 基线判定——空卷/老客户库不重放，空库必须拒绝（否则把库改成半套结构）；
 * 3. 待应用与 checksum 对照——只增不改的检测面。
 *
 * runner 的锁/事务/备份属 IO 行为，用假 DB 端口验不到真实边界，因此这里只测纯函数；
 * 真实升级与失败回滚见版本说明的演练章节（需 docker 环境）。
 */
import { test } from 'node:test';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import {
  MIGRATION_FILE_PATTERN,
  checksumOf,
  parseMigrationFileName,
} from '../platform/adapters/local/migrate/migrate.files';
import {
  baselineRows,
  decideBootstrap,
  pendingMigrations,
  unknownAppliedVersions,
} from '../platform/adapters/local/migrate/migrate.plan';
import { checksumMismatches } from '../platform/adapters/local/migrate/migrate.runner';
import { resolveBackupDir, isMigrationBackupName } from '../platform/adapters/local/migrate/migrate.backup';
import type { MigrationFile } from '../platform/adapters/local/migrate/migrate.files';
import type { AppliedMigrationRow } from '../platform/adapters/local/migrate/migrate.runner';

function fileOf(version: string, slug: string, content = 'select 1;'): MigrationFile {
  return {
    version,
    slug,
    fileName: `${version}-${slug}.sql`,
    filePath: `/tmp/${version}-${slug}.sql`,
    content,
    checksum: checksumOf(content),
  };
}

test('迁移文件名：合法名解析出版本与 slug', () => {
  assert.equal(MIGRATION_FILE_PATTERN.test('001-add-note.sql'), true);
  assert.deepEqual(parseMigrationFileName('012-add-skill-card-note.sql'), {
    version: '012',
    slug: 'add-skill-card-note',
  });
});

test('迁移文件名：不合规一律返回 null（调用方据此抛错，不静默跳过）', () => {
  const invalid: string[] = [
    '1-add-note.sql', // 少补零
    '001_add_note.sql', // 下划线
    '001-Add-Note.sql', // 大写
    '001-.sql', // 空 slug
    'abc-add.sql',
    '001-add-note.txt', // 扩展名不对
  ];
  for (const name of invalid) {
    assert.equal(parseMigrationFileName(name), null, `${name} 应被判为不合规`);
  }
});

test('checksum：同内容稳定、异内容不同（只增不改的检测基础）', () => {
  assert.equal(checksumOf('select 1;'), checksumOf('select 1;'));
  assert.notEqual(checksumOf('select 1;'), checksumOf('select 1; '));
  assert.equal(checksumOf('select 1;').length, 64);
});

test('基线判定：空卷 initdb 建的库 → baseline（不重放任何 SQL）', () => {
  assert.equal(
    decideBootstrap({ businessTable: true, historyTable: false }),
    'baseline',
  );
});

test('基线判定：已有迁移记录 → apply', () => {
  assert.equal(
    decideBootstrap({ businessTable: true, historyTable: true }),
    'apply',
  );
});

test('基线判定：库结构都没建 → refuse（不能把空库改造成半套结构）', () => {
  assert.equal(
    decideBootstrap({ businessTable: false, historyTable: false }),
    'refuse-no-schema',
  );
});

test('基线判定：只有记录表没有业务表 → 仍走 apply（异常库交给人看，不臆测建库）', () => {
  assert.equal(
    decideBootstrap({ businessTable: false, historyTable: true }),
    'apply',
  );
});

test('待应用：只返回未应用的版本，且保持文件序', () => {
  const files: MigrationFile[] = [
    fileOf('001', 'a'),
    fileOf('002', 'b'),
    fileOf('003', 'c'),
  ];
  const pending: MigrationFile[] = pendingMigrations(files, ['001', '002']);
  assert.deepEqual(pending.map((file: MigrationFile) => file.version), ['003']);
});

test('待应用：中间层缺失也能补（不按 max(version) 一刀切）', () => {
  const files: MigrationFile[] = [
    fileOf('001', 'a'),
    fileOf('002', 'b'),
    fileOf('003', 'c'),
  ];
  const pending: MigrationFile[] = pendingMigrations(files, ['001', '003']);
  assert.deepEqual(pending.map((file: MigrationFile) => file.version), ['002']);
});

test('待应用：全部已应用时为空（此时不备份、不执行）', () => {
  const files: MigrationFile[] = [fileOf('001', 'a')];
  assert.equal(pendingMigrations(files, ['001']).length, 0);
});

test('基线行：duration_ms 由调用方写 0，checksum 取文件 hash', () => {
  const rows = baselineRows([fileOf('001', 'a', 'alter table t add column x int;')]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].version, '001');
  assert.equal(rows[0].checksum, checksumOf('alter table t add column x int;'));
});

test('目录里没有的已应用版本 → 被识别（历史文件不该删）', () => {
  const files: MigrationFile[] = [fileOf('001', 'a'), fileOf('002', 'b')];
  assert.deepEqual(unknownAppliedVersions(files, ['001', '002', '009']), ['009']);
  assert.deepEqual(unknownAppliedVersions(files, ['001']), []);
});

function appliedOf(version: string, checksum: string): AppliedMigrationRow {
  return {
    version,
    slug: 'x',
    checksum,
    appliedAt: '2026-12-10T00:00:00.000Z',
    durationMs: 12,
  };
}

test('checksum 对照：已发布文件被改过 → 报出该版本', () => {
  const files: MigrationFile[] = [fileOf('001', 'a', 'select 1;')];
  const applied: AppliedMigrationRow[] = [
    appliedOf('001', checksumOf('select 2;')),
  ];
  assert.deepEqual(checksumMismatches(files, applied), ['001']);
});

test('checksum 对照：一致则不报（常规路径不制造噪声）', () => {
  const files: MigrationFile[] = [fileOf('001', 'a', 'select 1;')];
  const applied: AppliedMigrationRow[] = [
    appliedOf('001', checksumOf('select 1;')),
  ];
  assert.deepEqual(checksumMismatches(files, applied), []);
});

test('备份目录：MIGRATE_BACKUP_DIR 优先，否则 config/backups', () => {
  const previous: string | undefined = process.env.MIGRATE_BACKUP_DIR;
  delete process.env.MIGRATE_BACKUP_DIR;
  assert.equal(resolveBackupDir('/app/config'), join('/app/config', 'backups'));
  process.env.MIGRATE_BACKUP_DIR = '/data/backups';
  assert.equal(resolveBackupDir('/app/config'), resolve('/data/backups'));
  if (previous === undefined) delete process.env.MIGRATE_BACKUP_DIR;
  else process.env.MIGRATE_BACKUP_DIR = previous;
});

test('备份文件识别：只认 pre-migrate-*.dump（不误删运维自己的 dump）', () => {
  assert.equal(isMigrationBackupName('pre-migrate-v1.67.0-20261210-050000.dump'), true);
  assert.equal(isMigrationBackupName('before-upgrade.dump'), false);
  assert.equal(isMigrationBackupName('pre-migrate-x.sql'), false);
});
