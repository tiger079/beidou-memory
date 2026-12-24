import type { TFunction } from 'i18next';
import type { AccessCard } from '@shared/api.interface';
import {
  buildMcpConnections as buildSharedMcpConnections,
  type McpConnectionItem,
} from '@shared/mcp-connections';
import { resolveAppUrl } from '@client/src/platform/resolve-app-url';
import { SELF_HOST_BUILD } from '@client/src/runtime-flags';
import { AGENT_CHANNEL_LABEL_KEYS } from './agent-constants';

const RETAIN_API_PATH = '/api/memory/retain';

/** 口径版本号（“口径版本”前缀与英文措辞走 i18n 的 card.specVersion） */
export const ACCESS_CARD_SPEC_VERSION = 'v1.94.0 · 2026-12-16';

/**
 * 通道 D 的形态提示（v1.65.1 按构建形态分支）：
 * 自部署下 `/mcp` 就在本部署上，提“托管/平台网关”只会让运维困惑；
 * 托管构建才需要提示改走平台 MCP 网关。
 */
export const mcpFormHintKey = (): string =>
  SELF_HOST_BUILD ? 'card.mcpFormHintSelfHost' : 'card.mcpFormHintHosted';

export const resolveCardUrls = (text: string): string => {
  const baseUrl: string = resolveAppUrl(RETAIN_API_PATH).replace(
    /\/api\/memory\/retain$/u,
    ''
  );
  return text.split('https://<应用域名>').join(baseUrl);
};

/**
 * 自部署原生 MCP 的两条连接串，直接复用 `@shared/mcp-connections` 的单一事实源
 * （单库 `/mcp/<agentId>`、多库 `/mcp`，命令里的 slug 也由该模块处理）。
 */
export const buildMcpConnections = (card: {
  agentId: string;
  agentName: string;
  bankId?: string;
}): McpConnectionItem[] =>
  buildSharedMcpConnections({
    agentId: card.agentId,
    agentName: card.agentName,
    baseUrl: resolveAppUrl('/'),
    bankId: card.bankId,
  });

/** MCP 段里的 URL 已是 `resolveAppUrl` 的真实地址，不再走 `resolveCardUrls` 替换 */
const buildMcpSection = (card: AccessCard, t: TFunction<'agents'>): string[] => {
  const connections: McpConnectionItem[] = buildMcpConnections(card);
  const lines: string[] = [
    t('cardText.mcpHeading'),
    t(mcpFormHintKey()),
    '',
  ];
  connections.forEach((connection: McpConnectionItem) => {
    lines.push(
      connection.label,
      connection.command,
      connection.requiresBankId
        ? t('cardText.mcpMultiNote', { bankId: card.bankId })
        : t('cardText.mcpSingleNote', { bankId: card.bankId }),
      ''
    );
  });
  lines.push(t('cardText.mcpDisabledNote'));
  return lines;
};

export const buildCardText = (card: AccessCard, t: TFunction<'agents'>): string => {
  const lines: string[] = [
    t('cardText.header', { agent: card.agentName, bank: card.bankName }),
    '',
    t('card.stepsHeading'),
    t('card.steps'),
    '',
    t('cardText.agentIdLine', { id: card.agentId }),
    t('cardText.bankIdLine', { id: card.bankId }),
    t('cardText.channelLine', {
      channel: card.channel,
      name: t(AGENT_CHANNEL_LABEL_KEYS[card.channel]),
    }),
    '',
    t('cardText.channelOpsHeading'),
    resolveCardUrls(card.channelGuide),
    '',
  ];
  if (card.channel === 'D') {
    lines.push(...buildMcpSection(card, t), '');
  }
  lines.push(
    t('cardText.retainSpecHeading'),
    card.retainFieldsSpec,
    '',
    t('cardText.recallExampleHeading'),
    resolveCardUrls(card.recallExample),
    '',
    t('cardText.recallInjectionHeading'),
    card.recallInjectionSpec,
    '',
    t('card.specVersion', { version: ACCESS_CARD_SPEC_VERSION })
  );
  return lines.join('\n');
};
