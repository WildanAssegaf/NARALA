/* NARALA v2.1 — Auto-Plot Prioritas 1-Klik (Gaji + TPG, Siklus Jan–Des, Tabungan & Dana Darurat).
   Urutan: konfigurasi, util, state, perhitungan & auto-plot, database, tampilan, form, backup, ekspor, event. */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, setDoc, deleteDoc, writeBatch }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

/* ================= 1. KONFIGURASI ================= */
const firebaseConfig = {
  apiKey: "AIzaSyCaUVt3lWyCU8bZwWjLn5A96gABMkhiVZQ",
  authDomain: "narala-907cb.firebaseapp.com",
  projectId: "narala-907cb",
  storageBucket: "narala-907cb.appspot.com",
  messagingSenderId: "1044785159957",
  appId: "1:1044785159957:web:cc650c3151a75a3c84131c"
};

const AWAL = {
  gaji: 3900000,
  tpg: 3100000,
  anggaran: 3000000,
  alokasiTabungan: 1200000,
  alokasiDarurat: 1000000,
  targetTabungan: 12000000,
  targetDarurat: 28800000,
  tetap: [
    ["cicilan", "Cicilan rumah", 1100000],
    ["listrik", "Listrik", 500000],
    ["wifi", "WiFi", 150000],
    ["sampah-air", "Air dan sampah", 50000]
  ],
  kategori: [
    ["makan", "Makan", "utensils"],
    ["minuman", "Minuman", "cup-soda"],
    ["anak", "Kebutuhan anak", "baby"],
    ["transportasi", "Transportasi", "bus"],
    ["belanja", "Dapur & belanja", "shopping-bag"],
    ["rumah", "Kebutuhan rumah", "house"],
    ["kesehatan", "Kesehatan", "heart-pulse"],
    ["hiburan", "Hiburan", "clapperboard"],
    ["lainnya", "Lainnya", "shapes"]
  ]
};

const BULAN = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember"
];
const BULAN_PENDEK = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

const HALAMAN = [
  ["dashboard", "Dashboard", "layout-dashboard"],
  ["transaksi", "Transaksi", "arrow-left-right"],
  ["anggaran", "Anggaran", "wallet"],
  ["darurat", "Tabungan & Darurat", "piggy-bank"],
  ["riwayat", "Siklus Jan–Des", "calendar-range"],
  ["laporan", "Laporan", "file-text"],
  ["pengaturan", "Pengaturan", "settings"]
];

/* ================= 2. UTIL ================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rp = n => (n < 0 ? "-" : "") + "Rp" + Math.abs(Math.round(n || 0)).toLocaleString("id-ID");
const rpRingkas = n => Math.abs(n) >= 1e6 ? (n / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " jt"
  : Math.abs(n) >= 1e3 ? Math.round(n / 1e3) + " rb" : String(n);
const angka = s => { const t = String(s ?? "").trim(); const n = Number(t.replace(/\D/g, "")) || 0; return (t.startsWith("-") ? -n : n) || 0; };
const bulatPos = n => Math.max(0, Math.round(Number(n) || 0));
const potong = (s, max = 200) => String(s ?? "").slice(0, max);
const uid = () => crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const jumlah = (arr, f = x => x.nominal) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);

const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const hariIni = () => iso(new Date());
const toDate = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const tambahHari = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
const selisihHari = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
const tgl = (s, opt = { day: "numeric", month: "short", year: "numeric" }) => s ? toDate(s).toLocaleDateString("id-ID", opt) : "-";

const kunciBulan = (y, mIdx) => `${y}-${String(mIdx + 1).padStart(2, "0")}`;
const namaBulan = k => {
  if (!k || !/^\d{4}-\d{2}$/.test(k)) return "";
  const [y, m] = k.split("-").map(Number);
  return `${BULAN[m - 1]} ${y}`;
};
const bulanBerikut = k => {
  const [y, m] = (k || hariIni().slice(0, 7)).split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

const gajianDi = (y, mIdx, n) => new Date(y, mIdx, Math.min(n, new Date(y, mIdx + 1, 0).getDate()));
function hariSiklus(mulai, bulanKey, tglGajian = 1) {
  if (bulanKey && /^\d{4}-\d{2}$/.test(bulanKey)) {
    const [y, m] = bulanKey.split("-").map(Number);
    const nextY = m === 12 ? y + 1 : y;
    const nextM = m === 12 ? 0 : m;
    const target = iso(gajianDi(nextY, nextM, Math.max(1, Math.min(31, Number(tglGajian) || 1))));
    const d = selisihHari(mulai, target);
    if (d >= 1 && d <= 62) return d;
    if (d > 62) return 62;
  }
  const d = toDate(mulai);
  let g = gajianDi(d.getFullYear(), d.getMonth(), Number(tglGajian) || 1);
  if (g <= d) g = gajianDi(d.getFullYear(), d.getMonth() + 1, Number(tglGajian) || 1);
  return Math.max(1, Math.min(62, selisihHari(mulai, iso(g)) || 30));
}

function toast(msg, error = false) {
  const t = document.createElement("div");
  t.className = "toast" + (error ? " error" : "");
  t.textContent = msg;
  $("#toasts").append(t);
  setTimeout(() => t.remove(), error ? 6000 : 3200);
}
const loading = on => { $("#loading").hidden = !on; };
const icons = () => window.lucide?.createIcons();
const simpanLokal = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const bacaLokal = k => { try { return localStorage.getItem(k); } catch { return null; } };

/* ================= 3. STATE ================= */
let auth, db, user = null, unsubs = [];
let data = kosong();
let meta = {};
let halaman = "dashboard";
let tahunSiklus = new Date().getFullYear();
let tahunInit = false;
const charts = {};
function kosong() { return { settings: {}, categories: [], periods: [], tx: [], df: [] }; }

const gajiDef = () => data.settings.gajiDefault !== undefined ? Number(data.settings.gajiDefault) : AWAL.gaji;
const tpgDef = () => data.settings.tpgDefault !== undefined ? Number(data.settings.tpgDefault) : AWAL.tpg;
const tglGajianDef = () => Math.max(1, Math.min(31, Number(data.settings.tglGajian) || 1));

const isAutoDf = d => String(d?.id || "").startsWith("auto-tab-") || String(d?.id || "").startsWith("auto-dar-");
const isManualGoalDf = d => !isAutoDf(d) && !String(d?.id || "").startsWith("bebas-");

function normPeriode(raw) {
  const bulan = raw.bulan && /^\d{4}-\d{2}$/.test(raw.bulan) ? raw.bulan : raw.mulai.slice(0, 7);
  const tahun = Number(raw.tahun) || Number(bulan.slice(0, 4));
  const legacy = raw.gajiMasuk === undefined && raw.tpgMasuk === undefined;
  const gajiMasuk = legacy ? (Number(raw.gaji) || 0) > 0 : !!raw.gajiMasuk;
  const gajiNominal = legacy ? (Number(raw.gaji) || 0) : bulatPos(raw.gajiNominal);
  const gajiTgl = raw.gajiTgl || (gajiMasuk ? raw.mulai : "");
  const tpgMasuk = legacy ? false : !!raw.tpgMasuk;
  const tpgNominal = legacy ? 0 : bulatPos(raw.tpgNominal);
  const tpgTgl = raw.tpgTgl || (tpgMasuk ? raw.mulai : "");
  return {
    ...raw, bulan, tahun,
    gajiRencana: raw.gajiRencana !== undefined ? bulatPos(raw.gajiRencana) : (legacy && raw.gaji > 0 ? bulatPos(raw.gaji) : gajiDef()),
    tpgRencana: raw.tpgRencana !== undefined ? bulatPos(raw.tpgRencana) : tpgDef(),
    gajiMasuk, gajiNominal, gajiTgl,
    tpgMasuk, tpgNominal, tpgTgl,
    alokasiTabungan: raw.alokasiTabungan !== undefined ? bulatPos(raw.alokasiTabungan) : (legacy ? 0 : AWAL.alokasiTabungan),
    alokasi: bulatPos(raw.alokasi),
    anggaran: bulatPos(raw.anggaran),
    saldoAwal: Math.round(Number(raw.saldoAwal) || 0),
    hari: Math.max(1, Math.min(62, Math.round(Number(raw.hari) || 30))),
    tetap: Array.isArray(raw.tetap) ? raw.tetap : []
  };
}

/* ================= 4. PERHITUNGAN & AUTO-PLOT ================= */
const periodeUrut = () => data.periods.map(normPeriode).sort((a, b) => a.mulai.localeCompare(b.mulai));
const periodeAktif = () => periodeUrut().at(-1);
const kategori = id => data.categories.find(c => c.id === id) || { nama: "Tanpa kategori", ikon: "shapes", harian: true };
const kantongOf = d => d.kantong === "tabungan" ? "tabungan" : "darurat";

function saldoKantong(kantong, sampai = "9999-12-31", list = data.df) {
  const awal = kantong === "tabungan" ? (Number(data.settings.tabunganAwal) || 0) : (Number(data.settings.dfAwal) || 0);
  return awal + jumlah(list.filter(d => kantongOf(d) === kantong && d.tanggal <= sampai), d => d.tipe === "setor" ? d.nominal : -d.nominal);
}
const kantongValid = (kantong, list) =>
  list.filter(d => kantongOf(d) === kantong).every(d => saldoKantong(kantong, d.tanggal, list) >= 0);

/* Mesin waterfall auto-plot: Tagihan Utama -> Harian -> Tabungan Keluarga & Anak -> Dana Darurat Keluarga -> Kelebihan. */
function hitungPlot(raw, batasAkhir = "9999-12-31", listDf = data.df) {
  const p = normPeriode(raw);
  const gajiMasukHitung = p.gajiMasuk && (batasAkhir === "9999-12-31" || !p.gajiTgl || p.gajiTgl <= batasAkhir) ? p.gajiNominal : 0;
  const tpgMasukHitung = p.tpgMasuk && (batasAkhir === "9999-12-31" || !p.tpgTgl || p.tpgTgl <= batasAkhir) ? p.tpgNominal : 0;
  const totalDanaPlot = gajiMasukHitung + tpgMasukHitung;
  let sisa = totalDanaPlot;

  const posTetap = p.tetap.map(item => {
    const target = bulatPos(item.nominal);
    const terplot = Math.min(sisa, target);
    sisa -= terplot;
    return {
      id: item.id, nama: item.nama, target, terplot,
      dibayar: !!item.dibayar, penuh: target === 0 || terplot >= target
    };
  });
  const targetTetap = jumlah(posTetap, x => x.target);
  const plotTetap = jumlah(posTetap, x => x.terplot);
  const tagihanTerkunci = jumlah(posTetap.filter(x => !x.dibayar), x => x.terplot);

  const targetHarian = p.anggaran;
  const plotHarian = Math.min(sisa, targetHarian);
  sisa -= plotHarian;

  const targetTabungan = p.alokasiTabungan;
  const plotTabungan = Math.min(sisa, targetTabungan);
  sisa -= plotTabungan;

  const targetDarurat = p.alokasi;
  const plotDarurat = Math.min(sisa, targetDarurat);
  sisa -= plotDarurat;

  const plotBebas = Math.max(0, sisa);

  /* Kurangi dengan setoran manual biasa (bukan auto / sweep bebas) di siklus yang sama agar tidak dobel setor. */
  const dfDalam = listDf.filter(d => d.tanggal >= p.mulai && d.tanggal <= batasAkhir);
  const manualSetorTab = jumlah(dfDalam.filter(d => isManualGoalDf(d) && kantongOf(d) === "tabungan" && d.tipe === "setor"));
  const manualSetorDar = jumlah(dfDalam.filter(d => isManualGoalDf(d) && kantongOf(d) === "darurat" && d.tipe === "setor"));
  const autoTabNominal = Math.max(0, plotTabungan - manualSetorTab);
  const autoDarNominal = Math.max(0, plotDarurat - manualSetorDar);

  const autoTabId = "auto-tab-" + p.id;
  const autoDarId = "auto-dar-" + p.id;
  const dfTabRec = listDf.find(d => d.id === autoTabId);
  const dfDarRec = listDf.find(d => d.id === autoDarId);
  const butuhSinkron = (bulatPos(dfTabRec?.nominal) !== autoTabNominal) || (bulatPos(dfDarRec?.nominal) !== autoDarNominal);

  return {
    gajiMasukHitung, tpgMasukHitung, totalDanaPlot,
    posTetap, targetTetap, plotTetap, tagihanTerkunci,
    targetHarian, plotHarian,
    targetTabungan, plotTabungan, manualSetorTab, autoTabNominal,
    targetDarurat, plotDarurat, manualSetorDar, autoDarNominal,
    plotBebas, autoTabId, autoDarId, butuhSinkron
  };
}

function tanggalAutoPlot(p, akhirBatas) {
  const kandidat = [];
  if (p.gajiMasuk && p.gajiTgl) kandidat.push(p.gajiTgl);
  if (p.tpgMasuk && p.tpgTgl) kandidat.push(p.tpgTgl);
  let t = kandidat.length ? kandidat.sort().at(-1) : p.mulai;
  if (t < p.mulai) t = p.mulai;
  if (akhirBatas && akhirBatas !== "9999-12-31" && t > akhirBatas) t = akhirBatas;
  return t;
}

function hitung(raw, batasAkhir) {
  const p = normPeriode(raw);
  const urut = periodeUrut();
  const idx = urut.findIndex(x => x.id === p.id);
  const berikut = idx >= 0 ? urut[idx + 1] : null;
  const akhirRencana = berikut ? tambahHari(berikut.mulai, -1) : tambahHari(p.mulai, p.hari - 1);
  const akhir = batasAkhir || (berikut ? akhirRencana : "9999-12-31");
  const dalam = t => t.tanggal >= p.mulai && t.tanggal <= akhir;

  const tx = data.tx.filter(dalam);
  const df = data.df.filter(dalam);
  const masukLain = tx.filter(t => t.tipe === "masuk");
  const keluar = tx.filter(t => t.tipe === "keluar");
  const harian = keluar.filter(t => kategori(t.kategori).harian !== false);
  const tetap = p.tetap;

  const plot = hitungPlot(p, akhir, data.df);
  const pemasukan = plot.gajiMasukHitung + plot.tpgMasukHitung + jumlah(masukLain);
  const tetapDibayar = jumlah(tetap.filter(f => f.dibayar));
  const belumDibayar = jumlah(tetap.filter(f => !f.dibayar));
  const variabel = jumlah(keluar);
  const pengeluaran = tetapDibayar + variabel;

  const setorDarurat = jumlah(df.filter(d => kantongOf(d) === "darurat" && d.tipe === "setor"));
  const tarikDarurat = jumlah(df.filter(d => kantongOf(d) === "darurat" && d.tipe === "tarik"));
  const setorTabungan = jumlah(df.filter(d => kantongOf(d) === "tabungan" && d.tipe === "setor"));
  const tarikTabungan = jumlah(df.filter(d => kantongOf(d) === "tabungan" && d.tipe === "tarik"));
  const setor = setorDarurat + setorTabungan;
  const tarik = tarikDarurat + tarikTabungan;

  /* Saldo kas nyata di rekening/dompet */
  const saldo = p.saldoAwal + pemasukan - pengeluaran - setor + tarik;
  const kasBersihHarian = saldo - belumDibayar;

  /* Anggaran harian aktif otomatis diambil dari plotHarian hasil Gaji/TPG yang SUDAH masuk */
  const masukKeAnggaran = jumlah(masukLain.filter(t => t.keAnggaran));
  const sudahAdaMasuk = p.gajiMasuk || p.tpgMasuk;
  let sumberHarian = "kosong";
  let anggaran = masukKeAnggaran;
  if (sudahAdaMasuk) {
    sumberHarian = "terplot";
    anggaran = plot.plotHarian + masukKeAnggaran;
  } else if (p.saldoAwal > 0) {
    sumberHarian = "bawaan";
    anggaran = Math.max(0, p.saldoAwal - belumDibayar + masukKeAnggaran);
  }

  const terpakai = jumlah(harian);
  const sisaAnggaran = anggaran - terpakai;
  const persen = anggaran > 0 ? terpakai / anggaran * 100 : (terpakai > 0 ? 100 : 0);

  const now = hariIni();
  const hariPeriode = berikut ? Math.max(1, selisihHari(p.mulai, berikut.mulai)) : p.hari;
  const sisaHari = berikut ? 0 : Math.max(0, Math.min(p.hari, selisihHari(now, akhirRencana) + 1));
  const lewatEstimasi = !berikut && now > akhirRencana;
  const hariIniKeluar = jumlah(harian.filter(t => t.tanggal === now));
  const pembagiHari = Math.max(1, sisaHari);
  const batas = Math.max(0, Math.floor((sisaAnggaran + hariIniKeluar) / pembagiHari));
  const besok = Math.max(0, Math.floor(sisaAnggaran / Math.max(1, sisaHari - 1)));

  /* Proyeksi batas harian bila Gaji + TPG keduanya sudah masuk penuh */
  const anggaranPenuh = p.anggaran + masukKeAnggaran;
  const batasPenuh = Math.max(0, Math.floor((anggaranPenuh - terpakai + hariIniKeluar) / pembagiHari));

  const targetPemasukan = p.saldoAwal + p.gajiRencana + p.tpgRencana + jumlah(masukLain);
  const totalPosRencana = jumlah(tetap) + p.anggaran + p.alokasiTabungan + p.alokasi;

  return {
    p, plot, berikut, tx, df, masukLain, keluar, tetap, harian, akhirRencana, hariPeriode, sisaHari, lewatEstimasi,
    gajiMasukHitung: plot.gajiMasukHitung, tpgMasukHitung: plot.tpgMasukHitung, pemasukan,
    tetapDibayar, belumDibayar, variabel, pengeluaran,
    setorDarurat, tarikDarurat, setorTabungan, tarikTabungan, setor, tarik, saldo, kasBersihHarian,
    sumberHarian, anggaran, anggaranPenuh, terpakai, sisaAnggaran, persen,
    hariIniKeluar, batas, besok, batasPenuh, targetPemasukan, totalPosRencana
  };
}

const status = (pakai, batas) => pakai > batas ? ["over", "Melebihi batas", "octagon-alert"]
  : pakai > 0 && pakai >= batas * 0.8 ? ["warn", "Mendekati batas", "triangle-alert"]
  : ["ok", "Aman", "circle-check"];

function perHari(s) {
  let sebelum = 0;
  return Array.from({ length: s.hariPeriode }, (_, i) => {
    const tanggal = tambahHari(s.p.mulai, i);
    const pakai = jumlah(s.harian.filter(t => t.tanggal === tanggal));
    const batas = Math.max(0, Math.floor((s.anggaran - sebelum) / Math.max(1, s.hariPeriode - i)));
    sebelum += pakai;
    return { tanggal, pakai, batas };
  });
}

/* ================= 5. DATABASE ================= */
const ref = (koleksi, id) => doc(db, "users", user.uid, koleksi, id);
const gagal = e => {
  console.error(e);
  toast(e.code === "permission-denied" ? "Akses ditolak. Periksa Firebase Security Rules." : "Gagal menyimpan: " + e.message, true);
};
function simpan(koleksi, id, isi) {
  setDoc(ref(koleksi, id), isi).catch(gagal);
  jadwalkanBackup();
}
function hapus(koleksi, id) {
  deleteDoc(ref(koleksi, id)).catch(gagal);
  jadwalkanBackup();
}
const tanpaId = ({ id, ...isi }) => isi;
const simpanSettings = patch => simpan("data", "settings", { ...data.settings, ...patch });

function buatPayloadPeriode(raw) {
  const p = normPeriode(raw);
  return {
    mulai: p.mulai,
    hari: Math.max(1, Math.min(62, Math.round(p.hari))),
    gaji: bulatPos(p.gajiMasuk ? p.gajiNominal : 0),
    anggaran: bulatPos(p.anggaran),
    alokasi: bulatPos(p.alokasi),
    saldoAwal: Math.round(Number(p.saldoAwal) || 0),
    tetap: (p.tetap || []).map(x => ({
      id: String(x.id || uid()),
      nama: potong(x.nama, 120),
      nominal: bulatPos(x.nominal),
      dibayar: !!x.dibayar
    })),
    bulan: p.bulan,
    tahun: p.tahun,
    gajiRencana: bulatPos(p.gajiRencana),
    tpgRencana: bulatPos(p.tpgRencana),
    gajiMasuk: !!p.gajiMasuk,
    gajiTgl: p.gajiTgl || "",
    gajiNominal: bulatPos(p.gajiNominal),
    tpgMasuk: !!p.tpgMasuk,
    tpgTgl: p.tpgTgl || "",
    tpgNominal: bulatPos(p.tpgNominal),
    alokasiTabungan: bulatPos(p.alokasiTabungan)
  };
}

const simpanPeriode = raw => simpan("periods", normPeriode(raw).id, buatPayloadPeriode(raw));

/* Simpan periode sekaligus auto-plot ke Tabungan & Dana Darurat dalam 1 writeBatch atomik */
function simpanPeriodeDanPlot(raw) {
  const p = normPeriode(raw);
  const urut = periodeUrut();
  const idx = urut.findIndex(x => x.id === p.id);
  const berikut = idx >= 0 ? urut[idx + 1] : null;
  const akhirRencana = berikut ? tambahHari(berikut.mulai, -1) : tambahHari(p.mulai, p.hari - 1);
  const akhir = berikut ? akhirRencana : "9999-12-31";
  const plot = hitungPlot(p, akhir, data.df);
  const tglPlot = tanggalAutoPlot(p, akhir);

  const existingTab = data.df.find(d => d.id === plot.autoTabId);
  const existingDar = data.df.find(d => d.id === plot.autoDarId);

  const simulasi = data.df.filter(d => d.id !== plot.autoTabId && d.id !== plot.autoDarId);
  if (plot.autoTabNominal > 0) simulasi.push({ id: plot.autoTabId, kantong: "tabungan", tipe: "setor", tanggal: tglPlot, nominal: plot.autoTabNominal });
  if (plot.autoDarNominal > 0) simulasi.push({ id: plot.autoDarId, kantong: "darurat", tipe: "setor", tanggal: tglPlot, nominal: plot.autoDarNominal });

  if ((existingTab && plot.autoTabNominal < existingTab.nominal && !kantongValid("tabungan", simulasi))
    || (existingDar && plot.autoDarNominal < existingDar.nominal && !kantongValid("darurat", simulasi))) {
    toast("Tidak bisa mengurangi plot otomatis karena sebagian saldo Tabungan/Darurat sudah ditarik.", true);
    return null;
  }

  const b = writeBatch(db);
  b.set(ref("periods", p.id), buatPayloadPeriode(p));
  if (plot.autoTabNominal > 0) {
    b.set(ref("df", plot.autoTabId), {
      kantong: "tabungan",
      tipe: "setor",
      tanggal: tglPlot,
      nominal: bulatPos(plot.autoTabNominal),
      keterangan: potong(`Plot otomatis ${namaBulan(p.bulan)}`, 200),
      dibuat: existingTab?.dibuat || Date.now()
    });
  } else if (existingTab) {
    b.delete(ref("df", plot.autoTabId));
  }
  if (plot.autoDarNominal > 0) {
    b.set(ref("df", plot.autoDarId), {
      kantong: "darurat",
      tipe: "setor",
      tanggal: tglPlot,
      nominal: bulatPos(plot.autoDarNominal),
      keterangan: potong(`Plot otomatis ${namaBulan(p.bulan)}`, 200),
      dibuat: existingDar?.dibuat || Date.now()
    });
  } else if (existingDar) {
    b.delete(ref("df", plot.autoDarId));
  }
  b.commit().then(() => jadwalkanBackup()).catch(gagal);
  return plot;
}

function dengarkan() {
  unsubs.forEach(f => f());
  data = kosong();
  meta = {};
  tahunInit = false;
  let dicek = false;
  const sumber = { settings: "data", categories: "categories", periods: "periods", tx: "tx", df: "df" };
  unsubs = Object.entries(sumber).map(([key, koleksi]) =>
    onSnapshot(collection(db, "users", user.uid, koleksi), { includeMetadataChanges: true }, snap => {
      const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      data[key] = key === "settings" ? (rows.find(r => r.id === "settings") || {}) : rows;
      meta[key] = { cache: snap.metadata.fromCache, pending: snap.metadata.hasPendingWrites };
      statusSync();
      if (Object.keys(meta).length < 5) return;
      if (!data.periods.length) {
        if (!meta.periods.cache && !dicek) { dicek = true; isiDataAwal(); }
        else if (meta.periods.cache) $("#page-sub").textContent = "Menunggu koneksi untuk memeriksa data Anda…";
        return;
      }
      if (!tahunInit) {
        tahunInit = true;
        tahunSiklus = periodeAktif().tahun || new Date().getFullYear();
      }
      loading(false);
      render();
    }, e => {
      loading(false);
      meta.error = true;
      statusSync();
      gagal(e);
    }));
}

function isiDataAwal() {
  const b = writeBatch(db);
  const mulai = hariIni();
  const bulan = mulai.slice(0, 7);
  b.set(ref("data", "settings"), {
    tglGajian: 1, gajiDefault: AWAL.gaji, tpgDefault: AWAL.tpg,
    dfTarget: AWAL.targetDarurat, dfAwal: 0,
    tabunganTarget: AWAL.targetTabungan, tabunganAwal: 0,
    backupUrl: ""
  }, { merge: true });
  AWAL.kategori.forEach(([id, nama, ikon], i) => b.set(ref("categories", id), { nama, ikon, harian: true, urut: i }));
  b.set(ref("periods", uid()), {
    mulai, hari: hariSiklus(mulai, bulan, 1), bulan, tahun: Number(bulan.slice(0, 4)),
    gaji: 0, gajiRencana: AWAL.gaji, tpgRencana: AWAL.tpg,
    gajiMasuk: false, gajiTgl: "", gajiNominal: 0,
    tpgMasuk: false, tpgTgl: "", tpgNominal: 0,
    anggaran: AWAL.anggaran, alokasiTabungan: AWAL.alokasiTabungan, alokasi: AWAL.alokasiDarurat, saldoAwal: 0,
    tetap: AWAL.tetap.map(([id, nama, nominal]) => ({ id, nama, nominal, dibayar: false }))
  });
  b.commit().catch(gagal);
}

function statusSync() {
  const list = Object.values(meta).filter(m => typeof m === "object");
  const [cls, teks] = meta.error ? ["over", "Gagal sinkron"]
    : !navigator.onLine ? ["warn", "Offline, tersimpan di perangkat"]
    : list.length < 5 || list.some(m => m.pending || m.cache) ? ["warn", "Menyinkronkan"]
    : ["ok", "Tersinkron"];
  const el = $("#sync");
  el.className = "sync " + cls;
  el.title = teks;
  el.innerHTML = `<span>${teks}</span>`;
}
const sudahSinkron = () => navigator.onLine && !meta.error && ["settings", "categories", "periods", "tx", "df"]
  .every(k => meta[k] && !meta[k].cache && !meta[k].pending);

/* ================= 6. TAMPILAN ================= */
const kosongHtml = (ikon, teks) => `<div class="empty"><i data-lucide="${ikon}"></i><p>${teks}</p></div>`;
const tombol = (aksi, id, ikon, label) =>
  `<button class="icon-btn" data-action="${aksi}" data-id="${esc(id)}" aria-label="${label}" title="${label}"><i data-lucide="${ikon}"></i></button>`;

function barisTx(t) {
  const masuk = t.tipe === "masuk";
  const k = masuk ? { nama: "Pemasukan", ikon: "banknote" } : kategori(t.kategori);
  return `<li><span class="ico"><i data-lucide="${esc(k.ikon)}"></i></span>
    <span class="info"><b>${esc(t.keterangan || k.nama)}</b><small>${esc(k.nama)}, ${tgl(t.tanggal)}</small></span>
    <span class="amt ${masuk ? "ok" : ""}">${masuk ? "+" : "-"}${rp(t.nominal)}</span>
    <span class="acts">${tombol("edit-tx", t.id, "pencil", "Edit")}${tombol("del-tx", t.id, "trash-2", "Hapus")}</span></li>`;
}
const terbaru = (a, b) => b.tanggal.localeCompare(a.tanggal) || (b.dibuat || 0) - (a.dibuat || 0);

function render() {
  if (!data.periods.length) return;
  const [, judul] = HALAMAN.find(h => h[0] === halaman);
  const p = periodeAktif();
  const s = hitung(p);
  $("#page-title").textContent = judul;
  $("#page-sub").textContent = `${tgl(hariIni(), { weekday: "long", day: "numeric", month: "long" })} · Siklus ${namaBulan(p.bulan)} (${tgl(p.mulai)} – ${tgl(s.akhirRencana)})`;
  $("#user-name").textContent = user.displayName || user.email;
  ({
    dashboard: renderDashboard, transaksi: renderTransaksi, anggaran: renderAnggaran,
    darurat: renderDarurat, riwayat: renderRiwayat, laporan: renderLaporan, pengaturan: renderPengaturan
  })[halaman](s);
  icons();
  aturReveal();
}

/* ---------- Scroll reveal ---------- */
const gerakKurang = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const pilihReveal = el => [
  ...$$(".hero, .ledger, .panel, .filters, .report, .savings-grid, .year-bar, .cycle-grid", el),
  ...$$(":scope > .row, #dash-alert > .alert", el)
];
let pengamatReveal, rafReveal;

function buatPengamatReveal() {
  if (pengamatReveal || !("IntersectionObserver" in window) || gerakKurang()) return;
  pengamatReveal = new IntersectionObserver(entries => {
    entries.filter(e => e.isIntersecting).forEach((e, i) => {
      e.target.style.transitionDelay = `${Math.min(i * 60, 240)}ms`;
      e.target.classList.add("is-visible");
      pengamatReveal.unobserve(e.target);
    });
  }, { threshold: 0.01, rootMargin: "0px 0px -20px 0px" });
}

function resetReveal(el) {
  cancelAnimationFrame(rafReveal);
  if (!el) return;
  pilihReveal(el).forEach(node => {
    pengamatReveal?.unobserve(node);
    delete node.dataset.revealInit;
    node.style.transitionDelay = "";
    node.classList.remove("is-visible");
  });
}

function aturReveal() {
  const aktif = $(".page.active");
  if (!aktif) return;
  const nodes = pilihReveal(aktif);
  if (!nodes.length) return;
  if (!("IntersectionObserver" in window) || gerakKurang()) {
    nodes.forEach(n => n.classList.add("reveal", "is-visible"));
    return;
  }
  buatPengamatReveal();
  nodes.forEach(n => {
    if (n.dataset.revealInit) return;
    n.dataset.revealInit = "pending";
    n.classList.add("reveal");
    n.classList.remove("is-visible");
    n.style.transitionDelay = "";
  });
  cancelAnimationFrame(rafReveal);
  rafReveal = requestAnimationFrame(() => {
    rafReveal = requestAnimationFrame(() => {
      const kini = $(".page.active");
      if (!kini) return;
      pilihReveal(kini).forEach(n => {
        if (n.dataset.revealInit === "pending" && n.isConnected) {
          n.dataset.revealInit = "1";
          pengamatReveal.observe(n);
        }
      });
    });
  });
}

/* ---------- Panel Pos Auto-Plot ---------- */
function renderPlotPanel(s) {
  const el = $("#plot-panel");
  if (!el) return;
  const { p, plot } = s;

  const pct = (a, b) => b > 0 ? Math.min(100, a / b * 100) : (a > 0 ? 100 : 0);
  const kartuTetap = plot.posTetap.map(item => {
    const [bCls, bTxt] = item.dibayar ? ["ok", "Lunas ✓"]
      : item.penuh ? ["ok", "Terplot ✓"]
      : item.terplot > 0 ? ["warn", `Kurang ${rp(item.target - item.terplot)}`]
      : ["", p.gajiMasuk || p.tpgMasuk ? "Belum tertutup" : "Menunggu"];
    return `<div class="plot-card ${item.penuh || item.dibayar ? "is-full" : ""}">
      <div class="plot-top">
        <label class="plot-name"><input type="checkbox" data-paid="${esc(item.id)}" ${item.dibayar ? "checked" : ""} aria-label="Tandai lunas ${esc(item.nama)}"><span>${esc(item.nama)}</span></label>
        <span class="badge ${bCls}">${bTxt}</span>
      </div>
      <div class="plot-amt">${rp(item.terplot)} <small>/ ${rp(item.target)}</small></div>
      <div class="bar"><span class="${item.penuh || item.dibayar ? "" : item.terplot > 0 ? "warn" : ""}" style="width:${pct(item.terplot, item.target)}%"></span></div>
      <p class="plot-meta">${item.dibayar ? "Sudah dibayar (kas terpotong)." : item.penuh ? "Dana sudah dikunci. Centang jika sudah ditransfer." : "Menunggu dana gaji/TPG masuk."}</p>
    </div>`;
  }).join("");

  const bHarian = plot.plotHarian >= plot.targetHarian && plot.targetHarian > 0
    ? ["ok", "Penuh ✓"]
    : plot.plotHarian > 0 ? ["warn", `${Math.round(pct(plot.plotHarian, plot.targetHarian))}% terplot`]
    : ["", s.sumberHarian === "bawaan" ? "Dari bawaan" : "Menunggu"];
  const kartuHarian = `<div class="plot-card is-daily ${plot.plotHarian >= plot.targetHarian && plot.targetHarian > 0 ? "is-full" : ""}">
    <div class="plot-top">
      <span class="plot-name"><i data-lucide="shopping-basket"></i><span>Kebutuhan harian</span></span>
      <span class="badge ${bHarian[0]}">${bHarian[1]}</span>
    </div>
    <div class="plot-amt">${rp(s.sumberHarian === "terplot" ? plot.plotHarian : s.anggaran)} <small>/ ${rp(plot.targetHarian)}</small></div>
    <div class="bar"><span class="${s.persen > 100 ? "over" : s.persen >= 80 ? "warn" : ""}" style="width:${pct(s.terpakai, s.anggaran)}%"></span></div>
    <p class="plot-meta">Terpakai ${rp(s.terpakai)} · Sisa <b>${rp(s.sisaAnggaran)}</b> (${rp(s.batas)}/hari untuk ${s.sisaHari} hari).</p>
  </div>`;

  const statusKantong = (terplot, target, manual, isTab) => {
    const label = isTab ? "Tabungan Keluarga & Anak" : "Dana Darurat Keluarga";
    const ikon = isTab ? "piggy-bank" : "shield";
    const penuh = target > 0 && terplot >= target;
    const [bCls, bTxt] = penuh ? [isTab ? "blue" : "ok", "Otomatis masuk ✓"]
      : terplot > 0 ? ["warn", `${Math.round(pct(terplot, target))}% terisi`]
      : ["", !p.tpgMasuk ? "Menunggu TPG" : "Belum tertutup"];
    return `<div class="plot-card ${isTab ? "is-tab" : ""} ${penuh ? "is-full" : ""}">
      <div class="plot-top">
        <span class="plot-name"><i data-lucide="${ikon}"></i><span>${label}</span></span>
        <span class="badge ${bCls}">${bTxt}</span>
      </div>
      <div class="plot-amt">${rp(terplot)} <small>/ ${rp(target)}</small></div>
      <div class="bar"><span class="${isTab ? "blue" : ""}" style="width:${pct(terplot, target)}%"></span></div>
      <p class="plot-meta">${manual > 0 ? `Termasuk setor manual ${rp(manual)}. ` : ""}Saldo total saat ini: <b>${rp(saldoKantong(isTab ? "tabungan" : "darurat"))}</b>.</p>
    </div>`;
  };

  const kartuBebas = plot.plotBebas > 0 ? `<div class="plot-card is-surplus">
    <div class="plot-top">
      <span class="plot-name"><i data-lucide="sparkles"></i><span>Kelebihan dana</span></span>
      <span class="badge ok">Bebas</span>
    </div>
    <div class="plot-amt">${rp(plot.plotBebas)}</div>
    <p class="plot-meta">Seluruh pos bulan ini sudah penuh! Simpan kelebihan ini dengan 1 klik:</p>
    <div class="row" style="margin-top:.2rem;gap:.4rem">
      <button type="button" class="btn sm" data-action="sweep-tab" data-id="${plot.plotBebas}">Ke Tabungan</button>
      <button type="button" class="btn sm" data-action="sweep-dar" data-id="${plot.plotBebas}">Ke Darurat</button>
    </div>
  </div>` : "";

  const syncBar = plot.butuhSinkron
    ? `<div class="plot-sync-bar"><span>Ada selisih antara plot otomatis dan catatan Tabungan/Darurat (misalnya setelah pembaruan versi).</span>
        <button type="button" class="btn sm primary" data-action="sync-plot">Sinkronkan plot otomatis</button></div>` : "";

  el.innerHTML = `
    <div class="panel-head">
      <h2>Pos Terplot Otomatis — ${namaBulan(p.bulan)}</h2>
      <a href="#anggaran">Ubah nominal pos</a>
    </div>
    <p class="muted">Dana masuk otomatis dialokasikan berurutan: Tagihan utama → Harian → Tabungan → Dana Darurat.</p>
    ${syncBar}
    <div class="plot-grid">
      ${kartuTetap}
      ${kartuHarian}
      ${statusKantong(plot.plotTabungan, plot.targetTabungan, plot.manualSetorTab, true)}
      ${statusKantong(plot.plotDarurat, plot.targetDarurat, plot.manualSetorDar, false)}
      ${kartuBebas}
    </div>`;
}

/* ---------- Dashboard ---------- */
function renderDashboard(s) {
  const { p, plot } = s;
  const sisaHariIni = s.batas - s.hariIniKeluar;
  const [cls, teks, ikon] = s.sumberHarian === "kosong"
    ? ["info", "Tekan Gaji Masuk di bawah", "hand-coins"]
    : status(s.hariIniKeluar, s.batas);

  const [saldoCls, saldoIkon, saldoTeks] = s.saldo < 0
    ? ["over", "octagon-alert", s.belumDibayar > 0 ? `Saldo minus · tagihan belum lunas ${rp(s.belumDibayar)}` : "Saldo minus"]
    : s.belumDibayar > 0
      ? ["warn", "lock", `${rp(plot.tagihanTerkunci)} dikunci untuk tagihan belum lunas`]
      : s.tetap.length
        ? ["ok", "circle-check", "Semua tagihan utama lunas"]
        : ["info", "wallet", "Kas tersedia siklus ini"];

  const defisitRencana = s.totalPosRencana - s.targetPemasukan;
  let alertHtml = "";
  if (s.lewatEstimasi) {
    alertHtml = `<div class="alert"><span>Tanggal hari ini sudah melewati estimasi akhir siklus (${tgl(s.akhirRencana)}). Jika gaji bulan berikutnya terlambat, perpanjang estimasi agar batas harian ikut menyesuaikan.</span>
      <div class="alert-acts"><button class="btn sm" data-action="extend-days">+5 hari</button><button class="btn sm primary" data-action="new-period">Gaji baru masuk</button></div></div>`;
  } else if (s.sumberHarian !== "kosong" && s.hariIniKeluar > s.batas) {
    const lebih = s.hariIniKeluar - s.batas;
    alertHtml = `<div class="alert over-box"><span>Hari ini lewat batas <b>${rp(lebih)}</b>. ${s.sisaHari > 1 ? `Batas besok menyesuaikan ke ${rp(s.besok)}/hari.` : "Ini hari terakhir siklus."} Dahulukan kebutuhan penting saja.</span><a class="btn sm" href="#transaksi">Cek transaksi</a></div>`;
  } else if (defisitRencana > 0) {
    alertHtml = `<div class="alert"><span>Rencana pos melebihi target Gaji + TPG sebesar <b>${rp(defisitRencana)}</b>. Data tetap tersimpan bebas—lihat saran di halaman Anggaran.</span><a class="btn sm" href="#anggaran">Lihat saran</a></div>`;
  } else if (s.sumberHarian !== "kosong" && s.hariIniKeluar > 0 && s.hariIniKeluar >= s.batas * 0.8) {
    alertHtml = `<div class="alert"><span>Mendekati batas harian (sisa <b>${rp(s.batas - s.hariIniKeluar)}</b> hari ini). Perkiraan batas besok: <b>${rp(s.sisaHari > 1 ? s.besok : 0)}</b>/hari.</span></div>`;
  }
  $("#dash-alert").innerHTML = alertHtml;

  const subInfoHarian = s.sumberHarian === "kosong"
    ? `<p class="hero-cash-tip"><i data-lucide="sparkles"></i><span>Klik <b>Gaji</b> (atau <b>TPG</b>) saat dana masuk: uang otomatis terplot ke semua pos. Estimasi penuh: <b>${rp(s.batasPenuh)}/hari</b>.</span></p>`
    : s.sumberHarian === "bawaan"
      ? `<p class="hero-cash-tip"><i data-lucide="clock"></i><span>Batas sementara diambil dari <b>saldo bawaan</b> (${rp(p.saldoAwal)}) setelah dikurangi tagihan. Begitu Gaji masuk, batas langsung dihitung ulang.</span></p>`
      : (!p.tpgMasuk && plot.plotHarian < plot.targetHarian)
        ? `<p class="hero-cash-tip"><i data-lucide="info"></i><span>Batas ini murni dari dana <b>Gaji yang sudah terplot</b> (${rp(plot.plotHarian)}). Jika TPG cair, jatah otomatis naik menjadi ±<b>${rp(s.batasPenuh)}/hari</b>.</span></p>`
        : (!p.gajiMasuk && p.tpgMasuk)
          ? `<p class="hero-cash-tip"><i data-lucide="info"></i><span>Batas ini murni dari dana <b>TPG yang sudah terplot</b> (${rp(plot.plotHarian)}). Jika Gaji cair, jatah otomatis naik menjadi ±<b>${rp(s.batasPenuh)}/hari</b>.</span></p>`
          : "";

  const hari = perHari(s), now = hariIni();
  const max = Math.max(1, ...hari.map(h => h.pakai));
  $("#hero").innerHTML = `
    <span class="hero-badge"><i data-lucide="calendar-clock"></i>${namaBulan(p.bulan)} · Sisa ${s.sisaHari} hari sampai ${tgl(s.akhirRencana, { day: "numeric", month: "short" })}</span>
    <div class="hero-main">
      <div class="hero-stat">
        <p class="label">${s.sumberHarian === "kosong" ? "Boleh dipakai hari ini" : sisaHariIni >= 0 ? "Boleh dipakai hari ini" : "Lewat dari batas hari ini"}</p>
        <p class="big">${rp(s.sumberHarian === "kosong" ? 0 : Math.abs(sisaHariIni))}</p>
        <p class="state ${cls}"><i data-lucide="${ikon}"></i>${teks}</p>
      </div>
      <div class="hero-stat">
        <p class="label">Sisa saldo kas rekening</p>
        <p class="big ${s.saldo < 0 ? "over" : ""}">${rp(s.saldo)}</p>
        <p class="state ${saldoCls}"><i data-lucide="${saldoIkon}"></i>${saldoTeks}</p>
      </div>
    </div>

    <div class="hero-incomes">
      <button type="button" class="income-btn ${p.gajiMasuk ? "received" : "pending"}" data-action="gaji-btn">
        <span class="inc-ico"><i data-lucide="${p.gajiMasuk ? "circle-check" : "wallet"}"></i></span>
        <span class="inc-body">
          <strong>Gaji</strong>
          <span class="inc-amt">${rp(p.gajiMasuk ? p.gajiNominal : p.gajiRencana)}</span>
          <small>${p.gajiMasuk ? `Terplot ${tgl(p.gajiTgl)} · Edit / bulan baru` : "Klik untuk langsung plot ke pos"}</small>
        </span>
        <span class="inc-tag">${p.gajiMasuk ? "Terplot ✓" : "Gaji Masuk"}</span>
      </button>
      <button type="button" class="income-btn ${p.tpgMasuk ? "received" : "pending"}" data-action="tpg-btn">
        <span class="inc-ico"><i data-lucide="${p.tpgMasuk ? "circle-check" : "award"}"></i></span>
        <span class="inc-body">
          <strong>TPG / Sertifikasi</strong>
          <span class="inc-amt">${rp(p.tpgMasuk ? p.tpgNominal : p.tpgRencana)}</span>
          <small>${p.tpgMasuk ? `Terplot ${tgl(p.tpgTgl)} · Klik untuk edit` : "Klik saat cair untuk lengkapi pos"}</small>
        </span>
        <span class="inc-tag">${p.tpgMasuk ? "Terplot ✓" : "TPG Masuk"}</span>
      </button>
    </div>

    ${subInfoHarian}

    <div class="hero-sub">
      <span>Batas harian <b>${rp(s.batas)}</b></span>
      <span>Terpakai hari ini <b>${rp(s.hariIniKeluar)}</b></span>
      <span>Perkiraan besok <b>${rp(s.sisaHari > 1 ? s.besok : 0)}</b></span>
    </div>
    <div class="bar"><span class="${s.persen > 100 ? "over" : s.persen >= 80 ? "warn" : ""}" style="width:${Math.min(100, s.persen)}%"></span></div>
    <div class="strip-cap"><span>Pos harian terpakai ${Math.round(s.persen)}%</span><span>Sisa ${rp(s.sisaAnggaran)} dari ${rp(s.anggaran)}</span></div>
    <div class="strip" role="img" aria-label="Pengeluaran per hari dalam siklus">${hari.map(h => {
      const c = h.tanggal > now ? "" : status(h.pakai, h.batas)[0];
      const tinggi = h.tanggal > now ? 14 : Math.max(14, h.pakai / max * 100);
      return `<i class="${c} ${h.tanggal === now ? "today" : ""}" style="height:${tinggi}%" title="${tgl(h.tanggal)}: ${rp(h.pakai)}"></i>`;
    }).join("")}</div>
    <div class="strip-cap"><span>${tgl(p.mulai)}</span><span>${tgl(hari.at(-1).tanggal)}</span></div>`;

  renderPlotPanel(s);

  const items = [
    ["Total masuk siklus", rp(s.pemasukan)],
    ["Total keluar siklus", rp(s.pengeluaran)],
    ["Saldo bawaan (cadangan)", rp(p.saldoAwal)],
    ["Tagihan belum dibayar", rp(s.belumDibayar)],
    ["Tabungan Keluarga & Anak", rp(saldoKantong("tabungan"))],
    ["Dana Darurat Keluarga", rp(saldoKantong("darurat"))],
    ["Setor tabungan siklus ini", `${rp(s.setorTabungan)} / ${rp(p.alokasiTabungan)}`],
    ["Setor darurat siklus ini", `${rp(s.setorDarurat)} / ${rp(p.alokasi)}`]
  ];
  $("#ledger").innerHTML = items.map(([k, v]) => `<div><dt>${k}</dt><dd class="${v.startsWith("-") ? "over" : ""}">${v}</dd></div>`).join("");

  const recent = [...data.tx].sort(terbaru).slice(0, 5);
  $("#recent").innerHTML = recent.map(barisTx).join("") || `<li>${kosongHtml("receipt", "Belum ada transaksi. Tekan tombol tambah untuk mencatat yang pertama.")}</li>`;

  grafikAlokasi(s);
  grafikHarian(hari);
  grafikBanding("c-banding", periodeUrut().slice(-6));
  grafikDarurat("c-darurat");
}

/* ---------- Transaksi ---------- */
function renderTransaksi() {
  const f = $("#filters");
  const pilih = f.kategori.value;
  f.kategori.innerHTML = `<option value="">Semua</option><option value="_masuk">Pemasukan lain</option>`
    + [...data.categories].sort((a, b) => a.urut - b.urut).map(c => `<option value="${esc(c.id)}">${esc(c.nama)}</option>`).join("");
  f.kategori.value = pilih;
  const q = f.q.value.trim().toLowerCase();
  const list = data.tx.filter(t => {
    const nama = t.tipe === "masuk" ? "pemasukan" : kategori(t.kategori).nama.toLowerCase();
    if (q && !`${t.keterangan || ""} ${nama} ${t.nominal} ${rp(t.nominal)}`.toLowerCase().includes(q)) return false;
    if (f.dari.value && t.tanggal < f.dari.value) return false;
    if (f.sampai.value && t.tanggal > f.sampai.value) return false;
    if (f.kategori.value === "_masuk") return t.tipe === "masuk";
    return !f.kategori.value || (t.tipe === "keluar" && t.kategori === f.kategori.value);
  }).sort(terbaru);
  $("#tx-summary").textContent = `${list.length} transaksi. Keluar ${rp(jumlah(list.filter(t => t.tipe === "keluar")))}, masuk lain ${rp(jumlah(list.filter(t => t.tipe === "masuk")))}.`;
  $("#tx-list").innerHTML = list.map(barisTx).join("")
    || `<li>${kosongHtml("search-x", data.tx.length ? "Tidak ada transaksi yang cocok dengan filter." : "Belum ada transaksi.")}</li>`;
}

/* ---------- Anggaran & Penuntun Live ---------- */
let formKotor = false;
function nilaiFormAnggaran(s) {
  const f = $("#budget-form"), p = s.p;
  if (!formKotor || !f) {
    return {
      bulan: p.bulan, mulai: p.mulai, hari: p.hari,
      gajiRencana: p.gajiRencana, tpgRencana: p.tpgRencana,
      anggaran: p.anggaran, alokasiTabungan: p.alokasiTabungan,
      alokasi: p.alokasi, saldoAwal: p.saldoAwal
    };
  }
  return {
    bulan: f.bulan.value || p.bulan,
    mulai: f.mulai.value || p.mulai,
    hari: Math.max(1, Math.min(62, Number(f.hari.value) || p.hari)),
    gajiRencana: bulatPos(angka(f.gajiRencana.value)),
    tpgRencana: bulatPos(angka(f.tpgRencana.value)),
    anggaran: bulatPos(angka(f.anggaran.value)),
    alokasiTabungan: bulatPos(angka(f.alokasiTabungan.value)),
    alokasi: bulatPos(angka(f.alokasi.value)),
    saldoAwal: angka(f.saldoAwal.value)
  };
}

function buatPanduanAnggaran(s, plan) {
  const tetap = jumlah(s.tetap);
  const totalDana = plan.gajiRencana + plan.tpgRencana;
  const totalRencana = tetap + plan.anggaran + plan.alokasiTabungan + plan.alokasi;
  const sisaDana = totalDana - totalRencana;
  const perHari = Math.floor(plan.anggaran / Math.max(1, plan.hari));
  const simpanan = plan.alokasiTabungan + plan.alokasi;
  const pSimpanan = totalDana > 0 ? Math.round(simpanan / totalDana * 100) : 0;

  const ringkas = `Rencana masuk ${rp(totalDana)} (Gaji ${rp(plan.gajiRencana)} + TPG ${rp(plan.tpgRencana)}) · Total pos ${rp(totalRencana)} (tetap ${rp(tetap)}, harian ${rp(plan.anggaran)}, tabungan ${rp(plan.alokasiTabungan)}, darurat ${rp(plan.alokasi)}).`;
  const poin = [], aksi = [];
  let cls = "ok", ikon = "circle-check", judul = "";

  if (totalDana <= 0) {
    cls = "info"; ikon = "info"; judul = "Rencana tetap bebas disimpan";
    poin.push("Target Gaji & TPG masih Rp0. Isi agar mesin auto-plot bisa membagi pos dengan akurat.");
  } else if (sisaDana < 0) {
    const defisit = -sisaDana;
    cls = "warn"; ikon = "lightbulb"; judul = `Tetap bisa disimpan — total pos melebihi target Gaji + TPG sebesar ${rp(defisit)}`;
    poin.push("Saat gaji masuk, pos tetap selalu diprioritaskan lebih dulu lalu sisa mengisi harian → tabungan → darurat.");
    if (plan.alokasiTabungan > 0) {
      const baru = Math.max(0, plan.alokasiTabungan - defisit);
      aksi.push({ label: `Tabungan ${rp(baru)}`, field: "alokasiTabungan", val: baru });
    }
    if (plan.anggaran > 0) {
      const baru = Math.max(0, plan.anggaran - defisit);
      aksi.push({ label: `Harian ${rp(baru)}`, field: "anggaran", val: baru });
    }
  } else {
    judul = sisaDana === 0 ? "Rencana pas 100% dengan Gaji + TPG" : `Masih ada ${rp(sisaDana)} belum diarahkan ke pos`;
    if (sisaDana > 0) {
      aksi.push({ label: "Arahkan ke Tabungan", field: "alokasiTabungan", val: plan.alokasiTabungan + sisaDana });
      aksi.push({ label: "Arahkan ke Darurat", field: "alokasi", val: plan.alokasi + sisaDana });
    }
    const pTetap = Math.round(tetap / totalDana * 100);
    const pHarian = Math.round(plan.anggaran / totalDana * 100);
    poin.push(`Komposisi: tetap ${pTetap}%, harian ${pHarian}% (${rp(perHari)}/hari), tabungan & darurat ${pSimpanan}% (${rp(simpanan)}/bln).`);
    if (plan.gajiRencana >= tetap) {
      const sisaGaji = plan.gajiRencana - tetap;
      poin.push(`Simulasi saat Gaji cair duluan: 4 tagihan utama langsung penuh, pos harian terisi ${rp(Math.min(plan.anggaran, sisaGaji))} (${rp(Math.floor(Math.min(plan.anggaran, sisaGaji) / Math.max(1, plan.hari)))}/hari).`);
    }
    poin.push("Setiap kali menekan Simpan rencana, pos & setoran otomatis siklus berjalan langsung diperbarui.");
  }
  return { cls, ikon, judul, ringkas, poin, aksi };
}

function tampilkanPanduanAnggaran(s) {
  const box = $("#budget-guide");
  if (!box) return;
  const g = buatPanduanAnggaran(s, nilaiFormAnggaran(s));
  box.className = "guide " + g.cls;
  box.innerHTML = `
    <div class="guide-head"><i data-lucide="${g.ikon}"></i><span>${esc(g.judul)}</span></div>
    <p class="guide-meta">${esc(g.ringkas)}</p>
    <ul>${g.poin.map(x => `<li>${esc(x)}</li>`).join("")}</ul>
    ${g.aksi.length ? `<div class="row">${g.aksi.map(a =>
      `<button type="button" class="btn sm" data-apply-field="${a.field}" data-apply-val="${a.val}">${esc(a.label)}</button>`).join("")}</div>` : ""}`;
  icons();
}

function opsiBulan(terpilih) {
  const yNow = Number((terpilih || hariIni().slice(0, 7)).slice(0, 4));
  const tahunList = [...new Set([yNow - 1, yNow, yNow + 1, new Date().getFullYear(), new Date().getFullYear() + 1])].sort();
  return tahunList.flatMap(y => BULAN.map((n, i) => [kunciBulan(y, i), `${n} ${y}`]));
}

function renderAnggaran(s) {
  const f = $("#budget-form"), p = s.p;
  if (!formKotor) {
    $("#budget-month").innerHTML = opsiBulan(p.bulan).map(([v, t]) => `<option value="${v}" ${v === p.bulan ? "selected" : ""}>${t}</option>`).join("");
    f.mulai.value = p.mulai;
    f.hari.value = p.hari;
    for (const k of ["gajiRencana", "tpgRencana", "anggaran", "alokasiTabungan", "alokasi", "saldoAwal"]) f[k].value = rp(p[k] || 0);
  }
  tampilkanPanduanAnggaran(s);
  $("#fixed-list").innerHTML = s.tetap.map(x => `<li>
      <input type="checkbox" data-paid="${esc(x.id)}" ${x.dibayar ? "checked" : ""} aria-label="Sudah dibayar: ${esc(x.nama)}">
      <span class="info"><b>${esc(x.nama)}</b><small>${x.dibayar ? "Sudah dibayar" : "Belum dibayar (otomatis dikunci dari gaji)"}</small></span>
      <span class="amt">${rp(x.nominal)}</span>
      <span class="acts">${tombol("edit-fixed", x.id, "pencil", "Edit")}${tombol("del-fixed", x.id, "trash-2", "Hapus")}</span></li>`).join("")
    || `<li>${kosongHtml("receipt", "Belum ada tagihan utama.")}</li>`;
}

/* ---------- Tabungan & Dana Darurat ---------- */
function renderDarurat(s) {
  const sTab = saldoKantong("tabungan"), tTab = Number(data.settings.tabunganTarget) || AWAL.targetTabungan;
  const sDar = saldoKantong("darurat"), tDar = Number(data.settings.dfTarget) || AWAL.targetDarurat;
  const pTab = tTab > 0 ? sTab / tTab * 100 : 0;
  const pDar = tDar > 0 ? sDar / tDar * 100 : 0;

  $("#df-cards").innerHTML = `
    <article class="panel sav-card tab">
      <div class="sav-top"><span class="sav-ico"><i data-lucide="piggy-bank"></i></span><div><h2>Tabungan Keluarga &amp; Anak</h2><small class="muted">Terisi otomatis saat Gaji/TPG mencukupi</small></div></div>
      <p class="big">${rp(sTab)}</p>
      <div class="bar"><span class="blue" style="width:${Math.min(100, pTab)}%"></span></div>
      <p class="note">${Math.round(pTab)}% dari target ${rp(tTab)}. ${sTab >= tTab ? "Target tercapai!" : `Kurang ${rp(tTab - sTab)}.`}</p>
      <p class="note muted">Siklus ${namaBulan(s.p.bulan)}: <b>${rp(s.setorTabungan)}</b> / ${rp(s.p.alokasiTabungan)}</p>
    </article>
    <article class="panel sav-card">
      <div class="sav-top"><span class="sav-ico"><i data-lucide="shield"></i></span><div><h2>Dana Darurat Keluarga</h2><small class="muted">Pengaman mendadak (ideal 6× biaya inti)</small></div></div>
      <p class="big">${rp(sDar)}</p>
      <div class="bar"><span style="width:${Math.min(100, pDar)}%"></span></div>
      <p class="note">${Math.round(pDar)}% dari target ${rp(tDar)}. ${sDar >= tDar ? "Target tercapai!" : `Kurang ${rp(tDar - sDar)}.`}</p>
      <p class="note muted">Siklus ${namaBulan(s.p.bulan)}: <b>${rp(s.setorDarurat)}</b> / ${rp(s.p.alokasi)}</p>
    </article>`;

  const filt = $("#df-filter")?.value || "";
  const list = [...data.df].filter(d => !filt || kantongOf(d) === filt).sort(terbaru);
  $("#df-list").innerHTML = list.map(d => {
    const isTab = kantongOf(d) === "tabungan";
    const auto = isAutoDf(d);
    const labelKantong = isTab ? "Tabungan Keluarga & Anak" : "Dana Darurat Keluarga";
    return `<li>
      <span class="ico ${isTab ? "tab" : ""}"><i data-lucide="${d.tipe === "setor" ? (isTab ? "piggy-bank" : "arrow-down-to-line") : "arrow-up-from-line"}"></i></span>
      <span class="info"><b>${esc(d.keterangan || (d.tipe === "setor" ? "Setoran" : "Penarikan"))} ${auto ? '<span class="badge blue" style="margin-left:.3rem">Otomatis</span>' : ""}</b><small>${labelKantong}, ${tgl(d.tanggal)}</small></span>
      <span class="amt ${d.tipe === "setor" ? (isTab ? "blue" : "ok") : "over"}">${d.tipe === "setor" ? "+" : "-"}${rp(d.nominal)}</span>
      <span class="acts">${auto ? `<span class="muted" style="font-size:.72rem;padding:0 .3rem" title="Diatur otomatis dari tombol Gaji/TPG">Auto</span>` : `${tombol("edit-df", d.id, "pencil", "Edit")}${tombol("del-df", d.id, "trash-2", "Hapus")}`}</span></li>`;
  }).join("") || `<li>${kosongHtml("piggy-bank", "Belum ada catatan setoran atau penarikan.")}</li>`;

  grafikDarurat("c-darurat2");
}

/* ---------- Siklus Jan–Des ---------- */
function renderRiwayat() {
  const aktif = periodeAktif();
  const urut = periodeUrut();
  const perTahun = urut.filter(p => p.bulan.startsWith(`${tahunSiklus}-`));
  const totalMasuk = jumlah(perTahun, p => hitung(p).pemasukan);
  const totalKeluar = jumlah(perTahun, p => hitung(p).pengeluaran);
  const totalTab = jumlah(perTahun, p => hitung(p).setorTabungan);
  const totalDar = jumlah(perTahun, p => hitung(p).setorDarurat);

  $("#year-bar").innerHTML = `
    <div class="year-switch">
      <button class="icon-btn" data-action="year-prev" aria-label="Tahun sebelumnya"><i data-lucide="chevron-left"></i></button>
      <strong>${tahunSiklus}</strong>
      <button class="icon-btn" data-action="year-next" aria-label="Tahun berikutnya"><i data-lucide="chevron-right"></i></button>
    </div>
    <button class="btn primary" data-action="new-period"><i data-lucide="calendar-plus"></i>Mulai siklus baru</button>`;

  $("#year-kpi").innerHTML = [
    [`Pemasukan ${tahunSiklus}`, rp(totalMasuk)],
    [`Pengeluaran ${tahunSiklus}`, rp(totalKeluar)],
    [`Setor Tabungan ${tahunSiklus}`, rp(totalTab)],
    [`Setor Dana Darurat ${tahunSiklus}`, rp(totalDar)]
  ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");

  const mapBulan = {};
  perTahun.forEach(p => { mapBulan[p.bulan] = p; });

  $("#cycle-grid").innerHTML = BULAN.map((nama, i) => {
    const k = kunciBulan(tahunSiklus, i);
    const p = mapBulan[k];
    if (!p) {
      return `<article class="cycle-card is-empty">
        <div class="cycle-head"><div><h3>${nama} ${tahunSiklus}</h3><small>Belum dimulai</small></div><span class="badge">Kosong</span></div>
        <p class="muted" style="font-size:.82rem">Rencana: Gaji ${rp(gajiDef())} + TPG ${rp(tpgDef())}.</p>
        <div class="cycle-acts"><button class="btn sm" data-action="start-month" data-id="${k}"><i data-lucide="play"></i>Mulai ${BULAN_PENDEK[i]}</button></div>
      </article>`;
    }
    const s = hitung(p);
    const isAct = p.id === aktif.id;
    return `<article class="cycle-card ${isAct ? "is-active" : ""}">
      <div>
        <div class="cycle-head">
          <div><h3>${nama} ${tahunSiklus}</h3><small>${tgl(p.mulai, { day: "numeric", month: "short" })} – ${tgl(s.akhirRencana, { day: "numeric", month: "short" })}</small></div>
          <span class="badge ${isAct ? "active" : "ok"}">${isAct ? "Berjalan" : "Selesai"}</span>
        </div>
        <div class="cycle-pills" style="margin-top:.55rem">
          <span class="pill ${p.gajiMasuk ? "ok" : ""}">Gaji ${p.gajiMasuk ? "✓" : "–"}</span>
          <span class="pill ${p.tpgMasuk ? "ok" : ""}">TPG ${p.tpgMasuk ? "✓" : "–"}</span>
        </div>
        <dl class="cycle-stats" style="margin-top:.7rem">
          <div><dt>Pemasukan</dt><dd>${rp(s.pemasukan)}</dd></div>
          <div><dt>Pengeluaran</dt><dd>${rp(s.pengeluaran)}</dd></div>
          <div><dt>Tabungan + Darurat</dt><dd>${rp(s.setor)}</dd></div>
          <div><dt>Saldo kas</dt><dd class="${s.saldo < 0 ? "over" : ""}">${rp(s.saldo)}</dd></div>
        </dl>
      </div>
      <div class="cycle-acts">
        <button class="btn sm" data-action="open-report" data-id="${esc(p.id)}">Laporan</button>
        ${isAct ? `<a class="btn sm" href="#dashboard">Dashboard</a>` : ""}
      </div>
    </article>`;
  }).join("");

  grafikBandingTahun("c-riwayat", tahunSiklus);
}

/* ---------- Evaluasi & Laporan ---------- */
function evaluasi(s) {
  const poin = [];
  const perKat = {};
  s.keluar.forEach(t => { const n = kategori(t.kategori).nama; perKat[n] = (perKat[n] || 0) + t.nominal; });
  const top = Object.entries(perKat).sort((a, b) => b[1] - a[1])[0];
  poin.push(s.sisaAnggaran >= 0 ? `Pos harian tersisa ${rp(s.sisaAnggaran)} (terpakai ${Math.round(s.persen)}%).`
    : `Pos harian terlampaui ${rp(-s.sisaAnggaran)}.`);
  if (top) poin.push(`Pengeluaran terbesar: ${top[0]}, ${rp(top[1])}.`);
  const hariBoros = perHari(s).filter(h => h.tanggal <= hariIni() && h.pakai > h.batas).length;
  poin.push(hariBoros ? `${hariBoros} hari melebihi batas harian.` : "Tidak ada hari yang melebihi batas harian.");
  poin.push(s.setorTabungan >= s.p.alokasiTabungan
    ? `Target Tabungan Keluarga & Anak terpenuhi (${rp(s.setorTabungan)}).`
    : `Tabungan Keluarga & Anak kurang ${rp(s.p.alokasiTabungan - s.setorTabungan)} dari rencana.`);
  poin.push(s.setorDarurat >= s.p.alokasi
    ? `Target Dana Darurat Keluarga terpenuhi (${rp(s.setorDarurat)}).`
    : `Dana Darurat Keluarga kurang ${rp(s.p.alokasi - s.setorDarurat)} dari rencana.`);
  if (s.belumDibayar) poin.push(`Tagihan utama belum dibayar: ${rp(s.belumDibayar)}.`);
  return poin;
}

const labelPeriode = p => `${namaBulan(p.bulan)} (${tgl(p.mulai)} – ${tgl(hitung(p).akhirRencana)})`;

function renderLaporan() {
  const sel = $("#report-period");
  const pilih = sel.value;
  sel.innerHTML = periodeUrut().reverse().map(p => `<option value="${esc(p.id)}">${labelPeriode(p)}</option>`).join("");
  if (data.periods.some(p => p.id === pilih)) sel.value = pilih;
  const s = hitung(data.periods.find(p => p.id === sel.value));
  const tabel = (kepala, baris, total) => baris.length
    ? `<table><thead><tr>${kepala.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${baris.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody>
       ${total !== undefined ? `<tfoot><tr><td colspan="${kepala.length - 1}">Total</td><td>${rp(total)}</td></tr></tfoot>` : ""}</table>`
    : `<p class="muted">Tidak ada data.</p>`;
  const lama = (a, b) => a.tanggal.localeCompare(b.tanggal);
  const barisMasuk = [];
  if (s.p.gajiMasuk) barisMasuk.push([tgl(s.p.gajiTgl || s.p.mulai), "Gaji bulanan", rp(s.p.gajiNominal)]);
  if (s.p.tpgMasuk) barisMasuk.push([tgl(s.p.tpgTgl || s.p.mulai), "TPG / Sertifikasi", rp(s.p.tpgNominal)]);
  [...s.masukLain].sort(lama).forEach(t => barisMasuk.push([tgl(t.tanggal), t.keterangan || "Pemasukan lain", rp(t.nominal)]));

  const batasKantong = s.p.id === periodeAktif().id ? "9999-12-31" : s.akhirRencana;
  $("#report").innerHTML = `
    <header><div><svg><use href="#logo"/></svg><div><h2>Laporan Keuangan Keluarga NARALA</h2><p>${labelPeriode(s.p)}</p></div></div>
      <div><p>${esc(user.displayName || user.email)}</p><p>Dicetak ${tgl(hariIni())}</p></div></header>
    <h3>Ringkasan keuangan</h3>
    ${tabel(["Keterangan", "Nominal"], [
      ["Saldo bawaan", rp(s.p.saldoAwal)],
      ["Total pemasukan (Gaji + TPG + lain)", rp(s.pemasukan)],
      ["Total pengeluaran", rp(s.pengeluaran)],
      ["Setoran Tabungan Keluarga & Anak", rp(s.setorTabungan)],
      ["Penarikan Tabungan Keluarga & Anak", rp(s.tarikTabungan)],
      ["Setoran Dana Darurat Keluarga", rp(s.setorDarurat)],
      ["Penarikan Dana Darurat Keluarga", rp(s.tarikDarurat)],
      ["Saldo kas akhir", rp(s.saldo)]
    ])}
    <h3>Pemasukan</h3>
    ${tabel(["Tanggal", "Keterangan", "Nominal"], barisMasuk, s.pemasukan)}
    <h3>Kebutuhan utama (tagihan tetap)</h3>
    ${tabel(["Keterangan", "Status", "Nominal"], s.tetap.map(x => [x.nama, x.dibayar ? "Dibayar" : "Belum dibayar", rp(x.nominal)]), jumlah(s.tetap))}
    <h3>Transaksi harian</h3>
    ${tabel(["Tanggal", "Kategori", "Keterangan", "Nominal"], [...s.keluar].sort(lama).map(t => [tgl(t.tanggal), kategori(t.kategori).nama, t.keterangan || "", rp(t.nominal)]), s.variabel)}
    <h3>Tabungan &amp; dana darurat</h3>
    ${tabel(["Tanggal", "Kantong", "Jenis", "Keterangan", "Nominal"], [...s.df].sort(lama).map(d => [
      tgl(d.tanggal), kantongOf(d) === "tabungan" ? "Tabungan Keluarga & Anak" : "Dana Darurat Keluarga",
      d.tipe === "setor" ? "Setoran" : "Penarikan", d.keterangan || "", rp(d.nominal)
    ]))}
    <p>Saldo Tabungan Keluarga &amp; Anak di akhir siklus: <b>${rp(saldoKantong("tabungan", batasKantong))}</b> · Saldo Dana Darurat Keluarga: <b>${rp(saldoKantong("darurat", batasKantong))}</b></p>
    <h3>Pos harian (terplot)</h3>
    ${tabel(["Keterangan", "Nominal"], [["Terplot untuk harian", rp(s.anggaran)], ["Terpakai", rp(s.terpakai)], ["Sisa", rp(s.sisaAnggaran)]])}
    <h3>Evaluasi siklus</h3><ul>${evaluasi(s).map(x => `<li>${esc(x)}</li>`).join("")}</ul>`;
}

function renderPengaturan() {
  $("#cat-list").innerHTML = [...data.categories].sort((a, b) => a.urut - b.urut).map(c => `<li>
      <span class="ico"><i data-lucide="${esc(c.ikon)}"></i></span>
      <span class="info"><b>${esc(c.nama)}</b><small>${c.harian ? "Mengurangi anggaran harian" : "Di luar anggaran harian"}</small></span>
      <span class="acts">${tombol("edit-cat", c.id, "pencil", "Edit")}</span></li>`).join("");
  const bf = $("#backup-form");
  if (document.activeElement !== bf.url) bf.url.value = data.settings.backupUrl || "";
  const pf = $("#pref-form");
  if (document.activeElement !== pf.tglGajian) pf.tglGajian.value = tglGajianDef();
  if (document.activeElement !== pf.gajiDefault) pf.gajiDefault.value = rp(gajiDef());
  if (document.activeElement !== pf.tpgDefault) pf.tpgDefault.value = rp(tpgDef());
  $("#account").textContent = `Masuk sebagai ${user.email}`;
  statusBackup();
}

/* ---------- Grafik ---------- */
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
function grafik(id, config, adaData) {
  const canvas = $("#" + id);
  if (!canvas) return;
  charts[id]?.destroy();
  delete charts[id];
  canvas.parentElement.querySelector(".empty")?.remove();
  if (!adaData) {
    canvas.parentElement.insertAdjacentHTML("beforeend", kosongHtml("chart-line", "Grafik muncul setelah ada data."));
    return;
  }
  if (!window.Chart) return;
  Chart.defaults.color = css("--muted");
  Chart.defaults.borderColor = css("--line");
  Chart.defaults.font.family = "'Plus Jakarta Sans', sans-serif";
  const bulat = config.type === "doughnut";
  config.options = {
    responsive: true, maintainAspectRatio: false, animation: { duration: 350 },
    ...(bulat ? { cutout: "68%" } : { scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true } }, y: { beginAtZero: true, ticks: { callback: rpRingkas } } } }),
    plugins: {
      legend: { position: bulat ? "right" : "bottom", labels: { boxWidth: 10, boxHeight: 10 } },
      tooltip: { callbacks: { label: c => ` ${c.dataset.label || c.label}: ${rp(c.raw)}` } }
    }
  };
  charts[id] = new Chart(canvas, config);
}

function grafikAlokasi(s) {
  const { plot } = s;
  const adaMasuk = s.p.gajiMasuk || s.p.tpgMasuk;
  const items = adaMasuk ? [
    ["Kebutuhan utama", plot.plotTetap, "#2F6B4F"],
    ["Kebutuhan harian", plot.plotHarian, "#A8BFA0"],
    ["Tabungan Keluarga & Anak", plot.plotTabungan, "#3B7DA8"],
    ["Dana Darurat Keluarga", plot.plotDarurat, "#C8902F"],
    ["Kelebihan bebas", plot.plotBebas, "#7E8F86"]
  ].filter(i => i[1] > 0) : [
    ["Kebutuhan utama (target)", plot.targetTetap, "#2F6B4F"],
    ["Kebutuhan harian (target)", plot.targetHarian, "#A8BFA0"],
    ["Tabungan (target)", plot.targetTabungan, "#3B7DA8"],
    ["Dana Darurat (target)", plot.targetDarurat, "#C8902F"]
  ].filter(i => i[1] > 0);
  grafik("c-alokasi", {
    type: "doughnut",
    data: { labels: items.map(i => i[0]), datasets: [{ data: items.map(i => i[1]), backgroundColor: items.map(i => i[2]), borderWidth: 2, borderColor: css("--surface") }] }
  }, items.length > 0);
}

function grafikHarian(hari) {
  const now = hariIni();
  grafik("c-harian", {
    type: "bar",
    data: {
      labels: hari.map(h => tgl(h.tanggal, { day: "numeric", month: "short" })),
      datasets: [
        { label: "Pengeluaran", data: hari.map(h => h.tanggal > now ? null : h.pakai), backgroundColor: "#5E8C6E", borderRadius: 4 },
        { type: "line", label: "Batas harian", data: hari.map(h => h.tanggal > now ? null : h.batas), borderColor: "#C8902F", backgroundColor: "#C8902F", pointRadius: 2, borderWidth: 2 }
      ]
    }
  }, hari.some(h => h.pakai > 0));
}

function grafikBanding(id, periodeList) {
  const list = periodeList.map(p => hitung(p));
  grafik(id, {
    type: "bar",
    data: {
      labels: list.map(s => `${BULAN_PENDEK[Number(s.p.bulan.slice(5)) - 1]} ${s.p.bulan.slice(2, 4)}`),
      datasets: [
        { label: "Pemasukan", data: list.map(s => s.pemasukan), backgroundColor: "#2F6B4F", borderRadius: 5, maxBarThickness: 36 },
        { label: "Pengeluaran", data: list.map(s => s.pengeluaran), backgroundColor: "#C9785F", borderRadius: 5, maxBarThickness: 36 }
      ]
    }
  }, list.some(s => s.pemasukan || s.pengeluaran));
}

function grafikBandingTahun(id, tahun) {
  const map = {};
  periodeUrut().filter(p => p.bulan.startsWith(`${tahun}-`)).forEach(p => { map[p.bulan] = hitung(p); });
  const masuk = BULAN.map((_, i) => map[kunciBulan(tahun, i)]?.pemasukan || 0);
  const keluar = BULAN.map((_, i) => map[kunciBulan(tahun, i)]?.pengeluaran || 0);
  grafik(id, {
    type: "bar",
    data: {
      labels: BULAN_PENDEK,
      datasets: [
        { label: "Pemasukan", data: masuk, backgroundColor: "#2F6B4F", borderRadius: 5 },
        { label: "Pengeluaran", data: keluar, backgroundColor: "#C9785F", borderRadius: 5 }
      ]
    }
  }, masuk.some(x => x > 0) || keluar.some(x => x > 0));
}

function grafikDarurat(id) {
  const tanggal = [...new Set(data.df.map(d => d.tanggal))].sort();
  grafik(id, {
    type: "line",
    data: {
      labels: tanggal.map(t => tgl(t, { day: "numeric", month: "short" })),
      datasets: [
        { label: "Dana Darurat Keluarga", data: tanggal.map(t => saldoKantong("darurat", t)), borderColor: "#C8902F", backgroundColor: "#C8902F1A", fill: true, tension: .25, pointRadius: 3 },
        { label: "Tabungan Keluarga & Anak", data: tanggal.map(t => saldoKantong("tabungan", t)), borderColor: "#3B7DA8", backgroundColor: "#3B7DA81A", fill: true, tension: .25, pointRadius: 3 }
      ]
    }
  }, tanggal.length > 0);
}

/* ================= 7. FORM & DIALOG ================= */
const modal = $("#modal");
function bukaForm({ title, note = "", fields, submit = "Simpan", danger = false, extraHtml = "", extraBtn = null, onSubmit }) {
  const input = f => {
    if (f.type === "select") return `<select name="${f.name}">${f.options.map(([v, t]) => `<option value="${esc(v)}" ${v === f.value ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
    const req = f.optional ? "" : "required";
    if (f.type === "money") return `<input name="${f.name}" data-money inputmode="numeric" placeholder="Rp0" value="${f.value ? rp(f.value) : ""}" ${req}>`;
    const numAttr = f.type === "number" ? `min="${f.min ?? 1}" max="${f.max ?? 62}"` : 'maxlength="120"';
    return `<input name="${f.name}" type="${f.type || "text"}" value="${esc(f.value ?? "")}" ${numAttr} ${req}>`;
  };
  modal.innerHTML = `<form method="dialog"><h2>${title}</h2>${note ? `<p class="muted">${note}</p>` : ""}
    ${fields.map(f => f.type === "check"
      ? `<label class="check"><input type="checkbox" name="${f.name}" ${f.value ? "checked" : ""}>${f.label}</label>`
      : `<label data-field="${f.name}">${f.label}${input(f)}</label>`).join("")}
    ${extraHtml}
    <div class="row">
      ${extraBtn ? `<button type="button" class="btn ${extraBtn.danger ? "danger" : ""}" data-extra style="margin-right:auto">${esc(extraBtn.label)}</button>` : ""}
      <button type="button" class="btn" data-close>Batal</button>
      <button class="btn ${danger ? "danger" : "primary"}">${submit}</button>
    </div></form>`;
  const form = $("form", modal);
  $("[data-close]", modal).onclick = () => modal.close();
  if (extraBtn) $("[data-extra]", modal).onclick = () => { modal.close(); extraBtn.onClick(); };
  form.onsubmit = e => {
    e.preventDefault();
    const v = {};
    for (const f of fields) {
      const el = form.elements[f.name];
      v[f.name] = f.type === "check" ? el.checked : f.type === "money" ? angka(el.value) : f.type === "number" ? Number(el.value) : el.value.trim();
      if (f.type === "money" && !f.optional && !el.closest("label")?.hidden && v[f.name] <= 0) {
        toast(`${f.label} harus lebih dari nol.`, true);
        return el.focus();
      }
    }
    if (onSubmit(v) !== false) modal.close();
  };
  modal.showModal();
  return form;
}

const konfirmasi = (title, note, onYes, submit = "Hapus") =>
  bukaForm({ title, note: esc(note), fields: [], submit, danger: true, onSubmit: () => { onYes(); } });

function htmlPreviewPlot(simP, jmlHari, sudahTerpakai = 0) {
  const pl = hitungPlot(simP, "9999-12-31", data.df);
  const hariEf = Math.max(1, jmlHari);
  const perHariBaru = Math.max(0, Math.floor((pl.plotHarian - sudahTerpakai) / hariEf));
  const baris = [
    ...pl.posTetap.map(x => `<li><span>${esc(x.nama)}</span><b class="${x.penuh ? "ok" : ""}">${rp(x.terplot)}${x.penuh ? " ✓" : ` / ${rp(x.target)}`}</b></li>`),
    `<li><span>Kebutuhan sehari-hari</span><b>${rp(pl.plotHarian)}${pl.plotHarian >= pl.targetHarian ? " ✓" : ""}</b></li>`,
    `<li><span>Tabungan Keluarga &amp; Anak</span><b class="${pl.plotTabungan > 0 ? "blue" : ""}">${rp(pl.plotTabungan)}${pl.plotTabungan >= pl.targetTabungan && pl.targetTabungan > 0 ? " ✓" : ""}</b></li>`,
    `<li><span>Dana Darurat Keluarga</span><b class="${pl.plotDarurat > 0 ? "ok" : ""}">${rp(pl.plotDarurat)}${pl.plotDarurat >= pl.targetDarurat && pl.targetDarurat > 0 ? " ✓" : ""}</b></li>`
  ];
  if (pl.plotBebas > 0) baris.push(`<li><span>Kelebihan bebas</span><b class="ok">${rp(pl.plotBebas)}</b></li>`);
  return `<div class="plot-preview-title">Hasil plot otomatis saat disimpan (${rp(pl.totalDanaPlot)}):</div>
    <ul>${baris.join("")}</ul>
    <p class="plot-preview-foot ${perHariBaru === 0 ? "warn" : ""}">Batas harian otomatis: ${rp(perHariBaru)}/hari (untuk ${hariEf} hari)</p>`;
}

/* Form tombol 1 (Gaji) & tombol 2 (TPG) dengan pratinjau live auto-plot */
function formTerimaPemasukan(jenis) {
  const p = periodeAktif();
  const sAktif = hitung(p);
  const isGaji = jenis === "gaji";
  const sudah = isGaji ? p.gajiMasuk : p.tpgMasuk;
  const label = isGaji ? "Gaji" : "TPG / Sertifikasi";
  const nominalAwal = sudah ? (isGaji ? p.gajiNominal : p.tpgNominal) : (isGaji ? p.gajiRencana : p.tpgRencana);
  const tglAwal = sudah ? (isGaji ? p.gajiTgl : p.tpgTgl) : hariIni();

  const extra = isGaji && sudah
    ? { label: "Mulai Gaji Bulan Baru", onClick: () => formMulaiSiklus(bulanBerikut(p.bulan), "gaji") }
    : sudah
      ? { label: "Batalkan cair", danger: true, onClick: () => {
          const patch = isGaji ? { gajiMasuk: false, gajiNominal: 0, gajiTgl: "" } : { tpgMasuk: false, tpgNominal: 0, tpgTgl: "" };
          if (simpanPeriodeDanPlot({ ...p, ...patch })) toast(`Status ${label} dibatalkan & plot disesuaikan ulang.`);
        }}
      : null;

  const form = bukaForm({
    title: sudah ? `Edit ${label} — ${namaBulan(p.bulan)}` : `Terima ${label} — ${namaBulan(p.bulan)}`,
    note: "Sekali klik, dana langsung dibagi otomatis ke Tagihan Utama → Harian → Tabungan → Dana Darurat.",
    submit: sudah ? "Simpan & Plot Ulang" : "Catat & Plot Otomatis",
    extraHtml: `<div class="plot-preview" id="modal-plot-preview"></div>`,
    extraBtn: extra,
    fields: [
      { name: "nominal", label: `Nominal ${label} diterima`, type: "money", value: nominalAwal },
      { name: "tanggal", label: "Tanggal masuk rekening", type: "date", value: tglAwal },
      ...(isGaji && !sudah ? [{ name: "geserMulai", label: "Sesuaikan tanggal mulai siklus ke tanggal gaji masuk", type: "check", value: !p.tpgMasuk }] : [])
    ],
    onSubmit: v => {
      if (v.tanggal > hariIni()) { toast("Tanggal masuk tidak boleh di masa depan.", true); return false; }
      const urut = periodeUrut(), sebelum = urut.at(-2);
      const patch = isGaji
        ? { gajiMasuk: true, gajiNominal: v.nominal, gajiTgl: v.tanggal }
        : { tpgMasuk: true, tpgNominal: v.nominal, tpgTgl: v.tanggal };
      if (isGaji && !sudah && v.geserMulai) {
        if (sebelum && v.tanggal <= sebelum.mulai) {
          toast(`Tanggal mulai harus setelah siklus sebelumnya (${tgl(sebelum.mulai)}).`, true);
          return false;
        }
        patch.mulai = v.tanggal;
        patch.hari = hariSiklus(v.tanggal, p.bulan, tglGajianDef());
      }
      const res = simpanPeriodeDanPlot({ ...p, ...patch });
      if (!res) return false;
      toast(`${label} ${rp(v.nominal)} masuk & otomatis terplot ke semua pos.`);
    }
  });

  const updatePreview = () => {
    const nom = bulatPos(angka(form.elements.nominal.value));
    const tglIn = form.elements.tanggal.value || hariIni();
    const geser = !!form.elements.geserMulai?.checked;
    const simP = {
      ...p,
      ...(isGaji ? { gajiMasuk: true, gajiNominal: nom, gajiTgl: tglIn } : { tpgMasuk: true, tpgNominal: nom, tpgTgl: tglIn }),
      ...(isGaji && !sudah && geser ? { mulai: tglIn, hari: hariSiklus(tglIn, p.bulan, tglGajianDef()) } : {})
    };
    const jmlHari = (isGaji && !sudah && geser) ? simP.hari : Math.max(1, sAktif.sisaHari);
    $("#modal-plot-preview", form).innerHTML = htmlPreviewPlot(simP, jmlHari, sAktif.terpakai);
  };
  form.elements.nominal.addEventListener("input", updatePreview);
  form.elements.tanggal.addEventListener("change", updatePreview);
  form.elements.geserMulai?.addEventListener("change", updatePreview);
  updatePreview();
}

/* Mulai siklus bulanan baru (Jan–Des) + langsung auto-plot bila Gaji/TPG dipilih masuk */
function formMulaiSiklus(bulanTarget, sumberDefault = "gaji") {
  const lama = periodeAktif();
  const bulanDef = bulanTarget || bulanBerikut(lama.bulan);
  const tglDef = hariIni();
  const form = bukaForm({
    title: `Mulai siklus ${namaBulan(bulanDef)}`,
    note: "Siklus lama otomatis ditutup sehari sebelum tanggal mulai baru. Dana yang masuk langsung terplot ke setiap pos.",
    submit: "Mulai & Plot Otomatis",
    extraHtml: `<div class="plot-preview" id="modal-plot-preview"></div>`,
    fields: [
      { name: "bulan", label: "Bulan siklus", type: "select", value: bulanDef, options: opsiBulan(bulanDef) },
      { name: "mulai", label: "Tanggal mulai (saat dana masuk)", type: "date", value: tglDef },
      { name: "hari", label: "Estimasi hari sampai gajian berikutnya", type: "number", value: hariSiklus(tglDef, bulanDef, tglGajianDef()), min: 1, max: 62 },
      { name: "sumber", label: "Penghasilan yang sudah masuk sekarang", type: "select", value: sumberDefault,
        options: [["gaji", "Gaji sudah masuk"], ["tpg", "TPG sudah masuk lebih dulu"], ["belum", "Belum ada (susun rencana dulu)"]] },
      { name: "nominalAwal", label: "Nominal diterima", type: "money", value: sumberDefault === "tpg" ? tpgDef() : gajiDef(), optional: true },
      { name: "anggaran", label: "Target kebutuhan harian", type: "money", value: AWAL.anggaran, optional: true },
      { name: "alokasiTabungan", label: "Target Tabungan Keluarga & Anak", type: "money", value: AWAL.alokasiTabungan, optional: true },
      { name: "alokasi", label: "Target Dana Darurat Keluarga", type: "money", value: AWAL.alokasiDarurat, optional: true },
      { name: "bawa", label: "Bawa sisa saldo dari siklus sebelumnya sebagai cadangan", type: "check", value: true }
    ],
    onSubmit: v => {
      if (v.mulai > hariIni()) { toast("Tanggal mulai tidak boleh di masa depan.", true); return false; }
      if (v.mulai <= lama.mulai) { toast(`Tanggal mulai harus setelah siklus aktif (${tgl(lama.mulai)}).`, true); return false; }
      if (v.sumber !== "belum" && v.nominalAwal <= 0) { toast("Nominal diterima harus lebih dari nol.", true); return false; }
      const saldoAwal = v.bawa ? hitung(lama, tambahHari(v.mulai, -1)).saldo : 0;
      const tetap = (lama.tetap?.length ? lama.tetap : AWAL.tetap.map(([id, nama, nominal]) => ({ id, nama, nominal })))
        .map(t => ({ id: t.id || uid(), nama: t.nama, nominal: bulatPos(t.nominal), dibayar: false }));
      const newP = {
        id: uid(), bulan: v.bulan, tahun: Number(v.bulan.slice(0, 4)), mulai: v.mulai, hari: v.hari,
        gajiRencana: gajiDef(), tpgRencana: tpgDef(),
        gajiMasuk: v.sumber === "gaji", gajiNominal: v.sumber === "gaji" ? v.nominalAwal : 0, gajiTgl: v.sumber === "gaji" ? v.mulai : "",
        tpgMasuk: v.sumber === "tpg", tpgNominal: v.sumber === "tpg" ? v.nominalAwal : 0, tpgTgl: v.sumber === "tpg" ? v.mulai : "",
        anggaran: v.anggaran, alokasiTabungan: v.alokasiTabungan, alokasi: v.alokasi, saldoAwal, tetap
      };
      if (!simpanPeriodeDanPlot(newP)) return false;
      tahunSiklus = Number(v.bulan.slice(0, 4));
      formKotor = false;
      toast(`Siklus ${namaBulan(v.bulan)} dimulai & otomatis terplot.`);
    }
  });

  const updatePreview = () => {
    const s = form.elements.sumber.value;
    const nom = s === "belum" ? 0 : bulatPos(angka(form.elements.nominalAwal.value));
    const tetap = lama.tetap?.length ? lama.tetap : AWAL.tetap.map(([id, nama, nominal]) => ({ id, nama, nominal, dibayar: false }));
    const simP = {
      id: "preview", bulan: form.elements.bulan.value, mulai: "9999-12-30", hari: Number(form.elements.hari.value) || 30,
      gajiMasuk: s === "gaji", gajiNominal: s === "gaji" ? nom : 0, gajiTgl: "9999-12-30",
      tpgMasuk: s === "tpg", tpgNominal: s === "tpg" ? nom : 0, tpgTgl: "9999-12-30",
      anggaran: bulatPos(angka(form.elements.anggaran.value)),
      alokasiTabungan: bulatPos(angka(form.elements.alokasiTabungan.value)),
      alokasi: bulatPos(angka(form.elements.alokasi.value)),
      tetap: tetap.map(t => ({ ...t, dibayar: false }))
    };
    const box = $("#modal-plot-preview", form);
    box.hidden = s === "belum";
    if (s !== "belum") box.innerHTML = htmlPreviewPlot(simP, simP.hari, 0);
  };
  const atur = () => {
    const s = form.elements.sumber.value;
    $('[data-field="nominalAwal"]', form).hidden = s === "belum";
    if (s === "gaji") form.elements.nominalAwal.value = rp(gajiDef());
    else if (s === "tpg") form.elements.nominalAwal.value = rp(tpgDef());
    updatePreview();
  };
  const hitungUlangHari = () => {
    form.elements.hari.value = hariSiklus(form.elements.mulai.value || tglDef, form.elements.bulan.value, tglGajianDef());
    updatePreview();
  };
  form.elements.sumber.onchange = atur;
  form.elements.bulan.onchange = hitungUlangHari;
  form.elements.mulai.onchange = hitungUlangHari;
  ["nominalAwal", "hari", "anggaran", "alokasiTabungan", "alokasi"].forEach(k => form.elements[k].addEventListener("input", updatePreview));
  atur();
}

function formTx(t = {}) {
  const kat = [...data.categories].sort((a, b) => a.urut - b.urut).map(c => [c.id, c.nama]);
  const form = bukaForm({
    title: t.id ? "Edit transaksi" : "Catat transaksi",
    fields: [
      { name: "tipe", label: "Jenis", type: "select", value: t.tipe || "keluar", options: [["keluar", "Pengeluaran"], ["masuk", "Pemasukan tambahan (di luar Gaji & TPG)"]] },
      { name: "nominal", label: "Nominal", type: "money", value: t.nominal },
      { name: "kategori", label: "Kategori", type: "select", value: t.kategori || kat[0]?.[0], options: kat },
      { name: "tanggal", label: "Tanggal", type: "date", value: t.tanggal || hariIni() },
      { name: "keterangan", label: "Keterangan", value: t.keterangan, optional: true },
      { name: "keAnggaran", label: "Tambahkan ke anggaran harian", type: "check", value: t.keAnggaran }
    ],
    onSubmit: v => {
      const masuk = v.tipe === "masuk";
      simpan("tx", t.id || uid(), {
        tanggal: v.tanggal, nominal: bulatPos(v.nominal), tipe: v.tipe,
        kategori: masuk ? "" : potong(v.kategori, 120),
        keterangan: potong(v.keterangan, 200),
        keAnggaran: masuk && v.keAnggaran,
        dibuat: t.dibuat || Date.now()
      });
      toast("Transaksi disimpan.");
    }
  });
  const atur = () => {
    const masuk = form.elements.tipe.value === "masuk";
    $('[data-field="kategori"]', form).hidden = masuk;
    form.elements.keAnggaran.closest("label").hidden = !masuk;
  };
  form.elements.tipe.onchange = atur;
  atur();
  form.elements.nominal.focus();
}

function formKantong(kantong, tipe, d = {}) {
  const k = d.id ? kantongOf(d) : kantong;
  const t = d.id ? d.tipe : tipe;
  const p = periodeAktif();
  const s = hitung(p);
  const label = k === "tabungan" ? "Tabungan Keluarga & Anak" : "Dana Darurat Keluarga";
  const sisaRencana = k === "tabungan" ? Math.max(0, p.alokasiTabungan - s.setorTabungan) : Math.max(0, p.alokasi - s.setorDarurat);
  const defNom = d.id ? d.nominal : (t === "setor" ? (sisaRencana || 0) : 0);

  bukaForm({
    title: `${d.id ? "Edit " : ""}${t === "setor" ? "Setor" : "Tarik"} ${label}`,
    note: t === "setor" ? "Setoran manual ikut diperhitungkan agar plot otomatis tidak menyetor ganda." : "",
    fields: [
      { name: "nominal", label: "Nominal", type: "money", value: defNom },
      { name: "tanggal", label: "Tanggal", type: "date", value: d.tanggal || hariIni() },
      { name: "keterangan", label: "Keterangan", value: d.keterangan, optional: true }
    ],
    onSubmit: v => {
      const baru = { id: d.id || uid(), kantong: k, tipe: t, tanggal: v.tanggal, nominal: bulatPos(v.nominal), keterangan: potong(v.keterangan, 200), dibuat: d.dibuat || Date.now() };
      if (!kantongValid(k, [...data.df.filter(x => x.id !== baru.id), baru])) {
        toast(`Saldo ${label} tidak cukup pada tanggal tersebut.`, true);
        return false;
      }
      simpan("df", baru.id, tanpaId(baru));
      toast(`${label} disimpan.`);
    }
  });
}

function formTetap(x = {}) {
  bukaForm({
    title: x.id ? "Edit kebutuhan utama" : "Tambah kebutuhan utama",
    fields: [{ name: "nama", label: "Nama tagihan", value: x.nama }, { name: "nominal", label: "Nominal", type: "money", value: x.nominal }],
    onSubmit: v => {
      const p = periodeAktif();
      const item = { id: x.id || uid(), nama: potong(v.nama, 120), nominal: bulatPos(v.nominal), dibayar: !!x.dibayar };
      const tetap = x.id ? p.tetap.map(t => t.id === x.id ? item : t) : [...p.tetap, item];
      if (!simpanPeriodeDanPlot({ ...p, tetap })) return false;
      toast("Tagihan utama disimpan & plot diperbarui.");
    }
  });
}

function formKategori(c = {}) {
  const ikon = [
    ["shapes", "Umum"], ["utensils", "Makanan"], ["cup-soda", "Minuman"], ["baby", "Kebutuhan anak"],
    ["bus", "Transportasi"], ["shopping-bag", "Belanja"], ["house", "Rumah"],
    ["heart-pulse", "Kesehatan"], ["clapperboard", "Hiburan"], ["graduation-cap", "Pendidikan"],
    ["gift", "Hadiah"], ["smartphone", "Pulsa"]
  ];
  bukaForm({
    title: c.id ? "Edit kategori" : "Tambah kategori",
    fields: [
      { name: "nama", label: "Nama kategori", value: c.nama },
      { name: "ikon", label: "Ikon", type: "select", value: c.ikon || "shapes", options: ikon },
      { name: "harian", label: "Mengurangi anggaran harian", type: "check", value: c.harian ?? true }
    ],
    onSubmit: v => {
      if (data.categories.some(k => k.id !== c.id && k.nama.toLowerCase() === v.nama.toLowerCase())) {
        toast("Nama kategori sudah dipakai.", true);
        return false;
      }
      simpan("categories", c.id || uid(), { nama: potong(v.nama, 120), ikon: v.ikon, harian: v.harian, urut: c.urut ?? data.categories.length });
      toast("Kategori disimpan.");
    }
  });
}

/* ================= 8. BACKUP & RESTORE ================= */
let timerBackup, sedangRestore = false, backupBerjalan = false;
const kunci = k => `narala-${k}-${user.uid}`;

function statusBackup() {
  if (!user) return;
  const info = JSON.parse(bacaLokal(kunci("backup")) || "null");
  const el = $("#backup-status");
  if (!data.settings.backupUrl) { el.className = "note muted"; el.textContent = "Backup belum dihubungkan. Isi URL Web App di atas."; return; }
  if (!info) { el.className = "note muted"; el.textContent = "Belum pernah backup dari perangkat ini."; return; }
  const waktu = new Date(info.waktu).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
  el.className = "note " + (info.ok ? "ok" : "over");
  el.textContent = info.ok ? `Backup berhasil. Terakhir: ${waktu}.` : `Backup gagal pada ${waktu}: ${info.pesan}`;
}

async function panggilScript(action, payload = {}) {
  const url = data.settings.backupUrl;
  if (!url) throw new Error("URL Web App belum diisi di Pengaturan.");
  const token = await user.getIdToken();
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, token, ...payload })
  });
  if (!res.ok) throw new Error("Server backup membalas " + res.status);
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || "Permintaan ditolak.");
  return json;
}

const isiBackup = () => {
  const ringkasan = periodeUrut().map(p => {
    const s = hitung(p);
    return { id: p.id, mulai: p.mulai, akhir: s.akhirRencana, pemasukan: s.pemasukan, pengeluaran: s.pengeluaran, setor: s.setor, tarik: s.tarik, saldo: s.saldo };
  });
  const tx = data.tx.map(t => ({ ...t, namaKategori: t.tipe === "masuk" ? "Pemasukan" : kategori(t.kategori).nama }));
  return { settings: tanpaId(data.settings), categories: data.categories, periods: data.periods, tx, df: data.df, ringkasan };
};

async function backup(manual = false, force = false) {
  if (sedangRestore || !data.periods.length) return;
  if (!sudahSinkron()) {
    if (manual) toast("Tunggu sampai status Tersinkron, lalu coba lagi.", true);
    else jadwalkanBackup();
    return;
  }
  if (backupBerjalan) return jadwalkanBackup();
  backupBerjalan = true;
  if (manual) loading(true);
  try {
    await panggilScript("backup", { data: isiBackup(), force });
    simpanLokal(kunci("backup"), JSON.stringify({ ok: true, waktu: Date.now() }));
    if (manual) toast("Backup berhasil.");
  } catch (e) {
    simpanLokal(kunci("backup"), JSON.stringify({ ok: false, waktu: Date.now(), pesan: e.message }));
    if (manual && e.message.startsWith("PERLU_KONFIRMASI")) {
      konfirmasi("Timpa backup?", "Data di aplikasi jauh lebih sedikit daripada backup. Jika ragu, batalkan lalu gunakan Restore.", () => backup(true, true), "Timpa backup");
    } else toast("Backup gagal: " + e.message, true);
  } finally {
    backupBerjalan = false;
    if (manual) loading(false);
    statusBackup();
  }
}

function jadwalkanBackup() {
  clearTimeout(timerBackup);
  if (sedangRestore || !data.settings.backupUrl) return;
  timerBackup = setTimeout(() => backup(), 5000);
}

async function restore() {
  if (!navigator.onLine) return toast("Restore membutuhkan koneksi internet.", true);
  clearTimeout(timerBackup);
  loading(true);
  let hasil;
  try { hasil = await panggilScript("restore"); }
  catch (e) { return toast("Restore gagal: " + e.message, true); }
  finally { loading(false); }
  const b = hasil.data;
  if (!b?.periods?.length) return toast("Backup masih kosong.", true);
  konfirmasi("Restore data?", `Backup ${new Date(hasil.waktu).toLocaleString("id-ID")} berisi ${b.periods.length} siklus, ${b.tx.length} transaksi, dan ${b.df.length} catatan tabungan/darurat. Data saat ini akan diganti (salinan pengaman diunduh otomatis).`,
    () => terapkanRestore(b), "Ganti data saya");
}

async function terapkanRestore(b) {
  sedangRestore = true;
  loading(true);
  try {
    unduh(`narala-sebelum-restore-${hariIni()}.json`, JSON.stringify(isiBackup(), null, 2), "application/json");
    const operasi = [];
    for (const [key, koleksi] of [["categories", "categories"], ["periods", "periods"], ["tx", "tx"], ["df", "df"]]) {
      const ids = new Set(b[key].map(x => x.id));
      data[key].filter(x => !ids.has(x.id)).forEach(x => operasi.push(batch => batch.delete(ref(koleksi, x.id))));
      b[key].forEach(({ id, namaKategori, ...isi }) => operasi.push(batch => batch.set(ref(koleksi, id), isi)));
    }
    const settings = { ...b.settings, backupUrl: data.settings.backupUrl };
    operasi.push(batch => batch.set(ref("data", "settings"), settings));
    for (let i = 0; i < operasi.length; i += 450) {
      const batch = writeBatch(db);
      operasi.slice(i, i + 450).forEach(op => op(batch));
      await batch.commit();
    }
    formKotor = false;
    toast("Data berhasil dipulihkan.");
  } catch (e) { gagal(e); }
  finally { sedangRestore = false; loading(false); }
}

/* ================= 9. EKSPOR ================= */
function unduh(nama, isi, tipe) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([isi], { type: tipe }));
  a.download = nama;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function unduhCsv(nama, baris) {
  const sel = v => {
    let s = String(v ?? "");
    if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  unduh(nama, "\uFEFF" + baris.map(r => r.map(sel).join(";")).join("\r\n"), "text/csv;charset=utf-8");
}
function csvPeriode() {
  const s = hitung(data.periods.find(p => p.id === $("#report-period").value));
  const rows = [["Bagian", "Tanggal", "Kategori", "Keterangan", "Nominal", "ID"]];
  if (s.p.gajiMasuk) rows.push(["Pemasukan", s.p.gajiTgl || s.p.mulai, "Gaji", "Gaji bulanan", s.p.gajiNominal, s.p.id]);
  if (s.p.tpgMasuk) rows.push(["Pemasukan", s.p.tpgTgl || s.p.mulai, "TPG", "Sertifikasi / TPG", s.p.tpgNominal, s.p.id]);
  s.tx.forEach(t => rows.push([t.tipe === "masuk" ? "Pemasukan lain" : "Pengeluaran", t.tanggal, t.tipe === "masuk" ? "" : kategori(t.kategori).nama, t.keterangan, t.nominal, t.id]));
  s.tetap.forEach(x => rows.push([x.dibayar ? "Tetap (dibayar)" : "Tetap (belum dibayar)", "", "", x.nama, x.nominal, x.id]));
  s.df.forEach(d => rows.push([`${d.tipe === "setor" ? "Setor" : "Tarik"} ${kantongOf(d) === "tabungan" ? "Tabungan" : "Darurat"}`, d.tanggal, "", d.keterangan, d.nominal, d.id]));
  unduhCsv(`narala-siklus-${s.p.bulan}.csv`, rows);
  toast("CSV siklus diunduh.");
}
function csvRekap() {
  unduhCsv("narala-rekap-siklus.csv", [
    ["Bulan", "Mulai", "Selesai", "Saldo bawaan", "Gaji", "TPG", "Masuk lain", "Total pemasukan", "Pengeluaran", "Setor tabungan", "Setor darurat", "Saldo akhir", "Sisa anggaran"],
    ...periodeUrut().map(p => {
      const s = hitung(p);
      return [p.bulan, p.mulai, s.akhirRencana, p.saldoAwal, s.gajiMasukHitung, s.tpgMasukHitung, jumlah(s.masukLain), s.pemasukan, s.pengeluaran, s.setorTabungan, s.setorDarurat, s.saldo, s.sisaAnggaran];
    })
  ]);
  toast("CSV rekap diunduh.");
}

/* ================= 10. EVENT & MULAI ================= */
const cari = (key, id) => data[key].find(x => x.id === id);
const AKSI = {
  "gaji-btn": () => formTerimaPemasukan("gaji"),
  "tpg-btn": () => formTerimaPemasukan("tpg"),
  "sync-plot": () => {
    if (simpanPeriodeDanPlot(periodeAktif())) toast("Plot otomatis disinkronkan.");
  },
  "sweep-tab": id => {
    const p = periodeAktif();
    const nom = bulatPos(id);
    if (!nom) return;
    simpan("df", "bebas-tab-" + uid(), { kantong: "tabungan", tipe: "setor", tanggal: hariIni(), nominal: nom, keterangan: `Kelebihan ${namaBulan(p.bulan)}`, dibuat: Date.now() });
    toast(`${rp(nom)} dimasukkan ke Tabungan Keluarga & Anak.`);
  },
  "sweep-dar": id => {
    const p = periodeAktif();
    const nom = bulatPos(id);
    if (!nom) return;
    simpan("df", "bebas-dar-" + uid(), { kantong: "darurat", tipe: "setor", tanggal: hariIni(), nominal: nom, keterangan: `Kelebihan ${namaBulan(p.bulan)}`, dibuat: Date.now() });
    toast(`${rp(nom)} dimasukkan ke Dana Darurat Keluarga.`);
  },
  "extend-days": () => {
    const p = periodeAktif();
    const hariBaru = Math.min(62, p.hari + 5);
    if (hariBaru === p.hari) return toast("Estimasi sudah mencapai batas maksimal 62 hari. Mulai siklus baru bila gaji sudah cair.", true);
    simpanPeriode({ ...p, hari: hariBaru });
    toast(`Estimasi siklus diperpanjang +5 hari menjadi ${hariBaru} hari.`);
  },
  "apply-template": () => konfirmasi(
    "Terapkan pola Rp7.000.000?",
    "Target Gaji Rp3.900.000, TPG Rp3.100.000, Harian Rp3.000.000, Tabungan Rp1.200.000, Darurat Rp1.000.000, dan 4 tagihan utama (total Rp1.800.000) akan diterapkan & langsung di-plot ulang.",
    () => {
      const p = periodeAktif();
      const res = simpanPeriodeDanPlot({
        ...p,
        gajiRencana: AWAL.gaji, tpgRencana: AWAL.tpg, anggaran: AWAL.anggaran,
        alokasiTabungan: AWAL.alokasiTabungan, alokasi: AWAL.alokasiDarurat,
        tetap: AWAL.tetap.map(([id, nama, nominal]) => {
          const lama = p.tetap.find(t => t.id === id);
          return { id, nama, nominal, dibayar: !!lama?.dibayar };
        })
      });
      if (res) { formKotor = false; toast("Pola Rp7.000.000 diterapkan & di-plot ulang."); }
    },
    "Terapkan"
  ),
  "add-tx": () => formTx(),
  "edit-tx": id => formTx(cari("tx", id)),
  "del-tx": id => konfirmasi("Hapus transaksi?", "Transaksi yang dihapus tidak bisa dikembalikan.", () => { hapus("tx", id); toast("Transaksi dihapus."); }),
  "add-fixed": () => formTetap(),
  "edit-fixed": id => formTetap(periodeAktif().tetap.find(t => t.id === id)),
  "del-fixed": id => konfirmasi("Hapus tagihan utama?", "Hanya dihapus dari siklus berjalan dan pos akan di-plot ulang.", () => {
    const p = periodeAktif();
    if (simpanPeriodeDanPlot({ ...p, tetap: p.tetap.filter(t => t.id !== id) })) toast("Tagihan utama dihapus & plot diperbarui.");
  }),
  "tab-setor": () => formKantong("tabungan", "setor"),
  "tab-tarik": () => formKantong("tabungan", "tarik"),
  "df-setor": () => formKantong("darurat", "setor"),
  "df-tarik": () => formKantong("darurat", "tarik"),
  "edit-df": id => {
    const item = cari("df", id);
    if (isAutoDf(item)) return toast("Catatan ini diatur otomatis dari Gaji/TPG. Ubah di Dashboard atau Anggaran.");
    formKantong(null, null, item);
  },
  "del-df": id => {
    const item = cari("df", id);
    if (isAutoDf(item)) return toast("Catatan ini diatur otomatis dari Gaji/TPG.");
    const k = kantongOf(item);
    if (!kantongValid(k, data.df.filter(x => x.id !== id))) return toast("Tidak bisa dihapus: saldo akan menjadi negatif.", true);
    konfirmasi("Hapus catatan?", "Saldo akan dihitung ulang.", () => { hapus("df", id); toast("Catatan dihapus."); });
  },
  "df-target": () => bukaForm({
    title: "Target Tabungan & Dana Darurat",
    fields: [
      { name: "tabunganTarget", label: "Target Tabungan Keluarga & Anak", type: "money", value: data.settings.tabunganTarget || AWAL.targetTabungan },
      { name: "tabunganAwal", label: "Saldo Tabungan sebelum pakai NARALA", type: "money", value: data.settings.tabunganAwal || 0, optional: true },
      { name: "dfTarget", label: "Target Dana Darurat Keluarga", type: "money", value: data.settings.dfTarget || AWAL.targetDarurat },
      { name: "dfAwal", label: "Saldo Dana Darurat sebelum pakai NARALA", type: "money", value: data.settings.dfAwal || 0, optional: true }
    ],
    onSubmit: v => {
      const lamaTab = data.settings.tabunganAwal, lamaDar = data.settings.dfAwal;
      data.settings.tabunganAwal = v.tabunganAwal;
      data.settings.dfAwal = v.dfAwal;
      const okTab = kantongValid("tabungan", data.df);
      const okDar = kantongValid("darurat", data.df);
      data.settings.tabunganAwal = lamaTab;
      data.settings.dfAwal = lamaDar;
      if (!okTab || !okDar) { toast("Saldo awal terlalu kecil untuk penarikan yang sudah tercatat.", true); return false; }
      simpanSettings(v);
      toast("Target disimpan.");
    }
  }),
  "new-period": () => formMulaiSiklus(bulanBerikut(periodeAktif().bulan), "gaji"),
  "start-month": id => formMulaiSiklus(id, "gaji"),
  "year-prev": () => { tahunSiklus--; render(); },
  "year-next": () => { tahunSiklus++; render(); },
  "open-report": id => {
    location.hash = "laporan";
    setTimeout(() => { $("#report-period").value = id; render(); });
  },
  "add-cat": () => formKategori(),
  "edit-cat": id => formKategori(cari("categories", id)),
  "backup": () => backup(true),
  "restore": () => restore(),
  "print": () => window.print(),
  "csv": csvPeriode,
  "csv-all": csvRekap,
  "theme": () => setTema(document.documentElement.dataset.theme === "dark" ? "light" : "dark"),
  "logout": () => konfirmasi("Keluar dari NARALA?", "Data tetap tersimpan di akun Anda.", () => signOut(auth), "Keluar"),
  "more": () => {
    $("#more").innerHTML = HALAMAN.filter(h => ["darurat", "riwayat", "laporan", "pengaturan"].includes(h[0]))
      .map(([id, nama, ikon]) => `<a href="#${id}"><i data-lucide="${ikon}"></i>${nama}</a>`).join("")
      + `<button data-action="logout"><i data-lucide="log-out"></i>Keluar</button>`;
    icons();
    $("#more").showModal();
  }
};

function setTema(t) {
  document.documentElement.dataset.theme = t;
  simpanLokal("narala-tema", t);
  if (user) render();
}

function pindah() {
  const h = location.hash.slice(1);
  halaman = HALAMAN.some(x => x[0] === h) ? h : "dashboard";
  formKotor = false;
  $$(".page").forEach(p => p.classList.toggle("active", p.id === "page-" + halaman));
  $$("[data-nav]").forEach(a => a.classList.toggle("active", a.dataset.nav === halaman));
  resetReveal($("#page-" + halaman));
  $("#more").close();
  window.scrollTo(0, 0);
  if (user) render();
}

function pasangNavigasi() {
  const link = ([id, nama, ikon]) => `<a href="#${id}" data-nav="${id}"><i data-lucide="${ikon}"></i><span>${nama}</span></a>`;
  $("#side-nav").innerHTML = HALAMAN.map(link).join("");
  $("#bottom-nav").innerHTML = link(HALAMAN[0]) + link(HALAMAN[1])
    + `<button class="fab" data-action="add-tx" aria-label="Catat transaksi"><i data-lucide="plus"></i></button>`
    + link(HALAMAN[2]) + `<button data-action="more"><i data-lucide="ellipsis"></i><span>Lainnya</span></button>`;
}

function pasangEvent() {
  document.addEventListener("click", e => {
    if (e.target === $("#more")) return $("#more").close();
    const ap = e.target.closest("[data-apply-field]");
    if (ap) {
      const f = $("#budget-form");
      if (f?.elements[ap.dataset.applyField]) {
        f.elements[ap.dataset.applyField].value = rp(Number(ap.dataset.applyVal) || 0);
        formKotor = true;
        tampilkanPanduanAnggaran(hitung(periodeAktif()));
        toast("Saran diterapkan ke form. Tekan Simpan rencana bila sesuai.");
      }
      return;
    }
    const b = e.target.closest("[data-action]");
    if (!b) return;
    if (b.closest("#more")) $("#more").close();
    if (!data.periods.length && !["theme", "logout"].includes(b.dataset.action)) return toast("Data masih dimuat.");
    AKSI[b.dataset.action]?.(b.dataset.id);
  });

  document.addEventListener("input", e => {
    if (e.target.matches("[data-money]")) {
      const bolehNegatif = e.target.name === "saldoAwal";
      const raw = e.target.value.trim();
      if (bolehNegatif && raw === "-") e.target.value = "-";
      else {
        const bersih = bolehNegatif ? raw : raw.replace(/-/g, "");
        e.target.value = bersih.replace(/\D/g, "") ? rp(angka(bersih)) : "";
      }
    }
    if (e.target.closest("#budget-form")) {
      formKotor = true;
      if (data.periods.length) tampilkanPanduanAnggaran(hitung(periodeAktif()));
    }
    if (e.target.closest("#filters")) render();
  });

  document.addEventListener("change", e => {
    if (e.target.id === "report-period" || e.target.id === "df-filter") render();
    if (e.target.dataset.paid) {
      const p = periodeAktif();
      simpanPeriode({ ...p, tetap: p.tetap.map(t => t.id === e.target.dataset.paid ? { ...t, dibayar: e.target.checked } : t) });
    }
  });

  $("#filters").addEventListener("reset", () => setTimeout(render));
  $("#budget-form").addEventListener("submit", e => {
    e.preventDefault();
    const f = e.target, p = periodeAktif(), urut = periodeUrut(), sebelum = urut.at(-2);
    const v = {
      bulan: f.bulan.value,
      tahun: Number(f.bulan.value.slice(0, 4)),
      mulai: f.mulai.value,
      hari: Number(f.hari.value),
      gajiRencana: angka(f.gajiRencana.value),
      tpgRencana: angka(f.tpgRencana.value),
      anggaran: angka(f.anggaran.value),
      alokasiTabungan: angka(f.alokasiTabungan.value),
      alokasi: angka(f.alokasi.value),
      saldoAwal: angka(f.saldoAwal.value)
    };
    if (v.mulai > hariIni()) return toast("Tanggal mulai tidak boleh di masa depan.", true);
    if (sebelum && v.mulai <= sebelum.mulai) return toast("Tanggal mulai harus setelah siklus sebelumnya.", true);
    if (v.gajiRencana < 0 || v.tpgRencana < 0 || v.anggaran < 0 || v.alokasiTabungan < 0 || v.alokasi < 0) {
      return toast("Nilai rencana tidak boleh negatif.", true);
    }
    const res = simpanPeriodeDanPlot({ ...p, ...v });
    if (!res) return;
    formKotor = false;
    toast("Rencana disimpan & pos otomatis diperbarui.");
  });

  $("#backup-form").addEventListener("submit", e => {
    e.preventDefault();
    const url = e.target.url.value.trim();
    if (url && !/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) return toast("URL harus dari script.google.com dan berakhiran /exec.", true);
    simpanSettings({ backupUrl: url });
    toast("URL backup disimpan.");
  });

  $("#pref-form").addEventListener("submit", e => {
    e.preventDefault();
    simpanSettings({
      tglGajian: Number(e.target.tglGajian.value),
      gajiDefault: bulatPos(angka(e.target.gajiDefault.value)),
      tpgDefault: bulatPos(angka(e.target.tpgDefault.value))
    });
    toast("Pengaturan default disimpan.");
  });

  window.addEventListener("hashchange", pindah);
  window.addEventListener("online", () => { statusSync(); toast("Kembali online."); });
  window.addEventListener("offline", () => { statusSync(); toast("Offline. Perubahan dikirim saat koneksi kembali.", true); });
  let tanggalTampil = hariIni();
  setInterval(() => { if (user && hariIni() !== tanggalTampil) { tanggalTampil = hariIni(); render(); } }, 60000);
}

function mulai() {
  window.naralaReady = true;
  document.documentElement.classList.add("reveal-ready");
  setTema(bacaLokal("narala-tema") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  pasangNavigasi();
  pasangEvent();
  pindah();
  icons();

  const pesan = $("#gate-msg"), tombolMasuk = $("#btn-login");
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });

  tombolMasuk.onclick = async () => {
    tombolMasuk.disabled = true;
    try { await signInWithPopup(auth, new GoogleAuthProvider()); }
    catch (e) {
      const teks = {
        "auth/popup-blocked": "Popup diblokir. Izinkan popup untuk situs ini.",
        "auth/popup-closed-by-user": "Login dibatalkan.",
        "auth/unauthorized-domain": "Domain ini belum ditambahkan di Firebase Authentication, Settings, Authorized domains.",
        "auth/network-request-failed": "Tidak ada koneksi internet."
      }[e.code] || "Login gagal: " + e.message;
      toast(teks, true);
    } finally { tombolMasuk.disabled = false; }
  };

  onAuthStateChanged(auth, u => {
    user = u;
    clearTimeout(timerBackup);
    $("#gate").hidden = !!u;
    $("#app").hidden = !u;
    if (modal.open) modal.close();
    if (u) { loading(true); setTimeout(() => loading(false), 8000); statusSync(); dengarkan(); }
    else {
      unsubs.forEach(f => f());
      unsubs = [];
      data = kosong();
      loading(false);
      pesan.textContent = "Masuk untuk menyimpan dan menyinkronkan data Anda.";
      tombolMasuk.hidden = false;
    }
  });
}

mulai();
