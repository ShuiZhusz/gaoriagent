// 高日智能体矩阵 —— 零依赖 Node 服务
// 一台服务器，四个入口：
//   /            导航页（四个智能体）
//   /read/       高日·读   长句拆解 / 课文精读 / 语法速查
//   /write/      高日·写   中译日 / 批改 / 敬语改写
//   /practice/   高日·练   按点出题 / 组卷 / 错题同类
//   /speak/      高日·说   角色扮演 / 敬语口语 / 逐轮纠错
//
// API：
//   GET  /healthz
//   GET  /api/config?agent=read
//   POST /api/search   {q, topK, lesson}
//   POST /api/chat     {agent, message, history, mode, lesson, length}  → SSE
//   GET  /api/ykt/sso   雨课堂单点登录预留位

import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Retriever, detectLesson } from "./retrieval.mjs";
import { buildMessages } from "./prompt.mjs";
import { streamChat, providerInfo } from "./providers.mjs";
import { AGENTS, AGENT_LIST } from "./agents.mjs";
import { login as adminLogin, verify as adminVerify, collectStats, exportCsv } from "./admin.mjs";
import { handleParams as yktHandle, yktConfigured } from "./ykt.mjs";
import {
  classesForClient, loadClasses, loadStudents, findByIdentity, display, listStudentsWithStats,
  addClass, renameClass, removeClass, bindStudent, unbindByPlatform, removeStudent,
  upsertStudent, importRoster,
} from "./roster.mjs";
import { appendEvent, parseWritingScore, profileFor, demoNames, recentEvents, appendAsked, recentAsked } from "./profile.mjs";
import { SCENARIOS, scenarioById, simSystem } from "./scenarios.mjs";
import { transcribe, voiceInfo } from "./voice/index.mjs";
import crypto from "node:crypto";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const DATA = path.join(ROOT, "data");
const PORT = Number(process.env.PORT || 8899);
const HOST = process.env.HOST || "0.0.0.0";
const RL_PER_MIN = Number(process.env.RATE_LIMIT || 60);
const HTTPS_ENABLED = Boolean(
  process.env.SSL_KEY && process.env.SSL_CERT &&
  fs.existsSync(process.env.SSL_KEY) && fs.existsSync(process.env.SSL_CERT),
);
const YKT_STRICT = process.env.YKT_STRICT === "1";
const YKT_COOKIE = "gaori_ykt";
const YKT_SESSION_TTL = 24 * 60 * 60; // 秒：从雨课堂有效参数进入一次，签发一天会话
const YKT_SESSION_SECRET =
  process.env.SESSION_SECRET || process.env.ADMIN_SECRET || process.env.YKT_SECRET_KEY || crypto.randomBytes(32).toString("hex");


const DIM_LABEL = { grammar: "语法精确度", vocab: "词汇丰富度", register: "语体适切", reading: "阅读理解", output: "输出能力", engagement: "学习投入" };

// 给「智适应出题」准备学情：画像 + 近期错题 + 最近出过的题（读自持久化 events，天然记忆）
function examContextInfo(ident, studentNo) {
  const aliases = ident && ident.platformId ? [ident.platformId] : [];
  const prof = profileFor(studentNo, { aliases });
  const recent = recentEvents(studentNo, { aliases, limit: 40, types: ["practice"] });
  const wrong = recent.filter((e) => e.correct === false).slice(0, 8);
  const asked = recent.filter((e) => e.topic).slice(0, 8);
  const dims = prof.dims || {};
  const valuedAll = Object.entries(dims)
    .filter(([, v]) => typeof v === "number")
    .sort((a, b) => a[1] - b[1])
    .map(([k, v]) => ({ key: k, label: DIM_LABEL[k] || k, value: v }));
  // 出题只针对可训练的能力维度：engagement（投入）不参与
  const valued = valuedAll.filter((x) => x.key !== "engagement");
  const askedLog = recentAsked(studentNo, { aliases, limit: 8 });
  return {
    hasData: valued.length > 0 || recent.length > 0,
    student: studentNo,
    dims,
    stats: prof.stats || {},
    weak: (valued.length ? valued : valuedAll).slice(0, 3),
    wrong: wrong.map((e) => ({ ts: e.ts, topic: String(e.topic || "").replace(/\s+/g, " ").slice(0, 120) })),
    asked: [...askedLog.map((e) => ({ ts: e.ts, topic: String(e.topic || "") })),
             ...asked.map((e) => ({ ts: e.ts, topic: String(e.topic || "").replace(/\s+/g, " ").slice(0, 100) }))]
      .slice(0, 8),
  };
}

function examContextText(info) {
  if (!info.hasData) {
    return `# 学情
该生暂无学习记录（或尚未绑定学号）。本次按 N2 出 3 道基础语法选择题，开头提示“先摸底，做完后会更新学情”，并提醒绑定身份后可获得更准的智适应出题。`;
  }
  const lines = ["# 学情（系统根据该生已记录的学习数据自动生成；这是出题依据，不要原样复述后台字段）"];
  lines.push("六维：" + Object.entries(info.dims).map(([k, v]) => `${DIM_LABEL[k] || k} ${typeof v === "number" ? v : "—"}`).join("、"));
  const s = info.stats || {};
  lines.push(`统计：问答 ${s.turns ?? 0} 次，活跃 ${s.days ?? 0} 天，练习正确率 ${s.accuracy == null ? "—" : s.accuracy + "%"}，写作均分 ${s.writingAvg == null ? "—" : s.writingAvg}`);
  if (info.weak.length) lines.push("薄弱维度（数值越低越需要练，出题优先覆盖）：" + info.weak.map((w) => `${w.label} ${w.value}`).join("、"));
  if (info.wrong.length) lines.push("近期错题（优先出同类考点）:\n" + info.wrong.map((w) => "- " + w.topic).join("\n"));
  if (info.asked.length) lines.push("最近出过的题（避免重复这些题干，换新句子）:\n" + info.asked.map((w) => "- " + w.topic).join("\n"));
  lines.push("# 智适应出题要求\n- 每道题前标一行【针对：维度/考点】\n- 不要重复上面列出的已出题干；换语境、换选项顺序\n- 数据项少于 3 个时先出 3 道 N2 语法诊断题并说明“先摸底”\n- 结尾一句话说明本次出题依据；答案与解析仍放最后，用「—— 答案 ——」隔开");
  return lines.join("\n");
}

// ---------- 知识库 ----------
const corpusPath = path.join(DATA, "corpus.json");
if (!fs.existsSync(corpusPath)) {
  console.error(`缺少知识库：${corpusPath}\n先运行 python scripts/build_kb.py`);
  process.exit(1);
}
const corpus = JSON.parse(fs.readFileSync(corpusPath, "utf8"));
const retriever = new Retriever(corpus.items);
console.log(`知识库就绪：${corpus.items.length} 个片段`);
console.log(`智能体：${AGENT_LIST.map((a) => `/${a.id}/`).join("  ")}`);

// ---------- 语音 ----------
console.log(`语音：${voiceInfo().provider}${voiceInfo().ready ? "" : "（未配置密钥，演示模式）"}`);

// 去掉 WAV 头，得到裸 PCM（腾讯云 16k_ja 要求 16k/16bit/mono）
function wavToPcm(buf) {
  if (buf.length > 44 && buf.toString("ascii", 0, 4) === "RIFF") {
    const idx = buf.indexOf("data", 12, "ascii");
    if (idx > 0) return buf.subarray(idx + 8);
  }
  return buf;
}

// ---------- 小工具 ----------
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
};

const aiDirCache = new Map(); // 画像 AI 推荐缓存（模块级，否则每个请求都新建）
const rl = new Map();         // 通用限流：ip → {count, resetAt}
function rateLimited(ip) {
  const now = Date.now();
  const rec = rl.get(ip);
  if (!rec || now > rec.resetAt) {
    rl.set(ip, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  rec.count += 1;
  return rec.count > RL_PER_MIN;
}

// 每 5 分钟清一次过期限流记录，避免 Map 只增不减
setInterval(() => {
  const now = Date.now();
  for (const [ip, rec] of rl) if (now > rec.resetAt) rl.delete(ip);
}, 5 * 60 * 1000).unref();

// 登录接口单独更严的限流：每分钟最多 8 次
const loginRl = new Map();
function loginLimited(ip) {
  const now = Date.now();
  const rec = loginRl.get(ip);
  if (!rec || now > rec.resetAt) {
    loginRl.set(ip, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  rec.count += 1;
  return rec.count > 8;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, rec] of loginRl) if (now > rec.resetAt) loginRl.delete(ip);
}, 5 * 60 * 1000).unref();

// 当前是 Node 直连 443；将来放到本机反代后面可设 TRUST_PROXY=1，取 X-Forwarded-For 第一段
function clientIp(req) {
  if (process.env.TRUST_PROXY === "1") {
    const first = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    if (first) return first.slice(0, 64);
  }
  return req.socket.remoteAddress || "unknown";
}

// 客户端只能覆盖模型地址时，必须显式开启，并挡住内网地址（防 SSRF）
function safeBaseUrl(raw) {
  if (process.env.ALLOW_CLIENT_LLM !== "1") return "";
  let u;
  try { u = new URL(String(raw)); } catch { return ""; }
  if (!/^https?:$/.test(u.protocol)) return "";
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  // 客户端自定义地址只接受公网域名：拒绝 IPv6/IPv4 字面量、十进制 IP、单段内网主机名
  if (!h || h.includes(":")) return "";
  if (/^[0-9]+$/.test(h) || /^\d+(?:\.\d+){1,3}$/.test(h) || /^0x/i.test(h)) return "";
  if (!h.includes(".")) return "";
  if (h === "localhost" || h.endsWith(".localhost")) return "";
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(h)) return "";
  if (/\.internal$|\.local$/i.test(h)) return "";
  if (u.username || u.password) return "";
  return u.origin + u.pathname.replace(/\/+$/, "");
}

function adminAuthed(req) {
  return adminVerify((req.headers.authorization || "").replace(/^Bearer\s+/i, ""));
}

function json(res, code, payload) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error("请求体过大"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function logTurn(agent, rec) {
  try {
    await fsp.appendFile(path.join(DATA, `logs-${agent}.jsonl`), JSON.stringify(rec) + "\n", "utf8");
  } catch {
    /* 日志失败不影响主流程 */
  }
}

function getCookie(req, name) {
  const raw = String(req.headers.cookie || "");
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i < 0 || part.slice(0, i).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return ""; }
  }
  return "";
}

function signYktSession(userId) {
  const exp = Math.floor(Date.now() / 1000) + YKT_SESSION_TTL;
  const payload = `${userId}.${exp}`;
  const sig = crypto.createHmac("sha256", YKT_SESSION_SECRET).update(`ykt-session:${payload}`).digest("base64url");
  return `${payload}.${sig}`;
}

/** 校验雨课堂会话 cookie，返回 userId；任何篡改/过期都返回 ""。 */
function yktSessionUser(req) {
  const token = getCookie(req, YKT_COOKIE);
  if (!token) return "";
  const i = token.lastIndexOf(".");
  if (i <= 0) return "";
  const payload = token.slice(0, i);
  const got = token.slice(i + 1);
  const want = crypto.createHmac("sha256", YKT_SESSION_SECRET).update(`ykt-session:${payload}`).digest("base64url");
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return "";
  const j = payload.lastIndexOf(".");
  if (j <= 0) return "";
  const userId = payload.slice(0, j);
  const exp = Number(payload.slice(j + 1));
  if (!userId || !Number.isFinite(exp) || exp * 1000 < Date.now()) return "";
  return userId.slice(0, 64);
}

function yktCookie(req, userId) {
  const token = signYktSession(userId);
  return `${YKT_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${YKT_SESSION_TTL}; HttpOnly; SameSite=Lax${req.socket.encrypted ? "; Secure" : ""}`;
}

function yktContext(url) {
  const q = url.searchParams;
  const keys = ["userId", "user_id", "courseId", "course_id", "classId", "class_id", "schoolId", "etag", "sign", "timestamp"];
  const ctx = {};
  for (const k of keys) if (q.get(k)) ctx[k] = q.get(k);
  return ctx;
}

function agentMeta(agent) {
  return { id: agent.id, name: agent.name, tag: agent.tag, color: agent.color, greet: agent.greet, modes: agent.modes, samples: agent.samples, retrieval: agent.retrieval };
}

// ---------- 路由 ----------
const handler = async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  // 学堂在线加密参数：?s=<AES 密文>，解出 userId / courseId / timestamp / sign
  let yktData = null;
  const sParam = url.searchParams.get("s");
  if (sParam) {
    const r = yktHandle(sParam);
    if (r.ok) yktData = r.data;
    else console.warn(`[ykt] 参数校验未通过：${r.error}${r.message ? " - " + r.message : ""}`);
  }
  let yktStudent = String(
    yktData?.userId || yktData?.studentId || yktData?.uid || yktData?.user_id || "",
  ).slice(0, 64);
  // 雨课堂验签通过后签发一天会话：后续 API/静态资源 fetch 不需要反复带 s，也不怕 s 的 5 分钟时间戳过期
  if (yktStudent) {
    res.setHeader("Set-Cookie", yktCookie(req, yktStudent));
  } else {
    yktStudent = yktSessionUser(req);
  }

  // YKT_STRICT=1：页面 + 需要身份的 API 必须带有效 s 或有效会话 cookie；admin 接口走独立令牌，不拦
  if (YKT_STRICT && !yktStudent && !adminAuthed(req)) {
    const pth = url.pathname;
    const publicApi = ["/api/healthz", "/api/config", "/api/agents", "/api/sim/scenarios", "/api/profile/demo"];
    const isGatedApi = pth.startsWith("/api/") && !pth.startsWith("/api/admin") && !publicApi.includes(pth);
    // /profile/ 也放行给教师用独立令牌看全班；/profile/ 页面自身的数据接口仍受保护
    const isGatedPage = req.method === "GET" &&
      (pth === "/" || pth === "/index.html" || /^\/(read|write|practice|exam|sim|speak)\/?$/.test(pth));
    if (isGatedApi || isGatedPage) {
      return json(res, sParam ? 403 : 401, { error: "雨课堂身份校验未通过，请从雨课堂重新进入" });
    }
  }

  // 名单解析：平台ID（雨课堂 userId 或匿名 s-xxxx）→ 学号
  const resolveStudent = (raw) => {
    const id = String(raw || "").slice(0, 64);
    const rec = findByIdentity(id);
    return { rec, platformId: id, studentNo: rec ? rec.studentNo : id };
  };


  // 有正式证书的域名一律走 HTTPS；IP 访问保持原样（自签证书只给应急用）
  const isHttps = Boolean(req.socket.encrypted);
  if (isHttps) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  const hostOnly = String(req.headers.host || "").replace(/:\d+$/, "").toLowerCase();
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostOnly) || hostOnly.startsWith("[") || hostOnly.includes(":");
  // Host 必须是合法域名；只有 Node 确实启动了 HTTPS 才跳转（反代终止 TLS 时不会误跳 8443）
  const hostOk = hostOnly.length <= 253 && hostOnly.includes(".") &&
    (() => {
      const labels = hostOnly.split(".");
      return labels.every((x) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(x));
    })();
  if (!isHttps && HTTPS_ENABLED && !isIp && hostOk) {
    const portPart = SSL_PORT === 443 ? "" : `:${SSL_PORT}`;
    res.writeHead(301, { Location: `https://${hostOnly}${portPart}${url.pathname}${url.search}` });
    res.end();
    return;
  }

  if (req.method === "GET" && (url.pathname === "/healthz" || url.pathname === "/api/healthz")) {
    return json(res, 200, { ok: true, chunks: corpus.items.length, agents: AGENT_LIST.map((a) => a.id), ...providerInfo() });
  }

  if (req.method === "GET" && url.pathname === "/api/agents") {
    return json(res, 200, { agents: AGENT_LIST.map(agentMeta) });
  }

  if (req.method === "GET" && url.pathname === "/api/config") {
    const agent = AGENTS[url.searchParams.get("agent")] || AGENTS.read;
    return json(res, 200, {
      ...agentMeta(agent),
      version: "0.2.0",
      chunks: corpus.items.length,
      lessons: [...new Set(corpus.items.map((i) => i.lesson))].filter(Boolean).sort((a, b) => a - b),
      ...providerInfo(),
      ykt: yktContext(url),
    });
  }

  if (req.method === "GET" && url.pathname === "/api/ykt/sso") {
    return json(res, 501, {
      ok: false,
      message: "雨课堂单点登录预留位：拿到官方鉴权文档后在此实现，前端会把 userId/sign 一并传进来。",
    });
  }

  // ---------- 管理端 ----------
  if (req.method === "POST" && url.pathname === "/api/admin/login") {
    const ip = clientIp(req);
    if (loginLimited(ip)) return json(res, 429, { error: "登录尝试过于频繁，请稍后再试" });
    try {
      const { user, pass } = JSON.parse((await readBody(req)) || "{}");
      const token = adminLogin(user, pass);
      if (!token) return json(res, 401, { error: "用户名或密码不对" });
      return json(res, 200, { token, user: "admin" });
    } catch (err) {
      return json(res, 400, { error: String(err.message || err) });
    }
  }

  if (req.method === "GET" && url.pathname === "/api/admin/stats") {
    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!adminVerify(token)) return json(res, 401, { error: "未登录或登录已过期" });
    const stats = await collectStats(DATA);
    const clsList = loadClasses();
    const named = stats.students.map((s) => {
      const rec = findByIdentity(s.student);
      return {
        ...s,
        name: rec ? rec.name : "",
        className: rec ? (clsList.find((c) => c.id === rec.classId)?.name || "") : "",
      };
    });
    return json(res, 200, {
      ...stats,
      students: named,
      agents: AGENT_LIST.map((a) => ({ id: a.id, name: a.name })),
      recorded: ["read", "write", "practice"],
    });
  }

  if (req.method === "GET" && url.pathname === "/api/admin/export.csv") {
    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!adminVerify(token)) return json(res, 401, { error: "未登录" });
    const csv = await exportCsv(DATA);
    res.writeHead(200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="gaori-records-${new Date().toISOString().slice(0, 10)}.csv"`,
    });
    return res.end(csv);
  }

  if (req.method === "POST" && url.pathname === "/api/search") {
    try {
      const { q, topK, lesson } = JSON.parse((await readBody(req)) || "{}");
      if (!q) return json(res, 400, { error: "缺少 q" });
      const found = retriever.search(q, { topK: Math.min(Number(topK) || 6, 12), lesson: Number(lesson) || detectLesson(q) });
      return json(res, 200, { hits: found.map((h) => ({ score: Number(h.score.toFixed(3)), ...h.item })) });
    } catch (err) {
      return json(res, 400, { error: String(err.message || err) });
    }
  }

  if (req.method === "POST" && url.pathname === "/api/chat") {
    const ip = clientIp(req);
    if (rateLimited(ip)) return json(res, 429, { error: "请求太频繁，请等一分钟再试" });

    let payload;
    try {
      payload = JSON.parse((await readBody(req)) || "{}");
    } catch {
      return json(res, 400, { error: "请求体不是合法 JSON" });
    }

    const agent = AGENTS[payload.agent] || AGENTS.read;
    if (agent.page) return json(res, 400, { error: "该智能体是独立页面，请直接打开 /profile/" });
    const message = String(payload.message || "").trim();
    if (!message) return json(res, 400, { error: "消息不能为空" });

    const ident = resolveStudent(String(yktStudent || payload.student || ""));
    const studentId = ident.studentNo;
    const apiKey = String(req.headers["x-llm-key"] || "").trim();
    const baseUrl = safeBaseUrl(req.headers["x-llm-base"]);
    const model = String(req.headers["x-llm-model"] || "").trim();

    const history = Array.isArray(payload.history) ? payload.history : [];
    const lesson = Number(payload.lesson) || (agent.retrieval ? detectLesson(message) : 0);
    const found = agent.retrieval ? retriever.search(message, { topK: 6, lesson }) : [];

    const extraSystem = agent.id === "exam" ? examContextText(examContextInfo(ident, studentId)) : "";
    const messages = buildMessages({ agent, message, history, hits: found, mode: payload.mode, lesson, length: payload.length, extraSystem });

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    // 客户端断开后不再写、也不再继续消费模型输出
    let clientGone = false;
    const abort = new AbortController();
    req.on("close", () => { clientGone = true; try { abort.abort(); } catch { /* ignore */ } });
    const send = (obj) => {
      if (clientGone || res.writableEnded) return;
      try { res.write(`data: ${JSON.stringify(obj)}\n\n`); } catch { clientGone = true; }
    };

    send({
      type: "sources",
      sources: found.map((h) => ({ source: h.item.source, lesson: h.item.lesson, kind: h.item.kind, score: Number(h.score.toFixed(2)) })),
    });

    const started = Date.now();
    const done = (text, err) => {
      send(err ? { type: "error", message: String(err.message || err) } : { type: "done" });
      res.end();
      // 「说」不做记录，其余三个智能体逐条落盘
      if (agent.id !== "speak") {
        logTurn(agent.id, {
          ts: new Date().toISOString(),
          agent: agent.id,
          student: studentId,
          ykt: yktContext(url),
          mode: payload.mode || "",
          lesson,
          question: message.slice(0, 500),
          sources: found.map((h) => h.item.id),
          ms: Date.now() - started,
          chars: text.length,
          error: err ? String(err.message || err).slice(0, 300) : "",
        });

        if (studentId && !err) {
          if (agent.id === "exam" || agent.id === "practice") {
            appendAsked(studentId, agent.id, message.slice(0, 80) + " ／ " + String(text).replace(/\s+/g, " ").slice(0, 160)).catch(() => {});
          }
          if (agent.id === "read") {
            appendEvent({ student: studentId, type: "read", mode: payload.mode || "", lesson }).catch(() => {});
          } else if (agent.id === "write") {
            const w = parseWritingScore(text);
            if (w) {
              appendEvent({ student: studentId, type: "writing", total: w.total, dims: w.dims, chars: String(message).length }).catch(() => {});
            }
          }
        }
      }
    };

    let acc = "";
    try {
      const out = await streamChat({
        messages,
        hits: found,
        apiKey,
        baseUrl,
        model,
        signal: abort.signal,
        onDelta: (d) => {
          acc += d;
          send({ type: "delta", text: d });
        },
      });
      done(out.text || acc);
    } catch (err) {
      done(acc, err);
    }
    return;
  }

  // ---------- 语音对话（高日·说）----------
  if (req.method === "GET" && url.pathname === "/api/voice-info") {
    return json(res, 200, voiceInfo());
  }

  if (req.method === "POST" && url.pathname === "/api/speak") {
    const ip = clientIp(req);
    if (rateLimited(ip)) return json(res, 429, { error: "请求太频繁，请等一分钟再试" });

    let payload;
    try {
      payload = JSON.parse((await readBody(req, 8 * 1024 * 1024)) || "{}");
    } catch {
      return json(res, 400, { error: "请求体不是合法 JSON" });
    }

    const raw = Buffer.from(String(payload.audio || ""), "base64");
    const textTurn = String(payload.text || "").trim();
    if (!raw.length && !textTurn) return json(res, 400, { error: "没有收到录音" });
    const pcm = raw.length ? wavToPcm(raw) : Buffer.alloc(0);

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    // 客户端断开后不再写、也不再继续消费模型输出
    let clientGone = false;
    const abort = new AbortController();
    req.on("close", () => { clientGone = true; try { abort.abort(); } catch { /* ignore */ } });
    const send = (obj) => {
      if (clientGone || res.writableEnded) return;
      try { res.write(`data: ${JSON.stringify(obj)}\n\n`); } catch { clientGone = true; }
    };
    const started = Date.now();

    let transcript = textTurn;
    if (!transcript) {
      send({ type: "stage", stage: "asr" });
      try {
        transcript = await transcribe(pcm);
      } catch (err) {
        send({ type: "error", message: `识别失败：${err.message || err}` });
        send({ type: "done" });
        res.end();
        return;
      }
      send({ type: "transcript", text: transcript });

      const seconds = pcm.length / 32000;
      send({
        type: "stats",
        seconds: Number(seconds.toFixed(1)),
        chars: transcript.length,
        cps: seconds > 0 ? Number((transcript.length / seconds).toFixed(1)) : 0,
      });
    }

    if (!transcript.trim()) {
      send({ type: "reply_empty" });
      send({ type: "done" });
      res.end();
      return;
    }

    const agent = AGENTS[payload.agent] || AGENTS.speak;
    const scenario = agent.id === "sim" ? scenarioById(String(payload.scenario || "")) : null;
    if (agent.id === "sim" && !scenario) {
      send({ type: "error", message: "场景不存在，请从仿真项目库重新进入" });
      send({ type: "done" });
      res.end();
      return;
    }
    const history = Array.isArray(payload.history) ? payload.history : [];
    // 仿真场景：按轮次强制推进阶段（模型看不到历史时也能往前走）
    const turnNo = Math.floor((Array.isArray(history) ? history.length : 0) / 2) + 1;
    const stageNo = scenario ? Math.min(turnNo, scenario.stages.length) : 0;
    const messages = buildMessages({
      agent,
      message: transcript,
      history,
      hits: [],
      mode: payload.mode,
      extraSystem: scenario
        ? `${simSystem(scenario)}\n\n# 进度提示\n这是第 ${turnNo} 轮，【阶段】必须写成 ${stageNo}/${scenario.stages.length}。`
        : "",
    });

    send({ type: "stage", stage: "llm" });
    let full = "";

    try {
      await streamChat({
        messages,
        hits: [],
        apiKey: String(req.headers["x-llm-key"] || "").trim(),
        baseUrl: safeBaseUrl(req.headers["x-llm-base"]),
        model: String(req.headers["x-llm-model"] || "").trim(),
        signal: abort.signal,
        onDelta: (d) => {
          full += d;
          send({ type: "delta", text: d });
        },
      });
      send({ type: "done", ms: Date.now() - started });
    } catch (err) {
      send({ type: "error", message: String(err.message || err) });
      send({ type: "done" });
    }
    res.end();
    return;
  }

  // ---------- 虚拟仿真 ----------
  if (req.method === "GET" && url.pathname === "/api/sim/scenarios") {
    return json(res, 200, { scenarios: SCENARIOS });
  }

  // ---------- 班级与身份 ----------
  if (req.method === "GET" && url.pathname === "/api/classes") {
    return json(res, 200, { classes: classesForClient() });
  }

  if (req.method === "GET" && url.pathname === "/api/me") {
    const sid = String(url.searchParams.get("sid") || "").slice(0, 64);
    const platformId = String(yktStudent || sid || "").slice(0, 64);
    const rec = findByIdentity(platformId) || (sid ? findByIdentity(sid) : null);
    const classes = classesForClient();
    return json(res, 200, {
      platformId,
      ykt: Boolean(yktStudent),
      bound: Boolean(rec),
      studentNo: rec?.studentNo || "",
      name: rec?.name || "",
      classId: rec?.classId || "",
      className: classes.find((c) => c.id === rec?.classId)?.name || "",
      classes,
    });
  }

  if (req.method === "POST" && url.pathname === "/api/me/bind") {
    let body = {};
    try { body = JSON.parse((await readBody(req)) || "{}"); } catch { return json(res, 400, { error: "请求体不是合法 JSON" }); }
    const platformId = String(yktStudent || body.sid || "").slice(0, 64);
    try {
      const out = await bindStudent({ platformId, studentNo: body.studentNo, name: body.name, classId: body.classId || "" });
      return json(res, 200, { ok: true, record: out.record, migrated: out.migrated });
    } catch (e) {
      return json(res, 400, { error: String(e.message || e) });
    }
  }

  // ---------- 名单管理（管理员）----------
  if (req.method === "GET" && url.pathname === "/api/admin/roster") {
    if (!adminAuthed(req)) return json(res, 401, { error: "未登录或登录已过期" });
    let events = [];
    try {
      const text = await fsp.readFile(path.join(DATA, "events.jsonl"), "utf8");
      for (const line of text.split("\n")) {
        if (!line.trim()) continue;
        try { events.push(JSON.parse(line)); } catch { /* ignore */ }
      }
    } catch { /* 没事件也正常 */ }
    const byStudent = {};
    for (const e of events) {
      if (!e.student || String(e.student).startsWith("demo")) continue;
      const b = byStudent[e.student] || (byStudent[e.student] = { turns: 0, last: "" });
      b.turns += 1;
      if (!b.last || e.ts > b.last) b.last = e.ts;
    }
    const students = loadStudents();
    const classes = loadClasses().map((c) => ({
      ...c,
      studentCount: students.filter((s) => s.classId === c.id).length,
    }));
    return json(res, 200, { classes, students: listStudentsWithStats(byStudent) });
  }

  if (req.method === "POST" && url.pathname.startsWith("/api/admin/")) {
    const p = url.pathname;
    const rosterRoutes = new Set([
      "/api/admin/classes", "/api/admin/classes/rename", "/api/admin/classes/delete",
      "/api/admin/students", "/api/admin/students/delete", "/api/admin/students/unbind",
      "/api/admin/roster/import",
    ]);
    if (rosterRoutes.has(p)) {
      if (!adminAuthed(req)) return json(res, 401, { error: "未登录或登录已过期" });
      let body = {};
      try { body = JSON.parse((await readBody(req)) || "{}"); } catch { return json(res, 400, { error: "请求体不是合法 JSON" }); }
      try {
        if (p === "/api/admin/classes") return json(res, 200, { ok: true, class: await addClass(body.name) });
        if (p === "/api/admin/classes/rename") return json(res, 200, { ok: true, class: await renameClass(body.id, body.name) });
        if (p === "/api/admin/classes/delete") { await removeClass(body.id); return json(res, 200, { ok: true }); }
        if (p === "/api/admin/students") {
          const rec = await upsertStudent({ studentNo: body.studentNo, name: body.name, classId: body.classId || "", platformId: body.platformId || "" });
          return json(res, 200, { ok: true, record: rec });
        }
        if (p === "/api/admin/students/delete") { await removeStudent(body.studentNo); return json(res, 200, { ok: true }); }
        if (p === "/api/admin/students/unbind") { await unbindByPlatform(body.platformId); return json(res, 200, { ok: true }); }
        if (p === "/api/admin/roster/import") return json(res, 200, { ok: true, ...(await importRoster(body.text || "")) });
      } catch (e) {
        return json(res, 400, { error: String(e.message || e) });
      }
    }
  }

  // ---------- 智适应出题学情 ----------
  if (req.method === "GET" && url.pathname === "/api/exam/context") {
    const raw = String(yktStudent || url.searchParams.get("student") || "").slice(0, 64);
    if (!raw) return json(res, 200, { hasData: false });
    const ident = resolveStudent(raw);
    return json(res, 200, examContextInfo(ident, ident.studentNo));
  }

  // ---------- 教师端：全班画像总览 ----------
  if (req.method === "GET" && url.pathname === "/api/admin/profiles") {
    if (!adminAuthed(req)) return json(res, 401, { error: "未登录或登录已过期" });
    let events = [];
    try {
      const text = await fsp.readFile(path.join(DATA, "events.jsonl"), "utf8");
      for (const line of text.split("\n")) {
        if (!line.trim()) continue;
        try { events.push(JSON.parse(line)); } catch { /* ignore */ }
      }
    } catch { /* 没有事件文件也没关系 */ }
    const ids = new Set();
    for (const e of events) if (e.student && !String(e.student).startsWith("demo")) ids.add(e.student);
    for (const s of loadStudents()) if (s.studentNo || s.platformId) ids.add(s.studentNo || s.platformId);
    const cls = loadClasses();
    const seen = new Set();
    const list = [];
    for (const id of ids) {
      const rec = findByIdentity(id);
      const sid = rec ? rec.studentNo : id;
      if (seen.has(sid)) continue;
      seen.add(sid);
      const prof = profileFor(sid, { aliases: rec && rec.platformId ? [rec.platformId] : [] });
      const top = (prof.directions || [])[0] || null;
      list.push({
        student: sid,
        name: rec ? rec.name : "",
        platformId: rec ? rec.platformId : id,
        classId: rec ? rec.classId : "",
        className: rec ? (cls.find((x) => x.id === rec.classId)?.name || "") : "",
        dims: prof.dims,
        stats: prof.stats,
        top: top ? { name: top.name, fit: top.fit } : null,
      });
    }
    list.sort((a, b) => (b.stats.turns || 0) - (a.stats.turns || 0));
    return json(res, 200, { students: list });
  }

  // ---------- 学习画像 / 判题 ----------
  if (req.method === "GET" && url.pathname === "/api/profile/demo") {
    return json(res, 200, { students: demoNames() });
  }

  if (req.method === "GET" && url.pathname === "/api/profile") {
    const adminView = adminAuthed(req);
    const qStudent = String(url.searchParams.get("student") || "").slice(0, 64);
    const demoView = qStudent.startsWith("demo");
    // 有雨课堂身份时只看自己；demo 预览、带管理员 token 的教师查看除外
    const raw = demoView ? qStudent : adminView ? (qStudent || yktStudent) : (yktStudent || qStudent);
    if (!raw) {
      return json(res, 400, { error: "缺少学生标识：请从雨课堂带参进入，或先绑定身份" });
    }
    const rec = findByIdentity(raw);
    const student = rec ? rec.studentNo : raw;
    const prof = profileFor(student, { aliases: rec && rec.platformId ? [rec.platformId] : [] });
    const cls = rec ? loadClasses().find((c) => c.id === rec.classId) : null;
    return json(res, 200, {
      ...prof,
      identity: rec ? { name: rec.name, studentNo: rec.studentNo, classId: rec.classId, className: cls?.name || "" } : null,
      ykt: yktData || null,
      yktConfigured: yktConfigured(),
    });
  }

  // AI 生成：不在固定框架内的职业方向
  if (req.method === "POST" && url.pathname === "/api/profile/ai") {
    if (rateLimited(clientIp(req))) return json(res, 429, { error: "请求太频繁，请等一分钟再试" });
    let body = {};
    try { body = JSON.parse((await readBody(req)) || "{}"); } catch { /* 允许空体 */ }
    const qAi = String(body.student || "").slice(0, 64);
    const rawAi = qAi.startsWith("demo") ? qAi : adminAuthed(req) ? (qAi || yktStudent) : (yktStudent || qAi);
    if (!rawAi) return json(res, 400, { error: "缺少学生标识" });
    const recAi = findByIdentity(rawAi);
    const student = recAi ? recAi.studentNo : rawAi;

    const prof = profileFor(student, { aliases: recAi && recAi.platformId ? [recAi.platformId] : [] });
    const known = Object.entries(prof.dims || {}).filter(([, v]) => typeof v === "number");
    if (!known.length) return json(res, 400, { error: "数据太少，先用几次「读 / 写 / 练」再来生成" });

    const cacheKey = `${student}:${known.map(([k, v]) => `${k}${v}`).join(",")}`;
    const hit = aiDirCache.get(cacheKey);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000 && !body.refresh) {
      return json(res, 200, { ...hit.data, cached: true });
    }

    const dimText = known.map(([k, v]) => `${k} ${v}`).join("，");
    const messages = [
      {
        role: "system",
        content: "你是高校日语专业的就业规划师。只输出一个 JSON 对象，不要任何解释文字、不要 markdown 代码块。",
      },
      {
        role: "user",
        content: `学生的六维能力（0-100）：${dimText}。
已有的固定方向（不要重复推荐）：日语翻译、外贸/日企商务、跨境电商运营、文旅接待。

请提出 2-3 个「不在上述清单里」的复合型职业方向，要求：
1) 真实存在的岗位，日语 + 另一项技能的组合（例如：日语本地化、日语游戏运营、对日知识产权、日语医疗翻译协调等，可自由发挥）
2) 每个方向给出 fit（0-100 的整数）、why（一句话说明为什么适合这个学生，要引用上面某个维度分数）
3) certs：1-2 个证书或技能
4) actions：3 条可执行动作

输出格式：
{"summary":"一句话总评","directions":[{"name":"","fit":80,"why":"","certs":[""],"actions":["","",""]}]}`,
      },
    ];

    let raw = "";
    try {
      await streamChat({
        messages,
        hits: [],
        apiKey: String(req.headers["x-llm-key"] || "").trim(),
        baseUrl: safeBaseUrl(req.headers["x-llm-base"]),
        model: String(req.headers["x-llm-model"] || "").trim(),
        onDelta: (d) => { raw += d; },
      });
    } catch (e) {
      return json(res, 502, { error: `生成失败：${e.message || e}` });
    }

    const m = raw.match(/\{[\s\S]*\}/);
    let parsed = null;
    if (m) { try { parsed = JSON.parse(m[0]); } catch { /* ignore */ } }
    if (!parsed || !Array.isArray(parsed.directions)) {
      return json(res, 502, { error: "生成结果无法解析，请重试" });
    }

    const data = {
      summary: String(parsed.summary || "").slice(0, 120),
      directions: parsed.directions.slice(0, 3).map((d) => ({
        name: String(d.name || "").slice(0, 30),
        fit: Math.max(0, Math.min(100, Math.round(Number(d.fit) || 0))),
        why: String(d.why || "").slice(0, 140),
        certs: Array.isArray(d.certs) ? d.certs.slice(0, 2).map((x) => String(x).slice(0, 30)) : [],
        actions: Array.isArray(d.actions) ? d.actions.slice(0, 3).map((x) => String(x).slice(0, 60)) : [],
      })),
      cached: false,
    };
    aiDirCache.set(cacheKey, { at: Date.now(), data });
    // 缓存上限：清掉 10 分钟过期的，仍超过 200 条则丢弃最旧的键
    if (aiDirCache.size > 200) {
      const cutoff = Date.now() - 10 * 60 * 1000;
      for (const [k, v] of aiDirCache) if (v.at < cutoff) aiDirCache.delete(k);
      while (aiDirCache.size > 200) aiDirCache.delete(aiDirCache.keys().next().value);
    }
    return json(res, 200, data);
  }
  if (req.method === "POST" && url.pathname === "/api/practice/grade") {
    if (rateLimited(clientIp(req))) return json(res, 429, { error: "请求太频繁，请等一分钟再试" });
    let payload;
    try {
      payload = JSON.parse((await readBody(req)) || "{}");
    } catch {
      return json(res, 400, { error: "请求体不是合法 JSON" });
    }
    const question = String(payload.question || "").slice(0, 4000);
    const choice = String(payload.choice || "").toUpperCase().slice(0, 2);
    const student = resolveStudent(String(yktStudent || payload.student || "")).studentNo;
    if (!question || !choice) return json(res, 400, { error: "缺少题目或选项" });

    const messages = [
      { role: "system", content: "你是日语题目判题器。只输出一个 JSON 对象，不要任何解释文字。" },
      {
        role: "user",
        content: `下面是老师出的题（含选项与答案），学生选了 ${choice}。请判断对错，并给出正确选项和一句中文理由。\n\n${question}\n\n输出格式：{"correct": true, "answer": "B", "why": "一句话理由"}`,
      },
    ];

    let raw = "";
    try {
      await streamChat({
        messages,
        hits: [],
        apiKey: String(req.headers["x-llm-key"] || "").trim(),
        baseUrl: safeBaseUrl(req.headers["x-llm-base"]),
        model: String(req.headers["x-llm-model"] || "").trim(),
        onDelta: (d) => { raw += d; },
      });
    } catch (e) {
      return json(res, 502, { error: `判题失败：${e.message || e}` });
    }

    let verdict = null;
    const m = raw.match(/\{[\s\S]*\}/);
    if (m) {
      try { verdict = JSON.parse(m[0]); } catch { /* ignore */ }
    }
    if (!verdict) return json(res, 502, { error: "判题结果无法解析", raw: raw.slice(0, 300) });

    if (student) {
      appendEvent({ student, type: "practice", correct: Boolean(verdict.correct), topic: question.slice(0, 80) }).catch(() => {});
    }
    return json(res, 200, {
      correct: Boolean(verdict.correct),
      answer: String(verdict.answer || ""),
      why: String(verdict.why || ""),
    });
  }

  // ---------- 静态与页面 ----------
  if (req.method === "GET" || req.method === "HEAD") {
    const p = url.pathname;
    const serve = async (file, code = 200) => {
      try {
        const data = await fsp.readFile(path.join(PUBLIC, file));
        res.writeHead(code, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-cache" });
        res.end(req.method === "HEAD" ? undefined : data);
      } catch {
        json(res, 404, { error: "not found" });
      }
    };

    if (p === "/" || p === "/index.html") return serve("index.html");
    if (p === "/admin" || p === "/admin/") return serve("admin.html");
    if (p === "/profile" || p === "/profile/") return serve("profile.html");
    if (p === "/sim" || p === "/sim/") return serve("sim.html");
    const m = p.match(/^\/([a-z]+)\/?$/);
    if (m && AGENTS[m[1]]) {
      if (m[1] === "speak") return serve("speak.html");
      return serve("app.html");
    }

    let rel = "";
    try {
      rel = decodeURIComponent(p).replace(/^\/+/, "");
    } catch {
      return json(res, 400, { error: "bad url" });
    }
    const file = path.resolve(PUBLIC, rel);
    if (file !== PUBLIC && !file.startsWith(PUBLIC + path.sep)) return json(res, 403, { error: "forbidden" });
    try {
      const st = await fsp.stat(file);
      if (!st.isFile()) return json(res, 404, { error: "not found" });
      const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
      const total = st.size;
      const range = req.headers.range;
      let start = 0;
      let end = total - 1;
      let status = 200;
      if (range && /^bytes=\d*-\d*$/.test(range)) {
        const [rs, re] = range.replace("bytes=", "").split("-");
        start = rs === "" ? Math.max(0, total - Number(re || 0)) : Number(rs);
        end = rs === "" ? total - 1 : (re === "" ? total - 1 : Math.min(total - 1, Number(re)));
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= total) {
          res.writeHead(416, { "Content-Range": `bytes */${total}`, "Accept-Ranges": "bytes" });
          return res.end();
        }
        status = 206;
      }
      const headers = {
        "Content-Type": type,
        "Content-Length": end - start + 1,
        "Accept-Ranges": "bytes",
        "Cache-Control": "no-cache",
      };
      if (status === 206) headers["Content-Range"] = `bytes ${start}-${end}/${total}`;
      res.writeHead(status, headers);
      if (req.method === "HEAD" || total === 0) return res.end();
      const stream = fs.createReadStream(file, { start, end });
      stream.on("error", () => { try { res.destroy(); } catch { /* ignore */ } });
      res.on("close", () => stream.destroy());
      stream.pipe(res);
      return;
    } catch {
      return json(res, 404, { error: "not found" });
    }
  }

  json(res, 405, { error: "method not allowed" });
};

const server = http.createServer(handler);

// 可选 HTTPS：配了证书就额外起一个端口（语音需要安全上下文才给麦克风）
const SSL_PORT = Number(process.env.PORT_SSL || 8443);
if (HTTPS_ENABLED) {
  const httpsMod = await import("node:https");
  const tlsMod = await import("node:tls");
  const tls = { key: fs.readFileSync(process.env.SSL_KEY), cert: fs.readFileSync(process.env.SSL_CERT) };
  // 备用证书：有些旧客户端只支持 TLS1.2，而主域名在 TLS1.2 下被 SNI 拦截；
  // 用 sslip.io 的别名 + 独立证书，让这些客户端也能以 TLS1.2 访问。
  const altKeyPath = process.env.SSL_ALT_KEY || path.join(path.dirname(process.env.SSL_KEY), "sslip.key");
  const altCertPath = process.env.SSL_ALT_CERT || path.join(path.dirname(process.env.SSL_CERT), "sslip.cert");
  if (fs.existsSync(altKeyPath) && fs.existsSync(altCertPath)) {
    try {
      const defaultCtx = tlsMod.createSecureContext({ key: fs.readFileSync(process.env.SSL_KEY), cert: fs.readFileSync(process.env.SSL_CERT) });
      const altCtx = tlsMod.createSecureContext({ key: fs.readFileSync(altKeyPath), cert: fs.readFileSync(altCertPath) });
      tls.SNICallback = (servername, cb) => {
        const name = String(servername || "").toLowerCase();
        if (name === "47-93-222-123.sslip.io") return cb(null, altCtx);
        return cb(null, defaultCtx);
      };
      console.log("备用证书已加载：47-93-222-123.sslip.io");
    } catch (e) {
      console.warn("备用证书加载失败：", e.message);
    }
  }
  httpsMod.createServer(tls, handler).listen(SSL_PORT, HOST, () => {
    console.log(`HTTPS 已启动  https://<域名或IP>:${SSL_PORT}`);
  });
}

server.listen(PORT, HOST, () => {
  const info = providerInfo();
  console.log(`服务已启动  http://localhost:${PORT}`);
  console.log(`模型：${info.provider} / ${info.model}  ${info.hasKey ? "" : "（未配置 key，演示模式）"}`);
});
