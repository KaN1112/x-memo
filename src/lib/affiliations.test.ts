import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import JSZip from 'jszip';
import { createAccount, deleteAccount } from './actions';
import {
  affiliationCyclePath,
  organizationBadgeMediaId,
  organizationBadgeTargetIds,
  setAffiliation,
  validateAffiliations,
} from './affiliations';
import { exportBackup, importBackup } from './backup';
import { db } from './db';

beforeEach(async () => {
  for (const table of db.tables) await table.clear();
});

it('identifies direct and longer affiliation cycles before saving', () => {
  const accounts = [
    { id: 'a' },
    { id: 'b', affiliationAccountId: 'c' },
    { id: 'c', affiliationAccountId: 'a' },
  ];
  expect(affiliationCyclePath(accounts, 'a', 'b')).toEqual(['b', 'c', 'a']);
  expect(affiliationCyclePath(accounts, 'c', 'a')).toBeNull();
  expect(affiliationCyclePath(accounts, 'a', 'c')).toEqual(['c', 'a']);
  expect(affiliationCyclePath(accounts, 'a')).toBeNull();
});

it('sets, changes and removes an affiliation independently of the verification badge', async () => {
  const organization = await createAccount({ name: 'Organization', handle: 'organization' });
  const alternate = await createAccount({ name: 'Alternate', handle: 'alternate' });
  const member = await createAccount({ name: 'Member', handle: 'member' });
  await db.accounts.update(member.id, { badge: 'blue' });
  await setAffiliation(member.id, organization.id);
  expect((await db.accounts.get(member.id))?.affiliationAccountId).toBe(organization.id);
  expect((await db.accounts.get(member.id))?.badge).toBe('blue');
  await db.accounts.update(organization.id, { name: 'Renamed', handle: 'renamed' });
  const linked = await db.accounts.get((await db.accounts.get(member.id))!.affiliationAccountId!);
  expect(linked?.name).toBe('Renamed');
  expect(linked?.handle).toBe('renamed');
  await setAffiliation(member.id, alternate.id);
  expect((await db.accounts.get(member.id))?.affiliationAccountId).toBe(alternate.id);
  await setAffiliation(member.id);
  expect((await db.accounts.get(member.id))?.affiliationAccountId).toBeUndefined();
});

it('keeps an organization own badge independent of its members and uses one shared image', async () => {
  const organization = await createAccount({ name: 'Organization', handle: 'organization' });
  const member = await createAccount({ name: 'Member', handle: 'member' });
  await setAffiliation(member.id, organization.id);
  await db.accounts.update(organization.id, {
    showOwnOrganizationBadge: true,
    avatarMediaId: 'avatar',
  });
  let own = (await db.accounts.get(organization.id))!;
  const affiliated = (await db.accounts.get(member.id))!;
  expect(organizationBadgeTargetIds(own)).toEqual([organization.id]);
  expect(organizationBadgeTargetIds(affiliated)).toEqual([organization.id]);
  expect(organizationBadgeMediaId(own)).toBe('avatar');
  await db.accounts.update(organization.id, { organizationBadgeMediaId: 'dedicated' });
  own = (await db.accounts.get(organization.id))!;
  expect(organizationBadgeMediaId(own)).toBe('dedicated');
  expect(organizationBadgeMediaId(await db.accounts.get(affiliated.affiliationAccountId!))).toBe(
    'dedicated',
  );
  await db.accounts.update(organization.id, { showOwnOrganizationBadge: false });
  own = (await db.accounts.get(organization.id))!;
  expect(organizationBadgeTargetIds(own)).toEqual([]);
  expect(organizationBadgeTargetIds(affiliated)).toEqual([organization.id]);
  expect(organizationBadgeMediaId(own)).toBe('dedicated');
});

it('shows both badges when a later account belongs to one organization and owns another', async () => {
  const first = await createAccount({ name: 'First', handle: 'first' });
  const second = await createAccount({ name: 'Second', handle: 'second' });
  const third = await createAccount({ name: 'Third', handle: 'third' });
  await setAffiliation(second.id, first.id);
  await db.accounts.update(second.id, { showOwnOrganizationBadge: true });
  await setAffiliation(third.id, second.id);
  expect(organizationBadgeTargetIds(await db.accounts.get(second.id))).toEqual([
    first.id,
    second.id,
  ]);
  expect(organizationBadgeTargetIds(await db.accounts.get(third.id))).toEqual([second.id]);
  await db.accounts.update(second.id, { showOwnOrganizationBadge: false });
  expect(organizationBadgeTargetIds(await db.accounts.get(second.id))).toEqual([first.id]);
  expect(organizationBadgeTargetIds(await db.accounts.get(third.id))).toEqual([second.id]);
});

it('preserves the organization badge image and own display flag through backup and merge', async () => {
  const organization = await createAccount({ name: 'Organization', handle: 'organization' });
  const member = await createAccount({ name: 'Member', handle: 'member' });
  await db.media.add({
    id: 'dedicated',
    ownerId: organization.id,
    blob: new Blob(['image'], { type: 'image/png' }),
    mime: 'image/png',
    name: 'badge.png',
    createdAt: Date.now(),
  });
  await db.accounts.update(organization.id, {
    showOwnOrganizationBadge: true,
    organizationBadgeMediaId: 'dedicated',
  });
  await setAffiliation(member.id, organization.id);
  const backup = await exportBackup();
  await importBackup(new File([backup], 'full.zip'), 'replace');
  expect((await db.accounts.get(organization.id))?.organizationBadgeMediaId).toBe('dedicated');
  expect((await db.accounts.get(organization.id))?.showOwnOrganizationBadge).toBe(true);
  await importBackup(new File([backup], 'full.zip'), 'merge');
  const merged = await db.accounts.where('handle').equals('organization_1').first();
  expect(merged?.showOwnOrganizationBadge).toBe(true);
  expect(merged?.organizationBadgeMediaId).not.toBe('dedicated');
  expect((await db.media.get(merged!.organizationBadgeMediaId!))?.ownerId).toBe(merged?.id);
  const mergedMember = await db.accounts.where('handle').equals('member_1').first();
  expect(mergedMember?.affiliationAccountId).toBe(merged?.id);
  const scoped = await exportBackup(organization.id);
  const scopedData = JSON.parse(
    await (await JSZip.loadAsync(scoped)).file('data.json')!.async('string'),
  );
  expect(scopedData.accounts[0].organizationBadgeMediaId).toBe('dedicated');
  expect(scopedData.media.some((media: { id: string }) => media.id === 'dedicated')).toBe(true);
});

it('rejects self affiliation, missing targets and cycles', async () => {
  const first = await createAccount({ name: 'First', handle: 'first' });
  const second = await createAccount({ name: 'Second', handle: 'second' });
  const third = await createAccount({ name: 'Third', handle: 'third' });
  await expect(setAffiliation(first.id, first.id)).rejects.toThrow();
  await expect(setAffiliation(first.id, 'missing')).rejects.toThrow();
  await setAffiliation(first.id, second.id);
  await setAffiliation(second.id, third.id);
  await expect(setAffiliation(third.id, first.id)).rejects.toThrow();
  expect((await db.accounts.get(third.id))?.affiliationAccountId).toBeUndefined();
  expect(() =>
    validateAffiliations([
      { id: 'a', affiliationAccountId: 'b' },
      { id: 'b', affiliationAccountId: 'a' },
    ]),
  ).toThrow();
});

it('clears member references when their organization is deleted', async () => {
  const organization = await createAccount({ name: 'Organization', handle: 'organization' });
  const member = await createAccount({ name: 'Member', handle: 'member' });
  await setAffiliation(member.id, organization.id);
  await deleteAccount(organization.id);
  expect((await db.accounts.get(member.id))?.affiliationAccountId).toBeUndefined();
});

it('round trips full backup, remaps merged IDs, and excludes external affiliations from account backup', async () => {
  const organization = await createAccount({ name: 'Organization', handle: 'organization' });
  const member = await createAccount({ name: 'Member', handle: 'member' });
  await setAffiliation(member.id, organization.id);
  const backup = await exportBackup();
  const zip = await JSZip.loadAsync(backup);
  expect(JSON.parse(await zip.file('manifest.json')!.async('string')).schemaVersion).toBe(11);
  await importBackup(new File([backup], 'full.zip'), 'replace');
  expect((await db.accounts.get(member.id))?.affiliationAccountId).toBe(organization.id);
  await importBackup(new File([backup], 'full.zip'), 'merge');
  const mergedOrganization = await db.accounts.where('handle').equals('organization_1').first();
  const mergedMember = await db.accounts.where('handle').equals('member_1').first();
  expect(mergedMember?.affiliationAccountId).toBe(mergedOrganization?.id);
  const scoped = await exportBackup(member.id);
  const scopedZip = await JSZip.loadAsync(scoped);
  const data = JSON.parse(await scopedZip.file('data.json')!.async('string'));
  expect(data.accounts[0].affiliationAccountId).toBeUndefined();
  await importBackup(new File([scoped], 'member.zip'), 'merge');
  expect(
    (await db.accounts.where('handle').equals('member_2').first())?.affiliationAccountId,
  ).toBeUndefined();
});

it('rejects circular imports without replacing saved accounts and accepts older backups', async () => {
  const first = await createAccount({ name: 'First', handle: 'first' });
  const second = await createAccount({ name: 'Second', handle: 'second' });
  const zip = await JSZip.loadAsync(await exportBackup());
  const data = JSON.parse(await zip.file('data.json')!.async('string'));
  data.accounts[0].affiliationAccountId = second.id;
  data.accounts[1].affiliationAccountId = first.id;
  zip.file('data.json', JSON.stringify(data));
  await expect(
    importBackup(new File([await zip.generateAsync({ type: 'blob' })], 'bad.zip'), 'replace'),
  ).rejects.toThrow();
  expect(await db.accounts.count()).toBe(2);
  for (const account of data.accounts) delete account.affiliationAccountId;
  zip.file('data.json', JSON.stringify(data));
  const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
  manifest.schemaVersion = 9;
  zip.file('manifest.json', JSON.stringify(manifest));
  await importBackup(new File([await zip.generateAsync({ type: 'blob' })], 'old.zip'), 'replace');
  expect((await db.accounts.get(first.id))?.affiliationAccountId).toBeUndefined();
});
