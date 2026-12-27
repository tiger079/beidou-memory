import { Module } from '@nestjs/common';
import { API_KEY_RESOLVER } from './openapi-access.service';
import { ApiKeyDbResolver } from './api-key-resolver.service';
import { ApiCallLogWriter } from './api-call-log.writer';
import {
  NOTIFIER_PORT,
  LogOnlyNotifier,
  type NotifierPort,
} from '@server/platform/notifier.port';
import {
  getHostedNotifierFactory,
  getLocalNotifierFactory,
} from '@server/platform/notifier-registry';

/**
 * 通知实现由平台入口注册（见 `platform/notifier-registry.ts`）。
 * 业务模块不 import 任何适配文件（托管与本地都不），因此两种形态的导出包
 * 都能正常编译与运行；两边都未注册时降级到端口自带的 `LogOnlyNotifier`。
 */
function createNotifier(aiService: AiService): NotifierPort {
  const hosted = getHostedNotifierFactory();
  if (!isLocalRuntime() && hosted !== null) return hosted(aiService);
  const local = getLocalNotifierFactory();
  if (local !== null) return local();
  return new LogOnlyNotifier();
}
import { isLocalRuntime } from '@server/platform/platform.types';
import { BanksController } from './banks.controller';
import { MemoryController } from './memory.controller';
import {
  MemoryOpenApiController,
  MemoryOpenApiLegacyController,
} from './memory.openapi.controller';
import { MemoryAutomationTasksService } from './memory.automation';
import { OpenApiAccessService } from './openapi-access.service';
import { AiService } from './ai.service';
import { UsageMetricsService } from './usage-metrics.service';
import { OfflineDedupService } from './offline-dedup.service';
import { ContradictionService } from './contradiction.service';
import { SkillLifecycleService } from './skill-lifecycle.service';
import { BanksService } from './banks.service';
import { BankImportService } from './bank-import.service';
import { BankDispositionService } from './bank-disposition';
import { ConsolidationService } from './consolidation.service';
import { ConsolidationTriggerService } from './consolidation-trigger.service';
import { LinkIncrementalService } from './link-incremental.service';
import { NotifyService } from './notify.service';
import { RecallService } from './recall.service';
import { ReflectService } from './reflect.service';
import { RetainService } from './retain.service';
import { AiProvidersModule } from '../ai-providers/ai-providers.module';
import { MentalModelRefreshService } from './mental-model-refresh.service';
import { EpisodeIngestService } from './skill-auto/episode-ingest.service';
import { SkillAutogenTriggerService } from './skill-auto/skill-autogen-trigger.service';
import { SkillAutogenService } from './skill-auto/skill-autogen.service';
import { SkillRepairService } from './skill-auto/skill-repair.service';
import { EvolutionLedgerService } from './evolution-ledger.service';

@Module({
  imports: [AiProvidersModule],
  controllers: [
    MemoryController,
    MemoryOpenApiController,
    MemoryOpenApiLegacyController,
    BanksController,
  ],
  providers: [
    AiService,
    {
      provide: NOTIFIER_PORT,
      inject: [AiService],
      useFactory: (aiService: AiService): NotifierPort =>
        createNotifier(aiService),
    },
    UsageMetricsService,
    ApiKeyDbResolver,
    ApiCallLogWriter,
    {
      provide: API_KEY_RESOLVER,
      useExisting: ApiKeyDbResolver,
    },
    OfflineDedupService,
    ContradictionService,
    OpenApiAccessService,
    RetainService,
    RecallService,
    ReflectService,
    BanksService,
    BankImportService,
    BankDispositionService,
    NotifyService,
    MemoryAutomationTasksService,
    ConsolidationService,
    ConsolidationTriggerService,
    MentalModelRefreshService,
    SkillLifecycleService,
    LinkIncrementalService,
    EpisodeIngestService,
    SkillAutogenTriggerService,
    SkillAutogenService,
    SkillRepairService,
    EvolutionLedgerService,
  ],
  // BankImportService：危险区「按快照恢复」在 memory-console 侧调用
  exports: [AiService, RetainService, ConsolidationService, MentalModelRefreshService, OfflineDedupService, SkillLifecycleService, ContradictionService, LinkIncrementalService, BanksService, BankImportService, RecallService, ReflectService, BankDispositionService, EpisodeIngestService, SkillAutogenService, SkillRepairService, SkillAutogenTriggerService, EvolutionLedgerService, OpenApiAccessService, ApiCallLogWriter],
})
export class MemoryModule {}
