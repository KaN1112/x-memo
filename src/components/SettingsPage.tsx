'use client';
import { useEffect, useState } from 'react';
import { exportBackup, exportNotes, downloadBlob, importBackup } from '@/lib/backup';
import { createAccount, createPost } from '@/lib/actions';
import { db } from '@/lib/db';
import { type Account, type Post, type Reminder, type SimMode, id } from '@/lib/model';
import { makeRules, validateRules } from '@/lib/simulation';
import { useUI } from '@/lib/store';
import { useT } from '@/lib/i18n';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import type { Modal } from './App';
import { SimRulesEditor } from './SimRulesEditor';
import { SIM_MODES } from '@/lib/modes';
import { FollowerAnalytics, FollowerSettings } from './FollowerSettings';
import { useLiveQuery } from 'dexie-react-hooks';
import { displayedFollowerCount } from '@/lib/follower-rules';
import { estimateAudienceViews, validateAudienceTuning } from '@/lib/audience-simulation';
import { defaultAudienceTuning, type AudienceTuning, type EngagementStrategy } from '@/lib/model';
const tuningRows = [
  { key: 'reach', label: '表示回数 / フォロワー', scale: 1 },
  { key: 'likes', label: 'いいね率', scale: 100 },
  { key: 'reposts', label: 'リポスト率', scale: 100 },
  { key: 'replies', label: '返信率', scale: 100 },
  { key: 'quotes', label: '引用率', scale: 100 },
  { key: 'bookmarks', label: 'ブックマーク率', scale: 100 },
  { key: 'followers', label: 'フォロワー獲得率', scale: 100 },
] as const;
const sections = [
  'アカウント',
  'プロフィール',
  'プライバシーと安全',
  '通知',
  'アクセシビリティ、表示、言語',
  'メモ設定',
  'エンゲージメントシミュレーション',
  'フォロワーシミュレーション',
  'フォロワー分析',
  'Discord連携',
  'クラウド同期',
  'データ管理',
  'ストレージ',
  'Xmemoについて',
];
export function SettingsPage({
  active,
  accounts,
  posts,
  reminders,
  alert,
  openModal,
}: {
  active: Account;
  accounts: Account[];
  posts: Post[];
  reminders: Reminder[];
  alert: (s: string) => void;
  openModal: (m: Modal) => void;
}) {
  const t = useT();
  const { prefs, setPrefs, setActiveId } = useUI();
  const localFollowers =
    useLiveQuery(() => db.follows.where('followingId').equals(active.id).count(), [active.id]) ?? 0;
  const followerCount = displayedFollowerCount(active, localFollowers);
  const currentStrategy = active.simStrategy ?? prefs.simStrategy ?? 'preset';
  const estimatedViews = estimateAudienceViews(
    followerCount,
    active.reactionRate ?? 1,
    prefs.audienceTuning ?? defaultAudienceTuning,
  );
  const [section, setSection] = useState(sections[0]),
    [detailOpen, setDetailOpen] = useState(false),
    [storage, setStorage] = useState<{ usage?: number; quota?: number }>({}),
    [importMode, setImportMode] = useState<'replace' | 'merge'>('merge'),
    [trendName, setTrendName] = useState(''),
    [trendCount, setTrendCount] = useState(0),
    [globalRules, setGlobalRules] = useState(prefs.customRules ?? makeRules('normal')),
    [accountRules, setAccountRules] = useState(active.simRules ?? makeRules('normal')),
    [audienceRules, setAudienceRules] = useState<AudienceTuning>(
      prefs.audienceTuning ?? defaultAudienceTuning,
    );
  useEffect(() => {
    setAudienceRules(prefs.audienceTuning ?? defaultAudienceTuning);
  }, [prefs.audienceTuning]);
  useEffect(() => {
    setAccountRules(active.simRules ?? makeRules('normal'));
  }, [active.id, active.simRules]);
  useEffect(() => {
    navigator.storage
      ?.estimate()
      .then(setStorage)
      .catch(() => {});
  }, [section]);
  const row = (title: string, detail: string, control: React.ReactNode) => (
    <div className="setting-row">
      <div>
        <strong>{t(title)}</strong>
        <div className="help">{t(detail)}</div>
      </div>
      {control}
    </div>
  );
  return (
    <div className={`settings-shell ${detailOpen ? 'mobile-open' : ''}`}>
      <nav className="settings-nav" aria-label={t('設定カテゴリ')}>
        <h2>{t('設定とプライバシー')}</h2>
        {sections.map((s) => (
          <button
            key={s}
            className={`settings-category ${section === s ? 'selected' : ''}`}
            onClick={() => {
              setSection(s);
              setDetailOpen(true);
            }}
          >
            <span>{t(s)}</span>
            <ChevronRight size={19} aria-hidden="true" />
          </button>
        ))}
      </nav>
      <div className="settings-content">
        <div className="settings-detail-header">
          <button
            className="icon-button settings-back"
            onClick={() => setDetailOpen(false)}
            aria-label={t('戻る')}
          >
            <ArrowLeft />
          </button>
          <strong>{t(section)}</strong>
        </div>
        {section === 'アカウント' && (
          <>
            {row(
              '現在のアカウント',
              `@${active.handle}`,
              <button className="outline" onClick={() => openModal({ type: 'account' })}>
                {t('追加')}
              </button>,
            )}
            {accounts.map((a) =>
              row(
                a.name,
                `@${a.handle}`,
                <button className="outline" onClick={() => setActiveId(a.id)}>
                  {t(a.id === active.id ? '使用中' : '切り替え')}
                </button>,
              ),
            )}
            {row(
              'アカウント削除',
              'このアカウントの投稿、メディア、DM、操作履歴、リストを削除します。',
              <button
                className="outline"
                style={{ color: '#f4212e' }}
                onClick={() => {
                  if (confirm(t('アカウントと関連データを削除します。続行しますか？'))) {
                    import('@/lib/actions').then(async ({ deleteAccount }) => {
                      await deleteAccount(active.id);
                      setActiveId(accounts.find((a) => a.id !== active.id)?.id ?? '');
                      alert('削除しました');
                    });
                  }
                }}
              >
                {t('削除')}
              </button>,
            )}
          </>
        )}
        {section === 'プロフィール' && (
          <>
            {row(
              'プロフィール',
              '表示名、画像、自己紹介、バッジ、形状',
              <button className="outline" onClick={() => openModal({ type: 'editProfile' })}>
                {t('編集')}
              </button>,
            )}
            <p className="help" style={{ padding: 16 }}>
              {t('バッジはローカル設定の装飾で、本人確認や企業認証を意味しません。')}{' '}
              {t('所属バッジもXmemo内のシミュレーションであり、実際の所属を証明しません。')}
            </p>
          </>
        )}
        {section === 'アクセシビリティ、表示、言語' && (
          <>
            {row(
              'テーマ',
              '背景と文字の配色',
              <select
                value={prefs.theme}
                onChange={(e) =>
                  setPrefs({ theme: e.target.value as typeof prefs.theme, syncSystem: false })
                }
              >
                <option value="light">{t('デフォルト')}</option>
                <option value="dim">{t('ダークブルー')}</option>
                <option value="black">{t('ブラック')}</option>
              </select>,
            )}
            {row(
              'システムテーマと同期',
              'OSの外観設定に合わせます。',
              <input
                type="checkbox"
                checked={prefs.syncSystem}
                onChange={(e) => setPrefs({ syncSystem: e.target.checked })}
              />,
            )}
            <div className="setting-row">
              <div>
                <strong>{t('アクセントカラー')}</strong>
                <div className="help">{t('ボタンと選択状態に使用')}</div>
              </div>
              <div style={{ display: 'flex', gap: 5 }}>
                {['#1d9bf0', '#ffd400', '#f91880', '#7856ff', '#ff7a00', '#00ba7c'].map((c) => (
                  <button
                    key={c}
                    aria-label={c}
                    onClick={() => setPrefs({ accent: c })}
                    style={{
                      width: 27,
                      height: 27,
                      background: c,
                      border: prefs.accent === c ? '3px solid var(--text)' : '0',
                      borderRadius: '50%',
                    }}
                  />
                ))}
              </div>
            </div>
            {row(
              'フォントサイズ',
              '文字の大きさ',
              <input
                type="range"
                min="0.8"
                max="1.25"
                step="0.05"
                value={prefs.fontScale}
                onChange={(e) => setPrefs({ fontScale: +e.target.value })}
              />,
            )}
          </>
        )}
        {section === 'アクセシビリティ、表示、言語' && (
          <p className="help" style={{ padding: 16 }}>
            {t(
              'キーボード操作とフォーカス表示に対応しています。動きを減らす設定はOSのReduced Motionに従います。色と文字サイズは表示設定から変更できます。',
            )}
          </p>
        )}
        {section === 'アクセシビリティ、表示、言語' &&
          row(
            '表示言語',
            '日本語 / English',
            <select
              value={prefs.language}
              onChange={(e) => setPrefs({ language: e.target.value as typeof prefs.language })}
            >
              <option value="ja">{t('日本語')}</option>
              <option value="en">English</option>
            </select>,
          )}
        {section === '通知' && (
          <>
            <p className="help" style={{ padding: 16 }}>
              {t(
                '通知はローカルアカウント間の操作で生成されます。外部へのプッシュ通知は送信しません。',
              )}
            </p>
            {row(
              '未発火のリマインダー',
              `${reminders.filter((r) => r.accountId === active.id && !r.fired).length} ${t('件')}`,
              <span />,
            )}
          </>
        )}
        {section === 'プライバシーと安全' && (
          <>
            <p className="help" style={{ padding: 16 }}>
              {t(
                'ユーザーデータはブラウザ内に保存され、Xや外部サーバーには送信されません。同じブラウザを使う人はローカルアカウントを切り替えられます。',
              )}
            </p>
            {row(
              'ミュート中',
              `${active.mutedIds.length} ${t('アカウント')}`,
              <button
                className="outline"
                onClick={() => {
                  db.accounts.update(active.id, { mutedIds: [] });
                  alert('解除しました');
                }}
              >
                {t('すべて解除')}
              </button>,
            )}
            {row(
              'ブロック中',
              `${active.blockedIds.length} ${t('アカウント')}`,
              <button
                className="outline"
                onClick={() => {
                  db.accounts.update(active.id, { blockedIds: [] });
                  alert('解除しました');
                }}
              >
                {t('すべて解除')}
              </button>,
            )}
          </>
        )}
        {section === 'メモ設定' && (
          <>
            {row(
              '投稿文字数',
              `${prefs.maxPostLength} ${t('文字')}`,
              <select
                value={prefs.maxPostLength}
                onChange={(e) => setPrefs({ maxPostLength: +e.target.value })}
              >
                <option value="280">280</option>
                <option value="1000">1,000</option>
                <option value="10000">10,000</option>
                <option value="999999">{t('制限なし')}</option>
              </select>,
            )}
            {row(
              '自分の投稿',
              `${posts.filter((p) => p.accountId === active.id).length} ${t('件')}`,
              <button className="outline" onClick={() => exportNotes(active.id, 'md')}>
                {t('Markdown出力')}
              </button>,
            )}
          </>
        )}
        {section === 'エンゲージメントシミュレーション' && (
          <>
            <p className="help" style={{ padding: 16 }}>
              {t(
                '表示される自動増加数はローカルのシミュレーションです。実際のX上の反応や外部ユーザーの操作ではありません。投稿ごとの設定は投稿メニューから変更できます。',
              )}
            </p>
            {row(
              'エンゲージメント方式',
              '新しい投稿に適用します。既存投稿は変更されません。',
              <select
                value={prefs.simStrategy ?? 'preset'}
                onChange={(e) => setPrefs({ simStrategy: e.target.value as EngagementStrategy })}
              >
                <option value="preset">{t('プリセット方式')}</option>
                <option value="followers">{t('フォロワー連動方式')}</option>
                <option value="hybrid">{t('ハイブリッド方式')}</option>
              </select>,
            )}
            {row(
              'このアカウントの方式',
              '共通設定を継承するか、独自の方式を選択します。',
              <select
                value={active.simStrategy ?? 'inherit'}
                onChange={(e) =>
                  db.accounts.update(active.id, {
                    simStrategy:
                      e.target.value === 'inherit'
                        ? undefined
                        : (e.target.value as EngagementStrategy),
                  })
                }
              >
                <option value="inherit">{t('共通設定を継承')}</option>
                <option value="preset">{t('プリセット方式')}</option>
                <option value="followers">{t('フォロワー連動方式')}</option>
                <option value="hybrid">{t('ハイブリッド方式')}</option>
              </select>,
            )}
            {currentStrategy !== 'preset' && (
              <>
                {row(
                  '現在のフォロワー数',
                  '新規投稿の目標値を作る際の基準です。',
                  <strong>
                    {followerCount.toLocaleString(prefs.language === 'ja' ? 'ja-JP' : 'en-US')}
                  </strong>,
                )}
                {row(
                  '推定表示回数',
                  '通常の人気度での目安。投稿ごとの抽選で変わります。',
                  <strong>
                    {estimatedViews[0].toLocaleString()}〜{estimatedViews[1].toLocaleString()}
                  </strong>,
                )}
                {row(
                  'アカウントの反応率',
                  '同じフォロワー数でも反応の強さを調整します。',
                  <select
                    value={
                      [0.5, 1, 1.5, 2].includes(active.reactionRate ?? 1)
                        ? String(active.reactionRate ?? 1)
                        : 'custom'
                    }
                    onChange={(e) =>
                      db.accounts.update(active.id, {
                        reactionRate: e.target.value === 'custom' ? 1.25 : Number(e.target.value),
                      })
                    }
                  >
                    <option value="0.5">{t('低い')} (0.5×)</option>
                    <option value="1">{t('標準')} (1×)</option>
                    <option value="1.5">{t('高い')} (1.5×)</option>
                    <option value="2">{t('非常に高い')} (2×)</option>
                    <option value="custom">{t('カスタム')}</option>
                  </select>,
                )}
                {![0.5, 1, 1.5, 2].includes(active.reactionRate ?? 1) &&
                  row(
                    'カスタム反応率',
                    '0.1〜5倍',
                    <input
                      type="number"
                      min="0.1"
                      max="5"
                      step="0.05"
                      defaultValue={active.reactionRate}
                      onBlur={(e) => {
                        const value = Number(e.target.value);
                        if (Number.isFinite(value) && value >= 0.1 && value <= 5)
                          void db.accounts.update(active.id, { reactionRate: value });
                        else alert('反応率は0.1〜5倍で指定してください。');
                      }}
                    />,
                  )}
                {row(
                  '偶発的なバズ',
                  'バズ・大バズ人気度の抽選を許可します。',
                  <select
                    value={
                      active.allowSerendipity === undefined
                        ? 'inherit'
                        : String(active.allowSerendipity)
                    }
                    onChange={(e) =>
                      db.accounts.update(active.id, {
                        allowSerendipity:
                          e.target.value === 'inherit' ? undefined : e.target.value === 'true',
                      })
                    }
                  >
                    <option value="inherit">{t('共通設定を継承')}</option>
                    <option value="true">ON</option>
                    <option value="false">OFF</option>
                  </select>,
                )}
                {row(
                  '共通の偶発的なバズ',
                  '新しい投稿に適用します。',
                  <input
                    type="checkbox"
                    checked={prefs.allowSerendipity ?? true}
                    onChange={(e) => setPrefs({ allowSerendipity: e.target.checked })}
                  />,
                )}
                {row(
                  '自動フォロワー増加',
                  '既存のフォロワーシミュレーション設定に従います。',
                  <strong>{active.followerSim?.status === 'running' ? 'ON' : 'OFF'}</strong>,
                )}
                <details style={{ padding: 16, borderBottom: '1px solid var(--border)' }}>
                  <summary>{t('詳細な反応率')}</summary>
                  <p className="help">
                    {t('新規投稿に適用します。値は最小〜最大の範囲で抽選します。')}
                  </p>
                  <p className="help">
                    {t(
                      'いいねと獲得フォロワーは表示回数を基準に、その他の反応はいいね数を基準に計算します。',
                    )}
                  </p>
                  {tuningRows.map(({ key, label, scale }) => {
                    const minKey = `${key}Min` as keyof AudienceTuning;
                    const maxKey = `${key}Max` as keyof AudienceTuning;
                    return (
                      <div className="setting-row" key={key}>
                        <strong>{t(label)}</strong>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          {([minKey, maxKey] as const).map((field, index) => (
                            <label key={field} style={{ minWidth: 0 }}>
                              <span className="help">{t(index === 0 ? '最小' : '最大')}</span>
                              <input
                                type="number"
                                min="0"
                                max={key === 'reach' ? 10 : key === 'followers' ? 10 : 100}
                                step="0.01"
                                value={Number((audienceRules[field] * scale).toFixed(4))}
                                onChange={(e) =>
                                  setAudienceRules((old) => ({
                                    ...old,
                                    [field]: Number(e.target.value) / scale,
                                  }))
                                }
                                style={{ width: 84, maxWidth: '100%' }}
                              />
                            </label>
                          ))}
                          <span className="help">{scale === 1 ? '×' : '%'}</span>
                        </div>
                      </div>
                    );
                  })}
                  <button
                    className="primary"
                    style={{ marginTop: 12 }}
                    onClick={() => {
                      const error = validateAudienceTuning(audienceRules);
                      if (error) {
                        alert(error);
                        return;
                      }
                      setPrefs({ audienceTuning: audienceRules });
                      alert('保存しました');
                    }}
                  >
                    {t('詳細設定を保存')}
                  </button>
                </details>
              </>
            )}
            {currentStrategy !== 'followers' &&
              row(
                '新規投稿の初期モード',
                '投稿作成時に目標値と反応傾向を決定します。',
                <select
                  value={prefs.simMode}
                  onChange={(e) => setPrefs({ simMode: e.target.value as SimMode })}
                >
                  {SIM_MODES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m[prefs.language]}
                    </option>
                  ))}
                </select>,
              )}
            {currentStrategy !== 'followers' ? (
              row(
                'このアカウントのモード',
                '新しい投稿に適用します。',
                <select
                  value={active.simMode ?? 'inherit'}
                  onChange={(e) =>
                    db.accounts.update(active.id, {
                      simMode:
                        e.target.value === 'inherit' ? undefined : (e.target.value as SimMode),
                    })
                  }
                >
                  <option value="inherit">{t('共通設定を継承')}</option>
                  {SIM_MODES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m[prefs.language]}
                    </option>
                  ))}
                </select>,
              )
            ) : (
              <>
                {row(
                  '共通の自動増加',
                  'OFFを選ぶと新しい投稿の自動反応を停止します。',
                  <select
                    value={prefs.simMode === 'off' ? 'off' : 'on'}
                    onChange={(e) =>
                      setPrefs({ simMode: e.target.value === 'off' ? 'off' : 'normal' })
                    }
                  >
                    <option value="on">ON</option>
                    <option value="off">OFF</option>
                  </select>,
                )}
                {row(
                  'このアカウントの自動増加',
                  '共通設定を継承するか、OFFを指定します。',
                  <select
                    value={
                      active.simMode === undefined
                        ? 'inherit'
                        : active.simMode === 'off'
                          ? 'off'
                          : 'on'
                    }
                    onChange={(e) =>
                      db.accounts.update(active.id, {
                        simMode:
                          e.target.value === 'inherit'
                            ? undefined
                            : e.target.value === 'off'
                              ? 'off'
                              : 'normal',
                      })
                    }
                  >
                    <option value="inherit">{t('共通設定を継承')}</option>
                    <option value="on">ON</option>
                    <option value="off">OFF</option>
                  </select>,
                )}
              </>
            )}
            {currentStrategy !== 'followers' && prefs.simMode === 'custom' && (
              <div style={{ padding: 16, borderBottom: '1px solid var(--border)' }}>
                <strong>{t('共通カスタム設定')}</strong>
                <p className="help">{t('アカウント固有の設定がない新規投稿に使います。')}</p>
                <SimRulesEditor idPrefix="global" rules={globalRules} onChange={setGlobalRules} />
                <button
                  className="primary"
                  style={{ marginTop: 12 }}
                  onClick={() => {
                    const error = validateRules(globalRules);
                    if (error) {
                      alert(error);
                      return;
                    }
                    setPrefs({ customRules: globalRules });
                    alert('保存しました');
                  }}
                >
                  {t('共通設定を保存')}
                </button>
              </div>
            )}
            {currentStrategy !== 'followers' && active.simMode === 'custom' && (
              <div style={{ padding: 16, borderBottom: '1px solid var(--border)' }}>
                <strong>{t('このアカウントのカスタム設定')}</strong>
                <SimRulesEditor
                  idPrefix="account"
                  rules={accountRules}
                  onChange={setAccountRules}
                />
                <button
                  className="primary"
                  style={{ marginTop: 12 }}
                  onClick={async () => {
                    const error = validateRules(accountRules);
                    if (error) {
                      alert(error);
                      return;
                    }
                    await db.accounts.update(active.id, { simRules: accountRules });
                    alert('保存しました');
                  }}
                >
                  {t('アカウント設定を保存')}
                </button>
              </div>
            )}
            {row(
              'アプリ停止中の経過時間',
              'バックグラウンド処理は行いません。',
              <select
                value={prefs.catchUp}
                onChange={(e) => setPrefs({ catchUp: e.target.value as typeof prefs.catchUp })}
              >
                <option value="immediate">{t('経過分を即時反映')}</option>
                <option value="gradual">{t('経過分を段階的に反映')}</option>
                <option value="foreground">{t('アプリ起動中のみ増加')}</option>
              </select>,
            )}
          </>
        )}
        {section === 'フォロワーシミュレーション' && (
          <FollowerSettings
            key={`${active.id}:${JSON.stringify(active.followerSim?.customRules)}`}
            account={active}
            alert={alert}
          />
        )}
        {section === 'フォロワー分析' && <FollowerAnalytics account={active} posts={posts} />}
        {section === 'Discord連携' && (
          <p className="help settings-note">
            {t('このローカル版にはDiscord認証が実装されていません。')}
          </p>
        )}
        {section === 'クラウド同期' && (
          <p className="help settings-note">
            {t(
              'このローカル版にはクラウド同期が実装されていません。データの移行にはZIPバックアップを利用してください。',
            )}
          </p>
        )}
        {section === 'データ管理' && (
          <div style={{ padding: 16 }}>
            <p className="help">
              {t('ZIPにJSONとメディアファイルを含めます。保存先は端末のダウンロードフォルダです。')}
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                className="outline"
                onClick={async () =>
                  downloadBlob(
                    await exportBackup(),
                    `xmemo-backup-${new Date().toISOString().slice(0, 10)}.zip`,
                  )
                }
              >
                {t('全データをエクスポート')}
              </button>
              <button
                className="outline"
                onClick={async () =>
                  downloadBlob(await exportBackup(active.id), `xmemo-${active.handle}.zip`)
                }
              >
                {t('アカウントをエクスポート')}
              </button>
              <button className="outline" onClick={() => exportNotes(active.id, 'md')}>
                {t('Markdown出力')}
              </button>
              <button className="outline" onClick={() => exportNotes(active.id, 'txt')}>
                {t('テキスト出力')}
              </button>
            </div>
            <div className="field">
              <label>{t('インポート方法')}</label>
              <select
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as typeof importMode)}
              >
                <option value="merge">{t('マージ（IDを再割り当て）')}</option>
                <option value="replace">{t('上書き（既存データを削除）')}</option>
              </select>
            </div>
            <div className="field">
              <label>{t('ZIPバックアップをインポート')}</label>
              <input
                type="file"
                accept=".zip,application/zip"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (
                    importMode === 'replace' &&
                    !confirm(t('既存データをすべて上書きします。続行しますか？'))
                  )
                    return;
                  try {
                    await importBackup(file, importMode, prefs);
                    alert('インポートしました。画面を更新します。');
                    location.reload();
                  } catch (error) {
                    alert(`インポート失敗: ${String(error)}`);
                  }
                }}
              />
            </div>
            <div style={{ margin: '18px 0' }}>
              <button
                className="outline"
                onClick={async () => {
                  const demo = await createAccount({
                    name: 'デモアカウント',
                    handle: `demo_${Date.now().toString().slice(-8)}`,
                  });
                  await createPost(demo.id, 'Xmemoのデモ投稿です。 #xmemo', prefs);
                  alert('デモデータを追加しました');
                }}
              >
                {t('デモデータを追加')}
              </button>
              <p className="help">{t('任意で追加できます。初期状態は空です。')}</p>
            </div>
            <button
              className="outline"
              style={{ color: '#f4212e' }}
              onClick={() => openModal({ type: 'confirmClear' })}
            >
              {t('全データを削除')}
            </button>
          </div>
        )}
        {section === 'ストレージ' && (
          <div style={{ padding: 16 }}>
            <strong>
              {t('使用量')}:{' '}
              {storage.usage
                ? `${(storage.usage / 1024 / 1024).toFixed(1)} MB`
                : t('取得できません')}
            </strong>
            <div className="help">
              {t('推定容量')}:{' '}
              {storage.quota ? `${(storage.quota / 1024 / 1024).toFixed(0)} MB` : t('不明')}
            </div>
            <p className="help">
              {t(
                '容量はブラウザのストレージ見積もりです。保存容量が不足した場合はメディアを整理するか、バックアップを作成してください。',
              )}
            </p>
          </div>
        )}
        {section === 'Xmemoについて' && (
          <div style={{ padding: 16, lineHeight: 1.6 }}>
            <h2 style={{ fontSize: '1.4rem', fontWeight: 700 }}>Xmemo</h2>
            <p>
              {t(
                '非公式のローカルSNSシミュレーション・メモアプリです。Xとは提携していません。X APIは使用しません。',
              )}
            </p>
            <p>
              {t(
                'すべてのローカルアカウントは同じブラウザ内で切り替え可能です。バッジは装飾です。ブラウザデータを消すと投稿やメッセージが消えるため、バックアップを保存してください。',
              )}
            </p>
            <div className="field">
              <label>{t('手動トレンド名')}</label>
              <input value={trendName} onChange={(e) => setTrendName(e.target.value)} />
            </div>
            <div className="field">
              <label>{t('表示件数')}</label>
              <input
                type="number"
                min="0"
                value={trendCount}
                onChange={(e) => setTrendCount(+e.target.value)}
              />
            </div>
            <button
              className="outline"
              onClick={async () => {
                if (trendName.trim()) {
                  await db.trends.put({
                    id: id(),
                    name: trendName.trim(),
                    count: Math.max(0, Math.floor(trendCount)),
                    manual: true,
                  });
                  setTrendName('');
                  alert('トレンドを追加しました');
                }
              }}
            >
              {t('トレンドを追加')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
