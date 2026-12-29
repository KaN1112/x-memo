import { pickRandomMode } from './modes';
import {
  MEGA_BALANCE_VERSION,
  MEGA_FOLLOWER_LIMIT,
  MEGA_FOLLOWER_MULTIPLIER,
  MEGA_SECONDARY_FACTOR,
} from './simulation-rules';
import {
  type AppPrefs,
  type AudienceTuning,
  type Counts,
  type EngagementStrategy,
  type Metric,
  type Popularity,
  type Post,
  type SimMode,
  type SimRule,
  type SimRules,
  type SimState,
  metrics,
  defaultAudienceTuning,
  zeroCounts,
} from './model';

export interface AudienceOptions {
  strategy: Exclude<EngagementStrategy, 'preset'>;
  followerSnapshot: number;
  reactionRate: number;
  allowSerendipity: boolean;
  seed?: number;
  popularity?: Popularity;
  popularityMultiplier?: number;
  tuning?: AudienceTuning;
}
export function validateAudienceTuning(tuning: AudienceTuning): string | null {
  for (const [name, maximum] of [
    ['reach', 10],
    ['likes', 1],
    ['reposts', 1],
    ['replies', 1],
    ['quotes', 1],
    ['bookmarks', 1],
    ['followers', 0.1],
  ] as const) {
    const low = tuning[`${name}Min`];
    const high = tuning[`${name}Max`];
    if (!Number.isFinite(low) || !Number.isFinite(high) || low < 0 || high > maximum || low > high)
      return `${name}: 設定範囲が無効です。`;
  }
  return null;
}

const popularityRange: Record<Popularity, [number, number, number, number]> = {
  quiet: [0.05, 0.3, 180, 900],
  normal: [0.5, 1.5, 600, 1800],
  popular: [1.5, 4, 900, 2700],
  buzz: [4, 15, 1200, 3600],
  mega: [15, 50, 900, 3600],
};
const caps: Counts = {
  views: 5_000_000,
  likes: 100_000,
  replies: 3_000,
  reposts: 15_000,
  quotes: 2_000,
  bookmarks: 15_000,
};
const hybridFactor: Record<SimMode, number> = {
  off: 0,
  slow: 0.55,
  normal: 1,
  fast: 1.7,
  buzz: 3.5,
  mega_viral: 6,
  random: 1,
  custom: 1,
};
function sample(seed: number): [number, number] {
  const next = (seed + 0x6d2b79f5) | 0;
  let value = Math.imul(next ^ (next >>> 15), 1 | next);
  value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
  return [((value ^ (value >>> 14)) >>> 0) / 4294967296, next];
}
function popularityFromDraw(draw: number, allowSerendipity: boolean): Popularity {
  if (draw < 0.2) return 'quiet';
  if (draw < 0.75) return 'normal';
  if (!allowSerendipity || draw < 0.95) return 'popular';
  if (draw < 0.995) return 'buzz';
  return 'mega';
}
function bounded(value: number, maximum: number): number {
  return Math.max(0, Math.min(maximum, Math.round(value)));
}
export function estimateAudienceViews(
  followers: number,
  reactionRate = 1,
  tuning: AudienceTuning = defaultAudienceTuning,
): [number, number] {
  const safe = Math.max(0, followers);
  return [
    bounded(Math.max(2, safe * tuning.reachMin) * reactionRate, caps.views),
    bounded(Math.max(12, safe * tuning.reachMax) * reactionRate, caps.views),
  ];
}
export function createAudienceSimulation(
  mode: SimMode,
  time: number,
  options: AudienceOptions,
): SimState {
  const seed = options.seed ?? Math.floor(Math.random() * 0x7fffffff);
  const tuning = options.tuning ?? defaultAudienceTuning;
  const error = validateAudienceTuning(tuning);
  if (error) throw new Error(error);
  let cursor = seed;
  const roll = () => {
    const [value, next] = sample(cursor);
    cursor = next;
    return value;
  };
  const selectedMode = options.strategy === 'followers' && mode !== 'off' ? 'normal' : mode;
  const actualMode = selectedMode === 'random' ? pickRandomMode(roll()) : selectedMode;
  const popularity = options.popularity ?? popularityFromDraw(roll(), options.allowSerendipity);
  const mega = popularity === 'mega' || actualMode === 'mega_viral';
  const [low, high, minDuration, maxDuration] = popularityRange[popularity];
  const popularityMultiplier = options.popularityMultiplier ?? low + roll() * (high - low);
  const followerSnapshot = Math.max(0, Math.floor(options.followerSnapshot));
  const reactionRate = Math.min(5, Math.max(0.1, options.reactionRate));
  const duration = Math.round(minDuration + roll() * (maxDuration - minDuration));
  const correction = options.strategy === 'hybrid' ? hybridFactor[actualMode] : 1;
  const reachRatio = tuning.reachMin + roll() * (tuning.reachMax - tuning.reachMin);
  const views = bounded(
    Math.max(2, followerSnapshot * reachRatio) * popularityMultiplier * reactionRate * correction,
    caps.views,
  );
  const quality = tuning.likesMin + roll() * (tuning.likesMax - tuning.likesMin);
  const likeRate = Math.max(
    tuning.likesMin,
    Math.min(tuning.likesMax, quality * (0.7 + roll() * 0.6)),
  );
  const likes = bounded(views * likeRate, caps.likes);
  const targets: Counts = {
    views,
    likes,
    reposts: bounded(
      likes * (tuning.repostsMin + roll() * (tuning.repostsMax - tuning.repostsMin)),
      caps.reposts,
    ),
    replies: bounded(
      likes *
        (tuning.repliesMin + roll() * (tuning.repliesMax - tuning.repliesMin)) *
        (mega ? MEGA_SECONDARY_FACTOR : 1),
      caps.replies,
    ),
    quotes: bounded(
      likes *
        (tuning.quotesMin + roll() * (tuning.quotesMax - tuning.quotesMin)) *
        (mega ? MEGA_SECONDARY_FACTOR : 1),
      caps.quotes,
    ),
    bookmarks: bounded(
      likes *
        (tuning.bookmarksMin + roll() * (tuning.bookmarksMax - tuning.bookmarksMin)) *
        (mega ? MEGA_SECONDARY_FACTOR : 1),
      caps.bookmarks,
    ),
  };
  if (mode === 'off') for (const metric of metrics) targets[metric] = 0;
  const rules = Object.fromEntries(
    metrics.map((metric): [Metric, SimRule] => {
      const interval = Math.max(1, Math.ceil(duration / Math.max(1, targets[metric])));
      return [
        metric,
        {
          enabled: targets[metric] > 0,
          minInterval: interval,
          maxInterval: Math.max(interval, interval * 3),
          minTarget: targets[metric],
          maxTarget: targets[metric],
          duration,
          delay: 0,
        },
      ];
    }),
  ) as SimRules;
  const speeds = Object.fromEntries(
    metrics.map((metric) => [metric, targets[metric] / duration]),
  ) as Counts;
  const tickMs = followerSnapshot < 100 && popularity !== 'mega' ? 5000 : 1000;
  return {
    unit: 'seconds',
    enabled: mode !== 'off',
    strategy: options.strategy,
    megaBalanceVersion: mega ? MEGA_BALANCE_VERSION : undefined,
    followerSnapshot,
    reactionRate,
    popularity,
    popularityMultiplier,
    allowSerendipity: options.allowSerendipity,
    audienceTuning: tuning,
    elapsedMs: 0,
    mode: selectedMode,
    actualMode,
    source: 'global',
    configVersion: 1,
    status:
      mode === 'off'
        ? 'off'
        : metrics.every((metric) => !targets[metric])
          ? 'completed'
          : 'running',
    startedAt: time,
    updatedAt: time,
    nextAt: Object.fromEntries(metrics.map((metric) => [metric, time + tickMs])),
    increments: zeroCounts(),
    targets,
    speeds,
    trend: (
      {
        quiet: 'quiet',
        normal: 'average',
        popular: 'popular',
        buzz: 'viral',
        mega: 'viral',
      } as const
    )[popularity],
    seed,
    rules,
    followerTarget:
      mode === 'off'
        ? 0
        : bounded(
            views *
              (tuning.followersMin + roll() * (tuning.followersMax - tuning.followersMin)) *
              (mega ? MEGA_FOLLOWER_MULTIPLIER : 1),
            mega ? MEGA_FOLLOWER_LIMIT : 5000,
          ),
  };
}

// The five segments deliberately sum to less than 1: expiry never forces a target jump.
function accumulatedGrowth(progress: number): number {
  const boundaries = [0, 0.1, 0.3, 0.5, 0.8, 1];
  const shares = [0.03, 0.18, 0.31, 0.23, 0.07];
  let total = 0;
  for (let index = 0; index < shares.length; index++) {
    const part = Math.min(
      1,
      Math.max(0, (progress - boundaries[index]) / (boundaries[index + 1] - boundaries[index])),
    );
    total += shares[index] * part;
  }
  return total;
}

export function advanceAudienceSimulation(
  post: Post,
  time: number,
  catchUp: AppPrefs['catchUp'],
): Post | null {
  const sim = structuredClone(post.sim);
  if (!sim.enabled || !['running', 'waiting'].includes(sim.status)) return null;
  const due = sim.nextAt.views ?? sim.startedAt;
  if (due > time) return null;
  const tickMs = (sim.followerSnapshot ?? 0) < 100 && sim.popularity !== 'mega' ? 5000 : 1000;
  const gap = Math.max(0, time - sim.updatedAt);
  const elapsed =
    catchUp === 'immediate'
      ? Math.max(0, time - sim.startedAt)
      : (sim.elapsedMs ?? 0) + Math.min(gap, tickMs * (catchUp === 'gradual' ? 30 : 1));
  const durationMs = sim.rules.views.duration * 1000;
  const growth = accumulatedGrowth(Math.min(1, elapsed / Math.max(1, durationMs)));
  for (const [index, metric] of metrics.entries()) {
    const target = sim.targets[metric];
    if (!sim.rules[metric].enabled || sim.increments[metric] >= target) continue;
    const [variation] = sample(sim.seed + index * 104729);
    const expected = Math.floor(target * Math.pow(growth, 0.85 + variation * 0.3));
    const perTick = Math.max(
      1,
      Math.ceil((target / sim.rules[metric].duration) * (tickMs / 1000) * 5),
    );
    const increase = Math.min(
      target - sim.increments[metric],
      catchUp === 'immediate'
        ? Math.max(0, expected - sim.increments[metric])
        : Math.max(0, Math.min(perTick, expected - sim.increments[metric])),
    );
    sim.increments[metric] += increase;
  }
  sim.elapsedMs = elapsed;
  sim.updatedAt = time;
  for (const metric of metrics) sim.nextAt[metric] = time + tickMs;
  if (
    elapsed >= durationMs ||
    metrics.every((metric) => sim.increments[metric] >= sim.targets[metric])
  )
    sim.status = 'completed';
  else sim.status = 'running';
  return { ...post, sim };
}
