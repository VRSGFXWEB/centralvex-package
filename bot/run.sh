#!/data/data/com.termux/files/usr/bin/bash
# Launcher bot: masukin nomor -> dapat kode pairing -> bot online
cd "$(dirname "$0")" || exit 1
mkdir -p data session

if [ ! -d node_modules ]; then
  echo "Modul belum terpasang, install dulu..."
  bash install.sh || exit 1
fi

# sudah login = pairing selesai (bukan sekadar pernah minta kode)
paired() { [ -f session/.baileys-provider ] || { [ -f session/creds.json ] && grep -Eq '"account"|"registered": ?true' session/creds.json; }; }

# cegah Android membekukan Termux (penyebab kode pairing gagal saat pindah ke WhatsApp)
termux-wake-lock 2>/dev/null

# matikan bot lama yang masih jalan (kalau ada) supaya tidak bentrok
stop_old() {
  pkill -f "node index.js" 2>/dev/null
  [ -f data/loop.pid ] && kill "$(cat data/loop.pid)" 2>/dev/null
  rm -f data/loop.pid data/bot.lock
  sleep 2
}

pair_new() {
  stop_old
  rm -rf session && mkdir -p session
  echo
  echo "=== PAIRING BOT BARU ==="
  while true; do
    read -r -p "Nomor WA yang mau jadi bot (contoh 6281234567890): " num
    num=$(echo "$num" | tr -cd '0-9')
    case "$num" in 0*) num="62${num#0}" ;; esac
    if [ ${#num} -ge 8 ] && [ ${#num} -le 15 ]; then break; fi
    echo "Nomor tidak valid, coba lagi."
  done
  export CVX_PHONE="$num"
  echo
  echo "Tunggu kode pairing muncul. Lalu di WhatsApp nomor itu:"
  echo "Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon > masukkan kode"
  echo "(Nomor tadi HARUS nomor akun WhatsApp tempat kode dimasukkan. Masukkan kode secepatnya.)"
  echo
  node index.js
}

if paired; then
  echo "Sesi bot sudah ada."
  echo "1) Jalankan bot (layar ini)"
  echo "2) Jalankan di background (tetap hidup walau Termux ditutup)"
  echo "3) Ganti nomor bot (hapus sesi, pairing ulang)"
  echo "4) Lihat log"
  read -r -p "Pilih [1-4]: " c
  case "$c" in
    2) stop_old
       nohup bash start.sh >/dev/null 2>&1 &
       echo "✅ Jalan di background. Lihat log: tail -f bot.log | Stop: pkill -f 'node index.js'" ;;
    3) pair_new ;;
    4) tail -n 60 -f bot.log ;;
    *) stop_old; node index.js ;;
  esac
else
  pair_new
fi
