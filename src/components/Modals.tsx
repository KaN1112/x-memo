'use client';
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Camera, Check, Trash2 } from 'lucide-react';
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
import { reconfigureSimulation } from '@/lib/simulation';
import { SIM_MODES, modeLabel } from '@/lib/modes';
import { formatExactCount } from '@/lib/actions';
import { useUI } from '@/lib/store';
import { resolveMentionIds } from '@/lib/mentions';
import { displayedFollowerCount, rebaseFollowerCount } from '@/lib/follower-rules';
import { affiliationCyclePath, validateAffiliationChange } from '@/lib/affiliations';
import { engagementScore } from '@/lib/follower-simulation';
import {
  displayedCounts,
  overwriteDisplayedCounts,
  rebaseOverridesAfterSimulationReset,
} from '@/lib/counts';
import { useT } from '@/lib/i18n';
import {
  type Account,
  type AppPrefs,
  type BookmarkFolder,
  type Counts,
  type Draft,
  type EngagementStrategy,
  type Metric,
  type Post,
  type SimMode,
  id,
  metrics,
  now,
  zeroCounts,
} from '@/lib/model';
import { Avatar, BadgeMark, Composer, IdentityMarks, MentionInput } from './UI';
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
        quotePost={modal.targetId === 'quote' ? post : undefined}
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
        onSave={async (changes, followersEdited, replaceTargetId) => {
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
              const accounts = await db.accounts.toArray();
              const target = accounts.find((row) => row.id === replaceTargetId);
              const directReverse =
                replaceTargetId === changes.affiliationAccountId &&
                target?.affiliationAccountId === active.id;
              const nextAccounts = directReverse
                ? accounts.map((row) =>
                    row.id === target.id ? { ...row, affiliationAccountId: undefined } : row,
                  )
                : accounts;
              validateAffiliationChange(nextAccounts, active.id, changes.affiliationAccountId);
              if (directReverse)
                await db.accounts.update(target.id, {
                  affiliationAccountId: undefined,
                  updatedAt: now(),
                });
              await db.accounts.put({ ...latest, ...changes });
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
  onSave: (
    v: Partial<Account>,
    followersEdited: boolean,
    replaceTargetId?: string,
  ) => Promise<void>;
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
    [affiliationAccountId, setAffiliationAccountId] = useState(account.affiliationAccountId ?? ''),
    [replaceAffiliation, setReplaceAffiliation] = useState(false),
    [affiliationError, setAffiliationError] = useState(''),
    [showOwnOrganizationBadge, setShowOwnOrganizationBadge] = useState(
      account.showOwnOrganizationBadge ?? false,
    ),
    [organizationBadgeSource, setOrganizationBadgeSource] = useState<'avatar' | 'dedicated'>(
      account.organizationBadgeMediaId ? 'dedicated' : 'avatar',
    ),
    [organizationBadgeFile, setOrganizationBadgeFile] = useState<File>(),
    [affiliationQuery, setAffiliationQuery] = useState(''),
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
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const cyclePath = affiliationCyclePath(accounts, account.id, affiliationAccountId || undefined);
  const directReverse = cyclePath?.length === 2;
  const affiliationCandidates = accounts
    .filter(
      (candidate) =>
        candidate.id !== account.id &&
        `${candidate.name} ${candidate.handle}`
          .toLowerCase()
          .includes(affiliationQuery.toLowerCase()),
    )
    .sort((a, b) => Number(b.badge === 'gold') - Number(a.badge === 'gold'))
    .slice(0, 30);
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
  const dedicatedBadgeUrl = useProfilePreview(
    organizationBadgeSource === 'dedicated' ? account.organizationBadgeMediaId : undefined,
    organizationBadgeSource === 'dedicated' ? organizationBadgeFile : undefined,
  );
  const ownBadgePreview =
    organizationBadgeSource === 'dedicated' ? dedicatedBadgeUrl || avatarUrl : avatarUrl;
  return (
    <form
      id="profile-form"
      className="profile-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const latestAccounts = await db.accounts.toArray();
        const latestCycle = affiliationCyclePath(
          latestAccounts,
          account.id,
          affiliationAccountId || undefined,
        );
        if (latestCycle && (latestCycle.length !== 2 || !replaceAffiliation)) {
          setAffiliationError(t('所属関係を確認してから保存してください。'));
          return;
        }
        setAffiliationError('');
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
          bioMentionIds: resolveMentionIds(bio, await db.accounts.toArray(), account.bioMentionIds),
          location,
          website,
          birthday,
          createdAt: joined,
          badge,
          affiliationAccountId: affiliationAccountId || undefined,
          showOwnOrganizationBadge,
          organizationBadgeMediaId:
            organizationBadgeSource === 'dedicated' ? account.organizationBadgeMediaId : undefined,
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
        if (organizationBadgeSource === 'dedicated' && organizationBadgeFile) {
          if (!organizationBadgeFile.type.startsWith('image/'))
            return alert(t('組織バッジには画像ファイルを選択してください'));
          changes.organizationBadgeMediaId = await saveMedia(organizationBadgeFile, account.id);
        }
        await onSave(
          changes,
          followersEdited,
          latestCycle?.length === 2 ? affiliationAccountId : undefined,
        );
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
        <MentionInput id="profile-bio" multiline value={bio} onChange={setBio} />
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
        <label htmlFor="profile-affiliation-search">{t('所属バッジ')}</label>
        <p className="help">
          {t('Xmemo内だけの所属シミュレーションです。実際の所属や認証を証明しません。')}
        </p>
        <div className="affiliation-preview">
          <strong>{name || account.name}</strong>
          <IdentityMarks
            account={{
              ...account,
              badge,
              affiliationAccountId: affiliationAccountId || undefined,
              showOwnOrganizationBadge,
            }}
            size={20}
            previewSrc={showOwnOrganizationBadge ? ownBadgePreview : undefined}
          />
          <span className="muted">@{handle}</span>
        </div>
        <input
          id="profile-affiliation-search"
          type="search"
          value={affiliationQuery}
          onChange={(event) => setAffiliationQuery(event.target.value)}
          placeholder={t('所属先を検索')}
        />
        <div className="affiliation-options">
          <button
            type="button"
            className="menu-item"
            aria-pressed={!affiliationAccountId}
            onClick={() => {
              setAffiliationAccountId('');
              setReplaceAffiliation(false);
              setAffiliationError('');
            }}
          >
            {t('所属なし')} {!affiliationAccountId && <Check size={16} />}
          </button>
          {affiliationCandidates.map((candidate) => (
            <button
              type="button"
              className="menu-item"
              key={candidate.id}
              aria-pressed={affiliationAccountId === candidate.id}
              onClick={() => {
                setAffiliationAccountId(candidate.id);
                setReplaceAffiliation(false);
                setAffiliationError('');
              }}
            >
              <Avatar account={candidate} size={32} />
              <span className="affiliation-option-label">
                <strong>
                  {candidate.name} <BadgeMark account={candidate} />
                </strong>
                <small className="muted">@{candidate.handle}</small>
              </span>
              {affiliationAccountId === candidate.id && <Check size={16} />}
            </button>
          ))}
        </div>
        {cyclePath && (
          <div className="affiliation-cycle" role="group" aria-label={t('所属関係の確認')}>
            <p>
              {t('この選択では所属関係が循環します。')}{' '}
              <strong>
                {cyclePath
                  .map((id) => accounts.find((candidate) => candidate.id === id)?.name ?? id)
                  .join(' → ')}
              </strong>
            </p>
            {directReverse ? (
              <label>
                <input
                  type="checkbox"
                  checked={replaceAffiliation}
                  onChange={(event) => {
                    setReplaceAffiliation(event.target.checked);
                    setAffiliationError('');
                  }}
                />
                {t('選択したアカウントの現在の所属を解除し、所属関係を入れ替える')}
              </label>
            ) : (
              <p>{t('経由するアカウントの所属を先に変更してください。')}</p>
            )}
            {affiliationError && <p role="alert">{affiliationError}</p>}
          </div>
        )}
      </div>
      <div className="field organization-badge-settings">
        <label className="organization-badge-toggle" htmlFor="profile-own-organization-badge">
          <input
            id="profile-own-organization-badge"
            type="checkbox"
            checked={showOwnOrganizationBadge}
            onChange={(event) => setShowOwnOrganizationBadge(event.target.checked)}
          />
          {t('自分の組織バッジを表示する')}
        </label>
        <p className="help">
          {t('自己表示をOFFにしても、所属メンバーのバッジには組織画像が表示されます。')}
        </p>
        <p className="help">{t('所属先バッジと自分の組織バッジは同時に表示できます。')}</p>
        <div className="organization-badge-source">
          <label>
            <input
              type="radio"
              name="organization-badge-source"
              checked={organizationBadgeSource === 'avatar'}
              onChange={() => setOrganizationBadgeSource('avatar')}
            />
            {t('プロフィール画像をバッジとして使用する')}
          </label>
          <label>
            <input
              type="radio"
              name="organization-badge-source"
              checked={organizationBadgeSource === 'dedicated'}
              onChange={() => setOrganizationBadgeSource('dedicated')}
            />
            {t('専用のバッジ画像をアップロードする')}
          </label>
        </div>
        {organizationBadgeSource === 'dedicated' && (
          <div className="organization-badge-upload">
            <label htmlFor="profile-organization-badge-image">{t('組織バッジ画像')}</label>
            <input
              id="profile-organization-badge-image"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(event) => setOrganizationBadgeFile(event.target.files?.[0])}
            />
          </div>
        )}
        <div
          className="organization-badge-image-preview"
          aria-label={t('組織バッジ画像プレビュー')}
        >
          {ownBadgePreview ? <img src={ownBadgePreview} alt="" /> : <span>{name[0] || '?'}</span>}
          <span className="muted">{t('所属元と所属メンバーに同じ画像を表示します')}</span>
        </div>
        <p className="help">
          {t('組織バッジはXmemo内のシミュレーションであり、実際の所属や認証を証明しません。')}
        </p>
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
        <MentionInput multiline value={body} onChange={setBody} />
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
            mentionIds: resolveMentionIds(body, await db.accounts.toArray(), post.mentionIds),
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
async function localEngagementCounts(postId: string): Promise<Counts> {
  const [likes, reposts, bookmarks, replies, quotes] = await Promise.all([
    db.likes.where('postId').equals(postId).count(),
    db.reposts.where('postId').equals(postId).count(),
    db.bookmarks.where('postId').equals(postId).count(),
    db.posts.where('replyToId').equals(postId).count(),
    db.posts.where('quoteId').equals(postId).count(),
  ]);
  return { ...zeroCounts(), likes, reposts, bookmarks, replies, quotes };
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
  const current = useLiveQuery(() => db.posts.get(post.id), [post.id]) ?? post;
  const actual = useLiveQuery(() => localEngagementCounts(post.id), [post.id]);
  const [editMode, setEditMode] = useState<'display' | 'base'>('display');
  const [desired, setDesired] = useState<Counts | null>(null);
  const [base, setBase] = useState(post.base);
  if (!actual) return <p className="help">{t('数値を読み込み中')}</p>;
  const displayed = desired ?? displayedCounts(current, actual);
  const values = editMode === 'display' ? displayed : base;
  return (
    <div>
      <div className="field">
        <label htmlFor="count-edit-mode">{t('編集方法')}</label>
        <select
          id="count-edit-mode"
          value={editMode}
          onChange={(event) => setEditMode(event.target.value as typeof editMode)}
        >
          <option value="display">{t('表示数を上書き')}</option>
          <option value="base">{t('手動基準値を編集')}</option>
        </select>
      </div>
      <p className="help">
        {editMode === 'display'
          ? t(
              '現在の表示数を指定します。以後の自動増加とローカル操作は指定値から反映され、履歴は維持されます。',
            )
          : t(
              '手動基準値を編集します。表示数の上書きは解除され、自動増加とローカル操作数が加算されます。',
            )}
      </p>
      {metrics.map((metric) => (
        <div className="field" key={metric}>
          <label htmlFor={`count-${metric}`}>{t(metricLabels[metric])}</label>
          <input
            id={`count-${metric}`}
            type="number"
            min="0"
            step="1"
            value={values[metric]}
            onChange={(e) => {
              const next = { ...values, [metric]: +e.target.value };
              if (editMode === 'display') setDesired(next);
              else setBase(next);
            }}
          />
        </div>
      ))}
      <div className="modal-footer">
        {current.countOverrides && (
          <button
            className="outline"
            onClick={async () => {
              await db.posts.update(post.id, { countOverrides: undefined });
              close();
              alert(t('表示数の上書きを解除しました'));
            }}
          >
            {t('上書きを解除')}
          </button>
        )}
        <button
          className="primary"
          onClick={async () => {
            if (metrics.some((metric) => safeCount(values[metric]) === null)) {
              alert(t('数値は0以上の安全な整数で入力してください'));
              return;
            }
            await db.transaction('rw', [db.posts, db.likes, db.reposts, db.bookmarks], async () => {
              const latest = await db.posts.get(post.id);
              if (!latest) throw new Error('投稿が見つかりません。');
              if (editMode === 'display') {
                const latestActual = await localEngagementCounts(post.id);
                await db.posts.update(post.id, {
                  countOverrides: overwriteDisplayedCounts(latest, latestActual, values),
                });
              } else {
                await db.posts.update(post.id, {
                  base: clampCounts(values),
                  countOverrides: undefined,
                });
              }
            });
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
  const language = useUI((s) => s.prefs.language);
  const audienceTuning = useUI((s) => s.prefs.audienceTuning);
  const current = useLiveQuery(() => db.posts.get(post.id), [post.id]) ?? post;
  const owner = useLiveQuery(() => db.accounts.get(post.accountId), [post.accountId]);
  const localFollowers =
    useLiveQuery(
      () => db.follows.where('followingId').equals(post.accountId).count(),
      [post.accountId],
    ) ?? 0;
  const [clock, setClock] = useState(now());
  useEffect(() => {
    const timer = setInterval(() => setClock(now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const [mode, setMode] = useState<SimMode>(post.sim?.mode ?? 'off'),
    [strategy, setStrategy] = useState<EngagementStrategy>(post.sim?.strategy ?? 'preset'),
    [rules, setRules] = useState(post.sim?.customRules ?? makeRules('custom')),
    [status, setStatus] = useState<Post['sim']['status']>(post.sim?.status ?? 'off');
  const [reset, setReset] = useState(false);
  const [refreshAudience, setRefreshAudience] = useState(false);
  const sim = current.sim;
  const earnedFollowers = owner?.followerSim?.earnedByPost[post.id] ?? 0;
  const estimatedFollowers =
    sim.strategy && sim.strategy !== 'preset'
      ? (sim.followerTarget ?? 0)
      : sim.actualMode === 'mega_viral'
        ? (sim.followerTarget ?? 50_000)
        : Math.max(sim.followerTarget ?? 0, Math.floor(engagementScore(current, {}) * 0.03));
  const followerGoal = Math.max(
    earnedFollowers,
    Math.min(owner?.followerSim?.rules.maxPerPost ?? 50_000, estimatedFollowers),
  );
  const nextAt = Math.min(
    ...metrics
      .filter((metric) => sim.rules[metric].enabled && sim.increments[metric] < sim.targets[metric])
      .map((metric) => sim.nextAt[metric] ?? Infinity),
  );
  const source = {
    global: 'アプリ全体',
    account: 'アカウント',
    post: 'このポスト',
    legacy: '従来の保存設定',
  }[sim.source ?? 'legacy'];
  const statusLabel = {
    waiting: '待機中',
    running: '実行中',
    paused: '一時停止中',
    stopped: '停止済み',
    completed: '完了',
    off: 'OFF',
    error: 'エラー',
  }[sim.status];
  return (
    <div>
      <p className="help">
        {t('数値はローカルのシミュレーションです。Xや外部ユーザーによる反応ではありません。')}
      </p>
      <dl className="sim-summary">
        <div>
          <dt>{t('適用中の方式')}</dt>
          <dd>
            {t(
              {
                preset: 'プリセット方式',
                followers: 'フォロワー連動方式',
                hybrid: 'ハイブリッド方式',
              }[sim.strategy ?? 'preset'],
            )}
          </dd>
        </div>
        {sim.strategy && sim.strategy !== 'preset' && (
          <>
            <div>
              <dt>{t('基準となるフォロワー数')}</dt>
              <dd>{formatExactCount(sim.followerSnapshot ?? 0, language)}</dd>
            </div>
            <div>
              <dt>{t('投稿の人気度')}</dt>
              <dd>
                {sim.popularity
                  ? t(
                      {
                        quiet: '反応が少ない',
                        normal: '通常',
                        popular: '人気',
                        buzz: 'バズ',
                        mega: '大バズ',
                      }[sim.popularity],
                    )
                  : '—'}
              </dd>
            </div>
            <div>
              <dt>{t('アカウントの反応率')}</dt>
              <dd>{sim.reactionRate ?? 1}×</dd>
            </div>
          </>
        )}
        <div>
          <dt>{t('選択中のモード')}</dt>
          <dd>{modeLabel(sim.mode, language)}</dd>
        </div>
        <div>
          <dt>{t('実際に実行中のモード')}</dt>
          <dd>{modeLabel(sim.actualMode ?? sim.mode, language)}</dd>
        </div>
        <div>
          <dt>{t('設定の適用元')}</dt>
          <dd>{t(source)}</dd>
        </div>
        <div>
          <dt>{t('実行状態')}</dt>
          <dd>{t(statusLabel)}</dd>
        </div>
        <div>
          <dt>{t('次回増加予定')}</dt>
          <dd>
            {Number.isFinite(nextAt)
              ? new Date(nextAt).toLocaleString(language === 'ja' ? 'ja-JP' : 'en-US')
              : '—'}
          </dd>
        </div>
        <div>
          <dt>{t('シミュレーション開始日時')}</dt>
          <dd>{new Date(sim.startedAt).toLocaleString(language === 'ja' ? 'ja-JP' : 'en-US')}</dd>
        </div>
        <div>
          <dt>{t('経過時間')}</dt>
          <dd>
            {formatExactCount(Math.max(0, Math.floor((clock - sim.startedAt) / 1000)), language)}{' '}
            {t('秒')}
          </dd>
        </div>
      </dl>
      <div className="sim-progress" aria-label={t('進行状況')}>
        {metrics.map((metric) => (
          <div key={metric}>
            <span>{t(metricLabels[metric])}</span>
            <strong>
              {formatExactCount(sim.increments[metric], language)} /{' '}
              {formatExactCount(sim.targets[metric], language)}
            </strong>
            <progress max={Math.max(1, sim.targets[metric])} value={sim.increments[metric]} />
          </div>
        ))}
        <div>
          <span>{t('獲得フォロワー')}</span>
          <strong>
            {formatExactCount(earnedFollowers, language)} /{' '}
            {formatExactCount(followerGoal, language)}
          </strong>
        </div>
      </div>
      <div className="field">
        <label htmlFor="post-sim-strategy">{t('エンゲージメント方式')}</label>
        <select
          id="post-sim-strategy"
          value={strategy}
          onChange={(e) => {
            const selected = e.target.value as EngagementStrategy;
            setStrategy(selected);
            if (selected === 'followers' && mode !== 'off') setMode('normal');
            if (mode !== 'off') setStatus('running');
          }}
        >
          <option value="preset">{t('プリセット方式')}</option>
          <option value="followers">{t('フォロワー連動方式')}</option>
          <option value="hybrid">{t('ハイブリッド方式')}</option>
        </select>
      </div>
      {strategy !== 'preset' && (
        <>
          <p className="help">
            {t('現在のフォロワー数')}:{' '}
            {formatExactCount(owner ? displayedFollowerCount(owner, localFollowers) : 0, language)}
          </p>
          <label>
            <input
              type="checkbox"
              checked={refreshAudience}
              onChange={(e) => setRefreshAudience(e.target.checked)}
            />{' '}
            {t('現在のフォロワー数で再計算')}
          </label>
        </>
      )}
      {strategy === 'followers' ? (
        <div className="field">
          <label htmlFor="post-audience-enabled">{t('自動増加')}</label>
          <select
            id="post-audience-enabled"
            value={mode === 'off' ? 'off' : 'on'}
            onChange={(e) => {
              const enabled = e.target.value === 'on';
              setMode(enabled ? 'normal' : 'off');
              setStatus(enabled ? 'running' : 'off');
            }}
          >
            <option value="on">ON</option>
            <option value="off">OFF</option>
          </select>
        </div>
      ) : (
        <div className="field">
          <label htmlFor="post-sim-mode">{t('モード')}</label>
          <select
            id="post-sim-mode"
            value={mode}
            onChange={(e) => {
              const next = e.target.value as SimMode;
              setMode(next);
              setStatus(next === 'off' ? 'off' : 'running');
              if (next === 'custom') setRules(sim.customRules ?? makeRules('custom'));
            }}
          >
            {SIM_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m[language]}
              </option>
            ))}
          </select>
        </div>
      )}
      {strategy !== 'followers' && mode === 'custom' && (
        <SimRulesEditor rules={rules} onChange={setRules} />
      )}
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
          {mode === 'off' && <option value="off">OFF</option>}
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
            if (strategy !== 'followers' && mode === 'custom') {
              const error = validateRules(rules);
              if (error) {
                alert(error);
                return;
              }
            }
            await db.transaction('rw', [db.posts, db.accounts, db.follows], async () => {
              const latest = await db.posts.get(post.id);
              if (!latest) throw new Error('投稿が見つかりません。');
              const old = latest.sim;
              const latestOwner = await db.accounts.get(post.accountId);
              const latestLocalFollowers = await db.follows
                .where('followingId')
                .equals(post.accountId)
                .count();
              const strategyChanged = strategy !== (old.strategy ?? 'preset');
              const audience =
                strategy === 'preset'
                  ? undefined
                  : {
                      strategy,
                      followerSnapshot:
                        strategyChanged || refreshAudience
                          ? latestOwner
                            ? displayedFollowerCount(latestOwner, latestLocalFollowers)
                            : 0
                          : (old.followerSnapshot ?? 0),
                      reactionRate: latestOwner?.reactionRate ?? old.reactionRate ?? 1,
                      allowSerendipity:
                        latestOwner?.allowSerendipity ?? old.allowSerendipity ?? true,
                      tuning:
                        strategyChanged || refreshAudience
                          ? audienceTuning
                          : (old.audienceTuning ?? audienceTuning),
                    };
              const changed =
                strategyChanged ||
                refreshAudience ||
                mode !== old.mode ||
                (mode === 'custom' &&
                  JSON.stringify(rules) !== JSON.stringify(old.customRules ?? old.rules));
              const updated = reset
                ? createSimulation(mode, now(), mode === 'custom' ? rules : undefined, audience)
                : changed ||
                    (status === 'running' && ['completed', 'stopped', 'error'].includes(old.status))
                  ? reconfigureSimulation(
                      old,
                      mode,
                      now(),
                      mode === 'custom' ? rules : undefined,
                      audience,
                    )
                  : { ...old };
              updated.source = 'post';
              updated.configVersion = (old.configVersion ?? 1) + 1;
              if (mode === 'off') {
                updated.enabled = false;
                updated.status = 'off';
              } else if (status === 'paused' || status === 'stopped') updated.status = status;
              else if (updated.status !== 'completed')
                updated.status =
                  updated.rules &&
                  metrics.some(
                    (metric) =>
                      updated.rules[metric].enabled &&
                      updated.rules[metric].delay > 0 &&
                      (updated.nextAt[metric] ?? 0) > now(),
                  )
                    ? 'waiting'
                    : 'running';
              await db.posts.update(post.id, {
                sim: updated,
                ...(reset && latest.countOverrides
                  ? { countOverrides: rebaseOverridesAfterSimulationReset(latest) }
                  : {}),
              });
            });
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
