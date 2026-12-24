import {
  Allow,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsISO8601,
  IsIn,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  RETAIN_MESSAGE_ROLES,
  SPEAKERS,
  type RetainReq,
} from '@shared/api.interface';

export class RetainMessageDto {
  @IsString()
  @IsIn(RETAIN_MESSAGE_ROLES)
  role!: 'user' | 'assistant' | 'system' | 'tool';

  @IsString()
  @IsNotEmpty()
  @MaxLength(20000)
  content!: string;

  @IsOptional()
  @IsISO8601()
  at?: string;
}

class SkillCardDecisionGuidanceDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  preference?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  antiPattern?: string[];
}

export class SkillCardDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name!: string;

  @IsOptional()
  @IsString()
  invocationGuide?: string;

  /** 新卡初始 η（0-1，缺省 0.5）；同名归并保留旧卡 η（v1.50.0） */
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  eta?: number;

  /** 结构化步骤：字符串数组 / 对象数组 / 对象映射均可，服务端归一 */
  @IsOptional()
  @Allow()
  procedure?: unknown;

  /** 参数说明：对象数组 / 字符串数组 / 对象映射均可，服务端归一 */
  @IsOptional()
  @Allow()
  parameters?: unknown;

  @IsOptional()
  @IsArray()
  examples?: unknown[];

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => SkillCardDecisionGuidanceDto)
  decisionGuidance?: { preference?: string[]; antiPattern?: string[] };
}

export class RetainDto implements RetainReq {
  @IsUUID()
  bankId!: string;

  @ValidateIf((o: RetainDto) => !Array.isArray(o.messages) || o.messages.length === 0)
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
