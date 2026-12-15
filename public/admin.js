/* 管理端：登录 + 问答统计（只读 读/写/练） */
(() => {
  const $ = (s) => document.querySelector(s);
  const TOKEN_KEY = "gaori-admin-token";
  let token = sessionStorage.getItem(TOKEN_KEY) || "";

  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const AGENT_NAME = { read: "高日·读", write: "高日·写", practice: "高日·练" };
  const AGENT_COLOR = { read: "#2563eb", write: "#059669", practice: "#d97706" };

  function showDash(on) {
    $("#loginView").hidden = on;
    $("#dashView").hidden = !on;
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${token}` } });
    if (res.status === 401) {
      sessionStorage.removeItem(TOKEN_KEY);
      token = "";
      showDash(false);
      throw new Error("登录已过期，请重新登录");
    }
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `请求失败 ${res.status}`);
    return res;
  }

  async function load() {
    const data = await (await api("/api/admin/stats")).json();
    render(data);
    await loadRoster();
    showDash(true);
  }

  let rosterData = { classes: [], students: [] };

  async function loadRoster() {
    try {
      rosterData = await (await api("/api/admin/roster")).json();
      renderRoster();
    } catch (e) {
      const t = $("#roster");
      if (t) t.innerHTML = `<tbody><tr><td class="muted">${esc(e.message)}</td></tr></tbody>`;
    }
  }

  function renderRoster() {
    const cls = rosterData.classes || [];
    const students = rosterData.students || [];
    const className = (id) => (cls.find((x) => x.id === id) || {}).name || "—";

    // 班级表
    if (!cls.length) {
      $("#classes").innerHTML = `<tbody><tr><td class="muted">还没有班级。先在上面新增一个。</td></tr></tbody>`;
    } else {
      $("#classes").innerHTML =
        `<thead><tr><th>班级</th><th>人数</th><th>创建时间</th><th>操作</th></tr></thead><tbody>` +
        cls.map((c2) => `<tr><td>${esc(c2.name)}</td><td>${c2.studentCount || 0}</td>
          <td class="muted">${new Date(c2.createdAt).toLocaleDateString("zh-CN")}</td>
          <td><button class="mini" data-rename-class="${esc(c2.id)}">改名</button>
              <button class="mini" data-del-class="${esc(c2.id)}">删除</button></td></tr>`).join("") +
        `</tbody>`;
    }
    $("#classes").querySelectorAll("[data-rename-class]").forEach((b) => {
      b.addEventListener("click", async () => {
        const id = b.dataset.renameClass;
        const cur = (rosterData.classes.find((x) => x.id === id) || {}).name || "";
        const name = prompt("新的班级名称：", cur);
        if (!name) return;
        try { await api("/api/admin/classes/rename", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, name }) }); await loadRoster(); }
        catch (e) { alert(e.message); }
      });
    });
    $("#classes").querySelectorAll("[data-del-class]").forEach((b) => {
      b.addEventListener("click", async () => {
        if (!confirm("删除这个班级？班里学生的班级会清空，学习记录不受影响。")) return;
        try { await api("/api/admin/classes/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: b.dataset.delClass }) }); await loadRoster(); await load(); }
        catch (e) { alert(e.message); }
      });
    });

    // 学生表
    if (!students.length) {
      $("#roster").innerHTML = `<tbody><tr><td class="muted">还没有学生。可以批量导入，或等学生自己填写学号姓名。</td></tr></tbody>`;
    } else {
      $("#roster").innerHTML =
        `<thead><tr><th>学号</th><th>姓名</th><th>班级</th><th>平台ID</th><th>问答</th><th>最近活跃</th><th>操作</th></tr></thead><tbody>` +
        students.map((s) => `<tr>
          <td>${esc(s.studentNo)}</td><td>${esc(s.name)}</td><td>${esc(className(s.classId))}</td>
          <td class="muted" style="font-size:11.5px">${s.platformId ? esc(s.platformId) : "未绑定"}</td>
          <td>${s.turns || 0}</td>
          <td class="muted">${s.lastActive ? new Date(s.lastActive).toLocaleString("zh-CN") : "—"}</td>
          <td><button class="mini" data-bind-student="${esc(s.studentNo)}">${s.platformId ? "解绑" : "绑定"}</button>
              <button class="mini" data-del-student="${esc(s.studentNo)}">删除</button></td></tr>`).join("") +
        `</tbody>`;
    }
    $("#roster").querySelectorAll("[data-bind-student]").forEach((b) => {
      b.addEventListener("click", async () => {
        const no = b.dataset.bindStudent;
        const rec = rosterData.students.find((x) => x.studentNo === no);
        if (rec && rec.platformId) {
          if (!confirm(`解绑平台ID「${rec.platformId}」？之后该学生需要重新填写学号姓名。`)) return;
          try { await api("/api/admin/students/unbind", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ platformId: rec.platformId }) }); await loadRoster(); }
          catch (e) { alert(e.message); }
        } else {
          const pid = prompt("输入要绑定的平台ID（雨课堂 userId 或学生页面里的 s-xxxxxxxx）：", "");
          if (!pid) return;
          try {
            await api("/api/admin/students", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ studentNo: no, name: rec.name, classId: rec.classId || "", platformId: pid.trim() }) });
            await loadRoster();
          } catch (e) { alert(e.message); }
        }
      });
    });
    $("#roster").querySelectorAll("[data-del-student]").forEach((b) => {
      b.addEventListener("click", async () => {
        if (!confirm(`删除学生「${b.dataset.delStudent}」的名单记录？学习记录保留。`)) return;
        try { await api("/api/admin/students/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ studentNo: b.dataset.delStudent }) }); await loadRoster(); }
        catch (e) { alert(e.message); }
      });
    });
  }

  $("#addClassBtn").addEventListener("click", async () => {
    const name = $("#newClass").value.trim();
    if (!name) return;
    try {
      await api("/api/admin/classes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      $("#newClass").value = "";
      await loadRoster();
    } catch (e) { alert(e.message); }
  });

  $("#importBtn").addEventListener("click", async () => {
    const text = $("#rosterText").value.trim();
    if (!text) return;
    $("#importMsg").textContent = "导入中…";
    try {
      const r = await api("/api/admin/roster/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      const d = await r.json();
      $("#importMsg").textContent = `新增 ${d.added}，更新 ${d.updated}，新建班级 ${d.newClasses}${d.errors && d.errors.length ? "；" + d.errors.length + " 行格式有误" : ""}`;
      $("#rosterText").value = "";
      await loadRoster();
    } catch (e) { $("#importMsg").textContent = e.message; }
  });

  function render(d) {
    const s = d.summary;
    $("#updated").textContent = `更新于 ${new Date().toLocaleString("zh-CN")} · 共 ${s.total} 条`;
    $("#tiles").innerHTML = [
      ["总问答", s.total],
      ["参与学生", s.students],
      ["平均响应", `${(s.avgMs / 1000).toFixed(1)}s`],
      ["今日问答", s.today],
    ].map(([k, v]) => `<div class="tile"><div class="k">${k}</div><div class="v">${v}</div></div>`).join("");

    const maxA = Math.max(1, ...Object.values(d.byAgent));
    $("#agentBars").innerHTML = ["read", "write", "practice"].map((id) => {
      const v = d.byAgent[id] || 0;
      return `<div class="bar-row"><span>${AGENT_NAME[id]}</span>
        <span class="bar"><i style="width:${(v / maxA) * 100}%;background:${AGENT_COLOR[id]}"></i></span>
        <span style="text-align:right">${v}</span></div>`;
    }).join("");

    const maxD = Math.max(1, ...d.byDay.map((x) => x.count));
    $("#days").innerHTML = d.byDay.map((x) => `
      <div class="day" title="${x.day}：${x.count} 条">
        <i style="height:${Math.max(2, (x.count / maxD) * 78)}px"></i>
        <span>${x.day.slice(5)}</span>
      </div>`).join("");

    $("#students").innerHTML = d.students.length
      ? `<thead><tr><th>学生标识</th><th>姓名</th><th>班级</th><th>读</th><th>写</th><th>练</th><th>合计</th><th>最近活跃</th></tr></thead><tbody>` +
        d.students.map((st) => `<tr>
          <td>${esc(st.student)}</td><td>${esc(st.name || "—")}</td><td>${esc(st.className || "—")}</td>
          <td>${st.read || 0}</td><td>${st.write || 0}</td><td>${st.practice || 0}</td>
          <td><b>${st.total}</b></td><td class="muted">${new Date(st.last).toLocaleString("zh-CN")}</td></tr>`).join("") +
        "</tbody>"
      : `<tbody><tr><td class="muted">还没有记录。学生用一次「读/写/练」就会出现在这里。</td></tr></tbody>`;

    $("#recent").innerHTML = d.recent.length
      ? `<thead><tr><th>时间</th><th>学生</th><th>智能体</th><th>问题</th><th>耗时</th></tr></thead><tbody>` +
        d.recent.map((r) => `<tr>
          <td class="muted" style="white-space:nowrap">${new Date(r.ts).toLocaleString("zh-CN")}</td>
          <td>${esc(r.student)}</td>
          <td><span class="tag ${r.agent}">${AGENT_NAME[r.agent] || r.agent}</span></td>
          <td class="q" title="${esc(r.question)}">${esc(r.question)}${r.error ? ' <span style="color:#dc2626">[错误]</span>' : ""}</td>
          <td class="muted">${(r.ms / 1000).toFixed(1)}s</td></tr>`).join("") +
        "</tbody>"
      : `<tbody><tr><td class="muted">暂无记录。</td></tr></tbody>`;
  }

  $("#loginBtn").addEventListener("click", async () => {
    $("#err").textContent = "";
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user: $("#u").value.trim(), pass: $("#p").value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "登录失败");
      token = data.token;
      sessionStorage.setItem(TOKEN_KEY, token);
      await load();
    } catch (e) {
      $("#err").textContent = e.message;
    }
  });
  $("#p").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#loginBtn").click(); });

  $("#logoutBtn").addEventListener("click", () => {
    sessionStorage.removeItem(TOKEN_KEY);
    token = "";
    showDash(false);
  });

  $("#exportBtn").addEventListener("click", async () => {
    try {
      const res = await api("/api/admin/export.csv");
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `gaori-records-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      alert(e.message);
    }
  });

  if (token) load().catch(() => showDash(false));
})();
