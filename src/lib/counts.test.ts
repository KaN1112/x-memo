import { expect, it } from 'vitest';
import {
  displayedCounts,
  overwriteDisplayedCounts,
  rebaseOverridesAfterSimulationReset,
} from './counts';
import { createSimulation } from './simulation';
import { type Post, zeroCounts } from './model';

it('overwrites displayed totals below simulated counts and continues from the chosen values', () => {
  const sim = createSimulation('fast', 1000);
  sim.increments.likes = 30;
  sim.increments.views = 100;
  const post: Post = {
    id: 'post',
    accountId: 'account',
    body: 'Count override',
    createdAt: 1000,
    updatedAt: 1000,
    mediaIds: [],
    base: { ...zeroCounts(), likes: 4 },
    sim,
  };
  const actual = { ...zeroCounts(), likes: 2 };
  expect(displayedCounts(post, actual).likes).toBe(36);
  const desired = { ...zeroCounts(), likes: 5, views: 10 };
  const overridden = {
    ...post,
    countOverrides: overwriteDisplayedCounts(post, actual, desired),
  };
  expect(displayedCounts(overridden, actual).likes).toBe(5);
  expect(displayedCounts(overridden, actual).views).toBe(10);
  expect(overridden.sim.increments.likes).toBe(30);
  expect(overridden.base.likes).toBe(4);
  overridden.sim.increments.likes += 3;
  overridden.sim.increments.views += 1;
  expect(displayedCounts(overridden, { ...actual, likes: 3 }).likes).toBe(9);
  expect(displayedCounts(overridden, actual).views).toBe(11);
  const rebased = rebaseOverridesAfterSimulationReset(overridden);
  const reset = {
    ...overridden,
    countOverrides: rebased,
    sim: { ...overridden.sim, increments: zeroCounts() },
  };
  expect(displayedCounts(reset, { ...actual, likes: 3 }).likes).toBe(9);
  expect(displayedCounts({ ...overridden, countOverrides: undefined }, actual).likes).toBe(39);
  expect(() => overwriteDisplayedCounts(post, actual, { ...desired, likes: -1 })).toThrow();
});
