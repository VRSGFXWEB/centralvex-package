export default {
  botName: 'CENTRALVEX BOT',
  prefix: '.',
  owner: '6285726893424',
  by: 'centralvex',
  packName: 'Power by centralvex',
  stickerAuthor: 'CENTRALVEX BOT',
  nativeStickerAudio: true,
  fontFile: '',
  bratBg: 'white',
  bratColor: 'black',
  publicCmds: [],
  addpremDefaultQuota: 10,
  kickAnimation: 'sticker', // animasi .kick: 'sticker' (stiker animasi, paling andal) | 'video' (GIF mp4) | 'none'
  youtubeApiKey: process.env.YT_API_KEY || '', // isi lewat Variables di Railway: YT_API_KEY (jangan ditulis di kode)
  fallbackSeparate: true, // kalau native gagal, kirim stiker + audio terpisah (biar tetap ada audio)
  fps: 10,               // lebih rendah biar size kecil
  quality: 60,           // dinaikin dari 30 - limit size udah 1MB jadi lebih longgar, gak perlu seburam dulu
  level: 6,              // compression max
  maxSeconds: 0,
  // khusus stcaudio: batas STIKER (gambar/webp). PENTING: WhatsApp sendiri
  // punya plafon durasi buat stiker animasi (umumnya ~8-10 detik) yang
  // diterapkan di sisi APLIKASI PENERIMA, bukan di server/bot - jadi walau
  // angka ini dinaikin ke 15/20, WA tetap bakal motong playback-nya sendiri
  // pas diputar. 8 dipilih biar gak buang proses render frame yang ujungnya
  // nggak kelihatan sama penerima.
  maxSecondsAudio: 15,       // khusus stcaudio: batas stiker (video) maks 15 detik. Video lebih panjang dipotong ke 15, yang lebih pendek dipakai apa adanya
  maxAudioTrackSeconds: 15,  // khusus stcaudio: batas audio maks 15 detik, sama kayak stiker
  bratEmoji: ['💬'],
  stcEmoji: ['📸'],
  qcEmoji: ['💭'],
  qcDefaultColor: 'oren'
}
