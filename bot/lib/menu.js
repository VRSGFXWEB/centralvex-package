import fs from 'fs'
import { execFile } from 'child_process'
import config from '../config.js'
import { getDb } from './db.js'

export const BANNER = './data/banner.jpg'
export const BANNER_VIDEO = './data/banner.mp4'   // diisi lewat ".setbanner video" (reply video)

const OWNER_WA = String(
  config.owner || '6285726893424'
).replace(/\D/g, '')

export const menuCategories = [
  [' 👾`𝗠𝗲𝗻𝘂 𝗔𝗶` ', ['menuai']],
  [' 🤖`𝗠𝗲𝗻𝘂 𝗕𝗢𝗧` ', ['menuanime', 'menubot']],
  [' 📁`𝗠𝗲𝗻𝘂 𝗨𝗡𝗗𝗨𝗛` ', ['menumedia', 'menuaudio']],
  [' 🔍`𝗠𝗲𝗻𝘂 𝗣𝗘𝗡𝗖𝗔𝗥𝗜𝗔𝗡` ', ['menusearch']],
  [' 🤣`𝗠𝗲𝗻𝘂 𝗛𝗜𝗕𝗨𝗥𝗔𝗡` ', ['menufun', 'menureaction']],
  [' 🛠️`𝗠𝗲𝗻𝘂 𝗔𝗟𝗔𝗧` ', ['menutools']],
  [' 🎮`𝗠𝗲𝗻𝘂 𝗚𝗔𝗠𝗘` ', ['game', 'slot', 'tictactoe', 'ganteng', 'cantik', 'jodoh', 'tts', 'suit', 'leaderboard']],
  [' 🌐`𝗠𝗲𝗻𝘂 𝗛𝗧𝗠𝗟` ', ['html', 'gtabangkrut', 'htmladd', 'htmldel']],
  [' 👥`𝗠𝗲𝗻𝘂 𝗚𝗥𝗨𝗣` ', ['menugroup']],
  [' 🤖`𝗠𝗲𝗻𝘂 𝗝𝗔𝗗𝗜𝗕𝗢𝗧` ', ['jadibot']],
  [' ⬇️`𝗗𝗢𝗪𝗡𝗟𝗢𝗔𝗗𝗘𝗥` ', ['downloader', 'play', 'music']],
  [' 🛡️`𝗠𝗲𝗻𝘂 𝗔𝗗𝗠𝗜𝗡` ', ['adminmenu', 'kick', 'setwelcome', 'setgoodbye', 'autoadd']],
  [' 👑`𝗠𝗲𝗻𝘂 𝗢𝗪𝗡𝗘𝗥` ', ['menuowner', 'setbanner', 'setmenu', 'allmenu']]
]

function formatUptime(seconds = process.uptime()) {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)

  return `${h} Jam ${m} Menit ${s} Detik`
}


export function getMenuText({
  pushname = 'User',
  prefix = config.prefix || '.',
  uptime = process.uptime(),
  totalFeatures = 0,
  status = 'User',
  mode = 'Public',
  mentionTag = '',        // teks tag (nomor) kalau pesan dikirim dengan mentions
  withTitle = true,       // baris judul "Cench Bot" (dimatikan kalau judul sudah ada di header tombol)
  showCategories = true,  // daftar kategori (dimatikan di menu tombol karena ada di pilihan "Pilih Menu")
  extraCategories = []   // kategori tambahan dari .addmenu, format: [[judul, [nama, ...]], ...]
} = {}) {
  let menu = withTitle ? `︎𝗖𝗲𝗻𝗰𝗵 𝗕𝗼𝘁\n` : ''
  menu += `╭━━〔 👋🏼 @${mentionTag || pushname} 〕\n`
  menu += `┃ sᴇʟᴀᴍᴀᴛ ᴅᴀᴛᴀɴɢ ᴅɪ ᴄᴇɴᴄʜ ʙᴏᴛ.\n`
  menu += `╰━━━━━━━━━━━━━━━━━━❐\n`
  menu += `╭━━〔 𝗜𝗡𝗙𝗢 𝗕𝗢𝗧 〕\n`
  menu += `┃ 𝗡𝗮𝗺𝗮 𝗕𝗼𝘁  : Cench Bot\n`
  menu += `┃ 𝗢𝘄𝗻𝗲𝗿     : Centralvex\n`
  menu += `┃ 𝗙𝗶𝘁𝘂𝗿     : ${totalFeatures} perintah\n`
  menu += `┃ 𝗦𝘁𝗮𝘁𝘂𝘀    : ${status}\n`
  menu += `┃ 𝗠𝗼𝗱𝗲      : ${mode}\n`
  menu += `┃ 𝗨𝗽𝘁𝗶𝗺𝗲   : ${formatUptime(uptime)}\n`
  menu += `┗━━━━━━━━━━━━❐\n`

  for (const [name, commands] of (showCategories ? [...menuCategories, ...extraCategories] : [])) {
    const title = name.replace(/[`*]/g, '').trim()

    menu += `┏━ *${title}*\n`

    for (const command of commands) {
      menu += `┃ ${prefix}${command}\n`
    }
  }

  if (showCategories) menu += `┗━━━━━━━━━━━━❐\n`
  menu += `╭━━ 📞 𝗞𝗼𝗻𝘁𝗮𝗸 𝗢𝘄𝗻𝗲𝗿\n`
  menu += `┃ ☁︎𝗧𝗶𝗸𝘁𝗼𝗸 : @surge_𝗎𝗉\n`
  menu += `┗━━━━━━━━━━━━\n`
  menu += `ᴘᴏᴡʀᴇᴅ ʙʏ ᴄᴇɴᴛʀᴀʟᴠᴇx`

  return menu
}

// ---- kartu saluran: link biru "Centralvex • Md" + tombol "Lihat saluran" di bawah pesan ----
export const CHANNEL_URL = 'https://whatsapp.com/channel/0029Vb7AtEHL2AU0IXm9642x'
const CHANNEL_CODE = '0029Vb7AtEHL2AU0IXm9642x'
const CHANNEL_TITLE = 'Centralvex • Md'
let channelJid = null
let channelTriedAt = 0   // lookup yang gagal baru dicoba lagi setelah 5 menit, supaya tidak menahan setiap pesan

// Banner asli bisa besar (ratusan KB sampai MB). Karena kartu saluran ikut di SETIAP respon,
// thumbnail-nya dikecilkan dulu (320px) lewat ffmpeg dan di-cache sampai file banner berubah.
const THUMB_FILE = './data/banner-thumb.jpg'
let thumbCache = { mtime: 0, buf: null }
async function bannerThumb() {
  try {
    if (!fs.existsSync(BANNER)) return null
    const mtime = fs.statSync(BANNER).mtimeMs
    if (thumbCache.buf && thumbCache.mtime === mtime) return thumbCache.buf
    await new Promise((resolve, reject) => execFile(
      'ffmpeg', ['-y', '-i', BANNER, '-vf', 'scale=320:-2', '-frames:v', '1', '-q:v', '6', THUMB_FILE],
      { timeout: 15000 }, (err) => (err ? reject(err) : resolve())
    ))
    thumbCache = { mtime, buf: fs.readFileSync(THUMB_FILE) }
    return thumbCache.buf
  } catch {
    return null   // lebih baik tanpa thumbnail daripada mengirim banner utuh di tiap pesan
  }
}

// Mode kartu saluran (disimpan di db lewat ".channelcard"):
//   off  = tanpa kartu (BAWAAN, supaya pesan bot pasti terkirim normal ke semua orang)
//   link = kartu link biru "Centralvex • Md"
//   full = link + header "diteruskan dari saluran" + tombol "Lihat saluran"
export function channelCardMode() {
  try {
    const v = getDb().channelCard
    if (v === 'full') return 'full'
    if (v === 'link' || v === true) return 'link'   // true = nilai lama dari versi sebelumnya
  } catch {}
  return 'off'
}

export async function channelContext(sock) {
  const mode = channelCardMode()
  if (mode === 'off') return undefined
  try {
    if (mode === 'full' && !channelJid && Date.now() - channelTriedAt > 5 * 60 * 1000) {
      channelTriedAt = Date.now()
      const meta = await sock.newsletterMetadata('invite', CHANNEL_CODE)
      channelJid = meta?.id || null
    }
  } catch (e) {
    console.log('[menu] ambil info saluran gagal:', String(e?.message || e).split('\n')[0])
  }
  const ctx = {
    externalAdReply: {
      title: CHANNEL_TITLE,
      body: 'Klik untuk buka saluran',
      sourceUrl: CHANNEL_URL,
      mediaType: 1,
      showAdAttribution: false,
      renderLargerThumbnail: false
    }
  }
  const thumb = await bannerThumb()
  if (thumb) ctx.externalAdReply.thumbnail = thumb
  if (mode === 'full' && channelJid) {
    ctx.forwardedNewsletterMessageInfo = {
      newsletterJid: channelJid,
      newsletterName: 'Centralvex',
      serverMessageId: 1
    }
  }
  return ctx
}

const digitsOf = (j = '') => String(j).split('@')[0].split(':')[0].replace(/\D/g, '')

// Menu teks (banner + daftar kategori). Dulu sempat memakai pesan tombol (interactive), tapi pesan
// jenis itu dari akun biasa HANYA terlihat di HP pengirim, orang lain tidak melihat apa-apa
// (dan pengiriman tidak pernah error, jadi fallback tidak pernah jalan). Jadi tombol dibuang.
export async function sendMenu(
  sock,
  m,
  pushname = 'User',
  options = {}
) {
  const jid = m?.chat || m?.key?.remoteJid

  if (!jid) return null

  const senderJid = m?.key?.participant || m?.key?.remoteJid
  const text = getMenuText({ pushname, mentionTag: digitsOf(senderJid), ...options })
  const mentions = senderJid ? [senderJid] : []
  const sendOptions = { quoted: m }
  const contextInfo = await channelContext(sock)   // undefined kalau kartu saluran dimatikan (.channelcard off)
  const extra = contextInfo ? { contextInfo } : {}
  let sent = null

  // banner video (kalau diset): dikirim sebagai GIF. Gagal terkirim -> turun ke banner foto / teks.
  if (fs.existsSync(BANNER_VIDEO)) {
    try {
      sent = await sock.sendMessage(
        jid,
        { video: fs.readFileSync(BANNER_VIDEO), mimetype: 'video/mp4', gifPlayback: true, caption: text, mentions },
        sendOptions
      )
    } catch (err) {
      console.error('[MENU VIDEO ERROR]', err?.message || err)
    }
  }

  if (!sent && fs.existsSync(BANNER)) {
    try {
      sent = await sock.sendMessage(
        jid,
        { image: fs.readFileSync(BANNER), caption: text, mentions, ...extra },
        sendOptions
      )
    } catch (err) {
      console.error('[MENU IMAGE ERROR]', err)
    }
  }

  if (!sent) {
    sent = await sock.sendMessage(jid, { text, mentions, ...extra }, sendOptions)
  }

  return sent
}
export const sendMainMenu = sendMenu
