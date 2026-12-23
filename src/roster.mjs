// 班级 / 学生名单 / 身份绑定
// data/classes.json  [{ id, name, createdAt }]
// data/students.json [{ studentNo, name, classId, platformId, createdAt, updatedAt }]
// 学号（studentNo）是画像与统计的主键；平台ID（雨课堂 userId 或匿名 s-xxxx）只用于认领。

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DATA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const CLASSES = path.join(DATA, "classes.json");
const STUDENTS = path.join(DATA, "students.json");
const EVENTS = path.join(DATA, "events.jsonl");
const LOG_FILES = ["logs-read.jsonl", "logs-write.jsonl", "logs-practice.jsonl"].map((f) => path.join(DATA, f));

function readJson(file, fallback) {
  try {
    const raw = fs.readFileSync(file, "utf8");
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

async function writeJson(file, data) {
  await fsp.mkdir(DATA, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(data, null, 1), "utf8");
  await fsp.rename(tmp, file);
}

const clean = (s, max) => String(s ?? "").trim().slice(0, max);

export function loadClasses() {
  return readJson(CLASSES, []);
}

export function loadStudents() {
  return readJson(STUDENTS, []);
}

export function classesForClient() {
  return loadClasses().map((c) => ({ id: c.id, name: c.name }));
}

export async function addClass(name) {
  const n = clean(name, 40);
  if (!n) throw new Error("班级名称不能为空");
  const classes = loadClasses();
  if (classes.some((c) => c.name === n)) throw new Error("班级已存在");
  const rec = { id: "c-" + Math.random().toString(36).slice(2, 8), name: n, createdAt: new Date().toISOString() };
  classes.push(rec);
  await writeJson(CLASSES, classes);
  return rec;
}

export async function renameClass(id, name) {
  const n = clean(name, 40);
  if (!n) throw new Error("班级名称不能为空");
  const classes = loadClasses();
  const c = classes.find((x) => x.id === id);
  if (!c) throw new Error("班级不存在");
  if (classes.some((x) => x.name === n && x.id !== id)) throw new Error("班级名重复");
  c.name = n;
  await writeJson(CLASSES, classes);
  return c;
}

export async function removeClass(id) {
  const classes = loadClasses();
  if (!classes.some((x) => x.id === id)) throw new Error("班级不存在");
  await writeJson(CLASSES, classes.filter((x) => x.id !== id));
  const students = loadStudents();
  let changed = false;
  for (const s of students) if (s.classId === id) { s.classId = ""; changed = true; }
  if (changed) await writeJson(STUDENTS, students);
  return true;
}

export function findByIdentity(id) {
  const key = clean(id, 64);
  if (!key) return null;
  return loadStudents().find((s) => s.platformId === key || s.studentNo === key) || null;
}

export function display(id) {
  const rec = findByIdentity(id);
  if (!rec) return id || "匿名";
  return rec.name ? `${rec.name}${rec.studentNo ? `（${rec.studentNo}）` : ""}` : rec.studentNo || rec.platformId;
}

/**
 * 绑定：平台ID → 学号 + 姓名 + 班级
 * 校验规则：学号唯一；已被别的平台绑定且未 allowOverride 时拒绝；已有姓名与提交不一致时拒绝（防冒名）。
 */
export async function bindStudent({ platformId, studentNo, name, classId = "", allowOverride = false }) {
  const pid = clean(platformId, 64);
  const no = clean(studentNo, 32);
  const nm = clean(name, 30);
  const cid = clean(classId, 40);
  if (!pid) throw new Error("缺少平台标识");
  if (!no) throw new Error("学号不能为空");
  if (!/^[A-Za-z0-9_-]{2,32}$/.test(no)) throw new Error("学号只能包含字母、数字、下划线、短横线");
  if (!nm) throw new Error("姓名不能为空");

  const students = loadStudents();
  if (cid && !loadClasses().some((c) => c.id === cid)) throw new Error("班级不存在，请刷新页面重选");

  const byNo = students.find((s) => s.studentNo === no);
  const byPlat = students.find((s) => s.platformId === pid && s.studentNo !== no);

  if (byNo) {
    if (byNo.platformId && byNo.platformId !== pid && !allowOverride) {
      throw new Error("该学号已被其他设备绑定，请联系老师解绑");
    }
    if (byNo.name && byNo.name !== nm && !allowOverride) {
      throw new Error("学号与姓名不匹配，请核对后重试（或联系老师）");
    }
    if (byPlat && !allowOverride) {
      throw new Error("当前设备已绑定另一个学号，请联系老师先解绑");
    }
    if (byPlat) {
      students.splice(students.indexOf(byPlat), 1);
    }
    byNo.platformId = pid;
    byNo.name = nm || byNo.name;
    if (cid) byNo.classId = cid; // 学生认领时没选班，不要清掉老师预导入的班级
    byNo.updatedAt = new Date().toISOString();
    await writeJson(STUDENTS, students);
    const migrated = await migrateEvents(pid, no);
    return { record: byNo, migrated };
  }

  if (byPlat && !allowOverride) {
    throw new Error("当前设备已绑定另一个学号，请联系老师先解绑");
  }
  if (byPlat) students.splice(students.indexOf(byPlat), 1);

  const rec = {
    studentNo: no,
    name: nm,
    classId: cid,
    platformId: pid,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  students.push(rec);
  await writeJson(STUDENTS, students);
  const migrated = await migrateEvents(pid, no);
  return { record: rec, migrated };
}

/** 把历史日志/事件里记在 platformId 名下的记录迁到学号名下 */
export async function migrateEvents(platformId, studentNo) {
  if (!platformId || !studentNo || platformId === studentNo) return 0;
  let changed = 0;

  const rewrite = async (file) => {
    let text;
    try { text = await fsp.readFile(file, "utf8"); } catch { return; }
    const lines = text.split("\n").filter(Boolean);
    const out = lines.map((line) => {
      try {
        const o = JSON.parse(line);
        if (o.student === platformId) { o.student = studentNo; changed += 1; return JSON.stringify(o); }
        return line;
      } catch { return line; }
    });
    if (out.join("\n") !== lines.join("\n")) {
      const tmp = `${file}.${process.pid}.tmp`;
      await fsp.writeFile(tmp, out.join("\n") + "\n", "utf8");
      await fsp.rename(tmp, file);
    }
  };

  await rewrite(EVENTS);
  for (const f of LOG_FILES) await rewrite(f);
  return changed;
}

export async function unbindByPlatform(platformId) {
  const pid = clean(platformId, 64);
  const students = loadStudents();
  const i = students.findIndex((s) => s.platformId === pid);
  if (i < 0) throw new Error("没有找到这个平台标识的绑定");
  const rec = students[i];
  students.splice(i, 1);
  await writeJson(STUDENTS, students);
  return rec;
}

export async function removeStudent(studentNo) {
  const no = clean(studentNo, 32);
  const students = loadStudents();
  const i = students.findIndex((s) => s.studentNo === no);
  if (i < 0) throw new Error("学号不存在");
  const [rec] = students.splice(i, 1);
  await writeJson(STUDENTS, students);
  return rec;
}

/** 管理员手动写入/修改一条（可只写学号姓名班级，platformId 留空；也可手动指定 platformId） */
export async function upsertStudent({ studentNo, name, classId = "", platformId = "" }, allowOverride = true) {
  const no = clean(studentNo, 32);
  const nm = clean(name, 30);
  const cid = clean(classId, 40);
  const pid = clean(platformId, 64);
  if (!no) throw new Error("学号不能为空");
  if (!nm) throw new Error("姓名不能为空");
  if (cid && !loadClasses().some((c) => c.id === cid)) throw new Error("班级不存在");
  const students = loadStudents();
  let rec = students.find((s) => s.studentNo === no);
  if (rec) {
    rec.name = nm;
    rec.classId = cid;
    if (pid) rec.platformId = pid;
    if (allowOverride) {
      for (const s of students) if (s !== rec && pid && s.platformId === pid) s.platformId = "";
    }
    rec.updatedAt = new Date().toISOString();
  } else {
    rec = { studentNo: no, name: nm, classId: cid, platformId: pid, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    students.push(rec);
  }
  await writeJson(STUDENTS, students);
  if (pid) await migrateEvents(pid, no);
  return rec;
}

/** 批量导入名单："学号,姓名,班级"（逗号/制表符/空格分隔），班级不存在则自动建 */
export async function importRoster(text) {
  const classes = loadClasses();
  const students = loadStudents();
  let added = 0;
  let updated = 0;
  let newClasses = 0;
  const errors = [];

  const lines = String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    if (/^学号|^studentNo/i.test(line)) continue; // 表头
    const parts = line.split(/[,，\t]+/).map((x) => x.trim()).filter(Boolean);
    if (parts.length < 2) { errors.push(`格式不对：${line.slice(0, 30)}`); continue; }
    const [no, name, cls] = parts;
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(no)) { errors.push(`学号非法：${no}`); continue; }
    let cid = "";
    if (cls) {
      let c = classes.find((x) => x.name === cls);
      if (!c) {
        c = { id: "c-" + Math.random().toString(36).slice(2, 8), name: cls.slice(0, 40), createdAt: new Date().toISOString() };
        classes.push(c);
        newClasses += 1;
      }
      cid = c.id;
    }
    const rec = students.find((s) => s.studentNo === no);
    if (rec) {
      rec.name = name;
      rec.classId = cid || rec.classId;
      rec.updatedAt = new Date().toISOString();
      updated += 1;
    } else {
      students.push({ studentNo: no, name, classId: cid, platformId: "", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      added += 1;
    }
  }
  await writeJson(CLASSES, classes);
  await writeJson(STUDENTS, students);
  return { added, updated, newClasses, errors };
}

/** 名单 + 使用量（来自events，可按学生统计） */
export function listStudentsWithStats(statsByStudent = {}) {
  return loadStudents().map((s) => ({
    ...s,
    turns: statsByStudent[s.studentNo]?.turns || 0,
    lastActive: statsByStudent[s.studentNo]?.last || "",
  }));
}
