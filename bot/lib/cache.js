// Catat pesan "sekali lihat" yang masuk (hanya di memori, hilang saat bot mati)
export const voCache = new Map()

export function remember(m) {
  const msg = m.message
  const inner = msg?.viewOnceMessageV2?.message || msg?.viewOnceMessage?.message ||
                msg?.viewOnceMessageV2Extension?.message
  const flagged = ['imageMessage', 'videoMessage', 'audioMessage'].some(t => msg?.[t]?.viewOnce)
  if (!inner && !flagged) return
  const body = inner || msg
  const t = ['imageMessage', 'videoMessage', 'audioMessage'].find(x => body?.[x])
  voCache.set(m.key.id, { key: m.key, message: body, hasKey: !!body?.[t]?.mediaKey?.length })
  if (voCache.size > 150) voCache.delete(voCache.keys().next().value)
}
