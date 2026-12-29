import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createAudienceSimulation, estimateAudienceViews } from './audience-simulation';
import {
  advanceSimulation,
  createSimulation,
  reconfigureSimulation,
  runSimulationTick,
} from './simulation';
import { createAccount, createPost } from './actions';
import { exportBackup, importBackup } from './backup';
import { db } from './db';
import { advanceFollowerState } from './follower-simulation';
import { createFollowerState } from './follower-rules';
import { defaultAudienceTuning, defaultPrefs, type Post, zeroCounts } from './model';
import { makeRules } from './simulation-rules';

const audience = (followers: number, seed = 1234) => ({
  strategy: 'followers' as const,
  followerSnapshot: followers,
  reactionRate: 1,
  allowSerendipity: true,
  popularity: 'normal' as const,
  popularityMultiplier: 1,
  seed,
});
const asPost = (sim: Post['sim']): Post => ({
  id: 'post',
  accountId: 'account',
  body: 'test',
  createdAt: sim.startedAt,
  updatedAt: sim.startedAt,
  mediaIds: [],
  base: zeroCounts(),
  sim,
});

describe('follower based engagement', () => {
  it('uses a continuous follower range, including zero and large accounts', () => {
    const counts = [0, 35, 1000, 95_424, 1_000_000];
    const sims = counts.map((count) => createAudienceSimulation('normal', 1000, audience(count)));
    expect(sims.map((sim) => sim.followerSnapshot)).toEqual(counts);
    expect(sims[0].targets.views).toBeGreaterThan(0);
    for (let index = 1; index < sims.length; index++)
      expect(sims[index].targets.views).toBeGreaterThan(sims[index - 1].targets.views);
    for (const sim of sims) {
      expect(sim.targets.likes).toBeLessThanOrEqual(Math.ceil(sim.targets.views * 0.08));
      expect(sim.targets.reposts).toBeLessThanOrEqual(sim.targets.likes * 0.25 + 1);
      expect(sim.followerTarget).toBeLessThanOrEqual(5000);
      expect(sim.rules.views.duration).toBeGreaterThanOrEqual(600);
      expect(sim.rules.views.duration).toBeLessThanOrEqual(1800);
    }
    expect(estimateAudienceViews(1000)).toEqual([300, 3000]);
  });

  it('uses saved detailed engagement rates instead of hard-coded percentages', () => {
    const tuning = {
      ...defaultAudienceTuning,
      reachMin: 1,
      reachMax: 1,
      likesMin: 0.04,
      likesMax: 0.04,
      followersMin: 0.001,
      followersMax: 0.001,
    };
    const sim = createAudienceSimulation('normal', 0, { ...audience(1000), tuning });
    expect(sim.targets.views).toBe(1000);
    expect(sim.targets.likes).toBe(40);
    expect(sim.followerTarget).toBe(1);
    expect(sim.audienceTuning).toEqual(tuning);
    expect(() =>
      createAudienceSimulation('normal', 0, {
        ...audience(1000),
        tuning: { ...tuning, likesMin: 0.1 },
      }),
    ).toThrow();
  });
  it('raises Mega Viral follower goals while slightly reducing replies, quotes and bookmarks', () => {
    const regular = createAudienceSimulation('normal', 0, {
      ...audience(100_000),
      popularity: 'normal',
      popularityMultiplier: 1,
    });
    const mega = createAudienceSimulation('normal', 0, {
      ...audience(100_000),
      popularity: 'mega',
      popularityMultiplier: 1,
    });
    expect(mega.targets.views).toBe(regular.targets.views);
    expect(mega.targets.likes).toBe(regular.targets.likes);
    expect(mega.targets.reposts).toBe(regular.targets.reposts);
    for (const metric of ['replies', 'quotes', 'bookmarks'] as const)
      expect(Math.abs(mega.targets[metric] - regular.targets[metric] * 0.8)).toBeLessThanOrEqual(1);
    expect(
      Math.abs((mega.followerTarget ?? 0) - (regular.followerTarget ?? 0) * 5),
    ).toBeLessThanOrEqual(3);
    expect(mega.megaBalanceVersion).toBe(3);
  });

  it('keeps popularity seeded and can disable accidental viral draws', () => {
    const observed = new Set<string>();
    for (let seed = 0; seed < 10_000; seed++) {
      const options = { ...audience(35, seed), popularity: undefined };
      const sim = createAudienceSimulation('normal', 0, options);
      observed.add(sim.popularity!);
      expect(createAudienceSimulation('normal', 0, options).popularity).toBe(sim.popularity);
      if (seed < 500)
        expect(
          createAudienceSimulation('normal', 0, { ...options, allowSerendipity: false }).popularity,
        ).not.toMatch(/buzz|mega/);
    }
    expect(observed).toEqual(new Set(['quiet', 'normal', 'popular', 'buzz', 'mega']));
    const quiet = createAudienceSimulation('normal', 0, {
      ...audience(1000),
      popularity: 'quiet',
      popularityMultiplier: 0.1,
    });
    const viral = createAudienceSimulation('normal', 0, {
      ...audience(1000),
      popularity: 'mega',
      popularityMultiplier: 20,
    });
    expect(viral.targets.views).toBeGreaterThan(quiet.targets.views);
    expect(viral.rules.views.duration).toBeGreaterThanOrEqual(900);
    expect(viral.rules.views.duration).toBeLessThanOrEqual(3600);
    for (const [popularity, minimum, maximum] of [
      ['quiet', 180, 900],
      ['normal', 600, 1800],
      ['popular', 900, 2700],
      ['buzz', 1200, 3600],
      ['mega', 900, 3600],
    ] as const) {
      const duration = createAudienceSimulation('normal', 0, {
        ...audience(1000),
        popularity,
      }).rules.views.duration;
      expect(duration).toBeGreaterThanOrEqual(minimum);
      expect(duration).toBeLessThanOrEqual(maximum);
    }
  });

  it('applies hybrid mode correction and leaves explicit custom targets intact', () => {
    const options = { ...audience(1000), strategy: 'hybrid' as const };
    const slow = createSimulation('slow', 0, undefined, options);
    const normal = createSimulation('normal', 0, undefined, options);
    const fast = createSimulation('fast', 0, undefined, options);
    const buzz = createSimulation('buzz', 0, undefined, options);
    const mega = createSimulation('mega_viral', 0, undefined, options);
    expect([slow, normal, fast, buzz, mega].map((sim) => sim.targets.views)).toEqual(
      [slow, normal, fast, buzz, mega].map((sim) => sim.targets.views).toSorted((a, b) => a - b),
    );
    const custom = makeRules('custom');
    for (const rule of Object.values(custom)) {
      rule.minTarget = 9;
      rule.maxTarget = 9;
    }
    const low = createSimulation('custom', 0, custom, options);
    const high = createSimulation('custom', 0, custom, { ...options, followerSnapshot: 1_000_000 });
    expect(low.targets).toEqual(high.targets);
    expect(low.strategy).toBe('hybrid');
    expect(createSimulation('off', 0, undefined, options).status).toBe('off');
    expect(createSimulation('mega_viral', 0).strategy).toBeUndefined();
  });

  it('grows gradually, finishes without a target jump, and does not double count a tick', () => {
    const sim = createAudienceSimulation('normal', 0, audience(1_000_000));
    const post = asPost(sim);
    const first = advanceSimulation(post, 1000, 'gradual')!;
    expect(first.sim.increments.views).toBeGreaterThan(0);
    expect(first.sim.increments.views).toBeLessThan(sim.targets.views);
    expect(advanceSimulation(first, 1000, 'gradual')).toBeNull();
    const second = advanceSimulation(first, 2000, 'gradual')!;
    expect(second.sim.increments.views).toBeGreaterThan(first.sim.increments.views);
    const afterBreak = advanceSimulation(second, 86_400_000, 'gradual')!;
    expect(afterBreak.sim.status).toBe('running');
    expect(afterBreak.sim.increments.views).toBeLessThan(sim.targets.views);
    const finished = advanceSimulation(post, sim.rules.views.duration * 1000 + 1000, 'immediate')!;
    expect(finished.sim.status).toBe('completed');
    expect(finished.sim.increments.views).toBeLessThan(sim.targets.views);
    expect(advanceSimulation(finished, 86_400_000, 'immediate')).toBeNull();
  });

  it('preserves acquired values while switching strategies and snapshots', () => {
    const original = createAudienceSimulation('normal', 0, audience(1000));
    original.increments.views = 500;
    const changed = reconfigureSimulation(original, 'buzz', 1000, undefined, {
      ...audience(1000),
      strategy: 'hybrid',
    });
    expect(changed.increments.views).toBe(500);
    expect(changed.targets.views).toBeGreaterThanOrEqual(500);
    expect(changed.strategy).toBe('hybrid');
    const preset = reconfigureSimulation(changed, 'normal', 2000);
    expect(preset.strategy).toBeUndefined();
    expect(preset.increments.views).toBe(500);
    const disabled = createAudienceSimulation('off', 0, audience(1000));
    expect(advanceSimulation(asPost(disabled), 10_000, 'gradual')).toBeNull();
  });

  it('uses separate post clocks and limits follower gains to the saved target', () => {
    const small = createAudienceSimulation('normal', 0, audience(35));
    const large = createAudienceSimulation('normal', 0, audience(95_424));
    expect(small.nextAt.views).toBe(5000);
    expect(large.nextAt.views).toBe(1000);
    const first = advanceSimulation(asPost(small), 5000, 'gradual')!;
    const second = advanceSimulation({ ...asPost(large), id: 'other' }, 5000, 'gradual')!;
    expect(first.sim.followerSnapshot).toBe(35);
    expect(second.sim.followerSnapshot).toBe(95_424);
    expect(second.sim.increments.views).toBeGreaterThan(first.sim.increments.views);
    expect(small.increments.views).toBe(0);
    expect(large.increments.views).toBe(0);
    const state = createFollowerState(0);
    state.linked = false;
    state.mode = 'mega_viral';
    state.nextAt = 0;
    const account = {
      id: 'account',
      followersBase: 1000,
      followerSim: state,
    } as Awaited<ReturnType<typeof createAccount>>;
    const candidate = {
      postId: 'post',
      score: 10_000,
      createdAt: 0,
      trend: 'viral' as const,
      mode: 'normal' as const,
      strategy: 'followers' as const,
      popularity: 'mega' as const,
      followerTarget: 1,
      duration: 3600,
      seed: 123,
    };
    let current = account;
    for (let tick = 0; tick < 100 && !current.followerSim?.earnedByPost.post; tick++) {
      current.followerSim!.nextAt = 0;
      current = advanceFollowerState(
        current,
        [candidate],
        0,
        0,
        1000 + tick,
        defaultPrefs,
      )!.account;
    }
    expect(current.followerSim!.earnedByPost.post).toBe(1);
    current.followerSim!.nextAt = 0;
    const later = advanceFollowerState(current, [candidate], 1, 0, 2000, defaultPrefs)!;
    expect(later.account.followerSim!.earnedByPost.post).toBe(1);
  });
});

beforeEach(async () => {
  for (const table of db.tables) await table.clear();
});

it('snapshots followers for each new post and restores the method from a ZIP backup', async () => {
  const account = await createAccount({ name: 'Audience', handle: 'audience' });
  await db.accounts.update(account.id, {
    followersBase: 35,
    simStrategy: 'followers',
    allowSerendipity: false,
  });
  const first = await createPost(account.id, 'First', defaultPrefs);
  expect(first.sim.followerSnapshot).toBe(35);
  const state = (await db.accounts.get(account.id))!.followerSim!;
  await db.accounts.update(account.id, {
    followerSim: { ...state, increments: 65 },
  });
  const afterGrowth = await createPost(account.id, 'After growth', defaultPrefs);
  expect(afterGrowth.sim.followerSnapshot).toBe(100);
  await db.accounts.update(account.id, { followersBase: 95_359 });
  const second = await createPost(account.id, 'Second', defaultPrefs);
  expect(second.sim.followerSnapshot).toBe(95_424);
  expect((await db.posts.get(first.id))?.sim.followerSnapshot).toBe(35);
  const other = await createAccount({ name: 'Other', handle: 'other_audience' });
  await db.accounts.update(other.id, { simStrategy: 'followers', followersBase: 1000 });
  const otherPost = await createPost(other.id, 'Other account', defaultPrefs);
  expect(otherPost.sim.followerSnapshot).toBe(1000);
  await db.accounts.update(account.id, { simStrategy: 'hybrid', simMode: 'mega_viral' });
  const hybrid = await createPost(account.id, 'Hybrid', defaultPrefs);
  const hybridTargets = { ...hybrid.sim.targets };
  const backup = await exportBackup();
  await importBackup(new File([backup], 'audience.zip', { type: 'application/zip' }), 'replace');
  expect((await db.posts.get(first.id))?.sim.strategy).toBe('followers');
  expect((await db.posts.get(second.id))?.sim.followerSnapshot).toBe(95_424);
  expect((await db.posts.get(afterGrowth.id))?.sim.followerSnapshot).toBe(100);
  expect((await db.posts.get(otherPost.id))?.sim.followerSnapshot).toBe(1000);
  expect((await db.posts.get(hybrid.id))?.sim.strategy).toBe('hybrid');
  expect((await db.posts.get(hybrid.id))?.sim.targets).toEqual(hybridTargets);
  expect((await db.accounts.get(account.id))?.simStrategy).toBe('hybrid');
});

it('advances ten follower based posts across two accounts with one scheduler', async () => {
  const firstAccount = await createAccount({ name: 'A', handle: 'audience_a' });
  const secondAccount = await createAccount({ name: 'B', handle: 'audience_b' });
  for (const account of [firstAccount, secondAccount])
    await db.accounts.update(account.id, { simStrategy: 'followers', followersBase: 1000 });
  const posts: Post[] = [];
  for (let index = 0; index < 10; index++) {
    const post = await createPost(
      index % 2 ? firstAccount.id : secondAccount.id,
      `Audience ${index}`,
      defaultPrefs,
    );
    post.sim.elapsedMs = post.sim.rules.views.duration * 500;
    post.sim.updatedAt = Date.now() - 1000;
    post.sim.nextAt.views = Date.now() - 1;
    await db.posts.update(post.id, { sim: post.sim });
    posts.push(post);
  }
  await runSimulationTick(defaultPrefs);
  const gained = await Promise.all(posts.map((post) => db.posts.get(post.id)));
  for (const stored of gained) {
    expect(stored!.sim.strategy).toBe('followers');
    expect(stored!.sim.status).toBe('running');
    expect(stored!.sim.increments.views).toBeGreaterThan(0);
  }
  await runSimulationTick(defaultPrefs);
  for (const [index, post] of posts.entries())
    expect((await db.posts.get(post.id))!.sim.increments.views).toBe(
      gained[index]!.sim.increments.views,
    );
});
