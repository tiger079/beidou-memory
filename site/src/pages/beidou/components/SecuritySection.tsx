import { ShieldCheck } from 'lucide-react';
import { motion, type Variants } from 'framer-motion';

import { securityClaims } from '@/data/beidou';
import type { SecurityClaim } from '@/data/beidou';
import { DURATION, EASE_OUT, useMotionTier } from '../motion';
import SectionHeading from './SectionHeading';
import SectionShell from './SectionShell';
import { Sequence, SequenceItem } from './Sequence';
import Ticker from './Ticker';
import TiltPanel from './TiltPanel';

const BOUNDARIES = [
  '面向单库万级记忆优化；十万级未实测。',
  '内网 / 私有部署取向，不宣称公网多租户。',
  '加密到哪一步要说清：传输走 TLS；静态存储依赖数据库与宿主机的磁盘加密与访问控制；应用层不做字段级加密，不宣称端到端加密。',
  '中文分词与检索优先，跨语言检索未验证。',
];

const buildDrawVariants = (reduced: boolean): Variants =>
  reduced
    ? { hidden: { opacity: 1 }, visible: { opacity: 1 } }
    : {
        hidden: { opacity: 0, pathLength: 0 },
        visible: {
          opacity: 1,
          pathLength: 1,
          transition: { duration: DURATION.reveal, ease: EASE_OUT },
        },
      };

const buildFadeVariants = (reduced: boolean): Variants =>
  reduced
    ? { hidden: { opacity: 1 }, visible: { opacity: 1 } }
    : {
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: { duration: DURATION.scene, ease: EASE_OUT },
        },
      };

function StarShield() {
  const reduced = useMotionTier() === 'reduced';
  const draw = buildDrawVariants(reduced);
  const fade = buildFadeVariants(reduced);
  return (
    <motion.svg
      aria-hidden="true"
      viewBox="0 0 48 48"
      fill="none"
      className="pointer-events-none h-12 w-12 shrink-0"
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.4 }}
      variants={{
        hidden: {},
        visible: { transition: { staggerChildren: reduced ? 0 : 0.1 } },
      }}
    >
      <motion.path
        variants={draw}
        d="M24 4 L42 10 V24 C42 34 34 42 24 46 C14 42 6 34 6 24 V10 Z"
        className="stroke-bd-border"
        strokeWidth="1"
      />
      <motion.path
        variants={draw}
        d="M14 33 L24 23 L34 33"
        className="stroke-bd-border"
        strokeWidth="1"
      />
      <motion.circle
        variants={fade}
        cx="14"
        cy="33"
        r="1.4"
        className="fill-bd-fg-muted"
      />
      <motion.circle
        variants={fade}
        cx="34"
        cy="33"
        r="1.4"
        className="fill-bd-fg-muted"
      />
      <motion.path
        variants={fade}
        d="M24 16 L25.3 21.7 L31 23 L25.3 24.3 L24 30 L22.7 24.3 L17 23 L22.7 21.7 Z"
        className="fill-bd-accent"
      />
    </motion.svg>
  );
}

function BoundaryConstellation() {
  const reduced = useMotionTier() === 'reduced';
  const draw = buildDrawVariants(reduced);
  const fade = buildFadeVariants(reduced);
  return (
    <motion.svg
      aria-hidden="true"
      viewBox="0 0 260 64"
      fill="none"
      className="mt-6 hidden h-16 w-full max-w-xs md:block"
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.4 }}
      variants={{
        hidden: {},
        visible: { transition: { staggerChildren: reduced ? 0 : 0.12 } },
      }}
    >
      <motion.polyline
        variants={draw}
        points="18,44 84,20 156,42 238,16"
        className="stroke-bd-border"
        strokeWidth="1"
      />
      <motion.circle
        variants={fade}
        cx="18"
        cy="44"
        r="2"
        className="fill-bd-fg-muted"
      />
      <motion.circle
        variants={fade}
        cx="84"
        cy="20"
        r="2.4"
        className="fill-bd-fg-muted"
      />
      <motion.circle
        variants={fade}
        cx="156"
        cy="42"
        r="2"
        className="fill-bd-fg-muted"
      />
      <motion.circle
        variants={fade}
        cx="238"
        cy="16"
        r="2.6"
        className="fill-bd-accent"
      />
    </motion.svg>
  );
}

export default function SecuritySection() {
  const reduced = useMotionTier() === 'reduced';
  const listVariants: Variants = {
    hidden: {},
    visible: { transition: { staggerChildren: reduced ? 0 : 0.07 } },
  };
  const rowVariants: Variants = reduced
    ? {
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: { duration: 0.18, ease: 'easeOut' },
        },
      }
    : {
        hidden: { opacity: 0, clipPath: 'inset(0 0 100% 0)' },
        visible: {
          opacity: 1,
          clipPath: 'inset(0 0 0 0)',
          transition: { duration: DURATION.scene, ease: EASE_OUT },
        },
      };

  return (
    <SectionShell
      id="security"
      labelledBy="beidou-security-title"
      index="11"
      name="安全"
    >
      <SectionHeading
        id="beidou-security-title"
        title="脱敏 + 隔离双保险"
        description="边界是强制执行，不是约定。三条断言都能在运行时被验证。"
      />

      <Sequence className="mt-14 border-t border-bd-border">
        {securityClaims.map((claim: SecurityClaim, index: number) => (
          <SequenceItem
            key={claim.title}
            as="article"
            className="grid gap-3 border-b border-bd-border py-6 md:grid-cols-[9rem_minmax(0,1fr)_auto] md:items-baseline md:gap-8"
          >
            <div className="flex items-baseline gap-3">
              <span
                aria-hidden="true"
                className="font-display text-xs tabular-nums text-bd-fg-muted"
              >
                {`0${index + 1}`}
              </span>
              <Ticker
                value={claim.value}
                className="whitespace-nowrap font-display text-4xl leading-none font-semibold tabular-nums text-bd-accent-soft md:text-5xl"
              />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-bd-fg md:text-lg">
                {claim.title}
              </h3>
              <p className="mt-1.5 max-w-2xl text-sm leading-6 text-bd-fg-muted">
                {claim.description}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs text-bd-accent-soft">
              <ShieldCheck size={12} aria-hidden="true" />
              {claim.tag}
            </span>
          </SequenceItem>
        ))}
      </Sequence>

      <Sequence className="mt-14 border-t border-bd-border pt-10">
        <SequenceItem className="grid gap-8 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:gap-12">
          <TiltPanel className="bd-panel-inset w-full max-w-sm self-start rounded-2xl p-5 md:p-6">
            <div className="flex items-start justify-between gap-4">
              <h3 className="text-lg font-semibold text-bd-fg md:text-xl">
                边界也要说清
              </h3>
              <StarShield />
            </div>
            <p className="mt-2 text-sm leading-6 text-bd-fg-muted">
              能验证的写进断言，没实测的写进边界——这比形容词更有用。
            </p>
            <BoundaryConstellation />
          </TiltPanel>

          <motion.ul
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.2 }}
            variants={listVariants}
            className="min-w-0 border-t border-bd-border md:border-t-0"
          >
            {BOUNDARIES.map((boundary: string, index: number) => (
              <motion.li
                key={boundary}
                variants={rowVariants}
                className="flex items-baseline gap-4 border-b border-bd-border py-3.5 md:first:border-t md:first:pt-0"
              >
                <span
                  aria-hidden="true"
                  className="w-6 shrink-0 font-display text-xs tabular-nums text-bd-fg-muted"
                >
                  {`0${index + 1}`}
                </span>
                <p className="min-w-0 text-xs leading-5 text-bd-fg-muted">
                  {boundary}
                </p>
              </motion.li>
            ))}
          </motion.ul>
        </SequenceItem>
      </Sequence>
    </SectionShell>
  );
}
