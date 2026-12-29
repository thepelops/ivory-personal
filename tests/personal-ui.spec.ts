import { test, expect } from '@playwright/test';

async function start(page: import('@playwright/test').Page) {
  await page.addInitScript(() => localStorage.setItem('ivory:edit-mode-v2', 'raw'));
  await page.goto('/personal.html');
  await page.getByRole('button', { name: 'Cihazda çalışma alanı oluştur' }).click();
  await expect(page.getByRole('heading', { name: /^(Günaydın|İyi günler|İyi akşamlar|İyi geceler)\./ })).toBeVisible();
}

test('personal workspace starts empty offline, edits and reloads without server or sample data', async ({ page }) => {
  const api: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/')) api.push(request.url()); });
  await start(page);
  await expect(page.getByText('Henüz bir şey yok')).toBeVisible();
  await page.getByRole('button', { name: 'Yeni not', exact: true }).first().click();
  await page.getByRole('textbox', { name: 'Not Başlığı', exact: true }).fill('Yerel Türkçe not');
  await expect(page.getByRole('textbox', { name: 'Not Başlığı', exact: true })).toHaveValue('Yerel Türkçe not');
  await page.getByPlaceholder(/^Bir şeyler yaz/).fill('İşler\n- [ ] Kalıcı kayıt');
  await page.getByRole('button', { name: 'Kaydet', exact: true }).click();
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
  await page.getByRole('button', { name: 'Ayarlar', exact: true }).click();
  const settingsDialog = page.getByRole('dialog', { name: 'Ayarlar' });
  await expect(settingsDialog).toBeVisible();
  await settingsDialog.getByRole('button', { name: 'Açık', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-color-mode', 'light');
  await page.keyboard.press('Escape');
  await page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name: 'Defterler', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Yeni defter', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-color-mode', 'light');
  await expect(page.getByRole('button', { name: /yönetici|oturum|davet/i })).toHaveCount(0);
});

test('mobile separates list and editor and has no page overflow', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await start(page);
  await page.getByRole('button', { name: 'Yeni not', exact: true }).first().click();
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
  await page.getByRole('button', { name: 'Yeni not', exact: true }).first().click();
  await page.getByRole('textbox', { name: 'Not Başlığı', exact: true }).fill('Birinci');
  await page.getByPlaceholder(/^Bir şeyler yaz/).fill('Birinci metin');
  await page.getByRole('button', { name: 'Yeni not', exact: true }).first().click();
  await page.getByRole('textbox', { name: 'Not Başlığı', exact: true }).fill('İkinci');
  await page.getByRole('button', { name: 'Birinci', exact: true }).click();
  await expect(page.getByPlaceholder(/^Bir şeyler yaz/)).toHaveValue('Birinci metin');
  await page.getByPlaceholder(/^Bir şeyler yaz/).fill('Birinci metin + son');
  await page.getByRole('button', { name: 'Birinci işlemleri' }).click();
  await page.getByRole('menuitem', { name: 'Çöp kutusuna taşı' }).click();
  await page.getByRole('button', { name: 'Çöp kutusu', exact: true }).click();
  await page.getByRole('button', { name: 'Geri yükle', exact: true }).click();
  await page.getByRole('button', { name: 'Notlar', exact: true }).click();
  await page.getByRole('button', { name: 'Birinci', exact: true }).click();
  await expect(page.getByPlaceholder(/^Bir şeyler yaz/)).toHaveValue('Birinci metin + son');
});

test('failed local save retains the draft through sync and can be retried', async ({ page }) => {
  await start(page); await page.getByRole('button', { name: 'Yeni not', exact: true }).first().click();
  await page.evaluate(async () => {
    const { LocalStore } = await import('/src/personal/workspace/local.ts');
    const original = LocalStore.prototype.put;
    (window as any).restorePersonalWrites = () => { LocalStore.prototype.put = original; };
    LocalStore.prototype.put = async function(files: any[]) { if (files.some(f => f.path.startsWith('records/'))) throw new Error('Disk dolu'); return original.call(this, files); };
  });
  await page.getByPlaceholder(/^Bir şeyler yaz/).fill('KAYBOLMAMALI');
  await page.getByRole('button', { name: 'Kaydet', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(/Kayıt başarısız|Kaydedilemeyen taslak korunuyor/);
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
  await page.getByRole('button', { name: 'Gizli not işlemleri' }).click();
  await page.getByRole('menuitem', { name: 'Çöp kutusuna taşı' }).click();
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
  await page.getByRole('button', { name: 'Kaydet', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Kilidi aç', exact: true })).toBeVisible();
  await expect(page.getByPlaceholder(/^Bir şeyler yaz/)).toHaveCount(0);
});

test('personal lock dialog discloses immutable earlier plaintext revisions', async ({ page }) => {
  await start(page); await page.getByRole('button', { name: 'Yeni not', exact: true }).first().click();
  await page.getByRole('button', { name: 'Not özetini aç', exact: true }).click();
  await page.getByRole('button', { name: 'Şifre ile Koru', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Not kilidi' })).toContainText('Önceki dosya sürümleri düz metin kalabilir');
});

test('editorial Mora/Fildişi chrome keeps controlled radii, accent top rule, and readable button contrast', async ({ page }) => {
  await start(page);

  await page.getByRole('banner').getByRole('button', { name: 'Yerel Wi-Fi Eşitleme', exact: true }).click();
  const lanDialog = page.getByRole('dialog', { name: 'Cihazları Eşitle' });
  await expect(lanDialog).toBeVisible();
  const lanDialogStyles = await lanDialog.evaluate(el => {
    const s = getComputedStyle(el);
    return { radius: s.borderRadius, borderTopWidth: s.borderTopWidth };
  });
  expect(['4px', '8px', '10px']).toContain(lanDialogStyles.radius);
  expect(lanDialogStyles.borderTopWidth).toBe('2px');

  const generateBtn = lanDialog.getByRole('button', { name: /Aktarım Kodu Oluştur|Şifreli Aktarım Paketini Oluştur/ });
  const btnMetrics = await generateBtn.evaluate(el => {
    const s = getComputedStyle(el);
    const parseRgb = (raw: string) => {
      const m = raw.match(/\d+(\.\d+)?/g);
      return m ? m.slice(0, 3).map(Number) : [0, 0, 0];
    };
    const lum = ([r, g, b]: number[]) => {
      const [lr, lg, lb] = [r, g, b].map(c => {
        const v = c / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
    };
    const l1 = lum(parseRgb(s.backgroundColor));
    const l2 = lum(parseRgb(s.color));
    const contrast = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    return { radius: s.borderRadius, contrast };
  });
  expect(['2px', '4px', '8px', '10px']).toContain(btnMetrics.radius);
  expect(btnMetrics.contrast).toBeGreaterThanOrEqual(4.5);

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
  expect(['8px', '10px']).toContain(await palette.evaluate(el => getComputedStyle(el).borderRadius));
  await palette.getByRole('button', { name: 'Arama menüsünü kapat' }).click();

  await page.getByRole('button', { name: 'Görevler', exact: true }).click();
  const kanbanBoardCard = page.locator('.studio-kanban h3').first().locator('..').locator('..');
  await expect(kanbanBoardCard).toBeVisible();
  expect(['0px', '4px', '8px', '10px']).toContain(await kanbanBoardCard.evaluate(el => getComputedStyle(el).borderRadius));
});

test('notebook creation modal creates a notebook with selected cover color and paper', async ({ page }) => {
  await start(page);
  await page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name: 'Defterler', exact: true }).click();
  await page.getByRole('button', { name: 'Yeni defter', exact: true }).click();

  const modal = page.getByRole('dialog', { name: 'Yeni defter' });
  await expect(modal).toBeVisible();
  await modal.getByPlaceholder('Örn. Biyoloji ders notları').fill('Botanik Günlüğü');
  await modal.getByRole('button', { name: 'Adaçayı', exact: true }).click();
  await modal.getByRole('radio', { name: 'Kareli', exact: true }).click();

  await modal.getByRole('button', { name: 'Defter Oluştur', exact: true }).click();
  await page.getByRole('button', { name: 'Defterlere dön' }).click();
  const createdVolume = page.locator('.notebook-grid .notebook-volume').first();
  await expect(createdVolume.locator('.notebook-cover-title')).toHaveText('Botanik Günlüğü');
  await expect(createdVolume.locator('.notebook-cover-meta')).toHaveText('IVORY · KARELİ');
});

test('ambient sound panel fits standard desktop viewports without bottom clipping', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await start(page);
  await page.getByRole('button', { name: 'Ortam seslerini aç' }).click();

  const panel = page.getByRole('dialog', { name: 'Ortam sesleri' });
  await expect(panel).toBeVisible();

  const metrics = await panel.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return {
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      panelBottom: rect.bottom,
      viewportHeight: window.innerHeight,
    };
  });

  expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight + 1);
  expect(metrics.panelBottom).toBeLessThanOrEqual(metrics.viewportHeight);

  const backdropStyle = await page.locator('.studio-sound-backdrop').evaluate(el => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, backdropFilter: s.backdropFilter, pointerEvents: s.pointerEvents };
  });
  expect(backdropStyle.bg).toBe('rgba(0, 0, 0, 0)');
  expect(backdropStyle.backdropFilter).toBe('none');
  expect(backdropStyle.pointerEvents).toBe('none');
});

test('settings font picker cards have compact spacing without extra label margins', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Ayarlar', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Ayarlar' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('tab', { name: 'Editör ve Defter', exact: true }).click();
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

test('canvas toolbar provides direct drawing tools, ink colors, shape/insert/more popovers, and HUD zoom controls', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Yeni tuval', exact: true }).click();
  await page.getByRole('dialog', { name: 'Yeni tuval' }).getByRole('button', { name: 'Tuval oluştur', exact: true }).click();

  const bar = page.getByRole('toolbar', { name: 'Tuval araç çubuğu' });
  await expect(bar).toBeVisible();

  // Core tools in drawing group
  const drawGroup = bar.getByRole('group', { name: 'Çizim araçları' });
  await expect(drawGroup.getByRole('button', { name: 'İnce uç', exact: true })).toBeVisible();
  await expect(drawGroup.getByRole('button', { name: 'Tükenmez', exact: true })).toBeVisible();
  await expect(drawGroup.getByRole('button', { name: 'Dolma kalem', exact: true })).toBeVisible();
  await expect(drawGroup.getByRole('button', { name: 'Kurşun kalem', exact: true })).toBeVisible();
  await expect(drawGroup.getByRole('button', { name: 'Fırça', exact: true })).toBeVisible();
  await expect(drawGroup.getByRole('button', { name: 'Fosforlu kalem', exact: true })).toBeVisible();
  await expect(drawGroup.getByRole('button', { name: 'Silgi', exact: true })).toBeVisible();
  await expect(drawGroup.getByRole('button', { name: 'Seç ve taşı', exact: true })).toBeVisible();
  await expect(drawGroup.getByRole('button', { name: 'Şekiller ve cetvel', exact: true })).toBeVisible();

  // Silgi cursor verification
  await drawGroup.getByRole('button', { name: 'Silgi', exact: true }).click();
  const drawingCanvas = page.locator('canvas[aria-label="Tuval çizim yüzeyi"]');
  await expect(drawingCanvas).toHaveClass(/cursor-eraser/);
  await expect(drawingCanvas).not.toHaveClass(/cursor-not-allowed/);

  // Ink colors & color studio
  const inkGroup = bar.getByRole('group', { name: 'Mürekkep renkleri' });
  await expect(inkGroup.getByRole('button', { name: 'Renk stüdyosu', exact: true })).toBeVisible();

  // Insert & More menus
  await expect(bar.getByRole('button', { name: 'Ekle', exact: true })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Diğer araçlar', exact: true })).toBeVisible();

  // HUD zoom controls
  const hud = page.getByRole('group', { name: 'Tuval durumu' });
  await expect(hud).toBeVisible();
  await expect(hud.getByRole('button', { name: 'Uzaklaştır', exact: true })).toBeVisible();
  await expect(hud.getByRole('button', { name: 'Yakınlaştır', exact: true })).toBeVisible();
  await expect(hud.getByRole('button', { name: 'Sayfayı veya içeriği sığdır', exact: true })).toBeVisible();

  // Theme switch to Fildişi (light) persists
  await page.getByRole('button', { name: 'Ayarlar', exact: true }).click();
  const settingsDialog = page.getByRole('dialog', { name: 'Ayarlar' });
  await expect(settingsDialog).toBeVisible();
  await settingsDialog.getByRole('button', { name: 'Açık', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-color-mode', 'light');
  await page.keyboard.press('Escape');
});

test('notebook reader and mobile canvas integrate unified toolbar with zoom controls and no horizontal overflow', async ({ page }) => {
  await start(page);

  // Create and enter notebook reader
  await page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('button', { name: 'Defterler', exact: true }).click();
  await page.getByRole('button', { name: 'Yeni defter', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Yeni defter' });
  await expect(modal).toBeVisible();
  await modal.getByPlaceholder('Örn. Biyoloji ders notları').fill('Araç Çubuğu Doğrulama Defteri');
  await modal.getByRole('button', { name: 'Defter Oluştur', exact: true }).click();

  // NotebookReader chrome verification
  await expect(page.getByRole('region', { name: 'Araç Çubuğu Doğrulama Defteri defteri' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Defter sayfa kontrolleri' })).toBeVisible();

  // Zoom group inside notebook mode
  const hud = page.getByRole('group', { name: 'Tuval durumu' });
  await expect(hud).toBeVisible();
  await expect(hud.getByRole('button', { name: 'Uzaklaştır', exact: true })).toBeVisible();
  await expect(hud.getByRole('button', { name: 'Yakınlaştır', exact: true })).toBeVisible();
  await expect(hud.getByRole('button', { name: 'Sayfayı veya içeriği sığdır', exact: true })).toBeVisible();

  // Test zoom button interaction
  await hud.getByRole('button', { name: 'Yakınlaştır', exact: true }).click();
  await expect(hud).toContainText('%');

  // Return to library, then go home and test mobile viewport
  await page.getByRole('button', { name: 'Defterlere dön' }).click();
  await page.getByRole('button', { name: 'Başlangıç', exact: true }).click();

  // Switch to mobile viewport
  await page.setViewportSize({ width: 393, height: 852 });
  await page.getByRole('button', { name: 'Yeni tuval', exact: true }).click();
  await page.getByRole('dialog', { name: 'Yeni tuval' }).getByRole('button', { name: 'Tuval oluştur', exact: true }).click();

  const mobileBar = page.getByRole('toolbar', { name: 'Tuval araç çubuğu' });
  await expect(mobileBar).toBeVisible();

  // Verify mobile bar is visible and does not cause horizontal page overflow
  const hasNoHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(hasNoHorizontalOverflow).toBe(true);
});
