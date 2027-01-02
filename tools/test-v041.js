/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.4.1：快速捕获关闭限制 + 图片池自动加行
   覆盖：
   A. 快速捕获只能点右上角 ✕ / 按 Esc 关闭：底栏没有「取消」；点窗口外空白不关闭、只抖动 + 提示（v0.8.5 起由【弹窗防意外退出】模块统一为 5 秒抖动）；内容不丢；点 ✕ 关闭
   B. 其它弹窗（偏好设置）点遮罩同样不关闭、只抖动 + 提示，点 ✕ 才关闭（v0.8.5 起由【弹窗防意外退出】模块统一）
   C. 图片池每行 8 格：放满第 8 张自动出现第二行 8 格空位；第 9 张仍两行；放满第 16 张自动出现第三行；第 17 张仍三行
   D. 附图池同样规则（第 1 张编辑图 + 参考图），角色文字正确
   E. 超过 8 张能存入 Inbox、编辑暂存回显、转为素材包后轮次槽位完整（17 张成品图 + 1 编辑图 + 16 参考图）且落盘不丢
   F. 全程无控制台报错
   v0.7.2 P2：本测试不再用固定 sleep 等状态。就绪/重载等产品事件或 webContents 事件，
   DOM 状态变化由 MutationObserver 驱动，新增图片等真实异步结果满足即继续。 */
const { app, clipboard, nativeImage, ClipboardItem } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const { waitForMainWindow, waitForLoad, waitFor, waitForBoot, nextPaint } = require('./_e2e-events');

const TEST_UD = tempDir('test-v041-ud');
const SYNC = tempDir('test-v041-sync');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD); rm(SYNC);
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC;
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 240000);

const mainMod = require('../src/main.js');
const OUT = path.join(__dirname, '..', 'preview');
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
fs.mkdirSync(OUT, { recursive: true });
async function shoot(win, name) {
  await nextPaint(win.webContents); // 等真实绘制帧，不再用固定延时等首帧/滚动完成
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, name), img.toPNG());
  console.log('shot', name, JSON.stringify(img.getSize()));
}
// 每次把种子图缩放到不同尺寸再写剪贴板 → 图片内容哈希不同，素材库不会当成重复图
const SEED = path.join(__dirname, '..', 'assets', 'seed', 'kettle-v1.png');
let clipSeq = 0;
async function clipUnique() {
  clipSeq++;
  const img = nativeImage.createFromPath(SEED).resize({ width: 40 + clipSeq * 3, height: 52 + clipSeq * 3 });
  const buf = img.toPNG();
  // ClipboardItem 的 write() 在剪贴板内容真正写入后 resolve，紧接着点击即可读到，无需固定 sleep。
  await clipboard.write([new ClipboardItem({ 'image/png': new Blob([buf], { type: 'image/png' }) })]);
}

app.whenReady().then(async () => {
  const consoleErrors = [];
  try {
    const mw = await waitForMainWindow(mainMod);
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    const wc = mw.webContents;
    mw.webContents.on('console-message', (__ce) => {
      const level = !__ce ? 2 : (__ce.level === 'error' ? 3 : __ce.level === 'warning' ? 2 : __ce.level === 'info' ? 1 : (typeof __ce.level === 'number' ? __ce.level : 0));
      const message = __ce && __ce.message !== undefined ? __ce.message : '';
      if (level >= 2) consoleErrors.push(String(message));
    });
    await waitForLoad(wc);
    mainMod.showMain();
    await waitForBoot(wc); // 首屏已渲染、事件已绑定（boot 末尾发出的真实就绪信号）
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await nextPaint(wc);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    // 事件驱动等待：满足即返回 true；timeoutMs 只是失败兜底，绝不在成功路径上等固定时间。
    const wait = (expr, ms = 6000) => waitFor(wc, expr, ms);
    const clearToast = () => js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; return true; })()`);

    /* ================= A. 快速捕获只能点右上角 ✕ 关闭 ================= */
    await js(`document.getElementById('btnCapture').click()`);
    await wait(`!document.getElementById('captureMask').hidden && document.querySelectorAll('#capOutPool .pool-slot').length === 8`);
    const closeUi = JSON.parse(await js(`JSON.stringify((() => {
      const m = document.getElementById('captureMask');
      const cls = m.querySelectorAll('[data-close="captureMask"]');
      const foot = m.querySelector('.modal-foot');
      return {
        open: !m.hidden,
        closeCount: cls.length,
        onlyX: cls.length === 1 && cls[0].classList.contains('modal-x'),
        footBtns: Array.from(foot.querySelectorAll('button')).map(b => b.textContent.trim()),
        hasCancel: !!foot.querySelector('[data-close]'),
      };
    })())`));
    check('CAP_CLOSE_ONLY_X_CONTROLS', closeUi.open && closeUi.onlyX && !closeUi.hasCancel && closeUi.footBtns.length === 1, closeUi);

    // 点窗口外空白（遮罩）：不关闭、窗口抖动、toast 提示；已输入内容不丢
    await js(`document.getElementById('capPos').value = '抖动时内容不能丢 · 测试文本'`);
    await clearToast();
    await js(`(() => { const m = document.getElementById('captureMask'); m.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); })()`);
    // 抖动的 class 与 toast 文本由同一个同步事件处理加入 → 观察到它们出现即条件满足
    // v0.8.5：点窗口外空白统一由【弹窗防意外退出】模块处理：不关闭 + 卡片抖动 5 秒（pv-guard-shake）+ 提示
    await wait(`(() => { const m = document.getElementById('captureMask'); const cm = m.querySelector('.capture-modal'); return !m.hidden && cm.classList.contains('pv-guard-shake') && /请点右上角 ✕/.test(document.getElementById('toast').textContent); })()`, 3000);
    const shake = JSON.parse(await js(`JSON.stringify((() => {
      const m = document.getElementById('captureMask');
      const cm = m.querySelector('.capture-modal');
      const cs = getComputedStyle(cm);
      return {
        open: !m.hidden,
        shake: cm.classList.contains('pv-guard-shake'),
        anim: cs.animationName,
        toast: document.getElementById('toast').textContent,
        pos: document.getElementById('capPos').value,
      };
    })())`));
    check('CAP_OUTSIDE_CLICK_NO_CLOSE', shake.open === true, shake.open);
    check('CAP_OUTSIDE_CLICK_SHAKES_WITH_WARNING', shake.shake && shake.anim === 'pvGuardShake' && /请点右上角 ✕/.test(shake.toast), { anim: shake.anim, toast: shake.toast });
    check('CAP_CONTENT_KEPT_AFTER_SHAKE', shake.pos === '抖动时内容不能丢 · 测试文本', shake.pos);
    await shoot(mw, 'v0.4.1-01-capture-shake.png');
    // 抖动类由产品定时器在 5 秒后移除；观察 class 消失（MutationObserver），代替固定 sleep 猜动画时长
    await wait(`!document.querySelector('#captureMask .capture-modal').classList.contains('pv-guard-shake')`, 7000);
    const shakeGone = await js(`document.querySelector('#captureMask .capture-modal').classList.contains('pv-guard-shake')`);
    check('CAP_SHAKE_CLASS_CLEARS', shakeGone === false, shakeGone);

    // Esc：v0.8.5 起是明确关闭动作，可直接关闭快速捕获
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
    await wait(`document.getElementById('captureMask').hidden === true`, 3000);
    const capEscClosed = await js(`document.getElementById('captureMask').hidden`);
    check('CAP_ESC_CLOSES', capEscClosed === true, capEscClosed);

    // 重新打开后点右上角 ✕：正常关闭
    await js(`document.getElementById('btnCapture').click()`);
    await wait(`document.getElementById('captureMask').hidden === false`, 3000);
    await js(`document.querySelector('#captureMask .modal-x').click()`);
    await wait(`document.getElementById('captureMask').hidden === true`, 3000);
    const capClosed = await js(`document.getElementById('captureMask').hidden`);
    check('CAP_X_CLOSES', capClosed === true, capClosed);

    // B. 其它弹窗（偏好设置）点遮罩同样不关闭、只抖动 + 提示（v0.8.5【弹窗防意外退出】）；点 ✕ 才关闭
    await js(`document.getElementById('btnSettings').click()`);
    const settingsOpened = await wait(`!document.getElementById('settingsMask').hidden`, 3000);
    await js(`(() => { const m = document.getElementById('settingsMask'); m.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); })()`);
    await wait(`(() => { const m = document.getElementById('settingsMask'); const c = m.querySelector('.settings-hub'); return !m.hidden && c.classList.contains('pv-guard-shake'); })()`, 3000);
    const settingsAfterMask = JSON.parse(await js(`JSON.stringify((() => {
      const m = document.getElementById('settingsMask');
      const c = m.querySelector('.settings-hub');
      return { hidden: m.hidden, shake: c.classList.contains('pv-guard-shake'), toast: document.getElementById('toast').textContent };
    })())`));
    check('OTHER_MODAL_MASK_CLICK_NO_CLOSE_AND_SHAKES',
      settingsOpened && settingsAfterMask.hidden === false && settingsAfterMask.shake === true && /弹窗防意外退出/.test(settingsAfterMask.toast),
      settingsAfterMask);
    await js(`document.querySelector('#settingsMask .modal-x').click()`);
    const settingsClosed = await wait(`document.getElementById('settingsMask').hidden === true`, 3000);
    check('OTHER_MODAL_X_CLOSES', settingsOpened && settingsClosed === true, { opened: settingsOpened, closed: settingsClosed });

    /* ================= C. 图片池：每行 8 格，填满自动加一行 ================= */
    await js(`document.getElementById('btnCapture').click()`);
    await wait(`!document.getElementById('captureMask').hidden && document.querySelectorAll('#capOutPool .pool-slot').length === 8 && document.querySelectorAll('#capPool .pool-slot').length === 8`, 3000);
    const init = JSON.parse(await js(`JSON.stringify((() => {
      const q = (s) => document.querySelectorAll(s).length;
      return {
        outSlots: q('#capOutPool .pool-slot'), refSlots: q('#capPool .pool-slot'),
        outFilled: q('#capOutPool .pool-slot.filled'), refFilled: q('#capPool .pool-slot.filled'),
        outHead: document.querySelector('#capOutFld .cap-pool-head > span').textContent,
        refHead: document.querySelector('#capRefFld .cap-pool-head > span').textContent,
      };
    })())`));
    check('POOL_INITIAL_ONE_ROW_OF_8', init.outSlots === 8 && init.refSlots === 8 && init.outFilled === 0 && init.refFilled === 0, init);
    check('POOL_HEAD_TEXT_SAYS_AUTO_ROW', /每行 8 格.*自动加一行/.test(init.outHead) && /每行 8 格.*自动加一行/.test(init.refHead) && !/最多 8 张/.test(init.outHead + init.refHead), { out: init.outHead, ref: init.refHead });

    const poolState = (sel) => js(`JSON.stringify((() => {
      const slots = Array.from(document.querySelectorAll('${sel} .pool-slot'));
      // 归行读布局盒子事实 offsetTop（相对 offsetParent），不是变换后的 getBoundingClientRect。
      // :hover 的 translateY(-1px) 只影响后者；这里精确相等，不做 2px 容差，避免掩盖真实错行。
      const tops = slots.map(e => e.offsetTop).sort((a, b) => a - b);
      const rowGrp = [];
      tops.forEach((t) => {
        const last = rowGrp[rowGrp.length - 1];
        if (last && last.top === t) last.n++;
        else rowGrp.push({ top: t, n: 1 });
      });
      const rows = rowGrp.map(g => g.n);
      return {
        total: slots.length,
        filled: slots.filter(e => e.classList.contains('filled')).length,
        empty: slots.filter(e => e.classList.contains('empty')).length,
        rows, rowCount: rows.length,
        lastEmptyRole: (() => { const e = slots.filter(x => x.classList.contains('empty')).pop(); return e ? e.textContent.replace(/\\s+/g, ' ').trim() : ''; })(),
        roleTags: Array.from(document.querySelectorAll('${sel} .pool-slot.filled .pool-role-tag')).map(e => e.textContent.trim()),
      };
    })())`);
    // 粘贴入库是真实异步操作：等 filled 数由 N 变成 N+1 的 DOM 事件，而不是先等固定时间再读。
    const addImg = async (kind) => {
      const sel = kind === 'out' ? '#capOutPool' : '#capPool';
      const btn = kind === 'out' ? '#capOutClip' : '#capClip';
      const before = await js(`document.querySelectorAll('${sel} .pool-slot.filled').length`);
      await clipUnique();
      await js(`document.getElementById('${btn.slice(1)}').click()`);
      return wait(`document.querySelectorAll('${sel} .pool-slot.filled').length === ${before + 1}`, 6000);
    };

    // toast 是瞬时提示，团队同步完成后弹出的上传提示可能紧接着覆盖它（真实后台行为，不能改产品去迁就测试）。
    // 在页面内用 MutationObserver 记录出现过的每条 toast 文本，断言针对“确实出现过”的事件，而不是当前一刻恰好还显示着它。
    await js(`(() => {
      window.__pvToastLog = [];
      const t = document.getElementById('toast');
      const keep = () => {
        const s = String(t.textContent || '').trim();
        if (s && window.__pvToastLog[window.__pvToastLog.length - 1] !== s) window.__pvToastLog.push(s);
      };
      keep();
      window.__pvToastObserver = new MutationObserver(keep);
      window.__pvToastObserver.observe(t, { childList: true, subtree: true, characterData: true });
      return true;
    })()`);

    // 成品图池：填满第一行 8 张 → 自动出现第二行 8 格
    let allOk = true;
    for (let i = 0; i < 8; i++) { if (!(await addImg('out'))) { allOk = false; break; } }
    if (allOk) await wait(`document.querySelectorAll('#capOutPool .pool-slot').length === 16 && document.querySelectorAll('#capOutPool .pool-slot.empty').length === 8`, 3000);
    const out8 = JSON.parse(await poolState('#capOutPool'));
    const toastLog = JSON.parse(await js(`JSON.stringify(window.__pvToastLog || [])`));
    const out8Toast = toastLog.find((s) => /自动新增一行 8 格/.test(s)) || toastLog[toastLog.length - 1] || '';
    check('OUT_FILL_8_VIA_CLIPBOARD', allOk && out8.filled === 8, { ok: allOk, filled: out8.filled });
    check('OUT_ROW2_APPEARS_AFTER_8', out8.total === 16 && out8.empty === 8 && out8.rowCount === 2 && out8.rows.every((n) => n === 8), out8);
    check('OUT_ROW2_EMPTY_SLOTS_ARE_OUT', /成品图/.test(out8.lastEmptyRole) && out8.roleTags.every((t) => t === '成品图'), { lastEmptyRole: out8.lastEmptyRole, roles: out8.roleTags.slice(0, 3) });
    check('OUT_TOAST_SAYS_ROW_ADDED', /自动新增一行 8 格/.test(out8Toast), { matched: out8Toast, recent: toastLog.slice(-5) });
    await js(`document.getElementById('capOutFld').scrollIntoView({ block: 'start' })`);
    await shoot(mw, 'v0.4.1-02-pool-out-2rows.png'); // shoot 内等两次 rAF，滚动后的绘制帧就绪再截图

    // 第 9 张：仍是两行
    await addImg('out');
    const out9 = JSON.parse(await poolState('#capOutPool'));
    check('OUT_STAYS_2_ROWS_AT_9', out9.total === 16 && out9.filled === 9 && out9.rowCount === 2, { total: out9.total, filled: out9.filled, rows: out9.rows });

    // 再加到 16 张：自动出现第三行；第 17 张仍三行
    for (let i = 0; i < 7; i++) await addImg('out');
    const out16 = JSON.parse(await poolState('#capOutPool'));
    check('OUT_ROW3_APPEARS_AFTER_16', out16.total === 24 && out16.filled === 16 && out16.empty === 8 && out16.rowCount === 3 && out16.rows.every((n) => n === 8), out16);
    await addImg('out');
    const out17 = JSON.parse(await poolState('#capOutPool'));
    check('OUT_STAYS_3_ROWS_AT_17', out17.total === 24 && out17.filled === 17 && out17.rowCount === 3, { total: out17.total, filled: out17.filled, rows: out17.rows });

    // 附图池：填满 8 张 → 第二行；第 9 张仍两行；填满 16 张 → 第三行；第 17 张仍三行
    let refOk = true;
    for (let i = 0; i < 8; i++) { if (!(await addImg('ref'))) { refOk = false; break; } }
    if (refOk) await wait(`document.querySelectorAll('#capPool .pool-slot').length === 16 && document.querySelectorAll('#capPool .pool-slot.filled').length === 8`, 3000);
    const ref8 = JSON.parse(await poolState('#capPool'));
    check('REF_ROW2_APPEARS_AFTER_8', refOk && ref8.total === 16 && ref8.filled === 8 && ref8.empty === 8 && ref8.rowCount === 2 && ref8.rows.every((n) => n === 8), ref8);
    check('REF_ROLES_EDIT_FIRST_THEN_REFS', ref8.roleTags[0] === '编辑图' && ref8.roleTags.slice(1).every((t) => t === '参考图'), ref8.roleTags);
    check('REF_ROW2_EMPTY_SLOTS_ARE_REF', /参考图/.test(ref8.lastEmptyRole), ref8.lastEmptyRole);
    await addImg('ref');
    const ref9 = JSON.parse(await poolState('#capPool'));
    check('REF_STAYS_2_ROWS_AT_9', ref9.total === 16 && ref9.filled === 9 && ref9.rowCount === 2, { total: ref9.total, filled: ref9.filled, rows: ref9.rows });
    for (let i = 0; i < 7; i++) await addImg('ref');
    const ref16 = JSON.parse(await poolState('#capPool'));
    check('REF_ROW3_APPEARS_AFTER_16', ref16.total === 24 && ref16.filled === 16 && ref16.empty === 8 && ref16.rowCount === 3 && ref16.rows.every((n) => n === 8), ref16);
    await addImg('ref');
    const ref17 = JSON.parse(await poolState('#capPool'));
    check('REF_STAYS_3_ROWS_AT_17', ref17.total === 24 && ref17.filled === 17 && ref17.rowCount === 3, { total: ref17.total, filled: ref17.filled, rows: ref17.rows });
    await js(`document.getElementById('capRefFld').scrollIntoView({ block: 'start' })`);
    await shoot(mw, 'v0.4.1-03-pool-ref-3rows.png');

    /* ================= E. 超过 8 张的保存 / 回显 / 转素材包 / 落盘 ================= */
    await js(`(() => {
      document.getElementById('capTitle').value = 'v0.4.1 图片池扩容测试';
      document.getElementById('capPos').value = '不锈钢电水壶 暖光厨房 商品主图，画面干净通透';
      document.getElementById('capNeg').value = '水印，文字';
    })()`);
    await js(`document.getElementById('capSave').click()`);
    // 保存是异步 IPC：等弹窗隐藏（保存完成后的同步收尾）且收件箱出现该条目的编辑按钮
    await wait(`document.getElementById('captureMask').hidden === true`, 8000);
    await wait(`!!document.querySelector('#inboxList .inbox-item [data-act="edit"]')`, 4000);
    const saved = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const it = (d.inbox || []).find(x => x.title === 'v0.4.1 图片池扩容测试');
      return JSON.stringify({
        found: !!it, done: it && it.done,
        outputs: it && it.outputIds ? it.outputIds.length : -1,
        pool: it && it.assetIds ? it.assetIds.length : -1,
        firstPoolIsEditFirst: !!(it && it.assetIds && it.assetId === it.assetIds[0]),
        inboxVisible: Array.from(document.querySelectorAll('#inboxList .inbox-item')).some(e => e.querySelector('[data-act="edit"]')),
      });
    })()`));
    check('INBOX_SAVES_17_OUT_AND_17_POOL', saved.found && saved.outputs === 17 && saved.pool === 17, saved);

    // 编辑暂存回显：仍是 24 格 / 17 张，两个池都对
    await js(`document.querySelector('#inboxList [data-act="edit"]').click()`);
    await wait(`(() => { const m = document.getElementById('captureMask'); return !m.hidden && document.getElementById('capModalTitle').textContent === '编辑暂存' && document.querySelectorAll('#capOutPool .pool-slot.filled').length === 17 && document.querySelectorAll('#capPool .pool-slot.filled').length === 17; })()`, 4000);
    const reopen = JSON.parse(await js(`JSON.stringify((() => {
      const q = (s) => document.querySelectorAll(s).length;
      return {
        title: document.getElementById('capModalTitle').textContent,
        outSlots: q('#capOutPool .pool-slot'), outFilled: q('#capOutPool .pool-slot.filled'),
        refSlots: q('#capPool .pool-slot'), refFilled: q('#capPool .pool-slot.filled'),
        footBtns: Array.from(document.querySelectorAll('#captureMask .modal-foot button')).map(b => b.textContent.trim()),
      };
    })())`));
    check('INBOX_EDIT_REOPEN_KEEPS_2_POOLS_3_ROWS', reopen.title === '编辑暂存' && reopen.outSlots === 24 && reopen.outFilled === 17 && reopen.refSlots === 24 && reopen.refFilled === 17, reopen);
    await js(`document.querySelector('#captureMask .modal-x').click()`);
    await wait(`document.getElementById('captureMask').hidden === true`, 3000);

    // 转为素材包：槽位完整保留（17 成品图 + 16 参考图 + 1 编辑图）
    await js(`document.querySelector('#inboxList [data-act="promote"]').click()`);
    // 转正是异步 IPC：等素材库卡片渲染并选中这条新主线，再读 DB/磁盘，不再固定 sleep(1100)
    await wait(`(() => { const cur = document.querySelector('#gallery .card.selected .card-title'); return !document.getElementById('gallery').hidden && !!cur && cur.textContent.trim() === 'v0.4.1 图片池扩容测试'; })()`, 12000);
    const promoted = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const line = (d.lines || []).find(l => l.title === 'v0.4.1 图片池扩容测试');
      const r = line ? (d.rounds || []).filter(x => x.line_id === line.id).sort((a, b) => a.n - b.n)[0] : null;
      const it = (d.inbox || []).find(x => x.title === 'v0.4.1 图片池扩容测试');
      const s = (r && r.slots) || {};
      return JSON.stringify({
        hasLine: !!line, hasRound: !!r,
        outputs: (s.outputs || []).length, refs: (s.refs || []).length,
        outputIsFirst: !!(s.outputs && s.output === s.outputs[0]),
        hasProduct: !!s.product,
        inboxGone: !it,
      });
    })()`));
    check('PROMOTE_KEEPS_17_OUTPUTS_AND_16_REFS', promoted.hasLine && promoted.hasRound && promoted.outputs === 17 && promoted.refs === 16 && promoted.outputIsFirst && promoted.hasProduct && promoted.inboxGone, promoted);

    const disk = require('./_disk').readDiskDB(TEST_UD);
    const diskLine = (disk.lines || []).find((l) => l.title === 'v0.4.1 图片池扩容测试');
    const diskRound = diskLine ? (disk.rounds || []).find((r) => r.line_id === diskLine.id) : null;
    const ds = (diskRound && diskRound.slots) || {};
    const diskInbox = (disk.inbox || []).find((x) => x.title === 'v0.4.1 图片池扩容测试');
    check('DISK_KEEPS_ALL_POOL_IMAGES', (ds.outputs || []).length === 17 && (ds.refs || []).length === 16 && !!(diskInbox && diskInbox.done === true && (diskInbox.outputIds || []).length === 17 && (diskInbox.assetIds || []).length === 17), { outputs: (ds.outputs || []).length, refs: (ds.refs || []).length, inboxOut: diskInbox && diskInbox.outputIds.length, inboxDone: diskInbox && diskInbox.done });

    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));
    console.log('SUMMARY', passed + '/' + (passed + failed));
  } catch (e) {
    console.log('ERR', e && e.stack || e);
    failed++;
  }
  app.exit(failed ? 1 : 0);
});
