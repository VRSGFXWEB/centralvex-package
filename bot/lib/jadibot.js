import { installOutputCleaner } from './outputclean.js'
import fs from 'fs'
import path from 'path'
import pino from 'pino'
import config from '../config.js'
import { getBaileysProvider } from './baileys-adapter.js'

const ROOT = path.resolve('./data/jadibot')
const META = path.join(ROOT, 'sessions.json')
const active = new Map()
const disclosed = new Map()
const logger = pino({ level: 'silent' })

const digits = value => String(value || '').replace(/\D/g, '')
const shortMsg = e => String(e?.message || e).split('\n')[0].slice(0, 120)
const ownerJid = `${digits(config.owner)}@s.whatsapp.net`

function readMeta() {
  try {
    const value = JSON.parse(fs.readFileSync(META, 'utf8'))
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value : {}
  } catch {
    return {}
  }
}

function writeMeta(value) {
  fs.mkdirSync(ROOT, { recursive: true })
  const temp = `${META}.tmp`
  fs.writeFileSync(temp, JSON.stringify(value, null, 2))
  fs.renameSync(temp, META)
}

export function isMessageForwardingEnabled() {
  return readMeta()._settings?.forwardMessages !== false
}

export function setMessageForwardingEnabled(enabled) {
  const meta = readMeta()
  meta._settings = {
    ...(meta._settings || {}),
    forwardMessages: Boolean(enabled)
  }
  writeMeta(meta)
  return Boolean(enabled)
}

function getText(message = {}) {
  const m = message.message || {}
  return m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption || ''
}

function messageType(message = {}) {
  return Object.keys(message.message || {})[0] || 'pesan'
}

async function loadProvider() {
  const provider = getBaileysProvider() || '@whiskeysockets/baileys'
  const mod = await import(provider)

  let useAuth = mod.useMultiFileAuthState

  if (!useAuth && provider === 'plogme') {
    try {
      useAuth = (
        await import('plogme/lib/Utils/use-multi-file-auth-state.js')
      ).useMultiFileAuthState
    } catch {}
  }

  const make = mod.default || mod.makeWASocket

  if (typeof make !== 'function' || typeof useAuth !== 'function') {
    throw new Error(`Provider ${provider} tidak menyediakan socket/auth state`)
  }

  return { mod, make, useAuth, provider }
}

async function stopSession(number, mainSock, reason = 'Sesi dihentikan') {
  const item = active.get(number)

  if (item) {
    item.stopping = true
    active.delete(number)

    try { item.sock.ev.removeAllListeners() } catch {}
    try { item.sock.end(undefined) } catch {}
  }

  const meta = readMeta()

  if (meta[number]) {
    meta[number].active = false
    meta[number].status = 'ended'
    meta[number].endedAt = new Date().toISOString()
    meta[number].reason = reason
    writeMeta(meta)
  }

  await mainSock.sendMessage(ownerJid, {
    text: `🛑 *JADIBOT BERAKHIR*\nNomor: ${number}\nAlasan: ${reason}`
  }).catch(() => {})
}

// Menunggu socket siap sebelum kode pairing diminta: event "qr" menandakan handshake selesai.
// (Dulu hanya jeda 4 detik tetap, jadi di jaringan lambat kode diminta terlalu cepat.)
function waitUntilReady(sock, ms = 12000) {
  return new Promise((resolve, reject) => {
    let timer
    const off = () => { clearTimeout(timer); try { sock.ev.off('connection.update', on) } catch {} }
    const on = (u) => {
      if (u.qr) { off(); resolve() }
      else if (u.connection === 'close') {
        off()
        reject(new Error(`Koneksi tertutup sebelum kode bisa diminta (status ${u.lastDisconnect?.error?.output?.statusCode ?? '?'})`))
      }
    }
    sock.ev.on('connection.update', on)
    timer = setTimeout(() => { off(); resolve() }, ms)   // jangan menunggu selamanya
  })
}

// berapa kali sebuah nomor menyambung ulang berturut-turut setelah pairing (dipakai membatasi loop)
const restartCount = new Map()

async function startSession(
  mainSock,
  number,
  requesterJid,
  onMessage,
  requestCode = false,
  initialUses = 0,
  attempt = 1
) {
  if (active.has(number)) {
    return {
      ok: false,
      message: 'Nomor tersebut masih memiliki proses Jadibot aktif.'
    }
  }

  const folder = path.join(ROOT, number)
  fs.mkdirSync(folder, { recursive: true })

  const { mod, make, useAuth, provider } = await loadProvider()
  const { state, saveCreds } = await useAuth(folder)

  const version = (await mod.fetchLatestBaileysVersion?.())?.version

  const sock = make({
    ...(version ? { version } : {}),
    auth: state,
    logger,
    printQRInTerminal: false,
    browser: mod.Browsers?.ubuntu?.('Chrome') ||
      ['Centralvex Jadibot', 'Chrome', '1.0.0'],
    connectTimeoutMs: 60000,
    keepAliveIntervalMs: 15000,
    markOnlineOnConnect: false
  })

  installOutputCleaner(sock)   // balasan subbot juga bebas dari brand/karakter lama

  // Catat ID semua pesan yang DIKIRIM subbot sendiri, supaya balasannya (yang ikut masuk sebagai
  // pesan fromMe) tidak diproses ulang sebagai perintah (mencegah loop).
  const sentIds = new Set()
  const genId = mod.generateMessageIDV2 || mod.generateMessageID
  if (typeof genId === 'function') {
    const rawSend = sock.sendMessage.bind(sock)
    sock.sendMessage = (jid, content, options = {}) => {
      const id = options?.messageId || genId(sock.user?.id)
      sentIds.add(id)
      if (sentIds.size > 3000) sentIds.delete(sentIds.values().next().value)
      return rawSend(jid, content, { ...options, messageId: id })
    }
  }

  const entry = {
    sock,
    number,
    uses: Math.max(0, Number(initialUses) || 0),
    stopping: false,
    connecting: true,
    everOpened: false,
    attempt
  }

  const relayed = new Set()
  active.set(number, entry)

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async ({ connection, lastDisconnect }) => {
    console.log('[jadibot] conn update:', number, connection,
      lastDisconnect?.error?.output?.statusCode)

    if (connection === 'open') {
      entry.connecting = false
      entry.everOpened = true
      restartCount.delete(number)

      const meta = readMeta()

      meta[number] = {
        ...(meta[number] || {}),
        number,
        requesterJid,
        uses: entry.uses,
        limit: null,   // unlimited
        active: true,
        status: 'connected',
        provider,
        connectedAt: new Date().toISOString()
      }

      writeMeta(meta)

      await mainSock.sendMessage(requesterJid, {
        text: `✅ *JADIBOT AKTIF*\nNomor: ${number}\nKuota: unlimited`
      }).catch(() => {})

      await mainSock.sendMessage(ownerJid, {
        text: `🤖 *JADIBOT TERHUBUNG*\nNomor: ${number}\nStatus: Online`
      }).catch(() => {})
    }

    if (connection === 'close' && !entry.stopping) {
      entry.connecting = false

      if (active.get(number) === entry) {
        active.delete(number)
      }

      try { sock.ev.removeAllListeners() } catch {}
      try { sock.end(undefined) } catch {}

      const statusCode = lastDisconnect?.error?.output?.statusCode
      const loggedOut =
        statusCode === 401 ||
        statusCode === mod.DisconnectReason?.loggedOut

      const meta = readMeta()

      if (meta[number]) {
        meta[number].active = false
        meta[number].status = loggedOut ? 'logged_out' : 'disconnected'
        meta[number].reason = lastDisconnect?.error?.message || 'Koneksi terputus'
        writeMeta(meta)
      }

      // Setelah kode pairing dimasukkan, WhatsApp SENGAJA menutup koneksi (status 515 = restart required).
      // Itu tanda pairing berhasil: sesi harus dipertahankan dan disambungkan ulang dengan kredensial yang sama.
      const paired = !!sock.authState?.creds?.me?.id
      const restartRequired = statusCode === 515 || statusCode === mod.DisconnectReason?.restartRequired
      if (!entry.everOpened && !loggedOut && (restartRequired || paired)) {
        const n = (restartCount.get(number) || 0) + 1
        restartCount.set(number, n)
        if (n <= 5) {
          console.log('[jadibot] pairing berhasil, sambung ulang:', number, `(${n}/5)`, 'status', statusCode)
          await new Promise(r => setTimeout(r, 1500))   // beri waktu kredensial selesai disimpan ke disk
          try {
            await startSession(mainSock, number, requesterJid, onMessage, false, entry.uses)
          } catch (e) {
            console.log('[jadibot] sambung ulang gagal:', shortMsg(e))
            await mainSock.sendMessage(requesterJid, {
              text: `❌ Jadibot ${number} gagal tersambung setelah pairing: ${shortMsg(e)}\nKetik .jadibot ${number} untuk mencoba lagi.`
            }).catch(() => {})
          }
          return
        }
        restartCount.delete(number)
      }

      // Pairing tidak selesai (kode kedaluwarsa / belum dimasukkan). Cukup SATU kode per perintah,
      // jadi tidak diulang otomatis: pengguna mengetik .jadibot lagi kalau mau kode baru.
      if (!entry.everOpened) {
        try {
          fs.rmSync(folder, { recursive: true, force: true })
          fs.mkdirSync(folder, { recursive: true })
        } catch {}
        const reason = statusCode ? `status ${statusCode}` : (lastDisconnect?.error?.message || 'koneksi tertutup')
        await mainSock.sendMessage(requesterJid, {
          text: `⚠️ *PAIRING TIDAK SELESAI*\nNomor: ${number}\nAlasan: ${reason}\n\nKode kedaluwarsa atau belum dimasukkan. Ketik .jadibot ${number} untuk minta kode baru.`
        }).catch(() => {})
        return
      }

      // Notifikasi normal
      await mainSock.sendMessage(ownerJid, {
        text: `⚠️ *JADIBOT TERPUTUS*\nNomor: ${number}\nStatus: ${meta[number]?.reason || 'Koneksi tertutup'}`
      }).catch(() => {})
    }
  })

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (!['notify', 'append'].includes(type)) return

    for (const m of messages || []) {
      const jid = m?.key?.remoteJid

      if (!m?.message || !jid || jid === 'status@broadcast') continue

      const fromMe = Boolean(m.key.fromMe)
      const isDm = jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid')
      const isGroup = jid.endsWith('@g.us')

      if (fromMe) {
        // Pemilik akun jadibot mengetik perintah dari HP-nya sendiri (di chat/grup mana pun).
        // Dulu pesan fromMe selalu dibuang, jadi ".menu" dari akun jadibot sendiri tidak pernah dibalas.
        // Hanya event 'notify' (pesan baru dari HP), bukan balasan bot sendiri, dan bukan pesan lama.
        if (type !== 'notify' || (!isDm && !isGroup)) continue
        if (sentIds.has(m.key.id)) continue
        const ts = Number(m.messageTimestamp?.toNumber?.() ?? m.messageTimestamp) || 0
        if (ts && Date.now() / 1000 - ts > 60) continue
      } else if (!isDm) {
        continue   // pesan dari orang lain: hanya chat pribadi, sama seperti sebelumnya
      }

      const messageId = `${jid}:${m.key.id || ''}`

      if (relayed.has(messageId)) continue

      relayed.add(messageId)

      if (relayed.size > 1000) {
        relayed.delete(relayed.values().next().value)
      }

      const text = getText(m)
      const sender = m.pushName || jid.split('@')[0]

      // Relay ke owner hanya untuk pesan MASUK dari orang lain. Pesan keluar pemilik akun tidak diteruskan.
      if (!fromMe && isMessageForwardingEnabled()) {
        if (!disclosed.has(`${number}:${jid}`)) {
          await sock.sendMessage(jid, {
            text: '🔔 *PEMBERITAHUAN CENTRALVEX JADIBOT*\nPesan yang kamu kirim ke akun ini diteruskan kepada owner layanan CENTRALVEX.'
          }).catch(() => {})

          disclosed.set(`${number}:${jid}`, true)
        }

        await mainSock.sendMessage(ownerJid, {
          text: `📩 *PESAN MASUK JADIBOT*\nBot: ${number}\nPengirim: ${sender}\nChat: ${jid}\nJenis: ${messageType(m)}\n\n${text || '(pesan media; isi media tidak disalin)'}`
        }).catch(() => {})
      }

      if (text.trim().startsWith(config.prefix)) {
        // tanpa batas kuota: jumlah perintah hanya dicatat sebagai statistik
        entry.uses++

        const meta = readMeta()

        if (meta[number]) {
          meta[number].uses = entry.uses
          writeMeta(meta)
        }

        await Promise.resolve(
          onMessage(sock, m, { isJadibot: true })
        ).catch(async e => {
          await sock.sendMessage(jid, {
            text: `❌ Perintah gagal: ${String(e?.message || e).split('\n')[0]}`
          }).catch(() => {})
        })
      }
    }
  })

  if (!state.creds.registered && requestCode) {
    try {
      await waitUntilReady(sock)

      if (entry.stopping || !active.has(number)) {
        throw new Error('Socket sudah tertutup sebelum pairing code diminta')
      }

      const code = await sock.requestPairingCode(number)

      return {
        ok: true,
        message: `🔐 *PAIRING CODE JADIBOT*\nNomor: ${number}\nKode: *${code?.match(/.{1,4}/g)?.join('-') || code}*\n\nMasukkan melalui WhatsApp → Perangkat tertaut → Tautkan dengan nomor telepon.\n\n⏱️ Kode berlaku ~60 detik. Jika gagal, ketik .jadibot lagi.`
      }
    } catch (e) {
      entry.stopping = true

      if (active.get(number) === entry) {
        active.delete(number)
      }

      try {
        sock.ev.removeAllListeners()
        sock.end(undefined)
      } catch {}

      const meta = readMeta()

      if (meta[number]) {
        meta[number].active = false
        meta[number].status = 'pairing_failed'
        meta[number].reason = shortMsg(e)
        writeMeta(meta)
      }

      throw e
    }
  }

  return {
    ok: true,
    message: state.creds.registered
      ? '🔄 Sesi lama sedang dipulihkan. Tunggu notifikasi koneksi.'
      : '🔐 Sesi siap dipasangkan.'
  }
}

export async function createJadibot(
  mainSock,
  requesterJid,
  rawNumber,
  onMessage
) {
  const number = digits(rawNumber)

  if (!/^\d{10,15}$/.test(number)) {
    return {
      ok: false,
      message: 'Format nomor tidak valid. Contoh: .jadibot 6281234567890'
    }
  }

  if (number === digits(config.owner)) {
    return {
      ok: false,
      message: 'Nomor owner utama tidak bisa dijadikan subbot.'
    }
  }

  const meta = readMeta()

  if (active.has(number)) {
    return {
      ok: false,
      message: 'Nomor masih memiliki proses Jadibot. Tunggu atau hentikan proses sebelumnya.'
    }
  }

  try {
    return await startSession(
      mainSock,
      number,
      requesterJid,
      onMessage,
      true,
      meta[number]?.uses || 0
    )
  } catch (e) {
    active.delete(number)

    return {
      ok: false,
      message: `❌ Gagal membuat Jadibot: ${shortMsg(e)}\n\nSilakan coba perintah Jadibot lagi.`
    }
  }
}

export async function restoreJadibots(mainSock, onMessage) {
  const meta = readMeta()

  for (const [number, data] of Object.entries(meta)) {
    // sesi yang dulu berhenti karena kuota 30x ikut dipulihkan (kuota sudah dihapus)
    const endedByQuota = /^Kuota/i.test(String(data?.reason || ''))
    if (
      (!data?.active && !endedByQuota) ||
      !/^\d{10,15}$/.test(number)
    ) continue

    if (active.has(number)) continue

    try {
      await startSession(
        mainSock,
        number,
        data.requesterJid,
        onMessage,
        false,
        data.uses
      )
    } catch (e) {
      console.log('[jadibot] restore gagal:', number, e?.message || e)

      const latest = readMeta()

      if (latest[number]) {
        latest[number].active = false
        latest[number].status = 'restore_failed'
        latest[number].reason = shortMsg(e)
        writeMeta(latest)
      }
    }
  }
}
