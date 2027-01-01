/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.7.2 代码体检回归：
   A. 静态：死代码已清理（app.js / store.js 里不再有从未读取的变量与函数）、网址校验复用 store.cleanSourceUrl
   B. 网址校验（打开来源链接 / 开发者主页共用的那套）：只放行 http/https；javascript: / data: / file: 一律拒绝；补 https://；超长拒绝
   C. 共享文件夹里的超大 JSON 文件不拖垮主进程：
      - 65 MB 的超大 bundle.json 被当作坏包跳过（bad +1），不读取、不卡住
      - 9 MB 的超大 manifest.json 被跳过，仍照常读小 bundle.json 正常处理
      - acks/ 下 2 MB 的超大签收条被忽略，正常签收条照常读出
   D. 补充文件 id 只认 f_ 安全 id：路径穿越 / 奇怪字符直接返回 null */
const { readAppSource, readStoreSource } = require('./source-bundles');
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');

const ROOT = path.join(__dirname, '..');
const UD = tempDir('test-audit-ud');
const SYNC = tempDir('test-audit-sync');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(UD); rm(SYNC);
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC;
app.setPath('userData', UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 90000);

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
function sparse(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(file, 'w');
  try { fs.ftruncateSync(fd, bytes); } finally { fs.closeSync(fd); }
}

app.whenReady().then(() => {
  try {
    // ---------- A. 静态：死代码清理 + 网址校验去重 ----------
    const srcApp = readAppSource();
    const srcStore = readStoreSource();
    const srcMain = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
    check('DEAD_CODE_REMOVED',
      !srcApp.includes('SYN_KEYS') && !srcApp.includes('teamCache') && !srcApp.includes('setCapTarget')
      && !srcApp.includes('lastOcrText') && !/function expand\(tok\)/.test(srcApp)
      && !srcStore.includes('markAllDirty') && !srcStore.includes('lastBackupDay') && !srcStore.includes('wroteCfg'),
      { app: true, store: true });
    check('URL_VALIDATOR_DEDUPED',
      srcMain.includes('const normalizeHttpUrl = (raw) => store.cleanSourceUrl(raw);')
      && !srcMain.includes('function normalizeHttpUrl(raw)')
      && srcStore.includes('defaultParams, cleanSourceUrl,'),
      { ok: true });

    const store = require('../src/store.js');

    // ---------- B. 网址校验行为（去重前后必须完全一致） ----------
    const csu = store.cleanSourceUrl;
    check('URL_REJECTS_JS', csu('javascript:alert(1)') === '' && csu('JavaScript:alert(1)') === '', csu('javascript:alert(1)'));
    check('URL_REJECTS_DATA_FILE_MAILTO',
      csu('data:text/html,<b>x</b>') === '' && csu('file:///C:/Windows/win.ini') === '' && csu('mailto:a@b.com') === '',
      { d: csu('data:text/html,x'), f: csu('file:///C:/x') });
    check('URL_ACCEPTS_HTTP_AND_ADDS_HTTPS',
      csu('http://example.com') === 'http://example.com/' && csu('example.com/a b') === 'https://example.com/a%20b'
      && csu('  https://example.com/x?q=1  ') === 'https://example.com/x?q=1',
      { a: csu('http://example.com'), b: csu('example.com/a b') });
    check('URL_REJECTS_EMPTY_AND_LONG',
      csu('') === '' && csu(null) === '' && csu('https://example.com/' + 'a'.repeat(2100)) === '',
      { n: csu('https://example.com/' + 'a'.repeat(2100)).length });

    // ---------- C. 共享文件夹里的超大 JSON 不拖垮主进程 ----------
    store.init();
    // C1. 65 MB 的超大 bundle.json：当作坏包跳过（bad=1），不解析、不崩溃
    const bigDir = path.join(SYNC, 'pv_超大包_20270101-000001_big');
    sparse(path.join(bigDir, 'bundle.json'), 65 * 1024 * 1024);
    const t0 = Date.now();
    const scan1 = store.syncScan();
    const ms1 = Date.now() - t0;
    check('BIG_BUNDLE_TREATED_AS_BAD',
      scan1 && scan1.ok === true && scan1.bad === 1 && scan1.added === 0 && scan1.updated === 0 && ms1 < 5000,
      { bad: scan1 && scan1.bad, added: scan1 && scan1.added, ms: ms1 });

    // C2. 9 MB 的超大 manifest.json：跳过清单，仍照常读小 bundle.json（空包：正常处理，不算坏包）
    const manDir = path.join(SYNC, 'pv_大清单_20270101-000002_man');
    fs.mkdirSync(manDir, { recursive: true });
    sparse(path.join(manDir, 'manifest.json'), 9 * 1024 * 1024);
    fs.writeFileSync(path.join(manDir, 'bundle.json'), JSON.stringify({
      format: 'pv-sync', version: 1, installId: 'pv_othercolleague1', sender: '体检同事',
      createdAt: Date.now(), lines: [],
    }));
    const scan2 = store.syncScan();
    check('BIG_MANIFEST_FALLS_BACK_TO_SMALL_BUNDLE',
      scan2 && scan2.ok === true && scan2.bad === 0 && scan2.bundles === 1 && scan2.skipped === 0,
      { bad: scan2 && scan2.bad, bundles: scan2 && scan2.bundles, skipped: scan2 && scan2.skipped });

    // C3. acks/ 超大签收条被忽略；正常签收条照常读出
    const ackDir = path.join(SYNC, 'acks');
    fs.mkdirSync(ackDir, { recursive: true });
    sparse(path.join(ackDir, 'pv_超大包__pv_spammer.json'), 2 * 1024 * 1024);
    fs.writeFileSync(path.join(ackDir, 'pv_正常包__pv_abc123.json'), JSON.stringify({
      format: 'pv-ack', version: 1, bundle: 'pv_正常包', by: { name: '体检同事乙', installId: 'pv_abc123' }, at: Date.now(),
    }));
    const acks = store.syncReadAcks(SYNC);
    check('BIG_ACK_IGNORED_SMALL_ACK_READ',
      !acks['pv_超大包'] && Array.isArray(acks['pv_正常包']) && acks['pv_正常包'].length === 1
      && acks['pv_正常包'][0].name === '体检同事乙' && acks['pv_正常包'][0].installId === 'pv_abc123',
      { keys: Object.keys(acks), ack: acks['pv_正常包'] });

    // ---------- D. 补充文件 id 防路径穿越 ----------
    check('EXTRA_FILE_ID_REJECTS_TRAVERSAL',
      store.findExtraFile('../../data.json') === null && store.findExtraFile('..\\..\\x') === null
      && store.findExtraFile('f_../x') === null && store.findExtraFile('') === null && store.findExtraFile(null) === null,
      { ok: true });

    // ---------- E. 依赖告警回归（v0.7.2 工程优化批：rapidocr-node 传递依赖经 overrides 固定到修复版） ----------
    // rapidocr-node@0.3.4 把 fastify/zod 锁死在有安全公告的版本上，上游暂未发新版。
    // 静态断言锁文件与 overrides 一致（离线可跑）；再尝试在线跑一次 npm audit 做兜底。
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
    const lockVer = (name) => {
      const entry = lock.packages && lock.packages['node_modules/' + name];
      return entry && entry.version ? String(entry.version) : '';
    };
    const cmpVer = (a, b) => {
      const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
      for (let i = 0; i < 3; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0 ? 1 : -1; }
      return 0;
    };
    const ov = pkg.overrides || {};
    check('DEPS_AUDIT_OVERRIDES_PRESENT',
      ov.fastify === '5.12.10' && ov.zod === '4.6.7' && pkg.dependencies['rapidocr-node'] === '0.3.4',
      { fastify: ov.fastify, zod: ov.zod, rapidocr: pkg.dependencies['rapidocr-node'] });
    // GHSA-389g-gv7q-r4x8：fastify >=5.12.2 <5.12.6 受影响；GHSA-mrhx-c7xc-m3w5：zod <4.6.6 受影响
    check('DEPS_FASTIFY_ADVISORY_FIXED',
      cmpVer(lockVer('fastify'), '5.12.6') >= 0 && lockVer('fastify') === ov.fastify,
      { fastify: lockVer('fastify') });
    check('DEPS_ZOD_ADVISORY_FIXED',
      cmpVer(lockVer('zod'), '4.6.6') >= 0 && lockVer('zod') === ov.zod,
      { zod: lockVer('zod') });
    let installedFastify = '', installedZod = '';
    try { installedFastify = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', 'fastify', 'package.json'), 'utf8')).version; } catch (_) {}
    try { installedZod = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', 'zod', 'package.json'), 'utf8')).version; } catch (_) {}
    check('DEPS_INSTALLED_MATCHES_LOCK',
      installedFastify === lockVer('fastify') && installedZod === lockVer('zod'),
      { fastify: installedFastify || '(未安装)', zod: installedZod || '(未安装)' });
    const notices = fs.readFileSync(path.join(ROOT, 'THIRD-PARTY-NOTICES.md'), 'utf8');
    check('DEPS_NOTICES_UPDATED',
      notices.includes(`| fastify | ${lockVer('fastify')} |`) && notices.includes(`| zod | ${lockVer('zod')} |`),
      { fastify: lockVer('fastify'), zod: lockVer('zod') });
    if (process.env.PV_AUDIT_SKIP_ONLINE !== '1') {
      const { spawnSync } = require('child_process');
      // 本地/CI 若没有全局 npm，可用 PV_NPM_CLI 指向 npm-cli.js（借助 Electron 的 Node 运行）
      const npmCli = process.env.PV_NPM_CLI;
      const auditOpts = {
        cwd: ROOT, encoding: 'utf8', timeout: 90000, windowsHide: true, maxBuffer: 16 * 1024 * 1024,
      };
      const r = npmCli
        ? spawnSync(process.execPath, [npmCli, 'audit', '--omit=dev', '--json'], Object.assign({}, auditOpts, {
          env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }),
        }))
        : spawnSync('npm audit --omit=dev --json', Object.assign({}, auditOpts, { shell: true }));
      const txt = String(r.stdout || '');
      let report = null;
      try { report = JSON.parse(txt.slice(txt.indexOf('{'))); } catch (_) {}
      if (report && report.metadata && report.metadata.vulnerabilities) {
        const v = report.metadata.vulnerabilities;
        check('DEPS_NPM_AUDIT_PROD_CLEAN', Number(v.total || 0) === 0, v);
      } else {
        // 离线环境/未安装 npm：不把网络问题算成依赖回归失败，静态检查上面已经跑过
        console.log('NOTE DEPS_NPM_AUDIT_ONLINE 跳过在线审计（未取得 npm audit 输出）', r.error ? r.error.code : r.status);
      }
    }

    // 临时大文件清掉（不留在临时目录里占空间）
    rm(bigDir); rm(manDir); rm(ackDir);
  } catch (e) {
    failed++;
    console.log('FAIL EXCEPTION', (e && e.stack) || e);
  }
  console.log(`RESULT passed=${passed} failed=${failed}`);
  app.exit(failed ? 1 : 0);
});
