import { cn } from '@/lib/utils';
import { useCountUp, useInViewOnce } from '../motion';

interface TickerProps {
  value: string;
  className?: string;
  duration?: number;
}

interface ParsedNumber {
  target: number;
  decimals: number;
  grouped: boolean;
}

const INTEGER_PATTERN = /^\d[\d,]*$/;
const DECIMAL_PATTERN = /^\d+\.\d+$/;

const parseNumeric = (value: string): ParsedNumber | null => {
  if (INTEGER_PATTERN.test(value)) {
    return {
      target: Number(value.replace(/,/g, '')),
      decimals: 0,
      grouped: value.includes(','),
    };
  }
  if (DECIMAL_PATTERN.test(value)) {
    const decimals = value.split('.')[1].length;
    return { target: Number(value), decimals, grouped: false };
  }
  return null;
};

const format = (parsed: ParsedNumber, current: number): string => {
  const fixed = current.toFixed(parsed.decimals);
  if (!parsed.grouped) return fixed;
  const [whole, fraction] = fixed.split('.');
  const groupedWhole = Number(whole).toLocaleString('en-US');
  return fraction ? `${groupedWhole}.${fraction}` : groupedWhole;
};

export default function Ticker({ value, className, duration = 1.4 }: TickerProps) {
  const [ref, seen] = useInViewOnce<HTMLSpanElement>(0.4);
  const parsed = parseNumeric(value);
  const current = useCountUp(parsed ? parsed.target : 0, seen && parsed !== null, duration);

  return (
    <span ref={ref} className={cn('tabular-nums', className)}>
      {parsed ? format(parsed, current) : value}
    </span>
  );
}
