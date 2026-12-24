import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { AddressInfo } from 'node:net';
import {
  chatProbe,
  embeddingProbe,
  resetModelProbeCache,
} from '@server/platform/adapters/local/setup/checks/setup-model-probe';
import { collectModelConnectivity } from '@server/platform/adapters/local/setup/checks/setup-model.check';
import {
  getOpenAiCompatChatConfig,
  getOpenAiCompatEmbeddingConfig,
} from '@server/modules/ai-providers/openai-compat.config';

/**
 * 模型连通组的端到端验证（v1.57.7）。
 *
 * 用本地假网关复刻客户在用的那种 OpenAI 兼容网关：
 * - `GET /models` → 405（**不实现模型列表**，这正是第 2 轮误报的来源）
 * - `POST /chat/completions` → 200 + choices
 * - `POST /embeddings` → 200 + 4096 维向量
 *
 * 钉住三件事：405 只算 info；连通性靠真实调用；5 分钟缓存不重复打（并发也是单飞）。
 */

const EMBED_DIMS = 4096;

interface FakeGateway {
  server: Server;
  baseUrl: string;
  hits: Record<string, number>;
  close: () => Promise<void>;
}

async function startFakeGateway(): Promise<FakeGateway> {
  const hits: Record<string, number> = {
    '/models': 0,
    '/chat/completions': 0,
    '/embeddings': 0,
  };
  const server = createServer((req, res): void => {
    const path: string = (req.url ?? '').split('?')[0];
    hits[path] = (hits[path] ?? 0) + 1;
    const send = (status: number, body: unknown): void => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (path === '/models') {
      send(405, { error: 'method not allowed' });
      return;
    }
    if (path === '/chat/completions') {
      send(200, { choices: [{ message: { role: 'assistant', content: 'p' } }] });
      return;
    }
    if (path === '/embeddings') {
      send(200, {
        data: [{ embedding: new Array<number>(EMBED_DIMS).fill(0.01) }],
      });
      return;
    }
    send(404, { error: 'not found' });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
    hits,
    close: (): Promise<void> =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

function withEnv(values: Record<string, string>): () => void {
  const saved: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(values)) {
    saved[key] = process.env[key];
    process.env[key] = value;
  }
  return () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

test('/models 返 405 时：组内是 info 而非告警，连通性由真实调用判定', async () => {
  const gateway = await startFakeGateway();
  const restore = withEnv({
    LLM_BASE_URL: gateway.baseUrl,
    LLM_API_KEY: 'test-key',
    LLM_CHAT_MODEL: 'test-chat',
    LLM_EMBED_MODEL: 'test-embed',
    LLM_EMBED_DIMS: String(EMBED_DIMS),
  });
  resetModelProbeCache();
  try {
    const group = await collectModelConnectivity();
    assert.equal(group.status, 'ok');
    const codes: string[] = group.findings.map((item) => item.code);
    assert.ok(codes.includes('llm-models-unsupported'), codes.join(','));
    assert.ok(codes.includes('llm-chat-ok'), codes.join(','));
    assert.ok(codes.includes('llm-embed-ok'), codes.join(','));
    assert.equal(
      group.findings.some((item) => item.severity !== 'info'),
      false,
      '三种探测都成功时不该有任何告警',
    );
    assert.equal(gateway.hits['/chat/completions'], 1);
    assert.equal(gateway.hits['/embeddings'], 1);

    // 第二次体检：命中 5 分钟缓存，不再打模型（体检页反复刷新不烧额度）
    await collectModelConnectivity();
    assert.equal(gateway.hits['/chat/completions'], 1);
    assert.equal(gateway.hits['/embeddings'], 1);
    assert.equal(gateway.hits['/models'], 1);
  } finally {
    restore();
    resetModelProbeCache();
    await gateway.close();
  }
});

test('并发调用嵌入探测只发一次请求（单飞）', async () => {
  const gateway = await startFakeGateway();
  const restore = withEnv({
    LLM_BASE_URL: gateway.baseUrl,
    LLM_API_KEY: '',
    LLM_CHAT_MODEL: 'test-chat',
    LLM_EMBED_MODEL: 'test-embed',
    LLM_EMBED_DIMS: String(EMBED_DIMS),
  });
  resetModelProbeCache();
  try {
    const probes = await Promise.all([
      embeddingProbe(),
      embeddingProbe(),
      embeddingProbe(),
      chatProbe(),
      chatProbe(),
    ]);
    const embed = probes[0];
    assert.equal(embed.ok, true);
    assert.equal(embed.dims, EMBED_DIMS);
    assert.equal(embed.expectedDims, EMBED_DIMS);
    assert.equal(gateway.hits['/embeddings'], 1);
    assert.equal(gateway.hits['/chat/completions'], 1);
  } finally {
    restore();
    resetModelProbeCache();
    await gateway.close();
  }
});

test('嵌入 provider 优先使用 LLM_EMBED_*，未设置时回落到对话服务', () => {
  const restore = withEnv({
    LLM_BASE_URL: 'http://chat.internal/v1',
    LLM_API_KEY: 'chat-key',
    LLM_CHAT_MODEL: 'chat-model',
    LLM_EMBED_MODEL: 'embed-model',
  });
  try {
    delete process.env.LLM_EMBED_BASE_URL;
    delete process.env.LLM_EMBED_API_KEY;
    assert.equal(getOpenAiCompatEmbeddingConfig().baseUrl, 'http://chat.internal/v1');
    assert.equal(getOpenAiCompatEmbeddingConfig().apiKey, 'chat-key');

    process.env.LLM_EMBED_BASE_URL = 'http://embed.internal/v1/';
    process.env.LLM_EMBED_API_KEY = 'embed-key';
    const split = getOpenAiCompatEmbeddingConfig();
    assert.equal(split.baseUrl, 'http://embed.internal/v1');
    assert.equal(split.apiKey, 'embed-key');

    process.env.LLM_API_KEY = '';
    process.env.LLM_EMBED_API_KEY = '';
    assert.equal(getOpenAiCompatChatConfig().apiKey, '');
    assert.equal(getOpenAiCompatEmbeddingConfig().apiKey, '');
  } finally {
    delete process.env.LLM_EMBED_BASE_URL;
    delete process.env.LLM_EMBED_API_KEY;
    restore();
  }
});

test('模型输出维度与配置不符：探测本身成功，但维度要能读出差异', async () => {
  const gateway = await startFakeGateway();
  const restore = withEnv({
    LLM_BASE_URL: gateway.baseUrl,
    LLM_API_KEY: '',
    LLM_EMBED_MODEL: 'test-embed',
    LLM_EMBED_DIMS: '1024',
  });
  resetModelProbeCache();
  try {
    const probe = await embeddingProbe();
    assert.equal(probe.ok, true);
    assert.equal(probe.dims, EMBED_DIMS);
    assert.equal(probe.expectedDims, 1024);

    const group = await collectModelConnectivity();
    const dimsNote = group.findings.find(
      (item) => item.code === 'llm-embed-dims-note',
    );
    assert.ok(dimsNote !== undefined, '维度差异要在本组透明说明');
    assert.equal(dimsNote.severity, 'info', '红牌记在「向量列契约」组，本组不重复报红');
    assert.match(dimsNote.message, /向量列契约/u);
  } finally {
    restore();
    resetModelProbeCache();
    await gateway.close();
  }
});
