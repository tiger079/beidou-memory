import { CheckCircle2, Circle } from 'lucide-react';
import type { RecallChannel, RecallResponse } from '@shared/api.interface';
import { Badge } from '@client/src/components/ui/badge';
import {
  CHANNEL_DESCRIPTIONS,
  CHANNEL_LABELS,
  RECALL_CHANNEL_ORDER,
} from './recall-channel-meta';

interface RecallChannelGuideProps {
  result: RecallResponse | null;
}

const RecallChannelGuide = ({ result }: RecallChannelGuideProps) => {
  const hasRun: boolean = result !== null;
  const hitByChannel = new Map<RecallChannel, number>();
  (result?.trace.channels ?? []).forEach((row) => {
    hitByChannel.set(row.channel, row.hits.length);
  });

  return (
    <section className="bd-card rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-medium text-foreground">六路召回通道</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            并行召回后按 RRF k=60 融合；未运行的通道标为「待检索」。
          </p>
        </div>
        <Badge variant="outline" className="text-muted-foreground">
          {hasRun ? '本次命中情况' : '尚未检索'}
        </Badge>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {RECALL_CHANNEL_ORDER.map((channel: RecallChannel) => {
          const hits: number = hitByChannel.get(channel) ?? 0;
          const degraded: boolean =
            (channel === 'entity' && result?.trace.entityDegraded === true) ||
            (channel === 'graph' && result?.trace.graphDegraded === true);
          const hit: boolean = hits > 0;
          return (
            <div
              key={channel}
              className="flex items-start justify-between gap-3 rounded-xl border border-border/70 bg-muted/20 px-3 py-2.5"
            >
              <div className="flex min-w-0 items-start gap-2">
                {hit ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
                ) : (
                  <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">{CHANNEL_LABELS[channel]}</p>
                  <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                    {CHANNEL_DESCRIPTIONS[channel]}
                  </p>
                </div>
              </div>
              <span
                className={`shrink-0 text-xs ${
                  degraded ? 'text-warning' : hit ? 'text-success' : 'text-muted-foreground'
                }`}
              >
                {degraded && !hit
                  ? '降级空命中'
                  : hit
                    ? `${hits} 条`
                    : hasRun
                      ? '未命中'
                      : '待检索'}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default RecallChannelGuide;
