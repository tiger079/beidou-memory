import {
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { EVOLUTION_ACTIONS } from '@shared/api.interface';

export class EvolutionBankQueryDto {
  @IsUUID()
  bankId!: string;
}

export class EvolutionTrialListQueryDto {
  @IsUUID()
  bankId!: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  pageSize?: string;
}

export class EvolutionRegisterDto {
  @IsUUID()
  bankId!: string;

  @IsUUID()
  targetId!: string;

  @IsIn(EVOLUTION_ACTIONS)
  action!: 'archive' | 'restore_version';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version?: number;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  proposalId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  category?: string;

  @IsOptional()
  @IsObject()
  prediction?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  rollbackThresholds?: {
    maxEtaDrop?: number;
    minNewTrials?: number;
    minPassRate?: number;
    maxTokenIncrease?: number;
  };
}

export class EvolutionRollbackDto {
  @IsUUID()
  bankId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
