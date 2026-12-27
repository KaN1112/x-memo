import {
  type Metric,
  type SimMode,
  type SimRule,
  type SimRules,
  type SimState,
  metrics,
  zeroCounts,
} from './model';
import { parseMode } from './modes';

const modeFactor: Record<SimMode, number> = {
  off: 0,
  slow: 0.4,
  normal: 1,
  fast: 2.5,
  buzz: 6,
  mega_viral: 1,
  random: 1,
  custom: 1,
};
const megaRanges: Record<Metric, [number, number]> = {
  views: [1_000_000, 30_000_000],
  likes: [30_000, 500_000],
  replies: [500, 20_000],
  reposts: [5_000, 100_000],
  quotes: [100, 15_000],
  bookmarks: [1_000, 100_000],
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
  parseMode(mode);
  if (mode === 'mega_viral')
    return Object.fromEntries(
      metrics.map((metric) => [
        metric,
        {
          enabled: true,
          minInterval: 1,
          maxInterval: 1,
          minTarget: megaRanges[metric][0],
          maxTarget: megaRanges[metric][1],
          duration: 3 * 86400,
          delay: 0,
        } satisfies SimRule,
      ]),
    ) as SimRules;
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
export function inferLegacyRandomMode(rules: SimRules) {
  for (const mode of ['slow', 'normal', 'fast', 'buzz'] as const)
    if (JSON.stringify(rules) === JSON.stringify(makeRules(mode))) return mode;
  return null;
}
export function upgradeLegacySimulation(sim: SimState) {
  sim.mode = parseMode(sim.mode);
  if (sim.mode === 'random') {
    const inferred = inferLegacyRandomMode(sim.rules);
    if (inferred) sim.actualMode = inferred;
    else {
      sim.mode = 'custom';
      sim.actualMode = 'custom';
      sim.customRules = sim.rules;
    }
  } else sim.actualMode = sim.mode;
  sim.source = 'legacy';
  sim.configVersion = 1;
  sim.carry = zeroCounts();
  if (sim.mode === 'custom') sim.customRules ??= sim.rules;
  if (sim.mode === 'off' || !sim.enabled) sim.status = 'off';
  else if (
    sim.status === 'stopped' &&
    metrics.every((metric) => sim.increments[metric] >= sim.targets[metric])
  )
    sim.status = 'completed';
  return sim;
}
