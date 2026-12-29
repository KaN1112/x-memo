import { test, expect } from '@playwright/test';

async function createFirst(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByLabel('表示名').fill('KaN');
  await page.getByLabel('ユーザーID').fill('kan_fv');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
}

test('mobile composer keeps entered text readable and submit label on one line', async ({
  page,
}) => {
  await createFirst(page);
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: 'アクセシビリティ、表示、言語' }).click();
  await page
    .locator('.setting-row')
    .filter({ hasText: 'テーマ' })
    .locator('select')
    .selectOption('black');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.fab').click();
  const dialog = page.getByRole('dialog', { name: 'ポストする' });
  const input = dialog.getByRole('textbox', { name: '投稿内容' });
  await input.fill('投稿の内容を確認できるようにします。'.repeat(8));
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    const metrics = await dialog.evaluate((element) => {
      const field = element.querySelector('textarea')!;
      const submit = element.querySelector('.composer-actions .primary')!;
      const fieldStyle = getComputedStyle(field);
      const button = submit.getBoundingClientRect();
      return {
        color: fieldStyle.color,
        fieldHeight: field.clientHeight,
        buttonHeight: button.height,
        buttonRight: button.right,
        buttonTextWidth: submit.scrollWidth,
        buttonWidth: submit.clientWidth,
        documentWidth: document.documentElement.scrollWidth,
      };
    });
    expect(metrics.color).toBe('rgb(231, 233, 234)');
    expect(metrics.fieldHeight).toBeGreaterThan(120);
    expect(metrics.buttonHeight).toBeLessThan(50);
    expect(metrics.buttonTextWidth).toBeLessThanOrEqual(metrics.buttonWidth);
    expect(metrics.buttonRight).toBeLessThanOrEqual(width);
    expect(metrics.documentWidth).toBeLessThanOrEqual(width);
    if (width === 390) await page.screenshot({ path: 'test-results/composer-black-390.png' });
  }
});

test('exact timeline counts align with the text and stay on one row', async ({ page }) => {
  await createFirst(page);
  await page.getByLabel('投稿内容').fill('Large local counts');
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  const article = page.getByRole('article').filter({ hasText: 'Large local counts' });
  await article.getByRole('button', { name: '投稿メニュー' }).click();
  await page.getByRole('button', { name: 'エンゲージメントを編集' }).click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('返信').fill('14500');
  await editor.getByLabel('リポスト').fill('103000');
  await editor.getByLabel('いいね').fill('12042000');
  await editor.getByLabel('表示回数').fill('150000000');
  await editor.getByRole('button', { name: '保存' }).click();
  for (const theme of ['light', 'dim', 'black']) {
    await page.setViewportSize({ width: 1440, height: 844 });
    await page.getByRole('button', { name: '設定', exact: true }).click();
    await page.getByRole('button', { name: 'アクセシビリティ、表示、言語' }).click();
    await page
      .locator('.setting-row')
      .filter({ hasText: 'テーマ' })
      .locator('select')
      .selectOption(theme);
    await page.getByRole('button', { name: 'ホーム', exact: true }).click();
    for (const width of [320, 375, 390, 393, 430, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 844 });
      const bounds = await article.locator('.post-actions').evaluate((bar) => {
        const counts = [...bar.querySelectorAll<HTMLElement>('.count')];
        const actionCenters = [...bar.querySelectorAll<HTMLButtonElement>('.action')].map(
          (button) => {
            const bounds = button.getBoundingClientRect();
            return bounds.top + bounds.height / 2;
          },
        );
        const rect = bar.getBoundingClientRect();
        return {
          left: rect.left,
          right: rect.right,
          barHeight: rect.height,
          documentWidth: document.documentElement.scrollWidth,
          labels: counts.map((count) => count.textContent),
          textLeft: bar.closest('.post-body')!.querySelector('.post-text')!.getBoundingClientRect()
            .left,
          countHeights: counts.map((count) => count.getBoundingClientRect().height),
          actionCenters,
        };
      });
      expect(bounds.labels).toEqual(['14,500', '103,000', '12,042,000']);
      expect(bounds.left).toBe(bounds.textLeft);
      await expect(article.getByRole('button', { name: '表示回数' })).toHaveCount(0);
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(width);
      expect(bounds.documentWidth).toBeLessThanOrEqual(width);
      expect(Math.max(...bounds.countHeights)).toBeLessThan(bounds.barHeight);
      expect(Math.max(...bounds.actionCenters) - Math.min(...bounds.actionCenters)).toBeLessThan(1);
      if (theme === 'black' && width === 320)
        await page.screenshot({ path: 'test-results/engagement-black-320.png' });
    }
  }
  await article.locator('.post-text').click();
  const detail = await page.locator('.post-detail .detail-date').textContent();
  const exactViews = Number(detail?.match(/([\d,]+) 表示回数/)?.[1].replaceAll(',', ''));
  expect(exactViews).toBeGreaterThanOrEqual(150_000_000);
});

test('drawer, settings, profile editor and responsive themes', async ({ page }) => {
  await createFirst(page);
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: 'アクセシビリティ、表示、言語' }).click();
  const themeSelect = page.locator('.setting-row').filter({ hasText: 'テーマ' }).locator('select');
  for (const [theme, expected] of [
    ['light', 'rgb(255, 255, 255)'],
    ['dim', 'rgb(21, 32, 43)'],
    ['black', 'rgb(0, 0, 0)'],
  ] as const) {
    await themeSelect.selectOption(theme);
    await expect(page.locator('body')).toHaveCSS('background-color', expected);
    const colors = await themeSelect.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.backgroundColor, style.color];
    });
    expect(colors[0]).not.toBe(colors[1]);
    for (const width of [320, 375, 390, 393, 430, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      if (width === 390) await page.screenshot({ path: `test-results/settings-${theme}-390.png` });
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '戻る' }).click();
  await page.getByRole('button', { name: 'メニュー' }).click();
  const drawer = page.getByRole('dialog', { name: 'メニュー' });
  for (const label of [
    'ホーム',
    '検索',
    '通知',
    'メッセージ',
    'ブックマーク',
    'リスト',
    'プロフィール',
    '設定とプライバシー',
  ]) {
    await expect(drawer.getByRole('button', { name: label, exact: true })).toBeVisible();
  }
  await page.screenshot({ path: 'test-results/drawer-black-390.png', animations: 'disabled' });
  await drawer.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await page.getByRole('button', { name: 'プロフィールを編集' }).click();
  const dialog = page.getByRole('dialog', { name: 'プロフィールを編集' });
  await page.screenshot({ path: 'test-results/profile-edit-top-black-390.png' });
  await dialog.getByLabel('表示用ポスト数').fill('13');
  await dialog.getByLabel('フォロワー数の手動値').fill('95425');
  await dialog.getByRole('button', { name: 'ブルーバッジ' }).click();
  await dialog.getByLabel('アイコン形状').selectOption('square');
  await dialog.getByLabel('誕生日').fill('2007-11-12');
  await dialog.getByLabel('登録日').fill('2024-05-06T00:00');
  const banner = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1500;
    canvas.height = 500;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#234166';
    ctx.fillRect(0, 0, 1500, 500);
    ctx.fillStyle = '#ffdc42';
    ctx.fillRect(0, 0, 100, 500);
    ctx.fillRect(1400, 0, 100, 500);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await dialog.locator('#profile-header').setInputFiles({
    name: 'banner.png',
    mimeType: 'image/png',
    buffer: Buffer.from(banner, 'base64'),
  });
  const avatar = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==',
    'base64',
  );
  await dialog
    .locator('#profile-avatar')
    .setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: avatar });
  expect(await dialog.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/profile-edit-black-390.png' });
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(page.locator('.profile-follow-counts')).toContainText('95,425');
  await expect(page.locator('.header-subtitle')).toContainText('13');
  const ratio = await page
    .locator('.profile-header')
    .evaluate((element) => element.clientWidth / element.clientHeight);
  expect(ratio).toBeGreaterThan(2.9);
  expect(ratio).toBeLessThan(3.1);
  await expect(page.locator('.profile-header img')).toBeVisible();
  await page.getByRole('button', { name: 'ヘッダー画像を拡大' }).click();
  await expect(page.getByRole('dialog', { name: '画像を拡大表示' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.profile-avatar-wrap .avatar').click();
  await expect(page.getByRole('dialog', { name: '画像を拡大表示' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.screenshot({ path: 'test-results/profile-black-390.png' });
});

test('post detail, direct URL and multiple image viewer', async ({ page }) => {
  await createFirst(page);
  await page.getByLabel('投稿内容').fill('Two images in a post');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==',
    'base64',
  );
  await page.locator('.composer.inline input[type=file]').setInputFiles([
    { name: 'one.png', mimeType: 'image/png', buffer: png },
    { name: 'two.png', mimeType: 'image/png', buffer: png },
  ]);
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  const post = page.getByRole('article').filter({ hasText: 'Two images in a post' });
  await post.getByRole('button', { name: /画像を拡大: one.png/ }).click();
  const viewer = page.getByRole('dialog', { name: '画像を拡大表示' });
  await expect(viewer).toContainText('1 / 2');
  await viewer.getByRole('button', { name: '次の画像' }).click();
  await expect(viewer).toContainText('2 / 2');
  await page.keyboard.press('ArrowLeft');
  await expect(viewer).toContainText('1 / 2');
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await post.locator('.post-text').click();
  await expect(page.locator('.post-detail .detail-text')).toContainText('Two images in a post');
  await expect(page).toHaveURL(/\?post=/);
  await page.reload();
  await expect(page.locator('.post-detail .detail-text')).toContainText('Two images in a post');
  await page.screenshot({ path: 'test-results/post-detail-desktop.png' });
});

test('fast simulation grows in single steps and survives navigation', async ({ page, context }) => {
  await createFirst(page);
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByRole('button', { name: 'エンゲージメントシミュレーション' }).click();
  await page
    .locator('.setting-row')
    .filter({ hasText: '新規投稿の初期モード' })
    .locator('select')
    .selectOption('fast');
  await page.getByRole('button', { name: 'ホーム', exact: true }).click();
  await page.getByLabel('投稿内容').fill('Fast simulation');
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  await page
    .getByRole('article')
    .filter({ hasText: 'Fast simulation' })
    .locator('.post-text')
    .click();
  const views = page.locator('.detail-date strong');
  await expect(views).toHaveText('0');
  const secondTab = await context.newPage();
  await secondTab.goto(page.url());
  for (const value of ['1', '2', '3', '4'])
    await expect(views).toHaveText(value, { timeout: 25000 });
  await page.reload();
  await expect
    .poll(async () =>
      Number((await page.locator('.detail-date strong').textContent())?.replaceAll(',', '')),
    )
    .toBeGreaterThanOrEqual(4);
  await secondTab.close();
});
