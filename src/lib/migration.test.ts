import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { expect, it } from 'vitest';
import { XmemoDB } from './db';
import { makeRules } from './simulation-rules';
import { zeroCounts } from './model';
import { createFollowerState } from './follower-rules';
import { createSimulation } from './simulation';

it('upgrades version 4 records without resetting accounts, targets or increments', async () => {
  const name = `xmemo-migration-${crypto.randomUUID()}`;
  const legacy = new Dexie(name);
  legacy.version(4).stores({
    accounts: 'id, &handle, createdAt',
    posts:
      'id, accountId, createdAt, scheduledAt, replyToId, quoteId, threadId, archived, sim.status',
  });
  await legacy.open();
  const rules = makeRules('normal');
  rules.views.minInterval = 2;
  await legacy
    .table('accounts')
    .add({ id: 'a', handle: 'legacy', name: 'Legacy', createdAt: 1000, simRules: rules });
  const sim = {
    enabled: true,
    mode: 'fast',
    status: 'running',
    startedAt: Date.now() - 5000,
    updatedAt: Date.now() - 5000,
    nextAt: { views: Date.now() + 600000 },
    increments: { ...zeroCounts(), views: 2 },
    targets: { ...zeroCounts(), views: 10 },
    speeds: zeroCounts(),
    trend: 'average',
    seed: 123,
    rules: makeRules('fast'),
  };
  await legacy.table('posts').add({
    id: 'p',
    accountId: 'a',
    body: 'Keep',
    createdAt: 1000,
    updatedAt: 1000,
    mediaIds: [],
    base: zeroCounts(),
    sim,
  });
  legacy.close();
  const upgraded = new XmemoDB(name);
  try {
    await upgraded.open();
    expect((await upgraded.accounts.get('a'))?.handle).toBe('legacy');
    expect((await upgraded.accounts.get('a'))?.simRules?.views.minInterval).toBe(120);
    expect((await upgraded.accounts.get('a'))?.followerSim?.increments).toBe(0);
    expect(await upgraded.followerEvents.count()).toBe(0);
    const post = await upgraded.posts.get('p');
    expect(post?.body).toBe('Keep');
    expect(post?.sim.unit).toBe('seconds');
    expect(post?.sim.increments.views).toBe(2);
    expect(post?.sim.targets.views).toBe(10);
    expect(post!.sim.nextAt.views! - Date.now()).toBeLessThan(5000);
  } finally {
    await upgraded.delete();
  }
});

it('maps legacy account mode names while preserving saved follower counts', async () => {
  const name = `xmemo-migration-${crypto.randomUUID()}`;
  const legacy = new Dexie(name);
  legacy
    .version(7)
    .stores({ accounts: 'id, &handle, createdAt', posts: 'id, accountId, createdAt, sim.status' });
  await legacy.open();
  const followerSim = createFollowerState(1000);
  followerSim.increments = 27;
  followerSim.mode = 'average' as typeof followerSim.mode;
  await legacy.table('accounts').add({
    id: 'legacy-account',
    handle: 'legacy_mode',
    name: 'Legacy',
    createdAt: 1000,
    simMode: 'viral',
    followerSim,
  });
  legacy.close();
  const upgraded = new XmemoDB(name);
  try {
    await upgraded.open();
    const account = await upgraded.accounts.get('legacy-account');
    expect(account?.simMode).toBe('buzz');
    expect(account?.followerSim?.mode).toBe('normal');
    expect(account?.followerSim?.increments).toBe(27);
  } finally {
    await upgraded.delete();
  }
});

it('rebalances saved Mega Viral posts without reducing earned or manual counts', async () => {
  const name = `xmemo-migration-${crypto.randomUUID()}`;
  const legacy = new Dexie(name);
  legacy.version(8).stores({ posts: 'id, accountId, createdAt, sim.status' });
  await legacy.open();
  const time = Date.now() - 2 * 3600_000;
  const sim = createSimulation('mega_viral', time);
  delete sim.megaBalanceVersion;
  sim.targets.views = 8_000_000;
  sim.increments.views = 6_000_000;
  sim.followerTarget = 20_000;
  for (const rule of Object.values(sim.rules)) rule.duration = 3 * 86400;
  await legacy.table('posts').add({
    id: 'old-mega',
    accountId: 'a',
    body: 'Keep existing data',
    createdAt: time,
    updatedAt: time,
    mediaIds: [],
    base: { ...zeroCounts(), likes: 1000 },
    sim,
  });
  legacy.close();
  const upgraded = new XmemoDB(name);
  try {
    await upgraded.open();
    const post = (await upgraded.posts.get('old-mega'))!;
    expect(post.base.likes).toBe(1000);
    expect(post.sim.increments.views).toBe(6_000_000);
    expect(post.sim.targets.views).toBe(6_000_000);
    expect(post.sim.rules.views.duration).toBeGreaterThanOrEqual(900);
    expect(post.sim.rules.views.duration).toBeLessThanOrEqual(3600);
    expect(post.sim.followerTarget).toBeLessThanOrEqual(25_000);
    expect(post.sim.status).toBe('completed');
    expect(post.sim.megaBalanceVersion).toBe(3);
  } finally {
    await upgraded.delete();
  }
});

it('upgrades version 10 Mega Viral goals without changing earned counts or custom posts', async () => {
  const name = `xmemo-migration-${crypto.randomUUID()}`;
  const legacy = new Dexie(name);
  legacy.version(10).stores({ posts: 'id, accountId, createdAt, sim.status' });
  await legacy.open();
  const startedAt = Date.now() - 60_000;
  const mega = createSimulation('mega_viral', startedAt);
  mega.megaBalanceVersion = 2;
  mega.targets.replies = 1000;
  mega.targets.quotes = 500;
  mega.targets.bookmarks = 2000;
  mega.increments.replies = 900;
  mega.followerTarget = 4000;
  const custom = createSimulation('custom', startedAt);
  const post = (id: string, sim: typeof mega) => ({
    id,
    accountId: 'a',
    body: 'Keep',
    createdAt: startedAt,
    updatedAt: startedAt,
    mediaIds: [],
    base: { ...zeroCounts(), likes: 1234 },
    sim,
  });
  await legacy.table('posts').bulkAdd([post('mega-v10', mega), post('custom-v10', custom)]);
  legacy.close();
  const upgraded = new XmemoDB(name);
  try {
    await upgraded.open();
    const currentMega = (await upgraded.posts.get('mega-v10'))!;
    expect(currentMega.base.likes).toBe(1234);
    expect(currentMega.sim.increments.replies).toBe(900);
    expect(currentMega.sim.targets.replies).toBe(900);
    expect(currentMega.sim.targets.quotes).toBe(400);
    expect(currentMega.sim.targets.bookmarks).toBe(1600);
    expect(currentMega.sim.followerTarget).toBe(20_000);
    expect(currentMega.sim.megaBalanceVersion).toBe(3);
    expect((await upgraded.posts.get('custom-v10'))?.sim.targets).toEqual(custom.targets);
  } finally {
    await upgraded.delete();
  }
});
