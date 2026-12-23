// 学习画像：事件存储 + 六维计算 + 就业方向匹配
// 数据来源只用「读 / 写 / 练」，口语（说）按约定不入库。

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DATA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const EVENTS = path.join(DATA, "events.jsonl");

export const DIMS = [
  { id: "grammar", label: "语法精确度" },
  { id: "vocab", label: "词汇丰富度" },
  { id: "register", label: "语体适切" },
  { id: "reading", label: "阅读理解" },
  { id: "output", label: "输出能力" },
  { id: "engagement", label: "学习投入" },
];

// 八个就业/深造方向：requirement 是"该方向希望达到的分"
export const DIRECTIONS = [
  {
    id: "translate", name: "日语翻译",
    req: { grammar: 85, vocab: 85, register: 80, output: 80 },
    certs: ["CATTI 三级笔译/口译", "JLPT N1"],
    actions: ["每周精译 1 段 400 字中日对译并复盘", "积累 200 条固定搭配与四字熟语", "用「读」逐句拆解长句，专门练修饰关系"],
  },
  {
    id: "trade", name: "外贸 / 日企商务",
    req: { register: 80, output: 75, grammar: 75, reading: 70 },
    certs: ["BJT 商务日语", "JLPT N2 以上"],
    actions: ["把「写」的语体分提到 80：每周改 2 封商务邮件", "练 10 组「依頼・断り・詫び」的敬语场景", "熟悉报价、交期、索赔三类邮件模板"],
  },
  {
    id: "ecom", name: "跨境电商运营",
    req: { reading: 75, engagement: 75, register: 65, output: 65 },
    certs: ["平台运营实操（亚马逊/乐天）", "JLPT N2"],
    actions: ["每天用「读」精读 1 段商品页/评论，积累行业词", "整理 50 个日文 Listing 高频表达", "补 Excel 与数据分析基础"],
  },
  {
    id: "tourism", name: "文旅接待",
    req: { register: 75, output: 70, reading: 65, engagement: 65 },
    certs: ["导游资格证", "JLPT N2"],
    actions: ["背 30 段景点日文讲解词", "练接待场景的敬语（お～いただく / ご～ください）", "用「说」做 5 次角色扮演"],
  },
];
// ---------- 事件 ----------
export async function appendEvent(evt) {
  const line = JSON.stringify({ ts: new Date().toISOString(), ...evt }) + "\n";
  await fsp.appendFile(EVENTS, line, "utf8");
}

function readEvents() {
  if (!fs.existsSync(EVENTS)) return [];
  return fs
    .readFileSync(EVENTS, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      try { return JSON.parse(l); } catch { return null; }
    })
    .filter(Boolean);
}

// ---------- 从 AI 回复里抽写作分数 ----------
export function parseWritingScore(text) {
  const total = text.match(/【总分】\s*(\d{1,3})/);
  const pick = (label) => {
    const m = new RegExp(label + "\\s*(\\d{1,2})").exec(text);
    return m ? Number(m[1]) : null;
  };
  const dims = {
    content: pick("内容"),
    structure: pick("结构"),
    grammar: pick("语法"),
    vocab: pick("词汇"),
    register: pick("语体"),
  };
  const hasDims = Object.values(dims).every((v) => typeof v === "number");
  if (!total && !hasDims) return null;
  return { total: total ? Number(total[1]) : null, dims: hasDims ? dims : null };
}

// ---------- 六维 ----------
const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));
const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);

export function computeProfile(studentId, events, idSet = null) {
  const mine = events.filter((e) => (idSet && idSet.size ? idSet.has(e.student) : e.student === studentId));
  const writing = mine.filter((e) => e.type === "writing" && e.dims);
  const allWriting = mine.filter((e) => e.type === "writing");
  const practice = mine.filter((e) => e.type === "practice");
  const reads = mine.filter((e) => e.type === "read");

  const wGrammar = avg(writing.map((e) => e.dims.grammar * 5));
  const wVocab = avg(writing.map((e) => e.dims.vocab * 5));
  const wRegister = avg(writing.map((e) => e.dims.register * 5));
  const wTotal = avg(writing.map((e) => e.dims.total ?? e.total).filter((n) => typeof n === "number"));
  const accuracy = practice.length ? avg(practice.map((e) => (e.correct ? 1 : 0))) * 100 : null;

  const days = new Set(mine.map((e) => String(e.ts).slice(0, 10))).size;
  const turns = mine.length;

  const grammar = wGrammar != null && accuracy != null
    ? clamp(wGrammar * 0.6 + accuracy * 0.4)
    : wGrammar != null ? clamp(wGrammar) : accuracy != null ? clamp(accuracy) : null;

  const intensive = reads.filter((e) => e.mode === "r2").length;
  const reading = reads.length ? clamp(30 + reads.length * 2.5 + intensive * 4) : null;
  const engagement = turns ? clamp(days * 9 + turns * 1.8) : null;

  return {
    student: studentId,
    dims: {
      grammar, vocab: wVocab != null ? clamp(wVocab) : null,
      register: wRegister != null ? clamp(wRegister) : null,
      reading, output: wTotal != null ? clamp(wTotal) : null,
      engagement,
    },
    stats: {
      turns, days, writingCount: allWriting.length, practiceCount: practice.length,
      readCount: reads.length, accuracy: accuracy != null ? Math.round(accuracy) : null,
      writingAvg: (() => { const v = avg(allWriting.map((e) => e.total).filter((n) => typeof n === "number")); return v == null ? null : Math.round(v); })(),
    },
  };
}

export function matchDirections(dims) {
  const has = (v) => typeof v === "number";
  return DIRECTIONS.map((d) => {
    const entries = Object.entries(d.req).filter(([k]) => has(dims[k]));
    if (!entries.length) return null;
    const score = entries.reduce((sum, [k, need]) => sum + Math.min(1, dims[k] / (need * 1.05)), 0) / entries.length;
    return {
      id: d.id, name: d.name,
      fit: clamp(score * 100),
      certs: d.certs, actions: d.actions,
      gaps: entries
        .map(([k, need]) => ({ dim: k, need, now: dims[k], gap: Math.max(0, need - dims[k]) }))
        .filter((g) => g.gap > 0)
        .sort((a, b) => b.gap - a.gap)
        .slice(0, 2),
    };
  })
    .filter(Boolean)
    .sort((a, b) => b.fit - a.fit);
}

// ---------- 模拟数据 ----------
const DEMO_STUDENTS = {
  demo01: { name: "示例学生 A（高投入·翻译型）", events: [
    ["read", 6, "r1", 3], ["read", 6, "r2", 3], ["read", 5, "r3", 4],
    ["writing", { total: 89, dims: { content: 18, structure: 18, grammar: 19, vocab: 19, register: 18 } }],
    ["writing", { total: 91, dims: { content: 18, structure: 18, grammar: 19, vocab: 19, register: 18 } }],
    ["practice", true, "～ざるをえない"], ["practice", true, "～ばかりか"], ["practice", true, "敬语"], ["practice", true, "～つつある"],
  ] },
  demo02: { name: "示例学生 B（写作强·口语弱）", events: [
    ["read", 3, "r1", 2], ["read", 2, "r3", 4],
    ["writing", { total: 84, dims: { content: 18, structure: 17, grammar: 16, vocab: 18, register: 15 } }],
    ["practice", false, "助词"], ["practice", false, "时态"], ["practice", true, "～ことに"],
  ] },
  demo03: { name: "示例学生 C（练习多·语体弱）", events: [
    ["practice", true, "～ざるをえない"], ["practice", true, "～がたい"], ["practice", true, "～まい"],
    ["practice", false, "敬语"], ["practice", false, "敬语"], ["practice", true, "～つつ"],
    ["read", 4, "r1", 5], ["writing", { total: 70, dims: { content: 14, structure: 14, grammar: 15, vocab: 13, register: 12 } }],
  ] },
  demo04: { name: "示例学生 D（均衡中等）", events: [
    ["read", 3, "r2", 4], ["read", 2, "r1", 2],
    ["writing", { total: 76, dims: { content: 16, structure: 15, grammar: 15, vocab: 15, register: 15 } }],
    ["practice", true, "～ことに"], ["practice", false, "～つつ"], ["practice", true, "～からこそ"],
  ] },
  demo05: { name: "示例学生 E（投入偏低）", events: [
    ["read", 1, "r1", 1], ["practice", false, "助词"],
    ["writing", { total: 62, dims: { content: 12, structure: 12, grammar: 13, vocab: 12, register: 13 } }],
  ] },
};

function demoEvents() {
  const out = [];
  let seq = 0;
  for (const [sid, cfg2] of Object.entries(DEMO_STUDENTS)) {
    const spread = Math.max(1, Math.floor(9 / Math.max(1, cfg2.events.length)));
    for (const e of cfg2.events) {
      seq += 1;
      // 每个学生的记录从 10 天前开始，按天铺开
      const dayOffset = (seq * spread) % 10;
      const ts = new Date(Date.now() - dayOffset * 86400000 - (seq % 5) * 3600000).toISOString();
      if (e[0] === "read") {
        for (let i = 0; i < e[1]; i += 1) out.push({ ts, student: sid, type: "read", mode: e[2], lesson: e[3] });
      } else if (e[0] === "writing") {
        out.push({ ts, student: sid, type: "writing", total: e[1].total, dims: e[1].dims });
      } else {
        out.push({ ts, student: sid, type: "practice", correct: e[1], topic: e[2] });
      }
    }
  }
  return out;
}

export function demoNames() {
  return Object.fromEntries(Object.entries(DEMO_STUDENTS).map(([id, v]) => [id, v.name]));
}

export function profileFor(studentId, { aliases = [] } = {}) {
  const isDemo = studentId.startsWith("demo");
  const ids = new Set([studentId, ...aliases].filter(Boolean));
  const events = [...readEvents(), ...(isDemo ? demoEvents() : [])].filter((e) => ids.has(e.student));
  const prof = computeProfile(studentId, events, ids);
  prof.isDemo = isDemo;
  if (isDemo) prof.demoName = DEMO_STUDENTS[studentId]?.name || studentId;
  prof.directions = matchDirections(prof.dims);
  return prof;
}

/** 最近的学习事件（用于智适应出题的记忆） */
export function recentEvents(studentId, { aliases = [], limit = 30, types = [] } = {}) {
  const ids = new Set([studentId, ...aliases].filter(Boolean));
  return readEvents()
    .filter((e) => ids.has(e.student) && (!types.length || types.includes(e.type)))
    .sort((a, b) => String(b.ts).localeCompare(String(a.ts)))
    .slice(0, limit);
}

// 出题记忆：单独一个文件，避免污染画像统计
const ASKED = path.join(DATA, "asked.jsonl");

export async function appendAsked(student, agent, topic) {
  try {
    await fsp.appendFile(
      ASKED,
      JSON.stringify({ ts: new Date().toISOString(), student, agent, topic: String(topic || "").replace(/\s+/g, " ").slice(0, 240) }) + "\n",
      "utf8",
    );
  } catch { /* ignore */ }
}

export function recentAsked(studentId, { aliases = [], limit = 8 } = {}) {
  try {
    const ids = new Set([studentId, ...aliases].filter(Boolean));
    const lines = fs.readFileSync(ASKED, "utf8").split("\n").filter(Boolean);
    return lines
      .map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter((e) => e && ids.has(e.student))
      .slice(-limit)
      .reverse();
  } catch {
    return [];
  }
}
