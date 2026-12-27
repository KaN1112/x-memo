'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bookmark as BookmarkIcon,
  ChartNoAxesColumn,
  Ellipsis,
  Heart,
  MessageCircle,
  Repeat2,
  Share,
  X,
  Image as ImageIcon,
  CalendarDays,
  ListTodo,
  BarChart3,
} from 'lucide-react';
import { db } from '@/lib/db';
import { formatCount, formatExactCount, safeUrl } from '@/lib/actions';
import { ImageViewer } from './ImageViewer';
import { displayedCounts } from '@/lib/simulation';
import { useT } from '@/lib/i18n';
import {
  type Account,
  type AppPrefs,
  type Counts,
  type Post,
  type ReactionRecord,
  type Bookmark,
  zeroCounts,
} from '@/lib/model';

export function Avatar({
  account,
  size = 40,
  onClick,
}: {
  account?: Account;
  size?: number;
  onClick?: () => void;
}) {
  const t = useT();
  const media = useLiveQuery(
    () => (account?.avatarMediaId ? db.media.get(account.avatarMediaId) : undefined),
    [account?.avatarMediaId],
  );
  const [src, setSrc] = useState('');
  useEffect(() => {
    if (!media) {
      setSrc('');
      return;
    }
    const url = URL.createObjectURL(media.blob);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [media]);
  const style = {
    width: size,
    height: size,
    borderRadius: account?.avatarShape === 'square' ? `${account.avatarRadius}px` : '50%',
  };
  const content = src ? (
    <img
      src={src}
      alt=""
      style={{
        objectPosition: `${account?.avatarCrop?.x ?? 50}% ${account?.avatarCrop?.y ?? 50}%`,
        transform: `scale(${account?.avatarCrop?.zoom ?? 1})`,
      }}
    />
  ) : (
    (account?.name?.[0] ?? '?').toUpperCase()
  );
  return onClick ? (
    <button
      type="button"
      className="avatar"
      onClick={onClick}
      aria-label={account?.name ?? t('アカウント')}
      style={style}
    >
      {content}
    </button>
  ) : (
    <span className="avatar" aria-label={account?.name ?? t('アカウント')} style={style}>
      {content}
    </span>
  );
}
export function BadgeMark({ account }: { account?: Account }) {
  const t = useT();
  if (!account || account.badge === 'none') return null;
  const color =
    account.badge === 'blue' ? '#1d9bf0' : account.badge === 'gold' ? '#e7b544' : '#829aab';
  return (
    <span
      className="badge"
      title={t('ローカル設定の装飾です。実際の本人確認や企業認証ではありません。')}
      aria-label={t('ローカル装飾バッジ')}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill={color}>
        <path d="M12 1.5 15 3l3.4.1 1.4 3 2.7 2.1-.7 3.3.7 3.3-2.7 2.1-1.4 3-3.4.1-3 1.5-3-1.5-3.4-.1-1.4-3-2.7-2.1.7-3.3-.7-3.3 2.7-2.1 1.4-3L9 3z" />
        <path
          d="m7.4 11.8 3.1 3.1 6.2-6.4"
          fill="none"
          stroke="#fff"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
function OneMedia({ mediaId, onOpen }: { mediaId: string; onOpen: () => void }) {
  const media = useLiveQuery(() => db.media.get(mediaId), [mediaId]);
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!media) return;
    const value = URL.createObjectURL(media.blob);
    setUrl(value);
    return () => URL.revokeObjectURL(value);
  }, [media]);
  if (!media || !url) return <div style={{ minHeight: 150, background: 'var(--hover)' }} />;
  return media.mime.startsWith('video/') ? (
    <video
      controls
      src={url}
      aria-label={media.name}
      onClick={(event) => event.stopPropagation()}
    />
  ) : (
    <button
      type="button"
      className="media-button"
      data-media
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
      aria-label={`画像を拡大: ${media.name}`}
    >
      <img src={url} alt={media.name} loading="lazy" />
    </button>
  );
}
export function MediaGrid({ ids }: { ids: string[] }) {
  const [viewer, setViewer] = useState<number | null>(null);
  if (!ids.length) return null;
  return (
    <div className={`media-grid ${['', 'one', 'two', 'three', 'four'][Math.min(4, ids.length)]}`}>
      {ids.map((mediaId) => (
        <OneMedia key={mediaId} mediaId={mediaId} onOpen={() => setViewer(ids.indexOf(mediaId))} />
      ))}
      {viewer !== null && (
        <ImageViewer ids={ids} initial={viewer} onClose={() => setViewer(null)} />
      )}
    </div>
  );
}
export function RichText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+|#[\p{L}\p{N}_]+|@[a-z0-9_]+)/giu);
  return (
    <span>
      {parts.map((part, i) => {
        const url = /^https?:\/\//.test(part) ? safeUrl(part) : '';
        return url ? (
          <a
            key={i}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
          >
            {part}
          </a>
        ) : /^#|^@/.test(part) ? (
          <span key={i} style={{ color: 'var(--accent)' }}>
            {part}
          </span>
        ) : (
          part
        );
      })}
    </span>
  );
}
export function Dialog({
  title,
  children,
  onClose,
  footer,
  variant,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  variant?: 'profile';
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const previous = document.activeElement as HTMLElement | null;
    ref.current
      ?.querySelector<HTMLElement>(
        'input:not([disabled]),textarea:not([disabled]),button:not([disabled])',
      )
      ?.focus();
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
      if (e.key === 'Tab' && ref.current) {
        const elements = [
          ...ref.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),a[href]',
          ),
        ].filter((el) => el.offsetParent !== null);
        if (elements.length) {
          const first = elements[0],
            last = elements[elements.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };
    document.addEventListener('keydown', handler);
    return () => {
      document.removeEventListener('keydown', handler);
      document.body.style.overflow = previousOverflow;
      previous?.focus();
    };
  }, []);
  return (
    <div
      className="overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`modal ${variant === 'profile' ? 'profile-modal' : ''}`}
      >
        <div className="modal-header">
          <button className="icon-button" onClick={onClose} aria-label={t('閉じる')}>
            <X />
          </button>
          <h2 style={{ margin: 0 }}>{title}</h2>
          {variant === 'profile' && (
            <button type="submit" form="profile-form" className="primary profile-save">
              {t('保存')}
            </button>
          )}
        </div>
        <div className="modal-content">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}
export type PostAction =
  | 'reply'
  | 'thread'
  | 'quote'
  | 'edit'
  | 'delete'
  | 'counts'
  | 'datetime'
  | 'duplicate'
  | 'pin'
  | 'sim'
  | 'archive'
  | 'reminder'
  | 'details'
  | 'copy'
  | 'share'
  | 'bookmarkFolder';
export function PostCard({
  post,
  accounts,
  prefs,
  activeId,
  likes,
  reposts,
  bookmarks,
  onAction,
  onProfile,
  onToggle,
}: {
  post: Post;
  accounts: Account[];
  prefs: AppPrefs;
  activeId: string;
  likes: ReactionRecord[];
  reposts: ReactionRecord[];
  bookmarks: Bookmark[];
  onAction: (action: PostAction, post: Post) => void;
  onProfile: (id: string) => void;
  onToggle: (kind: 'likes' | 'reposts' | 'bookmarks', post: Post) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const replies =
    useLiveQuery(() => db.posts.where('replyToId').equals(post.id).count(), [post.id]) ?? 0;
  const quotes =
    useLiveQuery(() => db.posts.where('quoteId').equals(post.id).count(), [post.id]) ?? 0;
  const account = accounts.find((a) => a.id === post.accountId);
  const actual: Counts = {
    ...zeroCounts(),
    likes: likes.filter((x) => x.postId === post.id).length,
    reposts: reposts.filter((x) => x.postId === post.id).length,
    bookmarks: bookmarks.filter((x) => x.postId === post.id).length,
    replies,
    quotes,
  };
  const counts = displayedCounts(post, actual);
  const mine = activeId === post.accountId;
  const liked = likes.some((x) => x.postId === post.id && x.accountId === activeId);
  const reposted = reposts.some((x) => x.postId === post.id && x.accountId === activeId);
  const bookmarked = bookmarks.some((x) => x.postId === post.id && x.accountId === activeId);
  const menu: [PostAction, string][] = mine
    ? [
        ['edit', '投稿を編集'],
        ['quote', '引用する'],
        ['thread', 'スレッドに続ける'],
        ['counts', 'エンゲージメントを編集'],
        ['sim', '自動エンゲージメント設定'],
        ['datetime', '投稿日時を編集'],
        ['pin', 'プロフィールに固定'],
        ['duplicate', '投稿を複製'],
        ['archive', 'アーカイブ'],
        ['reminder', 'リマインダー'],
        ['copy', 'リンクをコピー'],
        ['delete', '投稿を削除'],
      ]
    : [
        ['quote', '引用する'],
        ['sim', '自動エンゲージメント設定'],
        ['bookmarkFolder', 'フォルダに保存'],
        ['reminder', 'リマインダー'],
        ['copy', 'リンクをコピー'],
      ];
  return (
    <article
      className="post"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          onAction('details', post);
        }
      }}
      onClick={(event) => {
        if (!(event.target as HTMLElement).closest('button,a,input,video,[data-media]'))
          onAction('details', post);
      }}
      aria-label={`${account?.name ?? t('不明')} ${t('の投稿')}`}
    >
      <Avatar account={account} onClick={() => onProfile(post.accountId)} />
      <div className="post-body">
        <div className="post-title">
          <button
            className="name"
            style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer' }}
            onClick={() => onProfile(post.accountId)}
          >
            {account?.name ?? t('削除されたアカウント')}
          </button>
          <BadgeMark account={account} />
          <span
            className="muted"
            style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            @{account?.handle ?? 'deleted'}
          </span>
          <span className="muted">·</span>
          <button
            className="muted"
            onClick={() => onAction('details', post)}
            style={{ border: 0, background: 'none', padding: 0, whiteSpace: 'nowrap' }}
          >
            {new Intl.DateTimeFormat(prefs.language, { month: 'short', day: 'numeric' }).format(
              post.createdAt,
            )}
          </button>
          <div style={{ marginLeft: 'auto', position: 'relative' }}>
            <button
              className="icon-button"
              onClick={() => setOpen(!open)}
              aria-label={t('投稿メニュー')}
              aria-expanded={open}
            >
              <Ellipsis />
            </button>
            {open && (
              <div className="popover" style={{ right: 0, top: 33 }}>
                {menu.map(([action, label]) => (
                  <button
                    key={action}
                    className={`menu-item ${action === 'delete' ? 'danger' : ''}`}
                    onClick={() => {
                      setOpen(false);
                      onAction(action, post);
                    }}
                  >
                    {t(label)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        {post.replyToId && (
          <div className="muted" style={{ fontSize: '.86rem' }}>
            {t('返信')}
          </div>
        )}
        {post.threadId && (
          <div className="muted" style={{ fontSize: '.86rem' }}>
            {t('スレッド')}
          </div>
        )}
        {post.body && (
          <div className="post-text">
            <RichText text={post.body} />
          </div>
        )}
        {post.checklist?.length ? (
          <div style={{ display: 'grid', gap: 5, margin: '8px 0' }}>
            {post.checklist.map((item) => (
              <label key={item.id} style={{ display: 'flex', gap: 6 }}>
                <input
                  type="checkbox"
                  checked={item.done}
                  disabled={!mine}
                  onChange={async () => {
                    await db.posts.update(post.id, {
                      checklist: post.checklist?.map((x) =>
                        x.id === item.id ? { ...x, done: !x.done } : x,
                      ),
                    });
                  }}
                />
                <span style={{ textDecoration: item.done ? 'line-through' : undefined }}>
                  {item.text}
                </span>
              </label>
            ))}
          </div>
        ) : null}
        <MediaGrid ids={post.mediaIds} />
        {post.pollId && <PollView pollId={post.pollId} activeId={activeId} />}
        {post.quoteId && (
          <button
            className="outline"
            style={{ marginTop: 8, borderRadius: 12, width: '100%', textAlign: 'left' }}
            onClick={() => onAction('details', post)}
          >
            {t('引用した投稿を見る')}
          </button>
        )}
        <div className="post-actions">
          <button className="action" aria-label={t('返信')} onClick={() => onAction('reply', post)}>
            <MessageCircle />
            <span className="count" key={counts.replies}>
              {counts.replies ? formatCount(counts.replies, prefs.language) : ''}
            </span>
          </button>
          <button
            className={`action ${reposted ? 'reposted' : ''}`}
            aria-label={t('リポスト')}
            onClick={() => onToggle('reposts', post)}
            onContextMenu={(e) => {
              e.preventDefault();
              onAction('quote', post);
            }}
          >
            <Repeat2 />
            <span className="count" key={counts.reposts}>
              {counts.reposts ? formatCount(counts.reposts, prefs.language) : ''}
            </span>
          </button>
          <button
            className={`action ${liked ? 'liked' : ''}`}
            aria-label={t('いいね')}
            onClick={() => onToggle('likes', post)}
          >
            <Heart fill={liked ? 'currentColor' : 'none'} />
            <span className="count" key={counts.likes}>
              {counts.likes ? formatCount(counts.likes, prefs.language) : ''}
            </span>
          </button>
          <button
            className="action"
            aria-label={t('表示回数')}
            onClick={() => onAction('details', post)}
          >
            <ChartNoAxesColumn />
            <span className="count" key={counts.views}>
              {counts.views ? formatCount(counts.views, prefs.language) : ''}
            </span>
          </button>
          <button
            className={`action ${bookmarked ? 'bookmarked' : ''}`}
            aria-label={t('ブックマーク')}
            onClick={() => onToggle('bookmarks', post)}
          >
            <BookmarkIcon fill={bookmarked ? 'currentColor' : 'none'} />
          </button>
          <button className="action" aria-label={t('共有')} onClick={() => onAction('share', post)}>
            <Share />
          </button>
        </div>
      </div>
    </article>
  );
}
export function PostDetail({
  post,
  accounts,
  prefs,
  activeId,
  likes,
  reposts,
  bookmarks,
  onAction,
  onProfile,
  onToggle,
}: {
  post: Post;
  accounts: Account[];
  prefs: AppPrefs;
  activeId: string;
  likes: ReactionRecord[];
  reposts: ReactionRecord[];
  bookmarks: Bookmark[];
  onAction: (action: PostAction, post: Post) => void;
  onProfile: (id: string) => void;
  onToggle: (kind: 'likes' | 'reposts' | 'bookmarks', post: Post) => void;
}) {
  const t = useT();
  const account = accounts.find((a) => a.id === post.accountId);
  const replies =
    useLiveQuery(() => db.posts.where('replyToId').equals(post.id).count(), [post.id]) ?? 0;
  const quotes =
    useLiveQuery(() => db.posts.where('quoteId').equals(post.id).count(), [post.id]) ?? 0;
  const actual: Counts = {
    ...zeroCounts(),
    likes: likes.filter((x) => x.postId === post.id).length,
    reposts: reposts.filter((x) => x.postId === post.id).length,
    bookmarks: bookmarks.filter((x) => x.postId === post.id).length,
    replies,
    quotes,
  };
  const counts = displayedCounts(post, actual);
  const liked = likes.some((x) => x.postId === post.id && x.accountId === activeId);
  const reposted = reposts.some((x) => x.postId === post.id && x.accountId === activeId);
  const bookmarked = bookmarks.some((x) => x.postId === post.id && x.accountId === activeId);
  const exact = (value: number) => formatExactCount(value, prefs.language);
  return (
    <article className="post-detail">
      <div className="detail-author">
        <Avatar account={account} size={42} onClick={() => onProfile(post.accountId)} />
        <button className="detail-author-name" onClick={() => onProfile(post.accountId)}>
          <strong>
            {account?.name ?? t('削除されたアカウント')}
            <BadgeMark account={account} />
          </strong>
          <span className="muted">@{account?.handle ?? 'deleted'}</span>
        </button>
        <button
          className="icon-button"
          style={{ marginLeft: 'auto' }}
          onClick={() => onAction('sim', post)}
          aria-label={t('自動エンゲージメント設定')}
        >
          <Ellipsis />
        </button>
      </div>
      {post.body && (
        <div className="detail-text">
          <RichText text={post.body} />
        </div>
      )}
      <MediaGrid ids={post.mediaIds} />
      {post.pollId && <PollView pollId={post.pollId} activeId={activeId} />}
      <div className="detail-date">
        {new Intl.DateTimeFormat(prefs.language === 'ja' ? 'ja-JP' : 'en-US', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }).format(post.createdAt)}{' '}
        · <strong>{exact(counts.views)}</strong> {t('表示回数')}
      </div>
      <div className="detail-stats">
        {(
          [
            ['reposts', 'リポスト'],
            ['quotes', '引用'],
            ['replies', '返信'],
            ['likes', 'いいね'],
            ['bookmarks', 'ブックマーク'],
          ] as const
        ).map(([metric, label]) => (
          <span key={metric}>
            <strong>{exact(counts[metric])}</strong> {t(label)}
          </span>
        ))}
      </div>
      <div className="post-actions detail-actions">
        <button className="action" aria-label={t('返信')} onClick={() => onAction('reply', post)}>
          <MessageCircle />
        </button>
        <button
          className={`action ${reposted ? 'reposted' : ''}`}
          aria-label={t('リポスト')}
          onClick={() => onToggle('reposts', post)}
        >
          <Repeat2 />
        </button>
        <button
          className={`action ${liked ? 'liked' : ''}`}
          aria-label={t('いいね')}
          onClick={() => onToggle('likes', post)}
        >
          <Heart fill={liked ? 'currentColor' : 'none'} />
        </button>
        <button
          className={`action ${bookmarked ? 'bookmarked' : ''}`}
          aria-label={t('ブックマーク')}
          onClick={() => onToggle('bookmarks', post)}
        >
          <BookmarkIcon fill={bookmarked ? 'currentColor' : 'none'} />
        </button>
        <button className="action" aria-label={t('共有')} onClick={() => onAction('share', post)}>
          <Share />
        </button>
      </div>
      <p className="help detail-disclaimer">
        {t('手動設定値と自動シミュレーション値は実際のSNSの反応ではありません。')} {t('自動増加')}:{' '}
        {t('いいね')} {exact(post.sim?.increments.likes ?? 0)} · {t('表示回数')}{' '}
        {exact(post.sim?.increments.views ?? 0)}
      </p>
    </article>
  );
}
function PollView({ pollId, activeId }: { pollId: string; activeId: string }) {
  const t = useT();
  const poll = useLiveQuery(() => db.polls.get(pollId), [pollId]);
  const votes =
    useLiveQuery(() => db.pollVotes.where('pollId').equals(pollId).toArray(), [pollId]) ?? [];
  const mine = votes.find((v) => v.accountId === activeId);
  if (!poll) return null;
  return (
    <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
      {poll.options.map((option, index) => (
        <button
          key={index}
          className="outline"
          disabled={!!mine || poll.closesAt < Date.now()}
          style={{
            borderRadius: 6,
            textAlign: 'left',
            background: mine?.option === index ? 'var(--accent)' : undefined,
            color: mine?.option === index ? '#fff' : undefined,
          }}
          onClick={() =>
            db.pollVotes.add({
              id: crypto.randomUUID(),
              pollId,
              accountId: activeId,
              option: index,
            })
          }
        >
          {option}
          {mine && ` · ${votes.filter((v) => v.option === index).length}`}
        </button>
      ))}
      <small className="muted">
        {votes.length} {t('票')} · {t(poll.closesAt < Date.now() ? '終了' : '投票中')}
      </small>
    </div>
  );
}
export function Composer({
  account,
  prefs,
  onSubmit,
  onDraft,
  initial = '',
  placeholder = 'いまどうしてる？',
  compact = false,
}: {
  account?: Account;
  prefs: AppPrefs;
  onSubmit: (
    body: string,
    files: File[],
    options: { scheduledAt?: number; poll?: { options: string[]; closesAt: number } },
  ) => Promise<void>;
  onDraft?: (body: string) => void;
  initial?: string;
  placeholder?: string;
  compact?: boolean;
}) {
  const t = useT();
  const [body, setBody] = useState(initial),
    [files, setFiles] = useState<File[]>([]),
    [previews, setPreviews] = useState<{ url: string; mime: string; name: string }[]>([]),
    [schedule, setSchedule] = useState(''),
    [poll, setPoll] = useState(false),
    [options, setOptions] = useState(['', '']),
    [busy, setBusy] = useState(false);
  useEffect(() => setBody(initial), [initial]);
  useEffect(() => {
    const next = files.map((file) => ({
      url: URL.createObjectURL(file),
      mime: file.type,
      name: file.name,
    }));
    setPreviews(next);
    return () => next.forEach((item) => URL.revokeObjectURL(item.url));
  }, [files]);
  const submit = async () => {
    setBusy(true);
    try {
      await onSubmit(body, files, {
        scheduledAt: schedule ? new Date(schedule).getTime() : undefined,
        poll: poll
          ? { options: options.filter(Boolean), closesAt: Date.now() + 86400000 }
          : undefined,
      });
      setBody('');
      setFiles([]);
      setSchedule('');
      setPoll(false);
    } catch {
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`composer ${compact ? '' : 'inline'}`}>
      <Avatar account={account} />
      <div className="composer-main">
        <textarea
          aria-label={t('投稿内容')}
          placeholder={t(placeholder)}
          value={body}
          maxLength={prefs.maxPostLength}
          onChange={(e) => setBody(e.target.value)}
        />
        {files.length > 0 && (
          <div className="help">
            {files.map((f) => f.name).join('、')}{' '}
            <button
              className="icon-button"
              onClick={() => setFiles([])}
              aria-label={t('添付を削除')}
            >
              <X />
            </button>
            <div
              className={`media-grid ${['', 'one', 'two', 'three', 'four'][Math.min(4, previews.length)]}`}
            >
              {previews.map((item) =>
                item.mime.startsWith('video/') ? (
                  <video key={item.url} src={item.url} controls aria-label={item.name} />
                ) : (
                  <img key={item.url} src={item.url} alt={item.name} />
                ),
              )}
            </div>
          </div>
        )}
        {schedule && (
          <div className="help">
            {t('予約')}: {new Date(schedule).toLocaleString()}
          </div>
        )}
        {poll && (
          <div>
            {options.map((value, i) => (
              <input
                key={i}
                className="search"
                style={{ margin: '3px 0' }}
                value={value}
                onChange={(e) => setOptions(options.map((x, j) => (i === j ? e.target.value : x)))}
                placeholder={`${t('選択肢')} ${i + 1}`}
              />
            ))}
            <button className="outline" onClick={() => setOptions([...options, ''])}>
              {t('選択肢を追加')}
            </button>
          </div>
        )}
        <div className="composer-actions">
          <label className="icon-button accent" title={t('メディアを追加')}>
            <ImageIcon />
            <input
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm"
              multiple
              hidden
              onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 4))}
            />
          </label>
          <button
            className="icon-button accent"
            title={t('投票')}
            aria-label={t('投票')}
            onClick={() => setPoll(!poll)}
          >
            <BarChart3 />
          </button>
          <button
            className="icon-button accent"
            title={t('予約投稿')}
            aria-label={t('予約投稿')}
            onClick={() => {
              const value = prompt(t('予約日時 (YYYY-MM-DDTHH:MM)'));
              if (value) setSchedule(value);
            }}
          >
            <CalendarDays />
          </button>
          {onDraft && (
            <button
              className="icon-button accent"
              title={t('下書きに保存')}
              aria-label={t('下書きに保存')}
              onClick={() => onDraft(body)}
            >
              <ListTodo />
            </button>
          )}
          <span className="muted" style={{ marginLeft: 'auto', fontSize: '.84rem' }}>
            {body.length}/{prefs.maxPostLength}
          </span>
          <button
            className="primary"
            disabled={
              busy || (!body.trim() && !files.length && !poll) || body.length > prefs.maxPostLength
            }
            onClick={submit}
          >
            {t('ポストする')}
          </button>
        </div>
      </div>
    </div>
  );
}
