import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import type { CreateBankReq, UpdateBankReq } from '@shared/api.interface';

export class CreateBankDto implements CreateBankReq {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsString()
  background?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  skepticism?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  literalism?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  empathy?: number;

  @IsOptional()
  @IsBoolean()
  isShared?: boolean;

  @IsOptional()
  @IsBoolean()
  recallPruneEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  recallDedupEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  preferObservations?: boolean;

  @IsOptional()
  @IsBoolean()
  recallGateEnabled?: boolean;

  /** L1 技能门控（阶段 2），默认关闭 */
  @IsOptional()
  @IsBoolean()
  recallSkillGateEnabled?: boolean;

  /** 召回第六路 graph 通道（记忆间链接扩散），默认关闭 */
  @IsOptional()
  @IsBoolean()
  recallGraphEnabled?: boolean;

  /** retain 写入路径增量建边（temporal/semantic），默认关闭 */
  @IsOptional()
  @IsBoolean()
  linkIncrementalOnRetain?: boolean;

  /** null 表示使用全局默认阈值 0.35 */
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  recallMinScore?: number | null;
}

export class UpdateBankDto implements UpdateBankReq {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  background?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  skepticism?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  literalism?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  empathy?: number;

  @IsOptional()
  @IsBoolean()
  recallPruneEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  recallDedupEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  preferObservations?: boolean;

  @IsOptional()
  @IsBoolean()
  recallGateEnabled?: boolean;

  /** L1 技能门控（阶段 2），默认关闭 */
  @IsOptional()
  @IsBoolean()
  recallSkillGateEnabled?: boolean;

  /** 召回第六路 graph 通道（记忆间链接扩散），默认关闭 */
  @IsOptional()
  @IsBoolean()
  recallGraphEnabled?: boolean;

  /** retain 写入路径增量建边（temporal/semantic），默认关闭 */
  @IsOptional()
  @IsBoolean()
  linkIncrementalOnRetain?: boolean;

  /** null 表示恢复默认（无自定义阈值） */
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  recallMinScore?: number | null;
}
