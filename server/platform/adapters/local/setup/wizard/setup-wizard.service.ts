import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import type { SetupDimsStatus } from '@shared/setup-status';
import {
  WIZARD_RESTART_HINT,
  type WizardApplyRequest,
  type WizardApplyResult,
  type WizardDbFacts,
  type WizardEmbedProbeResult,
  type WizardIssue,
  type WizardModelsResult,
  type WizardProbeResult,
  type WizardProbeStep,
  type WizardValidateRequest,
  type WizardValidateResult,
} from '@shared/setup-wizard';
import {
  listModelsWithConfig,
  probeEmbeddingWithConfig,
  probeWithConfig,
  type ConfiguredProbeResult,
  type ProbeConfig,
} from '../checks/setup-model-probe';
import { autoRestartMode, planAutoRestart, scheduleAutoRestart, type AutoRestartPlan } from '../auto-restart';
import { type SetupDbFacts, SETUP_DB_FACTS_PORT } from '../setup-db-facts';
import {
  configRevOf,
  loadRuntimeEnv,
  readRuntimeEnvValues,
  writeRuntimeEnvValues,
} from '../runtime-env';
import {
  clearSetupToken,
  currentConfigRev,
  effectiveSetupState,
  ensureSessionSecret,
  readSetupToken,
  wizardDisabled,
  writeSetupState,
} from '../setup-state';
import {
  SETUP_TOKEN_HEADER,
  WizardAttemptLimiter,
  decideWizardAccess,
  type WizardAccessDecision,
} from './setup-wizard.guard';
import { validateWizardValues, type WizardValidationOutcome } from './setup-wizard.validate';
import { samplePasswordMessage, samplePasswordNamesOf } from '@shared/sample-secret';

const logger = new Logger('SetupWizard');

/** 向导允许修改的配置键（其余键改不了，也绝不接受请求体里硬塞） */
export const WIZARD_WRITABLE_KEYS = [
  'LLM_BASE_URL',
  'LLM_API_KEY',
  'LLM_EMBED_BASE_URL',
  'LLM_EMBED_API_KEY',
  'LLM_CHAT_MODEL',
  'LLM_EMBED_MODEL',
  'CONSOLE_USERS',
] as const;

/** 明确拒绝：维度/影子列属建库期配置，向导改了只会造成两侧不一致 */
export const WIZARD_DENIED_BODY_KEYS = ['LLM_EMBED_DIMS', 'EMBED_ANN_SHADOW'] as const;

function textOf(value: string | undefined): string {
  return (value ?? '').trim();
}

/** 密钥掩码：只露前 3 后 4，长度不足时全遮 */
export function maskSecret(secret: string): string {
  const value: string = secret.trim();
  if (value.length === 0) return '';
  if (value.length <= 10) return '****';
  return `${value.slice(0, 3)}…${value.slice(-4)}`;
}

function toastOf(
  decision: Extract<WizardAccessDecision, { allowed: false }>,
): HttpException {
  const body: Record<string, unknown> = {
    code: decision.code,
    message: decision.message,
  };
  if (decision.retryAfterMs !== undefined) body.retryAfterMs = decision.retryAfterMs;
  if (decision.status === 401) return new HttpException(body, 401);
  if (decision.status === 403) return new HttpException(body, 403);
  if (decision.status === 409) return new HttpException(body, 409);
  if (decision.status === 429) return new HttpException(body, 429);
  return new HttpException(body, 503);
}

function stepOf(
  source: {
    ok: boolean;
    status: number | null;
    latencyMs: number | null;
    error: string | null;
    errorKind: WizardProbeStep['errorKind'];
  },
  baseUrl: string,
): WizardProbeStep {
  return {
    ok: source.ok,
    status: source.status,
    latencyMs: source.latencyMs,
    error: source.error,
    errorKind: source.errorKind,
    baseUrl,
  };
}

/** 拆分服务的单一判定：显式 sameService=false，或旧请求带了 embedBaseUrl。 */
export function splitServiceOf(input: { sameService?: boolean; embedBaseUrl?: string }): boolean {
  return input.sameService === false || textOf(input.embedBaseUrl).length > 0;
}

function issueSummary(issues: WizardIssue[]): string {
  const errors: WizardIssue[] = issues.filter(
    (item: WizardIssue): boolean => item.level === 'error',
  );
  return errors.map((item: WizardIssue): string => item.message).join('；');
}

/**
 * 安装向导后端（自部署专属）。
 *
 * 三段式：`probe-model`（探）→ `validate`（判）→ `apply`（落）。分开的理由是
 * 用户要在「模型连不上」与「维度不匹配」之间看到不同提示，一次提交给一句话
 * "失败了" 只会让人翻日志。
 *
 * 安全边界：
 * - 解锁靠 URL token（`SETUP_URL_TOKEN` 或首启落盘的容器内 `/app/config/setup-token`，
 *   宿主机读不了：`docker exec <app容器名> cat /app/config/setup-token`）；
 * - 失败 6 次锁 30 分钟（`SETUP_WIZARD_MAX_ATTEMPTS` / `SETUP_WIZARD_LOCK_MS`）；
 * - 响应里永不含 `apiKey`，只回掩码；
 * - 写盘只走白名单 `WIZARD_WRITABLE_KEYS`。
 */
@Injectable()
export class SetupWizardService {
  readonly limiter = new WizardAttemptLimiter();

  constructor(
    @Inject(SETUP_DB_FACTS_PORT) private readonly readFacts: () => Promise<SetupDbFacts>,
  ) {}

  /** 解锁与状态闸门；不通过直接抛（401/403/409/429/503） */
  checkAccess(ip: string, tokenHeader: string | undefined): void {
    const expected: string =
      (process.env.SETUP_URL_TOKEN ?? '').trim() || (readSetupToken() ?? '');
    const retryAfterMs: number = this.limiter.remainingLockMs(ip);
    const decision: WizardAccessDecision = decideWizardAccess({
      wizardDisabled: wizardDisabled(),
      // 绕过 2 秒缓存：initialize 后立刻重复 apply 必须 409，不能被缓存误判成未解锁
      state: effectiveSetupState(),
      tokenHeader,
      expectedToken: expected.length > 0 ? expected : null,
      locked: retryAfterMs > 0,
      retryAfterMs,
    });

    if (decision.allowed === true) {
      this.limiter.reset(ip);
      return;
    }
    if (decision.status === 401) {
      const limited = this.limiter.fail(ip);
      logger.warn(
        `[setup] 向导解锁失败（来源 ${ip}，${decision.code}）；${limited.locked ? '已锁定' : '累计失败中'}`,
      );
      if (limited.locked) {
        throw new HttpException(
          {
            code: 'too_many_attempts',
            message: `解锁失败次数过多，请 ${String(
              Math.max(1, Math.ceil(limited.retryAfterMs / 60000)),
            )} 分钟后再试`,
            retryAfterMs: limited.retryAfterMs,
          },
          429,
        );
      }
    }
    throw toastOf(decision);
  }

  savedApiKey(): string {
    const fromFile: string = textOf(readRuntimeEnvValues().get('LLM_API_KEY'));
    if (fromFile.length > 0) return fromFile;
    return textOf(process.env.LLM_API_KEY);
  }

  /** 拆分服务时嵌入密钥独立；未配置则回落到对话密钥，保持旧部署兼容。 */
  savedEmbedApiKey(): string {
    const fromFile: string = textOf(readRuntimeEnvValues().get('LLM_EMBED_API_KEY'));
    if (fromFile.length > 0) return fromFile;
    return textOf(process.env.LLM_EMBED_API_KEY) || this.savedApiKey();
  }

  private probeConfigOf(
    input: WizardApplyRequest | WizardValidateRequest,
    apiKey: string,
    embedApiKey: string,
    split: boolean,
  ): ProbeConfig {
    const baseUrl: string = textOf(input.baseUrl).replace(/\/+$/u, '');
    return {
      baseUrl,
      apiKey,
      embedBaseUrl: split
        ? textOf(input.embedBaseUrl).replace(/\/+$/u, '')
        : baseUrl,
      embedApiKey: split ? embedApiKey : apiKey,
      chatModel: textOf(input.chatModel),
      embedModel: textOf(input.embedModel),
    };
  }

  async probe(input: WizardApplyRequest): Promise<WizardProbeResult> {
    const saved: string = this.savedApiKey();
    const inputKey: string = textOf(input.apiKey);
    const apiKey: string = inputKey.length > 0 ? inputKey : saved;
    const split: boolean = splitServiceOf(input);
    const savedEmbed: string = this.savedEmbedApiKey();
    const inputEmbedKey: string = textOf(input.embedApiKey);
    const embedApiKey: string = split
      ? (inputEmbedKey.length > 0 ? inputEmbedKey : savedEmbed)
      : apiKey;
    const source: 'request' | 'saved' | 'none' =
      inputKey.length > 0 ? 'request' : saved.length > 0 ? 'saved' : 'none';
    const embedSource: 'request' | 'saved' | 'none' = split
      ? (inputEmbedKey.length > 0 ? 'request' : savedEmbed.length > 0 ? 'saved' : 'none')
      : source;

    const cfg: ProbeConfig = this.probeConfigOf(input, apiKey, embedApiKey, split);
    if (cfg.baseUrl.length === 0 || cfg.chatModel.length === 0 || cfg.embedModel.length === 0) {
      throw new BadRequestException({
        code: 'invalid_values',
        message: '模型服务地址、对话模型、嵌入模型都不能为空',
      });
    }
    if (split && cfg.embedBaseUrl.length === 0) {
      throw new BadRequestException({
        code: 'invalid_values',
        message: '嵌入模型服务地址不能为空（关闭「同一服务」后必须单独填写）',
      });
    }
    if (!/^https?:\/\//iu.test(cfg.baseUrl)) {
      throw new BadRequestException({
        code: 'invalid_values',
        message: '对话模型服务地址必须以 http:// 或 https:// 开头',
      });
    }
    if (!/^https?:\/\//iu.test(cfg.embedBaseUrl)) {
      throw new BadRequestException({
        code: 'invalid_values',
        message: '嵌入模型服务地址必须以 http:// 或 https:// 开头',
      });
    }

    const result: ConfiguredProbeResult = await probeWithConfig(cfg);
    logger.log(
      `[setup] 模型探测：chat=${result.chat.ok ? 'ok' : (result.chat.error ?? 'fail')} ` +
        `embed=${result.embed.ok ? `${String(result.embed.dims ?? 0)} 维` : (result.embed.error ?? 'fail')}`,
    );

    return {
      chat: { ...stepOf(result.chat, cfg.baseUrl), model: cfg.chatModel },
      embed: {
        ...stepOf(result.embed, cfg.embedBaseUrl),
        model: cfg.embedModel,
        dims: result.embed.dims ?? null,
      },
      keyHint: {
        unlocked: true,
        source,
        masked: maskSecret(apiKey),
      },
      embedKeyHint: {
        unlocked: true,
        source: embedSource,
        masked: maskSecret(embedApiKey),
      },
      probedAt: new Date().toISOString(),
    };
  }

  /** 第 2 步：从服务端取模型列表，避免浏览器受 CORS 限制。 */
  async listModels(input: {
    baseUrl: string;
    apiKey?: string;
    service?: 'chat' | 'embed';
  }): Promise<WizardModelsResult> {
    const baseUrl: string = textOf(input.baseUrl).replace(/\/+$/u, '');
    if (baseUrl.length === 0) {
      throw new BadRequestException({
        code: 'invalid_values',
        message: '模型服务地址不能为空',
      });
    }
    if (!/^https?:\/\//iu.test(baseUrl)) {
      throw new BadRequestException({
        code: 'invalid_values',
        message: '模型服务地址必须以 http:// 或 https:// 开头',
      });
    }
    const inputKey: string = textOf(input.apiKey);
    const savedKey: string = input.service === 'embed'
      ? this.savedEmbedApiKey()
      : this.savedApiKey();
    const apiKey: string = inputKey.length > 0 ? inputKey : savedKey;
    return listModelsWithConfig({ baseUrl, apiKey });
  }

  /** 第 2 步：选中嵌入模型后只探一次 /embeddings，返回推荐维度。 */
  async probeEmbedding(input: {
    baseUrl: string;
    apiKey?: string;
    embedModel: string;
  }): Promise<WizardEmbedProbeResult> {
    const baseUrl: string = textOf(input.baseUrl).replace(/\/+$/u, '');
    const model: string = textOf(input.embedModel);
    if (baseUrl.length === 0 || model.length === 0) {
      throw new BadRequestException({
        code: 'invalid_values',
        message: '嵌入服务地址与嵌入模型都不能为空',
      });
    }
    if (!/^https?:\/\//iu.test(baseUrl)) {
      throw new BadRequestException({
        code: 'invalid_values',
        message: '嵌入服务地址必须以 http:// 或 https:// 开头',
      });
    }
    const inputKey: string = textOf(input.apiKey);
    const apiKey: string = inputKey.length > 0 ? inputKey : this.savedEmbedApiKey();
    const cfg: ProbeConfig = {
      baseUrl,
      apiKey,
      embedBaseUrl: baseUrl,
      embedApiKey: apiKey,
      chatModel: '',
      embedModel: model,
    };
    const result = await probeEmbeddingWithConfig(cfg);
    return {
      ...stepOf(result, baseUrl),
      model,
      dims: result.dims ?? null,
    };
  }

  async validate(input: WizardValidateRequest): Promise<WizardValidateResult> {
    const facts: SetupDbFacts = await this.readFacts();
    const dbFacts: WizardDbFacts = {
      banksExists: facts.banksExists,
      banksCount: facts.bankCount,
      dbDims: facts.dbDims,
    };
    const outcome: WizardValidationOutcome = validateWizardValues({
      values: input,
      facts: dbFacts,
      modelDims: input.modelDims ?? null,
      savedApiKey: this.savedApiKey().length > 0,
      savedEmbedApiKey: this.savedEmbedApiKey().length > 0,
    });
    const dims: SetupDimsStatus = outcome.dims;
    return {
      ok: outcome.issues.every((item: WizardIssue): boolean => item.level !== 'error'),
      issues: outcome.issues,
      dims,
      dimsGuidance: outcome.dimsGuidance,
      dimsGuidanceText: outcome.dimsGuidanceText,
      configRev: currentConfigRev(),
      facts: dbFacts,
    };
  }

  async apply(input: WizardApplyRequest): Promise<WizardApplyResult> {
    // 与守卫双保险：并发两次 apply 时第二次必须 409，且不要求 token
    if (effectiveSetupState() === 'initialized') {
      throw new ConflictException({
        code: 'already_initialized',
        message: '已完成初始化，不能重复提交（改配置请编辑 config/runtime.env 后重启）',
      });
    }

    const denied: string[] = WIZARD_DENIED_BODY_KEYS.filter(
      (key: string): boolean => key in (input as object),
    );
    if (denied.length > 0) {
      throw new BadRequestException({
        code: 'denied_key',
        message: `${denied.join(' / ')} 属建库期配置，向导不接受：请改 deploy/docker/.env 后重建数据卷`,
      });
    }

    const saved: string = this.savedApiKey();
    const inputKey: string = textOf(input.apiKey);
    const apiKey: string = inputKey.length > 0 ? inputKey : saved;
    const split: boolean = splitServiceOf(input);
    const savedEmbed: string = this.savedEmbedApiKey();
    const inputEmbedKey: string = textOf(input.embedApiKey);
    const embedApiKey: string = split
      ? (inputEmbedKey.length > 0 ? inputEmbedKey : savedEmbed)
      : apiKey;
    const cfg: ProbeConfig = this.probeConfigOf(input, apiKey, embedApiKey, split);

    const facts: SetupDbFacts = await this.readFacts();
    const dbFacts: WizardDbFacts = {
      banksExists: facts.banksExists,
      banksCount: facts.bankCount,
      dbDims: facts.dbDims,
    };

    // 没给维度就自己探一次：不能因为前端漏传就跳过维度闸门
    let modelDims: number | null = input.modelDims ?? null;
    if (modelDims === null) {
      if (cfg.baseUrl.length === 0 || cfg.embedModel.length === 0) {
        throw new BadRequestException({
          code: 'validation_failed',
          message: '模型服务地址与嵌入模型不能为空',
        });
      }
      const probed: ConfiguredProbeResult = await probeWithConfig(cfg);
      if (!probed.embed.ok || probed.embed.dims === null) {
        throw new BadRequestException({
          code: 'model_unreachable',
          message: `嵌入模型探测失败，无法确认维度：${probed.embed.error ?? '未知原因'}`,
        });
      }
      modelDims = probed.embed.dims;
    }

    const outcome: WizardValidationOutcome = validateWizardValues({
      values: input,
      facts: dbFacts,
      modelDims,
      savedApiKey: saved.length > 0,
      savedEmbedApiKey: savedEmbed.length > 0,
    });
    const errors: WizardIssue[] = outcome.issues.filter(
      (item: WizardIssue): boolean => item.level === 'error',
    );
    if (errors.length > 0) {
      if (outcome.dimsGuidance !== null) {
        throw new ConflictException({
          code: 'dims_mismatch',
          message: outcome.dimsGuidanceText ?? issueSummary(outcome.issues),
          guidance: outcome.dimsGuidance,
          issues: outcome.issues,
        });
      }
      throw new BadRequestException({
        code: 'validation_failed',
        message: issueSummary(outcome.issues),
        issues: outcome.issues,
      });
    }

    // 再兜一道：校验层已拦示例口令，但这里紧贴写盘，宁可多一次扫描也不允许
    // 保存一个「重启就起不来」的值（v1.90.1 事故：token 已销毁，用户被卡死）
    const sampleNames: string[] = samplePasswordNamesOf(outcome.normalized.consoleUsers ?? '');
    if (sampleNames.length > 0) {
      const message: string = samplePasswordMessage(sampleNames);
      throw new BadRequestException({
        code: 'sample_password',
        message,
        issues: [
          { field: 'consoleUsers', level: 'error', code: 'sample_password', message },
        ],
      });
    }

    // SESSION_SECRET 必须在写盘前就位（它是运行时必需项，且写一次就不再变）
    ensureSessionSecret();

    const patch: Record<string, string> = {
      LLM_BASE_URL: outcome.normalized.baseUrl,
      LLM_API_KEY: apiKey,
      LLM_CHAT_MODEL: outcome.normalized.chatModel,
      LLM_EMBED_MODEL: outcome.normalized.embedModel,
    };
    if (split) {
      patch.LLM_EMBED_BASE_URL = outcome.normalized.embedBaseUrl;
      patch.LLM_EMBED_API_KEY = embedApiKey;
    }
    if (outcome.normalized.consoleUsers !== null) {
      patch.CONSOLE_USERS = outcome.normalized.consoleUsers;
    }
    for (const key of Object.keys(patch)) {
      if (!(WIZARD_WRITABLE_KEYS as readonly string[]).includes(key)) {
        throw new InternalServerErrorException({
          code: 'denied_key',
          message: `内部错误：不允许写入 ${key}`,
        });
      }
    }

    const merged: Map<string, string> = readRuntimeEnvValues();
    if (!split) {
      // 从拆分服务切回同一服务时，旧的自定义嵌入键必须移除，否则会继续覆盖 fallback。
      merged.delete('LLM_EMBED_BASE_URL');
      merged.delete('LLM_EMBED_API_KEY');
    }
    for (const [key, value] of Object.entries(patch)) merged.set(key, value);
    const configRev: string = configRevOf(merged);
    merged.set('CONFIG_REV', configRev);
    writeRuntimeEnvValues(merged);

    // 回读校验：写盘成功 ≠ 读回一致（编码/权限/并发写都可能毁掉配置）
    const readBack: Map<string, string> = readRuntimeEnvValues();
    const mismatched: string[] = Object.entries(patch)
      .filter(([key, value]: [string, string]): boolean => (readBack.get(key) ?? '') !== value)
      .map(([key]: [string, string]): string => key);
    if (mismatched.length > 0 || (readBack.get('CONFIG_REV') ?? '') !== configRev) {
      throw new InternalServerErrorException({
        code: 'write_verify_failed',
        message: `runtime.env 回读不一致（${mismatched.join(', ') || 'CONFIG_REV'}），请检查 config 目录权限后重试`,
      });
    }

    loadRuntimeEnv();
    writeSetupState({
      state: 'initialized',
      completedAt: new Date().toISOString(),
      configRev,
      wizardVersion: 'v1.91.0',
    });
    clearSetupToken();

    // 自己退出、交给容器重启策略：普通部署者不会敲 docker 命令
    const restartPlan: AutoRestartPlan = planAutoRestart(autoRestartMode());
    scheduleAutoRestart(restartPlan);

    logger.warn(
      `[setup] 安装向导完成初始化：写入 ${Object.keys(patch).sort().join(', ')}（configRev=${configRev}），` +
        (restartPlan.auto
          ? `进程即将退出，由容器重启策略拉起新进程使配置生效（${String(restartPlan.delayMs)}ms 后）`
          : `请执行 ${WIZARD_RESTART_HINT} 让 db 侧与进程环境完全一致`),
    );

    return {
      state: 'initialized',
      savedKeys: Object.keys(patch).sort(),
      configRev,
      restartRequired: true,
      autoRestart: restartPlan.auto,
      restartDelayMs: restartPlan.delayMs,
      restartHint: WIZARD_RESTART_HINT,
    };
  }

  /** 供单测与前端提示用：当前是否处于锁定（不触发计数） */
  lockRemainingMs(ip: string): number {
    return this.limiter.remainingLockMs(ip);
  }

  /** 供单测：解锁 token 头名（避免测试硬编码拼错） */
  static readonly tokenHeader: string = SETUP_TOKEN_HEADER;
}
