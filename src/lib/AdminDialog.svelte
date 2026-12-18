<script>
  import { untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import * as F from './faculty.svelte.js';
  import { faculty } from './faculty.svelte.js';
  import Icon from './Icon.svelte';
  import * as ui from './ask.svelte.js';
  import { dismiss } from './dismiss.js';
  import TourButton from './TourButton.svelte';
  import ContextMenu from './ContextMenu.svelte';
  import { ADMIN_TOUR } from './tourSteps.js';
  import { DEFAULTS, DEFAULT_FIELDS, defaultsMeta, applyDefaults } from './appDefaults.svelte.js';

  /** Pengaturan khusus admin: bawaan SOP baru, anggota, grup, dan penyimpanan. onnotify(pesan): toast di App. */
  let { open = $bindable(false), onnotify } = $props();

  const PAGES = [
    ['defaults', 'Bawaan SOP baru', 'filePlus', 'Kop, awalan nomor, dan pengesah untuk SOP baru'],
    ['members', 'Anggota', 'user', 'Daftarkan anggota dan atur perannya'],
    ['groups', 'Grup', 'users', 'Kelompok anggota untuk memberi hak akses sekaligus'],
    ['storage', 'Penyimpanan', 'gauge', 'Pemakaian, batas penyimpanan, dan batas riwayat versi']
  ];
  let view = $state('defaults');
  let dialog = $state();
  // Tur singkat: langkah ber-`page` membuka halaman itu dulu.
  const tourSteps = ADMIN_TOUR.map((s) => (s.page ? { ...s, before: () => (view = s.page) } : s));

  let usage = $state(null);
  let members = $state([]);
  let newEmail = $state('');
  let newRole = $state('member');
  let newGroup = $state(''); // grup untuk anggota baru; '' = tanpa grup
  let groups = $state([]);
  let groupName = $state('');
  let openGroup = $state(null); // id grup yang daftar anggotanya sedang dibuka

  $effect(() => {
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });
  // Data dibaca sekali setiap dialog dibuka, bukan tiap berpindah halaman, agar hemat kuota baca.
  $effect(() => {
    if (open && faculty.status === 'in') untrack(refreshAdmin);
  });
  // Bila peran admin dicabut saat dialog terbuka, dialog ditutup.
  $effect(() => {
    if (open && faculty.role !== 'admin') open = false;
  });

  // Bawaan SOP baru: formulir mengikuti nilai di server selama admin belum mengetiknya.
  const pickDefaults = (d) => Object.fromEntries(DEFAULT_FIELDS.map(([k]) => [k, d[k] ?? '']));
  let dflt = $state(pickDefaults(DEFAULTS));
  let dfltEdited = $state(false);
  let dfltBusy = $state(false);
  $effect(() => {
    const cur = pickDefaults(DEFAULTS);
    if (!untrack(() => dfltEdited)) dflt = cur;
  });
  // Spasi di tepi dibuang; kop tetap boleh beberapa baris.
  const tidyDefaults = (d) =>
    Object.fromEntries(DEFAULT_FIELDS.map(([k, , max]) => [k, (k === 'institution' ? d[k].split('\n').map((l) => l.trim()).filter(Boolean).join('\n') : d[k].trim()).slice(0, max)]));
  const dfltDirty = $derived(DEFAULT_FIELDS.some(([k]) => tidyDefaults(dflt)[k] !== DEFAULTS[k]));
  async function saveDefaults(e) {
    e?.preventDefault();
    if (!dfltDirty || dfltBusy) return;
    dfltBusy = true;
    try {
      const values = tidyDefaults(dflt);
      await F.saveDefaults(values);
      applyDefaults({ ...values, updatedAt: Date.now(), updatedByName: faculty.user.name });
      dfltEdited = false;
      dflt = pickDefaults(DEFAULTS); // tampilkan versi yang sudah dirapikan
      onnotify('Bawaan SOP baru disimpan. Berlaku untuk SOP yang dibuat setelah ini.');
    } catch (err) {
      ui.alert(err.message);
    } finally {
      dfltBusy = false;
    }
  }
  function resetDefaultsForm() {
    dflt = pickDefaults(DEFAULTS);
    dfltEdited = false;
  }
  const dfltWhen = $derived(defaultsMeta.updatedAt ? new Date(defaultsMeta.updatedAt).toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' }) : '');

  async function refreshAdmin() {
    try {
      [usage, members, groups, keep] = await Promise.all([F.getUsage(), F.listMembers(), F.listGroups(), F.getKeepVersions()]);
      keepInput = keep || null;
      const known = new Set(members.map((m) => m.email));
      for (const e of picked) if (!known.has(e)) picked.delete(e);
      if (filter.startsWith('g:') && !groups.some((g) => `g:${g.id}` === filter)) filter = '';
    } catch (e) {
      ui.alert(e.message);
    }
  }
  const adminAct = (fn) => fn().catch((e) => ui.alert(e.message)).finally(refreshAdmin);

  /** Email dari teks yang dipisah koma, spasi, titik koma, atau baris; "Nama <email>" juga diterima. */
  function parseEmails(text) {
    const good = new Set();
    const bad = [];
    for (const raw of text.split(/[\s,;]+/)) {
      const t = raw.replace(/^[<("'[]+|[>)"'\]]+$/g, '').toLowerCase();
      if (!t.includes('@')) continue; // potongan nama, mis. dari "Nama Lengkap <email>"
      if (/^[^@\s/]+@(ub\.ac\.id|gmail\.com)$/.test(t)) good.add(t);
      else bad.push(raw);
    }
    return { good: [...good], bad };
  }
  const emailCount = $derived(parseEmails(newEmail).good.length);

  async function addMember(e) {
    e?.preventDefault();
    const { good, bad } = parseEmails(newEmail);
    if (!good.length) return ui.alert('Masukkan alamat email @ub.ac.id atau @gmail.com. Beberapa email bisa dipisah koma, spasi, titik koma, atau baris baru.');
    if (bad.length && !(await ui.confirm(`${bad.length} alamat dilewati karena bukan email @ub.ac.id atau @gmail.com yang sah:\n${bad.join(', ')}\n\nTetap tambahkan ${good.length} email lainnya?`, { title: 'Tambah anggota', ok: 'Tambahkan' }))) return;
    const known = new Set(members.map((m) => m.email));
    const fresh = good.filter((x) => !known.has(x));
    const role = newRole;
    const group = newGroup;
    try {
      await F.addMembers(good, role, group, members);
      newEmail = '';
      const already = good.length - fresh.length;
      const gname = group ? groups.find((g) => g.id === group)?.name : '';
      if (good.length > 1 || already) {
        ui.alert(
          `${fresh.length} anggota baru ditambahkan${fresh.length ? ` sebagai ${role === 'admin' ? 'admin' : 'anggota'}` : ''}.` +
            (already ? ` ${already} sudah terdaftar${gname ? ` dan dimasukkan ke grup ${gname}` : ''}; perannya tidak diubah.` : '') +
            (bad.length ? ` ${bad.length} alamat tidak sah dilewati.` : ''),
          { title: 'Tambah anggota' }
        );
      }
    } catch (err) {
      ui.alert(err.message);
    } finally {
      refreshAdmin();
    }
  }

  const groupNames = (m) => m.groups.map((id) => groups.find((g) => g.id === id)?.name).filter(Boolean);
  const inGroup = (g) => members.filter((m) => m.groups.includes(g.id));
  const cleanName = (s) => s.trim().replace(/\s+/g, ' ').slice(0, 80);
  function addGroup(e) {
    e.preventDefault();
    const name = cleanName(groupName);
    if (!name) return;
    if (groups.some((g) => g.name.toLowerCase() === name.toLowerCase())) return ui.alert(`Grup ${name} sudah ada.`);
    groupName = '';
    adminAct(async () => (openGroup = await F.createGroup(name)));
  }
  async function renameGroup(g) {
    const name = cleanName((await ui.prompt('Nama grup', g.name, { title: 'Ubah nama grup', ok: 'Simpan', maxlength: 80 })) ?? '');
    if (!name || name === g.name) return;
    if (groups.some((x) => x.id !== g.id && x.name.toLowerCase() === name.toLowerCase())) return ui.alert(`Grup ${name} sudah ada.`);
    adminAct(() => F.renameGroup(g.id, name));
  }
  /** Grup baru dengan anggota yang sama. Hak akses SOP tidak ikut disalin; atur lewat Hak akses bila perlu. */
  async function duplicateGroup(g) {
    const taken = (n) => groups.some((x) => x.name.toLowerCase() === n.toLowerCase());
    let suggest = cleanName(`${g.name} (salinan)`);
    for (let i = 2; taken(suggest); i++) suggest = cleanName(`${g.name} (salinan ${i})`);
    const name = cleanName((await ui.prompt('Nama grup baru', suggest, { title: `Duplikat grup ${g.name}`, ok: 'Duplikat', maxlength: 80 })) ?? '');
    if (!name) return;
    if (taken(name)) return ui.alert(`Grup ${name} sudah ada.`);
    const emails = inGroup(g).map((m) => m.email);
    adminAct(async () => {
      const id = await F.createGroup(name);
      await F.setGroupMembers(id, emails, members);
      openGroup = id;
    });
  }
  async function deleteGroup(g) {
    const msg = `Hapus grup ${g.name}? Anggotanya tetap terdaftar, tetapi hak akses yang diberikan lewat grup ini tidak berlaku lagi.`;
    if (await ui.confirm(msg, { ok: 'Hapus', danger: true })) adminAct(() => F.deleteGroup(g.id, members));
  }
  function toggleInGroup(g, m, on) {
    const emails = inGroup(g).map((x) => x.email).filter((x) => x !== m.email);
    adminAct(() => F.setGroupMembers(g.id, on ? [...emails, m.email] : emails, members));
  }
  async function removeMember(m) {
    if (await ui.confirm(`Cabut akses ${m.email}? SOP buatannya tetap ada.`, { ok: 'Cabut akses', danger: true })) adminAct(() => F.removeMember(m.email));
  }
  async function changeLimit() {
    const raw = await ui.prompt('Batas penyimpanan (MB)', String(Math.round(usage.limit / 1e6)), { title: 'Ubah batas penyimpanan', ok: 'Simpan', type: 'number' });
    const v = Number(raw);
    if (raw && v > 0) adminAct(() => F.setLimit(Math.round(v * 1e6)));
  }
  const recount = () => adminAct(() => F.recountUsage());

  // Batas riwayat versi per SOP; kosong atau 0 = tanpa batas.
  let keep = $state(null);
  let keepInput = $state(null); // angka dari input; null bila kosong
  const keepWant = $derived(keepInput == null || keepInput === '' ? 0 : Number(keepInput));
  const keepValid = $derived(Number.isInteger(keepWant) && keepWant >= 0 && keepWant <= F.KEEP_MAX);
  function saveKeep(e) {
    e.preventDefault();
    if (!keepValid) return ui.alert(`Isi bilangan bulat 0 sampai ${F.KEEP_MAX}, atau kosongkan untuk tanpa batas.`);
    if (keepWant === keep) return;
    const n = keepWant;
    adminAct(async () => {
      await F.setKeepVersions(n);
      onnotify(n ? `Riwayat dibatasi ${n} versi terbaru per SOP. Versi yang lebih lama dihapus saat SOP-nya disimpan berikutnya, atau sekarang lewat Hapus riwayat lama.` : 'Riwayat versi tidak dibatasi.');
    });
  }
  // Menerapkan batas ke semua SOP sekarang; null bila tidak berjalan, selain itu { done, total }.
  let trimProgress = $state(null);
  async function trimAll() {
    const msg = `Hapus versi riwayat yang melebihi ${keep} versi terbaru dari semua SOP sekarang? SOP di Recycle bin dilewati. Versi yang dihapus tidak bisa dipulihkan.`;
    if (trimProgress || !(await ui.confirm(msg, { title: 'Hapus riwayat lama', ok: 'Hapus', danger: true }))) return;
    trimProgress = { done: 0, total: 0 };
    try {
      const r = await F.trimAllHistory((done, total) => (trimProgress = { done, total }));
      onnotify(r.versions ? `${r.versions} versi riwayat dari ${r.docs} SOP dihapus; ${size(r.bytes)} ruang kembali tersedia.` : 'Tidak ada riwayat yang melebihi batas.');
    } catch (e) {
      ui.alert(e.message);
    } finally {
      trimProgress = null;
      refreshAdmin();
    }
  }

  // Menu klik kanan untuk baris anggota dan grup. Tombol Menu / Shift+F10 pada tombol di baris juga membukanya.
  let menu = $state(null);
  function openMenu(e, items) {
    e.preventDefault();
    let { clientX: x, clientY: y } = e;
    if (!x && !y) {
      const r = e.currentTarget.getBoundingClientRect();
      [x, y] = [r.left + 24, r.top + r.height / 2];
    }
    menu = { x, y, items };
  }
  async function copyText(text, what) {
    try {
      await navigator.clipboard.writeText(text);
      onnotify(`${what} disalin.`);
    } catch {
      ui.alert('Tidak bisa menyalin ke clipboard.');
    }
  }
  const setMember = (m, patch) => {
    const v = { role: m.role, groups: m.groups, disabled: !!m.disabled, ...patch };
    adminAct(() => F.setMember(m.email, v.role, v.groups, v.disabled));
  };
  function memberMenu(m) {
    const self = m.email === faculty.user.email;
    const items = [
      { head: m.email },
      { label: 'Anggota', icon: 'user', checked: m.role === 'member', disabled: self, title: self ? 'Anda tidak bisa mengubah peran sendiri' : '', run: () => m.role !== 'member' && setMember(m, { role: 'member' }) },
      { label: 'Admin', icon: 'settings', checked: m.role === 'admin', disabled: self, title: self ? 'Anda tidak bisa mengubah peran sendiri' : '', run: () => m.role !== 'admin' && setMember(m, { role: 'admin' }) }
    ];
    if (groups.length) {
      items.push({ sep: true }, { head: 'Grup' });
      for (const g of groups) {
        const on = m.groups.includes(g.id);
        items.push({ label: g.name, checked: on, run: () => toggleInGroup(g, m, !on) });
      }
    }
    items.push(
      { sep: true },
      { label: 'Salin email', icon: 'copy', run: () => copyText(m.email, 'Email') },
      m.disabled
        ? { label: 'Aktifkan kembali', icon: 'user-check', run: () => setMember(m, { disabled: false }) }
        : { label: 'Nonaktifkan', icon: 'user-x', disabled: self, title: self ? 'Anda tidak bisa menonaktifkan diri sendiri' : '', run: () => setMember(m, { disabled: true }) },
      { label: 'Cabut akses', icon: 'trash', danger: true, disabled: self, title: self ? 'Anda tidak bisa mencabut akses sendiri' : '', run: () => removeMember(m) }
    );
    return items;
  }
  function groupMenu(g) {
    const shown = openGroup === g.id;
    const emails = inGroup(g).map((m) => m.email);
    return [
      { head: g.name },
      { label: shown ? 'Tutup daftar anggota' : 'Atur anggota grup', icon: 'users', run: () => (openGroup = shown ? null : g.id) },
      { label: 'Salin email anggota', icon: 'copy', disabled: !emails.length, run: () => copyText(emails.join(', '), `${emails.length} email`) },
      { sep: true },
      { label: 'Ubah nama', icon: 'pencil', run: () => renameGroup(g) },
      { label: 'Duplikat beserta anggotanya', icon: 'copy', run: () => duplicateGroup(g) },
      { sep: true },
      { label: 'Hapus grup', icon: 'trash', danger: true, run: () => deleteGroup(g) }
    ];
  }

  // Cari dan saring daftar anggota. filter: '' | 'admin' | 'member' | 'off' | 'nogroup' | 'g:<id grup>'.
  let q = $state('');
  let filter = $state('');
  function matches(m) {
    const t = q.trim().toLowerCase();
    if (t && !m.email.includes(t) && !groupNames(m).some((n) => n.toLowerCase().includes(t))) return false;
    if (filter === 'admin' || filter === 'member') return m.role === filter;
    if (filter === 'off') return m.disabled;
    if (filter === 'nogroup') return !m.groups.length;
    if (filter.startsWith('g:')) return m.groups.includes(filter.slice(2));
    return true;
  }
  const shown = $derived(members.filter(matches));
  const filtering = $derived(!!q.trim() || !!filter);

  // Pilihan untuk tindakan sekaligus. Yang berlaku hanya yang sedang tampil.
  const picked = new SvelteSet();
  const pickedList = $derived(shown.filter((m) => picked.has(m.email)));
  const allPicked = $derived(shown.length > 0 && pickedList.length === shown.length);
  const pickAll = (on) => shown.forEach((m) => (on ? picked.add(m.email) : picked.delete(m.email)));
  const isSelf = (m) => m.email === faculty.user.email;

  /** Menerapkan `patch` ({ role } atau { disabled }) pada `list`, kecuali akun sendiri dan yang sudah sesuai. */
  function bulkSet(list, patch, what) {
    const [k, v] = Object.entries(patch)[0];
    const todo = list.filter((m) => !isSelf(m) && (k === 'disabled' ? !!m.disabled : m[k]) !== v);
    if (!todo.length) return;
    adminAct(async () => {
      await F.setMembers(todo.map((m) => ({ ...m, ...patch })));
      onnotify(`${todo.length} anggota ${what}.`);
    });
  }
  function bulkGroup(list, g, on) {
    const sel = new Set(list.map((m) => m.email));
    const cur = inGroup(g).map((m) => m.email);
    const emails = on ? [...new Set([...cur, ...sel])] : cur.filter((e) => !sel.has(e));
    adminAct(async () => {
      await F.setGroupMembers(g.id, emails, members);
      onnotify(`${sel.size} anggota ${on ? 'dimasukkan ke' : 'dikeluarkan dari'} grup ${g.name}.`);
    });
  }
  async function bulkRemove(list) {
    const todo = list.filter((m) => !isSelf(m));
    if (!todo.length) return;
    const note = todo.length < list.length ? ' Akun Anda sendiri dilewati.' : '';
    if (!(await ui.confirm(`Cabut akses ${todo.length} anggota? SOP buatan mereka tetap ada.${note}`, { ok: 'Cabut akses', danger: true }))) return;
    const emails = todo.map((m) => m.email);
    adminAct(async () => {
      await F.removeMembers(emails);
      emails.forEach((e) => picked.delete(e));
      onnotify(`Akses ${emails.length} anggota dicabut.`);
    });
  }
  const roleItems = (list) => {
    const tip = list.some(isSelf) ? 'Peran akun Anda sendiri tidak diubah' : '';
    return [
      { label: 'Jadikan anggota', icon: 'user', title: tip, disabled: !list.some((m) => !isSelf(m) && m.role !== 'member'), run: () => bulkSet(list, { role: 'member' }, 'dijadikan anggota') },
      { label: 'Jadikan admin', icon: 'settings', title: tip, disabled: !list.some((m) => !isSelf(m) && m.role !== 'admin'), run: () => bulkSet(list, { role: 'admin' }, 'dijadikan admin') }
    ];
  };
  // Grup yang sudah berisi semua yang dipilih dicentang; diklik untuk mengeluarkan mereka. Selain itu, memasukkan.
  const groupItems = (list) =>
    groups.map((g) => {
      const k = list.filter((m) => m.groups.includes(g.id)).length;
      return { label: g.name, checked: k === list.length, hint: k && k < list.length ? `${k}/${list.length}` : '', run: () => bulkGroup(list, g, k < list.length) };
    });
  function bulkMenu(list) {
    const items = [{ head: `${list.length} anggota dipilih` }, ...roleItems(list)];
    if (groups.length) items.push({ sep: true }, { head: 'Grup' }, ...groupItems(list));
    items.push(
      { sep: true },
      { label: 'Salin email', icon: 'copy', run: () => copyText(list.map((m) => m.email).join(', '), `${list.length} email`) },
      { label: 'Nonaktifkan', icon: 'user-x', disabled: !list.some((m) => !isSelf(m) && !m.disabled), run: () => bulkSet(list, { disabled: true }, 'dinonaktifkan') },
      { label: 'Aktifkan kembali', icon: 'user-check', disabled: !list.some((m) => m.disabled), run: () => bulkSet(list, { disabled: false }, 'diaktifkan kembali') },
      { label: 'Cabut akses', icon: 'trash', danger: true, disabled: !list.some((m) => !isSelf(m)), run: () => bulkRemove(list) },
      { sep: true },
      { label: 'Batalkan pilihan', icon: 'x', run: () => picked.clear() }
    );
    return items;
  }
  /** Klik kanan pada baris yang ikut dipilih bersama yang lain membuka menu untuk semua yang dipilih. */
  const rowMenu = (e, m) => openMenu(e, picked.has(m.email) && pickedList.length > 1 ? bulkMenu(pickedList) : memberMenu(m));
  /** Menu di bawah tombol bilah pilihan. */
  function menuBelow(e, items) {
    const r = e.currentTarget.getBoundingClientRect();
    menu = { x: r.left, y: r.bottom + 2, items };
  }


  const size = (n) => (n >= 1e6 ? `${(n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 })} MB` : `${Math.ceil(n / 1000).toLocaleString('id-ID')} KB`);
  const percent = $derived(usage ? Math.min(100, (usage.bytes / usage.limit) * 100) : 0);
</script>

{#snippet ib(icon, tip, run, opts = {})}
  <button
    type="button"
    class="ib"
    class:danger={opts.danger}
    class:on={opts.on}
    aria-label={tip}
    aria-disabled={opts.disabled ? 'true' : undefined}
    aria-expanded={opts.expanded}
    title={tip}
    onclick={() => !opts.disabled && run()}
  ><Icon name={icon} size={15} /></button>
{/snippet}

<dialog bind:this={dialog} class="dialog" data-help="admin" use:dismiss onclose={() => (open = false)}>
  <header>
    <h2><Icon name="settings" size={18} />Admin</h2>
    <span class="grow"></span>
    <TourButton steps={tourSteps} label="Tur singkat Admin" />
    <button type="button" class="x" onclick={() => (open = false)} aria-label="Tutup"><Icon name="x" size={14} /></button>
  </header>
  <div class="body">
    <nav aria-label="Halaman admin">
      {#each PAGES as [v, label, icon, tip] (v)}
        <button type="button" class:sel={view === v} aria-current={view === v ? 'page' : undefined} title={tip} onclick={() => (view = v)}>
          <Icon name={icon} size={15} /><span>{label}</span>
        </button>
      {/each}
    </nav>
    <div class="admin">
      {#if view === 'storage'}
      <section data-help="storage">
        <h3>Penyimpanan</h3>
        {#if usage}
          <p class="usage"><strong>{size(usage.bytes)}</strong> dari {size(usage.limit)} terpakai · sisa {size(Math.max(0, usage.limit - usage.bytes))}</p>
          <div class="meter" role="progressbar" aria-valuenow={Math.round(percent)} aria-valuemin="0" aria-valuemax="100"><span style:width="{percent}%"></span></div>
          <small>
            Perkiraan dari ukuran isi SOP, riwayat, dan Recycle bin. Ruang sebenarnya lebih besar karena indeks Firestore.
            Kuota baca dan tulis harian hanya terlihat di Firebase Console.
          </small>
          <div class="row">
            {@render ib('gauge', 'Ubah batas penyimpanan', changeLimit)}
            {@render ib('refresh', 'Hitung ulang pemakaian', recount)}
          </div>
        {:else}
          <small>Memuat…</small>
        {/if}
      </section>
      <section data-help="history-limit">
        <h3>Riwayat versi</h3>
        <small>
          Jumlah versi lama yang disimpan untuk setiap SOP di Pustaka Daring. Saat SOP disimpan, versi yang lebih lama dari batas ini
          dihapus otomatis sehingga ruang penyimpanan tidak terus bertambah. Kosongkan atau isi 0 untuk tanpa batas.
        </small>
        <form class="row keep" onsubmit={saveKeep}>
          <input type="number" min="0" max={F.KEEP_MAX} step="1" bind:value={keepInput} placeholder="Tanpa batas" aria-label="Jumlah versi yang disimpan" disabled={keep === null} />
          <span class="muted">versi per SOP</span>
          <button class="btn small primary" disabled={keep === null || !keepValid || keepWant === keep}><Icon name="save" size={14} />Simpan</button>
        </form>
        {#if keep}
          <div class="row keep">
            <button type="button" class="btn small" disabled={!!trimProgress} onclick={trimAll}><Icon name="trash" size={14} />Hapus riwayat lama</button>
            {#if trimProgress}<span class="muted" role="status">Menghapus… {trimProgress.done}/{trimProgress.total} SOP</span>{:else}<span class="muted">Terapkan batas ke semua SOP sekarang</span>{/if}
          </div>
        {/if}
      </section>
      {:else if view === 'defaults'}
      <section data-help="defaults">
        <h3>Bawaan SOP baru</h3>
        <small>
          Isian awal setiap SOP baru, juga dipakai Asisten AI. SOP yang sudah ada tidak berubah.
          {#if defaultsMeta.custom && dfltWhen}Terakhir diubah {defaultsMeta.updatedByName || 'admin'}, {dfltWhen}.{:else}<strong>Belum diatur:</strong> SOP baru dimulai dengan kop, nomor, dan pengesah kosong.{/if}
        </small>
        <form class="defaults" onsubmit={saveDefaults} oninput={() => (dfltEdited = true)}>
          {#each DEFAULT_FIELDS as [k, label, max] (k)}
            <label>
              <span>{label}</span>
              {#if k === 'institution'}
                <textarea rows="3" maxlength={max} bind:value={dflt[k]} placeholder="Satu baris per tingkat, dari kementerian sampai unit kerja"></textarea>
              {:else}
                <input maxlength={max} bind:value={dflt[k]} placeholder={k === 'disahkanNip' ? 'NIP. …' : k === 'nomor' ? 'Bagian awal nomor yang sama untuk semua SOP' : ''} />
              {/if}
            </label>
          {/each}
          <div class="row">
            <button class="btn small primary" disabled={!dfltDirty || dfltBusy}><Icon name="save" size={14} />{dfltBusy ? 'Menyimpan…' : 'Simpan bawaan'}</button>
            {#if dfltEdited}<button type="button" class="btn small ghost" onclick={resetDefaultsForm}>Batalkan perubahan</button>{/if}
          </div>
        </form>
      </section>
      {:else if view === 'members'}
      <section data-help="members">
        <h3>Anggota <span class="muted">{members.length}</span></h3>
        <form onsubmit={addMember} class="row add-members">
          <textarea
            bind:value={newEmail}
            rows={newEmail.includes('\n') || emailCount > 1 ? 4 : 1}
            placeholder="Email anggota baru (boleh beberapa)" title="Akun @ub.ac.id atau @gmail.com. Beberapa email bisa dipisah koma, spasi, titik koma, atau baris baru."
            aria-label="Email anggota baru"
            onkeydown={(e) => {
              // Enter menambahkan; Shift+Enter untuk baris baru (menempel daftar email tetap bisa).
              if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                e.preventDefault();
                addMember();
              }
            }}
          ></textarea>
          <select bind:value={newRole} aria-label="Peran">
            <option value="member">Anggota</option>
            <option value="admin">Admin</option>
          </select>
          {#if groups.length}
            <select bind:value={newGroup} aria-label="Grup anggota baru">
              <option value="">Tanpa grup</option>
              {#each groups as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
            </select>
          {/if}
          <button class="btn primary add-btn" disabled={!newEmail.trim()}><Icon name="plus" size={15} />{emailCount > 1 ? `Tambah ${emailCount}` : 'Tambah'}</button>
        </form>
        {#if emailCount > 1}<small class="muted">{emailCount} email akan ditambahkan.</small>{/if}
        <div class="row">
          <input type="search" bind:value={q} placeholder="Cari email atau nama grup" aria-label="Cari anggota" />
          <select bind:value={filter} aria-label="Saring anggota">
            <option value="">Semua</option>
            <option value="admin">Admin</option>
            <option value="member">Anggota</option>
            <option value="off">Nonaktif</option>
            {#if groups.length}
              <option value="nogroup">Tanpa grup</option>
              <optgroup label="Grup">
                {#each groups as g (g.id)}<option value={`g:${g.id}`}>{g.name}</option>{/each}
              </optgroup>
            {/if}
          </select>
        </div>
        <div class="selbar" role="toolbar" aria-label="Tindakan untuk anggota yang dipilih">
          <label class="pickall" title={allPicked ? 'Batal pilih semua' : 'Pilih semua yang tampil'}>
            <input type="checkbox" checked={allPicked} indeterminate={pickedList.length > 0 && !allPicked} disabled={!shown.length} onchange={(e) => pickAll(e.currentTarget.checked)} aria-label="Pilih semua yang tampil" />
            {#if pickedList.length}<strong>{pickedList.length} dipilih</strong>{:else if filtering}{shown.length} dari {members.length} anggota{:else}Pilih untuk mengubah sekaligus{/if}
          </label>
          {#if pickedList.length}
            <button type="button" class="btn small" aria-haspopup="menu" onclick={(e) => menuBelow(e, roleItems(pickedList))}><Icon name="user" size={14} />Peran</button>
            {#if groups.length}<button type="button" class="btn small" aria-haspopup="menu" onclick={(e) => menuBelow(e, groupItems(pickedList))}><Icon name="users" size={14} />Grup</button>{/if}
            <button type="button" class="btn small" aria-haspopup="menu" onclick={(e) => menuBelow(e, bulkMenu(pickedList))}>Lainnya…</button>
          {/if}
        </div>
        <ul class="members">
          {#each shown as m (m.email)}
            {@const self = m.email === faculty.user.email}
            {@const gn = groupNames(m)}
            <li class:off={m.disabled} class:picked={picked.has(m.email)} oncontextmenu={(e) => rowMenu(e, m)}>
              <input type="checkbox" class="pick" checked={picked.has(m.email)} onchange={(e) => (e.currentTarget.checked ? picked.add(m.email) : picked.delete(m.email))} aria-label={`Pilih ${m.email}`} />
              <span>{m.email}{self ? ' (Anda)' : ''}{#if m.disabled}<small class="badge-off">Nonaktif</small>{/if}{#if gn.length}<small class="groups-of">{gn.join(', ')}</small>{/if}</span>
              <select value={m.role} disabled={self} aria-label={`Peran ${m.email}`} onchange={(e) => adminAct(() => F.setMember(m.email, e.currentTarget.value, m.groups, m.disabled))}>
                <option value="member">Anggota</option>
                <option value="admin">Admin</option>
              </select>
              {#if m.disabled}
                {@render ib('user-check', 'Aktifkan kembali', () => adminAct(() => F.setMember(m.email, m.role, m.groups, false)))}
              {:else}
                {@render ib('user-x', self ? 'Anda tidak bisa menonaktifkan diri sendiri' : 'Nonaktifkan', () => adminAct(() => F.setMember(m.email, m.role, m.groups, true)), { disabled: self })}
              {/if}
              {@render ib('trash', self ? 'Anda tidak bisa mencabut akses sendiri' : 'Cabut akses', () => removeMember(m), { danger: true, disabled: self })}
            </li>
          {:else}
            <li class="empty">{members.length ? 'Tidak ada anggota yang cocok.' : 'Memuat…'}</li>
          {/each}
        </ul>
      </section>
      {:else if view === 'groups'}
      <section data-help="groups">
        <h3>Grup <span class="muted">{groups.length}</span></h3>
        <small>Grup bisa dipilih di Hak akses seperti email, sehingga semua anggotanya mendapat hak yang sama sekaligus. Anggota yang ditambahkan ke grup langsung mendapat hak grup itu.</small>
        <form onsubmit={addGroup} class="row">
          <input bind:value={groupName} maxlength="80" placeholder="Nama grup baru, mis. Prodi Informatika" aria-label="Nama grup baru" />
          <button class="btn primary add-btn" disabled={!groupName.trim()}><Icon name="plus" size={15} />Buat grup</button>
        </form>
        {#if groups.length}
          <ul class="members">
            {#each groups as g (g.id)}
              {@const shown = openGroup === g.id}
              {@const count = inGroup(g).length}
              <li class="group">
                <div class="group-head" role="presentation" oncontextmenu={(e) => openMenu(e, groupMenu(g))}>
                  <span>{g.name} <small class="groups-of">{count} anggota</small></span>
                  {@render ib('users', shown ? 'Tutup daftar anggota' : 'Atur anggota grup', () => (openGroup = shown ? null : g.id), { on: shown, expanded: shown })}
                  {@render ib('pencil', 'Ubah nama grup', () => renameGroup(g))}
                  {@render ib('copy', 'Duplikat grup beserta anggotanya', () => duplicateGroup(g))}
                  {@render ib('trash', 'Hapus grup', () => deleteGroup(g), { danger: true })}
                </div>
                {#if shown}
                  <div class="group-members">
                    {#each members as m (m.email)}
                      <label><input type="checkbox" checked={m.groups.includes(g.id)} onchange={(e) => toggleInGroup(g, m, e.currentTarget.checked)} /> {m.email}</label>
                    {/each}
                  </div>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      </section>
      {/if}
    </div>
  </div>
  {#if menu}<ContextMenu x={menu.x} y={menu.y} items={menu.items} host={dialog} onclose={() => (menu = null)} />{/if}
</dialog>

<style>
  .dialog {
    width: min(900px, calc(100vw - 2rem));
    height: min(680px, calc(100dvh - 2rem));
    border: 0;
    border-radius: 14px;
    padding: 1rem 1.1rem;
    box-shadow: 0 20px 50px rgb(0 0 0 / 0.25);
    background: var(--surface);
    color: var(--text);
  }
  .dialog[open] {
    display: flex;
    flex-direction: column;
  }
  .dialog::backdrop {
    background: rgb(15 23 42 / 0.45);
  }
  header {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin-bottom: 0.75rem;
  }
  .grow {
    flex: 1;
  }
  h2 {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    margin: 0;
    font-size: 1.1rem;
  }
  .x {
    border: 0;
    background: none;
    color: var(--muted);
    cursor: pointer;
  }
  .body {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 12rem minmax(0, 1fr);
    gap: 1rem;
  }
  nav {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    padding: 0.4rem;
    border-radius: 10px;
    background: var(--surface-2);
  }
  nav button {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.45rem 0.6rem;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--text);
    font: inherit;
    font-size: 0.88rem;
    text-align: left;
    cursor: pointer;
  }
  nav button:hover:not(.sel) {
    background: var(--line);
  }
  nav button.sel {
    background: var(--accent-soft);
    color: var(--accent);
  }
  @media (max-width: 640px) {
    .body {
      grid-template-columns: 1fr;
      grid-template-rows: auto minmax(0, 1fr);
    }
    nav {
      flex-direction: row;
      overflow-x: auto;
    }
    nav button {
      flex: none;
    }
  }
  h3 {
    margin: 0 0 0.4rem;
    font-size: 0.95rem;
  }
  .muted {
    color: var(--muted);
    font-weight: 400;
  }
  .ib {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 1.85rem;
    height: 1.85rem;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 7px;
    background: none;
    color: var(--muted);
    cursor: pointer;
  }
  .ib:hover:not([aria-disabled='true']) {
    background: var(--surface-2);
    color: var(--text);
  }
  .ib.danger:hover:not([aria-disabled='true']) {
    color: var(--danger);
  }
  .ib.on {
    background: var(--accent-soft);
    color: var(--accent);
  }
  .ib[aria-disabled='true'] {
    opacity: 0.4;
    cursor: default;
  }
  .admin {
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding: 0.3rem 0.2rem;
  }
  .admin section {
    flex: none;
  }
  .add-btn {
    flex: none;
    white-space: nowrap;
  }
  .add-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .defaults {
    display: grid;
    gap: 0.45rem;
    margin-top: 0.5rem;
  }
  .defaults label {
    display: grid;
    grid-template-columns: 9.5rem 1fr;
    align-items: start;
    gap: 0.6rem;
    font-size: 0.85rem;
  }
  .defaults label > span {
    padding-top: 0.4rem;
    color: var(--muted);
  }
  .defaults textarea {
    resize: vertical;
    font: inherit;
  }
  .admin select {
    width: auto;
    flex: none;
  }
  .admin small {
    display: block;
    color: var(--muted);
    font-size: 0.78rem;
    line-height: 1.45;
  }
  .keep {
    align-items: center;
  }
  .row.keep input {
    flex: none;
    width: 7rem;
    min-width: 0;
  }
  .keep .muted {
    font-size: 0.85rem;
  }
  .usage {
    margin: 0 0 0.35rem;
    font-size: 0.9rem;
  }
  .meter {
    height: 8px;
    border-radius: 99px;
    background: var(--surface-2);
    overflow: hidden;
    margin-bottom: 0.4rem;
  }
  .meter span {
    display: block;
    height: 100%;
    background: var(--accent);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-top: 0.5rem;
  }
  .row input,
  .add-members textarea {
    flex: 1;
    min-width: 12rem;
  }
  .add-members {
    align-items: flex-start;
  }
  .add-members textarea {
    resize: vertical;
    font: inherit;
    min-height: 2.1rem;
    box-sizing: border-box;
  }
  .members {
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 10px;
  }
  .members li {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0.6rem;
    border-bottom: 1px solid var(--line);
    font-size: 0.85rem;
  }
  .members li:last-child {
    border-bottom: 0;
  }
  .members span {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .members li.off > span {
    color: var(--muted);
  }
  .members li.picked {
    background: var(--accent-soft);
  }
  .members li.empty {
    color: var(--muted);
  }
  .members input.pick,
  .pickall input {
    width: auto;
    flex: none;
    margin: 0;
  }
  .selbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    min-height: 2rem;
    margin-top: 0.6rem;
    padding: 0 0.6rem;
    font-size: 0.82rem;
    color: var(--muted);
  }
  .selbar .pickall {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-right: auto;
    cursor: pointer;
  }
  .selbar strong {
    color: var(--text);
  }
  .admin .badge-off {
    display: inline-block;
    vertical-align: 1px;
    margin-left: 0.4rem;
    padding: 0 0.3rem;
    border-radius: 3px;
    font-size: 0.66rem;
    line-height: 1.5;
    background: color-mix(in srgb, currentColor 12%, transparent);
  }
  .admin .groups-of {
    display: block;
    font-size: 0.76rem;
  }
  .members li.group {
    display: block;
  }
  .group-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .group-members {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    max-height: 14rem;
    overflow: auto;
    margin: 0.35rem 0 0.15rem;
    padding: 0.4rem 0.5rem;
    border-radius: 8px;
    background: var(--surface-2);
  }
  .group-members label {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  .group-members input {
    width: auto;
    margin: 0;
  }
</style>
