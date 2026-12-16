/**
 * 「复制给 AI Agent 的接入提示词」的唯一构造器（v1.94.7）。
 *
 * 与 `docs/connect-with-agent.md` 同口径：提示词是**给另一个 AI 助手读的自然语言指令**，
 * 不是密钥容器。因此：
 * - 只填部署地址、agentId、库名与端点形状；
 * - **永远不拼凭证**（key 由用户自己粘贴，构造器没有接收 key 的参数）；
 * - 语言保持中文（与接入卡、文档一致），不参与控制台 i18n。
 */

export interface AgentConnectPromptInput {
  /** 实例根地址（末尾斜杠会被归一化掉） */
  baseUrl: string;
  agentId: string;
  agentName: string;
  bankId: string;
  bankName: string;
}

const trimBase = (baseUrl: string): string => baseUrl.replace(/\/+$/u, '');

export const buildAgentConnectPrompt = (input: AgentConnectPromptInput): string => {
  const base: string = trimBase(input.baseUrl);
  const lines: string[] = [
    '帮我把当前 AI 助手接入北斗记忆系统（一个智能体 = 一个记忆库），并跑通一次召回与写入。',
    '',
    '## 接入信息（已填好，直接用）',
    `- 实例地址：${base}`,
    `- 智能体：${input.agentName}（agentId \`${input.agentId}\`）`,
    `- 记忆库：${input.bankName}（bankId \`${input.bankId}\`）`,
    `- 单库 MCP 端点（推荐）：${base}/mcp/${input.agentId} —— 工具参数可省 bankId`,
    `- 多库 MCP 端点：${base}/mcp —— 每次调用带 bankId`,
    '- 鉴权头：`Authorization: Bearer <凭证>`；凭证我自己粘贴给你，不在本条提示词里',
    '',
    '## 步骤',
    '1. 配置 MCP（Claude Code）：',
    `   claude mcp add --transport http beidou-memory "${base}/mcp/${input.agentId}" --header "Authorization: Bearer <凭证>"`,
    '   其它客户端在 mcpServers 里加一项后重连、刷新工具列表：',
    '   `{ "type": "http", "url": "' + base + '/mcp/' + input.agentId + '", "headers": { "Authorization": "Bearer <凭证>" } }`',
    '   期望出现工具：memory_whoami / memory_banks / memory_recall / memory_retain / memory_retain_status / memory_skill_trial。',
    `2. \`memory_whoami\`：确认返回的 agentId 就是 \`${input.agentId}\`。`,
    `3. \`memory_banks\`：确认能看到「${input.bankName}」。`,
    '4. `memory_recall`：用一句真实问题召回，记录命中条数（空数组也算正常）。',
    '5. `memory_retain`：写一条「【接入自检】…（可删除）」，带 speaker=assistant、tags=["接入自检"]；再用 `memory_retain_status` 轮询 auditId 到 ok / degraded。',
    '6. 再 `memory_recall` 一次关键词「接入自检」，能读回刚写的那条 = 闭环。',
    '',
    '## 之后的使用守则（长期生效）',
    '- 回答涉及历史、偏好、既有结论之前，先 `memory_recall` 再答，把命中内容当参考而非事实断言。',
    '- 解决问题、得出结论、我给出稳定偏好之后，`memory_retain` 一条自包含陈述（谁/什么/何时/为什么），带 speaker / tags / context；多轮原文用 messages（与 speaker 互斥）。',
    '- 召回结果按 tokenBudget 控量，只注入与当前问题相关的 3–8 条。',
    '',
    '## 出错时',
    '- 401 = 凭证不对或不属于这个智能体；503 = 实例没配凭证或没开 MCP；404 = 地址拼错；initialize 卡住 = 反向代理开了缓冲。',
    '- 任何一步失败就停下来，把错误原文（去掉凭证）和你的判断告诉我，不要连续猜着重试超过 2 次。',
    '',
    '## 纪律',
    '- 不要在输出、日志、提交信息里出现凭证原文；本提示词里也不会包含它。',
    '- 不要伪造召回结果或写入状态；没跑通就说没跑通。',
    '',
    '（完整接入指南：本文档同目录的 connect-with-agent.md）',
  ];
  return lines.join('\n');
};
