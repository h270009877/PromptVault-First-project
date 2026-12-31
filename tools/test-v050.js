/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.5.0（数据保护，存储层）：
   A. 每日备份同时覆盖「索引 data-YYYYMMDD.json」与「正文 backup/lib-YYYYMMDD/packs 与 trash 下各包的 pack.json」
   B. pack.json 写失败 → 不写索引、不清理目录、保留脏标记；内存改动仍在；磁盘旧包与旧索引完好；后续重试成功
   C. data.json（索引）写失败 → 返回 ok:false + 错误信息；不改写半截文件；内存改动保留；后续重试成功
   D. data.json 损坏 → 从备份恢复时正文快照一并恢复；损坏的旧正文另存 .corrupt-<ts>，不留半截
   E. pack.json 缺失 → 启动不重建空壳、不覆盖索引摘要；其它包正常写入时损坏包条目原样保留、不落盘空壳
   全程在系统临时目录创建独立 userData，不触碰真实 PromptVault-data。 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');

const UD = tempDir('test-v050-ud');
const SYNC = tempDir('test-v050-sync');
try { fs.rmSync(UD, { recursive: true, force: true }); } catch (_) {}
try { fs.rmSync(SYNC, { recursive: true, force: true }); } catch (_) {}
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC;
app.setPath('userData', UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 120000);

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('PASS ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
}
const readJ = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
function dayStamp() {
  const x = new Date();
  return `${x.getFullYear()}${String(x.getMonth() + 1).padStart(2, '0')}${String(x.getDate()).padStart(2, '0')}`;
}

app.whenReady().then(async () => {
  try {
    const store = require('../src/store.js');
    store.init();
    const P = store.getPaths();
    const today = dayStamp();
    const kettlePack = path.join(P.packs, 'l_kettle', 'pack.json');
    const blenderPack = path.join(P.packs, 'l_blender', 'pack.json');
    const airPack = path.join(P.packs, 'l_airfryer', 'pack.json');
    const bootKettle = store.publicDB().lines.find((x) => x.id === 'l_kettle');
    const bootStar = bootKettle.starred;
    const originalVars = Object.assign({}, bootKettle.vars);

    /* ---------- A. 每日备份同时包含索引与正文快照 ---------- */
    const bakIndex = path.join(P.backup, `data-${today}.json`);
    const bakPack = path.join(P.backup, `lib-${today}`, 'packs', 'l_kettle', 'pack.json');
    ok(fs.existsSync(bakIndex), 'BACKUP_INDEX_CREATED');
    ok(fs.existsSync(bakPack), 'BACKUP_PACK_SNAPSHOT_CREATED');
    let bakPackDoc = null, bootPackDoc = null;
    try { bakPackDoc = readJ(bakPack); } catch (_) {}
    try { bootPackDoc = readJ(kettlePack); } catch (_) {}
    ok(!!bakPackDoc && !!bootPackDoc && JSON.stringify(bakPackDoc.vars) === JSON.stringify(bootPackDoc.vars) && JSON.stringify(bakPackDoc.rounds) === JSON.stringify(bootPackDoc.rounds),
      'BACKUP_PACK_SNAPSHOT_HAS_FULL_CONTENT', { rounds: bakPackDoc && bakPackDoc.rounds && bakPackDoc.rounds.length });

    /* ---------- B. pack 写失败：中止索引，不丢内存，重试成功 ---------- */
    const origRename = fs.renameSync;
    let failTarget = null;
    fs.renameSync = function (src, dst) {
      if (failTarget && path.resolve(String(dst)) === failTarget) {
        const e = new Error('EIO: injected rename failure'); e.code = 'EIO'; throw e;
      }
      return origRename.apply(fs, arguments);
    };
    const srcBeforePack = fs.readFileSync(kettlePack, 'utf8');
    const idxBeforeFail = fs.readFileSync(P.db, 'utf8');
    const seq0 = store.getPersistStatus().seq;
    const newVars = Object.assign({}, originalVars, { '产品': '注入测试用产品 X' });
    failTarget = path.resolve(kettlePack);
    store.setVars('l_kettle', newVars);
    let st = store.getPersistStatus();
    ok(st.seq > seq0 && st.ok === false && st.failedPacks.includes('l_kettle'), 'PACK_FAIL_REPORTS_ERROR', { ok: st.ok, failedPacks: st.failedPacks });
    ok(fs.readFileSync(kettlePack, 'utf8') === srcBeforePack, 'PACK_FAIL_KEEPS_OLD_PACK_FILE');
    ok(fs.readFileSync(P.db, 'utf8') === idxBeforeFail, 'PACK_FAIL_DOES_NOT_WRITE_INDEX');
    ok((store.getLine('l_kettle').vars || {})['产品'] === '注入测试用产品 X', 'PACK_FAIL_KEEPS_CHANGES_IN_MEMORY');
    ok(!fs.readdirSync(path.dirname(kettlePack)).some((f) => f.endsWith('.tmp')), 'PACK_FAIL_CLEANS_TEMP_FILE');
    failTarget = null;
    store.setStar('l_kettle', !bootStar);
    st = store.getPersistStatus();
    ok(st.ok === true && st.seq > seq0 && st.failedPacks.length === 0, 'PACK_RETRY_SUCCEEDS', { ok: st.ok });
    const diskAfterRetry = readJ(kettlePack);
    const idxAfterRetry = readJ(P.db);
    ok(JSON.stringify(diskAfterRetry.vars) === JSON.stringify(newVars) && idxAfterRetry.lines.some((x) => x.id === 'l_kettle'), 'RETRY_FLUSHES_PENDING_PACK_AND_INDEX');
    ok(JSON.stringify(readJ(bakPack).vars) !== JSON.stringify(newVars), 'DAILY_SNAPSHOT_KEEPS_FIRST_STATE_OF_DAY');

    /* ---------- C. 索引写失败：不改写半截，内存保留，后续重试成功 ---------- */
    const idxGoodText = fs.readFileSync(P.db, 'utf8');
    const packGoodText = fs.readFileSync(kettlePack, 'utf8');
    failTarget = path.resolve(P.db);
    const seq1 = store.getPersistStatus().seq;
    store.setStar('l_kettle', bootStar);
    st = store.getPersistStatus();
    ok(st.ok === false && st.seq > seq1 && /索引|index/i.test(String(st.error || '')), 'INDEX_FAIL_REPORTS_ERROR', { error: st.error });
    ok(fs.readFileSync(P.db, 'utf8') === idxGoodText, 'INDEX_FAIL_KEEPS_OLD_INDEX_INTACT');
    ok(readJ(P.db).lines.find((x) => x.id === 'l_kettle').starred === !bootStar, 'INDEX_FAIL_OLD_INDEX_STILL_VALID_JSON');
    ok(store.publicDB().lines.find((x) => x.id === 'l_kettle').starred === bootStar, 'INDEX_FAIL_KEEPS_MEMORY_CHANGE');
    failTarget = null;
    store.setVars('l_kettle', Object.assign({}, newVars, { '产品': '注入测试用产品 Y' }));
    st = store.getPersistStatus();
    ok(st.ok === true && st.error === '', 'INDEX_RETRY_SUCCEEDS');
    ok(readJ(P.db).lines.find((x) => x.id === 'l_kettle').starred === bootStar && readJ(kettlePack).vars['产品'] === '注入测试用产品 Y', 'RETRY_FLUSHES_INDEX_AND_PACK');
    ok(fs.readFileSync(kettlePack, 'utf8') !== packGoodText, 'RETRY_UPDATED_PACK_FILE');

    /* ---------- D. data.json 损坏：索引 + 正文一起从每日备份恢复 ---------- */
    const linesBeforeCorrupt = store.publicDB().lines.length;
    fs.writeFileSync(P.db, '{ 这不是合法 JSON ]]]', 'utf8');
    store.init();
    const restored = store.publicDB();
    const rKettle = restored.lines.find((x) => x.id === 'l_kettle');
    ok(restored.lines.length === linesBeforeCorrupt && restored.lines.length === 5, 'CORRUPT_INDEX_RESTORED_LINES', { n: restored.lines.length });
    ok(restored.notice && restored.notice.type === 'restored' && restored.notice.file === `data-${today}.json`, 'CORRUPT_INDEX_NOTICE_RESTORED', restored.notice);
    ok(!!rKettle && (rKettle.vars || {})['产品'] === originalVars['产品'] && rKettle.starred === bootStar, 'CORRUPT_RESTORES_INDEX_STATE');
    ok((restored.notice && restored.notice.packFiles >= 1) || fs.existsSync(kettlePack), 'RESTORE_REPORTS_RECOVERED_PACKS', { packFiles: restored.notice && restored.notice.packFiles });
    ok(readJ(kettlePack).vars['产品'] === originalVars['产品'], 'CORRUPT_RESTORES_PACK_CONTENT_FROM_SNAPSHOT', { product: readJ(kettlePack).vars['产品'] });
    ok(fs.readdirSync(P.root).some((f) => f.startsWith('data.json.corrupt-')), 'CORRUPT_INDEX_KEPT_ASIDE');
    ok(fs.readdirSync(path.dirname(kettlePack)).some((f) => f.startsWith('pack.json.corrupt-')), 'CORRUPT_PACK_KEPT_ASIDE_BEFORE_RESTORE');
    let idxAfterRestore = null;
    try { idxAfterRestore = readJ(P.db); } catch (_) {}
    ok(!!idxAfterRestore && Array.isArray(idxAfterRestore.lines) && idxAfterRestore.lines.some((x) => x.id === 'l_kettle'), 'RESTORED_INDEX_REWRITTEN_VALID');

    /* ---------- E. pack 缺失：不重建空壳；其它写入不覆盖损坏包条目 ---------- */
    const idxBeforeDamage = readJ(P.db);
    const blenderEntryBefore = idxBeforeDamage.lines.find((x) => x.id === 'l_blender');
    fs.rmSync(path.join(P.packs, 'l_blender'), { recursive: true, force: true });
    store.init();
    const dmgDb = store.publicDB();
    ok(dmgDb.notice && dmgDb.notice.type === 'damaged' && dmgDb.notice.packs >= 1, 'MISSING_PACK_SHOWS_DAMAGED_NOTICE', dmgDb.notice);
    ok(store.isDamagedLine('l_blender') === true && store.isDamagedLine('l_kettle') !== true, 'MISSING_PACK_TRACKED_DAMAGED');
    ok(!fs.existsSync(blenderPack), 'MISSING_PACK_NOT_REBUILT_AS_EMPTY_STUB');
    const airStarBefore = !!store.getLine('l_airfryer').starred;
    store.setStar('l_airfryer', !airStarBefore);
    st = store.getPersistStatus();
    ok(st.ok === true && st.damaged.includes('l_blender'), 'OTHER_WRITE_REPORTS_DAMAGED_SKIPPED', { ok: st.ok, damaged: st.damaged });
    ok(!fs.existsSync(blenderPack), 'OTHER_WRITE_STILL_DOES_NOT_CREATE_STUB');
    const idxAfterOtherWrite = readJ(P.db);
    ok(JSON.stringify(idxAfterOtherWrite.lines.find((x) => x.id === 'l_blender')) === JSON.stringify(blenderEntryBefore), 'DAMAGED_INDEX_SUMMARY_KEPT_WHEN_OTHER_PACK_SAVED');
    ok(idxAfterOtherWrite.lines.find((x) => x.id === 'l_airfryer').starred === !airStarBefore, 'OTHER_PACK_STILL_SAVES_NORMALLY');
    store.trashLine('l_blender');
    ok(!!store.getLine('l_blender') && !store.publicDB().trash.some((t) => t && t.line && t.line.id === 'l_blender') && fs.existsSync(airPack), 'DAMAGED_PACK_REFUSES_TRASH');
  } catch (e) {
    fail++;
    console.log('FAIL EXCEPTION ' + String(e && e.stack || e));
  }
  console.log(`RESULT passed=${pass} failed=${fail}`);
  app.exit(fail ? 1 : 0);
});
