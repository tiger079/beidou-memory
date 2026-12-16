import { z } from 'zod';
import { isSampleSecret, samplePasswordNamesOf, SAMPLE_SECRET_HINT } from '@shared/sample-secret';
import type { WizardValues } from '@shared/setup-wizard';

const MIN_PASSWORD_LENGTH = 8;

const isAccountEntry = (item: unknown): boolean => {
  if (typeof item !== 'object' || item === null) return false;
  const name: unknown = (item as { name?: unknown }).name;
  const password: unknown = (item as { password?: unknown }).password;
  const passwordHash: unknown = (item as { passwordHash?: unknown }).passwordHash;
  const nameOk: boolean = typeof name === 'string' && name.trim().length > 0;
  const passwordOk: boolean =
    typeof password === 'string' &&
    password.trim().length >= MIN_PASSWORD_LENGTH;
  const hashOk: boolean =
    typeof passwordHash === 'string' && passwordHash.trim().length > 0;
  return nameOk && (passwordOk || hashOk);
};

const accountsTextOk = (raw: string): boolean => {
  try {
    const parsed: unknown = JSON.parse(raw);
    return (
      Array.isArray(parsed) &&
      parsed.length > 0 &&
      parsed.every((item: unknown): boolean => isAccountEntry(item))
    );
  } catch {
    return false;
  }
};

/** 前端 schema 与服务端 `setup-wizard.validate.ts` 同形（错误文案保持独立） */
export const wizardSchema = z.object({
  sameService: z.boolean(),
  baseUrl: z
    .string()
    .trim()
    .min(1, '模型服务地址不能为空')
    .max(500, '地址超过 500 字符')
    .regex(/^https?:\/\//iu, '必须以 http:// 或 https:// 开头'),
  apiKey: z.string().max(400, '密钥超过 400 字符'),
  embedBaseUrl: z.string().max(500, '嵌入服务地址超过 500 字符'),
  embedApiKey: z.string().max(400, '嵌入服务密钥超过 400 字符'),
  chatModel: z
    .string()
    .trim()
    .min(1, '对话模型名不能为空')
    .max(200, '模型名超过 200 字符'),
  embedModel: z
    .string()
    .trim()
    .min(1, '嵌入模型名不能为空')
    .max(200, '模型名超过 200 字符'),
  consoleUsers: z
    .string()
    .max(20000, '账号配置超过 20000 字符')
    .refine(
      (raw: string): boolean => raw.trim() === '' || accountsTextOk(raw),
      '必须是 [{"name":"admin","password":"至少8位口令"}] 形式的非空 JSON 数组',
    )
    .refine(
      (raw: string): boolean =>
        raw.trim() === '' || samplePasswordNamesOf(raw).length === 0,
      '口令不能是 password / admin123 这类示例值（重启后 app 会拒绝启动）',
    ),
}).superRefine((data, ctx) => {
  if (data.sameService) return;
  const embedBaseUrl: string = data.embedBaseUrl.trim();
  if (embedBaseUrl.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['embedBaseUrl'],
      message: '嵌入模型服务地址不能为空',
    });
    return;
  }
  if (!/^https?:\/\//iu.test(embedBaseUrl)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['embedBaseUrl'],
      message: '嵌入服务地址必须以 http:// 或 https:// 开头',
    });
  }
});

export type WizardFormValues = z.infer<typeof wizardSchema>;

/** 每一步「下一步」需要 trigger 的字段；维度/可选项由探测结果驱动 */
export const STEP_FIELDS: Record<number, (keyof WizardFormValues)[]> = {
  0: ['baseUrl', 'apiKey', 'embedBaseUrl', 'embedApiKey'],
  1: ['chatModel', 'embedModel'],
  2: [],
  3: [],
  4: [],
  5: [],
};

/** 服务端 issue.field 里可以落到表单上的那些 */
export const FORM_FIELDS: readonly string[] = [
  'baseUrl',
  'apiKey',
  'embedBaseUrl',
  'embedApiKey',
  'chatModel',
  'embedModel',
  'consoleUsers',
];

export const valuesOf = (data: WizardFormValues): WizardValues => ({
  baseUrl: data.baseUrl.trim(),
  apiKey: data.apiKey.trim(),
  sameService: data.sameService,
  embedBaseUrl: data.sameService ? undefined : data.embedBaseUrl.trim(),
  embedApiKey: data.sameService ? undefined : data.embedApiKey.trim(),
  chatModel: data.chatModel.trim(),
  embedModel: data.embedModel.trim(),
  consoleUsers: data.consoleUsers.trim(),
});

/** 探测结果的有效性签名：任一连接参数变了，旧探测就过期 */
export const signatureOf = (data: WizardFormValues): string =>
  [
    String(data.sameService),
    data.baseUrl.trim(),
    data.apiKey.trim(),
    data.embedBaseUrl.trim(),
    data.embedApiKey.trim(),
    data.chatModel.trim(),
    data.embedModel.trim(),
  ].join('\u0000');

/** 账号表单行：`passwordHash` 来自高级 JSON，保留原值以支持哈希账号。 */
export interface WizardAccountRow {
  key: string;
  name: string;
  password: string;
  confirmPassword: string;
  passwordHash?: string;
}

export interface WizardAccountRowErrors {
  name?: string;
  password?: string;
  confirmPassword?: string;
}

let accountKeySeq = 0;

export const createAccountRow = (
  patch: Partial<WizardAccountRow> = {},
): WizardAccountRow => {
  accountKeySeq += 1;
  return {
    key: `account-${String(accountKeySeq)}`,
    name: '',
    password: '',
    confirmPassword: '',
    ...patch,
  };
};

export const serializeAccounts = (rows: WizardAccountRow[]): string =>
  JSON.stringify(rows.map((row: WizardAccountRow) => {
    const name: string = row.name.trim();
    if ((row.passwordHash ?? '').trim().length > 0) {
      return { name, passwordHash: row.passwordHash?.trim() };
    }
    return { name, password: row.password };
  }));

/** 高级 JSON → 行；只做形状转换，短口令/不一致由 `validateAccountRows` 给行内错误。 */
export function parseAccountsJson(raw: string): {
  rows: WizardAccountRow[];
  error: string | null;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { rows: [], error: 'JSON 格式不合法，请检查逗号、引号与括号' };
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { rows: [], error: '账号 JSON 必须是非空数组，至少保留 1 个账号' };
  }
  const rows: WizardAccountRow[] = [];
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) {
      return { rows: [], error: '每个账号必须是 { name, password } 对象' };
    }
    const record = item as { name?: unknown; password?: unknown; passwordHash?: unknown };
    if (typeof record.name !== 'string' || record.name.trim().length === 0) {
      return { rows: [], error: '每个账号都需要 name' };
    }
    if (typeof record.password !== 'string' && typeof record.passwordHash !== 'string') {
      return { rows: [], error: '每个账号需要 password（≥8 位）或 passwordHash' };
    }
    rows.push(createAccountRow({
      name: record.name,
      password: typeof record.password === 'string' ? record.password : '',
      confirmPassword: typeof record.password === 'string' ? record.password : '',
      passwordHash: typeof record.passwordHash === 'string' ? record.passwordHash : undefined,
    }));
  }
  return { rows, error: null };
}

export function validateAccountRows(rows: WizardAccountRow[]): {
  ok: boolean;
  errors: Record<string, WizardAccountRowErrors>;
  message: string | null;
} {
  if (rows.length === 0) {
    return { ok: false, errors: {}, message: '至少保留 1 个账号' };
  }
  const errors: Record<string, WizardAccountRowErrors> = {};
  for (const row of rows) {
    const rowErrors: WizardAccountRowErrors = {};
    if (row.name.trim().length === 0) rowErrors.name = '用户名不能为空';
    if ((row.passwordHash ?? '').trim().length === 0) {
      // 示例口令必须当场拦：启动期会拒绝启动，而 apply 成功后 token 已销毁
      if (isSampleSecret(row.password)) {
        rowErrors.password = SAMPLE_SECRET_HINT;
      } else if (row.password.length < MIN_PASSWORD_LENGTH) {
        rowErrors.password = `密码至少 ${String(MIN_PASSWORD_LENGTH)} 位`;
      }
      if (row.confirmPassword !== row.password) {
        rowErrors.confirmPassword = '两次输入的密码不一致';
      }
    }
    if (Object.keys(rowErrors).length > 0) errors[row.key] = rowErrors;
  }
  return {
    ok: Object.keys(errors).length === 0,
    errors,
    message: Object.keys(errors).length > 0 ? '请先修正账号表单中的错误' : null,
  };
}
