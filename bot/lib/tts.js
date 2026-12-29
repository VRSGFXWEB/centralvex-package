// .tts [cowok|cewek] [bahasa] teks   (atau reply pesan teks lalu .tts)  -> voice note
// Fitur bawaan, aktif 24 jam. Tanpa ELEVEN_API_KEY: suara Google + nada diubah (cowok turun, cewek naik).
// Dengan ELEVEN_API_KEY di environment bot: suara asli ElevenLabs (lebih natural, dua suara beda orang).

import fs from 'fs'
import os from 'os'
import path from 'path'
import { execFile } from 'child_process'
import gttsFactory from 'node-gtts'
import config from '../config.js'

export const BAHASA = new Set(['id', 'en', 'ja', 'ko', 'ar', 'ms', 'jw', 'su', 'zh-CN', 'es', 'fr', 'de', 'hi', 'th', 'pt', 'ru', 'tr', 'nl', 'it'])
const DEFAULT_LANG = 'id'
const COWOK = new Set(['cowok', 'pria', 'male', 'cowo'])
const CEWEK = new Set(['cewek', 'wanita', 'female', 'cewe'])
const NADA = { cowok: 0.78, cewek: 1.08 }
const MAKS = 400
const JEDA = 5000
const last = new Map()

const ELEVEN_KEY = process.env.ELEVEN_API_KEY || config.elevenKey || ''
const ELEVEN_VOICE = {
  cowok: process.env.ELEVEN_VOICE_COWOK || 'pNInz6obpgDQGcFmaJgB',
  cewek: process.env.ELEVEN_VOICE_CEWEK || '21m00Tcm4TlvDq8ikWAM'
}

const run = (cmd, args) => new Promise((ok, no) => execFile(cmd, args, { timeout: 60000 }, (e) => (e ? no(e) : ok())))

const bikinMp3 = (lang, teks, file) => new Promise((ok, no) => {
  const t = setTimeout(() => no(new Error('timeout, Google TTS tidak merespons')), 45000)
  gttsFactory(lang).save(file, teks, (err) => { clearTimeout(t); err ? no(err) : ok() })
})

const bikinEleven = async (gender, teks, file) => {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${ELEVEN_VOICE[gender]}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': ELEVEN_KEY, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text: teks, model_id: 'eleven_multilingual_v2' }),
    signal: AbortSignal.timeout(45000)
  })
  if (!res.ok) throw new Error('ElevenLabs HTTP ' + res.status)
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()))
}

// parse argText (apa yang diketik setelah .tts) -> { lang, gender, teks }
export function parseArgs(argText) {
  let arg = (argText || '').trim(), lang = DEFAULT_LANG, gender = 'cewek'
  for (let i = 0; i < 2; i++) {
    const w = arg.split(/\s+/)[0]
    if (!w) break
    if (COWOK.has(w.toLowerCase())) gender = 'cowok'
    else if (CEWEK.has(w.toLowerCase())) gender = 'cewek'
    else if (BAHASA.has(w)) lang = w
    else break
    arg = arg.slice(w.length).trim()
  }
  return { lang, gender, teks: arg }
}

export function helpText(prefix) {
  return `🔊 *TEXT TO SPEECH*\nFormat: ${prefix}tts cowok teks  /  ${prefix}tts cewek teks\nBahasa lain: ${prefix}tts cowok en hello world\nAtau reply sebuah pesan teks lalu ketik ${prefix}tts\nBahasa: ${[...BAHASA].join(', ')}`
}

// ctx: { sock, m, argText, quotedText, reply, react, prefix }
export async function runTts({ sock, m, argText, quotedText, reply, react, prefix }) {
  let { lang, gender, teks } = parseArgs(argText)
  if (!teks) teks = (quotedText || '').trim()
  if (!teks) return reply(helpText(prefix))

  const who = m.key.participant || m.key.remoteJid
  if (Date.now() - (last.get(who) || 0) < JEDA) return
  last.set(who, Date.now())
  if (teks.length > MAKS) teks = teks.slice(0, MAKS)

  const id = Date.now() + '_' + Math.random().toString(36).slice(2, 7)
  const mp3 = path.join(os.tmpdir(), `tts_${id}.mp3`)
  const ogg = path.join(os.tmpdir(), `tts_${id}.ogg`)
  await react('⏳')
  try {
    let pakaiNada = true
    if (ELEVEN_KEY) {
      try { await bikinEleven(gender, teks, mp3); pakaiNada = false }
      catch (e) { console.log('[tts] ElevenLabs gagal, pakai Google:', e?.message || e) }
    }
    if (pakaiNada) await bikinMp3(lang, teks, mp3)

    let content
    try {
      const f = NADA[gender]
      const filter = pakaiNada ? `aresample=48000,asetrate=${Math.round(48000 * f)},aresample=48000,atempo=${(1 / f).toFixed(4)}` : 'anull'
      await run('ffmpeg', ['-y', '-i', mp3, '-vn', '-af', filter, '-c:a', 'libopus', '-b:a', '32k', '-ar', '48000', '-ac', '1', ogg])
      content = { audio: fs.readFileSync(ogg), mimetype: 'audio/ogg; codecs=opus', ptt: true }
    } catch { content = { audio: fs.readFileSync(mp3), mimetype: 'audio/mpeg', ptt: false } }
    await sock.sendMessage(m.key.remoteJid, content, { quoted: m })
    await react('✅')
  } catch (e) {
    console.log('[tts]', e?.message || e)
    await react('❌')
    return reply('❌ TTS gagal: ' + String(e?.message || e).split('\n')[0])
  } finally {
    for (const f of [mp3, ogg]) try { fs.unlinkSync(f) } catch {}
  }
}
