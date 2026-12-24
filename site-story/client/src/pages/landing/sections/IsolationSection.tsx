import React from 'react';
import { Database, KeyRound, ScrollText } from 'lucide-react';
import SectionShell from '@client/src/components/landing/SectionShell';
import Reveal from '@client/src/components/landing/Reveal';
import WhaleMascot from '@client/src/components/mascot/WhaleMascot';
import { useLanguage } from '@client/src/i18n/LanguageContext';
import { usePrefersReducedMotion } from '@client/src/hooks/usePrefersReducedMotion';
import { SECTION_IDS } from '../site';
import {
  isolationCopy,
  type IsolationCopy,
  type IsolationFeature,
  type IsolationRoom,
} from '../copy/isolation';

type JarTone = 'sea' | 'coral' | 'lemon';

const JAR_FILLS: Record<JarTone, string> = {
  sea: 'var(--sea-soft)',
  coral: 'var(--coral-soft)',
  lemon: 'var(--lemon-soft)',
};

const ROOM_TONES: JarTone[] = ['sea', 'coral', 'lemon'];

const FEATURE_ICONS = [Database, KeyRound, ScrollText] as const;

interface RoomJarProps {
  tone: JarTone;
  label: string;
}

const RoomJar: React.FC<RoomJarProps> = ({ tone, label }) => {
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 120 120"
      className="h-28 w-28 shrink-0"
    >
      <path
        d="M28 44 H92 V86 A18 18 0 0 1 74 104 H46 A18 18 0 0 1 28 86 Z"
        fill={JAR_FILLS[tone]}
        stroke="var(--primary)"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <rect x="34" y="30" width="52" height="14" rx="7" fill="var(--primary)" />
      <rect
        x="40"
        y="58"
        width="40"
        height="28"
        rx="6"
        fill="var(--card)"
        stroke="var(--border)"
        strokeWidth="2.5"
      />
      <path
        d="M48 68 H72 M48 76 H64"
        fill="none"
        stroke="var(--muted-foreground)"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <circle
        cx="98"
        cy="30"
        r="8"
        fill="var(--lemon)"
        stroke="var(--coral)"
        strokeWidth="3"
      />
      <path
        d="M98 38 V60 M98 50 H106 M98 56 H104"
        fill="none"
        stroke="var(--coral)"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
};

const IsolationSection: React.FC = () => {
  const { lang } = useLanguage();
  const t: IsolationCopy = isolationCopy[lang];
  const reduced: boolean = usePrefersReducedMotion();

  return (
    <SectionShell
      id={SECTION_IDS.isolation}
      eyebrow={t.eyebrow}
      title={t.title}
      lead={t.lead}
      tone="warm"
    >
      <div className="grid gap-6 md:grid-cols-3 md:gap-8">
        {t.rooms.map((room: IsolationRoom, index: number) => (
          <Reveal key={room.name} index={index} className="h-full">
            <div className="flex h-full flex-col items-center rounded-2xl border border-border bg-card p-6 text-center shadow-sm transition-[box-shadow,border-color] duration-[var(--dur-fast)] hover:border-primary/40 hover:shadow-md md:p-8">
              <RoomJar
                tone={ROOM_TONES[index] ?? 'sea'}
                label={room.artLabel}
              />
              <h3 className="font-display mt-4 text-xl">{room.name}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {room.memory}
              </p>
              <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-sea-soft px-3 py-1 text-xs font-medium text-accent-dark">
                <KeyRound aria-hidden="true" className="h-3.5 w-3.5" />
                {t.keyTag}
              </span>
            </div>
          </Reveal>
        ))}
      </div>
      <div className="mt-6 grid gap-6 md:mt-8 md:grid-cols-3 md:gap-8">
        {t.features.map((feature: IsolationFeature, index: number) => {
          const Icon = FEATURE_ICONS[index] ?? Database;
          return (
            <Reveal key={feature.title} index={index} className="h-full">
              <div className="flex h-full items-start gap-4 rounded-2xl border border-border bg-card p-6 shadow-sm transition-[box-shadow,border-color] duration-[var(--dur-fast)] hover:border-primary/40 hover:shadow-md md:p-8">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sea-soft text-primary">
                  <Icon aria-hidden="true" className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="font-display text-base leading-snug">
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    {feature.desc}
                  </p>
                </div>
              </div>
            </Reveal>
          );
        })}
      </div>
      <Reveal>
        <div className="mt-6 flex flex-col items-center gap-4 rounded-2xl border border-border bg-sea-soft p-6 md:mt-8 md:flex-row md:gap-6 md:p-8">
          <WhaleMascot
            mood="welcome"
            pixelState="reading"
            size={120}
            animated={!reduced}
            label={t.mascotLabel}
            className="shrink-0"
          />
          <p className="text-center text-base leading-relaxed md:text-left md:text-lg">
            {t.explain}
          </p>
        </div>
      </Reveal>
    </SectionShell>
  );
};

export default IsolationSection;
