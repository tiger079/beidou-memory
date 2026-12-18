import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ListChecks,
  Loader2,
  Save,
  ShieldCheck,
} from 'lucide-react';
import SplitText from '@client/src/components/SplitText';
import { Button } from '@client/src/components/ui/button';
import { Checkbox } from '@client/src/components/ui/checkbox';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@client/src/components/ui/form';
import { Input } from '@client/src/components/ui/input';
import { Label } from '@client/src/components/ui/label';
import { Switch } from '@client/src/components/ui/switch';
import {
  describeWizardError,
  hasWizardToken,
  saveWizardToken,
  type WizardErrorInfo,
} from '@client/src/api/setup-wizard';
import { formatApiError } from '@shared/api-error-envelope';
import type { SetupState, SetupStatus } from '@shared/setup-status';
import {
  resolveDisplayDims,
  type WizardApplyResult,
  type WizardDimsSource,
  type WizardEmbedProbeResult,
  type WizardIssue,
  type WizardModelsResult,
  type WizardProbeResult,
  type WizardValidateResult,
} from '@shared/setup-wizard';
import SetupWizardTokenGate from './SetupWizardTokenGate';
import FieldFeedback from './FieldFeedback';
import WizardProgress from './WizardProgress';
import WizardStage from './WizardStage';
import WizardDimensionPanel from './WizardDimensionPanel';
import WizardDonePanel from './WizardDonePanel';
import WizardProbePanel from './WizardProbePanel';
import WizardModelCombobox from './WizardModelCombobox';
import WizardAccountsEditor from './WizardAccountsEditor';
import WizardLanguageSwitch from './WizardLanguageSwitch';
import {
  useWizardApply,
  useWizardListModels,
  useWizardProbe,
  useWizardProbeEmbedding,
  useWizardValidate,
} from './use-setup-wizard';
import {
  createAccountRow,
  createWizardSchema,
  FORM_FIELDS,
  parseAccountsJson,
  serializeAccounts,
  signatureOf,
  STEP_FIELDS,
  validateAccountRows,
  valuesOf,
  type WizardAccountRow,
  type WizardAccountRowErrors,
  type WizardFormValues,
} from './wizard-form';
import { WIZARD_STEPS, WIZARD_STEP_COUNT } from './wizard-steps';

const STATE_KEYS: Record<SetupState, string> = {
  uninitialized: 'state.uninitialized',
  configuring: 'state.configuring',
  initialized: 'state.initialized',
};

const DIMS_SOURCE_KEYS: Record<WizardDimsSource, string> = {
  probed: 'dimsSource.probed',
  saved: 'dimsSource.saved',
};

const Notice: React.FC<{ tone: 'error' | 'warn'; children: React.ReactNode }> = ({
  tone,
  children,
}) => (
  <p
    className={`flex items-start gap-2 rounded-2xl border p-3 text-xs leading-relaxed ${
      tone === 'error'
        ? 'border-destructive/40 bg-destructive/10 text-destructive'
        : 'border-warning/30 bg-warning/10 text-warning'
    }`}
  >
    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
    <span className="break-words">{children}</span>
  </p>
);

const IssueList: React.FC<{ issues: WizardIssue[] }> = ({ issues }) => {
  if (issues.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-3">
      {issues.map((issue: WizardIssue, index: number) => (
        <li
          key={`${issue.field}-${issue.code}-${String(index)}`}
          className={`text-xs leading-relaxed ${
            issue.level === 'error' ? 'text-destructive' : 'text-warning'
          }`}
        >
          · {issue.message}
        </li>
      ))}
    </ul>
  );
};

const SetupWizardPage: React.FC<{ status: SetupStatus }> = ({ status }) => {
  const { t } = useTranslation('setupWizard');
  const navigate = useNavigate();
  const location = useLocation();
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [tokenReady, setTokenReady] = useState<boolean>(hasWizardToken());
  const [step, setStep] = useState<number>(0);
  const [probe, setProbe] = useState<WizardProbeResult | null>(null);
  const [probeSignature, setProbeSignature] = useState<string>('');
  const [validation, setValidation] = useState<WizardValidateResult | null>(null);
  const [applyResult, setApplyResult] = useState<WizardApplyResult | null>(null);
  const [alreadyInitialized, setAlreadyInitialized] = useState<boolean>(false);
  const [stepError, setStepError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<WizardErrorInfo | null>(null);
  const [confirmed, setConfirmed] = useState<boolean>(false);
  const [modelOptions, setModelOptions] = useState<{ chat: string[]; embed: string[] }>({
    chat: [],
    embed: [],
  });
  const [modelListError, setModelListError] = useState<string | null>(null);
  const [embedDimsByModel, setEmbedDimsByModel] = useState<Map<string, number>>(new Map());
  const [embedDimsError, setEmbedDimsError] = useState<string | null>(null);
  const [embedProbePending, setEmbedProbePending] = useState<boolean>(false);
  const lastEmbedProbeRef = useRef<string>('');
  const initialAccountsRef = useRef<WizardAccountRow[]>([createAccountRow()]);
  const [accounts, setAccounts] = useState<WizardAccountRow[]>(initialAccountsRef.current);
  const [accountErrors, setAccountErrors] = useState<Record<string, WizardAccountRowErrors>>({});
  const [accountsJson, setAccountsJson] = useState<string>(() =>
    serializeAccounts(initialAccountsRef.current),
  );
  const [accountsJsonError, setAccountsJsonError] = useState<string | null>(null);
  // 方向感：下一步从左滑入（-x），上一步从右滑入（+x）
  const [direction, setDirection] = useState<'forward' | 'back'>('forward');
  // 保存成功后按钮先变一次成功态，再切到完成面板
  const [justSaved, setJustSaved] = useState<boolean>(false);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    const fromIntro = location.state !== null
      && typeof location.state === 'object'
      && 'introFlash' in location.state
      && location.state.introFlash === true;
    if (!fromIntro) return;
    const frame = window.requestAnimationFrame(() => {
      titleRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [location.state, tokenReady]);

  const probeMutation = useWizardProbe();
  const validateMutation = useWizardValidate();
  const applyMutation = useWizardApply();
  const listModelsMutation = useWizardListModels();
  const embedProbeMutation = useWizardProbeEmbedding();

  const schema = useMemo(() => createWizardSchema(t), [t]);
  const form = useForm<WizardFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      sameService: true,
      baseUrl: '',
      apiKey: '',
      embedBaseUrl: '',
      embedApiKey: '',
      chatModel: '',
      embedModel: '',
      consoleUsers: '',
    },
    mode: 'onTouched',
  });

  const watched: WizardFormValues = form.watch();
  const currentSignature: string = signatureOf(watched);
  const probeStale: boolean = probe !== null && probeSignature !== currentSignature;
  const selectedEmbedModel: string = watched.embedModel.trim();
  const probedEmbedDims: number | null =
    probe !== null && !probeStale ? probe.embed.dims : null;
  const autoEmbedDims: number | null = selectedEmbedModel.length > 0
    ? (embedDimsByModel.get(selectedEmbedModel) ?? null)
    : null;
  const effectiveEmbedDims: number | null = probedEmbedDims ?? autoEmbedDims;
  const embedDimMismatch: boolean = status.dims.db !== null
    && effectiveEmbedDims !== null
    && status.dims.db !== effectiveEmbedDims;
  const consoleUsersError: string | null =
    typeof form.formState.errors.consoleUsers?.message === 'string'
      ? form.formState.errors.consoleUsers.message
      : null;

  // ?t= → sessionStorage → 从地址栏抹掉（token 不留在历史记录与截屏里）
  useEffect(() => {
    const fromUrl: string | null = searchParams.get('t');
    if (fromUrl === null || fromUrl.trim().length === 0) return;
    saveWizardToken(fromUrl);
    setTokenReady(true);
    const next = new URLSearchParams(searchParams);
    next.delete('t');
    setSearchParams(next, { replace: true, state: location.state });
  }, [location.state, searchParams, setSearchParams]);

  const failWith = (error: unknown, fallback: string): WizardErrorInfo => {
    const info: WizardErrorInfo = describeWizardError(error, fallback);
    if (info.status === 401) {
      setTokenReady(false);
      setStepError(t('wizard.tokenExpired'));
    }
    return info;
  };

  const runProbe = (): void => {
    setStepError(null);
    const data: WizardFormValues = form.getValues();
    const snapshot: string = signatureOf(data);
    probeMutation.mutate(valuesOf(data), {
      onSuccess: (result: WizardProbeResult) => {
        setProbe(result);
        setProbeSignature(snapshot);
        setValidation(null);
        if (result.embed.ok && result.embed.dims !== null) {
          setEmbedDimsByModel((previous: Map<string, number>) => {
            const next = new Map(previous);
            next.set(result.embed.model, result.embed.dims as number);
            return next;
          });
        }
      },
      onError: (error: unknown) => {
        const info = failWith(error, t('wizard.probeFallback'));
        if (info.status !== 401) {
          setStepError(formatApiError(info, t('wizard.probeFallback')));
        }
      },
    });
  };

  const detectModels = async (): Promise<void> => {
    setModelListError(null);
    setModelOptions({ chat: [], embed: [] });
    const data: WizardFormValues = form.getValues();
    const split: boolean = data.sameService === false;
    const chatBase: string = data.baseUrl.trim();
    const embedBase: string = split ? data.embedBaseUrl.trim() : chatBase;
    const chatKey: string = data.apiKey.trim();
    const embedKey: string = split ? data.embedApiKey.trim() : chatKey;
    if (chatBase.length === 0 || (split && embedBase.length === 0)) {
      setModelListError(t('wizard.listModelsNoAddress'));
      return;
    }
    try {
      if (!split || (chatBase === embedBase && chatKey === embedKey)) {
        const result: WizardModelsResult = await listModelsMutation.mutateAsync({
          baseUrl: chatBase,
          apiKey: chatKey,
          service: 'chat',
        });
        setModelOptions({ chat: result.models, embed: result.models });
        setModelListError(
          result.ok
            ? null
            : t('wizard.listModelsManualSuffix', {
                error: result.error ?? t('common.listModelsFailed'),
              }),
        );
        return;
      }
      const [chatResult, embedResult] = await Promise.all([
        listModelsMutation.mutateAsync({ baseUrl: chatBase, apiKey: chatKey, service: 'chat' }),
        listModelsMutation.mutateAsync({ baseUrl: embedBase, apiKey: embedKey, service: 'embed' }),
      ]);
      setModelOptions({ chat: chatResult.models, embed: embedResult.models });
      const errors: string[] = [];
      if (!chatResult.ok) {
        errors.push(t('wizard.listModelsChatError', {
          error: chatResult.error ?? t('common.fetchFailed'),
        }));
      }
      if (!embedResult.ok) {
        errors.push(t('wizard.listModelsEmbedError', {
          error: embedResult.error ?? t('common.fetchFailed'),
        }));
      }
      setModelListError(
        errors.length > 0
          ? t('wizard.listModelsJoinManual', { errors: errors.join('；') })
          : null,
      );
    } catch (error: unknown) {
      const info = failWith(error, t('common.listModelsFailed'));
      if (info.status !== 401) {
        setModelListError(formatApiError(info, t('common.listModelsFailed')));
      }
    }
  };

  const probeEmbeddingDims = async (model: string): Promise<void> => {
    const data: WizardFormValues = form.getValues();
    const split: boolean = data.sameService === false;
    const baseUrl: string = split ? data.embedBaseUrl.trim() : data.baseUrl.trim();
    const apiKey: string = split ? data.embedApiKey.trim() : data.apiKey.trim();
    if (model.trim().length === 0 || baseUrl.length === 0) return;
    const signature: string = `${baseUrl}\u0000${apiKey}\u0000${model}`;
    if (lastEmbedProbeRef.current === signature) return;
    lastEmbedProbeRef.current = signature;
    setEmbedDimsError(null);
    setEmbedProbePending(true);
    try {
      const result: WizardEmbedProbeResult = await embedProbeMutation.mutateAsync({
        baseUrl,
        apiKey,
        embedModel: model,
      });
      if (result.ok && result.dims !== null) {
        setEmbedDimsByModel((previous: Map<string, number>) => {
          const next = new Map(previous);
          next.set(model, result.dims as number);
          return next;
        });
      } else {
        setEmbedDimsError(result.error ?? t('wizard.embedDimsNoResult'));
      }
    } catch (error: unknown) {
      const info = failWith(error, t('wizard.embedDimsFailed'));
      if (info.status !== 401) {
        setEmbedDimsError(formatApiError(info, t('wizard.embedDimsFailed')));
      }
    } finally {
      setEmbedProbePending(false);
    }
  };

  const syncAccounts = (next: WizardAccountRow[]): void => {
    setAccounts(next);
    setAccountErrors({});
    form.clearErrors('consoleUsers');
    const serialized: string = serializeAccounts(next);
    setAccountsJson(serialized);
    setAccountsJsonError(null);
    form.setValue('consoleUsers', serialized, { shouldValidate: false });
  };

  const syncAccountsFromJson = (text: string): void => {
    setAccountsJson(text);
    const parsed = parseAccountsJson(text, t);
    if (parsed.error !== null) {
      setAccountsJsonError(parsed.error);
      form.setValue('consoleUsers', text, { shouldValidate: false });
      return;
    }
    setAccountsJsonError(null);
    setAccounts(parsed.rows);
    setAccountErrors({});
    form.clearErrors('consoleUsers');
    form.setValue('consoleUsers', text, { shouldValidate: false });
  };

  const applyIssuesToForm = (issues: WizardIssue[]): void => {
    for (const issue of issues) {
      if (!FORM_FIELDS.includes(issue.field)) continue;
      form.setError(issue.field as keyof WizardFormValues, {
        type: 'server',
        message: issue.message,
      });
    }
  };

  const validateNow = async (): Promise<WizardValidateResult | null> => {
    if (probe === null || probeStale) {
      setStepError(t('wizard.validateNeedProbe'));
      return null;
    }
    if (probe.chat.ok === false || probe.embed.ok === false) {
      setStepError(t('wizard.validateProbeFailed'));
      return null;
    }
    try {
      const result = await validateMutation.mutateAsync({
        ...valuesOf(form.getValues()),
        modelDims: effectiveEmbedDims,
      });
      setValidation(result);
      return result;
    } catch (error) {
      const info = failWith(error, t('wizard.validateFailed'));
      if (info.status !== 401) {
        setStepError(formatApiError(info, t('wizard.validateFailed')));
      }
      return null;
    }
  };

  const handleNext = (event: React.MouseEvent<HTMLButtonElement>): void => {
    event.preventDefault();
    if (step >= WIZARD_STEP_COUNT - 1) return;
    setDirection('forward');
    setStepError(null);
    void (async (): Promise<void> => {
      const fields: (keyof WizardFormValues)[] = STEP_FIELDS[step] ?? [];
      if (fields.length > 0) {
        const ok: boolean = await form.trigger(fields);
        if (!ok) return;
      }

      // 第 1 步填完地址即进入模型步：自动检测一次，不用手点按钮
      if (step === 0) {
        setStep(1);
        void detectModels();
        return;
      }

      if (step === 1) {
        const result: WizardValidateResult | null = await validateNow();
        if (result !== null) setStep(2);
        return;
      }

      if (step === 2) {
        const result: WizardValidateResult | null = await validateNow();
        if (result === null) return;
        if (result.ok === false) {
          setStepError(t('wizard.validateNotOk'));
          return;
        }
        setStep(3);
        return;
      }

      if (step === 3) {
        if (accountsJsonError !== null) {
          setStepError(t('wizard.accountsJsonInvalid', { error: accountsJsonError }));
          return;
        }
        const accountCheck = validateAccountRows(accounts, t);
        if (!accountCheck.ok) {
          setAccountErrors(accountCheck.errors);
          setStepError(accountCheck.message ?? t('wizard.accountsFixFirst'));
          return;
        }
        const serialized: string = serializeAccounts(accounts);
        form.setValue('consoleUsers', serialized, { shouldValidate: false });
        const validConsoleUsers: boolean = await form.trigger('consoleUsers');
        if (!validConsoleUsers) {
          setStepError(t('wizard.accountsSerializeFailed'));
          return;
        }
        setStep(4);
        return;
      }

      setStep(step + 1);
    })();
  };

  const handleBack = (): void => {
    setDirection('back');
    setStepError(null);
    setSubmitError(null);
    setStep((value: number) => Math.max(0, value - 1));
  };

  const onSubmit = form.handleSubmit(async (data: WizardFormValues): Promise<void> => {
    if (step !== WIZARD_STEP_COUNT - 1) return;
    if (!confirmed) return;
    if (probe === null || probeStale || effectiveEmbedDims === null) {
      setStepError(t('wizard.dimsProbeStale'));
      setStep(1);
      return;
    }
    setStepError(null);
    setSubmitError(null);
    try {
      const result: WizardApplyResult = await applyMutation.mutateAsync({
        ...valuesOf(data),
        modelDims: effectiveEmbedDims,
      });
      setJustSaved(true);
      saveTimerRef.current = window.setTimeout(() => setApplyResult(result), 520);
    } catch (error) {
      const info: WizardErrorInfo = failWith(error, t('wizard.saveFailed'));
      if (info.status === 401) return;
      if (info.code === 'already_initialized') {
        setAlreadyInitialized(true);
        return;
      }
      applyIssuesToForm(info.issues);
      setSubmitError(info);
      if (info.code === 'dims_mismatch') {
        setStep(2);
        setValidation(null);
      }
    }
  });

  if (alreadyInitialized) {
    return (
      <WizardStage>
        <section className="flex flex-col gap-3 rounded-3xl border border-success/30 bg-success/5 p-6">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
            <h2 className="text-base font-medium">{t('wizard.doneTitle')}</h2>
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t('wizard.doneBody')}
          </p>
          <div>
            <Button type="button" onClick={() => navigate('/setup/health')}>
              {t('wizard.openHealth')}
            </Button>
          </div>
        </section>
      </WizardStage>
    );
  }

  if (applyResult !== null) {
    return (
      <WizardStage>
        <WizardDonePanel
          result={applyResult}
          onReload={() => window.location.reload()}
        />
      </WizardStage>
    );
  }

  if (!tokenReady) {
    return (
      <WizardStage>
        <header className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h1
              ref={titleRef}
              tabIndex={-1}
              className="rounded-sm font-serif text-[28px] font-semibold leading-[1.25] tracking-[-0.02em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <SplitText text={t('header.title')} />
            </h1>
            <WizardLanguageSwitch />
          </div>
          <p
            className="bd-reveal text-sm text-muted-foreground"
            style={{ '--bd-d': '120ms' } as CSSProperties}
          >
            {t('header.subtitleGate')}
          </p>
        </header>
        <SetupWizardTokenGate
          onUnlocked={() => {
            setTokenReady(true);
            setStepError(null);
          }}
          onInitialized={() => setAlreadyInitialized(true)}
        />
      </WizardStage>
    );
  }

  // 所有步骤共用一份口径：第 5 步不再读服务端「已保存配置」而丢掉本次探测结果
  const dims = resolveDisplayDims({
    statusDbDims: status.dims.db,
    statusModelDims: status.dims.model,
    probeModelDims: probedEmbedDims ?? autoEmbedDims,
    probeStale,
    validated: validation?.dims ?? null,
  });

  return (
    <WizardStage>
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-col gap-1.5">
            <h1
              ref={titleRef}
              tabIndex={-1}
              className="rounded-sm font-serif text-[28px] font-semibold leading-[1.25] tracking-[-0.02em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <SplitText text={t('header.title')} />
            </h1>
            <p
              className="bd-reveal text-sm text-muted-foreground"
              style={{ '--bd-d': '120ms' } as CSSProperties}
            >
              {t('header.subtitleSteps', {
                steps: String(WIZARD_STEP_COUNT),
                state: t(STATE_KEYS[status.state]),
              })}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <WizardLanguageSwitch />
            <span className="rounded-full border border-border bg-secondary/40 px-3 py-1 font-mono text-xs text-muted-foreground">
              {t(STATE_KEYS[status.state])}
            </span>
          </div>
        </div>
        <WizardProgress step={step} />
      </header>

      <Form {...form}>
        <form
          noValidate
          onSubmit={(event) => {
            if (step !== WIZARD_STEP_COUNT - 1) {
              event.preventDefault();
              return;
            }
            void onSubmit(event);
          }}
          className="flex flex-col gap-4"
        >
          <section className="flex flex-col gap-4 rounded-3xl border border-border bg-card p-6">
            <div className="flex flex-col gap-1">
              <h2 className="text-base font-medium">
                {t(WIZARD_STEPS[step].titleKey)}
              </h2>
              <p className="font-mono text-xs text-muted-foreground">
                {t(WIZARD_STEPS[step].summaryKey)}
              </p>
            </div>

            <div
              key={step}
              className="bd-wizard-step bd-step-in flex flex-col gap-4"
              style={
                { '--bd-step-x': direction === 'forward' ? '-16px' : '16px' } as CSSProperties
              }
            >
            {step === 0 ? (
              <>
                <FormField
                  control={form.control}
                  name="sameService"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between gap-4 rounded-2xl border border-border bg-secondary/20 p-4">
                      <div className="flex flex-col gap-0.5">
                        <FormLabel className="text-sm">{t('env.sameService')}</FormLabel>
                        <FormDescription>
                          {t('env.sameServiceHint')}
                        </FormDescription>
                      </div>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          aria-label={t('env.sameService')}
                          onCheckedChange={(checked: boolean) => {
                            field.onChange(checked);
                            if (!checked) {
                              if (form.getValues('embedBaseUrl').trim().length === 0) {
                                form.setValue('embedBaseUrl', form.getValues('baseUrl'));
                              }
                              if (form.getValues('embedApiKey').trim().length === 0) {
                                form.setValue('embedApiKey', form.getValues('apiKey'));
                              }
                            }
                          }}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />

                <div className="grid gap-4 md:grid-cols-2">
                  <FieldFeedback name="baseUrl">
                  <FormField
                    control={form.control}
                    name="baseUrl"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {watched.sameService
                            ? t('env.baseUrlSame')
                            : t('env.baseUrlSplit')}{' '}
                          <span aria-hidden="true" className="text-destructive">
                            *
                          </span>
                        </FormLabel>
                        <FormControl>
                          <Input
                            placeholder="https://your-llm-gateway/v1"
                            autoComplete="off"
                            spellCheck={false}
                            className="focus-visible:border-primary focus-visible:ring-primary/30"
                            {...field}
                          />
                        </FormControl>
                        <FormDescription>{t('env.baseUrlHint')}</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  </FieldFeedback>
                  <FieldFeedback name="apiKey">
                  <FormField
                    control={form.control}
                    name="apiKey"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {watched.sameService ? t('env.apiKeySame') : t('env.apiKeySplit')}
                        </FormLabel>
                        <FormControl>
                          <Input
                            type="password"
                            autoComplete="off"
                            spellCheck={false}
                            placeholder={t('env.apiKeyPlaceholder')}
                            className="focus-visible:border-primary focus-visible:ring-primary/30"
                            {...field}
                          />
                        </FormControl>
                        <FormDescription>{t('env.apiKeyHint')}</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  </FieldFeedback>
                </div>

                {!watched.sameService ? (
                  <div className="flex flex-col gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4">
                    <div>
                      <p className="text-sm font-medium">{t('env.embedService')}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {t('env.embedServiceHint')}
                      </p>
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                      <FieldFeedback name="embedBaseUrl">
                      <FormField
                        control={form.control}
                        name="embedBaseUrl"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>
                              {t('env.embedBaseUrl')}{' '}
                              <span aria-hidden="true" className="text-destructive">
                                *
                              </span>
                            </FormLabel>
                            <FormControl>
                              <Input
                                placeholder="https://your-embedding-gateway/v1"
                                autoComplete="off"
                                spellCheck={false}
                                className="focus-visible:border-primary focus-visible:ring-primary/30"
                                {...field}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      </FieldFeedback>
                      <FieldFeedback name="embedApiKey">
                      <FormField
                        control={form.control}
                        name="embedApiKey"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('env.embedApiKey')}</FormLabel>
                            <FormControl>
                              <Input
                                type="password"
                                autoComplete="off"
                                spellCheck={false}
                                placeholder={t('env.embedApiKeyPlaceholder')}
                                className="focus-visible:border-primary focus-visible:ring-primary/30"
                                {...field}
                              />
                            </FormControl>
                            <FormDescription>{t('env.embedApiKeyHint')}</FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      </FieldFeedback>
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}

            {step === 1 ? (
              <>
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">{t('models.heading')}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {t('models.autoHint')}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void detectModels()}
                    disabled={listModelsMutation.isPending}
                  >
                    {listModelsMutation.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    ) : (
                      <ListChecks className="h-3.5 w-3.5" aria-hidden />
                    )}
                    {listModelsMutation.isPending
                      ? t('models.detecting')
                      : t('models.detect')}
                  </Button>
                </div>

                {modelListError !== null ? (
                  <Notice tone="warn">{modelListError}</Notice>
                ) : null}

                <div className="grid gap-4 md:grid-cols-2">
                  <FieldFeedback name="chatModel">
                  <FormField
                    control={form.control}
                    name="chatModel"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {t('models.chatLabel')}{' '}
                          <span aria-hidden="true" className="text-destructive">
                            *
                          </span>
                        </FormLabel>
                        <FormControl>
                          <WizardModelCombobox
                            value={field.value}
                            options={modelOptions.chat}
                            placeholder="qwen2.5-32b-instruct"
                            ariaLabel={t('models.chatLabel')}
                            onChange={field.onChange}
                            onBlur={field.onBlur}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  </FieldFeedback>
                  <FieldFeedback name="embedModel">
                  <FormField
                    control={form.control}
                    name="embedModel"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {t('models.embedLabel')}{' '}
                          <span aria-hidden="true" className="text-destructive">
                            *
                          </span>
                        </FormLabel>
                        <FormControl>
                          <WizardModelCombobox
                            value={field.value}
                            options={modelOptions.embed}
                            dimsByModel={embedDimsByModel}
                            placeholder="bge-m3"
                            ariaLabel={t('models.embedLabel')}
                            onChange={field.onChange}
                            onBlur={field.onBlur}
                            onCommit={(model: string) => void probeEmbeddingDims(model)}
                          />
                        </FormControl>
                        <FormDescription>
                          {embedProbePending
                            ? t('models.probingDims')
                            : effectiveEmbedDims !== null
                              ? t('models.recommendedDims', {
                                  dims: String(effectiveEmbedDims),
                                })
                              : t('models.dimsHint')}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  </FieldFeedback>
                </div>

                {embedDimsError !== null ? (
                  <Notice tone="warn">{embedDimsError}</Notice>
                ) : null}

                {embedDimMismatch ? (
                  <Notice tone="warn">
                    {t('models.dimsMismatch', {
                      db: String(status.dims.db),
                      dims: String(effectiveEmbedDims),
                      tail:
                        status.hasBanks === true
                          ? t('models.mismatchHasBanks')
                          : status.hasBanks === false
                            ? t('models.mismatchNoBanks')
                            : t('models.mismatchUnknownBanks'),
                    })}
                  </Notice>
                ) : null}

                <WizardProbePanel
                  probe={probe}
                  pending={probeMutation.isPending}
                  stale={probeStale}
                  onRetry={runProbe}
                />
              </>
            ) : null}

            {step === 2 ? (
              <>
                <WizardDimensionPanel
                  dbDims={dims.db}
                  modelDims={dims.model}
                  match={dims.match}
                  guidance={validation?.dimsGuidance ?? null}
                  guidanceText={validation?.dimsGuidanceText ?? null}
                  banksCount={validation?.facts.banksCount ?? null}
                  needsBootstrap={status.needsBootstrap}
                  issues={validation?.issues ?? []}
                />
                <IssueList issues={validation?.issues ?? []} />
              </>
            ) : null}

            {step === 3 ? (
              <>
                <WizardAccountsEditor
                  rows={accounts}
                  errors={accountErrors}
                  jsonText={accountsJson}
                  jsonError={accountsJsonError}
                  onChangeRows={syncAccounts}
                  onChangeJson={syncAccountsFromJson}
                />
                {consoleUsersError !== null ? (
                  <Notice tone="error">{consoleUsersError}</Notice>
                ) : null}
                <Notice tone="warn">{t('accountsNotice')}</Notice>
              </>
            ) : null}

            {step === 4 ? (
              <div className="flex flex-col gap-3 text-sm leading-relaxed text-muted-foreground">
                <p>{t('options.intro')}</p>
                <ul className="flex flex-col gap-2 rounded-2xl border border-border bg-secondary/30 p-3">
                  <li>{t('options.itemDims')}</li>
                  <li>{t('options.itemNotify')}</li>
                  <li>{t('options.itemDatabase')}</li>
                </ul>
                {status.needsBootstrap ? (
                  <Notice tone="warn">{t('options.bootstrapWarning')}</Notice>
                ) : null}
                <p className="font-mono text-xs">
                  {t('options.dimsSummary', {
                    db:
                      dims.db === null
                        ? t('common.unknown')
                        : t('common.dimsValue', { dims: String(dims.db) }),
                    model:
                      dims.model === null
                        ? t('common.notProbed')
                        : t('options.modelDimsWithSource', {
                            dims: String(dims.model),
                            source:
                              dims.modelSource === null
                                ? t('common.unknownSource')
                                : t(DIMS_SOURCE_KEYS[dims.modelSource]),
                          }),
                  })}
                </p>
              </div>
            ) : null}

            {step === 5 ? (
              <div className="flex flex-col gap-4">
                <dl className="grid gap-2 rounded-2xl border border-border bg-secondary/30 p-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-0.5">
                    <dt className="font-mono text-xs text-muted-foreground">
                      {t('confirm.chatService')}
                    </dt>
                    <dd className="break-all font-mono text-xs">
                      {form.getValues().baseUrl}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="font-mono text-xs text-muted-foreground">
                      {t('confirm.chatApiKey')}
                    </dt>
                    <dd className="font-mono text-xs">
                      {form.getValues().apiKey.trim().length > 0
                        ? t('confirm.filledHidden')
                        : t('confirm.keepSavedKey')}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="font-mono text-xs text-muted-foreground">
                      {t('confirm.embedService')}
                    </dt>
                    <dd className="break-all font-mono text-xs">
                      {form.getValues().sameService
                        ? t('confirm.sameAsChat')
                        : form.getValues().embedBaseUrl}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="font-mono text-xs text-muted-foreground">
                      {t('confirm.embedApiKey')}
                    </dt>
                    <dd className="font-mono text-xs">
                      {form.getValues().sameService
                        ? t('confirm.sameAsChat')
                        : form.getValues().embedApiKey.trim().length > 0
                          ? t('confirm.filledHidden')
                          : t('confirm.keepSavedEmbedKey')}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="font-mono text-xs text-muted-foreground">
                      {t('confirm.chatModel')}
                    </dt>
                    <dd className="font-mono text-xs">{form.getValues().chatModel}</dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="font-mono text-xs text-muted-foreground">
                      {t('confirm.embedModel')}
                    </dt>
                    <dd className="font-mono text-xs">
                      {form.getValues().embedModel}
                      {effectiveEmbedDims !== null
                        ? t('confirm.dimsSuffix', {
                            dims: String(effectiveEmbedDims),
                          })
                        : ''}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="font-mono text-xs text-muted-foreground">
                      {t('confirm.accounts')}
                    </dt>
                    <dd className="font-mono text-xs">
                      {form.getValues().consoleUsers.trim().length > 0
                        ? t('confirm.filledHidden')
                        : t('confirm.unchanged')}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="font-mono text-xs text-muted-foreground">
                      {t('confirm.dimsConsistency')}
                    </dt>
                    <dd className="font-mono text-xs">
                      {dims.match === true
                        ? t('confirm.consistent')
                        : dims.match === false
                          ? t('confirm.inconsistent')
                          : t('confirm.incomparable')}
                    </dd>
                  </div>
                </dl>

                <div className="flex items-start gap-2">
                  {/* Radix 的 id 落在 button[role=checkbox] 上，原生 input 只是表单影子；
                      可访问名用 aria-labelledby 显式给，Space 由原生 button 语义处理 */}
                  <Checkbox
                    id="setup-wizard-confirm"
                    aria-labelledby="setup-wizard-confirm-label"
                    checked={confirmed}
                    onCheckedChange={(value) => setConfirmed(value === true)}
                  />
                  <Label
                    id="setup-wizard-confirm-label"
                    className="text-sm leading-relaxed"
                  >
                    {t('confirm.checkboxLabel')}
                  </Label>
                </div>
              </div>
            ) : null}
            </div>

            {stepError !== null ? <Notice tone="error">{stepError}</Notice> : null}

            {submitError !== null ? (
              <div className="flex flex-col gap-2">
                <Notice tone="error">
                  {formatApiError(submitError, t('wizard.saveFailed'))}
                </Notice>
                <IssueList issues={submitError.issues} />
              </div>
            ) : null}
          </section>

          <footer className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleBack}
              disabled={step === 0 || applyMutation.isPending}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
              {t('footer.prev')}
            </Button>

            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-muted-foreground">
                {step + 1} / {WIZARD_STEP_COUNT}
              </span>
              {step < WIZARD_STEP_COUNT - 1 ? (
                <Button
                  type="button"
                  onClick={handleNext}
                  className="transition-[background-color,box-shadow,transform] duration-150 ease-[var(--bd-ease)] active:scale-[0.99] active:[transition-duration:90ms]"
                  disabled={
                    probeMutation.isPending || validateMutation.isPending
                  }
                >
                  {validateMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : (
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  )}
                  {t('footer.next')}
                </Button>
              ) : (
                <Button
                  type="submit"
                  data-testid="wizard-submit"
                  className={`transition-[background-color,box-shadow,transform] duration-150 ease-[var(--bd-ease)] active:scale-[0.99] active:[transition-duration:90ms] ${
                    justSaved ? 'bd-flash-once' : ''
                  }`}
                  disabled={!confirmed || applyMutation.isPending || justSaved}
                >
                  {applyMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : justSaved ? (
                    <Check className="h-3.5 w-3.5" aria-hidden />
                  ) : (
                    <Save className="h-3.5 w-3.5" aria-hidden />
                  )}
                  {applyMutation.isPending
                    ? t('footer.saving')
                    : justSaved
                      ? t('footer.saved')
                      : t('footer.saveAndFinish')}
                </Button>
              )}
            </div>
          </footer>
        </form>
      </Form>

      <p className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
        {t('footer.securityNote')}
        <Link to="/setup/health" className="text-primary underline-offset-4 hover:underline">
          {t('footer.healthLink')}
        </Link>
      </p>

      {/* 技术细节：客户看不懂也不需要看懂，只在排障时用，不占首屏视线 */}
      <p
        className="break-words font-mono text-xs text-muted-foreground"
        title={t('footer.techTitle')}
      >
        {t('footer.techDetail', {
          missing:
            status.missing.length > 0
              ? status.missing.join('、')
              : t('footer.missingNone'),
        })}
      </p>
    </WizardStage>
  );
};

export default SetupWizardPage;
