import fs from 'fs'
import config from '../config.js'
import { run, tmp, clean } from './media.js'
import { addExif } from './exif.js'
import { findFont } from './font.js'
export { findFont }

// lebar tiap huruf (satuan em) dari tabel cmap + hmtx; null kalau font tidak terbaca
function loadMetrics(file) {
  try {
    const b = fs.readFileSync(file)
    const base = b.toString('ascii', 0, 4) === 'ttcf' ? b.readUInt32BE(12) : 0
    const n = b.readUInt16BE(base + 4)
    const T = {}
    for (let i = 0; i < n; i++) { const r = base + 12 + i * 16; T[b.toString('ascii', r, r + 4)] = b.readUInt32BE(r + 8) }
    const upem = b.readUInt16BE(T.head + 18)
    const nH = b.readUInt16BE(T.hhea + 34)
    const cm = T.cmap, nt = b.readUInt16BE(cm + 2)
    let sub = -1, fmt = 0
    for (let i = 0; i < nt; i++) {
      const pid = b.readUInt16BE(cm + 4 + i * 8), eid = b.readUInt16BE(cm + 6 + i * 8), off = b.readUInt32BE(cm + 8 + i * 8)
      const f = b.readUInt16BE(cm + off)
      if (pid === 3 && eid === 10 && f === 12) { sub = cm + off; fmt = 12; break }
      if (((pid === 3 && eid === 1) || pid === 0) && f === 4 && fmt !== 12) { sub = cm + off; fmt = 4 }
    }
    if (sub < 0) return null
    const gid = (cp) => {
      if (fmt === 12) {
        const ng = b.readUInt32BE(sub + 12)
        for (let i = 0; i < ng; i++) {
          const g = sub + 16 + i * 12, s = b.readUInt32BE(g), e = b.readUInt32BE(g + 4)
          if (cp >= s && cp <= e) return b.readUInt32BE(g + 8) + (cp - s)
        }
        return 0
      }
      if (cp > 0xffff) return 0
      const segX2 = b.readUInt16BE(sub + 6), seg = segX2 / 2
      const endO = sub + 14, startO = endO + segX2 + 2, deltaO = startO + segX2, rangeO = deltaO + segX2
      for (let i = 0; i < seg; i++) {
        if (cp <= b.readUInt16BE(endO + 2 * i)) {
          const start = b.readUInt16BE(startO + 2 * i)
          if (cp < start) return 0
          const delta = b.readInt16BE(deltaO + 2 * i), ro = b.readUInt16BE(rangeO + 2 * i)
          if (ro === 0) return (cp + delta) & 0xffff
          const g = b.readUInt16BE(rangeO + 2 * i + ro + (cp - start) * 2)
          return g ? (g + delta) & 0xffff : 0
        }
      }
      return 0
    }
    const adv = (g) => b.readUInt16BE(T.hmtx + Math.min(g, nH - 1) * 4) / upem
    const cache = new Map()
    return (ch) => {
      if (!cache.has(ch)) cache.set(ch, adv(gid(ch.codePointAt(0))))
      return cache.get(ch)
    }
  } catch { return null }
}

export function buildMeasurer(font) {
  const measure = loadMetrics(font)
  return (s) => (measure ? [...s].reduce((a, c) => a + measure(c), 0) : s.length * 0.56) * 1.04
}

// susun teks ke beberapa baris (kata TIDAK dipotong, kecuali satu kata sendirian > 30 huruf),
// pilih ukuran huruf terbesar yang masih muat di kotak maxW x maxH
export function layout(text, font, { maxW = 460, maxH = 470, minSize = 14, maxSize = 190 } = {}) {
  const em = buildMeasurer(font)
  let words = text.toLowerCase().replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  words = words.flatMap(w => w.length > 30 ? w.match(/.{1,30}/g) : [w])
  const sp = em(' ')
  const ww = words.map(em)
  const total = ww.reduce((a, b) => a + b, 0) + sp * (words.length - 1)
  const minCap = Math.max(...ww)
  let best = null
  for (let i = 0; i <= 60; i++) {
    const cap = minCap + (total - minCap) * (i / 60)
    const lines = []
    let cur = '', curW = 0
    words.forEach((w, k) => {
      if (!cur) { cur = w; curW = ww[k] }
      else if (curW + sp + ww[k] <= cap + 1e-6) { cur += ' ' + w; curW += sp + ww[k] }
      else { lines.push([cur, curW]); cur = w; curW = ww[k] }
    })
    if (cur) lines.push([cur, curW])
    const maxLineW = Math.max(...lines.map(l => l[1]))
    const scale = Math.min(maxW / maxLineW, maxH / (lines.length * 1.2))
    if (!best || scale > best.scale + 1e-6) best = { scale, lines: lines.map(l => l[0]) }
  }
  return { size: Math.max(minSize, Math.min(maxSize, Math.floor(best.scale))), lines: best.lines }
}

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, '\u2019')

const draw = (font, file, size, extra = '') =>
  `drawtext=fontfile='${font}':textfile='${file}':expansion=none:fontsize=${size}:fontcolor=${config.bratColor}:x=26:y=20${extra}`

const drawWord = (font, word, size, x, y, extra = '') =>
  `drawtext=fontfile='${font}':text='${esc(word)}':fontsize=${size}:fontcolor=${config.bratColor}:x=${x}:y=${y}${extra}`

const guard = (e) => {
  if (/drawtext|No such filter|fontconfig|Cannot find font/i.test(e.message)) throw new Error('ffmpeg tanpa drawtext (freetype)')
  throw e
}

// ---------- .brat : stiker teks diam ----------
export async function toBrat(text) {
  const font = findFont()
  if (!font) throw new Error('font tidak ketemu, isi fontFile di config.js')
  const { size, lines } = layout(text, font)
  const tf = tmp('txt'), out = tmp('webp')
  fs.writeFileSync(tf, lines.join('\n'))
  try {
    await run(`ffmpeg -y -f lavfi -i color=c=${config.bratBg}:s=512x512 -vf "${draw(font, tf, size)},gblur=sigma=1.4" -frames:v 1 -c:v libwebp -quality 85 "${out}"`)
  } catch (e) { guard(e) } finally { clean(tf) }
  return addExif(out, { pack: config.packName, author: config.stickerAuthor, emojis: config.bratEmoji })
}

// ---------- .bratvid : sama posisi & ukuran dengan .brat, kata muncul satu-satu di tempatnya (tidak reflow/tidak ke tengah) ----------
export async function toBratVid(text) {
  const font = findFont()
  if (!font) throw new Error('font tidak ketemu, isi fontFile di config.js')
  const { size, lines } = layout(text, font, { maxW: 460, maxH: 470, minSize: 14, maxSize: 150 })
  const em = buildMeasurer(font)
  const lineH = size * 1.2
  const spaceW = em(' ') * size

  // kumpulkan setiap kata + posisi x,y tetap (dari layout akhir yang sama dengan .brat)
  const items = []
  lines.forEach((line, li) => {
    let x = 26
    const y = 20 + li * lineH
    for (const w of line.split(' ')) {
      items.push({ w, x: Math.round(x), y: Math.round(y) })
      x += em(w) * size + spaceW
    }
  })

  const step = 0.45, hold = 1.6
  const total = (items.length * step + hold).toFixed(2)
  const parts = items.map((it, k) => {
    const a = (k * step).toFixed(2)
    return drawWord(font, it.w, size, it.x, it.y, `:enable='gte(t,${a})'`)
  })

  const out = tmp('webp')
  try {
    await run(`ffmpeg -y -f lavfi -i "color=c=${config.bratBg}:s=512x512:r=10:d=${total}" -vf "${parts.join(',')},gblur=sigma=1.4" -c:v libwebp -loop 0 -quality 55 -compression_level 3 "${out}"`)
  } catch (e) { guard(e) }
  return addExif(out, { pack: config.packName, author: config.stickerAuthor, emojis: config.bratEmoji })
}
