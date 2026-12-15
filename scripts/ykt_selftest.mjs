// 学堂在线加密参数自测：本地造一个 ?s=，再用我们的解密/验签跑一遍
// 用法：node scripts/ykt_selftest.mjs
import crypto from "node:crypto";

process.env.YKT_AES_KEY = process.env.YKT_AES_KEY || "0123456789abcdef"; // 16 字节测试密钥
process.env.YKT_SECRET_KEY = process.env.YKT_SECRET_KEY || "test-secret-key";

const { decryptParams, signOf, handleParams } = await import("../src/ykt.mjs");

function encrypt(obj) {
  const key = Buffer.from(process.env.YKT_AES_KEY, "utf8");
  const algo = key.length === 16 ? "aes-128-ecb" : key.length === 24 ? "aes-192-ecb" : "aes-256-ecb";
  const cipher = crypto.createCipheriv(algo, key, null);
  const out = Buffer.concat([cipher.update(JSON.stringify(obj), "utf8"), cipher.final()]);
  return out.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

const payload = {
  userId: "2026A001",
  courseId: "course-9527",
  classId: "class-3",
  timestamp: String(Math.floor(Date.now() / 1000)),
};
payload.sign = signOf(payload, process.env.YKT_SECRET_KEY);

const s = encrypt(payload);
console.log("生成的 s:", s.slice(0, 48) + "…");

const dec = decryptParams(s);
console.log("解密结果:", JSON.stringify(dec));

const ok = handleParams(s);
console.log("完整校验:", JSON.stringify(ok));

// 篡改一个字段，验签必须失败
const tampered = { ...payload, userId: "2026A999" };
const sBad = encrypt(tampered);
const bad = handleParams(sBad);
console.log("篡改后校验:", bad.error, "(应为 SIGN_ERROR)");

// 过期时间戳
const old = { ...payload, timestamp: String(Math.floor(Date.now() / 1000) - 3600) };
old.sign = signOf(old, process.env.YKT_SECRET_KEY);
console.log("过期时间戳:", handleParams(encrypt(old)).error, "(应为 TIMESTAMP_ERROR)");
