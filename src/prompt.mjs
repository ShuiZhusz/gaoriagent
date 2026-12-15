// 提示词拼装：agent 定义在 src/agents.mjs，这里负责把「角色设定 + 检索资料 + 本轮参数」拼成 messages

import { agentCommon } from "./agents.mjs";

function trimHistory(history, max = 8) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && m.content)
    .slice(-max)
    .map((m) => ({ role: m.role, content: String(m.content).slice(0, 1500) }));
}

function modeHint(agent, mode) {
  if (!mode) return "本轮未预设任务，请自行判断。";
  const m = (agent.modes || []).find((x) => x.id === mode);
  if (!m) return "本轮未预设任务，请自行判断。";
  return `本轮界面预设：${m.label}。除非学生明显在问别的，按该任务输出。`;
}

export function buildMessages({ agent, message, history, hits = [], mode, lesson, length, extraSystem = "" }) {
  const parts = [agentCommon(), agent.system, extraSystem].filter(Boolean);

  if (agent.retrieval) {
    const refs = hits.length
      ? hits
          .map(
            (h, i) =>
              `[资料${i + 1}] 出处：${h.item.source}｜类型：${h.item.kind}${
                h.item.lesson ? `｜第${h.item.lesson}课` : ""
              }\n${h.item.text.slice(0, 900)}`,
          )
          .join("\n\n")
      : "（本轮没有检索到课程资料，按通用日语知识回答，并注明“不在本课讲义范围内”。）";
    parts.push(`# 参考资料（本轮检索结果）\n${refs}`);
  }

  const lengthHint =
    { short: "学生选择：简短（≤80 字）。", detail: "学生选择：详细（≤600 字，4 句例句）。" }[length] ||
    "学生选择：中等（≤250 字，2–3 句例句）。";

  parts.push(
    `# 本轮参数\n${modeHint(agent, mode)}\n${lengthHint}${lesson ? `\n学生指定课文：第${lesson}课。` : ""}`,
  );

  return [
    { role: "system", content: parts.join("\n\n") },
    ...trimHistory(history),
    { role: "user", content: String(message).slice(0, 4000) },
  ];
}
