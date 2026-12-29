import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from './db';
import { createAccount, createPost } from './actions';
import { defaultPrefs, metrics } from './model';
import {
  advanceSimulation,
  createSimulation,
  reconfigureSimulation,
  runSimulationTick,
} from './simulation';
import { makeRules, megaPhase, megaRanges, rebalanceMegaSimulation } from './simulation-rules';
import { modeLabel, pickRandomMode } from './modes';

beforeEach(async () => {
  for (const table of db.tables) await table.clear();
});

describe('independent engagement modes', () => {
  it('advances ten rapid posts across accounts without stopping later posts', async () => {
    const a = await createAccount({ name: 'A', handle: 'rapid_a' });
    const b = await createAccount({ name: 'B', handle: 'rapid_b' });
    const posts = [];
    for (let i = 0; i < 10; i++) {
      const post = await createPost(i % 2 ? a.id : b.id, `Rapid ${i}`, {
        ...defaultPrefs,
        simMode: 'fast',
      });
      post.sim.nextAt.views = Date.now() - 1000;
      for (const metric of metrics)
        if (metric !== 'views') post.sim.nextAt[metric] = Date.now() + 3600_000;
      await db.posts.update(post.id, { sim: post.sim });
      posts.push(post);
    }
    await runSimulationTick(defaultPrefs);
    for (const post of posts) {
      const stored = (await db.posts.get(post.id))!;
      expect(stored.sim.increments.views).toBe(1);
      expect(stored.sim.status).toBe('running');
      expect(stored.sim.mode).toBe('fast');
    }
  });
  it('uses custom targets and intervals rather than a previous preset', () => {
    const rules = makeRules('custom');
    rules.views = {
      enabled: true,
      minInterval: 2,
      maxInterval: 2,
      minTarget: 37,
      maxTarget: 37,
      duration: 100,
      delay: 0,
    };
    for (const metric of metrics) if (metric !== 'views') rules[metric].enabled = false;
    const custom = createSimulation('custom', 1000, rules);
    expect(custom.mode).toBe('custom');
    expect(custom.actualMode).toBe('custom');
    expect(custom.targets.views).toBe(37);
    expect(custom.rules.views.minInterval).toBe(2);
    const changed = reconfigureSimulation(createSimulation('slow', 0), 'custom', 1000, rules);
    expect(changed.mode).toBe('custom');
    expect(changed.rules.views.minInterval).toBe(2);
    expect(changed.targets.views).toBe(37);
  });
  it('preserves gained counts when changing mode and marks reached targets complete', () => {
    const original = createSimulation('normal', 1000);
    original.increments.views = 200;
    const changed = reconfigureSimulation(original, 'mega_viral', 5000);
    expect(changed.increments.views).toBe(200);
    expect(changed.targets.views).toBeGreaterThanOrEqual(300_000);
    expect(changed.actualMode).toBe('mega_viral');
    expect(changed.source).toBe('post');
    expect(changed.configVersion).toBe(2);
    const post = {
      id: 'p',
      accountId: 'a',
      body: '',
      createdAt: 0,
      updatedAt: 0,
      mediaIds: [],
      base: original.increments,
      sim: {
        ...original,
        targets: { ...original.increments },
        nextAt: Object.fromEntries(metrics.map((metric) => [metric, 1000])),
      },
    };
    expect(advanceSimulation(post, 2000, 'gradual')?.sim.status).toBe('completed');
  });
  it('stores a rare Mega Viral draw and accumulates large values over virtual time', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValueOnce(0.3).mockReturnValueOnce(0.99);
    const random = createSimulation('random', 1000);
    spy.mockRestore();
    expect(pickRandomMode(0.99)).toBe('mega_viral');
    expect(random.mode).toBe('random');
    expect(random.actualMode).toBe('mega_viral');
    expect(modeLabel(random.actualMode!, 'en')).toBe('Mega Viral');
    expect(random.targets.views).toBeGreaterThanOrEqual(300_000);
    const post = {
      id: 'p',
      accountId: 'a',
      body: '',
      createdAt: 1000,
      updatedAt: 1000,
      mediaIds: [],
      base: random.increments,
      sim: random,
    };
    const afterSecond = advanceSimulation(post, 2000, 'gradual')!;
    expect(afterSecond.sim.increments.views).toBeGreaterThanOrEqual(1);
    const afterDay = advanceSimulation(afterSecond, 1000 + 86400_000, 'immediate')!;
    expect(afterDay.sim.increments.views).toBeGreaterThan(afterSecond.sim.increments.views);
    expect(afterDay.sim.increments.views).toBeLessThanOrEqual(afterDay.sim.targets.views);
  });
  it('applies post, account and global settings without treating explicit OFF as missing', async () => {
    const account = await createAccount({ name: 'Mode', handle: 'mode_owner' });
    const globalFast = { ...defaultPrefs, simMode: 'fast' as const };
    await db.accounts.update(account.id, { simMode: 'off' });
    const off = await createPost(account.id, 'Off', globalFast);
    expect(off.sim.mode).toBe('off');
    expect(off.sim.source).toBe('account');
    await db.accounts.update(account.id, { simMode: undefined });
    const fast = await createPost(account.id, 'Fast', globalFast);
    expect(fast.sim.mode).toBe('fast');
    expect(fast.sim.source).toBe('global');
    const custom = makeRules('custom');
    custom.views.minTarget = custom.views.maxTarget = 45;
    await db.accounts.update(account.id, { simMode: 'custom', simRules: custom });
    const saved = await createPost(account.id, 'Custom', globalFast);
    expect(saved.sim.mode).toBe('custom');
    expect(saved.sim.targets.views).toBe(45);
    expect(saved.sim.customRules?.views.minTarget).toBe(45);
    expect((await db.posts.get(fast.id))?.sim.mode).toBe('fast');
  });
  it('reconfigures completed and paused posts without changing previously gained counts', () => {
    const completed = createSimulation('slow', 0);
    completed.status = 'completed';
    completed.increments.likes = 20;
    const mega = reconfigureSimulation(completed, 'mega_viral', 10_000);
    expect(mega.status).toBe('running');
    expect(mega.increments.likes).toBe(20);
    expect(mega.targets.likes).toBeGreaterThanOrEqual(5_000);
    expect(mega.speeds.views).toBeGreaterThan(0);
    const custom = makeRules('custom');
    custom.likes.minTarget = custom.likes.maxTarget = 50;
    const changed = reconfigureSimulation(mega, 'custom', 20_000, custom);
    expect(changed.mode).toBe('custom');
    expect(changed.targets.likes).toBe(50);
    expect(changed.increments.likes).toBe(20);
    expect(changed.nextAt.likes).toBeGreaterThan(20_000);
  });
  it('finishes Mega Viral within 15–60 minutes without forcing targets', () => {
    const start = 1000;
    const sim = createSimulation('mega_viral', start);
    const duration = sim.rules.views.duration;
    expect(duration).toBeGreaterThanOrEqual(900);
    expect(duration).toBeLessThanOrEqual(3600);
    for (const metric of metrics) {
      expect(sim.rules[metric].duration).toBe(duration);
      expect(sim.targets[metric]).toBeGreaterThanOrEqual(megaRanges[metric][0]);
      expect(sim.targets[metric]).toBeLessThanOrEqual(megaRanges[metric][1]);
    }
    expect(sim.followerTarget).toBeGreaterThanOrEqual(500);
    expect(sim.followerTarget).toBeLessThanOrEqual(25_000);
    expect(megaPhase(0.4, sim.seed)).toBeGreaterThan(megaPhase(0.05, sim.seed));
    expect(megaPhase(0.9, sim.seed)).toBeLessThan(megaPhase(0.4, sim.seed) / 10);
    const post = {
      id: 'mega',
      accountId: 'a',
      body: '',
      createdAt: start,
      updatedAt: start,
      mediaIds: [],
      base: { ...sim.increments },
      sim,
    };
    const peak = advanceSimulation(post, start + duration * 400, 'immediate')!;
    expect(peak.sim.increments.views).toBeGreaterThan(100);
    const finished = advanceSimulation(peak, start + duration * 1000, 'immediate')!;
    expect(finished.sim.status).toBe('completed');
    for (const metric of metrics)
      expect(finished.sim.increments[metric]).toBeLessThanOrEqual(finished.sim.targets[metric]);
    expect(advanceSimulation(finished, start + 86_400_000, 'immediate')).toBeNull();
  });
  it('rebalances saved Mega Viral goals once without lowering earned counts', () => {
    const sim = createSimulation('mega_viral', 1_000);
    sim.megaBalanceVersion = 2;
    sim.targets.replies = 1_000;
    sim.targets.quotes = 500;
    sim.targets.bookmarks = 2_000;
    sim.increments.replies = 900;
    sim.followerTarget = 4_000;
    const views = sim.targets.views;
    const likes = sim.targets.likes;
    expect(rebalanceMegaSimulation(sim, 2_000)).toBe(true);
    expect(sim.targets.replies).toBe(900);
    expect(sim.targets.quotes).toBe(400);
    expect(sim.targets.bookmarks).toBe(1_600);
    expect(sim.targets.views).toBe(views);
    expect(sim.targets.likes).toBe(likes);
    expect(sim.followerTarget).toBe(20_000);
    expect(sim.megaBalanceVersion).toBe(3);
    expect(rebalanceMegaSimulation(sim, 3_000)).toBe(false);
  });
  it('keeps concurrent Mega Viral posts independent and leaves unmet goals unmet', () => {
    const posts = Array.from({ length: 10 }, (_, index) => {
      const startedAt = 1000 + index * 1000;
      const sim = createSimulation('mega_viral', startedAt);
      sim.targets.views = 5_000_000;
      sim.speeds.views = 100;
      return {
        id: `mega-${index}`,
        accountId: index % 2 ? 'a' : 'b',
        body: '',
        createdAt: startedAt,
        updatedAt: startedAt,
        mediaIds: [],
        base: { ...sim.increments },
        sim,
      };
    });
    for (const post of posts) {
      const afterMinute = advanceSimulation(post, post.createdAt + 60_000, 'immediate')!;
      expect(afterMinute.sim.increments.views).toBeGreaterThan(0);
      expect(afterMinute.sim.status).toBe('running');
      const finished = advanceSimulation(
        afterMinute,
        post.createdAt + post.sim.rules.views.duration * 1000,
        'immediate',
      )!;
      expect(finished.sim.status).toBe('completed');
      expect(finished.sim.increments.views).toBeLessThan(5_000_000);
      expect(post.sim.increments.views).toBe(0);
    }
  });
});
