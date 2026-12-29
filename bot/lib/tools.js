import fs from 'fs'
import config from '../config.js'
import { execFile } from 'child_process'
import { tmp, clean, toAudioMp3, getDuration } from './media.js'

const UA = 'Mozilla/5.0 (compatible; CentralVex/1.0)'
const fetchT = (url, opt = {}, ms = 20000) => fetch(url, { ...opt, signal: AbortSignal.timeout(ms) })

const short = (e) => String(e?.message || e).slice(0, 60)

// .play <judul> : cari lagu di YouTube lalu unduh audionya.
//   1) cari: YouTube Data API (pakai YT_API_KEY) -> kalau gagal/kosong pakai yt-search (tanpa key)
//   2) unduh: downloadYouTube (social-dl) -> kalau gagal pakai API Neoxr
import { createRequire } from 'module'
const requireCjs = createRequire(import.meta.url)
const NEOXR_APIKEY = 'qGZ4tq'

const decodeHtml = (t = '') => String(t).replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
const fmtIso = (iso = '') => {
  const m = String(iso).match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/)
  if (!m) return '-'
  const [h, mi, s] = [Number(m[1] || 0), Number(m[2] || 0), Number(m[3] || 0)]
  const pad = (n) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(mi)}:${pad(s)}` : `${mi}:${pad(s)}`
}

async function searchYouTube(query) {
  const key = process.env.YT_API_KEY || config.youtubeApiKey
  if (key) {
    try {
      const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=1&q=${encodeURIComponent(query)}&key=${key}`
      const res = await fetchT(url)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`)
      const item = data.items?.[0]
      if (item?.id?.videoId) {
        let duration = '-'
        try {
          const r2 = await fetchT(`https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${item.id.videoId}&key=${key}`)
          const d2 = await r2.json()
          duration = fmtIso(d2.items?.[0]?.contentDetails?.duration)
        } catch {}
        return {
          id: item.id.videoId,
          title: decodeHtml(item.snippet.title),
          author: decodeHtml(item.snippet.channelTitle),
          thumb: item.snippet.thumbnails?.high?.url || item.snippet.thumbnails?.default?.url || null,
          duration
        }
      }
    } catch (e) {
      console.log('[play] YouTube API gagal:', short(e))
    }
  }
  const yts = requireCjs('yt-search')
  const result = await yts({ search: query })
  const v = result.videos?.[0]
  if (!v) throw new Error('lagu tidak ketemu')
  return { id: v.videoId, title: v.title, author: v.author?.name || '-', thumb: v.thumbnail || null, duration: v.timestamp || '-' }
}

// ---- validasi & normalisasi audio ----
// Audio hasil unduhan sering bukan MP3 sungguhan (m4a/webm yang diberi nama .mp3, atau halaman error). WhatsApp
// menampilkannya sebagai "Tidak bisa memuat audio" dengan durasi 0:00. Semua audio dicek dengan ffprobe lalu
// dikonversi ulang ke MP3 asli; kalau tidak bisa dibaca, dilempar error (bukan dikirim rusak).
export async function normalizeAudioFile(inputFile, maxSec = 15 * 60) {
  const dur = await getDuration(inputFile)
  if (!dur) throw new Error('file audio rusak atau bukan audio')
  const mp3 = await toAudioMp3(inputFile, maxSec)
  const d2 = await getDuration(mp3)
  if (!d2 || d2 < 1) { clean(mp3); throw new Error('hasil konversi audio kosong') }
  return { file: mp3, duration: d2 }
}
export async function normalizeAudioBuffer(buf, maxSec) {
  if (!buf?.length) throw new Error('audio kosong')
  const raw = tmp('bin')
  fs.writeFileSync(raw, buf)
  try {
    const r = await normalizeAudioFile(raw, maxSec)
    return { ...r, buffer: fs.readFileSync(r.file) }
  } finally { clean(raw) }
}

// ---- yt-dlp (kalau terpasang di server; Dockerfile menyediakannya) ----
let ytdlpOk = null
function hasYtDlp() {
  if (ytdlpOk !== null) return Promise.resolve(ytdlpOk)
  return new Promise(resolve => {
    execFile('yt-dlp', ['--version'], { timeout: 8000 }, (err) => { ytdlpOk = !err; resolve(ytdlpOk) })
  })
}
function ytdlpAudio(url) {
  const base = tmp('x').replace(/\.x$/, '')
  return new Promise((resolve, reject) => {
    execFile('yt-dlp', [
      '-x', '--audio-format', 'mp3', '--audio-quality', '5', '--no-playlist', '--no-warnings',
      '--max-filesize', '60M', '--socket-timeout', '20', '-o', `${base}.%(ext)s`, url
    ], { timeout: 150000, maxBuffer: 1024 * 1024 * 8 }, (err, _out, stderr) => {
      if (err) return reject(new Error(String(stderr || err.message).trim().split('\n').filter(Boolean).pop()?.slice(0, 140) || 'yt-dlp gagal'))
      resolve(`${base}.mp3`)
    })
  })
}

async function playViaYouTube(query) {
  const video = await searchYouTube(query)
  const url = `https://youtu.be/${video.id}`
  const reasons = []
  const result = (file, duration) => ({
    title: video.title, author: video.author, duration: video.duration && video.duration !== '-' ? video.duration : duration,
    audioUrl: file, tmpFile: file, thumb: video.thumb, url
  })

  // 1) yt-dlp (paling andal kalau terpasang)
  if (await hasYtDlp()) {
    let raw
    try {
      raw = await ytdlpAudio(url)
      const n = await normalizeAudioFile(raw)
      return result(n.file, `${Math.floor(n.duration / 60)}:${String(Math.floor(n.duration % 60)).padStart(2, '0')}`)
    } catch (e) { reasons.push('yt-dlp: ' + short(e)) } finally { clean(raw) }
  } else reasons.push('yt-dlp: tidak terpasang')

  // 2) social-dl
  let raw2
  try {
    const { downloadYouTube } = requireCjs('../src/Plugin/socialDl')
    const dl = await downloadYouTube(`https://www.youtube.com/watch?v=${video.id}`, { audioOnly: true })
    if (!dl?.buffer?.length) throw new Error('audio kosong')
    raw2 = tmp('bin')
    fs.writeFileSync(raw2, dl.buffer)
    const n = await normalizeAudioFile(raw2)
    return result(n.file, `${Math.floor(n.duration / 60)}:${String(Math.floor(n.duration % 60)).padStart(2, '0')}`)
  } catch (e) {
    reasons.push('social-dl: ' + short(e))
  } finally { clean(raw2) }

  // pencarian sudah berhasil; simpan videonya supaya pemanggil bisa mencoba jalur unduh lain dengan link yang sama
  const err = new Error(reasons.join(' | '))
  err.video = { ...video, url }
  throw err
}

async function playViaNeoxr(query) {
  const q = encodeURIComponent(String(query).trim())
  const res = await fetchT(`https://api.neoxr.eu/api/play?q=${q}&apikey=${NEOXR_APIKEY}`)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const data = await res.json()
  if (!data?.status) throw new Error(data?.message || 'lagu tidak ketemu')
  const audioUrl = data?.data?.url
  if (!audioUrl) throw new Error('link audio tidak ada di respons API')
  return { title: data.title || query, author: data.channel || '-', duration: data.duration || '-', audioUrl, thumb: data.thumbnail || null, url: null }
}

export async function playSong(query) {
  const q = String(query || '').trim()
  if (!q) throw new Error('judul kosong')
  const reasons = []
  let found = null   // video hasil pencarian YouTube (kalau pencarian berhasil tapi unduhan gagal)
  try { return await playViaYouTube(q) } catch (e) { found = e.video || null; reasons.push('YouTube: ' + short(e)); console.log('[play] jalur YouTube gagal:', short(e)) }
  try { return await playViaNeoxr(q) } catch (e) { reasons.push('Neoxr: ' + short(e)) }
  const err = new Error(reasons.join(' | '))
  err.video = found
  throw err
}

// .pinterest <kata kunci> : ambil 1 gambar pertama
export async function pinterestSearch(query) {
  const q = encodeURIComponent(String(query || '').trim())
  if (!q) throw new Error('kata kunci kosong')
  const res = await fetchT(`https://api.dinonic.web.id/search/pinterest?apikey=dinonic-s-u94bscos&q=${q}`)
  if (!res.ok) throw new Error(`pinterest HTTP ${res.status}`)
  const data = await res.json()
  const list = data?.result || data?.images || data?.data || []
  if (!list.length) throw new Error('gambar tidak ketemu')
  return list[0].url || list[0].image || list[0]
}

// .getcode <url> : ambil source HTML sebuah halaman, disimpan jadi file .html
export async function getHtmlCode(url) {
  if (!/^https?:\/\//i.test(url)) throw new Error('URL tidak valid, mulai dengan http:// atau https://')
  const res = await fetchT(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const html = await res.text()
  const out = tmp('html')
  fs.writeFileSync(out, html, 'utf8')
  return out
}

/** Coba kirim tombol ala location-button-card (kalau fork Baileys support); fallback ke teks + daftar perintah */
export async function sendButtons(sock, jid, { title, subtitle, text, buttons, quoted }) {
  if (typeof sock.sendLocationButtonCard === 'function') {
    try {
      return await sock.sendLocationButtonCard(jid, { title, subtitle, text, buttons })
    } catch (e) {
      console.log('[cvx] sendLocationButtonCard gagal, fallback teks:', String(e?.message || e).slice(0, 80))
    }
  }
  const lines = (buttons || []).map(b => `👉 ${b.text} — ketik: ${b.id}`).join('\n')
  return sock.sendMessage(jid, { text: `${title ? `*${title}*\n` : ''}${subtitle ? subtitle + '\n' : ''}${text || ''}${lines ? '\n\n' + lines : ''}` }, { quoted })
}

// kartu kecil (judul/isi/thumbnail/link) yang nempel di pesan lain — fitur Baileys standar
// (contextInfo.externalAdReply), jadi selalu tampil tanpa tergantung fork tertentu.
export function adCard({ title, body, thumb, sourceUrl }) {
  return {
    externalAdReply: {
      title: title || config.botName,
      body: body || `by ${config.by}`,
      ...(thumb ? { thumbnailUrl: thumb } : {}),
      sourceUrl: sourceUrl || `https://wa.me/${config.owner}`,
      mediaType: 1,
      renderLargerThumbnail: !!thumb
    }
  }
}
