import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import {
  Activity, AlertCircle, Check, ChevronDown, CircleHelp, ExternalLink,
  LayoutGrid, Link2, LoaderCircle, MonitorPlay, Pause, Play, Radio,
  RefreshCw, Server, ShieldCheck, Signal, Square, Wifi, Youtube
} from "lucide-react";

const API = import.meta.env.VITE_API_URL || "";
const PANEL_COUNT = 50;

function parseYouTubeId(input) {
  try {
    const u = new URL(input.trim());
    if (u.hostname === "youtu.be") return u.pathname.slice(1).split("/")[0] || null;
    if (["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"].includes(u.hostname)) {
      if (u.pathname === "/watch") return u.searchParams.get("v");
      const parts = u.pathname.split("/").filter(Boolean);
      if (["live", "embed", "shorts"].includes(parts[0])) return parts[1] || null;
    }
  } catch {}
  return null;
}

function Panel({ number, state, active }) {
  const isMain = number === 1;
  const label = isMain ? "Primary player" : "Mirrored monitor";
  return (
    <div className={`panel ${isMain ? "panel-main" : ""}`}>
      <div className="panel-top">
        <div className="panel-name"><span className="panel-index">{String(number).padStart(2, "0")}</span><span>{label}</span></div>
        <span className={`status-dot ${active ? "is-live" : ""}`} />
      </div>
      <div className="panel-preview">
        {isMain ? (
          <div id="youtube-player" className="youtube-player">
            {!active && <div className="player-empty"><Youtube size={25}/><span>Primary stream player</span></div>}
          </div>
        ) : (
          <div className="mirror-preview">
            <div className="mirror-icon"><MonitorPlay size={22}/></div>
            <span>Monitoring mirror</span>
            <small>Shared player telemetry</small>
          </div>
        )}
      </div>
      <div className="panel-bottom">
        <span>{isMain ? state : (active ? "Following primary" : "Waiting")}</span>
        <span className="panel-meta">{isMain ? "1 player" : "Telemetry"}</span>
      </div>
    </div>
  );
}

export default function App() {
  const [url, setUrl] = useState("");
  const [videoId, setVideoId] = useState("");
  const [playerStatus, setPlayerStatus] = useState("idle");
  const [serverOnline, setServerOnline] = useState(false);
  const [error, setError] = useState("");
  const [lastEvent, setLastEvent] = useState("Waiting for a stream URL");
  const [muted, setMuted] = useState(true);
  const [showInfo, setShowInfo] = useState(false);
  const playerRef = useRef(null);
  const ytReadyRef = useRef(false);
  const socketRef = useRef(null);
  const active = ["playing", "buffering", "paused"].includes(playerStatus);

  const panels = useMemo(() => Array.from({ length: PANEL_COUNT }, (_, i) => i + 1), []);

  useEffect(() => {
    const socket = io(API || window.location.origin, { path: "/socket.io" });
    socketRef.current = socket;
    socket.on("connect", () => setServerOnline(true));
    socket.on("disconnect", () => setServerOnline(false));
    socket.on("stream:cleared", () => setLastEvent("Stream cleared"));
    return () => socket.disconnect();
  }, []);

  useEffect(() => {
    const loadApi = () => {
      if (window.YT?.Player) { ytReadyRef.current = true; return; }
      if (document.querySelector('script[data-youtube-api]')) return;
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      tag.dataset.youtubeApi = "true";
      document.head.appendChild(tag);
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        previous?.();
        ytReadyRef.current = true;
      };
    };
    loadApi();
    return () => { try { playerRef.current?.destroy(); } catch {} };
  }, []);

  const sendStatus = useCallback((status, extra = {}) => {
    setPlayerStatus(status);
    setLastEvent(`Player ${status}`);
    socketRef.current?.emit("player:status", { videoId, status, ...extra });
  }, [videoId]);

  const createPlayer = useCallback((id) => {
    if (!window.YT?.Player) {
      setError("YouTube player API is still loading. Try again in a moment.");
      return;
    }
    try { playerRef.current?.destroy(); } catch {}
    const host = document.getElementById("youtube-player");
    if (!host) return;
    host.innerHTML = "";
    playerRef.current = new window.YT.Player(host, {
      width: "100%",
      height: "100%",
      videoId: id,
      playerVars: { autoplay: 0, controls: 1, playsinline: 1, rel: 0, modestbranding: 1 },
      events: {
        onReady: (event) => {
          event.target.mute();
          setPlayerStatus("ready");
          setLastEvent("Player ready — press Play to start");
        },
        onStateChange: (event) => {
          const states = window.YT.PlayerState;
          const status = event.data === states.PLAYING ? "playing"
            : event.data === states.BUFFERING ? "buffering"
            : event.data === states.PAUSED ? "paused"
            : event.data === states.ENDED ? "ended"
            : event.data === states.CUED ? "ready" : "idle";
          sendStatus(status);
        },
        onError: (event) => {
          const messages = { 2: "Invalid video ID or parameter.", 5: "HTML5 player error.", 100: "Video unavailable or removed.", 101: "Embedding is disabled by the owner.", 150: "Embedding is disabled by the owner.", 153: "Referer or client identity could not be verified." };
          setError(messages[event.data] || `YouTube player error (${event.data}).`);
          sendStatus("error", { code: event.data });
        }
      }
    });
  }, [sendStatus]);

  const connectStream = async (e) => {
    e?.preventDefault();
    setError("");
    const id = parseYouTubeId(url);
    if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id)) {
      setError("Paste a valid YouTube watch, live, youtu.be, or embed URL.");
      return;
    }
    setVideoId(id);
    setPlayerStatus("loading");
    try {
      const response = await fetch(`${API}/api/stream`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoId: id, url })
      });
      if (!response.ok) throw new Error((await response.json()).error || "Could not configure stream.");
      setLastEvent("Stream configured");
      const waitForApi = () => {
        if (window.YT?.Player) createPlayer(id);
        else setTimeout(waitForApi, 250);
      };
      waitForApi();
    } catch (err) {
      setError(err.message || "Could not reach the monitor server.");
      setPlayerStatus("error");
    }
  };

  const play = () => {
    if (!playerRef.current) return;
    try {
      playerRef.current.unMute();
      playerRef.current.playVideo();
      setMuted(false);
    } catch { setError("Player is not ready yet."); }
  };
  const pause = () => playerRef.current?.pauseVideo();
  const stop = () => {
    playerRef.current?.stopVideo();
    sendStatus("stopped");
  };
  const clear = async () => {
    try { await fetch(`${API}/api/stream/clear`, { method: "POST" }); } catch {}
    try { playerRef.current?.destroy(); } catch {}
    playerRef.current = null;
    setVideoId(""); setUrl(""); setPlayerStatus("idle"); setError(""); setLastEvent("Waiting for a stream URL");
    const host = document.getElementById("youtube-player");
    if (host) host.innerHTML = '<div class="player-empty"><span>Primary stream player</span></div>';
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Signal size={19}/></div><div><strong>SIGNAL</strong><small>STREAM OBSERVABILITY</small></div></div>
        <div className="side-label">WORKSPACE</div>
        <div className="side-link selected"><LayoutGrid size={17}/> Live monitor <span className="side-count">50</span></div>
        <div className="side-link"><Activity size={17}/> Event history</div>
        <div className="side-label side-label-bottom">SYSTEM</div>
        <div className="side-link"><Server size={17}/> Server status</div>
        <div className="sidebar-bottom">
          <div className="server-card"><span className={`server-indicator ${serverOnline ? "online" : ""}`}/><div><b>{serverOnline ? "Control server online" : "Connecting to server"}</b><small>Control plane only</small></div></div>
          <div className="user-chip"><div className="avatar">M</div><div><b>Monitor workspace</b><small>Local instance</small></div><ChevronDown size={15}/></div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar"><div className="breadcrumb">Workspace <span>/</span> <b>Live monitor</b></div><div className="top-actions"><span className="secure-label"><ShieldCheck size={14}/> Private monitoring</span><button className="icon-button" onClick={() => setShowInfo(!showInfo)} aria-label="About"><CircleHelp size={18}/></button></div></header>
        <section className="page-heading">
          <div><div className="eyebrow"><span className="pulse"/>{videoId ? "STREAM CONFIGURED" : "MONITORING WORKSPACE"}</div><h1>Live stream monitor</h1><p>One primary YouTube player with 50 synchronized monitoring tiles.</p></div>
          <div className="heading-right"><div className="live-chip"><span className="status-dot"/> {playerStatus.toUpperCase()}</div><div className="updated">Updated just now</div></div>
        </section>

        <section className="control-card">
          <form onSubmit={connectStream} className="url-form">
            <label htmlFor="stream-url"><Youtube size={17}/> YOUTUBE LIVE URL</label>
            <div className="url-row"><div className="url-input-wrap"><Link2 size={17}/><input id="stream-url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://www.youtube.com/live/..." /></div><button className="primary-button" type="submit"><Radio size={16}/> Connect stream</button></div>
          </form>
          {error && <div className="error-banner"><AlertCircle size={16}/>{error}</div>}
          <div className="control-footer"><div className="stream-meta">{videoId ? <><span className="meta-label">VIDEO ID</span><code>{videoId}</code><a href={`https://www.youtube.com/watch?v=${videoId}`} target="_blank" rel="noreferrer"><ExternalLink size={13}/></a></> : <span>Paste a YouTube URL to configure the monitor.</span>}</div><div className="playback-actions"><button className="action-button play-action" onClick={play} disabled={!videoId}><Play size={14} fill="currentColor"/> Play</button><button className="action-button" onClick={pause} disabled={!videoId}><Pause size={14}/> Pause</button><button className="action-button" onClick={stop} disabled={!videoId}><Square size={13}/> Stop</button><button className="action-button clear-action" onClick={clear} disabled={!videoId}><RefreshCw size={14}/> Clear</button></div></div>
        </section>

        {showInfo && <div className="info-banner"><ShieldCheck size={18}/><div><b>How this dashboard works</b><p>Only panel 01 contains a real YouTube player. Panels 02–50 mirror its telemetry and do not create additional playback sessions or artificial view events. Video is delivered directly by YouTube; this server handles configuration and status only.</p></div></div>}

        <section className="stats-grid">
          <div className="stat-card"><div className="stat-top"><span>MONITOR TILES</span><LayoutGrid size={16}/></div><div className="stat-value">50 <small>/ 50</small></div><div className="stat-foot"><span className="foot-neutral">Configured</span><span>Fixed grid</span></div></div>
          <div className="stat-card"><div className="stat-top"><span>PRIMARY PLAYER</span><MonitorPlay size={16}/></div><div className="stat-value">{playerStatus === "playing" ? "Playing" : playerStatus === "idle" ? "Idle" : playerStatus}</div><div className="stat-foot"><span className={playerStatus === "playing" ? "foot-good" : "foot-neutral"}>{playerStatus === "playing" ? "Receiving playback" : "Awaiting playback"}</span><span>1 instance</span></div></div>
          <div className="stat-card"><div className="stat-top"><span>CONTROL SERVER</span><Wifi size={16}/></div><div className="stat-value">{serverOnline ? "Online" : "Offline"}</div><div className="stat-foot"><span className={serverOnline ? "foot-good" : "foot-warn"}>{serverOnline ? "Socket connected" : "Reconnecting"}</span><span>Port 4000</span></div></div>
          <div className="stat-card"><div className="stat-top"><span>LAST EVENT</span><Activity size={16}/></div><div className="stat-value event-value">{lastEvent}</div><div className="stat-foot"><span className="foot-neutral">Realtime telemetry</span><span>Socket.IO</span></div></div>
        </section>

        <section className="grid-section">
          <div className="section-heading"><div><h2>Monitoring grid <span>50</span></h2><p>One playback source · shared status across all tiles</p></div><div className="grid-legend"><span><i className="legend-live"/> Active</span><span><i className="legend-idle"/> Waiting</span></div></div>
          <div className="monitor-grid">{panels.map(n => <Panel key={n} number={n} state={playerStatus} active={active}/>)}</div>
        </section>
        <footer className="footer"><span> SIGNAL MONITOR <span className="footer-dot">·</span> LOCAL INSTANCE</span><span>Video traffic bypasses your server <span className="footer-dot">·</span> Built with React + Socket.IO</span></footer>
      </main>
    </div>
  );
}
