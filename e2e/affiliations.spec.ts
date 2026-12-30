import { expect, test } from '@playwright/test';

test('affiliation badge follows its organization and exposes member management', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('表示名').fill('Organization');
  await page.getByLabel('ユーザーID').fill('organization');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await page.getByRole('button', { name: 'プロフィールを編集' }).click();
  const edit = page.getByRole('dialog', { name: 'プロフィールを編集' });
  await edit.getByRole('button', { name: 'ゴールド企業バッジ' }).click();
  await edit.locator('#profile-avatar').setInputFiles({
    name: 'organization.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await edit.getByRole('button', { name: '保存' }).click();
  await expect(edit).toHaveCount(0);

  await page.locator('.account-switch').click();
  await page.getByRole('button', { name: 'アカウントを追加' }).click();
  await page.getByLabel('表示名').fill('Member');
  await page.getByLabel('ユーザーID').fill('member');
  await page
    .getByRole('dialog', { name: 'アカウントを追加' })
    .getByRole('button', { name: '作成', exact: true })
    .click();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await page.getByRole('button', { name: 'プロフィールを編集' }).click();
  await edit.getByLabel('所属バッジ').fill('Organization');
  await edit.locator('.affiliation-options .menu-item').filter({ hasText: 'Organization' }).click();
  await edit.getByRole('button', { name: 'ブルーバッジ' }).click();
  await expect(edit.locator('.affiliation-preview .affiliation-badge')).toBeVisible();
  await edit.getByRole('button', { name: '保存' }).click();
  await expect(edit).toHaveCount(0);
  await expect(page.locator('.profile-name .affiliation-badge')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await expect(page.locator('.profile-name .affiliation-badge img')).toBeVisible();
  await expect(page.locator('.profile-name .badge')).toBeVisible();
  const originalBadgeImage = await page
    .locator('.profile-name .affiliation-badge img')
    .getAttribute('src');

  await page.getByRole('button', { name: 'ホーム', exact: true }).click();
  await page.getByLabel('投稿内容').fill('Affiliated post');
  await page.locator('.composer.inline').getByRole('button', { name: 'ポストする' }).click();
  const post = page.getByRole('article').filter({ hasText: 'Affiliated post' });
  await post.locator('.post-title .affiliation-badge').click();
  await expect(page.locator('.profile-name')).toContainText('Organization');
  await expect(page.locator('.account-switch')).toContainText('Member');
  await page.getByRole('button', { name: /所属メンバー/ }).click();
  const members = page.getByRole('dialog', { name: '所属メンバー' });
  await expect(members.locator('.affiliation-person').filter({ hasText: 'Member' })).toBeVisible();
  await members.locator('.affiliation-person').filter({ hasText: 'Member' }).click();
  await expect(page.locator('.profile-name')).toContainText('Member');

  await page.locator('.account-switch').click();
  await page.locator('.popover .menu-item').filter({ hasText: '@organization' }).click();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await page.getByRole('button', { name: /所属メンバー/ }).click();
  await members.getByRole('button', { name: '所属解除' }).click();
  await expect(members.getByText('所属メンバーはいません')).toBeVisible();
  await members.getByLabel('メンバーを追加').fill('Member');
  await members.locator('.affiliation-options .menu-item').filter({ hasText: 'Member' }).click();
  await expect(members.locator('.affiliation-person').filter({ hasText: 'Member' })).toBeVisible();
  await members.getByRole('button', { name: '閉じる' }).click();
  await page.getByRole('button', { name: 'プロフィールを編集' }).click();
  await edit.getByLabel('表示名').fill('Renamed Organization');
  await edit.getByLabel('ユーザーID').fill('renamed_org');
  const replacement = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 2;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#215caf';
    context.fillRect(0, 0, 2, 2);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await edit.locator('#profile-avatar').setInputFiles({
    name: 'new-organization.png',
    mimeType: 'image/png',
    buffer: Buffer.from(replacement, 'base64'),
  });
  await edit.getByRole('button', { name: '保存' }).click();
  await expect(edit).toHaveCount(0);
  await page.locator('.account-switch').click();
  await page.locator('.popover .menu-item').filter({ hasText: '@member' }).click();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await expect(page.locator('.profile-name .affiliation-badge')).toHaveAttribute(
    'title',
    /Renamed Organization/,
  );
  await expect
    .poll(() => page.locator('.profile-name .affiliation-badge img').getAttribute('src'))
    .not.toBe(originalBadgeImage);
  await page.locator('.profile-name .affiliation-badge').click();
  await expect(page.locator('.profile-info .muted').first()).toContainText('@renamed_org');
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();

  for (const theme of ['light', 'dim', 'black']) {
    await page.getByRole('button', { name: '設定', exact: true }).click();
    await page.getByRole('button', { name: 'アクセシビリティ、表示、言語' }).click();
    await page
      .locator('.setting-row')
      .filter({ hasText: 'テーマ' })
      .locator('select')
      .selectOption(theme);
    await page
      .getByRole('navigation', { name: 'メインナビゲーション' })
      .getByRole('button', { name: 'プロフィール', exact: true })
      .click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.profile-name .affiliation-badge')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await page.setViewportSize({ width: 1280, height: 720 });
  }
});

test('organization can show its own badge while members keep the shared image when it is off', async ({
  page,
}) => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==',
    'base64',
  );
  await page.goto('/');
  await page.getByLabel('表示名').fill('Team');
  await page.getByLabel('ユーザーID').fill('team');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await page.getByRole('button', { name: 'プロフィールを編集' }).click();
  const edit = page.getByRole('dialog', { name: 'プロフィールを編集' });
  await edit.locator('#profile-avatar').setInputFiles({
    name: 'avatar.png',
    mimeType: 'image/png',
    buffer: png,
  });
  await edit.getByLabel('自分の組織バッジを表示する').check();
  await expect(edit.locator('.affiliation-preview .affiliation-badge')).toBeVisible();
  await edit.getByRole('button', { name: '保存' }).click();
  await expect(page.locator('.profile-name .affiliation-badge img')).toBeVisible();

  await page.locator('.account-switch').click();
  await page.getByRole('button', { name: 'アカウントを追加' }).click();
  await page.getByLabel('表示名').fill('Member');
  await page.getByLabel('ユーザーID').fill('member');
  await page
    .getByRole('dialog', { name: 'アカウントを追加' })
    .getByRole('button', { name: '作成', exact: true })
    .click();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await page.getByRole('button', { name: 'プロフィールを編集' }).click();
  await edit.getByLabel('所属バッジ').fill('Team');
  await edit.locator('.affiliation-options .menu-item').filter({ hasText: 'Team' }).click();
  await edit.getByRole('button', { name: '保存' }).click();
  await expect(page.locator('.profile-name .affiliation-badge img')).toBeVisible();

  await page.locator('.account-switch').click();
  await page.locator('.popover .menu-item').filter({ hasText: '@team' }).click();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await page.getByRole('button', { name: 'プロフィールを編集' }).click();
  await edit.getByLabel('専用のバッジ画像をアップロードする').check();
  const dedicatedPng = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#1f62c1';
    context.fillRect(0, 0, 1, 1);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await edit.locator('#profile-organization-badge-image').setInputFiles({
    name: 'badge.png',
    mimeType: 'image/png',
    buffer: Buffer.from(dedicatedPng, 'base64'),
  });
  await expect(edit.locator('.organization-badge-image-preview img')).toBeVisible();
  await edit.getByRole('button', { name: '保存' }).click();
  await expect(page.locator('.profile-name .affiliation-badge img')).toBeVisible();
  await page.getByRole('button', { name: 'プロフィールを編集' }).click();
  await edit.getByLabel('自分の組織バッジを表示する').uncheck();
  await edit.getByRole('button', { name: '保存' }).click();
  await expect(page.locator('.profile-name .affiliation-badge')).toHaveCount(0);
  await page.locator('.account-switch').click();
  await page.locator('.popover .menu-item').filter({ hasText: '@member' }).click();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await expect(page.locator('.profile-name .affiliation-badge img')).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator('.profile-name .affiliation-badge img')
        .evaluate((image) => (image as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  const badgePixel = await page
    .locator('.profile-name .affiliation-badge img')
    .evaluate((image) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      canvas.getContext('2d')!.drawImage(image as HTMLImageElement, 0, 0);
      return Array.from(canvas.getContext('2d')!.getImageData(0, 0, 1, 1).data).slice(0, 3);
    });
  expect(badgePixel).toEqual([31, 98, 193]);
  await page.reload();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await expect(page.locator('.profile-name .affiliation-badge img')).toBeVisible();
});

test('later accounts can own a badge and multiple later accounts can join them', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('表示名').fill('First');
  await page.getByLabel('ユーザーID').fill('first');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  const addAccount = async (name: string, handle: string) => {
    await page.locator('.account-switch').click();
    await page.getByRole('button', { name: 'アカウントを追加' }).click();
    await page.getByLabel('表示名').fill(name);
    await page.getByLabel('ユーザーID').fill(handle);
    await page
      .getByRole('dialog', { name: 'アカウントを追加' })
      .getByRole('button', { name: '作成', exact: true })
      .click();
    await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  };
  await addAccount('Second Team', 'secondteam');
  await page.getByRole('button', { name: 'プロフィールを編集' }).click();
  const editor = page.getByRole('dialog', { name: 'プロフィールを編集' });
  await editor.getByLabel('所属バッジ').fill('First');
  await editor.locator('.affiliation-options .menu-item').filter({ hasText: 'First' }).click();
  await editor.getByLabel('自分の組織バッジを表示する').check();
  await editor.getByRole('button', { name: '保存' }).click();
  await expect(page.locator('.profile-name .affiliation-badge')).toHaveCount(2);
  await page.locator('.profile-name .affiliation-badge').first().click();
  await expect(page.locator('.profile-handle-line')).toContainText('@first');
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await expect(page.locator('.profile-name .affiliation-badge')).toHaveCount(2);
  for (const [name, handle] of [
    ['Third', 'third'],
    ['Fourth', 'fourth'],
  ]) {
    await addAccount(name, handle);
    await page.getByRole('button', { name: 'プロフィールを編集' }).click();
    await editor.getByLabel('所属バッジ').fill('Second Team');
    await editor
      .locator('.affiliation-options .menu-item')
      .filter({ hasText: 'Second Team' })
      .click();
    await editor.getByRole('button', { name: '保存' }).click();
    await expect(page.locator('.profile-name .affiliation-badge')).toHaveAttribute(
      'title',
      /Second Team/,
    );
  }
  await page.locator('.account-switch').click();
  await page.locator('.popover .menu-item').filter({ hasText: '@secondteam' }).click();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await expect(page.locator('.profile-name .affiliation-badge')).toHaveCount(2);
  await expect(page.getByRole('button', { name: /所属メンバー · 2/ })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.profile-name .affiliation-badge')).toHaveCount(2);
  await page.reload();
  await page.getByRole('button', { name: 'メニュー' }).click();
  await page
    .getByRole('dialog', { name: 'メニュー' })
    .getByRole('button', { name: 'プロフィール' })
    .click();
  await expect(page.locator('.profile-name .affiliation-badge')).toHaveCount(2);
});

test('explains a reverse affiliation and swaps it only after confirmation', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('表示名').fill('First');
  await page.getByLabel('ユーザーID').fill('first');
  await page.getByRole('button', { name: 'アカウントを作成' }).click();
  await page.locator('.account-switch').click();
  await page.getByRole('button', { name: 'アカウントを追加' }).click();
  await page.getByLabel('表示名').fill('Second');
  await page.getByLabel('ユーザーID').fill('second');
  await page
    .getByRole('dialog', { name: 'アカウントを追加' })
    .getByRole('button', { name: '作成', exact: true })
    .click();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await page.getByRole('button', { name: 'プロフィールを編集' }).click();
  const editor = page.getByRole('dialog', { name: 'プロフィールを編集' });
  await editor.getByLabel('所属バッジ').fill('First');
  await editor.locator('.affiliation-options .menu-item').filter({ hasText: 'First' }).click();
  await editor.getByRole('button', { name: '保存' }).click();
  await expect(page.locator('.profile-name .affiliation-badge')).toHaveAttribute('title', /First/);

  await page.locator('.account-switch').click();
  await page.locator('.popover .menu-item').filter({ hasText: '@first' }).click();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await page.getByRole('button', { name: 'プロフィールを編集' }).click();
  await editor.getByLabel('所属バッジ').fill('Second');
  await editor.locator('.affiliation-options .menu-item').filter({ hasText: 'Second' }).click();
  await expect(editor.locator('.affiliation-cycle')).toContainText('Second → First');
  await editor.getByRole('button', { name: '保存' }).click();
  await expect(editor.getByRole('alert')).toContainText('所属関係を確認');
  await expect(editor).toBeVisible();
  await editor.getByRole('checkbox', { name: /所属関係を入れ替える/ }).check();
  await editor.getByRole('button', { name: '保存' }).click();
  await expect(editor).toBeHidden();
  await expect(page.locator('.profile-name .affiliation-badge')).toHaveAttribute('title', /Second/);
  await page.reload();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await expect(page.locator('.profile-name .affiliation-badge')).toHaveAttribute('title', /Second/);
  await page.locator('.account-switch').click();
  await page.locator('.popover .menu-item').filter({ hasText: '@second' }).click();
  await page.getByRole('button', { name: 'プロフィール', exact: true }).click();
  await expect(page.locator('.profile-name .affiliation-badge')).toHaveCount(0);
});
