import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { NeedLogin } from '@server/platform/need-login.decorator';
import type {
  EvolutionAblationReport,
  EvolutionTrialListResult,
  EvolutionTrialView,
} from '@shared/api.interface';
import { EvolutionLedgerService } from '../memory/evolution-ledger.service';
import { resolvePage } from './console-mappers';
import {
  EvolutionBankQueryDto,
  EvolutionRegisterDto,
  EvolutionRollbackDto,
  EvolutionTrialListQueryDto,
} from './dto/evolution.dto';

@Controller('api/memory/evolution')
export class EvolutionController {
  constructor(private readonly ledgerService: EvolutionLedgerService) {}

  @Get('trials')
  async listTrials(
    @Query() query: EvolutionTrialListQueryDto,
  ): Promise<EvolutionTrialListResult> {
    const { page, pageSize } = resolvePage(query);
    return this.ledgerService.listTrials(
      query.bankId,
      query.status,
      page,
      pageSize,
    );
  }

  @Get('trials/:id')
  async getTrial(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: EvolutionBankQueryDto,
  ): Promise<EvolutionTrialView> {
    return this.ledgerService.getTrial(query.bankId, id);
  }

  @NeedLogin()
  @Post('trials')
  async registerTrial(
    @Body() dto: EvolutionRegisterDto,
  ): Promise<EvolutionTrialView> {
    return this.ledgerService.registerTrial(dto.bankId, dto);
  }

  @NeedLogin()
  @Post('trials/:id/evaluate')
  async evaluateTrial(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: EvolutionBankQueryDto,
  ): Promise<EvolutionTrialView> {
    return this.ledgerService.evaluateTrial(dto.bankId, id);
  }

  @NeedLogin()
  @Post('trials/:id/rollback')
  async rollbackTrial(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: EvolutionRollbackDto,
  ): Promise<EvolutionTrialView> {
    return this.ledgerService.rollbackTrial(dto.bankId, id, dto.reason);
  }

  @Get('ablation')
  async ablationReport(
    @Query() query: EvolutionBankQueryDto,
  ): Promise<EvolutionAblationReport> {
    return this.ledgerService.ablationReport(query.bankId);
  }
}
