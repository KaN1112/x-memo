export type Badge = 'none' | 'blue' | 'gold' | 'gray';
export type Theme = 'light' | 'dim' | 'black';
export type Metric = 'likes' | 'replies' | 'reposts' | 'quotes' | 'bookmarks' | 'views';
export const metrics: Metric[] = ['likes', 'replies', 'reposts', 'quotes', 'bookmarks', 'views'];
export type Counts = Record<Metric, number>;
export const zeroCounts = (): Counts => ({
  likes: 0,
  replies: 0,
  reposts: 0,
  quotes: 0,
  bookmarks: 0,
  views: 0,
});
import type { SimMode } from './modes';
export type { SimMode } from './modes';
export type CatchUp = 'immediate' | 'gradual' | 'foreground';
export type EngagementStrategy = 'preset' | 'followers' | 'hybrid';
export type Popularity = 'quiet' | 'normal' | 'popular' | 'buzz' | 'mega';
export interface AudienceTuning {
  reachMin: number;
  reachMax: number;
  likesMin: number;
  likesMax: number;
  repostsMin: number;
  repostsMax: number;
  repliesMin: number;
  repliesMax: number;
  quotesMin: number;
  quotesMax: number;
  bookmarksMin: number;
  bookmarksMax: number;
  followersMin: number;
  followersMax: number;
}
export const defaultAudienceTuning: AudienceTuning = {
  reachMin: 0.3,
  reachMax: 3,
  likesMin: 0.01,
  likesMax: 0.08,
  repostsMin: 0.03,
  repostsMax: 0.25,
  repliesMin: 0.005,
  repliesMax: 0.08,
  quotesMin: 0.002,
  quotesMax: 0.05,
  bookmarksMin: 0.02,
  bookmarksMax: 0.2,
  followersMin: 0.0001,
  followersMax: 0.003,
};
export type FollowerMode = SimMode;
export interface FollowerRules {
  acquisitionChance: number;
  minInterval: number;
  maxInterval: number;
  maxPerPost: number;
  maxPerDay: number;
  duration: number;
  coupling: number;
  naturalDecrease: boolean;
  decreaseChance: number;
}
export interface FollowerState {
  mode: FollowerMode;
  linked: boolean;
  naturalDecrease: boolean;
  status: 'running' | 'paused' | 'stopped';
  rules: FollowerRules;
  customRules?: FollowerRules;
  effectiveMode: FollowerMode;
  randomMode: Exclude<FollowerMode, 'random' | 'custom' | 'off'>;
  seed: number;
  startedAt: number;
  updatedAt: number;
  nextAt: number;
  increments: number;
  manualOffset: number;
  localFollowOffset: number;
  earnedByPost: Record<string, number>;
  observedScores: Record<string, number>;
}
export interface FollowerEvent {
  id: string;
  accountId: string;
  postId?: string;
  delta: number;
  createdAt: number;
}
export type Trend = 'quiet' | 'slow' | 'average' | 'popular' | 'viral' | 'late';
export interface SimRule {
  enabled: boolean;
  minInterval: number;
  maxInterval: number;
  minTarget: number;
  maxTarget: number;
  duration: number;
  delay: number;
}
export type SimRules = Record<Metric, SimRule>;
export interface SimState {
  /** Legacy records without this field used minutes; new records use seconds. */
  unit?: 'seconds';
  enabled: boolean;
  strategy?: EngagementStrategy;
  followerSnapshot?: number;
  reactionRate?: number;
  popularity?: Popularity;
  popularityMultiplier?: number;
  allowSerendipity?: boolean;
  audienceTuning?: AudienceTuning;
  elapsedMs?: number;
  mode: SimMode;
  actualMode?: Exclude<SimMode, 'random'>;
  source?: 'global' | 'account' | 'post' | 'legacy';
  configVersion?: number;
  megaBalanceVersion?: number;
  customRules?: SimRules;
  carry?: Counts;
  followerTarget?: number;
  status: 'waiting' | 'running' | 'paused' | 'stopped' | 'completed' | 'off' | 'error';
  startedAt: number;
  updatedAt: number;
  nextAt: Partial<Record<Metric, number>>;
  increments: Counts;
  targets: Counts;
  speeds: Counts;
  trend: Trend;
  seed: number;
  rules: SimRules;
}
export interface Account {
  id: string;
  handle: string;
  name: string;
  bio: string;
  bioMentionIds?: Record<string, string>;
  location: string;
  website: string;
  birthday: string;
  createdAt: number;
  updatedAt: number;
  avatarMediaId?: string;
  headerMediaId?: string;
  badge: Badge;
  /** Another local account representing a simulated affiliation. */
  affiliationAccountId?: string;
  /** Show this account's own organization badge, independently of membership. */
  showOwnOrganizationBadge?: boolean;
  /** Optional dedicated image shared by this organization and its members. */
  organizationBadgeMediaId?: string;
  avatarShape: 'round' | 'square';
  avatarRadius: number;
  followingBase?: number;
  followersBase?: number;
  followerSim?: FollowerState;
  postsBase?: number;
  category?: string;
  profileColor?: string;
  avatarCrop?: { zoom: number; x: number; y: number };
  headerCrop?: { zoom: number; x: number; y: number };
  pinnedPostId?: string;
  simMode?: SimMode;
  simRules?: SimRules;
  simStrategy?: EngagementStrategy;
  reactionRate?: number;
  allowSerendipity?: boolean;
  mutedIds: string[];
  blockedIds: string[];
}
export interface Post {
  id: string;
  accountId: string;
  body: string;
  mentionIds?: Record<string, string>;
  createdAt: number;
  updatedAt: number;
  scheduledAt?: number;
  replyToId?: string;
  quoteId?: string;
  threadId?: string;
  pollId?: string;
  mediaIds: string[];
  base: Counts;
  countOverrides?: Partial<Record<Metric, CountOverride>>;
  sim: SimState;
  archived?: boolean;
  category?: string;
  tags?: string[];
  checklist?: { id: string; text: string; done: boolean }[];
}
export interface CountOverride {
  value: number;
  simAtSet: number;
  actualAtSet: number;
}
export interface Media {
  id: string;
  ownerId: string;
  postId?: string;
  messageId?: string;
  blob: Blob;
  mime: string;
  name: string;
  createdAt: number;
}
export interface ReactionRecord {
  id: string;
  accountId: string;
  postId: string;
  createdAt: number;
}
export interface Bookmark extends ReactionRecord {
  folderId?: string;
}
export interface Follow {
  id: string;
  followerId: string;
  followingId: string;
  createdAt: number;
}
export interface Conversation {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  mutedBy: string[];
  deletedBy: string[];
}
export interface ConversationMember {
  id: string;
  conversationId: string;
  accountId: string;
  lastReadAt: number;
}
export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  mentionIds?: Record<string, string>;
  mediaIds: string[];
  replyToId?: string;
  createdAt: number;
  updatedAt: number;
}
export interface Notification {
  id: string;
  accountId: string;
  actorId?: string;
  type: 'like' | 'repost' | 'quote' | 'reply' | 'mention' | 'follow' | 'dm' | 'reminder';
  postId?: string;
  conversationId?: string;
  messageId?: string;
  text?: string;
  createdAt: number;
  read: boolean;
}
export interface Draft {
  id: string;
  accountId: string;
  body: string;
  mediaIds: string[];
  updatedAt: number;
}
export interface Poll {
  id: string;
  postId: string;
  options: string[];
  closesAt: number;
}
export interface PollVote {
  id: string;
  pollId: string;
  accountId: string;
  option: number;
}
export interface List {
  id: string;
  accountId: string;
  name: string;
  description: string;
  createdAt: number;
}
export interface ListMember {
  id: string;
  listId: string;
  accountId: string;
}
export interface Reminder {
  id: string;
  accountId: string;
  postId: string;
  dueAt: number;
  fired: boolean;
}
export interface Setting {
  id: string;
  value: unknown;
}
export interface BookmarkFolder {
  id: string;
  accountId: string;
  name: string;
}
export interface LocalTrend {
  id: string;
  name: string;
  count: number;
  manual: boolean;
}
export interface SearchHistory {
  id: string;
  accountId: string;
  query: string;
  createdAt: number;
}
export interface AppPrefs {
  theme: Theme;
  accent: string;
  fontScale: number;
  language: 'ja' | 'en';
  syncSystem: boolean;
  maxPostLength: number;
  catchUp: CatchUp;
  simMode: SimMode;
  simStrategy?: EngagementStrategy;
  allowSerendipity?: boolean;
  audienceTuning?: AudienceTuning;
  customRules?: SimRules;
}
export const defaultPrefs: AppPrefs = {
  theme: 'light',
  accent: '#1d9bf0',
  fontScale: 1,
  language: 'ja',
  syncSystem: false,
  maxPostLength: 280,
  catchUp: 'gradual',
  simMode: 'normal',
  simStrategy: 'preset',
  allowSerendipity: true,
};
export const id = () => crypto.randomUUID();
export const now = () => Date.now();
