/* 浏览器本地日语语音合成（Web Speech API），替代服务器 TTS。
 * 对外：JaTTS.extractJa / createStreamer / enqueue / stop / replay / unlock / isBusy / available
 * 只读【日语】段；按句入队，speechSynthesis 的 utterance.onend 天然保证顺序。 */
(() => {
  const synth = (typeof window !== "undefined" && window.speechSynthesis) || null;
  const canUse = !!synth && typeof window.SpeechSynthesisUtterance === "function";
  let voice = null;
  let queue = [];
  let speaking = false;
  let gen = 0;
  let unlocked = false;
  let replayTimer = null;

  function pickVoice() {
    if (!canUse || typeof synth.getVoices !== "function") return null;
    let vs = [];
    try { vs = synth.getVoices() || []; } catch { return null; }
    return vs.find((v) => /^ja[-_]JP$/i.test(v.lang || "")) || vs.find((v) => /^ja/i.test(v.lang || "")) || null;
  }
  function refreshVoice() { voice = pickVoice(); }
  if (canUse) {
    refreshVoice();
    try { synth.addEventListener("voiceschanged", refreshVoice); }
    catch { try { synth.onvoiceschanged = refreshVoice; } catch { /* ignore */ } }
  }

  function next(g) {
    if (g !== gen) return;
    if (!queue.length) { speaking = false; return; }
    speaking = true;
    const text = queue.shift();
    let u;
    try { u = new SpeechSynthesisUtterance(text); } catch { speaking = false; return; }
    u.lang = "ja-JP";
    try { const v = voice || pickVoice(); if (v) u.voice = v; } catch { /* ignore */ }
    u.rate = 0.95;
    u.onend = () => { if (g !== gen) return; setTimeout(() => { if (g === gen) next(g); }, 30); };
    u.onerror = () => { if (g !== gen) return; setTimeout(() => { if (g === gen) next(g); }, 30); };
    try {
      if (synth.paused) synth.resume();
      synth.speak(u);
    } catch { speaking = false; }
  }

  function enqueue(text) {
    const t = String(text || "").trim();
    if (!canUse || !t) return;
    if (!speaking) {
      gen += 1;
      speaking = true;
      queue.push(t);
      next(gen);
    } else {
      queue.push(t);
    }
  }

  function stop() {
    if (replayTimer) { clearTimeout(replayTimer); replayTimer = null; }
    queue = [];
    speaking = false;
    gen += 1;
    if (!canUse) return;
    try { synth.cancel(); } catch { /* ignore */ }
  }

  function replay(text) {
    stop();
    // 部分浏览器 cancel 之后马上 speak 会吞第一句，稍等一拍；定时器必须在 stop() 里清掉
    replayTimer = setTimeout(() => { replayTimer = null; enqueue(text); }, 60);
  }

  // 第一次点击/摸屏幕时播一个静音空句，尽量给 iOS Safari 解锁语音合成
  function unlock() {
    if (!canUse || unlocked) return;
    unlocked = true;
    try {
      if (synth.paused) synth.resume();
      const u = new SpeechSynthesisUtterance("");
      u.volume = 0;
      u.lang = "ja-JP";
      synth.speak(u);
    } catch { /* ignore */ }
  }
  if (canUse) {
    document.addEventListener("pointerdown", unlock, { capture: true, once: true });
    document.addEventListener("click", unlock, { capture: true, once: true });
  }

  function extractJa(raw) {
    const m = String(raw || "").match(/【日语】([\s\S]*?)(?=【|$)/);
    return m ? m[1].trim() : "";
  }

  // 流式增量：把【日语】段里已经到齐的句子逐句入队，剩下的等下一次 delta 或 end()
  function createStreamer() {
    let sentChars = 0;
    return {
      push(raw) {
        const text = extractJa(raw);
        if (!text) return;
        const tail = text.slice(sentChars);
        let last = -1;
        for (let i = 0; i < tail.length; i += 1) if ("。！？!?\n".includes(tail[i])) last = i;
        if (last < 0) return;
        const chunk = tail.slice(0, last + 1);
        sentChars += last + 1;
        chunk.split(/(?<=[。！？!?\n])/).forEach((s) => {
          const t = s.trim();
          if (t.replace(/[\s。！？!?\n]/g, "").length >= 1) enqueue(t);
        });
      },
      end(raw) {
        const text = extractJa(raw);
        if (!text) return;
        const rest = text.slice(sentChars).trim();
        if (rest) enqueue(rest);
        sentChars = text.length;
      },
    };
  }

  window.JaTTS = {
    available: canUse,
    extractJa,
    createStreamer,
    enqueue,
    stop,
    replay,
    unlock,
    isBusy() { return speaking || queue.length > 0 || replayTimer !== null; },
    get voice() { return voice; },
  };
})();
