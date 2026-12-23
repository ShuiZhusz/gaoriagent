/* 浏览器语音识别（Web Speech API），替代服务器听写。
 * 支持：Chrome / Edge（webkitSpeechRecognition）、Safari（webkitSpeechRecognition）。
 * 注意：这是浏览器提供的识别服务，部分浏览器会把音频送到厂商的在线识别服务，不是离线语音包。
 * 用法：const asr = JaASR.attach(button, { canStart, onStatus, onInterim, onResult, onError });
 * 按住开始，松手 stop()。拿到最终文字才回调 onResult(text)，页面把 text 发给 /api/speak。 */
(() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const MESSAGES = {
    "not-allowed": "没有麦克风权限，请在浏览器设置里允许使用麦克风。",
    "service-not-allowed": "浏览器禁止使用语音识别服务。",
    "audio-capture": "找不到可用的麦克风。",
    "no-speech": "没有听清，再说一次吧。",
    "language-not-supported": "浏览器不支持日语语音识别。",
    network: "浏览器的语音识别服务暂时不可用（可能需要联网）。",
    aborted: "语音识别已取消。",
  };

  function attach(button, options = {}) {
    const { canStart, onStatus, onInterim, onResult, onError, lang = "ja-JP", maxMs = 30000 } = options;
    let rec = null;
    let active = false;
    let finalText = "";
    let interimText = "";
    let errMsg = "";
    let startedAt = 0;
    let timer = null;
    let stopTimer = null;

    function cleanup() {
      if (timer) clearInterval(timer);
      timer = null;
      if (stopTimer) clearTimeout(stopTimer);
      stopTimer = null;
      active = false;
      rec = null;
      button.classList.remove("rec");
    }

    function finish() {
      if (!active) return;
      const text = (finalText + interimText).trim();
      const error = errMsg;
      cleanup();
      if (onStatus) onStatus("idle", 0);
      if (text) {
        if (onResult) onResult(text);
      } else if (onError) {
        onError(error || MESSAGES["no-speech"]);
      }
    }

    function stop() {
      if (!active) return;
      try { rec && rec.stop(); } catch { /* ignore */ }
      // 个别浏览器 stop() 后不触发 onend：兜底收尾，避免永远显示“正在听”
      if (!stopTimer) stopTimer = setTimeout(() => { if (active) finish(); }, 1600);
    }

    function start() {
      if (active) return;
      if (canStart && !canStart()) return;
      if (!SR) {
        if (onError) onError("此浏览器不支持语音识别，请用 Chrome / Edge / Safari 打开。");
        return;
      }
      active = true;
      finalText = "";
      interimText = "";
      errMsg = "";
      startedAt = Date.now();
      button.classList.add("rec");
      if (onStatus) onStatus("listening", 0);

      try {
        rec = new SR();
        rec.lang = lang;
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 1;
        rec.onresult = (ev) => {
          let f = "";
          let i = "";
          for (let k = 0; k < ev.results.length; k += 1) {
            const r = ev.results[k];
            const t = (r && r[0] && r[0].transcript) || "";
            if (r && r.isFinal) f += t;
            else i += t;
          }
          finalText = f;
          interimText = i;
          if (onInterim) onInterim((f + i).trim());
        };
        rec.onerror = (ev) => {
          const code = (ev && ev.error) || "unknown";
          errMsg = MESSAGES[code] || `语音识别出错：${code}`;
        };
        rec.onend = finish;
        rec.start();
      } catch (e) {
        errMsg = `无法启动语音识别：${e.message || e}`;
        finish();
        return;
      }

      timer = setInterval(() => {
        if (!active) return;
        const ms = Date.now() - startedAt;
        if (ms >= maxMs) { stop(); return; }
        if (onStatus) onStatus("listening", ms);
      }, 100);
    }

    button.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.preventDefault();
      try { button.setPointerCapture(e.pointerId); } catch { /* old browsers */ }
      start();
    });
    button.addEventListener("pointerup", (e) => { e.preventDefault(); stop(); });
    button.addEventListener("pointercancel", stop);
    button.addEventListener("lostpointercapture", stop);
    button.addEventListener("contextmenu", (e) => e.preventDefault());
    button.addEventListener("selectstart", (e) => e.preventDefault());
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });

    return { start, stop, isActive: () => active, supported: !!SR };
  }

  window.JaASR = { supported: !!SR, attach };
})();
