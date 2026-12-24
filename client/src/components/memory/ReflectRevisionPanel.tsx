import { BadgeCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ReflectDeltaOp } from '@shared/api.interface';
import { Badge } from '@client/src/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@client/src/components/ui/card';
import { Markdown } from '@client/src/components/ui/markdown';

interface ReflectRevisionPanelProps {
  deltaOps: ReflectDeltaOp[];
  appliedOps: number;
  applyRevisions: boolean;
}

const OP_LABEL_KEYS: Record<ReflectDeltaOp['op'], string> = {
  invalidate_memory: 'revision.op.invalidate',
  revise_mental_model: 'revision.op.reviseMentalModel',
};

const ReflectRevisionPanel = ({
  deltaOps,
  appliedOps,
  applyRevisions,
}: ReflectRevisionPanelProps) => {
  const { t } = useTranslation('reflect');
  return (
    <Card className="rounded-3xl">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base font-medium">{t('revision.title')}</CardTitle>
        <span className="font-mono text-xs text-muted-foreground">
          {applyRevisions
            ? t('revision.appliedCount', { applied: appliedOps, total: deltaOps.length })
            : t('revision.notEnabled')}
        </span>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!applyRevisions ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            {t('revision.disabled')}
          </p>
        ) : deltaOps.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            {t('revision.empty')}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {deltaOps.map((op: ReflectDeltaOp, index: number) => (
              <div
                key={`${op.op}-${index}`}
                className="flex flex-col gap-2 rounded-xl border bg-background/40 px-3 py-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="font-mono text-xs">
                    {t(OP_LABEL_KEYS[op.op])}
                  </Badge>
                  <span className="font-mono text-xs text-muted-foreground">
                    {op.op === 'invalidate_memory'
                      ? t('revision.targetInvalidate', {
                          network: op.network || t('revision.unknownNetwork'),
                          id: op.targetId.slice(0, 8),
                        })
                      : t('revision.targetModel', { id: op.modelId.slice(0, 8) })}
                  </span>
                </div>
                {op.reason !== '' && (
                  <p className="text-sm break-words text-muted-foreground">{op.reason}</p>
                )}
                {op.op === 'revise_mental_model' && op.revisedAnswer !== '' && (
                  <div className="rounded-xl border bg-background/60 p-3 text-sm">
                    <Markdown>{op.revisedAnswer}</Markdown>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {applyRevisions && appliedOps > 0 && (
          <div className="flex items-center gap-2 rounded-xl border bg-background/40 px-3 py-2">
            <BadgeCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            <span className="text-sm">
              {t('revision.appliedNotice', { count: appliedOps })}
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default ReflectRevisionPanel;
