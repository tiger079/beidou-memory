import { useMutation, useQuery } from '@tanstack/react-query';
import {
  applyWizard,
  getSetupStatus,
  listWizardModels,
  probeWizardEmbedding,
  probeWizardModel,
  validateWizard,
} from '@client/src/api/setup-wizard';
import type {
  WizardApplyRequest,
  WizardValidateRequest,
  WizardValues,
} from '@shared/setup-wizard';

/** 状态查询：托管形态会回 200 HTML，由 API 层形状守卫判 available=false */
export const useSetupStatus = () =>
  useQuery({
    queryKey: ['setup', 'status'],
    queryFn: getSetupStatus,
    retry: false,
    staleTime: 5_000,
    refetchOnWindowFocus: false,
  });

export const useWizardProbe = () =>
  useMutation({
    mutationFn: (values: WizardValues) => probeWizardModel(values),
    retry: false,
  });

export const useWizardValidate = () =>
  useMutation({
    mutationFn: (input: WizardValidateRequest) => validateWizard(input),
    retry: false,
  });

export const useWizardListModels = () =>
  useMutation({
    mutationFn: (input: { baseUrl: string; apiKey?: string; service?: 'chat' | 'embed' }) =>
      listWizardModels(input),
    retry: false,
  });

export const useWizardProbeEmbedding = () =>
  useMutation({
    mutationFn: (input: { baseUrl: string; apiKey?: string; embedModel: string }) =>
      probeWizardEmbedding(input),
    retry: false,
  });

export const useWizardApply = () =>
  useMutation({
    mutationFn: (input: WizardApplyRequest) => applyWizard(input),
    retry: false,
  });
