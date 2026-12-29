import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';

async function start(page: Page) {
  await page.goto('/personal.html');
  await page.getByRole('button', { name: 'Cihazda çalışma alanı oluştur' }).click();
  await expect(page.getByRole('heading', { name: /^(Günaydın|İyi günler|İyi akşamlar|İyi geceler)\./ })).toBeVisible();
}

async function createNotebook(page: Page, title = 'Klavye Test Defteri') {
  const navToggle = page.getByRole('button', { name: 'Gezinmeyi aç' });
  if (await navToggle.isVisible()) {
    await navToggle.click();
  }
  await page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name: 'Defterler', exact: true }).click();
  await page.getByRole('button', { name: 'Yeni defter', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Yeni defter' });
  await expect(modal).toBeVisible();
  await modal.getByPlaceholder('Örn. Biyoloji ders notları').fill(title);
  await modal.getByRole('button', { name: 'Defter Oluştur' }).click();
  await expect(page.locator('.notebook-reader')).toBeVisible();
}

async function openMoreMenuItem(page: Page, name: string | RegExp) {
  await page.locator('.ivory-canvas-rail').getByRole('button', { name: 'Diğer araçlar', exact: true }).click();
  await page.getByRole('menu', { name: 'Diğer işlemler' }).getByRole('menuitem', { name }).click();
}

test('notebook opens in Yaz mode, persists Turkish typed text across reload', async ({ page }) => {
  await start(page);
  await createNotebook(page, 'Türkçe Not Defteri');

  const bar = page.locator('.ivory-canvas-rail');
  const writeBtn = bar.getByRole('button', { name: 'Yaz', exact: true });
  await expect(writeBtn).toHaveAttribute('aria-pressed', 'true');

  const page1 = page.locator('[data-notebook-page-editor="1"]');
  await expect(page1).toBeVisible();
  await page1.click();
  await page.keyboard.type('Türkçe satır testi: Çç Ğğ Iı İi Öö Şş Üü');

  await expect(page1).toContainText('Türkçe satır testi: Çç Ğğ Iı İi Öö Şş Üü');
  // Blur to trigger immediate flush before reload
  await bar.getByRole('button', { name: 'Seç', exact: true }).click();
  await page.waitForTimeout(350);

  await page.reload();
  await page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name: 'Defterler', exact: true }).click();
  await page.getByRole('button', { name: 'Türkçe Not Defteri defterini aç' }).click();

  await expect(page.locator('[data-notebook-page-editor="1"]')).toContainText(
    'Türkçe satır testi: Çç Ğğ Iı İi Öö Şş Üü',
  );
});

test('all 4 paper types align lineHeight accurately including 2-row snap at 24px', async ({ page }) => {
  await start(page);
  await createNotebook(page, 'Satır Hizalama Defteri');

  const page1 = page.locator('[data-notebook-page-editor="1"]');
  await page1.click();
  await page.keyboard.type('Birinci satır');

  const readMetrics = async () =>
    page1.evaluate(el => {
      const style = getComputedStyle(el);
      const line = el.querySelector('.nb-line') as HTMLElement | null;
      return {
        lineHeight: style.lineHeight,
        fontSize: style.fontSize,
        paper: el.dataset.paper,
        blockHeight: line ? Math.round(line.getBoundingClientRect().height) : 0,
      };
    });

  // Ruled (default) -> 28px
  let m = await readMetrics();
  expect(m.paper).toBe('ruled');
  expect(m.lineHeight).toBe('28px');

  // Grid & Dots -> 28px
  await openMoreMenuItem(page, 'Defter Tipi & Kâğıt');
  const paperPopover = page.locator('.notebook-paper-popover');
  await paperPopover.getByRole('button', { name: 'Kareli', exact: true }).click();
  m = await readMetrics();
  expect(m.paper).toBe('grid');
  expect(m.lineHeight).toBe('28px');

  await paperPopover.getByRole('button', { name: 'Noktalı', exact: true }).click();
  m = await readMetrics();
  expect(m.paper).toBe('dots');
  expect(m.lineHeight).toBe('28px');

  // Switch back to Ruled and raise font size to 24 -> 56px (2x row snap)
  await paperPopover.getByRole('button', { name: 'Çizgili', exact: true }).click();
  await page.getByRole('button', { name: 'Defter tipi ayarlarını kapat' }).click();

  await openMoreMenuItem(page, 'Yazı Tipi');
  const fontPopover = page.getByRole('dialog', { name: 'Defter yazı tipi ve satır ayarları' });
  await expect(fontPopover).toBeVisible();
  await fontPopover.getByRole('group', { name: 'Defter yazı boyutu' }).getByRole('button', { name: '24', exact: true }).click();
  await expect(fontPopover).toContainText('56px · 2 satır');
  await fontPopover.getByRole('button', { name: 'Yazı tipi ayarlarını kapat' }).click();

  m = await readMetrics();
  expect(m.lineHeight).toBe('56px');

  // Switch to Blank -> natural proportional spacing (not 28px/56px)
  await openMoreMenuItem(page, 'Defter Tipi & Kâğıt');
  await page.locator('.notebook-paper-popover').getByRole('button', { name: 'Boş', exact: true }).click();
  m = await readMetrics();
  expect(m.paper).toBe('blank');
  expect(m.lineHeight).not.toBe('28px');
});

test('font picker switches built-in, system, and uploaded custom font files across reload', async ({ page }) => {
  await start(page);
  await createNotebook(page, 'Font Test Defteri');

  const page1 = page.locator('[data-notebook-page-editor="1"]');
  await page1.click();
  await page.keyboard.type('Yazı tipi denemesi');

  // Built-in font: Caveat
  await openMoreMenuItem(page, 'Yazı Tipi');
  const fontPopover = page.getByRole('dialog', { name: 'Defter yazı tipi ve satır ayarları' });
  await fontPopover.getByPlaceholder('Yazı tipi ara…').fill('Caveat');
  await fontPopover.getByRole('option', { name: /Caveat/ }).click();
  await expect(page1).toHaveCSS('font-family', /Caveat/i);

  // Add system font: Georgia
  await fontPopover.getByPlaceholder('Yazı tipi ara…').fill('');
  await fontPopover.getByLabel('Sistem fontu adı').fill('Georgia');
  await fontPopover.getByRole('button', { name: 'Sistem fontunu ekle' }).click();
  await expect(page1).toHaveCSS('font-family', /Georgia/i);

  // Upload local woff2 file from repo public/fonts/IosevkaExtended.woff2
  const fontFilePath = path.resolve(process.cwd(), 'public/fonts/IosevkaExtended.woff2');
  await fontPopover.getByLabel('Özel font dosyası yükle').setInputFiles(fontFilePath);
  await expect(fontPopover.getByRole('status')).toContainText('yüklendi ve uygulandı');
  await expect(page1).toHaveCSS('font-family', /IvoryCustom-/i);
  await fontPopover.getByRole('button', { name: 'Yazı tipi ayarlarını kapat' }).click();

  // Reload and verify custom font persists
  await page.waitForTimeout(300);
  await page.reload();
  await page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name: 'Defterler', exact: true }).click();
  await page.getByRole('button', { name: 'Font Test Defteri defterini aç' }).click();
  await expect(page.locator('[data-notebook-page-editor="1"]')).toHaveCSS('font-family', /IvoryCustom-/i);
});

test('rich formatting and interactive todos preserve exact 28px line cadence', async ({ page }) => {
  await start(page);
  await createNotebook(page, 'Biçimlendirme Defteri');

  const bar = page.locator('.ivory-canvas-rail');
  const page1 = page.locator('[data-notebook-page-editor="1"]');
  await page1.click();

  await bar.getByRole('button', { name: 'Kalın', exact: true }).click();
  await page.keyboard.type('Kalın');
  await bar.getByRole('button', { name: 'Kalın', exact: true }).click();
  await page.keyboard.type(' ');
  await bar.getByRole('button', { name: 'İtalik', exact: true }).click();
  await page.keyboard.type('İtalik');
  await bar.getByRole('button', { name: 'İtalik', exact: true }).click();

  await page.keyboard.press('Enter');
  await page.keyboard.type('Vurgulu kelime');
  // Select last line text to highlight it
  await page.keyboard.press('Shift+Home');
  await bar.getByRole('button', { name: 'Metni vurgula', exact: true }).click();

  // Next line: auto-todo via "[ ] "
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('[ ] Görev maddesi');

  const todoLine = page1.locator('.nb-line[data-block="todo"]');
  await expect(todoLine).toBeVisible();
  await expect(todoLine).toHaveAttribute('data-checked', 'false');

  // Toggle todo checkbox by clicking in its left indent box
  const box = await todoLine.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box!.x + 10, box!.y + box!.height / 2);
  await expect(todoLine).toHaveAttribute('data-checked', 'true');

  await expect(page1).toContainText('Kalın');
  await expect(page1).toContainText('İtalik');
  await expect(page1).toContainText('Vurgulu kelime');
  await expect(page1).toContainText('Görev maddesi');
  await expect(page1.locator('.nb-line :is(strong, b)')).toBeVisible();
  await expect(page1.locator('.nb-line :is(em, i)')).toBeVisible();
  await expect(page1.locator('.nb-line mark')).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Üstü çizili', exact: true })).toHaveAttribute('aria-pressed', 'false');

  // Every direct child of page1 must be a DIV.nb-line (no direct inline children)
  const directChildrenValid = await page1.evaluate((el) => {
    return Array.from(el.children).every(
      (child) => child.tagName === 'DIV' && child.classList.contains('nb-line')
    );
  });
  expect(directChildrenValid).toBe(true);

  // Every line inside page1 should match an integer multiple of 28px
  const driftCheck = await page1.evaluate(() => {
    const lines = Array.from(document.querySelectorAll('[data-notebook-page-editor="1"] .nb-line'));
    return lines.map(line => Math.round(parseFloat(getComputedStyle(line).height)));
  });
  expect(driftCheck.length).toBeGreaterThanOrEqual(3);
  for (const h of driftCheck) {
    expect(Number.isFinite(h)).toBe(true);
    expect(h).toBeGreaterThan(0);
    expect(h % 28).toBe(0);
  }
});

test('overflow at bottom of page flows to next page and creates new pages past page 2', async ({ page }) => {
  await start(page);
  await createNotebook(page, 'Taşma Defteri');

  const page1 = page.locator('[data-notebook-page-editor="1"]');
  const page2 = page.locator('[data-notebook-page-editor="2"]');
  await page1.click();

  // Fill 28 lines on Page 1, then press Enter to overflow onto Page 2
  for (let i = 1; i <= 28; i++) {
    await page.keyboard.type(`Satır ${i}`);
    if (i < 28) await page.keyboard.press('Enter');
  }
  await page.keyboard.press('Enter');
  await expect(page2).toBeFocused();
  await page.keyboard.type('İkinci sayfa başlangıcı');
  await expect(page2).toContainText('İkinci sayfa başlangıcı');

  // Fill remaining 27 lines on Page 2, then press Enter to auto-create Page 3–4
  for (let i = 2; i <= 28; i++) {
    await page.keyboard.press('Enter');
    await page.keyboard.type(`Sayfa 2 satır ${i}`);
  }
  await page.keyboard.press('Enter');
  const page3 = page.locator('[data-notebook-page-editor="3"]');
  await expect(page3).toBeVisible();
  await expect(page3).toBeFocused();
});

test('hybrid drawing coexists with typed text and dark paper auto-contrasts ink', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));

  await start(page);
  await createNotebook(page, 'Hibrit Defter');

  const bar = page.locator('.ivory-canvas-rail');
  const page1 = page.locator('[data-notebook-page-editor="1"]');
  await page1.click();
  await page.keyboard.type('Çizimle birlikte yazı');

  // Switch paper to dark Koyu (#1E2022) and verify ink auto-adapts to light
  await openMoreMenuItem(page, 'Defter Tipi & Kâğıt');
  await page.locator('.notebook-paper-popover').getByRole('button', { name: 'Kâğıt rengi: Koyu' }).click();
  await page.getByRole('button', { name: 'Defter tipi ayarlarını kapat' }).click();
  await expect(page1).toHaveCSS('color', 'rgb(236, 233, 226)');

  // Switch to Pen tool and draw over the page
  await bar.getByRole('button', { name: 'Çizim moduna geç', exact: true }).click();
  const box = await page1.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + 40, box!.y + 40);
  await page.mouse.down();
  await page.mouse.move(box!.x + 180, box!.y + 70);
  await page.mouse.up();

  // Typed text remains visible on the page
  await expect(page1).toContainText('Çizimle birlikte yazı');

  // Switch to page 3–4 and ensure no page errors during turn/thumbnail rendering
  await bar.getByRole('button', { name: 'Yeni 2 sayfa ekle' }).click();
  await page.waitForTimeout(400);
  expect(errors).toEqual([]);
});

test('mobile viewport supports notebook typing without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await start(page);
  await createNotebook(page, 'Mobil Defter');

  const page1 = page.locator('[data-notebook-page-editor="1"]');
  await expect(page1).toBeVisible();
  await page1.click();
  await page.keyboard.type('Mobilde klavye testi');
  await expect(page1).toContainText('Mobilde klavye testi');

  const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(noOverflow).toBe(true);
});
