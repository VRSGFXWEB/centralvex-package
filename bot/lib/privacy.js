// .c1 on/off : tampil "tidak online" ke orang lain.
// CATATAN JUJUR: centang satu (✓) vs dua (✓✓) ditentukan oleh perangkat PENERIMA, bukan akun kita,
// jadi tidak bisa dipaksa dari bot. Yang bisa diatur lewat Baileys adalah privasi akun:
//   - last seen  -> disembunyikan
//   - status online -> mengikuti last seen (jadi ikut tersembunyi)
//   - centang biru (read receipts) -> dimatikan
// Pengaturan asli disimpan dulu supaya ".c1 off" mengembalikannya persis seperti semula.

import fs from 'fs'

const BACKUP = './data/c1-backup.json'
const short = (e) => String(e?.message || e).split('\n')[0].slice(0, 80)

const readBackup = () => { try { return JSON.parse(fs.readFileSync(BACKUP, 'utf8')) } catch { return null } }
const isOn = () => !!readBackup()

export async function runC1(sock, args, reply, prefix = '.') {
  const sub = (args[0] || '').toLowerCase()
  if (sub !== 'on' && sub !== 'off') {
    return reply(
      `🕶️ *Mode C1* : ${isOn() ? 'ON' : 'OFF'}\n\n` +
      `ON  → last seen & status online disembunyikan, centang biru dimatikan, bot tampil offline.\n` +
      `OFF → semua dikembalikan seperti pengaturan semula.\n\n` +
      `Pakai: ${prefix}c1 on / off\n\n` +
      `ℹ️ Centang 1 vs 2 ditentukan perangkat penerima, jadi tidak bisa dipaksa dari bot. Fitur ini mengatur privasi akun saja.`
    )
  }

  const report = []
  const attempt = async (label, fn) => {
    try { await fn(); report.push(`✅ ${label}`) } catch (e) { report.push(`❌ ${label}: ${short(e)}`) }
  }

  if (sub === 'on') {
    if (!isOn()) {
      try {
        const cur = await sock.fetchPrivacySettings(true)
        fs.mkdirSync('./data', { recursive: true })
        fs.writeFileSync(BACKUP, JSON.stringify({ last: cur?.last || 'all', online: cur?.online || 'all', readreceipts: cur?.readreceipts || 'all' }))
      } catch {
        // gagal membaca pengaturan asli -> simpan nilai bawaan agar ".c1 off" tetap bisa memulihkan
        fs.mkdirSync('./data', { recursive: true })
        fs.writeFileSync(BACKUP, JSON.stringify({ last: 'all', online: 'all', readreceipts: 'all' }))
      }
    }
    await attempt('Last seen disembunyikan', () => sock.updateLastSeenPrivacy('none'))
    await attempt('Status online mengikuti last seen', () => sock.updateOnlinePrivacy('match_last_seen'))
    await attempt('Centang biru dimatikan', () => sock.updateReadReceiptsPrivacy('none'))
    await attempt('Presence: offline', () => sock.sendPresenceUpdate('unavailable'))
    return reply(`🕶️ *C1 ON*\n${report.join('\n')}`)
  }

  const b = readBackup() || { last: 'all', online: 'all', readreceipts: 'all' }
  await attempt(`Last seen → ${b.last}`, () => sock.updateLastSeenPrivacy(b.last))
  await attempt(`Status online → ${b.online}`, () => sock.updateOnlinePrivacy(b.online))
  await attempt(`Centang biru → ${b.readreceipts}`, () => sock.updateReadReceiptsPrivacy(b.readreceipts))
  try { fs.unlinkSync(BACKUP) } catch {}
  return reply(`🕶️ *C1 OFF*\n${report.join('\n')}`)
}
