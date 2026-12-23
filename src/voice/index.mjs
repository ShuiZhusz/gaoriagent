// 语音能力统一入口：VOICE_PROVIDER=xunfei | mock
import * as xunfei from "./xunfei.mjs";

export function voiceInfo() {
  const provider = (process.env.VOICE_PROVIDER || "").toLowerCase() || (xunfei.xunfeiReady() ? "xunfei" : "mock");
  return {
    provider,
    ready: provider === "xunfei" ? xunfei.xunfeiReady() : true,
    lang: process.env.XF_IAT_LANG || "ja_jp",
  };
}

export async function transcribe(audio) {
  const p = voiceInfo().provider;
  if (p === "xunfei") return xunfei.transcribe(audio);
  // 演示模式：没有密钥时给一句固定日语，用来跑通"录音→识别→回复→播放"的链路
  await new Promise((r) => setTimeout(r, 400));
  return "すみません、もう一度お願いします。";
}
