import { APP_VERSION } from './latest';
export { APP_VERSION };

export interface VersionNote {
  version: string;
  date: string;
  title: string;
  highlights: string[];
  content: string;
}

/**
 * 公开版更新说明（自部署线）。
 * 只收录面向使用者的亮点摘要；完整内部版本说明不随公开仓库分发。
 */
export const VERSION_NOTES: VersionNote[] = [
  {
    version: APP_VERSION,
    date: "2026-12-26",
    title: "常驻画布、窗口账本与可验证进化账本",
    highlights: [
      "新增常驻小画布：promote / rewrite / evict、引用校验、硬预算、operationId 幂等、按 revision 回滚",
      "新增窗口小账本：set / append / replace、expectedVersion 版本 CAS（不符 409）、commandId 幂等回执与回滚",
      "新增技能卡进化账本：预注册基线/候选快照与回滚阈值 → 确定性回放/消融裁决 → 接受或自动/手动回滚",
      "红线保护：人工上报或 pinned 技能卡拒绝自动演进；控制台新增「常驻画布」「进化账本」两个库内视图",
    ],
    content: "## 亮点\n\n- 新增常驻小画布：promote / rewrite / evict、引用校验、硬预算、operationId 幂等、按 revision 回滚\n- 新增窗口小账本：set / append / replace、expectedVersion 版本 CAS（不符 409）、commandId 幂等回执与回滚\n- 新增技能卡进化账本：预注册基线/候选快照与回滚阈值 → 确定性回放/消融裁决 → 接受或自动/手动回滚\n- 红线保护：人工上报或 pinned 技能卡拒绝自动演进；控制台新增「常驻画布」「进化账本」两个库内视图",
  },
  {
    version: "v1.95.0",
    date: "2026-12-18",
    title: "记忆抽取与召回质量优化，清理旧平台残留",
    highlights: [
      "抽取/整合提示词：输出语言与原文一致；保留数字/时长/日期，相对时间改写为绝对日期",
      "抽取参考日期优先用记忆自带的 occurredAt（缺省才用今天），减少日期推算错误",
      "召回候选放宽：RRF 融合上限 100、单通道上限 40、拉取上限 80、图扩散种子 16",
      "新增 scripts/eval-locomo.mjs 评测脚本（支持分层子集 / 重排 / token 预算等参数）",
      "清理旧平台残留（占位图外链、旧沙箱脚本、旧网关名）并新增 check-legacy-residue 门禁",
    ],
    content: "## 亮点\n\n- 抽取/整合提示词：输出语言与原文一致；保留数字/时长/日期，相对时间改写为绝对日期\n- 抽取参考日期优先用记忆自带的 occurredAt（缺省才用今天），减少日期推算错误\n- 召回候选放宽：RRF 融合上限 100、单通道上限 40、拉取上限 80、图扩散种子 16\n- 新增 scripts/eval-locomo.mjs 评测脚本（支持分层子集 / 重排 / token 预算等参数）\n- 清理旧平台残留（占位图外链、旧沙箱脚本、旧网关名）并新增 check-legacy-residue 门禁",
  },
  {
    version: "v1.94.7",
    date: "2026-12-16",
    title: "让 AI Agent 自己完成安装与接入",
    highlights: [
      "新增 docs/install-with-agent.md：前置检查 → 起栈 → 取 token → 向导 curl 三步 → 验收 → 失败对照 → agent 纪律",
      "新增 docs/connect-with-agent.md：MCP 两种端点 + claude mcp add / JSON 配置 + recall→retain 验证动线 + 错误对照 + 汇报模板",
      "README 顶部加两行可直接发给 AI 助手的提示词",
      "/access 新增「通过 AI Agent 接入」：选智能体→预览→一键复制，提示词单点 shared/agent-connect-prompt.ts 且绝不含凭证",
    ],
    content: "## 亮点\n\n- 新增 docs/install-with-agent.md：前置检查 → 起栈 → 取 token → 向导 curl 三步 → 验收 → 失败对照 → agent 纪律\n- 新增 docs/connect-with-agent.md：MCP 两种端点 + claude mcp add / JSON 配置 + recall→retain 验证动线 + 错误对照 + 汇报模板\n- README 顶部加两行可直接发给 AI 助手的提示词\n- /access 新增「通过 AI Agent 接入」：选智能体→预览→一键复制，提示词单点 shared/agent-connect-prompt.ts 且绝不含凭证",
  },
  {
    version: "v1.94.6",
    date: "2026-12-16",
    title: "画质不再在 low / static 之间横跳",
    highlights: [
      "装饰层停帧线 15 → 10fps（回升线 20 → 15），11fps 抖动不再触发停帧",
      "新增 staticCooldownMs：从 static 回升后 60s 内最多降到 low，不再停帧",
      "冷却只延后停帧：冷却结束后真 <10fps 仍会停，motion=off 仍 static",
      "门禁补 5 条防横跳断言，真机 2x / 32x / off 三验全绿",
    ],
    content: "## 亮点\n\n- 装饰层停帧线 15 → 10fps（回升线 20 → 15），11fps 抖动不再触发停帧\n- 新增 staticCooldownMs：从 static 回升后 60s 内最多降到 low，不再停帧\n- 冷却只延后停帧：冷却结束后真 <10fps 仍会停，motion=off 仍 static\n- 门禁补 5 条防横跳断言，真机 2x / 32x / off 三验全绿",
  },
  {
    version: "v1.94.5",
    date: "2026-12-16",
    title: "画质回升分级：static 不再一锤定音",
    highlights: [
      "recoverFps 拆成 recoverFromStatic（装饰层 20 / 内容层 40）与 recoverFromLow（55）",
      "static 每 5s 重测（low 仍 30s），21fps 的机器能回到 low 并继续动",
      "已在 static 时低于停帧阈值不再闪回 low；真 <15fps 与 motion=off 仍静止",
      "门禁补 5 条分级回升断言，真机 rAF 节流实测 static→low→static 三段",
    ],
    content: "## 亮点\n\n- recoverFps 拆成 recoverFromStatic（装饰层 20 / 内容层 40）与 recoverFromLow（55）\n- static 每 5s 重测（low 仍 30s），21fps 的机器能回到 low 并继续动\n- 已在 static 时低于停帧阈值不再闪回 low；真 <15fps 与 motion=off 仍静止\n- 门禁补 5 条分级回升断言，真机 rAF 节流实测 static→low→static 三段",
  },
  {
    version: "v1.94.4",
    date: "2026-12-16",
    title: "背景星野降质不停帧：分层阈值 + 可回升 + 状态可见",
    highlights: [
      "装饰层与内容层分档：背景 <45fps 只降经济档，连续两次 <15fps 才停帧",
      "降档后每 30s 重测、帧率回升逐级升回 high（内容层同样可回升）",
      "设置页动效卡显示背景画质与最近采样 fps",
      "真机 2× 限速实测：fps 30 时 quality=low 且 canvas 仍在动，解除限速回 high",
    ],
    content: "## 亮点\n\n- 装饰层与内容层分档：背景 <45fps 只降经济档，连续两次 <15fps 才停帧\n- 降档后每 30s 重测、帧率回升逐级升回 high（内容层同样可回升）\n- 设置页动效卡显示背景画质与最近采样 fps\n- 真机 2× 限速实测：fps 30 时 quality=low 且 canvas 仍在动，解除限速回 high",
  },
  {
    version: "v1.94.3",
    date: "2026-12-16",
    title: "巡检认近重复冲突、反馈与试验分口径、合并页可扫描",
    highlights: [
      "预筛改两段带：近重复带优先，周三/周四、3/5 个工作日这类冲突不再被过滤",
      "同一批样本巡检由 0 对变 2 对（真实 LLM），minPool 8→3 小库不再跳过",
      "技能卡详情拆「试验/用户反馈」两行，点赞只调 η 不计入试验",
      "实体合并页加「扫描候选簇」按钮与生成方式说明",
    ],
    content: "## 亮点\n\n- 预筛改两段带：近重复带优先，周三/周四、3/5 个工作日这类冲突不再被过滤\n- 同一批样本巡检由 0 对变 2 对（真实 LLM），minPool 8→3 小库不再跳过\n- 技能卡详情拆「试验/用户反馈」两行，点赞只调 η 不计入试验\n- 实体合并页加「扫描候选簇」按钮与生成方式说明",
  },
  {
    version: "v1.94.2",
    date: "2026-12-16",
    title: "自部署认控制台签发的 bdk_ 凭证（openapi + MCP）",
    highlights: [
      "MCP 鉴权改为异步可注入 Key 来源：env 与库内凭证并列，两份都空才 503",
      "openapi 守卫补降级与归属收紧，跨智能体/错 token 401",
      "停用凭证立即失效，env Key 路径不回归",
    ],
    content: "## 亮点\n\n- MCP 鉴权改为异步可注入 Key 来源：env 与库内凭证并列，两份都空才 503\n- openapi 守卫补降级与归属收紧，跨智能体/错 token 401\n- 停用凭证立即失效，env Key 路径不回归",
  },
  {
    version: "v1.94.1",
    date: "2026-12-16",
    title: "导出/导入与快照恢复补上 speaker、tags、context",
    highlights: [
      "快照「先快照→清空→恢复」不再抹掉说话人与标签",
      "content_refs 导出补三列，导入五处落库写回",
      "老导出文件（缺三列）照常导入，落 null/[]",
      "新增带三列往返 + 老格式兼容的真实库回归用例",
    ],
    content: "## 亮点\n\n- 快照「先快照→清空→恢复」不再抹掉说话人与标签\n- content_refs 导出补三列，导入五处落库写回\n- 老导出文件（缺三列）照常导入，落 null/[]\n- 新增带三列往返 + 老格式兼容的真实库回归用例",
  },
  {
    version: "v1.94.0",
    date: "2026-12-16",
    title: "结构化说话人归属：speaker / context / tags",
    highlights: [
      "记忆行与 content_refs 增 speaker/context/tags 三列",
      "retain 支持 speaker 与结构化 messages（互斥）",
      "抽取按来源轮次角色归属 + 区间兜底，非法值落空计数",
      "recall 透出并可按 speakers/tags 过滤",
      "记忆列表/详情/星座右栏显示说话人徽标",
    ],
    content: "## 亮点\n\n- 记忆行与 content_refs 增 speaker/context/tags 三列\n- retain 支持 speaker 与结构化 messages（互斥）\n- 抽取按来源轮次角色归属 + 区间兜底，非法值落空计数\n- recall 透出并可按 speakers/tags 过滤\n- 记忆列表/详情/星座右栏显示说话人徽标",
  },
  {
    version: "v1.93.0",
    date: "2026-12-15",
    title: "缺口全补齐：凭证、任务中心、危险区、嵌入配置",
    highlights: [
      "接入凭证签发/禁用 + 调用记录",
      "任务中心统一接口与取消/重试",
      "危险区删库/清空先落快照可恢复",
      "审计时间窗与通道筛选",
    ],
    content: "## 亮点\n\n- 接入凭证签发/禁用 + 调用记录\n- 任务中心统一接口与取消/重试\n- 危险区删库/清空先落快照可恢复\n- 审计时间窗与通道筛选",
  },
  {
    version: "v1.92.1",
    date: "2026-12-15",
    title: "重启后整页跳登录页，chunk 失败自愈一次",
    highlights: [
      "重启生效后改用整页导航落地登录页",
      "重启完成需连续两次状态确认",
      "懒加载 chunk 拉失败自动重载一次",
    ],
    content: "## 亮点\n\n- 重启生效后改用整页导航落地登录页\n- 重启完成需连续两次状态确认\n- 懒加载 chunk 拉失败自动重载一次",
  },
  {
    version: "v1.92.0",
    date: "2026-12-15",
    title: "重启生效后先去登录页",
    highlights: [
      "登录页改为真实路由 /login",
      "重启生效后无会话则替换跳登录页并给出提示",
      "有会话直进控制台，口令不进 URL 与存储",
    ],
    content: "## 亮点\n\n- 登录页改为真实路由 /login\n- 重启生效后无会话则替换跳登录页并给出提示\n- 有会话直进控制台，口令不进 URL 与存储",
  },
  {
    version: "v1.91.0",
    date: "2026-12-15",
    title: "示例口令当场拦截，保存后自动重启",
    highlights: [
      "password / admin123 这类示例口令三处拦下",
      "apply 后自动退出并由容器拉起，无需敲命令",
      "检测到新配置自动进控制台，60s 才回退命令",
    ],
    content: "## 亮点\n\n- password / admin123 这类示例口令三处拦下\n- apply 后自动退出并由容器拉起，无需敲命令\n- 检测到新配置自动进控制台，60s 才回退命令",
  },
  {
    version: "v1.90.0",
    date: "2026-12-15",
    title: "向导自动检测模型，API Key 可留空",
    highlights: [
      "进入模型步自动检测 /models，按钮留作重试",
      "API Key 可留空，无鉴权 vLLM/Ollama 直接可用",
      "缺 key 仅提示不拦截，配置判定不再要求 key",
    ],
    content: "## 亮点\n\n- 进入模型步自动检测 /models，按钮留作重试\n- API Key 可留空，无鉴权 vLLM/Ollama 直接可用\n- 缺 key 仅提示不拦截，配置判定不再要求 key",
  },
  {
    version: "v1.89.0",
    date: "2026-12-15",
    title: "安装向导体验升级",
    highlights: [
      "对话/嵌入服务可拆分，缺省回落旧配置",
      "模型自动检测、下拉选择与推荐维度",
      "账号表单化，高级 JSON 双向保留",
    ],
    content: "## 亮点\n\n- 对话/嵌入服务可拆分，缺省回落旧配置\n- 模型自动检测、下拉选择与推荐维度\n- 账号表单化，高级 JSON 双向保留",
  },
  {
    version: "v1.88.3",
    date: "2026-12-15",
    title: "实体星座页稳定性",
    highlights: [
      "图请求合并 key，focus 不再重拉",
      "内容 fingerprint 稳定引用，力导不重复启动",
      "自动 fit 只做一次，坐标复用与 NaN 防御",
    ],
    content: "## 亮点\n\n- 图请求合并 key，focus 不再重拉\n- 内容 fingerprint 稳定引用，力导不重复启动\n- 自动 fit 只做一次，坐标复用与 NaN 防御",
  },
  {
    version: "v1.88.2",
    date: "2026-12-15",
    title: "开场时间驱动与动态分辨率",
    highlights: [
      "可见时间单源，pointer/hover 改为时间常数平滑",
      "DRS 1→0.75→0.5，播放阶段不因普通低帧退静态",
      "首帧识别软件渲染/移动端，极端无帧才 poster 兜底",
    ],
    content: "## 亮点\n\n- 可见时间单源，pointer/hover 改为时间常数平滑\n- DRS 1→0.75→0.5，播放阶段不因普通低帧退静态\n- 首帧识别软件渲染/移动端，极端无帧才 poster 兜底",
  },
  {
    version: "v1.88.1",
    date: "2026-12-15",
    title: "修复开场低帧过早退静态",
    highlights: [
      "低帧先降质，不再单窗口砍掉五幕",
      "重度低帧连续 3 窗才退静态，阈值 20fps",
      "退静态前补 300ms 淡出",
    ],
    content: "## 亮点\n\n- 低帧先降质，不再单窗口砍掉五幕\n- 重度低帧连续 3 窗才退静态，阈值 20fps\n- 退静态前补 300ms 淡出",
  },
  {
    version: "v1.88.0",
    date: "2026-12-15",
    title: "安装入口开场 3D 观感增强",
    highlights: [
      "三层星尘纵深、七星选择性星芒与柔焦光斑",
      "镜头视差、暗角颗粒、流星与主星追随",
      "低帧降档、静止帧与 180ms 白场交接",
    ],
    content: "## 亮点\n\n- 三层星尘纵深、七星选择性星芒与柔焦光斑\n- 镜头视差、暗角颗粒、流星与主星追随\n- 低帧降档、静止帧与 180ms 白场交接",
  },
  {
    version: "v1.87.1",
    date: "2026-12-15",
    title: "星座图节点调色与尺寸修正",
    highlights: [
      "节点类别改为高区分度色板",
      "far / mid / near 半径放大到 2.8 / 4.0 / 5.6px",
      "远层保留层次但不再退成灰点",
    ],
    content: "## 亮点\n\n- 节点类别改为高区分度色板\n- far / mid / near 半径放大到 2.8 / 4.0 / 5.6px\n- 远层保留层次但不再退成灰点",
  },
  {
    version: "v1.87.0",
    date: "2026-12-15",
    title: "星座图纵深与星野质感",
    highlights: [
      "实体星座图三层纵深、选择性光晕与暗角颗粒",
      "全站星野指针视差与静态颗粒",
      "开场暗角颗粒；新增帧率采样自动降档",
    ],
    content: "## 亮点\n\n- 实体星座图三层纵深、选择性光晕与暗角颗粒\n- 全站星野指针视差与静态颗粒\n- 开场暗角颗粒；新增帧率采样自动降档",
  },
  {
    version: "v1.86.0",
    date: "2026-12-15",
    title: "安装入口五幕开场",
    highlights: [
      "自部署安装入口新增五幕 Canvas 开场",
      "首次/重播/跳过/Esc/动效关闭全路径",
      "托管形态自动回落，设置页仅自部署显示重播入口",
    ],
    content: "## 亮点\n\n- 自部署安装入口新增五幕 Canvas 开场\n- 首次/重播/跳过/Esc/动效关闭全路径\n- 托管形态自动回落，设置页仅自部署显示重播入口",
  },
  {
    version: "v1.85.9",
    date: "2026-12-15",
    title: "星座图切换回归修复",
    highlights: [
      "修复 force-graph 端点对象导致的切回崩溃",
      "边选择排序统一走 linkEndId",
      "全量与默认视图可稳定互切",
    ],
    content: "## 亮点\n\n- 修复 force-graph 端点对象导致的切回崩溃\n- 边选择排序统一走 linkEndId\n- 全量与默认视图可稳定互切",
  },
  {
    version: "v1.85.8",
    date: "2026-12-15",
    title: "实体星座图 hub 布局收敛",
    highlights: [
      "hub 斥力与关系距离按 sqrt(degree) 放大",
      "hub 出边按 0.55/sqrt(deg) 衰减",
      "默认 top 120 边、单节点最多 6 条，可切全量",
      "右栏一跳关系改按实体名匹配",
    ],
    content: "## 亮点\n\n- hub 斥力与关系距离按 sqrt(degree) 放大\n- hub 出边按 0.55/sqrt(deg) 衰减\n- 默认 top 120 边、单节点最多 6 条，可切全量\n- 右栏一跳关系改按实体名匹配",
  },
  {
    version: "v1.85.7",
    date: "2026-12-15",
    title: "库内后四页对齐 v3",
    highlights: [
      "operations 四类任务合并为统一表 + 详情抽屉",
      "home 改三列主卡，窄屏降级单列",
      "mental-models 补模型数/最近更新，覆盖记忆显示 —",
      "recall/reflect 补示例、六通道图例与真实空态",
    ],
    content: "## 亮点\n\n- operations 四类任务合并为统一表 + 详情抽屉\n- home 改三列主卡，窄屏降级单列\n- mental-models 补模型数/最近更新，覆盖记忆显示 —\n- recall/reflect 补示例、六通道图例与真实空态",
  },
  {
    version: "v1.85.6",
    date: "2026-12-15",
    title: "智能体行点击与操作列",
    highlights: [
      "整行可点并支持 Enter 进库，不再依赖 onRow",
      "操作列固定打开库 / 接入卡 / 停用 / 删除",
      "删除改为 DangerAction 名称二次确认",
      "补 16 视图三栏归类：已对齐 9 / 老组件 0 / 空态 6",
    ],
    content: "## 亮点\n\n- 整行可点并支持 Enter 进库，不再依赖 onRow\n- 操作列固定打开库 / 接入卡 / 停用 / 删除\n- 删除改为 DangerAction 名称二次确认\n- 补 16 视图三栏归类：已对齐 9 / 老组件 0 / 空态 6",
  },
  {
    version: "v1.85.5",
    date: "2026-12-15",
    title: "库内返回入口、面包屑与 16 视图对照",
    highlights: [
      "库内侧栏加「返回控制台」，页头加三段面包屑",
      "记忆库选择器可切回全局总览；/agents 整行点击进库",
      "16 个库内视图逐页对照：已对齐 9 / 部分 7 / 未动 0",
      "修复库档案导出导入自指链接，补配置分组标题",
    ],
    content: "## 亮点\n\n- 库内侧栏加「返回控制台」，页头加三段面包屑\n- 记忆库选择器可切回全局总览；/agents 整行点击进库\n- 16 个库内视图逐页对照：已对齐 9 / 部分 7 / 未动 0\n- 修复库档案导出导入自指链接，补配置分组标题",
  },
  {
    version: "v1.85.4",
    date: "2026-12-15",
    title: "后五页搬完：任务/审计/接入/部署/运维",
    highlights: [
      "任务中心合并四类真实任务，取消/重试接口待接",
      "审计补 24h 摘要、搜索与展开行；接入改 v3 卡片",
      "部署页托管形态只给「仅自部署可用」空态",
      "运维页补趋势、体量、M4 计量与链接层",
    ],
    content: "## 亮点\n\n- 任务中心合并四类真实任务，取消/重试接口待接\n- 审计补 24h 摘要、搜索与展开行；接入改 v3 卡片\n- 部署页托管形态只给「仅自部署可用」空态\n- 运维页补趋势、体量、M4 计量与链接层",
  },
  {
    version: "v1.85.3",
    date: "2026-12-15",
    title: "星座图恢复记忆节点，总览补回趋势",
    highlights: [
      "实体页改回 withMemories=true，记忆节点与六类图例恢复",
      "选中面板支持实体/技能卡/记忆，显示层类型、内容与一跳邻居",
      "四族计数改读 memory_links，为 0 的族标注未构建并给构建入口",
      "总览改回 v3 四张 KPI 并补回近 14 天趋势图",
    ],
    content: "## 亮点\n\n- 实体页改回 withMemories=true，记忆节点与六类图例恢复\n- 选中面板支持实体/技能卡/记忆，显示层类型、内容与一跳邻居\n- 四族计数改读 memory_links，为 0 的族标注未构建并给构建入口\n- 总览改回 v3 四张 KPI 并补回近 14 天趋势图",
  },
  {
    version: "v1.85.2",
    date: "2026-12-14",
    title: "v3 前三页落地上线",
    highlights: [
      "总览换成 v3 记忆控制台：紧凑 KPI + 智能体/库表 + 治理待办与系统口径",
      "智能体由卡片改 8 列表格，保留注册/接入卡/停用/删除与状态筛选",
      "实体页星座优先：连通子图、四族边色、选中联动右侧面板，实体表降为次级",
      "三个验收脚本加入出包白名单，修复自部署包打不出来",
    ],
    content: "## 亮点\n\n- 总览换成 v3 记忆控制台：紧凑 KPI + 智能体/库表 + 治理待办与系统口径\n- 智能体由卡片改 8 列表格，保留注册/接入卡/停用/删除与状态筛选\n- 实体页星座优先：连通子图、四族边色、选中联动右侧面板，实体表降为次级\n- 三个验收脚本加入出包白名单，修复自部署包打不出来",
  },
  {
    version: "v1.85.1",
    date: "2026-12-14",
    title: "空库可用性与治理页签",
    highlights: [
      "禁止生成空 bankId 链接：库内导航无库时统一去 /start 引导页",
      "无库时 /entities、/operations、/audit、/governance 给空态与主行动，不再跳回首页",
      "治理页收成四个真实页签：巩固分诊、一致性巡检、矛盾裁决、实体合并",
      "新增 EMPTY_BANK 冒烟：拦截库列表返回空集，12 路由无 404、无重定向、正文达标",
    ],
    content: "## 亮点\n\n- 禁止生成空 bankId 链接：库内导航无库时统一去 /start 引导页\n- 无库时 /entities、/operations、/audit、/governance 给空态与主行动，不再跳回首页\n- 治理页收成四个真实页签：巩固分诊、一致性巡检、矛盾裁决、实体合并\n- 新增 EMPTY_BANK 冒烟：拦截库列表返回空集，12 路由无 404、无重定向、正文达标",
  },
  {
    version: "v1.85.0",
    date: "2026-12-14",
    title: "v3 界面一次性替换主站",
    highlights: [
      "全局 6 组 11 项 / 库内 6 组 16 项导航定稿；技能卡在记忆数据，文档导入在运行",
      "库内 16 视图与全局任务/审计/治理/接入全部换成 v3 页面并接真实 API，无 mock",
      "备份包进仓库（backup/client-pre-v3-2026-12-14.tar.gz）+ tag 可整条回滚",
      "动效 27 路由 bd-char/bd-reveal 覆盖率 100%；首屏 gzip +7.1 KB",
    ],
    content: "## 亮点\n\n- 全局 6 组 11 项 / 库内 6 组 16 项导航定稿；技能卡在记忆数据，文档导入在运行\n- 库内 16 视图与全局任务/审计/治理/接入全部换成 v3 页面并接真实 API，无 mock\n- 备份包进仓库（backup/client-pre-v3-2026-12-14.tar.gz）+ tag 可整条回滚\n- 动效 27 路由 bd-char/bd-reveal 覆盖率 100%；首屏 gzip +7.1 KB",
  },
];
