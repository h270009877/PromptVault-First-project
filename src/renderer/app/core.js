// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 主界面 · core.js
 * 基础状态与公共工具：DOM 查询、工具元数据、素材库索引、toast、渲染层与拆解台浮窗的桥接。
 * 由原 src/renderer/app.js（单文件 IIFE）按功能拆出的原生 ES Module，无需打包器。
 * 顶层声明均为模块级绑定；跨模块只读引用走 ESM live binding，跨模块重新赋值走本模块导出的 __set_* 函数。
 * 本文件由拆分脚本保留原始语句与注释（仅补充 export / setter / import）。
 */

/* 入口在 boot 前把 gallery.renderAll / media.hidePoolPreview 注入进来；默认空实现保证模块独立可加载。 */
/** @type {{ renderAll: (opts?: any) => void; hidePoolPreview: () => void }} */
export const coreHooks = { renderAll: () => {}, hidePoolPreview: () => {} };

export const PV = window.pv;
  /* v0.5.0：preload 把主进程的失败信封转成带 [PV:code] 前缀的 Error 抛过来；
     这里统一解析并给用户一句看得懂的提示（写盘失败 / 包正文损坏不冒充成功）。 */
  export function pvErrInfo(err) {
    const raw = (err && err.message) ? String(err.message) : String(err || '操作失败');
    const m = /^\[PV:([a-z0-9_-]+)\]\s*([\s\S]*)$/.exec(raw);
    if (m) return { code: m[1], message: m[2] || '操作失败' };
    return { code: '', message: raw };
  }
  export function showPvError(err) {
    const info = pvErrInfo(err);
    if (info.code === 'damaged') toast(info.message, { ms: 7000 });
    else if (info.code === 'persist') toast('没存上：' + info.message + '。刚才的改动还在本次运行里，请稍后再试一次', { ms: 7000 });
    else toast(info.message || '操作失败', { ms: 5000 });
    return info;
  }
  // 兜底：任何没被单独 catch 的 IPC 拒绝，至少让用户看到提示，而不是静默失败
  window.addEventListener('unhandledrejection', (ev) => {
    try {
      const reason = ev && ev.reason;
      if (reason && /^\[PV:/.test(String(reason.message || ''))) showPvError(reason);
    } catch (_) {}
  });
  export const $ = (s, r = document) => r.querySelector(s);
  export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  export const hasOwn = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
  export const KW = window.PVKeywords || null; // v0.3.3 标签关键词提取（本地 16 类词库，keywords.js）
  export const COLLECT = window.PVCollect || null; // v0.4.5 快捷收录纯函数（网址识别 / 剪贴板分类 / 文字池空位，collect-core.js）

  export const TOOLS = {
    doubao: { name: '豆包', chip: '豆包', hint: '整包合并成一段对话式描述（正负向 + 参数）' },
    gpt: { name: 'GPT/CODEX', chip: 'GPT', hint: '自然语言指令 + 参数说明' },
    jimeng: { name: '即梦', chip: '即梦', hint: '正向 / 负向 / 参数分开，可逐格粘贴' },
    liblib: { name: 'LIBLIB', chip: 'LIBLIB', hint: 'SD 格式：Prompt / Negative prompt / 参数行' },
    comfyui: { name: 'ComfyUI', chip: 'ComfyUI', hint: '导出工作流 JSON（自动复制，可直接粘贴进 ComfyUI 画布）' },
    sd: { name: 'SD', chip: 'SD', hint: 'SD WebUI 格式：Prompt / Negative prompt / 参数行' },
    mj: { name: 'MJ', chip: 'MJ', hint: '提示词 + 参数串，负向并入 --no' },
  };
  export const TOOL_ORDER = ['doubao', 'gpt', 'jimeng', 'liblib', 'comfyui', 'sd', 'mj'];
  export const toolName = (m) => (TOOLS[m] && TOOLS[m].name) || m || '未知工具';
  // 常用变量：提示词框里选中要替换的词 → 点变量按钮 → 替换成 {{变量}}
  export const COMMON_VARS = ['编辑图', '参考图', '图1', '图2', '图3', '图4', '图5', '图6', '图7', '图8'];
  export const varChipsHTML = () => `<span class="var-bar-label" title="先在提示词框里选中要替换的词，再点变量；没选中时在光标处插入">变量</span>${COMMON_VARS.map((n) => `<button type="button" class="var-chip" data-var="${n}" title="选中词后点击：替换成 {{${n}}}（未选中则插入到光标处）">${n}</button>`).join('')}`;

  // v0.3.11：同义词表与搜索打分抽到 search-core.js（纯函数，可在 Node 里单测；两种旧模式结果保持不变）
  export const SEARCH = window.PVSearch;

  /* ---------------- 全局状态 ---------------- */
  export let DB = { lines: [], rounds: [], inbox: [], trash: [], assets: [], shares: [], folders: [], paths: {} };
  export const trashList = () => (Array.isArray(DB.trash) ? DB.trash : []);
  export const state = {
    view: 'all', folder: null, tag: null, sort: 'recent', mode: 'kw', query: '',
    // v0.4 筛选条件：出图工具（最新一轮模型）/ 成图比例（最新一轮参数里的比例）/ 最近更新时间（7、30 天）
    filters: { tool: '', ar: '', time: '' },
    lineId: null, roundId: null, toolForLine: {}, queue: null, capAssets: [], capOutAssets: [], capExtraFiles: [], capTarget: 'out', capEditId: null,
    detailTab: 'out', detailOutIdx: 0, varsOpen: false,
  };
  // 编辑轮次弹窗的状态（与快速捕获的 state.capAssets 分开，互不影响）
  export const ed = { lineId: null, roundId: null, outIds: [], refIds: [], target: 'out', tool: 'jimeng', extraFiles: [], tags: [], kw: { open: false, done: false, level: 'std', stale: false, result: null } };
  // v0.3.10 快速捕获的标签 / 关键词提取状态（与编辑弹窗的 ed 同构：tags + kw，互不影响）
  export const cap = { tags: [], kw: { open: false, done: false, level: 'std', stale: false, result: null } };
  // v0.4.5 分组收集：剪贴板盒子池（只在内存里中转，不直接写盘；快速捕获存入 Inbox 成功后才清空）
  // out / ref 存剪贴板图片的 dataURL（每行 8 格，第 8 张起自动加行，最多各 8 行 64 张）；texts 固定 3 格：正向 / 负向 / 文字补充；link 对应「来源」
  export const collect = { out: [], ref: [], texts: [null, null, null], link: '', finished: false, handoff: false, busy: false, watching: false };
  export let editBusy = false; // 编辑弹窗里正在保存 / 回滚 / 最终定稿时锁住，防止连点生成重复轮次
  export const MAX_EXTRA = 200; // v0.7.0：补充文件不限数量（每行 4 格自动加行），这里只是兜底上限
  export const EXTRA_COLS = 4;  // v0.7.0：补充文件每行 4 格
  export const GALLERY_PAGE = 60; // 画廊每次只渲染这么多张卡片，滚到底再加载下一批（上万条也不卡）
  export let galleryShown = GALLERY_PAGE;
  export let galleryKey = '';
  /* v0.5.0 画廊 HTML 缓存：数据与筛选条件都没变时（例如只是点了另一张卡片、切详情页签），
     不再重新拼 60 张卡片的 HTML 并整块替换，避免不必要的布局/重排；DB 被 setDB 换成新对象即失效。 */
  export let galleryHtmlCache = null;
  export let multiOn = false;              // v0.3.1 多选模式：点卡片勾选 / 取消，批量移入回收站
  export const multiSel = new Set();       // 已勾选的素材包 id（跨分页保留）
  export let currentList = [];             // 当前画廊的素材包顺序（多选勾选时判断「全选」用，避免每点一下都重新过滤排序整库）
  export const appEl = $('#app');

  /* ---------------- 内嵌「提示词拆解」工具（同窗口 iframe · pvsplitter:// 本地协议） ---------------- */
  export const SPLITTER_URL = 'pvsplitter://app/index.html';
  export const SPLITTER_ORIGIN = 'pvsplitter://app';
  export const bodyWrap = document.querySelector('.body');
  export const splitterFrame = $('#splitterFrame');
  export const toolPane = $('#toolPane');
  export let splitterLoaded = false;
  export let splitterReady = false;
  export let splitterPending = null;   // 等 iframe 加载完再发的正向词
  export let splitterTarget = null;    // { lineId, roundId }：回填目标（打开着的编辑弹窗上下文）
  export let splitterEditHidden = false; // 进入拆解台前编辑弹窗是开着的，被临时隐藏
  export let splitterPrevView = 'all'; // 从哪个视图进的拆解台（回填后返回）
  export let capEditHidden = false;    // 打开快速捕获时临时藏起的编辑弹窗（关闭捕获后原样放回）
  export let capEditTarget = null;     // { lineId, roundId }：被临时藏起的编辑弹窗上下文

  export function ensureSplitterFrame() {
    if (splitterLoaded) return;
    splitterLoaded = true;
    splitterFrame.src = SPLITTER_URL;
  }
  export function flushSplitterPending() {
    if (!splitterReady || splitterPending == null) return;
    const text = splitterPending;
    splitterPending = null;
    try { splitterFrame.contentWindow.postMessage({ type: 'pv:load-text', text }, SPLITTER_ORIGIN); } catch (_) {}
  }
  export function postTextToSplitter(text) {
    ensureSplitterFrame();
    splitterPending = String(text == null ? '' : text);
    flushSplitterPending();
  }
  export function syncSplitterPane(active) {
    if (toolPane) toolPane.hidden = !active;
    if (bodyWrap) bodyWrap.classList.toggle('tool-open', active);
    const btn = $('#btnSplitter');
    if (btn) btn.classList.toggle('active', active);
    if (!active && splitterEditHidden) {
      // 不是点「回填」而是从侧栏离开：把刚才的编辑弹窗放回来，未保存的改动仍在
      splitterEditHidden = false;
      const em = $('#editMask');
      const valid = !!(splitterTarget && ed.lineId === splitterTarget.lineId &&
        ed.roundId === splitterTarget.roundId && roundById(ed.roundId));
      if (em && em.hidden && valid) em.hidden = false; // 目标上下文已失效时不弹回旧弹窗
    }
  }
  export function openSplitterTool() {
    if (state.view === 'splitter') return;
    splitterPrevView = state.view === 'inbox' || state.view === 'trash' ? 'all' : state.view;
    // 编辑弹窗开着时点左侧入口：弹窗继续作为回填目标，先临时隐藏，避免盖住拆解台
    const em = $('#editMask');
    if (em && !em.hidden && ed.lineId && ed.roundId && roundById(ed.roundId)) {
      coreHooks.hidePoolPreview();
      em.hidden = true;
      splitterEditHidden = true;
      splitterTarget = { lineId: ed.lineId, roundId: ed.roundId };
    } else {
      splitterTarget = null;
    }
    state.view = 'splitter';
    ensureSplitterFrame();
    coreHooks.renderAll();
  }
  /** 把当前正向词送进拆解台：记下编辑弹窗上下文 → 临时隐藏弹窗 → 切到拆解台视图 */
  export function startSplitterWithText(text) {
    const raw = String(text == null ? '' : text);
    if (!raw.trim()) { toast('正向提示词是空的，先写点内容再送去拆解'); return; }
    if (!ed.lineId || !ed.roundId || !roundById(ed.roundId)) { toast('先选中一条素材包再送去拆解'); return; }
    if (state.view !== 'splitter') splitterPrevView = state.view;
    splitterTarget = { lineId: ed.lineId, roundId: ed.roundId };
    const em = $('#editMask');
    if (em && !em.hidden) {
      coreHooks.hidePoolPreview();
      em.hidden = true;
      splitterEditHidden = true;
    }
    state.view = 'splitter';
    postTextToSplitter(raw);
    coreHooks.renderAll();
  }
  /** 拆解台点「回填到编辑框」：只把文字填回编辑框输入，不保存、不写盘 */
  export function applySplitterBackfill(text) {
    const t = String(text == null ? '' : text);
    if (!t.trim()) { toast('拆解台还没有可回填的内容'); return; }
    const target = splitterTarget;
    const em = $('#editMask');
    const sameEdit = !!(target && em && ed.lineId === target.lineId && ed.roundId === target.roundId && roundById(ed.roundId));
    if (!sameEdit) {
      Promise.resolve(PV.copy(t)).then(() => {
        toast('已复制拆解结果到剪贴板（先在素材包点「✂ 送去拆解」，回填按钮才会填进编辑框）');
      }).catch(() => toast('当前没有打开的编辑框，复制也没成功，请在拆解台里点「复制完整提示词」'));
      return;
    }
    if (state.view === 'splitter') state.view = splitterPrevView || 'all';
    coreHooks.renderAll();
    em.hidden = false;
    splitterEditHidden = false;
    const posEl = $('#edMPos');
    if (posEl) {
      posEl.value = t;
      posEl.focus();
      try { posEl.setSelectionRange(t.length, t.length); } catch (_) {}
    }
    toast('已回填到编辑框（只填入，尚未保存：点「存为新轮次」或「仅保存本轮修改」才写入）');
  }

  /** 打开快速捕获前：若正在拆解台，先退回素材库界面（拆解台只隐藏不销毁，草稿仍在）；
      若编辑弹窗开着（含被拆解台临时藏起的），把它临时藏起，关闭捕获后原样放回，未保存内容不丢 */
  export function prepareCaptureView() {
    const em = $('#editMask');
    if (state.view === 'splitter') {
      state.view = splitterPrevView || 'all';
      coreHooks.renderAll(); // 隐藏工具窗格、恢复素材库；拆解台藏起的编辑弹窗会先被放回
    }
    if (em && !em.hidden) {
      coreHooks.hidePoolPreview();
      em.hidden = true;
      capEditHidden = true;
      capEditTarget = { lineId: ed.lineId, roundId: ed.roundId };
    }
  }
  export function restoreAfterCapture() {
    if (!capEditHidden) return;
    capEditHidden = false;
    const t = capEditTarget;
    capEditTarget = null;
    const em = $('#editMask');
    const valid = !!(t && em && em.hidden && ed.lineId === t.lineId && ed.roundId === t.roundId && roundById(t.roundId));
    if (valid) em.hidden = false; // 编辑上下文已变（理论上不会发生）就不弹回旧弹窗
  }

  // iframe 加载完（模块脚本已执行）或桥接脚本报到后，把待发送的正向词发过去
  splitterFrame.addEventListener('load', () => {
    if (!splitterLoaded) return;
    splitterReady = true;
    flushSplitterPending();
  });
  // 只接受内嵌拆解台页面发来的消息；回填文本按普通字符串处理，不拼 HTML
  window.addEventListener('message', (e) => {
    if (!splitterFrame || e.source !== splitterFrame.contentWindow) return;
    if (e.origin !== SPLITTER_ORIGIN) return;
    const d = e.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'pv:bridge-ready') {
      splitterReady = true;
      flushSplitterPending();
      return;
    }
    if (d.type === 'pv:backfill') applySplitterBackfill(typeof d.text === 'string' ? d.text : '');
  });

  /* ---------------- 统一写回 DB（保留还没落盘的变量输入） ---------------- */
  export const pendingVars = new Map(); // lineId -> 最新一份完整 vars 快照
  export function setDB(next) {
    if (!next || typeof next !== 'object') return DB;
    if (pendingVars.size) {
      pendingVars.forEach((snap, lineId) => {
        const l = (next.lines || []).find((x) => x && x.id === lineId);
        if (l) l.vars = Object.assign({}, l.vars || {}, snap);
      });
    }
    DB = next;
    return DB;
  }

  /* ---------------- 索引缓存（DB 每次由主进程返回新对象，引用变化即自动失效） ---------------- */
  export let idxCache = null;
  export function index() {
    if (idxCache && idxCache.db === DB) return idxCache;
    const assets = new Map();
    const lines = new Map();
    const rounds = new Map();
    const byLine = new Map();
    const hayMap = new Map();
    const fieldsMap = new Map();
    (DB.assets || []).forEach((a) => assets.set(a.id, a));
    (DB.lines || []).forEach((l) => { lines.set(l.id, l); byLine.set(l.id, []); });
    (DB.rounds || []).forEach((r) => {
      rounds.set(r.id, r);
      const arr = byLine.get(r.line_id);
      if (arr) arr.push(r);
    });
    byLine.forEach((arr) => arr.sort((a, b) => a.n - b.n));
    idxCache = { db: DB, assets, lines, rounds, byLine, hayMap, fieldsMap };
    return idxCache;
  }
  export const lineById = (id) => index().lines.get(id) || null;
  export const roundById = (id) => index().rounds.get(id) || null;
  export const roundsOf = (lineId) => index().byLine.get(lineId) || [];
  export const assetById = (id) => (id ? index().assets.get(id) || null : null);
  export const curLine = () => lineById(state.lineId);
  export const curRound = () => roundById(state.roundId);
  export const latestRound = (lineId) => { const rs = roundsOf(lineId); return rs[rs.length - 1] || null; };

  export function toolFor(l, r) {
    const m = (r && state.toolForLine[l.id]) || (r && r.model);
    return TOOLS[m] ? m : 'jimeng';
  }

  export function timeAgo(ts) {
    const d = Date.now() - Number(ts || 0);
    if (d < 60000) return '刚刚';
    if (d < 3600000) return Math.floor(d / 60000) + ' 分钟前';
    if (d < 86400000) return Math.floor(d / 3600000) + ' 小时前';
    return Math.floor(d / 86400000) + ' 天前';
  }

  /* ---------------- 变量与文本 ---------------- */
  export function filledText(text, vars) {
    return String(text == null ? '' : text).replace(/\{\{\s*([^}]+?)\s*\}\}/g, (m, name) => {
      if (!hasOwn(vars, name)) return m;
      const raw = vars[name];
      const v = String(raw == null ? '' : raw).trim();
      return v || m;
    });
  }

  // 常用变量按钮：选中文字 → 点变量 → 用 {{变量}} 替换选中内容；未选中则在光标处插入
  export function applyVarChip(chip) {
    const bar = chip.closest('.var-bar');
    const ta = bar && bar.dataset.target ? $('#' + bar.dataset.target) : null;
    if (!ta) return;
    const name = chip.dataset.var || '';
    if (!name) return;
    const token = `{{${name}}}`;
    let s = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length;
    let e = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : s;
    // 提示词框没聚焦又没选区时，追加到末尾，避免误插到开头
    if (document.activeElement !== ta && s === e) s = e = ta.value.length;
    const replaced = e - s;
    try { ta.setRangeText(token, s, e, 'end'); } catch (_) {
      ta.value = ta.value.slice(0, s) + token + ta.value.slice(e);
    }
    ta.focus();
    try { ta.setSelectionRange(s + token.length, s + token.length); } catch (_) {}
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    toast(replaced ? `已把选中的 ${replaced} 个字替换成 ${token}` : `已插入 ${token}`);
  }

  /* ---------------- Toast ---------------- */
  export let toastTimer = null;
  export function toast(msg, opt) {
    const el = $('#toast');
    const o = opt || {};
    const hasAct = typeof o.action === 'string' && o.action && typeof o.onClick === 'function';
    el.classList.toggle('has-act', hasAct);
    if (hasAct) {
      // v0.2.23 可撤销提示条：消息 + 右侧「撤销」按钮，点击后立刻恢复并收起
      el.innerHTML = `<span class="toast-msg">${esc(msg)}</span><button type="button" class="toast-act" id="toastAct">${esc(o.action)}</button>`;
      const btn = $('#toastAct');
      let fired = false;
      btn.addEventListener('click', () => {
        if (fired) return;
        fired = true;
        clearTimeout(toastTimer);
        el.classList.remove('show', 'has-act');
        o.onClick();
      });
    } else {
      el.textContent = msg;
    }
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.classList.remove('show', 'has-act'); }, hasAct ? (o.ms || 6500) : (o.ms || 2600));
  }

/* ---- 跨模块写入入口：ESM 导入绑定只读，其它模块通过这些函数回写本模块的 live binding ---- */
/** @param {any} v */
export function __set_currentList(v) { currentList = v; }
/** @param {any} v */
export function __set_editBusy(v) { editBusy = v; }
/** @param {any} v */
export function __set_galleryHtmlCache(v) { galleryHtmlCache = v; }
/** @param {any} v */
export function __set_galleryKey(v) { galleryKey = v; }
/** @param {any} v */
export function __set_galleryShown(v) { galleryShown = v; }
/** @param {any} v */
export function __set_multiOn(v) { multiOn = v; }
/** @param {any} v */
export function __set_splitterTarget(v) { splitterTarget = v; }
/** @param {any} v */
export function __set_toastTimer(v) { toastTimer = v; }
