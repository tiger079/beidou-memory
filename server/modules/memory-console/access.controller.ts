import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { Transform, Type, type TransformFnParams } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';
import { NeedLogin } from '@server/platform/need-login.decorator';
import {
  API_CHANNELS,
  type ApiCallLogList,
  type ApiKeyListResponse,
  type ApiKeyRecord,
  type CreateApiKeyReq,
  type CreateApiKeyResult,
} from '@shared/api.interface';
import { ApiCallLogService } from './api-call-log.service';
import { ApiKeysService } from './api-keys.service';

/** 可选查询参数：前端「未选」会发空串，空串按未传处理 */
const emptyToUndefined = ({ obj, key, value }: TransformFnParams) =>
  obj[key] === '' ? undefined : value;

class CreateApiKeyDto implements CreateApiKeyReq {
  @IsUUID()
  agentId!: string;

  @IsString()
  @Length(1, 100)
  label!: string;
}

class ApiKeyListQueryDto {
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  agentId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  bankId?: string;
}

class ApiCallLogQueryDto {
  @IsUUID()
  bankId!: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  agentId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(API_CHANNELS)
  channel?: 'openapi' | 'mcp' | 'console' | 'other';

  @IsOptional()
  @Transform(emptyToUndefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(emptyToUndefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

/** 接入凭证与调用记录（读接口与控制台其它读接口一致不加登录门禁） */
@Controller('api/memory')
export class AccessController {
  constructor(
    private readonly apiKeysService: ApiKeysService,
    private readonly apiCallLogService: ApiCallLogService,
  ) {}

  @Get('api-keys')
  async listApiKeys(
    @Query() query: ApiKeyListQueryDto,
  ): Promise<ApiKeyListResponse> {
    return this.apiKeysService.list({
      agentId: query.agentId,
      bankId: query.bankId,
    });
  }

  @NeedLogin()
  @Post('api-keys')
  async createApiKey(@Body() dto: CreateApiKeyDto): Promise<CreateApiKeyResult> {
    return this.apiKeysService.issue(dto.agentId, dto.label);
  }

  @Get('api-call-logs')
  async listCallLogs(
    @Query() query: ApiCallLogQueryDto,
  ): Promise<ApiCallLogList> {
    return this.apiCallLogService.list({
      bankId: query.bankId,
      agentId: query.agentId,
      channel: query.channel,
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  // 动态路由放在所有静态路由之后
  @NeedLogin()
  @Post('api-keys/:id/disable')
  async disableApiKey(
    @Param('id') id: string,
  ): Promise<{ record: ApiKeyRecord }> {
    return this.apiKeysService.disable(id);
  }
}
