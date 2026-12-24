import { Inject, Injectable } from '@nestjs/common';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { DRIZZLE_DATABASE } from '@server/database/database.provider';
import type { SetupState, SetupStatus } from '@shared/setup-status';
import { peekEmbeddingProbe } from './checks/setup-model-probe';
import { readSetupDbFacts, type SetupDbFacts } from './setup-db-facts';
import {
  currentConfigRev,
  loadedConfigRev,
  missingRequiredFromProcess,
  resolveSetupState,
  wizardDisabled,
} from './setup-state';

/**
 * `GET /api/setup/status` 的数据源。
 *
 * 硬约束（用户明确要求）：只返回状态、键名与结构化事实，**任何配置值都不出现**。
 * 另外必须永不抛错——向导页在「库还没建好」时也要能渲染，否则第一次部署就白屏。
 */
@Injectable()
export class SetupStatusService {
  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  async collect(): Promise<SetupStatus> {
    const facts: SetupDbFacts = await this.readDbFacts();
    // 把刚查到的库事实当作 banks 探针，避免为状态判定再起一条查询
    const state: SetupState = await resolveSetupState({
      hasAnyBank: async (): Promise<boolean | null> => {
        if (!facts.banksExists) return false;
        return facts.bankCount === null ? null : facts.bankCount > 0;
      },
    });
    const dbDims: number | null = facts.dbDims;
    const probe = peekEmbeddingProbe();
    const modelDims: number | null =
      probe !== null && probe.dims !== null ? probe.dims : null;

    return {
      state,
      missing: missingRequiredFromProcess(),
      dims: {
        db: dbDims,
        model: modelDims,
        match:
          dbDims !== null && modelDims !== null ? dbDims === modelDims : null,
      },
      // 已初始化后不再回传（未认证的 status 少暴露一点是一点）
      hasBanks:
        state === 'initialized' || facts.bankCount === null
          ? null
          : facts.bankCount > 0,
      needsBootstrap: !facts.worldFactsExists || !facts.banksExists,
      wizard: {
        enabled: !wizardDisabled() && state !== 'initialized',
        needsToken: true,
      },
      configRev: currentConfigRev(),
      loadedRev: loadedConfigRev(),
      checkedAt: new Date().toISOString(),
    };
  }

  private async readDbFacts(): Promise<SetupDbFacts> {
    return readSetupDbFacts(this.db);
  }
}
