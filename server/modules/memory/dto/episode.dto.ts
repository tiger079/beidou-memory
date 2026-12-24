import {
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { EPISODE_OUTCOMES } from '@shared/api.interface';
import type {
  EpisodeOutcome,
  EpisodeReward,
  OpenApiEpisodeIngestReq,
  TaskEpisodeStep,
} from '@shared/api.interface';

export class EpisodeStepDto implements TaskEpisodeStep {
  @IsString()
  @MaxLength(4000)
  obs!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  action!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  tool?: string;

  @IsOptional()
  @IsBoolean()
  ok?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  detail?: string;
}

export class EpisodeRewardDto implements EpisodeReward {
  @IsOptional()
  @IsNumber()
  goalAchievement?: number;

  @IsOptional()
  @IsNumber()
  processQuality?: number;

  @IsOptional()
  @IsNumber()
  userSatisfaction?: number;
}

export class OpenApiEpisodeDto implements OpenApiEpisodeIngestReq {
  @IsUUID()
  agentId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  taskId?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(8000)
  goal!: string;

  @IsString()
  @IsIn(EPISODE_OUTCOMES)
  outcome!: 'success' | 'failure' | 'unknown';

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EpisodeStepDto)
  steps!: TaskEpisodeStep[];

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => EpisodeRewardDto)
  reward?: EpisodeReward;

  @IsOptional()
  @IsISO8601()
  occurredAt?: string;
}
