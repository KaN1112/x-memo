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
export const megaRanges: Record<Metric, [number, number]> = {
  views: [300_000, 5_000_000],
  likes: [5_000, 100_000],
  replies: [80, 2_400],
  reposts: [500, 15_000],
  quotes: [40, 1_600],
  bookmarks: [400, 12_000],
};
export const MEGA_FOLLOWER_LIMIT = 25_000;
export const MEGA_FOLLOWER_MULTIPLIER = 5;
export const MEGA_SECONDARY_FACTOR = 0.8;
const reducedMegaMetrics = ['replies', 'quotes', 'bookmarks'] as const;
const previousMegaRanges: Record<Metric, [number, number]> = {
  ...megaRanges,
  replies: [100, 3_000],
  quotes: [50, 2_000],
  bookmarks: [500, 15_000],
};
const oldMegaRanges: Record<Metric, [number, number]> = {
  views: [1_000_000, 30_000_000],
  likes: [30_000, 500_000],
  replies: [500, 20_000],
  reposts: [5_000, 100_000],
  quotes: [100, 15_000],
  bookmarks: [1_000, 100_000],
};
export const MEGA_BALANCE_VERSION = 3;
export function megaDuration(seed: number): number {
  const mixed = Math.imul((seed ^ 0x4a39b70d) >>> 0, 0x9e3779b1) >>> 0;
  const draw = mixed / 4294967296;
  return 900 + Math.round(2700 * draw * draw);
}
export function megaPhase(progress: number, seed: number): number {
  const p = Math.max(0, Math.min(1, progress));
  const base =
    p < 0.1
      ? 0.35 + 6.5 * p
      : p < 0.3
        ? 1 + 3.5 * (p - 0.1)
        : p < 0.5
          ? 1.7 + 0.15 * Math.sin(((p - 0.3) / 0.2) * Math.PI)
          : p < 0.8
            ? 1.7 * Math.exp((-3.1 * (p - 0.5)) / 0.3)
            : 0.076 * (1 - (p - 0.8) / 0.2);
  const secondPeak = seed % 5 === 0 ? 0.4 * Math.exp(-Math.pow((p - 0.64) / 0.035, 2)) : 0;
  return Math.max(0, base + secondPeak);
}
export function rebalanceMegaSimulation(sim: SimState, time: number): boolean {
  const audience = Boolean(sim.strategy && sim.strategy !== 'preset');
  const mega =
    sim.actualMode === 'mega_viral' ||
    (audience && sim.actualMode !== 'custom' && sim.popularity === 'mega');
  if (!mega || (sim.megaBalanceVersion ?? 0) >= MEGA_BALANCE_VERSION) return false;
  if (!audience && (sim.megaBalanceVersion ?? 0) < 2) {
    const duration = megaDuration(sim.seed);
    const nextRules = makeRules('mega_viral');
    for (const metric of metrics) {
      const [oldMin, oldMax] = oldMegaRanges[metric];
      const [newMin, newMax] = previousMegaRanges[metric];
      const oldTarget = sim.targets[metric];
      const reach = Math.max(0, Math.min(1, (oldTarget - oldMin) / (oldMax - oldMin)));
      sim.targets[metric] = Math.max(
        sim.increments[metric],
        Math.round(newMin + reach * (newMax - newMin)),
      );
      nextRules[metric].duration = duration;
      sim.nextAt[metric] = Math.max(
        sim.startedAt + 1000,
        Math.min(sim.nextAt[metric] ?? time + 1000, time + 1000),
      );
    }
    sim.rules = nextRules;
    if (sim.followerTarget !== undefined) {
      const reach = Math.max(0, Math.min(1, (sim.followerTarget - 500) / 49_500));
      sim.followerTarget = Math.round(100 + 4900 * reach);
    }
  }
  for (const metric of reducedMegaMetrics) {
    const previous = sim.targets[metric];
    const target = Math.max(sim.increments[metric], Math.round(previous * MEGA_SECONDARY_FACTOR));
    sim.targets[metric] = target;
    sim.speeds[metric] *= MEGA_SECONDARY_FACTOR;
    sim.rules[metric].minTarget = target;
    sim.rules[metric].maxTarget = target;
  }
  if (sim.followerTarget !== undefined)
    sim.followerTarget = Math.min(
      MEGA_FOLLOWER_LIMIT,
      Math.round(sim.followerTarget * MEGA_FOLLOWER_MULTIPLIER),
    );
  sim.megaBalanceVersion = MEGA_BALANCE_VERSION;
  if (
    !audience &&
    (sim.status === 'running' || sim.status === 'waiting') &&
    (time >= sim.startedAt + sim.rules.views.duration * 1000 ||
      metrics.every((metric) => sim.increments[metric] >= sim.targets[metric]))
  )
    sim.status = 'completed';
  return true;
}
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
          duration: 1800,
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
