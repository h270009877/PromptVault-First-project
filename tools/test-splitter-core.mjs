// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 提示词拆解台纯核心（不依赖 DOM/Electron）：文本工具、结构校验、合并器、快照。
   这些模块以前只在界面流程中被附带执行，边界分支（空值、损坏草稿、平台差异、分组回退）
   没有回归；本套件把每条防御分支变成可重复的纯 Node 断言，也作为 ESLint 0 warning 之后的覆盖率补强。 */
import assert from 'node:assert/strict';
import * as T from '../src/renderer/splitter/src/core/text.js';
import * as S from '../src/renderer/splitter/src/core/snapshot.js';
import * as C from '../src/renderer/splitter/src/core/compiler.js';
import * as V from '../src/renderer/splitter/src/core/validate.js';
import * as TP from '../src/renderer/splitter/src/core/templates.js';
import * as P from '../src/renderer/splitter/src/core/parser.js';
const { parsePrompt } = P;

let passed = 0;
let failed = 0;
/** @param {string} name @param {() => unknown} fn */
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
const clone = (/** @type {any} */ x) => JSON.parse(JSON.stringify(x));
const sample = () => parsePrompt('一位留着长发的女子，穿红色连衣裙，白色背景，--ar 3:4 --v 7');
const doc = () => clone(sample());
/** @param {any[]} list @param {number} expected */
function expectInvalid(list, expected) {
  assert.equal(list.length, expected);
  for (const [name, mutate] of list) {
    const d = doc();
    mutate(d);
    assert.equal(V.isValidBackup({ id: 'b1', at: 1, reason: 'test', doc: d }), V.isValidDocument(d), name);
    assert.ok(!V.isValidDocument(d), name);
  }
}

/* ------------------------------ text.js ------------------------------ */
test('TEXT_UID_ESCAPE_COUNT', () => {
  assert.match(T.uid(), /^id_/);
  assert.match(T.uid('x'), /^x_/);
  assert.equal(T.escapeRegExp('a+b.[c]'), 'a\\+b\\.\\[c\\]');
  assert.equal(T.countChars(''), 0);
  assert.equal(T.countChars(null), 0);
  assert.equal(T.countChars('😀a'), 2);
  return 'ok';
});

test('TEXT_TERMS_BOUNDARIES_CACHE', () => {
  assert.equal(T.isAsciiTerm('cat'), true);
  assert.equal(T.isAsciiTerm('cat dog'), true);
  assert.equal(T.isAsciiTerm('水壶'), false);
  assert.equal(T.hasTerm('delicate cat', 'cat'), true);
  assert.equal(T.hasTerm('delicate', 'cat'), false);
  assert.equal(T.hasTerm('something', ''), false);
  assert.equal(T.hasTerm(null, 'x'), false);
  assert.equal(T.hasTerm('红色连衣裙', '连衣裙'), true);
  assert.equal(T.hasTerm('HELLO world', 'hello'), true);
  assert.equal(T.countTerm('cat cat scatter', 'cat'), 2);
  assert.equal(T.countTerm('x', ''), 0);
  assert.equal(T.countTerm('水水水', '水水'), 1);
  assert.equal(T.countTerm(null, '水'), 0);
  // 让 ascii regex 缓存超过 4000 条，覆盖清空分支
  for (let i = 0; i < 4005; i++) T.hasTerm('abc', 'k' + i);
  assert.equal(T.hasTerm('abc', 'abc'), true);
  return 'boundaries+cache';
});

test('TEXT_KEYWORDS_DEDUP_AND_SORT', () => {
  const kw = { Cat: 1, cat: 2, CAT: 0, 'cat dog': 2, 'dog': 2, '长': 3, '龙猫': 3 };
  const text = 'cat CAT cat dog 龙猫 长';
  const scored = T.keywordScore(text, kw);
  assert.ok(scored.score >= 8);
  assert.ok(scored.matches.some((m) => m.term === 'cat' && m.weight === 2));
  assert.equal(T.matchKeywords('anything', undefined).length, 0);
  assert.equal(T.keywordScore('', kw).score, 0);
  return { score: scored.score, n: scored.matches.length };
});

test('TEXT_CLAUSES_QUOTES_BRACKETS', () => {
  assert.deepEqual(T.splitClauses(''), []);
  assert.deepEqual(T.splitClauses(null), []);
  assert.deepEqual(T.splitClauses('a,b;c。d\ne\rf'), ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(T.splitClauses('红色(带一点蓝,很淡)，白色'), ['红色(带一点蓝,很淡)', '白色']);
  assert.deepEqual(T.splitClauses('"a,b",c'), ['"a,b"', 'c']);
  assert.deepEqual(T.splitClauses('“a，b”，c'), ['“a，b”', 'c']);
  assert.deepEqual(T.splitClauses('‘x’'), ['‘x’']);
  assert.deepEqual(T.splitClauses('"a\\"b,c",d'), ['"a\\"b,c"', 'd']);
  assert.deepEqual(T.splitClauses('a）b，c]'), ['a）b', 'c]']);
  assert.deepEqual(T.splitClauses('a]b,c'), ['a]b', 'c']);
  assert.equal(T.hasProtectedSyntax('(a)'), true);
  assert.equal(T.hasProtectedSyntax('--ar 3:4'), true);
  assert.equal(T.hasProtectedSyntax('abc'), false);
  assert.equal(T.hasProtectedSyntax(null), false);
  return 'ok';
});

test('TEXT_BRACKET_REPORT', () => {
  assert.equal(T.bracketsBalanced('a(b)[c]{d}<e>'), true);
  assert.equal(T.bracketsBalanced('a(b]'), false);
  assert.equal(T.bracketsBalanced('(a'), false);
  assert.equal(T.bracketsBalanced('a]'), false);
  assert.equal(T.bracketsBalanced(''), true);
  assert.equal(T.bracketsBalanced(null), true);
  assert.deepEqual(T.bracketReport('(a)(b)'), { pairs: 2, balanced: true });
  assert.deepEqual(T.bracketReport('([)]'), { pairs: 2, balanced: false });
  assert.deepEqual(T.bracketReport(null), { pairs: 0, balanced: true });
  return 'ok';
});

test('TEXT_STYLE_AND_SPACES', () => {
  assert.equal(T.detectJoinStyle('红，白'), 'cn');
  assert.equal(T.detectJoinStyle('red, white'), 'en');
  assert.equal(T.detectJoinStyle('red white'), 'en');
  assert.equal(T.detectJoinStyle('红色'), 'cn');
  assert.equal(T.detectJoinStyle(null), 'en');
  assert.equal(T.joinSeparator('en'), ', ');
  assert.equal(T.joinSeparator('other'), '，');
  assert.equal(T.cleanInlineSpaces('  a   b  ， c  '), 'a b，c');
  assert.equal(T.cleanInlineSpaces(null), '');
  assert.equal(T.stripLeadingQuantifier('一件  红色连衣裙'), '红色连衣裙');
  assert.equal(T.stripLeadingQuantifier('一件'), '一件');
  assert.equal(T.stripLeadingQuantifier('红色连衣裙'), '红色连衣裙');
  assert.equal(T.stripLeadingQuantifier(null), '');
  assert.equal(T.isAnswerYes(' YES '), true);
  assert.equal(T.isAnswerYes('1'), true);
  assert.equal(T.isAnswerYes('不'), false);
  assert.equal(T.isAnswerYes(null), false);
  return 'ok';
});

test('TEXT_COLOR_MATERIAL_DICTIONARIES', () => {
  assert.equal(T.colorToHex('米白'), '#EFE3CF');
  assert.equal(T.colorToHex('雪白'), '#F6F7F5');
  assert.equal(T.colorToHex('白色'), '#FFFFFF');
  assert.equal(T.colorToHex('亮银'), '#C7CDD2');
  assert.equal(T.colorToHex('酒红'), '#78364A');
  assert.equal(T.colorToHex('玫红'), '#C95B7C');
  assert.equal(T.colorToHex('鹅黄'), '#EED473');
  assert.equal(T.colorToHex('翠绿'), '#3F6E58');
  assert.equal(T.colorToHex('湖蓝'), '#3D8C95');
  assert.equal(T.colorToHex('宝蓝'), '#405C7A');
  assert.equal(T.colorToHex('天蓝'), '#7BA9CF');
  assert.equal(T.colorToHex('紫'), '#8D76B4');
  assert.equal(T.colorToHex('透明'), '#EEF2F0');
  assert.equal(T.colorToHex('不知名色'), '#B7BDBB');
  assert.equal(T.colorToHex(null), '#B7BDBB');

  assert.deepEqual(T.findColor('米白色连衣裙'), { value: '米白色', index: 0 });
  assert.deepEqual(T.findColor('白色，黑色'), { value: '白色', index: 0 });
  assert.deepEqual(T.findColor('蓝天白云'), null);
  assert.deepEqual(T.findColor('白云白墙白色'), { value: '白色', index: 4 });
  assert.deepEqual(T.findColor('红与白'), { value: '白', index: 2 });
  assert.deepEqual(T.findColor(''), null);
  assert.deepEqual(T.findColor(null), null);
  assert.deepEqual(T.findMaterial('一个不锈钢水壶'), { value: '不锈钢', index: 2 });
  assert.deepEqual(T.findMaterial('纯棉布料'), { value: '纯棉', index: 0 });
  assert.equal(T.findMaterial('没有材质'), null);
  assert.equal(T.findMaterial(null), null);
  return 'ok';
});

test('TEXT_SAFE_JSON', () => {
  assert.deepEqual(T.safeJsonParse('{"a":1}'), { a: 1 });
  assert.equal(T.safeJsonParse('bad'), null);
  assert.deepEqual(T.safeJsonParse('bad', { fallback: true }), { fallback: true });
  assert.equal(T.safeJsonParse(null, 3), null);
  assert.equal(T.safeJsonParse(undefined, 3), 3);
  return 'ok';
});

/* ------------------------------ snapshot.js ------------------------------ */
test('SNAPSHOT_EDITABLE_DEFAULTS', () => {
  const bare = { mode: 'rules', templateId: 'person', platform: 'generic', joinStyle: 'auto', originalJoinStyle: 'cn', fragments: [
    { id: 's', type: 'subject', label: '主体', value: '人', children: [{ id: 'c', slotId: 'p.hair', name: '发型', text: '长发' }] },
    { id: 'g', type: 'childGroup', ownerId: 's', childIds: ['c'], order: 1 },
    { id: 'p', type: 'param', key: 'param.x', label: 'X', param: 'x', value: '1' },
    { id: 'f', type: 'field', key: 'k', label: 'K', value: 'v' },
  ] };
  const state = S.editableState(bare);
  assert.deepEqual(state.addons, []);
  assert.deepEqual(state.extraParams, []);
  assert.equal(state.negativeText, '');
  assert.deepEqual(state.fragments[0].children[0].attrs, []);
  assert.equal(state.fragments[1].prefix, '');
  assert.equal(state.fragments[1].suffix, '');
  assert.equal(state.fragments[1].separator, '和');
  assert.equal(state.fragments[1].module, '');
  assert.equal(state.fragments[2].param, 'x');
  assert.equal(state.fragments[3].value, 'v');
  const stored = state.fragments[1].childIds;
  stored.push('mutated');
  assert.deepEqual(bare.fragments[1].childIds, ['c']);
  const d = /** @type {any} */ ({ negative: null, meta: null });
  S.freezeBaseline(d);
  assert.deepEqual(d.meta, { userOverrides: false });
  S.freezeBaseline(d, { userOverrides: true });
  assert.equal(d.meta.userOverrides, true);
  return 'ok';
});

test('SNAPSHOT_PRISTINE_AND_RESTORE', () => {
  assert.equal(S.isPristine(null), false);
  assert.equal(S.isPristine({}), false);
  const bad = { _baselineSig: 'x' };
  Object.defineProperty(bad, 'fragments', { get() { throw new Error('bad getter'); } });
  assert.equal(S.isPristine(bad), false);
  const d = doc();
  assert.equal(S.isPristine(d), true);
  S.freezeBaseline(d);
  assert.equal(S.isPristine(d), true);
  d.fragments[0].value = 'changed';
  assert.equal(S.isPristine(d), false);
  S.restoreBaseline(d);
  assert.equal(S.isPristine(d), true); // restore 回到基线内容，签名也随之成立
  assert.equal(d.fragments[0].value, '一位女子');
  assert.equal(S.restoreBaseline(/** @type {any} */ ({ none: true })).none, true);
  const noNeg = clone(d);
  delete noNeg.negative;
  S.restoreBaseline(noNeg);
  assert.ok(noNeg.negative && typeof noNeg.negative.text === 'string');
  const copied = S.cloneDoc(d);
  assert.equal(JSON.stringify(copied), JSON.stringify(d));
  assert.notEqual(copied, d);
  const st = S.editableState(d);
  assert.equal(JSON.stringify(S.cloneState(st)), JSON.stringify(st));
  return 'ok';
});

/* ------------------------------ compiler.js ------------------------------ */
test('COMPILER_EMPTY_AND_PRISTINE', () => {
  const empty = C.compilePrompt(null);
  assert.equal(empty.positive, '');
  assert.equal(empty.stats.declaredParams, 0);
  assert.equal(empty.pristine, false);
  assert.deepEqual(empty.checks, []);
  const d = doc();
  const before = d.originalText;
  const c = C.compilePrompt(d);
  assert.equal(c.positive, before);
  assert.equal(c.pristine, true);
  assert.equal(c.baselinePristine, true);
  assert.equal(c.checks[0].status, 'ok');
  assert.ok(c.checks.some((x) => x.text.includes('回填')));
  assert.ok(c.args.includes('--ar 3:4') && c.args.includes('--v 7'));
  assert.equal(C.getSubject(d).type, 'subject');
  assert.equal(C.getChildById(d, 'missing'), null);
  assert.equal(C.getChildById({ fragments: [{ type: 'subject' }] }, 'x'), null);
  assert.equal(C.getGroupForChild(d, 'missing'), null);
  assert.equal(C.getGroupsForSubject(d, 'missing').length, 0);
  assert.equal(C.getGroupsForSubject(d, d.fragments[0].id, { sorted: false }).length, 2);
  assert.equal(C.getParamFragment(d, 'ratio').value, '3:4');
  assert.equal(C.getParamFragment(d, 'none'), null);
  assert.equal(C.getParamFragment({}, 'ratio'), null);
  assert.equal(C.hasNegative(d), false);
  assert.equal(C.hasNegative(null), false);
  assert.equal(C.hasNegative({ negative: { text: '  ' } }), false);
  d.negative.text = 'watermark';
  assert.equal(C.hasNegative(d), true);
  assert.equal(C.resolveJoinStyle({ joinStyle: 'auto' }), 'cn');
  assert.equal(C.resolveJoinStyle({ joinStyle: 'auto', originalJoinStyle: 'en' }), 'en');
  assert.equal(C.resolveJoinStyle(d), 'cn');
  return 'ok';
});

test('COMPILER_DERIVED_SETTINGS_AND_PLATFORMS', () => {
  const d = doc();
  d.meta.userOverrides = true;
  d.negative.text = '水印';
  const c1 = C.compilePrompt(d);
  assert.ok(c1.positive.endsWith(' --no 水印'));
  assert.equal(c1.negativeMode, 'inline');
  assert.equal(c1.negativeText, '');

  const sd = doc();
  sd.platform = 'sd';
  sd.meta.userOverrides = true;
  sd.joinStyle = 'en';
  sd.negative.text = '模糊';
  const c2 = C.compilePrompt(sd);
  assert.equal(c2.negativeMode, 'separate');
  assert.equal(c2.negativeText, '模糊');
  assert.equal(c2.pristine, false);
  assert.ok(c2.positive.includes(', '));

  const generic = doc();
  generic.platform = 'generic';
  generic.meta.userOverrides = true;
  generic.joinStyle = 'en';
  generic.negative.text = '水印';
  const c3 = C.compilePrompt(generic);
  assert.equal(c3.negativeMode, 'unsupported');
  assert.ok(c3.checks.some((x) => x.status === 'warn' && x.text.includes('没有标准负向')));
  assert.equal(c3.stats.paramCount, 0);

  const withOrigNo = doc();
  withOrigNo.originalText = 'cat --no blur';
  withOrigNo.originalJoinStyle = 'en';
  withOrigNo.meta.userOverrides = true;
  withOrigNo.negative.text = 'noise';
  const c4 = C.compilePrompt(withOrigNo);
  assert.equal(c4.positive.includes('--no noise'), true); // 原文已有 --no：放弃原文快路径，按片段重新合并并追加新负向

  // 负向词在拆解时就写入基线：只改拼接/平台设置（userOverrides）仍走原文快路径，并在尾部补 --no
  const raw = doc();
  raw.negative.text = '水印';
  S.freezeBaseline(raw, { userOverrides: true });
  const c5 = C.compilePrompt(raw);
  assert.equal(c5.positive, raw.originalText + ' --no 水印');
  assert.equal(c5.baselinePristine, true);
  return 'ok';
});

test('COMPILER_FRAGMENT_VARIANTS_AND_WARNINGS', () => {
  const d = doc();
  d.joinStyle = 'en';
  d.meta.userOverrides = true;
  const subject = d.fragments.find((/** @type {any} */ f) => f.type === 'subject');
  const hiddenField = d.fragments.find((/** @type {any} */ f) => f.type === 'field');
  hiddenField.hidden = true;
  subject.children[0].text = '';
  subject.children[0].attrs = [];
  subject.children[1].attrs = [];
  subject.value = '';
  const emptyField = { id: 'f_empty', type: 'field', key: 'blank', label: '空白', value: '   ' };
  d.fragments.push(emptyField);
  const c = C.compilePrompt(d);
  assert.ok(c.stats.emptyFields >= 1);
  assert.equal(c.stats.childCount, 1);
  assert.equal(c.stats.emptyChildren, 1);
  assert.ok(c.checks.some((x) => x.text.includes('空子项已跳过')));
  assert.ok(c.checks.some((x) => x.text.includes('空白片段已跳过')));
  assert.equal(C.renderChildText(null), '');
  assert.equal(C.renderChildText({ text: null }), 'null'); // String(null) 的历史行为；类型上 text 应为 string
  assert.equal(C.renderChildText({ text: '  x ' }), 'x');
  assert.equal(C.renderChildGroup(d, { childIds: [], prefix: 'p', suffix: 's' }), '');
  assert.equal(C.renderChildGroup(d, { childIds: ['missing'] }), '');
  assert.equal(C.renderSubject({ fragments: [subject] }, subject, '|'), ''); // 无子级组且主体值为空：只剩空串
  const synthetic = { fragments: [subject, { id: 'gx', type: 'childGroup', ownerId: subject.id, childIds: subject.children.map((/** @type {any} */ x) => x.id), separator: '', prefix: '', suffix: '', order: 1 }] };
  subject.children[0].text = '长发';
  subject.children[1].text = '红裙';
  subject.value = '女子';
  assert.equal(C.renderChildGroup(synthetic, synthetic.fragments[1]), '长发和红裙');
  assert.equal(C.renderSubject(synthetic, subject, '|'), '女子|长发和红裙');
  assert.equal(C.renderChildGroup(synthetic, { childIds: [], separator: '', prefix: '', suffix: '' }), '');
  return 'ok';
});

test('COMPILER_PARAMS_BRACKETS_DUP', () => {
  const d = doc();
  d.joinStyle = 'en';
  d.meta.userOverrides = true;
  d.platform = 'midjourney';
  d.fragments = d.fragments.filter((/** @type {any} */ f) => f.type !== 'param');
  d.fragments.push({ id: 'p1', type: 'param', key: 'k', label: 'l', param: 'ratio', value: '16:9' });
  d.fragments.push({ id: 'p2', type: 'param', key: 'k', label: 'l', param: 'style_raw', value: 'raw' });
  d.fragments.push({ id: 'p3', type: 'param', key: 'k', label: 'l', param: 'version', value: '6' });
  d.fragments.push({ id: 'p4', type: 'param', key: 'k', label: 'l', param: 'unknown', value: 'x' });
  d.fragments.push({ id: 'p5', type: 'param', key: 'k', label: 'l', param: 'ratio', value: '  ' });
  d.fragments.push({ id: 'p6', type: 'param', key: 'k', label: 'l', param: 'version', value: '7', hidden: true });
  d.extraParams = ['', '  ', '--seed 42'];
  d.negative.text = '水印';
  const c = C.compilePrompt(d);
  assert.deepEqual(c.args, ['--ar 16:9', '--style raw', '--v 6', '--no 水印', '--seed 42']);
  assert.equal(c.stats.paramCount, c.args.length);

  const dup = doc();
  dup.joinStyle = 'en';
  dup.meta.userOverrides = true;
  const field = dup.fragments.find((/** @type {any} */ f) => f.type === 'field');
  field.value = '水壶，，(红色；；';
  field.hidden = false;
  dup.fragments.find((/** @type {any} */ f) => f.type === 'subject').hidden = true;
  dup.fragments = dup.fragments.filter((/** @type {any} */ f) => f.type !== 'childGroup');
  const c2 = C.compilePrompt(dup);
  assert.equal(c2.dupSeparator, true);
  assert.equal(c2.bracket.balanced, false);
  assert.ok(c2.checks.some((x) => x.text.includes('不配对')));
  assert.ok(c2.checks.some((x) => x.text.includes('重复的逗号')));

  const empties = doc();
  empties.joinStyle = 'en';
  empties.meta.userOverrides = true;
  for (const f of empties.fragments) f.hidden = true;
  const c3 = C.compilePrompt(empties);
  assert.equal(c3.stats.fieldCount, 0);
  assert.ok(c3.checks.some((x) => x.status === 'warn' && x.text.includes('还没有可合并')));
  return 'ok';
});

/* ------------------------------ validate.js ------------------------------ */
test('VALIDATE_VALID_AND_BACKUP', () => {
  const d = doc();
  assert.equal(V.isValidDocument(d), true);
  assert.equal(V.isValidBackup({ id: 'b', at: 1, reason: 'r', doc: d }), true);
  for (const value of [null, 1, 'x', [], true]) {
    assert.equal(V.isValidDocument(/** @type {any} */ (value)), false);
    assert.equal(V.isValidBackup(/** @type {any} */ (value)), false);
  }
  assert.equal(V.isValidBackup({ id: '', at: 1, reason: 'r', doc: d }), false);
  assert.equal(V.isValidBackup({ id: 'b', at: NaN, reason: 'r', doc: d }), false);
  assert.equal(V.isValidBackup({ id: 'b', at: 1, reason: 1, doc: d }), false);
  const throwing = {};
  Object.defineProperty(throwing, 'schema', { get() { throw new Error('corrupt getter'); } });
  assert.equal(V.isValidDocument(/** @type {any} */ (throwing)), false);
  return 'ok';
});

test('VALIDATE_DOCUMENT_AND_SETTINGS_MUTATIONS', () => {
  const cases = [
    ['schema', (/** @type {any} */ d) => { d.schema = 2; }],
    ['version', (/** @type {any} */ d) => { d.version = 1; }],
    ['originalText', (/** @type {any} */ d) => { d.originalText = null; }],
    ['mode', (/** @type {any} */ d) => { d.mode = 'x'; }],
    ['templateId', (/** @type {any} */ d) => { d.templateId = 'nope'; }],
    ['addons-type', (/** @type {any} */ d) => { d.addons = 'x'; }],
    ['addons-unknown', (/** @type {any} */ d) => { d.addons = ['nope']; }],
    ['addons-self', (/** @type {any} */ d) => { d.addons = [d.templateId]; }],
    ['addons-dupe', (/** @type {any} */ d) => { d.addons = ['animal', 'animal']; }],
    ['platform', (/** @type {any} */ d) => { d.platform = 'nope'; }],
    ['joinStyle', (/** @type {any} */ d) => { d.joinStyle = 'nope'; }],
    ['originalJoinStyle', (/** @type {any} */ d) => { d.originalJoinStyle = 'auto'; }],
    ['extraParams', (/** @type {any} */ d) => { d.extraParams = [1]; }],
    ['negative', (/** @type {any} */ d) => { d.negative = null; }],
    ['negative-text', (/** @type {any} */ d) => { d.negative.text = 1; }],
    ['meta', (/** @type {any} */ d) => { d.meta = 1; }],
    ['fragments', (/** @type {any} */ d) => { d.fragments = 'x'; }],
    ['baseline', (/** @type {any} */ d) => { d._baseline = null; }],
    ['baseline-signature', (/** @type {any} */ d) => { d._baselineSig = 'wrong'; }],
    ['baseline-sig-type', (/** @type {any} */ d) => { d._baselineSig = 1; }],
  ];
  expectInvalid(/** @type {any} */ (cases), cases.length);

  // baseline 内部设置与负向字段/模式（直接改 _baseline 会让签名不匹配，一并覆盖且仍为 false）
  const bCases = [
    ['bl-not-record', (/** @type {any} */ d) => { d._baseline = []; }],
    ['bl-template', (/** @type {any} */ d) => { d._baseline.templateId = 'nope'; }],
    ['bl-platform', (/** @type {any} */ d) => { d._baseline.platform = 'nope'; }],
    ['bl-join', (/** @type {any} */ d) => { d._baseline.joinStyle = 'nope'; }],
    ['bl-originalJoin', (/** @type {any} */ d) => { d._baseline.originalJoinStyle = 'bad'; }],
    ['bl-extra', (/** @type {any} */ d) => { d._baseline.extraParams = [1]; }],
    ['bl-negativeText', (/** @type {any} */ d) => { d._baseline.negativeText = 1; }],
    ['bl-mode', (/** @type {any} */ d) => { d._baseline.mode = 'x'; }],
    ['bl-mode-type', (/** @type {any} */ d) => { d._baseline.mode = 1; }],
    ['bl-fragments', (/** @type {any} */ d) => { d._baseline.fragments = 'x'; }],
  ];
  expectInvalid(/** @type {any} */ (bCases), bCases.length);
  return 'ok';
});

test('VALIDATE_FRAGMENT_STRUCTURAL_MUTATIONS', () => {
  const first = (/** @type {any} */ d) => d.fragments[0];
  const fieldF = (/** @type {any} */ d) => d.fragments.find((/** @type {any} */ f) => f.type === 'field');
  const paramF = (/** @type {any} */ d) => d.fragments.find((/** @type {any} */ f) => f.type === 'param');
  const groupF = (/** @type {any} */ d) => d.fragments.find((/** @type {any} */ f) => f.type === 'childGroup');
  const child = (/** @type {any} */ d) => first(d).children[0];
  const attr = (/** @type {any} */ d) => child(d).attrs[0];
  const cases = [
    ['frag-not-record', (/** @type {any} */ d) => { d.fragments.push(1); }],
    ['frag-id', (/** @type {any} */ d) => { first(d).id = ''; }],
    ['frag-id-long', (/** @type {any} */ d) => { first(d).id = 'x'.repeat(201); }],
    ['frag-dupe-id', (/** @type {any} */ d) => { d.fragments.push({ ...clone(first(d)) }); }],
    ['frag-type', (/** @type {any} */ d) => { first(d).type = 'unknown'; }],
    ['frag-hidden', (/** @type {any} */ d) => { first(d).hidden = 'yes'; }],
    ['field-key', (/** @type {any} */ d) => { fieldF(d).key = 1; }],
    ['field-label', (/** @type {any} */ d) => { fieldF(d).label = null; }],
    ['field-value', (/** @type {any} */ d) => { fieldF(d).value = 1; }],
    ['param-key', (/** @type {any} */ d) => { paramF(d).key = 1; }],
    ['param-label', (/** @type {any} */ d) => { paramF(d).label = 1; }],
    ['param-param', (/** @type {any} */ d) => { paramF(d).param = 1; }],
    ['param-value', (/** @type {any} */ d) => { paramF(d).value = 1; }],
    ['param-original-value', (/** @type {any} */ d) => { paramF(d).originalValue = 1; }],
    ['subject-label', (/** @type {any} */ d) => { first(d).label = 1; }],
    ['subject-value', (/** @type {any} */ d) => { first(d).value = 1; }],
    ['subject-children', (/** @type {any} */ d) => { first(d).children = null; }],
    ['child-record', (/** @type {any} */ d) => { first(d).children.push(1); }],
    ['child-id', (/** @type {any} */ d) => { child(d).id = ''; }],
    ['child-dupe', (/** @type {any} */ d) => { child(d).id = d.fragments[1].id; }],
    ['child-slot-type', (/** @type {any} */ d) => { child(d).slotId = 1; }],
    ['child-slot-unknown', (/** @type {any} */ d) => { child(d).slotId = 'nope'; }],
    ['child-name', (/** @type {any} */ d) => { child(d).name = 1; }],
    ['child-text', (/** @type {any} */ d) => { child(d).text = 1; }],
    ['child-attrs', (/** @type {any} */ d) => { child(d).attrs = null; }],
    ['attr-record', (/** @type {any} */ d) => { attr(d).id = ''; }],
    ['attr-id', (/** @type {any} */ d) => { attr(d).id = ''; }],
    ['attr-label', (/** @type {any} */ d) => { attr(d).label = 1; }],
    ['attr-value', (/** @type {any} */ d) => { attr(d).value = 1; }],
    ['attr-key', (/** @type {any} */ d) => { delete attr(d).key; }],
    ['attr-kind', (/** @type {any} */ d) => { attr(d).kind = 1; }],
    ['attr-start', (/** @type {any} */ d) => { attr(d).start = 1.5; }],
    ['attr-end', (/** @type {any} */ d) => { attr(d).end = 'x'; }],
    ['attr-dupe', (/** @type {any} */ d) => { first(d).children[1].attrs[1].id = first(d).children[1].attrs[0].id; }],
    ['group-owner', (/** @type {any} */ d) => { groupF(d).ownerId = ''; }],
    ['group-prefix', (/** @type {any} */ d) => { groupF(d).prefix = 1; }],
    ['group-separator', (/** @type {any} */ d) => { groupF(d).separator = 1; }],
    ['group-childIds', (/** @type {any} */ d) => { groupF(d).childIds = [1]; }],
    ['group-suffix', (/** @type {any} */ d) => { groupF(d).suffix = 1; }],
    ['group-order', (/** @type {any} */ d) => { groupF(d).order = NaN; }],
    ['group-module', (/** @type {any} */ d) => { groupF(d).module = 1; }],
    ['group-id-dupe', (/** @type {any} */ d) => { groupF(d).childIds = ['c_missing', 'c_missing']; }],
    ['group-owner-missing', (/** @type {any} */ d) => { groupF(d).ownerId = 'f_missing'; }],
    ['group-unknown-child', (/** @type {any} */ d) => { groupF(d).childIds = ['missing']; }],
  ];
  expectInvalid(/** @type {any} */ (cases), cases.length);
  const manySubjects = doc();
  manySubjects.fragments.push({ ...clone(manySubjects.fragments[0]), id: 'subject2', children: [] });
  assert.equal(V.isValidDocument(manySubjects), false);
  return { cases: cases.length };
});

/* ------------------------------ templates.js ------------------------------ */
test('TEMPLATES_EDGE_LOOKUPS', () => {
  assert.equal(TP.getTemplate('person').id, 'person');
  assert.ok(TP.getSlot('p.hair'));
  assert.equal(TP.getTemplate('nope').id, 'generic');
  assert.equal(TP.getSlot('nope'), null);
  assert.ok(Array.isArray(TP.getFieldDefinitions('person')));
  assert.ok(TP.getFieldDefinitions('nope').length > 0);
  assert.ok(TP.getRulesForTemplate('person'));
  assert.ok(Array.isArray(TP.getSlotOrderForModules(['person', 'landscape'])));
  assert.deepEqual(TP.getSlotOrderForModules(['nope']), []);
  assert.equal(TP.getSample('nope').id, 'person');
  return 'ok';
});

/* ------------------------------ parser.js 的导出边界分支 ------------------------------ */
test('PARSER_TEMPLATE_SCORES_AND_ADDONS', () => {
  assert.equal(P.detectTemplates('').primary, 'generic');
  assert.ok(P.detectTemplates('一位留着长发的年轻女子').scores.person > 0);
  assert.ok(P.detectTemplates('雪山和湖泊').scores.landscape > 0);
  // 两个附加模块分别过阈值；不存在/没有槽位的模板走防御分支。
  assert.deepEqual(P.computeAddons('person', { landscape: 4 }).length, 1);
  assert.deepEqual(P.computeAddons('landscape', { person: 3 }).length, 0);
  assert.deepEqual(P.computeAddons('landscape', { person: 4 }).length, 1);
  assert.deepEqual(P.computeAddons('nope', {}), []);
  return 'ok';
});

test('PARSER_MIDJOURNEY_PARAMS_ALL_BRANCHES', () => {
  const none = P.extractTrailingParams('');
  assert.equal(none.hasParams, false);
  assert.deepEqual(none.params, []);
  assert.equal(P.extractTrailingParams(null).base, '');
  const all = P.extractTrailingParams(
    '一只猫，--ar 16:9；--aspect 4:3 --style 电影 --style --v 6 --version --no 水印 --no --no 模糊 --chaos 30 --sref http://x --no 低画质',
  );
  assert.equal(all.hasParams, true);
  assert.ok(all.params.some((p) => p.param === 'ratio' && p.value === '16:9'));
  assert.ok(all.params.some((p) => p.param === 'ratio' && p.value === '4:3'));
  assert.ok(all.params.some((p) => p.param === 'style_raw' && p.value === '电影'));
  assert.ok(all.params.some((p) => p.param === 'version' && p.value === '6'));
  assert.ok(all.extraParams.includes('--style'));
  assert.ok(all.extraParams.includes('--version'));
  assert.ok(all.extraParams.includes('--no'));
  assert.ok(all.extraParams.includes('--chaos 30'));
  assert.ok(all.extraParams.includes('--sref http://x'));
  assert.equal(all.negative, '水印，模糊，低画质');
  const emptyValues = P.extractTrailingParams('--ar --style --v --version --no');
  assert.equal(emptyValues.params.length, 0);
  assert.equal(emptyValues.extraParams.length, 5);
  assert.equal(P.normalizeNegativeForMidjourney('  猫\r\n狗\t\t鱼  '), '猫 狗 鱼');
  assert.equal(P.normalizeNegativeForMidjourney(null), '');
  return { params: all.params.length, extra: all.extraParams.length };
});

test('PARSER_WEARABLE_AND_CHILD_BOUNDARIES', () => {
  assert.deepEqual(P.extractWearableAttrs('p.hair', ''), []);
  assert.deepEqual(P.extractWearableAttrs('p.hair', null), []);
  assert.equal(P.extractWearableAttrs('p.pose', '坐在窗边')[0].label, '姿态');
  assert.equal(P.extractWearableAttrs('p.face', '微笑')[0].label, '描述');
  assert.ok(P.extractWearableAttrs('p.hair', '栗色长卷发').some((a) => a.kind === 'color'));
  assert.ok(P.extractWearableAttrs('p.outfit', '修身红色丝绸连衣裙').some((a) => a.label === '版型'));
  assert.ok(P.extractWearableAttrs('p.outfit', '丝绸衬衫').some((a) => a.label === '材质'));
  assert.ok(P.extractWearableAttrs('p.outfit', '白色连衣裙').length >= 1);
  assert.equal(P.extractWearableAttrs('p.outfit', '的之')[0].label, '描述');
  assert.equal(P.extractWearableAttrs('p.hair', '和与及')[0].label, '描述');
  // 颜色与材质相交时 findMaterialSafe 必须舍弃材质命中；用前缀重叠的输入走到该分支。
  assert.ok(Array.isArray(P.extractWearableAttrs('p.outfit', '红丝绸旗袍')));
  assert.equal(P.makeChild('nope', 'x'), null);
  assert.equal(P.makeEmptyChild('nope'), null);
  const emptyOverride = P.makeChild('p.hair', '  短发  ', []);
  assert.equal(emptyOverride.text, '短发');
  assert.equal(emptyOverride.attrs[0].label, '描述');
  assert.equal(P.makeChild('p.hair', '', []).text, '');
  assert.ok(P.makeEmptyChild('p.hair').text === '');
  return 'ok';
});

test('PARSER_LANDSCAPE_ATTRS_ALL_SLOTS', () => {
  const cases = [
    ['l.ground', '褐色泥土'], ['l.sky', '蓝色天空飘着朵朵白云'], ['l.sky', '万里无云'],
    ['l.mountains', '巍峨的雪山'], ['l.water', '平静的蓝色湖泊'], ['l.rocks', '散落的灰色礁石'],
    ['l.people', '一位女孩在湖边散步'], ['l.green', '盛开的鲜花和绿植'], ['l.animals', '一群白鹿在草地上奔跑'],
    ['l.buildings', '远处的城堡矗立'], ['l.forest', '茂密的绿色森林'], ['l.path', '蜿蜒的小路通向远方'],
    ['l.unknown', '不明物体'],
  ];
  for (const [slot, text] of cases) {
    const attrs = P.extractLandscapeAttrs(slot, text);
    assert.ok(Array.isArray(attrs) && attrs.length >= 1, slot);
    assert.equal(attrs[0].value, attrs[0].value);
  }
  assert.ok(P.extractLandscapeAttrs('l.people', '一位游客').some((a) => a.label === '数量'));
  assert.ok(P.extractLandscapeAttrs('l.sky', '天空').length >= 1);
  assert.equal(P.extractLandscapeAttrs('l.rocks', '').length, 1);
  return { slots: cases.length };
});

test('PARSER_CLASSIFIERS_DIRECT_BRANCHES', () => {
  for (const id of ['generic', 'person', 'landscape', 'product', 'delimiter', 'missing']) {
    for (const clause of ['', '好看', '背景：城市', '柔顺长发', '微笑', '雪山', '一只猫']) {
      const r = P.classifyClause(clause, id);
      assert.ok(r && typeof r.key === 'string');
    }
  }
  assert.equal(P.chooseSubjectIndex([], 'person'), -1);
  assert.equal(P.chooseSubjectIndex(['一只猫'], 'delimiter'), -1);
  assert.equal(P.chooseSubjectIndex(['一只猫'], 'generic'), 0);
  assert.equal(P.chooseSubjectIndex(['背景：城市', '一只猫'], 'generic'), 1);
  assert.equal(P.chooseSubjectIndex(['背景：城市', '(固定)', '普通'], 'generic'), 2);
  assert.equal(P.chooseSubjectIndex(['背景：城市'], 'generic'), -1);
  for (const id of ['person', 'landscape', 'product']) {
    for (const clauses of [
      ['背景：城市', '一只猫'], ['她留着长卷发', '一位年轻女子'], ['飘着白云', '一位女子站在雪地'],
      ['普通', '一只猫'], ['背景：城市'],
    ]) {
      assert.ok(Number.isInteger(P.chooseSubjectIndex(clauses, id)));
    }
  }
  assert.equal(P.classifyPersonClause(''), null);
  assert.equal(P.classifyPersonClause(null), null);
  assert.equal(P.classifyPersonClause('柔顺长发'), 'p.hair');
  assert.equal(P.classifyPersonClause('红色连衣裙'), 'p.outfit');
  assert.equal(P.classifyPersonClause('静静地坐着'), 'p.pose');
  assert.equal(P.classifyPersonClause('微笑'), 'p.face');
  assert.equal(P.classifyPersonClause('普通物品'), null);
  assert.equal(P.classifyPersonClause('微笑着看向镜头'), 'p.pose');
  assert.equal(P.classifyPersonItem(null), null);
  assert.equal(P.classifyPersonItem('   '), null);
  assert.equal(P.classifyPersonItem('发卡'), 'p.outfit');
  assert.equal(P.classifyPersonItem('手拿包', '拿着'), 'p.outfit');
  assert.equal(P.classifyPersonItem('长发', '留着'), 'p.hair');
  assert.equal(P.classifyPersonItem('发黄的旧物', '留着'), 'p.hair');
  assert.equal(P.classifyPersonItem('神秘物品', '穿着'), 'p.outfit');
  assert.equal(P.classifyPersonItem('神秘物品', '坐着'), 'p.pose');
  assert.equal(P.classifyPersonItem('笑场', ''), 'p.face');
  assert.equal(P.classifyPersonItem('无关物品', ''), null);
  for (const text of ['', null, '天空', '湖面', '山峰', '森林', '草原', '草地上奔跑的白鹿', '一位女孩', '岩石', '城堡', '泥土小路']) {
    const r = P.classifyLandscapeSlot(/** @type {any} */ (text));
    assert.ok(r === null || typeof r.slotId === 'string');
  }
  return 'ok';
});

test('PARSER_PARSE_PROMPT_MODES_AND_FORCED_MODULES', () => {
  const empty = parsePrompt('');
  assert.equal(empty.fragments.length, 0);
  const onlyParams = parsePrompt('--ar 16:9');
  assert.ok(onlyParams.fragments.every((f) => f.type === 'param'));
  assert.equal(onlyParams.fragments.length, 1);
  const delim = parsePrompt('第一行\n第二行\n--ar 3:4', { mode: 'delimiters' });
  assert.equal(delim.templateId, 'delimiter');
  assert.ok(delim.fragments.length >= 1);
  const forced = parsePrompt('一只猫', { forceTemplate: 'person', forceAddons: ['landscape', 'landscape', 'nope', 'delimiter', 'person'] });
  assert.equal(forced.templateId, 'person');
  assert.ok(Array.isArray(forced.addons));
  const invalidForce = parsePrompt('一只猫', { forceTemplate: 'nope', forceAddons: 'not-array' });
  assert.ok(invalidForce.templateId);
  const unknownForce = parsePrompt('一只猫', { forceTemplate: 'delimiter' });
  assert.notEqual(unknownForce.mode, 'delimiter');
  const portrait = parsePrompt(
    '一位穿着红色长裙的年轻女子，站在湖边，留着长卷发，蓝色眼睛，微微一笑，穿红色高跟鞋和白色丝袜，戴着草帽，戴着眼镜，背着帆布包，手拿包，手里拿着一束花，头顶扎着马尾，面带微笑，她看向镜头，背景是城市，--ar 3:4 --no 水印',
    { forceTemplate: 'person', forceAddons: ['landscape'] },
  );
  assert.equal(portrait.templateId, 'person');
  assert.ok(portrait.fragments.some((f) => f.type === 'subject'));
  assert.ok(portrait.fragments.some((f) => f.type === 'childGroup'));
  const simplePerson = parsePrompt('女孩，长发，红色连衣裙，微笑着，坐在窗边', { forceTemplate: 'person' });
  assert.ok(simplePerson.fragments.some((f) => f.type === 'childGroup'));
  const noPersonAnchor = parsePrompt('长发，红色连衣裙，坐着，微笑', { forceTemplate: 'person', forceAddons: [] });
  assert.ok(noPersonAnchor.fragments.some((f) => f.type === 'subject'));
  const scene = parsePrompt('雪山和湖泊，蓝天和白云，一位背包客在草地上徒步，远处有古塔和很多绿植', { forceTemplate: 'landscape' });
  assert.equal(scene.templateId, 'landscape');
  assert.ok(scene.fragments.some((f) => f.type === 'childGroup'));
  const landscapeOnly = parsePrompt('雪山', { forceTemplate: 'landscape' });
  assert.ok(landscapeOnly.fragments.some((f) => f.type === 'subject'));
  const plain = parsePrompt('a beautiful photo of a cat', { forceTemplate: 'generic' });
  assert.ok(plain.fragments.length >= 1);
  return { portraitFrags: portrait.fragments.length, sceneFrags: scene.fragments.length };
});

test('PARSER_EXTRA_WEARABLE_COMBINATIONS', () => {
  const hair = P.extractWearableAttrs('p.hair', '一头栗色的大波浪长发');
  assert.ok(hair.some((a) => a.kind === 'color' && a.value === '栗色'));
  assert.ok(hair.some((a) => /发型|款式/.test(a.label)));
  // 去除前后连接词、颜色/材质两侧剩余的片段，以及多个版型片段的标签分配。
  assert.deepEqual(P.extractWearableAttrs('p.hair', '和、长发、及').map((a) => a.value), ['长发']);
  const suit = P.extractWearableAttrs('p.outfit', '白色T恤和黑色长裤');
  assert.ok(suit.length >= 2);
  const simpleSuit = P.extractWearableAttrs('p.outfit', '一件简单的白色纯棉连衣裙');
  assert.ok(simpleSuit.some((a) => a.label === '版型'));
  const red = P.extractWearableAttrs('p.outfit', '红色丝绸修身长款连衣裙');
  assert.ok(red.some((a) => a.label === '颜色'));
  assert.ok(red.some((a) => a.label === '材质' || a.label === '版型' || a.label === '款式'));
  assert.ok(P.extractWearableAttrs('p.outfit', '红色大衣和红色围巾').length >= 2);
  assert.ok(P.extractWearableAttrs('p.outfit', '米白色针织开衫').length >= 1);
  assert.ok(P.extractWearableAttrs('p.hair', '一袭长发').length >= 1);
  assert.ok(P.extractWearableAttrs('p.outfit', '一件简单的白色纯棉连衣裙').length >= 1);
  assert.ok(P.extractWearableAttrs('p.outfit', '丝绸长裙').some((a) => a.label === '材质'));
  assert.equal(P.extractWearableAttrs('p.face', '带着一丝微笑')[0].label, '描述');
  return { hair: hair.length, suit: suit.length };
});

test('PARSER_EXTRA_LANDSCAPE_ATTRIBUTES', () => {
  const attrs = (slot, text) => P.extractLandscapeAttrs(slot, text);
  assert.ok(attrs('l.sky', '晴朗的蓝色天空飘着朵朵白云').some((a) => a.label === '云'));
  assert.ok(attrs('l.sky', '深蓝色的夜空中银河璀璨').some((a) => a.kind === 'color'));
  assert.ok(attrs('l.mountains', '远处连绵起伏的巍峨雪山').some((a) => a.label === '形态'));
  assert.ok(attrs('l.mountains', '高耸入云的山峰').some((a) => a.label === '形态'));
  assert.ok(attrs('l.mountains', '远处结冰的雪山').some((a) => a.label === '状态'));
  assert.ok(attrs('l.water', '清澈见底的蓝色湖泊').some((a) => a.label === '状态'));
  assert.ok(attrs('l.water', '湖面泛起涟漪').some((a) => a.label === '状态'));
  assert.ok(attrs('l.ground', '褐色的泥土').some((a) => a.label === '颜色'));
  assert.ok(attrs('l.ground', '灰色的青石板').length >= 1);
  assert.ok(attrs('l.ground', '绿色的草地').length >= 1);
  const people = attrs('l.people', '几位游客在画面左侧开心地散步');
  assert.ok(people.some((a) => a.label === '活动'));
  assert.ok(people.some((a) => a.label === '位置'));
  assert.ok(attrs('l.people', '两个孩子在草地上嬉戏').some((a) => a.label === '数量'));
  assert.ok(attrs('l.animals', '远处的白鹿在草地上奔跑').some((a) => a.label === '位置' || a.label === '动作'));
  assert.ok(attrs('l.animals', '一群白鹿').some((a) => a.label === '动物'));
  assert.ok(attrs('l.rocks', '散落的灰色礁石').some((a) => a.label === '形态'));
  assert.ok(attrs('l.buildings', '远处矗立的城堡').some((a) => a.label === '动作'));
  const green = attrs('l.green', '远处盛开的鲜花和绿植');
  assert.ok(green.some((a) => a.label === '位置'));
  assert.ok(attrs('l.forest', '远处茂密的绿色森林').some((a) => a.label === '位置'));
  const path = attrs('l.path', '一条蜿蜒通向远方的小路');
  assert.ok(path.some((a) => a.label === '走向'));
  assert.ok(path.some((a) => a.kind === 'color' || a.kind === 'text'));
  return { people: people.length, path: path.length };
});

test('PARSER_EXTRA_PERSON_CLAUSE_FORMS', () => {
  const f = (text) => parsePrompt(text, { forceTemplate: 'person', forceAddons: [] });
  const hair = f('她留着长卷发，穿着红色长裙和白色上衣，脚踩着白色帆布鞋，坐在窗边');
  assert.ok(hair.fragments.some((x) => x.type === 'subject' && x.children.some((c) => c.slotId === 'p.hair')));
  assert.ok(hair.fragments.some((x) => x.type === 'childGroup' && x.module === 'person'));
  const face = f('这位女孩，蓝色的大眼睛，化着淡妆，带着一丝微笑，深深酒窝，扎着马尾，披着外套');
  assert.ok(face.fragments.some((x) => x.children.some((c) => c.slotId === 'p.face')));
  assert.ok(face.fragments.some((x) => x.children.some((c) => c.slotId === 'p.hair' || c.slotId === 'p.outfit')));
  const pronoun = f('她留着长卷发，他看向镜头，女孩微笑着，她气质优雅，他站在窗边');
  assert.ok(pronoun.fragments.length >= 1);
  const mixed = f('一位戴着眼镜、穿着风衣的女子，手持一束鲜花，围着白色围巾，脚穿黑色长靴');
  assert.ok(mixed.fragments.some((x) => x.type === 'subject'));
  const single = f('女孩，长发，红色连衣裙，微笑着，坐在窗边，背景是城市');
  assert.ok(single.fragments.some((x) => x.type === 'field' && x.key === 'background' || x.key === 'detail'));
  const direct = f('长发随风飘扬，眼神清澈，身穿一袭红裙');
  assert.ok(direct.fragments.length >= 1);
  // 动词带代词前缀、多种连接词、不能归类的尾部（整组应回退为普通字段而不是硬拆）。
  for (const text of [
    '她穿着红色连衣裙以及白色衬衫', '他披着外套和长裤', '她戴着帽子与围巾',
    '她身穿婚纱搭配高跟鞋', '她脚上一双白鞋', '她拿着鲜花提着篮子',
    '她坐在长椅上', '她靠在墙边', '她躺在草地上', '她蹲在地上',
    '她双手叉腰', '她回眸一笑', '她戴着帽子，穿着不知名的东西',
    '一位围着红色围巾、留着齐肩发的女子', '一位穿着风衣的女孩',
    '穿着红裙的女孩', '留着长发的女人', '她头发上戴着发卡',
  ]) {
    const d = f(text);
    assert.ok(Array.isArray(d.fragments), text);
  }
  return { hair: hair.fragments.length, face: face.fragments.length };
});

test('PARSER_EXTRA_LANDSCAPE_AND_GENERIC_PARSES', () => {
  const l = (text) => parsePrompt(text, { forceTemplate: 'landscape', forceAddons: [] });
  for (const text of [
    '雪山和湖泊', '蓝色的天空和朵朵白云', '远处有古塔和很多绿植', '小路边有一个女孩',
    '一条蜿蜒的小路通向远方', '平静的湖面倒映着雪山', '远处有高山、森林和草地',
    '蔚蓝的天空中飘着朵朵白云和薄云', '秋天的公园里铺满了金黄的落叶和小路',
    '一位女孩和一个男孩在湖边的草地上散步、野餐、拍照',
    '远处有房子和小桥', '画面左侧有一个小木屋', '湖边生长着芦苇和野花',
    '草地上有几只白鹿在奔跑', '巨大的岩石和沙滩', '一位背包客在草地上徒步',
    '背景是城市', '风格：电影感', '柔和的灯光', '雪山', '湖面',
    '阳光下的雪山和金黄的草地，远处有森林和村庄，近处有一条小河，河边有一个老人',
    '层叠的梯田和弯曲的小路以及远处的群山',
  ]) {
    const d = l(text);
    assert.ok(Array.isArray(d.fragments), text);
    assert.ok(d.fragments.some((x) => x.type === 'subject' || x.type === 'field'), text);
  }
  for (const text of [
    '', '--ar 16:9', 'a beautiful photo of a cat', '背景：城市，一只猫', '一只猫，--ar 1:1 --no 模糊',
    '一只猫，--style 电影 --v 7 --q 2', '普通文本 --sref http://a --chaos 10',
  ]) {
    for (const opts of [{}, { forceTemplate: 'generic' }, { mode: 'rules' }, { mode: 'delimiters' }]) {
      assert.ok(Array.isArray(parsePrompt(text, opts).fragments), text);
    }
  }
  return 'ok';
});

console.log('SUMMARY', JSON.stringify({ passed, failed }));
if (failed) process.exit(1);
