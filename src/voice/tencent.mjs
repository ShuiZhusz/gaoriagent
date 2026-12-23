// 语音识别：腾讯云「一句话识别」SentenceRecognition（日语 16k_ja）。
// 只使用 Node 原生 fetch + crypto，无第三方依赖。
// .env:
//   TENCENT_SECRET_ID=...
//   TENCENT_SECRET_KEY=...
//   TENCENT_ASR_ENGINE=16k_ja   # 可选，日语默认 16k_ja

import crypto from "node:crypto";

const HOST = "asr.tencentcloudapi.com";
const SERVICE = "asr";
const ACTION = "SentenceRecognition";
const VERSION = "2019-06-14";
const TIMEOUT_MS = 30000;
const MAX_BASE64_LEN = 3 * 1024 * 1024; // 官方限制：Base64 后不超过 3MB、时长不超过 60s

function cfg() {
  return {
    secretId: process.env.TENCENT_SECRET_ID || "",
    secretKey: process.env.TENCENT_SECRET_KEY || "",
    engine: process.env.TENCENT_ASR_ENGINE || "16k_ja",
  };
}

export function ready() {
  const c = cfg();
  return Boolean(c.secretId && c.secretKey);
}

function sha256Hex(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

function hmacSha256(key, text) {
  return crypto.createHmac("sha256", key).update(text).digest();
}

export async function transcribe(pcm) {
  const c = cfg();
  if (!c.secretId || !c.secretKey) {
    throw new Error("未配置腾讯云语音识别密钥（TENCENT_SECRET_ID / TENCENT_SECRET_KEY）");
  }
  const audio = Buffer.isBuffer(pcm) ? pcm : Buffer.from(pcm || []);
  if (!audio.length) throw new Error("没有收到录音数据");

  const base64 = audio.toString("base64");
  if (base64.length > MAX_BASE64_LEN) throw new Error("录音过长，请控制在 30 秒以内");

  const body = JSON.stringify({
    EngSerViceType: c.engine,
    SourceType: 1,
    VoiceFormat: "pcm",
    Data: base64,
    DataLen: audio.length,
  });

  const timestamp = Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10); // UTC
  const canonicalHeaders =
    `content-type:application/json; charset=utf-8\nhost:${HOST}\nx-tc-action:${ACTION.toLowerCase()}\n`;
  const signedHeaders = "content-type;host;x-tc-action";
  const canonicalRequest = `POST\n/\n\n${canonicalHeaders}\n${signedHeaders}\n${sha256Hex(body)}`;
  const credentialScope = `${date}/${SERVICE}/tc3_request`;
  const stringToSign = `TC3-HMAC-SHA256\n${timestamp}\n${credentialScope}\n${sha256Hex(canonicalRequest)}`;
  const secretDate = hmacSha256("TC3" + c.secretKey, date);
  const secretService = hmacSha256(secretDate, SERVICE);
  const secretSigning = hmacSha256(secretService, "tc3_request");
  const signature = crypto.createHmac("sha256", secretSigning).update(stringToSign).digest("hex");
  const authorization =
    `TC3-HMAC-SHA256 Credential=${c.secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  let res;
  try {
    res = await fetch(`https://${HOST}/`, {
      method: "POST",
      headers: {
        Authorization: authorization,
        "Content-Type": "application/json; charset=utf-8",
        Host: HOST,
        "X-TC-Action": ACTION,
        "X-TC-Timestamp": String(timestamp),
        "X-TC-Version": VERSION,
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new Error(`腾讯云语音识别连接失败：${e.message || e}`);
  }

  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`腾讯云语音识别返回异常（HTTP ${res.status}）：${text.slice(0, 200)}`);
  }
  const response = data.Response || {};
  if (response.Error) {
    const code = response.Error.Code || "Error";
    const message = response.Error.Message || "";
    throw new Error(`识别失败 ${code}: ${message}`);
  }
  if (!res.ok) throw new Error(`腾讯云语音识别失败（HTTP ${res.status}）`);
  return String(response.Result || "").trim();
}
