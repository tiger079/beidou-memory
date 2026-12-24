import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import type { ConsolidateReq } from '@shared/api.interface';

export class ConsolidateDto implements ConsolidateReq {
  @IsString()
  bankId!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @IsBoolean()
  incremental?: boolean;
}
