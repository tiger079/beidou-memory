import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import AppBackdrop from '@client/src/components/AppBackdrop';
import { useMotionDisabled } from '@client/src/platform/motion-preference';

/**
 * 向导自己的舞台（v1.84.0）。
 *
 * `/setup` 不套控制台 `Layout`（未初始化时不能拉业务接口），所以星野背景层
 * 也拿不到——这里补一份与主站同源的 `AppBackdrop`：极淡、缓慢漂移，
 * 内容压在 z-10 之上。动效开关由引擎内部 `disabled` 管，`data-motion=off`
 * 时创建即静止，不存在第二条重建路径。
 *
 * 从开场进入时，`introFlash` 在导航时刻处于白场峰值；本层负责 180ms 淡出，
 * 避免旧星空退场后硬切向导造成闪黑。
 */
const WizardStage: React.FC<{ children: ReactNode }> = ({ children }) => {
  const location = useLocation();
  const motionDisabled = useMotionDisabled();
  const showIntroFlash =
    location.state !== null
    && typeof location.state === 'object'
    && 'introFlash' in location.state
    && location.state.introFlash === true
    && !motionDisabled;

  return (
    <div
      className="bd-wizard relative flex min-h-screen flex-col bg-background text-foreground"
      style={{ backgroundImage: 'var(--bd-sky)' }}
    >
      <div className="pointer-events-none absolute inset-0 z-0 opacity-70">
        <AppBackdrop stars={72} drift={0.04} links network />
      </div>
      <div className="relative z-10 mx-auto flex w-full max-w-3xl flex-col gap-5 px-5 py-8 sm:px-6">
        {children}
      </div>
      {showIntroFlash ? (
        <div
          aria-hidden
          className="bd-intro-flash pointer-events-none fixed inset-0 z-[100] bg-[#f4f7ff]"
        />
      ) : null}
    </div>
  );
};

export default WizardStage;
