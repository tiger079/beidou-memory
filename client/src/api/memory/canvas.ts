import { axiosForBackend } from '@client/src/platform/http';
import { assertNotForbidden } from './http-guard';
import type {
  CanvasHistoryResult,
  CanvasPatchReq,
  CanvasPatchResult,
  CanvasRollbackReq,
  CanvasRollbackResult,
  CanvasView,
  LedgerHistoryResult,
  LedgerListResult,
  LedgerPatchReq,
  LedgerPatchResult,
  LedgerRollbackReq,
  LedgerRollbackResult,
  LedgerView,
} from '@shared/api.interface';

export async function getCanvas(bankId: string): Promise<CanvasView> {
  const res = await axiosForBackend.get('/api/memory/canvas', {
    params: { bankId },
    timeout: 30000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function patchCanvas(
  req: CanvasPatchReq,
): Promise<CanvasPatchResult> {
  const res = await axiosForBackend.post('/api/memory/canvas/patch', req, {
    timeout: 30000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function rollbackCanvas(
  req: CanvasRollbackReq,
): Promise<CanvasRollbackResult> {
  const res = await axiosForBackend.post('/api/memory/canvas/rollback', req, {
    timeout: 30000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function listCanvasHistory(
  bankId: string,
  limit = 50,
): Promise<CanvasHistoryResult> {
  const res = await axiosForBackend.get('/api/memory/canvas/history', {
    params: { bankId, limit },
    timeout: 30000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function listLedgers(bankId: string): Promise<LedgerListResult> {
  const res = await axiosForBackend.get('/api/memory/ledgers', {
    params: { bankId },
    timeout: 30000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function getLedger(
  bankId: string,
  windowKey?: string,
): Promise<LedgerView> {
  const res = await axiosForBackend.get('/api/memory/ledger', {
    params: { bankId, windowKey },
    timeout: 30000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function patchLedger(
  req: LedgerPatchReq,
): Promise<LedgerPatchResult> {
  const res = await axiosForBackend.post('/api/memory/ledger', req, {
    timeout: 30000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function rollbackLedger(
  req: LedgerRollbackReq,
): Promise<LedgerRollbackResult> {
  const res = await axiosForBackend.post('/api/memory/ledger/rollback', req, {
    timeout: 30000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function listLedgerHistory(
  bankId: string,
  windowKey?: string,
  limit = 50,
): Promise<LedgerHistoryResult> {
  const res = await axiosForBackend.get('/api/memory/ledger/history', {
    params: { bankId, windowKey, limit },
    timeout: 30000,
  });
  assertNotForbidden(res);
  return res.data;
}
