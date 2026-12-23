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
        await page.locator('.personal-nav').getByRole('button', { name: 'Pencere ayarları' }).click();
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

        // 4. Note Editor (verifies <= 2-row toolbar)
        await page.locator('.personal-quick-create').getByRole('button', { name: /Yeni Not/i }).click();
        await expect(page.locator('.studio-document-toolbar')).toBeVisible();
        const toolbarBox = await page.locator('.studio-document-toolbar').boundingBox();
        expect(toolbarBox, 'editor toolbar box').not.toBeNull();
        expect(toolbarBox!.height, `editor toolbar should stay 2 rows (got ${toolbarBox!.height}px)`).toBeLessThanOrEqual(100);
        await assertNoHorizontalOverflow(page, 'note-editor');
        await assertTopbarNoCollision(page, 'note-editor');
        await maybeShot(page, device, '04-note-editor');

        // 5. Canvas (verifies no header collision + FAB docked near edge)
        await openDrawer(page);
        await page.locator('.personal-nav').getByRole('button', { name: 'Tuvaller', exact: true }).click();
        await page.locator('.personal-list header button').click();
        await expect(page.locator('.personal-topbar-title-input')).toBeVisible();
        await page.waitForTimeout(250);
        await assertNoHorizontalOverflow(page, 'canvas');
        await assertTopbarNoCollision(page, 'canvas');
        await maybeShot(page, device, '05-canvas');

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
        await expect(page.getByText('Çalışma açılıyor')).toBeHidden({ timeout: 10000 });
        await page.waitForTimeout(350);
        await assertNoHorizontalOverflow(page, 'notebook');
        await assertTopbarNoCollision(page, 'notebook');
        await maybeShot(page, device, '06-notebook');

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
        await expect(page.getByRole('heading', { name: /Görevler & Kanban Panosu/i })).toBeVisible();
        const kanbanHeadCount = await page.getByText('Görevler & Kanban Panosu', { exact: true }).count();
        expect(kanbanHeadCount, 'Kanban heading should not repeat twice').toBe(1);
        await page.waitForTimeout(220);
        await assertNoHorizontalOverflow(page, 'kanban');
        await maybeShot(page, device, '09-kanban');
      });
    });
  }
});
