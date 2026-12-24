import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import type {
  DailyMemoryStats,
  DailyMemoryStatsDay,
} from '@shared/api.interface';

const MIN_DAYS = 1;
const MAX_DAYS = 30;
const DAY_MS = 86400000;
const SHANGHAI_ZONE = 'Asia/Shanghai';
const NETWORKS = ['world_facts', 'experiences', 'observations'] as const;
type NetworkName = (typeof NETWORKS)[number];

interface DailyStatRow {
  network: string;
  day: string;
  cnt: number | string;
}

interface NetworkTotals {
  worldFacts: number;
  experiences: number;
  observations: number;
}

@Injectable()
export class MemoryStatsService {
  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
  ) {}

  /** bankId 传 null 时为全局跨库聚合（总览页用）；传具体库时保持原单库口径 */
  async dailyStats(bankId: string | null, days: number): Promise<DailyMemoryStats> {
    if (!Number.isInteger(days) || days < MIN_DAYS || days > MAX_DAYS) {
      throw new BadRequestException(
        `days 必须是 ${MIN_DAYS}..${MAX_DAYS} 的整数`,
      );
    }
    const bankFilter = bankId ? sql`bank_id = ${bankId} AND ` : sql``;

    const raw: unknown = await this.db.execute(sql`
      SELECT
        'world_facts' AS network,
        to_char(
          date_trunc('day', _created_at AT TIME ZONE 'Asia/Shanghai'),
          'YYYY-MM-DD'
        ) AS day,
        count(*)::int AS cnt
      FROM world_facts
      WHERE ${bankFilter}_created_at >= now() - make_interval(days => ${days})
      GROUP BY 2
      UNION ALL
      SELECT
        'experiences' AS network,
        to_char(
          date_trunc('day', _created_at AT TIME ZONE 'Asia/Shanghai'),
          'YYYY-MM-DD'
        ) AS day,
        count(*)::int AS cnt
      FROM experiences
      WHERE ${bankFilter}_created_at >= now() - make_interval(days => ${days})
      GROUP BY 2
      UNION ALL
      SELECT
        'observations' AS network,
        to_char(
          date_trunc('day', _created_at AT TIME ZONE 'Asia/Shanghai'),
          'YYYY-MM-DD'
        ) AS day,
        count(*)::int AS cnt
      FROM observations
      WHERE ${bankFilter}_created_at >= now() - make_interval(days => ${days})
      GROUP BY 2
    `);

    const rows: DailyStatRow[] = this.readRows(raw);
    const counter: Map<string, number> = new Map();
    for (const row of rows) {
      if (!isNetworkName(row.network)) continue;
      counter.set(`${row.network}|${row.day}`, Number(row.cnt));
    }

    const dates: string[] = this.buildDateSeries(days);
    const total: NetworkTotals = {
      worldFacts: 0,
      experiences: 0,
      observations: 0,
    };
    const items: DailyMemoryStatsDay[] = dates.map((date: string) => {
      const worldFacts = counter.get(`world_facts|${date}`) ?? 0;
      const experiences = counter.get(`experiences|${date}`) ?? 0;
      const observations = counter.get(`observations|${date}`) ?? 0;
      total.worldFacts += worldFacts;
      total.experiences += experiences;
      total.observations += observations;
      return { date, worldFacts, experiences, observations };
    });

    return { days: items, total };
  }

  private readRows(raw: unknown): DailyStatRow[] {
    if (!Array.isArray(raw)) return [];
    const candidate: unknown = Array.isArray(raw[0])
      ? raw[raw.length - 1]
      : raw;
    return Array.isArray(candidate) ? (candidate as DailyStatRow[]) : [];
  }

  private buildDateSeries(days: number): string[] {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: SHANGHAI_ZONE,
    });
    const now = Date.now();
    const dates: string[] = [];
    for (let offset = days - 1; offset >= 0; offset -= 1) {
      dates.push(formatter.format(new Date(now - offset * DAY_MS)));
    }
    return dates;
  }
}

function isNetworkName(value: string): value is NetworkName {
  return (NETWORKS as readonly string[]).includes(value);
}
