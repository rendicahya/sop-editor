import { test, expect, resetCloud, signIn, seedLocal, openLibrary, top, dialogs } from './helpers.js';

const subtitle = (page) => page.locator('header.topbar .brand small');
const tab = (page, name) => page.locator('.doc-tab', { hasText: name });

/** Membuka SOP `name` dari Pustaka (tab 'Lokal' atau 'Daring') lewat pratinjau. */
async function openFrom(page, where, name) {
  const pane = await openLibrary(page, where);
  const row = pane.locator('.list > li', { hasText: name }).first();
  await row.hover();
  await row.getByRole('button', { name: 'Pratinjau' }).click();
  await top(page).getByRole('button', { name: 'Buka di tab' }).click();
  await expect(dialogs(page)).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await resetCloud();
  await signIn(page);
});

test('subjudul di kepala menunjukkan tempat SOP aktif tersimpan', async ({ page }) => {
  // Belum ada SOP terbuka: tanpa subjudul. SOP baru: belum pernah disimpan.
  await expect(page.getByText('Buat SOP baru, buka berkas')).toBeVisible();
  await expect(subtitle(page)).toHaveCount(0);
  await page.locator('header.topbar').getByRole('button', { name: 'Baru' }).click();
  await expect(subtitle(page)).toHaveText('Belum pernah disimpan');

  await seedLocal(page, [{ id: 'l1', name: 'SOP Lokal' }]);
  await page.evaluate(async () => {
    const F = await import('/sop-editor/src/lib/faculty.svelte.js');
    const M = await import('/sop-editor/src/lib/model.js');
    const doc = M.emptyDocument();
    doc.header.namaSop = 'SOP Daring';
    await F.uploadSop(doc, 'SOP Daring');
  });

  await openFrom(page, 'Lokal', 'SOP Lokal');
  await expect(subtitle(page)).toHaveText('Pustaka Lokal');

  await openFrom(page, 'Daring', 'SOP Daring');
  await expect(subtitle(page)).toHaveText('Pustaka Daring');
  // Tab lain memakai teks yang sama sebagai tooltip.
  await expect(tab(page, 'SOP Lokal')).toHaveAttribute('title', 'Pustaka Lokal');

  await tab(page, 'SOP Lokal').click();
  await expect(subtitle(page)).toHaveText('Pustaka Lokal');

  // Tanpa SOP terbuka, subjudul hilang.
  const close = page.locator('.doc-tab button.close');
  while (await close.count()) await close.first().click();
  await expect(subtitle(page)).toHaveCount(0);
});
