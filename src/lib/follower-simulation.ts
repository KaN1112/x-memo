import { db } from './db';
import { createFollowerState, displayedFollowerCount, makeFollowerRules } from './follower-rules';
import { MEGA_FOLLOWER_LIMIT, megaPhase } from './simulation-rules';
import { displayedCounts } from './counts';
import {
  type Account,
  type AppPrefs,
  type FollowerEvent,
  type FollowerMode,
  type FollowerState,
  type Post,
  id,
  zeroCounts,
} from './model';

export interface FollowerCandidate {
  postId: string;
  score: number;
  createdAt: number;
  trend: Post['sim']['trend'];
  mode?: Post['sim']['actualMode'];
  followerTarget?: number;
  duration?: number;
  seed?: number;
  strategy?: Post['sim']['strategy'];
  popularity?: Post['sim']['popularity'];
}

function roll(state: FollowerState): number {
  const seed = (state.seed + 0x6d2b79f5) | 0;
  let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
  state.seed = seed;
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
}

const trendWeight = { quiet: 0.18, slow: 0.55, average: 1, popular: 1.45, viral: 2, late: 1.25 };
export function engagementScore(
  post: Post,
  actual: { views?: number; likes?: number; replies?: number; reposts?: number; quotes?: number },
): number {
  const counts = displayedCounts(post, { ...zeroCounts(), ...actual });
  return (
    counts.views * 0.25 +
    counts.likes * 3 +
    counts.replies * 5 +
    counts.reposts * 6 +
    counts.quotes * 8
  );
}

export function effectiveFollowerMode(account: Account, prefs: AppPrefs): FollowerMode {
  const state = account.followerSim;
  return state?.linked ? (account.simMode ?? prefs.simMode) : (state?.mode ?? 'normal');
}

export function advanceFollowerState(
  account: Account,
  candidates: FollowerCandidate[],
  dailyGain: number,
  localFollows: number,
  time: number,
  prefs: AppPrefs,
): { account: Account; event?: FollowerEvent } | null {
  const state = structuredClone(account.followerSim ?? createFollowerState(time));
  if (state.status !== 'running' || state.nextAt > time) return null;
  let mode = effectiveFollowerMode({ ...account, followerSim: state }, prefs);
  if (mode === 'random') mode = state.randomMode;
  const rules = {
    ...(mode === 'custom'
      ? (state.customRules ?? makeFollowerRules('normal'))
      : makeFollowerRules(mode)),
    naturalDecrease: state.naturalDecrease ?? false,
  };
  state.rules = rules;
  state.effectiveMode = mode;
  const elapsed = Math.max(1, (time - state.updatedAt) / 1000);
  const weighted: { postId: string; chance: number; cap: number; mega: boolean }[] = [];
  let miss = 1;
  const currentCount = displayedFollowerCount({ ...account, followerSim: state }, localFollows);
  for (const candidate of candidates) {
    const age = Math.max(0, time - candidate.createdAt) / 1000;
    const audience = candidate.strategy && candidate.strategy !== 'preset';
    const mega = audience
      ? candidate.popularity === 'mega' || candidate.mode === 'mega_viral'
      : candidate.mode === 'mega_viral';
    const adaptiveTarget = audience
      ? (candidate.followerTarget ?? 0)
      : mega
        ? mode === 'custom'
          ? rules.maxPerPost
          : (candidate.followerTarget ?? MEGA_FOLLOWER_LIMIT)
        : Math.max(candidate.followerTarget ?? 0, Math.floor(candidate.score * 0.03));
    const cap = Math.min(
      mode === 'custom' ? rules.maxPerPost : mega ? MEGA_FOLLOWER_LIMIT : rules.maxPerPost,
      adaptiveTarget,
    );
    const duration = audience
      ? (candidate.duration ?? rules.duration)
      : mega && mode !== 'custom'
        ? (candidate.duration ?? 1800)
        : rules.duration;
    if (age >= duration || (state.earnedByPost[candidate.postId] ?? 0) >= cap) continue;
    const delta = Math.max(0, candidate.score - (state.observedScores[candidate.postId] ?? 0));
    state.observedScores[candidate.postId] = candidate.score;
    if (!candidate.score || mode === 'off') continue;
    const quality = Math.min(1.5, Math.sqrt(candidate.score / 12));
    const velocity = 0.55 + Math.min(2.5, delta / Math.max(1, elapsed / 3));
    const ageFactor =
      mega && mode !== 'custom'
        ? megaPhase(age / Math.max(1, duration), candidate.seed ?? state.seed)
        : Math.max(0.08, 1 - age / Math.max(1, duration));
    const audienceFactor = 1 / (1 + Math.log10(currentCount + 1) / 8);
    const chance = Math.min(
      mega ? 0.99 : 0.95,
      rules.acquisitionChance *
        rules.coupling *
        quality *
        velocity *
        ageFactor *
        audienceFactor *
        trendWeight[candidate.trend] *
        (mega ? 3 : 1),
    );
    if (chance > 0) {
      weighted.push({ postId: candidate.postId, chance, cap, mega });
      miss *= 1 - chance;
    }
  }
  let event: FollowerEvent | undefined;
  const dayLimit =
    weighted.some((item) => item.mega) && mode !== 'custom'
      ? Math.max(rules.maxPerDay, MEGA_FOLLOWER_LIMIT)
      : rules.maxPerDay;
  if (mode !== 'off' && dailyGain < dayLimit && weighted.length && roll(state) < 1 - miss) {
    const sum = weighted.reduce((total, item) => total + item.chance, 0);
    let pick = roll(state) * sum;
    const selected =
      weighted.find((item) => (pick -= item.chance) <= 0) ?? weighted[weighted.length - 1];
    const gain = Math.min(
      selected.mega ? 1 + Math.floor(roll(state) * (mode === 'custom' ? 5 : 25)) : 1,
      selected.cap - (state.earnedByPost[selected.postId] ?? 0),
      dayLimit - dailyGain,
    );
    state.increments += gain;
    state.earnedByPost[selected.postId] = (state.earnedByPost[selected.postId] ?? 0) + gain;
    event = {
      id: id(),
      accountId: account.id,
      postId: selected.postId,
      delta: gain,
      createdAt: time,
    };
  } else if (
    mode !== 'off' &&
    rules.naturalDecrease &&
    currentCount > 0 &&
    roll(state) < rules.decreaseChance
  ) {
    state.increments -= 1;
    event = { id: id(), accountId: account.id, delta: -1, createdAt: time };
  }
  const interval =
    rules.minInterval + roll(state) * Math.max(0, rules.maxInterval - rules.minInterval);
  state.nextAt =
    (prefs.catchUp === 'foreground' || (!weighted.length && !rules.naturalDecrease)
      ? time
      : Math.min(time, state.nextAt)) +
    Math.max(
      1,
      weighted.some((item) => item.mega) && mode !== 'custom' ? Math.min(interval, 1) : interval,
    ) *
      1000;
  state.updatedAt = time;
  return { account: { ...account, followerSim: state }, event };
}

export async function runFollowerTick(prefs: AppPrefs, time = Date.now()) {
  const due = (await db.accounts.toArray()).filter(
    (account) => account.followerSim?.status === 'running' && account.followerSim.nextAt <= time,
  );
  for (const candidateAccount of due) {
    await db.transaction(
      'rw',
      [db.accounts, db.posts, db.likes, db.reposts, db.follows, db.followerEvents],
      async () => {
        const account = await db.accounts.get(candidateAccount.id);
        if (
          !account?.followerSim ||
          account.followerSim.status !== 'running' ||
          account.followerSim.nextAt > time
        )
          return;
        const selectedMode = effectiveFollowerMode(account, prefs);
        const mode = selectedMode === 'random' ? account.followerSim.randomMode : selectedMode;
        const rules =
          mode === 'custom'
            ? (account.followerSim.customRules ?? makeFollowerRules('normal'))
            : makeFollowerRules(mode);
        const earliest = time - Math.max(rules.duration, 3600) * 1000;
        const posts =
          mode === 'off'
            ? []
            : await db.posts
                .where('accountId')
                .equals(account.id)
                .filter((post) => {
                  const audienceActive =
                    Boolean(post.sim?.strategy) &&
                    post.sim.strategy !== 'preset' &&
                    ['running', 'waiting'].includes(post.sim.status) &&
                    (post.sim.elapsedMs ?? time - post.createdAt) <
                      post.sim.rules.views.duration * 1000;
                  return (
                    (post.createdAt >= earliest || audienceActive) &&
                    post.createdAt <= time &&
                    (post.createdAt >= time - rules.duration * 1000 ||
                      audienceActive ||
                      (post.sim?.actualMode === 'mega_viral' &&
                        time - post.createdAt < post.sim.rules.views.duration * 1000)) &&
                    !post.archived &&
                    (!post.scheduledAt || post.scheduledAt <= time)
                  );
                })
                .toArray();
        const ids = posts.map((post) => post.id);
        const [likes, reposts, replies, quotes, follows] = await Promise.all([
          ids.length ? db.likes.where('postId').anyOf(ids).toArray() : [],
          ids.length ? db.reposts.where('postId').anyOf(ids).toArray() : [],
          ids.length ? db.posts.where('replyToId').anyOf(ids).toArray() : [],
          ids.length ? db.posts.where('quoteId').anyOf(ids).toArray() : [],
          db.follows.where('followingId').equals(account.id).count(),
        ]);
        const countFor = (
          rows: { postId?: string; replyToId?: string; quoteId?: string }[],
          postId: string,
        ) => rows.filter((row) => (row.postId ?? row.replyToId ?? row.quoteId) === postId).length;
        const candidates = posts.map((post) => ({
          postId: post.id,
          createdAt:
            post.sim?.strategy && post.sim.strategy !== 'preset'
              ? time - (post.sim.elapsedMs ?? time - post.createdAt)
              : post.createdAt,
          trend: post.sim?.trend ?? 'average',
          mode: post.sim?.actualMode,
          followerTarget: post.sim?.followerTarget,
          duration: post.sim?.rules.views.duration,
          seed: post.sim?.seed,
          strategy: post.sim?.strategy,
          popularity: post.sim?.popularity,
          score: engagementScore(post, {
            likes: countFor(likes, post.id),
            reposts: countFor(reposts, post.id),
            replies: countFor(replies, post.id),
            quotes: countFor(quotes, post.id),
          }),
        }));
        const dayStart = new Date(time);
        dayStart.setHours(0, 0, 0, 0);
        const dailyGain = (
          await db.followerEvents
            .where('[accountId+createdAt]')
            .between([account.id, dayStart.getTime()], [account.id, time], true, true)
            .toArray()
        )
          .filter((event) => event.delta > 0)
          .reduce((sum, event) => sum + event.delta, 0);
        let current = account;
        const events: FollowerEvent[] = [];
        let gained = 0;
        for (let step = 0; step < (prefs.catchUp === 'immediate' ? 100 : 1); step++) {
          const result = advanceFollowerState(
            current,
            candidates,
            dailyGain + gained,
            follows,
            time,
            prefs,
          );
          if (!result) break;
          current = result.account;
          if (result.event) {
            events.push(result.event);
            if (result.event.delta > 0) gained += result.event.delta;
          }
          if (current.followerSim!.nextAt > time) break;
        }
        await db.accounts.put(current);
        if (events.length) await db.followerEvents.bulkAdd(events);
      },
    );
  }
}
