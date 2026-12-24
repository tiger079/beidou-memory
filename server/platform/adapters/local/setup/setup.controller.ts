import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  Logger,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { RequestWithUserContext } from '../../../platform.types';
import { readAccounts } from '../local-session';
import { SetupHealthService } from './setup-health.service';
import { SetupStatusService } from './setup-status.service';
import { SetupFixDto } from './setup-fix.dto';
import {
  MAX_JOB_LIST_LIMIT,
  DEFAULT_JOB_LIST_LIMIT,
  SetupFixService,
} from './fix/setup-fix.service';
import {
  SETUP_CONFIRM_HEADER,
  SETUP_TOKEN_HEADER,
  decideSetupWrite,
  type SetupWriteDecision,
} from './setup-write.guard';
import type {
  SetupFixAction,
  SetupFixJob,
  SetupHealthResult,
  SetupRequestFacts,
} from './setup.types';
import type { SetupStatus } from '@shared/setup-status';

const logger = new Logger('SetupController');

function headerOf(request: Request, name: string): string | undefined {
  const raw: string | string[] | undefined = request.headers[name];
  if (Array.isArray(raw)) return raw[0];
  return raw;
}

/**
 * 体检用的请求事实（v1.78.4）：只取判定"这次请求是什么协议"所需的最小集合。
 * `req.protocol` 已受 `app.set('trust proxy', true)` 影响：反代正确透传
 * `X-Forwarded-Proto` 时它就是真实客户端协议。
 */
function requestFacts(req: Request): SetupRequestFacts {
  return {
    protocol: req.protocol,
    secure: req.secure,
    host: req.get('host') ?? null,
    forwardedProto: headerOf(req, 'x-forwarded-proto') ?? null,
    forwardedFor: headerOf(req, 'x-forwarded-for') ?? null,
  };
}

function toException(
  decision: Extract<SetupWriteDecision, { allowed: false }>,
): HttpException {
  const body = { code: decision.code, message: decision.message };
  if (decision.status === 401) return new UnauthorizedException(body);
  if (decision.status === 403) return new ForbiddenException(body);
  return new BadRequestException(body);
}

/**
 * 部署体检与修复（自部署专属；托管根不注册本模块 → `/api/setup/*` 404）。
 *
 * 读接口（`GET health`）由既有 `LocalReadAuthGuard` 统一把关：
 * 配了 `CONSOLE_USERS` 就需要登录，未配置则放行。
 * 写接口（`POST fix`）按 `decideSetupWrite` 单独判定。
 */
@Controller('api/setup')
export class SetupController {
  constructor(
    private readonly health: SetupHealthService,
    private readonly fix: SetupFixService,
    private readonly status: SetupStatusService,
  ) {}

  /**
   * 安装向导状态（免登录）。
   * 只回状态与键名：任何配置值、任何密钥都不出现在响应里。
   */
  @Get('status')
  async getStatus(): Promise<SetupStatus> {
    return this.status.collect();
  }

  @Get('health')
  async getHealth(@Req() req: Request): Promise<SetupHealthResult> {
    return this.health.collect(requestFacts(req));
  }

  /** 最近任务（`startedAt` 倒序，最多 20 条，30 分钟过期后消失） */
  @Get('fix')
  listFixes(@Query('limit') limit?: string): { jobs: SetupFixJob[] } {
    const parsed: number = Number.parseInt(limit ?? '', 10);
    const effective: number = Number.isFinite(parsed)
      ? Math.min(Math.max(parsed, 1), MAX_JOB_LIST_LIMIT)
      : DEFAULT_JOB_LIST_LIMIT;
    return { jobs: this.fix.list(effective) };
  }

  @Get('fix/:jobId')
  getFix(@Param('jobId') jobId: string): SetupFixJob {
    return this.fix.get(jobId);
  }

  @Post('fix')
  async runFix(
    @Req() req: Request,
    @Body() dto: SetupFixDto,
  ): Promise<SetupFixJob> {
    const userId: string | undefined = (req as Request & RequestWithUserContext)
      .userContext?.userId;

    const decision: SetupWriteDecision = decideSetupWrite({
      action: dto.action,
      accountCount: readAccounts().length,
      userId,
      confirmHeader: headerOf(req, SETUP_CONFIRM_HEADER),
      confirmBody: dto.confirm,
      tokenHeader: headerOf(req, SETUP_TOKEN_HEADER),
      expectedToken: process.env.SETUP_TOKEN ?? '',
    });

    if (decision.allowed === false) {
      if (decision.status === 401) {
        logger.warn(`拒绝修复动作 ${dto.action}：未登录`);
      }
      throw toException(decision);
    }

    if (decision.authMode === 'header-confirm') {
      logger.warn(
        `[setup] 免登录模式执行修复动作 ${decision.action}（未配置 CONSOLE_USERS，仅靠 X-Setup-Confirm 把关）`,
      );
    }

    const action: SetupFixAction = decision.action;
    // before 快照在动作开始前取，任务态里 before/after 是验收的唯一依据
    const job: SetupFixJob = await this.fix.start(action);
    logger.warn(`[setup] 已启动修复任务 ${action} → jobId=${job.jobId}（${decision.authMode}）`);
    return job;
  }
}
