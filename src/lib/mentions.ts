import type { Account } from './model';

export type TextToken = { kind: 'text' | 'url' | 'hashtag' | 'mention'; value: string };
const pattern = /(https?:\/\/[^\s]+|#[\p{L}\p{N}_]+|@[a-z0-9_]{1,20})/giu;
export function tokenizeRichText(value: string): TextToken[] {
  const tokens: TextToken[] = [];
  let cursor = 0;
  for (const match of value.matchAll(pattern)) {
    const index = match.index;
    if (index > cursor) tokens.push({ kind: 'text', value: value.slice(cursor, index) });
    const text = match[0];
    const previous = index > 0 ? value[index - 1] : '';
    const mention = text.startsWith('@') && !/[\p{L}\p{N}_.]/u.test(previous);
    tokens.push({
      kind: text.startsWith('http')
        ? 'url'
        : text.startsWith('#')
          ? 'hashtag'
          : mention
            ? 'mention'
            : 'text',
      value: text,
    });
    cursor = index + text.length;
  }
  if (cursor < value.length) tokens.push({ kind: 'text', value: value.slice(cursor) });
  return tokens;
}
export function resolveMentionIds(
  value: string,
  accounts: Pick<Account, 'id' | 'handle'>[],
  existing: Record<string, string> = {},
) {
  const refs: Record<string, string> = {};
  for (const token of tokenizeRichText(value)) {
    if (token.kind !== 'mention') continue;
    const handle = token.value.slice(1).toLowerCase();
    const account = accounts.find((candidate) => candidate.handle.toLowerCase() === handle);
    const id = existing[handle] ?? account?.id;
    if (id) refs[handle] = id;
  }
  return refs;
}
