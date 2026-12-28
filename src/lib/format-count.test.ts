import { expect, it } from 'vitest';
import { formatCount, formatExactCount } from './actions';

it('formats Japanese timeline counts without changing exact values', () => {
  const examples: [number, string][] = [
    [0, '0'],
    [999, '999'],
    [1_234, '1,234'],
    [9_999, '9,999'],
    [10_000, '1万'],
    [14_500, '1.4万'],
    [70_000, '7万'],
    [103_000, '10.3万'],
    [1_000_000, '100万'],
    [12_042_000, '1,204万'],
    [100_000_000, '1億'],
    [150_000_000, '1.5億'],
  ];
  for (const [value, expected] of examples) expect(formatCount(value, 'ja')).toBe(expected);
  expect(formatExactCount(12_042_000, 'ja')).toBe('12,042,000');
  expect(formatCount(14_500, 'en')).toBe('14.5K');
});
