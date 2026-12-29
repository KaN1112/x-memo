import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { db } from './db';
import { createAccount, createPost } from './actions';
import { defaultPrefs } from './model';
import {
  createFollowerState,
  displayedFollowerCount,
  makeFollowerRules,
  rebaseFollowerCount,
} from './follower-rules';
import { advanceFollowerState, runFollowerTick } from './follower-simulation';
import { exportBackup, importBackup } from './backup';

beforeEach(async () => {
  for (const table of db.tables) await table.clear();
});

describe('automatic follower simulation', () => {
  it('keeps manual, simulated and real local follows separate', async () => {
    const account = await createAccount({ name: 'A', handle: 'followers_a' });
    const state = createFollowerState(1000);
    state.increments = 4;
    const withHistory = { ...account, followersBase: 95_424, followerSim: state };
    expect(displayedFollowerCount(withHistory, 2)).toBe(95_430);
    const rebased = { ...withHistory, ...rebaseFollowerCount(withHistory, 1000, 2) };
    expect(displayedFollowerCount(rebased, 2)).toBe(1000);
    rebased.followerSim!.increments += 1;
    expect(displayedFollowerCount(rebased, 2)).toBe(1001);
    expect(displayedFollowerCount(rebased, 3)).toBe(1002);
  });

  it('grows by one per tick, persists history, and is independent per account', async () => {
    const time = Date.now() + 1000;
    const a = await createAccount({ name: 'A', handle: 'gain_a' });
    const b = await createAccount({ name: 'B', handle: 'gain_b' });
    const post = await createPost(a.id, 'Growing', { ...defaultPrefs, simMode: 'off' });
    await db.posts.update(post.id, {
      sim: {
        ...post.sim,
        trend: 'viral',
        followerTarget: 20,
        increments: { ...post.sim.increments, views: 1000, likes: 200 },
      },
    });
    const rules = {
      ...makeFollowerRules('custom'),
      acquisitionChance: 1,
      coupling: 5,
      minInterval: 1,
      maxInterval: 1,
    };
    await db.accounts.update(a.id, {
      followerSim: {
        ...a.followerSim!,
        linked: false,
        mode: 'custom',
        customRules: rules,
        rules,
        nextAt: time - 1000,
        seed: 1,
      },
    });
    await db.accounts.update(b.id, {
      followerSim: { ...b.followerSim!, linked: false, mode: 'off', nextAt: time - 1000 },
    });
    let previous = 0;
    for (let step = 0; step < 40 && previous < 4; step++) {
      await runFollowerTick(defaultPrefs, time + step * 1000);
      const current = (await db.accounts.get(a.id))?.followerSim?.increments ?? 0;
      expect(current - previous).toBeLessThanOrEqual(1);
      previous = current;
    }
    expect(previous).toBe(4);
    expect((await db.accounts.get(b.id))?.followerSim?.increments).toBe(0);
    expect(await db.followerEvents.where('accountId').equals(a.id).count()).toBe(4);
    const lastDue = (await db.accounts.get(a.id))!.followerSim!.nextAt;
    await runFollowerTick(defaultPrefs, lastDue - 1);
    expect((await db.accounts.get(a.id))?.followerSim?.increments).toBe(4);
  });

  it('respects OFF and daily caps without inventing accounts or notifications', async () => {
    const a = await createAccount({ name: 'A', handle: 'off_a' });
    const state = { ...a.followerSim!, linked: false, mode: 'off' as const, nextAt: 1000 };
    const candidate = { postId: 'p', score: 100, createdAt: 1000, trend: 'viral' as const };
    expect(
      advanceFollowerState({ ...a, followerSim: state }, [candidate], 0, 0, 2000, defaultPrefs)
        ?.event,
    ).toBeUndefined();
    const custom = {
      ...state,
      mode: 'custom' as const,
      customRules: { ...makeFollowerRules('custom'), maxPerDay: 0 },
    };
    expect(
      advanceFollowerState({ ...a, followerSim: custom }, [candidate], 0, 0, 2000, defaultPrefs)
        ?.event,
    ).toBeUndefined();
    expect(await db.accounts.count()).toBe(1);
    expect(await db.notifications.count()).toBe(0);
  });

  it('applies missed time according to gradual or immediate catch-up', async () => {
    const time = Date.now() + 1000;
    const a = await createAccount({ name: 'A', handle: 'catchup_a' });
    const post = await createPost(a.id, 'Catch up', defaultPrefs);
    await db.posts.update(post.id, {
      sim: {
        ...post.sim,
        trend: 'viral',
        followerTarget: 0,
        increments: { ...post.sim.increments, views: 1000, likes: 200 },
      },
    });
    const rules = {
      ...makeFollowerRules('custom'),
      acquisitionChance: 1,
      coupling: 5,
      minInterval: 1,
      maxInterval: 1,
    };
    const start = {
      ...a.followerSim!,
      linked: false,
      mode: 'custom' as const,
      customRules: rules,
      rules,
      nextAt: time - 20_000,
      seed: 1,
    };
    await db.accounts.update(a.id, { followerSim: start });
    await runFollowerTick({ ...defaultPrefs, catchUp: 'gradual' }, time);
    expect((await db.accounts.get(a.id))?.followerSim?.increments).toBeLessThanOrEqual(1);
    await db.accounts.update(a.id, { followerSim: start });
    await db.followerEvents.clear();
    await runFollowerTick({ ...defaultPrefs, catchUp: 'immediate' }, time);
    const current = (await db.accounts.get(a.id))!.followerSim!.increments;
    expect(current).toBeGreaterThan(1);
    expect(await db.followerEvents.count()).toBe(current);
  });

  it('backs up and restores follower history and per-post totals', async () => {
    const account = await createAccount({ name: 'A', handle: 'backup_followers' });
    const post = await createPost(account.id, 'Backup', defaultPrefs);
    const state = {
      ...account.followerSim!,
      increments: 2,
      earnedByPost: { [post.id]: 2 },
      observedScores: { [post.id]: 17 },
    };
    await db.accounts.update(account.id, { followerSim: state });
    await db.followerEvents.bulkAdd([
      {
        id: crypto.randomUUID(),
        accountId: account.id,
        postId: post.id,
        delta: 1,
        createdAt: 1000,
      },
      {
        id: crypto.randomUUID(),
        accountId: account.id,
        postId: post.id,
        delta: 1,
        createdAt: 2000,
      },
    ]);
    const zip = await JSZip.loadAsync(await exportBackup());
    expect(JSON.parse(await zip.file('manifest.json')!.async('string')).schemaVersion).toBe(11);
    await importBackup(
      new File([await exportBackup()], 'followers.zip', { type: 'application/zip' }),
      'replace',
    );
    expect((await db.accounts.get(account.id))?.followerSim?.increments).toBe(2);
    expect(await db.followerEvents.where('accountId').equals(account.id).count()).toBe(2);
    await importBackup(
      new File([await exportBackup(account.id)], 'account.zip', { type: 'application/zip' }),
      'merge',
    );
    const imported = (await db.accounts.toArray()).find((row) => row.id !== account.id)!;
    const importedPost = (await db.posts.where('accountId').equals(imported.id).first())!;
    expect(imported.followerSim?.earnedByPost[importedPost.id]).toBe(2);
    expect(await db.followerEvents.where('accountId').equals(imported.id).count()).toBe(2);
  });
  it('stops Mega Viral follower gains at the post deadline without erasing history', async () => {
    const account = await createAccount({ name: 'Mega', handle: 'mega_followers' });
    const state = createFollowerState(0);
    state.seed = 1;
    state.nextAt = 0;
    state.updatedAt = 719_000;
    const candidate = {
      postId: 'mega-post',
      score: 1_000_000,
      createdAt: 0,
      trend: 'viral' as const,
      mode: 'mega_viral' as const,
      followerTarget: 5_000,
      duration: 1800,
      seed: 1,
    };
    const gained = advanceFollowerState(
      { ...account, followerSim: state },
      [candidate],
      0,
      0,
      720_000,
      defaultPrefs,
    )!;
    expect(gained.event?.delta).toBeGreaterThanOrEqual(1);
    expect(gained.event?.delta).toBeLessThanOrEqual(25);
    const expired = advanceFollowerState(
      gained.account,
      [candidate],
      0,
      0,
      1_800_001,
      defaultPrefs,
    )!;
    expect(expired.event).toBeUndefined();
    expect(expired.account.followerSim?.increments).toBe(gained.account.followerSim?.increments);
  });
  it('gains substantially more followers during a Mega Viral peak while respecting the target', async () => {
    const account = await createAccount({ name: 'Peak', handle: 'mega_peak' });
    const state = createFollowerState(0);
    state.linked = false;
    state.mode = 'mega_viral';
    state.seed = 1;
    state.nextAt = 720_000;
    state.updatedAt = 719_000;
    let current: typeof account = { ...account, followerSim: state };
    const candidate = {
      postId: 'peak-post',
      score: 1_000_000,
      createdAt: 0,
      trend: 'viral' as const,
      mode: 'mega_viral' as const,
      followerTarget: 25_000,
      duration: 1800,
      seed: 1,
    };
    let gained = 0;
    for (let second = 0; second < 100; second++) {
      const result = advanceFollowerState(
        current,
        [candidate],
        gained,
        0,
        720_000 + second * 1000,
        defaultPrefs,
      );
      if (!result) continue;
      current = result.account;
      gained += Math.max(0, result.event?.delta ?? 0);
    }
    expect(gained).toBeGreaterThan(500);
    expect(gained).toBeLessThan(2_500);
    expect(current.followerSim?.earnedByPost[candidate.postId]).toBe(gained);
    expect(await db.notifications.count()).toBe(0);
  });
});
