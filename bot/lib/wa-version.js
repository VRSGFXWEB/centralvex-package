// Ambil versi WhatsApp Web terbaru sendiri.
// Penyebab utama error "405: Connection Failure" = versi WA yang dikirim sudah kadaluarsa.
// Urutan: web.whatsapp.com -> repo Baileys -> (gagal semua) undefined = pakai versi bawaan library.
let cached = null

async function getText(url) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124 Safari/537.36' }
  })
  if (!res.ok) throw new Error('HTTP ' + res.status)
  return res.text()
}

const sources = [
  async () => {
    const t = await getText('https://web.whatsapp.com/sw.js')
    const m = t.match(/"client_revision":\s*(\d+)/)
    if (!m) throw new Error('client_revision tidak ketemu')
    return [2, 3000, Number(m[1])]
  },
  async () => {
    const t = await getText('https://raw.githubusercontent.com/WhiskeySockets/Baileys/master/src/Defaults/baileys-version.json')
    const v = JSON.parse(t).version
    if (!Array.isArray(v) || v.length !== 3) throw new Error('format versi salah')
    return v
  }
]

export async function getWaVersion() {
  if (cached) return cached
  for (const src of sources) {
    try { cached = await src(); return cached } catch {}
  }
  return undefined
}
