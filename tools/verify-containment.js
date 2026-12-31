/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 端到端核查（v0.5.3）：运行打包后的免安装目录版，确认程序目录外没有新增/残留任何文件
   用法：node tools/verify-containment.js [exePath]
   默认 exePath = dist/win-unpacked/PromptVault.exe。脚本会：
   1) 记录 用户目录 / AppData / 系统 TEMP / 本地 TEMP / ProgramData 的顶层条目快照；
   2) 启动 EXE，等待进入运行（程序目录出现 PromptVault-data 且写入 data.json，再多等 6 秒让渲染/缓存落盘）；
   3) 结束该进程树；
   4) 再取一次快照，列出程序目录外的新增条目；同时列出程序目录内新增条目（应仅 PromptVault-data）。
   注意：跑之前该 EXE 所在目录必须没有旧的 PromptVault-data（或你接受它会被写）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const EXE = path.resolve(process.argv[2] || path.join(ROOT, 'dist', 'win-unpacked', 'PromptVault.exe'));
if (!fs.existsSync(EXE)) { console.error('EXE 不存在：' + EXE); process.exit(2); }
const PROG = path.dirname(EXE);
const EXE_BASE = path.basename(EXE);
const DATA = path.join(PROG, 'PromptVault-data');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const HOME = os.homedir();
const WATCH = [
  ['用户目录', HOME],
  ['AppData\\Roaming', path.join(process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming'))],
  ['AppData\\Local', path.join(process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local'))],
  ['AppData\\LocalLow', path.join(HOME, 'AppData', 'LocalLow')],
  ['系统 TEMP', os.tmpdir()],
  ['Local\\Temp', path.join(process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local'), 'Temp')],
  ['ProgramData', process.env.ProgramData || 'C:\\ProgramData'],
  ['Documents', path.join(HOME, 'Documents')],
  ['Downloads', path.join(HOME, 'Downloads')],
];

function topSnap(dir) {
  const m = new Map();
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return m; }
  for (const e of ents) {
    try { const st = fs.statSync(path.join(dir, e.name)); m.set(e.name, (e.isDirectory() ? 'd' : 'f') + ':' + st.mtimeMs); } catch (_) {}
  }
  return m;
}

// 退出前先确认没有「同一个 EXE」在跑（别的副本，比如用户桌面上开着的旧版便携 EXE 解压在 TEMP 里的 PromptVault.exe，不算冲突）
let runningPaths = [];
try {
  const r = spawnSync('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='PromptVault.exe'\" | Select-Object -ExpandProperty ExecutablePath"], { encoding: 'utf8', windowsHide: true });
  runningPaths = String(r.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
} catch (_) {}
const sameRunning = runningPaths.some((p) => path.resolve(p).toLowerCase() === path.resolve(EXE).toLowerCase());
if (sameRunning) {
  console.error('检测到同一个程序正在运行：' + EXE + '\n请先退出对应进程再执行本核查（避免误杀窗口）。');
  process.exit(3);
}
if (runningPaths.length) console.log('提示：系统里另有其它位置的 PromptVault.exe 在运行（' + runningPaths[0] + '），与本次核查的目录无关，不处理它。');
if (fs.existsSync(DATA)) {
  console.error('目标程序目录已有 PromptVault-data：' + DATA + '\n请换一份干净目录再核查。');
  process.exit(4);
}

const CHILD_TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-verify-child-temp-'));

(async () => {
  const before = {};
  WATCH.forEach(([name, dir]) => { before[dir] = topSnap(dir); });
  const progBefore = fs.readdirSync(PROG);

  console.log('启动：' + EXE);
  const env = Object.assign({}, process.env);
  delete env.ELECTRON_RUN_AS_NODE; // 避免 Electron 退化成普通 Node 启动（那样会立刻退出、什么都不测）
  env.TEMP = CHILD_TEMP; // 给子进程一个专属 TEMP：它若往临时目录写东西会直接落在这里，便于归因
  env.TMP = CHILD_TEMP;
  const child = spawn(EXE, [], { cwd: PROG, env, windowsHide: false, stdio: 'ignore' });
  const pid = child.pid;
  let started = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    if (fs.existsSync(path.join(DATA, 'data.json'))) { started = true; break; }
    await sleep(250);
  }
  await sleep(6000); // 等渲染进程 / GPU 缓存 / 同步任务落盘
  let stopped = false;
  try {
    const r = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { encoding: 'utf8', windowsHide: true });
    stopped = r.status === 0;
  } catch (_) {}
  await sleep(1200);
  const childTempFiles = fs.existsSync(CHILD_TEMP) ? fs.readdirSync(CHILD_TEMP) : [];

  const after = {};
  WATCH.forEach(([name, dir]) => { after[dir] = topSnap(dir); });
  const progAfter = fs.readdirSync(PROG);

  let fail = 0;
  console.log('\n== 程序目录内新增 ==');
  const addedProg = progAfter.filter((n) => !progBefore.includes(n));
  console.log(addedProg.join(', ') || '(无)');
  const allowedProg = addedProg.filter((n) => n !== 'PromptVault-data');
  console.log((started ? 'PASS' : 'FAIL') + ' 在程序目录内生成数据（PromptVault-data\\data.json）');
  if (!started) fail++;
  console.log((allowedProg.length === 0 ? 'PASS' : 'FAIL') + ' 程序目录内除 PromptVault-data 外无其它新增' + (allowedProg.length ? ' -> ' + allowedProg.join(', ') : ''));
  if (allowedProg.length) fail++;

  console.log((childTempFiles.length === 0 ? 'PASS' : 'FAIL') + ' 子进程专属 TEMP 目录为空（它没有往 TEMP 写文件）' + (childTempFiles.length ? ' -> ' + childTempFiles.join(', ') : ''));
  if (childTempFiles.length) fail++;

  console.log('\n== 程序目录外快照对比 ==');
  let extTotal = 0;
  for (const [name, dir] of WATCH) {
    const a = before[dir] || new Map();
    const b = after[dir] || new Map();
    const added = [];
    for (const [k, v] of b) {
      if (!a.has(k)) added.push(k + ' (' + v + ')');
    }
    const removed = [];
    for (const k of a.keys()) if (!b.has(k)) removed.push(k);
    if (added.length || removed.length) {
      console.log('[' + name + '] ' + dir);
      if (added.length) console.log('   新增/变更: ' + added.join(' | '));
      if (removed.length) console.log('   消失: ' + removed.join(' | '));
      extTotal += added.length + removed.length;
    }
  }
  console.log((extTotal === 0 ? 'PASS' : 'FAIL') + ' 程序目录外监视位置无新增 / 变更条目（顶层对比）' + (extTotal ? ' -> ' + extTotal + ' 项' : ''));
  if (extTotal) fail++;

  // 额外检查：AppData 里是否出现名称含 PromptVault / prompt-vault 的顶层目录（防旧版遗留新建）
  const suspect = [];
  for (const dir of [WATCH[1][1], WATCH[2][1]]) {
    try {
      for (const n of fs.readdirSync(dir)) if (/promptvault|prompt-vault|提示词库/i.test(n) && !(before[dir] || new Map()).has(n)) suspect.push(path.join(dir, n));
    } catch (_) {}
  }
  console.log((suspect.length === 0 ? 'PASS' : 'FAIL') + ' AppData 未新增 PromptVault 相关目录' + (suspect.length ? ' -> ' + suspect.join(', ') : ''));
  if (suspect.length) fail++;

  console.log('\n数据目录顶层：' + (fs.existsSync(DATA) ? fs.readdirSync(DATA).join(', ') : '(未生成)'));
  console.log('进程退出：' + (stopped ? '已结束' : 'taskkill 未报告成功，请手动确认'));
  try { fs.rmSync(CHILD_TEMP, { recursive: true, force: true }); } catch (_) {}
  console.log(fail ? `\nCONTAINMENT CHECK FAILED (${fail})` : '\nCONTAINMENT CHECK PASSED');
  process.exit(fail ? 1 : 0);
})();
