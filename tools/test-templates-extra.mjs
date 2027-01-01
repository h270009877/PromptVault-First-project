// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 模板导出函数的空负向、缺省 seed、未知工具和 ComfyUI 兜底分支回归（纯 Node）。 */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const T = require('../src/templates.js');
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

test('TEMPLATE_FILL_VARS_DEFENSIVE', () => {
  assert.equal(T.fillVars(null, {}), '');
  assert.equal(T.fillVars(undefined, null), '');
  assert.equal(T.fillVars('{{ 风格 }} / {{missing}} / {{zero}} / {{nil}}', { 风格: '  暖光  ', zero: 0, nil: null }), '暖光 / {{missing}} / 0 / {{nil}}');
  assert.equal(T.fillVars('{{a}}', { a: '   ' }), '{{a}}');
  assert.equal(T.fillVars('{{constructor}} {{toString}}', {}), '{{constructor}} {{toString}}');
  return { fallback: true };
});

test('TEMPLATE_PARAMS_DEFAULTS_AND_ZERO_SEED', () => {
  const def = T.parseParams('', null);
  assert.equal(def.ar, '3:4');
  assert.equal(def.seed, null);
  assert.deepEqual([def.w, def.h], [768, 1024]);
  const withRound = T.parseParams('', { seed: 0 });
  assert.equal(withRound.seed, 0);
  const full = T.parseParams('比例：16:9 · stylize 500 · steps：30 · CFG scale 8.5 · sampler DPM++ 2M Karras · seed 0 · 1024×768', null);
  assert.deepEqual({ ar: full.ar, stylize: full.stylize, steps: full.steps, cfg: full.cfg, sampler: full.sampler, seed: full.seed, w: full.w, h: full.h }, { ar: '16:9', stylize: 500, steps: 30, cfg: 8.5, sampler: 'DPM++ 2M Karras', seed: 0, w: 1024, h: 768 });
  assert.equal(T.paramLine({ ar: '1:1', stylize: 0, steps: 0, cfg: 0, seed: null }), '比例 1:1');
  assert.equal(T.paramLine({ ar: '1:1', stylize: 10, steps: 20, cfg: 7, seed: 0 }), '比例 1:1 · stylize 10 · steps 20 · CFG 7 · seed 0');
  return { defaultAR: def.ar, seedZeroKept: true };
});

test('TEMPLATE_BUILD_PACKAGE_EMPTY_NEGATIVE_AND_UNKNOWN_TOOL', () => {
  const round = { pos: '一只白猫{{x}}', neg: '', paramsText: '', seed: undefined };
  const line = { vars: { x: '坐在窗边' } };
  const out = {};
  for (const tool of ['doubao', 'gpt', 'jimeng', 'liblib', 'sd', 'mj', 'comfyui', 'unknown-tool']) {
    out[tool] = T.buildPackage(tool, round, line);
    assert.equal(typeof out[tool], 'string');
  }
  for (const tool of ['doubao', 'gpt', 'jimeng', 'liblib', 'sd', 'comfyui']) {
    assert.ok(/无/.test(out[tool]), tool);
  }
  assert.ok(out.liblib.includes('Seed: -'));
  assert.ok(out.sd.includes('Prompt: 一只白猫坐在窗边'));
  assert.ok(out.liblib.includes('Negative prompt: 无'));
  assert.ok(out.mj.includes('一只白猫坐在窗边'));
  assert.ok(!out.mj.includes('--no'));
  assert.ok(out['unknown-tool'].startsWith('一只白猫坐在窗边\n\n\n'));
  return { tools: Object.keys(out) };
});

test('TEMPLATE_BUILD_QUEUE_EMPTY_NEGATIVE_AND_SEED_FALLBACKS', () => {
  const round = { pos: '一只白猫', neg: '', paramsText: '', seed: undefined };
  const line = { vars: {} };
  for (const tool of ['doubao', 'gpt', 'jimeng', 'liblib', 'sd', 'mj', 'comfyui', 'unknown-tool']) {
    const q = T.buildQueue(tool, round, line);
    assert.ok(Array.isArray(q) && q.length >= 1, tool);
    for (const item of q) assert.equal(typeof item.label, 'string');
  }
  const liblib = T.buildQueue('liblib', round, line);
  assert.ok(liblib.some((x) => x.text === '无'));
  assert.ok(liblib.some((x) => x.text.includes('Seed: -')));
  const sd = T.buildQueue('sd', round, line);
  assert.ok(sd.some((x) => x.text === '无'));
  assert.ok(sd.some((x) => x.text.includes('Seed: -')));
  const comfy = T.buildQueue('comfyui', round, line);
  assert.ok(comfy.some((x) => x.text === '无'));
  const jimeng = T.buildQueue('jimeng', round, line);
  assert.ok(jimeng.some((x) => x.text === '无'));
  const withSeed = T.buildQueue('sd', { ...round, seed: 0 }, line);
  assert.ok(withSeed.some((x) => x.text.includes('Seed: 0')));
  return { queueTools: 8 };
});

test('TEMPLATE_COMFY_WORKFLOW_DEFAULTS_ZERO_SEED_AND_TITLE', () => {
  const round = { pos: '一只猫', neg: '', paramsText: '', seed: undefined };
  const wf = T.buildComfyWorkflow(round, null);
  const text = JSON.stringify(wf);
  const sampler = wf.nodes.find((n) => n.type === 'KSampler');
  assert.equal(sampler.widgets_values[0], 1);
  assert.equal(wf.last_node_id, 9);
  assert.ok(text.includes('text, watermark'));
  assert.ok(text.includes('pv'));
  const zero = T.buildComfyWorkflow({ ...round, seed: 0, paramsText: 'seed 0' }, { title: 'a b/c', vars: {} });
  assert.equal(zero.nodes.find((n) => n.type === 'KSampler').widgets_values[0], 0);
  const negative = T.buildComfyWorkflow({ ...round, neg: '水印', paramsText: 'seed 42', seed: null }, { title: '标题', vars: {} });
  assert.equal(negative.nodes.find((n) => n.type === 'KSampler').widgets_values[0], 42);
  assert.ok(JSON.stringify(negative).includes('水印'));
  return { defaultSeedFallback: 1, zeroSeedKept: true };
});

console.log('SUMMARY', JSON.stringify({ passed, failed }));
if (failed) process.exit(1);
