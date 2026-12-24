/** 0-100 存储按 20 分一档映射到官方 1-5 档；两项以上中性时不注入提示词 */
const TRAIT_LEVEL_LABELS: { max: number; label: string }[] = [
  { max: 20, label: '极低' },
  { max: 40, label: '低' },
  { max: 60, label: '中性' },
  { max: 80, label: '高' },
  { max: 100, label: '极高' },
];

export const traitLevelLabel = (value: number): string =>
  TRAIT_LEVEL_LABELS.find((item: { max: number }) => value <= item.max)?.label ??
  '中性';

/** 存量任意值（旧版 0-100 连续滑杆）归到最近档位中心 */
export const snapTraitValue = (value: number): number =>
  [10, 30, 50, 70, 90].reduce((best: number, candidate: number) =>
    Math.abs(candidate - value) < Math.abs(best - value) ? candidate : best,
  50);
