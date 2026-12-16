import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Archive,
  GitMerge,
  ScrollText,
  Search,
  type LucideIcon,
} from 'lucide-react';
import type {
  SourceTimelineEvent,
  SourceTimelineEventType,
  SourceTimelineResponse,
} from '@shared/api.interface';
import { getSourceTimeline } from '@client/src/api/memory/console';
import { logger } from '@client/src/platform/logger';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTimeFull } from '@client/src/utils/format';
import { Button } from '@client/src/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@client/src/components/ui/card';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';

const EVENT_META: Record<
  SourceTimelineEventType,
  { icon: LucideIcon; labelKey: string; color: string }
> = {
  retain: { icon: ScrollText, labelKey: 'timeline.event.retain', color: 'text-sky-400' },
  consolidation: { icon: GitMerge, labelKey: 'timeline.event.consolidation', color: 'text-cyan-400' },
  invalidated: { icon: Archive, labelKey: 'timeline.event.invalidated', color: 'text-amber-400' },
};

interface SourceTimelineProps {
  bankId: string;
}

const SummaryItem = ({ label, value }: { label: string; value: number }) => (
  <div className="flex flex-col gap-0.5">
    <span className="font-mono text-2xl font-medium text-foreground">{value}</span>
    <span className="text-xs text-muted-foreground">{label}</span>
  </div>
);

const SourceTimeline = ({ bankId }: SourceTimelineProps) => {
  const { t } = useTranslation('audit');
  const [source, setSource] = useState('');
  const [data, setData] = useState<SourceTimelineResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bankIdRef = useRef(bankId);

  useEffect(() => {
    bankIdRef.current = bankId;
    setData(null);
    setError(null);
  }, [bankId]);

  const handleSearch = async () => {
    const trimmed = source.trim();
    if (!bankId || !trimmed) return;
    const requestedBankId = bankId;
    setLoading(true);
    setError(null);
    try {
      const result = await getSourceTimeline(requestedBankId, trimmed);
      if (requestedBankId !== bankIdRef.current) return;
      setData(result);
    } catch (err) {
      if (requestedBankId !== bankIdRef.current) return;
      logger.error('加载来源时间线失败', err);
      setError(getErrorMessage(err, t('timeline.loadFailed')));
      setData(null);
    } finally {
      if (requestedBankId === bankIdRef.current) {
        setLoading(false);
      }
    }
  };

  if (!bankId) {
    return (
      <div className="py-10 text-center text-sm text-muted-foreground">
        {t('selectBankFirst')}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="timeline-source">{t('timeline.sourceLabel')}</Label>
          <Input
            id="timeline-source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleSearch();
            }}
            placeholder={t('timeline.sourcePlaceholder')}
            className="w-80"
          />
        </div>
        <Button onClick={() => void handleSearch()} disabled={loading || !source.trim()}>
          <Search className="mr-1 size-4" aria-hidden />
          {loading ? t('timeline.searching') : t('timeline.search')}
        </Button>
      </div>

      {error ? (
        <div className="flex flex-col items-start gap-2 py-6 text-sm text-destructive">
          {error}
          <Button variant="outline" size="sm" onClick={() => void handleSearch()}>
            {t('common:retry')}
          </Button>
        </div>
      ) : data ? (
        <>
          <Card className="rounded-3xl">
            <CardHeader>
              <CardTitle className="text-base font-medium">
                {t('timeline.summaryTitle')}
                <span className="ml-2 font-mono text-xs text-muted-foreground">
                  {data.source}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-10">
                <SummaryItem label={t('timeline.summary.retains')} value={data.summary.retains} />
                <SummaryItem label={t('timeline.summary.degraded')} value={data.summary.degraded} />
                <SummaryItem label={t('timeline.summary.inFlight')} value={data.summary.inFlight} />
                <SummaryItem
                  label={t('timeline.summary.consolidations')}
                  value={data.summary.consolidations}
                />
                <SummaryItem
                  label={t('timeline.summary.invalidated')}
                  value={data.summary.invalidated}
                />
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-3xl">
            <CardHeader>
              <CardTitle className="text-base font-medium">{t('timeline.eventsTitle')}</CardTitle>
            </CardHeader>
            <CardContent>
              {data.events.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  {t('timeline.eventsEmpty')}
                </div>
              ) : (
                <ol className="relative flex flex-col gap-0 border-l border-border/60 pl-6">
                  {data.events.map((event: SourceTimelineEvent, index: number) => {
                    const meta = EVENT_META[event.type];
                    const Icon = meta.icon;
                    return (
                      <li
                        key={`${event.at}-${index}`}
                        className="relative flex flex-col gap-1 pb-6 last:pb-0"
                      >
                        <span
                          className={`absolute -left-[31px] top-0 flex size-4 items-center justify-center rounded-full border border-border bg-card ${meta.color}`}
                        >
                          <Icon className="size-2.5" aria-hidden />
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-muted-foreground">
                            {formatDateTimeFull(event.at)}
                          </span>
                          <span className={`text-xs font-semibold ${meta.color}`}>
                            {t(meta.labelKey)}
                          </span>
                          <span className="text-sm">{event.title}</span>
                        </div>
                        {event.detail ? (
                          <p className="max-w-3xl break-words font-mono text-xs text-muted-foreground">
                            {event.detail}
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
              )}
            </CardContent>
          </Card>
        </>
      ) : (
        <div className="py-10 text-center text-sm text-muted-foreground">
          {t('timeline.hint')}
        </div>
      )}
    </div>
  );
};

export default SourceTimeline;
