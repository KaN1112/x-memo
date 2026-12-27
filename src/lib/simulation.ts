import { db } from './db';
import {
  type AppPrefs,
  type Counts,
  type Metric,
  type Post,
  type SimMode,
  type SimRule,
  type SimRules,
  type SimState,
  type Trend,
  metrics,
  now,
  zeroCounts,
} from './model';

const weight: Record<Trend, number> = {
  quiet: 0.03,
  slow: 0.3,
  average: 1,
  popular: 2.6,
  viral: 7,
  late: 1.7,
};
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
  views: [8, 28, 12, 110],
  likes: [30, 100, 1, 18],
  replies: [100, 240, 0, 4],
  reposts: [75, 180, 0, 7],
  quotes: [130, 280, 0, 3],
  bookmarks: [65, 170, 0, 9],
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
          duration: 1440,
          delay: metric === 'views' ? 3 : 15,
        } satisfies SimRule,
      ];
    }),
  ) as SimRules;
}
export function validateRules(rules: SimRules): string | null {
  for (const metric of metrics) {
    const rule = rules[metric];
    if (rule.minInterval > rule.maxInterval) return `${metric}: 最小間隔が最大間隔を超えています。`;
    if (rule.minTarget > rule.maxTarget) return `${metric}: 最小到達数が最大到達数を超えています。`;
    if (rule.duration < rule.delay) return `${metric}: 待機時間が継続時間を超えています。`;
  }
  return null;
}
export function random(seed: number): [number, number] {
  const x = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(x ^ (x >>> 15), 1 | x);
  t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, x];
}
function roll(sim: SimState) {
  const [value, seed] = random(sim.seed);
  sim.seed = seed;
  return value;
}
const trends: Trend[] = ['quiet', 'slow', 'average', 'popular', 'viral', 'late'];
export function createSimulation(mode: SimMode, time = now(), custom?: SimRules): SimState {
  const seed = Math.floor(Math.random() * 0x7fffffff);
  const effectiveMode =
    mode === 'random'
      ? (['slow', 'normal', 'fast', 'buzz'] as const)[Math.floor(Math.random() * 4)]
      : mode;
  const sim: SimState = {
    enabled: mode !== 'off',
    mode,
    status: mode === 'off' ? 'stopped' : 'running',
    startedAt: time,
    updatedAt: time,
    nextAt: {},
    increments: zeroCounts(),
    targets: zeroCounts(),
    speeds: zeroCounts(),
    trend: 'average',
    seed,
    rules: custom ?? makeRules(effectiveMode),
  };
  const chance = roll(sim);
  sim.trend =
    chance < 0.22
      ? trends[0]
      : chance < 0.42
        ? trends[1]
        : chance < 0.76
          ? trends[2]
          : chance < 0.91
            ? trends[3]
            : chance < 0.97
              ? trends[4]
              : trends[5];
  for (const metric of metrics) {
    const rule = sim.rules[metric];
    const targetRange = Math.max(0, rule.maxTarget - rule.minTarget);
    sim.targets[metric] = rule.enabled
      ? Math.max(0, Math.round((rule.minTarget + roll(sim) * targetRange) * weight[sim.trend]))
      : 0;
    sim.speeds[metric] =
      rule.minInterval + roll(sim) * Math.max(0, rule.maxInterval - rule.minInterval);
    sim.nextAt[metric] = time + (rule.delay + sim.speeds[metric] * (0.5 + roll(sim))) * 60000;
  }
  return sim;
}
function nextInterval(sim: SimState, metric: Metric, at: number): number {
  const rule = sim.rules[metric];
  const age = Math.max(0, at - sim.startedAt) / 60000;
  const progress = Math.min(1, age / Math.max(1, rule.duration));
  // A rising start, a peak, and a taper. Some cycles pause before growing again.
  const curve = progress < 0.2 ? 1.35 - progress * 2 : 0.95 + Math.pow(progress, 2) * 4;
  const lull = roll(sim) < 0.13 ? 2.2 + roll(sim) * 3 : 1;
  const late = sim.trend === 'late' && progress < 0.45 ? 4 : 1;
  return Math.max(
    1000,
    (rule.minInterval + roll(sim) * Math.max(0, rule.maxInterval - rule.minInterval)) *
      curve *
      lull *
      late *
      60000,
  );
}
export function advanceSimulation(
  post: Post,
  time: number,
  catchUp: AppPrefs['catchUp'],
  maxSteps = 1,
): Post | null {
  const sim = structuredClone(post.sim);
  if (!sim.enabled || sim.status !== 'running') return null;
  let changed = false;
  const totalSteps = catchUp === 'immediate' ? Math.min(100, maxSteps) : 1;
  for (let step = 0; step < totalSteps; step++) {
    const due = metrics.filter(
      (metric) =>
        sim.rules[metric].enabled &&
        sim.increments[metric] < sim.targets[metric] &&
        (sim.nextAt[metric] ?? Infinity) <=
          Math.min(time, sim.startedAt + sim.rules[metric].duration * 60000),
    );
    if (!due.length) break;
    due.sort((a, b) => (sim.nextAt[a] ?? 0) - (sim.nextAt[b] ?? 0));
    const metric = due[0];
    sim.increments[metric] += 1;
    sim.nextAt[metric] =
      (sim.nextAt[metric] ?? time) + nextInterval(sim, metric, sim.nextAt[metric] ?? time);
    changed = true;
  }
  if (!changed) return null;
  sim.updatedAt = time;
  return { ...post, sim };
}
export function displayedCounts(post: Post, actual: Counts): Counts {
  return Object.fromEntries(
    metrics.map((metric) => [
      metric,
      (post.base?.[metric] ?? 0) + (post.sim?.increments[metric] ?? 0) + actual[metric],
    ]),
  ) as Counts;
}
export async function runSimulationTick(prefs: AppPrefs) {
  const execute = async () => {
    const time = now();
    const running = await db.posts.where('sim.status').equals('running').primaryKeys();
    const scheduled = await db.posts.where('scheduledAt').belowOrEqual(time).primaryKeys();
    for (const key of new Set([...running, ...scheduled])) {
      await db.transaction('rw', db.posts, async () => {
        const post = await db.posts.get(key);
        if (!post || (post.scheduledAt && post.scheduledAt > time)) return;
        let scheduled = false;
        if (post.scheduledAt) {
          post.createdAt = post.scheduledAt;
          post.scheduledAt = undefined;
          scheduled = true;
        }
        const updated = advanceSimulation(
          post,
          time,
          prefs.catchUp,
          prefs.catchUp === 'immediate' ? 100 : 1,
        );
        if (updated || scheduled) await db.posts.put(updated ?? post);
        else if (
          post.sim?.status === 'running' &&
          metrics.every(
            (metric) =>
              post.sim.increments[metric] >= post.sim.targets[metric] ||
              (time > post.sim.startedAt + post.sim.rules[metric].duration * 60000 &&
                (post.sim.nextAt[metric] ?? Infinity) >
                  post.sim.startedAt + post.sim.rules[metric].duration * 60000),
          )
        )
          await db.posts.update(post.id, { 'sim.status': 'stopped' });
      });
    }
  };
  if (typeof navigator !== 'undefined' && navigator.locks)
    await navigator.locks.request('xmemo-simulation', execute);
  else await execute();
}
export function resetSimulation(post: Post): Post {
  return {
    ...post,
    sim: createSimulation(
      post.sim.mode,
      now(),
      post.sim.mode === 'custom' ? post.sim.rules : undefined,
    ),
  };
}
