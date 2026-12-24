import { motion } from 'framer-motion';
import type { ReactNode } from 'react';

import { DURATION, EASE_OUT, useMotionTier } from '../motion';

interface RevealProps {
  children: ReactNode;
  className?: string;
  delay?: number;
  y?: number;
}

export default function Reveal({
  children,
  className,
  delay = 0,
  y = 18,
}: RevealProps) {
  const reduced = useMotionTier() === 'reduced';

  return (
    <motion.div
      initial={reduced ? { opacity: 0 } : { opacity: 0, y }}
      whileInView={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={
        reduced
          ? { duration: 0.18, ease: 'easeOut' }
          : { duration: DURATION.scene, delay, ease: EASE_OUT }
      }
      className={className}
    >
      {children}
    </motion.div>
  );
}
