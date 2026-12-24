import { motion } from 'framer-motion';
import { ExternalLink } from 'lucide-react';

import { UniversalLink } from '@/shims/toolkit';

import {
  FINAL_CTA_DESC,
  FINAL_CTA_TITLE,
  OPEN_SOURCE_REPO,
} from '@/data/beidou';

import { DURATION, EASE_OUT, useInViewOnce, useMotionTier } from '../motion';
import ApplyButton from './ApplyButton';
import SectionHeading from './SectionHeading';
import { Sequence, SequenceItem } from './Sequence';

interface BurstRay {
  d: string;
  emphasis: boolean;
}

interface ConvergeParticle {
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
  delay: number;
}

const BURST_RAYS: BurstRay[] = Array.from(
  { length: 12 },
  (_: unknown, index: number) => {
    const angle =
      (Math.PI * 2 * index) / 12 + (index % 2 === 0 ? 0 : Math.PI / 12);
    const inner = 20;
    const outer = index % 2 === 0 ? 56 : 42;
    const x1 = 60 + Math.cos(angle) * inner;
    const y1 = 60 + Math.sin(angle) * inner;
    const x2 = 60 + Math.cos(angle) * outer;
    const y2 = 60 + Math.sin(angle) * outer;
    return {
      d: `M ${x1.toFixed(2)} ${y1.toFixed(2)} L ${x2.toFixed(2)} ${y2.toFixed(2)}`,
      emphasis: index % 2 === 0,
    };
  },
);

const CONVERGE_PARTICLES: ConvergeParticle[] = Array.from(
  { length: 14 },
  (_: unknown, index: number) => {
    const angle = (Math.PI * 2 * index) / 14 + 0.2;
    const from = 52 + (index % 3) * 7;
    const to = 16 + (index % 4) * 2;
    return {
      x: 60 + Math.cos(angle) * to,
      y: 60 + Math.sin(angle) * to,
      offsetX: Math.cos(angle) * (from - to),
      offsetY: Math.sin(angle) * (from - to),
      delay: 0.05 + (index % 5) * 0.045,
    };
  },
);

function CentralStar() {
  const reduced = useMotionTier() === 'reduced';
  const [starRef, seen] = useInViewOnce<HTMLDivElement>(0.35);

  return (
    <div
      ref={starRef}
      aria-hidden="true"
      className="relative flex size-44 items-center justify-center md:size-56 lg:mx-auto"
    >
      <div className="absolute inset-10 rounded-full bg-bd-accent opacity-10 blur-[64px] md:inset-16 md:blur-[80px]" />
      <svg viewBox="0 0 120 120" fill="none" className="relative size-full">
        <g
          className="text-bd-accent-soft"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="1"
        >
          {BURST_RAYS.map((ray: BurstRay, index: number) =>
            reduced ? (
              <path
                key={`ray-${index}`}
                d={ray.d}
                opacity={ray.emphasis ? 0.5 : 0.28}
              />
            ) : (
              <motion.path
                key={`ray-${index}`}
                d={ray.d}
                initial={{ pathLength: 0, opacity: 0 }}
                animate={
                  seen
                    ? {
                        pathLength: 1,
                        opacity: ray.emphasis ? 0.55 : 0.3,
                      }
                    : { pathLength: 0, opacity: 0 }
                }
                transition={{
                  duration: DURATION.reveal,
                  delay: 0.12 + index * 0.035,
                  ease: EASE_OUT,
                }}
              />
            ),
          )}
        </g>

        {!reduced && (
          <motion.circle
            cx="60"
            cy="60"
            r="56"
            fill="none"
            stroke="currentColor"
            strokeWidth="0.8"
            className="text-bd-accent-soft"
            initial={{ pathLength: 0, opacity: 0 }}
            animate={
              seen
                ? { pathLength: 1, opacity: [0, 0.42, 0] }
                : { pathLength: 0, opacity: 0 }
            }
            transition={{ duration: 1.1, delay: 0.1, ease: EASE_OUT }}
          />
        )}

        {!reduced && (
          <g className="text-bd-accent-soft" fill="currentColor">
            {CONVERGE_PARTICLES.map(
              (particle: ConvergeParticle, index: number) => (
                <motion.circle
                  key={`particle-${index}`}
                  cx={particle.x}
                  cy={particle.y}
                  r="1.5"
                  initial={{
                    x: particle.offsetX,
                    y: particle.offsetY,
                    opacity: 0,
                  }}
                  animate={
                    seen
                      ? { x: 0, y: 0, opacity: [0, 0.9, 0] }
                      : { opacity: 0 }
                  }
                  transition={{
                    duration: 0.95,
                    delay: particle.delay,
                    ease: EASE_OUT,
                  }}
                />
              ),
            )}
          </g>
        )}

        <path
          d="M60 8 L63.2 52.4 L112 60 L63.2 67.6 L60 112 L56.8 67.6 L8 60 L56.8 52.4 Z"
          fill="currentColor"
          className="text-bd-accent-soft"
        />
        <path
          d="M60 34 L61.6 55.2 L86 60 L61.6 64.8 L60 86 L58.4 64.8 L34 60 L58.4 55.2 Z"
          fill="currentColor"
          className="text-bd-accent"
          transform="rotate(45 60 60)"
        />
        <circle
          cx="60"
          cy="60"
          r="4.5"
          fill="currentColor"
          className="text-bd-accent-soft"
        />
      </svg>
    </div>
  );
}

function ConvergingLines() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 hidden opacity-45 md:block"
    >
      <svg
        viewBox="0 0 960 420"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        className="size-full text-bd-fg-muted"
      >
        <path
          d="M-20 330 C 180 300, 320 250, 470 190"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray="2 8"
        />
        <path
          d="M980 320 C 780 300, 640 250, 490 190"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray="2 8"
        />
        <path
          d="M60 60 C 220 90, 360 140, 470 182"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray="2 8"
        />
        <circle cx="470" cy="190" r="2.5" fill="currentColor" />
        <circle cx="-20" cy="330" r="2" fill="currentColor" />
        <circle cx="980" cy="320" r="2" fill="currentColor" />
        <circle cx="60" cy="60" r="2" fill="currentColor" />
        <circle
          cx="470"
          cy="190"
          r="4"
          fill="currentColor"
          className="text-bd-accent"
        />
      </svg>
    </div>
  );
}

export default function FinalCta() {
  return (
    <section id="final-cta" className="bd-section relative">
      <div className="mx-auto max-w-7xl px-6 md:px-10">
        <div className="relative overflow-hidden">
          <ConvergingLines />

          <div className="relative lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-center lg:gap-16">
            <div>
              <SectionHeading
                id="beidou-final-title"
                title={FINAL_CTA_TITLE}
                description={FINAL_CTA_DESC}
              />

              <Sequence className="mt-10" delay={0.08} stagger={0.07}>
                <SequenceItem className="flex flex-wrap items-center gap-x-6 gap-y-4">
                  <ApplyButton label="快速开始" />
                  <UniversalLink
                    to={OPEN_SOURCE_REPO}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 text-sm text-bd-fg-muted transition-colors hover:text-bd-fg"
                  >
                    <ExternalLink size={14} />
                    GitHub 仓库
                  </UniversalLink>
                </SequenceItem>
                <SequenceItem className="mt-8 flex flex-col gap-2 border-t border-bd-border pt-5 text-xs leading-5 text-bd-fg-muted">
                  <span>
                    <span className="font-display">v1.95.0</span> · 开源 MIT ·
                    自部署 / 托管同源
                  </span>
                  <span>
                    数据截至 <span className="font-display">2026-11-28</span> ·
                    真实使用案例：防火墙日志分析专家
                  </span>
                </SequenceItem>
              </Sequence>
            </div>

            <div className="mt-12 lg:mt-0">
              <CentralStar />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
