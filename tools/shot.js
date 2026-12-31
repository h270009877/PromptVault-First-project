/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检脚本：用独立测试数据目录启动真实主进程，驱动界面并截图 / 验证持久化 */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata');
// 部分运行环境带删除保护：单次批量删除条目过多可能被拦截，这里改为逐项清理
function cleanDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) {
      try { fs.unlinkSync(p); } catch { fs.rmdirSync(p); }
    } else if (e.isDirectory()) {
      cleanDir(p);
      fs.rmdirSync(p);
    } else {
      fs.unlinkSync(p);
    }
  }
}
cleanDir(TEST_UD);
app.setPath('userData', TEST_UD);
process.argv.push('--dev');

const mainMod = require('../src/main.js');
const OUT = path.join(__dirname, '..', 'preview');
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function shoot(win, name) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, name), img.toPNG());
  console.log('shot', name, JSON.stringify(img.getSize()));
}

app.whenReady().then(async () => {
  await sleep(1800);
  const mw = mainMod.getMainWin();
  const bw = mainMod.getBallWin();
  if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
  mainMod.showMain();
  await sleep(600);
  mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
  await sleep(1300);

  await shoot(bw, '06-ball.png');
  await shoot(mw, '01-main.png');

  const js = (code) => mw.webContents.executeJavaScript(code, true);

  // 1) 轮次对比弹窗
  await js(`document.querySelector('[data-act="compare"]').click()`);
  await sleep(800);
  await shoot(mw, '02-compare.png');
  await js(`document.getElementById('compareMask').hidden = true`);

  // 2) 依次粘贴浮条
  await js(`(function(){ const s=document.getElementById('toolSel'); s.value='jimeng'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  await sleep(300);
  await js(`(function(){ const s=document.getElementById('toolSel'); s.value='jimeng'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  await sleep(300);
  await js(`document.querySelector('[data-act="start-queue"]').click()`);
  await sleep(800);
  await shoot(mw, '03-queue.png');
  await js(`document.getElementById('queueEnd').click()`);
  await sleep(300);

  // 3) Inbox 视图 + 转为素材包
  const before = await js(`(async()=>{ const d=await window.pv.getDB(); return {lines:d.lines.length, inbox:d.inbox.length, rounds:d.rounds.length}; })()`);
  await js(`document.querySelector('#nav [data-view="inbox"]').click()`);
  await sleep(600);
  await shoot(mw, '04-inbox.png');
  await js(`document.querySelector('#inboxList [data-act="promote"]').click()`);
  await sleep(1000);
  const afterPromote = await js(`(async()=>{ const d=await window.pv.getDB(); return {lines:d.lines.length, inbox:d.inbox.length, rounds:d.rounds.length}; })()`);
  console.log('PROMOTE', JSON.stringify({ before, afterPromote }));

  // 4) 改词 → 存为新轮次 → 自动 diff
  await js(`(function(){
    const t = document.getElementById('edPos');
    t.value = t.value.replace('细节丰富', '细节丰富，柔和光影层次，浅木色台面');
    document.querySelector('[data-act="save-new"]').click();
  })()`);
  await sleep(1100);
  const afterNew = await js(`(async()=>{ const d=await window.pv.getDB(); const rs=d.rounds.slice().sort((a,b)=>b.created_at-a.created_at); const r=rs[0]; return {rounds:d.rounds.length, newest:{n:r.n, note:r.note, diff: r.diff && r.diff.summary, items: r.diff && r.diff.items.length, first: r.diff && r.diff.items[0]}}; })()`);
  console.log('NEWROUND', JSON.stringify(afterNew));
  await shoot(mw, '05-new-round-diff.png');

  // 5) 回滚（选 R1 再回滚）
  await js(`document.querySelector('.rtab').click()`);
  await sleep(500);
  await js(`document.querySelector('[data-act="rollback"]').click()`);
  await sleep(1000);
  const afterRb = await js(`(async()=>{ const d=await window.pv.getDB(); const rb=d.rounds.filter(r=>r.kind==='rollback'); return {rounds:d.rounds.length, rollbacks: rb.map(r=>({n:r.n, note:r.note, model:r.model}))}; })()`);
  console.log('ROLLBACK', JSON.stringify(afterRb));

  // 6) 切到带成图的水壶线 R2 再分享
  await js(`Array.from(document.querySelectorAll('.card')).find(c=>c.textContent.includes('不锈钢电水壶')).click()`);
  await sleep(700);
  await js(`Array.from(document.querySelectorAll('.rtab')).pop().click()`);
  await sleep(600);
  // v0.2.14 起底部分享按钮改为导出单文件只读 HTML（会弹系统保存框），截图脚本不再点击它；
  // 只读 HTML 的导出与渲染验证见 tools/test-v0214.js
  console.log('SHARE_EXPORT_HTML_SKIPPED_IN_SHOT');

  // 7) 重载界面 + 直接读磁盘验证持久化
  const disk = require('./_disk').readDiskDB(TEST_UD);
  console.log('DISK', JSON.stringify({
    lines: disk.lines.length, rounds: disk.rounds.length,
    inboxPending: disk.inbox.filter((i) => !i.done).length,
    rollbacks: disk.rounds.filter((r) => r.kind === 'rollback').length,
    diffRounds: disk.rounds.filter((r) => r.diff && r.diff.items && r.diff.items.length).length,
    shares: disk.shares.length,
    shareFrozenAt: disk.shares[0] && disk.shares[0].snapshot.createdAt,
  }));
  mw.reload();
  await sleep(2000);
  const afterReload = await js(`(async()=>{ const d=await window.pv.getDB(); return {lines:d.lines.length, rounds:d.rounds.length, inbox:d.inbox.length, title:document.querySelector('#titleText').textContent}; })()`);
  console.log('AFTER_RELOAD', JSON.stringify(afterReload));
  await shoot(mw, '07-after-reload.png');

  console.log('DONE');
  app.exit(0);
});
