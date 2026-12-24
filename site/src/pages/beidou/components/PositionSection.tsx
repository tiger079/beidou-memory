import { motion, type Variants } from 'framer-motion';
import { Database } from 'lucide-react';
import { useRef, useState, type PointerEvent, type ReactNode } from 'react';

import {
  POSITION_FOOT,
  positionBanks,
  positionCards,
  type BeidouBank,
  type BeidouPositionCard,
} from '@/data/beidou';
import { cn } from '@/lib/utils';
import { DURATION, EASE_OUT, useInViewOnce, useMotionTier } from '../motion';
import SectionHeading from './SectionHeading';
import SectionShell from './SectionShell';
import { Sequence, SequenceItem } from './Sequence';
import Ticker from './Ticker';
import TiltPanel from './TiltPanel';

const STRIP_LEADING_ZERO = /^0+(?=\d)/;

const stripLeadingZero = (value: string): string =>
  value.replace(STRIP_LEADING_ZERO, '');

interface HairlineProps {
  className?: string;
  delay?: number;
}

function Hairline({ className, delay = 0 }: HairlineProps) {
  const reduced = useMotionTier() === 'reduced';
  return (
    <motion.div
      aria-hidden="true"
      initial={reduced ? { opacity: 0 } : { scaleX: 0, opacity: 0 }}
      whileInView={reduced ? { opacity: 1 } : { scaleX: 1, opacity: 1 }}
      viewport={{ once: true, amount: 0 }}
      transition={
        reduced
          ? { duration: 0.18, ease: 'easeOut' }
          : { duration: DURATION.reveal, delay, ease: EASE_OUT }
      }
      className={cn('h-px origin-left bg-bd-border', className)}
    />
  );
}

type SweepTag = 'div' | 'li' | 'article';

interface SweepRowProps {
  as?: SweepTag;
  className?: string;
  children: ReactNode;
}

function SweepRow({ as = 'div', className, children }: SweepRowProps) {
  const reduced = useMotionTier() === 'reduced';
  const glowRef = useRef<HTMLSpanElement>(null);

  const variants: Variants = reduced
    ? {
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: { duration: 0.18, ease: 'easeOut' },
        },
      }
    : {
        hidden: { opacity: 0, clipPath: 'inset(0px 0px 100% 0px)' },
        visible: {
          opacity: 1,
          clipPath: 'inset(-8px -8px 0px -8px)',
          transition: { duration: DURATION.reveal, ease: EASE_OUT },
        },
      };

  const handlePointerMove = (event: PointerEvent<HTMLElement>): void => {
    if (reduced) return;
    const glow = glowRef.current;
    if (!glow) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    glow.style.backgroundImage = `radial-gradient(220px circle at ${x.toFixed(0)}px ${y.toFixed(0)}px, var(--bd-veil-16), transparent 72%)`;
    glow.style.opacity = '1';
  };

  const handlePointerLeave = (): void => {
    const glow = glowRef.current;
    if (glow) glow.style.opacity = '0';
  };

  const content = (
    <>
      {children}
      <span
        ref={glowRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300"
      />
    </>
  );

  const rowClassName = cn('relative', className);

  if (as === 'li') {
    return (
      <motion.li
        variants={variants}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className={rowClassName}
      >
        {content}
      </motion.li>
    );
  }

  if (as === 'article') {
    return (
      <motion.article
        variants={variants}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className={rowClassName}
      >
        {content}
      </motion.article>
    );
  }

  return (
    <motion.div
      variants={variants}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={rowClassName}
    >
      {content}
    </motion.div>
  );
}

export default function PositionSection() {
  const reduced = useMotionTier() === 'reduced';
  const [panelRef, panelSeen] = useInViewOnce<HTMLDivElement>(0.2);
  const [activeLane, setActiveLane] = useState<number | null>(null);

  return (
    <SectionShell
      id="position"
      labelledBy="beidou-position-title"
      index="03"
      name="定位"
    >
      <SectionHeading
        id="beidou-position-title"
        title="一智能体一库"
        description="开源 MIT · 企业级多智能体记忆层。按记忆库隔离：可检索、可演化、可审计；适合不能出网的自部署场景。"
      />

      <Sequence
        className="mt-14 grid gap-10 md:grid-cols-2 md:gap-0 md:divide-x md:divide-bd-border"
        stagger={0.08}
      >
        {positionCards.map((card: BeidouPositionCard) => (
          <SequenceItem
            key={card.index}
            as="article"
            variant="rise"
            className="md:px-8 md:first:pl-0 md:last:pr-0"
          >
            <div className="flex items-baseline gap-4">
              <span className="font-display text-3xl leading-none tabular-nums text-bd-fg-muted md:text-4xl">
                0<Ticker value={stripLeadingZero(card.index)} />
              </span>
              <h3 className="text-xl font-semibold text-bd-fg md:text-2xl">
                {card.title}
              </h3>
            </div>
            <Sequence className="mt-6" stagger={0.06}>
              <ul>
                {card.bullets.map((bullet: string) => (
                  <SweepRow
                    key={bullet}
                    as="li"
                    className="border-t border-bd-border py-3 text-sm leading-7 text-bd-fg-muted last:border-b md:text-base md:leading-8"
                  >
                    {bullet}
                  </SweepRow>
                ))}
              </ul>
            </Sequence>
          </SequenceItem>
        ))}
      </Sequence>

      <Sequence className="mt-14" stagger={0.06}>
        <SequenceItem variant="fade">
          <TiltPanel className="bd-panel rounded-2xl">
            <div ref={panelRef}>
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 md:px-6">
                <div className="flex items-center gap-2.5 text-sm text-bd-fg">
                  <Database
                    size={16}
                    className="text-bd-accent"
                    strokeWidth={1.6}
                  />
                  库级隔离
                </div>
                <span className="font-display text-sm tabular-nums text-bd-accent-soft">
                  1:1
                </span>
              </div>

              {positionBanks.map((item: BeidouBank, index: number) => {
                const active = activeLane === index;
                return (
                  <div key={item.bank}>
                    <Hairline delay={0.08 + index * 0.1} />
                    <div
                      onPointerEnter={() => setActiveLane(index)}
                      onPointerLeave={() => setActiveLane(null)}
                      className={cn(
                        'grid items-center gap-3 px-5 py-5 transition-colors md:grid-cols-[minmax(0,0.85fr)_minmax(3rem,1fr)_minmax(0,1.1fr)] md:gap-6 md:px-6',
                        active && 'bg-bd-veil-04',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 md:justify-start">
                        <span className="flex items-center gap-2 text-xs leading-5 text-bd-fg-muted">
                          <span className="size-1.5 rounded-full bg-bd-accent" />
                          {item.agent}
                        </span>
                        <span className="font-display text-xs tabular-nums text-bd-fg-muted">
                          0<Ticker value={String(index + 1)} />
                        </span>
                      </div>

                      <div
                        aria-hidden="true"
                        className="relative h-6 min-w-10"
                      >
                        <svg
                          viewBox="0 0 100 24"
                          preserveAspectRatio="none"
                          className="h-full w-full"
                        >
                          <motion.path
                            d="M0 12 L100 12"
                            fill="none"
                            strokeWidth="1"
                            strokeLinecap="round"
                            vectorEffect="non-scaling-stroke"
                            className={cn(
                              'transition-colors',
                              active ? 'stroke-bd-accent' : 'stroke-bd-border',
                            )}
                            initial={
                              reduced
                                ? { opacity: 0 }
                                : { pathLength: 0, opacity: 0 }
                            }
                            animate={
                              panelSeen
                                ? reduced
                                  ? { opacity: 1 }
                                  : { pathLength: 1, opacity: 1 }
                                : reduced
                                  ? { opacity: 0 }
                                  : { pathLength: 0, opacity: 0 }
                            }
                            transition={
                              reduced
                                ? { duration: 0.18, ease: 'easeOut' }
                                : {
                                    duration: DURATION.reveal,
                                    delay: 0.15 + index * 0.12,
                                    ease: EASE_OUT,
                                  }
                            }
                          />
                        </svg>
                        {reduced ? (
                          <span className="absolute right-0 top-1/2 size-1.5 -translate-y-1/2 rounded-full bg-bd-accent" />
                        ) : (
                          <motion.span
                            className="absolute top-1/2 size-1.5 -translate-y-1/2 rounded-full bg-bd-accent"
                            initial={{ left: '0%', opacity: 0 }}
                            animate={
                              panelSeen
                                ? {
                                    left: ['0%', '100%'],
                                    opacity: [0, 1, 1, 0],
                                  }
                                : { left: '0%', opacity: 0 }
                            }
                            transition={{
                              duration: 1.7,
                              delay: 0.9 + index * 0.15,
                              ease: EASE_OUT,
                              repeat: 2,
                              repeatDelay: 0.6,
                            }}
                          />
                        )}
                      </div>

                      <div>
                        <div className="text-base text-bd-fg">
                          {item.bank}
                        </div>
                        <div className="mt-3 flex items-center gap-2 text-xs leading-5 text-bd-fg-muted md:mt-2">
                          <span>独立凭证</span>
                          <span
                            aria-hidden="true"
                            className="h-3 w-px bg-bd-border"
                          />
                          <span>独立审计</span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </TiltPanel>
        </SequenceItem>

        <SequenceItem variant="fade" className="mt-8">
          <p className="text-center text-xs leading-6 text-bd-fg-muted md:text-sm">
            {POSITION_FOOT}
          </p>
        </SequenceItem>
      </Sequence>
    </SectionShell>
  );
}
