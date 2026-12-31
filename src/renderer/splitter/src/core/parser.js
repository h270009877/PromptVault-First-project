/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/**
 * 规则拆解器。
 * 设计原则：
 *  1. 原文永远不改；解析只在原文上做“标记”和“归类”。
 *  2. 没有把握的句子宁可整句留在主体/细节层，也不硬拆成病句。
 *  3. 主体子项只生成原文中实际出现的；模板槽位只是候选清单。
 */

import {
  uid,
  splitClauses,
  hasProtectedSyntax,
  detectJoinStyle,
  findColor,
  findMaterial,
  stripLeadingQuantifier,
  matchKeywords,
  keywordScore,
  cleanInlineSpaces,
  countTerm,
  hasTerm,
} from "./text.js";
import {
  TEMPLATES,
  TEMPLATE_ORDER,
  CHILD_SLOTS,
  getTemplate,
  getSlot,
  getRulesForTemplate,
  getSlotOrderForModules,
} from "./templates.js";
import { freezeBaseline } from "./snapshot.js";

/* ------------------------------ 模板打分与附加模块 ------------------------------ */

export function detectTemplates(text) {
  const scores = {};
  const matches = {};
  const ranked = [];
  for (const id of TEMPLATE_ORDER) {
    if (id === "generic") continue;
    const tpl = TEMPLATES[id];
    const result = keywordScore(text, tpl.keywords);
    scores[id] = result.score;
    matches[id] = result.matches;
    ranked.push({ id, score: result.score, order: TEMPLATE_ORDER.indexOf(id) });
  }
  scores.generic = 0;
  matches.generic = [];
  ranked.sort((a, b) => b.score - a.score || a.order - b.order);
  const primary = ranked[0] && ranked[0].score > 0 ? ranked[0].id : "generic";
  return { primary, scores, matches };
}

export function computeAddons(primary, scores) {
  const allowed = TEMPLATES[primary]?.addonsAllowed || [];
  const result = [];
  for (const id of allowed) {
    const threshold = id === "person" ? 4 : 3;
    if ((scores[id] || 0) >= threshold) result.push(id);
  }
  return result;
}

/* ------------------------------ Midjourney 尾部参数 ------------------------------ */

/**
 * 只从末尾风格的双横线参数里抽取 --ar / --style / --v / --no 等。
 * 不在任何 -- 参数前的文本都是正文，保证 --no 的内容不会混入正向。
 */
export function extractTrailingParams(originalText) {
  const source = String(originalText || "");
  // Midjourney 官方写法用空格分隔，但很多中文用户会顺手写成“，--ar 16:9”。
  // 把逗号、分号也算作参数前的边界，同时不把分隔符算进参数正文。
  const re = /(^|[ \t\r\n，,；;、])--([a-zA-Z][\w-]*)/g;
  const markers = [];
  let m;
  while ((m = re.exec(source))) {
    const pre = m[1] || "";
    const start = m.index + pre.length;
    markers.push({ name: m[2], start, bodyStart: start + 2 + m[2].length });
  }
  if (!markers.length) {
    return { base: source.trim(), params: [], extraParams: [], negative: "", hasParams: false };
  }
  const params = [];
  const extraParams = [];
  const negatives = [];
  for (let i = 0; i < markers.length; i += 1) {
    const current = markers[i];
    const nextStart = i + 1 < markers.length ? markers[i + 1].start : source.length;
    const rawValue = source
      .slice(current.bodyStart, nextStart)
      .replace(/^[\s，,；;、]+/, "")
      .replace(/[\s，,；;、]+$/, "");
    const lower = current.name.toLowerCase();
    const rawFull = `--${current.name}${rawValue ? ` ${rawValue}` : ""}`;
    if (lower === "ar" || lower === "aspect") {
      if (rawValue) params.push({ param: "ratio", label: "比例", value: rawValue, raw: rawFull });
      else extraParams.push(rawFull);
    } else if (lower === "style") {
      if (rawValue) params.push({ param: "style_raw", label: "风格原片", value: rawValue, raw: rawFull });
      else extraParams.push(rawFull);
    } else if (lower === "v" || lower === "version") {
      if (rawValue) params.push({ param: "version", label: "版本", value: rawValue, raw: rawFull });
      else extraParams.push(rawFull);
    } else if (lower === "no") {
      if (rawValue) negatives.push(rawValue);
      // 空 --no 不产生语义，保留成原样参数以免丢失原文。
      else extraParams.push(rawFull);
    } else {
      extraParams.push(rawFull);
    }
  }
  const firstStart = markers[0].start;
  return {
    base: source.slice(0, firstStart).trim(),
    params,
    extraParams,
    negative: negatives.join("，"),
    hasParams: true,
  };
}

export function normalizeNegativeForMidjourney(text) {
  return String(text || "")
    .replace(/[\r\n]+/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/* ------------------------------ 子元素构造与属性抽取 ------------------------------ */

function newAttr(label, value, kind = "text") {
  return { id: uid("a"), key: String(label), label, value, originalValue: value, kind };
}

function findMaterialSafe(text, colorRange) {
  const hit = findMaterial(text);
  if (!hit) return null;
  if (colorRange && hit.index < colorRange.end && hit.index + hit.value.length > colorRange.start) return null;
  return hit;
}

function makeRanges(text, holes) {
  const sorted = [...holes].sort((a, b) => a.start - b.start);
  const ranges = [];
  let cursor = 0;
  for (const hole of sorted) {
    if (hole.start > cursor) ranges.push({ start: cursor, end: hole.start });
    cursor = Math.max(cursor, hole.end);
  }
  if (cursor < text.length) ranges.push({ start: cursor, end: text.length });
  return ranges
    .map((r) => ({ ...r, value: text.slice(r.start, r.end).replace(/^[\s的之]+|[\s的之]+$/g, "") }))
    .filter((r) => r.value.length > 0);
}

/**
 * 服饰、发型、配饰、鞋帽等：颜色 / 材质 / 款式（发型）。
 * 所有属性值必须是 child.text 中连续的一段，这样改属性时只需要替换对应子串。
 */
export function extractWearableAttrs(slotId, text) {
  const attrs = [];
  const work = stripLeadingQuantifier(text);
  if (!work) return attrs;
  const holes = [];
  let cursorOffset = text.indexOf(work);
  if (cursorOffset < 0) cursorOffset = 0;

  const color = findColor(work);
  if (color) {
    attrs.push(newAttr("颜色", color.value, "color"));
    holes.push({ start: color.index, end: color.index + color.value.length });
  }
  const slot = getSlot(slotId);
  const isHair = slotId === "p.hair";
  const isOutfit = slotId === "p.outfit";
  // 姿态 / 五官表情不拆颜色材质，整段作为可编辑描述，避免把“坐在窗边”误标成款式。
  if (slotId === "p.pose" || slotId === "p.face") {
    return [newAttr(slotId === "p.pose" ? "姿态" : "描述", text, "text")];
  }
  if (!isHair) {
    const material = findMaterialSafe(work, color ? { start: color.index, end: color.index + color.value.length } : null);
    if (material) {
      attrs.push(newAttr("材质", material.value, "text"));
      holes.push({ start: material.index, end: material.index + material.value.length });
    }
  }

  const ranges = makeRanges(work, holes);
  const defaultLabel = isHair ? "发型" : "款式";
  const needsFitLabel = isOutfit && ranges.length > 1;
  for (let rangeIndex = 0; rangeIndex < ranges.length; rangeIndex += 1) {
    const range = ranges[rangeIndex];
    // 去掉数量词后失去前置修饰的残余量词（例如“一件”被剥掉后剩下的度量词没有意义）。
    const value = range.value.replace(/^[和与及、,，]+|[和与及、,，]+$/g, "").trim();
    if (!value) continue;
    if (!text.includes(value)) continue;
    let label = defaultLabel;
    if (needsFitLabel && rangeIndex === 0) label = "版型";
    attrs.push(newAttr(label, value, "text"));
  }
  if (!attrs.length) attrs.push(newAttr("描述", text, "text"));
  // 展示顺序：颜色 → 材质 → 版型/款式，和人的阅读习惯一致。
  return attrs;
}

function addAttr(attrs, label, value, text, kind = "text") {
  if (!value) return false;
  const idx = text.indexOf(value);
  if (idx < 0) return false;
  const end = idx + value.length;
  for (const a of attrs) {
    const old = text.indexOf(a.value);
    if (old < end && old + a.value.length > idx) return false;
  }
  attrs.push(newAttr(label, value, kind));
  return true;
}

function firstByLength(text, words, weights = null) {
  let best = null;
  for (const word of words) {
    if (!hasTerm(text, word) && !text.includes(word)) continue;
    const idx = text.toLowerCase().indexOf(word.toLowerCase());
    if (idx < 0) continue;
    const weight = weights ? weights[word] ?? 1 : 1;
    if (!best || idx < best.index || (idx === best.index && word.length > best.value.length)) {
      best = { value: word, index: idx, weight };
    }
  }
  return best;
}

function sortAttrsByPosition(attrs, text) {
  return attrs.sort((a, b) => text.indexOf(a.value) - text.indexOf(b.value));
}

const LANDSCAPE_CLOUD = ["万里无云", "云卷云舒", "云层密布", "火烧云", "鱼鳞云", "朵朵白云", "淡淡薄云", "满天繁星", "薄云", "厚云", "乌云", "白云", "彩云", "云朵", "云层", "云海", "云霞", "无云"];
const LANDSCAPE_SHAPE = ["连绵不断", "连绵起伏", "层层叠叠", "高耸入云", "连绵", "起伏", "高耸", "陡峭", "巍峨", "雄伟", "险峻", "层叠", "皑皑", "巍然", "挺拔"];
const LANDSCAPE_STATE = ["平静如镜", "波光粼粼", "泛起涟漪", "碧波荡漾", "波涛汹涌", "清澈见底", "缓缓流淌", "飞流直下", "平静", "湍急", "结冰", "倒映", "倒影", "荡漾", "涟漪"];
const LANDSCAPE_PEOPLE_ACTIVITY = ["徒步", "散步", "奔跑", "骑行", "划船", "钓鱼", "放牧", "写生", "拍照", "登山", "露营", "驻足", "眺望", "野餐", "嬉戏", "劳作", "晨练", "赶路", "行走"];
const LANDSCAPE_POSITION = ["画面前景", "画面背景", "画面中央", "画面左侧", "画面右侧", "远处", "近处", "前景", "中景", "背景", "天边", "远方", "对面", "周围", "四周", "山脚", "山顶", "山腰", "岸边", "水边", "湖边", "林间", "草地上", "桥上", "小路上", "路旁", "屋前", "屋后", "枝头"];
const LANDSCAPE_DIRECTION = ["通向湖边", "通往湖边", "通向远方", "通往远方", "延伸到远方", "延伸至远方", "消失在远方", "通向山顶", "通往山顶", "通向森林", "通向林间", "蜿蜒曲折", "蜿蜒而上", "蜿蜒", "盘旋", "直通", "穿过森林", "穿过草地", "通向", "通往", "延伸至", "延伸到"];
const LANDSCAPE_TYPES = {
  "l.ground": ["褐色泥土", "泥土", "沙土", "草地", "草坪", "石板", "石板路", "瓷砖", "雪地", "落叶", "碎石", "鹅卵石", "柏油", "水泥", "木地板", "地板", "地毯"],
  "l.buildings": ["小木屋", "茅草屋", "木屋", "小屋", "房子", "房屋", "楼房", "高楼", "楼阁", "寺庙", "教堂", "城堡", "灯塔", "亭子", "桥梁", "石桥", "木桥", "拱桥", "村落", "村庄", "宫殿", "城墙", "别墅", "风车", "帐篷", "宝塔", "古塔", "长廊", "牌坊"],
  "l.forest": ["针叶林", "阔叶林", "原始森林", "雨林", "红树林", "白桦林", "枫林", "松林", "竹林", "树林", "森林", "林海", "丛林", "林木"],
  "l.green": ["高山草甸", "草甸", "草原", "草地", "绿植", "灌木丛", "灌木", "花丛", "花海", "野花", "鲜花", "苔藓", "藤蔓", "芦苇", "荷叶", "多肉", "仙人掌", "蕨类", "向日葵", "薰衣草", "油菜花", "郁金香", "绿洲"],
  "l.water": ["湖泊", "湖水", "湖面", "大海", "海面", "海洋", "河流", "河水", "小溪", "溪流", "溪水", "瀑布", "池塘", "水面", "港湾", "运河", "江河", "水潭", "波涛", "浪花", "涟漪", "水塘"],
  "l.rocks": ["鹅卵石", "花岗岩", "石灰岩", "砂岩", "青石", "岩石", "石头", "巨石", "礁石", "石堆", "岩壁", "石壁", "碎石", "沙石"],
  "l.path": ["木栈道", "栈道", "石板路", "石阶", "台阶", "阶梯", "小路", "小径", "山路", "步道", "公路", "土路", "碎石路", "栈桥", "石桥", "木桥", "小桥"],
  "l.animals": ["野生动物", "白鹿", "驯鹿", "梅花鹿", "羊群", "牛群", "马群", "飞鸟", "鸟群", "老鹰", "雄鹰", "鱼群", "鲸鱼", "海豚", "棕熊", "熊猫", "大熊猫", "孔雀", "天鹅", "仙鹤", "狐狸", "兔子", "松鼠", "蝴蝶", "蜜蜂", "骆驼", "骏马", "猫头鹰", "麋鹿", "驯鹿", "野兔", "小鸟", "鹿", "羊", "牛", "马", "鸟", "鱼", "狼", "虎", "狮", "象", "熊", "猫", "狗"],
};

export function extractLandscapeAttrs(slotId, text) {
  const attrs = [];
  const color = findColor(text);
  const words = LANDSCAPE_TYPES[slotId] || [];
  // 地面交给“颜色+材质”描述（如 褐色泥土 / 灰色石板），类型清单只用于其它景观元素。
  const typeHit = slotId === "l.ground" ? null : firstByLength(text, words);
  if (typeHit) {
    const label = slotId === "l.animals" ? "动物" : slotId === "l.rocks" ? "类型" : "类型";
    addAttr(attrs, label, typeHit.value, text);
  }
  if (slotId === "l.ground") {
    const material = findMaterial(text);
    if (material && material.value !== "草地") addAttr(attrs, "材质", material.value, text);
  }
  if (color && !["l.people", "l.path", "l.ground"].includes(slotId)) {
    addAttr(attrs, "颜色", color.value, text, "color");
  } else if (slotId === "l.ground" && color) {
    addAttr(attrs, "颜色", color.value, text, "color");
  }
  if (slotId === "l.sky") {
    const cloud = firstByLength(text, LANDSCAPE_CLOUD);
    if (cloud) addAttr(attrs, "云", cloud.value, text);
  }
  if (slotId === "l.mountains") {
    const shape = firstByLength(text, LANDSCAPE_SHAPE);
    if (shape) addAttr(attrs, "形态", shape.value, text);
  }
  if (["l.water", "l.rocks", "l.mountains"].includes(slotId)) {
    const state = firstByLength(text, LANDSCAPE_STATE);
    if (state) addAttr(attrs, "状态", state.value, text);
  }
  if (slotId === "l.people") {
    const activity = firstByLength(text, LANDSCAPE_PEOPLE_ACTIVITY);
    if (activity) addAttr(attrs, "活动", activity.value, text);
  }
  if (["l.animals", "l.rocks", "l.mountains", "l.buildings"].includes(slotId)) {
    const action = firstByLength(text, ["散落", "堆叠", "矗立", "横卧", "点缀", "奔跑", "飞翔", "游动", "栖息", "吃草", "饮水", "休憩", "嬉戏", "捕猎"]);
    if (action) addAttr(attrs, slotId === "l.rocks" ? "形态" : "动作", action.value, text);
  }
  if (["l.people", "l.animals", "l.mountains", "l.buildings", "l.forest", "l.green", "l.rocks"].includes(slotId)) {
    const pos = firstByLength(text, LANDSCAPE_POSITION);
    if (pos) addAttr(attrs, "位置", pos.value, text);
  }
  if (slotId === "l.path") {
    const dir = firstByLength(text, LANDSCAPE_DIRECTION);
    if (dir) addAttr(attrs, "走向", dir.value, text);
  }
  if (slotId === "l.people") {
    const qty = text.match(/(一两个|几个|一位|一名|一群|两名|三五成群|三三两两|数个|两个|三个|一个)/);
    if (qty) addAttr(attrs, "数量", qty[1], text);
  }
  sortAttrsByPosition(attrs, text);
  if (!attrs.length) attrs.push(newAttr("描述", text, "text"));
  return attrs;
}

export function makeChild(slotId, text, attrsOverride = null) {
  const slot = getSlot(slotId);
  if (!slot) return null;
  const value = String(text || "").trim();
  let attrs;
  if (attrsOverride) attrs = attrsOverride;
  else if (slot.module === "person") attrs = extractWearableAttrs(slotId, value);
  else attrs = extractLandscapeAttrs(slotId, value);
  if (!attrs.length) attrs = [newAttr("描述", value, "text")];
  return {
    id: uid("c"),
    slotId,
    name: slot.name,
    text: value,
    originalText: value,
    originalSlot: slotId,
    attrs,
  };
}

export function makeEmptyChild(slotId) {
  const slot = getSlot(slotId);
  if (!slot) return null;
  const value = "";
  return {
    id: uid("c"),
    slotId,
    name: slot.name,
    text: value,
    originalText: value,
    originalSlot: slotId,
    attrs: [newAttr("描述", "", "text")],
  };
}

/* ------------------------------ 主体识别与字段归类 ------------------------------ */

const STRONG_FIELD_START_RE = /^(背景|环境|场景|画面背景|画面|前景|远处背景|光线|灯光|照明|镜头|焦点|构图|视角|风格|色调|色彩|氛围|情绪|细节|质感|材质|渲染|输出|画质|质量|quality|lighting|camera|background|foreground|style|composition|mood|detail|material|render|resolution)\b/i;
const STRONG_FIELD_START_CJK_RE = /^(背景|环境|场景|画面|前景|光线|灯光|照明|镜头|焦点|构图|视角|风格|色调|色彩|氛围|情绪|细节|质感|材质|渲染|输出|画质|质量)/;
const DESCRIPTIVE_CLAUSE_RE = /飘着|散落|通向|通往|平静如|覆盖着|倒映|映着|长满|铺满|点缀着|流淌|延伸/;

function ruleScore(clause, rule) {
  let score = 0;
  for (const [term, weight] of Object.entries(rule.terms || {})) {
    const count = countTerm(clause, term);
    if (count > 0) score += Math.min(count, 2) * weight;
  }
  return score;
}

export function classifyClause(clause, templateId) {
  const rules = getRulesForTemplate(templateId);
  let best = null;
  for (const rule of rules) {
    const score = ruleScore(clause, rule);
    if (!best || score > best.score) best = { key: rule.key, score };
  }
  const tpl = getTemplate(templateId);
  if (best && best.score > 0) {
    return { key: best.key, label: tpl.fieldLabels[best.key] || best.key, score: best.score };
  }
  if (tpl.fieldLabels.detail) return { key: "detail", label: tpl.fieldLabels.detail, score: 0 };
  const firstNonSubject = Object.keys(tpl.fieldLabels).find((k) => k !== "subject");
  return { key: firstNonSubject || "detail", label: tpl.fieldLabels[firstNonSubject] || "细节", score: 0 };
}

function topRuleScore(clause, templateId) {
  const classified = classifyClause(clause, templateId);
  return classified.score || 0;
}

function looksLikeStrongField(clause) {
  return STRONG_FIELD_START_CJK_RE.test(clause.trim()) || STRONG_FIELD_START_RE.test(clause.trim());
}

/** 选出原文里最像主体锚点的那一句；没有明确主体时返回 -1（不凭空造主体）。 */
export function chooseSubjectIndex(clauses, templateId) {
  if (!clauses.length || templateId === "delimiter") return -1;
  const tpl = getTemplate(templateId);
  const labels = tpl.fieldLabels || {};
  if (!("subject" in labels)) return -1;
  let fallback = -1;
  if (templateId === "generic") {
    for (let i = 0; i < clauses.length; i += 1) {
      const c = clauses[i];
      if (looksLikeStrongField(c)) continue;
      if (topRuleScore(c, templateId) > 0) continue;
      if (hasProtectedSyntax(c) && i > 0) continue;
      return i;
    }
    return -1;
  }
  const weights = tpl.keywords || {};
  for (let i = 0; i < clauses.length; i += 1) {
    const c = clauses[i];
    if (looksLikeStrongField(c)) continue;
    const nameMatches = matchKeywords(c, weights);
    const ruleTop = topRuleScore(c, templateId);
    if (nameMatches.length > 0 && ruleTop <= 1.7) {
      if (templateId === "landscape" && DESCRIPTIVE_CLAUSE_RE.test(c)) continue;
      // 人物模板里“她留着长卷发”不是主体锚点。
      if (templateId === "person" && /^(她|他|它)/.test(c) && !/(女孩|女子|女人|男生|男人|男孩|少女|少年|人像|人物|新娘|老人|孩子|宝宝)/.test(c)) {
        if (fallback < 0 && !hasProtectedSyntax(c)) fallback = i;
        continue;
      }
      return i;
    }
    if (nameMatches.length === 0 && fallback < 0 && ruleTop === 0 && !DESCRIPTIVE_CLAUSE_RE.test(c) && !hasProtectedSyntax(c)) {
      fallback = i;
    }
  }
  return fallback;
}

/* ------------------------------ 人物主体子级：动词与五官 ------------------------------ */

const PERSON_VERBS = [
  "上身穿", "身上穿着", "脚上穿着", "脚上穿着一双", "脚上踩着一双",
  "戴着一副", "穿着一双", "穿着一件", "穿了一条", "穿着一条", "披着一件", "披了一件",
  "身穿", "穿着", "穿了", "身着", "套着", "套了一件", "披着", "披了", "披着一条",
  "脚踩着", "脚踩", "脚穿", "踩着", "搭配", "配着", "戴着", "戴了", "头戴", "戴",
  "围着", "系着", "背着", "挎着", "提着", "拿着", "手拿", "手持", "撑着", "打着",
  "留着", "扎着", "梳着", "盘着", "染着", "顶着", "披散着", "佩戴着", "佩着", "挂着",
  "画着", "化着", "穿着", "戴", "披", "穿",
].sort((a, b) => b.length - a.length);
const PERSON_VERB_RE = new RegExp(`^((?:她|他|它)?)(${PERSON_VERBS.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(.+)$`);

const HAIR_VERB_RE = /^(留着|扎着|梳着|盘着|染着|顶着|披散着|披着)/;
const FACE_ITEM_RULES = [
  { label: "妆容", terms: ["烟熏妆", "烈焰红唇", "咬唇妆", "水光肌", "无瑕肌肤", "裸妆", "淡妆", "浓妆", "素颜", "红唇", "雀斑", "泪痣", "古铜色皮肤", "白皙皮肤"], maxLen: 8 },
  { label: "表情", terms: ["嫣然一笑", "浅浅的微笑", "微微一笑", "微笑", "大笑", "开心", "忧郁", "冷漠", "惊讶", "认真", "平静", "温柔", "浅笑", "甜笑", "酷酷的", "笑容", "笑意", "笑容灿烂", "笑容甜美", "笑容满面", "面带微笑", "面带笑容", "笑得很甜", "笑得很开心", "笑靥如花", "回眸一笑", "眼神温柔", "眼神清澈", "神情冷峻", "表情自然", "表情认真", "表情平静"], maxLen: 12 },
  { label: "特征", terms: ["双眼皮", "单眼皮", "酒窝", "梨涡", "美人痣", "泪痣", "虎牙", "卧蚕", "高鼻梁", "五官精致", "五官立体", "眉眼弯弯", "眉清目秀", "明眸皓齿", "唇红齿白", "皮肤白皙", "肤白貌美", "冷白皮", "小麦色皮肤", "古铜色皮肤"], maxLen: 12 },
];
const FACE_PREFIX_RE = /^(?:化着|画着|化了|画了|带着一丝|带着|露出|有着|有|长着|生得)\s*/;

function splitConjunction(rest) {
  const parts = rest.split(/(以及|和|与|、|及|搭配)/);
  if (parts.length < 3) return { parts: [rest.trim()], sep: "和" };
  const items = [];
  const seps = [];
  for (let i = 0; i < parts.length; i += 1) {
    if (i % 2 === 0) {
      if (!parts[i].trim()) return { parts: [rest.trim()], sep: "和" };
      items.push(parts[i].trim());
    } else {
      seps.push(parts[i]);
    }
  }
  return { parts: items, sep: seps[0] || "和" };
}

/* 人物 / 模特主体子级四类关键词：五官表情 / 发型 / 服装 / 姿态 */
const PERSON_HAIR_TERMS = [
  "头发", "长发", "短发", "卷发", "直发", "黑发", "金发", "银发", "白发", "红发", "棕发", "栗发",
  "秀发", "发丝", "发梢", "发尾", "马尾", "辫子", "刘海", "发髻", "盘发", "丸子头", "大波浪",
  "波浪卷", "波浪发", "公主头", "公主切", "黑长直", "波波头", "齐肩发", "披肩发", "锁骨发",
  "自然卷", "羊毛卷", "狼尾", "鲻鱼头", "高马尾", "低马尾", "双马尾", "半扎发", "半丸子头",
  "中分长发", "中分短发", "偏分长发", "偏分短发", "中分发型", "偏分发型", "脏辫", "编发",
  "寸头", "光头", "碎发", "卷曲的头发", "卷曲长发", "发色", "挑染", "渐变发色",
  "微卷", "内扣", "外翻", "蓬松长发", "蓬松卷发", "高颅顶", "发量", "柔顺长发", "空气刘海",
];
const PERSON_OUTFIT_TERMS = [
  "帽", "围巾", "丝巾", "披肩", "方巾", "项链", "吊坠", "项圈", "锁片", "耳环", "耳饰", "耳钉",
  "耳坠", "耳夹", "眼镜", "墨镜", "太阳镜", "手链", "手镯", "手表", "腕表", "戒指", "胸针",
  "发饰", "发卡", "发带", "发箍", "领带", "领结", "领巾", "手套", "皮带", "腰带", "腰封",
  "雨伞", "拐杖", "连衣裙", "长裙", "短裙", "半身裙", "百褶裙", "吊带裙", "礼服", "婚纱",
  "旗袍", "汉服", "长袍", "洋装", "裙装", "和服", "斗篷", "披风", "裙", "裤", "鞋", "靴",
  "高跟", "凉鞋", "拖鞋", "木屐", "球鞋", "帆布鞋", "板鞋", "乐福鞋", "运动鞋", "皮鞋", "单鞋",
  "靴子", "袜", "背包", "挎包", "手提包", "单肩包", "斜挎包", "双肩包", "公文包", "书包",
  "钱包", "皮包", "帆布包", "托特包", "水桶包", "腋下包", "链条包", "邮差包", "旅行包", "行李箱",
  "箱包", "衬衫", "开衫", "毛衣", "外套", "大衣", "夹克", "卫衣", "T恤", "t恤", "上衣", "背心",
  "针织衫", "西装", "西服", "风衣", "羽绒服", "马甲", "抹胸", "吊带", "Polo", "polo", "皮衣",
  "雨衣", "运动服", "短袖", "长袖", "睡衣", "内衣", "胸衣", "针织", "吊带衫", "休闲装", "时装",
  "正装", "职业装", "着装", "服装", "服饰", "衣品", "穿戴", "套装", "运动装", "家居服", "文胸",
  "胸罩", "工装", "校服", "制服", "泳装", "泳衣", "古装", "男装", "女装", "童装", "洛丽塔",
  "JK", "jk", "围裙", "袖套", "衣服", "潮牌", "高街", "潮服", "潮鞋", "潮搭", "穿搭",
  "装束", "行头", "衣装", "披挂", "领花", "腰链", "脚链", "鼻环", "耳骨夹", "美瞳",
  "手拿包", "手包", "晚宴包", "手抓包", "链条小包",
];
const PERSON_FACE_TERMS = [
  "五官", "脸庞", "面庞", "面容", "脸型", "脸颊", "脸部", "侧脸", "脸", "额头", "眉毛", "眉头",
  "眉眼", "眉心", "眼睛", "眼眸", "眼神", "目光", "双眼", "双眸", "瞳孔", "眼瞳", "睫毛", "眼睑",
  "卧蚕", "泪痣", "单眼皮", "双眼皮", "鼻子", "鼻梁", "鼻尖", "嘴唇", "红唇", "唇色", "唇角",
  "嘴角", "牙齿", "虎牙", "笑容", "笑意", "笑靥", "微笑", "浅笑", "大笑", "甜笑", "冷笑",
  "嫣然一笑", "微微一笑", "笑容满面", "面带微笑", "笑得很", "笑着", "笑眯", "笑眼", "眉眼弯弯",
  "表情", "神情", "神色", "神态", "脸色", "气色", "妆容", "淡妆", "浓妆", "裸妆", "素颜",
  "口红", "唇釉", "腮红", "眼影", "雀斑", "酒窝", "梨涡", "美人痣", "肤色", "皮肤", "肌肤",
  "白皙", "古铜色", "小麦色", "冷白皮", "回眸一笑", "眼神温柔", "眼神清澈", "眼神坚定",
  "明眸皓齿", "唇红齿白", "眉清目秀", "五官精致", "五官立体", "面带笑容", "笑靥如花",
  "胡子", "胡须", "络腮胡", "八字胡", "酒糟鼻", "皱纹", "抬头纹", "鱼尾纹", "法令纹",
  "痘痘", "胎记", "泪沟", "黑眼圈", "眼袋", "苹果肌", "下颌线", "下巴", "鼻翼", "颧骨",
];
const PERSON_POSE_TERMS = [
  "双手", "单手", "手臂", "胳膊", "手腕", "手掌", "手心", "手背", "手肘", "手指", "手势",
  "手部", "肩膀", "双肩", "肩部", "双腿", "双脚", "脚尖", "脚踝", "腿部", "身体", "身姿",
  "体态", "姿势", "姿态", "动作", "站姿", "坐姿", "睡姿", "卧姿", "走姿", "坐着", "站着",
  "躺着", "靠着", "倚着", "趴着", "蹲着", "跪着", "坐在", "站在", "靠在", "倚在", "躺在",
  "趴在", "蹲在", "跪在", "走向", "走在", "跑向", "跑在", "迈进", "奔跑", "漫步", "行走",
  "散步", "跳跃", "起舞", "跳舞", "挥手", "招手", "举手", "抬手", "伸手", "摆手", "握手",
  "叉腰", "抱臂", "抱胸", "托腮", "捧脸", "插兜", "双臂", "张开双臂", "双臂交叉", "双手合十",
  "比耶", "比心", "剪刀手", "点头", "摇头", "低头", "抬头", "仰头", "回头", "扭头", "转身",
  "侧身", "回眸", "回望", "眺望", "仰望", "看向", "望向", "注视", "凝视", "盯着", "闭眼",
  "睁眼", "眨眼", "眯眼", "弯腰", "俯身", "前倾", "后仰", "挺直", "挺胸", "耸肩", "伸懒腰",
  "蜷缩", "盘腿", "翘腿", "二郎腿", "侧卧", "仰卧", "俯卧", "端坐", "静坐", "盘坐", "站立",
  "直立", "倒立", "半蹲", "捧着", "端着", "拿着", "抱着", "举着", "撑着", "扶着", "指着",
  "摸着", "撩着", "撩起", "搭在", "搭着", "拄着", "牵着", "拉着", "推着", "倚靠", "依靠",
  "斜靠", "斜倚", "侧靠", "坐于", "立于", "卧于", "蹲下", "跪坐", "单膝", "回眸一笑",
  "手托", "手捧", "手拿", "手持", "手扶", "手搭", "手插", "手叉", "手比", "侧坐", "斜坐",
  "俯首", "端坐", "起身", "转身", "侧立", "背手", "负手", "张开", "抬起", "举起", "放下",
  "身材", "体型", "体形", "高挑", "苗条", "纤细", "丰满", "健硕", "大长腿", "长腿", "细腰",
  "锁骨", "天鹅颈", "直角肩", "马甲线", "腹肌", "曲线", "脖子", "颈部", "后背", "背部", "腰部",
  "臀部", "膝盖", "小腿", "大腿", "脚趾", "赤脚", "光脚", "赤足", "裸足", "背后", "背在身后",
  "撑在", "支着", "支在", "搁在", "搁着", "歪头", "偏头", "仰脸", "扬起下巴", "握拳", "攥拳",
  "托着", "托住", "托起", "枕着", "枕在", "半躺", "半靠", "半倚", "席地", "交叉", "并膝",
  "并拢", "踮脚", "踮起", "踮着", "比了个耶", "比个耶", "比V", "比v", "坐在地上", "躺在地上",
  "一条腿", "单腿", "屈膝", "微曲", "微弯", "歪着", "侧头", "托着腮", "托腮微笑", "脚踩",
  "坐下", "坐下来", "坐了下来", "站起", "站起来", "坐好", "站好", "坐直", "站直",
  "躺下", "躺下来", "趴下", "蹲下", "蹲下来", "跪下", "跪下来", "靠下", "靠过去",
  "插口袋", "手插口袋", "揣兜", "揣着", "拄着拐",
];
const POSE_SINGLE_RE = /^(坐|站|躺|靠|倚|趴|蹲|跪|走|跑|跳)$/;

function countPersonTerms(text, terms) {
  let score = 0;
  for (const term of terms) {
    if (term && text.includes(term)) score += term.length >= 2 ? 2 : 1;
  }
  return score;
}

function personCategoryScores(text) {
  const value = String(text || "");
  return {
    hair: countPersonTerms(value, PERSON_HAIR_TERMS),
    outfit: countPersonTerms(value, PERSON_OUTFIT_TERMS),
    pose: (POSE_SINGLE_RE.test(value) ? 4 : 0) + countPersonTerms(value, PERSON_POSE_TERMS),
    face: countPersonTerms(value, PERSON_FACE_TERMS),
  };
}

/** 把单句人物描写归到四类之一：五官表情 / 发型 / 服装 / 姿态。 */
export function classifyPersonClause(text) {
  const value = String(text || "").trim();
  if (!value) return null;
  const scores = personCategoryScores(value);
  // 表情 + 动作同时出现（如“微笑着看向镜头”“回眸一笑”）：动作更具体，归姿态。
  if (scores.pose > 0 && scores.face > 0) scores.face = 0;
  const ranked = [
    ["p.hair", scores.hair],
    ["p.outfit", scores.outfit],
    ["p.pose", scores.pose],
    ["p.face", scores.face],
  ].sort((a, b) => b[1] - a[1]);
  return ranked[0][1] > 0 ? ranked[0][0] : null;
}

const VERB_HAIR_RE = /^(留着|扎着|梳着|盘着|染着|顶着|披散着)/;
const VERB_OUTFIT_RE = /穿|身|套|披|搭配|配|踩|蹬|戴|围|系|佩|挂|背|挎|提/;
const VERB_POSE_RE = /坐|站|躺|靠|倚|趴|蹲|跪|走|跑|跳|挥|招|抱|托|捧|扶|伸|举|抬|低|仰|回|转|侧|望|看|拿|端|撑|指|摸|叉|插/;

export function classifyPersonItem(item, verb = "") {
  if (!item) return null;
  const text = String(item).trim();
  if (!text) return null;
  // 发饰 / 发卡 / 发带 是穿戴物，不是发型
  if (/发饰|发卡|发带|发箍|发夹|发簪/.test(text)) return "p.outfit";
  const scores = personCategoryScores(text);
  if (scores.pose > 0 && scores.face > 0) scores.face = 0;
  const ranked = [
    ["p.hair", scores.hair],
    ["p.outfit", scores.outfit],
    ["p.pose", scores.pose],
    ["p.face", scores.face],
  ].sort((a, b) => b[1] - a[1]);
  if (ranked[0][1] > 0) return ranked[0][0];
  if (VERB_HAIR_RE.test(verb) && /发/.test(text)) return "p.hair";
  // “手拿包 / 提着行李箱”：手里拿的若是包/箱仍归服装，不是姿态。
  if (/包$|箱$/.test(text) && /拿|提|背|挎|拎|跨|拖|带/.test(verb)) return "p.outfit";
  if (VERB_OUTFIT_RE.test(verb)) return "p.outfit";
  if (VERB_POSE_RE.test(verb)) return "p.pose";
  if (/笑|妆|眉|眼|唇/.test(text)) return "p.face";
  return null;
}

/** 独立人物描写句（非“动词 + 单品”结构）：整句作为一个四类子项。 */
function extractPersonSimple(clause, order, ctx) {
  if (hasProtectedSyntax(clause)) return false;
  const clean = clause.trim();
  if (!clean) return false;
  if (/^(背景|环境|场景|画面|前景|光线|灯光|照明|镜头|构图|视角|风格|色调|色彩|氛围|情绪|细节|质感|材质|渲染|输出|画质|质量)/.test(clean)) return false;
  let prefix = "";
  let body = clean;
  const lead = clean.match(/^(她|他|它|这位|那位|这个|那个)(的)?\s*/);
  if (lead) {
    prefix = lead[0];
    body = clean.slice(lead[0].length).trim();
  }
  if (!body) return false;
  const slotId = classifyPersonClause(body);
  if (!slotId) return false;
  const child = makeChild(slotId, body);
  if (!child) return false;
  ctx.groups.push({
    id: uid("g"),
    type: "childGroup",
    key: "children",
    hidden: true,
    ownerId: null,
    prefix,
    suffix: "",
    separator: "和",
    childIds: [child.id],
    order,
    module: "person",
    _children: [child],
  });
  return true;
}

function addPersonChildrenFromParts(verb, parts, sep, order, ctx) {
  const children = [];
  for (const part of parts) {
    const slotId = classifyPersonItem(part, verb);
    if (!slotId) return null;
    const child = makeChild(slotId, part);
    if (!child) return null;
    children.push(child);
  }
  if (!children.length) return null;
  return {
    id: uid("g"),
    type: "childGroup",
    key: "children",
    hidden: true,
    ownerId: null,
    prefix: verb,
    suffix: "",
    separator: sep || "和",
    childIds: children.map((c) => c.id),
    order,
    module: "person",
    _children: children,
  };
}

/** 解析“穿米白开衫和牛仔裤”“脚踩白色帆布鞋”等整句为子级组。 */
function extractPersonVerbGroup(clause, order, ctx) {
  if (hasProtectedSyntax(clause)) return false;
  const match = clause.match(PERSON_VERB_RE);
  if (!match) return false;
  const lead = match[1] || "";
  const verb = match[2];
  const rest = match[3].trim();
  if (!rest) return false;
  // “披着长卷发”按头发处理；其余“披着外套”按服饰。
  let group;
  if (HAIR_VERB_RE.test(verb) && /发|马尾|辫子|刘海|卷|波浪|丸子头|盘发/.test(rest) && !/鞋|裤|衫|裙|包|帽|镜/.test(rest)) {
    const child = makeChild("p.hair", rest);
    group = { id: uid("g"), type: "childGroup", key: "children", hidden: true, ownerId: null, prefix: lead + verb, suffix: "", separator: "和", childIds: [child.id], order, module: "person", _children: [child] };
  } else {
    const { parts, sep } = splitConjunction(rest);
    group = addPersonChildrenFromParts(lead + verb, parts, sep, order, ctx);
  }
  if (!group) return false;
  ctx.groups.push(group);
  return true;
}

/** 五官：眼睛、妆容、表情等。同一主体的多个五官片段合并成一个“五官”子项。 */
function tryExtractFace(clause, order, ctx) {
  if (hasProtectedSyntax(clause)) return false;
  const clean = clause.trim();
  const stripped = clean.replace(/^(?:她|他|它|这位|那位|这个|那个)\s*/, "").replace(/^(?:有着|长着|生得|有)\s*/, "").replace(/^(?:一双|一对|两只|一对儿)\s*/, "");
  if (stripped.length <= 16 && /^(?:[A-Za-z0-9\u4e00-\u9fff]{1,10}(?:色)?(?:的)?(?:眼睛|眼眸|双眼|双眸|瞳孔|眼瞳|眸子))$/.test(stripped)) {
    ctx.faceItems.push({ label: "眼睛", value: stripped });
    ctx.faceMinOrder = Math.min(ctx.faceMinOrder, order);
    return true;
  }
  for (const rule of FACE_ITEM_RULES) {
    if (clean.length > rule.maxLen + 4) continue;
    for (const term of rule.terms) {
      if (clean === term) {
        ctx.faceItems.push({ label: rule.label, value: term });
        ctx.faceMinOrder = Math.min(ctx.faceMinOrder, order);
        return true;
      }
      const prefix = clean.slice(0, clean.length - term.length);
      if (clean.endsWith(term) && FACE_PREFIX_RE.test(prefix) && clean.length <= rule.maxLen + 4) {
        ctx.faceItems.push({ label: rule.label, value: term });
        ctx.faceMinOrder = Math.min(ctx.faceMinOrder, order);
        return true;
      }
    }
  }
  return false;
}

function inlineModifierRegex() {
  const verbs = ["身穿", "上身穿", "穿着", "穿了", "身着", "套着", "披着", "披了", "脚上穿着", "脚踩", "脚穿", "踩着", "戴着", "戴了", "头戴", "戴", "围着", "系着", "背着", "挎着", "提着", "拿着", "手拿", "手持", "撑着", "打着", "留着", "扎着", "梳着", "盘着", "染着", "顶着", "披散着", "佩着", "佩戴着", "坐在", "站在", "靠在", "倚在", "躺在", "趴在", "蹲在", "跪在", "侧坐在", "斜靠在", "倚靠在", "盘腿坐在", "端坐在", "手捧", "手托", "手扶", "手搭", "手插", "手叉", "双手叉腰", "双手托腮", "双手插兜", "张开双臂", "穿", "披"].sort((a, b) => b.length - a.length);
  return new RegExp(`((?:她|他|它)?)(${verbs.join("|")})([^，,。；;的]{1,36}?)的`, "g");
}

/**
 * 主体句内部的修饰语，如“一位留着栗色长卷发的年轻女子”“穿着红色长裙的女孩”。
 * 把这些修饰从主体句里摘出来作为子级组，剩下的“年轻女子/女孩”仍是主体。
 */
function extractInlineModifiers(subjectClause, order, ctx) {
  if (hasProtectedSyntax(subjectClause)) return subjectClause.trim();
  const re = inlineModifierRegex();
  const matches = [...subjectClause.matchAll(re)];
  if (!matches.length) return subjectClause.trim();
  let residual = subjectClause;
  let accepted = 0;
  let localOrder = 0;
  // 从右往左删，避免下标偏移。
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const m = matches[i];
    const lead = m[1] || "";
    const verb = m[2];
    const rest = m[3].trim();
    if (!rest) continue;
    const { parts, sep } = splitConjunction(rest);
    const group = addPersonChildrenFromParts(lead + verb, parts, sep, order + (m.index + 1) / (subjectClause.length + 10), ctx);
    if (!group) continue;
    // 尝试删除整段“留着……的”，保留前后主体。
    const candidate = (subjectClause.slice(0, m.index) + subjectClause.slice(m.index + m[0].length)).replace(/[，,；;]\s*$/, "").trim();
    if (candidate.length < 2 && subjectClause.length > m[0].length) continue;
    if (candidate.length < 2) continue;
    // 从当前 residual 中删（matches 在原始句上的下标，残句会变化；需重新按片段删）。
    residual = cleanInlineSpaces(residual.replace(m[0], ""));
    ctx.groups.push(group);
    accepted += 1;
    localOrder += 1;
  }
  if (!accepted) return subjectClause.trim();
  const cleaned = residual.replace(/^[，,；;\s]+|[，,；;\s]+$/g, "").replace(/\s{2,}/g, " ");
  if (cleaned.length < 2) return subjectClause.trim();
  return cleaned;
}

/* ------------------------------ 风景主体子级：按槽位归类 ------------------------------ */

const LANDSCAPE_SLOT_KEYWORDS = {
  "l.sky": mergeWords(["天空", "晴空", "蓝天", "云霄", "云端", "云朵", "薄云", "白云", "乌云", "彩云", "霞光", "朝霞", "晚霞", "星空", "银河", "星辰", "云海", "极光", "天幕", "繁星", "星云"], ["sky"], 3),
  "l.ground": mergeWords(["地面", "大地", "土地", "泥土", "沙地", "泥地", "雪地", "落叶", "岸边", "山脚", "草坪", "草地", "石板", "地板", "泥土岸边", "褐色泥土"], ["ground"], 2.2),
  "l.buildings": mergeWords(["建筑", "房子", "小屋", "木屋", "小木屋", "茅草屋", "房屋", "楼房", "高楼", "楼阁", "寺庙", "教堂", "城堡", "灯塔", "亭子", "桥梁", "石桥", "木桥", "拱桥", "村落", "村庄", "宫殿", "城墙", "别墅", "风车", "帐篷", "宝塔", "古塔", "长廊", "牌坊", "民居"], ["building", "house", "cabin", "cottage", "temple", "church", "castle", "tower", "pavilion", "bridge", "village", "palace", "villa", "tent", "windmill", "architecture"], 2.8),
  "l.mountains": mergeWords(["山体", "雪山", "雪峰", "山峰", "山脉", "群山", "山峦", "山谷", "峡谷", "悬崖", "火山", "丘陵", "高原", "冰川", "山坡", "山野", "高山", "青山", "远山", "峻岭"], ["mountain", "mountains", "peak", "peaks", "snow mountain", "snowy mountain", "snowy mountains", "hill", "hills", "valley", "cliff", "volcano", "glacier"], 3),
  "l.forest": mergeWords(["森林", "树林", "针叶林", "阔叶林", "原始森林", "雨林", "竹林", "松林", "白桦林", "红树林", "枫林", "林海", "丛林", "林木", "林间"], ["forest", "woods", "woodland", "pine forest", "rainforest", "bamboo forest", "trees"], 3),
  "l.green": mergeWords(["绿植", "草甸", "高山草甸", "草原", "草地", "草丛", "灌木", "灌木丛", "花丛", "花海", "野花", "鲜花", "苔藓", "藤蔓", "芦苇", "荷叶", "多肉", "仙人掌", "蕨类", "向日葵", "薰衣草", "油菜花", "郁金香", "绿洲", "麦田", "稻田", "梯田"], ["meadow", "grassland", "lawn", "bushes", "flowers", "flower field", "wildflowers", "reed", "lotus", "lavender", "sunflowers", "plants", "greenery"], 2.8),
  "l.people": mergeWords(["人物", "旅人", "行人", "游客", "人群", "男子", "女子", "女孩", "男孩", "人们", "船夫", "牧民", "登山者", "徒步者", "老人", "孩童", "小孩", "身影", "人影", "少女", "少年", "妇女", "工人", "农夫", "渔夫", "摄影师", "情侣", "一个女孩", "一个小男孩", "背包客", "骑手"], ["person", "people", "traveler", "traveller", "hiker", "tourist", "visitor", "crowd", "man", "woman", "girl", "boy", "child", "figure", "local"], 3),
  "l.water": mergeWords(["湖泊", "湖水", "湖面", "湖光", "大海", "海面", "海洋", "河流", "河水", "小溪", "溪流", "溪水", "瀑布", "池塘", "水面", "港湾", "运河", "江河", "水潭", "波涛", "浪花", "涟漪", "水塘", "水波", "倒影", "泉眼", "湿地"], ["lake", "river", "stream", "waterfall", "ocean", "sea", "pond", "water", "waves", "ripples", "lagoon", "canal", "wetland", "reflection"], 3),
  "l.rocks": mergeWords(["岩石", "石头", "巨石", "礁石", "石堆", "鹅卵石", "岩壁", "石壁", "碎石", "沙石", "花岗岩", "石灰岩", "砂岩", "青石", "礁岩", "石林"], ["rock", "rocks", "stone", "stones", "boulder", "cliff", "pebbles", "rocky"], 3),
  "l.path": mergeWords(["木栈道", "栈道", "山路", "石板路", "石阶", "台阶", "阶梯", "小路", "小径", "步道", "公路", "道路", "土路", "碎石路", "栈桥", "石桥", "木桥", "小桥", "堤坝", "木桥", "廊桥"], ["path", "trail", "walkway", "boardwalk", "stairs", "steps", "road", "bridge", "pier"], 3),
  "l.animals": mergeWords(["野生动物", "动物", "白鹿", "驯鹿", "梅花鹿", "麋鹿", "鹿", "羊群", "牛群", "马群", "羊", "牛", "马", "飞鸟", "鸟群", "小鸟", "鸟", "老鹰", "雄鹰", "鱼群", "鱼", "鲸鱼", "海豚", "棕熊", "熊", "熊猫", "大熊猫", "孔雀", "天鹅", "仙鹤", "狐狸", "兔子", "野兔", "松鼠", "蝴蝶", "蜜蜂", "骆驼", "骏马", "猫头鹰", "狼", "虎", "狮", "象", "猫", "狗", "牛羊", "鸿雁", "白鹭"], ["deer", "sheep", "birds", "bird", "horse", "horses", "fox", "rabbit", "panda", "elephant", "camel", "fish", "koi", "butterfly", "swans", "crane", "cattle", "cows", "wildlife", "animals"], 3),
};

function mergeWords(cjk, en, weight) {
  const out = {};
  for (const w of cjk) out[w] = weight;
  for (const w of en) out[w] = weight;
  return out;
}

// v0.2.24：词表只在模块初始化时 Object.entries 一次，分类时不再为每条文本反复建中间数组
const LANDSCAPE_SLOT_ENTRIES = Object.fromEntries(
  Object.entries(LANDSCAPE_SLOT_KEYWORDS).map(([k, v]) => [k, Object.entries(v)]),
);
export function classifyLandscapeSlot(text) {
  let best = null;
  const priority = ["l.path", "l.sky", "l.mountains", "l.forest", "l.green", "l.animals", "l.people", "l.water", "l.rocks", "l.buildings", "l.ground"];
  for (const slotId of priority) {
    let score = 0;
    for (const [term, weight] of LANDSCAPE_SLOT_ENTRIES[slotId] || []) {
      if (hasTerm(text, term)) score += weight;
    }
    if (!best || score > best.score) best = { slotId, score };
  }
  return best && best.score > 0 ? best : null;
}

function extractLandscapeClause(clause, order, ctx) {
  if (hasProtectedSyntax(clause)) return false;
  const trimmed = clause.trim();
  if (/^(背景|环境|场景|画面背景|远处背景|背景是|背景为|背景：)/.test(trimmed)) return false;
  if (/^(风格|色调|光线|灯光|镜头|构图|视角|氛围|情绪|细节|质感)/.test(trimmed)) return false;
  if (!classifyLandscapeSlot(trimmed)) return false;

  // 先尝试“山脚是 A 和 B”这类带共同载体的并列子项。
  const carrierMatch = trimmed.match(/^(.*?(?:是|有|长满|长着|铺满|铺着|覆盖着|覆盖|点缀着|散落着|漂浮着))(.+)$/);
  const tryBuildList = (prefix, listText) => {
    const parts = listText.split(/(以及|和|与|、|及)/);
    if (parts.length < 3) return null;
    const items = [];
    const seps = [];
    for (let i = 0; i < parts.length; i += 1) {
      if (i % 2 === 0) {
        if (!parts[i].trim()) return null;
        items.push(parts[i].trim());
      } else seps.push(parts[i]);
    }
    if (items.length < 2) return null;
    const children = [];
    for (const item of items) {
      const slot = classifyLandscapeSlot(item);
      if (!slot) return null;
      const child = makeChild(slot.slotId, item);
      if (!child) return null;
      children.push(child);
    }
    return { prefix, sep: seps[0] || "和", children };
  };
  let listResult = null;
  if (carrierMatch) {
    listResult = tryBuildList(carrierMatch[1], carrierMatch[2]);
  }
  if (!listResult) listResult = tryBuildList("", trimmed);
  if (listResult) {
    const group = {
      id: uid("g"),
      type: "childGroup",
      key: "children",
      hidden: true,
      ownerId: null,
      prefix: listResult.prefix,
      suffix: "",
      separator: listResult.sep,
      childIds: listResult.children.map((c) => c.id),
      order,
      module: "landscape",
      _children: listResult.children,
    };
    ctx.groups.push(group);
    return true;
  }
  const slot = classifyLandscapeSlot(trimmed);
  const child = makeChild(slot.slotId, trimmed);
  if (!child) return false;
  ctx.groups.push({
    id: uid("g"),
    type: "childGroup",
    key: "children",
    hidden: true,
    ownerId: null,
    prefix: "",
    suffix: "",
    separator: "和",
    childIds: [child.id],
    order,
    module: "landscape",
    _children: [child],
  });
  return true;
}

/* ------------------------------ 主入口：parsePrompt ------------------------------ */

/**
 * 把一段原始提示词拆成可编辑文档。
 * @param {string} originalText 用户输入的原稿（保留原始字符，含空格/标点/括号/参数）
 * @param {object} options
 *   mode: 'rules' | 'delimiters'
 *   forceTemplate?: 主模板 id（手动更换模板）
 *   forceAddons?: 手动指定的附加模块数组
 */
export function parsePrompt(originalText, options = {}) {
  const original = String(originalText ?? "");
  const mode = options.mode === "delimiters" ? "delimiters" : "rules";
  const extracted = extractTrailingParams(original);
  const base = extracted.base;
  const clauses = splitClauses(base);
  const detection = detectTemplates(base);

  let templateId;
  let addons;
  if (mode === "delimiters") {
    templateId = "delimiter";
    addons = [];
  } else {
    const requested = options.forceTemplate && TEMPLATES[options.forceTemplate] && options.forceTemplate !== "delimiter"
      ? options.forceTemplate
      : detection.primary;
    templateId = requested;
    if (Array.isArray(options.forceAddons)) {
      addons = [...new Set(options.forceAddons)].filter(
        (id) => id !== templateId && TEMPLATES[id] && (TEMPLATES[id].slotOrder || []).length > 0,
      );
    } else {
      addons = computeAddons(templateId, detection.scores);
    }
  }
  const tpl = getTemplate(templateId);
  const platform = extracted.hasParams ? "midjourney" : "generic";

  const doc = {
    schema: 1,
    version: "1.0.0",
    originalText: original,
    mode,
    templateId,
    addons,
    platform,
    joinStyle: "auto",
    originalJoinStyle: detectJoinStyle(base),
    fragments: [],
    negative: { text: extracted.negative },
    extraParams: [...extracted.extraParams],
    meta: {
      detection: { primary: detection.primary, scores: detection.scores, matches: detection.matches },
      extractedParamCount: extracted.params.length,
      hasParams: extracted.hasParams,
    },
  };

  const pushParams = () => {
    for (const p of extracted.params) {
      doc.fragments.push({
        id: uid("f"),
        type: "param",
        key: `param.${p.param}`,
        label: p.label,
        param: p.param,
        value: p.value,
        originalValue: p.value,
      });
    }
  };

  if (mode === "delimiters" || !clauses.length) {
    clauses.forEach((clause, index) => {
      doc.fragments.push({
        id: uid("f"),
        type: "field",
        key: "plain",
        label: `片段 ${index + 1}`,
        value: clause,
        originalValue: clause,
      });
    });
    pushParams();
    return freezeBaseline(doc);
  }

  const modules = [templateId, ...addons].filter((id) => id === "person" || id === "landscape");
  const hasAnySlots = modules.length > 0;
  const subjectIndex = hasAnySlots ? chooseSubjectIndex(clauses, templateId) : chooseSubjectIndex(clauses, templateId);
  const ctx = { groups: [], faceItems: [], faceMinOrder: Number.POSITIVE_INFINITY };
  const visible = [];
  const used = new Array(clauses.length).fill(false);
  let subjectDraft = null;

  if (subjectIndex >= 0) {
    used[subjectIndex] = true;
    let subjectValue = clauses[subjectIndex].trim();
    if (modules.includes("person") && !hasProtectedSyntax(subjectValue)) {
      subjectValue = extractInlineModifiers(subjectValue, subjectIndex, ctx);
    }
    subjectDraft = {
      id: uid("f"),
      type: "subject",
      key: "subject",
      label: tpl.fieldLabels.subject || "主体",
      value: subjectValue,
      originalValue: subjectValue,
      children: [],
    };
    visible.push({ order: subjectIndex, frag: subjectDraft });
  }

  for (let i = 0; i < clauses.length; i += 1) {
    if (used[i]) continue;
    const clause = clauses[i].trim();
    if (!clause) {
      used[i] = true;
      continue;
    }
    let consumed = false;
    if (!hasProtectedSyntax(clause)) {
      if (modules.includes("person")) {
        if (extractPersonVerbGroup(clause, i, ctx)) consumed = true;
        else if (tryExtractFace(clause, i, ctx)) consumed = true;
        else if (extractPersonSimple(clause, i, ctx)) consumed = true;
      }
      if (!consumed && modules.includes("landscape")) {
        if (extractLandscapeClause(clause, i, ctx)) consumed = true;
      }
    }
    if (consumed) {
      used[i] = true;
      continue;
    }
    const field = classifyClause(clause, templateId);
    visible.push({
      order: i,
      frag: {
        id: uid("f"),
        type: "field",
        key: field.key,
        label: field.label,
        value: clause,
        originalValue: clause,
      },
    });
  }

  // 把跨句的五官片段合并成一个“五官”子项。
  if (ctx.faceItems.length) {
    const attrs = ctx.faceItems.map((item) => newAttr(item.label, item.value, "text"));
    const text = ctx.faceItems.map((item) => item.value).join("，");
    const child = {
      id: uid("c"),
      slotId: "p.face",
      name: (getSlot("p.face") || {}).name || "五官表情",
      text,
      originalText: text,
      originalSlot: "p.face",
      attrs,
    };
    ctx.groups.push({
      id: uid("g"),
      type: "childGroup",
      key: "children",
      hidden: true,
      ownerId: null,
      prefix: "",
      suffix: "",
      separator: "和",
      childIds: [child.id],
      order: Number.isFinite(ctx.faceMinOrder) ? ctx.faceMinOrder : 0,
      module: "person",
      _children: [child],
    });
  }

  // 若只有子级片段而没有主体锚点，仍创建一个空主体作为“主体子级”的容器；
  // 它不会凭空往最终提示词里加字。
  if (!subjectDraft && ctx.groups.length) {
    const minOrder = Math.min(...ctx.groups.map((g) => g.order));
    subjectDraft = {
      id: uid("f"),
      type: "subject",
      key: "subject",
      label: tpl.fieldLabels.subject || "主体",
      value: "",
      originalValue: "",
      children: [],
    };
    visible.push({ order: minOrder - 0.5, frag: subjectDraft });
  }

  const sortedVisible = [...visible].sort((a, b) => a.order - b.order);
  for (const item of sortedVisible) doc.fragments.push(item.frag);

  if (subjectDraft) {
    ctx.groups.sort((a, b) => a.order - b.order);
    for (const group of ctx.groups) {
      group.ownerId = subjectDraft.id;
      for (const child of group._children) {
        subjectDraft.children.push(child);
      }
      const cleanGroup = { ...group };
      delete cleanGroup._children;
      // 保持可读性：隐藏组放在 normal 片段之后。
      doc.fragments.push(cleanGroup);
    }
  }

  pushParams();
  return freezeBaseline(doc);
}
