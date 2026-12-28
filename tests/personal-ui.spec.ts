import { test, expect } from '@playwright/test';

async function start(page: import('@playwright/test').Page) {
  await page.addInitScript(() => localStorage.setItem('ivory:edit-mode-v2', 'raw'));
  await page.goto('/personal.html');
  await page.getByRole('button', { name: 'Cihazda çalışma alanı oluştur' }).click();
  await expect(page.getByRole('heading', { name: 'Başlangıç', exact: true })).toBeVisible();
}

test('personal workspace starts empty offline, edits and reloads without server or sample data', async ({ page }) => {
  const api: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/')) api.push(request.url()); });
  await start(page);
  await expect(page.getByText('Henüz bir çalışma yok.')).toBeVisible();
  await page.getByRole('button', { name: 'Yeni not', exact: true }).click();
  await page.getByRole('textbox', { name: 'Not Başlığı', exact: true }).fill('Yerel Türkçe not');
  await expect(page.getByRole('textbox', { name: 'Not Başlığı', exact: true })).toHaveValue('Yerel Türkçe not');
  await page.getByPlaceholder(/^Bir şeyler yaz/).fill('İşler\n- [ ] Kalıcı kayıt');
  await expect(page.getByRole('status').filter({ hasText: 'Cihaza kaydedildi' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Not Başlığı', exact: true })).toHaveValue('Yerel Türkçe not');
  await page.reload();
  await page.getByRole('button', { name: 'Notlar', exact: true }).click();
  await page.getByRole('button', { name: 'Yerel Türkçe not', exact: true }).click();
  await expect(page.getByPlaceholder(/^Bir şeyler yaz/)).toHaveValue('İşler\n- [ ] Kalıcı kayıt');
  expect(api).toEqual([]);
});

test('themes persist and all personal notebook/content navigation is available', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Matrix temasına geç' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-personal-theme', 'matrix');
  await page.getByRole('button', { name: 'Defterler', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Yeni defter', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-personal-theme', 'matrix');
  await expect(page.getByRole('button', { name: /yönetici|oturum|davet/i })).toHaveCount(0);
});

test('mobile separates list and editor and has no page overflow', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await start(page);
  await page.getByRole('button', { name: 'Yeni not', exact: true }).click();
  await expect(page.getByPlaceholder(/^Bir şeyler yaz/)).toBeVisible();
  await page.getByRole('button', { name: 'Listeye dön' }).click();
  await expect(page.locator('.personal-list')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('personal PDF cache does not replace the web projects PDF storage', async ({ page }) => {
  await page.goto('/personal.html');
  const legacy = await page.evaluate(async () => {
    const { saveLocalPdf, readLocalPdf } = await import('/src/components/Canvas/pdfStore.ts');
    await saveLocalPdf({ name: 'Kişisel.pdf', size: 4, bytes: new Uint8Array([1,2,3,4]).buffer, contentHash: 'test', addedAt: 1 }, 'shared-id');
    return await readLocalPdf('shared-id', 'ivory-canvas-pdfs');
  });
  expect(legacy).toBeUndefined();
});

test('rapid note switching flushes pending text and trash can restore it', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Yeni not', exact: true }).click();
  await page.getByRole('textbox', { name: 'Not Başlığı', exact: true }).fill('Birinci');
  await page.getByPlaceholder(/^Bir şeyler yaz/).fill('Birinci metin');
  await page.getByRole('button', { name: 'Yeni not', exact: true }).click();
  await page.getByRole('textbox', { name: 'Not Başlığı', exact: true }).fill('İkinci');
  await page.getByRole('button', { name: 'Birinci', exact: true }).click();
  await expect(page.getByPlaceholder(/^Bir şeyler yaz/)).toHaveValue('Birinci metin');
  await page.getByPlaceholder(/^Bir şeyler yaz/).fill('Birinci metin + son');
  await page.getByRole('button', { name: 'Çalışmayı çöp kutusuna taşı' }).click();
  await page.getByRole('button', { name: 'Çöp kutusu', exact: true }).click();
  await page.getByRole('button', { name: 'Geri yükle', exact: true }).click();
  await page.getByRole('button', { name: 'Notlar', exact: true }).click();
  await page.getByRole('button', { name: 'Birinci', exact: true }).click();
  await expect(page.getByPlaceholder(/^Bir şeyler yaz/)).toHaveValue('Birinci metin + son');
});

test('failed local save retains the draft through sync and can be retried', async ({ page }) => {
  await start(page); await page.getByRole('button', { name: 'Yeni not', exact: true }).click();
  await page.evaluate(async () => {
    const { LocalStore } = await import('/src/personal/workspace/local.ts');
    const original = LocalStore.prototype.put;
    (window as any).restorePersonalWrites = () => { LocalStore.prototype.put = original; };
    LocalStore.prototype.put = async function(files: any[]) { if (files.some(f => f.path.startsWith('records/'))) throw new Error('Disk dolu'); return original.call(this, files); };
  });
  await page.getByPlaceholder(/^Bir şeyler yaz/).fill('KAYBOLMAMALI');
  await expect(page.getByRole('status')).toContainText('Kayıt başarısız');
  await page.getByRole('button', { name: 'Klasör bağlı değil', exact: true }).click();
  await expect(page.getByPlaceholder(/^Bir şeyler yaz/)).toHaveValue('KAYBOLMAMALI');
  await page.evaluate(() => (window as any).restorePersonalWrites());
  await page.getByRole('button', { name: 'Kaydı yeniden dene', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Cihaza kaydedildi');
});

test('unlocked note survives trash/restore without double encryption', async ({ page }) => {
  await start(page);
  await page.evaluate(async () => {
    const { WorkspaceEngine } = await import('/src/personal/workspace/engine.ts');
    const { readPreference } = await import('/src/personal/workspace/local.ts');
    const { lockNote } = await import('/src/utils/lockNote.ts');
    const engine = await WorkspaceEngine.open(await readPreference('last-workspace'));
    await engine.commit({ kind: 'note', value: await lockNote({ id: 'secret', title: 'Gizli not', content: 'GİZLİ METİN', mode: 'document', font: 'mono', tags: [], isFavorite: false, isPinned: false, isLocked: false, createdAt: 1, updatedAt: 1 }, 'test-password') });
  });
  await page.reload(); await page.getByRole('button', { name: 'Notlar', exact: true }).click();
  await page.getByRole('button', { name: 'Gizli not', exact: true }).click();
  await page.getByRole('button', { name: 'Kilidi aç', exact: true }).click();
  await page.getByLabel('Parola', { exact: true }).fill('test-password');
  await page.getByRole('dialog', { name: 'Not kilidi' }).getByRole('button', { name: /Kilidi Aç/i }).click();
  await expect(page.getByPlaceholder(/^Bir şeyler yaz/)).toHaveValue('GİZLİ METİN');
  await page.getByRole('button', { name: 'Çalışmayı çöp kutusuna taşı' }).click();
  await page.getByRole('button', { name: 'Çöp kutusu', exact: true }).click();
  await page.getByRole('button', { name: 'Geri yükle', exact: true }).click();
  const content = await page.evaluate(async () => {
    const { WorkspaceEngine } = await import('/src/personal/workspace/engine.ts');
    const { readPreference } = await import('/src/personal/workspace/local.ts');
    const { unlockNote } = await import('/src/utils/lockNote.ts');
    const engine = await WorkspaceEngine.open(await readPreference('last-workspace'));
    const stored = (await engine.snapshot()).get('secret').heads[0].payload.value;
    return (await unlockNote(stored, 'test-password')).decryptedContent;
  });
  expect(content).toBe('GİZLİ METİN');
});

test('external locked revision invalidates an unlocked editing session', async ({ page }) => {
  await start(page);
  await page.evaluate(async () => {
    const { WorkspaceEngine } = await import('/src/personal/workspace/engine.ts');
    const { readPreference } = await import('/src/personal/workspace/local.ts');
    const { lockNote } = await import('/src/utils/lockNote.ts');
    const engine = await WorkspaceEngine.open(await readPreference('last-workspace'));
    await engine.commit({ kind: 'note', value: await lockNote({ id: 'secret', title: 'Gizli not', content: 'İlk içerik', mode: 'document', font: 'mono', tags: [], isFavorite: false, isPinned: false, isLocked: false, createdAt: 1, updatedAt: 1 }, 'test-password') });
  });
  await page.reload(); await page.getByRole('button', { name: 'Notlar', exact: true }).click();
  await page.getByRole('button', { name: 'Gizli not', exact: true }).click();
  await page.getByRole('button', { name: 'Kilidi aç', exact: true }).click();
  await page.getByLabel('Parola', { exact: true }).fill('test-password');
  await page.getByRole('dialog', { name: 'Not kilidi' }).getByRole('button', { name: /Kilidi Aç/i }).click();
  await expect(page.getByPlaceholder(/^Bir şeyler yaz/)).toHaveValue('İlk içerik');
  await page.evaluate(async () => {
    const { WorkspaceEngine } = await import('/src/personal/workspace/engine.ts');
    const { readPreference } = await import('/src/personal/workspace/local.ts');
    const { lockNote } = await import('/src/utils/lockNote.ts');
    const engine = await WorkspaceEngine.open(await readPreference('last-workspace'));
    const prior = (await engine.snapshot()).get('secret').heads[0].payload.value;
    await engine.commit({ kind: 'note', value: await lockNote({ ...prior, content: 'Telefondan geldi', isLocked: false }, 'test-password') });
  });
  await page.getByRole('button', { name: 'Klasör bağlı değil', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Kilidi aç', exact: true })).toBeVisible();
  await expect(page.getByPlaceholder(/^Bir şeyler yaz/)).toHaveCount(0);
});

test('personal lock dialog discloses immutable earlier plaintext revisions', async ({ page }) => {
  await start(page); await page.getByRole('button', { name: 'Yeni not', exact: true }).click();
  await page.getByRole('button', { name: /Not Bilgileri/i }).click();
  await page.getByRole('button', { name: 'Şifre ile Kilitle', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Not kilidi' })).toContainText('Önceki dosya sürümleri düz metin kalabilir');
});

test('unified angular monochrome chrome keeps 0px corners and readable button contrast', async ({ page }) => {
  await start(page);

  await page.getByRole('button', { name: 'Yerel Wi-Fi Eşitleme', exact: true }).click();
  const lanDialog = page.getByRole('dialog', { name: 'Yerel Ağ ve Wi-Fi Eşitleme' });
  await expect(lanDialog).toBeVisible();
  expect(await lanDialog.evaluate(el => getComputedStyle(el).borderRadius)).toBe('0px');

  const generateBtn = lanDialog.getByRole('button', { name: /Aktarım Kodunu Oluştur|Şifreli Aktarım Paketini Oluştur/ });
  const btnStyles = await generateBtn.evaluate(el => {
    const s = getComputedStyle(el);
    return { radius: s.borderRadius, bg: s.backgroundColor, color: s.color };
  });
  expect(btnStyles.radius).toBe('0px');
  expect(btnStyles.bg).toBe('rgb(210, 212, 216)');
  expect(btnStyles.color).toBe('rgb(18, 18, 18)');

  const closeBtn = lanDialog.getByRole('button', { name: 'Pencereyi kapat' });
  const closeAlignment = await closeBtn.evaluate(el => {
    const btn = el.getBoundingClientRect();
    const svg = el.querySelector('svg')!.getBoundingClientRect();
    return {
      dx: Math.abs((btn.left + btn.width / 2) - (svg.left + svg.width / 2)),
      dy: Math.abs((btn.top + btn.height / 2) - (svg.top + svg.height / 2)),
      svgW: svg.width,
      svgH: svg.height,
    };
  });
  expect(closeAlignment.dx).toBeLessThanOrEqual(1);
  expect(closeAlignment.dy).toBeLessThanOrEqual(1);
  expect(Math.abs(closeAlignment.svgW - closeAlignment.svgH)).toBeLessThanOrEqual(1);
  await closeBtn.click();

  await page.getByRole('button', { name: /Ara veya bir komut yaz/ }).click();
  const palette = page.locator('.studio-palette');
  await expect(palette).toBeVisible();
  expect(await palette.evaluate(el => getComputedStyle(el).borderRadius)).toBe('0px');
  await palette.getByRole('button', { name: 'Arama menüsünü kapat' }).click();

  await page.getByRole('button', { name: 'Görevler', exact: true }).click();
  const kanbanBoardCard = page.locator('.studio-kanban h3').first().locator('..').locator('..');
  await expect(kanbanBoardCard).toBeVisible();
  expect(await kanbanBoardCard.evaluate(el => getComputedStyle(el).borderRadius)).toBe('0px');
});

test('notebook creation modal creates a notebook with selected cover color and paper', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Defterler', exact: true }).click();
  await page.getByRole('button', { name: 'Yeni defter', exact: true }).click();

  const modal = page.getByRole('dialog', { name: 'Yeni defter oluştur' });
  await expect(modal).toBeVisible();
  await modal.getByPlaceholder('Örn. Biyoloji ders notları').fill('Botanik Günlüğü');
  await modal.getByRole('button', { name: 'Adaçayı', exact: true }).click();
  await modal.getByRole('button', { name: 'Kareli', exact: true }).click();

  await modal.getByRole('button', { name: 'Defteri oluştur' }).click();
  await page.getByRole('button', { name: 'Defterler alanına dön' }).click();
  const createdVolume = page.locator('.notebook-grid .notebook-volume').first();
  await expect(createdVolume.locator('.notebook-cover-title')).toHaveText('Botanik Günlüğü');
  await expect(createdVolume.locator('.notebook-cover-meta')).toHaveText('IVORY STUDIO · KARELİ');
});

test('ambient sound panel fits standard desktop viewports without bottom clipping', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await start(page);
  await page.getByRole('button', { name: 'Ortam seslerini aç' }).click();

  const panel = page.getByRole('dialog', { name: 'Ortam sesleri' });
  await expect(panel).toBeVisible();

  const metrics = await panel.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const footerNote = el.querySelector('.studio-sound-footer small')!.getBoundingClientRect();
    const credits = el.querySelector('.studio-sound-credits summary')!.getBoundingClientRect();
    return {
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      panelBottom: rect.bottom,
      footerNoteBottom: footerNote.bottom,
      creditsBottom: credits.bottom,
      viewportHeight: window.innerHeight,
    };
  });

  expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight + 1);
  expect(metrics.footerNoteBottom).toBeLessThanOrEqual(metrics.panelBottom);
  expect(metrics.creditsBottom).toBeLessThanOrEqual(metrics.panelBottom);
  expect(metrics.panelBottom).toBeLessThanOrEqual(metrics.viewportHeight);

  const backdropStyle = await page.locator('.studio-sound-backdrop').evaluate(el => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, backdropFilter: s.backdropFilter };
  });
  expect(backdropStyle.bg).toBe('rgba(0, 0, 0, 0.2)');
  expect(backdropStyle.backdropFilter).toBe('none');
});

test('settings font picker cards have compact spacing without extra label margins', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Ayarlar', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Çalışma alanı ve ayarlar' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.studio-font-card').first()).toBeVisible();

  const fontLayout = await dialog.locator('.studio-font-card').evaluateAll(cards => {
    const first = cards[0]!;
    const third = cards[2]!;
    const s = getComputedStyle(first);
    const r1 = first.getBoundingClientRect();
    const r3 = third.getBoundingClientRect();
    return {
      display: s.display,
      marginTop: s.marginTop,
      marginBottom: s.marginBottom,
      rowGap: r3.top - r1.bottom,
    };
  });

  expect(fontLayout.display).toBe('flex');
  expect(fontLayout.marginTop).toBe('0px');
  expect(fontLayout.marginBottom).toBe('0px');
  expect(fontLayout.rowGap).toBeLessThanOrEqual(10);
});

test('canvas single upper bar provides direct tools, color and size dots, shape dropdown, and roving keyboard navigation', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Yeni tuval', exact: true }).click();

  const bar = page.locator('.canvas-bar');
  await expect(bar).toBeVisible();

  const barStyles = await bar.evaluate(el => {
    const s = getComputedStyle(el);
    const btn = el.querySelector('.canvas-tool-btn')!;
    const dot = el.querySelector('.canvas-color-dot')!;
    return {
      barRadius: s.borderRadius,
      btnRadius: getComputedStyle(btn).borderRadius,
      dotRadius: getComputedStyle(dot).borderRadius,
    };
  });
  expect(barStyles.barRadius).toBe('10px');
  expect(barStyles.btnRadius).toBe('6px');
  expect(['999px', '50%'].some(r => barStyles.dotRadius.includes(r) || barStyles.dotRadius === '999px')).toBe(true);

  // Roving-tabindex keyboard navigation in role="toolbar"
  const firstBtn = bar.locator('[data-bar-btn]:not(:disabled)').first();
  await firstBtn.focus();
  await expect(firstBtn).toBeFocused();

  await page.keyboard.press('ArrowRight');
  const secondBtn = bar.locator('[data-bar-btn]:not(:disabled)').nth(1);
  await expect(secondBtn).toBeFocused();

  await page.keyboard.press('End');
  const lastBtn = bar.locator('[data-bar-btn]:not(:disabled)').last();
  await expect(lastBtn).toBeFocused();

  await page.keyboard.press('Home');
  await expect(firstBtn).toBeFocused();

  // Core tools with labels
  await expect(bar.getByRole('button', { name: 'Seç', exact: true })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Kalem', exact: true })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Fosforlu', exact: true })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Silgi', exact: true })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Metin', exact: true })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Not', exact: true })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Şekil', exact: true })).toBeVisible();

  // 1. Silgi cursor verification: cursor-eraser applied, cursor-not-allowed absent
  await bar.getByRole('button', { name: 'Silgi', exact: true }).click();
  const drawingCanvas = page.locator('canvas[aria-label="Tuval çizim yüzeyi"]');
  await expect(drawingCanvas).toHaveClass(/cursor-eraser/);
  await expect(drawingCanvas).not.toHaveClass(/cursor-not-allowed/);

  // 2. Kalem double-click popover: first click selects pen, second click opens portaled options
  const penBtn = bar.getByRole('button', { name: 'Kalem', exact: true });
  await penBtn.click();
  await expect(penBtn).toHaveAttribute('data-active', 'true');
  await penBtn.click();
  const penPopover = page.locator('.canvas-menu-popover.canvas-pen-popover');
  await expect(penPopover).toBeVisible();
  const penBox = await penPopover.boundingBox();
  expect(penBox).not.toBeNull();
  expect(penBox!.height).toBeGreaterThan(80);
  await expect(penPopover.getByRole('menuitemradio', { name: 'İnce uç' })).toBeVisible();
  await expect(penPopover.getByRole('menuitemradio', { name: 'Tükenmez' })).toBeVisible();
  await expect(penPopover.getByRole('menuitemradio', { name: 'Fırça' })).toBeVisible();
  await penPopover.getByRole('menuitemradio', { name: 'Tükenmez' }).click();
  await page.keyboard.press('Escape');
  await expect(penPopover).toHaveCount(0);

  // Color dots and thickness dots
  const colorDots = bar.locator('.canvas-color-dots .canvas-color-dot');
  expect(await colorDots.count()).toBeGreaterThanOrEqual(5);
  await expect(bar.locator('[data-canvas-color-trigger]')).toBeVisible();

  const sizeDots = bar.locator('.canvas-size-dots .canvas-size-dot');
  expect(await sizeDots.count()).toBe(3);
  await sizeDots.nth(1).click();
  await expect(sizeDots.nth(1)).toHaveAttribute('aria-pressed', 'true');

  // 3. Portaled Shape menu dropdown: unclipped, height > 60px
  await bar.getByRole('button', { name: 'Şekil', exact: true }).click();
  const shapesMenu = page.locator('.canvas-menu-popover[aria-label="Şekil seçenekleri"]');
  await expect(shapesMenu).toBeVisible();
  const shapeBox = await shapesMenu.boundingBox();
  expect(shapeBox).not.toBeNull();
  expect(shapeBox!.height).toBeGreaterThan(60);
  await expect(shapesMenu.getByRole('menuitem', { name: 'Dikdörtgen (R)' })).toBeVisible();
  await expect(shapesMenu.getByRole('menuitem', { name: 'Elips (O)' })).toBeVisible();
  await expect(shapesMenu.getByRole('menuitemcheckbox', { name: '15° Cetvel' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(shapesMenu).toHaveCount(0);

  // 4. Portaled Insert menu dropdown: unclipped, height > 60px
  await bar.getByRole('button', { name: 'Ekle menüsü', exact: true }).click();
  const insertMenu = page.locator('.canvas-menu-popover[aria-label="Ekleme seçenekleri"]');
  await expect(insertMenu).toBeVisible();
  const insertBox = await insertMenu.boundingBox();
  expect(insertBox).not.toBeNull();
  expect(insertBox!.height).toBeGreaterThan(60);
  await expect(insertMenu.getByRole('menuitem', { name: 'Görsel' })).toBeVisible();
  await expect(insertMenu.getByRole('menuitem', { name: 'PDF' })).toBeVisible();
  await expect(insertMenu.getByRole('menuitem', { name: 'Çıkartma' })).toBeVisible();
  await expect(insertMenu.getByRole('menuitem', { name: 'Canlı Not' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(insertMenu).toHaveCount(0);

  // 5. Portaled More menu dropdown: unclipped, height > 60px
  await bar.getByRole('button', { name: 'Diğer araçlar', exact: true }).click();
  const moreMenu = page.locator('.canvas-menu-popover[aria-label="Diğer işlemler"]');
  await expect(moreMenu).toBeVisible();
  const moreBox = await moreMenu.boundingBox();
  expect(moreBox).not.toBeNull();
  expect(moreBox!.height).toBeGreaterThan(60);
  await expect(moreMenu.getByRole('menuitem', { name: 'Kâğıt Görünümü' })).toBeVisible();
  await expect(moreMenu.getByRole('menuitem', { name: 'PNG İndir' })).toBeVisible();
  await expect(moreMenu.getByRole('menuitem', { name: 'Kalem & Kısayollar' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(moreMenu).toHaveCount(0);

  // 6. Color Picker Panel: width >= 300, 2-tab navigation and HSV slider
  await bar.locator('[data-canvas-color-trigger]').click();
  const colorPicker = page.locator('#canvas-color-picker-panel');
  await expect(colorPicker).toBeVisible();
  const colorBox = await colorPicker.boundingBox();
  expect(colorBox).not.toBeNull();
  expect(colorBox!.width).toBeGreaterThanOrEqual(300);

  const presetsTab = colorPicker.getByRole('tab', { name: 'Hazır Renkler' });
  const customTab = colorPicker.getByRole('tab', { name: 'Özel Renk' });
  await expect(presetsTab).toBeVisible();
  await expect(customTab).toBeVisible();

  await customTab.click();
  await expect(colorPicker.getByRole('slider', { name: 'Renk doygunluğu ve parlaklığı' })).toBeVisible();
  await presetsTab.click();
  await colorPicker.getByRole('button', { name: 'Renk paletini kapat' }).click();
  await expect(colorPicker).toHaveCount(0);

  // Theme switch to Matrix: theme persists and bar styles adapt
  await page.getByRole('button', { name: 'Matrix temasına geç' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-personal-theme', 'matrix');
  expect(await bar.evaluate(el => getComputedStyle(el).borderRadius)).toBe('10px');
});

test('notebook reader and mobile canvas integrate unified canvas bar with zoom controls and no horizontal overflow', async ({ page }) => {
  await start(page);

  // Create and enter notebook reader
  await page.getByRole('button', { name: 'Defterler', exact: true }).click();
  await page.getByRole('button', { name: 'Yeni defter', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Yeni defter oluştur' });
  await expect(modal).toBeVisible();
  await modal.getByPlaceholder('Örn. Biyoloji ders notları').fill('Araç Çubuğu Doğrulama Defteri');
  await modal.getByRole('button', { name: 'Defteri oluştur' }).click();

  // NotebookReader chrome verification
  const readerHeader = page.locator('.notebook-reader-header');
  const readerNav = page.locator('.notebook-navigation');
  await expect(readerHeader).toBeVisible();
  await expect(readerNav).toBeVisible();

  // Zoom group inside the unified canvas bar in notebook mode
  const zoomGroup = page.locator('.canvas-bar .canvas-zoom-group');
  await expect(zoomGroup).toBeVisible();
  await expect(zoomGroup.getByRole('button', { name: 'Uzaklaştır', exact: true })).toBeVisible();
  await expect(zoomGroup.getByRole('button', { name: 'Yakınlaştır', exact: true })).toBeVisible();
  await expect(zoomGroup.getByRole('button', { name: 'Sayfayı veya içeriği sığdır', exact: true })).toBeVisible();

  // Test zoom button interaction
  await zoomGroup.getByRole('button', { name: 'Yakınlaştır', exact: true }).click();
  await expect(zoomGroup.locator('.canvas-tool-btn.tabular-nums')).toContainText('%');

  // Return to library, then go home and test mobile viewport
  await page.getByRole('button', { name: 'Defterler alanına dön' }).click();
  await page.getByRole('button', { name: 'Başlangıç', exact: true }).click();

  // Switch to mobile viewport
  await page.setViewportSize({ width: 393, height: 852 });
  await page.getByRole('button', { name: 'Yeni tuval', exact: true }).click();

  const mobileBar = page.locator('.canvas-bar');
  await expect(mobileBar).toBeVisible();

  // Verify mobile bar is visible and does not cause horizontal page overflow
  const hasNoHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(hasNoHorizontalOverflow).toBe(true);
});
