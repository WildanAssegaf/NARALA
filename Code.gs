/**
 * NARALA — backup Google Spreadsheet.
 *
 * Script Properties yang wajib (Project Settings, Script Properties):
 *   FIREBASE_API_KEY : apiKey dari firebaseConfig
 *   ALLOWED_EMAILS   : email Google yang boleh memakai, pisahkan dengan koma
 *
 * Keamanan: setiap permintaan membawa token login Firebase. Token diperiksa ke Google,
 * lalu email dicocokkan dengan ALLOWED_EMAILS. Data dipisah berdasarkan UID.
 */

var SHEETS = {
  pengaturan: { nama: 'Pengaturan', kolom: ['uid', 'id', 'jenis', 'keterangan', 'waktu_backup', 'json'] },
  anggaran:   { nama: 'Anggaran', kolom: ['uid', 'id', 'mulai', 'hari', 'gaji', 'anggaran_harian', 'alokasi_darurat', 'saldo_awal', 'json'] },
  transaksi:  { nama: 'Transaksi', kolom: ['uid', 'id', 'tanggal', 'jenis', 'kategori', 'nominal', 'keterangan', 'json'] },
  darurat:    { nama: 'Dana Darurat', kolom: ['uid', 'id', 'tanggal', 'jenis', 'nominal', 'keterangan', 'json'] },
  riwayat:    { nama: 'Riwayat Periode', kolom: ['uid', 'id', 'mulai', 'akhir', 'pemasukan', 'pengeluaran', 'setoran', 'penarikan', 'saldo'] }
};

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var req = JSON.parse(e.postData.contents);
    var uid = verifikasi_(req.token);
    lock.waitLock(30000);
    if (req.action === 'backup') return balas_({ ok: true, waktu: backup_(uid, req.data, req.force === true) });
    if (req.action === 'restore') return balas_(restore_(uid));
    throw new Error('Aksi tidak dikenal.');
  } catch (err) {
    return balas_({ ok: false, error: String(err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

/** Membuka URL Web App di browser tidak menampilkan data apa pun. */
function doGet() {
  return balas_({ ok: false, error: 'Gunakan aplikasi NARALA.' });
}

/** Jalankan sekali dari editor untuk memberi izin dan membuat sheet. */
function setup() {
  Object.keys(SHEETS).forEach(function (k) { sheet_(SHEETS[k]); });
  UrlFetchApp.fetch('https://www.google.com', { muteHttpExceptions: true });
}

function balas_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function verifikasi_(token) {
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('FIREBASE_API_KEY');
  var allowed = (props.getProperty('ALLOWED_EMAILS') || '').toLowerCase().split(',')
    .map(function (s) { return s.trim(); }).filter(String);
  if (!key || !allowed.length) throw new Error('Script Properties belum lengkap.');
  if (!token) throw new Error('Belum login.');

  var res = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(key), {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ idToken: token }),
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error('Token tidak valid. Keluar lalu masuk lagi.');
  var user = (JSON.parse(res.getContentText()).users || [])[0];
  if (!user || user.disabled || !user.emailVerified || allowed.indexOf(String(user.email).toLowerCase()) < 0) {
    throw new Error('Akun ini tidak diizinkan.');
  }
  return user.localId;
}

function sheet_(def) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(def.nama) || ss.insertSheet(def.nama);
  if (sh.getLastRow() === 0) {
    sh.appendRow(def.kolom);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, def.kolom.length).setFontWeight('bold').setBackground('#12372A').setFontColor('#F6F3E9');
  }
  return sh;
}

function baca_(def) {
  var sh = sheet_(def);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, def.kolom.length).getValues();
}

/** Teks yang diawali = + - @ diberi tanda kutip agar tidak dijalankan sebagai rumus. */
function aman_(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) return "'" + v;
  return v;
}

/** Ganti semua baris milik uid dengan data baru. ID unik mencegah duplikasi. */
function tulis_(def, uid, rows) {
  var sh = sheet_(def);
  var lain = baca_(def).filter(function (r) { return r[0] !== uid; });
  var unik = {};
  rows.forEach(function (r) { unik[r[1]] = r; });
  var semua = lain.concat(Object.keys(unik).map(function (k) { return unik[k]; }))
    .map(function (r) { return r.map(aman_); });
  var lama = sh.getLastRow() - 1;
  if (semua.length) sh.getRange(2, 1, semua.length, def.kolom.length).setValues(semua);
  if (lama > semua.length) sh.getRange(2 + semua.length, 1, lama - semua.length, def.kolom.length).clearContent();
}

function backup_(uid, d, force) {
  if (!d || !d.periods || !d.periods.length || !d.tx || !d.df || !d.categories || !d.settings) {
    throw new Error('Data backup tidak lengkap, dibatalkan.');
  }
  // Pengaman: jangan menimpa backup besar dengan data yang jauh lebih kecil tanpa konfirmasi.
  var milik = function (def) { return baca_(def).filter(function (r) { return r[0] === uid; }).length; };
  var sebelum = milik(SHEETS.transaksi) + milik(SHEETS.darurat);
  if (!force && sebelum > 10 && d.tx.length + d.df.length < sebelum / 2) {
    throw new Error('PERLU_KONFIRMASI: data baru jauh lebih sedikit daripada backup. Tekan Backup sekarang untuk memutuskan.');
  }

  var waktu = new Date().toISOString();
  var j = JSON.stringify;
  tulis_(SHEETS.pengaturan, uid,
    [[uid, 'settings', 'pengaturan', 'Preferensi aplikasi', waktu, j(d.settings)]].concat(
      d.categories.map(function (c) { return [uid, c.id, 'kategori', c.nama, waktu, j(c)]; })));
  tulis_(SHEETS.anggaran, uid, d.periods.map(function (p) {
    return [uid, p.id, p.mulai, p.hari, p.gaji, p.anggaran, p.alokasi, p.saldoAwal || 0, j(p)];
  }));
  tulis_(SHEETS.transaksi, uid, d.tx.map(function (t) {
    return [uid, t.id, t.tanggal, t.tipe, t.namaKategori, t.nominal, t.keterangan, j(t)];
  }));
  tulis_(SHEETS.darurat, uid, d.df.map(function (x) {
    return [uid, x.id, x.tanggal, x.tipe, x.nominal, x.keterangan, j(x)];
  }));
  tulis_(SHEETS.riwayat, uid, (d.ringkasan || []).map(function (r) {
    return [uid, r.id, r.mulai, r.akhir, r.pemasukan, r.pengeluaran, r.setor, r.tarik, r.saldo];
  }));
  SpreadsheetApp.flush();
  return waktu;
}

function restore_(uid) {
  var milik = function (def) { return baca_(def).filter(function (r) { return r[0] === uid; }); };
  var json = function (r) { return JSON.parse(r[r.length - 1]); };
  var peng = milik(SHEETS.pengaturan);
  var induk = peng.filter(function (r) { return r[2] === 'pengaturan'; })[0];
  if (!induk) throw new Error('Belum ada backup untuk akun ini.');
  return {
    ok: true,
    waktu: induk[4] instanceof Date ? induk[4].toISOString() : String(induk[4]),
    data: {
      settings: json(induk),
      categories: peng.filter(function (r) { return r[2] === 'kategori'; }).map(json),
      periods: milik(SHEETS.anggaran).map(json),
      tx: milik(SHEETS.transaksi).map(json),
      df: milik(SHEETS.darurat).map(json)
    }
  };
}
