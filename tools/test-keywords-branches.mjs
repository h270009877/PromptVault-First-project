// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* keywords.js 的边界/回退分支回归：清洗失败、强力规则停用词、多视觉符号组合、标题兜底。 */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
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

test('KW_STRUCTURE_REJECTS_EMPTY_LONG_AND_SYMBOL_WORDS', () => {
  const r = K.extract('主体：！！！，主体：一二三四五六七八九，主体：★★，主体：女孩', { level: 'strong' });
  assert.ok(r.structure.includes('主体'));
  assert.ok(r.byCat['主体'].includes('女孩'));
  assert.ok(!r.byCat['主体'].includes('一二三四五六七八九'));
  assert.ok(!r.byCat['主体'].includes('★★'));
  return { subject: r.byCat['主体'] };
});

test('KW_STRONG_REGEX_STOP_WORDS_ARE_IGNORED', () => {
  const style = K.extract('风格 微风 台风 屏风 国风', { level: 'strong' });
  const attr = K.extract('模式 款式 样式 公式 开放式', { level: 'strong' });
  const color = K.extract('颜色 配色 底色 出色 角色 雾霾蓝', { level: 'strong' });
  // 停用词不能靠 X风 / X式 / X色 的兜底规则误提炼；真正的风格词仍应保留。
  assert.ok(!style.byCat['风格'].includes('微风'));
  assert.ok(!style.byCat['风格'].includes('台风'));
  assert.ok(!attr.byCat['属性'].includes('模式'));
  assert.ok(!attr.byCat['属性'].includes('款式'));
  assert.ok(!color.byCat['颜色'].includes('颜色'));
  return { style: style.byCat['风格'], attr: attr.byCat['属性'] };
});

test('KW_SMARTFILL_MULTI_VISUAL_WITHOUT_PREV', () => {
  // 只有视觉符号：vIdx===0 且没有 next；两个以上视觉词走第二段相邻组合逻辑。
  const r = K.smartFill('鲜花 光斑');
  assert.equal(r.ok, true);
  assert.deepEqual(r.dims.visual, ['鲜花', '光斑']);
  assert.ok(r.tags.includes('鲜花') && r.tags.includes('光斑'));
  return r;
});

test('KW_SMARTFILL_SCENE_AND_MULTIPLE_VISUALS', () => {
  const r = K.smartFill('小家电，光斑，鲜花，电商主图');
  assert.equal(r.ok, true);
  assert.ok(r.tags.some((t) => t.includes('光斑')));
  assert.ok(r.tags.some((t) => t.includes('鲜花')));
  return { tags: r.tags, dims: r.dims };
});

test('KW_SMARTFILL_FALLBACK_AND_EMPTY', () => {
  assert.deepEqual(K.smartFill(''), { ok: false, reason: 'empty', dims: {}, tags: [] });
  const plain = K.smartFill('不锈钢电水壶');
  assert.equal(plain.ok, true);
  assert.ok(plain.tags.includes('不锈钢电水壶'));
  const none = K.smartFill('zzzz qqqq');
  assert.equal(none.ok, false);
  assert.equal(none.reason, 'no-keywords');
  return { plain: plain.tags };
});

test('KW_SMARTFILL_SYNONYM_LONGER_WINS', () => {
  // 同义/包含关系只保留更长或更靠前维度的那个，不能重复产出。
  const r = K.smartFill('小家电 厨房电器 光斑 鲜花');
  assert.equal(r.ok, true);
  assert.ok(r.dims.category.length <= 2);
  assert.ok(!r.tags.some((t, i) => r.tags.indexOf(t) !== i));
  return r.dims;
});

test('KW_TITLE_TINY_AND_SKIPPED_ONLY', () => {
  const empty = K.smartTitle('   ');
  assert.equal(empty.ok, false);
  assert.equal(empty.reason, 'empty');
  const noText = K.smartTitle('，，，！！！');
  assert.equal(noText.ok, false);
  // 全是背景/质量词，没有主体词时回退到第一段而不是崩溃或空标题。
  const fallback = K.smartTitle('白色背景，高清，4K');
  assert.equal(typeof fallback.title, 'string');
  assert.ok(fallback.title.length > 0);
  const tiny = K.smartTitle('不锈钢电水壶，暖光厨房', 4);
  assert.ok(Array.from(tiny.title).length <= 4 || Array.from(tiny.base).length <= 4);
  return { fallback: fallback.title, tiny };
});

test('KW_SMARTTITLE_SPACE_ONLY_PARTS_AND_NEAR_DESC', () => {
  // 没有标点时按空白拆段；描述与主体近似时应跳过，选下一个真正不同的修饰。
  const r = K.smartTitle('不锈钢电水壶 电水壶 暖光厨房');
  assert.equal(r.ok, true);
  assert.ok(!r.desc.includes('电水壶'));
  return r;
});

console.log('SUMMARY', JSON.stringify({ passed, failed }));
if (failed) process.exit(1);
