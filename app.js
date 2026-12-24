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
  let source = null;
  let processor = null;
  let running = false;

  let noiseFloor = 0.003;
  let armed = true;
  let lastHitAt = 0;

  const MIN_GAP = 30;

  const fa = n =>
    String(n).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]);

  function showCount() {
    countEl.textContent = fa(count);
  }

  function setStatus(message, active = false) {
    statusEl.textContent = message;
    indicator.classList.toggle("active", active);
  }

  function getThreshold() {
    const value = Number(sensitivityEl.value);

    const factor = 7 - (value - 1) * 0.61;

    return Math.max(0.009, noiseFloor * factor);
  }

  async function start() {
    if (running) return;

    errorEl.textContent = "";

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1
        }
      });

      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;

      audioContext = new AudioContextClass({
        latencyHint: "interactive"
      });

      if (audioContext.state === "suspended") {
        await audioContext.resume();
      }

      source = audioContext.createMediaStreamSource(stream);

      processor = audioContext.createScriptProcessor(
        512,
        1,
        1
      );

      noiseFloor = 0.003;
      armed = true;
      lastHitAt = 0;

      processor.onaudioprocess = function(event) {
        if (!running) return;

        const input = event.inputBuffer.getChannelData(0);

        let peak = 0;
        let sum = 0;

        for (let i = 0; i < input.length; i++) {
          const value = Math.abs(input[i]);

          if (value > peak) peak = value;

          sum += input[i] * input[i];
        }

        const rms = Math.sqrt(sum / input.length);
        const now = performance.now();

        const threshold = getThreshold();
        const releaseLevel = threshold * 0.55;

        // تنظیم خودکار صدای محیط
        if (peak < threshold * 0.8) {
          noiseFloor =
            noiseFloor * 0.97 + rms * 0.03;

          noiseFloor = Math.max(
            0.0008,
            Math.min(noiseFloor, 0.08)
          );
        }

        // آماده شدن برای ضربه بعدی
        if (peak < releaseLevel) {
          armed = true;
        }

        // تشخیص ضربه
        if (
          armed &&
          peak > threshold &&
          rms > Math.max(0.0015, noiseFloor * 0.8) &&
          now - lastHitAt >= MIN_GAP
        ) {
          count++;
          showCount();

          lastHitAt = now;
          armed = false;

          setStatus("ضربه تشخیص داده شد", true);
        }

        // خروجی بی‌صدا برای حفظ پردازش صوت
        const output = event.outputBuffer.getChannelData(0);
        output.fill(0);
      };

      source.connect(processor);
      processor.connect(audioContext.destination);

      running = true;

      startBtn.disabled = true;
      stopBtn.disabled = false;

      setStatus("میکروفون فعال است؛ آماده شمارش", true);

    } catch (err) {
      await stop();

      errorEl.textContent =
        "خطای میکروفون: " +
        (err.message || err.name || "خطای نامشخص");

      setStatus("میکروفون غیرفعال است", false);
    }
  }

  async function stop() {
    running = false;

    if (processor) {
      processor.onaudioprocess = null;

      try {
        processor.disconnect();
      } catch (_) {}

      processor = null;
    }

    if (source) {
      try {
        source.disconnect();
      } catch (_) {}

      source = null;
    }

    if (stream) {
      stream.getTracks().forEach(track => track.stop());
      stream = null;
    }

    if (audioContext) {
      try {
        await audioContext.close();
      } catch (_) {}

      audioContext = null;
    }

    startBtn.disabled = false;
    stopBtn.disabled = true;

    setStatus("شمارش متوقف شد", false);
  }

  startBtn.addEventListener("click", start);

  stopBtn.addEventListener("click", stop);

  resetBtn.addEventListener("click", () => {
    count = 0;
    showCount();

    setStatus(
      running ? "شمارش صفر شد؛ آماده تشخیص ضربه" : "آماده شمارش",
      running
    );
  });

  window.addEventListener("pagehide", () => {
    running = false;

    if (stream) {
      stream.getTracks().forEach(track => track.stop());
    }

    if (audioContext) {
      audioContext.close().catch(() => {});
    }
  });

  showCount();
})();
