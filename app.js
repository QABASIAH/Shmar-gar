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

  const fa = n => String(n).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]);

  const showCount = () => {
    countEl.textContent = fa(count);
  };

  function setStatus(message, active = false) {
    statusEl.textContent = message;
    indicator.classList.toggle("active", active);
  }

  function sensitivityFactor() {
    return 5.2 - (Number(sensitivityEl.value) - 1) * 0.42;
  }

  function stopTracks() {
    if (stream) {
      stream.getTracks().forEach(track => track.stop());
    }
    stream = null;
  }

  async function start() {
    errorEl.textContent = "";

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      errorEl.textContent = "دسترسی میکروفون در این محیط پشتیبانی نمی‌شود.";
      return;
    }

    if (running) return;

    try {
      // درخواست ساده میکروفون برای سازگاری بیشتر با Android WebView
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false
      });

      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;

      if (!AudioContextClass) {
        throw new Error("AudioContext پشتیبانی نمی‌شود");
      }

      audioContext = new AudioContextClass();

      if (audioContext.state === "suspended") {
        await audioContext.resume();
      }

      analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;

      samples = new Float32Array(analyser.fftSize);

      source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);

      running = true;
      previousRms = 0;
      noiseFloor = 0.006;
      lastHitAt = 0;
      peakArmed = true;
      calibrationUntil = performance.now() + 900;

      startBtn.disabled = true;
      stopBtn.disabled = false;

      setStatus("میکروفون فعال است؛ در حال تنظیم صدای محیط…", true);

      detectLoop();

    } catch (err) {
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
      running = false;

      const name = err && err.name ? err.name : "UnknownError";
      const message = err && err.message ? err.message : "خطای نامشخص";

      errorEl.textContent = "خطای میکروفون: " + name + " - " + message;

      startBtn.disabled = false;
      stopBtn.disabled = true;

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

    if (
      now > calibrationUntil &&
      rms < Math.max(noiseFloor * 2.2, 0.035)
    ) {
      noiseFloor = noiseFloor * 0.985 + rms * 0.015;
      noiseFloor = Math.max(0.0015, Math.min(noiseFloor, 0.06));
    }

    const threshold = Math.max(
      0.012,
      noiseFloor * sensitivityFactor()
    );

    const rise = rms - previousRms;

    const hit =
      now > calibrationUntil &&
      rms > threshold &&
      rise > Math.max(0.006, threshold * 0.22) &&
      peak > threshold * 1.45 &&
      peakArmed &&
      (now - lastHitAt) > 190;

    if (hit) {
      count++;
      showCount();

      lastHitAt = now;
      peakArmed = false;

      setStatus("ضربه تشخیص داده شد", true);
    }

    if (
      !peakArmed &&
      rms < Math.max(noiseFloor * 1.55, 0.009)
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
    (location.protocol === "https:" || location.hostname === "localhost")
  ) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  showCount();
})();
