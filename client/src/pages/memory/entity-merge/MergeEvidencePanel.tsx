import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import type {
  EntityMergeMemberEvidence,
  EntityMergePreviewCluster,
} from '@shared/api.interface';
import { getEntityMergeDetail } from '@client/src/api/memory/console';
import { getErrorMessage } from '@client/src/utils/api-error';
import { formatDateTime } from '@client/src/utils/format';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import { Skeleton } from '@client/src/components/ui/skeleton';
import MergeImpactSummary from './MergeImpactSummary';

interface MergeEvidencePanelProps {
  bankId: string;
  canonical: string;
  variants: string[];
  onDetailLoaded: (detail: EntityMergePreviewCluster) => void;
}

interface MergeEvidenceMemberProps {
  member: EntityMergeMemberEvidence;
  primary: boolean;
}

const MergeEvidenceMember = ({ member, primary }: MergeEvidenceMemberProps) => {
  const { t } = useTranslation('entityMerge');

  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium break-words">{member.name}</span>
        <Badge variant={primary ? 'default' : 'secondary'} className="font-mono text-xs">
          {primary ? t('evidence.canonical') : t('evidence.variant')}
        </Badge>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-muted-foreground">
        <span>{t('evidence.refCount', { count: member.refCount })}</span>
        <span>{t('evidence.createdAt', { time: formatDateTime(member.createdAt) })}</span>
      </div>
      {member.aliases.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="font-mono text-xs text-muted-foreground">
            {t('evidence.aliases')}
          </span>
          {member.aliases.map((alias: string) => (
            <Badge key={alias} variant="outline" className="font-mono text-xs">
              {alias}
            </Badge>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <span className="font-mono text-xs text-muted-foreground">
          {t('evidence.samples')}
        </span>
        {member.samples.length === 0 ? (
          <span className="text-sm text-muted-foreground">{t('evidence.samplesEmpty')}</span>
        ) : (
          member.samples.map((sample: { network: string; content: string }, index: number) => (
            <div
              key={`${sample.network}-${index}`}
              className="flex flex-col gap-1 rounded-xl border border-dashed p-2.5"
            >
              <span className="font-mono text-xs text-primary">{sample.network}</span>
              <span className="text-sm leading-relaxed break-words text-foreground/90">
                {sample.content}
              </span>
            </div>
          ))
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="font-mono text-xs text-muted-foreground">
          {t('evidence.relations')}
        </span>
        {member.relations.length === 0 ? (
          <span className="text-sm text-muted-foreground">{t('evidence.relationsEmpty')}</span>
        ) : (
          member.relations.map(
            (
              relation: { direction: 'out' | 'in'; relation: string; peer: string },
              index: number,
            ) => (
              <div
                key={`${relation.direction}-${relation.relation}-${relation.peer}-${index}`}
                className="flex items-center gap-2 font-mono text-xs"
              >
                <span aria-hidden className="text-primary">
                  {relation.direction === 'out' ? '→' : '←'}
                </span>
                <span className="break-words text-foreground/90">{relation.relation}</span>
                <span className="break-words text-muted-foreground">{relation.peer}</span>
              </div>
            ),
          )
        )}
      </div>
    </div>
  );
};

const EvidenceSkeleton = () => (
  <div className="flex flex-col gap-4">
    <div className="grid gap-4 md:grid-cols-2">
      {[0, 1].map((index: number) => (
        <div key={index} className="flex flex-col gap-3 rounded-2xl border p-4">
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-3 w-2/3" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ))}
    </div>
    <Skeleton className="h-24 w-full rounded-2xl" />
  </div>
);

const MergeEvidencePanel = ({
  bankId,
  canonical,
  variants,
  onDetailLoaded,
}: MergeEvidencePanelProps) => {
  const { t } = useTranslation('entityMerge');
  const detailQuery = useQuery<EntityMergePreviewCluster>({
    queryKey: ['memory', 'entity-merge', 'detail', bankId, canonical, variants],
    queryFn: async (): Promise<EntityMergePreviewCluster> =>
      getEntityMergeDetail(bankId, canonical, variants),
    retry: false,
    staleTime: 300000,
  });

  const detail: EntityMergePreviewCluster | undefined = detailQuery.data;
  useEffect(() => {
    if (detail) onDetailLoaded(detail);
  }, [detail, onDetailLoaded]);

  if (detailQuery.isLoading) return <EvidenceSkeleton />;

  if (detailQuery.isError) {
    return (
      <div className="flex flex-col items-start gap-2 rounded-2xl border border-destructive/40 p-4 text-sm text-destructive">
        {getErrorMessage(detailQuery.error, t('evidence.loadFailed'))}
        <Button
          variant="outline"
          size="sm"
          onClick={() => void detailQuery.refetch()}
        >
          {t('common:retry')}
        </Button>
      </div>
    );
  }

  const members: EntityMergeMemberEvidence[] = detail?.members ?? [];

  return (
    <div className="flex flex-col gap-4">
      {members.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {t('evidence.empty')}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {members.map((member: EntityMergeMemberEvidence, index: number) => (
            <MergeEvidenceMember key={member.name} member={member} primary={index === 0} />
          ))}
        </div>
      )}
      <MergeImpactSummary impact={detail?.impact ?? null} />
    </div>
  );
};

export default MergeEvidencePanel;
