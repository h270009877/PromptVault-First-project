#!/usr/bin/env node
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石
 * 对比两份 bench-startup.js 生成的 JSON 基线（同机前后对比，不修改任何文件）。
 *   node tools/bench-compare.mjs docs/benchmarks/a.json docs/benchmarks/b.json
 *   node tools/bench-compare.mjs a.json b.json --json
 *   node tools/bench-compare.mjs a.json b.json --fail-on-regression --max-startup-pct 20 --max-memory-pct 15
 * 退出码：0 正常 / 1 超过给定回归阈值 / 2 用法或输入错误。默认只报告，不因波动返回非零。
 */
import fs from 'node:fs';

const argv = process.argv.slice(2);
const flags = new Map();
const files = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--json' || a === '--fail-on-regression' || a === '--help' || a === '-h') flags.set(a, true);
  else if (a === '--max-startup-pct' || a === '--max-memory-pct') {
    const value = Number(argv[++i]);
    if (!Number.isFinite(value) || value < 0) { console.error(`${a} 需要一个非负数字`); process.exit(2); }
    flags.set(a, value);
  } else if (a.startsWith('--')) { console.error('未知参数：' + a); process.exit(2); }
  else files.push(a);
}
const USAGE = '用法: node tools/bench-compare.mjs <baseline.json> <current.json> [--json] [--fail-on-regression] [--max-startup-pct 20] [--max-memory-pct 15]';
if (flags.has('--help') || flags.has('-h')) { console.log(USAGE); process.exit(0); }
if (files.length !== 2) { console.error(USAGE); process.exit(2); }

function load(file) {
  let report;
  try { report = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (err) { throw new Error(`读取 ${file} 失败：${err.message}`, { cause: err }); }
  if (!report || !report.summary || typeof report.summary !== 'object') throw new Error(`${file} 不是 bench-startup.js 报告（缺少 summary）`);
  if (!report.options || !report.environment) throw new Error(`${file} 不是 bench-startup.js 报告（缺少 options/environment）`);
  return report;
}
let baseline, current;
try { baseline = load(files[0]); current = load(files[1]); }
catch (err) { console.error(err.message); process.exit(2); }

const metrics = [
  ['startupMs', '启动→可交互 pv:booted', 'ms'],
  ['visibleMs', '启动→主窗首次可见', 'ms'],
  ['appReadyMs', 'app ready', 'ms'],
  ['domReadyMs', 'DOM ready', 'ms'],
  ['didFinishLoadMs', 'did-finish-load', 'ms'],
  ['wallMs', '父进程总墙钟', 'ms'],
  ['totalWorkingSetMB', '全进程 working set', 'MB'],
  ['mainRssMB', '主进程 RSS', 'MB'],
  ['mainWindowWorkingSetMB', '主窗 renderer WS', 'MB'],
  ['ballWindowWorkingSetMB', '悬浮球 renderer WS', 'MB'],
  ['rendererWorkingSetMB', 'renderer 合计 WS', 'MB'],
];
const rows = [];
for (const [key, label, unit] of metrics) {
  const a = baseline.summary[key], b = current.summary[key];
  if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b)) continue;
  const delta = Math.round((b - a) * 10) / 10;
  rows.push({ key, label, unit, baseline: a, current: b, delta, pct: a === 0 ? null : Math.round((b - a) / a * 1000) / 10 });
}
if (!rows.length) { console.error('两份报告没有可对比的数值 summary 字段'); process.exit(2); }

const env = baseline.environment, envNow = current.environment;
const envFields = ['platform', 'arch', 'cpu', 'logicalCpus', 'totalMemMB', 'electron'];
const envDifferences = envFields.filter((k) => String(env[k]) !== String(envNow[k]));
const maxStartup = flags.get('--max-startup-pct') ?? 20;
const maxMemory = flags.get('--max-memory-pct') ?? 15;
const lookup = Object.fromEntries(rows.map((r) => [r.key, r]));
const exceeded = [];
if (flags.has('--fail-on-regression')) {
  for (const key of ['startupMs', 'visibleMs', 'wallMs']) {
    if (lookup[key] && lookup[key].pct !== null && lookup[key].pct > maxStartup) exceeded.push({ key, kind: 'startup', pct: lookup[key].pct, limit: maxStartup });
  }
  for (const key of ['totalWorkingSetMB', 'mainRssMB', 'mainWindowWorkingSetMB', 'ballWindowWorkingSetMB', 'rendererWorkingSetMB']) {
    if (lookup[key] && lookup[key].pct !== null && lookup[key].pct > maxMemory) exceeded.push({ key, kind: 'memory', pct: lookup[key].pct, limit: maxMemory });
  }
}

const comparison = {
  baseline: { file: files[0], generatedAt: baseline.generatedAt, options: baseline.options },
  current: { file: files[1], generatedAt: current.generatedAt, options: current.options },
  comparableEnvironment: envDifferences.length === 0,
  environmentDifferences: envDifferences,
  rows,
  thresholds: { maxStartupPct: maxStartup, maxMemoryPct: maxMemory },
  exceeded,
  note: '正数=当前比基线变慢/变大（越负越好）；中位数受机器负载影响，请同机多次测量后再判断。',
};
if (flags.has('--json')) {
  console.log(JSON.stringify(comparison, null, 2));
} else {
  console.log(`基线：${files[0]}（${baseline.generatedAt || '无时间'}，正式采样 ${baseline.options.runs} 次）`);
  console.log(`当前：${files[1]}（${current.generatedAt || '无时间'}，正式采样 ${current.options.runs} 次）`);
  if (envDifferences.length) console.log('⚠ 环境不一致（绝对值不可比，仅供参考）：' + envDifferences.join(', '));
  console.log('');
  for (const r of rows) {
    const pct = r.pct === null ? 'n/a' : (r.pct > 0 ? '+' : '') + r.pct.toFixed(1) + '%';
    console.log(`${r.label.padEnd(24, '　')} ${String(r.baseline).padStart(8)} → ${String(r.current).padStart(8)} ${r.unit.padEnd(2)}  ${r.delta > 0 ? '+' : ''}${r.delta} (${pct})`);
  }
  console.log('');
  if (exceeded.length) console.log('REGRESSION ' + exceeded.map((e) => `${e.key} +${e.pct}% > ${e.limit}%`).join('; '));
  else console.log(flags.has('--fail-on-regression') ? `PASS 未超过阈值（启动/可见 +${maxStartup}%，内存 +${maxMemory}%）` : '仅报告：未指定 --fail-on-regression，不做阈值判定。');
}
process.exitCode = exceeded.length ? 1 : 0;
