import React from 'react';
import { ArrowRight, Lightbulb, MessageCircle, Sparkles } from 'lucide-react';
import { UniversalLink } from '@/shims/toolkit';
import SectionShell from '@client/src/components/landing/SectionShell';
import Reveal from '@client/src/components/landing/Reveal';
import WhaleMascot, {
  type WhaleMood,
} from '@client/src/components/mascot/WhaleMascot';
import type { DshStateId } from '@client/src/components/mascot/dsh';
import { useLanguage } from '@client/src/i18n/LanguageContext';
import { usePrefersReducedMotion } from '@client/src/hooks/usePrefersReducedMotion';
import { SECTION_IDS } from '../site';
import {
  painsCopy,
  type PainItem,
  type PainsCopy,
} from '../copy/pains';

interface PainMascotState {
  mood: WhaleMood;
  pixelState: DshStateId;
}

const PAIN_MASCOTS: PainMascotState[] = [
  { mood: 'think', pixelState: 'speaking' },
  { mood: 'surprised', pixelState: 'mood-surprised' },
  { mood: 'remember', pixelState: 'mood-sad' },
];

const PainPointsSection: React.FC = () => {
  const { lang } = useLanguage();
  const reduced: boolean = usePrefersReducedMotion();
  const t: PainsCopy = painsCopy[lang];

  return (
    <SectionShell
      id={SECTION_IDS.pains}
      eyebrow={t.eyebrow}
      title={t.title}
      lead={t.lead}
    >
      <div
        className="grid gap-6 md:grid-cols-3 md:gap-8"
        data-ai-section-type="card-list"
      >
        {t.items.map((item: PainItem, index: number) => {
          const mascot: PainMascotState =
            PAIN_MASCOTS[index] ?? PAIN_MASCOTS[2];
          return (
            <Reveal key={item.title} index={index} className="h-full">
              <article className="flex h-full flex-col gap-5 rounded-2xl border border-border bg-card p-6 shadow-sm transition-[box-shadow,border-color] duration-[var(--dur-fast)] hover:border-primary/40 hover:shadow-md md:p-8">
                <div className="flex h-52 items-center justify-center rounded-2xl bg-sea-soft px-4">
                  <WhaleMascot
                    mood={mascot.mood}
                    pixelState={mascot.pixelState}
                    size={208}
                    animated={!reduced}
                    label={t.cardMascotLabels[index] ?? t.mascotLabel}
                    className="shrink-0"
                  />
                </div>
                <h3 className="font-display text-xl leading-snug md:text-2xl">
                  {item.title}
                </h3>
                <p className="text-base leading-relaxed text-muted-foreground">
                  {item.body}
                </p>

                {item.viewpoint ? (
                  <div className="rounded-lg border-l-4 border-coral bg-coral-soft/60 px-4 py-3 md:px-5 md:py-4">
                    <div className="flex items-center gap-2">
                      <Lightbulb
                        size={16}
                        className="shrink-0 text-coral"
                        aria-hidden="true"
                      />
                      {item.viewpointLabel ? (
                        <span className="text-xs font-semibold text-coral">
                          {item.viewpointLabel}
                        </span>
                      ) : null}
                    </div>
                    <p className="font-display mt-2 text-lg leading-snug text-foreground md:text-xl">
                      {item.viewpoint}
                    </p>
                  </div>
                ) : null}

                {item.aside ? (
                  <div className="rounded-lg border-l-4 border-coral bg-coral-soft/60 px-4 py-3 md:px-5 md:py-4">
                    <p className="flex items-start gap-2 break-words text-base leading-relaxed text-foreground">
                      <MessageCircle
                        size={16}
                        className="mt-1 shrink-0 text-coral"
                        aria-hidden="true"
                      />
                      <span>{item.aside}</span>
                    </p>
                  </div>
                ) : null}

                {item.chips && item.chips.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    {item.chipsLabel ? (
                      <span className="text-xs font-medium text-muted-foreground">
                        {item.chipsLabel}
                      </span>
                    ) : null}
                    <ul className="flex flex-wrap gap-2">
                      {item.chips.map((chip: string) => (
                        <li
                          key={chip}
                          className="rounded-full border border-border bg-sea-soft px-3 py-1 text-sm font-medium text-sea-deep"
                        >
                          {chip}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {item.explain ? (
                  <p className="rounded-lg bg-sea-soft px-4 py-3 text-base leading-relaxed text-sea-deep">
                    {item.explain}
                  </p>
                ) : null}

                <p className="mt-auto flex items-start gap-2 border-t border-dashed border-border pt-4 text-base leading-relaxed text-sea-deep">
                  <Sparkles
                    size={16}
                    className="mt-1 shrink-0 text-coral"
                    aria-hidden="true"
                  />
                  <span>
                    <span className="font-semibold">{t.afterLabel}</span>
                    {item.after}
                  </span>
                </p>
                {item.verdict ? (
                  <p className="font-display border-t border-dashed border-border pt-4 text-lg leading-snug text-coral md:text-xl">
                    {item.verdict}
                  </p>
                ) : null}
              </article>
            </Reveal>
          );
        })}
      </div>

      <Reveal delay={160}>
        <div className="mt-10 rounded-2xl border border-border bg-card p-6 shadow-sm transition-[box-shadow,border-color] duration-[var(--dur-fast)] hover:border-primary/40 hover:shadow-md md:mt-14 md:p-8">
          <div className="max-w-3xl">
            <span className="inline-flex items-center gap-2 rounded-full bg-accent-light px-4 py-1.5 text-xs font-medium text-accent-dark">
              {t.event.eyebrow}
            </span>
            <h3 className="font-display mt-4 text-2xl leading-snug md:text-3xl">
              {t.event.title}
            </h3>
            <p className="mt-3 break-words text-base leading-relaxed text-foreground md:text-lg">
              {t.event.narrative}
            </p>
          </div>

          <div className="mt-6 flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-8">
            <div className="mx-auto flex w-full max-w-[260px] items-center justify-center rounded-2xl bg-sea-soft p-4 sm:mx-0 sm:w-auto sm:shrink-0">
              <WhaleMascot
                mood="remember"
                pixelState="mood-sad"
                size={128}
                animated={!reduced}
                label={t.event.illustrationLabel}
                className="shrink-0"
              />
            </div>
            <p className="font-display text-xl leading-snug text-sea-deep md:text-2xl">
              {t.event.landing}
            </p>
          </div>

          <div className="mt-6 flex flex-col gap-3 border-t border-dashed border-border pt-5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <p className="text-base leading-relaxed text-sea-deep">
              {t.event.bridge}
            </p>
            <UniversalLink
              to={`#${SECTION_IDS.selfhost}`}
              className="inline-flex items-center gap-1.5 self-start rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-sea-deep sm:self-auto"
            >
              {t.event.bridgeLink}
              <ArrowRight size={16} aria-hidden="true" />
            </UniversalLink>
          </div>
        </div>
      </Reveal>

      <Reveal delay={120}>
        <div className="mt-10 flex flex-col items-center gap-4 text-center sm:flex-row sm:gap-6 sm:text-left md:mt-14">
          <WhaleMascot
            mood="remember"
            pixelState="listening"
            size={92}
            animated={!reduced}
            label={t.mascotLabel}
            className="shrink-0"
          />
          <p className="font-display text-xl leading-snug text-sea-deep md:text-2xl">
            {t.closing}
          </p>
        </div>
      </Reveal>

      <Reveal delay={200}>
        <div className="mt-8 rounded-2xl border border-border bg-accent-light p-6 shadow-sm md:mt-10 md:p-8">
          <p className="font-display max-w-3xl text-xl leading-snug text-sea-deep md:text-2xl">
            {t.research.statement}
          </p>
        </div>
      </Reveal>
    </SectionShell>
  );
};

export default PainPointsSection;
