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
  const heroSection = document.querySelector(".hero");
  const canvas = document.getElementById("ambient-canvas");
  const ctx = canvas.getContext("2d");

  let soundEnabled = false;
  let timeStopped = false;
  let audioCtx = null;

  /* ---------------------------------------------------------
     1. Theme Duality (Night 00:00 · 25:00 <-> Day 12:00 · 07:00)
     --------------------------------------------------------- */
  const savedTheme = localStorage.getItem("mnf-theme");
  const initialTheme = savedTheme || "dark";
  applyTheme(initialTheme);

  function applyTheme(theme) {
    html.setAttribute("data-theme", theme);
    const isDark = theme === "dark";
    phaseLabel.textContent = isDark ? "00:00" : "12:00";
    phaseClock.textContent = isDark ? "00:00  ·  25:00" : "12:00  ·  07:00";
    localStorage.setItem("mnf-theme", theme);
  }

  themeBtn.addEventListener("click", () => {
    const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
    if (soundEnabled) {
      playHarmonic(next === "dark" ? 0 : 4);
    }
  });

  /* ---------------------------------------------------------
     2. Minimalist Lunar Timepiece & Time-Stop Toggle
     --------------------------------------------------------- */
  function updateClock() {
    if (timeStopped) return;
    const now = new Date();
    const secs = now.getSeconds() + now.getMilliseconds() / 1000;
    const mins = now.getMinutes() + secs / 60;
    const hrs = (now.getHours() % 12) + mins / 60;

    handHour.setAttribute("transform", `rotate(${hrs * 30} 110 110)`);
    handMinute.setAttribute("transform", `rotate(${mins * 6} 110 110)`);
    handSecond.setAttribute("transform", `rotate(${secs * 6} 110 110)`);
  }

  timepiece.addEventListener("click", () => {
    timeStopped = !timeStopped;
    body.classList.toggle("time-stopped", timeStopped);
    timepiece.classList.toggle("frozen", timeStopped);
    timepiece.setAttribute("aria-pressed", String(timeStopped));
    if (timeStopped) {
      handHour.setAttribute("transform", "rotate(0 110 110)");
      handMinute.setAttribute("transform", "rotate(0 110 110)");
      handSecond.setAttribute("transform", "rotate(0 110 110)");
    } else {
      updateClock();
    }
  });

  /* ---------------------------------------------------------
     3. Interactive Unboxed Piano Keys & Soft Web Audio Harmonics
     --------------------------------------------------------- */
  // Night: D natural minor / nocturne; Day: F major 9 / sunlit voicings
  const NIGHT_FREQS = [293.66, 329.63, 349.23, 392.0, 440.0, 466.16, 523.25, 311.13, 369.99, 415.3, 493.88];
  const DAY_FREQS   = [349.23, 392.0, 440.0, 493.88, 523.25, 587.33, 659.25, 369.99, 415.3, 466.16, 554.37];

  function playHarmonic(idx) {
    try {
      if (!audioCtx) {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtor) return;
        audioCtx = new AudioCtor();
      }
      if (audioCtx.state === "suspended") audioCtx.resume();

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
      gain.gain.exponentialRampToValueAtTime(0.085, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.5);

      overGain.gain.setValueAtTime(0.0001, now);
      overGain.gain.exponentialRampToValueAtTime(0.02, now + 0.015);
      overGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);

      osc.connect(gain);
      overtone.connect(overGain);
      overGain.connect(gain);
      gain.connect(audioCtx.destination);

      osc.start(now);
      overtone.start(now);
      osc.stop(now + 1.55);
      overtone.stop(now + 0.75);
    } catch {
      // Audio playback blocked or unavailable
    }
  }

  soundBtn.addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    soundBtn.setAttribute("aria-pressed", String(soundEnabled));
    if (soundEnabled) playHarmonic(4);
  });

  const keys = document.querySelectorAll(".pkey");
  keys.forEach((key) => {
    const idx = Number(key.dataset.note || 0);
    const trigger = () => {
      key.classList.add("active");
      setTimeout(() => key.classList.remove("active"), 360);
      spawnSparkFromElement(key);
      if (soundEnabled) playHarmonic(idx);
    };
    key.addEventListener("click", trigger);
    key.addEventListener("mouseenter", () => {
      if (soundEnabled) playHarmonic(idx);
      spawnSparkFromElement(key);
    });
  });

  /* ---------------------------------------------------------
     4. Ambient Canvas: Cursor-Reactive Silk Ribbon & Drifting Stars
     --------------------------------------------------------- */
  let width = 0;
  let height = 0;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let phase = 0;
  const pointer = { x: -999, y: -999, active: false };

  const motes = [];
  const sparks = [];

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (motes.length === 0) {
      const count = width < 768 ? 18 : 34;
      for (let i = 0; i < count; i++) {
        motes.push({
          x: Math.random() * width,
          y: Math.random() * height,
          r: 0.7 + Math.random() * 1.4,
          vx: (Math.random() - 0.5) * 0.14,
          vy: -0.05 - Math.random() * 0.12,
          alpha: 0.16 + Math.random() * 0.42,
          hue: i % 5
        });
      }
    }
  }

  function spawnSparkFromElement(el) {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height * 0.35;
    for (let i = 0; i < 4; i++) {
      sparks.push({
        x: cx + (Math.random() - 0.5) * 10,
        y: cy,
        vx: (Math.random() - 0.5) * 0.9,
        vy: -0.6 - Math.random() * 1.1,
        life: 1,
        r: 1.4 + Math.random() * 1.6
      });
    }
  }

  window.addEventListener("resize", resize);
  window.addEventListener("pointermove", (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.active = true;
  }, { passive: true });
  window.addEventListener("pointerleave", () => {
    pointer.active = false;
  });

  function drawFrame() {
    const isDark = html.getAttribute("data-theme") === "dark";
    ctx.clearRect(0, 0, width, height);

    if (!timeStopped) {
      phase += 0.0085;
      updateClock();
    }

    const palette = isDark
      ? ["#38bdf8", "#cbd5e1", "#818cf8", "#34d399", "#f472b6"]
      : ["#0284c7", "#64748b", "#0369a1", "#059669", "#db2777"];

    // 1. Soft drifting ambient motes
    for (const m of motes) {
      if (!timeStopped) {
        m.x += m.vx;
        m.y += m.vy;
        if (m.y < -12) { m.y = height + 12; m.x = Math.random() * width; }
        if (m.x < -12) m.x = width + 12;
        if (m.x > width + 12) m.x = -12;
      }
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fillStyle = palette[m.hue];
      ctx.globalAlpha = isDark ? m.alpha * 0.65 : m.alpha * 0.36;
      ctx.fill();
    }

    // 2. Full-bleed silky horizon ribbon anchored cleanly below the hero on any viewport size
    const heroRect = heroSection ? heroSection.getBoundingClientRect() : null;
    const baseY = heroRect ? heroRect.bottom - 26 : Math.min(height * 0.78, 660);
    if (baseY > -80 && baseY < height + 120) {
      const grad = ctx.createLinearGradient(0, baseY, width, baseY);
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

      const drawRibbon = (lineWidth, alpha, ampScale, phaseShift) => {
        ctx.beginPath();
        const step = 20;
        for (let x = 0; x <= width + step; x += step) {
          let pull = 0;
          if (pointer.active) {
            const dx = x - pointer.x;
            const dy = baseY - pointer.y;
            const dist = Math.hypot(dx, dy);
            if (dist < 220) {
              pull = (1 - dist / 220) * (pointer.y - baseY) * 0.22;
            }
          }
          const y =
            baseY +
            Math.sin(x * 0.0042 + phase + phaseShift) * 14 * ampScale +
            Math.cos(x * 0.0085 - phase * 0.7) * 6 * ampScale +
            pull;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = grad;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      };

      drawRibbon(8, isDark ? 0.22 : 0.16, 1.0, 0);
      drawRibbon(1.4, isDark ? 0.85 : 0.72, 1.0, 0);
      drawRibbon(0.85, isDark ? 0.38 : 0.3, 0.65, 1.3);
    }

    // 3. Key press sparks
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      if (!timeStopped) {
        s.x += s.vx;
        s.y += s.vy;
        s.life -= 0.022;
      }
      if (s.life <= 0) {
        sparks.splice(i, 1);
        continue;
      }
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r * s.life, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? "#f9a8d4" : "#db2777";
      ctx.globalAlpha = s.life * 0.75;
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    requestAnimationFrame(drawFrame);
  }

  /* ---------------------------------------------------------
     5. Topbar scroll state & gentle scroll reveal
     --------------------------------------------------------- */
  window.addEventListener("scroll", () => {
    topbar.classList.toggle("scrolled", window.scrollY > 24);
  }, { passive: true });

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("visible");
          observer.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.14 }
  );
  document.querySelectorAll(".reveal").forEach((el) => observer.observe(el));

  resize();
  updateClock();
  requestAnimationFrame(drawFrame);
})();
