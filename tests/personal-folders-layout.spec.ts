import { expect, test } from '@playwright/test';

async function bootstrapWorkspace(page: import('@playwright/test').Page) {
  await page.goto('/personal.html');
  const createBtn = page.getByRole('button', { name: /çalışma alanı oluştur/i });
  await expect(createBtn).toBeVisible({ timeout: 15_000 });
  await createBtn.click();
  await expect(page.locator('.personal-nav')).toBeVisible({ timeout: 15_000 });
}

test.describe('Ivory Personal UI layout, toolbar, sidebar & folder overhaul', () => {
  test('empty-state icons centered, toolbar never overlaps, sidebar groups & heading counts clean', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', err => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 800 });
    await bootstrapWorkspace(page);

    // 1. Verify 3 logical sidebar groups & order
    const groupLabels = await page.locator('.personal-nav-group-label').allTextContents();
    expect(groupLabels).toEqual(['Genel', 'Çalışma Alanı', 'Takip & Planlama']);

    const navLabels = await page.locator('.personal-nav nav button > span').allTextContents();
    expect(navLabels).toEqual([
      'Başlangıç',
      'Profil',
      'Çöp kutusu',
      'Notlar',
      'Defterler',
      'Tuvaller',
      "PDF'ler",
      'Bağlantılar',
      'Görevler',
      'Ödemeler',
    ]);

    // 2. Verify NO count badges on Notlar, Defterler, Tuvaller, PDF'ler, Çöp kutusu
    for (const label of ['Notlar', 'Defterler', 'Tuvaller', "PDF'ler", 'Çöp kutusu']) {
      const btn = page.getByRole('button', { name: label, exact: true });
      await expect(btn.locator('small')).toHaveCount(0);
    }

    // 3. Check Notlar empty state icon horizontal center == h2 horizontal center
    await page.getByRole('button', { name: 'Notlar', exact: true }).click();
    await expect(page.locator('.personal-list h1 .personal-heading-count')).toContainText('0 not');
    const noteEmptyBox = await page.locator('.personal-empty').evaluate(el => {
      const svg = el.querySelector('svg');
      const h2 = el.querySelector('h2');
      if (!svg || !h2) return null;
      const sr = svg.getBoundingClientRect();
      const hr = h2.getBoundingClientRect();
      return {
        svgCenter: sr.left + sr.width / 2,
        h2Center: hr.left + hr.width / 2,
      };
    });
    expect(noteEmptyBox).not.toBeNull();
    expect(Math.abs(noteEmptyBox!.svgCenter - noteEmptyBox!.h2Center)).toBeLessThanOrEqual(2);

    // 4. Check Tuvaller empty state icon centered & subtle heading count
    await page.getByRole('button', { name: 'Tuvaller', exact: true }).click();
    await expect(page.locator('.personal-list h1 .personal-heading-count')).toContainText('0 tuval');
    const canvasEmptyBox = await page.locator('.personal-empty').evaluate(el => {
      const svg = el.querySelector('svg');
      const h2 = el.querySelector('h2');
      if (!svg || !h2) return null;
      const sr = svg.getBoundingClientRect();
      const hr = h2.getBoundingClientRect();
      return {
        svgCenter: sr.left + sr.width / 2,
        h2Center: hr.left + hr.width / 2,
      };
    });
    expect(canvasEmptyBox).not.toBeNull();
    expect(Math.abs(canvasEmptyBox!.svgCenter - canvasEmptyBox!.h2Center)).toBeLessThanOrEqual(2);

    // 5. Check Defterler, PDF'ler, Çöp kutusu subtle counts
    await page.getByRole('button', { name: 'Defterler', exact: true }).click();
    await expect(page.locator('.notebook-library h1 .personal-heading-count')).toContainText('0 defter');

    await page.getByRole('button', { name: "PDF'ler", exact: true }).click();
    await expect(page.locator('.pdf-library h1 .personal-heading-count')).toContainText('0 PDF');

    await page.getByRole('button', { name: 'Çöp kutusu', exact: true }).click();
    await expect(page.locator('.personal-trash h1 .personal-heading-count')).toContainText('0 öğe');

    // 6. Create a note and verify toolbar items NEVER overlap across widths
    await page.getByRole('button', { name: 'Notlar', exact: true }).click();
    await page.getByRole('button', { name: 'Yeni not oluştur' }).click();
    await expect(page.locator('.studio-document-toolbar')).toBeVisible({ timeout: 10_000 });

    const checkNoToolbarOverlap = async (viewport: { width: number; height: number }) => {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(150);
      const overlaps = await page.locator('.studio-document-toolbar').evaluate(toolbar => {
        const items = Array.from(
          toolbar.querySelectorAll<HTMLElement>(
            '.studio-editor-mode-trigger, .studio-editor-font-trigger, .studio-editor-fontsize-group, .studio-editor-block-trigger, .studio-editor-format-btn, .studio-editor-action-btn',
          ),
        ).filter(el => {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });

        const found: string[] = [];
        for (let i = 0; i < items.length; i++) {
          for (let j = i + 1; j < items.length; j++) {
            const a = items[i].getBoundingClientRect();
            const b = items[j].getBoundingClientRect();
            const vOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            const hOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            if (vOverlap > 4 && hOverlap > 2) {
              found.push(
                `${items[i].getAttribute('aria-label') || items[i].className} overlaps ${items[j].getAttribute('aria-label') || items[j].className} (${Math.round(hOverlap)}px)`,
              );
            }
          }
        }
        return found;
      });
      expect(overlaps, `Toolbar overlap at ${viewport.width}x${viewport.height}`).toEqual([]);
    };

    for (const vp of [
      { width: 1280, height: 800 },
      { width: 1024, height: 768 },
      { width: 820, height: 768 },
      { width: 480, height: 844 },
    ]) {
      await checkNoToolbarOverlap(vp);
    }

    // Also test with Inspector open on desktop (narrow editor pane with wide window!)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: 'Not özetini aç' }).click();
    await page.waitForTimeout(200);
    await checkNoToolbarOverlap({ width: 1280, height: 800 });

    expect(errors).toEqual([]);
  });

  test('colored folder CRUD, folder picker on creation, unified FolderView & item move menu', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', err => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 800 });
    await bootstrapWorkspace(page);

    // 1. Create a colored folder
    await page.getByRole('button', { name: 'Klasör oluştur' }).click();
    const createFolderDialog = page.getByRole('dialog', { name: 'Yeni klasör' });
    await createFolderDialog.getByLabel('Klasör adı').fill('Üniversite');
    await createFolderDialog.getByRole('button', { name: 'Kül Mavisi' }).click();
    await createFolderDialog.getByRole('button', { name: 'Oluştur' }).click();
    await expect(createFolderDialog).toBeHidden();

    const folderRow = page.locator('.personal-folder-row', { hasText: 'Üniversite' });
    await expect(folderRow).toBeVisible();

    // 2. Creating a note outside a folder prompts for folder destination
    await page.getByRole('button', { name: 'Notlar', exact: true }).click();
    await page.getByRole('button', { name: 'Yeni not', exact: true }).click();
    const pickDialog = page.getByRole('dialog', { name: 'Yeni not' });
    await expect(pickDialog).toBeVisible();
    await pickDialog.getByLabel(/Başlık/).fill('Matematik 101');
    await pickDialog.getByRole('combobox', { name: 'Kaydedilecek klasör' }).click();
    await page.getByRole('option', { name: 'Üniversite' }).click();
    await pickDialog.getByRole('button', { name: 'Not oluştur' }).click();
    await expect(page.locator('#note-title-textarea')).toHaveValue('Matematik 101', { timeout: 10_000 });

    // 3. Open unified FolderView and verify note appears there
    await folderRow.locator('.personal-folder-select-btn').click();
    await expect(page.locator('.personal-folder-view h1')).toContainText('Üniversite');
    await expect(page.locator('.personal-folder-view .personal-folder-view-meta')).toContainText('1 ÇALIŞMA');
    await expect(page.locator('.personal-folder-card', { hasText: 'Matematik 101' })).toBeVisible();

    // 4. Create a second colored folder & move item via ⋯ menu
    await page.getByRole('button', { name: 'Klasör oluştur' }).click();
    await page.getByRole('dialog', { name: 'Yeni klasör' }).getByLabel('Klasör adı').fill('Projeler');
    await page.getByRole('dialog', { name: 'Yeni klasör' }).getByRole('button', { name: 'Adaçayı' }).click();
    await page.getByRole('dialog', { name: 'Yeni klasör' }).getByRole('button', { name: 'Oluştur' }).click();

    await page.locator('.personal-folder-card', { hasText: 'Matematik 101' }).getByRole('button', { name: /işlemleri/i }).click();
    await page.getByRole('menuitem', { name: 'Klasöre taşı' }).click();
    await page.getByRole('menuitemradio', { name: 'Projeler' }).click();

    // Item moved out of Üniversite into Projeler
    await expect(page.locator('.personal-folder-view .personal-folder-view-meta')).toContainText('0 ÇALIŞMA');
    await page.locator('.personal-folder-row', { hasText: 'Projeler' }).locator('.personal-folder-select-btn').click();
    await expect(page.locator('.personal-folder-card', { hasText: 'Matematik 101' })).toBeVisible();

    // 5. Delete Projeler folder -> verify item survives safely as Klasörsüz in Notlar
    await page.locator('.personal-folder-view').getByRole('button', { name: 'Klasörü sil' }).click();
    await page.getByRole('dialog', { name: 'Klasörü sil' }).getByRole('button', { name: 'Klasörü sil' }).click();
    await expect(page.locator('.personal-folder-row', { hasText: 'Projeler' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Notlar', exact: true }).click();
    await expect(page.locator('.personal-list-row', { hasText: 'Matematik 101' })).toBeVisible();

    expect(errors).toEqual([]);
  });
});
