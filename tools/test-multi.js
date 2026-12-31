/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.3.1：多选（团队同步 / 任意画廊）—— 多选按钮 / 卡片勾选 / 全选·清空 / 批量移入回收站（输入「删除」确认）/ 落盘与回收站包标记 / 恢复 */
const { app } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata-multi');
function rmTree(dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
rmTree(TEST_UD);
process.env.PV_SYNC_DIR = tempPath('test-sync-iso-absent'); // 隔离真实共享目录
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 180000);

const mainMod = require('../src/main.js');
const OUT = path.join(__dirname, '..', 'preview');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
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
fs.mkdirSync(OUT, { recursive: true });

app.whenReady().then(async () => {
  try {
    await sleep(1800);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    const consoleErrors = [];
    mw.webContents.on('console-message', (__ce, line, src) => { let level = !__ce ? 2 : (__ce.level === 'error' ? 3 : __ce.level === 'warning' ? 2 : __ce.level === 'info' ? 1 : (typeof __ce.level === 'number' ? __ce.level : 0)); let msg = __ce && __ce.message !== undefined ? __ce.message : ''; /* v0.3.11 兼容 Electron 45 新签名 */
      if (level >= 3) consoleErrors.push({ msg: String(msg).slice(0, 300), src, line });
    });
    mainMod.showMain();
    await sleep(600);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1200);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    async function reload() {
      await new Promise((res) => { mw.webContents.once('did-finish-load', res); mw.webContents.reload(); });
      await sleep(1100);
    }
    const readIndex = () => require('./_disk').readIndex(TEST_UD);
    const readPackJson = (rel) => JSON.parse(fs.readFileSync(path.join(TEST_UD, rel), 'utf8'));

    // 1) 在「团队同步」文件夹里造 3 条独立素材包（模拟截图场景）
    const made = await js(`(async () => {
      const out = [];
      const seed = [
        ['多选测试 A · 破壁料理机', '破壁料理机放在厨房台面上，暖光，玻璃杯体'],
        ['多选测试 B · 氛围台灯', '氛围台灯摆在书房桌面，暖黄光，木质底座'],
        ['多选测试 C · 意式咖啡机', '意式咖啡机放在吧台，晨光，不锈钢机身'],
      ];
      for (const [title, pos] of seed) {
        const d = await window.pv.inboxAdd({ title, pos, neg: '水印，文字', model: 'jimeng', folder: '团队同步', assetIds: [], outputIds: [] });
        const iid = d.inbox[0].id;
        const r = await window.pv.inboxPromote(iid);
        out.push({ title, id: r.lineId });
      }
      return out;
    })()`);
    console.log('MADE', JSON.stringify(made));
    const ids = made.map((x) => x.id);
    const [A, B, C] = ids;
    check('MADE_THREE_IN_TEAM_SYNC', made.length === 3 && ids.every(Boolean), made);
    await reload();

    // 2) 点侧栏「团队同步」文件夹 → 3 张卡，右上角有「多选」按钮，操作条默认隐藏
    const base = await js(`(async () => {
      const f = document.querySelector('#folders .folder-item[data-folder="团队同步"]');
      if (f) f.click();
      await new Promise(r => setTimeout(r, 400));
      const btn = document.getElementById('btnMulti');
      const bar = document.getElementById('multiBar');
      const r = btn ? btn.getBoundingClientRect() : null;
      const head = document.querySelector('.main-head') ? document.querySelector('.main-head').getBoundingClientRect() : null;
      return {
        folderExists: !!f,
        title: document.getElementById('titleText').textContent,
        count: document.getElementById('countText').textContent,
        cards: document.querySelectorAll('#gallery .card').length,
        cardIds: Array.from(document.querySelectorAll('#gallery .card')).map(c => c.dataset.id),
        btnText: btn && btn.textContent,
        btnVisible: !!(btn && !btn.hidden && r && r.width > 20 && r.height > 15),
        btnInHead: !!(btn && btn.closest('.head-actions') && head && r.right <= head.right + 1 && r.top >= head.top - 2 && r.bottom <= head.bottom + 2),
        btnBeforeBar: !!(btn && bar),
        barHidden: bar ? bar.hidden : true,
        multiOn: document.getElementById('gallery').classList.contains('multi-on'),
        pickBoxes: document.querySelectorAll('#gallery .pick-box').length,
      };
    })()`);
    check('TEAM_SYNC_FOLDER_WITH_MULTI_BTN', base.folderExists && base.cards === 3 && base.btnVisible && base.btnInHead && base.btnText === '多选', base);
    check('MULTI_BAR_HIDDEN_BY_DEFAULT', base.barHidden === true && base.multiOn === false && base.pickBoxes === 0, base);

    // 3) 点「多选」→ 进入多选：操作条出现、每张卡有复选框、卡片上的编/星/删隐藏
    const enter = await js(`(async () => {
      document.getElementById('btnMulti').click();
      await new Promise(r => setTimeout(r, 250));
      const ops = document.querySelector('#gallery .card .cover-ops');
      const bottom = document.querySelector('#gallery .card .cover-bottom');
      const box = document.querySelector('#gallery .card .pick-box');
      return {
        multiOn: document.getElementById('gallery').classList.contains('multi-on'),
        barVisible: !document.getElementById('multiBar').hidden,
        pickBoxes: document.querySelectorAll('#gallery .pick-box').length,
        opsDisplay: ops ? getComputedStyle(ops).display : null,
        bottomDisplay: bottom ? getComputedStyle(bottom).display : null,
        boxVisible: !!(box && box.getBoundingClientRect().width >= 18),
        btnText: document.getElementById('btnMulti').textContent,
        countText: document.getElementById('multiCount').textContent,
        delDisabled: document.getElementById('multiDelBtn').disabled,
      };
    })()`);
    check('ENTER_MULTI_MODE', enter.multiOn && enter.barVisible && enter.pickBoxes === 3 && enter.boxVisible, enter);
    check('MULTI_HIDES_CARD_OPS', enter.opsDisplay === 'none' && enter.bottomDisplay === 'none', enter);
    check('MULTI_EMPTY_STATE', enter.btnText === '完成' && enter.countText === '已选 0 条' && enter.delDisabled === true, enter);

    // 4) 点卡片勾选 / 再点取消；不触发删/编，也不改右侧详情的选中项
    const pick = await js(`(async () => {
      const clickCard = (id) => document.querySelector('#gallery .card[data-id="' + id + '"]').click();
      const beforeSel = (document.querySelector('#gallery .card.selected') || {}).dataset ? document.querySelector('#gallery .card.selected').dataset.id : null;
      clickCard(${JSON.stringify(A)});
      clickCard(${JSON.stringify(B)});
      clickCard(${JSON.stringify(C)});
      clickCard(${JSON.stringify(C)}); // 取消 C
      await new Promise(r => setTimeout(r, 150));
      const afterSel = (document.querySelector('#gallery .card.selected') || {}).dataset ? document.querySelector('#gallery .card.selected').dataset.id : null;
      const picked = Array.from(document.querySelectorAll('#gallery .card.picked')).map(c => c.dataset.id);
      const boxes = Array.from(document.querySelectorAll('#gallery .pick-box.on')).map(b => b.dataset.pick);
      return {
        picked, boxes,
        countText: document.getElementById('multiCount').textContent,
        delText: document.getElementById('multiDelBtn').textContent,
        delDisabled: document.getElementById('multiDelBtn').disabled,
        allText: document.getElementById('multiAll').textContent,
        modalOpen: !document.getElementById('editMask').hidden || !document.getElementById('delMask').hidden,
        selChanged: beforeSel !== afterSel,
      };
    })()`);
    check('PICK_TOGGLE_TWO_OF_THREE', pick.picked.length === 2 && pick.picked.includes(A) && pick.picked.includes(B) && pick.boxes.length === 2, pick);
    check('PICK_UPDATES_BAR', pick.countText === '已选 2 条' && pick.delText === '删除所选（2）' && pick.delDisabled === false, pick);
    check('PICK_NO_SIDE_EFFECT', pick.modalOpen === false && pick.selChanged === false, pick);
    await shoot(mw, 'v0.3.1-multi-select.png');

    // 5) 全选 / 取消全选 / 清空
    const allSel = await js(`(async () => {
      document.getElementById('multiAll').click();
      await new Promise(r => setTimeout(r, 120));
      const s1 = { picked: document.querySelectorAll('#gallery .card.picked').length, count: document.getElementById('multiCount').textContent, allText: document.getElementById('multiAll').textContent };
      document.getElementById('multiAll').click();
      await new Promise(r => setTimeout(r, 120));
      const s2 = { picked: document.querySelectorAll('#gallery .card.picked').length, count: document.getElementById('multiCount').textContent, allText: document.getElementById('multiAll').textContent, delDisabled: document.getElementById('multiDelBtn').disabled };
      document.querySelector('#gallery .card[data-id="${A}"]').click();
      document.getElementById('multiClear').click();
      await new Promise(r => setTimeout(r, 100));
      const s3 = { picked: document.querySelectorAll('#gallery .card.picked').length, count: document.getElementById('multiCount').textContent, delDisabled: document.getElementById('multiDelBtn').disabled };
      return { s1, s2, s3 };
    })()`);
    check('SELECT_ALL', allSel.s1.picked === 3 && allSel.s1.count === '已选 3 条' && allSel.s1.allText === '取消全选', allSel.s1);
    check('UNSELECT_ALL', allSel.s2.picked === 0 && allSel.s2.count === '已选 0 条' && allSel.s2.allText === '全选' && allSel.s2.delDisabled === true, allSel.s2);
    check('CLEAR_SELECTION', allSel.s3.picked === 0 && allSel.s3.count === '已选 0 条' && allSel.s3.delDisabled === true, allSel.s3);

    // 6) Esc 退出多选（不删除）；切换文件夹也退出多选
    const esc = await js(`(async () => {
      document.querySelector('#gallery .card[data-id="${A}"]').click();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise(r => setTimeout(r, 250));
      const s = {
        barHidden: document.getElementById('multiBar').hidden,
        multiOn: document.getElementById('gallery').classList.contains('multi-on'),
        pickBoxes: document.querySelectorAll('#gallery .pick-box').length,
        btnText: document.getElementById('btnMulti').textContent,
      };
      document.getElementById('btnMulti').click();
      await new Promise(r => setTimeout(r, 150));
      document.querySelector('#gallery .card[data-id="${A}"]').click();
      const other = document.querySelector('#folders .folder-item[data-folder="家电 · 主图"]');
      if (other) other.click();
      await new Promise(r => setTimeout(r, 250));
      const afterFolder = {
        barHidden: document.getElementById('multiBar').hidden,
        multiOn: document.getElementById('gallery').classList.contains('multi-on'),
        btnText: document.getElementById('btnMulti').textContent,
      };
      const back = document.querySelector('#folders .folder-item[data-folder="团队同步"]');
      if (back) back.click();
      await new Promise(r => setTimeout(r, 300));
      return { s, afterFolder, backCards: document.querySelectorAll('#gallery .card').length };
    })()`);
    check('ESC_EXITS_MULTI', esc.s.barHidden === true && esc.s.multiOn === false && esc.s.pickBoxes === 0 && esc.s.btnText === '多选', esc.s);
    check('FOLDER_SWITCH_EXITS_MULTI', esc.afterFolder.barHidden === true && esc.afterFolder.multiOn === false && esc.afterFolder.btnText === '多选' && esc.backCards === 3, esc);

    // 7) Inbox / 回收站视图不显示多选按钮，回素材库恢复
    const views = await js(`(async () => {
      document.querySelector('#nav [data-view="inbox"]').click();
      await new Promise(r => setTimeout(r, 250));
      const inInbox = { btnHidden: document.getElementById('btnMulti').hidden, barHidden: document.getElementById('multiBar').hidden };
      document.querySelector('#nav [data-view="trash"]').click();
      await new Promise(r => setTimeout(r, 250));
      const inTrash = { btnHidden: document.getElementById('btnMulti').hidden, barHidden: document.getElementById('multiBar').hidden };
      document.querySelector('#nav [data-view="all"]').click();
      await new Promise(r => setTimeout(r, 250));
      const inAll = { btnHidden: document.getElementById('btnMulti').hidden };
      document.querySelector('#folders .folder-item[data-folder="团队同步"]').click();
      await new Promise(r => setTimeout(r, 300));
      return { inInbox, inTrash, inAll, cards: document.querySelectorAll('#gallery .card').length };
    })()`);
    check('MULTI_BTN_HIDDEN_IN_INBOX_TRASH', views.inInbox.btnHidden && views.inTrash.btnHidden && views.inAll.btnHidden === false && views.cards === 3, views);

    // 8) 选 A、B → 点「删除所选（2）」→ 确认弹窗（同样要输入「删除」）→ 一起移入回收站
    const del = await js(`(async () => {
      document.getElementById('btnMulti').click();
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('#gallery .card[data-id="${A}"]').click();
      document.querySelector('#gallery .card[data-id="${B}"]').click();
      await new Promise(r => setTimeout(r, 120));
      const before = await window.pv.getDB();
      document.getElementById('multiDelBtn').click();
      await new Promise(r => setTimeout(r, 350));
      const dialog = {
        open: !document.getElementById('delMask').hidden,
        heading: document.getElementById('delHeading').textContent,
        target: document.getElementById('delTarget').textContent,
        btnText: document.getElementById('delConfirmBtn').textContent,
        disabledAtOpen: document.getElementById('delConfirmBtn').disabled,
        active: document.activeElement ? document.activeElement.id : null,
      };
      const inp = document.getElementById('delConfirmInput'), btn = document.getElementById('delConfirmBtn');
      const setV = (v) => { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); };
      setV('删'); const d1 = btn.disabled;
      setV('删除'); const d2 = btn.disabled;
      setV('删 除'); const d3 = btn.disabled;
      setV('删除');
      btn.click();
      await new Promise(r => setTimeout(r, 1100));
      const d = await window.pv.getDB();
      return {
        dialog, guard: { onlyOne: d1, exactWord: d2, spaced: d3 },
        before: { lines: before.lines.length, trash: before.trash.length },
        after: { lines: d.lines.length, trash: d.trash.length },
        trashTitles: d.trash.map(t => t.line && t.line.title),
        trashDeletedAt: d.trash.map(t => t.deleted_at),
        trashRounds: d.trash.map(t => (t.rounds || []).length),
        goneFromLines: d.lines.every(l => l.id !== ${JSON.stringify(A)} && l.id !== ${JSON.stringify(B)}),
        cKept: d.lines.some(l => l.id === ${JSON.stringify(C)}),
        maskHidden: document.getElementById('delMask').hidden,
        multiBarHidden: document.getElementById('multiBar').hidden,
        multiOn: document.getElementById('gallery').classList.contains('multi-on'),
        btnText: document.getElementById('btnMulti').textContent,
        cards: document.querySelectorAll('#gallery .card').length,
        countText: document.getElementById('countText').textContent,
        trashCount: document.getElementById('trashCount').textContent,
        toast: document.getElementById('toast').textContent,
      };
    })()`);
    check('BATCH_DIALOG_OPEN', del.dialog.open && del.dialog.heading === '删除所选的 2 条素材包？' && del.dialog.target.includes('已选 2 条素材包') && del.dialog.target.includes('共 2 轮') && del.dialog.btnText === '全部移入回收站' && del.dialog.disabledAtOpen === true, del.dialog);
    check('BATCH_CONFIRM_GUARD', del.guard.onlyOne === true && del.guard.exactWord === false && del.guard.spaced === true, del.guard);
    check('BATCH_DELETED_TWO', del.after.lines === del.before.lines - 2 && del.after.trash === del.before.trash + 2 && del.goneFromLines && del.cKept, del);
    check('BATCH_TRASH_RECORDS', del.trashTitles.length === 2 && del.trashTitles.includes('多选测试 A · 破壁料理机') && del.trashTitles.includes('多选测试 B · 氛围台灯') && del.trashDeletedAt.every((t) => t > 0) && del.trashRounds.every((n) => n === 1), del);
    check('BATCH_UI_RESET', del.maskHidden && del.multiBarHidden && del.multiOn === false && del.btnText === '多选' && del.cards === 1 && del.countText === '1 条' && del.trashCount === '2', del);
    check('BATCH_TOAST', typeof del.toast === 'string' && del.toast.includes('所选的 2 条素材包') && del.toast.includes('2 轮'), del.toast);

    // 9) 磁盘结构 v5：索引瘦身 + 回收站包带 deleted_at / trashId + manifest
    const idx = readIndex();
    const packTrashA = readPackJson(path.join('library', 'trash', A, 'pack.json'));
    const packTrashB = readPackJson(path.join('library', 'trash', B, 'pack.json'));
    const manifest = JSON.parse(fs.readFileSync(path.join(TEST_UD, 'library', 'manifest.json'), 'utf8'));
    check('DISK_INDEX_V5', idx && idx.format === 'pv-index' && idx.version === 5 && idx.lines.every((l) => l.id !== A && l.id !== B) && idx.lines.some((l) => l.id === C), { format: idx && idx.format, version: idx && idx.version, lines: idx && idx.lines.length });
    check('DISK_TRASH_PACK_MARKED', packTrashA.deleted_at > 0 && packTrashA.trashId && packTrashA.title === '多选测试 A · 破壁料理机' && packTrashB.deleted_at > 0 && packTrashB.title === '多选测试 B · 氛围台灯', { a: { deleted_at: packTrashA.deleted_at, trashId: packTrashA.trashId }, b: { deleted_at: packTrashB.deleted_at } });
    check('DISK_PACKS_MOVED', !fs.existsSync(path.join(TEST_UD, 'library', 'packs', A)) && !fs.existsSync(path.join(TEST_UD, 'library', 'packs', B)) && fs.existsSync(path.join(TEST_UD, 'library', 'packs', C, 'pack.json')), {});
    check('DISK_MANIFEST_TRASH', idx.trash.length === 2 && idx.trash.every((t) => t.deleted_at > 0 && t.lineId) && Array.isArray(manifest.trash) && manifest.trash.length === 2 && manifest.packs.every((p) => p.id !== A && p.id !== B), { idxTrash: idx.trash.length, manTrash: manifest.trash.length });

    // 10) 重载后仍是 1 条；回收站可恢复其中一条（包目录搬回 packs，deleted_at 标记清除）
    await reload();
    const afterReload = await js(`(async () => {
      document.querySelector('#folders .folder-item[data-folder="团队同步"]').click();
      await new Promise(r => setTimeout(r, 350));
      const d = await window.pv.getDB();
      return { cards: document.querySelectorAll('#gallery .card').length, lines: d.lines.length, trash: d.trash.length, trashCount: document.getElementById('trashCount').textContent };
    })()`);
    check('RELOAD_PERSISTS_BATCH_DELETE', afterReload.cards === 1 && afterReload.trash === 2 && afterReload.trashCount === '2', afterReload);
    const firstTrashId = await js(`window.pv.getDB().then(d => d.trash[0].line.id)`);
    const restore = await js(`(async () => {
      document.querySelector('#nav [data-view="trash"]').click();
      await new Promise(r => setTimeout(r, 350));
      document.querySelector('#trashList [data-act="trash-restore"]').click();
      await new Promise(r => setTimeout(r, 1000));
      const d = await window.pv.getDB();
      return { lines: d.lines.length, trash: d.trash.length, restored: d.lines.some(l => l.id === ${JSON.stringify(firstTrashId)}), trashCount: document.getElementById('trashCount').textContent, toast: document.getElementById('toast').textContent };
    })()`);
    check('RESTORE_ONE_AFTER_BATCH', restore.restored === true && restore.trash === 1 && restore.trashCount === '1' && restore.toast.includes('已恢复'), restore);
    const restoredPack = fs.existsSync(path.join(TEST_UD, 'library', 'packs', firstTrashId, 'pack.json')) ? readPackJson(path.join('library', 'packs', firstTrashId, 'pack.json')) : null;
    check('DISK_RESTORE_MOVES_PACK_BACK', !!restoredPack && restoredPack.deleted_at === undefined && restoredPack.trashId === undefined && !fs.existsSync(path.join(TEST_UD, 'library', 'trash', firstTrashId)), { restored: firstTrashId, pack: !!restoredPack });

    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors);
    console.log(`RESULT passed=${passed} failed=${failed}`);
    console.log('DONE');
    app.exit(failed ? 1 : 0);
  } catch (err) {
    console.log('ERR', err && err.stack || err);
    app.exit(1);
  }
});
