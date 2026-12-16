import { useEffect, useRef } from 'react';
import { useMotionDisabled } from '@client/src/platform/motion-preference';
import { useAdaptiveQuality } from '@client/src/components/use-adaptive-quality';
import { publishBackdropQuality } from '@client/src/components/backdrop-quality-store';
import {
  createBackdropEngine,
  DRIFT_DEFAULT,
  LINK_COUNT,
  type BackdropEngine,
  type BackdropTone,
} from '@client/src/components/app-backdrop-engine';

/**
 * 星野 backdrop 的 React 外壳。绘制、尺寸监听、离屏/隐藏停帧、指针反馈全部在
 * `app-backdrop-engine.ts` 里（纯 canvas，可被 node 侧无人值守断言直接驱动）。
 *
 * **动效开关**：`disabled` 在建引擎时就传进 options，true 时创建即静止、不排 rAF，
 * 开关变化只经 `setDisabled` 生效。这里不存在第二条「重建引擎」路径——
 * v1.78.1 之前 ResizeObserver 在组件里重建引擎且没带 disabled，导致
 * `data-motion=off` 下 canvas 仍在跑（真实镜像实测复现）。
 *
 * v1.86.1：指针视差与静态颗粒都挂在同一外壳；品质采样只降不升，
 * `<50fps` 关视差/颗粒，`<35fps` 直接停帧。
 *
 * v1.94.4：装饰层不再共用内容层阈值——`<45fps` 只降经济档（关连线/视差/颗粒），
 * 只有连续两次 `<15fps` 才停帧，且降档后每 30s 重测可回升。此前一进页面两三秒
 * 就落 static 永久冻结，线上表现为「背景怎么不动了」。
 */
export interface AppBackdropProps {
  /** 星点数，硬限 40–120 */
  stars?: number;
  /** 单边漂移 px/帧（60fps），上限 0.1 */
  drift?: number;
  /** 是否绘制连线 */
  links?: boolean;
  /** 连线条数（pairs 模式用），硬限 4–48 */
  linkCount?: number;
  /** 记忆网模式：按 130px 邻近半径逐帧动态连线（近亮远淡），优先进 links/linkCount */
  network?: boolean;
  /** [底色星, 强调星]，强调色同时用于连线 */
  tone?: BackdropTone;
  className?: string;
  /** 是否把当前画质发布到全局 store（只有外壳级背景需要，设置页据此展示原因） */
  reportQuality?: boolean;
}

export const AppBackdrop = ({
  stars = 72,
  drift = DRIFT_DEFAULT,
  links = true,
  linkCount = LINK_COUNT,
  network = false,
  tone,
  className,
  reportQuality = false,
}: AppBackdropProps) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<BackdropEngine | null>(null);
  const toneRef = useRef<BackdropTone | undefined>(tone);
  toneRef.current = tone;
  const disabled = useMotionDisabled();
  const adaptive = useAdaptiveQuality(!disabled, 'decoration');
  const quality = adaptive.quality;
  const effectsOff = disabled || quality !== 'high';
  // 只有真正的极低帧才停帧；低档只降效果（v1.94.4）
  const effectiveDisabled = disabled || quality === 'static';
  const disabledRef = useRef(effectiveDisabled);
  disabledRef.current = effectiveDisabled;

  useEffect(() => {
    if (!reportQuality) return;
    publishBackdropQuality({
      quality,
      fps: adaptive.fps,
      reason: disabled ? 'motion-off' : adaptive.reason,
    });
  }, [reportQuality, disabled, quality, adaptive.fps, adaptive.reason]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = createBackdropEngine(canvas, {
      stars,
      drift,
      links,
      linkCount,
      network,
      tone: toneRef.current ?? ['#f2d6a8', '#e8a33d'],
      disabled: disabledRef.current,
      parallax: true,
    });
    engineRef.current = engine;

    return () => {
      engine?.destroy();
      engineRef.current = null;
    };
  }, [stars, drift, links, linkCount, network]);

  useEffect(() => {
    engineRef.current?.setParallax(!effectsOff);
    engineRef.current?.setEconomy(quality !== 'high');
    engineRef.current?.setDisabled(effectiveDisabled);
  }, [effectsOff, quality, effectiveDisabled]);

  return (
    <div className="relative h-full w-full overflow-hidden" data-backdrop-quality={quality}>
      <canvas
        ref={canvasRef}
        aria-hidden
        className={`pointer-events-none block h-full w-full ${className ?? ''}`}
      />
      {!effectsOff && (
        <div
          aria-hidden
          className="bd-grain pointer-events-none absolute inset-0"
        />
      )}
    </div>
  );
};

export default AppBackdrop;
