// 学堂在线 AI 课三方应用：参数解密与验签
// 文档要点：
//   1) 跳转链接形如 https://我们的域名/xxx/?s=<URL-safe Base64 的 AES 密文>
//   2) 密文用 AES-ECB + PKCS7，密钥 aes_key 由学堂在线提供
//   3) 解密后是 JSON，含业务字段 + timestamp + sign
//   4) sign = HMAC-SHA256(secret_key, "k=v&k=v"（按 key ASCII 升序）) 的十六进制
//   5) timestamp 与服务器时间偏差需 ≤300 秒

import crypto from "node:crypto";

function keys() {
  return {
    aesKey: process.env.YKT_AES_KEY || "",
    secretKey: process.env.YKT_SECRET_KEY || "",
    tolerateSec: Number(process.env.YKT_TIME_TOLERANCE || 300),
    strict: process.env.YKT_STRICT === "1",
  };
}

export function yktConfigured() {
  const k = keys();
  return Boolean(k.aesKey && k.secretKey);
}

/** URL-safe base64 → Buffer */
function b64urlDecode(str) {
  const s = String(str).replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  return Buffer.from(s + pad, "base64");
}

export function decryptParams(s) {
  const { aesKey } = keys();
  if (!aesKey) throw new Error("未配置 YKT_AES_KEY");
  const key = Buffer.from(aesKey, "utf8");
  const algo = key.length === 16 ? "aes-128-ecb" : key.length === 24 ? "aes-192-ecb" : "aes-256-ecb";
  const decipher = crypto.createDecipheriv(algo, key, null);
  decipher.setAutoPadding(true);
  const plain = Buffer.concat([decipher.update(b64urlDecode(s)), decipher.final()]).toString("utf8");
  return JSON.parse(plain);
}

export function signOf(data, secretKey) {
  const pairs = Object.keys(data)
    .filter((k) => k !== "sign")
    .sort()
    .map((k) => `${k}=${data[k]}`);
  return crypto.createHmac("sha256", secretKey).update(pairs.join("&")).digest("hex");
}

export function verifySign(data) {
  const { secretKey } = keys();
  if (!secretKey) throw new Error("未配置 YKT_SECRET_KEY");
  const received = data.sign;
  if (!received) return false;
  const calc = signOf(data, secretKey);
  if (calc.length !== String(received).length) return false;
  return crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(String(received)));
}

export function verifyTimestamp(ts) {
  const { tolerateSec } = keys();
  const t = Number(ts);
  if (!Number.isFinite(t)) return false;
  return Math.abs(Date.now() / 1000 - t) <= tolerateSec;
}

/**
 * 完整处理：解密 → 时间戳 → 验签
 * 返回 { ok, data, error, verified }
 */
export function handleParams(s) {
  if (!s) return { ok: false, error: "NO_PARAM", verified: false };
  if (!yktConfigured()) {
    // 没配密钥时不能验签，但把 s 原样留痕，方便排查
    return { ok: false, error: "NOT_CONFIGURED", verified: false };
  }
  try {
    const data = decryptParams(s);
    if (!verifyTimestamp(data.timestamp)) return { ok: false, error: "TIMESTAMP_ERROR", verified: false };
    if (!verifySign(data)) return { ok: false, error: "SIGN_ERROR", verified: false };
    return { ok: true, data, verified: true };
  } catch (e) {
    return { ok: false, error: "API_ERROR", message: String(e.message || e), verified: false };
  }
}
