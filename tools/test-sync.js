/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.2.25：团队同步（共享文件夹回收同事素材）
   覆盖：发送（全量 / 增量不重复发 / 图片随包 / 内置示例图不打包）/ 本机 sync-config.json 落盘 /
        收件（新增放「团队同步」文件夹、同 id 更新保留本地文件夹与收藏、只认更新时间较新的、
        新图片入库且素材 id 与对方一致、轮次 diff 重算、重复扫描不重复导入、坏包只跳过一次、
        自己发的包不回收到自己、已删回收站的不被塞回、配置目录校验） */
const { app } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');
const crypto = require('crypto');

const UD = tempDir('test-userdata-sync');
const SYNC = tempDir('test-sync-dir');
process.env.PV_SYNC_DIR = SYNC; // 自检把固定共享位置指到临时目录（正式版固定 \\Sj1\软件共享\TEMP\DC）
function rmDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    try { if (e.isDirectory()) { rmDir(p); fs.rmdirSync(p); } else fs.unlinkSync(p); } catch (_) {}
  }
}
rmDir(UD); rmDir(SYNC);
fs.rmSync(UD, { recursive: true, force: true });
fs.rmSync(SYNC, { recursive: true, force: true });
app.setPath('userData', UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 120000);

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
}
const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PNG2 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

app.whenReady().then(() => {
  const store = require('../src/store.js');
  store.init();
  fs.mkdirSync(SYNC, { recursive: true });

  // 1) 共享位置固定（自检用环境变量指向临时目录）+ 初始状态
  ok(store.syncShareDir() === SYNC, '共享位置解析为测试目录（正式版固定共享地址）', store.syncShareDir());
  const st0 = store.syncState();
  ok(st0.online === true && st0.upload === true && !!st0.name && st0.hasUpdate === false, '初始状态：在线 / 同步开关默认开 / 有署名 / 无待收更新', st0);
  const senderName = st0.name;

  // 2) 造一张用户图，挂到一个种子轮次上
  const pngPath = tempPath('test-sync-img.png');
  fs.writeFileSync(pngPath, PNG1);
  const myAsset = store.importAsset(pngPath, 'team-a.png');
  try { fs.unlinkSync(pngPath); } catch (_) {}
  ok(!!myAsset && /^a_[a-z0-9]+$/.test(myAsset.id), '本地导入一张用户图', myAsset && myAsset.id);
  const db0 = store.publicDB();
  const kettle = db0.lines.find((l) => l.id === 'l_kettle') || db0.lines[0];
  const kRound = db0.rounds.filter((r) => r.line_id === kettle.id).sort((a, b) => a.n - b.n).pop();
  store.addOutputs(kRound.id, [myAsset.id]);
  store.setStar(kettle.id, true);
  const kettleFolder = store.getLine(kettle.id).folder;

  // 发送前强制把这条线标成"有改动"
  store.updateLineMeta(kettle.id, { title: kettle.title + ' · 同步测试' });

  // 3) 全量发送
  const sendAll = store.syncSend({ all: true });
  const expectLines = store.publicDB().lines.filter((l) => l.folder !== '团队同步').length;
  ok(sendAll.ok && sendAll.sent === expectLines, '全量发送条数 = 本机非团队同步素材包数', { got: sendAll, expectLines });
  ok(sendAll.images >= 1, '用户图随包发出（种子图不打包）', sendAll.images);
  const dirs1 = fs.readdirSync(SYNC, { withFileTypes: true }).filter((e) => e.isDirectory() && /^pv_/.test(e.name));
  ok(dirs1.length === 1, '共享目录出现一个同步包', dirs1.map((d) => d.name));
  const bundleDir = path.join(SYNC, dirs1[0].name);
  const bundleJson = JSON.parse(fs.readFileSync(path.join(bundleDir, 'bundle.json'), 'utf8'));
  ok(bundleJson.format === 'pv-sync' && bundleJson.sender === senderName && Array.isArray(bundleJson.lines), 'bundle.json 结构正确');
  const imgFiles = fs.readdirSync(path.join(bundleDir, 'images'));
  ok(imgFiles.includes(myAsset.id + '.png'), '包内图片按素材 id 命名', imgFiles);
  ok(fs.existsSync(path.join(UD, 'sync-config.json')), 'sync-config.json 已落盘');

  // 4) 增量发送：没有新改动就什么都不发；自己发的包不算“别人有更新”
  const send2 = store.syncSend({});
  ok(send2.ok && send2.sent === 0, '无新改动时增量发送为 0 条', send2);
  ok(store.syncState().hasUpdate === false, '自己发的包不显示为待收更新', store.syncState());

  // 5) 自己发的包扫描时不会回收到自己
  const scanOwn = store.syncScan();
  ok(scanOwn.ok && scanOwn.added === 0 && scanOwn.updated === 0, '自己的包不回收到自己', scanOwn);

  // 6) 伪造一个同事的包：一条更新（更新时间更新）+ 一条新增（带新图片、两轮）
  const colleagueDir = path.join(SYNC, 'pv_老李_20260101-100000_abcd');
  fs.mkdirSync(path.join(colleagueDir, 'images'), { recursive: true });
  const remoteId = 'a_' + crypto.createHash('sha1').update(PNG2).digest('hex').slice(0, 12);
  fs.writeFileSync(path.join(colleagueDir, 'images', remoteId + '.png'), PNG2);
  const cb = JSON.parse(JSON.stringify(bundleJson));
  cb.sender = '老李';
  cb.installId = 'pv_colleague0001';
  // 6a) 更新现有素材包（对方更新）
  const target = cb.lines.find((x) => x.line.id === kettle.id);
  target.line.title = '阿明改过的新标题';
  target.line.folder = '同事自己的分类';
  target.line.updated_at = Date.now() + 100000;
  // 6b) 同事新增一条（两轮，第二轮用到新图片）
  const kline = cb.lines.find((x) => x.line.id !== kettle.id);
  const newLine = JSON.parse(JSON.stringify(kline.line));
  const newRound1 = JSON.parse(JSON.stringify(kline.rounds[0]));
  const newRound2 = JSON.parse(JSON.stringify(kline.rounds[kline.rounds.length - 1]));
  newLine.id = 'l_teamsyncnew1';
  newLine.title = '同事新增的素材';
  newLine.folder = '同事自己的分类';
  newLine.tags = ['测试标签'];
  newLine.vars = { '产品': '测试产品' };
  newLine.created_at = Date.now() - 5000;
  newLine.updated_at = Date.now() + 50000;
  newRound1.id = 'r_teamsyncnew1';
  newRound1.line_id = newLine.id; newRound1.n = 1; newRound1.kind = 'base';
  newRound1.slots = { ref: null, refs: [], product: null, output: remoteId, outputs: [remoteId] };
  newRound1.diff = null;
  newRound2.id = 'r_teamsyncnew2';
  newRound2.line_id = newLine.id; newRound2.n = 2; newRound2.kind = 'edit'; newRound2.parent_id = newRound1.id;
  newRound2.pos = String(newRound2.pos || '') + '，新增细节';
  newRound2.slots = { ref: null, refs: [], product: null, output: remoteId, outputs: [remoteId] };
  newRound2.diff = null;
  cb.lines.push({ line: newLine, rounds: [newRound1, newRound2] });
  fs.writeFileSync(path.join(colleagueDir, 'bundle.json'), JSON.stringify(cb), 'utf8');

  const stPending = store.syncState();
  ok(stPending.hasUpdate === true && stPending.pending === 1 && stPending.updateAt > 0, '同事新包出现后状态显示「数据更新」', stPending);
  const scan1 = store.syncScan();
  ok(scan1.ok && scan1.added === 1 && scan1.updated === 1, '同事包：新增 1 条、更新 1 条', scan1);
  const stAfter = store.syncState();
  ok(stAfter.hasUpdate === false && stAfter.lastSyncAt > 0, '收完后状态转为「已更新」并记时间戳', stAfter);
  ok(scan1.images === 1, '同事包里的新图片收进素材库', scan1.images);

  // 7) 检查更新后的本地记录
  const kAfter = store.getLine(kettle.id);
  ok(kAfter.title === '阿明改过的新标题', '对方更新：标题跟着变', kAfter.title);
  ok(kAfter.folder === kettleFolder, '对方更新：本地文件夹归类不被覆盖', { got: kAfter.folder, want: kettleFolder });
  ok(kAfter.starred === true, '对方更新：本地收藏保持不动');

  // 8) 检查新增记录
  const nLine = store.getLine('l_teamsyncnew1');
  ok(!!nLine && nLine.folder === '团队同步', '新增素材包放进「团队同步」文件夹', nLine && nLine.folder);
  ok(nLine && nLine.title === '同事新增的素材' && nLine.vars && nLine.vars['产品'] === '测试产品', '新增素材包字段完整');
  ok(store.publicDB().folders.includes('团队同步'), '「团队同步」文件夹已登记到侧栏');
  const nRounds = store.lineRounds('l_teamsyncnew1');
  ok(nRounds.length === 2 && nRounds[1].diff && typeof nRounds[1].diff.summary === 'string', '新增轮次 diff 已重算', nRounds.map((r) => r && r.diff && r.diff.summary));
  const remoteAsset = store.getAssetRaw(remoteId);
  ok(!!remoteAsset && fs.existsSync(remoteAsset.file), '同事的新图片已入库到本机 assets');
  const outRef = nRounds.every((r) => r.slots && r.slots.outputs && r.slots.outputs[0] === remoteId);
  ok(outRef, '轮次里的图片引用保持原素材 id');

  // 9) 幂等：再扫一次什么都不变
  const scan2 = store.syncScan();
  ok(scan2.ok && scan2.added === 0 && scan2.updated === 0 && scan2.bundles === 0, '重复扫描不重复导入', scan2);

  // 10) 旧包（更新时间更早）不覆盖本地更新
  const oldDir = path.join(SYNC, 'pv_老李_20260101-090000_old1');
  fs.mkdirSync(oldDir, { recursive: true });
  const ob = JSON.parse(JSON.stringify(cb));
  const oldTarget = ob.lines.find((x) => x.line.id === kettle.id);
  oldTarget.line.title = '旧版本不该覆盖';
  oldTarget.line.updated_at = Date.now() - 999999;
  fs.writeFileSync(path.join(oldDir, 'bundle.json'), JSON.stringify(ob), 'utf8');
  const scan3 = store.syncScan();
  ok(scan3.ok && scan3.updated === 0, '更新时间更早的包不覆盖本地', scan3);
  ok(store.getLine(kettle.id).title === '阿明改过的新标题', '本地更新版标题保持不变');

  // 11) 坏包只跳过、不崩、只报一次
  const badDir = path.join(SYNC, 'pv_坏包_1');
  fs.mkdirSync(badDir, { recursive: true });
  fs.writeFileSync(path.join(badDir, 'bundle.json'), '{ not json', 'utf8');
  const scan4 = store.syncScan();
  ok(scan4.ok && scan4.bad === 1 && scan4.added === 0, '坏包被跳过并计数', scan4);
  const scan5 = store.syncScan();
  ok(scan5.ok && scan5.bad === 0, '坏包只报一次，不反复刷');

  // 12) 未写完的包（没有 bundle.json）暂不处理，写完后再收
  const wipDir = path.join(SYNC, 'pv_待写_1');
  fs.mkdirSync(wipDir, { recursive: true });
  ok(store.syncScan().bundles === 0, '没有 bundle.json 的包先忽略');
  fs.writeFileSync(path.join(wipDir, 'bundle.json'), JSON.stringify({ format: 'pv-sync', version: 1, sender: '小王', installId: 'pv_wang00001', lines: [] }), 'utf8');
  ok(store.syncScan().bundles === 1, '包写完后下次扫描能收到');

  // 13) 我删掉（进回收站）的素材包，不会被旧包重新塞回来
  store.trashLine('l_teamsyncnew1');
  ok(!store.getLine('l_teamsyncnew1'), '新增素材包已进回收站');
  const reDir = path.join(SYNC, 'pv_老李_20260101-100500_re01');
  fs.mkdirSync(reDir, { recursive: true });
  const rb = JSON.parse(JSON.stringify(cb));
  rb.lines = rb.lines.filter((x) => x.line.id === 'l_teamsyncnew1');
  rb.lines[0].line.updated_at = Date.now() + 900000;
  fs.writeFileSync(path.join(reDir, 'bundle.json'), JSON.stringify(rb), 'utf8');
  const scan6 = store.syncScan();
  ok(scan6.ok && scan6.added === 0, '已删进回收站的素材包不会被自动塞回', scan6);
  ok(!store.getLine('l_teamsyncnew1'), '回收站里的记录保持不变');

  // 14) 共享连不上：状态离线、扫描返回错误但不崩；恢复后正常
  process.env.PV_SYNC_DIR = path.join(SYNC, '不存在');
  const offSt = store.syncState();
  ok(offSt.online === false && offSt.hasUpdate === false, '共享连不上时状态为离线、不报错', offSt);
  const scan7 = store.syncScan();
  ok(scan7.ok === false && typeof scan7.error === 'string', '共享连不上时扫描返回错误，不崩溃', scan7);
  process.env.PV_SYNC_DIR = SYNC;
  ok(store.syncState().online === true, '共享恢复后重新在线');

  // 15) 定时上传：每天 12:00 / 19:30 两个时间点；同一点只触发一次；开关关不上传
  const t = (h, m) => new Date(2026, 11, 21, h, m, 0);
  ok(store.syncUploadTick(t(11, 59)).due === false, '11:59 未到上传点');
  const due1 = store.syncUploadTick(t(12, 0));
  ok(due1.due === true, '12:00 触发上传', due1);
  store.syncUploadDone(due1.rank);
  ok(store.syncUploadTick(t(12, 5)).due === false, '同一上传点只触发一次');
  const due2 = store.syncUploadTick(t(19, 30));
  ok(due2.due === true && due2.rank > due1.rank, '19:30 触发第二次上传', due2);
  store.syncUploadDone(due2.rank);
  ok(store.syncUploadTick(t(23, 59)).due === false, '当天两个点都过了不再触发');
  const offRes = store.syncSetUpload(false);
  ok(offRes.ok && offRes.upload === false && store.syncState().upload === false, '同步开关关闭（红）已保存', offRes);
  const skipped = store.syncUploadTick(new Date(2026, 11, 22, 12, 0));
  ok(skipped.due === false && skipped.skipped === 'off', '开关关闭时到点不上传（记过该点）', skipped);
  store.syncSetUpload(true);
  ok(store.syncUploadTick(new Date(2026, 11, 22, 12, 1)).due === false, '关闭期间过的时间点不补发');
  ok(store.syncUploadTick(new Date(2026, 11, 22, 19, 30)).due === true, '重新打开后下一时间点（19:30）正常触发');

  console.log(`RESULT passed=${pass} failed=${fail}`);
  try { rmDir(SYNC); fs.rmSync(SYNC, { recursive: true, force: true }); fs.rmSync(UD, { recursive: true, force: true }); } catch (_) {}
  app.exit(fail ? 1 : 0);
}).catch((e) => {
  console.error('TEST CRASH', e && e.stack || e);
  app.exit(3);
});
