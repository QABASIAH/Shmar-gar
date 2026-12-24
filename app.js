(() => {
  "use strict";

  const $ = id => document.getElementById(id);

  const countEl = $("count");
  const statusEl = $("status");
  const indicator = $("mic-indicator");
  const errorEl = $("error");
  const startBtn = $("start");
  const stopBtn = $("stop");
  const resetBtn = $("reset");
  const sensitivityEl = $("sensitivity");

  let count = 0;
  let stream = null;
  let audioContext = null;
  let analyser = null;
  let running = false;
  let rafId = 0;
  let samples = null;
  let previousRms = 0;
  let noiseFloor = 0.006;
  let lastHitAt = 0;
  let armed = true;

  const fa = n => String(n).replace(
    /\d/g,
    d => "۰۱۲۳۴۵۶۷۸۹"[d]
  );

  function showCount() {
    countEl.textContent = fa(count);
  }

  function setStatus(message, active) {
    statusEl.textContent = message;
    indicator.classList.toggle("active", !!active);
  }

  function sensitivityFactor() {
    return 5.2 - (Number(sensitivityEl.value) - 1) * 0.42;
  }

  async function start() {
    errorEl.textContent = "";

    if (running) return;

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("getUserMedia unavailable");
      }

      stream = await navigator.mediaDevices.getUserMedia({
        audio: true
      });

      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;

      if (!AudioContextClass) {
        throw new Error("AudioContext unavailable");
      }

      audioContext = new AudioContextClass();

      if (audioContext.state === "suspended") {
        await audioContext.resume();
      }

      analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;

      samples = new Float32Array(analyser.fftSize);

      const source =
        audioContext.createMediaStreamSource(stream);

      source.connect(analyser);

      running = true;
      previousRms = 0;
      noiseFloor = 0.006;
      lastHitAt = 0;
      armed = true;

      startBtn.disabled = true;
      stopBtn.disabled = false;

      setStatus("میکروفون فعال است", true);

      detect();

    } catch (err) {
      stopMicrophone();

      const name = err?.name || "UnknownError";
      const message = err?.message || "Unknown error";

      errorEl.textContent =
        "خطای میکروفون: " + name + " - " + message;

      startBtn.disabled = false;
      stopBtn.disabled = true;

      setStatus("میکروفون فعال نشد", false);
    }
  }

  function detect() {
    if (!running || !analyser) return;

    analyser.getFloatTimeDomainData(samples);

    let sum = 0;
    let peak = 0;

    for (let i = 0; i < samples.length; i++) {
      const value = samples[i];
      const absolute = Math.abs(value);

      sum += value * value;
      if (absolute > peak) peak = absolute;
    }

    const rms = Math.sqrt(sum / samples.length);
    const now = performance.now();

    if (rms < Math.max(noiseFloor * 2, 0.035)) {
      noiseFloor = noiseFloor * 0.985 + rms * 0.015;
      noiseFloor = Math.max(0.0015, Math.min(noiseFloor, 0.06));
    }

    const threshold = Math.max(
      0.012,
      noiseFloor * sensitivityFactor()
    );

    const rise = rms - previousRms;

    if (
      rms > threshold &&
      rise > Math.max(0.006, threshold * 0.22) &&
      peak > threshold * 1.45 &&
      armed &&
      now - lastHitAt > 190
    ) {
      count++;
      showCount();

      lastHitAt = now;
      armed = false;

      setStatus("ضربه تشخیص داده شد", true);
    }

    if (!armed && rms < Math.max(noiseFloor * 1.55, 0.009)) {
      armed = true;
      setStatus("آماده تشخیص ضربه", true);
    }

    previousRms = rms;
    rafId = requestAnimationFrame(detect);
  }

  function stopMicrophone() {
    running = false;

    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;

    if (stream) {
      stream.getTracks().forEach(track => track.stop());
      stream = null;
    }

    if (audioContext) {
      audioContext.close().catch(() => {});
      audioContext = null;
    }

    analyser = null;
    samples = null;
  }

  function stop() {
    stopMicrophone();

    startBtn.disabled = false;
    stopBtn.disabled = true;

    setStatus("شمارش متوقف شد", false);
  }

  startBtn.addEventListener("click", start);
  stopBtn.addEventListener("click", stop);

  resetBtn.addEventListener("click", () => {
    count = 0;
    showCount();
  });

  window.addEventListener("pagehide", stopMicrophone);

  showCount();
})();
