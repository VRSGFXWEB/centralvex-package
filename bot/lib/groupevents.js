// Fitur grup: welcome, goodbye, auto-premium untuk member baru, dan kick (dengan animasi).
// Perintah dijalankan lewat runGroupCommand() (dipanggil dari handler.js), sedangkan pesan
// otomatis saat orang masuk/keluar dikirim oleh listener dari installGroupEvents().

import fs from 'fs'
import path from 'path'
import config from '../config.js'
import { getDb, saveDb, isPremium, addPremium } from './db.js'
import { isAdminIn } from './commands-loader.js'

const FILE = './data/group-events.json'
const BANNER_DIR = './data/group-banners'
const KICK_GIF = path.resolve('./assets/kick.mp4')
const KICK_STICKER = path.resolve('./assets/kick.webp')

const digits = (j = '') => String(j).split('@')[0].split(':')[0].replace(/\D/g, '')
const short = (e) => String(e?.message || e).split('\n')[0].slice(0, 100)

function readAll() {
  try {
    const v = JSON.parse(fs.readFileSync(FILE, 'utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch { return {} }
}
function writeAll(v) {
  fs.mkdirSync('./data', { recursive: true })
  fs.writeFileSync(FILE, JSON.stringify(v, null, 1))
}
const bannerPath = (groupJid, kind) => path.join(BANNER_DIR, `${digits(groupJid)}-${kind}.jpg`)

// ---------- teks bawaan ----------
const DEFAULT_TEXT = {
  welcome:
    '╭━━━〔 👋 *SELAMAT DATANG* 〕\n' +
    '┃ Halo @user, selamat bergabung di *{group}* ✨\n' +
    '┃ Baca rules di bawah ya, jaga sopan santun,\n' +
    '┃ dan semoga betah bareng kita 🎉\n' +
    '╰━━━━━━━━━━━━━━━━❐',
  goodbye:
    '╭━━━〔 🥀 *SAMPAI JUMPA* 〕\n' +
    '┃ @user telah keluar dari *{group}*.\n' +
    '┃ Terima kasih sudah pernah bersama kita,\n' +
    '┃ semoga sukses selalu 🙏\n' +
    '╰━━━━━━━━━━━━━━━━❐'
}

function render(template, vars) {
  return String(template)
    .replace(/@user/gi, vars.user)
    .replace(/\{group\}/gi, vars.group)
    .replace(/\{desc\}/gi, vars.desc)
    .replace(/\{count\}/gi, vars.count)
}

function buildMessage(kind, cfg, jid, meta) {
  const vars = {
    user: `@${digits(jid)}`,
    group: meta?.subject || 'grup ini',
    desc: (meta?.desc || '').trim() || '-',
    count: String(meta?.participants?.length ?? '-')
  }
  const tpl = cfg.text || DEFAULT_TEXT[kind]
  let text = render(tpl, vars)
  // selamat datang: deskripsi/rules ikut ditampilkan kecuali template sudah memakai {desc}
  if (kind === 'welcome' && !/\{desc\}/i.test(tpl) && vars.desc !== '-') {
    text += `\n\n📜 *DESKRIPSI / RULES*\n${vars.desc}`
  }
  if (kind === 'welcome') text += `\n\n👥 Total member: ${vars.count}`
  return text
}

async function sendEvent(sock, groupJid, jid, kind, cfg, meta) {
  const text = buildMessage(kind, cfg, jid, meta)
  const file = cfg.banner && fs.existsSync(cfg.banner) ? cfg.banner : null
  try {
    if (file) await sock.sendMessage(groupJid, { image: fs.readFileSync(file), caption: text, mentions: [jid] })
    else await sock.sendMessage(groupJid, { text, mentions: [jid] })
  } catch (e) {
    console.log(`[groupevents] kirim ${kind} gagal:`, short(e))
    if (file) await sock.sendMessage(groupJid, { text, mentions: [jid] }).catch(() => {})
  }
}

// ---------- auto premium ----------
function autoPremium(p) {
  const db = getDb()
  const quota = config.addpremDefaultQuota || 10
  // simpan di semua bentuk id yang mungkin dipakai saat orang itu mengirim pesan (nomor & LID)
  const keys = new Set([digits(p.phoneNumber), digits(p.id)].filter(Boolean))
  let added = 0
  for (const k of keys) if (!isPremium(db, k)) { addPremium(db, k, quota); added++ }
  if (added) saveDb(db)
}

// ---------- listener ----------
export function installGroupEvents(sock) {
  sock.ev.on('group-participants.update', async ({ id, participants, action }) => {
    try {
      if (action !== 'add' && action !== 'remove') return
      const all = readAll()
      const cfg = all[id] || {}
      const globalAuto = !!all.__global?.autoaddprem
      const wantEvent = action === 'add' ? cfg.welcome?.on : cfg.goodbye?.on
      // auto-premium: aktif kalau diset di grup ini, atau global (kecuali grup ini sengaja dimatikan)
      const mayAuto = action === 'add' && (cfg.autoaddprem === true || (cfg.autoaddprem !== false && globalAuto))
      if (!wantEvent && !mayAuto) return

      const botIds = [digits(sock.user?.id), digits(sock.user?.lid)].filter(Boolean)
      const list = (participants || []).map(p => (typeof p === 'string' ? { id: p } : p)).filter(p => p?.id)
      const meta = await sock.groupMetadata(id).catch(() => null)
      // mode global hanya berlaku di grup tempat bot menjadi admin
      const autoPrem = mayAuto && (cfg.autoaddprem === true || isAdminIn(meta, [sock.user?.id, sock.user?.lid]))

      for (const p of list) {
        if (botIds.includes(digits(p.id))) continue
        if (action === 'add') {
          if (autoPrem) autoPremium(p)
          if (cfg.welcome?.on) await sendEvent(sock, id, p.id, 'welcome', cfg.welcome, meta)
        } else if (cfg.goodbye?.on) {
          await sendEvent(sock, id, p.id, 'goodbye', cfg.goodbye, meta)
        }
      }
    } catch (e) {
      console.log('[groupevents] error:', short(e))
    }
  })
}

// ---------- perintah ----------
const PLACEHOLDERS = '@user (tag orang), {group} (nama grup), {desc} (deskripsi), {count} (jumlah member)'

// ctx: { sock, m, cmd, args, argText, isOwner, reply, getQuoted, unwrap, dl, mentioned, quotedSender }
export async function runGroupCommand(ctx) {
  const { sock, m, cmd, args, argText, isOwner, reply } = ctx
  if (!m.chat.endsWith('@g.us')) return reply('❌ Perintah ini hanya bisa dipakai di grup.')

  const meta = await sock.groupMetadata(m.chat).catch(() => null)
  const admin = isOwner || isAdminIn(meta, [m.key.participant, m.key.participantAlt])
  if (!admin) return reply('❌ Perintah ini khusus admin grup.')

  if (cmd === 'kick') return runKick(ctx, meta)
  if (cmd === 'autoaddprem' || cmd === 'autoadd') return runAutoPrem(ctx)
  return runSetEvent(ctx)   // setwelcome / setgoodbye
}

async function runAutoPrem({ m, args, reply, isOwner }) {
  const all = readAll()
  const cfg = (all[m.chat] ||= {})
  const quota = config.addpremDefaultQuota || 10
  const first = (args[0] || '').toLowerCase()

  // ".autoadd all on|off" -> semua grup yang botnya admin (khusus owner)
  if (first === 'all' || first === 'semua') {
    if (!isOwner) return reply('❌ Pengaturan untuk semua grup khusus owner.')
    const sub = (args[1] || '').toLowerCase()
    const g = (all.__global ||= {})
    if (sub !== 'on' && sub !== 'off') {
      return reply(`🎁 *Auto Premium (semua grup)*: ${g.autoaddprem ? 'ON' : 'OFF'}\nBerlaku di setiap grup yang botnya menjadi admin.\n\nPakai: ${config.prefix}autoadd all on / off`)
    }
    g.autoaddprem = sub === 'on'
    writeAll(all)
    return reply(g.autoaddprem
      ? `✅ Auto Premium *ON* untuk semua grup yang botnya admin. Member baru otomatis dapat Premium ${quota}x pakai.`
      : '✅ Auto Premium untuk semua grup *OFF* (grup yang diset sendiri tetap mengikuti pengaturannya).')
  }

  if (first !== 'on' && first !== 'off') {
    const state = cfg.autoaddprem === true ? 'ON' : cfg.autoaddprem === false ? 'OFF (sengaja dimatikan)' : `ikut pengaturan semua grup (${all.__global?.autoaddprem ? 'ON' : 'OFF'})`
    return reply(
      `🎁 *Auto Premium* grup ini: ${state}\n` +
      `Member baru yang masuk otomatis dapat Premium ${quota}x pakai.\n\n` +
      `Pakai:\n• ${config.prefix}autoadd on / off  → grup ini\n• ${config.prefix}autoadd all on / off  → semua grup yang botnya admin (owner)`
    )
  }
  cfg.autoaddprem = first === 'on'
  writeAll(all)
  return reply(cfg.autoaddprem
    ? `✅ Auto Premium *ON*. Member baru otomatis dapat Premium ${quota}x pakai.`
    : '✅ Auto Premium *OFF* untuk grup ini.')
}

async function runSetEvent({ sock, m, cmd, args, argText, reply, getQuoted, unwrap, dl }) {
  const kind = cmd === 'setwelcome' ? 'welcome' : 'goodbye'
  const label = kind === 'welcome' ? 'Welcome' : 'Goodbye'
  const all = readAll()
  const cfg = (all[m.chat] ||= {})
  const ev = (cfg[kind] ||= { on: false })
  const sub = (args[0] || '').toLowerCase()

  if (sub === 'on' || sub === 'off') {
    ev.on = sub === 'on'
    writeAll(all)
    return reply(`✅ ${label} *${ev.on ? 'ON' : 'OFF'}*.`)
  }
  if (sub === 'reset') {
    try { if (ev.banner) fs.unlinkSync(ev.banner) } catch {}
    delete cfg[kind]
    writeAll(all)
    return reply(`✅ Pengaturan ${label} dikembalikan ke bawaan (dan dimatikan).`)
  }

  // banner: foto di pesan ini atau foto yang di-reply
  const own = unwrap(m.message)
  const q = getQuoted(m)
  const imgTarget = own?.imageMessage ? { key: m.key, message: own } : (q?.message?.imageMessage ? q : null)
  const text = argText.trim()

  if (!text && !imgTarget) {
    return reply(
      `🎉 *${label}*: ${ev.on ? 'ON' : 'OFF'}\n` +
      `Teks kustom: ${ev.text ? 'ada' : 'bawaan'}\nBanner: ${ev.banner ? 'ada' : 'tidak ada'}\n\n` +
      `Pakai:\n` +
      `• ${config.prefix}${cmd} <teks>  → atur teks\n` +
      `• reply foto + ${config.prefix}${cmd}  → atur banner\n` +
      `• ${config.prefix}${cmd} on / off\n` +
      `• ${config.prefix}${cmd} reset\n\n` +
      `Variabel: ${PLACEHOLDERS}`
    )
  }

  if (imgTarget) {
    try {
      const buf = await dl(sock, imgTarget)
      fs.mkdirSync(BANNER_DIR, { recursive: true })
      const file = bannerPath(m.chat, kind)
      fs.writeFileSync(file, buf)
      ev.banner = file
    } catch (e) {
      return reply('❌ Gagal ambil foto banner: ' + short(e))
    }
  }
  if (text) ev.text = text
  ev.on = true
  writeAll(all)
  return reply(`✅ ${label} diatur dan *ON*.${imgTarget ? '\n🖼️ Banner tersimpan.' : ''}${text ? '\n📝 Teks tersimpan.' : ''}`)
}

async function runKick({ sock, m, args, reply, mentioned = [], quotedSender }, meta) {
  const targets = []
  if (quotedSender) targets.push(quotedSender)
  for (const j of mentioned) if (!targets.includes(j)) targets.push(j)
  if (!targets.length) {
    for (const a of args) {
      const n = a.replace(/\D/g, '')
      if (n.length >= 7) targets.push(`${n}@s.whatsapp.net`)
    }
  }
  if (!targets.length) return reply(`Tag orangnya atau reply pesannya.\nContoh: ${config.prefix}kick @orang`)

  if (!isAdminIn(meta, [sock.user?.id, sock.user?.lid])) return reply('❌ Jadikan bot sebagai admin grup dulu.')

  // jangan pernah menendang bot sendiri atau owner
  const protectedIds = new Set([digits(sock.user?.id), digits(sock.user?.lid), digits(config.owner)].filter(Boolean))
  const valid = targets.filter(j => !protectedIds.has(digits(j)))
  if (!valid.length) return reply('❌ Itu bot/owner, tidak bisa ditendang.')

  const caption = `👢 ${valid.map(j => `@${digits(j)}`).join(', ')} ditendang dari grup!`
  // animasi: config.kickAnimation = 'video' (GIF mp4, bawaan) | 'sticker' (stiker animasi) | 'none'.
  // Kalau satu cara gagal dikirim, otomatis turun ke cara berikutnya, terakhir teks biasa.
  const mode = config.kickAnimation || 'video'
  const sendText = () => sock.sendMessage(m.chat, { text: caption, mentions: valid }, { quoted: m })
  const sendAnim = (async () => {
    if (mode === 'video' && fs.existsSync(KICK_GIF)) {
      try {
        return await sock.sendMessage(m.chat, {
          video: fs.readFileSync(KICK_GIF), mimetype: 'video/mp4', gifPlayback: true, caption, mentions: valid
        }, { quoted: m })
      } catch (e) { console.log('[kick] video gagal, coba stiker:', short(e)) }
    }
    if (mode !== 'none' && fs.existsSync(KICK_STICKER)) {
      try {
        await sock.sendMessage(m.chat, { sticker: fs.readFileSync(KICK_STICKER) }, { quoted: m })
        return await sendText()
      } catch (e) { console.log('[kick] stiker gagal, pakai teks:', short(e)) }
    }
    return sendText()
  })()

  // animasi dan penendangan jalan bersamaan
  const kicks = valid.map(async j => {
    try { await sock.groupParticipantsUpdate(m.chat, [j], 'remove'); return null } catch (e) { return { j, e } }
  })
  const [, ...results] = await Promise.all([sendAnim.catch(e => console.log('[kick] animasi gagal:', short(e))), ...kicks])
  const failed = results.filter(Boolean)
  if (failed.length) {
    await sock.sendMessage(m.chat, {
      text: `⚠️ Gagal menendang: ${failed.map(f => `@${digits(f.j)}`).join(', ')}\n(${short(failed[0].e)})`,
      mentions: failed.map(f => f.j)
    }, { quoted: m })
  }
}
