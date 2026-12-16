export const INTRO_TIMINGS = {
  start: 800,
  gather: 1_800,
  turn: 1_200,
  settle: 1_400,
  armedAt: 5_200,
  promptAt: 5_400,
  hardCap: 8_000,
  burst: 480,
  flashIn: 120,
  flashOut: 180,
} as const;

export const INTRO_HIT_SIZE = 88;

/** 星野三层 440 + 聚形尘埃 160 = 600，控制桌面粒子总量；低端合计 300。 */
export const INTRO_PARTICLE_COUNT = 440;
export const INTRO_DUST_COUNT = 160;
export const INTRO_TOTAL_PARTICLES = INTRO_PARTICLE_COUNT + INTRO_DUST_COUNT;
export const INTRO_LOW_PARTICLE_COUNT = 220;
export const INTRO_LOW_DUST_COUNT = 80;
export const INTRO_LOW_TOTAL_PARTICLES = INTRO_LOW_PARTICLE_COUNT + INTRO_LOW_DUST_COUNT;
export const INTRO_DPR_CAP = 2;
export const INTRO_MAX_DPR_BACKING_PIXELS = 6_000_000;
export type IntroQuality = 'full' | 'low' | 'lowest';
export const INTRO_FPS_DEGRADE = 45;
export const INTRO_FPS_STATIC = 6;
/** DRS 首次采样前的最小时长：再小会把首帧抖动当成低帧 */
export const INTRO_DRS_MIN_ELAPSED_MS = 600;
/** 采样窗口：v1.93.0 由 1000ms 收窄到 500ms，配合连击 2 次，2s 内就会开始降档 */
export const INTRO_DRS_WINDOW_MS = 500;
/** 连续几个低帧窗口才算确认（降档一次即置 lowConfirmed，后续降档不再连击） */
export const INTRO_DRS_LOW_STREAK = 2;
export const INTRO_STATIC_FADE_MS = 300;
export const INTRO_NO_FRAME_TIMEOUT_MS = 3_000;
export const INTRO_PARALLAX_MAX = 10;
export const INTRO_GRAIN_ALPHA = 0.028;
export const INTRO_METEOR_TIMES = [4_300, 4_850] as const;

export const INTRO_STORAGE_KEY = 'beidou-intro-seen';
export const INTRO_SESSION_KEY = 'beidou-intro-seen-session';
export const INTRO_PROMPT_TEXT = '点击最亮的星，开始配置';
export const INTRO_HINT_TEXT = 'Enter 开始，Esc 跳过';

export interface IntroProfileInput {
  motionDisabled: boolean;
  hardwareConcurrency: number;
  deviceMemory: number | null;
  medianFrameMs?: number | null;
  softwareRenderer?: boolean;
  isMobile?: boolean;
}

export interface IntroDeviceFacts {
  softwareRenderer: boolean;
  isMobile: boolean;
}

export const isSoftwareRendererName = (name: string): boolean =>
  /swiftshader|llvmpipe|software|basic render/i.test(name);

export const detectIntroDevice = (): IntroDeviceFacts => {
  const userAgentData = (
    navigator as Navigator & { userAgentData?: { mobile?: boolean } }
  ).userAgentData;
  let softwareRenderer = false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl');
    if (gl) {
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      const renderer = debugInfo
        ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL))
        : '';
      softwareRenderer = isSoftwareRendererName(renderer);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    softwareRenderer = false;
  }
  return {
    softwareRenderer,
    isMobile: userAgentData?.mobile === true,
  };
};

export interface IntroProfile {
  motionDisabled: boolean;
  lowEnd: boolean;
  particles: number;
  dust: number;
  dprCap: number;
  glow: boolean;
  flicker: boolean;
  pointerFollow: boolean;
  parallax: boolean;
  softFocus: boolean;
  meteor: boolean;
  grain: boolean;
}

export const decideIntroProfile = (input: IntroProfileInput): IntroProfile => {
  const lowEndCandidate =
    input.softwareRenderer === true
    || input.isMobile === true
    || input.hardwareConcurrency <= 4
    || (input.deviceMemory !== null && input.deviceMemory <= 4)
    || (input.medianFrameMs !== undefined
      && input.medianFrameMs !== null
      && input.medianFrameMs > 33);

  if (input.motionDisabled) {
    return {
      motionDisabled: true,
      lowEnd: false,
      particles: INTRO_PARTICLE_COUNT,
      dust: INTRO_DUST_COUNT,
      dprCap: INTRO_DPR_CAP,
      glow: true,
      flicker: false,
      pointerFollow: false,
      parallax: false,
      softFocus: false,
      meteor: false,
      grain: true,
    };
  }

  return {
    motionDisabled: false,
    lowEnd: lowEndCandidate,
    particles: lowEndCandidate ? INTRO_LOW_PARTICLE_COUNT : INTRO_PARTICLE_COUNT,
    dust: lowEndCandidate ? INTRO_LOW_DUST_COUNT : INTRO_DUST_COUNT,
    dprCap: lowEndCandidate ? 1.5 : INTRO_DPR_CAP,
    glow: true,
    flicker: !lowEndCandidate,
    pointerFollow: !lowEndCandidate,
    parallax: !lowEndCandidate,
    softFocus: !lowEndCandidate,
    meteor: !lowEndCandidate,
    grain: true,
  };
};

export const introSearchOf = (search: string): URLSearchParams =>
  new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);

/** `?intro=1` 强制重播；`?intro=0` 明确不播；其余按 seen。 */
export const shouldPlayIntro = (search: string, seen: boolean): boolean => {
  const intro = introSearchOf(search).get('intro');
  if (intro === '1') return true;
  if (intro === '0') return false;
  return !seen;
};

/** 只移除 intro，保留 t / view 等其它参数。 */
export const stripIntroParam = (search: string): string => {
  const params = introSearchOf(search);
  params.delete('intro');
  const next = params.toString();
  return next.length > 0 ? `?${next}` : '';
};
