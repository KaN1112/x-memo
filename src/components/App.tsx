'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bell,
  Bookmark,
  CircleEllipsis,
  Home,
  List,
  Mail,
  Search,
  Settings as SettingsIcon,
  UserRound,
  Feather,
  ArrowLeft,
  MoreHorizontal,
  Pin,
  MapPin,
  Link as LinkIcon,
  Cake,
  CalendarDays,
  BriefcaseBusiness,
  Check,
  ChevronDown,
  Plus,
  Heart,
  Repeat2,
  MessageCircle,
  AtSign,
  UserPlus,
  Quote,
} from 'lucide-react';
import { db } from '@/lib/db';
import {
  createAccount,
  createPost,
  formatExactCount,
  safeUrl,
  toggleFollow,
  toggleReaction,
} from '@/lib/actions';
import { runSimulationTick } from '@/lib/simulation';
import { displayedCounts } from '@/lib/counts';
import { displayedFollowerCount } from '@/lib/follower-rules';
import { setAffiliation } from '@/lib/affiliations';
import { type Account, type Notification, type Post, id, now, zeroCounts } from '@/lib/model';
import { useUI } from '@/lib/store';
import { tr, useT } from '@/lib/i18n';
import {
  Avatar,
  IdentityMarks,
  Composer,
  Dialog,
  PostCard,
  PostDetail,
  RichText,
  type PostAction,
} from './UI';
import { ImageViewer } from './ImageViewer';
import { ModalContent } from './Modals';
import { SettingsPage } from './SettingsPage';
import { MessagesPage } from './MessagesPage';

type Page =
  | 'home'
  | 'explore'
  | 'notifications'
  | 'messages'
  | 'bookmarks'
  | 'lists'
  | 'profile'
  | 'settings'
  | 'post'
  | 'drafts';
export type Modal = {
  type:
    | 'compose'
    | 'account'
    | 'editProfile'
    | 'editPost'
    | 'counts'
    | 'datetime'
    | 'sim'
    | 'deletePost'
    | 'deleteAccount'
    | 'newList'
    | 'newFolder'
    | 'reminder'
    | 'bookmarkFolder'
    | 'drafts'
    | 'confirmClear';
  post?: Post;
  targetId?: string;
} | null;
const nav: { page: Page; label: string; icon: typeof Home }[] = [
  { page: 'home', label: 'ホーム', icon: Home },
  { page: 'explore', label: '話題を検索', icon: Search },
  { page: 'notifications', label: '通知', icon: Bell },
  { page: 'messages', label: 'メッセージ', icon: Mail },
  { page: 'bookmarks', label: 'ブックマーク', icon: Bookmark },
  { page: 'lists', label: 'リスト', icon: List },
  { page: 'profile', label: 'プロフィール', icon: UserRound },
  { page: 'settings', label: '設定', icon: SettingsIcon },
];
const EMPTY: never[] = [];
function relativeNotificationTime(timestamp: number, language: 'ja' | 'en') {
  const elapsed = Math.max(0, Date.now() - timestamp);
  const [unit, amount] =
    elapsed < 60_000
      ? (['second', Math.floor(elapsed / 1000)] as const)
      : elapsed < 3_600_000
        ? (['minute', Math.floor(elapsed / 60_000)] as const)
        : elapsed < 86_400_000
          ? (['hour', Math.floor(elapsed / 3_600_000)] as const)
          : (['day', Math.floor(elapsed / 86_400_000)] as const);
  return new Intl.RelativeTimeFormat(language === 'ja' ? 'ja-JP' : 'en-US', {
    numeric: 'auto',
  }).format(-amount, unit);
}
export default function App() {
  const { activeId, setActiveId, prefs } = useUI();
  const t = (value: string) => tr(value, prefs.language);
  const [dbError, setDbError] = useState('');
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? EMPTY;
  const accountLoaded = useLiveQuery(() => db.accounts.count(), []);
  const [page, setPage] = useState<Page>('home'),
    [profileId, setProfileId] = useState(''),
    [postId, setPostId] = useState('');
  const [detailRelated, setDetailRelated] = useState<'replies' | 'quotes' | 'reposts'>('replies');
  const postOrigin = useRef<{ page: Page; y: number }>({ page: 'home', y: 0 });
  const [notificationReturn, setNotificationReturn] = useState<{ y: number; tab: string } | null>(
    null,
  );
  const [messageRoomId, setMessageRoomId] = useState('');
  const [, refreshNotificationTime] = useState(0);
  useEffect(() => {
    if (page !== 'notifications') return;
    const timer = setInterval(() => refreshNotificationTime((value) => value + 1), 60_000);
    return () => clearInterval(timer);
  }, [page]);
  const [modal, setModal] = useState<Modal>(null),
    [toast, setToast] = useState(''),
    [drawer, setDrawer] = useState(false),
    [drawerAccounts, setDrawerAccounts] = useState(false),
    [switcher, setSwitcher] = useState(false);
  const [homeTab, setHomeTab] = useState('おすすめ'),
    [sort, setSort] = useState<'new' | 'old' | 'popular' | 'random'>('new'),
    [limit, setLimit] = useState(50),
    [selectedFolder, setSelectedFolder] = useState('');
  const [search, setSearch] = useState(''),
    [searchTab, setSearchTab] = useState('話題'),
    [notifTab, setNotifTab] = useState('すべて'),
    [profileTab, setProfileTab] = useState('ポスト');
  useEffect(() => {
    const open = (event: Event) => {
      const accountId = (event as CustomEvent<string>).detail;
      if (!accountId) return;
      setProfileId(accountId);
      setProfileTab('ポスト');
      setPage('profile');
      setDrawer(false);
      setSwitcher(false);
      window.scrollTo(0, 0);
    };
    window.addEventListener('xmemo:profile', open);
    return () => window.removeEventListener('xmemo:profile', open);
  }, []);
  const posts =
    useLiveQuery(() => db.posts.orderBy('createdAt').reverse().limit(limit).toArray(), [limit]) ??
    EMPTY;
  const directPost = useLiveQuery(() => (postId ? db.posts.get(postId) : undefined), [postId]);
  const detailReplies =
    useLiveQuery(async () => {
      if (!postId) return [] as Post[];
      const [replies, quotes, thread] = await Promise.all([
        db.posts.where('replyToId').equals(postId).toArray(),
        db.posts.where('quoteId').equals(postId).toArray(),
        db.posts
          .where('threadId')
          .equals(directPost?.threadId ?? postId)
          .toArray(),
      ]);
      return [
        ...new Map(
          [...replies, ...quotes, ...thread]
            .filter((post) => post.id !== postId)
            .map((post) => [post.id, post]),
        ).values(),
      ].sort((a, b) => a.createdAt - b.createdAt);
    }, [postId, directPost?.threadId]) ?? EMPTY;
  const likes = useLiveQuery(() => db.likes.toArray(), []) ?? EMPTY;
  const reposts = useLiveQuery(() => db.reposts.toArray(), []) ?? EMPTY;
  const bookmarks = useLiveQuery(() => db.bookmarks.toArray(), []) ?? EMPTY;
  const follows = useLiveQuery(() => db.follows.toArray(), []) ?? EMPTY;
  const notifications = useLiveQuery(() => db.notifications.toArray(), []) ?? EMPTY;
  const lists = useLiveQuery(() => db.lists.toArray(), []) ?? EMPTY;
  const listMembers = useLiveQuery(() => db.listMembers.toArray(), []) ?? EMPTY;
  const folders = useLiveQuery(() => db.bookmarkFolders.toArray(), []) ?? EMPTY;
  const drafts = useLiveQuery(() => db.drafts.toArray(), []) ?? EMPTY;
  const reminders = useLiveQuery(() => db.reminders.toArray(), []) ?? EMPTY;
  const trendsManual = useLiveQuery(() => db.trends.toArray(), []) ?? EMPTY;
  const active = accounts.find((a) => a.id === activeId) ?? accounts[0];
  useEffect(() => {
    if (page !== 'notifications' || !active?.id) return;
    const unreadIds = notifications
      .filter((notification) => notification.accountId === active.id && !notification.read)
      .map((notification) => notification.id);
    if (!unreadIds.length) return;
    void db.notifications
      .where('id')
      .anyOf(unreadIds)
      .modify({ read: true })
      .catch(() => setToast('通知の既読状態を保存できませんでした'));
  }, [page, active?.id, notifications]);
  useEffect(() => {
    if (accounts.length && !activeId) setActiveId(accounts[0].id);
  }, [accounts, activeId, setActiveId]);
  useEffect(() => {
    db.open().catch((error) =>
      setDbError(`ブラウザ内ストレージを利用できません: ${String(error)}`),
    );
  }, []);
  useEffect(() => {
    const systemTheme = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const theme = prefs.syncSystem ? (systemTheme.matches ? 'black' : 'light') : prefs.theme;
      const palette =
        theme === 'light'
          ? ['#fff', '#0f1419', '#536471', '#eff3f4', '#f7f9f9']
          : theme === 'dim'
            ? ['#15202b', '#f7f9f9', '#8b98a5', '#38444d', '#1e2732']
            : ['#000', '#e7e9ea', '#71767b', '#2f3336', '#16181c'];
      ['--bg', '--text', '--muted', '--border', '--hover'].forEach((k, i) =>
        document.documentElement.style.setProperty(k, palette[i]),
      );
      document.documentElement.style.setProperty('--accent', prefs.accent);
      document.documentElement.style.setProperty('--font-scale', String(prefs.fontScale));
      document.documentElement.lang = prefs.language;
      document.documentElement.style.colorScheme = theme === 'light' ? 'light' : 'dark';
      let themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (!themeMeta) {
        themeMeta = document.createElement('meta');
        themeMeta.name = 'theme-color';
        document.head.appendChild(themeMeta);
      }
      themeMeta.content = palette[0];
    };
    apply();
    if (prefs.syncSystem) systemTheme.addEventListener('change', apply);
    return () => systemTheme.removeEventListener('change', apply);
  }, [prefs]);
  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);
  useEffect(() => {
    const onPop = () => {
      const requested = new URLSearchParams(location.search).get('post');
      if (requested) {
        setPostId(requested);
        setPage('post');
      } else {
        setPage(postOrigin.current.page);
        requestAnimationFrame(() => window.scrollTo(0, postOrigin.current.y));
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    const requested = new URLSearchParams(location.search).get('post');
    if (requested) {
      setPostId(requested);
      setPage('post');
    }
  }, []);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setInterval>;
    const tick = async () => {
      if (stopped) return;
      try {
        await runSimulationTick(prefs);
        localStorage.setItem('xmemo-last-seen', String(now()));
        const time = now();
        const due = await db.reminders
          .where('dueAt')
          .belowOrEqual(time)
          .and((r) => !r.fired)
          .toArray();
        for (const r of due) {
          await db.reminders.update(r.id, { fired: true });
          await db.notifications.add({
            id: id(),
            accountId: r.accountId,
            type: 'reminder',
            postId: r.postId,
            createdAt: time,
            read: false,
          });
        }
      } catch (e) {
        console.error('Scheduler:', e);
      }
    };
    const start = async () => {
      if (prefs.catchUp === 'foreground') {
        const shift = async () => {
          const time = now();
          const lastSeen = Number(localStorage.getItem('xmemo-last-seen') ?? 0);
          if (!lastSeen || time - lastSeen <= 10000) return;
          const gap = time - lastSeen;
          await db.transaction('rw', [db.posts, db.accounts], async () => {
            await db.posts.toCollection().modify((post) => {
              if (post.sim?.status === 'running')
                for (const metric of Object.keys(
                  post.sim.nextAt,
                ) as (keyof typeof post.sim.nextAt)[])
                  post.sim.nextAt[metric] = (post.sim.nextAt[metric] ?? time) + gap;
            });
            await db.accounts.toCollection().modify((account) => {
              if (account.followerSim?.status === 'running') account.followerSim.nextAt += gap;
            });
          });
          localStorage.setItem('xmemo-last-seen', String(time));
        };
        if (navigator.locks) await navigator.locks.request('xmemo-simulation', shift);
        else await shift();
      }
      if (!stopped) {
        await tick();
        timer = setInterval(() => void tick(), 1000);
      }
    };
    void start();
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [prefs]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 3000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!drawer) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawer(false);
    };
    document.addEventListener('keydown', close);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', close);
    };
  }, [drawer]);
  const alert = (message: string) => setToast(t(message));
  const go = (next: Page) => {
    if (next !== 'post' && next !== 'profile' && next !== 'messages') setNotificationReturn(null);
    if (page === 'post' && next !== 'post') {
      const url = new URL(location.href);
      url.searchParams.delete('post');
      history.replaceState(null, '', url);
    }
    setPage(next);
    setDrawer(false);
    setSwitcher(false);
    window.scrollTo(0, 0);
  };
  const profile = (accountId: string) => {
    setProfileId(accountId);
    setProfileTab('ポスト');
    go('profile');
  };
  const openNotification = async (notification: Notification, actor = false) => {
    await db.notifications.update(notification.id, { read: true });
    const returnToNotifications = () => setNotificationReturn({ y: window.scrollY, tab: notifTab });
    if (actor || notification.type === 'follow') {
      if (!notification.actorId || !(await db.accounts.get(notification.actorId))) {
        alert('このアカウントは利用できません');
        return;
      }
      returnToNotifications();
      profile(notification.actorId);
      return;
    }
    if (notification.postId) {
      const target = await db.posts.get(notification.postId);
      if (!target) {
        alert('このポストは利用できません');
        return;
      }
      postOrigin.current = { page: 'notifications', y: window.scrollY };
      await handleAction('details', target);
      return;
    }
    if (notification.conversationId) {
      const member = await db.conversationMembers
        .where('[conversationId+accountId]')
        .equals([notification.conversationId, active?.id ?? ''])
        .first();
      if (!member || !(await db.conversations.get(notification.conversationId))) {
        alert('この会話は利用できません');
        return;
      }
      returnToNotifications();
      setMessageRoomId(notification.conversationId);
      go('messages');
      return;
    }
    if (notification.type !== 'reminder') alert('通知の対象は利用できません');
  };
  const submitPost = async (
    body: string,
    files: File[],
    options: { scheduledAt?: number; poll?: { options: string[]; closesAt: number } },
    extra: { replyToId?: string; quoteId?: string; threadId?: string } = {},
  ) => {
    if (!active) return;
    try {
      await createPost(active.id, body, prefs, { files, ...options, ...extra });
      alert(options.scheduledAt ? '予約しました' : '投稿しました');
      setModal(null);
    } catch (e) {
      alert(String(e instanceof Error ? e.message : e));
      throw e;
    }
  };
  const handleAction = async (action: PostAction, post: Post) => {
    if (action === 'details') {
      setDetailRelated('replies');
      if (page !== 'post') postOrigin.current = { page, y: window.scrollY };
      setPostId(post.id);
      const url = new URL(location.href);
      url.searchParams.set('post', post.id);
      history.pushState({ xmemoPost: true }, '', url);
      go('post');
      return;
    }
    if (action === 'copy' || action === 'share') {
      const url = `${location.origin}/?post=${post.id}`;
      if (action === 'share' && navigator.share) await navigator.share({ url }).catch(() => {});
      else {
        await navigator.clipboard.writeText(url).catch(() => {});
        alert('リンクをコピーしました');
      }
      return;
    }
    if (action === 'duplicate') {
      setModal({ type: 'compose', post });
      return;
    }
    if (action === 'pin') {
      if (active?.id !== post.accountId) return;
      const wasPinned = await db.transaction('rw', db.accounts, async () => {
        const account = await db.accounts.get(post.accountId);
        if (!account) return undefined;
        const pinned = account.pinnedPostId === post.id;
        await db.accounts.update(account.id, { pinnedPostId: pinned ? undefined : post.id });
        return pinned;
      });
      if (wasPinned !== undefined)
        alert(wasPinned ? 'プロフィールの固定を解除しました' : 'プロフィールに固定しました');
      return;
    }
    if (action === 'archive') {
      await db.posts.update(post.id, { archived: !post.archived });
      alert(post.archived ? 'アーカイブから戻しました' : 'アーカイブしました');
      return;
    }
    if (action === 'reply' || action === 'quote' || action === 'thread') {
      setModal({ type: 'compose', post, targetId: action });
      return;
    }
    setModal({
      type: action === 'edit' ? 'editPost' : action === 'delete' ? 'deletePost' : action,
      post,
    } as Modal);
  };
  const toggle = async (kind: 'likes' | 'reposts' | 'bookmarks', post: Post) => {
    if (!active) return;
    try {
      await toggleReaction(kind, active.id, post);
    } catch (e) {
      alert(String(e));
    }
  };
  const renderPost = (post: Post, repostedBy?: Account, entryKey?: string) => (
    <PostCard
      key={entryKey ?? post.id}
      post={post}
      repostedBy={repostedBy}
      accounts={accounts}
      prefs={prefs}
      activeId={active?.id ?? ''}
      likes={likes}
      reposts={reposts}
      bookmarks={bookmarks}
      onAction={handleAction}
      onToggle={toggle}
      onProfile={profile}
    />
  );
  const visiblePosts = useMemo(() => {
    const time = now();
    let result = posts.filter(
      (p) =>
        (!p.scheduledAt || p.scheduledAt <= time) &&
        !p.archived &&
        !active?.blockedIds.includes(p.accountId) &&
        !active?.mutedIds.includes(p.accountId),
    );
    if (page === 'home') {
      if (homeTab === 'フォロー中')
        result = result.filter(
          (p) =>
            p.accountId === active?.id ||
            follows.some((f) => f.followerId === active?.id && f.followingId === p.accountId),
        );
      else if (homeTab !== 'おすすめ') {
        const list = lists.find((l) => l.name === homeTab && l.accountId === active?.id);
        if (list)
          result = result.filter((p) =>
            listMembers.some((m) => m.listId === list.id && m.accountId === p.accountId),
          );
      }
    }
    if (sort === 'old') result.sort((a, b) => a.createdAt - b.createdAt);
    else if (sort === 'popular')
      result.sort(
        (a, b) => displayedCounts(b, zeroCounts()).likes - displayedCounts(a, zeroCounts()).likes,
      );
    else if (sort === 'random') result.sort((a, b) => a.id.localeCompare(b.id));
    return result;
  }, [posts, page, homeTab, sort, active, follows, lists, listMembers]);
  const homeFeed = useMemo(() => {
    const entries: { post: Post; repostedBy?: Account; key: string; time: number }[] =
      visiblePosts.map((post) => ({ post, key: post.id, time: post.createdAt }));
    const byId = new Map(posts.map((post) => [post.id, post]));
    for (const repost of reposts) {
      const post = byId.get(repost.postId);
      const reposter = accounts.find((account) => account.id === repost.accountId);
      if (
        !post ||
        !reposter ||
        post.archived ||
        post.scheduledAt ||
        active?.blockedIds.includes(post.accountId) ||
        active?.mutedIds.includes(post.accountId) ||
        active?.blockedIds.includes(reposter.id) ||
        active?.mutedIds.includes(reposter.id)
      )
        continue;
      if (
        homeTab === 'フォロー中' &&
        reposter.id !== active?.id &&
        !follows.some(
          (follow) => follow.followerId === active?.id && follow.followingId === reposter.id,
        )
      )
        continue;
      if (homeTab !== 'おすすめ' && homeTab !== 'フォロー中') {
        const list = lists.find((item) => item.name === homeTab && item.accountId === active?.id);
        if (
          list &&
          !listMembers.some(
            (member) => member.listId === list.id && member.accountId === reposter.id,
          )
        )
          continue;
      }
      entries.push({
        post,
        repostedBy: reposter,
        key: `repost-${repost.id}`,
        time: repost.createdAt,
      });
    }
    if (sort === 'new') entries.sort((a, b) => b.time - a.time);
    if (sort === 'old') entries.sort((a, b) => a.time - b.time);
    if (sort === 'popular')
      entries.sort(
        (a, b) =>
          displayedCounts(b.post, zeroCounts()).likes - displayedCounts(a.post, zeroCounts()).likes,
      );
    return entries.slice(0, limit * 2);
  }, [
    visiblePosts,
    posts,
    reposts,
    accounts,
    active,
    follows,
    homeTab,
    lists,
    listMembers,
    sort,
    limit,
  ]);
  const trendCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of posts)
      for (const match of p.body.matchAll(/#[\p{L}\p{N}_]+/gu))
        map.set(match[0], (map.get(match[0]) ?? 0) + 1);
    for (const t of trendsManual) map.set(t.name, t.count);
    return [...map].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [posts, trendsManual]);
  const searchResults = useMemo(() => {
    const from = /\bfrom:(\d{4}-\d{2}-\d{2})/.exec(search)?.[1];
    const to = /\bto:(\d{4}-\d{2}-\d{2})/.exec(search)?.[1];
    const term = search
      .replace(/\b(?:from|to):\d{4}-\d{2}-\d{2}/g, '')
      .trim()
      .toLowerCase();
    let result = posts.filter(
      (p) =>
        (!term || p.body.toLowerCase().includes(term)) &&
        (!from || p.createdAt >= new Date(from).getTime()) &&
        (!to || p.createdAt < new Date(to).getTime() + 86400000) &&
        (searchTab !== 'メディア' || p.mediaIds.length),
    );
    if (searchTab === '話題')
      result = result.sort(
        (a, b) => displayedCounts(b, zeroCounts()).likes - displayedCounts(a, zeroCounts()).likes,
      );
    return result;
  }, [posts, search, searchTab]);
  const currentProfile = accounts.find((a) => a.id === (profileId || active?.id)) ?? active;
  const profilePostCount =
    useLiveQuery(
      () =>
        currentProfile
          ? db.posts
              .where('accountId')
              .equals(currentProfile.id)
              .and((post) => !post.replyToId)
              .count()
          : 0,
      [currentProfile?.id],
    ) ?? 0;
  const detailPost = directPost;
  const unread = notifications.filter((n) => n.accountId === active?.id && !n.read).length;
  if (dbError)
    return (
      <div className="empty">
        <h2>{t('データを開けません')}</h2>
        <p>{dbError}</p>
        <p>{t('ブラウザの設定と空き容量を確認してください。')}</p>
      </div>
    );
  if (accountLoaded === undefined) return <div className="empty">{t('読み込み中…')}</div>;
  if (accountLoaded === 0)
    return (
      <FirstRun
        onCreate={async (input) => {
          try {
            const a = await createAccount(input);
            setActiveId(a.id);
            alert('アカウントを作成しました');
          } catch (e) {
            alert(String(e instanceof Error ? e.message : e));
          }
        }}
      />
    );
  return (
    <div className="app">
      <aside className="left">
        <button className="logo" onClick={() => go('home')} aria-label={`Xmemo ${t('ホーム')}`}>
          <img src="/icon.svg" width="34" height="34" alt="" />
        </button>
        <nav aria-label={t('メインナビゲーション')}>
          {nav.map(({ page: item, label, icon: Icon }) => (
            <button
              key={item}
              className={`nav-link ${page === item ? 'active' : ''}`}
              onClick={() => (item === 'profile' ? profile(active?.id ?? '') : go(item))}
              aria-label={t(label)}
            >
              <Icon />
              {item === 'notifications' && unread > 0 && (
                <span className="nav-unread" aria-label={`${unread} ${t('未読')}`}>
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
              <span>
                {t(label)}
                {item === 'notifications' && unread > 0 ? ` (${unread})` : ''}
              </span>
            </button>
          ))}
          <button className="nav-link" onClick={() => setSwitcher(!switcher)}>
            <CircleEllipsis />
            <span>{t('もっと見る')}</span>
          </button>
        </nav>
        <button className="primary post-big" onClick={() => setModal({ type: 'compose' })}>
          <Feather className="inline lg:hidden" />
          <span>{t('ポストする')}</span>
        </button>
        <button className="account-switch" onClick={() => setSwitcher(!switcher)}>
          <Avatar account={active} />
          <span className="account-label" style={{ minWidth: 0, flex: 1 }}>
            <strong style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {active?.name}
            </strong>
            <span className="muted">@{active?.handle}</span>
          </span>
          <MoreHorizontal className="more" />
        </button>
        {switcher && (
          <div className="popover" style={{ bottom: 65, left: 10 }}>
            {accounts.map((a) => (
              <button
                key={a.id}
                className="menu-item"
                onClick={() => {
                  setActiveId(a.id);
                  setSwitcher(false);
                  go('home');
                }}
              >
                <Avatar account={a} size={38} />
                <span className="switcher-label">
                  <strong>
                    {a.name}
                    <IdentityMarks account={a} />
                  </strong>
                  <small className="muted">@{a.handle}</small>
                  {notifications.some((n) => n.accountId === a.id && !n.read) && (
                    <small className="account-unread">
                      {notifications.filter((n) => n.accountId === a.id && !n.read).length}{' '}
                      {t('未読')}
                    </small>
                  )}
                  <small className="muted">
                    {formatExactCount(
                      displayedFollowerCount(
                        a,
                        follows.filter((f) => f.followingId === a.id).length,
                      ),
                      prefs.language,
                    )}{' '}
                    {t('フォロワー')}
                  </small>
                </span>
                {a.id === active?.id && <Check size={18} />}
              </button>
            ))}
            <button
              className="menu-item"
              onClick={() => {
                setSwitcher(false);
                setModal({ type: 'account' });
              }}
            >
              ＋ {t('アカウントを追加')}
            </button>
            <button
              className="menu-item"
              onClick={() => {
                setSwitcher(false);
                go('drafts');
              }}
            >
              {t('下書き')}
            </button>
          </div>
        )}
      </aside>
      <main className="center">
        <header className="page-header">
          <button
            className="icon-button mobile-menu"
            style={page === 'profile' || page === 'post' ? { display: 'none' } : undefined}
            onClick={() => setDrawer(true)}
            aria-label={t('メニュー')}
          >
            <Avatar account={active} size={30} />
          </button>
          {(page === 'post' ||
            page === 'profile' ||
            (page === 'messages' && notificationReturn)) && (
            <button
              className="icon-button"
              onClick={() => {
                if (page === 'post') {
                  if (history.state?.xmemoPost) {
                    history.back();
                    return;
                  }
                  const url = new URL(location.href);
                  url.searchParams.delete('post');
                  history.replaceState(null, '', url);
                  setPage(postOrigin.current.page);
                  requestAnimationFrame(() => window.scrollTo(0, postOrigin.current.y));
                } else if (notificationReturn) {
                  const origin = notificationReturn;
                  setNotificationReturn(null);
                  setNotifTab(origin.tab);
                  go('notifications');
                  requestAnimationFrame(() => window.scrollTo(0, origin.y));
                } else go('home');
              }}
              aria-label={t('戻る')}
            >
              <ArrowLeft />
            </button>
          )}
          <span className="header-title">
            {page === 'profile' ? (
              <span>
                {currentProfile?.name}
                <IdentityMarks account={currentProfile} size={18} onProfile={profile} />
                <small className="muted header-subtitle">
                  {formatExactCount(
                    (currentProfile?.postsBase ?? 0) + profilePostCount,
                    prefs.language,
                  )}{' '}
                  {t('件のポスト')}
                </small>
              </span>
            ) : page === 'post' ? (
              t('ポスト')
            ) : page === 'drafts' ? (
              t('下書き')
            ) : (
              t(nav.find((n) => n.page === page)?.label ?? '')
            )}
          </span>
          {page === 'profile' && (
            <button
              className="icon-button header-search"
              aria-label={t('検索')}
              onClick={() => go('explore')}
            >
              <Search />
            </button>
          )}
        </header>
        {page === 'home' && (
          <>
            <div className="tabs">
              {[
                'おすすめ',
                'フォロー中',
                ...lists.filter((l) => l.accountId === active?.id).map((l) => l.name),
              ].map((tab) => (
                <button
                  className={`tab ${homeTab === tab ? 'selected' : ''}`}
                  key={tab}
                  onClick={() => setHomeTab(tab)}
                >
                  {t(tab)}
                </button>
              ))}
            </div>
            <Composer
              account={active}
              prefs={prefs}
              onSubmit={(b, f, o) => submitPost(b, f, o)}
              onDraft={async (body) => {
                if (active) {
                  await db.drafts.add({
                    id: id(),
                    accountId: active.id,
                    body,
                    mediaIds: [],
                    updatedAt: now(),
                  });
                  alert('下書きに保存しました');
                }
              }}
            />
            <div
              style={{
                padding: '8px 16px',
                borderBottom: '1px solid var(--border)',
                textAlign: 'right',
              }}
            >
              <label className="muted">
                {t('表示順')}{' '}
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as typeof sort)}
                  style={{ background: 'var(--bg)', color: 'var(--text)', border: 0 }}
                >
                  <option value="new">{t('新しい順')}</option>
                  <option value="old">{t('古い順')}</option>
                  <option value="popular">{t('人気順')}</option>
                  <option value="random">{t('ランダム')}</option>
                </select>
              </label>
            </div>
            {homeFeed.length ? (
              homeFeed.map((entry) => renderPost(entry.post, entry.repostedBy, entry.key))
            ) : (
              <Empty
                title={t('まだポストがありません')}
                detail={t('最初のポストを作成すると、ここに表示されます。')}
                action={() => setModal({ type: 'compose' })}
                label={t('ポストする')}
              />
            )}
            {posts.length >= limit && (
              <button className="menu-item" onClick={() => setLimit(limit + 50)}>
                {t('さらに読み込む')}
              </button>
            )}
          </>
        )}
        {page === 'explore' && (
          <>
            <div style={{ padding: 12 }}>
              <input
                className="search"
                aria-label={t('検索')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('検索')}
                onKeyDown={async (e) => {
                  if (e.key === 'Enter' && active) {
                    await db.searchHistory.add({
                      id: id(),
                      accountId: active.id,
                      query: search,
                      createdAt: now(),
                    });
                  }
                }}
              />
            </div>
            <div className="tabs">
              {['話題', '最新', 'ユーザー', 'メディア'].map((tab) => (
                <button
                  key={tab}
                  className={`tab ${searchTab === tab ? 'selected' : ''}`}
                  onClick={() => setSearchTab(tab)}
                >
                  {t(tab)}
                </button>
              ))}
            </div>
            {search ? (
              searchTab === 'ユーザー' ? (
                accounts
                  .filter((a) =>
                    `${a.name} ${a.handle}`.toLowerCase().includes(search.toLowerCase()),
                  )
                  .map((a) => (
                    <AccountRow
                      key={a.id}
                      account={a}
                      onClick={() => profile(a.id)}
                      active={active}
                      follows={follows}
                    />
                  ))
              ) : (
                searchResults.map((post) => renderPost(post))
              )
            ) : (
              <>
                <h2 style={{ padding: '12px 16px', fontSize: '1.3rem' }}>
                  {t('ローカルのトレンド')}
                </h2>
                {trendCounts.length ? (
                  trendCounts.map(([name, count]) => (
                    <button key={name} className="menu-item" onClick={() => setSearch(name)}>
                      {name} · {count} {t('件')}
                    </button>
                  ))
                ) : (
                  <Empty
                    title={t('トレンドはまだありません')}
                    detail={t('ローカル投稿のハッシュタグから生成されます。')}
                  />
                )}
                <SearchHistory accountId={active?.id ?? ''} onSearch={setSearch} />
              </>
            )}
          </>
        )}
        {page === 'notifications' && (
          <>
            <div className="tabs">
              {['すべて', '認証済み', 'メンション'].map((tab) => (
                <button
                  key={tab}
                  className={`tab ${notifTab === tab ? 'selected' : ''}`}
                  onClick={() => setNotifTab(tab)}
                >
                  {t(tab)}
                </button>
              ))}
            </div>
            <button
              className="menu-item"
              onClick={() =>
                db.notifications
                  .where('accountId')
                  .equals(active?.id ?? '')
                  .modify({ read: true })
              }
            >
              {t('すべて既読にする')}
            </button>
            {notifications
              .filter(
                (n) =>
                  n.accountId === active?.id &&
                  (notifTab === 'すべて' ||
                    (notifTab === 'メンション' && n.type === 'mention') ||
                    (notifTab === '認証済み' &&
                      !!accounts.find((a) => a.id === n.actorId && a.badge !== 'none'))),
              )
              .sort((a, b) => b.createdAt - a.createdAt)
              .map((n) => {
                const actor = accounts.find((a) => a.id === n.actorId);
                const label = {
                  like: 'いいね',
                  repost: 'リポスト',
                  quote: '引用',
                  reply: '返信',
                  mention: 'メンション',
                  follow: 'フォロー',
                  dm: 'メッセージ',
                  reminder: 'リマインダー',
                }[n.type];
                const Icon = {
                  like: Heart,
                  repost: Repeat2,
                  quote: Quote,
                  reply: MessageCircle,
                  mention: AtSign,
                  follow: UserPlus,
                  dm: Mail,
                  reminder: Bell,
                }[n.type];
                const preview = n.text ?? posts.find((post) => post.id === n.postId)?.body;
                return (
                  <div
                    key={n.id}
                    className={`notification-row ${n.read ? '' : 'unread'}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => void openNotification(n)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        void openNotification(n);
                      }
                    }}
                  >
                    <Icon className="notification-type-icon" size={22} aria-hidden="true" />
                    <div className="notification-content">
                      <button
                        type="button"
                        className="notification-actor"
                        onClick={(event) => {
                          event.stopPropagation();
                          void openNotification(n, true);
                        }}
                        aria-label={
                          actor ? `${actor.name}のプロフィール` : t('削除されたアカウント')
                        }
                      >
                        <Avatar account={actor} size={36} />
                        <strong>
                          {actor?.name ??
                            (n.type === 'reminder' ? t('リマインダー') : t('削除されたアカウント'))}
                        </strong>
                        <IdentityMarks account={actor} onProfile={profile} />
                        {actor && <span className="muted">@{actor.handle}</span>}
                      </button>
                      <div>
                        {t(label)} ·{' '}
                        <time
                          className="muted"
                          dateTime={new Date(n.createdAt).toISOString()}
                          title={new Date(n.createdAt).toLocaleString(
                            prefs.language === 'ja' ? 'ja-JP' : 'en-US',
                          )}
                        >
                          {relativeNotificationTime(n.createdAt, prefs.language)}
                        </time>
                      </div>
                      {preview && <p className="notification-preview">{preview}</p>}
                    </div>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={t('通知を削除')}
                      onClick={(event) => {
                        event.stopPropagation();
                        void db.notifications.delete(n.id);
                      }}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            {!notifications.some((n) => n.accountId === active?.id) && (
              <Empty
                title={t('通知はまだありません')}
                detail={t('ローカルアカウント間の操作がここに表示されます。')}
              />
            )}
          </>
        )}
        {page === 'messages' && active && (
          <MessagesPage
            active={active}
            accounts={accounts}
            alert={alert}
            onProfile={profile}
            initialConversationId={messageRoomId}
          />
        )}
        {page === 'bookmarks' && (
          <>
            <div style={{ padding: 12, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button className="outline" onClick={() => setModal({ type: 'newFolder' })}>
                {t('フォルダを作成')}
              </button>
              <button
                className="outline"
                onClick={() => setSelectedFolder('')}
                aria-pressed={!selectedFolder}
              >
                {t('すべて')}
              </button>
              {folders
                .filter((f) => f.accountId === active?.id)
                .map((f) => (
                  <button
                    key={f.id}
                    className="outline"
                    onClick={() => setSelectedFolder(f.id)}
                    aria-pressed={selectedFolder === f.id}
                  >
                    {f.name} ({bookmarks.filter((b) => b.folderId === f.id).length})
                  </button>
                ))}
            </div>
            {posts
              .filter((p) =>
                bookmarks.some(
                  (b) =>
                    b.accountId === active?.id &&
                    b.postId === p.id &&
                    (!selectedFolder || b.folderId === selectedFolder),
                ),
              )
              .map((post) => renderPost(post))}
            {!bookmarks.some((b) => b.accountId === active?.id) && (
              <Empty
                title={t('ブックマークはまだありません')}
                detail={t('保存したポストがここに表示されます。')}
              />
            )}
          </>
        )}
        {page === 'lists' && (
          <>
            <div style={{ padding: 12 }}>
              <button className="primary" onClick={() => setModal({ type: 'newList' })}>
                {t('新しいリスト')}
              </button>
            </div>
            {lists
              .filter((l) => l.accountId === active?.id)
              .map((l) => (
                <div key={l.id} style={{ borderBottom: '1px solid var(--border)', padding: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <button
                      style={{ fontWeight: 700 }}
                      onClick={() => {
                        setHomeTab(l.name);
                        go('home');
                      }}
                    >
                      {l.name}
                    </button>
                    <button
                      className="outline"
                      onClick={() => {
                        if (confirm(t('リストを削除しますか？'))) db.lists.delete(l.id);
                      }}
                    >
                      {t('削除')}
                    </button>
                  </div>
                  <div className="help">{t('メンバー')}</div>
                  {accounts
                    .filter((a) => a.id !== active?.id)
                    .map((a) => (
                      <label key={a.id} style={{ display: 'inline-flex', gap: 4, marginRight: 12 }}>
                        <input
                          type="checkbox"
                          checked={listMembers.some(
                            (m) => m.listId === l.id && m.accountId === a.id,
                          )}
                          onChange={async () => {
                            const existing = listMembers.find(
                              (m) => m.listId === l.id && m.accountId === a.id,
                            );
                            if (existing) await db.listMembers.delete(existing.id);
                            else
                              await db.listMembers.add({ id: id(), listId: l.id, accountId: a.id });
                          }}
                        />
                        {a.name}
                      </label>
                    ))}
                </div>
              ))}
            {!lists.some((l) => l.accountId === active?.id) && (
              <Empty
                title={t('リストはまだありません')}
                detail={t('リストを作成してタイムラインを整理できます。')}
              />
            )}
          </>
        )}
        {page === 'profile' && currentProfile && (
          <ProfileView
            account={currentProfile}
            accounts={accounts}
            active={active}
            posts={posts}
            likes={likes}
            reposts={reposts}
            follows={follows}
            tab={profileTab}
            setTab={setProfileTab}
            renderPost={renderPost}
            onProfile={profile}
            alert={alert}
            edit={() => setModal({ type: 'editProfile' })}
            onFollow={async () => {
              if (active) await toggleFollow(active.id, currentProfile.id);
            }}
          />
        )}
        {page === 'post' &&
          (detailPost ? (
            <>
              <PostDetail
                post={detailPost}
                accounts={accounts}
                prefs={prefs}
                activeId={active?.id ?? ''}
                likes={likes}
                reposts={reposts}
                bookmarks={bookmarks}
                onAction={handleAction}
                onToggle={toggle}
                onProfile={profile}
                onShowRelated={setDetailRelated}
              />
              <Composer
                account={active}
                prefs={prefs}
                onSubmit={(b, f, o) => submitPost(b, f, o, { replyToId: detailPost.id })}
                placeholder={t('返信をポスト')}
              />
              {detailRelated !== 'replies' && (
                <div className="setting-row">
                  <strong>
                    {t(detailRelated === 'quotes' ? '引用ポスト' : 'リポストしたアカウント')}
                  </strong>
                  <button className="outline" onClick={() => setDetailRelated('replies')}>
                    {t('返信に戻る')}
                  </button>
                </div>
              )}
              {detailRelated === 'reposts'
                ? reposts
                    .filter((repost) => repost.postId === detailPost.id)
                    .map((repost) => {
                      const account = accounts.find((a) => a.id === repost.accountId);
                      return account ? (
                        <button
                          key={repost.id}
                          className="setting-row detail-reposter"
                          onClick={() => profile(account.id)}
                        >
                          <Avatar account={account} size={36} />
                          <span>
                            <strong>{account.name}</strong>
                            <IdentityMarks account={account} onProfile={profile} />
                            <small className="muted">@{account.handle}</small>
                          </span>
                        </button>
                      ) : null;
                    })
                : detailReplies
                    .filter((post) =>
                      detailRelated === 'quotes'
                        ? post.quoteId === detailPost.id
                        : post.replyToId === detailPost.id ||
                          post.threadId === (detailPost.threadId ?? detailPost.id),
                    )
                    .map((post) => renderPost(post))}
            </>
          ) : (
            <Empty title={t('投稿が見つかりません')} detail={t('削除された可能性があります。')} />
          ))}
        {page === 'drafts' && (
          <>
            {drafts
              .filter((d) => d.accountId === active?.id)
              .map((d) => (
                <div key={d.id} className="setting-row">
                  <span>{d.body.slice(0, 80)}</span>
                  <button
                    className="outline"
                    onClick={() => {
                      setModal({ type: 'compose', targetId: d.id });
                    }}
                  >
                    {t('開く')}
                  </button>
                  <button className="outline" onClick={() => db.drafts.delete(d.id)}>
                    {t('削除')}
                  </button>
                </div>
              ))}
            {!drafts.some((d) => d.accountId === active?.id) && (
              <Empty title={t('下書きはありません')} detail={t('投稿の途中で保存できます。')} />
            )}
          </>
        )}
        {page === 'settings' && active && (
          <SettingsPage
            active={active}
            accounts={accounts}
            posts={posts}
            reminders={reminders}
            alert={alert}
            openModal={setModal}
          />
        )}
      </main>
      <aside className="right">
        <input
          className="search"
          placeholder={t('検索')}
          aria-label={t('検索')}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            if (e.target.value) go('explore');
          }}
        />
        <div className="right-box">
          <h2>{t('いまどうしてる？')}</h2>
          {trendCounts.length ? (
            trendCounts.slice(0, 5).map(([name, count]) => (
              <button
                className="right-row"
                key={name}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  border: 0,
                  background: 'none',
                  color: 'var(--text)',
                }}
                onClick={() => {
                  setSearch(name);
                  go('explore');
                }}
              >
                <small className="muted">{t('ローカルで話題')}</small>
                <strong style={{ display: 'block' }}>{name}</strong>
                <small className="muted">
                  {count} {t('件のポスト')}
                </small>
              </button>
            ))
          ) : (
            <div className="right-row muted">{t('投稿からトレンドを生成します')}</div>
          )}
        </div>
        <div className="right-box">
          <h2>{t('おすすめアカウント')}</h2>
          {accounts
            .filter((a) => a.id !== active?.id)
            .slice(0, 3)
            .map((a) => (
              <AccountRow
                key={a.id}
                account={a}
                onClick={() => profile(a.id)}
                active={active}
                follows={follows}
              />
            ))}
        </div>
        <div className="right-footer">
          {t(
            'Xmemoは非公式のローカルSNSシミュレーションです。Xと提携していません。データはこのブラウザ内に保存されます。',
          )}
        </div>
      </aside>
      <nav className="bottom-nav" aria-label={t('モバイルナビゲーション')}>
        {nav
          .filter((n) => ['home', 'explore', 'notifications', 'messages'].includes(n.page))
          .map(({ page: item, label, icon: Icon }) => (
            <button key={item} onClick={() => go(item)} aria-label={t(label)}>
              <Icon />
              {item === 'notifications' && unread > 0 && (
                <span className="nav-unread" aria-label={`${unread} ${t('未読')}`}>
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </button>
          ))}
      </nav>
      <button
        className="fab"
        onClick={() => setModal({ type: 'compose' })}
        aria-label={t('ポストする')}
      >
        <Feather />
      </button>
      {drawer && (
        <div className="drawer-backdrop" onClick={() => setDrawer(false)} role="presentation">
          <aside
            className="mobile-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={t('メニュー')}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="drawer-top">
              <div className="drawer-top-line">
                <Avatar account={active} size={48} onClick={() => active && profile(active.id)} />
                <button
                  className="icon-button"
                  onClick={() => setDrawerAccounts(!drawerAccounts)}
                  aria-label={t('アカウントを切り替え')}
                  aria-expanded={drawerAccounts}
                >
                  <ChevronDown />
                </button>
              </div>
              <strong>
                {active?.name}
                <IdentityMarks account={active} onProfile={profile} />
              </strong>
              <span className="muted">@{active?.handle}</span>
              <div className="drawer-counts">
                <span>
                  <b>
                    {formatExactCount(
                      (active?.followingBase ?? 0) +
                        follows.filter((f) => f.followerId === active?.id).length,
                      prefs.language,
                    )}
                  </b>{' '}
                  {t('フォロー中')}
                </span>
                <span>
                  <b>
                    {formatExactCount(
                      active
                        ? displayedFollowerCount(
                            active,
                            follows.filter((f) => f.followingId === active.id).length,
                          )
                        : 0,
                      prefs.language,
                    )}
                  </b>{' '}
                  {t('フォロワー')}
                </span>
              </div>
            </div>
            {drawerAccounts && (
              <div className="drawer-accounts">
                {accounts.map((a) => (
                  <button
                    key={a.id}
                    className="drawer-account"
                    onClick={() => {
                      setActiveId(a.id);
                      setDrawer(false);
                      setDrawerAccounts(false);
                      go('home');
                    }}
                  >
                    <Avatar account={a} size={40} />
                    <span className="switcher-label">
                      <strong>
                        {a.name}
                        <IdentityMarks account={a} onProfile={profile} />
                      </strong>
                      <small className="muted">@{a.handle}</small>
                      {notifications.some((n) => n.accountId === a.id && !n.read) && (
                        <small className="account-unread">
                          {notifications.filter((n) => n.accountId === a.id && !n.read).length}{' '}
                          {t('未読')}
                        </small>
                      )}
                      <small className="muted">
                        {formatExactCount(
                          displayedFollowerCount(
                            a,
                            follows.filter((f) => f.followingId === a.id).length,
                          ),
                          prefs.language,
                        )}{' '}
                        {t('フォロワー')}
                      </small>
                    </span>
                    {a.id === active?.id && <Check size={18} />}
                  </button>
                ))}
                <button
                  className="drawer-account"
                  onClick={() => {
                    setDrawer(false);
                    setDrawerAccounts(false);
                    setModal({ type: 'account' });
                  }}
                >
                  <span className="drawer-plus">
                    <Plus size={20} />
                  </span>
                  {t('アカウントを追加')}
                </button>
              </div>
            )}
            <nav className="drawer-nav" aria-label={t('モバイルナビゲーション')}>
              {nav.map(({ page: item, label, icon: Icon }) => (
                <button
                  key={item}
                  className={`drawer-nav-link ${page === item ? 'active' : ''}`}
                  onClick={() => (item === 'profile' ? profile(active?.id ?? '') : go(item))}
                >
                  <Icon />
                  <span>
                    {t(
                      item === 'explore'
                        ? '検索'
                        : item === 'settings'
                          ? '設定とプライバシー'
                          : label,
                    )}
                  </span>
                </button>
              ))}
            </nav>
          </aside>
        </div>
      )}
      {modal && active && (
        <Dialog
          title={t(modalTitle(modal))}
          onClose={() => setModal(null)}
          variant={modal.type === 'editProfile' ? 'profile' : undefined}
        >
          <ModalContent
            modal={modal}
            active={active}
            prefs={prefs}
            drafts={drafts}
            folders={folders}
            alert={alert}
            close={() => setModal(null)}
            setActiveId={setActiveId}
            submitPost={submitPost}
          />
        </Dialog>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
function modalTitle(modal: NonNullable<Modal>) {
  return (
    {
      compose: 'ポストする',
      account: 'アカウントを追加',
      editProfile: 'プロフィールを編集',
      editPost: '投稿を編集',
      counts: 'エンゲージメントを編集',
      datetime: '投稿日時を編集',
      sim: '自動エンゲージメント設定',
      deletePost: '投稿を削除',
      deleteAccount: 'アカウントを削除',
      newList: 'リストを作成',
      newFolder: 'フォルダを作成',
      reminder: 'リマインダー',
      bookmarkFolder: 'フォルダに保存',
      drafts: '下書き',
      confirmClear: 'すべてのデータを削除',
    } as Record<string, string>
  )[modal.type];
}
function Empty({
  title,
  detail,
  action,
  label,
}: {
  title: string;
  detail: string;
  action?: () => void;
  label?: string;
}) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      <p>{detail}</p>
      {action && (
        <button className="primary" onClick={action}>
          {label}
        </button>
      )}
    </div>
  );
}
function FirstRun({
  onCreate,
}: {
  onCreate: (input: {
    name: string;
    handle: string;
    avatar?: File;
    badge?: Account['badge'];
    avatarShape?: Account['avatarShape'];
    avatarRadius?: number;
  }) => Promise<void>;
}) {
  const t = useT();
  const [name, setName] = useState(''),
    [handle, setHandle] = useState(''),
    [avatar, setAvatar] = useState<File>(),
    [badge, setBadge] = useState<Account['badge']>('none'),
    [shape, setShape] = useState<Account['avatarShape']>('round');
  return (
    <div style={{ maxWidth: 440, margin: '8vh auto', padding: 24 }}>
      <img src="/icon.svg" width="54" alt="Xmemo" />
      <h1 style={{ fontSize: '2rem', fontWeight: 800, margin: '20px 0 8px' }}>
        {t('Xmemoへようこそ')}
      </h1>
      <p className="help">
        {t(
          '非公式のローカルSNSシミュレーションです。データはこのブラウザ内に保存されます。ブラウザデータを削除すると失われる可能性があるため、定期的にバックアップしてください。ローカルアカウントは認証機能ではなく、同じブラウザを使う人なら切り替えられます。',
        )}
      </p>
      <div className="field">
        <label htmlFor="first-name">{t('表示名')}</label>
        <input id="first-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </div>
      <div className="field">
        <label htmlFor="first-handle">{t('ユーザーID')}</label>
        <input
          id="first-handle"
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          placeholder={t('半角英数字と _')}
        />
      </div>
      <div className="field">
        <label htmlFor="first-avatar">{t('プロフィール画像')}</label>
        <input
          id="first-avatar"
          type="file"
          accept="image/*"
          onChange={(e) => setAvatar(e.target.files?.[0])}
        />
      </div>
      <div className="field">
        <label htmlFor="first-badge">{t('認証マーク（ローカル装飾）')}</label>
        <select
          id="first-badge"
          value={badge}
          onChange={(e) => setBadge(e.target.value as Account['badge'])}
        >
          <option value="none">{t('なし')}</option>
          <option value="blue">{t('ブルー')}</option>
          <option value="gold">{t('ゴールド')}</option>
          <option value="gray">{t('グレー')}</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="first-shape">{t('アイコン形状')}</label>
        <select
          id="first-shape"
          value={shape}
          onChange={(e) => setShape(e.target.value as Account['avatarShape'])}
        >
          <option value="round">{t('丸型')}</option>
          <option value="square">{t('四角型')}</option>
        </select>
      </div>
      <button
        className="primary"
        style={{ width: '100%', marginTop: 15 }}
        disabled={!name || !handle}
        onClick={() => onCreate({ name, handle, avatar, badge, avatarShape: shape })}
      >
        {t('アカウントを作成')}
      </button>
    </div>
  );
}
function AccountRow({
  account,
  onClick,
  active,
  follows,
}: {
  account: Account;
  onClick: () => void;
  active?: Account;
  follows: { followerId: string; followingId: string }[];
}) {
  const t = useT();
  return (
    <div className="right-row" style={{ display: 'flex', gap: 9, alignItems: 'center' }}>
      <Avatar account={account} size={38} onClick={onClick} />
      <button
        onClick={onClick}
        style={{
          border: 0,
          background: 'none',
          textAlign: 'left',
          color: 'var(--text)',
          flex: 1,
          minWidth: 0,
        }}
      >
        <strong>
          {account.name}
          <IdentityMarks account={account} />
        </strong>
        <span className="muted" style={{ display: 'block' }}>
          @{account.handle}
        </span>
      </button>
      {active && active.id !== account.id && (
        <button className="outline" onClick={() => toggleFollow(active.id, account.id)}>
          {t(
            follows.some((f) => f.followerId === active.id && f.followingId === account.id)
              ? 'フォロー中'
              : 'フォロー',
          )}
        </button>
      )}
    </div>
  );
}
function SearchHistory({
  accountId,
  onSearch,
}: {
  accountId: string;
  onSearch: (s: string) => void;
}) {
  const t = useT();
  const history =
    useLiveQuery(
      () => db.searchHistory.where('accountId').equals(accountId).reverse().limit(6).toArray(),
      [accountId],
    ) ?? [];
  return history.length ? (
    <div>
      <div className="setting-row">
        <strong>{t('最近の検索')}</strong>
        <button
          className="outline"
          onClick={() => db.searchHistory.where('accountId').equals(accountId).delete()}
        >
          {t('消去')}
        </button>
      </div>
      {history.map((h) => (
        <button key={h.id} className="menu-item" onClick={() => onSearch(h.query)}>
          {h.query}
        </button>
      ))}
    </div>
  ) : null;
}
function ProfileView({
  account,
  accounts,
  active,
  posts,
  likes,
  reposts,
  follows,
  tab,
  setTab,
  renderPost,
  onProfile,
  alert,
  edit,
  onFollow,
}: {
  account: Account;
  accounts: Account[];
  active?: Account;
  posts: Post[];
  likes: { accountId: string; postId: string }[];
  reposts: { accountId: string; postId: string }[];
  follows: { followerId: string; followingId: string }[];
  tab: string;
  setTab: (v: string) => void;
  renderPost: (p: Post, repostedBy?: Account, entryKey?: string) => React.ReactNode;
  onProfile: (id: string) => void;
  alert: (message: string) => void;
  edit: () => void;
  onFollow: () => void;
}) {
  const t = useT();
  const language = useUI((state) => state.prefs.language);
  const [followList, setFollowList] = useState<'following' | 'followers' | ''>('');
  const [memberList, setMemberList] = useState(false);
  const [memberQuery, setMemberQuery] = useState('');
  const members = accounts.filter((candidate) => candidate.affiliationAccountId === account.id);
  const [headerUrl, setHeaderUrl] = useState('');
  const [viewer, setViewer] = useState<'header' | 'avatar' | ''>('');
  const media = useLiveQuery(
    () => (account.headerMediaId ? db.media.get(account.headerMediaId) : undefined),
    [account.headerMediaId],
  );
  useEffect(() => {
    if (!media) {
      setHeaderUrl('');
      return;
    }
    const url = URL.createObjectURL(media.blob);
    setHeaderUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [media]);
  const own = active?.id === account.id;
  const followsYou =
    !own &&
    Boolean(
      active &&
      follows.some(
        (follow) => follow.followerId === account.id && follow.followingId === active.id,
      ),
    );
  const selected = posts.filter((p) =>
    tab === 'リポスト'
      ? reposts.some((r) => r.accountId === account.id && r.postId === p.id)
      : tab === 'いいね'
        ? likes.some((l) => l.accountId === account.id && l.postId === p.id)
        : p.accountId === account.id &&
          (tab === 'ポスト'
            ? !p.replyToId
            : tab === '返信'
              ? !!p.replyToId
              : tab === 'メディア'
                ? p.mediaIds.length > 0
                : account.pinnedPostId === p.id),
  );
  if (tab === 'ポスト' && account.pinnedPostId)
    selected.sort(
      (a, b) => Number(b.id === account.pinnedPostId) - Number(a.id === account.pinnedPostId),
    );
  return (
    <>
      <div
        className="profile-header"
        style={{ backgroundColor: account.profileColor ?? undefined }}
      >
        {headerUrl && (
          <button
            className="profile-banner-button"
            onClick={() => setViewer('header')}
            aria-label={t('ヘッダー画像を拡大')}
          >
            <img
              src={headerUrl}
              alt={t('ヘッダー')}
              style={{
                objectPosition: `${account.headerCrop?.x ?? 50}% ${account.headerCrop?.y ?? 50}%`,
                transform: `scale(${account.headerCrop?.zoom ?? 1})`,
              }}
            />
          </button>
        )}
      </div>
      <div className="profile-info">
        <div className="profile-actions">
          <span className="profile-avatar-wrap">
            <Avatar account={account} size={130} onClick={() => setViewer('avatar')} />
          </span>
          <button className="outline" onClick={own ? edit : onFollow}>
            {t(
              own
                ? 'プロフィールを編集'
                : follows.some((f) => f.followerId === active?.id && f.followingId === account.id)
                  ? 'フォロー解除'
                  : 'フォロー',
            )}
          </button>
        </div>
        <h2 className="profile-name">
          <span className="profile-name-text">{account.name}</span>
          <IdentityMarks account={account} size={21} onProfile={onProfile} />
        </h2>
        <div className="profile-handle-line">
          <span className="muted">@{account.handle}</span>
          {followsYou && <span className="follows-you">{t('フォローされています')}</span>}
        </div>
        {account.bio && (
          <p className="profile-bio">
            <RichText
              text={account.bio}
              accounts={accounts}
              mentionIds={account.bioMentionIds}
              onProfile={onProfile}
            />
          </p>
        )}
        <div className="profile-meta">
          {account.category && (
            <span>
              <BriefcaseBusiness size={16} />
              {account.category}
            </span>
          )}
          {account.location && (
            <span>
              <MapPin size={16} />
              {account.location}
            </span>
          )}
          {safeUrl(account.website) && (
            <a href={safeUrl(account.website)} target="_blank" rel="noopener noreferrer">
              <LinkIcon size={16} />
              {account.website}
            </a>
          )}
          {account.birthday && (
            <span>
              <Cake size={16} />
              {t('誕生日')} {account.birthday}
            </span>
          )}
          <span>
            <CalendarDays size={16} />
            {t('登録日')}{' '}
            {new Date(account.createdAt).toLocaleDateString(language === 'ja' ? 'ja-JP' : 'en-US')}
          </span>
        </div>
        <div className="profile-follow-counts">
          <button onClick={() => setFollowList('following')}>
            <strong>
              {formatExactCount(
                (account.followingBase ?? 0) +
                  follows.filter((f) => f.followerId === account.id).length,
                language,
              )}
            </strong>{' '}
            {t('フォロー中')}
          </button>
          <button onClick={() => setFollowList('followers')}>
            <strong>
              {formatExactCount(
                displayedFollowerCount(
                  account,
                  follows.filter((f) => f.followingId === account.id).length,
                ),
                language,
              )}
            </strong>{' '}
            {t('フォロワー')}
          </button>
        </div>
        {(members.length > 0 || own) && (
          <button className="profile-member-link" onClick={() => setMemberList(true)}>
            {t('所属メンバー')} · {formatExactCount(members.length, language)}
          </button>
        )}
      </div>
      {!own && active && (
        <div style={{ display: 'flex', gap: 8, padding: '0 16px 12px' }}>
          <button
            className="outline"
            onClick={() =>
              db.accounts.update(active.id, {
                mutedIds: active.mutedIds.includes(account.id)
                  ? active.mutedIds.filter((x) => x !== account.id)
                  : [...active.mutedIds, account.id],
              })
            }
          >
            {t(active.mutedIds.includes(account.id) ? 'ミュート解除' : 'ミュート')}
          </button>
          <button
            className="outline"
            onClick={() =>
              db.accounts.update(active.id, {
                blockedIds: active.blockedIds.includes(account.id)
                  ? active.blockedIds.filter((x) => x !== account.id)
                  : [...active.blockedIds, account.id],
              })
            }
          >
            {t(active.blockedIds.includes(account.id) ? 'ブロック解除' : 'ブロック')}
          </button>
        </div>
      )}
      <div className="tabs profile-tabs">
        {['ポスト', '返信', 'リポスト', 'メディア', 'いいね', 'ハイライト'].map((tabLabel) => (
          <button
            key={tabLabel}
            className={`tab ${tab === tabLabel ? 'selected' : ''}`}
            onClick={() => setTab(tabLabel)}
          >
            {t(tabLabel)}
          </button>
        ))}
      </div>
      {selected.map((post) => (
        <div key={post.id}>
          {tab === 'ポスト' && account.pinnedPostId === post.id && (
            <div
              className="help"
              style={{ padding: '8px 16px 0 72px', display: 'flex', gap: 6, alignItems: 'center' }}
            >
              <Pin size={14} /> {t('固定済み')}
            </div>
          )}
          {renderPost(
            post,
            tab === 'リポスト' ? account : undefined,
            tab === 'リポスト' ? `profile-repost-${post.id}` : undefined,
          )}
        </div>
      ))}
      {!selected.length && (
        <Empty
          title={t('ここにはまだ何もありません')}
          detail={t('このタブに表示する投稿がありません。')}
        />
      )}
      {followList && (
        <Dialog
          title={t(followList === 'following' ? 'フォロー中' : 'フォロワー')}
          onClose={() => setFollowList('')}
        >
          {follows
            .filter((f) =>
              followList === 'following'
                ? f.followerId === account.id
                : f.followingId === account.id,
            )
            .map((f) => {
              const person = accounts.find(
                (a) => a.id === (followList === 'following' ? f.followingId : f.followerId),
              );
              return person ? (
                <div className="setting-row" key={person.id}>
                  <Avatar account={person} onClick={() => onProfile(person.id)} />
                  <button className="affiliation-person" onClick={() => onProfile(person.id)}>
                    <strong>{person.name}</strong>
                    <IdentityMarks account={person} onProfile={onProfile} />
                    <span className="muted">@{person.handle}</span>
                  </button>
                </div>
              ) : null;
            })}
        </Dialog>
      )}
      {memberList && (
        <Dialog title={t('所属メンバー')} onClose={() => setMemberList(false)}>
          <p className="help">
            {t('Xmemo内だけの所属シミュレーションです。実際の所属や認証を証明しません。')}
          </p>
          {members.length === 0 && <p className="help">{t('所属メンバーはいません')}</p>}
          {members.map((member) => (
            <div className="setting-row" key={member.id}>
              <Avatar
                account={member}
                onClick={() => {
                  setMemberList(false);
                  onProfile(member.id);
                }}
              />
              <button
                className="affiliation-person"
                onClick={() => {
                  setMemberList(false);
                  onProfile(member.id);
                }}
              >
                <strong>{member.name}</strong>
                <IdentityMarks
                  account={member}
                  onProfile={(id) => {
                    setMemberList(false);
                    onProfile(id);
                  }}
                />
                <span className="muted">@{member.handle}</span>
                {member.bio && <small>{member.bio}</small>}
              </button>
              {own && (
                <button
                  className="outline"
                  onClick={async () => {
                    try {
                      await setAffiliation(member.id);
                    } catch (error) {
                      alert(String(error));
                    }
                  }}
                >
                  {t('所属解除')}
                </button>
              )}
            </div>
          ))}
          {own && (
            <div className="field">
              <label htmlFor="member-search">{t('メンバーを追加')}</label>
              <input
                id="member-search"
                type="search"
                value={memberQuery}
                onChange={(event) => setMemberQuery(event.target.value)}
                placeholder={t('アカウントを検索')}
              />
              <div className="affiliation-options">
                {accounts
                  .filter(
                    (candidate) =>
                      candidate.id !== account.id &&
                      candidate.affiliationAccountId !== account.id &&
                      `${candidate.name} ${candidate.handle}`
                        .toLowerCase()
                        .includes(memberQuery.toLowerCase()),
                  )
                  .sort((a, b) => Number(b.badge === 'gold') - Number(a.badge === 'gold'))
                  .slice(0, 30)
                  .map((candidate) => (
                    <button
                      className="menu-item"
                      key={candidate.id}
                      onClick={async () => {
                        try {
                          await setAffiliation(candidate.id, account.id);
                          setMemberQuery('');
                        } catch (error) {
                          alert(String(error));
                        }
                      }}
                    >
                      <Avatar account={candidate} size={32} />
                      <span className="affiliation-option-label">
                        <strong>
                          {candidate.name}{' '}
                          <IdentityMarks account={candidate} onProfile={onProfile} />
                        </strong>
                        <small className="muted">@{candidate.handle}</small>
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </Dialog>
      )}
      {viewer && (viewer === 'header' ? account.headerMediaId : account.avatarMediaId) && (
        <ImageViewer
          ids={[viewer === 'header' ? account.headerMediaId! : account.avatarMediaId!]}
          onClose={() => setViewer('')}
        />
      )}
    </>
  );
}
