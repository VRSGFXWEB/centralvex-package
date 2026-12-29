import fs from 'fs'

const F = './data/db.json'
export const DEF_STC = { fmt: 'ogg', via: 'http', mime: 'mpeg' }
const def = { premium: {}, self: false, stc: DEF_STC, gameStats: {}, reactStickers: {}, antidelete: true, antiedit: true }

// premium disimpan sebagai { "62xxxx": { quota: 10, used: 0 } }
// quota = jatah pemakaian fitur premium untuk nomor itu; habis = 0, tidak bisa pakai fitur premium lagi
function normPremium(p) {
  if (!p) return {}
  if (Array.isArray(p)) {           // migrasi dari format lama (daftar nomor tanpa kuota)
    const o = {}
    for (const n of p) o[n] = { quota: 10, used: 0 }
    return o
  }
  return p
}

export function getDb() {
  try {
    const d = JSON.parse(fs.readFileSync(F, 'utf8'))
    return { ...def, ...d, stc: { ...DEF_STC, ...(d.stc || {}) }, premium: normPremium(d.premium) }
  } catch { return { ...def, premium: {} } }
}

export function saveDb(db) {
  fs.mkdirSync('./data', { recursive: true })
  fs.writeFileSync(F, JSON.stringify(db, null, 1))
}

export function isPremium(db, number) {
  return !!db.premium[number]
}

export function premiumLeft(db, number) {
  const p = db.premium[number]
  return p ? Math.max(0, p.quota - p.used) : 0
}

// set/tambah nomor premium dengan jatah pakai (default dari config kalau tidak diisi)
export function addPremium(db, number, quota) {
  db.premium[number] = { quota, used: 0 }
}

export function removePremium(db, number) {
  delete db.premium[number]
}

// panggil setiap kali nomor premium (bukan owner) berhasil lolos cek izin dan mau pakai 1 fitur
// return false kalau jatahnya sudah habis (fitur tidak dijalankan)
export function usePremium(db, number) {
  const p = db.premium[number]
  if (!p) return false
  if (p.used >= p.quota) return false
  p.used++
  return true
}
