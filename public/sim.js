/* 虚拟仿真项目库：场景卡片 → 任务简报 → 语音对话 → 复盘 */
(() => {
  const $ = (s) => document.querySelector(s);
  const chat = $("#chat");
  const cards = $("#cards");
  const session = $("#session");
  const library = $("#library");
  const modal = $("#modal");

  const state = { sc: null, mode: "", busy: false, recording: false, ctx: null, stream: null, proc: null, chunks: [], started: 0, timer: null, history: [], stage: 0, ending: "" };

  const STUDENT_ID = (() => {
    try { return localStorage.getItem("gaori-sid") || "s-anon"; } catch { return "s-anon"; }
  })();

  /* ---------- 跨境谈判：固定剧情画面（S1–S6 / E1–E3），视频暂不做 ---------- */
  const SCENE_SET = {
  "negotiation": {
    "base": "/img/sim/negotiation/",
    "videoBase": "/video/sim/negotiation/",
    "guide": true,
    "phase": "谈判现场",
    "stages": [
      {
        "img": "s1.jpg",
        "video": "s1.mp4",
        "tip": "要解决的问题：让佐藤部长觉得被尊重，愿意继续和你谈下去。\n思路：感谢对方抽时间 → 自我介绍 → 把话题交给对方。",
        "phrase": "轮到你说：感谢对方抽时间，并简单自我介绍（用你自己的话组织日语）。"
      },
      {
        "img": "s2.jpg",
        "video": "s2.mp4",
        "tip": "要解决的问题：让佐藤明白你为什么而来，并且愿意听下去。\n思路：先肯定长期合作 → 说出交期延误带来的麻烦 → 表示想商量，不指责对方。",
        "phrase": "轮到你说：感谢长期合作，然后说出最近交期延误的问题。"
      },
      {
        "img": "s3.jpg",
        "video": "s3.mp4",
        "tip": "要解决的问题：把两个请求讲清楚——交期提前两周、单价下调 2%。\n思路：先说最重要的一个 → 给出理由 → 用商量的语气请对方考虑。",
        "phrase": "轮到你说：把交期提前两周（可以再加一句理由）。"
      },
      {
        "img": "s4.jpg",
        "video": "s4.mp4",
        "tip": "要解决的问题：对方说“难办”时，别让对话卡住。\n思路：先表示理解 → 问清楚难在哪里 → 一起找一个双方都能接受的条件。",
        "phrase": "轮到你说：先表示理解，再问“怎样才能做到”。"
      },
      {
        "img": "s5.jpg",
        "video": "s5.mp4",
        "tip": "要解决的问题：让对方愿意让步，而你也不白让。\n思路：提出一个交换条件（比如增加订单量、签长期合同）→ 换降价或提前交期。",
        "phrase": "轮到你说：提出一个交换条件——你们能提供什么，希望对方换什么。"
      },
      {
        "img": "s6.jpg",
        "video": "s6.mp4",
        "tip": "要解决的问题：把谈成的结果确认清楚，避免各说各话。\n思路：复述共识（交期、价格）→ 请对方确认 → 感谢对方。",
        "phrase": "轮到你说：交期和价格这两点，就这样定了。"
      }
    ],
    "endings": {
      "success": "e1.jpg",
      "partial": "e2.jpg",
      "fail": "e3.jpg"
    }
  },
  "expo": {
    "base": "/img/sim/expo/",
    "videoBase": "/video/sim/expo/",
    "guide": false,
    "phase": "展会现场",
    "stages": [
      {
        "img": "s1.jpg",
        "video": "s1.mp4"
      },
      {
        "img": "s2.jpg",
        "video": "s2.mp4"
      },
      {
        "img": "s3.jpg",
        "video": "s3.mp4"
      },
      {
        "img": "s4.jpg",
        "video": "s4.mp4"
      },
      {
        "img": "s5.jpg",
        "video": "s5.mp4"
      },
      {
        "img": "s6.jpg",
        "video": "s6.mp4"
      }
    ]
  },
  "pr": {
    "base": "/img/sim/pr/",
    "videoBase": "/video/sim/pr/",
    "guide": false,
    "phase": "采访现场",
    "stages": [
      {
        "img": "s1.jpg",
        "video": "s1.mp4"
      },
      {
        "img": "s2.jpg",
        "video": "s2.mp4"
      },
      {
        "img": "s3.jpg",
        "video": "s3.mp4"
      },
      {
        "img": "s4.jpg",
        "video": "s4.mp4"
      },
      {
        "img": "s5.jpg",
        "video": "s5.mp4"
      },
      {
        "img": "s6.jpg",
        "video": "s6.mp4"
      }
    ]
  },
  "complaint": {
    "base": "/img/sim/complaint/",
    "videoBase": "/video/sim/complaint/",
    "guide": false,
    "phase": "通话中",
    "stages": [
      {
        "img": "s1.jpg",
        "video": "s1.mp4"
      },
      {
        "img": "s2.jpg",
        "video": "s2.mp4"
      },
      {
        "img": "s3.jpg",
        "video": "s3.mp4"
      },
      {
        "img": "s4.jpg",
        "video": "s4.mp4"
      },
      {
        "img": "s5.jpg",
        "video": "s5.mp4"
      },
      {
        "img": "s6.jpg",
        "video": "s6.mp4"
      }
    ]
  }
};

  const sceneEl = $("#scene");
  const sceneImg = $("#sceneImg");
  const sceneVideo = $("#sceneVideo");
  const guideEl = $("#guide");

  let sceneSwapTimer = null;
  let sceneReplayTimer = null;
  const SCENE_REPLAY_GAP = 15000;
  let sceneToken = 0;
  function showScene(src, videoSrc) {
    if (!sceneImg) return;
    const vkey = videoSrc || "";
    if (sceneImg.dataset.src === src && sceneVideo.dataset.src === vkey) return;
    sceneImg.dataset.src = src;
    sceneVideo.dataset.src = vkey;
    sceneImg.classList.remove("show");
    sceneVideo.classList.remove("show");
    try { sceneVideo.pause(); } catch { /* ignore */ }
    clearTimeout(sceneSwapTimer);
    clearTimeout(sceneReplayTimer);
    const token = ++sceneToken;
    sceneSwapTimer = setTimeout(() => {
      if (token !== sceneToken) return;
      const pre = new Image();
      pre.onload = () => {
        if (token !== sceneToken) return;
        sceneImg.src = src;
        requestAnimationFrame(() => sceneImg.classList.add("show"));
      };
      pre.onerror = () => {};
      pre.src = src;
      if (videoSrc) {
        sceneVideo.onplaying = () => {
          if (token === sceneToken) sceneVideo.classList.add("show");
        };
        sceneVideo.onended = () => {
          if (token !== sceneToken) return;
          // 播完先淡出回静图，隔 15 秒再重播，避免 3 秒一循环一直闪
          sceneVideo.classList.remove("show");
          clearTimeout(sceneReplayTimer);
          sceneReplayTimer = setTimeout(() => {
            if (token !== sceneToken) return;
            sceneVideo.currentTime = 0;
            const p2 = sceneVideo.play();
            if (p2 && p2.catch) p2.catch(() => {});
          }, SCENE_REPLAY_GAP);
        };
        sceneVideo.src = videoSrc;
        sceneVideo.currentTime = 0;
        sceneVideo.load();
        const p = sceneVideo.play();
        if (p && p.catch) p.catch(() => {});
      } else {
        sceneVideo.onplaying = null;
        sceneVideo.onended = null;
        sceneVideo.removeAttribute("src");
        sceneVideo.load();
      }
    }, 180);
  }

  function preloadSceneSet(set) {
    if (!set) return;
    [...set.stages.map((s) => s.img), ...Object.values(set.endings || {})].forEach((f) => { const i = new Image(); i.src = set.base + f; });
  }

  function setStage(n, force) {
    const set = state.sc && SCENE_SET[state.sc.id];
    if (!set) return;
    const count = set.stages.length;
    const num = Math.max(1, Math.min(count, Number(n) || 1));
    if (!force && num < state.stage) return; // 阶段只前进不回退
    state.stage = num;
    const st = set.stages[num - 1];
    showScene(set.base + st.img, st.video ? set.videoBase + st.video : "");
    const name = state.sc.stages[num - 1] || "";
    $("#sceneStage").textContent = `阶段 ${num}/${count}`;
    $("#sceneName").textContent = name;
    $("#scenePhase").textContent = set.phase || "现场";
    $("#stageMini").textContent = `阶段 ${num}/${count} · ${name}`;
    if (set.guide) {
      $("#guideStage").textContent = `· ${name}`;
      $("#guideTip").textContent = st.tip || "";
      $("#guidePhrase").textContent = st.phrase || "";
    }
    // 预取下一阶段短视频，切画面时不卡
    const next = set.stages[num];
    if (next && next.video) { const v = document.createElement("video"); v.preload = "auto"; v.muted = true; v.src = set.videoBase + next.video; }
  }

  function showEnding(text, final) {
    const set = state.sc && SCENE_SET[state.sc.id];
    if (!set) return;
    const m = text.match(/任务完成度\s*[：:]?\s*(\d{1,3})\s*\/\s*100/);
    if (!m && !final) return; // 等分数打完整再切结局，避免闪图
    const score = m ? Number(m[1]) : null;
    const kind = score == null ? "partial" : score >= 80 ? "success" : score >= 55 ? "partial" : "fail";
    state.ending = kind;
    if (set.endings) showScene(set.base + set.endings[kind]);
    $("#sceneStage").textContent = "任务复盘";
    $("#sceneName").textContent = kind === "success" ? "达成目标" : kind === "partial" ? "部分达成" : "未达成";
    $("#scenePhase").textContent = score == null ? "" : `完成度 ${score}/100`;
    $("#stageMini").textContent = `任务复盘 · ${kind === "success" ? "达成目标" : kind === "partial" ? "部分达成" : "未达成"}${score == null ? "" : ` · ${score}/100`}`;
    guideEl.hidden = true;
  }

  $("#guideToggle").addEventListener("click", () => {
    const body = $("#guideBody");
    const hide = body.style.display !== "none";
    body.style.display = hide ? "none" : "";
    $("#guideToggle").textContent = hide ? "展开" : "收起";
  });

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
    $("#bFocus").textContent = (sc.focus || []).join("；");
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
    const set = SCENE_SET[sc.id];
    state.stage = 0;
    state.ending = "";
    document.body.classList.add("immersive");
    if (set) {
      sceneEl.hidden = false;
      guideEl.hidden = !set.guide;
      $("#guideBody").style.display = "";
      $("#guideToggle").textContent = "收起";
      sceneImg.dataset.src = "";
      sceneVideo.dataset.src = "";
      sceneImg.classList.remove("show");
      sceneVideo.classList.remove("show");
      try { sceneVideo.pause(); } catch { /* ignore */ }
      preloadSceneSet(set);
      setStage(1, true);
    } else {
      sceneEl.hidden = true;
      guideEl.hidden = true;
    }
    scroll();
    send({ text: `（开始任务：${sc.name}）` });
  }

  $("#quitBtn").addEventListener("click", () => {
    if (state.recording) stopRec();
    document.body.classList.remove("immersive");
    session.hidden = true;
    library.hidden = false;
    chat.innerHTML = "";
    state.stage = 0;
    state.ending = "";
    clearTimeout(sceneReplayTimer);
    try { sceneVideo.pause(); } catch { /* ignore */ }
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
    const audioOrder = makeAudioOrder();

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
            audioOrder.add(evt); // 先按 index 排好序，再播
          } else if (evt.type === "audio_error") {
            audioOrder.skip(evt.index);
          } else if (evt.type === "error") {
            full += `\n${evt.message}`;
            renderReply(bub, full);
          }
        }
      }
    } catch (e) {
      bub.innerHTML = `<span style="color:#f87171">出错了：${esc(e.message)}</span>`;
    } finally {
      audioOrder.end();
      state.busy = false;
      if (full.trim()) {
        if (full.includes("【复盘】")) showEnding(full, true);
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
      showEnding(text, false);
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
    if (stage && state.sc) {
      renderDots(Number(stage), state.sc.stages.length);
      setStage(Number(stage));
    }
  }
})();
