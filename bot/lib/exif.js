import fs from 'fs'

const u24 = (b, off, v) => { b[off] = v & 255; b[off + 1] = (v >> 8) & 255; b[off + 2] = (v >> 16) & 255 }

// ukuran gambar dari webp sederhana (VP8 / VP8L)
function dims(buf, kind) {
  try {
    if (kind === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff]
    const b1 = buf[21], b2 = buf[22], b3 = buf[23], b4 = buf[24]
    return [1 + (b1 | ((b2 & 0x3f) << 8)), 1 + ((b2 >> 6) | (b3 << 2) | ((b4 & 0x0f) << 10))]
  } catch { return [512, 512] }
}

// Tulis info stiker (nama pack • author) ke file webp (animasi maupun diam)
export function addExif(file, { pack, author, emojis = ['🎵'] }) {
  const buf = fs.readFileSync(file)
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return file
  const first = buf.toString('ascii', 12, 16)

  let body
  if (first === 'VP8X') {
    body = Buffer.from(buf.subarray(12))
  } else if (first === 'VP8 ' || first === 'VP8L') {
    const [w, h] = dims(buf, first)
    const vp8x = Buffer.alloc(18)
    vp8x.write('VP8X', 0, 'ascii')
    vp8x.writeUInt32LE(10, 4)
    u24(vp8x, 12, w - 1)
    u24(vp8x, 15, h - 1)
    body = Buffer.concat([vp8x, buf.subarray(12)])
  } else return file

  const json = Buffer.from(JSON.stringify({
    'sticker-pack-id': 'centralvex-' + Date.now(),
    'sticker-pack-name': pack,
    'sticker-pack-publisher': author,
    emojis
  }))
  const head = Buffer.from([0x49,0x49,0x2A,0x00,0x08,0x00,0x00,0x00,0x01,0x00,0x41,0x57,0x07,0x00,0x00,0x00,0x00,0x00,0x16,0x00,0x00,0x00])
  const exif = Buffer.concat([head, json])
  exif.writeUInt32LE(json.length, 14)

  const chunkHead = Buffer.alloc(8)
  chunkHead.write('EXIF', 0, 'ascii')
  chunkHead.writeUInt32LE(exif.length, 4)
  const pad = exif.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)

  body[8] |= 0x08 // flag EXIF di VP8X
  const riff = Buffer.alloc(12)
  riff.write('RIFF', 0, 'ascii')
  riff.write('WEBP', 8, 'ascii')
  const out = Buffer.concat([riff, body, chunkHead, exif, pad])
  out.writeUInt32LE(out.length - 8, 4)
  fs.writeFileSync(file, out)
  return file
}
