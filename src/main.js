/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
'use strict';
const { guardBrokenPipe } = require('./stdio-guard');
// v0.8.2：终端/父进程提前关闭管道后，主进程 console.* 写 stdout/stderr 会抛 EPIPE。
// 必须在任何 console 调用之前安装，否则 Electron 会把它当成未捕获异常弹模态错误框。
guardBrokenPipe(process.stdout);
guardBrokenPipe(process.stderr);
const { app, BrowserWindow, ipcMain, screen, Tray, Menu, globalShortcut, clipboard, nativeImage, dialog, shell, protocol, session } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { fileURLToPath } = require('url');
const store = require('./store');
const datadir = require('./datadir');
const { createDiagnostics, errorFields } = require('./diagnostics');
const { createHandleGuard } = require('./handle-guard');
const updateCheck = require('./update-check');
const updater = require('./updater');
// v0.3.11：当前是否由自检脚本（electron tools/test-xxx.js）启动；用于给渲染层传 --pv-selftest 标记
const SELF_TEST = !app.isPackaged && /\.(?:c|m)?js$/i.test(process.argv[1] || '');

/* ---------- v0.6.2 开发者信息（与 package.json 的 author / copyright、LICENSE、README、使用说明保持一致） ---------- */
const APP_VERSION = require('../package.json').version; // 开发运行时 app.getVersion() 返回的是 Electron 版本，这里直接读 package.json
const APP_DEV = Object.freeze({
  name: 'jimmy-白石',
  url: 'https://github.com/h270009877/',
  copyright: 'Copyright © 2026 jimmy-白石 (https://github.com/h270009877/)',
});

/* ---------- v0.3.9 数据目录：固定放在「软件所在工作目录\PromptVault-data」（规则见 datadir.js） ----------
   - 打包版（单文件便携 EXE / 免安装目录版）→ EXE 所在文件夹；
     单文件便携 EXE 由 electron-builder 启动器注入 PORTABLE_EXECUTABLE_DIR（EXE 实际所在目录）；
   - 开发运行（npm start / 启动PromptVault.bat）→ 项目根目录；
   - 自检脚本已把 userData 指到系统临时目录 → 不接管；
   - 旧版固定写在 %APPDATA%\PromptVault 提示词库 的数据，首次启动只读复制进来（旧目录原样保留，不改名、不写标记）；
   - 所有 Electron/Chromium 的运行目录（userData / sessionData / logs / crashDumps）都显式钉在程序目录内；
   - 软件目录不可写时不再偷偷退回 %APPDATA%：弹窗说明原因后退出，保证数据永远只跟着软件目录走。
   v0.8.2：业务数据仍固定到软件目录，但单实例锁不能再跟着各自的数据目录走。
   否则开发目录、两个解压副本和便携版会各拿各的锁，同事/用户双击两次就能开出多个分身。
   initDataDir 现在只在拿到全局锁之后切换回软件目录；未拿到锁的进程只接触临时锁目录。 */
function initDataDir() {
  let plan = null;
  try {
    // 自检脚本（electron tools/test-xxx.js）启动前已把 userData 指到系统临时目录，这里不接管。
    // 注意不能改调 app.getPath('userData') 来判断：Electron 一旦调它就会把默认的
    // %APPDATA%\PromptVault 提示词库 空目录建出来，反而在软件目录外又留了个文件夹。
    const argv1 = process.argv[1] || '';
    const selfTest = !app.isPackaged && /\.(?:c|m)?js$/i.test(argv1);
    plan = datadir.planDataDir({
      isPackaged: app.isPackaged,
      portableDir: process.env.PORTABLE_EXECUTABLE_DIR || '',
      exeDir: path.dirname(app.getPath('exe')),
      projectDir: path.resolve(__dirname, '..'),
      legacyUserData: path.join(app.getPath('appData'), app.getName()),
      selfTest,
    });
  } catch (_) { plan = null; }
  if (!plan) return;
  const res = datadir.prepareDataDir(plan);
  if (!res || !res.ok) {
    try {
      dialog.showErrorBox(
        'PromptVault 提示词库 · 无法在软件目录保存数据',
        '数据固定保存在软件所在文件夹的 PromptVault-data 里，但当前无法写入：\n' + (plan.target || '') +
        '\n\n原因：' + ((res && res.error) || '文件夹只读或没有写入权限') +
        '\n\n请把整个软件文件夹复制到可写位置（例如 D 盘、桌面）后再运行。'
      );
    } catch (_) {}
    app.exit(1);
    return;
  }
  // v0.5.3 全量收拢到程序目录：缓存、会话、日志、崩溃转储全部显式指向 PromptVault-data，不在程序目录外落任何文件
  try {
    const logsDir = path.join(res.target, 'logs');
    const crashDir = path.join(res.target, 'Crashpad');
    fs.mkdirSync(logsDir, { recursive: true });
    fs.mkdirSync(crashDir, { recursive: true });
    app.setPath('userData', res.target);
    app.setPath('sessionData', res.target);
    app.setPath('logs', logsDir);
    app.setPath('crashDumps', crashDir);
  } catch (_) {
    try { app.setPath('userData', res.target); } catch (__) {}
  }
}

// ---------- 单实例（v0.8.2）：锁必须跨安装目录、解压目录与便携启动目录共用 ----------
// Electron 的 requestSingleInstanceLock() 以当时的 userData 为命名空间。先暂时把 userData 指到系统临时目录下
// 的固定锁目录拿锁（不在这里创建业务库），拿到锁后才把 userData / sessionData 等切回各自软件目录。
// 自检工具已为每次运行准备独立临时 userData，继续保持彼此可并行；正式运行的多个版本/副本则共用同一把锁。
const SINGLE_INSTANCE_LOCK_DIR = path.join(app.getPath('temp'), 'PromptVault-single-instance-lock');
let gotLock = false;
(function acquireSingleInstanceLock() {
  if (!SELF_TEST) {
    try {
      fs.mkdirSync(SINGLE_INSTANCE_LOCK_DIR, { recursive: true });
      app.setPath('userData', SINGLE_INSTANCE_LOCK_DIR);
      app.setPath('sessionData', SINGLE_INSTANCE_LOCK_DIR);
    } catch (err) {
      console.warn('[pv] single-instance lock directory unavailable', err && err.message);
    }
  }
  gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
    return;
  }
  if (!SELF_TEST) initDataDir();
})();

app.setAppUserModelId('com.promptvault.desktop');
/** Electron 的 App 类型没有退出标记位；挂在同一个 app 实例上，所有生命周期回调共享。 */
const appLifecycle = /** @type {Electron.App & { isQuitting?: boolean }} */ (app);
/* v0.7.2 可观测性：异常/崩溃/自动恢复只写本机 logs/diagnostics，不上报网络；失败绝不影响主流程。 */
const diagnostics = createDiagnostics({
  dir: path.join(app.getPath('userData'), 'logs', 'diagnostics'),
  appVersion: APP_VERSION,
});
diagnostics.init();
// v0.7.2 稳定性补丁：部分机器的输入法注入会持续泄漏自身 Process/Token 句柄；仅清理已核实且超过老化期的泄漏句柄。
const handleGuard = createHandleGuard({
  onEvent: (event, details) => diagnostics.record(event, details || {}),
});
appLifecycle.isQuitting = false;

// 内嵌「提示词拆解」页面的本地专属协议：固定来源（草稿 localStorage 持久）、不开端口、不联网。
// registerSchemesAsPrivileged 必须在 app ready 之前调用。
protocol.registerSchemesAsPrivileged([
  { scheme: 'pvsplitter', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

const DEV = process.argv.includes('--dev');
const log = (...a) => { if (DEV) console.log('[pv]', ...a); };
const ASSETS = path.join(__dirname, '..', 'assets');
const RENDERER_DIR = path.join(__dirname, 'renderer');
const RENDERER_BASE = path.resolve(RENDERER_DIR) + path.sep;
/** 只允许停在渲染层自己的 file:// 页面里（防止被注入后跳去读任意本地文件） */
function isAppFileUrl(url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'file:') return false;
    const p = path.resolve(fileURLToPath(u));
    return process.platform === 'win32'
      ? p.toLowerCase().startsWith(RENDERER_BASE.toLowerCase())
      : p.startsWith(RENDERER_BASE);
  } catch (_) { return false; }
}

/* v0.6.1 帮助：离线操作手册（单文件 HTML，随程序打包；开发时在仓库 docs/，打包后在 app.asar 内 docs/）。
   isHelpFileUrl 只放行这一个文件本身，帮助窗口导航到别处仍会被下面的 will-navigate 守卫拦下。 */
const HELP_FILE = path.join(__dirname, '..', 'docs', 'PromptVault-操作手册.html');
function isHelpFileUrl(url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'file:') return false;
    const p = path.resolve(fileURLToPath(u));
    const target = path.resolve(HELP_FILE);
    return process.platform === 'win32' ? p.toLowerCase() === target.toLowerCase() : p === target;
  } catch (_) { return false; }
}

/* ---------- 内嵌「提示词拆解」：pvsplitter://app/... 白名单静态资源 ---------- */
const SPLITTER_DIR = path.join(RENDERER_DIR, 'splitter');
const SPLITTER_FILES = new Set([
  'index.html', 'favicon.svg', 'css/app.css', 'src/app.js', 'src/pv-bridge.js', 'src/modal-guard.js',
  'src/core/compiler.js', 'src/core/model.js', 'src/core/parser.js', 'src/core/snapshot.js',
  'src/core/templates.js', 'src/core/text.js', 'src/core/validate.js',
]);
const SPLITTER_MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml; charset=utf-8',
};
// 与拆解台自带服务一致的 CSP，仅去掉 frame-ancestors / X-Frame-Options 以允许被主窗口同源嵌入
const SPLITTER_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

const isSplitterUrl = (url) => {
  try {
    const u = new URL(String(url || ''));
    return u.protocol === 'pvsplitter:' && u.host === 'app';
  } catch (_) { return false; }
};
const splitterFileCache = new Map(); // v0.2.24：白名单静态文件只读一次，切来切去不重复走磁盘

function registerSplitterProtocol() {
  const notFound = () => new Response('Not Found\n', {
    status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
  protocol.handle('pvsplitter', (request) => {
    try {
      const u = new URL(request.url);
      if (u.protocol !== 'pvsplitter:' || u.host !== 'app') return notFound();
      let rel = '';
      try { rel = decodeURIComponent(u.pathname || '/'); } catch (_) { return notFound(); }
      if (rel === '/' || rel === '') rel = '/index.html';
      if (rel.indexOf('\0') >= 0 || rel.indexOf('\\') >= 0) return notFound();
      const clean = rel.replace(/^\/+/, '');
      if (!SPLITTER_FILES.has(clean)) return notFound();
      let buf = splitterFileCache.get(clean);
      if (!buf) {
        buf = fs.readFileSync(path.join(SPLITTER_DIR, ...clean.split('/')));
        splitterFileCache.set(clean, buf);
      }
      return new Response(buf, {
        status: 200,
        headers: {
          'content-type': SPLITTER_MIME[path.extname(clean).toLowerCase()] || 'application/octet-stream',
          'cache-control': 'no-store',
          'content-security-policy': SPLITTER_CSP,
          'x-content-type-options': 'nosniff',
        },
      });
    } catch (_) {
      return notFound();
    }
  });
}

// v0.5.2 悬浮球缩小到 48px 球体（参照豆包桌面端悬浮图标量级），窗口只留球体 + 悬停提示的空间
const BALL_W = 92;
const BALL_H = 86;
const BALL_CX = 46; // 球心相对窗口左上角的横坐标
const BALL_CY = 32; // 球心相对窗口左上角的纵坐标
const BALL_KEEP = 56; // 拖拽时至少留在屏幕内的窗口宽度
const EDGE = 10;
const DRAG_INTERVAL = 16; // 约 60fps：原来 setInterval 不传间隔会以 0ms 空转

let ballWin = null;
let mainWin = null;
let tray = null;
// v0.8.1：Windows 通知区域按图标身份异步清理，退出流程需要给 Explorer 一个短暂宽限期（见 before-quit）。
const TRAY_DISPOSE_GRACE_MS = 300;
let trayDisposePending = false;
let trayDisposeGracePassed = false;
let trayDisposeTimer = null;
let quitCleanupDone = false;
let drag = null;
let hideFallback = null;
let badgeTimer = null;
let mainReady = false;
let shareWins = new Set();
const rendererReloadAt = new Map();
const RENDERER_RECOVERY_WINDOW_MS = 30000;
// 只信任主窗口 / 悬浮球这两个自有页面发来的敏感信令（拦截被注入页面或其它窗口冒名调用）
const fromMain = (e) => !!(mainWin && !mainWin.isDestroyed() && e && e.sender === mainWin.webContents);
const fromBall = (e) => !!(ballWin && !ballWin.isDestroyed() && e && e.sender === ballWin.webContents);
const contentsLabel = (wc) => {
  if (mainWin && !mainWin.isDestroyed() && mainWin.webContents === wc) return 'main';
  if (ballWin && !ballWin.isDestroyed() && ballWin.webContents === wc) return 'ball';
  if (helpWin && !helpWin.isDestroyed() && helpWin.webContents === wc) return 'help';
  if (shareWins && shareWins.has(wc)) return 'share';
  return 'other';
};

process.on('unhandledRejection', (err) => {
  diagnostics.record('unhandled-rejection', { error: errorFields(err) });
  console.error('[pv] unhandledRejection', err);
});
process.on('uncaughtExceptionMonitor', (err, origin) => {
  diagnostics.record('uncaught-exception', { origin, error: errorFields(err) });
});
app.on('child-process-gone', (_event, details) => {
  diagnostics.record('child-process-gone', {
    processType: String((details && details.type) || ''),
    reason: String((details && details.reason) || ''),
    exitCode: Number(details && details.exitCode),
    serviceName: String((details && details.serviceName) || ''),
  });
});

// ---------- 悬浮球位置持久化 ----------
const cfgPath = () => path.join(app.getPath('userData'), 'ball-pos.json');

function loadCfg() {
  try {
    return JSON.parse(fs.readFileSync(cfgPath(), 'utf8'));
  } catch (_) {
    return null;
  }
}

function saveCfg() {
  if (!ballWin || ballWin.isDestroyed()) return;
  try {
    const b = ballWin.getBounds();
    const target = cfgPath();
    const tmp = target + '.' + process.pid + '.tmp';
    const data = JSON.stringify({ x: b.x, y: b.y, v: 2 });
    try {
      // 先写临时文件再改名，进程在这瞬间被结束也不会留下半截 JSON 导致下次位置丢失
      fs.writeFileSync(tmp, data, 'utf8');
      fs.renameSync(tmp, target);
    } catch (_) {
      try { fs.unlinkSync(tmp); } catch (__) {}
      fs.writeFileSync(target, data, 'utf8');
    }
  } catch (_) {}
}

function clamp(v, min, max) {
  if (max < min) return min;
  return Math.max(min, Math.min(max, v));
}

// ---------- 角标同步 ----------
function pushBadge() {
  try {
    const n = store.inboxPending();
    if (ballWin && !ballWin.isDestroyed()) ballWin.webContents.send('badge', n);
    if (tray) tray.setToolTip(`PromptVault 提示词库 · 草稿待归位 ${n}`);
  } catch (_) {}
}

// ---------- 悬浮球 ----------
function createBall() {
  const { workArea } = screen.getPrimaryDisplay();
  const saved = loadCfg();
  let x = workArea.x + workArea.width - BALL_W - EDGE;
  let y = workArea.y + Math.round(workArea.height * 0.46) - BALL_H / 2;
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    x = saved.x;
    y = saved.y;
    // 旧版记的是 112×118 窗口左上角，按旧球心（56, 40）换算成同一位置，升级后球不跳
    if (saved.v !== 2) {
      x = saved.x + 56 - BALL_CX;
      y = saved.y + 40 - BALL_CY;
    }
  }
  const inView = screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return x + BALL_W > a.x && x < a.x + a.width && y + BALL_H > a.y && y < a.y + a.height;
  });
  if (!inView) {
    x = workArea.x + workArea.width - BALL_W - EDGE;
    y = workArea.y + Math.round(workArea.height * 0.46) - BALL_H / 2;
  }

  ballWin = new BrowserWindow({
    width: BALL_W,
    height: BALL_H,
    x,
    y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    focusable: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  ballWin.setAlwaysOnTop(true, 'screen-saver');
  ballWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  ballWin.loadFile(path.join(__dirname, 'renderer', 'ball.html'));

  ballWin.once('ready-to-show', () => {
    if (!ballWin || ballWin.isDestroyed()) return;
    ballWin.showInactive();
    buildTray();
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(pushBadge, 400);
  });

  ballWin.on('closed', () => {
    // 拖拽中窗口被销毁（注销 / 关机 / 异常）时停掉 60fps 定时器，避免定时器空转泄漏
    clearTimeout(badgeTimer);
    badgeTimer = null;
    stopDragTimer();
    drag = null;
    ballWin = null;
  });
}

// ---------- 主界面 ----------
function createMain() {
  const { workArea } = screen.getPrimaryDisplay();
  const width = Math.min(1520, Math.max(1240, workArea.width - 40));
  const height = Math.min(940, Math.max(740, workArea.height - 48));

  mainWin = new BrowserWindow({
    width,
    height,
    minWidth: 1180,
    minHeight: 720,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: true,
    maximizable: false,
    skipTaskbar: false,
    title: 'PromptVault 提示词库',
    icon: path.join(ASSETS, 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // v0.4.0：窗口被遮挡 / 最小化时也不让 Chromium 把计时器降频（搜索防抖、变量防抖落盘、提示条定时器都要准时）
      backgroundThrottling: false,
      // v0.3.11：自检脚本运行时给渲染层带一个标记，界面据此不弹「新版本更新说明」，避免遮挡自动化断言
      additionalArguments: SELF_TEST ? ['--pv-selftest'] : [],
    },
  });

  mainWin.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Electron 35+ 推荐用事件对象取值（旧签名 (_e, level, msg) 已弃用）
  if (DEV) mainWin.webContents.on('console-message', (e) => { try { console.log('[renderer]', e.message); } catch (_) {} });

  mainWin.once('ready-to-show', () => {
    if (!mainWin || mainWin.isDestroyed()) return;
    mainReady = true;
  });

  mainWin.on('close', (e) => {
    // v0.5.1：关闭主窗口（右上角 ✕ / Alt+F4 / 任务栏关闭）一律彻底退出：
    // 不再缩到托盘，后台同步定时器、剪贴板监听、悬浮球、托盘图标随 app.quit() 一起清理。
    // 仅「收起到悬浮球」（— 按钮 / Esc / 托盘切换）走 win:hide 保持后台常驻。
    if (appLifecycle.isQuitting) return;
    appLifecycle.isQuitting = true;
    // 不能在 close 回调里同步再调 app.quit()（会与本次关闭流程重入而退不掉）；
    // 放下一轮事件循环再走完整退出链路。
    setImmediate(() => { try { app.quit(); } catch (_) {} });
  });

  mainWin.on('closed', () => {
    stopCollectWatch();
    clearTimeout(hideFallback);
    hideFallback = null;
    mainWin = null;
    mainReady = false;
  });
}

function positionMainNearBall() {
  if (!mainWin || !ballWin) return;
  const b = ballWin.getBounds();
  const d = screen.getDisplayMatching(b);
  const wa = d.workArea;
  const mb = mainWin.getBounds();
  const w = mb.width;
  const h = mb.height;

  let x;
  const ballOnRight = b.x + b.width / 2 > wa.x + wa.width / 2;
  if (ballOnRight) {
    x = b.x + BALL_CX - w;
  } else {
    x = b.x + BALL_CX;
  }
  x = clamp(x, wa.x + 12, wa.x + wa.width - w - 12);
  let y = b.y + b.height / 2 - h / 2;
  y = clamp(y, wa.y + 12, wa.y + wa.height - h - 12);
  mainWin.setPosition(Math.round(x), Math.round(y));
}

function showMain() {
  log('showMain', mainWin && mainWin.isVisible());
  if (!mainWin) return;
  clearTimeout(hideFallback);
  hideFallback = null;
  if (mainWin.isMinimized()) mainWin.restore();
  positionMainNearBall();
  mainWin.show();
  mainWin.focus();
  if (mainReady && !mainWin.webContents.isDestroyed()) mainWin.webContents.send('ui:state', 'shown');
  pushBadge();
}

function hideMain(withAnim = true) {
  log('hideMain', withAnim, mainReady, !!(mainWin && mainWin.isVisible()));
  if (!mainWin || !mainWin.isVisible()) return;
  if (!withAnim) { clearTimeout(hideFallback); hideFallback = null; }
  if (withAnim && mainReady && !mainWin.webContents.isDestroyed()) {
    mainWin.webContents.send('ui:state', 'hiding');
    // 渲染层若因卡顿/崩溃没回调隐藏，主进程兜底，避免窗口卡在“正在隐藏”状态
    clearTimeout(hideFallback);
    hideFallback = setTimeout(() => {
      hideFallback = null;
      if (mainWin && mainWin.isVisible()) mainWin.hide();
    }, 400);
  } else {
    mainWin.hide();
  }
}

function toggleMain() {
  log('toggleMain', mainWin && mainWin.isVisible());
  if (!mainWin) return;
  if (mainWin.isVisible()) {
    hideMain(true);
  } else {
    showMain();
  }
}

// ---------- 悬浮球吸边 ----------
function snapBall() {
  if (!ballWin || ballWin.isDestroyed()) return;
  const b = ballWin.getBounds();
  const d = screen.getDisplayMatching(b);
  const wa = d.workArea;
  const centerX = b.x + b.width / 2;
  const x = centerX < wa.x + wa.width / 2 ? wa.x + EDGE : wa.x + wa.width - BALL_W - EDGE;
  const y = clamp(b.y, wa.y + EDGE, wa.y + wa.height - BALL_H - EDGE);
  ballWin.setPosition(Math.round(x), Math.round(y));
}

// ---------- 悬浮球拖拽 ----------
function stopDragTimer() {
  if (drag && drag.timer) {
    clearInterval(drag.timer);
    drag.timer = null;
  }
}

ipcMain.on('ball:drag-start', (e) => {
  if (!fromBall(e) || !ballWin || ballWin.isDestroyed()) return;
  stopDragTimer();
  drag = null;
  const p = screen.getCursorScreenPoint();
  const b = ballWin.getBounds();
  drag = {
    sx: p.x,
    sy: p.y,
    wx: b.x,
    wy: b.y,
    moved: false,
    lastX: p.x,
    lastY: p.y,
    timer: setInterval(() => {
      // 拖拽状态丢失或窗口已销毁：停表，避免 setInterval 永久空转
      if (!drag || !ballWin || ballWin.isDestroyed()) { stopDragTimer(); drag = null; return; }
      const cur = screen.getCursorScreenPoint();
      if (cur.x === drag.lastX && cur.y === drag.lastY) return; // 鼠标没动就不做无谓的窗口重排
      drag.lastX = cur.x;
      drag.lastY = cur.y;
      const dx = cur.x - drag.sx;
      const dy = cur.y - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      const d = screen.getDisplayNearestPoint(cur);
      const wa = d.workArea;
      const nx = clamp(drag.wx + dx, wa.x - BALL_W + BALL_KEEP, wa.x + wa.width - BALL_KEEP);
      const ny = clamp(drag.wy + dy, wa.y, wa.y + wa.height - BALL_H);
      ballWin.setPosition(Math.round(nx), Math.round(ny));
    }, DRAG_INTERVAL),
  };
});

ipcMain.on('ball:drag-end', (e) => {
  if (!fromBall(e) || !drag) return;
  const moved = drag.moved;
  stopDragTimer();
  drag = null;
  log('drag-end moved=', moved);
  if (moved) {
    snapBall();
    saveCfg();
  } else {
    toggleMain();
  }
});

// ---------- 主界面窗口控制 ----------
ipcMain.on('win:hide', (e) => { if (!fromMain(e)) return; log('ipc win:hide'); hideMain(false); });
ipcMain.on('win:quit', (e) => {
  if (!fromMain(e)) return;
  appLifecycle.isQuitting = true;
  app.quit();
});
// Electron 45：clipboard.writeText() 返回 Promise，必须 await，否则写入失败会被吞掉、还可能在写完前就回复成功
ipcMain.handle('clipboard:write', async (_e, text) => {
  try { await clipboard.writeText(String(text ?? '')); return true; } catch (_) { return false; }
});
// v0.3.10 快速捕获 / 编辑弹窗「剪贴板」按钮：读取系统剪贴板里的纯文本（读不到或异常一律回空串，不抛给渲染层）
// v0.3.11 适配 Electron 45：clipboard.readText() 变成异步（返回 Promise）；统一 await 后再回字符串，两种版本都兼容
ipcMain.handle('clipboard:read', async () => {
  try { return String((await clipboard.readText()) || ''); } catch (_) { return ''; }
});

/* ---------- v0.4.5 分组收集：剪贴板盒子池监听（只在盒子池打开时轮询） ----------
   Electron 45 的 clipboard.read() 返回 ClipboardItem[]：逐个看 types 里有没有 image/*，有就取 Blob；
   先判图片（网页复制图片常同时附带文字），没有图片再看文本。每次轮询用内容指纹比对，
   只有出现「新的一次复制」才发给渲染层；启动监听时先记下当前剪贴板作为基线，旧内容不会误收。 */
const COLLECT_POLL_MS = 380;
const COLLECT_MAX_BYTES = 80 * 1024 * 1024; // 与素材库单张图片上限一致
// 文字同样设上限：一次误复制整份文档/日志（几十 MB）时不做跨进程搬运，避免界面卡死
const COLLECT_MAX_TEXT = 1024 * 1024;
let collectWatchTimer = null;
let collectWatchGen = 0;
let collectWatchKey = '';
let collectPollBusy = false;

async function readCollectClipboard() {
  let imagePng = null;
  let text = '';
  const legacyClipboard = /** @type {any} */ (clipboard); // 旧版 Electron 兼容分支的 readImage（Electron 45 类型里已删除）
  try { text = String((await clipboard.readText()) || ''); } catch (_) { text = ''; }
  try {
    if (typeof clipboard.read === 'function') {
      const items = (await clipboard.read()) || [];
      for (const it of items) {
        const types = (it && it.types) || [];
        const mime = types.find((t) => /^image\/png$/i.test(t)) || types.find((t) => /^image\//i.test(t));
        if (!mime) continue;
        const blob = await it.getType(mime);
        if (!blob) continue;
        const imageBlob = /** @type {Blob} */ (blob); // image/* 一定是 Blob；ClipboardBookmark 只用于文件书签类型
        if (/^image\/png$/i.test(mime)) {
          const buf = Buffer.from(await imageBlob.arrayBuffer());
          if (buf.length) { imagePng = buf; break; }
        } else {
          const img = nativeImage.createFromBuffer(Buffer.from(await imageBlob.arrayBuffer()));
          if (img && !img.isEmpty()) {
            const png = img.toPNG();
            if (png && png.length) { imagePng = png; break; }
          }
        }
      }
    } else if (typeof legacyClipboard.readImage === 'function') {
      // 旧版 Electron 兜底（当前 Electron 45 已移除 readImage）
      const img = legacyClipboard.readImage();
      if (img && !img.isEmpty()) {
        const png = img.toPNG();
        if (png && png.length) imagePng = png;
      }
    }
  } catch (_) { /* 剪贴板暂不可读就按空内容处理，下个周期再试 */ }
  if (imagePng && imagePng.length) {
    if (imagePng.length > COLLECT_MAX_BYTES) {
      // 超限图片只通知一次「太大没收」，不要继续往下走把随图附带的文字误收进文字池
      return { key: 'bigimg:' + imagePng.length, payload: { kind: 'toolarge', what: 'image', size: imagePng.length } };
    }
    const hash = crypto.createHash('md5').update(imagePng).digest('hex');
    return { key: 'img:' + hash, payload: { kind: 'image', dataUrl: 'data:image/png;base64,' + imagePng.toString('base64') } };
  }
  const rawText = String(text || '');
  if (rawText.trim()) {
    if (rawText.length > COLLECT_MAX_TEXT) {
      // 超长文字只按「长度 + 首尾 4KB 指纹」识别这一次复制：不再每 380ms 对整段大文本重算 MD5
      const n = rawText.length;
      const tail = n > 4096 ? rawText.slice(n - 4096) : '';
      const sig = crypto.createHash('md5').update(rawText.slice(0, 4096) + '\n' + tail).digest('hex');
      return { key: 'bigtxt:' + n + ':' + sig, payload: { kind: 'toolarge', what: 'text', size: n } };
    }
    const hash = crypto.createHash('md5').update(rawText).digest('hex');
    return { key: 'txt:' + hash, payload: { kind: 'text', text: rawText } };
  }
  return { key: 'empty', payload: null };
}

async function collectWatchTick(gen) {
  if (gen !== collectWatchGen || collectPollBusy || !collectWatchTimer) return;
  collectPollBusy = true;
  try {
    const r = await readCollectClipboard();
    if (gen !== collectWatchGen || !collectWatchTimer) return;
    if (r.key !== collectWatchKey) {
      collectWatchKey = r.key;
      if (r.payload && mainWin && !mainWin.isDestroyed()) {
        mainWin.webContents.send('collect:clipboard', r.payload);
      }
    }
  } catch (_) {
    /* 单次轮询异常忽略，下个周期继续 */
  } finally {
    if (gen === collectWatchGen) collectPollBusy = false;
  }
}

async function startCollectWatch() {
  collectWatchGen++;
  const gen = collectWatchGen;
  if (collectWatchTimer) { clearInterval(collectWatchTimer); collectWatchTimer = null; }
  collectPollBusy = false;
  collectWatchKey = '';
  let baseKey = 'empty';
  try { baseKey = (await readCollectClipboard()).key || 'empty'; } catch (_) { baseKey = 'empty'; }
  if (gen !== collectWatchGen) return false; // 等基线期间已被 stop / 重新 start，放弃这次启动
  collectWatchKey = baseKey;
  collectWatchTimer = setInterval(() => { collectWatchTick(gen); }, COLLECT_POLL_MS);
  return true;
}

function stopCollectWatch() {
  collectWatchGen++;
  if (collectWatchTimer) { clearInterval(collectWatchTimer); collectWatchTimer = null; }
  collectWatchKey = '';
  collectPollBusy = false;
  return true;
}

ipcMain.handle('collect:watch-start', async (e) => {
  if (!fromMain(e)) return false;
  try { return await startCollectWatch(); } catch (_) { return false; }
});
ipcMain.handle('collect:watch-stop', (e) => (fromMain(e) ? stopCollectWatch() : false));

/* ============================================================
   数据层 IPC（全部走本地 JSON，写入即持久化）
   v0.5.0：写入型通道失败时返回 { __pvError, pvCode } 失败信封（preload 会转成抛错），
   不再用「空数据库 / ok:true」这样的安全缺省值冒充成功；只读与系统类通道仍保留原来的兜底值。
   ============================================================ */
const withBadge = (db) => { pushBadge(); return db; };

/* 会改库的通道：回调抛错或写盘失败时必须让界面知道，不能假装成功 */
const CHANGE_CHANNELS = new Set([
  'inbox:add', 'inbox:update', 'inbox:remove', 'inbox:promote',
  'round:add', 'round:update', 'round:final', 'round:verdict', 'round:rollback', 'round:slot', 'round:setPools', 'round:addRefs', 'round:addOutputs',
  'line:vars', 'line:star', 'line:meta', 'line:delete', 'line:delete-many',
  'folder:create', 'folder:rename', 'folder:delete', 'tag:rename', 'tag:delete', 'folder:restore', 'tag:restore',
  'trash:restore', 'trash:purge', 'trash:empty',
  'asset:pick', 'asset:clip', 'collect:saveImages', 'extra:import', 'extra:gc', 'share:create', 'sync:scan',
]);
const pvErr = (message, code) => {
  /** @type {Error & { pvCode?: any }} */
  const e = new Error(message);
  e.pvCode = code;
  return e;
};

function handle(channel, fn, fallback) {
  ipcMain.handle(channel, async (e, ...args) => {
    let beforeSeq = -1;
    try { beforeSeq = store.getPersistStatus().seq; } catch (_) {}
    try {
      // v0.5.0：损坏/缺失的包只剩索引摘要，不让界面修改或删除它（改了也写不回去，删了还可能清掉原包目录）
      if ((channel === 'line:vars' || channel === 'line:star' || channel === 'line:meta' || channel === 'line:delete') && store.isDamagedLine(args[0])) {
        throw pvErr('这个素材包的正文文件损坏或丢失了；为避免覆盖或清掉原文件，暂时不能修改或删除它', 'damaged');
      }
      if (channel === 'line:delete-many' && Array.isArray(args[0]) && args[0].some((id) => store.isDamagedLine(id))) {
        throw pvErr('所选素材包里有正文文件损坏或丢失的包；为避免覆盖或清掉原文件，暂时不能删除，请先单独处理它', 'damaged');
      }
      const result = await fn(e, ...args);
      // 写盘是否真的成功，以 store 的 persist 结果为准（即使 store 函数没有抛错、返回了旧的 publicDB）
      let st = null;
      try { st = store.getPersistStatus(); } catch (_) {}
      if (st && st.seq !== beforeSeq && !st.ok) throw pvErr(st.error || '保存失败，改动尚未写入磁盘', 'persist');
      if (channel === 'line:vars' && st && !st.ok) throw pvErr(st.error || '保存失败，改动尚未写入磁盘', 'persist');
      return result;
    } catch (err) {
      diagnostics.record('ipc-failed', { channel: String(channel || ''), error: errorFields(err) });
      console.error('[pv] IPC failed:', channel, err && err.stack ? err.stack : err);
      if (err && err.pvCode) {
        return { __pvError: String(err.message || '操作失败'), pvCode: String(err.pvCode) };
      }
      if (CHANGE_CHANNELS.has(channel)) {
        return { __pvError: (err && err.message) ? String(err.message) : '操作失败', pvCode: 'ipc' };
      }
      try {
        return typeof fallback === 'function' ? fallback() : fallback;
      } catch (_) {
        return null;
      }
    }
  });
}

/* v0.5.0 关窗同步兜底保存变量：渲染层 beforeunload 里用 ipcRenderer.sendSync 等这里真正写完再退出。
   必须保证每条路径都给 e.returnValue 赋值，否则渲染进程会一直卡在等待里。 */
ipcMain.on('line:vars-sync', (e, items) => {
  let result = { ok: true, failed: [] };
  try {
    if (!fromMain(e)) { e.returnValue = { ok: false, error: 'forbidden', failed: [] }; return; }
    const list = Array.isArray(items) ? items.slice(0, 500) : [];
    list.forEach((it) => {
      try {
        if (!it || typeof it.lineId !== 'string') return;
        if (store.isDamagedLine(it.lineId)) { result.ok = false; result.failed.push(it.lineId); return; }
        const beforeSeq = store.getPersistStatus().seq;
        store.setVars(it.lineId, it.vars);
        const st = store.getPersistStatus();
        if (st.seq !== beforeSeq && !st.ok) { result.ok = false; result.failed.push(it.lineId); }
      } catch (_) { result.ok = false; result.failed.push(it && it.lineId); }
    });
    if (!result.ok) result.error = '变量保存失败，改动可能还没写入磁盘';
  } catch (_) { result = { ok: false, failed: [], error: '变量保存失败' }; }
  e.returnValue = result;
});

const safeDB = () => {
  try { return store.publicDB(); } catch (_) {
    return { lines: [], rounds: [], inbox: [], trash: [], assets: [], shares: [], folders: [], paths: {} };
  }
};

handle('db:get', () => store.publicDB(), safeDB);

handle('inbox:add', (_e, p) => withBadge(store.addInbox(p)), safeDB);
handle('inbox:update', (_e, id, p) => store.updateInbox(id, p), safeDB);
handle('inbox:remove', (_e, id) => withBadge(store.inboxRemove(id)), safeDB);
handle('inbox:promote', (_e, id) => { const r = store.promoteInbox(id); pushBadge(); return r; }, () => ({ db: safeDB(), lineId: null }));

handle('round:add', (_e, lineId, payload) => store.addRound(lineId, payload), () => ({ db: safeDB(), roundId: null }));
handle('round:update', (_e, id, patch) => store.updateRound(id, patch), safeDB);
handle('round:final', (_e, id) => store.setFinal(id), safeDB);
handle('round:verdict', (_e, id, v) => store.setVerdict(id, v), safeDB);
handle('round:rollback', (_e, id) => store.rollbackRound(id), () => ({ db: safeDB(), roundId: null }));
handle('round:slot', (_e, roundId, slot, assetId) => store.setSlot(roundId, slot, assetId), safeDB);
handle('round:setPools', (_e, roundId, pools) => store.setRoundPools(roundId, pools), safeDB);

// 变量自动保存很频繁：只回一个 ok，不回传整库（上万条记录时避免每次输入都搬运 / 序列化整份数据）
handle('line:vars', (_e, lineId, vars) => { store.setVars(lineId, vars); return { ok: true }; }, () => ({ ok: false }));
handle('line:star', (_e, lineId, starred) => store.setStar(lineId, starred), safeDB);
// 删除整条素材包 → 先进回收站（可恢复）；彻底删除/清空时才清理库内无引用图片，用户原处文件不动
handle('line:delete', (_e, lineId) => store.trashLine(lineId), safeDB);
// v0.3.1 多选批量删除（只写一次盘）：一次把所选多条素材包移入回收站，可恢复
handle('line:delete-many', (_e, lineIds) => store.trashLines(lineIds), safeDB);
// v0.2.22 归属管理：标题 / 文件夹 / 标签（新建 · 重命名 · 删除 · 合并）
handle('line:meta', (_e, lineId, patch) => store.updateLineMeta(lineId, patch), () => ({ ok: false, error: '保存失败', db: safeDB() }));
handle('tag:rules', () => store.tagRules(), () => ({ version: 2, defaults: ['待整理'], autoMax: 3, maxTagLen: 8, where: '', categories: [] }));
handle('folder:create', (_e, name) => store.createFolder(name), () => ({ ok: false, error: '新建失败', db: safeDB() }));
handle('folder:rename', (_e, from, to) => store.renameFolder(from, to), () => ({ ok: false, error: '重命名失败', db: safeDB() }));
handle('folder:delete', (_e, name) => store.deleteFolder(name), () => ({ ok: false, error: '删除失败', db: safeDB() }));
handle('tag:rename', (_e, from, to) => store.renameTag(from, to), () => ({ ok: false, error: '重命名失败', db: safeDB() }));
handle('tag:delete', (_e, name) => store.deleteTag(name), () => ({ ok: false, error: '删除失败', db: safeDB() }));
// v0.2.23 撤销删除（文件夹 / 标签）
handle('folder:restore', (_e, name, lineIds, inboxIds) => store.restoreFolder(name, lineIds, inboxIds), () => ({ ok: false, error: '撤销失败', db: safeDB() }));
handle('tag:restore', (_e, name, lineIds) => store.restoreTag(name, lineIds), () => ({ ok: false, error: '撤销失败', db: safeDB() }));
handle('trash:restore', (_e, id) => store.trashRestore(id), () => ({ db: safeDB(), lineId: null }));
handle('trash:purge', (_e, id) => store.trashPurge(id), () => ({ db: safeDB(), removedAssets: 0 }));
handle('trash:empty', () => store.trashEmpty(), () => ({ db: safeDB(), removedAssets: 0 }));

handle('pkg:build', (_e, roundId, tool, override) => store.buildPackage(roundId, tool, override), '');
handle('pkg:queue', (_e, roundId, tool, override) => store.buildQueue(roundId, tool, override), []);

/* ---------- 素材入库（选择文件 / 剪贴板 / 拖出） ---------- */
function dialogParent() {
  const focused = BrowserWindow.getFocusedWindow();
  if (focused && !focused.isDestroyed()) return focused;
  return mainWin && !mainWin.isDestroyed() && mainWin.isVisible() ? mainWin : null;
}

function showOpenDialog(opts) {
  const parent = dialogParent();
  return parent ? dialog.showOpenDialog(parent, opts) : dialog.showOpenDialog(opts);
}
/** v0.5.3：另存 / 导出对话框默认落在程序目录内的 PromptVault-data\exports，不预设到“下载/文档”等程序目录外的位置 */
function exportsDir() {
  try { const p = store.getPaths(); return (p && p.exports) || ''; } catch (_) { return ''; }
}
/** v0.7.1：「全部下载」落盘用——目标文件夹里已有同名文件时不覆盖，自动改成「名字 (2).ext」「名字 (3).ext」… */
function uniqueSavePath(dir, name) {
  const safe = String(name || 'file').replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+$/, '_') || 'file';
  const ext = path.extname(safe);
  const stem = ext ? safe.slice(0, -ext.length) : safe;
  let p = path.join(dir, safe);
  for (let i = 2; i < 1000 && fs.existsSync(p); i++) p = path.join(dir, `${stem} (${i})${ext}`);
  return p;
}
/** v0.7.1：把一组补充文件（[{id,name}]）各复制一份进 dir；返回 { saved: 落盘文件名[], missing: 副本丢失[], failed: [{name,error}] } */
function saveExtrasInto(dir, list) {
  const saved = [], missing = [], failed = [];
  for (const it of Array.isArray(list) ? list : []) {
    const f = store.findExtraFile(it && it.id);
    if (!f || !fs.existsSync(f.file)) { missing.push(String((it && it.name) || (f && f.name) || '')); continue; }
    try {
      const out = uniqueSavePath(dir, f.name || (it && it.name) || ('file' + (f.ext || '')));
      fs.copyFileSync(f.file, out);
      saved.push(path.basename(out));
    } catch (err) {
      failed.push({ name: f.name || (it && it.name) || '', error: (err && err.message) || '写入失败' });
    }
  }
  return { saved, missing, failed };
}

async function pickImageFile() {
  const r = await showOpenDialog({
    title: '选择图片（会复制一份进素材库）',
    properties: ['openFile'],
    filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }],
  });
  if (r.canceled || !r.filePaths.length) return null;
  return store.importAsset(r.filePaths[0]);
}

handle('asset:pick', async (e, opts = {}) => {
  if (opts.multi) {
    // 多选：用于快速捕获图片池 / 追加参考图；全部复制进库（批量只写一次 data.json）
    const r = await showOpenDialog({
      title: '选择图片（可多选，都会复制进素材库）',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }],
    });
    if (r.canceled || !r.filePaths.length) return { db: store.publicDB(), assetIds: [], failed: 0, skipped: 0 };
    // limit = 图片池还剩几格：只导入这么多张，多选超出的不复制进库（不留无引用孤儿素材）
    const asked = Number(opts.limit);
    const limit = Number.isFinite(asked) && asked > 0 ? Math.min(64, Math.floor(asked)) : null;
    const { assets, failed, skipped } = store.importAssets(r.filePaths, limit);
    return { db: store.publicDB(), assetIds: assets.map((a) => a.id), failed, skipped: skipped || 0 };
  }
  const a = await pickImageFile();
  if (!a) return { db: store.publicDB(), assetId: null };
  if (opts.roundId && opts.slot) return { db: store.setSlot(opts.roundId, opts.slot, a.id), assetId: a.id };
  return { db: store.publicDB(), assetId: a.id };
}, () => ({ db: safeDB(), assetId: null, assetIds: [], failed: 0, skipped: 0 }));

handle('round:addRefs', (_e, roundId, assetIds) => withBadge(store.addRefs(roundId, assetIds)), safeDB);
handle('round:addOutputs', (_e, roundId, assetIds) => withBadge(store.addOutputs(roundId, assetIds)), safeDB);

handle('asset:clip', async (_e, opts = {}) => {
  const a = await store.importClipboardImage(); // v0.3.11：Electron 45 读剪贴板图片是异步的
  if (!a) return { db: store.publicDB(), assetId: null, empty: true };
  if (opts.roundId && opts.slot) return { db: store.setSlot(opts.roundId, opts.slot, a.id), assetId: a.id };
  return { db: store.publicDB(), assetId: a.id };
}, () => ({ db: safeDB(), assetId: null, empty: true }));

// v0.4.6 分组收集「录入词库」：盒子池每池最多 8 行 64 格，成品 + 附图合计最多 128 张
handle('collect:saveImages', (e, dataUrls) => {
  if (!fromMain(e)) return { db: store.publicDB(), assetIds: [], failed: Array.isArray(dataUrls) ? dataUrls.length : 0 };
  const r = store.importImageDataUrls(Array.isArray(dataUrls) ? dataUrls.slice(0, 128) : []);
  return { db: store.publicDB(), assetIds: r.ids, failed: r.failed };
}, () => ({ db: safeDB(), assetIds: [], failed: 0 }));

/* ---------- 补充文件（复制进 userData/files/）与大图另存 / 定位 ---------- */
handle('extra:pick', async (_e, opts = {}) => {
  const r = await showOpenDialog({
    title: '选择补充文件（任意格式，会复制一份进库里 files 文件夹）',
    properties: ['openFile', 'multiSelections'],
  });
  if (r.canceled || !r.filePaths.length) return { files: [], skipped: [], canceled: true };
  return store.importExtraFiles(r.filePaths, opts || {});
}, () => ({ files: [], skipped: [], canceled: true, error: true }));

handle('extra:import', (_e, filePaths, opts = {}) => {
  const list = (Array.isArray(filePaths) ? filePaths : []).filter((x) => typeof x === 'string' && x);
  return store.importExtraFiles(list, opts && typeof opts === 'object' ? opts : {});
}, () => ({ files: [], skipped: [], error: true }));

handle('extra:open', async (_e, fileId) => {
  const f = store.findExtraFile(fileId);
  if (!f) return { ok: false, error: 'notfound' };
  if (!fs.existsSync(f.file)) return { ok: false, error: 'missing', name: f.name };
  const err = await shell.openPath(f.file);
  return err ? { ok: false, error: err, name: f.name } : { ok: true, name: f.name };
}, () => ({ ok: false, error: 'error' }));

/** v0.7.0：补充文件「下载（另存为窗口）」——把库里 files/ 的副本另存一份到用户选的位置，库里的不动 */
handle('extra:saveAs', async (_e, fileId) => {
  if (SELF_TEST) return { ok: false, selfTest: true };
  const f = store.findExtraFile(fileId);
  if (!f) return { ok: false, error: 'notfound' };
  if (!fs.existsSync(f.file)) return { ok: false, error: 'missing', name: f.name };
  const baseDir = exportsDir();
  const defaultPath = baseDir ? path.join(baseDir, f.name || ('file' + f.ext)) : (f.name || ('file' + f.ext));
  const ext = String(f.ext || path.extname(f.file) || '.dat').replace('.', '');
  const opts = {
    title: '下载补充文件（另存为；库里这份不动）',
    defaultPath,
    filters: [{ name: (ext || '文件').toUpperCase(), extensions: [ext || '*'] }, { name: '所有文件', extensions: ['*'] }],
  };
  const parent = dialogParent();
  const res = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts);
  if (!res || res.canceled || !res.filePath) return { ok: false, canceled: true };
  try {
    fs.copyFileSync(f.file, res.filePath);
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : '写入失败' };
  }
  return { ok: true, path: res.filePath, name: f.name || '' };
}, () => ({ ok: false, error: 'error' }));

/** v0.7.1：补充文件「全部下载」——选一个文件夹，把这一轮全部补充文件各复制一份进去（库里副本不动；重名自动加 (2)，不覆盖） */
handle('extra:saveAll', async (_e, files) => {
  if (SELF_TEST) return { ok: false, selfTest: true };
  const list = (Array.isArray(files) ? files : []).filter((x) => x && typeof x === 'object').slice(0, 500);
  if (!list.length) return { ok: false, error: 'empty' };
  let r;
  try {
    r = await showOpenDialog({
      title: '选择保存全部补充文件的文件夹（点「全部保存到该文件夹」即开始下载）',
      buttonLabel: '全部保存到该文件夹',
      properties: ['openDirectory', 'createDirectory'],
    });
  } catch (err) {
    return { ok: false, error: (err && err.message) || '打不开文件夹选择框' };
  }
  const dir = r && !r.canceled && r.filePaths && r.filePaths[0];
  if (!dir) return { ok: false, canceled: true };
  const { saved, missing, failed } = saveExtrasInto(dir, list);
  if (!saved.length) return { ok: false, error: missing.length ? 'missing' : 'failed', dir, saved, missing, failed };
  return { ok: true, dir, saved, missing, failed };
}, () => ({ ok: false, error: 'error' }));

handle('extra:gc', () => store.cleanupOrphanFiles(), 0);

handle('asset:saveAs', async (_e, assetId) => {
  const a = store.getAssetRaw(assetId);
  if (!a || !a.file || !fs.existsSync(a.file)) return { ok: false, error: 'missing' };
  const ext = (path.extname(a.file) || '.png').toLowerCase();
  const baseDir = exportsDir();
  const defaultPath = baseDir ? path.join(baseDir, a.name || ('image' + ext)) : (a.name || ('image' + ext));
  const opts = {
    title: '另存大图（库里原图不受影响）',
    defaultPath,
    filters: [{ name: '图片', extensions: [ext.replace('.', '')] }, { name: '所有文件', extensions: ['*'] }],
  };
  const parent = dialogParent();
  const res = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts);
  if (!res || res.canceled || !res.filePath) return { ok: false, canceled: true };
  try {
    fs.copyFileSync(a.file, res.filePath);
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : '写入失败' };
  }
  return { ok: true, path: res.filePath, name: a.name || '' };
}, () => ({ ok: false, error: 'error' }));

handle('asset:reveal', (_e, assetId) => {
  const a = store.getAssetRaw(assetId);
  if (!a || !a.file || !fs.existsSync(a.file)) return false;
  shell.showItemInFolder(a.file);
  return true;
}, false);

ipcMain.on('asset:drag', (e, assetId) => {
  if (!fromMain(e)) return;
  const a = store.getAssetRaw(assetId);
  // v0.3.7：源文件已被手动删除 / 移动时不再带着不存在的路径去 startDrag（会抛错并留下一条无效拖拽）
  if (!a || typeof a.file !== 'string' || !a.file || !fs.existsSync(a.file)) return;
  try {
    const iconSrc = a.thumb && fs.existsSync(a.thumb) ? a.thumb : a.file;
    let icon = nativeImage.createFromPath(iconSrc);
    if (!icon.isEmpty()) icon = icon.resize({ width: 72 });
    e.sender.startDrag({ file: a.file, icon });
  } catch (err) {
    log('drag error', err && err.message);
  }
});

/* ---------- v0.6.0 大图预览悬浮工具栏：旋转 / 裁切 / 编辑后另存 / OCR 文字识别 ----------
   - 全部只读原图：旋转、裁切都在内存里做，结果用 PNG dataURL 回给渲染层做「编辑中的预览」；
     用户点「另存为」才写到用户选择的位置，库里原图永远不动。
   - OCR：rapidocr-node（Apache-2.0）+ 随包内置的 RapidOCR PP-OCRv4 mobile 模型（src/ocr-models），
     完全离线、不下载、不写程序目录外的文件；识别结果直接写入剪贴板。 */
const imgedit = require('./imgedit');
const ocr = require('./ocr');

/** 当前预览图来源：优先用渲染层传来的编辑中图片（已旋转 / 裁切），否则读库里原图 */
function lbEditSource(payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  if (typeof p.dataUrl === 'string' && p.dataUrl) return { dataUrl: p.dataUrl };
  const a = p.assetId ? store.getAssetRaw(p.assetId) : null;
  if (!a || !a.file || !fs.existsSync(a.file)) throw new Error('库里的图片文件不在了');
  return { file: a.file };
}

ipcMain.handle('lb:rotate', async (e, payload) => {
  if (!fromMain(e)) return { ok: false, error: 'forbidden' };
  try {
    const r = imgedit.rotateCW(lbEditSource(payload));
    return { ok: true, dataUrl: r.dataUrl, w: r.w, h: r.h };
  } catch (err) {
    return { ok: false, error: (err && err.message) || '旋转失败' };
  }
});

ipcMain.handle('lb:crop', async (e, payload) => {
  if (!fromMain(e)) return { ok: false, error: 'forbidden' };
  try {
    const p = payload && typeof payload === 'object' ? payload : {};
    const r = imgedit.crop(lbEditSource(p), p.rect);
    return { ok: true, dataUrl: r.dataUrl, w: r.w, h: r.h };
  } catch (err) {
    return { ok: false, error: (err && err.message) || '裁切失败' };
  }
});

ipcMain.handle('lb:saveEdited', async (e, payload) => {
  if (!fromMain(e)) return { ok: false, error: 'forbidden' };
  try {
    const p = payload && typeof payload === 'object' ? payload : {};
    if (typeof p.dataUrl !== 'string' || !p.dataUrl) return { ok: false, error: '没有可保存的图片' };
    const img = imgedit.loadImage({ dataUrl: p.dataUrl });
    const rawName = path.basename(String(p.name || 'image.png')).replace(/[\\/:*?"<>|]/g, '_') || 'image.png';
    const baseDir = exportsDir();
    const defaultPath = baseDir ? path.join(baseDir, rawName) : rawName;
    const opts = {
      title: '另存为（选择存放位置，库里原图不受影响）',
      defaultPath,
      filters: [
        { name: 'PNG 图片', extensions: ['png'] },
        { name: 'JPEG 图片', extensions: ['jpg', 'jpeg'] },
      ],
    };
    const parent = dialogParent();
    const res = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts);
    if (!res || res.canceled || !res.filePath) return { ok: false, canceled: true };
    let outPath = res.filePath;
    if (!path.extname(outPath)) outPath += '.png'; // 没写扩展名按 PNG 存，避免存出没后缀的文件
    fs.writeFileSync(outPath, imgedit.encodeForFile(img, outPath));
    return { ok: true, path: outPath, name: rawName };
  } catch (err) {
    return { ok: false, error: (err && err.message) || '保存失败' };
  }
});

ipcMain.handle('lb:ocr', async (e, payload) => {
  if (!fromMain(e)) return { ok: false, error: 'forbidden' };
  try {
    const p = payload && typeof payload === 'object' ? payload : {};
    let buf;
    if (typeof p.dataUrl === 'string' && p.dataUrl) buf = imgedit.dataUrlToBuffer(p.dataUrl);
    else {
      const a = p.assetId ? store.getAssetRaw(p.assetId) : null;
      if (!a || !a.file || !fs.existsSync(a.file)) return { ok: false, error: '库里的图片文件不在了' };
      buf = fs.readFileSync(a.file);
    }
    const r = await ocr.recognizeBuffer(buf);
    if (r.text) { try { await clipboard.writeText(r.text); } catch (_) { /* 剪贴板暂时不可写时仍把文字回给界面 */ } }
    return { ok: true, text: r.text, lines: r.lines, ms: r.ms };
  } catch (err) {
    return { ok: false, error: (err && err.message) || '识别失败' };
  }
});

/* ---------- v0.6.1 帮助：独立窗口打开离线操作手册 ----------
   - 不挂 preload、不开 Node、开沙箱：手册只是一张静态文档，不需要任何系统能力；
   - 已经开着就还原 / 提到最前面，重复点「帮助」不会开出一堆窗口；
   - show:false 等手册加载完成再显示，文件缺失或加载失败不会闪一个空白窗口。 */
let helpWin = null;
async function openHelpWindow() {
  if (helpWin && !helpWin.isDestroyed()) {
    try {
      if (helpWin.isMinimized()) helpWin.restore();
      helpWin.show();
      helpWin.focus();
      return { ok: true, focused: true };
    } catch (_) { /* 窗口状态异常时走下面重建 */ helpWin = null; }
  }
  if (!fs.existsSync(HELP_FILE)) return { ok: false, error: '找不到操作手册文件（docs/PromptVault-操作手册.html）' };
  const w = new BrowserWindow({
    width: 1180,
    height: 860,
    minWidth: 860,
    minHeight: 600,
    show: false,
    title: 'PromptVault · 操作手册',
    backgroundColor: '#EEF2F7',
    autoHideMenuBar: true,
    icon: path.join(ASSETS, 'icon.ico'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  helpWin = w;
  try { w.setMenu(null); } catch (_) {}
  w.on('closed', () => { if (helpWin === w) helpWin = null; });
  // ready-to-show 就显示（内容已可绘制，不用等全部资源）；加载失败会在 catch 里立刻销毁，不会留空白窗
  w.once('ready-to-show', () => { if (helpWin === w && !w.isDestroyed()) w.show(); });
  try {
    await w.loadFile(HELP_FILE);
  } catch (err) {
    try { if (!w.isDestroyed()) w.destroy(); } catch (_) {}
    if (helpWin === w) helpWin = null;
    return { ok: false, error: (err && err.message) || '手册加载失败' };
  }
  if (helpWin !== w || w.isDestroyed()) return { ok: false, error: '手册窗口已关闭' };
  w.show();
  w.focus();
  return { ok: true, opened: true };
}

/* ---------- 分享快照（只读窗口用最小权限 preload，不暴露写入接口） ---------- */
function openShareWindow(token) {
  const w = new BrowserWindow({
    width: 780,
    height: 960,
    minWidth: 640,
    minHeight: 600,
    title: 'PromptVault · 只读快照',
    backgroundColor: '#F4F4F2',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'share-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  shareWins.add(w);
  w.on('closed', () => shareWins.delete(w));
  w.loadFile(path.join(__dirname, 'renderer', 'share.html'), { query: { token } });
  return w;
}

handle('share:create', (_e, roundId) => {
  const r = store.shareCreate(roundId);
  if (!r) return { token: null, db: store.publicDB() };
  return { token: r.token, snapshot: r.snapshot, db: store.publicDB() };
}, () => ({ token: null, db: safeDB() }));
handle('share:get', (_e, token) => store.shareGet(token), null);
handle('share:open', (_e, token) => {
  const t = String(token || '');
  if (!/^[a-z0-9]{6,40}$/i.test(t)) return false;
  // v0.2.24：先确认快照还在（旧链接 / 已删轮次），不再打开一个空白分享窗
  if (!store.shareGet(t)) return false;
  openShareWindow(t);
  return true;
}, false);
handle('share:exportHtml', async (_e, roundId) => {
  const name = store.shareHtmlName(roundId) || 'PV_只读分享.html';
  const baseDir = exportsDir();
  const defaultPath = baseDir ? path.join(baseDir, name) : name;
  const opts = {
    title: '导出只读 HTML（单文件，可发给别人用浏览器打开）',
    defaultPath,
    filters: [{ name: 'HTML 文件', extensions: ['html'] }],
  };
  const parent = dialogParent();
  const res = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts);
  if (!res || res.canceled || !res.filePath) return { ok: false, canceled: true };
  return store.exportShareHtml(roundId, res.filePath);
}, () => ({ ok: false, error: true }));

/* ---------- 导出 ---------- */
handle('export:pack', async (_e, lineId) => {
  const r = await showOpenDialog({ title: '选择导出位置（会新建 PV_主线名 文件夹）', defaultPath: exportsDir() || undefined, properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
  return store.exportPackTo(lineId, r.filePaths[0]);
}, () => ({ ok: false, error: true }));

handle('export:comfy', async (_e, roundId) => {
  const res = store.comfyExport(roundId);
  if (res && res.json) { try { await clipboard.writeText(String(res.json)); } catch (_) {} }
  return res;
}, null);

handle('app:help', () => openHelpWindow(), () => ({ ok: false, error: '打开操作手册失败' }));

handle('app:openData', async () => {
  try {
    const p = store.getPaths();
    if (!p || !p.root) return false;
    const err = await shell.openPath(p.root);
    return !err;
  } catch (_) { return false; }
}, false);

/* v0.4.2 来源链接：用系统默认浏览器打开；主进程兜底只放行 http / https（渲染层传来的任何字符串都不直接交给系统）
   自检（SELF_TEST）时只记录 URL、不真的弹浏览器，方便断言「点图标打开的是规范化后的来源链接」 */
let lastExternalUrl = '';
/** v0.7.2 精简：网址校验与 store.js 的 cleanSourceUrl 是同一套规则，复用同一份实现（只放行 http/https） */
const normalizeHttpUrl = (raw) => store.cleanSourceUrl(raw);
// v0.6.2：抽出 openExternalUrl，渲染层的「打开来源链接」与主进程的「关于 / 开发者主页」共用同一套 http/https 校验
async function openExternalUrl(raw) {
  const url = normalizeHttpUrl(raw);
  if (!url) return { ok: false, error: '只支持 http:// 或 https:// 开头的网址' };
  lastExternalUrl = url;
  if (SELF_TEST) return { ok: true, url, test: true };
  try {
    await shell.openExternal(url);
    return { ok: true, url };
  } catch (err) {
    return { ok: false, error: (err && err.message) || '系统默认浏览器打不开这个链接' };
  }
}
handle('app:openExternal', (_e, raw) => openExternalUrl(raw), () => ({ ok: false, error: '打开链接失败' }));
// v0.8.3：仅用户主动点击时查询公开 GitHub Releases；不下载、不执行、不保存更新包。
// SELF_TEST/常规自检永不触网；正式进程仍由用户在设置页明确点击触发（无启动请求、无轮询）。
handle('app:checkUpdate', () => {
  if (SELF_TEST) return { ok: false, code: 'selftest', error: '自检模式不访问网络' };
  return updateCheck.checkForUpdate({ currentVersion: APP_VERSION });
}, () => ({ ok: false, code: 'ipc', error: '检查更新失败' }));

/* ---------- v0.8.4：免安装目录版自动更新（用户确认后才下载 → SHA-256 校验 → 解压 → 退出替换 → 重启） ---------- */
let updateInFlight = false;
let updateRestarting = false;
let updateAbort = null;
function sendUpdateProgress(payload) {
  try {
    if (mainWin && !mainWin.isDestroyed() && mainWin.webContents && !mainWin.webContents.isDestroyed()) {
      mainWin.webContents.send('update:progress', payload || null);
    }
  } catch (_) {}
}
function updateFail(code, error) {
  if (error) sendUpdateProgress({ phase: 'error', percent: 0, message: error });
  return { ok: false, code: code || 'update', error: error || '自动更新失败' };
}
handle('app:installUpdate', async () => {
  if (SELF_TEST) return { ok: false, code: 'selftest', error: '自检模式不访问网络' };
  if (updateInFlight) return { ok: false, code: 'busy', error: '已有更新任务正在进行，请稍候' };
  if (!app.isPackaged) return { ok: false, code: 'dev', error: '自动更新仅支持免安装目录版；开发或自检模式请手动更新' };
  updateInFlight = true;
  updateRestarting = false;
  const appDir = path.dirname(app.getPath('exe'));
  try {
    sendUpdateProgress({ phase: 'check', percent: 0, message: '正在确认最新正式版本…' });
    const release = await updateCheck.checkForUpdate({ currentVersion: APP_VERSION });
    const plan = updater.planUpdate(release, { version: APP_VERSION, appDir, isPackaged: app.isPackaged, platform: process.platform });
    if (!plan.ok) return updateFail(plan.code, plan.error);
    const writable = updater.checkDirWritable(appDir);
    if (!writable.ok) return updateFail(writable.code, writable.error);
    const sizeMb = (plan.size / 1024 / 1024).toFixed(0);
    const answer = await dialog.showMessageBox(mainWin, {
      type: 'question',
      title: '自动更新 PromptVault',
      buttons: ['立即更新并重启', '取消'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      message: `发现新版本 v${plan.version}`,
      detail: `当前 v${APP_VERSION}。将从 GitHub 官方发布页下载更新包（约 ${sizeMb} MB），校验 SHA-256 后自动重启并替换程序文件。\n\n提示词与素材数据保存在 PromptVault-data 目录，不会被删除或改动。更新期间请勿断电或强制结束进程。`,
    });
    if (answer.response !== 0) {
      sendUpdateProgress({ phase: 'cancelled', percent: 0, message: '已取消更新' });
      return { ok: false, code: 'cancelled', error: '已取消更新' };
    }
    const hash = await updater.resolveExpectedSha256(plan, {});
    if (!hash.ok || !hash.sha256) return updateFail(hash.code, hash.error);
    const stage = updater.stageDirFor(appDir, plan.version);
    try {
      updater.resetStage(stage);
      const zipFile = path.join(stage, 'update.zip');
      const ac = new AbortController();
      updateAbort = ac;
      let lastPct = -1;
      let lastAt = 0;
      sendUpdateProgress({ phase: 'download', percent: 0, message: '正在从 GitHub 官方发布下载更新包…' });
      const dl = await updater.httpDownload({
        url: plan.downloadUrl,
        destFile: zipFile,
        expectedSha256: hash.sha256,
        expectedSize: plan.size,
        signal: ac.signal,
        onProgress: (received, total) => {
          const pct = total > 0 ? Math.min(100, Math.floor((received / total) * 100)) : 0;
          const now = Date.now();
          if (pct !== lastPct && (now - lastAt >= 400 || pct === 100)) {
            lastPct = pct;
            lastAt = now;
            sendUpdateProgress({ phase: 'download', percent: pct, received, total, message: `正在下载更新包… ${pct}%` });
          }
        },
      });
      updateAbort = null;
      if (!dl.ok) {
        try { updater.resetStage(stage); } catch (_) {}
        return updateFail(dl.code, dl.error);
      }
      sendUpdateProgress({ phase: 'extract', percent: 100, message: '下载完成且校验通过；正在解压并检查更新包…' });
      const ex = await updater.safeExtractZip(zipFile, path.join(stage, 'extract'));
      if (!ex.ok) {
        try { updater.resetStage(stage); } catch (_) {}
        return updateFail(ex.code, ex.error);
      }
      const logFile = updater.updateLogPath();
      const scriptPath = updater.writeApplyScript(path.join(stage, 'apply-update.ps1'));
      const launched = updater.launchApplyScript(scriptPath, {
        appDir, newDir: ex.newDir, stageDir: stage, waitPid: process.pid, logFile,
      });
      if (!launched.ok) {
        try { updater.resetStage(stage); } catch (_) {}
        return updateFail(launched.code, launched.error);
      }
      try { diagnostics.record('update-apply-launched', { version: plan.version }); } catch (_) {}
      updateRestarting = true;
      sendUpdateProgress({ phase: 'restart', percent: 100, message: '更新准备完成，软件即将自动重启并完成替换…' });
      setTimeout(() => { try { app.quit(); } catch (_) {} }, 1500);
      return { ok: true, restarting: true, version: plan.version };
    } catch (err) {
      try { updater.resetStage(stage); } catch (_) {}
      try { diagnostics.record('update-install-failed', { error: errorFields(err) }); } catch (_) {}
      return updateFail('update', '自动更新失败：' + ((err && err.message) || '未知错误'));
    }
  } catch (err) {
    try { diagnostics.record('update-install-failed', { error: errorFields(err) }); } catch (_) {}
    return updateFail('update', '自动更新失败：' + ((err && err.message) || '未知错误'));
  } finally {
    updateAbort = null;
    if (!updateRestarting) updateInFlight = false;
  }
}, () => ({ ok: false, code: 'ipc', error: '自动更新失败' }));
handle('app:cancelUpdate', () => {
  if (updateInFlight && updateAbort) {
    try { updateAbort.abort(); } catch (_) {}
    return { ok: true, cancelled: true };
  }
  return { ok: false, cancelled: false, error: '当前没有可取消的更新下载' };
});

/* ---------- v0.6.2 关于 PromptVault（托盘「关于」弹窗 + 开发者信息） ---------- */
function aboutInfo() {
  return {
    name: 'PromptVault 提示词库',
    version: APP_VERSION,
    developer: APP_DEV.name,
    url: APP_DEV.url,
    copyright: APP_DEV.copyright,
    license: 'MIT',
  };
}
async function showAboutDialog() {
  const info = aboutInfo();
  try {
    const res = await dialog.showMessageBox({
      type: 'info',
      title: '关于 PromptVault 提示词库',
      message: 'PromptVault 提示词库  v' + info.version,
      detail: '开发者：' + info.developer + '\n联系方式：' + info.url + '\n\n' + info.copyright + '\n开源许可：MIT License',
      buttons: ['访问开发者主页', '关闭'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    const open = !!(res && res.response === 0);
    if (open) await openExternalUrl(APP_DEV.url);
    return { ok: true, opened: open, info };
  } catch (err) {
    log('about dialog failed', err && err.message);
    return { ok: false, error: (err && err.message) || '无法显示关于信息' };
  }
}

/* ---------- v0.2.26 团队同步：可配置共享位置（v0.6.3 起）+ 定时上传/收取（纯本机读写，不联网、不开端口） ---------- */
const SYNC_SCAN_MS = 60 * 60 * 1000;   // 每 60 分钟自动检测 / 收取一次
const SYNC_UPLOAD_TICK_MS = 30 * 1000; // 每 30 秒看一次是否到 12:00 / 19:30 上传点
let syncTimer = null;
let uploadTimer = null;
let syncBootTimer = null;    // v0.3.7：启动后的一次性延时任务也保存句柄，退出时统一清理
let uploadBootTimer = null;

/** 带超时的共享位置检测（异步）：共享盘没连 / 无权限时 1.5 秒内返回 false，不卡启动也不卡界面 */
function shareAccessible() {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; clearTimeout(timer); resolve(!!v); };
    const timer = setTimeout(() => finish(false), 1500);
    try {
      const dir = store.syncShareDir();
      if (!dir) { finish(false); return; } // v0.6.3：还没设置共享位置 → 直接算离线，不去 stat
      Promise.resolve(fs.promises.stat(dir)).then((st) => finish(st && st.isDirectory())).catch(() => finish(false));
    } catch (_) { finish(false); }
  });
}

function sendSyncEvent(res, state) {
  try {
    if (mainWin && !mainWin.isDestroyed() && mainWin.webContents && !mainWin.webContents.isDestroyed()) {
      mainWin.webContents.send('sync:state', { res: res || null, state: state || null });
    }
  } catch (_) {}
}
async function currentSyncState() {
  const online = await shareAccessible();
  return store.syncState(online);
}
/** 自动收件：每 60 分钟一次（启动 8 秒后先跑一次）；v0.7.2 起同步开关（底栏「同步开/关」）关掉时不自动收；连不上共享就静默跳过并推送离线状态 */
async function runAutoSync() {
  try {
    if (!store.syncAutoOn()) { sendSyncEvent(null, await currentSyncState()); return; } // 同步关：只存本地，不自动收发
    const online = await shareAccessible();
    if (!online) { sendSyncEvent(null, store.syncState(false)); return; }
    const res = store.syncScan();
    sendSyncEvent(res, store.syncState(true));
  } catch (e) { console.error('[pv] auto sync failed', e && e.message); }
}
/** 定时上传：每天 12:00 与 19:30，开关为绿（upload=true）才发；连不上不标记，下个周期自动重试 */
async function runUploadTick() {
  try {
    const due = store.syncUploadTick(new Date());
    if (!due || !due.due) return;
    const online = await shareAccessible();
    if (!online) { sendSyncEvent(null, store.syncState(false)); return; }
    const res = store.syncSend({ all: false });
    if (res && res.ok) store.syncUploadDone(due.rank);
    // v0.3.2 修复：这里原来发的是 { type:'send', res } 包装对象，渲染层按 res.sent / res.images 读不到字段，
    // 自动上传成功后既不提示、还可能被误当成收件。改为把 type 合进结果本身（与 syncScan 的返回结构保持同层）。
    sendSyncEvent(res ? Object.assign({ type: 'send' }, res) : null, store.syncState(true));
  } catch (e) { console.error('[pv] auto upload failed', e && e.message); }
}
function startSyncLoop() {
  if (syncTimer) clearInterval(syncTimer);
  if (uploadTimer) clearInterval(uploadTimer);
  if (syncBootTimer) clearTimeout(syncBootTimer);
  if (uploadBootTimer) clearTimeout(uploadBootTimer);
  syncBootTimer = setTimeout(runAutoSync, 8000); // 启动后等窗口先出来再收一次
  syncTimer = setInterval(runAutoSync, SYNC_SCAN_MS);
  uploadBootTimer = setTimeout(runUploadTick, 3000);
  uploadTimer = setInterval(runUploadTick, SYNC_UPLOAD_TICK_MS);
}

handle('sync:state', async () => currentSyncState(), null);
handle('sync:setUpload', async (_e, on) => {
  const r = store.syncSetUpload(!!on);
  return { ok: !!(r && r.ok), upload: !!(r && r.upload), state: await currentSyncState() };
}, () => ({ ok: false, state: null }));
/* v0.6.3：共享位置可配置 —— 保存新位置（留空＝清除），并立刻把新状态推给界面其它部位（底栏状态行 / 开关提示） */
handle('sync:setDir', async (_e, dir) => {
  const r = store.syncSetDir(dir);
  const state = await currentSyncState();
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || '保存失败', state };
  sendSyncEvent(null, state);
  return { ok: true, dir: r.dir, exists: r.exists, changed: r.changed, state };
}, () => ({ ok: false, error: '保存共享位置失败', state: null }));
/* 「选择…」按钮：系统文件夹选择框（自检模式不弹系统框，直接告诉调用方；取消返回 canceled） */
handle('sync:pickDir', async () => {
  if (SELF_TEST) return { ok: false, selfTest: true };
  try {
    const r = await showOpenDialog({ title: '选择团队同步共享文件夹', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
    return { ok: true, path: r.filePaths[0] };
  } catch (e) {
    return { ok: false, error: (e && e.message) || '打不开文件夹选择框' };
  }
}, () => ({ ok: false, error: '打不开文件夹选择框' }));

handle('sync:scan', async () => {
  if (!store.syncShareDir()) {
    // v0.6.3：还没设置共享位置 —— 不报「连不上」，直接说清原因
    return { res: { ok: false, unset: true, error: '还没设置共享文件夹（打开「偏好设置 → 参数设置 → 团队同步 · 共享文件夹」填写）' }, db: null, state: store.syncState(false) };
  }
  const online = await shareAccessible();
  if (!online) {
    // 连不上共享：忽略错误不弹窗，只回离线状态
    return { res: { ok: false, offline: true, error: '共享地址暂时连不上' }, db: null, state: store.syncState(false) };
  }
  const res = store.syncScan();
  return { res, db: store.publicDB(), state: store.syncState(true) };
}, () => ({ res: { ok: false, error: '收取失败' }, db: null, state: null }));

/* ---------- v0.7.0 团队化：署名 / 手动发送 / 打开共享文件夹 / 团队面板 / 导出团队看板 ---------- */
handle('sync:setName', async (_e, raw) => {
  const r = store.syncSetName(raw);
  const state = await currentSyncState();
  if (r && r.ok) sendSyncEvent(null, state);
  return { ok: !!(r && r.ok), error: (r && r.error) || '', name: r && r.name, changed: !!(r && r.changed), state };
}, () => ({ ok: false, error: '保存署名失败', state: null }));

handle('sync:sendNow', async () => {
  if (!store.syncShareDir()) return { res: { ok: false, unset: true, error: '还没设置共享文件夹（打开「偏好设置 → 参数设置 → 团队同步 · 共享文件夹」填写）' }, state: store.syncState(false) };
  const online = await shareAccessible();
  if (!online) return { res: { ok: false, offline: true, error: '共享地址暂时连不上' }, state: store.syncState(false) };
  const res = store.syncSend({ all: false });
  const state = store.syncState(true);
  if (res && res.ok) sendSyncEvent(Object.assign({ type: 'send', manual: true }, res), state); // 通知底栏等刷新（渲染层对 manual 不重复弹提示）
  return { res, state };
}, () => ({ res: { ok: false, error: '发送失败' }, state: null }));

handle('sync:openShare', async () => {
  const dir = store.syncShareDir();
  if (!dir) return { ok: false, unset: true, error: '还没设置共享文件夹' };
  if (!store.syncState().online) return { ok: false, offline: true, error: '共享文件夹打不开（共享盘没连上 / 没权限？）' };
  if (SELF_TEST) return { ok: false, selfTest: true };
  const err = await shell.openPath(dir);
  return err ? { ok: false, error: err } : { ok: true, dir };
}, () => ({ ok: false, error: 'error' }));

handle('sync:panel', async () => {
  const online = await shareAccessible();
  const panel = store.syncPanel(online);
  return { ok: true, panel };
}, () => ({ ok: false, panel: null }));

handle('sync:exportBoard', async () => {
  const r = store.exportTeamBoard();
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || '导出失败' };
  let opened = false;
  if (!SELF_TEST) {
    try { const err = await shell.openPath(r.file); opened = !err; } catch (_) { opened = false; }
  }
  return { ok: true, file: r.file, name: r.name, opened };
}, () => ({ ok: false, error: '导出失败' }));

// ---------- 托盘（直接用打包图标，不再依赖截图异步回调，启动更快也更可靠） ----------
// v0.6.2：菜单模板抽成函数，托盘与自检共用；新增「关于 PromptVault（开发者：jimmy-白石）」
/** @returns {Electron.MenuItemConstructorOptions[]} */
function trayMenuTemplate() {
  return [
    { label: '打开提示词库', click: () => showMain() },
    {
      label: '显示 / 隐藏悬浮球',
      click: () => {
        if (!ballWin || ballWin.isDestroyed()) return;
        ballWin.isVisible() ? ballWin.hide() : ballWin.showInactive();
      },
    },
    {
      label: '打开数据目录（data.json / 素材库）',
      click: () => {
        try { const p = store.getPaths(); if (p && p.root) shell.openPath(p.root); } catch (_) {}
      },
    },
    { type: 'separator' },
    {
      label: '关于 PromptVault（开发者：' + APP_DEV.name + '）',
      click: () => { void showAboutDialog(); },
    },
    { type: 'separator' },
    {
      label: '退出 PromptVault',
      click: () => {
        appLifecycle.isQuitting = true;
        app.quit();
      },
    },
  ];
}
function buildTray() {
  if (tray) return;
  try {
    let icon = nativeImage.createFromPath(path.join(ASSETS, 'icon.ico'));
    if (icon.isEmpty()) icon = nativeImage.createFromPath(path.join(ASSETS, 'icon.png'));
    if (icon.isEmpty()) return;
    icon = icon.resize({ width: 16, height: 16 });
    tray = new Tray(icon);
    tray.setToolTip('PromptVault 提示词库');
    const menu = Menu.buildFromTemplate(trayMenuTemplate());
    tray.setContextMenu(menu);
    tray.on('click', () => toggleMain());
    pushBadge();
  } catch (err) {
    log('tray init failed', err && err.message);
  }
}

/**
 * v0.8.1：销毁托盘图标并解除引用。只销毁一次；返回值表示本次是否真的移除了一个托盘对象。
 * Electron 的 tray.destroy() 最终调用 Shell_NotifyIcon(NIM_DELETE)，Explorer 处理该消息是异步的。
 */
function disposeTrayForQuit() {
  if (!tray) return false;
  const dying = tray;
  tray = null;
  try { dying.removeAllListeners(); } catch (_) {}
  try { dying.destroy(); } catch (_) {}
  return true;
}

/** 退出前的资源清理只跑一次；真正的进程终止由 before-quit 的托盘宽限期决定。 */
function cleanupRuntimeForQuit() {
  if (quitCleanupDone) return;
  quitCleanupDone = true;
  try { handleGuard.stop(); } catch (_) {}
  stopCollectWatch();
  stopDragTimer();
  drag = null;
  clearTimeout(hideFallback);
  hideFallback = null;
  clearTimeout(badgeTimer);
  badgeTimer = null;
  if (syncTimer) { clearInterval(syncTimer); syncTimer = null; }
  if (uploadTimer) { clearInterval(uploadTimer); uploadTimer = null; }
  if (syncBootTimer) { clearTimeout(syncBootTimer); syncBootTimer = null; }
  if (uploadBootTimer) { clearTimeout(uploadBootTimer); uploadBootTimer = null; }
  // v0.8.2：before-quit 可能在 app ready 之前触发（例如第二实例拿不到单实例锁、启动失败提前退出，
  // 或覆盖率采集把 quit 延后到 ready 之前）。Electron 的 globalShortcut 在 ready 前不可用，会直接抛错；
  // 此时还没有注册过任何快捷键，无需也不应调用 unregisterAll()。
  if (app.isReady()) {
    try { globalShortcut.unregisterAll(); } catch (_) {}
  }
  // v0.6.0：退出时顺手释放 OCR 引擎（释放失败不影响退出）
  try { ocr.closeEngine(); } catch (_) {}
}

// ---------- 安全加固：禁止页面新开窗口 / 跳出渲染层目录 / 挂 webview ----------
app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const guard = (ev, url) => { if (!isAppFileUrl(url) && !isSplitterUrl(url) && !isHelpFileUrl(url)) ev.preventDefault(); };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);
  contents.on('will-attach-webview', (ev) => ev.preventDefault());
  // v0.7.2：渲染进程异常退出/无响应/主文档加载失败写入本机诊断日志。
  contents.on('render-process-gone', (_event, details) => {
    const reason = String((details && details.reason) || 'unknown');
    const exitCode = Number((details && details.exitCode) || 0);
    const windowLabel = contentsLabel(contents);
    diagnostics.record('render-process-gone', { window: windowLabel, reason, exitCode });
    if (reason === 'clean-exit' || contents.isDestroyed()) return;
    // 自动恢复渲染进程；同一 webContents 30 秒内只恢复一次，避免页面自身崩溃时无限重载。
    const now = Date.now();
    const last = rendererReloadAt.get(contents.id) || 0;
    if (now - last < RENDERER_RECOVERY_WINDOW_MS) {
      diagnostics.record('renderer-recovery-suppressed', { window: windowLabel, reason });
      return;
    }
    rendererReloadAt.set(contents.id, now);
    try {
      diagnostics.record('renderer-reload-scheduled', { window: windowLabel, reason });
      contents.reload();
    } catch (err) {
      diagnostics.record('renderer-reload-failed', { window: windowLabel, error: errorFields(err) });
    }
  });
  contents.on('unresponsive', () => diagnostics.record('renderer-unresponsive', { window: contentsLabel(contents) }));
  contents.on('responsive', () => diagnostics.record('renderer-responsive', { window: contentsLabel(contents) }));
  contents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame) return;
    diagnostics.record('did-fail-load', {
      window: contentsLabel(contents),
      errorCode: Number(errorCode),
      errorDescription: String(errorDescription || ''),
      url: String(validatedURL || '').slice(0, 300),
    });
  });
});

// ---------- 应用生命周期 ----------
app.whenReady().then(async () => {
  if (!gotLock) return;
  diagnostics.record('app-start', {
    version: APP_VERSION,
    packaged: !!app.isPackaged,
    electron: process.versions.electron,
    platform: process.platform,
    arch: process.arch,
  });
  // 安全加固（v0.3.2）：本应用只用本地文件与剪贴板，不需要摄像头 / 麦克风 / 通知 / 地理位置等任何浏览器权限；
  // 统一拒绝，避免渲染层被注入后借用系统权限。
  try {
    const ses = session.defaultSession;
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
  } catch (e) {
    console.warn('[pv] permission hardening failed', e && e.message);
  }
  try {
    registerSplitterProtocol();
  } catch (e) {
    diagnostics.record('splitter-protocol-init-failed', { error: errorFields(e) });
    console.error('[pv] splitter protocol init failed', e);
  }
  try {
    store.init();
  } catch (e) {
    diagnostics.record('store-init-failed', { error: errorFields(e) });
    console.error('[pv] store init failed', e);
  }
  // v0.2.26：启动时检测共享位置能不能访问；能访问继续启动，不能访问只记日志并忽略这个错误
  // v0.6.3：还没设置共享位置时静默跳过，不刷无意义的警告
  try {
    const syncDir = store.syncShareDir();
    if (syncDir && !(await shareAccessible())) console.warn('[pv] shared folder unavailable, continue local:', syncDir);
  } catch (_) {}
  createBall();
  createMain();
  buildTray();
  try { startSyncLoop(); } catch (e) {
    diagnostics.record('sync-loop-start-failed', { error: errorFields(e) });
    console.error('[pv] sync loop start failed', e && e.message);
  }
  try { handleGuard.start(); } catch (_) {}

  try {
    globalShortcut.register('CommandOrControl+Alt+Space', () => toggleMain());
  } catch (_) {}

  screen.on('display-removed', () => { if (!drag) snapBall(); });
  screen.on('display-metrics-changed', () => { if (!drag) snapBall(); });
}).catch((err) => {
  // v0.2.24：启动链路任何异常都留下日志，不再静默变成「无窗口」的未处理 Promise 拒绝
  diagnostics.record('app-startup-failed', { error: errorFields(err) });
  console.error('[pv] app startup failed', err);
});

app.on('second-instance', () => {
  if (!gotLock) return;
  if (!mainWin) createMain();
  showMain();
});

app.on('before-quit', (event) => {
  appLifecycle.isQuitting = true;
  // v0.8.1：先移走托盘图标，再清理其余资源。不要在此处直接退出：Windows Explorer 通过异步消息移除
  // 通知区域按钮，若进程在同一轮事件循环里结束，旧实现会留下“幽灵图标”，直到鼠标掠过通知区域才消失。
  if (disposeTrayForQuit()) {
    trayDisposePending = true;
    diagnostics.record('quit-tray-disposed', { graceMs: TRAY_DISPOSE_GRACE_MS });
  }
  cleanupRuntimeForQuit();
  if (trayDisposePending && !trayDisposeGracePassed) {
    // 推迟真正的退出，让 Explorer 有时间处理 NIM_DELETE。期间再次调用 app.quit 也继续等待同一个定时器。
    event.preventDefault();
    if (!trayDisposeTimer) {
      // 先隐藏自有窗口：用户点击退出时界面立即消失，随后只等托盘清理完成。
      try {
        for (const win of BrowserWindow.getAllWindows()) {
          if (win && !win.isDestroyed()) win.hide();
        }
      } catch (_) {}
      trayDisposeTimer = setTimeout(() => {
        trayDisposeTimer = null;
        trayDisposeGracePassed = true;
        diagnostics.record('quit-tray-grace-elapsed', { graceMs: TRAY_DISPOSE_GRACE_MS });
        try { app.quit(); } catch (_) {}
      }, TRAY_DISPOSE_GRACE_MS);
    }
  }
});

// 兜底：即使某个退出路径绕过了 before-quit 的宽限期检查，也会在 will-quit 再次确保托盘已移除。
app.on('will-quit', () => {
  disposeTrayForQuit();
  if (trayDisposeTimer) { clearTimeout(trayDisposeTimer); trayDisposeTimer = null; }
});

app.on('window-all-closed', () => {
  // 由托盘 + 悬浮球常驻，不自动退出
});

app.on('activate', () => {
  if (!mainWin) createMain();
  showMain();
});

// 供自检脚本（tools/shot.js）获取窗口引用
if ((/** @type {any} */ (module)).parent) {
  module.exports = {
    getMainWin: () => mainWin, getBallWin: () => ballWin, getHelpWin: () => helpWin, showMain, hideMain,
    // v0.6.2：开发者信息自检——关于弹窗内容、托盘菜单模板与「关于」入口
    getAboutInfo: () => aboutInfo(),
    getTrayMenuTemplate: () => trayMenuTemplate(),
    showAboutDialog,
    // v0.4.2：自检脚本断言来源链接是否真的走到了主进程（SELF_TEST 下只记录，不弹浏览器）
    getLastExternalUrl: () => lastExternalUrl,
    resetLastExternalUrl: () => { lastExternalUrl = ''; return lastExternalUrl; },
    // v0.4.5：自检脚本断言分组收集的剪贴板监听只在盒子池打开时运行
    isCollectWatching: () => !!collectWatchTimer,
    // v0.7.1：补充文件「全部下载」的落盘逻辑（重名自动加 (2)），直接给自检调用
    uniqueSavePath,
    saveExtrasInto,
    getDiagnostics: () => diagnostics,
  };
}
