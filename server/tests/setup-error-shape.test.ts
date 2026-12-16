import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeApiError,
  formatApiError,
} from '@shared/api-error-envelope';

/**
 * 错误体是全局异常过滤器产出的形状：
 * `{ error: { code: <状态码映射>, message, details: <原始响应 JSON 字符串> } }`。
 * 业务码（`fix_in_progress` / `confirm_required`）只在 details 里，
 * 页面必须能取到它 + jobId，否则运维只能看到 "CONFLICT"。
 */
function httpError(status: number, body: unknown): unknown {
  return { response: { status, data: body } };
}

test('409 错误：从 details 里取业务码与 jobId', () => {
  const raw = httpError(409, {
    error: {
      code: 'CONFLICT',
      message: '已有修复任务在跑：reindex-ann-invalid（jobId abc-123）',
      details: JSON.stringify({
        code: 'fix_in_progress',
        jobId: 'abc-123',
        runningAction: 'reindex-ann-invalid',
        message: '已有修复任务在跑：reindex-ann-invalid',
      }),
    },
  });
  const info = describeApiError(raw, '启动失败');
  assert.equal(info.status, 409);
  assert.equal(info.code, 'fix_in_progress');
  assert.equal(info.jobId, 'abc-123');
  assert.match(info.message, /已有修复任务在跑/u);
  assert.match(formatApiError(info, '启动失败'), /code=fix_in_progress/u);
  assert.match(formatApiError(info, '启动失败'), /jobId=abc-123/u);
});

test('400/401/403：details 是对象也认，缺 details 回退到 error.message', () => {
  const withObject = describeApiError(
    httpError(400, {
      error: {
        code: 'BAD_REQUEST',
        message: '需要确认',
        details: { code: 'confirm_required', message: '破坏性动作需 body confirm' },
      },
    }),
    '兜底',
  );
  assert.equal(withObject.code, 'confirm_required');
  assert.equal(withObject.jobId, null);

  const plain = describeApiError(
    httpError(403, { error: { code: 'FORBIDDEN', message: '未登录' } }),
    '兜底',
  );
  assert.equal(plain.code, 'FORBIDDEN');
  assert.equal(plain.message, '未登录');
});

test('无 response 的网络错误：给 UNKNOWN 与兜底文案，不抛异常', () => {
  const info = describeApiError(new Error('Network Error'), '无法连接');
  assert.equal(info.status, null);
  assert.equal(info.code, 'UNKNOWN');
  assert.equal(info.message, 'Network Error');
  assert.equal(describeApiError(null, '无法连接').message, '无法连接');
});

test('details 不是合法 JSON 时不崩，退回状态码别名', () => {
  const info = describeApiError(
    httpError(500, { error: { code: 'INTERNAL_ERROR', message: 'x', details: '<html>' } }),
    '兜底',
  );
  assert.equal(info.code, 'INTERNAL_ERROR');
  assert.equal(info.message, 'x');
});
