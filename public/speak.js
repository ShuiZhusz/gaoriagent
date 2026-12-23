/* 高日·说：录音 → 识别 → 日语回复 + 语音播放 + 中文纠错 */
(() => {
  const $ = (s) => document.querySelector(s);
  const messagesEl = $("#messages");
  const emptyEl = $("#empty");
  const micBtn = $("#mic");
  const timerEl = $("#timer");
  const statEl = $("#stat");
  const sceneBar = $("#sceneBar");

  const state = { mode: "", history: [], busy: false, recording: false };

  const AGENT_ID = "speak";
  const ykt = {};
  new URLSearchParams(location.search).forEach((v, k) => { ykt[k] = v; });
  const STUDENT_ID = (window.GaoriIdentity && window.GaoriIdentity.sid) || (() => {
    let sid = "";
    try { sid = localStorage.getItem("gaori-sid") || ""; } catch { /* ignore */ }
    if (!sid) {
      sid = "s-" + Math.random().toString(36).slice(2, 10);
      try { localStorage.setItem("gaori-sid", sid); } catch { /* ignore */ }
    }
    return String(sid).slice(0, 64);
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

  /* ---------- 语音识别：浏览器 Web Speech API（服务器不做语音识别） ---------- */
  const asr = window.JaASR
    ? window.JaASR.attach(micBtn, {
        canStart: () => !state.busy && !state.recording,
        onStatus(status, ms) {
          state.recording = status === "listening";
          micBtn.classList.toggle("rec", state.recording);
          if (state.recording) {
            statEl.textContent = "";
            timerEl.textContent = `正在听… ${(ms / 1000).toFixed(1)}s`;
          } else {
            timerEl.textContent = "";
          }
        },
        onInterim(text) { if (text) statEl.textContent = `识别：${text}`; },
        onError(message) { statEl.textContent = message; },
        onResult(text) {
          statEl.textContent = `识别：${text}`;
          sendTurn({ text, voice: true });
        },
      })
    : null;
  if (!window.JaASR || !window.JaASR.supported) {
    statEl.textContent = "此浏览器不支持语音识别，请用 Chrome / Edge / Safari。";
  }

  /* ---------- 发送一轮 ---------- */
  async function sendTurn(payload) {
    if (state.busy) return;
    state.busy = true;
    emptyEl.style.display = "none";

    if (payload.voice && payload.text) addStudent(String(payload.text));

    const bot = addBot();
    const bodyEl = bot.querySelector(".body");
    let full = "";
    const ttsStream = window.JaTTS ? window.JaTTS.createStreamer() : null;
    if (window.JaTTS && window.JaTTS.isBusy && window.JaTTS.isBusy()) window.JaTTS.stop();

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

          if (evt.type === "delta") {
            full += evt.text;
            bodyEl.innerHTML = renderReply(full);
            if (ttsStream) {
              const ja = window.JaTTS.extractJa(full);
              if (ja) {
                addReplayButton(bot, () => window.JaTTS.extractJa(full));
                ttsStream.push(full);
              }
            }
            scrollDown();
          } else if (evt.type === "error") {
            full += `\n【出错了】${evt.message}`;
            bodyEl.innerHTML = renderReply(full);
          }
        }
      }
      bodyEl.classList.remove("typing");
      // 历史必须按 user → assistant 的顺序；语音识别结果与文字开场都来自 payload.text
      const userText = String(payload.text || "").trim();
      if (full.trim()) {
        if (userText) state.history.push({ role: "user", content: userText });
        state.history.push({ role: "assistant", content: full });
      }
    } catch (err) {
      bodyEl.classList.remove("typing");
      bodyEl.innerHTML = `<div class="p">【出错了】${esc(err.message || err)}</div>`;
    } finally {
      if (ttsStream) ttsStream.end(full);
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

  function addReplayButton(bot, getText) {
    const bubble = bot.querySelector(".bubble");
    let row = bubble.querySelector(".audio-row");
    if (!row) {
      row = document.createElement("div");
      row.className = "audio-row";
      bubble.appendChild(row);
    }
    if (row.dataset.live) return;
    row.dataset.live = "1";
    const b = document.createElement("button");
    b.className = "replay";
    b.textContent = "▶ 重播";
    b.addEventListener("click", () => {
      const t = getText();
      if (t && window.JaTTS) window.JaTTS.replay(t);
    });
    row.appendChild(b);
  }

  window.addEventListener("pagehide", () => { if (window.JaTTS) window.JaTTS.stop(); });
})();
