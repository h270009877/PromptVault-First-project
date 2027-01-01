/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.8.2：主进程 stdout/stderr 断管（EPIPE）容错。
   先校验监听器安装/去重/只吞 EPIPE，并用真实子进程断管复现；
   最后启动真实 Electron 主进程（不绕过 src/main.js），确认应用入口确实装了保护。 */
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { guardBrokenPipe } = require(path.join(ROOT, 'src', 'stdio-guard.js'));

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS ' + name); }
  else { failed++; console.log('FAIL ' + name + (extra === undefined ? '' : ' ' + JSON.stringify(extra))); }
}

const fake = new EventEmitter();
check('GUARD_INSTALLS_ON_STREAM', guardBrokenPipe(fake) === true && fake.listenerCount('error') === 1);

let epipeEscaped = false;
try {
  fake.emit('error', Object.assign(new Error('EPIPE: broken pipe, write'), { code: 'EPIPE' }));
} catch (_) { epipeEscaped = true; }
check('GUARD_SWALLOWS_EPIPE', !epipeEscaped);

guardBrokenPipe(fake);
check('GUARD_IDEMPOTENT', fake.listenerCount('error') === 1);

let otherEscaped = false;
try {
  fake.emit('error', Object.assign(new Error('other stream failure'), { code: 'EOTHER' }));
} catch (err) { otherEscaped = err && err.code === 'EOTHER'; }
check('GUARD_REthrows_OTHER_ERRORS', otherEscaped);
check('GUARD_REJECTS_NON_STREAMS', guardBrokenPipe(null) === false && guardBrokenPipe({}) === false);

const modulePath = JSON.stringify(path.join(ROOT, 'src', 'stdio-guard.js'));
/**
 * 启动一个普通 Node 子进程，读到 READY 后立刻关掉它 stdout/stderr 的读端，
 * 子进程稍后继续 console.log / stderr.write，模拟父进程/终端提前退出。
 * @param {boolean} withGuard 是否加载被测的断管保护
 * @returns {Promise<{code:number|null, signal:string|null, timedOut:boolean}>}
 */
function runBrokenPipeChild(withGuard) {
  return new Promise((resolve) => {
    const lines = [];
    if (withGuard) lines.push(`const { guardBrokenPipe } = require(${modulePath}); guardBrokenPipe(process.stdout); guardBrokenPipe(process.stderr);`);
    lines.push("process.stdout.write('READY\\n');");
    lines.push("setTimeout(() => { for (let i = 0; i < 5; i++) console.log('late-' + i); }, 500);");
    lines.push("setTimeout(() => { process.stderr.write('late-err\\n'); }, 750);");
    lines.push('setTimeout(() => process.exit(0), 1000);');
    const child = spawn(process.execPath, ['-e', lines.join('\n')], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let timedOut = false;
    let readClosed = false;
    child.stderr.on('data', () => {});
    child.stderr.on('error', () => {});
    child.stdout.once('data', () => {
      readClosed = true;
      child.stdout.destroy();
      child.stderr.destroy();
    });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, 8000);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, timedOut, readClosed });
    });
  });
}

const guarded = await runBrokenPipeChild(true);
check('REAL_BROKEN_PIPE_DOES_NOT_CRASH', guarded.readClosed && guarded.code === 0 && !guarded.timedOut, guarded);
const control = await runBrokenPipeChild(false);
check('REAL_BROKEN_PIPE_REPRODUCES_WITHOUT_GUARD', control.readClosed && control.code !== 0 && !control.timedOut, control);

/**
 * 防回归：通过真实 Electron 启动 src/main.js（由临时 fixture 原样 require，不再自己加载保护），
 * 等主进程 READY 后由父进程关闭 stdout/stderr 的读端，再让主进程继续向两条流写日志。
 * 只有应用入口本身装了监听器，才会正常退出 0；入口漏装时 Electron 会报未捕获 EPIPE（或兜底超时退出）。
 * @returns {Promise<{skipped?:boolean, code?:number|null, signal?:string|null, timedOut?:boolean, readClosed?:boolean, stderrTail?:string}>}
 */
function runElectronBrokenPipeChild() {
  return new Promise((resolve) => {
    const exe = process.platform === 'win32'
      ? path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')
      : process.platform === 'darwin'
        ? path.join(ROOT, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
        : path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
    if (!fs.existsSync(exe)) { resolve({ skipped: true }); return; }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-stdio-electron-'));
    const fixture = path.join(dir, 'fixture.cjs');
    const fixtureLines = [
      "'use strict';",
      "const path = require('node:path');",
      "const { app } = require('electron');",
      "require('node:fs').mkdirSync(process.env.PV_STDIO_USER_DATA, { recursive: true });",
      "app.setPath('userData', process.env.PV_STDIO_USER_DATA);",
      "setTimeout(() => { console.log('PV_STDIO_ELECTRON_TIMEOUT'); app.exit(9); }, 20000);",
      "require(path.join(process.env.PV_STDIO_ROOT, 'src', 'main.js'));",
      "app.whenReady().then(() => {",
      "  process.stdout.write('PV_STDIO_ELECTRON_READY\\n');",
      "  let n = 0;",
      "  const timer = setInterval(() => {",
      "    n += 1;",
      "    console.log('[stdio-e2e] late stdout ' + n);",
      "    process.stderr.write('[stdio-e2e] late stderr ' + n + '\\n');",
      "    if (n >= 6) {",
      "      clearInterval(timer);",
      "      setTimeout(() => { console.log('[stdio-e2e] DONE'); app.exit(0); }, 600);",
      "    }",
      "  }, 200);",
      "});",
    ];
    fs.writeFileSync(fixture, fixtureLines.join('\n'), 'utf8');
    const env = Object.assign({}, process.env, {
      PV_STDIO_ROOT: ROOT,
      PV_STDIO_USER_DATA: path.join(dir, 'userdata'),
      PV_SYNC_DIR: path.join(dir, 'sync-absent'),
    });
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(exe, [fixture], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let timedOut = false;
    let readClosed = false;
    let out = '';
    let err = '';
    const closePipes = () => {
      readClosed = true;
      child.stdout.destroy();
      child.stderr.destroy();
    };
    child.stdout.on('error', () => {});
    child.stderr.on('error', () => {});
    child.stdout.on('data', (chunk) => {
      const text = String(chunk);
      out += text;
      if (!readClosed && out.includes('PV_STDIO_ELECTRON_READY')) closePipes();
    });
    child.stderr.on('data', (chunk) => { err = (err + String(chunk)).slice(-2000); });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, 30000);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (_) {}
      resolve({ code, signal, timedOut, readClosed, stderrTail: err });
    });
  });
}

const electronChild = await runElectronBrokenPipeChild();
if (electronChild.skipped) {
  console.log('SKIP REAL_ELECTRON_MAIN_SURVIVES_BROKEN_STDOUT_STDERR (electron executable not installed)');
} else {
  check('REAL_ELECTRON_MAIN_SURVIVES_BROKEN_STDOUT_STDERR',
    electronChild.readClosed === true && electronChild.code === 0 && !electronChild.timedOut && !electronChild.signal,
    electronChild);
}

console.log(`RESULT passed=${passed} failed=${failed}`);
if (failed) process.exit(1);
