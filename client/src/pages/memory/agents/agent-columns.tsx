import { Trash2 } from 'lucide-react';
import type { TFunction } from 'i18next';
import type { TableColumnsType } from '@client/src/platform/table';
import type { AgentChannel, AgentRecord, AgentStatus, AgentType } from '@shared/api.interface';
import { formatDateTimeFull } from '@client/src/utils/format';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import {
  AGENT_CHANNEL_LABEL_KEYS,
  AGENT_TYPE_LABEL_KEYS,
  AgentStatusBadge,
} from './agent-constants';

export interface AgentColumnActions {
  t: TFunction<'agents'>;
  togglingId: string | null;
  onOpenAccessCard: (record: AgentRecord) => void;
  onToggleStatus: (record: AgentRecord) => void;
  onDelete: (record: AgentRecord) => void;
}

export const buildAgentColumns = (
  actions: AgentColumnActions
): TableColumnsType<AgentRecord> => [
  {
    title: actions.t('columns.agentName'),
    dataIndex: 'agentName',
    key: 'agentName',
    render: (agentName: string) => <span className="font-medium">{agentName}</span>,
  },
  {
    title: actions.t('columns.type'),
    dataIndex: 'agentType',
    key: 'agentType',
    width: 150,
    render: (agentType: AgentType) => (
      <Badge variant="secondary" className="font-mono text-xs font-semibold">
        {actions.t(AGENT_TYPE_LABEL_KEYS[agentType])}
      </Badge>
    ),
  },
  {
    title: actions.t('columns.bank'),
    dataIndex: 'bankId',
    key: 'bankId',
    width: 130,
    render: (bankId: string) => (
      <span className="font-mono text-xs" title={bankId}>{bankId.slice(0, 8)}</span>
    ),
  },
  {
    title: actions.t('columns.channel'),
    dataIndex: 'channel',
    key: 'channel',
    width: 160,
    render: (channel: AgentChannel) => (
      <Badge variant="secondary" className="font-mono text-xs font-semibold">
        {channel} · {actions.t(AGENT_CHANNEL_LABEL_KEYS[channel])}
      </Badge>
    ),
  },
  {
    title: actions.t('columns.status'),
    dataIndex: 'status',
    key: 'status',
    width: 110,
    render: (status: AgentStatus) => <AgentStatusBadge status={status} />,
  },
  {
    title: actions.t('columns.onboardedAt'),
    dataIndex: 'onboardedAt',
    key: 'onboardedAt',
    width: 170,
    render: (onboardedAt: string) => (
      <span className="font-mono text-xs">{formatDateTimeFull(onboardedAt)}</span>
    ),
  },
  {
    title: actions.t('columns.actions'),
    key: 'action',
    fixed: 'right',
    width: 240,
    render: (_value: unknown, record: AgentRecord) => (
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => actions.onOpenAccessCard(record)}
        >
          {actions.t('columns.accessCard')}
        </Button>
        {record.status === 'active' ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={actions.togglingId === record.id}
            onClick={() => actions.onToggleStatus(record)}
          >
            {actions.t('columns.disable')}
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            disabled={actions.togglingId === record.id}
            onClick={() => actions.onToggleStatus(record)}
          >
            {actions.t('columns.activate')}
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="text-destructive hover:text-destructive"
          disabled={record.status !== 'disabled'}
          aria-label={actions.t('columns.delete')}
          title={
            record.status !== 'disabled'
              ? actions.t('columns.deleteBlocked')
              : actions.t('columns.deleteHint')
          }
          onClick={() => actions.onDelete(record)}
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    ),
  },
];
