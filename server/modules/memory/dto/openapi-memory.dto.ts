import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsObject,
  IsOptional,
  ValidateIf,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { RetainMessageDto, SkillCardDto } from './retain.dto';
import {
  MEMORY_NETWORKS,
  SKILL_TRIAL_OUTCOMES,
  SPEAKERS,
} from '@shared/api.interface';
import type {
  MemoryNetworkType,
  OpenApiRecallReq,
  OpenApiRetainReq,
  OpenApiSkillTrialReq,
} from '@shared/api.interface';

export class OpenApiRetainDto implements OpenApiRetainReq {
  @IsUUID()
  agentId!: string;

  @ValidateIf(
    (o: OpenApiRetainDto) => !Array.isArray(o.messages) || o.messages.length === 0,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(60000)
  content!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  source!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  taskId?: string;

  @IsOptional()
  @IsISO8601()
  occurredAt?: string;

  @IsOptional()
  @IsBoolean()
  skipIntegration?: boolean;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => SkillCardDto)
  skillCard?: SkillCardDto;

  @IsOptional()
  @IsIn(SPEAKERS)
  speaker?: 'user' | 'assistant' | 'system' | 'tool' | 'external';

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RetainMessageDto)
  messages?: RetainMessageDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  context?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  tags?: string[];
}

/** L1 阶段2：trial 上报（同步处理） */
export class SkillTrialDto implements OpenApiSkillTrialReq {
  @IsUUID()
  agentId!: string;

  @IsUUID()
  skillCardId!: string;

  @IsIn(SKILL_TRIAL_OUTCOMES)
  outcome!: 'pass' | 'fail';

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsISO8601()
  occurredAt?: string;
}

/** refId 由 query 提供；agentId 由路径段 /openapi/memory/agents/:agentId 提供 */
export class OpenApiContentRefDto {
  @IsUUID()
  refId!: string;
}

export class OpenApiRecallDto implements OpenApiRecallReq {
  @IsUUID()
  agentId!: string;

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

  /**
   * openapi 通道：调用方未显式传参时默认 false，
   * 避免每次召回都串一次 LLM 去重（bank 级默认值与控制台行为不变）
   */
  @Transform(
    ({ obj, key, value }: {
      obj: Record<string, unknown>;
      key: string;
      value: unknown;
    }) => (obj[key] === undefined ? false : value),
  )
  @IsOptional()
  @IsBoolean()
  dedup: boolean = false;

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
  speakers?: ('user' | 'assistant' | 'system' | 'tool' | 'external')[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  @Type(() => String)
  tags?: string[];
}
