import type { RendererInstance, RendererMountContext } from "../core/types";
import { escapeHTML } from "../services/securityService";

const RETRO_POSTER =
  "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 640 360%22%3E%3Crect width=%22640%22 height=%22360%22 fill=%22%2325353d%22/%3E%3Cpath d=%22M0 250 170 110l105 93 110-130 255 177v110H0z%22 fill=%22%236f8793%22/%3E%3Ccircle cx=%22495%22 cy=%2272%22 r=%2234%22 fill=%22%23e0b37d%22/%3E%3Ctext x=%2232%22 y=%22330%22 fill=%22%23edf3f5%22 font-family=%22monospace%22 font-size=%2224%22%3ESLATE SAMPLE VIDEO%3C/text%3E%3C/svg%3E";
const RETRO_ALBUM =
  "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 180 180%22%3E%3Crect width=%22180%22 height=%22180%22 fill=%22%23273740%22/%3E%3Ccircle cx=%2290%22 cy=%2290%22 r=%2258%22 fill=%22%236f8995%22/%3E%3Ccircle cx=%2290%22 cy=%2290%22 r=%228%22 fill=%22%23edaa58%22/%3E%3Ctext x=%2290%22 y=%22158%22 fill=%22%23edf3f5%22 font-family=%22monospace%22 font-size=%2214%22 text-anchor=%22middle%22%3ESLATE SAMPLE%3C/text%3E%3C/svg%3E";

const RETRO_ICONS: Record<string, string> = {
  repeat: '<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3"/>',
  shuffle: '<path d="M18 3h3v3M3 17l5-5m4 0 9 9m-3 0h3v-3M3 7l5 5m4 0 9-9m-3 0h3v3"/>',
  prev: '<path d="M6 5v14m13-14L8 12l11 7z" fill="currentColor" stroke="none"/>',
  next: '<path d="M18 5v14M5 5l11 7-11 7z" fill="currentColor" stroke="none"/>',
  play: '<path d="m7 4 14 8-14 8z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="4" width="5" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4" width="5" height="16" rx="1" fill="currentColor" stroke="none"/>',
  add: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/>',
  volume: '<path d="M4 9h4l5-4v14l-5-4H4zM17 9a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12"/>',
  mute: '<path d="M4 9h4l5-4v14l-5-4H4zM17 9l5 6m0-6-5 6"/>',
  full: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2"/>'
};

function retroIcon(which: string): string {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${RETRO_ICONS[which] || ""}</svg>`;
}

function retroKey(which: string, label: string, primary = false): string {
  return `<button type="button" class="retro-key${primary ? " primary" : ""}" data-act="${which}" aria-label="${label}" title="${label}">${retroIcon(which)}</button>`;
}

function fmtTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const t = Math.floor(seconds);
  return Math.floor(t / 3600)
    ? `${Math.floor(t / 3600)}:${String(Math.floor((t % 3600) / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`
    : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

export async function renderRetroMedia(ctx: RendererMountContext): Promise<RendererInstance> {
  const { fileItem, container, stageEl } = ctx;
  const isVideo = fileItem.category === "Video";
  const demo = fileItem.demo;

  stageEl.classList.add("retro-active");

  const wrap = document.createElement("div");
  wrap.className = "retro-center";

  const device = document.createElement("section");
  device.className = `retro-device ${isVideo ? "video-device" : "audio-device"}`;
  device.setAttribute("aria-label", isVideo ? "Retro video player" : "Retro audio player");

  const screen = document.createElement("div");
  screen.className = `retro-lcd${isVideo ? " retro-video-screen" : ""}`;

  const playback = document.createElement(isVideo ? "video" : "audio");
  playback.preload = "metadata";
  if (isVideo) {
    (playback as HTMLVideoElement).playsInline = true;
    playback.className = "retro-video-native";
  }
  if (!demo && fileItem.file) {
    playback.src = ctx.createObjectUrl(fileItem.file);
  }

  let spectrumCanvas: HTMLCanvasElement | null = null;
  let audioMode: "eq" | "spectrum" | "waveform" = "eq";
  let audioCtx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let rafId = 0;

  if (isVideo) {
    const frame = document.createElement("div");
    frame.className = "retro-video-frame";
    if (demo) {
      const poster = document.createElement("img");
      poster.className = "retro-video-poster";
      poster.src = RETRO_POSTER;
      poster.alt = "Illustrative mountain lake video poster";
      frame.append(poster);
    } else {
      frame.append(playback);
    }
    const meta = document.createElement("div");
    meta.className = "retro-video-tech";
    meta.innerHTML = '<span data-role="resolution">VIDEO</span><span data-role="speed-label">1.0×</span>';
    frame.append(meta);
    screen.append(frame);
  } else {
    const head = document.createElement("div");
    head.className = "retro-audio-head";

    const album = document.createElement(demo ? "img" : "div");
    album.className = "retro-album" + (demo ? "" : " fallback-art");
    if (demo && album instanceof HTMLImageElement) {
      album.src = RETRO_ALBUM;
      album.alt = "Sample album artwork";
    } else {
      album.innerHTML = "♫";
      album.setAttribute("aria-label", "Audio file");
    }
    head.append(album);

    const track = document.createElement("div");
    track.className = "retro-song-meta";
    const title = document.createElement("div");
    title.className = "retro-song-title";
    title.textContent = demo ? "SLATE TEST TONE" : fileItem.name.replace(/\.[^.]+$/, "").replace(/_/g, " ");
    const artist = document.createElement("div");
    artist.className = "retro-song-artist";
    artist.textContent = demo ? "Slate Sample" : "Local audio";
    const albumName = document.createElement("div");
    albumName.className = "retro-song-album";
    albumName.textContent = demo ? "Local demonstration" : `${fileItem.ext} · This device`;
    track.append(title, artist, albumName);
    head.append(track);

    const eq = document.createElement("div");
    eq.className = "retro-eq";
    eq.setAttribute("aria-label", "Equalizer visualization");
    const heights = [28, 42, 71, 93, 78, 53, 38, 62, 87, 55, 75, 45];
    heights.forEach((h, i) => {
      const bar = document.createElement("i");
      bar.style.setProperty("--bar-h", `${h}%`);
      bar.style.setProperty("--bar-hi", `${Math.min(98, 25 + ((i * 23) % 74))}%`);
      bar.style.setProperty("--speed", `${0.43 + (i % 5) * 0.15}s`);
      bar.style.setProperty("--delay", `${-i * 0.09}s`);
      eq.append(bar);
    });
    head.append(eq);

    spectrumCanvas = document.createElement("canvas");
    spectrumCanvas.className = "retro-spectrum-canvas";
    spectrumCanvas.width = 160;
    spectrumCanvas.height = 66;
    spectrumCanvas.hidden = true;
    head.append(spectrumCanvas);

    screen.append(head);
    if (!demo) {
      playback.className = "retro-audio-native";
      playback.style.display = "none";
      screen.append(playback);
    }
  }

  const timeline = document.createElement("div");
  timeline.innerHTML = `<div class="retro-progress"><input class="retro-seek" data-role="seek" type="range" min="0" max="1000" value="0" style="--fill:0%" aria-label="Playback position"><div class="retro-times"><span data-role="elapsed">0:00</span><span data-role="duration">0:00</span></div></div>`;
  screen.append(timeline.firstElementChild!);

  const hardware = document.createElement("div");
  hardware.className = "retro-hardware";
  const keys = document.createElement("div");
  keys.className = "retro-keys";
  if (isVideo) {
    keys.innerHTML = `<div class="retro-volume">${retroKey("volume", "Volume / mute")}<div class="retro-volume-panel" data-role="volume-panel" hidden><label for="retroVolume">Volume</label><input type="range" id="retroVolume" data-role="volume" min="0" max="100" value="100" aria-label="Volume"></div></div>${retroKey("prev", "Back 10 seconds")}${retroKey("play", "Play / pause", true)}${retroKey("next", "Forward 10 seconds")}${retroKey("full", "Fullscreen")}${retroKey("settings", "Playback speed")}`;
  } else {
    keys.innerHTML = `${retroKey("repeat", "Repeat")}${retroKey("shuffle", "Shuffle")}${retroKey("prev", "Back 10 seconds")}${retroKey("play", "Play / pause", true)}${retroKey("next", "Forward 10 seconds")}${retroKey("add", "Add a file")}${retroKey("heart", "Favorite")}`;
  }
  hardware.innerHTML = '<div class="retro-speaker" aria-hidden="true"></div>';
  hardware.append(keys);
  hardware.insertAdjacentHTML("beforeend", '<div class="retro-speaker" aria-hidden="true"></div>');

  device.append(screen, hardware);
  wrap.append(device);

  const hint = document.createElement("div");
  hint.className = "retro-device-hint";
  hint.innerHTML = demo
    ? `SAMPLE PREVIEW <span aria-hidden="true">·</span> <strong>CHOOSE A LOCAL ${isVideo ? "VIDEO" : "AUDIO"} FILE TO PLAY</strong>`
    : `LOCAL ${escapeHTML(fileItem.ext)} <span aria-hidden="true">·</span> <strong>PLAYBACK READY</strong>`;
  wrap.append(hint);
  container.append(wrap);

  if (demo) {
    const sw = document.createElement("div");
    sw.className = "media-demo-switch";
    sw.innerHTML = `<button type="button" class="${!isVideo ? "active" : ""}" data-target="audio">MP3</button><button type="button" class="${isVideo ? "active" : ""}" data-target="video">MP4</button>`;
    sw.querySelectorAll<HTMLButtonElement>("button").forEach((btn) => {
      btn.onclick = () => ctx.onSelectFileById(btn.dataset.target!);
    });
    stageEl.append(sw);
  }

  const seek = device.querySelector<HTMLInputElement>("[data-role=seek]")!;
  const elapsed = device.querySelector<HTMLElement>("[data-role=elapsed]")!;
  const duration = device.querySelector<HTMLElement>("[data-role=duration]")!;
  const playButton = device.querySelector<HTMLButtonElement>("[data-act=play]")!;
  seek.disabled = demo;

  function ensureWebAudio() {
    if (demo || isVideo || analyser) return;
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      audioCtx = new AC();
      const source = audioCtx.createMediaElementSource(playback);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      source.connect(analyser);
      analyser.connect(audioCtx.destination);
    } catch {
      analyser = null;
    }
  }

  function drawAnalyzer() {
    if (!spectrumCanvas || audioMode === "eq" || playback.paused || !analyser) {
      rafId = 0;
      return;
    }
    const c2d = spectrumCanvas.getContext("2d");
    if (!c2d) return;
    c2d.clearRect(0, 0, spectrumCanvas.width, spectrumCanvas.height);

    if (audioMode === "spectrum") {
      const bins = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(bins);
      const count = 24;
      const barW = Math.floor(spectrumCanvas.width / count) - 1;
      for (let i = 0; i < count; i++) {
        const val = bins[i] / 255;
        const h = Math.max(3, Math.round(val * spectrumCanvas.height));
        c2d.fillStyle = "#38bdf8";
        c2d.fillRect(i * (barW + 1), spectrumCanvas.height - h, barW, h);
      }
    } else {
      const wave = new Uint8Array(analyser.fftSize);
      analyser.getByteTimeDomainData(wave);
      c2d.beginPath();
      c2d.strokeStyle = "#38bdf8";
      c2d.lineWidth = 2;
      for (let i = 0; i < wave.length; i++) {
        const x = (i / (wave.length - 1)) * spectrumCanvas.width;
        const y = (wave[i] / 255) * spectrumCanvas.height;
        if (i === 0) c2d.moveTo(x, y);
        else c2d.lineTo(x, y);
      }
      c2d.stroke();
    }
    rafId = requestAnimationFrame(drawAnalyzer);
  }

  const update = () => {
    if (!container.contains(wrap)) return;
    const t = playback.currentTime || 0;
    const d = Number.isFinite(playback.duration) ? playback.duration : 0;
    seek.value = d ? String(Math.round((t / d) * 1000)) : "0";
    seek.style.setProperty("--fill", `${d ? Math.min(100, (t / d) * 100) : 0}%`);
    elapsed.textContent = fmtTime(t);
    duration.textContent = fmtTime(d);
    device.classList.toggle("is-playing", !playback.paused && !playback.ended && !demo);
    playButton.innerHTML = retroIcon(!playback.paused && !playback.ended && !demo ? "pause" : "play");
    playButton.setAttribute("aria-label", playback.paused ? "Play" : "Pause");

    if (isVideo && !demo && playback instanceof HTMLVideoElement) {
      const label = device.querySelector<HTMLElement>("[data-role=resolution]");
      if (label) {
        label.textContent = playback.videoWidth && playback.videoHeight ? `${playback.videoWidth}×${playback.videoHeight}` : "VIDEO";
      }
    }
  };

  const onLoadedMeta = () => {
    const d = Number.isFinite(playback.duration) ? fmtTime(playback.duration) : "—";
    const extra: Record<string, string> = {
      ...(fileItem.metadata?.technical || {}),
      "Duration": d
    };
    if (isVideo && playback instanceof HTMLVideoElement && playback.videoWidth) {
      extra["Dimensions"] = `${playback.videoWidth} × ${playback.videoHeight} px`;
    }
    ctx.onMetadataUpdate({ technical: extra });
    update();
  };

  function playOrChoose() {
    if (demo) {
      ctx.onToast(`Sample cover only. Choose a local ${isVideo ? "video" : "audio"} file to play.`);
      ctx.onOpenFileRequest();
      return;
    }
    if (playback.paused) {
      if (!isVideo && audioMode !== "eq") {
        ensureWebAudio();
        void audioCtx?.resume();
      }
      playback.play().then(() => {
        if (audioMode !== "eq" && !rafId) drawAnalyzer();
      }).catch(() => ctx.onToast("Unable to play this file in the browser.", true));
    } else {
      playback.pause();
    }
  }

  playButton.addEventListener("click", playOrChoose);
  seek.addEventListener("input", () => {
    if (demo) return;
    const d = playback.duration;
    if (Number.isFinite(d) && d > 0) playback.currentTime = (d * Number(seek.value)) / 1000;
    update();
  });

  playback.addEventListener("loadedmetadata", onLoadedMeta);
  for (const type of ["play", "pause", "timeupdate", "durationchange", "ended", "seeked"]) {
    playback.addEventListener(type, update);
  }
  playback.addEventListener(
    "error",
    () => {
      if (container.contains(wrap)) {
        ctx.onToast("This codec may not be supported by your browser.", true);
        hint.textContent = "UNSUPPORTED MEDIA CODEC — TRY A DIFFERENT FILE";
      }
    },
    { once: true }
  );

  const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];

  if (isVideo) {
    const volumeKey = device.querySelector<HTMLButtonElement>("[data-act=volume]")!;
    const panel = device.querySelector<HTMLElement>("[data-role=volume-panel]")!;
    const vol = device.querySelector<HTMLInputElement>("[data-role=volume]")!;
    volumeKey.addEventListener("click", () => {
      panel.hidden = !panel.hidden;
      volumeKey.setAttribute("aria-expanded", String(!panel.hidden));
    });
    vol.addEventListener("input", () => {
      playback.volume = Number(vol.value) / 100;
      playback.muted = playback.volume === 0;
      volumeKey.innerHTML = retroIcon(playback.muted ? "mute" : "volume");
    });
    device.querySelector<HTMLButtonElement>("[data-act=prev]")!.onclick = () => {
      if (demo) return ctx.onToast("Open a local video to seek.");
      playback.currentTime = Math.max(0, (playback.currentTime || 0) - 10);
    };
    device.querySelector<HTMLButtonElement>("[data-act=next]")!.onclick = () => {
      if (demo) return ctx.onToast("Open a local video to seek.");
      if (Number.isFinite(playback.duration)) playback.currentTime = Math.min(playback.duration, (playback.currentTime || 0) + 10);
    };
    device.querySelector<HTMLButtonElement>("[data-act=full]")!.onclick = async () => {
      const frame = device.querySelector<HTMLElement>(".retro-video-frame")!;
      try {
        if (!document.fullscreenElement) await frame.requestFullscreen();
        else await document.exitFullscreen();
      } catch {
        ctx.onToast("Fullscreen is unavailable in this browser.", true);
      }
    };
    device.querySelector<HTMLButtonElement>("[data-act=settings]")!.onclick = () => {
      const next = speeds[(speeds.indexOf(playback.playbackRate) + 1) % speeds.length];
      playback.playbackRate = next;
      const lbl = device.querySelector<HTMLElement>("[data-role=speed-label]");
      if (lbl) lbl.textContent = `${next.toFixed(next % 1 ? 2 : 1)}×`;
      ctx.onToast(`Playback speed: ${next}×`);
    };
  } else {
    let shuffle = false;
    const shuffleKey = device.querySelector<HTMLButtonElement>("[data-act=shuffle]")!;
    const repeatKey = device.querySelector<HTMLButtonElement>("[data-act=repeat]")!;
    const heart = device.querySelector<HTMLButtonElement>("[data-act=heart]")!;
    repeatKey.onclick = () => {
      playback.loop = !playback.loop;
      repeatKey.setAttribute("aria-pressed", String(playback.loop));
      ctx.onToast(playback.loop ? "Repeat on" : "Repeat off");
    };
    shuffleKey.onclick = () => {
      shuffle = !shuffle;
      shuffleKey.setAttribute("aria-pressed", String(shuffle));
      ctx.onToast(shuffle ? "Shuffle on" : "Shuffle off");
    };
    heart.onclick = () => {
      const next = heart.getAttribute("aria-pressed") !== "true";
      heart.setAttribute("aria-pressed", String(next));
      ctx.onToast(next ? "Favorited in player" : "Unfavorited");
    };
    device.querySelector<HTMLButtonElement>("[data-act=add]")!.onclick = ctx.onOpenFileRequest;
    device.querySelector<HTMLButtonElement>("[data-act=prev]")!.onclick = () => {
      if (demo) return ctx.onOpenFileRequest();
      playback.currentTime = Math.max(0, (playback.currentTime || 0) - 10);
    };
    device.querySelector<HTMLButtonElement>("[data-act=next]")!.onclick = () => {
      if (demo) return ctx.onOpenFileRequest();
      if (Number.isFinite(playback.duration)) playback.currentTime = Math.min(playback.duration, (playback.currentTime || 0) + 10);
    };
  }

  function pushMediaControls() {
    if (isVideo) {
      ctx.onControlsChange([
        { id: "vid-play", kind: "button", label: playback.paused ? "Play" : "Pause" },
        { id: "vid-step-back", kind: "button", label: "-1 Frame" },
        { id: "vid-step-fwd", kind: "button", label: "+1 Frame" },
        {
          id: "vid-speed",
          kind: "select",
          label: "Speed",
          value: String(playback.playbackRate),
          options: speeds.map((s) => ({ value: String(s), label: `${s}×` }))
        },
        { id: "vid-full", kind: "button", label: "Fullscreen" }
      ]);
    } else {
      ctx.onControlsChange([
        { id: "aud-play", kind: "button", label: playback.paused ? "Play" : "Pause" },
        {
          id: "aud-viz",
          kind: "select",
          label: "Visualizer",
          value: audioMode,
          options: [
            { value: "eq", label: "Retro EQ" },
            { value: "spectrum", label: "Live Spectrum" },
            { value: "waveform", label: "Live Waveform" }
          ]
        },
        { id: "aud-repeat", kind: "toggle", label: "Repeat", active: playback.loop }
      ]);
    }
  }

  pushMediaControls();
  ctx.onStatusChange(demo ? "Sample preview" : "Ready to play", isVideo ? "Retro Video Player" : "Retro Audio Player");
  update();

  return {
    onControlAction: async (id, value) => {
      if (id === "vid-play" || id === "aud-play") {
        playOrChoose();
        pushMediaControls();
      } else if (id === "vid-step-back" && !demo) {
        playback.pause();
        playback.currentTime = Math.max(0, (playback.currentTime || 0) - 1 / 30);
      } else if (id === "vid-step-fwd" && !demo) {
        playback.pause();
        playback.currentTime = Math.min(playback.duration || 0, (playback.currentTime || 0) + 1 / 30);
      } else if (id === "vid-speed" && typeof value === "string") {
        playback.playbackRate = Number(value);
        const lbl = device.querySelector<HTMLElement>("[data-role=speed-label]");
        if (lbl) lbl.textContent = `${value}×`;
      } else if (id === "vid-full") {
        const frame = device.querySelector<HTMLElement>(".retro-video-frame");
        if (frame && !document.fullscreenElement) await frame.requestFullscreen().catch(() => {});
      } else if (id === "aud-viz" && typeof value === "string") {
        audioMode = value as typeof audioMode;
        const eq = device.querySelector<HTMLElement>(".retro-eq");
        if (eq && spectrumCanvas) {
          eq.hidden = audioMode !== "eq";
          spectrumCanvas.hidden = audioMode === "eq";
          if (audioMode !== "eq" && !demo) {
            ensureWebAudio();
            void audioCtx?.resume();
            if (!playback.paused && !rafId) drawAnalyzer();
          }
        }
        pushMediaControls();
      } else if (id === "aud-repeat") {
        playback.loop = !playback.loop;
        device.querySelector("[data-act=repeat]")?.setAttribute("aria-pressed", String(playback.loop));
        pushMediaControls();
      }
    },
    captureScreenshot: async () => {
      if (!isVideo || demo || !(playback instanceof HTMLVideoElement) || !playback.videoWidth) return null;
      const c = document.createElement("canvas");
      c.width = playback.videoWidth;
      c.height = playback.videoHeight;
      c.getContext("2d")?.drawImage(playback, 0, 0);
      return new Promise<Blob | null>((res) => c.toBlob(res, "image/png"));
    },
    dispose: () => {
      if (rafId) cancelAnimationFrame(rafId);
      playback.pause();
      playback.removeAttribute("src");
      playback.load();
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
      }
      stageEl.classList.remove("retro-active");
      stageEl.querySelectorAll(".media-demo-switch").forEach((el) => el.remove());
      container.replaceChildren();
    }
  };
}

export async function mountMediaRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  return renderRetroMedia(ctx);
}
