'use client';
import { type Metric, type SimRules, metrics } from '@/lib/model';
import { useT } from '@/lib/i18n';

const metricLabels: Record<Metric, string> = {
  likes: 'いいね',
  replies: '返信',
  reposts: 'リポスト',
  quotes: '引用',
  bookmarks: 'ブックマーク',
  views: '表示回数',
};
const fieldLabels = {
  minInterval: '最小増加間隔（秒）',
  maxInterval: '最大増加間隔（秒）',
  minTarget: '最終到達数の最小値',
  maxTarget: '最終到達数の最大値',
  duration: '増加継続時間（秒）',
  delay: '開始までの待機時間（秒）',
} as const;

export function SimRulesEditor({
  rules,
  onChange,
  idPrefix = 'sim',
}: {
  rules: SimRules;
  onChange: (next: SimRules) => void;
  idPrefix?: string;
}) {
  const t = useT();
  return (
    <div>
      {metrics.map((metric) => (
        <details key={metric} style={{ borderBottom: '1px solid var(--border)', padding: '8px 0' }}>
          <summary>{t(metricLabels[metric])}</summary>
          <label>
            <input
              type="checkbox"
              checked={rules[metric].enabled}
              onChange={(e) =>
                onChange({ ...rules, [metric]: { ...rules[metric], enabled: e.target.checked } })
              }
            />{' '}
            {t('有効')}
          </label>
          {(Object.keys(fieldLabels) as (keyof typeof fieldLabels)[]).map((key) => (
            <div className="field" key={key}>
              <label htmlFor={`${idPrefix}-${metric}-${key}`}>{t(fieldLabels[key])}</label>
              <input
                id={`${idPrefix}-${metric}-${key}`}
                type="number"
                min="0"
                step="1"
                value={rules[metric][key]}
                onChange={(e) =>
                  onChange({
                    ...rules,
                    [metric]: { ...rules[metric], [key]: Math.max(0, Number(e.target.value)) },
                  })
                }
              />
            </div>
          ))}
        </details>
      ))}
    </div>
  );
}
