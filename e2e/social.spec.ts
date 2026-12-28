import { test, expect } from '@playwright/test';

test('mentions, repost menu, quote card and notification destinations', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('表示名').fill('Alice');
  await page.getByLabel('ユーザーID').fill('alice');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await page.getByLabel('投稿内容').fill('Original Alice post');
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: '追加', exact: true }).click();
  await page.getByRole('dialog').getByLabel('表示名').fill('Bob');
  await page.getByRole('dialog').getByLabel('ユーザーID').fill('bob');
  await page.getByRole('dialog').getByRole('button', { name: '作成' }).click();
  await page.getByRole('button', { name: 'ホーム', exact: true }).click();

  await page.getByLabel('投稿内容').fill('Hello @ali');
  await expect(page.getByRole('listbox', { name: 'メンション候補' })).toBeVisible();
  await page.getByRole('listbox').getByRole('option', { name: /Alice/ }).click();
  await expect(page.getByLabel('投稿内容')).toHaveValue('Hello @alice ');
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  await page
    .getByRole('article')
    .filter({ hasText: 'Hello @alice' })
    .getByRole('button', { name: '@alice' })
    .click();
  await expect(page.locator('.header-title')).toContainText('Alice');
  await expect(page.locator('.account-switch')).toContainText('Bob');
  await page.getByRole('button', { name: 'ホーム', exact: true }).click();

  const original = page.getByRole('article').filter({ hasText: 'Original Alice post' }).first();
  await original.getByRole('button', { name: 'リポスト', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'リポスト', exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: 'リポスト', exact: true }).click();
  await expect(page.locator('.repost-context').filter({ hasText: 'Bob' })).toBeVisible();
  await original.getByRole('button', { name: 'リポスト', exact: true }).click();
  await page.getByRole('menuitem', { name: '引用' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: '投稿内容' }).fill('Quote from Bob');
  await page.getByRole('dialog').getByRole('button', { name: 'ポストする' }).click();
  await expect(
    page.getByRole('article').filter({ hasText: 'Quote from Bob' }).locator('.quote-card'),
  ).toContainText('Original Alice post');

  await page.locator('.account-switch').click();
  await page.locator('.popover .menu-item').filter({ hasText: 'Alice' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.bottom-nav .nav-unread')).toBeVisible();
  await page.locator('.bottom-nav').getByRole('button', { name: '通知' }).click();
  await expect(page.locator('.bottom-nav .nav-unread')).toHaveCount(0);
  await expect(page.locator('.notification-row.unread')).toHaveCount(0);
  const quoteNotification = page.locator('.notification-row').filter({ hasText: '引用' });
  await expect(quoteNotification).toBeVisible();
  await quoteNotification.click();
  await expect(page.locator('.post-detail')).toContainText('Quote from Bob');
  await page.getByRole('button', { name: '戻る' }).click();
  await expect(quoteNotification).toBeVisible();
  await page.reload();
  await expect(page.locator('.bottom-nav .nav-unread')).toHaveCount(0);
  await page.locator('.bottom-nav').getByRole('button', { name: '通知' }).click();
  await expect(page.locator('.notification-row.unread')).toHaveCount(0);
});

test('Mega Viral mode changes the stored simulation and grows quickly', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('表示名').fill('Viral');
  await page.getByLabel('ユーザーID').fill('viral_user');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await page.getByLabel('投稿内容').fill('Mega test');
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  const post = page.getByRole('article').filter({ hasText: 'Mega test' });
  await post.getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: '自動エンゲージメント設定' }).click();
  await page.getByRole('dialog').getByLabel('モード', { exact: true }).selectOption('mega_viral');
  await page.getByRole('dialog').getByRole('button', { name: '保存' }).click();
  await page.waitForTimeout(2500);
  await post.getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: '自動エンゲージメント設定' }).click();
  await expect(page.getByRole('dialog')).toContainText('大バズ');
  const views = page
    .getByRole('dialog')
    .locator('.sim-progress > div')
    .filter({ hasText: '表示回数' });
  await expect(views).toContainText(/\d[\d,]* \/ [\d,]+/);
  const progress = await views.locator('progress').getAttribute('value');
  expect(Number(progress)).toBeGreaterThan(20);
});
