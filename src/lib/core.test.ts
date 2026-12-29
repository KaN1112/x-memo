import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { db } from './db';
import {
  createAccount,
  createConversation,
  createPost,
  deleteAccount,
  deleteMessage,
  deletePost,
  sendMessage,
  toggleFollow,
  toggleReaction,
} from './actions';
import {
  createSimulation,
  advanceSimulation,
  displayedCounts,
  makeRules,
  runSimulationTick,
  validateRules,
} from './simulation';
import { defaultPrefs, id, zeroCounts } from './model';
import { exportBackup, importBackup } from './backup';
import { formatExactCount, safeCount } from './actions';
import { overwriteDisplayedCounts } from './counts';

beforeEach(async () => {
  for (const table of db.tables) await table.clear();
});
describe('local accounts and posts', () => {
  it('rejects duplicate handles and persists separate local reactions', async () => {
    const a = await createAccount({ name: 'Alice', handle: 'alice' });
    await expect(createAccount({ name: 'Another', handle: 'alice' })).rejects.toThrow();
    const b = await createAccount({ name: 'Bob', handle: 'bob' });
    const post = await createPost(a.id, 'Hello #memo', defaultPrefs);
    expect((await db.posts.get(post.id))?.body).toBe('Hello #memo');
    await toggleReaction('likes', b.id, post);
    expect(await db.likes.count()).toBe(1);
    expect((await db.notifications.where('accountId').equals(a.id).first())?.type).toBe('like');
    await toggleReaction('likes', b.id, post);
    expect(await db.likes.count()).toBe(0);
  });
  it('shares a DM conversation between local accounts', async () => {
    const a = await createAccount({ name: 'A', handle: 'a' }),
      b = await createAccount({ name: 'B', handle: 'b' });
    const conversationId = await createConversation([a.id, b.id]);
    await sendMessage(conversationId, a.id, 'Hi');
    await sendMessage(conversationId, b.id, 'Hello');
    expect(
      (await db.messages.where('conversationId').equals(conversationId).toArray())
        .sort((a, b) => a.createdAt - b.createdAt)
        .map((m) => m.body),
    ).toEqual(['Hi', 'Hello']);
    const before = await db.notifications.where('accountId').equals(b.id).count();
    await db.conversations.update(conversationId, { mutedBy: [b.id] });
    await sendMessage(conversationId, a.id, 'Muted');
    expect(await db.notifications.where('accountId').equals(b.id).count()).toBe(before);
    const attachment = new File([new Uint8Array([137, 80, 78, 71])], 'pixel.png', {
      type: 'image/png',
    });
    const withMedia = await sendMessage(conversationId, a.id, 'Photo', [attachment]);
    const reply = await sendMessage(conversationId, b.id, 'Reply', [], withMedia.id);
    await db.messageReactions.add({
      id: id(),
      messageId: withMedia.id,
      accountId: b.id,
      emoji: '♥',
    });
    await deleteMessage(withMedia.id, a.id);
    expect(await db.media.where('messageId').equals(withMedia.id).count()).toBe(0);
    expect(await db.messageReactions.where('messageId').equals(withMedia.id).count()).toBe(0);
    expect((await db.messages.get(reply.id))?.replyToId).toBeUndefined();
    const backup = await exportBackup();
    await importBackup(new File([backup], 'dm.zip', { type: 'application/zip' }), 'replace');
    expect((await db.messages.get(reply.id))?.body).toBe('Reply');
  });
  it('round trips a ZIP backup', async () => {
    const a = await createAccount({ name: 'A', handle: 'a' });
    await createPost(a.id, 'Backup me', defaultPrefs);
    const blob = await exportBackup();
    const file = new File([blob], 'backup.zip', { type: 'application/zip' });
    await importBackup(file, 'replace');
    expect(await db.accounts.count()).toBe(1);
    expect((await db.posts.toArray())[0].body).toBe('Backup me');
  });
  it('keeps current appearance on replace import and restores displayed count overrides', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
    try {
      const account = await createAccount({ name: 'Backup', handle: 'appearance_backup' });
      const post = await createPost(account.id, 'Backup counts', defaultPrefs);
      const actual = zeroCounts();
      await db.posts.update(post.id, {
        countOverrides: overwriteDisplayedCounts(post, actual, { ...zeroCounts(), likes: 11_000 }),
      });
      values.set(
        'xmemo-ui',
        JSON.stringify({
          state: { activeId: account.id, prefs: { ...defaultPrefs, language: 'en' } },
          version: 3,
        }),
      );
      const backup = await exportBackup();
      await importBackup(
        new File([backup], 'appearance.zip', { type: 'application/zip' }),
        'replace',
        { ...defaultPrefs, theme: 'black', syncSystem: false },
      );
      const restoredUI = JSON.parse(values.get('xmemo-ui')!);
      expect(restoredUI.state.prefs.theme).toBe('black');
      expect(restoredUI.state.prefs.syncSystem).toBe(false);
      expect(restoredUI.state.prefs.language).toBe('en');
      const restored = (await db.posts.get(post.id))!;
      expect(displayedCounts(restored, actual).likes).toBe(11_000);
      expect(restored.countOverrides?.likes?.value).toBe(11_000);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('imports a version 4 backup without rerolling simulated counts', async () => {
    const account = await createAccount({ name: 'Legacy', handle: 'legacy' });
    const post = await createPost(account.id, 'Existing', defaultPrefs);
    const target = post.sim.targets.views;
    const zip = await JSZip.loadAsync(await exportBackup());
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
    const data = JSON.parse(await zip.file('data.json')!.async('string'));
    manifest.schemaVersion = 4;
    delete data.posts[0].sim.unit;
    data.accounts[0].simRules = makeRules('normal');
    zip.file('manifest.json', JSON.stringify(manifest));
    zip.file('data.json', JSON.stringify(data));
    const old = await zip.generateAsync({ type: 'blob' });
    await importBackup(new File([old], 'old.zip', { type: 'application/zip' }), 'replace');
    const restored = await db.posts.get(post.id);
    expect(restored?.sim.unit).toBe('seconds');
    expect(restored?.sim.targets.views).toBe(target);
    expect((await db.accounts.get(account.id))?.simRules?.views.minInterval).toBe(60);
  });
  it('imports an older Mega Viral backup with the shorter balance and saved gains', async () => {
    const account = await createAccount({ name: 'Mega', handle: 'mega_backup' });
    const post = await createPost(account.id, 'Old Mega', {
      ...defaultPrefs,
      simMode: 'mega_viral',
    });
    const zip = await JSZip.loadAsync(await exportBackup());
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
    const data = JSON.parse(await zip.file('data.json')!.async('string'));
    manifest.schemaVersion = 8;
    const saved = data.posts.find((item: { id: string }) => item.id === post.id);
    delete saved.sim.megaBalanceVersion;
    saved.sim.startedAt = Date.now() - 2 * 3600_000;
    saved.sim.targets.views = 8_000_000;
    saved.sim.increments.views = 6_000_000;
    saved.sim.followerTarget = 20_000;
    saved.base.likes = 1234;
    for (const rule of Object.values(saved.sim.rules) as { duration: number }[])
      rule.duration = 3 * 86400;
    zip.file('manifest.json', JSON.stringify(manifest));
    zip.file('data.json', JSON.stringify(data));
    const old = await zip.generateAsync({ type: 'blob' });
    await importBackup(new File([old], 'old-mega.zip', { type: 'application/zip' }), 'replace');
    const restored = (await db.posts.get(post.id))!;
    expect(restored.base.likes).toBe(1234);
    expect(restored.sim.increments.views).toBe(6_000_000);
    expect(restored.sim.targets.views).toBe(6_000_000);
    expect(restored.sim.followerTarget).toBeLessThanOrEqual(25_000);
    expect(restored.sim.status).toBe('completed');
  });
  it('imports an account backup with its polls and without foreign post links', async () => {
    const a = await createAccount({ name: 'A', handle: 'a' });
    const b = await createAccount({ name: 'B', handle: 'b' });
    const foreign = await createPost(b.id, 'Foreign', defaultPrefs);
    const reply = await createPost(a.id, 'My reply', defaultPrefs, { replyToId: foreign.id });
    const pollPost = await createPost(a.id, 'Vote', defaultPrefs, {
      poll: { options: ['one', 'two'], closesAt: Date.now() + 10000 },
    });
    await db.pollVotes.add({ id: id(), pollId: pollPost.pollId!, accountId: a.id, option: 0 });
    const blob = await exportBackup(a.id);
    await importBackup(new File([blob], 'account.zip', { type: 'application/zip' }), 'merge');
    const imported = (await db.accounts.toArray()).find((account) =>
      account.handle.startsWith('a_'),
    )!;
    const importedReply = (await db.posts.where('accountId').equals(imported.id).toArray()).find(
      (post) => post.body === reply.body,
    );
    expect(importedReply?.replyToId).toBeUndefined();
    const importedPoll = (await db.polls.toArray()).find((poll) => poll.id !== pollPost.pollId);
    expect(importedPoll?.postId).toBeDefined();
    expect((await db.pollVotes.where('pollId').equals(importedPoll!.id).first())?.accountId).toBe(
      imported.id,
    );
  });
  it('rejects a backup with a missing reference before changing stored data', async () => {
    const a = await createAccount({ name: 'A', handle: 'a' });
    await createPost(a.id, 'Keep', defaultPrefs);
    const zip = await JSZip.loadAsync(await exportBackup());
    const data = JSON.parse(await zip.file('data.json')!.async('string'));
    data.posts[0].accountId = 'missing-account';
    zip.file('data.json', JSON.stringify(data));
    const damaged = await zip.generateAsync({ type: 'blob' });
    await expect(
      importBackup(new File([damaged], 'damaged.zip', { type: 'application/zip' }), 'replace'),
    ).rejects.toThrow(/参照先/);
    expect((await db.posts.toArray())[0].body).toBe('Keep');
  });
  it('deletes a post and its related media', async () => {
    const account = await createAccount({ name: 'A', handle: 'a' });
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'pixel.png', { type: 'image/png' });
    const post = await createPost(account.id, 'Photo', defaultPrefs, { files: [file] });
    const reply = await createPost(account.id, 'Reply', defaultPrefs, { replyToId: post.id });
    await db.accounts.update(account.id, { pinnedPostId: post.id });
    expect(await db.media.count()).toBe(1);
    await deletePost(post);
    expect(await db.posts.count()).toBe(1);
    expect(await db.media.count()).toBe(0);
    expect((await db.posts.get(reply.id))?.replyToId).toBeUndefined();
    expect((await db.accounts.get(account.id))?.pinnedPostId).toBeUndefined();
  });
  it('removes account-owned reactions, follows and messages', async () => {
    const a = await createAccount({ name: 'A', handle: 'a' }),
      b = await createAccount({ name: 'B', handle: 'b' });
    const post = await createPost(a.id, 'Hello', defaultPrefs);
    await toggleReaction('likes', b.id, post);
    await toggleFollow(b.id, a.id);
    const conversationId = await createConversation([a.id, b.id]);
    await sendMessage(conversationId, b.id, 'Hi');
    const listId = id();
    await db.lists.add({
      id: listId,
      accountId: b.id,
      name: 'List',
      description: '',
      createdAt: Date.now(),
    });
    await db.listMembers.add({ id: id(), listId, accountId: a.id });
    await deleteAccount(b.id);
    expect(await db.accounts.get(b.id)).toBeUndefined();
    expect(await db.likes.count()).toBe(0);
    expect(await db.follows.count()).toBe(0);
    expect(await db.messages.where('senderId').equals(b.id).count()).toBe(0);
    expect(await db.conversations.get(conversationId)).toBeUndefined();
    expect(await db.listMembers.where('listId').equals(listId).count()).toBe(0);
    const backup = await exportBackup();
    await importBackup(
      new File([backup], 'after-delete.zip', { type: 'application/zip' }),
      'replace',
    );
    expect(await db.accounts.count()).toBe(1);
  });
});
describe('simulation', () => {
  it('uses second-based normal intervals and guarantees fast view growth', () => {
    const normal = makeRules('normal');
    expect([normal.views.minInterval, normal.views.maxInterval]).toEqual([1, 5]);
    expect([normal.likes.minInterval, normal.likes.maxInterval]).toEqual([3, 20]);
    const fast = createSimulation('fast', Date.now());
    expect(fast.unit).toBe('seconds');
    expect(fast.targets.views).toBeGreaterThanOrEqual(4);
    expect(fast.nextAt.views! - fast.startedAt).toBeLessThan(5000);
  });
  it('formats profile values exactly and rejects unsafe counters', () => {
    expect(formatExactCount(95425, 'ja')).toBe('95,425');
    expect(formatExactCount(1000000, 'en')).toBe('1,000,000');
    expect(safeCount(Number.MAX_SAFE_INTEGER + 1)).toBeNull();
    expect(safeCount(-1)).toBeNull();
  });
  it('applies account custom rules to new posts and preserves thread links', async () => {
    const account = await createAccount({ name: 'A', handle: 'a' });
    const rules = makeRules('normal');
    rules.likes.minTarget = 9;
    rules.likes.maxTarget = 9;
    await db.accounts.update(account.id, { simMode: 'custom', simRules: rules });
    const root = await createPost(account.id, 'Root', defaultPrefs);
    const continuation = await createPost(account.id, 'Next', defaultPrefs, { threadId: root.id });
    expect(continuation.threadId).toBe(root.id);
    expect(continuation.sim.mode).toBe('custom');
    expect(continuation.sim.rules.likes.minTarget).toBe(9);
    expect(
      validateRules({ ...rules, likes: { ...rules.likes, minInterval: 20, maxInterval: 1 } }),
    ).toMatch(/最小間隔/);
  });
  it('persists target and seed, increments one metric per gradual tick, and keeps manual and actual counts separate', () => {
    const sim = createSimulation('normal', 1000);
    sim.targets = { likes: 2, replies: 0, reposts: 0, quotes: 0, bookmarks: 0, views: 3 };
    sim.nextAt = { likes: 2000, views: 3000 };
    const post = {
      id: 'p',
      accountId: 'a',
      body: '',
      createdAt: 1000,
      updatedAt: 1000,
      mediaIds: [],
      base: { ...zeroCounts(), likes: 5 },
      sim,
    };
    const first = advanceSimulation(post, 4000, 'gradual');
    expect(first).not.toBeNull();
    expect(first!.sim.increments.likes + first!.sim.increments.views).toBe(1);
    expect(post.sim.increments.likes).toBe(0);
    expect(displayedCounts(first!, { ...zeroCounts(), likes: 1 }).likes).toBe(
      6 + first!.sim.increments.likes,
    );
    expect(first!.sim.targets).toEqual(sim.targets);
  });
  it('does not increment stopped simulations', () => {
    const sim = createSimulation('normal', 1000);
    sim.status = 'paused';
    sim.nextAt.likes = 0;
    sim.targets.likes = 10;
    expect(
      advanceSimulation(
        {
          id: 'p',
          accountId: 'a',
          body: '',
          createdAt: 1000,
          updatedAt: 1000,
          mediaIds: [],
          base: zeroCounts(),
          sim,
        },
        Date.now(),
        'immediate',
        100,
      ),
    ).toBeNull();
  });
  it('uses one persisted scheduler state across concurrent ticks', async () => {
    const a = await createAccount({ name: 'A', handle: 'a' });
    const post = await createPost(a.id, 'simulated', defaultPrefs);
    post.sim.targets = { ...zeroCounts(), likes: 2 };
    post.sim.nextAt = { likes: Date.now() - 1000 };
    post.sim.rules.likes = {
      enabled: true,
      minInterval: 10,
      maxInterval: 10,
      minTarget: 2,
      maxTarget: 2,
      duration: 1440,
      delay: 0,
    };
    await db.posts.put(post);
    await Promise.all([runSimulationTick(defaultPrefs), runSimulationTick(defaultPrefs)]);
    const updated = await db.posts.get(post.id);
    expect(updated?.sim.increments.likes).toBe(1);
    expect(updated?.sim.targets.likes).toBe(2);
  });
});
