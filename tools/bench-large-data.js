#!/usr/bin/env node
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/*
 * PromptVault 大数据量启动 / 内存基准（手动测试用，不参与全量自检）
 *
 *   node tools/bench-large-data.js
 *   node tools/bench-large-data.js --lines 500 --rounds 2 --runs 3 --warmup 1
 *   node tools/bench-large-data.js --json
 *   node tools/bench-large-data.js --out docs/benchmarks/large-data.json
 *
 * 在系统临时目录生成一个隔离的 legacy 数据库（默认 500 个素材包 × 每包 2 轮 = 1000 轮 / 1000 张图），
 * 由全新 Electron 进程按真实启动流程读取：第一次（预热）完成旧库到分包结构的迁移，之后每次都是
 * 独立进程读取同一份已迁移数据。绝不读写真实 PromptVault-data，不联网、不同步，结束后清理临时目录。
 *
 * 指标：startupMs / visibleMs / 分进程内存（与 bench-startup.js 同口径）；data 为实际载入规模；
 * loadAllMs 为在主窗口通过「加载更多」把全部卡片渲染进 DOM 的耗时，allCards / afterLoadAll* 为结果。
 * 性能数值只是本机基线，不是硬性门槛；请同机多次运行取中位数对比。
 */
'use strict';

const isWorker = !!process.versions.electron && process.argv.includes('--worker');
if (isWorker) {
  runWorker().catch((err) => {
    console.error('BENCH_LARGE_ERROR ' + String((err && err.stack) || err));
    try { require('electron').app.exit(1); } catch (_) { process.exit(1); }
  });
} else {
  main().catch((err) => { console.error('BENCH_LARGE_FAILED ' + String((err && err.stack) || err)); process.exitCode = 1; });
}

/* ------------------------------ Electron worker ------------------------------ */
async function runWorker() {
  const { app } = require('electron');
  const os = require('os');
  const path = require('path');
  const fs = require('fs');
  const { waitForMainWindow, waitForLoad, waitForBoot, nextPaint } = require('./_e2e-events');
  const dataArg = process.argv.indexOf('--data');
  const dataDir = dataArg >= 0 ? process.argv[dataArg + 1] : '';
  if (!dataDir || !fs.existsSync(path.join(dataDir, 'data.json'))) throw new Error('缺少 --data 隔离数据目录');

  const PROCESS_START_WALL = Date.now() - process.uptime() * 1000;
  const sinceProcessStart = () => Math.round((Date.now() - PROCESS_START_WALL) * 10) / 10;
  const guard = setTimeout(() => { console.error('BENCH_LARGE_ERROR worker timeout (180000ms)'); app.exit(3); }, 180000);
  guard.unref?.();

  app.setPath('userData', dataDir);
  process.env.PV_SYNC_DIR = dataDir + '-sync-absent';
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
  const startupMs = sinceProcessStart();
  const ready = await wc.executeJavaScript('({ ready: document.documentElement.dataset.pvBooted === "1", title: document.title })', true);
  if (!ready || ready.ready !== true) throw new Error('BOOT_MARKER_MISSING');
  mainMod.showMain();
  await nextPaint(wc);
  const visibleMs = sinceProcessStart();

  const kbToMB = (kb) => Math.round((Number(kb) || 0) / 1024 * 10) / 10;
  const memoryNow = () => {
    const metrics = app.getAppMetrics();
    let total = 0;
    const processes = [];
    for (const m of metrics) {
      const mem = m.memory || {};
      const ws = kbToMB(mem.workingSetSize);
      total += ws;
      processes.push({ pid: m.pid, type: m.type, serviceName: m.serviceName || '', workingSetMB: ws, peakWorkingSetMB: kbToMB(mem.peakWorkingSetSize), privateMB: kbToMB(mem.privateBytes) });
    }
    const mu = process.memoryUsage();
    return {
      totalWorkingSetMB: Math.round(total * 10) / 10, processCount: processes.length,
      mainRssMB: Math.round(mu.rss / 1048576 * 10) / 10, mainHeapUsedMB: Math.round(mu.heapUsed / 1048576 * 10) / 10,
      processes,
    };
  };
  const memory = memoryNow();
  const data = await wc.executeJavaScript(`(async () => {
    const db = await window.pv.getDB();
    return {
      lines: db.lines.length, rounds: db.rounds.length, assets: db.assets.length,
      cardsInitial: document.querySelectorAll('#gallery .card').length,
      hasLoadMore: !!document.querySelector('#galleryMore button'),
    };
  })()`, true);
  // 用真实按钮事件逐页加载到全部卡片，测量大数据量交互与加载全部 DOM 后的常驻内存。
  const loaded = await wc.executeJavaScript(`(async () => {
    const t0 = performance.now();
    let clicks = 0;
    while (clicks < 10000) {
      const b = document.querySelector('#galleryMore button');
      if (!b) break;
      b.click(); clicks++;
      await new Promise((r) => requestAnimationFrame(() => r()));
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    return { loadAllMs: Math.round(performance.now() - t0), clicks, allCards: document.querySelectorAll('#gallery .card').length };
  })()`, true);
  const memoryAfterLoadAll = memoryNow();

  const result = {
    ok: true, startupMs, visibleMs, appReadyMs, domReadyMs, didFinishLoadMs,
    memory, memoryAfterLoadAll,
    data: { ...data, ...loaded },
    info: {
      appVersion: require('../package.json').version, electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node,
      platform: process.platform, arch: process.arch, cpu: (os.cpus()[0] && os.cpus()[0].model) || '', logicalCpus: os.cpus().length, totalMemMB: Math.round(os.totalmem() / 1048576), readyTitle: ready.title,
    },
  };
  clearTimeout(guard);
  await new Promise((resolve) => process.stdout.write('BENCH_LARGE_RESULT ' + JSON.stringify(result) + '\n', resolve));
  app.exit(0);
}

/* --------------------------------- Node 调度 --------------------------------- */
function parseArgs(argv) {
  const opts = { lines: 500, rounds: 2, runs: 3, warmup: 1, json: false, out: '', keep: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => { const v = argv[++i]; if (v === undefined) throw new Error('缺少参数值: ' + a); return v; };
    if (a === '--lines') opts.lines = Number(value());
    else if (a.startsWith('--lines=')) opts.lines = Number(a.slice(8));
    else if (a === '--rounds') opts.rounds = Number(value());
    else if (a.startsWith('--rounds=')) opts.rounds = Number(a.slice(9));
    else if (a === '--runs') opts.runs = Number(value());
    else if (a.startsWith('--runs=')) opts.runs = Number(a.slice(7));
    else if (a === '--warmup') opts.warmup = Number(value());
    else if (a.startsWith('--warmup=')) opts.warmup = Number(a.slice(9));
    else if (a === '--json') opts.json = true;
    else if (a === '--out') opts.out = value();
    else if (a.startsWith('--out=')) opts.out = a.slice(6);
    else if (a === '--keep') opts.keep = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error('未知参数: ' + a);
  }
  if (!Number.isInteger(opts.lines) || opts.lines < 1 || opts.lines > 5000) throw new Error('--lines 需为 1..5000 的整数');
  if (!Number.isInteger(opts.rounds) || opts.rounds < 1 || opts.rounds > 10) throw new Error('--rounds 需为 1..10 的整数');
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

/** 生成 legacy 整库 fixture（只写系统临时目录）；bootstrap 第一次启动会把它迁移为 v5 分包结构。 */
function makeFixture(lines, roundsPerLine) {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const crypto = require('crypto');
  const dir = path.join(os.tmpdir(), 'pv-bench-large-' + process.pid + '-' + Date.now());
  const images = path.join(dir, 'assets', 'images');
  fs.mkdirSync(images, { recursive: true });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const t0 = Date.UTC(2026, 0, 1);
  const titleWords = ['不锈钢电水壶', '便携榨汁杯', '空气炸锅', '无线吸尘器', '香薰加湿器'];
  const linesArr = [], rounds = [], assets = [];
  for (let i = 0; i < lines; i++) {
    const lid = 'bl' + String(i + 1).padStart(5, '0');
    const t = new Date(t0 + i * 60000).toISOString();
    const tags = ['批量', '场景' + (i % 12), '卖点' + (i % 8)];
    linesArr.push({
      id: lid, title: titleWords[i % titleWords.length] + ' 第' + (i + 1) + '款', folder: ['电商主图', '产品摄影', '场景图', '海报', '社媒配图'][i % 5],
      tags, starred: i % 17 === 0, uses: i % 9, adopt: i % 3 === 0, rating: i % 5,
      vars: { '主体': titleWords[i % titleWords.length], '风格': '电商主图', '光线': i % 2 ? '暖光' : '自然光' },
      created_at: t, updated_at: t,
    });
    for (let r = 0; r < roundsPerLine; r++) {
      const rid = 'br' + String(i + 1).padStart(5, '0') + '_' + (r + 1);
      const aid = 'ba' + String(i + 1).padStart(5, '0') + '_' + (r + 1);
      const bucket = crypto.createHash('md5').update(aid).digest('hex').slice(0, 2);
      const file = path.join(images, bucket, aid + '.png');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, png);
      assets.push({ id: aid, name: aid + '.png', file, thumb: '', hash: crypto.createHash('sha256').update(aid).digest('hex').slice(0, 16), w: 1, h: 1, source: 'bulk', created_at: t });
      rounds.push({
        id: rid, line_id: lid, n: r + 1, parent_id: null, kind: 'base', status: 'done', verdict: '待定', model: 'jimeng', paramsText: '--ar 3:4 --v 7', seed: 100000 + i, ar: '3:4',
        note: '大数据基准样本 ' + (i + 1) + '-' + (r + 1),
        pos: '电商主图，' + titleWords[i % titleWords.length] + '，清晰主体，柔和棚拍光，干净背景，高级质感，细节丰富，商业摄影，8K',
        neg: '模糊，噪点，畸形，水印，文字，低质量',
        slots: { ref: null, refs: [], product: null, output: aid, outputs: [aid] }, extraText: '', extraFiles: [], sourceUrl: '',
        created_at: t, updated_at: t,
      });
    }
  }
  const db = { version: 4, lines: linesArr, rounds, assets, inbox: [], shares: [], trash: [] };
  fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify(db));
  return { dir, files: assets.length };
}

function spawnRun(electronExe, root, dataDir) {
  const { spawn } = require('child_process');
  const path = require('path');
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const started = Date.now();
    // PV_BENCH_LARGE_ELECTRON_FLAGS 只供基准实验（例如 --disable-gpu）对比 Chromium 启动开关，不写入报告。
    const extraFlags = String(process.env.PV_BENCH_LARGE_ELECTRON_FLAGS || '').split(/\s+/).filter(Boolean);
    const child = spawn(electronExe, [...extraFlags, path.join(__dirname, 'bench-large-data.js'), '--worker', '--data', dataDir], { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', result = null, wallMs = null, killed = false;
    const timer = setTimeout(() => { killed = true; try { child.kill(); } catch (_) {} }, 240000);
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      if (result) return;
      for (const line of stdout.split(/\r?\n/)) {
        if (!line.startsWith('BENCH_LARGE_RESULT ')) continue;
        try { result = JSON.parse(line.slice('BENCH_LARGE_RESULT '.length)); wallMs = Date.now() - started; break; } catch (_) {}
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.on('error', (err) => { clearTimeout(timer); reject(new Error('无法启动 Electron: ' + err.message)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (killed) return reject(new Error('Electron 子进程超时被终止'));
      if (code !== 0 || !result || !result.ok) return reject(new Error('大数据基准子进程失败（exit ' + code + '）\n' + (stderr || stdout || '').trim().split(/\r?\n/).slice(-14).join('\n')));
      result.wallMs = wallMs;
      resolve(result);
    });
  });
}

async function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (err) {
    console.error(String(err.message));
    console.error('用法: node tools/bench-large-data.js [--lines 500] [--rounds 2] [--runs 3] [--warmup 1] [--json] [--out 文件] [--keep]');
    process.exitCode = 2;
    return;
  }
  if (opts.help) { console.log('用法: node tools/bench-large-data.js [--lines 500] [--rounds 2] [--runs 3] [--warmup 1] [--json] [--out 文件] [--keep]'); return; }
  const fs = require('fs'), path = require('path');
  const root = path.resolve(__dirname, '..');
  const electronExe = require('electron');
  if (typeof electronExe !== 'string') throw new Error('require("electron") 未返回可执行文件路径；请用 Node 运行本脚本');
  if (!process.stdout.isTTY) { /* 后台运行也正常 */ }
  const fixture = makeFixture(opts.lines, opts.rounds);
  if (!opts.json) console.log('PromptVault 大数据量基准：' + opts.lines + ' 个素材包 × ' + opts.rounds + ' 轮 = ' + (opts.lines * opts.rounds) + ' 轮 / ' + fixture.files + ' 张图；预热 ' + opts.warmup + ' 次 + 采样 ' + opts.runs + ' 次（隔离临时数据 ' + fixture.dir + '）…');
  try {
    const total = opts.warmup + opts.runs;
    const warmups = [], runs = [];
    for (let i = 0; i < total; i++) {
      const isWarm = i < opts.warmup;
      const r = await spawnRun(electronExe, root, fixture.dir);
      (isWarm ? warmups : runs).push(r);
      if (!opts.json) console.log((isWarm ? '[预热] ' : '[' + (i - opts.warmup + 1) + '/' + opts.runs + '] ') + 'startup=' + r.startupMs + 'ms visible=' + r.visibleMs + 'ms loadAll=' + r.data.loadAllMs + 'ms cards=' + r.data.allCards + ' mainRss=' + r.memory.mainRssMB + 'MB totalWS=' + r.memory.totalWorkingSetMB + 'MB afterLoadAllWS=' + r.memoryAfterLoadAll.totalWorkingSetMB + 'MB');
    }
    if (!runs.length) throw new Error('没有正式采样');
    const pick = (fn) => runs.map(fn);
    const summary = {
      startupMs: median(pick((r) => r.startupMs)), visibleMs: median(pick((r) => r.visibleMs)), appReadyMs: median(pick((r) => r.appReadyMs)), domReadyMs: median(pick((r) => r.domReadyMs)), didFinishLoadMs: median(pick((r) => r.didFinishLoadMs)), wallMs: median(pick((r) => r.wallMs)),
      loadAllMs: median(pick((r) => r.data.loadAllMs)),
      totalWorkingSetMB: median(pick((r) => r.memory.totalWorkingSetMB)), mainRssMB: median(pick((r) => r.memory.mainRssMB)), mainWindowWorkingSetMB: median(pick((r) => r.memory.mainWindowWorkingSetMB || 0)),
      afterLoadAllTotalWorkingSetMB: median(pick((r) => r.memoryAfterLoadAll.totalWorkingSetMB)), afterLoadAllMainRssMB: median(pick((r) => r.memoryAfterLoadAll.mainRssMB)),
    };
    const report = {
      generatedAt: new Date().toISOString(), script: 'tools/bench-large-data.js',
      note: '本机大数据量基线；启动与内存口径同 bench-startup.js；fixture 为 legacy 整库，首次预热会迁移为 v5 分包结构；正式采样均从同一份已迁移数据新启独立 Electron 进程。数值只作同机趋势对比。',
      options: { lines: opts.lines, roundsPerLine: opts.rounds, expectedRounds: opts.lines * opts.rounds, runs: opts.runs, warmup: opts.warmup },
      environment: runs[0].info, summary, runs: runs.map((r) => ({ ...r, info: undefined })), warmups,
    };
    if (opts.out) { const outPath = path.resolve(process.cwd(), opts.out); fs.mkdirSync(path.dirname(outPath), { recursive: true }); fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n'); if (!opts.json) console.log('已写入 ' + outPath); }
    if (opts.json) console.log(JSON.stringify(report, null, 2));
    else {
      const env = runs[0].info;
      console.log(''); console.log('环境：' + env.appVersion + ' / Electron ' + env.electron + ' / Chrome ' + env.chrome + ' / Node ' + env.node + ' / ' + env.platform + '-' + env.arch + ' / ' + env.logicalCpus + ' 逻辑核 / ' + env.totalMemMB + ' MB 内存');
      console.log('实际规模：' + runs[0].data.lines + ' 包 / ' + runs[0].data.rounds + ' 轮 / ' + runs[0].data.assets + ' 张图；初始 ' + runs[0].data.cardsInitial + ' 张卡片，加载更多 ' + runs[0].data.clicks + ' 次 → ' + runs[0].data.allCards + ' 张');
      console.log('正式采样中位数（' + opts.runs + ' 次）：startup ' + summary.startupMs + ' ms（app ready ' + summary.appReadyMs + ', DOM ready ' + summary.domReadyMs + '），visible ' + summary.visibleMs + ' ms');
      console.log('  初始化后：全进程 working set ' + summary.totalWorkingSetMB + ' MB，主进程 RSS ' + summary.mainRssMB + ' MB');
      console.log('  加载全部卡片 ' + summary.loadAllMs + ' ms，之后全进程 working set ' + summary.afterLoadAllTotalWorkingSetMB + ' MB');
      console.log('提示：请同机重复运行取中位数；完整每次数据加 --json 或 --out。');
    }
  } finally {
    if (!opts.keep) { try { fs.rmSync(fixture.dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }); } catch (_) {} }
    else if (!opts.json) console.log('保留隔离临时数据：' + fixture.dir);
  }
}
