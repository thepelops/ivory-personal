import { expect, test } from '@playwright/test';

async function bootstrapWorkspace(page: import('@playwright/test').Page) {
  await page.goto('/personal.html');
  const createBtn = page.getByRole('button', { name: /çalışma alanı oluştur/i });
  await expect(createBtn).toBeVisible({ timeout: 15_000 });
  await createBtn.click();
  await expect(page.locator('.personal-nav')).toBeVisible({ timeout: 15_000 });
}

test.describe('Ivory Personal final polish verification', () => {
  test('zero idle AudioContext, transparent SVG logo, persistent topbar, full-width notes toolbar, no notebook button', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', err => errors.push(err.message));

    await page.addInitScript(() => {
      let count = 0;
      (window as unknown as { __audioCtxCount: number }).__audioCtxCount = 0;
      const OrigAC = window.AudioContext;
      if (OrigAC) {
        const PatchedAC = new Proxy(OrigAC, {
          construct(target, args, newTarget) {
            count++;
            (window as unknown as { __audioCtxCount: number }).__audioCtxCount = count;
            return Reflect.construct(target, args, newTarget);
          },
        });
        window.AudioContext = PatchedAC;
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await bootstrapWorkspace(page);

    // 1. Transparent SVG brand mark in topbar (no opaque white box PNG)
    const brandImgCount = await page.locator('.personal-topbar .personal-brand img').count();
    const brandSvgCount = await page.locator('.personal-topbar .personal-brand svg').count();
    expect(brandImgCount).toBe(0);
    expect(brandSvgCount).toBe(1);

    // 2. Navigate across views — topbar always visible & zero AudioContext created
    await page.getByRole('button', { name: 'Notlar', exact: true }).click();
    await expect(page.locator('.personal-topbar')).toBeVisible();
    await page.getByRole('button', { name: 'Yeni not oluştur' }).click();
    await expect(page.locator('.studio-document-toolbar')).toBeVisible({ timeout: 10_000 });

    // 3. Full-width docked Notes toolbar even with fullWidthEditor OFF (default)
    const toolbarWidth = await page.locator('.studio-document-toolbar').evaluate(el => el.getBoundingClientRect().width);
    expect(toolbarWidth).toBeGreaterThan(900);

    // Visible Font kicker & desktop size stepper
    await expect(page.locator('.studio-editor-control-kicker')).toBeVisible();
    await expect(page.locator('.studio-editor-fontsize-group')).toBeVisible();

    // Confusing "Defter oluştur / Defteri aç" button must be gone from NoteEditor toolbar
    await expect(page.getByRole('button', { name: /nota defter ekle|notun defterini aç/i })).toHaveCount(0);

    // 4. Open a Notebook — persistent topbar MUST remain visible with drag region
    await page.getByRole('button', { name: 'Defterler', exact: true }).click();
    await page.getByRole('button', { name: /Yeni defter|Defter oluştur/i }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /Defteri oluştur/i }).click();
    await expect(page.locator('.notebook-reader')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.personal-topbar')).toBeVisible();
    await expect(page.locator('.personal-topbar .personal-topbar-back-btn')).toBeVisible();

    // 5. Open a Canvas — persistent topbar MUST remain visible with editable title & drag region
    await page.getByRole('button', { name: 'Defterlere dön' }).click();
    await page.getByRole('button', { name: 'Tuvaller', exact: true }).click();
    await page.getByRole('button', { name: 'Yeni tuval oluştur' }).click();
    await expect(page.locator('.personal-topbar')).toBeVisible();
    await expect(page.locator('.personal-topbar .personal-topbar-title-input')).toBeVisible();
    await expect(page.locator('.personal-topbar')).toHaveAttribute('data-ivory-titlebar', 'true');

    // Confirm ZERO AudioContext ever created while idle across Home, Notes, Notebook, Canvas!
    const audioCtxCount = await page.evaluate(() => (window as unknown as { __audioCtxCount: number }).__audioCtxCount);
    expect(audioCtxCount).toBe(0);

    expect(errors).toEqual([]);
  });

  test('cross-entity linking (Not ↔ Defter) and Bağlantılar graph + redesigned Settings modal PC & mobile', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', err => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 800 });
    await bootstrapWorkspace(page);

    // 1. Create a Note
    await page.getByRole('button', { name: 'Notlar', exact: true }).click();
    await page.getByRole('button', { name: 'Yeni not oluştur' }).click();
    await page.locator('#note-title-textarea').fill('Fizik Notu');
    await page.waitForTimeout(300);

    // 2. Create a Notebook
    await page.getByRole('button', { name: 'Defterler', exact: true }).click();
    await page.getByRole('button', { name: /Yeni defter|Defter oluştur/i }).first().click();
    const nbModal = page.getByRole('dialog');
    await nbModal.locator('input[type="text"], input:not([type])').first().fill('Fizik Defteri');
    await nbModal.getByRole('button', { name: /Defteri oluştur/i }).click();
    await expect(page.locator('.notebook-reader')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Defterlere dön' }).click();

    // 3. Open Bağlantılar view & connect Note ↔ Notebook via + Bağlantı kur button
    await page.getByRole('button', { name: 'Bağlantılar', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Bağlantı kur' })).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Bağlantı kur' }).click();
    const pairDialog = page.getByRole('dialog', { name: 'Bağlantı kur' });
    await expect(pairDialog).toBeVisible();
    await pairDialog.getByRole('button', { name: /Bağlantıyı oluştur/i }).click();
    await expect(pairDialog).toBeHidden();

    // Verify graph stats show at least 2 nodes and 1 link!
    await expect(page.locator('.studio-graph')).toContainText(/2 düğüm/i, { timeout: 10_000 });
    await expect(page.locator('.studio-graph')).toContainText(/1 bağlantı/i);

    // 4. Redesigned Settings Modal — Desktop 2-column & all 5 categories
    await page.getByRole('button', { name: 'Ayarlar', exact: true }).click();
    const settingsDialog = page.getByRole('dialog', { name: 'Ayarlar' });
    await expect(settingsDialog).toBeVisible();
    for (const tabName of [
      'Genel & Pencere',
      'Editör & Görünüm',
      'Tuval & Kalem',
      'Depolama & Eşitleme',
      'Ödemeler & Kurlar',
    ]) {
      await settingsDialog.getByRole('tab', { name: tabName }).click();
      await expect(settingsDialog.locator('.personal-settings-pane-head h3')).toContainText(tabName);
    }
    await expect(settingsDialog.getByTestId('settings-import-assistant-btn')).toBeVisible();

    // Check mobile 390px overflow inside Settings modal
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const hasOverflow = await settingsDialog.locator('.personal-settings-pane').evaluate(el => el.scrollWidth > el.clientWidth + 2);
    expect(hasOverflow).toBe(false);

    expect(errors).toEqual([]);
  });
});
