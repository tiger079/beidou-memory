import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class SkillCardListQueryDto {
  @IsUUID()
  bankId!: string;

  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  pageSize?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  keyword?: string;
}

export class SkillEventListQueryDto {
  @IsUUID()
  bankId!: string;

  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  pageSize?: string;
}

export class SkillCardStatusCountsQueryDto {
  @IsUUID()
  bankId!: string;
}

/** 控制台点赞/点踩 */
export class SkillCardFeedbackDto {
  @IsUUID()
  bankId!: string;

  @IsIn(['up', 'down'])
  direction!: 'up' | 'down';
}

/** 控制台手工归档/复健 */
export class SkillCardActionDto {
  @IsUUID()
  bankId!: string;
}

/** v1.48.0 控制台版本还原：还原到 contentHistory 中指定版本号 */
export class SkillCardRestoreDto {
  @IsUUID()
  bankId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}
