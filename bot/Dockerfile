FROM node:20-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
    fonts-dejavu-core \
    fonts-noto-core \
    git \
    python3 \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

# yt-dlp: unduh audio YouTube untuk .play (versi zipapp, memakai python3 yang sudah terpasang di atas)
ADD https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp /usr/local/bin/yt-dlp
RUN chmod a+rx /usr/local/bin/yt-dlp

WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev --legacy-peer-deps
COPY . .

# sesi WhatsApp disimpan di /app/session — pasang Railway Volume (dashboard) di path ini
# supaya tidak perlu pairing ulang tiap kali container redeploy/restart
# (jangan pakai instruksi VOLUME di Dockerfile — tidak didukung Railway)

CMD ["node", "index.js"]
