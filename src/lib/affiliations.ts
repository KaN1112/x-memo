import { db } from './db';
import type { Account } from './model';

/** A local account may belong to one organization and represent its own organization. */
export function organizationBadgeTargetIds(
  account?: Pick<Account, 'id' | 'affiliationAccountId' | 'showOwnOrganizationBadge'>,
): string[] {
  if (!account) return [];
  const targets: string[] = [];
  if (account.affiliationAccountId && account.affiliationAccountId !== account.id)
    targets.push(account.affiliationAccountId);
  if (account.showOwnOrganizationBadge) targets.push(account.id);
  return targets;
}

export function organizationBadgeMediaId(
  organization?: Pick<Account, 'organizationBadgeMediaId' | 'avatarMediaId'>,
) {
  return organization?.organizationBadgeMediaId ?? organization?.avatarMediaId;
}

/** The chain that would close a cycle when accountId joins targetId. */
export function affiliationCyclePath(
  accounts: Pick<Account, 'id' | 'affiliationAccountId'>[],
  accountId: string,
  targetId?: string,
): string[] | null {
  if (!targetId) return null;
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const path: string[] = [];
  const visited = new Set<string>();
  let currentId: string | undefined = targetId;
  while (currentId && !visited.has(currentId)) {
    path.push(currentId);
    if (currentId === accountId) return path;
    visited.add(currentId);
    currentId = byId.get(currentId)?.affiliationAccountId;
  }
  return null;
}

/** Validate the whole graph, including references that an import may introduce. */
export function validateAffiliations(accounts: Pick<Account, 'id' | 'affiliationAccountId'>[]) {
  const byId = new Map(accounts.map((account) => [account.id, account]));
  for (const account of accounts) {
    const seen = new Set<string>();
    let current: typeof account | undefined = account;
    while (current?.affiliationAccountId) {
      if (seen.has(current.id)) throw new Error('所属関係を循環させることはできません。');
      seen.add(current.id);
      current = byId.get(current.affiliationAccountId);
      if (!current) throw new Error('所属先アカウントが見つかりません。');
    }
  }
}

export function validateAffiliationChange(
  accounts: Pick<Account, 'id' | 'affiliationAccountId'>[],
  accountId: string,
  affiliationAccountId?: string,
) {
  if (!accounts.some((account) => account.id === accountId))
    throw new Error('アカウントが見つかりません。');
  validateAffiliations(
    accounts.map((account) =>
      account.id === accountId ? { ...account, affiliationAccountId } : account,
    ),
  );
}

export async function setAffiliation(accountId: string, affiliationAccountId?: string) {
  await db.transaction('rw', db.accounts, async () => {
    const accounts = await db.accounts.toArray();
    validateAffiliationChange(accounts, accountId, affiliationAccountId);
    await db.accounts.update(accountId, { affiliationAccountId, updatedAt: Date.now() });
  });
}
