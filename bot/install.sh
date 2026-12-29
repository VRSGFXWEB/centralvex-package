#!/data/data/com.termux/files/usr/bin/bash
# Install semua kebutuhan bot di Termux (sekali saja)
cd "$(dirname "$0")" || exit 1
echo "📦 Install paket Termux..."
pkg update -y && pkg upgrade -y
pkg install -y nodejs-lts git ffmpeg python make clang || { echo "❌ Gagal install paket"; exit 1; }
termux-setup-storage 2>/dev/null
echo "📦 Install modul bot (agak lama, tunggu)..."
npm install --no-audit --no-fund || { echo "❌ npm install gagal"; exit 1; }
echo "✅ Selesai. Jalankan:  bash run.sh"
