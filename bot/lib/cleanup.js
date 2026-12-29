// File yang sudah dihapus/diganti nama dari paket bot, tapi bisa tertinggal di repo karena
// workflow extract hanya menyalin (cp -a) dan tidak pernah menghapus. Dibersihkan saat bot start.

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const OBSOLETE = [
  'src/Commands/AI/crysnova.js',          // diganti noirai.js
  'src/Commands/Fun/responder.js',        // command "Cench Bot!" (diminta dihapus)
  'src/Commands/Core/sponsor.js',         // promosi pihak lain
  'lib/cody-commands.js',                 // diganti lib/commands-loader.js
  'src/Commands/Core/:.js',               // nama file berisi ":" (diganti Core/_.js)
  'src/Commands/Media/#U2a47#U2a47:#U2a47#U2a47.js'
]

export function cleanupObsolete() {
  const removed = []
  for (const rel of OBSOLETE) {
    const file = path.resolve(ROOT, rel)
    if (!file.startsWith(ROOT + path.sep)) continue   // jangan pernah menghapus di luar folder bot
    try {
      if (fs.existsSync(file)) { fs.rmSync(file, { force: true }); removed.push(rel) }
    } catch (e) { console.log('[cleanup] gagal hapus', rel, String(e?.message || e)) }
  }
  if (removed.length) console.log('[cleanup] file lama dihapus:', removed.join(', '))
  return removed
}
