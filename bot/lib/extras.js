// Tambahan yang dipasang ke setiap socket WhatsApp:
//  1) sock.sendAlbumMessage  -> dulu tidak ada ("sock.sendAlbumMessage is not a function" di .wallpaper)
//  2) kartu saluran di SEMUA respon teks/gambar/video (link biru Centralvex • Md + tombol Lihat saluran)
//  3) fake typing yang benar-benar mengirim presence "sedang mengetik"

import { createRequire } from 'module'
import config from '../config.js'
import { channelContext } from './menu.js'
import { installOutputCleaner } from './outputclean.js'

const requireCjs = createRequire(import.meta.url)
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const short = (e) => String(e?.message || e).split('\n')[0].slice(0, 100)

// ---------- 1) album ----------
function installAlbum(sock) {
  if (typeof sock.sendAlbumMessage === 'function') return
  // Format pemanggilan: sendAlbumMessage(jid, [{ type: 'image', image: { url } }, ...], { quoted, text, footer })
  // Dikirim sebagai rangkaian gambar biasa; mengembalikan pesan pertama (ada .key) seperti yang dicek pemanggil.
  sock.sendAlbumMessage = async (jid, items = [], options = {}) => {
    const { quoted, text, footer } = options
    let first = null
    for (let i = 0; i < items.length; i++) {
      const it = items[i] || {}
      const type = it.type === 'video' || it.video ? 'video' : 'image'
      const src = it[type] || it.image
      if (!src) continue
      const media = src.url ? { url: src.url } : src
      const caption = i === 0 ? [text, footer].filter(Boolean).join('\n') : ''
      try {
        const sent = await sock.sendMessage(jid, { [type]: media, caption }, { quoted })
        if (!first) first = sent
      } catch (e) {
        console.log('[album] satu item gagal:', short(e))
      }
      await sleep(350)
    }
    if (!first) throw new Error('semua gambar album gagal dikirim')
    return first
  }
}

// ---------- 2) kartu saluran di setiap respon ----------
function installChannelCard(sock) {
  const rawSend = sock.sendMessage.bind(sock)
  sock.sendMessage = async (jid, content, options) => {
    try {
      const target = String(jid || '')
      if (content && typeof content === 'object' && !target.endsWith('@newsletter') && target !== 'status@broadcast') {
        const blocked = content.react || content.delete || content.edit || content.forward || content.poll ||
          content.interactive || content.sticker || content.audio || content.contacts || content.location ||
          content.richResponse || content.album || content.stickerPack || content.requestPayment
        const textLike = typeof content.text === 'string'
        const mediaCaption = !!content.image   // video/GIF sengaja TIDAK diberi kartu saluran
        if (!blocked && (textLike || mediaCaption) && !content.contextInfo) {
          const ci = await channelContext(sock)
          if (ci) content = { ...content, contextInfo: ci }
        }
      }
    } catch (e) {
      console.log('[channel-card] dilewati:', short(e))
    }
    return rawSend(jid, content, options)
  }
}

// ---------- 3) fake typing ----------
function fakeTypingMode() {
  try {
    const { getVar } = requireCjs('../src/Plugin/configManager')
    const v = getVar('FAKE_TYPING', false)
    if (v === true || ['all', 'true', 'on'].includes(String(v).toLowerCase())) return 'all'
    if (['cmd', 'command', 'commands'].includes(String(v).toLowerCase())) return 'cmd'
  } catch {}
  return 'off'
}

function installFakeTyping(sock) {
  const lastSent = new Map()
  const timers = new Map()

  const type = async (jid) => {
    const now = Date.now()
    if (now - (lastSent.get(jid) || 0) < 3000) return
    lastSent.set(jid, now)
    try { await sock.presenceSubscribe(jid) } catch {}
    try { await sock.sendPresenceUpdate('composing', jid) } catch (e) { return console.log('[faketyping] gagal:', short(e)) }
    clearTimeout(timers.get(jid))
    timers.set(jid, setTimeout(() => sock.sendPresenceUpdate('paused', jid).catch(() => {}), 4000 + Math.floor(Math.random() * 3000)))
  }

  // ada pesan masuk -> bot tampak sedang mengetik
  sock.ev.on('messages.upsert', async ({ messages }) => {
    const mode = fakeTypingMode()
    if (mode === 'off') return
    for (const m of messages || []) {
      const jid = m?.key?.remoteJid
      if (!m?.message || m.key.fromMe || !jid || jid === 'status@broadcast' || jid.endsWith('@newsletter')) continue
      const text = m.message.conversation || m.message.extendedTextMessage?.text || ''
      if (mode === 'cmd' && !String(text).startsWith(config.prefix || '.')) continue
      await type(jid)
    }
  })

  // lawan bicara sedang mengetik -> ikut tampak mengetik
  sock.ev.on('presence.update', async ({ id, presences }) => {
    if (fakeTypingMode() !== 'all') return
    if (!id || id.endsWith('@g.us')) return
    const typing = Object.values(presences || {}).some(p => p?.lastKnownPresence === 'composing')
    if (typing) await type(id)
  })
}

export function installExtras(sock) {
  installOutputCleaner(sock)   // paling awal, supaya semua pesan keluar bersih dari brand/karakter lama
  installAlbum(sock)
  installChannelCard(sock)
  installFakeTyping(sock)
}
