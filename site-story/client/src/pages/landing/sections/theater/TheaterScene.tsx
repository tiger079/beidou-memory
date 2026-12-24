import React, { type ReactNode } from 'react';
import { CalendarDays, Check, Sparkles, StickyNote } from 'lucide-react';
import { cn } from '@/lib/utils';
import WhaleMascot, {
  type WhaleMood,
} from '@client/src/components/mascot/WhaleMascot';
import { useMascotMode } from '@client/src/components/mascot/MascotModeContext';
import type { DshStateId } from '@client/src/components/mascot/dsh';
import type {
  TheaterBreakSceneCopy,
  TheaterCopy,
  TheaterEndingSceneCopy,
  TheaterPersonaSceneCopy,
  TheaterReunionSceneCopy,
  TheaterTogetherSceneCopy,
} from '@client/src/pages/landing/copy/theater';
import { Bubble, ChatFrame, TagChip, TypeLine } from './ChatWindow';

const SCENE_MOODS: WhaleMood[] = [
  'welcome',
  'remember',
  'think',
  'surprised',
  'happy',
];
const SCENE_PIXEL_STATES: DshStateId[] = [
  'waving',
  'speaking',
  'mood-sad',
  'mood-surprised',
  'mood-happy',
];
const CAL_DOTS: number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

interface SceneCopyProps<T> {
  copy: T;
  animate: boolean;
}

const PersonaScene: React.FC<SceneCopyProps<TheaterPersonaSceneCopy>> = ({
  copy,
  animate,
}) => (
  <ChatFrame title={copy.windowTitle} subtitle={copy.windowSubtitle}>
    <div
      className="flex items-start gap-2 rounded-lg border border-border bg-card px-3 py-2.5 shadow-[var(--shadow-xs)]"
      role="group"
      aria-label={copy.inputAria}
    >
      <span className="shrink-0 rounded-full bg-sea-soft px-2 py-0.5 text-xs font-medium text-accent-dark">
        {copy.inputLabel}
      </span>
      <TypeLine
        text={copy.personaLine}
        animate={animate}
        delay={200}
        step={28}
        className="min-w-0 break-words font-mono text-xs leading-relaxed text-foreground md:text-sm"
      />
    </div>
    <div className="flex flex-wrap gap-2">
      {copy.chips.map((chip: string, index: number) => (
        <TagChip
          key={chip}
          animate={animate}
          delay={2200 + index * 140}
          tone={index === 1 ? 'lemon' : 'sea'}
          icon={<Check className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          {chip}
        </TagChip>
      ))}
    </div>
    <Bubble side="agent" animate={animate} delay={2750}>
      {copy.reply}
    </Bubble>
  </ChatFrame>
);

interface CalendarCardProps {
  title: string;
  months: string[];
  animate: boolean;
}

const CalendarCard: React.FC<CalendarCardProps> = ({ title, months, animate }) => {
  const pages: string[] = animate ? months : months.slice(-1);
  return (
    <div
      className="relative mx-auto h-32 w-28 shrink-0 md:mx-0 md:h-36 md:w-32"
      style={animate ? { perspective: '640px' } : undefined}
      role="img"
      aria-label={`${title} ${months.join(' / ')}`}
    >
      {pages.map((month: string, index: number) => {
        const isFlipping: boolean = animate && index < months.length - 1;
        return (
          <div
            key={month}
            className={cn(
              'absolute inset-0 flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-[var(--shadow-sm)]',
              isFlipping && 'theater-cal-page',
            )}
            style={{
              zIndex: months.length - index,
              animationDelay: isFlipping ? `${600 + index * 800}ms` : undefined,
            }}
          >
            <span className="flex items-center justify-center gap-1 bg-coral py-1.5 text-xs font-semibold text-primary-foreground md:text-sm">
              <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
              {month}
            </span>
            <span
              className="grid flex-1 grid-cols-4 content-center gap-1.5 p-3"
              aria-hidden="true"
            >
              {CAL_DOTS.map((dot: number) => (
                <span
                  key={dot}
                  className={cn(
                    'h-2 rounded-sm',
                    dot % 5 === 0 ? 'bg-lemon/80' : 'bg-sea-soft',
                  )}
                />
              ))}
            </span>
          </div>
        );
      })}
    </div>
  );
};

const TogetherScene: React.FC<SceneCopyProps<TheaterTogetherSceneCopy>> = ({
  copy,
  animate,
}) => (
  <ChatFrame title={copy.windowTitle} subtitle={copy.windowSubtitle}>
    <div className="flex flex-col gap-4 md:flex-row md:items-center md:gap-6">
      <CalendarCard
        title={copy.calendarTitle}
        months={copy.months}
        animate={animate}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground md:text-sm">
          <StickyNote className="h-4 w-4 text-coral" aria-hidden="true" />
          {copy.notesTitle}
        </p>
        {copy.notes.map((note: string, index: number) => (
          <Bubble key={note} side="agent" animate={animate} delay={1500 + index * 360}>
            <TypeLine
              text={note}
              animate={animate}
              delay={1620 + index * 360}
              step={80}
            />
          </Bubble>
        ))}
      </div>
    </div>
  </ChatFrame>
);

const BreakScene: React.FC<SceneCopyProps<TheaterBreakSceneCopy>> = ({
  copy,
  animate,
}) => (
  <ChatFrame title={copy.windowTitle} subtitle={copy.windowSubtitle} tone="deep">
    <div>
      <div className="flex items-center justify-between gap-3 text-xs font-medium md:text-sm">
        <TypeLine
          text={copy.progressLabel}
          animate={animate}
          delay={150}
          step={70}
        />
        <span className="tnum shrink-0">{copy.progressPercent}</span>
      </div>
      <div
        className="mt-2 h-3 overflow-hidden rounded-full bg-primary-foreground/15"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={100}
        aria-label={copy.progressLabel}
      >
        <span
          className={cn(
            'block h-full w-full rounded-full bg-coral',
            animate && 'theater-progress-fill',
          )}
          style={animate ? { animationDelay: '150ms' } : undefined}
        />
      </div>
    </div>
    <div className="flex flex-wrap gap-2">
      {copy.badges.map((badge: string, index: number) => (
        <TagChip
          key={badge}
          animate={animate}
          delay={700 + index * 180}
          tone="deep"
        >
          {badge}
        </TagChip>
      ))}
    </div>
    <div className="flex flex-col gap-3">
      {copy.bubbles.map((bubble: string, index: number) => (
        <Bubble
          key={bubble}
          side="agent"
          tone="deep"
          animate={animate}
          motion="gray"
          grayed={!animate}
          delay={600 + index * 450}
        >
          {bubble}
        </Bubble>
      ))}
    </div>
    <p className="rounded-lg border border-primary-foreground/20 bg-primary-foreground/10 px-3 py-2.5 text-center text-sm font-medium leading-relaxed text-primary-foreground md:text-base">
      <TypeLine text={copy.narration} animate={animate} delay={1400} step={40} />
    </p>
  </ChatFrame>
);

const ReunionScene: React.FC<SceneCopyProps<TheaterReunionSceneCopy>> = ({
  copy,
  animate,
}) => (
  <ChatFrame title={copy.windowTitle} subtitle={copy.windowSubtitle}>
    <div className="flex">
      <TagChip
        animate={animate}
        tone="lemon"
        icon={<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
      >
        {copy.tag}
      </TagChip>
    </div>
    <Bubble side="agent" animate={animate} delay={260}>
      <TypeLine text={copy.agentBubble} animate={animate} delay={420} step={90} />
    </Bubble>
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground md:text-sm">
        <Sparkles className="h-4 w-4 text-coral" aria-hidden="true" />
        {copy.bubblesTitle}
      </p>
      {copy.bubbles.map((bubble: string, index: number) => (
        <Bubble
          key={bubble}
          side="agent"
          animate={animate}
          motion="relight"
          delay={1000 + index * 340}
        >
          {bubble}
        </Bubble>
      ))}
    </div>
  </ChatFrame>
);

const EndingScene: React.FC<SceneCopyProps<TheaterEndingSceneCopy>> = ({
  copy,
  animate,
}) => (
  <div className="flex min-w-0 flex-col items-center justify-center gap-4 rounded-xl border border-border bg-background px-5 py-10 text-center md:py-14">
    <Sparkles className="h-6 w-6 text-coral" aria-hidden="true" />
    <p className="font-display text-2xl leading-snug text-foreground md:text-4xl">
      <TypeLine text={copy.subtitle} animate={animate} delay={250} step={90} />
    </p>
    <svg viewBox="0 0 104 10" width="104" height="10" aria-hidden="true">
      <path
        d="M2 6 Q12 1 22 6 T42 6 T62 6 T82 6 T102 6"
        stroke="var(--coral)"
        strokeWidth="3.5"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
    <p className="max-w-md text-sm leading-relaxed text-muted-foreground md:text-base">
      {copy.caption}
    </p>
  </div>
);

const renderVisual = (
  scene: number,
  copy: TheaterCopy,
  animate: boolean,
): ReactNode => {
  switch (scene) {
    case 0:
      return <PersonaScene copy={copy.scene1} animate={animate} />;
    case 1:
      return <TogetherScene copy={copy.scene2} animate={animate} />;
    case 2:
      return <BreakScene copy={copy.scene3} animate={animate} />;
    case 3:
      return <ReunionScene copy={copy.scene4} animate={animate} />;
    default:
      return <EndingScene copy={copy.scene5} animate={animate} />;
  }
};

interface TheaterSceneProps {
  scene: number;
  copy: TheaterCopy;
  reduced: boolean;
  paused?: boolean;
}

const TheaterScene: React.FC<TheaterSceneProps> = ({
  scene,
  copy,
  reduced,
  paused = false,
}) => {
  const { pixel } = useMascotMode();
  const animate: boolean = !reduced;
  const mood: WhaleMood = SCENE_MOODS[scene] ?? 'welcome';
  const pixelState: DshStateId = SCENE_PIXEL_STATES[scene] ?? 'idle';
  const isBreak: boolean = scene === 2;
  const isReunion: boolean = scene === 3;

  return (
    <div
      className={cn(
        'grid min-w-0 gap-5 md:items-center md:gap-6',
        pixel
          ? 'md:grid-cols-[minmax(0,1fr)_14rem]'
          : 'md:grid-cols-[minmax(0,1fr)_10rem]',
        isBreak &&
          'theater-break-stage rounded-xl p-4 text-primary-foreground md:p-6',
      )}
    >
      <div className="order-2 min-w-0 md:order-1">
        {renderVisual(scene, copy, animate)}
      </div>
      <div className="order-1 flex justify-center md:order-2">
        <div
          className={cn(
            pixel ? 'rounded-2xl p-2 md:p-3' : 'rounded-full p-3 md:p-4',
            isBreak
              ? 'bg-primary-foreground/10 ring-1 ring-primary-foreground/25 brightness-90'
              : 'bg-sea-soft',
            animate && isReunion && 'theater-mascot-pop',
          )}
        >
          <WhaleMascot
            mood={mood}
            pixelState={pixelState}
            size={132}
            animated={animate}
            paused={paused}
            interactive={false}
            motionToggle={false}
            label={copy.whaleLabel}
          />
        </div>
      </div>
    </div>
  );
};

export default TheaterScene;
