/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.2.7：删除整条素材包 —— 删按钮 / 输入「删除」确认 / 回收站恢复 / 彻底删除清理库内图片（原处文件不动）/ 清空回收站 */
const { app, clipboard, nativeImage, ClipboardItem } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata-trash');
function cleanDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    try {
      if (e.isDirectory()) { cleanDir(p); fs.rmdirSync(p); } else { fs.unlinkSync(p); }
    } catch (_) { /* 被占用的残留跳过，避免启动前抛错 */ }
  }
}
cleanDir(TEST_UD);
app.setPath('userData', TEST_UD);
process.env.PV_SYNC_DIR = tempPath('test-sync-iso-absent'); // 自检隔离：不让启动 8 秒后的自动收件去扫真实共享目录
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 90000);

const mainMod = require('../src/main.js');
const OUT = path.join(__dirname, '..', 'preview');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function setClip(name) {
  { /* Electron 45：剪贴板写入改为异步 ClipboardItem */ const __buf = fs.readFileSync(path.join(__dirname, '..', 'assets', 'seed', name + '.png')); return clipboard.write([new ClipboardItem({ 'image/png': new Blob([__buf], { type: 'image/png' }) })]); }
}
async function shoot(win, name) {
  // 合成器偶发 UnknownVizError（窗口被遮挡 / 帧还没出）：等一拍重试，最多 6 次，仍失败只记日志不拖垮整条自检
  for (let i = 0; i < 6; i++) {
    try {
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(OUT, name), img.toPNG());
      console.log('shot', name, JSON.stringify(img.getSize()));
      return;
    } catch (e) {
      if (i === 5) { console.log('shot-skip', name, (e && e.message) || e); return; }
      await sleep(320);
    }
  }
}

app.whenReady().then(async () => {
  try {
    await sleep(1800);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mainMod.showMain();
    await sleep(500);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1200);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    async function reload() {
      await new Promise((res) => { mw.webContents.once('did-finish-load', res); mw.webContents.reload(); });
      // 机器繁忙时启动加载会变慢：轮询等卡片渲染出来（最多 12 秒）再返回，避免后面 querySelector 到 null
      for (let i = 0; i < 60; i++) {
        try {
          if (await js(`!!(window.pv && document.querySelector('#gallery .card') && document.getElementById('trashCount'))`)) break;
        } catch (_) { /* 页面还没加载完 */ }
        await sleep(200);
      }
      await sleep(300);
    }
    const diskDB = () => require('./_disk').readDiskDB(TEST_UD);

    // 1) 基线：7 条种子主线、6 张种子图、卡片上有「删」按钮、侧边栏有回收站
    const base = await js(`(async () => {
      const d = await window.pv.getDB();
      return {
        lines: d.lines.length, rounds: d.rounds.length, assets: d.assets.length, trash: d.trash.length,
        navTrash: !!document.querySelector('#nav [data-view="trash"]'),
        delBtns: document.querySelectorAll('#gallery .card .del-btn').length,
        trashCount: document.getElementById('trashCount').textContent
      };
    })()`);
    console.log('BASE', JSON.stringify(base));

    // 2) 造一条带独占图片的独立主线（剪贴板图入库 → Inbox → 转为素材包）
    await setClip('kettle-v1');
    const made = await js(`(async () => {
      const a = await window.pv.assetClip({});
      const d1 = await window.pv.inboxAdd({
        title: '待删除的独立测试包', pos: '复古烤面包机放在台面上，暖光', neg: '水印',
        model: 'jimeng', folder: '未分类', assetIds: [a.assetId], outputIds: [a.assetId]
      });
      const iid = d1.inbox[0].id;
      const r = await window.pv.inboxPromote(iid);
      return { assetId: a.assetId, lineId: r.lineId };
    })()`);
    console.log('MADE', JSON.stringify(made));
    const assetFile = path.join(TEST_UD, 'assets', made.assetId + '.png');
    console.log('MADE_FILES', JSON.stringify({ inLib: fs.existsSync(assetFile), seedOrigin: fs.existsSync(path.join(__dirname, '..', 'assets', 'seed', 'kettle-v1.png')) }));
    await reload();
    console.log('AFTER_MADE', JSON.stringify(await js(`({ cards: document.querySelectorAll('#gallery .card').length, hasCard: !!document.querySelector('#gallery .card[data-id="${made.lineId}"]') })`)));

    // 3) 点卡片「删」→ 确认弹窗打开、按钮默认禁用、焦点在「取消」
    const openInfo = await js(`(async () => {
      document.querySelector('#gallery .card[data-id="${made.lineId}"] .del-btn').click();
      await new Promise(r => setTimeout(r, 400));
      return {
        open: !document.getElementById('delMask').hidden,
        heading: document.getElementById('delHeading').textContent,
        sub: document.getElementById('delSub').textContent,
        target: document.getElementById('delTarget').textContent,
        btnText: document.getElementById('delConfirmBtn').textContent,
        btnDisabled: document.getElementById('delConfirmBtn').disabled,
        active: document.activeElement ? document.activeElement.id : null
      };
    })()`);
    console.log('DEL_DIALOG', JSON.stringify(openInfo));
    await shoot(mw, '19-删除确认弹窗.png');

    // 4) 防误删：只输「删」不亮；输「删除」才亮；Esc 取消不删；取消后数据不变
    const guard = await js(`(async () => {
      const inp = document.getElementById('delConfirmInput'), btn = document.getElementById('delConfirmBtn');
      const setV = (v) => { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); };
      setV('删');  const d1 = btn.disabled;
      setV('删除'); const d2 = btn.disabled;
      setV('删 除'); const d3 = btn.disabled;
      setV('删除');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise(r => setTimeout(r, 250));
      const d = await window.pv.getDB();
      return { onlyOne: d1, exactWord: d2, spaced: d3, maskHiddenAfterEsc: document.getElementById('delMask').hidden, linesStill: d.lines.length, trashStill: d.trash.length };
    })()`);
    console.log('GUARD', JSON.stringify(guard));

    // 5) 再次打开并确认删除 → 整条移入回收站（库内图片暂留）
    const delRes = await js(`(async () => {
      document.querySelector('#gallery .card[data-id="${made.lineId}"] .del-btn').click();
      await new Promise(r => setTimeout(r, 350));
      const inp = document.getElementById('delConfirmInput');
      inp.value = '删除'; inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('delConfirmBtn').click();
      await new Promise(r => setTimeout(r, 900));
      const d = await window.pv.getDB();
      return {
        lines: d.lines.length, rounds: d.rounds.length, assets: d.assets.length,
        trash: d.trash.length, trashTitle: d.trash[0] && d.trash[0].line.title, trashRounds: d.trash[0] && d.trash[0].rounds.length,
        trashStillHasAsset: d.assets.some(a => a.id === '${made.assetId}'),
        trashCount: document.getElementById('trashCount').textContent,
        cards: document.querySelectorAll('#gallery .card').length,
        hasCard: !!document.querySelector('#gallery .card[data-id="${made.lineId}"]'),
        maskHidden: document.getElementById('delMask').hidden,
        toast: document.getElementById('toast').textContent,
        activeLine: (document.querySelector('#gallery .card.selected') || {}).dataset ? document.querySelector('#gallery .card.selected').dataset.id : null
      };
    })()`);
    console.log('DELETED', JSON.stringify(delRes));
    console.log('DELETED_FILES', JSON.stringify({ libFileStillKept: fs.existsSync(assetFile) }));
    const disk1 = diskDB();
    console.log('DISK_AFTER_DEL', JSON.stringify({ lines: disk1.lines.length, trash: disk1.trash.length, trashTitle: disk1.trash[0] && disk1.trash[0].line.title }));

    // 6) 重载确认删除结果已落盘
    await reload();
    console.log('AFTER_RELOAD', JSON.stringify(await js(`(async () => {
      const d = await window.pv.getDB();
      return { cards: document.querySelectorAll('#gallery .card').length, trashCount: document.getElementById('trashCount').textContent, trash: d.trash.length };
    })()`)));

    // 7) 打开回收站视图
    const trashView = await js(`(async () => {
      document.querySelector('#nav [data-view="trash"]').click();
      await new Promise(r => setTimeout(r, 400));
      const item = document.querySelector('#trashList .trash-item');
      return {
        trashVisible: !document.getElementById('trashList').hidden,
        galleryHidden: document.getElementById('gallery').hidden,
        items: document.querySelectorAll('#trashList .trash-item').length,
        title: item ? item.querySelector('b').textContent : null,
        meta: item ? item.querySelector('.trash-meta').textContent : null,
        ops: item ? Array.from(item.querySelectorAll('.trash-ops button')).map(b => b.textContent.trim()) : [],
        hasCoverImg: !!(item && item.querySelector('.trash-cover img')),
        heading: document.getElementById('titleText').textContent,
        count: document.getElementById('countText').textContent,
        sideText: document.querySelector('#detail .inbox-side b') ? document.querySelector('#detail .inbox-side b').textContent : null
      };
    })()`);
    console.log('TRASH_VIEW', JSON.stringify(trashView));
    await shoot(mw, '20-回收站视图.png');

    // 8) 恢复 → 回到列表并选中，轮次/变量/图片都在
    const restored = await js(`(async () => {
      document.querySelector('#trashList [data-act="trash-restore"]').click();
      await new Promise(r => setTimeout(r, 900));
      const d = await window.pv.getDB();
      const l = d.lines.find(x => x.id === '${made.lineId}');
      return {
        lines: d.lines.length, trash: d.trash.length, restoredFound: !!l,
        restoredRounds: l ? d.rounds.filter(r => r.line_id === l.id).length : 0,
        selectedTitle: (document.querySelector('#gallery .card.selected .card-title') || {}).textContent,
        galleryVisible: !document.getElementById('gallery').hidden,
        trashHidden: document.getElementById('trashList').hidden,
        trashCount: document.getElementById('trashCount').textContent,
        hasCover: !!document.querySelector('#gallery .card.selected .cover-img'),
        toast: document.getElementById('toast').textContent
      };
    })()`);
    console.log('RESTORED', JSON.stringify(restored));
    await shoot(mw, '21-恢复后回到列表.png');

    // 9) 再删一次 → 回收站 → 彻底删除（同样要输入「删除」）→ 库内图片副本被清理，原处 seed 文件不动
    const purge = await js(`(async () => {
      document.querySelector('#gallery .card[data-id="${made.lineId}"] .del-btn').click();
      await new Promise(r => setTimeout(r, 350));
      const inp = document.getElementById('delConfirmInput');
      inp.value = '删除'; inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('delConfirmBtn').click();
      await new Promise(r => setTimeout(r, 800));
      document.querySelector('#nav [data-view="trash"]').click();
      await new Promise(r => setTimeout(r, 350));
      document.querySelector('#trashList [data-act="trash-purge"]').click();
      await new Promise(r => setTimeout(r, 350));
      const dialog = {
        heading: document.getElementById('delHeading').textContent,
        btn: document.getElementById('delConfirmBtn').textContent,
        disabled: document.getElementById('delConfirmBtn').disabled
      };
      const inp2 = document.getElementById('delConfirmInput');
      inp2.value = '删除'; inp2.dispatchEvent(new Event('input', { bubbles: true }));
      const enabledAfterType = !document.getElementById('delConfirmBtn').disabled;
      document.getElementById('delConfirmBtn').click();
      await new Promise(r => setTimeout(r, 900));
      const d = await window.pv.getDB();
      return {
        dialog, enabledAfterType,
        trash: d.trash.length, assets: d.assets.length,
        assetGone: !d.assets.some(a => a.id === '${made.assetId}'),
        seedAssetKept: d.assets.some(a => a.id === 'a_kettle_v1'),
        emptyState: !!document.querySelector('#trashList .trash-empty'),
        trashCount: document.getElementById('trashCount').textContent,
        toast: document.getElementById('toast').textContent
      };
    })()`);
    console.log('PURGED', JSON.stringify(purge));
    console.log('PURGED_FILES', JSON.stringify({
      libAssetDeleted: !fs.existsSync(assetFile),
      otherSeedLibFileKept: fs.existsSync(path.join(TEST_UD, 'assets', 'a_kettle_v1.png')),
      originSeedStillThere: fs.existsSync(path.join(__dirname, '..', 'assets', 'seed', 'kettle-v1.png'))
    }));
    await shoot(mw, '22-彻底删除后回收站.png');

    // 10) 删两条 + 清空回收站（也要输入「删除」）
    const empty = await js(`(async () => {
      document.querySelector('#nav [data-view="all"]').click();
      await new Promise(r => setTimeout(r, 300));
      const waitUntil = async (fn, ms) => { for (let i = 0; i < (ms || 6000) / 100; i++) { try { if (await fn()) return true; } catch (_) {} await new Promise(r => setTimeout(r, 100)); } return false; };
      for (let k = 0; k < 2; k++) {
        await waitUntil(() => !!document.querySelector('#gallery .card .del-btn'));
        const beforeLines = (await window.pv.getDB()).lines.length;
        document.querySelector('#gallery .card .del-btn').click();
        await waitUntil(() => !document.getElementById('delMask').hidden);
        const inp = document.getElementById('delConfirmInput');
        inp.value = '删除'; inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('delConfirmBtn').click();
        await waitUntil(async () => (await window.pv.getDB()).lines.length < beforeLines);
        await new Promise(r => setTimeout(r, 250));
      }
      const before = await window.pv.getDB();
      document.querySelector('#nav [data-view="trash"]').click();
      await waitUntil(() => !!document.querySelector('#trashList [data-act="trash-empty"]'));
      document.querySelector('#trashList [data-act="trash-empty"]').click();
      await waitUntil(() => !document.getElementById('delMask').hidden);
      const heading = document.getElementById('delHeading').textContent;
      const disabledAtOpen = document.getElementById('delConfirmBtn').disabled;
      const inp = document.getElementById('delConfirmInput');
      inp.value = '删除'; inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('delConfirmBtn').click();
      await new Promise(r => setTimeout(r, 900));
      const after = await window.pv.getDB();
      return {
        heading, disabledAtOpen,
        trashBefore: before.trash.length, linesBefore: before.lines.length,
        trashAfter: after.trash.length, linesAfter: after.lines.length,
        emptyState: !!document.querySelector('#trashList .trash-empty'),
        trashCount: document.getElementById('trashCount').textContent,
        toast: document.getElementById('toast').textContent
      };
    })()`);
    console.log('EMPTIED', JSON.stringify(empty));

    // 11) 最终磁盘校验
    const diskEnd = diskDB();
    console.log('DISK_FINAL', JSON.stringify({ lines: diskEnd.lines.length, rounds: diskEnd.rounds.length, trash: diskEnd.trash.length, assets: diskEnd.assets.length }));

    console.log('DONE');
    app.exit(0);
  } catch (err) {
    console.log('ERR', err && err.stack || err);
    app.exit(1);
  }
});
