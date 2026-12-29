import { db } from './db';
import type { Account } from './model';

/** Membership and an organization's own badge are deliberately separate. */
export function organizationBadgeTargetId(
  account?: Pick<Account, 'id' | 'affiliationAccountId' | 'showOwnOrganizationBadge'>,
) {
  return account?.showOwnOrganizationBadge ? account.id : account?.affiliationAccountId;
}

export function organizationBadgeMediaId(
  organization?: Pick<Account, 'organizationBadgeMediaId' | 'avatarMediaId'>,
) {
  return organization?.organizationBadgeMediaId ?? organization?.avatarMediaId;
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
