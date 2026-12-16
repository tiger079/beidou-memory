import { samplePasswordMessage, samplePasswordNamesOf } from '@shared/sample-secret';
import type { SetupDimsStatus } from '@shared/setup-status';
import type {
  WizardDbFacts,
  WizardDimsGuidance,
  WizardIssue,
  WizardValues,
} from '@shared/setup-wizard';

const MAX_URL_LENGTH = 500;
const MAX_MODEL_LENGTH = 200;
const MAX_ACCOUNTS_LENGTH = 20000;
const MIN_PASSWORD_LENGTH = 8;

export interface WizardValidationInput {
  values: WizardValues;
  facts: WizardDbFacts;
  /** 页面 probe 到的模型维度；null = 没探过（此时只做静态校验） */
  modelDims: number | null;
  /** runtime.env / 进程环境里已有 LLM_API_KEY（页面上密钥不回显，留空即沿用） */
  savedApiKey: boolean;
  /** 拆分服务时 runtime.env 里已有 LLM_EMBED_API_KEY */
  savedEmbedApiKey?: boolean;
}

export interface WizardValidationOutcome {
  issues: WizardIssue[];
  dims: SetupDimsStatus;
  dimsGuidance: WizardDimsGuidance | null;
  dimsGuidanceText: string | null;
  normalized: {
    baseUrl: string;
    embedBaseUrl: string;
    chatModel: string;
    embedModel: string;
    consoleUsers: string | null;
  };
}

function issue(
  field: WizardIssue['field'],
  code: WizardIssue['code'],
  message: string,
  level: WizardIssue['level'] = 'error',
): WizardIssue {
  return { field, code, message, level };
}

function isAccountEntry(item: unknown): boolean {
  if (typeof item !== 'object' || item === null) return false;
  const name: unknown = (item as { name?: unknown }).name;
  const password: unknown = (item as { password?: unknown }).password;
  const passwordHash: unknown = (item as { passwordHash?: unknown }).passwordHash;
  const nameOk: boolean = typeof name === 'string' && name.trim().length > 0;
  const passwordOk: boolean =
    typeof password === 'string' && password.trim().length >= MIN_PASSWORD_LENGTH;
  const hashOk: boolean = typeof passwordHash === 'string' && passwordHash.trim().length > 0;
  return nameOk && (passwordOk || hashOk);
}

/** 账号 JSON 的形状校验（口令可哈希；明文口令要求 ≥ 8 位） */
export function accountsIssueOf(raw: string | undefined): WizardIssue | null {
  const text: string = (raw ?? '').trim();
  if (text.length === 0) return null;
  if (text.length > MAX_ACCOUNTS_LENGTH) {
    return issue(
      'consoleUsers',
      'too_long',
      `账号配置超长（> ${String(MAX_ACCOUNTS_LENGTH)} 字符）`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return issue(
      'consoleUsers',
      'invalid_accounts',
      '账号配置必须是 JSON 数组，形如 [{"name":"admin","password":"至少8位口令"}]',
    );
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return issue('consoleUsers', 'invalid_accounts', '账号配置必须是非空 JSON 数组');
  }
  const invalid: number = parsed.filter((item: unknown): boolean => !isAccountEntry(item)).length;
  if (invalid > 0) {
    return issue(
      'consoleUsers',
      'invalid_accounts',
      `有 ${String(invalid)} 个账号不合法：每项需要 name 与 password（≥8 位）或 passwordHash`,
    );
  }
  // 示例口令必须在落盘前拦：启动期会直接拒绝，届时 token 已销毁、向导回不去
  const sampleNames: string[] = samplePasswordNamesOf(text);
  if (sampleNames.length > 0) {
    return issue('consoleUsers', 'sample_password', samplePasswordMessage(sampleNames));
  }
  return null;
}

/**
 * 维度不一致的处置文案。
 *
 * 铁律：文案里**不能**只写「不一致」——部署方需要知道下一步敲什么。
 * 分流只看一件事：库里有没有数据（有数据就不能建议清卷）。
 */
export function dimsGuidanceTextOf(
  guidance: WizardDimsGuidance,
  dbDims: number,
  modelDims: number,
  banksCount: number | null,
): string {
  if (guidance === 'rebuild-volume') {
    if (banksCount === null) {
      return (
        `模型输出 ${String(modelDims)} 维，库列是 ${String(dbDims)} 维。` +
        '当前无法确认库里是否已有数据，按最保守方式处理：先执行 docker compose exec db psql -U beidou -c "select count(*) from banks" 确认；' +
        `确认无业务数据后，把 .env 的 LLM_EMBED_DIMS 改成 ${String(modelDims)} 并 docker compose down -v && docker compose up -d 重建。`
      );
    }
    return (
      `模型输出 ${String(modelDims)} 维，库列是 ${String(dbDims)} 维。` +
      '当前库里还没有记忆库，可直接重建：' +
      `把 .env 的 LLM_EMBED_DIMS 改成 ${String(modelDims)}，然后 docker compose down -v && docker compose up -d（会清空本机数据卷）。`
    );
  }
  return (
    `模型输出 ${String(modelDims)} 维，库列是 ${String(dbDims)} 维，且库里已有 ${String(banksCount ?? 0)} 个记忆库。` +
    '不能重建数据卷（会丢数据），只能迁移列类型：备份 → 把 embedding 置 NULL → ALTER COLUMN TYPE vector(' +
    `${String(modelDims)}) → 重建 HNSW 索引 → 回填向量。步骤见 docs/dev-handbook.md §2.12「换嵌入维度」。` +
    '同时把 .env 的 LLM_EMBED_DIMS 改成新维度（否则 db 侧与应用侧不一致）。'
  );
}

/**
 * 向导值校验（纯函数，无 IO）。
 *
 * 只做「能不能 apply」的判断；库事实由调用方查好传进来，
 * 测试因此可以完全离线覆盖维度分流。
 */
export function validateWizardValues(
  input: WizardValidationInput,
): WizardValidationOutcome {
  const issues: WizardIssue[] = [];
  const baseUrl: string = (input.values.baseUrl ?? '').trim();
  const rawEmbedBaseUrl: string = (input.values.embedBaseUrl ?? '').trim();
  const split: boolean = input.values.sameService === false
    || rawEmbedBaseUrl.length > 0;
  const embedBaseUrl: string = split ? rawEmbedBaseUrl : baseUrl;
  const chatModel: string = (input.values.chatModel ?? '').trim();
  const embedModel: string = (input.values.embedModel ?? '').trim();
  const apiKey: string = (input.values.apiKey ?? '').trim();
  const embedApiKey: string = (input.values.embedApiKey ?? '').trim();
  const consoleUsers: string = (input.values.consoleUsers ?? '').trim();

  if (baseUrl.length === 0) {
    issues.push(issue('baseUrl', 'required', '模型服务地址不能为空'));
  } else if (baseUrl.length > MAX_URL_LENGTH) {
    issues.push(issue('baseUrl', 'too_long', `模型服务地址超过 ${String(MAX_URL_LENGTH)} 字符`));
  } else if (!/^https?:\/\//iu.test(baseUrl)) {
    issues.push(
      issue('baseUrl', 'invalid_url', '模型服务地址必须以 http:// 或 https:// 开头（OpenAI 兼容的 /v1 根地址）'),
    );
  }

  if (apiKey.length === 0 && !input.savedApiKey) {
    issues.push(
      issue(
        'apiKey',
        'saved_key_missing',
        '未配置对话服务 API Key：将以无鉴权方式调用（适配自部署 vLLM/Ollama）；若服务需要鉴权请填写',
        'warn',
      ),
    );
  }

  if (split) {
    if (embedBaseUrl.length === 0) {
      issues.push(issue('embedBaseUrl', 'required', '嵌入模型服务地址不能为空'));
    } else if (embedBaseUrl.length > MAX_URL_LENGTH) {
      issues.push(
        issue(
          'embedBaseUrl',
          'too_long',
          `嵌入模型服务地址超过 ${String(MAX_URL_LENGTH)} 字符`,
        ),
      );
    } else if (!/^https?:\/\//iu.test(embedBaseUrl)) {
      issues.push(
        issue(
          'embedBaseUrl',
          'invalid_url',
          '嵌入模型服务地址必须以 http:// 或 https:// 开头（OpenAI 兼容的 /v1 根地址）',
        ),
      );
    }
    if (embedApiKey.length === 0 && !input.savedEmbedApiKey) {
      issues.push(
        issue(
          'embedApiKey',
          'saved_key_missing',
          '未配置嵌入服务 API Key：将以无鉴权方式调用；若服务需要鉴权请填写',
          'warn',
        ),
      );
    }
  }

  if (chatModel.length === 0) {
    issues.push(issue('chatModel', 'required', '对话模型名不能为空'));
  } else if (chatModel.length > MAX_MODEL_LENGTH) {
    issues.push(issue('chatModel', 'too_long', `对话模型名超过 ${String(MAX_MODEL_LENGTH)} 字符`));
  }

  if (embedModel.length === 0) {
    issues.push(issue('embedModel', 'required', '嵌入模型名不能为空'));
  } else if (embedModel.length > MAX_MODEL_LENGTH) {
    issues.push(issue('embedModel', 'too_long', `嵌入模型名超过 ${String(MAX_MODEL_LENGTH)} 字符`));
  }

  const accountsIssue: WizardIssue | null = accountsIssueOf(consoleUsers);
  if (accountsIssue !== null) issues.push(accountsIssue);

  const dbDims: number | null = input.facts.dbDims;
  const modelDims: number | null = input.modelDims;
  const match: boolean | null =
    dbDims !== null && modelDims !== null ? dbDims === modelDims : null;
  if (match === false && dbDims !== null && modelDims !== null) {
    const guidance: WizardDimsGuidance =
      input.facts.banksCount !== null && input.facts.banksCount > 0
        ? 'migrate'
        : 'rebuild-volume';
    issues.push(
      issue(
        'dims',
        'dims_mismatch',
        `嵌入维度不一致：模型 ${String(modelDims)} 维 / 库列 ${String(dbDims)} 维`,
      ),
    );
    return {
      issues,
      dims: { db: dbDims, model: modelDims, match },
      dimsGuidance: guidance,
      dimsGuidanceText: dimsGuidanceTextOf(guidance, dbDims, modelDims, input.facts.banksCount),
      normalized: {
        baseUrl,
        embedBaseUrl,
        chatModel,
        embedModel,
        consoleUsers: consoleUsers.length > 0 ? consoleUsers : null,
      },
    };
  }

  if (input.facts.banksExists === false) {
    issues.push(
      issue(
        'general',
        'dims_mismatch',
        '库结构不完整（banks 表不存在）：先确认 db 容器 initdb 是否成功，必要时重建数据卷',
        'warn',
      ),
    );
  }

  return {
    issues,
    dims: { db: dbDims, model: modelDims, match },
    dimsGuidance: null,
    dimsGuidanceText: null,
    normalized: {
      baseUrl,
      embedBaseUrl,
      chatModel,
      embedModel,
      consoleUsers: consoleUsers.length > 0 ? consoleUsers : null,
    },
  };
}
