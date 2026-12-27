import { test, expect } from '@playwright/test';

test('follower simulation grows gradually, survives reload, and respects OFF', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.getByLabel('表示名').fill('Followers');
  await page.getByLabel('ユーザーID').fill('followers');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: 'フォロワーシミュレーション' }).click();
  await page.getByLabel('エンゲージメントモードと連動').uncheck();
  await page.getByLabel('このアカウントのフォロワーモード').selectOption('custom');
  await page.getByLabel('フォロワー獲得確率').fill('1');
  await page.getByLabel('最小増加間隔（秒）').fill('1');
  await page.getByLabel('最大増加間隔（秒）').fill('1');
  await page.getByLabel('エンゲージメントとの連動強度').fill('5');
  await page.locator('.follower-custom').getByRole('button', { name: '保存する' }).click();
  await page.getByRole('button', { name: 'ホーム', exact: true }).click();
  await page.getByLabel('投稿内容').fill('Follower test');
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  await page.getByRole('article').getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: 'エンゲージメントを編集' }).click();
  await page.getByRole('dialog').getByLabel('表示回数').fill('1000');
  await page.getByRole('dialog').getByLabel('いいね').fill('200');
  await page.getByRole('dialog').getByRole('button', { name: '保存' }).click();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  const count = page.locator('.profile-follow-counts button').last().locator('strong');
  await expect
    .poll(async () => Number((await count.textContent())?.replaceAll(',', '') ?? 0), {
      timeout: 20000,
    })
    .toBeGreaterThan(0);
  const gained = Number((await count.textContent())?.replaceAll(',', ''));
  await page.reload();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await expect
    .poll(async () => Number((await count.textContent())?.replaceAll(',', '') ?? 0))
    .toBeGreaterThanOrEqual(gained);
  await page.getByRole('button', { name: 'プロフィールを編集' }).click();
  await page.getByRole('dialog').getByLabel('フォロワー数の手動値').fill('95424');
  await page.getByRole('dialog').getByRole('button', { name: '保存' }).click();
  await expect
    .poll(async () => Number((await count.textContent())?.replaceAll(',', '') ?? 0))
    .toBeGreaterThanOrEqual(95424);
  const afterManual = Number((await count.textContent())?.replaceAll(',', ''));
  await expect
    .poll(async () => Number((await count.textContent())?.replaceAll(',', '') ?? 0), {
      timeout: 20000,
    })
    .toBeGreaterThan(afterManual);
  const beforeTabs = Number((await count.textContent())?.replaceAll(',', ''));
  const second = await context.newPage();
  await second.goto('/');
  await expect(second.getByRole('button', { name: 'プロフィール', exact: true })).toBeVisible();
  await page.waitForTimeout(3200);
  const afterTabs = Number((await count.textContent())?.replaceAll(',', ''));
  expect(afterTabs - beforeTabs).toBeLessThanOrEqual(5);
  await second.close();
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: 'フォロワーシミュレーション' }).click();
  await page.getByLabel('このアカウントのフォロワーモード').selectOption('off');
  await page.getByRole('button', { name: 'フォロワー分析' }).click();
  await expect(page.locator('.follower-stats')).toContainText('本日の増加数');
  await expect(page.locator('.follower-posts')).toContainText('Follower test');
  const stopped = (await page.locator('.follower-stats dd').first().textContent())?.trim();
  await page.waitForTimeout(3200);
  await expect(page.locator('.follower-stats dd').first()).toHaveText(stopped ?? '');
  await page.screenshot({ path: 'test-results/follower-analytics.png' });
});
