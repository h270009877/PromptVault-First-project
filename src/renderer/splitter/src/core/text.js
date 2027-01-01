/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/**
 * 文本基础工具：保留原文、分句、关键词命中、颜色/材质词典与括号检查。
 * 这一层不依赖 DOM，可在 Node 里单独测试。
 */

let idSeed = 0;
export function uid(prefix = "id") {
  idSeed += 1;
  return `${prefix}_${idSeed.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function countChars(text) {
  return [...String(text || "")].length;
}

export function isAsciiTerm(term) {
  return /^[a-z0-9][a-z0-9\s._+-]*$/i.test(term);
}

/** 中文子串命中；纯英文/数字词要求词边界，避免 cat 命中 delicate。 */
// v0.2.24：英文词的正则按「词 + 标志」缓存复用；提示词拆解会拿同一批词反复匹配几百段文本，
// 原来每次 hasTerm/countTerm 都 new RegExp，属于纯重复开销
const asciiReCache = new Map();
function asciiTermRegex(needle, flags) {
  const key = flags + "\u0000" + needle;
  let re = asciiReCache.get(key);
  if (!re) {
    re = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(needle).replace(/\s+/g, "\\s+")}(?=$|[^a-z0-9])`, flags);
    if (asciiReCache.size > 4000) asciiReCache.clear();
    asciiReCache.set(key, re);
  }
  return re;
}
export function hasTerm(text, term) {
  const source = String(text || "");
  const needle = String(term || "");
  if (!needle) return false;
  if (isAsciiTerm(needle)) {
    return asciiTermRegex(needle, "i").test(source);
  }
  return source.toLowerCase().includes(needle.toLowerCase());
}

export function countTerm(text, term) {
  const source = String(text || "").toLowerCase();
  const needle = String(term || "").toLowerCase();
  if (!needle) return 0;
  if (isAsciiTerm(needle)) {
    return [...source.matchAll(asciiTermRegex(needle, "gi"))].length;
  }
  let count = 0;
  let from = 0;
  while (true) {
    const idx = source.indexOf(needle, from);
    if (idx < 0) break;
    count += 1;
    from = idx + needle.length;
  }
  return count;
}

export function matchKeywords(text, keywords) {
  const byLower = new Map();
  for (const [term, weight] of Object.entries(keywords || {})) {
    const count = countTerm(text, term);
    if (count > 0) {
      const key = term.toLowerCase();
      const old = byLower.get(key);
      if (!old || weight > old.weight) byLower.set(key, { term, weight, count });
    }
  }
  const matches = [...byLower.values()];
  return matches.sort((a, b) => b.weight - a.weight || b.term.length - a.term.length);
}

export function keywordScore(text, keywords) {
  const matches = matchKeywords(text, keywords);
  // 同一模板里只按命中词计分一次；长词优先级更高，减少“山”/“雪山”重复。
  return { score: matches.reduce((sum, m) => sum + m.weight, 0), matches };
}

const BRACKET_PAIRS = {
  "(": ")",
  "[": "]",
  "{": "}",
  "<": ">",
  "（": "）",
  "【": "】",
  "「": "」",
  "『": "』",
};
const CLOSE_BRACKETS = new Set(Object.values(BRACKET_PAIRS));
const OPEN_QUOTES = { "\"": "\"", "“": "”", "‘": "’" };
const TOP_LEVEL_SEPARATOR = /[，,；;。\n\r]/;

/**
 * 按顶层分隔符切句。括号/引号内的逗号（权重、LoRA、括号补充）不切。
 * 返回值已 trim，空句丢弃；原文完整保存在 doc.originalText 里。
 */
export function splitClauses(text) {
  const source = String(text || "");
  const result = [];
  let buf = "";
  const stack = [];
  let quoteClose = null;
  let escaped = false;
  const flush = () => {
    const value = buf.trim();
    if (value) result.push(value);
    buf = "";
  };
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoteClose) {
      buf += ch;
      if (!escaped && ch === quoteClose) quoteClose = null;
      escaped = !escaped && ch === "\\";
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(OPEN_QUOTES, ch)) {
      quoteClose = OPEN_QUOTES[ch];
      buf += ch;
      escaped = false;
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(BRACKET_PAIRS, ch)) {
      stack.push(BRACKET_PAIRS[ch]);
      buf += ch;
      continue;
    }
    if (CLOSE_BRACKETS.has(ch)) {
      // 只弹出匹配的右括号；原文中的孤立右括号不影响后续切句。
      const top = stack.lastIndexOf(ch);
      if (top >= 0) stack.splice(top, 1);
      buf += ch;
      continue;
    }
    if (stack.length === 0 && TOP_LEVEL_SEPARATOR.test(ch)) {
      flush();
      continue;
    }
    buf += ch;
  }
  flush();
  return result;
}

/** 含有括号、尖括号标签或 -- 参数的整句不参与子级硬拆，整组保护。 */
export function hasProtectedSyntax(text) {
  return /[()[\]{}<>]|--[a-zA-Z]/.test(String(text || ""));
}

/** 仅看括号是否配对（按出现顺序的栈检查）。 */
export function bracketsBalanced(text) {
  const source = String(text || "");
  const stack = [];
  for (const ch of source) {
    if (Object.prototype.hasOwnProperty.call(BRACKET_PAIRS, ch)) {
      stack.push(BRACKET_PAIRS[ch]);
    } else if (CLOSE_BRACKETS.has(ch)) {
      if (stack[stack.length - 1] !== ch) return false;
      stack.pop();
    }
  }
  return stack.length === 0;
}

export function bracketReport(text) {
  const source = String(text || "");
  let pairs = 0;
  for (const ch of source) {
    if (Object.prototype.hasOwnProperty.call(BRACKET_PAIRS, ch)) {
      pairs += 1;
    }
  }
  // 配对检查必须区分括号类型：`([)]` 深度虽然归零，实际并不合法。
  return { pairs, balanced: bracketsBalanced(source) };
}

export function detectJoinStyle(text) {
  const source = String(text || "");
  if (/[，；。]/.test(source)) return "cn";
  if (/,/.test(source)) return "en";
  return /[\u3400-\u9fff]/.test(source) ? "cn" : "en";
}

export function joinSeparator(style) {
  return style === "en" ? ", " : "，";
}

export function cleanInlineSpaces(text) {
  return String(text || "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([，,；;。.!?！？])/g, "$1")
    .replace(/([，,；;。])\s+/g, "$1")
    .trim();
}

/** 去掉服饰、物件前面的数量词，返回工作串（用于找颜色/材质/款式）。 */
export function stripLeadingQuantifier(text) {
  const source = String(text || "").trim();
  const re = /^(?:[一二两三四五六七八九十百千万几半数]+(?:件|条|双|顶|副|个|只|张|块|根|款|套|身|袭|头|片|座|排|群|朵|些|道|抹|枚|颗|段|种|位|名|层|堵|盏|轮|把|面|棵|株|束|丛|支|匹|身|袭))/;
  return source.replace(re, "").trim() || source;
}

export function isAnswerYes(text) {
  return /^(y|yes|true|1|ok)$/i.test(String(text || "").trim());
}

/* ------------------------------ 颜色与材质 ------------------------------ */

/** @type {Array<[string[], string]>} */
const COLOR_SWATCH_RULES = [
  [["米白", "乳白", "奶白", "奶油", "杏", "燕麦"], "#EFE3CF"],
  [["雪白", "纯白", "象牙白"], "#F6F7F5"],
  [["白色", "白"], "#FFFFFF"],
  [["银", "亮银"], "#C7CDD2"],
  [["金", "香槟金"], "#C8A451"],
  [["灰褐", "灰棕", "咖", "咖啡", "焦糖", "驼", "卡其", "棕", "褐色", "棕色", "褐"], "#9A765C"],
  [["深灰", "炭灰", "烟灰", "灰"], "#8B9396"],
  [["黑色", "纯黑", "墨黑", "黑"], "#25292C"],
  [["酒红", "暗红", "枣红", "勃艮第"], "#78364A"],
  [["玫红", "桃红", "洋红", "玫"], "#C95B7C"],
  [["粉", "腮红"], "#E8B4C0"],
  [["橙", "橘", "珊瑚"], "#E18943"],
  [["柠檬黄", "鹅黄", "淡黄", "浅黄"], "#EED473"],
  [["黄"], "#D8B349"],
  [["墨绿", "深绿", "森林绿", "军绿", "橄榄绿", "绿"], "#3F6E58"],
  [["翠绿", "草绿", "浅绿", "嫩绿", "薄荷绿", "青绿"], "#74A984"],
  [["青", "蓝绿", "湖蓝", "孔雀蓝"], "#3D8C95"],
  [["藏青", "藏蓝", "深蓝", "宝蓝", "雾霾蓝", "蓝灰"], "#405C7A"],
  [["天蓝", "浅蓝", "冰蓝", "水蓝", "婴儿蓝", "蓝"], "#7BA9CF"],
  [["薰衣草", "紫罗兰", "淡紫", "浅紫", "紫"], "#8D76B4"],
  [["透明", "无色"], "#EEF2F0"],
];

// 词典顺序：长词优先，避免“白色”抢在“米白色”前面。
const COLOR_WORDS = [
  "米白色", "乳白色", "奶白色", "奶油白", "奶油色", "米白", "乳白", "奶白",
  "香槟金", "香槟色", "玫瑰金", "亮银色", "亮金色", "古铜色", "咖啡色", "焦糖色",
  "牛油果绿", "薄荷绿", "牛油果色", "雾霾蓝", "雾霾蓝色", "蒂芙尼蓝", "薰衣草紫", "紫罗兰色",
  "浅灰色", "深灰色", "炭灰色", "银灰色", "灰褐色", "棕褐色", "卡其色", "燕麦色", "杏仁色",
  "浅黄色", "鹅黄色", "柠檬黄", "柠檬黄色", "金黄色", "橙黄色", "橙红色", "珊瑚色", "珊瑚橘",
  "浅蓝色", "深蓝色", "天蓝色", "湖蓝色", "冰蓝色", "宝蓝色", "藏青色", "藏蓝色", "蓝灰色", "孔雀蓝",
  "浅绿色", "深绿色", "墨绿色", "翠绿色", "草绿色", "军绿色", "橄榄绿", "牛油果", "森林绿", "青绿色",
  "浅紫色", "深紫色", "淡紫色", "藕紫色", "雾紫色", "紫罗兰", "薰衣草色",
  "浅粉色", "亮粉色", "淡粉色", "桃粉色", "玫红色", "玫瑰红", "酒红色", "枣红色", "勃艮第红", "胭脂红",
  "浅棕色", "深棕色", "红棕色", "黑白色", "黑白", "渐变色", "渐变色", "透明色",
  "雪白色", "纯白色", "象牙白", "象牙白色", "米色", "杏色", "驼色", "卡其", "灰褐", "灰棕色", "银白色", "银色", "金色", "金棕色",
  "米白", "乳白", "奶白", "雪白", "银白", "灰白", "象牙白", "银灰", "深灰", "浅灰", "炭灰", "烟灰", "灰褐", "灰棕",
  "深绿", "浅绿", "翠绿", "草绿", "嫩绿", "墨绿", "军绿", "橄榄绿", "薄荷绿", "青绿", "苹果绿", "牛油果绿",
  "湛蓝", "蔚蓝", "浅蓝", "深蓝", "天蓝", "湖蓝", "冰蓝", "宝蓝", "藏蓝", "藏青", "雾霾蓝", "孔雀蓝", "蓝灰",
  "淡紫", "深紫", "浅紫", "藕紫", "雾紫", "紫罗兰", "薰衣草紫", "紫红", "玫红", "桃红", "洋红",
  "酒红", "枣红", "暗红", "深红", "大红", "正红", "朱红", "鲜红", "亮红", "粉红", "珊瑚红", "珊瑚橘", "珊瑚色",
  "金黄", "橙黄", "柠檬黄", "鹅黄", "浅黄", "淡黄", "亮黄", "奶油色", "奶黄", "焦糖", "咖啡", "驼色", "卡其", "杏色",
  "浅棕", "深棕", "红棕", "灰棕", "橙棕", "金棕", "巧克力色", "玫瑰金", "香槟金", "古铜", "青铜",
  "栗色", "亚麻色", "亚麻", "茶色", "黑茶色", "蜜糖色", "蜂蜜色", "金色", "红褐色", "红棕色", "棕褐色",
  "白色", "黑色", "灰色", "红色", "大红", "正红", "朱红", "暗红", "粉红", "粉色", "橙色", "橘色", "橘红", "黄色", "紫色", "绿色", "蓝色", "青色", "棕色", "褐色", "米白", "银灰", "深灰", "浅灰", "紫红", "红褐", "花白",
  "白", "黑", "红", "橙", "黄", "绿", "青", "蓝", "紫", "灰", "粉", "银", "金", "棕", "褐",
].sort((a, b) => b.length - a.length);

const NOT_COLOR_WORDS = ["白云", "白墙", "蓝天", "白雪", "红叶", "绿树", "青山", "绿草", "金发", "黑发", "白发", "银发", "蓝色", "红晕"];

export function colorToHex(word) {
  const source = String(word || "");
  for (const [keys, hex] of COLOR_SWATCH_RULES) {
    if (keys.some((key) => source.includes(key))) return hex;
  }
  return "#B7BDBB";
}

/**
 * 在短语中找最早出现的颜色词；同位置时取最长。
 * 返回 { value, index } 或 null，value 保证是原文的子串。
 */
export function findColor(text) {
  const source = String(text || "");
  let best = null;
  for (const word of COLOR_WORDS) {
    if (word.length < 2 && word !== "白" && word !== "黑") {
      // 单字颜色只允许出现在明确后缀里，避免“白天/黑板”等误判。
      continue;
    }
    let idx = source.indexOf(word);
    while (idx >= 0) {
      const around = source.slice(Math.max(0, idx - 1), idx + word.length + 1);
      const blocked = NOT_COLOR_WORDS.some((bad) => around.includes(bad) && !word.includes(bad));
      if (!blocked) {
        if (!best || idx < best.index || (idx === best.index && word.length > best.value.length)) {
          best = { value: word, index: idx };
        }
        break;
      }
      idx = source.indexOf(word, idx + word.length);
    }
  }
  // 如果命中了单字，优先升级为相邻的两字颜色词。
  if (best && best.value.length === 1) {
    const bigger = COLOR_WORDS.find((word) => word.length > 1 && source.includes(word) && source.indexOf(word) <= best.index);
    if (bigger) best = { value: bigger, index: source.indexOf(bigger) };
  }
  return best;
}

const MATERIAL_WORDS = [
  "无纺布", "聚酯纤维", "聚丙烯", "太空棉", "记忆棉", "有机棉", "灯芯绒", "羊羔绒", "马海毛", "天鹅绒", "丝绒", "雪纺", "蕾丝", "网纱", "欧根纱", "薄纱", "纱",
  "针织", "毛线", "羊毛", "羊绒", "兔毛", "貂绒", "羽绒", "皮革", "真皮", "牛皮", "羊皮", "麂皮", "人造革", "帆布", "牛仔", "棉麻", "亚麻", "纯棉", "丝绸", "真丝", "缎面", "绸缎", "棉",
  "不锈钢", "铝合金", "金属", "黄铜", "青铜", "红铜", "铁", "钢", "铝", "铜", "大理石", "花岗岩", "石灰岩", "砂岩", "青石", "鹅卵石", "石头", "岩石", "陶瓷", "瓷砖", "玻璃", "水晶", "亚克力", "塑料", "树脂", "橡胶",
  "混凝土", "水泥", "泥土", "沙土", "木质", "木材", "实木", "原木", "橡木", "胡桃木", "松木", "竹", "藤", "纸", "卡纸", "磨砂", "哑光", "漆面", "绒面", "镜面", "石质", "布艺", "绒布", "皮革质地",
];
const MATERIAL_SORTED = [...MATERIAL_WORDS].sort((a, b) => b.length - a.length);

export function findMaterial(text) {
  const source = String(text || "");
  for (const word of MATERIAL_SORTED) {
    const idx = source.indexOf(word);
    if (idx >= 0) return { value: word, index: idx };
  }
  return null;
}

export function safeJsonParse(value, fallback = null) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}
