import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { exec } from 'child_process'
import { promisify } from 'util'
import { fileURLToPath } from 'url'
import { downloadMediaMessage, downloadContentFromMessage } from './baileys-adapter.js'
import pino from 'pino'
import config from '../config.js'
import { sendMenu, BANNER, BANNER_VIDEO, channelContext, channelCardMode } from './menu.js'
import { runGroupCommand } from './groupevents.js'
import { runC1 } from './privacy.js'
import { createJadibot, isMessageForwardingEnabled, setMessageForwardingEnabled } from './jadibot.js'
import { getCentralvexCommand, runCentralvexCommand, categoryText, getCentralvexCategories } from './commands-loader.js'
import { serveFiles } from './serve.js'
import { toBrat, toBratVid } from './brat.js'
import { toQc, QC_COLORS } from './qc.js'
import { GAME_LIST, startSuit, startTebak, startTebakKata, startMathQuiz, routeGameInput, createChallenge, getChallenge, clearChallenge, startMultiSuit, abortMultiSuit, setMultiPick, leaderboardText, recordWin, recordLose, loadStats, getStats } from './games.js'
import { sendSlot } from './slots.js'
import { runHd } from './imagehd.js'
import { runRate } from './rate.js'
import { runJodoh } from './jodoh.js'
import { runTts } from './tts.js'
import { sendHtmlPreview, readHtmlFromMessage, getHtml, saveHtml, deleteHtml, hasHtmlMenu, hasSavedHtml, isBuiltinHtml, isValidHtmlName, htmlMenuText, htmlMenuGroups, HTML_RESERVED } from './htmlview.js'
import { playSong, pinterestSearch, getHtmlCode, normalizeAudioBuffer } from './tools.js'
import { getDb, saveDb, DEF_STC, isPremium, premiumLeft, addPremium, removePremium, usePremium } from './db.js'
import { getUrl, downloadVideo, toStickerWebp, toStickerWebpText, toStickerImage, toAudioOgg, toAudioMp3, effectiveDuration, ensureUnderSize, hasAudioStream, hasVideoStream, normalizeVideo, makeAdaptiveStickerWebp, tmp, clean } from './media.js'
const execp = promisify(exec)
const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const silent = pino({ level: 'silent' })
const short = (e) => String(e?.message || e).split('\n')[0].slice(0, 90)
const cool = new Map()

// menu admin: daftar command admin dari loader + fitur grup tambahan buatan sendiri
const ADMIN_EXTRA = [
  ['kick', 'tag / reply orang → dikeluarkan dari grup + animasi'],
  ['setwelcome', 'sambutan member baru (teks, banner, on/off)'],
  ['setgoodbye', 'pesan member keluar (teks, banner, on/off)'],
  ['autoadd', 'member baru otomatis dapat Premium 10x (on/off, "all" = semua grup)'],
  ['channelcard', 'kartu saluran di respon bot (on/off, owner)'],
  ['c1', 'tampil offline: sembunyikan last seen & centang biru (owner)'],
  ['faketyping', 'bot tampak sedang mengetik (owner)']
]
function adminMenuText() {
  const base = categoryText('admin') || '📂 *MENU ADMIN*'
  return base + '\n\n🛠️ *FITUR ADMIN TAMBAHAN*\n' + ADMIN_EXTRA.map(([c, d]) => `☹︎ ${config.prefix}${c} — ${d}`).join('\n')
}

// ---- custom command (.addmenu): jawaban teks yang disimpan owner, muncul di menu ----
const CUSTOM_FILE = './data/custom-commands.json'
function readCustom() {
  try {
    const v = JSON.parse(fs.readFileSync(CUSTOM_FILE, 'utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch { return {} }
}
function writeCustom(v) {
  fs.mkdirSync('./data', { recursive: true })
  fs.writeFileSync(CUSTOM_FILE, JSON.stringify(v, null, 2))
}
// kelompokkan custom command per kategori -> format yang dibaca menu.js
function customGroups() {
  const groups = {}
  for (const [name, v] of Object.entries(readCustom())) {
    const cat = v.category || 'Lainnya'
    ;(groups[cat] ||= []).push(name)
  }
  return Object.entries(groups).map(([cat, names]) => [`📌 ${cat}`, names.sort()])
}

const OWNER_CMDS = new Set(['menuowner', 'setbanner', 'setmenu', 'allmenu', 'antidelete', 'antiedit', 'rvo', 'addprem', 'undprem', 'listprem', 'self', 'stcmode', 'update', 'restart', 'logs', 'tagall', 'hidetag', 'listgc', 'replystc', 'save', 'testfunc', 'listfunc', 'delfunc', 'teruskanpesan', 'addmenu', 'c1', 'channelcard', 'htmladd', 'htmldel'])
const PREM_CMDS = new Set(['hd', 'stcaudio', 'download', 'brat', 'bratvid', 'stc', 'mp3', 'qc', 'play', 'playvid', 'pinterest', 'getcode'])
const PUBLIC_CMDS = new Set(['downloader', 'adminmenu', 'kick', 'setwelcome', 'setgoodbye', 'autoaddprem', 'autoadd', 'menumedia', 'menugame', 'menugroup', 'menu', 'game', 'slot', 'suit', 'leaderboard', 'react', 'cekidgc', 'cekidch', 'runtime', 'owner', 'jadibot', 'html', 'menuhtml', 'gtabangkrut', 'ganteng', 'cantik', 'jodoh', 'tts', 'say', 'tictactoe', ...(config.publicCmds || [])])

const getText = (msg) => {
  const direct = msg?.conversation || msg?.extendedTextMessage?.text ||
    msg?.imageMessage?.caption || msg?.videoMessage?.caption || msg?.documentMessage?.caption
  if (direct) return direct
  const native = msg?.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson
  if (native) {
    try {
      const parsed = typeof native === 'string' ? JSON.parse(native) : native
      const selected = parsed.id || parsed.selectedId || parsed.selected_id || parsed.row_id || parsed.button_id || ''
      if (selected) return String(selected)
    } catch {}
  }
  return msg?.buttonsResponseMessage?.selectedButtonId ||
    msg?.listResponseMessage?.singleSelectReply?.selectedRowId || ''
}

// buka bungkus pesan (sekali lihat, ephemeral, dll)
const unwrap = (msg) => {
  let x = msg
  for (let i = 0; i < 3; i++) {
    x = x?.viewOnceMessageV2?.message || x?.viewOnceMessage?.message ||
        x?.viewOnceMessageV2Extension?.message || x?.ephemeralMessage?.message ||
        x?.documentWithCaptionMessage?.message || x
  }
  return x
}

const ctxOf = (m) => {
  const msg = unwrap(m.message)
  const type = Object.keys(msg || {})[0]
  return msg?.[type]?.contextInfo
}

// pesan yang di-reply
function getQuoted(m) {
  const ctx = ctxOf(m)
  if (!ctx?.quotedMessage) return null
  return {
    key: { remoteJid: m.key.remoteJid, id: ctx.stanzaId, participant: ctx.participant },
    message: unwrap(ctx.quotedMessage)
  }
}

const dl = (sock, target) =>
  downloadMediaMessage(target, 'buffer', {}, { logger: silent, reuploadRequest: sock.updateMediaMessage })

function saveBuf(buf, ext) {
  const f = tmp(ext)
  fs.writeFileSync(f, buf)
  return f
}

// ---- identitas pengirim (nomor bisa tersembunyi di balik LID, jadi cek semua kemungkinan) ----
const digits = (j = '') => String(j).split('@')[0].split(':')[0].replace(/\D/g, '')
const normNum = (s = '') => {
  let d = String(s).replace(/\D/g, '')
  if (d.startsWith('0')) d = '62' + d.slice(1)
  else if (d.startsWith('8')) d = '62' + d
  return d
}
function senderIds(m) {
  const k = m.key
  const list = [k.participantAlt, k.remoteJidAlt, k.participant, k.remoteJid]
    .filter(j => j && !String(j).endsWith('@g.us') && !String(j).startsWith('status@'))
  return [...new Set(list.map(digits).filter(Boolean))]
}

function senderJids(m) {
  const k = m.key || {}
  return [...new Set([k.participantAlt, k.remoteJidAlt, k.participant, k.remoteJid]
    .filter(j => j && !String(j).endsWith('@g.us') && !String(j).startsWith('status@')).map(String))]
}

// Semua identitas satu orang di grup (jid grup, LID, nomor telepon). Di grup orang terlihat dengan LID,
// tapi pesan pribadinya ke bot masuk dengan nomor telepon, jadi sesi game harus dikenali lewat semuanya.
async function groupIdents(sock, chat, jid, extra = []) {
  const meta = await sock.groupMetadata(chat).catch(() => null)
  const d = digits(jid)
  const p = meta?.participants?.find(x => [x.id, x.lid, x.phoneNumber].filter(Boolean).some(v => digits(v) === d))
  return { meta, ids: [...new Set([...(p ? [p.id, p.lid, p.phoneNumber] : []), jid, ...extra].filter(Boolean).map(String))] }
}
// tujuan pesan pribadi: utamakan nomor telepon asli
const dmJidOf = (ids = []) => ids.find(j => String(j).endsWith('@s.whatsapp.net')) || ids.find(j => String(j).endsWith('@lid')) || ids[0]

// cari sumber video: link, video yang di-reply, video + caption, atau link di pesan yang di-reply
async function resolveVideo(sock, m, argText) {
  const url = getUrl(argText)
  if (url) return downloadVideo(url)

  const own = unwrap(m.message)
  if (own?.videoMessage) return saveBuf(await dl(sock, { key: m.key, message: own }), 'mp4')

  const q = getQuoted(m)
  if (q?.message?.videoMessage) return saveBuf(await dl(sock, q), 'mp4')

  const qUrl = q && getUrl(getText(q.message))
  if (qUrl) return downloadVideo(qUrl)
  return null
}

// ---- kirim stiker bersuara (1 pesan, tanpa link internet) ----
async function sendSoundSticker(sock, m, webp, audio, st) {
  const mime = st.mime === 'native' ? (st.fmt === 'mp3' ? 'audio/mpeg' : 'audio/ogg; codecs=opus') : 'audio/mpeg'
  const msg = (s, a) => ({ sticker: { url: s }, stickerAudio: { url: a, mimetype: mime } })
  const viaFile = () => sock.sendMessage(m.chat, msg(webp, audio), { quoted: m })
  const viaHttp = async () => {
    const srv = await serveFiles([webp, audio])
    try { return await sock.sendMessage(m.chat, msg(srv.urls[webp], srv.urls[audio]), { quoted: m }) }
    finally { srv.close() }
  }
  const order = st.via === 'file' ? [viaFile, viaHttp] : [viaHttp, viaFile]
  let err
  for (const fn of order) {
    try { return await fn() } catch (e) { err = e; console.log('[cvx] kirim stiker bersuara gagal:', short(e)) }
  }
  throw err
}

// ====== ANTIDELETE / ANTIEDIT ======
const msgCache = new Map()
const MSG_CACHE_MAX = 3000

function extractDisplayText(msgContent) {
  const msg = unwrap(msgContent)
  if (!msg) return '(kosong / media)'
  if (typeof msg.conversation === 'string') return msg.conversation
  const type = Object.keys(msg)[0]
  const c = msg?.[type]
  if (c?.text) return c.text
  if (c?.caption) return c.caption
  return `(${type || 'media'})`
}

export function cacheForAntidelete(m) {
  try {
    const jid = m?.key?.remoteJid
    const id = m?.key?.id
    if (!jid || !id || !m?.message || m.key.fromMe) return
    msgCache.set(`${jid}:${id}`, {
      text: extractDisplayText(m.message),
      sender: m.key.participant || m.key.remoteJid,
      chat: jid,
      timestamp: Date.now()
    })
    if (msgCache.size > MSG_CACHE_MAX) msgCache.delete(msgCache.keys().next().value)
  } catch {}
}

export async function handleMessageUpdate(sock, updates) {
  let db
  try { db = getDb() } catch { return }
  if (!db.antidelete && !db.antiedit) return
  const ownerJid = `${config.owner}@s.whatsapp.net`
  for (const u of updates || []) {
    try {
      const jid = u?.key?.remoteJid
      const id = u?.key?.id
      if (!jid || !id) continue
      const key = `${jid}:${id}`
      const cached = msgCache.get(key)
      const upd = u?.update || {}
      const isDelete = upd.message === null || upd.messageStubType === 1 || upd.messageStubType === 68
      const editedWrap = upd.message?.editedMessage?.message || upd.message?.protocolMessage?.editedMessage?.message
      if (isDelete && db.antidelete) {
        await sock.sendMessage(ownerJid, {
          text: `🗑️ *PESAN DIHAPUS*\n\n👤 Dari: ${cached?.sender || '-'}\n💬 Chat: ${jid}\n\n📝 Isi pesan:\n${cached?.text || '(tidak sempat tersimpan di cache)'}`
        }).catch(() => {})
        msgCache.delete(key)
      } else if (editedWrap && db.antiedit) {
        await sock.sendMessage(ownerJid, {
          text: `✏️ *PESAN DIEDIT*\n\n👤 Dari: ${cached?.sender || jid}\n💬 Chat: ${jid}\n\n📝 Sebelum:\n${cached?.text || '(tidak tersimpan)'}\n\n📝 Sesudah:\n${extractDisplayText(editedWrap)}`
        }).catch(() => {})
      }
    } catch (e) {
      console.error('[ANTIDELETE/EDIT]', e?.message || e)
    }
  }
}

export async function handle(sock, m, options = {}) {
  const isSubbot = options.isJadibot === true
  cacheForAntidelete(m)
  m.chat = m.key.remoteJid
  const ids = senderIds(m)
  // Di subbot, pesan fromMe = pemilik AKUN JADIBOT (bukan owner bot utama), jadi tidak boleh dianggap owner.
  const isOwner = isSubbot
    ? (!m.key.fromMe && ids.includes(config.owner))
    : (!!m.key.fromMe || ids.includes(config.owner))
  const text = getText(unwrap(m.message)).trim()
  const senderKey = m.key.participant || m.key.remoteJid

  // Eksekusi JavaScript owner: ketik "$ kode". Hanya owner bot utama.
  if (text.startsWith('$')) {
    if (isSubbot || !isOwner) return
    const source = text.slice(1).trim()
    if (!source) return sock.sendMessage(m.chat, {
      text: '⚙️ *JAVASCRIPT RUNNER*\nKirim kode setelah tanda $.\nContoh: \$ const { setGroupWallpaper } = await import(\'plogme\')\nawait setGroupWallpaper(sock, m.chat, \'URL_GAMBAR\', { dimLevel: 0 })'
    }, { quoted: m })

    try {
      const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
      const runner = new AsyncFunction('sock', 'm', 'config', 'args', 'text', 'reply', source)
      const result = await runner(
        sock,
        m,
        config,
        source.split(/\s+/),
        source,
        (value) => sock.sendMessage(m.chat, { text: String(value ?? '') }, { quoted: m })
      )
      if (result !== undefined) {
        const output = typeof result === 'string' ? result : JSON.stringify(result, null, 2)
        await sock.sendMessage(m.chat, { text: `✅ *$ EXECUTED*\n\`\`\`js\n${String(output).slice(0, 3500)}\n\`\`\`` }, { quoted: m })
      } else {
        await sock.sendMessage(m.chat, { text: '✅ Kode JavaScript berhasil dijalankan.' }, { quoted: m })
      }
    } catch (e) {
      await sock.sendMessage(m.chat, { text: `❌ *$ ERROR*\n${String(e?.stack || e?.message || e).slice(0, 3500)}` }, { quoted: m })
    }
    return
  }

  // pesan yang bukan command bisa jadi jawaban game / challenge
  if (!text.startsWith(config.prefix) || text.toLowerCase() === 'berhenti') {
    const g = routeGameInput(m.chat, senderKey, text, config.prefix, m.pushName || '')
    if (g) {
      // multiplayer suit pick
      if (typeof g === 'object' && g.__multiPick) {
        if (m.chat.endsWith('@g.us')) {
          // jangan biarkan pilihan terbaca lawan: hapus pesannya (hanya berhasil kalau bot admin)
          await sock.sendMessage(m.chat, { delete: m.key }).catch(() => {})
          return sock.sendMessage(m.chat, { text: `🔒 @${digits(senderKey)} pilih lewat *chat pribadi* ke bot, jangan di grup.`, mentions: [senderKey] })
        }
        const res = setMultiPick(senderKey, g.__multiPick)
        if (!res) return sock.sendMessage(m.chat, { text: '❌ Session suit tidak ditemukan.' }, { quoted: m })
        if (!res.done) {
          return sock.sendMessage(m.chat, { text: res.resultText }, { quoted: m })
        }
        // kedua sudah pilih → announce di grup + PM
        if (res.chat) {
          await sock.sendMessage(res.chat, { text: res.resultText, mentions: res.mentions })
        }
        try { const db2 = getDb(); db2.gameStats = getStats(); saveDb(db2) } catch {}
        // balas ke yang baru pilih, lalu ke DM lawannya
        await sock.sendMessage(m.chat, { text: res.resultText, mentions: res.mentions }, { quoted: m })
        for (const dm of res.dms || []) {
          if (digits(dm) === digits(m.chat)) continue
          await sock.sendMessage(dm, { text: res.resultText, mentions: res.mentions }).catch(() => {})
        }
        return
      }
      return sock.sendMessage(m.chat, { text: g }, { quoted: m })
    }

    // Tantangan suit diterima/ditolak lewat chat pribadi (atau di grup kalau DM-nya tidak terkirim)
    const low = text.toLowerCase().trim()
    if (low === 'terima' || low === 'tidak') {
      const ch = getChallenge([senderKey, ...senderJids(m)])
      if (ch) {
        clearChallenge(ch.target)
        const oppJid = ch.target
        const p1Dm = dmJidOf(ch.fromAliases)
        const p2Dm = dmJidOf(ch.aliases)
        if (low === 'tidak') {
          await sock.sendMessage(p1Dm, { text: `❌ ${m.pushName || 'Lawan'} menolak tantangan suit-mu.` }).catch(() => {})
          return sock.sendMessage(ch.chat, {
            text: `❌ @${digits(oppJid)} menolak tantangan dari @${digits(ch.from)}.`,
            mentions: [oppJid, ch.from]
          })
        }
        const id = startMultiSuit(ch.chat, ch.from, oppJid, ch.fromName, m.pushName || 'Lawan', {
          p1Aliases: ch.fromAliases, p2Aliases: ch.aliases, dm: { p1: p1Dm, p2: p2Dm }
        })
        const prompt = '⚔️ *Suit Multiplayer*\nKetik pilihanmu di sini: *batu*, *gunting*, atau *kertas*.\nHasilnya diumumkan di grup.'
        const failed = []
        for (const [who, dm] of [[ch.from, p1Dm], [oppJid, p2Dm]]) {
          try { await sock.sendMessage(dm, { text: prompt }) } catch (e) { failed.push(who); console.log('[suit] DM gagal:', short(e)) }
        }
        if (failed.length) {
          abortMultiSuit(id)
          return sock.sendMessage(ch.chat, {
            text: `❌ Tidak bisa mengirim pesan pribadi ke ${failed.map(j => '@' + digits(j)).join(', ')}.\nSuruh dia kirim satu pesan apa saja ke bot dulu, lalu ulangi .suit.`,
            mentions: failed
          })
        }
        return sock.sendMessage(ch.chat, {
          text: `✅ *Tantangan diterima!*\n@${digits(ch.from)} vs @${digits(oppJid)}\n\nPilihan dikirim lewat *chat pribadi* bot, jadi tidak ada yang bisa mengintip.`,
          mentions: [ch.from, oppJid]
        })
      }
    }
  }
  if (!text.startsWith(config.prefix)) return

  const [cmdRaw, ...args] = text.slice(config.prefix.length).split(/\s+/)
  const cmd = cmdRaw.toLowerCase()
  const argText = args.join(' ')
  const codyCommand = getCentralvexCommand(cmd)
  const categoryReply = /^menu(ai|anime|bot|fun|search|reaction|tools|audio|media|downloader|admin)$/.test(cmd) ? (cmd === 'menuadmin' ? adminMenuText() : categoryText(cmd.slice(4))) : null
  const customCmd = readCustom()[cmd]
  const known = OWNER_CMDS.has(cmd) || PREM_CMDS.has(cmd) || PUBLIC_CMDS.has(cmd) || !!codyCommand || !!categoryReply || !!customCmd || hasSavedHtml(cmd)
  if (!known) return

  const db = getDb()
  const premId = ids.find(i => isPremium(db, i))   // nomor yang dikenal sebagai Premium (kalau ada)
  const isPrem = isSubbot || isOwner || !!premId

  // mode self: hanya owner, premium pun diabaikan
  if (db.self && !isOwner && !isSubbot) {
    // jangan diam-diam: kasih tahu pengirim kenapa tidak dibalas
    return sock.sendMessage(m.chat, { text: '🔒 Bot sedang mode SELF (hanya owner yang bisa pakai). Minta owner ketik .self off.' }, { quoted: m })
  }

  // anti-spam per PENGIRIM (bukan per chat), supaya dua orang berbeda tidak saling membuang permintaan
  const ck = m.chat + senderKey + cmd
  if (Date.now() - (cool.get(ck) || 0) < 2500) return   // anti spam
  cool.set(ck, Date.now())

  const reply = (t) => sock.sendMessage(m.chat, { text: t }, { quoted: m })
  // respon menu selalu pakai kartu saluran (link biru Centralvex • Md + tombol Lihat saluran)
  const replyMenu = async (t) => sock.sendMessage(m.chat, { text: t, contextInfo: await channelContext(sock) }, { quoted: m })
  const react = (e) => sock.sendMessage(m.chat, { react: { text: e, key: m.key } })

  if (categoryReply) return replyMenu(categoryReply)
  if (customCmd && !OWNER_CMDS.has(cmd) && !PREM_CMDS.has(cmd) && !PUBLIC_CMDS.has(cmd)) return reply(customCmd.text)
  if (codyCommand && !OWNER_CMDS.has(cmd) && !PREM_CMDS.has(cmd) && !PUBLIC_CMDS.has(cmd)) {
    return runCentralvexCommand(sock, m, codyCommand, { args, text: argText, isOwner, reply, prefix: config.prefix })
  }

  if (OWNER_CMDS.has(cmd) && !isOwner) return reply('❌ Khusus owner.')
  if (PREM_CMDS.has(cmd) && !PUBLIC_CMDS.has(cmd) && !isOwner && !isSubbot) {
    if (!premId) return reply(`❌ Fitur ini khusus Premium.\nHubungi owner: wa.me/${config.owner}`)
    if (!usePremium(db, premId)) return reply(`❌ Jatah pemakaian fitur Premium kamu sudah habis.\nHubungi owner: wa.me/${config.owner} untuk nambah.`)
    saveDb(db)   // kunci pemakaian lebih dulu, sebelum command jalan
  }

  // kick / setwelcome / setgoodbye / autoaddprem : cek admin dilakukan di dalam runGroupCommand
  if (cmd === 'kick' || cmd === 'setwelcome' || cmd === 'setgoodbye' || cmd === 'autoaddprem' || cmd === 'autoadd') {
    const cinfo = ctxOf(m)
    return runGroupCommand({
      sock, m, cmd, args, argText, isOwner, reply, getQuoted, unwrap, dl,
      mentioned: cinfo?.mentionedJid || [],
      quotedSender: cinfo?.quotedMessage ? cinfo.participant : null
    })
  }

  if (cmd === 'c1') return runC1(sock, args, reply, config.prefix)

  if (cmd === 'hd') return runHd({ sock, m, args, reply, react, getQuoted, unwrap, dl, prefix: config.prefix })

  // ---- HTML preview (sistem yang sama dengan .slot): .html, .htmladd, .htmldel, .gtabangkrut, dan menu HTML tersimpan ----
  const htmlTargetOf = () => {
    const own = unwrap(m.message)
    return own?.documentMessage ? { key: m.key, message: own } : getQuoted(m)   // file .html + caption, atau reply
  }
  const sendNamedHtml = async (name) => {
    const html = getHtml(name)
    if (!html) return reply(`❌ Menu HTML *${name}* tidak ditemukan.\n\n` + htmlMenuText(config.prefix))
    await react('⏳')
    try {
      await sendHtmlPreview(sock, m.chat, html)
      await react('✅')
    } catch (e) {
      console.log('[html]', short(e))
      await react('❌')
      return reply('❌ Gagal kirim HTML. Pastikan fork Baileys support richResponseMessage.\n' + short(e))
    }
  }
  const htmlNameTaken = (name) =>
    HTML_RESERVED.has(name) || /^menu/.test(name) || OWNER_CMDS.has(name) || PREM_CMDS.has(name) || PUBLIC_CMDS.has(name) ||
    !!getCentralvexCommand(name) || !!readCustom()[name]

  if (cmd === 'ganteng' || cmd === 'cantik') {
    return runRate({ sock, m, cmd, ctx: ctxOf(m), pengirim: m.key.participant || (m.key.fromMe ? sock.user?.id : m.key.remoteJid) }).catch(e => { console.log('[rate]', short(e)) })
  }
  if (cmd === 'jodoh') {
    return runJodoh({ sock, m, ctx: ctxOf(m), pengirim: m.key.participant || (m.key.fromMe ? sock.user?.id : m.key.remoteJid) }).catch(e => { console.log('[jodoh]', short(e)) })
  }
  if (cmd === 'tts' || cmd === 'say') {
    const q = getQuoted(m)
    const quotedText = q ? getText(q.message) : ''
    return runTts({ sock, m, argText, quotedText, reply, react, prefix: config.prefix }).catch(e => { console.log('[tts]', short(e)) })
  }
  if (cmd === 'gtabangkrut' || cmd === 'tictactoe' || (hasSavedHtml(cmd) && !isBuiltinHtml(cmd))) return sendNamedHtml(cmd)
  if (cmd === 'menuhtml') return replyMenu(htmlMenuText(config.prefix))

  if (cmd === 'html') {
    const wanted = argText.trim().split(/\s+/)[0].toLowerCase().replace(/^\./, '')
    if (wanted) return sendNamedHtml(wanted)
    const target = htmlTargetOf()
    if (!target) return replyMenu(htmlMenuText(config.prefix))
    if (!isPrem) return reply(`❌ Preview HTML dari pesan/file khusus Premium.\nHubungi owner: wa.me/${config.owner}\n\nKamu tetap bisa pakai ${config.prefix}html nama (menu yang sudah ada).`)
    await react('⏳')
    try {
      const { html, error } = await readHtmlFromMessage(target, { getText, dl, sock })
      if (error) { await react('❌'); return reply('❌ ' + error + `\n\nReply pesan berisi kode HTML atau file .html, lalu ketik ${config.prefix}html`) }
      await sendHtmlPreview(sock, m.chat, html)
      await react('✅')
    } catch (e) {
      console.log('[html]', short(e))
      await react('❌')
      return reply('❌ Gagal preview HTML: ' + short(e))
    }
    return
  }

  if (cmd === 'htmladd') {
    const name = argText.trim().split(/\s+/)[0].toLowerCase().replace(/^\./, '')
    const usage = `Format: reply pesan/file HTML-nya, lalu ketik\n${config.prefix}htmladd namamenu\nContoh: ${config.prefix}htmladd ular`
    if (!isValidHtmlName(name)) return reply('❌ Nama menu hanya huruf kecil, angka, atau _ (maks 24 karakter).\n' + usage)
    if (htmlNameTaken(name)) return reply(`❌ Nama *${name}* sudah dipakai perintah lain. Pilih nama lain.`)
    const target = htmlTargetOf()
    if (!target) return reply('❌ Reply pesan atau file HTML yang mau dijadikan menu.\n' + usage)
    await react('⏳')
    try {
      const { html, error } = await readHtmlFromMessage(target, { getText, dl, sock })
      if (error) { await react('❌'); return reply('❌ ' + error + '\n' + usage) }
      // tes dulu: menu baru hanya disimpan kalau preview-nya berhasil terkirim
      try { await sendHtmlPreview(sock, m.chat, html) } catch (e) {
        console.log('[htmladd]', short(e))
        await react('❌')
        return reply('❌ Preview gagal terkirim, menu TIDAK disimpan.\n' + short(e))
      }
      const existed = hasSavedHtml(name)
      saveHtml(name, html, senderKey)
      await react('✅')
      return reply(`✅ Menu HTML *${config.prefix}${name}* ${existed ? 'diperbarui' : 'ditambahkan'} (${Math.ceil(Buffer.byteLength(html) / 1024)} KB).\nBuka dengan ${config.prefix}${name} atau ${config.prefix}html ${name}. Daftar: ${config.prefix}html`)
    } catch (e) {
      console.log('[htmladd]', short(e))
      await react('❌')
      return reply('❌ Gagal menambah menu HTML: ' + short(e))
    }
  }

  if (cmd === 'htmldel') {
    const name = argText.trim().split(/\s+/)[0].toLowerCase().replace(/^\./, '')
    if (!name) return reply(`Format: ${config.prefix}htmldel namamenu`)
    if (isBuiltinHtml(name)) return reply(`❌ *${name}* adalah menu bawaan dan tidak bisa dihapus.`)
    return reply(deleteHtml(name) ? `✅ Menu HTML *${name}* dihapus.` : `❌ Menu HTML *${name}* tidak ada.`)
  }

  if (cmd === 'channelcard') {
    const v = (args[0] || '').toLowerCase()
    const cur = channelCardMode()
    if (!['off', 'link', 'full', 'on'].includes(v)) {
      return reply(
        `Kartu saluran: *${cur.toUpperCase()}*\n\n` +
        `• ${config.prefix}channelcard off  → tanpa kartu (paling aman)\n` +
        `• ${config.prefix}channelcard link → kartu link biru "Centralvex • Md"\n` +
        `• ${config.prefix}channelcard full → link + header saluran & tombol "Lihat saluran"\n\n` +
        `Kalau balasan bot tidak terlihat di orang lain, mulai dari *off*, lalu naikkan satu per satu sambil dites.`
      )
    }
    db.channelCard = v === 'on' ? 'link' : v
    saveDb(db)
    return reply(`✅ Kartu saluran: *${db.channelCard.toUpperCase()}*`)
  }


  if (cmd === 'teruskanpesan') {
    if (isSubbot) return reply('❌ Perintah ini hanya tersedia di bot utama.')
    const mode = argText.trim().toLowerCase()
    if (!['on', 'off'].includes(mode)) return reply(`⚙️ *PENGATURAN RELAY PESAN*\nStatus: ${isMessageForwardingEnabled() ? 'ON' : 'OFF'}\n\nGunakan:\n.teruskanpesan on\n.teruskanpesan off`)
    const enabled = setMessageForwardingEnabled(mode === 'on')
    return reply(`✅ Relay pesan Jadibot sekarang *${enabled ? 'ON' : 'OFF'}*.`)
  }

  if (cmd === 'jadibot') {
    if (isSubbot) return reply('❌ Perintah Jadibot tidak tersedia dari subbot.')
    if (!argText.trim()) return reply(`🤖 *JADIBOT CENTRALVEX*\n\nUntuk menjadikan nomor WhatsApp sebagai bot sementara, ketik:\n.jadibot 628xxxxxxxxxx\n\nAkun akan mendapat pairing code dan bisa memakai perintah tanpa batas (unlimited). Pesan pribadi yang masuk ke akun Jadibot akan diteruskan ke owner CENTRALVEX, dengan pemberitahuan kepada pengirim.`)
    const result = await createJadibot(sock, m.chat, argText.trim().split(/\s+/)[0], (childSock, childMsg, childOptions) => handle(childSock, childMsg, childOptions))
    return reply(result.message)
  }

  if (cmd === 'menu') {
    const left = premId ? premiumLeft(db, premId) : null
    const codyTotal = getCentralvexCategories().reduce((n, c) => n + c.commands.length, 0)
    const totalFeatures = new Set([...OWNER_CMDS, ...PREM_CMDS, ...PUBLIC_CMDS]).size + codyTotal
    return sendMenu(sock, m, m.pushName || 'User', {
      status: isSubbot ? 'Jadibot (unlimited)' : isOwner ? 'Owner' : isPrem ? `Premium (sisa ${left}x)` : 'User',
      mode: db.self ? 'Self' : 'Public',
      totalFeatures,
      extraCategories: [...customGroups(), ...htmlMenuGroups()]
    })
  }

  if (cmd === 'menumedia') return replyMenu('⬇️ *MENU UNDUH*\n.stcaudio\n.download\n.mp3\n.getcode\n.brat\n.bratvid\n.stc\n.qc\n.play\n.pinterest\n.hd\n.music\n.downloader')
  if (cmd === 'downloader') return replyMenu(categoryText('downloader'))
  if (cmd === 'adminmenu') return replyMenu(adminMenuText())
  if (cmd === 'menugame') return replyMenu('🎮 *MENU GAME*\n.game\n.game suit\n.game tebak\n.game kata\n.game mtk\n.slot\n.tictactoe\n.ganteng @tag\n.cantik @tag\n.jodoh @tag @tag\n.tts cowok/cewek teks\n.gtabangkrut\n.html\n.suit @tag\n.leaderboard')
  if (cmd === 'menugroup') return replyMenu('👥 *MENU GRUP*\n.cekidgc\n.cekidch\n.tagall\n.hidetag\n.kick\n.setwelcome\n.setgoodbye\n.autoadd')
  if (cmd === 'menuowner') return replyMenu('👑 *MENU OWNER*\n.addprem\n.undprem\n.listprem\n.self\n.setbanner (foto) / .setbanner video\n.listgc\n.setmenu\n.allmenu\n.channelcard\n.c1\n.addmenu\n.htmladd\n.htmldel\n.antidelete\n.antiedit\n.rvo\n.stcmode\n.update\n.restart\n.logs\n.save\n.testfunc\n.listfunc\n.delfunc\n.teruskanpesan on/off\n$ <kode JavaScript>')

  // ---- .allmenu: semua perintah bot (menu bawaan + semua kategori library AI/Bot/dll)
  // dijadikan SATU pesan panjang, tapi tetap dipisah per kategori biar gampang dibaca ----
  if (cmd === 'allmenu') {
    let txt = `👑 *ALL MENU — SEMUA PERINTAH*\n\n`
    txt += `☹︎ *MENU UTAMA*\n`
    for (const c of [...new Set([...OWNER_CMDS, ...PREM_CMDS, ...PUBLIC_CMDS])].sort()) txt += `☹︎ ${config.prefix}${c}\n`
    for (const cat of getCentralvexCategories()) {
      if (!cat.commands.length) continue
      txt += `\n📂 *${cat.label}* (${cat.commands.length})\n`
      for (const c of cat.commands) txt += `☹︎ ${config.prefix}${c}\n`
    }
    for (const [title, names] of [...customGroups(), ...htmlMenuGroups()]) {
      txt += `\n📂 *${title.replace('📌 ', '')}* (${names.length})\n`
      for (const c of names) txt += `☹︎ ${config.prefix}${c}\n`
    }
    return replyMenu(txt)
  }

  // ---- .addmenu nama | kategori : reply pesan berisi jawaban -> jadi command baru di menu ----
  if (cmd === 'addmenu') {
    const [namePart, catPart] = argText.split('|').map(s => (s || '').trim())
    const name = (namePart || '').toLowerCase()
    const category = (catPart || 'Lainnya').slice(0, 30)
    const usage = `Format: reply pesan jawabannya, lalu ketik\n${config.prefix}addmenu nama | kategori\nContoh: ${config.prefix}addmenu button | kategori menu`
    if (!/^[a-z0-9_]{1,24}$/.test(name)) return reply('❌ Nama command hanya huruf kecil, angka, atau _ (maks 24 karakter).\n' + usage)
    if (OWNER_CMDS.has(name) || PREM_CMDS.has(name) || PUBLIC_CMDS.has(name) || getCentralvexCommand(name) || readCustom()[name] || hasHtmlMenu(name)) {
      return reply(`❌ Nama *${name}* sudah dipakai. Pilih nama lain.`)
    }
    const q = getQuoted(m)
    const body = q ? getText(q.message).trim() : ''
    if (!body) return reply('❌ Reply pesan yang isinya jawaban command ini.\n' + usage)
    if (body.length > 4000) return reply('❌ Jawaban terlalu panjang (maks 4000 karakter).')

    // kalau isinya kelihatan kode JavaScript, cek syntax dulu biar gak nyimpan yang error
    if (/^\s*(async\s+)?function\s|^\s*(const|let|var)\s|=>/.test(body)) {
      const tmpFile = path.join(os.tmpdir(), `cvx-addmenu-${Date.now()}.mjs`)
      fs.writeFileSync(tmpFile, body)
      try { await execp(`node --check "${tmpFile}"`) }
      catch (e) { return reply('❌ Kode error (syntax check gagal), tidak disimpan:\n```' + short(e) + '```') }
      finally { try { fs.unlinkSync(tmpFile) } catch {} }
    }

    const all = readCustom()
    all[name] = { category, text: body, by: senderKey, at: Date.now() }
    writeCustom(all)
    return reply(`✅ Command *${config.prefix}${name}* ditambah ke kategori *${category}*.\nCek: ${config.prefix}menu / ${config.prefix}allmenu`)
  }

  // ---- OWNER FUNCTION MANAGER: simpan & jalankan fungsi JavaScript ----
  const FUNC_FILE = './data/functions.json'
  const readFunctions = () => {
    try {
      const value = JSON.parse(fs.readFileSync(FUNC_FILE, 'utf8'))
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
    } catch { return {} }
  }
  const writeFunctions = (value) => {
    fs.mkdirSync('./data', { recursive: true })
    fs.writeFileSync(FUNC_FILE, JSON.stringify(value, null, 2))
  }
  const validFuncName = (value) => /^[a-z0-9_-]{1,32}$/i.test(value)

  // Ambil nama fungsi dari source: async function X / function X / const X = ...
  const extractFuncName = (src) => {
    let m = src.match(/(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/)
    if (m) return m[1]
    m = src.match(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(?/)
    if (m) return m[1]
    m = src.match(/^([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(?/m)
    if (m) return m[1]
    return null
  }

  if (cmd === 'save') {
    const name = (args[0] || '').toLowerCase()
    if (!validFuncName(name)) return reply(`Format: ${config.prefix}save nama\nReply pesan berisi KODE JavaScript fungsi.`)
    const quoted = getQuoted(m)
    const source = quoted ? getText(quoted.message).trim() : ''
    if (!source) return reply('❌ Reply pesan berisi kode fungsi JavaScript, lalu ketik .save nama.\nContoh fungsi:\n```\nasync function DelayNewV1(sock, target) { ... }\n```')
    if (source.length > 20000) return reply('❌ Kode terlalu panjang. Maksimal 20.000 karakter.')
    if (!extractFuncName(source)) return reply('❌ Tidak terdeteksi nama fungsi. Pastikan bentuknya `async function Nama(sock, target) {}` atau `const Nama = async (sock, target) => {}`.')
    const functions = readFunctions()
    functions[name] = { source, savedAt: new Date().toISOString() }
    writeFunctions(functions)
    return reply(`✅ Fungsi *${name}* disimpan (${source.length} karakter).\nJalankan: ${config.prefix}testfunc ${name} 628xxxx 1`)
  }

  if (cmd === 'testfunc') {
    const [nameRaw, numberRaw, loopRaw] = args
    const name = (nameRaw || '').toLowerCase()
    if (!validFuncName(name) || !numberRaw) return reply(`Format: ${config.prefix}testfunc nama 628xxxx [loop]\nContoh: ${config.prefix}testfunc DelayNewV1 6281234567890 1`)
    const number = normNum(numberRaw)
    if (!/^62\d{8,13}$/.test(number)) return reply('❌ Nomor tidak valid. Gunakan format 62xxxxxxxxxx.')

    const loops = loopRaw == null ? 1 : Number(loopRaw)
    if (!Number.isInteger(loops) || loops < 1) return reply('❌ Jumlah loop minimal 1.')
    if (loops > 100) return reply('❌ Untuk keamanan, loop dibatasi 100 kali per perintah.')

    const item = readFunctions()[name]
    if (!item?.source) return reply(`❌ Fungsi *${name}* tidak ditemukan. Simpan dulu dengan reply kode lalu .save ${name}.`)

    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
    let fn
    try {
      const fnName = extractFuncName(item.source)
      const factory = new AsyncFunction(
        'sock', 'config', 'logger',
        `${item.source}\n;return typeof ${fnName} === 'function' ? ${fnName} : null;`
      )
      fn = await factory(sock, config, { info: () => {}, error: () => {}, warn: () => {}, debug: () => {} })
    } catch (e) {
      return reply('❌ Syntax error pada fungsi:\n```' + short(e) + '```')
    }
    if (typeof fn !== 'function') return reply('❌ Source tidak menghasilkan fungsi yang bisa dipanggil.')

    const target = `${number}@s.whatsapp.net`
    await react('⏳')
    let ok = 0, fail = 0, lastErr = null
    for (let i = 0; i < loops; i++) {
      try {
        await Promise.race([
          fn(sock, target),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout 60s')), 60000))
        ])
        ok++
      } catch (e) {
        fail++
        lastErr = e
        console.log(`[cvx] testfunc ${name} loop ${i + 1} gagal:`, short(e))
      }
    }
    await react(fail === 0 ? '✅' : '⚠️')
    return reply(
      `🧪 *TEST FUNC — ${name}*\n` +
      `Target: ${number}\n` +
      `Loop: ${loops}x\n` +
      `✅ Sukses: ${ok}\n` +
      `❌ Gagal: ${fail}` +
      (lastErr ? `\n\nError terakhir: ${short(lastErr)}` : '')
    )
  }

  if (cmd === 'listfunc') {
    const entries = Object.entries(readFunctions())
    if (!entries.length) return reply('Belum ada fungsi tersimpan.')
    const lines = entries.map(([n, v], i) => `${i + 1}. ${n} (${v.source?.length || 0} chars)`)
    return reply(`📦 *Fungsi tersimpan (${entries.length})*\n${lines.join('\n')}`)
  }

  if (cmd === 'delfunc') {
    const name = (args[0] || '').toLowerCase()
    if (!validFuncName(name)) return reply(`Format: ${config.prefix}delfunc nama`)
    const functions = readFunctions()
    if (!functions[name]) return reply(`❌ Fungsi *${name}* tidak ditemukan.`)
    delete functions[name]
    writeFunctions(functions)
    return reply(`✅ Fungsi *${name}* dihapus.`)
  }

  // ---- manajemen premium: tiap nomor dapat JATAH PAKAI (bukan langganan tanpa batas) ----
  // .addprem 62xxx [jatah]  -> tambah/reset jatah nomor itu (default config.addpremDefaultQuota)
  // .addprem all [jatah]    -> semua member grup yang BELUM premium diberi jatah segitu (yang sudah premium dilewati)
  if (cmd === 'addprem') {
    const parts = argText.trim().split(/\s+/)
    const isAll = parts[0]?.toLowerCase() === 'all'
    const quotaArg = parseInt(parts[1] ?? (isAll ? '' : parts[1]), 10)
    const quota = Number.isFinite(quotaArg) && quotaArg > 0 ? quotaArg : config.addpremDefaultQuota

    if (isAll) {
      if (!m.chat.endsWith('@g.us')) return reply('❌ .addprem all cuma bisa dipakai di dalam grup.')
      await react('⏳')
      try {
        const meta = await sock.groupMetadata(m.chat)
        const nums = meta.participants.map(p => digits(p.id)).filter(n => n && n.length >= 8)
        let added = 0
        for (const n of nums) if (!isPremium(db, n)) { addPremium(db, n, quota); added++ }
        saveDb(db)
        await react('✅')
        return reply(`✅ ${added} anggota grup baru ditambahkan ke Premium, masing-masing ${quota}x pakai.\n(Yang sudah Premium sebelumnya tidak diubah. Total Premium sekarang: ${Object.keys(db.premium).length})`)
      } catch (e) {
        console.log('[cvx] addprem all gagal:', short(e))
        await react('❌')
        return reply('❌ Gagal ambil daftar anggota grup: ' + short(e))
      }
    }

    const ctx = ctxOf(m)
    const target = normNum(parts[0]) || digits(ctx?.mentionedJid?.[0])  // reply-tanpa-mention sengaja tidak dipakai, rawan salah sasaran (LID/bot sendiri)
    if (!target || target.length < 8) {
      return reply(`Contoh: ${config.prefix}addprem 62812xxxxxxx [jatah]\natau ${config.prefix}addprem all [jatah] (di grup)\n(atau reply pesan orangnya)`)
    }
    const already = isPremium(db, target)
    addPremium(db, target, quota)
    saveDb(db)
    return reply(already
      ? `✅ Jatah ${target} di-reset jadi ${quota}x pakai.`
      : `✅ ${target} sekarang Premium, ${quota}x pakai.`)
  }

  if (cmd === 'undprem') {
    const ctx = ctxOf(m)
    const target = normNum(argText) || digits(ctx?.mentionedJid?.[0])
    if (!target || target.length < 8) return reply(`Contoh: ${config.prefix}undprem 62812xxxxxxx\n(atau reply pesan orangnya)`)
    if (!isPremium(db, target)) return reply(`ℹ️ ${target} bukan Premium.`)
    removePremium(db, target); saveDb(db)
    return reply(`✅ ${target} dicabut dari Premium.`)
  }

  if (cmd === 'listprem') {
    const entries = Object.entries(db.premium)
    if (!entries.length) return reply('Belum ada user Premium.')
    const lines = entries.map(([n, p], i) => `${i + 1}. ${n} — ${Math.max(0, p.quota - p.used)}/${p.quota} tersisa`)
    return reply('⭐ *Premium*\n' + lines.join('\n'))
  }

  if (cmd === 'self') {
    const v = (args[0] || '').toLowerCase()
    if (v !== 'on' && v !== 'off') return reply(`Mode sekarang: *${db.self ? 'SELF (owner saja)' : 'PUBLIC'}*\nPakai: ${config.prefix}self on / off`)
    db.self = v === 'on'; saveDb(db)
    return reply(db.self ? '🔒 Mode *SELF ON*: hanya owner yang bisa pakai bot.' : '🔓 Mode *SELF OFF*: owner + Premium bisa pakai fitur, semua user bisa .menu.')
  }

  // ---- pengaturan format stiker bersuara (buat ngetes tanpa buka Termux) ----
  if (cmd === 'stcmode') {
    const st = { ...DEF_STC, ...db.stc }
    if (!args.length) {
      return reply(`🎚️ Mode stiker bersuara: *${st.fmt} ${st.via} ${st.mime}*\n\nGanti: ${config.prefix}stcmode <ogg|mp3> <http|file> <mpeg|native>\nContoh: ${config.prefix}stcmode mp3 file mpeg\nReset: ${config.prefix}stcmode reset`)
    }
    if (args[0] === 'reset') { db.stc = { ...DEF_STC } }
    else {
      for (const a of args.map(x => x.toLowerCase())) {
        if (a === 'ogg' || a === 'mp3') st.fmt = a
        else if (a === 'http' || a === 'file') st.via = a
        else if (a === 'mpeg' || a === 'native') st.mime = a
      }
      db.stc = st
    }
    saveDb(db)
    const n = db.stc
    return reply(`✅ Mode: *${n.fmt} ${n.via} ${n.mime}*\nCoba lagi .stcaudio`)
  }

  // .setbanner (reply foto) = banner foto | .setbanner video (reply video) = banner video | .setbanner reset = hapus banner video
  if (cmd === 'setbanner') {
    const sub = (args[0] || '').toLowerCase()
    if (sub === 'reset') {
      let removed = false
      try { if (fs.existsSync(BANNER_VIDEO)) { fs.unlinkSync(BANNER_VIDEO); removed = true } } catch {}
      return reply(removed ? '✅ Banner video dihapus. Menu kembali memakai banner foto.' : 'ℹ️ Tidak ada banner video yang terpasang.')
    }
    const own = unwrap(m.message)
    const q = getQuoted(m)
    const vid = own?.videoMessage ? { key: m.key, message: own } : (q?.message?.videoMessage ? q : null)
    const img = own?.imageMessage ? { key: m.key, message: own } : (q?.message?.imageMessage ? q : null)
    fs.mkdirSync('./data', { recursive: true })

    if (sub === 'video' || (vid && !img)) {
      if (!vid) return reply(`Reply sebuah video dengan ${config.prefix}setbanner video`)
      await react('⏳')
      const raw = tmp('mp4')
      const out = tmp('mp4')
      try {
        fs.writeFileSync(raw, await dl(sock, vid))
        // maks 8 detik, tinggi maks 640px, H.264 baseline tanpa suara: ringan dan paling kompatibel
        await execp(`ffmpeg -y -i "${raw}" -t 8 -vf "scale=-2:'min(640,ih)',format=yuv420p" -c:v libx264 -profile:v baseline -level 3.0 -preset veryfast -crf 26 -an -movflags +faststart "${out}"`, { maxBuffer: 1024 * 1024 * 20 })
        const size = fs.statSync(out).size
        if (size > 3 * 1024 * 1024) throw new Error('hasil video masih >3MB, pakai video yang lebih pendek')
        fs.copyFileSync(out, BANNER_VIDEO)
        await react('✅')
        return reply(`✅ Banner video diganti (${(size / 1024).toFixed(0)} KB). Coba ketik ${config.prefix}menu\n\nKalau di HP tampil buram / tidak bisa diputar, ketik ${config.prefix}setbanner reset.`)
      } catch (e) {
        console.log('[cvx] setbanner video gagal:', short(e))
        await react('❌')
        return reply('❌ Gagal memproses video: ' + short(e))
      } finally { clean(raw, out) }
    }

    if (!img) return reply(`Reply sebuah foto dengan ${config.prefix}setbanner\nBanner video: reply video dengan ${config.prefix}setbanner video\nHapus banner video: ${config.prefix}setbanner reset`)
    try {
      fs.writeFileSync(BANNER, await dl(sock, img))
      try { fs.unlinkSync(BANNER_VIDEO) } catch {}   // banner foto baru menggantikan banner video
      return reply('✅ Banner berhasil diganti. Coba ketik .menu')
    } catch (e) {
      console.log('[cvx] setbanner gagal:', short(e))
      return reply('❌ Gagal ambil foto: ' + short(e))
    }
  }

  // ---- hotpatch menu: kalau .menu lagi bug, reply kode lib/menu.js yang baru
  // dengan .setmenu. Dicek dulu syntax-nya (node --check) sebelum ditimpa, dan
  // versi lama selalu dibackup ke data/menu-backup/ supaya bisa dikembalikan
  // lewat ".setmenu reset". .setbanner sama sekali tidak kepengaruh fitur ini. ----
  if (cmd === 'setmenu') {
    const menuPath = path.join(APP, 'lib', 'menu.js')
    const backupDir = path.join(APP, 'data', 'menu-backup')
    fs.mkdirSync(backupDir, { recursive: true })

    if ((args[0] || '').toLowerCase() === 'reset') {
      const files = fs.readdirSync(backupDir).filter(f => f.endsWith('.js')).sort()
      const last = files[files.length - 1]
      if (!last) return reply('❌ Belum ada backup menu untuk dikembalikan.')
      fs.copyFileSync(path.join(backupDir, last), menuPath)
      await react('✅')
      return reply(`✅ Menu dikembalikan ke backup *${last}*.\nKetik ${config.prefix}restart supaya aktif.`)
    }

    const q = getQuoted(m)
    const code = q ? getText(q.message).trim() : ''
    if (!code) {
      return reply(`Reply isi LENGKAP kode baru lib/menu.js, lalu ketik ${config.prefix}setmenu\n\nKetik ${config.prefix}setmenu reset untuk kembali ke backup terakhir.`)
    }
    if (!/export\s+function\s+getMenuText/.test(code) || !/export\s+(async\s+)?function\s+sendMenu/.test(code)) {
      return reply('❌ Kode yang di-reply harus isi lengkap lib/menu.js (wajib ada `export function getMenuText` dan `export async function sendMenu`).')
    }

    await react('⏳')
    const tmpFile = path.join(os.tmpdir(), `cvx-setmenu-${Date.now()}.mjs`)
    fs.writeFileSync(tmpFile, code)
    try {
      await execp(`node --check "${tmpFile}"`)
    } catch (e) {
      await react('❌')
      return reply('❌ Kode error (gagal syntax check), menu TIDAK diubah:\n```' + short(e) + '```')
    } finally {
      try { fs.unlinkSync(tmpFile) } catch {}
    }

    const backupName = `menu-${Date.now()}.js`
    try { fs.copyFileSync(menuPath, path.join(backupDir, backupName)) } catch {}
    fs.writeFileSync(menuPath, code)
    await react('✅')
    return reply(`✅ Menu kustom tersimpan (backup: data/menu-backup/${backupName}).\nKetik ${config.prefix}restart supaya menu baru aktif, lalu coba ${config.prefix}menu lagi.\n.setbanner tidak terpengaruh, tetap jalan seperti biasa.`)
  }

  // ---- antidelete / antiedit: kirim ulang ke owner kalau ada pesan yang dihapus/diedit.
  // Listener-nya ada di index.js (messages.update); di sini cuma toggle on/off-nya ----
  if (cmd === 'antidelete') {
    const v = (args[0] || '').toLowerCase()
    if (v !== 'on' && v !== 'off') return reply(`Status antidelete sekarang: *${db.antidelete ? 'ON' : 'OFF'}*\nPakai: ${config.prefix}antidelete on / off`)
    db.antidelete = v === 'on'; saveDb(db)
    return reply(db.antidelete ? '🛡️ Antidelete *ON*: pesan yang dihapus akan dikirim ulang ke owner.' : '🛡️ Antidelete *OFF*.')
  }
  if (cmd === 'antiedit') {
    const v = (args[0] || '').toLowerCase()
    if (v !== 'on' && v !== 'off') return reply(`Status antiedit sekarang: *${db.antiedit ? 'ON' : 'OFF'}*\nPakai: ${config.prefix}antiedit on / off`)
    db.antiedit = v === 'on'; saveDb(db)
    return reply(db.antiedit ? '🛡️ Antiedit *ON*: pesan yang diedit akan dilaporkan ke owner (versi lama vs baru).' : '🛡️ Antiedit *OFF*.')
  }

  // ---- kontrol bot dari WhatsApp (tanpa buka Termux) ----
  const underPm2 = process.env.pm_id !== undefined || process.env.CVX_LOOP === '1'   // dijaga pm2 atau start.sh
  if (cmd === 'restart') {
    if (!underPm2) return reply('⚠️ Bot tidak dijaga pm2/start.sh, restart manual di Termux.')
    await reply('🔄 Restart...')
    return setTimeout(() => process.exit(0), 1000)
  }

  if (cmd === 'logs') {
    const file = process.env.pm_out_log_path || process.env.CVX_LOG
    if (!file || !fs.existsSync(file)) return reply('Log tidak tersedia.')
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n').slice(-15).join('\n')
    return reply('```' + lines.slice(-1500) + '```')
  }

  if (cmd === 'update') {
    // kirim file ZIP bot dengan caption .update (atau reply ZIP-nya)
    const own = unwrap(m.message)
    const q = getQuoted(m)
    const target = own?.documentMessage ? { key: m.key, message: own } : (q?.message?.documentMessage ? q : null)
    if (!target) return reply('Kirim file ZIP bot dengan caption .update\n(atau reply ZIP-nya dengan .update)')
    await react('⏳')
    const work = path.join(os.tmpdir(), 'cvx-upd-' + Date.now())
    try {
      fs.mkdirSync(work, { recursive: true })
      const zip = path.join(work, 'bot.zip')
      fs.writeFileSync(zip, await dl(sock, target))
      const dir = path.join(work, 'x')
      await execp(`unzip -o "${zip}" -d "${dir}"`, { maxBuffer: 1024 * 1024 * 20 })
      const root = fs.existsSync(path.join(dir, 'centralvex-bot', 'index.js')) ? path.join(dir, 'centralvex-bot') : dir
      if (!fs.existsSync(path.join(root, 'index.js'))) throw new Error('ZIP bukan file bot (index.js tidak ada)')

      const pkgOld = fs.readFileSync(path.join(APP, 'package.json'), 'utf8')
      fs.cpSync(root, APP, {
        recursive: true, force: true,
        filter: (src) => !/(^|[\\/])(session|node_modules|data)([\\/]|$)/.test(path.relative(root, src))
      })
      const pkgNew = fs.readFileSync(path.join(APP, 'package.json'), 'utf8')
      if (pkgOld !== pkgNew) {
        await reply('📦 Dependensi berubah, install dulu (bisa beberapa menit)...')
        await execp('npm install --no-audit --no-fund', { cwd: APP, timeout: 20 * 60 * 1000, maxBuffer: 1024 * 1024 * 20 })
      }
      await react('✅')
      await reply(underPm2 ? '✅ Update selesai. Bot restart sebentar...' : '✅ Update selesai. Jalankan ulang bot di Termux.')
      if (underPm2) setTimeout(() => process.exit(0), 1500)
    } catch (e) {
      console.log('[cvx] update gagal:', short(e))
      await react('❌')
      reply('❌ Update gagal: ' + short(e))
    } finally { try { fs.rmSync(work, { recursive: true, force: true }) } catch {} }
    return
  }

  // .rvo : reply pesan sekali-lihat -> dikirim jadi biasa
  if (cmd === 'rvo') {
    const q = getQuoted(m)
    if (!q) return reply('Reply pesan sekali-lihat dengan .rvo')
    await react('⏳')
    try {
      const msg = q.message
      const type = Object.keys(msg || {}).find(k => ['imageMessage', 'videoMessage', 'audioMessage'].includes(k))
      if (!type) throw new Error('pesan yang di-reply bukan foto/video/audio')
      if (!msg[type].viewOnce) throw new Error('pesan itu bukan sekali-lihat (view once)')

      const mediaType = type === 'videoMessage' ? 'video' : type === 'audioMessage' ? 'audio' : 'image'
      const stream = await downloadContentFromMessage(msg[type], mediaType)
      let buf = Buffer.from([])
      for await (const chunk of stream) buf = Buffer.concat([buf, chunk])

      const caption = msg[type].caption || ''
      if (type === 'videoMessage') await sock.sendMessage(m.chat, { video: buf, caption }, { quoted: m })
      else if (type === 'imageMessage') await sock.sendMessage(m.chat, { image: buf, caption }, { quoted: m })
      else await sock.sendMessage(m.chat, { audio: buf, mimetype: 'audio/mpeg', ptt: true }, { quoted: m })
      await react('✅')
    } catch (e) {
      console.log('[cvx] rvo gagal:', short(e))
      await react('❌')
      reply('❌ Gagal buka: ' + short(e))
    }
    return
  }

  // .brat <teks> : stiker teks polos ala brat | .bratvid <teks> : teks muncul kata demi kata
  if (cmd === 'brat' || cmd === 'bratvid') {
    const q = getQuoted(m)
    const txt = (argText || (q && getText(q.message)) || '').trim().slice(0, cmd === 'bratvid' ? 120 : 150)
    if (!txt) return reply(`Contoh: ${config.prefix}${cmd} anjay selebew`)
    await react('⏳')
    let f
    try {
      f = await (cmd === 'bratvid' ? toBratVid(txt) : toBrat(txt))
      await sock.sendMessage(m.chat, { sticker: { url: f } }, { quoted: m })
      await react('✅')
    } catch (e) {
      console.log('[cvx]', cmd, 'gagal:', short(e))
      await react('❌')
      reply('❌ Gagal bikin brat: ' + short(e))
    } finally { clean(f) }
    return
  }

  // .stc [teks] : reply foto (atau video) -> stiker biasa tanpa audio, teks opsional ditaruh di tengah bawah
  if (cmd === 'stc') {
    await react('⏳')
    let src, out
    try {
      const own = unwrap(m.message)
      const q = getQuoted(m)
      const img = own?.imageMessage ? { key: m.key, message: own } : (q?.message?.imageMessage ? q : null)
      const vid = own?.videoMessage ? { key: m.key, message: own } : (q?.message?.videoMessage ? q : null)
      if (!img && !vid) {
        await react('❌')
        return reply(`Reply sebuah foto dengan ${config.prefix}stc\n(video juga bisa, jadi stiker gerak)\nTambahkan teks: ${config.prefix}stc Memet`)
      }
      const text = argText.trim() || null
      if (img) { src = saveBuf(await dl(sock, img), 'jpg'); out = await toStickerImage(src, text) }
      else { src = saveBuf(await dl(sock, vid), 'mp4'); out = await toStickerWebpText(src, await effectiveDuration(src), text) }
      await sock.sendMessage(m.chat, { sticker: { url: out } }, { quoted: m })
      await react('✅')
    } catch (e) {
      console.log('[cvx] stc gagal:', short(e))
      await react('❌')
      reply('❌ Gagal bikin stiker: ' + short(e))
    } finally { clean(src, out) }
    return
  }

  if (cmd === 'download') {
    const url = getUrl(argText)
    if (!url) return reply(`Contoh: ${config.prefix}download https://vt.tiktok.com/xxxx`)
    await react('⏳')
    let video
    try {
      video = await downloadVideo(url)
      await sock.sendMessage(m.chat, { video: fs.readFileSync(video), caption: `✅ by ${config.by}` }, { quoted: m })
      await react('✅')
    } catch (e) {
      console.log('[cvx] download gagal:', short(e))
      await react('❌')
      reply('❌ Gagal download: ' + short(e))
    } finally { clean(video) }
    return
  }

  // .mp3 <link> : download audio penuh (tanpa batas durasi) dari TikTok/YouTube/dll
  if (cmd === 'mp3') {
    const url = getUrl(argText)
    if (!url) return reply(`Contoh: ${config.prefix}mp3 https://youtu.be/xxxx`)
    await react('⏳')
    let video, mp3
    try {
      video = await downloadVideo(url)
      mp3 = await toAudioMp3(video, null)   // null = ambil audio penuh, tanpa dipotong
      await sock.sendMessage(m.chat, { audio: { url: mp3 }, mimetype: 'audio/mpeg', ptt: false }, { quoted: m })
      await react('✅')
    } catch (e) {
      console.log('[cvx] mp3 gagal:', short(e))
      await react('❌')
      reply('❌ Gagal ambil audio: ' + short(e))
    } finally { clean(video, mp3) }
    return
  }

  // .stcaudio : reply video / link -> stiker KOTAK + audio, size <1MB.
  // Stiker (gambar) max config.maxSecondsAudio (WA sendiri yang motong playback-nya, jadi gak ada untungnya diset tinggi2),
  // audio max config.maxAudioTrackSeconds (ini yang beneran bisa panjang)
  if (cmd === 'stcaudio') {
    await react('⏳')
    let video, webp, audio, stage = 'ambil video'
    // format: .stcaudio <link/reply> [durasi]
    //   durasi kosong  -> 15 detik
    //   durasi angka   -> 1..20 detik (lebih dari 20 ditolak)
    //   durasi "asli"  -> durasi asli video (dipotong ke 20 kalau lebih panjang)
    const durToken = argText.replace(/https?:\/\/\S+/gi, '').trim().toLowerCase()
    const asli = durToken === 'asli'
    let targetSec = 15
    if (durToken && !asli) {
      const n = Number(durToken)
      if (!Number.isFinite(n) || n < 1) {
        await react('❌')
        return reply(`❌ Durasi harus angka 1-20 atau "asli".\nContoh: ${config.prefix}stcaudio <link> 10\n${config.prefix}stcaudio <link> asli`)
      }
      if (n > 20) {
        await react('❌')
        return reply('❌ Durasi maksimal 20 detik.')
      }
      targetSec = Math.floor(n)
    }
    const maxSec = asli ? 20 : targetSec
    const stickerCands = asli ? [20, 15, 10, 8] : [...new Set([targetSec, 10, 8].filter(x => x <= targetSec))]
    try {
      video = await resolveVideo(sock, m, argText)
      if (!video) {
        await react('❌')
        return reply(`Reply sebuah video dengan ${config.prefix}stcaudio\n(atau ${config.prefix}stcaudio <link TikTok>)`)
      }
      stage = 'cek video & audio'
      if (!(await hasVideoStream(video))) {
        await react('❌')
        return reply('❌ Link/video ini nggak punya gambar video (kemungkinan TikTok mode foto/slideshow yang cuma ada musiknya). .stcaudio butuh video.')
      }
      if (!(await hasAudioStream(video))) {
        await react('❌')
        return reply('❌ Video ini nggak ada suaranya (silent/bisu), .stcaudio butuh video yang ada audionya.')
      }

      stage = 'bikin stiker & audio'
      const st = { ...DEF_STC, ...db.stc }
      const mkAudio = st.fmt === 'mp3' ? toAudioMp3 : toAudioOgg
      // stiker: coba 15 detik dulu, kalau hasilnya kegedean turun ke 10 lalu 8
      // (lihat makeAdaptiveStickerWebp di lib/media.js). audio: dipotong maks
      // config.maxAudioTrackSeconds (20 detik) -> suara tetap lanjut walau
      // tampilan stikernya udah berhenti duluan. Video yang lebih pendek dari
      // semua kandidat dipakai durasi aslinya (gak dipaksa/dipotong).
      const audioSec = await effectiveDuration(video, true, maxSec)
      const build = () => Promise.all([
        makeAdaptiveStickerWebp(video, stickerCands),
        mkAudio(video, audioSec)
      ])
      let built
      try {
        built = await build()
      } catch (e1) {
        // percobaan pertama gagal -> transcode ulang ke H.264/AAC lalu coba lagi
        console.log('[cvx] stcaudio percobaan 1 gagal, normalisasi video:', short(e1))
        stage = 'normalisasi video'
        const fixed = await normalizeVideo(video)
        clean(video)
        video = fixed
        stage = 'bikin stiker & audio'
        built = await build()
      }
      const [stickerResult, audioFile] = built
      webp = stickerResult.webp
      audio = audioFile
      console.log(`[cvx] stcaudio: stiker dipakai ${stickerResult.sec}s (${(stickerResult.size / 1024).toFixed(0)}KB), audio ${audioSec}s`)
      stage = 'kirim stiker bersuara'
      try {
        await sendSoundSticker(sock, m, webp, audio, st)
      } catch (e) {
        // fallback selalu kirim terpisah biar audio tetap ada
        stage = 'kirim stiker + audio terpisah'
        await sock.sendMessage(m.chat, { sticker: { url: webp } }, { quoted: m })
        const mime = st.fmt === 'mp3' ? 'audio/mpeg' : 'audio/ogg; codecs=opus'
        await sock.sendMessage(m.chat, { audio: { url: audio }, mimetype: mime, ptt: st.fmt !== 'mp3' }, { quoted: m })
      }
      await react('✅')
    } catch (e) {
      console.log('[cvx] stcaudio gagal di', stage + ':', short(e))
      await react('❌')
      reply(`❌ Gagal di tahap *${stage}*\n${short(e)}`)
    } finally { clean(video, webp, audio) }
    return
  }

  // .qc [warna] <pesan> : stiker kutipan — nama & foto profil pengirim + bubble warna
  if (cmd === 'qc') {
    const parts = argText.trim().split(/\s+/)
    const hasColor = QC_COLORS[parts[0]?.toLowerCase()]
    const color = hasColor ? parts[0].toLowerCase() : config.qcDefaultColor
    const text = (hasColor ? parts.slice(1) : parts).join(' ').trim()
    if (!text) return reply(`Contoh: ${config.prefix}qc pesannya\n${config.prefix}qc putih pesannya\nWarna: ${Object.keys(QC_COLORS).join(', ')}`)
    await react('⏳')
    let out
    try {
      out = await toQc(sock, m, color, text.slice(0, 140))
      await sock.sendMessage(m.chat, { sticker: { url: out } }, { quoted: m })
      await react('✅')
    } catch (e) {
      console.log('[cvx] qc gagal:', short(e))
      await react('❌')
      reply('❌ Gagal bikin qc: ' + short(e))
    } finally { clean(out) }
    return
  }

  // .play <judul> : cari & kirim lagu (API scraper pihak ketiga), + tombol ambil versi video
  if (cmd === 'play') {
    if (!argText.trim()) return reply(`Contoh: ${config.prefix}play laskar cinta`)
    await react('⏳')
    let song = null
    try {
      song = await playSong(argText)
      const caption = `「 Centralvex Play 」\n` +
        `Judul   : ${song.title}\n` +
        `Channel : ${song.author}\n` +
        `Durasi  : ${song.duration}\n` +
        `Sumber  : by ${config.by}`
      // 1) foto (thumbnail) + semua keterangan dulu. Kalau gagal (sering kejadi
      // di akun WA Business), turun ke teks biasa supaya tetap ada balasan.
      try {
        if (song.thumb) await sock.sendMessage(m.chat, { image: { url: song.thumb }, caption }, { quoted: m })
        else await sock.sendMessage(m.chat, { text: caption }, { quoted: m })
      } catch (e) {
        console.log('[cvx] play: kirim keterangan gagal:', short(e))
        await sock.sendMessage(m.chat, { text: caption }, { quoted: m })
      }
      // 2) baru audionya menyusul. Kalau gagal, kirim link langsungnya.
      try {
        await sock.sendMessage(m.chat, { audio: { url: song.audioUrl }, mimetype: 'audio/mpeg', ptt: false }, { quoted: m })
      } catch (e) {
        console.log('[cvx] play: kirim audio gagal:', short(e))
        const link = song.url || (/^https?:/.test(song.audioUrl) ? song.audioUrl : '')
        await sock.sendMessage(m.chat, { text: `🎵 Audio gagal dikirim langsung.${link ? `\nLink: ${link}` : ''}` }, { quoted: m })
      }
      await react('✅')
    } catch (e) {
      console.log('[cvx] play gagal:', String(e?.message || e).slice(0, 300))
      // cadangan: jalur unduh bawaan command play lain (beberapa layanan unduh bergantian).
      // Kalau pencarian YouTube tadi sudah menemukan videonya, pakai link-nya supaya judulnya tepat.
      const alt = getCentralvexCommand('play')
      if (alt) {
        try {
          const target = e?.video?.url || argText
          await react('🔄')
          // audio dari command cadangan dicek & dikonversi ke MP3 asli dulu; yang rusak tidak pernah terkirim
          const guard = Object.create(sock)
          guard.sendMessage = async (jid, content, opts) => {
            if (content?.audio && Buffer.isBuffer(content.audio)) {
              const n = await normalizeAudioBuffer(content.audio)
              try { return await sock.sendMessage(jid, { ...content, audio: n.buffer, mimetype: 'audio/mpeg' }, opts) } finally { clean(n.file) }
            }
            return sock.sendMessage(jid, content, opts)
          }
          await runCentralvexCommand(guard, m, alt, { args: [target], text: target, isOwner, reply, prefix: config.prefix })
          return
        } catch (e2) {
          console.log('[cvx] play cadangan gagal:', String(e2?.message || e2).slice(0, 200))
        }
      }
      await react('❌')
      reply('❌ Gagal ambil lagu: ' + String(e?.message || e).slice(0, 220))
    } finally { clean(song?.tmpFile) }
    return
  }

  if (cmd === 'playvid') {
    const url = getUrl(argText)
    if (!url) return reply(`Contoh: ${config.prefix}playvid <link video>`)
    await react('⏳')
    let video
    try {
      video = await downloadVideo(url)
      await sock.sendMessage(m.chat, { video: fs.readFileSync(video), caption: `✅ by ${config.by}` }, { quoted: m })
      await react('✅')
    } catch (e) {
      console.log('[cvx] playvid gagal:', short(e))
      await react('❌')
      reply('❌ Gagal ambil video: ' + short(e))
    } finally { clean(video) }
    return
  }

  // .pinterest <kata kunci> : kirim 1 gambar pertama dari hasil pencarian
  if (cmd === 'pinterest') {
    if (!argText.trim()) return reply(`Contoh: ${config.prefix}pinterest foto kucing`)
    await react('⏳')
    try {
      const imgUrl = await pinterestSearch(argText)
      await sock.sendMessage(m.chat, { image: { url: imgUrl }, caption: `🔎 "${argText}" — by ${config.by}` }, { quoted: m })
      await react('✅')
    } catch (e) {
      console.log('[cvx] pinterest gagal:', short(e))
      await react('❌')
      reply('❌ Gagal cari gambar: ' + short(e))
    }
    return
  }

  // .getcode <url> : ambil source HTML halaman, dikirim sebagai dokumen
  if (cmd === 'getcode') {
    const url = getUrl(argText)
    if (!url) return reply(`Contoh: ${config.prefix}getcode https://example.com`)
    await react('⏳')
    let html
    try {
      html = await getHtmlCode(url)
      const host = new URL(url).hostname.replace(/[^a-z0-9.-]/gi, '_')
      await sock.sendMessage(m.chat, {
        document: fs.readFileSync(html),
        mimetype: 'text/html',
        fileName: `source-${host}.html`,
        caption: `📄 *Source HTML*\n🔗 ${url}\nby ${config.by}`
      }, { quoted: m })
      await react('✅')
    } catch (e) {
      console.log('[cvx] getcode gagal:', short(e))
      await react('❌')
      reply('❌ Gagal ambil source: ' + short(e))
    } finally { clean(html) }
    return
  }

  // .cekidgc : ID grup saat ini (buat keperluan setting / debug, tanpa API luar)
  if (cmd === 'cekidgc') {
    if (!m.chat.endsWith('@g.us')) return reply('❌ Perintah ini cuma jalan di dalam grup.')
    return reply(`🆔 ID grup ini:\n${m.chat}`)
  }

  // .cekidch <link channel> : info channel WA dari link undangannya (fitur Baileys resmi, tanpa API luar)
  if (cmd === 'cekidch') {
    const link = argText.trim()
    const code = link.split('https://whatsapp.com/channel/')[1]
    if (!code) return reply(`Contoh: ${config.prefix}cekidch https://whatsapp.com/channel/xxxx`)
    try {
      const res = await sock.newsletterMetadata('invite', code)
      return reply(`📡 *Info Channel*\nNama      : ${res.name}\nID        : ${res.id}\nPengikut  : ${res.subscribers}\nStatus    : ${res.state}`)
    } catch (e) {
      return reply('❌ Gagal ambil info channel: ' + short(e))
    }
  }

  // .listgc : daftar grup yang diikuti bot (owner saja, karena ini info sensitif)
  if (cmd === 'listgc') {
    try {
      const all = await sock.groupFetchAllParticipating()
      const groups = Object.values(all)
      if (!groups.length) return reply('Bot belum ada di grup manapun.')
      const lines = groups.map((g, i) => `${i + 1}. ${g.subject} (${g.participants.length} member)\n   ↳ ${g.id}`)
      return reply(`📋 *Grup diikuti* (${groups.length})\n` + lines.join('\n'))
    } catch (e) {
      return reply('❌ Gagal ambil daftar grup: ' + short(e))
    }
  }

  // .tagall <pesan> : mention semua member grup (kelihatan teksnya)
  if (cmd === 'tagall') {
    if (!m.chat.endsWith('@g.us')) return reply('❌ Perintah ini cuma jalan di dalam grup.')
    try {
      const meta = await sock.groupMetadata(m.chat)
      const members = meta.participants.map(p => p.id)
      const text2 = (argText.trim() || 'Panggilan untuk semua member') + '\n\n' + members.map(j => `@${digits(j)}`).join(' ')
      return sock.sendMessage(m.chat, { text: text2, mentions: members }, { quoted: m })
    } catch (e) {
      return reply('❌ Gagal tagall: ' + short(e))
    }
  }

  // .hidetag <pesan> : mention semua member tapi nomornya tersembunyi dari tampilan teks
  if (cmd === 'hidetag') {
    if (!m.chat.endsWith('@g.us')) return reply('❌ Perintah ini cuma jalan di dalam grup.')
    if (!argText.trim()) return reply(`Contoh: ${config.prefix}hidetag pesannya`)
    try {
      const meta = await sock.groupMetadata(m.chat)
      const members = meta.participants.map(p => p.id)
      return sock.sendMessage(m.chat, { text: argText, mentions: members }, { quoted: m })
    } catch (e) {
      return reply('❌ Gagal hidetag: ' + short(e))
    }
  }


  // ========== FITUR BARU ==========

  // .leaderboard
  if (cmd === 'leaderboard') {
    if (db.gameStats) loadStats(db.gameStats)
    const t = leaderboardText(10)
    db.gameStats = getStats()
    saveDb(db)
    return reply(t)
  }

  // .slot -> HTML full (payload asli)
  if (cmd === 'slot') {
    await react('⏳')
    try {
      await sendSlot(sock, m.chat, m)
      await react('✅')
    } catch (e) {
      console.log('[slot]', short(e))
      await react('❌')
      return reply('❌ Gagal kirim slot HTML. Pastikan fork Baileys support richResponseMessage.\n' + short(e))
    }
    return
  }


  // .suit @tag (multiplayer). Tantangan dan pilihan dilakukan di grup.
  if (cmd === 'suit') {
    if (!m.chat.endsWith('@g.us')) return reply('❌ .suit @tag hanya bisa dipakai di grup.')
    const mentioned = ctxOf(m)?.mentionedJid?.[0]
    if (!mentioned) return reply(`Contoh: ${config.prefix}suit @teman`)
    const fromJid = m.key.participant || m.key.remoteJid
    if (mentioned === fromJid || digits(mentioned) === digits(fromJid)) return reply('❌ Kamu tidak bisa menantang diri sendiri.')

    const [from, target] = await Promise.all([
      groupIdents(sock, m.chat, fromJid, [m.key.participantAlt]),
      groupIdents(sock, m.chat, mentioned)
    ])
    if (target.ids.some(j => from.ids.some(f => digits(f) === digits(j)))) return reply('❌ Kamu tidak bisa menantang diri sendiri.')
    const subject = from.meta?.subject || 'grup'
    createChallenge(fromJid, m.pushName || 'Pemain', mentioned, m.chat, target.ids, from.ids)

    // tantangan dikirim ke chat pribadi lawan; di grup hanya pemberitahuan singkat
    const oppDm = dmJidOf(target.ids)
    let dmOk = true
    try {
      await sock.sendMessage(oppDm, { text: `⚔️ *Tantangan Suit*\n${m.pushName || 'Seseorang'} menantangmu di grup *${subject}*.\n\nBalas *terima* atau *tidak* di sini.` })
    } catch (e) { dmOk = false; console.log('[suit] DM tantangan gagal:', short(e)) }

    const groupText = dmOk
      ? `⚔️ @${digits(fromJid)} menantang @${digits(mentioned)} suit!\nTantangan dikirim ke chat pribadi @${digits(mentioned)}.`
      : `⚔️ @${digits(fromJid)} menantang @${digits(mentioned)} suit!\n\n@${digits(mentioned)}, pesan pribadi tidak terkirim. Balas *terima* atau *tidak* di grup ini.`
    try {
      return await sock.sendMessage(m.chat, { text: groupText, mentions: [fromJid, mentioned] }, { quoted: m })
    } catch (e) {
      clearChallenge(mentioned)
      return reply('❌ Gagal mengirim tantangan: ' + short(e))
    }
  }

  // .catur - skip full HTML (belum)
  if (cmd === 'catur') {
    return reply('♟️ Fitur catur full belum tersedia. Pakai .slot atau .suit dulu.')
  }

  // .replystc <nama>  (owner) : simpan sticker yang di-reply dengan nama
  if (cmd === 'replystc') {
    if (!isOwner) return reply('❌ Khusus owner.')
    const name = (args[0] || '').toLowerCase().replace(/[^a-z0-9_]/g, '')
    if (!name) return reply(`Contoh: reply stiker lalu ketik ${config.prefix}replystc anj`)
    const q = getQuoted(m)
    if (!q?.message?.stickerMessage) return reply('❌ Reply sebuah stiker dulu.')
    try {
      const buf = await dl(sock, q)
      if (!db.reactStickers) db.reactStickers = {}
      db.reactStickers[name] = buf.toString('base64')
      saveDb(db)
      return reply(`✅ Stiker disimpan sebagai *${name}*\nPakai: ${config.prefix}react ${name}`)
    } catch (e) {
      return reply('❌ Gagal simpan stiker: ' + short(e))
    }
  }

  // .react [nama]  : react pesan dengan stiker (default dino kalau gak ada nama)
  if (cmd === 'react') {
    const name = (args[0] || 'dino').toLowerCase()
    const q = getQuoted(m)
    if (!q) return reply(`Reply pesan yang mau di-react.\nContoh: ${config.prefix}react anj`)
    let buf
    if (db.reactStickers?.[name]) {
      buf = Buffer.from(db.reactStickers[name], 'base64')
    } else if (name === 'dino') {
      // fallback: kirim emoji react biasa
      return sock.sendMessage(m.chat, { react: { text: '🦖', key: q.key } })
    } else {
      return reply(`Stiker *${name}* belum ada.\nOwner: reply stiker + ${config.prefix}replystc ${name}`)
    }
    try {
      // kirim sebagai sticker reaction-style (reply ke pesan target)
      await sock.sendMessage(m.chat, { sticker: buf }, { quoted: q })
      return
    } catch (e) {
      return reply('❌ Gagal kirim react stiker: ' + short(e))
    }
  }


  // .runtime : lama bot jalan (tanpa dependensi baru, tidak bisa error)
  if (cmd === 'runtime') {
    const s = Math.floor(process.uptime())
    const h = Math.floor(s / 3600), mnt = Math.floor((s % 3600) / 60), detik = s % 60
    return reply(`⏱️ Bot jalan selama: ${h} jam ${mnt} menit ${detik} detik`)
  }

  // .owner : kirim kontak owner sebagai vCard
  if (cmd === 'owner') {
    const vcard = `BEGIN:VCARD\nVERSION:3.0\nFN:${config.by}\nTEL;type=CELL;type=VOICE;waid=${config.owner}:+${config.owner}\nEND:VCARD`
    return sock.sendMessage(m.chat, { contacts: { displayName: config.by, contacts: [{ vcard }] } }, { quoted: m })
  }

  // .game : daftar game / mulai game teks (suit battle, tebak angka)
  if (cmd === 'game') {
    const sub = (args[0] || '').toLowerCase()
    if (sub === 'berhenti') return reply(routeGameInput(m.chat, senderKey, text, config.prefix) || ' Tidak ada game yang sedang berjalan.')
    if (sub === 'suit') return reply(startSuit(m.chat, senderKey, (args[1] || '').toLowerCase()))
    if (sub === 'tebak') return reply(startTebak(m.chat, senderKey))
    if (sub === 'kata') return reply(startTebakKata(m.chat, senderKey))
    if (sub === 'mtk') return reply(startMathQuiz(m.chat, senderKey))
    const list = GAME_LIST.map((g, i) => `${i + 1}. *${g.name}*\n   ↳ ${g.how}`).join('\n')
    return replyMenu(` *MINI GAME*\n${list}`)
  }
}
