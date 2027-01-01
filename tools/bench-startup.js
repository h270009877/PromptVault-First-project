#!/usr/bin/env node
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/*
 * PromptVault 启动时间 / 内存基准（手动测试用，不参与全量自检）
 *
 * 用法（Node 只负责调度，真正加载产品的是子 Electron 进程）：
 *   node tools/bench-startup.js                 默认 1 次预热 + 3 次正式采样
 *   node tools/bench-startup.js --runs 5 --warmup 1
 *   node tools/bench-startup.js --json          只输出 JSON，便于存档/对比
 *   node tools/bench-startup.js --out docs/benchmarks/startup.json
 *
 * 测什么：
 *   - startupMs：Electron 进程启动 → 渲染层 boot() 完成并派发 pv:booted（可交互）。
 *     同时拆分 appReadyMs / domReadyMs / didFinishLoadMs 便于定位变慢在哪一段。
 *   - visibleMs：进程启动 → 调 showMain() 后主窗口完成两个真实绘制帧。
 *   - 内存：全部 Electron 进程 working set 合计、主进程 RSS、主窗口与悬浮球 renderer 的 working set。
 *
 * 设计约束：
 *   - 每次采样都拉起全新的 Electron 进程，并使用 `_testdir` 的独立临时 userData，
 *     不读写真实 PromptVault-data，不联网、不同步；退出后自动清理。
 *   - 不设脆弱的性能硬阈值（机器负载有波动）；采样失败/超时才返回非 0。
 *   - 结果是「本机此次运行」的基线，用于同机多次运行或改动前后对比；不要跨机器直接比较绝对值。
 *   - 加载产品沿用现有自检启动方式（electron <脚本>.js），main.js 会进入 SELF_TEST 模式并跳过版本说明等遮挡。
 */
'use strict';

const isElectronWorker = !!process.versions.electron && process.argv.includes('--worker');
if (isElectronWorker) {
  runWorker().catch((err) => {
    console.error('BENCH_ERROR ' + String((err && err.stack) || err));
    try { require('electron').app.exit(1); } catch (_) { process.exit(1); }
  });
} else {
  main().catch((err) => { console.error('BENCH_FAILED ' + String((err && err.message) || err)); process.exitCode = 1; });
}

/* ------------------------------ Electron worker ------------------------------ */
async function runWorker() {
  const { app } = require('electron');
  const os = require('os');
  const { tempDir, tempPath } = require('./_testdir');
  const { waitForMainWindow, waitForLoad, waitForBoot, nextPaint } = require('./_e2e-events');

  // 进程已经启动了一会儿（Electron 初始化）；用 uptime 把起点还原到进程创建时，才能算真正的启动耗时。
  const PROCESS_START_WALL = Date.now() - process.uptime() * 1000;
  const sinceProcessStart = () => Math.round((Date.now() - PROCESS_START_WALL) * 10) / 10;

  const guard = setTimeout(() => {
    console.error('BENCH_ERROR worker timeout (120000ms)');
    app.exit(3);
  }, 120000);
  guard.unref?.();

  // 必须在 require main.js 之前把运行数据钉到本次运行独享的临时目录（与自检相同）。
  app.setPath('userData', tempDir('bench-startup-ud'));
  process.env.PV_SYNC_DIR = tempPath('bench-startup-sync-absent');

  const mainMod = require('../src/main.js');
  const appReadyMs = await new Promise((resolve) => app.whenReady().then(() => resolve(sinceProcessStart())));
  const win = await waitForMainWindow(mainMod);
  const wc = win.webContents;

  let domReadyMs = 0;
  let didFinishLoadMs = 0;
  wc.once('dom-ready', () => { domReadyMs = sinceProcessStart(); });
  wc.once('did-finish-load', () => { didFinishLoadMs = sinceProcessStart(); });

  await waitForLoad(wc);
  if (!domReadyMs) domReadyMs = sinceProcessStart();
  if (!didFinishLoadMs) didFinishLoadMs = sinceProcessStart();
  await waitForBoot(wc);
  const startupMs = sinceProcessStart(); // = bootedMs；命名与报告一致
  const renderer = await wc.executeJavaScript('({ ready: document.documentElement.dataset.pvBooted === "1", title: document.title, ua: navigator.userAgent })', true);
  if (!renderer || renderer.ready !== true) throw new Error('BOOT_MARKER_MISSING');

  mainMod.showMain();
  await nextPaint(wc);
  const visibleMs = sinceProcessStart();

  // 首次可见帧之后立刻取内存快照：此时启动阶段已完成，还没做任何业务操作。
  const metrics = app.getAppMetrics();
  const kbToMB = (kb) => Math.round((Number(kb) || 0) / 1024 * 10) / 10;
  let totalWorkingSetMB = 0;
  const processes = [];
  for (const m of metrics) {
    const mem = m.memory || {};
    const ws = kbToMB(mem.workingSetSize);
    totalWorkingSetMB += ws;
    processes.push({
      pid: m.pid, type: m.type, serviceName: m.serviceName || '',
      workingSetMB: ws, peakWorkingSetMB: kbToMB(mem.peakWorkingSetSize),
      privateMB: kbToMB(mem.privateBytes), sharedMB: kbToMB(mem.sharedBytes),
    });
  }
  totalWorkingSetMB = Math.round(totalWorkingSetMB * 10) / 10;
  const pidOf = (w) => { try { return w && !w.isDestroyed() ? w.webContents.getOSProcessId() : 0; } catch (_) { return 0; } };
  const mainPid = wc.getOSProcessId();
  const ballWin = typeof mainMod.getBallWin === 'function' ? mainMod.getBallWin() : null;
  const ballPid = pidOf(ballWin);
  const wsOfPid = (pid) => { const p = processes.find((x) => x.pid === pid); return p ? p.workingSetMB : null; };
  const mu = process.memoryUsage();
  const mb = (n) => Math.round(n / 1048576 * 10) / 10;
  const memory = {
    totalWorkingSetMB,
    processCount: processes.length,
    mainRssMB: mb(mu.rss),
    mainHeapUsedMB: mb(mu.heapUsed),
    mainWindowWorkingSetMB: wsOfPid(mainPid),
    ballWindowWorkingSetMB: wsOfPid(ballPid),
    rendererWorkingSetMB: Math.round(processes.filter((p) => p.type === 'Tab').reduce((s, p) => s + p.workingSetMB, 0) * 10) / 10,
    processes,
  };

  const result = {
    ok: true,
    startupMs,
    visibleMs,
    appReadyMs,
    domReadyMs,
    didFinishLoadMs,
    memory,
    info: {
      appVersion: require('../package.json').version,
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      platform: process.platform,
      arch: process.arch,
      cpu: (os.cpus()[0] && os.cpus()[0].model) || '',
      logicalCpus: os.cpus().length,
      totalMemMB: Math.round(os.totalmem() / 1048576),
      mainWindowPid: mainPid,
      ballWindowPid: ballPid,
      readyTitle: renderer.title,
    },
  };
  clearTimeout(guard);
  await new Promise((resolve) => process.stdout.write('BENCH_RESULT ' + JSON.stringify(result) + '\n', resolve));
  app.exit(0);
}

/* --------------------------------- Node 调度 --------------------------------- */
function parseArgs(argv) {
  const opts = { runs: 3, warmup: 1, json: false, out: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => { const v = argv[++i]; if (v === undefined) throw new Error('缺少参数值: ' + a); return v; };
    if (a === '--runs') opts.runs = Number(value());
    else if (a.startsWith('--runs=')) opts.runs = Number(a.slice(7));
    else if (a === '--warmup') opts.warmup = Number(value());
    else if (a.startsWith('--warmup=')) opts.warmup = Number(a.slice(9));
    else if (a === '--json') opts.json = true;
    else if (a === '--out') opts.out = value();
    else if (a.startsWith('--out=')) opts.out = a.slice(6);
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error('未知参数: ' + a);
  }
  if (!Number.isInteger(opts.runs) || opts.runs < 1 || opts.runs > 20) throw new Error('--runs 需为 1..20 的整数');
  if (!Number.isInteger(opts.warmup) || opts.warmup < 0 || opts.warmup > 5) throw new Error('--warmup 需为 0..5 的整数');
  return opts;
}

function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return Math.round((s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2) * 10) / 10;
}

function spawnRun(electronExe, root) {
  const { spawn } = require('child_process');
  const path = require('path');
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE; // 必须是真正的 Electron 主进程，不是当 Node 用
    env.PV_BENCH_STARTUP = '1';
    const started = Date.now();
    const child = spawn(electronExe, [path.join(__dirname, 'bench-startup.js'), '--worker'], {
      cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let result = null;
    let wallMs = null;
    let killed = false;
    const timer = setTimeout(() => { killed = true; try { child.kill(); } catch (_) {} }, 150000);
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      if (result) return;
      for (const line of stdout.split(/\r?\n/)) {
        if (!line.startsWith('BENCH_RESULT ')) continue;
        try {
          result = JSON.parse(line.slice('BENCH_RESULT '.length));
          wallMs = Date.now() - started;
          break;
        } catch (_) { /* 等下一块数据把整行收全；解析失败最终按无结果处理 */ }
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.on('error', (err) => { clearTimeout(timer); reject(new Error('无法启动 Electron: ' + err.message)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (killed) return reject(new Error('Electron 子进程超时被终止'));
      if (code !== 0 || !result || !result.ok) {
        const tail = (stderr || stdout || '').trim().split(/\r?\n/).slice(-12).join('\n');
        return reject(new Error('基准子进程失败（exit ' + code + '）' + (tail ? '\n' + tail : '')));
      }
      result.wallMs = wallMs; // 父进程墙钟：spawn → 收到结果（包含 Electron 启动、IPC/stdout 开销）
      resolve(result);
    });
  });
}

async function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (err) {
    console.error(String(err.message));
    console.error('用法: node tools/bench-startup.js [--runs 3] [--warmup 1] [--json] [--out 文件]');
    process.exitCode = 2;
    return;
  }
  if (opts.help) {
    console.log('用法: node tools/bench-startup.js [--runs 3] [--warmup 1] [--json] [--out 文件]');
    return;
  }
  const path = require('path');
  const fs = require('fs');
  const root = path.resolve(__dirname, '..');
  const electronExe = require('electron'); // Node 环境下 require('electron') 返回可执行文件路径
  if (typeof electronExe !== 'string') throw new Error('require("electron") 未返回可执行文件路径；请用 Node 运行本脚本（npm run bench:startup）');

  const total = opts.warmup + opts.runs;
  if (!opts.json) {
    console.log('PromptVault 启动 / 内存基准：预热 ' + opts.warmup + ' 次 + 采样 ' + opts.runs + ' 次，每次独立 Electron 进程与临时 userData…');
  }
  const warmups = [];
  const runs = [];
  for (let i = 0; i < total; i++) {
    const isWarm = i < opts.warmup;
    const r = await spawnRun(electronExe, root);
    if (isWarm) warmups.push(r); else runs.push(r);
    if (!opts.json) {
      console.log((isWarm ? '[预热] ' : '[' + (i - opts.warmup + 1) + '/' + opts.runs + '] ') +
        'startup=' + r.startupMs + 'ms visible=' + r.visibleMs + 'ms wall=' + r.wallMs + 'ms ' +
        'mainRss=' + r.memory.mainRssMB + 'MB totalWS=' + r.memory.totalWorkingSetMB + 'MB');
    }
  }
  const pick = (fn) => runs.map(fn);
  const summary = {
    startupMs: median(pick((r) => r.startupMs)),
    visibleMs: median(pick((r) => r.visibleMs)),
    appReadyMs: median(pick((r) => r.appReadyMs)),
    domReadyMs: median(pick((r) => r.domReadyMs)),
    didFinishLoadMs: median(pick((r) => r.didFinishLoadMs)),
    wallMs: median(pick((r) => r.wallMs)),
    totalWorkingSetMB: median(pick((r) => r.memory.totalWorkingSetMB)),
    mainRssMB: median(pick((r) => r.memory.mainRssMB)),
    mainWindowWorkingSetMB: median(pick((r) => r.memory.mainWindowWorkingSetMB)),
    ballWindowWorkingSetMB: median(pick((r) => r.memory.ballWindowWorkingSetMB)),
    rendererWorkingSetMB: median(pick((r) => r.memory.rendererWorkingSetMB)),
  };
  const report = {
    generatedAt: new Date().toISOString(),
    script: 'tools/bench-startup.js',
    note: '本机基线；startupMs 为 Electron 进程启动到渲染层 pv:booted，visibleMs 为到 showMain 后两帧；内存为启动完成、首次可见帧后的瞬间值。取正式采样中位数。',
    options: { runs: opts.runs, warmup: opts.warmup },
    environment: runs[0].info,
    summary,
    runs: runs.map((r) => ({ ...r, info: undefined })),
    warmups,
  };
  if (opts.out) {
    const outPath = path.resolve(process.cwd(), opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n');
    if (!opts.json) console.log('已写入 ' + outPath);
  }
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const env = runs[0].info;
    console.log('');
    console.log('环境：Electron ' + env.electron + ' / Chrome ' + env.chrome + ' / Node ' + env.node + ' / ' + env.platform + '-' + env.arch +
      ' / ' + env.logicalCpus + ' 逻辑核 / ' + env.totalMemMB + ' MB 内存');
    console.log('正式采样中位数（' + opts.runs + ' 次，预热 ' + opts.warmup + ' 次不计入）：');
    console.log('  启动至可交互 pv:booted : ' + summary.startupMs + ' ms（app ready ' + summary.appReadyMs + ', DOM ready ' + summary.domReadyMs + ', did-finish-load ' + summary.didFinishLoadMs + '）');
    console.log('  启动至主窗首次可见     : ' + summary.visibleMs + ' ms（showMain 后两帧）');
    console.log('  全进程 working set     : ' + summary.totalWorkingSetMB + ' MB（' + runs[0].memory.processCount + ' 个进程，主窗 renderer ' + summary.mainWindowWorkingSetMB + ' MB，悬浮球 ' + summary.ballWindowWorkingSetMB + ' MB）');
    console.log('  主进程 RSS             : ' + summary.mainRssMB + ' MB');
    console.log('  父进程观察到的总墙钟   : ' + summary.wallMs + ' ms');
    console.log('提示：性能数值受机器负载影响，请同机重复运行对比中位数；完整分阶段/各进程数据加 --json 或 --out 存档。');
  }
}
