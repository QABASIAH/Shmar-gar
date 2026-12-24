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
  let workletNode = null;
  let running = false;
  let workletURL = null;

  const fa = n =>
    String(n).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]);

  function showCount() {
    countEl.textContent = fa(count);
  }

  function setStatus(message, active = false) {
    statusEl.textContent = message;
    indicator.classList.toggle("active", active);
  }

  function sensitivity() {
    return Math.max(
      1,
      Math.min(10, Number(sensitivityEl.value || 5))
    );
  }

  // پردازشگر مستقل صوت
  const workletCode = `
    class RQImpactProcessor extends AudioWorkletProcessor {

      constructor() {
        super();

        this.noise = 0.001;
        this.armed = true;
        this.samples = 0;
        this.lastHit = -100000;
        this.sensitivity = 5;

        this.port.onmessage = event => {
          if (event.data.type === "sensitivity") {
            this.sensitivity = event.data.value;
          }
        };
      }

      process(inputs, outputs) {

        const input = inputs[0];
        const output = outputs[0];

        if (output && output[0]) {
          output[0].fill(0);
        }

        if (!input || !input[0]) return true;

        const data = input[0];

        let peak = 0;
        let sum = 0;

        for (let i = 0; i < data.length; i++) {
          const value = Math.abs(data[i]);

          if (value > peak) peak = value;

          sum += data[i] * data[i];
        }

        const rms = Math.sqrt(sum / data.length);

        const s = this.sensitivity;

        const multiplier = 8.0 - s * 0.55;
        const minimum = 0.020 - s * 0.0015;

        const threshold = Math.max(
          minimum,
          this.noise * multiplier
        );

        const release = threshold * 0.60;

        const refractory = sampleRate * 0.035;

        // تنظیم تدریجی صدای محیط
        if (peak < threshold * 0.75) {
          this.noise =
            this.noise * 0.995 + rms * 0.005;

          this.noise = Math.max(
            0.0003,
            Math.min(this.noise, 0.08)
          );
        }

        // آماده‌سازی برای ضربه بعدی
        if (
          peak < release &&
          this.samples - this.lastHit >= refractory
        ) {
          this.armed = true;
        }

        // تشخیص ضربه کوتاه
        const impulse =
          peak > threshold &&
          peak > Math.max(0.0001, rms * 1.7);

        if (
          this.armed &&
          impulse &&
          this.samples - this.lastHit >= refractory
        ) {
          this.port.postMessage({
            type: "hit"
          });

          this.lastHit = this.samples;
          this.armed = false;
        }

        this.samples += data.length;

        return true;
      }
    }

    registerProcessor(
      "rq-impact-processor",
      RQImpactProcessor
    );
  `;

  async function start() {
    if (running) return;

    errorEl.textContent = "";

    startBtn.disabled = true;

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("دسترسی به میکروفون وجود ندارد");
      }

      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;

      if (!AudioContextClass) {
        throw new Error("پردازش صوت پشتیبانی نمی‌شود");
      }

      if (!window.AudioWorkletNode) {
        throw new Error(
          "نسخه WebView از AudioWorklet پشتیبانی نمی‌کند"
        );
      }

      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1
        }
      });

      audioContext = new AudioContextClass({
        latencyHint: "interactive"
      });

      await audioContext.resume();

      const blob = new Blob(
        [workletCode],
        { type: "application/javascript" }
      );

      workletURL = URL.createObjectURL(blob);

      await audioContext.audioWorklet.addModule(workletURL);

      source = audioContext.createMediaStreamSource(stream);

      workletNode = new AudioWorkletNode(
        audioContext,
        "rq-impact-processor",
        {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [1],
          channelCount: 1
        }
      );

      workletNode.port.onmessage = event => {
        if (!running) return;

        if (event.data.type === "hit") {
          count++;
          showCount();
        }
      };

      workletNode.port.postMessage({
        type: "sensitivity",
        value: sensitivity()
      });

      source.connect(workletNode);
      workletNode.connect(audioContext.destination);

      running = true;

      stopBtn.disabled = false;

      setStatus("میکروفون فعال است؛ آماده شمارش", true);

    } catch (error) {
      await stop();

      errorEl.textContent =
        "خطای پردازش صوت: " +
        (error.message || error.name);

      setStatus("میکروفون غیرفعال است", false);
    }
  }

  async function stop() {
    running = false;

    if (workletNode) {
      try {
        workletNode.port.onmessage = null;
        workletNode.disconnect();
      } catch (_) {}

      workletNode = null;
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

    if (workletURL) {
      URL.revokeObjectURL(workletURL);
      workletURL = null;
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

  sensitivityEl.addEventListener("input", () => {
    if (workletNode) {
      workletNode.port.postMessage({
        type: "sensitivity",
        value: sensitivity()
      });
    }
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
