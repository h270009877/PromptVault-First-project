/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.3.0 库结构 v5（素材包文件夹 + 瘦身索引 + 文件夹 ID + 清单 + 回收站已删标记）
   直接调 store API，不开界面，运行快。*/
const { app } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');
const crypto = require('crypto');

const UD = tempDir('test-userdata-storage');
const SYNC = tempDir('test-storage-sync');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(UD); rm(SYNC);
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
const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

app.whenReady().then(async () => {
  try {
    const store = require('../src/store.js');
    store.init();
    const P = store.getPaths();
    const packPath = (id) => path.join(P.packs, id, 'pack.json');
    const idxPath = P.db;
    ok(P.packs === path.join(UD, 'library', 'packs') && P.trashPacks === path.join(UD, 'library', 'trash') && P.manifest === path.join(UD, 'library', 'manifest.json'),
      '路径：library/packs、library/trash、library/manifest.json 就位');

    // 1) data.json 已瘦身成索引
    const idx0 = readJ(idxPath);
    const kPack0 = readJ(packPath('l_kettle'));
    ok(idx0.format === 'pv-index' && idx0.version === 5 && !('rounds' in idx0) && Array.isArray(idx0.lines), 'data.json = 索引（无 rounds 整表）', Object.keys(idx0));
    ok(idx0.lines.length === 5 && idx0.lines.every((e) => typeof e.id === 'string' && typeof e.rounds === 'number' && typeof e.folderId === 'string' && !('pos' in e)),
      '索引只存摘要（id/标题/标签/folderId/轮次数…）', idx0.lines[0]);
    ok(Array.isArray(idx0.folders) && idx0.folders.every((f) => /^f_[a-z0-9]+$/.test(f.id) && typeof f.name === 'string') && idx0.folders.some((f) => f.name === '家电 · 主图'),
      '文件夹登记表：ID + 显示名', idx0.folders.slice(0, 2));

    // 2) 每个素材包一个自包含文件夹
    ok(kPack0.format === 'pv-pack' && kPack0.id === 'l_kettle' && kPack0.rounds.length === 2 && kPack0.rounds[1].status === 'final',
      'library/packs/l_kettle/pack.json 存完整档案与轮次', { rounds: kPack0.rounds.length });
    const fMain = idx0.folders.find((f) => f.name === '家电 · 主图');
    ok(kPack0.folderId === fMain.id && kPack0.title === '不锈钢电水壶 · 暖光厨房' && Array.isArray(kPack0.tags) && Array.isArray(kPack0.vars ? Object.keys(kPack0.vars) : []),
      'pack.json 用 folderId 引用文件夹（存 ID 不存名字）', { folderId: kPack0.folderId });
    ok(Array.isArray(kPack0.assets) && kPack0.assets.length === 0, '内置示例图不算用户图，不打进包', kPack0.assets);
    const manifest0 = readJ(P.manifest);
    ok(manifest0.format === 'pv-manifest' && manifest0.packs.length === 5 && manifest0.packs.every((e) => typeof e.updatedAt === 'number' && e.pack === 'packs/' + e.id + '/pack.json'),
      'library/manifest.json 轻量清单列出全部包', manifest0.packs[0]);
    const idxSize = fs.statSync(idxPath).size;
    const packSum = manifest0.packs.reduce((s, e) => s + fs.statSync(path.join(UD, 'library', e.pack)).size, 0);
    ok(idxSize < packSum, '索引体积小于全部包体积之和', { idxSize, packSum });

    // 3) 用户图挂进包 → 包目录里出现原图 + 缩略图（硬链接，不占双份）
    const pngFile = tempPath('test-storage-img.png');
    fs.writeFileSync(pngFile, PNG1);
    const asset = store.importAsset(pngFile, 'storage-test.png');
    try { fs.unlinkSync(pngFile); } catch (_) {}
    const kettle = store.getLine('l_kettle');
    const kr = store.lineRounds('l_kettle').pop();
    const beforeOther = fs.statSync(packPath('l_blender')).mtimeMs;
    await sleep(30);
    store.addOutputs(kr.id, [asset.id]);
    const kPack1 = readJ(packPath('l_kettle'));
    const imgDst = path.join(P.packs, 'l_kettle', 'images', asset.id + '.png');
    const thDst = path.join(P.packs, 'l_kettle', 'thumbs', asset.id + '.jpg');
    ok(kPack1.assets.includes(asset.id) && kPack1.rounds.some((r) => r.slots.outputs.includes(asset.id)),
      '挂图后 pack.json 的 assets 清单与轮次同步更新', { assets: kPack1.assets });
    ok(fs.existsSync(imgDst) && fs.readFileSync(imgDst).equals(PNG1) && fs.existsSync(thDst) && fs.statSync(thDst).size > 0,
      '包目录内自带原图与缩略图（可整包拷走）', { img: fs.existsSync(imgDst), thumb: fs.existsSync(thDst) });
    let inoSame = false;
    try { inoSame = fs.statSync(imgDst).ino === fs.statSync(asset.file).ino; } catch (_) {}
    ok(inoSame, '包内原图与 assets 原件硬链接（同 inode，不占双份空间）', { inoSame });
    ok(fs.statSync(packPath('l_blender')).mtimeMs === beforeOther, '只改写动的包：没改的 l_blender pack.json 不重写');

    // 4) 改标题：只重写这一个包；别的包不动
    const kB = fs.statSync(packPath('l_kettle')).mtimeMs;
    const bB = fs.statSync(packPath('l_blender')).mtimeMs;
    await sleep(30);
    store.updateLineMeta('l_kettle', { title: '不锈钢电水壶 · 暖光厨房（改）', tags: ['暖光', '测试'] });
    const kPack2 = readJ(packPath('l_kettle'));
    ok(kPack2.title.endsWith('（改）') && kPack2.tags.join(',') === '暖光,测试' && fs.statSync(packPath('l_kettle')).mtimeMs > kB && fs.statSync(packPath('l_blender')).mtimeMs === bB,
      '改一个包只写一个 pack.json，其余包不动', { title: kPack2.title });

    // 5) 文件夹按 ID 引用：纯改名不换 ID、不重写任何包
    const kBeforeRename = fs.statSync(packPath('l_kettle')).mtimeMs;
    const renameRes = store.renameFolder('家电 · 主图', '家电 · 主图（新）');
    await sleep(30);
    const idx1 = readJ(idxPath);
    const fMainNew = idx1.folders.find((f) => f.name === '家电 · 主图（新）');
    const kPack3 = readJ(packPath('l_kettle'));
    ok(renameRes.ok && fMainNew && fMainNew.id === fMain.id && !idx1.folders.some((f) => f.name === '家电 · 主图'),
      '改名：登记表里同一 ID 换显示名', { oldId: fMain.id, newId: fMainNew && fMainNew.id });
    ok(kPack3.folderId === fMain.id && fs.statSync(packPath('l_kettle')).mtimeMs === kBeforeRename,
      '改名零成本：pack.json 的 folderId 不变、包文件不重写', { folderId: kPack3.folderId });
    ok(store.getLine('l_kettle').folder === '家电 · 主图（新）', '对外显示的文件夹名跟着新名字');
    // 5b) 合并改名：移到另一个已有文件夹 → 包 folderId 才跟着改
    store.createFolder('临时分类A');
    const lampBefore = store.getLine('l_lamp');
    store.updateLineMeta('l_lamp', { folder: '临时分类A' });
    const idx2 = readJ(idxPath);
    const fTmp = idx2.folders.find((f) => f.name === '临时分类A');
    const fScene = idx2.folders.find((f) => f.name === '家电 · 场景图');
    const pLamp0 = readJ(packPath('l_lamp'));
    ok(!!fTmp && pLamp0.folderId === fTmp.id, '改文件夹：包写入新 folderId', { got: pLamp0.folderId, want: fTmp.id });
    store.renameFolder('临时分类A', '家电 · 场景图');
    const idx3 = readJ(idxPath);
    const pLamp1 = readJ(packPath('l_lamp'));
    ok(!idx3.folders.some((f) => f.id === fTmp.id) && pLamp1.folderId === fScene.id && store.getLine('l_lamp').folder === '家电 · 场景图',
      '合并改名：包归到目标文件夹的 ID（原 ID 注销）', { lampFolderId: pLamp1.folderId, sceneId: fScene.id });
    // 5c) 删除文件夹：包归「未分类」，folderId 置空
    store.deleteFolder('家电 · 主图（新）');
    const pKettleAfterDel = readJ(packPath('l_kettle'));
    ok(store.getLine('l_kettle').folder === '未分类' && pKettleAfterDel.folderId === null, '删除文件夹：包 folderId 置空（未分类）', { folderId: pKettleAfterDel.folderId });

    // 6) 回收站：library/trash/<包ID>/pack.json 带 deleted_at 标记，可恢复
    store.trashLine('l_airfryer');
    const idx4 = readJ(idxPath);
    const tEntry = idx4.trash.find((t) => t.lineId === 'l_airfryer');
    const trashPackFile = path.join(P.trashPacks, 'l_airfryer', 'pack.json');
    const tPack = fs.existsSync(trashPackFile) ? readJ(trashPackFile) : null;
    ok(!!tEntry && !idx4.lines.some((e) => e.id === 'l_airfryer') && tPack && tPack.deleted_at > 0 && tPack.id === 'l_airfryer',
      '移入回收站：包进 library/trash 且 pack.json 打 deleted_at 已删标记', { trashId: tEntry && tEntry.id, deleted_at: tPack && tPack.deleted_at });
    ok(!fs.existsSync(path.join(P.packs, 'l_airfryer')), '移入回收站后活动包目录移除（不重复占位）');
    const restored = store.trashRestore(tEntry.id);
    const pBack = fs.existsSync(packPath('l_airfryer')) ? readJ(packPath('l_airfryer')) : null;
    ok(!!restored.lineId && pBack && !('deleted_at' in pBack) && !fs.existsSync(trashPackFile) && store.getLine('l_airfryer'),
      '恢复：包回到 library/packs、去掉已删标记、清掉回收站目录');

    // 7) 重载（重新 init 读索引 + 各包）内容一致
    const expectTitle = store.getLine('l_kettle').title;
    const expectRounds = store.lineRounds('l_kettle').length;
    const expectTrash = store.publicDB().trash.length;
    store.init();
    ok(store.getLine('l_kettle') && store.getLine('l_kettle').title === expectTitle && store.lineRounds('l_kettle').length === expectRounds && store.publicDB().trash.length === expectTrash,
      '重载：从索引 + 各 pack.json 还原整库（标题/轮次/回收站一致）');
    ok(store.getLine('l_kettle').folder === '未分类' && store.getAssetRaw(asset.id) && fs.existsSync(store.getAssetRaw(asset.id).file),
      '重载：文件夹名（由 folderId 映射）与素材数据完好');

    // 8) 同步包带小清单 manifest.json；全是旧内容时不算待收更新
    const sent = store.syncSend({ all: true });
    const bdirs = fs.readdirSync(SYNC, { withFileTypes: true }).filter((e) => e.isDirectory() && /^pv_/.test(e.name));
    const bdir = bdirs[0] && path.join(SYNC, bdirs[0].name);
    const bManifest = bdir && fs.existsSync(path.join(bdir, 'manifest.json')) ? readJ(path.join(bdir, 'manifest.json')) : null;
    ok(sent.ok && bManifest && bManifest.format === 'pv-sync-manifest' && Array.isArray(bManifest.lines) && bManifest.lines.length === sent.sent && bManifest.lines.every((x) => x.id && x.updatedAt > 0),
      '同步包：manifest.json 小清单列出每个包的 id / 更新时间', { sent: sent.sent, lines: bManifest && bManifest.lines.length });
    ok(fs.existsSync(path.join(bdir, 'bundle.json')), 'bundle.json 仍在（兼容旧版接收端）');
    // 伪造一个「全是旧内容」的同事包：manifest 里更新时间早于本地 → 不亮红点、扫描直接跳过
    const staleDir = path.join(SYNC, 'pv_旧包_20260101-000000_old1');
    fs.mkdirSync(staleDir, { recursive: true });
    fs.writeFileSync(path.join(staleDir, 'manifest.json'), JSON.stringify({
      format: 'pv-sync-manifest', version: 1, sender: '老李', installId: 'pv_otherold0001', createdAt: Date.now() - 999999,
      lines: [{ id: 'l_kettle', updatedAt: 1, rounds: 2 }],
    }), 'utf8');
    fs.writeFileSync(path.join(staleDir, 'bundle.json'), JSON.stringify({ format: 'pv-sync', version: 1, sender: '老李', installId: 'pv_otherold0001', lines: [] }), 'utf8');
    const stStale = store.syncState();
    ok(stStale.hasUpdate === false && stStale.pending === 0, '清单预判：只有旧内容的同事包不算待收更新', stStale);
    const scanStale = store.syncScan();
    ok(scanStale.ok && scanStale.added === 0 && scanStale.updated === 0, '清单预判：扫描直接跳过旧包，不解析整包', scanStale);
    ok(store.syncScan().bundles === 0, '旧包已标记处理，重复扫描不再碰');

    console.log(`RESULT passed=${pass} failed=${fail}`);
    try { rm(SYNC); rm(UD); } catch (_) {}
    app.exit(fail ? 1 : 0);
  } catch (e) {
    console.error('TEST CRASH', e && e.stack || e);
    app.exit(3);
  }
});
