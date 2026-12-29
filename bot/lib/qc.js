import fs from 'fs'
import config from '../config.js'
import { run, tmp, clean } from './media.js'
import { addExif } from './exif.js'
import { findFont, findBoldFont } from './font.js'
import { layout, buildMeasurer } from './brat.js'

export const QC_COLORS = { oren: '#FFA23B', putih: '#FFFFFF', hitam: '#202020', abu: '#C7C7C7' }
const textColorFor = (key) => (key === 'hitam' ? 'white' : 'black')

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, '\u2019')

// masker bulat, dipakai buat foto profil
async function circleMask(input, size, out) {
  const vf = `scale=${size}:${size}:force_original_aspect_ratio=increase,crop=${size}:${size},format=rgba,` +
    `geq=r='r(X\\,Y)':g='g(X\\,Y)':b='b(X\\,Y)':a='if(lte(pow(X-${size / 2}\\,2)+pow(Y-${size / 2}\\,2)\\,pow(${size / 2}\\,2))\\,255\\,0)'`
  await run(`ffmpeg -y -i "${input}" -vf "${vf}" -frames:v 1 "${out}"`)
  return out
}

// avatar buatan (huruf depan nama) kalau foto profil tidak ada / tidak boleh diambil
async function placeholderAvatar(name, size, out) {
  const letter = (name || '?').trim()[0]?.toUpperCase() || '?'
  const palette = ['#F08080', '#F4A460', '#9ACD32', '#48C9B0', '#5DADE2', '#AF7AC5', '#F7B2C4']
  const bg = palette[letter.charCodeAt(0) % palette.length]
  const font = findBoldFont()
  const raw = tmp('png')
  await run(`ffmpeg -y -f lavfi -i color=c=${bg.replace('#', '0x')}:s=${size}x${size} -vf "drawtext=fontfile='${font}':text='${esc(letter)}':fontcolor=white:fontsize=${Math.round(size * 0.5)}:x=(w-text_w)/2:y=(h-text_h)/2-4" -frames:v 1 "${raw}"`)
  await circleMask(raw, size, out)
  clean(raw)
  return out
}

async function getAvatar(sock, jid, name, size) {
  const out = tmp('png')
  try {
    const url = await sock.profilePictureUrl(jid, 'image')
    const res = await fetch(url)
    if (!res.ok) throw new Error('no pp')
    const raw = tmp('jpg')
    fs.writeFileSync(raw, Buffer.from(await res.arrayBuffer()))
    await circleMask(raw, size, out)
    clean(raw)
    return out
  } catch {
    return placeholderAvatar(name, size, out)
  }
}

// panel bubble dengan sudut membulat (superellipse) warna sesuai pilihan
async function bubblePanel(w, h, colorKey, out) {
  const color = (QC_COLORS[colorKey] || QC_COLORS[config.qcDefaultColor]).replace('#', '0x')
  const cx = w / 2, cy = h / 2, n = 6
  const vf = `format=rgba,geq=r='r(X\\,Y)':g='g(X\\,Y)':b='b(X\\,Y)':` +
    `a='if(lte(pow(abs(X-${cx})/${cx}\\,${n})+pow(abs(Y-${cy})/${cy}\\,${n})\\,1)\\,255\\,0)'`
  await run(`ffmpeg -y -f lavfi -i color=c=${color}:s=${w}x${h} -vf "${vf}" -frames:v 1 "${out}"`)
  return out
}

// .qc [warna] <pesan> : stiker kutipan ala "quote card" — foto profil + nama + pesan di atas bubble warna
export async function toQc(sock, m, colorKey, text) {
  const font = findFont()
  const boldFont = findBoldFont()
  if (!font) throw new Error('font tidak ketemu, isi fontFile di config.js')

  const name = m.pushName || 'User'
  const jid = m.key.participant || m.key.remoteJid
  const AV = 108
  const W = 460, H = 190
  const panelX = 26, panelY = Math.round((512 - H) / 2)
  const avX = panelX + 18, avY = panelY + Math.round((H - AV) / 2)
  const textX = avX + AV + 20
  const textMaxW = panelX + W - 16 - textX

  const panel = tmp('png')
  const files = [panel]
  const [, avatarFile] = await Promise.all([
    bubblePanel(W, H, colorKey, panel),
    getAvatar(sock, jid, name, AV)
  ])
  files.push(avatarFile)

  const col = textColorFor(colorKey)
  const nameSize = 24
  const { size: msgSize, lines } = layout(text, font, { maxW: textMaxW, maxH: H - nameSize - 36, minSize: 14, maxSize: 34 })
  const nameFile = tmp('txt'), msgFile = tmp('txt')
  fs.writeFileSync(nameFile, name.slice(0, 28))
  fs.writeFileSync(msgFile, lines.join('\n'))
  files.push(nameFile, msgFile)

  const nameY = panelY + 18
  const msgY = nameY + nameSize + 10
  const out = tmp('webp')
  const vf = [
    `color=c=black@0.0:s=512x512[bg]`,
    `[bg][1:v]overlay=${panelX}:${panelY}[a]`,
    `[a][2:v]overlay=${avX}:${avY}[b]`,
    `[b]drawtext=fontfile='${boldFont}':textfile='${nameFile}':fontcolor=${col}:fontsize=${nameSize}:x=${textX}:y=${nameY}[c]`,
    `[c]drawtext=fontfile='${font}':textfile='${msgFile}':expansion=none:fontcolor=${col}:fontsize=${msgSize}:line_spacing=6:x=${textX}:y=${msgY}`
  ].join(';')

  try {
    await run(`ffmpeg -y -f lavfi -i color=black@0.0:s=512x512 -i "${panel}" -i "${avatarFile}" -filter_complex "${vf}" -frames:v 1 -c:v libwebp "${out}"`)
  } finally { clean(...files) }
  return addExif(out, { pack: config.packName, author: config.stickerAuthor, emojis: config.qcEmoji })
}
