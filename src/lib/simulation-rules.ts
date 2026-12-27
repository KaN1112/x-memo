import { type Metric, type SimMode, type SimRule, type SimRules, metrics } from './model';

const modeFactor: Record<SimMode, number> = {
  off: 0,
  slow: 0.4,
  normal: 1,
  fast: 2.5,
  buzz: 6,
  random: 1,
  custom: 1,
};
const baseRule: Record<Metric, [number, number, number, number]> = {
  views: [1, 5, 12, 110],
  likes: [3, 20, 1, 18],
  replies: [15, 90, 0, 4],
  reposts: [10, 60, 0, 7],
  quotes: [30, 180, 0, 3],
  bookmarks: [15, 120, 0, 9],
};
export function makeRules(mode: SimMode): SimRules {
  return Object.fromEntries(
    metrics.map((metric) => {
      const [min, max, minTarget, maxTarget] = baseRule[metric];
      const factor = Math.max(modeFactor[mode], 0.1);
      return [
        metric,
        {
          enabled: mode !== 'off',
          minInterval: Math.max(1, Math.round(min / factor)),
          maxInterval: Math.max(2, Math.round(max / factor)),
          minTarget: Math.round(minTarget * factor),
          maxTarget: Math.round(maxTarget * factor),
          duration: 86400,
          delay: 0,
        } satisfies SimRule,
      ];
    }),
  ) as SimRules;
}
