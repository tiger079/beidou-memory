#!/usr/bin/env node
/**
 * v3 导航冒烟：每条路由**单独起一个无头 Chrome**，抓正文长度 + console 错误。
 *
 * 单独进程是为了隔离：同一页连续 SPA 跳转时，上一条的懒加载/定时器会影响下一条，
 * 且 CDP 复用 target 在本环境出现过卡死。27 条全量建议分片并行：
 *   BANK_ID=… OFFSET=0 LIMIT=9 node scripts/check-v3-nav-smoke.mjs
 *
 * 退出码：0 全部通过 / 1 有失败 / 2 环境不可用。
 * 平台自身在开发态会报 `Error fetching published app info`（没有发布版本），
 * 属已知噪声，计入白名单，不算应用错误。
 */
import { spawn } from 'node:child_process';

const BASE =
  process.env.BASE_URL ?? 'http://127.0.0.1:8080';
const CHROME = process.env.CHROME_BIN ?? 'google-chrome';
const BANK_ID = process.env.BANK_ID ?? '';
const OFFSET = Number(process.env.OFFSET ?? 0);
const BASE_PATH = new URL(BASE).pathname.replace(/\/$/, '');
const LIMIT = Number(process.env.LIMIT ?? 100);
const PORT = Number(process.env.CDP_PORT ?? 9410 + OFFSET);
const EMPTY_BANK = process.env.EMPTY_BANK === '1';

const GLOBAL_ROUTES = [
  '/',
  '/agents',
  '/entities',
  '/operations',
  '/audit',
  '/governance',
  '/access',
  '/deploy',
  '/ops',
  '/settings',
  '/version-notes',
];
const BANK_VIEWS = [
  'home',
  'memories',
  'mental-models',
  'entities',
  'skills',
  'recall',
  'reflect',
  'consolidation',
  'contradictions',
  'entity-merge',
  'operations',
  'documents',
  'audit',
  'config',
  'profile',
  'danger',
];

const IGNORED = [/published app info/i, /getAppPublished/i];
const ignore = (text) => IGNORED.some((pattern) => pattern.test(text));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const probe = async (url) => {
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=/tmp/v3-smoke-${PORT}-${Date.now()}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  try {
    await sleep(2500);
    const targets = await (
      await fetch(`http://127.0.0.1:${PORT}/json`, {
        // Node 的全局 fetch 会读环境代理；本地端口必须直连
        dispatcher: undefined,
      })
    ).json();
    const page = targets.find((item) => item.type === 'page');
    if (!page) throw new Error('no page target');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    let seq = 0;
    const pending = new Map();
    const errors = [];
    const emptyBody = Buffer.from('[]').toString('base64');
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id && pending.has(message.id)) {
        pending.get(message.id)(message);
        pending.delete(message.id);
        return;
      }
      if (
        message.method === 'Runtime.consoleAPICalled' &&
        message.params.type === 'error'
      ) {
        const text = message.params.args
          .map((arg) => arg.value ?? arg.description ?? '')
          .join(' ')
          .slice(0, 200);
        if (!ignore(text)) errors.push(`console.error ${text}`);
      }
      if (message.method === 'Runtime.exceptionThrown') {
        const text = String(
          message.params.exceptionDetails?.exception?.description ??
            message.params.exceptionDetails?.text ??
            '',
        ).slice(0, 200);
        if (!ignore(text)) errors.push(`exception ${text}`);
      }
      if (
        message.method === 'Network.responseReceived' &&
        message.params.response.status >= 500
      ) {
        errors.push(
          `HTTP ${message.params.response.status} ${message.params.response.url}`,
        );
      }
    };
    await new Promise((resolve) => {
      ws.onopen = resolve;
    });
    const send = (method, params) =>
      new Promise((resolve) => {
        const id = ++seq;
        pending.set(id, resolve);
        ws.send(JSON.stringify({ id, method, params }));
      });
    await send('Runtime.enable', {});
    await send('Network.enable', {});
    if (EMPTY_BANK) {
      await send('Fetch.enable', {
        patterns: [
          {
            urlPattern: '*/api/memory/banks',
            requestStage: 'Request',
          },
        ],
      });
    }
    await send('Page.navigate', { url });
    await sleep(6000);
    const text = await send('Runtime.evaluate', {
      expression: `JSON.stringify({length: document.body.innerText.trim().length, path: location.pathname})`,
      returnByValue: true,
    });
    let length = 0;
    let pathname = '';
    try {
      const parsed = JSON.parse(text.result?.result?.value ?? '{}');
      length = Number(parsed.length ?? 0);
      pathname = String(parsed.path ?? '');
    } catch {
      length = 0;
    }
    ws.close();
    return { length, pathname, errors };
  } finally {
    chrome.kill();
  }
};

const main = async () => {
  const routes = [...GLOBAL_ROUTES];
  if (EMPTY_BANK) {
    routes.push('/start');
  } else if (BANK_ID) {
    for (const view of BANK_VIEWS) routes.push(`/banks/${BANK_ID}?view=${view}`);
  }
  const selected = routes.slice(OFFSET, OFFSET + LIMIT);
  const rows = [];
  for (const route of selected) {
    const result = await probe(`${BASE}${route}`);
    rows.push({ route, ...result });
    process.stderr.write(
      `[smoke] ${route} len=${result.length} path=${result.pathname} err=${result.errors.length}\n`,
    );
  }
  let failed = 0;
  console.log('route\ttext\tpath\tstatus');
  for (const row of rows) {
    const expectedPath =
      BASE_PATH + (row.route === '/' ? '/' : row.route.split('?')[0]);
    const redirected = row.pathname !== '' && row.pathname !== expectedPath;
    const ok =
      row.length > (EMPTY_BANK ? 120 : 200) &&
      row.errors.length === 0 &&
      !redirected;
    if (!ok) failed += 1;
    console.log(
      `${ok ? 'OK  ' : 'FAIL'}\t${row.route}\t${row.length}\t${row.pathname}${redirected ? ' (REDIRECT)' : ''}`,
    );
    for (const error of row.errors) console.log(`      ${error}`);
  }
  console.log(`共 ${rows.length} 路由（OFFSET=${OFFSET}），失败 ${failed}`);
  process.exit(failed > 0 ? 1 : 0);
};

main().catch((error) => {
  console.error('冒烟脚本不可用：', error?.message ?? error);
  process.exit(2);
});
