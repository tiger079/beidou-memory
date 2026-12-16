import { IsOptional, IsString } from 'class-validator';

export class SetupFixDto {
  /** 动作 id（`SETUP_FIX_ACTIONS` 之一）；成员校验在守卫里做，便于返回统一错误码 */
  @IsString()
  action!: string;

  /** 破坏性动作的二次确认：必须等于 `action` */
  @IsOptional()
  @IsString()
  confirm?: string;
}
