import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SCREENSHOT_DIR =
  process.env.MOBILE_SIM_OUT || path.join(os.tmpdir(), 'ivory-personal-mobile-sim');

interface DeviceProfile {
  name: string;
  slug: string;
  width: number;
  height: number;
  safeTop: number;
  safeBottom: number;
  capture: boolean;
}

const DEVICES: DeviceProfile[] = [
  { name: 'Compact Android 360x800', slug: '360x800', width: 360, height: 800, safeTop: 32, safeBottom: 12, capture: true },
  { name: 'Xiaomi 15T / Pixel 412x915', slug: '412x915', width: 412, height: 915, safeTop: 38, safeBottom: 18, capture: true },
  { name: 'Large Phone 430x932', slug: '430x932', width: 430, height: 932, safeTop: 40, safeBottom: 16, capture: false },
];

async function initWorkspace(page: Page, device: DeviceProfile) {
  await page.addInitScript(({ safeTop, safeBottom }) => {
    const apply = () => {
      document.documentElement.style.setProperty('--android-safe-top', `${safeTop}px`);
      document.documentElement.style.setProperty('--android-safe-bottom', `${safeBottom}px`);
      document.documentElement.style.setProperty('--android-safe-left', '0px');
      document.documentElement.style.setProperty('--android-safe-right', '0px');
    };
    if (document.documentElement) apply();
    document.addEventListener('DOMContentLoaded', apply);
  }, { safeTop: device.safeTop, safeBottom: device.safeBottom });

  await page.goto('/personal.html');
  await page.getByRole('button', { name: 'Cihazda çalışma alanı oluştur' }).click();
  await expect(page.locator('.personal-home')).toBeVisible();
}

async function openDrawer(page: Page) {
  await page.getByRole('button', { name: 'Gezinmeyi aç' }).first().click();
  await expect(page.locator('.personal-nav.is-open')).toBeVisible();
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const result = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(result.scrollWidth, `${contextLabel} horizontal overflow`).toBeLessThanOrEqual(result.innerWidth + 1);
}

async function assertTopbarNoCollision(page: Page, contextLabel: string) {
  const report = await page.evaluate(() => {
    const left = document.querySelector('.personal-top-left');
    const right = document.querySelector('.personal-top-right');
    if (!left || !right) return { ok: true, reason: 'missing' };
    const lr = left.getBoundingClientRect();
    const rr = right.getBoundingClientRect();
    const overlap = lr.right > rr.left + 1;
    const header = document.querySelector('.personal-topbar');
    const hr = header?.getBoundingClientRect();
    const clippedRight = hr ? rr.right > hr.right + 2 : false;
    return { ok: !overlap && !clippedRight, leftRight: lr.right, rightLeft: rr.left, rightRight: rr.right, headerRight: hr?.right ?? 0 };
  });
  expect(report.ok, `${contextLabel} topbar collision: ${JSON.stringify(report)}`).toBe(true);
}

async function maybeShot(page: Page, device: DeviceProfile, file: string) {
  if (!device.capture) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${device.slug}-${file}.png`) });
}

test.describe('Mobile & Android Responsive Layout Simulation', () => {
  for (const device of DEVICES) {
    test.describe(device.name, () => {
      test.use({
        viewport: { width: device.width, height: device.height },
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true,
      });

      test('renders all screens cleanly with zero collisions or clipped modals', async ({ page }) => {
        await initWorkspace(page, device);

        // 1. Home
        await assertNoHorizontalOverflow(page, 'home');
        await assertTopbarNoCollision(page, 'home');
        await maybeShot(page, device, '01-home');

        // 2. Settings opened from sidebar drawer (verifies drawer closes + full-screen sheet)
        await openDrawer(page);
        await page.locator('.personal-nav').getByRole('button', { name: 'Ayarlar', exact: true }).click();
        const settingsDialog = page.getByRole('dialog', { name: 'Ayarlar' });
        await expect(settingsDialog).toBeVisible();
        await expect(page.locator('.personal-nav.is-open')).toHaveCount(0);
        await page.waitForTimeout(260);
        const settingsBox = await settingsDialog.boundingBox();
        expect(settingsBox, 'settings dialog box').not.toBeNull();
        expect(settingsBox!.y, 'settings starts at top').toBeLessThanOrEqual(2);
        expect(settingsBox!.height, 'settings covers full viewport height').toBeGreaterThanOrEqual(device.height - 2);
        expect(settingsBox!.width, 'settings covers full viewport width').toBeGreaterThanOrEqual(device.width - 2);
        await assertNoHorizontalOverflow(page, 'settings');
        await maybeShot(page, device, '02-settings');
        await page.getByRole('button', { name: 'Pencereyi kapat' }).click();
        await expect(settingsDialog).toBeHidden();

        // 3. Command Palette above topbar
        await page.locator('.personal-global-search').click();
        const palette = page.getByRole('dialog', { name: 'Çalışmalarda ara' });
        await expect(palette).toBeVisible();
        await page.waitForTimeout(260);
        const zInfo = await page.evaluate(() => {
          const bd = document.querySelector('.studio-palette-backdrop');
          const tb = document.querySelector('.personal-topbar');
          return {
            paletteZ: bd ? parseInt(getComputedStyle(bd).zIndex || '0', 10) : 0,
            topbarZ: tb ? parseInt(getComputedStyle(tb).zIndex || '0', 10) : 0,
          };
        });
        expect(zInfo.paletteZ, 'palette sits above topbar').toBeGreaterThan(zInfo.topbarZ);
        await maybeShot(page, device, '03-command-palette');
        await page.keyboard.press('Escape');
        await expect(palette).toBeHidden();

        // 4. Note Editor (T-07: <= 52px single-row toolbar, clean left back-only topbar, full-screen NoteInspector via ⋯ menu)
        await page.locator('.personal-quick-create').getByRole('button', { name: /Yeni Not/i }).click();
        await expect(page.locator('.studio-document-toolbar')).toBeVisible();
        await expect(page.locator('.personal-topbar .personal-mobile-nav')).toBeHidden();
        const toolbarBox = await page.locator('.studio-document-toolbar').boundingBox();
        expect(toolbarBox, 'editor toolbar box').not.toBeNull();
        expect(toolbarBox!.height, `T-07: editor toolbar should stay single row <= 52px (got ${toolbarBox!.height}px)`).toBeLessThanOrEqual(52);
        await assertNoHorizontalOverflow(page, 'note-editor');
        await assertTopbarNoCollision(page, 'note-editor');
        await maybeShot(page, device, '04-note-editor');

        // 4b. T-07: NoteInspector ("Not Özeti") opened via toolbar ⋯ overflow menu above topbar
        await page.locator('.studio-document-toolbar').getByRole('button', { name: 'Diğer not işlemleri' }).click();
        const editorOverflow = page.getByRole('menu', { name: 'Diğer not işlemleri' });
        await expect(editorOverflow).toBeVisible();
        await editorOverflow.getByRole('menuitem', { name: /Not Özeti/i }).click();
        const inspector = page.getByRole('dialog', { name: 'Not özeti' });
        await expect(inspector).toBeVisible();
        await page.waitForTimeout(250);
        const inspBox = await inspector.boundingBox();
        expect(inspBox, 'inspector box').not.toBeNull();
        expect(inspBox!.y, 'inspector starts at very top').toBeLessThanOrEqual(2);
        expect(inspBox!.width, 'inspector is full-width on phone').toBeGreaterThanOrEqual(device.width - 2);
        const inspZ = await page.evaluate(() => {
          const el = document.querySelector('.studio-inspector');
          const tb = document.querySelector('.personal-topbar');
          return {
            inspZ: el ? parseInt(getComputedStyle(el).zIndex || '0', 10) : 0,
            topbarZ: tb ? parseInt(getComputedStyle(tb).zIndex || '0', 10) : 0,
          };
        });
        expect(inspZ.inspZ, 'inspector sits above topbar').toBeGreaterThan(inspZ.topbarZ);
        await inspector.locator('summary').filter({ hasText: 'Sürüm Geçmişi' }).click();
        const snapBtn = inspector.getByRole('button', { name: /Anlık Kopya Al/i });
        const snapBox = await snapBtn.boundingBox();
        expect(snapBox!.height, 'Anlık Kopya Al stays single-line').toBeLessThanOrEqual(48);
        await expect(inspector.getByRole('button', { name: 'Not özetini kapat' })).toBeVisible();
        await maybeShot(page, device, '04b-note-inspector');
        await inspector.getByRole('button', { name: 'Not özetini kapat' }).click();
        await expect(inspector).toBeHidden();

        // 4c. Mobile ⋯ overflow menu exposes secondary tools
        await page.locator('.personal-topbar .personal-mobile-more-btn').click();
        const moreMenu = page.getByRole('menu', { name: 'Diğer araçlar' });
        await expect(moreMenu).toBeVisible();
        await expect(moreMenu.getByRole('menuitem', { name: 'Kaydet', exact: true })).toBeVisible();
        await expect(moreMenu.getByRole('menuitem', { name: 'Yerel Wi-Fi eşitleme' })).toBeVisible();
        await expect(moreMenu.getByRole('menuitem', { name: 'Ayarlar' })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(moreMenu).toBeHidden();

        // Return to list via back button (since ≡ is hidden in detail mode)
        await page.getByRole('button', { name: 'Listeye dön' }).click();

        // 5. Canvas (verifies no header collision, back-only left, FAB docked near edge)
        await openDrawer(page);
        await page.locator('.personal-nav').getByRole('button', { name: 'Tuvaller', exact: true }).click();
        await page.locator('.personal-list header button').click();
        await page.getByRole('dialog', { name: 'Yeni tuval' }).getByRole('button', { name: 'Tuval oluştur', exact: true }).click();
        await expect(page.locator('.personal-topbar-title-input')).toBeVisible();
        await expect(page.locator('.personal-topbar .personal-mobile-nav')).toBeHidden();
        await page.waitForTimeout(250);
        await assertNoHorizontalOverflow(page, 'canvas');
        await assertTopbarNoCollision(page, 'canvas');
        await maybeShot(page, device, '05-canvas');

        // Return to canvases list
        await page.getByRole('button', { name: 'Tuvallere dön' }).click();

        // 6. Notebook
        await openDrawer(page);
        await page.locator('.personal-nav').getByRole('button', { name: 'Defterler', exact: true }).click();
        await page.getByRole('button', { name: /İlk Defter|Yeni Defter/i }).first().click();
        const createBookDialog = page.getByRole('dialog');
        if (await createBookDialog.isVisible().catch(() => false)) {
          const submitBtn = createBookDialog.getByRole('button', { name: /Oluştur|Kaydet/i }).last();
          if (await submitBtn.isVisible().catch(() => false)) {
            await submitBtn.click();
          }
        }
        await expect(page.locator('.personal-topbar-ctx-title')).toBeVisible();
        await expect(page.locator('.personal-topbar .personal-mobile-nav')).toBeHidden();
        await expect(page.getByText('Çalışma açılıyor')).toBeHidden({ timeout: 10000 });
        await page.waitForTimeout(350);
        await assertNoHorizontalOverflow(page, 'notebook');
        await assertTopbarNoCollision(page, 'notebook');
        await maybeShot(page, device, '06-notebook');

        // Return to notebooks list
        await page.getByRole('button', { name: 'Defterlere dön' }).click();

        // 7. Mind Network ("Bağlantılar")
        await openDrawer(page);
        await page.locator('.personal-nav').getByRole('button', { name: 'Bağlantılar', exact: true }).click();
        await expect(page.locator('canvas').first()).toBeVisible({ timeout: 10000 });
        await page.waitForTimeout(600);
        await assertNoHorizontalOverflow(page, 'mind-network');
        await maybeShot(page, device, '07-mind-network');

        // 8. Payments
        await openDrawer(page);
        await page.locator('.personal-nav').getByRole('button', { name: 'Ödemeler', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Ödemeler', exact: true })).toBeVisible();
        await page.waitForTimeout(220);
        await assertNoHorizontalOverflow(page, 'payments');
        await maybeShot(page, device, '08-payments');

        // 9. Kanban (verifies no duplicated heading text)
        await openDrawer(page);
        await page.locator('.personal-nav').getByRole('button', { name: 'Görevler', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Görevler', exact: true })).toBeVisible();
        const kanbanHeadCount = await page.getByRole('heading', { name: 'Görevler', exact: true }).count();
        expect(kanbanHeadCount, 'Kanban heading should not repeat twice').toBe(1);
        await page.waitForTimeout(220);
        await assertNoHorizontalOverflow(page, 'kanban');
        await maybeShot(page, device, '09-kanban');

        // 10. Soft Light Theme verification & captures (Xiaomi 15T 412x915)
        if (device.slug === '412x915') {
          await openDrawer(page);
          await page.locator('.personal-nav').getByRole('button', { name: 'Ayarlar', exact: true }).click();
          const sDlg = page.getByRole('dialog', { name: 'Ayarlar' });
          await expect(sDlg).toBeVisible();
          const appearanceBtn = sDlg.getByRole('button', { name: /Görünüm ve Genel/ });
          if (await appearanceBtn.isVisible()) await appearanceBtn.click();
          await sDlg.getByRole('button', { name: 'Açık', exact: true }).click();
          await page.waitForTimeout(200);
          const mode = await page.evaluate(() => document.documentElement.dataset.colorMode);
          expect(mode, 'light mode active').toBe('light');
          await maybeShot(page, device, '10-light-settings');
          await sDlg.getByRole('button', { name: 'Pencereyi kapat' }).click();
          await openDrawer(page);
          await page.locator('.personal-nav').getByRole('button', { name: 'Başlangıç', exact: true }).click();
          await page.waitForTimeout(200);
          await maybeShot(page, device, '11-light-home');
          await page.locator('.personal-quick-create').getByRole('button', { name: /Yeni Not/i }).click();
          await expect(page.locator('.studio-document-toolbar')).toBeVisible();
          await page.waitForTimeout(200);
          await maybeShot(page, device, '12-light-editor');
          await page.locator('.studio-document-toolbar').getByRole('button', { name: 'Diğer not işlemleri' }).click();
          await page.getByRole('menu', { name: 'Diğer not işlemleri' }).getByRole('menuitem', { name: /Not Özeti/i }).click();
          await expect(page.getByRole('dialog', { name: 'Not özeti' })).toBeVisible();
          await page.waitForTimeout(200);
          await maybeShot(page, device, '13-light-inspector');
        }
      });

      test('T-09: drawer stays visible and opaque after returning from Odak Başlat', async ({ page }) => {
        await initWorkspace(page, device);

        // Ensure a recent note exists so Odak Başlat enters focused note view
        await page.locator('.personal-quick-create').getByRole('button', { name: /Yeni Not/i }).click();
        await expect(page.locator('.studio-document-toolbar')).toBeVisible();
        await page.getByRole('button', { name: 'Listeye dön' }).click();
        await openDrawer(page);
        await page.locator('.personal-nav').getByRole('button', { name: 'Başlangıç', exact: true }).click();
        await expect(page.locator('.personal-home')).toBeVisible();

        await page.getByRole('button', { name: 'Odak Başlat' }).click();
        await expect(page.locator('.studio-document-toolbar')).toBeVisible();
        await page.getByRole('button', { name: 'Listeye dön' }).click();

        await openDrawer(page);
        const navStyle = await page.evaluate(() => {
          const nav = document.querySelector('.personal-nav.is-open');
          if (!nav) return null;
          const s = getComputedStyle(nav);
          return { visibility: s.visibility, opacity: s.opacity };
        });
        expect(navStyle, 'drawer computed style').not.toBeNull();
        expect(navStyle!.visibility).not.toBe('hidden');
        expect(navStyle!.opacity).toBe('1');
      });

      test('TB-16: creating folder from open drawer closes drawer and stacks dialog above it', async ({ page }) => {
        await initWorkspace(page, device);
        await openDrawer(page);
        await page.locator('.personal-nav').getByRole('button', { name: 'Klasör oluştur' }).click();

        const dialog = page.getByRole('dialog', { name: 'Yeni klasör' });
        await expect(dialog).toBeVisible();
        await expect(page.locator('.personal-nav.is-open')).toHaveCount(0);

        const zStack = await page.evaluate(() => {
          const nav = document.querySelector('.personal-nav');
          const dlg = document.querySelector('.personal-dialog-backdrop, [role="dialog"]')?.closest('.personal-dialog-backdrop')
            ?? document.querySelector('.personal-dialog-backdrop');
          const parseZ = (el: Element | null) => (el ? parseInt(getComputedStyle(el).zIndex || '0', 10) : 0);
          return { navZ: parseZ(nav), dialogZ: parseZ(dlg) };
        });
        expect(zStack.dialogZ, `TB-16: dialog z-index (${zStack.dialogZ}) must exceed drawer z-index (${zStack.navZ})`).toBeGreaterThan(zStack.navZ);
      });

      test('T-13: new notebook dialog does not auto-focus title input on mobile/touch', async ({ page }) => {
        await initWorkspace(page, device);
        await openDrawer(page);
        await page.locator('.personal-nav').getByRole('button', { name: 'Defterler', exact: true }).click();
        await page.getByRole('button', { name: /İlk Defter|Yeni Defter/i }).first().click();

        const createBookDialog = page.getByRole('dialog');
        await expect(createBookDialog).toBeVisible();
        await page.waitForTimeout(200);
        const isTitleFocused = await createBookDialog.evaluate((dlg) => {
          const input = dlg.querySelector('input[type="text"], input:not([type="hidden"])');
          return Boolean(input && document.activeElement === input);
        });
        expect(isTitleFocused, 'T-13: title input must not auto-focus on touch/mobile').toBe(false);
      });

      test('TB-07: notebook page with text hides "Yazmaya başla…" placeholder', async ({ page }) => {
        await initWorkspace(page, device);
        await openDrawer(page);
        await page.locator('.personal-nav').getByRole('button', { name: 'Defterler', exact: true }).click();
        await page.getByRole('button', { name: /İlk Defter|Yeni Defter/i }).first().click();

        const createBookDialog = page.getByRole('dialog');
        if (await createBookDialog.isVisible().catch(() => false)) {
          await createBookDialog.getByRole('button', { name: /Oluştur|Kaydet/i }).last().click();
        }
        await expect(page.getByText('Çalışma açılıyor')).toBeHidden({ timeout: 10000 });

        const editor = page.locator('.notebook-page-editor[data-page-number="1"]');
        await expect(editor).toBeVisible({ timeout: 10000 });
        await editor.click();
        await page.keyboard.type('TB-07 test metni');
        await page.waitForTimeout(250);

        const placeholderInfo = await editor.evaluate((el) => ({
          empty: el.getAttribute('data-empty'),
          placeholder: el.getAttribute('data-placeholder') ?? '',
          beforeContent: getComputedStyle(el, '::before').content,
        }));
        expect(placeholderInfo.placeholder).not.toContain('Yazmaya başla');
        expect(placeholderInfo.empty).not.toBe('true');
        expect(['none', '""', ''].includes(placeholderInfo.beforeContent), `unexpected ::before content: ${placeholderInfo.beforeContent}`).toBe(true);
      });
    });
  }
});
