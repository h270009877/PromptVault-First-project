/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.2.13：大库优化 —— 素材目录分桶迁移 / 旧数据路径自动改写 / 画廊分页与懒加载 / 变量保存只回 ok
   覆盖：旧平铺 assets/<id>.png、assets/thumbs/<id>.jpg 启动后自动迁到 images/xx、thumbs/xx、seed/；
        旧种子图移到 assets/seed/；data.json 里的 file/thumb 路径同步改写；
        新导入图片写入分桶目录；130 条记录时画廊首屏只渲染 60 张、滚动/点按钮加载下一页、筛选后回到第一页、封面 loading=lazy；
        pv.lineVars 只返回 { ok: true }（不回传整库）且数据落盘 */
const electron = require('electron');
const { app, clipboard, nativeImage } = electron;
const { ClipboardItem } = electron;
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');
const crypto = require('crypto');

const TEST_UD = tempDir('test-userdata-scale');
const SEED = path.join(__dirname, '..', 'assets', 'seed');
function cleanDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    try {
      if (e.isDirectory()) { cleanDir(p); fs.rmdirSync(p); } else { fs.unlinkSync(p); }
    } catch (_) { /* 被占用的残留跳过 */ }
  }
}
cleanDir(TEST_UD);
app.setPath('userData', TEST_UD);
process.env.PV_SYNC_DIR = tempPath('test-sync-iso-absent'); // 自检隔离：不让启动 8 秒后的自动收件去扫真实共享目录
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 200000);

const bucketOf = (id) => crypto.createHash('md5').update(String(id)).digest('hex').slice(0, 2);
const LEGACY_ID = 'a_legacy000001';
const LEGACY_BUCKET = bucketOf(LEGACY_ID);
const SEED_BUCKET = bucketOf('a_kettle_v1');

// ---------- 1. 造旧版数据：130 条记录 + 旧平铺素材文件 ----------
fs.mkdirSync(path.join(TEST_UD, 'assets', 'thumbs'), { recursive: true });
const oldLegacyFile = path.join(TEST_UD, 'assets', LEGACY_ID + '.png');
const oldLegacyThumb = path.join(TEST_UD, 'assets', 'thumbs', LEGACY_ID + '.jpg');
const oldSeedFile = path.join(TEST_UD, 'assets', 'a_kettle_v1.png');
const oldSeedThumb = path.join(TEST_UD, 'assets', 'thumbs', 'a_kettle_v1.jpg');
fs.copyFileSync(path.join(SEED, 'kettle-v2.png'), oldLegacyFile);
fs.copyFileSync(path.join(SEED, 'thumbs', 'kettle-v2.jpg'), oldLegacyThumb);
fs.copyFileSync(path.join(SEED, 'kettle-v1.png'), oldSeedFile);
fs.copyFileSync(path.join(SEED, 'thumbs', 'kettle-v1.jpg'), oldSeedThumb);

const now = Date.now();
const lines = [];
const rounds = [];
const TOTAL = 130;
for (let i = 0; i < TOTAL; i++) {
  const lid = `l_t${i}`, rid = `r_t${i}`;
  lines.push({
    id: lid, title: `压测素材包 ${String(i).padStart(3, '0')}`, folder: '压测文件夹', tags: ['压测'],
    starred: false, uses: 0, adopt: 0, rating: 0, vars: {}, created_at: now - i * 1000, updated_at: now - i * 1000,
  });
  rounds.push({
    id: rid, line_id: lid, n: 1, parent_id: null, kind: 'base', status: 'draft', verdict: null,
    model: 'jimeng', pos: `一只咖啡杯置于木桌 ${i}`, neg: '水印', paramsText: '比例 3:4 · steps 28 · CFG 7 · seed 1',
    seed: 1, ar: '3:4', note: `第 ${i} 条`,
    slots: { ref: null, refs: [], product: null, output: i === 0 ? LEGACY_ID : null, outputs: i === 0 ? [LEGACY_ID] : [] },
    created_at: now - i * 1000, extraText: '', extraFiles: [], diff: null,
  });
}
const fixture = {
  version: 4, lines, rounds, inbox: [], shares: [], trash: [],
  assets: [
    { id: 'a_kettle_v1', name: 'kettle-v1.png', file: oldSeedFile, thumb: oldSeedThumb, hash: 'seedhash0001', w: 1728, h: 2368, source: 'seed', created_at: now },
    { id: LEGACY_ID, name: 'legacy.png', file: oldLegacyFile, thumb: oldLegacyThumb, hash: 'legacyhash0001', w: 1728, h: 2368, source: 'import', created_at: now },
  ],
};
fs.writeFileSync(path.join(TEST_UD, 'data.json'), JSON.stringify(fixture, null, 2));

const mainMod = require('../src/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readDisk = () => require('./_disk').readDiskDB(TEST_UD);
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}

app.whenReady().then(async () => {
  try {
    await sleep(2200);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mainMod.showMain();
    await sleep(500);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1200);
    const js = (code) => mw.webContents.executeJavaScript(code, true);

    // ---------- 2. 旧素材自动迁移到分桶布局 ----------
    const disk1 = readDisk();
    const aSeed = disk1.assets.find((a) => a.id === 'a_kettle_v1') || {};
    const aLeg = disk1.assets.find((a) => a.id === LEGACY_ID) || {};
    const newSeedFile = path.join(TEST_UD, 'assets', 'seed', 'kettle-v1.png');
    const newSeedThumb = path.join(TEST_UD, 'assets', 'thumbs', SEED_BUCKET, 'a_kettle_v1.jpg');
    const newLegFile = path.join(TEST_UD, 'assets', 'images', LEGACY_BUCKET, LEGACY_ID + '.png');
    const newLegThumb = path.join(TEST_UD, 'assets', 'thumbs', LEGACY_BUCKET, LEGACY_ID + '.jpg');
    check('MIGRATE_SEED_FILE', fs.existsSync(newSeedFile) && !fs.existsSync(oldSeedFile) && aSeed.file === newSeedFile, { file: aSeed.file.replace(TEST_UD, '<UD>') });
    check('MIGRATE_SEED_THUMB', fs.existsSync(newSeedThumb) && !fs.existsSync(oldSeedThumb) && aSeed.thumb === newSeedThumb, { thumb: aSeed.thumb.replace(TEST_UD, '<UD>') });
    check('MIGRATE_IMPORT_FILE_AND_THUMB', fs.existsSync(newLegFile) && fs.existsSync(newLegThumb) && !fs.existsSync(oldLegacyFile) && !fs.existsSync(oldLegacyThumb) && aLeg.file === newLegFile && aLeg.thumb === newLegThumb,
      { file: aLeg.file.replace(TEST_UD, '<UD>'), thumb: aLeg.thumb.replace(TEST_UD, '<UD>') });
    check('LEGACY_ROOT_CLEAN', fs.readdirSync(path.join(TEST_UD, 'assets')).sort().join(',') === 'images,seed,thumbs',
      fs.readdirSync(path.join(TEST_UD, 'assets')).sort());

    // ---------- 3. 画廊分页（130 条只先画 60 张） ----------
    const page = await js(`({
      cards: document.querySelectorAll('#gallery .card').length,
      more: !!document.getElementById('galleryMore'),
      moreText: (document.querySelector('#galleryMore button') || {}).textContent || '',
      count: document.getElementById('countText').textContent,
      lazy: (document.querySelector('#gallery .card .cover-img') || {}).getAttribute ? document.querySelector('#gallery .card .cover-img').getAttribute('loading') : null,
      firstImg: (document.querySelector('#gallery .card .cover-img') || {}).src || ''
    })`);
    check('GALLERY_FIRST_PAGE_60', page.cards === 60 && page.more && page.moreText.indexOf('60 / 130') >= 0 && page.count.indexOf('130') >= 0, page);
    check('GALLERY_COVER_LAZY', page.lazy === 'lazy' && page.firstImg.indexOf('/thumbs/') >= 0, { lazy: page.lazy, img: page.firstImg.split('/assets/').pop() });

    // 滚到底自动加载下一页（程序滚动会触发浏览器原生 scroll 事件）
    await js(`(function(){ const g = document.getElementById('gallery'); g.scrollTop = g.scrollHeight; })()`);
    await sleep(500);
    const afterScroll = await js(`({ cards: document.querySelectorAll('#gallery .card').length, moreText: (document.querySelector('#galleryMore button') || {}).textContent || '' })`);
    check('GALLERY_SCROLL_LOADS_MORE', afterScroll.cards === 120 && afterScroll.moreText.indexOf('120 / 130') >= 0, afterScroll);

    // 点「加载更多」加载完最后 10 条
    await js(`document.querySelector('#galleryMore button').click()`);
    await sleep(300);
    const afterClick = await js(`({ cards: document.querySelectorAll('#gallery .card').length, more: !!document.getElementById('galleryMore') })`);
    check('GALLERY_BUTTON_LOADS_REST', afterClick.cards === 130 && !afterClick.more, afterClick);

    // 搜索筛选：结果少了正常显示；清空搜索回到第一页 60 张
    await js(`(function(){ const s = document.getElementById('search'); s.value = '压测素材包 129'; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(400);
    const filtered = await js(`({ cards: document.querySelectorAll('#gallery .card').length, titles: Array.from(document.querySelectorAll('#gallery .card .card-title')).map(e => e.textContent) })`);
    check('GALLERY_FILTER_WORKS', filtered.cards === 1 && filtered.titles[0] === '压测素材包 129', filtered);
    await js(`(function(){ const s = document.getElementById('search'); s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(400);
    const restored = await js(`({ cards: document.querySelectorAll('#gallery .card').length, more: !!document.getElementById('galleryMore') })`);
    check('GALLERY_FILTER_RESETS_PAGE', restored.cards === 60 && restored.more, restored);

    // 选中第 1 条后画廊仍保留已加载页数（不会因点击卡片跳回 60 张）
    await js(`document.querySelector('#gallery .card').click()`);
    await sleep(300);
    const afterSelect = await js(`document.querySelectorAll('#gallery .card').length`);
    check('GALLERY_KEEPS_PAGE_ON_SELECT', afterSelect === 60, { cards: afterSelect });

    // ---------- 4. 变量保存只回 ok（不回传整库） ----------
    const varRes = await js(`window.pv.lineVars('l_t0', { '产品': '不锈钢电水壶' })`);
    check('LINE_VARS_SLIM_ACK', varRes && varRes.ok === true && !('lines' in varRes) && Object.keys(varRes).join(',') === 'ok', varRes);
    await sleep(250);
    const disk2 = readDisk();
    const l0 = disk2.lines.find((l) => l.id === 'l_t0') || {};
    check('LINE_VARS_PERSISTED', l0.vars && l0.vars['产品'] === '不锈钢电水壶', l0.vars);

    // ---------- 5. 新导入图片写入分桶目录 ----------
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([fs.readFileSync(path.join(SEED, 'coffee.png'))], { type: 'image/png' }) })]); // Electron 45：异步剪贴板
    const clip = await js(`window.pv.assetClip({})`);
    await sleep(300);
    const disk3 = readDisk();
    const newA = disk3.assets.find((a) => a.id === clip.assetId) || {};
    const nb = bucketOf(clip.assetId);
    const wantNewFile = path.join(TEST_UD, 'assets', 'images', nb, clip.assetId + '.png');
    const wantNewThumb = path.join(TEST_UD, 'assets', 'thumbs', nb, clip.assetId + '.jpg');
    check('NEW_IMPORT_SHARDED', !!clip.assetId && fs.existsSync(wantNewFile) && fs.existsSync(wantNewThumb) && newA.file === wantNewFile && newA.thumb === wantNewThumb,
      { id: clip.assetId, bucket: nb, file: String(newA.file || '').replace(TEST_UD, '<UD>') });

    console.log('RESULT passed=' + passed + ' failed=' + failed);
    console.log('DONE');
  } catch (e) {
    console.log('ERR', e && e.stack || e);
  }
  app.exit(0);
});
