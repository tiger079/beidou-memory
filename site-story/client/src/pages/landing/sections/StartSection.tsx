import React from 'react';
import { Github } from 'lucide-react';
import { UniversalLink } from '@/shims/toolkit';
import { Button } from '@/components/ui/button';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import SectionShell from '@client/src/components/landing/SectionShell';
import Reveal from '@client/src/components/landing/Reveal';
import WhaleMascot from '@client/src/components/mascot/WhaleMascot';
import { usePrefersReducedMotion } from '@client/src/hooks/usePrefersReducedMotion';
import { useLanguage } from '@client/src/i18n/LanguageContext';
import { REPO_URL, SECTION_IDS } from '../site';
import { startCopy } from '../copy/start';
import type {
  StartCopy,
  StartFaqItem,
  StartStep,
  StartStepIcon,
} from '../copy/start';

interface StepIconProps {
  icon: StartStepIcon;
}

const StepIcon: React.FC<StepIconProps> = ({ icon }) => {
  if (icon === 'home') {
    return (
      <svg
        viewBox="0 0 56 56"
        width="56"
        height="56"
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d="M28 8 L48 24 L44 24 L44 45 Q44 48 41 48 L15 48 Q12 48 12 45 L12 24 L8 24 Z"
          fill="var(--sea-soft)"
          stroke="var(--sea-deep)"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <rect
          x="23"
          y="32"
          width="10"
          height="16"
          rx="3"
          fill="var(--coral)"
          stroke="var(--sea-deep)"
          strokeWidth="2.5"
        />
        <circle cx="30" cy="41" r="1.5" fill="var(--card)" />
        <path
          d="M38 14 C40 10 45 10 47 12"
          stroke="var(--lemon)"
          strokeWidth="3.5"
          fill="none"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (icon === 'plug') {
    return (
      <svg
        viewBox="0 0 56 56"
        width="56"
        height="56"
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d="M22 6 L22 18"
          stroke="var(--sea-deep)"
          strokeWidth="3.5"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M34 6 L34 18"
          stroke="var(--sea-deep)"
          strokeWidth="3.5"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M16 18 L40 18 Q42 18 42 21 L42 28 Q42 38 28 38 Q14 38 14 28 L14 21 Q14 18 16 18 Z"
          fill="var(--sea-soft)"
          stroke="var(--sea-deep)"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <circle cx="21" cy="27" r="2.2" fill="var(--coral)" />
        <circle cx="28" cy="27" r="2.2" fill="var(--lemon)" />
        <circle cx="35" cy="27" r="2.2" fill="var(--coral)" />
        <path
          d="M28 38 C28 46 26 48 20 49"
          stroke="var(--sea-deep)"
          strokeWidth="3"
          fill="none"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 56 56"
      width="56"
      height="56"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M16 8 L40 8 Q46 8 46 14 L46 30 Q46 36 40 36 L30 36 L20 46 L22 36 L16 36 Q10 36 10 30 L10 14 Q10 8 16 8 Z"
        fill="var(--sea-soft)"
        stroke="var(--sea-deep)"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <circle cx="19" cy="22" r="2.8" fill="var(--sea-deep)" />
      <circle cx="28" cy="22" r="2.8" fill="var(--coral)" />
      <circle cx="37" cy="22" r="2.8" fill="var(--sea-deep)" />
    </svg>
  );
};

const StartSection: React.FC = () => {
  const { lang } = useLanguage();
  const reduced: boolean = usePrefersReducedMotion();
  const t: StartCopy = startCopy[lang];

  return (
    <SectionShell
      id={SECTION_IDS.start}
      eyebrow={t.eyebrow}
      title={t.title}
      lead={t.lead}
    >
      <div>
        <Reveal>
          <h3 className="font-display text-2xl md:text-3xl">{t.stepsTitle}</h3>
        </Reveal>
        <ol className="mt-6 grid gap-6 md:grid-cols-3 md:gap-8">
          {t.steps.map((step: StartStep, index: number) => (
            <li key={step.title} className="h-full min-w-0">
              <Reveal index={index} className="h-full">
                <div className="flex h-full flex-col rounded-2xl border border-border bg-card p-6 shadow-sm transition-[box-shadow,border-color] duration-[var(--dur-fast)] hover:border-primary hover:shadow-md md:p-8">
                  <div className="flex items-start justify-between gap-3">
                    <span className="tnum inline-flex h-10 w-10 items-center justify-center rounded-full bg-coral text-base font-semibold text-sea-deep">
                      {index + 1}
                    </span>
                    <StepIcon icon={step.icon} />
                  </div>
                  <h4 className="font-display mt-4 text-xl md:text-2xl">
                    {step.title}
                  </h4>
                  <p className="mt-2 text-base leading-relaxed text-muted-foreground">
                    {step.body}
                  </p>
                </div>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>

      <div className="mt-14 md:mt-20">
        <Reveal>
          <h3 className="font-display text-2xl md:text-3xl">{t.faqTitle}</h3>
        </Reveal>
        <Reveal delay={120}>
          <Accordion
            type="single"
            collapsible
            className="mt-6 rounded-2xl border border-border bg-card px-5 shadow-sm md:px-8"
          >
            {t.faq.map((item: StartFaqItem) => (
              <AccordionItem
                key={item.id}
                value={item.id}
                className="border-border"
              >
                <AccordionTrigger className="font-display py-5 text-base text-foreground hover:text-primary data-[state=open]:text-primary md:text-lg">
                  {item.question}
                </AccordionTrigger>
                <AccordionContent className="pb-5 text-base leading-relaxed text-muted-foreground">
                  {item.answer}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </Reveal>
      </div>

      <Reveal delay={160}>
        <div className="mt-12 flex flex-col items-center gap-3 rounded-2xl border border-border bg-sea-soft p-8 text-center md:mt-16 md:p-10">
          <WhaleMascot
            mood="happy"
            pixelState="waving"
            size={112}
            animated={!reduced}
            label={t.mascotLabel}
            className="shrink-0"
          />
          <p className="font-display text-xl md:text-2xl">{t.repoCtaTitle}</p>
          <p className="max-w-xl text-base leading-relaxed text-muted-foreground">
            {t.repoCtaLead}
          </p>
          <Button
            size="lg"
            asChild
            className="mt-2 rounded-full border-transparent bg-coral text-base font-semibold text-sea-deep"
          >
            <UniversalLink to={REPO_URL} target="_blank" rel="noreferrer">
              <Github aria-hidden="true" />
              {t.repoCta}
            </UniversalLink>
          </Button>
        </div>
      </Reveal>
    </SectionShell>
  );
};

export default StartSection;
