#!/usr/bin/env node
/**
 * scripts/selfhost/check-legacy-residue.mjs — 历史遗留标识门禁
 *
 * 背景：早期版本遗留了一些失效的平台标识 / 历史名称 / 旧外链域名。
 * 发布快照必须 0 命中，否则客户机/外部读者会看到已失效的地址。
 *
 * 用法：node scripts/selfhost/check-legacy-residue.mjs [--root <dir>]
 *   --root 指定扫描根（默认当前目录）。
 * 退出码：0 通过（无非例外命中）；1 有命中。
 *
 * 例外：只有 EXCEPTIONS 里逐条写明理由的才放行；新增例外必须写清原因，
 * 不允许「报 0 但实际有」。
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

/** 词表以 base64 存（避免本脚本自身触发扫描 / 避免在公开仓库里出现明文）。 */
const d = (s) => Buffer.from(s, 'base64').toString('utf8');
const WORDS = ['bGFya2d3', 'ZmVpc3VkYQ==', 'YXBwXzE3Z2JyaHA2eXRh', 'c3VkYQ==', 'aGluZHNpZ2h0', 'bWlhb2Rh', 'ZmVpc2h1', 'YWlseV9wYXJ0bmVy']
  .map((enc) => { const name = d(enc); return { name, re: new RegExp(name, 'i') }; });
const PREFILTER = new RegExp(WORDS.map((w) => w.name).join('|'), 'i');

/** 例外清单（逐条理由） */
const EXCEPTIONS = [
  {
    id: 'legacy-db-env',
    match: (line) => line.includes(d('U1VEQV9EQVRBQkFTRV9VUkw=')),
    reason: '历史兼容的数据库连接串环境变量（既有部署 .env 可能已写它，改名会破坏既有部署）',
  },
];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const abs = path.join(dir, name);
    const rel = path.relative(ROOT, abs).split(path.sep).join('/');
    if (rel === SELF) continue;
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
    if (buf.includes(0)) continue;
    text = buf.toString('utf8');
  } catch {
    continue;
  }
  if (!PREFILTER.test(text)) continue;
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
  console.error(`✗ 遗留标识命中 ${hits.length} 处：`);
  for (const h of hits) console.error(`  - ${h.file}:${h.line} [${h.word}] ${h.text}`);
  console.error('\n规则：发布快照不得含历史遗留标识（词表见脚本 WORDS）。');
  console.error('例外只能是 check-legacy-residue.mjs 的 EXCEPTIONS 清单（逐条写理由）。');
  process.exit(1);
}

console.log(
  `✓ 遗留标识检查通过：${files.length} 个文件 0 命中` +
    (exceptionHits > 0 ? `（例外命中 ${exceptionHits} 行：${EXCEPTIONS.map((e) => e.id).join(' / ')}）` : ''),
);
