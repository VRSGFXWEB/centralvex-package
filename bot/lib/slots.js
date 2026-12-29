import { sendHtmlPreview, getHtml } from './htmlview.js'

// .slot memakai sistem preview HTML yang sama dengan .html / .gtabangkrut (lihat htmlview.js)
export async function sendSlot(sock, jid) {
  return sendHtmlPreview(sock, jid, getHtml('slot'))
}
