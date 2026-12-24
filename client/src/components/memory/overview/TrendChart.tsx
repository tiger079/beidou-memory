import ReactECharts from 'echarts-for-react';
import { useTranslation } from 'react-i18next';
import type { EChartsOption } from 'echarts';
import type { DailyMemoryStats } from '@shared/api.interface';
import { ensureChartTheme } from '@client/src/components/memory/chart-theme';

ensureChartTheme();

interface TrendChartProps {
  stats: DailyMemoryStats;
  /** 图表标题（如「近 14 天新增趋势」） */
  title: string;
  /** 角标说明（如「跨库聚合」） */
  caption?: string;
}

const SERIES_COLORS = {
  worldFacts: '#e8a33d',
  experiences: '#7e8ba6',
  observations: '#4f7fb5',
} as const;

const TrendChart = ({ stats, title, caption }: TrendChartProps) => {
  const { t } = useTranslation('common');
  const dates: string[] = stats.days.map((day) => day.date.slice(5));

  const option: EChartsOption = {
    tooltip: { trigger: 'axis' },
    legend: { type: 'scroll', bottom: 10 },
    grid: { left: '3%', right: '4%', bottom: '24%', containLabel: true },
    xAxis: { type: 'category', boundaryGap: false, data: dates },
    yAxis: { type: 'value' },
    series: [
      {
        name: t('network.worldFact'),
        type: 'line',
        smooth: true,
        data: stats.days.map((day) => day.worldFacts),
        itemStyle: { color: SERIES_COLORS.worldFacts },
      },
      {
        name: t('network.experience'),
        type: 'line',
        smooth: true,
        data: stats.days.map((day) => day.experiences),
        itemStyle: { color: SERIES_COLORS.experiences },
      },
      {
        name: t('network.observation'),
        type: 'line',
        smooth: true,
        data: stats.days.map((day) => day.observations),
        itemStyle: { color: SERIES_COLORS.observations },
      },
    ],
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">{title}</h2>
        {caption && (
          <span className="font-mono text-[11px] text-muted-foreground">{caption}</span>
        )}
      </div>
      <ReactECharts option={option} theme="ud" className="h-[300px] w-full" />
    </div>
  );
};

export default TrendChart;
