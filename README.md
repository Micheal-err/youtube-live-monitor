# SIGNAL — YouTube Live Stream Monitor

A React/Vite dashboard with 50 monitoring tiles, one real YouTube IFrame player, a Node/Express control-plane API, and Socket.IO status telemetry.

## Important playback design

This project intentionally uses **one actual YouTube player** in tile 01. Tiles 02–50 mirror the primary player's status as monitoring panels; they do not instantiate extra YouTube playback sessions or manufacture additional view events. This avoids using repeated embeds to inflate view counts. YouTube delivers the video directly to the browser; the Express server never proxies video bytes.

Autoplay is not enabled. The user must press Play after connecting a stream. Browser and YouTube playback restrictions still apply.

## Requirements

- Node.js 20+
- npm

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:5173. The API listens on http://localhost:4000.

## Production

```bash
npm install
npm run build
npm start
```

The Express server serves `dist/` and exposes `/api/health`, `/api/stream`, and `/api/stream/clear`.

## API

- `GET /api/health` — server and configured stream status
- `POST /api/stream` — configure `{ "videoId": "abcdefghijk", "url": "..." }`
- `POST /api/stream/clear` — clear stream state

## Notes

- Supported URL formats: `youtube.com/watch?v=...`, `youtube.com/live/...`, `youtu.be/...`, `/embed/...`, and `/shorts/...`.
- Some videos cannot be embedded by their owners, are private, age-restricted, or otherwise unavailable.
- Socket.IO carries only status metadata. It does not carry video.
