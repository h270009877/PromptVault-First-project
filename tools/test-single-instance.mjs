/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 手动/发布前真实集成验证（Windows）：把应用分别复制到两个临时目录，跨目录启动两个真实 Electron 实例。
   预期：A 拿到全局单实例锁并初始化自己的数据目录；B 很快退出；A 原本隐藏的主窗口被 B 唤醒显示。
   不放进 run-all：它要占真实全局锁，正常使用 PromptVault 时跑全量自检不应干扰用户实例。
   用法：node tools/test-single-instance.mjs        （需要正常桌面会话；run-all.js 会自动纳入）
   仅终止本脚本自己创建的两个临时应用进程；退出时删除临时目录。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
if (process.platform !== 'win32') {
  console.log('SKIP single-instance integration is Windows-specific');
  console.log('DONE single-instance integration skipped on this platform');
  process.exit(0);
}
if (!fs.existsSync(ELECTRON)) {
  console.error('找不到 Electron: ' + ELECTRON);
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
function check(name, ok, extra) {
  if (ok) { passed++; console.log('PASS ' + name + (extra === undefined ? '' : ' ' + JSON.stringify(extra))); }
  else { failed++; console.log('FAIL ' + name + (extra === undefined ? '' : ' ' + JSON.stringify(extra))); }
}

// 用同一个 Electron 可执行文件启动两份隔离的应用目录；node_modules 仅 junction 到原目录，避免不必要的复制。
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-single-instance-int-'));
const dirs = ['A', 'B'].map((n) => path.join(stage, 'copy-' + n));
for (const dir of dirs) {
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(dir, 'package.json'));
  for (const name of ['src', 'assets', 'docs']) fs.cpSync(path.join(ROOT, name), path.join(dir, name), { recursive: true });
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'), 'junction');
}

const children = [];
const logs = new Map();
function launch(dir) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  // 这个集成场景要验收正常启动速度。覆盖率采集由编排进程负责；不要把它注入两份真实应用，
  // 否则插桩会同时拖慢两次启动，导致“第二实例应迅速退出”的观察窗口失真。
  if (env.NODE_OPTIONS) {
    env.NODE_OPTIONS = env.NODE_OPTIONS.replace(/--require\s+"[^"]*coverage-preload\.cjs"/g, '').trim();
    if (!env.NODE_OPTIONS) delete env.NODE_OPTIONS;
  }
  delete env.PV_COV_DIR;
  delete env.PV_COV_DEBUG;
  const child = spawn(ELECTRON, [dir], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: false });
  let out = '', err = '';
  child.stdout.on('data', (d) => { out += String(d).slice(0, 8000); });
  child.stderr.on('data', (d) => { err += String(d).slice(0, 8000); });
  child.on('exit', () => { logs.set(child, { out, err }); });
  children.push(child);
  return child;
}
const launchedAt = Date.now();
function exited(child) { return child.exitCode !== null || child.signalCode !== null; }
async function waitFor(fn, ms, every = 180) {
  const until = Date.now() + ms;
  while (Date.now() < until) { if (fn()) return true; await sleep(every); }
  return !!fn();
}
function killTree(pid) {
  try { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', timeout: 10000, windowsHide: true }); } catch (_) {}
}

// 只读枚举目标进程的顶层窗口，返回 { title, visible }；用于断言主窗口从隐藏变可见。
const PS_ENUM = `
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class PvWinProbe {
  public delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr p);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder sb, int n);
  public static string List(uint target) {
    var rows = new List<string>();
    EnumWindows((h,p) => {
      uint pid; GetWindowThreadProcessId(h,out pid);
      if (pid==target) {
        var sb=new StringBuilder(512); GetWindowText(h,sb,512);
        if (sb.Length>0) rows.Add(h.ToInt64()+"\\t"+(IsWindowVisible(h)?"1":"0")+"\\t"+sb.ToString());
      }
      return true;
    }, IntPtr.Zero);
    return string.Join("\\n", rows);
  }
}
"@
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
[PvWinProbe]::List(TARGET_PID)
`;
function windowsOf(pid) {
  const ps = PS_ENUM.replace('TARGET_PID', String(pid));
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  if (r.status !== 0) return [];
  return String(r.stdout || '').split(/\r?\n/).map((line) => {
    const m = /^(\d+)\t([01])\t(.+)$/.exec(line.trim());
    return m ? { hwnd: m[1], visible: m[2] === '1', title: m[3] } : null;
  }).filter(Boolean);
}
function stamp() { return `${((Date.now() - launchedAt) / 1000).toFixed(1)}s`; }

let first = null, second = null;
try {
  first = launch(dirs[0]);
  const firstData = path.join(dirs[0], 'PromptVault-data', 'data.json');
  const firstUp = await waitFor(() => fs.existsSync(firstData) && windowsOf(first.pid).some((w) => w.title.includes('PromptVault')), 30000, 300);
  const winsBefore = firstUp ? windowsOf(first.pid) : [];
  const mainBefore = winsBefore.find((w) => w.title === 'PromptVault 提示词库');
  check('FIRST_OWNS_LOCK_AND_INITIALIZES_OWN_DATA', firstUp && !exited(first) && fs.existsSync(firstData), { pid: first.pid, data: fs.existsSync(firstData), windows: winsBefore });
  check('FIRST_MAIN_STARTS_HIDDEN_WITH_BALL', !!mainBefore && !mainBefore.visible, mainBefore);

  second = launch(dirs[1]);
  const secondExit = await waitFor(() => exited(second), 20000);
  check('SECOND_PROCESS_EXITS_ALONE', secondExit && second.exitCode === 0, { pid: second.pid, code: second.exitCode, at: stamp() });
  check('SECOND_NEVER_INITIALIZES_A_SECOND_DATA_DIR', !fs.existsSync(path.join(dirs[1], 'PromptVault-data')), fs.existsSync(path.join(dirs[1], 'PromptVault-data')));
  const woke = await waitFor(() => windowsOf(first.pid).some((w) => w.title === 'PromptVault 提示词库' && w.visible), 15000, 300);
  check('FIRST_MAIN_WINDOW_WOKEN_VISIBLE', woke && !exited(first), { pid: first.pid, windows: windowsOf(first.pid), at: stamp() });
  check('FIRST_STAYS_ALIVE_AS_OWNER', !exited(first), { code: first.exitCode });

  // 用 WM_CLOSE 模拟关闭主窗口：应用自己的 v0.8.1 托盘宽限退出链会清理托盘并结束首实例。
  const main = windowsOf(first.pid).find((w) => w.title === 'PromptVault 提示词库' && w.visible);
  const hwnd = main && main.hwnd;
  if (hwnd) {
    const psClose = `$ErrorActionPreference='Stop'; Add-Type 'using System; using System.Runtime.InteropServices; public static class PvClose { [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l); }'; [PvWinProbeClose]::PostMessage([IntPtr]${hwnd},0x0010,[IntPtr]::Zero,[IntPtr]::Zero)`;
    // WM_CLOSE 关闭一条真实的顶层主窗口即可触发完整退出；若 hwnd 没在结果里则回退到下面的进程树清理。
    spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psClose.replace('PvWinProbeClose', 'PvClose')], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    const quit = await waitFor(() => exited(first), 12000);
    if (!quit) killTree(first.pid);
    check('FIRST_QUITS_CLEANLY_ON_MAIN_CLOSE', quit, { at: stamp() });
  } else {
    failed++;
    console.log('FAIL FIRST_MAIN_WINDOW_HWND_FOR_CLEAN_QUIT ' + JSON.stringify(windowsOf(first.pid)));
  }
} catch (e) {
  failed++;
  console.log('FAIL INTEGRATION_EXCEPTION ' + JSON.stringify(String(e && e.stack || e)));
} finally {
  for (const child of children) {
    if (!exited(child)) killTree(child.pid);
  }
  await sleep(700);
  for (const [child, l] of logs) {
    if (failed && (l.err || l.out)) console.log(`--- PID ${child.pid} output ---\n${(l.out + l.err).trim().slice(-3500)}`);
  }
  try { fs.rmSync(stage, { recursive: true, force: true, maxRetries: 6, retryDelay: 350 }); } catch (e) { console.log('WARN cleanup ' + stage + ' ' + e.message); }
}
console.log(`RESULT passed=${passed} failed=${failed}`);
process.exit(failed ? 1 : 0);
