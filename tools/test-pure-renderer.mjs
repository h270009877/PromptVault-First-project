// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 渲染层纯函数补充回归：搜索/相似度、剪贴板收集、关键词与智能标题。
   这些模块被 UMD 包装，可直接 require；本文件不启动 Electron，补齐主界面 E2E 难以稳定触达的边界分支。 */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const S = require('../src/renderer/search-core.js');
const C = require('../src/renderer/collect-core.js');
const K = require('../src/renderer/keywords.js');
let passed = 0;
let failed = 0;
/** @param {string} name @param {() => any} fn */
function test(name, fn) {
  try {
    const detail = fn();
    passed++;
    console.log('PASS', name, detail === undefined ? '' : JSON.stringify(detail));
  } catch (err) {
    failed++;
    console.log('FAIL', name, err && err.stack ? err.stack : err);
  }
}

test('SEARCH_FIELDS_AND_TOKENS', () => {
  const line = { title: 'Kettle 水壶', folder: '厨房', tags: ['白底', 'Coffee'], vars: { 场景: '暖光', 空: '' } };
  const rounds = [{ pos: '暖光水壶', neg: '水印', note: '备注', model: 'mj' }, { model: 'sd' }];
  const f = S.buildFields(line, rounds, (m) => (m === 'mj' ? 'Midjourney' : 'Stable Diffusion'));
  assert.equal(f.title, 'kettle 水壶');
  assert.equal(f.folder, '厨房');
  assert.ok(f.tags.includes('coffee'));
  assert.ok(f.body.includes('midjourney'));
  assert.ok(f.vars.includes('暖光'));
  const raw = S.buildFields({ title: '水壶' }, null, null);
  assert.equal(raw.body, '');
  assert.equal(raw.folder, '');
  assert.equal(raw.tags, '');
  const noVars = S.buildFields({ title: '无变量' }, undefined, null);
  assert.equal(noVars.vars, ' ');
  assert.equal(S.buildFields({ title: null, tags: null }, [], null).tags, '');
  assert.match(S.hayOf(f), /kettle/);
  assert.equal(typeof S.hayOf(null), 'string');
  assert.deepEqual(S.expand('水壶'), ['水壶', '电水壶', '热水壶', '烧水壶', 'kettle']);
  assert.deepEqual(S.expand('未知词'), ['未知词']);
  assert.ok(S.exactScore(f, 'kettle') >= 6);
  assert.equal(S.exactScore(f, '不存在'), 0);
  assert.equal(S.exactScore({}, 'x'), 0);
  return { keys: Object.keys(S).length };
});

test('SEARCH_SCORING_MODES_AND_TYPOS', () => {
  const f = S.buildFields({ title: '保温水壶', tags: ['暖光', '白底'], folder: '厨房' }, [{ pos: '咖啡机 水壶 暖光', model: 'x' }], (x) => x);
  assert.equal(S.scoreTokens(f, [], 'kw'), 0);
  assert.equal(S.scoreTokens(f, null, 'kw'), 0);
  assert.ok(S.scoreTokens(f, ['水壶', '暖光'], 'sem') > 0);
  assert.equal(S.scoreTokens(f, ['不存在'], 'sem'), 0);
  assert.ok(S.scoreTokens(f, ['水壶'], 'kw') > 0);
  assert.equal(S.scoreTokens(f, ['水壶', '不存在'], 'kw'), 0);
  assert.ok(S.scoreTokens(f, ['水壶'], 'fz') > 0);
  assert.ok(S.scoreTokens(f, ['保壶'], 'fz') > 0, '漏掉中间字仍应模糊命中');
  assert.equal(S.scoreTokens(f, ['保壶', '不存在'], 'fz'), 0);
  assert.equal(S.fuzzyHit('', '水壶'), false);
  assert.equal(S.fuzzyHit('壶', '水壶'), false);
  assert.equal(S.fuzzyHit('水壶', '水...壶'), true);
  assert.equal(S.fuzzyHit('水壶', '水' + 'x'.repeat(100) + '壶'), false);
  assert.equal(S.fuzzyHit('水壶', '水'), false);
  return { sem: S.scoreTokens(f, ['水壶'], 'sem') };
});

test('SEARCH_SIMILARITY_AND_HELPERS', () => {
  const a = { id: 'a', tags: ['暖光', '极简'], text: '白底水壶 kettle 30' };
  const b = { id: 'b', tags: ['暖光'], text: '暖光白底水壶 kettle' };
  assert.deepEqual([...S.tokensOf('KETTLE 水壶 a 水 123')].sort(), ['123', 'kettle', '水壶', '水'].sort());
  assert.equal(S.tokensOf(null).size, 0);
  assert.equal(S.tokensOf('!!!').size, 0);
  assert.equal(S.tokensOf('水').size, 1);
  const pa = S.prepare(a);
  const pb = S.prepare(b);
  assert.ok(S.similarityPrepared(pa, pb) > 0.3);
  assert.ok(S.similarity(a, b) > 0.3);
  assert.equal(S.similarity({}, {}), 0);
  assert.equal(S.similarityPrepared({ tags: new Set(), toks: new Set() }, { tags: new Set(), toks: new Set() }), 0);
  assert.deepEqual([...S.prepare(null).tags], []);
  assert.equal(S.prepare({ tags: 'bad', text: null }).toks.size, 0);
  const pool = [null, a, b, { id: 'c', tags: [], text: '完全无关 potato' }];
  const top = S.topSimilar(a, pool, 1);
  assert.deepEqual(top.map((x) => x.id), ['b']);
  assert.equal(S.topSimilar(a, null)[0], undefined);
  assert.ok(S.topSimilar(a, pool).length >= 1);
  assert.equal(S.deriveAr('--ar 16:9'), '16:9');
  assert.equal(S.deriveAr('比例：3:4'), '3:4');
  assert.equal(S.deriveAr(null), '');
  assert.deepEqual(S.tokenize('  Hello   WORLD '), ['hello', 'world']);
  assert.deepEqual(S.tokenize(null), []);
  return { score: S.similarity(a, b) };
});

test('COLLECT_TEXT_AND_URL_EDGES', () => {
  assert.equal(C.cleanText(null), '');
  assert.equal(C.cleanText('  a\r\nb\rc  '), 'a\nb\nc');
  assert.equal(C.cleanText(123), '123');
  assert.equal(C.isUrlText(''), false);
  assert.equal(C.isUrlText('   '), false);
  assert.equal(C.isUrlText('http://a.com/x y'), false);
  assert.equal(C.isUrlText('x'.repeat(C.LINK_MAX + 1)), false);
  assert.equal(C.isUrlText('https://example.com/path?q=1#x'), true);
  assert.equal(C.isUrlText('www.example.com'), true);
  assert.equal(C.isUrlText('example.com:8080/a'), true);
  assert.equal(C.isUrlText('https://'), false);
  assert.equal(C.isUrlText('http:///path'), false);
  assert.equal(C.isUrlText('http://example'), false);
  assert.equal(C.isUrlText('example.123'), false);
  assert.equal(C.isUrlText('exa_mple.com'), false);
  assert.equal(C.isUrlText('a..com'), false);
  assert.equal(C.isUrlText('-a.com'), false);
  assert.equal(C.isUrlText('a-.com'), false);
  assert.equal(C.isUrlText('a.' + 'b'.repeat(64) + '.com'), false);
  assert.equal(C.isUrlText('127.0.0.1'), true);
  assert.equal(C.isUrlText('127.0.0.1:8080/x'), true);
  assert.equal(C.isUrlText('999.1.1.1'), false);
  assert.equal(C.isUrlText('localhost'), false);
  assert.equal(C.isUrlText(C.cleanText(null)), false);
  assert.equal(C.classifyClip(undefined), 'none');
  assert.equal(C.classifyClip({ text: '   ' }), 'none');
  assert.equal(C.classifyClip({ hasImage: true, text: 'https://a.com' }), 'image');
  assert.equal(C.classifyClip({ text: ' example.com ' }), 'link');
  assert.equal(C.classifyClip({ text: '普通文字' }), 'text');
  return { urls: true };
});

test('COLLECT_SLOTS_AND_POOL_BOUNDS', () => {
  assert.equal(C.firstEmptyTextSlot(undefined), 0);
  assert.equal(C.firstEmptyTextSlot([]), 0);
  assert.equal(C.firstEmptyTextSlot([undefined, ' ', '\n']), 0);
  assert.equal(C.firstEmptyTextSlot(['a', null, 'c']), 1);
  assert.equal(C.firstEmptyTextSlot(['a', 'b', '']), 2);
  assert.equal(C.firstEmptyTextSlot(['a', 'b', 'c']), -1);
  assert.equal(C.poolRows(0), 1);
  assert.equal(C.poolRows(7), 1);
  assert.equal(C.poolRows(8), 2);
  assert.equal(C.poolRows(16), 3);
  assert.equal(C.poolRows(63, 64), 8);
  assert.equal(C.poolRows(999, 64), 8);
  assert.equal(C.poolRows(-100), 1);
  assert.equal(C.poolRows('abc'), 1);
  assert.equal(C.poolRows(8, 1), 1);
  assert.equal(C.poolRows(9, 10), 2);
  assert.equal(C.poolRows(99, 0), 1);
  assert.equal(C.poolSlots(8), 16);
  assert.equal(C.poolSlots(64), 64);
  return { max: [C.ROW_SIZE, C.MAX_ROWS, C.MAX_OUT, C.MAX_REF, C.TEXT_SLOTS, C.LINK_MAX, C.ROLES.length] };
});

test('KEYWORDS_EXTRACT_OPTIONS_AND_STRUCTURE', () => {
  assert.equal(K.extract(null).empty, true);
  assert.equal(K.extract(undefined, { level: 'bogus' }).level, 'std');
  const structure = K.extract('主体：女孩，颜色：鎏金色，风格：仙气风，元素：水花，氛围：厨房，未知：忽略，颜色：白色，元素：水花', { level: 'strong' });
  assert.equal(structure.empty, false);
  assert.ok(structure.structure.includes('主体'));
  assert.ok(structure.byCat['视觉符号'].includes('水花'));
  assert.ok(structure.byCat['颜色'].includes('鎏金色'));
  assert.ok(structure.byCat['风格'].includes('仙气风'));
  const light = K.extract('便携榨汁机 白色 温馨 水花 一杯热气腾腾的果汁', { level: 'light' });
  assert.ok(light.byCat['主体'].includes('便携榨汁机'));
  assert.ok(light.byCat['产品'].includes('便携榨汁机'));
  assert.ok(light.byCat['颜色'].includes('白色'));
  assert.equal(light.byCat['氛围'].length, 0, '轻度模式只保留核心类');
  const people = K.extract('一位女孩在客厅拿着水花，妈妈和儿童还有猫');
  assert.ok(people.byCat['主体'].includes('女孩'));
  assert.ok(people.byCat['人群'].length > 0);
  const product = K.extract('不锈钢电水壶和电水壶，高颜值保温杯');
  assert.ok(product.byCat['主体'].includes('不锈钢电水壶'));
  assert.ok(product.byCat['品类'].includes('小家电'));
  return { cats: structure.structure.length, light: light.has };
});

test('KEYWORDS_NOTES_DUPLICATES_FILLERS_AND_LIMITS', () => {
  const many = K.extract('水花 水花 蒸汽 蒸汽 冰块 冰块 光斑 光斑 绿植 绿植 鲜花 鲜花 橙子 橙子 红色 红色 奶油风 奶油风 戴森 戴森 非常 十分 特别 超级 极其 格外');
  assert.ok(many.dups.length > 0);
  assert.ok(many.fillers.length > 0);
  assert.ok(many.notes.some((x) => x.k === 'info' && /重复与废话/.test(x.text)));
  const noDup = K.extract('水花 水花 非常 非常', { dup: false });
  assert.equal(noDup.dups.length, 0);
  assert.equal(noDup.fillers.length, 0);
  const contra = K.extract('暖色调和冷色调，白色与黑色，白天和深夜');
  assert.ok(contra.contradictions.length >= 3);
  assert.ok(contra.notes.some((x) => x.k === 'warn'));
  assert.equal(K.extract('暖色调和冷色调', { contra: false }).contradictions.length, 0);
  const off = K.extract('没有任何词', { structure: false, dup: false, contra: false, missing: false });
  assert.equal(off.notes.length, 0);
  const structured = K.extract('主体：女孩。颜色：白色；色调：暖调', { missing: true });
  assert.ok(structured.notes.some((x) => /结构：/.test(x.text)));
  const noStruct = K.extract('普通文本没有标签', { structure: true });
  assert.ok(noStruct.notes.some((x) => /没有「主体/.test(x.text)));
  const miss = K.extract('水壶');
  assert.ok(miss.notes.some((x) => /缺失信息/.test(x.text)));
  return { dups: many.dups.length, fillers: many.fillers.length, contradictions: contra.contradictions.length };
});

test('KEYWORDS_SMART_TITLE_AND_FILL_EDGES', () => {
  const empty = K.smartTitle('   ', 20);
  assert.equal(empty.ok, false);
  assert.equal(empty.reason, 'empty');
  const none = K.smartTitle('！！！，，，', 20);
  assert.equal(none.ok, false);
  assert.equal(none.reason, 'no-text');
  const noComma = K.smartTitle('奶油风 女孩 戴森吹风机 水花 电商主图', 14);
  assert.equal(noComma.ok, true);
  assert.ok(K.smartTitle('奶油风 极简 高级感 水花', 12).ok);
  const capped = K.smartTitle('极简奶油风少女心事保温水壶电水壶', 4);
  assert.equal(Array.from(capped.title).length <= 4, true);
  const natural = K.smartTitle('奶油风，女孩，水花，电商主图', 20);
  assert.equal(natural.ok, true);
  assert.ok(natural.title.includes('奶油风') || natural.title.length > 0);
  const small = K.smartTitle('奶油风，水花', 3);
  assert.equal(small.ok, true, '小于 4 的 maxLen 回退默认值');
  assert.deepEqual(K.smartFill('   '), K.smartFill(null));
  assert.equal(K.smartFill('   ').ok !== undefined, true);
  assert.equal(K.CATEGORIES.length, 16);
  assert.equal(K.LEVELS.strong.limit, 9);
  return { natural: natural.title, capped: capped.title };
});

console.log('SUMMARY', JSON.stringify({ passed, failed }));
if (failed) process.exit(1);
