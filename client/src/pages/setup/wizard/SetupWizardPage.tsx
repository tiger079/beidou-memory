import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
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
import {
  SETUP_STATE_LABELS,
  type SetupStatus,
} from '@shared/setup-status';
import {
  resolveDisplayDims,
  WIZARD_DIMS_SOURCE_LABELS,
  type WizardApplyResult,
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
import {
  useWizardApply,
  useWizardListModels,
  useWizardProbe,
  useWizardProbeEmbedding,
  useWizardValidate,
} from './use-setup-wizard';
import {
  createAccountRow,
  FORM_FIELDS,
  parseAccountsJson,
  serializeAccounts,
  signatureOf,
  STEP_FIELDS,
  validateAccountRows,
  valuesOf,
  wizardSchema,
  type WizardAccountRow,
  type WizardAccountRowErrors,
  type WizardFormValues,
} from './wizard-form';
import { WIZARD_STEPS, WIZARD_STEP_COUNT } from './wizard-steps';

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

  const form = useForm<WizardFormValues>({
    resolver: zodResolver(wizardSchema),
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
      setStepError('解锁已失效：请重新输入 token');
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
        const info = failWith(error, '模型探测失败');
        if (info.status !== 401) setStepError(formatApiError(info, '模型探测失败'));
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
      setModelListError('请先填写模型服务地址（拆分服务时两组都要填）');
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
        setModelListError(result.ok ? null : `${result.error ?? '获取模型列表失败'}，可手动输入`);
        return;
      }
      const [chatResult, embedResult] = await Promise.all([
        listModelsMutation.mutateAsync({ baseUrl: chatBase, apiKey: chatKey, service: 'chat' }),
        listModelsMutation.mutateAsync({ baseUrl: embedBase, apiKey: embedKey, service: 'embed' }),
      ]);
      setModelOptions({ chat: chatResult.models, embed: embedResult.models });
      const errors: string[] = [];
      if (!chatResult.ok) errors.push(`对话服务：${chatResult.error ?? '获取失败'}`);
      if (!embedResult.ok) errors.push(`嵌入服务：${embedResult.error ?? '获取失败'}`);
      setModelListError(errors.length > 0 ? `${errors.join('；')}，可手动输入` : null);
    } catch (error: unknown) {
      const info = failWith(error, '获取模型列表失败');
      if (info.status !== 401) setModelListError(formatApiError(info, '获取模型列表失败'));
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
        setEmbedDimsError(result.error ?? '无法探测该嵌入模型的维度');
      }
    } catch (error: unknown) {
      const info = failWith(error, '嵌入模型维度探测失败');
      if (info.status !== 401) setEmbedDimsError(formatApiError(info, '嵌入模型维度探测失败'));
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
    const parsed = parseAccountsJson(text);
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
      setStepError('请先完成一次连接测试（模型冷启动可能需要十几秒）');
      return null;
    }
    if (probe.chat.ok === false || probe.embed.ok === false) {
      setStepError('连接测试未通过：请按提示修正地址/模型/密钥后重试');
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
      const info = failWith(error, '配置校验失败');
      if (info.status !== 401) setStepError(formatApiError(info, '配置校验失败'));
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
          setStepError('校验未通过：请先处理上方列出的问题');
          return;
        }
        setStep(3);
        return;
      }

      if (step === 3) {
        if (accountsJsonError !== null) {
          setStepError(`高级 JSON 未修正：${accountsJsonError}`);
          return;
        }
        const accountCheck = validateAccountRows(accounts);
        if (!accountCheck.ok) {
          setAccountErrors(accountCheck.errors);
          setStepError(accountCheck.message ?? '请先修正账号表单');
          return;
        }
        const serialized: string = serializeAccounts(accounts);
        form.setValue('consoleUsers', serialized, { shouldValidate: false });
        const validConsoleUsers: boolean = await form.trigger('consoleUsers');
        if (!validConsoleUsers) {
          setStepError('账号序列化后未通过校验，请检查表单');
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
      setStepError('模型维度探测已过期，请回到「模型」步骤重新测试');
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
      const info: WizardErrorInfo = failWith(error, '保存配置失败');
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
            <h2 className="text-base font-medium">已完成初始化</h2>
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">
            本部署已经完成安装向导，不能重复提交。改配置请编辑容器的
            `/app/config/runtime.env` 后重启；日常检查请到部署体检。
          </p>
          <div>
            <Button type="button" onClick={() => navigate('/setup/health')}>
              打开部署体检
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
          <h1
            ref={titleRef}
            tabIndex={-1}
            className="rounded-sm font-serif text-[28px] font-semibold leading-[1.25] tracking-[-0.02em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <SplitText text="安装向导" />
          </h1>
          <p
            className="bd-reveal text-sm text-muted-foreground"
            style={{ '--bd-d': '120ms' } as CSSProperties}
          >
            自部署首次启动的配置入口 · 需要安装 token 解锁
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
              <SplitText text="安装向导" />
            </h1>
            <p
              className="bd-reveal text-sm text-muted-foreground"
              style={{ '--bd-d': '120ms' } as CSSProperties}
            >
              首次部署，{WIZARD_STEP_COUNT} 步完成配置 · 当前
              {SETUP_STATE_LABELS[status.state]}
            </p>
          </div>
          <span className="rounded-full border border-border bg-secondary/40 px-3 py-1 font-mono text-xs text-muted-foreground">
            {SETUP_STATE_LABELS[status.state]}
          </span>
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
              <h2 className="text-base font-medium">{WIZARD_STEPS[step].title}</h2>
              <p className="font-mono text-xs text-muted-foreground">
                {WIZARD_STEPS[step].summary}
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
                        <FormLabel className="text-sm">与对话模型使用同一服务</FormLabel>
                        <FormDescription>
                          关闭后可分别填写对话与嵌入服务的地址、密钥。
                        </FormDescription>
                      </div>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          aria-label="与对话模型使用同一服务"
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
                          {watched.sameService ? '模型服务地址' : '对话模型服务地址'}{' '}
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
                        <FormDescription>
                          OpenAI 兼容根地址（含 /v1），不要带 /chat/completions。
                        </FormDescription>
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
                          {watched.sameService ? 'API Key' : '对话模型 API Key'}
                        </FormLabel>
                        <FormControl>
                          <Input
                            type="password"
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="留空 = 无鉴权（vLLM/Ollama）或沿用已保存密钥"
                            className="focus-visible:border-primary focus-visible:ring-primary/30"
                            {...field}
                          />
                        </FormControl>
                        <FormDescription>
                          自部署 vLLM/Ollama 等无鉴权服务可留空；页面不回显已保存的密钥。
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  </FieldFeedback>
                </div>

                {!watched.sameService ? (
                  <div className="flex flex-col gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4">
                    <div>
                      <p className="text-sm font-medium">嵌入模型服务</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        与对话服务分开部署时填写；留空会回落到对话服务。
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
                              嵌入模型服务地址{' '}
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
                            <FormLabel>嵌入模型 API Key</FormLabel>
                            <FormControl>
                              <Input
                                type="password"
                                autoComplete="off"
                                spellCheck={false}
                                placeholder="留空 = 无鉴权或沿用已保存密钥"
                                className="focus-visible:border-primary focus-visible:ring-primary/30"
                                {...field}
                              />
                            </FormControl>
                            <FormDescription>
                              与对话服务不同密钥时填写；无鉴权服务可留空。
                            </FormDescription>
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
                    <p className="text-sm font-medium">模型</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      进入本步已自动检测服务端可用模型，也可手动填写或重新检测；嵌入模型选中后会自动探测推荐维度。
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
                    {listModelsMutation.isPending ? '检测中…' : '自动检测可用模型'}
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
                          对话模型{' '}
                          <span aria-hidden="true" className="text-destructive">
                            *
                          </span>
                        </FormLabel>
                        <FormControl>
                          <WizardModelCombobox
                            value={field.value}
                            options={modelOptions.chat}
                            placeholder="qwen2.5-32b-instruct"
                            ariaLabel="对话模型"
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
                          嵌入模型{' '}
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
                            ariaLabel="嵌入模型"
                            onChange={field.onChange}
                            onBlur={field.onBlur}
                            onCommit={(model: string) => void probeEmbeddingDims(model)}
                          />
                        </FormControl>
                        <FormDescription>
                          {embedProbePending
                            ? '正在探测推荐维度…'
                            : effectiveEmbedDims !== null
                              ? `推荐维度 ${String(effectiveEmbedDims)}`
                              : '选择后会自动调用一次 /embeddings 探测维度。'}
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
                    当前库列是 {String(status.dims.db)} 维，嵌入模型推荐{' '}
                    {String(effectiveEmbedDims)} 维。以模型维度为准需要重建数据卷；
                    {status.hasBanks === true
                      ? '库内已有记忆库，不能直接重建，需迁移 embedding 列。'
                      : status.hasBanks === false
                        ? '当前库内还没有记忆库，可改 LLM_EMBED_DIMS 后重建。'
                        : '当前无法确认库内是否有数据，请先确认后再决定重建或迁移。'}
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
                <Notice tone="warn">
                  账号会以明文口令或 passwordHash 写入容器内
                  `/app/config/runtime.env`（0600）。不要把本页内容贴到聊天或工单里。
                </Notice>
              </>
            ) : null}

            {step === 4 ? (
              <div className="flex flex-col gap-3 text-sm leading-relaxed text-muted-foreground">
                <p>
                  同服务写入 5 个键：`LLM_BASE_URL`、`LLM_API_KEY`、`LLM_CHAT_MODEL`、
                  `LLM_EMBED_MODEL`、`CONSOLE_USERS`；拆分服务再写
                  `LLM_EMBED_BASE_URL`、`LLM_EMBED_API_KEY`。以下配置**不在本页修改**：
                </p>
                <ul className="flex flex-col gap-2 rounded-2xl border border-border bg-secondary/30 p-3">
                  <li>
                    · `LLM_EMBED_DIMS` / `EMBED_ANN_SHADOW`：属建库期配置，只能改
                    `deploy/docker/.env` 并重建数据卷（db 容器 initdb 按它渲染建库 SQL）。
                  </li>
                  <li>
                    · `NOTIFY_WEBHOOK_URL` / `OPENAPI_API_KEYS`：可稍后直接编辑容器内
                    `/app/config/runtime.env` 并重启 app 容器。
                  </li>
                  <li>
                    · `DATABASE_URL` / 端口 / `PLATFORM_RUNTIME`：由 compose 派生，
                    运行期改写会造成两种形态语义分裂，向导拒绝写入。
                  </li>
                </ul>
                {status.needsBootstrap ? (
                  <Notice tone="warn">
                    当前库结构不完整（banks 表不存在）：先确认 db 容器 initdb 成功，
                    否则向导完成后业务接口仍会失败。
                  </Notice>
                ) : null}
                <p className="font-mono text-xs">
                  维度：库列 {dims.db === null ? '未知' : `${String(dims.db)} 维`} · 模型{' '}
                  {dims.model === null
                    ? '未探测'
                    : `${String(dims.model)} 维（${
                        dims.modelSource === null
                          ? '未知来源'
                          : WIZARD_DIMS_SOURCE_LABELS[dims.modelSource]
                      }）`}
                </p>
              </div>
            ) : null}

            {step === 5 ? (
              <div className="flex flex-col gap-4">
                <dl className="grid gap-2 rounded-2xl border border-border bg-secondary/30 p-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-0.5">
                    <dt className="font-mono text-xs text-muted-foreground">对话服务</dt>
                    <dd className="break-all font-mono text-xs">
                      {form.getValues().baseUrl}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="font-mono text-xs text-muted-foreground">对话 API Key</dt>
                    <dd className="font-mono text-xs">
                      {form.getValues().apiKey.trim().length > 0
                        ? '本次填写（已隐藏）'
                        : '沿用已保存密钥（不回显）'}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="font-mono text-xs text-muted-foreground">嵌入服务</dt>
                    <dd className="break-all font-mono text-xs">
                      {form.getValues().sameService
                        ? '与对话服务相同'
                        : form.getValues().embedBaseUrl}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="font-mono text-xs text-muted-foreground">嵌入 API Key</dt>
                    <dd className="font-mono text-xs">
                      {form.getValues().sameService
                        ? '与对话服务相同'
                        : form.getValues().embedApiKey.trim().length > 0
                          ? '本次填写（已隐藏）'
                          : '沿用已保存嵌入密钥（不回显）'}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="font-mono text-xs text-muted-foreground">对话模型</dt>
                    <dd className="font-mono text-xs">{form.getValues().chatModel}</dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="font-mono text-xs text-muted-foreground">嵌入模型</dt>
                    <dd className="font-mono text-xs">
                      {form.getValues().embedModel}
                      {effectiveEmbedDims !== null
                        ? ` · 推荐维度 ${String(effectiveEmbedDims)}`
                        : ''}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="font-mono text-xs text-muted-foreground">账号</dt>
                    <dd className="font-mono text-xs">
                      {form.getValues().consoleUsers.trim().length > 0
                        ? '本次填写（已隐藏）'
                        : '不改动'}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="font-mono text-xs text-muted-foreground">维度一致性</dt>
                    <dd className="font-mono text-xs">
                      {dims.match === true
                        ? '一致'
                        : dims.match === false
                          ? '不一致（会被拦截）'
                          : '无法比对'}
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
                    我确认以上配置写入容器内 `/app/config/runtime.env`，并知道需要重启
                    app 容器才生效。
                  </Label>
                </div>
              </div>
            ) : null}
            </div>

            {stepError !== null ? <Notice tone="error">{stepError}</Notice> : null}

            {submitError !== null ? (
              <div className="flex flex-col gap-2">
                <Notice tone="error">
                  {formatApiError(submitError, '保存配置失败')}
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
              上一步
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
                  下一步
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
                    ? '保存中…'
                    : justSaved
                      ? '已保存'
                      : '保存并完成'}
                </Button>
              )}
            </div>
          </footer>
        </form>
      </Form>

      <p className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
        本页不回显 token 与 API Key；写操作只落白名单键（同服务 5 个 / 拆分 7 个）。
        <Link to="/setup/health" className="text-primary underline-offset-4 hover:underline">
          部署体检
        </Link>
      </p>

      {/* 技术细节：客户看不懂也不需要看懂，只在排障时用，不占首屏视线 */}
      <p
        className="break-words font-mono text-xs text-muted-foreground"
        title="接口与缺配置键，仅供排障"
      >
        技术细节：POST /api/setup/wizard · 缺配置：
        {status.missing.length > 0 ? status.missing.join('、') : '无'}
      </p>
    </WizardStage>
  );
};

export default SetupWizardPage;
