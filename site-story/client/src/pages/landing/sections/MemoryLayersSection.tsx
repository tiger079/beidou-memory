import React, { useEffect, useRef, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import {
  motion,
  useMotionValueEvent,
  useScroll,
  useTransform,
  type MotionValue,
} from 'framer-motion';
import {
  ChevronDown,
  Eye,
  MessageCircleHeart,
  Network,
  Pin,
  Tag,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import SectionHeading from '@client/src/components/landing/SectionHeading';
import Reveal from '@client/src/components/landing/Reveal';
import WhaleMascot, {
  type WhaleMood,
} from '@client/src/components/mascot/WhaleMascot';
import type { DshStateId } from '@client/src/components/mascot/dsh';
import { preloadDshSprite } from '@client/src/components/mascot/useDshSprite';
import { useMascotMode } from '@client/src/components/mascot/MascotModeContext';
import { useLanguage } from '@client/src/i18n/LanguageContext';
import { usePrefersReducedMotion } from '@client/src/hooks/usePrefersReducedMotion';
import { SECTION_IDS } from '../site';
import {
  memoryCopy,
  type MemoryLayerCopy,
  type MemoryLayerId,
  type MemorySectionCopy,
} from '../copy/memory';

const LAYER_ICONS: Record<MemoryLayerId, LucideIcon> = {
  facts: Pin,
  experiences: MessageCircleHeart,
  observations: Eye,
  entities: Tag,
  relations: Network,
};

const LAYER_PIXEL_STATES: Record<MemoryLayerId, DshStateId> = {
  facts: 'noting',
  experiences: 'mood-happy',
  observations: 'searching',
  entities: 'reading',
  relations: 'speaking',
};

const LAYER_PIXEL_STATE_LIST: DshStateId[] = [
  'mood-happy',
  'noting',
  'searching',
  'reading',
  'speaking',
];

const LAYER_MOODS: Record<MemoryLayerId, WhaleMood> = {
  facts: 'think',
  experiences: 'happy',
  observations: 'think',
  entities: 'remember',
  relations: 'welcome',
};

const TAB_STEP_PX: number = 450;
const TAB_LEAD_IN_PX: number = 70;

interface MemoryTabTriggerProps {
  layer: MemoryLayerCopy;
  index: number;
  floatIndex: MotionValue<number>;
  active: boolean;
  reduced: boolean;
}

const MemoryTabTrigger: React.FC<MemoryTabTriggerProps> = ({
  layer,
  index,
  floatIndex,
  active,
  reduced,
}) => {
  const fontSize = useTransform(
    floatIndex,
    (value: number): string =>
      `${20 + 12 * (1 - Math.min(1, Math.abs(value - index)))}px`,
  );
  const Icon: LucideIcon = LAYER_ICONS[layer.id];

  return (
    <Tabs.Trigger
      asChild
      value={layer.id}
      id={`memory-tab-${layer.id}`}
      aria-controls="memory-layer-panel"
    >
      <motion.button
        type="button"
        style={
          reduced
            ? { fontSize: active ? '32px' : '20px' }
            : { fontSize }
        }
        className={cn(
          'font-display flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left font-bold leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          active ? 'text-primary' : 'text-muted-foreground',
        )}
      >
        <Icon
          size={28}
          strokeWidth={2.25}
          className="shrink-0 text-primary"
          aria-hidden="true"
        />
        <span className="min-w-0">{layer.name}</span>
      </motion.button>
    </Tabs.Trigger>
  );
};

interface MemoryLayerBodyProps {
  layer: MemoryLayerCopy;
  exampleLabel: string;
  open: boolean;
  className?: string;
}

const MemoryLayerBody: React.FC<MemoryLayerBodyProps> = ({
  layer,
  exampleLabel,
  open,
  className,
}) => (
  <div
    className={cn(
      'grid transition-[grid-template-rows,opacity] duration-500 ease-[var(--ease-motion)]',
      open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
      className,
    )}
  >
    <div className="min-h-0 overflow-hidden">
      <div className="pb-3 pl-10 pr-2">
        <p className="text-sm leading-relaxed text-muted-foreground md:text-base">
          {layer.plain}
        </p>
        <div className="mt-3 rounded-xl border border-dashed border-border bg-background px-4 py-3">
          <span className="text-xs font-medium text-coral">{exampleLabel}</span>
          <p className="mt-1 break-words text-sm leading-relaxed md:text-base">
            {layer.example}
          </p>
        </div>
      </div>
    </div>
  </div>
);

const MemoryLayersSection: React.FC = () => {
  const { lang } = useLanguage();
  const t: MemorySectionCopy = memoryCopy[lang];
  const { pixel } = useMascotMode();
  const reduced: boolean = usePrefersReducedMotion();
  const sectionRef = useRef<HTMLElement | null>(null);
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [mobileOpen, setMobileOpen] = useState<number>(0);

  useEffect((): (() => void) | undefined => {
    if (!pixel) {
      return undefined;
    }
    let stopped: boolean = false;
    const preload = (states: DshStateId[]): void => {
      states.forEach((state: DshStateId): void => {
        void preloadDshSprite(state).catch((): void => undefined);
      });
    };
    const first: DshStateId | undefined = LAYER_PIXEL_STATE_LIST[0];
    if (first) {
      preload([first]);
    }
    const timer: number = window.setTimeout((): void => {
      if (!stopped) {
        preload(LAYER_PIXEL_STATE_LIST.slice(1));
      }
    }, 250);
    return (): void => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [pixel]);

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start start', 'end end'],
  });
  const floatIndex = useTransform(scrollYProgress, (progress: number): number =>
    Math.min(4, Math.max(0, progress * 5 - 0.1556)),
  );
  const panelScale = useTransform(
    scrollYProgress,
    [0, 0.35, 0.65, 1],
    [1, 0.94, 0.94, 1],
  );

  useMotionValueEvent(floatIndex, 'change', (value: number): void => {
    const next: number = Math.min(4, Math.max(0, Math.round(value)));
    setActiveIndex((prev: number): number => (prev === next ? prev : next));
  });

  const activeLayer: MemoryLayerCopy =
    t.layers[activeIndex] ?? t.layers[0];

  const handleTabChange = (value: string): void => {
    const index: number = t.layers.findIndex(
      (layer: MemoryLayerCopy): boolean => layer.id === value,
    );
    if (index < 0) {
      return;
    }
    setActiveIndex(index);
    const section: HTMLElement | null = sectionRef.current;
    if (!section || window.matchMedia('(max-width: 767px)').matches) {
      return;
    }
    const sectionTop: number =
      section.getBoundingClientRect().top + window.scrollY;
    const targetTop: number =
      sectionTop +
      TAB_LEAD_IN_PX +
      index * TAB_STEP_PX +
      20;
    window.scrollTo({
      top: targetTop,
      behavior: reduced ? 'auto' : 'smooth',
    });
  };

  return (
    <>
      <section
        id={SECTION_IDS.memory}
        ref={sectionRef}
        className="relative z-10 scroll-mt-20 bg-background md:h-[calc(5*450px_+_100dvh)]"
      >
        <div className="hidden md:block md:sticky md:top-0 md:min-h-dvh md:pointer-events-none">
          <div className="mx-auto flex min-h-dvh max-w-6xl flex-col justify-center px-8 py-16 md:pointer-events-auto">
            <SectionHeading
              eyebrow={t.eyebrow}
              title={t.title}
              lead={t.lead}
              className="mb-6 md:mb-8"
            />
            <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] items-center gap-10">
              <Tabs.Root
                value={activeLayer.id}
                onValueChange={handleTabChange}
                orientation="vertical"
                className="min-w-0"
              >
                <Tabs.List
                  aria-label={t.title}
                  aria-orientation="vertical"
                  className="flex min-w-0 flex-col gap-1"
                >
                  {t.layers.map((layer: MemoryLayerCopy, index: number) => {
                    const active: boolean = index === activeIndex;
                    return (
                      <div key={layer.id} className="min-w-0">
                        <MemoryTabTrigger
                          layer={layer}
                          index={index}
                          floatIndex={floatIndex}
                          active={active}
                          reduced={reduced}
                        />
                        <MemoryLayerBody
                          layer={layer}
                          exampleLabel={t.exampleLabel}
                          open={active}
                        />
                      </div>
                    );
                  })}
                </Tabs.List>
              </Tabs.Root>

              <motion.div
                style={reduced ? undefined : { scale: panelScale }}
                className="min-w-0 origin-center transition-[opacity,scale] duration-300"
              >
                <div
                  id="memory-layer-panel"
                  role="tabpanel"
                  aria-labelledby={`memory-tab-${activeLayer.id}`}
                  className="rounded-2xl border-4 border-sea-deep bg-card p-6 shadow-lg md:p-8"
                >
                  <div className="flex flex-col items-center gap-4 text-center">
                    <WhaleMascot
                      mood={LAYER_MOODS[activeLayer.id]}
                      pixelState={LAYER_PIXEL_STATES[activeLayer.id]}
                      size={180}
                      animated={!reduced}
                      label={t.mascotLabel}
                      className="shrink-0"
                    />
                    <div className="w-full min-w-0">
                      <p className="font-display text-2xl font-bold text-sea-deep">
                        {activeLayer.name}
                      </p>
                      <div className="mt-3 rounded-xl border border-dashed border-border bg-background px-4 py-3 text-left">
                        <span className="text-xs font-medium text-coral">
                          {t.exampleLabel}
                        </span>
                        <p className="mt-1 break-words text-sm leading-relaxed md:text-base">
                          {activeLayer.example}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </div>

        <div className="mx-auto max-w-6xl px-5 py-20 md:hidden">
          <SectionHeading
            eyebrow={t.eyebrow}
            title={t.title}
            lead={t.lead}
          />
          <div className="flex flex-col gap-3">
            {t.layers.map((layer: MemoryLayerCopy, index: number) => {
              const open: boolean = mobileOpen === index;
              const Icon: LucideIcon = LAYER_ICONS[layer.id];
              return (
                <div
                  key={layer.id}
                  className="rounded-2xl border border-border bg-card p-4 shadow-sm"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setMobileOpen((prev: number): number =>
                        prev === index ? -1 : index,
                      )
                    }
                    aria-expanded={open}
                    aria-controls={`memory-mobile-${layer.id}`}
                    className="flex w-full items-center justify-between gap-4 rounded-xl px-1 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sea-soft text-primary">
                        <Icon
                          size={24}
                          strokeWidth={2.25}
                          aria-hidden="true"
                        />
                      </span>
                      <span className="font-display text-xl font-bold text-sea-deep">
                        {layer.name}
                      </span>
                    </span>
                    <ChevronDown
                      size={20}
                      aria-hidden="true"
                      className={cn(
                        'shrink-0 text-muted-foreground transition-transform duration-200',
                        open && 'rotate-180',
                      )}
                    />
                  </button>
                  <div
                    id={`memory-mobile-${layer.id}`}
                    className={cn(
                      'grid transition-[grid-template-rows,opacity] duration-500 ease-[var(--ease-motion)]',
                      open
                        ? 'grid-rows-[1fr] opacity-100'
                        : 'grid-rows-[0fr] opacity-0',
                    )}
                  >
                    <div className="min-h-0 overflow-hidden">
                      <div className="px-1 pb-2 pt-3">
                        <p className="text-sm leading-relaxed text-muted-foreground">
                          {layer.plain}
                        </p>
                        <div className="mt-3 rounded-xl border border-dashed border-border bg-background px-4 py-3">
                          <span className="text-xs font-medium text-coral">
                            {t.exampleLabel}
                          </span>
                          <p className="mt-1 break-words text-sm leading-relaxed">
                            {layer.example}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <Reveal delay={120}>
        <div className="relative z-10 bg-background px-5 pb-20 pt-4 md:px-8 md:pb-32 md:pt-6">
          <div className="mx-auto max-w-6xl">
            <div className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-sea-soft p-6 md:flex-row md:gap-6 md:p-8">
              <WhaleMascot
                mood="think"
                pixelState="noting"
                size={132}
                animated={!reduced}
                label={t.mascotLabel}
                className="shrink-0"
              />
              <p className="text-center text-base leading-relaxed md:text-left md:text-lg">
                {t.mascotCaption}
              </p>
            </div>
          </div>
        </div>
      </Reveal>
    </>
  );
};

export default MemoryLayersSection;
