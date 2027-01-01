import { test, expect } from '@playwright/test';

async function startWorkspace(page: import('@playwright/test').Page, mode: 'visual' | 'raw') {
  await page.addInitScript((m) => localStorage.setItem('ivory:edit-mode-v2', m), mode);
  await page.goto('/personal.html');
  await page.getByRole('button', { name: 'Cihazda çalışma alanı oluştur' }).click();
  await expect(page.getByRole('heading', { name: /^(Günaydın|İyi günler|İyi akşamlar|İyi geceler)\./ })).toBeVisible();
}

test('visual mode bas-çek toggle for highlight, inline code, link and Ctrl+Z/Ctrl+Shift+Z', async ({ page }) => {
  await startWorkspace(page, 'visual');
  await page.getByRole('button', { name: 'Yeni not', exact: true }).first().click();

  const editor = page.locator('.studio-document-visual-editor');
  const hlBtn = page.getByRole('button', { name: 'Fosforlu Vurgu (Ctrl+Shift+H)' });
  const codeBtn = page.getByRole('button', { name: 'Satır İçi Kod (Ctrl+E)' });

  await editor.click();

  // 1. Highlight toggle ON on empty note -> no fake "vurgu" text!
  await hlBtn.click();
  await expect(hlBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(editor).toHaveText('');
  await page.keyboard.type('onemli');
  await expect(editor.locator('mark')).toHaveText('onemli');

  // Toggle OFF -> continue typing plain text outside <mark>
  await hlBtn.click();
  await expect(hlBtn).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.type(' duz');
  await expect(editor.locator('mark')).toHaveText('onemli');
  await expect(editor).toContainText('onemli duz');

  // 2. Inline code toggle ON -> type -> toggle OFF -> plain continuation
  await codeBtn.click();
  await expect(codeBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(editor.locator('code')).toHaveCount(0);
  await page.keyboard.type('fn()');
  await expect(editor.locator('code')).toHaveText('fn()');

  await codeBtn.click();
  await expect(codeBtn).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.type(' son');
  await expect(editor.locator('code')).toHaveText('fn()');
  await expect(editor).toContainText('fn() son');

  // 3. Ctrl+K opens Link popover inside editor (NOT Command Palette)
  await page.keyboard.press('Control+k');
  const linkDialog = page.getByRole('dialog', { name: 'Bağlantı ekle' });
  await expect(linkDialog).toBeVisible();
  await linkDialog.getByPlaceholder('Örn: Kaynak döküman').fill('Ivory');
  await linkDialog.getByPlaceholder('https://example.com').fill('https://example.com');
  await linkDialog.getByRole('button', { name: 'Ekle', exact: true }).click();
  await expect(linkDialog).toBeHidden();
  await expect(editor.locator('a')).toHaveText('Ivory');
  await expect(editor.locator('a')).toHaveAttribute('href', 'https://example.com');

  // 4. Ctrl+Z undoes link insertion; Ctrl+Shift+Z redoes it
  await page.keyboard.press('Control+z');
  await expect(editor.locator('a')).toHaveCount(0);
  await page.keyboard.press('Control+Shift+z');
  await expect(editor.locator('a')).toHaveText('Ivory');

  // 5. Select text in visual mode and toggle highlight ON then OFF
  await editor.evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node: Text | null;
    while ((node = walker.nextNode() as Text | null)) {
      const idx = (node.textContent || '').indexOf('son');
      if (idx !== -1) {
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + 3);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(range);
        break;
      }
    }
  });
  await hlBtn.click();
  await expect(editor.locator('mark', { hasText: 'son' })).toHaveCount(1);
  await hlBtn.click();
  await expect(editor.locator('mark', { hasText: 'son' })).toHaveCount(0);
});

test('markdown mode bas-çek toggle and Ctrl+Z preserves history across format buttons', async ({ page }) => {
  await startWorkspace(page, 'raw');
  await page.getByRole('button', { name: 'Yeni not', exact: true }).first().click();

  const textarea = page.getByPlaceholder(/^Bir şeyler yaz/);
  const hlBtn = page.getByRole('button', { name: 'Fosforlu Vurgu (Ctrl+Shift+H)' });
  const codeBtn = page.getByRole('button', { name: 'Satır İçi Kod (Ctrl+E)' });

  await textarea.click();
  await hlBtn.click();
  await expect(textarea).toHaveValue('====');

  await page.keyboard.type('not');
  await expect(textarea).toHaveValue('==not==');

  // Toggle OFF jumps cursor past closing == so next text is plain
  await hlBtn.click();
  await page.keyboard.type(' duz');
  await expect(textarea).toHaveValue('==not== duz');

  // Select "duz" and wrap with inline code
  await textarea.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    el.setSelectionRange(8, 11);
  });
  await codeBtn.click();
  await expect(textarea).toHaveValue('==not== `duz`');

  // Ctrl+Z must revert format action cleanly (previously broken by React setContent!)
  await page.keyboard.press('Control+z');
  await expect(textarea).toHaveValue('==not== duz');
});

test('app-level Ctrl+Z restores trashed note when focus is outside inputs', async ({ page }) => {
  await startWorkspace(page, 'visual');
  await page.getByRole('button', { name: 'Yeni not', exact: true }).first().click();
  await page.getByRole('textbox', { name: 'Not Başlığı', exact: true }).fill('Geri Alınacak Not');
  await page.getByRole('button', { name: 'Kaydet', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Cihaza kaydedildi' })).toBeVisible();

  // Delete note via inspector / overflow menu
  await page.getByRole('button', { name: 'Diğer işlemler' }).click();
  await page.getByRole('menuitem', { name: /Çöp/i }).click();
  await expect(page.getByText('Henüz bir şey yok').or(page.getByRole('button', { name: 'Geri Alınacak Not' })).first()).toBeVisible();

  // Press Ctrl+Z outside any input
  await page.locator('body').click({ position: { x: 10, y: 10 } });
  await page.keyboard.press('Control+z');
  await expect(page.getByText(/Geri alındı:/)).toBeVisible();
});
