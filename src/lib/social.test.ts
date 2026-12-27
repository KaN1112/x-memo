import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from './db';
import { createAccount, createPost, deletePost, toggleFollow, toggleReaction } from './actions';
import { defaultPrefs } from './model';
import { exportBackup, importBackup } from './backup';

beforeEach(async () => {
  for (const table of db.tables) await table.clear();
});

it('keeps quote and mention identity after the referenced post or handle changes', async () => {
  const alice = await createAccount({ name: 'Alice', handle: 'alice_quote' });
  const bob = await createAccount({ name: 'Bob', handle: 'bob_quote' });
  const original = await createPost(alice.id, 'Original', defaultPrefs);
  const quote = await createPost(bob.id, 'Look @alice_quote', defaultPrefs, {
    quoteId: original.id,
  });
  expect(quote.quoteId).toBe(original.id);
  expect(quote.mentionIds?.alice_quote).toBe(alice.id);
  expect(
    (await db.notifications.where('accountId').equals(alice.id).toArray())
      .map((n) => n.type)
      .sort(),
  ).toEqual(['mention', 'quote']);
  await db.accounts.update(alice.id, { handle: 'alice_new' });
  await deletePost(original);
  expect((await db.posts.get(quote.id))?.quoteId).toBe(original.id);
  const backup = await exportBackup();
  await importBackup(new File([backup], 'quote.zip', { type: 'application/zip' }), 'replace');
  expect((await db.posts.get(quote.id))?.quoteId).toBe(original.id);
  expect((await db.posts.get(quote.id))?.mentionIds?.alice_quote).toBe(alice.id);
});

it('deduplicates local follow and reaction notifications and removes canceled events', async () => {
  const alice = await createAccount({ name: 'Alice', handle: 'alice_notify' });
  const bob = await createAccount({ name: 'Bob', handle: 'bob_notify' });
  const post = await createPost(alice.id, 'Notice', defaultPrefs);
  await toggleReaction('likes', bob.id, post);
  await toggleReaction('likes', bob.id, post);
  await toggleReaction('likes', bob.id, post);
  await toggleFollow(bob.id, alice.id);
  await toggleFollow(bob.id, alice.id);
  await toggleFollow(bob.id, alice.id);
  const notifications = await db.notifications.where('accountId').equals(alice.id).toArray();
  expect(notifications.filter((n) => n.type === 'like')).toHaveLength(1);
  expect(notifications.filter((n) => n.type === 'follow')).toHaveLength(1);
});
