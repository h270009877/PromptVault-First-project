// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 出图模板、差异比对、数据目录这三个纯 CJS 模块的边界回归（不启动 Electron）。
   它们长期只在真实界面流程里被间接执行，空值、未知工具、损坏输入和迁移失败分支缺少可重复断言。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../src/templates.js');
const D = require('../src/diff.js');
const DD = require('../src/datadir.js');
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

test('TEMPLATES_VARS_PARAMS', () => {
  assert.equal(T.fillVars(null, null), '');
  assert.equal(T.fillVars('{{ a }}|{{b}}|{{c}}', { a: ' 杯子 ', b: '', c: null }), '杯子|{{b}}|{{c}}');
  assert.equal(T.fillVars('{{toString}}', { a: 1 }), '{{toString}}');
  const def = T.parseParams('', { seed: 0 });
  assert.deepEqual([def.ar, def.steps, def.cfg, def.sampler, def.seed, def.w, def.h], ['3:4', 28, 7, 'euler', 0, 768, 1024]);
  const full = T.parseParams('--ar 16:9 · 比例 4:3 · stylize 250 · steps: 12 · CFG 5.5 · guidance: 8.5 · seed: 42 · sampler DPM++ 2M Karras · 1024x768', { seed: 9 });
  assert.deepEqual([full.ar, full.stylize, full.steps, full.cfg, full.sampler, full.seed, full.w, full.h], ['4:3', 250, 12, 8.5, 'DPM++ 2M Karras', 42, 1024, 768]);
  const sizes = { '3:4': [768, 1024], '4:3': [1024, 768], '1:1': [1024, 1024], '9:16': [720, 1280], '16:9': [1280, 720], '2:3': [768, 1152], '3:2': [1152, 768], '5:7': [768, 1024] };
  for (const [ar, wh] of Object.entries(sizes)) {
    const p = T.parseParams(`比例 ${ar}`);
    assert.deepEqual([p.w, p.h], wh, ar);
  }
  assert.equal(T.parseParams('sampler UniPC', {}).sampler, 'UniPC');
  assert.equal(T.paramLine({ ar: '1:1', stylize: 0, steps: 0, cfg: 0, seed: null }), '比例 1:1');
  assert.equal(T.paramLine({ ar: '1:1', stylize: 50, steps: 20, cfg: 6, seed: 0 }), '比例 1:1 · stylize 50 · steps 20 · CFG 6 · seed 0');
  return { defaultSeed: def.seed, arCases: Object.keys(sizes).length };
});

test('TEMPLATES_ALL_TOOLS_AND_QUEUES', () => {
  const line = { title: '水壶 / 新款', vars: { 产品: ' 保温壶 ', 角落: '' } };
  const round = { n: 2, pos: '{{产品}}在桌面', neg: '水印，文字', paramsText: '比例 1:1 steps 30 CFG 6 seed 0 · stylize 100 · sampler Euler a', seed: 9 };
  const byTool = {};
  for (const tool of T.ORDER) {
    const text = T.buildPackage(tool, round, line);
    assert.equal(typeof text, 'string');
    assert.match(text, /保温壶/);
    assert.ok(!text.includes('{{产品}}'));
    byTool[tool] = text;
  }
  assert.match(byTool.doubao, /^请帮我生成/);
  assert.match(byTool.gpt, /^请生成/);
  assert.match(byTool.jimeng, /^正向提示词/);
  assert.match(byTool.liblib, /LIBLIB/);
  assert.match(byTool.sd, /^Prompt:/);
  assert.equal(byTool.mj, '保温壶在桌面 比例 1:1 steps 30 CFG 6 seed 0 · stylize 100 · sampler Euler a --no 水印, 文字');
  assert.match(byTool.comfyui, /^正向词/);
  assert.equal(T.buildPackage('unknown', { pos: '', neg: '', paramsText: '' }, null), '\n\n\n\n比例 3:4 · steps 28 · CFG 7');
  // MJ 已有 --no 或负向只有“无”时不得重复追加
  assert.equal(T.buildPackage('mj', { pos: 'P', neg: '水印', paramsText: '--v 7 --no 文字' }, null), 'P --v 7 --no 文字');
  assert.equal(T.buildPackage('mj', { pos: 'P', neg: '无', paramsText: '--v 7' }, null), 'P --v 7');
  assert.equal(T.buildPackage('mj', { pos: 'P', neg: '', paramsText: '' }, null), 'P');
  for (const tool of T.ORDER) {
    assert.ok(T.buildQueue(tool, round, line).length >= 1);
  }
  assert.equal(T.buildQueue('doubao', round, line)[0].text, T.buildPackage('doubao', round, line));
  assert.equal(T.buildQueue('jimeng', round, line).length, 3);
  assert.equal(T.buildQueue('sd', round, line)[1].text, '水印，文字');
  assert.equal(T.buildQueue('sd', round, line)[2].text.includes('Seed: 0'), true);
  assert.equal(T.buildQueue('comfyui', round, line).length, 3);
  assert.equal(T.buildQueue('weird', round, line)[0].label, '整包');
  assert.equal(T.buildQueue('jimeng', { pos: '', neg: '', paramsText: '', seed: null }, null)[1].text, '无');
  return { tools: T.ORDER.length };
});

test('TEMPLATES_COMFY_WORKFLOW', () => {
  const base = T.buildComfyWorkflow({ n: 0, pos: 'P', neg: '', paramsText: 'steps 0 CFG 0 seed 0 sampler foo' }, { title: '水壶 / 新款' });
  assert.equal(base.nodes.length, 7);
  assert.equal(base.nodes.find((n) => n.id === 5).widgets_values[0], 768);
  assert.equal(base.nodes.find((n) => n.id === 9).widgets_values[0], 'pv_水壶_新款_R1');
  const ks = base.nodes.find((n) => n.id === 3).widgets_values;
  assert.equal(ks[0], 0); // seed 0 合法
  assert.equal(ks[2], 20); // steps 0 回落默认
  assert.equal(ks[3], 7); // cfg 0 回落默认
  assert.equal(ks[4], 'euler'); // 不在白名单回退
  assert.equal(base.nodes.find((n) => n.id === 7).widgets_values[0], 'text, watermark');
  const valid = T.buildComfyWorkflow({ pos: 'P', neg: 'bad', paramsText: 'seed 42 sampler dpmpp_2m', seed: 1 }, { title: '' });
  const validKs = valid.nodes.find((n) => n.id === 3).widgets_values;
  assert.deepEqual([validKs[0], validKs[4], valid.nodes.find((n) => n.id === 9).widgets_values[0]], [42, 'dpmpp_2m', 'pv_pv_R1']);
  const nan = T.buildComfyWorkflow({ pos: 'P', neg: 'bad', paramsText: 'seed abc', seed: '' }, null);
  assert.equal(nan.nodes.find((n) => n.id === 3).widgets_values[0], 1);
  return { nodes: base.nodes.length };
});

test('DIFF_CLASSIFY_SPLIT_PARAMS', () => {
  assert.equal(D.classify('不锈钢拉丝', 'pos'), '材质');
  assert.equal(D.classify('柔光棚拍', 'pos'), '光线');
  assert.equal(D.classify('高级灰配色', 'pos'), '色彩');
  assert.equal(D.classify('俯拍构图', 'pos'), '构图');
  assert.equal(D.classify('厨房台面背景', 'pos'), '背景');
  assert.equal(D.classify('极简风格', 'pos'), '风格');
  assert.equal(D.classify('水壶产品', 'pos'), '主体');
  assert.equal(D.classify('水印', 'pos'), '规避项');
  assert.equal(D.classify('随便', 'pos'), '其他');
  assert.equal(D.classify('不锈钢', 'neg'), '规避项');
  assert.equal(D.classify(null, 'pos'), '其他');
  assert.deepEqual(D.splitSegments(null), []);
  assert.deepEqual(D.splitSegments(' a，b、c；d。e!f?g\nh '), ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
  assert.deepEqual(D.splitSegments('短的句子和词语'), ['短的句子和词语']);
  const long = '一只放在厨房台面上的不锈钢水壶和一只白色陶瓷杯以及一块木质砧板还有一束清新自然的鲜花';
  const parts = D.splitSegments(long);
  assert.ok(parts.length > 1);
  assert.equal(parts.join(''), long);
  assert.deepEqual(D.splitParams('steps 20 · CFG 7 --seed 1'), ['steps 20', 'CFG 7', 'seed 1']);
  assert.deepEqual(D.splitParams(null), []);
  return { longParts: parts.length };
});

test('DIFF_TOKEN_OPS_AND_FIELD_ITEMS', () => {
  assert.deepEqual(D.tokenOps(['a', 'b'], ['a', 'b']).map((o) => o.t), ['eq', 'eq']);
  assert.deepEqual(D.tokenOps(['a', 'b'], ['a', 'c']).map((o) => o.t), ['eq', 'rep']);
  assert.deepEqual(D.tokenOps(['a', 'b'], ['a']).map((o) => o.t), ['eq', 'del']);
  assert.deepEqual(D.tokenOps(['a'], ['a', 'b']).map((o) => o.t), ['eq', 'add']);
  assert.deepEqual(D.tokenOps(['a', 'b'], ['c', 'd']).map((o) => o.t), ['rep', 'rep']);
  assert.deepEqual(D.tokenOps(['a', 'b', 'c'], []).map((o) => o.t), ['del', 'del', 'del']);
  assert.deepEqual(D.tokenOps([], ['a', 'b']).map((o) => o.t), ['add', 'add']);
  const fd = D.fieldDiff('柔光，水印，金属', '暖光，清晰，拉丝，新背景', 'pos');
  assert.ok(fd.items.some((it) => it.kind === 'rep' && it.dir === '光线'));
  assert.ok(fd.items.some((it) => it.kind === 'rep' && it.dir === '规避项'));
  assert.ok(fd.items.some((it) => it.kind === 'add' && it.dir === '背景'));
  // 新增片段分类为“其他”、以及删除片段（分类旧文本）两条路径
  assert.equal(D.fieldDiff('柔光', '暖光，随便', 'pos').items.find((it) => it.kind === 'add').dir, '其他');
  assert.equal(D.fieldDiff('柔光，多余片段', '暖光', 'pos').items.find((it) => it.kind === 'del').dir, '规避项');
  assert.equal(D.fieldDiff('好的', '好的', 'pos').items.length, 0);
  assert.equal(D.fieldDiff(null, null, 'pos').items.length, 0);
  // 超长输入走 O(n) 整段替换保底，避免 LCS 平方表卡死；内容相同与不同各一条路径
  const manyA = Array.from({ length: 601 }, (_, i) => `旧${i}号`).join('，');
  const manyB = Array.from({ length: 601 }, (_, i) => `新${i}号`).join('，');
  const hugeDiff = D.fieldDiff(manyA, manyB, 'pos');
  assert.equal(hugeDiff.items.length, 1);
  assert.equal(hugeDiff.items[0].oldText, manyA);
  assert.equal(hugeDiff.items[0].newText, manyB);
  const hugeSame = D.fieldDiff(manyA, manyA, 'pos');
  assert.equal(hugeSame.items.length, 0);
  assert.equal(hugeSame.ops.length, 0);
  return { replacementItems: fd.items.length };
});

test('DIFF_PARAM_AND_COMPUTE', () => {
  const pd = D.paramDiff('steps 20 · CFG 7 · seed 1', 'steps 30 · CFG 7 · seed 1 · ar 16:9');
  assert.deepEqual(pd.items.map((it) => [it.kind, it.field, it.dir]), [['rep', 'params', '参数'], ['add', 'params', '参数']]);
  const removedParam = D.paramDiff('steps 20 · CFG 7 · seed 1', 'steps 30 · CFG 7');
  assert.deepEqual(removedParam.items.map((it) => it.kind), ['rep', 'del']);
  assert.equal(D.paramDiff('', '').items.length, 0);
  const same = D.computeDiff({ pos: '柔光', neg: '水印', paramsText: 'steps 20' }, { pos: '柔光', neg: '水印', paramsText: 'steps 20' });
  assert.equal(same.summary, '与上一轮内容完全相同');
  assert.equal(same.items.length, 0);
  const changed = D.computeDiff({ pos: '柔光，水印，金属', neg: '水印', paramsText: 'steps 20 · CFG 7' }, { pos: '暖光，随便', neg: '文字，模糊', paramsText: 'steps 30 · CFG 7 · seed 2' });
  assert.ok(changed.add >= 1 && changed.rep >= 1 && changed.del >= 1);
  assert.match(changed.summary, /^改动 \d+ 处/);
  assert.ok(Object.keys(changed.byDir).length >= 2);
  assert.equal(changed.fields.pos.newSegs.length, 2);
  assert.equal(D.computeDiff(null, null).summary, '与上一轮内容完全相同');
  return { add: changed.add, del: changed.del, rep: changed.rep };
});

test('DATADIR_PLAN_AND_STAMP', () => {
  const fixed = DD.stamp(new Date(2026, 0, 2, 3, 4, 5));
  assert.equal(fixed, '20260102-030405');
  assert.match(DD.stamp(), /^\d{8}-\d{6}$/);
  assert.equal(DD.planDataDir({ selfTest: true, isPackaged: true, exeDir: 'C:/x' }), null);
  assert.equal(DD.planDataDir({}), null);
  const portable = DD.planDataDir({ isPackaged: true, portableDir: 'C:/portable', exeDir: 'C:/temp', projectDir: 'D:/dev' });
  assert.deepEqual([path.resolve(portable.base), path.basename(portable.target)], [path.resolve('C:/portable'), 'PromptVault-data']);
  const exe = DD.planDataDir({ isPackaged: true, exeDir: 'C:/app', legacyUserData: 'C:/legacy' });
  assert.equal(exe.base, path.resolve('C:/app'));
  assert.equal(exe.legacy, path.resolve('C:/legacy'));
  const dev = DD.planDataDir({ isPackaged: false, projectDir: 'D:/project' });
  assert.equal(dev.base, path.resolve('D:/project'));
  assert.equal(dev.legacy, '');
  const sameLegacy = DD.planDataDir({ isPackaged: false, projectDir: 'D:/project', legacyUserData: 'D:/project/PromptVault-data' });
  assert.equal(sameLegacy, null);
  return { fixed };
});

test('DATADIR_PREPARE_FAILURES_AND_MIGRATION', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-datadir-test-'));
  /** @param {string} name */
  const dir = (name) => {
    const d = path.join(tmp, name);
    fs.mkdirSync(d, { recursive: true });
    return d;
  };
  try {
    assert.deepEqual(DD.prepareDataDir(null), { ok: false, error: 'no-target' });
    const blockBase = path.join(tmp, 'base-is-file');
    fs.writeFileSync(blockBase, 'x');
    const badBase = DD.prepareDataDir({ base: blockBase, target: path.join(blockBase, 'PV'), legacy: '' });
    assert.equal(badBase.ok, false);
    assert.ok(badBase.error.length > 0);
    const base = dir('base');
    const targetIsFile = path.join(base, 'target-is-file');
    fs.writeFileSync(targetIsFile, 'x');
    const badTarget = DD.prepareDataDir({ base, target: targetIsFile, legacy: '' });
    assert.equal(badTarget.ok, false);
    assert.equal(badTarget.target, targetIsFile);
    // 全新目录：不迁移
    const fresh = path.join(base, 'fresh');
    assert.deepEqual(DD.prepareDataDir({ base, target: fresh, legacy: '' }), { ok: true, target: fresh, migrated: false });
    assert.ok(fs.existsSync(fresh));
    // 目标已有 data.json：即使旧目录有也不覆盖
    const existing = dir('existing');
    fs.writeFileSync(path.join(existing, 'data.json'), '{"new":1}');
    const legacy1 = dir('legacy1');
    fs.writeFileSync(path.join(legacy1, 'data.json'), '{"old":1}');
    assert.deepEqual(DD.prepareDataDir({ base: tmp, target: existing, legacy: legacy1 }), { ok: true, target: existing, migrated: false });
    assert.equal(fs.readFileSync(path.join(existing, 'data.json'), 'utf8'), '{"new":1}');
    // 旧目录无数据库：nothing to do
    const legacyEmpty = dir('legacy-empty');
    const t2 = path.join(tmp, 't2');
    assert.deepEqual(DD.prepareDataDir({ base: tmp, target: t2, legacy: legacyEmpty }), { ok: true, target: t2, migrated: false });
    // 旧目录带迁移完成标记：跳过
    const legacyMarked = dir('legacy-marked');
    fs.writeFileSync(path.join(legacyMarked, 'data.json'), '{"old":2}');
    fs.writeFileSync(path.join(legacyMarked, DD.MIGRATED_MARK), '');
    assert.deepEqual(DD.prepareDataDir({ base: tmp, target: path.join(tmp, 't3'), legacy: legacyMarked }), { ok: true, target: path.join(tmp, 't3'), migrated: false, note: 'legacy-marked' });
    // 旧版 v0.5.3+ 只读复制：data.json、library 与 Local Storage 草稿都迁入，旧目录保持原样
    const legacy = dir('legacy');
    fs.writeFileSync(path.join(legacy, 'data.json'), '{"lines":[1,2]}');
    fs.mkdirSync(path.join(legacy, 'library'));
    fs.writeFileSync(path.join(legacy, 'library', 'a.txt'), 'asset');
    fs.mkdirSync(path.join(legacy, 'Local Storage'));
    fs.writeFileSync(path.join(legacy, 'Local Storage', 'leveldb'), 'draft');
    const migratedTarget = path.join(tmp, 'migrated');
    const ok = DD.prepareDataDir({ base: tmp, target: migratedTarget, legacy });
    assert.deepEqual(ok, { ok: true, target: migratedTarget, migrated: true, backup: '' });
    assert.equal(fs.readFileSync(path.join(migratedTarget, 'data.json'), 'utf8'), '{"lines":[1,2]}');
    assert.equal(fs.readFileSync(path.join(migratedTarget, 'library', 'a.txt'), 'utf8'), 'asset');
    assert.equal(fs.readFileSync(path.join(migratedTarget, 'Local Storage', 'leveldb'), 'utf8'), 'draft');
    assert.ok(fs.existsSync(path.join(legacy, 'data.json')) && !fs.existsSync(path.join(legacy, DD.MIGRATED_MARK)));
    // 目标只有上次写入探测残留：可清理后迁移
    const leftoverTarget = dir('leftover');
    fs.writeFileSync(path.join(leftoverTarget, '.write-test-old'), 'x');
    const leftover = DD.prepareDataDir({ base: tmp, target: leftoverTarget, legacy });
    assert.equal(leftover.migrated, true);
    assert.ok(!fs.existsSync(path.join(leftoverTarget, '.write-test-old')));
    // 目标非空且没有 data.json：不能覆盖用户文件，migrate 失败但 prepare 仍 ok
    const busy = dir('busy');
    fs.writeFileSync(path.join(busy, 'keep.txt'), 'mine');
    const failedMigration = DD.prepareDataDir({ base: tmp, target: busy, legacy });
    assert.equal(failedMigration.ok, true);
    assert.equal(failedMigration.migrated, false);
    assert.equal(failedMigration.note, 'migrate-failed');
    assert.equal(fs.readFileSync(path.join(busy, 'keep.txt'), 'utf8'), 'mine');
    assert.ok(!fs.readdirSync(tmp).some((n) => n.startsWith('PromptVault-data.migrating')));
    return { migratedTarget: path.basename(migratedTarget) };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

console.log('SUMMARY', JSON.stringify({ passed, failed }));
if (failed) process.exit(1);
