import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import type {
  MemoryNetworkType,
  RecallReq,
  Speaker,
} from '@shared/api.interface';
import { MEMORY_NETWORKS, SPEAKERS } from '@shared/api.interface';

export class RecallDto implements RecallReq {
  @IsUUID()
  bankId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(8000)
  query!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100000)
  tokenBudget?: number;

  @IsOptional()
  @IsBoolean()
  rerank?: boolean;

  @IsOptional()
  @IsBoolean()
  prune?: boolean;

  @IsOptional()
  @IsBoolean()
  dedup?: boolean;

  @IsOptional()
  @IsBoolean()
  preferObservations?: boolean;

  @IsOptional()
  @IsArray()
  @IsIn(MEMORY_NETWORKS, { each: true })
  @Type(() => String)
  networks?: MemoryNetworkType[];

  @IsOptional()
  @IsBoolean()
  includeSourceFacts?: boolean;

  @IsOptional()
  @IsInt()
  @Min(200)
  @Max(20000)
  sourceFactsTokenBudget?: number;

  @IsOptional()
  @IsArray()
  @IsIn(SPEAKERS, { each: true })
  @Type(() => String)
  speakers?: Speaker[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  @Type(() => String)
  tags?: string[];
}
