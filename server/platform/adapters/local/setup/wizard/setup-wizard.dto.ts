import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** 单个 OpenAI 兼容服务的最小入参（模型列表/嵌入探测复用）。 */
export class WizardServiceDto {
  @IsString()
  @MaxLength(500)
  baseUrl!: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  apiKey?: string;

  /** 仅模型列表用于决定「留空时回落到哪一枚已保存密钥」 */
  @IsOptional()
  @IsIn(['chat', 'embed'])
  service?: 'chat' | 'embed';
}

/** 探测入参：页面填什么就探什么，不落盘 */
export class WizardProbeDto extends WizardServiceDto {
  @IsOptional()
  @IsBoolean()
  sameService?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  embedBaseUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  embedApiKey?: string;

  @IsString()
  @MaxLength(200)
  chatModel!: string;

  @IsString()
  @MaxLength(200)
  embedModel!: string;
}

export class WizardEmbedProbeDto extends WizardServiceDto {
  @IsString()
  @MaxLength(200)
  embedModel!: string;
}

export class WizardValuesDto extends WizardProbeDto {
  @IsOptional()
  @IsString()
  @MaxLength(20000)
  consoleUsers?: string;
}

export class WizardValidateDto extends WizardValuesDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20000)
  modelDims?: number;
}

export class WizardApplyDto extends WizardValidateDto {}
