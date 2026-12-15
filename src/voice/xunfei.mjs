// 语音供应商：讯飞开放平台（日语听写 / 日语合成）
// 依赖 Node 22 自带 WebSocket，无第三方包。
//
// .env:
//   VOICE_PROVIDER=xunfei
//   XF_APP_ID=...
//   XF_API_KEY=...
//   XF_API_SECRET=...
//   XF_IAT_LANG=ja_jp          # 讯飞日语的 language 参数，需在控制台确认
//   XF_TTS_VCN=x4_lingxiaoxuan_oral   # 日语发音人，需在控制台选好后填
//   XF_ISE_URL=wss://ise-api.xfyun.cn/v2/open-ise   # 发音评测（可留空则不评测）

import crypto from "node:crypto";

const IAT_URL = "wss://iat-api.xfyun.cn/v2/iat";
const TTS_URL = "wss://tts-api.xfyun.cn/v2/tts";
const ISE_URL = "wss://ise-api.xfyun.cn/v2/open-ise";

function cfg() {
  return {
    appId: process.env.XF_APP_ID || "",
    apiKey: process.env.XF_API_KEY || "",
    apiSecret: process.env.XF_API_SECRET || "",
    lang: process.env.XF_IAT_LANG || "ja_jp",
    vcn: process.env.XF_TTS_VCN || "",
  };
}

export function xunfeiReady() {
  const c = cfg();
  return Boolean(c.appId && c.apiKey && c.apiSecret);
}

// 讯飞 WebSocket 鉴权：HMAC-SHA256(apiSecret, "host: x\ndate: y\nGET /path HTTP/1.1")
export function signedUrl(base, host, path) {
  const c = cfg();
  const date = new Date().toUTCString();
  const origin = `host: ${host}\ndate: ${date}\nGET ${path} HTTP/1.1`;
  const signature = crypto.createHmac("sha256", c.apiSecret).update(origin).digest("base64");
  const authOrigin = `api_key="${c.apiKey}", algorithm="hmac-sha256", headers="host date request-line", signature="${signature}"`;
  const authorization = Buffer.from(authOrigin).toString("base64");
  const u = new URL(base);
  u.searchParams.set("authorization", authorization);
  u.searchParams.set("date", date);
  u.searchParams.set("host", host);
  return u.toString();
}

export function openWs(url, { timeoutMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => {
      try { ws.close(); } catch { /* ignore */ }
      reject(new Error("语音服务连接超时"));
    }, timeoutMs);
    ws.addEventListener("open", () => { clearTimeout(timer); resolve(ws); }, { once: true });
    ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("语音服务连接失败（检查 AppId/Key/网络）")); }, { once: true });
  });
}

/**
 * 语音识别：把一段音频转成日语文本
 * @param {Buffer} audio 16k/16bit/单声道 PCM，或带头的 wav（前端转码后上传）
 */
export async function transcribe(audio) {
  const c = cfg();
  if (!xunfeiReady()) throw new Error("未配置讯飞密钥");

  const url = signedUrl(IAT_URL, "iat-api.xfyun.cn", "/v2/iat");
  const ws = await openWs(url);

  const text = await new Promise((resolve, reject) => {
    let result = "";
    let timerSend = null;
    let done = false;

    // 统一收尾：清定时器、关连接，避免超时后仍在推帧
    const finish = (fn, arg) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (timerSend) clearInterval(timerSend);
      try { ws.close(); } catch { /* ignore */ }
      fn(arg);
    };

    const timer = setTimeout(() => finish(reject, new Error("识别超时")), 25000);

    ws.addEventListener("message", (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.code && msg.code !== 0) {
        finish(reject, new Error(`识别失败 ${msg.code}: ${msg.message || ""}`));
        return;
      }
      const data = msg.data;
      if (!data || !data.result) return;
      const ws0 = data.result.ws || [];
      const piece = ws0.map((w) => (w.cw || []).map((x) => x.w).join("")).join("");
      if (data.result.pgs === "rpl" && data.result.rg) {
        // 动态修正：替换指定区间
        const [a, b] = data.result.rg;
        const arr = Array.from(result);
        result = arr.slice(0, a).join("") + piece + arr.slice(b).join("");
      } else {
        result += piece;
      }
      if (data.status === 2) finish(resolve, result);
    });

    ws.addEventListener("error", () => finish(reject, new Error("识别连接中断")));

    // 16k 16bit mono：每 40ms 一个 1280 字节帧
    const CHUNK = 1280;
    let offset = 0;
    const sendFirst = () => {
      const buf = audio.subarray(0, CHUNK);
      offset = buf.length;
      ws.send(JSON.stringify({
        common: { app_id: c.appId },
        business: { language: c.lang, domain: "iat", accent: "mandarin", vad_eos: 2000 },
        data: { status: 0, format: "audio/L16;rate=16000", encoding: "raw", audio: buf.toString("base64") },
      }));
    };

    sendFirst();
    timerSend = setInterval(() => {
      if (done) { clearInterval(timerSend); return; }
      if (offset >= audio.length) {
        clearInterval(timerSend);
        try {
          ws.send(JSON.stringify({ data: { status: 2, format: "audio/L16;rate=16000", encoding: "raw", audio: "" } }));
        } catch { finish(reject, new Error("识别连接已关闭")); }
        return;
      }
      const buf = audio.subarray(offset, offset + CHUNK);
      offset += buf.length;
      try {
        ws.send(JSON.stringify({ data: { status: 1, format: "audio/L16;rate=16000", encoding: "raw", audio: buf.toString("base64") } }));
      } catch { finish(reject, new Error("识别连接已关闭")); }
    }, 40);
  });

  return String(text).trim();
}

/** 语音合成：返回 mp3 Buffer */
export async function synthesize(text) {
  const c = cfg();
  if (!xunfeiReady() || !c.vcn) throw new Error("未配置讯飞语音合成（缺少 XF_TTS_VCN 发音人）");

  const url = signedUrl(TTS_URL, "tts-api.xfyun.cn", "/v2/tts");
  const ws = await openWs(url);

  const chunks = [];
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("合成超时")), 25000);
    ws.addEventListener("message", (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.code && msg.code !== 0) {
        clearTimeout(timer);
        reject(new Error(`合成失败 ${msg.code}: ${msg.message || ""}`));
        return;
      }
      if (msg.data?.audio) chunks.push(Buffer.from(msg.data.audio, "base64"));
      if (msg.data?.status === 2) {
        clearTimeout(timer);
        try { ws.close(); } catch { /* ignore */ }
        resolve();
      }
    });
    ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("合成连接中断")); });
    ws.send(JSON.stringify({
      common: { app_id: c.appId },
      business: { aue: "lame", sfl: 1, vcn: c.vcn, tte: "UTF8", speed: 50, volume: 60, pitch: 50 },
      data: { status: 2, text: Buffer.from(text, "utf8").toString("base64") },
    }));
  });

  return Buffer.concat(chunks);
}
