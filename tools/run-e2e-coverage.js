/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 夜间 / 手动触发的全量测试 + 覆盖率报告（v0.7.2 工程优化批）
 *
 * 用法：
 *   node tools/run-e2e-coverage.js                 → 默认跑 run-all.js 自动发现的全量套件（Electron E2E + 纯 Node 单测）
 *   node tools/run-e2e-coverage.js test-v072.js    → 只跑指定脚本（可多个）
 *   node tools/run-e2e-coverage.js --fail-on-coverage --min-lines 85 --min-branches 65
 *                                                  → 全量通过且总行/分支覆盖率低于阈值时以非零退出（CI 门禁）
 *
 * 原理：run-all.js 用 Electron 的可执行文件跑 tools/test-*.js；这里通过
 * NODE_OPTIONS=--require tools/coverage-preload.cjs 把 V8 Profiler 采集器注入
 * Electron 主进程。采集器在主进程退出前用 Inspector 取主进程覆盖率，并逐个
 * 向渲染窗口发 CDP Profiler.takePreciseCoverage，写入 coverage/.v8 临时目录；
 * 最后调用 c8 report 把 V8 原始数据转成文本 / HTML / lcov / json-summary 报告。
 *
 * 报告输出到 coverage/（已在 .gitignore 中忽略，CI 用 upload-artifact 保存）。
 * 需要用完整安装的 Electron（npm ci，不能跳过安装脚本）。
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'coverage');
const TMP = path.join(OUT, '.v8');
const PRELOAD = path.join(__dirname, 'coverage-preload.cjs');
const argv = process.argv.slice(2);
let failOnCoverage = false;
let minLines = 85;
let minBranches = 0;
const requested = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--fail-on-coverage') failOnCoverage = true;
  else if (a === '--min-lines') {
    const value = Number(argv[++i]);
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      console.error('--min-lines 需要 0 到 100 之间的数字');
      process.exit(2);
    }
    minLines = value;
  } else if (a === '--min-branches') {
    const value = Number(argv[++i]);
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      console.error('--min-branches 需要 0 到 100 之间的数字');
      process.exit(2);
    }
    minBranches = value;
  } else if (a === '--help' || a === '-h') {
    console.log('用法: node tools/run-e2e-coverage.js [--fail-on-coverage] [--min-lines 85] [--min-branches 65] [测试脚本名 ...]');
    process.exit(0);
  } else if (a.startsWith('-')) {
    console.error('未知参数：' + a);
    process.exit(2);
  } else requested.push(a);
}
// 不传脚本名 = 和 node tools/run-all.js 一样自动发现全部 test-*.js / *.mjs（覆盖率不再只量 3 个子集）。
const subset = requested;
for (const f of subset) {
  if (!fs.existsSync(path.join(__dirname, f))) {
    console.error('找不到测试脚本：tools/' + f);
    process.exit(2);
  }
}
if (!fs.existsSync(path.join(ROOT, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron'))) {
  console.error('找不到 Electron 可执行文件，请先执行完整 npm ci（不要加 --ignore-scripts）。');
  process.exit(2);
}

fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

const env = Object.assign({}, process.env);
// run-all.js 会自行删掉 ELECTRON_RUN_AS_NODE，这里也提前清掉，确保 --require 在真正的 Electron 主进程里执行
delete env.ELECTRON_RUN_AS_NODE;
env.PV_COV_DIR = TMP;
env.PV_COV_DEBUG = process.env.PV_COV_DEBUG || '';
// 预留 PV_AUDIT_SKIP_ONLINE=1 可在无外网环境跳过 test-audit 的在线 npm audit
const existing = env.NODE_OPTIONS ? env.NODE_OPTIONS + ' ' : '';
// NODE_OPTIONS 的解析器会把带引号的 Windows 反斜杠当转义符（路径变成 F:WORK...），统一用正斜杠。
const preloadOption = PRELOAD.replace(/\\/g, '/');
env.NODE_OPTIONS = existing + '--require "' + preloadOption + '"';

console.log(`[coverage] 测试范围：${subset.length ? subset.join(', ') : '全部（自动发现 tools/test-*.js 与 tools/*.mjs）'}`);
const t0 = Date.now();
const run = spawnSync(process.execPath, [path.join(__dirname, 'run-all.js'), ...subset], {
  cwd: ROOT, env, stdio: 'inherit', windowsHide: true,
});

const rawFiles = fs.existsSync(TMP) ? fs.readdirSync(TMP).filter((f) => /^coverage-.*\.json$/.test(f)) : [];
console.log(`[coverage] 用时 ${((Date.now() - t0) / 1000).toFixed(0)}s，采集到 ${rawFiles.length} 个进程的 V8 覆盖率文件`);

let reportOk = false;
if (rawFiles.length) {
  const c8 = path.join(ROOT, 'node_modules', 'c8', 'bin', 'c8.js');
  const args = [
    c8, 'report',
    '--temp-directory=' + TMP,
    '--report-dir=' + OUT,
    '--include=src/**',
    '--reporter=text',
    '--reporter=html',
    '--reporter=lcov',
    '--reporter=json-summary',
  ];
  const rep = spawnSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit', windowsHide: true });
  reportOk = rep.status === 0;
  if (reportOk) {
    console.log('[coverage] 报告已生成：coverage/index.html、coverage/lcov.info、coverage/coverage-summary.json');
  } else {
    console.error('[coverage] c8 report 失败，退出码 ' + rep.status);
  }
} else {
  console.error('[coverage] 没有采集到 V8 覆盖率（测试是否在加载覆盖预加载之前就退出了？）');
}

const testOk = run.status === 0;
let coverageOk = !failOnCoverage;
if (failOnCoverage) {
  try {
    const summary = JSON.parse(fs.readFileSync(path.join(OUT, 'coverage-summary.json'), 'utf8'));
    const linePct = Number(summary && summary.total && summary.total.lines && summary.total.lines.pct);
    const branchPct = Number(summary && summary.total && summary.total.branches && summary.total.branches.pct);
    const linesOk = Number.isFinite(linePct) && linePct >= minLines;
    const branchesOk = minBranches <= 0 || (Number.isFinite(branchPct) && branchPct >= minBranches);
    coverageOk = linesOk && branchesOk;
    const verdict = coverageOk ? 'PASS' : 'FAIL';
    console.log(`[coverage] ${verdict} 行覆盖率门禁：${Number.isFinite(linePct) ? linePct.toFixed(2) : '未知'}% ${linesOk ? '≥' : '<'} 阈值 ${minLines}%`);
    if (minBranches > 0) {
      console.log(`[coverage] ${branchesOk ? 'PASS' : 'FAIL'} 分支覆盖率门禁：${Number.isFinite(branchPct) ? branchPct.toFixed(2) : '未知'}% ${branchesOk ? '≥' : '<'} 阈值 ${minBranches}%`);
    }
    if (!linesOk) console.error(`[coverage] 行覆盖率未达到门槛 ${minLines}%`);
    if (!branchesOk) console.error(`[coverage] 分支覆盖率未达到门槛 ${minBranches}%`);
  } catch (err) {
    coverageOk = false;
    console.error('[coverage] 无法读取 coverage-summary.json，覆盖率门禁失败：' + err.message);
  }
}
process.exit(testOk && reportOk && coverageOk ? 0 : 1);
