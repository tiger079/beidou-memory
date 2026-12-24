import * as echarts from 'echarts';

/**
 * ECharts 深色主题：注册名为 `ud`，与 charts-skill 约定的 `theme="ud"` 一致。
 *
 * 为什么需要它：`ud` 在本应用里未注册，ECharts 会退回默认浅色主题 ——
 * 坐标轴数字 `#6E7079`、图例 `#333`、分隔线 `#E0E6F1`，在深底上「黑底黑字」看不清。
 * 这里把文本/轴线/分隔线/tooltip 一次性按 `--bd-*` 取值收敛，所有图表 `theme="ud"` 即可。
 */
export const CHART_THEME = 'ud';

const TEXT = '#dfe7f5';
const TEXT_SOFT = '#c3cee0';
const AXIS_LABEL = '#9aa8c0';
const AXIS_LINE = '#1a2438';
const SPLIT_LINE = '#182339';
const SURFACE = '#101828';
const BORDER = '#22304a';

let registered = false;

const axisDefaults = {
  axisLine: { show: true, lineStyle: { color: AXIS_LINE } },
  axisTick: { show: true, lineStyle: { color: AXIS_LINE } },
  axisLabel: { color: AXIS_LABEL },
  splitLine: { show: true, lineStyle: { color: SPLIT_LINE } },
  nameTextStyle: { color: AXIS_LABEL },
};

export const ensureChartTheme = (): void => {
  if (registered) return;
  registered = true;
  echarts.registerTheme(CHART_THEME, {
    color: ['#e8a33d', '#4f7fb5', '#34d399', '#f0c078', '#8b7bf0'],
    backgroundColor: 'transparent',
    textStyle: { color: TEXT_SOFT },
    title: {
      textStyle: { color: TEXT },
      subtextStyle: { color: AXIS_LABEL },
    },
    legend: {
      textStyle: { color: TEXT_SOFT },
      itemWidth: 12,
      itemHeight: 8,
    },
    tooltip: {
      backgroundColor: SURFACE,
      borderColor: BORDER,
      borderWidth: 1,
      textStyle: { color: TEXT },
      axisPointer: {
        lineStyle: { color: BORDER },
        crossStyle: { color: BORDER },
      },
    },
    categoryAxis: axisDefaults,
    valueAxis: axisDefaults,
    logAxis: axisDefaults,
    timeAxis: axisDefaults,
  });
};
