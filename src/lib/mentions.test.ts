import { describe, expect, it } from 'vitest';
import { resolveMentionIds, tokenizeRichText } from './mentions';

describe('local mentions', () => {
  const accounts = [
    { id: 'one', handle: 'Alice' },
    { id: 'two', handle: 'bob' },
  ];
  it('keeps prose, URLs and newlines in order while finding multiple mentions', () => {
    const text = 'Hello @ALICE and @bob\nhttps://example.com/@alice foo@bar.com';
    expect(
      tokenizeRichText(text)
        .filter((token) => token.kind === 'mention')
        .map((token) => token.value),
    ).toEqual(['@ALICE', '@bob']);
    expect(
      tokenizeRichText(text)
        .map((token) => token.value)
        .join(''),
    ).toBe(text);
    expect(resolveMentionIds(text, accounts)).toEqual({ alice: 'one', bob: 'two' });
  });
  it('retains the stable account ID after a handle change', () => {
    const renamed = [{ id: 'one', handle: 'newname' }];
    expect(resolveMentionIds('Hello @alice', renamed, { alice: 'one' })).toEqual({ alice: 'one' });
    expect(resolveMentionIds('Hello @newname', renamed, { alice: 'one' })).toEqual({
      newname: 'one',
    });
  });
});
