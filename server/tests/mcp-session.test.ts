/**
 * MCP 会话表单测：空闲回收、上限淘汰、主动结束。
 *
 * 用注入的 now 推进时间，不 sleep。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { McpSessionStore } from '@server/platform/adapters/local/mcp/mcp-session';
import type { McpScope } from '@server/platform/adapters/local/mcp/mcp-scope';

const SCOPE: McpScope = { mode: 'multi' };
const NOOP_HANDLE = async (): Promise<void> => undefined;

function addSession(
  store: McpSessionStore,
  id: string,
  now: number,
  closed: string[],
): void {
  store.add({
    id,
    scope: SCOPE,
    handleRequest: NOOP_HANDLE,
    close: async (): Promise<void> => {
      closed.push(id);
    },
    now,
  });
}

test('会话表：add/get/touch/size', () => {
  const store = new McpSessionStore();
  const closed: string[] = [];
  addSession(store, 's1', 1000, closed);
  assert.equal(store.size, 1);
  const session = store.get('s1');
  assert.ok(session !== null);
  assert.equal(session?.scope.mode, 'multi');
  store.touch('s1', 5000);
  assert.equal(store.get('s1')?.lastSeenAt, 5000);
  assert.equal(store.get('missing'), null);
});

test('会话表：空闲满 30 分钟（含等号）才回收，未满的保留', async () => {
  const store = new McpSessionStore(1000, 10);
  const closed: string[] = [];
  addSession(store, 'older', 10_000, closed);
  addSession(store, 'newer', 10_500, closed);

  // t=11000：older 恰好 1000ms（含等号）回收，newer 仅 500ms 保留
  assert.deepEqual(await store.sweep(11_000), ['older']);
  assert.deepEqual(closed, ['older']);
  assert.ok(store.get('older') === null);
  assert.ok(store.get('newer') !== null);

  // t=11500：newer 也满 1000ms
  assert.deepEqual(await store.sweep(11_500), ['newer']);
  assert.equal(store.size, 0);
});

test('会话表：touch 后续命，超过 idle 才回收', async () => {
  const store = new McpSessionStore(1000, 10);
  const closed: string[] = [];
  addSession(store, 's1', 0, closed);
  store.touch('s1', 950);
  assert.deepEqual(await store.sweep(1900), []);
  assert.deepEqual(await store.sweep(1950), ['s1']);
});

test('会话表：超过上限按最久未用淘汰，并关闭其 transport', async () => {
  const store = new McpSessionStore(60_000, 2);
  const closed: string[] = [];
  addSession(store, 'old', 1000, closed);
  addSession(store, 'mid', 2000, closed);
  store.touch('old', 3000);
  addSession(store, 'new', 4000, closed);

  assert.equal(store.size, 2);
  assert.deepEqual(closed, ['mid']);
  assert.ok(store.get('old') !== null);
  assert.ok(store.get('new') !== null);
});

test('会话表：remove 幂等且不抛（transport 已断时也算成功）', async () => {
  const store = new McpSessionStore();
  store.add({
    id: 's1',
    scope: SCOPE,
    handleRequest: NOOP_HANDLE,
    close: async (): Promise<void> => {
      throw new Error('already closed');
    },
  });
  assert.equal(await store.remove('s1'), true);
  assert.equal(store.size, 0);
  assert.equal(await store.remove('s1'), false);
});

test('会话表：closeAll 清空并逐个关闭', async () => {
  const store = new McpSessionStore();
  const closed: string[] = [];
  addSession(store, 'a', 1, closed);
  addSession(store, 'b', 2, closed);
  await store.closeAll();
  assert.equal(store.size, 0);
  assert.deepEqual(closed.sort(), ['a', 'b']);
});
