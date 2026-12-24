import { Inject, Injectable } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { eq } from 'drizzle-orm';
import { banks } from '@server/database/schema';

/**
 * 库档案三特质，对齐 Beidou bank disposition。
 *
 * 官方实现（reference/beidou-main）：
 * - DispositionTraits 为 1-5 整数，默认全 3（engine/response_models.py:224）
 * - 五档词表见 engine/search/think_utils.py:23-45
 * - 全中性时只输出数字行、不注入语义描述（engine/reflect/prompts.py:172-200）
 * - 只作用于 reflect 回答人格，retain 提取不参与
 *
 * 本项目差异（有意保留）：
 * - 存储沿用 0-100（既有列与真实数据不迁移），按 20 分一档映射到官方 1-5 档
 * - 作用面扩展到 retain 提取与观察整合：本项目实测高怀疑度能让提取出的事实
 *   带「据称/待验证」标注，是官方没有的增强，不回退
 */
export interface BankDisposition {
  skepticism: number;
  literalism: number;
  empathy: number;
}

const DEFAULT_DISPOSITION: BankDisposition = {
  skepticism: 50,
  literalism: 50,
  empathy: 50,
};

/** 官方档位：1=极低 2=低 3=中性 4=高 5=极高 */
export type TraitLevel = 1 | 2 | 3 | 4 | 5;

const LEVEL_NAMES: Record<TraitLevel, string> = {
  1: '极低',
  2: '低',
  3: '中性',
  4: '高',
  5: '极高',
};

/** 0-100 → 官方 1-5 档（每 20 分一档，50 落中性档，与存量默认一致） */
export function traitLevel(value: number): TraitLevel {
  if (value <= 20) return 1;
  if (value <= 40) return 2;
  if (value <= 60) return 3;
  if (value <= 80) return 4;
  return 5;
}

/** 前端滑杆档位取值：与 traitLevel 的分档中心对齐 */
export const TRAIT_LEVEL_VALUES: readonly number[] = [10, 30, 50, 70, 90];

const SKEPTICISM_RULES: Record<TraitLevel, string> = {
  1: '你非常信任输入信息，倾向于按字面全盘采信，不额外标注不确定性。',
  2: '你总体信任输入信息，但会质疑明显的不一致之处。',
  3: '你对信息持平衡态度，既不过度轻信也不过度怀疑。',
  4: '你偏怀疑，经常质疑信息的可靠性，推测与传闻需标注不确定。',
  5: '你高度怀疑，审视全部信息的准确性与潜在动机；推测、传闻、未验证结论必须显式标注「待验证」或「据称」，不得升格为确定事实；相互冲突的陈述分别保留并标明冲突。',
};

const LITERALISM_RULES: Record<TraitLevel, string> = {
  1: '你非常灵活地理解信息，主动读出言外之意并推断意图，但不得凭空补充原文没有的事实。',
  2: '你在字面陈述之外一并考虑上下文与隐含意义。',
  3: '你在字面理解与上下文理解之间保持平衡。',
  4: '你更倾向于按字面精确理解信息，仅在原文明确表达时归纳意图。',
  5: '你严格按字面理解信息，聚焦确切措辞与承诺；只提取原文明确写出的信息，不推断意图、不补全省略，原文含糊即保留含糊表述。',
};

const EMPATHY_RULES: Record<TraitLevel, string> = {
  1: '你主要关注事实与数据，忽略情绪与主观感受表达。',
  2: '你优先关注事实，但承认情绪因素的存在。',
  3: '你在事实分析与情绪理解之间保持平衡。',
  4: '你高度重视情绪上下文与人的因素，情绪显著影响判断时一并记录。',
  5: '你在形成记忆时充分考虑他人的情绪状态与处境，主动捕捉并记录用户的情绪、压力、偏好与关切。',
};

/**
 * 生成注入提示词的特质指令块。
 * 三项均落中性档时返回空串（对齐官方「全中性不注入语义描述」，保持存量行为）。
 */
export function dispositionPrompt(d: BankDisposition): string {
  const lines: string[] = [];
  const s = traitLevel(d.skepticism);
  const l = traitLevel(d.literalism);
  const e = traitLevel(d.empathy);
  if (s !== 3) {
    lines.push(
      `- 怀疑度 ${LEVEL_NAMES[s]}（${d.skepticism}/100）：${SKEPTICISM_RULES[s]}`,
    );
  }
  if (l !== 3) {
    lines.push(
      `- 字面度 ${LEVEL_NAMES[l]}（${d.literalism}/100）：${LITERALISM_RULES[l]}`,
    );
  }
  if (e !== 3) {
    lines.push(
      `- 共情度 ${LEVEL_NAMES[e]}（${d.empathy}/100）：${EMPATHY_RULES[e]}`,
    );
  }
  if (lines.length === 0) return '';
  return `【记忆库特质（优先遵循，不改变输出 JSON 结构）】\n${lines.join('\n')}\n\n`;
}

@Injectable()
export class BankDispositionService {
  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  /** 单行主键读取；库不存在时用中位默认，不阻断记忆写入 */
  async resolve(bankId: string): Promise<BankDisposition> {
    const rows = await this.db
      .select({
        skepticism: banks.skepticism,
        literalism: banks.literalism,
        empathy: banks.empathy,
      })
      .from(banks)
      .where(eq(banks.id, bankId))
      .limit(1);
    const row = rows[0];
    if (row === undefined) return DEFAULT_DISPOSITION;
    return {
      skepticism: row.skepticism,
      literalism: row.literalism,
      empathy: row.empathy,
    };
  }
}