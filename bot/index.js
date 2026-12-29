
import fs from 'fs'
import http from 'http'
import pino from 'pino'
import readline from 'readline'
import { gunzipSync } from 'zlib'

import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  Browsers
} from '@vlyzer/baileys'

import { handle, handleMessageUpdate } from './lib/handler.js'
import { createApiHandler, trackMessage } from './lib/api-server.js'
import { remember } from './lib/cache.js'
import { restoreJadibots } from './lib/jadibot.js'
import { setBaileysProvider } from './lib/baileys-adapter.js'
import { installExtras } from './lib/extras.js'
import { installGroupEvents } from './lib/groupevents.js'

await setBaileysProvider('@vlyzer/baileys')

const noisy = /(Closing session|Closing open session|Opening session|Removing old closed session|Migrating session|Failed to decrypt|Session error|Bad MAC|MessageCounterError|SessionEntry|decryptWithSessions|Decrypted message with)/

for (const k of ['log', 'info', 'warn', 'error', 'debug']) {
  const orig = console[k].bind(console)
  console[k] = (...a) => {
    const first = a[0]
    if (typeof first === 'string' && noisy.test(first)) return
    if (first && typeof first === 'object' && first.constructor?.name === 'SessionEntry') return
    orig(...a)
  }
}

let currentSock = null
let bootedAt = null

const apiHandler = createApiHandler({
  getSock: () => currentSock,
  getStartedAt: () => bootedAt
})

http.createServer(async (req, res) => {
  const handled = await apiHandler(req, res).catch(() => false)
  if (handled) return
  res.writeHead(200)
  res.end('centralvex-bot alive')
}).listen(process.env.PORT || 3000, () => {
  console.log(`🌐 Keep-alive + API dashboard jalan di port ${process.env.PORT || 3000}`)
})

const LOCK = './data/bot.lock'

fs.mkdirSync('./data', { recursive: true })

try {
  const pid = Number(fs.readFileSync(LOCK, 'utf8'))

  if (pid && pid !== process.pid) {
    let alive = false
    try {
      process.kill(pid, 0)
      alive = true
    } catch {}

    if (alive) {
      console.log(`⚠️ Bot sudah jalan (PID ${pid}).`)
      process.exit(1)
    }
  }
} catch {}

fs.writeFileSync(LOCK, String(process.pid))

process.on('exit', () => {
  try {
    fs.unlinkSync(LOCK)
  } catch {}
})

process.on('SIGINT', () => process.exit(0))
process.on('SIGTERM', () => process.exit(0))

const ask = (q) => new Promise(resolve => {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  })

  rl.question(q, answer => {
    rl.close()
    resolve(answer)
  })
})

const tsOf = t =>
  typeof t === 'object' && t
    ? (t.toNumber ? t.toNumber() : Number(t.low))
    : Number(t)

const seen = new Set()

let starting = false
let retry = 0
let sessionRestored = false
let jadibotsRestored = false

async function restoreSession() {
  if (sessionRestored) return
  sessionRestored = true

  if (!process.env.CVX_SESSION) return

  try {
    const raw = process.env.CVX_SESSION.trim()
    const decoded = Buffer.from(
      raw.replace(/^GZIP:/, ''),
      'base64'
    )

    const jsonText = raw.startsWith('GZIP:')
      ? gunzipSync(decoded).toString('utf8')
      : decoded.toString('utf8')

    const sessionFiles = JSON.parse(jsonText)

    if (
      !sessionFiles ||
      typeof sessionFiles !== 'object' ||
      Array.isArray(sessionFiles) ||
      !sessionFiles['creds.json']
    ) {
      throw new Error('format sesi tidak valid atau creds.json tidak ada')
    }

    fs.mkdirSync('./session', { recursive: true })

    for (const oldName of fs.readdirSync('./session')) {
      if (oldName.endsWith('.json')) {
        fs.unlinkSync(`./session/${oldName}`)
      }
    }

    for (const [name, content] of Object.entries(sessionFiles)) {
      if (
        !/^[a-zA-Z0-9._-]+\.json$/.test(name) ||
        typeof content !== 'string'
      ) {
        throw new Error('isi sesi tidak valid')
      }

      fs.writeFileSync(`./session/${name}`, content)
    }

    console.log(
      `✅ Sesi dipulihkan dari CVX_SESSION (${Object.keys(sessionFiles).length} file)`
    )
  } catch (e) {
    console.log('❌ CVX_SESSION tidak valid:', e.message)
    process.exit(1)
  }
}

function closeSocket(sock) {
  try {
    sock.ev.removeAllListeners()
  } catch {}

  try {
    sock.end(undefined)
  } catch {}
}

async function start() {
  if (starting) return
  starting = true

  try {
    await restoreSession()

    console.log('🔌 Memulai Baileys Elysia...')

    const { state, saveCreds } =
      await useMultiFileAuthState('./session')

    const { version } = await fetchLatestWaWebVersion()

    console.log(
      '[BAILEYS] WA Web version:',
      version.join('.')
    )

    const logger = pino({ level: 'silent' })

    const sock = makeWASocket({
      version,

      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(
          state.keys,
          logger
        )
      },

      logger,
      printQRInTerminal: false,

      browser: Browsers.ubuntu('Chrome'),

      connectTimeoutMs: 60000,
      markOnlineOnConnect: false,
      keepAliveIntervalMs: 10000,
      syncFullHistory: false,
      generateHighQualityLinkPreview: false
    })

    // album, kartu saluran di semua respon, faketyping, serta sambutan/perpisahan/auto-premium grup
    installExtras(sock)
    installGroupEvents(sock)

    let opened = false
    let reconnecting = false

    sock.ev.on('creds.update', saveCreds)

    sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
      if (connection === 'open') {
        opened = true
        retry = 0

        console.log('✅ Bot online — CENTRALVEX')

        currentSock = sock
        if (!bootedAt) bootedAt = Date.now()

        if (!jadibotsRestored) {
          jadibotsRestored = true

          restoreJadibots(
            sock,
            (childSock, childMsg, childOptions) =>
              handle(childSock, childMsg, childOptions)
          ).catch(e => {
            console.log('[jadibot] restore error:', e?.message || e)
          })
        }
      }

      if (connection === 'close') {
        if (reconnecting) return
        reconnecting = true

        const code = lastDisconnect?.error?.output?.statusCode
        const why = String(
          lastDisconnect?.error?.message || ''
        ).slice(0, 100)

        closeSocket(sock)
        currentSock = null
        starting = false

        if (code === DisconnectReason.loggedOut) {
          console.log('❌ WhatsApp logout. Pairing ulang diperlukan.')
          process.exit(1)

        } else if (code === DisconnectReason.connectionReplaced) {
          console.log('❌ Sesi dipakai di tempat lain.')
          process.exit(2)

        } else if (!opened && !state.creds.registered) {
          console.log(
            `❌ Koneksi putus sebelum login (${code || 'unknown'}${why ? ': ' + why : ''}).`
          )
          console.log('🛑 Periksa versi WA Web dan koneksi Railway.')

        } else {
          const wait =
            code === DisconnectReason.restartRequired
              ? 500
              : Math.min(30000, 2000 * 2 ** retry++)

          console.log(
            `Koneksi putus (${code || 'unknown'}${why ? ': ' + why : ''}), menyambung ulang ${Math.round(wait / 1000)}s...`
          )

          setTimeout(() => start(), wait)
        }
      }
    })

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (!['notify', 'append'].includes(type)) return

      for (const m of messages) {
        if (!m.message || m.key.remoteJid === 'status@broadcast') continue

        try {
          remember(m)
        } catch {}

        try {
          trackMessage(sock, m)
        } catch {}

        if (Date.now() / 1000 - tsOf(m.messageTimestamp) > 20) continue

        const id = m.key.remoteJid + m.key.id

        if (seen.has(id)) continue

        seen.add(id)

        if (seen.size > 500) {
          seen.delete(seen.values().next().value)
        }

        try {
          await handle(sock, m)
        } catch (e) {
          const short = String(e?.message || e).split('\n')[0].slice(0, 150)
          console.log('[cvx] error:', short)

          try {
            await sock.sendMessage(
              m.key.remoteJid,
              { text: `❌ Command gagal: ${short}` },
              { quoted: m }
            )
          } catch {}
        }
      }
    })

    sock.ev.on('messages.update', async updates => {
      try {
        await handleMessageUpdate(sock, updates)
      } catch (e) {
        console.log(
          '[cvx] antidelete/edit error:',
          String(e?.message || e).split('\n')[0]
        )
      }
    })

    starting = false

    if (!state.creds.registered) {
      let num = (process.env.CVX_PHONE || '').replace(/\D/g, '')

      if (!num) {
        if (!process.stdin.isTTY) {
          console.log('❌ Belum login dan tidak ada env CVX_PHONE.')
          console.log('Set CVX_PHONE=62xxxxxxxxxx di Railway Variables.')
          return
        }

        num = (
          await ask('Nomor WA bot (contoh 6281234567890): ')
        ).replace(/\D/g, '')
      }

      try {
        await new Promise(resolve => setTimeout(resolve, 2500))

        const code = await sock.requestPairingCode(num)

        console.log(
          '\n📲 KODE PAIRING:',
          code?.match(/.{1,4}/g)?.join('-') || code,
          '\n'
        )

        console.log(
          '⚡ Buka WhatsApp > Perangkat Tertaut > Tautkan dengan nomor telepon.'
        )

      } catch (e) {
        const status =
          e?.output?.statusCode ||
          e?.statusCode ||
          e?.message ||
          'unknown'

        console.log('❌ Gagal meminta kode pairing:', status)
        console.log('🛑 Periksa nomor dan koneksi WhatsApp.')
      }
    }

  } catch (e) {
    starting = false

    const msg = String(e?.message || e)

    console.log('❌ Gagal memulai bot:', msg)

    setTimeout(() => start(), 10000)
  }
}

start()
