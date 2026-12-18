import { test, expect, resetCloud, seed, readDoc, signIn, answer } from './helpers.js';

const s = (v) => ({ stringValue: v });
const arr = (...ids) => ({ arrayValue: { values: ids.map(s) } });

/** Membuka dialog Admin pada halaman `page` ('Anggota', 'Grup', ...). */
async function openAdmin(page, name = 'Anggota') {
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  const d = page.locator('dialog[data-help="admin"]');
  await d.locator('nav').getByRole('button', { name }).click();
  return d;
}
const row = (d, email) => d.locator('ul.members > li').filter({ hasText: email });
const menu = (page) => page.locator('.ctx');
const emails = (d) => d.locator('ul.members > li > span').evaluateAll((els) => els.flatMap((e) => e.textContent.match(/^[^\s@]+@(ub\.ac\.id|gmail\.com)/)?.[0] ?? []));

test.beforeEach(async () => {
  await resetCloud();
  await seed('groups/g1', { name: s('Prodi Informatika') });
  await seed('members/ani@ub.ac.id', { role: s('member'), groups: arr('g1') });
  await seed('members/budi@ub.ac.id', { role: s('member') });
  await seed('members/citra@gmail.com', { role: s('admin') });
});

test('menonaktifkan dan mengaktifkan kembali anggota', async ({ page }) => {
  await signIn(page);
  const d = await openAdmin(page);
  await row(d, 'budi@ub.ac.id').getByRole('button', { name: 'Nonaktifkan' }).click();
  await expect(row(d, 'budi@ub.ac.id').locator('.badge-off')).toHaveText('Nonaktif');
  await expect.poll(async () => (await readDoc('members/budi@ub.ac.id')).disabled?.booleanValue).toBe(true);
  // Akun sendiri tidak bisa dinonaktifkan.
  await expect(row(d, 'adm@ub.ac.id').getByRole('button', { name: 'Anda tidak bisa menonaktifkan diri sendiri' })).toHaveAttribute('aria-disabled', 'true');

  await row(d, 'budi@ub.ac.id').getByRole('button', { name: 'Aktifkan kembali' }).click();
  await expect(row(d, 'budi@ub.ac.id').locator('.badge-off')).toHaveCount(0);
  await expect.poll(async () => (await readDoc('members/budi@ub.ac.id')).disabled?.booleanValue).toBe(false);
});

test('akun nonaktif tertahan di layar masuk', async ({ page }) => {
  await seed('members/budi@ub.ac.id', { role: s('member'), disabled: { booleanValue: true } });
  await page.goto('');
  await page.waitForFunction(() => window.__facultyLogin);
  await page.getByRole('button', { name: 'Masuk dengan Google' }).first().waitFor();
  await page.evaluate(() => window.__facultyLogin('budi@ub.ac.id', 'Budi'));
  await expect(page.locator('.signin-gate')).toContainText('dinonaktifkan admin');
});

test('menu klik kanan anggota dan grup', async ({ page }) => {
  await signIn(page);
  const d = await openAdmin(page);
  await row(d, 'budi@ub.ac.id').click({ button: 'right' });
  await expect(menu(page)).toContainText('budi@ub.ac.id');
  await menu(page).getByRole('menuitemcheckbox', { name: 'Admin' }).click();
  await expect(row(d, 'budi@ub.ac.id').locator('select')).toHaveValue('admin');

  await row(d, 'budi@ub.ac.id').click({ button: 'right' });
  await menu(page).getByRole('menuitemcheckbox', { name: 'Prodi Informatika' }).click();
  await expect(row(d, 'budi@ub.ac.id')).toContainText('Prodi Informatika');

  // Akun sendiri: peran dan cabut akses tidak tersedia.
  await row(d, 'adm@ub.ac.id').click({ button: 'right' });
  await expect(menu(page).getByRole('menuitem', { name: 'Cabut akses' })).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);

  await d.locator('nav').getByRole('button', { name: 'Grup' }).click();
  await d.locator('.group-head').filter({ hasText: 'Prodi Informatika' }).click({ button: 'right' });
  await menu(page).getByRole('menuitem', { name: 'Ubah nama' }).click();
  await answer(page, 'Simpan', 'Prodi TI');
  await expect(d.locator('.group-head')).toContainText('Prodi TI');
  await expect(d.locator('.group-head')).toContainText('2 anggota');
});

test('cari, saring, dan ubah banyak anggota sekaligus', async ({ page }) => {
  await signIn(page);
  const d = await openAdmin(page);
  await expect.poll(() => emails(d)).toEqual(['adm@ub.ac.id', 'ani@ub.ac.id', 'budi@ub.ac.id', 'citra@gmail.com']);

  await d.getByRole('searchbox', { name: 'Cari anggota' }).fill('gmail');
  await expect.poll(() => emails(d)).toEqual(['citra@gmail.com']);
  await d.getByRole('searchbox', { name: 'Cari anggota' }).fill('informatika'); // nama grup
  await expect.poll(() => emails(d)).toEqual(['ani@ub.ac.id']);
  await d.getByRole('searchbox', { name: 'Cari anggota' }).fill('');
  const filter = d.getByRole('combobox', { name: 'Saring anggota' });
  await filter.selectOption('admin');
  await expect.poll(() => emails(d)).toEqual(['adm@ub.ac.id', 'citra@gmail.com']);
  await filter.selectOption('nogroup');
  await expect.poll(() => emails(d)).toEqual(['adm@ub.ac.id', 'budi@ub.ac.id', 'citra@gmail.com']);
  await expect(d.locator('.selbar')).toContainText('3 dari 4 anggota');

  // Masukkan budi dan citra ke grup sekaligus.
  await d.getByRole('checkbox', { name: 'Pilih budi@ub.ac.id' }).check();
  await d.getByRole('checkbox', { name: 'Pilih citra@gmail.com' }).check();
  await expect(d.locator('.selbar')).toContainText('2 dipilih');
  await d.locator('.selbar').getByRole('button', { name: 'Grup' }).click();
  await menu(page).getByRole('menuitemcheckbox', { name: 'Prodi Informatika' }).click();
  await expect(page.locator('.toast')).toContainText('2 anggota dimasukkan ke grup Prodi Informatika');
  await expect.poll(() => emails(d)).toEqual(['adm@ub.ac.id']);
  await filter.selectOption({ label: 'Prodi Informatika' });
  await expect.poll(() => emails(d)).toEqual(['ani@ub.ac.id', 'budi@ub.ac.id', 'citra@gmail.com']);

  // Pilih semua yang tampil, lalu nonaktifkan lewat klik kanan.
  await d.getByRole('checkbox', { name: 'Pilih semua yang tampil' }).check();
  await row(d, 'ani@ub.ac.id').click({ button: 'right' });
  await expect(menu(page)).toContainText('3 anggota dipilih');
  await menu(page).getByRole('menuitem', { name: 'Nonaktifkan' }).click();
  await expect(d.locator('.badge-off')).toHaveCount(3);
  await expect.poll(async () => (await readDoc('members/citra@gmail.com')).role?.stringValue).toBe('admin');

  // Cabut akses semua, termasuk akun sendiri yang dilewati.
  await filter.selectOption('');
  await d.getByRole('checkbox', { name: 'Pilih semua yang tampil' }).check();
  await d.locator('.selbar').getByRole('button', { name: 'Lainnya…' }).click();
  await menu(page).getByRole('menuitem', { name: 'Cabut akses' }).click();
  await expect(page.locator('dialog.ask[open]')).toContainText('Cabut akses 3 anggota? SOP buatan mereka tetap ada. Akun Anda sendiri dilewati.');
  await answer(page, 'Cabut akses');
  await expect.poll(() => emails(d)).toEqual(['adm@ub.ac.id']);
  expect(await readDoc('members/ani@ub.ac.id')).toBeNull();
});

test('batas riwayat versi memangkas versi lama saat SOP disimpan', async ({ page }) => {
  await signIn(page);
  const d = await openAdmin(page, 'Penyimpanan');
  const input = d.getByRole('spinbutton', { name: 'Jumlah versi yang disimpan' });
  await expect(input).toBeEnabled();
  await expect(input).toHaveValue('');
  await input.fill('2');
  await d.locator('[data-help="history-limit"]').getByRole('button', { name: 'Simpan' }).click();
  await expect.poll(async () => (await readDoc('config/history'))?.sops?.integerValue).toBe('2');
  await page.keyboard.press('Escape');

  const revs = await page.evaluate(async () => {
    const F = await import('/sop-editor/src/lib/faculty.svelte.js');
    const M = await import('/sop-editor/src/lib/model.js');
    const doc = M.emptyDocument();
    doc.header.namaSop = 'SOP Riwayat';
    let { id, rev } = await F.uploadSop(doc, 'SOP Riwayat');
    for (let i = 1; i <= 4; i++) {
      doc.steps[1].kegiatan = `Langkah ${i}`;
      ({ rev } = await F.saveSop(id, doc, rev));
    }
    window.__histId = id;
    return rev;
  });
  expect(revs).toBe(5);
  // Pemangkasan berjalan di latar: tersisa dua versi terbaru (rev 3 dan 4) dari empat versi lama.
  await expect
    .poll(() => page.evaluate(async () => (await (await import('/sop-editor/src/lib/faculty.svelte.js')).listVersions(window.__histId)).map((v) => v.rev)))
    .toEqual([4, 3]);
  const sop = await readDoc(`sops/${await page.evaluate(() => window.__histId)}`);
  expect(Number(sop.totalBytes.integerValue)).toBeGreaterThan(Number(sop.size.integerValue));
});

test('hapus riwayat lama menerapkan batas ke semua SOP sekaligus', async ({ page }) => {
  await signIn(page);
  // Dua SOP dengan riwayat sebelum ada batas: A punya versi 1–4, B hanya versi 1.
  const ids = await page.evaluate(async () => {
    const F = await import('/sop-editor/src/lib/faculty.svelte.js');
    const M = await import('/sop-editor/src/lib/model.js');
    const make = async (name, saves) => {
      const doc = M.emptyDocument();
      doc.header.namaSop = name;
      let { id, rev } = await F.uploadSop(doc, name);
      for (let i = 1; i <= saves; i++) {
        doc.steps[1].kegiatan = `Langkah ${i}`;
        ({ rev } = await F.saveSop(id, doc, rev));
      }
      return id;
    };
    return [await make('SOP A', 4), await make('SOP B', 1)];
  });
  const revsOf = (id) => page.evaluate(async (id) => (await (await import('/sop-editor/src/lib/faculty.svelte.js')).listVersions(id)).map((v) => v.rev), id);
  expect(await revsOf(ids[0])).toEqual([4, 3, 2, 1]);
  const before = Number((await readDoc('stats/usage')).bytes.integerValue);

  const d = await openAdmin(page, 'Penyimpanan');
  const sec = d.locator('[data-help="history-limit"]');
  await expect(sec.getByRole('button', { name: 'Hapus riwayat lama' })).toHaveCount(0); // tanpa batas: tidak ada yang dihapus
  await sec.getByRole('spinbutton', { name: 'Jumlah versi yang disimpan' }).fill('1');
  await sec.getByRole('button', { name: 'Simpan' }).click();
  await sec.getByRole('button', { name: 'Hapus riwayat lama' }).click();
  await answer(page, 'Hapus');
  await expect(page.getByText('3 versi riwayat dari 1 SOP dihapus', { exact: false })).toBeVisible();
  await expect(sec.getByRole('button', { name: 'Hapus riwayat lama' })).toBeEnabled();

  expect(await revsOf(ids[0])).toEqual([4]);
  expect(await revsOf(ids[1])).toEqual([1]);
  const a = await readDoc(`sops/${ids[0]}`);
  expect(a.prunedRev.stringValue).toBe('3');
  expect(Number((await readDoc('stats/usage')).bytes.integerValue)).toBeLessThan(before);
});
