import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Wand2 } from 'lucide-react';
import type { AgentRecord } from '@shared/api.interface';
import { buildAgentConnectPrompt } from '@shared/agent-connect-prompt';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { resolveAppUrl } from '@client/src/platform/resolve-app-url';

interface AgentConnectPromptCardProps {
  agents: AgentRecord[];
  bankNames: Map<string, string>;
  onCopy: (text: string, successMessage: string) => void;
}

/**
 * 「复制给 AI Agent 的接入提示词」（v1.94.7）。
 *
 * 与接入卡并列：接入卡是给人读的长文，这块是**给另一个 AI 助手读的一句话指令**。
 * 提示词里只有端点与 ID，**绝不含凭证明文**（构造器根本不接收 key）。
 */
const AgentConnectPromptCard = ({
  agents,
  bankNames,
  onCopy,
}: AgentConnectPromptCardProps) => {
  const { t } = useTranslation('access');
  const [selectedId, setSelectedId] = useState<string>('');
  const currentId: string = selectedId || agents[0]?.id || '';
  const current: AgentRecord | undefined = agents.find(
    (agent: AgentRecord) => agent.id === currentId
  );

  const prompt: string = useMemo<string>(() => {
    if (!current) return '';
    return buildAgentConnectPrompt({
      baseUrl: resolveAppUrl('/'),
      agentId: current.id,
      agentName: current.agentName,
      bankId: current.bankId,
      bankName: bankNames.get(current.bankId) ?? current.bankId,
    });
  }, [current, bankNames]);

  if (!current) return null;

  return (
    <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-foreground">{t('prompt.title')}</h2>
            <Badge variant="outline" className="border-border text-muted-foreground">
              {t('prompt.badge')}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {t('prompt.descriptionPrefix')}
            <span className="text-foreground">{t('prompt.descriptionHighlight')}</span>
            {t('prompt.descriptionSuffix')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={currentId}
            onValueChange={(value: string) => {
              setSelectedId(value);
            }}
          >
            <SelectTrigger size="sm" className="min-w-[200px]" aria-label={t('prompt.selectAria')}>
              <SelectValue placeholder={t('prompt.selectPlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              {agents.map((agent: AgentRecord) => (
                <SelectItem key={agent.id} value={agent.id}>
                  {agent.agentName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="sm"
            className="gap-1"
            onClick={() => {
              onCopy(prompt, t('prompt.copied'));
            }}
          >
            <Copy className="h-4 w-4" aria-hidden />
            {t('prompt.copy')}
          </Button>
        </div>
      </div>

      <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-border/60 bg-background/40 p-3 font-mono text-xs leading-relaxed text-foreground/90">
        {prompt}
      </pre>

      <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
        <Wand2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        {t('prompt.footer')}
      </p>
    </section>
  );
};

export default AgentConnectPromptCard;
