# CENTRALVEX BOT (WhatsApp) — by centralvex

Media (premium): .stcaudio (reply video / link) | .download <link> | .mp3 <link> | .brat <teks> | .bratvid <teks> | .stc [teks] (reply foto/video)
Owner: .addprem (62xxx / all di grup) | .undprem | .listprem | .self on/off | .setbanner | .rvo | .stcmode | .update | .restart | .logs

## Deploy di Railway (tanpa Termux, jalan 24 jam)
1. Buat project baru di Railway → Deploy from GitHub repo atau "Empty project" lalu upload lewat Railway CLI / drag folder ini.
2. Di tab Variables, tambahkan:
   - CVX_PHONE = nomor WA bot, contoh 6281234567890
3. Tambahkan Volume (tab Volumes), mount path: /app/session — ini WAJIB, kalau tidak sesi hilang tiap redeploy dan harus pairing ulang.
   Tambahkan Volume kedua untuk /app/data (menyimpan premium list, banner, mode self).
4. Deploy. Buka tab Logs, cari baris "KODE PAIRING: xxxx-xxxx". Masukkan kode itu di WhatsApp bot:
   Perangkat tertaut → Tautkan dengan nomor telepon → masukkan kode.
5. Setelah "✅ Bot online" muncul di log, bot siap. Railway otomatis restart bot kalau crash.

## Lokal / Termux (opsional, kalau tidak pakai Railway)
npm install
npm start        # pairing pertama kali
bash start.sh    # jalan terus-menerus, auto-restart (lihat README lama di repo)

## Owner Function Manager

Commands (owner only):
- Reply to a **plain text message** with `.save <name>` to save it as a reusable text template.
- `.testfunc <name> 62xxxxxxxxxx 1` sends that saved text once to the specified WhatsApp number.
- `.listfunc` lists saved templates.
- `.delfunc <name>` deletes a saved template.

Templates are stored in `data/functions.json`. This feature intentionally stores and sends plain text only; it does not evaluate JavaScript or execute pasted functions. Sending is limited to one message per command.
