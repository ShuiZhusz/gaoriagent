// 模型接入层：OpenAI 兼容 / 雨课堂（预留）/ 本地演示（无 key 时）
//
// 两种给 key 的方式：
//   1) .env（推荐，服务端保存）：LLM_BASE_URL / LLM_API_KEY / LLM_MODEL
//   2) 页面右上角「设置」临时填（只存在浏览器 localStorage，随请求头透传，适合本地调试）
// 任何 OpenAI 兼容网关都能直接用（DeepSeek、vLLM、OneAPI、Azure OpenAI、校内代理）。

const TIMEOUT_MS = 90_000;

export function providerInfo(overrides = {}) {
  const envProvider = (process.env.LLM_PROVIDER || "").trim().toLowerCase();
  const key = overrides.apiKey || process.env.LLM_API_KEY || "";
  const provider = envProvider || (key ? "openai" : "mock");
  return {
    provider,
    baseUrl: overrides.baseUrl || process.env.LLM_BASE_URL || "https://api.deepseek.com/v1",
    model: overrides.model || process.env.LLM_MODEL || "deepseek-chat",
    hasKey: Boolean(key),
    temperature: Number(process.env.LLM_TEMPERATURE || 0.3),
    yktConfigured: Boolean(process.env.YKT_BASE_URL && process.env.YKT_APP_ID),
  };
}

async function* sseLines(res) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const parts = buf.split("\n\n");
    buf = parts.pop() || "";
    for (const part of parts) {
      for (const line of part.split("\n")) {
        const t = line.trim();
        if (t.startsWith("data:")) yield t.slice(5).trim();
      }
    }
  }
  if (buf.trim().startsWith("data:")) yield buf.trim().slice(5).trim();
}

async function openaiStream({ messages, onDelta, apiKey, baseUrl, model, signal }) {
  const info = providerInfo({ apiKey, baseUrl, model });
  const url = `${info.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);

  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${info.hasKey ? apiKey || process.env.LLM_API_KEY : ""}`,
      },
      body: JSON.stringify({
        model: info.model,
        messages,
        temperature: info.temperature,
        stream: true,
        max_tokens: 1200,
      }),
      signal: signal ? AbortSignal.any([ac.signal, signal]) : ac.signal,
      // 仅对浏览器传来的自定义 baseUrl 禁用重定向（防 SSRF 绕过）；服务端 .env 地址保持默认 follow
      redirect: baseUrl ? "error" : "follow",
    });
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => "");
    throw new Error(`模型服务返回 ${res.status}：${detail.slice(0, 300)}`);
  }

  let text = "";
  for await (const data of sseLines(res)) {
    if (data === "[DONE]") break;
    let json;
    try {
      json = JSON.parse(data);
    } catch {
      continue;
    }
    const delta = json.choices?.[0]?.delta?.content || "";
    if (delta) {
      text += delta;
      onDelta(delta);
    }
  }
  return { text };
}

// 雨课堂（学堂在线）模型接口预留位。
// 拿到官方文档后，把这里的 fetch 换成他们的签名/鉴权方式即可，其余代码不用动。
async function yuketangStream() {
  const base = process.env.YKT_BASE_URL;
  const appId = process.env.YKT_APP_ID;
  const secret = process.env.YKT_APP_SECRET;
  if (!base || !appId || !secret) {
    throw new Error(
      "未配置雨课堂接口：请在 .env 填 YKT_BASE_URL / YKT_APP_ID / YKT_APP_SECRET，或先用 LLM_PROVIDER=openai。",
    );
  }
  // TODO: 按官方文档补签名（通常为 appId + timestamp + HMAC-SHA256），再发起流式请求。
  throw new Error(
    "雨课堂接口还没接上：请在 src/providers.mjs 的 yuketangStream() 里补签名与请求体，接口形状见 README 与 src/ykt.mjs。",
  );
}

function mockStream({ messages, onDelta, hits }) {
  const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  const lines = [
    "【本地演示模式】还没配置模型密钥，下面是检索结果自检，不是最终回答。",
    "",
    `你的问题：${lastUser.slice(0, 60)}`,
    "",
    "【检索命中】",
    ...(hits.length
      ? hits.map((h, i) => `${i + 1}. ${h.item.source}（第${h.item.lesson}课·${h.item.kind}）得分 ${h.score.toFixed(2)}`)
      : ["没有命中课程资料。"]),
    "",
    "把服务器 .env 里的 LLM_API_KEY 填上（DeepSeek 或任意 OpenAI 兼容接口），重启服务后就是正式回答。",
  ];
  const text = lines.join("\n");
  onDelta(text);
  return { text };
}

export async function streamChat(opts) {
  const info = providerInfo({ apiKey: opts.apiKey, baseUrl: opts.baseUrl, model: opts.model });
  if (!info.hasKey) return mockStream(opts);
  if (info.provider === "yuketang") return yuketangStream(opts);
  return openaiStream(opts);
}
