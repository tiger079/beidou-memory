import { Transform } from 'class-transformer';
import {
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import {
  API_CHANNELS,
  SPEAKERS,
  type ApiChannel,
} from '@shared/api.interface';

export class ListQueryDto {
  @IsString()
  @IsNotEmpty()
  bankId!: string;

  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  pageSize?: string;

  @IsOptional()
  @IsString()
  keyword?: string;

  /** v1.94.0 按说话人筛选（缺省不筛） */
  @IsOptional()
  @Transform(({ obj, key }) => (obj[key] === '' ? undefined : obj[key]))
  @IsIn(SPEAKERS)
  speaker?: string;
}

export class AuditListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsString()
  status?: string;

  /** 时间窗起点（含），ISO 8601；前端选「全部」发空串时按未筛选处理 */
  @IsOptional()
  @Transform(({ obj, key }) => (obj[key] === '' ? undefined : obj[key]))
  @IsISO8601()
  from?: string;

  /** 时间窗终点（含），ISO 8601 */
  @IsOptional()
  @Transform(({ obj, key }) => (obj[key] === '' ? undefined : obj[key]))
  @IsISO8601()
  to?: string;

  /** 通道筛选由 retain_audit.source 前缀派生；缺省不传即不过滤 */
  @IsOptional()
  @Transform(({ obj, key }) => (obj[key] === '' ? undefined : obj[key]))
  @IsIn([...API_CHANNELS, 'all'])
  channel?: ApiChannel | 'all';
}
