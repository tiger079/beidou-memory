import { Logger } from '@nestjs/common';

/**
 * 通知端口：把「给记忆库所有者推送周报 / 反思摘要」抽象成可替换接缝。
 *
 * - 托管形态：托管适配层走平台消息插件实例。
 * - 自部署形态：`server/platform/adapters/local/local-notifier.adapter.ts`
 *   降级为结构化日志，可选 `NOTIFY_WEBHOOK_URL` 转发（企业微信/钉钉自定义机器人）。
 *
 * 端口刻意保持「尽力而为」语义：发送失败只记日志，绝不影响主流程
 * （与既有 NotifyService 的 try/catch 隔离保持一致）。
 */

export const NOTIFIER_PORT = 'PLATFORM_NOTIFIER_PORT';

export interface NotifierPort {
  /** 通道名，仅用于日志与运维识别 */
  readonly channel: string;
  sendSummary(
    receiverIds: string[],
    title: string,
    content: string,
  ): Promise<void>;
}

/** 无通知通道时的静默实现：只落日志，供纯内网/单用户部署使用 */
export class LogOnlyNotifier implements NotifierPort {
  readonly channel = 'log';
  private readonly logger = new Logger(LogOnlyNotifier.name);

  async sendSummary(
    receiverIds: string[],
    title: string,
    content: string,
  ): Promise<void> {
    this.logger.log(
      `通知降级为日志（收件人 ${receiverIds.length} 人）：${title}\n${content}`,
    );
  }
}
