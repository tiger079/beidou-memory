import { z } from 'zod';
import type { TFunction } from 'i18next';
import { isSampleSecret, samplePasswordNamesOf } from '@shared/sample-secret';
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
export const createWizardSchema = (t: TFunction<'setupWizard'>) =>
  z
    .object({
      sameService: z.boolean(),
      baseUrl: z
        .string()
        .trim()
        .min(1, t('form.baseUrlRequired'))
        .max(500, t('form.urlTooLong'))
        .regex(/^https?:\/\//iu, t('form.urlProtocol')),
      apiKey: z.string().max(400, t('form.apiKeyTooLong')),
      embedBaseUrl: z.string().max(500, t('form.embedBaseUrlTooLong')),
      embedApiKey: z.string().max(400, t('form.embedApiKeyTooLong')),
      chatModel: z
        .string()
        .trim()
        .min(1, t('form.chatModelRequired'))
        .max(200, t('form.modelTooLong')),
      embedModel: z
        .string()
        .trim()
        .min(1, t('form.embedModelRequired'))
        .max(200, t('form.modelTooLong')),
      consoleUsers: z
        .string()
        .max(20000, t('form.consoleUsersTooLong'))
        .refine(
          (raw: string): boolean => raw.trim() === '' || accountsTextOk(raw),
          t('form.consoleUsersJsonShape'),
        )
        .refine(
          (raw: string): boolean =>
            raw.trim() === '' || samplePasswordNamesOf(raw).length === 0,
          t('form.samplePassword'),
        ),
    })
    .superRefine((data, ctx) => {
      if (data.sameService) return;
      const embedBaseUrl: string = data.embedBaseUrl.trim();
      if (embedBaseUrl.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['embedBaseUrl'],
          message: t('form.embedBaseUrlRequired'),
        });
        return;
      }
      if (!/^https?:\/\//iu.test(embedBaseUrl)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['embedBaseUrl'],
          message: t('form.embedBaseUrlProtocol'),
        });
      }
    });

export type WizardFormValues = z.infer<ReturnType<typeof createWizardSchema>>;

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
export function parseAccountsJson(
  raw: string,
  t: TFunction<'setupWizard'>,
): {
  rows: WizardAccountRow[];
  error: string | null;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { rows: [], error: t('form.jsonInvalid') };
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { rows: [], error: t('form.jsonNotEmptyArray') };
  }
  const rows: WizardAccountRow[] = [];
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) {
      return { rows: [], error: t('form.jsonObjectShape') };
    }
    const record = item as { name?: unknown; password?: unknown; passwordHash?: unknown };
    if (typeof record.name !== 'string' || record.name.trim().length === 0) {
      return { rows: [], error: t('form.jsonNameRequired') };
    }
    if (typeof record.password !== 'string' && typeof record.passwordHash !== 'string') {
      return { rows: [], error: t('form.jsonPasswordOrHash') };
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

export function validateAccountRows(
  rows: WizardAccountRow[],
  t: TFunction<'setupWizard'>,
): {
  ok: boolean;
  errors: Record<string, WizardAccountRowErrors>;
  message: string | null;
} {
  if (rows.length === 0) {
    return { ok: false, errors: {}, message: t('form.rowsEmpty') };
  }
  const errors: Record<string, WizardAccountRowErrors> = {};
  for (const row of rows) {
    const rowErrors: WizardAccountRowErrors = {};
    if (row.name.trim().length === 0) rowErrors.name = t('form.nameRequired');
    if ((row.passwordHash ?? '').trim().length === 0) {
      // 示例口令必须当场拦：启动期会拒绝启动，而 apply 成功后 token 已销毁
      if (isSampleSecret(row.password)) {
        rowErrors.password = t('form.sampleSecretHint');
      } else if (row.password.length < MIN_PASSWORD_LENGTH) {
        rowErrors.password = t('form.passwordTooShort', {
          min: String(MIN_PASSWORD_LENGTH),
        });
      }
      if (row.confirmPassword !== row.password) {
        rowErrors.confirmPassword = t('form.passwordMismatch');
      }
    }
    if (Object.keys(rowErrors).length > 0) errors[row.key] = rowErrors;
  }
  return {
    ok: Object.keys(errors).length === 0,
    errors,
    message: Object.keys(errors).length > 0 ? t('form.fixErrors') : null,
  };
}
