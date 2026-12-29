# Centralvex Package

Isi folder ini:
- `bot/`      -> kode bot WhatsApp (deploy ke Railway, jalan 24 jam)
- `dashboard/`-> web control panel (deploy ke Vercel)

## Cara jalanin

### 1. Bot (Railway)
1. Upload isi folder `bot/` ke repo GitHub baru.
2. Buka railway.app -> New Project -> Deploy from GitHub repo -> pilih repo itu.
   (Railway otomatis pakai Dockerfile yang sudah ada di dalamnya.)
3. Di tab Variables, tambahin:
   - `CVX_PHONE` = nomor WA bot, contoh 6281234567890
   - `CVX_API_TOKEN` = string acak panjang bikin sendiri (contoh: buka https://generate-secret.vercel.app/32 lalu salin)
   - `CVX_DASHBOARD_ORIGIN` = isi nanti setelah tahu URL Vercel-nya (boleh kosong dulu)
4. Deploy. Buka tab Logs, kode pairing 8 digit bakal muncul di situ pertama kali
   (atau nanti dipakai lewat dashboard di tab Pairing).
5. Setelah online, catat domain publik Railway-nya, contoh:
   https://nama-project-production.up.railway.app

### 2. Dashboard (Vercel)
1. Upload isi folder `dashboard/` ke repo GitHub lain (atau folder terpisah di repo yang sama).
2. Buka vercel.com -> New Project -> import repo itu. Tidak perlu build command
   apa pun, ini cuma 1 file `index.html` statis.
3. Setelah deploy selesai, buka file `index.html` di editor Vercel (atau edit sebelum upload),
   cari baris:
   ```
   const API_BASE = '';
   const API_TOKEN = '';
   ```
   isi jadi:
   ```
   const API_BASE = 'https://nama-project-production.up.railway.app';
   const API_TOKEN = 'string yang sama persis dengan CVX_API_TOKEN di Railway';
   ```
   lalu redeploy.
4. (opsional tapi disarankan) balik ke Railway, isi `CVX_DASHBOARD_ORIGIN` dengan
   URL Vercel kamu (contoh https://punya-gw.vercel.app) biar cuma domain itu yang boleh akses API.

### Catatan keamanan
Karena `API_TOKEN` ditulis langsung di file HTML statis, siapapun yang buka
"view source" halaman dashboard bisa lihat token itu. Jangan share link
dashboard ke orang lain. Kalau nanti mau lebih aman, token sebaiknya dipindah
ke backend kecil (Vercel Serverless Function) yang nyimpen token di env var,
bukan di file yang dikirim ke browser — bilang aja kalau mau dibikinin begitu.

### Yang sengaja TIDAK dibuatkan
Fitur simpan-dan-tembak fungsi custom ke nomor target (`.save` / `.testfunc`
loop ke nomor luar) di `lib/handler.js` dibiarkan apa adanya dari source asli,
tapi TIDAK dikasih tombol/menu di web ini karena itu pola bug/crash ke nomor
orang lain, bukan fitur kontrol bot biasa.
