import React from 'react';
import { ArrowRight } from 'lucide-react';
import { UniversalLink } from '@/shims/toolkit';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import SectionShell from '@client/src/components/landing/SectionShell';
import Reveal from '@client/src/components/landing/Reveal';
import WhaleMascot from '@client/src/components/mascot/WhaleMascot';
import { useInView } from '@client/src/hooks/useInView';
import { usePrefersReducedMotion } from '@client/src/hooks/usePrefersReducedMotion';
import { useLanguage } from '@client/src/i18n/LanguageContext';
import { SECTION_IDS } from '../site';
import { PERSONA_TAG_LINE, personaCopy, type PersonaCopy } from '../copy/persona';
import './persona.css';

const PersonaSection: React.FC = () => {
  const { lang } = useLanguage();
  const t: PersonaCopy = personaCopy[lang];
  const reduced: boolean = usePrefersReducedMotion();
  const [chipsRef, chipsInView] = useInView<HTMLDivElement>(0.25);
  const chipsLoaded: boolean = reduced || chipsInView;

  return (
    <SectionShell
      id={SECTION_IDS.persona}
      eyebrow={t.eyebrow}
      title={t.title}
      lead={t.lead}
      tone="warm"
      className="pt-8 md:pt-12"
    >
      <Reveal>
        <div className="rounded-2xl bg-sea-deep p-6 text-background shadow-md md:p-8">
          <p className="text-xs font-medium tracking-wide text-background/70">
            {t.codeLabel}
          </p>
          <code className="tnum mt-3 block break-words text-sm leading-relaxed text-background md:text-base">
            {PERSONA_TAG_LINE}
          </code>
          <p className="mt-4 text-sm leading-relaxed text-background/80">
            {t.codeNote}
          </p>
        </div>
      </Reveal>

      <Reveal>
        <div className="mt-2 rounded-2xl border border-border bg-sea-soft p-6 shadow-sm transition-[box-shadow,border-color] duration-[var(--dur-fast)] hover:border-primary/40 hover:shadow-md md:p-8">
          <div className="flex flex-col-reverse gap-6 md:flex-row md:items-center md:gap-8">
            <div className="w-full md:flex-1">
              <h3 className="font-display text-lg leading-snug md:text-xl">
                {t.chipsTitle}
              </h3>
              <div
                ref={chipsRef}
                className={cn(
                  'persona-chips mt-4 flex flex-wrap gap-2.5',
                  chipsLoaded && 'is-loaded',
                )}
              >
                {t.chips.map((chip: string, index: number) => (
                  <span
                    key={chip}
                    className="persona-chip inline-flex max-w-full break-words rounded-full bg-accent-light px-4 py-1.5 text-sm font-medium text-accent-dark"
                    style={
                      reduced
                        ? undefined
                        : { animationDelay: `${index * 110}ms` }
                    }
                  >
                    {chip}
                  </span>
                ))}
              </div>
              <p className="mt-5 text-sm leading-relaxed text-muted-foreground">
                {t.chipsNote}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-center gap-3 text-center md:w-64">
              <div className={reduced ? undefined : 'persona-float'}>
                <WhaleMascot
                  mood="welcome"
                  pixelState="speaking"
                  size={160}
                  animated={!reduced}
                  label={t.cardMascotLabel}
                />
              </div>
              <Badge
                variant="default"
                className="rounded-full px-3.5 py-1.5 text-sm"
              >
                {t.cardBadge}
              </Badge>
              <div>
                <h3 className="font-display text-lg leading-snug md:text-xl">
                  {t.cardTitle}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {t.cardDesc}
                </p>
              </div>
            </div>
          </div>
        </div>
      </Reveal>

      <Reveal delay={80}>
        <div className="mt-6 rounded-2xl bg-sea-deep p-6 text-background shadow-md md:mt-8 md:p-8">
          <p className="font-display text-2xl leading-snug md:text-4xl">
            {t.twistHeadline}
          </p>
          <div className="mt-4 space-y-2 text-base leading-relaxed text-background/85 md:text-lg">
            {t.twistLines.map((line: string) => (
              <p key={line}>{line}</p>
            ))}
          </div>
          <div className="mt-6 rounded-lg border-l-4 border-coral bg-background/10 p-4 md:p-5">
            <p className="text-base leading-relaxed text-background md:text-lg">
              {t.viewText}
            </p>
            <p className="mt-2 text-xs text-background/65">{t.oocNote}</p>
            <p className="mt-3 text-sm leading-relaxed text-background/80">
              {t.fillNote}
            </p>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <p className="font-display text-lg leading-snug md:text-xl">
              {t.bridge}
            </p>
            <Button
              variant="ghost"
              asChild
              className="rounded-full border-transparent bg-background text-sea-deep hover:bg-background/90"
            >
              <UniversalLink to={`#${SECTION_IDS.memory}`}>
                {t.bridgeLink}
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </UniversalLink>
            </Button>
          </div>
        </div>
      </Reveal>
    </SectionShell>
  );
};

export default PersonaSection;
