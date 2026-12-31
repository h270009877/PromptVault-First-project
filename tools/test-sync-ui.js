/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.2.31：团队同步界面（底部状态栏内同步开关 绿开/红关 + 状态行 红=数据更新 / 绿=已更新 → 点文字立刻收取 → 列表与「团队同步」文件夹刷新） */
const electron = require('electron');
const { app } = electron;
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata-syncui');
const SYNC = tempDir('test-syncui-dir');
const OUT = path.join(__dirname, '..', 'preview');
function rmTree(dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
rmTree(TEST_UD); rmTree(SYNC);
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC; // 自检把固定共享位置指向临时目录
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 180000);

const mainMod = require('../src/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
fs.mkdirSync(OUT, { recursive: true });
const started = Date.now();

app.whenReady().then(async () => {
  try {
    await sleep(2200);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    const consoleErrors = [];
    mw.webContents.on('console-message', (__ce, line, src) => { let level = !__ce ? 2 : (__ce.level === 'error' ? 3 : __ce.level === 'warning' ? 2 : __ce.level === 'info' ? 1 : (typeof __ce.level === 'number' ? __ce.level : 0)); let msg = __ce && __ce.message !== undefined ? __ce.message : ''; /* v0.3.11 兼容 Electron 45 新签名 */
      if (level >= 3) consoleErrors.push({ msg: String(msg).slice(0, 300), src, line });
    });
    mainMod.showMain();
    await sleep(800);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1300);
    const js = (code) => mw.webContents.executeJavaScript(code, true);

    // 1) 初始界面：新开关在左上角、状态行在侧栏底部、旧弹窗入口已去掉
    let ui = await js(`(() => {
      const tg = document.getElementById('syncToggle');
      const dot = document.getElementById('syncStateDot');
      const txt = document.getElementById('syncStateText');
      return {
        hasToggle: !!tg, on: !!(tg && tg.classList.contains('on')), pressed: tg && tg.getAttribute('aria-pressed'),
        toggleText: document.getElementById('syncToggleText') && document.getElementById('syncToggleText').textContent,
        stateText: txt && txt.textContent, dotClass: dot && dot.className,
        oldEntry: !!document.getElementById('btnTeamSync'), oldMask: !!document.getElementById('syncMask'),
        stateInFoot: !!(document.querySelector('#statusBar #syncState')),
        toggleInBar: !!(document.querySelector('#statusBar #syncToggle')),
        sidebarNoToggle: !document.querySelector('.sidebar #syncToggle'),
        toggleInBarBox: (() => {
          const bar = document.getElementById('statusBar'), t = document.getElementById('syncToggle');
          if (!bar || !t) return false;
          const b = bar.getBoundingClientRect(), r = t.getBoundingClientRect();
          return r.width > 20 && r.height > 10 && r.left >= b.left - 1 && r.right <= b.right + 1 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1;
        })(),
        toggleBeforeState: (() => {
          const t = document.getElementById('syncToggle'), s = document.getElementById('syncState');
          return !!(t && s && (t.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING));
        })(),
        barAtBottom: (() => {
          const bar = document.getElementById('statusBar'), app = document.getElementById('app');
          if (!bar || !app) return false;
          const b = bar.getBoundingClientRect(), a = app.getBoundingClientRect();
          return b.bottom <= a.bottom + 0.5 && b.bottom >= a.bottom - 2 && b.width >= a.width - 1 && !!(bar.querySelector('#footStats') && bar.querySelector('#btnOpenData'));
        })(),
        sideFootGone: !document.querySelector('.side-foot, .foot-card'),
      };
    })()`);
    check('SYNC_UI_HAS_TOGGLE_AND_STATE', ui.hasToggle && ui.stateInFoot && ui.toggleInBar && ui.sidebarNoToggle, ui);
    check('SYNC_UI_TOGGLE_IN_STATUS_BAR', ui.toggleInBarBox === true && ui.toggleBeforeState === true, ui);
    check('SYNC_UI_STATUS_BAR_AT_BOTTOM', ui.barAtBottom === true && ui.sideFootGone === true, ui);
    check('SYNC_UI_OLD_DIALOG_REMOVED', ui.oldEntry === false && ui.oldMask === false, ui);
    check('SYNC_UI_DEFAULT_ON_GREEN', ui.on === true && ui.pressed === 'true' && ui.toggleText === '同步开', ui);
    check('SYNC_UI_STATUS_UPDATED_GREEN', /^已更新 \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(ui.stateText) && /green/.test(ui.dotClass), ui);

    // 2) 点开关：绿关 → 红（不同步，只存本地），再点回绿开
    await js(`document.getElementById('syncToggle').click()`);
    await sleep(800);
    let off = await js(`window.pv.syncState().then((s) => ({
      upload: s.upload,
      on: document.getElementById('syncToggle').classList.contains('on'),
      toggleText: document.getElementById('syncToggleText').textContent,
      toast: document.getElementById('toast').textContent,
    }))`);
    check('SYNC_TOGGLE_OFF', off.upload === false && off.on === false && off.toggleText === '同步关', off);
    check('SYNC_TOGGLE_OFF_TOAST', /同步已关闭/.test(off.toast), off.toast);
    await js(`document.getElementById('syncToggle').click()`);
    await sleep(800);
    let on = await js(`window.pv.syncState().then((s) => ({
      upload: s.upload,
      on: document.getElementById('syncToggle').classList.contains('on'),
      toggleText: document.getElementById('syncToggleText').textContent,
      toast: document.getElementById('toast').textContent,
    }))`);
    check('SYNC_TOGGLE_ON', on.upload === true && on.on === true && on.toggleText === '同步开', on);
    check('SYNC_TOGGLE_ON_TOAST', /同步已开启/.test(on.toast), on.toast);

    // 3) 等启动后的首次自动检测「真的跑完」再放同事的新包。原来固定等 13 秒，但机器忙时 Electron 启动自身就要 4–5 秒
    //    （v0.6.0 依赖变大后更明显），启动 8 秒后的自动检测会拖到 13 秒之后、把刚放进来的包抢先收走。
    //    改为轮询 store 的 lastSyncAt：syncScan 每次跑完都会写这个时间戳（哪怕没有新内容），等它 > 0 说明首检已完成。
    const bootDeadline = Date.now() + 25000;
    let bootSynced = false;
    while (Date.now() < bootDeadline) {
      try { bootSynced = await js(`window.pv.syncState().then((s) => !!(s && s.lastSyncAt > 0))`); } catch (_) {}
      if (bootSynced) break;
      await sleep(300);
    }
    check('SYNC_BOOT_AUTOSCAN_FINISHED', bootSynced, { waitedMs: Date.now() - started });
    const now = Date.now();
    const cdir = path.join(SYNC, 'pv_老李_ui_1');
    fs.mkdirSync(cdir, { recursive: true });
    const bundle = {
      format: 'pv-sync', version: 1, sender: '老李', installId: 'pv_otherui0001', createdAt: now,
      lines: [{
        line: {
          id: 'l_uisyncnew1', title: '界面收回来的测试素材', folder: '同事分类', tags: ['界面测试'], vars: {},
          starred: false, uses: 0, adopt: 0, rating: 0, created_at: now - 1000, updated_at: now + 1000,
        },
        rounds: [{
          id: 'r_uisyncnew1', line_id: 'l_uisyncnew1', n: 1, parent_id: null, kind: 'base', status: 'draft', verdict: null,
          model: 'jimeng', paramsText: '', seed: null, ar: '1:1', note: '', pos: '测试正向', neg: '', extraText: '', extraFiles: [],
          slots: { ref: null, refs: [], product: null, output: null, outputs: [] }, created_at: now, diff: null,
        }],
      }],
    };
    fs.writeFileSync(path.join(cdir, 'bundle.json'), JSON.stringify(bundle), 'utf8');

    // 4) 重启界面渲染：启动检测到共享里有新数据 → 状态行红色「数据更新 [时间戳]」
    mw.webContents.reload();
    await sleep(1800);
    ui = await js(`(() => {
      const dot = document.getElementById('syncStateDot');
      const txt = document.getElementById('syncStateText');
      return { dotClass: dot && dot.className, text: txt && txt.textContent };
    })()`);
    check('SYNC_STATUS_RED_UPDATE', /red/.test(ui.dotClass) && /^数据更新 \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(ui.text), ui);

    // 5) 点状态文字：立刻检测并导入 → 绿色「已更新 [时间戳]」+ 提示 + 列表刷新 + 进「团队同步」文件夹
    const before = await js(`window.pv.getDB().then((d) => d.lines.length)`);
    await js(`document.getElementById('syncState').click()`);
    await sleep(1300);
    const after = await js(`window.pv.getDB().then((d) => {
      const dot = document.getElementById('syncStateDot');
      const txt = document.getElementById('syncStateText');
      return {
        dotClass: dot && dot.className, stateText: txt && txt.textContent,
        toast: document.getElementById('toast').textContent,
        n: d.lines.length,
        has: d.lines.some((l) => l.id === 'l_uisyncnew1' && l.folder === '团队同步'),
        folderCount: d.folders.length,
        cards: document.querySelectorAll('#gallery .card').length,
        sideText: document.querySelector('.sidebar') ? document.querySelector('.sidebar').textContent : '',
      };
    })`);
    check('SYNC_CLICK_IMPORT_ADDS_LINE', after.has === true && after.n === before + 1, { before, n: after.n, has: after.has });
    check('SYNC_CLICK_TOAST', /已收回：新增 1 条/.test(after.toast), after.toast);
    check('SYNC_STATUS_GREEN_UPDATED', /green/.test(after.dotClass) && /^已更新 \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(after.stateText), after);
    check('SYNC_GALLERY_REFRESHED', after.cards === after.n || after.cards > 0, { cards: after.cards, n: after.n });
    check('SYNC_FOLDER_IN_SIDEBAR', /团队同步/.test(after.sideText), { folderCount: after.folderCount });

    // 6) 再点一次：没有新内容、不重复导入
    await js(`document.getElementById('syncState').click()`);
    await sleep(900);
    const again = await js(`window.pv.getDB().then((d) => ({
      toast: document.getElementById('toast').textContent,
      dup: d.lines.filter((l) => l.id === 'l_uisyncnew1').length,
      stateText: document.getElementById('syncStateText').textContent,
      dotClass: document.getElementById('syncStateDot').className,
    }))`);
    check('SYNC_RESCAN_NO_DUP', again.dup === 1, again);
    check('SYNC_RESCAN_NO_NEW_TOAST', /没有新内容/.test(again.toast), again.toast);
    check('SYNC_RESCAN_STILL_GREEN', /green/.test(again.dotClass) && /^已更新 /.test(again.stateText), again);

    // 7) 截图留档（新界面视觉核对用；等 toast 淡出后截，画面干净）
    try {
      await sleep(3200);
      const img = await mw.webContents.capturePage();
      fs.writeFileSync(path.join(OUT, 'v0.2.31-statusbar.png'), img.toPNG());
    } catch (_) {}

    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));
    console.log(`RESULT passed=${passed} failed=${failed}`);
    try { rmTree(SYNC); rmTree(TEST_UD); } catch (_) {}
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.error('TEST CRASH', e && e.stack || e);
    app.exit(3);
  }
});
