/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.7.2：稳定性/可观测性 —— 真实 Electron 渲染进程崩溃后自动恢复、诊断日志落盘、防崩溃循环。
   全部等待都基于进程/页面事件（did-finish-load、pv:booted、render-process-gone）；超时仅作失败保护。 */
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir');
const { waitEvent, waitForMainWindow, waitForLoad, waitForBoot } = require('./_e2e-events');

const TEST_UD = tempDir('test-userdata-resilience');
process.env.PV_SYNC_DIR = tempPath('test-sync-iso-resilience-absent');
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 90000);

const mainMod = require('../src/main.js');
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS ' + name + (extra === undefined ? '' : ' ' + JSON.stringify(extra))); }
  else { failed++; console.log('FAIL ' + name + (extra === undefined ? '' : ' ' + JSON.stringify(extra))); }
}
function readEvents(logPath) {
  try {
    return fs.readFileSync(logPath, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
  } catch (_) { return []; }
}
function waitUntil(fn, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (fn()) return resolve(true);
      if (Date.now() - started >= timeoutMs) return resolve(false);
      setTimeout(tick, 20);
    };
    tick();
  });
}

app.whenReady().then(async () => {
  try {
    const mw = await waitForMainWindow(mainMod);
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    const wc = mw.webContents;
    await waitForLoad(wc);
    mainMod.showMain();
    await waitForBoot(wc);
    const diag = mainMod.getDiagnostics();
    const logPath = diag.logPath;
    check('DIAGNOSTICS_PATH_IS_LOCAL', path.normalize(logPath).startsWith(path.normalize(TEST_UD)) && logPath.endsWith(path.join('logs', 'diagnostics', 'diagnostics.log')), logPath);
    check('DIAGNOSTICS_INITIALIZED', fs.existsSync(logPath));
    await waitUntil(() => readEvents(logPath).some((e) => e.event === 'app-start'));
    const initial = readEvents(logPath);
    const start = initial.find((e) => e.event === 'app-start');
    check('APP_START_LOGGED', !!start && !!start.time && start.app === require('../package.json').version && typeof start.pid === 'number', start);
    check('LOG_HAS_NO_NETWORK_UPLOAD', !readEvents(logPath).some((e) => /upload|http|sendBeacon|fetch/i.test(e.event)));

    // 触发真实渲染进程崩溃：主进程应记录 render-process-gone 并自动 reload，页面重新 boot 后仍可用。
    const crash1 = new Promise((resolve) => wc.once('render-process-gone', (_e, details) => resolve(details)));
    const recoveredLoad = waitEvent(wc, 'did-finish-load', 30000, 'renderer recovery did-finish-load');
    wc.forcefullyCrashRenderer();
    const details1 = await crash1;
    check('RENDER_PROCESS_GONE_OBSERVED', !!details1 && details1.reason !== 'clean-exit', details1 && details1.reason);
    await recoveredLoad;
    await waitForBoot(wc, 30000);
    const afterFirst = await wc.executeJavaScript('({ booted: document.documentElement.dataset.pvBooted === "1", cards: document.querySelectorAll("#gallery .card").length, hasPv: !!(window.pv && window.pv.getDB), title: document.title })', true);
    check('RENDERER_AUTO_RECOVERED_BOOTED', afterFirst && afterFirst.booted === true, afterFirst);
    check('RENDERER_AUTO_RECOVERED_UI_USABLE', afterFirst && afterFirst.hasPv && afterFirst.cards > 0 && /PromptVault/.test(afterFirst.title), afterFirst);
    const afterCrashLogs = readEvents(logPath);
    const crashEntry = afterCrashLogs.find((e) => e.event === 'render-process-gone' && e.window === 'main');
    check('CRASH_LOGGED_JSON', !!crashEntry && crashEntry.reason === details1.reason && typeof crashEntry.pid === 'number', crashEntry);
    check('RECOVERY_SCHEDULED_LOGGED', afterCrashLogs.some((e) => e.event === 'renderer-reload-scheduled' && e.window === 'main'));

    // 30 秒内再次崩溃：只记录、不自动重载，避免损坏页面导致无限重启；测试最后手动 reload 恢复到可用界面。
    const crash2 = new Promise((resolve) => wc.once('render-process-gone', (_e, details) => resolve(details)));
    wc.forcefullyCrashRenderer();
    const details2 = await crash2;
    await waitUntil(() => readEvents(logPath).filter((e) => e.event === 'renderer-recovery-suppressed').length >= 1);
    const suppressed = readEvents(logPath).filter((e) => e.event === 'renderer-recovery-suppressed');
    check('SECOND_CRASH_SUPPRESSED_BY_COOLDOWN', details2 && suppressed.length === 1 && suppressed[0].window === 'main', suppressed);
    const countCrashEntries = readEvents(logPath).filter((e) => e.event === 'render-process-gone' && e.window === 'main').length;
    check('BOTH_CRASHES_LOGGED', countCrashEntries === 2, { countCrashEntries });

    const finalLoad = waitEvent(wc, 'did-finish-load', 30000, 'manual did-finish-load');
    wc.reload();
    await finalLoad;
    await waitForBoot(wc, 30000);
    const finalState = await wc.executeJavaScript('({ booted: document.documentElement.dataset.pvBooted === "1", cards: document.querySelectorAll("#gallery .card").length, hasPv: !!window.pv })', true);
    check('MANUAL_RELOAD_RECOVERED', finalState.booted && finalState.hasPv && finalState.cards > 0, finalState);
    const entries = readEvents(logPath);
    check('LOG_ALL_LINES_VALID_JSON', entries.length >= initial.length + 4 && entries.every((e) => typeof e.event === 'string' && typeof e.time === 'string'));
    check('LOG_ROTATION_DEFAULTS_PRESENT', diag.maxBytes === 1024 * 1024 && diag.maxFiles === 3, { maxBytes: diag.maxBytes, maxFiles: diag.maxFiles });
  } catch (err) {
    failed++;
    console.log('ERROR ' + String((err && err.stack) || err));
  }
  await new Promise((resolve) => process.stdout.write('RESULT passed=' + passed + ' failed=' + failed + '\nDONE\n', resolve));
  app.exit(failed ? 1 : 0);
});
