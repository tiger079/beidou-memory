import { Transform, Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsOptional, IsUUID } from 'class-validator';
import { LINK_FAMILIES } from '@shared/relation-taxonomy';
import { LINK_BUILD_MODES } from '@shared/api.interface';

/**
 * 链接层构建入参：bankId 省略 = 遍历全部记忆库；
 * families 为逗号分隔族名（如 entity,causal），缺省全量四族
 */
export class LinkBuildDto {
  @IsOptional()
  @IsUUID()
  bankId?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((item: string) => item.trim())
          .filter((item: string) => item.length > 0)
      : value,
  )
  @IsArray()
  @Type(() => String)
  @IsIn(LINK_FAMILIES, { each: true })
  families?: ('temporal' | 'semantic' | 'entity' | 'causal')[];

  /** 构建模式：缺省 incremental；单环境应用全量重建必须 mode=full + confirmFull=true */
  @IsOptional()
  @IsIn(LINK_BUILD_MODES)
  mode?: 'incremental' | 'full';

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === 'true')
  @IsBoolean()
  confirmFull?: boolean;
}

/** 链接层统计入参：单库必填 */
export class LinkStatsQueryDto {
  @IsUUID()
  bankId!: string;
}
