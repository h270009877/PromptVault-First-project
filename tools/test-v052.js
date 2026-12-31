/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.5.2：桌面悬浮球缩小到 48px（参照豆包悬浮图标量级）
   覆盖：
   A. 包版本 / 页面品牌 / APP_VERSION / 更新日志同步
   B. 悬浮球窗口 92×86，球体 48×48，外环 54×54，星标 21×21，角标 15
   C. 球体 / 提示文字都在窗口范围内（不裁切、不溢出）
   D. 旧版 ball-pos.json（112×118 坐标）按球心换算，升级后位置不跳
   E. 主界面贴球弹出位置按新球心计算 */
const { app, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const PKG = require('../package.json');

const TEST_UD = tempDir('test-v052-ud');
const SYNC = tempDir('test-v052-sync');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD); rm(SYNC);
fs.mkdirSync(TEST_UD, { recursive: true });
fs.mkdirSync(SYNC, { recursive: true });
// 旧版位置：窗口左上角 (100, 100)，旧球心 = (156, 140)
fs.writeFileSync(path.join(TEST_UD, 'ball-pos.json'), JSON.stringify({ x: 0, y: 100 }), 'utf8');
process.env.PV_SYNC_DIR = SYNC;
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 120000);

const mainMod = require('../src/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}

app.whenReady().then(async () => {
  try {
    await sleep(2200);
    const bw = mainMod.getBallWin();
    if (!bw) { console.log('NO BALL'); app.exit(1); return; }
    const bounds = bw.getBounds();

    // A. 版本同步
    const ver = await bw.webContents.executeJavaScript(`(() => ({
      w: window.innerWidth, h: window.innerHeight,
      tip: (document.querySelector('.tip') || {}).textContent || '',
    }))()`, true);
    const srcApp = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
    const srcHtml = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
    check('VERSION_SYNCED', /^\d+\.\d+\.\d+$/.test(PKG.version) && srcApp.includes("const APP_VERSION = '" + PKG.version + "'") && srcApp.includes("'" + PKG.version + "': [") && srcHtml.includes('提示词库 v' + PKG.version) && ver.w === 92 && ver.h === 86, { pkg: PKG.version, win: [ver.w, ver.h] });

    // B. 尺寸
    const m = await bw.webContents.executeJavaScript(`(() => {
      const r = (sel) => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return { x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1), right: +b.right.toFixed(1), bottom: +b.bottom.toFixed(1), ow: el.offsetWidth, oh: el.offsetHeight }; };
      const cs = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el) : null; };
      const svg = document.querySelector('.core svg');
      const sb = svg ? svg.getBoundingClientRect() : null;
      const bb = document.querySelector('.badge');
      const tip = document.querySelector('.tip');
      return JSON.stringify({
        ball: r('.ball'), ring: r('.ring'), core: r('.core'), halo: r('.halo'), tip: r('.tip'),
        svg: sb ? { w: +sb.width.toFixed(1), h: +sb.height.toFixed(1) } : null,
        badgeCss: bb ? { minW: getComputedStyle(bb).minWidth, h: getComputedStyle(bb).height, fs: getComputedStyle(bb).fontSize } : null,
        ballRadius: cs('.ball').borderRadius, tipText: tip ? tip.textContent : '',
        tipOverflow: tip ? tip.scrollWidth > tip.clientWidth + 1 : false,
        docScrollW: document.documentElement.scrollWidth, docScrollH: document.documentElement.scrollHeight,
      });
    })()`, true).then(JSON.parse);

    check('BALL_WINDOW_IS_92x86', bounds.width === 92 && bounds.height === 86, { bounds });
    check('BALL_CORE_IS_48', m.ball && m.ball.w === 48 && m.ball.h === 48 && m.core && m.core.w === 48, m.ball);
    check('BALL_RING_IS_54', m.ring && m.ring.ow === 54 && m.ring.oh === 54, { ow: m.ring && m.ring.ow, oh: m.ring && m.ring.oh });
    check('BALL_ICON_IS_21', m.svg && m.svg.w === 21 && m.svg.h === 21, m.svg);
    check('BALL_BADGE_IS_15', m.badgeCss && m.badgeCss.minW === '15px' && m.badgeCss.h === '15px', m.badgeCss);
    check('BALL_INSIDE_WINDOW', m.ball && m.ball.x >= 0 && m.ball.y >= 0 && m.ball.right <= 92 && m.ball.bottom <= 86, m.ball);
    check('BALL_TIP_FITS_WINDOW', !!m.tip && m.tip.x >= 0 && m.tip.right <= 92 && m.tip.bottom <= 86 && m.tip.y >= m.ball.bottom && !m.tipOverflow, { tip: m.tip, ballBottom: m.ball.bottom, overflow: m.tipOverflow });
    check('BALL_NO_SCROLLBAR', m.docScrollW <= 92 && m.docScrollH <= 86, { w: m.docScrollW, h: m.docScrollH });

    // C. 旧位置换算：旧窗口 (0,100) 旧球心 (56,140) → 新窗口左上角 (10,108)（与左吸边位置一致，不会被吸边掩盖）
    const wa = screen.getDisplayMatching(bounds).workArea;
    const oldInView = 0 + 112 > wa.x && 0 < wa.x + wa.width && 100 + 118 > wa.y && 100 < wa.y + wa.height;
    if (oldInView) {
      check('LEGACY_POS_KEEPS_BALL_CENTER', bounds.x === wa.x + 10 && bounds.y === 108, { bounds, expect: { x: wa.x + 10, y: 108 } });
    } else {
      check('LEGACY_POS_FALLBACK_EDGE', bounds.x + 92 <= wa.x + wa.width && bounds.y + 86 <= wa.y + wa.height, { bounds, wa });
    }

    // D. 主窗口贴球定位按新球心（球在屏幕右半边时贴左侧弹出）
    mainMod.showMain();
    await sleep(900);
    const mw = mainMod.getMainWin();
    const mb = mw.getBounds();
    const bb = bw.getBounds();
    const onRight = bb.x + 46 > wa.x + wa.width / 2;
    const expectX = onRight ? bb.x + 46 - mb.width : bb.x + 46;
    const clampX = Math.max(wa.x + 12, Math.min(wa.x + wa.width - mb.width - 12, expectX));
    check('MAIN_WINDOW_ANCHORED_TO_NEW_CENTER', Math.abs(mb.x - clampX) <= 2, { mb, bb, onRight, clampX, wa });

    console.log(`DONE ${passed}/${passed + failed}`);
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.log('EXCEPTION', e && e.stack || e);
    app.exit(1);
  }
});
