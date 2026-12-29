import { type FollowerMode, type FollowerRules, type FollowerState, type Account } from './model';
import { pickRandomMode } from './modes';
import { MEGA_FOLLOWER_LIMIT } from './simulation-rules';

const presets: Record<FollowerMode, [number, number, number, number, number]> = {
  off: [0, 30, 60, 0, 0],
  slow: [0.05, 25, 90, 12, 20],
  normal: [0.14, 10, 35, 60, 120],
  fast: [0.45, 3, 10, 250, 500],
  buzz: [0.8, 2, 5, 1000, 1500],
  mega_viral: [0.95, 1, 2, MEGA_FOLLOWER_LIMIT, MEGA_FOLLOWER_LIMIT],
  random: [0.14, 10, 35, 60, 120],
  custom: [0.14, 10, 35, 60, 120],
};
export function makeFollowerRules(mode: FollowerMode): FollowerRules {
  const [acquisitionChance, minInterval, maxInterval, maxPerPost, maxPerDay] = presets[mode];
  return {
    acquisitionChance,
    minInterval,
    maxInterval,
    maxPerPost,
    maxPerDay,
    duration: 7 * 86400,
    coupling: 1,
    naturalDecrease: false,
    decreaseChance: 0.002,
  };
}
export function validateFollowerRules(rules: FollowerRules): string | null {
  if (
    !Number.isFinite(rules.acquisitionChance) ||
    rules.acquisitionChance < 0 ||
    rules.acquisitionChance > 1
  )
    return '獲得確率は0〜100%で指定してください。';
  if (
    !Number.isFinite(rules.decreaseChance) ||
    rules.decreaseChance < 0 ||
    rules.decreaseChance > 1
  )
    return '自然減少確率は0〜100%で指定してください。';
  if (!Number.isFinite(rules.coupling) || rules.coupling < 0 || rules.coupling > 5)
    return '連動強度は0〜5で指定してください。';
  for (const key of ['minInterval', 'maxInterval', 'maxPerPost', 'maxPerDay', 'duration'] as const)
    if (!Number.isSafeInteger(rules[key]) || rules[key] < 0)
      return '間隔・上限・継続時間は0以上の整数で指定してください。';
  if (rules.minInterval < 1 || rules.maxInterval < rules.minInterval)
    return '増加間隔の範囲が無効です。';
  return null;
}
export function createFollowerState(time = Date.now()): FollowerState {
  const seed = Math.floor(Math.random() * 0x7fffffff);
  const rules = makeFollowerRules('normal');
  const randomMode = pickRandomMode((seed % 1000) / 1000);
  return {
    mode: 'normal',
    linked: true,
    naturalDecrease: false,
    status: 'running',
    rules,
    effectiveMode: 'normal',
    randomMode,
    seed,
    startedAt: time,
    updatedAt: time,
    nextAt:
      time + (rules.minInterval + (seed % (rules.maxInterval - rules.minInterval + 1))) * 1000,
    increments: 0,
    manualOffset: 0,
    localFollowOffset: 0,
    earnedByPost: {},
    observedScores: {},
  };
}
export function displayedFollowerCount(account: Account, localFollows: number): number {
  const sim = account.followerSim;
  return Math.max(
    0,
    (account.followersBase ?? 0) +
      (sim?.increments ?? 0) -
      (sim?.manualOffset ?? 0) +
      localFollows -
      (sim?.localFollowOffset ?? 0),
  );
}
export function rebaseFollowerCount(
  account: Account,
  displayed: number,
  localFollows: number,
): Partial<Account> {
  if (!Number.isSafeInteger(displayed) || displayed < 0)
    throw new Error('フォロワー数が無効です。');
  const state = account.followerSim ?? createFollowerState();
  return {
    followersBase: displayed,
    followerSim: { ...state, manualOffset: state.increments, localFollowOffset: localFollows },
  };
}
