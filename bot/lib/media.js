import { exec } from 'child_process'
import { promisify } from 'util'
import fs from 'fs'
import path from 'path'
import os from 'os'
import config from '../config.js'
import { addExif } from './exif.js'
import { findBoldFont } from './font.js'

const execp = promisify(exec)
export async function run(cmd) {
  try { return await execp(cmd, { maxBuffer: 1024 * 1024 * 20 }) }
  catch (e) {
    const lines = String(e.stderr || e.message).trim().split('\n').filter(Boolean)
    // ambil baris error yang paling informatif, bukan baris terakhir yang
    // biasanya cuma "Conversion failed!"
    const cause = lines.find(l => /error|invalid|no such|unable|failed to|does not|not found|unknown/i.test(l) && !/^conversion failed/i.test(l))
      || lines[lines.length - 1] || 'ffmpeg gagal'
    console.log('[cvx] ffmpeg gagal:', lines.slice(-4).join(' | ').slice(0, 400))
    throw new Error('ffmpeg: ' + cause.slice(0, 140))
  }
}
export const tmp = (ext) =>
  path.join(os.tmpdir(), `cvx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`)

export const getUrl = (text = '') => (text.match(/https?:\/\/\S+/i) || [])[0]

export async function downloadVideo(url) {
  const out = tmp('mp4')

  let universalSave
  try {
    ({ universalSave } = await import('social-dl'))
    if (typeof universalSave !== 'function') throw new Error('export tidak ditemukan')
  } catch (e) {
    throw new Error('Fitur download video lagi bermasalah (package social-dl tidak kompatibel): ' + (e?.message || e))
  }

  await universalSave(url, out)
  if (!fs.existsSync(out)) throw new Error('Download gagal')
  return out
}

const dur = (sec) => sec ? `-t ${sec}` : ''

// FORCE SQUARE (center crop) biar gak lonjong
function squareVf(extra = '') {
  return `scale=512:512:force_original_aspect_ratio=increase,crop=512:512,fps=${config.fps},format=rgba${extra}`
}

export async function toStickerWebp(input, sec, quality = config.quality) {
  const out = tmp('webp')
  const vf = squareVf()
  await run(`ffmpeg -y -i "${input}" ${dur(sec)} -vf "${vf}" -an -vcodec libwebp -loop 0 -preset default -quality ${quality} -compression_level 6 "${out}"`)
  return addExif(out, { pack: config.packName, author: config.stickerAuthor, emojis: config.stcEmoji })
}

export async function toAudioMp3(input, sec) {
  const out = tmp('mp3')
  await run(`ffmpeg -y -i "${input}" ${dur(sec)} -vn -acodec libmp3lame -b:a 96k -ar 44100 -ac 1 "${out}"`)
  return out
}

export async function toAudioOgg(input, sec) {
  const out = tmp('ogg')
  await run(`ffmpeg -y -i "${input}" ${dur(sec)} -vn -c:a libopus -b:a 32k -ar 48000 -ac 1 -f ogg "${out}"`)
  return out
}

export async function makeAudio(input, sec) {
  try { return { file: await toAudioOgg(input, sec), mime: 'audio/ogg; codecs=opus', ptt: true } }
  catch { return { file: await toAudioMp3(input, sec), mime: 'audio/mpeg', ptt: false } }
}

function textOverlay(text) {
  if (!text) return ''
  const font = findBoldFont()
  if (!font) throw new Error('font tidak ketemu, isi fontFile di config.js')
  const esc = String(text).slice(0, 60).replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\u2019")
  return `,drawtext=fontfile='${font}':text='${esc}':fontcolor=white:fontsize=46:borderw=4:bordercolor=black:x=(w-text_w)/2:y=(h-text_h)-30:line_spacing=6`
}

export async function toStickerImage(input, text) {
  const out = tmp('webp')
  const vf = 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=rgba' + textOverlay(text)
  await run(`ffmpeg -y -i "${input}" -vf "${vf}" -frames:v 1 -c:v libwebp -quality 75 "${out}"`)
  return addExif(out, { pack: config.packName, author: config.stickerAuthor, emojis: config.stcEmoji })
}

export async function toStickerWebpText(input, sec, text) {
  const out = tmp('webp')
  const vf = squareVf(textOverlay(text))
  await run(`ffmpeg -y -i "${input}" ${dur(sec)} -vf "${vf}" -an -vcodec libwebp -loop 0 -preset default -quality ${Math.min(config.quality, 35)} -compression_level 6 "${out}"`)
  return addExif(out, { pack: config.packName, author: config.stickerAuthor, emojis: config.stcEmoji })
}

export async function getDuration(file) {
  try {
    const { stdout } = await execp(`ffprobe -v error -show_entries format=duration -of csv=p=0 "${file}"`)
    const d = parseFloat(stdout)
    return d > 0 ? d : null
  } catch { return null }
}

export async function normalizeVideo(input) {
  const out = tmp('mp4')
  await run(`ffmpeg -y -i "${input}" -map 0:v:0 -map 0:a:0? -c:v libx264 -preset veryfast -crf 26 -pix_fmt yuv420p -c:a aac -b:a 96k -movflags +faststart "${out}"`)
  return out
}

export async function hasVideoStream(file) {
  try {
    const { stdout } = await execp(`ffprobe -v error -select_streams v -show_entries stream=index -of csv=p=0 "${file}"`)
    return stdout.trim().length > 0
  } catch { return false }
}

export async function hasAudioStream(file) {
  try {
    const { stdout } = await execp(`ffprobe -v error -select_streams a -show_entries stream=index -of csv=p=0 "${file}"`)
    return stdout.trim().length > 0
  } catch { return false }
}

export async function effectiveDuration(file, forAudioSticker = false, maxOverride) {
  const d = await getDuration(file)
  const hardMax = maxOverride ?? (forAudioSticker ? (config.maxSecondsAudio || 8) : (config.maxSeconds || 0))
  if (!d) return hardMax || 8
  if (!hardMax) return d
  return Math.min(d, hardMax)
}

export async function makeAdaptiveStickerWebp(video, candidates = [config.maxSecondsAudio || 15, 10, 8], limitBytes = 1024 * 1024) {
  const rawDur = await getDuration(video)
  const qualities = [...new Set([config.quality, 45, 35, 25, 15].filter(q => q <= config.quality))]
  let last = null
  for (const cand of candidates) {
    const sec = rawDur ? Math.min(rawDur, cand) : cand
    for (const q of qualities) {
      const webp = await toStickerWebp(video, sec, q)
      const size = fs.statSync(webp).size
      if (last?.webp) { try { fs.unlinkSync(last.webp) } catch {} }
      last = { webp, sec, size, quality: q }
      if (size <= limitBytes) return last
    }
  }
  return last
}

export async function ensureUnderSize(webpPath, limitBytes = 1024 * 1024) {
  let size = fs.statSync(webpPath).size
  if (size <= limitBytes) return webpPath
  const qualities = [45, 35, 25, 15]
  for (const q of qualities) {
    const out = tmp('webp')
    await run(`ffmpeg -y -i "${webpPath}" -vcodec libwebp -loop 0 -preset default -quality ${q} -compression_level 6 "${out}"`)
    const ns = fs.statSync(out).size
    if (ns < size) {
      try { fs.unlinkSync(webpPath) } catch {}
      fs.renameSync(out, webpPath)
      size = ns
      if (size <= limitBytes) return webpPath
    } else {
      try { fs.unlinkSync(out) } catch {}
    }
  }
  return webpPath
}

export const clean = (...files) => files.forEach(f => { try { if (f) fs.unlinkSync(f) } catch {} })
