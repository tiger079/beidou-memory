import { axiosForBackend } from '@client/src/platform/http';
import { assertNotForbidden } from './http-guard';
import type { AccessCard, AgentRecord, AgentStatus, AgentChannel, CreateAgentReq } from '@shared/api.interface';

export async function listAgents(): Promise<AgentRecord[]> {
  const res = await axiosForBackend({ url: '/api/memory/agents', method: 'GET' });
  assertNotForbidden(res);
  return res.data;
}

export async function createAgent(req: CreateAgentReq): Promise<AgentRecord> {
  const res = await axiosForBackend({ url: '/api/memory/agents', method: 'POST', data: req });
  assertNotForbidden(res, '当前账号无权注册智能体（403）');
  return res.data;
}

export async function updateAgentChannel(id: string, channel: AgentChannel): Promise<AgentRecord> {
  const res = await axiosForBackend({ url: `/api/memory/agents/${id}`, method: 'PATCH', data: { channel } });
  assertNotForbidden(res, '当前账号无权修改接入通道（403）');
  return res.data;
}

export async function updateAgentStatus(id: string, status: AgentStatus): Promise<AgentRecord> {
  const res = await axiosForBackend({ url: `/api/memory/agents/${id}`, method: 'PATCH', data: { status } });
  assertNotForbidden(res, '当前账号无权变更智能体状态（403）');
  return res.data;
}

export async function updateAgentApiKeyRef(id: string, apiKeyRef: string): Promise<AgentRecord> {
  const res = await axiosForBackend({ url: `/api/memory/agents/${id}`, method: 'PATCH', data: { apiKeyRef } });
  assertNotForbidden(res, '当前账号无权登记 Key 标识（403）');
  return res.data;
}

export async function getAccessCard(id: string): Promise<AccessCard> {
  const res = await axiosForBackend({ url: `/api/memory/agents/${id}/access-card`, method: 'GET' });
  assertNotForbidden(res);
  return res.data;
}

export async function deleteAgent(id: string): Promise<{ id: string }> {
  const res = await axiosForBackend({ url: `/api/memory/agents/${id}`, method: 'DELETE' });
  assertNotForbidden(res, '当前账号无权删除智能体（403）');
  return res.data;
}
