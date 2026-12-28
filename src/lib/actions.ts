import { db } from './db';
import { createSimulation } from './simulation';
import { makeRules } from './simulation-rules';
import { createFollowerState } from './follower-rules';
import { resolveMentionIds } from './mentions';
import {
  type Account,
  type AppPrefs,
  type Badge,
  type Counts,
  type Message,
  type Post,
  id,
  now,
  zeroCounts,
} from './model';

export async function createAccount(input: {
  name: string;
  handle: string;
  badge?: Badge;
  avatarShape?: 'round' | 'square';
  avatarRadius?: number;
  avatar?: File;
}) {
  const handle = input.handle.trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{1,20}$/.test(handle))
    throw new Error('ユーザーIDは半角英数字と _ を20文字以内で入力してください。');
  if (!input.name.trim()) throw new Error('表示名を入力してください。');
  if (input.avatar) validateFile(input.avatar);
  if (await db.accounts.where('handle').equals(handle).first())
    throw new Error('このユーザーIDは使用されています。');
  const time = now();
  const account: Account = {
    id: id(),
    name: input.name.trim(),
    handle,
    bio: '',
    location: '',
    website: '',
    birthday: '',
    createdAt: time,
    updatedAt: time,
    badge: input.badge ?? 'none',
    avatarShape: input.avatarShape ?? 'round',
    avatarRadius: input.avatarRadius ?? 12,
    mutedIds: [],
    blockedIds: [],
    followerSim: createFollowerState(time),
  };
  await db.transaction('rw', [db.accounts, db.media], async () => {
    await db.accounts.add(account);
    if (input.avatar) account.avatarMediaId = await saveMedia(input.avatar, account.id);
    await db.accounts.put(account);
  });
  return account;
}
function validateFile(file: File) {
  if (!/^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm))$/.test(file.type))
    throw new Error('PNG、JPEG、GIF、WebP、MP4、WebMのみ添付できます。');
  if (file.size > 30 * 1024 * 1024) throw new Error('ファイルは30MB以下にしてください。');
}
export async function saveMedia(file: File, ownerId: string, postId?: string, messageId?: string) {
  validateFile(file);
  const mediaId = id();
  await db.media.add({
    id: mediaId,
    ownerId,
    postId,
    messageId,
    blob: file,
    mime: file.type,
    name: file.name,
    createdAt: now(),
  });
  return mediaId;
}
export async function createPost(
  accountId: string,
  body: string,
  prefs: AppPrefs,
  options: {
    files?: File[];
    replyToId?: string;
    quoteId?: string;
    scheduledAt?: number;
    poll?: { options: string[]; closesAt: number };
    threadId?: string;
  } = {},
) {
  if (!body.trim() && !options.files?.length && !options.poll)
    throw new Error('投稿内容を入力してください。');
  if (body.length > prefs.maxPostLength)
    throw new Error(`投稿は${prefs.maxPostLength}文字以内にしてください。`);
  if ((options.files?.length ?? 0) > 4) throw new Error('メディアは最大4件です。');
  for (const file of options.files ?? []) validateFile(file);
  if (options.poll && options.poll.options.filter(Boolean).length < 2)
    throw new Error('投票には2つ以上の選択肢が必要です。');
  const account = await db.accounts.get(accountId);
  if (!account) throw new Error('アカウントが見つかりません。');
  const time = now(),
    postId = id();
  const selectedMode = account.simMode ?? prefs.simMode;
  const mentionIds = resolveMentionIds(body, await db.accounts.toArray());
  const sim = createSimulation(
    selectedMode,
    options.scheduledAt ?? time,
    selectedMode === 'custom'
      ? account.simMode === 'custom'
        ? (account.simRules ?? makeRules('custom'))
        : (prefs.customRules ?? makeRules('custom'))
      : undefined,
  );
  sim.source = account.simMode === undefined ? 'global' : 'account';
  const post: Post = {
    id: postId,
    accountId,
    body: body.trim(),
    mentionIds,
    createdAt: time,
    updatedAt: time,
    scheduledAt: options.scheduledAt,
    replyToId: options.replyToId,
    quoteId: options.quoteId,
    threadId: options.threadId,
    mediaIds: [],
    base: zeroCounts(),
    sim,
  };
  await db.transaction('rw', [db.posts, db.media, db.polls], async () => {
    await db.posts.add(post);
    for (const file of options.files ?? [])
      post.mediaIds.push(await saveMedia(file, accountId, postId));
    if (options.poll) {
      post.pollId = id();
      await db.polls.add({ id: post.pollId, postId, ...options.poll });
    }
    await db.posts.put(post);
  });
  if (options.replyToId) {
    const parent = await db.posts.get(options.replyToId);
    if (parent && parent.accountId !== accountId)
      await notify(parent.accountId, accountId, 'reply', { postId, text: post.body.slice(0, 240) });
  }
  if (options.quoteId) {
    const parent = await db.posts.get(options.quoteId);
    if (parent && parent.accountId !== accountId)
      await notify(parent.accountId, accountId, 'quote', { postId, text: post.body.slice(0, 240) });
  }
  for (const mentionedId of new Set(Object.values(mentionIds)))
    if (mentionedId !== accountId)
      await notify(mentionedId, accountId, 'mention', { postId, text: post.body.slice(0, 240) });
  return post;
}
export async function notify(
  accountId: string,
  actorId: string | undefined,
  type: Parameters<typeof db.notifications.add>[0]['type'],
  extra: { postId?: string; conversationId?: string; messageId?: string; text?: string } = {},
) {
  if (accountId === actorId) return;
  const eventKey = type === 'dm' ? extra.messageId : type === 'follow' ? actorId : extra.postId;
  const notificationId = eventKey
    ? `local:${type}:${accountId}:${actorId ?? ''}:${eventKey}`
    : id();
  try {
    await db.notifications.add({
      id: notificationId,
      accountId,
      actorId,
      type,
      ...extra,
      createdAt: now(),
      read: false,
    });
  } catch (error) {
    if ((error as { name?: string }).name !== 'ConstraintError') throw error;
  }
}
export async function toggleReaction(
  table: 'likes' | 'reposts' | 'bookmarks',
  accountId: string,
  post: Post,
) {
  const store = db[table];
  const existing = await store.where('[accountId+postId]').equals([accountId, post.id]).first();
  if (existing) {
    await store.delete(existing.id);
    if (table !== 'bookmarks')
      await db.notifications.delete(
        `local:${table === 'likes' ? 'like' : 'repost'}:${post.accountId}:${accountId}:${post.id}`,
      );
  } else {
    await store.add({ id: id(), accountId, postId: post.id, createdAt: now() });
    if (table !== 'bookmarks')
      await notify(post.accountId, accountId, table === 'likes' ? 'like' : 'repost', {
        postId: post.id,
        text: post.body.slice(0, 240),
      });
  }
  return !existing;
}
export async function toggleFollow(followerId: string, followingId: string) {
  if (followerId === followingId) return false;
  const existing = await db.follows
    .where('[followerId+followingId]')
    .equals([followerId, followingId])
    .first();
  if (existing) {
    await db.follows.delete(existing.id);
    await db.notifications.delete(`local:follow:${followingId}:${followerId}:${followerId}`);
  } else {
    await db.follows.add({ id: id(), followerId, followingId, createdAt: now() });
    await notify(followingId, followerId, 'follow');
  }
  return !existing;
}
export async function createConversation(members: string[], name = '') {
  const unique = [...new Set(members)];
  if (unique.length < 2) throw new Error('相手を選択してください。');
  const entries = await db.conversationMembers.where('accountId').equals(unique[0]).toArray();
  for (const entry of entries) {
    const other = await db.conversationMembers
      .where('conversationId')
      .equals(entry.conversationId)
      .toArray();
    if (other.length === unique.length && other.every((m) => unique.includes(m.accountId)))
      return entry.conversationId;
  }
  const conversationId = id(),
    time = now();
  await db.conversations.add({
    id: conversationId,
    name,
    createdAt: time,
    updatedAt: time,
    mutedBy: [],
    deletedBy: [],
  });
  await db.conversationMembers.bulkAdd(
    unique.map((accountId) => ({ id: id(), conversationId, accountId, lastReadAt: time })),
  );
  return conversationId;
}
export async function sendMessage(
  conversationId: string,
  senderId: string,
  body: string,
  files: File[] = [],
  replyToId?: string,
) {
  if (!body.trim() && !files.length) throw new Error('メッセージを入力してください。');
  const members = await db.conversationMembers
    .where('conversationId')
    .equals(conversationId)
    .toArray();
  if (!members.some((m) => m.accountId === senderId))
    throw new Error('この会話には参加していません。');
  const conversation = await db.conversations.get(conversationId);
  const time = Math.max(now(), (conversation?.updatedAt ?? 0) + 1),
    messageId = id();
  const message: Message = {
    id: messageId,
    conversationId,
    senderId,
    body: body.trim(),
    mentionIds: resolveMentionIds(body, await db.accounts.toArray()),
    mediaIds: [],
    replyToId,
    createdAt: time,
    updatedAt: time,
  };
  for (const file of files)
    message.mediaIds.push(await saveMedia(file, senderId, undefined, messageId));
  await db.messages.add(message);
  await db.conversations.update(conversationId, { updatedAt: time, deletedBy: [] });
  await db.conversationMembers
    .where('[conversationId+accountId]')
    .equals([conversationId, senderId])
    .modify({ lastReadAt: time });
  for (const member of members)
    if (member.accountId !== senderId && !conversation?.mutedBy.includes(member.accountId))
      await notify(member.accountId, senderId, 'dm', {
        conversationId,
        messageId,
        text: message.body.slice(0, 240),
      });
  return message;
}
export async function deleteMessage(messageId: string, accountId: string) {
  await db.transaction('rw', [db.messages, db.media, db.messageReactions], async () => {
    const message = await db.messages.get(messageId);
    if (!message || message.senderId !== accountId) return;
    await db.messages.delete(messageId);
    await db.media.where('messageId').equals(messageId).delete();
    await db.messageReactions.where('messageId').equals(messageId).delete();
    await db.messages
      .filter((other) => other.replyToId === messageId)
      .modify({ replyToId: undefined });
  });
}
export async function deletePost(post: Post) {
  await db.transaction(
    'rw',
    [
      db.posts,
      db.accounts,
      db.media,
      db.likes,
      db.reposts,
      db.bookmarks,
      db.polls,
      db.pollVotes,
      db.reminders,
      db.notifications,
      db.followerEvents,
    ],
    async () => {
      await db.posts.delete(post.id);
      for (const field of ['replyToId', 'threadId'] as const)
        await db.posts
          .where(field)
          .equals(post.id)
          .modify({ [field]: undefined });
      await db.accounts.toCollection().modify((account) => {
        if (account.pinnedPostId === post.id) delete account.pinnedPostId;
        if (account.followerSim) {
          delete account.followerSim.earnedByPost[post.id];
          delete account.followerSim.observedScores[post.id];
        }
      });
      await db.followerEvents.where('postId').equals(post.id).modify({ postId: undefined });
      await db.media.where('postId').equals(post.id).delete();
      await db.likes.where('postId').equals(post.id).delete();
      await db.reposts.where('postId').equals(post.id).delete();
      await db.bookmarks.where('postId').equals(post.id).delete();
      await db.reminders.where('postId').equals(post.id).delete();
      // Keep notifications and quote references so their UI can explain a deleted target.
      const poll = await db.polls.where('postId').equals(post.id).first();
      if (poll) {
        await db.pollVotes.where('pollId').equals(poll.id).delete();
        await db.polls.delete(poll.id);
      }
    },
  );
}
export async function deleteAccount(accountId: string) {
  const posts = await db.posts.where('accountId').equals(accountId).toArray();
  for (const post of posts) await deletePost(post);
  await db.transaction(
    'rw',
    [
      db.accounts,
      db.media,
      db.likes,
      db.reposts,
      db.bookmarks,
      db.bookmarkFolders,
      db.follows,
      db.notifications,
      db.drafts,
      db.lists,
      db.listMembers,
      db.reminders,
      db.searchHistory,
      db.conversations,
      db.conversationMembers,
      db.messages,
      db.messageReactions,
      db.pollVotes,
      db.followerEvents,
    ],
    async () => {
      const ownedLists = await db.lists.where('accountId').equals(accountId).primaryKeys();
      const memberships = await db.conversationMembers
        .where('accountId')
        .equals(accountId)
        .toArray();
      const sentMessages = await db.messages.where('senderId').equals(accountId).toArray();
      for (const listId of ownedLists) await db.listMembers.where('listId').equals(listId).delete();
      for (const message of sentMessages) {
        await db.media.where('messageId').equals(message.id).delete();
        await db.messageReactions.where('messageId').equals(message.id).delete();
        await db.messages
          .filter((other) => other.replyToId === message.id)
          .modify({ replyToId: undefined });
      }
      await db.accounts.delete(accountId);
      await db.accounts.toCollection().modify((other) => {
        other.mutedIds = other.mutedIds.filter((id) => id !== accountId);
        other.blockedIds = other.blockedIds.filter((id) => id !== accountId);
      });
      await db.media.where('ownerId').equals(accountId).delete();
      for (const table of [
        db.likes,
        db.reposts,
        db.bookmarks,
        db.notifications,
        db.drafts,
        db.bookmarkFolders,
        db.lists,
        db.reminders,
        db.searchHistory,
        db.followerEvents,
      ])
        await table.where('accountId').equals(accountId).delete();
      await db.follows.where('followerId').equals(accountId).delete();
      await db.follows.where('followingId').equals(accountId).delete();
      await db.conversationMembers.where('accountId').equals(accountId).delete();
      await db.messages.where('senderId').equals(accountId).delete();
      await db.pollVotes.where('accountId').equals(accountId).delete();
      await db.listMembers.where('accountId').equals(accountId).delete();
      await db.messageReactions.where('accountId').equals(accountId).delete();
      await db.notifications.filter((notification) => notification.actorId === accountId).delete();
      for (const member of memberships) {
        const conversationId = member.conversationId;
        const remaining = await db.conversationMembers
          .where('conversationId')
          .equals(conversationId)
          .count();
        if (remaining < 2) {
          const remainingMessages = await db.messages
            .where('conversationId')
            .equals(conversationId)
            .toArray();
          for (const message of remainingMessages) {
            await db.media.where('messageId').equals(message.id).delete();
            await db.messageReactions.where('messageId').equals(message.id).delete();
          }
          await db.messages.where('conversationId').equals(conversationId).delete();
          await db.conversationMembers.where('conversationId').equals(conversationId).delete();
          await db.notifications
            .filter((notification) => notification.conversationId === conversationId)
            .delete();
          await db.conversations.delete(conversationId);
        } else {
          const conversation = await db.conversations.get(conversationId);
          if (conversation)
            await db.conversations.update(conversationId, {
              mutedBy: conversation.mutedBy.filter((id) => id !== accountId),
              deletedBy: conversation.deletedBy.filter((id) => id !== accountId),
            });
        }
      }
    },
  );
}
export function formatCount(value: number, language: 'ja' | 'en') {
  const compact = (divisor: number, decimals: number, unit: string) => {
    const factor = 10 ** decimals;
    const amount = Math.floor((value / divisor) * factor) / factor;
    return `${new Intl.NumberFormat(language === 'ja' ? 'ja-JP' : 'en-US', {
      maximumFractionDigits: decimals,
    }).format(amount)}${unit}`;
  };
  if (language === 'ja') {
    if (value >= 100_000_000) return compact(100_000_000, value < 1_000_000_000 ? 1 : 0, '億');
    if (value >= 10_000) return compact(10_000, value < 1_000_000 ? 1 : 0, '万');
  } else {
    if (value >= 1_000_000_000) return compact(1_000_000_000, 1, 'B');
    if (value >= 1_000_000) return compact(1_000_000, 1, 'M');
    if (value >= 1_000) return compact(1_000, 1, 'K');
  }
  return formatExactCount(value, language);
}
export function formatExactCount(value: number, language: 'ja' | 'en') {
  return new Intl.NumberFormat(language === 'ja' ? 'ja-JP' : 'en-US').format(value);
}
export function safeCount(value: number) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}
export function safeUrl(value: string) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.toString() : '';
  } catch {
    return '';
  }
}
export function clampCounts(input: Partial<Counts>): Counts {
  return Object.fromEntries(
    Object.keys(zeroCounts()).map((k) => [
      k,
      Math.max(0, Math.floor(Number(input[k as keyof Counts]) || 0)),
    ]),
  ) as Counts;
}
