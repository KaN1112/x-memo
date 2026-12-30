'use client';
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bookmark as BookmarkIcon,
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
import { organizationBadgeMediaId, organizationBadgeTargetIds } from '@/lib/affiliations';
import { formatCount, formatExactCount, safeUrl } from '@/lib/actions';
import { ImageViewer } from './ImageViewer';
import { displayedCounts } from '@/lib/simulation';
import { tokenizeRichText } from '@/lib/mentions';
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
export function AffiliationBadge({
  organizationId,
  size = 16,
  onProfile,
  previewSrc,
}: {
  organizationId: string;
  size?: number;
  onProfile?: (id: string) => void;
  previewSrc?: string;
}) {
  const t = useT();
  const organization = useLiveQuery(() => db.accounts.get(organizationId), [organizationId]);
  const mediaId = organizationBadgeMediaId(organization);
  const media = useLiveQuery(() => (mediaId ? db.media.get(mediaId) : undefined), [mediaId]);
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
  if (!organization) return null;
  const open = () => {
    if (onProfile) onProfile(organizationId);
    else window.dispatchEvent(new CustomEvent('xmemo:profile', { detail: organizationId }));
  };
  return (
    <span
      className="affiliation-badge"
      role="link"
      tabIndex={0}
      title={`${organization.name} · ${t('Xmemo内の所属シミュレーション')}`}
      aria-label={`${organization.name} ${t('のプロフィールを開く')}`}
      style={{ width: size, height: size }}
      onClick={(event) => {
        event.stopPropagation();
        open();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          open();
        }
      }}
    >
      {(previewSrc === undefined ? src : previewSrc) ? (
        <img src={previewSrc === undefined ? src : previewSrc} alt="" />
      ) : (
        <span aria-hidden="true">{organization.name[0]}</span>
      )}
    </span>
  );
}
export function IdentityMarks({
  account,
  size,
  onProfile,
  previewSrc,
}: {
  account?: Account;
  size?: number;
  onProfile?: (id: string) => void;
  previewSrc?: string;
}) {
  const targetIds = organizationBadgeTargetIds(account);
  if (!account || (account.badge === 'none' && targetIds.length === 0)) return null;
  return (
    <span className="identity-marks">
      <BadgeMark account={account} />
      {targetIds.map((organizationId) => (
        <AffiliationBadge
          key={organizationId}
          organizationId={organizationId}
          size={size}
          onProfile={onProfile}
          previewSrc={organizationId === account.id ? previewSrc : undefined}
        />
      ))}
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
export function QuoteCard({
  quoteId,
  accounts,
  onOpen,
  onProfile,
}: {
  quoteId: string;
  accounts: Account[];
  onOpen?: (post: Post) => void;
  onProfile?: (id: string) => void;
}) {
  const t = useT();
  const quoted = useLiveQuery(() => db.posts.get(quoteId), [quoteId], null);
  if (quoted === null) return <div className="quote-card" aria-busy="true" />;
  if (!quoted) return <div className="quote-card missing">{t('このポストは利用できません')}</div>;
  const author = accounts.find((account) => account.id === quoted.accountId);
  return (
    <div
      className="quote-card"
      role="button"
      tabIndex={0}
      onClick={(event) => {
        event.stopPropagation();
        if (!(event.target as HTMLElement).closest('button,a,video,[data-media]')) onOpen?.(quoted);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.stopPropagation();
          onOpen?.(quoted);
        }
      }}
    >
      <div className="quote-author">
        <Avatar account={author} size={23} onClick={() => onProfile?.(quoted.accountId)} />
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onProfile?.(quoted.accountId);
          }}
        >
          <strong>{author?.name ?? t('削除されたアカウント')}</strong>
          <IdentityMarks account={author} onProfile={onProfile} />
        </button>
        <span className="muted">
          @{author?.handle ?? 'deleted'} · {new Date(quoted.createdAt).toLocaleDateString()}
        </span>
      </div>
      {quoted.body && (
        <div className="quote-text">
          <RichText
            text={quoted.body.length > 240 ? `${quoted.body.slice(0, 240)}…` : quoted.body}
            accounts={accounts}
            mentionIds={quoted.mentionIds}
            onProfile={onProfile}
          />
        </div>
      )}
      <MediaGrid ids={quoted.mediaIds} />
    </div>
  );
}
function RepostMenu({
  reposted,
  count,
  onRepost,
  onQuote,
}: {
  reposted: boolean;
  count?: string;
  onRepost: () => void;
  onQuote: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <div className="repost-menu-wrap" ref={ref}>
      <button
        className={`action ${reposted ? 'reposted' : ''}`}
        aria-label={t('リポスト')}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Repeat2 />
        <span className="count">{count}</span>
      </button>
      {open && (
        <div className="repost-popover" role="menu">
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onRepost();
            }}
          >
            <Repeat2 size={19} />
            {t(reposted ? 'リポストを取り消す' : 'リポスト')}
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onQuote();
            }}
          >
            <MessageCircle size={19} />
            {t('引用')}
          </button>
        </div>
      )}
    </div>
  );
}
export function RichText({
  text,
  accounts = [],
  mentionIds = {},
  onProfile,
  onMissing,
}: {
  text: string;
  accounts?: Account[];
  mentionIds?: Record<string, string>;
  onProfile?: (id: string) => void;
  onMissing?: () => void;
}) {
  const t = useT();
  return (
    <span>
      {tokenizeRichText(text).map((token, i) => {
        const part = token.value;
        const url = token.kind === 'url' ? safeUrl(part) : '';
        const handle = token.kind === 'mention' ? part.slice(1).toLowerCase() : '';
        const target =
          token.kind === 'mention'
            ? (accounts.find((account) => account.id === mentionIds[handle]) ??
              accounts.find((account) => account.handle.toLowerCase() === handle))
            : undefined;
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
        ) : token.kind === 'mention' ? (
          <button
            key={i}
            type="button"
            className="mention-link"
            onClick={(event) => {
              event.stopPropagation();
              if (target) onProfile?.(target.id);
              else if (onMissing) onMissing();
              else window.alert(t('このアカウントは利用できません'));
            }}
          >
            {part}
          </button>
        ) : token.kind === 'hashtag' ? (
          <span key={i} className="hashtag">
            {part}
          </span>
        ) : (
          part
        );
      })}
    </span>
  );
}
export function MentionInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  id,
  className,
  multiline = false,
  autoResize = false,
  maxLength,
  onKeyDown,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  id?: string;
  className?: string;
  multiline?: boolean;
  autoResize?: boolean;
  maxLength?: number;
  onKeyDown?: (event: ReactKeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
}) {
  const t = useT();
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const ref = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!autoResize || !multiline || !(ref.current instanceof HTMLTextAreaElement)) return;
    const field = ref.current;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, [autoResize, multiline, value]);
  const [query, setQuery] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const candidates =
    query === null
      ? []
      : accounts
          .filter(
            (account) =>
              account.handle.toLowerCase().includes(query.toLowerCase()) ||
              account.name.toLowerCase().includes(query.toLowerCase()),
          )
          .slice(0, 5);
  const change = (next: string, caret: number | null) => {
    onChange(next);
    const prefix = next.slice(0, caret ?? next.length);
    setQuery(/(?:^|[\s(])@([a-z0-9_]*)$/i.exec(prefix)?.[1] ?? null);
    setIndex(0);
  };
  const select = (account: Account) => {
    const caret = ref.current?.selectionStart ?? value.length;
    const start = caret - (query?.length ?? 0) - 1;
    if (start < 0) return;
    const replacement = `@${account.handle} `;
    onChange(value.slice(0, start) + replacement + value.slice(caret));
    setQuery(null);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(start + replacement.length, start + replacement.length);
    });
  };
  const props = {
    id,
    className,
    value,
    placeholder,
    maxLength,
    'aria-label': ariaLabel,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      change(event.target.value, event.target.selectionStart),
    onKeyDown: (event: ReactKeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (query !== null && candidates.length) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          setIndex(
            (index + candidates.length + (event.key === 'ArrowDown' ? 1 : -1)) % candidates.length,
          );
          return;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          event.preventDefault();
          select(candidates[index]);
          return;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          setQuery(null);
          return;
        }
      }
      onKeyDown?.(event);
    },
  };
  return (
    <div className="mention-editor">
      {multiline ? (
        <textarea {...props} ref={ref as React.Ref<HTMLTextAreaElement>} />
      ) : (
        <input {...props} ref={ref as React.Ref<HTMLInputElement>} />
      )}
      {query !== null && candidates.length > 0 && (
        <div className="mention-suggestions" role="listbox" aria-label={t('メンション候補')}>
          {candidates.map((account, i) => (
            <button
              type="button"
              role="option"
              aria-selected={i === index}
              key={account.id}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(account)}
            >
              <Avatar account={account} size={32} />
              <span>
                <strong>
                  {account.name}
                  <IdentityMarks account={account} />
                </strong>
                <small>@{account.handle}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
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
  repostedBy,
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
  repostedBy?: Account;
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
        [
          'pin',
          account?.pinnedPostId === post.id ? 'プロフィールの固定を解除' : 'プロフィールに固定',
        ],
        ['duplicate', '投稿を複製'],
        ['archive', 'アーカイブ'],
        ['reminder', 'リマインダー'],
        ['copy', 'リンクをコピー'],
        ['share', '共有'],
        ['delete', '投稿を削除'],
      ]
    : [
        ['quote', '引用する'],
        ['sim', '自動エンゲージメント設定'],
        ['bookmarkFolder', 'フォルダに保存'],
        ['reminder', 'リマインダー'],
        ['copy', 'リンクをコピー'],
        ['share', '共有'],
      ];
  return (
    <>
      {repostedBy && (
        <div className="repost-context">
          <Repeat2 size={15} />
          <button type="button" onClick={() => onProfile(repostedBy.id)}>
            {repostedBy.name} {t('さんがリポストしました')}
          </button>
        </div>
      )}
      <article
        className="post"
        tabIndex={0}
        onKeyDown={(event) => {
          if (
            event.target === event.currentTarget &&
            (event.key === 'Enter' || event.key === ' ')
          ) {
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
            <IdentityMarks account={account} onProfile={onProfile} />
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
                      aria-pressed={
                        action === 'pin' ? account?.pinnedPostId === post.id : undefined
                      }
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
              <RichText
                text={post.body}
                accounts={accounts}
                mentionIds={post.mentionIds}
                onProfile={onProfile}
              />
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
            <QuoteCard
              quoteId={post.quoteId}
              accounts={accounts}
              onOpen={(quoted) => onAction('details', quoted)}
              onProfile={onProfile}
            />
          )}
          <div className="post-actions">
            <button
              className="action"
              aria-label={t('返信')}
              onClick={() => onAction('reply', post)}
            >
              <MessageCircle />
              <span className="count" key={counts.replies}>
                {counts.replies ? formatCount(counts.replies, prefs.language) : ''}
              </span>
            </button>
            <RepostMenu
              reposted={reposted}
              count={counts.reposts ? formatCount(counts.reposts, prefs.language) : ''}
              onRepost={() => onToggle('reposts', post)}
              onQuote={() => onAction('quote', post)}
            />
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
              className={`action ${bookmarked ? 'bookmarked' : ''}`}
              aria-label={t('ブックマーク')}
              onClick={() => onToggle('bookmarks', post)}
            >
              <BookmarkIcon fill={bookmarked ? 'currentColor' : 'none'} />
            </button>
            <button
              className="action"
              aria-label={t('共有')}
              onClick={() => onAction('share', post)}
            >
              <Share />
            </button>
          </div>
        </div>
      </article>
    </>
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
  onShowRelated,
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
  onShowRelated: (kind: 'reposts' | 'quotes') => void;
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
            <IdentityMarks account={account} onProfile={onProfile} />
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
          <RichText
            text={post.body}
            accounts={accounts}
            mentionIds={post.mentionIds}
            onProfile={onProfile}
          />
        </div>
      )}
      <MediaGrid ids={post.mediaIds} />
      {post.quoteId && (
        <QuoteCard
          quoteId={post.quoteId}
          accounts={accounts}
          onOpen={(quoted) => onAction('details', quoted)}
          onProfile={onProfile}
        />
      )}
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
            {metric === 'reposts' || metric === 'quotes' ? (
              <button
                type="button"
                className="detail-stat-link"
                onClick={() => onShowRelated(metric)}
              >
                <strong>{exact(counts[metric])}</strong> {t(label)}
              </button>
            ) : (
              <>
                <strong>{exact(counts[metric])}</strong> {t(label)}
              </>
            )}
          </span>
        ))}
      </div>
      <div className="post-actions detail-actions">
        <button className="action" aria-label={t('返信')} onClick={() => onAction('reply', post)}>
          <MessageCircle />
        </button>
        <RepostMenu
          reposted={reposted}
          onRepost={() => onToggle('reposts', post)}
          onQuote={() => onAction('quote', post)}
        />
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
  quotePost,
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
  quotePost?: Post;
}) {
  const t = useT();
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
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
    <div className={`composer ${compact ? 'composer-dialog' : 'inline'}`}>
      <Avatar account={account} />
      <div className="composer-main">
        <MentionInput
          multiline
          autoResize
          ariaLabel={t('投稿内容')}
          placeholder={t(placeholder)}
          value={body}
          maxLength={prefs.maxPostLength}
          onChange={setBody}
        />
        {quotePost && <QuoteCard quoteId={quotePost.id} accounts={accounts} />}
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
