import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { NeedLogin } from '@server/platform/need-login.decorator';
import type {
  BankImportResult,
  BankListItem,
  MemoryBank,
} from '@shared/api.interface';
import { CreateBankDto, UpdateBankDto } from './dto/bank.dto';
import { BankImportDto } from './dto/bank-import.dto';
import { BankImportService } from './bank-import.service';
import { BanksService } from './banks.service';

@Controller('api/memory')
export class BanksController {
  constructor(
    private readonly banksService: BanksService,
    private readonly bankImportService: BankImportService,
  ) {}

  @NeedLogin()
  @Post('banks/import')
  async importBank(@Body() dto: BankImportDto): Promise<BankImportResult> {
    return this.bankImportService.importBank(dto);
  }

  @Get('banks')
  async list(): Promise<BankListItem[]> {
    return this.banksService.listBanks();
  }

  @Get('banks/:id')
  async detail(@Param('id', ParseUUIDPipe) id: string): Promise<MemoryBank> {
    return this.banksService.getBank(id);
  }

  @NeedLogin()
  @Post('banks')
  async create(@Body() dto: CreateBankDto): Promise<MemoryBank> {
    return this.banksService.createBank(dto);
  }

  @NeedLogin()
  @Patch('banks/:id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBankDto,
  ): Promise<MemoryBank> {
    return this.banksService.updateBank(id, dto);
  }
}
