#!/usr/bin/env node
/**
 * scripts/selfhost/check-legacy-residue.mjs — 旧平台残留门禁（v1.95.0）
 *
 * 背景：早期版本在托管平台沙箱里开发，源码里留下了旧平台专属的标识
 * （旧沙箱网关头、旧能力路径、旧静态资源外链等）。发布快照必须它们是 0 命中，
 * 否则客户机/外部读者会看到已失效的旧地址。
 *
 * 用法：node scripts/selfhost/check-legacy-residue.mjs [--root <dir>]
 *   --root 指定扫描根（默认当前目录；CI/发布流程应指向发布快照根）。
 * 退出码：0 通过（无非例外命中）；1 有命中。
 *
 * 例外：只有 `EXCEPTIONS` 里逐条写明理由的才放行——
 *   - SUDA_DATABASE_URL：历史兼容环境变量，客户机 .env 可能已写它，改名会破坏既有部署；
 *   - @lark-apaas：托管线构建别名，不是旧品牌残留。
 * 新增例外必须在这里写清原因，不允许「报 0 但实际有」。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const SELF = 'scripts/selfhost/check-legacy-residue.mjs';
const rootIdx = process.argv.indexOf('--root');
const ROOT = rootIdx > 0 && process.argv[rootIdx + 1]
  ? path.resolve(process.argv[rootIdx + 1])
  : process.cwd();

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'dist-local', '.next', 'coverage', 'tmp']);
const BINARY_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg', '.woff', '.woff2',
  '.ttf', '.otf', '.eot', '.pdf', '.zip', '.gz', '.tgz', '.onnx', '.wasm', '.mp4', '.gifv',
]);

const WORDS = [
  { name: 'larkgw', re: /larkgw/i },
  { name: 'feisuda', re: /feisuda/i },
  { name: 'app_17gbrhp6yta', re: /app_17gbrhp6yta/i },
  { name: 'suda', re: /suda/i },
];

/** 例外清单（逐条理由）：命中这些行不算残留 */
const EXCEPTIONS = [
  {
    id: 'SUDA_DATABASE_URL',
    match: (line) => /SUDA_DATABASE_URL/.test(line),
    reason: '历史兼容环境变量（客户机 .env 可能已写它，改名会破坏既有部署）',
  },
  {
    id: '@lark-apaas',
    match: (line) => /@lark-apaas/.test(line),
    reason: '托管线构建别名（vite alias），不是旧品牌残留',
  },
];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const abs = path.join(dir, name);
    const rel = path.relative(ROOT, abs).split(path.sep).join('/');
    if (rel === SELF) continue; // 本脚本自身含关键词（词表），不算残留
    let st;
    try {
      st = statSync(abs);
    } catch {
      continue;
    }
    if (st.isDirectory()) walk(abs, out);
    else if (st.isFile()) out.push(rel);
  }
  return out;
}

const files = walk(ROOT);
const hits = [];
let exceptionHits = 0;

for (const rel of files) {
  if (BINARY_EXT.has(path.extname(rel).toLowerCase())) continue;
  let text;
  try {
    const buf = readFileSync(path.join(ROOT, rel));
    if (buf.includes(0)) continue; // 二进制
    text = buf.toString('utf8');
  } catch {
    continue;
  }
  if (!/larkgw|feisuda|app_17gbrhp6yta|suda/i.test(text)) continue;
  const lines = text.split(/\r?\n/u);
  lines.forEach((line, idx) => {
    const hitWord = WORDS.find((w) => w.re.test(line));
    if (!hitWord) return;
    if (EXCEPTIONS.some((ex) => ex.match(line))) {
      exceptionHits += 1;
      return;
    }
    hits.push({ file: rel, line: idx + 1, word: hitWord.name, text: line.trim().slice(0, 160) });
  });
}

if (hits.length > 0) {
  console.error(`✗ 旧平台残留命中 ${hits.length} 处：`);
  for (const h of hits) console.error(`  - ${h.file}:${h.line} [${h.word}] ${h.text}`);
  console.error('\n规则：发布快照不得含旧平台标识（larkgw / feisuda / app_17gbrhp6yta / suda）。');
  console.error('例外只能是 check-legacy-residue.mjs 的 EXCEPTIONS 清单（逐条写理由）。');
  process.exit(1);
}

console.log(
  `✓ 旧平台残留检查通过：${files.length} 个文件 0 命中` +
    (exceptionHits > 0 ? `（例外命中 ${exceptionHits} 行：${EXCEPTIONS.map((e) => e.id).join(' / ')}）` : ''),
);
