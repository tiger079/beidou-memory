/**
 * 画质档位的判定规则（纯函数，v1.94.4）。
 *
 * 背景星野（装饰层）与星座图（内容层）共用同一套「采样 → 判档」框架，但**阈值必须分开**：
 * 星野只是极慢漂移 + 偶发闪烁，开销极小，为了省这点帧率把它冻成静止，
 * 画面上「死掉了」的代价远大于收益（v1.94.3 线上实测：所有者与开发机都是 25–33fps，
 * 一进来两三秒就落 static，之后永久不动，看起来像背景坏了）。
 *
 * 因此：
 * - 装饰层只有「连续两次极低帧（<10fps）」才停，45–55 之间是滞回带；
 * - 内容层同样下调（v1.95.0：<45 降档、<20 且连续两次才停帧、25 回升）——30fps 环境不再被判停帧冻住星座图；
 * - 两层都能回升，且**回升分级按「来的方向」**：`static → low` 只要略高于停帧阈值
 *   就放行（v1.94.5：原来统一要求 `>=55fps`，一台 17–22fps 的机器掉进 static 后
 *   21fps 落在「不低于停帧阈值、又不够 recover」的死区，永远出不来）；
 *   `low → high` 才用高阈值防抖。
 * - **回升后给冷却期**（v1.94.6）：`static → low` 之后 `staticCooldownMs` 内不允许再掉回
 *   static，否则 21fps 且偶尔抖到 11fps 的机器会在 low/static 间反复横跳——
 *   表现是「背景 30 秒动一下、30 秒不动」，比一直动或一直不动都怪。
 */

export type VisualQuality = 'high' | 'low' | 'static';

/** 装饰层 = 全站背景星野；内容层 = 重构图档位（v1.95.0 起星座图不再接入，保留策略本身） */
export type QualityLayer = 'decoration' | 'content';

/** 判档原因，前端据此拼文案（不要在逻辑里拼中文） */
export type QualityReason =
  | 'motion-off'
  | 'measuring'
  | 'stable'
  | 'low-fps'
  | 'static-fps';

export interface QualityProfile {
  /** 低于它降为 low */
  lowFps: number;
  /** 低于它才允许停帧 */
  staticFps: number;
  /** 连续几次低于 staticFps 才真的停（装饰层给 2，避免瞬时抖动冻住背景） */
  staticStreak: number;
  /** 停帧后的回升阈值：略高于 staticFps 就恢复 low（留 5fps 滞回避抖动） */
  recoverFromStatic: number;
  /** low 回升到 high 的阈值；与 lowFps 之间留出滞回带，防抖 */
  recoverFromLow: number;
  /** 从 static 回到 low 后多久内禁止再掉回 static（防在停帧线上下横跳） */
  staticCooldownMs: number;
}

export const QUALITY_PROFILES: Record<QualityLayer, QualityProfile> = {
  decoration: {
    lowFps: 45,
    // v1.94.6：15 → 10。实测有一类机器平均 21fps、偶尔掉到 11fps，卡在 15 上下反复进出 static
    staticFps: 10,
    staticStreak: 2,
    // 与 staticFps 同步下移，保留 5fps 滞回
    recoverFromStatic: 15,
    recoverFromLow: 55,
    staticCooldownMs: 60_000,
  },
  content: {
    // v1.95.0：与装饰层同一课——30fps 左右的远程桌面 / 节能机一进页面 3 秒就被判 static，
    // 星座图直接停住（实测 25–33fps 环境 100% 命中）。阈值下调：
    //   45 降 low（仍有动效）、<20 且连续两次才停帧、25 即回升。
    lowFps: 45,
    staticFps: 20,
    staticStreak: 2,
    recoverFromStatic: 25,
    recoverFromLow: 50,
    staticCooldownMs: 60_000,
  },
};

export interface QualityDecision {
  quality: VisualQuality;
  /** 连续低帧计数，调用方保存并在下次传回 */
  lowStreak: number;
}

export function decideQuality(
  current: VisualQuality,
  fps: number,
  profile: QualityProfile,
  lowStreak: number,
  /** 刚从 static 回升的冷却期内：允许降 low，但不允许再停帧 */
  coolingDown = false,
): QualityDecision {
  if (fps < profile.staticFps) {
    // 冷却期内最多降到 low（刚回升就因为一次抖动又冻上＝用户看到的横跳）
    if (coolingDown) return { quality: 'low', lowStreak: 0 };
    const nextStreak = lowStreak + 1;
    if (nextStreak >= profile.staticStreak) {
      return { quality: 'static', lowStreak: nextStreak };
    }
    // 已经停了就别因“只差一次”而闪回 low：真 <staticFps 的机器必须保持 static
    return { quality: current === 'static' ? 'static' : 'low', lowStreak: nextStreak };
  }
  if (current === 'static') {
    // 回升按「来的方向」：只要明显高于停帧阈值就恢复 low，不等 high 的门槛
    if (fps >= profile.recoverFromStatic) {
      return { quality: 'low', lowStreak: 0 };
    }
    return { quality: 'static', lowStreak: 0 };
  }
  if (fps < profile.lowFps) {
    return { quality: 'low', lowStreak: 0 };
  }
  if (current === 'low' && fps >= profile.recoverFromLow) {
    return { quality: 'high', lowStreak: 0 };
  }
  return { quality: current, lowStreak: 0 };
}
