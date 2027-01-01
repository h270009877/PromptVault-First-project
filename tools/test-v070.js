/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.7.0：团队化 S0–S5（团队面板 / 署名 / 来源标记 / 冲突提示 / 签收回执 / 团队动态 / 看板导出）
   + 补充文件不限量分行 / 下载另存 / 删除所选文件 / 备注残留 Inbox 改名
   A. 静态：版本号同步、团队面板与补充文件新文案、CSS、操作手册、源码无「来自 Inbox 捕获」
   B. 数据层：署名保存（1–24 字）、同事包合并（新增 / 更新 / 冲突保留本地 + 记录最多 20 条）、
      syncFrom 来源字段、共享 acks/ 签收条写入与读取、myBundles / 最近发送时间 / 团队动态、
      版本不一致后续被新版覆盖后冲突自动消掉、老格式包（无 sender）兼容、团队面板数据、团队看板导出
   C. 界面：底栏「团队」入口与红点、团队协作面板（署名 / 共享位置 / 立即收取 / 立即发送 / 回执 / 冲突 / 动态 / 打开共享 / 导出看板）、
      卡片「同事共享」徽标、详情来源行、Esc 关闭
   D. 补充文件：5 个 → 8 格两行、8 个 → 12 格三行、删一个自动收回、51MB 放行、⤓ 下载（另存）按钮、✕ 删除所选文件按钮、文案 2048MB
   E. 备注：「来自草稿暂存捕获，待补成品图 / 参考图」 */
const { readAppSource, readStoreSource } = require('./source-bundles');
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const PKG = require('../package.json');

const ROOT = path.join(__dirname, '..');
const TEST_UD = tempDir('test-v070-ud');
const SYNC = tempDir('test-v070-sync');
const SRC_DIR = tempDir('test-v070-src');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD); rm(SYNC); rm(SRC_DIR);
fs.mkdirSync(SYNC, { recursive: true });
fs.mkdirSync(SRC_DIR, { recursive: true });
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
const CFG = () => path.join(TEST_UD, 'sync-config.json');
const readCfg = () => { try { return JSON.parse(fs.readFileSync(CFG(), 'utf8')); } catch (_) { return {}; } };
const clone = (x) => JSON.parse(JSON.stringify(x));

function writeColleagueBundle(name, sender, senderId, entries) {
  const bdir = path.join(SYNC, name);
  fs.mkdirSync(bdir, { recursive: true });
  const createdAt = Date.now();
  fs.writeFileSync(path.join(bdir, 'manifest.json'), JSON.stringify({
    format: 'pv-sync-manifest', version: 1, sender, installId: senderId, createdAt,
    lines: entries.map((e) => ({ id: e.line.id, updatedAt: Number(e.line.updated_at) || 0, rounds: (e.rounds || []).length })),
  }), 'utf8');
  fs.writeFileSync(path.join(bdir, 'bundle.json'), JSON.stringify({
    format: 'pv-sync', version: 1, sender, installId: senderId, createdAt, appVersion: '0.7.0', lines: entries,
  }), 'utf8');
  return bdir;
}

app.whenReady().then(async () => {
  try {
    // ---------- A. 静态检查 ----------
    const srcApp = readAppSource();
    const srcHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
    const srcCss = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.css'), 'utf8');
    const srcStore = readStoreSource();
    const srcMain = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
    const srcPre = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
    const manual = fs.readFileSync(path.join(ROOT, 'docs', 'PromptVault-操作手册.html'), 'utf8');

    check('VERSION_SYNCED',
      PKG.version >= '0.7.0' && srcApp.includes("const APP_VERSION = '" + PKG.version + "'")
      && srcApp.includes("'" + PKG.version + "': [") && srcHtml.includes('提示词库 v' + PKG.version)
      && srcHtml.includes('<span id="aboutVer">v' + PKG.version + '</span>'),
      { pkg: PKG.version });

    check('STATIC_TEAM_WIRING',
      srcHtml.includes('id="btnTeam"') && srcHtml.includes('id="teamMask"') && srcHtml.includes('id="teamScan"')
      && srcHtml.includes('id="teamSend"') && srcHtml.includes('id="teamBoard"') && srcHtml.includes('id="teamName"')
      && srcHtml.includes('id="teamReceipts"') && srcHtml.includes('id="teamConflicts"') && srcHtml.includes('id="teamDyn"')
      && srcPre.includes('syncSetName:') && srcPre.includes('syncSendNow:') && srcPre.includes('syncOpenShare:')
      && srcPre.includes('syncPanel:') && srcPre.includes('syncExportBoard:') && srcPre.includes('extraSaveAs:')
      && srcMain.includes("'sync:setName'") && srcMain.includes("'sync:sendNow'") && srcMain.includes("'sync:openShare'")
      && srcMain.includes("'sync:panel'") && srcMain.includes("'sync:exportBoard'") && srcMain.includes("'extra:saveAs'")
      && srcStore.includes("format: 'pv-ack'") && srcStore.includes('syncFrom') && srcStore.includes('exportTeamBoard'),
      { ok: true });

    check('STATIC_EXTRA_UNLIMITED',
      srcHtml.includes('不限数量（每行 4 格，填满自动加一行）· 单个 ≤ 2048 MB') && !srcHtml.includes('最多 4 个 · 单个 ≤ 50 MB')
      && srcStore.includes('const MAX_EXTRA_FILE = 2048 * 1024 * 1024') && srcStore.includes('const MAX_EXTRA_FILES = 200')
      && srcApp.includes('EXTRA_COLS = 4') && srcApp.includes('data-act="extra-save"') && srcApp.includes('删除所选文件'),
      { ok: true });

    check('STATIC_NO_INBOX_NOTE',
      !srcStore.includes('来自 Inbox 捕获') && srcStore.includes('来自草稿暂存捕获，待补成品图 / 参考图')
      && srcStore.includes('来自草稿暂存捕获（已附成品图）'),
      { ok: true });

    check('STATIC_CSS_TEAM',
      srcCss.includes('.statusbar .sync-team') && srcCss.includes('.team-modal') && srcCss.includes('.sync-from-chip')
      && srcCss.includes('.d-sync-from') && srcCss.includes('.extra-slot .extra-ops') && srcCss.includes('.extra-dl'),
      { ok: true });

    check('MANUAL_UPDATED',
      manual.includes('操作手册 v' + PKG.version) && manual.includes('团队协作') && manual.includes('我的署名')
      && manual.includes('签收') && manual.includes('导出团队看板') && manual.includes('2048 MB') && manual.includes('不限数量')
      && !manual.includes('最多 4 个、单个 ≤ 50 MB'),
      { bytes: Buffer.byteLength(manual) });

    // ---------- 等主窗口就绪 ----------
    await sleep(1800);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mainMod.showMain();
    await sleep(500);
    try { mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 }); } catch (_) {}
    await sleep(900);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    async function waitFor(expr, timeout = 7000) {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        try { const v = await js(expr); if (v) return v; } catch (_) {}
        await sleep(120);
      }
      return false;
    }
    const store = require('../src/store.js');

    // 等启动 8 秒后的那次自动收取先跑完（空目录），避免它抢先处理下面造出来的同事包
    { const t0 = Date.now(); while (Date.now() - t0 < 16000) { if (store.syncState().lastSyncAt > 0) break; await sleep(200); } }
    check('BOOT_SYNC_DONE', store.syncState().lastSyncAt > 0, { lastSyncAt: store.syncState().lastSyncAt });

    // ---------- B. 数据层 ----------
    // 1) 署名：空 / 纯符号拒绝；正常保存落盘
    const badName = store.syncSetName('  ///  ');
    const setName = store.syncSetName('  测试员甲  ');
    check('NAME_REJECT_EMPTY', badName.ok === false && !!badName.error, badName);
    check('NAME_SAVED', setName.ok === true && setName.name === '测试员甲' && readCfg().name === '测试员甲' && store.syncState().name === '测试员甲',
      { name: setName && setName.name, cfgName: readCfg().name });

    // 2) 造一个同事包：新增 1 条 + 更新 1 条 + 冲突 1 条（对方更新时间不比我新，但内容不同）
    const dbA = store.publicDB();
    const cands = dbA.lines.filter((l) => l.folder !== '团队同步' && dbA.rounds.some((r) => r.line_id === l.id));
    const lineA = cands[0], lineB = cands[1];
    const roundsA = clone(dbA.rounds.filter((r) => r.line_id === lineA.id));
    const roundsB = clone(dbA.rounds.filter((r) => r.line_id === lineB.id));
    const conflictTitle = '冲突标题-乙改过但时间不新';
    const updateTitle = '乙改过的标题';

    const entryA = { line: Object.assign(clone(lineA), { title: conflictTitle }), rounds: roundsA }; // 同 updated_at，内容不同 → 冲突
    const entryB = { line: Object.assign(clone(lineB), { title: updateTitle, updated_at: (Number(lineB.updated_at) || 0) + 60000 }), rounds: roundsB };
    const nowT = Date.now();
    const lineC = {
      id: 'l_colleague001', title: '同事新包 · 空气炸锅', folder: '不该生效的文件夹', tags: ['同事', '新品'], vars: { 产品: '空气炸锅' },
      starred: true, uses: 9, adopt: 0, rating: 5, created_at: nowT, updated_at: nowT,
    };
    const roundC = {
      id: 'r_colleague001', line_id: 'l_colleague001', n: 1, parent_id: null, kind: 'base', status: 'draft', verdict: null,
      model: 'jimeng', paramsText: '比例 3:4', seed: null, ar: '3:4', note: '同事给的', pos: '一瓶洗发水放在大理石台面', neg: '水印',
      extraText: '', extraFiles: [], sourceUrl: '', slots: { ref: null, refs: [], product: null, output: null, outputs: [] }, created_at: nowT, diff: null,
    };
    const B1 = 'pv_测试员乙_20261231-235900_col1';
    writeColleagueBundle(B1, '测试员乙', 'pv_colleague01', [
      { line: lineC, rounds: [roundC] }, entryA, entryB,
    ]);
    const scan1 = store.syncScan();
    const insC = store.getLine('l_colleague001');
    const aftA = store.getLine(lineA.id), aftB = store.getLine(lineB.id);
    check('SCAN_COUNTS', scan1.ok && scan1.added === 1 && scan1.updated === 1 && scan1.conflicts === 1 && scan1.bundles === 1,
      { added: scan1.added, updated: scan1.updated, conflicts: scan1.conflicts, bundles: scan1.bundles });
    check('NEW_LINE_SYNC_FOLDER_AND_FROM',
      !!insC && insC.folder === '团队同步' && insC.syncFrom && insC.syncFrom.name === '测试员乙'
      && insC.syncFrom.installId === 'pv_colleague01' && insC.syncFrom.action === 'added' && insC.syncFrom.at > 0
      && insC.starred === false && insC.title === '同事新包 · 空气炸锅',
      insC && insC.syncFrom);
    check('UPDATED_LINE_KEEPS_LOCAL_FOLDER', !!aftB && aftB.title === updateTitle && aftB.folder === lineB.folder
      && aftB.syncFrom && aftB.syncFrom.action === 'updated' && aftB.syncFrom.name === '测试员乙',
      { title: aftB && aftB.title, folder: aftB && aftB.folder, from: aftB && aftB.syncFrom });
    check('CONFLICT_KEEPS_LOCAL', !!aftA && aftA.title === lineA.title && aftA.title !== conflictTitle, { title: aftA && aftA.title });
    const cfg1 = readCfg();
    check('CONFLICT_RECORDED', Array.isArray(cfg1.conflicts) && cfg1.conflicts.length === 1 && cfg1.conflicts[0].id === lineA.id
      && cfg1.conflicts[0].sender === '测试员乙' && cfg1.conflicts[0].theirs === (Number(lineA.updated_at) || 0)
      && store.syncState().conflicts === 1, cfg1.conflicts);

    // 3) 签收条 acks/（收件人给发件人留的）
    const ackFile = path.join(SYNC, 'acks', `${B1}__${cfg1.installId}.json`);
    let ackDoc = null;
    try { ackDoc = JSON.parse(fs.readFileSync(ackFile, 'utf8')); } catch (_) {}
    check('ACK_WRITTEN', !!ackDoc && ackDoc.format === 'pv-ack' && ackDoc.version === 1 && ackDoc.bundle === B1
      && ackDoc.by && ackDoc.by.name === '测试员甲' && ackDoc.by.installId === cfg1.installId && ackDoc.at > 0,
      ackDoc && { format: ackDoc.format, by: ackDoc.by });
    // 旧版扫描只认 pv_ 目录：acks 不是 pv_ 开头，不会被当成包
    check('ACKS_NOT_A_BUNDLE', store.syncScan().bundles === 0, {});

    // 4) 动态 + 发出我的包（含 myBundles / lastSendAt）
    check('DYN_RECV', Array.isArray(cfg1.dyn) && cfg1.dyn.length >= 1 && cfg1.dyn[0].kind === 'recv'
      && cfg1.dyn[0].text.indexOf('新增 1 条') >= 0 && cfg1.dyn[0].text.indexOf('不一致 1 条') >= 0, readCfg().dyn[0]);
    const send1 = store.syncSend({ all: false });
    const cfg2 = readCfg();
    check('SEND_NOW_AND_MYBUNDLES', send1.ok && send1.sent > 0 && typeof send1.bundle === 'string' && /^pv_测试员甲_/.test(send1.bundle)
      && Array.isArray(cfg2.myBundles) && cfg2.myBundles[0] && cfg2.myBundles[0].name === send1.bundle && cfg2.lastSendAt > 0
      && cfg2.lastSendCount === send1.sent,
      { sent: send1.sent, bundle: send1.bundle, myBundles: (cfg2.myBundles || []).length });

    // 5) 同事收到我的包 → 在 acks/ 签收；团队面板能读出回执
    const ack2 = { format: 'pv-ack', version: 1, bundle: send1.bundle, by: { name: '测试员乙', installId: 'pv_colleague01' }, at: Date.now() + 1000 };
    fs.writeFileSync(path.join(SYNC, 'acks', `${send1.bundle}__pv_colleague01.json`), JSON.stringify(ack2), 'utf8');
    const panel = store.syncPanel(true);
    const myB0 = panel.myBundles && panel.myBundles[0];
    check('PANEL_RECEIPTS', !!myB0 && myB0.name === send1.bundle && Array.isArray(myB0.acks) && myB0.acks.length === 1
      && myB0.acks[0].name === '测试员乙', myB0 && myB0.acks);
    check('PANEL_FIELDS', panel.ok !== false && panel.name === '测试员甲' && panel.dir === SYNC && panel.installId === cfg2.installId
      && panel.conflicts.length === 1 && panel.dyn.length >= 2 && panel.dyn[0].kind === 'send'
      && panel.members.some((m) => m.name === '测试员乙' && m.packs >= 1 && m.acks >= 1)
      && panel.members.some((m) => m.name === '测试员乙' && /^pv_/.test(m.installId)),
      { members: panel.members, dyn: panel.dyn.length });

    // 6) 团队看板导出：单文件静态 HTML（内嵌缩略图、不联网、不含脚本）
    const board = store.exportTeamBoard();
    let html = '';
    try { html = fs.readFileSync(board.file, 'utf8'); } catch (_) {}
    check('BOARD_EXPORTED', board.ok === true && /^团队看板-\d{8}-\d{4}\.html$/.test(board.name)
      && board.file.indexOf(path.join(TEST_UD, 'exports')) === 0 && fs.existsSync(board.file),
      { name: board.name });
    check('BOARD_CONTENT', html.includes('PromptVault 团队看板') && html.includes('测试员乙') && html.includes('测试员甲')
      && html.includes('同事新包 · 空气炸锅') && html.includes('同事共享的素材墙') && html.includes('最近团队动态')
      && html.includes('发出 ') && !html.includes('<script') && !/https?:\/\//.test(html),
      { bytes: html.length });

    // ---------- D. 补充文件（数据层先造 8 个文件，界面里看分行 / 下载 / 删除） ----------
    const files8 = [];
    for (let i = 0; i < 8; i++) { const p = path.join(SRC_DIR, `附件-${i + 1}.md`); fs.writeFileSync(p, '# file ' + (i + 1)); files8.push(p); }
    const bigPath = path.join(SRC_DIR, 'big-51mb.bin');
    fs.writeFileSync(bigPath, Buffer.alloc(51 * 1024 * 1024, 7));
    const impBig = store.importExtraFiles([bigPath], { existing: [], limit: 50 });
    check('EXTRA_51MB_ALLOWED', impBig.files.length === 1 && impBig.skipped.length === 0 && impBig.max === 200 && impBig.maxMB === 2048,
      { skipped: impBig.skipped, maxMB: impBig.maxMB, max: impBig.max });
    const imp8 = store.importExtraFiles(files8, { existing: [], limit: 50 });
    check('EXTRA_IMPORT_8', imp8.files.length === 8 && imp8.skipped.length === 0, { n: imp8.files.length, skipped: imp8.skipped });
    store.updateRound('r_colleague001', { extraFiles: imp8.files });
    check('ROUND_8_EXTRAS', store.getRound('r_colleague001').extraFiles.length === 8, store.getRound('r_colleague001').extraFiles.length);

    // ---------- E. 备注（草稿暂存 → 素材包） ----------
    store.addInbox({ title: '备注测试', pos: '一条测试用的正向提示词' });
    const ib = store.publicDB().inbox.find((x) => x.title === '备注测试');
    const promoted = ib ? store.promoteInbox(ib.id) : null;
    const newRound = promoted && promoted.lineId ? store.lineRounds(promoted.lineId)[0] : null;
    check('NOTE_RENAMED_CONGCAO', !!newRound && newRound.note === '来自草稿暂存捕获，待补成品图 / 参考图', newRound && newRound.note);

    // ---------- C. 界面 ----------
    await js('location.reload()');
    await sleep(1200);
    const ready2 = await waitFor(`!!document.querySelector('#gallery .card') && document.getElementById('app').classList.contains('enter')`, 12000);
    check('MAIN_RELOADED', !!ready2, { ready: !!ready2 });
    await sleep(500);

    const bar = JSON.parse(await js(`JSON.stringify((() => {
      const b = document.getElementById('btnTeam'), t = document.getElementById('syncToggle');
      return { has: !!b, text: b ? b.textContent.trim() : '', beforeToggle: !!(b && t && (b.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING)),
        inBar: !!(b && b.closest('#statusBar')), dotShown: !!(document.getElementById('teamDot') && !document.getElementById('teamDot').hidden) };
    })())`));
    check('STATUSBAR_TEAM_ENTRY', bar.has && bar.text.indexOf('团队') >= 0 && bar.beforeToggle && bar.inBar, bar);

    const chip = JSON.parse(await js(`JSON.stringify((() => {
      const c = document.querySelector('#gallery .card[data-id="l_colleague001"]');
      const sp = c ? c.querySelector('.sync-from-chip') : null;
      return { card: !!c, chip: !!sp, text: sp ? sp.textContent.trim() : '', visible: !!(sp && sp.getBoundingClientRect().width > 10) };
    })())`));
    check('CARD_SOURCE_CHIP', chip.card && chip.chip && chip.text.indexOf('同事共享') >= 0 && chip.text.indexOf('测试员乙') >= 0 && chip.visible, chip);
    try {
      const img = await mw.webContents.capturePage();
      fs.writeFileSync(path.join(ROOT, 'preview', 'v0.7.0-01-main-sync-badge.png'), img.toPNG());
      console.log('shot', 'v0.7.0-01-main-sync-badge.png', JSON.stringify(img.getSize()));
    } catch (e) { console.log('shot-skip', (e && e.message) || e); }

    // 打开详情：来源行
    await js(`document.querySelector('#gallery .card[data-id="l_colleague001"]').click()`);
    await sleep(500);
    const det = JSON.parse(await js(`JSON.stringify((() => {
      const d = document.querySelector('#detail .d-sync-from');
      return { shown: !!d, text: d ? d.textContent.trim() : '' };
    })())`));
    check('DETAIL_SOURCE_LINE', det.shown && det.text.indexOf('来自') >= 0 && det.text.indexOf('测试员乙') >= 0 && det.text.indexOf('新增') >= 0, det);

    // 打开团队面板
    await js(`document.getElementById('btnTeam').click()`);
    await sleep(800);
    const team = JSON.parse(await js(`JSON.stringify((() => {
      const m = document.getElementById('teamMask');
      const v = (id) => { const e = document.getElementById(id); return e ? e.textContent.trim() : ''; };
      const nameEl = document.getElementById('teamName');
      return {
        open: !!m && m.hidden === false,
        name: nameEl ? nameEl.value : '', dir: v('teamDir'), lastRecv: v('teamLastRecv'), lastSend: v('teamLastSend'), id: v('teamId'), hint: v('teamHint'),
        conflicts: v('teamConflicts'), receipts: v('teamReceipts'), dyn: v('teamDyn'),
        btns: ['teamNameSave', 'teamOpenDir', 'teamScan', 'teamSend', 'teamBoard'].every((x) => !!document.getElementById(x)),
        receiptsVisible: (() => { const e = document.getElementById('teamReceipts'); const r = e.getBoundingClientRect(); return r.height > 20 && r.width > 100; })(),
      };
    })())`));
    check('TEAM_PANEL_OPEN_AND_FIELDS', team.open && team.name === '测试员甲' && team.dir === SYNC && team.id.indexOf('pv_') >= 0 && team.btns,
      { open: team.open, name: team.name, dir: team.dir });
    check('TEAM_PANEL_CONFLICT_BLOCK', team.conflicts.indexOf('版本不一致') >= 0 && team.conflicts.indexOf('已保留你的版本') >= 0 && team.conflicts.indexOf('测试员乙') >= 0, { c: team.conflicts.slice(0, 60) });
    check('TEAM_PANEL_RECEIPTS_BLOCK', team.receipts.indexOf('我的发送回执') >= 0 && team.receipts.indexOf('已送达 1 人：测试员乙') >= 0, { r: team.receipts.slice(0, 80) });
    check('TEAM_PANEL_DYN_BLOCK', team.dyn.indexOf('团队动态') >= 0 && team.dyn.indexOf('发出') >= 0, { d: team.dyn.slice(0, 60) });
    try {
      const img = await mw.webContents.capturePage();
      fs.writeFileSync(path.join(ROOT, 'preview', 'v0.7.0-02-team-panel.png'), img.toPNG());
      console.log('shot', 'v0.7.0-02-team-panel.png', JSON.stringify(img.getSize()));
    } catch (e) { console.log('shot-skip', (e && e.message) || e); }

    // 面板按钮：立即发送（无改动）→ 立即收取（无新内容）→ 导出看板 → 打开共享文件夹（自检拦截）→ 改署名
    // 第一次点：刚转成素材包的「备注测试」是新的改动 → 发出 1 条；再点一次：没有新改动
    // v0.7.2 测试稳定化：12:00 / 19:30 之后启动时，主进程会在启动 3 秒后补发一次定时上传（署名用默认
    // Administrator），所以基线 myBundles 可能已有 2 条而不是 1 条。断言改为「相对点击前 +1」，不再依赖运行时刻。
    const beforeSendBundles = (readCfg().myBundles || []).length;
    await js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; })()`);
    await js(`document.getElementById('teamSend').click()`);
    const tSend1 = await waitFor(`/已发送 1 条素材包/.test(document.getElementById('toast').textContent)`, 5000);
    const cfgAfterSend = readCfg();
    await js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; })()`);
    await js(`document.getElementById('teamSend').click()`);
    const tSend2 = await waitFor(`/没有新改动需要发送/.test(document.getElementById('toast').textContent)`, 5000);
    check('TEAM_SEND_BUTTON', !!tSend1 && !!tSend2 && Array.isArray(cfgAfterSend.myBundles) && cfgAfterSend.myBundles.length === beforeSendBundles + 1
      && cfgAfterSend.lastSendAt > 0, { toast1: tSend1, toast2: tSend2, bundles: (cfgAfterSend.myBundles || []).length });

    await js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; })()`);
    await js(`document.getElementById('teamScan').click()`);
    const tScan = await waitFor(`/没有新内容|已收回/.test(document.getElementById('toast').textContent)`, 5000);
    check('TEAM_SCAN_BUTTON', !!tScan, { toast: await js(`document.getElementById('toast').textContent`) });

    await js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; })()`);
    await js(`document.getElementById('teamBoard').click()`);
    const tBoard = await waitFor(`/已导出团队看板：团队看板-\\d{8}-\\d{4}\\.html/.test(document.getElementById('toast').textContent)`, 5000);
    check('TEAM_BOARD_BUTTON', !!tBoard, { toast: await js(`document.getElementById('toast').textContent`) });

    await js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; })()`);
    await js(`document.getElementById('teamOpenDir').click()`);
    const tOpen = await waitFor(`/自检模式不打开资源管理器/.test(document.getElementById('toast').textContent)`, 4000);
    check('TEAM_OPEN_SHARE_SELFTEST', !!tOpen, {});

    await js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; })()`);
    await js(`(() => { const el = document.getElementById('teamName'); el.value = '新署名甲'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await js(`document.getElementById('teamNameSave').click()`);
    const tName = await waitFor(`/已保存署名：新署名甲/.test(document.getElementById('toast').textContent)`, 5000);
    check('TEAM_NAME_SAVE', !!tName && readCfg().name === '新署名甲', { toast: await js(`document.getElementById('toast').textContent`), cfg: readCfg().name });

    // Esc 关闭面板
    await js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await sleep(250);
    const closed = await js(`document.getElementById('teamMask').hidden === true`);
    check('TEAM_PANEL_ESC_CLOSE', closed === true, { closed });

    // 冲突后续被更新版本覆盖 → 冲突自动消掉
    const B2 = 'pv_测试员乙_20261231-235959_col2';
    const entryA2 = { line: Object.assign(clone(lineA), { title: '乙最终版标题', updated_at: (Number(lineA.updated_at) || 0) + 999999 }), rounds: roundsA };
    writeColleagueBundle(B2, '测试员乙', 'pv_colleague01', [entryA2]);
    const scan2 = store.syncScan();
    check('CONFLICT_RESOLVED_BY_NEWER', scan2.ok && scan2.updated === 1 && scan2.conflicts === 0
      && store.getLine(lineA.id).title === '乙最终版标题' && readCfg().conflicts.length === 0
      && fs.existsSync(path.join(SYNC, 'acks', `${B2}__${readCfg().installId}.json`)),
      { updated: scan2.updated, conflicts: scan2.conflicts, left: readCfg().conflicts.length });

    // 老格式包（sender 为空）兼容：来源名字回落「同事」
    const lineD = { id: 'l_legacy001', title: '老格式包', folder: '', tags: [], vars: {}, starred: false, uses: 0, adopt: 0, rating: 0, created_at: nowT, updated_at: nowT };
    const roundD = Object.assign(clone(roundC), { id: 'r_legacy001', line_id: 'l_legacy001', pos: '老格式包内容', note: '' });
    writeColleagueBundle('pv_legacy_20261231-235959_lg1', '', '', [{ line: lineD, rounds: [roundD] }]);
    const scan3 = store.syncScan();
    const insD = store.getLine('l_legacy001');
    check('LEGACY_BUNDLE_COMPAT', scan3.ok && scan3.added === 1 && !!insD && insD.syncFrom && insD.syncFrom.name === '同事' && insD.folder === '团队同步',
      insD && insD.syncFrom);

    // ---------- D. 界面：编辑弹窗补充文件（8 个 → 3 行 12 格；下载 / 删除按钮） ----------
    await js(`document.querySelector('#gallery .card[data-id="l_colleague001"]').click()`);
    await sleep(450);
    await js(`document.querySelector('#detail .edit-open-btn').click()`);
    await sleep(600);
    const ex1 = JSON.parse(await js(`JSON.stringify((() => {
      const pool = document.getElementById('edExtraPool');
      const slots = Array.from(pool.querySelectorAll('.extra-slot'));
      const tops = new Set(slots.map((s) => Math.round(s.getBoundingClientRect().top)));
      const head = document.querySelector('#edExtra .ed-extra-fhead span');
      return {
        open: !document.getElementById('editMask').hidden,
        total: slots.length, filled: pool.querySelectorAll('.extra-slot.filled').length, empty: pool.querySelectorAll('.extra-slot.empty').length,
        rows: tops.size,
        dl: pool.querySelectorAll('[data-act="extra-save"]').length, dlText: (pool.querySelector('[data-act="extra-save"]') || {}).textContent || '',
        dlTitle: (pool.querySelector('[data-act="extra-save"]') || {}).getAttribute ? pool.querySelector('[data-act="extra-save"]').getAttribute('title') : '',
        del: pool.querySelectorAll('[data-act="extra-del"]').length,
        delTitle: pool.querySelector('[data-act="extra-del"]') ? pool.querySelector('[data-act="extra-del"]').getAttribute('title') : '',
        tip: document.getElementById('edExtraTip').textContent.replace(/\\s+/g, ' '),
        headText: head ? head.textContent : '',
      };
    })())`));
    check('EXTRA_8_FILES_3_ROWS', ex1.open && ex1.total === 12 && ex1.filled === 8 && ex1.empty === 4 && ex1.rows === 3,
      { total: ex1.total, filled: ex1.filled, empty: ex1.empty, rows: ex1.rows });
    check('EXTRA_DOWNLOAD_DELETE_BUTTONS',
      ex1.dl === 8 && ex1.dlText.indexOf('⤓') >= 0 && ex1.dlTitle.indexOf('下载：打开另存为窗口') === 0 && ex1.del === 8 && ex1.delTitle.indexOf('删除所选文件') === 0,
      { dl: ex1.dl, dt: ex1.dlTitle, del: ex1.del, delT: ex1.delTitle });
    check('EXTRA_TEXTS_UPDATED', ex1.tip.indexOf('已附 8 个文件') >= 0 && ex1.tip.indexOf('下载（另存为）') >= 0 && ex1.tip.indexOf('删除所选文件') >= 0
      && ex1.headText.indexOf('不限数量（每行 4 格，填满自动加一行）') >= 0 && ex1.headText.indexOf('2048 MB') >= 0 && ex1.headText.indexOf('最多 4 个') < 0,
      { tip: ex1.tip.slice(0, 70), head: ex1.headText.slice(0, 60) });

    // 点 ⤓ 下载：自检模式不弹系统另存窗口
    await js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; })()`);
    await js(`document.querySelector('#edExtraPool [data-act="extra-save"]').click()`);
    const tDl = await waitFor(`/自检模式不弹另存窗口/.test(document.getElementById('toast').textContent)`, 4000);
    check('EXTRA_DOWNLOAD_CLICK', !!tDl, { toast: await js(`document.getElementById('toast').textContent`) });

    // 点 ✕ 删掉第 1 个：7 个 → 2 行 8 格（多出来的一行自动收回）
    await js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; })()`);
    await js(`document.querySelector('#edExtraPool [data-act="extra-del"]').click()`);
    await sleep(320);
    const ex2 = JSON.parse(await js(`JSON.stringify((() => {
      const pool = document.getElementById('edExtraPool');
      const slots = Array.from(pool.querySelectorAll('.extra-slot'));
      return { total: slots.length, filled: pool.querySelectorAll('.extra-slot.filled').length, rows: new Set(slots.map((s) => Math.round(s.getBoundingClientRect().top))).size,
        toast: document.getElementById('toast').textContent };
    })())`));
    check('EXTRA_DELETE_AND_COLLAPSE', ex2.filled === 7 && ex2.total === 8 && ex2.rows === 2 && ex2.toast.indexOf('已删除所选文件') >= 0, ex2);
    try {
      // 滚到「补充」模块再截图，展示 7 个文件 + 2 行 8 格 + 右上角 ⤓ / ✕ 两个小按钮
      await js(`document.getElementById('edExtra').scrollIntoView({ block: 'center' })`);
      await sleep(350);
      const img = await mw.webContents.capturePage();
      fs.writeFileSync(path.join(ROOT, 'preview', 'v0.7.0-03-edit-extra.png'), img.toPNG());
      console.log('shot', 'v0.7.0-03-edit-extra.png', JSON.stringify(img.getSize()));
    } catch (e) { console.log('shot-skip', (e && e.message) || e); }
    await js(`document.querySelector('#editMask .modal-x').click()`);
    await sleep(300);
  } catch (e) {
    console.log('FAIL EXCEPTION', (e && e.stack) || e);
    failed++;
  }
  console.log('SUMMARY', passed + '/' + (passed + failed));
  app.exit(failed ? 1 : 0);
});
