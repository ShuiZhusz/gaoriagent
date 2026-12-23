// 语音识别统一入口：腾讯云一句话识别（日语 16k_ja）
import * as tencent from "./tencent.mjs";

export function voiceInfo() {
  return {
    provider: "tencent",
    ready: tencent.ready(),
    lang: process.env.TENCENT_ASR_ENGINE || "16k_ja",
  };
}

export async function transcribe(pcm) {
  return tencent.transcribe(pcm);
}
