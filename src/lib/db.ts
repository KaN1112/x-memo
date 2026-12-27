import Dexie, { type Table } from 'dexie';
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
  constructor() {
    super('xmemo');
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
  }
}
export const db = new XmemoDB();
