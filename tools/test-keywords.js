/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.3.3：标签关键词提取（纯逻辑，不启 Electron）
   16 类顺序 / 主体·产品·品类联动（修饰词+产品名）/ 16 类词库命中 / 提取程度三档 / 分析项开关（结构识别·重复与废话·前后矛盾·缺失信息）/
   {{变量}} 与 --参数 清洗 / 错词防护（不从「暖色调与冷色调」「洛丽塔风」中间截词） */
const K = require('../src/renderer/keywords.js');
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
const has = (r, cat, w) => (r.byCat[cat] || []).includes(w);

/* A. 16 类与顺序 */
check('CATEGORIES_16_ORDER', K.CATEGORIES.length === 16 && K.CATEGORIES.join(',') === '主体,产品,功能,颜色,色调,风格,属性,人群,形容词,分类,用途,品牌,品类,氛围,情感,视觉符号', K.CATEGORIES);

/* B. 标准提取：一段常见电商提示词 */
const P1 = '电商主图，便携榨汁机，白色厨房台面，暖色调，柔和自然光，简约风格，高级感，不锈钢机身，上扣式设计，可拆卸易清洗，出汁率高，旁边放着橙子，水花四溅，写实摄影，4K超清，旁边是健身人群，非常高级，非常高级';
const r1 = K.extract(P1, { level: 'std' });
check('PRODUCT_PHRASE_WITH_MODIFIER', has(r1, '主体', '便携榨汁机') && has(r1, '产品', '便携榨汁机') && has(r1, '品类', '榨汁机') && has(r1, '品类', '小家电'), { 主体: r1.byCat['主体'], 产品: r1.byCat['产品'], 品类: r1.byCat['品类'] });
check('FUNCTION_DICT', has(r1, '功能', '榨汁') && has(r1, '功能', '易清洗') && has(r1, '功能', '出汁率高') && !has(r1, '功能', '便携'), r1.byCat['功能']);
check('COLOR_DICT', has(r1, '颜色', '白色'), r1.byCat['颜色']);
check('TONE_DICT', has(r1, '色调', '暖色调') && has(r1, '色调', '自然光'), r1.byCat['色调']);
check('STYLE_DICT', has(r1, '风格', '简约') && has(r1, '风格', '高级感') && has(r1, '风格', '写实摄影'), r1.byCat['风格']);
check('ATTR_DICT', has(r1, '属性', '不锈钢') && has(r1, '属性', '上扣式') && has(r1, '属性', '可拆卸'), r1.byCat['属性']);
check('AUDIENCE_DICT', has(r1, '人群', '健身人群'), r1.byCat['人群']);
check('ADJ_DICT', has(r1, '形容词', '高级') && has(r1, '形容词', '超清'), r1.byCat['形容词']);
check('TYPE_DICT', has(r1, '分类', '电商主图'), r1.byCat['分类']);
check('SYMBOL_DICT', has(r1, '视觉符号', '橙子') && has(r1, '视觉符号', '水花'), r1.byCat['视觉符号']);
check('CAT_COUNTS_CONSISTENT', r1.has + r1.missing === 16 && r1.missCats.length === r1.missing && r1.has === K.CATEGORIES.filter((c) => r1.byCat[c].length).length, { has: r1.has, missing: r1.missing });
check('MAX_CHIP_LEN_8', K.CATEGORIES.every((c) => r1.byCat[c].every((w) => Array.from(w).length <= 8)));
check('STD_LIMIT_PER_CAT', K.CATEGORIES.every((c) => r1.byCat[c].length <= 5));
check('NO_BAD_SLICE_CHIPS', !has(r1, '色调', '与冷色') && !has(r1, '颜色', '与冷色'));

/* C. 提取程度：轻度只提核心 6 类、每类最多 2 个；强力追加规则兜底（词库没有的 X色 / X风 / X式） */
const rLight = K.extract(P1, { level: 'light' });
check('LIGHT_ONLY_CORE_CATS', ['主体', '产品', '功能', '颜色', '风格', '品类'].every((c) => rLight.byCat[c].length > 0) && ['色调', '属性', '人群', '形容词', '分类', '用途', '品牌', '氛围', '情感', '视觉符号'].every((c) => rLight.byCat[c].length === 0), rLight.byCat);
check('LIGHT_LIMIT_2', K.CATEGORIES.every((c) => rLight.byCat[c].length <= 2), rLight.byCat['功能']);

const P2 = '雾粉色机身，水墨风，卡扣式设计，便携榨汁机';
const rStd2 = K.extract(P2, { level: 'std' });
const rStrong2 = K.extract(P2, { level: 'strong' });
check('STRONG_EXTRA_REGEX', has(rStrong2, '颜色', '雾粉色') && has(rStrong2, '风格', '水墨风') && has(rStrong2, '属性', '卡扣式'), { 颜色: rStrong2.byCat['颜色'], 风格: rStrong2.byCat['风格'], 属性: rStrong2.byCat['属性'] });
check('STD_NO_EXTRA_REGEX', !has(rStd2, '颜色', '雾粉色') && !has(rStd2, '风格', '水墨风'), { 颜色: rStd2.byCat['颜色'], 风格: rStd2.byCat['风格'] });
check('STRONG_MORE_THAN_STD', rStrong2.has >= rStd2.has);

/* D. 分析项：结构识别 / 前后矛盾 / 重复与废话 / 缺失信息 */
const P3 = '主体：便携榨汁机，场景：白色厨房，色调：暖色调与冷色调，风格：洛丽塔风，属性：磁吸式，品牌：戴森，用途：写详情页，非常高级，非常高级';
const r3 = K.extract(P3, { level: 'std' });
check('STRUCTURE_VALUES_CAPTURED', has(r3, '色调', '暖色调') && has(r3, '色调', '冷色调') && has(r3, '风格', '洛丽塔风') && has(r3, '属性', '磁吸式') && has(r3, '品牌', '戴森') && has(r3, '用途', '写详情页'), { 色调: r3.byCat['色调'], 风格: r3.byCat['风格'], 属性: r3.byCat['属性'], 品牌: r3.byCat['品牌'], 用途: r3.byCat['用途'] });
check('STRUCTURE_ORDER_NOTE', r3.notes.some((n) => /^结构：主体 → /.test(n.text)) && r3.structure.join('>') === '主体>氛围>色调>风格>属性>品牌>用途', r3.structure);
check('CONTRADICTION_WARN', r3.contradictions.some((x) => x.includes('暖色调') && x.includes('冷色调')) && r3.notes.some((n) => n.k === 'warn' && /前后矛盾/.test(n.text)), r3.contradictions);
check('DUP_FILLER_NOTE', r3.dups.includes('高级') && r3.fillers.some((x) => x.startsWith('非常')) && r3.notes.some((n) => /重复与废话/.test(n.text)), { dups: r3.dups, fillers: r3.fillers });
check('MISSING_INFO_NOTE', r3.notes.some((n) => /^缺失信息：/.test(n.text)), r3.notes.map((n) => n.text));

const rNoStruct = K.extract(P3, { level: 'std', structure: false });
check('STRUCTURE_OFF', !has(rNoStruct, '风格', '洛丽塔风') && !rNoStruct.notes.some((n) => /^结构：/.test(n.text)), { 风格: rNoStruct.byCat['风格'], notes: rNoStruct.notes.map((n) => n.text) });
const rNoContra = K.extract(P3, { level: 'std', contra: false });
check('CONTRA_OFF', rNoContra.contradictions.length === 0 && !rNoContra.notes.some((n) => /前后矛盾/.test(n.text)), rNoContra.notes.map((n) => n.text));
const rNoDup = K.extract(P3, { level: 'std', dup: false });
check('DUP_OFF', rNoDup.dups.length === 0 && rNoDup.fillers.length === 0 && !rNoDup.notes.some((n) => /重复与废话/.test(n.text)));
const rNoMiss = K.extract(P3, { level: 'std', missing: false });
check('MISSING_OFF', !rNoMiss.notes.some((n) => /^缺失信息：/.test(n.text)) && rNoMiss.missing === r3.missing);
const rAllOff = K.extract(P3, { level: 'std', structure: false, dup: false, contra: false, missing: false });
check('ALL_OPTIONS_OFF_NO_NOTES', rAllOff.notes.length === 0, rAllOff.notes);

/* E. 清洗：{{变量}} 与 --参数 不进关键词；空文本 */
const rVar = K.extract('{{产品}} 置于 {{台面}}，{{光感}}，暖色调，--ar 3:4 --v 6', { level: 'std' });
check('VARIABLES_AND_PARAMS_STRIPPED', !has(rVar, '主体', '产品') && !has(rVar, '氛围', '台面') && has(rVar, '色调', '暖色调') && !K.CATEGORIES.some((c) => rVar.byCat[c].some((w) => /^\{\{|^--/.test(w))), rVar.byCat);
const rEmpty = K.extract('   ', { level: 'std' });
check('EMPTY_TEXT', rEmpty.empty === true && rEmpty.has === 0 && rEmpty.missing === 16);
const rTitleOnly = K.extract('不锈钢电水壶 · 暖光厨房', { level: 'std' });
check('TITLE_SAMPLE', has(rTitleOnly, '产品', '不锈钢电水壶') && has(rTitleOnly, '色调', '暖光') && has(rTitleOnly, '氛围', '厨房'), { 产品: rTitleOnly.byCat['产品'], 色调: rTitleOnly.byCat['色调'], 氛围: rTitleOnly.byCat['氛围'] });

console.log(`RESULT passed=${passed} failed=${failed}`);
process.exit(failed ? 1 : 0);
