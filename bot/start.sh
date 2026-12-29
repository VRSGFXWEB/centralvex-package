#!/data/data/com.termux/files/usr/bin/bash
# Jalanin bot terus-menerus di latar belakang. 1 loop saja; kalau sudah jalan, tidak dobel.
# Dibungkus fungsi supaya aman walau file ini ditimpa saat .update
main() {
  cd "$(dirname "$0")" || exit 1
  mkdir -p data
  PIDF=data/loop.pid
  if [ -f "$PIDF" ]; then
    old=$(cat "$PIDF" 2>/dev/null)
    if [ -n "$old" ] && kill -0 "$old" 2>/dev/null; then echo "Bot sudah jalan (PID $old)."; exit 0; fi
    rm -f "$PIDF"
  fi
  if ! ( set -o noclobber; echo $$ > "$PIDF" ) 2>/dev/null; then echo "Bot sedang dinyalakan proses lain."; exit 0; fi
  trap 'rm -f "$PIDF"' EXIT

  # bersihin sisa bot lama, lalu kasih jeda biar WhatsApp melepas koneksi lama
  pm2 kill >/dev/null 2>&1
  pkill -f "node index.js" >/dev/null 2>&1
  sleep "${CVX_START_WAIT:-4}"
  rm -f data/bot.lock
  termux-wake-lock 2>/dev/null
  export CVX_LOOP=1 CVX_LOG="$PWD/bot.log"
  replaced=0
  while true; do
    node index.js >> "$CVX_LOG" 2>&1
    code=$?
    case "$code" in
      1|130|143)   # logout / dihentikan manual
        echo "$(date '+%F %T') bot berhenti (kode $code)" >> "$CVX_LOG"; break ;;
      2)           # sesi sempat dipakai di tempat lain: tunggu lalu coba lagi (maks 4x berturut-turut)
        replaced=$((replaced + 1))
        if [ "$replaced" -ge 4 ]; then
          echo "$(date '+%F %T') sesi terus bentrok, berhenti. Pastikan tidak ada bot lain di sesi yang sama." >> "$CVX_LOG"; break
        fi
        echo "$(date '+%F %T') sesi bentrok ($replaced/4), tunggu ${CVX_REPLACED_WAIT:-30}s..." >> "$CVX_LOG"
        sleep "${CVX_REPLACED_WAIT:-30}" ;;
      *)
        replaced=0
        echo "$(date '+%F %T') restart 3 detik..." >> "$CVX_LOG"
        sleep 3 ;;
    esac
  done
}
main "$@"
exit $?
