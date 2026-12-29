// HTML preview di chat (sistem yang sama dengan .slot): HTML dikirim sebagai richResponseMessage,
// jadi tampil langsung di WhatsApp sebagai halaman interaktif.
//
//   .html                      -> menu HTML
//   .html (reply pesan/file)   -> preview HTML dari pesan / file yang di-reply
//   .html nama                 -> kirim HTML bawaan / yang sudah disimpan
//   .htmladd nama (reply HTML) -> simpan jadi menu .nama (khusus owner)
//   .htmldel nama              -> hapus menu HTML (khusus owner)

import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { generateWAMessageFromContent } from './baileys-adapter.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = './data/htmlmenu'
const INDEX_FILE = './data/html-menu.json'

// batas pengaman supaya tidak ada pesan raksasa (ini batas buatan bot, bukan angka resmi WhatsApp)
export const MAX_HTML_BYTES = 400 * 1024

// HTML bawaan bot (tidak bisa dihapus lewat .htmldel)
const BUILTIN = {
  slot: { title: 'Mesin slot', file: path.join(__dirname, 'slot_html.txt') },
  gtabangkrut: { title: 'GTA Bangkrut: Karang Kota', file: path.join(__dirname, 'html', 'gtabangkrut.html') },
  tictactoe: { title: 'Tic Tac Toe vs AI (4 level)', file: path.join(__dirname, 'html', 'tictactoe.html') }
}

// nama yang tidak boleh dipakai sebagai menu HTML tambahan
export const HTML_RESERVED = new Set(['html', 'htmladd', 'htmldel', 'menuhtml', ...Object.keys(BUILTIN)])

export const isValidHtmlName = (name) => /^[a-z0-9_]{1,24}$/.test(name)

// ---------- membaca / mengenali HTML ----------

const HTML_TAG = /<\s*(!doctype\s+html|html|head|body|div|style|script|canvas|svg|main|section|article|h[1-6]|p|button|table|form|span|ul|img)\b/i

export function looksLikeHtml(text) {
  return typeof text === 'string' && text.length >= 8 && HTML_TAG.test(text)
}

// buang pagar kode markdown (```html ... ```) kalau HTML ditempel sebagai teks WhatsApp
export function stripFences(text) {
  const t = String(text || '').trim()
  const m = t.match(/^```[a-z]*\s*\n([\s\S]*?)\n?```$/i)
  return (m ? m[1] : t).trim()
}

// target: { key, message } (pesan sendiri atau yang di-reply). Mengembalikan { html } atau { error }
export async function readHtmlFromMessage(target, { getText, dl, sock }) {
  const msg = target?.message
  if (!msg) return { error: 'Pesan tidak ditemukan.' }

  const doc = msg.documentMessage
  if (doc) {
    const size = Number(doc.fileLength?.toNumber?.() ?? doc.fileLength) || 0
    if (size > MAX_HTML_BYTES) return { error: `File terlalu besar (${Math.ceil(size / 1024)} KB, maks ${MAX_HTML_BYTES / 1024} KB).` }
    const name = String(doc.fileName || '').toLowerCase()
    const mime = String(doc.mimetype || '').toLowerCase()
    const textual = /html|text\/plain|xml/.test(mime) || /\.(html?|txt)$/.test(name)
    if (!textual) return { error: 'File yang di-reply harus berupa .html (atau .txt berisi HTML).' }
    const buf = await dl(sock, target)
    if (buf.length > MAX_HTML_BYTES) return { error: `File terlalu besar (${Math.ceil(buf.length / 1024)} KB, maks ${MAX_HTML_BYTES / 1024} KB).` }
    const html = stripFences(buf.toString('utf8').replace(/^﻿/, ''))
    return looksLikeHtml(html) ? { html } : { error: 'Isi file tidak terlihat seperti HTML.' }
  }

  const html = stripFences(getText(msg) || '')
  if (!html) return { error: 'Pesan yang di-reply tidak berisi teks HTML atau file HTML.' }
  if (Buffer.byteLength(html) > MAX_HTML_BYTES) return { error: `HTML terlalu besar (maks ${MAX_HTML_BYTES / 1024} KB).` }
  return looksLikeHtml(html) ? { html } : { error: 'Teks yang di-reply tidak terlihat seperti HTML.' }
}

// ---------- mengirim preview ----------

// Origin script/stylesheet eksternal di dalam HTML (CDN, Google Fonts, dll).
// Slot memakai trusted_sources kosong karena HTML-nya mandiri; HTML yang memuat library dari CDN
// (mis. Three.js) perlu origin itu didaftarkan supaya tidak diblokir.
export function trustedSourcesOf(html) {
  const found = new Set()
  const tags = String(html).match(/<(?:script|link)\b[^>]*>/gi) || []
  for (const tag of tags) {
    const m = tag.match(/\b(?:src|href)\s*=\s*["'](https?:\/\/[^"']+)["']/i)
    if (!m) continue
    try { found.add(new URL(m[1]).origin) } catch {}
  }
  return [...found]
}

export function buildHtmlContent(html, trustedSources = trustedSourcesOf(html)) {
  return {
    botForwardedMessage: {
      message: {
        richResponseMessage: {
          messageType: 1,
          unifiedResponse: {
            data: Buffer.from(JSON.stringify({
              __typename: 'GenAIUnifiedResponse',
              response_id: crypto.randomUUID(),
              sections: [{
                __typename: 'GenAIUnifiedResponseSection',
                view_model: {
                  __typename: 'GenAISingleLayoutViewModel',
                  primitive: {
                    __typename: 'FOAHtmlPrimitiveDemoDONOTUSE',
                    trusted_sources: trustedSources,
                    payload: html
                  }
                }
              }]
            })).toString('base64')
          },
          contextInfo: { isForwarded: true, forwardOrigin: 4 }
        }
      }
    }
  }
}

export async function sendHtmlPreview(sock, jid, html) {
  const msg = generateWAMessageFromContent(jid, buildHtmlContent(html), {})
  await sock.relayMessage(jid, msg.message, { messageId: msg.key.id })
  return true
}

// ---------- penyimpanan menu HTML tambahan ----------

function readIndex() {
  try {
    const v = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch { return {} }
}

function writeIndex(v) {
  fs.mkdirSync(path.dirname(INDEX_FILE), { recursive: true })
  const tmpFile = `${INDEX_FILE}.tmp`
  fs.writeFileSync(tmpFile, JSON.stringify(v, null, 2))
  fs.renameSync(tmpFile, INDEX_FILE)
}

const fileOf = (name) => path.join(DATA_DIR, `${name}.html`)

export const isBuiltinHtml = (name) => Object.hasOwn(BUILTIN, name)
export const hasSavedHtml = (name) => isValidHtmlName(name) && Object.hasOwn(readIndex(), name)
export const hasHtmlMenu = (name) => isBuiltinHtml(name) || hasSavedHtml(name)

export function saveHtml(name, html, by = '') {
  if (!isValidHtmlName(name)) throw new Error('nama tidak valid')
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(fileOf(name), html)
  const idx = readIndex()
  idx[name] = { by, at: Date.now(), size: Buffer.byteLength(html) }
  writeIndex(idx)
}

export function deleteHtml(name) {
  if (!hasSavedHtml(name)) return false
  const idx = readIndex()
  delete idx[name]
  writeIndex(idx)
  try { fs.unlinkSync(fileOf(name)) } catch {}
  return true
}

// Preview WhatsApp tidak bisa memuat script dari internet, jadi library CDN yang filenya ada di
// lib/html/vendor/ (mis. three.min.js) dimasukkan langsung ke dalam HTML sebelum dikirim.
export function inlineVendorScripts(html) {
  return html.replace(/<script\b[^>]*\bsrc\s*=\s*["']https?:\/\/[^"']*\/([^"'\/?]+\.js)(?:\?[^"']*)?["'][^>]*>\s*<\/script>/gi, (tag, file) => {
    const f = path.join(__dirname, 'html', 'vendor', file)
    try {
      if (!/^[\w.-]+$/.test(file) || !fs.existsSync(f)) return tag
      return `<script>${fs.readFileSync(f, 'utf8').replace(/<\/script/gi, '<\\/script')}</script>`
    } catch { return tag }
  })
}

export function getHtml(name) {
  try {
    if (isBuiltinHtml(name)) return inlineVendorScripts(fs.readFileSync(BUILTIN[name].file, 'utf8'))
    if (hasSavedHtml(name)) return inlineVendorScripts(fs.readFileSync(fileOf(name), 'utf8'))
  } catch {}
  return null
}

export const savedHtmlNames = () => Object.keys(readIndex()).sort()

// kelompok untuk .menu / .allmenu: [[judul, [nama, ...]]]
export function htmlMenuGroups() {
  const names = savedHtmlNames()
  return names.length ? [['🌐 Game HTML', names]] : []
}

export function htmlMenuText(prefix = '.') {
  let t = '🌐 *MENU HTML*\nHTML tampil langsung di chat, seperti .slot\n\n'
  t += '🎮 *Bawaan*\n'
  for (const [name, b] of Object.entries(BUILTIN)) t += `☹︎ ${prefix}${name} — ${b.title}\n`
  const saved = savedHtmlNames()
  t += '\n📂 *Game HTML tambahan*\n'
  t += saved.length ? saved.map(n => `☹︎ ${prefix}${n}`).join('\n') + '\n' : '(belum ada)\n'
  t += '\n🛠️ *Cara pakai*\n'
  t += `☹︎ ${prefix}html nama — kirim HTML bawaan / tersimpan\n`
  t += `☹︎ ${prefix}html — sambil reply pesan atau file HTML = preview (Premium/owner)\n`
  t += `☹︎ ${prefix}htmladd nama — sambil reply HTML = simpan jadi menu ${prefix}nama (owner)\n`
  t += `☹︎ ${prefix}htmldel nama — hapus menu HTML (owner)`
  return t
}
