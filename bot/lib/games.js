// Game + multiplayer suit + leaderboard
const sessions = new Map()
const challenges = new Map()
const multiGames = new Map() // id -> { chat, p1, p2, p1Name, p2Name, p1Pick, p2Pick, expires }
const TTL = 5 * 60 * 1000
const CHALLENGE_TTL = 2 * 60 * 1000

export const GAME_LIST = [
  { id: 'suit', name: 'Suit Battle (vs AI)', how: '.game suit <easy|medium|hard>' },
  { id: 'tebak', name: 'Tebak Angka', how: '.game tebak' },
  { id: 'suitmp', name: 'Suit Multiplayer', how: '.suit @tag (di grup)' },
  { id: 'slot', name: 'Slot Machine', how: '.slot' },
  { id: 'tebakkata', name: 'Tebak Kata', how: '.game kata' },
  { id: 'mtk', name: 'Kuis Matematika', how: '.game mtk' }
]

const KEY = (chat, sender) => chat + '|' + sender
// nomor saja (tanpa @server / :device) -> dipakai biar DM & grup tetap ketemu session-nya
const dkey = (j = '') => String(j).split('@')[0].split(':')[0].replace(/\D/g, '')

function setSession(chat, sender, data) {
  sessions.set(KEY(chat, sender), { ...data, expires: Date.now() + TTL })
}
function getSession(chat, sender) {
  const s = sessions.get(KEY(chat, sender))
  if (!s) return null
  if (Date.now() > s.expires) { sessions.delete(KEY(chat, sender)); return null }
  return s
}
function clearSession(chat, sender) { sessions.delete(KEY(chat, sender)) }

// ---------- Leaderboard ----------
let stats = {}
export function loadStats(dbStats = {}) { stats = { ...dbStats } }
export function getStats() { return stats }
export function recordWin(number, name = '') {
  if (!stats[number]) stats[number] = { win: 0, lose: 0, name: name || number }
  stats[number].win++
  if (name) stats[number].name = name
}
export function recordLose(number, name = '') {
  if (!stats[number]) stats[number] = { win: 0, lose: 0, name: name || number }
  stats[number].lose++
  if (name) stats[number].name = name
}
export function leaderboardText(limit = 10) {
  const list = Object.entries(stats)
    .map(([num, s]) => ({ num, ...s, score: (s.win || 0) - (s.lose || 0) }))
    .sort((a, b) => b.win - a.win || b.score - a.score)
    .slice(0, limit)
  if (!list.length) return '🏆 *Top Kemenangan Fitur .game*\n\nBelum ada data. Main dulu yuk!'
  let text = '🏆 *Top Kemenangan Fitur .game*\n\n'
  list.forEach((u, i) => {
    text += `${i + 1}. ${u.name || u.num}\n   Menang: ${u.win} | Kalah: ${u.lose}\n`
  })
  return text.trim()
}

// ---------- Suit vs AI ----------
const BEATS = { batu: 'gunting', gunting: 'kertas', kertas: 'batu' }
const ALIASES = { batu: 'batu', gunting: 'gunting', kertas: 'kertas', rock: 'batu', scissors: 'gunting', paper: 'kertas', b: 'batu', g: 'gunting', k: 'kertas' }

function aiPick(level, lastUser) {
  const opts = ['batu', 'gunting', 'kertas']
  if (level === 'easy') return opts[Math.floor(Math.random() * 3)]
  if (level === 'hard' && lastUser) return BEATS[Math.random() < 0.7 ? lastUser : opts[Math.floor(Math.random() * 3)]]
  return Math.random() < 0.5 ? opts[Math.floor(Math.random() * 3)] : BEATS[lastUser || opts[0]]
}

export function startSuit(chat, sender, level = 'medium') {
  level = ['easy', 'medium', 'hard'].includes(level) ? level : 'medium'
  setSession(chat, sender, { game: 'suit', level, userWin: 0, aiWin: 0, round: 1, lastUser: null })
  return `🪨✂️📄 *Suit Battle* (${level})\nRonde 1 — balas: *batu* / *gunting* / *kertas*\nKetik *.game berhenti* untuk keluar.`
}

function playSuitRound(s, pick) {
  const ai = aiPick(s.level, s.lastUser)
  s.lastUser = pick
  let result
  if (pick === ai) result = 'seri'
  else if (BEATS[pick] === ai) { result = 'menang'; s.userWin++ }
  else { result = 'kalah'; s.aiWin++ }
  s.round++
  const label = { batu: '🪨 Batu', gunting: '✂️ Gunting', kertas: '📄 Kertas' }
  let text = `Kamu: ${label[pick]} | AI: ${label[ai]}\n`
  text += result === 'seri' ? '🤝 Seri!' : result === 'menang' ? '✅ Kamu menang ronde ini!' : '❌ AI menang ronde ini.'
  text += `\nSkor — Kamu ${s.userWin} : ${s.aiWin} AI`
  return { text, result }
}

// ---------- Multiplayer Suit ----------
const jidDigits = (value = '') => String(value).split('@')[0].split(':')[0].replace(/\D/g, '')
const challengeKeys = (values = []) => [...new Set(values.flat().filter(Boolean).map(String))]

export function createChallenge(fromJid, fromName, challengedJid, chat, aliases = [], fromAliases = []) {
  const challenge = { from: fromJid, fromName, chat, target: challengedJid,
    aliases: challengeKeys([challengedJid, aliases]),
    fromAliases: challengeKeys([fromJid, fromAliases]),
    expires: Date.now() + CHALLENGE_TTL }
  for (const key of challenge.aliases) challenges.set(key, challenge)
  for (const key of challenge.aliases.map(jidDigits).filter(Boolean)) challenges.set(`num:${key}`, challenge)
  return true
}
export function getChallenge(input) {
  const candidates = challengeKeys(Array.isArray(input) ? input : [input])
  for (const key of candidates) {
    const found = challenges.get(key) || challenges.get(`num:${jidDigits(key)}`)
    if (!found) continue
    if (Date.now() > found.expires) { clearChallenge(found.target); return null }
    return found
  }
  return null
}
export function clearChallenge(input) {
  // Jangan panggil getChallenge() dari sini: saat challenge kedaluwarsa,
  // getChallenge -> clearChallenge -> getChallenge bisa rekursi tanpa akhir.
  const keys = challengeKeys(Array.isArray(input) ? input : [input])
  const found = keys.map(key => challenges.get(key) || challenges.get(`num:${jidDigits(key)}`)).find(Boolean)
  if (found) {
    for (const [key, value] of challenges) if (value === found) challenges.delete(key)
    return
  }
  for (const key of keys) {
    challenges.delete(key)
    challenges.delete(`num:${jidDigits(key)}`)
  }
}

// semua bentuk id satu pemain (jid grup, LID, nomor telepon) -> sesi didaftarkan di semuanya, karena pesan
// pribadi pemain masuk dengan nomor telepon sedangkan di grup dia terlihat dengan LID.
const allJidsOf = (g) => [...new Set([g.p1, g.p2, ...(g.p1All || []), ...(g.p2All || [])].filter(Boolean))]
function clearMultiSessions(g) {
  for (const j of allJidsOf(g)) { clearSession(j, j); clearSession(dkey(j), dkey(j)) }
}

export function startMultiSuit(chat, p1, p2, p1Name, p2Name, extra = {}) {
  const id = `mp-${Date.now()}`
  const p1All = [...new Set([p1, ...(extra.p1Aliases || [])].filter(Boolean))]
  const p2All = [...new Set([p2, ...(extra.p2Aliases || [])].filter(Boolean))]
  multiGames.set(id, {
    chat, p1, p2, p1Name, p2Name, p1All, p2All, dm: extra.dm || {},
    p1Pick: null, p2Pick: null,
    expires: Date.now() + TTL
  })
  for (const [list, role] of [[p1All, 'p1'], [p2All, 'p2']]) {
    for (const jid of list) {
      for (const key of [jid, dkey(jid)]) if (key) setSession(key, key, { game: 'suitmp', id, role })
    }
  }
  return id
}

export function abortMultiSuit(id) {
  const g = multiGames.get(id)
  if (!g) return
  clearMultiSessions(g)
  multiGames.delete(id)
}

/** return { done, resultText, mentions } kalau kedua sudah pilih, else null */
export function setMultiPick(sender, pick) {
  const s = getSession(sender, sender) || getSession(dkey(sender), dkey(sender))
  if (!s || s.game !== 'suitmp') return null
  const g = multiGames.get(s.id)
  if (!g) return null
  if (Date.now() > g.expires) {
    multiGames.delete(s.id)
    clearMultiSessions(g)
    return { done: true, resultText: '⏰ Waktu suit habis.', mentions: [g.p1, g.p2], chat: g.chat, dms: [g.dm?.p1, g.dm?.p2].filter(Boolean) }
  }

  if (s.role === 'p1') g.p1Pick = pick
  else g.p2Pick = pick

  if (!g.p1Pick || !g.p2Pick) {
    return { done: false, resultText: `✅ Pilihanmu: *${pick}*. Menunggu lawan...`, mentions: [] }
  }

  // kedua sudah pilih → resolve
  const label = { batu: '🪨 Batu', gunting: '✂️ Gunting', kertas: '📄 Kertas' }
  let result
  if (g.p1Pick === g.p2Pick) result = 'seri'
  else if (BEATS[g.p1Pick] === g.p2Pick) result = 'p1'
  else result = 'p2'

  let text = `⚔️ *Hasil Suit*\n\n`
  text += `${g.p1Name}: ${label[g.p1Pick]}\n`
  text += `${g.p2Name}: ${label[g.p2Pick]}\n\n`
  if (result === 'seri') text += '🤝 *Seri!*'
  else if (result === 'p1') {
    text += `🏆 *${g.p1Name} menang!*\n❌ ${g.p2Name} kalah`
    recordWin(g.p1.split('@')[0].split(':')[0], g.p1Name)
    recordLose(g.p2.split('@')[0].split(':')[0], g.p2Name)
  } else {
    text += `🏆 *${g.p2Name} menang!*\n❌ ${g.p1Name} kalah`
    recordWin(g.p2.split('@')[0].split(':')[0], g.p2Name)
    recordLose(g.p1.split('@')[0].split(':')[0], g.p1Name)
  }

  // cleanup
  multiGames.delete(s.id)
  clearMultiSessions(g)

  return { done: true, resultText: text, mentions: [g.p1, g.p2], chat: g.chat, dms: [g.dm?.p1, g.dm?.p2].filter(Boolean) }
}

export function resolveMultiSuit(p1Pick, p2Pick) {
  if (p1Pick === p2Pick) return 'seri'
  if (BEATS[p1Pick] === p2Pick) return 'p1'
  return 'p2'
}

// ---------- Tebak Angka ----------
export function startTebak(chat, sender, max = 100) {
  const target = 1 + Math.floor(Math.random() * max)
  setSession(chat, sender, { game: 'tebak', target, max, tries: 0, maxTries: 8 })
  return `🔢 *Tebak Angka*\nAku sudah pilih angka 1-${max}. Tebak berapa? (8 kesempatan)\nKetik *.game berhenti* untuk keluar.`
}

// ---------- Tebak Kata ----------
const WORDS = ['komputer', 'sepeda', 'jendela', 'matahari', 'pelangi', 'kucing', 'gunung', 'sekolah', 'bulan', 'laptop', 'sungai', 'pensil', 'kursi', 'payung', 'samudra', 'burung']
export function startTebakKata(chat, sender) {
  const word = WORDS[Math.floor(Math.random() * WORDS.length)]
  setSession(chat, sender, { game: 'tebakkata', word, tries: 0, maxTries: 6 })
  return `🔤 *Tebak Kata*\nKata: ${word.split('').map(() => '_').join(' ')} (${word.length} huruf)\nTebak katanya! (6 kesempatan)\nKetik *.game berhenti* untuk keluar.`
}

// ---------- Kuis Matematika ----------
export function startMathQuiz(chat, sender) {
  const a = 2 + Math.floor(Math.random() * 20)
  const b = 2 + Math.floor(Math.random() * 12)
  const useMul = Math.random() < 0.4
  const ans = useMul ? a * b : a + b
  const q = useMul ? `${a} × ${b}` : `${a} + ${b}`
  setSession(chat, sender, { game: 'mtk', ans, q, tries: 0, maxTries: 3 })
  return `🧮 *Kuis Matematika*\nBerapa hasil dari *${q}* ?\n(3 kesempatan)\nKetik *.game berhenti* untuk keluar.`
}

// route input
export function routeGameInput(chat, sender, rawText, prefix, pushName = '') {
  const s = getSession(chat, sender) || getSession(sender, sender) || getSession(dkey(sender), dkey(sender))
  if (!s) return null
  const text = rawText.trim()

  if (text.toLowerCase() === `${prefix}game berhenti` || text.toLowerCase() === 'berhenti') {
    clearSession(chat, sender)
    clearSession(sender, sender)
    return '🛑 Game dihentikan.'
  }

  if (s.game === 'suit') {
    const pick = ALIASES[text.toLowerCase()]
    if (!pick) return null
    const { text: line, result } = playSuitRound(s, pick)
    if (result === 'menang') recordWin(sender.split('@')[0], pushName)
    if (result === 'kalah') recordLose(sender.split('@')[0], pushName)
    if (s.round > 5) {
      const final = s.userWin > s.aiWin ? '🏆 Kamu menang keseluruhan!' : s.userWin < s.aiWin ? '🤖 AI menang keseluruhan.' : '🤝 Hasil akhir seri.'
      if (s.userWin > s.aiWin) recordWin(sender.split('@')[0], pushName)
      else if (s.userWin < s.aiWin) recordLose(sender.split('@')[0], pushName)
      clearSession(chat, sender)
      return line + `\n\n*Permainan selesai.* ${final}`
    }
    return line + `\n\nRonde ${s.round} — balas: *batu* / *gunting* / *kertas*`
  }

  if (s.game === 'suitmp') {
    const pick = ALIASES[text.toLowerCase()]
    if (!pick) return null
    // return special marker, handler akan panggil setMultiPick
    return { __multiPick: pick }
  }

  if (s.game === 'tebakkata') {
    if (!/^[a-zA-Z]+$/.test(text)) return null
    s.tries++
    if (text.toLowerCase() === s.word) {
      recordWin(sender.split('@')[0], pushName)
      clearSession(chat, sender)
      return `🎉 Benar! Katanya *${s.word}*.`
    }
    if (s.tries >= s.maxTries) {
      recordLose(sender.split('@')[0], pushName)
      clearSession(chat, sender)
      return `😵 Kesempatan habis. Katanya *${s.word}*.`
    }
    return `❌ Salah. Sisa ${s.maxTries - s.tries}x`
  }

  if (s.game === 'mtk') {
    const n = parseInt(text, 10)
    if (!Number.isFinite(n)) return null
    s.tries++
    if (n === s.ans) {
      recordWin(sender.split('@')[0], pushName)
      clearSession(chat, sender)
      return `✅ Benar! ${s.q} = ${s.ans}`
    }
    if (s.tries >= s.maxTries) {
      recordLose(sender.split('@')[0], pushName)
      clearSession(chat, sender)
      return `😵 Kesempatan habis. Jawabannya ${s.ans}.`
    }
    return `❌ Salah. Sisa ${s.maxTries - s.tries}x`
  }

  if (s.game === 'tebak') {
    const n = parseInt(text, 10)
    if (!Number.isFinite(n)) return null
    s.tries++
    if (n === s.target) {
      recordWin(sender.split('@')[0], pushName)
      clearSession(chat, sender)
      return `🎉 Benar! Angkanya ${s.target}, ketebak dalam ${s.tries}x coba.`
    }
    if (s.tries >= s.maxTries) {
      recordLose(sender.split('@')[0], pushName)
      clearSession(chat, sender)
      return `😵 Kesempatan habis. Angkanya ${s.target}.`
    }
    return (n < s.target ? '📈 Lebih besar lagi!' : '📉 Lebih kecil lagi!') + ` (sisa ${s.maxTries - s.tries}x)`
  }
  return null
}
