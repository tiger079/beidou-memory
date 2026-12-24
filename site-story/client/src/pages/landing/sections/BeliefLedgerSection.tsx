import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import SectionShell from '@client/src/components/landing/SectionShell';
import Reveal from '@client/src/components/landing/Reveal';
import WhaleMascot from '@client/src/components/mascot/WhaleMascot';
import { useLanguage } from '@client/src/i18n/LanguageContext';
import { usePrefersReducedMotion } from '@client/src/hooks/usePrefersReducedMotion';
import { SECTION_IDS } from '../site';
import { ledgerCopy, type LedgerCopy, type LedgerStep } from '../copy/ledger';

interface LedgerArtProps {
  copy: LedgerCopy;
}

interface LedgerRow {
  label: string;
  text: string;
  y: number;
}

const LedgerArt: React.FC<LedgerArtProps> = ({ copy }) => {
  const rows: LedgerRow[] = [
    { label: copy.lastWeekLabel, text: copy.lastWeekText, y: 58 },
    { label: copy.thisWeekLabel, text: copy.thisWeekText, y: 112 },
  ];
  const chipWidth: number = Math.round(
    Math.max(78, copy.verdictChip.length * 7.4 + 28),
  );
  const chipCenter: number = 54 + chipWidth / 2;

  return (
    <svg
      role="img"
      aria-label={copy.ledgerLabel}
      viewBox="0 0 340 250"
      className="w-full"
    >
      <rect
        x="20"
        y="12"
        width="300"
        height="226"
        rx="18"
        fill="var(--card)"
        stroke="var(--border)"
        strokeWidth="3"
      />
      {[56, 92, 128, 164, 200].map((y: number) => (
        <circle
          key={y}
          cx="36"
          cy={y}
          r="5"
          fill="var(--card)"
          stroke="var(--primary)"
          strokeWidth="3"
          opacity="0.6"
        />
      ))}
      <rect
        x="54"
        y="24"
        width={chipWidth}
        height="26"
        rx="13"
        fill="var(--coral-soft)"
        stroke="var(--coral)"
        strokeWidth="2"
      />
      <text
        x={chipCenter}
        y="41"
        textAnchor="middle"
        fontSize="12"
        fontWeight="700"
        fill="var(--foreground)"
        fontFamily="var(--font-sans)"
      >
        {copy.verdictChip}
      </text>
      <path
        d={`M${chipCenter} 50 L${chipCenter} 58`}
        stroke="var(--coral)"
        strokeWidth="2"
        strokeDasharray="4 4"
        fill="none"
        strokeLinecap="round"
      />
      {rows.map((row: LedgerRow) => (
        <g key={row.label}>
          <rect
            x="54"
            y={row.y}
            width="240"
            height="46"
            rx="12"
            fill="var(--sea-soft)"
            stroke="var(--border)"
            strokeWidth="2"
          />
          <text
            x="68"
            y={row.y + 19}
            fontSize="11.5"
            fill="var(--muted-foreground)"
            fontFamily="var(--font-sans)"
          >
            {row.label}
          </text>
          <text
            x="68"
            y={row.y + 38}
            fontSize="17"
            fontWeight="700"
            fill="var(--foreground)"
            fontFamily="var(--font-sans)"
          >
            {row.text}
          </text>
          <circle
            cx="272"
            cy={row.y + 23}
            r="9"
            fill="var(--card)"
            stroke="var(--primary)"
            strokeWidth="2.5"
          />
          <path
            d={`M${268} ${row.y + 23} l3 3 l5 -5`}
            fill="none"
            stroke="var(--primary)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      ))}
      <rect
        x="54"
        y="170"
        width="240"
        height="58"
        rx="12"
        fill="var(--coral-soft)"
        stroke="var(--coral)"
        strokeWidth="2"
        strokeDasharray="7 5"
      />
      <text
        x="68"
        y="190"
        fontSize="11.5"
        fill="var(--muted-foreground)"
        fontFamily="var(--font-sans)"
      >
        {copy.appendLabel}
      </text>
      <text
        x="68"
        y="213"
        fontSize="14"
        fontWeight="700"
        fill="var(--foreground)"
        fontFamily="var(--font-sans)"
      >
        {copy.appendText}
      </text>
    </svg>
  );
};

const BeliefLedgerSection: React.FC = () => {
  const { lang } = useLanguage();
  const t: LedgerCopy = ledgerCopy[lang];
  const reduced: boolean = usePrefersReducedMotion();

  return (
    <SectionShell
      id={SECTION_IDS.ledger}
      eyebrow={t.eyebrow}
      title={t.title}
      lead={t.lead}
      tone="sea"
    >
      <div className="flex flex-col gap-2 md:flex-row md:items-stretch md:gap-4">
        {t.steps.map((step: LedgerStep, index: number) => (
          <React.Fragment key={step.number}>
            <Reveal index={index} className="md:flex-1">
              <div className="h-full rounded-2xl border border-border bg-card p-6 shadow-sm transition-[box-shadow,border-color] duration-[var(--dur-fast)] hover:border-primary/40 hover:shadow-md">
                <span className="tnum inline-flex h-8 w-8 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                  {step.number}
                </span>
                <h3 className="font-display mt-3 text-lg leading-snug">
                  {step.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {step.desc}
                </p>
              </div>
            </Reveal>
            {index < t.steps.length - 1 ? (
              <ArrowRight
                aria-hidden="true"
                className="mx-auto h-4 w-4 shrink-0 rotate-90 self-center text-muted-foreground md:mx-0 md:rotate-0"
              />
            ) : null}
          </React.Fragment>
        ))}
      </div>
      <div className="mt-6 grid gap-6 md:mt-8 md:gap-8 lg:grid-cols-2">
        <Reveal className="h-full">
          <div className="flex h-full flex-col rounded-2xl border border-border bg-card p-6 shadow-sm transition-[box-shadow,border-color] duration-[var(--dur-fast)] hover:border-primary/40 hover:shadow-md md:p-8">
            <LedgerArt copy={t} />
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              {t.keptNote}
            </p>
            <div className="mt-6">
              <p className="text-sm font-semibold md:text-base">
                {t.traceLabel}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {t.traceChips.map((chip: string) => (
                  <Badge
                    key={chip}
                    variant="secondary"
                    className="rounded-full px-3.5 py-1.5 text-sm"
                  >
                    {chip}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
        </Reveal>
        <Reveal delay={120} className="h-full">
          <div className="flex h-full flex-col justify-center gap-4 rounded-2xl border border-border bg-card p-6 shadow-sm transition-[box-shadow,border-color] duration-[var(--dur-fast)] hover:border-primary/40 hover:shadow-md md:p-8">
            <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
              <WhaleMascot
                mood="think"
                pixelState="writing"
                size={108}
                animated={!reduced}
                label={t.mascotLabel}
                className="shrink-0"
              />
              <div>
                <h3 className="font-display text-xl leading-snug">
                  {t.exampleTitle}
                </h3>
                <p className="mt-2 text-base leading-relaxed text-muted-foreground">
                  {t.example}
                </p>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
      <Reveal delay={80}>
        <div className="mt-6 rounded-2xl border border-border bg-card p-6 shadow-sm transition-[box-shadow,border-color] duration-[var(--dur-fast)] hover:border-primary/40 hover:shadow-md md:mt-8 md:p-8">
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

export default BeliefLedgerSection;
