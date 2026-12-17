import { test, expect, resetCloud, signIn, seedLocal, openLibrary, dialogs } from './helpers.js';

// Dialog lokasi diganti berkas di OPFS (handle asli yang bisa disimpan di IndexedDB); __picks menghitung pemanggilannya.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__picks = 0;
    window.showSaveFilePicker = async ({ suggestedName }) => {
      window.__picks++;
      return (await navigator.storage.getDirectory()).getFileHandle(suggestedName, { create: true });
    };
  });
});

const saveMenu = (page) => page.getByRole('button', { name: 'Simpan', exact: true }).first();
const fileItem = (page) => page.getByRole('menuitem', { name: /Sebagai berkas \.sop/ });
const readOpfs = (page, name) =>
  page.evaluate(async (n) => (await (await (await navigator.storage.getDirectory()).getFileHandle(n)).getFile()).text(), name);

test('setelah muat ulang, Simpan sebagai berkas menimpa berkas yang sama tanpa memilih lokasi', async ({ page }) => {
  await resetCloud();
  await signIn(page);
  await seedLocal(page, [{ id: 'h1', name: 'SOP Berkas' }]);
  const pane = await openLibrary(page);
  await pane.locator('.list li', { hasText: 'SOP Berkas' }).locator('.main').click();
  await expect(dialogs(page)).toHaveCount(0);

  await saveMenu(page).click();
  await expect(fileItem(page)).toContainText('Pilih lokasi');
  await fileItem(page).click();
  await expect.poll(() => page.evaluate(() => window.__picks)).toBe(1);
  await expect(page.locator('.brand small').first()).toHaveText('Pustaka Lokal · SOP-SOP-Berkas.sop');

  await page.reload();
  await page.locator('.signin-gate').waitFor({ state: 'detached' });
  await saveMenu(page).click();
  await expect(fileItem(page)).toContainText('Timpa SOP-SOP-Berkas.sop');

  await page.keyboard.press('Escape');
  await page.evaluate(async () => {
    const { app } = await import('/sop-editor/src/lib/store.svelte.js');
    app.doc.header.namaSop = 'SOP Berkas Diubah';
  });
  await saveMenu(page).click();
  await fileItem(page).click();
  await expect.poll(() => readOpfs(page, 'SOP-SOP-Berkas.sop')).toContain('SOP Berkas Diubah');
  expect(await page.evaluate(() => window.__picks)).toBe(0);
});
