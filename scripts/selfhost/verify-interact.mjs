#!/usr/bin/env node
/**
 * 安装向导动效断言（v1.84.0）
 *
 * 背景：向导页 `/setup` 只在**自部署未初始化**实例上渲染（托管形态走体检页说明），
 * 所以本脚本必须对着真实实例跑，并且要用安装 token 解锁。
 *
 * 逐条断言：
 *   1. 标题逐字入场与副标题 reveal：`.bd-char` ≥ 3 且 `.bd-reveal` ≥ 1
 *   2. 步骤条进度可推进：点「下一步」后 `[data-testid="wizard-progress-fill"]` 宽度变大
 *   3. `data-motion=off` 停终态：`.bd-char` / `.bd-reveal` 的 `animation-name === 'none'` 且 `opacity === '1'`
 *
 * 用法：
 *   node scripts/selfhost/verify-interact.mjs --url http://127.0.0.1:18088 --token <安装token>
 *
 *   --url     实例根地址（带不带 `/app/<appId>` 前缀都行）
 *   --token   安装 token；也可用环境变量 SETUP_TOKEN / SETUP_URL_TOKEN
 *   --route   默认 `/setup`
 *   --shots   截图目录，默认 `tmp/verify-interact`；`--no-shots` 关闭
 *
 * 退出码：0 通过；1 断言失败；2 跳过（无 Chrome，或该实例不是未初始化的自部署形态）
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const args = process.argv.slice(2);
const argOf = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
};

const BASE_URL = (argOf('--url') ?? '').replace(/\/+$/u, '');
const TOKEN = argOf('--token') ?? process.env.SETUP_TOKEN ?? process.env.SETUP_URL_TOKEN ?? '';
const ROUTE = argOf('--route') ?? '/setup';
const SHOTS_DIR = args.includes('--no-shots')
  ? null
  : resolve(argOf('--shots') ?? 'tmp/verify-interact');

if (!BASE_URL) {
  console.error('缺少 --url（例：--url http://127.0.0.1:18088）');
  process.exit(1);
}
if (!TOKEN) {
  console.error('缺少 --token（或用环境变量 SETUP_TOKEN）');
  process.exit(1);
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ];
  return candidates.find((item) => item && existsSync(item)) ?? null;
}

class Cdp {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 0;
    this.pending = new Map();
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data));
      const waiter = this.pending.get(message.id);
      if (!waiter) return;
      this.pending.delete(message.id);
      if (message.error) waiter.reject(new Error(message.error.message));
      else waiter.resolve(message.result);
    };
  }

  static async connect(wsUrl) {
    const socket = new WebSocket(wsUrl);
    await new Promise((done, fail) => {
      socket.onopen = done;
      socket.onerror = () => fail(new Error('CDP WebSocket 连接失败'));
    });
    return new Cdp(socket);
  }

  send(method, params = {}) {
    const id = (this.nextId += 1);
    return new Promise((done, fail) => {
      this.pending.set(id, { resolve: done, reject: fail });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    this.socket.close();
  }
}

async function waitForDevtools(port, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) return;
    } catch {
      // chrome 还没监听
    }
    await sleep(200);
  }
  throw new Error('Chrome DevTools 20s 内未就绪');
}

async function pageSocketUrl(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`);
  const targets = await response.json();
  const page = targets.find((target) => target.type === 'page');
  if (!page || !page.webSocketDebuggerUrl) throw new Error('找不到 page target');
  return page.webSocketDebuggerUrl;
}

const evaluate = async (cdp, expression) => {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text ?? '页面求值抛异常');
  }
  return result.result.value;
};

const waitForSelector = async (cdp, selector, timeoutMs) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = await evaluate(
      cdp,
      `Boolean(document.querySelector(${JSON.stringify(selector)}))`,
    );
    if (found === true) return true;
    await sleep(250);
  }
  return false;
};

const countOf = (cdp, selector) =>
  evaluate(cdp, `document.querySelectorAll(${JSON.stringify(selector)}).length`);

const fillInput = (cdp, selector, value) =>
  evaluate(
    cdp,
    `(() => {
      const input = document.querySelector(${JSON.stringify(selector)});
      if (!input) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`,
  );

const clickByText = (cdp, text) =>
  evaluate(
    cdp,
    `(() => {
      const button = Array.from(document.querySelectorAll('button')).find((item) =>
        (item.textContent ?? '').includes(${JSON.stringify(text)}),
      );
      if (!button) return false;
      button.click();
      return true;
    })()`,
  );

const progressWidth = (cdp) =>
  evaluate(
    cdp,
    `(() => {
      const fill = document.querySelector('[data-testid="wizard-progress-fill"]');
      return fill ? fill.getBoundingClientRect().width : -1;
    })()`,
  );

const stylesOf = (cdp, selector) =>
  evaluate(
    cdp,
    `(() => {
      const node = document.querySelector(${JSON.stringify(selector)});
      if (!node) return null;
      const style = getComputedStyle(node);
      return {
        animationName: style.animationName,
        opacity: style.opacity,
        transform: style.transform,
      };
    })()`,
  );

const screenshot = async (cdp, file) => {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(file, Buffer.from(data, 'base64'));
  console.log(`  SHOT  ${file}`);
};

async function removeProfile(dir) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await rm(dir, { recursive: true, force: true });
      return;
    } catch {
      await sleep(200);
    }
  }
}

const failures = [];
const check = (ok, label) => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`);
  if (!ok) failures.push(label);
};

async function run(cdp) {
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');

  const entry = `${BASE_URL}${ROUTE}?t=${encodeURIComponent(TOKEN)}`;
  console.log(`安装向导动效断言：${entry.replace(TOKEN, '***')}`);

  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try { localStorage.removeItem('beidou-motion'); } catch (error) {}",
  });
  await cdp.send('Page.navigate', { url: entry });

  const unlocked = await waitForSelector(cdp, '.bd-char', 12000);
  if (!unlocked) {
    console.log(
      'SKIP  页面上没有向导标题：该实例不是「自部署 + 未初始化」形态（托管形态走体检页说明）',
    );
    return null;
  }
  await sleep(1200);

  console.log('  1) 逐字与 reveal');
  const chars = await countOf(cdp, '.bd-char');
  const reveals = await countOf(cdp, '.bd-reveal');
  check(chars >= 3, `.bd-char 数量 ${chars} ≥ 3`);
  check(reveals >= 1, `.bd-reveal 数量 ${reveals} ≥ 1`);
  if (SHOTS_DIR) {
    await mkdir(SHOTS_DIR, { recursive: true });
    await screenshot(cdp, join(SHOTS_DIR, '01-step1.png'));
  }

  console.log('  2) 步骤条进度推进');
  const before = await progressWidth(cdp);
  const filled = await fillInput(
    cdp,
    '[data-field-name="baseUrl"] input',
    'http://127.0.0.1:1/v1',
  );
  if (!filled) {
    check(false, '找不到 baseUrl 输入框');
    return failures;
  }
  await sleep(200);
  const clicked = await clickByText(cdp, '下一步');
  check(clicked, '点到「下一步」');
  if (SHOTS_DIR) {
    await sleep(110);
    await screenshot(cdp, join(SHOTS_DIR, '02-step-transition.png'));
  }
  await sleep(700);
  const after = await progressWidth(cdp);
  check(before >= 0 && after > before + 1, `进度宽度 ${before}px → ${after}px`);

  console.log('  3) data-motion=off 停终态');
  await evaluate(cdp, "localStorage.setItem('beidou-motion', 'off');");
  await cdp.send('Page.reload', {});
  await waitForSelector(cdp, '.bd-char', 12000);
  await sleep(900);
  const charStyle = await stylesOf(cdp, '.bd-char');
  const revealStyle = await stylesOf(cdp, '.bd-reveal');
  check(
    charStyle?.animationName === 'none',
    `.bd-char animation-name = ${String(charStyle?.animationName)}`,
  );
  check(charStyle?.opacity === '1', `.bd-char opacity = ${String(charStyle?.opacity)}`);
  check(
    revealStyle?.animationName === 'none',
    `.bd-reveal animation-name = ${String(revealStyle?.animationName)}`,
  );
  check(revealStyle?.opacity === '1', `.bd-reveal opacity = ${String(revealStyle?.opacity)}`);
  if (SHOTS_DIR) await screenshot(cdp, join(SHOTS_DIR, '03-motion-off.png'));

  await evaluate(cdp, "localStorage.removeItem('beidou-motion');");
  return failures;
}

async function main() {
  const chrome = findChrome();
  if (!chrome) {
    console.log('SKIP  未找到 Chrome（可用 CHROME_PATH 指定）');
    process.exit(2);
  }

  const port = 9600 + Math.floor(Math.random() * 300);
  const profileDir = join(tmpdir(), `beidou-verify-interact-${process.pid}`);
  const child = spawn(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-background-timer-throttling',
      '--hide-scrollbars',
      '--mute-audio',
      '--window-size=1280,900',
      `--user-data-dir=${profileDir}`,
      `--remote-debugging-port=${port}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  let cdp = null;
  try {
    await waitForDevtools(port);
    cdp = await Cdp.connect(await pageSocketUrl(port));
    const result = await run(cdp);
    if (result === null) {
      console.log('结论：SKIP（向导未渲染，无法断言）');
      process.exit(2);
    }
    if (result.length > 0) {
      console.log(`结论：FAIL（${result.length} 项）`);
      process.exit(1);
    }
    console.log('结论：PASS');
    process.exit(0);
  } finally {
    cdp?.close();
    child.kill('SIGKILL');
    await removeProfile(profileDir);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
