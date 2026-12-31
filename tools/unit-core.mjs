/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 纯 Node 单测（不启动 Electron 窗口）：直接测 4 个无界面依赖的核心模块
     src/renderer/search-core.js —— 搜索打分 / 模糊命中 / 相似度 / 比例解析
     src/renderer/keywords.js    —— 16 类关键词提取
     src/templates.js            —— 变量填充 / 参数解析 / 整包导出
     src/diff.js                 —— 提示词差异比对
   运行：node tools/unit-core.mjs  或  npm run test:unit */
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const S = require(path.join(ROOT, 'src/renderer/search-core.js'));
const KW = require(path.join(ROOT, 'src/renderer/keywords.js'));
const TPL = require(path.join(ROOT, 'src/templates.js'));
const DIFF = require(path.join(ROOT, 'src/diff.js'));

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}

/* ---------------- search-core ---------------- */
const line = { title: '不锈钢电热水壶 · 暖光厨房', folder: '家电 · 主图', tags: ['不锈钢质感', '暖光'], vars: { 产品: '电水壶 1.7L' } };
const rounds = [
  { model: 'mj', pos: '拉丝纹理 浅景深', neg: '水印 文字', note: '首版' },
  { model: 'jimeng', pos: '轻微蒸汽', neg: '变形', note: '第二版' },
];
const toolName = (m) => ({ mj: 'MJ', jimeng: '即梦', gpt: 'GPT/CODEX' }[m] || m);
const f = S.buildFields(line, rounds, toolName);
const legacyHay = [line.title, line.folder, line.tags.join(' '), rounds.map((r) => `${r.pos} ${r.neg} ${r.note} ${toolName(r.model)}`).join(' '), Object.keys(line.vars).join(' '), Object.values(line.vars).join(' ')].join(' ').toLowerCase();
check('HAY_SAME_AS_LEGACY', S.hayOf(f) === legacyHay);

check('TOKENIZE', JSON.stringify(S.tokenize('  水壶   拉丝   ')) === JSON.stringify(['水壶', '拉丝']));
check('KW_HIT_TITLE', S.scoreTokens(f, ['水壶'], 'kw') > 0);
check('KW_MISS', S.scoreTokens(f, ['咖啡机'], 'kw') === 0);
check('KW_AND_REQUIRES_ALL', S.scoreTokens(f, ['水壶', '咖啡机'], 'kw') === 0 && S.scoreTokens(f, ['水壶', '拉丝'], 'kw') > 0);
check('KW_TITLE_SCORE_BIGGER_THAN_FOLDER', S.scoreTokens(f, ['水壶'], 'kw') > S.scoreTokens(f, ['家电'], 'kw'));
check('KW_TOOLNAME_SEARCHABLE', S.scoreTokens(f, ['即梦'], 'kw') > 0);
check('KW_VAR_SEARCHABLE', S.scoreTokens(f, ['1.7l'], 'kw') > 0);

// 语义模式：主词直接命中比只命中同义词分高
const semDirect = S.scoreTokens(S.buildFields({ title: '水壶主图', tags: [] }, [], toolName), ['水壶'], 'sem');
const semSyn = S.scoreTokens(S.buildFields({ title: 'kettle 产品图', tags: [] }, [], toolName), ['水壶'], 'sem');
check('SEM_DIRECT_BEATS_SYNONYM', semDirect > semSyn && semSyn > 0, { semDirect, semSyn });
check('SEM_NO_MATCH', S.scoreTokens(S.buildFields({ title: '纯色背景', tags: [] }, [], toolName), ['水壶'], 'sem') === 0);

// 模糊模式：漏字 / 跳字也能搜到；关键词模式搜不到
const fzFields = S.buildFields({ title: '不锈钢电热水壶 · 暖光厨房', tags: [] }, [], toolName);
check('FUZZY_SKIP_CHARS_HITS', S.scoreTokens(fzFields, ['不锈水壶'], 'kw') === 0 && S.scoreTokens(fzFields, ['不锈水壶'], 'fz') > 0);
check('FUZZY_EXACT_STILL_WORKS', S.scoreTokens(fzFields, ['水壶'], 'fz') > 0);
check('FUZZY_STILL_AND', S.scoreTokens(fzFields, ['水壶', '咖啡机'], 'fz') === 0);
check('FUZZY_SPAN_GUARD', S.fuzzyHit('ab', 'a' + 'x'.repeat(60) + 'b') === false && S.fuzzyHit('ab', 'axb') === true);

// 相似度
const a = { id: 'a', tags: ['暖光', '高转化', '场景感'], text: '不锈钢电水壶 暖光厨房 拉丝纹理 商业摄影' };
const b = { id: 'b', tags: ['暖光', '高转化', '暗调'], text: '不锈钢电热水壶 暖光厨房 拉丝质感 商业摄影' };
const c = { id: 'c', tags: ['冷调', '极简'], text: '玻璃杯 冷色背景 极简静物' };
const simAB = S.similarity(a, b), simAC = S.similarity(a, c);
check('SIMILAR_SHARED_HIGH', simAB > 0.4, { simAB, simAC });
check('SIMILAR_UNRELATED_LOW', simAC < 0.08, { simAB, simAC });
check('SIMILAR_SELF_IS_ONE', S.similarity(a, a) === 1);
const top = S.topSimilar(a, [a, b, c], 5);
check('TOP_SIMILAR_EXCLUDES_SELF', top.length === 1 && top[0].id === 'b' && top[0].score === simAB, top);

// v0.4：先算特征再比相似度，结果必须和逐对现算完全一致；同类素材聚在一起
const prepA = S.prepare(a), prepB = S.prepare(b), prepC = S.prepare(c);
check('PREPARED_SIMILARITY_SAME_AS_SIMILARITY', S.similarityPrepared(prepA, prepB) === simAB && S.similarityPrepared(prepA, prepC) === simAC && S.similarityPrepared(prepA, prepA) === 1, { ab: S.similarityPrepared(prepA, prepB), ac: S.similarityPrepared(prepA, prepC) });
check('PREPARED_TAGS_LOWER_CASE', S.similarityPrepared(S.prepare({ tags: ['暖光', '高转化'], text: '' }), S.prepare({ tags: ['暖光', '高转化'], text: '' })) === 1);
check('SIMILAR_EMPTY_ITEMS_ZERO', S.similarityPrepared(S.prepare({}), S.prepare({})) === 0);

check('DERIVE_AR_MJ', S.deriveAr('--ar 3:4 --v 7') === '3:4');
check('DERIVE_AR_CN', S.deriveAr('比例 9:16 · seed 1') === '9:16');
check('DERIVE_AR_NONE', S.deriveAr('随便写点什么') === '');

/* ---------------- keywords.js ---------------- */
check('KW16_CATEGORIES', KW.CATEGORIES.length === 16);
check('KW16_EMPTY', KW.extract('').empty === true);
const kwRes = KW.extract('主体：便携榨汁机，场景：白色厨房，色调：暖色调，品牌：戴森，风格：洛丽塔风', { level: 'std' });
const flat = Object.values(kwRes.byCat || {}).flat();
check('KW16_EXTRACTS_PRODUCT', flat.some((x) => String(x).includes('便携榨汁机')), flat.slice(0, 8));
check('KW16_EXTRACTS_BRAND', kwRes.byCat['品牌'] && kwRes.byCat['品牌'].some((x) => String(x).includes('戴森')));
check('KW16_MISSING_COUNTED', kwRes.missing === 16 - Object.keys(kwRes.byCat).filter((k) => kwRes.byCat[k].length).length);

/* ---------------- templates.js ---------------- */
check('TPL_FILL_VARS', TPL.fillVars('{{产品}} 置于 {{台面}}', { 产品: '电水壶' }) === '电水壶 置于 {{台面}}');
const pk = TPL.buildPackage('mj', { model: 'mj', pos: '水壶', neg: '水印', paramsText: '--ar 3:4', seed: 1 }, { title: 'T', vars: {} });
check('TPL_PACKAGE_MJ_NO', /水壶/.test(pk) && /--no/.test(pk), pk.slice(0, 60));
const queue = TPL.buildQueue('jimeng', { model: 'jimeng', pos: '水壶', neg: '水印', paramsText: '比例 3:4' }, { title: 'T', vars: {} });
check('TPL_QUEUE_HAS_ITEMS', Array.isArray(queue) && queue.length >= 2, Array.isArray(queue) ? queue.length : queue);

/* ---------------- diff.js ---------------- */
const d = DIFF.computeDiff({ pos: '暖光厨房 不锈钢水壶', neg: '水印', paramsText: '--ar 3:4 --seed 1' }, { pos: '暖光厨房 不锈钢水壶 轻微蒸汽', neg: '水印 文字', paramsText: '--ar 3:4 --seed 2' });
check('DIFF_DETECTS_CHANGE', d && Array.isArray(d.items) && d.items.length >= 2, d && d.items && d.items.length);
check('DIFF_SAME_NO_ITEMS', DIFF.computeDiff({ pos: 'abc', neg: '', paramsText: '' }, { pos: 'abc', neg: '', paramsText: '' }).items.length === 0);

console.log(`RESULT passed=${passed} failed=${failed}`);
process.exit(failed ? 1 : 0);
