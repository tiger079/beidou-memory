import {
  isAgentChannel,
  type AgentChannel,
  type AgentStatus,
  type AgentType,
  type DocumentJobStatus,
} from '@shared/api.interface';

/** 通用序列化原语已下沉 server/common/utils/serialize，此处 re-export 兼容既有调用方 */
export { toIso, toIsoOrNull, toStrArr } from '@server/common/utils/serialize';

export const toAgentType = (value: string): AgentType =>
  value === 'partner' ||
  value === 'native' ||
  value === 'assistant' ||
  value === 'other'
    ? value
    : 'other';

export const toChannel = (value: string): AgentChannel =>
  isAgentChannel(value) ? value : 'B';

export const toAgentStatus = (value: string): AgentStatus =>
  value === 'pending' || value === 'active' || value === 'disabled'
    ? value
    : 'pending';

export const toJobStatus = (value: string): DocumentJobStatus =>
  value === 'pending' ||
  value === 'processing' ||
  value === 'completed' ||
  value === 'failed'
    ? value
    : 'pending';
