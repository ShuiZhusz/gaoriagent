// 语音链路自检：验证腾讯云语音识别密钥是否能正常识别
// 用法（在服务器上）：
//   cd /opt/gaori && node scripts/voice_selftest.mjs
//
// 只会打印"成功/失败 + 原因"，不会消耗很多额度。

import { existsSync } from "node:fs";
import { transcribe, voiceInfo } from "../src/voice/index.mjs";

// 手动跑脚本时也要读到 .env（systemd 启动的服务是自动读的）
for (const f of [".env", "/opt/gaori/.env"]) {
  if (existsSync(f)) {
    try { process.loadEnvFile(f); break; } catch { /* 旧版 node 忽略 */ }
  }
}

const info = voiceInfo();
console.log("voice provider:", info);

// 2 秒 440Hz 正弦波（16k/16bit/mono），用来测 ASR 连通性（识别结果为空是正常的）
function tone(seconds = 2) {
  const rate = 16000;
  const n = rate * seconds;
  const buf = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i += 1) {
    const v = Math.sin((2 * Math.PI * 440 * i) / rate) * 0.2;
    buf.writeInt16LE(Math.round(v * 32767), i * 2);
  }
  return buf;
}

try {
  console.log("\n[1/1] 语音识别（送 2 秒测试音，识别为空也算连通成功）");
  const text = await transcribe(tone());
  console.log("  OK，返回：", JSON.stringify(text));
} catch (e) {
  console.log("  失败：", e.message);
}
