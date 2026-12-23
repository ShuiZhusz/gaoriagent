/* 学习画像页：雷达图 + 优势短板 + 就业方向匹配 */
(() => {
  const $ = (s) => document.querySelector(s);
  const DIMS = [
    ["grammar", "语法精确度"],
    ["vocab", "词汇丰富度"],
    ["register", "语体适切"],
    ["reading", "阅读理解"],
    ["output", "输出能力"],
    ["engagement", "学习投入"],
  ];

  const explicitStudent = new URLSearchParams(location.search).get("student") || "";
  let selfId = "";

  async function resolveSelf() {
    if (window.GaoriIdentity && window.GaoriIdentity.ready) {
      try {
        const me = await window.GaoriIdentity.ready;
        if (me) {
          selfId = me.studentNo || me.platformId || "";
          const sub = document.querySelector(".pf-head p");
          if (sub) {
            const who = me.bound
              ? `${me.name}（${me.studentNo}）${me.className ? " · " + me.className : ""}`
              : "尚未绑定身份";
            sub.textContent = `基于「读 / 写 / 练」的学习数据生成；口语数据按约定不入库，故不含口语维度。　当前：${who}`;
          }
        }
      } catch { /* ignore */ }
    }
    if (!selfId) { try { selfId = localStorage.getItem("gaori-sid") || ""; } catch { /* ignore */ } }
    return selfId;
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const color = (v) => (v >= 80 ? "#10b981" : v >= 60 ? "#f59e0b" : "#ef4444");

  /* ---------- 雷达图 ---------- */
  function radar(dims) {
    const size = 340, cx = size / 2, cy = size / 2, R = 96;
    const pts = (v) => {
      const arr = [];
      DIMS.forEach(([id], i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / DIMS.length;
        const r = (R * Math.max(0, Math.min(100, v[i] || 0))) / 100;
        arr.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      });
      return arr;
    };
    const ring = (ratio) => {
      const arr = [];
      for (let i = 0; i < DIMS.length; i += 1) {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / DIMS.length;
        arr.push([cx + R * ratio * Math.cos(a), cy + R * ratio * Math.sin(a)]);
      }
      return arr.map((p) => p.join(",")).join(" ");
    };
    const axis = (i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / DIMS.length;
      return [cx, cy, cx + R * Math.cos(a), cy + R * Math.sin(a)];
    };

    const values = DIMS.map(([id]) => (typeof dims[id] === "number" ? dims[id] : 0));
    const poly = pts(values).map((p) => p.join(",")).join(" ");
    const labels = DIMS.map(([id, label], i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / DIMS.length;
      const x = cx + (R + 30) * Math.cos(a);
      const y = cy + (R + 24) * Math.sin(a);
      const v = dims[id];
      const anchor = Math.abs(Math.cos(a)) < 0.3 ? "middle" : Math.cos(a) > 0 ? "start" : "end";
      return `<text x="${x}" y="${y - 4}" font-size="10.5" fill="#5b6478" text-anchor="${anchor}">${label}</text>
              <text x="${x}" y="${y + 9}" font-size="11" font-weight="700" fill="${v == null ? "#b0b7c6" : color(v)}" text-anchor="${anchor}">${v == null ? "—" : v}</text>`;
    }).join("");

    return `<svg viewBox="0 0 ${size} ${size}" width="100%" height="290">
      ${[0.25, 0.5, 0.75, 1].map((r) => `<polygon points="${ring(r)}" fill="none" stroke="#e6eaf2" stroke-width="1"/>`).join("")}
      ${DIMS.map((_, i) => { const [x1, y1, x2, y2] = axis(i); return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#eef2fa"/>`; }).join("")}
      <polygon points="${poly}" fill="rgba(8,145,178,.16)" stroke="#0891b2" stroke-width="2"/>
      ${pts(values).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="#0891b2"/>`).join("")}
      ${labels}
    </svg>`;
  }

  /* ---------- 渲染 ---------- */
  let currentStudent = "";

  function render(p) {
    currentStudent = p.student;
    const ld = $("#loading"); if (ld) ld.remove();
    $("#main").hidden = false;
    $("#demoBadge").hidden = !p.isDemo;
    $("#who").textContent = p.isDemo
      ? (p.demoName || "")
      : (p.identity ? `${p.identity.name}（${p.identity.studentNo}）${p.identity.className ? " · " + p.identity.className : ""}` : (p.student || ""));

    $("#radar").innerHTML = radar(p.dims);

    const s = p.stats || {};
    $("#stats").innerHTML = [
      ["问答", s.turns ?? 0],
      ["活跃天", s.days ?? 0],
      ["写作", s.writingCount ?? 0],
      ["练习正确率", s.accuracy == null ? "—" : `${s.accuracy}%`],
    ].map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join("");

    const valid = DIMS.filter(([id]) => typeof p.dims[id] === "number");
    if (!valid.length) {
      $("#sw").innerHTML = `<span style="color:var(--ink-3)">还没有足够的学习数据。用几次「读 / 写 / 练」再回来看，画像会自动更新。</span>`;
    } else {
      const sorted = [...valid].sort((a, b) => p.dims[b[0]] - p.dims[a[0]]);
      const top = sorted.slice(0, 2);
      const low = sorted.slice(-2).reverse();
      $("#sw").innerHTML =
        top.map(([id, label]) => `<div>✅ <b>${label} ${p.dims[id]}</b> — 目前最强，可以当作求职时的卖点。</div>`).join("") +
        low.map(([id, label]) => `<div>⚠️ <b>${label} ${p.dims[id]}</b> — 是相对短板，建议优先补。</div>`).join("");
    }

    const dirs = (p.directions || []).slice(0, 4);
    $("#dirs").innerHTML = dirs.length
      ? dirs.map((d) => `
        <div class="dir">
          <div class="dir-top">
            <span class="dir-name">${esc(d.name)}</span>
            <span class="dir-fit" style="color:${color(d.fit)}">${d.fit}%</span>
          </div>
          <div class="fit-bar"><i style="width:${d.fit}%;background:${color(d.fit)}"></i></div>
          <div class="dir-gap">${
            d.gaps && d.gaps.length
              ? "差距：" + d.gaps.map((g) => `${DIMS.find(([id]) => id === g.dim)?.[1]} ${g.now}→${g.need}`).join("、")
              : "各维度已接近该方向要求"
          }</div>
          <div class="dir-gap" style="margin-top:4px">证书参考：${esc((d.certs || []).join("、"))}</div>
          <ol class="dir-actions">${(d.actions || []).map((a) => `<li>${esc(a)}</li>`).join("")}</ol>
        </div>`).join("")
      : `<div style="color:var(--ink-3);font-size:13px">数据不足，无法匹配方向。</div>`;
  }

  /* ---------- AI 生成方向 ---------- */
  function renderAi(data) {
    const box = $("#aiDirs");
    if (!data.directions || !data.directions.length) {
      box.innerHTML = `<span style="color:var(--ink-3)">没能生成，换个说法再试一次。</span>`;
      return;
    }
    box.innerHTML =
      (data.summary ? `<div style="margin-bottom:8px;color:var(--ink-2)">${esc(data.summary)}</div>` : "") +
      data.directions.map((d) => `
        <div class="dir" style="border-style:dashed">
          <div class="dir-top">
            <span class="dir-name">${esc(d.name)}</span>
            <span class="dir-fit" style="color:${color(d.fit)}">${d.fit}%</span>
          </div>
          <div class="fit-bar"><i style="width:${d.fit}%;background:${color(d.fit)}"></i></div>
          <div class="dir-gap">${esc(d.why)}</div>
          ${d.certs && d.certs.length ? `<div class="dir-gap" style="margin-top:4px">证书参考：${esc(d.certs.join("、"))}</div>` : ""}
          <ol class="dir-actions">${(d.actions || []).map((a) => `<li>${esc(a)}</li>`).join("")}</ol>
        </div>`).join("");
  }

  $("#genAi").addEventListener("click", async () => {
    if (!currentStudent) return;
    const btn = $("#genAi");
    btn.disabled = true;
    btn.textContent = "生成中…";
    $("#aiDirs").innerHTML = `<span style="color:var(--ink-3)">正在根据你的数据生成…（约 5–10 秒）</span>`;
    try {
      const r = await fetch("/api/profile/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ student: currentStudent, refresh: true }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "生成失败");
      renderAi(d);
    } catch (e) {
      $("#aiDirs").innerHTML = `<span style="color:#dc2626">${esc(e.message)}</span>`;
    } finally {
      btn.disabled = false;
      btn.textContent = "重新生成";
    }
  });


  /* ---------- 教师端：全班画像总览 ---------- */
  const ADMIN_TOKEN_KEY = "gaori-admin-token";

  async function getAdminToken() {
    let t = "";
    try { t = sessionStorage.getItem(ADMIN_TOKEN_KEY) || ""; } catch { /* ignore */ }
    while (!t) {
      const pass = prompt("请输入教师后台密码：");
      if (pass === null) return "";
      const r = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user: "admin", pass }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { alert(d.error || "登录失败"); continue; }
      t = d.token;
      try { sessionStorage.setItem(ADMIN_TOKEN_KEY, t); } catch { /* ignore */ }
    }
    return t;
  }

  function renderTeacher(list) {
    if (!list || !list.length) {
      $("#teacherBody").innerHTML = `<div style="color:var(--ink-3);font-size:13px">还没有学生画像数据。学生用过智能体并绑定学号后会出现在这里。</div>`;
      return;
    }
    const dimCell = (d) => DIMS.map(([id, label]) =>
      `<span style="white-space:nowrap;font-size:11.5px;margin-right:6px;color:${typeof d[id] === "number" ? "#1b2333" : "#b0b7c6"}">${label.slice(0, 2)} ${typeof d[id] === "number" ? d[id] : "—"}</span>`
    ).join("");
    $("#teacherBody").innerHTML =
      `<table style="width:100%;border-collapse:collapse;font-size:12.5px">
        <thead><tr>
          <th style="text-align:left;padding:6px 8px;border-bottom:1px solid #eef2fa">学生</th>
          <th style="text-align:left;padding:6px 8px;border-bottom:1px solid #eef2fa">班级</th>
          <th style="text-align:left;padding:6px 8px;border-bottom:1px solid #eef2fa">六维</th>
          <th style="text-align:left;padding:6px 8px;border-bottom:1px solid #eef2fa">问答</th>
          <th style="text-align:left;padding:6px 8px;border-bottom:1px solid #eef2fa">首选方向</th>
        </tr></thead><tbody>` +
      list.map((s) => `<tr>
        <td style="padding:6px 8px;border-bottom:1px solid #f0f3f9;white-space:nowrap">
          ${s.name ? `<b>${esc(s.name)}</b> ` : ""}<span style="color:#5b6478">${esc(s.student)}</span>
        </td>
        <td style="padding:6px 8px;border-bottom:1px solid #f0f3f9;white-space:nowrap">${esc(s.className || "—")}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #f0f3f9">${dimCell(s.dims || {})}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #f0f3f9">${s.stats?.turns ?? 0}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #f0f3f9;white-space:nowrap">${s.top ? `${esc(s.top.name)} ${s.top.fit}%` : "—"}
          <button class="mini" data-view-student="${esc(s.student)}" style="margin-left:6px">查看</button></td>
      </tr>`).join("") + `</tbody></table>`;
    $("#teacherBody").querySelectorAll("[data-view-student]").forEach((b) => {
      b.addEventListener("click", () => {
        load(b.dataset.viewStudent);
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });
  }

  $("#teacherBtn").addEventListener("click", async () => {
    const panel = $("#teacherPanel");
    if (!panel.hidden) { panel.hidden = true; return; }
    let token = await getAdminToken();
    if (!token) return;
    let r = await fetch("/api/admin/profiles", { headers: { Authorization: "Bearer " + token } });
    if (r.status === 401) {
      try { sessionStorage.removeItem(ADMIN_TOKEN_KEY); } catch { /* ignore */ }
      token = await getAdminToken();
      if (!token) return;
      r = await fetch("/api/admin/profiles", { headers: { Authorization: "Bearer " + token } });
    }
    if (!r.ok) { alert("读取失败：" + r.status); return; }
    const d = await r.json();
    renderTeacher(d.students || []);
    panel.hidden = false;
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  $("#teacherClose").addEventListener("click", () => { $("#teacherPanel").hidden = true; });

  /* ---------- 示例学生 ---------- */
  fetch("/api/profile/demo")
    .then((r) => r.json())
    .then((d) => {
      const row = $("#demoRow");
      const mine = document.createElement("button");
      mine.className = "chip";
      mine.textContent = "我的画像";
      mine.addEventListener("click", () => {
        document.querySelectorAll("#demoRow .chip").forEach((c) => c.classList.toggle("active", c === mine));
        if (selfId) load(selfId);
      });
      row.appendChild(mine);
      Object.entries(d.students || {}).forEach(([id, name]) => {
        const b = document.createElement("button");
        b.className = "chip";
        b.textContent = name;
        b.addEventListener("click", () => {
          document.querySelectorAll("#demoRow .chip").forEach((c) => c.classList.toggle("active", c === b));
          load(id);
        });
        row.appendChild(b);
      });
    })
    .catch(() => {});

  async function load(sid) {
    const l2 = $("#loading"); if (l2) { l2.hidden = false; }
    $("#main").hidden = true;
    try {
      const extra = location.search ? "&" + location.search.slice(1) : "";
      let adminTok = "";
      try { adminTok = sessionStorage.getItem("gaori-admin-token") || ""; } catch { /* ignore */ }
      const r = await fetch(`/api/profile?student=${encodeURIComponent(sid)}${extra}`, {
        headers: adminTok ? { Authorization: "Bearer " + adminTok } : {},
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || `请求失败 ${r.status}`);
      render(data);
    } catch (e) {
      $("#loading").hidden = false;
      $("#loading").innerHTML = `<span style="color:#dc2626">${esc(e.message)}</span>`;
    }
  }

  (async () => {
    await resolveSelf();
    if (explicitStudent) { load(explicitStudent); return; }
    if (selfId) { load(selfId); return; }
    $("#loading").hidden = false;
    $("#loading").innerHTML = '没有识别到学生标识。可以先点上面的示例学生看效果，或从雨课堂带参进入。';
  })();
})();
