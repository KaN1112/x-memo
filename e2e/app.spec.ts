import { test, expect } from '@playwright/test';
test('first run, posts, account switch and local DM', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Xmemoへようこそ')).toBeVisible();
  await page.getByLabel('表示名').fill('Alice');
  await page.getByLabel('ユーザーID').fill('alice');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await expect(page.getByText('まだポストがありません')).toBeVisible();
  await page.getByLabel('投稿内容').first().fill('First local memo #test');
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  await expect(page.getByRole('article').getByText('First local memo #test')).toBeVisible();
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: '追加', exact: true }).click();
  await page.getByRole('dialog').getByLabel('表示名').fill('Bob');
  await page.getByRole('dialog').getByLabel('ユーザーID').fill('bob');
  await page.getByRole('dialog').getByRole('button', { name: '作成' }).click();
  await expect(page.locator('.account-switch')).toContainText('Bob');
  await page.getByRole('button', { name: 'ホーム', exact: true }).click();
  await expect(page.getByRole('article').getByText('First local memo #test')).toBeVisible();
  await page.getByRole('button', { name: 'いいね' }).click();
  await expect(page.getByRole('article').getByRole('button', { name: 'いいね' })).toContainText(
    '1',
  );
  await page.reload();
  await expect(page.getByRole('article').getByText('First local memo #test')).toBeVisible();
  await page.getByRole('button', { name: 'メッセージ', exact: true }).click();
  await page.locator('.dm-list').getByRole('button', { name: '新規メッセージ' }).first().click();
  await page.getByRole('dialog').getByRole('checkbox').check();
  await page.getByRole('button', { name: '会話を始める' }).click();
  await page.getByPlaceholder('メッセージを入力').fill('Hello from Bob');
  await page.getByRole('button', { name: '送信' }).click();
  await expect(page.locator('.dm-messages').getByText('Hello from Bob')).toBeVisible();
  await page.locator('.account-switch').click();
  await page.locator('.popover .menu-item').filter({ hasText: 'Alice' }).click();
  await page.getByRole('button', { name: 'メッセージ', exact: true }).click();
  await page.locator('.dm-list').getByRole('button', { name: /Bob/ }).click();
  await expect(page.locator('.dm-messages').getByText('Hello from Bob')).toBeVisible();
  await page.getByPlaceholder('メッセージを入力').fill('Reply from Alice');
  await page.getByRole('button', { name: '送信' }).click();
  await page.getByRole('button', { name: '通知', exact: true }).click();
  await expect(page.getByText('いいね')).toBeVisible();
  await page.screenshot({ path: 'test-results/desktop.png', fullPage: true });
});
test('mobile layout', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByLabel('表示名').fill('Mobile');
  await page.getByLabel('ユーザーID').fill('mobile');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await expect(page.getByRole('navigation', { name: 'モバイルナビゲーション' })).toBeVisible();
  await page.waitForTimeout(3200);
  await page.screenshot({ path: 'test-results/mobile.png', fullPage: true });
});
test('profile shows follows you only for a real local follow of the active account', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('表示名').fill('Alice');
  await page.getByLabel('ユーザーID').fill('alice');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await page.getByLabel('投稿内容').fill('Alice profile link');
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  await page.locator('.account-switch').click();
  await page.getByRole('button', { name: 'アカウントを追加' }).click();
  await page.getByLabel('表示名').fill('Bob');
  await page.getByLabel('ユーザーID').fill('bob');
  await page
    .getByRole('dialog', { name: 'アカウントを追加' })
    .getByRole('button', { name: '作成', exact: true })
    .click();
  await page.getByLabel('投稿内容').fill('Bob profile link');
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  await page
    .getByRole('article')
    .filter({ hasText: 'Alice profile link' })
    .locator('.post-title button')
    .first()
    .click();
  await expect(page.locator('.profile-handle-line')).toContainText('@alice');
  await expect(page.locator('.follows-you')).toHaveCount(0);
  await page.locator('.profile-actions .outline').click();
  await page.locator('.account-switch').click();
  await page.locator('.popover .menu-item').filter({ hasText: '@alice' }).click();
  await page
    .getByRole('article')
    .filter({ hasText: 'Bob profile link' })
    .locator('.post-title button')
    .first()
    .click();
  await expect(page.locator('.profile-handle-line')).toContainText('@bob');
  await expect(page.locator('.follows-you')).toHaveText('フォローされています');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.follows-you')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.reload();
  await page
    .getByRole('article')
    .filter({ hasText: 'Bob profile link' })
    .locator('.post-title button')
    .first()
    .click();
  await expect(page.locator('.follows-you')).toHaveText('フォローされています');
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await expect(page.locator('.follows-you')).toHaveCount(0);
});
test('works after a cached offline reload', async ({ page, context }) => {
  await page.goto('/');
  await page.getByLabel('表示名').fill('Offline');
  await page.getByLabel('ユーザーID').fill('offline');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await expect(page.getByText('まだポストがありません')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByText('まだポストがありません')).toBeVisible({ timeout: 15000 });
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('まだポストがありません')).toBeVisible({ timeout: 15000 });
  await page.getByLabel('投稿内容').fill('Offline memo');
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  await expect(page.getByRole('article').getByText('Offline memo')).toBeVisible();
});
test('profile, counts, bookmark, search and theme', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('表示名').fill('Editor');
  await page.getByLabel('ユーザーID').fill('editor');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await page.getByLabel('投稿内容').fill('Searchable memo');
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  await page.getByRole('article').getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: 'エンゲージメントを編集' }).click();
  await page.getByRole('dialog').getByLabel('いいね').fill('7');
  await page.getByRole('dialog').getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('article').getByRole('button', { name: 'いいね' })).toContainText(
    '7',
  );
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await page.getByRole('button', { name: 'プロフィールを編集' }).click();
  await page.getByRole('dialog').getByLabel('表示名').fill('Edited');
  await page.getByRole('dialog').getByRole('button', { name: 'ブルーバッジ' }).click();
  await page.getByRole('dialog').getByLabel('アイコン形状').selectOption('square');
  await page.getByRole('dialog').getByLabel('誕生日').fill('2000-01-01');
  await page.getByRole('dialog').getByLabel('登録日').fill('2020-01-02T03:04');
  await page.getByRole('dialog').getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('heading', { name: 'Edited' })).toBeVisible();
  await expect(page.getByText('誕生日 2000-01-01')).toBeVisible();
  await page.getByRole('button', { name: 'ホーム', exact: true }).click();
  await page.getByRole('article').getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: 'プロフィールに固定' }).click();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await expect(page.getByText('固定済み')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await expect(page.getByText('固定済み')).toBeVisible();
  await page.getByRole('article').getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: 'プロフィールの固定を解除' }).click();
  await expect(page.getByText('固定済み')).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await expect(page.getByText('固定済み')).toHaveCount(0);
  await page.getByRole('button', { name: 'ホーム', exact: true }).click();
  await page.getByRole('article').getByRole('button', { name: 'ブックマーク' }).click();
  await page
    .getByRole('navigation', { name: 'メインナビゲーション' })
    .getByRole('button', { name: 'ブックマーク' })
    .click();
  await expect(page.getByRole('article').getByText('Searchable memo')).toBeVisible();
  await page.getByRole('button', { name: '話題を検索' }).click();
  await page.locator('main').getByRole('textbox', { name: '検索' }).fill('Searchable');
  await expect(page.getByRole('article').getByText('Searchable memo')).toBeVisible();
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: 'アクセシビリティ、表示、言語' }).click();
  await page
    .locator('.setting-row')
    .filter({ hasText: 'テーマ' })
    .locator('select')
    .selectOption('black');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
});

test('replace import keeps the current theme editable and count overrides persist', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await page.getByLabel('表示名').fill('Restore');
  await page.getByLabel('ユーザーID').fill('restore');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await page.getByLabel('投稿内容').fill('Override example');
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  const article = page.getByRole('article').filter({ hasText: 'Override example' });
  await article.getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: '自動エンゲージメント設定' }).click();
  await page.getByRole('dialog').getByLabel('モード').selectOption('off');
  await page.getByRole('dialog').getByRole('button', { name: '保存' }).click();
  await article.getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: 'エンゲージメントを編集' }).click();
  await page.getByRole('dialog').getByLabel('いいね').fill('11000');
  await page.getByRole('dialog').getByRole('button', { name: '保存' }).click();
  await expect(article.getByRole('button', { name: 'いいね' })).toContainText('11,000');
  await article.getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: 'エンゲージメントを編集' }).click();
  await expect(page.getByRole('dialog').getByLabel('いいね')).toHaveValue('11000');
  await page.getByRole('dialog').getByLabel('いいね').fill('3');
  await page.getByRole('dialog').getByRole('button', { name: '保存' }).click();
  await expect(article.getByRole('button', { name: 'いいね' })).toContainText('3');
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: 'データ管理' }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '全データをエクスポート' }).click();
  const download = await downloadPromise;
  await page.getByRole('button', { name: 'アクセシビリティ、表示、言語' }).click();
  const theme = page.locator('.setting-row').filter({ hasText: 'テーマ' }).locator('select');
  await theme.selectOption('black');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await page.getByRole('button', { name: 'データ管理' }).click();
  await page.locator('.field select').selectOption('replace');
  page.on('dialog', (dialog) => dialog.accept());
  const reloadPromise = page.waitForEvent('load');
  await page.locator('input[type=file][accept^=".zip"]').setInputFiles(await download.path());
  await reloadPromise;
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: 'アクセシビリティ、表示、言語' }).click();
  await expect(theme).toHaveValue('black');
  await theme.selectOption('dim');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(21, 32, 43)');
  const systemSync = page
    .locator('.setting-row')
    .filter({ hasText: 'システムテーマと同期' })
    .locator('input[type=checkbox]');
  await systemSync.check();
  await theme.selectOption('black');
  await expect(systemSync).not.toBeChecked();
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await theme.selectOption('dim');
  await page.getByRole('button', { name: 'ホーム', exact: true }).click();
  await expect(
    page
      .getByRole('article')
      .filter({ hasText: 'Override example' })
      .getByRole('button', { name: 'いいね' }),
  ).toContainText('3');
  await page.reload();
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(21, 32, 43)');
  await expect(
    page
      .getByRole('article')
      .filter({ hasText: 'Override example' })
      .getByRole('button', { name: 'いいね' }),
  ).toContainText('3');
});
test('media, edit, reply, delete and backup', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('表示名').fill('Writer');
  await page.getByLabel('ユーザーID').fill('writer');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await page.getByLabel('投稿内容').fill('Photo note');
  await page.locator('.composer.inline input[type=file]').setInputFiles({
    name: 'pixel.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  let article = page.getByRole('article').filter({ hasText: 'Photo note' });
  await expect(article.locator('.media-grid img')).toBeVisible();
  await article.getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: '投稿を編集' }).click();
  await page.getByRole('dialog').locator('textarea').first().fill('Edited photo note');
  await page.getByRole('dialog').getByRole('button', { name: '保存' }).click();
  article = page.getByRole('article').filter({ hasText: 'Edited photo note' });
  await article.getByRole('button', { name: '返信' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: '投稿内容' }).fill('Reply note');
  await page.getByRole('dialog').getByRole('button', { name: 'ポストする' }).click();
  await expect(page.getByRole('article').filter({ hasText: 'Reply note' })).toBeVisible();
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: 'データ管理' }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '全データをエクスポート' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.zip$/);
  await page.getByRole('button', { name: 'ホーム', exact: true }).click();
  article = page.getByRole('article').filter({ hasText: 'Edited photo note' });
  await article.getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: '投稿を削除' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '削除する' }).click();
  await expect(page.getByRole('article').filter({ hasText: 'Edited photo note' })).toHaveCount(0);
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: 'データ管理' }).click();
  await page.locator('.field select').selectOption('replace');
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('input[type=file][accept^=".zip"]').setInputFiles(await download.path());
  await expect(page.getByRole('article').filter({ hasText: 'Edited photo note' })).toBeVisible();
});
test('account custom simulation and thread continuation', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('表示名').fill('Threader');
  await page.getByLabel('ユーザーID').fill('threader');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: 'エンゲージメントシミュレーション' }).click();
  await page
    .locator('.setting-row')
    .filter({ hasText: 'このアカウントのモード' })
    .locator('select')
    .selectOption('custom');
  const rules = page.getByText('このアカウントのカスタム設定').locator('..');
  await rules.locator('details').first().locator('summary').click();
  await rules.locator('details').first().getByLabel('最終到達数の最小値').fill('9');
  await rules.locator('details').first().getByLabel('最終到達数の最大値').fill('9');
  await page.getByRole('button', { name: 'アカウント設定を保存' }).click();
  await page.getByRole('button', { name: 'ホーム', exact: true }).click();
  await page.getByLabel('投稿内容').fill('Thread root');
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  const root = page.getByRole('article').filter({ hasText: 'Thread root' });
  await root.getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: '自動エンゲージメント設定' }).click();
  await expect(page.getByRole('dialog').getByLabel('最終到達数の最小値').first()).toHaveValue('9');
  await page.getByRole('dialog').getByLabel('状態').selectOption('paused');
  await page.getByRole('dialog').getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  await root.getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: '自動エンゲージメント設定' }).click();
  await expect(page.getByRole('dialog').getByLabel('状態')).toHaveValue('paused');
  await page.getByRole('dialog').getByLabel('状態').selectOption('running');
  await page.getByRole('dialog').getByRole('checkbox', { name: '増加数と目標をリセット' }).check();
  await page.getByRole('dialog').getByRole('button', { name: '保存' }).click();
  await root.getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: 'スレッドに続ける' }).click();
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: '投稿内容' })
    .fill('Thread continuation');
  await page.getByRole('dialog').getByRole('button', { name: 'ポストする' }).click();
  await root.locator('.post-title button.muted').click();
  await expect(page.getByRole('article').filter({ hasText: 'Thread continuation' })).toBeVisible();
});

test('follower based engagement can switch to hybrid and preset per post', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('表示名').fill('Audience');
  await page.getByLabel('ユーザーID').fill('audience_ui');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: 'エンゲージメントシミュレーション' }).click();
  await page
    .locator('.setting-row')
    .filter({ hasText: 'エンゲージメント方式' })
    .locator('select')
    .selectOption('followers');
  await expect(page.getByText('推定表示回数')).toBeVisible();
  const rates = page.locator('details').filter({ hasText: '詳細な反応率' });
  await rates.locator('summary').click();
  const reach = rates.locator('.setting-row').filter({ hasText: '表示回数 / フォロワー' });
  await reach.locator('input').first().fill('1');
  await reach.locator('input').nth(1).fill('2');
  await rates.getByRole('button', { name: '詳細設定を保存' }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('xmemo-ui') ?? '{}').state?.prefs?.audienceTuning
            ?.reachMin,
      ),
    )
    .toBe(1);
  await page.setViewportSize({ width: 320, height: 740 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole('button', { name: 'ホーム', exact: true }).click();
  await page.getByLabel('投稿内容').fill('Follower based post');
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  const post = page.getByRole('article').filter({ hasText: 'Follower based post' });
  await post.getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: '自動エンゲージメント設定' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('エンゲージメント方式')).toHaveValue('followers');
  await expect(dialog.getByText('基準となるフォロワー数')).toBeVisible();
  await dialog.getByLabel('エンゲージメント方式').selectOption('hybrid');
  await dialog.getByLabel('モード').selectOption('fast');
  await dialog.getByRole('button', { name: '保存' }).click();
  await post.getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: '自動エンゲージメント設定' }).click();
  await expect(dialog.getByLabel('エンゲージメント方式')).toHaveValue('hybrid');
  await expect(dialog.getByLabel('モード')).toHaveValue('fast');
  await dialog.getByLabel('エンゲージメント方式').selectOption('preset');
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await post.getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: '自動エンゲージメント設定' }).click();
  await expect(dialog.getByLabel('エンゲージメント方式')).toHaveValue('preset');
});
test('English display persists across reload', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('表示名').fill('English User');
  await page.getByLabel('ユーザーID').fill('english_user');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: 'アクセシビリティ、表示、言語' }).click();
  await page
    .locator('.setting-row')
    .filter({ hasText: '表示言語' })
    .locator('select')
    .selectOption('en');
  await expect(page.getByRole('button', { name: 'Home', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('button', { name: 'For you' })).toBeVisible();
  await expect(page.getByText('No posts yet')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Home', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});
test('system theme follows changes while the app is open', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await page.getByLabel('表示名').fill('Theme User');
  await page.getByLabel('ユーザーID').fill('theme_user');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: 'アクセシビリティ、表示、言語' }).click();
  await page
    .locator('.setting-row')
    .filter({ hasText: 'システムテーマと同期' })
    .getByRole('checkbox')
    .check();
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});
