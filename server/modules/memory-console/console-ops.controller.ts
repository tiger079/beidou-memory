import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { NeedLogin } from '@server/platform/need-login.decorator';
import type {
  BankEmbeddingConfig,
  BankSnapshotRecord,
  ClearBankResult,
  RestoreBankSnapshotResult,
  UpdateBankEmbeddingResult,
} from '@shared/api.interface';
import { BankEmbeddingService } from './bank-embedding.service';
import { BankSnapshotService } from './bank-snapshot.service';
import {
  BankSnapshotListQueryDto,
  CreateBankSnapshotDto,
  DeleteBankDto,
  UpdateBankEmbeddingConfigDto,
} from './dto/console-ops.dto';

/**
 * 危险区与库级嵌入配置。静态路径（bank-snapshots）写在 banks/:id 之前，
 * 避免将来新增动态段时被吃掉。
 */
@Controller('api/memory')
export class ConsoleOpsController {
  constructor(
    private readonly snapshotService: BankSnapshotService,
    private readonly embeddingService: BankEmbeddingService,
  ) {}

  @Get('bank-snapshots')
  async listBankSnapshots(
    @Query() query: BankSnapshotListQueryDto,
  ): Promise<BankSnapshotRecord[]> {
    return this.snapshotService.list(query.bankId);
  }

  @NeedLogin()
  @Post('bank-snapshots/:id/restore')
  async restoreBankSnapshot(
    @Param('id') id: string,
  ): Promise<RestoreBankSnapshotResult> {
    return this.snapshotService.restore(id);
  }

  @NeedLogin()
  @Post('banks/:id/snapshot')
  async createBankSnapshot(
    @Param('id') id: string,
    @Body() dto: CreateBankSnapshotDto,
  ): Promise<BankSnapshotRecord> {
    return this.snapshotService.snapshot(id, dto.reason ?? 'manual');
  }

  @NeedLogin()
  @Post('banks/:id/clear')
  async clearBank(@Param('id') id: string): Promise<ClearBankResult> {
    return this.snapshotService.clear(id);
  }

  @NeedLogin()
  @Post('banks/:id/delete')
  async deleteBank(
    @Param('id') id: string,
    @Body() dto: DeleteBankDto,
  ): Promise<{ snapshotId: string; deleted: Record<string, number> }> {
    return this.snapshotService.deleteBank(id, dto.confirmName);
  }

  @Get('banks/:id/embedding-config')
  async getBankEmbeddingConfig(
    @Param('id') id: string,
  ): Promise<BankEmbeddingConfig> {
    return this.embeddingService.get(id);
  }

  @NeedLogin()
  @Patch('banks/:id/embedding-config')
  async updateBankEmbeddingConfig(
    @Param('id') id: string,
    @Body() dto: UpdateBankEmbeddingConfigDto,
  ): Promise<UpdateBankEmbeddingResult> {
    return this.embeddingService.update(id, { model: dto.model ?? null });
  }
}
