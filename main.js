(() => {
  /* =========================================================
     BGM Config:
     - 默认开箱即用：纯代码实时合成双面氛围音乐（零体积、零版权风险）
     - 如果你用 Suno / Lyria 或本地准备好了昼夜双曲：
       把文件放到 ./audio/night.mp3 和 ./audio/day.mp3，
       然后把下方 USE_CUSTOM_AUDIO 改为 true，即可自动淡入淡出切换！
     ========================================================= */
  const USE_CUSTOM_AUDIO = false;
  const BGM_TRACKS = {
    dark: "./audio/night.mp3",
    light: "./audio/day.mp3"
  };

  const html = document.documentElement;
  const body = document.body;
  const themeBtn = document.getElementById("theme-toggle");
  const phaseLabel = document.getElementById("phase-label");
  const phaseClock = document.getElementById("phase-clock");
  const bgmBtn = document.getElementById("bgm-toggle");
  const bgmSlider = document.getElementById("bgm-volume");
  const timepiece = document.getElementById("timepiece");
  const handHour = document.getElementById("hand-hour");
  const handMinute = document.getElementById("hand-minute");
  const handSecond = document.getElementById("hand-second");
  const topbar = document.getElementById("topbar");
  const ambientCanvas = document.getElementById("ambient-canvas");
  const ambientCtx = ambientCanvas.getContext("2d");
  const ribbonCanvas = document.getElementById("ribbon-canvas");
  const ribbonCtx = ribbonCanvas.getContext("2d");

  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reducedMotion = motionQuery.matches;
  let timeStopped = false;

  /* ---------------------------------------------------------
     1. Adaptive Performance Tier (Device + Live FPS Governor)
     --------------------------------------------------------- */
  const cpuCores = navigator.hardwareConcurrency || 4;
  let perfTier = (cpuCores <= 4 || window.innerWidth < 768) ? 1 : 2; // 2=full, 1=balanced, 0=lightweight
  let slowFrameStreak = 0;

  function motionSpeedScale() {
    if (reducedMotion) return 0.55;
    if (perfTier === 0) return 0.72;
    return 1.0;
  }

  function targetMoteCount(w) {
    if (perfTier === 0) return 12;
    if (reducedMotion || w < 768) return 18;
    return perfTier === 2 ? 32 : 22;
  }

  function ribbonStepPx() {
    if (perfTier === 0) return 32;
    if (perfTier === 1 || reducedMotion) return 24;
    return 18;
  }

  /* ---------------------------------------------------------
     2. Dual-Track BGM & Piano Audio Engine
        (Custom MP3 Crossfade OR Built-in Generative Ambient)
     --------------------------------------------------------- */
  let audioCtx = null;
  let masterFilter = null;
  let masterGain = null;
  let masterCompressor = null;
  let bgmPlaying = false;
  let bgmVolume = (Number(bgmSlider?.value || 48)) / 100;

  // Custom MP3 crossfade state
  let customAudio = null; // { dark: { el, gain }, light: { el, gain } }

  // Generative ambient scheduler state
  let genTimer = null;
  let genStep = 0;

  const NIGHT_FREQS = [293.66, 329.63, 349.23, 392.0, 440.0, 466.16, 523.25, 311.13, 369.99, 415.3, 493.88];
  const DAY_FREQS   = [349.23, 392.0, 440.0, 493.88, 523.25, 587.33, 659.25, 369.99, 415.3, 466.16, 554.37];

  // Nocturnal D-minor 9 / Bb-maj7 / G-min9 / A-sus4 voicings (Hz)
  const NIGHT_CHORDS = [
    [146.83, 220.00, 261.63, 329.63, 349.23],
    [116.54, 174.61, 220.00, 293.66, 349.23],
    [196.00, 233.08, 293.66, 349.23, 440.00],
    [110.00, 164.81, 220.00, 293.66, 329.63]
  ];
  // Sunlit F-maj9 / C-add9 / Dm9 / Bb-maj7 voicings (Hz)
  const DAY_CHORDS = [
    [174.61, 261.63, 329.63, 392.00, 440.00],
    [130.81, 196.00, 293.66, 329.63, 392.00],
    [146.83, 220.00, 261.63, 329.63, 440.00],
    [116.54, 174.61, 220.00, 293.66, 392.00]
  ];

  const keyCooldowns = new Map();
  const keyTimers = new WeakMap();

  function ensureAudioGraph() {
    if (audioCtx) {
      if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      return true;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return false;
    audioCtx = new AudioCtor();

    masterFilter = audioCtx.createBiquadFilter();
    masterFilter.type = "lowpass";
    masterFilter.frequency.value = timeStopped ? 680 : 16000;
    masterFilter.Q.value = 0.7;

    masterGain = audioCtx.createGain();
    masterGain.gain.value = bgmVolume * 0.75;

    masterCompressor = audioCtx.createDynamicsCompressor();
    masterFilter.connect(masterGain);
    masterGain.connect(masterCompressor);
    masterCompressor.connect(audioCtx.destination);
    return true;
  }

  function updateMasterFilterForTimeStop() {
    if (!audioCtx || !masterFilter) return;
    const now = audioCtx.currentTime;
    masterFilter.frequency.cancelScheduledValues(now);
    masterFilter.frequency.setTargetAtTime(timeStopped ? 680 : 16000, now, 0.25);
  }

  function playSoftNote(freq, { volume = 0.075, duration = 1.6, pad = false } = {}) {
    if (!ensureAudioGraph()) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const overtone = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const overGain = audioCtx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    overtone.type = "triangle";
    overtone.frequency.setValueAtTime(pad ? freq * 1.5 : freq * 2, now);

    const attack = pad ? 0.85 : 0.024;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), now + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    overGain.gain.setValueAtTime(0.0001, now);
    overGain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume * (pad ? 0.14 : 0.22)), now + attack);
    overGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.65);

    osc.connect(gain);
    overtone.connect(overGain);
    overGain.connect(gain);
    gain.connect(masterFilter);

    osc.onended = () => {
      osc.disconnect();
      overtone.disconnect();
      overGain.disconnect();
      gain.disconnect();
    };

    osc.start(now);
    overtone.start(now);
    osc.stop(now + duration + 0.06);
    overtone.stop(now + duration * 0.7 + 0.06);
  }

  function playHarmonic(idx) {
    const nowMs = performance.now();
    if (nowMs - (keyCooldowns.get(idx) || 0) < 65) return;
    keyCooldowns.set(idx, nowMs);
    const isDark = html.getAttribute("data-theme") === "dark";
    const table = isDark ? NIGHT_FREQS : DAY_FREQS;
    playSoftNote(table[idx % table.length], { volume: 0.08, duration: 1.5 });
  }

  /* Custom MP3 tracks crossfade */
  function initCustomTracks() {
    if (customAudio || !ensureAudioGraph()) return;
    const makeTrack = (src) => {
      const el = new Audio(src);
      el.loop = true;
      el.crossOrigin = "anonymous";
      el.preload = "auto";
      const srcNode = audioCtx.createMediaElementSource(el);
      const gain = audioCtx.createGain();
      gain.gain.value = 0.0001;
      srcNode.connect(gain);
      gain.connect(masterFilter);
      return { el, gain };
    };
    customAudio = {
      dark: makeTrack(BGM_TRACKS.dark),
      light: makeTrack(BGM_TRACKS.light)
    };
  }

  function syncCustomCrossfade() {
    if (!customAudio || !audioCtx) return;
    const isDark = html.getAttribute("data-theme") === "dark";
    const now = audioCtx.currentTime;
    const active = isDark ? customAudio.dark : customAudio.light;
    const inactive = isDark ? customAudio.light : customAudio.dark;

    if (bgmPlaying) {
      active.el.play().catch(() => {});
      inactive.el.play().catch(() => {});
      active.gain.gain.cancelScheduledValues(now);
      inactive.gain.gain.cancelScheduledValues(now);
      active.gain.gain.setTargetAtTime(0.85, now, 0.45);
      inactive.gain.gain.setTargetAtTime(0.0001, now, 0.45);
    } else {
      active.gain.gain.setTargetAtTime(0.0001, now, 0.25);
      inactive.gain.gain.setTargetAtTime(0.0001, now, 0.25);
      setTimeout(() => {
        if (!bgmPlaying && customAudio) {
          customAudio.dark.el.pause();
          customAudio.light.el.pause();
        }
      }, 650);
    }
  }

  /* Built-in Generative Felt-Piano & Velvet-Pad BGM */
  function scheduleGenerativeTick() {
    if (!bgmPlaying) return;
    if (!document.hidden) {
      const isDark = html.getAttribute("data-theme") === "dark";
      const chords = isDark ? NIGHT_CHORDS : DAY_CHORDS;
      const chordIdx = Math.floor(genStep / 6) % chords.length;
      const beatInBar = genStep % 6;
      const chord = chords[chordIdx];

      if (beatInBar === 0) {
        // Warm low pad foundation on bar downbeat
        playSoftNote(chord[0], { volume: 0.042, duration: 5.2, pad: true });
        playSoftNote(chord[1], { volume: 0.028, duration: 4.8, pad: true });
      }

      // Sparse poetic piano droplet pattern (leaves breathing silence)
      const pattern = isDark ? [2, 4, -1, 3, 2, -1] : [2, 3, 4, -1, 3, 2];
      const noteSlot = pattern[beatInBar];
      if (noteSlot >= 0) {
        const octaveLift = (genStep % 12 === 7) ? 2 : 1;
        playSoftNote(chord[noteSlot] * octaveLift, {
          volume: isDark ? 0.042 : 0.038,
          duration: 2.3
        });
      }
      genStep++;
    }
    const intervalMs = html.getAttribute("data-theme") === "dark" ? 860 : 780;
    genTimer = setTimeout(scheduleGenerativeTick, intervalMs);
  }

  function startBgm() {
    if (!ensureAudioGraph()) return;
    bgmPlaying = true;
    bgmBtn.setAttribute("aria-pressed", "true");
    if (USE_CUSTOM_AUDIO) {
      initCustomTracks();
      syncCustomCrossfade();
    } else {
      if (genTimer) clearTimeout(genTimer);
      scheduleGenerativeTick();
    }
  }

  function stopBgm() {
    bgmPlaying = false;
    bgmBtn.setAttribute("aria-pressed", "false");
    if (USE_CUSTOM_AUDIO) {
      syncCustomCrossfade();
    } else if (genTimer) {
      clearTimeout(genTimer);
      genTimer = null;
    }
  }

  bgmBtn.addEventListener("click", () => {
    if (bgmPlaying) stopBgm();
    else startBgm();
  });

  if (bgmSlider) {
    bgmSlider.addEventListener("input", () => {
      bgmVolume = Number(bgmSlider.value) / 100;
      if (masterGain && audioCtx) {
        masterGain.gain.setTargetAtTime(bgmVolume * 0.75, audioCtx.currentTime, 0.05);
      }
    });
  }

  /* ---------------------------------------------------------
     3. Safe Theme Duality (00:00 · 25:00 <-> 12:00 · 07:00)
     --------------------------------------------------------- */
  function readSavedTheme() {
    try {
      const saved = localStorage.getItem("mnf-theme");
      if (saved === "light" || saved === "dark") return saved;
    } catch {}
    return null;
  }

  function saveTheme(theme) {
    try {
      localStorage.setItem("mnf-theme", theme);
    } catch {}
  }

  function applyTheme(theme, shouldRender = true) {
    html.setAttribute("data-theme", theme);
    const isDark = theme === "dark";
    phaseLabel.textContent = isDark ? "00:00" : "12:00";
    phaseClock.textContent = isDark ? "00:00  ·  25:00" : "12:00  ·  07:00";
    saveTheme(theme);
    if (USE_CUSTOM_AUDIO && bgmPlaying) syncCustomCrossfade();
    if (shouldRender && ambW > 0) renderBoth();
  }

  themeBtn.addEventListener("click", () => {
    const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next, true);
    if (bgmPlaying) playHarmonic(next === "dark" ? 0 : 4);
  });

  /* ---------------------------------------------------------
     4. Minimalist Lunar Timepiece & Time-Stop
     --------------------------------------------------------- */
  let lastClockKey = "";

  function updateClock(force) {
    if (timeStopped) return;
    const now = new Date();
    const s = now.getSeconds();
    const m = now.getMinutes();
    const h = now.getHours() % 12;
    const key = `${h}:${m}:${s}`;
    if (!force && key === lastClockKey) return;
    lastClockKey = key;

    const mins = m + s / 60;
    const hrs = h + mins / 60;
    handHour.style.transform = `rotate(${(hrs * 30).toFixed(1)}deg)`;
    handMinute.style.transform = `rotate(${(mins * 6).toFixed(1)}deg)`;
    handSecond.style.transform = `rotate(${s * 6}deg)`;
  }

  timepiece.addEventListener("click", () => {
    timeStopped = !timeStopped;
    body.classList.toggle("time-stopped", timeStopped);
    timepiece.classList.toggle("frozen", timeStopped);
    timepiece.setAttribute("aria-pressed", String(timeStopped));
    if (timeStopped) {
      handHour.style.transform = "rotate(0deg)";
      handMinute.style.transform = "rotate(0deg)";
      handSecond.style.transform = "rotate(0deg)";
    } else {
      updateClock(true);
    }
    updateMasterFilterForTimeStop();
    syncLoop();
    renderBoth();
  });

  /* Piano key interactions */
  document.querySelectorAll(".pkey").forEach((key) => {
    const idx = Number(key.dataset.note || 0);
    const pulseKey = () => {
      const prev = keyTimers.get(key);
      if (prev) clearTimeout(prev);
      key.classList.add("active");
      keyTimers.set(key, setTimeout(() => key.classList.remove("active"), 340));
    };

    key.addEventListener("click", () => {
      pulseKey();
      if (!timeStopped) spawnSparkFromElement(key);
      if (bgmPlaying) playHarmonic(idx);
    });

    key.addEventListener("pointerenter", (e) => {
      if (e.pointerType !== "mouse") return;
      if (!timeStopped) spawnSparkFromElement(key);
      if (bgmPlaying) playHarmonic(idx);
    });
  });

  /* ---------------------------------------------------------
     5. Adaptive Canvases: Ambient Starlight & Silk Ribbon
     --------------------------------------------------------- */
  let ambW = 0;
  let ambH = 0;
  let ribW = 0;
  let ribH = 112;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let phase = 0.6;
  let rafId = null;
  let lastTs = 0;

  const pointer = { x: -999, y: -999, active: false };
  const motes = [];
  const sparks = [];

  function syncMotePool(w, h) {
    const desired = targetMoteCount(w);
    if (motes.length > desired) {
      motes.length = desired;
    }
    while (motes.length < desired) {
      const i = motes.length;
      motes.push({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 0.75 + Math.random() * 1.35,
        vx: (Math.random() - 0.5) * 0.13,
        vy: -0.045 - Math.random() * 0.11,
        alpha: 0.18 + Math.random() * 0.36,
        hue: i % 5
      });
    }
  }

  function resizeCanvases(force = false) {
    const nextW = document.documentElement.clientWidth;
    const nextH = window.innerHeight;
    const maxDpr = perfTier === 0 ? 1 : 2;
    const nextDpr = Math.min(window.devicePixelRatio || 1, maxDpr);

    if (!force && nextW === ambW && nextH === ambH && nextDpr === dpr) return;
    ambW = nextW;
    ambH = nextH;
    ribW = nextW;
    ribH = ribbonCanvas.clientHeight || 112;
    dpr = nextDpr;

    ambientCanvas.width = Math.floor(ambW * dpr);
    ambientCanvas.height = Math.floor(ambH * dpr);
    ambientCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ribbonCanvas.width = Math.floor(ribW * dpr);
    ribbonCanvas.height = Math.floor(ribH * dpr);
    ribbonCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    syncMotePool(ambW, ambH);
    for (const m of motes) {
      if (m.x > ambW) m.x = m.x % ambW;
      if (m.y > ambH) m.y = m.y % ambH;
    }
    renderBoth();
  }

  function spawnSparkFromElement(el) {
    if (sparks.length > 36) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height * 0.35;
    for (let i = 0; i < 4; i++) {
      sparks.push({
        x: cx + (Math.random() - 0.5) * 10,
        y: cy,
        vx: (Math.random() - 0.5) * 0.85,
        vy: -0.55 - Math.random() * 0.95,
        life: 1,
        r: 1.4 + Math.random() * 1.4
      });
    }
    syncLoop();
  }

  function drawAmbient(dt) {
    const isDark = html.getAttribute("data-theme") === "dark";
    ambientCtx.clearRect(0, 0, ambW, ambH);

    const speed = motionSpeedScale();
    const palette = isDark
      ? ["#38bdf8", "#cbd5e1", "#818cf8", "#34d399", "#f472b6"]
      : ["#0284c7", "#64748b", "#0369a1", "#059669", "#db2777"];

    for (const m of motes) {
      if (!timeStopped && dt > 0) {
        m.x += m.vx * dt * speed;
        m.y += m.vy * dt * speed;
        if (m.y < -12) { m.y = ambH + 12; m.x = Math.random() * ambW; }
        if (m.x < -12) m.x = ambW + 12;
        if (m.x > ambW + 12) m.x = -12;
      }
      ambientCtx.beginPath();
      ambientCtx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ambientCtx.fillStyle = palette[m.hue];
      ambientCtx.globalAlpha = isDark ? m.alpha * 0.65 : m.alpha * 0.36;
      ambientCtx.fill();
    }

    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      if (!timeStopped && dt > 0) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.life -= 0.022 * dt;
      }
      if (s.life <= 0) {
        sparks.splice(i, 1);
        continue;
      }
      ambientCtx.beginPath();
      ambientCtx.arc(s.x, s.y, s.r * s.life, 0, Math.PI * 2);
      ambientCtx.fillStyle = isDark ? "#f9a8d4" : "#db2777";
      ambientCtx.globalAlpha = s.life * 0.75;
      ambientCtx.fill();
    }
    ambientCtx.globalAlpha = 1;
  }

  function drawRibbon() {
    const isDark = html.getAttribute("data-theme") === "dark";
    ribbonCtx.clearRect(0, 0, ribW, ribH);

    const midY = ribH * 0.52;
    const grad = ribbonCtx.createLinearGradient(0, midY, ribW, midY);
    if (isDark) {
      grad.addColorStop(0, "rgba(56, 189, 248, 0)");
      grad.addColorStop(0.22, "rgba(129, 140, 248, 0.32)");
      grad.addColorStop(0.55, "rgba(192, 132, 252, 0.48)");
      grad.addColorStop(0.82, "rgba(244, 114, 182, 0.44)");
      grad.addColorStop(1, "rgba(244, 114, 182, 0)");
    } else {
      grad.addColorStop(0, "rgba(2, 132, 199, 0)");
      grad.addColorStop(0.22, "rgba(99, 102, 241, 0.24)");
      grad.addColorStop(0.55, "rgba(168, 85, 247, 0.34)");
      grad.addColorStop(0.82, "rgba(219, 39, 119, 0.34)");
      grad.addColorStop(1, "rgba(219, 39, 119, 0)");
    }

    let localPointerY = null;
    if (pointer.active) {
      const rTop = ribbonCanvas.offsetTop - window.scrollY;
      const relY = pointer.y - rTop;
      if (relY > -140 && relY < ribH + 140) {
        localPointerY = relY;
      }
    }

    const step = ribbonStepPx();
    const ampFactor = reducedMotion ? 0.72 : 1.0;

    const strokeWave = (lineWidth, alpha, ampScale, phaseShift) => {
      ribbonCtx.beginPath();
      for (let x = 0; x <= ribW + step; x += step) {
        let pull = 0;
        if (localPointerY !== null) {
          const dist = Math.hypot(x - pointer.x, midY - localPointerY);
          if (dist < 220) {
            pull = (1 - dist / 220) * (localPointerY - midY) * (reducedMotion ? 0.14 : 0.22);
          }
        }
        const y =
          midY +
          Math.sin(x * 0.0042 + phase + phaseShift) * 13 * ampScale * ampFactor +
          Math.cos(x * 0.0085 - phase * 0.7) * 5.5 * ampScale * ampFactor +
          pull;
        if (x === 0) ribbonCtx.moveTo(x, y);
        else ribbonCtx.lineTo(x, y);
      }
      ribbonCtx.strokeStyle = grad;
      ribbonCtx.globalAlpha = alpha;
      ribbonCtx.lineWidth = lineWidth;
      ribbonCtx.stroke();
    };

    strokeWave(8, isDark ? 0.22 : 0.16, 1.0, 0);
    strokeWave(1.4, isDark ? 0.85 : 0.72, 1.0, 0);
    if (perfTier > 0) {
      strokeWave(0.85, isDark ? 0.38 : 0.3, 0.65, 1.3);
    }
    ribbonCtx.globalAlpha = 1;
  }

  function renderBoth() {
    drawAmbient(0);
    drawRibbon();
  }

  function shouldAnimate() {
    return !document.hidden && !timeStopped;
  }

  function tick(ts) {
    rafId = null;
    if (!shouldAnimate()) return;

    const rawDeltaMs = lastTs ? (ts - lastTs) : 16.667;
    lastTs = ts;

    // Live FPS governor: step down gracefully if device struggles (<~28fps sustained)
    if (rawDeltaMs > 36 && perfTier > 0) {
      slowFrameStreak++;
      if (slowFrameStreak >= 20) {
        perfTier--;
        slowFrameStreak = 0;
        resizeCanvases(true);
      }
    } else if (rawDeltaMs < 24) {
      slowFrameStreak = Math.max(0, slowFrameStreak - 1);
    }

    const dt = Math.min(rawDeltaMs / 16.667, 2.5);
    phase += 0.008 * dt * motionSpeedScale();

    drawAmbient(dt);
    drawRibbon();

    if (shouldAnimate()) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function syncLoop() {
    if (shouldAnimate()) {
      if (!rafId) {
        lastTs = 0;
        rafId = requestAnimationFrame(tick);
      }
    } else if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  /* ---------------------------------------------------------
     6. Listeners, 1Hz Clock Timer, Scroll & Reveal
     --------------------------------------------------------- */
  window.addEventListener("resize", () => resizeCanvases(false), { passive: true });
  document.addEventListener("visibilitychange", syncLoop);

  if (motionQuery.addEventListener) {
    motionQuery.addEventListener("change", (e) => {
      reducedMotion = e.matches;
      syncMotePool(ambW, ambH);
      renderBoth();
    });
  }

  window.addEventListener("pointermove", (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.active = true;
  }, { passive: true });

  const clearPointer = () => { pointer.active = false; };
  document.documentElement.addEventListener("pointerleave", clearPointer);
  window.addEventListener("blur", clearPointer);

  const syncScroll = () => {
    topbar.classList.toggle("scrolled", window.scrollY > 24);
  };
  window.addEventListener("scroll", syncScroll, { passive: true });
  syncScroll();

  if (reducedMotion || !("IntersectionObserver" in window)) {
    document.querySelectorAll(".reveal").forEach((el) => el.classList.add("visible"));
  } else {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("visible");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.01 }
    );
    document.querySelectorAll(".reveal").forEach((el) => observer.observe(el));
  }

  applyTheme(readSavedTheme() || html.getAttribute("data-theme") || "dark", false);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => html.classList.remove("no-theme-transition"));
  });

  updateClock(true);
  setInterval(() => {
    if (!document.hidden && !timeStopped) updateClock(false);
  }, 1000);

  resizeCanvases(true);
  syncLoop();
})();
