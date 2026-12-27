'use client';
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Camera, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import {
  createAccount,
  deletePost,
  saveMedia,
  safeUrl,
  clampCounts,
  safeCount,
} from '@/lib/actions';
import { db } from '@/lib/db';
import { createSimulation, makeRules, validateRules } from '@/lib/simulation';
import { displayedFollowerCount, rebaseFollowerCount } from '@/lib/follower-rules';
import { useT } from '@/lib/i18n';
import {
  type Account,
  type AppPrefs,
  type BookmarkFolder,
  type Draft,
  type Metric,
  type Post,
  type SimMode,
  id,
  metrics,
  now,
} from '@/lib/model';
import { Avatar, BadgeMark, Composer } from './UI';
import { SimRulesEditor } from './SimRulesEditor';
const metricLabels: Record<Metric, string> = {
  likes: 'いいね',
  replies: '返信',
  reposts: 'リポスト',
  quotes: '引用',
  bookmarks: 'ブックマーク',
  views: '表示回数',
};
import type { Modal } from './App';

export function ModalContent({
  modal,
  active,
  prefs,
  drafts,
  folders,
  alert,
  close,
  setActiveId,
  submitPost,
}: {
  modal: NonNullable<Modal>;
  active: Account;
  prefs: AppPrefs;
  drafts: Draft[];
  folders: BookmarkFolder[];
  alert: (s: string) => void;
  close: () => void;
  setActiveId: (s: string) => void;
  submitPost: (
    body: string,
    files: File[],
    options: { scheduledAt?: number; poll?: { options: string[]; closesAt: number } },
    extra?: { replyToId?: string; quoteId?: string; threadId?: string },
  ) => Promise<void>;
}) {
  const t = useT();
  const post = modal.post;
  if (modal.type === 'compose') {
    const draft = drafts.find((d) => d.id === modal.targetId);
    const initial =
      modal.targetId === 'reply'
        ? ''
        : modal.targetId === 'quote'
          ? ''
          : modal.targetId === 'thread'
            ? ''
            : (draft?.body ?? (post && !modal.targetId ? post.body : ''));
    return (
      <Composer
        compact
        account={active}
        prefs={prefs}
        initial={initial}
        onSubmit={async (body, files, options) => {
          await submitPost(body, files, options, {
            replyToId: modal.targetId === 'reply' ? post?.id : undefined,
            quoteId: modal.targetId === 'quote' ? post?.id : undefined,
            threadId: modal.targetId === 'thread' ? (post?.threadId ?? post?.id) : undefined,
          });
          if (draft) await db.drafts.delete(draft.id);
        }}
      />
    );
  }
  if (modal.type === 'account')
    return (
      <AccountForm
        onSave={async (input) => {
          try {
            const account = await createAccount(input);
            setActiveId(account.id);
            close();
            alert(t('アカウントを作成しました'));
          } catch (e) {
            alert(String(e instanceof Error ? e.message : e));
          }
        }}
      />
    );
  if (modal.type === 'editProfile')
    return (
      <ProfileForm
        account={active}
        onSave={async (changes, followersEdited) => {
          try {
            await db.transaction('rw', [db.accounts, db.follows], async () => {
              const latest = await db.accounts.get(active.id);
              if (!latest) throw new Error('アカウントが見つかりません。');
              if (followersEdited) {
                const localCount = await db.follows.where('followingId').equals(active.id).count();
                Object.assign(
                  changes,
                  rebaseFollowerCount(latest, changes.followersBase!, localCount),
                );
              }
              await db.accounts.update(active.id, changes);
            });
            close();
            alert(t('保存しました'));
          } catch (e) {
            alert(String(e));
          }
        }}
      />
    );
  if (modal.type === 'newList' || modal.type === 'newFolder')
    return <NewNamed type={modal.type} accountId={active.id} close={close} alert={alert} />;
  if (modal.type === 'confirmClear')
    return (
      <div>
        <p>
          {t(
            'このブラウザ内のXmemoデータをすべて削除します。元に戻せません。事前にバックアップしてください。',
          )}
        </p>
        <button
          className="primary"
          style={{ background: '#f4212e' }}
          onClick={async () => {
            await db.delete();
            location.reload();
          }}
        >
          {t('すべて削除')}
        </button>
      </div>
    );
  if (!post) return null;
  if (modal.type === 'editPost') return <EditPost post={post} close={close} alert={alert} />;
  if (modal.type === 'counts') return <EditCounts post={post} close={close} alert={alert} />;
  if (modal.type === 'datetime') return <EditDate post={post} close={close} alert={alert} />;
  if (modal.type === 'sim') return <EditSim post={post} close={close} alert={alert} />;
  if (modal.type === 'deletePost')
    return (
      <div>
        <p>{t('この投稿を削除します。関連メディアと操作履歴も削除されます。')}</p>
        <button
          className="primary"
          style={{ background: '#f4212e' }}
          onClick={async () => {
            await deletePost(post);
            close();
            alert(t('削除しました'));
          }}
        >
          {t('削除する')}
        </button>
      </div>
    );
  if (modal.type === 'reminder')
    return <ReminderForm post={post} active={active} close={close} alert={alert} />;
  if (modal.type === 'bookmarkFolder')
    return (
      <div>
        {folders
          .filter((f) => f.accountId === active.id)
          .map((f) => (
            <button
              className="menu-item"
              key={f.id}
              onClick={async () => {
                const b = await db.bookmarks
                  .where('[accountId+postId]')
                  .equals([active.id, post.id])
                  .first();
                if (b) await db.bookmarks.update(b.id, { folderId: f.id });
                else
                  await db.bookmarks.add({
                    id: id(),
                    accountId: active.id,
                    postId: post.id,
                    folderId: f.id,
                    createdAt: now(),
                  });
                close();
                alert(t('フォルダに保存しました'));
              }}
            >
              {f.name}
            </button>
          ))}
        {!folders.length && (
          <p className="help">{t('先にブックマーク画面でフォルダを作成してください。')}</p>
        )}
      </div>
    );
  return null;
}
function AccountForm({
  onSave,
}: {
  onSave: (v: {
    name: string;
    handle: string;
    avatar?: File;
    badge?: Account['badge'];
    avatarShape?: Account['avatarShape'];
  }) => void;
}) {
  const t = useT();
  const [name, setName] = useState(''),
    [handle, setHandle] = useState(''),
    [avatar, setAvatar] = useState<File>(),
    [badge, setBadge] = useState<Account['badge']>('none'),
    [shape, setShape] = useState<Account['avatarShape']>('round');
  return (
    <div>
      <div className="field">
        <label htmlFor="new-name">{t('表示名')}</label>
        <input id="new-name" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="new-handle">{t('ユーザーID')}</label>
        <input id="new-handle" value={handle} onChange={(e) => setHandle(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="new-avatar">{t('プロフィール画像')}</label>
        <input
          id="new-avatar"
          type="file"
          accept="image/*"
          onChange={(e) => setAvatar(e.target.files?.[0])}
        />
      </div>
      <div className="field">
        <label htmlFor="new-badge">{t('バッジ（ローカル装飾）')}</label>
        <select
          id="new-badge"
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
        <label htmlFor="new-shape">{t('アイコン形状')}</label>
        <select
          id="new-shape"
          value={shape}
          onChange={(e) => setShape(e.target.value as Account['avatarShape'])}
        >
          <option value="round">{t('丸型')}</option>
          <option value="square">{t('四角型')}</option>
        </select>
      </div>
      <button
        className="primary"
        onClick={() => onSave({ name, handle, avatar, badge, avatarShape: shape })}
      >
        {t('作成')}
      </button>
    </div>
  );
}
function useProfilePreview(mediaId?: string, file?: File) {
  const media = useLiveQuery(() => (mediaId ? db.media.get(mediaId) : undefined), [mediaId]);
  const [url, setUrl] = useState('');
  useEffect(() => {
    const blob = file ?? media?.blob;
    if (!blob) {
      setUrl('');
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file, media]);
  return url;
}
function ProfileForm({
  account,
  onSave,
}: {
  account: Account;
  onSave: (v: Partial<Account>, followersEdited: boolean) => void;
}) {
  const t = useT();
  const [name, setName] = useState(account.name),
    [handle, setHandle] = useState(account.handle),
    [bio, setBio] = useState(account.bio),
    [location, setLocation] = useState(account.location),
    [website, setWebsite] = useState(account.website),
    [birthday, setBirthday] = useState(account.birthday),
    [joinedAt, setJoinedAt] = useState(
      new Date(account.createdAt - new Date().getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16),
    ),
    [badge, setBadge] = useState(account.badge),
    [shape, setShape] = useState(account.avatarShape),
    [radius, setRadius] = useState(account.avatarRadius),
    [followingBase, setFollowingBase] = useState(account.followingBase ?? 0),
    [followersBase, setFollowersBase] = useState(account.followersBase ?? 0),
    [followersEdited, setFollowersEdited] = useState(false),
    [postsBase, setPostsBase] = useState(account.postsBase ?? 0),
    [category, setCategory] = useState(account.category ?? ''),
    [profileColor, setProfileColor] = useState(account.profileColor ?? '#1d9bf0'),
    [avatarCrop, setAvatarCrop] = useState(account.avatarCrop ?? { zoom: 1, x: 50, y: 50 }),
    [headerCrop, setHeaderCrop] = useState(account.headerCrop ?? { zoom: 1, x: 50, y: 50 }),
    [avatarRemoved, setAvatarRemoved] = useState(false),
    [headerRemoved, setHeaderRemoved] = useState(false),
    [avatar, setAvatar] = useState<File>(),
    [header, setHeader] = useState<File>();
  const localFollows = useLiveQuery(
    () => db.follows.where('followingId').equals(account.id).count(),
    [account.id],
  );
  useEffect(() => {
    if (!followersEdited && localFollows !== undefined)
      setFollowersBase(displayedFollowerCount(account, localFollows));
  }, [account, localFollows, followersEdited]);
  const avatarUrl = useProfilePreview(avatarRemoved ? undefined : account.avatarMediaId, avatar);
  const headerUrl = useProfilePreview(headerRemoved ? undefined : account.headerMediaId, header);
  return (
    <form
      id="profile-form"
      className="profile-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const normalized = handle.trim().replace(/^@/, '').toLowerCase();
        if (!/^[a-z0-9_]{1,20}$/.test(normalized)) return alert(t('ユーザーIDが無効です'));
        const duplicate = await db.accounts.where('handle').equals(normalized).first();
        if (duplicate && duplicate.id !== account.id)
          return alert(t('このユーザーIDは使用されています'));
        if (website && !safeUrl(website))
          return alert(t('Webサイトは http または https にしてください'));
        if ([followingBase, followersBase, postsBase].some((n) => safeCount(n) === null))
          return alert(t('数値は0以上の安全な整数で入力してください'));
        const joined = new Date(joinedAt).getTime();
        if (!Number.isFinite(joined)) return alert(t('利用開始日が無効です'));
        const changes: Partial<Account> = {
          name: name.trim(),
          handle: normalized,
          bio,
          location,
          website,
          birthday,
          createdAt: joined,
          badge,
          avatarShape: shape,
          avatarRadius: radius,
          followingBase,
          postsBase,
          category,
          profileColor,
          avatarCrop,
          headerCrop,
          updatedAt: now(),
        };
        if (followersEdited) changes.followersBase = followersBase;
        if (avatarRemoved) changes.avatarMediaId = undefined;
        if (headerRemoved) changes.headerMediaId = undefined;
        if (avatar) changes.avatarMediaId = await saveMedia(avatar, account.id);
        if (header) changes.headerMediaId = await saveMedia(header, account.id);
        onSave(changes, followersEdited);
      }}
    >
      <div className="profile-edit-images">
        <div className="profile-edit-banner">
          {headerUrl && (
            <img
              src={headerUrl}
              alt={t('ヘッダープレビュー')}
              style={{
                objectPosition: `${headerCrop.x}% ${headerCrop.y}%`,
                transform: `scale(${headerCrop.zoom})`,
              }}
            />
          )}
          <label
            className="edit-image-camera banner-camera"
            htmlFor="profile-header"
            aria-label={t('ヘッダー画像を変更')}
          >
            <Camera size={20} />
          </label>
          {headerUrl && (
            <button
              type="button"
              className="edit-image-remove banner-remove"
              aria-label={t('ヘッダー画像を削除')}
              onClick={() => {
                setHeader(undefined);
                setHeaderRemoved(true);
              }}
            >
              <Trash2 size={18} />
            </button>
          )}
        </div>
        <div
          className="profile-edit-avatar"
          style={{ borderRadius: shape === 'square' ? radius : '50%' }}
        >
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={t('プロフィール画像プレビュー')}
              style={{
                objectPosition: `${avatarCrop.x}% ${avatarCrop.y}%`,
                transform: `scale(${avatarCrop.zoom})`,
              }}
            />
          ) : (
            <Avatar
              account={{
                ...account,
                avatarMediaId: undefined,
                avatarShape: shape,
                avatarRadius: radius,
              }}
              size={80}
            />
          )}
          <label
            className="edit-image-camera"
            htmlFor="profile-avatar"
            aria-label={t('プロフィール画像を変更')}
          >
            <Camera size={18} />
          </label>
          {avatarUrl && (
            <button
              type="button"
              className="edit-image-remove"
              aria-label={t('プロフィール画像を削除')}
              onClick={() => {
                setAvatar(undefined);
                setAvatarRemoved(true);
              }}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
        <input
          className="visually-hidden"
          id="profile-avatar"
          type="file"
          accept="image/*"
          onChange={(e) => {
            setAvatar(e.target.files?.[0]);
            setAvatarRemoved(false);
          }}
        />
        <input
          className="visually-hidden"
          id="profile-header"
          type="file"
          accept="image/*"
          onChange={(e) => {
            setHeader(e.target.files?.[0]);
            setHeaderRemoved(false);
          }}
        />
      </div>
      <details className="crop-controls">
        <summary>{t('画像の拡大・位置を調整')}</summary>
        {(
          [
            ['ヘッダー', headerCrop, setHeaderCrop],
            ['アイコン', avatarCrop, setAvatarCrop],
          ] as const
        ).map(([label, crop, setCrop]) => (
          <div key={label}>
            <strong>{t(label)}</strong>
            {(['zoom', 'x', 'y'] as const).map((key) => (
              <label key={key}>
                {t(key === 'zoom' ? '拡大率' : key === 'x' ? '横位置' : '縦位置')}
                <input
                  type="range"
                  min={key === 'zoom' ? 1 : 0}
                  max={key === 'zoom' ? 3 : 100}
                  step={key === 'zoom' ? 0.05 : 1}
                  value={crop[key]}
                  onChange={(event) => setCrop({ ...crop, [key]: Number(event.target.value) })}
                />
              </label>
            ))}
          </div>
        ))}
      </details>
      <div className="field">
        <label htmlFor="profile-name">{t('表示名')}</label>
        <input id="profile-name" required value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="profile-handle">{t('ユーザーID')}</label>
        <input
          id="profile-handle"
          required
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="profile-bio">{t('自己紹介')}</label>
        <textarea id="profile-bio" value={bio} onChange={(e) => setBio(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="profile-category">{t('カテゴリー')}</label>
        <input
          id="profile-category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="profile-location">{t('場所')}</label>
        <input
          id="profile-location"
          value={location}
          onChange={(e) => setLocation(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="profile-website">{t('Webサイト')}</label>
        <input id="profile-website" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>
      <div className="profile-field-grid">
        <div className="field">
          <label htmlFor="profile-birthday">{t('誕生日')}</label>
          <input
            id="profile-birthday"
            type="date"
            value={birthday}
            onChange={(e) => setBirthday(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="profile-joined">{t('登録日')}</label>
          <input
            id="profile-joined"
            type="datetime-local"
            required
            value={joinedAt}
            onChange={(e) => setJoinedAt(e.target.value)}
          />
        </div>
      </div>
      <div className="field">
        <label htmlFor="profile-badge">{t('認証マーク（ローカル装飾）')}</label>
        <div className="badge-options" id="profile-badge">
          {(['none', 'blue', 'gold', 'gray'] as const).map((value) => (
            <button
              type="button"
              key={value}
              className={badge === value ? 'selected' : ''}
              onClick={() => setBadge(value)}
              aria-pressed={badge === value}
            >
              {value !== 'none' && <BadgeMark account={{ ...account, badge: value }} />}
              {t(
                {
                  none: 'なし',
                  blue: 'ブルーバッジ',
                  gold: 'ゴールド企業バッジ',
                  gray: 'グレー組織バッジ',
                }[value],
              )}
            </button>
          ))}
        </div>
        <small className="help">
          {t('自分用の表示です。実際の本人確認や企業認証ではありません。')}
        </small>
      </div>
      <div className="field">
        <label htmlFor="profile-shape">{t('アイコン形状')}</label>
        <select
          id="profile-shape"
          value={shape}
          onChange={(e) => setShape(e.target.value as Account['avatarShape'])}
        >
          <option value="round">{t('丸型')}</option>
          <option value="square">{t('四角型')}</option>
        </select>
      </div>
      {shape === 'square' && (
        <div className="field">
          <label>
            {t('角丸')} {radius}px
          </label>
          <input
            type="range"
            min="0"
            max="20"
            value={radius}
            onChange={(e) => setRadius(+e.target.value)}
          />
        </div>
      )}
      <div className="profile-field-grid">
        <div className="field">
          <label htmlFor="profile-following">{t('フォロー数の手動値')}</label>
          <input
            id="profile-following"
            type="number"
            min="0"
            value={followingBase}
            onChange={(e) => setFollowingBase(+e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="profile-followers">{t('フォロワー数の手動値')}</label>
          <input
            id="profile-followers"
            type="number"
            min="0"
            value={followersBase}
            onChange={(e) => {
              setFollowersBase(+e.target.value);
              setFollowersEdited(true);
            }}
          />
        </div>
      </div>
      <div className="field">
        <label htmlFor="profile-posts">{t('表示用ポスト数')}</label>
        <input
          id="profile-posts"
          type="number"
          min="0"
          value={postsBase}
          onChange={(e) => setPostsBase(+e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="profile-color">{t('プロフィールカラー')}</label>
        <input
          id="profile-color"
          type="color"
          value={profileColor}
          onChange={(e) => setProfileColor(e.target.value)}
        />
      </div>
    </form>
  );
}
function EditPost({
  post,
  close,
  alert,
}: {
  post: Post;
  close: () => void;
  alert: (s: string) => void;
}) {
  const t = useT();
  const [body, setBody] = useState(post.body),
    [category, setCategory] = useState(post.category ?? ''),
    [tags, setTags] = useState((post.tags ?? []).join(', ')),
    [checklist, setChecklist] = useState((post.checklist ?? []).map((x) => x.text).join('\n'));
  return (
    <div>
      <div className="field">
        <label>{t('本文')}</label>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} />
      </div>
      <div className="field">
        <label>{t('カテゴリ')}</label>
        <input value={category} onChange={(e) => setCategory(e.target.value)} />
      </div>
      <div className="field">
        <label>{t('タグ（カンマ区切り）')}</label>
        <input value={tags} onChange={(e) => setTags(e.target.value)} />
      </div>
      <div className="field">
        <label>{t('チェックリスト（1行に1項目）')}</label>
        <textarea value={checklist} onChange={(e) => setChecklist(e.target.value)} />
      </div>
      <button
        className="primary"
        onClick={async () => {
          await db.posts.update(post.id, {
            body,
            category,
            tags: tags
              .split(',')
              .map((x) => x.trim())
              .filter(Boolean),
            checklist: checklist
              .split('\n')
              .filter(Boolean)
              .map((text) => ({ id: id(), text, done: false })),
            updatedAt: now(),
          });
          close();
          alert(t('保存しました'));
        }}
      >
        {t('保存')}
      </button>
    </div>
  );
}
function EditCounts({
  post,
  close,
  alert,
}: {
  post: Post;
  close: () => void;
  alert: (s: string) => void;
}) {
  const t = useT();
  const [base, setBase] = useState(post.base);
  return (
    <div>
      <p className="help">
        {t('手動設定値です。実際のローカル操作数と自動シミュレーション数は別に保存されます。')}
      </p>
      {metrics.map((metric) => (
        <div className="field" key={metric}>
          <label htmlFor={`count-${metric}`}>{t(metricLabels[metric])}</label>
          <input
            id={`count-${metric}`}
            type="number"
            min="0"
            step="1"
            value={base[metric]}
            onChange={(e) => setBase({ ...base, [metric]: +e.target.value })}
          />
        </div>
      ))}
      <button
        className="primary"
        onClick={async () => {
          if (metrics.some((metric) => safeCount(base[metric]) === null)) {
            alert(t('数値は0以上の安全な整数で入力してください'));
            return;
          }
          await db.posts.update(post.id, { base: clampCounts(base) });
          close();
          alert(t('保存しました'));
        }}
      >
        {t('保存')}
      </button>
    </div>
  );
}
function EditDate({
  post,
  close,
  alert,
}: {
  post: Post;
  close: () => void;
  alert: (s: string) => void;
}) {
  const t = useT();
  const [date, setDate] = useState(
    new Date(post.createdAt - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16),
  );
  return (
    <div>
      <div className="field">
        <label>{t('投稿日時')}</label>
        <input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <button
        className="primary"
        onClick={async () => {
          await db.posts.update(post.id, { createdAt: new Date(date).getTime() });
          close();
          alert(t('保存しました'));
        }}
      >
        {t('保存')}
      </button>
    </div>
  );
}
function EditSim({
  post,
  close,
  alert,
}: {
  post: Post;
  close: () => void;
  alert: (s: string) => void;
}) {
  const t = useT();
  const [mode, setMode] = useState<SimMode>(post.sim?.mode ?? 'off'),
    [rules, setRules] = useState(post.sim?.rules ?? makeRules('normal')),
    [status, setStatus] = useState(post.sim?.status ?? 'stopped');
  const [reset, setReset] = useState(false);
  const modes: SimMode[] = ['off', 'slow', 'normal', 'fast', 'buzz', 'random', 'custom'];
  const names = ['OFF', 'ゆっくり', '通常', '高速', 'バズ', 'ランダム', 'カスタム'];
  return (
    <div>
      <p className="help">
        {t('数値はローカルのシミュレーションです。Xや外部ユーザーによる反応ではありません。')}{' '}
        {t('現在')}: {post.sim?.trend ?? 'quiet'} / {t('自動増加')}{' '}
        {post.sim?.increments.likes ?? 0} {t('いいね')}
      </p>
      <div className="field">
        <label htmlFor="post-sim-mode">{t('モード')}</label>
        <select
          id="post-sim-mode"
          value={mode}
          onChange={(e) => {
            const next = e.target.value as SimMode;
            setMode(next);
            setStatus(next === 'off' ? 'stopped' : 'running');
            if (next !== 'custom') setRules(makeRules(next));
          }}
        >
          {modes.map((m, i) => (
            <option key={m} value={m}>
              {t(names[i])}
            </option>
          ))}
        </select>
      </div>
      {mode === 'custom' && <SimRulesEditor rules={rules} onChange={setRules} />}
      <div className="field">
        <label htmlFor="post-sim-status">{t('状態')}</label>
        <select
          id="post-sim-status"
          value={status}
          onChange={(e) => setStatus(e.target.value as typeof status)}
        >
          <option value="running">{t('再開・実行')}</option>
          <option value="paused">{t('一時停止')}</option>
          <option value="stopped">{t('停止')}</option>
        </select>
      </div>
      <label>
        <input type="checkbox" checked={reset} onChange={(e) => setReset(e.target.checked)} />{' '}
        {t('増加数と目標をリセット')}
      </label>
      <div className="modal-footer">
        <button
          className="primary"
          onClick={async () => {
            if (mode === 'custom') {
              const error = validateRules(rules);
              if (error) {
                alert(error);
                return;
              }
            }
            let sim = post.sim;
            if (!sim || reset || mode !== post.sim.mode)
              sim = createSimulation(mode, now(), mode === 'custom' ? rules : undefined);
            else sim = { ...sim, rules, status, enabled: mode !== 'off' };
            sim.status = status;
            await db.posts.update(post.id, { sim });
            close();
            alert(t('保存しました'));
          }}
        >
          {t('保存')}
        </button>
      </div>
    </div>
  );
}
function NewNamed({
  type,
  accountId,
  close,
  alert,
}: {
  type: 'newList' | 'newFolder';
  accountId: string;
  close: () => void;
  alert: (s: string) => void;
}) {
  const t = useT();
  const { register, handleSubmit, watch } = useForm<{ name: string }>({
    defaultValues: { name: '' },
  });
  return (
    <form
      onSubmit={handleSubmit(async ({ name }) => {
        if (type === 'newList')
          await db.lists.add({
            id: id(),
            accountId,
            name: name.trim(),
            description: '',
            createdAt: now(),
          });
        else await db.bookmarkFolders.add({ id: id(), accountId, name: name.trim() });
        close();
        alert(t('作成しました'));
      })}
    >
      <div className="field">
        <label htmlFor="new-item-name">{t('名前')}</label>
        <input id="new-item-name" {...register('name', { required: true })} />
      </div>
      <button className="primary" disabled={!watch('name').trim()}>
        {t('作成')}
      </button>
    </form>
  );
}
function ReminderForm({
  post,
  active,
  close,
  alert,
}: {
  post: Post;
  active: Account;
  close: () => void;
  alert: (s: string) => void;
}) {
  const t = useT();
  const [date, setDate] = useState('');
  return (
    <div>
      <p className="help">{t('アプリ起動中、または次回起動時にアプリ内通知を表示します。')}</p>
      <div className="field">
        <label>{t('通知日時')}</label>
        <input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <button
        className="primary"
        disabled={!date}
        onClick={async () => {
          await db.reminders.add({
            id: id(),
            accountId: active.id,
            postId: post.id,
            dueAt: new Date(date).getTime(),
            fired: false,
          });
          close();
          alert(t('設定しました'));
        }}
      >
        {t('設定')}
      </button>
    </div>
  );
}
