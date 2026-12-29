// CENTRALVEX API SERVER
// Jembatan antara dashboard web dan bot WhatsApp (Baileys).
// Semua endpoint butuh header: Authorization: Bearer <CVX_API_TOKEN>

import { URL } from 'url'

const recentChats = new Map() // jid -> { name, last, ts, type }

export function trackMessage(sock, m) {
  try {
    const jid = m.key.remoteJid
    if (!jid || jid === 'status@broadcast') return

    const isGroup = jid.endsWith('@g.us')
    const text =
      m.message?.conversation ||
      m.message?.extendedTextMessage?.text ||
      m.message?.imageMessage?.caption ||
      m.message?.videoMessage?.caption ||
      '[media]'

    const name = isGroup
      ? (sock?.chats?.[jid]?.subject || jid.split('@')[0])
      : (m.pushName || jid.split('@')[0])

    recentChats.set(jid, {
      jid,
      name,
      type: isGroup ? 'Grup' : 'Kontak',
      last: String(text).slice(0, 80),
      ts: Date.now()
    })

    if (recentChats.size > 200) {
      recentChats.delete(recentChats.keys().next().value)
    }
  } catch {}
}

function send(res, status, body) {
  const json = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': process.env.CVX_DASHBOARD_ORIGIN || '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  })
  res.end(json)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', c => { data += c; if (data.length > 1e6) req.destroy() })
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}) } catch (e) { reject(e) }
    })
    req.on('error', reject)
  })
}

function authed(req) {
  const token = process.env.CVX_API_TOKEN
  if (!token) return false // wajib diset, jangan jalan tanpa token
  const header = req.headers['authorization'] || ''
  return header === `Bearer ${token}`
}

// getSock: () => sock saat ini (atau null kalau belum connect)
// getStartedAt: () => timestamp ms sejak bot online
export function createApiHandler({ getSock, getStartedAt }) {
  return async function handleApi(req, res) {
    const url = new URL(req.url, 'http://x')

    if (!url.pathname.startsWith('/api/')) return false // bukan buat kita, lanjut ke handler lain

    if (req.method === 'OPTIONS') { send(res, 204, {}); return true }

    if (!authed(req)) { send(res, 401, { error: 'unauthorized' }); return true }

    const sock = getSock()

    try {
      // --- STATUS ---
      if (url.pathname === '/api/status' && req.method === 'GET') {
        send(res, 200, {
          online: !!sock,
          startedAt: getStartedAt(),
          number: sock?.user?.id?.split(':')[0] || null
        })
        return true
      }

      // --- DAFTAR CHAT (grup asli + kontak dari aktivitas terakhir) ---
      if (url.pathname === '/api/chats' && req.method === 'GET') {
        if (!sock) { send(res, 200, []); return true }

        const groups = await sock.groupFetchAllParticipating().catch(() => ({}))
        const groupList = Object.values(groups).map(g => ({
          jid: g.id,
          name: g.subject,
          type: 'Grup',
          members: g.participants?.length || 0,
          last: ''
        }))

        const contactList = [...recentChats.values()]
          .filter(c => c.type === 'Kontak')
          .sort((a, b) => b.ts - a.ts)
          .slice(0, 30)

        // isi "last" grup dari recentChats kalau ada
        for (const g of groupList) {
          const r = recentChats.get(g.jid)
          if (r) g.last = r.last
        }

        send(res, 200, [...groupList, ...contactList])
        return true
      }

      // --- KIRIM PESAN ---
      if (url.pathname === '/api/send' && req.method === 'POST') {
        if (!sock) { send(res, 503, { error: 'bot belum terhubung' }); return true }

        const body = await readBody(req)
        if (!body.jid || !body.text) {
          send(res, 400, { error: 'jid dan text wajib diisi' }); return true
        }

        await sock.sendMessage(body.jid, { text: String(body.text) })
        send(res, 200, { ok: true })
        return true
      }

      // --- PAIRING (hanya kalau belum login) ---
      if (url.pathname === '/api/pair' && req.method === 'POST') {
        if (!sock) { send(res, 503, { error: 'instance bot belum siap' }); return true }
        if (sock.user) { send(res, 400, { error: 'bot sudah terpasang ke sebuah nomor' }); return true }

        const body = await readBody(req)
        const num = String(body.number || '').replace(/\D/g, '')
        if (!num) { send(res, 400, { error: 'nomor tidak valid' }); return true }

        const code = await sock.requestPairingCode(num)
        send(res, 200, { code })
        return true
      }

      send(res, 404, { error: 'tidak ditemukan' })
      return true
    } catch (e) {
      send(res, 500, { error: String(e?.message || e) })
      return true
    }
  }
}
