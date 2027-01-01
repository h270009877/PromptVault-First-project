// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 主界面 · dialogs.js
 * 通用输入/确认对话框、标签规则、文件夹与标签管理辅助。
 * 由原 src/renderer/app.js（单文件 IIFE）按功能拆出的原生 ES Module，无需打包器。
 * 顶层声明均为模块级绑定；跨模块只读引用走 ESM live binding，跨模块重新赋值走本模块导出的 __set_* 函数。
 * 本文件由拆分脚本保留原始语句与注释（仅补充 export / setter / import）。
 */
import { $, DB, PV, ed, esc, lineById, openSplitterTool, setDB, state, toast } from './core.js';
import { renderAll, resetMulti } from './gallery.js';
import { renderTags } from './editor.js';
import { closeModal, openCapture } from './capture.js';

  /* ============================================================
     v0.2.22 归属管理：文件夹（新建 / 重命名 / 删除 / 合并）、标签（自动规则 + 重命名 / 删除）、标题
     规则：文件夹名 1–16 字（建议 2–12）；标签 1–8 字、数量不限；改名 = 批量改同一字段，不碰提示词 / 轮次 / 图片
     ============================================================ */
  export const UNCLASSIFIED = '未分类';
  export function normLabel(v) { return String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  export function normTag(v) { return normLabel(String(v == null ? '' : v).replace(/^[#＃]+/, '')); }
  export const hasWordChar = (t) => /[A-Za-z0-9\u3400-\u9fff\uf900-\ufaff]/.test(t);
  export function folderNameErr(n) {
    if (!n) return '名称不能为空';
    if (Array.from(n).length > 16) return '名称最多 16 个字';
    if (!hasWordChar(n)) return '名称里至少要有一个文字或数字';
    if (n === UNCLASSIFIED) return '「未分类」是系统保留名，不能使用';
    return '';
  }
  export function tagNameErr(n) {
    if (!n) return '标签不能为空';
    if (Array.from(n).length > 8) return '标签最多 8 个字';
    if (!hasWordChar(n)) return '标签里至少要有一个文字或数字';
    return '';
  }
  /** 库里可选的文件夹：登记的在前（含还没放东西的新建分类），老数据里只在素材包上出现的补在后面；不含未分类 */
  export function folderList() {
    const out = [];
    ((DB && DB.folders) || []).forEach((f) => { const n = normLabel(f); if (n && n !== UNCLASSIFIED && !out.includes(n)) out.push(n); });
    (DB.lines || []).forEach((l) => { const n = normLabel(l && l.folder); if (n && n !== UNCLASSIFIED && !out.includes(n)) out.push(n); });
    return out;
  }
  export function folderOptionsHTML(selected) {
    const list = folderList();
    const sel = selected || UNCLASSIFIED;
    if (sel !== UNCLASSIFIED && !list.includes(sel)) list.push(sel);
    let html = list.map((f) => `<option value="${esc(f)}"${f === sel ? ' selected' : ''}>${esc(f)}</option>`).join('');
    html += `<option value="${UNCLASSIFIED}"${sel === UNCLASSIFIED ? ' selected' : ''}>${UNCLASSIFIED}</option>`;
    html += '<option value="__new__">＋ 新建分类…</option>';
    return html;
  }
  export function fillFolderSelect(sel, selected) {
    if (!sel) return;
    const want = selected || UNCLASSIFIED;
    sel.innerHTML = folderOptionsHTML(want);
    sel.value = want;
    if (sel.value !== want) sel.value = UNCLASSIFIED;
  }
  /** 当前库里所有标签 + 各自条数（多的在前） */
  export function allTagsWithCount() {
    const map = new Map();
    (DB.lines || []).forEach((l) => (l.tags || []).forEach((t) => { map.set(t, (map.get(t) || 0) + 1); }));
    const names = [];
    const seen = new Set();
    (Array.isArray(DB.tagIndex) ? DB.tagIndex : []).forEach((t) => { if (t && !seen.has(t)) { seen.add(t); names.push(t); } });
    (DB.lines || []).forEach((l) => (l.tags || []).forEach((t) => { if (t && !seen.has(t)) { seen.add(t); names.push(t); } }));
    return names.map((tag) => ({ tag, n: map.get(tag) || 0 })).sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag, 'zh'));
  }

  /* ---------- 通用小弹窗（输入名称 / 确认） ---------- */
  export let dlgCfg = null;
  export let dlgArmed = false;
  /* v0.4.10 输入框候选下拉：点输入框列出全部可选项（如已有文件夹 + 未分类 + 新建分类…） */
  export let dlgSuggest = null; // { items: string[], newLabel: string }
  export let dlgSugOpen = false;
  export let dlgSugIdx = -1;
  export let dlgSugRows = []; // [{ val, isNew, el }]
  export function dlgSugClose() {
    const box = $('#dlgSuggest');
    if (box) {
      box.hidden = true;
      box.innerHTML = '';
      box.style.left = ''; box.style.top = ''; box.style.width = ''; box.style.maxHeight = '';
    }
    dlgSugOpen = false;
    dlgSugIdx = -1;
    dlgSugRows = [];
  }
  export function dlgSugRowsHtml(q) {
    const kw = String(q || '').trim().toLowerCase();
    const items = dlgSuggest.items.filter((v) => !kw || v.toLowerCase().includes(kw));
    return items;
  }
  export function dlgSugRender(q) {
    const box = $('#dlgSuggest');
    const inp = $('#dlgInput');
    if (!box || !inp || !dlgSuggest) return;
    const list = dlgSugRowsHtml(q);
    box.innerHTML = '';
    dlgSugRows = [];
    const cur = normLabel(inp.value);
    const addRow = (text, isNew) => {
      const row = document.createElement('div');
      row.className = 'dlg-sug-item' + (isNew ? ' is-new' : '') + (!isNew && text === cur ? ' is-cur' : '');
      row.textContent = text;
      row.setAttribute('role', 'option');
      if (isNew) row.dataset.new = '1'; else row.dataset.val = text;
      row.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); dlgSugPick(isNew ? null : text); });
      box.appendChild(row);
      dlgSugRows.push({ val: text, isNew: !!isNew, el: row });
    };
    list.forEach((v) => addRow(v, false));
    if (dlgSuggest.newLabel) addRow(dlgSuggest.newLabel, true);
    if (!dlgSugRows.length) { dlgSugClose(); return; }
    // 先显示再量高度，按输入框位置自动决定弹在下方还是上方，绝不超出窗口
    box.hidden = false;
    const r = inp.getBoundingClientRect();
    const gap = 6, pad = 8, cap = 300;
    const below = window.innerHeight - r.bottom - gap - pad;
    const above = r.top - gap - pad;
    box.style.width = Math.max(160, Math.round(r.width)) + 'px';
    box.style.left = Math.round(r.left) + 'px';
    const baseH = box.scrollHeight;
    if (below >= Math.min(baseH, cap) || below >= above) {
      box.style.top = Math.round(r.bottom + gap) + 'px';
      box.style.maxHeight = Math.max(90, Math.min(cap, below)) + 'px';
    } else {
      const h = Math.max(90, Math.min(cap, above, baseH));
      box.style.maxHeight = Math.round(Math.min(above, cap)) + 'px';
      box.style.top = Math.round(Math.max(pad, r.top - gap - h)) + 'px';
    }
    dlgSugOpen = true;
    dlgSugIdx = -1; // 只有按 ↑↓ 才进入键盘选中态，回车默认仍是提交
    const curEl = box.querySelector('.is-cur');
    if (curEl && curEl.scrollIntoView) curEl.scrollIntoView({ block: 'nearest' });
  }
  export function dlgSugMove(step) {
    const rows = dlgSugRows;
    if (!rows.length) return;
    let i = dlgSugIdx;
    if (i < 0 || i >= rows.length) i = step > 0 ? -1 : rows.length;
    i = (i + step + rows.length) % rows.length;
    dlgSugIdx = i;
    rows.forEach((r, k) => r.el.classList.toggle('is-active', k === i));
    const el = rows[i].el;
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }
  export function dlgSugPick(val) {
    const inp = $('#dlgInput');
    const row = dlgSugRows.find((x) => (val === null ? x.isNew : (!x.isNew && x.val === val)));
    dlgSugClose();
    if (!row || !inp) return;
    if (row.isNew) {
      // 「+ 新建分类…」：收起列表，把已打的新名字留着；输入框为空或正好是已有文件夹时清空，直接打新名字
      const cur = normLabel(inp.value);
      if (!cur || (dlgSuggest && dlgSuggest.items.includes(cur))) inp.value = '';
      $('#dlgErr').textContent = '';
      dlgResetArm();
      try { inp.focus(); } catch (_) {}
      return;
    }
    inp.value = row.val;
    inp.dispatchEvent(new Event('input', { bubbles: true })); // 走一遍正常的输入联动（清掉“确认合并”待二次确认状态）
    try { inp.focus(); } catch (_) {}
  }
  export function openDialog(cfg) {
    dlgCfg = Object.assign({ mode: 'input', title: '', sub: '', hint: '', inputLabel: '名称', value: '', placeholder: '', max: 16, okText: '确定', mergeOkText: '确认合并', guard: '', checkLabel: '', onOk: null, check: null, suggest: null, suggestNew: '' }, cfg || {});
    dlgArmed = false;
    dlgSugClose();
    dlgSuggest = (Array.isArray(dlgCfg.suggest) && dlgCfg.suggest.length) ? { items: dlgCfg.suggest.map((v) => normLabel(v)).filter(Boolean), newLabel: dlgCfg.suggestNew || '' } : null;
    const isConfirm = dlgCfg.mode === 'confirm';
    const guard = isConfirm ? (dlgCfg.guard || '') : '';
    $('#dlgTitle').textContent = dlgCfg.title;
    $('#dlgSub').textContent = dlgCfg.sub || '';
    $('#dlgHint').textContent = dlgCfg.hint || '';
    $('#dlgHint').hidden = !dlgCfg.hint;
    $('#dlgInputRow').hidden = dlgCfg.mode !== 'input';
    $('#dlgCheckRow').hidden = guard !== 'check';
    $('#dlgTypeRow').hidden = guard !== 'type';
    if (guard === 'check') { $('#dlgCheck').checked = false; $('#dlgCheckLabel').textContent = dlgCfg.checkLabel || '我已知晓'; }
    if (guard === 'type') $('#dlgTypeInput').value = '';
    $('#dlgInputLabel').textContent = dlgCfg.inputLabel || '名称';
    const inp = $('#dlgInput');
    inp.maxLength = dlgCfg.max || 16;
    inp.value = dlgCfg.value || '';
    inp.placeholder = dlgCfg.placeholder || '';
    $('#dlgErr').textContent = '';
    const okBtn = $('#dlgOk');
    okBtn.textContent = dlgCfg.okText || '确定';
    okBtn.className = isConfirm && cfg && cfg.danger ? 'danger-btn' : 'primary-btn';
    // v0.2.23 防误删：带守护的确认按钮默认灰掉（勾选 / 手打「删除」后才亮）；默认焦点落在「取消」
    okBtn.disabled = !!guard;
    $('#dlgMask').hidden = false;
    // 焦点立刻落位（不用延时器：窗口在后台时 setTimeout 会被节流，焦点可能迟迟不落到「取消」）
    try {
      if (dlgCfg.mode === 'input') { inp.focus(); inp.select(); }
      else $('#dlgCancel').focus();
    } catch (_) {}
  }
  export function dlgResetArm() {
    if (!dlgArmed) return;
    dlgArmed = false;
    $('#dlgErr').textContent = '';
    if (dlgCfg) $('#dlgOk').textContent = dlgCfg.okText || '确定';
  }
  export async function submitDialog() {
    if (!dlgCfg) return;
    const okBtn = $('#dlgOk'), errEl = $('#dlgErr');
    if (dlgCfg.mode === 'confirm') {
      // v0.2.23 防误删：未完成勾选 / 没打出「删除」两个字，按钮点不动
      if (okBtn.disabled) return;
      if (dlgCfg.guard === 'check' && !$('#dlgCheck').checked) return;
      if (dlgCfg.guard === 'type' && $('#dlgTypeInput').value.trim() !== '删除') return;
    }
    if (dlgCfg.mode === 'input') {
      const val = normLabel($('#dlgInput').value);
      const chk = dlgCfg.check ? dlgCfg.check(val, dlgArmed) : null;
      if (chk && chk.error) { errEl.textContent = chk.error; dlgResetArm(); $('#dlgInput').focus(); return; }
      if (chk && chk.merge && !dlgArmed) {
        dlgArmed = true;
        errEl.textContent = chk.merge;
        okBtn.textContent = dlgCfg.mergeOkText || '确认合并';
        $('#dlgInput').focus();
        return;
      }
      okBtn.disabled = true;
      try {
        const res = await dlgCfg.onOk(val, { merged: dlgArmed });
        if (res && res.error) { errEl.textContent = res.error; dlgResetArm(); return; }
        closeModal('dlgMask');
      } finally { okBtn.disabled = false; }
    } else {
      okBtn.disabled = true;
      try {
        const res = await dlgCfg.onOk();
        if (res && res.error) { errEl.textContent = res.error; return; }
        closeModal('dlgMask');
      } finally {
        // 失败后按当前勾选 / 手打状态还原按钮，不让它绕过防误删直接亮起
        const g = dlgCfg && dlgCfg.mode === 'confirm' ? dlgCfg.guard : '';
        okBtn.disabled = g === 'check' ? !$('#dlgCheck').checked : g === 'type' ? $('#dlgTypeInput').value.trim() !== '删除' : false;
      }
    }
  }

  export function openNewFolderDialog(afterPick) {
    openDialog({
      title: '新建文件夹',
      sub: '新建后侧栏与「归属文件夹」下拉立刻可选',
      inputLabel: '文件夹名称（1–16 个字，建议 2–12 个）',
      max: 16, placeholder: '例如：小家电 · 详情页', okText: '新建',
      check: (val) => {
        const err = folderNameErr(val); if (err) return { error: err };
        if (folderList().includes(val)) return { error: `已存在同名文件夹「${val}」，换个名字` };
        return null;
      },
      onOk: async (val) => {
        const res = await PV.folderCreate(val);
        if (!res || !res.ok) return { error: (res && res.error) || '新建失败' };
        setDB(res.db);
        renderAll();
        if (typeof afterPick === 'function') afterPick(val);
        toast(`已新建文件夹「${val}」`);
        return {};
      },
    });
  }
  export function openFolderRenameDialog(oldName) {
    openDialog({
      title: `重命名文件夹「${oldName}」`,
      sub: '底下所有素材包一起改名 · 不碰提示词、轮次、图片',
      inputLabel: '新名称（1–16 个字，建议 2–12 个）',
      max: 16, value: oldName, okText: '重命名', mergeOkText: '确认合并',
      check: (val) => {
        const err = folderNameErr(val); if (err) return { error: err };
        if (val !== oldName && folderList().includes(val)) return { merge: `已存在同名文件夹「${val}」：再点一次「确认合并」，两边素材包会归到一起` };
        return null;
      },
      onOk: async (val, opt) => {
        const res = await PV.folderRename(oldName, val);
        if (!res || !res.ok) return { error: (res && res.error) || '重命名失败' };
        setDB(res.db);
        const to = res.folder || val;
        if (state.folder === oldName) state.folder = to;
        renderAll({ forceTop: true });
        if (!$('#editMask').hidden) {
          const es = $('#edFolder');
          if (es && es.value === oldName) fillFolderSelect(es, to);
        }
        toast(res.unchanged ? '名称没变' : (opt && opt.merged ? `已把「${oldName}」并到「${to}」· ${res.moved} 条素材包归到一起` : (res.moved ? `已重命名为「${to}」· ${res.moved} 条素材包同步改名` : `已重命名为「${to}」`)));
        return {};
      },
    });
  }
  export function openFolderDeleteDialog(name) {
    const cnt = DB.lines.filter((l) => (l.folder || UNCLASSIFIED) === name).length;
    const inboxCnt = DB.inbox.filter((i) => (i.folder || UNCLASSIFIED) === name).length;
    const empty = !cnt && !inboxCnt;
    openDialog({
      mode: 'confirm', danger: true,
      // v0.2.23 防误删：空文件夹 → 勾选确认；非空（会动到素材包归属）→ 手打「删除」两个字
      guard: empty ? 'check' : 'type',
      checkLabel: '我已知晓：只删这个分类，需要时可在「＋ 新建」重新建回来',
      title: `删除文件夹「${name}」？`,
      sub: '只删分类，不删素材包',
      hint: empty
        ? '这个文件夹目前是空的，删除后可在「＋ 新建」重新建回来。'
        : `里面的 ${cnt} 条素材包${inboxCnt ? ` 和 ${inboxCnt} 条 草稿暂存` : ''}会移到「${UNCLASSIFIED}」；提示词、轮次、图片全部保留。`,
      okText: empty ? '删除空文件夹' : '删除并移到未分类',
      onOk: async () => {
        const res = await PV.folderDelete(name);
        if (!res || !res.ok) return { error: (res && res.error) || '删除失败' };
        setDB(res.db);
        if (state.folder === name) state.folder = null;
        renderAll({ forceTop: true });
        if (!$('#editMask').hidden) { const es = $('#edFolder'); if (es && es.value === name) fillFolderSelect(es, UNCLASSIFIED); }
        const lineIds = res.lineIds || [], inboxIds = res.inboxIds || [];
        toast(res.moved ? `已删除文件夹「${name}」· ${res.moved} 条素材包已移到「${UNCLASSIFIED}」` : `已删除文件夹「${name}」`, {
          action: '撤销', ms: 6500,
          onClick: () => undoFolderDelete(name, lineIds, inboxIds),
        });
        return {};
      },
    });
  }
  export async function undoFolderDelete(name, lineIds, inboxIds) {
    const res = await PV.folderRestore(name, lineIds, inboxIds);
    if (!res || !res.ok) { toast((res && res.error) || '撤销失败'); return; }
    setDB(res.db);
    renderAll({ forceTop: true });
    if (!$('#editMask').hidden && ed.lineId) { const l = lineById(ed.lineId); if (l) fillFolderSelect($('#edFolder'), l.folder || UNCLASSIFIED); }
    toast(res.moved ? `已撤销：文件夹「${name}」已恢复 · ${res.moved} 条素材包已归位` : `已撤销：文件夹「${name}」已恢复`);
  }
  export function openTagRenameDialog(oldName) {
    openDialog({
      title: `重命名标签「${oldName}」`,
      sub: '所有带这个标签的素材包一起改 · 不碰提示词、轮次、图片',
      inputLabel: '新标签名（1–8 个字，例：暖光）',
      max: 8, value: oldName, okText: '重命名', mergeOkText: '确认合并',
      check: (val) => {
        const n = normTag(val);
        const err = tagNameErr(n); if (err) return { error: err };
        if (n !== oldName && allTagsWithCount().some((x) => x.tag === n)) return { merge: `标签「${n}」已经存在：再点一次「确认合并」，两边标签会合成一个` };
        return null;
      },
      onOk: async (val, opt) => {
        const n = normTag(val);
        const res = await PV.tagRename(oldName, n);
        if (!res || !res.ok) return { error: (res && res.error) || '重命名失败' };
        setDB(res.db);
        const to = res.tag || n;
        if (state.tag === oldName) state.tag = to;
        if (ed.tags.includes(oldName)) { ed.tags = ed.tags.map((t) => (t === oldName ? to : t)).filter((t, i, a) => a.indexOf(t) === i); renderTags('ed'); }
        renderAll({ forceTop: true });
        toast(res.unchanged ? '名称没变' : (opt && opt.merged ? `已把标签「${oldName}」并到「${to}」${res.moved ? ` · ${res.moved} 条素材包` : ''}` : (res.moved ? `已重命名为「${to}」· ${res.moved} 条素材包同步改名` : `已重命名为「${to}」`)));
        return {};
      },
    });
  }
  export function openTagDeleteDialog(name) {
    const cnt = DB.lines.filter((l) => (l.tags || []).includes(name)).length;
    openDialog({
      mode: 'confirm', danger: true,
      guard: 'type', // v0.2.23 防误删：会从多条素材包上摘标签 → 手打「删除」两个字
      title: `删除标签「${name}」？`,
      sub: '只摘标签，不删素材包',
      hint: cnt ? `会从 ${cnt} 条素材包上摘掉这个标签；素材包、提示词、轮次、图片都不受影响。` : '这个标签目前没有素材包在使用：删除后会从左侧「标签」索引区移除。',
      okText: '删除标签',
      onOk: async () => {
        const res = await PV.tagDelete(name);
        if (!res || !res.ok) return { error: (res && res.error) || '删除失败' };
        setDB(res.db);
        if (state.tag === name) state.tag = null;
        if (ed.tags.includes(name)) { ed.tags = ed.tags.filter((t) => t !== name); renderTags('ed'); }
        renderAll({ forceTop: true });
        const lineIds = res.lineIds || [];
        toast(res.moved ? `已删除标签「${name}」· 从 ${res.moved} 条素材包上摘掉` : `已删除标签「${name}」`, {
          action: '撤销', ms: 6500,
          onClick: () => undoTagDelete(name, lineIds),
        });
        return {};
      },
    });
  }
  export async function undoTagDelete(name, lineIds) {
    const res = await PV.tagRestore(name, lineIds);
    if (!res || !res.ok) { toast((res && res.error) || '撤销失败'); return; }
    setDB(res.db);
    renderAll({ forceTop: true });
    const skipNote = res.skipped ? `（${res.skipped} 条素材包未加回）` : '';
    toast(res.moved ? `已撤销：标签「${name}」已恢复 · ${res.moved} 条素材包已加回${skipNote}` : `已撤销：标签「${name}」已恢复${skipNote}`);
  }

  /* ---------- 标签规则弹窗（自动列出规则 + 词库 + 当前全部标签） ---------- */
  export let TAG_RULES_CACHE = null;
  export async function openTagRules() {
    if (!TAG_RULES_CACHE) {
      try { TAG_RULES_CACHE = await PV.tagRules(); } catch (_) { TAG_RULES_CACHE = null; }
    }
    const R = TAG_RULES_CACHE || { categories: [], defaults: ['待整理'], autoMax: 3, maxTagLen: 8, where: '' };
    const defs = (R.defaults || []).join('、');
    const all = allTagsWithCount();
    const rules = [
      `新素材包默认带「${defs}」；从草稿暂存转成素材包时，按「标题 + 正向提示词」匹配下面 16 类词库（与编辑弹窗「关键词提取」同一套 16 类），自动加标签。`,
      `每类最多取 1 个，自动标签合计最多 ${R.autoMax} 个（按关键词在「标题 + 正向提示词」里出现的先后顺序取，越靠前越先变成标签）。`,
      R.where || '自动标签只在转成素材包那一刻打一次；之后在编辑弹窗里手动加减，以手动为准。',
      `手动标签：数量不限，每个标签 1–${R.maxTagLen} 个字（例：暖光、奶油风）。`,
      '重命名 / 删除标签：左侧「标签」悬停出现小铅笔和叉；改名作用于所有带该标签的素材包，改成已有名字即合并。',
    ];
    const cats = (R.categories || []).map((c) => `<div class="rule-cat">
        <div class="rule-cat-name">${esc(c.name)}</div>
        <div class="rule-cat-words">${(c.words || []).map((w) => `<div class="rule-word"><span class="rule-tag">${esc(w.tag)}</span><span class="rule-kw">${esc((w.kw || []).join(' / '))}</span></div>`).join('')}</div>
      </div>`).join('');
    const tagsHtml = all.length
      ? all.map((x) => `<span class="rule-tag-item"># ${esc(x.tag)}<em>${x.n}</em></span>`).join('')
      : '<span class="rule-empty">当前还没有标签</span>';
    $('#tagRuleBody').innerHTML = `
      <div class="rule-sec"><div class="rule-sec-h">怎么生成</div><ol class="rule-list">${rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ol></div>
      <div class="rule-sec"><div class="rule-sec-h">自动标签词库（${(R.categories || []).length} 类） <small>标题或正向词里出现任意一个关键词即命中（不分大小写）</small></div><div class="rule-cats">${cats}</div></div>
      <div class="rule-sec"><div class="rule-sec-h">当前全部标签 <small>共 ${all.length} 个 · 数字是带这个标签的素材包条数</small></div><div class="rule-tags">${tagsHtml}</div></div>`;
    $('#tagRuleMask').hidden = false;
  }

/* ---- 跨模块写入入口：ESM 导入绑定只读，其它模块通过这些函数回写本模块的 live binding ---- */
/** @param {any} v */
export function __set_dlgArmed(v) { dlgArmed = v; }
/** @param {any} v */
export function __set_dlgCfg(v) { dlgCfg = v; }
/** @param {any} v */
export function __set_dlgSuggest(v) { dlgSuggest = v; }

/* v0.7.2 模块化：以下顶层副作用（事件注册 / 订阅 / DOM 初始化）集中在 initDialogs()。
   模块之间存在循环引用，入口会在全部模块求值完成后按原顺序调用各 init*，避免访问尚未初始化的 const（TDZ）。 */
export function initDialogs() {
$('#nav').addEventListener('click', (e) => {
    const btn = e.target.closest('.nav-item');
    if (!btn) return;
    resetMulti();
    state.view = btn.dataset.view; state.folder = null; state.tag = null;
    renderAll({ forceTop: true });
  });
  $('#folders').addEventListener('click', (e) => {
    const op = e.target.closest('[data-op]');
    if (op) {
      e.stopPropagation();
      if (op.dataset.op === 'rename-folder') openFolderRenameDialog(op.dataset.folder);
      else if (op.dataset.op === 'del-folder') openFolderDeleteDialog(op.dataset.folder);
      return;
    }
    const btn = e.target.closest('.folder-item');
    if (!btn) return;
    resetMulti();
    state.view = (state.view === 'inbox' || state.view === 'trash') ? 'all' : state.view;
    state.tag = null;
    state.folder = state.folder === btn.dataset.folder ? null : btn.dataset.folder;
    renderAll({ forceTop: true });
  });
  $('#sideTags').addEventListener('click', (e) => {
    const op = e.target.closest('[data-op]');
    if (op) {
      e.stopPropagation();
      if (op.dataset.op === 'rename-tag') openTagRenameDialog(op.dataset.tag);
      else if (op.dataset.op === 'del-tag') openTagDeleteDialog(op.dataset.tag);
      return;
    }
    const btn = e.target.closest('.tag-chip');
    if (!btn) return;
    resetMulti();
    state.view = (state.view === 'inbox' || state.view === 'trash') ? 'all' : state.view;
    state.folder = null;
    state.tag = state.tag === btn.dataset.tag ? null : btn.dataset.tag;
    renderAll({ forceTop: true });
  });
  $('#folderAddBtn').addEventListener('click', () => openNewFolderDialog());
  $('#tagRulesBtn').addEventListener('click', openTagRules);
  $('#dlgOk').addEventListener('click', submitDialog);
  $('#dlgInput').addEventListener('input', () => {
    dlgResetArm();
    if (dlgSuggest && dlgSugOpen) dlgSugRender($('#dlgInput').value); // 下拉开着时边打字边筛
  });
  // v0.4.10 点输入框就列出全部可选项（已有文件夹 / 未分类 / 新建分类…），点哪项填哪项
  $('#dlgInput').addEventListener('click', () => {
    if (dlgSuggest && !dlgSugOpen) dlgSugRender('');
  });
  $('#dlgInput').addEventListener('keydown', (e) => {
    if (dlgSuggest) {
      if (e.key === 'Tab') { dlgSugClose(); return; } // 用 Tab 离开输入框：先收下拉，焦点照常走
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!dlgSugOpen) { dlgSugRender(''); dlgSugMove(e.key === 'ArrowDown' ? 1 : -1); return; }
        dlgSugMove(e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (dlgSugOpen && dlgSugIdx >= 0 && dlgSugRows[dlgSugIdx]) {
          const r = dlgSugRows[dlgSugIdx];
          dlgSugPick(r.isNew ? null : r.val);
        } else submitDialog();
        return;
      }
      if (e.key === 'Escape' && dlgSugOpen) { e.preventDefault(); e.stopPropagation(); dlgSugClose(); return; }
    }
    if (e.key === 'Enter') { e.preventDefault(); submitDialog(); }
  });
  // 点下拉之外任意位置 / 弹窗滚动时收起下拉（固定定位的下拉不会跟着输入框走）
  document.addEventListener('mousedown', (e) => {
    if (!dlgSugOpen) return;
    const t = /** @type {Element} */ (e.target);
    if (t && t.closest && (t.closest('#dlgSuggest') || t.closest('#dlgInput'))) return;
    dlgSugClose();
  }, true);
  $('#dlgMask').addEventListener('scroll', () => { if (dlgSugOpen) dlgSugClose(); }, true);
  window.addEventListener('resize', () => { if (dlgSugOpen) dlgSugClose(); });
  $('#dlgCheck').addEventListener('change', () => {
    if (dlgCfg && dlgCfg.mode === 'confirm' && dlgCfg.guard === 'check') $('#dlgOk').disabled = !$('#dlgCheck').checked;
  });
  $('#dlgTypeInput').addEventListener('input', () => {
    if (dlgCfg && dlgCfg.mode === 'confirm' && dlgCfg.guard === 'type') $('#dlgOk').disabled = $('#dlgTypeInput').value.trim() !== '删除';
  });
  // 防误删：确认弹窗的手打框里按回车不触发删除（必须亲手点已亮起的按钮）；Esc 仍可取消
  $('#dlgTypeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  $('#btnSplitter').addEventListener('click', openSplitterTool);
  $('#btnCapture').addEventListener('click', openCapture);
  $('#btnOpenData').addEventListener('click', () => { PV.openData(); });
}
