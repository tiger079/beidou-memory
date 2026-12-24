import { Controller, Get, Query } from '@nestjs/common';
import { Transform, Type, type TransformFnParams } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import type { DailyMemoryStats } from '@shared/api.interface';
import { MemoryStatsService } from './memory-stats.service';

const DEFAULT_DAYS = 14;

class DailyStatsQueryDto {
  /** 缺省=全局跨库聚合（总览页）；传具体库保持单库口径 */
  @IsOptional()
  @Transform(({ obj, key, value }: TransformFnParams) =>
    obj[key] === '' ? undefined : value,
  )
  @IsUUID()
  bankId?: string;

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

@Controller('api/memory')
export class MemoryStatsController {
  constructor(private readonly statsService: MemoryStatsService) {}

  @Get('stats/daily')
  async daily(@Query() query: DailyStatsQueryDto): Promise<DailyMemoryStats> {
    return this.statsService.dailyStats(
      query.bankId ?? null,
      query.days ?? DEFAULT_DAYS,
    );
  }
}
