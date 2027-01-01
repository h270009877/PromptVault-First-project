// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 主界面 · browsing.js
 * 搜索、筛选器、批量操作、删除确认、详情区事件与变量 chips。
 * 由原 src/renderer/app.js（单文件 IIFE）按功能拆出的原生 ES Module，无需打包器。
 * 顶层声明均为模块级绑定；跨模块只读引用走 ESM live binding，跨模块重新赋值走本模块导出的 __set_* 函数。
 * 本文件由拆分脚本保留原始语句与注释（仅补充 export / setter / import）。
 */
import { $, $$, DB, PV, curLine, curRound, currentList, esc, filledText, index, latestRound, lineById, multiOn, multiSel, pendingVars, pvErrInfo, roundById, roundsOf, setDB, showPvError, startSplitterWithText, state, toast, toastTimer, toolFor, trashList } from './core.js';
import { CARD_MENU_ACT, appendGalleryPage, cardMenuFor, closeCardMenu, doLineAction, finalizeLine, multiIds, paintMulti, parseTagInput, renderAll, resetMulti, selectLine, setMulti, toggleCardMenu, togglePick, updateCallbar } from './gallery.js';
import { UNCLASSIFIED, folderList, folderNameErr, normLabel, openDialog, tagNameErr } from './dialogs.js';
import { copyPackAs, currentPreviewAsset, openEditModal, openSourceUrl } from './editor.js';
import { doExportPack, doShare, openLightbox, startQueue } from './media.js';
import { openCaptureEdit, openCompare } from './capture.js';
import { hideTimer } from './shell.js';
import { openSettingsTab } from './sync.js';
import { __set_toastTimer } from './core.js';
import { __set_hideTimer } from './shell.js';

export const PLACEHOLDER = {
    kw: '搜素材包：正负向词、标题、标签、模型，例如：水壶 拉丝',
    sem: '用一句话描述你要的画面，例如：白底 高级感 不锈钢小家电',
    fz: '模糊搜：记不全也能搜，字按顺序出现就算命中，例如：不锈电水壶 拉丝',
  };
  export const MODE_TIP = {
    kw: '在标题、正负向词、变量与标签中精确匹配（多词为“且”）',
    sem: '语义召回：自动同义扩展 水壶 = 电水壶 = kettle，按命中程度排序',
    fz: '模糊匹配：每个词的字按先后顺序出现在同一段文字里就算命中（中间漏字也行），按相关度排序',
  };
  export const searchInput = $('#search');
  export let searchTimer = null;

  /* ---------- v0.4 筛选条（工具 / 比例 / 时间） ---------- */
  export function applyFilterFromUI() {
    state.filters = { tool: $('#fltTool').value, ar: $('#fltAr').value, time: $('#fltTime').value };
    multiSel.clear();
    renderAll({ forceTop: true });
  }

  export function openHotkeys() { openSettingsTab('hotkey'); }

  /* ---------- 画廊 ---------- */
  export let galleryBusy = false; // v0.3.10：卡片「最终定稿」落盘期间互斥，连点不会重复提交

  /* ---------- 删除确认弹窗（防误删：必须输入「删除」两个字，默认焦点在取消） ---------- */
  export const delState = { mode: 'trash', lineId: null, trashId: null, lineIds: [] };
  export const DEL_MODES = {
    trash: {
      heading: '删除这条素材包？', sub: '先放进回收站 · 之后还能恢复',
      btn: '移入回收站',
      warn: (c) => `删除的是<b>整条素材包</b>（含 ${c.rounds} 轮的全部提示词与槽位记录），会先移进侧边栏「回收站」，可随时恢复；库里的图片副本也跟着先保留。`,
    },
    batch: {
      heading: '删除所选的素材包？', sub: '先放进回收站 · 之后还能恢复',
      btn: '全部移入回收站',
      warn: (c) => `将把所选的 <b>${c.count} 条素材包</b>（共 ${c.rounds} 轮）一起移进侧边栏「回收站」，可随时恢复；库里的图片副本也跟着先保留。`,
    },
    purge: {
      heading: '彻底删除这条回收站记录？', sub: '不可恢复',
      btn: '彻底删除',
      warn: (c) => `将<b>彻底删除</b>「${c.title}」的全部记录（${c.rounds} 轮），不可恢复；同时清理<b>库里</b>不再被其他项目用到的图片副本。你电脑里导入前的原处文件不会被动。`,
    },
    empty: {
      heading: '清空回收站？', sub: '不可恢复',
      btn: '清空回收站',
      warn: (c) => `回收站里共 <b>${c.count} 条</b>，清空后全部不可恢复；同时清理<b>库里</b>不再被引用的图片副本。你电脑里导入前的原处文件不会被动。`,
    },
  };
  export function openDelDialog(cfg) {
    let title = '', rounds = 0, folder = '';
    let batch = [];
    if (cfg.mode === 'trash') {
      const l = lineById(cfg.lineId);
      if (!l) return;
      delState.lineId = l.id;
      title = l.title || '未命名';
      rounds = roundsOf(l.id).length;
      folder = l.folder || '未分类';
    } else if (cfg.mode === 'batch') {
      batch = (cfg.lineIds || []).map((id) => lineById(id)).filter(Boolean);
      if (!batch.length) return;
      rounds = batch.reduce((s, l) => s + roundsOf(l.id).length, 0);
    } else if (cfg.mode === 'purge') {
      title = cfg.title || '未命名';
      rounds = cfg.rounds || 0;
    }
    delState.mode = cfg.mode;
    delState.trashId = cfg.trashId || null;
    delState.lineIds = cfg.mode === 'batch' ? batch.map((l) => l.id) : [];
    const count = cfg.mode === 'batch' ? batch.length : trashList().length;
    const m = DEL_MODES[cfg.mode];
    $('#delHeading').textContent = cfg.mode === 'batch' ? `删除所选的 ${batch.length} 条素材包？` : m.heading;
    $('#delSub').textContent = m.sub;
    $('#delConfirmBtn').textContent = m.btn;
    if (cfg.mode === 'empty') {
      $('#delTarget').innerHTML = `<b>回收站里共 ${count} 条记录</b><span>删除后不可恢复</span>`;
    } else if (cfg.mode === 'batch') {
      const names = batch.slice(0, 2).map((l) => l.title || '未命名').join('、') + (batch.length > 2 ? ' 等' : '');
      $('#delTarget').innerHTML = `<b>已选 ${batch.length} 条素材包</b><span>共 ${rounds} 轮 · ${esc(names)}</span>`;
    } else {
      $('#delTarget').innerHTML = `<b>${esc(title)}</b><span>${rounds} 轮${folder ? ' · ' + esc(folder) : ''}</span>`;
    }
    $('#delWarn').innerHTML = m.warn({ title: esc(title), rounds, count });
    $('#delConfirmInput').value = '';
    $('#delConfirmBtn').disabled = true;
    $('#delMask').hidden = false;
    // v0.2.24 修复：同步把焦点放到「取消」。原来用 setTimeout(30ms)，窗口在后台时定时器会被节流，
    // 键盘回车可能落在还在默认焦点的删除按钮上（与 v0.2.23 通用确认弹窗的修法保持一致）
    try { const b = $('#delCancel'); if (b) b.focus(); } catch (_) {}
  }
  export function closeDelDialog() {
    $('#delMask').hidden = true;
    const inp = $('#delConfirmInput');
    if (inp) inp.value = '';
    const btn = $('#delConfirmBtn');
    if (btn) btn.disabled = true;
  }
  export let delBusy = false; // v0.2.24：删除确认的异步落盘期间锁住，连点 / 回车连发不会重复提交
  export async function confirmDel() {
    if (delBusy) return;
    if ($('#delConfirmInput').value.trim() !== '删除') { toast('请输入「删除」两个字再确认'); return; }
    const mode = delState.mode;
    delBusy = true;
    try {
    if (mode === 'trash') {
      const l = lineById(delState.lineId);
      if (!l) { closeDelDialog(); return; }
      const title = l.title || '未命名';
      const n = roundsOf(l.id).length;
      setDB(await PV.lineDelete(l.id));
      if (state.lineId === l.id) { state.lineId = null; state.roundId = null; }
      closeDelDialog();
      renderAll({ forceTop: true });
      toast(`已把「${title}」（${n} 轮）移入回收站 · 可在侧边栏「回收站」恢复`);
      return;
    }
    if (mode === 'batch') {
      const ids = delState.lineIds.filter((id) => lineById(id));
      if (!ids.length) { closeDelDialog(); renderAll(); return; }
      const rounds = ids.reduce((s, id) => s + roundsOf(id).length, 0);
      const res = await PV.linesDelete(ids);
      if (res) setDB(res);
      if (ids.includes(state.lineId)) { state.lineId = null; state.roundId = null; }
      resetMulti();
      closeDelDialog();
      renderAll({ forceTop: true });
      toast(`已把所选的 ${ids.length} 条素材包（共 ${rounds} 轮）移入回收站 · 可在侧边栏「回收站」恢复`);
      return;
    }
    if (mode === 'purge') {
      const t = trashList().find((x) => x.id === delState.trashId);
      const title = (t && t.line && t.line.title) || '未命名';
      const res = await PV.trashPurge(delState.trashId);
      if (res && res.db) setDB(res.db);
      closeDelDialog();
      renderAll({ forceTop: true });
      toast(`已彻底删除「${title}」· 清理库内图片 ${(res && res.removedAssets) || 0} 张（原处文件未动）`);
      return;
    }
    if (mode === 'empty') {
      const res = await PV.trashEmpty();
      if (res && res.db) setDB(res.db);
      closeDelDialog();
      renderAll({ forceTop: true });
      toast(`已清空回收站 · 清理库内图片 ${(res && res.removedAssets) || 0} 张（原处文件未动）`);
    }
    } catch (err) {
      toast('删除失败：' + ((err && err.message) || err));
    } finally {
      delBusy = false;
    }
  }

  /* ---------- 详情面板（事件委托） ---------- */
  export const detail = $('#detail');

  export let detailBusy = false; // 详情操作互斥：连点「回滚 / 最终定稿 / 分享」不会重复提交

  // 变量输入：本地先改 + 记「待保存快照」防抖落盘；失焦 / 关闭窗口前立即冲盘
  export const varTimers = new Map();
  export function flushVarSave(lineId) {
    const t = varTimers.get(lineId);
    if (t) clearTimeout(t);
    varTimers.delete(lineId);
    const snapshot = pendingVars.get(lineId);
    if (!snapshot) return Promise.resolve();
    return PV.lineVars(lineId, snapshot).then(() => {
      if (pendingVars.get(lineId) !== snapshot) return; // 期间又改过：等下一次保存
      pendingVars.delete(lineId);
      const l = lineById(lineId);
      if (l) {
        l.vars = Object.assign({}, l.vars || {}, snapshot);
        index().hayMap.delete(lineId);
      }
    }).catch((err) => {
      if (pendingVars.get(lineId) !== snapshot) return;
      const info = pvErrInfo(err);
      if (info.code === 'damaged') {
        // 包正文损坏/丢失：重试也不会成功，还可能让用户以为已保存；不再自动重试
        toast('这个素材包的正文文件损坏或丢失了，变量暂时不能保存（原文件已保留）', { ms: 7000 });
        return;
      }
      toast('变量还没存上，稍后会自动重试（' + info.message + '）', { ms: 5000 });
      if (!varTimers.has(lineId)) varTimers.set(lineId, setTimeout(() => { varTimers.delete(lineId); flushVarSave(lineId); }, 1500));
    });
  }
  export function scheduleVarSave(lineId) {
    const prev = varTimers.get(lineId);
    if (prev) clearTimeout(prev);
    varTimers.set(lineId, setTimeout(() => { varTimers.delete(lineId); flushVarSave(lineId); }, 420));
  }

/* ---- 跨模块写入入口：ESM 导入绑定只读，其它模块通过这些函数回写本模块的 live binding ---- */
/** @param {any} v */
export function __set_galleryBusy(v) { galleryBusy = v; }

/* v0.7.2 模块化：以下顶层副作用（事件注册 / 订阅 / DOM 初始化）集中在 initBrowsing()。
   模块之间存在循环引用，入口会在全部模块求值完成后按原顺序调用各 init*，避免访问尚未初始化的 const（TDZ）。 */
export function initBrowsing() {
  searchInput.addEventListener('input', () => {
    const val = searchInput.value;
    clearTimeout(searchTimer);
    if (!val.trim()) {
      state.query = val;
      multiSel.clear();
      renderAll();
      return;
    }
    // 连续打字时合并成一次渲染，避免每个按键都重绘整页
    searchTimer = setTimeout(() => {
      searchTimer = null;
      state.query = val;
      multiSel.clear();
      renderAll();
    }, 120);
  });
  $('#modes').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    clearTimeout(searchTimer);
    searchTimer = null;
    state.query = searchInput.value;
    state.mode = btn.dataset.mode;
    multiSel.clear();
    $$('#modes button').forEach((b) => b.classList.toggle('on', b === btn));
    searchInput.placeholder = PLACEHOLDER[state.mode];
    $('#modeTip').textContent = MODE_TIP[state.mode];
    renderAll();
  });
  $('#sortSeg').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    state.sort = btn.dataset.sort;
    $$('#sortSeg button').forEach((b) => b.classList.toggle('on', b === btn));
    renderAll();
  });
  /* ---------- v0.3.1 多选工具栏（多选 / 全选 / 清空 / 删除所选 / 完成） ---------- */
  $('#btnMulti').addEventListener('click', () => setMulti(!multiOn));
  $('#multiDone').addEventListener('click', () => setMulti(false));
  $('#multiClear').addEventListener('click', () => { multiSel.clear(); paintMulti(); });
  $('#multiAll').addEventListener('click', () => {
    // v0.3.7：全选只针对当前画面已渲染出来的列表（currentList），与 paintMulti 的「全选/取消全选」判断口径一致
    const list = currentList;
    if (!list.length) return;
    const allSel = list.every((l) => multiSel.has(l.id));
    if (allSel) list.forEach((l) => multiSel.delete(l.id));
    else list.forEach((l) => multiSel.add(l.id));
    paintMulti();
  });
  $('#multiDelBtn').addEventListener('click', () => {
    const ids = Array.from(multiSel).filter((id) => lineById(id));
    if (!ids.length) { toast('先勾选要删除的素材包'); return; }
    openDelDialog({ mode: 'batch', lineIds: ids });
  });
  ['#fltTool', '#fltAr', '#fltTime'].forEach((sel) => {
    const el = $(sel);
    if (el) el.addEventListener('change', applyFilterFromUI);
  });
  $('#fltReset').addEventListener('click', () => {
    state.filters = { tool: '', ar: '', time: '' };
    multiSel.clear();
    renderAll({ forceTop: true });
  });
  /* ---------- v0.4 多选批量操作：打标签 / 移文件夹 / 设定稿 / 复制提示词 ---------- */
  $('#multiTagBtn').addEventListener('click', () => {
    const ids = multiIds();
    if (!ids.length) { toast('先勾选要打标签的素材包'); return; }
    openDialog({
      title: '给所选素材包加标签',
      sub: `共 ${ids.length} 条 · 新标签追加到各自原有标签后面，原有标签保留`,
      hint: '多个标签用空格或逗号分开，每个不超过 8 个字；已存在的标签不会重复加',
      inputLabel: '要加上的标签', max: 80, placeholder: '例如：暖光 厨房', okText: '全部加上',
      check: (val) => {
        const names = parseTagInput(val);
        if (!names.length) return { error: '至少填一个标签' };
        for (let i = 0; i < names.length; i++) { const err = tagNameErr(names[i]); if (err) return { error: `「${names[i]}」：${err}` }; }
        return null;
      },
      onOk: async (val) => {
        const names = parseTagInput(val);
        let changed = 0, unchanged = 0; const fails = [];
        for (let i = 0; i < ids.length; i++) {
          const l = lineById(ids[i]);
          if (!l) continue;
          const orig = l.tags || [];
          const merged = orig.slice();
          names.forEach((n) => { if (!merged.includes(n)) merged.push(n); });
          if (merged.length === orig.length) { unchanged++; continue; }
          const res = await PV.lineMeta(l.id, { tags: merged });
          if (res && res.ok) { setDB(res.db); changed++; } else fails.push((res && res.error) || l.id);
        }
        renderAll();
        if (fails.length) toast(`已给 ${changed} 条加上标签，${fails.length} 条失败：${fails[0]}`);
        else if (!changed) toast('所选素材包本来就有这些标签，没有变化');
        else toast(`已给 ${changed} 条素材包加上标签：${names.join('、')}${unchanged ? `（${unchanged} 条本来就有）` : ''}`);
        return {};
      },
    });
  });
  $('#multiFolderBtn').addEventListener('click', () => {
    const ids = multiIds();
    if (!ids.length) { toast('先勾选要移动的素材包'); return; }
    const folders = folderList();
    const hint = folders.length
      ? `已有文件夹：${folders.join('、')}；点输入框可直接挑，填「${UNCLASSIFIED}」可移出文件夹，填新名字会自动新建`
      : `还没有文件夹，直接填一个新名字（1–16 个字）就会新建；填「${UNCLASSIFIED}」可移出`;
    openDialog({
      title: '把所选素材包移到文件夹',
      sub: `共 ${ids.length} 条 · 只改归属文件夹，不动提示词和图片`,
      hint, inputLabel: '目标文件夹名称（1–16 个字）', max: 16, placeholder: '例如：小家电 · 详情页', okText: '全部移过去',
      suggest: folders.concat([UNCLASSIFIED]), suggestNew: '+ 新建分类…',
      check: (val) => {
        const n = normLabel(val) || UNCLASSIFIED;
        if (n === UNCLASSIFIED) return null;
        const err = folderNameErr(n);
        return err ? { error: err } : null;
      },
      onOk: async (val) => {
        const target = normLabel(val) || UNCLASSIFIED;
        let changed = 0, same = 0; const fails = [];
        for (let i = 0; i < ids.length; i++) {
          const l = lineById(ids[i]);
          if (!l) continue;
          if ((l.folder || UNCLASSIFIED) === target) { same++; continue; }
          const res = await PV.lineMeta(l.id, { folder: target });
          if (res && res.ok) { setDB(res.db); changed++; } else fails.push((res && res.error) || l.id);
        }
        multiSel.clear(); // 移动后条目可能离开当前文件夹视图，勾选一并清空
        renderAll();
        if (fails.length) toast(`已移动 ${changed} 条，${fails.length} 条失败：${fails[0]}`);
        else if (!changed) toast(same ? `所选素材包本来就在「${target}」里` : '没有可移动的素材包');
        else toast(`已把 ${changed} 条素材包移到「${target}」${same ? `（${same} 条本来就在）` : ''}`);
        return {};
      },
    });
  });
  $('#multiFinalBtn').addEventListener('click', async () => {
    const ids = multiIds();
    if (!ids.length) { toast('先勾选要设为最终定稿的素材包'); return; }
    if (galleryBusy) return;
    galleryBusy = true;
    try {
      let done = 0, skipped = 0, noRound = 0; const fails = [];
      for (let i = 0; i < ids.length; i++) {
        const l = lineById(ids[i]);
        if (!l) continue;
        const latest = latestRound(l.id);
        if (!latest) { noRound++; continue; }
        const curFin = roundsOf(l.id).slice().reverse().find((r) => r.status === 'final');
        if (curFin && curFin.id === latest.id) { skipped++; continue; }
        try { setDB(await PV.roundFinal(latest.id)); done++; } catch (_) { fails.push(l.title || l.id); }
      }
      renderAll();
      const parts = [];
      if (done) parts.push(`已把 ${done} 条素材包的最新一轮设为最终定稿`);
      if (skipped) parts.push(`${skipped} 条本来就是最终定稿`);
      if (noRound) parts.push(`${noRound} 条还没有素材轮次`);
      if (fails.length) parts.push(`${fails.length} 条失败：${fails[0]}`);
      toast(parts.join('；') || '没有可设为最终定稿的素材包');
    } finally {
      galleryBusy = false;
    }
  });
  $('#multiCopyBtn').addEventListener('click', async () => {
    const ids = multiIds();
    if (!ids.length) { toast('先勾选要复制的素材包'); return; }
    const parts = [];
    ids.forEach((id) => {
      const l = lineById(id);
      const r = latestRound(id);
      if (!l || !r) return;
      const txt = filledText(r.pos, l.vars).trim();
      if (txt) parts.push(`【${l.title || '未命名'}】R${r.n}\n${txt}`);
    });
    if (!parts.length) { toast('所选的素材包还没有正向提示词可复制'); return; }
    await PV.copy(parts.join('\n\n'));
    toast(`已复制 ${parts.length} 条素材包的正向提示词（变量已按填充替换）`);
  });
  /* ---------- v0.4 卡片「⋯」菜单 / 快捷键速查弹窗 ---------- */
  $('#cardMenu').addEventListener('click', async (e) => {
    const item = e.target.closest('[data-menu]');
    if (!item || item.disabled) return;
    const id = cardMenuFor;
    const act = CARD_MENU_ACT[item.dataset.menu];
    closeCardMenu();
    if (!id || !act) return;
    await doLineAction(act, id);
  });
  document.addEventListener('pointerdown', (e) => {
    if (!cardMenuFor) return;
    const t = /** @type {Element} */ (e.target);
    if (t && t.closest && (t.closest('#cardMenu') || t.closest('[data-act="more-line"]'))) return;
    closeCardMenu();
  });
  $('#btnHotkeys').addEventListener('click', openHotkeys);
  $('#gallery').addEventListener('click', async (e) => {
    if (e.target.closest('[data-act="gallery-more"]')) { appendGalleryPage(); return; }
    // v0.3.10 卡片「定」标记 / 「定稿」按钮：把最新一轮设为定稿；多选模式下也能直接点（不切换勾选）
    const finEl = e.target.closest('[data-act="final-line"]');
    if (finEl) {
      e.stopPropagation();
      await finalizeLine(finEl.dataset.id);
      return;
    }
    // v0.4 卡片「⋯」更多操作菜单（编辑 / 收藏 / 复制提示词 / 复制整包 / 删除）
    const moreEl = e.target.closest('[data-act="more-line"]');
    if (moreEl) {
      e.stopPropagation();
      toggleCardMenu(moreEl);
      return;
    }
    if (multiOn) {
      const mcard = e.target.closest('.card');
      if (mcard) { e.stopPropagation(); togglePick(mcard.dataset.id); }
      return;
    }
    const actEl = e.target.closest('[data-act]');
    if (actEl) {
      e.stopPropagation();
      await doLineAction(actEl.dataset.act, actEl.dataset.id);
      return;
    }
    const card = e.target.closest('.card');
    if (!card) return;
    if (state.lineId === card.dataset.id) return;
    selectLine(card.dataset.id);
    renderAll({ forceTop: true });
  });
  // 画廊滚到接近底部时自动加载下一页（passive 不拖慢滚动）
  $('#gallery').addEventListener('scroll', () => {
    const g = $('#gallery');
    if (g.scrollTop + g.clientHeight >= g.scrollHeight - 320) appendGalleryPage();
  }, { passive: true });
  /* ---------- Inbox 列表 ---------- */
  $('#inboxList').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    if (b.dataset.act === 'ib-source') {
      const it = DB.inbox.find((x) => x.id === id);
      if (!it || !it.sourceUrl) { toast('这条暂存没有来源链接'); return; }
      await openSourceUrl(it.sourceUrl);
      return;
    }
    if (b.dataset.act === 'promote') {
      const res = await PV.inboxPromote(id);
      setDB(res.db);
      if (!res.lineId) { toast('该条已被处理'); return; }
      const promoted = (DB.rounds || []).find((x) => x.line_id === res.lineId) || {};
      const hasOut = !!(promoted.slots && promoted.slots.output);
      state.view = 'all'; state.folder = null; state.tag = null; state.query = ''; searchInput.value = '';
      selectLine(res.lineId);
      renderAll({ forceTop: true });
      toast(hasOut ? '已转为素材包（R1），成品图已就位，可直接调用' : '已转为素材包（R1），补一张成品图后即可调用');
    } else if (b.dataset.act === 'edit') {
      openCaptureEdit(id);
    } else if (b.dataset.act === 'drop') {
      setDB(await PV.inboxRemove(id));
      renderAll();
      toast('已从草稿丢弃');
    }
  });
  /* ---------- 回收站列表 ---------- */
  $('#trashList').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    if (b.dataset.act === 'trash-restore') {
      const res = await PV.trashRestore(id);
      if (res && res.db) setDB(res.db);
      if (!res || !res.lineId) { renderAll(); toast('该条已不在回收站'); return; }
      state.view = 'all'; state.folder = null; state.tag = null; state.query = ''; searchInput.value = '';
      selectLine(res.lineId);
      const restored = lineById(res.lineId);
      renderAll({ forceTop: true });
      toast(restored ? `已恢复「${restored.title}」（${roundsOf(restored.id).length} 轮）` : '已恢复');
      return;
    }
    if (b.dataset.act === 'trash-purge') {
      const t = trashList().find((x) => x.id === id);
      if (!t) { renderAll(); return; }
      openDelDialog({ mode: 'purge', trashId: id, title: (t.line && t.line.title) || '未命名', rounds: (t.rounds || []).length });
      return;
    }
    if (b.dataset.act === 'trash-empty') openDelDialog({ mode: 'empty' });
  });
  $('#delConfirmInput').addEventListener('input', (e) => {
    $('#delConfirmBtn').disabled = e.target.value.trim() !== '删除';
  });
  $('#delConfirmInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !$('#delConfirmBtn').disabled) { e.preventDefault(); confirmDel(); }
  });
  $('#delConfirmBtn').addEventListener('click', confirmDel);
  detail.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    e.stopPropagation();
    const act = el.dataset.act;
    const l = curLine(), r = curRound();
    if (!l || !r) return;
    if (detailBusy) return;
    detailBusy = true;
    try {
    switch (act) {
      case 'open-edit':
        openEditModal(l.id, r.id);
        break;
      case 'to-splitter': {
        const txt = String(r.pos || '');
        if (!txt.trim()) { toast('这一轮没有正向提示词可送去拆解'); break; }
        // 先打开这一轮的编辑弹窗作为回填目标，再临时隐藏并切到拆解台
        openEditModal(l.id, r.id);
        startSplitterWithText(txt);
        break;
      }
      case 'star-line': {
        const nv = !l.starred;
        setDB(await PV.lineStar(l.id, nv));
        renderAll();
        toast(nv ? `已收藏「${l.title}」` : '已取消收藏');
        break;
      }
      case 'pick-round':
        state.roundId = el.dataset.id;
        state.detailOutIdx = 0;
        renderAll();
        break;
      case 'd-tab':
        state.detailTab = el.dataset.tab === 'edit' ? 'edit' : 'out';
        renderAll();
        break;
      case 'd-out':
        state.detailOutIdx = Math.max(0, Number(el.dataset.idx) || 0);
        renderAll();
        break;
      case 'd-zoom':
        openLightbox();
        break;
      case 'd-saveas': {
        const a = currentPreviewAsset(r);
        if (!a) { toast('当前页签没有可另存的图'); break; }
        const res = await PV.assetSaveAs(a.id);
        if (res && res.ok) toast(`已另存大图：${res.path}`);
        else if (res && res.canceled) toast('已取消另存');
        else toast(`另存失败：${(res && res.error === 'missing') ? '库里的图片文件不在了' : ((res && res.error) || '未知原因')}`);
        break;
      }
      case 'd-reveal': {
        const a = currentPreviewAsset(r);
        if (!a) { toast('当前页签没有可定位的图'); break; }
        const ok = await PV.assetReveal(a.id);
        if (ok) toast(`已在资源管理器里定位：${a.name || '库里的图片'}`);
        else toast('库里这张图的文件不在了');
        break;
      }
      case 'open-extra': {
        const res = await PV.extraOpen(el.dataset.fid);
        if (res && res.ok) toast(`已用系统默认程序打开：${res.name || '补充文件'}`);
        else if (res && res.error === 'missing') toast('这个补充文件在库里的文件已丢失');
        else if (res && res.error === 'notfound') toast('找不到这个补充文件记录');
        else toast(`打不开这个文件：${(res && res.error) || '未知原因'}`);
        break;
      }
      case 'open-source': {
        const url = String(r.sourceUrl || '').trim();
        if (!url) { toast('这一轮没有来源链接'); break; }
        await openSourceUrl(url);
        break;
      }

      case 'copy-pack': {
        const tool = $('#toolSel') ? $('#toolSel').value : toolFor(l, r);
        await copyPackAs(r, tool, null);
        break;
      }
      case 'copy-pos': {
        const txt = filledText(r.pos, l.vars);
        if (!txt.trim()) { toast('这一轮没有正向提示词可复制'); break; }
        await PV.copy(txt); toast('已复制正向提示词（变量已按填充替换）'); break;
      }
      case 'copy-neg': {
        const txt = filledText(r.neg, l.vars);
        if (!txt.trim()) { toast('这一轮没有负向提示词可复制'); break; }
        await PV.copy(txt); toast('已复制负向提示词（变量已按填充替换）'); break;
      }
      case 'copy-params': {
        const txt = String(r.paramsText || '');
        if (!txt.trim()) { toast('这一轮没有参数可复制'); break; }
        await PV.copy(txt); toast('已复制参数串'); break;
      }
      case 'start-queue': await startQueue(); break;

      case 'comfy': {
        const res = await PV.exportComfy(r.id);
        if (res) toast('ComfyUI 工作流 JSON 已复制到剪贴板，并保存到 exports 目录');
        break;
      }

      case 'compare': openCompare(); break;

      case 'set-final': {
        setDB(await PV.roundFinal(r.id));
        renderAll();
        toast(`已把 R${r.n} 设为最终定稿`);
        break;
      }
      case 'rollback': {
        const res = await PV.roundRollback(r.id);
        if (res && res.roundId) {
          setDB(res.db);
          if (res.roundId === r.id) { toast(`R${r.n} 已经是最新一版，不需要回滚`); break; }
          state.roundId = res.roundId;
          state.detailOutIdx = 0;
          renderAll({ forceTop: true });
          const nr = roundById(res.roundId);
          toast(nr ? `已回滚到 R${r.n} 的内容，生成新轮次 R${nr.n}（历史保留）` : `已回滚到 R${r.n} 的内容`);
        }
        break;
      }
      case 'verdict': {
        setDB(await PV.roundVerdict(r.id, el.dataset.v));
        renderAll();
        const nr = roundById(r.id);
        toast(nr && nr.verdict === 'up' ? '已标记：这轮改动有效 ↑' : nr && nr.verdict === 'down' ? '已标记：这轮改动无效 ↓' : '已取消标记');
        break;
      }
      case 'share': await doShare(); break;
      case 'export-pack': await doExportPack(); break;
      case 'open-similar': {
        const sid = el.dataset.id;
        if (!sid || !lineById(sid)) { toast('这条素材包已不存在'); break; }
        selectLine(sid);
        renderAll({ forceTop: true });
        break;
      }
    }
    } catch (err) {
      showPvError(err);
    } finally { detailBusy = false; }
  });
  detail.addEventListener('change', (e) => {
    if (e.target.id === 'toolSel') {
      const l = curLine();
      if (!l) return;
      state.toolForLine[l.id] = e.target.value;
      updateCallbar();
    }
  });
  detail.addEventListener('input', (e) => {
    const inp = e.target.closest('.var-input');
    if (!inp) return;
    const l = curLine(), r = curRound();
    if (!l || !r) return;
    const name = inp.dataset.var;
    if (!name) return;
    if (!l.vars) l.vars = {};
    l.vars[name] = inp.value;
    pendingVars.set(l.id, Object.assign({}, l.vars));
    index().hayMap.delete(l.id); // 搜索关键词缓存里含变量值，改了要失效
    const cnt = detail.querySelector('.vars-count');
    if (cnt) {
      const inputs = $$('.var-input', detail);
      cnt.textContent = `已填 ${inputs.filter((x) => x.value.trim()).length}/${inputs.length}`;
    }
    scheduleVarSave(l.id);
  });
  // 「变量填充」折叠状态在本次会话内记住（重新渲染时保持展开 / 收起）
  detail.addEventListener('toggle', (e) => {
    if (e.target && e.target.classList && e.target.classList.contains('vars')) state.varsOpen = !!e.target.open;
  }, true);
  detail.addEventListener('change', (e) => {
    const inp = e.target.closest('.var-input');
    if (!inp) return;
    const l = curLine();
    if (l) flushVarSave(l.id);
  });
  window.addEventListener('beforeunload', () => {
    // 退出前清掉挂起定时器，避免窗口销毁后回调再去碰 DOM / IPC
    clearTimeout(searchTimer); searchTimer = null;
    clearTimeout(toastTimer); __set_toastTimer(null);
    clearTimeout(hideTimer); __set_hideTimer(null);
    varTimers.forEach((t) => clearTimeout(t));
    varTimers.clear();
    // v0.5.0：关窗 / 退出前用同步 IPC 把还没落盘的变量真正写完（异步 invoke 在页面销毁时可能来不及完成）
    if (pendingVars.size && typeof PV.flushVarsSync === 'function') {
      const items = [];
      pendingVars.forEach((vars, lineId) => { items.push({ lineId, vars }); });
      let res = null;
      try { res = PV.flushVarsSync(items); } catch (_) { res = null; }
      if (res && res.ok) pendingVars.clear();
      else console.error('[pv] 退出前变量未能保存：', res && res.error);
    }
  });
}
