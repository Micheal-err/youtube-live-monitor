import express from "express";
import cors from "cors";
import http from "http";
import { Server } from "socket.io";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 4000;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || "";
const corsOptions = CLIENT_ORIGIN ? { origin: CLIENT_ORIGIN } : { origin: true };
const io = new Server(server, { cors: corsOptions });
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

app.use(cors(corsOptions));
app.use(express.json());

let streamState = {
  videoId: null,
  url: null,
  connectedAt: null,
  mode: "single-player-mirrored-monitor",
  status: "idle"
};

app.get("/api/health", (_req, res) => res.json({
  ok: true,
  service: "youtube-live-monitor",
  serverRole: "control-plane-only",
  stream: streamState
}));

app.post("/api/stream", (req, res) => {
  const { videoId, url } = req.body || {};
  if (typeof videoId !== "string" || !VIDEO_ID_RE.test(videoId)) {
    return res.status(400).json({ error: "A valid 11-character YouTube video ID is required." });
  }
  const safeUrl = typeof url === "string" && url.trim()
    ? url.trim()
    : `https://www.youtube.com/watch?v=${videoId}`;
  streamState = {
    videoId,
    url: safeUrl,
    connectedAt: new Date().toISOString(),
    mode: "single-player-mirrored-monitor",
    status: "configured"
  };
  io.emit("stream:configured", streamState);
  res.json({ ok: true, stream: streamState });
});

app.post("/api/stream/clear", (_req, res) => {
  streamState = { videoId: null, url: null, connectedAt: null, mode: "single-player-mirrored-monitor", status: "idle" };
  io.emit("stream:cleared");
  res.json({ ok: true });
});

io.on("connection", socket => {
  socket.emit("server:status", { connected: true, stream: streamState });
  socket.on("player:status", payload => {
    // Status telemetry only; video bytes never pass through this server.
    if (!payload || typeof payload !== "object") return;
    io.emit("monitor:status", { ...payload, receivedAt: new Date().toISOString() });
  });
});

const dist = path.resolve(__dirname, "../dist");
const distIndex = path.join(dist, "index.html");
if (process.env.NODE_ENV === "production" || fs.existsSync(distIndex)) {
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(distIndex));
}

server.listen(PORT, () => console.log(`Monitor server listening on http://localhost:${PORT}`));
