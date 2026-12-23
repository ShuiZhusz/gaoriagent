// 管理端：登录令牌 + 问答记录统计（只统计 读/写/练，说 不记录）

import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

export const RECORDED_AGENTS = ["read", "write", "practice"];

// 生产环境不允许有"默认密码"：未配置时启动即生成随机密码，并打印到服务日志（仅机器主人可见）
const USER = process.env.ADMIN_USER || "admin";
const PASS = (() => {
  const fromEnv = process.env.ADMIN_PASS;
  if (fromEnv && fromEnv.length >= 8) return fromEnv;
  const generated = crypto.randomBytes(9).toString("base64url");
  console.warn(
    `[admin] 未配置 ADMIN_PASS（或长度不足 8 位），本次运行使用随机密码：${generated}` +
      `\n[admin] 请把它写进 .env 后重启，否则重启后密码会变。`,
  );
  return generated;
})();

const SECRET = (() => {
  const fromEnv = process.env.ADMIN_SECRET;
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  const generated = crypto.randomBytes(32).toString("hex");
  console.warn("[admin] 未配置 ADMIN_SECRET，本次运行使用随机密钥（重启后旧令牌全部失效）。");
  return generated;
})();

const TTL_MS = 12 * 60 * 60 * 1000;

function digest(s) {
  return crypto.createHash("sha256").update(String(s), "utf8").digest();
}

function sign(payload) {
  return crypto.createHmac("sha256", SECRET).update(payload).digest("hex").slice(0, 32);
}

export function login(user, pass) {
  // 定长比较，避免时序侧信道
  const userOk = crypto.timingSafeEqual(digest(user), digest(USER));
  const passOk = crypto.timingSafeEqual(digest(pass), digest(PASS));
  if (!userOk || !passOk) return null;
  const exp = Date.now() + TTL_MS;
  const body = Buffer.from(JSON.stringify({ u: USER, exp })).toString("base64url");
  return `${body}.${sign(`${USER}.${exp}`)}`;
}

export function verify(token) {
  try {
    const [body, sig] = String(token).split(".");
    if (!body || !sig) return null;
    const { u, exp } = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!u || !exp || Date.now() > exp) return null;
    const good = sign(`${u}.${exp}`);
    const a = Buffer.from(sig);
    const b = Buffer.from(good);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return u;
  } catch {
    return null;
  }
}

async function readLines(file) {
  try {
    const text = await fsp.readFile(file, "utf8");
    return text
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function dayKey(iso) {
  return String(iso || "").slice(0, 10);
}

export async function collectStats(dataDir, { days = 14 } = {}) {
  const byAgent = { read: 0, write: 0, practice: 0 };
  const students = new Map();
  const perDay = new Map();
  const recent = [];
  let total = 0;
  let msSum = 0;
  let msCount = 0;
  let errors = 0;
  let today = 0;
  const todayKey = dayKey(new Date().toISOString());

  for (const agent of RECORDED_AGENTS) {
    const rows = await readLines(path.join(dataDir, `logs-${agent}.jsonl`));
    for (const r of rows) {
      total += 1;
      byAgent[agent] += 1;
      if (r.error) errors += 1;
      if (Number.isFinite(r.ms)) {
        msSum += r.ms;
        msCount += 1;
      }
      const d = dayKey(r.ts);
      perDay.set(d, (perDay.get(d) || 0) + 1);
      if (d === todayKey) today += 1;

      const sid = r.ykt?.userId || r.student || "匿名";
      const st = students.get(sid) || {
        student: sid,
        read: 0,
        write: 0,
        practice: 0,
        total: 0,
        first: r.ts,
        last: r.ts,
      };
      st[agent] += 1;
      st.total += 1;
      if (r.ts < st.first) st.first = r.ts;
      if (r.ts > st.last) st.last = r.ts;
      students.set(sid, st);

      recent.push({
        ts: r.ts,
        agent,
        student: sid,
        mode: r.mode || "",
        lesson: r.lesson || 0,
        question: r.question || "",
        ms: r.ms || 0,
        chars: r.chars || 0,
        error: r.error || "",
      });
    }
  }

  recent.sort((a, b) => String(b.ts).localeCompare(String(a.ts)));

  const dayList = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i -= 1) {
    const dt = new Date(now.getTime() - i * 86400000);
    const k = dt.toISOString().slice(0, 10);
    dayList.push({ day: k, count: perDay.get(k) || 0 });
  }

  return {
    summary: {
      total,
      students: students.size,
      avgMs: msCount ? Math.round(msSum / msCount) : 0,
      today,
      errors,
    },
    byAgent,
    byDay: dayList,
    students: [...students.values()].sort((a, b) => b.total - a.total).slice(0, 200),
    recent: recent.slice(0, 200),
  };
}

// CSV 公式注入防护：Excel/WPS 对以 = + - @ 或制表符开头的单元格会当成公式。
// 去掉前导空白后检查，命中则前置单引号，再做双引号转义。
function csvCell(value) {
  let v = String(value ?? "").replace(/\r?\n/g, " ");
  if (/^[\s]*[=+\-@\t\r]/.test(v)) v = "'" + v;
  return `"${v.replace(/"/g, '""')}"`;
}

export async function exportCsv(dataDir) {
  const rows = [];
  rows.push(["时间", "学生", "智能体", "模式", "课文", "问题", "耗时ms", "字数", "错误"].join(","));
  for (const agent of RECORDED_AGENTS) {
    for (const r of await readLines(path.join(dataDir, `logs-${agent}.jsonl`))) {
      const cells = [
        r.ts || "",
        r.ykt?.userId || r.student || "匿名",
        agent,
        r.mode || "",
        r.lesson || "",
        (r.question || "").replace(/[\r\n,]/g, " "),
        r.ms || "",
        r.chars || "",
        (r.error || "").replace(/[\r\n,]/g, " "),
      ];
      rows.push(cells.map(csvCell).join(","));
    }
  }
  return "\ufeff" + rows.join("\n");
}
