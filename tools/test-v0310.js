/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.3.10：定稿入口 / 蓝底白字 + 快速捕获标签模块 + 关键词点击切换 + 剪贴板粘贴 + 文本框缩放把手
   覆盖：
   A. 素材包卡片：右上角「定」标记 ICON、信息行「定稿」按钮；种子已定稿卡片高亮；详情「已是定稿」按钮蓝底白字
   B. 快速捕获：标签栏整体模块位于成品图上方；手动加标签、分析 16 类、点关键词加入 / 再点移除 / 再加回
   C. 正 / 负向提示词行：折叠按钮前有「剪贴板」按钮，折叠仍是最右；点剪贴板把系统剪贴板文字贴进对应框（空剪贴板提示）
   D. 右下角缩放把手：位于框内右下角；单击按文字高度自动贴合；按住上下拖动改变高度
   E. 快速捕获的标签随暂存保存、编辑暂存回显、转素材包后写入主线标签并入标签池
   F. 多选列表：卡片「定稿」按钮可见可点、不切换勾选；点击后最新轮次成为定稿；重复点不重复计数
   G. 编辑轮次弹窗：正负向同样有剪贴板按钮（顺序：送去拆解 → 剪贴板 → 折叠）与缩放把手
   H. 全程无控制台报错 */
const { app, clipboard } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir');
const fs = require('fs');

const TEST_UD = tempDir('test-v0310-ud');
const SYNC = tempDir('test-v0310-sync');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD); rm(SYNC);
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC;
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 180000);

const mainMod = require('../src/main.js');
const OUT = path.join(__dirname, '..', 'preview');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
fs.mkdirSync(OUT, { recursive: true });
async function shoot(win, name) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, name), img.toPNG());
  console.log('shot', name, JSON.stringify(img.getSize()));
}
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
const PROMPT = '主体：便携榨汁机，场景：白色厨房，色调：暖色调与冷色调，风格：洛丽塔风，属性：磁吸式，品牌：戴森，用途：写详情页，非常高级，非常高级';

app.whenReady().then(async () => {
  let consoleErrors = [];
  try {
    await sleep(2200);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mw.webContents.on('console-message', (__ce) => { let level = !__ce ? 2 : (__ce.level === 'error' ? 3 : __ce.level === 'warning' ? 2 : __ce.level === 'info' ? 1 : (typeof __ce.level === 'number' ? __ce.level : 0)); let message = __ce && __ce.message !== undefined ? __ce.message : ''; /* v0.3.11 兼容 Electron 45 新签名 */ if (level >= 2) consoleErrors.push(String(message)); });
    mainMod.showMain();
    await sleep(900);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1100);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    const waitFor = async (expr, ms = 5000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        if (await js(`(() => { try { return !!(${expr}); } catch (e) { return false; } })()`)) return true;
        await sleep(90);
      }
      return false;
    };
    const toastText = () => js(`document.getElementById('toast').textContent`);
    const waitToast = async (re, ms = 1500) => {
      const t0 = Date.now();
      let text = '';
      while (Date.now() - t0 < ms) {
        text = await toastText();
        if (re.test(text)) break;
        await sleep(70);
      }
      return text;
    };
    const clearToast = () => js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; return true; })()`);

    /* ================= A. 初始界面：种子卡片 / 蓝底白字 ================= */
    await waitFor(`document.querySelector('#gallery .card')`);
    await sleep(300);
    const seed = JSON.parse(await js(`JSON.stringify((() => {
      const card = document.querySelector('#gallery .card');
      const ico = card.querySelector('.final-ico');
      const chip = card.querySelector('.cover-top .model-chip');
      const fb = card.querySelector('.final-btn');
      const det = document.querySelector('#detail [data-act="set-final"]');
      const cs = det ? getComputedStyle(det) : null;
      return {
        cards: document.querySelectorAll('#gallery .card').length,
        hasIco: !!ico, icoText: ico ? ico.textContent.trim() : '', icoOn: ico ? ico.classList.contains('on') : false,
        icoDisp: ico ? getComputedStyle(ico).display : '', chipDisp: chip ? getComputedStyle(chip).display : '',
        hasFb: !!fb, fbText: fb ? fb.textContent.trim() : '', fbOn: fb ? fb.classList.contains('on') : false,
        detText: det ? det.textContent.trim() : '', detDisabled: det ? det.disabled : false,
        detFinalCls: det ? det.classList.contains('is-final') : false,
        detBg: cs ? cs.backgroundColor : '', detColor: cs ? cs.color : '',
        detRadius: det ? det.getBoundingClientRect().width : 0,
      };
    })())`));
    check('CARD_FINAL_ICON_AND_BUTTON', seed.cards >= 5 && seed.hasIco && seed.icoText === '定' && seed.icoOn && seed.hasFb && seed.fbOn && seed.fbText === '已最终定稿', seed);
    // v0.6.4：封面左上角模型角标、右上角「定」标记隐藏（DOM 仍在，不占位）
    check('COVER_BADGES_HIDDEN', seed.icoDisp === 'none' && seed.chipDisp === 'none', { icoDisp: seed.icoDisp, chipDisp: seed.chipDisp });
    check('DETAIL_FINAL_BLUE_WHITE', seed.detText.indexOf('已是最终定稿') >= 0 && seed.detDisabled && seed.detFinalCls && seed.detBg === 'rgb(59, 91, 219)' && seed.detColor === 'rgb(255, 255, 255)' && seed.detRadius > 40, seed);

    // 多选模式下：封面右上角操作隐藏，但卡片「定稿」按钮仍然可见
    await js(`document.getElementById('btnMulti').click()`);
    await sleep(300);
    const multiView = JSON.parse(await js(`JSON.stringify((() => {
      const card = document.querySelector('#gallery .card');
      const fb = card.querySelector('.final-btn');
      const r = fb ? fb.getBoundingClientRect() : null;
      return {
        multiOn: document.getElementById('gallery').classList.contains('multi-on'),
        opsDisplay: getComputedStyle(card.querySelector('.cover-ops')).display,
        fbVisible: !!(fb && r && r.width > 20 && r.height >= 16 && getComputedStyle(fb).display !== 'none'),
      };
    })())`));
    check('MULTI_LIST_SHOWS_FINAL_BUTTON', multiView.multiOn && multiView.opsDisplay === 'none' && multiView.fbVisible, multiView);
    await js(`document.getElementById('btnMulti').click()`);
    await sleep(250);

    /* ================= B. 快速捕获：标签模块 / 关键词切换 ================= */
    await js(`document.getElementById('btnCapture').click()`);
    await waitFor(`!document.getElementById('captureMask').hidden`);
    await sleep(350);
    const capLayout = JSON.parse(await js(`JSON.stringify((() => {
      const meta = document.getElementById('capMeta'), out = document.getElementById('capOutFld');
      const mr = meta.getBoundingClientRect(), or = out.getBoundingClientRect();
      const btn = document.getElementById('capTagAnalyze');
      return {
        meta: !!meta, tagsBox: !!document.getElementById('capTags'),
        above: mr.top > 0 && mr.bottom <= or.top + 2,
        order: !!(meta.compareDocumentPosition(out) & Node.DOCUMENT_POSITION_FOLLOWING),
        inputMax: document.getElementById('capTagInput').getAttribute('maxlength'),
        analyzeText: btn ? btn.textContent.trim() : '',
        panelHidden: document.getElementById('capKwPanel').hidden,
      };
    })())`));
    check('CAPTURE_TAG_MODULE_ABOVE_OUTPUT', capLayout.meta && capLayout.tagsBox && capLayout.above && capLayout.order && capLayout.inputMax === '8' && capLayout.analyzeText === '分析' && capLayout.panelHidden === true, capLayout);

    // 手动加标签（去首尾空格）/ 重复提示 / ✕ 移除
    await js(`(() => { const i = document.getElementById('capTagInput'); i.value = '  暖光  '; document.getElementById('capTagAdd').click(); return true; })()`);
    await sleep(120);
    await clearToast();
    await js(`(() => { const i = document.getElementById('capTagInput'); i.value = '暖光'; document.getElementById('capTagAdd').click(); return true; })()`);
    let tt = await waitToast(/已经有/);
    const manual = JSON.parse(await js(`JSON.stringify({
      tags: Array.from(document.querySelectorAll('#capTags .ed-tag')).map(x => x.textContent.replace('✕', '').trim()),
      toast: document.getElementById('toast').textContent,
    })`));
    check('CAPTURE_MANUAL_TAG_ADD', manual.tags.length === 1 && manual.tags[0] === '# 暖光' && /已经有「暖光」这个标签了/.test(tt), manual);

    // 填正向提示词 → 分析 → 面板展开、16 类
    await js(`(() => { const t = document.getElementById('capPos'); t.value = ${JSON.stringify(PROMPT)}; t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await js(`document.getElementById('capTagAnalyze').click()`);
    await sleep(300);
    const kw = JSON.parse(await js(`JSON.stringify({
      panelHidden: document.getElementById('capKwPanel').hidden,
      btnText: document.getElementById('capTagAnalyze').textContent.trim(),
      cells: document.querySelectorAll('#capKwGrid .kw-cell').length,
      chips: Array.from(document.querySelectorAll('#capKwGrid .kw-chip')).map(c => c.dataset.kw),
      badge: document.getElementById('capKwBadge').textContent,
      result: document.getElementById('capKwResult').textContent,
    })`));
    check('CAPTURE_KW_ANALYZE_16', kw.panelHidden === false && kw.btnText === '收起' && kw.cells === 16 && kw.chips.includes('便携榨汁机') && kw.chips.includes('戴森') && /^\d+ 类有 · \d+ 类未提及$/.test(kw.badge) && /已分析（标准）/.test(kw.result), { cells: kw.cells, badge: kw.badge });

    // 点字段加入 → 再点移除 → 再点加回
    await clearToast();
    await js(`document.querySelector('#capKwGrid .kw-chip[data-kw="便携榨汁机"]').click()`);
    await waitToast(/已添加标签/);
    let tg = JSON.parse(await js(`JSON.stringify({
      tags: Array.from(document.querySelectorAll('#capTags .ed-tag')).map(x => x.textContent.replace('✕', '').trim()),
      used: document.querySelector('#capKwGrid .kw-chip[data-kw="便携榨汁机"]').classList.contains('used'),
    })`));
    check('CAPTURE_CHIP_ADDS', tg.tags.includes('# 便携榨汁机') && tg.used === true, tg);

    await clearToast();
    await js(`document.querySelector('#capKwGrid .kw-chip[data-kw="便携榨汁机"]').click()`);
    tt = await waitToast(/已从标签栏移除/);
    tg = JSON.parse(await js(`JSON.stringify({
      tags: Array.from(document.querySelectorAll('#capTags .ed-tag')).map(x => x.textContent.replace('✕', '').trim()),
      used: document.querySelector('#capKwGrid .kw-chip[data-kw="便携榨汁机"]').classList.contains('used'),
      title: document.querySelector('#capKwGrid .kw-chip[data-kw="便携榨汁机"]').title,
    })`));
    check('CAPTURE_CHIP_CLICK_AGAIN_REMOVES', !tg.tags.some((x) => x.indexOf('便携榨汁机') >= 0) && tg.used === false && /已从标签栏移除「便携榨汁机」/.test(tt) && /再点一次移除/.test(tg.title), { tg, tt });

    await clearToast();
    await js(`document.querySelector('#capKwGrid .kw-chip[data-kw="便携榨汁机"]').click()`);
    await waitToast(/已添加标签/);
    await js(`document.querySelector('#capKwGrid .kw-chip[data-kw="戴森"]').click()`);
    await sleep(150);
    const afterReAdd = JSON.parse(await js(`JSON.stringify(Array.from(document.querySelectorAll('#capTags .ed-tag')).map(x => x.textContent.replace('✕', '').trim()))`));
    check('CAPTURE_CHIP_READD_AND_MORE', afterReAdd.length === 3 && afterReAdd.includes('# 便携榨汁机') && afterReAdd.includes('# 戴森') && afterReAdd.includes('# 暖光'), afterReAdd);

    // 标签栏 ✕ 移除（移除后关键词取消深蓝）
    await clearToast();
    await js(`document.querySelector('#capTags .ed-tag-x[data-tag="戴森"]').click()`);
    await sleep(120);
    const afterX = JSON.parse(await js(`JSON.stringify({
      tags: Array.from(document.querySelectorAll('#capTags .ed-tag')).map(x => x.textContent.replace('✕', '').trim()),
      used: document.querySelector('#capKwGrid .kw-chip[data-kw="戴森"]').classList.contains('used'),
    })`));
    check('CAPTURE_TAG_X_REMOVES_AND_UNMARKS', afterX.tags.length === 2 && !afterX.tags.includes('# 戴森') && afterX.used === false, afterX);
    await js(`document.querySelector('#capKwGrid .kw-chip[data-kw="戴森"]').click()`);
    await sleep(120);
    await shoot(mw, 'v0.3.10-capture-tags.png');

    /* ================= C. 剪贴板按钮 ================= */
    const clipBtns = JSON.parse(await js(`JSON.stringify((() => {
      const info = (id) => {
        const fld = document.querySelector('[data-prompt-fld="' + id + '"]');
        const ops = fld.querySelector('.fld-ops');
        const btns = ops ? Array.from(ops.querySelectorAll('button')).map(b => b.textContent.trim()) : [];
        const fb = ops ? ops.querySelector('.fold-btn[data-fold="' + id + '"]') : null;
        const cb = fld.querySelector('[data-clip="' + id + '"]');
        return { btns, foldIsLast: !!(fb && ops && ops.lastElementChild === fb), clipBeforeFold: !!(cb && fb && (cb.compareDocumentPosition(fb) & Node.DOCUMENT_POSITION_FOLLOWING)) };
      };
      return { pos: info('capPos'), neg: info('capNeg') };
    })())`));
    check('CAPTURE_CLIP_BUTTON_BEFORE_FOLD', clipBtns.pos.btns.join('|') === '剪贴板|折叠' && clipBtns.pos.foldIsLast && clipBtns.pos.clipBeforeFold && clipBtns.neg.btns.join('|') === '剪贴板|折叠' && clipBtns.neg.foldIsLast && clipBtns.neg.clipBeforeFold, clipBtns);

    await clearToast();
    clipboard.writeText('第二段正向片段，逆光');
    await js(`document.querySelector('[data-clip="capPos"]').click()`);
    tt = await waitToast(/粘贴进正向提示词/);
    const posAfterClip = await js(`document.getElementById('capPos').value`);
    check('CLIPBOARD_PASTES_INTO_POS', posAfterClip.endsWith('\n第二段正向片段，逆光') && posAfterClip.startsWith('主体：便携榨汁机'), { tail: posAfterClip.slice(-30), tt });

    await clearToast();
    clipboard.writeText('水印，文字，变形');
    await js(`document.querySelector('[data-clip="capNeg"]').click()`);
    await waitToast(/粘贴进负向提示词/);
    const negAfterClip = await js(`document.getElementById('capNeg').value`);
    check('CLIPBOARD_PASTES_INTO_NEG', negAfterClip === '水印，文字，变形', negAfterClip);

    await clearToast();
    clipboard.writeText('');
    await js(`document.querySelector('[data-clip="capPos"]').click()`);
    tt = await waitToast(/没有文字/);
    const posAfterEmpty = await js(`document.getElementById('capPos').value`);
    check('CLIPBOARD_EMPTY_TOAST', /剪贴板里没有文字可粘贴/.test(tt) && posAfterEmpty === posAfterClip, { tt, same: posAfterEmpty === posAfterClip });

    /* ================= D. 缩放把手 ================= */
    const handleGeo = JSON.parse(await js(`JSON.stringify((() => {
      const ta = document.getElementById('capPos');
      const h = document.querySelector('.ta-resize[data-resize="capPos"]');
      if (!h) return { missing: true };
      const tr = ta.getBoundingClientRect(), hr = h.getBoundingClientRect();
      return {
        exists: true, w: Math.round(hr.width), h: Math.round(hr.height),
        insideRightBottom: hr.right <= tr.right + 1 && hr.left >= tr.left && hr.bottom <= tr.bottom + 1 && hr.bottom >= tr.bottom - 34 && hr.right >= tr.right - 34,
        taH: Math.round(tr.height),
      };
    })())`));
    check('RESIZE_HANDLE_AT_BOTTOM_RIGHT', handleGeo.exists && handleGeo.w >= 18 && handleGeo.h >= 18 && handleGeo.insideRightBottom && handleGeo.taH >= 350, handleGeo);

    // 换成短文字 → 单击把手 → 自动按文字高度缩小
    await js(`(() => { const t = document.getElementById('capPos'); t.value = '一只橘猫'; t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(80);
    const fit = await js(`(async () => {
      const ta = document.getElementById('capPos');
      const h = document.querySelector('.ta-resize[data-resize="capPos"]');
      const ev = (el, type, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: 20, clientY: y, pointerId: 11, pointerType: 'mouse', isPrimary: true }));
      const before = Math.round(ta.getBoundingClientRect().height);
      ev(h, 'pointerdown', 100); ev(document, 'pointerup', 100);
      await new Promise(r => setTimeout(r, 120));
      return { before, after: Math.round(ta.getBoundingClientRect().height), inlineH: ta.style.height, minH: ta.style.minHeight };
    })()`);
    check('RESIZE_CLICK_AUTOFITS_TEXT', fit.before >= 350 && fit.after >= 60 && fit.after <= 110 && fit.minH === '64px', fit);

    // 按住向下拖 → 变高；向上拖回 → 变矮
    const drag = await js(`(async () => {
      const ta = document.getElementById('capPos');
      const h = document.querySelector('.ta-resize[data-resize="capPos"]');
      const ev = (el, type, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: 20, clientY: y, pointerId: 12, pointerType: 'mouse', isPrimary: true }));
      const h0 = Math.round(ta.getBoundingClientRect().height);
      ev(h, 'pointerdown', 100); ev(document, 'pointermove', 180); ev(document, 'pointerup', 180);
      await new Promise(r => setTimeout(r, 60));
      const h1 = Math.round(ta.getBoundingClientRect().height);
      ev(h, 'pointerdown', 180); ev(document, 'pointermove', 100); ev(document, 'pointerup', 100);
      await new Promise(r => setTimeout(r, 60));
      const h2 = Math.round(ta.getBoundingClientRect().height);
      // 小抖动（<4px）不算拖动，松手按单击自动贴合处理
      ev(h, 'pointerdown', 100); ev(document, 'pointermove', 102); ev(document, 'pointerup', 102);
      await new Promise(r => setTimeout(r, 80));
      const h3 = Math.round(ta.getBoundingClientRect().height);
      return { h0, h1, h2, h3 };
    })()`);
    check('RESIZE_DRAG_UP_DOWN', Math.abs(drag.h1 - (drag.h0 + 80)) <= 3 && Math.abs(drag.h2 - drag.h0) <= 3 && drag.h3 <= 110, drag);

    // 折叠后把手与文本框一起隐藏，展开仍可见
    const foldH = await js(`(async () => {
      document.querySelector('.fold-btn[data-fold="capPos"]').click();
      await new Promise(r => setTimeout(r, 100));
      const h1 = getComputedStyle(document.querySelector('.ta-resize[data-resize="capPos"]')).display;
      const t1 = getComputedStyle(document.getElementById('capPos')).display;
      document.querySelector('.fold-btn[data-fold="capPos"]').click();
      await new Promise(r => setTimeout(r, 100));
      const h2 = getComputedStyle(document.querySelector('.ta-resize[data-resize="capPos"]')).display;
      return { h1, t1, h2 };
    })()`);
    check('RESIZE_HANDLE_HIDES_WHEN_FOLDED', foldH.h1 === 'none' && foldH.t1 === 'none' && foldH.h2 !== 'none', foldH);

    /* ================= E. 标签随暂存保存 → 编辑回显 → 转素材包 ================= */
    // v0.4.3：标题改为必填，保存前补上标题
    await js(`document.getElementById('capTitle').value = '一只橘猫'`);
    await js(`document.getElementById('capSave').click()`);
    await waitFor(`document.getElementById('inboxList').hidden === false && document.querySelector('#inboxList .inbox-item')`);
    await sleep(300);
    const inboxSaved = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const it = d.inbox[0];
      return JSON.stringify({ id: it.id, tags: it.tags, title: it.title, raw: it.raw, done: it.done, boxCount: document.querySelectorAll('#inboxList .inbox-item').length });
    })()`));
    check('CAPTURE_SAVES_TAGS_TO_INBOX', inboxSaved.boxCount >= 1 && Array.isArray(inboxSaved.tags) && inboxSaved.tags.length === 3 && inboxSaved.tags.includes('暖光') && inboxSaved.tags.includes('便携榨汁机') && inboxSaved.tags.includes('戴森') && inboxSaved.raw === '一只橘猫' && inboxSaved.done === false, inboxSaved);

    // 编辑暂存：标签回显、关键词面板收起
    await clearToast();
    await js(`document.querySelector('#inboxList .inbox-item [data-act="edit"]').click()`);
    await waitFor(`!document.getElementById('captureMask').hidden`);
    await sleep(300);
    const editInbox = JSON.parse(await js(`JSON.stringify({
      title: document.getElementById('capModalTitle').textContent.trim(),
      tags: Array.from(document.querySelectorAll('#capTags .ed-tag')).map(x => x.textContent.replace('✕', '').trim()),
      panelHidden: document.getElementById('capKwPanel').hidden,
      neg: document.getElementById('capNeg').value,
      taH: Math.round(document.getElementById('capPos').getBoundingClientRect().height),
    })`));
    check('CAPTURE_EDIT_SHOWS_TAGS', editInbox.title === '编辑暂存' && editInbox.tags.length === 3 && editInbox.tags.includes('# 暖光') && editInbox.panelHidden === true && editInbox.neg === '水印，文字，变形' && editInbox.taH >= 350, editInbox);
    await js(`document.querySelector('#captureMask .modal-x').click()`);
    await sleep(300);

    // 转为素材包：标签写进主线并入标签池
    await js(`document.querySelector('#inboxList .inbox-item [data-act="promote"]').click()`);
    await waitFor(`document.getElementById('gallery').hidden === false && document.querySelector('#gallery .card.selected')`);
    await sleep(350);
    const promoted = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const l = d.lines[0];
      const rs = d.rounds.filter(r => r.line_id === l.id);
      return JSON.stringify({ id: l.id, tags: l.tags, tagIndex: d.tagIndex, n: rs.length, status: rs[0] && rs[0].status, sel: (document.querySelector('#gallery .card.selected') || {}).dataset.id });
    })()`));
    check('PROMOTE_INBOX_KEEPS_TAGS', promoted.tags.join('|') === '暖光|便携榨汁机|戴森' && ['暖光', '便携榨汁机', '戴森'].every((t) => promoted.tagIndex.includes(t)) && promoted.n === 1 && promoted.status === 'draft' && promoted.sel === promoted.id, promoted);
    const NEW_ID = promoted.id;

    /* ================= F. 新素材包：多选里点定稿 → 最新轮次定稿 ================= */
    const newCard = JSON.parse(await js(`JSON.stringify((() => {
      const c = document.querySelector('#gallery .card[data-id="${NEW_ID}"]');
      if (!c) return { missing: true };
      const ico = c.querySelector('.final-ico'), fb = c.querySelector('.final-btn');
      return { ico: ico ? ico.textContent.trim() : '', icoOn: ico ? ico.classList.contains('on') : false, fb: fb ? fb.textContent.trim() : '', fbOn: fb ? fb.classList.contains('on') : false };
    })())`));
    check('NEW_CARD_DRAFT_STATE', !newCard.missing && newCard.ico === '定' && newCard.icoOn === false && newCard.fb === '最终定稿' && newCard.fbOn === false, newCard);

    await js(`document.getElementById('btnMulti').click()`);
    await sleep(280);
    await clearToast();
    await js(`document.querySelector('#gallery .card[data-id="${NEW_ID}"] .final-btn').click()`);
    const finalToast = await waitToast(/设为最终定稿/);
    await sleep(350);
    const afterFinal = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const l = d.lines.find(x => x.id === ${JSON.stringify(NEW_ID)});
      const rs = d.rounds.filter(r => r.line_id === l.id);
      const c = document.querySelector('#gallery .card[data-id="${NEW_ID}"]');
      const ico = c.querySelector('.final-ico'), fb = c.querySelector('.final-btn');
      const det = document.querySelector('#detail [data-act="set-final"]');
      const cs = det ? getComputedStyle(det) : null;
      return JSON.stringify({
        status: rs[0].status, uses: l.uses || 0,
        multiOn: document.getElementById('gallery').classList.contains('multi-on'),
        picked: document.querySelectorAll('#gallery .card.picked').length,
        icoOn: ico.classList.contains('on'), fbOn: fb.classList.contains('on'), fbText: fb.textContent.trim(),
        detText: det ? det.textContent.trim() : '', detCls: det ? det.classList.contains('is-final') : false,
        detBg: cs ? cs.backgroundColor : '', detColor: cs ? cs.color : '', detDisabled: det ? det.disabled : false,
      });
    })()`));
    check('MULTI_FINAL_BTN_SETS_LATEST_FINAL', afterFinal.status === 'final' && afterFinal.uses === 1 && /设为最终定稿/.test(finalToast), { afterFinal, finalToast });
    check('MULTI_FINAL_DOES_NOT_PICK', afterFinal.multiOn === true && afterFinal.picked === 0, afterFinal);
    check('FINAL_CARD_AND_DETAIL_HIGHLIGHT', afterFinal.icoOn && afterFinal.fbOn && afterFinal.fbText === '已最终定稿' && afterFinal.detText.indexOf('已是最终定稿') >= 0 && afterFinal.detCls && afterFinal.detDisabled && afterFinal.detBg === 'rgb(59, 91, 219)' && afterFinal.detColor === 'rgb(255, 255, 255)', afterFinal);

    await js(`document.getElementById('btnMulti').click()`);
    await sleep(250);
    await shoot(mw, 'v0.3.10-gallery-final.png');
    // 已定稿再点「定」标记：只提示，不重复加 uses / 不写盘
    await clearToast();
    await js(`document.querySelector('#gallery .card[data-id="${NEW_ID}"] .final-ico').click()`);
    const repeatToast = await waitToast(/已是最终定稿/);
    awaitsleep(150);
    const repeatUses = await js(`(async () => { const d = await window.pv.getDB(); const l = d.lines.find(x => x.id === ${JSON.stringify(NEW_ID)}); return l.uses || 0; })()`);
    check('FINAL_ICON_REPEAT_NO_DOUBLE_COUNT', /已是最终定稿/.test(repeatToast) && repeatUses === 1, { repeatToast, repeatUses });

    /* ================= G. 编辑轮次弹窗：剪贴板按钮位置 + 缩放把手 + 粘贴 ================= */
    await js(`document.querySelector('#gallery .card[data-id="${NEW_ID}"] .edit-btn').click()`);
    await waitFor(`!document.getElementById('editMask').hidden`);
    await sleep(350);
    const edUi = JSON.parse(await js(`JSON.stringify((() => {
      const info = (id) => {
        const fld = document.querySelector('[data-prompt-fld="' + id + '"]');
        const ops = fld.querySelector('.fld-ops');
        const btns = ops ? Array.from(ops.querySelectorAll('button')).map(b => b.textContent.trim()) : [];
        const fb = ops ? ops.querySelector('.fold-btn[data-fold="' + id + '"]') : null;
        const cb = fld.querySelector('[data-clip="' + id + '"]');
        const h = fld.querySelector('.ta-resize[data-resize="' + id + '"]');
        return { btns, foldIsLast: !!(fb && ops && ops.lastElementChild === fb), clipBeforeFold: !!(cb && fb && (cb.compareDocumentPosition(fb) & Node.DOCUMENT_POSITION_FOLLOWING)), handle: !!h };
      };
      return { pos: info('edMPos'), neg: info('edMNeg'), open: !document.getElementById('editMask').hidden };
    })())`));
    check('EDIT_PROMPT_BUTTONS_AND_HANDLES', edUi.open && edUi.pos.btns.join('|') === '✂ 送去拆解|剪贴板|折叠' && edUi.pos.foldIsLast && edUi.pos.clipBeforeFold && edUi.pos.handle && edUi.neg.btns.join('|') === '剪贴板|折叠' && edUi.neg.foldIsLast && edUi.neg.clipBeforeFold && edUi.neg.handle, edUi);

    await clearToast();
    clipboard.writeText('追加到编辑框的片段');
    await js(`document.querySelector('[data-clip="edMPos"]').click()`);
    const edClipToast = await waitToast(/粘贴进正向提示词/);
    const edPosVal = await js(`document.getElementById('edMPos').value`);
    clipboard.writeText('负向片段XYZ');
    await js(`document.querySelector('[data-clip="edMNeg"]').click()`);
    await sleep(200);
    const edNegClip = await js(`document.getElementById('edMNeg').value`);
    check('EDIT_CLIPBOARD_PASTES_BOTH', edPosVal.endsWith('\n追加到编辑框的片段') && /粘贴进正向提示词/.test(edClipToast) && edNegClip.endsWith('\n负向片段XYZ'), { tail: edPosVal.slice(-24), edNegClip });

    const edFit = await js(`(async () => {
      const ta = document.getElementById('edMPos');
      const h = document.querySelector('.ta-resize[data-resize="edMPos"]');
      const ev = (el, type, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: 20, clientY: y, pointerId: 21, pointerType: 'mouse', isPrimary: true }));
      const before = Math.round(ta.getBoundingClientRect().height);
      ev(h, 'pointerdown', 100); ev(document, 'pointerup', 100);
      await new Promise(r => setTimeout(r, 120));
      return { before, after: Math.round(ta.getBoundingClientRect().height) };
    })()`);
    check('EDIT_RESIZE_CLICK_AUTOFITS', edFit.before >= 350 && edFit.after < edFit.before && edFit.after >= 60, edFit);

    await js(`document.querySelector('#editMask .modal-x').click()`);
    await sleep(300);

    const cwd = process.cwd();
    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));
    console.log(`RESULT passed=${passed} failed=${failed}`);
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.log('ERROR', e && e.stack ? e.stack : e);
    app.exit(2);
  }
});

function awaitsleep(ms) { return sleep(ms); }
