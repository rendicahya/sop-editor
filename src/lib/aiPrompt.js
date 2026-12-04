// Prompt siap salin agar asisten AI menghasilkan JSON yang bisa dibuka aplikasi ini:
// menyusun SOP baru dari deskripsi, atau menyalin SOP lama (PDF/Word/foto) ke format aplikasi.
import { todayIso } from './model.js';
import { DEFAULTS } from './appDefaults.svelte.js';

// Contoh dan aturan dibuat setiap kali prompt disusun, agar selalu memakai bawaan terbaru dari admin.
const example = () => ({
  format: 'sop-editor',
  version: 1,
  header: {
    institution: DEFAULTS.institution || 'KEMENTERIAN …\nFAKULTAS …\nUNIVERSITAS …',
    nomor: 'UN00/F00/01/HK.01.02/001',
    tglPembuatan: '2026-01-15',
    tglRevisi: '',
    tglEfektif: '2026-02-01',
    disahkanJabatan: DEFAULTS.disahkanJabatan || 'JABATAN PENGESAH',
    disahkanNama: DEFAULTS.disahkanNama || 'Nama Pengesah',
    disahkanNip: DEFAULTS.disahkanNip || 'NIP. …',
    namaSop: 'Pengajuan Cuti Akademik'
  },
  sections: {
    dasarHukum: { numbered: true, items: ['Peraturan … tentang …'] },
    kualifikasi: { numbered: true, items: ['Mahasiswa aktif', 'Operator akademik yang memahami SIAKAD'] },
    keterkaitan: { numbered: true, items: ['SOP Registrasi Mahasiswa'] },
    peralatan: { numbered: true, items: ['SIAKAD', 'Formulir cuti akademik'] },
    peringatan: { numbered: false, items: ['Jika tidak dilaksanakan, status mahasiswa menjadi tidak aktif'] },
    pencatatan: { numbered: false, items: ['Disimpan sebagai data elektronik dan manual'] }
  },
  actors: [
    { id: 'a1', name: 'Mahasiswa' },
    { id: 'a2', name: 'Operator Akademik' },
    { id: 'a3', name: 'Ketua Program Studi' }
  ],
  steps: [
    { id: 's1', kegiatan: 'Mengajukan permohonan cuti', actor: 'a1', shape: 'terminator', kelengkapan: 'Formulir cuti', waktu: '10 menit', output: 'Formulir terisi', keterangan: 'Mahasiswa mengisi formulir di <i>SIAKAD</i>' },
    { id: 's2', kegiatan: 'Verifikasi berkas', actor: 'a2', shape: 'decision', kelengkapan: 'Formulir cuti, KRS', waktu: '1 hari', output: 'Berkas terverifikasi', keterangan: 'Jika tidak lengkap, dikembalikan ke mahasiswa', yesLabel: 'Lengkap', noLabel: 'Tidak Lengkap', alt: 's1' },
    { id: 's3', kegiatan: 'Persetujuan cuti', actor: 'a3', shape: 'process', kelengkapan: 'Berkas terverifikasi', waktu: '2 hari', output: 'Surat persetujuan', keterangan: '' },
    { id: 's4', kegiatan: 'Selesai', actor: 'a1', shape: 'terminator', kelengkapan: '', waktu: '', output: 'Surat persetujuan', keterangan: '' }
  ]
});

// Bawaan diatur admin (tidak ada nilai di kode); kolom yang belum diatur tidak disebut di aturan.
const PENGESAH = [['disahkanJabatan'], ['disahkanNama'], ['disahkanNip']];
const pengesahSet = () => PENGESAH.filter(([k]) => DEFAULTS[k]);
const pengesahRule = () => {
  const set = pengesahSet();
  return set.length ? 'isi ' + set.map(([k]) => `"${k}" dengan "${DEFAULTS[k]}"`).join(', ') : '';
};
const nomorRule = () =>
  DEFAULTS.nomor
    ? `- Nomor SOP: "nomor" selalu diawali "${DEFAULTS.nomor}". Lanjutkan hanya bila deskripsi menyebut nomor lengkapnya; bila tidak, isi "${DEFAULTS.nomor}" saja tanpa mengarang kelanjutannya.`
    : '- Nomor SOP: isi "nomor" hanya bila deskripsi menyebutnya; bila tidak, isi "" tanpa mengarang.';

/** Aturan struktur JSON yang sama untuk kedua prompt. */
const formatRules = (header) => `ATURAN FORMAT:
- Keluarkan HANYA satu objek JSON yang valid, tanpa penjelasan di luar JSON. Jika bisa, berikan juga sebagai berkas .json yang dapat diunduh.
- "format" selalu "sop-editor" dan "version" selalu 1.
${header}
- sections: enam bagian tetap (dasarHukum, kualifikasi, keterkaitan, peralatan, peringatan, pencatatan), masing-masing { "numbered": boolean, "items": [teks, …] }.
- actors: daftar pelaksana, masing-masing { "id": "a1", "name": "…" }. Urutannya menjadi urutan kolom pada diagram alir.
- steps: langkah berurutan dari atas ke bawah. Setiap langkah:
  - "id": unik, misalnya "s1", "s2", …
  - "kegiatan": nama kegiatan
  - "actor": id pelaksana dari daftar actors
  - "with" (opsional): daftar id pelaksana lain bila kegiatan dilakukan bersama (mis. rapat atau penandatanganan bersama), contoh ["a2", "a3"]; simbolnya membentang sampai lajur mereka
  - "shape": "terminator" (Mulai/Selesai, biasanya langkah pertama dan terakhir), "process" (kegiatan biasa), atau "decision" (pemeriksaan/persetujuan yang bisa ditolak)
  - "kelengkapan", "waktu" (contoh "1 hari", "15 menit"; satuan huruf kecil), "output", "keterangan": teks, boleh ""
  - "next" (opsional): bawaannya langkah berikutnya. Isi id langkah lain untuk melompat, atau "none" bila alur berhenti.
  - Khusus "decision": "yesLabel" dan "noLabel" (contoh "Valid"/"Tidak Valid"); jalur "ya" lanjut ke "next", jalur "tidak" ke "alt" yang berisi id langkah tujuan (biasanya kembali ke langkah sebelumnya untuk perbaikan).
- Format teks: butir sections serta kolom kegiatan, kelengkapan, waktu, output, dan keterangan boleh memakai tag <b>tebal</b>, <i>miring</i>, dan <u>garis bawah</u> (boleh bertumpuk, mis. <b><i>…</i></b>). Jangan memakai Markdown (**…**) atau tag lain. Kolom lain selalu teks polos.
- Daftar di dalam sel kolom langkah: satu butir per baris (dipisah \\n), diawali "• " untuk poin atau "1. ", "2. ", … untuk nomor.`;

/** Isian formulir "Susun SOP baru" di dialog Asisten AI. */
export const blankSop = () => ({
  nama: '', unit: '', nomor: '', tujuan: '', pelaksana: '', alur: '', keputusan: '',
  dasarHukum: '', kualifikasi: '', keterkaitan: '', peralatan: '', peringatan: '', pencatatan: '', catatan: ''
});

/** Isian formulir sebagai deskripsi proses untuk prompt; '' bila belum ada yang diisi. */
export function sopText(s = {}) {
  const t = (v) => String(v ?? '').trim();
  const out = [];
  const line = (label, v) => t(v) && out.push(`${label}: ${t(v)}`);
  const block = (label, v) => t(v) && out.push(`${label}:\n${t(v)}`);
  line('Nama SOP', s.nama);
  line('Unit kerja', s.unit);
  line('Nomor SOP', s.nomor);
  block('Tujuan dan ruang lingkup', s.tujuan);
  block('Pelaksana (urutan kolom diagram alir)', s.pelaksana);
  block('Urutan kegiatan', s.alur);
  block('Titik pemeriksaan/persetujuan', s.keputusan);
  block('Dasar hukum', s.dasarHukum);
  block('Kualifikasi pelaksana', s.kualifikasi);
  block('Keterkaitan', s.keterkaitan);
  block('Peralatan/perlengkapan', s.peralatan);
  block('Peringatan', s.peringatan);
  block('Pencatatan dan pendataan', s.pencatatan);
  block('Catatan lain', s.catatan);
  return out.join('\n');
}

/** `sop`: isian formulir (lihat blankSop) atau teks deskripsi bebas. */
export function aiPrompt(sop = '') {
  const filled = typeof sop !== 'string';
  const desc =
    (filled ? sopText(sop) : sop.trim()) ||
    '[TULIS DI SINI: nama SOP, unit kerja, siapa saja yang terlibat, dan urutan prosesnya]';
  const today = todayIso();
  const base = example();
  const sample = {
    ...base,
    header: { ...base.header, nomor: DEFAULTS.nomor || '', tglPembuatan: today, tglRevisi: today, tglEfektif: today }
  };
  return `Buatkan dokumen SOP (Standar Operasional Prosedur) instansi pemerintah/perguruan tinggi Indonesia dalam format JSON untuk aplikasi "SOP Editor".

DESKRIPSI PROSES:
${desc}

${formatRules(`- header: isi semua kolom teks. "institution" boleh beberapa baris (pisahkan dengan \\n), ditulis HURUF KAPITAL dari kementerian sampai unit kerja. "namaSop" ditulis dengan huruf kapital di awal tiap kata (mis. "Pengajuan Cuti Akademik"), bukan huruf kapital semua. Jangan menyertakan logo atau tanda tangan.
${nomorRule()}
- Tanggal: isi "tglPembuatan", "tglRevisi", dan "tglEfektif" dengan tanggal hari ini, "${today}" (format YYYY-MM-DD).
- Pengesah: ${pengesahRule() ? `kecuali deskripsi menyebut pejabat lain, ${pengesahRule()}; kolom pengesah lainnya isi sesuai deskripsi atau ""` : 'isi jabatan, nama, dan NIP pengesah hanya bila deskripsi menyebutnya; bila tidak, isi "" tanpa mengarang'}.
- Dasar hukum: gunakan peraturan yang benar-benar ada; bila ragu, tulis "[lengkapi: …]" alih-alih mengarang nomor peraturan.`)}
${filled ? `- Bagian yang disebut deskripsi (pelaksana, urutan kegiatan, dan butir dasar hukum, kualifikasi, keterkaitan, peralatan, peringatan, pencatatan) dipakai apa adanya: jangan diganti, dikurangi, atau ditambah. Lengkapi hanya yang tidak disebut.
- Urutan kegiatan yang ditulis "Pelaksana: kegiatan" memakai pelaksana itu; waktu dalam kurung (mis. "(1 hari)") menjadi "waktu". Kegiatan tanpa pelaksana diberi pelaksana yang paling sesuai.
- Titik pemeriksaan/persetujuan yang disebut menjadi langkah "decision" dengan tujuan cabang "tidak" sesuai deskripsi.
` : ''}- Tulis istilah asing dengan <i>miring</i>. Jangan memakai format tebal (<b>) sama sekali; format lain seperlunya saja.
- Gunakan bahasa Indonesia baku.

CONTOH STRUKTUR (isi dengan proses di atas, jangan disalin isinya, kecuali nomor dan tanggal sesuai aturan di atas):
${JSON.stringify(sample, null, 2)}`;
}

/** Dokumen untuk dikirim ke AI: tanpa jalur garis manual (dipulihkan saat jawaban dibuka). */
export function docForAi(doc) {
  return { ...doc, steps: doc.steps.map(({ route: _, ...s }) => s) };
}

/** Prompt untuk merevisi dokumen yang sedang dibuka sesuai instruksi pengguna. */
export function aiRevisePrompt(doc, instruction = '') {
  const ins = instruction.trim() || '[TULIS DI SINI: perubahan yang diinginkan, mis. "pecah langkah 3 menjadi dua", "rapikan keterangan", "tambahkan dasar hukum terbaru"]';
  return `Berikut dokumen SOP (Standar Operasional Prosedur) dalam format JSON aplikasi "SOP Editor". Revisi dokumen ini sesuai instruksi, lalu kembalikan dokumen LENGKAP hasil revisinya.

INSTRUKSI REVISI:
${ins}

ATURAN REVISI:
- Ubah hanya bagian yang diminta instruksi; bagian lain disalin persis apa adanya (teks, format, urutan, dan "id").
- Pertahankan "id" pelaksana dan langkah yang sudah ada. Langkah atau pelaksana baru diberi id baru yang belum dipakai.
- Bila langkah dihapus atau disisipkan, periksa kembali "next" dan "alt" langkah lain agar alur tetap benar.
- Teks baru atau yang diubah tidak memakai format tebal (<b>), kecuali instruksi memintanya.
- Bila instruksi tidak jelas atau tidak bisa dilakukan, tetap kembalikan dokumen utuh tanpa perubahan pada bagian itu.

${formatRules(`- header: salin dari dokumen kecuali instruksi meminta perubahan. Tanggal memakai format YYYY-MM-DD.`)}

DOKUMEN SAAT INI:
${JSON.stringify(docForAi(doc), null, 2)}`;
}

/**
 * Prompt untuk menyalin SOP lama yang dilampirkan pengguna di chat AI.
 * `update`: kop dan pengesah diganti dengan bawaan saat ini (SOP lama biasanya disahkan ulang).
 */
export function aiImportPrompt(note = '', update = true) {
  const extra = note.trim() ? `\nCATATAN TAMBAHAN DARI PENGGUNA (utamakan bila bertentangan dengan aturan di bawah):\n${note.trim()}\n` : '';
  // Hanya kolom yang sudah diatur admin yang diperbarui; sisanya disalin dari dokumen.
  const updates = [
    ...(DEFAULTS.institution ? [`"institution" diisi "${DEFAULTS.institution.replace(/\n/g, '\\n')}"`] : []),
    ...(pengesahSet().length ? [`pengesah diperbarui: ${pengesahRule()}`] : [])
  ];
  const header = update && updates.length
    ? `- header: salin semua kolom dari dokumen (nomor SOP, nama SOP, tanggal, kop, pengesah). Namun ${updates.join(', dan ')}.`
    : `- header: salin semua kolom dari dokumen apa adanya, termasuk kop instansi ("institution", baris dipisah \\n) dan pengesah (jabatan, nama, NIP).`;
  return `Saya melampirkan dokumen SOP (Standar Operasional Prosedur) lama, berupa PDF, Word, atau foto/pindaian. Salin isinya menjadi JSON untuk aplikasi "SOP Editor".
${extra}
CARA MEMBACA DOKUMEN:
- Halaman identitas: kotak kop (logo dan nama instansi), lalu baris NOMOR SOP, TGL PEMBUATAN, TGL REVISI, TGL EFEKTIF, DISAHKAN OLEH, NAMA SOP, serta bagian DASAR HUKUM, KUALIFIKASI PELAKSANA, KETERKAITAN, PERALATAN/PERLENGKAPAN, PERINGATAN, dan PENCATATAN DAN PENDATAAN.
- Halaman diagram alir: tabel dengan kolom No., Kegiatan, Pelaksana (satu kolom per pelaksana), Mutu Baku (Kelengkapan, Waktu, Output), dan Keterangan. Bila tabel berlanjut ke beberapa halaman, gabungkan semua barisnya menjadi satu daftar langkah dan abaikan kepala tabel yang berulang.
- Pelaksana sebuah langkah adalah kolom tempat simbolnya berada. Simbol oval/sudut membulat = "terminator", persegi panjang = "process", belah ketupat = "decision".
- Ikuti panah: lompatan ke langkah yang bukan langkah berikutnya diisi di "next"; cabang keputusan memakai label di dekat panahnya ("Ya"/"Tidak", "Valid"/"Tidak Valid", dsb.) sebagai yesLabel/noLabel, dengan tujuan cabang "tidak" di "alt". Konektor antarhalaman (lingkaran/segilima berhuruf) hanya penyambung, bukan langkah.
- Butir bernomor pada bagian identitas → "numbered": true; tanpa nomor → false. Bagian yang kosong atau berisi "-" → items [].

ATURAN PENYALINAN:
- Salin teks persis seperti di dokumen (ejaan, huruf kapital, singkatan, nomor peraturan). Jangan meringkas, menambah, atau memperbaiki isi.
- Pertahankan format tebal, miring, dan garis bawah pada butir dan sel tabel memakai tag di bawah.
- Tanggal ditulis YYYY-MM-DD (mis. "20 Oktober 2023" → "2023-10-20"); kosongkan ("") bila tidak ada.
- Teks yang tidak terbaca ditulis "[tidak terbaca]". Jangan menyertakan logo, tanda tangan, atau stempel.

${formatRules(header)}

CONTOH STRUKTUR (hanya bentuknya; isinya harus dari dokumen terlampir):
${JSON.stringify(example(), null, 2)}`;
}
