import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { eq } from 'drizzle-orm';
import type {
  BankListItem,
  CreateBankReq,
  MemoryBank,
  UpdateBankReq,
} from '@shared/api.interface';
import { agents, banks, mentalModels } from '@server/database/schema';
import { serializeMemoryBank } from '@server/common/utils/bank-mapper';

const SEED_QUESTIONS: string[] = [
  '这个智能体是谁',
  '它负责什么',
  '它的边界在哪',
];

@Injectable()
export class BanksService {
  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  async listBanks(): Promise<BankListItem[]> {
    const rows = await this.db
      .select({
        id: banks.id,
        name: banks.name,
        background: banks.background,
        skepticism: banks.skepticism,
        literalism: banks.literalism,
        empathy: banks.empathy,
        recallPruneEnabled: banks.recallPruneEnabled,
        recallDedupEnabled: banks.recallDedupEnabled,
        preferObservations: banks.preferObservations,
        recallGateEnabled: banks.recallGateEnabled,
        recallMinScore: banks.recallMinScore,
        recallSkillGateEnabled: banks.recallSkillGateEnabled,
        recallGraphEnabled: banks.recallGraphEnabled,
        linkIncrementalOnRetain: banks.linkIncrementalOnRetain,
        isShared: banks.isShared,
        createdAt: banks.createdAt,
        agentCount: this.db.$count(agents, eq(agents.bankId, banks.id)),
      })
      .from(banks)
      .orderBy(banks.createdAt);
    return rows.map((row) => ({
      ...serializeMemoryBank(row),
      agentCount: Number(row.agentCount ?? 0),
    }));
  }

  async getBank(id: string): Promise<MemoryBank> {
    const rows = await this.db.select().from(banks).where(eq(banks.id, id));
    if (rows.length === 0) {
      throw new NotFoundException('记忆库不存在');
    }
    return serializeMemoryBank(rows[0]);
  }

  async createBank(req: CreateBankReq): Promise<MemoryBank> {
    const created = await this.db.transaction(async (tx) => {
      const rows = await tx
        .insert(banks)
        .values({
          name: req.name,
          background: req.background ?? '',
          skepticism: req.skepticism ?? 50,
          literalism: req.literalism ?? 50,
          empathy: req.empathy ?? 50,
          isShared: req.isShared ?? false,
          recallPruneEnabled: req.recallPruneEnabled ?? true,
          recallDedupEnabled: req.recallDedupEnabled ?? true,
          preferObservations: req.preferObservations ?? false,
          recallGateEnabled: req.recallGateEnabled ?? true,
          recallMinScore: req.recallMinScore ?? null,
          recallSkillGateEnabled: req.recallSkillGateEnabled ?? false,
          recallGraphEnabled: req.recallGraphEnabled ?? false,
          linkIncrementalOnRetain: req.linkIncrementalOnRetain ?? false,
        })
        .returning();
      const bank = rows[0];
      await tx.insert(mentalModels).values(
        SEED_QUESTIONS.map((question: string) => ({
          bankId: bank.id,
          question,
          answer: '',
        })),
      );
      return bank;
    });
    return serializeMemoryBank(created);
  }

  async updateBank(id: string, req: UpdateBankReq): Promise<MemoryBank> {
    const patch: Partial<typeof banks.$inferInsert> = {};
    if (req.name !== undefined) patch.name = req.name;
    if (req.background !== undefined) patch.background = req.background;
    if (req.skepticism !== undefined) patch.skepticism = req.skepticism;
    if (req.literalism !== undefined) patch.literalism = req.literalism;
    if (req.empathy !== undefined) patch.empathy = req.empathy;
    if (req.recallPruneEnabled !== undefined)
      patch.recallPruneEnabled = req.recallPruneEnabled;
    if (req.recallDedupEnabled !== undefined)
      patch.recallDedupEnabled = req.recallDedupEnabled;
    if (req.preferObservations !== undefined)
      patch.preferObservations = req.preferObservations;
    if (req.recallGateEnabled !== undefined)
      patch.recallGateEnabled = req.recallGateEnabled;
    if (req.recallSkillGateEnabled !== undefined)
      patch.recallSkillGateEnabled = req.recallSkillGateEnabled;
    if (req.recallGraphEnabled !== undefined)
      patch.recallGraphEnabled = req.recallGraphEnabled;
    if (req.linkIncrementalOnRetain !== undefined)
      patch.linkIncrementalOnRetain = req.linkIncrementalOnRetain;
    // 显式传 null 表示使用全局默认阈值 0.35（召回侧 ?? 0.35 回退）
    if (req.recallMinScore !== undefined)
      patch.recallMinScore = req.recallMinScore;
    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('未提供可更新字段');
    }
    patch.updatedAt = new Date();

    const rows = await this.db
      .update(banks)
      .set(patch)
      .where(eq(banks.id, id))
      .returning();
    if (rows.length === 0) {
      throw new NotFoundException('记忆库不存在');
    }
    return serializeMemoryBank(rows[0]);
  }
}
