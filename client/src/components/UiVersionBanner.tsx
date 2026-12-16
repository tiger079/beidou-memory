import { ArrowRight, Info } from 'lucide-react';
import { useUiVersion } from '@client/src/platform/ui-version';

/**
 * 旧版界面提示条（仅 `ui=v1` 时出现）。
 *
 * 作用有两个：让人一眼知道自己正在兼容版上（排障时最省事），以及给一条回到新版的出口。
 * 固定在顶部居中、不参与布局；点击把 `beidou-ui` 写回 v2 并 reload。
 */
const UiVersionBanner = () => {
  const { version, setVersion } = useUiVersion();

  if (version !== 'v1') return null;

  return (
    <div
      data-testid="legacy-ui-banner"
      className="fixed top-3 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-2xl border border-primary/40 bg-card/95 px-4 py-2 shadow-lg backdrop-blur"
    >
      <Info className="h-4 w-4 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 text-xs">
        <p className="font-medium text-foreground">当前为旧版界面</p>
      </div>
      <button
        type="button"
        onClick={() => {
          setVersion('v2');
          window.location.reload();
        }}
        className="ml-2 flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
      >
        切回新版
        <ArrowRight className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  );
};

export default UiVersionBanner;
