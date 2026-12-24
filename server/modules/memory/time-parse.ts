import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import isoWeek from 'dayjs/plugin/isoWeek';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(isoWeek);
dayjs.extend(customParseFormat);

export interface TimeRange {
  from: Date;
  to: Date;
}

const TZ = 'Asia/Shanghai';

export function parseTimeRange(query: string): TimeRange | null {
  const now = dayjs().tz(TZ);

  const recent = query.match(/近(\d{1,3})天/);
  if (recent) {
    const days = Number(recent[1]);
    if (days >= 1 && days <= 999) {
      const from = now.subtract(days - 1, 'day').startOf('day');
      const to = now.add(1, 'day').startOf('day');
      return { from: from.toDate(), to: to.toDate() };
    }
  }

  const recentWeeks = query.match(/近(\d{1,2})(?:周|个星期)/);
  if (recentWeeks) {
    const weeks = Number(recentWeeks[1]);
    if (weeks >= 1 && weeks <= 99) {
      const to = now.add(1, 'day').startOf('day');
      const from = to.subtract(weeks, 'week');
      return { from: from.toDate(), to: to.toDate() };
    }
  }

  const recentMonths = query.match(/近(\d{1,2})个月/);
  if (recentMonths) {
    const months = Number(recentMonths[1]);
    if (months >= 1 && months <= 36) {
      const to = now.add(1, 'day').startOf('day');
      const from = to.subtract(months, 'month');
      return { from: from.toDate(), to: to.toDate() };
    }
  }

  const recentHours = query.match(/近(\d{1,3})小时/);
  if (recentHours) {
    const hours = Number(recentHours[1]);
    if (hours >= 1 && hours <= 720) {
      const to = now.add(1, 'hour').startOf('hour');
      const from = to.subtract(hours, 'hour');
      return { from: from.toDate(), to: to.toDate() };
    }
  }

  const quarterMatch = query.match(/(上|本)季度/);
  if (quarterMatch) {
    return quarterRange(now, quarterMatch[1] === '上');
  }

  const cnDate = query.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
  if (cnDate) {
    const start = dayjs.tz(
      `${cnDate[1]}-${pad2(cnDate[2])}-${pad2(cnDate[3])}`,
      'YYYY-MM-DD',
      TZ,
    );
    if (start.isValid()) return dayRange(start);
  }

  const cnDateNoYear = query.match(/(\d{1,2})月(\d{1,2})日/);
  if (cnDateNoYear) {
    const start = dayjs.tz(
      `${now.year()}-${pad2(cnDateNoYear[1])}-${pad2(cnDateNoYear[2])}`,
      'YYYY-MM-DD',
      TZ,
    );
    if (start.isValid()) return dayRange(start);
  }

  const cnMonth = query.match(/(\d{4})年(\d{1,2})月/);
  if (cnMonth) {
    const range = monthRange(Number(cnMonth[1]), Number(cnMonth[2]));
    if (range) return range;
  }

  const isoDate = query.match(/\d{4}-\d{2}-\d{2}/);
  if (isoDate) {
    const start = dayjs.tz(isoDate[0], 'YYYY-MM-DD', TZ);
    if (start.isValid()) {
      return { from: start.toDate(), to: start.add(1, 'day').toDate() };
    }
  }

  const isoMonth = query.match(/\d{4}-\d{2}(?!\d)/);
  if (isoMonth) {
    const parts = isoMonth[0].split('-');
    const range = monthRange(Number(parts[0]), Number(parts[1]));
    if (range) return range;
  }

  if (query.includes('今天')) return dayRange(now);
  if (query.includes('昨天')) return dayRange(now.subtract(1, 'day'));
  if (query.includes('前天')) return dayRange(now.subtract(2, 'day'));
  if (query.includes('本周')) return spanRange(now.startOf('isoWeek'), 1, 'week');
  if (query.includes('上周')) {
    return spanRange(now.startOf('isoWeek').subtract(1, 'week'), 1, 'week');
  }
  if (query.includes('本月')) return spanRange(now.startOf('month'), 1, 'month');
  if (query.includes('上月')) {
    return spanRange(now.startOf('month').subtract(1, 'month'), 1, 'month');
  }
  if (query.includes('今年')) return spanRange(now.startOf('year'), 1, 'year');
  if (query.includes('去年')) {
    return spanRange(now.startOf('year').subtract(1, 'year'), 1, 'year');
  }

  return null;
}

function pad2(value: string): string {
  return value.padStart(2, '0');
}

function dayRange(day: dayjs.Dayjs): TimeRange {
  const start = day.startOf('day');
  return { from: start.toDate(), to: start.add(1, 'day').toDate() };
}

function spanRange(
  start: dayjs.Dayjs,
  amount: number,
  unit: dayjs.ManipulateType,
): TimeRange {
  return { from: start.toDate(), to: start.add(amount, unit).toDate() };
}

function monthRange(year: number, month: number): TimeRange | null {
  if (month < 1 || month > 12) return null;
  const start = dayjs.tz(
    `${year}-${String(month).padStart(2, '0')}-01`,
    'YYYY-MM-DD',
    TZ,
  );
  if (!start.isValid()) return null;
  return { from: start.toDate(), to: start.add(1, 'month').toDate() };
}

function quarterRange(now: dayjs.Dayjs, previous: boolean): TimeRange {
  const currentQuarter = Math.floor(now.month() / 3);
  const target = previous ? currentQuarter - 1 : currentQuarter;
  const year = target < 0 ? now.year() - 1 : now.year();
  const quarter = ((target % 4) + 4) % 4;
  const start = dayjs.tz(`${year}-${pad2(String(quarter * 3 + 1))}-01`, 'YYYY-MM-DD', TZ);
  return { from: start.toDate(), to: start.add(3, 'month').toDate() };
}
