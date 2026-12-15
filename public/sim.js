/* 虚拟仿真项目库：场景卡片 → 任务简报 → 语音对话 → 复盘 */
(() => {
  const $ = (s) => document.querySelector(s);
  const chat = $("#chat");
  const cards = $("#cards");
  const session = $("#session");
  const library = $("#library");
  const modal = $("#modal");

  const state = { sc: null, mode: "", busy: false, recording: false, ctx: null, stream: null, proc: null, chunks: [], started: 0, timer: null, history: [] };

  const STUDENT_ID = (() => {
    try { return localStorage.getItem("gaori-sid") || "s-anon"; } catch { return "s-anon"; }
  })();

  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const scroll = () => { chat.scrollTop = chat.scrollHeight; window.scrollTo(0, document.body.scrollHeight); };

  /* ---------- 场景库 ---------- */
  let list = [];
  fetch("/api/sim/scenarios")
    .then((r) => r.json())
    .then((d) => {
      list = d.scenarios || [];
      cards.innerHTML = list.map((s) => `
        <div class="sc" data-id="${s.id}">
          <img src="${s.cover}" alt="${esc(s.name)}" />
          <div class="sc-body">
            <div class="sc-name">${esc(s.name)}<span class="lv">${esc(s.level)}</span></div>
            <div class="sc-sub">${esc(s.subtitle)}</div>
            <div class="sc-goal">目标：${esc(s.goal)}</div>
          </div>
        </div>`).join("");
      cards.querySelectorAll(".sc").forEach((el) => {
        el.addEventListener("click", () => {
          state.sc = list.find((s) => s.id === el.dataset.id);
          openBrief(state.sc);
        });
      });
    })
    .catch(() => { cards.innerHTML = '<p style="color:#8ea0c0">场景加载失败，请刷新重试。</p>'; });

  function openBrief(sc) {
    $("#bName").textContent = sc.name;
    $("#bRole").textContent = `你扮演：${sc.userRole}　｜　我扮演：${sc.role}`;
    $("#bGoal").textContent = sc.goal;
    $("#bStages").textContent = sc.stages.map((s, i) => `${i + 1}.${s}`).join("　");
    $("#bDims").textContent = sc.scoreDims.join("　");
    modal.hidden = false;
  }
  $("#bCancel").addEventListener("click", () => (modal.hidden = true));
  $("#bStart").addEventListener("click", () => {
    modal.hidden = true;
    startSession();
  });

  /* ---------- 会话 ---------- */
  function startSession() {
    const sc = state.sc;
    library.hidden = true;
    session.hidden = false;
    chat.innerHTML = "";
    state.history = [];
    $("#scName").textContent = sc.name;
    renderDots(0, sc.stages.length);
    scroll();
    send({ text: `（开始任务：${sc.name}）` });
  }

  $("#quitBtn").addEventListener("click", () => {
    if (state.recording) stopRec();
    session.hidden = true;
    library.hidden = false;
    chat.innerHTML = "";
  });
  $("#endBtn").addEventListener("click", () => {
    if (state.busy) return;
    send({ text: "结束" });
  });

  function renderDots(n, total) {
    $("#dots").innerHTML = Array.from({ length: total }, (_, i) => `<span class="dot${i < n ? " on" : ""}"></span>`).join("");
  }

  /* ---------- 录音 ---------- */
  function wavFromFloat(f32, sampleRate) {
    const target = 16000;
    let data = f32;
    if (sampleRate !== target) {
      const ratio = sampleRate / target;
      const outLen = Math.floor(f32.length / ratio);
      const out = new Float32Array(outLen);
      for (let i = 0; i < outLen; i += 1) {
        const start = Math.floor(i * ratio);
        const end = Math.min(f32.length, Math.floor((i + 1) * ratio));
        let sum = 0;
        for (let j = start; j < end; j += 1) sum += f32[j];
        out[i] = sum / Math.max(1, end - start);
      }
      data = out;
    }
    const buf = new ArrayBuffer(44 + data.length * 2);
    const v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i += 1) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, "RIFF"); v.setUint32(4, 36 + data.length * 2, true); w(8, "WAVE");
    w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, "data"); v.setUint32(40, data.length * 2, true);
    for (let i = 0; i < data.length; i += 1) {
      const s = Math.max(-1, Math.min(1, data[i]));
      v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return buf;
  }
  function toBase64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = "";
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    return btoa(bin);
  }

  let pressSeq = 0;
  let holding = false;

  function releaseStream(stream) {
    try { stream && stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
  }

  async function startRec() {
    if (state.busy || state.recording) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $("#tip").textContent = "麦克风需要 HTTPS 打开本页（当前是 http）。";
      return;
    }
    const seq = ++pressSeq;
    holding = true;

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      holding = false;
      $("#tip").textContent = "拿不到麦克风权限：" + (e.message || e);
      return;
    }
    if (seq !== pressSeq || !holding) { releaseStream(stream); return; }

    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") { try { await ctx.resume(); } catch { /* ignore */ } }
    if (seq !== pressSeq || !holding) { releaseStream(stream); try { await ctx.close(); } catch { /* ignore */ } return; }

    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    state.stream = stream;
    state.ctx = ctx;
    state.proc = proc;
    state.chunks = [];
    state.started = Date.now();
    state.recording = true;
    $("#mic").classList.add("rec");
    proc.onaudioprocess = (e) => { if (state.recording) state.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
    src.connect(proc);
    proc.connect(ctx.destination);

    state.timer = setInterval(() => {
      const s = (Date.now() - state.started) / 1000;
      $("#tip").textContent = `录音中 ${s.toFixed(1)}s`;
      if (s > 30) stopRec();
    }, 100);
  }

  async function stopRec() {
    holding = false;
    pressSeq += 1;
    if (!state.recording) return;
    state.recording = false;
    clearInterval(state.timer);
    $("#mic").classList.remove("rec");

    const sr = state.ctx ? state.ctx.sampleRate : 16000;
    try { state.proc && state.proc.disconnect(); } catch { /* ignore */ }
    releaseStream(state.stream);
    try { state.ctx && (await state.ctx.close()); } catch { /* ignore */ }

    const total = state.chunks.reduce((n, c2) => n + c2.length, 0);
    const secs = (Date.now() - state.started) / 1000;
    $("#tip").textContent = "说完松手 · 一次说 1–2 句";
    if (secs < 0.6 || !total) return;

    const all = new Float32Array(total);
    let off = 0;
    for (const c2 of state.chunks) { all.set(c2, off); off += c2.length; }
    send({ audio: toBase64(wavFromFloat(all, sr)) });
  }

  // 同「说」：pointer capture + pressSeq 竞态保护
  mic.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    try { mic.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    startRec();
  });
  mic.addEventListener("pointerup", (e) => { e.preventDefault(); stopRec(); });
  mic.addEventListener("pointercancel", () => stopRec());
  mic.addEventListener("lostpointercapture", () => stopRec());
  mic.addEventListener("contextmenu", (e) => e.preventDefault());
  mic.addEventListener("selectstart", (e) => e.preventDefault());
  window.addEventListener("pointerup", () => stopRec());
  window.addEventListener("pointercancel", () => stopRec());
  window.addEventListener("blur", () => stopRec());
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopRec(); });


  /* ---------- 语音播放：自动播 + 重播按钮 ---------- */
  const audioQueue = [];
  let playing = false;

  function enqueueAudio(url) {
    audioQueue.push(url);
    if (!playing) playNext();
  }

  function playNext() {
    const url = audioQueue.shift();
    if (!url) { playing = false; return; }
    playing = true;
    const a = new Audio(url);
    a.onended = playNext;
    a.onerror = playNext;
    // 浏览器可能拦截自动播放：拦了就静默放弃，页面上的"重播"按钮仍可用
    const p = a.play();
    if (p && p.catch) p.catch(() => playNext());
  }

  function addAudioButton(bub, url) {
    let row = bub.querySelector(".audio");
    if (!row) {
      row = document.createElement("div");
      row.className = "audio";
      bub.appendChild(row);
    }
    const btn = document.createElement("button");
    btn.textContent = "▶ 重播";
    btn.addEventListener("click", () => {
      audioQueue.length = 0; // 手动重播时清掉排队，避免叠音
      playing = false;
      new Audio(url).play().catch(() => {});
    });
    row.appendChild(btn);
  }

  /* ---------- 一轮请求 ---------- */
  function addMsg(role, html) {
    const el = document.createElement("div");
    el.className = "msg" + (role === "me" ? " me" : "");
    el.innerHTML = `<div class="who">${role === "me" ? "你" : "対"}</div><div class="bub">${html}</div>`;
    chat.appendChild(el);
    scroll();
    return el;
  }

  async function send(payload) {
    if (state.busy) return;
    state.busy = true;
    let meEl = null;
    if (payload.text !== undefined && !payload.audio) meEl = addMsg("me", esc(`（${payload.text}）`));
    const bot = addMsg("bot", `<span style="color:#64748b">…</span>`);
    const bub = bot.querySelector(".bub");
    let full = "";

    try {
      const res = await fetch("/api/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, agent: "sim", scenario: state.sc.id, student: STUDENT_ID, mode: "s1", history: state.history.slice(-8) }),
      });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || `请求失败 ${res.status}`);

      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split("\n\n");
        buf = parts.pop() || "";
        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith("data:")) continue;
          let evt;
          try { evt = JSON.parse(line.slice(5).trim()); } catch { continue; }

          if (evt.type === "transcript") {
            if (payload.audio) { meEl = addMsg("me", esc(evt.text || "（没听清）")); }
          } else if (evt.type === "delta") {
            full += evt.text;
            renderReply(bub, full);
            scroll();
          } else if (evt.type === "audio") {
            addAudioButton(bub, evt.url);
            enqueueAudio(evt.url); // 文字一出来就自动播，不用点
          } else if (evt.type === "error") {
            full += `\n${evt.message}`;
            renderReply(bub, full);
          }
        }
      }
    } catch (e) {
      bub.innerHTML = `<span style="color:#f87171">出错了：${esc(e.message)}</span>`;
    } finally {
      state.busy = false;
      if (full.trim()) {
        state.history.push({ role: "user", content: payload.text || meEl?.textContent || "" });
        state.history.push({ role: "assistant", content: full });
      }
      scroll();
    }
  }

  function renderReply(bub, text) {
    const raw = (text.match(/【日语】([\s\S]*?)(?=【|$)/) || [, ""])[1];
    const ja = raw
      .split(/(?<=[。！？!?\n])/)
      .filter((s) => /[\u3040-\u309f\u30a0-\u30ff]/.test(s))
      .join("")
      .trim();
    const stage = (text.match(/【阶段】\s*(\d+)\s*\/\s*(\d+)/) || [])[1];
    const tip = (text.match(/【提示】([\s\S]*?)(?=【|$)/) || [, ""])[1].trim();
    const review = text.match(/【复盘】([\s\S]*)$/);

    if (review) {
      const body = review[1]
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => {
          if (l.startsWith("【下一步】")) return `<div class="note"><b style="color:#fbbf24">${esc(l)}</b></div>`;
          const [k, v] = l.split("｜");
          if (v) return `<div class="row"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
          return `<div class="note">${esc(l)}</div>`;
        })
        .join("");
      bub.innerHTML = `<div class="review"><h3>任务复盘</h3>${body}</div>`;
      return;
    }

    if (!ja) { bub.innerHTML = `<span style="color:#64748b">…</span>`; return; }
    bub.innerHTML =
      `<div>${esc(ja)}</div>` +
      (tip ? `<div class="hint">💡 提示（中文）：${esc(tip)}</div>` : "");
    if (stage && state.sc) renderDots(Number(stage), state.sc.stages.length);
  }
})();
