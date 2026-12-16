/* 通用对话前端：同一个 app.js 服务四个智能体，靠 URL 路径区分 /read/ /write/ /practice/ /speak/ */
(() => {
  const $ = (s) => document.querySelector(s);
  const AGENT_ID = (location.pathname.match(/^\/([a-z]+)\/?$/) || [])[1] || "read";
  const GLYPH = { read: "読", write: "書", practice: "練", speak: "話" };

  const messagesEl = $("#messages");
  const emptyEl = $("#empty");
  const inputEl = $("#input");
  const sendBtn = $("#send");
  const noticeEl = $("#notice");
  const lessonSel = $("#lesson");
  const modeBar = $("#modeBar");

  const state = { mode: "", length: "", lesson: 0, history: [], busy: false, controller: null };

  const ykt = {};
  new URLSearchParams(location.search).forEach((v, k) => { ykt[k] = v; });
  if (ykt.userId || ykt.courseId) noticeEl.classList.add("show");

  // 学生标识：雨课堂携参优先；没有就生成本机匿名 ID（只用于按人统计，不含个人信息）
  const STUDENT_ID = (() => {
    const fromYkt = ykt.userId || ykt.user_id;
    if (fromYkt) return String(fromYkt).slice(0, 64);
    let sid = "";
    try { sid = localStorage.getItem("gaori-sid") || ""; } catch { /* 隐私模式 */ }
    if (!sid) {
      sid = "s-" + Math.random().toString(36).slice(2, 10);
      try { localStorage.setItem("gaori-sid", sid); } catch { /* ignore */ }
    }
    return sid;
  })();

  /* ---------- 配置 ---------- */
  fetch(`/api/config?agent=${encodeURIComponent(AGENT_ID)}${location.search.replace(/^\?/, "&")}`)
    .then((r) => r.json())
    .then((c) => {
      document.title = `${c.name}｜${c.tag}`;
      document.documentElement.style.setProperty("--brand", c.color);
      document.documentElement.style.setProperty("--brand-2", c.soft);
      $("#appName").textContent = c.name;
      $("#appTag").textContent = c.tag;
      $("#avatar").textContent = GLYPH[c.id] || "日";
      $("#emptyTitle").textContent = c.greet || "";
      $("#emptyText").textContent = c.id === "read" ? "也可以直接贴一整段课文。" : "";
      inputEl.placeholder = c.id === "speak" ? "用日语回一句，或说“开始”…" : "说点什么…";

      // 模式 chips 插到「模式选择」标签之后
      (c.modes || []).forEach((m, i) => {
        const b = document.createElement("button");
        b.className = "chip" + (i === 0 ? " active" : "");
        b.dataset.mode = m.id;
        b.textContent = m.label;
        modeBar.insertBefore(b, modeBar.querySelector(".toolbar-sep"));
      });
      bindModeChips();

      const box = $("#samples");
      (c.samples || []).forEach((s) => {
        const d = document.createElement("div");
        d.className = "sample";
        d.innerHTML = `<div>${esc(s.t)}</div><span>${esc(s.s || "")}</span>`;
        d.addEventListener("click", () => { inputEl.value = s.t; autoSize(); inputEl.focus(); });
        box.appendChild(d);
      });

      if (c.retrieval) {
        lessonSel.hidden = false;
        (c.lessons || []).forEach((n) => {
          const o = document.createElement("option");
          o.value = String(n);
          o.textContent = `课文：第${n}课`;
          lessonSel.appendChild(o);
        });
      }
    })
    .catch((e) => console.error(e));

  /* ---------- 自适应出题：顶部学情条 ---------- */
  const examBar = document.createElement("div");
  examBar.id = "examBar";
  examBar.style.cssText = "margin:8px 16px 0;padding:8px 12px;border-radius:10px;background:#e6fffb;border:1px solid #99f6e4;color:#0f766e;font-size:12.5px;line-height:1.6;display:none";
  document.querySelector(".app").insertBefore(examBar, messagesEl);

  async function loadExamContext() {
    if (AGENT_ID !== "exam") return;
    try {
      const hasS = /(?:^|[?&])s=/.test(location.search);
      const q = hasS ? location.search : `?student=${encodeURIComponent(STUDENT_ID)}`;
      const r = await fetch(`/api/exam/context${q}`);
      const d = await r.json();
      const label = { grammar: "语法", vocab: "词汇", register: "语体", reading: "阅读", output: "输出", engagement: "投入" };
      if (!d.hasData) {
        examBar.style.display = "block";
        examBar.textContent = "学情：暂无学习记录，先出 N2 基础诊断题；绑定学号后可按你的历史自适应出题。";
        return;
      }
      const weak = (d.weak || []).map((w) => `${label[w.key] || w.label} ${w.value}`).join(" · ");
      const s = d.stats || {};
      examBar.style.display = "block";
      examBar.textContent = `学情：薄弱维度 ${weak || "—"}｜练习正确率 ${s.accuracy == null ? "—" : s.accuracy + "%"}｜近期错题 ${(d.wrong || []).length} 条｜出题会优先覆盖这些考点，并避开最近出过的题`;
    } catch { /* ignore */ }
  }
  loadExamContext();

  /* ---------- 模式 / 长度 ---------- */
  function bindModeChips() {
    modeBar.querySelectorAll(".chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        if (chip.dataset.mode !== undefined) {
          state.mode = chip.dataset.mode;
          modeBar.querySelectorAll("[data-mode]").forEach((c) => c.classList.toggle("active", c === chip));
        } else if (chip.dataset.length !== undefined) {
          state.length = chip.dataset.length;
          modeBar.querySelectorAll("[data-length]").forEach((c) => c.classList.toggle("active", c === chip));
        }
      });
    });
  }
  lessonSel.addEventListener("change", () => { state.lesson = Number(lessonSel.value) || 0; });

  if (new URLSearchParams(location.search).get("demo") === "1") {
    setTimeout(renderDemo, 60);
  }

  /* ---------- 截图演示模式（?demo=1，仅前端渲染，不请求模型） ---------- */
  const DEMO = {
    read: {
      q: "帮我拆一下这句：ボランティアは、この広い意味での「報酬」を与えられることを期待して行動するのだと言える。",
      a: `【译文】可以说，志愿者是怀着“希望得到这种广义上的报酬”的期待而行动的。
【主干】ボランティアは（主语）＋行動するのだ（谓语）＋と言える（外层判断）
【层次】① この広い意味での「報酬」——「での」表示限定范围，修饰「報酬」
② 与えられることを期待して——被动态＋「ことを期待して」构成状语节
③ ～のだと言える——「のだ」把前面整体名词化，再由「と言える」作客观判断
【难点】「与えられる」用被动态，是因为给报酬的是“对方”，志愿者是接受方
【仿写】人は誰しも、自分の努力が正当に評価されることを期待して日々の仕事に励んでいるのだと言えよう。`,
      src: ["第3课·课件"],
    },
    write: {
      q: "第3课读完我写了这段，帮我打分和批改：ボランティアは他人のためだけではなく、自分自身のためでもあると思います。高校時代に地域の清掃活動に参加して、最初は嫌々でしたが、終わったあと不思議と満足感がありました。",
      a: `【总分】72——意思能看懂，但想法各自独立、没有推进，语体偏初级。
【分项】内容 15｜结构 14｜语法 15｜词汇 13｜语体 15
【逐句批改】「自分自身のためでもあると思います」→ 表达单一 → 「～のではないだろうか」
【提分建议】把个人体验挂到课文的「報酬」概念上，删掉空泛评价。
【示范改写】これは金子の言う「報酬」にほかならないのではないだろうか。`,
      src: ["第3课·课件"],
    },
  };
  function renderDemo() {
    const d = DEMO[AGENT_ID];
    if (!d) return;
    const u = document.createElement("div");
    u.className = "msg user";
    u.innerHTML = `<div class="who">你</div><div class="bubble">${esc(d.q)}</div>`;
    const b = document.createElement("div");
    b.className = "msg bot";
    b.innerHTML = `<div class="who">${GLYPH[AGENT_ID] || "日"}</div><div class="bubble">
      <div class="sources"><span class="src">${d.src[0]}</span></div>
      <div class="body">${format(d.a)}</div></div>`;
    emptyEl.style.display = "none";
    messagesEl.appendChild(u);
    messagesEl.appendChild(b);
  }

  /* ---------- 渲染 ---------- */
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function format(text) {
    const out = [];
    for (const raw of text.split("\n")) {
      const line = raw.trimEnd();
      if (!line.trim()) continue;
      const m = line.match(/^【(.+?)】\s*(.*)$/);
      if (m) {
        out.push(`<div class="sec">【${esc(m[1])}】</div>`);
        if (m[2]) out.push(`<div class="p">${esc(m[2])}</div>`);
      } else if (/^[—\-·•]\s?/.test(line) || /^[①-⑩]/.test(line) || /^\d+\./.test(line)) {
        out.push(`<div class="line">${esc(line)}</div>`);
      } else {
        out.push(`<div class="p">${esc(line)}</div>`);
      }
    }
    return out.join("");
  }

  function addUser(text) {
    emptyEl.style.display = "none";
    const el = document.createElement("div");
    el.className = "msg user";
    el.innerHTML = `<div class="who">你</div><div class="bubble">${esc(text).replace(/\n/g, "<br>")}</div>`;
    messagesEl.appendChild(el);
    scrollDown();
  }

  function addBot() {
    const el = document.createElement("div");
    el.className = "msg bot";
    el.innerHTML = `<div class="who">${GLYPH[AGENT_ID] || "日"}</div><div class="bubble"><div class="sources"></div><div class="body typing"></div></div>`;
    messagesEl.appendChild(el);
    scrollDown();
    return el;
  }

  const scrollDown = () => { messagesEl.scrollTop = messagesEl.scrollHeight; };

  function renderSources(el, list) {
    const box = el.querySelector(".sources");
    if (!list || !list.length) return;
    box.innerHTML = list.slice(0, 5)
      .map((s) => `<span class="src">${esc(s.lesson ? `第${s.lesson}课·` : "")}${esc(s.kind)}</span>`)
      .join("");
  }

  // 练习页：选 A/B/C/D → 判题 → 记录对错
  function addAnswerBar(bot, question) {
    const row = document.createElement("div");
    row.className = "actions";
    row.style.gap = "6px";
    ["A", "B", "C", "D"].forEach((opt) => {
      const b = document.createElement("button");
      b.className = "mini";
      b.textContent = opt;
      b.addEventListener("click", async () => {
        row.querySelectorAll("button").forEach((x) => (x.disabled = true));
        b.textContent = `${opt} …`;
        try {
          const r = await fetch("/api/practice/grade", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ question, choice: opt, student: STUDENT_ID }),
          });
          const d = await r.json();
          if (!r.ok) throw new Error(d.error || "判题失败");
          b.textContent = opt;
          const tip = document.createElement("div");
          tip.className = "muted";
          tip.style.marginTop = "6px";
          tip.textContent = `${d.correct ? "✓ 对了" : "✗ 不对"}｜正确答案 ${d.answer || "?"}｜${d.why || ""}`;
          row.appendChild(tip);
        } catch (e) {
          b.textContent = opt;
          const tip = document.createElement("div");
          tip.className = "muted";
          tip.textContent = `判题失败：${e.message}`;
          row.appendChild(tip);
        }
      });
      row.appendChild(b);
    });
    bot.querySelector(".bubble").appendChild(row);
  }

  function addCopy(el, getText) {
    const bar = document.createElement("div");
    bar.className = "actions";
    const btn = document.createElement("button");
    btn.className = "mini";
    btn.textContent = "复制";
    btn.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(getText()); btn.textContent = "已复制"; }
      catch { btn.textContent = "复制失败"; }
      setTimeout(() => (btn.textContent = "复制"), 1200);
    });
    bar.appendChild(btn);
    el.querySelector(".bubble").appendChild(bar);
  }

  /* ---------- 发送 ---------- */
  async function send(text) {
    if (!text.trim() || state.busy) return;
    state.busy = true;
    sendBtn.disabled = true;
    addUser(text);
    inputEl.value = "";
    autoSize();

    const bot = addBot();
    const bodyEl = bot.querySelector(".body");
    let raw = "";

    try {
      state.controller = new AbortController();
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agent: AGENT_ID,
          student: STUDENT_ID,
          message: text,
          history: state.history.slice(-8),
          mode: state.mode,
          length: state.length,
          lesson: state.lesson,
        }),
        signal: state.controller.signal,
      });

      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `请求失败 ${res.status}`);
      }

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
          if (evt.type === "sources") renderSources(bot, evt.sources);
          else if (evt.type === "delta") { raw += evt.text; bodyEl.innerHTML = format(raw); scrollDown(); }
          else if (evt.type === "error") { raw += `\n\n【出错了】${evt.message}`; bodyEl.innerHTML = format(raw); }
        }
      }

      bodyEl.classList.remove("typing");
      bodyEl.innerHTML = format(raw) || `<div class="muted">（没有返回内容）</div>`;
      if (raw.trim()) {
        addCopy(bot, () => raw);
        if (AGENT_ID === "practice") addAnswerBar(bot, raw);
        state.history.push({ role: "user", content: text }, { role: "assistant", content: raw });
      }
    } catch (err) {
      bodyEl.classList.remove("typing");
      bodyEl.innerHTML = format(`【出错了】${err.message || err}\n请稍后重试。`);
    } finally {
      state.busy = false;
      sendBtn.disabled = false;
      state.controller = null;
      scrollDown();
    }
  }

  sendBtn.addEventListener("click", () => send(inputEl.value));
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send(inputEl.value);
    }
  });

  function autoSize() {
    inputEl.style.height = "auto";
    inputEl.style.height = Math.min(inputEl.scrollHeight, 132) + "px";
  }
  inputEl.addEventListener("input", autoSize);
  autoSize();
})();
