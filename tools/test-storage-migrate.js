/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.3.0 旧版 v4 整库 → v5 拆包迁移
   覆盖：旧 data.json 先备份 data.json.v4-backup-*；拆出 library/packs/<id>/pack.json + 图片镜像；
        回收站写 library/trash/<id>/pack.json（deleted_at 已删标记）；inbox/shares/文件夹登记保留；
        第二次启动直接读 v5 索引，不再重复备份。*/
const { app } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const UD = tempDir('test-userdata-migrate');
const SYNC = tempDir('test-migrate-sync');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(UD); rm(SYNC);
process.env.PV_SYNC_DIR = tempPath('test-sync-iso-absent');
app.setPath('userData', UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 120000);

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const LEGACY_ID = 'a_oldlegacy001';
const bkt = require('crypto').createHash('md5').update(LEGACY_ID).digest('hex').slice(0, 2);
fs.mkdirSync(path.join(UD, 'assets', 'images', bkt), { recursive: true });
fs.mkdirSync(path.join(UD, 'assets', 'thumbs', bkt), { recursive: true });
const legacyFile = path.join(UD, 'assets', 'images', bkt, LEGACY_ID + '.png');
const legacyThumb = path.join(UD, 'assets', 'thumbs', bkt, LEGACY_ID + '.jpg');
fs.writeFileSync(legacyFile, PNG);
fs.writeFileSync(legacyThumb, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
const now = Date.now();
const oldRound = (id, lineId, out) => ({
  id, line_id: lineId, n: 1, parent_id: null, kind: 'base', status: 'draft', verdict: null,
  model: 'jimeng', paramsText: '比例 3:4 · seed 1', seed: 1, ar: '3:4', note: '旧轮次', pos: '旧正向 {{产品}}', neg: '旧负向',
  slots: { ref: null, refs: [], product: null, output: out, outputs: [out] }, created_at: now - 5000, diff: null,
});
const fixture = {
  version: 4,
  folders: ['家电 · 主图', '老自定义分类'],
  lines: [
    { id: 'l_old1', title: '旧包一', folder: '家电 · 主图', tags: ['旧标签'], vars: { 产品: '旧水壶' }, starred: true, uses: 3, adopt: 50, rating: 4, created_at: now - 9000, updated_at: now - 4000 },
    { id: 'l_old2', title: '旧包二', folder: '老自定义分类', tags: [], vars: {}, starred: false, uses: 0, adopt: 0, rating: 0, created_at: now - 8000, updated_at: now - 3000 },
  ],
  rounds: [oldRound('r_old1', 'l_old1', LEGACY_ID), oldRound('r_old2', 'l_old2', null)],
  assets: [{ id: LEGACY_ID, name: 'legacy.png', file: legacyFile, thumb: legacyThumb, hash: 'legacyhash001', w: 1, h: 1, source: 'import', created_at: now - 9000 }],
  inbox: [{ id: 'ib_old', title: '旧暂存', raw: '旧暂存词', neg: '', model: 'jimeng', folder: '家电 · 主图', assetIds: [], assetId: null, outputIds: [], extraText: '', extraFiles: [], createdAt: now - 1000, done: false }],
  shares: [{ token: 'oldtoken1', roundId: 'r_old1', lineId: 'l_old1', assetIds: [LEGACY_ID], createdAt: now - 2000, snapshot: { title: '旧包一', folder: '家电 · 主图', tags: [], vars: {}, model: 'jimeng', toolName: '即梦', n: 1, note: '', pos: '旧正向', neg: '旧负向', paramsText: '', seed: 1, ar: '3:4', status: 'draft', verdict: null, images: { output: '', outputs: [], product: '', ref: '', refs: [] }, diff: null, createdAt: now - 2000 } }],
  trash: [{ id: 't_old', deleted_at: now - 500, line: { id: 'l_trashold', title: '旧回收站包', folder: '家电 · 主图', tags: [], vars: {}, starred: false, uses: 0, adopt: 0, rating: 0, created_at: now - 7000, updated_at: now - 6000 }, rounds: [oldRound('r_trashold', 'l_trashold', null)], shares: [] }],
};
const oldRaw = JSON.stringify(fixture, null, 2);
fs.writeFileSync(path.join(UD, 'data.json'), oldRaw, 'utf8');

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('PASS ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
}
const readJ = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

app.whenReady().then(() => {
  try {
    const store = require('../src/store.js');
    store.init();
    const P = store.getPaths();
    // 1) 旧数据先备份
    const baks = fs.readdirSync(UD).filter((f) => /^data\.json\.v4-backup-\d+$/.test(f));
    ok(baks.length === 1 && fs.readFileSync(path.join(UD, baks[0]), 'utf8') === oldRaw, '旧 data.json 原样备份为 data.json.v4-backup-<时间戳>', baks);
    // 2) 索引 + 登记表
    const idx = readJ(path.join(UD, 'data.json'));
    ok(idx.format === 'pv-index' && idx.version === 5 && idx.lines.length === 2 && idx.trash.length === 1 && idx.inbox.length === 1 && idx.shares.length === 1,
      'data.json 改写为索引：2 包 + 1 回收站 + inbox/shares 原样保留', { lines: idx.lines.length, trash: idx.trash.length });
    const fMain = idx.folders.find((f) => f.name === '家电 · 主图');
    const fCustom = idx.folders.find((f) => f.name === '老自定义分类');
    ok(!!fMain && !!fCustom && /^f_[a-z0-9]+$/.test(fMain.id), '旧文件夹名字补登记表（ID+名字）', idx.folders);
    // 3) 拆包
    const p1 = readJ(path.join(P.packs, 'l_old1', 'pack.json'));
    ok(p1.format === 'pv-pack' && p1.title === '旧包一' && p1.folderId === fMain.id && p1.rounds.length === 1 && p1.rounds[0].pos === '旧正向 {{产品}}' && p1.vars['产品'] === '旧水壶' && p1.tags.join(',') === '旧标签' && p1.starred === true,
      'l_old1 拆成 pack.json（轮次/变量/标签/收藏齐全）', { folderId: p1.folderId });
    const p2 = readJ(path.join(P.packs, 'l_old2', 'pack.json'));
    ok(p2.folderId === fCustom.id, '自定义文件夹的包也按 ID 引用', p2.folderId);
    const pImg = path.join(P.packs, 'l_old1', 'images', LEGACY_ID + '.png');
    const pTh = path.join(P.packs, 'l_old1', 'thumbs', LEGACY_ID + '.jpg');
    ok(p1.assets.length === 1 && p1.assets[0] === LEGACY_ID && fs.existsSync(pImg) && fs.existsSync(pTh) && fs.readFileSync(pImg).equals(PNG),
      '包目录带上了该包用到的原图 + 缩略图', p1.assets);
    ok(!fs.existsSync(path.join(P.packs, 'l_old2', 'images')) || fs.readdirSync(path.join(P.packs, 'l_old2', 'images')).length === 0,
      '没用图的包不塞图片文件');
    // 4) 回收站包：已删标记
    const tp = readJ(path.join(P.trashPacks, 'l_trashold', 'pack.json'));
    ok(tp.format === 'pv-pack' && tp.id === 'l_trashold' && tp.deleted_at === fixture.trash[0].deleted_at && tp.trashId === 't_old' && tp.rounds.length === 1,
      '旧回收站条目拆成 library/trash/l_trashold/pack.json（deleted_at 已删标记）', { deleted_at: tp.deleted_at });
    ok(idx.trash[0].id === 't_old' && idx.trash[0].lineId === 'l_trashold' && idx.trash[0].deleted_at === fixture.trash[0].deleted_at && !('rounds' in idx.trash[0]),
      '索引里的回收站只留指针（不再复制整包与轮次）', idx.trash[0]);
    // 5) 清单
    const mf = readJ(P.manifest);
    ok(mf.format === 'pv-manifest' && mf.packs.length === 2 && mf.trash.length === 1, 'manifest.json 列出 2 个包 + 1 个回收站包', { packs: mf.packs.length, trash: mf.trash.length });
    // 6) 对外数据完好
    const dbNow = store.publicDB();
    ok(dbNow.lines.length === 2 && dbNow.rounds.length === 2 && dbNow.trash.length === 1 && dbNow.trash[0].line.title === '旧回收站包' && dbNow.inbox.length === 1 && dbNow.shares.length === 1 && dbNow.folders.includes('家电 · 主图') && dbNow.folders.includes('老自定义分类'),
      '对外接口数据完好（lines/rounds/trash/inbox/shares/folders）');
    // 7) 再次启动：读 v5 索引，不再备份、内容一致
    store.init();
    const baks2 = fs.readdirSync(UD).filter((f) => /^data\.json\.v4-backup-\d+$/.test(f));
    const after = store.publicDB();
    ok(baks2.length === 1 && after.lines.length === 2 && after.lines.find((l) => l.id === 'l_old1').title === '旧包一' && after.lines.find((l) => l.id === 'l_old1').folder === '家电 · 主图' && after.rounds.length === 2 && after.trash.length === 1,
      '第二次启动直接读 v5：不重复备份、数据一致', { backups: baks2.length, lines: after.lines.length });
    console.log(`RESULT passed=${pass} failed=${fail}`);
    rm(UD);
    app.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('TEST CRASH', e && e.stack || e);
    app.exit(3);
  }
});
