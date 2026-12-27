# Panduan Konfigurasi NARALA

Isi paket:

| File | Fungsi | Dipasang di |
|---|---|---|
| `index.html`, `style.css`, `script.js` | Aplikasi | Hosting (GitHub Pages / Firebase Hosting) |
| `Code.gs` | Backup dan restore | Google Apps Script |
| `firestore.rules` | Keamanan database | Firebase Console |

## 1. Membuat proyek Firebase

1. Buka https://console.firebase.google.com, klik **Add project** / **Create a project**.
2. Beri nama, misalnya `narala`. Google Analytics boleh dimatikan.
3. Di halaman proyek, klik ikon **Web** (`</>`), beri nama aplikasi, klik **Register app**.
4. Salin objek `firebaseConfig` yang muncul.

## 2. Mengaktifkan Authentication

1. Menu **Build > Authentication > Get started**.
2. Tab **Sign-in method**, pilih **Google**, aktifkan, pilih email dukungan, **Save**.
3. Tab **Settings > Authorized domains > Add domain**: tambahkan `USERNAME.github.io` bila memakai GitHub Pages. `localhost` biasanya sudah ada. Domain Firebase Hosting otomatis terdaftar.

## 3. Mengaktifkan Firestore

1. Menu **Build > Firestore Database > Create database**.
2. Pilih lokasi terdekat (`asia-southeast2`, Jakarta). Lokasi tidak bisa diubah.
3. Pilih **Production mode**.
4. Buka tab **Rules**, hapus isinya, tempel seluruh isi `firestore.rules`, klik **Publish**.

## 4. Memasukkan konfigurasi Firebase

Buka `script.js`, ganti bagian `firebaseConfig` di dekat awal file dengan milik Anda.

`apiKey` Firebase memang boleh berada di frontend. Ia hanya penanda proyek. Data dilindungi oleh login dan Security Rules.

Coba di komputer (Windows CMD, butuh Python):

```bat
cd C:\lokasi\NARALA
python -m http.server 5500
```

Buka `http://localhost:5500`. Jangan membuka `index.html` langsung dengan klik ganda, karena login tidak berjalan pada `file://`.

Saat login pertama, data awal dibuat otomatis dengan periode mulai **hari ini**. Jika gajian Anda sudah lewat, ubah tanggal mulai di halaman **Anggaran**, dan isi tanggal gajian di **Pengaturan**.

## 5. Membuat Google Spreadsheet

1. Buka https://sheets.new, beri nama `NARALA Backup`.
2. Jangan bagikan spreadsheet ini ke publik. Biarkan **Restricted**.

## 6. Memasang Google Apps Script

1. Di spreadsheet: **Extensions > Apps Script**.
2. Hapus isi `Code.gs`, tempel seluruh isi `Code.gs` dari paket ini, **Save**.
3. Klik ikon roda gigi **Project Settings > Script Properties > Add script property**:

| Property | Value |
|---|---|
| `FIREBASE_API_KEY` | nilai `apiKey` Anda |
| `ALLOWED_EMAILS` | email Google Anda (pisahkan dengan koma bila lebih dari satu) |

4. Kembali ke **Editor**, pilih fungsi `setup`, klik **Run**, setujui izin. Lima sheet dibuat: Pengaturan, Anggaran, Transaksi, Dana Darurat, Riwayat Periode.
5. **Deploy > New deployment**, pilih jenis **Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
6. Klik **Deploy**, salin URL yang berakhiran `/exec`.

**Mengapa "Anyone" tetap aman:** pilihan ini hanya membuat alamatnya bisa dipanggil dari browser. Setiap permintaan tanpa token login Firebase yang sah, dari email yang terdaftar di `ALLOWED_EMAILS`, ditolak. Tidak ada kata sandi di kode aplikasi.

Jika `Code.gs` diubah: **Deploy > Manage deployments > Edit > Version: New version > Deploy** agar URL tetap sama.

## 7. Menghubungkan backup

1. Di aplikasi: **Pengaturan > Backup Google Spreadsheet**.
2. Tempel URL `/exec`, klik **Simpan URL**.
3. Klik **Backup sekarang**. Pastikan muncul "Backup berhasil" dan sheet terisi.

Setelah itu backup berjalan otomatis sekitar 5 detik setelah perubahan, selama aplikasi terbuka dan online.

Catatan tentang restore:
- Restore **mengganti** seluruh data dengan isi backup. Salinan JSON data saat ini diunduh otomatis sebelum diganti.
- Yang dipakai untuk restore adalah kolom `json`. Mengubah kolom lain di spreadsheet tidak memengaruhi restore.
- Backup menyimpan satu salinan terbaru, bukan versi bertingkat. Versi lama bisa dilihat lewat **File > Version history** di Google Sheets.

## 8. Deploy

### GitHub Pages

1. Buat repository baru di GitHub, misalnya `narala`.
2. Di Windows CMD:

```bat
cd C:\lokasi\NARALA
git init
git add index.html style.css script.js
git commit -m "NARALA versi pertama"
git branch -M main
git remote add origin https://github.com/USERNAME/narala.git
git push -u origin main
```

3. Di repository: **Settings > Pages > Deploy from a branch > main / (root) > Save**.
4. Buka `https://USERNAME.github.io/narala/`.
5. Pastikan `USERNAME.github.io` sudah ada di Authorized domains (langkah 2).

### Firebase Hosting (alternatif)

Membutuhkan Node.js hanya untuk alat deploy, bukan untuk aplikasi.

```bat
npm install -g firebase-tools
firebase login
cd C:\lokasi\NARALA
firebase init hosting
```

Saat ditanya: pilih proyek Anda, public directory isi `public`, single-page app `No`. Salin `index.html`, `style.css`, `script.js` ke folder `public` (timpa `index.html` bawaan), lalu:

```bat
firebase deploy --only hosting
```

## Cara perhitungan

| Angka | Rumus |
|---|---|
| Batas harian | (sisa anggaran pada awal hari ini) ÷ (sisa hari, termasuk hari ini) |
| Sisa anggaran | anggaran harian + pemasukan yang ditambahkan ke anggaran − pengeluaran berkategori harian |
| Total pemasukan | gaji + pemasukan tambahan |
| Total pengeluaran | tagihan tetap yang sudah dibayar + semua transaksi keluar |
| Sisa saldo | saldo bawaan + pemasukan − pengeluaran − setoran darurat + penarikan darurat |
| Status | Aman di bawah 80% batas, Mendekati 80–100%, Melebihi di atas 100% |

- **Alokasi dana darurat** hanya rencana. Saldo berkurang dan dana darurat bertambah saat Anda menekan **Setor**, sehingga tidak terhitung dua kali.
- **Tagihan tetap** mengurangi saldo setelah dicentang "sudah dibayar".
- **Periode baru** bisa dimulai paling cepat sehari setelah periode berjalan dimulai. Data lama tetap ada di Riwayat.

## Jika bermasalah

| Gejala | Penyebab dan solusi |
|---|---|
| "Konfigurasi Firebase belum diisi" | Isi `firebaseConfig` di `script.js`. |
| `auth/unauthorized-domain` | Tambahkan domain di Authorized domains. |
| "Akses ditolak" | Rules belum di-Publish. |
| "Menyinkronkan" terus | Periksa koneksi, dan pastikan Firestore sudah dibuat. |
| Backup: "Akun ini tidak diizinkan" | Periksa `ALLOWED_EMAILS`. |
| Backup: "Token tidak valid" | `FIREBASE_API_KEY` salah, atau API key dibatasi HTTP referrer di Google Cloud sehingga Apps Script ditolak. |
| Backup gagal tanpa pesan jelas | Deployment harus "Anyone", dan URL berakhiran `/exec`. |
