import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe, type INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { readFileSync } from 'node:fs';
import { join } from 'path';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppLocalModule } from './app.local.module';
import { DRIZZLE_DATABASE } from '@server/database/database.provider';
import { getOpenAiCompatEmbeddingConfig } from '@server/modules/ai-providers/openai-compat.config';
import { OpenAiCompatEmbeddingProvider } from '@server/modules/ai-providers/openai-compat-embedding.provider';
import {
  assertEmbeddingContract,
  probeEnabled,
  probeLogger,
  probeWithRetry,
} from '@server/modules/ai-providers/embedding-contract.check';
import { assertAnnShadowReady } from '@server/modules/ai-providers/ann-shadow.check';
import {
  isSampleSecret,
  isSupportedPasswordHash,
  readAccounts,
} from './platform/adapters/local/local-session';
import { assertOpenApiKeys } from './platform/adapters/local/local-openapi-keys';
import { MigrateService } from './platform/adapters/local/migrate/migrate.service';
import { loadRuntimeEnv } from './platform/adapters/local/setup/runtime-env';
import { createBankProbe } from './platform/adapters/local/setup/setup-bank-probe';
import {
  ensureSessionSecret,
  ensureSetupToken,
  invalidateSetupStateCache,
  missingRequiredFromProcess,
  resolveSetupState,
  wizardDisabled,
} from './platform/adapters/local/setup/setup-state';
import type { SetupState } from '@shared/setup-status';

const startupLogger = new Logger('SelfHost');

/**
 * 自部署启动必填的默认值。
 *
 * 两个变量缺失时的失败模式都很隐蔽：
 * - `PLATFORM_RUNTIME` 缺失会被判成托管形态 → 内置调度器整体不启动（无任何报错），
 *   openapi retain 永远停在 processing。
 * - `AI_PROVIDER` 缺失会走托管分支 → 启动期 require 托管 adapter（自部署镜像已设为 openai-compat）。
 * 因此在这里兜底，而不是要求部署者记住两个变量（Dockerfile 里也设了同样的值）。
 */
function applyDefaultEnv(): void {
  process.env.PLATFORM_RUNTIME = process.env.PLATFORM_RUNTIME ?? 'local';
  process.env.AI_PROVIDER = process.env.AI_PROVIDER ?? 'openai-compat';
  // 本地形态没有 rds_ai 触发器，向量只能靠应用内周期扫描补齐；
  // 缺省 0 会让新记忆永远进不了语义通道且无任何提示（文档宣称 5 分钟）。
  // 托管形态不受影响（触发器同步生成向量，本扫描只兜底失败行）。
  process.env.EMBED_SWEEP_MINUTES = process.env.EMBED_SWEEP_MINUTES ?? '5';
}

/**
 * `CONSOLE_USERS` 配了内容却解析不出账号时直接退出。
 * 否则会静默退化成免登录的固定身份 —— 部署者以为开了门禁，实际全网可写。
 *
 * 另外两类同样会「看起来开了门禁，实际形同虚设」的配置也在启动期拒绝：
 * - 口令仍是示例值（`change-me` 类）：等于把口令公开在仓库里；
 * - `passwordHash` 格式不认识：登录永远失败，且不会在启动期暴露。
 */
function assertConsoleUsers(): void {
  const raw: string = process.env.CONSOLE_USERS ?? '';
  if (raw.trim().length === 0) return;
  const accounts = readAccounts();
  if (accounts.length === 0) {
    throw new Error(
      'CONSOLE_USERS 配置无效：期望 JSON 数组 [{ name, password | passwordHash }]；' +
        '如需免登录内网模式请把该变量留空',
    );
  }
  const sampleNames: string[] = accounts
    .filter(
      (account) =>
        account.password !== undefined && isSampleSecret(account.password),
    )
    .map((account) => account.name);
  if (sampleNames.length > 0) {
    throw new Error(
      `CONSOLE_USERS 仍在用示例口令（账号：${sampleNames.join(', ')}）：` +
        '请改成 passwordHash（见 deploy/docker/env.example 的生成命令），' +
        '或换成一个足够长的随机口令',
    );
  }
  for (const account of accounts) {
    if (
      account.passwordHash !== undefined &&
      !isSupportedPasswordHash(account.passwordHash)
    ) {
      throw new Error(
        `CONSOLE_USERS 账号 ${account.name} 的 passwordHash 格式不支持：` +
          '只接受 bcrypt（$2a/$2b/$2y 开头）或 scrypt$<salt>$<digest>',
      );
    }
  }
  const plaintextNames: string[] = accounts
    .filter((account) => account.password !== undefined)
    .map((account) => account.name);
  if (plaintextNames.length > 0) {
    startupLogger.warn(
      `CONSOLE_USERS 使用明文口令（账号：${plaintextNames.join(', ')}）：` +
        '环境变量可被同主机进程读取，建议改成 passwordHash',
    );
  }
}

/**
 * openapi Key 配置在**启动期**解析一次：非法 JSON 直接退出并给可读错误。
 * 旧格式（逗号分隔）没有隔离，启动时告警而不是运行时才发现。
 */
function assertOpenApiConfig(): void {
  const summary = assertOpenApiKeys();
  if (summary.keys === 0) {
    startupLogger.warn('未配置 OPENAPI_API_KEYS：/openapi/* 通道关闭（503）');
    return;
  }
  startupLogger.log(
    `openapi 通道就绪：${summary.keys} 枚 Key，${
      summary.isolated ? '按智能体隔离' : '旧格式（任何 Key 可访问全部智能体）'
    }`,
  );
  if (!summary.isolated) {
    startupLogger.warn(
      'OPENAPI_API_KEYS 为旧格式（逗号分隔），多智能体部署没有隔离；' +
        '建议改用 {"<agentId>":"<key>"} 映射格式',
    );
  }
}

/**
 * 嵌入维度三方对齐（列 ↔ LLM_EMBED_DIMS ↔ 模型实际输出）。
 *
 * 不符就别启动：运行期只会把向量置 null 并 warn 一次，看起来一切正常，
 * 实际是语义召回永远空（客户机实测过「列 1024 / 模型 4096」这种情况）。
 */
async function assertAnnShadow(app: INestApplication): Promise<void> {
  const db = app.get<PostgresJsDatabase>(DRIZZLE_DATABASE);
  await assertAnnShadowReady({
    db,
    log: (message: string): void => startupLogger.log(message),
    warn: (message: string): void => startupLogger.warn(message),
  });
}

async function assertEmbeddingDims(app: INestApplication): Promise<void> {
  if (process.env.AI_PROVIDER !== 'openai-compat') return;
  if (!probeEnabled()) {
    startupLogger.warn(
      'EMBED_PROBE_ON_STARTUP=false：已跳过嵌入维度探测，维度不符时语义召回会静默失效',
    );
    return;
  }
  const { dims } = getOpenAiCompatEmbeddingConfig();
  const db = app.get<PostgresJsDatabase>(DRIZZLE_DATABASE);
  await assertEmbeddingContract({
    dims,
    columnTypeOf: async (table: string): Promise<string | null> => {
      const rows = (await db.execute(sql`
        SELECT format_type(a.atttypid, a.atttypmod) AS type
        FROM pg_attribute a
        WHERE a.attrelid = to_regclass(${table})
          AND a.attname = 'embedding'
      `)) as unknown as { type: string }[];
      return rows[0]?.type ?? null;
    },
    probe: () =>
      probeWithRetry(() => new OpenAiCompatEmbeddingProvider().embedText('dimension probe')),
    log: probeLogger(),
  });
}

/**
 * 启动期增量迁移（v1.67.0）。
 *
 * 位置：`NestFactory.create` 之后、`resolveSetupState` 之前。
 * - 必须在监听端口之前：带着未升级的结构对外服务，比启动失败危险（写入会报
 *   column does not exist，而运维看到的是「应用起来了」）；
 * - 必须在状态判定之前：`resolveSetupState` 要查 `banks` 是否存在，
 *   迁移可能新增表/列，顺序反了会拿到迁移前的旧事实。
 *
 * `MIGRATE_ON_BOOT=false` 时只打印待应用清单、不动库（谨慎部署用）。
 * 失败一律向上抛：由 `bootstrap().catch` 打 error 日志并 `process.exit(1)`，
 * 失败记录已由 runner 写入 `schema_migration_failures`，重启并点「重跑未应用的迁移」即可续跑。
 */
async function runStartupMigrations(app: INestApplication): Promise<void> {
  const migrate: MigrateService = app.get(MigrateService);
  try {
    await migrate.runOnBoot();
  } catch (error: unknown) {
    await app.close();
    throw error;
  }
}

/**
 * 自部署启动层（与托管 `main.ts` 平行，互不影响）。
 *
 * 复刻平台 `configureApp` 中业务真正依赖的部分：
 * - ValidationPipe（transform + enableImplicitConversion，DTO 行为与托管一致）
 * - body 解析（documents 导入 200000 字符，中文转义后可能超 1MB）
 * - cookieParser / trust proxy
 * - 静态资源 + index.html 视图渲染（SPA fallback 交给 ViewController）
 *
 * CSRF 双提交 cookie 由 `LocalIdentityMiddleware` 下发（`hm-csrf`），
 * 与本地前端 `platform/local/http.ts` 的请求头约定配对。
 *
 * 刻意不做：平台遥测、平台 HTML 热更新外呼、平台 DB 代理的身份注入。
 */
async function bootstrap(): Promise<void> {
  // 落盘配置必须在任何配置读取之前加载：compose environment < .env < runtime.env。
  // 这里也决定了「向导写入后重启即生效」——本函数是进程内唯一入口。
  const runtimeEnv = loadRuntimeEnv();
  if (runtimeEnv.exists) {
    startupLogger.log(
      `已加载 runtime.env：${runtimeEnv.loaded.length} 个键（${runtimeEnv.loaded.join(', ')}）`,
    );
  }
  // SESSION_SECRET 缺失不再启动即抛：生成后写入 runtime.env（重启保持一致），
  // 否则「尚未配置 LLM 的首次部署」会 exit，向导连入口都没有。
  ensureSessionSecret();
  invalidateSetupStateCache();
  applyDefaultEnv();
  const host: string = process.env.SERVER_HOST ?? '0.0.0.0';
  const port: number = Number(process.env.SERVER_PORT ?? '3000');
  assertConsoleUsers();
  assertOpenApiConfig();

  const app = await NestFactory.create<NestExpressApplication>(
    AppLocalModule,
    {
      abortOnError: process.env.NODE_ENV !== 'development',
    },
  );

  app.useGlobalPipes(
    // 与平台全局管道参数逐字对齐（transform + 隐式转换、未开 whitelist），
    // 否则 DTO 行为与托管形态会产生差异。forbidUnknownValues 平台未开，
    // 此处同样不开 —— 若开启，未声明字段会从「原样透传」变成「报错」。
    // eslint-disable-next-line @darraghor/nestjs-typed/should-specify-forbid-unknown-values
    new ValidationPipe({
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  // 整库导入前端允许 20MB JSON（ImportMemoryDialog），服务端上限必须覆盖它，
  // 否则 2MB～20MB 的导出文件会在 body 解析层被 413 拒绝、到不了业务校验。
  const bodyLimit: string = process.env.BODY_SIZE_LIMIT ?? '24mb';
  app.useBodyParser('json', { limit: bodyLimit });
  app.useBodyParser('urlencoded', { limit: bodyLimit, extended: true });
  app.set('trust proxy', true);
  // 让 SIGTERM 走到 onModuleDestroy：关闭数据库连接、停掉调度器定时器
  app.enableShutdownHooks();

  const clientDir: string = join(process.cwd(), 'dist/client');
  app.useStaticAssets(clientDir, { index: false });
  app.setBaseViewsDir(clientDir);
  app.setViewEngine('html');
  // 极简视图引擎：index.html 里只有一处 `{{{__platform__}}}` 占位需要注入。
  // 原先用 hbs 的 __express，但 hbs 依赖的 handlebars 有未修复的 critical 漏洞
  // （npm audit 无 fix），且这里不需要模板引擎的其它能力，直接字符串替换即可。
  app.engine(
    'html',
    (
      filePath: string,
      options: Record<string, unknown>,
      callback: (error: Error | null, html?: string) => void,
    ): void => {
      try {
        const template: string = readFileSync(filePath, 'utf8');
        const rendered: string = template.replace(
          /\{\{\{\s*__platform__\s*\}\}\}/gu,
          (): string => String(options.__platform__ ?? ''),
        );
        callback(null, rendered);
      } catch (error) {
        callback(error as Error);
      }
    },
  );

  // 增量迁移：库结构先到位，后面的状态判定与自检才有意义。
  await runStartupMigrations(app);

  // 状态判定要查库（banks 是否有行）→ 放在应用创建之后。
  // 存量部署靠 CONSOLE_USERS / 完整 runtime.env / setup-state.json 即可定稿，
  // 轮不到查库；查库失败也不会被误判成未初始化（fail-closed）。
  const setupState: SetupState = await resolveSetupState(
    createBankProbe(app.get<PostgresJsDatabase>(DRIZZLE_DATABASE)),
  );
  const setupPending: boolean = setupState !== 'initialized';
  try {
    if (setupPending) {
      // 未初始化：配置不全也要能起容器，否则向导永远没有入口；
      // 维度与影子列自检降级为向导页展示（比对库列 vs 模型实际输出）。
      const missing: string[] = missingRequiredFromProcess();
      startupLogger.warn(
        `[SETUP_PENDING] 部署未完成初始化（state=${setupState}）：` +
          `跳过嵌入维度与影子列启动自检；业务接口返回 503 not_initialized；` +
          `缺配置：${missing.length > 0 ? missing.join(', ') : '无（已写配置，待确认完成）'}`,
      );
      if (wizardDisabled()) {
        startupLogger.warn(
          '[SETUP_PENDING] 安装向导已关闭（SETUP_WIZARD=off）：请手工填写 deploy/docker/.env 后重启',
        );
      } else {
        const token: string | null = ensureSetupToken(setupState);
        if (token !== null) {
          // 只打印一次性解锁 token，不打印任何配置值
          startupLogger.warn(`[SETUP_URL_TOKEN] ${token}`);
          startupLogger.warn(
            `[SETUP_PENDING] 安装向导：http://<host>:${port}/setup?t=<token>` +
              '（token 同时落在容器内 /app/config/setup-token，权限 0600；宿主机不可直读，' +
              '用 docker exec <app容器名> cat /app/config/setup-token 取回）',
          );
        }
      }
    } else {
      await assertEmbeddingDims(app);
      // 影子列自检在维度校验之后：维度不符已先退出，这里只判断 ANN 相关的
      // 列/触发器/索引/计划参数是否就绪（托管形态只打印 disabled）
      await assertAnnShadow(app);
    }
  } catch (error: unknown) {
    await app.close();
    throw error;
  }
  await app.listen(port, host);
  const logger = new Logger('Bootstrap');
  logger.log(`Server running on ${host}:${port}（自部署形态）`);
  logger.log(`API endpoints ready at http://${host}:${port}/api`);
}

void bootstrap().catch((error: unknown) => {
  startupLogger.error(
    `自部署启动失败：${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
});
