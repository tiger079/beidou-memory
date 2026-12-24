import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const dir = process.argv[2] ?? "dist/client/assets";
/*
 * 只统计“同一次构建”的产物：平台 devserver 会与构建产物共用 dist/client/assets，
 * 旧入口/旧 CSS 不会被清掉，直接累加会把上一版算进来（v1.83.0 实测 CSS 被算了两遍）。
 * 以最新入口 chunk 的 mtime 为锚点，向后取 5 分钟窗口。
 */
const BUILD_WINDOW_MS = 5 * 60 * 1000;
const newestEntryMtime = Math.max(
  ...fs
    .readdirSync(dir)
    .filter((f) => /^index-.*\.js$/u.test(f))
    .map((f) => fs.statSync(path.join(dir, f)).mtimeMs),
);
const files = fs
  .readdirSync(dir)
  .filter((f) => fs.statSync(path.join(dir, f)).mtimeMs >= newestEntryMtime - BUILD_WINDOW_MS);
const entries = files
  .filter((f) => /^index-.*\.js$/u.test(f))
  .sort((a, b) => fs.statSync(path.join(dir, b)).mtimeMs - fs.statSync(path.join(dir, a)).mtimeMs);
const entry = entries[0];
if (!entry) { console.error('no entry chunk'); process.exit(2); }

const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const gzip = (buf) => zlib.gzipSync(buf, { level: 9 }).length;

const seen = new Set();
const stack = [entry];
while (stack.length) {
  const f = stack.pop();
  if (seen.has(f)) continue;
  seen.add(f);
  const code = read(f);
  const re = /(?:from|import)\s*\(?\s*["']\.\/([^"']+\.js)["']/gu;
  let m;
  while ((m = re.exec(code))) {
    if (!seen.has(m[1])) stack.push(m[1]);
  }
}

const rows = [...seen].map((f) => {
  const buf = fs.readFileSync(path.join(dir, f));
  return { file: f, raw: buf.length, gzip: gzip(buf) };
}).sort((a, b) => b.gzip - a.gzip);

const css = files.filter((f) => /^index-.*\.css$/u.test(f)).map((f) => {
  const buf = fs.readFileSync(path.join(dir, f));
  return { file: f, raw: buf.length, gzip: gzip(buf) };
});
const allJs = files.filter((f) => f.endsWith('.js'));
const allRaw = allJs.reduce((s, f) => s + fs.statSync(path.join(dir, f)).size, 0);
const allGzip = allJs.reduce((s, f) => s + gzip(fs.readFileSync(path.join(dir, f))), 0);

const sum = (arr, k) => arr.reduce((s, r) => s + r[k], 0);
console.log(JSON.stringify({
  entry,
  firstScreenChunks: rows.length,
  firstScreenRawKB: +(sum(rows, 'raw') / 1024).toFixed(1),
  firstScreenGzipKB: +(sum(rows, 'gzip') / 1024).toFixed(1),
  cssGzipKB: +(sum(css, 'gzip') / 1024).toFixed(1),
  cssRawKB: +(sum(css, 'raw') / 1024).toFixed(1),
  allJsChunks: allJs.length,
  allJsRawKB: +(allRaw / 1024).toFixed(1),
  allJsGzipKB: +(allGzip / 1024).toFixed(1),
  top: rows.slice(0, 6).map((r) => `${r.file} ${(r.gzip / 1024).toFixed(1)}KB gz`),
}, null, 2));
