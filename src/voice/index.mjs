// 语音能力统一入口：VOICE_PROVIDER=xunfei | mock
import * as xunfei from "./xunfei.mjs";

export function voiceInfo() {
  const provider = (process.env.VOICE_PROVIDER || "").toLowerCase() || (xunfei.xunfeiReady() ? "xunfei" : "mock");
  return {
    provider,
    ready: provider === "xunfei" ? xunfei.xunfeiReady() : true,
    ttsVoice: process.env.XF_TTS_VCN || "",
    lang: process.env.XF_IAT_LANG || "ja_jp",
  };
}

function silentWav(seconds) {
  const rate = 16000;
  const samples = Math.floor(rate * seconds);
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(samples * 2, 40);
  return buf;
}

export async function transcribe(audio) {
  const p = voiceInfo().provider;
  if (p === "xunfei") return xunfei.transcribe(audio);
  // 演示模式：没有密钥时给一句固定日语，用来跑通"录音→识别→回复→播放"的链路
  await new Promise((r) => setTimeout(r, 400));
  return "すみません、もう一度お願いします。";
}

export async function synthesize(text) {
  const p = voiceInfo().provider;
  if (p === "xunfei") return xunfei.synthesize(text);
  await new Promise((r) => setTimeout(r, 120));
  return silentWav(Math.min(6, Math.max(0.8, text.length * 0.09)));
}
