/**
 * 星野 backdrop 引擎（纯 canvas，无 React 依赖，可被 node 侧无人值守断言直接驱动）
 *
 * 逻辑来自定稿 `docs/brand/visual-samples/final.html` 的 initField：逐帧漂移、
 * 12–28s 闪烁、dpr ≤ 2、出界回绕、离屏停 rAF、页面隐藏停 rAF、dt 上限 48ms。
 * 不要「优化」成 CSS 动画或动画库——星点位置是逐帧状态。
 *
 * 两种连线：`pairs`（静态随机配对，登录页 12 条 / 26–110px，定稿原版）；
 * `network`（v1.72.0 新增）：星点间按 130px 邻近半径逐帧动态连线，
 * 距离越近线越亮，随漂移生成与消散，营造记忆网质感。星点硬限 40–120。
 *
 * 指针反馈（v1.73.1，磁吸手感，参 tsParticles grab/attract）：光标 170px 内的星点
 * 带惯性被吸向光标（加速度 t² 衰减、速度阻尼、限速、近端 40px 减力），同时提亮放大；
 * 光标作为临时节点与最近 3 颗星连线。motion 关闭时整体不生效。
 *
 * **动效开关（v1.78.1 修）**：尺寸监听、离屏恢复、页面可见恢复、指针全部在引擎内，
 * `disabled` 走 options 传入并作为唯一闸门；`disabled=true` 时创建即静止、不排 rAF，
 * 任何内部路径（resize 重建字段、重新可见、指针移动）都不得自己启帧，
 * 只有外部 `setDisabled(false)` 才恢复。此前 ResizeObserver 在组件里重建引擎、
 * 重建时没带 disabled，导致 `data-motion=off` 下 canvas 仍在跑（真实镜像实测）。
 */

const DRIFT_DEFAULT = 0.05;
const DRIFT_MAX = 0.1;
const LINK_COUNT = 12;
const LINK_MIN = 26;
const LINK_MAX = 110;
const LINK_FADE_MS = 1400;
const MAX_DT = 48;

/** network 模式邻近连线半径（px）；比 pairs 的 LINK_MAX 放宽，保证网感密度 */
const NETWORK_RADIUS = 130;
/** network 模式连线峰值透明度；按 (1 - d/r)^0.6 衰减，抬高中远距离亮度 */
const NETWORK_ALPHA = 0.55;
/** network 模式透明度衰减指数（<1 抬高中远距离） */
const NETWORK_FALLOFF = 0.6;

/** 指针反馈作用半径（px） */
const POINTER_RADIUS = 170;
/** 磁吸加速度峰值（px/帧 @60fps，t² 衰减） */
const POINTER_ATTRACT = 0.05;
/** 星点被吸引后的速度上限（px/帧） */
const POINTER_VMAX = 2.4;
/** 星点速度阻尼（每帧） */
const POINTER_DAMP = 0.94;
/** 光标同时连线的最近星点数 */
const POINTER_LINKS = 3;
/** 指针位置缓动系数（每帧） */
const POINTER_EASE = 0.14;

export type BackdropTone = [string, string];

export interface BackdropEngineOptions {
  /** 星点数，硬限 40–120 */
  stars: number;
  /** 单边漂移 px/帧（60fps），上限 0.1 */
  drift: number;
  /** 是否绘制连线 */
  links: boolean;
  /** 连线条数（pairs 模式用），硬限 4–48 */
  linkCount: number;
  /** 记忆网模式：按 130px 邻近半径逐帧动态连线 */
  network: boolean;
  /** [底色星, 强调星] */
  tone: BackdropTone;
  /** 动效开关：true 时创建即静止，不排 rAF */
  disabled: boolean;
  /** 指针视差：整体投影 ≤8px，低端/静止时关闭 */
  parallax: boolean;
}

export interface BackdropEngine {
  setDisabled: (disabled: boolean) => void;
  setParallax: (enabled: boolean) => void;
  /**
   * 经济档（v1.94.4）：低帧时关掉星点连线（network 模式的逐帧邻近计算是主要开销），
   * 但**继续跑帧**。此前低帧直接走 setDisabled(true) 把背景冻住，
   * 用户看到的是「背景不动了」而不是「更省电了」。
   */
  setEconomy: (enabled: boolean) => void;
  destroy: () => void;
}

interface Star {
  x: number;
  y: number;
  r: number;
  dx: number;
  dy: number;
  vx: number;
  vy: number;
  phase: number;
  speed: number;
  tint: string;
}

interface CanvasSize {
  width: number;
  height: number;
}

const clampStars = (value: number): number => Math.max(40, Math.min(120, Math.round(value)));

const clampLinkCount = (value: number): number =>
  Math.max(4, Math.min(48, Math.round(value)));

const clampDrift = (value: number): number => {
  if (!Number.isFinite(value) || value < 0) return DRIFT_DEFAULT;
  return Math.min(DRIFT_MAX, value);
};

export { DRIFT_DEFAULT, LINK_COUNT };

export function createBackdropEngine(
  canvas: HTMLCanvasElement,
  options: BackdropEngineOptions,
): BackdropEngine | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const count = clampStars(options.stars);
  const rate = clampDrift(options.drift);
  const linkTarget = clampLinkCount(options.linkCount);
  const [toneSoft, toneAccent] = options.tone;

  let w = 0;
  let h = 0;
  let stars: Star[] = [];
  let boosts = new Float32Array(0);
  let links: [number, number][] = [];

  let raf = 0;
  let last = 0;
  let onScreen = false;
  let startedAt = 0;
  let disabled = options.disabled;

  // 指针反馈的逐帧状态：boosts = 提亮强度（0–1）；磁吸速度写在 star.vx/vy 上
  let pointerActive = false;
  let rawX = 0;
  let rawY = 0;
  let px = 0;
  let py = 0;
  let energy = 0;
  let rect: DOMRect | null = null;
  let rectAt = 0;

  let parallaxEnabled = options.parallax;
  let economy = false;
  let parallaxTargetX = 0;
  let parallaxTargetY = 0;
  let parallaxCurrentX = 0;
  let parallaxCurrentY = 0;

  function buildStars(): void {
    stars = [];
    for (let i = 0; i < count; i += 1) {
      stars.push({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 0.8 + Math.random() * 1.5,
        dx: Math.random() - 0.5,
        dy: Math.random() - 0.5,
        vx: 0,
        vy: 0,
        phase: Math.random() * Math.PI * 2,
        speed: 0.0002 + Math.random() * 0.00028,
        tint: Math.random() < 0.22 ? toneAccent : toneSoft,
      });
    }
    boosts = new Float32Array(stars.length);
    pointerActive = false;
    energy = 0;
  }

  function buildLinks(): void {
    links = [];
    if (!options.links || options.network) return;
    const padX = 16;
    const padTop = 12;
    const padBottom = 56;
    const inView = (star: Star): boolean =>
      star.x > padX && star.x < w - padX && star.y > padTop && star.y < h - padBottom;
    let tries = 0;
    while (links.length < linkTarget && tries < 1400) {
      tries += 1;
      const a = Math.floor(Math.random() * stars.length);
      const b = Math.floor(Math.random() * stars.length);
      if (a === b) continue;
      if (!inView(stars[a]) || !inView(stars[b])) continue;
      const dx = stars[a].x - stars[b].x;
      const dy = stars[a].y - stars[b].y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > LINK_MIN && dist < LINK_MAX) links.push([a, b]);
    }
  }

  function paint(time: number): void {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(parallaxCurrentX, parallaxCurrentY);
    const elapsed = time > startedAt ? time - startedAt : 0;
    const grow = disabled ? 1 : Math.min(1, elapsed / LINK_FADE_MS);

    ctx.strokeStyle = toneAccent;
    if (economy) {
      // 经济档：不画任何星点连线（邻近对计算已跳过），星星本体与闪烁照常
      ctx.globalAlpha = 1;
    } else if (options.network) {
      ctx.lineWidth = 1.1;
      const r2 = NETWORK_RADIUS * NETWORK_RADIUS;
      for (let i = 0; i < stars.length; i += 1) {
        const a = stars[i];
        for (let j = i + 1; j < stars.length; j += 1) {
          const b = stars[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dist2 = dx * dx + dy * dy;
          if (dist2 >= r2) continue;
          const t = 1 - Math.sqrt(dist2) / NETWORK_RADIUS;
          ctx.globalAlpha = NETWORK_ALPHA * grow * Math.pow(t, NETWORK_FALLOFF);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    } else {
      ctx.lineWidth = 0.9;
      ctx.globalAlpha = 0.26 * grow;
      for (let q = 0; q < links.length; q += 1) {
        const from = stars[links[q][0]];
        const to = stars[links[q][1]];
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
      }
    }

    if (energy > 0) {
      // 光标接入记忆网：与最近的 POINTER_LINKS 颗星连线，光标自身画成临时节点
      const near: { i: number; d: number }[] = [];
      for (let i = 0; i < stars.length; i += 1) {
        const dx = stars[i].x - px;
        const dy = stars[i].y - py;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < POINTER_RADIUS) near.push({ i, d });
      }
      near.sort((m, n) => m.d - n.d);
      ctx.lineWidth = 1;
      ctx.globalAlpha = 1;
      for (let q = 0; q < near.length && q < POINTER_LINKS; q += 1) {
        const item = near[q];
        const t = 1 - item.d / POINTER_RADIUS;
        ctx.globalAlpha = 0.5 * t * energy;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(stars[item.i].x, stars[item.i].y);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.55 * energy;
      ctx.fillStyle = toneAccent;
      ctx.beginPath();
      ctx.arc(px, py, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    for (let j = 0; j < stars.length; j += 1) {
      const star = stars[j];
      ctx.globalAlpha = Math.min(
        1,
        0.24 +
          0.38 * (0.5 + 0.5 * Math.sin(time * star.speed + star.phase)) +
          boosts[j] * 0.5,
      );
      ctx.fillStyle = star.tint;
      ctx.beginPath();
      ctx.arc(star.x, star.y, star.r * (1 + boosts[j] * 0.9), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function step(time: number): void {
    if (!startedAt) startedAt = time;
    const dt = last ? Math.min(MAX_DT, time - last) : 16;
    last = time;
    const scale = dt / 16.67;
    if (pointerActive && !disabled) {
      px += (rawX - px) * POINTER_EASE;
      py += (rawY - py) * POINTER_EASE;
      energy = Math.min(1, energy + dt / 260);
    } else {
      energy = Math.max(0, energy - dt / 420);
    }
    if (parallaxEnabled && !disabled) {
      parallaxCurrentX += (parallaxTargetX - parallaxCurrentX) * 0.12;
      parallaxCurrentY += (parallaxTargetY - parallaxCurrentY) * 0.12;
    } else {
      parallaxCurrentX = 0;
      parallaxCurrentY = 0;
    }
    for (let j = 0; j < stars.length; j += 1) {
      const star = stars[j];
      boosts[j] = 0;
      if (energy > 0 && !disabled) {
        const dxp = px - star.x;
        const dyp = py - star.y;
        const d = Math.sqrt(dxp * dxp + dyp * dyp);
        if (d < POINTER_RADIUS && d > 0.001) {
          const t = 1 - d / POINTER_RADIUS;
          const near = Math.min(1, d / 40);
          const force = t * t * near * POINTER_ATTRACT * energy;
          star.vx += (dxp / d) * force * scale;
          star.vy += (dyp / d) * force * scale;
          boosts[j] = t * energy;
        }
      }
      star.vx *= POINTER_DAMP;
      star.vy *= POINTER_DAMP;
      const v2 = star.vx * star.vx + star.vy * star.vy;
      if (v2 > POINTER_VMAX * POINTER_VMAX) {
        const limit = POINTER_VMAX / Math.sqrt(v2);
        star.vx *= limit;
        star.vy *= limit;
      }
      star.x += (star.dx * rate * 2 + star.vx) * scale;
      star.y += (star.dy * rate * 2 + star.vy) * scale;
      if (star.x < -3) star.x = w + 3;
      else if (star.x > w + 3) star.x = -3;
      if (star.y < -3) star.y = h + 3;
      else if (star.y > h + 3) star.y = -3;
    }
    paint(time);
    raf = requestAnimationFrame(step);
  }

  const start = (): void => {
    if (raf || disabled) return;
    last = 0;
    raf = requestAnimationFrame(step);
  };

  const stop = (): void => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
  };

  function canvasSize(): CanvasSize {
    return {
      width: canvas.clientWidth || canvas.offsetWidth,
      height: canvas.clientHeight || canvas.offsetHeight,
    };
  }

  /** 按当前尺寸重建位图与星点场；返回 false 表示还没有布局尺寸 */
  function applySize(): boolean {
    const size = canvasSize();
    if (!size.width || !size.height) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    w = size.width;
    h = size.height;
    buildStars();
    buildLinks();
    return true;
  }

  const onResize = (): void => {
    const size = canvasSize();
    if (!size.width || !size.height) return;
    if (
      Math.round(size.width) === Math.round(w) &&
      Math.round(size.height) === Math.round(h)
    ) {
      return;
    }
    stop();
    if (!applySize()) return;
    paint(disabled ? 1 : 0);
    if (!disabled && onScreen && !document.hidden) start();
  };

  const refreshRect = (): void => {
    rect = canvas.getBoundingClientRect();
    rectAt = performance.now();
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (disabled) return;
    if (!rect || performance.now() - rectAt > 400) refreshRect();
    if (!rect) return;
    rawX = event.clientX - rect.left;
    rawY = event.clientY - rect.top;
    pointerActive = true;
    if (parallaxEnabled) {
      const viewportWidth = window.innerWidth || 1;
      const viewportHeight = window.innerHeight || 1;
      parallaxTargetX = Math.max(
        -8,
        Math.min(8, (event.clientX / viewportWidth - 0.5) * 16),
      );
      parallaxTargetY = Math.max(
        -8,
        Math.min(8, (event.clientY / viewportHeight - 0.5) * 16),
      );
    }
  };

  const onPointerOut = (event: PointerEvent): void => {
    if (!event.relatedTarget) {
      pointerActive = false;
      parallaxTargetX = 0;
      parallaxTargetY = 0;
    }
  };

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('pointerout', onPointerOut);

  // 用 typeof 探测而不是 `in window`：后者会把 window 窄化成 never，else 分支读不到 window
  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(canvas);
  } else {
    window.addEventListener('resize', onResize);
    onScreen = true;
  }

  let intersectionObserver: IntersectionObserver | null = null;
  if (typeof IntersectionObserver === 'function') {
    intersectionObserver = new IntersectionObserver(
      (entries) => {
        onScreen = entries[0].isIntersecting;
        if (onScreen && !disabled && !document.hidden) start();
        else stop();
      },
      { threshold: 0.05 },
    );
    intersectionObserver.observe(canvas);
  }

  const onVisibility = (): void => {
    if (document.hidden) stop();
    else if (onScreen && !disabled) start();
  };
  document.addEventListener('visibilitychange', onVisibility);

  if (applySize()) {
    paint(0);
    if (!disabled) start();
  }

  return {
    setDisabled(next: boolean): void {
      disabled = next;
      if (next) {
        parallaxTargetX = 0;
        parallaxTargetY = 0;
        parallaxCurrentX = 0;
        parallaxCurrentY = 0;
        stop();
        paint(1);
      } else if (onScreen && !document.hidden) {
        start();
      }
    },
    setParallax(next: boolean): void {
      parallaxEnabled = next;
      if (!next) {
        parallaxTargetX = 0;
        parallaxTargetY = 0;
        parallaxCurrentX = 0;
        parallaxCurrentY = 0;
        paint(1);
      }
    },
    setEconomy(next: boolean): void {
      if (economy === next) return;
      economy = next;
      // 关连线只是少画东西，帧继续跑；静止态下改它也不必启帧
      if (!disabled) paint(1);
    },
    destroy(): void {
      stop();
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('pointerout', onPointerOut);
    },
  };
}
