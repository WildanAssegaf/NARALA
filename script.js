/* NARALA — pengelolaan keuangan pribadi.
   Urutan isi: konfigurasi, util, state, perhitungan, database, tampilan, form, backup, laporan, event. */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, setDoc, deleteDoc, writeBatch }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

/* ================= 1. KONFIGURASI: ganti dengan milik proyek Firebase Anda ================= */
const firebaseConfig = {
  apiKey: "AIzaSyCaUVt3lWyCU8bZwWjLn5A96gABMkhiVZQ",
  authDomain: "narala-907cb.firebaseapp.com",
  projectId: "narala-907cb",
  storageBucket: "narala-907cb.appspot.com",
  messagingSenderId: "1044785159957",
  appId: "1:1044785159957:web:cc650c3151a75a3c84131c"
};

/* Data awal, hanya dipakai saat akun baru pertama kali masuk. */
const AWAL = {
  gaji: 4000000, alokasi: 300000, anggaran: 2000000, hari: 30,
  tetap: [["cicilan", "Cicilan rumah", 1100000], ["wifi", "WiFi", 150000],
          ["sampah-air", "Sampah dan air", 50000], ["listrik", "Listrik", 400000]],
  kategori: [["makan", "Makan", "utensils"], ["minuman", "Minuman", "cup-soda"],
    ["transportasi", "Transportasi", "bus"], ["belanja", "Belanja", "shopping-bag"],
    ["rumah", "Kebutuhan rumah", "house"], ["kesehatan", "Kesehatan", "heart-pulse"],
    ["hiburan", "Hiburan", "clapperboard"], ["lainnya", "Lainnya", "shapes"]]
};
const HALAMAN = [
  ["dashboard", "Dashboard", "layout-dashboard"], ["transaksi", "Transaksi", "arrow-left-right"],
  ["anggaran", "Anggaran", "wallet"], ["darurat", "Dana Darurat", "shield"],
  ["riwayat", "Riwayat", "history"], ["laporan", "Laporan", "file-text"],
  ["pengaturan", "Pengaturan", "settings"]
];

/* ================= 2. UTIL ================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rp = n => (n < 0 ? "-" : "") + "Rp" + Math.abs(Math.round(n || 0)).toLocaleString("id-ID");
const rpRingkas = n => Math.abs(n) >= 1e6 ? (n / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " jt"
  : Math.abs(n) >= 1e3 ? Math.round(n / 1e3) + " rb" : String(n);
const angka = s => { const t = String(s).trim(); const n = Number(t.replace(/\D/g, "")) || 0; return (t.startsWith("-") ? -n : n) || 0; };
const uid = () => crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const jumlah = (arr, f = x => x.nominal) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);

/* Tanggal disimpan sebagai teks YYYY-MM-DD (zona waktu perangkat). */
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const hariIni = () => iso(new Date());
const toDate = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const tambahHari = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
const selisihHari = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
const tgl = (s, opt = { day: "numeric", month: "short", year: "numeric" }) => toDate(s).toLocaleDateString("id-ID", opt);

/* Tanggal gajian ke-n pada bulan tertentu (31 di bulan pendek menjadi hari terakhir). */
const gajianDi = (y, m, n) => new Date(y, m, Math.min(n, new Date(y, m + 1, 0).getDate()));
function hariSampaiGajian(mulai, tglGajian) {
  const d = toDate(mulai);
  let g = gajianDi(d.getFullYear(), d.getMonth(), tglGajian);
  if (g <= d) g = gajianDi(d.getFullYear(), d.getMonth() + 1, tglGajian);
  return selisihHari(mulai, iso(g));
}

function toast(msg, error = false) {
  const t = document.createElement("div");
  t.className = "toast" + (error ? " error" : "");
  t.textContent = msg;
  $("#toasts").append(t);
  setTimeout(() => t.remove(), error ? 6000 : 3000);
}
const loading = on => { $("#loading").hidden = !on; };
const icons = () => window.lucide?.createIcons();
const simpanLokal = (k, v) => { try { localStorage.setItem(k, v); } catch { /* penyimpanan diblokir */ } };
const bacaLokal = k => { try { return localStorage.getItem(k); } catch { return null; } };

/* ================= 3. STATE ================= */
let auth, db, user = null, unsubs = [];
let data = kosong();
let meta = {};               // status sinkronisasi tiap koleksi
let halaman = "dashboard";
const charts = {};
function kosong() { return { settings: {}, categories: [], periods: [], tx: [], df: [] }; }

/* ================= 4. PERHITUNGAN KEUANGAN ================= */
const periodeUrut = () => [...data.periods].sort((a, b) => a.mulai.localeCompare(b.mulai));
const periodeAktif = () => periodeUrut().at(-1);
const kategori = id => data.categories.find(c => c.id === id) || { nama: "Tanpa kategori", ikon: "shapes", harian: true };

/* Semua angka sebuah periode. `batasAkhir` dipakai untuk menghitung saldo sebelum periode baru. */
function hitung(p, batasAkhir) {
  const urut = periodeUrut();
  const berikut = urut[urut.findIndex(x => x.id === p.id) + 1];
  const akhirRencana = berikut ? tambahHari(berikut.mulai, -1) : tambahHari(p.mulai, p.hari - 1);
  /* Periode terakhir tetap menampung transaksi sampai periode baru dimulai. */
  const akhir = batasAkhir || (berikut ? akhirRencana : "9999-12-31");
  const dalam = t => t.tanggal >= p.mulai && t.tanggal <= akhir;
  const tx = data.tx.filter(dalam);
  const df = data.df.filter(dalam);
  const masukLain = tx.filter(t => t.tipe === "masuk");
  const keluar = tx.filter(t => t.tipe === "keluar");
  const harian = keluar.filter(t => kategori(t.kategori).harian !== false);
  const tetap = p.tetap || [];

  const pemasukan = p.gaji + jumlah(masukLain);
  const tetapDibayar = jumlah(tetap.filter(f => f.dibayar));
  const belumDibayar = jumlah(tetap.filter(f => !f.dibayar));
  const variabel = jumlah(keluar);
  const pengeluaran = tetapDibayar + variabel;
  const setor = jumlah(df.filter(d => d.tipe === "setor"));
  const tarik = jumlah(df.filter(d => d.tipe === "tarik"));
  /* Alokasi hanya rencana. Saldo baru berkurang saat ada setoran nyata. */
  const saldo = (p.saldoAwal || 0) + pemasukan - pengeluaran - setor + tarik;
  const anggaran = p.anggaran + jumlah(masukLain.filter(t => t.keAnggaran));
  const terpakai = jumlah(harian);
  const sisaAnggaran = anggaran - terpakai;
  const persen = anggaran > 0 ? terpakai / anggaran * 100 : (terpakai > 0 ? 100 : 0);

  const now = hariIni();
  const hariPeriode = berikut ? selisihHari(p.mulai, berikut.mulai) : p.hari;
  const sisaHari = berikut ? 0 : Math.max(0, Math.min(p.hari, selisihHari(now, akhirRencana) + 1));
  const hariIniKeluar = jumlah(harian.filter(t => t.tanggal === now));
  /* Batas harian = sisa anggaran pada awal hari ini ÷ sisa hari (termasuk hari ini). */
  const batas = Math.max(0, Math.floor((sisaAnggaran + hariIniKeluar) / Math.max(1, sisaHari)));
  const besok = Math.max(0, Math.floor(sisaAnggaran / Math.max(1, sisaHari - 1)));

  return { p, tx, df, masukLain, keluar, tetap, akhirRencana, hariPeriode, sisaHari, pemasukan, tetapDibayar,
    belumDibayar, variabel, pengeluaran, setor, tarik, saldo, anggaran, terpakai, sisaAnggaran, persen,
    hariIniKeluar, batas, besok, harian };
}

const status = (pakai, batas) => pakai > batas ? ["over", "Melebihi batas", "octagon-alert"]
  : pakai > 0 && pakai >= batas * 0.8 ? ["warn", "Mendekati batas", "triangle-alert"]
  : ["ok", "Aman", "circle-check"];

/* Data per hari untuk garis 1/30 dan grafik harian. */
function perHari(s) {
  let sebelum = 0;
  return Array.from({ length: s.hariPeriode }, (_, i) => {
    const tanggal = tambahHari(s.p.mulai, i);
    const pakai = jumlah(s.harian.filter(t => t.tanggal === tanggal));
    const batas = Math.max(0, Math.floor((s.anggaran - sebelum) / (s.hariPeriode - i)));
    sebelum += pakai;
    return { tanggal, pakai, batas };
  });
}

const saldoDarurat = (sampai = "9999-12-31", list = data.df) => (data.settings.dfAwal || 0)
  + jumlah(list.filter(d => d.tanggal <= sampai), d => d.tipe === "setor" ? d.nominal : -d.nominal);

/* Saldo dana darurat tidak boleh negatif di tanggal mana pun. */
const daruratValid = list => list.every(d => saldoDarurat(d.tanggal, list) >= 0);

/* ================= 5. DATABASE ================= */
const ref = (koleksi, id) => doc(db, "users", user.uid, koleksi, id);
const gagal = e => {
  console.error(e);
  toast(e.code === "permission-denied" ? "Akses ditolak. Periksa Firebase Security Rules." : "Gagal menyimpan: " + e.message, true);
};
/* Penulisan tidak ditunggu agar aplikasi tetap lancar saat offline; Firestore mengirimnya saat online. */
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
const simpanPeriode = p => simpan("periods", p.id, tanpaId(p));

function dengarkan() {
  unsubs.forEach(f => f());
  data = kosong();
  meta = {};
  let dicek = false;
  const sumber = { settings: "data", categories: "categories", periods: "periods", tx: "tx", df: "df" };
  unsubs = Object.entries(sumber).map(([key, koleksi]) =>
    onSnapshot(collection(db, "users", user.uid, koleksi), { includeMetadataChanges: true }, snap => {
      const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      data[key] = key === "settings" ? (rows.find(r => r.id === "settings") || {}) : rows;
      meta[key] = { cache: snap.metadata.fromCache, pending: snap.metadata.hasPendingWrites };
      statusSync();
      if (Object.keys(meta).length < 5) return;
      /* Akun baru: isi data awal, hanya jika server memastikan belum ada periode. */
      if (!data.periods.length) {
        if (!meta.periods.cache && !dicek) { dicek = true; isiDataAwal(); }
        else if (meta.periods.cache) $("#page-sub").textContent = "Menunggu koneksi untuk memeriksa data Anda…";
        return;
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
  b.set(ref("data", "settings"), { tglGajian: toDate(mulai).getDate(), dfTarget: 12000000, dfAwal: 0, backupUrl: "" }, { merge: true });
  AWAL.kategori.forEach(([id, nama, ikon], i) => b.set(ref("categories", id), { nama, ikon, harian: true, urut: i }));
  b.set(ref("periods", mulai), {
    mulai, hari: AWAL.hari, gaji: AWAL.gaji, alokasi: AWAL.alokasi, anggaran: AWAL.anggaran, saldoAwal: 0,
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
  $("#page-title").textContent = judul;
  $("#page-sub").textContent = `${tgl(hariIni(), { weekday: "long", day: "numeric", month: "long" })}. Periode ${tgl(p.mulai)} sampai ${tgl(tambahHari(p.mulai, p.hari - 1))}`;
  $("#user-name").textContent = user.displayName || user.email;
  ({ dashboard: renderDashboard, transaksi: renderTransaksi, anggaran: renderAnggaran, darurat: renderDarurat,
     riwayat: renderRiwayat, laporan: renderLaporan, pengaturan: renderPengaturan })[halaman](hitung(p));
  icons();
  aturReveal();
}

/* ---------- Scroll reveal ---------- */
const gerakKurang = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const pilihReveal = el => [
  ...$$(".hero, .ledger, .panel, .filters, .report", el),
  ...$$(":scope > .row, #dash-alert > .alert", el)
];
let pengamatReveal, rafReveal;

function buatPengamatReveal() {
  if (pengamatReveal || !("IntersectionObserver" in window) || gerakKurang()) return;
  pengamatReveal = new IntersectionObserver(entries => {
    const masuk = entries.filter(e => e.isIntersecting);
    masuk.forEach((e, i) => {
      const el = e.target;
      el.style.transitionDelay = `${Math.min(i * 65, 260)}ms`;
      el.classList.add("is-visible");
      pengamatReveal.unobserve(el);
    });
  }, { threshold: 0.01, rootMargin: "0px 0px -24px 0px" });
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

function renderDashboard(s) {
  const sisaHariIni = s.batas - s.hariIniKeluar;
  const [cls, teks, ikon] = status(s.hariIniKeluar, s.batas);
  const [saldoCls, saldoIkon, saldoTeks] = s.saldo < 0
    ? ["over", "octagon-alert", s.belumDibayar > 0 ? `Saldo minus, tagihan belum dibayar ${rp(s.belumDibayar)}` : "Saldo minus"]
    : s.belumDibayar > 0
      ? ["warn", "clock", `Belum dipotong tagihan ${rp(s.belumDibayar)}`]
      : s.tetap.length
        ? ["ok", "circle-check", "Semua tagihan tetap lunas"]
        : ["info", "wallet", "Kas tersedia periode ini"];
  const habis = s.sisaHari === 0;
  const totalDana = (s.p.saldoAwal || 0) + s.pemasukan;
  const defisitRencana = (jumlah(s.tetap) + s.p.alokasi + s.p.anggaran) - totalDana;

  let alertHtml = "";
  if (habis) {
    alertHtml = `<div class="alert"><span>Periode ini sudah berakhir. Mulai periode baru agar batas harian dihitung ulang.</span><button class="btn primary" data-action="new-period">Mulai periode baru</button></div>`;
  } else if (s.hariIniKeluar > s.batas) {
    const lebih = s.hariIniKeluar - s.batas;
    const besokTxt = s.sisaHari > 1 ? `Batas besok menyesuaikan ke ${rp(s.besok)}/hari.` : "Ini hari terakhir periode.";
    alertHtml = `<div class="alert over-box"><span>Hari ini lewat batas <b>${rp(lebih)}</b>. ${besokTxt} Tetap tenang—dahulukan kebutuhan penting saja.</span><a class="btn sm" href="#transaksi">Cek transaksi</a></div>`;
  } else if (s.belumDibayar > 0 && s.saldo - s.belumDibayar < 0) {
    alertHtml = `<div class="alert over-box"><span>Sisa saldo <b>${rp(s.saldo)}</b> belum cukup menutup tagihan tetap belum dibayar (<b>${rp(s.belumDibayar)}</b>). Kurang <b>${rp(s.belumDibayar - s.saldo)}</b>.</span><a class="btn sm" href="#anggaran">Atur anggaran</a></div>`;
  } else if (defisitRencana > 0) {
    alertHtml = `<div class="alert"><span>Rencana periode ini melebihi total dana <b>${rp(defisitRencana)}</b>. Data tetap tersimpan bebas—cek opsi penyesuaian di Anggaran.</span><a class="btn sm" href="#anggaran">Lihat saran</a></div>`;
  } else if (s.hariIniKeluar > 0 && s.hariIniKeluar >= s.batas * 0.8) {
    const sisa = s.batas - s.hariIniKeluar;
    alertHtml = `<div class="alert"><span>Mendekati batas harian (tersisa <b>${rp(sisa)}</b> hari ini). Jika perlu jaga ritme, perkiraan batas besok <b>${rp(s.sisaHari > 1 ? s.besok : 0)}</b>/hari.</span></div>`;
  } else if (s.belumDibayar > 0) {
    alertHtml = `<div class="alert info-box"><span>Ada tagihan tetap belum dibayar <b>${rp(s.belumDibayar)}</b>. Kas bersih setelah tagihan: <b>${rp(s.saldo - s.belumDibayar)}</b>.</span><a class="btn sm" href="#anggaran">Tandai bayar</a></div>`;
  }
  $("#dash-alert").innerHTML = alertHtml;

  const hari = perHari(s), now = hariIni();
  const max = Math.max(1, ...hari.map(h => h.pakai));
  $("#hero").innerHTML = `
    <div class="hero-main">
      <div class="hero-stat">
        <p class="label">${sisaHariIni >= 0 ? "Boleh dipakai hari ini" : "Lewat dari batas hari ini"}</p>
        <p class="big">${rp(Math.abs(sisaHariIni))}</p>
        <p class="state ${cls}"><i data-lucide="${ikon}"></i>${teks}</p>
      </div>
      <div class="hero-stat">
        <p class="label">Sisa saldo</p>
        <p class="big ${s.saldo < 0 ? "over" : ""}">${rp(s.saldo)}</p>
        <p class="state ${saldoCls}"><i data-lucide="${saldoIkon}"></i>${saldoTeks}</p>
      </div>
    </div>
    <div class="hero-sub">
      <span>Batas harian <b>${rp(s.batas)}</b></span>
      <span>Terpakai hari ini <b>${rp(s.hariIniKeluar)}</b></span>
      <span>Perkiraan batas besok <b>${rp(s.sisaHari > 1 ? s.besok : 0)}</b></span>
    </div>
    <div class="bar"><span class="${s.persen > 100 ? "over" : s.persen >= 80 ? "warn" : ""}" style="width:${Math.min(100, s.persen)}%"></span></div>
    <div class="strip-cap"><span>Anggaran terpakai ${Math.round(s.persen)}%</span><span>Sisa ${rp(s.sisaAnggaran)} dari ${rp(s.anggaran)}</span></div>
    <div class="strip" role="img" aria-label="Pengeluaran per hari dalam periode">${hari.map(h => {
      const c = h.tanggal > now ? "" : status(h.pakai, h.batas)[0];
      const tinggi = h.tanggal > now ? 14 : Math.max(14, h.pakai / max * 100);
      return `<i class="${c} ${h.tanggal === now ? "today" : ""}" style="height:${tinggi}%" title="${tgl(h.tanggal)}: ${rp(h.pakai)}"></i>`;
    }).join("")}</div>
    <div class="strip-cap"><span>${tgl(s.p.mulai)}</span><span>${tgl(hari.at(-1).tanggal)}</span></div>`;

  const items = [
    ["Total pemasukan", rp(s.pemasukan)], ["Total pengeluaran", rp(s.pengeluaran)],
    ["Sisa saldo", rp(s.saldo)], ["Sisa anggaran bulanan", rp(s.sisaAnggaran)],
    ["Batas pengeluaran harian", rp(s.batas)], ["Pengeluaran hari ini", rp(s.hariIniKeluar)],
    ["Sisa hari periode", s.sisaHari + " hari"], ["Saldo dana darurat", rp(saldoDarurat())],
    ["Penggunaan anggaran", Math.round(s.persen) + "%"], ["Tagihan belum dibayar", rp(s.belumDibayar)]
  ];
  $("#ledger").innerHTML = items.map(([k, v]) => `<div><dt>${k}</dt><dd class="${v.startsWith("-") ? "over" : ""}">${v}</dd></div>`).join("");

  const recent = [...data.tx].sort(terbaru).slice(0, 5);
  $("#recent").innerHTML = recent.map(barisTx).join("") || `<li>${kosongHtml("receipt", "Belum ada transaksi. Tekan tombol tambah untuk mencatat yang pertama.")}</li>`;

  grafikAlokasi(s);
  grafikHarian(hari);
  grafikBanding("c-banding");
  grafikDarurat("c-darurat");
}

function renderTransaksi() {
  const f = $("#filters");
  const pilih = f.kategori.value;
  f.kategori.innerHTML = `<option value="">Semua</option><option value="_masuk">Pemasukan</option>`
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
  $("#tx-summary").textContent = `${list.length} transaksi. Keluar ${rp(jumlah(list.filter(t => t.tipe === "keluar")))}, masuk ${rp(jumlah(list.filter(t => t.tipe === "masuk")))}.`;
  $("#tx-list").innerHTML = list.map(barisTx).join("")
    || `<li>${kosongHtml("search-x", data.tx.length ? "Tidak ada transaksi yang cocok dengan filter." : "Belum ada transaksi.")}</li>`;
}

let formKotor = false;  // jangan timpa isian yang sedang diketik
function nilaiFormAnggaran(s) {
  const f = $("#budget-form"), p = s.p;
  if (!formKotor || !f) {
    return {
      mulai: p.mulai, hari: Math.max(1, p.hari || 1), gaji: p.gaji || 0,
      anggaran: p.anggaran || 0, alokasi: p.alokasi || 0, saldoAwal: p.saldoAwal || 0
    };
  }
  return {
    mulai: f.mulai.value || p.mulai,
    hari: Math.max(1, Number(f.hari.value) || p.hari || 1),
    gaji: angka(f.gaji.value),
    anggaran: angka(f.anggaran.value),
    alokasi: angka(f.alokasi.value),
    saldoAwal: angka(f.saldoAwal.value)
  };
}

function buatPanduanAnggaran(s, plan) {
  const tetap = jumlah(s.tetap);
  const masukLain = jumlah(s.masukLain);
  const danaTambahan = plan.saldoAwal + masukLain;
  const totalDana = plan.gaji + danaTambahan;
  const totalRencana = tetap + plan.alokasi + plan.anggaran;
  const sisaGaji = plan.gaji - totalRencana;
  const sisaDana = totalDana - totalRencana;
  const hari = Math.max(1, plan.hari || 1);
  const perHari = Math.floor(plan.anggaran / hari);
  const kurangTarget = Math.max(0, (data.settings.dfTarget || 0) - saldoDarurat());

  const bagianDana = [`gaji ${rp(plan.gaji)}`];
  if (plan.saldoAwal) bagianDana.push(`saldo bawaan ${rp(plan.saldoAwal)}`);
  if (masukLain) bagianDana.push(`pemasukan tambahan ${rp(masukLain)}`);
  const ringkas = `Total dana ${rp(totalDana)} (${bagianDana.join(", ")}) · Total rencana ${rp(totalRencana)} (tetap ${rp(tetap)}, harian ${rp(plan.anggaran)}, darurat ${rp(plan.alokasi)}).`;

  const poin = [], aksi = [];
  let cls = "ok", ikon = "circle-check", judul = "";

  if (totalDana <= 0) {
    cls = "info"; ikon = "info"; judul = "Rencana tetap bisa disimpan";
    poin.push("Belum ada dana tercatat pada periode ini. Anda tetap bebas menyusun rencana sekarang, lalu isi gaji, saldo bawaan, atau pemasukan tambahan saat dana sudah tersedia.");
  } else if (sisaDana < 0) {
    const defisit = -sisaDana;
    cls = "warn"; ikon = "lightbulb";
    judul = `Tetap bisa disimpan — rencana melebihi total dana ${rp(defisit)}`;
    poin.push(`Angka ini tidak dikunci. Jika memang ingin disimpan apa adanya, siapkan dana cadangan atau pemasukan tambahan minimal ${rp(defisit)} agar saldo akhir tidak minus.`);
    if (plan.alokasi > 0) {
      const alokasiBaru = Math.max(0, plan.alokasi - defisit);
      const sisaDef = defisit - (plan.alokasi - alokasiBaru);
      poin.push(sisaDef === 0
        ? `Opsi 1: Sesuaikan sementara alokasi dana darurat dari ${rp(plan.alokasi)} menjadi ${rp(alokasiBaru)} agar rencana kembali pas.`
        : `Opsi 1: Turunkan sementara alokasi dana darurat ke Rp0, lalu tutup sisa ${rp(sisaDef)} dari pos lain atau pemasukan tambahan.`);
      aksi.push({ label: `Atur darurat ${rp(alokasiBaru)}`, field: "alokasi", val: alokasiBaru });
    }
    if (plan.anggaran > 0) {
      const anggaranBaru = Math.max(0, plan.anggaran - defisit);
      const perHariBaru = Math.floor(anggaranBaru / hari);
      const selisihHarian = Math.max(0, perHari - perHariBaru);
      const sisaDef = defisit - (plan.anggaran - anggaranBaru);
      poin.push(sisaDef === 0
        ? `Opsi 2: Atur anggaran harian menjadi ${rp(anggaranBaru)} (sekitar ${rp(perHariBaru)}/hari, turun ${rp(selisihHarian)}/hari dari ${rp(perHari)}/hari).`
        : `Opsi 2: Anggaran harian saja belum cukup menutup selisih; pertimbangkan meninjau juga pengeluaran tetap (${rp(tetap)}).`);
      aksi.push({ label: `Atur harian ${rp(anggaranBaru)}`, field: "anggaran", val: anggaranBaru });
    }
    if (plan.alokasi === 0 && plan.anggaran === 0) {
      poin.push(`Selisih berasal dari pengeluaran tetap (${rp(tetap)}) yang melebihi total dana. Tinjau prioritas atau jadwal pembayaran tagihan tetap.`);
    }
  } else if (sisaGaji < 0) {
    cls = "warn"; ikon = "lightbulb";
    judul = `Melebihi gaji ${rp(-sisaGaji)}, tapi tertutup dana tambahan`;
    poin.push(`Selisih terhadap gaji tertutup oleh saldo bawaan / pemasukan tambahan (${rp(danaTambahan)}). Masih ada sisa dana ${rp(sisaDana)} yang belum dialokasikan.`);
    poin.push("Aman disimpan. Ke depannya, usahakan total rencana rutin tetap di bawah gaji pokok agar tidak terus bergantung pada saldo bawaan.");
  } else {
    judul = sisaDana === 0 ? "Rencana pas dengan total dana" : `Masih ada ${rp(sisaDana)} belum dialokasikan`;
    if (sisaDana > 0) {
      if (kurangTarget > 0) {
        const tambah = Math.min(sisaDana, kurangTarget);
        poin.push(`Target dana darurat masih kurang ${rp(kurangTarget)}. Anda bisa mengarahkan ${tambah === sisaDana ? "seluruh sisa" : rp(tambah)} ke alokasi dana darurat.`);
        aksi.push({ label: "Alokasikan sisa ke darurat", field: "alokasi", val: plan.alokasi + tambah });
      } else {
        poin.push("Target dana darurat sudah tercapai. Sisa dana bisa disimpan sebagai cadangan tak terduga atau tujuan keuangan berikutnya.");
      }
    }
    const pTetap = Math.round(tetap / totalDana * 100);
    const pHarian = Math.round(plan.anggaran / totalDana * 100);
    const pDarurat = Math.round(plan.alokasi / totalDana * 100);
    poin.push(`Komposisi saat ini: tetap ${pTetap}%, harian ${pHarian}% (${rp(perHari)}/hari), dana darurat ${pDarurat}%.`);
    if (pTetap > 50) poin.push("Tagihan tetap di atas 50% total dana—jaga bantalan kas agar lebih leluasa bila ada kebutuhan mendadak.");
    if (plan.alokasi === 0) poin.push("Pertimbangkan menyisihkan 5–10% untuk dana darurat sebagai pengaman awal.");
    else if (pDarurat < 10) poin.push("Sudah rutin menyisihkan dana darurat; jika ada ruang, naikkan bertahap menuju 10–20%.");
    else poin.push(`Alokasi dana darurat (${pDarurat}%) sudah berada di porsi yang sehat.`);
  }
  return { cls, ikon, judul, ringkas, poin, aksi };
}

function tampilkanPanduanAnggaran(s) {
  const anchor = $("#unallocated");
  if (!anchor) return;
  anchor.hidden = true;
  let box = $("#budget-guide");
  if (!box) {
    box = document.createElement("div");
    box.id = "budget-guide";
    anchor.insertAdjacentElement("afterend", box);
  }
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

function renderAnggaran(s) {
  const f = $("#budget-form"), p = s.p;
  if (!formKotor) {
    f.mulai.value = p.mulai;
    f.hari.value = p.hari;
    for (const k of ["gaji", "anggaran", "alokasi", "saldoAwal"]) f[k].value = rp(p[k] || 0);
  }
  tampilkanPanduanAnggaran(s);
  $("#fixed-list").innerHTML = s.tetap.map(x => `<li>
      <input type="checkbox" data-paid="${esc(x.id)}" ${x.dibayar ? "checked" : ""} aria-label="Sudah dibayar: ${esc(x.nama)}">
      <span class="info"><b>${esc(x.nama)}</b><small>${x.dibayar ? "Sudah dibayar" : "Belum dibayar"}</small></span>
      <span class="amt">${rp(x.nominal)}</span>
      <span class="acts">${tombol("edit-fixed", x.id, "pencil", "Edit")}${tombol("del-fixed", x.id, "trash-2", "Hapus")}</span></li>`).join("")
    || `<li>${kosongHtml("receipt", "Belum ada pengeluaran tetap.")}</li>`;
}

function renderDarurat(s) {
  const saldo = saldoDarurat(), target = data.settings.dfTarget || 0;
  const pct = target > 0 ? saldo / target * 100 : 0;
  $("#df-head").innerHTML = `<p class="muted">Saldo saat ini</p><p class="big">${rp(saldo)}</p>
    <div class="bar"><span style="width:${Math.min(100, pct)}%"></span></div>
    <p class="note">${Math.round(pct)}% dari target ${rp(target)}. ${saldo >= target ? "Target tercapai." : `Kurang ${rp(target - saldo)}.`}</p>
    <p class="note muted">Rencana alokasi periode ini ${rp(s.p.alokasi)}, setoran nyata ${rp(s.setor)}. Alokasi tidak dihitung sebagai saldo sampai Anda menyetor.</p>`;
  $("#df-list").innerHTML = [...data.df].sort(terbaru).map(d => `<li>
      <span class="ico"><i data-lucide="${d.tipe === "setor" ? "arrow-down-to-line" : "arrow-up-from-line"}"></i></span>
      <span class="info"><b>${esc(d.keterangan || (d.tipe === "setor" ? "Setoran" : "Penarikan"))}</b><small>${tgl(d.tanggal)}</small></span>
      <span class="amt ${d.tipe === "setor" ? "ok" : "over"}">${d.tipe === "setor" ? "+" : "-"}${rp(d.nominal)}</span>
      <span class="acts">${tombol("edit-df", d.id, "pencil", "Edit")}${tombol("del-df", d.id, "trash-2", "Hapus")}</span></li>`).join("")
    || `<li>${kosongHtml("shield", "Belum ada setoran. Mulai dari nominal kecil.")}</li>`;
  grafikDarurat("c-darurat2");
}

function evaluasi(s) {
  const poin = [];
  const perKat = {};
  s.keluar.forEach(t => { const n = kategori(t.kategori).nama; perKat[n] = (perKat[n] || 0) + t.nominal; });
  const top = Object.entries(perKat).sort((a, b) => b[1] - a[1])[0];
  poin.push(s.sisaAnggaran >= 0 ? `Anggaran harian masih tersisa ${rp(s.sisaAnggaran)} (terpakai ${Math.round(s.persen)}%).`
    : `Anggaran harian terlampaui ${rp(-s.sisaAnggaran)}.`);
  if (top) poin.push(`Pengeluaran terbesar: ${top[0]}, ${rp(top[1])}.`);
  const hariBoros = perHari(s).filter(h => h.tanggal <= hariIni() && h.pakai > h.batas).length;
  poin.push(hariBoros ? `${hariBoros} hari melebihi batas harian.` : "Tidak ada hari yang melebihi batas harian.");
  poin.push(s.setor >= s.p.alokasi ? `Alokasi dana darurat terpenuhi (${rp(s.setor)}).`
    : `Setoran dana darurat kurang ${rp(s.p.alokasi - s.setor)} dari rencana.`);
  const totalDana = (s.p.saldoAwal || 0) + s.pemasukan;
  const selisihRencana = totalDana - (jumlah(s.tetap) + s.p.alokasi + s.p.anggaran);
  if (selisihRencana < 0) poin.push(`Rencana melebihi total dana ${rp(-selisihRencana)}; tetap fleksibel dicatat, pertimbangkan penyesuaian pos atau pemasukan tambahan.`);
  if (s.belumDibayar) poin.push(`Tagihan belum dibayar: ${rp(s.belumDibayar)}.`);
  const urut = periodeUrut(), i = urut.findIndex(x => x.id === s.p.id);
  if (i > 0) {
    const d = s.pengeluaran - hitung(urut[i - 1]).pengeluaran;
    poin.push(d === 0 ? "Total pengeluaran sama dengan periode sebelumnya." : `Total pengeluaran ${d > 0 ? "naik" : "turun"} ${rp(Math.abs(d))} dibanding periode sebelumnya.`);
  }
  return poin;
}

const labelPeriode = p => `${tgl(p.mulai)} sampai ${tgl(hitung(p).akhirRencana)}`;

function renderRiwayat() {
  const urut = periodeUrut().reverse(), aktif = periodeAktif();
  $("#history-list").innerHTML = urut.map(p => {
    const s = hitung(p);
    return `<article class="panel history">
      <div class="panel-head"><h2>${labelPeriode(p)}${p.id === aktif.id ? " (berjalan)" : ""}</h2>
        <button class="btn" data-action="open-report" data-id="${esc(p.id)}">Lihat laporan</button></div>
      <dl>${[["Pemasukan", s.pemasukan], ["Pengeluaran", s.pengeluaran], ["Setoran darurat", s.setor], ["Saldo akhir", s.saldo]]
        .map(([k, v]) => `<div><dt>${k}</dt><dd>${rp(v)}</dd></div>`).join("")}</dl>
      <p class="muted">${evaluasi(s).map(esc).join(" ")}</p></article>`;
  }).join("");
  grafikBanding("c-riwayat");
}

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
  $("#report").innerHTML = `
    <header><div><svg><use href="#logo"/></svg><div><h2>Laporan Keuangan NARALA</h2><p>${labelPeriode(s.p)}</p></div></div>
      <div><p>${esc(user.displayName || user.email)}</p><p>Dicetak ${tgl(hariIni())}</p></div></header>
    <h3>Ringkasan keuangan</h3>
    ${tabel(["Keterangan", "Nominal"], [["Saldo bawaan", rp(s.p.saldoAwal || 0)], ["Total pemasukan", rp(s.pemasukan)], ["Total pengeluaran", rp(s.pengeluaran)],
      ["Setoran dana darurat", rp(s.setor)], ["Penarikan dana darurat", rp(s.tarik)], ["Saldo akhir", rp(s.saldo)]])}
    <h3>Pemasukan</h3>
    ${tabel(["Tanggal", "Keterangan", "Nominal"], [[tgl(s.p.mulai), "Gaji bulanan", rp(s.p.gaji)],
      ...[...s.masukLain].sort(lama).map(t => [tgl(t.tanggal), t.keterangan || "Pemasukan lain", rp(t.nominal)])], s.pemasukan)}
    <h3>Pengeluaran tetap</h3>
    ${tabel(["Keterangan", "Status", "Nominal"], s.tetap.map(x => [x.nama, x.dibayar ? "Dibayar" : "Belum dibayar", rp(x.nominal)]), jumlah(s.tetap))}
    <h3>Transaksi harian</h3>
    ${tabel(["Tanggal", "Kategori", "Keterangan", "Nominal"], [...s.keluar].sort(lama).map(t => [tgl(t.tanggal), kategori(t.kategori).nama, t.keterangan || "", rp(t.nominal)]), s.variabel)}
    <h3>Dana darurat</h3>
    ${tabel(["Tanggal", "Jenis", "Keterangan", "Nominal"], [...s.df].sort(lama).map(d => [tgl(d.tanggal), d.tipe === "setor" ? "Setoran" : "Penarikan", d.keterangan || "", rp(d.nominal)]))}
    <p>Saldo dana darurat di akhir periode: <b>${rp(saldoDarurat(s.p.id === periodeAktif().id ? "9999-12-31" : s.akhirRencana))}</b></p>
    <h3>Sisa anggaran</h3>
    ${tabel(["Keterangan", "Nominal"], [["Anggaran harian", rp(s.anggaran)], ["Terpakai", rp(s.terpakai)], ["Sisa", rp(s.sisaAnggaran)]])}
    <h3>Evaluasi periode</h3><ul>${evaluasi(s).map(x => `<li>${esc(x)}</li>`).join("")}</ul>`;
}

function renderPengaturan() {
  $("#cat-list").innerHTML = [...data.categories].sort((a, b) => a.urut - b.urut).map(c => `<li>
      <span class="ico"><i data-lucide="${esc(c.ikon)}"></i></span>
      <span class="info"><b>${esc(c.nama)}</b><small>${c.harian ? "Mengurangi anggaran harian" : "Di luar anggaran harian"}</small></span>
      <span class="acts">${tombol("edit-cat", c.id, "pencil", "Edit")}</span></li>`).join("");
  const bf = $("#backup-form");
  if (document.activeElement !== bf.url) bf.url.value = data.settings.backupUrl || "";
  const pf = $("#pref-form");
  if (document.activeElement !== pf.tglGajian) pf.tglGajian.value = data.settings.tglGajian || 1;
  $("#account").textContent = `Masuk sebagai ${user.email}`;
  statusBackup();
}

/* ---------- Grafik ---------- */
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
function grafik(id, config, adaData) {
  const canvas = $("#" + id);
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
  const sisa = s.pemasukan - jumlah(s.tetap) - s.p.alokasi - s.anggaran;
  const items = [["Pengeluaran tetap", jumlah(s.tetap), "#2F6B4F"], ["Anggaran harian", s.anggaran, "#A8BFA0"],
    ["Dana darurat", s.p.alokasi, "#C8902F"], ["Belum dialokasikan", Math.max(0, sisa), "#7E8F86"]].filter(i => i[1] > 0);
  grafik("c-alokasi", { type: "doughnut", data: { labels: items.map(i => i[0]),
    datasets: [{ data: items.map(i => i[1]), backgroundColor: items.map(i => i[2]), borderWidth: 2, borderColor: css("--surface") }] } }, items.length > 0);
}
function grafikHarian(hari) {
  const now = hariIni();
  grafik("c-harian", { type: "bar", data: { labels: hari.map(h => tgl(h.tanggal, { day: "numeric", month: "short" })), datasets: [
    { label: "Pengeluaran", data: hari.map(h => h.tanggal > now ? null : h.pakai), backgroundColor: "#5E8C6E", borderRadius: 4 },
    { type: "line", label: "Batas harian", data: hari.map(h => h.tanggal > now ? null : h.batas), borderColor: "#C8902F", backgroundColor: "#C8902F", pointRadius: 2, borderWidth: 2 }
  ] } }, hari.some(h => h.pakai > 0));
}
function grafikBanding(id) {
  const list = periodeUrut().slice(-6).map(p => hitung(p));
  grafik(id, { type: "bar", data: { labels: list.map(s => tgl(s.p.mulai, { day: "numeric", month: "short" })), datasets: [
    { label: "Pemasukan", data: list.map(s => s.pemasukan), backgroundColor: "#2F6B4F", borderRadius: 5, maxBarThickness: 36 },
    { label: "Pengeluaran", data: list.map(s => s.pengeluaran), backgroundColor: "#C9785F", borderRadius: 5, maxBarThickness: 36 }
  ] } }, list.some(s => s.pemasukan || s.pengeluaran));
}
function grafikDarurat(id) {
  const tanggal = [...new Set(data.df.map(d => d.tanggal))].sort();
  grafik(id, { type: "line", data: { labels: tanggal.map(t => tgl(t, { day: "numeric", month: "short" })), datasets: [
    { label: "Saldo dana darurat", data: tanggal.map(t => saldoDarurat(t)), borderColor: "#4C9A70", backgroundColor: "#4C9A7022", fill: true, tension: .25, pointRadius: 3 }
  ] } }, tanggal.length > 0);
}

/* ================= 7. FORM & DIALOG ================= */
const modal = $("#modal");
/* fields: {name, label, type: text|money|date|number|select|check, value, options, optional} */
function bukaForm({ title, note = "", fields, submit = "Simpan", danger = false, onSubmit }) {
  const input = f => {
    if (f.type === "select") return `<select name="${f.name}">${f.options.map(([v, t]) => `<option value="${esc(v)}" ${v === f.value ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
    const req = f.optional ? "" : "required";
    if (f.type === "money") return `<input name="${f.name}" data-money inputmode="numeric" placeholder="Rp0" value="${f.value ? rp(f.value) : ""}" ${req}>`;
    return `<input name="${f.name}" type="${f.type || "text"}" value="${esc(f.value ?? "")}" ${f.type === "number" ? 'min="1" max="62"' : 'maxlength="120"'} ${req}>`;
  };
  modal.innerHTML = `<form method="dialog"><h2>${title}</h2>${note ? `<p class="muted">${note}</p>` : ""}
    ${fields.map(f => f.type === "check"
      ? `<label class="check"><input type="checkbox" name="${f.name}" ${f.value ? "checked" : ""}>${f.label}</label>`
      : `<label data-field="${f.name}">${f.label}${input(f)}</label>`).join("")}
    <div class="row"><button type="button" class="btn" data-close>Batal</button>
    <button class="btn ${danger ? "danger" : "primary"}">${submit}</button></div></form>`;
  const form = $("form", modal);
  $("[data-close]", modal).onclick = () => modal.close();
  form.onsubmit = e => {
    e.preventDefault();
    const v = {};
    for (const f of fields) {
      const el = form.elements[f.name];
      v[f.name] = f.type === "check" ? el.checked : f.type === "money" ? angka(el.value) : f.type === "number" ? Number(el.value) : el.value.trim();
      if (f.type === "money" && !f.optional && v[f.name] <= 0) { toast(`${f.label} harus lebih dari nol.`, true); return el.focus(); }
    }
    if (onSubmit(v) !== false) modal.close();
  };
  modal.showModal();
  return form;
}
const konfirmasi = (title, note, onYes, submit = "Hapus") =>
  bukaForm({ title, note: esc(note), fields: [], submit, danger: true, onSubmit: () => { onYes(); } });

function formTx(t = {}) {
  const kat = [...data.categories].sort((a, b) => a.urut - b.urut).map(c => [c.id, c.nama]);
  const form = bukaForm({
    title: t.id ? "Edit transaksi" : "Catat transaksi",
    fields: [
      { name: "tipe", label: "Jenis", type: "select", value: t.tipe || "keluar", options: [["keluar", "Pengeluaran"], ["masuk", "Pemasukan tambahan (di luar gaji)"]] },
      { name: "nominal", label: "Nominal", type: "money", value: t.nominal },
      { name: "kategori", label: "Kategori", type: "select", value: t.kategori || kat[0]?.[0], options: kat },
      { name: "tanggal", label: "Tanggal", type: "date", value: t.tanggal || hariIni() },
      { name: "keterangan", label: "Keterangan", value: t.keterangan, optional: true },
      { name: "keAnggaran", label: "Tambahkan ke anggaran harian", type: "check", value: t.keAnggaran }
    ],
    onSubmit: v => {
      const masuk = v.tipe === "masuk";
      simpan("tx", t.id || uid(), { tanggal: v.tanggal, nominal: v.nominal, tipe: v.tipe, kategori: masuk ? "" : v.kategori,
        keterangan: v.keterangan, keAnggaran: masuk && v.keAnggaran, dibuat: t.dibuat || Date.now() });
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

function formDarurat(tipe, d = {}) {
  const t = d.tipe || tipe;
  bukaForm({
    title: (d.id ? "Edit " : "") + (t === "setor" ? "Setoran dana darurat" : "Penarikan dana darurat"),
    fields: [
      { name: "nominal", label: "Nominal", type: "money", value: d.nominal ?? (t === "setor" && !d.id ? periodeAktif().alokasi : 0) },
      { name: "tanggal", label: "Tanggal", type: "date", value: d.tanggal || hariIni() },
      { name: "keterangan", label: "Keterangan", value: d.keterangan, optional: true }
    ],
    onSubmit: v => {
      const baru = { id: d.id || uid(), tipe: t, ...v, dibuat: d.dibuat || Date.now() };
      if (!daruratValid([...data.df.filter(x => x.id !== baru.id), baru])) {
        toast("Saldo dana darurat tidak cukup pada tanggal tersebut.", true);
        return false;
      }
      simpan("df", baru.id, tanpaId(baru));
      toast("Dana darurat disimpan.");
    }
  });
}

function formTetap(x = {}) {
  bukaForm({
    title: x.id ? "Edit pengeluaran tetap" : "Tambah pengeluaran tetap",
    fields: [{ name: "nama", label: "Nama", value: x.nama }, { name: "nominal", label: "Nominal", type: "money", value: x.nominal }],
    onSubmit: v => {
      const p = periodeAktif();
      const item = { id: x.id || uid(), nama: v.nama, nominal: v.nominal, dibayar: !!x.dibayar };
      const tetap = x.id ? p.tetap.map(t => t.id === x.id ? item : t) : [...p.tetap, item];
      simpanPeriode({ ...p, tetap });
      toast("Pengeluaran tetap disimpan.");
    }
  });
}

function formKategori(c = {}) {
  const ikon = [["shapes", "Umum"], ["utensils", "Makanan"], ["cup-soda", "Minuman"], ["bus", "Transportasi"], ["shopping-bag", "Belanja"],
    ["house", "Rumah"], ["heart-pulse", "Kesehatan"], ["clapperboard", "Hiburan"], ["graduation-cap", "Pendidikan"], ["gift", "Hadiah"], ["smartphone", "Pulsa"]];
  bukaForm({
    title: c.id ? "Edit kategori" : "Tambah kategori",
    fields: [{ name: "nama", label: "Nama kategori", value: c.nama },
      { name: "ikon", label: "Ikon", type: "select", value: c.ikon || "shapes", options: ikon },
      { name: "harian", label: "Mengurangi anggaran harian", type: "check", value: c.harian ?? true }],
    onSubmit: v => {
      if (data.categories.some(k => k.id !== c.id && k.nama.toLowerCase() === v.nama.toLowerCase())) {
        toast("Nama kategori sudah dipakai.", true);
        return false;
      }
      simpan("categories", c.id || uid(), { ...v, urut: c.urut ?? data.categories.length });
      toast("Kategori disimpan.");
    }
  });
}

function formPeriodeBaru() {
  const lama = periodeAktif();
  const n = data.settings.tglGajian || 1;
  const min = tambahHari(lama.mulai, 1);
  const mulai = hariIni() > min ? hariIni() : min;
  if (mulai > hariIni()) return toast("Periode berjalan baru dimulai hari ini. Periode baru bisa dibuat mulai besok.", true);
  bukaForm({
    title: "Mulai periode baru",
    note: "Periode lama tetap tersimpan. Saldo bawaan dihitung dari sisa saldo sebelum tanggal mulai, kecuali Anda mengisinya sendiri. Dana darurat otomatis terbawa.",
    submit: "Mulai periode",
    fields: [
      { name: "mulai", label: "Tanggal mulai", type: "date", value: mulai },
      { name: "hari", label: "Jumlah hari", type: "number", value: hariSampaiGajian(mulai, n) },
      { name: "gaji", label: "Gaji bulanan", type: "money", value: lama.gaji },
      { name: "anggaran", label: "Anggaran harian (makan dan kebutuhan)", type: "money", value: lama.anggaran },
      { name: "alokasi", label: "Alokasi dana darurat", type: "money", value: lama.alokasi, optional: true },
      { name: "bawa", label: "Bawa sisa saldo ke periode baru", type: "check", value: true }
    ],
    onSubmit: v => {
      if (v.mulai > hariIni()) { toast("Tanggal mulai tidak boleh di masa depan.", true); return false; }
      if (v.mulai <= lama.mulai) { toast("Tanggal mulai harus setelah periode sebelumnya.", true); return false; }
      const { bawa, ...isi } = v;
      const saldoAwal = bawa ? hitung(lama, tambahHari(v.mulai, -1)).saldo : 0;
      simpanPeriode({ id: uid(), ...isi, saldoAwal, tetap: lama.tetap.map(t => ({ ...t, dibayar: false })) });
      formKotor = false;
      toast("Periode baru dimulai.");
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

/* Token login Firebase dikirim ke Apps Script untuk diverifikasi. Tidak ada kata sandi di kode. */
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
      konfirmasi("Timpa backup?", "Data di aplikasi jauh lebih sedikit daripada data di backup. Jika ragu, batalkan lalu gunakan Restore.", () => backup(true, true), "Timpa backup");
    } else toast("Backup gagal: " + e.message, true);
  } finally {
    backupBerjalan = false;
    if (manual) loading(false);
    statusBackup();
  }
}

/* Backup otomatis 5 detik setelah perubahan terakhir. */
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
  konfirmasi("Restore data?", `Backup ${new Date(hasil.waktu).toLocaleString("id-ID")} berisi ${b.periods.length} periode, ${b.tx.length} transaksi, dan ${b.df.length} catatan dana darurat. Seluruh data saat ini diganti. Salinan data sekarang diunduh otomatis sebagai pengaman.`,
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
    /* URL backup yang sedang dipakai dipertahankan. */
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
    if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;  // cegah rumus berbahaya di Excel
    return `"${s.replace(/"/g, '""')}"`;
  };
  unduh(nama, "\uFEFF" + baris.map(r => r.map(sel).join(";")).join("\r\n"), "text/csv;charset=utf-8");
}
function csvPeriode() {
  const s = hitung(data.periods.find(p => p.id === $("#report-period").value));
  const rows = [["Bagian", "Tanggal", "Kategori", "Keterangan", "Nominal", "ID"],
    ["Pemasukan", s.p.mulai, "Gaji", "Gaji bulanan", s.p.gaji, s.p.id],
    ...s.tx.map(t => [t.tipe === "masuk" ? "Pemasukan" : "Pengeluaran", t.tanggal, t.tipe === "masuk" ? "" : kategori(t.kategori).nama, t.keterangan, t.nominal, t.id]),
    ...s.tetap.map(x => [x.dibayar ? "Tetap (dibayar)" : "Tetap (belum dibayar)", "", "", x.nama, x.nominal, x.id]),
    ...s.df.map(d => [d.tipe === "setor" ? "Setoran darurat" : "Penarikan darurat", d.tanggal, "", d.keterangan, d.nominal, d.id])];
  unduhCsv(`narala-periode-${s.p.mulai}.csv`, rows);
  toast("CSV diunduh.");
}
function csvRekap() {
  unduhCsv("narala-rekap.csv", [["Mulai", "Selesai", "Saldo bawaan", "Pemasukan", "Pengeluaran", "Setoran darurat", "Penarikan darurat", "Saldo akhir", "Sisa anggaran"],
    ...periodeUrut().map(p => { const s = hitung(p); return [p.mulai, s.akhirRencana, p.saldoAwal || 0, s.pemasukan, s.pengeluaran, s.setor, s.tarik, s.saldo, s.sisaAnggaran]; })]);
  toast("Rekap diunduh.");
}

/* ================= 10. EVENT & MULAI ================= */
const cari = (key, id) => data[key].find(x => x.id === id);
const AKSI = {
  "add-tx": () => formTx(),
  "edit-tx": id => formTx(cari("tx", id)),
  "del-tx": id => konfirmasi("Hapus transaksi?", "Transaksi yang dihapus tidak bisa dikembalikan.", () => { hapus("tx", id); toast("Transaksi dihapus."); }),
  "add-fixed": () => formTetap(),
  "edit-fixed": id => formTetap(periodeAktif().tetap.find(t => t.id === id)),
  "del-fixed": id => konfirmasi("Hapus pengeluaran tetap?", "Hanya dihapus dari periode berjalan.", () => {
    const p = periodeAktif();
    simpanPeriode({ ...p, tetap: p.tetap.filter(t => t.id !== id) });
    toast("Pengeluaran tetap dihapus.");
  }),
  "df-setor": () => formDarurat("setor"),
  "df-tarik": () => formDarurat("tarik"),
  "edit-df": id => formDarurat(null, cari("df", id)),
  "del-df": id => {
    if (!daruratValid(data.df.filter(x => x.id !== id))) return toast("Tidak bisa dihapus: saldo akan menjadi negatif.", true);
    konfirmasi("Hapus catatan?", "Saldo dana darurat akan dihitung ulang.", () => { hapus("df", id); toast("Catatan dihapus."); });
  },
  "df-target": () => bukaForm({
    title: "Target dana darurat",
    fields: [{ name: "dfTarget", label: "Target", type: "money", value: data.settings.dfTarget },
      { name: "dfAwal", label: "Saldo yang sudah ada sebelum memakai NARALA", type: "money", value: data.settings.dfAwal, optional: true }],
    onSubmit: v => {
      const lama = data.settings.dfAwal;
      data.settings.dfAwal = v.dfAwal;
      const valid = daruratValid(data.df);
      data.settings.dfAwal = lama;
      if (!valid) { toast("Saldo awal terlalu kecil untuk penarikan yang sudah tercatat.", true); return false; }
      simpanSettings(v);
      toast("Target disimpan.");
    }
  }),
  "new-period": () => formPeriodeBaru(),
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
      if (!data.periods.length) return;
      const f = $("#budget-form");
      const field = ap.dataset.applyField;
      if (f?.elements[field]) {
        f.elements[field].value = rp(Number(ap.dataset.applyVal) || 0);
        formKotor = true;
        tampilkanPanduanAnggaran(hitung(periodeAktif()));
        toast("Saran diterapkan ke form. Tekan Simpan anggaran jika sudah sesuai.");
      }
      return;
    }
    const b = e.target.closest("[data-action]");
    if (!b) return;
    if (b.closest("#more")) $("#more").close();
    /* Aksi yang butuh data diabaikan sampai data dimuat. */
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
    if (e.target.id === "report-period") render();
    if (e.target.dataset.paid) {
      const p = periodeAktif();
      simpanPeriode({ ...p, tetap: p.tetap.map(t => t.id === e.target.dataset.paid ? { ...t, dibayar: e.target.checked } : t) });
    }
  });
  $("#filters").addEventListener("reset", () => setTimeout(render));
  $("#budget-form").addEventListener("submit", e => {
    e.preventDefault();
    const f = e.target, p = periodeAktif(), urut = periodeUrut(), sebelum = urut.at(-2);
    const v = { mulai: f.mulai.value, hari: Number(f.hari.value), gaji: angka(f.gaji.value), anggaran: angka(f.anggaran.value),
      alokasi: angka(f.alokasi.value), saldoAwal: angka(f.saldoAwal.value) };
    if (v.mulai > hariIni()) return toast("Tanggal mulai tidak boleh di masa depan.", true);
    if (sebelum && v.mulai <= sebelum.mulai) return toast("Tanggal mulai harus setelah periode sebelumnya.", true);
    if (v.gaji < 0 || v.anggaran < 0 || v.alokasi < 0) return toast("Gaji, anggaran, dan alokasi tidak boleh negatif.", true);
    formKotor = false;
    simpanPeriode({ ...p, ...v });
    const sisaDana = (v.saldoAwal + v.gaji + jumlah(hitung(p).masukLain)) - (jumlah(p.tetap || []) + v.alokasi + v.anggaran);
    toast(sisaDana < 0
      ? `Anggaran disimpan (rencana melebihi dana ${rp(-sisaDana)} — lihat opsi penyesuaian di bawah).`
      : "Anggaran disimpan.");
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
    simpanSettings({ tglGajian: Number(e.target.tglGajian.value) });
    toast("Preferensi disimpan.");
  });
  window.addEventListener("hashchange", pindah);
  window.addEventListener("online", () => { statusSync(); toast("Kembali online."); });
  window.addEventListener("offline", () => { statusSync(); toast("Offline. Perubahan dikirim saat koneksi kembali.", true); });
  /* Segarkan batas harian ketika tanggal berganti. */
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
  if (firebaseConfig.apiKey.startsWith("ISI_")) {
    pesan.textContent = "Konfigurasi Firebase belum diisi. Buka script.js, isi firebaseConfig sesuai panduan, lalu muat ulang.";
    return;
  }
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
