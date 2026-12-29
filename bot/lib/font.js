import fs from 'fs'
import path from 'path'
import config from '../config.js'

export function findFont() {
  const c = [config.fontFile, '/system/fonts/Roboto-Regular.ttf', '/system/fonts/RobotoStatic-Regular.ttf',
    '/system/fonts/NotoSans-Regular.ttf', '/system/fonts/DroidSans.ttf', '/system/fonts/SamsungOne-400.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'].filter(Boolean)
  for (const f of c) if (fs.existsSync(f)) return f
  try {
    const l = fs.readdirSync('/system/fonts').filter(x => /\.(ttf|otf)$/i.test(x) && !/emoji|symbol|cjk|arab|hebr|thai|deva|beng|tamil|telu/i.test(x))
    if (l.length) return path.join('/system/fonts', l[0])
  } catch {}
  return null
}

export function findBoldFont() {
  const c = ['/system/fonts/Roboto-Bold.ttf', '/system/fonts/NotoSans-Bold.ttf', '/system/fonts/DroidSans-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf']
  for (const f of c) if (fs.existsSync(f)) return f
  return findFont()
}
