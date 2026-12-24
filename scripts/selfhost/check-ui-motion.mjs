#!/usr/bin/env node
/**
 * 动效开关对 canvas 的断言（v1.78.1 新增，v1.78.3 改为纯 Node harness）
 *
 * 背景：真实镜像里 `localStorage['beidou-motion']='off'` 且 `data-motion="off"` 时，
 * 星野 canvas 的连续帧仍在变（ResizeObserver 重建引擎时没带 disabled）。CSS 动效停了、
 * canvas 不停，只靠看页面看不出来，必须有自动化断言兜住。
 *
 * 两种模式：
 *   1) 默认 = 引擎 harness（**纯 Node，不需要 Chrome**）：桩 canvas + 记录型 2D context +
 *      可控 requestAnimationFrame，逐条验「disabled 不排帧 / 关闭后帧不变 / disabled 下
 *      resize 重建仍不启帧」。门禁（e2e-smoke 7b）跑的就是这一条。
 *   2) `--url <url>` = 真实页面（需要 Chrome）：注入 beidou-motion=off → 页面上所有 canvas
 *      连续两帧必须完全相同；切 on → 至少一个 canvas 两帧不同。
 *
 * 用法：
 *   node scripts/selfhost/check-ui-motion.mjs                # 纯 Node 引擎契约
 *   node scripts/selfhost/check-ui-motion.mjs --url <url>    # 真实页面（需 Chrome）
 *   CHROME_PATH=/path/to/chrome node scripts/selfhost/check-ui-motion.mjs --url <url>
 *
 * 退出码：0 通过；1 断言失败；2 跳过（--url 模式无 Chrome，或页面上没有 canvas）；
 *         3 环境无法加载引擎（既没有 Node ≥22.18 的类型剥离，也没有仓库内 typescript）
 *
 * 零第三方依赖：引擎按可用性分层加载（Node 原生类型剥离 → module.stripTypeScriptTypes
 * → 仓库内 typescript），CDP 走 node 内置 WebSocket。
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ENGINE_ENTRY = join(REPO_ROOT, 'client/src/components/app-backdrop-engine.ts');
const QUALITY_POLICY_ENTRY = join(REPO_ROOT, 'client/src/components/quality-policy.ts');

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const describeError = (error) => (error instanceof Error ? error.message : String(error));

/* ------------------------------------------------------------------ 引擎加载 */

async function loadEngineFactory() {
  const attempts = [];

  // 1) Node ≥22.18 默认开启类型剥离，可直接 import .ts
  if (process.features && process.features.typescript) {
    try {
      const mod = await import(pathToFileURL(ENGINE_ENTRY).href);
      if (typeof mod.createBackdropEngine === 'function') return mod.createBackdropEngine;
    } catch (error) {
      attempts.push(`import(.ts) → ${describeError(error)}`);
    }
  } else {
    attempts.push('import(.ts) → 当前 Node 未开启类型剥离');
  }

  // 2) node:module 的类型剥离 API（Node ≥22.13）
  try {
    const { stripTypeScriptTypes } = await import('node:module');
    if (typeof stripTypeScriptTypes === 'function') {
      const source = await readFile(ENGINE_ENTRY, 'utf8');
      const js = stripTypeScriptTypes(source, { mode: 'strip' });
      const mod = await import(
        `data:text/javascript;base64,${Buffer.from(js, 'utf8').toString('base64')}`
      );
      if (typeof mod.createBackdropEngine === 'function') return mod.createBackdropEngine;
    } else {
      attempts.push('stripTypeScriptTypes → 当前 Node 无此 API');
    }
  } catch (error) {
    attempts.push(`stripTypeScriptTypes → ${describeError(error)}`);
  }

  // 3) 仓库内 typescript（有 node_modules 即可）
  try {
    const typescript = await import('typescript');
    const source = await readFile(ENGINE_ENTRY, 'utf8');
    const js = typescript.transpileModule(source, {
      compilerOptions: {
        target: typescript.ScriptTarget.ES2020,
        module: typescript.ModuleKind.CommonJS,
      },
      fileName: 'app-backdrop-engine.ts',
    }).outputText;
    const shim = { exports: {} };
    new Function('exports', 'module', 'require', js)(shim.exports, shim, () => {
      throw new Error('引擎不应有运行时依赖');
    });
    if (typeof shim.exports.createBackdropEngine === 'function') {
      return shim.exports.createBackdropEngine;
    }
    attempts.push('typescript.transpileModule → 产物里没有 createBackdropEngine');
  } catch (error) {
    attempts.push(`typescript.transpileModule → ${describeError(error)}`);
  }

  const failure = new Error(attempts.join('；'));
  failure.code = 'ENGINE_UNAVAILABLE';
  throw failure;
}

/* ------------------------------------------------------------------ Node 桩环境 */

/**
 * 桩 canvas + 记录型 2D context + 可控 rAF。
 * 不提供 ResizeObserver / IntersectionObserver，故意让引擎走「window resize + onScreen=true」
 * 兜底路径——那正是 v1.78.0 出问题后需要长期盯的那条重建路径。
 */
function createStubRuntime({ width = 600, height = 300, dpr = 2 } = {}) {
  const pending = new Map();
  const windowListeners = new Map();
  const documentListeners = new Map();
  let nextRafId = 1;
  let clock = 1000;
  let paintCalls = 0;
  let ops = [];

  const round = (value) => Math.round(value * 1000) / 1000;
  const record = (...parts) => {
    ops.push(parts.join(':'));
  };

  const ctx = {
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    setTransform: () => record('st'),
    save: () => record('sv'),
    restore: () => record('rs'),
    translate: (x, y) => record('tr', round(x), round(y)),
    clearRect: () => {
      paintCalls += 1;
      ops = [];
      record('clr');
    },
    beginPath: () => record('bp'),
    moveTo: (x, y) => record('m', round(x), round(y)),
    lineTo: (x, y) => record('l', round(x), round(y)),
    arc: (x, y, r) => record('a', round(x), round(y), round(r)),
    fill: () => record('f', round(ctx.globalAlpha), ctx.fillStyle),
    stroke: () => record('s', round(ctx.globalAlpha), ctx.strokeStyle),
  };

  const canvas = {
    width: 0,
    height: 0,
    clientWidth: width,
    clientHeight: height,
    offsetWidth: width,
    offsetHeight: height,
    getContext: () => ctx,
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      right: canvas.clientWidth,
      bottom: canvas.clientHeight,
      width: canvas.clientWidth,
      height: canvas.clientHeight,
      x: 0,
      y: 0,
    }),
  };

  const bind = (store) => ({
    add: (type, handler) => {
      store.set(type, [...(store.get(type) ?? []), handler]);
    },
    remove: (type, handler) => {
      store.set(
        type,
        (store.get(type) ?? []).filter((item) => item !== handler),
      );
    },
    fire: (type, event = {}) => {
      for (const handler of store.get(type) ?? []) handler(event);
    },
  });
  const onWindow = bind(windowListeners);
  const onDocument = bind(documentListeners);

  globalThis.requestAnimationFrame = (callback) => {
    const id = nextRafId;
    nextRafId += 1;
    pending.set(id, callback);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    pending.delete(id);
  };
  globalThis.window = {
    devicePixelRatio: dpr,
    addEventListener: onWindow.add,
    removeEventListener: onWindow.remove,
  };
  globalThis.document = {
    hidden: false,
    addEventListener: onDocument.add,
    removeEventListener: onDocument.remove,
  };

  return {
    canvas,
    pending,
    onWindow,
    onDocument,
    paintCount: () => paintCalls,
    signature: () => ops.join('|'),
    pump: (frameCount = 1, dt = 16.67) => {
      for (let i = 0; i < frameCount; i += 1) {
        clock += dt;
        const due = [...pending.values()];
        pending.clear();
        for (const callback of due) callback(clock);
      }
    },
    setHidden: (hidden) => {
      globalThis.document.hidden = hidden;
    },
  };
}

/* ------------------------------------------------------------------ Node harness */

const HARNESS_OPTIONS = {
  stars: 110,
  drift: 0.05,
  links: true,
  linkCount: 12,
  network: true,
  tone: ['#f2d6a8', '#e8a33d'],
  parallax: true,
};

/* --------------------------------------------------- 画质策略（纯函数，零依赖） */

async function loadQualityPolicy() {
  const attempts = [];

  try {
    const mod = await import(pathToFileURL(QUALITY_POLICY_ENTRY).href);
    if (typeof mod.decideQuality === 'function') return mod;
  } catch (error) {
    attempts.push(`import(.ts) → ${describeError(error)}`);
  }

  try {
    const { stripTypeScriptTypes } = await import('node:module');
    if (typeof stripTypeScriptTypes === 'function') {
      const source = await readFile(QUALITY_POLICY_ENTRY, 'utf8');
      const js = stripTypeScriptTypes(source, { mode: 'strip' });
      const mod = await import(
        `data:text/javascript;base64,${Buffer.from(js, 'utf8').toString('base64')}`
      );
      if (typeof mod.decideQuality === 'function') return mod;
    } else {
      attempts.push('stripTypeScriptTypes → 当前 Node 无此 API');
    }
  } catch (error) {
    attempts.push(`stripTypeScriptTypes → ${describeError(error)}`);
  }

  try {
    const typescript = await import('typescript');
    const source = await readFile(QUALITY_POLICY_ENTRY, 'utf8');
    const js = typescript.transpileModule(source, {
      compilerOptions: {
        target: typescript.ScriptTarget.ES2020,
        module: typescript.ModuleKind.CommonJS,
      },
      fileName: 'quality-policy.ts',
    }).outputText;
    const shim = { exports: {} };
    new Function('exports', 'module', 'require', js)(shim.exports, shim, () => {
      throw new Error('画质策略不应有运行时依赖');
    });
    if (typeof shim.exports.decideQuality === 'function') return shim.exports;
    attempts.push('typescript.transpileModule → 产物里没有 decideQuality');
  } catch (error) {
    attempts.push(`typescript.transpileModule → ${describeError(error)}`);
  }

  const failure = new Error(attempts.join('；'));
  failure.code = 'ENGINE_UNAVAILABLE';
  throw failure;
}

async function runNodeHarness() {
  const createBackdropEngine = await loadEngineFactory();
  const runtime = createStubRuntime();
  const { canvas, pending } = runtime;
  const results = [];
  const check = (label, ok, detail = '') => {
    results.push({ label, ok, detail });
    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !detail ? '' : `（${detail}）`}`);
  };

  const engine = createBackdropEngine(canvas, { ...HARNESS_OPTIONS, disabled: true });
  if (!engine) throw new Error('引擎创建失败（桩 canvas 没拿到 2D context）');

  check('disabled 建引擎不排 rAF', pending.size === 0, `pending=${pending.size}`);
  check(
    '位图按 DPR 建好',
    canvas.width === 600 * 2 && canvas.height === 300 * 2,
    `${canvas.width}x${canvas.height}`,
  );
  check('创建时只画一帧静态画面', runtime.paintCount() === 1, `paints=${runtime.paintCount()}`);

  const bootSignature = runtime.signature();
  const bootPaints = runtime.paintCount();
  runtime.pump(5);
  check(
    '静止后泵 5 帧仍无新帧',
    runtime.paintCount() === bootPaints && runtime.signature() === bootSignature,
    `paints=${runtime.paintCount()}`,
  );

  engine.setDisabled(false);
  check('setDisabled(false) 立即排帧', pending.size === 1, `pending=${pending.size}`);  const beforeRunSignature = runtime.signature();
  runtime.pump(4);
  check(
    '开启后帧内容发生变化',
    runtime.paintCount() > bootPaints + 1 && runtime.signature() !== beforeRunSignature,
    `paints=${runtime.paintCount()}`,
  );

  // v1.94.4：经济档（低帧）只关连线，不得停帧——旧行为是低帧直接 setDisabled(true)
  engine.setEconomy(true);
  check('经济档不取消 rAF', pending.size === 1, `pending=${pending.size}`);
  const ecoPaints = runtime.paintCount();
  runtime.pump(3);
  check(
    '经济档仍逐帧重绘',
    runtime.paintCount() > ecoPaints,
    `paints=${runtime.paintCount()}`,
  );
  engine.setEconomy(false);

  engine.setDisabled(true);
  check('setDisabled(true) 取消 rAF', pending.size === 0, `pending=${pending.size}`);
  const offSignature = runtime.signature();
  const offPaints = runtime.paintCount();
  runtime.pump(5);
  check(
    '关闭后泵 5 帧仍静止',
    runtime.paintCount() === offPaints && runtime.signature() === offSignature,
    `paints=${runtime.paintCount()}`,
  );

  // 回归点：v1.78.0 的 bug 是尺寸变化重建引擎时丢了 disabled，重建后自行启帧
  canvas.clientWidth = 520;
  canvas.clientHeight = 260;
  runtime.onWindow.fire('resize');
  check('disabled 下 resize 重建不启帧', pending.size === 0, `pending=${pending.size}`);
  check(
    'resize 后位图重建',
    canvas.width === 520 * 2 && canvas.height === 260 * 2,
    `${canvas.width}x${canvas.height}`,
  );
  const resizePaints = runtime.paintCount();
  const resizeSignature = runtime.signature();
  runtime.pump(5);
  check(
    'resize 后仍静止',
    runtime.paintCount() === resizePaints && runtime.signature() === resizeSignature,
    `paints=${runtime.paintCount()}`,
  );

  runtime.setHidden(true);
  runtime.onDocument.fire('visibilitychange');
  runtime.setHidden(false);
  runtime.onDocument.fire('visibilitychange');
  check('disabled 下恢复可见不启帧', pending.size === 0, `pending=${pending.size}`);

  engine.destroy();
  const destroyedPaints = runtime.paintCount();
  runtime.onWindow.fire('resize');
  check(
    'destroy 后解绑监听',
    pending.size === 0 && runtime.paintCount() === destroyedPaints,
    `pending=${pending.size}`,
  );

  // 对照：没有这条就无法区分「断言太弱」与「引擎没动」
  const controlEngine = createBackdropEngine(canvas, { ...HARNESS_OPTIONS, disabled: false });
  if (!controlEngine) throw new Error('对照引擎创建失败');
  check('新引擎默认排帧', pending.size === 1, `pending=${pending.size}`);
  const controlSignature = runtime.signature();
  runtime.pump(4);
  check(
    '新引擎帧内容变化（断言有效性对照）',
    runtime.signature() !== controlSignature,
    `paints=${runtime.paintCount()}`,
  );
  controlEngine.destroy();

  // ---- 画质策略（v1.94.4：装饰层降质不停帧、可回升；内容层阈值不变）----
  const policy = await loadQualityPolicy();
  const decide = (layer, current, fps, streak = 0, coolingDown = false) =>
    policy.decideQuality(
      current,
      fps,
      policy.QUALITY_PROFILES[layer],
      streak,
      coolingDown,
    );

  const decor30 = decide('decoration', 'high', 30);
  check(
    '装饰层 30fps 只降经济档、不停帧',
    decor30.quality === 'low',
    `quality=${decor30.quality}`,
  );
  check(
    '装饰层 30fps 持续采样仍为 low',
    decide('decoration', 'low', 28).quality === 'low',
    'low 不应因慢而继续降为 static',
  );
  check(
    '装饰层首次极低帧先降 low',
    decide('decoration', 'high', 8, 0).quality === 'low',
    'staticStreak=2',
  );
  check(
    '装饰层连续两次 <10fps 才停帧',
    decide('decoration', 'low', 8, 1).quality === 'static',
    'staticStreak=2',
  );
  check(
    '装饰层帧率回升可回 high',
    decide('decoration', 'low', 60).quality === 'high',
    'recoverFps=55',
  );
  check(
    '装饰层从 static 回升逐级到 low',
    decide('decoration', 'static', 60).quality === 'low',
    '一次只升一档',
  );
  check(
    '装饰层滞回带（48fps）不抖动',
    decide('decoration', 'low', 48).quality === 'low',
    '45–55 为滞回带',
  );
  // v1.94.5：回升分级按「来的方向」——static→low 不得要求 55fps
  check(
    '装饰层 static 在 21fps 回升到 low（不死区）',
    decide('decoration', 'static', 21).quality === 'low',
    `quality=${decide('decoration', 'static', 21).quality}`,
  );
  check(
    '装饰层 static 在 12fps（<recoverFromStatic）仍 static',
    decide('decoration', 'static', 12).quality === 'static',
    'recoverFromStatic=15',
  );
  check(
    '装饰层 static 在 8fps 仍 static',
    decide('decoration', 'static', 8).quality === 'static',
    '真 <10fps 不能破',
  );
  // v1.94.6：21fps 却偶尔抖到 11fps 的机器不得在 low/static 间横跳
  check(
    '装饰层 11fps 抖动不触发停帧（死区）',
    decide('decoration', 'low', 11, 1).quality === 'low',
    'staticFps=10',
  );
  check(
    '回升冷却期内极低帧也只降 low',
    decide('decoration', 'low', 5, 1, true).quality === 'low',
    'staticCooldownMs=60000',
  );
  check(
    '冷却结束后真极低帧仍能停帧',
    decide('decoration', 'low', 5, 1, false).quality === 'static',
    '冷却只延后停帧、不取消',
  );
  check(
    '装饰层 low 在 54fps 不升 high（滞回）',
    decide('decoration', 'low', 54).quality === 'low',
    'recoverFromLow=55',
  );
  check(
    '内容层 static 在 25fps 回升到 low',
    decide('content', 'static', 25).quality === 'low',
    'recoverFromStatic=25',
  );
  check(
    '内容层 30fps 只降 low、不停帧',
    decide('content', 'high', 30).quality === 'low',
    `quality=${decide('content', 'high', 30).quality}`,
  );
  check(
    '内容层首次 <20fps 先降 low',
    decide('content', 'high', 15, 0).quality === 'low',
    'staticStreak=2',
  );
  check(
    '内容层连续两次 <20fps 才停帧',
    decide('content', 'low', 15, 1).quality === 'static',
    'staticStreak=2',
  );
  check(
    '内容层静止后也能回升',
    decide('content', 'static', 60).quality === 'low',
    'v1.94.3 之前 settled 一锤定音',
  );

  return results.filter((item) => !item.ok).map((item) => item.label);
}

/* ------------------------------------------------------------------ --url 模式 */

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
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
      // chrome 还没监听，继续等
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

async function evaluate(cdp, expression, awaitPromise = true) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text ?? '页面求值抛异常');
  }
  return result.result.value;
}

const SAMPLE_EXPR = `(async () => {
  const canvases = Array.from(document.querySelectorAll('canvas'));
  const frames = [];
  for (const canvas of canvases) {
    const first = canvas.toDataURL();
    await new Promise((done) => setTimeout(done, 240));
    const second = canvas.toDataURL();
    frames.push({ width: canvas.width, height: canvas.height, isStatic: first === second });
  }
  return {
    motion: document.documentElement.getAttribute('data-motion'),
    canvases: frames,
  };
})()`;

async function runUrlMode(cdp, url) {
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');

  const injected = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try { localStorage.setItem('beidou-motion', 'off'); } catch (error) {}",
  });
  await cdp.send('Page.navigate', { url });
  await sleep(2000);
  const offSample = await evaluate(cdp, SAMPLE_EXPR);

  if (offSample.canvases.length === 0) {
    console.log(`  SKIP  ${url} 上没有 canvas，无法断言`);
    return null;
  }

  await cdp.send('Page.removeScriptToEvaluateOnNewDocument', {
    identifier: injected.identifier,
  });
  await evaluate(cdp, "localStorage.setItem('beidou-motion', 'on');", false);
  await cdp.send('Page.reload', {});
  await sleep(2000);
  const onSample = await evaluate(cdp, SAMPLE_EXPR);

  const failures = [];
  console.log(
    `  motion=off（data-motion=${offSample.motion}）canvas ${offSample.canvases.length} 个`,
  );
  for (const frame of offSample.canvases) {
    const label = `off ${frame.width}x${frame.height} 逐帧静止`;
    const ok = frame.isStatic === true;
    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`);
    if (!ok) failures.push(label);
  }
  const moving = onSample.canvases.filter((frame) => frame.isStatic === false);
  const onOk = moving.length > 0;
  console.log(
    `  ${onOk ? 'PASS' : 'FAIL'}  motion=on（data-motion=${onSample.motion}）至少一个 canvas 在动（${moving.length}/${onSample.canvases.length}）`,
  );
  if (!onOk) failures.push('motion=on 时 canvas 未动（断言自身有效性对照）');
  return failures;
}

async function removeProfile(dir) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await rm(dir, { recursive: true, force: true });
      return;
    } catch {
      // Chrome 退出瞬间还会握一会儿 profile 文件，重试即可
      await sleep(200);
    }
  }
}

async function runUrlModeWithChrome(url) {
  const chrome = findChrome();
  if (!chrome) {
    console.log('SKIP  未找到 Chrome（可用 CHROME_PATH 指定），--url 模式跳过');
    return null;
  }

  const port = 9300 + Math.floor(Math.random() * 500);
  const profileDir = join(tmpdir(), `beidou-ui-motion-${process.pid}`);
  const child = spawn(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      '--mute-audio',
      '--window-size=1200,800',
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
    console.log(`动效断言（真实页面）：${url}`);
    return await runUrlMode(cdp, url);
  } finally {
    cdp?.close();
    child.kill('SIGKILL');
    await removeProfile(profileDir);
  }
}

/* ------------------------------------------------------------------ 入口 */

async function main() {
  const args = process.argv.slice(2);
  const urlIndex = args.indexOf('--url');
  const targetUrl = urlIndex >= 0 ? args[urlIndex + 1] : null;
  if (urlIndex >= 0 && !targetUrl) {
    console.error('--url 缺少参数');
    process.exit(1);
  }

  if (targetUrl) {
    const failures = await runUrlModeWithChrome(targetUrl);
    if (failures === null) process.exit(2);
    if (failures.length > 0) {
      console.log(`结论：FAIL（${failures.length} 项）`);
      process.exit(1);
    }
    console.log('结论：PASS');
    process.exit(0);
  }

  console.log('动效断言（引擎 harness，纯 Node）');
  let failures;
  try {
    failures = await runNodeHarness();
  } catch (error) {
    if (error && error.code === 'ENGINE_UNAVAILABLE') {
      console.log(`ENV  无法加载引擎：${describeError(error)}`);
      console.log('  需要 Node ≥22.18（自带类型剥离）或在仓库根执行（有 typescript）');
      process.exit(3);
    }
    console.log(`FAIL  ${describeError(error)}`);
    process.exit(1);
  }
  if (failures.length > 0) {
    console.log(`结论：FAIL（${failures.length} 项）`);
    process.exit(1);
  }
  console.log('结论：PASS');
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
