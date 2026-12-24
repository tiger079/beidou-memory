import dayjs from 'dayjs';
import i18n from '@client/src/i18n';

const INVALID = '—';

type TimeInput = string | number | Date | null | undefined;

export function toLocalTime(value: TimeInput): string {
  if (value === null || value === undefined) return INVALID;
  const d: Date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? INVALID : d.toLocaleString(i18n.language);
}

export function formatDateTime(value: TimeInput): string {
  if (value === null || value === undefined) return INVALID;
  const d = dayjs(value);
  return d.isValid() ? d.format('YYYY-MM-DD HH:mm') : INVALID;
}

export function formatCompact(value: number): string {
  const locale: string = i18n.language?.startsWith('en') ? 'en' : 'zh-CN';
  return new Intl.NumberFormat(locale, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

export function formatDateTimeFull(value: TimeInput): string {
  if (value === null || value === undefined) return INVALID;
  const d = dayjs(value);
  return d.isValid() ? d.format('YYYY-MM-DD HH:mm:ss') : INVALID;
}
