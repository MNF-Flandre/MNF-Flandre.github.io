(() => {
  const html = document.documentElement;
  const body = document.body;
  const themeBtn = document.getElementById("theme-toggle");
  const phaseLabel = document.getElementById("phase-label");
  const phaseClock = document.getElementById("phase-clock");
  const soundBtn = document.getElementById("sound-toggle");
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
  let soundEnabled = false;
  let timeStopped = false;
  let audioCtx = null;
  let masterCompressor = null;

  /* ---------------------------------------------------------
     1. Safe Theme Duality (00:00 · 25:00 <-> 12:00 · 07:00)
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
    if (shouldRender && ambW > 0) renderBoth();
  }

  themeBtn.addEventListener("click", () => {
    const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next, true);
    if (soundEnabled) {
      playHarmonic(next === "dark" ? 0 : 4);
    }
  });

  /* ---------------------------------------------------------
     2. Minimalist Lunar Timepiece (CSS transform, 1Hz updates)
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
    syncLoop();
    renderBoth();
  });

  /* ---------------------------------------------------------
     3. Interactive Unboxed Piano Keys & Soft Web Audio Harmonics
     --------------------------------------------------------- */
  const NIGHT_FREQS = [293.66, 329.63, 349.23, 392.0, 440.0, 466.16, 523.25, 311.13, 369.99, 415.3, 493.88];
  const DAY_FREQS   = [349.23, 392.0, 440.0, 493.88, 523.25, 587.33, 659.25, 369.99, 415.3, 466.16, 554.37];
  const keyCooldowns = new Map();
  const keyTimers = new WeakMap();

  function playHarmonic(idx) {
    const nowMs = performance.now();
    if (nowMs - (keyCooldowns.get(idx) || 0) < 65) return;
    keyCooldowns.set(idx, nowMs);

    try {
      if (!audioCtx) {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtor) return;
        audioCtx = new AudioCtor();
        masterCompressor = audioCtx.createDynamicsCompressor();
        masterCompressor.connect(audioCtx.destination);
      }
      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }

      const isDark = html.getAttribute("data-theme") === "dark";
      const table = isDark ? NIGHT_FREQS : DAY_FREQS;
      const freq = table[idx % table.length];
      const now = audioCtx.currentTime;

      const osc = audioCtx.createOscillator();
      const overtone = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      const overGain = audioCtx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      overtone.type = "triangle";
      overtone.frequency.setValueAtTime(freq * 2, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);

      overGain.gain.setValueAtTime(0.0001, now);
      overGain.gain.exponentialRampToValueAtTime(0.018, now + 0.015);
      overGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);

      osc.connect(gain);
      overtone.connect(overGain);
      overGain.connect(gain);
      gain.connect(masterCompressor);

      osc.onended = () => {
        osc.disconnect();
        overtone.disconnect();
        overGain.disconnect();
        gain.disconnect();
      };

      osc.start(now);
      overtone.start(now);
      osc.stop(now + 1.5);
      overtone.stop(now + 0.7);
    } catch {}
  }

  soundBtn.addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    soundBtn.setAttribute("aria-pressed", String(soundEnabled));
    if (soundEnabled) playHarmonic(4);
  });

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
      if (!reducedMotion && !timeStopped) spawnSparkFromElement(key);
      if (soundEnabled) playHarmonic(idx);
    });

    key.addEventListener("pointerenter", (e) => {
      if (e.pointerType !== "mouse") return;
      if (!reducedMotion && !timeStopped) spawnSparkFromElement(key);
      if (soundEnabled) playHarmonic(idx);
    });
  });

  /* ---------------------------------------------------------
     4. Canvases: Ambient Motes (fixed) & Silk Ribbon (hero flow)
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

  function initMotes(w, h) {
    const count = w < 768 ? 16 : 30;
    motes.length = 0;
    for (let i = 0; i < count; i++) {
      motes.push({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 0.75 + Math.random() * 1.35,
        vx: (Math.random() - 0.5) * 0.14,
        vy: -0.05 - Math.random() * 0.12,
        alpha: 0.18 + Math.random() * 0.38,
        hue: i % 5
      });
    }
  }

  function resizeCanvases() {
    const nextW = document.documentElement.clientWidth;
    const nextH = window.innerHeight;
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);

    if (nextW === ambW && nextH === ambH && nextDpr === dpr) return;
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

    if (motes.length === 0) {
      initMotes(ambW, ambH);
    } else {
      for (const m of motes) {
        if (m.x > ambW) m.x = m.x % ambW;
        if (m.y > ambH) m.y = m.y % ambH;
      }
    }

    renderBoth();
  }

  function spawnSparkFromElement(el) {
    if (sparks.length > 40) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height * 0.35;
    for (let i = 0; i < 4; i++) {
      sparks.push({
        x: cx + (Math.random() - 0.5) * 10,
        y: cy,
        vx: (Math.random() - 0.5) * 0.9,
        vy: -0.6 - Math.random() * 1.0,
        life: 1,
        r: 1.4 + Math.random() * 1.5
      });
    }
    syncLoop();
  }

  function drawAmbient(dt) {
    const isDark = html.getAttribute("data-theme") === "dark";
    ambientCtx.clearRect(0, 0, ambW, ambH);

    const palette = isDark
      ? ["#38bdf8", "#cbd5e1", "#818cf8", "#34d399", "#f472b6"]
      : ["#0284c7", "#64748b", "#0369a1", "#059669", "#db2777"];

    for (const m of motes) {
      if (!timeStopped && !reducedMotion && dt > 0) {
        m.x += m.vx * dt;
        m.y += m.vy * dt;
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
    if (pointer.active && !reducedMotion) {
      const rTop = ribbonCanvas.offsetTop - window.scrollY;
      const relY = pointer.y - rTop;
      if (relY > -140 && relY < ribH + 140) {
        localPointerY = relY;
      }
    }

    const strokeWave = (lineWidth, alpha, ampScale, phaseShift) => {
      ribbonCtx.beginPath();
      const step = 20;
      for (let x = 0; x <= ribW + step; x += step) {
        let pull = 0;
        if (localPointerY !== null) {
          const dist = Math.hypot(x - pointer.x, midY - localPointerY);
          if (dist < 220) {
            pull = (1 - dist / 220) * (localPointerY - midY) * 0.22;
          }
        }
        const y =
          midY +
          Math.sin(x * 0.0042 + phase + phaseShift) * 13 * ampScale +
          Math.cos(x * 0.0085 - phase * 0.7) * 5.5 * ampScale +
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
    strokeWave(0.85, isDark ? 0.38 : 0.3, 0.65, 1.3);
    ribbonCtx.globalAlpha = 1;
  }

  function renderBoth() {
    drawAmbient(0);
    drawRibbon();
  }

  function shouldAnimate() {
    if (document.hidden) return false;
    if (timeStopped) return false;
    if (reducedMotion) return sparks.length > 0;
    return true;
  }

  function tick(ts) {
    rafId = null;
    if (!shouldAnimate()) return;

    const dt = lastTs ? Math.min((ts - lastTs) / 16.667, 2.5) : 1;
    lastTs = ts;

    if (!reducedMotion) {
      phase += 0.0085 * dt;
    }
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
     5. Listeners, 1Hz Clock Timer, Scroll & Progressive Reveal
     --------------------------------------------------------- */
  window.addEventListener("resize", resizeCanvases, { passive: true });
  document.addEventListener("visibilitychange", syncLoop);

  if (motionQuery.addEventListener) {
    motionQuery.addEventListener("change", (e) => {
      reducedMotion = e.matches;
      syncLoop();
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

  // Initialize theme, clock, canvases & animation loop after all state is declared
  applyTheme(readSavedTheme() || html.getAttribute("data-theme") || "dark", false);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => html.classList.remove("no-theme-transition"));
  });

  // Clean 1Hz clock updates (never thrashes layout at 144fps)
  updateClock(true);
  setInterval(() => {
    if (!document.hidden && !timeStopped) updateClock(false);
  }, 1000);

  resizeCanvases();
  syncLoop();
})();
