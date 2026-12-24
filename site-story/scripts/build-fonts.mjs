// 生成按页面实际用字裁剪的字体子集，替代整包 @fontsource / 原始 Fusion Pixel 切片。
// 用法：npm run fonts（predev / prebuild 会自动跑）
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcRoot = path.join(root, 'client', 'src');
const outDir = path.join(srcRoot, 'assets', 'fonts-subset');
const fusionDir = path.join(srcRoot, 'assets', 'fonts', 'fusion-pixel');
const fontsource = path.join(root, 'node_modules', '@fontsource');

const SCAN_EXT = new Set(['.ts', '.tsx', '.css']);
const SKIP_DIRS = new Set(['assets', 'fonts-subset', 'node_modules']);

const ASCII = Array.from({ length: 0x7e - 0x20 + 1 }, (_, i) => String.fromCodePoint(0x20 + i)).join('');
const EXTRA = '，。、；：？！“”‘’（）《》【】—…·～％＋－×÷→←↑↓✓✗★☆●○◆◇';

async function walk(dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      out.push(...(await walk(full)));
    } else if (SCAN_EXT.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

async function collectChars() {
  const files = await walk(srcRoot);
  const set = new Set([...ASCII, ...EXTRA]);
  for (const file of files) {
    const text = await fs.readFile(file, 'utf8');
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      if (cp > 0x7e) set.add(ch);
    }
  }
  return set;
}

function parseUnicodeRange(spec) {
  return spec
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const body = part.replace(/^U\+/i, '');
      const [a, b] = body.split('-');
      const start = parseInt(a, 16);
      const end = b ? parseInt(b, 16) : start;
      return [start, end];
    });
}

async function writeSubset(srcFile, outFile, text) {
  const buf = await fs.readFile(srcFile);
  const out = await subsetFont(buf, text, { targetFormat: 'woff2' });
  await fs.writeFile(outFile, out);
  return out.length;
}

async function main() {
  const chars = await collectChars();
  const allText = [...chars].join('');
  await fs.rm(outDir, { recursive: true, force: true });
  await fs.mkdir(outDir, { recursive: true });

  const css = [];
  const report = [];

  // 1) Baloo 2：只留 latin 子集（页面只用拉丁字符与数字），补齐 Latin-1 与常用排版符号
  const BALOO_TEXT = [
    ...ASCII,
    ...Array.from({ length: 0xff - 0xa0 + 1 }, (_, i) => String.fromCodePoint(0xa0 + i)),
    ...'–—‘’“”•…€™',
  ].join('');
  for (const weight of [500, 600, 700, 800]) {
    const src = path.join(fontsource, 'baloo-2', 'files', `baloo-2-latin-${weight}-normal.woff2`);
    const outName = `baloo-2-latin-${weight}.woff2`;
    const size = await writeSubset(src, path.join(outDir, outName), BALOO_TEXT);
    report.push([outName, size]);
    css.push(
      `@font-face {\n  font-family: 'Baloo 2';\n  font-style: normal;\n  font-weight: ${weight};\n  font-display: swap;\n  src: url('./${outName}') format('woff2');\n  unicode-range: U+20-7E, U+A0-FF, U+2010-2027, U+2030-203A, U+20AC, U+2122;\n}`,
    );
  }

  // 2) ZCOOL KuaiLe：中文装饰标题，按页面实际汉字裁剪
  {
    const src = path.join(fontsource, 'zcool-kuaile', 'files', 'zcool-kuaile-chinese-simplified-400-normal.woff2');
    const outName = 'zcool-kuaile-400.woff2';
    const text = [...chars].filter((ch) => ch.codePointAt(0) > 0x7e).join('');
    const size = await writeSubset(src, path.join(outDir, outName), text || ASCII);
    report.push([outName, size]);
    css.push(
      `@font-face {\n  font-family: 'ZCOOL KuaiLe';\n  font-style: normal;\n  font-weight: 400;\n  font-display: swap;\n  src: url('./${outName}') format('woff2');\n}`,
    );
  }

  // 3) Fusion Pixel：逐切片裁剪，只保留有命中字符的切片
  {
    const cssPath = path.join(fusionDir, 'Fusion-Pixel-12px-Proportional-Simplified-Chinese.css');
    const raw = await fs.readFile(cssPath, 'utf8');
    const blocks = raw.split('@font-face').slice(1);
    for (const block of blocks) {
      const fileMatch = block.match(/url\(([^)]+\.woff2)\)/);
      const rangeMatch = block.match(/unicode-range:\s*([^;]+);/);
      if (!fileMatch || !rangeMatch) continue;
      const fileName = fileMatch[1].trim();
      const ranges = parseUnicodeRange(rangeMatch[1]);
      const hit = [...chars].filter((ch) => {
        const cp = ch.codePointAt(0);
        return ranges.some(([a, b]) => cp >= a && cp <= b);
      });
      if (hit.length === 0) continue;
      const outName = fileName;
      const size = await writeSubset(path.join(fusionDir, fileName), path.join(outDir, outName), hit.join(''));
      report.push([outName, size]);
      css.push(
        `@font-face {\n  font-family: "Fusion Pixel 12px Proportional Simplified Chinese";\n  font-style: normal;\n  font-weight: 400;\n  font-display: swap;\n  src: local("Fusion Pixel 12px Prop zh_hans Regular"), local("Fusion-Pixel-12px-Prop-zh_hans-Regular"), url('./${outName}') format("woff2");\n  unicode-range: ${rangeMatch[1].trim()};\n}`,
      );
    }
  }

  await fs.writeFile(
    path.join(outDir, 'fonts-subset.css'),
    `/* 由 scripts/build-fonts.mjs 生成，请勿手改；改文案后跑 npm run fonts */\n${css.join('\n')}\n`,
    'utf8',
  );

  const total = report.reduce((sum, [, size]) => sum + size, 0);
  console.log(`字符集 ${chars.size} 个字符，输出 ${report.length} 个字体文件，共 ${Math.round(total / 1024)}KB`);
  for (const [name, size] of report) {
    console.log(`  ${name}  ${Math.round(size / 1024)}KB`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
