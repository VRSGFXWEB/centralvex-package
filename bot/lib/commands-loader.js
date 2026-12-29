import { cleanupObsolete } from './cleanup.js';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const commandRoot = path.join(root, 'src', 'Commands');
const require = createRequire(import.meta.url);
const categories = ['AI', 'Anime', 'Bot', 'Fun', 'Search', 'Reaction', 'Tools', 'Audio', 'Media', 'Downloader', 'Admin'];
const categoryId = {
  AI: 'ai', Anime: 'anime', Bot: 'bot', Fun: 'fun', Search: 'search',
  Reaction: 'reaction', Tools: 'tools', Audio: 'audio', Media: 'media',
  Downloader: 'downloader', Admin: 'admin'
};
const categoryLabel = {
  AI: 'KECERDASAN BUATAN', Anime: 'ANIME', Bot: 'BOT', Fun: 'HIBURAN',
  Search: 'PENCARIAN', Reaction: 'REAKSI', Tools: 'ALAT', Audio: 'AUDIO', Media: 'MEDIA',
  Downloader: 'DOWNLOADER', Admin: 'ADMIN'
};
const registry = new Map();
const errors = [];
let loaded = false;

function add(item, folder) {
  if (!item || typeof item !== 'object' || typeof item.execute !== 'function' || !item.name) return;
  item.category = folder;
  const name = String(item.name).toLowerCase();
  if (!registry.has(name)) registry.set(name, item);
  for (const alias of Array.isArray(item.alias) ? item.alias : []) {
    const key = String(alias).toLowerCase();
    if (key && !registry.has(key)) registry.set(key, item);
  }
}

export function loadCentralvexCommands() {
  if (loaded) return { loaded: registry.size, errors };
  loaded = true;
  cleanupObsolete();   // buang file lama yang tertinggal di repo sebelum command dimuat
  global.prefix = process.env.PREFIX || '.';
  for (const folder of categories) {
    const dir = path.join(commandRoot, folder);
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir).filter(x => x.endsWith('.js')).sort()) {
      try {
        const full = path.join(dir, file);
        const resolved = require.resolve(full);
        delete require.cache[resolved];
        const mod = require(full);
        for (const item of Array.isArray(mod) ? mod : [mod]) add(item, folder);
      } catch (error) {
        errors.push({ file: `${folder}/${file}`, error: String(error?.message || error).split('\n')[0] });
      }
    }
  }
  return { loaded: registry.size, errors };
}

export function getCentralvexCommand(name) {
  loadCentralvexCommands();
  return registry.get(String(name || '').toLowerCase());
}

export function getCentralvexCategories() {
  loadCentralvexCommands();
  return categories.map(folder => ({
    id: categoryId[folder], folder, label: categoryLabel[folder],
    commands: [...new Set([...registry.values()].filter(x => x.category === folder).map(x => x.name))].sort()
  }));
}

// Teks daftar perintah untuk satu kategori (dipakai handler.js untuk
// .menuai/.menubot/.menufun/dst). FIX: dulu handler.js memanggil
// `categoryText(cmd.slice(4))` tapi mengambil import dari menu.js, padahal
// di sana categoryText itu ARRAY bukan fungsi -> TypeError setiap kali
// .menuai/.menubot/dll diketik. Fungsi ini yang seharusnya dipanggil.
export function categoryText(id) {
  const key = String(id || '').toLowerCase();
  const found = getCentralvexCategories().find(c => c.id === key);
  if (!found) return `❌ Kategori *${key}* tidak ditemukan.`;
  const prefix = process.env.PREFIX || global.prefix || '.';
  if (!found.commands.length) return `📂 *MENU ${found.label}*\n_Belum ada perintah di kategori ini._`;
  const lines = found.commands.map(c => `☹︎ ${prefix}${c}`).join('\n');
  return `📂 *MENU ${found.label}* (${found.commands.length} perintah)\n${lines}`;
}

function digits(jid = '') { return String(jid).split('@')[0].split(':')[0].replace(/\D/g, ''); }
function unwrap(message) {
  let value = message;
  for (let i = 0; i < 4; i++) value = value?.ephemeralMessage?.message || value?.viewOnceMessageV2?.message || value?.viewOnceMessage?.message || value?.documentWithCaptionMessage?.message || value;
  return value || {};
}
// FIX: dulu object `quoted` tidak punya `mtype` sama sekali, padahal hampir
// semua perintah AI di src/Commands (iqc, cartoon, nanobanana, dll) mengecek
// `q.mtype?.includes('image')` untuk tahu apakah yang di-reply itu gambar.
// Karena q.mtype selalu undefined, perintah2 itu SELALU bilang "Reply to an
// image" walau kamu sudah reply gambar. Sekarang mtype diisi dari tipe pesan
// yang di-quote (mis. "imageMessage", "videoMessage", "stickerMessage").
// Teks dari sebuah isi pesan (pesan biasa, caption gambar/video, dll)
function textOf(message, type) {
  const c = message?.[type];
  return message?.conversation || c?.text || c?.caption || c?.selectedDisplayText || c?.contentText || '';
}

// Objek "quoted" yang dibaca command: mimetype, isSticker, text, caption, fileName, download(), dst.
// Dulu hanya ada mtype/msg/download, sehingga command seperti .remini / .toimg / .togif yang memeriksa
// quoted.mimetype atau quoted.isSticker selalu menganggap yang di-reply "bukan gambar/stiker".
function getQuoted(sock, m) {
  const msg = unwrap(m.message);
  const type = Object.keys(msg)[0];
  const ctx = msg?.[type]?.contextInfo;
  if (!ctx?.quotedMessage) return null;
  const qMessage = unwrap(ctx.quotedMessage);
  const qType = Object.keys(qMessage)[0];
  const body = qMessage?.[qType];
  const text = textOf(qMessage, qType);
  const sender = ctx.participant || m.key.remoteJid;
  const quoted = {
    key: { remoteJid: m.key.remoteJid, id: ctx.stanzaId, participant: ctx.participant },
    id: ctx.stanzaId,
    message: qMessage,
    chat: m.chat || m.key.remoteJid,
    sender,
    participant: sender,
    fromMe: false,
    mtype: qType,
    type: String(qType || '').replace(/Message$/, ''),
    msg: body,
    mimetype: body?.mimetype || '',
    fileName: body?.fileName || '',
    caption: body?.caption || '',
    text,
    body: text,
    conversation: qMessage?.conversation || '',
    ptt: !!body?.ptt,
    gifPlayback: !!body?.gifPlayback,
    isViewOnce: !!(body?.viewOnce),
    isSticker: qType === 'stickerMessage',
    isImage: qType === 'imageMessage',
    isVideo: qType === 'videoMessage',
    isAudio: qType === 'audioMessage',
    isDocument: qType === 'documentMessage',
    // beberapa command membaca langsung quoted.stickerMessage / locationMessage / dst
    [qType]: body
  };
  quoted.download = async () => {
    const mod = await import('./baileys-adapter.js');
    return mod.downloadMediaMessage(quoted, 'buffer', {}, { logger: { info(){}, warn(){}, error(){} }, reuploadRequest: sock.updateMediaMessage });
  };
  return quoted;
}

// ---- cek izin: dulu flag adminOnly/groupOnly/sudoOnly/botAdmin DIABAIKAN, jadi semua
// member bisa pakai command admin (kick, antilink, dll). Sekarang dipaksa di sini. ----
const digitsOf = (j = '') => String(j).split('@')[0].split(':')[0].replace(/\D/g, '');
const idDigits = (...ids) => ids.filter(Boolean).map(digitsOf).filter(Boolean);
export function isAdminIn(groupMeta, ids) {
  if (!groupMeta) return false;
  const want = new Set(idDigits(...ids));
  if (!want.size) return false;
  return (groupMeta.participants || []).some(p => p.admin && idDigits(p.id, p.lid, p.phoneNumber).some(d => want.has(d)));
}

export async function runCentralvexCommand(sock, raw, command, { args, text, isOwner, reply, prefix }) {
  if (!command) return false;
  if ((command.ownerOnly || command.sudoOnly || command.owner === true) && !isOwner) { await reply('Perintah ini khusus pemilik bot.'); return true; }
  const msg = unwrap(raw.message);
  const first = Object.keys(msg)[0];
  const content = first ? msg[first] : {};
  const mimetype = content?.mimetype || '';
  const m = Object.assign({}, raw, {
    chat: raw.key.remoteJid,
    sender: raw.key.participant || raw.key.remoteJid,
    pushName: raw.pushName || 'Pengguna',
    text,
    body: text,
    mimetype,
    isGroup: String(raw.key.remoteJid || '').endsWith('@g.us'),
    isSticker: first === 'stickerMessage',
    isImage: first === 'imageMessage',
    isVideo: first === 'videoMessage',
    fileName: content?.fileName || '',
    caption: content?.caption || '',
    type: String(first || '').replace(/Message$/, ''),
    mtype: first,
    msg: content,
    quoted: getQuoted(sock, raw)
  });
  m.download = async () => {
    const mod = await import('./baileys-adapter.js');
    return mod.downloadMediaMessage({ key: raw.key, message: msg }, 'buffer', {}, { logger: { info(){}, warn(){}, error(){} }, reuploadRequest: sock.updateMediaMessage });
  };
  const groupMeta = m.isGroup ? await sock.groupMetadata(m.chat).catch(() => null) : null;
  const isAdmin = !!isOwner || isAdminIn(groupMeta, [raw.key.participant, raw.key.participantAlt]);
  const botIsAdmin = isAdminIn(groupMeta, [sock.user?.id, sock.user?.lid]);
  if (command.groupOnly && !m.isGroup) { await reply('Perintah ini hanya bisa dipakai di grup.'); return true; }
  if (command.adminOnly && !isAdmin) { await reply('Perintah ini khusus admin grup.'); return true; }
  if (command.botAdmin && !botIsAdmin) { await reply('Jadikan bot sebagai admin grup dulu.'); return true; }
  const context = {
    args, text, reply, prefix, isOwner, isSudo: !!isOwner,
    isAdmin, isBotAdmin: botIsAdmin, isGroup: m.isGroup, groupMeta
  };
  try {
    if (command.reactions?.start) await sock.sendMessage(m.chat, { react: { text: command.reactions.start, key: raw.key } }).catch(() => {});
    await command.execute(sock, m, context);
    if (command.reactions?.success) await sock.sendMessage(m.chat, { react: { text: command.reactions.success, key: raw.key } }).catch(() => {});
  } catch (error) {
    console.error(`[CENTRALVEX ${command.name}]`, error?.stack || error);
    await reply(`Perintah ${command.name} gagal: ${String(error?.message || error).split('\n')[0]}`);
  }
  return true;
}
