import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * DI 导出回归守卫（v1.64.2，来源是一次真实 P0）。
 *
 * 事故：`LocalMcpService` 注入了 `OpenApiAccessService`，而它只在 `MemoryModule`
 * 的 `providers` 里、**没进 exports** → 容器启动即
 * `Nest can't resolve dependencies … OpenApiAccessService at index [4]` → 整站起不来。
 * 因为 `MCP_ENABLED` 默认 true，这不是「新功能不可用」而是「所有自部署升级上来直接挂」。
 *
 * 这类错误的特征是：**provider 存在、代码能过 tsc、甚至在模块内自测都能跑**，
 * 只有真正起 Nest 容器才暴露；沙箱没有 docker，端到端门禁也未必每轮都跑。
 * 所以这里做结构断言（不启动容器、不连库）：**只有 exports 里的东西，
 * 别的模块才能注入**——把「值导入但未导出」在单测阶段就拦住。
 */

function repoRoot(): string {
  let dir: string = process.cwd();
  for (let i = 0; i < 8; i += 1) {
    if (existsSync(join(dir, 'server/modules/memory/memory.module.ts'))) return dir;
    const up: string = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  throw new Error('找不到仓库根（server/modules/memory/memory.module.ts）');
}

/** MemoryModule 的 exports 名单（真源：memory.module.ts 的 exports: [...]） */
function memoryExports(): Set<string> {
  const file: string = join(repoRoot(), 'server/modules/memory/memory.module.ts');
  const source: string = readFileSync(file, 'utf8');
  const start: number = source.indexOf('exports: [');
  assert.ok(start >= 0, 'memory.module.ts 未见 exports: [');
  const end: number = source.indexOf(']', start);
  assert.ok(end > start, 'memory.module.ts 的 exports: [ 未闭合');
  const names: string[] = source
    .slice(start + 'exports: ['.length, end)
    .split(',')
    .map((name: string) => name.trim())
    .filter((name: string) => name.length > 0);
  return new Set(names);
}

function walk(dir: string, acc: string[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    const full: string = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full, acc);
    } else if (full.endsWith('.ts')) {
      acc.push(full);
    }
  }
}

/** 从 memory 模块「值导入」的注入型符号（`import type` 不参与运行时注入，跳过） */
function memoryValueImports(source: string): string[] {
  const pattern =
    /import\s+(type\s+)?\{([^}]*)\}\s+from\s+'@server\/modules\/memory\/[^']+';/gsu;
  const names: string[] = [];
  for (const match of source.matchAll(pattern)) {
    const typeOnly: string | undefined = match[1];
    if (typeOnly !== undefined) continue;
    for (const raw of match[2].split(',')) {
      const name: string = raw.trim().split(/\s+as\s+/u)[0].trim();
      // 只关心可注入的服务：Module 类与端口 Token 不靠 exports 解析
      if (name.endsWith('Service')) names.push(name);
    }
  }
  return names;
}

test('自部署模块只能注入 MemoryModule 已导出的服务（漏导出 = 启动即崩）', () => {
  const exported: Set<string> = memoryExports();
  assert.ok(
    exported.has('OpenApiAccessService'),
    'OpenApiAccessService 必须从 MemoryModule 导出：LocalMcpService 注入它做 Key 校验，' +
      '只注册 provider 不导出会让容器启动即抛 ExceptionHandler',
  );

  const files: string[] = [];
  walk(join(repoRoot(), 'server/platform/adapters/local'), files);
  assert.ok(files.length > 0, '未扫到 self-host 模块文件');

  const missing: string[] = [];
  let scanned: number = 0;
  for (const file of files) {
    const source: string = readFileSync(file, 'utf8');
    for (const name of memoryValueImports(source)) {
      scanned += 1;
      if (!exported.has(name)) {
        missing.push(`${file.slice(repoRoot().length + 1)} → ${name}`);
      }
    }
  }
  assert.ok(scanned > 0, '未扫到自部署模块对 memory 服务的注入（断言失效）');
  assert.deepEqual(
    missing,
    [],
    `以下符号从 memory 模块值导入、但没进 MemoryModule.exports，Nest 会解析失败：\n${missing.join('\n')}`,
  );
});

test('LocalMcpModule 通过 imports 复用 MemoryModule，不重复 provide 业务服务', () => {
  const source: string = readFileSync(
    join(repoRoot(), 'server/platform/adapters/local/mcp/mcp.module.ts'),
    'utf8',
  );
  assert.match(source, /imports: \[MemoryModule\]/u);
  assert.match(source, /providers: \[LocalMcpService\]/u);
  assert.doesNotMatch(
    source,
    /providers: \[[^\]]*(BanksService|RecallService|RetainService|OpenApiAccessService)/u,
    '禁止在 LocalMcpModule 重复 provide：会产生第二个实例，各自的 agent 映射缓存会分裂',
  );
});
