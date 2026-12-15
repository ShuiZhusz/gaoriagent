import fs from "node:fs";
import { execFileSync } from "node:child_process";

try { process.loadEnvFile("/opt/gaori/.env"); } catch { /* ignore */ }

// 没有测试音频就现做一段：TTS 合成 → ffmpeg 转 16k PCM
if (!fs.existsSync("/tmp/p.pcm")) {
  const { synthesize } = await import("../src/voice/xunfei.mjs");
  const mp3 = await synthesize("はじめまして、田中と申します。本日はよろしくお願いいたします。");
  fs.writeFileSync("/tmp/p.mp3", mp3);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", "/tmp/p.mp3", "-ar", "16000", "-ac", "1", "-f", "s16le", "/tmp/p.pcm"]);
}

function pcmToWav(pcm) {
  const b = Buffer.alloc(44 + pcm.length);
  b.write("RIFF", 0); b.writeUInt32LE(36 + pcm.length, 4); b.write("WAVE", 8);
  b.write("fmt ", 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(pcm.length, 40);
  pcm.copy(b, 44);
  return b;
}

const wav = pcmToWav(fs.readFileSync("/tmp/p.pcm"));
const t0 = Date.now();
const r = await fetch("http://127.0.0.1/api/speak", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ audio: wav.toString("base64"), mode: "s1" }),
});
const reader = r.body.getReader();
const dec = new TextDecoder();
let buf = "";
let full = "";
let score = null;
let audios = 0;
while (true) {
  const { value, done } = await reader.read();
  if (done) break;
  buf += dec.decode(value, { stream: true });
  const parts = buf.split("\n\n");
  buf = parts.pop() || "";
  for (const p of parts) {
    const t = p.trim();
    if (!t.startsWith("data:")) continue;
    const e = JSON.parse(t.slice(5));
    if (e.type === "delta") full += e.text;
    else if (e.type === "audio") audios += 1;
    else if (e.type === "score") score = e.score;
    else if (e.type === "transcript") console.log("识别：", e.text);
  }
}
console.log("音频段:", audios, "| 耗时:", Date.now() - t0, "ms");
console.log("评分：", JSON.stringify(score));
console.log("\n" + full);
