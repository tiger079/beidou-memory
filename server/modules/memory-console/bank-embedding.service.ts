import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { banks } from '@server/database/schema';
import type {
  BankEmbeddingConfig,
  EmbeddingConfigSource,
  UpdateBankEmbeddingReq,
  UpdateBankEmbeddingResult,
} from '@shared/api.interface';

/** 平台托管形态没有可配置的模型名 */
const PLATFORM_MODEL_LABEL = '平台托管（rds_ai）';
const MODEL_MAX_LENGTH = 128;
const DIMS_REASON =
  '维度由建库 SQL 的 vector(N) 固化在表结构里，改维度必须改 .env 的 LLM_EMBED_DIMS 并重建库卷（docker compose down -v），不能在线改';
const REINDEX_NOTE =
  '维度未变，可在线切换模型；已写入的向量需在运维页跑一次「重生成向量」';

function aiProvider(): string {
  const raw: string = (process.env.AI_PROVIDER ?? '').trim();
  return raw === '' ? 'hosted' : raw;
}

function lockedModelReason(provider: string): string {
  return `当前形态（AI_PROVIDER=${provider}）的模型固定在数据库函数与平台侧，改模型需改 .env 并重建库卷（docker compose down -v），不能在线改`;
}

function normalizeModel(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed: string = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** LLM_EMBED_DIMS 只来自 .env；未设置返回 null（维度未知，不能假装有值） */
function readEmbedDims(): number | null {
  const raw: string = (process.env.LLM_EMBED_DIMS ?? '').trim();
  if (raw === '') return null;
  const parsed: number = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

@Injectable()
export class BankEmbeddingService {
  private readonly logger = new Logger(BankEmbeddingService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  /** 生效模型优先级：库级 > 环境变量 > 平台托管 */
  async get(bankId: string): Promise<BankEmbeddingConfig> {
    const rows = await this.db
      .select({ id: banks.id, embedModel: banks.embedModel })
      .from(banks)
      .where(eq(banks.id, bankId));
    const row = rows[0];
    if (row === undefined) {
      throw new NotFoundException('记忆库不存在');
    }
    const model: string | null = normalizeModel(row.embedModel);
    const envModel: string | null = normalizeModel(process.env.LLM_EMBED_MODEL);
    const effectiveModel: string = model ?? envModel ?? PLATFORM_MODEL_LABEL;
    const source: EmbeddingConfigSource =
      model !== null ? 'bank' : envModel !== null ? 'env' : 'platform';
    const provider: string = aiProvider();
    const modelEditable: boolean = provider === 'openai-compat';
    // 契约没有独立原因字段：模型锁定的原因与维度只读的原因都放 dimsReason，用「；」分隔
    const reasons: string[] = [];
    if (!modelEditable) reasons.push(lockedModelReason(provider));
    reasons.push(DIMS_REASON);
    return {
      bankId,
      model,
      effectiveModel,
      source,
      dims: readEmbedDims(),
      modelEditable,
      dimsReason: reasons.join('；'),
    };
  }

  async update(
    bankId: string,
    req: UpdateBankEmbeddingReq,
  ): Promise<UpdateBankEmbeddingResult> {
    const before: BankEmbeddingConfig = await this.get(bankId);
    if (!before.modelEditable) {
      throw new BadRequestException(
        `模型名不可在线修改：${lockedModelReason(aiProvider())}`,
      );
    }
    const model: string | null = normalizeModel(req.model);
    if (model !== null && model.length > MODEL_MAX_LENGTH) {
      throw new BadRequestException(
        `模型名不能超过 ${MODEL_MAX_LENGTH} 字符`,
      );
    }
    await this.db
      .update(banks)
      .set({ embedModel: model, updatedAt: new Date() })
      .where(eq(banks.id, bankId));
    const config: BankEmbeddingConfig = await this.get(bankId);
    const changed: boolean = before.model !== model;
    this.logger.log(
      `bank.embedding.updated bank=${bankId} model=${model ?? '-'} effective=${config.effectiveModel} source=${config.source} changed=${changed}`,
    );
    return {
      config,
      reindexRequired: changed,
      note: changed
        ? REINDEX_NOTE
        : '模型名未变化，无需重生成向量',
    };
  }
}
