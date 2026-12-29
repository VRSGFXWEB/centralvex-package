// Pembersih teks keluar: dipasang di sock.sendMessage, jadi SEMUA pesan (termasuk dari command yang kodenya
// diacak/obfuscated dan tidak bisa diedit aman) ikut bersih dari:
//   - karakter dekoratif lama:  ⚉  dan  ಠ_ಠ
//   - nama brand lama dalam bentuk apa pun, termasuk huruf fancy (𝙲𝚁𝚈𝚂𝙽𝙾𝚅𝙰, 𝓬𝓻𝔂𝓼𝓷𝓸𝓿𝓪, 𝗖𝗢𝗗𝗬 ...)
//     "<brand> AI" -> "Noir AI", selain itu -> "Cench Bot"

const BRAND = /crys\s*nova(?:x)?(?:\s*ai)?|cody(?:\s*ai)?/gi

export function replaceBrand(text) {
  if (typeof text !== 'string' || text.length < 4) return text
  // peta indeks setelah NFKC (huruf fancy -> huruf biasa) kembali ke posisi karakter asli
  const chars = Array.from(text)
  let norm = ''
  const map = []
  chars.forEach((ch, i) => {
    const n = ch.normalize('NFKC')
    // regex menghitung per code unit UTF-16, jadi peta juga harus per code unit (emoji = 2 unit)
    for (const c of n) { norm += c; for (let k = 0; k < c.length; k++) map.push(i) }
  })
  if (!/crys|cody/i.test(norm)) return text
  const spans = []
  let m
  BRAND.lastIndex = 0
  while ((m = BRAND.exec(norm))) {
    spans.push({ from: map[m.index], to: map[m.index + m[0].length - 1], ai: /ai\s*$/i.test(m[0]) })
    if (m[0].length === 0) BRAND.lastIndex++
  }
  if (!spans.length) return text
  let out = ''
  let pos = 0
  for (const s of spans) {
    if (s.from < pos) continue
    out += chars.slice(pos, s.from).join('') + (s.ai ? 'Noir AI' : 'Cench Bot')
    pos = s.to + 1
  }
  return out + chars.slice(pos).join('')
}

export function cleanText(text) {
  if (typeof text !== 'string' || !text) return text
  let t = text
  t = t.replace(/_\*\s*⚉\s*\*_/g, '').replace(/ಠ_ಠ\s?/g, '').replace(/⚉\s?/g, '')
  t = replaceBrand(t)
  t = t.replace(/✦\s*(Noir AI|Cench Bot)/g, '$1')   // sisa hiasan di depan nama brand
  return t
}

const FIELDS = ['text', 'caption', 'footer', 'title', 'body']

export function cleanContent(content) {
  if (!content || typeof content !== 'object') return content
  let out = content
  for (const f of FIELDS) {
    if (typeof content[f] === 'string') {
      const c = cleanText(content[f])
      if (c !== content[f]) out = out === content ? { ...content, [f]: c } : { ...out, [f]: c }
    }
  }
  return out
}

export function installOutputCleaner(sock) {
  const raw = sock.sendMessage.bind(sock)
  sock.sendMessage = (jid, content, options) => raw(jid, cleanContent(content), options)
}
