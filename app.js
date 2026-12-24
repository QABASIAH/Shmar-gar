(() => {
  "use strict";

  const countEl = document.getElementById("count");
  const statusEl = document.getElementById("status");
  const indicator = document.getElementById("mic-indicator");
  const errorEl = document.getElementById("error");
  const startBtn = document.getElementById("start");
  const stopBtn = document.getElementById("stop");
  const resetBtn = document.getElementById("reset");
  const sensitivityEl = document.getElementById("sensitivity");

  let count = 0;
  let stream = null;
  let audioContext = null;
  let analyser = null;
  let source = null;
  let rafId = 0;
  let running = false;
  let samples = null;

  let previousRms = 0;
  let noiseFloor = 0.006;
  let lastHitAt = 0;
  let peakArmed = true;
  let calibrationUntil = 0;

  const MIN_HIT_GAP = 65;

  const fa = n =>
    String(n).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]);

  const showCount = () => {
    countEl.textContent = fa(count);
  };

  function setStatus(message, active = false) {
    statusEl.textContent = message;
    indicator.classList.toggle("active", active);
  }

  function sensitivityFactor() {
    const value = Number(sensitivityEl.value);
    return 5.2 - (value - 1) * 0.42;
  }

  function stopTracks() {
    if (stream) {
      stream.getTracks().forEach(track => track.stop());
    }
    stream = null;
  }

  async function start() {
    errorEl.textContent = "";

    if (!navigator.mediaDevices?.getUserMedia) {
      errorEl.textContent =
        "مرورگر از میکروفون پشتیبانی نمی‌کند؛ سایت باید با HTTPS باز شود.";
      return;
    }

    if (running) return;

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        }
      });

      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;

      if (!AudioContextClass) {
        throw new Error("پردازش صدا پشتیبانی نمی‌شود.");
      }

      audioContext = new AudioContextClass();

      if (audioContext.state === "suspended") {
        await audioContext.resume();
      }

      analyser = audioContext.createAnalyser();

      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0;

      samples = new Float32Array(analyser.fftSize);

      source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);

      running = true;

      previousRms = 0;
      noiseFloor = 0.006;
      lastHitAt = 0;
      peakArmed = true;

      calibrationUntil = performance.now() + 700;

      startBtn.disabled = true;
      stopBtn.disabled = false;

      setStatus("میکروفون فعال است؛ در حال تنظیم صدا…", true);

      detectLoop();

    } catch (err) {
      stopTracks();

      if (audioContext) {
        try {
          await audioContext.close();
        } catch (_) {}
      }

      audioContext = null;

      const msg =
        err && err.name === "NotAllowedError"
          ? "اجازه دسترسی به میکروفون داده نشد."
          : err && err.name === "NotFoundError"
            ? "میکروفونی پیدا نشد."
            : (err && err.message) || "فعال‌سازی میکروفون ناموفق بود.";

      errorEl.textContent = msg;
      setStatus("میکروفون غیرفعال است", false);
    }
  }

  function detectLoop() {
    if (!running || !analyser) return;

    analyser.getFloatTimeDomainData(samples);

    let sum = 0;
    let peak = 0;

    for (let i = 0; i < samples.length; i++) {
      const v = samples[i];
      const a = Math.abs(v);

      sum += v * v;

      if (a > peak) {
        peak = a;
      }
    }

    const rms = Math.sqrt(sum / samples.length);
    const now = performance.now();

    // تنظیم تدریجی سطح صدای پس‌زمینه
    if (
      now > calibrationUntil &&
      rms < Math.max(noiseFloor * 2.5, 0.06)
    ) {
      noiseFloor =
        noiseFloor * 0.98 + rms * 0.02;

      noiseFloor = Math.max(
        0.0015,
        Math.min(noiseFloor, 0.06)
      );
    }

    const threshold = Math.max(
      0.009,
      noiseFloor * sensitivityFactor()
    );

    const rise = rms - previousRms;

    // تشخیص ضربه
    const hit =
      now > calibrationUntil &&
      rms > threshold &&
      rise > Math.max(0.003, threshold * 0.15) &&
      peak > threshold * 1.35 &&
      peakArmed &&
      now - lastHitAt >= MIN_HIT_GAP;

    if (hit) {
      count++;
      showCount();

      lastHitAt = now;
      peakArmed = false;

      setStatus("ضربه تشخیص داده شد", true);
    }

    // آماده‌سازی برای ضربه بعدی
    const rearmLevel = Math.max(
      noiseFloor * 1.5,
      0.008
    );

    if (
      !peakArmed &&
      rms < rearmLevel &&
      now - lastHitAt >= 45
    ) {
      peakArmed = true;
      setStatus("آماده تشخیص ضربه", true);
    }

    previousRms = rms;

    rafId = requestAnimationFrame(detectLoop);
  }

  async function stop() {
    running = false;

    if (rafId) {
      cancelAnimationFrame(rafId);
    }

    rafId = 0;

    stopTracks();

    if (audioContext) {
      try {
        await audioContext.close();
      } catch (_) {}
    }

    audioContext = null;
    analyser = null;
    source = null;
    samples = null;

    startBtn.disabled = false;
    stopBtn.disabled = true;

    setStatus("شمارش متوقف شد", false);
  }

  startBtn.addEventListener("click", start);

  stopBtn.addEventListener("click", stop);

  resetBtn.addEventListener("click", () => {
    count = 0;
    showCount();

    if (running) {
      setStatus("شمارش صفر شد؛ آماده تشخیص ضربه", true);
    } else {
      setStatus("آماده شمارش", false);
    }
  });

  window.addEventListener("pagehide", () => {
    running = false;

    if (rafId) {
      cancelAnimationFrame(rafId);
    }

    stopTracks();

    if (audioContext) {
      audioContext.close().catch(() => {});
    }
  });

  if (
    "serviceWorker" in navigator &&
    (location.protocol === "https:" ||
      location.hostname === "localhost")
  ) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  showCount();
})();
