/* 虚拟仿真项目库：场景卡片 → 任务简报 → 语音对话 → 复盘 */
(() => {
  const $ = (s) => document.querySelector(s);
  const chat = $("#chat");
  const cards = $("#cards");
  const session = $("#session");
  const library = $("#library");
  const modal = $("#modal");

  const state = { sc: null, mode: "", busy: false, recording: false, history: [], stage: 0, ending: "" };

  const STUDENT_ID = (window.GaoriIdentity && window.GaoriIdentity.sid) || (() => {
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
    if (asr) asr.stop();
    if (window.JaTTS) window.JaTTS.stop();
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

  /* ---------- 语音识别：浏览器 Web Speech API（服务器不做语音识别） ---------- */
  const micBtn = $("#mic");
  const asr = window.JaASR
    ? window.JaASR.attach(micBtn, {
        canStart: () => !state.busy && !state.recording,
        onStatus(status, ms) {
          state.recording = status === "listening";
          micBtn.classList.toggle("rec", state.recording);
          if (state.recording) $("#tip").textContent = `正在听… ${(ms / 1000).toFixed(1)}s · 说完松手`;
          else $("#tip").textContent = "说完松手 · 一次说 1–2 句";
        },
        onInterim(text) { if (text) $("#tip").textContent = `识别：${text.slice(-60)}`; },
        onError(message) { $("#tip").textContent = message; },
        onResult(text) {
          $("#tip").textContent = `识别：${text.slice(0, 60)}`;
          send({ text, voice: true });
        },
      })
    : null;
  if (!window.JaASR || !window.JaASR.supported) {
    $("#tip").textContent = "此浏览器不支持语音识别，请用 Chrome / Edge / Safari。";
  }

  /* ---------- 浏览器本地语音：重播按钮（自动朗读由 jtts.js 负责） ---------- */
  function addReplayButton(bub, getText) {
    let row = bub.querySelector(".audio");
    if (!row) {
      row = document.createElement("div");
      row.className = "audio";
      bub.appendChild(row);
    }
    if (row.dataset.live) return;
    row.dataset.live = "1";
    const btn = document.createElement("button");
    btn.textContent = "▶ 重播";
    btn.addEventListener("click", () => {
      const t = getText();
      if (t && window.JaTTS) window.JaTTS.replay(t);
    });
    row.appendChild(btn);
  }

  /* ---------- 一轮请求 ---------- */
  function addMsg(role, html) {
    const el = document.createElement("div");
    el.className = "msg" + (role === "me" ? " me" : "");
    el.innerHTML = `<div class="who">${role === "me" ? "你" : "対"}</div><div class="bub"><div class="reply-body">${html}</div></div>`;
    chat.appendChild(el);
    scroll();
    return el;
  }

  async function send(payload) {
    if (state.busy) return;
    state.busy = true;
    let meEl = null;
    let userText = String(payload.text || "");
    if (payload.voice && userText) meEl = addMsg("me", esc(userText));
    else if (payload.text !== undefined) meEl = addMsg("me", esc(`（${payload.text}）`));
    const bot = addMsg("bot", `<span style="color:#64748b">…</span>`);
    const bub = bot.querySelector(".bub");
    let full = "";
    const ttsStream = window.JaTTS ? window.JaTTS.createStreamer() : null;
    if (window.JaTTS && window.JaTTS.isBusy && window.JaTTS.isBusy()) window.JaTTS.stop();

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

          if (evt.type === "delta") {
            full += evt.text;
            renderReply(bub, full);
            if (ttsStream) {
              const ja = window.JaTTS.extractJa(full);
              if (ja) {
                addReplayButton(bub, () => window.JaTTS.extractJa(full));
                ttsStream.push(full);
              }
            }
            scroll();
          } else if (evt.type === "error") {
            full += `\n${evt.message}`;
            renderReply(bub, full);
          }
        }
      }
    } catch (e) {
      const box = bub.querySelector(".reply-body") || bub;
      box.innerHTML = `<span style="color:#f87171">出错了：${esc(e.message)}</span>`;
    } finally {
      if (ttsStream) ttsStream.end(full);
      state.busy = false;
      if (full.trim()) {
        if (full.includes("【复盘】")) showEnding(full, true);
        if (userText.trim()) state.history.push({ role: "user", content: userText });
        state.history.push({ role: "assistant", content: full });
      }
      scroll();
    }
  }

  function renderReply(bub, text) {
    // 只更新 reply-body：同级 .audio（重播按钮）不会被 delta 重绘冲掉
    const box = bub.querySelector(".reply-body") || bub;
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
      box.innerHTML = `<div class="review"><h3>任务复盘</h3>${body}</div>`;
      const oldAudio = bub.querySelector(".audio"); // 复盘不再读日语句子，去掉之前的重播按钮
      if (oldAudio) oldAudio.remove();
      return;
    }

    if (!ja) { box.innerHTML = `<span style="color:#64748b">…</span>`; return; }
    box.innerHTML =
      `<div>${esc(ja)}</div>` +
      (tip ? `<div class="hint">💡 提示（中文）：${esc(tip)}</div>` : "");
    if (stage && state.sc) {
      renderDots(Number(stage), state.sc.stages.length);
      setStage(Number(stage));
    }
  }
})();
