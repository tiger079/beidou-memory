import { HttpException, Logger } from '@nestjs/common';
import { z } from 'zod';
import type { McpServer, McpToolResult } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { McpScope } from './mcp-scope';

/**
 * 自部署 MCP 的六个工具。
 *
 * 业务一律复用共享 service（经 `McpMemoryServices` 窄接口注入），这里只做
 * 「参数校验 + 作用域收敛 + 结果整形」，不重写任何检索/提取逻辑。
 *
 * 描述文案沿用平台版 `server/mcp/tools/memory.tools.ts` 里那几条给 agent 的提示词
 * （whoami / banks / recall），只删掉指向本通道不存在的工具（memory_reflect /
 * memory_list / memory_get）的引用——留着会让 agent 去调不存在的工具。
 */

export interface McpBankSummary {
  id: string;
  name: string;
  background: string;
  isShared: boolean;
  agentCount: number;
}

export interface McpRecallParams {
  bankId: string;
  query: string;
  tokenBudget?: number;
  rerank?: boolean;
  preferObservations?: boolean;
  networks?: Array<'world_fact' | 'experience' | 'observation' | 'mental_model'>;
  includeSourceFacts?: boolean;
  sourceFactsTokenBudget?: number;
  speakers?: Array<'user' | 'assistant' | 'system' | 'tool' | 'external'>;
  tags?: string[];
}

export interface McpRecallView {
  truncated: boolean;
  usedTokens: number;
  tokenBudget: number;
  items: Array<Record<string, unknown>>;
}

export interface McpRetainParams {
  bankId: string;
  content?: string;
  source: string;
  taskId?: string;
  occurredAt?: string;
  skipIntegration?: boolean;
  speaker?: 'user' | 'assistant' | 'system' | 'tool' | 'external';
  messages?: Array<{
    role: 'user' | 'assistant' | 'system' | 'tool';
    content: string;
    at?: string;
  }>;
  context?: string;
  tags?: string[];
  skillCard?: {
    name: string;
    invocationGuide?: string;
    eta?: number;
    procedure?: unknown;
    parameters?: unknown;
    examples?: unknown[];
    decisionGuidance?: { preference?: string[]; antiPattern?: string[] };
  };
}

export interface McpRetainView {
  auditId: string;
  status: 'accepted' | 'duplicate' | 'duplicate_processing';
}

export interface McpRetainStatusView {
  auditId: string;
  status: 'processing' | 'extracting' | 'ok' | 'degraded' | 'failed';
  detail: string | null;
  createdAt: string;
}

export interface McpSkillTrialParams {
  agentId: string;
  bankId: string;
  skillCardId: string;
  outcome: 'pass' | 'fail';
  note?: string;
  occurredAt?: string;
}

export interface McpSkillTrialView {
  status: 'accepted' | 'duplicate';
  eta: number;
  trialsAttempted: number;
  trialsPassed: number;
  cardStatus: string;
}

/** 工具侧只需要这些能力；Nest service 在 `mcp.service.ts` 里实现 */
export interface McpMemoryServices {
  listBanks(): Promise<McpBankSummary[]>;
  recall(params: McpRecallParams): Promise<McpRecallView>;
  retain(params: McpRetainParams): Promise<McpRetainView>;
  retainStatus(bankId: string, auditId: string): Promise<McpRetainStatusView>;
  skillTrial(params: McpSkillTrialParams): Promise<McpSkillTrialView>;
  resolveAgent(agentId: string): Promise<{ bankId: string }>;
}

export interface McpToolContext {
  /**
   * 写一行通道调用记录（v1.93.0，接入页「最近调用记录」用）。
   * 可选：未装配调用记录服务时（例如单测直接建 server）静默跳过。
   */
  recordCall?: (tool: string, outcome: string, latencyMs: number) => void;
  scope: McpScope;
  authenticated: boolean;
  serverVersion: string;
}

class McpInputError extends Error {}

function textResult(payload: Record<string, unknown>): McpToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

function errorResult(message: string): McpToolResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

function messageOf(error: unknown): string {
  if (error instanceof HttpException) {
    const response: unknown = error.getResponse();
    if (typeof response === 'string') return response;
    if (typeof response === 'object' && response !== null) {
      const message: unknown = (response as { message?: unknown }).message;
      if (typeof message === 'string') return message;
      if (Array.isArray(message)) return message.map(String).join('; ');
    }
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * 工具调用审计（v1.65.1）。
 *
 * 为什么在 `guard` 里：六个工具全部经它收口，一处埋点等于全路径覆盖。
 * 记什么：工具名 / 作用域 / agentId / bankId（仅单库路径）/ 结果 / 耗时——
 * **绝不记 Key 与正文**。retain 另有 retain_audit 落库，recall 这类只读调用
 * 以前完全没痕迹，排查「谁在什么时候调了 recall」只能翻网关日志。
 *
 * 已知局限：多库路径（`/mcp`）的 bankId 来自工具参数而非作用域，这行日志记 `bank=-`，
 * 需要时从 retain_audit / usage_metrics 对账。
 */
const auditLogger = new Logger('McpToolAudit');

function auditLine(
  tool: string,
  scope: McpScope,
  outcome: string,
  startedAt: number,
): string {
  const agent: string = scope.mode === 'single' ? scope.agentId : '-';
  const bank: string = scope.mode === 'single' ? scope.bankId : '-';
  return (
    `[MCP] tool=${tool} scope=${scope.mode} agent=${agent} bank=${bank}` +
    ` outcome=${outcome} durationMs=${Date.now() - startedAt}`
  );
}

/** 统一把「输入/业务异常」变成 MCP 的 isError 结果，不把堆栈抛给客户端 */
async function guard(
  tool: string,
  ctx: McpToolContext,
  run: () => Promise<Record<string, unknown>>,
): Promise<McpToolResult> {
  const scope: McpScope = ctx.scope;
  const startedAt: number = Date.now();
  try {
    const payload: Record<string, unknown> = await run();
    auditLogger.log(auditLine(tool, scope, 'ok', startedAt));
    ctx.recordCall?.(tool, 'ok', Date.now() - startedAt);
    return textResult(payload);
  } catch (error) {
    const isInput: boolean = error instanceof McpInputError;
    const message: string = isInput ? error.message : messageOf(error);
    const outcome: string = isInput ? 'rejected' : 'error';
    auditLogger.warn(auditLine(tool, scope, outcome, startedAt));
    ctx.recordCall?.(tool, outcome, Date.now() - startedAt);
    return errorResult(message);
  }
}

const NETWORKS = [
  'world_fact',
  'experience',
  'observation',
  'mental_model',
] as const;

const SkillCardInput = z.object({
  name: z.string().min(1).max(255).describe('技能卡名称，同名卡会归并（version+1）'),
  invocationGuide: z.string().optional().describe('何时/如何调用这条技能'),
  eta: z.number().min(0).max(1).optional().describe('初始成功率先验 0-1，缺省 0.5'),
  procedure: z
    .unknown()
    .optional()
    .describe('结构化步骤：字符串数组 / 步骤对象数组 / 对象映射均可，服务端归一'),
  parameters: z
    .unknown()
    .optional()
    .describe('参数说明：对象数组 / 字符串数组 / 对象映射均可，服务端归一'),
  examples: z.array(z.unknown()).optional().describe('示例列表'),
  decisionGuidance: z
    .object({
      preference: z.array(z.string()).optional(),
      antiPattern: z.array(z.string()).optional(),
    })
    .optional()
    .describe('决策指引：偏好做法 / 反模式'),
});

const BankIdField = z
  .string()
  .uuid()
  .optional()
  .describe('目标记忆库 id，来自 memory_banks 的 items[].id；单库路径（/mcp/<agentId>）可省略，服务端用路径上的库');

/**
 * 把作用域收敛到唯一一个 bankId：
 * - 单库路径：强制用路径上的库，参数给了别的库直接拒绝（防越权）；
 * - 多库路径：必须传 bankId。
 */
function bankIdOf(scope: McpScope, provided: string | undefined): string {
  if (scope.mode === 'single') {
    if (provided !== undefined && provided !== scope.bankId) {
      throw new McpInputError(
        `本连接绑定的是智能体 ${scope.agentId} 的库（${scope.bankId}），不接受其它 bankId；多库访问请连 /mcp`,
      );
    }
    return scope.bankId;
  }
  if (provided === undefined) {
    throw new McpInputError(
      '多库模式必须传 bankId：先调 memory_banks 取 items[].id，或改用单库路径 /mcp/<agentId>',
    );
  }
  return provided;
}

export function registerMemoryTools(
  server: McpServer,
  deps: McpMemoryServices,
  ctx: McpToolContext,
): void {
  server.registerTool(
    'memory_whoami',
    {
      title: '验证调用方身份',
      description:
        '只读探针：返回当前 MCP 连接的作用域（多库 / 单库及其 agentId、bankId）与鉴权方式，不读写任何记忆数据。排查 MCP 连通性、确认 Key 绑定了哪个智能体时先调用本工具。',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (): Promise<McpToolResult> =>
      guard(
        'memory_whoami',
        ctx,
        async (): Promise<Record<string, unknown>> => ({
          mode: ctx.scope.mode,
          authenticated: ctx.authenticated,
          agentId: ctx.scope.mode === 'single' ? ctx.scope.agentId : null,
          bankId: ctx.scope.mode === 'single' ? ctx.scope.bankId : null,
          serverVersion: ctx.serverVersion,
        }),
      ),
  );

  server.registerTool(
    'memory_banks',
    {
      title: '列出记忆库',
      description:
        '只读：列出可访问的记忆库（id、名称、背景描述、是否共享、智能体数）。任何需要用到智能体长期记忆的任务开始时，主动先调本工具确定目标库，再用 memory_recall。一个智能体对应一个记忆库，按 name/background 匹配目标智能体；找不到目标库时向用户确认库名，不要猜测 id。单库路径（/mcp/<agentId>）只会返回该智能体自己的库。',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (): Promise<McpToolResult> =>
      guard('memory_banks', ctx, async (): Promise<Record<string, unknown>> => {
        const all: McpBankSummary[] = await deps.listBanks();
        const singleBankId: string | null =
          ctx.scope.mode === 'single' ? ctx.scope.bankId : null;
        const items: McpBankSummary[] =
          singleBankId === null
            ? all
            : all.filter(
                (bank: McpBankSummary): boolean => bank.id === singleBankId,
              );
        return { items };
      }),
  );

  server.registerTool(
    'memory_recall',
    {
      title: '召回记忆',
      description:
        '只读：在指定记忆库中按自然语言查询召回长期记忆（多通道检索 + RRF 融合），返回按相关性排序的记忆条目。当回答需要历史事实、过往经验、用户偏好或既有结论支撑时，主动先调本工具再作答，不要凭印象编造。bankId 来自 memory_banks（单库路径可省略）。默认 rerank=false 秒级返回；rerank=true 经 LLM 重排耗时数秒到数十秒。truncated=true 表示 token 预算截断，可提高 tokenBudget 或收窄 query。只要事实/经验/观察某一类时用 networks 限定；需要观察的归纳依据时开 includeSourceFacts。注入上下文时保留 id/network 来源标注，lowRelevance=true 与 supersededBy 非空的条目先甄别再采信；refId 非空的条目正文是占位摘要（需要全文时改用 openapi 的 content-ref 通道）。bankId 不存在返回 BANK_NOT_FOUND。',
      inputSchema: {
        bankId: BankIdField,
        query: z
          .string()
          .min(1)
          .max(2000)
          .describe('自然语言查询，描述想回忆的内容或问题'),
        tokenBudget: z
          .number()
          .int()
          .min(200)
          .max(8000)
          .default(2000)
          .describe('返回内容的 token 预算（约 length/2 折算），超出截断并置 truncated'),
        rerank: z
          .boolean()
          .default(false)
          .describe(
            '是否 LLM 重排；默认 false 秒级返回，true 耗时数秒到数十秒且判定有随机性',
          ),
        preferObservations: z
          .boolean()
          .default(false)
          .describe(
            '偏好归纳后的观察：过滤已被观察吸收的原始事实，需要精炼结论时开启；需要原始证据时保持默认 false',
          ),
        networks: z
          .array(z.enum(NETWORKS))
          .min(1)
          .optional()
          .describe(
            '限定参与召回的记忆网络：只要事实传 ["world_fact"]，只要经验传 ["experience"]；缺省全部',
          ),
        includeSourceFacts: z
          .boolean()
          .default(false)
          .describe(
            '观察条目同时返回其归纳自的源事实（sourceFacts 字段）；需要追溯结论依据时开启，独立预算不占主 tokenBudget',
          ),
        sourceFactsTokenBudget: z
          .number()
          .int()
          .min(200)
          .max(8000)
          .default(2000)
            .describe('源事实回捞的独立 token 预算（仅 includeSourceFacts=true 时生效）'),
        speakers: z
          .array(
            z.enum(['user', 'assistant', 'system', 'tool', 'external']),
          )
          .min(1)
          .optional()
          .describe(
            '只要这些说话人的记忆（user=用户 / assistant=智能体 / system=系统 / tool=工具 / external=外部资料）；缺省不过滤',
          ),
        tags: z
          .array(z.string().min(1).max(64))
          .min(1)
          .optional()
          .describe(
            '只看带这些标签的记忆（多值 AND；元素可写「前缀:*」通配，如 user:*）',
          ),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args: Record<string, unknown>): Promise<McpToolResult> =>
      guard('memory_recall', ctx, async (): Promise<Record<string, unknown>> => {
        const parsed = z
          .object({
            bankId: BankIdField,
            query: z.string().min(1).max(2000),
            tokenBudget: z.number().int().min(200).max(8000).default(2000),
            rerank: z.boolean().default(false),
            preferObservations: z.boolean().default(false),
            networks: z.array(z.enum(NETWORKS)).min(1).optional(),
            includeSourceFacts: z.boolean().default(false),
            sourceFactsTokenBudget: z
              .number()
              .int()
              .min(200)
              .max(8000)
              .default(2000),
            speakers: z
              .array(
                z.enum(['user', 'assistant', 'system', 'tool', 'external']),
              )
              .min(1)
              .optional(),
            tags: z.array(z.string().min(1).max(64)).min(1).optional(),
          })
          .parse(args);
        const view: McpRecallView = await deps.recall({
          bankId: bankIdOf(ctx.scope, parsed.bankId),
          query: parsed.query,
          tokenBudget: parsed.tokenBudget,
          rerank: parsed.rerank,
          preferObservations: parsed.preferObservations,
          networks: parsed.networks,
          includeSourceFacts: parsed.includeSourceFacts,
          sourceFactsTokenBudget: parsed.sourceFactsTokenBudget,
          speakers: parsed.speakers,
          tags: parsed.tags,
        });
        return {
          truncated: view.truncated,
          usedTokens: view.usedTokens,
          tokenBudget: view.tokenBudget,
          items: view.items,
        };
      }),
  );

  server.registerTool(
    'memory_retain',
    {
      title: '写入记忆',
      description:
        '写入：把一段值得长期记住的内容交给记忆库做提取入库（事实/经验/观察/实体/关系）。异步受理——立即返回 auditId 与 status（accepted / duplicate 已入库过 / duplicate_processing 上一次还在处理中），真正的提取在后台进行；需要确认落库结果时用 memory_retain_status 轮询 auditId。content 是原文（≤60000 字符），source 标明来源（如 claude-code / cherry-studio），同一内容重复提交返回 duplicate 不会重复入库。说话人归属二选一：speaker 表示整段都由该说话人输出；messages 传结构化对话轮次（角色 user/assistant/system/tool，服务端自己拼成带 [role] 标记的原文并逐条归属）。两者互斥，都不传则与旧行为一致（speaker 为空）。context 是自由上下文（如「来自运维群」），tags 是标签数组（召回可按标签过滤）。批量迁移场景可置 skipIntegration=true 跳过观察整合。携带 skillCard 时按技能卡结构化写入（content 仍照常入网络表）。',
      inputSchema: {
        bankId: BankIdField,
        content: z
          .string()
          .min(1)
          .max(60000)
          .optional()
          .describe('要记住的原文内容；传 messages 时可省略'),
        source: z
          .string()
          .min(1)
          .max(200)
          .describe('来源标识，便于追溯（如客户端名或业务系统名）'),
        taskId: z
          .string()
          .max(200)
          .optional()
          .describe('业务任务 id：同一任务的多条记忆可用它归组，不参与召回'),
        occurredAt: z
          .string()
          .optional()
          .describe('事情发生时间（ISO 8601）；缺省由正文推断或取入库时间'),
        skipIntegration: z
          .boolean()
          .optional()
          .describe('true = 跳过观察整合 LLM 调用（批量迁移用）'),
        skillCard: SkillCardInput.optional().describe(
          '携带时按技能卡结构化写入（跳过通用文本抽取）',
        ),
        speaker: z
          .enum(['user', 'assistant', 'system', 'tool', 'external'])
          .optional()
          .describe('单说话人：整段内容都由该人输出；与 messages 互斥'),
        messages: z
          .array(
            z.object({
              role: z.enum(['user', 'assistant', 'system', 'tool']),
              content: z.string().min(1).max(20000),
              at: z.string().optional(),
            }),
          )
          .min(1)
          .max(50)
          .optional()
          .describe(
            '结构化对话轮次：服务端拼成 [role] content 原文并逐条归属角色；与 speaker 互斥，给出时不要再传 content',
          ),
        context: z
          .string()
          .max(500)
          .optional()
          .describe('自由上下文（如「来自运维群」），不参与向量'),
        tags: z
          .array(z.string().min(1).max(64))
          .max(20)
          .optional()
          .describe('标签数组，召回可按标签过滤（支持「前缀:*」通配）'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args: Record<string, unknown>): Promise<McpToolResult> =>
      guard('memory_retain', ctx, async (): Promise<Record<string, unknown>> => {
        const parsed = z
          .object({
            bankId: BankIdField,
            content: z.string().min(1).max(60000).optional(),
            source: z.string().min(1).max(200),
            taskId: z.string().max(200).optional(),
            occurredAt: z.string().optional(),
            skipIntegration: z.boolean().optional(),
            skillCard: SkillCardInput.optional(),
            speaker: z
              .enum(['user', 'assistant', 'system', 'tool', 'external'])
              .optional(),
            messages: z
              .array(
                z.object({
                  role: z.enum(['user', 'assistant', 'system', 'tool']),
                  content: z.string().min(1).max(20000),
                  at: z.string().optional(),
                }),
              )
              .min(1)
              .max(50)
              .optional(),
            context: z.string().max(500).optional(),
            tags: z.array(z.string().min(1).max(64)).max(20).optional(),
          })
          .parse(args);
        const view: McpRetainView = await deps.retain({
          bankId: bankIdOf(ctx.scope, parsed.bankId),
          content: parsed.content,
          source: parsed.source,
          taskId: parsed.taskId,
          occurredAt: parsed.occurredAt,
          skipIntegration: parsed.skipIntegration,
          skillCard: parsed.skillCard,
          speaker: parsed.speaker,
          messages: parsed.messages,
          context: parsed.context,
          tags: parsed.tags,
        });
        return { auditId: view.auditId, status: view.status };
      }),
  );

  server.registerTool(
    'memory_retain_status',
    {
      title: '查询写入结果',
      description:
        '只读：按 memory_retain 返回的 auditId 查写入进度。status：processing=排队 / extracting=后台提取中 / ok=已落库 / degraded=降级为原文整存（向量与关键词仍可召回）/ failed=失败可重发。轮询间隔建议 ≥3 秒。',
      inputSchema: {
        bankId: BankIdField,
        auditId: z.string().uuid().describe('memory_retain 返回的 auditId'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args: Record<string, unknown>): Promise<McpToolResult> =>
      guard('memory_retain_status', ctx, async (): Promise<Record<string, unknown>> => {
        const parsed = z
          .object({ bankId: BankIdField, auditId: z.string().uuid() })
          .parse(args);
        const view: McpRetainStatusView = await deps.retainStatus(
          bankIdOf(ctx.scope, parsed.bankId),
          parsed.auditId,
        );
        return {
          auditId: view.auditId,
          status: view.status,
          detail: view.detail,
          createdAt: view.createdAt,
        };
      }),
  );

  server.registerTool(
    'memory_skill_trial',
    {
      title: '上报技能试验结果',
      description:
        '写入：上报某张技能卡的一次试用结果（pass/fail），服务端更新成功率 η 并按生命周期规则迁移状态（candidate→active/archived、active→archived）。同一技能卡 + 同一 occurredAt 重复上报返回 duplicate，不重复计数。单库路径可省略 agentId（用路径上的智能体）。',
      inputSchema: {
        agentId: z
          .string()
          .uuid()
          .optional()
          .describe('智能体 id；单库路径（/mcp/<agentId>）可省略'),
        skillCardId: z.string().uuid().describe('技能卡 id'),
        outcome: z.enum(['pass', 'fail']).describe('本次试用结果'),
        note: z.string().max(500).optional().describe('备注（为什么成功/失败）'),
        occurredAt: z
          .string()
          .optional()
          .describe('本次试用发生时间（ISO 8601），用于幂等去重'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args: Record<string, unknown>): Promise<McpToolResult> =>
      guard('memory_skill_trial', ctx, async (): Promise<Record<string, unknown>> => {
        const parsed = z
          .object({
            agentId: z.string().uuid().optional(),
            skillCardId: z.string().uuid(),
            outcome: z.enum(['pass', 'fail']),
            note: z.string().max(500).optional(),
            occurredAt: z.string().optional(),
          })
          .parse(args);
        if (ctx.scope.mode === 'multi' && parsed.agentId === undefined) {
          throw new McpInputError(
            '多库模式必须传 agentId（技能卡试验按智能体归属）；或改用单库路径 /mcp/<agentId>',
          );
        }
        const agentId: string =
          ctx.scope.mode === 'single'
            ? ctx.scope.agentId
            : (parsed.agentId as string);
        const agent: { bankId: string } = await deps.resolveAgent(agentId);
        const view: McpSkillTrialView = await deps.skillTrial({
          agentId,
          bankId: agent.bankId,
          skillCardId: parsed.skillCardId,
          outcome: parsed.outcome,
          note: parsed.note,
          occurredAt: parsed.occurredAt,
        });
        return {
          status: view.status,
          eta: view.eta,
          trialsAttempted: view.trialsAttempted,
          trialsPassed: view.trialsPassed,
          cardStatus: view.cardStatus,
        };
      }),
  );
}

export const MCP_TOOL_NAMES: string[] = [
  'memory_whoami',
  'memory_banks',
  'memory_recall',
  'memory_retain',
  'memory_retain_status',
  'memory_skill_trial',
];
