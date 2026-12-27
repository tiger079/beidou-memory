import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { NeedLogin } from '@server/platform/need-login.decorator';
import type {
  CanvasHistoryResult,
  CanvasPatchResult,
  CanvasRollbackResult,
  CanvasView,
  LedgerHistoryResult,
  LedgerListResult,
  LedgerPatchResult,
  LedgerRollbackResult,
  LedgerView,
} from '@shared/api.interface';
import { CanvasService } from './canvas.service';
import { WindowLedgerService } from './window-ledger.service';
import {
  CanvasBankQueryDto,
  CanvasHistoryQueryDto,
  CanvasPatchDto,
  CanvasRollbackDto,
  LedgerGetQueryDto,
  LedgerHistoryQueryDto,
  LedgerPatchDto,
  LedgerRollbackDto,
} from './dto/canvas.dto';

@Controller('api/memory')
export class CanvasController {
  constructor(
    private readonly canvasService: CanvasService,
    private readonly ledgerService: WindowLedgerService,
  ) {}

  @Get('canvas')
  async getCanvas(@Query() query: CanvasBankQueryDto): Promise<CanvasView> {
    return this.canvasService.getView(query.bankId);
  }

  @NeedLogin()
  @Post('canvas/patch')
  async patchCanvas(@Body() dto: CanvasPatchDto): Promise<CanvasPatchResult> {
    return this.canvasService.patch(dto.bankId, dto);
  }

  @NeedLogin()
  @Post('canvas/rollback')
  async rollbackCanvas(
    @Body() dto: CanvasRollbackDto,
  ): Promise<CanvasRollbackResult> {
    return this.canvasService.rollback(dto.bankId, dto.revision, dto.reason);
  }

  @Get('canvas/history')
  async canvasHistory(
    @Query() query: CanvasHistoryQueryDto,
  ): Promise<CanvasHistoryResult> {
    return this.canvasService.history(query.bankId, query.limit);
  }

  @Get('ledgers')
  async listLedgers(
    @Query() query: CanvasBankQueryDto,
  ): Promise<LedgerListResult> {
    return this.ledgerService.list(query.bankId);
  }

  @Get('ledger')
  async getLedger(@Query() query: LedgerGetQueryDto): Promise<LedgerView> {
    return this.ledgerService.getView(query.bankId, query.windowKey);
  }

  @NeedLogin()
  @Post('ledger')
  async patchLedger(@Body() dto: LedgerPatchDto): Promise<LedgerPatchResult> {
    return this.ledgerService.patch(dto.bankId, dto);
  }

  @NeedLogin()
  @Post('ledger/rollback')
  async rollbackLedger(
    @Body() dto: LedgerRollbackDto,
  ): Promise<LedgerRollbackResult> {
    return this.ledgerService.rollback(
      dto.bankId,
      dto.windowKey,
      dto.revision,
      dto.reason,
    );
  }

  @Get('ledger/history')
  async ledgerHistory(
    @Query() query: LedgerHistoryQueryDto,
  ): Promise<LedgerHistoryResult> {
    return this.ledgerService.history(
      query.bankId,
      query.windowKey,
      query.limit,
    );
  }
}
