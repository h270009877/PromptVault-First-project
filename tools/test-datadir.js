/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.3.9 数据目录定位（src/datadir.js）纯 Node 单测，不需要 Electron
   运行：node tools/test-datadir.js */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const dd = require('../src/datadir');

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
}
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-datadir-test-'));
let seq = 0;
const mk = (name) => { const d = path.join(ROOT, String(++seq) + '-' + name); fs.mkdirSync(d, { recursive: true }); return d; };
const W = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };

function seedLegacy(legacy) {
  W(path.join(legacy, 'data.json'), JSON.stringify({ format: 'pv-index', version: 5, lines: [{ id: 'l_1' }] }));
  W(path.join(legacy, 'library', 'packs', 'l_1', 'pack.json'), '{"id":"l_1"}');
  W(path.join(legacy, 'assets', 'images', 'a1', 'a_1.png'), 'PNGDATA');
  W(path.join(legacy, 'files', 'f_1', 'a.txt'), 'hello');
  W(path.join(legacy, 'exports', 'e.json'), '{}');
  W(path.join(legacy, 'sync-config.json'), '{"upload":false}');
  W(path.join(legacy, 'ball-pos.json'), '{"x":1,"y":2}');
  // 不该被迁移的 Electron 运行缓存 / 锁文件
  W(path.join(legacy, 'Cache', 'data_0'), 'cache');
  W(path.join(legacy, 'Session Storage', 'leveldb', 'y.ldb'), 'ss');
  W(path.join(legacy, 'lockfile'), 'lock');
  W(path.join(legacy, 'data.json.v4-backup-1'), 'old');
  // 可选迁移：拆解台草稿（Local Storage）
  W(path.join(legacy, 'Local Storage', 'leveldb', 'draft.ldb'), 'draft');
}

try {
  // ---------- 方案计算 ----------
  const base1 = mk('app-portable');
  const legacy1 = mk('legacy1');
  let plan = dd.planDataDir({
    isPackaged: true, portableDir: base1, exeDir: 'Z:\\wrong', projectDir: 'Z:\\wrong',
    legacyUserData: legacy1,
  });
  ok(plan && plan.base === path.resolve(base1) && plan.target === path.join(path.resolve(base1), 'PromptVault-data') && plan.legacy === path.resolve(legacy1),
    '打包版：优先取 PORTABLE_EXECUTABLE_DIR 作为软件目录', plan);

  const exeDir = mk('app-unpacked');
  plan = dd.planDataDir({ isPackaged: true, portableDir: '', exeDir, projectDir: 'Z:\\wrong', legacyUserData: legacy1 });
  ok(plan && plan.base === path.resolve(exeDir) && plan.target === path.join(path.resolve(exeDir), 'PromptVault-data'),
    '打包版：没有便携启动器变量时取 EXE 所在目录', plan);

  const projDir = mk('project');
  plan = dd.planDataDir({ isPackaged: false, exeDir: 'Z:\\wrong', projectDir: projDir, legacyUserData: legacy1 });
  ok(plan && plan.base === path.resolve(projDir) && plan.target === path.join(path.resolve(projDir), 'PromptVault-data'),
    '开发模式：数据放进项目根目录', plan);

  plan = dd.planDataDir({ isPackaged: false, projectDir: projDir, legacyUserData: legacy1, selfTest: true });
  ok(plan === null, '自检脚本（selfTest）：不接管', plan);

  const sameBase = mk('same-base');
  const sameLegacy = path.join(sameBase, 'PromptVault-data');
  fs.mkdirSync(sameLegacy, { recursive: true });
  plan = dd.planDataDir({
    isPackaged: true, exeDir: sameBase, legacyUserData: sameLegacy,
  });
  ok(plan === null, '数据目录恰好等于系统默认目录时：不重复接管', plan);

  // ---------- 全新目录：不迁移、只建目录 ----------
  const b2 = mk('fresh');
  const pr2 = dd.prepareDataDir({ base: b2, target: path.join(b2, 'PromptVault-data'), legacy: path.join(ROOT, 'no-such-legacy') });
  ok(pr2.ok && pr2.migrated === false && fs.existsSync(path.join(b2, 'PromptVault-data')) && !fs.existsSync(path.join(b2, 'PromptVault-data', 'data.json')),
    '全新目录：建好 PromptVault-data，没有旧库时不拷贝', pr2);

  // ---------- 旧库迁移 ----------
  const b3 = mk('migrate-app');
  const lg3 = mk('migrate-legacy');
  seedLegacy(lg3);
  const legacyDbText = fs.readFileSync(path.join(lg3, 'data.json'), 'utf8');
  const pr3 = dd.prepareDataDir({ base: b3, target: path.join(b3, 'PromptVault-data'), legacy: lg3 });
  const t3 = path.join(b3, 'PromptVault-data');
  ok(pr3.ok && pr3.migrated === true, '旧库迁移：报告已迁移', pr3);
  ok(fs.existsSync(path.join(t3, 'data.json')) && fs.readFileSync(path.join(t3, 'data.json'), 'utf8') === legacyDbText, '旧库迁移：data.json 内容一致');
  ok(fs.existsSync(path.join(t3, 'library', 'packs', 'l_1', 'pack.json')), '旧库迁移：library 素材包已复制');
  ok(fs.existsSync(path.join(t3, 'assets', 'images', 'a1', 'a_1.png')), '旧库迁移：assets 图片已复制');
  ok(fs.existsSync(path.join(t3, 'files', 'f_1', 'a.txt')) && fs.existsSync(path.join(t3, 'exports', 'e.json')), '旧库迁移：补充文件 / 导出已复制');
  ok(fs.existsSync(path.join(t3, 'sync-config.json')) && fs.existsSync(path.join(t3, 'ball-pos.json')), '旧库迁移：同步配置 / 悬浮球位置已复制');
  ok(!fs.existsSync(path.join(t3, 'Cache')) && !fs.existsSync(path.join(t3, 'Session Storage')) && !fs.existsSync(path.join(t3, 'lockfile')) && !fs.existsSync(path.join(t3, 'data.json.v4-backup-1')),
    '旧库迁移：缓存 / 锁文件 / 旧备份不搬');
  ok(fs.existsSync(path.join(t3, 'Local Storage', 'leveldb', 'draft.ldb')), '旧库迁移：拆解台草稿（Local Storage）顺手带上');
  ok(fs.existsSync(lg3) && fs.readFileSync(path.join(lg3, 'data.json'), 'utf8') === legacyDbText, '旧库迁移：旧目录原样保留（只读复制，不改名）');
  ok(!fs.existsSync(path.join(lg3, '.pv-migrated')) && fs.readdirSync(ROOT).every((n) => !n.includes('已迁移备份')),
    '旧库迁移：不在旧目录写标记、不在外部生成备份目录', { backup: pr3.backup });
  ok(pr3.backup === '', '旧库迁移：不再返回备份目录', pr3.backup);
  ok(!fs.readdirSync(b3).some((n) => n.includes('.migrating-')), '旧库迁移：没有残留暂存目录', fs.readdirSync(b3));
  ok(!fs.readdirSync(t3).some((n) => n.startsWith('.write-test')), '旧库迁移：写入探测文件已清理', fs.readdirSync(t3));

  // ---------- 目标已有数据：不再迁移、不动旧目录 ----------
  const lg3b = mk('legacy-again');
  seedLegacy(lg3b);
  const pr3b = dd.prepareDataDir({ base: b3, target: t3, legacy: lg3b });
  ok(pr3b.ok && pr3b.migrated === false && fs.existsSync(lg3b) && fs.existsSync(path.join(lg3b, 'data.json')),
    '目标已有 data.json：不重复迁移、旧目录原样保留', pr3b);

  // ---------- 旧目录有 .pv-migrated 标记：不再复制 ----------
  const b4 = mk('marked-app');
  const lg4 = mk('marked-legacy');
  seedLegacy(lg4);
  W(path.join(lg4, '.pv-migrated'), 'migrated');
  const pr4 = dd.prepareDataDir({ base: b4, target: path.join(b4, 'PromptVault-data'), legacy: lg4 });
  ok(pr4.ok && pr4.migrated === false && pr4.note === 'legacy-marked' && !fs.existsSync(path.join(b4, 'PromptVault-data', 'data.json')) && fs.existsSync(lg4),
    '旧目录带 .pv-migrated 标记：跳过迁移', pr4);

  // ---------- 旧目录没有 data.json：不迁移 ----------
  const b5 = mk('empty-legacy-app');
  const lg5 = mk('empty-legacy');
  W(path.join(lg5, 'Cache', 'x'), 'c');
  const pr5 = dd.prepareDataDir({ base: b5, target: path.join(b5, 'PromptVault-data'), legacy: lg5 });
  ok(pr5.ok && pr5.migrated === false && fs.existsSync(lg5), '旧目录没有 data.json：不迁移', pr5);

  // ---------- 目标目录非空（没有 data.json）：不覆盖，放弃迁移 ----------
  const b6 = mk('dirty-app');
  const lg6 = mk('dirty-legacy');
  seedLegacy(lg6);
  const t6 = path.join(b6, 'PromptVault-data');
  W(path.join(t6, 'keep.txt'), 'keep');
  const pr6 = dd.prepareDataDir({ base: b6, target: t6, legacy: lg6 });
  ok(pr6.ok && pr6.migrated === false && fs.existsSync(path.join(t6, 'keep.txt')) && !fs.existsSync(path.join(t6, 'data.json')) && fs.existsSync(lg6),
    '目标目录非空：不覆盖用户已有内容，放弃迁移', pr6);
  ok(!fs.readdirSync(b6).some((n) => n.includes('.migrating-')), '放弃迁移后无暂存残留', fs.readdirSync(b6));

  // ---------- 软件目录不可写：明确失败，不偷偷改用 %APPDATA% ----------
  const blocker = path.join(ROOT, 'i-am-a-file');
  fs.writeFileSync(blocker, 'x');
  const badBase = path.join(blocker, 'sub');
  const pr7 = dd.prepareDataDir({ base: badBase, target: path.join(badBase, 'PromptVault-data'), legacy: path.join(ROOT, 'no-legacy') });
  ok(pr7.ok === false && typeof pr7.error === 'string' && pr7.error.length > 0, '软件目录不可写：返回 ok:false 并带原因', pr7);

  // ---------- 参数缺失 ----------
  ok(dd.prepareDataDir(null).ok === false, '没有方案时安全返回失败');
  ok(dd.DATA_DIR_NAME === 'PromptVault-data' && dd.MIGRATED_MARK === '.pv-migrated', '常量名保持稳定');
} catch (e) {
  fail++;
  console.log('FAIL EXCEPTION ' + (e && e.stack || e));
} finally {
  try { fs.rmSync(ROOT, { recursive: true, force: true, maxRetries: 3, retryDelay: 120 }); } catch (_) {}
}
console.log(`\nRESULT ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
