import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import SectionShell from '@client/src/components/landing/SectionShell';
import Reveal from '@client/src/components/landing/Reveal';
import WhaleMascot from '@client/src/components/mascot/WhaleMascot';
import { useLanguage } from '@client/src/i18n/LanguageContext';
import { usePrefersReducedMotion } from '@client/src/hooks/usePrefersReducedMotion';
import { SECTION_IDS } from '../site';
import { skillsCopy, type SkillCopy } from '../copy/skills';

interface EtaScaleProps {
  copy: SkillCopy;
  animated: boolean;
}

const EtaScale: React.FC<EtaScaleProps> = ({ copy, animated }) => {
  return (
    <svg
      role="img"
      aria-label={copy.etaScaleLabel}
      viewBox="0 0 320 104"
      className="mt-6 w-full"
    >
      <rect
        x="28"
        y="40"
        width="264"
        height="12"
        rx="6"
        fill="var(--card)"
        stroke="var(--border)"
        strokeWidth="2"
      />
      <rect
        x="28"
        y="40"
        width="132"
        height="12"
        rx="6"
        fill="var(--primary)"
        opacity="0.35"
      />
      <line
        x1="94"
        y1="32"
        x2="94"
        y2="60"
        stroke="var(--destructive)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <line
        x1="226"
        y1="32"
        x2="226"
        y2="60"
        stroke="var(--success)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <line
        x1="160"
        y1="34"
        x2="160"
        y2="58"
        stroke="var(--primary)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <g
        style={
          animated
            ? { animation: 'float-slow 3s ease-in-out infinite' }
            : undefined
        }
      >
        <rect x="130" y="0" width="60" height="20" rx="10" fill="var(--coral)" />
        <text
          x="160"
          y="14"
          textAnchor="middle"
          fontSize="11"
          fontWeight="700"
          fill="var(--sea-deep)"
          className="tnum"
        >
          η 0.5
        </text>
        <path d="M160 20 L152 34 L168 34 Z" fill="var(--coral)" />
      </g>
      <text
        x="94"
        y="80"
        textAnchor="middle"
        fontSize="13"
        fontWeight="700"
        fill="var(--destructive)"
        className="tnum"
      >
        {copy.etaTicks.fail.value}
      </text>
      <text
        x="94"
        y="98"
        textAnchor="middle"
        fontSize="12"
        fill="var(--muted-foreground)"
      >
        {copy.etaTicks.fail.label}
      </text>
      <text
        x="160"
        y="80"
        textAnchor="middle"
        fontSize="13"
        fontWeight="700"
        fill="var(--primary)"
        className="tnum"
      >
        {copy.etaTicks.start.value}
      </text>
      <text
        x="160"
        y="98"
        textAnchor="middle"
        fontSize="12"
        fill="var(--muted-foreground)"
      >
        {copy.etaTicks.start.label}
      </text>
      <text
        x="226"
        y="80"
        textAnchor="middle"
        fontSize="13"
        fontWeight="700"
        fill="var(--success)"
        className="tnum"
      >
        {copy.etaTicks.pass.value}
      </text>
      <text
        x="226"
        y="98"
        textAnchor="middle"
        fontSize="12"
        fill="var(--muted-foreground)"
      >
        {copy.etaTicks.pass.label}
      </text>
    </svg>
  );
};

const SkillCardsSection: React.FC = () => {
  const { lang } = useLanguage();
  const t: SkillCopy = skillsCopy[lang];
  const reduced: boolean = usePrefersReducedMotion();
  const [pokeKey, setPokeKey] = useState<number>(0);

  return (
    <SectionShell
      id={SECTION_IDS.skills}
      eyebrow={t.eyebrow}
      title={t.title}
      lead={t.lead}
      tone="warm"
    >
      <div className="grid gap-6 md:gap-8 lg:grid-cols-2">
        <Reveal index={0} className="h-full">
          <div
            className="h-full overflow-hidden rounded-2xl border border-border bg-sea-soft p-6 shadow-sm transition-[box-shadow,border-color] duration-[var(--dur-fast)] hover:border-primary/40 hover:shadow-md md:p-8"
            onPointerEnter={() => setPokeKey((prev: number) => prev + 1)}
          >
            <div className="mx-auto w-full max-w-xs">
              <div className="relative -rotate-2 rounded-xl border-2 border-primary/30 bg-card p-5 shadow-sm">
                <span
                  aria-hidden="true"
                  className="absolute -top-2 left-1/2 h-4 w-14 -translate-x-1/2 rotate-2 rounded-sm bg-lemon/70"
                />
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-display text-lg leading-snug">
                      {t.cardTitle}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {t.cardSubtitle}
                    </p>
                  </div>
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sea-soft text-base font-bold text-primary">
                    η
                  </span>
                </div>
                <div className="mt-4 flex items-center justify-between gap-3 border-t border-dashed border-border pt-3 text-sm">
                  <span className="text-muted-foreground">
                    {t.cardEtaLabel}
                  </span>
                  <span className="tnum font-semibold text-primary">
                    {t.cardEtaValue}
                  </span>
                </div>
              </div>
              <div className="ml-auto mt-3 w-fit rotate-2 rounded-full border border-border bg-card px-4 py-2 text-sm shadow-sm">
                {t.cardSecond}
              </div>
            </div>
            <EtaScale copy={t} animated={!reduced} />
          </div>
        </Reveal>
        <Reveal index={1} className="flex flex-col gap-6">
          <div className="rounded-2xl border border-border bg-card p-6 shadow-sm transition-[box-shadow,border-color] duration-[var(--dur-fast)] hover:border-primary/40 hover:shadow-md md:p-8">
            <h3 className="font-display text-xl">{t.flowTitle}</h3>
            <div
              role="group"
              aria-label={t.flowOrder}
              className="mt-4 flex flex-wrap items-center gap-3"
            >
              <Badge
                variant="secondary"
                className="rounded-full px-4 py-1.5 text-sm"
              >
                {t.flowTrial}
              </Badge>
              <ArrowRight
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-muted-foreground"
              />
              <Badge
                variant="secondary"
                className="rounded-full bg-coral-soft px-4 py-1.5 text-sm text-foreground"
              >
                {t.flowRetire}
              </Badge>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground md:text-base">
              {t.flowNote}
            </p>
          </div>
          <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 shadow-sm transition-[box-shadow,border-color] duration-[var(--dur-fast)] hover:border-primary/40 hover:shadow-md sm:flex-row sm:items-start md:p-8">
            <WhaleMascot
              mood="think"
              pixelState="typing"
              size={112}
              animated={!reduced}
              label={t.mascotLabel}
              pokeKey={pokeKey}
              className="mx-auto shrink-0 sm:mx-0"
            />
            <div>
              <h3 className="font-display text-xl">{t.explainTitle}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground md:text-base">
                {t.explain}
              </p>
            </div>
          </div>
        </Reveal>
      </div>
      <Reveal delay={80}>
        <div className="mt-6 rounded-2xl border border-border bg-sea-soft p-6 shadow-sm transition-[box-shadow,border-color] duration-[var(--dur-fast)] hover:border-primary/40 hover:shadow-md md:mt-8 md:p-8">
          <h3 className="font-display text-lg leading-snug md:text-xl">
            {t.evidenceTitle}
          </h3>
          <p className="mt-3 text-base leading-relaxed text-foreground md:text-lg">
            {t.evidenceConclusion}
          </p>
        </div>
      </Reveal>
    </SectionShell>
  );
};

export default SkillCardsSection;
