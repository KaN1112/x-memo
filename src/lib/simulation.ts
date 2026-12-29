import { db } from './db';
import {
  makeRules,
  megaDuration,
  megaPhase,
  MEGA_BALANCE_VERSION,
  MEGA_FOLLOWER_MULTIPLIER,
  rebalanceMegaSimulation,
} from './simulation-rules';
import { pickRandomMode, parseMode } from './modes';
import { runFollowerTick } from './follower-simulation';
import { rebaseOverridesAfterSimulationReset } from './counts';
import { defaultAudienceTuning } from './model';
import {
  advanceAudienceSimulation,
  createAudienceSimulation,
  type AudienceOptions,
} from './audience-simulation';
export { makeRules } from './simulation-rules';
export { displayedCounts } from './counts';
import {
  type AppPrefs,
  type Metric,
  type Post,
  type SimMode,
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
export function validateRules(rules: SimRules): string | null {
  for (const metric of metrics) {
    const rule = rules[metric];
    if (
      !rule ||
      Object.values(rule).some(
        (value) => typeof value === 'number' && (!Number.isFinite(value) || value < 0),
      )
    )
      return `${metric}: 0以上の数値を入力してください。`;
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
export function createSimulation(
  mode: SimMode,
  time = now(),
  custom?: SimRules,
  audience?: AudienceOptions,
): SimState {
  if (audience && !(audience.strategy === 'hybrid' && mode === 'custom'))
    return createAudienceSimulation(mode, time, audience);
  const seed = Math.floor(Math.random() * 0x7fffffff);
  parseMode(mode);
  const effectiveMode = mode === 'random' ? pickRandomMode(Math.random()) : mode;
  const rules =
    effectiveMode === 'custom' ? (custom ?? makeRules('custom')) : makeRules(effectiveMode);
  const error = validateRules(rules);
  if (error) throw new Error(error);
  if (effectiveMode === 'mega_viral') {
    const duration = megaDuration(seed);
    for (const metric of metrics) rules[metric].duration = duration;
  }
  const sim: SimState = {
    unit: 'seconds',
    enabled: mode !== 'off',
    mode,
    actualMode: effectiveMode,
    source: 'global',
    configVersion: 1,
    megaBalanceVersion: effectiveMode === 'mega_viral' ? MEGA_BALANCE_VERSION : undefined,
    customRules: effectiveMode === 'custom' ? rules : undefined,
    carry: zeroCounts(),
    status:
      mode === 'off'
        ? 'off'
        : metrics.some((metric) => rules[metric].enabled && rules[metric].delay > 0)
          ? 'waiting'
          : 'running',
    startedAt: time,
    updatedAt: time,
    nextAt: {},
    increments: zeroCounts(),
    targets: zeroCounts(),
    speeds: zeroCounts(),
    trend: 'average',
    seed,
    rules,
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
  const megaReach =
    effectiveMode === 'mega_viral'
      ? roll(sim) * (0.35 + 0.65 * ((rules.views.duration - 900) / 2700))
      : 0;
  for (const metric of metrics) {
    const rule = sim.rules[metric];
    const targetRange = Math.max(0, rule.maxTarget - rule.minTarget);
    const target =
      effectiveMode === 'mega_viral'
        ? rule.minTarget +
          Math.pow(megaReach, metric === 'views' ? 1 : 1.2) *
            targetRange *
            (0.85 + roll(sim) * 0.15)
        : (rule.minTarget + roll(sim) * targetRange) *
          (effectiveMode === 'custom' ? 1 : weight[sim.trend]);
    sim.targets[metric] = rule.enabled ? Math.max(0, Math.round(target)) : 0;
    if (effectiveMode !== 'off' && metric === 'views' && rule.enabled && rule.maxTarget > 0)
      sim.targets.views = Math.max(1, sim.targets.views);
    if (mode === 'fast' && metric === 'views') sim.targets.views = Math.max(4, sim.targets.views);
    sim.speeds[metric] =
      effectiveMode === 'mega_viral'
        ? Math.max(
            megaRates[metric][0],
            Math.min(
              megaRates[metric][1],
              (sim.targets[metric] / (rule.duration * 0.86)) * (0.9 + 0.2 * roll(sim)),
            ),
          )
        : rule.minInterval + roll(sim) * Math.max(0, rule.maxInterval - rule.minInterval);
    sim.nextAt[metric] =
      time +
      (effectiveMode === 'mega_viral'
        ? 1000
        : (rule.delay + sim.speeds[metric] * (0.5 + roll(sim))) * 1000);
  }
  sim.followerTarget =
    effectiveMode === 'off'
      ? undefined
      : effectiveMode === 'mega_viral'
        ? Math.round(
            (100 + 4900 * Math.pow(megaReach, 1.2) * (0.85 + 0.15 * roll(sim))) *
              MEGA_FOLLOWER_MULTIPLIER,
          )
        : Math.round(sim.targets.views * 0.025 * (0.3 + roll(sim) * 0.7));
  if (mode !== 'off' && metrics.every((metric) => sim.targets[metric] === 0))
    sim.status = 'completed';
  if (audience) {
    sim.strategy = audience.strategy;
    sim.followerSnapshot = audience.followerSnapshot;
    sim.reactionRate = audience.reactionRate;
    sim.allowSerendipity = audience.allowSerendipity;
    sim.audienceTuning = audience.tuning ?? defaultAudienceTuning;
    sim.followerTarget = Math.min(
      5000,
      Math.round(
        (sim.targets.views * (sim.audienceTuning.followersMin + sim.audienceTuning.followersMax)) /
          2,
      ),
    );
  }
  return sim;
}
const megaRates: Record<Metric, [number, number]> = {
  views: [100, 2000],
  likes: [5, 100],
  replies: [0.1, 5],
  reposts: [1, 30],
  quotes: [0.1, 3],
  bookmarks: [1, 20],
};
export function reconfigureSimulation(
  previous: SimState,
  mode: SimMode,
  time = now(),
  custom?: SimRules,
  audience?: AudienceOptions,
): SimState {
  const retained =
    audience && previous.strategy === audience.strategy
      ? {
          ...audience,
          seed: previous.seed,
          popularity: previous.popularity,
          popularityMultiplier: previous.popularityMultiplier,
          tuning: previous.audienceTuning ?? audience.tuning,
        }
      : audience;
  const fresh = createSimulation(
    mode,
    time,
    mode === 'custom' ? (custom ?? previous.customRules ?? makeRules('custom')) : undefined,
    retained,
  );
  fresh.source = 'post';
  fresh.configVersion = (previous.configVersion ?? 1) + 1;
  fresh.increments = { ...previous.increments };
  for (const metric of metrics)
    fresh.targets[metric] = Math.max(fresh.targets[metric], fresh.increments[metric]);
  if (
    mode !== 'off' &&
    metrics.every((metric) => fresh.increments[metric] >= fresh.targets[metric])
  )
    fresh.status = 'completed';
  return fresh;
}
function nextInterval(sim: SimState, metric: Metric, at: number): number {
  const rule = sim.rules[metric];
  const multiplier = sim.unit === 'seconds' ? 1000 : 60000;
  const age = Math.max(0, at - sim.startedAt) / multiplier;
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
      multiplier,
  );
}
function megaPhaseSeconds(sim: SimState, metric: Metric, start: number, end: number): number {
  const durationMs = sim.rules[metric].duration * 1000;
  const from = Math.max(start, sim.startedAt);
  const to = Math.min(end, sim.startedAt + durationMs);
  if (to <= from) return 0;
  const steps = Math.min(24, Math.max(1, Math.ceil((to - from) / 60000)));
  let total = 0;
  for (let i = 0; i < steps; i++) {
    const midpoint = from + ((i + 0.5) / steps) * (to - from);
    total += megaPhase((midpoint - sim.startedAt) / durationMs, sim.seed);
  }
  return ((total / steps) * (to - from)) / 1000;
}
function completed(sim: SimState, time: number) {
  if (sim.actualMode === 'mega_viral') {
    const duration = sim.rules.views.duration * (sim.unit === 'seconds' ? 1000 : 60000);
    if (time >= sim.startedAt + duration) return true;
  }
  return metrics.every((metric) => {
    const rule = sim.rules[metric];
    return (
      !rule.enabled ||
      sim.increments[metric] >= sim.targets[metric] ||
      (time >= sim.startedAt + rule.duration * (sim.unit === 'seconds' ? 1000 : 60000) &&
        (sim.nextAt[metric] ?? Infinity) >
          sim.startedAt + rule.duration * (sim.unit === 'seconds' ? 1000 : 60000))
    );
  });
}
export function advanceSimulation(
  post: Post,
  time: number,
  catchUp: AppPrefs['catchUp'],
  maxSteps = 1,
): Post | null {
  if (post.sim.strategy && post.sim.strategy !== 'preset' && post.sim.actualMode !== 'custom')
    return advanceAudienceSimulation(post, time, catchUp);
  const sim = structuredClone(post.sim);
  const rebalanced = rebalanceMegaSimulation(sim, time);
  if (rebalanced && sim.status === 'completed') return { ...post, sim };
  if (!sim.enabled || !['running', 'waiting'].includes(sim.status)) return null;
  const multiplier = sim.unit === 'seconds' ? 1000 : 60000;
  let changed = rebalanced;
  if (sim.actualMode === 'mega_viral') {
    sim.carry ??= zeroCounts();
    for (const metric of metrics) {
      const dueAt = sim.nextAt[metric] ?? Infinity;
      const rule = sim.rules[metric];
      if (!rule.enabled || sim.increments[metric] >= sim.targets[metric] || dueAt > time) continue;
      const from = catchUp === 'immediate' ? sim.updatedAt : dueAt - 1000;
      const until = catchUp === 'immediate' ? time : dueAt;
      const amount =
        sim.speeds[metric] * megaPhaseSeconds(sim, metric, from, until) + sim.carry[metric];
      const increase = Math.min(sim.targets[metric] - sim.increments[metric], Math.floor(amount));
      sim.carry[metric] = amount - Math.floor(amount);
      if (increase > 0) {
        sim.increments[metric] += increase;
        changed = true;
      }
      sim.nextAt[metric] = (catchUp === 'immediate' ? time : dueAt) + 1000;
    }
  } else {
    const totalSteps = catchUp === 'immediate' ? Math.min(10_000, maxSteps) : 1;
    for (let step = 0; step < totalSteps; step++) {
      const due = metrics.filter(
        (metric) =>
          sim.rules[metric].enabled &&
          sim.increments[metric] < sim.targets[metric] &&
          (sim.nextAt[metric] ?? Infinity) <=
            Math.min(time, sim.startedAt + sim.rules[metric].duration * multiplier),
      );
      if (!due.length) break;
      due.sort((a, b) => (sim.nextAt[a] ?? 0) - (sim.nextAt[b] ?? 0));
      const metric = due[0];
      sim.increments[metric] += 1;
      sim.nextAt[metric] =
        (sim.nextAt[metric] ?? time) + nextInterval(sim, metric, sim.nextAt[metric] ?? time);
      changed = true;
    }
  }
  if (
    sim.status === 'waiting' &&
    metrics.some((metric) => sim.increments[metric] > post.sim.increments[metric])
  ) {
    sim.status = 'running';
    changed = true;
  }
  if (completed(sim, time) && sim.status !== 'completed') {
    sim.status = 'completed';
    changed = true;
  }
  if (!changed) return null;
  sim.updatedAt = time;
  return { ...post, sim };
}
export async function runSimulationTick(prefs: AppPrefs) {
  const execute = async () => {
    const time = now();
    const running = await db.posts.where('sim.status').anyOf('running', 'waiting').primaryKeys();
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
          prefs.catchUp === 'immediate' ? 10_000 : 1,
        );
        if (updated || scheduled) await db.posts.put(updated ?? post);
      });
    }
    await runFollowerTick(prefs, time);
  };
  if (typeof navigator !== 'undefined' && navigator.locks)
    await navigator.locks.request('xmemo-simulation', execute);
  else await execute();
}
export function resetSimulation(post: Post): Post {
  const sim = createSimulation(
    post.sim.mode,
    now(),
    post.sim.mode === 'custom' ? (post.sim.customRules ?? post.sim.rules) : undefined,
    post.sim.strategy && post.sim.strategy !== 'preset'
      ? {
          strategy: post.sim.strategy,
          followerSnapshot: post.sim.followerSnapshot ?? 0,
          reactionRate: post.sim.reactionRate ?? 1,
          allowSerendipity: post.sim.allowSerendipity ?? true,
          seed: post.sim.seed,
          popularity: post.sim.popularity,
          popularityMultiplier: post.sim.popularityMultiplier,
          tuning: post.sim.audienceTuning,
        }
      : undefined,
  );
  sim.source = 'post';
  sim.configVersion = (post.sim.configVersion ?? 1) + 1;
  return {
    ...post,
    sim,
    countOverrides: rebaseOverridesAfterSimulationReset(post),
  };
}
