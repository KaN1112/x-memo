'use client';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { createAccount, deletePost, saveMedia, safeUrl, clampCounts } from '@/lib/actions';
import { db } from '@/lib/db';
import { createSimulation, makeRules, validateRules } from '@/lib/simulation';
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
import { Composer } from './UI';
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
        onSave={async (changes) => {
          try {
            await db.accounts.update(active.id, changes);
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
function ProfileForm({
  account,
  onSave,
}: {
  account: Account;
  onSave: (v: Partial<Account>) => void;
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
    [avatar, setAvatar] = useState<File>(),
    [header, setHeader] = useState<File>();
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const normalized = handle.trim().replace(/^@/, '').toLowerCase();
        if (!/^[a-z0-9_]{1,20}$/.test(normalized)) return alert(t('ユーザーIDが無効です'));
        const duplicate = await db.accounts.where('handle').equals(normalized).first();
        if (duplicate && duplicate.id !== account.id)
          return alert(t('このユーザーIDは使用されています'));
        if (website && !safeUrl(website))
          return alert(t('Webサイトは http または https にしてください'));
        const changes: Partial<Account> = {
          name: name.trim(),
          handle: normalized,
          bio,
          location,
          website,
          birthday,
          createdAt: new Date(joinedAt).getTime(),
          badge,
          avatarShape: shape,
          avatarRadius: radius,
          followingBase: Math.max(0, Math.floor(followingBase)),
          followersBase: Math.max(0, Math.floor(followersBase)),
          updatedAt: now(),
        };
        if (avatar) changes.avatarMediaId = await saveMedia(avatar, account.id);
        if (header) changes.headerMediaId = await saveMedia(header, account.id);
        onSave(changes);
      }}
    >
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
        <label htmlFor="profile-avatar">{t('プロフィール画像')}</label>
        <input
          id="profile-avatar"
          type="file"
          accept="image/*"
          onChange={(e) => setAvatar(e.target.files?.[0])}
        />
      </div>
      <div className="field">
        <label htmlFor="profile-header">{t('ヘッダー画像')}</label>
        <input
          id="profile-header"
          type="file"
          accept="image/*"
          onChange={(e) => setHeader(e.target.files?.[0])}
        />
      </div>
      <div className="field">
        <label htmlFor="profile-bio">{t('自己紹介')}</label>
        <textarea id="profile-bio" value={bio} onChange={(e) => setBio(e.target.value)} />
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
      <div className="field">
        <label htmlFor="profile-badge">{t('認証マーク（ローカル装飾）')}</label>
        <select
          id="profile-badge"
          value={badge}
          onChange={(e) => setBadge(e.target.value as Account['badge'])}
        >
          <option value="none">{t('なし')}</option>
          <option value="blue">{t('ブルーバッジ')}</option>
          <option value="gold">{t('ゴールド企業バッジ')}</option>
          <option value="gray">{t('グレー組織バッジ')}</option>
        </select>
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
          onChange={(e) => setFollowersBase(+e.target.value)}
        />
      </div>
      <button className="primary">{t('保存')}</button>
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
  const [mode, setMode] = useState<SimMode>(post.sim.mode),
    [rules, setRules] = useState(post.sim.rules),
    [status, setStatus] = useState(post.sim.status);
  const [reset, setReset] = useState(false);
  const modes: SimMode[] = ['off', 'slow', 'normal', 'fast', 'buzz', 'random', 'custom'];
  const names = ['OFF', 'ゆっくり', '通常', '高速', 'バズ', 'ランダム', 'カスタム'];
  return (
    <div>
      <p className="help">
        {t('数値はローカルのシミュレーションです。Xや外部ユーザーによる反応ではありません。')}{' '}
        {t('現在')}: {post.sim.trend} / {t('自動増加')} {post.sim.increments.likes} {t('いいね')}
      </p>
      <div className="field">
        <label htmlFor="post-sim-mode">{t('モード')}</label>
        <select
          id="post-sim-mode"
          value={mode}
          onChange={(e) => {
            const next = e.target.value as SimMode;
            setMode(next);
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
            if (reset || mode !== post.sim.mode)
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
