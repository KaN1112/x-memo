import Dexie, { type Table } from 'dexie';
import { makeRules, rebalanceMegaSimulation, upgradeLegacySimulation } from './simulation-rules';
import { createFollowerState } from './follower-rules';
import { parseMode } from './modes';
import { zeroCounts } from './model';
import type {
  Account,
  Post,
  Media,
  ReactionRecord,
  Bookmark,
  Follow,
  Conversation,
  ConversationMember,
  Message,
  Notification,
  Draft,
  Poll,
  PollVote,
  List,
  ListMember,
  Reminder,
  Setting,
  BookmarkFolder,
  LocalTrend,
  SearchHistory,
  FollowerEvent,
} from './model';

export class XmemoDB extends Dexie {
  accounts!: Table<Account, string>;
  posts!: Table<Post, string>;
  media!: Table<Media, string>;
  likes!: Table<ReactionRecord, string>;
  reposts!: Table<ReactionRecord, string>;
  bookmarks!: Table<Bookmark, string>;
  bookmarkFolders!: Table<BookmarkFolder, string>;
  follows!: Table<Follow, string>;
  conversations!: Table<Conversation, string>;
  conversationMembers!: Table<ConversationMember, string>;
  messages!: Table<Message, string>;
  messageReactions!: Table<
    { id: string; messageId: string; accountId: string; emoji: string },
    string
  >;
  notifications!: Table<Notification, string>;
  drafts!: Table<Draft, string>;
  polls!: Table<Poll, string>;
  pollVotes!: Table<PollVote, string>;
  lists!: Table<List, string>;
  listMembers!: Table<ListMember, string>;
  trends!: Table<LocalTrend, string>;
  settings!: Table<Setting, string>;
  reminders!: Table<Reminder, string>;
  searchHistory!: Table<SearchHistory, string>;
  followerEvents!: Table<FollowerEvent, string>;
  constructor(name = 'xmemo') {
    super(name);
    this.version(1).stores({
      accounts: 'id, &handle, createdAt',
      posts: 'id, accountId, createdAt, scheduledAt, replyToId, quoteId, threadId',
      media: 'id, ownerId, postId, messageId',
      likes: 'id, &[accountId+postId], postId',
      reposts: 'id, &[accountId+postId], postId',
      bookmarks: 'id, &[accountId+postId], accountId, postId, folderId',
      bookmarkFolders: 'id, accountId',
      follows: 'id, &[followerId+followingId], followerId, followingId',
      conversations: 'id, updatedAt',
      conversationMembers: 'id, &[conversationId+accountId], accountId, conversationId',
      messages: 'id, conversationId, senderId, createdAt',
      messageReactions: 'id, &[messageId+accountId+emoji], messageId',
      notifications: 'id, accountId, createdAt, read',
      drafts: 'id, accountId',
      polls: 'id, postId',
      pollVotes: 'id, &[pollId+accountId]',
      lists: 'id, accountId',
      listMembers: 'id, listId, accountId',
      trends: 'id, name',
      settings: 'id',
      reminders: 'id, accountId, dueAt, fired',
      searchHistory: 'id, accountId, createdAt',
    });
    this.version(2)
      .stores({
        posts: 'id, accountId, createdAt, scheduledAt, replyToId, quoteId, threadId, archived',
      })
      .upgrade(async (tx) => {
        await tx
          .table('posts')
          .toCollection()
          .modify((post) => {
            post.base ??= { likes: 0, replies: 0, reposts: 0, quotes: 0, bookmarks: 0, views: 0 };
          });
      });
    this.version(3).stores({
      posts:
        'id, accountId, createdAt, scheduledAt, replyToId, quoteId, threadId, archived, sim.status',
    });
    this.version(4).stores({
      likes: 'id, &[accountId+postId], accountId, postId',
      reposts: 'id, &[accountId+postId], accountId, postId',
      reminders: 'id, accountId, postId, dueAt, fired',
      pollVotes: 'id, &[pollId+accountId], pollId, accountId',
      listMembers: 'id, listId, accountId',
      messageReactions: 'id, &[messageId+accountId+emoji], messageId, accountId',
    });
    this.version(5)
      .stores({
        posts:
          'id, accountId, createdAt, scheduledAt, replyToId, quoteId, threadId, archived, sim.status',
        accounts: 'id, &handle, createdAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table<Account, string>('accounts')
          .toCollection()
          .modify((account) => {
            if (!account.simRules) return;
            for (const rule of Object.values(account.simRules)) {
              rule.minInterval *= 60;
              rule.maxInterval *= 60;
              rule.duration *= 60;
              rule.delay *= 60;
            }
          });
        await tx
          .table<Post, string>('posts')
          .toCollection()
          .modify((post) => {
            if (!post.sim) {
              post.sim = {
                unit: 'seconds',
                enabled: false,
                mode: 'off',
                status: 'stopped',
                startedAt: post.createdAt,
                updatedAt: post.updatedAt,
                nextAt: {},
                increments: zeroCounts(),
                targets: zeroCounts(),
                speeds: zeroCounts(),
                trend: 'quiet',
                seed: 0,
                rules: makeRules('off'),
              };
              return;
            }
            if (post.sim.unit === 'seconds') return;
            const sim = post.sim;
            if (sim.mode === 'custom') {
              for (const rule of Object.values(sim.rules)) {
                rule.minInterval *= 60;
                rule.maxInterval *= 60;
                rule.duration *= 60;
                rule.delay *= 60;
              }
            } else {
              sim.rules = makeRules(sim.mode);
              if (sim.mode === 'fast') sim.targets.views = Math.max(4, sim.targets.views);
              if (sim.status === 'running') {
                const time = Date.now();
                for (const metric of Object.keys(sim.nextAt) as (keyof typeof sim.nextAt)[]) {
                  if (sim.increments[metric] < sim.targets[metric])
                    sim.nextAt[metric] = time + sim.rules[metric].minInterval * 1000;
                }
              }
            }
            sim.unit = 'seconds';
          });
      });
    this.version(6)
      .stores({
        followerEvents: 'id, accountId, createdAt, postId, [accountId+createdAt]',
      })
      .upgrade(async (tx) => {
        await tx
          .table<Account, string>('accounts')
          .toCollection()
          .modify((account) => {
            account.followerSim ??= createFollowerState();
          });
      });
    this.version(7)
      .stores({})
      .upgrade(async (tx) => {
        await tx
          .table<Post, string>('posts')
          .toCollection()
          .modify((post) => {
            if (post.sim) upgradeLegacySimulation(post.sim);
          });
      });
    this.version(8)
      .stores({})
      .upgrade(async (tx) => {
        await tx
          .table<Account, string>('accounts')
          .toCollection()
          .modify((account) => {
            if (account.simMode !== undefined) account.simMode = parseMode(account.simMode);
            if (account.followerSim) {
              account.followerSim.mode = parseMode(account.followerSim.mode);
              account.followerSim.effectiveMode = parseMode(account.followerSim.effectiveMode);
              account.followerSim.randomMode = parseMode(
                account.followerSim.randomMode,
              ) as typeof account.followerSim.randomMode;
            }
          });
      });
    this.version(9)
      .stores({})
      .upgrade(async (tx) => {
        const time = Date.now();
        await tx
          .table<Post, string>('posts')
          .toCollection()
          .modify((post) => {
            if (post.sim) rebalanceMegaSimulation(post.sim, time);
          });
      });
    this.version(10).stores({
      accounts: 'id, &handle, createdAt, affiliationAccountId',
    });
    this.version(11)
      .stores({})
      .upgrade(async (tx) => {
        const time = Date.now();
        await tx
          .table<Post, string>('posts')
          .toCollection()
          .modify((post) => {
            if (post.sim) rebalanceMegaSimulation(post.sim, time);
          });
      });
  }
}
export const db = new XmemoDB();
