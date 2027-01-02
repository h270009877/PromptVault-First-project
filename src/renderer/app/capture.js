// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 主界面 · capture.js
 * 快捷收录：剪贴板盒子池、快速捕获、捕获编辑与对比。
 * 由原 src/renderer/app.js（单文件 IIFE）按功能拆出的原生 ES Module，无需打包器。
 * 顶层声明均为模块级绑定；跨模块只读引用走 ESM live binding，跨模块重新赋值走本模块导出的 __set_* 函数。
 * 本文件由拆分脚本保留原始语句与注释（仅补充 export / setter / import）。
 */
import { $, $$, COLLECT, DB, PV, TOOLS, assetById, cap, collect, curLine, curRound, ed, editBusy, esc, filledText, lineById, prepareCaptureView, restoreAfterCapture, roundById, setDB, startSplitterWithText, state, timeAgo, toast } from './core.js';
import { diffItemsHTML, inboxAssetIds, inboxOutputIds, renderAll } from './gallery.js';
import { UNCLASSIFIED, dlgSugClose, fillFolderSelect, folderList, openNewFolderDialog } from './dialogs.js';
import { bindTagScope, copyPackAs, delTag, editOverride, editVal, extraTextBoxValues, extraTextJoin, extraTextSplit, isEditDirty, loadEditMeta, loadEditRound, normalizeSourceUrl, renderCapExtra, renderEditCallbar, renderExtraTextBoxes, renderTags, resetKw, slotsOutIds, smartFillTitle, toggleKwTag } from './editor.js';
import { POOL_IDS, capAddClip, capPickFiles, hidePoolPreview, poolIdsOf, renderCapPool, renderCapPools, setPoolTarget, showPoolPreview, startQueue } from './media.js';
import { resetTaSize } from './shell.js';
import { __set_editBusy, __set_splitterTarget } from './core.js';
import { __set_dlgArmed, __set_dlgCfg, __set_dlgSuggest } from './dialogs.js';
import { stopModalGuardShake } from './modal-guard.js';

export const COLLECT_ROLES = ['正向提示词', '负向提示词', '文字补充'];
  export const COLLECT_MAPS = ['→ 快速捕获 · 正向', '→ 快速捕获 · 负向', '→ 补充 · 文字补充'];
  export const COL_CHECK = '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.4 8.4l3 3 6.2-6.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  export function collectSetLive(state) {
    const el = $('#collectLive'), tx = $('#collectLiveText');
    if (!el) return;
    el.className = 'collect-live ' + (state === 'on' ? 'is-on' : state === 'wait' ? 'is-wait' : 'is-off');
    if (tx) tx.textContent = state === 'on' ? '正在监听剪贴板' : state === 'wait' ? '准备监听…' : '监听已暂停';
  }

  export function collectSetChip(el, cls, text) {
    if (!el) return;
    el.className = 'collect-chip' + (cls ? ' ' + cls : '');
    el.textContent = text;
  }

  export function collectFilledSlot(kind, i, dataUrl) {
    const where = kind === 'out' ? '成品图' : '附图片';
    return `<div class="collect-islot filled"><img src="${esc(dataUrl)}" alt="" draggable="false"><span class="collect-ino">${i + 1}</span><button type="button" class="collect-ix" data-collect-clear="${kind}:${i}" title="移除这张" aria-label="移除${where}池第 ${i + 1} 张">✕</button></div>`;
  }
  export function collectEmptySlot(i, locked) {
    return `<div class="collect-islot empty${locked ? ' locked' : ''}"><span>${i + 1}</span></div>`;
  }

  /** 图片池行尾提示格（与图格同高，撑满第 9 列，保证网格按 9 列自动换行） */
  export function collectRowHint(html) {
    return `<div class="collect-rhint collect-rowcue">${html}</div>`;
  }
  /** 新增行滚入视野（最多 8 行，弹窗超高时也能马上看到新加的空行） */
  export function collectRevealLastRow(kind) {
    const el = kind === 'out' ? $('#collectOutGrid') : $('#collectRefGrid');
    const cue = el && el.lastElementChild;
    if (!cue || typeof cue.scrollIntoView !== 'function') return;
    try { cue.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (_) {/* 老内核忽略 smooth 参数 */}
  }

  export function collectRenderOut() {
    const el = $('#collectOutGrid');
    if (!el || !COLLECT) return;
    const rows = COLLECT.poolRows(collect.out.length, COLLECT.MAX_OUT);
    let html = '';
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < COLLECT.ROW_SIZE; c++) {
        const i = r * COLLECT.ROW_SIZE + c;
        html += collect.out[i] ? collectFilledSlot('out', i, collect.out[i]) : collectEmptySlot(i, false);
      }
      if (r === 0) {
        html += `<button type="button" class="collect-done${collect.finished ? ' is-done' : ''}" id="collectDone" data-collect-act="finish" aria-pressed="${collect.finished}">${collect.finished ? COL_CHECK + '已完成' : '完成'}</button>`;
      } else {
        const from = r * COLLECT.ROW_SIZE + 1;
        const to = (r + 1) * COLLECT.ROW_SIZE;
        html += collectRowHint(`第 ${r + 1} 行<br>${from}–${to} 格`);
      }
    }
    el.innerHTML = html;
  }

  export function collectRenderRef() {
    const el = $('#collectRefGrid');
    if (!el || !COLLECT) return;
    const rows = COLLECT.poolRows(collect.ref.length, COLLECT.MAX_REF);
    let html = '';
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < COLLECT.ROW_SIZE; c++) {
        const i = r * COLLECT.ROW_SIZE + c;
        html += collect.ref[i] ? collectFilledSlot('ref', i, collect.ref[i]) : collectEmptySlot(i, !collect.finished);
      }
      if (r === 0) {
        const rh = !collect.finished
          ? (collect.ref.length ? '点「完成」后<br>继续收图' : '点「完成」后<br>才开启')
          : (collect.ref.length >= COLLECT.MAX_REF ? `已收满<br>${collect.ref.length} 张` : `还可收<br>${COLLECT.MAX_REF - collect.ref.length} 张`);
        html += `<div class="collect-rhint">${rh}</div>`;
      } else {
        const from = r * COLLECT.ROW_SIZE + 1;
        const to = (r + 1) * COLLECT.ROW_SIZE;
        html += collectRowHint(`第 ${r + 1} 行<br>${from}–${to} 格`);
      }
    }
    el.innerHTML = html;
  }

  export function collectRenderTexts() {
    const el = $('#collectTxtStack');
    if (!el) return;
    let html = '';
    for (let k = 0; k < COLLECT.TEXT_SLOTS; k++) {
      const v = collect.texts[k];
      html += `<div class="collect-tslot${v ? '' : ' is-empty'}" data-collect-role="${k}">
        <div class="collect-tlabel"><span class="collect-tnum">${k + 1}</span><div class="collect-trole"><b>${COLLECT_ROLES[k]}</b><em>${COLLECT_MAPS[k]}</em></div></div>
        <div class="collect-tbody"><div class="collect-ttxt">${v ? esc(v) : `等待第 ${k + 1} 段文字…`}</div>${v ? `<button type="button" class="collect-tx" data-collect-clear="text:${k}" title="清空这一格" aria-label="清空文字池第 ${k + 1} 格（${COLLECT_ROLES[k]}）">✕</button>` : ''}</div>
      </div>`;
    }
    el.innerHTML = html;
  }

  export function collectSyncLinkUI() {
    const clear = $('#collectLinkClear');
    if (clear) clear.hidden = !collect.link;
    const has = !!collect.link.trim();
    collectSetChip($('#collectChipLink'), has ? 'is-ok' : '', has ? '已填 1/1' : '待复制');
    collectRenderSum();
  }

  export function collectRenderLink() {
    const inp = $('#collectLink'), clear = $('#collectLinkClear');
    if (!inp) return;
    if (inp.value !== collect.link) inp.value = collect.link;
    if (clear) clear.hidden = !collect.link;
  }

  export function collectRenderSum() {
    const el = $('#collectSum');
    if (!el) return;
    const oc = collect.out.length, rc = collect.ref.length, nt = collect.texts.filter(Boolean).length, lk = collect.link.trim() ? 1 : 0;
    el.innerHTML = `成品图 <b>${oc}</b> 张 · 附图片 <b>${rc}</b> 张 · 文字 <b>${nt}</b>/3 · 链接 <b>${lk}</b>/1`;
  }

  export function renderCollectPool() {
    if (!COLLECT) return;
    collectRenderOut();
    collectRenderRef();
    collectRenderTexts();
    collectRenderLink();
    const oc = collect.out.length, rc = collect.ref.length, nt = collect.texts.filter(Boolean).length, lk = collect.link.trim() ? 1 : 0;
    collectSetChip($('#collectChipOut'), collect.finished ? 'is-ok' : 'is-on', collect.finished ? `已完成 · ${oc} 张` : `收集中 · ${oc} 张`);
    if (!collect.finished) {
      if (rc) collectSetChip($('#collectChipRef'), '', `已暂停 · ${rc} 张`);
      else collectSetChip($('#collectChipRef'), '', '未开启 · 等点「完成」');
    } else if (rc >= COLLECT.MAX_REF) collectSetChip($('#collectChipRef'), 'is-ok', `已满 · ${rc} 张`);
    else collectSetChip($('#collectChipRef'), 'is-on', `收集中 · ${rc} 张`);
    if (nt >= COLLECT.TEXT_SLOTS) collectSetChip($('#collectChipTxt'), 'is-ok', '已填 3/3');
    else if (nt > 0) collectSetChip($('#collectChipTxt'), 'is-on', `已填 ${nt}/3`);
    else collectSetChip($('#collectChipTxt'), '', '已填 0/3');
    if (lk) collectSetChip($('#collectChipLink'), 'is-ok', '已填 1/1');
    else collectSetChip($('#collectChipLink'), '', '待复制');
    collectRenderSum();
  }

  export function collectToggleFinish() {
    collect.finished = !collect.finished;
    renderCollectPool();
    if (collect.finished) toast('已点「完成」：成品图池封口；之后再复制的图片会进第 2 行附图片池');
    else toast('已把「已完成」改回「完成」：可以继续往成品图池收图；附图片池已有的图保留');
  }

  export function collectAddImage(dataUrl) {
    if (!dataUrl || !/^data:image\/(png|jpe?g|webp|gif|bmp);base64,/i.test(String(dataUrl))) return;
    const kind = collect.finished ? 'ref' : 'out';
    const arr = kind === 'out' ? collect.out : collect.ref;
    const max = kind === 'out' ? COLLECT.MAX_OUT : COLLECT.MAX_REF;
    const who = kind === 'out' ? '成品图池' : '附图片池';
    if (arr.length >= max) {
      toast(`${who} ${max}/${max} 已满（8 行 64 格已开满）：先 ✕ 清掉不需要的格子再收图`);
      return;
    }
    arr.push(dataUrl);
    const n = arr.length;
    const rowAdded = n % COLLECT.ROW_SIZE === 0 && n < max;
    renderCollectPool();
    if (rowAdded) collectRevealLastRow(kind);
    const msg = `识别为图片 → 放进${who}第 ${n} 格`;
    toast(rowAdded ? `${msg}（已自动加开第 ${n / COLLECT.ROW_SIZE + 1} 行 8 格）` : msg, { ms: 1700 });
  }

  export function collectAddText(text) {
    if (!COLLECT) return;
    const s = COLLECT.cleanText(text);
    if (!s) return;
    const idx = COLLECT.firstEmptyTextSlot(collect.texts);
    if (idx < 0) { toast('文字池 3/3 已满：先点某个文字框右边的 ✕ 清空一格，再复制文字就会补进那一格'); return; }
    collect.texts[idx] = s;
    renderCollectPool();
    toast(`识别为文字 → 放进文字池第 ${idx + 1} 格（对应「${COLLECT_ROLES[idx]}」）`, { ms: 1700 });
  }

  export function collectSetLinkText(text) {
    if (!COLLECT) return;
    const s = COLLECT.cleanText(text);
    if (!s) return;
    const had = !!collect.link.trim();
    collect.link = s.slice(0, COLLECT.LINK_MAX);
    renderCollectPool();
    toast(had ? '识别为链接 → 覆盖链接池（只有 1 格，保留最新一条）' : '识别为链接 → 填进链接池（对应快速捕获的「来源」）', { ms: 1700 });
  }

  export function collectClear(kind, idx) {
    if (kind === 'out') {
      if (!(idx >= 0 && idx < collect.out.length)) return;
      collect.out.splice(idx, 1);
      renderCollectPool();
      toast(`已移除成品图池第 ${idx + 1} 格，后面的缩略图往前补位`, { ms: 1700 });
    } else if (kind === 'ref') {
      if (!(idx >= 0 && idx < collect.ref.length)) return;
      collect.ref.splice(idx, 1);
      renderCollectPool();
      toast(`已移除附图片池第 ${idx + 1} 格，后面的缩略图往前补位`, { ms: 1700 });
    } else if (kind === 'text') {
      if (!(idx >= 0 && idx < collect.texts.length) || !collect.texts[idx]) return;
      collect.texts[idx] = null;
      renderCollectPool();
      toast(`已清空文字池第 ${idx + 1} 格；下次复制的文字会优先补进这一格`, { ms: 1700 });
    } else if (kind === 'link') {
      if (!collect.link) return;
      collect.link = '';
      renderCollectPool();
      toast('已清空链接池；下次复制链接会重新填入', { ms: 1700 });
    }
  }

  export function handleCollectClipboard(payload) {
    if (!payload || !COLLECT) return;
    const mask = $('#collectMask');
    if (!mask || mask.hidden || collect.busy) return;
    if (payload.kind === 'toolarge') {
      // 主进程只放行 ≤80MB 图片 / ≤1MB 文字：超限时明确告诉用户这次没收，而不是静默丢弃
      const what = payload.what === 'image' ? '图片' : '文字';
      const mb = Math.max(0.1, (Number(payload.size) || 0) / 1048576).toFixed(1);
      toast(`这次复制的${what}太大（约 ${mb} MB），超出盒子池单次上限，没有收进来`, { ms: 2400 });
      return;
    }
    const kind = COLLECT.classifyClip({ hasImage: payload.kind === 'image', text: payload.kind === 'text' ? payload.text : '' });
    if (kind === 'image') collectAddImage(payload.dataUrl);
    else if (kind === 'link') collectSetLinkText(payload.text);
    else if (kind === 'text') collectAddText(payload.text);
  }

  export function stopCollectWatch() {
    collect.watching = false;
    collectSetLive('off');
    if (PV.collectWatchStop) {
      try { const p = PV.collectWatchStop(); if (p && p.catch) p.catch(() => {}); } catch (_) {}
    }
  }

  export async function openCollectPool() {
    const mask = $('#collectMask');
    if (!mask || !mask.hidden) return;
    mask.hidden = false;
    renderCollectPool();
    collectSetLive('wait');
    collect.watching = true;
    try {
      let started = true;
      if (PV.collectWatchStart) started = await PV.collectWatchStart();
      if (mask.hidden) { stopCollectWatch(); return; } // 等启动期间已被关掉：主进程的基线回来后会按代数放弃
      if (started === false) {
        collect.watching = false;
        collectSetLive('off');
        toast('剪贴板监听没启动成功：收起后再点一次「快捷收录」');
        return;
      }
      collectSetLive('on');
    } catch (err) {
      collect.watching = false;
      collectSetLive('off');
      toast('剪贴板监听没启动成功：' + ((err && err.message) || '收起后再点一次「快捷收录」'));
    }
  }

  export function clearCollectState() {
    collect.out = [];
    collect.ref = [];
    collect.texts = [null, null, null];
    collect.link = '';
    collect.finished = false;
    collect.handoff = false;
    renderCollectPool();
  }

  export async function collectHandoffToCapture() {
    if (collect.busy || !COLLECT) return;
    const oc = collect.out.length, rc = collect.ref.length;
    const nt = collect.texts.filter(Boolean).length;
    const rawLink = collect.link.trim();
    if (!oc && !rc && !nt && !rawLink) { toast('盒子池还是空的：先去页面复制图片 / 文字 / 链接，再点「录入词库」'); return; }
    collect.busy = true;
    const btn = $('#collectSubmit');
    if (btn) btn.disabled = true;
    try {
      let outIds = [], refIds = [];
      if (oc + rc > 0) {
        if (!PV.collectSaveImages) throw new Error('当前版本不支持图片入库');
        const res = await PV.collectSaveImages(collect.out.concat(collect.ref));
        const ids = res && Array.isArray(res.assetIds) ? res.assetIds : [];
        if (!res || Number(res.failed) > 0 || ids.length !== oc + rc || ids.some((id) => !id)) {
          const failed = Number(res && res.failed) || ids.filter((x) => !x).length || (oc + rc);
          toast(`有 ${failed} 张图片存进素材库失败，未打开快速捕获；盒子池内容还在，可直接重试`);
          return;
        }
        if (res.db) setDB(res.db);
        outIds = ids.slice(0, oc);
        refIds = ids.slice(oc);
      }
      const pos = collect.texts[0] || '';
      const neg = collect.texts[1] || '';
      const extra = collect.texts[2] || '';
      closeModal('collectMask');
      openCapture(); // 打开空白快速捕获（复位 state、标题、标签、文本框等）
      collect.handoff = true; // 标记这次快速捕获来自快捷收录，存入草稿 成功后清空盒子池
      state.capOutAssets = outIds;
      state.capAssets = refIds;
      $('#capPos').value = pos;
      $('#capNeg').value = neg;
      renderExtraTextBoxes('cap', [extra]);
      $('#capMSource').value = rawLink;
      resetTaSize($('#capPos'));
      resetTaSize($('#capNeg'));
      hidePoolPreview();
      renderCapPools();
      renderCapExtra();
      setTimeout(() => { const p = $('#capPos'); if (p && !$('#captureMask').hidden) p.focus(); }, 30);
      toast(`已把盒子池内容放进快速捕获（成品图 ${oc} · 附图片 ${rc} · 文字 ${nt} · 链接 ${rawLink ? 1 : 0}）：核对后点「存入草稿」`);
    } catch (err) {
      toast('录入词库失败：' + ((err && err.message) || err));
    } finally {
      collect.busy = false;
      if (btn) btn.disabled = false;
      if (!$('#collectMask').hidden) renderCollectPool();
    }
  }

  export const btnCollectEl = $('#btnCollect');
  export const collectMaskEl = $('#collectMask');
  export const collectLinkEl = $('#collectLink');
  export const collectSubmitEl = $('#collectSubmit');

  export function setCapMode(editId) {
    state.capEditId = editId || null;
    const titleEl = $('#capModalTitle'), saveEl = $('#capSave'), subEl = $('#capModalSub');
    if (titleEl) titleEl.textContent = state.capEditId ? '编辑暂存' : '快速捕获';
    if (subEl) subEl.textContent = '先存进草稿：成品图 / 编辑图 / 参考图分池记录 · 目标 ≤30 秒';
    if (saveEl) saveEl.textContent = state.capEditId ? '保存修改' : '存入草稿';
  }
  export let lastCapFolder = '';
  export function setCapFolder(folder) {
    const fsel = $('#capFolder');
    if (!fsel) return;
    const f = folder || UNCLASSIFIED;
    fillFolderSelect(fsel, f);
    if (fsel.value !== '__new__') lastCapFolder = fsel.value;
  }
  export function refreshCapFolderKeep() {
    const fsel = $('#capFolder');
    if (!fsel) return;
    const list = folderList();
    const want = (lastCapFolder && (list.includes(lastCapFolder) || lastCapFolder === UNCLASSIFIED)) ? lastCapFolder : (list[0] || UNCLASSIFIED);
    fillFolderSelect(fsel, want);
    lastCapFolder = fsel.value;
  }
  export function openCapture() {
    prepareCaptureView(); // 在拆解台里点「快速捕获 / Ctrl+N」：先退回素材库再弹捕获
    collect.handoff = false; // 普通打开快速捕获不算快捷收录带入（从盒子池进来时会在调用后重新置 true）
    state.capAssets = [];
    state.capOutAssets = [];
    state.capExtraFiles = [];
    cap.tags = [];
    state.capTarget = 'out';
    setCapMode(null);
    $('#capTitle').value = '';
    $('#capPos').value = '';
    $('#capNeg').value = '';
    renderExtraTextBoxes('cap', ['']);
    $('#capMSource').value = '';
    $('#capModel').value = 'jimeng';
    $('#capTagInput').value = '';
    // v0.3.10：每次打开快速捕获都从干净的标签栏 / 关键词面板 / 提示词框高度开始
    resetKw('cap');
    renderTags('cap');
    resetTaSize($('#capPos'));
    resetTaSize($('#capNeg'));
    refreshCapFolderKeep();
    hidePoolPreview();
    renderCapPools();
    renderCapExtra();
    $('#captureMask').hidden = false;
    setTimeout(() => $('#capPos').focus(), 30);
  }
  // 编辑 Inbox 里还没转素材包的暂存：复用快速捕获弹窗，保存时走 inbox:update 不新增记录
  export function openCaptureEdit(id) {
    const it = DB.inbox.find((x) => x.id === id && !x.done);
    if (!it) { toast('这条暂存已被处理'); return; }
    collect.handoff = false;
    setCapMode(id);
    state.capAssets = inboxAssetIds(it).slice();
    state.capOutAssets = inboxOutputIds(it).slice();
    state.capExtraFiles = Array.isArray(it.extraFiles) ? it.extraFiles.map((f) => ({ ...f })) : [];
    cap.tags = Array.isArray(it.tags) ? it.tags.slice() : [];
    state.capTarget = 'out';
    $('#capTitle').value = it.title || '';
    $('#capPos').value = it.raw || '';
    $('#capNeg').value = it.neg || '';
    renderExtraTextBoxes('cap', extraTextSplit(it.extraText));
    $('#capMSource').value = it.sourceUrl || '';
    $('#capModel').value = TOOLS[it.model] ? it.model : 'jimeng';
    $('#capTagInput').value = '';
    resetKw('cap');
    renderTags('cap');
    resetTaSize($('#capPos'));
    resetTaSize($('#capNeg'));
    setCapFolder(it.folder);
    hidePoolPreview();
    renderCapPools();
    renderCapExtra();
    $('#captureMask').hidden = false;
    setTimeout(() => $('#capPos').focus(), 30);
  }
  /* v0.4.1：快速捕获窗口只能点右上角 ✕ 关闭；点到窗口外空白区域（或按 Esc）不关闭，窗口抖动 + 提示
     v0.4.3：标题为空保存时也复用同一个抖动提示，并让标题框底色闪灰 5 次 */
  export let capShakeTimer = null;
  export let capTitleFlashTimer = null;
  export function shakeCapModal(msg) {
    const m = /** @type {HTMLElement | null} */ (document.querySelector('#captureMask .capture-modal'));
    if (!m) return;
    m.classList.remove('shake');
    void m.offsetWidth; // 强制重排：连续点空白也能重新播放抖动动画
    m.classList.add('shake');
    clearTimeout(capShakeTimer);
    capShakeTimer = setTimeout(() => m.classList.remove('shake'), 560);
    toast(msg || '快速捕获窗口不会因点空白关闭：请点右上角 ✕ 关闭（内容还在）', { ms: 2400 });
  }
  export function flashCapTitle() {
    const el = $('#capTitle');
    if (!el) return;
    el.classList.remove('flash-empty');
    void el.offsetWidth; // 强制重排：连续点保存也能重新闪 5 次
    el.classList.add('flash-empty');
    clearTimeout(capTitleFlashTimer);
    capTitleFlashTimer = setTimeout(() => el.classList.remove('flash-empty'), 1450);
  }
  export function closeModal(id) {
    const m = $('#' + id);
    if (m) {
      stopModalGuardShake(m); // v0.8.5【弹窗防意外退出】：真正关闭时收掉还在进行的 5 秒抖动警示
      m.hidden = true;
    }
    // v0.8.2：快捷键 / 团队协作是偏好设置里的标签页；无论用哪个标签的关闭按钮或 Esc，都收起整个设置弹窗。
    if (id === 'settingsMask' || id === 'hotkeyMask' || id === 'teamMask') {
      const root = $('#settingsMask');
      if (root) root.hidden = true;
      ['hotkeyMask', 'teamMask'].forEach((paneId) => { const el = $('#' + paneId); if (el) el.hidden = true; });
    }
    if (id === 'dlgMask') { __set_dlgCfg(null); __set_dlgArmed(false); dlgSugClose(); __set_dlgSuggest(null); if ($('#dlgCheck')) $('#dlgCheck').checked = false; if ($('#dlgTypeInput')) $('#dlgTypeInput').value = ''; }
    if (id === 'editMask') { __set_splitterTarget(null); resetKw('ed'); }
    if (id === 'collectMask') stopCollectWatch(); // 收起盒子池即暂停剪贴板监听；已收集的内容保留，下次打开还在
    if (id === 'captureMask') {
      const cm = document.querySelector('#captureMask .capture-modal');
      if (cm) cm.classList.remove('shake');
      const ti = $('#capTitle');
      if (ti) ti.classList.remove('flash-empty');
      clearTimeout(capShakeTimer);
      clearTimeout(capTitleFlashTimer);
      collect.handoff = false; // 没保存就关掉快速捕获：盒子池内容保留（未清空），下次还能重新「录入词库」
      restoreAfterCapture(); // 关掉捕获后，把临时藏起的编辑弹窗放回
    }
    if (id === 'captureMask' || id === 'editMask') hidePoolPreview();
    // 关闭编辑 / 捕获弹窗：清理这次取消或移除后留在 files/ 里没人引用的补充文件副本（暂存与轮次引用的会保留）
    if ((id === 'editMask' || id === 'captureMask') && PV.extraGc) { try { Promise.resolve(PV.extraGc()).catch(() => {}); } catch (_) {} }
  }

  // 图片池交互（快速捕获 + 编辑轮次共用；点击哪一格/哪个池，Ctrl+V 与「剪贴板」就贴到哪个池）
  export function bindPoolScope(scope) {
    const cfg = POOL_IDS[scope];
    ['out', 'ref'].forEach((kind) => {
      const fldEl = $(cfg[kind].fld);
      const poolBox = $(cfg[kind].pool);
      if (fldEl) fldEl.addEventListener('click', () => setPoolTarget(scope, kind));
      if (!poolBox) return;
      poolBox.addEventListener('click', (e) => {
        setPoolTarget(scope, kind);
        const del = e.target.closest('[data-act="pool-del"]');
        if (del) {
          e.stopPropagation();
          hidePoolPreview();
          poolIdsOf(scope, kind).splice(Number(del.dataset.idx), 1);
          renderCapPool(kind, scope);
          toast('已从图片池移除（图仍留在素材库里）');
          return;
        }
        const add = e.target.closest('[data-act="pool-add"]');
        if (add) capPickFiles(kind, scope);
      });
      poolBox.addEventListener('mouseover', (e) => {
        const tile = e.target.closest('.pool-slot.filled');
        if (tile) showPoolPreview(tile);
      });
      poolBox.addEventListener('mouseout', (e) => {
        const tile = e.target.closest('.pool-slot.filled');
        if (!tile) return;
        if (e.relatedTarget && tile.contains(e.relatedTarget)) return;
        hidePoolPreview();
      });
    });
  }

  // v0.4.4：智能填充按钮挪到标题栏右侧，点一下按正向提示词给标题做智能填充（捕获 / 编辑各一个）
  export const capTitleSmartBtn = $('#capTitleSmart');
  export const edTitleSmartBtn = $('#edTitleSmart');

  export let capBusy = false; // 保存 草稿暂存时锁住，防止连点生成两条重复记录

  /* ---------- 轮次对比弹窗 ---------- */
  export function openCompare() {
    const l = curLine(), r = curRound();
    const prev = r && r.parent_id ? roundById(r.parent_id) : null;
    if (!l || !r || !prev) { toast('当前是首轮，没有上一轮可对比'); return; }
    if (!r.diff) { toast('这一轮还没有对比记录，先保存一次修改再对比'); return; }
    const d = r.diff;

    const side = (round, isNew) => {
      const coverA = assetById(slotsOutIds(round)[0]);
      const cover = coverA
        ? `<img src="${esc(coverA.thumbUrl)}" alt="">`
        : `<div class="cmp-ph">本轮未录成品图</div>`;
      // 旧数据可能没有 fields（早期 diff）：退回纯文本展示，不再直接报错
      const f = d.fields && d.fields.pos;
      const ops = f && Array.isArray(f.ops) ? f.ops : [];
      const segs = f && Array.isArray(isNew ? f.newSegs : f.oldSegs) ? (isNew ? f.newSegs : f.oldSegs) : null;
      const markOf = (i) => {
        if (isNew) return ops.some((op) => (op.t === 'add' || op.t === 'rep') && op.n === i) ? 'hl-add' : '';
        return ops.some((op) => (op.t === 'del' || op.t === 'rep') && op.o === i) ? 'hl-del' : '';
      };
      const posHtml = segs && segs.length
        ? segs.map((s, i) => {
          const c = markOf(i);
          return c ? `<mark class="${c}">${esc(s)}</mark>` : `<span>${esc(s)}</span>`;
        }).join('<i class="seg-sep">，</i>')
        : esc(round.pos);
      return `<div class="cmp-card ${isNew ? 'new' : 'old'}">
        <div class="cmp-cover">${cover}<span class="cmp-badge">R${round.n} · ${round.status === 'final' ? '★ 最终定稿' : '快照'} · ${esc(timeAgo(round.created_at))}</span></div>
        <div class="cmp-body">
          <div class="cmp-title"><b>R${round.n} ${isNew ? '本轮' : '上一轮'}</b><span>${esc(round.note)}</span></div>
          <div class="cmp-text">${posHtml}</div>
          <div class="cmp-line"><b>负向</b>${esc(round.neg)}</div>
          <div class="cmp-line"><b>参数</b>${esc(round.paramsText)}</div>
          ${isNew ? `<button class="cmp-pick-btn ${round.status === 'final' ? 'on is-final' : ''}" data-pick-final="${round.id}" ${round.status === 'final' ? 'disabled' : ''}>${round.status === 'final' ? '★ 已是最终定稿' : '选为最终定稿'}</button>` : ''}
        </div>
      </div>`;
    };

    $('#compareGrid').innerHTML = side(prev, false) + side(r, true);
    $('#compareDiff').innerHTML = `<div class="cmp-sum">${esc(d.summary)}</div><div class="diff-items">${diffItemsHTML(d)}</div>`;
    $('#compareMask').hidden = false;
  }

/* v0.7.2 模块化：以下顶层副作用（事件注册 / 订阅 / DOM 初始化）集中在 initCapture()。
   模块之间存在循环引用，入口会在全部模块求值完成后按原顺序调用各 init*，避免访问尚未初始化的 const（TDZ）。 */
export function initCapture() {
  if (btnCollectEl) btnCollectEl.addEventListener('click', () => { openCollectPool(); });
  if (collectMaskEl) {
    collectMaskEl.addEventListener('click', (e) => {
      const clr = e.target.closest('[data-collect-clear]');
      if (clr) {
        const parts = String(clr.getAttribute('data-collect-clear') || '').split(':');
        collectClear(parts[0], Number(parts[1]));
        return;
      }
      const act = e.target.closest('[data-collect-act]');
      if (act && act.getAttribute('data-collect-act') === 'finish') collectToggleFinish();
    });
  }
  if (collectLinkEl) {
    collectLinkEl.addEventListener('input', (e) => {
      collect.link = e.target.value;
      collectSyncLinkUI();
    });
  }
  if (collectSubmitEl) collectSubmitEl.addEventListener('click', () => { collectHandoffToCapture(); });
  if (PV.onCollectClipboard) PV.onCollectClipboard((p) => handleCollectClipboard(p));
  $('#capFolder').addEventListener('change', (e) => {
    if (e.target.value !== '__new__') { lastCapFolder = e.target.value; return; }
    const list = folderList();
    const back = lastCapFolder || list[0] || UNCLASSIFIED;
    fillFolderSelect(e.target, back);
    openNewFolderDialog((val) => {
      const fs = $('#capFolder');
      if (fs) { fillFolderSelect(fs, val); lastCapFolder = val; }
    });
  });
  $$('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.close)));
  // v0.8.5：所有弹窗「点窗口外空白不关闭、抖动 5 秒」统一由【弹窗防意外退出】模块（modal-guard.js）接管，
  // 这里不再给 .modal-mask 绑定点击关闭；退出弹窗只走 ✕ / 取消·完成 等 data-close 按钮与 Esc（shell.js）。
  bindPoolScope('cap');
  bindPoolScope('edit');
  $('#capOutPick').addEventListener('click', () => capPickFiles('out', 'cap'));
  $('#capOutClip').addEventListener('click', () => capAddClip('out', 'cap'));
  $('#capPick').addEventListener('click', () => capPickFiles('ref', 'cap'));
  $('#capClip').addEventListener('click', () => capAddClip('ref', 'cap'));
  $('#edOutPick').addEventListener('click', () => capPickFiles('out', 'edit'));
  $('#edOutClip').addEventListener('click', () => capAddClip('out', 'edit'));
  $('#edPick').addEventListener('click', () => capPickFiles('ref', 'edit'));
  $('#edClip').addEventListener('click', () => capAddClip('ref', 'edit'));
  /* ---------- 编辑轮次弹窗：事件 ---------- */
  $('#editMask').addEventListener('change', (e) => {
    if (e.target.id === 'edFolder') {
      if (e.target.value === '__new__') {
        const l = lineById(ed.lineId);
        const back = (l && l.folder) || UNCLASSIFIED;
        fillFolderSelect(e.target, back);
        openNewFolderDialog((val) => {
          const es = $('#edFolder');
          if (es) fillFolderSelect(es, val);
        });
      }
      return;
    }
    if (e.target.id !== 'edToolSel') return;
    const tool = e.target.value;
    if (!TOOLS[tool]) return;
    ed.tool = tool;
    const l = lineById(ed.lineId), r = roundById(ed.roundId);
    if (l && r) renderEditCallbar(l, r);
  });
  /* v0.3.10 标签栏 + 关键词提取：编辑弹窗（ed）与快速捕获（cap）绑定同一套交互
     （分析按钮展开/收起；重新分析 / Ctrl+Enter 重算；切提取程度或分析项即时重算；改正面提示词标过期） */
  bindTagScope('ed');
  bindTagScope('cap');
  if (capTitleSmartBtn) capTitleSmartBtn.addEventListener('click', () => { smartFillTitle('cap'); });
  if (edTitleSmartBtn) edTitleSmartBtn.addEventListener('click', () => { smartFillTitle('ed'); });
  $('#editMask').addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    // 保存 / 回滚 / 定稿进行中：忽略其它会改动数据的按钮，防止连点造成重复轮次
    if (editBusy && act !== 'copy-pos' && act !== 'copy-neg' && act !== 'copy-params') return;
    const l = lineById(ed.lineId), r = roundById(ed.roundId);
    if (!l || !r) return;
    switch (act) {
      case 'tag-del': {
        // v0.3.10：上方标签栏的 ✕ 移除（编辑弹窗 / 快速捕获共用同一份渲染）
        delTag('ed', el.dataset.tag);
        break;
      }
      case 'kw-add': {
        // v0.3.10：点面板里的关键词字段 → 未加则加进上方标签栏；已在标签栏再点一次则移除（≤8 字 · 去重 · 数量不限）
        toggleKwTag('ed', el.dataset.kw);
        break;
      }
      case 'ed-pick-round': {
        if (el.dataset.id === ed.roundId) break;
        const nr = roundById(el.dataset.id);
        if (!nr) break;
        const wasDirty = isEditDirty();
        state.lineId = l.id;
        state.roundId = nr.id;
        state.detailOutIdx = 0;
        renderAll(); // 右侧背景详情也跟着选中这个版本
        loadEditRound(nr);
        loadEditMeta(lineById(l.id) || l); // 未保存的归属改动一并放弃，回显已保存值
        toast(wasDirty ? `已切到 R${nr.n}（未保存的改动已放弃）` : `已切到 R${nr.n}`);
        break;
      }
      case 'ed-compare':
        openCompare();
        break;
      case 'ed-to-splitter': {
        const txt = editVal('#edMPos');
        if (!txt.trim()) { toast('正向提示词是空的，先写点内容再送去拆解'); $('#edMPos').focus(); break; }
        startSplitterWithText(txt);
        break;
      }
      case 'ed-rollback': {
        __set_editBusy(true);
        try {
          const res = await PV.roundRollback(r.id);
          if (res && res.roundId) {
            setDB(res.db);
            if (res.roundId === r.id) { toast(`R${r.n} 已经是最新一版，不需要回滚`); break; }
            state.roundId = res.roundId;
            state.detailOutIdx = 0;
            renderAll({ forceTop: true });
            const nr = roundById(res.roundId);
            if (nr) loadEditRound(nr);
            toast(nr ? `已回滚到 R${r.n} 的内容，生成新轮次 R${nr.n}（历史保留）` : `已回滚到 R${r.n} 的内容`);
          }
        } finally {
          __set_editBusy(false);
        }
        break;
      }
      case 'ed-final': {
        __set_editBusy(true);
        try {
          setDB(await PV.roundFinal(r.id));
          renderAll();
          loadEditRound(roundById(r.id) || r);
          toast(`已把 R${r.n} 设为最终定稿`);
        } finally {
          __set_editBusy(false);
        }
        break;
      }
      case 'copy-pack': {
        const tool = $('#edToolSel') ? $('#edToolSel').value : ed.tool;
        await copyPackAs(r, TOOLS[tool] ? tool : ed.tool, editOverride());
        break;
      }
      case 'copy-pos':
        await PV.copy(filledText(editVal('#edMPos'), l.vars));
        toast('已复制正向词（按当前编辑内容）');
        break;
      case 'copy-neg':
        await PV.copy(filledText(editVal('#edMNeg'), l.vars));
        toast('已复制负向词（按当前编辑内容）');
        break;
      case 'copy-params':
        await PV.copy(editVal('#edMParams').trim());
        toast('已复制参数串（按当前编辑内容）');
        break;
      case 'start-queue': {
        const tool = $('#edToolSel') ? $('#edToolSel').value : ed.tool;
        await startQueue(r, TOOLS[tool] ? tool : ed.tool, editOverride());
        break;
      }
      case 'comfy': {
        const res = await PV.exportComfy(r.id);
        if (res) toast('ComfyUI 工作流 JSON 已按已保存版本导出并复制到剪贴板');
        break;
      }
    }
  });
  $('#capSave').addEventListener('click', async () => {
    if (capBusy) return;
    const outIds = state.capOutAssets.slice();
    const poolIds = state.capAssets.slice();
    const pos = $('#capPos').value.trim();
    if (!pos) { toast('先粘贴正向提示词'); $('#capPos').focus(); return; }
    // v0.4.3：标题必填；为空时窗口抖动 + 标题框底色闪灰 5 次
    const title = $('#capTitle').value.trim();
    if (!title) {
      shakeCapModal('标题不能为空：请先填写标题');
      flashCapTitle();
      $('#capTitle').focus();
      return;
    }
    const srcRes = normalizeSourceUrl($('#capMSource').value);
    if (!srcRes.ok) { toast(srcRes.error); $('#capMSource').focus(); return; }
    const payload = {
      title, pos, neg: $('#capNeg').value.trim(),
      model: $('#capModel').value, folder: (() => { const v = $('#capFolder').value; return v && v !== '__new__' ? v : UNCLASSIFIED; })(),
      assetIds: poolIds, outputIds: outIds, tags: cap.tags.slice(),
      extraText: extraTextJoin(extraTextBoxValues('cap')), extraFiles: state.capExtraFiles.slice(),
      sourceUrl: srcRes.url,
    };
    const editId = state.capEditId;
    capBusy = true;
    try {
      if (editId) {
        // v0.3.2：不在 await 之前清 capEditId —— 否则保存失败后重点一次「保存修改」会走新增分支，重复建一条暂存
        setDB(await PV.inboxUpdate(editId, payload));
        setCapMode(null);
        closeModal('captureMask');
        state.view = 'inbox'; state.folder = null; state.tag = null;
        renderAll({ forceTop: true });
        toast('已保存修改（仍是同一条暂存，没有新增记录）');
        return;
      }
      setDB(await PV.inboxAdd(payload));
      if (collect.handoff) clearCollectState(); // v0.4.5：快捷收录带入的内容已成功存入草稿，清空盒子池
      closeModal('captureMask');
      state.view = 'inbox'; state.folder = null; state.tag = null;
      renderAll({ forceTop: true });
      const parts = [];
      if (outIds.length) parts.push(`成品图 ${outIds.length} 张`);
      if (poolIds.length) parts.push(poolIds.length === 1 ? '编辑图 1 张' : `编辑图 1 张 + 参考图 ${poolIds.length - 1} 张`);
      toast(parts.length ? `已存入草稿 · 附 ${parts.join(' · ')}` : '已存入草稿（已写入 data.json，重启不丢）');
    } catch (err) {
      toast('保存失败：' + ((err && err.message) || '请稍后重试，内容还在输入框里'));
    } finally {
      capBusy = false;
    }
  });
}
