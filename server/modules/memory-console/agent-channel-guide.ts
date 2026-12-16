import type { AgentChannel } from '@shared/api.interface';
import type { PlatformRuntime } from '@server/platform/platform.types';

export interface ChannelGuideInput {
  channel: AgentChannel;
  agentId: string;
  bankId: string;
  /** 形态：托管走托管控制台签发 Key，自部署走 OPENAPI_API_KEYS（v1.65.1） */
  runtime: PlatformRuntime;
}

const guideForA = (bankId: string): string =>
  '内测暂不开放（仅保留给存量智能体）。通道 A（数据库直连）：直接把记忆写成 SQL 写入本应用数据库，示例：\n' +
  `INSERT INTO world_facts (bank_id, content, source) VALUES ('${bankId}', '<事实内容>', '<来源标记>');\n` +
  '每次写入后调用 POST /api/memory/recall 验证召回。';

const guideForB = (): string =>
  '内测暂不开放（仅保留给存量智能体）。通道 B（数据表交接）：在数据表收件箱追加一行（字段：bank_id、content、source、task_id）。' +
  '该通道暂无自动入库，需管理员手动搬运（把行内容逐条调用 retain 接口）；追求自动化的智能体请改用通道 C（REST）。';

/**
 * Key 申领／配置段：两种形态完全不同，不能共用一份文案（v1.65.1）。
 *
 * 托管：Key 由托管控制台签发，页面只登记标识；
 * 自部署：根本没有「托管平台」这一层，Key 就是本部署 `.env` 里的 `OPENAPI_API_KEYS`，
 * 写成托管口径会让运维去控制台找一个不存在的入口。
 */
const keyApplySection = (agentId: string, runtime: PlatformRuntime): string => {
  if (runtime === 'local') {
    return (
      'Key 配置（自部署）：本部署直接由环境变量决定、不经平台控制台签发，Key 写在 ' +
      'OPENAPI_API_KEYS 里（JSON：{"<agentId>":"<key>"}），放在 deploy/docker/.env '
      + '（或向导落盘的 config/runtime.env），保存后 docker compose restart app 生效；' +
      '该键只授权本智能体的路径字面值（通道隔离：POST /openapi/memory/agents/' +
      agentId +
      '/retain、/recall、/skill-trial 与 GET .../retain-status、.../content-ref）；' +
      '同一智能体可写成数组以支持轮换；此处仅登记 Key 标识供运维对账。\n' +
      '可直接复制（把 <key> 换成自定密钥）：\n' +
      `OPENAPI_API_KEYS='{"${agentId}":"<key>"}'\n`
    );
  }
  return (
    'Key 申领：在控制台「开放 API Key」管理创建，' +
    'scope 只授权本智能体的路径字面值（通道隔离：POST /openapi/memory/agents/' +
    agentId +
    '/retain、/recall、/skill-trial 与 GET .../retain-status、.../content-ref）；' +
    '原始密钥仅在创建成功时显示一次，之后列表与详情只给脱敏预览，丢失只能 reset 轮换；' +
    '本应用不签发 Key，此页仅登记 Key 标识。\n'
  );
};

const guideForC = (
  agentId: string,
  bankId: string,
  runtime: PlatformRuntime,
): string =>
  '主推接口 · OpenAPI（无需登录态，智能体与定时任务一律走这条）：' +
  '鉴权 Header: Authorization: Bearer <Key>；' +
  `写入 POST https://<应用域名>/openapi/memory/agents/${agentId}/retain，` +
  `Body: {"agentId":"${agentId}","content":"<内容>","source":"<来源标记>"}` +
  '（agentId 必须与路径一致；无需 bankId，由智能体编号自动定位）；' +
  `检索 POST https://<应用域名>/openapi/memory/agents/${agentId}/recall，` +
  `Body: {"agentId":"${agentId}","query":"<自然语言查询>","tokenBudget":2000,"rerank":true}。` +
  'retain 为异步受理：调用秒级返回 auditId 与 status（accepted=已排队 / duplicate=历史已写入 / ' +
  'duplicate_processing=同内容提取中），后台提取通常数十秒完成；' +
  `轮询 GET https://<应用域名>/openapi/memory/agents/${agentId}/retain-status?auditId=<auditId>，` +
  'status 为 ok 或 degraded 即已落库（degraded 为提取降级的原文整存），failed 可重发；' +
  '异步模型下不再受网关 30 秒超时影响；跨智能体请求（Key 与路径 agentId 不匹配）被网关 scope 直接拒绝（403）；' +
  '同一内容的重复提交（含处理中重发）由内容指纹秒级幂等返回 duplicate，不重复入库。\n' +
  keyApplySection(agentId, runtime) +
  '仅内部调试（需平台登录态，接入方无需使用）：' +
  `POST https://<应用域名>/api/memory/retain，` +
  `Body: {"bankId":"${bankId}","content":"<内容>","source":"<来源标记>"}；` +
  '检索用 POST /api/memory/recall。';

const guideForD = (
  agentId: string,
  bankId: string,
  runtime: PlatformRuntime,
): string =>
  '通道 D · 自部署原生 MCP（本应用自部署形态提供，官方 @modelcontextprotocol/sdk + Streamable HTTP）：' +
  '无需登录态，鉴权与通道 C 相同，用 openapi 的 Key（Authorization: Bearer <Key>）。' +
  '两条接入路径，差异只在路径是否已绑定记忆库：\n' +
  `① 单库 https://<应用域名>/mcp/${agentId}（路径已绑定智能体，工具里 bankId 可省略）；\n` +
  '② 多库 https://<应用域名>/mcp（工具参数必须传 bankId，本库 ' +
  bankId +
  '）。\n' +
  '可直接复制的命令：\n' +
  '单库：claude mcp add --transport http memory-<智能体名> ' +
  `https://<应用域名>/mcp/${agentId} --header "Authorization: Bearer <Key>"\n` +
  '多库：claude mcp add --transport http memory-<智能体名>-multi ' +
  'https://<应用域名>/mcp --header "Authorization: Bearer <Key>"\n' +
  '六个工具：memory_whoami / memory_banks / memory_recall / memory_retain / ' +
  'memory_retain_status / memory_skill_trial；' +
  '推荐顺序 memory_banks → memory_recall → memory_retain → memory_retain_status' +
  '（先确认库，再检索，再写入，再轮询落库状态）。\n' +
  '运维事实：MCP_ENABLED=false 时 /mcp* 返回 404（通道未启用）；未配置 Key 返回 503；' +
  '错误 Key 返回 401；客户端走 HTTP 时（SSE）反向代理必须关闭缓冲（如 nginx proxy_buffering off）。' +
  (runtime === 'local'
    ? '\nKey 配置（自部署）：在 deploy/docker/.env 的 OPENAPI_API_KEYS 里加 ' +
      `{"${agentId}":"<key>"}` +
      '，重启 app 生效（详细口径见本页通道 C 的 Key 段）。'
    : '');

export function buildChannelGuide(input: ChannelGuideInput): string {
  const { channel, agentId, bankId, runtime } = input;
  if (channel === 'A') return guideForA(bankId);
  if (channel === 'B') return guideForB();
  if (channel === 'D') return guideForD(agentId, bankId, runtime);
  return guideForC(agentId, bankId, runtime);
}
