import { test, expect, type Page } from '@playwright/test';

function localIsoOffset(daysOffset: number): string {
  const now = new Date();
  const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysOffset);
  const y = String(dt.getFullYear()).padStart(4, '0');
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function start(page: Page) {
  await page.addInitScript(() => localStorage.setItem('ivory:edit-mode-v2', 'raw'));
  await page.goto('/personal.html');
  await page.getByRole('button', { name: 'Cihazda çalışma alanı oluştur' }).click();
  await expect(page.locator('.personal-home')).toBeVisible();
}

async function openPayments(page: Page) {
  await page.getByRole('button', { name: 'Ödemeler', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ödemeler', exact: true })).toBeVisible();
}

async function openNewPaymentDialog(page: Page) {
  const newBtn = page.getByRole('button', { name: 'Yeni Ödeme', exact: true });
  await newBtn.click();
  await expect(page.getByRole('dialog', { name: 'Yeni ödeme' })).toBeVisible();
}

test('creates monthly subscription with 3-field quick flow and keeps Detaylar collapsed', async ({ page }) => {
  await start(page);
  await openPayments(page);
  await openNewPaymentDialog(page);

  const dialog = page.getByRole('dialog', { name: 'Yeni ödeme' });
  const detailsBtn = dialog.getByRole('button', { name: 'Detaylar', exact: true });
  await expect(detailsBtn).toHaveAttribute('aria-expanded', 'false');
  await expect(dialog.locator('#plan-category-input')).toHaveCount(0);

  await dialog.locator('#plan-name-input').fill('Netflix');
  await dialog.locator('#plan-amount-input').fill('199,90');
  await dialog.locator('#plan-due-date').fill(localIsoOffset(10));
  await dialog.getByRole('button', { name: 'Ödemeyi ekle', exact: true }).click();

  await expect(dialog).toBeHidden();
  await expect(page.locator('.payment-row').filter({ hasText: 'Netflix' })).toBeVisible();
  await expect(page.locator('.payments-kpi-card').filter({ hasText: 'Aylık Sabit Yük' }).locator('.payments-kpi-value')).toContainText('199,90');

  await page.reload();
  await openPayments(page);
  await expect(page.locator('.payment-row').filter({ hasText: 'Netflix' })).toBeVisible();
});

test('one-off expense does not inflate monthly fixed burden', async ({ page }) => {
  await start(page);
  await openPayments(page);

  // Add monthly subscription: ₺200,00
  await openNewPaymentDialog(page);
  let dialog = page.getByRole('dialog', { name: 'Yeni ödeme' });
  await dialog.locator('#plan-name-input').fill('Spotify');
  await dialog.locator('#plan-amount-input').fill('200,00');
  await dialog.locator('#plan-due-date').fill(localIsoOffset(12));
  await dialog.getByRole('button', { name: 'Ödemeyi ekle', exact: true }).click();
  await expect(dialog).toBeHidden();

  const burdenCard = page.locator('.payments-kpi-card').filter({ hasText: 'Aylık Sabit Yük' }).locator('.payments-kpi-value');
  await expect(burdenCard).toContainText('200,00');

  // Add one-off expense: ₺1.500,00
  await openNewPaymentDialog(page);
  dialog = page.getByRole('dialog', { name: 'Yeni ödeme' });
  await dialog.locator('#plan-name-input').fill('Klavye Tamiri');
  await dialog.locator('#plan-amount-input').fill('1500,00');
  await dialog.locator('#plan-due-date').fill(localIsoOffset(5));
  await dialog.getByRole('group', { name: 'Ödeme sıklığı' }).getByRole('button', { name: 'Tek Sefer', exact: true }).click();
  await dialog.getByRole('button', { name: 'Ödemeyi ekle', exact: true }).click();
  await expect(dialog).toBeHidden();

  await expect(page.locator('.payment-row').filter({ hasText: 'Klavye Tamiri' })).toBeVisible();
  await expect(burdenCard).toContainText('200,00');
});

test('installment plan renders 5/6 badge and marking paid completes it', async ({ page }) => {
  await start(page);
  await openPayments(page);
  await openNewPaymentDialog(page);

  const dialog = page.getByRole('dialog', { name: 'Yeni ödeme' });
  await dialog.locator('#plan-name-input').fill('Telefon Taksiti');
  await dialog.locator('#plan-amount-input').fill('2500');
  await dialog.locator('#plan-due-date').fill(localIsoOffset(2));
  await dialog.getByRole('button', { name: 'Detaylar', exact: true }).click();
  await dialog.locator('#plan-inst-paid').fill('5');
  await dialog.locator('#plan-inst-total').fill('6');
  await dialog.getByRole('button', { name: 'Ödemeyi ekle', exact: true }).click();
  await expect(dialog).toBeHidden();

  const row = page.locator('.payment-row').filter({ hasText: 'Telefon Taksiti' });
  await expect(row).toBeVisible();
  await expect(row.locator('.payment-badge').filter({ hasText: '5/6' })).toBeVisible();

  await row.getByRole('button', { name: 'Telefon Taksiti ödendi olarak işaretle' }).click();
  // Active filter hides completed plan
  await expect(page.locator('.payment-row').filter({ hasText: 'Telefon Taksiti' })).toHaveCount(0);

  await page.getByRole('group', { name: 'Durum filtresi' }).getByRole('button', { name: 'Tamamlanan', exact: true }).click();
  const completedRow = page.locator('.payment-row').filter({ hasText: 'Telefon Taksiti' });
  await expect(completedRow).toBeVisible();
  await expect(completedRow.locator('.payment-badge').filter({ hasText: '6/6' })).toBeVisible();
  await expect(completedRow.locator('.payment-badge').filter({ hasText: 'Tamamlandı' })).toBeVisible();
});

test('home alert strip shows color-coded urgency classes and supports 1-click paid + Undo', async ({ page }) => {
  await start(page);
  await openPayments(page);

  const items = [
    { name: 'Geciken Fatura', amount: '150', offset: -2, expectedUrgency: 'overdue' },
    { name: 'Kritik Kira', amount: '1000', offset: 1, expectedUrgency: 'critical' },
    { name: 'Yaklaşan İnternet', amount: '400', offset: 5, expectedUrgency: 'upcoming' },
  ];

  for (const item of items) {
    await openNewPaymentDialog(page);
    const dialog = page.getByRole('dialog', { name: 'Yeni ödeme' });
    await dialog.locator('#plan-name-input').fill(item.name);
    await dialog.locator('#plan-amount-input').fill(item.amount);
    await dialog.locator('#plan-due-date').fill(localIsoOffset(item.offset));
    await dialog.getByRole('button', { name: 'Ödemeyi ekle', exact: true }).click();
    await expect(dialog).toBeHidden();
  }

  // Navigate to Home (Başlangıç)
  await page.getByRole('button', { name: 'Başlangıç', exact: true }).click();
  const strip = page.locator('.payments-strip');
  await expect(strip).toBeVisible();

  for (const item of items) {
    const stripRow = strip.locator('.payment-strip-row').filter({ hasText: item.name });
    await expect(stripRow).toBeVisible();
    await expect(stripRow).toHaveClass(new RegExp(`\\bis-${item.expectedUrgency}\\b`));
    await expect(stripRow).toHaveAttribute('data-urgency', item.expectedUrgency);
  }

  // Verify overdue row is sorted first
  await expect(strip.locator('.payment-strip-row').first()).toContainText('Geciken Fatura');

  // 1-click Ödendi on overdue item
  await strip.getByRole('button', { name: 'Geciken Fatura ödendi olarak işaretle' }).click();
  const undoToast = page.getByTestId('payment-undo-toast');
  await expect(undoToast).toBeVisible();
  await expect(undoToast).toContainText('Geciken Fatura');
  await expect(strip.locator('.payment-strip-row').filter({ hasText: 'Geciken Fatura' })).toHaveCount(0);

  // Immediately click Geri Al
  await undoToast.getByRole('button', { name: 'Geri Al', exact: true }).click();
  await expect(undoToast).toBeHidden();

  // Plan is restored to the alert strip cleanly with overdue class
  const restoredRow = strip.locator('.payment-strip-row').filter({ hasText: 'Geciken Fatura' });
  await expect(restoredRow).toBeVisible();
  await expect(restoredRow).toHaveClass(/\bis-overdue\b/);

  // Verify the undone entry was also removed from Geçmiş
  await openPayments(page);
  await page.getByRole('tab', { name: 'Geçmiş' }).click();
  await expect(page.getByText('Henüz ödeme kaydı yok')).toBeVisible();
});

test('yearly summary displays 12-month bar chart and monthly calendar with projections', async ({ page }) => {
  await start(page);
  await openPayments(page);

  await openNewPaymentDialog(page);
  const dialog = page.getByRole('dialog', { name: 'Yeni ödeme' });
  await dialog.locator('#plan-name-input').fill('YouTube Premium');
  await dialog.locator('#plan-amount-input').fill('119,99');
  await dialog.locator('#plan-due-date').fill(localIsoOffset(1));
  await dialog.getByRole('button', { name: 'Ödemeyi ekle', exact: true }).click();
  await expect(dialog).toBeHidden();

  // Mark paid so actual spend appears in the yearly chart
  await page.locator('.payment-row').filter({ hasText: 'YouTube Premium' }).getByRole('button', { name: 'YouTube Premium ödendi olarak işaretle' }).click();
  await expect(page.getByTestId('payment-undo-toast')).toBeVisible();

  await page.getByRole('tab', { name: /Yıllık & Takvim/ }).click();

  const currentYear = String(new Date().getFullYear());
  await expect(page.getByRole('heading', { name: `${currentYear} Yıllık Harcama Özeti` })).toBeVisible();

  const chartPanel = page.locator('.payments-chart-panel');
  await expect(chartPanel).toBeVisible();
  await expect(chartPanel.locator('.payments-chart-col')).toHaveCount(12);
  await expect(chartPanel).toContainText('119,99');

  const calPanel = page.locator('.payments-calendar-panel');
  await expect(calPanel).toBeVisible();
  await expect(calPanel.locator('.payments-cal-cell:not(.is-empty)').first()).toBeVisible();
  await expect(calPanel.locator('.payments-cal-dot.is-paid')).toBeVisible();
});

test('imports Ivory Assistant v3 and v1 data.json files cleanly', async ({ page }) => {
  await start(page);
  await openPayments(page);

  const v3Sample = {
    schemaVersion: 3,
    subscriptions: [
      {
        id: 'sub-v3-openai',
        name: 'ChatGPT Plus',
        amountMinor: 2000,
        currency: 'USD',
        cadence: 'monthly',
        nextPaymentDate: localIsoOffset(4),
        scheduleAnchorDay: 15,
        status: 'active',
        logoRef: 'openai',
        category: 'Yazılım',
        createdAt: 1700000000000,
        updatedAt: 1700000000000,
      },
    ],
    payments: [
      {
        id: 'pay-v3-1',
        subscriptionId: 'sub-v3-openai',
        subscriptionName: 'ChatGPT Plus',
        amountMinor: 2000,
        currency: 'USD',
        paidAt: localIsoOffset(-3),
        note: 'Kasım ödemesi',
        createdAt: 1700000000000,
      },
    ],
  };

  const fileInput = page.locator('.payments-view input[type="file"]');
  await fileInput.setInputFiles({
    name: 'data-v3.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(v3Sample), 'utf-8'),
  });

  await expect(page.locator('.payment-row').filter({ hasText: 'ChatGPT Plus' })).toBeVisible();

  // Also import a legacy v1 file with decimal `amount`
  const v1Sample = {
    subscriptions: [
      {
        id: 'sub-v1-spotify',
        name: 'Spotify Duo',
        amount: 79.99,
        currency: 'TRY',
        cadence: 'monthly',
        nextPaymentDate: localIsoOffset(6),
        status: 'active',
        logoRef: 'spotify',
      },
    ],
    payments: [
      {
        id: 'pay-v1-1',
        subscriptionId: 'sub-v1-spotify',
        subscriptionName: 'Spotify Duo',
        amount: 79.99,
        currency: 'TRY',
        paidAt: localIsoOffset(-10),
        note: 'Eski v1 kaydı',
      },
    ],
  };

  await fileInput.setInputFiles({
    name: 'data-v1.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(v1Sample), 'utf-8'),
  });

  await expect(page.locator('.payment-row').filter({ hasText: 'Spotify Duo' })).toBeVisible();
  await expect(page.locator('.payment-row').filter({ hasText: 'Spotify Duo' })).toContainText('79,99');

  await page.getByRole('tab', { name: 'Geçmiş' }).click();
  await expect(page.locator('.payment-history-row').filter({ hasText: 'ChatGPT Plus' })).toBeVisible();
  await expect(page.locator('.payment-history-row').filter({ hasText: 'Spotify Duo' })).toBeVisible();
  await expect(page.locator('.payment-history-row').filter({ hasText: 'Eski v1 kaydı' })).toBeVisible();
});

test('full device backup and restore preserves payment plans and payment entries', async ({ page }) => {
  await start(page);
  await openPayments(page);

  await openNewPaymentDialog(page);
  const dialog = page.getByRole('dialog', { name: 'Yeni ödeme' });
  await dialog.locator('#plan-name-input').fill('iCloud+ 200GB');
  await dialog.locator('#plan-amount-input').fill('49,99');
  await dialog.locator('#plan-due-date').fill(localIsoOffset(2));
  await dialog.getByRole('button', { name: 'Ödemeyi ekle', exact: true }).click();
  await expect(dialog).toBeHidden();

  // Record a payment so entries are also included in backup
  await page.locator('.payment-row').filter({ hasText: 'iCloud+ 200GB' }).getByRole('button', { name: 'iCloud+ 200GB ödendi olarak işaretle' }).click();
  await expect(page.getByTestId('payment-undo-toast')).toBeVisible();

  // Open settings and download full backup
  await page.getByRole('button', { name: 'Ayarlar', exact: true }).click();
  const settingsDialog = page.getByRole('dialog', { name: 'Ayarlar' });
  await expect(settingsDialog).toBeVisible();
  await settingsDialog.getByRole('tab', { name: /Depolama/ }).click();

  const downloadPromise = page.waitForEvent('download');
  await settingsDialog.getByRole('button', { name: 'Tam cihaz yedeği al' }).click();
  const download = await downloadPromise;
  const backupPath = await download.path();
  expect(backupPath).toBeTruthy();

  // Close settings and verify restoring into a fresh workspace (clean browser context)
  const fs = await import('node:fs/promises');
  const backupBytes = await fs.readFile(backupPath!);

  const freshContext = await page.context().browser()!.newContext();
  const freshPage = await freshContext.newPage();
  try {
    await freshPage.goto('/personal.html');
    const restoreBtn = freshPage.getByRole('button', { name: 'Yedekten aç' });
    await expect(restoreBtn).toBeVisible();

    const chooserPromise = freshPage.waitForEvent('filechooser');
    await restoreBtn.click();
    const chooser = await chooserPromise;
    await chooser.setFiles({
      name: download.suggestedFilename() || 'ivory-backup.json',
      mimeType: 'application/json',
      buffer: backupBytes,
    });

    await expect(freshPage.locator('.personal-home')).toBeVisible();
    await openPayments(freshPage);
    await expect(freshPage.locator('.payment-row').filter({ hasText: 'iCloud+ 200GB' })).toBeVisible();
    await expect(freshPage.locator('.payment-row').filter({ hasText: 'iCloud+ 200GB' })).toContainText('49,99');

    await freshPage.getByRole('tab', { name: 'Geçmiş' }).click();
    await expect(freshPage.locator('.payment-history-row').filter({ hasText: 'iCloud+ 200GB' })).toBeVisible();
  } finally {
    await freshContext.close();
  }
});

test('clicking Öde toggles to Ödendi and clicking Ödendi again rolls back payment without adding duplicate spend', async ({ page }) => {
  await start(page);
  await openPayments(page);

  await openNewPaymentDialog(page);
  const dialog = page.getByRole('dialog', { name: 'Yeni ödeme' });
  await dialog.locator('#plan-name-input').fill('Netflix');
  await dialog.locator('#plan-amount-input').fill('229,99');
  await dialog.locator('#plan-due-date').fill(localIsoOffset(1));
  await dialog.getByRole('button', { name: 'Ödemeyi ekle', exact: true }).click();
  await expect(dialog).toBeHidden();

  const row = page.locator('.payment-row').filter({ hasText: 'Netflix' });
  await expect(row).toBeVisible();

  // First click: Öde -> Ödendi
  const payBtn = row.getByRole('button', { name: 'Netflix ödendi olarak işaretle' });
  await expect(payBtn).toHaveText(/Öde/);
  await payBtn.click();

  const rollbackBtn = row.getByRole('button', { name: 'Netflix ödemesini geri al' });
  await expect(rollbackBtn).toBeVisible();
  await expect(rollbackBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(rollbackBtn).toHaveText(/Ödendi/);

  // Second click: Ödendi -> rolls back (no duplicate payment!)
  await rollbackBtn.click();
  await expect(row.getByRole('button', { name: 'Netflix ödendi olarak işaretle' })).toBeVisible();

  // Verify Geçmiş has 0 records
  await page.getByRole('tab', { name: 'Geçmiş' }).click();
  await expect(page.getByText('Henüz ödeme kaydı yok')).toBeVisible();

  // Verify Table and Grid view switching + Sort control work
  await page.getByRole('tab', { name: 'Ödemeler' }).click();
  await page.getByRole('button', { name: 'Tablo' }).click();
  await expect(page.locator('.payments-table')).toBeVisible();
  await expect(page.locator('.payments-table')).toContainText('Netflix');

  await page.getByRole('button', { name: 'Kartlar' }).click();
  await expect(page.locator('.payments-grid .payment-card').filter({ hasText: 'Netflix' })).toBeVisible();

  await page.getByLabel('Sıralama').selectOption('name');
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(page.locator('.payment-row').filter({ hasText: 'Netflix' })).toBeVisible();
});

test('window settings tabs, manual save toast auto-hide, profile SVG chart, and canvas HUD zoom work', async ({ page }) => {
  await start(page);

  // 1. Sidebar bottom-left "Pencere ayarları" opens tabbed settings dialog
  await page.getByRole('button', { name: 'Pencere ayarları' }).click();
  const settingsDialog = page.getByRole('dialog', { name: 'Ayarlar' });
  await expect(settingsDialog).toBeVisible();
  await expect(settingsDialog.getByRole('tab', { name: 'Genel & Pencere' })).toBeVisible();
  await expect(settingsDialog.getByRole('tab', { name: 'Editör & Görünüm' })).toBeVisible();
  await expect(settingsDialog.getByRole('tab', { name: 'Tuval & Kalem' })).toBeVisible();
  await expect(settingsDialog.getByRole('tab', { name: 'Depolama & Eşitleme' })).toBeVisible();
  await expect(settingsDialog.getByRole('tab', { name: 'Ödemeler & Kurlar' })).toBeVisible();
  await settingsDialog.getByRole('button', { name: 'Pencereyi kapat' }).click();
  await expect(settingsDialog).toBeHidden();

  // 2. Topbar "Şimdi kaydet" triggers toast and auto-hides cleanly (never stuck on "dosya yazılıyor")
  await page.getByRole('button', { name: 'Şimdi kaydet' }).click();
  const saveToast = page.locator('.personal-save-toast').first();
  await expect(saveToast).toContainText('Cihaza kaydedildi');
  await expect(saveToast).not.toContainText('dosya yazılıyor');
  await expect(saveToast).not.toHaveClass(/is-visible/, { timeout: 4000 });

  // 3. Profile view renders sharp switch and interactive SVG weekly chart
  await page.getByRole('button', { name: 'Profil', exact: true }).click();
  await expect(page.getByRole('switch', { name: /Çalışma sürelerimi hatırla/ })).toBeVisible();
  await expect(page.locator('svg[role="img"]')).toBeVisible();

  // 4. Canvas HUD exposes explicit zoom buttons and zooms in above 100%
  await page.getByRole('button', { name: 'Başlangıç', exact: true }).click();
  await page.getByRole('button', { name: 'Yeni tuval' }).click();
  const hud = page.locator('.ivory-canvas-hud');
  await expect(hud).toBeVisible();
  await expect(hud.getByRole('button', { name: 'Uzaklaştır', exact: true })).toBeVisible();
  await expect(hud.getByRole('button', { name: 'Sayfayı veya içeriği sığdır', exact: true })).toBeVisible();
  await hud.getByRole('button', { name: 'Yakınlaştır', exact: true }).click();
  await expect(hud).toContainText('120%');
});
