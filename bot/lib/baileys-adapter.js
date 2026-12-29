

// CENTRALVEX BAILEYS ADAPTER
// Provider utama: Rezzxzx / Vlyzer

let activeModule = null
let activeProvider = null

const modules = {
  '@vlyzer/baileys': () => import('@vlyzer/baileys'),
  'plogme': () => import('plogme')
}

export async function setBaileysProvider(provider) {
  if (!modules[provider]) {
    throw new Error(`Provider Baileys tidak dikenal: ${provider}`)
  }

  const mod = await modules[provider]()

  if (
    provider === 'plogme' &&
    typeof mod.useMultiFileAuthState !== 'function'
  ) {
    try {
      mod.useMultiFileAuthState = (
        await import('plogme/lib/Utils/use-multi-file-auth-state.js')
      ).useMultiFileAuthState
    } catch {}
  }

  const make = mod.default || mod.makeWASocket

  if (typeof make !== 'function') {
    throw new Error(`makeWASocket tidak tersedia pada ${provider}`)
  }

  activeModule = {
    ...mod,
    default: make
  }

  activeProvider = provider

  console.log(`[BAILEYS] Provider aktif: ${provider}`)

  return activeModule
}

export function getBaileysProvider() {
  return activeProvider
}

function current() {
  if (!activeModule) {
    throw new Error('Provider Baileys belum dipilih')
  }

  return activeModule
}

export default function makeWASocket(...args) {
  return current().default(...args)
}

export function useMultiFileAuthState(...args) {
  return current().useMultiFileAuthState(...args)
}

export function fetchLatestBaileysVersion(...args) {
  return current().fetchLatestBaileysVersion(...args)
}

export function fetchLatestWaWebVersion(...args) {
  return current().fetchLatestWaWebVersion(...args)
}

export function makeCacheableSignalKeyStore(...args) {
  return current().makeCacheableSignalKeyStore(...args)
}

export function downloadMediaMessage(...args) {
  return current().downloadMediaMessage(...args)
}

export function downloadContentFromMessage(...args) {
  return current().downloadContentFromMessage(...args)
}

export function generateWAMessageFromContent(...args) {
  return current().generateWAMessageFromContent(...args)
}

export const DisconnectReason = new Proxy({}, {
  get(_target, key) {
    return current().DisconnectReason?.[key]
  }
})

export const Browsers = new Proxy({}, {
  get(_target, key) {
    const value = current().Browsers?.[key]

    return typeof value === 'function'
      ? value.bind(current().Browsers)
      : value
  }
})
