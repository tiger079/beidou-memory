import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  PageResult,
  SkillCandidateDecideResult,
  SkillCandidateStatus,
  SkillCandidateView,
  SkillClassifierAction,
} from '@shared/api.interface';
import {
  acceptSkillCandidate,
  listSkillCandidates,
  mergeSkillCandidate,
  rejectSkillCandidate,
} from '@client/src/api/memory/skill-candidates';

/** 候选池查询根键：决策成功后按前缀失效（含 pending 计数） */
const CANDIDATE_KEY = 'skill-candidates';
/** 技能卡列表根键：接受 / 归并后技能页同步刷新 */
const CARD_KEY = 'skill-cards';

export type CandidateStatusFilter = 'all' | SkillCandidateStatus;

export const CANDIDATE_STATUS_BADGE_VARIANT: Record<
  SkillCandidateStatus,
  'default' | 'secondary' | 'outline' | 'destructive'
> = {
  pending: 'outline',
  accepted: 'default',
  rejected: 'destructive',
  merged: 'secondary',
  superseded: 'secondary',
  verify_failed: 'destructive',
};

export const CLASSIFIER_ACTION_LABEL_KEYS: Record<SkillClassifierAction, string> = {
  create: 'candidates.classifierAction.create',
  merge: 'candidates.classifierAction.merge',
  supersede: 'candidates.classifierAction.supersede',
  ignore: 'candidates.classifierAction.ignore',
};

/** 分类决策 badge 配色：新建青蓝 / 归并天蓝 / 取代琥珀 / 等价灰（状态色只落 badge） */
export const CLASSIFIER_ACTION_BADGE_CLASS: Record<SkillClassifierAction, string> = {
  create: 'border-primary/40 bg-primary/10 text-primary',
  merge: 'border-sky-400/40 bg-sky-400/10 text-sky-300',
  supersede: 'border-amber-400/40 bg-amber-400/10 text-amber-300',
  ignore: 'border-transparent bg-muted text-muted-foreground',
};

interface CandidateListArgs {
  bankId: string;
  status: CandidateStatusFilter;
  page: number;
  pageSize: number;
}

/** 候选列表：占位值 'all' 不落请求参数（shadcn Select 不接受空串选项） */
export const useSkillCandidateList = ({ bankId, status, page, pageSize }: CandidateListArgs) =>
  useQuery<PageResult<SkillCandidateView>>({
    queryKey: ['memory', CANDIDATE_KEY, bankId, status, page, pageSize],
    queryFn: () =>
      listSkillCandidates(
        bankId,
        status === 'all' ? undefined : status,
        page,
        pageSize,
      ),
    enabled: bankId.length > 0,
  });

/** 待评审计数（标签徽标用，只取 total） */
export const usePendingCandidateCount = (bankId: string) =>
  useQuery<PageResult<SkillCandidateView>, Error, number>({
    queryKey: ['memory', CANDIDATE_KEY, 'pending-count', bankId],
    queryFn: () => listSkillCandidates(bankId, 'pending', 1, 1),
    enabled: bankId.length > 0,
    refetchInterval: 30000,
    select: (data: PageResult<SkillCandidateView>) => data.total,
  });

const useCandidateInvalidate = (): (() => void) => {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['memory', CANDIDATE_KEY] });
    void queryClient.invalidateQueries({ queryKey: ['memory', CARD_KEY] });
  };
};

interface AcceptCandidateVars {
  bankId: string;
  candidateId: string;
}

interface MergeCandidateVars {
  bankId: string;
  candidateId: string;
  targetSkillId: string;
}

interface RejectCandidateVars {
  bankId: string;
  candidateId: string;
  reason: string;
}

export const useAcceptCandidate = () => {
  const invalidate = useCandidateInvalidate();
  return useMutation<SkillCandidateDecideResult, unknown, AcceptCandidateVars>({
    mutationFn: ({ bankId, candidateId }: AcceptCandidateVars) =>
      acceptSkillCandidate(bankId, candidateId),
    retry: false,
    onSuccess: invalidate,
  });
};

export const useMergeCandidate = () => {
  const invalidate = useCandidateInvalidate();
  return useMutation<SkillCandidateDecideResult, unknown, MergeCandidateVars>({
    mutationFn: ({ bankId, candidateId, targetSkillId }: MergeCandidateVars) =>
      mergeSkillCandidate(bankId, candidateId, targetSkillId),
    retry: false,
    onSuccess: invalidate,
  });
};

export const useRejectCandidate = () => {
  const invalidate = useCandidateInvalidate();
  return useMutation<SkillCandidateDecideResult, unknown, RejectCandidateVars>({
    mutationFn: ({ bankId, candidateId, reason }: RejectCandidateVars) =>
      rejectSkillCandidate(bankId, candidateId, reason),
    retry: false,
    onSuccess: invalidate,
  });
};
