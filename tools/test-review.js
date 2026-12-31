/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.3.2 代码审查修复（存储层）：启动自愈缺失包 / 元数据无改动不写盘 / 空包图片目录清理 / 旧分享快照保留素材 / 同步 done 表清理 */
const { app } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const UD_A = tempDir('test-review-a');
const UD_B = tempDir('test-review-b');
const UD_C = tempDir('test-review-c');
const SYNC = tempDir('test-review-sync');
const rm = (p) => { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} };
rm(UD_A); rm(UD_B); rm(UD_C); rm(SYNC);
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC;
app.setPath('userData', UD_A);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 120000);

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('PASS ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
}
const readJ = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const back = (s) => s.split(path.sep).join('/');

app.whenReady().then(async () => {
  try {
    const store = require('../src/store.js');

    /* ---------- A. 正常初始化：v5 库 ---------- */
    store.init();
    const P = store.getPaths();
    const blenderPack = path.join(UD_A, 'library', 'packs', 'l_blender', 'pack.json');
    ok(fs.existsSync(blenderPack), 'SEED_PACK_EXISTS');

    // A1) v0.5.0 数据保护：包正文缺失时，启动绝不再用索引摘要重建空壳（那会把原包覆盖成空包）
    // 原索引与损坏现场保持原样，并给出 damaged 通知；损坏的包也不能被当成普通包移进回收站
    const indexAtBoot = readJ(P.db);
    const blenderLineBefore = indexAtBoot.lines.find((x) => x.id === 'l_blender');
    rm(path.join(UD_A, 'library', 'packs', 'l_blender'));
    store.init();
    ok(!fs.existsSync(blenderPack), 'MISSING_PACK_NOT_REBUILT_AS_STUB');
    const idxB = readJ(P.db);
    ok(idxB.format === 'pv-index' && idxB.lines.some((x) => x.id === 'l_blender'), 'INDEX_KEEPS_MISSING_PACK_LINE');
    ok(JSON.stringify(idxB.lines.find((x) => x.id === 'l_blender')) === JSON.stringify(blenderLineBefore), 'DAMAGED_PACK_INDEX_ENTRY_KEPT_AS_IS');
    ok(idxB.format === 'pv-index' && idxB.updatedAt === indexAtBoot.updatedAt, 'DAMAGED_BOOT_SKIPS_BOOT_REPAIR_WRITE');
    const dbDamaged = store.publicDB();
    ok(dbDamaged.notice && dbDamaged.notice.type === 'damaged' && dbDamaged.notice.packs >= 1 && dbDamaged.notice.count >= 1, 'DAMAGED_NOTICE_SHOWN', dbDamaged.notice);
    ok(store.isDamagedLine('l_blender') === true && store.isDamagedLine('l_kettle') !== true, 'DAMAGED_LINE_TRACKED');
    const beforeTrashTry = fs.readFileSync(P.db, 'utf8');
    store.trashLine('l_blender');
    ok(!!store.getLine('l_blender') && !store.publicDB().trash.some((t) => t.line && t.line.id === 'l_blender') && fs.readFileSync(P.db, 'utf8') === beforeTrashTry,
      'DAMAGED_LINE_REFUSES_TRASH');

    // A2) updateLineMeta 无改动不写盘；有改动才写
    await sleep(30);
    const at0 = readJ(P.db).updatedAt;
    const kl = store.getLine('l_kettle');
    await sleep(30);
    const same = store.updateLineMeta('l_kettle', { title: kl.title, folder: kl.folder, tags: kl.tags.slice() });
    await sleep(20);
    ok(same.ok && readJ(P.db).updatedAt === at0, 'META_NOOP_SKIPS_DISK_WRITE', { at0, now: readJ(P.db).updatedAt });
    const changed = store.updateLineMeta('l_kettle', { title: '不锈钢电水壶 · 暖光厨房（审阅）' });
    ok(changed.ok && readJ(P.db).updatedAt > at0, 'META_CHANGE_STILL_WRITES');

    // A3) 包内图片全部移除后，images/ thumbs/ 目录应被彻底清掉（非空残留旧图的问题）
    const pngFile = tempPath('test-review-img.png');
    fs.writeFileSync(pngFile, PNG1);
    const asset = store.importAsset(pngFile, 'review.png');
    try { fs.unlinkSync(pngFile); } catch (_) {}
    const kr = store.lineRounds('l_kettle').pop();
    store.addOutputs(kr.id, [asset.id]);
    const packDir = path.join(UD_A, 'library', 'packs', 'l_kettle');
    ok(fs.existsSync(path.join(packDir, 'images', asset.id + '.png')) && fs.existsSync(path.join(packDir, 'thumbs', asset.id + '.jpg')),
      'PACK_LINKS_ASSET_IMAGES', asset.id);
    store.setRoundPools(kr.id, { outputIds: [], poolIds: [] });
    ok(!fs.existsSync(path.join(packDir, 'images')) && !fs.existsSync(path.join(packDir, 'thumbs')),
      'PACK_IMAGE_DIRS_REMOVED_WHEN_EMPTY',
      { images: fs.existsSync(path.join(packDir, 'images')), thumbs: fs.existsSync(path.join(packDir, 'thumbs')) });

    /* ---------- B. v4 旧库迁移 + 旧分享快照（无 assetIds）引用的素材不能被当孤儿清理 ---------- */
    const bucket = crypto.createHash('md5').update('a_legacy').digest('hex').slice(0, 2);
    const legacyFile = path.join(UD_B, 'assets', 'images', bucket, 'a_legacy.png');
    const legacyThumb = path.join(UD_B, 'assets', 'thumbs', bucket, 'a_legacy.jpg');
    fs.mkdirSync(path.dirname(legacyFile), { recursive: true });
    fs.mkdirSync(path.dirname(legacyThumb), { recursive: true });
    fs.writeFileSync(legacyFile, PNG1);
    fs.writeFileSync(legacyThumb, PNG1);
    const tNow = Date.now();
    const v4 = {
      version: 4,
      folders: ['未分类'],
      lines: [{ id: 'l_keep', title: '保留的包', folder: '未分类', tags: [], vars: {}, starred: false, uses: 0, adopt: 0, rating: 0, created_at: tNow, updated_at: tNow }],
      rounds: [{ id: 'r_keep', line_id: 'l_keep', n: 1, parent_id: null, kind: 'base', status: 'draft', verdict: null, model: 'jimeng', paramsText: '', seed: null, ar: '3:4', note: '', pos: 'p', neg: 'n', slots: { ref: null, refs: [], product: null, output: null, outputs: [] }, created_at: tNow, diff: null }],
      assets: [{ id: 'a_legacy', name: 'legacy.png', file: legacyFile, thumb: legacyThumb, hash: 'legacyhash', w: 1, h: 1, source: 'import', created_at: tNow }],
      inbox: [],
      shares: [{ token: 'legacy0001', roundId: 'r_old', lineId: 'l_old', createdAt: tNow, snapshot: { title: '旧快照', images: { output: pathToFileURL(legacyThumb).href, outputs: [], refs: [] }, vars: {}, pos: 'p', neg: 'n' } }],
      trash: [{ id: 't_legacy', deleted_at: tNow, line: { id: 'l_trash', title: '回收站旧包', folder: '未分类', tags: [], vars: {}, starred: false, uses: 0, adopt: 0, rating: 0, created_at: tNow, updated_at: tNow }, rounds: [], shares: [] }],
    };
    fs.mkdirSync(UD_B, { recursive: true });
    fs.writeFileSync(path.join(UD_B, 'data.json'), JSON.stringify(v4), 'utf8');
    app.setPath('userData', UD_B);
    store.init();
    ok(readJ(path.join(UD_B, 'data.json')).format === 'pv-index', 'LEGACY_V4_MIGRATED_TO_INDEX');
    ok(fs.readdirSync(UD_B).some((f) => f.startsWith('data.json.v4-backup-')), 'LEGACY_BACKUP_CREATED');
    const purge = store.trashPurge('t_legacy');
    ok(!!store.getAssetRaw('a_legacy') && fs.existsSync(legacyFile),
      'LEGACY_SHARE_SNAPSHOT_KEEPS_ASSET', { removedAssets: purge && purge.removedAssets, thumbUrl: back(pathToFileURL(legacyThumb).href).slice(-48) });

    /* ---------- C. 同步 done 表：共享里删掉的旧包名会被清理，不再无限增长 ---------- */
    app.setPath('userData', UD_C);
    store.init();
    const cfgFile = path.join(UD_C, 'sync-config.json');
    store.syncScan();
    const cfg1 = readJ(cfgFile);
    ok(typeof cfg1.installId === 'string' && cfg1.installId.startsWith('pv_'), 'SYNC_CFG_READY', { installId: cfg1.installId });
    const bdir = path.join(SYNC, 'pv_me_review');
    fs.mkdirSync(bdir, { recursive: true });
    fs.writeFileSync(path.join(bdir, 'bundle.json'), JSON.stringify({ format: 'pv-sync', version: 1, sender: 'me', installId: cfg1.installId, createdAt: Date.now(), lines: [] }), 'utf8');
    store.syncScan();
    ok(readJ(cfgFile).done.pv_me_review > 0, 'SYNC_DONE_RECORDS_SELF_BUNDLE');
    rm(bdir);
    store.syncScan();
    ok(!('pv_me_review' in readJ(cfgFile).done), 'SYNC_DONE_PRUNED_WHEN_BUNDLE_GONE', readJ(cfgFile).done);

    console.log(`RESULT passed=${pass} failed=${fail}`);
    app.exit(fail ? 1 : 0);
  } catch (e) {
    console.log('ERROR', e && e.stack ? e.stack : e);
    app.exit(2);
  }
});
