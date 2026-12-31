/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* ============================================================
   PromptVault · 搜索 / 相似度核心（v0.3.11 抽出，纯函数、不依赖界面，可在 Node 里直接单测）
   - 关键词模式 kw：所有词都要命中（原文包含）
   - 语义模式 sem：同义词表展开后按命中权重打分排序
   - 模糊模式 fz（v0.4）：词里的字按顺序跳着命中也算（漏字 / 简写也能搜到）
   - 相似素材包：按「共同标签 + 文本 2-gram 重合度」算 0~1 的相似分，纯本地计算，不联网
   ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.PVSearch = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const SYN = {
    '水壶': ['电水壶', '热水壶', '烧水壶', 'kettle'], '电水壶': ['水壶', '热水壶', 'kettle'],
    '白底': ['纯白背景', '白背景', 'white background', '冷调'], '空气炸锅': ['炸锅', 'airfryer', '薯条'],
    '咖啡机': ['咖啡', 'coffee', '吧台'], '台灯': ['灯', 'lamp', '书房', '暖光'],
    '面包机': ['烤面包机', '吐司', 'toaster'], '料理机': ['破壁机', '榨汁机', 'blender', '果汁'],
    '不锈钢': ['拉丝', 'steel', '金属'], '暖光': ['暖色', '暖调', 'warm', '暖黄'],
    '奶油风': ['奶油色', 'cream'], '高级感': ['高级', '质感', '杂志感'], '小家电': ['家电', '厨房电器'],
  };
  const SYN_KEYS = Object.keys(SYN);
  // 字段权重：标题 > 标签 > 正文（提示词+模型+备注）> 变量 > 文件夹
  const WEIGHT = { title: 6, tags: 5, body: 3, vars: 1.5, folder: 1 };
  const FIELD_KEYS = Object.keys(WEIGHT);

  const lower = (v) => String(v == null ? '' : v).toLowerCase();
  const uniq = (arr) => Array.from(new Set(arr));

  /**
   * 把一条素材包 + 它的全部轮次压成各字段的小写文本（只算一次，缓存在界面层）
   * 拼接顺序与 v0.2.4 起的 hay(l) 完全一致，保证「关键词 / 语义」两种旧模式的匹配结果不变
   */
  function buildFields(line, rounds, toolNameOf) {
    const rs = Array.isArray(rounds) ? rounds : [];
    const body = rs.map((r) => `${r.pos || ''} ${r.neg || ''} ${r.note || ''} ${toolNameOf ? toolNameOf(r.model) : (r.model || '')}`).join(' ');
    const vars = Object.keys(line.vars || {}).join(' ') + ' ' + Object.values(line.vars || {}).join(' ');
    return {
      title: lower(line.title), folder: lower(line.folder), tags: lower((line.tags || []).join(' ')),
      body: lower(body), vars: lower(vars),
    };
  }

  /** 所有字段拼成一段（关键词模式「且」匹配用） */
  function hayOf(fields) {
    const f = fields || {};
    return [f.title, f.folder, f.tags, f.body, f.vars].join(' ');
  }

  /** 同义词展开（输入已小写）；结果去重并转小写 */
  function expand(tok) {
    const out = [tok];
    SYN_KEYS.forEach((k) => { if (tok.includes(k) || k.includes(tok)) out.push(k, ...SYN[k]); });
    return uniq(out.map(lower));
  }

  /** 词在字段里的加权命中分（标题 > 标签 > 工具 > 提示词 > 变量 > 文件夹） */
  function exactScore(fields, term) {
    let s = 0;
    for (let i = 0; i < FIELD_KEYS.length; i++) {
      const k = FIELD_KEYS[i];
      if (fields[k] && fields[k].indexOf(term) >= 0) s += WEIGHT[k];
    }
    return s;
  }

  /** 模糊命中：词里的每个字按先后顺序出现在文本里，且首尾跨度别太离谱（防止满屏乱命中） */
  function fuzzyHit(term, text) {
    if (!term || term.length < 2) return false;
    let i = 0, first = -1, last = -1;
    for (let j = 0; j < text.length && i < term.length; j++) {
      if (text.charAt(j) === term.charAt(i)) {
        if (first < 0) first = j;
        last = j;
        i++;
      }
    }
    if (i < term.length) return false;
    return (last - first + 1) <= term.length * 5 + 8;
  }

  /**
   * 给一条素材包按搜索词打分；返回 0 表示不匹配，>0 表示匹配（分越高越相关）
   * mode：'kw' 关键词（且，原文包含）｜'sem' 语义（同义词加权）｜'fz' 模糊（且，漏字可中）
   */
  function scoreTokens(fields, tokens, mode) {
    const toks = Array.isArray(tokens) ? tokens : [];
    if (!toks.length) return 0;
    if (mode === 'sem') {
      // 与旧版「语义」完全一致：命中主词一次 +3，命中每个同义词 +1.2（同一同义词只算一次）
      const hay = hayOf(fields);
      let s = 0;
      for (let i = 0; i < toks.length; i++) {
        const xs = expand(toks[i]).filter((x) => x.length >= 2);
        for (let k = 0; k < xs.length; k++) {
          if (hay.indexOf(xs[k]) >= 0) s += xs[k] === toks[i] ? 3 : 1.2;
        }
      }
      return s;
    }
    const hay = hayOf(fields);
    if (mode === 'fz') {
      let s = 0;
      for (let i = 0; i < toks.length; i++) {
        const t = toks[i];
        const ex = exactScore(fields, t);
        if (ex > 0) s += ex;
        else if (fuzzyHit(t, hay)) s += 1.5;
        else return 0; // 模糊模式也要求每个词都命中
      }
      return s;
    }
    // 默认 'kw'：每个词都必须原文包含；命中分只用于同条件下的排序参考
    let s = 0;
    for (let i = 0; i < toks.length; i++) {
      if (hay.indexOf(toks[i]) < 0) return 0;
      s += Math.max(1, exactScore(fields, toks[i]));
    }
    return s;
  }

  /* ---------------- 相似素材包（纯本地字面相似，不联网） ---------------- */
  /** 文本切成特征集合：英文/数字按词，中文按 2 字滑窗（单字成词时保留单字） */
  function tokensOf(text) {
    const set = new Set();
    const s = lower(text);
    const words = s.match(/[a-z0-9]{2,}/g) || [];
    words.forEach((w) => set.add(w));
    const cjk = s.replace(/[^\u3400-\u9fff]+/g, ' ');
    cjk.split(/\s+/).forEach((seg) => {
      if (!seg) return;
      if (seg.length === 1) set.add(seg);
      for (let i = 0; i + 1 < seg.length; i++) set.add(seg.slice(i, i + 2));
    });
    return set;
  }

  /**
   * 预先算好一条素材包的「标签集合 + 文本特征集合」，批量算相似度时不用重复切词
   * item：{ tags: string[], text: string }
   */
  function prepare(item) {
    const tags = (item && Array.isArray(item.tags)) ? item.tags : [];
    const text = (item && item.text) || '';
    return {
      tags: new Set(tags.map(lower)),
      toks: tokensOf(tags.join(' ') + ' ' + text),
    };
  }

  /** 用预先算好的特征算相似度 0~1：标签部分占 0.6，文本特征 Dice 系数占 0.4 */
  function similarityPrepared(a, b) {
    let shared = 0;
    a.tags.forEach((t) => { if (b.tags.has(t)) shared++; });
    const tagPart = (a.tags.size + b.tags.size) ? (2 * shared) / (a.tags.size + b.tags.size) : 0;
    let inter = 0;
    a.toks.forEach((x) => { if (b.toks.has(x)) inter++; });
    const textPart = (a.toks.size + b.toks.size) ? (2 * inter) / (a.toks.size + b.toks.size) : 0;
    return Math.round((tagPart * 0.6 + textPart * 0.4) * 1000) / 1000;
  }

  /**
   * 两条素材包的相似度 0~1：标签 Jaccard（有共同标签权重最高）占 0.6，文本特征 Dice 系数占 0.4
   * item：{ tags: string[], text: string }
   */
  function similarity(a, b) {
    return similarityPrepared(prepare(a), prepare(b));
  }

  /** 在候选池里找与 target 最相似的 n 条（低于阈值 0.08 的不要） */
  function topSimilar(target, pool, n) {
    const out = [];
    const list = Array.isArray(pool) ? pool : [];
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (!p || p.id === target.id) continue;
      const s = similarity(target, p);
      if (s >= 0.08) out.push({ id: p.id, score: s });
    }
    out.sort((x, y) => y.score - x.score);
    return out.slice(0, n || 5);
  }

  /** 从参数文本里读比例（--ar 3:4 或 比例 3:4）；读不到返回空串 */
  function deriveAr(text) {
    const s = String(text || '');
    const m = s.match(/--ar\s+([\d:]+)/) || s.match(/比例\s*[:：]?\s*([\d:]+)/);
    return m ? m[1] : '';
  }

  /** 把搜索框里的整句按空白切成词（小写、去空） */
  function tokenize(q) {
    return String(q == null ? '' : q).trim().toLowerCase().split(/\s+/).filter(Boolean);
  }

  return { SYN, SYN_KEYS, WEIGHT, buildFields, hayOf, expand, exactScore, fuzzyHit, scoreTokens, tokensOf, prepare, similarityPrepared, similarity, topSimilar, deriveAr, tokenize };
});
