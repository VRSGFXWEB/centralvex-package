// .jodoh @tag1 @tag2  -> persentase cocok antara 2 orang yang di-tag.
// .jodoh @tag          -> persentase cocok antara pengirim dan yang di-tag.
// Persentase stabil: pasangan yang sama selalu dapat angka yang sama (bukan acak tiap panggil).
// Fitur bawaan, aktif 24 jam di semua grup & chat pribadi.

const digitsOf = (j) => String(j || '').split('@')[0].split(':')[0].replace(/\D/g, '')

// hash sederhana dari gabungan dua ID -> 0..100, urutan tag tidak mempengaruhi hasil
function hashPercent(a, b) {
  const [x, y] = [a, b].sort()
  const s = x + '|' + y
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h % 101
}

const KATA = {
  t90: ['Jodoh dunia akhirat 😍💍 tinggal nikah aja nih, langsung mesra!', 'Cocok banget, kayak dibuat satu sama lain 💕🔥'],
  t70: ['Lumayan klop, ada chemistry-nya nih 😏✨', 'Potensial, tinggal PDKT lebih rajin lagi.'],
  t50: ['Cukup cocok, tapi masih butuh usaha berdua 🙂'],
  t30: ['Agak kurang klop, mending temenan dulu aja 😅'],
  t0: ['Jodoh? Kayaknya mending jadi musuh bebuyutan aja 💀🗑️', 'Gak nyambung sama sekali, mending balikan sama mantan masing-masing 🤡']
}
const komentar = (p) => {
  const a = p >= 90 ? KATA.t90 : p >= 70 ? KATA.t70 : p >= 50 ? KATA.t50 : p >= 30 ? KATA.t30 : KATA.t0
  return a[Math.floor(Math.random() * a.length)]
}
const bar = (p) => '█'.repeat(Math.round(p / 10)) + '░'.repeat(10 - Math.round(p / 10))

// ctx: { sock, m, ctx (contextInfo pesan), pengirim (jid pengirim) }
export async function runJodoh({ sock, m, ctx, pengirim }) {
  const chat = m.key.remoteJid
  const tagged = (ctx?.mentionedJid || []).filter(Boolean)
  let a, b
  if (tagged.length >= 2) { a = tagged[0]; b = tagged[1] }
  else if (tagged.length === 1) { a = pengirim; b = tagged[0] }
  else {
    return sock.sendMessage(chat, {
      text: `💘 *CEK JODOH*\nFormat: ${'.'}jodoh @orang1 @orang2\nAtau: ${'.'}jodoh @orang (dicocokkan dengan kamu)`
    }, { quoted: m })
  }
  if (digitsOf(a) === digitsOf(b)) {
    return sock.sendMessage(chat, { text: 'Jodoh sama diri sendiri? 😏 100% cocok, tapi carilah pasangan lain juga ya 😹', mentions: [a] }, { quoted: m })
  }
  const persen = hashPercent(digitsOf(a), digitsOf(b))
  const teks =
    `┏━━ 💘 *JODOH METER* ━━\n` +
    `┃ @${digitsOf(a)}  ❤  @${digitsOf(b)}\n` +
    `┃ *${persen}%*  ${bar(persen)}\n` +
    `┃\n┃ ${komentar(persen)}\n` +
    `┗━━━━━━━━━━━━━━`
  await sock.sendMessage(chat, { text: teks, mentions: [a, b] }, { quoted: m })
}
