import { expect, it } from 'vitest';
import { formatCount, formatExactCount } from './actions';

it('formats timeline counts with comma separators without changing stored values', () => {
  const examples: [number, string][] = [
    [0, '0'],
    [999, '999'],
    [1_234, '1,234'],
    [9_999, '9,999'],
    [10_000, '10,000'],
    [14_500, '14,500'],
    [70_000, '70,000'],
    [103_000, '103,000'],
    [1_000_000, '1,000,000'],
    [12_042_000, '12,042,000'],
    [100_000_000, '100,000,000'],
    [150_000_000, '150,000,000'],
  ];
  for (const [value, expected] of examples) expect(formatCount(value, 'ja')).toBe(expected);
  expect(formatExactCount(12_042_000, 'ja')).toBe('12,042,000');
  expect(formatCount(14_500, 'en')).toBe('14,500');
});
