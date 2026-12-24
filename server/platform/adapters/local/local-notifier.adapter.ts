import { Logger } from '@nestjs/common';
import type { NotifierPort } from '../../notifier.port';
import { readIntEnv } from '@server/common/utils/env';

/**
 * 自部署通知通道：默认结构化日志；配置 `NOTIFY_WEBHOOK_URL` 时转发到
 * 企业微信 / 钉钉 / 平台自定义机器人等任意接受 `{text}` 的 webhook。
 *
 * 刻意保持「尽力而为」：任何失败只记日志，不抛给调用方（与托管形态一致）。
 */
export class LocalNotifier implements NotifierPort {
  readonly channel: string;
  private readonly logger = new Logger(LocalNotifier.name);
  private readonly webhookUrl: string;
  private readonly timeoutMs: number;

  constructor() {
    this.webhookUrl = (process.env.NOTIFY_WEBHOOK_URL ?? '').trim();
    this.channel = this.webhookUrl.length > 0 ? 'webhook' : 'log';
    this.timeoutMs = readIntEnv('NOTIFY_WEBHOOK_TIMEOUT_MS', 5000);
  }

  async sendSummary(
    receiverIds: string[],
    title: string,
    content: string,
  ): Promise<void> {
    if (this.webhookUrl.length === 0) {
      this.logger.log(
        `通知（日志通道，${receiverIds.length} 位收件人）：${title}\n${content}`,
      );
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response: Response = await fetch(this.webhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: `${title}\n${content}` }),
        signal: controller.signal,
      });
      if (!response.ok) {
        this.logger.warn(`通知 webhook 返回 ${response.status}`);
      }
    } catch (error) {
      this.logger.error(
        '通知 webhook 发送失败',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
