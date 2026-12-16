import { z } from 'zod';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import {
  AGENT_CHANNELS,
  type AgentChannel,
  type AgentStatus,
  type AgentType,
} from '@shared/api.interface';
import { Badge } from '@client/src/components/ui/badge';

export const AGENT_TYPE_LABEL_KEYS: Record<AgentType, string> = {
  partner: 'types.partner',
  native: 'types.native',
  assistant: 'types.assistant',
  other: 'types.other',
};

export const AGENT_TYPE_OPTIONS: { value: AgentType; labelKey: string }[] = [
  { value: 'partner', labelKey: AGENT_TYPE_LABEL_KEYS.partner },
  { value: 'native', labelKey: AGENT_TYPE_LABEL_KEYS.native },
  { value: 'assistant', labelKey: AGENT_TYPE_LABEL_KEYS.assistant },
  { value: 'other', labelKey: AGENT_TYPE_LABEL_KEYS.other },
];

export const AGENT_CHANNEL_LABEL_KEYS: Record<AgentChannel, string> = {
  A: 'channels.A',
  B: 'channels.B',
  C: 'channels.C',
  D: 'channels.D',
};

export const AGENT_CHANNEL_OPTIONS: {
  value: AgentChannel;
  labelKey: string;
  disabled?: boolean;
}[] = [
  { value: 'A', labelKey: 'channelOptions.A', disabled: true },
  { value: 'B', labelKey: 'channelOptions.B', disabled: true },
  { value: 'C', labelKey: 'channelOptions.C' },
  // 通道 D 只是「接入方式声明」，托管形态同样可选（/mcp 路由要求自部署形态，接入卡内有提示）
  { value: 'D', labelKey: 'channelOptions.D' },
];

/** 校验文案随语言切换重建 schema，避免切换语言后仍提示旧语种 */
export const createAgentFormSchema = (t: TFunction<'agents'>) =>
  z.object({
    agentName: z
      .string()
      .trim()
      .min(1, t('form.nameRequired'))
      .max(100, t('form.nameTooLong')),
    agentType: z.enum(['partner', 'native', 'assistant', 'other']),
    channel: z.enum(AGENT_CHANNELS),
    background: z.string().optional(),
  });

export type AgentFormData = z.infer<ReturnType<typeof createAgentFormSchema>>;

export const DEFAULT_FORM_VALUES: AgentFormData = {
  agentName: '',
  agentType: 'partner',
  channel: 'C',
  background: '',
};

export const AgentStatusBadge = ({ status }: { status: AgentStatus }) => {
  const { t } = useTranslation('agents');
  if (status === 'active') {
    return (
      <Badge variant="outline" className="border-transparent bg-success/15 text-success">
        {t('status.active')}
      </Badge>
    );
  }
  if (status === 'pending') {
    return (
      <Badge variant="outline" className="border-transparent bg-warning/15 text-warning">
        {t('status.pending')}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="border-transparent bg-muted/15 text-muted-foreground">
      {t('status.disabled')}
    </Badge>
  );
};
