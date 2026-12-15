/* 身份绑定：把匿名/平台 ID 与学号、姓名、班级对应起来。
 * 每个页面引入即可：window.GaoriIdentity = { ready, me, refresh, open } */
(() => {
  const q = new URLSearchParams(location.search);
  let sid = q.get("student") || "";
  if (!sid) {
    try { sid = localStorage.getItem("gaori-sid") || ""; } catch { /* ignore */ }
  }
  if (!sid) {
    sid = "s-" + Math.random().toString(36).slice(2, 10);
    try { localStorage.setItem("gaori-sid", sid); } catch { /* ignore */ }
  }
  const carry = location.search && location.search !== "?" ? "&" + location.search.slice(1) : "";

  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  let me = null;

  async function refresh() {
    try {
      const r = await fetch(`/api/me?sid=${encodeURIComponent(sid)}${carry}`);
      me = await r.json();
    } catch { me = null; }
    updatePill();
    return me;
  }

  let pill = null;
  function updatePill() {
    if (!me) return;
    if (!pill) {
      pill = document.createElement("button");
      pill.id = "idPill";
      pill.style.cssText =
        "position:fixed;right:14px;bottom:14px;z-index:80;border:0;border-radius:999px;padding:9px 14px;" +
        "font-size:12.5px;font-weight:600;cursor:pointer;box-shadow:0 6px 18px rgba(24,39,75,.18);" +
        "font-family:inherit;background:#2563eb;color:#fff;";
      pill.addEventListener("click", openModal);
      document.body.appendChild(pill);
    }
    if (me.bound) {
      pill.style.display = "none";
    } else {
      pill.style.display = "";
      pill.textContent = "身份未绑定 · 点此填写学号姓名";
    }
  }

  function openModal() {
    if (!me) return;
    if (document.getElementById("idModal")) return;
    const wrap = document.createElement("div");
    wrap.id = "idModal";
    wrap.style.cssText =
      "position:fixed;inset:0;z-index:90;background:rgba(16,24,40,.45);display:grid;place-items:center;padding:16px;";
    const classes = me.classes || [];
    const opts = classes.length
      ? classes.map((c) => `<option value="${esc(c.id)}"${c.id === me.classId ? " selected" : ""}>${esc(c.name)}</option>`).join("")
      : `<option value="">（老师还没建班级）</option>`;
    wrap.innerHTML = `
      <div style="width:100%;max-width:380px;background:#fff;border-radius:16px;padding:18px;box-shadow:0 20px 50px rgba(16,24,40,.25);color:#1b2333;font-size:13px;line-height:1.6">
        <div style="font-size:15px;font-weight:700;margin-bottom:4px">填写学号与姓名</div>
        <div style="font-size:12px;color:#8b93a7;margin-bottom:12px">用于把你在各智能体里的学习记录归到你名下，只有任课教师可见。</div>
        <label style="display:block;margin-bottom:10px">学号
          <input id="idNo" value="${esc(me.studentNo || "")}" placeholder="如 2026001" style="width:100%;margin-top:4px;padding:9px 10px;border:1px solid #e6eaf2;border-radius:10px;font:inherit;outline:none">
        </label>
        <label style="display:block;margin-bottom:10px">姓名
          <input id="idName" value="${esc(me.name || "")}" placeholder="真实姓名" style="width:100%;margin-top:4px;padding:9px 10px;border:1px solid #e6eaf2;border-radius:10px;font:inherit;outline:none">
        </label>
        <label style="display:block;margin-bottom:10px">班级
          <select id="idClass" style="width:100%;margin-top:4px;padding:9px 10px;border:1px solid #e6eaf2;border-radius:10px;font:inherit;background:#fff;outline:none">${opts}</select>
        </label>
        <div id="idErr" style="color:#dc2626;font-size:12px;min-height:18px"></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px">
          <button id="idCancel" style="border:1px solid #e6eaf2;background:#fff;border-radius:10px;padding:8px 14px;font:inherit;cursor:pointer">稍后再说</button>
          <button id="idSave" style="border:0;background:#2563eb;color:#fff;border-radius:10px;padding:8px 16px;font:inherit;font-weight:600;cursor:pointer">保存</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.addEventListener("click", (e) => { if (e.target === wrap) close(); });
    wrap.querySelector("#idCancel").addEventListener("click", close);
    wrap.querySelector("#idSave").addEventListener("click", async () => {
      const studentNo = wrap.querySelector("#idNo").value.trim();
      const name = wrap.querySelector("#idName").value.trim();
      const classId = wrap.querySelector("#idClass").value;
      const err = wrap.querySelector("#idErr");
      err.textContent = "";
      if (!studentNo || !name) { err.textContent = "学号和姓名都要填"; return; }
      const btn = wrap.querySelector("#idSave");
      btn.disabled = true;
      btn.textContent = "保存中…";
      try {
        const r = await fetch("/api/me/bind", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sid, studentNo, name, classId }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "保存失败");
        close();
        location.reload();
      } catch (e) {
        err.textContent = e.message;
        btn.disabled = false;
        btn.textContent = "保存";
      }
    });
    wrap.querySelector("#idNo").focus();
  }

  // 站内“返回首页”链接也带上 ?s=，避免雨课堂身份丢失
  const patchLinks = () => {
    if (!location.search) return;
    document.querySelectorAll('a[href="/"], a[href="/index.html"]').forEach((a) => { a.href = "/" + location.search; });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", patchLinks);
  else patchLinks();

  const ready = refresh();

  window.GaoriIdentity = {
    sid,
    get me() { return me; },
    ready,
    refresh,
    open: openModal,
  };
})();
