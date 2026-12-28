import { type CountOverride, type Counts, type Metric, type Post, metrics } from './model';

export function displayedCounts(post: Post, actual: Counts): Counts {
  return Object.fromEntries(
    metrics.map((metric) => {
      const override = post.countOverrides?.[metric];
      const value = override
        ? override.value +
          (post.sim.increments[metric] - override.simAtSet) +
          (actual[metric] - override.actualAtSet)
        : (post.base?.[metric] ?? 0) + post.sim.increments[metric] + actual[metric];
      return [metric, Math.max(0, value)];
    }),
  ) as Counts;
}

export function overwriteDisplayedCounts(
  post: Post,
  actual: Counts,
  desired: Counts,
): Partial<Record<Metric, CountOverride>> {
  for (const metric of metrics)
    if (!Number.isSafeInteger(desired[metric]) || desired[metric] < 0)
      throw new Error('表示数は0以上の安全な整数で指定してください。');
  return Object.fromEntries(
    metrics.map((metric) => [
      metric,
      {
        value: desired[metric],
        simAtSet: post.sim.increments[metric],
        actualAtSet: actual[metric],
      },
    ]),
  ) as Partial<Record<Metric, CountOverride>>;
}

export function rebaseOverridesAfterSimulationReset(post: Post) {
  if (!post.countOverrides) return undefined;
  return Object.fromEntries(
    metrics.flatMap((metric) => {
      const override = post.countOverrides?.[metric];
      if (!override) return [];
      return [
        [
          metric,
          {
            ...override,
            value: Math.max(0, override.value + post.sim.increments[metric] - override.simAtSet),
            simAtSet: 0,
          },
        ],
      ];
    }),
  ) as Partial<Record<Metric, CountOverride>>;
}
