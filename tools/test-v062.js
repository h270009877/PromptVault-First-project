/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.6.2：开发者信息（jimmy-白石 / https://github.com/h270009877/）在 6 处落地
   A. 静态署名：package.json（author + build.copyright）、LICENSE、README、源码 SPDX 头、手册生成结果
   B. 设置面板底部：弹窗最底部显示 开发者 jimmy-白石 · 版本号 · GitHub 入口；点击走 app:openExternal 记到开发者主页
   C. 托盘关于：菜单模板含「关于 PromptVault（开发者：jimmy-白石）」；about 弹窗内容（版本 / 开发者 / 联系方式 / 版权 / MIT）
   D. 关于框「访问开发者主页」按钮：response 0 时用默认浏览器打开（自检下只记录 URL）
   所有数据都在系统临时目录里（tools/_testdir），不碰真实数据目录。 */
const { readAppSource } = require('./source-bundles');
const { app, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const PKG = require('../package.json');

const ROOT = path.join(__dirname, '..');
const TEST_UD = tempDir('test-v062-ud');
const SYNC = tempDir('test-v062-sync');
const DEV_NAME = 'jimmy-白石';
const DEV_URL = 'https://github.com/h270009877/';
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

app.whenReady().then(async () => {
  try {
    // ---------- A. 静态署名 ----------
    const srcMain = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
    const srcApp = readAppSource();
    const srcHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
    const srcCss = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.css'), 'utf8');
    const license = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
    const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
    const manual = fs.readFileSync(path.join(ROOT, 'docs', 'PromptVault-操作手册.html'), 'utf8');

    // v0.6.3：不再把版本号钉死在 0.6.2（后续版本继续通过），只校验 package.json 与界面各处版本一致且不低于 0.6.2
    check('VERSION_SYNCED',
      /^\d+\.\d+\.\d+$/.test(PKG.version) && PKG.version >= '0.6.2' && srcApp.includes("const APP_VERSION = '" + PKG.version + "'")
      && srcApp.includes("'" + PKG.version + "': [") && srcHtml.includes('提示词库 v' + PKG.version)
      && srcHtml.includes('<span id="aboutVer">v' + PKG.version + '</span>'),
      { pkg: PKG.version });

    check('PKG_AUTHOR_AND_COPYRIGHT',
      !!PKG.author && PKG.author.name === DEV_NAME && PKG.author.url === DEV_URL
      && String(PKG.build && PKG.build.copyright || '').indexOf(DEV_NAME) >= 0
      && String(PKG.build && PKG.build.copyright || '').indexOf(DEV_URL) >= 0,
      { author: PKG.author, copyright: PKG.build && PKG.build.copyright });

    check('LICENSE_COPYRIGHT_LINE',
      license.startsWith('MIT License') && license.includes('Copyright (c) 2026 ' + DEV_NAME + ' (' + DEV_URL + ')')
      && !license.includes('PromptVault' + ' ' + 'contributors'),
      { line: license.split(/\r?\n/)[2] });

    check('README_DEVELOPER_SECTION',
      readme.includes('## 开发者') && readme.includes(DEV_NAME) && readme.includes(DEV_URL)
      && readme.includes('关于 PromptVault') && readme.includes('使用说明.txt'),
      { hasSection: readme.includes('## 开发者') });

    check('MANUAL_DEVELOPER_INFO',
      manual.includes('操作手册 v' + PKG.version) && manual.includes(DEV_NAME) && manual.includes(DEV_URL)
      && manual.includes('关于 PromptVault'), { bytes: Buffer.byteLength(manual) });

    // SPDX 头：src/**、tools/**、eslint.config.mjs 全部换成开发者署名（旧署名不应再出现）
    const stale = [];
    let spdxChecked = 0;
    function scanDir(dir, onlySpdx) {
      for (const fn of fs.readdirSync(dir)) {
        if (fn === 'node_modules' || fn === 'dist' || fn === '.git' || fn === 'preview') continue;
        const p = path.join(dir, fn);
        const st = fs.statSync(p);
        if (st.isDirectory()) { scanDir(p, onlySpdx); continue; }
        if (!/\.(js|mjs|cjs)$/.test(fn)) continue;
        const s = fs.readFileSync(p, 'utf8');
        if (!/SPDX-License-Identifier: MIT/.test(s)) continue;
        spdxChecked++;
        const legacy = 'PromptVault' + ' ' + 'contributors';
        if (s.includes(legacy) || !s.includes('Copyright (c) 2026 ' + DEV_NAME)) stale.push(path.relative(ROOT, p));
      }
    }
    scanDir(path.join(ROOT, 'src'));
    scanDir(path.join(ROOT, 'tools'));
    const eslintCfg = fs.readFileSync(path.join(ROOT, 'eslint.config.mjs'), 'utf8');
    spdxChecked++;
    if (!eslintCfg.includes('Copyright (c) 2026 ' + DEV_NAME)) stale.push('eslint.config.mjs');
    check('SPDX_HEADERS_UPDATED', spdxChecked > 60 && stale.length === 0, { checked: spdxChecked, stale: stale.slice(0, 5) });

    check('MAIN_DEV_CONSTANTS',
      srcMain.includes("name: '" + DEV_NAME + "'") && srcMain.includes("url: '" + DEV_URL + "'")
      && srcMain.includes('关于 PromptVault（开发者：') && srcMain.includes('function aboutInfo')
      && srcMain.includes('function showAboutDialog') && srcMain.includes("handle('app:openExternal'"),
      { hasAbout: srcMain.includes('关于 PromptVault（开发者：') });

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
    const ready = await waitFor(`!!document.querySelector('#btnSettings') && typeof window.pv.openExternal === 'function' && !!(document.getElementById('app') && document.getElementById('app').classList.contains('enter'))`);
    check('MAIN_READY', !!ready, { ready: !!ready });

    // ---------- B. 设置面板底部 ----------
    check('CSS_ABOUT_STYLES', srcCss.includes('.set-about') && srcCss.includes('.set-about-link') && srcCss.includes('v0.6.2'));
    await js(`document.querySelector('#btnSettings').click()`);
    await sleep(420);
    const about = JSON.parse(await js(`JSON.stringify((() => {
      const modal = document.querySelector('.settings-modal');
      const mask = document.querySelector('#settingsMask');
      const about = document.querySelector('#setAbout');
      const link = document.querySelector('#aboutLink');
      const dev = document.querySelector('#aboutDevName');
      const ver = document.querySelector('#aboutVer');
      const foot = modal ? modal.querySelector('.set-foot') : null;
      const mr = modal ? modal.getBoundingClientRect() : null;
      const ar = about ? about.getBoundingClientRect() : null;
      const lr = link ? link.getBoundingClientRect() : null;
      const cs = about ? getComputedStyle(about) : null;
      return {
        maskShown: !!mask && mask.hidden === false,
        modalHidden: !!mask && getComputedStyle(mask).display === 'none',
        hasAbout: !!about, inModal: !!(about && modal && modal.contains(about)),
        isLastChild: !!(about && modal && modal.lastElementChild === about),
        afterFoot: !!(about && foot && (foot.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING)),
        text: about ? about.textContent.replace(/\\s+/g, ' ').trim() : '',
        dev: dev ? dev.textContent.trim() : '', ver: ver ? ver.textContent.trim() : '',
        linkText: link ? link.textContent.trim() : '', linkTitle: link ? link.getAttribute('title') : '',
        linkTag: link ? link.tagName : '', linkType: link ? link.getAttribute('type') : '',
        visible: !!(ar && ar.width > 0 && ar.height > 0 && cs && cs.display !== 'none' && cs.visibility !== 'hidden'),
        aTop: ar ? Math.round(ar.top) : 0, aBottom: ar ? Math.round(ar.bottom) : 0, aLeft: ar ? Math.round(ar.left) : 0, aRight: ar ? Math.round(ar.right) : 0,
        mTop: mr ? Math.round(mr.top) : 0, mBottom: mr ? Math.round(mr.bottom) : 0, mLeft: mr ? Math.round(mr.left) : 0, mRight: mr ? Math.round(mr.right) : 0,
        linkW: lr ? Math.round(lr.width) : 0, linkH: lr ? Math.round(lr.height) : 0,
        borderTop: cs ? cs.borderTopWidth : '', fontSize: cs ? cs.fontSize : '',
        overflowX: about ? about.scrollWidth > about.clientWidth + 1 : false,
      };
    })())`));
    check('SETTINGS_ABOUT_AT_BOTTOM',
      about.maskShown && about.hasAbout && about.inModal && about.isLastChild && about.afterFoot && about.visible
      && about.aBottom <= about.mBottom && about.aLeft >= about.mLeft && about.aRight <= about.mRight && about.overflowX === false,
      { aTop: about.aTop, aBottom: about.aBottom, mBottom: about.mBottom, overflowX: about.overflowX });
    check('SETTINGS_ABOUT_CONTENT',
      about.dev === DEV_NAME && about.ver === 'v' + PKG.version && about.linkText.indexOf('h270009877') >= 0
      && about.linkTitle.indexOf(DEV_URL) >= 0 && about.text.indexOf('开发者') >= 0 && about.text.indexOf('GitHub') >= 0,
      { text: about.text, linkTitle: about.linkTitle });
    check('SETTINGS_ABOUT_LINK_CLICKABLE',
      about.linkTag === 'BUTTON' && about.linkType === 'button' && about.linkW >= 80 && about.linkH >= 12,
      { w: about.linkW, h: about.linkH, font: about.fontSize });

    // 点 GitHub 链接：走 app:openExternal（SELF_TEST 下只记录 URL、不弹浏览器）
    mainMod.resetLastExternalUrl();
    await js(`document.querySelector('#aboutLink').click()`);
    await sleep(380);
    check('SETTINGS_ABOUT_LINK_OPENS_DEV_URL', mainMod.getLastExternalUrl() === DEV_URL, { opened: mainMod.getLastExternalUrl() });

    // 截图留档：设置弹窗底部（整窗）
    try {
      const img = await mw.webContents.capturePage();
      fs.writeFileSync(path.join(ROOT, 'preview', 'v0.6.2-01-settings-about.png'), img.toPNG());
      console.log('shot', 'v0.6.2-01-settings-about.png', JSON.stringify(img.getSize()));
    } catch (e) { console.log('shot-skip', (e && e.message) || e); }

    // 关掉设置弹窗
    await js(`document.querySelector('#settingsMask .modal-x').click()`);
    await sleep(300);

    // ---------- C. 托盘关于 ----------
    const info = mainMod.getAboutInfo();
    check('ABOUT_INFO_FIELDS',
      info && info.version === PKG.version && info.developer === DEV_NAME && info.url === DEV_URL
      && String(info.copyright).indexOf(DEV_NAME) >= 0 && String(info.copyright).indexOf(DEV_URL) >= 0 && info.license === 'MIT',
      info);

    const tpl = mainMod.getTrayMenuTemplate();
    const labels = tpl.map((it) => it.label || it.type || '');
    const aboutItem = tpl.find((it) => /关于 PromptVault/.test(String(it.label || '')));
    const exitIdx = labels.findIndex((l) => /退出 PromptVault/.test(l));
    const aboutIdx = tpl.indexOf(aboutItem);
    check('TRAY_MENU_HAS_ABOUT',
      !!aboutItem && typeof aboutItem.click === 'function' && aboutItem.label.indexOf(DEV_NAME) >= 0
      && aboutIdx > 0 && tpl[aboutIdx - 1].type === 'separator' && exitIdx > aboutIdx && tpl[exitIdx - 1].type === 'separator',
      { labels, aboutIdx, exitIdx });
    check('TRAY_MENU_KEEPS_ORIGINAL_ITEMS',
      labels.includes('打开提示词库') && labels.includes('显示 / 隐藏悬浮球')
      && labels.some((l) => /打开数据目录/.test(l)) && labels.includes('退出 PromptVault'),
      { labels });

    // 关于框：拦截 dialog.showMessageBox 验证内容与按钮，再模拟「访问开发者主页」
    const origShow = dialog.showMessageBox;
    let captured = null;
    let stubResp = 1;
    dialog.showMessageBox = async (opts) => { captured = opts; return { response: stubResp, checkboxChecked: false }; };
    let resAbout = null;
    try {
      mainMod.resetLastExternalUrl();
      resAbout = await mainMod.showAboutDialog();
      check('ABOUT_DIALOG_CONTENT',
        !!captured && captured.title.indexOf('关于 PromptVault') >= 0 && captured.message.indexOf('v' + PKG.version) >= 0
        && captured.detail.indexOf('开发者：' + DEV_NAME) >= 0 && captured.detail.indexOf('联系方式：' + DEV_URL) >= 0
        && captured.detail.indexOf('Copyright © 2026 ' + DEV_NAME) >= 0 && captured.detail.indexOf('MIT') >= 0
        && Array.isArray(captured.buttons) && captured.buttons.length === 2
        && captured.buttons[0].indexOf('访问开发者主页') >= 0 && captured.buttons[1] === '关闭'
        && captured.defaultId === 1 && captured.cancelId === 1 && captured.noLink === true,
        { title: captured && captured.title, message: captured && captured.message, buttons: captured && captured.buttons });
      check('ABOUT_DIALOG_CLOSE_NO_BROWSER',
        resAbout && resAbout.ok === true && resAbout.opened === false && mainMod.getLastExternalUrl() === '',
        { resAbout, lastUrl: mainMod.getLastExternalUrl() });

      mainMod.resetLastExternalUrl();
      stubResp = 0;
      const resOpen = await mainMod.showAboutDialog();
      check('ABOUT_DIALOG_OPEN_DEV_HOME',
        resOpen && resOpen.ok === true && resOpen.opened === true && mainMod.getLastExternalUrl() === DEV_URL,
        { resOpen, lastUrl: mainMod.getLastExternalUrl() });
    } finally {
      dialog.showMessageBox = origShow;
    }

    // 托盘「关于」菜单项点击 = 调 showAboutDialog（用桩确认不弹真窗、不崩）
    mainMod.resetLastExternalUrl();
    const origShow2 = dialog.showMessageBox;
    let clickCaptured = null;
    dialog.showMessageBox = async (opts) => { clickCaptured = opts; return { response: 1, checkboxChecked: false }; };
    try {
      if (aboutItem && typeof aboutItem.click === 'function') aboutItem.click();
      await sleep(350);
    } finally {
      dialog.showMessageBox = origShow2;
    }
    check('TRAY_ABOUT_CLICK_OPENS_DIALOG',
      !!clickCaptured && clickCaptured.title.indexOf('关于 PromptVault') >= 0
      && String(clickCaptured.detail).indexOf('开发者：' + DEV_NAME) >= 0,
      { title: clickCaptured && clickCaptured.title });

    console.log(`DONE pass=${passed} fail=${failed}`);
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.log('ERROR', e && e.stack ? e.stack : e);
    app.exit(1);
  }
});
