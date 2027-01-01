/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.6.1：顶栏「帮助」按钮 + 离线内置操作手册独立窗口
   覆盖：
   A. 顶栏按钮：位置在标题栏右侧、带图标与「帮助」文字、不压邻按钮；preload 暴露 openHelp
   B. 手册文件：docs/PromptVault-操作手册.html 存在、版本号与 package.json 一致、15 章目录、CSP 禁止联网、无脚本
   C. 点击打开：独立窗口（非模态）加载手册文件，标题 / 章节 / 目录齐全，关掉不影响主界面
   D. 安全隔离：手册窗口无 preload（拿不到 window.pv / require / process）、不能跳去外部网址、只能停在手册页
   E. 复用窗口：重复点「帮助」/ 再调 openHelp 只把已有窗口提到最前，不会多开；关闭后再点会重新打开
   F. 异常路径：手册文件缺失时返回 { ok:false, error }，不弹空白窗口
   所有数据都在系统临时目录里（tools/_testdir），不碰真实数据目录。 */
const { readAppSource } = require('./source-bundles');
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const PKG = require('../package.json');

const ROOT = path.join(__dirname, '..');
const TEST_UD = tempDir('test-v061-ud');
const SYNC = tempDir('test-v061-sync');
const HELP_FILE = path.join(ROOT, 'docs', 'PromptVault-操作手册.html');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD); rm(SYNC);
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC;
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 300000);

const mainMod = require('../src/main.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
async function shoot(win, name, rect) {
  for (let i = 0; i < 6; i++) {
    try {
      const img = await win.webContents.capturePage(rect ? rect(win) : undefined);
      fs.writeFileSync(path.join(ROOT, 'preview', name), img.toPNG());
      console.log('shot', name, JSON.stringify(img.getSize()));
      return;
    } catch (e) {
      if (i === 5) { console.log('shot-skip', name, (e && e.message) || e); return; }
      await sleep(320);
    }
  }
}

app.whenReady().then(async () => {
  try {
    // ---------- A/B 静态检查（不依赖界面） ----------
    const srcMain = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
    const srcApp = readAppSource();
    const srcHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
    const srcPre = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
    const manual = fs.existsSync(HELP_FILE) ? fs.readFileSync(HELP_FILE, 'utf8') : '';
    check('VERSION_SYNCED',
      /^\d+\.\d+\.\d+$/.test(PKG.version) && srcApp.includes("const APP_VERSION = '" + PKG.version + "'")
      && srcApp.includes("'" + PKG.version + "': [") && srcHtml.includes('提示词库 v' + PKG.version),
      { pkg: PKG.version });
    check('MANUAL_BUNDLED_IN_BUILD',
      Array.isArray(PKG.build.files) && PKG.build.files.indexOf('docs/PromptVault-操作手册.html') >= 0
      && srcMain.includes("'PromptVault-操作手册.html'") && srcMain.includes('docs'),
      { files: PKG.build.files.filter((f) => /docs|manual/i.test(f)) });
    check('MANUAL_FILE_OK',
      manual.length > 15000 && manual.includes('操作手册 v' + PKG.version)
      && (manual.match(/<h2 id="s\d+"/g) || []).length === 15 && (manual.match(/<nav class="toc"/g) || []).length === 1,
      { bytes: Buffer.byteLength(manual), h2: (manual.match(/<h2 id="s\d+"/g) || []).length });
    // v0.6.2：手册正文会以纯文字形式写开发者主页 https://github.com/h270009877/（不可点、不加载任何外部资源），
    // 所以这里改为断言「不加载外部资源」：无脚本 / 无外链 <a href> / 无外链图片样式 / 自带 CSP 兜底
    check('MANUAL_OFFLINE_AND_SAFE',
      /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">/.test(manual)
      && !/<script/i.test(manual) && !/<link\b/i.test(manual) && !/<img\b/i.test(manual)
      && !/<a\b[^>]*href="https?:/i.test(manual) && !/\bsrc\s*=\s*["']?https?:/i.test(manual)
      && !/url\(\s*["']?https?:/i.test(manual) && !/@import/i.test(manual),
      { csp: /default-src 'none'/.test(manual), script: /<script/i.test(manual), extHref: /<a\b[^>]*href="https?:/i.test(manual), textUrls: (manual.match(/https?:\/\//g) || []).length });
    check('PRELOAD_EXPOSES_OPENHELP', /openHelp:\s*\(\)\s*=>\s*invoke\('app:help'\)/.test(srcPre) && srcMain.includes("'app:help'"));

    // ---------- 等主窗口就绪 ----------
    await sleep(1700);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mainMod.showMain();
    await sleep(500);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    async function waitFor(expr, timeout = 7000) {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        try { const v = await js(expr); if (v) return v; } catch (_) { /* 页面重绘间隙忽略 */ }
        await sleep(130);
      }
      return false;
    }
    const ready = await waitFor(`!!document.querySelector('#btnHelp') && typeof window.pv.openHelp === 'function'`);
    check('MAIN_READY_WITH_HELP_API', !!ready, { openHelp: await js(`typeof window.pv.openHelp`) });

    // ---------- A. 顶栏按钮 ----------
    const btn = JSON.parse(await js(`JSON.stringify((() => {
      const b = document.querySelector('#btnHelp');
      const tb = b && b.closest('.titlebar');
      const r = b ? b.getBoundingClientRect() : null;
      const next = document.querySelector('#btnHotkeys');
      const nr = next ? next.getBoundingClientRect() : null;
      const cs = b ? getComputedStyle(b) : null;
      return {
        exists: !!b, inTitlebar: !!tb, inRight: !!(b && b.closest('.tb-right')),
        text: b ? b.textContent.trim() : '', title: b ? b.getAttribute('title') : '',
        hasSvg: !!(b && b.querySelector('svg')), w: r ? Math.round(r.width) : 0, h: r ? Math.round(r.height) : 0,
        top: r ? r.top : 0, right: r ? r.right : 0, nextLeft: nr ? nr.left : 0,
        visible: !!b && r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden',
        fontSize: cs ? cs.fontSize : '', tag: b ? b.tagName : '',
      };
    })())`));
    check('TOPBAR_HELP_BUTTON_PRESENT',
      btn.exists && btn.inTitlebar && btn.inRight && btn.tag === 'BUTTON' && btn.text === '帮助' && btn.hasSvg
      && btn.visible && btn.title.indexOf('操作手册') >= 0,
      { text: btn.text, w: btn.w, h: btn.h, title: btn.title });
    check('TOPBAR_HELP_LAYOUT_NO_OVERLAP',
      btn.w >= 44 && btn.w <= 90 && btn.h >= 26 && btn.h <= 32 && btn.right <= btn.nextLeft - 2 && btn.top >= 0,
      { w: btn.w, h: btn.h, right: btn.right, nextLeft: btn.nextLeft });
    check('TOPBAR_HELP_LEFT_OF_HOTKEYS', await js(`(() => { const a = document.querySelector('#btnHelp'), b = document.querySelector('#btnHotkeys'); return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); })()`));

    // ---------- C. 点击「帮助」打开独立窗口 ----------
    const beforeWin = mainMod.getHelpWin();
    await js(`document.querySelector('#btnHelp').click()`);
    let hw = null;
    for (let i = 0; i < 70; i++) {
      hw = mainMod.getHelpWin();
      if (hw && !hw.isDestroyed() && hw.webContents.getURL()) break;
      await sleep(140);
    }
    check('CLICK_OPENS_HELP_WINDOW', !!hw && hw instanceof BrowserWindow && !hw.isDestroyed() && beforeWin === null,
      { title: hw ? hw.webContents.getTitle() : null });
    if (hw && !hw.isDestroyed()) {
      await sleep(500);
      const info = JSON.parse(await hw.webContents.executeJavaScript(`JSON.stringify((() => {
        const toc = document.querySelectorAll('.toc a');
        const h2 = document.querySelectorAll('h2');
        const hero = document.querySelector('.hero');
        return {
          title: document.title, toc: toc.length, h2: h2.length,
          hero: hero ? hero.textContent.replace(/\\s+/g, ' ').trim().slice(0, 80) : '',
          tip: Array.from(document.querySelectorAll('.tip')).map((el) => el.textContent).find((t) => t.indexOf('帮助') >= 0 && t.indexOf('操作手册') >= 0) || '',
          scripts: document.querySelectorAll('script').length,
          links: Array.from(document.querySelectorAll('a[href]')).map((a) => a.getAttribute('href')).filter((h) => !h.startsWith('#')).length,
          requireType: typeof require, pvType: typeof window.pv, processType: typeof process,
          csp: (document.querySelector('meta[http-equiv="Content-Security-Policy"]') || {}).content || '',
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      })())`, true));
      const decodedUrl = decodeURIComponent(hw.webContents.getURL());
      check('HELP_WINDOW_LOADS_LIBRARY_MANUAL',
        info.title.indexOf('操作手册') >= 0 && info.title.indexOf('v' + PKG.version) >= 0
        && decodedUrl.startsWith('file://') && decodedUrl.replace(/\//g, '\\').toLowerCase().indexOf('docs\\promptvault-操作手册.html') >= 0 && decodedUrl.indexOf('#') < 0,
        { url: decodedUrl.slice(-64) });
      check('HELP_WINDOW_RENDERS_ALL_CHAPTERS',
        info.toc === 15 && info.h2 === 15 && info.hero.indexOf('v' + PKG.version) >= 0 && info.tip.indexOf('帮助') >= 0 && info.overflowX === false,
        { toc: info.toc, h2: info.h2, overflowX: info.overflowX });
      check('HELP_WINDOW_STRICT_SANDBOX',
        info.requireType === 'undefined' && info.pvType === 'undefined' && info.processType === 'undefined' && info.scripts === 0 && info.links === 0 && info.csp.indexOf("default-src 'none'") >= 0,
        { requireType: info.requireType, pvType: info.pvType, processType: info.processType, scripts: info.scripts, csp: info.csp.slice(0, 30) });
      let notModal = false;
      try { notModal = typeof hw.isModal === 'function' && hw.isModal() === false; } catch (_) { notModal = false; }
      let visible = hw.isVisible() === true; // 等窗口真正显示（ready-to-show → show），机器慢时多给 2 秒
      for (let i = 0; i < 20 && !visible; i++) { await sleep(120); visible = hw.isVisible() === true; }
      check('HELP_WINDOW_VISIBLE_NOT_MODAL', visible && notModal);

      // 截图（手册窗口首屏 + 主窗口顶栏）—— 在滚动 / 跳转之前拍
      await shoot(hw, 'v0.6.1-01-help-window.png');
      await shoot(mw, 'v0.6.1-02-main-topbar.png', (w) => ({ x: 0, y: 0, width: w.getContentSize()[0], height: 56 }));

      // 目录锚点跳转（同页 hash）应该正常工作
      await hw.webContents.executeJavaScript(`document.querySelector('.toc a[href="#s7"]').click()`, true);
      await sleep(260);
      const hash7 = await hw.webContents.executeJavaScript(`location.hash`, true);
      check('HELP_TOC_ANCHOR_NAVIGATION', hash7 === '#s7', { hash: hash7 });

      // 外部网址必须被守卫拦下（手册窗口只能停在手册页）
      await hw.webContents.executeJavaScript(`location.href = 'https://example.com/'`, true).catch(() => {});
      await sleep(600);
      const urlAfter = hw.webContents.getURL();
      check('HELP_WINDOW_BLOCKS_EXTERNAL_NAV', decodeURIComponent(urlAfter).indexOf('PromptVault-操作手册.html') >= 0 && !/^https?:/i.test(urlAfter), { url: urlAfter.slice(-48) });

      // ---------- E. 重复点击不多开 ----------
      const id1 = hw.id;
      const again = await js(`window.pv.openHelp()`);
      check('SECOND_CALL_REUSES_WINDOW', again && again.ok === true && again.focused === true && mainMod.getHelpWin() && mainMod.getHelpWin().id === id1,
        { again, windows: BrowserWindow.getAllWindows().map((w) => ({ id: w.id, title: w.getTitle() })) });
      await js(`document.querySelector('#btnHelp').click()`);
      await sleep(500);
      const helpWins = BrowserWindow.getAllWindows().filter((w) => /操作手册/.test(w.getTitle() || '') || (() => { try { return decodeURIComponent(w.webContents.getURL()).indexOf('PromptVault-操作手册.html') >= 0; } catch (_) { return false; } })());
      check('REPEAT_CLICK_KEEPS_ONE_WINDOW', helpWins.length === 1 && mainMod.getHelpWin() && mainMod.getHelpWin().id === id1, { n: helpWins.length });
      // 主界面在手册打开期间保持可用（按钮已恢复可点）
      check('MAIN_BUTTON_REENABLED', await js(`document.querySelector('#btnHelp').disabled === false && !!document.body`));

      // 关闭手册窗口 → 主界面不受影响；再点会重新打开一个新窗口
      await new Promise((res) => { hw.once('closed', res); hw.close(); setTimeout(res, 1500); });
      await sleep(350);
      check('CLOSE_HELP_LEAVES_MAIN_ALIVE', mainMod.getHelpWin() === null && !mw.isDestroyed() && await js(`document.querySelectorAll('#gallery .card').length >= 0`));
      await js(`document.querySelector('#btnHelp').click()`);
      let hw2 = null;
      for (let i = 0; i < 60; i++) {
        hw2 = mainMod.getHelpWin();
        if (hw2 && !hw2.isDestroyed() && hw2.webContents.getURL()) break;
        await sleep(140);
      }
      check('REOPEN_AFTER_CLOSE_NEW_WINDOW', !!hw2 && !hw2.isDestroyed() && hw2.id !== id1 && decodeURIComponent(hw2.webContents.getURL()).indexOf('PromptVault-操作手册.html') >= 0,
        { id1, id2: hw2 ? hw2.id : null });
      if (hw2 && !hw2.isDestroyed()) {
        await new Promise((res) => { hw2.once('closed', res); hw2.close(); setTimeout(res, 1500); });
        await sleep(350);
      }
    }

    // ---------- F. 手册缺失：返回失败、不弹空白窗 ----------
    const origExists = fs.existsSync;
    let missing = null;
    try {
      fs.existsSync = (p) => (String(p).indexOf('PromptVault-操作手册.html') >= 0 ? false : origExists(p));
      missing = await js(`window.pv.openHelp()`);
    } finally {
      fs.existsSync = origExists;
    }
    check('MISSING_MANUAL_RETURNS_ERROR', !!missing && missing.ok === false && /找不到操作手册/.test(String(missing.error || '')) && mainMod.getHelpWin() === null,
      missing);

    // 收尾：关掉窗口
    try { if (mainMod.getHelpWin()) mainMod.getHelpWin().destroy(); } catch (_) {}
    console.log(`DONE pass=${passed} fail=${failed}`);
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.log('ERROR', e && e.stack ? e.stack : e);
    app.exit(1);
  }
});
