// Jalankan ini SETELAH bot berhasil online/login di komputer/HP kamu sendiri
// (bukan di Railway) — pakai: node export-session.js
//
// Script ini membaca semua file sesi di ./session, membungkusnya jadi satu
// teks terkompresi (format persis yang dibaca index.js lewat env CVX_SESSION).
// Kenapa perlu begini: kalau requestPairingCode/koneksi terus gagal (405/428)
// padahal kode & provider sudah benar, itu biasanya BUKAN bug kode — IP
// server cloud (Railway dkk) kemungkinan ditolak WhatsApp di level koneksi.
// Pairing dari jaringan rumah/HP biasanya langsung berhasil; sesi yang sudah
// jadi itu lalu dipindah ke Railway lewat variable CVX_SESSION ini, tanpa
// perlu pairing ulang di cloud.

import fs from 'fs'
import { gzipSync } from 'zlib'

const SESSION_DIR = './session'

if (!fs.existsSync(`${SESSION_DIR}/creds.json`)) {
  console.log(`❌ Belum ada ${SESSION_DIR}/creds.json.`)
  console.log('   Pastikan kamu sudah berhasil pairing & lihat log "✅ Bot online" dulu di komputer/HP ini, baru jalankan script ini.')
  process.exit(1)
}

const files = fs.readdirSync(SESSION_DIR).filter(f => f.endsWith('.json'))
const bundle = {}
for (const f of files) {
  bundle[f] = fs.readFileSync(`${SESSION_DIR}/${f}`, 'utf8')
}

const json = JSON.stringify(bundle)
const gz = gzipSync(Buffer.from(json, 'utf8'))
const value = 'GZIP:' + gz.toString('base64')

console.log(`\n✅ ${files.length} file sesi dibungkus (${(value.length / 1024).toFixed(1)} KB setelah dikompresi).\n`)
console.log('Copy SEMUA teks di bawah ini (satu baris panjang), lalu di Railway:')
console.log('Project → Variables → tambah/ubah variable bernama CVX_SESSION → paste nilainya → Deploy.\n')
console.log('--- CVX_SESSION ---')
console.log(value)
console.log('--- SELESAI ---\n')

// Kalau terlalu panjang buat dipaste manual, simpan juga ke file.
fs.writeFileSync('./cvx-session-value.txt', value)
console.log('(Nilai yang sama juga disimpan ke file ./cvx-session-value.txt kalau lebih gampang di-copy dari situ.)')
