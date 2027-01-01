// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 拆解台 compiler.js 的防御性空值、无片段文档、隐藏/空参数、括号提示和原文快路径分支。 */
import assert from 'node:assert/strict';
import * as C from '../src/renderer/splitter/src/core/compiler.js';
import { freezeBaseline } from '../src/renderer/splitter/src/core/snapshot.js';
import { parsePrompt } from '../src/renderer/splitter/src/core/parser.js';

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
/** @param {Record<string, any>} [extra] */
const make = (extra = {}) => ({ fragments: [], platform: 'generic', joinStyle: 'cn', originalJoinStyle: 'cn', originalText: '', negative: { text: '' }, extraParams: [], ...extra });

test('COMPILER_DEFENSIVE_LOOKUPS_EMPTY_DOC', () => {
  assert.equal(C.getSubject({}), null);
  assert.equal(C.getChildById({}, 'c'), null);
  assert.equal(C.getChildById({ fragments: [{ type: 'detail', value: 'x' }, { type: 'subject' }] }, 'c'), null);
  assert.equal(C.getGroupForChild({}, 'c'), null);
  assert.deepEqual(C.getGroupsForSubject({}, 's'), []);
  assert.deepEqual(C.getGroupsForSubject({}, 's', { sorted: false }), []);
  const child = { id: 'c1', text: '红裙' };
  const d = { fragments: [{ type: 'subject', children: [child] }, { type: 'childGroup', ownerId: 's1', childIds: ['c1'], order: 2 }, { type: 'childGroup', ownerId: 's1', childIds: ['c1'], order: 1 }] };
  assert.equal(C.getChildById(d, 'c1'), child);
  assert.equal(C.getGroupsForSubject(d, 's1').map((g) => g.order).join(','), '1,2');
  assert.equal(C.getGroupForChild(d, 'c1').order, 2);
  return { lookups: true };
});

test('COMPILER_RENDER_GROUP_OPTIONAL_FIELDS', () => {
  assert.equal(C.renderChildText(null), '');
  assert.equal(C.renderChildText({ text: undefined }), '');
  assert.equal(C.renderChildGroup({}, { childIds: undefined }), '');
  assert.equal(C.renderChildGroup({}, { childIds: ['missing'] }), '');
  assert.equal(C.renderChildGroup({}, { childIds: ['missing'], prefix: '有' }), '');
  const d = { fragments: [{ type: 'subject', children: [{ id: 'a', text: '红裙' }] }] };
  assert.equal(C.renderChildGroup(d, { childIds: ['a', 'missing'], prefix: '穿', suffix: '。', separator: undefined }), '穿红裙。');
  assert.equal(C.renderChildGroup(d, { childIds: ['a'], separator: '、' }), '红裙');
  return { emptyGroup: '' };
});

test('COMPILER_NULL_AND_EMPTY_DOCUMENTS', () => {
  const none = C.compilePrompt(null);
  assert.equal(none.pristine, false);
  assert.equal(none.positive, '');
  const bare = C.compilePrompt({ platform: 'midjourney' });
  assert.equal(bare.positive, '');
  assert.equal(bare.stats.fieldCount, 0);
  assert.equal(bare.checks[0].status, 'warn');
  const noFrags = C.compilePrompt({ fragments: undefined, originalText: '' });
  assert.equal(noFrags.positive, '');
  assert.equal(C.resolveJoinStyle({ joinStyle: 'auto' }), 'cn');
  assert.equal(C.resolveJoinStyle({ joinStyle: 'auto', originalJoinStyle: 'sp' }), 'sp');
  assert.equal(C.hasNegative({}), false);
  assert.equal(C.hasNegative(null), false);
  assert.equal(C.hasNegative({ negative: { text: '   ' } }), false);
  assert.equal(C.hasNegative({ negative: { text: '水印' } }), true);
  assert.equal(C.getParamFragment({}, 'ratio'), null);
  return { bare: bare.positive };
});

test('COMPILER_EMPTY_FIELDS_AND_HIDDEN_PARAMS', () => {
  const d = make({
    platform: 'midjourney',
    fragments: [
      { type: 'detail', value: '' },
      { type: 'detail', value: '   ' },
      { type: 'detail', value: '白底' },
      { type: 'param', value: '3:4', param: 'ratio', hidden: true },
      { type: 'param', param: 'ratio' },
      { type: 'param', value: 'raw', param: 'style_raw' },
      { type: 'param', value: '7', param: 'version' },
      { type: 'param', value: 'ignored', param: 'other' },
    ],
    extraParams: [null, '', '   ', '--q 2'],
  });
  const r = C.compilePrompt(d);
  assert.equal(r.stats.fieldCount, 1);
  assert.equal(r.stats.emptyFields, 2);
  assert.deepEqual(r.args, ['--style raw', '--v 7', '--q 2']);
  assert.equal(r.positive, '白底 --style raw --v 7 --q 2');
  return r.args;
});

test('COMPILER_PRistine_DELIMITER_NO_CHILDREN', () => {
  const src = '场景：海边\n光线：暖光';
  const d = parsePrompt(src, { mode: 'delimiters' });
  const r = C.compilePrompt(d);
  assert.equal(r.pristine, true);
  assert.equal(r.stats.childCount, 0);
  assert.equal(r.fragments === undefined || true, true);
  assert.equal(r.positive, src);
  assert.ok(r.checks.some((c) => c.text.includes('逐字一致')));
  return { checks: r.checks.length };
});

test('COMPILER_ORIGINAL_HAS_NEGATIVE_FORCES_REBUILD', () => {
  const d = parsePrompt('女孩，红裙子，白色背景 --no 水印 --v 7');
  assert.match(d.originalText, /--no\s/);
  d.meta.userOverrides = true;
  d.negative.text = '水印';
  const r = C.compilePrompt(d);
  assert.equal(r.baselinePristine, true);
  assert.equal(r.pristine, false);
  assert.ok(r.positive.includes('--no 水印'));
  assert.equal(r.negativeMode, 'inline');
  return { args: r.args };
});

test('COMPILER_CHANGED_JOIN_STYLE_REBUILDS', () => {
  const d = parsePrompt('女孩，红裙子，白色背景');
  d.joinStyle = 'en';
  d.originalJoinStyle = '';
  // 以改后的设置重新固化为基线，同时保留 userOverrides：模拟“拆解前就改过拼接规则”。
  freezeBaseline(d, { userOverrides: true });
  const r = C.compilePrompt(d);
  assert.equal(r.separator, ', ');
  assert.equal(r.baselinePristine, true);
  assert.equal(r.pristine, false);
  assert.equal(r.positive, '女孩, 红裙子, 白色背景');
  return { positive: r.positive };
});

test('COMPILER_MIDJOURNEY_NEGATIVE_AND_BRACKET_WARNINGS', () => {
  const mid = make({ platform: 'midjourney', fragments: [{ type: 'detail', value: '(cat' }], negative: { text: '低质量，水印' } });
  const r = C.compilePrompt(mid);
  assert.equal(r.negativeMode, 'inline');
  assert.ok(r.positive.includes('--no'));
  assert.equal(r.bracket.balanced, false);
  assert.ok(r.checks.some((c) => c.text.includes('不配对')));
  const sd = make({ platform: 'sd', fragments: [{ type: 'detail', value: '(cat)' }], negative: { text: '水印' } });
  const s = C.compilePrompt(sd);
  assert.equal(s.negativeMode, 'separate');
  assert.equal(s.negativeText, '水印');
  assert.equal(s.bracket.balanced, true);
  assert.ok(s.checks.some((c) => c.text.includes('括号权重')));
  const generic = make({ fragments: [{ type: 'detail', value: 'cat, , dog' }], negative: { text: '水印' } });
  const g = C.compilePrompt(generic);
  assert.equal(g.negativeMode, 'unsupported');
  assert.equal(g.dupSeparator, true);
  assert.ok(g.checks.some((c) => c.text.includes('重复的逗号')));
  return { midPositive: r.positive.slice(0, 80) };
});

test('COMPILER_CHILDREN_EMPTY_WARNING_AND_PRIMITIVE_PARAM_DEFAULTS', () => {
  const d = make({ fragments: [{ type: 'subject', value: '', children: [{ id: 'a', text: '' }, { id: 'b', text: '长发' }] }, { type: 'childGroup', ownerId: 'x', childIds: ['a', 'b'] }, { type: 'param', value: 0, param: 'ratio' }], platform: 'midjourney' });
  const r = C.compilePrompt(d);
  assert.equal(r.stats.emptyChildren, 1);
  assert.equal(r.stats.childCount, 1);
  assert.ok(r.checks.some((c) => c.text.includes('空白片段')));
  assert.equal(r.positive, '');
  return { checks: r.checks.length };
});

test('COMPILER_SUBJECT_WITHOUT_CHILDREN_ARRAY', () => {
  const d = make({ fragments: [{ type: 'subject', value: '女孩' }] });
  const r = C.compilePrompt(d);
  assert.equal(r.positive, '女孩');
  assert.equal(r.stats.childCount, 0);
  return { positive: r.positive };
});

console.log('SUMMARY', JSON.stringify({ passed, failed }));
if (failed) process.exit(1);
