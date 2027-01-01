/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.8.2：真实 Electron 在 app ready 之前退出时，before-quit 清理不得调用尚未可用的 Electron API。
   复现路径与全量覆盖率一致：覆盖预加载把 app.quit 延后到 Promise 回调，主进程此前因拿不到单实例锁
   已调用 app.quit；before-quit 在 ready 之前触发，旧实现调用 globalShortcut.unregisterAll() 会抛
   “globalShortcut cannot be used before the app is ready” 并弹出主进程错误框。
   本测试启动真实 src/main.js，不绕过应用入口；纯 Node 父进程只负责断管/关闭后的断言。 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PRELOAD = path.join(ROOT, 'tools', 'coverage-preload.cjs');
const ELECTRON = process.platform === 'win32'
  ? path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')
  : process.platform === 'darwin'
    ? path.join(ROOT, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
    : path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS ' + name); }
  else { failed++; console.log('FAIL ' + name + (extra === undefined ? '' : ' ' + JSON.stringify(extra))); }
}

if (!fs.existsSync(ELECTRON)) {
  console.log('SKIP early-quit regression (electron executable not installed)');
} else {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-early-quit-'));
  const userData = path.join(stage, 'userdata');
  const covDir = path.join(stage, 'v8');
  fs.mkdirSync(userData, { recursive: true });
  fs.mkdirSync(covDir, { recursive: true });
  const fixture = path.join(stage, 'fixture.cjs');
  const fixtureLines = [
    "'use strict';",
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    "const { app } = require('electron');",
    "const userData = process.env.PV_EARLY_USERDATA;",
    "app.setPath('userData', userData);",
    "process.env.PV_SYNC_DIR = path.join(userData, 'sync-absent');",
    "process.on('uncaughtException', (err) => {",
    "  try { fs.writeFileSync(path.join(userData, 'uncaught.log'), String((err && err.stack) || err)); } catch (_) {}",
    "  app.exit(7);",
    "});",
    "let lockChecks = 0;",
    "app.requestSingleInstanceLock = () => { lockChecks += 1; return false; };",
    "require(path.join(process.env.PV_EARLY_ROOT, 'src', 'main.js'));",
    "fs.writeFileSync(path.join(userData, 'state.json'), JSON.stringify({ lockChecks, ready: app.isReady() }));",
    "setTimeout(() => { try { fs.writeFileSync(path.join(userData, 'timeout.flag'), '1'); } catch (_) {} app.exit(9); }, 15000);",
  ];
  fs.writeFileSync(fixture, fixtureLines.join('\n'), 'utf8');

  const env = Object.assign({}, process.env, {
    PV_EARLY_ROOT: ROOT,
    PV_EARLY_USERDATA: userData,
    PV_COV_DIR: covDir,
    PV_COV_DEBUG: '',
  });
  delete env.ELECTRON_RUN_AS_NODE;
  const preloadOption = PRELOAD.replace(/\\/g, '/');
  if (!String(env.NODE_OPTIONS || '').includes(preloadOption)) {
    env.NODE_OPTIONS = (env.NODE_OPTIONS ? env.NODE_OPTIONS + ' ' : '') + '--require "' + preloadOption + '"';
  }

  const result = await new Promise((resolve) => {
    const child = spawn(ELECTRON, [fixture], { cwd: ROOT, env, stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, 25000);
    child.on('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, timedOut }); });
  });

  const readText = (name) => {
    try { return fs.readFileSync(path.join(userData, name), 'utf8'); } catch (_) { return ''; }
  };
  let state = null;
  try { state = JSON.parse(readText('state.json')); } catch (_) {}
  const uncaught = readText('uncaught.log');
  const rawFiles = fs.existsSync(covDir) ? fs.readdirSync(covDir).filter((f) => /^coverage-.*\.json$/.test(f)) : [];
  const timedOut = readText('timeout.flag') === '1';
  const details = { ...result, state, timedOut, rawFiles, uncaught: uncaught.slice(-1200) };
  check('EARLY_QUIT_USES_REAL_MAIN_AND_COVERAGE_WRAPPER',
    state && state.lockChecks === 1 && state.ready === false && rawFiles.length === 1,
    details);
  check('EARLY_QUIT_CLEANUP_DOES_NOT_THROW_GLOBAL_SHORTCUT_BEFORE_READY',
    result.code === 0 && !result.signal && !result.timedOut && !timedOut && uncaught === '',
    details);

  try { fs.rmSync(stage, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (_) {}
}

console.log(`RESULT passed=${passed} failed=${failed}`);
if (failed) process.exit(1);
