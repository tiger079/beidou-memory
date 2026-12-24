import { Body, Controller, Logger, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type {
  WizardApplyResult,
  WizardEmbedProbeResult,
  WizardModelsResult,
  WizardProbeResult,
  WizardValidateResult,
} from '@shared/setup-wizard';
import {
  WizardApplyDto,
  WizardEmbedProbeDto,
  WizardProbeDto,
  WizardServiceDto,
  WizardValidateDto,
} from './setup-wizard.dto';
import { SETUP_TOKEN_HEADER } from './setup-wizard.guard';
import { SetupWizardService } from './setup-wizard.service';

const logger = new Logger('SetupWizardController');

function headerOf(request: Request, name: string): string | undefined {
  const raw: string | string[] | undefined = request.headers[name];
  if (Array.isArray(raw)) return raw[0];
  return raw;
}

/** 限流按来源计：反代后所有请求共享一个 IP 是可接受的（单容器自部署） */
function clientOf(request: Request): string {
  return request.ip ?? request.socket?.remoteAddress ?? 'unknown';
}

/**
 * 安装向导后端（自部署专属；托管根不注册本模块 → `/api/setup/*` 404）。
 *
 * 三个端点都**不经 CSRF 双提交**（`/api/setup/wizard/` 在中间件里豁免）：
 * 鉴权靠 URL token 而不是 cookie，CSRF 的威胁模型（借用受害者会话）不成立，
 * 且豁免后 `curl -H "X-Setup-Token: …"` 可直接完成自动化部署。
 */
@Controller('api/setup/wizard')
export class SetupWizardController {
  constructor(private readonly wizard: SetupWizardService) {}

  /** 试探模型端点：返回 chat 延迟与 embed 维度，密钥只回掩码 */
  @Post('probe-model')
  async probe(
    @Req() req: Request,
    @Body() dto: WizardProbeDto,
  ): Promise<WizardProbeResult> {
    this.wizard.checkAccess(clientOf(req), headerOf(req, SETUP_TOKEN_HEADER));
    return this.wizard.probe(dto);
  }

  /** 第 2 步：服务端代理 GET {baseUrl}/models，绕开浏览器 CORS。 */
  @Post('list-models')
  async listModels(
    @Req() req: Request,
    @Body() dto: WizardServiceDto,
  ): Promise<WizardModelsResult> {
    this.wizard.checkAccess(clientOf(req), headerOf(req, SETUP_TOKEN_HEADER));
    return this.wizard.listModels(dto);
  }

  /** 第 2 步：选中嵌入模型后只探一次 /embeddings，返回推荐维度。 */
  @Post('probe-embedding')
  async probeEmbedding(
    @Req() req: Request,
    @Body() dto: WizardEmbedProbeDto,
  ): Promise<WizardEmbedProbeResult> {
    this.wizard.checkAccess(clientOf(req), headerOf(req, SETUP_TOKEN_HEADER));
    return this.wizard.probeEmbedding(dto);
  }

  /** 静态校验 + 维度分流；不写盘、不调模型（维度由页面探测后传入） */
  @Post('validate')
  async validate(
    @Req() req: Request,
    @Body() dto: WizardValidateDto,
  ): Promise<WizardValidateResult> {
    this.wizard.checkAccess(clientOf(req), headerOf(req, SETUP_TOKEN_HEADER));
    return this.wizard.validate(dto);
  }

  /** 落盘：写 runtime.env → 回读校验 → setup-state.json=initialized → 销毁 token */
  @Post('apply')
  async apply(
    @Req() req: Request,
    @Body() dto: WizardApplyDto,
  ): Promise<WizardApplyResult> {
    this.wizard.checkAccess(clientOf(req), headerOf(req, SETUP_TOKEN_HEADER));
    const result: WizardApplyResult = await this.wizard.apply(dto);
    logger.warn(
      `[setup] 向导提交成功（来源 ${clientOf(req)}）：${result.savedKeys.join(', ')}`,
    );
    return result;
  }
}
