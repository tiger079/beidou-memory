import { Controller, Get, Query } from '@nestjs/common';
import { Transform, Type, type TransformFnParams } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import type { BankOverview, GlobalOverview } from '@shared/api.interface';
import { OverviewService } from './overview.service';

const DEFAULT_DAYS = 14;

class GlobalOverviewQueryDto {
  @IsOptional()
  @Transform(({ obj, key, value }: TransformFnParams) =>
    obj[key] === '' ? undefined : value,
  )
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  days?: number;
}

class BankOverviewQueryDto {
  @IsUUID()
  bankId!: string;

  @IsOptional()
  @Transform(({ obj, key, value }: TransformFnParams) =>
    obj[key] === '' ? undefined : value,
  )
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  days?: number;
}

/** 控制台总览：全局跨库视角 + 库内视角（只读，与其他 console 读接口同样不加登录门禁） */
@Controller('api/memory/overview')
export class OverviewController {
  constructor(private readonly overviewService: OverviewService) {}

  @Get('global')
  async global(@Query() query: GlobalOverviewQueryDto): Promise<GlobalOverview> {
    return this.overviewService.globalOverview(query.days ?? DEFAULT_DAYS);
  }

  @Get('bank')
  async bank(@Query() query: BankOverviewQueryDto): Promise<BankOverview> {
    return this.overviewService.bankOverview(
      query.bankId,
      query.days ?? DEFAULT_DAYS,
    );
  }
}
