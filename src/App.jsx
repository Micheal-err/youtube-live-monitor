import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import {
  Activity, AlertCircle, ChevronDown, CircleHelp, ExternalLink,
  LayoutGrid, Link2, MonitorPlay, Pause, Play, Radio,
  RefreshCw, Server, ShieldCheck, Signal, Square, Wifi, Youtube
} from "lucide-react";

const API = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
const IS_LOCALHOST = typeof window !== "undefined" && ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
const BACKEND_ENABLED = Boolean(API) || IS_LOCALHOST;
const PANEL_COUNT = 50;
const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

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

function Panel({ number, state, active, hasVideo, playerContainerRef }) {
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
          <div className="youtube-player-wrap">
            <div ref={playerContainerRef} className="youtube-player" />
            {!hasVideo && (
              <div className="player-empty">
                <Youtube size={25} />
                <span>Primary stream player</span>
              </div>
            )}
          </div>
        ) : (
          <div className="mirror-preview">
            <div className="mirror-icon"><MonitorPlay size={22} /></div>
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
  const [standalone, setStandalone] = useState(!BACKEND_ENABLED);
  const [error, setError] = useState("");
  const [lastEvent, setLastEvent] = useState("Waiting for a stream URL");
  const [showInfo, setShowInfo] = useState(false);
  const playerRef = useRef(null);
  const playerContainerRef = useRef(null);
  const ytReadyRef = useRef(false);
  const waitTimerRef = useRef(null);
  const videoIdRef = useRef("");
  const socketRef = useRef(null);
  const active = ["playing", "buffering", "paused"].includes(playerStatus);

  const panels = useMemo(() => Array.from({ length: PANEL_COUNT }, (_, i) => i + 1), []);

  const clearWaitTimer = useCallback(() => {
    if (waitTimerRef.current) {
      clearTimeout(waitTimerRef.current);
      waitTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!BACKEND_ENABLED) {
      setStandalone(true);
      setServerOnline(false);
      return;
    }
    const socket = io(API || window.location.origin, {
      path: "/socket.io",
      reconnectionAttempts: 5
    });
    socketRef.current = socket;
    socket.on("connect", () => {
      setStandalone(false);
      setServerOnline(true);
    });
    socket.on("disconnect", () => setServerOnline(false));
    socket.on("connect_error", () => setServerOnline(false));
    socket.io.on("reconnect_failed", () => setStandalone(true));
    socket.on("stream:configured", (stream) => {
      if (stream?.videoId && stream.videoId !== videoIdRef.current) {
        setLastEvent(`Configured ${stream.videoId}`);
      }
    });
    socket.on("stream:cleared", () => setLastEvent("Stream cleared"));
    return () => socket.disconnect();
  }, []);

  useEffect(() => {
    const loadApi = () => {
      if (window.YT?.Player) { ytReadyRef.current = true; return; }
      if (document.querySelector("script[data-youtube-api]")) return;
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
    return () => {
      clearWaitTimer();
      try { playerRef.current?.destroy(); } catch {}
      playerRef.current = null;
      if (playerContainerRef.current) playerContainerRef.current.innerHTML = "";
    };
  }, [clearWaitTimer]);

  const sendStatus = useCallback((status, extra = {}, explicitVideoId) => {
    setPlayerStatus(status);
    setLastEvent(`Player ${status}`);
    socketRef.current?.emit("player:status", {
      videoId: explicitVideoId ?? videoIdRef.current,
      status,
      ...extra
    });
  }, []);

  const destroyPlayer = useCallback(() => {
    clearWaitTimer();
    try { playerRef.current?.destroy(); } catch {}
    playerRef.current = null;
    if (playerContainerRef.current) playerContainerRef.current.innerHTML = "";
  }, [clearWaitTimer]);

  const createPlayer = useCallback((id) => {
    if (!window.YT?.Player) {
      setError("YouTube player API is still loading. Try again in a moment.");
      return;
    }
    const container = playerContainerRef.current;
    if (!container) return;
    destroyPlayer();
    const mount = document.createElement("div");
    mount.style.width = "100%";
    mount.style.height = "100%";
    container.appendChild(mount);
    playerRef.current = new window.YT.Player(mount, {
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
          sendStatus(status, {}, id);
        },
        onError: (event) => {
          const messages = {
            2: "Invalid video ID or parameter.",
            5: "HTML5 player error.",
            100: "Video unavailable or removed.",
            101: "Embedding is disabled by the owner.",
            150: "Embedding is disabled by the owner.",
            153: "Referer or client identity could not be verified."
          };
          setError(messages[event.data] || `YouTube player error (${event.data}).`);
          sendStatus("error", { code: event.data }, id);
        }
      }
    });
  }, [destroyPlayer, sendStatus]);

  const connectStream = async (e) => {
    e?.preventDefault();
    setError("");
    clearWaitTimer();
    const id = parseYouTubeId(url);
    if (!id || !VIDEO_ID_RE.test(id)) {
      setError("Paste a valid YouTube watch, live, youtu.be, or embed URL.");
      return;
    }
    videoIdRef.current = id;
    setVideoId(id);
    setPlayerStatus("loading");

    if (BACKEND_ENABLED) {
      try {
        const response = await fetch(`${API}/api/stream`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ videoId: id, url: url.trim() })
        });
        if (response.ok) {
          setStandalone(false);
          setLastEvent("Stream configured");
        } else if (response.status === 404) {
          setStandalone(true);
          setLastEvent("Stream loaded (local mode)");
        } else {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error || "Could not configure stream.");
        }
      } catch (err) {
        if (err instanceof TypeError) {
          setStandalone(true);
          setLastEvent("Stream loaded (local mode)");
        } else {
          setError(err.message || "Could not reach the monitor server.");
          setPlayerStatus("error");
          return;
        }
      }
    } else {
      setLastEvent("Stream loaded (local mode)");
    }

    let attempts = 0;
    const maxAttempts = 40;
    const waitForApi = () => {
      if (videoIdRef.current !== id) return;
      if (window.YT?.Player) {
        createPlayer(id);
        return;
      }
      attempts += 1;
      if (attempts >= maxAttempts) {
        setError("YouTube player API failed to load. Check your network or ad blocker.");
        setPlayerStatus("error");
        return;
      }
      waitTimerRef.current = setTimeout(waitForApi, 250);
    };
    waitForApi();
  };

  const play = () => {
    if (typeof playerRef.current?.playVideo !== "function") {
      setError("Player is not ready yet.");
      return;
    }
    try {
      playerRef.current.unMute();
      playerRef.current.playVideo();
    } catch {
      setError("Player is not ready yet.");
    }
  };

  const pause = () => {
    if (typeof playerRef.current?.pauseVideo === "function") {
      playerRef.current.pauseVideo();
    }
  };

  const stop = () => {
    if (typeof playerRef.current?.stopVideo === "function") {
      playerRef.current.stopVideo();
    }
    sendStatus("stopped");
  };

  const clear = async () => {
    videoIdRef.current = "";
    destroyPlayer();
    setVideoId("");
    setUrl("");
    setPlayerStatus("idle");
    setError("");
    setLastEvent("Waiting for a stream URL");
    if (BACKEND_ENABLED && serverOnline) {
      try { await fetch(`${API}/api/stream/clear`, { method: "POST" }); } catch {}
    }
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
          <div className="server-card"><span className={`server-indicator ${serverOnline || standalone ? "online" : ""}`}/><div><b>{serverOnline ? "Control server online" : standalone ? "Browser-only mode" : "Connecting to server"}</b><small>{standalone ? "No backend configured" : "Control plane only"}</small></div></div>
          <div className="user-chip"><div className="avatar">M</div><div><b>Monitor workspace</b><small>Local instance</small></div><ChevronDown size={15}/></div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar"><div className="breadcrumb">Workspace <span>/</span> <b>Live monitor</b></div><div className="top-actions"><span className="secure-label"><ShieldCheck size={14}/> Private monitoring</span><button className="icon-button" onClick={() => setShowInfo(!showInfo)} aria-label="About"><CircleHelp size={18}/></button></div></header>
        <section className="page-heading">
          <div><div className="eyebrow"><span className="pulse"/>{videoId ? "STREAM CONFIGURED" : "MONITORING WORKSPACE"}</div><h1>Live stream monitor</h1><p>One primary YouTube player with 50 synchronized monitoring tiles.</p></div>
          <div className="heading-right"><div className={`live-chip ${playerStatus === "error" ? "is-error" : active ? "is-live" : ""}`}><span className={`status-dot ${active ? "is-live" : playerStatus === "error" ? "is-error" : ""}`}/> {playerStatus.toUpperCase()}</div><div className="updated">Updated just now</div></div>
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
          <div className="stat-card"><div className="stat-top"><span>CONTROL SERVER</span><Wifi size={16}/></div><div className="stat-value">{serverOnline ? "Online" : standalone ? "Local" : "Offline"}</div><div className="stat-foot"><span className={serverOnline ? "foot-good" : standalone ? "foot-neutral" : "foot-warn"}>{serverOnline ? "Socket connected" : standalone ? "Client-side playback" : "Reconnecting"}</span><span>{standalone ? "Static host" : "Port 4000"}</span></div></div>
          <div className="stat-card"><div className="stat-top"><span>LAST EVENT</span><Activity size={16}/></div><div className="stat-value event-value">{lastEvent}</div><div className="stat-foot"><span className="foot-neutral">Realtime telemetry</span><span>Socket.IO</span></div></div>
        </section>

        <section className="grid-section">
          <div className="section-heading"><div><h2>Monitoring grid <span>50</span></h2><p>One playback source · shared status across all tiles</p></div><div className="grid-legend"><span><i className="legend-live"/> Active</span><span><i className="legend-idle"/> Waiting</span></div></div>
          <div className="monitor-grid">{panels.map(n => <Panel key={n} number={n} state={playerStatus} active={active} hasVideo={Boolean(videoId)} playerContainerRef={n === 1 ? playerContainerRef : undefined}/>)}</div>
        </section>
        <footer className="footer"><span> SIGNAL MONITOR <span className="footer-dot">·</span> LOCAL INSTANCE</span><span>Video traffic bypasses your server <span className="footer-dot">·</span> Built with React + Socket.IO</span></footer>
      </main>
    </div>
  );
}
