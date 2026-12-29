'use strict';
// .music <judul> : cari lagu di Apple Music, ambil hasil urutan 1, lalu langsung diunduh
// (gabungan .applemusicsearch + .applemusic, tanpa perlu copy-paste link).

const { request } = require('../../Plugin/prexzy');
const { downloadAppleMusic } = require('../../Plugin/socialDl');
const PREFIX = process.env.PREFIX || '.';

// Apple menyimpan sampul dalam banyak ukuran lewat pola "<lebar>x<tinggi>bb.jpg".
// Thumbnail bawaan kecil (mis. 100x100 / 300x300) -> hasilnya pecah. Diganti 1200x1200.
function hiResArt(url) {
    if (!url) return url;
    const u = String(url);
    if (/\/\d+x\d+[a-z]{0,3}\.(jpg|jpeg|png|webp)(\?.*)?$/i.test(u)) {
        return u.replace(/\/\d+x\d+[a-z]{0,3}\.(jpg|jpeg|png|webp)(\?.*)?$/i, '/1200x1200bb.jpg');
    }
    return u.replace(/\{w\}x\{h\}[a-z]{0,3}/i, '1200x1200bb').replace(/\{w\}/g, '1200').replace(/\{h\}/g, '1200');
}

const safeFile = (t, ext) =>
    `${String(t || 'lagu').normalize('NFKD').replace(/[^\x00-\x7F]/g, '').replace(/[^a-zA-Z0-9._ -]/g, '').trim().replace(/\s+/g, '_').slice(0, 70) || 'lagu'}.${ext}`;

// downloader Apple Music hanya menerima URL level LAGU: /song/<nama>/<id> atau album dengan ?i=<id>.
// Link album / artis / playlist ditolak dengan "Apple Music URL does not contain a track id".
const isTrackUrl = (u) => /\/song\//i.test(String(u)) || /[?&]i=\d+/.test(String(u));

async function findTrack(query, request) {
    const notes = [];
    try {
        const r = await request('/search/applemusic', { q: query, region: 'us' });
        const rows = (r.data?.data || []).filter(x => x.link);
        const hit = rows.find(x => isTrackUrl(x.link));
        if (hit) return { link: hit.link, title: hit.title, artist: hit.artist, art: hit.image || hit.thumbnail || hit.artwork };
        notes.push(rows.length ? 'hasil pencarian bukan lagu (album/artis)' : 'pencarian kosong');
    } catch (e) { notes.push(String(e?.message || e).slice(0, 60)); }

    // cadangan: iTunes Search API (publik, tanpa key). Hasilnya selalu level lagu.
    try {
        const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=song&limit=5&country=US`, { signal: AbortSignal.timeout(15000) });
        const j = await res.json();
        const t = (j.results || []).find(x => x.trackViewUrl && isTrackUrl(x.trackViewUrl));
        if (t) return { link: t.trackViewUrl, title: t.trackName, artist: t.artistName, art: t.artworkUrl100 };
        notes.push('iTunes: tidak ada hasil');
    } catch (e) { notes.push('iTunes: ' + String(e?.message || e).slice(0, 50)); }
    return { error: notes.join(' | ') };
}

async function fetchBuffer(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
}

module.exports = {
    name: 'music',
    alias: ['musik'],
    desc: 'Cari dan unduh lagu dari Apple Music cukup dengan judul',
    category: 'downloader',
    usage: `${PREFIX}music <judul lagu>`,

    execute: async (sock, m, { args, reply }) => {
        const query = args.join(' ').trim();
        if (!query) return reply(`🎵 Contoh: ${PREFIX}music laskar cinta`);

        let stage = 'mencari lagu';
        try {
            await sock.sendPresenceUpdate?.('composing', m.chat);
            const hit = await findTrack(query, request);
            if (hit.error) return reply(`⌕ Lagu tidak ketemu: ${query}\n(${hit.error})`);

            stage = 'mengunduh audio';
            const track = await downloadAppleMusic(hit.link);
            const title = String(track.title || hit.title || query).slice(0, 120);
            const artist = String(track.artist || hit.artist || '-').slice(0, 100);
            const preview = track.isPreviewFallback;
            const caption = `♫ *${title}*\n🎤 ${artist}` + (preview ? '\n\n⚠️ Versi lengkap tidak ditemukan, yang dikirim adalah preview resmi.' : '');

            // sampul: coba resolusi tinggi dulu, kalau gagal pakai thumbnail asli
            const art = track.thumbnail || hit.image || hit.thumbnail || hit.artwork;
            let cover = null;
            if (art) {
                for (const u of [hiResArt(art), art]) {
                    try { cover = await fetchBuffer(u); break; } catch { /* coba kandidat berikutnya */ }
                }
            }

            stage = 'mengirim';
            if (cover) await sock.sendMessage(m.chat, { image: cover, caption }, { quoted: m }).catch(() => reply(caption));
            else await reply(caption);
            // audio dicek dulu: file rusak tidak boleh sampai ke chat (muncul sebagai "tidak bisa memuat audio", 0:00)
            const { normalizeAudioBuffer } = await import('../../../lib/tools.js');
            const norm = await normalizeAudioBuffer(track.buffer);
            try { require('fs').unlinkSync(norm.file); } catch { /* file sementara sudah terbaca ke buffer */ }
            await sock.sendMessage(m.chat, {
                audio: norm.buffer,
                mimetype: 'audio/mpeg',
                fileName: safeFile(title, 'mp3'),
                ptt: false
            }, { quoted: m });
        } catch (e) {
            console.error(`[MUSIC ${stage}]`, e?.message || e);
            await reply(`❌ Gagal saat ${stage}: ${String(e?.message || e).split('\n')[0].slice(0, 160)}`);
        }
    }
};
module.exports.hiResArt = hiResArt;
module.exports.isTrackUrl = isTrackUrl;
module.exports.findTrack = findTrack;
