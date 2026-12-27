import { Module } from '@nestjs/common';
import { AiProvidersModule } from '../ai-providers/ai-providers.module';
import { MemoryModule } from '../memory/memory.module';
import { AgentsService } from './agents.service';
import { ApiCallLogService } from './api-call-log.service';
import { ApiKeysService } from './api-keys.service';
import { AccessController } from './access.controller';
import { BankEmbeddingService } from './bank-embedding.service';
import { BankSnapshotService } from './bank-snapshot.service';
import { CanvasController } from './canvas.controller';
import { EvolutionController } from './evolution.controller';
import { CanvasService } from './canvas.service';
import { WindowLedgerService } from './window-ledger.service';
import { ConsoleOpsController } from './console-ops.controller';
import { OperationsController } from './operations.controller';
import { OperationsService } from './operations.service';
import { AuditService } from './audit.service';
import { ConsolidationViewService } from './consolidation-view.service';
import { ConsoleController } from './console.controller';
import { DocumentsService } from './documents.service';
import { EntitiesService } from './entities.service';
import { EntityMergeService } from './entity-merge.service';
import { ExportService } from './export.service';
import { ExtractPreviewService } from './extract-preview.service';
import { GraphService } from './graph.service';
import { LedgerController } from './ledger.controller';
import { LedgerService } from './ledger.service';
import { LinkBuilderService } from './link-builder.service';
import { MemoryStatsController } from './memory-stats.controller';
import { MemoryStatsService } from './memory-stats.service';
import { MentalModelsService } from './mental-models.service';
import { NetworksService } from './networks.service';
import { OpsService } from './ops.service';
import { OverviewController } from './overview.controller';
import { OverviewService } from './overview.service';
import { SkillCardsService } from './skill-cards.service';
import { SkillCandidatesConsoleService } from './skill-candidates.service';

@Module({
  imports: [AiProvidersModule, MemoryModule],
  controllers: [
    ConsoleController,
    LedgerController,
    MemoryStatsController,
    OverviewController,
    AccessController,
    OperationsController,
    ConsoleOpsController,
    CanvasController,
    EvolutionController,
  ],
  providers: [
    NetworksService,
    EntitiesService,
    GraphService,
    AuditService,
    DocumentsService,
    OpsService,
    ConsolidationViewService,
    LedgerService,
    SkillCardsService,
    SkillCandidatesConsoleService,
    EntityMergeService,
    LinkBuilderService,
    ExportService,
    ExtractPreviewService,
    AgentsService,
    MentalModelsService,
    MemoryStatsService,
    OverviewService,
    ApiKeysService,
    ApiCallLogService,
    OperationsService,
    BankSnapshotService,
    BankEmbeddingService,
    CanvasService,
    WindowLedgerService,
  ],
  exports: [
    NetworksService,
    EntitiesService,
    MentalModelsService,
    SkillCardsService,
    LinkBuilderService,
  ],
})
export class MemoryConsoleModule {}
