/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.6.3：团队同步「共享文件夹位置」由写死改为可配置
   A. 源码里不再写死共享路径（store / main / index.html / app.js / 手册 都不含旧内网路径）；新增样式与手册说明到位
   B. 默认未设置：syncShareDir() 为空、状态 configured=false / online=false；底栏灰点「未设置共享位置 · 点此设置」；
      点状态行直接打开「参数设置」并聚焦到共享文件夹输入框
   C. 设置弹窗里的「团队同步 · 共享文件夹」一栏：输入框 / 选择… / 保存 三个控件；v0.7.2 起 .set-foot 上移到本栏之前、#setAbout 仍是最后一个子元素
   D. 非法路径（相对路径）拒绝保存并提示；有效路径保存成功 → 写进 sync-config.json 的 dir，状态变「已连接」，底栏变绿「已更新 …」
   E. 换位置：自动去掉首尾引号与空格、路径规范化；旧位置记的 已发送 / 已处理 清空（sent / done 重置）；回车也能保存
   F. 保存一个当前打不开的路径：允许保存但 exists=false → 底栏红点「共享地址连不上」+ 提示「已保存…打不开」；「选择…」在自检模式不弹系统框
   G. 清空保存 → 回到「未设置」；未设置时 syncScan / syncSend 返回明确错误，不崩溃
   全程不设 PV_SYNC_DIR（走配置这条路）；数据都在系统临时目录里，不碰真实数据目录。 */
const { readAppSource, readStoreSource, appSourceFiles, storeSourceFiles, relPaths } = require('./source-bundles');
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir, tempPath } = require('./_testdir');
const PKG = require('../package.json');

const ROOT = path.join(__dirname, '..');
const TEST_UD = tempDir('test-v063-ud');
const SYNC_A = tempDir('test-v063-sync-a');
const SYNC_B = tempDir('test-v063-sync-b');
const SYNC_MISSING = tempPath('test-v063-sync-missing'); // 不创建：模拟「共享盘没连上 / 路径不存在」
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD);
delete process.env.PV_SYNC_DIR; // 本自检走「配置里的 dir」这条路，不用环境变量覆盖
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 300000);

const mainMod = require('../src/main.js');
const store = require('../src/store.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
const cfgFile = () => path.join(TEST_UD, 'sync-config.json');
function readCfg() {
  try { return JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); } catch (_) { return null; }
}

app.whenReady().then(async () => {
  try {
    // ---------- A. 静态 ----------
    const srcMain = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
    const srcStore = readStoreSource();
    const srcPreload = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
    const srcApp = readAppSource();
    const srcHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
    const srcCss = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.css'), 'utf8');
    const manual = fs.readFileSync(path.join(ROOT, 'docs', 'PromptVault-操作手册.html'), 'utf8');

    check('VERSION_SYNCED',
      PKG.version >= '0.6.3' && srcApp.includes("const APP_VERSION = '" + PKG.version + "'")
      && srcApp.includes("'" + PKG.version + "': [") && srcHtml.includes('提示词库 v' + PKG.version)
      && srcHtml.includes('<span id="aboutVer">v' + PKG.version + '</span>'),
      { pkg: PKG.version });

    // 旧内网共享路径不再出现在源码 / 页面 / 手册 / 自检脚本里（拼一下避免本文件自己命中）
    const legacyPath = ['Sj1', '软件共享'].join('|');
    const legacyRe = new RegExp(legacyPath);
    const hinting = [];
    for (const f of [...relPaths(storeSourceFiles()), ...relPaths(appSourceFiles()), 'src/main.js', 'src/preload.js', 'src/renderer/index.html', 'src/renderer/app.css']) {
      if (legacyRe.test(fs.readFileSync(path.join(ROOT, f), 'utf8'))) hinting.push(f);
    }
    if (legacyRe.test(manual)) hinting.push('docs/PromptVault-操作手册.html');
    check('NO_HARDCODED_SHARED_PATH',
      hinting.length === 0 && !/SYNC_SHARED_DIR/.test(srcStore) && !srcStore.includes('共享位置固定'),
      { leaked: hinting });

    check('STATIC_WIRING',
      srcStore.includes('function syncSetDir') && srcStore.includes('function syncDirClean') && srcStore.includes('configured: !!dir')
      && srcMain.includes("handle('sync:setDir'") && srcMain.includes("handle('sync:pickDir'")
      && srcPreload.includes('syncSetDir:') && srcPreload.includes('syncPickDir:'),
      { store: srcStore.includes('function syncSetDir'), ipc: srcMain.includes("handle('sync:setDir'") });

    check('CSS_AND_HTML_SYNC_SETTINGS',
      srcCss.includes('.set-sync') && srcCss.includes('.set-sync-input') && srcCss.includes('.sync-dot.gray')
      && srcHtml.includes('id="setSync"') && srcHtml.includes('id="setSyncDir"') && srcHtml.includes('id="setSyncPick"') && srcHtml.includes('id="setSyncSave"'),
      { html: srcHtml.includes('id="setSync"') });

    check('MANUAL_UPDATED',
      manual.includes('操作手册 v' + PKG.version) && manual.includes('团队同步 · 共享文件夹') && manual.includes('未设置共享位置'),
      { bytes: Buffer.byteLength(manual) });

    // ---------- B. 启动后：默认未设置 ----------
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
    const ready = await waitFor(`!!document.querySelector('#btnSettings') && typeof window.pv.syncState === 'function' && !!(document.getElementById('app') && document.getElementById('app').classList.contains('enter'))`);
    check('MAIN_READY', !!ready, { ready: !!ready });

    const ipcState = async () => JSON.parse(await js(`(async () => JSON.stringify(await window.pv.syncState()))()`));
    const bar = async () => JSON.parse(await js(`JSON.stringify((() => {
      const dot = document.getElementById('syncStateDot'), txt = document.getElementById('syncStateText'), tg = document.getElementById('syncToggle');
      return {
        text: txt ? txt.textContent : '', cls: dot ? dot.className : '', title: tg ? tg.title : '',
        barTitle: (document.getElementById('syncState') || {}).title || '',
      };
    })())`));
    const settingsView = async () => JSON.parse(await js(`JSON.stringify((() => {
      const mask = document.getElementById('settingsMask'), modal = document.querySelector('.settings-modal');
      const sec = document.getElementById('setSync'), input = document.getElementById('setSyncDir');
      const pick = document.getElementById('setSyncPick'), save = document.getElementById('setSyncSave');
      const tag = document.getElementById('setSyncState'), hint = document.getElementById('setSyncHint'), about = document.getElementById('setAbout');
      const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) }; };
      const mr = modal ? modal.getBoundingClientRect() : null;
      return {
        open: !!mask && mask.hidden === false,
        focused: document.activeElement ? document.activeElement.id : '',
        value: input ? input.value : '', placeholder: input ? input.getAttribute('placeholder') : '',
        rect: r(sec), inputRect: r(input), pickRect: r(pick), saveRect: r(save),
        tag: tag ? tag.textContent : '', hint: hint ? hint.textContent : '', hintCls: hint ? hint.className : '',
        aboutLast: !!(about && modal && modal.lastElementChild === about),
        footBeforeSync: !!(sec && modal && modal.querySelector('.set-foot') && (modal.querySelector('.set-foot').compareDocumentPosition(sec) & Node.DOCUMENT_POSITION_FOLLOWING)),
        modalBottom: mr ? Math.round(mr.bottom) : 0, winH: window.innerHeight,
        overflowX: modal ? modal.scrollWidth > modal.clientWidth + 1 : false,
      };
    })())`));
    const setInput = (val) => js(`(() => { const el = document.getElementById('setSyncDir'); el.value = ${JSON.stringify(val)}; return el.value; })()`);
    const clickSave = async () => { await js(`document.getElementById('setSyncSave').click(); true`); await sleep(650); };

    const st0 = await ipcState();
    check('DEFAULT_SHARE_DIR_EMPTY', store.syncShareDir() === '' && readCfg() && readCfg().dir === '', { dir: store.syncShareDir(), cfg: readCfg() && readCfg().dir });
    check('STATE_UNCONFIGURED', st0.configured === false && st0.online === false && st0.dir === '' && st0.hasUpdate === false, { configured: st0.configured, online: st0.online, dir: st0.dir });

    let b0 = await bar();
    check('STATUSBAR_UNSET',
      b0.text === '未设置共享位置 · 点此设置' && /\bgray\b/.test(b0.cls) && !/\bgreen\b/.test(b0.cls) && !/\bred\b/.test(b0.cls)
      && b0.title.indexOf('未设置') >= 0 && b0.barTitle.indexOf('参数设置') >= 0,
      b0);

    // 截图：未设置时的底栏右侧
    try {
      const cs = mw.getContentSize();
      const img = await mw.webContents.capturePage({ x: Math.max(0, cs[0] - 620), y: Math.max(0, cs[1] - 46), width: 620, height: 46 });
      fs.mkdirSync(path.join(ROOT, 'preview'), { recursive: true });
      fs.writeFileSync(path.join(ROOT, 'preview', 'v0.6.3-02-statusbar-unset.png'), img.toPNG());
      console.log('shot', 'v0.6.3-02-statusbar-unset.png', JSON.stringify(img.getSize()));
    } catch (e) { console.log('shot-skip', (e && e.message) || e); }

    // 点状态行 → 打开设置弹窗并聚焦共享文件夹输入框
    await js(`document.getElementById('syncState').click(); true`);
    await sleep(450);
    let v = await settingsView();
    check('CLICK_STATUS_OPENS_SETTINGS',
      v.open === true && v.focused === 'setSyncDir' && v.value === '' && v.tag === '未设置'
      && v.hint.indexOf('还没有设置共享位置') >= 0,
      { open: v.open, focused: v.focused, tag: v.tag });
    check('SETTINGS_SYNC_SECTION_LAYOUT',
      !!v.rect && v.rect.w > 400 && v.rect.h > 60 && !!v.inputRect && v.inputRect.w > 150 && !!v.pickRect && v.pickRect.w > 40 && !!v.saveRect && v.saveRect.w > 40
      && v.footBeforeSync === true && v.aboutLast === true && v.overflowX === false && v.modalBottom <= v.winH
      && v.placeholder.indexOf('服务器名') >= 0,
      { rect: v.rect, input: v.inputRect, pick: v.pickRect, save: v.saveRect, aboutLast: v.aboutLast, footBeforeSync: v.footBeforeSync });

    // ---------- D. 非法路径拒绝 ----------
    await setInput('abc\\relative');
    await clickSave();
    v = await settingsView();
    let cfg = readCfg();
    check('INVALID_PATH_REJECTED',
      /warn/.test(v.hintCls) && v.hint.indexOf('完整路径') >= 0 && cfg && cfg.dir === '' && store.syncShareDir() === '',
      { hint: v.hint, cfgDir: cfg && cfg.dir });

    // ---------- D. 有效路径保存 ----------
    await setInput(SYNC_A);
    await clickSave();
    v = await settingsView();
    cfg = readCfg();
    const stA = await ipcState();
    check('VALID_PATH_SAVED',
      cfg && cfg.dir === SYNC_A && stA.dir === SYNC_A && stA.configured === true && stA.online === true && store.syncShareDir() === SYNC_A,
      { cfgDir: cfg && cfg.dir, state: { dir: stA.dir, configured: stA.configured, online: stA.online } });
    check('SETTINGS_SHOWS_CONNECTED',
      v.tag === '已连接' && /ok/.test(v.hintCls) && v.hint.indexOf('已连接：' + SYNC_A) >= 0 && v.value === SYNC_A,
      { tag: v.tag, hintCls: v.hintCls, hint: v.hint });
    b0 = await bar();
    check('STATUSBAR_ONLINE',
      b0.text.indexOf('已更新 ') === 0 && /\bgreen\b/.test(b0.cls) && b0.title.indexOf(SYNC_A) >= 0,
      b0);

    // 截图：已连接状态的设置弹窗（共享文件夹一栏 + 底部开发者信息）
    try {
      const img = await mw.webContents.capturePage();
      fs.writeFileSync(path.join(ROOT, 'preview', 'v0.6.3-01-settings-sync.png'), img.toPNG());
      console.log('shot', 'v0.6.3-01-settings-sync.png', JSON.stringify(img.getSize()));
    } catch (e) { console.log('shot-skip', (e && e.message) || e); }

    // ---------- E. 换位置：清理引号空格 + 重置 已发送/已处理 ----------
    // 先往 SYNC_A 发一份全量包，让配置里出现 sent / done 记录
    const sentRes = store.syncSend({ all: true });
    cfg = readCfg();
    check('SENT_TO_FIRST_DIR', !!(sentRes && sentRes.ok && sentRes.sent > 0) && cfg && Object.keys(cfg.sent || {}).length > 0,
      { sent: sentRes && sentRes.sent, mapSize: cfg && Object.keys(cfg.sent || {}).length });

    await setInput('  "' + SYNC_B + '"  ');
    await clickSave();
    cfg = readCfg();
    const stB = await ipcState();
    check('SECOND_DIR_TRIMMED_AND_SAVED', stB.dir === SYNC_B && cfg.dir === SYNC_B && stB.configured === true && stB.online === true, { dir: stB.dir });
    check('SENT_DONE_RESET_ON_DIR_CHANGE',
      cfg.sent && Object.keys(cfg.sent).length === 0 && cfg.done && Object.keys(cfg.done).length === 0,
      { sent: Object.keys(cfg.sent || {}).length, done: Object.keys(cfg.done || {}).length });

    // 回车保存
    await setInput(SYNC_A);
    await js(`(() => { const el = document.getElementById('setSyncDir'); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return true; })()`);
    await sleep(650);
    const stEnter = await ipcState();
    check('ENTER_KEY_SAVES', stEnter.dir === SYNC_A && readCfg().dir === SYNC_A, { dir: stEnter.dir });

    // ---------- F. 打不开的路径：允许保存但提示 ----------
    await setInput(SYNC_MISSING);
    await clickSave();
    v = await settingsView();
    const stMiss = await ipcState();
    check('MISSING_PATH_SAVED_OFFLINE',
      stMiss.dir === SYNC_MISSING && stMiss.configured === true && stMiss.online === false
      && v.tag === '连不上' && /warn/.test(v.hintCls) && v.hint.indexOf('已保存') >= 0 && v.hint.indexOf('打不开') >= 0,
      { state: { dir: stMiss.dir, configured: stMiss.configured, online: stMiss.online }, tag: v.tag, hint: v.hint });
    b0 = await bar();
    check('STATUSBAR_UNREACHABLE', b0.text === '共享地址连不上 · 点此重试' && /\bred\b/.test(b0.cls) && b0.barTitle.indexOf(SYNC_MISSING) >= 0, b0);

    // 「选择…」在自检模式下不弹系统框
    const pick = JSON.parse(await js(`(async () => JSON.stringify(await window.pv.syncPickDir()))()`));
    check('PICK_DIR_SELFTEST_GUARD', pick && pick.ok === false && pick.selfTest === true, pick);

    // ---------- G. 清空 → 回到未设置 ----------
    await setInput('');
    await clickSave();
    v = await settingsView();
    const stClear = await ipcState();
    check('CLEAR_BACK_TO_UNSET',
      stClear.configured === false && stClear.dir === '' && stClear.online === false && readCfg().dir === ''
      && v.tag === '未设置' && v.value === '' && v.hint.indexOf('还没有设置共享位置') >= 0,
      { state: { configured: stClear.configured, dir: stClear.dir }, tag: v.tag });

    const scanUnset = JSON.parse(await js(`(async () => JSON.stringify(await window.pv.syncScan()))()`));
    const sendUnset = store.syncSend({ all: true });
    check('UNSET_SYNC_RETURNS_CLEAR_ERROR',
      scanUnset && scanUnset.res && scanUnset.res.ok === false && String(scanUnset.res.error).indexOf('还没设置共享文件夹') >= 0 &&!!(scanUnset.state && scanUnset.state.configured === false)
      && sendUnset && sendUnset.ok === false && String(sendUnset.error).indexOf('还没设置共享文件夹') >= 0,
      { scan: scanUnset && scanUnset.res, send: sendUnset });

    // 重开设置：输入框按当前配置回填（现在是空）
    await js(`document.querySelector('#settingsMask .modal-x').click(); true`);
    await sleep(250);
    await js(`document.getElementById('btnSettings').click(); true`);
    await sleep(350);
    v = await settingsView();
    check('REOPEN_SETTINGS_PREFILL', v.open === true && v.value === '' && v.tag === '未设置', { value: v.value, tag: v.tag });

    console.log(`DONE ${passed}/${passed + failed}`);
    if (failed) console.log('FAILED ' + failed);
  } catch (e) {
    console.log('ERROR', (e && e.stack) || e);
    failed++;
  }
  app.exit(failed ? 1 : 0);
});
