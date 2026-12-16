import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type { ReactNode } from 'react';
import type {
  SkillCandidateEvidence,
  SkillCandidateView,
  SkillCardDraft,
  SkillClassifierAction,
  SkillClassifierVerdict,
  SkillVerificationItem,
  SkillVerifierResult,
} from '@shared/api.interface';
import { getErrorMessage } from '@client/src/utils/api-error';
import { toLocalTime } from '@client/src/utils/format';
import { Badge } from '@client/src/components/ui/badge';
import { Button } from '@client/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@client/src/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@client/src/components/ui/alert-dialog';
import { Label } from '@client/src/components/ui/label';
import { Textarea } from '@client/src/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@client/src/components/ui/tooltip';
import {
  CANDIDATE_STATUS_BADGE_VARIANT,
  CLASSIFIER_ACTION_BADGE_CLASS,
  CLASSIFIER_ACTION_LABEL_KEYS,
  useAcceptCandidate,
  useMergeCandidate,
  useRejectCandidate,
} from './use-candidates';

const REJECT_REASON_MAX = 500;

const BlockTitle = ({ children }: { children: ReactNode }) => (
  <span className="font-mono text-xs font-semibold text-muted-foreground">{children}</span>
);

const toPercent = (value: number): string => `${(value * 100).toFixed(0)}%`;

const PassLabel = ({ passed }: { passed: boolean }) => {
  const { t } = useTranslation('skillCards');
  return (
    <span className={passed ? 'text-xs text-emerald-400' : 'text-xs text-destructive'}>
      {passed ? t('candidates.pass') : t('candidates.fail')}
    </span>
  );
};

const DraftBlock = ({ draft }: { draft: SkillCardDraft }) => {
  const { t } = useTranslation('skillCards');
  return (
    <section className="flex flex-col gap-3">
      <BlockTitle>{t('candidates.draftTitle')}</BlockTitle>

      <div className="text-sm">
        <span className="font-mono text-xs text-muted-foreground">{t('common:name')}</span>{' '}
        <span className="font-medium break-words">{draft.name}</span>
      </div>

      {draft.trigger.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-xs text-muted-foreground">
            {t('section.trigger')}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {draft.trigger.map((item: string, idx: number) => (
              <Badge key={`trigger-${idx}`} variant="outline" className="font-mono text-xs">
                {item}
              </Badge>
            ))}
          </div>
        </div>
      )}

      {draft.steps.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-xs text-muted-foreground">{t('section.steps')}</span>
          <ol className="flex flex-col gap-2">
            {draft.steps.map(
              (
                step: { step: string; detail?: string; tool?: string; onFail?: string },
                idx: number,
              ) => (
                <li key={`step-${idx}`} className="flex flex-col gap-1 text-sm">
                  <span className="break-words">
                    <span className="font-mono text-xs text-primary">{idx + 1}.</span>{' '}
                    {step.step}
                    {step.tool && (
                      <Badge variant="outline" className="ml-2 font-mono text-xs">
                        {step.tool}
                      </Badge>
                    )}
                  </span>
                  {step.detail && (
                    <span className="pl-4 text-xs text-muted-foreground">{step.detail}</span>
                  )}
                  {step.onFail && (
                    <span className="pl-4 text-xs text-amber-400">
                      {t('candidates.onFail', { value: step.onFail })}
                    </span>
                  )}
                </li>
              ),
            )}
          </ol>
        </div>
      )}

      {draft.parameters.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-xs text-muted-foreground">
            {t('section.parameters')}
          </span>
          <ul className="flex flex-col gap-1">
            {draft.parameters.map(
              (param: { name: string; description?: string }, idx: number) => (
                <li key={`param-${idx}`} className="text-sm">
                  <span className="font-mono text-xs text-primary">{param.name}</span>
                  {param.description && (
                    <span className="text-muted-foreground"> — {param.description}</span>
                  )}
                </li>
              ),
            )}
          </ul>
        </div>
      )}

      {draft.examples.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-xs text-muted-foreground">{t('section.examples')}</span>
          <ul className="flex flex-col gap-1">
            {draft.examples.map((example: string, idx: number) => (
              <li
                key={`example-${idx}`}
                className="whitespace-pre-wrap break-words text-sm text-muted-foreground"
              >
                {example}
              </li>
            ))}
          </ul>
        </div>
      )}

      {draft.preconditions.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-xs text-muted-foreground">
            {t('section.preconditions')}
          </span>
          <ul className="flex flex-col gap-1">
            {draft.preconditions.map((item: string, idx: number) => (
              <li key={`pre-${idx}`} className="text-sm text-muted-foreground">
                {item}
              </li>
            ))}
          </ul>
        </div>
      )}

      {(draft.preference.length > 0 || draft.antiPattern.length > 0) && (
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-xs text-muted-foreground">
            {t('section.decisionPreference')}
          </span>
          <div className="flex flex-col gap-1">
            {draft.preference.map((item: string, idx: number) => (
              <span key={`pref-${idx}`} className="text-sm">
                <Badge variant="outline" className="border-emerald-400/40 text-emerald-400">
                  {t('section.preference')}
                </Badge>{' '}
                {item}
              </span>
            ))}
            {draft.antiPattern.map((item: string, idx: number) => (
              <span key={`anti-${idx}`} className="text-sm">
                <Badge variant="outline" className="border-destructive/40 text-destructive">
                  {t('section.antiPattern')}
                </Badge>{' '}
                {item}
              </span>
            ))}
          </div>
        </div>
      )}

      {draft.verification.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-xs text-muted-foreground">
            {t('section.verification')}
          </span>
          <ul className="flex flex-col gap-1">
            {draft.verification.map((item: SkillVerificationItem, idx: number) => (
              <li key={`verify-${idx}`} className="text-sm">
                <Badge variant="secondary" className="font-mono text-xs">
                  {item.type}
                </Badge>
                {item.content && <span className="ml-2 break-words">{item.content}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {draft.invalidators.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-xs text-muted-foreground">
            {t('section.invalidators')}
          </span>
          <ul className="flex flex-col gap-1">
            {draft.invalidators.map((item: string, idx: number) => (
              <li key={`invalidator-${idx}`} className="text-sm text-amber-400">
                {item}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};

const DecisionBlock = ({ classifier }: { classifier: SkillClassifierVerdict }) => {
  const { t } = useTranslation('skillCards');
  const action: SkillClassifierAction = classifier.action;
  return (
    <section className="flex flex-col gap-2">
      <BlockTitle>{t('candidates.decisionTitle')}</BlockTitle>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className={CLASSIFIER_ACTION_BADGE_CLASS[action]}>
          {t(CLASSIFIER_ACTION_LABEL_KEYS[action])}
        </Badge>
        <span className="font-mono text-xs text-muted-foreground">
          {t('candidates.decisionStats', {
            support: classifier.support,
            gain: classifier.gain.toFixed(2),
          })}
        </span>
        {classifier.similarity !== undefined && (
          <span className="font-mono text-xs text-muted-foreground">
            {t('candidates.similarity', { value: classifier.similarity.toFixed(2) })}
          </span>
        )}
      </div>
      {classifier.reason && (
        <p className="whitespace-pre-wrap text-sm text-muted-foreground">{classifier.reason}</p>
      )}
      {(classifier.similarCardIds?.length ?? 0) > 0 && (
        <span className="font-mono text-xs text-muted-foreground">
          {t('candidates.similarCards', {
            ids: (classifier.similarCardIds ?? [])
              .map((id: string) => id.slice(0, 8))
              .join(t('candidates.listSeparator')),
          })}
        </span>
      )}
    </section>
  );
};

const VerifierBlock = ({ verifier }: { verifier: SkillVerifierResult | null }) => {
  const { t } = useTranslation('skillCards');
  return (
    <section className="flex flex-col gap-2">
      <BlockTitle>{t('candidates.verifierTitle')}</BlockTitle>
      {verifier === null ? (
        <span className="text-sm text-muted-foreground">{t('candidates.verifierNone')}</span>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant={verifier.passed ? 'default' : 'destructive'}>
              {verifier.passed ? t('candidates.verifierPassed') : t('candidates.verifierFailed')}
            </Badge>
            <span className="font-mono text-xs text-muted-foreground">
              {t('candidates.toolCoverage', { value: toPercent(verifier.toolCoverage) })}
            </span>
            <span className="font-mono text-xs text-muted-foreground">
              {t('candidates.resonance', { value: toPercent(verifier.resonance) })}
            </span>
            <span className="text-xs text-muted-foreground">
              {t('candidates.structuralLabel')} <PassLabel passed={verifier.structural} />
            </span>
            <span className="text-xs text-muted-foreground">
              {t('candidates.refsAliveLabel')} <PassLabel passed={verifier.refsAlive} />
            </span>
          </div>
          {!verifier.passed && verifier.failReason && (
            <span className="text-sm text-destructive">{verifier.failReason}</span>
          )}
        </>
      )}
    </section>
  );
};

const EvidenceBlock = ({ evidence }: { evidence: SkillCandidateEvidence }) => {
  const { t } = useTranslation('skillCards');
  return (
    <section className="flex flex-col gap-2">
      <BlockTitle>{t('candidates.evidenceTitle')}</BlockTitle>
      <div className="flex flex-wrap gap-3 font-mono text-xs text-muted-foreground">
        <span>{t('candidates.memoryCount', { count: evidence.memoryIds.length })}</span>
        <span>{t('candidates.episodeCount', { count: evidence.episodeIds.length })}</span>
      </div>
      {evidence.episodeIds.length > 0 && (
        <ul className="flex flex-col gap-1">
          {evidence.episodeIds.map((id: string, idx: number) => (
            <li key={`episode-${idx}`} className="font-mono text-xs text-muted-foreground">
              {id.slice(0, 8)}
            </li>
          ))}
        </ul>
      )}
      {evidence.toolWhitelist.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {evidence.toolWhitelist.map((tool: string, idx: number) => (
            <Badge key={`tool-${idx}`} variant="outline" className="font-mono text-xs">
              {tool}
            </Badge>
          ))}
        </div>
      )}
    </section>
  );
};

const DecidedBlock = ({ candidate }: { candidate: SkillCandidateView }) => {
  const { t } = useTranslation('skillCards');
  return (
    <section className="flex flex-col gap-1.5">
      <BlockTitle>{t('candidates.decidedTitle')}</BlockTitle>
      <span className="text-xs text-muted-foreground">
        {t('candidates.decidedAt', {
          time: candidate.decidedAt ? toLocalTime(candidate.decidedAt) : '—',
        })}
      </span>
      {candidate.rejectReason && (
        <span className="text-sm text-destructive">
          {t('candidates.rejectReason', { reason: candidate.rejectReason })}
        </span>
      )}
      {candidate.skillId && (
        <span className="font-mono text-xs text-muted-foreground">
          {t('candidates.skillLinked', { id: candidate.skillId.slice(0, 8) })}
        </span>
      )}
    </section>
  );
};

interface CandidateDetailDialogProps {
  candidate: SkillCandidateView | null;
  onClose: () => void;
}

const CandidateDetailDialog = ({ candidate, onClose }: CandidateDetailDialogProps) => {
  const { t } = useTranslation('skillCards');
  const [rejectReason, setRejectReason] = useState('');
  const [mergeOpen, setMergeOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);

  const acceptMutation = useAcceptCandidate();
  const mergeMutation = useMergeCandidate();
  const rejectMutation = useRejectCandidate();

  const handleOpenChange = (open: boolean): void => {
    if (open) return;
    setRejectReason('');
    setMergeOpen(false);
    setRejectOpen(false);
    onClose();
  };

  const targetId: string = candidate?.classifier.targetId ?? '';
  const rejectReasonTrimmed: string = rejectReason.trim();
  const rejectInvalid: boolean =
    rejectReasonTrimmed.length === 0 || rejectReasonTrimmed.length > REJECT_REASON_MAX;
  const busy: boolean =
    acceptMutation.isPending || mergeMutation.isPending || rejectMutation.isPending;

  const handleAccept = (): void => {
    if (candidate === null) return;
    acceptMutation.mutate(
      { bankId: candidate.bankId, candidateId: candidate.id },
      {
        onSuccess: () => {
          toast.success(t('candidates.acceptSuccess'));
          handleOpenChange(false);
        },
        onError: (err: unknown) => {
          toast.error(getErrorMessage(err, t('candidates.acceptFailed')));
        },
      },
    );
  };

  const handleMerge = (): void => {
    if (candidate === null || targetId.length === 0) return;
    mergeMutation.mutate(
      { bankId: candidate.bankId, candidateId: candidate.id, targetSkillId: targetId },
      {
        onSuccess: () => {
          toast.success(t('candidates.mergeSuccess'));
          handleOpenChange(false);
        },
        onError: (err: unknown) => {
          toast.error(getErrorMessage(err, t('candidates.mergeFailed')));
        },
      },
    );
  };

  const handleReject = (): void => {
    if (candidate === null || rejectInvalid) return;
    rejectMutation.mutate(
      { bankId: candidate.bankId, candidateId: candidate.id, reason: rejectReasonTrimmed },
      {
        onSuccess: () => {
          toast.success(t('candidates.rejectSuccess'));
          handleOpenChange(false);
        },
        onError: (err: unknown) => {
          toast.error(getErrorMessage(err, t('candidates.rejectFailed')));
        },
      },
    );
  };

  return (
    <Dialog open={candidate !== null} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        {candidate && (
          <div className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle className="flex flex-wrap items-center gap-2 break-words">
                {candidate.name}
                <Badge variant={CANDIDATE_STATUS_BADGE_VARIANT[candidate.status]}>
                  {t(`candidates.status.${candidate.status}`)}
                </Badge>
                <span className="font-mono text-xs text-muted-foreground">
                  {toLocalTime(candidate.createdAt)}
                </span>
              </DialogTitle>
              <DialogDescription>{t('candidates.detailDesc')}</DialogDescription>
            </DialogHeader>

            <DraftBlock draft={candidate.draft} />
            <DecisionBlock classifier={candidate.classifier} />
            <VerifierBlock verifier={candidate.verifier} />
            <EvidenceBlock evidence={candidate.evidence} />

            {candidate.status === 'pending' ? (
              <section className="flex flex-col gap-3 rounded-2xl border bg-muted/30 p-4">
                <BlockTitle>{t('candidates.reviewActions')}</BlockTitle>

                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={handleAccept} disabled={busy}>
                    {acceptMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                    {t('candidates.accept')}
                  </Button>

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex">
                        <Button
                          variant="outline"
                          onClick={() => setMergeOpen(true)}
                          disabled={busy || targetId.length === 0}
                        >
                          {mergeMutation.isPending && (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          )}
                          {t('candidates.merge')}
                        </Button>
                      </span>
                    </TooltipTrigger>
                    {targetId.length === 0 && (
                      <TooltipContent>{t('candidates.mergeTargetHint')}</TooltipContent>
                    )}
                  </Tooltip>

                  <Button
                    variant="destructive"
                    onClick={() => setRejectOpen(true)}
                    disabled={busy || rejectInvalid}
                  >
                    {rejectMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                    {t('candidates.reject')}
                  </Button>
                </div>

                {targetId.length > 0 && (
                  <span className="font-mono text-xs text-muted-foreground">
                    {candidate.classifier.similarity === undefined
                      ? t('candidates.mergeTarget', { id: targetId.slice(0, 8) })
                      : t('candidates.mergeTargetWithSimilarity', {
                          id: targetId.slice(0, 8),
                          value: candidate.classifier.similarity.toFixed(2),
                        })}
                  </span>
                )}

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`reject-reason-${candidate.id}`}>
                    {t('candidates.rejectReasonLabel', { max: REJECT_REASON_MAX })}
                  </Label>
                  <Textarea
                    id={`reject-reason-${candidate.id}`}
                    className="min-h-20"
                    maxLength={REJECT_REASON_MAX}
                    placeholder={t('candidates.rejectPlaceholder')}
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                  />
                  <span className="font-mono text-xs text-muted-foreground">
                    {rejectReasonTrimmed.length}/{REJECT_REASON_MAX}
                  </span>
                </div>
              </section>
            ) : (
              <DecidedBlock candidate={candidate} />
            )}

            <AlertDialog open={mergeOpen} onOpenChange={setMergeOpen}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t('candidates.merge')}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {t('candidates.mergeDialogDesc', { id: targetId.slice(0, 8) })}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={mergeMutation.isPending}>
                    {t('common:cancel')}
                  </AlertDialogCancel>
                  <AlertDialogAction onClick={handleMerge} disabled={mergeMutation.isPending}>
                    {t('candidates.confirmMerge')}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>

            <AlertDialog open={rejectOpen} onOpenChange={setRejectOpen}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t('candidates.rejectDialogTitle')}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {t('candidates.rejectDialogDesc')}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={rejectMutation.isPending}>
                    {t('common:cancel')}
                  </AlertDialogCancel>
                  <AlertDialogAction onClick={handleReject} disabled={rejectMutation.isPending}>
                    {t('candidates.confirmReject')}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default CandidateDetailDialog;
