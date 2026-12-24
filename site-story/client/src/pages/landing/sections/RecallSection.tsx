import React from 'react';
import {
  CalendarDays,
  Compass,
  FileText,
  Link2,
  Network,
  Search,
  Timer,
  type LucideIcon,
} from 'lucide-react';
import SectionShell from '@client/src/components/landing/SectionShell';
import Reveal from '@client/src/components/landing/Reveal';
import WhaleMascot from '@client/src/components/mascot/WhaleMascot';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { useInView } from '@client/src/hooks/useInView';
import { usePrefersReducedMotion } from '@client/src/hooks/usePrefersReducedMotion';
import { useLanguage } from '@client/src/i18n/LanguageContext';
import { SECTION_IDS } from '../site';
import {
  recallCopy,
  type RecallLaneCopy,
  type RecallLaneId,
  type RecallSectionCopy,
} from '../copy/recall';
import './recall.css';

const CARD_CLASS =
  'rounded-2xl bg-card border border-border p-6 md:p-8 shadow-sm hover:shadow-md hover:border-primary/40 transition-[box-shadow,border-color] duration-[var(--dur-fast)]';

const LANE_ICONS: Record<RecallLaneId, LucideIcon> = {
  keyword: Search,
  'entity-graph': Network,
  timeline: CalendarDays,
  vector: Compass,
  'full-text': FileText,
  spreading: Link2,
};

interface StreamSpec {
  sourceX: number;
  sourceY: number;
  targetX: number;
  path: string;
}

const STREAMS: StreamSpec[] = [
  { sourceX: 48, sourceY: 22, targetX: 252, path: 'M48 22 C48 74 252 76 252 120' },
  { sourceX: 156, sourceY: 22, targetX: 279, path: 'M156 22 C156 74 279 76 279 120' },
  { sourceX: 264, sourceY: 22, targetX: 306, path: 'M264 22 C264 74 306 76 306 120' },
  { sourceX: 376, sourceY: 22, targetX: 334, path: 'M376 22 C376 74 334 76 334 120' },
  { sourceX: 484, sourceY: 22, targetX: 361, path: 'M484 22 C484 74 361 76 361 120' },
  { sourceX: 592, sourceY: 22, targetX: 388, path: 'M592 22 C592 74 388 76 388 120' },
];

interface FusionDiagramProps {
  label: string;
}

const FusionDiagram: React.FC<FusionDiagramProps> = ({ label }) => {
  return (
    <svg
      viewBox="0 0 640 224"
      role="img"
      aria-label={label}
      className="h-auto w-full"
    >
      <path
        d="M234 124 C236 170 270 198 320 198 C370 198 404 170 406 124 Z"
        fill="var(--coral)"
        stroke="var(--primary)"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M262 152 C266 168 280 180 298 186"
        stroke="var(--card)"
        strokeWidth="4"
        fill="none"
        strokeLinecap="round"
        opacity="0.6"
      />
      <rect x="298" y="196" width="44" height="10" rx="5" fill="var(--primary)" />
      <ellipse
        cx="320"
        cy="124"
        rx="86"
        ry="14"
        fill="var(--card)"
        stroke="var(--primary)"
        strokeWidth="3"
      />
      <ellipse cx="320" cy="126" rx="64" ry="8" fill="var(--sea-soft)" />
      {STREAMS.map((stream: StreamSpec, index: number) => (
        <g key={stream.path}>
          <circle
            cx={stream.sourceX}
            cy={stream.sourceY}
            r="7"
            fill="var(--primary)"
            className="recall-source-dot"
            style={{ animationDelay: `${index * 0.3}s` }}
          />
          <path
            d={stream.path}
            fill="none"
            stroke="var(--primary)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeOpacity="0.75"
            className="recall-flow-path"
            style={{ animationDelay: `${index * 0.25}s` }}
          />
          <circle
            cx={stream.targetX}
            cy="120"
            r="4"
            fill="var(--primary)"
            opacity="0.6"
          />
        </g>
      ))}
    </svg>
  );
};

const RecallSection: React.FC = () => {
  const { lang } = useLanguage();
  const t: RecallSectionCopy = recallCopy[lang];
  const [panelRef, panelInView] = useInView<HTMLDivElement>(0.2);
  const reducedMotion: boolean = usePrefersReducedMotion();
  const flowing: boolean = panelInView && !reducedMotion;

  return (
    <SectionShell
      id={SECTION_IDS.recall}
      eyebrow={t.eyebrow}
      title={t.title}
      lead={t.lead}
      tone="sea"
    >
      <div className="grid gap-6 md:grid-cols-2 md:gap-8 lg:grid-cols-3">
        {t.lanes.map((lane: RecallLaneCopy, index: number) => {
          const LaneIcon: LucideIcon = LANE_ICONS[lane.id];
          return (
            <Reveal key={lane.id} index={index} className="h-full">
              <article className={`${CARD_CLASS} flex h-full flex-col`}>
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sea-soft text-primary">
                    <LaneIcon size={20} aria-hidden="true" />
                  </span>
                  <h3 className="font-display text-lg md:text-xl">
                    {lane.name}
                  </h3>
                </div>
                <p className="mt-4 text-sm leading-relaxed md:text-base">
                  {lane.metaphor}
                </p>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  {t.findsLabel}
                  {lane.finds}
                </p>
                {lane.badge ? (
                  <div className="mt-auto flex pt-5">
                    <Badge
                      variant="secondary"
                      className="tnum whitespace-normal rounded-full bg-sea-soft px-3 py-1.5 text-left text-xs font-medium text-sea-deep"
                    >
                      <Timer
                        size={14}
                        aria-hidden="true"
                        className="mr-1.5 shrink-0"
                      />
                      {lane.badge}
                    </Badge>
                  </div>
                ) : null}
              </article>
            </Reveal>
          );
        })}
      </div>

      <Reveal delay={120} className="mt-8 md:mt-10">
        <div
          ref={panelRef}
          className={cn(
            'recall-fusion rounded-2xl border border-border bg-card p-6 shadow-sm md:p-8',
            flowing && 'is-flowing',
          )}
        >
          <h3 className="font-display text-center text-xl md:text-2xl">
            {t.fusionTitle}
          </h3>
          <div className="mt-5 flex flex-col items-center gap-6 md:flex-row md:gap-8">
            <div className="w-full md:flex-1">
              <FusionDiagram label={t.fusionDiagramLabel} />
            </div>
            <div className="flex w-full max-w-xs flex-col items-center gap-2 text-center md:w-52 md:shrink-0">
              <WhaleMascot
                mood="think"
                pixelState="searching"
                size={132}
                animated={!reducedMotion}
                label={t.mascotLabel}
              />
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t.mascotCaption}
              </p>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Badge
              variant="default"
              className="tnum rounded-full px-4 py-1.5 text-sm font-semibold"
            >
              {t.fusionBadge}
            </Badge>
            <Badge
              variant="secondary"
              className="rounded-full px-4 py-1.5 text-sm font-medium"
            >
              {t.rerankChip}
            </Badge>
          </div>
          <p className="mx-auto mt-4 max-w-2xl text-center text-sm leading-relaxed text-muted-foreground md:text-base">
            {t.fusionDesc}
          </p>
        </div>
      </Reveal>
    </SectionShell>
  );
};

export default RecallSection;
