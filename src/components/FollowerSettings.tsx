'use client';
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import {
  createFollowerState,
  displayedFollowerCount,
  makeFollowerRules,
  validateFollowerRules,
} from '@/lib/follower-rules';
import type { Account, FollowerMode, FollowerRules, FollowerState, Post } from '@/lib/model';
import { formatExactCount } from '@/lib/actions';
import { useUI } from '@/lib/store';
import { useT } from '@/lib/i18n';

const modes: FollowerMode[] = ['off', 'slow', 'normal', 'fast', 'buzz', 'random', 'custom'];
const names = ['OFF', 'ゆっくり', '通常', '高速', 'バズ', 'ランダム', 'カスタム'];
const fields: { key: keyof FollowerRules; label: string; max?: number; step?: number }[] = [
  { key: 'acquisitionChance', label: 'フォロワー獲得確率', max: 1, step: 0.01 },
  { key: 'minInterval', label: '最小増加間隔（秒）' },
  { key: 'maxInterval', label: '最大増加間隔（秒）' },
  { key: 'maxPerPost', label: '投稿ごとの最大獲得数' },
  { key: 'maxPerDay', label: '1日あたりの最大増加数' },
  { key: 'duration', label: '増加継続時間（秒）' },
  { key: 'coupling', label: 'エンゲージメントとの連動強度', max: 5, step: 0.1 },
  { key: 'decreaseChance', label: '自然減少確率', max: 1, step: 0.001 },
];

export function FollowerSettings({
  account,
  alert,
}: {
  account: Account;
  alert: (message: string) => void;
}) {
  const t = useT();
  const [state, setState] = useState(account.followerSim ?? createFollowerState());
  useEffect(() => setState(account.followerSim ?? createFollowerState()), [account.followerSim]);
  const [draft, setDraft] = useState(state.customRules ?? makeFollowerRules('normal'));
  const update = async (change: Partial<FollowerState>) => {
    setState((current) => ({ ...current, ...change }));
    await db.transaction('rw', db.accounts, async () => {
      const latest = await db.accounts.get(account.id);
      if (!latest) return;
      const current = latest.followerSim ?? createFollowerState();
      const randomMode =
        change.mode === 'random'
          ? (['slow', 'normal', 'fast', 'buzz'] as const)[Math.floor(Math.random() * 4)]
          : current.randomMode;
      await db.accounts.update(account.id, {
        followerSim: { ...current, ...change, randomMode, updatedAt: Date.now() },
      });
    });
  };
  return (
    <div className="follower-settings">
      <p className="help settings-note">
        {t(
          'フォロワー数はXmemo内のシミュレーションです。実際のXのフォロワーや外部ユーザーの操作ではありません。架空のアカウントや通知は作成しません。',
        )}
      </p>
      <label className="setting-row">
        <span>
          <strong>{t('エンゲージメントモードと連動')}</strong>
          <small className="help">{t('現在のアカウントの投稿モードを継承します。')}</small>
        </span>
        <input
          type="checkbox"
          checked={state.linked}
          onChange={(e) => update({ linked: e.target.checked, nextAt: Date.now() + 1000 })}
        />
      </label>
      <label className="setting-row">
        <span>
          <strong>{t('このアカウントのフォロワーモード')}</strong>
        </span>
        <select
          aria-label={t('このアカウントのフォロワーモード')}
          value={state.mode}
          disabled={state.linked}
          onChange={(e) =>
            update({ mode: e.target.value as FollowerMode, nextAt: Date.now() + 1000 })
          }
        >
          {modes.map((mode, i) => (
            <option key={mode} value={mode}>
              {t(names[i])}
            </option>
          ))}
        </select>
      </label>
      <label className="setting-row">
        <span>
          <strong>{t('自然減少')}</strong>
          <small className="help">{t('初期状態はOFFです。履歴に減少を記録します。')}</small>
        </span>
        <input
          type="checkbox"
          checked={state.naturalDecrease ?? false}
          onChange={(e) => update({ naturalDecrease: e.target.checked })}
        />
      </label>
      <div className="setting-row">
        <span>
          <strong>{t('自動増加の状態')}</strong>
          <small className="help">
            {t(
              state.status === 'running'
                ? '実行中'
                : state.status === 'paused'
                  ? '一時停止中'
                  : '停止中',
            )}
          </small>
        </span>
        <div className="follower-actions">
          <button
            className="outline"
            onClick={() =>
              update({
                status: state.status === 'running' ? 'paused' : 'running',
                nextAt: Date.now() + 1000,
              })
            }
          >
            {t(state.status === 'running' ? '一時停止' : '再開')}
          </button>
          <button className="outline" onClick={() => update({ status: 'stopped' })}>
            {t('停止')}
          </button>
        </div>
      </div>
      {!state.linked && state.mode === 'custom' && (
        <div className="follower-custom">
          <strong>{t('カスタム設定')}</strong>
          <div className="follower-fields">
            {fields.map(({ key, label, max, step }) => (
              <label key={key}>
                {t(label)}
                <input
                  type="number"
                  min={key === 'minInterval' || key === 'maxInterval' ? 1 : 0}
                  max={max}
                  step={step ?? 1}
                  value={Number(draft[key])}
                  onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) })}
                />
              </label>
            ))}
          </div>
          <button
            className="primary"
            onClick={async () => {
              const error = validateFollowerRules(draft);
              if (error) return alert(error);
              await update({ customRules: draft, nextAt: Date.now() + 1000 });
              alert(t('保存しました'));
            }}
          >
            {t('保存する')}
          </button>
        </div>
      )}
    </div>
  );
}

export function FollowerAnalytics({ account, posts }: { account: Account; posts: Post[] }) {
  const t = useT();
  const language = useUI((s) => s.prefs.language);
  const events =
    useLiveQuery(
      () => db.followerEvents.where('accountId').equals(account.id).toArray(),
      [account.id],
    ) ?? [];
  const localFollows =
    useLiveQuery(() => db.follows.where('followingId').equals(account.id).count(), [account.id]) ??
    0;
  const now = Date.now();
  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);
  const gainSince = (start: number) =>
    events.filter((event) => event.createdAt >= start).reduce((sum, event) => sum + event.delta, 0);
  const total = displayedFollowerCount(account, localFollows);
  const days = Array.from({ length: 30 }, (_, index) => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (29 - index));
    return {
      date: start.getTime(),
      count: Math.max(
        0,
        total -
          events
            .filter((event) => event.createdAt >= start.getTime())
            .reduce((sum, event) => sum + event.delta, 0),
      ),
    };
  });
  days.push({ date: now, count: total });
  const min = Math.min(...days.map((day) => day.count)),
    max = Math.max(...days.map((day) => day.count));
  const points = days
    .map(
      (day, index) =>
        `${Math.round((index * 600) / (days.length - 1))},${Math.round(110 - ((day.count - min) / Math.max(1, max - min)) * 100)}`,
    )
    .join(' ');
  return (
    <div className="follower-analytics">
      <p className="help settings-note">
        {t(
          '実際のシミュレーション履歴から集計します。フォロワー一覧やフォロー通知は生成しません。',
        )}
      </p>
      <dl className="follower-stats">
        <div>
          <dt>{t('現在のフォロワー数')}</dt>
          <dd>{formatExactCount(total, language)}</dd>
        </div>
        <div>
          <dt>{t('本日の増加数')}</dt>
          <dd>{formatExactCount(gainSince(startToday.getTime()), language)}</dd>
        </div>
        <div>
          <dt>{t('過去7日間の増加数')}</dt>
          <dd>{formatExactCount(gainSince(now - 7 * 86400000), language)}</dd>
        </div>
        <div>
          <dt>{t('過去30日間の増加数')}</dt>
          <dd>{formatExactCount(gainSince(now - 30 * 86400000), language)}</dd>
        </div>
      </dl>
      <section className="follower-chart">
        <h3>{t('フォロワー推移')}</h3>
        <svg
          viewBox="0 0 600 120"
          role="img"
          aria-label={t('過去30日間のフォロワー推移')}
          preserveAspectRatio="none"
        >
          <polyline
            points={points}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className="follower-chart-labels">
          <span>{t('30日前')}</span>
          <span>{t('現在')}</span>
        </div>
      </section>
      <section className="follower-posts">
        <h3>{t('投稿ごとの獲得フォロワー数')}</h3>
        {posts
          .filter(
            (post) =>
              post.accountId === account.id &&
              (account.followerSim?.earnedByPost[post.id] ?? 0) > 0,
          )
          .map((post) => (
            <div key={post.id} className="setting-row">
              <span className="follower-post-body">{post.body || t('メディア投稿')}</span>
              <strong>
                {formatExactCount(account.followerSim?.earnedByPost[post.id] ?? 0, language)}
              </strong>
            </div>
          ))}
        {!posts.some(
          (post) =>
            post.accountId === account.id && (account.followerSim?.earnedByPost[post.id] ?? 0) > 0,
        ) && <p className="help settings-note">{t('獲得履歴はまだありません。')}</p>}
      </section>
    </div>
  );
}
