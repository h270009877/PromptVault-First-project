/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.3.11（稳固版）：
   A. 数据保险：首次落盘生成当日备份 backup/data-YYYYMMDD.json；旧备份超过 7 份自动清理；data.json 损坏时自动从最近备份恢复并留档 .corrupt 文件；界面给出恢复提示；连备份都没有时才退回种子数据
   B. 卡片小按钮可点击区域 28px（22px 视觉 + 3px 透明外扩伪元素）
   C. 更新说明：自检模式不弹窗但记录已读版本；调试接口可强制显示「已更新到 v当前版本」提示
   D. 全程无控制台报错 */
const { app } = require('electron');
const path = require('path');
const { tempDir } = require('./_testdir');
const fs = require('fs');

const TEST_UD = tempDir('test-v0311-ud');
const SYNC = tempDir('test-v0311-sync');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD); rm(SYNC);
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC;
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 180000);

const mainMod = require('../src/main.js');
const store = require('../src/store.js');
const PKG = require('../package.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
function dayStamp(d) {
  const x = d || new Date();
  return `${x.getFullYear()}${String(x.getMonth() + 1).padStart(2, '0')}${String(x.getDate()).padStart(2, '0')}`;
}

app.whenReady().then(async () => {
  let consoleErrors = [];
  try {
    await sleep(2200);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mw.webContents.on('console-message', (__ce) => { let level = !__ce ? 2 : (__ce.level === 'error' ? 3 : __ce.level === 'warning' ? 2 : __ce.level === 'info' ? 1 : (typeof __ce.level === 'number' ? __ce.level : 0)); let message = __ce && __ce.message !== undefined ? __ce.message : ''; if (level >= 2) consoleErrors.push(String(message)); });
    mainMod.showMain();
    await sleep(900);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1100);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    const waitFor = async (expr, ms = 6000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        if (await js(`(() => { try { return !!(${expr}); } catch (e) { return false; } })()`)) return true;
        await sleep(90);
      }
      return false;
    };
    await waitFor(`document.querySelectorAll('#gallery .card').length > 0`);
    const paths = store.getPaths();
    const today = dayStamp();
    const todayFile = path.join(paths.backup, `data-${today}.json`);

    /* ---------- C. 更新说明 ---------- */
    const cInfo = JSON.parse(await js(`JSON.stringify((() => {
      const prefs = JSON.parse(localStorage.getItem('pv_ui_prefs_v1') || '{}');
      return { selfTest: !!window.pv.selfTest, ver: window.__pvDebug.APP_VERSION, pkgVer: '', seen: prefs.lastSeenVersion || '', toast: ((document.getElementById('toast') || {}).textContent || '') };
    })())`));
    check('SELFTEST_FLAG_AND_VERSION', cInfo.selfTest === true && cInfo.ver === PKG.version && /^\d+\.\d+\.\d+$/.test(PKG.version), cInfo);
    check('WHATS_NEW_SUPPRESSED_IN_SELFTEST_BUT_MARKED_SEEN', cInfo.seen === PKG.version && !/已更新到 v/.test(cInfo.toast), { seen: cInfo.seen, toast: cInfo.toast.slice(0, 40) });
    const wn = JSON.parse(await js(`JSON.stringify((() => { const r = window.__pvDebug.showWhatsNew(true); const list = (window.__pvDebug.WHATS_NEW || {})[window.__pvDebug.APP_VERSION] || []; return { r, first: list[0] || '', toast: document.getElementById('toast').textContent }; })())`));
    check('WHATS_NEW_FORCE_SHOWS_TOAST', wn.r === true && wn.toast.indexOf('已更新到 v' + PKG.version) >= 0 && !!wn.first && wn.toast.indexOf(wn.first) >= 0, { toast: wn.toast.slice(0, 80), first: wn.first });
    const wnAgain = await js(`window.__pvDebug.showWhatsNew(false)`);
    check('WHATS_NEW_NOT_SHOWN_TWICE', wnAgain === false);

    /* ---------- B. 卡片小按钮命中区 28px ---------- */
    const hit = JSON.parse(await js(`JSON.stringify((() => {
      const btn = document.querySelector('#gallery .cover-ops > button');
      if (!btn) return { none: true };
      const cs = getComputedStyle(btn, '::after');
      const r = btn.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), afterContent: cs.content, inset: cs.inset || cs.top, pos: cs.position, count: document.querySelectorAll('#gallery .cover-ops > button').length };
    })())`));
    check('CARD_BTN_HIT_AREA_28', !hit.none && hit.w === 22 && hit.h === 22 && hit.afterContent && hit.afterContent !== 'none' && /-3px/.test(String(hit.inset || '')) && hit.pos === 'absolute', hit);

    /* ---------- A1. 当日备份已生成 ---------- */
    const todayOk = fs.existsSync(todayFile);
    let todayDoc = null;
    try { todayDoc = JSON.parse(fs.readFileSync(todayFile, 'utf8')); } catch (_) {}
    check('BACKUP_TODAY_CREATED', todayOk && !!todayDoc && Array.isArray(todayDoc.lines) && todayDoc.lines.length === 5, { file: `data-${today}.json`, lines: todayDoc && todayDoc.lines && todayDoc.lines.length });

    /* ---------- A2. 超过 7 份自动清理 ---------- */
    const fakeDays = ['20260101', '20260102', '20260103', '20260104', '20260105', '20260106', '20260107', '20260108', '20260109'];
    fakeDays.forEach((d) => fs.writeFileSync(path.join(paths.backup, `data-${d}.json`), JSON.stringify(todayDoc), 'utf8'));
    const beforePrune = fs.readdirSync(paths.backup).filter((f) => /^data-\d{8}\.json$/.test(f)).length;
    // 触发一次真实写入
    const firstId = store.publicDB().lines[0].id;
    store.setStar(firstId, !store.publicDB().lines[0].starred);
    const afterFiles = fs.readdirSync(paths.backup).filter((f) => /^data-\d{8}\.json$/.test(f)).sort();
    check('BACKUP_PRUNE_KEEPS_7', beforePrune === 10 && afterFiles.length === 7 && afterFiles.includes(`data-${today}.json`) && !afterFiles.includes('data-20260101.json') && !afterFiles.includes('data-20260102.json') && afterFiles.includes('data-20260109.json'), { beforePrune, after: afterFiles });

    /* ---------- A3. data.json 损坏 → 自动从备份恢复（主进程 store 层） ---------- */
    const linesBefore = store.publicDB().lines.length;
    const backupDoc = JSON.parse(fs.readFileSync(todayFile, 'utf8'));
    fs.writeFileSync(paths.db, '{ 这不是合法的 JSON ]]]', 'utf8');
    store.init(); // 重新走一遍启动加载：应当回退到备份
    const afterRestore = store.publicDB();
    const corruptFiles = fs.readdirSync(paths.root).filter((f) => /^data\.json\.corrupt-/.test(f));
    check('CORRUPT_RESTORES_FROM_BACKUP', afterRestore.lines.length === linesBefore && afterRestore.lines.length === backupDoc.lines.length && afterRestore.notice && afterRestore.notice.type === 'restored' && new RegExp(`^data-\\d{8}\\.json$`).test(afterRestore.notice.file || ''), { lines: afterRestore.lines.length, notice: afterRestore.notice, corruptFiles: corruptFiles.length });
    check('CORRUPT_ORIGINAL_KEPT_ASIDE', corruptFiles.length >= 1);
    // 恢复后磁盘上的 data.json 应当已被重新写成合法 JSON
    let dbOkAfter = false;
    try { dbOkAfter = Array.isArray(JSON.parse(fs.readFileSync(paths.db, 'utf8')).lines); } catch (_) {}
    check('RESTORED_DB_REWRITTEN', dbOkAfter);

    /* ---------- A4. 界面给出恢复提示（重载界面走一次 boot） ---------- */
    // 上面 store.init() 之后 startupNotice 仍保留，重载渲染层后 getDB 会带上 notice
    mw.webContents.reload();
    await sleep(1400);
    await waitFor(`document.querySelectorAll('#gallery .card').length > 0`);
    const toastAfterReload = await js(`((document.getElementById('toast') || {}).textContent || '')`);
    check('RENDERER_SHOWS_RESTORE_NOTICE', /已自动从每日备份恢复/.test(toastAfterReload) && /\.corrupt/.test(toastAfterReload), toastAfterReload.slice(0, 100));

    /* ---------- A5. 没有任何备份时才退回种子数据 ---------- */
    fs.readdirSync(paths.backup).forEach((f) => { try { fs.unlinkSync(path.join(paths.backup, f)); } catch (_) {} });
    fs.writeFileSync(paths.db, '<<<broken>>>', 'utf8');
    store.init();
    const seeded = store.publicDB();
    check('NO_BACKUP_FALLBACK_SEED', seeded.lines.length === 5 && seeded.notice === null, { lines: seeded.lines.length, notice: seeded.notice });

    /* ---------- D. 无控制台报错 ---------- */
    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));
  } catch (e) {
    failed++;
    console.log('FAIL EXCEPTION', String(e && e.stack || e));
  }
  console.log(`RESULT passed=${passed} failed=${failed}`);
  app.exit(failed ? 1 : 0);
});
