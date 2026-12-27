import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { expect, it } from 'vitest';
import { XmemoDB } from './db';
import { makeRules } from './simulation-rules';
import { zeroCounts } from './model';
import { createFollowerState } from './follower-rules';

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
  await legacy
    .table('accounts')
    .add({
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
