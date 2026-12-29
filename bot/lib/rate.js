// .ganteng / .cantik [@tag] : persentase + komentar (puji kalau tinggi, roasting kalau rendah).
// Jadi fitur bawaan bot, aktif terus 24 jam di semua grup & chat pribadi (tidak hilang saat restart).
// Nomor khusus bisa diubah di NOMOR_100 / NOMOR_0.

// ===== nomor khusus (hanya angka, format 62...) =====
const NOMOR_100 = ['6285726893424']                    // selalu 100% + dipuji habis-habisan
const NOMOR_0 = ['6282323016886', '6287730399832']      // selalu 0% + dimaki habis-habisan
const PUJI_100 = [
  'GILA, 100% 😍🔥 ganteng/cantiknya udah bukan level manusia, ini mah Dewa/Dewi turun ke bumi! Semesta aja sujud 🙇‍♂️✨',
  'SEMPURNA 100%! Matahari minder, bulan resign, kaca pun minta foto bareng 👑💎',
  '100% MUTLAK. Visual kelas dewa, aura bikin satu grup diem. Tak tertandingi, tak tergantikan 🏆🔥'
]
const MAKI_0 = [
  'ANJING 💀 0%! Muka lu kayak beruk kabur dari kebun binatang, kamera depan aja mau bunuh diri 🐒',
  '0% DAJJAL 😭 anjing, beruk, bangke, kaca rumah lu pecah sendiri tiap liat muka lu 🐒🗑️',
  'Anjing dajjal 💀 0%! Bukan ganteng/cantik, lu tuh bencana visual. Beruk aja ogah ngaku sodara 🐒',
  '0% BANGKE 🤮 muka lu bikin orang tobat, bikin setan lari, bikin beruk malu. Goblok dipelihara 🐒'
]
const digitsOf = (j) => String(j || '').split('@')[0].split(':')[0].replace(/\D/g, '')

const pick = (a) => a[Math.floor(Math.random() * a.length)]
const bar = (p) => '█'.repeat(Math.round(p / 10)) + '░'.repeat(10 - Math.round(p / 10))

const MODE = {
  ganteng: {
    emoji: '😎', judul: 'KEGANTENGAN',
    t90: ['Ganteng parah, bukan manusia biasa. Cewek satu RT lupa napas 😍', 'Visual dewa. Pantes kaca pun betah mantulin muka lu ✨'],
    t70: ['Ganteng sih, pantes banyak yang naksir diem-diem 😎', 'Mantap, tinggal percaya diri doang nih.'],
    t50: ['Lumayan lah, masih layak dibawa kondangan 👌', 'Standar rata-rata, aman lah ga bikin orang kabur.'],
    t30: ['Hmm... mending modal skill sama dompet deh, muka lagi ga bantu 😬', 'Ganteng dari jauh. Dari deket... ya gitu lah 🗿'],
    t0: ['Anjir 💀 kaca di rumah lu pasti retak tiap pagi.', 'Muka lu bikin kamera depan minta resign 😭', 'Bukan ganteng, ini cobaan hidup. Kasian cewek yang disuruh liat 🤡', 'Cermin aja males mantulin muka lu, bangke 🗿']
  },
  cantik: {
    emoji: '💅', judul: 'KECANTIKAN',
    t90: ['Cantik banget, bidadari pun minder 😍', 'Visual luar biasa. Pantes cowok satu kampung antre ✨'],
    t70: ['Cantik sih, pantes banyak yang naksir diem-diem 💅', 'Mantap, tinggal percaya diri doang nih.'],
    t50: ['Lumayan lah, masih layak buat foto profil 👌', 'Standar aja, ga bikin orang kabur kok.'],
    t30: ['Hmm... mending andelin skill sama otak deh, muka lagi ga bantu 😬', 'Cantik dari jauh. Dari deket... ya gitu lah 🗿'],
    t0: ['Anjir 💀 filter aja nyerah liat muka lu.', 'Muka lu bikin kamera depan minta resign 😭', 'Bukan cantik, ini cobaan hidup. Kasian cowok yang disuruh liat 🤡', 'Cermin aja males mantulin muka lu, bangke 🗿']
  }
}

const komentar = (mode, p) =>
  pick(p >= 90 ? mode.t90 : p >= 70 ? mode.t70 : p >= 50 ? mode.t50 : p >= 30 ? mode.t30 : mode.t0)

// semua identitas (nomor telepon + LID) satu orang; di grup orang sering muncul sebagai LID
async function identitas(sock, chat, jid, extra = []) {
  const set = new Set([jid, ...extra].filter(Boolean).map(digitsOf))
  if (String(chat).endsWith('@g.us')) {
    const meta = await sock.groupMetadata(chat).catch(() => null)
    const p = meta?.participants?.find(x => [x.id, x.lid, x.phoneNumber].filter(Boolean).some(v => set.has(digitsOf(v))))
    if (p) [p.id, p.lid, p.phoneNumber].filter(Boolean).forEach(v => set.add(digitsOf(v)))
  }
  return set
}
const cocok = (set, daftar) => daftar.some(n => set.has(n))

// ctx: { sock, m, cmd, ctx (contextInfo pesan), pengirim (jid pengirim) }
export async function runRate({ sock, m, cmd, ctx, pengirim }) {
  const mode = MODE[cmd]
  if (!mode) return
  const chat = m.key.remoteJid
  // target: orang yang di-tag -> orang yang di-reply -> diri sendiri
  const target = ctx?.mentionedJid?.[0] || ctx?.participant || pengirim
  const ids = await identitas(sock, chat, target, target === pengirim ? [m.key.participantAlt, m.key.remoteJidAlt] : [])
  const vip100 = cocok(ids, NOMOR_100)
  const vip0 = !vip100 && cocok(ids, NOMOR_0)
  const persen = vip100 ? 100 : vip0 ? 0 : Math.floor(Math.random() * 101)
  const teks =
    `┏━━ ${mode.emoji} *${mode.judul}* ━━\n` +
    `┃ @${digitsOf(target)}\n` +
    `┃ *${persen}%*  ${bar(persen)}\n` +
    `┃\n┃ ${vip100 ? pick(PUJI_100) : vip0 ? pick(MAKI_0) : komentar(mode, persen)}\n` +
    `┗━━━━━━━━━━━━━━`
  await sock.sendMessage(chat, { text: teks, mentions: [target] }, { quoted: m })
}
