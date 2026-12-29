import JSZip from 'jszip';
import { z } from 'zod';
import { db } from './db';
import { defaultPrefs, id, metrics, type Account, type AppPrefs, type Post } from './model';
import { makeRules, rebalanceMegaSimulation, upgradeLegacySimulation } from './simulation-rules';
import { SIM_MODES, parseMode } from './modes';
import { createFollowerState } from './follower-rules';
import { validateAudienceTuning } from './audience-simulation';
import { validateAffiliations } from './affiliations';
const tableNames = [
  'accounts',
  'posts',
  'media',
  'likes',
  'reposts',
  'bookmarks',
  'bookmarkFolders',
  'follows',
  'followerEvents',
  'conversations',
  'conversationMembers',
  'messages',
  'messageReactions',
  'notifications',
  'drafts',
  'polls',
  'pollVotes',
  'lists',
  'listMembers',
  'trends',
  'settings',
  'reminders',
  'searchHistory',
] as const;
const dataSchema = z.record(z.string(), z.array(z.object({ id: z.string().min(1) }).passthrough()));
const ruleSchema = z.object({
  enabled: z.boolean(),
  minInterval: z.number().int().nonnegative(),
  maxInterval: z.number().int().nonnegative(),
  minTarget: z.number().int().nonnegative(),
  maxTarget: z.number().int().nonnegative(),
  duration: z.number().int().nonnegative(),
  delay: z.number().int().nonnegative(),
});
const rulesSchema = z.object({
  likes: ruleSchema,
  replies: ruleSchema,
  reposts: ruleSchema,
  quotes: ruleSchema,
  bookmarks: ruleSchema,
  views: ruleSchema,
});
const audienceTuningSchema = z
  .object({
    reachMin: z.number(),
    reachMax: z.number(),
    likesMin: z.number(),
    likesMax: z.number(),
    repostsMin: z.number(),
    repostsMax: z.number(),
    repliesMin: z.number(),
    repliesMax: z.number(),
    quotesMin: z.number(),
    quotesMax: z.number(),
    bookmarksMin: z.number(),
    bookmarksMax: z.number(),
    followersMin: z.number(),
    followersMax: z.number(),
  })
  .refine((tuning) => validateAudienceTuning(tuning) === null);
const prefsSchema = z.object({
  theme: z.enum(['light', 'dim', 'black']),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  fontScale: z.number().min(0.8).max(1.25),
  language: z.enum(['ja', 'en']),
  syncSystem: z.boolean(),
  maxPostLength: z.number().int().positive(),
  catchUp: z.enum(['immediate', 'gradual', 'foreground']),
  simMode: z.enum(
    SIM_MODES.map((mode) => mode.id) as [
      (typeof SIM_MODES)[number]['id'],
      ...(typeof SIM_MODES)[number]['id'][],
    ],
  ),
  simStrategy: z.enum(['preset', 'followers', 'hybrid']).optional(),
  allowSerendipity: z.boolean().optional(),
  audienceTuning: audienceTuningSchema.optional(),
  customRules: rulesSchema.optional(),
});
const uiSchema = z.object({ activeId: z.string(), prefs: prefsSchema });
const manifestSchema = z.object({
  schemaVersion: z.union([
    z.literal(4),
    z.literal(5),
    z.literal(6),
    z.literal(7),
    z.literal(8),
    z.literal(9),
    z.literal(10),
  ]),
  exportedAt: z.number(),
  scope: z.enum(['all', 'account']),
  accountId: z.string().optional(),
  ui: uiSchema.optional(),
});
const countsSchema = z.object({
  likes: z.number().int().nonnegative(),
  replies: z.number().int().nonnegative(),
  reposts: z.number().int().nonnegative(),
  quotes: z.number().int().nonnegative(),
  bookmarks: z.number().int().nonnegative(),
  views: z.number().int().nonnegative(),
});
const followerRulesSchema = z
  .object({
    acquisitionChance: z.number().min(0).max(1),
    minInterval: z.number().int().min(1),
    maxInterval: z.number().int().min(1),
    maxPerPost: z.number().int().nonnegative(),
    maxPerDay: z.number().int().nonnegative(),
    duration: z.number().int().nonnegative(),
    coupling: z.number().min(0).max(5),
    naturalDecrease: z.boolean(),
    decreaseChance: z.number().min(0).max(1),
  })
  .refine((rules) => rules.maxInterval >= rules.minInterval);
const followerStateSchema = z
  .object({
    mode: prefsSchema.shape.simMode,
    linked: z.boolean(),
    naturalDecrease: z.boolean().optional(),
    status: z.enum(['running', 'paused', 'stopped']),
    rules: followerRulesSchema,
    customRules: followerRulesSchema.optional(),
    effectiveMode: prefsSchema.shape.simMode,
    randomMode: z.enum(['slow', 'normal', 'fast', 'buzz', 'mega_viral']),
    seed: z.number().int(),
    startedAt: z.number().finite(),
    updatedAt: z.number().finite(),
    nextAt: z.number().finite(),
    increments: z.number().int(),
    manualOffset: z.number().int(),
    localFollowOffset: z.number().int(),
    earnedByPost: z.record(z.string(), z.number().int().nonnegative()),
    observedScores: z.record(z.string(), z.number().nonnegative().finite()),
  })
  .passthrough();
const accountSchema = z
  .object({
    id: z.string(),
    handle: z.string().regex(/^[a-z0-9_]{1,20}$/),
    name: z.string(),
    badge: z.enum(['none', 'blue', 'gold', 'gray']),
    affiliationAccountId: z.string().optional(),
    showOwnOrganizationBadge: z.boolean().optional(),
    organizationBadgeMediaId: z.string().optional(),
    avatarShape: z.enum(['round', 'square']),
    avatarRadius: z.number().min(0).max(100),
    simMode: prefsSchema.shape.simMode.optional(),
    simRules: rulesSchema.optional(),
    simStrategy: prefsSchema.shape.simStrategy,
    reactionRate: z.number().min(0.1).max(5).optional(),
    allowSerendipity: z.boolean().optional(),
    followerSim: followerStateSchema.optional(),
  })
  .passthrough();
const countOverrideSchema = z.object({
  value: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  simAtSet: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  actualAtSet: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});
const postSchema = z
  .object({
    id: z.string(),
    accountId: z.string(),
    body: z.string(),
    createdAt: z.number(),
    mediaIds: z.array(z.string()),
    base: countsSchema,
    countOverrides: z
      .object({
        likes: countOverrideSchema,
        replies: countOverrideSchema,
        reposts: countOverrideSchema,
        quotes: countOverrideSchema,
        bookmarks: countOverrideSchema,
        views: countOverrideSchema,
      })
      .partial()
      .strict()
      .optional(),
    sim: z
      .object({
        enabled: z.boolean(),
        strategy: z.enum(['preset', 'followers', 'hybrid']).optional(),
        followerSnapshot: z.number().int().nonnegative().optional(),
        reactionRate: z.number().min(0.1).max(5).optional(),
        popularity: z.enum(['quiet', 'normal', 'popular', 'buzz', 'mega']).optional(),
        popularityMultiplier: z.number().min(0.05).max(50).optional(),
        allowSerendipity: z.boolean().optional(),
        audienceTuning: audienceTuningSchema.optional(),
        elapsedMs: z.number().nonnegative().optional(),
        status: z.enum(['waiting', 'running', 'paused', 'stopped', 'completed', 'off', 'error']),
        actualMode: prefsSchema.shape.simMode.optional(),
        configVersion: z.number().int().nonnegative().optional(),
        source: z.enum(['global', 'account', 'post', 'legacy']).optional(),
        customRules: rulesSchema.optional(),
        startedAt: z.number(),
        updatedAt: z.number(),
        nextAt: z.record(z.string(), z.number()),
        increments: countsSchema,
        targets: countsSchema,
        seed: z.number(),
        rules: rulesSchema,
      })
      .passthrough(),
  })
  .passthrough();
const mediaSchema = z
  .object({
    id: z.string(),
    ownerId: z.string(),
    mime: z.string().regex(/^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm))$/),
    name: z.string(),
  })
  .passthrough();
const notificationSchema = z
  .object({
    id: z.string().min(1),
    accountId: z.string().min(1),
    actorId: z.string().optional(),
    type: z.enum(['like', 'repost', 'quote', 'reply', 'mention', 'follow', 'dm', 'reminder']),
    postId: z.string().optional(),
    conversationId: z.string().optional(),
    messageId: z.string().optional(),
    text: z.string().optional(),
    createdAt: z.number().finite(),
    read: z.boolean(),
  })
  .passthrough();
const references: Record<string, Record<string, string>> = {
  accounts: {
    pinnedPostId: 'posts',
    avatarMediaId: 'media',
    headerMediaId: 'media',
    mutedIds: 'accounts',
    blockedIds: 'accounts',
    affiliationAccountId: 'accounts',
    organizationBadgeMediaId: 'media',
  },
  posts: {
    accountId: 'accounts',
    replyToId: 'posts',
    quoteId: 'posts',
    threadId: 'posts',
    mediaIds: 'media',
    pollId: 'polls',
  },
  media: { ownerId: 'accounts', postId: 'posts', messageId: 'messages' },
  likes: { accountId: 'accounts', postId: 'posts' },
  reposts: { accountId: 'accounts', postId: 'posts' },
  bookmarks: { accountId: 'accounts', postId: 'posts', folderId: 'bookmarkFolders' },
  bookmarkFolders: { accountId: 'accounts' },
  follows: { followerId: 'accounts', followingId: 'accounts' },
  followerEvents: { accountId: 'accounts', postId: 'posts' },
  conversations: { mutedBy: 'accounts', deletedBy: 'accounts' },
  conversationMembers: { conversationId: 'conversations', accountId: 'accounts' },
  messages: {
    conversationId: 'conversations',
    senderId: 'accounts',
    mediaIds: 'media',
    replyToId: 'messages',
  },
  messageReactions: { messageId: 'messages', accountId: 'accounts' },
  notifications: {
    accountId: 'accounts',
    actorId: 'accounts',
    postId: 'posts',
    conversationId: 'conversations',
    messageId: 'messages',
  },
  drafts: { accountId: 'accounts', mediaIds: 'media' },
  polls: { postId: 'posts' },
  pollVotes: { pollId: 'polls', accountId: 'accounts' },
  lists: { accountId: 'accounts' },
  listMembers: { listId: 'lists', accountId: 'accounts' },
  reminders: { accountId: 'accounts', postId: 'posts' },
  searchHistory: { accountId: 'accounts' },
};
function validateReferences(data: Record<string, Record<string, unknown>[]>) {
  const ids = new Set<string>();
  const byTable = Object.fromEntries(
    tableNames.map((name) => [name, new Set(data[name].map((record) => String(record.id)))]),
  ) as Record<string, Set<string>>;
  for (const name of tableNames)
    for (const record of data[name]) {
      const recordId = String(record.id);
      if (ids.has(recordId)) throw new Error('バックアップ内でIDが重複しています。');
      ids.add(recordId);
      for (const [field, table] of Object.entries(references[name] ?? {})) {
        const value = record[field];
        if (value == null) continue;
        const values = Array.isArray(value) ? value : [value];
        const mayReferenceDeletedTarget =
          (name === 'posts' && field === 'quoteId') ||
          (name === 'notifications' && ['postId', 'messageId'].includes(field));
        if (
          values.some(
            (ref) =>
              typeof ref !== 'string' || (!mayReferenceDeletedTarget && !byTable[table].has(ref)),
          )
        )
          throw new Error(`${name}.${field} の参照先がありません。`);
      }
    }
  const postOwners = new Map(data.posts.map((post) => [String(post.id), String(post.accountId)]));
  for (const account of data.accounts as unknown as Account[]) {
    const sim = account.followerSim;
    if (!sim) continue;
    for (const postId of [...Object.keys(sim.earnedByPost), ...Object.keys(sim.observedScores)])
      if (postOwners.get(postId) !== account.id)
        throw new Error('フォロワー状態の投稿参照が無効です。');
  }
  validateAffiliations(data.accounts as unknown as Account[]);
  for (const event of data.followerEvents)
    if (event.postId && postOwners.get(String(event.postId)) !== event.accountId)
      throw new Error('フォロワー履歴の投稿参照が無効です。');
}
function storedUI() {
  if (typeof localStorage === 'undefined') return undefined;
  try {
    const raw = JSON.parse(localStorage.getItem('xmemo-ui') ?? 'null') as {
      state?: unknown;
    } | null;
    const parsed = uiSchema.safeParse(raw?.state);
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
export async function exportBackup(accountId?: string) {
  const zip = new JSZip();
  const data: Record<string, Record<string, unknown>[]> = {};
  const ownPostIds = new Set(
    accountId ? await db.posts.where('accountId').equals(accountId).primaryKeys() : [],
  );
  const ownPollIds = new Set(
    accountId
      ? (await db.polls.toArray())
          .filter((poll) => ownPostIds.has(poll.postId))
          .map((poll) => poll.id)
      : [],
  );
  const ownListIds = new Set(
    accountId ? await db.lists.where('accountId').equals(accountId).primaryKeys() : [],
  );
  for (const name of tableNames) {
    const records = (await db.table(name).toArray()) as Record<string, unknown>[];
    let selected = records;
    if (accountId) {
      if (name === 'accounts')
        selected = records
          .filter((r) => r.id === accountId)
          .map((r) => ({
            ...r,
            mutedIds: [],
            blockedIds: [],
            affiliationAccountId: undefined,
          }));
      else if (name === 'posts')
        selected = records
          .filter((r) => r.accountId === accountId)
          .map((r) => ({
            ...r,
            replyToId: ownPostIds.has(String(r.replyToId)) ? r.replyToId : undefined,
            quoteId: ownPostIds.has(String(r.quoteId)) ? r.quoteId : undefined,
            threadId: ownPostIds.has(String(r.threadId)) ? r.threadId : undefined,
          }));
      else if (name === 'media')
        selected = records.filter((r) => r.ownerId === accountId && !r.messageId);
      else if (name === 'polls') selected = records.filter((r) => ownPostIds.has(String(r.postId)));
      else if (name === 'pollVotes')
        selected = records.filter(
          (r) => r.accountId === accountId && ownPollIds.has(String(r.pollId)),
        );
      else if (name === 'listMembers')
        selected = records.filter(
          (r) => ownListIds.has(String(r.listId)) && r.accountId === accountId,
        );
      else if (['likes', 'reposts', 'bookmarks', 'reminders'].includes(name))
        selected = records.filter(
          (r) => r.accountId === accountId && ownPostIds.has(String(r.postId)),
        );
      else if (name === 'followerEvents')
        selected = records
          .filter((r) => r.accountId === accountId)
          .map((r) => ({
            ...r,
            postId: ownPostIds.has(String(r.postId)) ? r.postId : undefined,
          }));
      else if (['drafts', 'bookmarkFolders', 'lists', 'searchHistory'].includes(name))
        selected = records.filter((r) => r.accountId === accountId);
      else if (name === 'notifications')
        selected = records
          .filter(
            (r) =>
              r.accountId === accountId &&
              !r.conversationId &&
              (!r.postId || ownPostIds.has(String(r.postId))),
          )
          .map((r) => ({ ...r, actorId: r.actorId === accountId ? r.actorId : undefined }));
      else selected = [];
    }
    if (name === 'media')
      for (const record of selected) {
        zip.file(`media/${record.id}`, record.blob as Blob);
        delete record.blob;
      }
    data[name] = selected;
  }
  zip.file(
    'manifest.json',
    JSON.stringify({
      schemaVersion: 10,
      exportedAt: Date.now(),
      scope: accountId ? 'account' : 'all',
      accountId,
      ui: accountId ? undefined : storedUI(),
    }),
  );
  zip.file('data.json', JSON.stringify(data));
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export async function importBackup(
  file: File,
  mode: 'replace' | 'merge',
  appearancePrefs?: Pick<AppPrefs, 'theme' | 'accent' | 'fontScale' | 'syncSystem'>,
) {
  if (file.size > 500 * 1024 * 1024) throw new Error('バックアップは500MB以下にしてください。');
  const zip = await JSZip.loadAsync(file);
  const manifestFile = zip.file('manifest.json'),
    dataFile = zip.file('data.json');
  if (!manifestFile || !dataFile) throw new Error('バックアップ形式が正しくありません。');
  const manifestInput = JSON.parse(await manifestFile.async('string'));
  if (manifestInput?.ui?.prefs?.simMode)
    manifestInput.ui.prefs.simMode = parseMode(manifestInput.ui.prefs.simMode);
  const manifest = manifestSchema.parse(manifestInput);
  const raw = dataSchema.parse(JSON.parse(await dataFile.async('string')));
  if (Object.keys(raw).some((name) => !tableNames.includes(name as (typeof tableNames)[number])))
    throw new Error('未知のテーブルが含まれています。');
  const data: Record<string, Record<string, unknown>[]> = {};
  for (const name of tableNames) data[name] = (raw[name] ?? []) as Record<string, unknown>[];
  for (const account of data.accounts as unknown as Account[]) {
    if (account.simMode !== undefined) account.simMode = parseMode(account.simMode);
    if (account.followerSim) {
      account.followerSim.mode = parseMode(account.followerSim.mode);
      account.followerSim.effectiveMode = parseMode(account.followerSim.effectiveMode);
      account.followerSim.randomMode = parseMode(
        account.followerSim.randomMode,
      ) as typeof account.followerSim.randomMode;
    }
  }
  for (const account of data.accounts) accountSchema.parse(account);
  for (const account of data.accounts as unknown as Account[]) {
    if (manifest.schemaVersion >= 6 && !account.followerSim)
      throw new Error('フォロワー状態がありません。');
    account.followerSim ??= createFollowerState();
  }
  for (const event of data.followerEvents)
    z.object({
      accountId: z.string(),
      postId: z.string().optional(),
      delta: z
        .number()
        .int()
        .refine((value) => value !== 0),
      createdAt: z.number().finite(),
    }).parse(event);
  for (const post of data.posts as unknown as Post[]) {
    post.sim.mode = parseMode(post.sim.mode);
    postSchema.parse(post);
  }
  for (const media of data.media) mediaSchema.parse(media);
  for (const notification of data.notifications) notificationSchema.parse(notification);
  if (manifest.schemaVersion === 4) {
    for (const account of data.accounts as unknown as Account[])
      if (account.simRules)
        for (const rule of Object.values(account.simRules)) {
          rule.minInterval *= 60;
          rule.maxInterval *= 60;
          rule.duration *= 60;
          rule.delay *= 60;
        }
    for (const post of data.posts as unknown as Post[]) {
      if (post.sim.unit === 'seconds') continue;
      if (post.sim.mode === 'custom') {
        for (const rule of Object.values(post.sim.rules)) {
          rule.minInterval *= 60;
          rule.maxInterval *= 60;
          rule.duration *= 60;
          rule.delay *= 60;
        }
      } else {
        post.sim.rules = makeRules(post.sim.mode);
        if (post.sim.mode === 'fast') post.sim.targets.views = Math.max(4, post.sim.targets.views);
        if (post.sim.status === 'running')
          for (const metric of metrics)
            if (post.sim.increments[metric] < post.sim.targets[metric])
              post.sim.nextAt[metric] = Date.now() + post.sim.rules[metric].minInterval * 1000;
      }
      post.sim.unit = 'seconds';
    }
  }
  if (manifest.schemaVersion < 7)
    for (const post of data.posts as unknown as Post[]) upgradeLegacySimulation(post.sim);
  else
    for (const post of data.posts as unknown as Post[])
      if (!post.sim.actualMode || !post.sim.configVersion)
        throw new Error('投稿のシミュレーション状態がありません。');
  for (const post of data.posts as unknown as Post[])
    if (!post.sim.strategy || post.sim.strategy === 'preset')
      rebalanceMegaSimulation(post.sim, Date.now());
  validateReferences(data);
  for (const media of data.media) {
    const entry = zip.file(`media/${media.id}`);
    if (!entry) throw new Error('メディアファイルがありません。');
    media.blob = await entry.async('blob');
    if ((media.blob as Blob).size > 30 * 1024 * 1024)
      throw new Error('メディアが30MBを超えています。');
  }
  if (mode === 'merge') {
    const map = new Map<string, string>();
    for (const name of tableNames)
      for (const record of data[name]) map.set(String(record.id), id());
    const keys = [
      'accountId',
      'ownerId',
      'postId',
      'messageId',
      'folderId',
      'followerId',
      'followingId',
      'conversationId',
      'senderId',
      'actorId',
      'replyToId',
      'quoteId',
      'threadId',
      'pollId',
      'listId',
      'pinnedPostId',
      'avatarMediaId',
      'headerMediaId',
      'affiliationAccountId',
      'organizationBadgeMediaId',
    ];
    for (const name of tableNames)
      for (const record of data[name]) {
        record.id = map.get(String(record.id))!;
        for (const key of keys)
          if (typeof record[key] === 'string' && map.has(record[key] as string))
            record[key] = map.get(record[key] as string);
        for (const key of ['mediaIds', 'mutedIds', 'blockedIds', 'deletedBy'])
          if (Array.isArray(record[key]))
            record[key] = (record[key] as string[]).map((value) => map.get(value) ?? value);
        for (const key of ['mentionIds', 'bioMentionIds'])
          if (record[key] && typeof record[key] === 'object')
            record[key] = Object.fromEntries(
              Object.entries(record[key] as Record<string, string>).map(([handle, accountId]) => [
                handle,
                map.get(accountId) ?? accountId,
              ]),
            );
        if (name === 'accounts' && record.followerSim) {
          const state = record.followerSim as Account['followerSim'];
          if (state) {
            state.earnedByPost = Object.fromEntries(
              Object.entries(state.earnedByPost).map(([postId, count]) => [
                map.get(postId) ?? postId,
                count,
              ]),
            );
            state.observedScores = Object.fromEntries(
              Object.entries(state.observedScores).map(([postId, score]) => [
                map.get(postId) ?? postId,
                score,
              ]),
            );
          }
        }
      }
    const existing = new Set((await db.accounts.toArray()).map((a) => a.handle));
    for (const account of data.accounts) {
      let handle = String(account.handle);
      let suffix = 1;
      while (existing.has(handle)) {
        handle = `${String(account.handle).slice(0, 15)}_${suffix++}`;
      }
      account.handle = handle;
      existing.add(handle);
    }
    data.settings = [];
  }
  await db.transaction(
    'rw',
    tableNames.map((name) => db.table(name)),
    async () => {
      if (mode === 'replace') for (const name of tableNames) await db.table(name).clear();
      for (const name of tableNames)
        if (data[name].length) await db.table(name).bulkAdd(data[name]);
    },
  );
  if (mode === 'replace' && typeof localStorage !== 'undefined') {
    const activeId =
      manifest.scope === 'all' &&
      data.accounts.some((account) => account.id === manifest.ui?.activeId)
        ? manifest.ui!.activeId
        : String(data.accounts[0]?.id ?? '');
    const restoredPrefs = manifest.ui?.prefs ?? storedUI()?.prefs ?? defaultPrefs;
    localStorage.setItem(
      'xmemo-ui',
      JSON.stringify({
        state: {
          activeId,
          prefs: appearancePrefs
            ? {
                ...restoredPrefs,
                theme: appearancePrefs.theme,
                accent: appearancePrefs.accent,
                fontScale: appearancePrefs.fontScale,
                syncSystem: appearancePrefs.syncSystem,
              }
            : restoredPrefs,
        },
        version: manifest.schemaVersion === 4 ? 0 : 3,
      }),
    );
  }
  return manifest;
}
export async function exportNotes(accountId: string, format: 'md' | 'txt') {
  const posts = await db.posts.where('accountId').equals(accountId).toArray();
  const content = posts
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((p) =>
      format === 'md'
        ? `## ${new Date(p.createdAt).toISOString()}\n\n${p.body}\n`
        : `${new Date(p.createdAt).toLocaleString()}\n${p.body}\n`,
    )
    .join('\n---\n');
  downloadBlob(new Blob([content], { type: 'text/plain;charset=utf-8' }), `xmemo-notes.${format}`);
}
