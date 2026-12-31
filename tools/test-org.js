/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.2.22：归属管理（文件夹 新建/重命名/删除/合并 · 标签自动规则/新增/重命名/删除 · 标题）
   覆盖：侧栏「＋ 新建」「规则」入口；新建文件夹（校验空/保留名/超长/重名）；文件夹下拉动态选项 + 末尾「＋ 新建分类…」
        快速捕获下拉里新建分类并自动选中；重命名文件夹（底下素材包同步改、改成已有名字二次确认合并）；
        删除文件夹（素材包移到未分类、不删素材包）；编辑弹窗「归属」区改标题/文件夹/标签（只改归属不生成新轮次）；
        标签校验（8 字上限 / 数量不限 / 去重）；标签重命名 / 删除（作用于所有素材包）；
        标签规则弹窗列出规则 + 词库 + 当前全部标签计数；Inbox 转素材包自动打标签（每类 1 个、最多 3 个）；
        v0.2.23 防误删：删除弹窗默认焦点在取消、按钮默认灰；空文件夹勾选才亮、非空文件夹/删标签手打「删除」才亮、
        手打框回车不触发删除、提示条「撤销」可恢复文件夹 / 标签与素材包归属；无控制台报错 */
const { app } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata-org');
// v0.2.28：自检隔离团队同步共享目录，避免启动后自动收件把真实共享里的同事素材导进测试库
const TEST_SYNC = tempDir('test-sync-org-dir');
process.env.PV_SYNC_DIR = TEST_SYNC;
const OUT = path.join(__dirname, '..', 'preview');
function cleanDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    try { if (e.isDirectory()) { cleanDir(p); fs.rmdirSync(p); } else { fs.unlinkSync(p); } } catch (_) {}
  }
}
cleanDir(TEST_UD);
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 240000);

const mainMod = require('../src/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
fs.mkdirSync(OUT, { recursive: true });
async function shoot(win, name) {
  // 后台窗口用 capturePage 会拿到滞后帧：优先用 CDP 从渲染进程直接截当前画面；
  // 窗口不可见时 CDP 可能迟迟不返回，超时就断开并退回 capturePage，避免截图把整条自检卡死
  try {
    if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3');
    await sleep(80);
    const shotP = win.webContents.debugger.sendCommand('Page.captureScreenshot', { format: 'png', fromSurface: false });
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('cdp-shot-timeout')), 2500));
    const res = await Promise.race([shotP, timeout]);
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(path.join(OUT, name), buf);
    console.log('shot', name, buf.length);
    return;
  } catch (e) {
    try { win.webContents.debugger.detach(); } catch (_) {}
  }
  try {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
    console.log('shot-fallback', name, JSON.stringify(img.getSize()));
  } catch (e) { console.log('shot-failed', name, e && e.message); }
}

app.whenReady().then(async () => {
  try {
    await sleep(1800);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    const consoleErrors = [];
    mw.webContents.on('console-message', (__ce, src, line) => { let level = !__ce ? 2 : (__ce.level === 'error' ? 3 : __ce.level === 'warning' ? 2 : __ce.level === 'info' ? 1 : (typeof __ce.level === 'number' ? __ce.level : 0)); let msg = __ce && __ce.message !== undefined ? __ce.message : ''; /* v0.3.11 兼容 Electron 45 新签名 */
      if (level >= 3) consoleErrors.push({ msg: String(msg).slice(0, 300), src, line });
    });
    mainMod.showMain();
    await sleep(700);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1200);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    const setDlgInput = async (v) => {
      await js(`(() => { const i = document.getElementById('dlgInput'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await sleep(80);
    };
    const dlgInfo = () => js(`(() => ({ hidden: document.getElementById('dlgMask').hidden, title: document.getElementById('dlgTitle').textContent, err: document.getElementById('dlgErr').textContent, ok: document.getElementById('dlgOk').textContent, okDisabled: document.getElementById('dlgOk').disabled, inputHidden: document.getElementById('dlgInputRow').hidden, checkHidden: document.getElementById('dlgCheckRow').hidden, typeHidden: document.getElementById('dlgTypeRow').hidden, checkOn: document.getElementById('dlgCheck').checked, hint: document.getElementById('dlgHint').textContent, focusId: document.activeElement ? document.activeElement.id : '' }))()`);
    const dlgOk = async () => { await js(`document.getElementById('dlgOk').click()`); await sleep(450); };
    const dlgType = async (v) => {
      await js(`(() => { const i = document.getElementById('dlgTypeInput'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await sleep(120);
    };
    const toastInfo = () => js(`(() => { const t = document.getElementById('toast'); const b = document.getElementById('toastAct'); return { shown: t.classList.contains('show'), text: t.textContent, hasAct: !!b, act: b ? b.textContent : '', hasActClass: t.classList.contains('has-act') }; })()`);
    const dbState = () => js(`(async () => { const d = await window.pv.getDB(); return { folders: d.folders, lines: d.lines.map(l => ({ id: l.id, title: l.title, folder: l.folder, tags: l.tags })), rounds: d.rounds.length }; })()`);

    // ================= A. 侧栏入口与初始状态 =================
    const init = await js(`(() => {
      const fnames = Array.from(document.querySelectorAll('#folders .folder-item span')).map(x => x.textContent);
      const frows = document.querySelectorAll('#folders .folder-row').length;
      const ops = Array.from(document.querySelectorAll('#folders .folder-row')).map(r => !!r.querySelector('[data-op="rename-folder"]'));
      return { fnames, frows, ops, addBtn: !!document.getElementById('folderAddBtn'), rulesBtn: !!document.getElementById('tagRulesBtn'), tagChips: document.querySelectorAll('#sideTags .tag-chip').length, tagOps: document.querySelectorAll('#sideTags [data-op="rename-tag"]').length };
    })()`);
    check('SIDEBAR_FOLDERS_LISTED', init.fnames.includes('家电 · 主图') && init.fnames.includes('未分类') && init.fnames.length === 6, init.fnames);
    check('SIDEBAR_OPS_RENAME_DELETE', init.ops.filter(Boolean).length === 5 && init.ops[5] === false, init.ops);
    check('SIDEBAR_ENTRIES', init.addBtn && init.rulesBtn, init);
    check('SIDEBAR_TAGS_WITH_OPS', init.tagChips >= 5 && init.tagOps === init.tagChips, { chips: init.tagChips, ops: init.tagOps });

    // ================= B. 新建文件夹 + 校验 =================
    await js(`document.getElementById('folderAddBtn').click()`); await sleep(350);
    let d = await dlgInfo();
    check('NEW_FOLDER_DIALOG_OPEN', !d.hidden && /新建文件夹/.test(d.title) && d.ok === '新建', d);
    await setDlgInput('未分类'); await dlgOk();
    d = await dlgInfo();
    check('NEW_FOLDER_REJECT_RESERVED', !d.hidden && /保留名/.test(d.err), d.err);
    await setDlgInput('这是一个超过十六个字的文件夹名字啊'); await dlgOk();
    d = await dlgInfo();
    check('NEW_FOLDER_REJECT_TOO_LONG', /最多 16 个字/.test(d.err), d.err);
    await setDlgInput('!!!'); await dlgOk();
    d = await dlgInfo();
    check('NEW_FOLDER_REJECT_SYMBOLS', /至少要有一个文字或数字/.test(d.err), d.err);
    await setDlgInput('家电 · 主图'); await dlgOk();
    d = await dlgInfo();
    check('NEW_FOLDER_REJECT_DUP', /已存在同名文件夹/.test(d.err), d.err);
    await setDlgInput('小家电 · 详情页'); await dlgOk();
    d = await dlgInfo();
    check('NEW_FOLDER_DIALOG_CLOSED', d.hidden, d);
    await sleep(200);
    let db = await dbState();
    check('NEW_FOLDER_SAVED', db.folders.includes('小家电 · 详情页'), db.folders);
    const newFolderUi = await js(`(() => {
      const names = Array.from(document.querySelectorAll('#folders .folder-item')).map(b => ({ f: b.dataset.folder, n: b.querySelector('em').textContent }));
      return names.filter(x => x.f === '小家电 · 详情页');
    })()`);
    check('NEW_FOLDER_IN_SIDEBAR_COUNT0', newFolderUi.length === 1 && newFolderUi[0].n === '0', newFolderUi);

    // ================= C. 编辑弹窗 · 归属区（标题 / 文件夹 / 标签） =================
    await js(`document.querySelector('.card [data-act="open-edit"], .detail .edit-open-btn, [data-act="open-edit"]').click()`); await sleep(600);
    // 打开第一条的编辑弹窗（通过右侧详情「✎ 编辑」按钮）
    let edOpen = await js(`!document.getElementById('editMask').hidden`);
    if (!edOpen) {
      await js(`(() => { const b = document.querySelector('.detail [data-act="open-edit"], #detail [data-act="open-edit"]'); if (b) b.click(); })()`);
      await sleep(600);
      edOpen = await js(`!document.getElementById('editMask').hidden`);
    }
    const metaUi = await js(`(() => {
      const t = document.getElementById('edTitle'), f = document.getElementById('edFolder');
      const opts = Array.from(f.options).map(o => o.value);
      return { edOpen: !document.getElementById('editMask').hidden, title: t.value, folder: f.value, opts, tagsHtml: document.getElementById('edTags').innerHTML, tagInput: !!document.getElementById('edTagInput') };
    })()`);
    check('EDIT_META_BLOCK_SHOWN', metaUi.edOpen && metaUi.title.length > 0 && metaUi.opts.includes('小家电 · 详情页') && metaUi.opts[metaUi.opts.length - 1] === '__new__' && metaUi.opts.includes('未分类'), metaUi);
    const firstId = await js(`(async () => { const d = await window.pv.getDB(); return { id: d.lines[0].id, title: d.lines[0].title, folder: d.lines[0].folder, tags: d.lines[0].tags, rounds: d.rounds.length, lines: d.lines.length }; })()`);

    // 先把示例自带的标签清掉，从空开始测（每次重渲染后重新取按钮）
    for (let i = 0; i < 8; i++) {
      const left = await js(`(() => { const x = document.querySelector('#edTags .ed-tag-x'); if (!x) return 0; x.click(); return 1; })()`);
      if (!left) break;
      await sleep(110);
    }
    // 标签：输入超 8 字被拒
    await js(`(() => { const i = document.getElementById('edTagInput'); i.value = '这是一个超过八个字的标签'; })()`);
    await js(`document.getElementById('edTagAdd').click()`); await sleep(150);
    let tagsNow = await js(`Array.from(document.querySelectorAll('#edTags .ed-tag')).map(x => x.textContent.replace('✕', '').trim())`);
    check('TAG_REJECT_TOO_LONG', tagsNow.length === 0, tagsNow);
    // 添加 3 个标签（含中文），重复被拒
    for (const t of ['测试标签', '暖光', '实拍']) {
      await js(`(() => { const i = document.getElementById('edTagInput'); i.value = ${JSON.stringify(t)}; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
      await sleep(160);
    }
    await js(`(() => { const i = document.getElementById('edTagInput'); i.value = '暖光'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
    await sleep(160);
    tagsNow = await js(`Array.from(document.querySelectorAll('#edTags .ed-tag')).map(x => x.textContent.replace('✕', '').trim())`);
    check('TAG_ADD_AND_DEDUP', tagsNow.length === 3 && tagsNow.join(',') === '# 测试标签,# 暖光,# 实拍', tagsNow);
    // 改标题 + 文件夹选新建的分类 + 移除一个标签
    await js(`(() => {
      const t = document.getElementById('edTitle'); t.value = ${JSON.stringify(firstId.title + '（改）')};
      const f = document.getElementById('edFolder'); f.value = '小家电 · 详情页'; f.dispatchEvent(new Event('change', { bubbles: true }));
      const x = document.querySelector('#edTags .ed-tag-x[data-tag="实拍"]'); if (x) x.click();
    })()`); await sleep(250);
    tagsNow = await js(`Array.from(document.querySelectorAll('#edTags .ed-tag')).map(x => x.textContent.replace('✕', '').trim())`);
    check('TAG_REMOVE_IN_EDITOR', tagsNow.length === 2 && !tagsNow.includes('# 实拍'), tagsNow);
    await shoot(mw, '57-归属编辑-标题文件夹标签.png');
    // 点「仅保存本轮修改」：只改归属不生成新轮次
    await js(`document.getElementById('edSaveEdit').click()`); await sleep(700);
    let afterSave = await js(`(async () => { const d = await window.pv.getDB(); const l = d.lines.find(x => x.id === ${JSON.stringify(firstId.id)}); return { title: l.title, folder: l.folder, tags: l.tags, rounds: d.rounds.length, modalOpen: !document.getElementById('editMask').hidden, sub: document.getElementById('edModalSub').textContent, viewTitle: (document.querySelector('#detail .d-title, #detail h2') || {}).textContent || '' }; })()`);
    check('META_SAVE_NO_NEW_ROUND', afterSave.rounds === firstId.rounds && afterSave.title === firstId.title + '（改）' && afterSave.folder === '小家电 · 详情页' && afterSave.tags.join(',') === '测试标签,暖光', afterSave);
    check('META_SAVE_MODAL_STAYS_OPEN', afterSave.modalOpen && afterSave.sub.includes('小家电 · 详情页'), { sub: afterSave.sub, open: afterSave.modalOpen });
    // v0.3.5 起标签数量不限：目前 2 个标签，再加 7 个（共 9 个）仍可全部加入并保存
    for (const t of ['甲', '乙', '丙', '丁', '戊', '己', '庚']) {
      await js(`(() => { const i = document.getElementById('edTagInput'); i.value = ${JSON.stringify(t)}; document.getElementById('edTagAdd').click(); })()`);
      await sleep(110);
    }
    tagsNow = await js(`Array.from(document.querySelectorAll('#edTags .ed-tag')).map(x => x.textContent.replace('✕', '').trim())`);
    const manyToast = await js(`document.getElementById('toast').textContent`);
    check('TAG_NO_COUNT_LIMIT', tagsNow.length === 9 && !/最多|满/.test(manyToast), { n: tagsNow.length, toast: manyToast });
    await js(`document.getElementById('edSaveEdit').click()`); await sleep(650);
    const manySaved = await js(`(async () => { const d = await window.pv.getDB(); const l = d.lines.find(x => x.id === ${JSON.stringify(firstId.id)}); return { n: l.tags.length, hasGeng: l.tags.includes('庚'), rounds: d.rounds.length }; })()`);
    check('TAG_MANY_SAVED', manySaved.n === 9 && manySaved.hasGeng === true && manySaved.rounds === firstId.rounds, manySaved);
    // 还原到 2 个标签并保存（去掉 甲 乙 丙 丁 戊 己 庚）
    for (const t of ['甲', '乙', '丙', '丁', '戊', '己', '庚']) {
      await js(`(() => { const x = document.querySelector('#edTags .ed-tag-x[data-tag="' + ${JSON.stringify(t)} + '"]'); if (x) x.click(); })()`);
      await sleep(110);
    }
    await js(`document.getElementById('edSaveEdit').click()`); await sleep(650);
    afterSave = await js(`(async () => { const d = await window.pv.getDB(); const l = d.lines.find(x => x.id === ${JSON.stringify(firstId.id)}); return { tags: l.tags }; })()`);
    check('TAG_REMOVE_SAVED', afterSave.tags.join(',') === '测试标签,暖光', afterSave.tags);
    // 关闭编辑弹窗
    await js(`(() => { const b = document.querySelector('#editMask .modal-foot [data-close="editMask"]'); if (b) b.click(); })()`); await sleep(300);

    // ================= D. 标签规则弹窗 =================
    await js(`document.getElementById('tagRulesBtn').click()`); await sleep(500);
    const rules = await js(`(() => { const m = document.getElementById('tagRuleMask'); const b = document.getElementById('tagRuleBody'); return { hidden: m.hidden, text: m.innerText, cats: b.querySelectorAll('.rule-cat').length, tagItems: Array.from(b.querySelectorAll('.rule-tag-item')).map(x => x.textContent) }; })()`);
    check('TAG_RULES_MODAL_OPEN', !rules.hidden && /标签生成规则/.test(rules.text) && /自动标签词库（16 类）/.test(rules.text) && rules.cats === 16 && ['主体','产品','功能','颜色','色调','风格','属性','人群','形容词','分类','用途','品牌','品类','氛围','情感','视觉符号'].every((c) => rules.text.includes(c)), { cats: rules.cats });
    check('TAG_RULES_LISTS_CURRENT_TAGS', rules.tagItems.some(x => x.includes('测试标签')) && rules.tagItems.some(x => x.includes('暖光')), rules.tagItems);
    check('TAG_RULES_WORDS_DETAIL', /暖光/.test(rules.text) && /奶油风/.test(rules.text) && /不锈钢/.test(rules.text) && /金属感/.test(rules.text) && /白底图/.test(rules.text) && /戴森/.test(rules.text) && /水花/.test(rules.text), null);
    await shoot(mw, '58-标签生成规则弹窗.png');
    await js(`(() => { const b = document.querySelector('#tagRuleMask .modal-foot [data-close="tagRuleMask"]'); if (b) b.click(); })()`); await sleep(300);

    // ================= E. 侧栏标签：重命名 / 合并 / 删除 =================
    const hoverTag = async (tag) => { await js(`(() => { const b = document.querySelector('#sideTags [data-op="rename-tag"][data-tag="${tag}"]'); if (b) b.click(); })()`); await sleep(350); };
    await hoverTag('测试标签');
    d = await dlgInfo();
    check('TAG_RENAME_DIALOG', !d.hidden && /重命名标签/.test(d.title) && d.hint === '', d);
    await setDlgInput('暖光'); await dlgOk();
    d = await dlgInfo();
    check('TAG_RENAME_MERGE_WARN', !d.hidden && /确认合并/.test(d.err) && d.ok === '确认合并', { err: d.err, ok: d.ok });
    await dlgOk();
    db = await dbState();
    let lineNow = db.lines.find((l) => l.id === firstId.id);
    check('TAG_RENAME_MERGE_DONE', lineNow.tags.join(',') === '暖光', lineNow.tags);
    // 再加一个独立标签用于删除测试
    await js(`(async () => { const r = await window.pv.lineMeta(${JSON.stringify(firstId.id)}, { tags: ['暖光', '临时标签'] }); return r.ok; })()`);
    await sleep(200);
    await js(`location.reload()`); await sleep(2200); // 重载让侧栏标签刷新
    const tagOps2 = await js(`Array.from(document.querySelectorAll('#sideTags .tag-wrap')).map(w => w.querySelector('.tag-chip').dataset.tag)`);
    check('SIDEBAR_TAGS_AFTER_RELOAD', tagOps2.includes('暖光') && tagOps2.includes('临时标签'), tagOps2);
    await js(`(() => { const b = document.querySelector('#sideTags [data-op="del-tag"][data-tag="临时标签"]'); if (b) b.click(); })()`); await sleep(350);
    d = await dlgInfo();
    check('TAG_DELETE_CONFIRM_DIALOG', !d.hidden && /删除标签/.test(d.title) && /1 条素材包/.test(d.hint) && d.inputHidden === true && d.typeHidden === false && d.checkHidden === true && d.okDisabled === true && d.ok === '删除标签', d);
    check('TAG_DELETE_FOCUS_CANCEL', d.focusId === 'dlgCancel', d.focusId);
    // 防误删：按钮默认点不动；没打对「删除」两个字不亮
    await dlgOk(); await sleep(250);
    db = await dbState(); lineNow = db.lines.find((l) => l.id === firstId.id);
    check('TAG_DELETE_BLOCKED_UNTIL_TYPED', !(await dlgInfo()).hidden && lineNow.tags.includes('临时标签'), lineNow.tags);
    await dlgType('删');
    check('TAG_DELETE_PARTIAL_TYPED_STILL_DISABLED', (await dlgInfo()).okDisabled === true, null);
    await dlgType('删除');
    d = await dlgInfo();
    check('TAG_DELETE_TYPED_ENABLES_OK', d.okDisabled === false, d.okDisabled);
    // 手打框按回车不触发删除
    await js(`(() => { const i = document.getElementById('dlgTypeInput'); i.focus(); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`); await sleep(250);
    d = await dlgInfo(); db = await dbState(); lineNow = db.lines.find((l) => l.id === firstId.id);
    check('TAG_DELETE_ENTER_NOOP', !d.hidden && lineNow.tags.includes('临时标签'), { hidden: d.hidden, tags: lineNow.tags });
    await dlgOk(); await sleep(350);
    db = await dbState();
    lineNow = db.lines.find((l) => l.id === firstId.id);
    check('TAG_DELETED_FROM_LINES', lineNow.tags.join(',') === '暖光', lineNow.tags);
    // 撤销：提示条上有「撤销」按钮，点一下标签加回
    const tAct = await toastInfo();
    check('TAG_DELETE_TOAST_UNDO_BTN', tAct.shown && tAct.hasAct && tAct.act === '撤销' && tAct.hasActClass && /已删除标签/.test(tAct.text), tAct);
    await js(`document.getElementById('toastAct').click()`); await sleep(500);
    db = await dbState();
    lineNow = db.lines.find((l) => l.id === firstId.id);
    check('TAG_UNDO_RESTORES', lineNow.tags.includes('暖光') && lineNow.tags.includes('临时标签'), lineNow.tags);
    // 再删一次（不撤销）把主线恢复到标签已删状态
    await js(`(() => { const b = document.querySelector('#sideTags [data-op="del-tag"][data-tag="临时标签"]'); if (b) b.click(); })()`); await sleep(350);
    await dlgType('删除'); await dlgOk(); await sleep(300);
    db = await dbState();
    lineNow = db.lines.find((l) => l.id === firstId.id);
    check('TAG_DELETED_AGAIN', lineNow.tags.join(',') === '暖光', lineNow.tags);

    // ================= F. 文件夹重命名（带素材包）/ 合并 / 删除 =================
    const fBefore = await js(`(async () => { const d = await window.pv.getDB(); return d.lines.filter(l => l.folder === '家电 · 主图').length; })()`);
    await js(`(() => { const b = document.querySelector('#folders [data-op="rename-folder"][data-folder="家电 · 主图"]'); b.click(); })()`); await sleep(350);
    d = await dlgInfo();
    check('FOLDER_RENAME_DIALOG', !d.hidden && /重命名文件夹「家电 · 主图」/.test(d.title) && d.ok === '重命名', d);
    await setDlgInput('家电 · 主图（新）'); await dlgOk();
    db = await dbState();
    check('FOLDER_RENAME_MOVES_LINES', db.lines.filter((l) => l.folder === '家电 · 主图（新）').length === fBefore && !db.folders.includes('家电 · 主图') && db.folders.includes('家电 · 主图（新）'), { moved: db.lines.filter((l) => l.folder === '家电 · 主图（新）').length, fBefore, folders: db.folders });
    // 重命名合并：把「家电 · 主图（新）」并到已存在的「家电 · 场景图」
    await js(`(() => { const b = document.querySelector('#folders [data-op="rename-folder"][data-folder="家电 · 主图（新）"]'); b.click(); })()`); await sleep(350);
    await setDlgInput('家电 · 场景图'); await dlgOk();
    d = await dlgInfo();
    check('FOLDER_RENAME_MERGE_WARN', !d.hidden && /确认合并/.test(d.err), d.err);
    await dlgOk();
    db = await dbState();
    check('FOLDER_RENAME_MERGE_DONE', !db.folders.includes('家电 · 主图（新）') && db.folders.filter((f) => f === '家电 · 场景图').length === 1 && db.lines.filter((l) => l.folder === '家电 · 场景图').length >= fBefore + 1, { folders: db.folders, scene: db.lines.filter((l) => l.folder === '家电 · 场景图').length });
    // 改名回来后验证删除文件夹：把「小家电 · 详情页」（有 1 条测试素材包）删掉 → 移到未分类
    await js(`(() => { const b = document.querySelector('#folders [data-op="del-folder"][data-folder="小家电 · 详情页"]'); b.click(); })()`); await sleep(350);
    d = await dlgInfo();
    check('FOLDER_DELETE_DIALOG', !d.hidden && /删除文件夹「小家电 · 详情页」/.test(d.title) && /移到「未分类」/.test(d.hint) && d.inputHidden === true && d.typeHidden === false && d.checkHidden === true && d.okDisabled === true && d.ok === '删除并移到未分类', d);
    check('FOLDER_DELETE_FOCUS_CANCEL', d.focusId === 'dlgCancel', d.focusId);
    await shoot(mw, '59-删除文件夹确认.png');
    // 防误删：没打「删除」两个字前按钮灰着，点了也没反应
    await dlgOk(); await sleep(250);
    db = await dbState();
    check('FOLDER_DELETE_BLOCKED_UNTIL_TYPED', !(await dlgInfo()).hidden && db.folders.includes('小家电 · 详情页') && db.lines.find((l) => l.id === firstId.id).folder === '小家电 · 详情页', null);
    await dlgType('删');
    check('FOLDER_DELETE_PARTIAL_TYPED_STILL_DISABLED', (await dlgInfo()).okDisabled === true, null);
    await dlgType('删除');
    d = await dlgInfo();
    check('FOLDER_DELETE_TYPED_ENABLES_OK', d.okDisabled === false, d.okDisabled);
    await shoot(mw, '63-删除文件夹确认-手打删除后按钮亮起.png');
    await dlgOk(); await sleep(350);
    db = await dbState();
    lineNow = db.lines.find((l) => l.id === firstId.id);
    check('FOLDER_DELETE_MOVES_TO_UNCLASSIFIED', !db.folders.includes('小家电 · 详情页') && lineNow.folder === '未分类' && db.lines.length === firstId.lines, { folder: lineNow.folder, lines: db.lines.length, expect: firstId.lines, folders: db.folders });
    // 撤销：提示条上点「撤销」，文件夹回来 + 素材包归位
    const fAct = await toastInfo();
    check('FOLDER_DELETE_TOAST_UNDO_BTN', fAct.shown && fAct.hasAct && fAct.act === '撤销' && fAct.hasActClass && /已删除文件夹/.test(fAct.text), fAct);
    await shoot(mw, '65-删除后提示条-撤销.png');
    await js(`document.getElementById('toastAct').click()`); await sleep(550);
    db = await dbState();
    lineNow = db.lines.find((l) => l.id === firstId.id);
    check('FOLDER_UNDO_RESTORES', db.folders.includes('小家电 · 详情页') && lineNow.folder === '小家电 · 详情页', { folder: lineNow.folder, folders: db.folders });
    // 再删一次（不撤销），恢复主线状态：文件夹已删、素材包在未分类
    await js(`(() => { const b = document.querySelector('#folders [data-op="del-folder"][data-folder="小家电 · 详情页"]'); if (b) b.click(); })()`); await sleep(350);
    await dlgType('删除'); await dlgOk(); await sleep(350);
    db = await dbState();
    lineNow = db.lines.find((l) => l.id === firstId.id);
    check('FOLDER_DELETE_AGAIN_MOVES', !db.folders.includes('小家电 · 详情页') && lineNow.folder === '未分类', lineNow.folder);

    // ================= G. 归位：把第一条恢复原样（标题/文件夹/暖光标签去掉）+ 还原文件夹名 =================
    await js(`(async () => { await window.pv.lineMeta(${JSON.stringify(firstId.id)}, { title: ${JSON.stringify(firstId.title)}, folder: ${JSON.stringify(firstId.folder)}, tags: [] }); return 1; })()`);
    await sleep(150);
    // 还原文件夹名：家电 · 场景图 里有 fBefore 条来自「家电 · 主图」的，单独挑出来改回
    await js(`(async () => { const d = await window.pv.getDB(); const firstId = ${JSON.stringify(firstId.id)}; for (const l of d.lines) { if (l.id === firstId) continue; if (l.folder === '家电 · 场景图' && ${JSON.stringify(firstId.folder)} === '家电 · 主图' && ['不锈钢电水壶 · 暖光厨房','空气炸锅 · 墨绿静物','意式咖啡机 · 晨光吧台'].includes(l.title)) { await window.pv.lineMeta(l.id, { folder: '家电 · 主图' }); } } return 1; })()`);
    await sleep(300);

    // ================= H. 快速捕获「归属文件夹」下拉：新建分类 =================
    await js(`document.getElementById('btnCapture').click()`); await sleep(500);
    const capOpts = await js(`Array.from(document.getElementById('capFolder').options).map(o => o.value)`);
    check('CAP_FOLDER_DYNAMIC_OPTIONS', capOpts.includes('未分类') && capOpts[capOpts.length - 1] === '__new__' && capOpts.includes('详情页 · 卖点'), capOpts);
    await js(`(() => { const s = document.getElementById('capFolder'); s.value = '__new__'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(350);
    d = await dlgInfo();
    check('CAP_NEW_FOLDER_DIALOG', !d.hidden && /新建文件夹/.test(d.title), d);
    await setDlgInput('详情页 · 测试分类'); await dlgOk(); await sleep(300);
    const capPick = await js(`(() => { const s = document.getElementById('capFolder'); return { val: s.value, opts: Array.from(s.options).map(o => o.value) }; })()`);
    check('CAP_NEW_FOLDER_AUTO_SELECTED', capPick.val === '详情页 · 测试分类' && capPick.opts.includes('详情页 · 测试分类'), capPick);
    await shoot(mw, '60-快速捕获-归属文件夹新建分类.png');
    await js(`(() => { const b = document.querySelector('#captureMask [data-close="captureMask"]'); if (b) b.click(); })()`); await sleep(300);

    // ================= I. Inbox 转素材包：自动打标签 =================
    const promoted = await js(`(async () => {
      const r = await window.pv.inboxPromote('ib_seed_1');
      const l = (r.db.lines || []).find(x => x.id === r.lineId);
      return { ok: !!r.lineId, title: l && l.title, tags: l && l.tags, folder: l && l.folder };
    })()`);
    check('AUTO_TAGS_ON_PROMOTE', promoted.ok && promoted.tags.join(',') === '待整理,复古,美食,质感', promoted);
    const promoted2 = await js(`(async () => {
      const r = await window.pv.inboxPromote('ib_seed_2');
      const l = (r.db.lines || []).find(x => x.id === r.lineId);
      return { tags: l && l.tags };
    })()`);
    check('AUTO_TAGS_SEED2', promoted2.tags.join(',') === '待整理,白底图,白色,柔和', promoted2.tags);
    // 规则纯函数抽检
    const unit = await js(`(async () => {
      const d = await window.pv.getDB();
      return { hasTags: d.lines.every(l => Array.isArray(l.tags)), folders: Array.isArray(d.folders) };
    })()`);
    check('DB_SHAPE_OK', unit.hasTags && unit.folders, unit);

    // 重载一次，确认全部落盘、首屏正常、侧栏出现新标签
    await js(`location.reload()`); await sleep(2200);
    const afterReload = await js(`(() => ({ folders: Array.from(document.querySelectorAll('#folders .folder-item')).map(b => b.dataset.folder), tags: Array.from(document.querySelectorAll('#sideTags .tag-chip')).map(b => b.dataset.tag), title: document.getElementById('titleText').textContent }))()`);
    check('RELOAD_SHOWS_NEW_STATE', afterReload.folders.includes('详情页 · 测试分类') && afterReload.tags.includes('待整理') && afterReload.tags.includes('质感') && afterReload.tags.includes('白底图'), afterReload);
    await shoot(mw, '61-主界面-侧栏文件夹操作与标签.png');

    // ================= J. 防误删：空文件夹（勾选确认 + 撤销） =================
    await js(`(() => { const b = document.querySelector('#folders [data-op="del-folder"][data-folder="详情页 · 测试分类"]'); if (b) b.click(); })()`); await sleep(350);
    d = await dlgInfo();
    check('EMPTY_FOLDER_DELETE_DIALOG', !d.hidden && /删除文件夹「详情页 · 测试分类」/.test(d.title) && /空的/.test(d.hint) && d.checkHidden === false && d.typeHidden === true && d.inputHidden === true && d.okDisabled === true && d.ok === '删除空文件夹' && /我已知晓/.test(await js(`document.getElementById('dlgCheckLabel').textContent`)), d);
    check('EMPTY_FOLDER_FOCUS_CANCEL', d.focusId === 'dlgCancel', d.focusId);
    await shoot(mw, '64-删除空文件夹确认-勾选防误删.png');
    await dlgOk(); await sleep(250);
    db = await dbState();
    check('EMPTY_FOLDER_BLOCKED_BEFORE_CHECK', !(await dlgInfo()).hidden && db.folders.includes('详情页 · 测试分类'), null);
    await js(`document.getElementById('dlgCheck').click()`); await sleep(150);
    d = await dlgInfo();
    check('EMPTY_FOLDER_CHECK_ENABLES_OK', d.okDisabled === false && d.checkOn === true, { okDisabled: d.okDisabled, checkOn: d.checkOn });
    await dlgOk(); await sleep(350);
    db = await dbState();
    check('EMPTY_FOLDER_DELETED', !db.folders.includes('详情页 · 测试分类'), db.folders);
    const eAct = await toastInfo();
    check('EMPTY_FOLDER_TOAST_UNDO_BTN', eAct.shown && eAct.hasAct && eAct.act === '撤销', eAct);
    await js(`document.getElementById('toastAct').click()`); await sleep(500);
    db = await dbState();
    check('EMPTY_FOLDER_UNDO_RESTORES', db.folders.includes('详情页 · 测试分类'), db.folders);

    // 编辑弹窗截图（重载后打开第一条）
    await js(`(async () => { const b = document.querySelector('.detail .edit-open-btn'); if (b) b.click(); })()`); await sleep(700);
    const edShotOpen = await js(`(() => { const m = document.getElementById('editMask'); if (!m.hidden) return true; const b = document.querySelector('[data-act="open-edit"]'); if (b) { b.click(); return true; } return false; })()`);
    await sleep(700);
    await shoot(mw, '62-编辑弹窗-归属区.png');

    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors);
    console.log('RESULT passed=' + passed + ' failed=' + failed);
    console.log('DONE');
  } catch (e) {
    console.log('ERR', e && e.stack || e);
  }
  app.exit(0);
});
