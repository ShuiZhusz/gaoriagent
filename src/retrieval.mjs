// 轻量中文/日文检索：字符二元组 + BM25，零依赖。
// 不引入分词器，是因为日中混排用 bigram 召回已经足够稳，且启动快。

const CJK_PUNCT =
  /[\s\u3000-\u303f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65、。！？「」『』（）【】〈〉《》・…—～\-_.,!?;:'"()[\]{}/\\|*#@$%^&+=`~]/g;

export function normalize(text) {
  return String(text)
    .normalize("NFKC")
    .toLowerCase()
    .replace(CJK_PUNCT, "");
}

function bigrams(norm) {
  const out = [];
  if (norm.length === 1) out.push(norm);
  for (let i = 0; i < norm.length - 1; i += 1) out.push(norm.slice(i, i + 2));
  return out;
}

const K1 = 1.4;
const B = 0.75;

export class Retriever {
  constructor(items) {
    this.items = items;
    this.df = new Map();
    this.docTerms = [];
    let totalLen = 0;

    for (const item of items) {
      const norm = normalize(item.text);
      const terms = new Set(bigrams(norm));
      this.docTerms.push(terms);
      totalLen += norm.length;
      for (const t of terms) this.df.set(t, (this.df.get(t) || 0) + 1);
    }
    this.N = items.length;
    this.avgdl = totalLen / Math.max(1, this.N);
    this.docLen = items.map((it) => normalize(it.text).length);
  }

  idf(term) {
    const df = this.df.get(term) || 0;
    return Math.log(1 + (this.N - df + 0.5) / (df + 0.5));
  }

  search(query, { topK = 6, lesson = 0 } = {}) {
    const qTerms = [...new Set(bigrams(normalize(query)))];
    if (!qTerms.length) return [];
    const scores = new Float64Array(this.N);

    for (const term of qTerms) {
      const idf = this.idf(term);
      if (idf <= 0) continue;
      for (let i = 0; i < this.N; i += 1) {
        if (!this.docTerms[i].has(term)) continue;
        const f = 1; // 文档内用集合，不做词频加权：长文档里重复出现并不更相关
        const denom = f + K1 * (1 - B + (B * this.docLen[i]) / this.avgdl);
        scores[i] += (idf * f * (K1 + 1)) / denom;
      }
    }

    const ranked = [];
    for (let i = 0; i < this.N; i += 1) {
      if (scores[i] <= 0) continue;
      let s = scores[i];
      const it = this.items[i];
      if (lesson && it.lesson === lesson) s *= 1.45; // 指定课文时优先本课材料
      ranked.push({ item: it, score: s });
    }

    // 学生明确说了“第X课”就锁定那一课，避免大纲/别课的条目挤掉本课课文
    if (lesson) {
      const own = ranked.filter((r) => r.item.lesson === lesson);
      if (own.length >= 2) {
        ranked.length = 0;
        ranked.push(...own);
      }
    }

    ranked.sort((a, b) => b.score - a.score);

    const picked = [];
    const seen = new Set();
    for (const r of ranked) {
      const key = r.item.text.slice(0, 60);
      if (seen.has(key)) continue;
      seen.add(key);
      picked.push(r);
      if (picked.length >= topK) break;
    }
    return picked;
  }
}

export function detectLesson(text) {
  const m = String(text).match(/第\s*([0-9一二三四五六七八九十]+)\s*[课課]/);
  if (!m) return 0;
  const raw = m[1];
  if (/^[0-9]+$/.test(raw)) return Number(raw);
  const map = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  return map[raw] || 0;
}
