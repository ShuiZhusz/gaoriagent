// 讯飞「语音评测 suntone」WebAPI —— 日语走"其他语种"通道
// 文档：https://www.xfyun.cn/doc/voiceservice/suntone/API.html
//
// 要点：
//   1) 日语用 sffc17cdb 这个私有地址（中英文是 s8e098720）
//   2) 音频格式只支持 mp3 / speex，不支持裸 PCM —— 所以先用 ffmpeg 把 WAV/PCM 转 mp3
//   3) 报文结构是 header / parameter.st / payload.data，跟旧版 open-ise 完全不同

import { spawn } from "node:child_process";
import { signedUrl, openWs } from "./xunfei.mjs";

const HOST = "cn-east-1.ws-api.xf-yun.com";
const PATH_JP = "/v1/private/sffc17cdb"; // 中英以外语种（含日语）
const URL_JP = `wss://${HOST}${PATH_JP}`;

// 异步转码：同步 execFileSync 会阻塞事件循环，并发时会卡住其他人的 SSE
function pcmToMp3(pcm) {
  return new Promise((resolve, reject) => {
    const p = spawn("ffmpeg", [
      "-hide_banner", "-loglevel", "error",
      "-f", "s16le", "-ar", "16000", "-ac", "1",
      "-i", "pipe:0", "-f", "mp3", "-",
    ]);
    const chunks = [];
    let stderr = "";
    const timer = setTimeout(() => {
      try { p.kill("SIGKILL"); } catch { /* ignore */ }
      reject(new Error("音频转码超时"));
    }, 10000);

    p.stdout.on("data", (c) => chunks.push(c));
    p.stderr.on("data", (c) => { if (stderr.length < 400) stderr += c.toString(); });
    p.on("error", (e) => { clearTimeout(timer); reject(e); });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new Error(`ffmpeg 退出码 ${code}：${stderr.slice(0, 200)}`));
    });
    p.stdin.on("error", () => { /* 进程提前退出时忽略 EPIPE */ });
    p.stdin.end(pcm);
  });
}

export async function assess(pcm, refText) {
  if (!process.env.XF_APP_ID) throw new Error("未配置讯飞 AppId");
  const lang = process.env.XF_ISE_LANG || "jp";
  const core = process.env.XF_ISE_CORE || "sent";

  let mp3;
  try {
    mp3 = await pcmToMp3(pcm);
  } catch (e) {
    throw new Error(`音频转 mp3 失败：${e.message}`);
  }

  const url = signedUrl(URL_JP, HOST, PATH_JP);
  const ws = await openWs(url, { timeoutMs: 30000 });

  return await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try { ws.close(); } catch { /* ignore */ }
      reject(new Error("评测超时"));
    }, 40000);

    let lastResult = null;
    let finalStatus = null;

    const finish = (fn, arg) => {
      clearTimeout(timer);
      try { ws.close(); } catch { /* ignore */ }
      fn(arg);
    };

    ws.addEventListener("message", (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }

      const code = msg.header?.code;
      if (code && code !== 0) {
        finish(reject, new Error(`评测失败 ${code}: ${msg.header?.message || ""}`));
        return;
      }

      const r = msg.payload?.result;
      if (r?.text) {
        try {
          const txt = Buffer.from(r.text, "base64").toString("utf8");
          lastResult = JSON.parse(txt);
          finalStatus = r.status ?? msg.header?.status;
        } catch { /* 忽略解析失败的单帧 */ }
      }

      if ((r?.status ?? msg.header?.status) === 2) {
        finish(resolve, parseResult(lastResult, refText));
      }
    });

    ws.addEventListener("error", () => finish(reject, new Error("评测连接中断")));
    ws.addEventListener("close", (e) => {
      if (!lastResult) finish(reject, new Error(`评测连接被关闭（${e.code}）`));
    });

    // 分包发送 mp3：第一帧 status 0，最后一帧 status 2（每帧都必须带音频，空音频会被拒）
    const CHUNK = 4096;
    let parts = [];
    for (let i = 0; i < mp3.length; i += CHUNK) parts.push(mp3.subarray(i, i + CHUNK));
    if (parts.length === 1) {
      const b = parts[0];
      const mid = Math.max(1, Math.floor(b.length / 2));
      parts = [b.subarray(0, mid), b.subarray(mid)];
      if (!parts[1].length) parts[1] = b.subarray(b.length - 1);
    }

    let seq = 0;
    parts.forEach((slice, i) => {
      const status = i === 0 ? 0 : i === parts.length - 1 ? 2 : 1;
      ws.send(JSON.stringify({
        header: { app_id: process.env.XF_APP_ID, status },
        parameter: status === 0
          ? {
              st: {
                lang,
                core,
                refText,
                result: { encoding: "utf8", compress: "raw", format: "json" },
              },
            }
          : undefined,
        payload: {
          data: {
            encoding: "lame",
            sample_rate: 16000,
            channels: 1,
            bit_depth: 16,
            status,
            seq,
            audio: slice.toString("base64"),
            frame_size: 0,
          },
        },
      }));
      seq += 1;
    });
  });
}

function parseResult(data, refText) {
  if (!data) return { total: null, accuracy: null, fluency: null, integrity: null, raw: "" };
  const words = data.result?.words || [];
  const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
  const overall = avg(words.map((w) => w.scores?.overall).filter((n) => typeof n === "number"));
  const pron = avg(words.map((w) => w.scores?.pronunciation).filter((n) => typeof n === "number"));
  return {
    total: data.scores?.overall ?? overall,
    accuracy: data.scores?.pronunciation ?? pron,
    fluency: data.scores?.fluency ?? null,
    integrity: data.scores?.integrity ?? null,
    words: words.length,
    refText: data.refText || refText,
  };
}
