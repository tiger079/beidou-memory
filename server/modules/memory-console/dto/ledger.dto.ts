import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

/** M4 计量概览查询：days 统计窗口天数，默认 7，上限 90 */
export class MetricsDaysQueryDto {
  @IsOptional()
  @Transform(({ obj, key, value }) => (obj[key] === '' ? undefined : value))
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  days?: number;
}

/** M2 信念账本分页查询 */
export class BeliefEventsQueryDto {
  @IsString()
  @IsNotEmpty()
  bankId!: string;

  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  pageSize?: string;
}

/** M5 content_refs 分页查询 */
export class ContentRefsQueryDto {
  @IsString()
  @IsNotEmpty()
  bankId!: string;

  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  pageSize?: string;
}

/** M5 content_refs 详情查询：bankId 用于库级隔离校验 */
export class ContentRefDetailQueryDto {
  @IsString()
  @IsNotEmpty()
  bankId!: string;
}

/** M3 离线去重合并手动触发 */
export class OfflineDedupTriggerDto {
  @IsUUID()
  bankId!: string;
}
