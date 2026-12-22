/* 高日·说：录音 → 识别 → 日语回复 + 语音播放 + 中文纠错 */
(() => {
  const $ = (s) => document.querySelector(s);
  const messagesEl = $("#messages");
  const emptyEl = $("#empty");
  const micBtn = $("#mic");
  const timerEl = $("#timer");
  const statEl = $("#stat");
  const sceneBar = $("#sceneBar");

  const state = { mode: "", history: [], busy: false, recording: false, ctx: null, stream: null, proc: null, chunks: [], started: 0 };

  const AGENT_ID = "speak";
  const ykt = {};
  new URLSearchParams(location.search).forEach((v, k) => { ykt[k] = v; });
  const STUDENT_ID = (() => {
    const fromYkt = ykt.userId || ykt.user_id;
    if (fromYkt) return String(fromYkt).slice(0, 64);
    let sid = "";
    try { sid = localStorage.getItem("gaori-sid") || ""; } catch { /* ignore */ }
    if (!sid) {
      sid = "s-" + Math.random().toString(36).slice(2, 10);
      try { localStorage.setItem("gaori-sid", sid); } catch { /* ignore */ }
    }
    return sid;
  })();

  // 主题色
  fetch("/api/config?agent=speak").then((r) => r.json()).then((c) => {
    document.documentElement.style.setProperty("--brand", c.color);
    document.documentElement.style.setProperty("--brand-2", c.soft);
  }).catch(() => {});

  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const scrollDown = () => { messagesEl.scrollTop = messagesEl.scrollHeight; };

  /* ---------- 场景 ---------- */
  sceneBar.querySelectorAll("[data-mode]").forEach((chip) => {
    chip.addEventListener("click", () => {
      if (state.busy || state.recording) return;
      state.mode = chip.dataset.mode;
      sceneBar.querySelectorAll("[data-mode]").forEach((c) => c.classList.toggle("active", c === chip));
      if (chip.dataset.mode === "s5") {
        $("#customBox").hidden = false;
        $("#customInput").focus();
        return;
      }
      $("#customBox").hidden = true;
      if (chip.dataset.mode) startScene(chip.textContent);
    });
  });

  // 自定义场景
  $("#customGo").addEventListener("click", () => {
    const v = $("#customInput").value.trim();
    if (!v) return $("#customInput").focus();
    $("#customBox").hidden = true;
    state.mode = "s5";
    emptyEl.style.display = "none";
    sendTurn({ text: `（自定义场景：${v}）` });
  });
  $("#customInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); $("#customGo").click(); }
  });

  async function startScene(name) {
    emptyEl.style.display = "none";
    await sendTurn({ text: `（学生选择了场景：${name}，请开场）` });
  }

  /* ---------- 录音 ---------- */
  function wavFromFloat(f32, sampleRate) {
    // 重采样到 16k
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
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(bin);
  }

  function showHttpsHint(text) {
    let box = document.getElementById("httpsHint");
    if (!box) {
      box = document.createElement("div");
      box.id = "httpsHint";
      box.className = "notice show";
      box.style.lineHeight = "1.7";
      const wrap = document.querySelector(".composer");
      wrap.insertBefore(box, wrap.firstChild);
    }
    const httpsUrl = "https://" + location.host.split(":")[0] + "/speak/";
    box.innerHTML = `<b>需要 HTTPS：</b>${esc(text)}<br>
      <a href="${httpsUrl}" style="color:#2563eb;font-weight:600">点这里用 HTTPS 打开（会提示证书不安全，选择继续前往即可）</a>`;
  }

  let pressSeq = 0;      // 每次按下自增；松手也自增，用来作废还没跑完的启动流程
  let holding = false;   // 手指是否还按在按钮上

  function releaseStream(stream) {
    try { stream && stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
  }

  async function startRec() {
    if (state.busy || state.recording) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return showHttpsHint("当前是 http 地址，浏览器禁止网页使用麦克风。");
    }
    const seq = ++pressSeq;
    holding = true;

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      holding = false;
      return showHttpsHint("拿不到麦克风权限：" + (e.message || e));
    }

    // 关键：等权限/等设备期间用户已经松手，就直接丢弃，绝不开始计时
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
    timerEl.textContent = "录音中…";
    micBtn.classList.add("rec");
    proc.onaudioprocess = (e) => {
      if (state.recording) state.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    };
    src.connect(proc);
    proc.connect(ctx.destination);

    state.timer = setInterval(() => {
      const s = (Date.now() - state.started) / 1000;
      timerEl.textContent = `录音中 ${s.toFixed(1)}s`;
      if (s > 30) stopRec();
    }, 100);
  }

  async function stopRec() {
    holding = false;
    pressSeq += 1;                 // 让任何仍在 await 中的 startRec 失效
    if (!state.recording) return;  // 还没真正开始录（或已经停了）
    state.recording = false;
    clearInterval(state.timer);
    micBtn.classList.remove("rec");

    const sr = state.ctx ? state.ctx.sampleRate : 16000;
    try { state.proc && state.proc.disconnect(); } catch { /* ignore */ }
    releaseStream(state.stream);
    try { state.ctx && (await state.ctx.close()); } catch { /* ignore */ }

    const total = state.chunks.reduce((n, c) => n + c.length, 0);
    const secs = (Date.now() - state.started) / 1000;
    timerEl.textContent = "";
    if (secs < 0.6 || total === 0) return;

    const all = new Float32Array(total);
    let off = 0;
    for (const c of state.chunks) { all.set(c, off); off += c.length; }
    sendTurn({ audio: toBase64(wavFromFloat(all, sr)) });
  }

  // 按住说话：pointer capture + 全局兜底，并且用 pressSeq 处理"松手早于权限返回"的竞态
  micBtn.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    try { micBtn.setPointerCapture(e.pointerId); } catch { /* 老浏览器忽略 */ }
    startRec();
  });
  micBtn.addEventListener("pointerup", (e) => { e.preventDefault(); stopRec(); });
  micBtn.addEventListener("pointercancel", () => stopRec());
  micBtn.addEventListener("lostpointercapture", () => stopRec());
  micBtn.addEventListener("contextmenu", (e) => e.preventDefault());
  micBtn.addEventListener("selectstart", (e) => e.preventDefault());
  // 手指滑出按钮、来电、切后台等异常情况一律收尾
  window.addEventListener("pointerup", () => stopRec());
  window.addEventListener("pointercancel", () => stopRec());
  window.addEventListener("blur", () => stopRec());
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopRec(); });


  /* ---------- 发送一轮 ---------- */
  async function sendTurn(payload) {
    if (state.busy) return;
    state.busy = true;
    emptyEl.style.display = "none";

    const bot = addBot();
    const bodyEl = bot.querySelector(".body");
    let full = "";
    let transcript = "";
    let studentEl = null;
    const audioOrder = makeAudioOrder();

    try {
      const res = await fetch("/api/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, student: STUDENT_ID, mode: state.mode, history: state.history.slice(-8) }),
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
            transcript = evt.text;
            if (payload.audio) studentEl = addStudent(transcript);
            if (!transcript.trim()) {
              bodyEl.innerHTML = `<div class="muted">没听清，再说一次？</div>`;
            }
          } else if (evt.type === "stats") {
            statEl.textContent = `时长 ${evt.seconds}s · ${evt.chars} 字 · 语速 ${evt.cps} 字/秒`;
          } else if (evt.type === "delta") {
            full += evt.text;
            bodyEl.innerHTML = renderReply(full);
            scrollDown();
          } else if (evt.type === "score") {
            addScore(studentEl || bot, evt.score);
          } else if (evt.type === "audio") {
            addAudio(bot, evt.url);
            audioOrder.add(evt);
          } else if (evt.type === "audio_error") {
            addAudioError(bot, evt.message);
            audioOrder.skip(evt.index);
          } else if (evt.type === "error") {
            full += `\n【出错了】${evt.message}`;
            bodyEl.innerHTML = renderReply(full);
          }
        }
      }
      bodyEl.classList.remove("typing");
      if (full.trim()) state.history.push({ role: "assistant", content: full });
      if (transcript.trim()) state.history.push({ role: "user", content: transcript });
    } catch (err) {
      bodyEl.classList.remove("typing");
      bodyEl.innerHTML = `<div class="p">【出错了】${esc(err.message || err)}</div>`;
    } finally {
      audioOrder.end();
      state.busy = false;
      scrollDown();
    }
  }

  /* ---------- 渲染 ---------- */
  function addStudent(text) {
    const el = document.createElement("div");
    el.className = "msg user";
    el.innerHTML = `<div class="who">你</div><div class="bubble"><div class="ja">${esc(text)}</div></div>`;
    messagesEl.appendChild(el);
    scrollDown();
    return el;
  }

  // 发音评分：总分 + 准确度/流利度/完整度
  function addScore(el, s) {
    if (!el || !s || s.total == null) return;
    const color = (v) => (v >= 80 ? "#10b981" : v >= 60 ? "#f59e0b" : "#ef4444");
    const bar = (label, v) => `<div class="sc-row"><span>${label}</span>
        <span class="sc-bar"><i style="width:${Math.max(3, Math.min(100, v))}%;background:${color(v)}"></i></span>
        <b style="color:${color(v)}">${v}</b></div>`;
    const rows = [];
    if (s.accuracy != null) rows.push(bar("准确度", s.accuracy));
    if (s.fluency != null) rows.push(bar("流利度", s.fluency));
    if (s.integrity != null) rows.push(bar("完整度", s.integrity));
    const box = document.createElement("div");
    box.className = "score";
    box.innerHTML = `<div class="sc-title">发音评测 · 总分 <b style="color:${color(s.total)}">${s.total}</b>${
      s.words ? ` <span style="font-weight:400;color:var(--ink-3)">（${s.words} 词）</span>` : ""
    }</div>${rows.join("")}`;
    el.querySelector(".bubble").appendChild(box);
    scrollDown();
  }

  function addBot() {
    const el = document.createElement("div");
    el.className = "msg bot";
    el.innerHTML = `<div class="who">話</div><div class="bubble"><div class="body typing"></div></div>`;
    messagesEl.appendChild(el);
    scrollDown();
    return el;
  }

  function renderReply(text) {
    const ja = (text.match(/【日语】([\s\S]*?)(?=【纠错】|$)/) || [, ""])[1].trim();
    const cn = (text.match(/【纠错】([\s\S]*)$/) || [, ""])[1].trim();
    if (!ja && !cn) return `<div class="p">${esc(text)}</div>`;
    return (
      (ja ? `<div class="ja">${esc(ja).replace(/\n/g, "<br>")}</div>` : "") +
      (cn ? `<div class="cn"><b>纠错</b><br>${esc(cn).replace(/\n/g, "<br>")}</div>` : "")
    );
  }

  function addAudio(bot, url) {
    const row = bot.querySelector(".audio-row") || (() => {
      const r = document.createElement("div");
      r.className = "audio-row";
      bot.querySelector(".bubble").appendChild(r);
      return r;
    })();
    const b = document.createElement("button");
    b.className = "replay";
    b.textContent = "▶ 听这句";
    b.addEventListener("click", () => new Audio(url).play());
    row.appendChild(b);
  }

  function addAudioError(bot, message) {
    const p = document.createElement("div");
    p.className = "muted";
    p.textContent = `语音播放不可用：${message}`;
    bot.querySelector(".bubble").appendChild(p);
  }

  /* ---------- 顺序播放 ---------- */

  /* 语音按 index 重排：TTS 完成的先后可能和文本顺序不同，不能按到达顺序播 */
  function makeAudioOrder() {
    const pending = new Map();
    let next = 0;
    let ended = false;
    const drain = () => {
      while (pending.has(next)) {
        enqueueAudio(pending.get(next));
        pending.delete(next);
        next += 1;
      }
      if (!ended) return;
      // 流结束后还有缺号（某句合成失败被跳过）：按剩下的最小 index 依次播
      while (pending.size) {
        next = Math.min(...pending.keys());
        enqueueAudio(pending.get(next));
        pending.delete(next);
        next += 1;
      }
    };
    return {
      add(evt) {
        const idx = Number.isInteger(evt.index) ? evt.index : pending.size + next;
        pending.set(idx, evt.url);
        drain();
      },
      skip(index) {
        if (Number.isInteger(index)) {
          if (index === next) next += 1;
          else pending.delete(index);
        }
        drain();
      },
      end() { ended = true; drain(); },
    };
  }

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
    a.play().catch(() => playNext());
  }
})();
