/* ============================================================
   PromptVault · 主界面逻辑（渲染层）
   - 通过 preload 暴露的 window.pv 调用主进程；任何写操作经主进程立即落盘（本地 JSON）
   - 概念：主线 → 轮次（素材包：正向词 / 反向词 / 参考图 / 编辑图 / 成品图）→ 改动对比
   - 内嵌「提示词拆解台」（src/renderer/splitter/，pvsplitter:// 本地协议，无端口不联网）
   - 大图预览悬浮工具栏（v0.6.0）：旋转 / 裁切 / 缩放三件套 / 另存为 / OCR / 打开位置
   - 各版本变更记录见仓库根目录 CHANGELOG.md；界面版本号由 APP_VERSION 定义
   ============================================================ */
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
(function () {
  'use strict';

  const PV = window.pv;
  /* v0.5.0：preload 把主进程的失败信封转成带 [PV:code] 前缀的 Error 抛过来；
     这里统一解析并给用户一句看得懂的提示（写盘失败 / 包正文损坏不冒充成功）。 */
  function pvErrInfo(err) {
    const raw = (err && err.message) ? String(err.message) : String(err || '操作失败');
    const m = /^\[PV:([a-z0-9_-]+)\]\s*([\s\S]*)$/.exec(raw);
    if (m) return { code: m[1], message: m[2] || '操作失败' };
    return { code: '', message: raw };
  }
  function showPvError(err) {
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
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hasOwn = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
  const KW = window.PVKeywords || null; // v0.3.3 标签关键词提取（本地 16 类词库，keywords.js）
  const COLLECT = window.PVCollect || null; // v0.4.5 快捷收录纯函数（网址识别 / 剪贴板分类 / 文字池空位，collect-core.js）

  const TOOLS = {
    doubao: { name: '豆包', chip: '豆包', hint: '整包合并成一段对话式描述（正负向 + 参数）' },
    gpt: { name: 'GPT/CODEX', chip: 'GPT', hint: '自然语言指令 + 参数说明' },
    jimeng: { name: '即梦', chip: '即梦', hint: '正向 / 负向 / 参数分开，可逐格粘贴' },
    liblib: { name: 'LIBLIB', chip: 'LIBLIB', hint: 'SD 格式：Prompt / Negative prompt / 参数行' },
    comfyui: { name: 'ComfyUI', chip: 'ComfyUI', hint: '导出工作流 JSON（自动复制，可直接粘贴进 ComfyUI 画布）' },
    sd: { name: 'SD', chip: 'SD', hint: 'SD WebUI 格式：Prompt / Negative prompt / 参数行' },
    mj: { name: 'MJ', chip: 'MJ', hint: '提示词 + 参数串，负向并入 --no' },
  };
  const TOOL_ORDER = ['doubao', 'gpt', 'jimeng', 'liblib', 'comfyui', 'sd', 'mj'];
  const toolName = (m) => (TOOLS[m] && TOOLS[m].name) || m || '未知工具';
  // 常用变量：提示词框里选中要替换的词 → 点变量按钮 → 替换成 {{变量}}
  const COMMON_VARS = ['编辑图', '参考图', '图1', '图2', '图3', '图4', '图5', '图6', '图7', '图8'];
  const varChipsHTML = () => `<span class="var-bar-label" title="先在提示词框里选中要替换的词，再点变量；没选中时在光标处插入">变量</span>${COMMON_VARS.map((n) => `<button type="button" class="var-chip" data-var="${n}" title="选中词后点击：替换成 {{${n}}}（未选中则插入到光标处）">${n}</button>`).join('')}`;

  // v0.3.11：同义词表与搜索打分抽到 search-core.js（纯函数，可在 Node 里单测；两种旧模式结果保持不变）
  const SEARCH = window.PVSearch;

  /* ---------------- 全局状态 ---------------- */
  let DB = { lines: [], rounds: [], inbox: [], trash: [], assets: [], shares: [], folders: [], paths: {} };
  const trashList = () => (Array.isArray(DB.trash) ? DB.trash : []);
  const state = {
    view: 'all', folder: null, tag: null, sort: 'recent', mode: 'kw', query: '',
    // v0.4 筛选条件：出图工具（最新一轮模型）/ 成图比例（最新一轮参数里的比例）/ 最近更新时间（7、30 天）
    filters: { tool: '', ar: '', time: '' },
    lineId: null, roundId: null, toolForLine: {}, queue: null, capAssets: [], capOutAssets: [], capExtraFiles: [], capTarget: 'out', capEditId: null,
    detailTab: 'out', detailOutIdx: 0, varsOpen: false,
  };
  // 编辑轮次弹窗的状态（与快速捕获的 state.capAssets 分开，互不影响）
  const ed = { lineId: null, roundId: null, outIds: [], refIds: [], target: 'out', tool: 'jimeng', extraFiles: [], tags: [], kw: { open: false, done: false, level: 'std', stale: false, result: null } };
  // v0.3.10 快速捕获的标签 / 关键词提取状态（与编辑弹窗的 ed 同构：tags + kw，互不影响）
  const cap = { tags: [], kw: { open: false, done: false, level: 'std', stale: false, result: null } };
  // v0.4.5 分组收集：剪贴板盒子池（只在内存里中转，不直接写盘；快速捕获存入 Inbox 成功后才清空）
  // out / ref 存剪贴板图片的 dataURL（每行 8 格，第 8 张起自动加行，最多各 8 行 64 张）；texts 固定 3 格：正向 / 负向 / 文字补充；link 对应「来源」
  const collect = { out: [], ref: [], texts: [null, null, null], link: '', finished: false, handoff: false, busy: false, watching: false };
  let editBusy = false; // 编辑弹窗里正在保存 / 回滚 / 最终定稿时锁住，防止连点生成重复轮次
  const MAX_EXTRA = 200; // v0.7.0：补充文件不限数量（每行 4 格自动加行），这里只是兜底上限
  const EXTRA_COLS = 4;  // v0.7.0：补充文件每行 4 格
  const GALLERY_PAGE = 60; // 画廊每次只渲染这么多张卡片，滚到底再加载下一批（上万条也不卡）
  let galleryShown = GALLERY_PAGE;
  let galleryKey = '';
  /* v0.5.0 画廊 HTML 缓存：数据与筛选条件都没变时（例如只是点了另一张卡片、切详情页签），
     不再重新拼 60 张卡片的 HTML 并整块替换，避免不必要的布局/重排；DB 被 setDB 换成新对象即失效。 */
  let galleryHtmlCache = null;
  let multiOn = false;              // v0.3.1 多选模式：点卡片勾选 / 取消，批量移入回收站
  const multiSel = new Set();       // 已勾选的素材包 id（跨分页保留）
  let currentList = [];             // 当前画廊的素材包顺序（多选勾选时判断「全选」用，避免每点一下都重新过滤排序整库）
  const appEl = $('#app');

  /* ---------------- 内嵌「提示词拆解」工具（同窗口 iframe · pvsplitter:// 本地协议） ---------------- */
  const SPLITTER_URL = 'pvsplitter://app/index.html';
  const SPLITTER_ORIGIN = 'pvsplitter://app';
  const bodyWrap = document.querySelector('.body');
  const splitterFrame = $('#splitterFrame');
  const toolPane = $('#toolPane');
  let splitterLoaded = false;
  let splitterReady = false;
  let splitterPending = null;   // 等 iframe 加载完再发的正向词
  let splitterTarget = null;    // { lineId, roundId }：回填目标（打开着的编辑弹窗上下文）
  let splitterEditHidden = false; // 进入拆解台前编辑弹窗是开着的，被临时隐藏
  let splitterPrevView = 'all'; // 从哪个视图进的拆解台（回填后返回）
  let capEditHidden = false;    // 打开快速捕获时临时藏起的编辑弹窗（关闭捕获后原样放回）
  let capEditTarget = null;     // { lineId, roundId }：被临时藏起的编辑弹窗上下文

  function ensureSplitterFrame() {
    if (splitterLoaded) return;
    splitterLoaded = true;
    splitterFrame.src = SPLITTER_URL;
  }
  function flushSplitterPending() {
    if (!splitterReady || splitterPending == null) return;
    const text = splitterPending;
    splitterPending = null;
    try { splitterFrame.contentWindow.postMessage({ type: 'pv:load-text', text }, SPLITTER_ORIGIN); } catch (_) {}
  }
  function postTextToSplitter(text) {
    ensureSplitterFrame();
    splitterPending = String(text == null ? '' : text);
    flushSplitterPending();
  }
  function syncSplitterPane(active) {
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
  function openSplitterTool() {
    if (state.view === 'splitter') return;
    splitterPrevView = state.view === 'inbox' || state.view === 'trash' ? 'all' : state.view;
    // 编辑弹窗开着时点左侧入口：弹窗继续作为回填目标，先临时隐藏，避免盖住拆解台
    const em = $('#editMask');
    if (em && !em.hidden && ed.lineId && ed.roundId && roundById(ed.roundId)) {
      hidePoolPreview();
      em.hidden = true;
      splitterEditHidden = true;
      splitterTarget = { lineId: ed.lineId, roundId: ed.roundId };
    } else {
      splitterTarget = null;
    }
    state.view = 'splitter';
    ensureSplitterFrame();
    renderAll();
  }
  /** 把当前正向词送进拆解台：记下编辑弹窗上下文 → 临时隐藏弹窗 → 切到拆解台视图 */
  function startSplitterWithText(text) {
    const raw = String(text == null ? '' : text);
    if (!raw.trim()) { toast('正向提示词是空的，先写点内容再送去拆解'); return; }
    if (!ed.lineId || !ed.roundId || !roundById(ed.roundId)) { toast('先选中一条素材包再送去拆解'); return; }
    if (state.view !== 'splitter') splitterPrevView = state.view;
    splitterTarget = { lineId: ed.lineId, roundId: ed.roundId };
    const em = $('#editMask');
    if (em && !em.hidden) {
      hidePoolPreview();
      em.hidden = true;
      splitterEditHidden = true;
    }
    state.view = 'splitter';
    postTextToSplitter(raw);
    renderAll();
  }
  /** 拆解台点「回填到编辑框」：只把文字填回编辑框输入，不保存、不写盘 */
  function applySplitterBackfill(text) {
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
    renderAll();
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
  function prepareCaptureView() {
    const em = $('#editMask');
    if (state.view === 'splitter') {
      state.view = splitterPrevView || 'all';
      renderAll(); // 隐藏工具窗格、恢复素材库；拆解台藏起的编辑弹窗会先被放回
    }
    if (em && !em.hidden) {
      hidePoolPreview();
      em.hidden = true;
      capEditHidden = true;
      capEditTarget = { lineId: ed.lineId, roundId: ed.roundId };
    }
  }
  function restoreAfterCapture() {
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
  const pendingVars = new Map(); // lineId -> 最新一份完整 vars 快照
  function setDB(next) {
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
  let idxCache = null;
  function index() {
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
  const lineById = (id) => index().lines.get(id) || null;
  const roundById = (id) => index().rounds.get(id) || null;
  const roundsOf = (lineId) => index().byLine.get(lineId) || [];
  const assetById = (id) => (id ? index().assets.get(id) || null : null);
  const curLine = () => lineById(state.lineId);
  const curRound = () => roundById(state.roundId);
  const latestRound = (lineId) => { const rs = roundsOf(lineId); return rs[rs.length - 1] || null; };

  function toolFor(l, r) {
    const m = (r && state.toolForLine[l.id]) || (r && r.model);
    return TOOLS[m] ? m : 'jimeng';
  }

  function timeAgo(ts) {
    const d = Date.now() - Number(ts || 0);
    if (d < 60000) return '刚刚';
    if (d < 3600000) return Math.floor(d / 60000) + ' 分钟前';
    if (d < 86400000) return Math.floor(d / 3600000) + ' 小时前';
    return Math.floor(d / 86400000) + ' 天前';
  }

  /* ---------------- 变量与文本 ---------------- */
  function filledText(text, vars) {
    return String(text == null ? '' : text).replace(/\{\{\s*([^}]+?)\s*\}\}/g, (m, name) => {
      if (!hasOwn(vars, name)) return m;
      const raw = vars[name];
      const v = String(raw == null ? '' : raw).trim();
      return v || m;
    });
  }

  // 常用变量按钮：选中文字 → 点变量 → 用 {{变量}} 替换选中内容；未选中则在光标处插入
  function applyVarChip(chip) {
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
  let toastTimer = null;
  function toast(msg, opt) {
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

  /* ---------------- 过滤 / 排序 ---------------- */
  /** 一条素材包的搜索字段（小写文本，按 DB 版本缓存） */
  function fieldsOf(l) {
    const c = index();
    let f = c.fieldsMap.get(l.id);
    if (f !== undefined) return f;
    f = SEARCH.buildFields(l, roundsOf(l.id), toolName);
    c.fieldsMap.set(l.id, f);
    return f;
  }
  function hay(l) {
    const c = index();
    let h = c.hayMap.get(l.id);
    if (h !== undefined) return h;
    h = SEARCH.hayOf(fieldsOf(l));
    c.hayMap.set(l.id, h);
    return h;
  }
  function getList() {
    let list = DB.lines.slice();
    if (state.view === 'final') list = list.filter((l) => roundsOf(l.id).some((r) => r.status === 'final'));
    if (state.folder) list = list.filter((l) => l.folder === state.folder);
    if (state.tag) list = list.filter((l) => (l.tags || []).includes(state.tag));
    // v0.4 筛选：工具 / 成图比例（都看每条素材包的最新一轮）与最近更新时间
    const flt = state.filters;
    if (flt.tool) list = list.filter((l) => { const r = latestRound(l.id); return !!(r && r.model === flt.tool); });
    if (flt.ar) list = list.filter((l) => { const r = latestRound(l.id); return !!(r && arOfRound(r) === flt.ar); });
    if (flt.time) {
      const days = Number(flt.time) || 0;
      if (days > 0) {
        const since = Date.now() - days * 86400000;
        list = list.filter((l) => (l.updated_at || 0) >= since);
      }
    }
    const tokens = SEARCH.tokenize(state.query);
    const ranked = state.mode === 'sem' || state.mode === 'fz'; // 语义 / 模糊：按相关度分排序
    if (tokens.length) {
      if (ranked) {
        const scored = [];
        list.forEach((l) => {
          const s = SEARCH.scoreTokens(fieldsOf(l), tokens, state.mode);
          if (s > 0) scored.push({ l, s });
        });
        scored.sort((a, b) => b.s - a.s);
        list = scored.map((x) => x.l);
      } else {
        list = list.filter((l) => SEARCH.scoreTokens(fieldsOf(l), tokens, state.mode) > 0);
      }
    }
    if (state.sort === 'rating') list.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    else if (tokens.length && ranked) { /* 保持相关度排序 */ }
    else list.sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
    return list;
  }
  /** 一条轮次的成图比例：优先用轮次自带的 ar（保存时已从参数里读好），老数据再现场从参数读一次 */
  function arOfRound(r) {
    if (!r) return '';
    if (r.ar) return String(r.ar);
    return SEARCH.deriveAr(r.paramsText);
  }
  /** 本周起点（周一 00:00，本机时间）：周统计用 */
  function weekStartTs(nowMs) {
    const d = new Date(nowMs == null ? Date.now() : nowMs);
    const back = (d.getDay() + 6) % 7; // 周一 = 0，周日 = 6
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - back);
    return d.getTime();
  }

  /* ---------------- 渲染：左侧栏 ---------------- */
  function renderSidebar() {
    const inboxN = DB.inbox.length;
    $('#inboxBadge').textContent = inboxN;
    $('#inboxBadge').hidden = inboxN === 0;
    $('#allCount').textContent = DB.lines.length;
    $('#finalCount').textContent = DB.lines.filter((l) => roundsOf(l.id).some((r) => r.status === 'final')).length;
    $('#trashCount').textContent = trashList().length;

    const toolActive = state.view === 'splitter';
    $$('#nav .nav-item').forEach((b) => {
      b.classList.toggle('active', !toolActive && state.view === b.dataset.view && !state.folder && !state.tag);
    });

    // 一次遍历同时完成文件夹 / 标签去重与计数
    const folderCount = new Map();
    const tags = [];
    const tagSeen = new Set();
    // v0.3.6 左侧「标签」索引区：以持久化标签池 DB.tagIndex 为准（保存标签时已与池去重合并）；
    // 池里没有的老标签再从素材包兜底补上，保证不漏、不重复
    (Array.isArray(DB.tagIndex) ? DB.tagIndex : []).forEach((t) => {
      const n = String(t == null ? '' : t).trim();
      if (n && !tagSeen.has(n)) { tagSeen.add(n); tags.push(n); }
    });
    DB.lines.forEach((l) => {
      const f = l.folder || '未分类';
      if (!folderCount.has(f)) folderCount.set(f, 0);
      folderCount.set(f, folderCount.get(f) + 1);
      (l.tags || []).forEach((t) => { if (!tagSeen.has(t)) { tagSeen.add(t); tags.push(t); } });
    });

    // v0.2.22：侧栏列出登记过的全部文件夹（含空的，新建后立刻可见）+ 老数据里只在素材包上出现的 + 未分类（固定放最后）
    const shownFolders = folderList();
    if (!shownFolders.includes(UNCLASSIFIED)) shownFolders.push(UNCLASSIFIED);
    $('#folders').innerHTML = shownFolders.map((f) => {
      const n = folderCount.get(f) || 0;
      const active = state.view === 'all' && state.folder === f;
      const ops = f !== UNCLASSIFIED
        ? `<span class="row-ops"><button type="button" class="op-btn" data-op="rename-folder" data-folder="${esc(f)}" title="重命名文件夹（底下素材包一起改）">✎</button><button type="button" class="op-btn" data-op="del-folder" data-folder="${esc(f)}" title="删除文件夹（里面的素材包移到未分类）">✕</button></span>`
        : '';
      return `<div class="folder-row${active ? ' active' : ''}">
        <button class="folder-item ${active ? 'active' : ''}" data-folder="${esc(f)}">
          <svg viewBox="0 0 16 16"><path d="M1.8 4.2c0-.8.6-1.4 1.4-1.4h2.6l1.4 1.6h5.6c.8 0 1.4.6 1.4 1.4v6c0 .8-.6 1.4-1.4 1.4H3.2c-.8 0-1.4-.6-1.4-1.4V4.2Z" stroke="currentColor" stroke-width="1.3" fill="none" stroke-linejoin="round"/></svg>
          <span>${esc(f)}</span><em>${n}</em></button>${ops}</div>`;
    }).join('');

    $('#sideTags').innerHTML = tags.length ? tags.map((t) =>
      `<span class="tag-wrap"><button class="tag-chip ${state.tag === t ? 'active' : ''}" data-tag="${esc(t)}"># ${esc(t)}</button><span class="row-ops tag-ops"><button type="button" class="op-btn" data-op="rename-tag" data-tag="${esc(t)}" title="重命名标签（所有带它的素材包一起改）">✎</button><button type="button" class="op-btn" data-op="del-tag" data-tag="${esc(t)}" title="删除标签（从所有素材包上摘掉）">✕</button></span></span>`
    ).join('') : '<span class="tags-empty">还没有标签：把草稿转成素材包后会自动打上</span>';

    let rollbackN = 0;
    (DB.rounds || []).forEach((r) => { if (r.kind === 'rollback') rollbackN++; });
    $('#footStats').textContent = `${DB.lines.length} 条主线 · ${DB.rounds.length} 轮 · ${DB.assets.length} 张图已入库 · 回滚 ${rollbackN} 次`;

    // v0.4：本周新增统计 + 筛选下拉（出图工具 / 成图比例）随数据刷新
    renderWeekStats();
    refreshFilterUI();
  }

  /* ---------------- v0.4 周统计（周一 00:00 起新增的素材包 / 轮次 / 图片） ---------------- */
  function renderWeekStats() {
    const ws = weekStartTs();
    let packs = 0, rds = 0, imgs = 0;
    (DB.lines || []).forEach((l) => { if ((l.created_at || 0) >= ws) packs++; });
    (DB.rounds || []).forEach((r) => { if ((r.created_at || 0) >= ws) rds++; });
    (DB.assets || []).forEach((a) => { if ((a.created_at || 0) >= ws) imgs++; });
    const elP = $('#weekPacks'), elR = $('#weekRounds'), elA = $('#weekAssets');
    if (elP) elP.textContent = packs;
    if (elR) elR.textContent = rds;
    if (elA) elA.textContent = imgs;
  }

  /* ---------------- v0.4 筛选：出图工具 / 成图比例（只列库里实际有的，随数据刷新） ---------------- */
  function arOptions() {
    const map = new Map();
    (DB.rounds || []).forEach((r) => {
      const ar = arOfRound(r);
      if (ar && /^\d+:\d+$/.test(ar)) map.set(ar, (map.get(ar) || 0) + 1);
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }
  function refreshFilterUI() {
    const flt = state.filters || { tool: '', ar: '', time: '' };
    const toolSel = $('#fltTool'), arSel = $('#fltAr'), timeSel = $('#fltTime');
    if (toolSel) {
      const present = new Set((DB.rounds || []).map((r) => r && r.model).filter(Boolean));
      const list = TOOL_ORDER.filter((k) => present.has(k)).concat(Array.from(present).filter((k) => !TOOLS[k]));
      if (flt.tool && !list.includes(flt.tool)) list.push(flt.tool);
      toolSel.innerHTML = '<option value="">全部工具</option>' + list.map((k) => `<option value="${esc(k)}">${esc(toolName(k))}</option>`).join('');
      toolSel.value = flt.tool || '';
      if (toolSel.value !== (flt.tool || '')) toolSel.value = '';
    }
    if (arSel) {
      const ars = arOptions().map((x) => x[0]);
      if (flt.ar && !ars.includes(flt.ar)) ars.push(flt.ar);
      arSel.innerHTML = '<option value="">全部比例</option>' + ars.map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join('');
      arSel.value = flt.ar || '';
      if (arSel.value !== (flt.ar || '')) arSel.value = '';
    }
    if (timeSel) timeSel.value = flt.time || '';
    const any = !!(flt.tool || flt.ar || flt.time);
    const reset = $('#fltReset');
    if (reset) reset.hidden = !any;
    const info = $('#fltInfo');
    if (info) info.textContent = ''; // 筛选统计条在 renderAll 算出列表后再填（避免用到上一次的列表）
  }

  /* ---------------- v0.4 相似素材包（纯本地：共同标签 + 文本用词重合；按 DB 缓存特征，大库也不卡） ---------------- */
  let simCache = { db: null, items: [], byId: new Map() };
  function similarLines(l, n) {
    if (!l) return [];
    if (simCache.db !== DB) {
      const items = (DB.lines || []).map((x) => ({ id: x.id, p: SEARCH.prepare({ tags: x.tags || [], text: hay(x) }) }));
      simCache = { db: DB, items, byId: new Map(items.map((it) => [it.id, it])) };
    }
    const self = simCache.byId.get(l.id);
    const target = self ? self.p : SEARCH.prepare({ tags: l.tags || [], text: hay(l) });
    const out = [];
    for (let i = 0; i < simCache.items.length; i++) {
      const it = simCache.items[i];
      if (it.id === l.id) continue;
      const s = SEARCH.similarityPrepared(target, it.p);
      if (s >= 0.08) out.push({ id: it.id, score: s });
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, n || 5);
  }

  /* ---------------- 渲染：画廊 ---------------- */
  function cardHTML(l) {
    const rounds = roundsOf(l.id);
    const latest = rounds[rounds.length - 1] || null;
    const finalR = rounds.slice().reverse().find((r) => r.status === 'final');
    const coverId = (latest && latest.slots.output) || (finalR && finalR.slots.output) || null;
    const coverA = assetById(coverId); // 素材可能已被移走：找不到时退回占位，不能让整页渲染崩掉
    const cover = coverA
      ? `<img class="cover-img" src="${esc(coverA.thumbUrl)}" alt="" draggable="false" loading="lazy" decoding="async">`
      : `<div class="cover-ph"><span>${esc(String(l.title || '').slice(0, 6))}</span><em>暂无成品图</em></div>`;
    const diffN = latest && latest.diff ? latest.diff.items.length : 0;
    const tool = TOOLS[latest && latest.model] || { chip: (latest && latest.model) || '即梦' };
    const cur = l.id === state.lineId ? 'selected' : '';
    const picked = multiSel.has(l.id);
    const pick = multiOn
      ? `<span class="pick-box ${picked ? 'on' : ''}" data-pick="${esc(l.id)}" role="checkbox" aria-checked="${picked}" title="${picked ? '取消选择这条' : '选择这条'}">${picked ? '✓' : ''}</span>`
      : '';
    const vchip = latest ? `${rounds.length} 轮 · 当前 R${latest.n}` : '0 轮';
    // v0.3.10 卡片定稿入口：右上角「定」标记 ICON（已定稿时蓝底高亮）+ 信息行「定稿」按钮（多选列表里也能直接点）
    const finalTip = finalR ? `已是最终定稿（R${finalR.n}）` : '把最新一轮设为最终定稿';
    return `<article class="card ${cur}${picked ? ' picked' : ''}" data-id="${esc(l.id)}">
      <div class="cover">
        ${cover}
        ${pick}
        <div class="cover-top">
          <span class="model-chip">${esc(tool.chip)}</span>
          <div class="cover-ops">
            <button class="final-ico ${finalR ? 'on' : ''}" data-act="final-line" data-id="${esc(l.id)}" aria-pressed="${finalR ? 'true' : 'false'}" title="${esc(finalTip)}">定</button>
            <button type="button" class="more-btn" data-act="more-line" data-id="${esc(l.id)}" aria-haspopup="menu" aria-expanded="false" title="更多操作：编辑 / 收藏 / 复制提示词 / 复制整包 / 删除">⋯</button>
            <button class="edit-btn" data-act="edit-line" data-id="${esc(l.id)}" title="编辑这条素材包（提示词 / 素材槽）">编</button>
            <button class="star-btn ${l.starred ? 'on' : ''}" data-act="star" data-id="${esc(l.id)}" title="${l.starred ? '取消收藏' : '收藏'}">★</button>
            <button class="del-btn" data-act="del-line" data-id="${esc(l.id)}" title="删除这条素材包（先进回收站，可恢复）">删</button>
          </div>
        </div>
        ${finalR ? `<span class="final-flag">★ 最终定稿 R${finalR.n}</span>` : ''}
        <div class="cover-bottom">
          <button class="quick-btn" data-act="quick-prompt" data-id="${esc(l.id)}">复制提示词</button>
          <button class="quick-btn" data-act="quick-pack" data-id="${esc(l.id)}">复制整包</button>
        </div>
      </div>
      <div class="card-body">
        <div class="card-title" title="${esc(l.title)}">${esc(l.title)}</div>
        <div class="card-meta">
          <span class="vchip ${finalR ? 'final' : 'draft'}">${vchip}</span>
          ${l.syncFrom && l.syncFrom.name ? `<span class="sync-from-chip" title="同事共享：来自 ${esc(l.syncFrom.name)} · ${esc(syncWhenText(l.syncFrom.at))} ${l.syncFrom.action === 'updated' ? '更新' : '新增'}">同事共享 · ${esc(l.syncFrom.name)}</span>` : ''}
          ${diffN ? `<span class="diff-badge">改 ${diffN} 处</span>` : ''}
          <button type="button" class="final-btn ${finalR ? 'on' : ''}" data-act="final-line" data-id="${esc(l.id)}" title="${esc(finalTip)}">${finalR ? '已最终定稿' : '最终定稿'}</button>
          <span class="usage">${timeAgo(l.updated_at)}</span>
        </div>
        <div class="tag-row">${(l.tags || []).map((t) => `<span class="tag-mini"># ${esc(t)}</span>`).join('')}</div>
      </div>
    </article>`;
  }

  function inboxAssetIds(it) {
    if (!it) return [];
    if (Array.isArray(it.assetIds)) return it.assetIds.filter(Boolean);
    return it.assetId ? [it.assetId] : [];
  }
  function inboxOutputIds(it) {
    return it && Array.isArray(it.outputIds) ? it.outputIds.filter(Boolean) : [];
  }
  function inboxMetaText(it) {
    const outN = inboxOutputIds(it).length;
    const poolN = inboxAssetIds(it).length;
    if (!outN && !poolN) return '未附图片';
    const parts = [];
    if (outN) parts.push(`成品图 ${outN} 张`);
    if (poolN) parts.push(poolN === 1 ? '编辑图 1 张' : `编辑图 1 张 + 参考图 ${poolN - 1} 张`);
    return `已附图片：${parts.join(' · ')}`;
  }
  function inboxThumbsHTML(it) {
    const outs = inboxOutputIds(it).filter((id) => assetById(id)).map((id) => ({ id, role: '成品图' }));
    const pool = inboxAssetIds(it).filter((id) => assetById(id)).map((id, i) => ({ id, role: i === 0 ? '编辑图' : `参考图 ${i}` }));
    const all = outs.concat(pool);
    if (!all.length) return '';
    const shown = all.slice(0, 10);
    const imgs = shown.map((x, i) => {
      const a = assetById(x.id);
      return `<img class="${i === 0 ? 'first' : ''}" src="${esc(a.thumbUrl)}" title="${x.role} · ${esc(a.name)}" alt="" loading="lazy" decoding="async">`;
    }).join('');
    return `<div class="ib-thumbs">${imgs}${all.length > shown.length ? `<span class="ib-thumb-more">+${all.length - shown.length}</span>` : ''}</div>`;
  }

  function renderInboxList() {
    if (!DB.inbox.length) { $('#inboxList').innerHTML = ''; return; }
    $('#inboxList').innerHTML = DB.inbox.map((it) => `
      <div class="inbox-item" data-id="${esc(it.id)}">
        <div class="ib-main">
          <div class="ib-top">
            <b>${esc(it.title || '未命名捕获')}</b>
            <span class="model-chip">${esc((TOOLS[it.model] || {}).chip || it.model)}</span>
            <span class="ib-time">${timeAgo(it.createdAt)}</span>
          </div>
          <div class="ib-pos">${esc(it.raw)}</div>
          <div class="ib-neg">负向：${esc(it.neg || '—')}</div>
          <div class="ib-meta">${esc(it.folder)} · ${inboxMetaText(it)}${it.sourceUrl ? ` · <button type="button" class="ib-source" data-act="ib-source" data-id="${esc(it.id)}" title="用默认浏览器打开来源：${esc(it.sourceUrl)}">来源 ↗</button>` : ''}</div>
          ${inboxThumbsHTML(it)}
        </div>
        <div class="ib-ops">
          <button class="primary-btn sm" data-act="promote" data-id="${esc(it.id)}">转为素材包</button>
          <button class="ghost-btn sm" data-act="edit" data-id="${esc(it.id)}">编辑</button>
          <button class="ghost-btn sm" data-act="drop" data-id="${esc(it.id)}">丢弃</button>
        </div>
      </div>`).join('');
  }

  function inboxDetailHTML() {
    return `<div class="inbox-side">
      <div class="is-ico">↓</div>
      <b>草稿暂存</b>
      <p>这里只负责「先存下来」。点左侧任意一条的「转为素材包」，它就会变成一条主线的 R1（第一轮素材包），之后补成品图、改提示词都在右侧面板完成；还没转之前想改内容，点该条的「编辑」。</p>
      <ul>
        <li>捕获内容已写入本地 <code>data.json</code>，重启不丢</li>
        <li><b>成品图池</b>（正向提示词上方）：第 1 张作为主成品图，其余为候选；每行 8 格，填满一行的最后一格自动增加下一行 8 格（最多 8 行 64 张）</li>
        <li><b>附图片池</b>（下方）：第 1 张作为<b>编辑图</b>，第 2 张起作为<b>参考图</b>（产品图也算参考图）；每行 8 格，填满自动加一行（最多 8 行 64 张）</li>
        <li>快捷键 <kbd>Ctrl N</kbd> 随时再记一条</li>
      </ul>
    </div>`;
  }

  /* ---------------- 回收站（已删除的素材包，可恢复） ---------------- */
  function trashCoverId(t) {
    const rs = (t.rounds || []).slice().sort((a, b) => a.n - b.n);
    const latest = rs[rs.length - 1];
    const finalR = rs.slice().reverse().find((r) => r.status === 'final');
    return (latest && latest.slots && latest.slots.output) || (finalR && finalR.slots && finalR.slots.output) || null;
  }
  function renderTrashList() {
    const list = trashList();
    if (!list.length) {
      $('#trashList').innerHTML = `<div class="trash-empty"><b>回收站是空的</b>删掉的素材包会先放到这里，30 天内都能恢复</div>`;
      return;
    }
    const head = `<div class="trash-head"><span>回收站里的素材包不在列表中显示；可恢复，彻底删除时才清理库内图片（保留 30 天）</span><button class="ghost-btn sm" data-act="trash-empty">清空回收站</button></div>`;
    const items = list.map((t) => {
      const line = t.line || {};
      const rounds = Array.isArray(t.rounds) ? t.rounds : [];
      const coverA = assetById(trashCoverId(t));
      const cover = coverA ? `<img src="${esc(coverA.thumbUrl)}" alt="" loading="lazy" decoding="async">` : `<span>无封面</span>`;
      return `<div class="trash-item" data-id="${esc(t.id)}">
        <div class="trash-cover">${cover}</div>
        <div class="trash-main">
          <b title="${esc(line.title || '未命名')}">${esc(line.title || '未命名')}</b>
          <div class="trash-meta">${rounds.length} 轮 · ${esc(line.folder || '未分类')} · 删除于 ${timeAgo(t.deleted_at)}</div>
        </div>
        <div class="trash-ops">
          <button class="primary-btn sm" data-act="trash-restore" data-id="${esc(t.id)}">恢复</button>
          <button class="ghost-btn sm" data-act="trash-purge" data-id="${esc(t.id)}">彻底删除</button>
        </div>
      </div>`;
    }).join('');
    $('#trashList').innerHTML = head + items;
  }
  function trashDetailHTML() {
    return `<div class="inbox-side trash-side">
      <div class="is-ico">♻</div>
      <b>回收站</b>
      <p>删掉的素材包会先放到这里，防止手滑。点「恢复」就回到原来的列表里（所有轮次、变量、收藏都会一起回来）。</p>
      <ul>
        <li>条目保留 <b>30 天</b>，超期后启动时自动彻底清理</li>
        <li>点「彻底删除 / 清空回收站」时才清理<b>库里的图片副本</b>；仍被别处用到的图会保留</li>
        <li>你电脑里导入前的<b>原处文件从头到尾不会被动</b></li>
      </ul>
    </div>`;
  }

  /* ---------------- 改动清单条目 ---------------- */
  function diffItemsHTML(d) {
    if (!d || !d.items || !d.items.length) return '<div class="diff-empty">两轮内容完全相同</div>';
    return d.items.map((it) => {
      const sym = it.kind === 'add' ? '＋' : it.kind === 'del' ? '－' : '～';
      const cls = it.kind === 'add' ? 'add' : it.kind === 'del' ? 'del' : 'rep';
      let txt;
      if (it.kind === 'add') txt = `<span class="dt-add">${esc(it.newText)}</span>`;
      else if (it.kind === 'del') txt = `<span class="dt-del">${esc(it.oldText)}</span>`;
      else txt = `<span class="dt-del">${esc(it.oldText)}</span><span class="dt-arrow">→</span><span class="dt-add">${esc(it.newText)}</span>`;
      const fieldName = it.field === 'pos' ? '正向' : it.field === 'neg' ? '负向' : '参数';
      return `<div class="ditem ${cls}">
        <span class="dkind">${sym}</span>
        <div class="dtext"><span class="dfield">${fieldName}</span>${txt}</div>
        <span class="dtag">${esc(it.dir)}</span>
      </div>`;
    }).join('');
  }

  /* ---------------- 渲染：右侧详情（只读详情 + 编辑按钮） ---------------- */
  function callbarHTML(l, r, tool, selId) {
    const sid = selId || 'toolSel';
    const opts = TOOL_ORDER.map((k) => `<option value="${k}" ${k === tool ? 'selected' : ''}>${TOOLS[k] ? TOOLS[k].name : k}</option>`).join('');
    return `
    <div class="cb-row">
      <span class="cb-k">调用到</span>
      <select id="${sid}" class="tool-sel">${opts}</select>
      <button class="cb-primary" data-act="copy-pack">复制整包</button>
      <button class="cb-ghost" data-act="start-queue">依次粘贴</button>
      ${tool === 'comfyui' ? '<button class="cb-ghost strong" data-act="comfy">导出工作流</button>' : ''}
    </div>
    <div class="cb-row sub">
      <button class="chip-btn" data-act="copy-pos">复制正向词</button>
      <button class="chip-btn" data-act="copy-neg">复制负向词</button>
      <button class="chip-btn" data-act="copy-params">复制参数</button>
    </div>
    <div class="cb-hint">${esc((TOOLS[tool] || {}).hint || '')}</div>`;
  }

  function detailHTML() {
    const l = curLine();
    if (!l) return '';
    const rounds = roundsOf(l.id);
    if (!rounds.length) return '';
    const r = curRound() || rounds[rounds.length - 1];
    const prev = r.parent_id ? roundById(r.parent_id) : null;
    const tool = toolFor(l, r);
    const isLatest = rounds[rounds.length - 1].id === r.id;
    const varNames = Object.keys(l.vars || {});
    const finalR = rounds.find((x) => x.status === 'final');

    // 预览区：最终图（成品图）/ 编辑图 切换 + 多张成品图小图切换
    const pvTab = state.detailTab === 'edit' ? 'edit' : 'out';
    const outIds = slotsOutIds(r).filter((id) => assetById(id));
    const outIdx = Math.min(Math.max(0, Number(state.detailOutIdx) || 0), Math.max(0, outIds.length - 1));
    const editA = assetById(r.slots && r.slots.product);
    const pvA = pvTab === 'out' ? assetById(outIds[outIdx]) : editA;
    const pvStage = pvA
      ? `<div class="d-prev-stage"><img class="d-prev-img" src="${esc(pvA.url || pvA.thumbUrl || '')}" alt="" draggable="false"></div>`
      : `<div class="d-prev-stage empty"><div class="d-prev-empty"><b>${pvTab === 'out' ? '这一轮还没有成品图' : '这一轮还没有编辑图'}</b><span>点右上角「✎ 编辑 R${r.n}」到图片池里补图</span></div></div>`;
    const outStrip = pvTab === 'out' && outIds.length > 1
      ? `<div class="d-out-strip">${outIds.map((id, i) => {
          const a = assetById(id);
          return `<button class="d-out-thumb ${i === outIdx ? 'on' : ''}" data-act="d-out" data-idx="${i}" title="看这张成品图（第 ${i + 1} 张${i === 0 ? ' · 主成品图' : ''}）"><img src="${esc(a.thumbUrl || a.url || '')}" alt=""></button>`;
        }).join('')}<span class="d-out-cap">成品图 ${outIdx + 1} / ${outIds.length}${outIdx === 0 ? ' · 主图' : ''}</span></div>`
      : '';
    const pvActs = `<div class="d-prev-acts">
        <button class="copy-mini" data-act="d-zoom" ${pvA ? '' : 'disabled'} title="弹大图预览当前这张图">预览大图</button>
        <button class="copy-mini" data-act="d-saveas" ${pvA ? '' : 'disabled'} title="把当前这张图另存到你选的位置（库里原图不动）">另存大图</button>
        <button class="copy-mini" data-act="d-reveal" ${pvA ? '' : 'disabled'} title="打开资源管理器并定位库里这张图">打开位置</button>
      </div>`;
    const previewBlock = `<div class="d-prev">
      <div class="d-prev-tabs">
        <button class="d-prev-tab ${pvTab === 'out' ? 'on' : ''}" data-act="d-tab" data-tab="out" title="看这一轮的最终成品图">最终图${outIds.length > 1 ? ` <i>${outIds.length}</i>` : ''}</button>
        <button class="d-prev-tab ${pvTab === 'edit' ? 'on' : ''}" data-act="d-tab" data-tab="edit" title="看这一轮的编辑图">编辑图</button>
        ${pvActs}
      </div>
      ${pvStage}
      ${outStrip}
    </div>`;

    const verTabs = `<div class="rounds d-ver-tabs"><div class="rounds-tabs">${rounds.map((x) => `<button class="rtab ${x.id === r.id ? 'on' : ''} ${x.status === 'final' ? 'final' : ''}" data-act="pick-round" data-id="${x.id}" title="${esc(x.note)}">R${x.n}${x.status === 'final' ? ' ★' : ''}${x.verdict === 'up' ? '<i class="vd up">↑</i>' : x.verdict === 'down' ? '<i class="vd down">↓</i>' : ''}</button>`).join('')}</div></div>`;

    // 只读文本块（改词 / 改参数统一进「✎ 编辑」弹窗；这里只展示 + 复制）
    const roBlock = (label, hint, text, act, copyTitle, empty, mono) => `<div class="d-block d-ro">
      <div class="d-ro-head">
        <span>${label}${hint ? ` <small>${hint}</small>` : ''}</span>
        <button class="copy-mini" data-act="${act}" title="${esc(copyTitle)}">复制</button>
      </div>
      <div class="d-ro-body${mono ? ' mono' : ''}${text ? '' : ' empty'}">${text ? esc(text) : empty}</div>
    </div>`;
    const posBlock = `<div class="d-block d-ro">
      <div class="d-ro-head">
        <span>正向提示词 <small>只读 · 改词进「编辑」弹窗</small></span>
        <span class="ro-acts">
          <button class="copy-mini" data-act="to-splitter" title="把这一轮的正向提示词送进内嵌的「提示词拆解」工具（保留 {{变量}} 原文）">✂ 送去拆解</button>
          <button class="copy-mini" data-act="copy-pos" title="复制正向提示词（变量按已填值替换）">复制</button>
        </span>
      </div>
      <div class="d-ro-body${r.pos ? '' : ' empty'}">${r.pos ? esc(String(r.pos)) : '（这一轮没有正向提示词）'}</div>
    </div>`;
    const negBlock = roBlock('负向提示词', '可选 · 只读', String(r.neg || ''), 'copy-neg', '复制负向提示词（变量按已填值替换）', '（这一轮没有负向提示词）', false);
    const seedText = r.seed === 0 || r.seed ? String(r.seed) : '';
    const paramBlock = `<div class="d-block d-ro">
      <div class="d-ro-head">
        <span>参数 <small>跟工具格式走 · 只读</small></span>
        <button class="copy-mini" data-act="copy-params" title="复制参数串（只复制参数，不含 seed）">复制</button>
      </div>
      <div class="d-ro-body mono${r.paramsText ? '' : ' empty'}">${r.paramsText ? esc(r.paramsText) : '（这一轮没填参数）'}</div>
      <div class="d-ro-head d-ro-sub"><span>seed <small>只读</small></span></div>
      <div class="d-ro-body mono${seedText ? '' : ' empty'}">${seedText ? esc(seedText) : '（没填 seed）'}</div>
    </div>`;

    // 补充（只读）：来源链接 + 文字补充 + 补充文件（点链接 / 文件名用系统默认程序打开）
    const extraText = String(r.extraText || '').trim();
    // v0.7.1：多个文字补充框之间用空行分隔保存，详情里按段分开显示
    const extraTextParts = extraText ? extraText.replace(/\r\n/g, '\n').split(/\n[ \t]*\n+/).map((x) => x.trim()).filter(Boolean) : [];
    const extraFiles = Array.isArray(r.extraFiles) ? r.extraFiles : [];
    const sourceUrl = String(r.sourceUrl || '').trim();
    const sourceRow = sourceUrl
      ? `<div class="d-source-row"><button type="button" class="d-source-link" data-act="open-source" title="用默认浏览器打开来源页面：${esc(sourceUrl)}">${esc(sourceUrl)}</button><button type="button" class="d-source-open" data-act="open-source" title="用默认浏览器打开来源链接" aria-label="用默认浏览器打开来源链接"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg></button></div>`
      : '<div class="d-source-empty">这一轮没有来源链接</div>';
    const extraBlock = `<div class="d-block d-ro d-extra">
      <div class="d-ro-head"><span>补充 <small>来源 · 文字补充 · 补充文件 · 只读</small></span></div>
      <div class="d-ro-head d-ro-sub"><span>来源 <small>${sourceUrl ? '点链接或最右图标用默认浏览器打开来源页面' : '可选 · 可进「编辑」弹窗补'}</small></span></div>
      ${sourceRow}
      <div class="d-ro-head d-ro-sub"><span>文字补充 <small>要改进「编辑」弹窗</small></span></div>
      ${extraTextParts.length
        ? extraTextParts.map((part) => `<div class="d-ro-body d-extra-p">${esc(part)}</div>`).join('')
        : '<div class="d-ro-body empty">这一轮没有文字补充</div>'}
      <div class="d-ro-head d-ro-sub"><span>补充文件 <small>${extraFiles.length ? `共 ${extraFiles.length} 个 · 点文件名用系统默认程序打开` : '可选 · 进「编辑」弹窗可添加'}</small></span></div>
      ${extraFiles.length
        ? `<div class="d-extra-files">${extraFiles.map((f) => `<button class="extra-file-btn" data-act="open-extra" data-fid="${esc(f.id)}" title="用系统默认程序打开：${esc(f.name)}（${esc(fmtSize(f.size))}）"><span class="xf-badge">${esc(extTag(f.ext))}</span><span class="extra-file-name">${esc(f.name)}</span><span class="extra-file-size">${esc(fmtSize(f.size))}</span></button>`).join('')}</div>`
        : '<div class="extra-empty">没有补充文件</div>'}
    </div>`;

    const opsRow = `<div class="rounds d-ops-row">
      <div class="rounds-ops">
        <button class="mini-btn" data-act="compare" ${prev && r.diff ? '' : 'disabled'}>⇄ 与上一轮对比</button>
        <button class="mini-btn" data-act="rollback" ${isLatest ? 'disabled' : ''}>↺ 回滚到此版</button>
        <button class="mini-btn ${r.status === 'final' ? 'is-final' : ''}" data-act="set-final" ${r.status === 'final' ? 'disabled' : ''}>${r.status === 'final' ? '★ 已是最终定稿' : '设为最终定稿'}</button>
      </div>
    </div>`;

    const varsFilled = varNames.filter((n) => String((l.vars || {})[n] || '').trim()).length;
    const varsBlock = varNames.length ? `<details class="vars"${state.varsOpen ? ' open' : ''}>
      <summary class="vars-head"><span>变量填充 <i class="vars-count">已填 ${varsFilled}/${varNames.length}</i></span><small>复制 / 导出时自动替换，改完自动保存</small></summary>
      <div class="vars-grid">${varNames.map((n) => `<label class="var-field"><span>{{${esc(n)}}}</span><input class="var-input" data-var="${esc(n)}" value="${esc((l.vars || {})[n] || '')}" placeholder="填入${esc(n)}"></label>`).join('')}</div>
    </details>` : '';

    const diffBlock = `<div class="d-block diff-block">
      <div class="d-block-head"><span>改动清单 <small>${prev ? `R${r.n} vs R${prev.n} · 保存时自动生成` : '首版 · 没有上一轮可对比'}</small></span></div>
      ${r.diff ? `<div class="diff-sum">${esc(r.diff.summary)}</div><div class="diff-items">${diffItemsHTML(r.diff)}</div>` : '<div class="diff-empty">这是该主线的首轮素材包，之后每次修改都会自动生成改动清单。</div>'}
    </div>`;

    const verdict = `<div class="verdict">
      <span class="v-label">这轮改动有效吗？</span>
      <button class="v-btn up ${r.verdict === 'up' ? 'on' : ''}" data-act="verdict" data-v="up">↑ 有效</button>
      <button class="v-btn down ${r.verdict === 'down' ? 'on' : ''}" data-act="verdict" data-v="down">↓ 无效</button>
    </div>`;

    const foot = `<div class="d-share">
      <button class="ghost-btn" data-act="share" title="导出单文件 HTML（图片内嵌、变量已替换），可直接发给别人用浏览器打开">导出只读 HTML（锁定 R${r.n}）</button>
      <button class="ghost-btn" data-act="export-pack">导出素材包</button>
    </div>`;

    // v0.4 相似素材包：按「共同标签 + 提示词用词」算相似度，最多列 5 条，点一条直接切换过去
    const sims = similarLines(l, 5);
    const similarBlock = sims.length ? `<div class="d-block d-similar" id="similarBlock">
      <div class="d-block-head"><span>相似素材包 <small>共同标签 + 提示词用词越像分越高 · 纯本地计算</small></span></div>
      <div class="sim-list">${sims.map((x) => {
        const sl = lineById(x.id);
        if (!sl) return '';
        const rsS = roundsOf(sl.id);
        const latestS = rsS[rsS.length - 1] || null;
        const finalS = rsS.slice().reverse().find((q) => q.status === 'final');
        const coverS = assetById((latestS && latestS.slots && latestS.slots.output) || (finalS && finalS.slots && finalS.slots.output));
        return `<button type="button" class="sim-item" data-act="open-similar" data-id="${esc(sl.id)}" title="打开这条素材包：${esc(sl.title)}">
          <span class="sim-thumb">${coverS ? `<img src="${esc(coverS.thumbUrl)}" alt="" loading="lazy" decoding="async">` : '<i>无图</i>'}</span>
          <span class="sim-main"><b>${esc(sl.title)}</b><small>${esc(sl.folder || '未分类')} · ${rsS.length} 轮${finalS ? ` · ★最终定稿 R${finalS.n}` : ''}</small></span>
          <span class="sim-pct">${Math.max(1, Math.round(x.score * 100))}%</span>
        </button>`;
      }).join('')}</div>
    </div>` : '';

    return `
    <div class="d-head">
      <div class="d-head-main">
        <h2>${esc(l.title)}</h2>
        <div class="d-sub">${esc(l.folder)} · ${esc((TOOLS[r.model] || {}).chip || r.model)} · ${rounds.length} 轮${finalR ? ` · ★ 最终定稿 R${finalR.n}` : ''}</div>
        ${l.syncFrom && l.syncFrom.name ? `<div class="d-sync-from" title="同事通过共享文件夹发来的素材包">同事共享 · 来自 <b>${esc(l.syncFrom.name)}</b> · ${esc(syncWhenText(l.syncFrom.at))} 同步${l.syncFrom.action === 'updated' ? '（更新了这条）' : '（新增）'}</div>` : ''}
        <div class="d-note">${esc(r.note)}</div>
        <div class="d-readonly-tip">只读详情 · 图片池和提示词请在「编辑」弹窗里看与改</div>
      </div>
      <div class="d-head-ops">
        <button class="edit-open-btn" data-act="open-edit" title="打开编辑轮次弹窗：改图片池、提示词、参数">✎ 编辑 R${r.n}</button>
        <button class="d-star ${l.starred ? 'on' : ''}" data-act="star-line" title="${l.starred ? '取消收藏' : '收藏'}">★</button>
      </div>
    </div>
    ${previewBlock}
    ${verTabs}
    ${posBlock}
    ${negBlock}
    ${paramBlock}
    ${extraBlock}
    <div class="callbar d-callbar" id="callbarWrap">${callbarHTML(l, r, tool)}</div>
    ${opsRow}
    ${diffBlock}
    ${varsBlock}
    ${verdict}
    ${foot}
    ${similarBlock}`; // v0.4：相似素材包放在详情最底部（分享/导出下面），不打乱上面原有模块顺序
  }

  function updateCallbar() {
    const l = curLine(), r = curRound();
    const wrap = $('#callbarWrap');
    if (!l || !r || !wrap) return;
    wrap.innerHTML = callbarHTML(l, r, toolFor(l, r));
  }

  /* ---------------- 总渲染 ---------------- */
  /* 画廊分页：一次只画 GALLERY_PAGE 张，滚到底部自动加载下一批；点「加载更多」也行 */
  function galleryHTML(list) {
    const shown = list.slice(0, galleryShown);
    let html = shown.map(cardHTML).join('');
    if (list.length > shown.length) {
      html += `<div class="gallery-more" id="galleryMore"><button type="button" class="ghost-btn sm" data-act="gallery-more">加载更多（已显示 ${shown.length} / ${list.length}）</button></div>`;
    }
    return html;
  }
  function appendGalleryPage() {
    const galleryEl = $('#gallery');
    if (!galleryEl || galleryEl.hidden) return;
    const list = getList();
    if (galleryShown >= list.length) return;
    currentList = list;
    const from = galleryShown;
    const next = Math.min(from + GALLERY_PAGE, list.length);
    const more = $('#galleryMore');
    if (more) more.remove();
    galleryEl.insertAdjacentHTML('beforeend', list.slice(from, next).map(cardHTML).join(''));
    galleryShown = next;
    galleryHtmlCache = null; // 已直接追加了 DOM，旧缓存不能再代表当前画廊
    if (galleryShown < list.length) {
      galleryEl.insertAdjacentHTML('beforeend', `<div class="gallery-more" id="galleryMore"><button type="button" class="ghost-btn sm" data-act="gallery-more">加载更多（已显示 ${galleryShown} / ${list.length}）</button></div>`);
    }
    paintMulti();
  }

  /* ---------------- v0.3.1 多选（勾选多条素材包 → 一起移入回收站） ---------------- */
  function resetMulti() { multiOn = false; multiSel.clear(); }
  function pruneMultiSel() {
    const alive = new Set(DB.lines.map((l) => l.id));
    Array.from(multiSel).forEach((id) => { if (!alive.has(id)) multiSel.delete(id); });
  }
  function paintMulti() {
    const btn = $('#btnMulti');
    const bar = $('#multiBar');
    const gal = $('#gallery');
    if (gal) gal.classList.toggle('multi-on', multiOn);
    if (btn) {
      btn.textContent = multiOn ? '完成' : '多选';
      btn.classList.toggle('on', multiOn);
      btn.setAttribute('aria-pressed', String(multiOn));
      btn.title = multiOn ? '退出多选（Esc）' : '多选：同时勾选多条素材包，一起移入回收站（可恢复）';
    }
    if (bar) bar.hidden = !multiOn;
    if (!gal) return;
    $$('#gallery .card').forEach((card) => {
      const picked = multiSel.has(card.dataset.id);
      card.classList.toggle('picked', picked);
      const box = card.querySelector('.pick-box');
      if (box) {
        box.classList.toggle('on', picked);
        box.textContent = picked ? '✓' : '';
        box.setAttribute('aria-checked', String(picked));
      }
    });
    const n = multiSel.size;
    const cnt = $('#multiCount');
    if (cnt) cnt.textContent = `已选 ${n} 条`;
    const del = $('#multiDelBtn');
    if (del) { del.disabled = n === 0; del.textContent = n ? `删除所选（${n}）` : '删除所选'; }
    // v0.4 批量操作按钮：没勾选时置灰
    ['#multiTagBtn', '#multiFolderBtn', '#multiFinalBtn', '#multiCopyBtn'].forEach((sel) => {
      const b = $(sel);
      if (b) b.disabled = n === 0;
    });
    const all = $('#multiAll');
    if (all && multiOn) {
      const list = currentList;
      const allSel = list.length > 0 && list.every((l) => multiSel.has(l.id));
      all.textContent = allSel ? '取消全选' : '全选';
    }
  }
  function setMulti(on) {
    multiOn = !!on;
    if (!multiOn) multiSel.clear();
    renderAll();
  }
  function togglePick(id) {
    if (!lineById(id)) return;
    if (multiSel.has(id)) multiSel.delete(id); else multiSel.add(id);
    paintMulti();
  }
  const multiIds = () => Array.from(multiSel).filter((id) => lineById(id));
  function parseTagInput(val) {
    const out = [];
    String(val == null ? '' : val).split(/[\s,，、;；]+/).forEach((raw) => {
      const n = normTag(raw);
      if (n && !out.includes(n)) out.push(n);
    });
    return out;
  }

  /* ---------------- v0.4 卡片动作（卡片按钮、⋯ 菜单、快捷键 F、批量设定稿共用同一套逻辑） ---------------- */
  async function finalizeLine(id) {
    if (galleryBusy) return;
    const fl = lineById(id);
    if (!fl) return;
    const latest = latestRound(fl.id);
    if (!latest) { toast('这条还没有素材轮次，先去草稿暂存转为素材包'); return; }
    const curFin = roundsOf(fl.id).slice().reverse().find((r) => r.status === 'final');
    if (curFin && curFin.id === latest.id) { toast(`「${fl.title || '未命名'}」R${latest.n} 已是最终定稿`); return; }
    galleryBusy = true;
    try {
      setDB(await PV.roundFinal(latest.id));
      renderAll();
      toast(`已把「${fl.title || '未命名'}」R${latest.n} 设为最终定稿`);
    } catch (err) {
      toast('设为最终定稿失败：' + ((err && err.message) || err));
    } finally {
      galleryBusy = false;
    }
  }
  async function doLineAction(act, id) {
    const l = lineById(id);
    if (!l) return;
    const latest = latestRound(l.id);
    if (act === 'del-line') { openDelDialog({ mode: 'trash', lineId: l.id }); return; }
    if (act === 'star') {
      const nv = !l.starred;
      setDB(await PV.lineStar(l.id, nv));
      renderAll();
      toast(nv ? `已收藏「${l.title}」` : '已取消收藏');
      return;
    }
    if (act === 'edit-line') {
      if (!latest) { toast('这条还没有素材轮次，先去草稿暂存转为素材包'); return; }
      openEditModal(l.id, latest.id);
      return;
    }
    if (!latest) { toast('这条还没有素材轮次，先去草稿暂存转为素材包'); return; }
    if (act === 'quick-prompt') {
      await PV.copy(filledText(latest.pos, l.vars));
      toast(`已复制「${l.title}」R${latest.n} 正向词`);
      return;
    }
    if (act === 'quick-pack') {
      const tool = state.toolForLine[l.id] || latest.model;
      const txt = await PV.pkgBuild(latest.id, tool);
      await PV.copy(txt);
      toast(`已复制 ${toolName(tool)} 整包（R${latest.n} · 正向+负向+参数）`);
      return;
    }
  }

  /* ---------------- v0.4 卡片「⋯」更多操作菜单（全局浮层，跟着按钮定位） ---------------- */
  let cardMenuFor = null;
  function closeCardMenu() {
    const menu = $('#cardMenu');
    if (menu) menu.hidden = true;
    if (cardMenuFor) {
      $$('#gallery .more-btn.on').forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-expanded', 'false'); });
    }
    cardMenuFor = null;
  }
  function toggleCardMenu(btn) {
    const menu = $('#cardMenu');
    if (!menu || !btn) return;
    const id = btn.dataset.id;
    if (!id) return;
    if (cardMenuFor === id && !menu.hidden) { closeCardMenu(); return; }
    const l = lineById(id);
    if (!l) return;
    closeCardMenu();
    const latest = latestRound(id);
    const noRound = !latest;
    cardMenuFor = id;
    btn.classList.add('on');
    btn.setAttribute('aria-expanded', 'true');
    menu.innerHTML = `
      <div class="cm-head" title="${esc(l.title)}">${esc(l.title || '未命名素材包')}</div>
      <button type="button" class="cm-item" role="menuitem" data-menu="edit"><span>✎</span>编辑这条素材包</button>
      <button type="button" class="cm-item" role="menuitem" data-menu="star"><span>${l.starred ? '★' : '☆'}</span>${l.starred ? '取消收藏' : '收藏'}</button>
      <button type="button" class="cm-item" role="menuitem" data-menu="copy-prompt" ${noRound ? 'disabled' : ''}><span>⧉</span>复制正向提示词</button>
      <button type="button" class="cm-item" role="menuitem" data-menu="copy-pack" ${noRound ? 'disabled' : ''}><span>⧉</span>复制整包（正负向 + 参数）</button>
      <div class="cm-sep"></div>
      <button type="button" class="cm-item danger" role="menuitem" data-menu="del"><span>✕</span>删除（移入回收站）</button>`;
    menu.hidden = false;
    const r = btn.getBoundingClientRect();
    const mw = menu.offsetWidth || 210;
    const mh = menu.offsetHeight || 220;
    let left = Math.min(window.innerWidth - mw - 8, Math.max(8, r.right - mw));
    let top = r.bottom + 6;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(top) + 'px';
  }
  const CARD_MENU_ACT = { edit: 'edit-line', star: 'star', 'copy-prompt': 'quick-prompt', 'copy-pack': 'quick-pack', del: 'del-line' };

  function renderAll(opts) {
    opts = opts || {};
    closeCardMenu();
    renderSidebar();
    const toolActive = state.view === 'splitter';
    syncSplitterPane(toolActive);
    if (toolActive) { $('#btnMulti').hidden = true; $('#multiBar').hidden = true; resetMulti(); return; }

    if (state.view === 'inbox') {
      resetMulti();
      $('#btnMulti').hidden = true;
      $('#multiBar').hidden = true;
      $('#gallery').hidden = true;
      $('#inboxList').hidden = false;
      $('#trashList').hidden = true;
      $('#titleText').textContent = '草稿暂存';
      $('#countText').textContent = `${DB.inbox.length} 条待归位`;
      renderInboxList();
      $('#empty').hidden = DB.inbox.length > 0;
      $('#detail').innerHTML = inboxDetailHTML();
      return;
    }
    if (state.view === 'trash') {
      resetMulti();
      $('#btnMulti').hidden = true;
      $('#multiBar').hidden = true;
      $('#gallery').hidden = true;
      $('#inboxList').hidden = true;
      $('#trashList').hidden = false;
      $('#titleText').textContent = '回收站';
      $('#countText').textContent = `${trashList().length} 条可恢复`;
      renderTrashList();
      $('#empty').hidden = true;
      $('#detail').innerHTML = trashDetailHTML();
      return;
    }
    $('#btnMulti').hidden = false;
    pruneMultiSel();
    $('#gallery').hidden = false;
    $('#gallery').classList.toggle('view-final', state.view === 'final'); // v0.2.30：最终定稿视图用独立的行间距
    $('#inboxList').hidden = true;
    $('#trashList').hidden = true;

    let list = getList();
    currentList = list;
    let title = '全部收集';
    if (state.view === 'final') title = '最终定稿';
    if (state.folder) title = state.folder;
    if (state.tag) title = `标签 · ${state.tag}`;
    $('#titleText').textContent = title;
    $('#countText').textContent = `${list.length} 条`;
    const fi = $('#fltInfo');
    if (fi) {
      const flt = state.filters;
      fi.textContent = (flt.tool || flt.ar || flt.time) ? `筛选后剩 ${list.length} 条` : '';
    }

    if (list.length && !list.some((l) => l.id === state.lineId)) {
      // 选中第一条：筛选结果只取决于 view / folder / tag / query / sort，不随选中项变化，不必重算第二次 getList()
      selectLine(list[0].id);
    }
    const changedLine = opts.forceTop || false;
    // 列表条件变了才回到第一页并从顶部看；只是选中某条时保留已加载页数与滚动位置
    const gkey = [state.view, state.folder || '', state.tag || '', state.sort, state.mode, state.query, state.filters.tool, state.filters.ar, state.filters.time].join('\u0001');
    const resetGallery = gkey !== galleryKey;
    if (resetGallery) { galleryKey = gkey; galleryShown = GALLERY_PAGE; }
    if (galleryShown < GALLERY_PAGE) galleryShown = GALLERY_PAGE;
    const galleryEl = $('#gallery');
    const prevGalleryTop = resetGallery ? 0 : galleryEl.scrollTop;
    // cardHTML 还会用到 multiOn（决定是否渲染勾选框）；选中高亮不重建节点，命中缓存后只改 class
    const gHtmlKey = gkey + '\u0002' + galleryShown + '\u0002' + (multiOn ? '1' : '0');
    if (galleryHtmlCache && galleryHtmlCache.db === DB && galleryHtmlCache.key === gHtmlKey) {
      // 命中：DOM 里还是同一份卡片，保留节点（滚动位置、图片都不动），只同步「当前选中」高亮
      $$('#gallery .card').forEach((c) => c.classList.toggle('selected', c.dataset.id === state.lineId));
    } else {
      galleryHtmlCache = { db: DB, key: gHtmlKey, html: galleryHTML(list) };
      galleryEl.innerHTML = galleryHtmlCache.html;
    }
    galleryEl.scrollTop = prevGalleryTop;
    paintMulti();
    $('#empty').hidden = list.length > 0;
    if (!list.length) {
      $('#detail').innerHTML = `<div class="empty" style="padding-bottom:0;height:100%">
        <div class="empty-art">◌</div><b>没有可显示的素材包</b><span>换个筛选条件试试</span></div>`;
      return;
    }
    const keep = $('#detail').scrollTop;
    $('#detail').innerHTML = detailHTML();
    $('#detail').scrollTop = changedLine ? 0 : keep;
    $('#detail').hidden = false;
  }

  function selectLine(id) {
    state.lineId = id;
    const rs = roundsOf(id);
    state.roundId = rs.length ? rs[rs.length - 1].id : null;
    state.detailTab = 'out';
    state.detailOutIdx = 0;
  }

  /* ============================================================
     交互
     ============================================================ */

  /* ---------- 左侧栏 ---------- */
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

  /* ============================================================
     v0.2.22 归属管理：文件夹（新建 / 重命名 / 删除 / 合并）、标签（自动规则 + 重命名 / 删除）、标题
     规则：文件夹名 1–16 字（建议 2–12）；标签 1–8 字、数量不限；改名 = 批量改同一字段，不碰提示词 / 轮次 / 图片
     ============================================================ */
  const UNCLASSIFIED = '未分类';
  function normLabel(v) { return String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function normTag(v) { return normLabel(String(v == null ? '' : v).replace(/^[#＃]+/, '')); }
  const hasWordChar = (t) => /[A-Za-z0-9\u3400-\u9fff\uf900-\ufaff]/.test(t);
  function folderNameErr(n) {
    if (!n) return '名称不能为空';
    if (Array.from(n).length > 16) return '名称最多 16 个字';
    if (!hasWordChar(n)) return '名称里至少要有一个文字或数字';
    if (n === UNCLASSIFIED) return '「未分类」是系统保留名，不能使用';
    return '';
  }
  function tagNameErr(n) {
    if (!n) return '标签不能为空';
    if (Array.from(n).length > 8) return '标签最多 8 个字';
    if (!hasWordChar(n)) return '标签里至少要有一个文字或数字';
    return '';
  }
  /** 库里可选的文件夹：登记的在前（含还没放东西的新建分类），老数据里只在素材包上出现的补在后面；不含未分类 */
  function folderList() {
    const out = [];
    ((DB && DB.folders) || []).forEach((f) => { const n = normLabel(f); if (n && n !== UNCLASSIFIED && !out.includes(n)) out.push(n); });
    (DB.lines || []).forEach((l) => { const n = normLabel(l && l.folder); if (n && n !== UNCLASSIFIED && !out.includes(n)) out.push(n); });
    return out;
  }
  function folderOptionsHTML(selected) {
    const list = folderList();
    const sel = selected || UNCLASSIFIED;
    if (sel !== UNCLASSIFIED && !list.includes(sel)) list.push(sel);
    let html = list.map((f) => `<option value="${esc(f)}"${f === sel ? ' selected' : ''}>${esc(f)}</option>`).join('');
    html += `<option value="${UNCLASSIFIED}"${sel === UNCLASSIFIED ? ' selected' : ''}>${UNCLASSIFIED}</option>`;
    html += '<option value="__new__">＋ 新建分类…</option>';
    return html;
  }
  function fillFolderSelect(sel, selected) {
    if (!sel) return;
    const want = selected || UNCLASSIFIED;
    sel.innerHTML = folderOptionsHTML(want);
    sel.value = want;
    if (sel.value !== want) sel.value = UNCLASSIFIED;
  }
  /** 当前库里所有标签 + 各自条数（多的在前） */
  function allTagsWithCount() {
    const map = new Map();
    (DB.lines || []).forEach((l) => (l.tags || []).forEach((t) => { map.set(t, (map.get(t) || 0) + 1); }));
    const names = [];
    const seen = new Set();
    (Array.isArray(DB.tagIndex) ? DB.tagIndex : []).forEach((t) => { if (t && !seen.has(t)) { seen.add(t); names.push(t); } });
    (DB.lines || []).forEach((l) => (l.tags || []).forEach((t) => { if (t && !seen.has(t)) { seen.add(t); names.push(t); } }));
    return names.map((tag) => ({ tag, n: map.get(tag) || 0 })).sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag, 'zh'));
  }

  /* ---------- 通用小弹窗（输入名称 / 确认） ---------- */
  let dlgCfg = null;
  let dlgArmed = false;
  /* v0.4.10 输入框候选下拉：点输入框列出全部可选项（如已有文件夹 + 未分类 + 新建分类…） */
  let dlgSuggest = null; // { items: string[], newLabel: string }
  let dlgSugOpen = false;
  let dlgSugIdx = -1;
  let dlgSugRows = []; // [{ val, isNew, el }]
  function dlgSugClose() {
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
  function dlgSugRowsHtml(q) {
    const kw = String(q || '').trim().toLowerCase();
    const items = dlgSuggest.items.filter((v) => !kw || v.toLowerCase().includes(kw));
    return items;
  }
  function dlgSugRender(q) {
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
  function dlgSugMove(step) {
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
  function dlgSugPick(val) {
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
  function openDialog(cfg) {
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
  function dlgResetArm() {
    if (!dlgArmed) return;
    dlgArmed = false;
    $('#dlgErr').textContent = '';
    if (dlgCfg) $('#dlgOk').textContent = dlgCfg.okText || '确定';
  }
  async function submitDialog() {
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
    const t = e.target;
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

  function openNewFolderDialog(afterPick) {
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
  function openFolderRenameDialog(oldName) {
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
  function openFolderDeleteDialog(name) {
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
  async function undoFolderDelete(name, lineIds, inboxIds) {
    const res = await PV.folderRestore(name, lineIds, inboxIds);
    if (!res || !res.ok) { toast((res && res.error) || '撤销失败'); return; }
    setDB(res.db);
    renderAll({ forceTop: true });
    if (!$('#editMask').hidden && ed.lineId) { const l = lineById(ed.lineId); if (l) fillFolderSelect($('#edFolder'), l.folder || UNCLASSIFIED); }
    toast(res.moved ? `已撤销：文件夹「${name}」已恢复 · ${res.moved} 条素材包已归位` : `已撤销：文件夹「${name}」已恢复`);
  }
  function openTagRenameDialog(oldName) {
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
  function openTagDeleteDialog(name) {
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
  async function undoTagDelete(name, lineIds) {
    const res = await PV.tagRestore(name, lineIds);
    if (!res || !res.ok) { toast((res && res.error) || '撤销失败'); return; }
    setDB(res.db);
    renderAll({ forceTop: true });
    const skipNote = res.skipped ? `（${res.skipped} 条素材包未加回）` : '';
    toast(res.moved ? `已撤销：标签「${name}」已恢复 · ${res.moved} 条素材包已加回${skipNote}` : `已撤销：标签「${name}」已恢复${skipNote}`);
  }

  /* ---------- 标签规则弹窗（自动列出规则 + 词库 + 当前全部标签） ---------- */
  let TAG_RULES_CACHE = null;
  async function openTagRules() {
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
  $('#btnSplitter').addEventListener('click', openSplitterTool);
  $('#btnCapture').addEventListener('click', openCapture);
  $('#btnOpenData').addEventListener('click', () => { PV.openData(); });

  /* ---------- v0.2.26 团队同步：开关（绿开/红关）+ 状态行（点文字立刻检测收取） ---------- */
  let syncBusy = false;
  let syncStateCache = null;
  function syncWhenText(ts) {
    if (!ts) return '';
    try {
      const d = new Date(Number(ts));
      const p = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    } catch (_) { return ''; }
  }
  /* v0.6.3：共享位置可配置后，同步状态多了一种「未设置」（configured === false）：灰点提示去设置，不算出错 */
  function syncPaintStatus(c) {
    const dot = $('#syncStateDot'), txt = $('#syncStateText'), btn = $('#syncState');
    if (!dot || !txt || !btn) return;
    dot.classList.remove('red', 'green', 'gray');
    if (c.configured === false) {
      dot.classList.add('gray');
      txt.textContent = '未设置共享位置 · 点此设置';
      btn.title = '还没设置团队同步的共享文件夹；点这里打开「参数设置 → 团队同步 · 共享文件夹」';
    } else if (c.online === false) {
      dot.classList.add('red');
      txt.textContent = '共享地址连不上 · 点此重试';
      btn.title = `连不上 ${c.dir || ''}（本地照常用）；点击立即重试`;
    } else if (c.hasUpdate) {
      dot.classList.add('red');
      txt.textContent = `数据更新 ${syncWhenText(c.updateAt || Date.now())}`;
      btn.title = '共享里有同事的新数据，点击立即收取';
    } else {
      dot.classList.add('green');
      txt.textContent = `已更新 ${syncWhenText(c.lastSyncAt || Date.now())}`;
      btn.title = '已是最新；点击再检测一次共享是否有更新';
    }
  }
  /* v0.6.3：保存失败时的那句原因先「钉」在提示行上（sticky），不被后台定时同步推来的状态刷新冲掉；
     再次保存、改输入框或重新打开设置时清掉 */
  let syncHintSticky = '';
  function setSyncHint(text, kind, sticky) {
    const hint = $('#setSyncHint');
    if (!hint) return;
    hint.textContent = text || '';
    hint.classList.remove('warn', 'ok');
    if (kind === 'warn') hint.classList.add('warn');
    else if (kind === 'ok') hint.classList.add('ok');
    syncHintSticky = sticky ? String(text || '') : '';
  }
  /* v0.6.3：参数设置里的「团队同步 · 共享文件夹」一栏——标题后的状态字、提示语、输入框内容都以当前同步状态为准 */
  function paintSyncSettings(st) {
    const c = st || syncStateCache || {};
    const tag = $('#setSyncState'), input = $('#setSyncDir');
    if (tag) tag.textContent = c.configured === false ? '未设置' : (c.online ? '已连接' : '连不上');
    const mask = $('#settingsMask');
    if (input && (!mask || mask.hidden) && document.activeElement !== input) input.value = c.dir || '';
    if (syncHintSticky) return; // 保存失败原因还在提示行上，后台状态刷新不覆盖它
    if (c.configured === false) setSyncHint('现在还没有设置共享位置，软件只在本机使用；填好路径点「保存」即可开始团队同步。', '');
    else if (!c.online) setSyncHint('已保存：' + (c.dir || '') + '（当前打不开：共享盘没连上 / 没权限 / 路径不对？本地照常用）', 'warn');
    else setSyncHint('已连接：' + (c.dir || ''), 'ok');
  }
  function renderSyncState(st) {
    if (st) syncStateCache = st;
    const c = syncStateCache || {};
    const on = c.upload !== false;
    const tg = $('#syncToggle');
    if (tg) {
      tg.classList.toggle('on', on);
      tg.setAttribute('aria-pressed', on ? 'true' : 'false');
      tg.title = `自动同步：${on ? '开（每 60 分钟自动收取，每天 12:00、19:30 自动上传到共享）' : '关（只保存在本地电脑，不自动收取 / 上传）'}\n共享位置：${c.dir || '未设置（到「参数设置 → 团队同步」里填写）'}`;
      const lbl = $('#syncToggleText');
      if (lbl) lbl.textContent = on ? '同步开' : '同步关';
    }
    syncPaintStatus(c);
    paintSyncSettings(c);
    const td = $('#teamDot');
    if (td) { const n = (Number(c.pending) || 0) + (Number(c.conflicts) || 0); td.hidden = !(n > 0); }
  }
  async function refreshSyncState() {
    try { renderSyncState(await PV.syncState()); } catch (_) {}
  }
  async function toggleSyncUpload() {
    if (syncBusy) return;
    syncBusy = true;
    try {
      const cur = !syncStateCache || syncStateCache.upload !== false;
      const res = await PV.syncSetUpload(!cur);
      if (res && res.ok) {
        if (res.state) renderSyncState(res.state);
        else if (syncStateCache) renderSyncState(Object.assign({}, syncStateCache, { upload: res.upload }));
        if (!cur) toast((syncStateCache && syncStateCache.configured === false)
          ? '同步已开启；不过还没设置共享文件夹，到「参数设置 → 团队同步」里填好位置后才会自动收发'
          : '同步已开启：每 60 分钟自动收取，每天 12:00、19:30 自动上传到共享');
        else toast('同步已关闭：不会自动收取 / 上传，数据只保存在本地电脑');
      } else toast('切换失败，请再试一次');
    } catch (_) { toast('切换失败，请再试一次'); }
    finally {
      syncBusy = false;
      // v0.7.2：团队面板开着时，面板里的开关与说明文字跟着刷新（和底栏开关是同一个状态）
      const tm = $('#teamMask');
      if (tm && !tm.hidden) await refreshTeamPanel();
    }
  }
  async function syncCheckNow() {
    if (syncBusy) return;
    // v0.6.3：还没设置共享位置 → 不扫描，直接把「参数设置」打开到「团队同步 · 共享文件夹」并聚焦输入框
    if (syncStateCache && syncStateCache.configured === false) {
      syncHintSticky = '';
      $('#settingsMask').hidden = false;
      paintSyncSettings(syncStateCache);
      const input = $('#setSyncDir');
      if (input) { input.focus(); if (input.select) input.select(); }
      return;
    }
    syncBusy = true;
    const btn = $('#syncState');
    if (btn) btn.disabled = true;
    try {
      // 已知共享里有更新：先把红字「数据更新 [时间]」显示出来，收完再切绿色「已更新 [时间]」
      if (syncStateCache && syncStateCache.online && syncStateCache.hasUpdate) {
        syncPaintStatus({ configured: true, online: true, hasUpdate: true, updateAt: syncStateCache.updateAt || Date.now(), dir: syncStateCache.dir });
      }
      const out = await PV.syncScan();
      const res = (out && out.res) || { ok: false, error: '收取失败' };
      if (out && out.state) renderSyncState(out.state);
      if (!res.ok) {
        // 连不上共享：按要求忽略这个错误，不弹报错，只把状态行更新为离线提示
      } else {
        if (res.added || res.updated) {
          toast(`已收回：新增 ${res.added} 条、更新 ${res.updated} 条（新增的放在「团队同步」文件夹）`);
        } else toast(res.msg || '共享里没有新内容');
        if (out && out.db) { setDB(out.db); renderAll(); }
      }
    } catch (_) {}
    finally { syncBusy = false; if (btn) btn.disabled = false; }
  }
  /* ---------- v0.7.0 团队化：团队协作面板（#teamMask） ---------- */
  let teamBusy = false;
  function teamTime(ts) { return ts ? syncWhenText(ts) : '—'; }
  function paintTeamPanel(p) {
    if (!p) return;
    const nameEl = $('#teamName'), dirEl = $('#teamDir');
    if (nameEl && document.activeElement !== nameEl) nameEl.value = p.name || '';
    if (dirEl) {
      dirEl.textContent = p.configured === false ? '未设置（到「参数设置 → 团队同步」里填写）' : (p.dir || '');
      dirEl.title = p.dir || '';
      dirEl.classList.toggle('warn', p.configured !== false && !p.online);
    }
    const lr = $('#teamLastRecv'), ls = $('#teamLastSend'), tid = $('#teamId');
    if (lr) lr.textContent = '最近收取：' + (p.lastSyncAt ? syncWhenText(p.lastSyncAt) : '还没收过');
    if (ls) ls.textContent = '最近发送：' + (p.lastSendAt ? `${syncWhenText(p.lastSendAt)}（${p.lastSendCount || 0} 条）` : '还没发过');
    if (tid) tid.textContent = '我的标识：' + (p.installId || '—');
    // v0.7.2：面板里的自动同步开关 / 说明文字与底栏「同步开 / 同步关」是同一个状态（p.upload）
    const autoOn = p.upload !== false;
    const at = $('#teamAutoToggle'), atx = $('#teamAutoText');
    if (at) {
      at.classList.toggle('on', autoOn);
      at.setAttribute('aria-pressed', autoOn ? 'true' : 'false');
      at.title = `自动同步：${autoOn ? '开' : '关'}（和窗口底部状态栏的「同步开 / 同步关」是同一个开关，点一下切换）`;
      if (atx) atx.textContent = autoOn ? '同步开' : '同步关';
    }
    const hint = $('#teamHint');
    if (hint) {
      hint.textContent = p.configured === false
        ? '还没设置共享位置：先到「参数设置 → 团队同步 · 共享文件夹」里填好位置，下面的按钮才能用。'
        : (!p.online ? '共享位置现在打不开（共享盘没连上 / 没权限？）；本地照常用，连上后再收发。'
          : (autoOn
            ? '自动同步已开（和底栏「同步开」同一个开关）：每 60 分钟自动收取一次，每天 12:00 / 19:30 自动上传；也可以随时点上面的按钮手动收发。'
            : '自动同步已关（和底栏「同步关」同一个开关）：不会自动收取 / 上传，数据只保存在本机；需要时可点上面的「立即收取」「立即发送我的改动」手动收发一次。'));
      hint.className = 'team-hint' + ((p.configured === false || !p.online) ? ' warn' : '');
    }
    const cf = Array.isArray(p.conflicts) ? p.conflicts : [];
    const cfEl = $('#teamConflicts');
    if (cfEl) {
      cfEl.innerHTML = `<div class="team-block-head"><b>版本不一致提示</b><span>${cf.length ? `${cf.length} 条与同事版本不一致：已保留你的版本，不会自动覆盖；需要的话请和同事对一下` : '没有和同事版本不一致的素材包'}</span></div>`
        + (cf.length ? `<ul class="team-list">${cf.map((x) => `<li><b>${esc(x.title || '未命名')}</b><span>来自 ${esc(x.sender || '同事')} · ${esc(teamTime(x.at))} · 对方更新于 ${esc(teamTime(x.theirs))}，你这边 ${esc(teamTime(x.mine))}</span></li>`).join('')}</ul>` : '');
    }
    const mb = Array.isArray(p.myBundles) ? p.myBundles : [];
    const rcEl = $('#teamReceipts');
    if (rcEl) {
      rcEl.innerHTML = `<div class="team-block-head"><b>我的发送回执</b><span>${mb.length ? `最近发出的 ${mb.length} 个包 · 同事收到后会自动签收` : '还没发过包；点「立即发送我的改动」或等自动上传'}</span></div>`
        + (mb.length ? `<ul class="team-list">${mb.map((b) => {
          const acks = Array.isArray(b.acks) ? b.acks : [];
          return `<li><b>${esc(teamTime(b.at))}</b><span>${esc(String(b.name))}（${b.lines} 条）· ${acks.length ? `已送达 ${acks.length} 人：${acks.map((a) => esc(a.name)).join('、')}` : '等待同事收取'}</span></li>`;
        }).join('')}</ul>` : '');
    }
    const dyn = Array.isArray(p.dyn) ? p.dyn : [];
    const dyEl = $('#teamDyn');
    if (dyEl) {
      dyEl.innerHTML = `<div class="team-block-head"><b>团队动态</b><span>最近 ${dyn.length} 条收发记录</span></div>`
        + (dyn.length ? `<ul class="team-list">${dyn.map((x) => `<li><b>${esc(teamTime(x.at))}</b><span class="team-dyn-${esc(x.kind || 'recv')}">${esc(x.text || '')}</span></li>`).join('')}</ul>` : '<div class="team-empty">还没有收发记录</div>');
    }
  }
  async function refreshTeamPanel() {
    try {
      const out = await PV.syncPanel();
      if (out && out.ok && out.panel) {
        const p = out.panel;
        paintTeamPanel(p);
        // 底栏状态灯也跟着面板数据刷新（panel 内含 state 的全部字段，conflicts 换成条数）
        const st = Object.assign({}, p, { conflicts: (Array.isArray(p.conflicts) ? p.conflicts.length : 0) });
        renderSyncState(st);
      }
    } catch (_) {}
  }
  async function openTeamPanel() {
    const mask = $('#teamMask');
    if (!mask) return;
    mask.hidden = false;
    await refreshTeamPanel();
  }
  async function teamScanNow() {
    if (teamBusy) return;
    teamBusy = true;
    const btn = $('#teamScan');
    if (btn) btn.disabled = true;
    try {
      const out = await PV.syncScan();
      const res = (out && out.res) || { ok: false, error: '收取失败' };
      if (out && out.state) renderSyncState(out.state);
      if (!res.ok) {
        toast(res.unset ? '还没设置共享位置：先到「参数设置 → 团队同步」里填写' : (res.offline ? '共享地址暂时连不上（本地照常用）' : (res.error || '收取失败')));
      } else {
        const cN = Number(res.conflicts) || 0;
        if ((res.added || res.updated) && cN) toast(`已收回：新增 ${res.added} 条、更新 ${res.updated} 条；另有 ${cN} 条与同事版本不一致，已保留你的版本`);
        else if (res.added || res.updated) toast(`已收回：新增 ${res.added} 条、更新 ${res.updated} 条（新增的放在「团队同步」文件夹）`);
        else if (cN) toast(`${cN} 条与同事版本不一致，已保留你的版本（详情见团队面板）`);
        else toast(res.msg || '共享里没有新内容');
        if (out && out.db) { setDB(out.db); renderAll(); }
      }
    } catch (_) { toast('收取失败，请再试一次'); }
    finally { teamBusy = false; if (btn) btn.disabled = false; await refreshTeamPanel(); }
  }
  async function teamSendNow() {
    if (teamBusy) return;
    teamBusy = true;
    const btn = $('#teamSend');
    if (btn) btn.disabled = true;
    try {
      const out = await PV.syncSendNow();
      const res = (out && out.res) || { ok: false, error: '发送失败' };
      if (out && out.state) renderSyncState(out.state);
      if (res.ok) toast(res.sent > 0 ? `已发送 ${res.sent} 条素材包（图片 ${res.images || 0} 张）到共享文件夹` : (res.msg || '没有新改动需要发送'));
      else toast(res.error || '发送失败');
    } catch (_) { toast('发送失败，请再试一次'); }
    finally { teamBusy = false; if (btn) btn.disabled = false; await refreshTeamPanel(); }
  }
  async function teamSaveName() {
    const input = $('#teamName');
    if (!input) return;
    const btn = $('#teamNameSave');
    if (btn) btn.disabled = true;
    try {
      const r = await PV.syncSetName(input.value);
      if (r && r.state) renderSyncState(r.state);
      if (r && r.ok) { toast(r.changed ? `已保存署名：${r.name}` : `署名没变：${r.name}`); input.value = r.name || input.value; }
      else toast((r && r.error) || '保存署名失败');
    } catch (_) { toast('保存署名失败，请再试一次'); }
    finally { if (btn) btn.disabled = false; await refreshTeamPanel(); }
  }
  async function teamOpenDir() {
    try {
      const r = await PV.syncOpenShare();
      if (r && r.ok) return;
      if (r && r.selfTest) { toast('自检模式不打开资源管理器'); return; }
      if (r && r.unset) { toast('还没设置共享位置：先到「参数设置 → 团队同步」里填写'); return; }
      toast((r && r.error) || '打不开共享文件夹');
    } catch (_) { toast('打不开共享文件夹'); }
  }
  async function teamExportBoard() {
    const btn = $('#teamBoard');
    if (btn) btn.disabled = true;
    try {
      const r = await PV.syncExportBoard();
      if (r && r.ok) toast(r.opened ? `已导出团队看板：${r.name}（已用默认浏览器打开）` : `已导出团队看板：${r.name}`);
      else toast((r && r.error) || '导出团队看板失败');
    } catch (_) { toast('导出团队看板失败'); }
    finally { if (btn) btn.disabled = false; }
  }
  $('#btnTeam').addEventListener('click', openTeamPanel);
  $('#teamAutoToggle').addEventListener('click', toggleSyncUpload); // v0.7.2：面板开关与底栏开关同一个
  $('#teamNameSave').addEventListener('click', teamSaveName);
  $('#teamName').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); teamSaveName(); } });
  $('#teamOpenDir').addEventListener('click', teamOpenDir);
  $('#teamScan').addEventListener('click', teamScanNow);
  $('#teamSend').addEventListener('click', teamSendNow);
  $('#teamBoard').addEventListener('click', teamExportBoard);

  $('#syncToggle').addEventListener('click', toggleSyncUpload);
  $('#syncState').addEventListener('click', syncCheckNow);
  // 后台定时：每 60 分钟自动检测收件；每天 12:00 / 19:30 按开关自动上传；结果都会推到这里刷新界面
  PV.onSyncState((payload) => {
    const res = payload && payload.res;
    if (payload && payload.state) renderSyncState(payload.state);
    // v0.7.2：面板开着时，后台/底栏状态变化也同步刷新面板（开关与说明文字不会停在旧状态）
    if (payload && payload.state) { const tm0 = $('#teamMask'); if (tm0 && !tm0.hidden) refreshTeamPanel(); }
    if (!res || !res.ok) return;
    // v0.3.2 修复：自动上传（type:'send'，带 sent 字段）与自动收件分开处理。
    // 上传结果里的 images 是「发出的图片数」，原来会被上面的 images 条件当成收到新素材而误刷新、误报。
    if (res.type === 'send' || typeof res.sent === 'number') {
      if (res.manual) return; // v0.7.0：团队面板手动点发送，结果提示由面板自己弹，这里不重复
      if (res.sent > 0) toast(`团队同步：已自动上传 ${res.sent} 条素材包（图片 ${res.images || 0} 张）`);
      return;
    }
    if (res.conflicts > 0) toast(`${res.conflicts} 条与同事版本不一致，已保留你的版本（详情见「团队」面板）`);
    if (!(res.added || res.updated || res.images)) { const tm = $('#teamMask'); if (tm && !tm.hidden) refreshTeamPanel(); return; }
    PV.getDB().then((db) => { if (db) { setDB(db); renderAll(); } }).catch(() => {});
    { const tm = $('#teamMask'); if (tm && !tm.hidden) refreshTeamPanel(); }
    toast(`团队同步：收到 ${res.added || 0} 条新素材${res.updated ? `、更新 ${res.updated} 条` : ''}（放在「团队同步」文件夹）`);
  });

  /* ---------- 搜索 ---------- */
  const PLACEHOLDER = {
    kw: '搜素材包：正负向词、标题、标签、模型，例如：水壶 拉丝',
    sem: '用一句话描述你要的画面，例如：白底 高级感 不锈钢小家电',
    fz: '模糊搜：记不全也能搜，字按顺序出现就算命中，例如：不锈电水壶 拉丝',
  };
  const MODE_TIP = {
    kw: '在标题、正负向词、变量与标签中精确匹配（多词为“且”）',
    sem: '语义召回：自动同义扩展 水壶 = 电水壶 = kettle，按命中程度排序',
    fz: '模糊匹配：每个词的字按先后顺序出现在同一段文字里就算命中（中间漏字也行），按相关度排序',
  };
  const searchInput = $('#search');
  let searchTimer = null;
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

  /* ---------- v0.4 筛选条（工具 / 比例 / 时间） ---------- */
  function applyFilterFromUI() {
    state.filters = { tool: $('#fltTool').value, ar: $('#fltAr').value, time: $('#fltTime').value };
    multiSel.clear();
    renderAll({ forceTop: true });
  }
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
    const t = e.target;
    if (t && t.closest && (t.closest('#cardMenu') || t.closest('[data-act="more-line"]'))) return;
    closeCardMenu();
  });
  function openHotkeys() { $('#hotkeyMask').hidden = false; }
  $('#btnHotkeys').addEventListener('click', openHotkeys);

  /* ---------- 画廊 ---------- */
  let galleryBusy = false; // v0.3.10：卡片「最终定稿」落盘期间互斥，连点不会重复提交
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

  /* ---------- 删除确认弹窗（防误删：必须输入「删除」两个字，默认焦点在取消） ---------- */
  const delState = { mode: 'trash', lineId: null, trashId: null, lineIds: [] };
  const DEL_MODES = {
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
  function openDelDialog(cfg) {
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
  function closeDelDialog() {
    $('#delMask').hidden = true;
    const inp = $('#delConfirmInput');
    if (inp) inp.value = '';
    const btn = $('#delConfirmBtn');
    if (btn) btn.disabled = true;
  }
  let delBusy = false; // v0.2.24：删除确认的异步落盘期间锁住，连点 / 回车连发不会重复提交
  async function confirmDel() {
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
  $('#delConfirmInput').addEventListener('input', (e) => {
    $('#delConfirmBtn').disabled = e.target.value.trim() !== '删除';
  });
  $('#delConfirmInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !$('#delConfirmBtn').disabled) { e.preventDefault(); confirmDel(); }
  });
  $('#delConfirmBtn').addEventListener('click', confirmDel);

  /* ---------- 详情面板（事件委托） ---------- */
  const detail = $('#detail');

  let detailBusy = false; // 详情操作互斥：连点「回滚 / 最终定稿 / 分享」不会重复提交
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

  // 变量输入：本地先改 + 记「待保存快照」防抖落盘；失焦 / 关闭窗口前立即冲盘
  const varTimers = new Map();
  function flushVarSave(lineId) {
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
  function scheduleVarSave(lineId) {
    const prev = varTimers.get(lineId);
    if (prev) clearTimeout(prev);
    varTimers.set(lineId, setTimeout(() => { varTimers.delete(lineId); flushVarSave(lineId); }, 420));
  }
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
    clearTimeout(toastTimer); toastTimer = null;
    clearTimeout(hideTimer); hideTimer = null;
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

  /* ---------- 复制整包（详情用已存数据；编辑弹窗用当前未保存内容） ---------- */
  async function copyPackAs(round, tool, override) {
    const text = await PV.pkgBuild(round.id, tool, override || null);
    await PV.copy(text);
    toast(`已复制 ${toolName(tool)} 整包 · 直接粘贴即可`);
  }

  /* ---------- 编辑轮次弹窗（完整编辑：图片池 + 提示词 + 参数 + 调用 + 对比） ---------- */
  function sameIds(a, b) {
    return a.length === b.length && a.every((x, i) => x === b[i]);
  }
  function slotsOutIds(r) {
    const s = (r && r.slots) || {};
    return Array.isArray(s.outputs) && s.outputs.length ? s.outputs.filter(Boolean) : (s.output ? [s.output] : []);
  }
  function slotsPoolIds(r) {
    const s = (r && r.slots) || {};
    const refsRaw = Array.isArray(s.refs) && s.refs.length ? s.refs.filter(Boolean) : (s.ref ? [s.ref] : []);
    const out = [];
    if (s.product) out.push(s.product);
    refsRaw.forEach((id) => { if (id && !out.includes(id)) out.push(id); });
    return out;
  }
  function editVal(id) { const el = $(id); return el ? el.value : ''; }
  function fmtSize(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  }
  function extTag(ext) {
    const s = String(ext || '').replace(/^\./, '').slice(0, 4).toUpperCase();
    return s || 'FILE';
  }
  function sameExtraFiles(a, b) {
    return a.length === b.length && a.every((f, i) => f.id === b[i].id && f.name === b[i].name && (Number(f.size) || 0) === (Number(b[i].size) || 0));
  }
  /** 右侧详情当前正在看的那张图（最终图页签看小图条选中的成品图；编辑图页签看编辑图） */
  function currentPreviewAsset(r) {
    if (!r) return null;
    if (state.detailTab === 'edit') return assetById(r.slots && r.slots.product);
    const outIds = slotsOutIds(r).filter((id) => assetById(id));
    if (!outIds.length) return null;
    const idx = Math.min(Math.max(0, Number(state.detailOutIdx) || 0), outIds.length - 1);
    return assetById(outIds[idx]);
  }
  function editOverride() {
    return {
      pos: editVal('#edMPos').trim(),
      neg: editVal('#edMNeg').trim(),
      paramsText: editVal('#edMParams').trim(),
      seed: editVal('#edMSeed').trim(),
    };
  }
  function metaOverride() {
    const fsel = $('#edFolder');
    const f = fsel && fsel.value && fsel.value !== '__new__' ? fsel.value : UNCLASSIFIED;
    return { title: editVal('#edTitle').trim(), folder: f, tags: ed.tags.slice() };
  }
  function isMetaDirty(l) {
    if (!l) return false;
    const m = metaOverride();
    const tags = Array.isArray(l.tags) ? l.tags : [];
    return m.title !== String(l.title || '') ||
      m.folder !== (l.folder || UNCLASSIFIED) ||
      m.tags.length !== tags.length || m.tags.some((t, i) => t !== tags[i]);
  }
  /* ---------- v0.3.10 标签栏 + 关键词提取（编辑弹窗 ed / 快速捕获 cap 共用同一套逻辑） ---------- */
  const TAG_SCOPES = {
    ed: {
      tags: '#edTags', input: '#edTagInput', add: '#edTagAdd', analyze: '#edTagAnalyze', title: '#edTitle',
      panel: '#edKwPanel', grid: '#edKwGrid', result: '#edKwResult', badge: '#edKwBadge', run: '#edKwRun', seg: '#edKwSeg',
      optStructure: '#edKwOptStructure', optDup: '#edKwOptDup', optContra: '#edKwOptContra', optMissing: '#edKwOptMissing',
      pos: '#edMPos',
    },
    cap: {
      tags: '#capTags', input: '#capTagInput', add: '#capTagAdd', analyze: '#capTagAnalyze', title: '#capTitle',
      panel: '#capKwPanel', grid: '#capKwGrid', result: '#capKwResult', badge: '#capKwBadge', run: '#capKwRun', seg: '#capKwSeg',
      optStructure: '#capKwOptStructure', optDup: '#capKwOptDup', optContra: '#capKwOptContra', optMissing: '#capKwOptMissing',
      pos: '#capPos',
    },
  };
  const tagStateOf = (scope) => (scope === 'cap' ? cap : ed);
  const scopeEl = (scope, key) => $(TAG_SCOPES[scope][key]);

  function renderTags(scope) {
    const wrap = scopeEl(scope, 'tags');
    if (!wrap) return;
    const s = tagStateOf(scope);
    wrap.innerHTML = s.tags.length
      ? s.tags.map((t) => `<span class="ed-tag"># ${esc(t)}<button type="button" class="ed-tag-x" data-act="tag-del" data-tag="${esc(t)}" title="移除这个标签">✕</button></span>`).join('')
      : '<span class="ed-tags-empty">还没有标签，可在下面输入添加</span>';
    markKwUsed(scope);
  }
  function loadEditMeta(l) {
    if (!l) return;
    ed.tags = (Array.isArray(l.tags) ? l.tags : []).slice();
    const t = $('#edTitle');
    if (t) t.value = l.title || '';
    fillFolderSelect($('#edFolder'), l.folder || UNCLASSIFIED);
    renderTags('ed');
    const z = $('#edTagInput');
    if (z) z.value = '';
    const sub = $('#edModalSub');
    if (sub) sub.textContent = `${l.title || '未命名'} · ${l.folder || UNCLASSIFIED} · 共 ${roundsOf(l.id).length} 轮`;
  }
  function addTagFromInput(scope) {
    const inp = scopeEl(scope, 'input');
    if (!inp) return;
    const s = tagStateOf(scope);
    const name = normTag(inp.value);
    if (!name) { toast('先输入标签名'); inp.focus(); return; }
    const err = tagNameErr(name);
    if (err) { toast(err); inp.focus(); return; }
    if (s.tags.includes(name)) { toast(`已经有「${name}」这个标签了`); inp.value = ''; return; }
    s.tags.push(name);
    inp.value = '';
    renderTags(scope);
    inp.focus();
  }
  function delTag(scope, name) {
    const s = tagStateOf(scope);
    const next = s.tags.filter((t) => t !== name);
    if (next.length === s.tags.length) return false;
    s.tags = next;
    renderTags(scope);
    return true;
  }
  /** 点关键词字段：还没加 → 加进上方标签栏；已在标签栏 → 再点一次从标签栏移除（v0.3.10） */
  function toggleKwTag(scope, w) {
    const word = String(w || '').trim();
    if (!word) return;
    const s = tagStateOf(scope);
    if (s.tags.includes(word)) {
      delTag(scope, word);
      toast(`已从标签栏移除「${word}」`);
      return;
    }
    const err = tagNameErr(word);
    if (err) { toast(err); return; }
    s.tags.push(word);
    renderTags(scope);
    toast(`已添加标签「${word}」`);
  }
  /** v0.4.4 标题智能填充：从正向提示词提取主体 + 一个修饰/场景，生成 ≤20 字标题填进标题栏；
      标题已有内容时不覆盖，而是用「 · 」追加在后面（已有相同内容时不再重复追加） */
  function smartFillTitle(scope) {
    const posEl = scopeEl(scope, 'pos');
    const titleEl = $(TAG_SCOPES[scope].title);
    const text = posEl ? posEl.value.trim() : '';
    if (!text) {
      toast('正向提示词是空的：先写点内容再点「智能填充」，或手动填写标题');
      if (posEl) posEl.focus();
      return null;
    }
    if (!KW || typeof KW.smartTitle !== 'function') { toast('智能填充模块没加载，重启软件再试'); return null; }
    const res = KW.smartTitle(text, 20);
    if (!res || !res.ok || !res.title) {
      toast('没有提取到可用的标题内容，请手动填写标题', { ms: 3000 });
      if (titleEl) titleEl.focus();
      return res;
    }
    if (!titleEl) return res;
    const gen = res.title;
    const cur = titleEl.value.trim();
    if (!cur) {
      titleEl.value = gen;
      toast(`智能填充标题：已填入「${gen}」`, { ms: 2800 });
    } else if (cur === gen || cur.includes(gen)) {
      toast(`标题里已经有「${gen}」了`, { ms: 2400 });
      titleEl.focus();
      return res;
    } else {
      let next = cur + ' · ' + gen;
      const maxAttr = Number(titleEl.getAttribute('maxlength')) || 0;
      let cutByMax = false;
      if (maxAttr > 0 && Array.from(next).length > maxAttr) {
        next = Array.from(next).slice(0, maxAttr).join('').trim();
        cutByMax = true;
      }
      titleEl.value = next;
      toast(cutByMax
        ? `智能填充标题：已追加（标题最多 ${maxAttr} 字，超出部分已截掉）`
        : `智能填充标题：已追加「${gen}」`, { ms: 2800 });
    }
    titleEl.focus();
    try { titleEl.setSelectionRange(titleEl.value.length, titleEl.value.length); } catch (_) {}
    return res;
  }
  /* ---------- v0.3.3 标签关键词提取（点「分析」展开面板；蓝底关键词点一下加到标签栏，再点一下移除） ---------- */
  function kwOpts(scope) {
    return {
      level: tagStateOf(scope).kw.level,
      structure: scopeEl(scope, 'optStructure') ? scopeEl(scope, 'optStructure').checked : true,
      dup: scopeEl(scope, 'optDup') ? scopeEl(scope, 'optDup').checked : true,
      contra: scopeEl(scope, 'optContra') ? scopeEl(scope, 'optContra').checked : true,
      missing: scopeEl(scope, 'optMissing') ? scopeEl(scope, 'optMissing').checked : true,
    };
  }
  function resetKw(scope) {
    tagStateOf(scope).kw = { open: false, done: false, level: 'std', stale: false, result: null };
    const p = scopeEl(scope, 'panel'); if (p) p.hidden = true;
    const g = scopeEl(scope, 'grid'); if (g) g.innerHTML = '';
    const r = scopeEl(scope, 'result'); if (r) r.textContent = '点「重新分析」按下面的正面提示词提取关键词';
    const b = scopeEl(scope, 'badge'); if (b) b.textContent = '0 类有 · 16 类未提及';
    const btn = scopeEl(scope, 'analyze'); if (btn) { btn.textContent = '分析'; btn.setAttribute('aria-expanded', 'false'); }
    const seg = scopeEl(scope, 'seg');
    if (seg) $$('[data-lv]', seg).forEach((x) => x.classList.toggle('on', x.dataset.lv === 'std'));
    ['optStructure', 'optDup', 'optContra', 'optMissing'].forEach((k) => { const el = scopeEl(scope, k); if (el) el.checked = true; });
  }
  function markKwUsed(scope) {
    const panel = scopeEl(scope, 'panel');
    if (!panel) return;
    const s = tagStateOf(scope);
    $$('.kw-chip', panel).forEach((c) => {
      const on = s.tags.includes(c.dataset.kw);
      c.classList.toggle('used', on);
      c.title = on ? '已在标签栏里（再点一次移除）' : '点击加到上方标签栏；已在标签栏时再点一次移除';
    });
  }
  function renderKwResult(scope) {
    const el = scopeEl(scope, 'result'); if (!el) return;
    const kw = tagStateOf(scope).kw;
    if (!kw.done || !kw.result) { el.textContent = '点「重新分析」按下面的正面提示词提取关键词'; return; }
    const res = kw.result;
    const parts = [];
    if (kw.stale) parts.push({ k: 'warn', text: '正面提示词有改动，点「重新分析」重新提取（下面是上次结果）' });
    if (res.empty) parts.push({ k: 'warn', text: '正向提示词是空的：先在下面的「正向提示词」里写点内容，再点「重新分析」' });
    else {
      parts.push({ k: 'info', text: `已分析（${KW && KW.LEVELS[res.level] ? KW.LEVELS[res.level].name : res.level}）：${res.has} 类有 · ${res.missing} 类未提及` });
      (res.notes || []).forEach((n) => parts.push(n));
    }
    el.innerHTML = parts.map((p) => `<span class="${p.k === 'warn' ? 'kw-warn' : ''}">${esc(p.text)}</span>`).join('<span class="kw-dot">·</span>');
  }
  function renderKwGrid(scope) {
    const grid = scopeEl(scope, 'grid'); if (!grid || !KW) return;
    const s = tagStateOf(scope);
    const res = s.kw.result;
    const byCat = (res && res.byCat) || {};
    grid.innerHTML = KW.CATEGORIES.map((cat) => {
      const kws = byCat[cat] || [];
      const chips = kws.length
        ? kws.map((w) => {
          const used = s.tags.includes(w);
          return `<button type="button" class="kw-chip${used ? ' used' : ''}" data-act="kw-add" data-kw="${esc(w)}" title="${used ? '已在标签栏里（再点一次移除）' : '点击加到上方标签栏；已在标签栏时再点一次移除'}">${esc(w)}</button>`;
        }).join('')
        : '<span class="kw-none">未提及</span>';
      return `<div class="kw-cell"><span class="kw-cat">${esc(cat)}</span><div class="kw-words">${chips}</div></div>`;
    }).join('');
    const badge = scopeEl(scope, 'badge');
    if (badge) badge.textContent = res ? `${res.has} 类有 · ${res.missing} 类未提及` : '0 类有 · 16 类未提及';
    renderKwResult(scope);
  }
  function runKwAnalyze(scope) {
    if (!KW || typeof KW.extract !== 'function') { toast('关键词提取模块没加载，重启软件再试'); return null; }
    // 提取主体固定为弹窗里的「正面提示词」（#edMPos / #capPos），不用标题兜底、不读负面提示词
    const posEl = scopeEl(scope, 'pos');
    const text = (posEl ? posEl.value : '').trim();
    const res = KW.extract(text, kwOpts(scope));
    const kw = tagStateOf(scope).kw;
    kw.result = res;
    kw.done = true;
    kw.stale = false;
    renderKwGrid(scope);
    return res;
  }
  function openKwPanel(scope) {
    const p = scopeEl(scope, 'panel'); if (!p) return;
    const kw = tagStateOf(scope).kw;
    kw.open = true;
    p.hidden = false;
    const btn = scopeEl(scope, 'analyze'); if (btn) { btn.textContent = '收起'; btn.setAttribute('aria-expanded', 'true'); }
    if (!kw.done) runKwAnalyze(scope); else renderKwGrid(scope);
  }
  function closeKwPanel(scope) {
    const kw = tagStateOf(scope).kw;
    kw.open = false;
    const p = scopeEl(scope, 'panel'); if (p) p.hidden = true;
    const btn = scopeEl(scope, 'analyze'); if (btn) { btn.textContent = '分析'; btn.setAttribute('aria-expanded', 'false'); }
  }
  function bindTagScope(scope) {
    const ref = TAG_SCOPES[scope];
    const add = $(ref.add), input = $(ref.input), analyze = $(ref.analyze), run = $(ref.run), seg = $(ref.seg), pos = $(ref.pos);
    if (add) add.addEventListener('click', () => addTagFromInput(scope));
    if (input) input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); addTagFromInput(scope); }
    });
    if (analyze) analyze.addEventListener('click', () => {
      if (tagStateOf(scope).kw.open) closeKwPanel(scope); else openKwPanel(scope);
    });
    if (run) run.addEventListener('click', () => { runKwAnalyze(scope); });
    if (seg) seg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-lv]');
      if (!b || !KW || !KW.LEVELS[b.dataset.lv]) return;
      const kw = tagStateOf(scope).kw;
      kw.level = b.dataset.lv;
      $$('[data-lv]', seg).forEach((x) => x.classList.toggle('on', x === b));
      if (kw.open) runKwAnalyze(scope);
    });
    ['optStructure', 'optDup', 'optContra', 'optMissing'].forEach((k) => {
      const el = $(ref[k]);
      if (el) el.addEventListener('change', () => { const kw = tagStateOf(scope).kw; if (kw.open && kw.done) runKwAnalyze(scope); });
    });
    // 只有正面提示词参与提取，改标题不算过期
    if (pos) pos.addEventListener('input', () => {
      const kw = tagStateOf(scope).kw;
      if (kw.open && kw.done && !kw.stale) { kw.stale = true; renderKwResult(scope); }
    });
  }
  async function saveEditMetaIfDirty(l) {
    if (!l || !isMetaDirty(l)) return { ok: true, changed: false };
    const m = metaOverride();
    if (!m.title) { toast('素材包标题不能为空'); $('#edTitle').focus(); return { ok: false, changed: false }; }
    const res = await PV.lineMeta(l.id, m);
    if (!res || !res.ok) { toast((res && res.error) || '归属信息保存失败'); return { ok: false, changed: false }; }
    setDB(res.db);
    loadEditMeta(lineById(l.id));
    return { ok: true, changed: true };
  }
  function isEditDirty() {
    const r = roundById(ed.roundId);
    if (!r) return false;
    if (isMetaDirty(lineById(r.line_id))) return true;
    if (!sameIds(ed.outIds, slotsOutIds(r)) || !sameIds(ed.refIds, slotsPoolIds(r))) return true;
    return editVal('#edMPos') !== String(r.pos || '') ||
      editVal('#edMNeg') !== String(r.neg || '') ||
      editVal('#edMParams') !== String(r.paramsText || '') ||
      editVal('#edMSeed') !== String(r.seed == null ? '' : r.seed) ||
      editVal('#edMNote') !== String(r.note || '') ||
      extraTextJoin(extraTextBoxValues('ed')) !== extraTextCanon(r.extraText) ||
      editVal('#edMSource').trim() !== String(r.sourceUrl || '') ||
      !sameExtraFiles(ed.extraFiles, Array.isArray(r.extraFiles) ? r.extraFiles : []) ||
      ed.tool !== (TOOLS[r.model] ? r.model : 'jimeng');
  }

  function renderEditVersions(l, r) {
    const rs = roundsOf(l.id);
    const tabs = $('#edVerTabs');
    if (tabs) {
      tabs.innerHTML = rs.map((x) => `<button class="rtab ${x.id === r.id ? 'on' : ''} ${x.status === 'final' ? 'final' : ''}" data-act="ed-pick-round" data-id="${x.id}" title="${esc(x.note)}">R${x.n}${x.status === 'final' ? ' ★' : ''}${x.verdict === 'up' ? '<i class="vd up">↑</i>' : x.verdict === 'down' ? '<i class="vd down">↓</i>' : ''}</button>`).join('');
    }
    const t = $('#edModalTitle'), s = $('#edModalSub');
    if (t) t.textContent = `编辑轮次 · R${r.n}`;
    if (s) s.textContent = `${l.title || '未命名'} · ${l.folder || '未分类'} · 共 ${rs.length} 轮`;
  }
  function renderEditCallbar(l, r) {
    const wrap = $('#edCallbar');
    if (wrap) wrap.innerHTML = callbarHTML(l, r, ed.tool, 'edToolSel');
  }
  function renderEditDiff(r) {
    const prev = r.parent_id ? roundById(r.parent_id) : null;
    const vops = $('#edVOps'), diffEl = $('#edDiff'), tip = $('#edVerTip');
    if (!prev) {
      if (vops) { vops.hidden = true; vops.innerHTML = ''; }
      if (diffEl) { diffEl.hidden = true; diffEl.innerHTML = ''; }
      if (tip) tip.textContent = `R${r.n} 是首版，没有上一轮可对比`;
      return;
    }
    const isLatest = ((latestRound(r.line_id) || {}).id === r.id);
    if (vops) {
      vops.hidden = false;
      vops.innerHTML = `<button class="mini-btn" data-act="ed-compare" ${r.diff ? '' : 'disabled'}>⇄ 与上一轮对比</button>
        <button class="mini-btn" data-act="ed-rollback" ${isLatest ? 'disabled' : ''}>↺ 回滚到此版</button>
        <button class="mini-btn ${r.status === 'final' ? 'is-final' : ''}" data-act="ed-final" ${r.status === 'final' ? 'disabled' : ''}>${r.status === 'final' ? '★ 已是最终定稿' : '设为最终定稿'}</button>`;
    }
    if (diffEl) {
      diffEl.hidden = false;
      diffEl.innerHTML = `<div class="d-block-head"><span>改动清单 <small>R${r.n} vs R${prev.n} · 保存时自动更新</small></span></div>
        ${r.diff ? `<div class="diff-sum">${esc(r.diff.summary)}</div><div class="diff-items">${diffItemsHTML(r.diff)}</div>` : '<div class="diff-empty">这一版还没有改动记录。</div>'}`;
    }
    if (tip) tip.textContent = `当前 R${r.n} · 与 R${prev.n} 的对比见下方`;
  }

  // v0.7.0 补充文件池（编辑弹窗 + 快速捕获共用）：不限数量，每行 4 格；当前行填满后自动追加下一行（4 格），依此类推
  // 每格支持：点格选文件 / 拖入 / 更换；右上角 ⤓ 下载（另存为窗口）、✕ 删除所选文件
  function extraSlotsHTML(files) {
    const rows = Math.floor(files.length / EXTRA_COLS) + 1;
    const slots = rows * EXTRA_COLS;
    let html = '';
    for (let i = 0; i < slots; i++) {
      const f = files[i];
      if (f) {
        html += `<div class="extra-slot filled" data-idx="${i}" title="${esc(f.name)} · ${esc(fmtSize(f.size))} · 点击更换文件；右上角 ⤓ 下载（另存为）/ ✕ 删除所选文件" role="button" tabindex="0">
          <span class="extra-badge">${esc(extTag(f.ext))}</span>
          <span class="extra-name">${esc(f.name)}</span>
          <span class="extra-ops">
            <button type="button" class="extra-dl" data-act="extra-save" data-idx="${i}" title="下载：打开另存为窗口，把这份文件另存一份" aria-label="下载（另存为）">⤓</button>
            <button type="button" class="extra-x" data-act="extra-del" data-idx="${i}" title="删除所选文件（从这一轮移除）" aria-label="删除所选文件">✕</button>
          </span>
        </div>`;
      } else {
        html += `<button type="button" class="extra-slot empty" data-act="extra-add" data-idx="${i}" title="第 ${i + 1} 个补充文件：点击选文件，或把文件拖到这里"><span class="extra-plus">＋</span><span class="extra-slot-hint">点此选文件 / 拖进来</span></button>`;
      }
    }
    return html;
  }
  function extraTipHTML(files) {
    return files.length
      ? `已附 <b>${files.length}</b> 个文件 · 已复制进库里 files 文件夹，原处文件不动 · 点格子可更换，右上角 ⤓ 下载（另存为）/ ✕ 删除所选文件`
      : '文件会复制一份进库里的 files 文件夹保存，你电脑上的原文件不动（任意格式，单个 ≤ 2048 MB，不限个数：每行 4 格，填满自动加一行）。';
  }
  function renderExtraPool(pool, tip, files) {
    if (!pool) return;
    pool.innerHTML = extraSlotsHTML(files);
    if (tip) tip.innerHTML = extraTipHTML(files);
  }
  function renderEditExtra() { renderExtraPool($('#edExtraPool'), $('#edExtraTip'), ed.extraFiles); }
  function renderCapExtra() { renderExtraPool($('#capExtraPool'), $('#capExtraTip'), state.capExtraFiles); }

  /* ---------- v0.7.1 文字补充：多个文本框（编辑弹窗 + 快速捕获共用） ----------
     保存时：各框内容去首尾空白、丢掉空框，再用「空一行」(\n\n) 拼成原来的 extraText 字符串；
     读取时：按空行把 extraText 拆回多个文本框。旧数据不用迁移，详情 / 分享快照 / 团队同步照旧用整段文字。 */
  const EXTRA_TEXT_MAX = 20; // 兜底上限：正常够用，防止误点加到几百个
  const EXTRA_TEXT_PH1 = '例如：这一轮顺手记下拍摄脚本 / 客户反馈 / 后续想试的方向…';
  const EXTRA_TEXT_PH2 = '继续补充：参考资料 / 客户反馈 / 下一轮想试的方向…';
  const extraTextStore = {
    ed: { list: () => $('#edExtraTextList'), firstId: 'edMExtraText' },
    cap: { list: () => $('#capExtraTextList'), firstId: 'capMExtraText' },
  };
  function extraTextBoxEls(which) {
    const c = extraTextStore[which === 'cap' ? 'cap' : 'ed'];
    const list = c ? c.list() : null;
    return list ? Array.from(list.querySelectorAll('textarea')) : [];
  }
  function extraTextBoxValues(which) { return extraTextBoxEls(which).map((t) => t.value); }
  function extraTextJoin(vals) {
    return (Array.isArray(vals) ? vals : []).map((v) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim()).filter(Boolean).join('\n\n');
  }
  function extraTextSplit(text) {
    const raw = String(text == null ? '' : text).replace(/\r\n/g, '\n').trim();
    if (!raw) return [''];
    const parts = raw.split(/\n[ \t]*\n+/).map((x) => x.trim()).filter(Boolean);
    return parts.length ? parts : [''];
  }
  function extraTextCanon(text) { return extraTextSplit(text).filter(Boolean).join('\n\n'); }
  function renderExtraTextBoxes(which, values) {
    const c = extraTextStore[which === 'cap' ? 'cap' : 'ed'];
    const list = c ? c.list() : null;
    if (!list) return;
    const vals = Array.isArray(values) && values.length ? values : [''];
    list.innerHTML = '';
    vals.forEach((v, i) => {
      let ta;
      if (i === 0) {
        ta = document.createElement('textarea');
        ta.className = 'extra-text-box';
        ta.id = c.firstId;
        list.appendChild(ta);
      } else {
        const item = document.createElement('div');
        item.className = 'extra-text-item';
        item.dataset.idx = String(i);
        const bar = document.createElement('div');
        bar.className = 'extra-text-bar';
        const lab = document.createElement('span');
        lab.textContent = `补充 ${i + 1}`;
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'extra-text-del';
        del.dataset.idx = String(i);
        del.title = '删除这个文字补充（只删这个文本框，不影响第一个）';
        del.setAttribute('aria-label', `删除补充 ${i + 1}`);
        del.textContent = '✕ 删除';
        bar.appendChild(lab);
        bar.appendChild(del);
        item.appendChild(bar);
        ta = document.createElement('textarea');
        ta.className = 'extra-text-box';
        item.appendChild(ta);
        list.appendChild(item);
      }
      ta.rows = 3;
      ta.placeholder = i === 0 ? EXTRA_TEXT_PH1 : EXTRA_TEXT_PH2;
      ta.value = String(v == null ? '' : v);
    });
  }
  function extraTextBoxAdd(which) {
    const w = which === 'cap' ? 'cap' : 'ed';
    const vals = extraTextBoxValues(w);
    if (vals.length >= EXTRA_TEXT_MAX) { toast(`文字补充最多 ${EXTRA_TEXT_MAX} 个文本框，已够用`); return; }
    vals.push('');
    renderExtraTextBoxes(w, vals);
    const els = extraTextBoxEls(w);
    const last = els[els.length - 1];
    if (last) { try { last.focus(); if (last.scrollIntoView) last.scrollIntoView({ block: 'nearest' }); } catch (_) {} }
  }
  function extraTextBoxDel(which, idx) {
    const w = which === 'cap' ? 'cap' : 'ed';
    const vals = extraTextBoxValues(w);
    const i = Number(idx);
    if (!(i > 0) || i >= vals.length) return; // 第一个文本框始终保留，不删
    vals.splice(i, 1);
    renderExtraTextBoxes(w, vals);
    const els = extraTextBoxEls(w);
    const target = els[Math.min(i, els.length - 1)];
    if (target) { try { target.focus(); } catch (_) {} }
  }
  ['ed', 'cap'].forEach((w) => {
    const list = extraTextStore[w].list();
    if (list) list.addEventListener('click', (e) => {
      const del = e.target.closest('.extra-text-del');
      if (!del) return;
      e.preventDefault();
      extraTextBoxDel(w, del.dataset.idx);
    });
  });
  $$('.extra-text-add').forEach((btn) => btn.addEventListener('click', (e) => {
    e.preventDefault();
    extraTextBoxAdd(btn.dataset.extraText || (btn.id.indexOf('cap') === 0 ? 'cap' : 'ed'));
  }));

  /* ---------- v0.4.2 来源链接：规范化 + 用默认浏览器打开（快速捕获 / 编辑弹窗 / 详情共用） ---------- */
  function normalizeSourceUrl(raw) {
    let s = String(raw == null ? '' : raw).trim();
    if (!s) return { ok: true, empty: true, url: '' };
    if (s.length > 2048) return { ok: false, empty: false, url: '', error: '来源链接太长：最多 2048 个字符' };
    // 没写协议（例如只贴了 www.xiaohongshu.com/explore/...）自动按 https:// 补全；
    // 写了其它协议（javascript: / file: / mailto: 等）原样交给 URL 校验后拒绝
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
      if (!/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s)) s = 'https://' + s;
    }
    let u;
    try { u = new URL(s); } catch (_) { return { ok: false, empty: false, url: '', error: '来源链接格式不对，例如 https://www.xiaohongshu.com/explore/...' }; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, empty: false, url: '', error: '来源链接只支持 http:// 或 https:// 开头（其它协议打不开）' };
    if (!u.hostname) return { ok: false, empty: false, url: '', error: '来源链接缺少域名' };
    return { ok: true, empty: false, url: u.href.slice(0, 2048) };
  }
  async function openSourceUrl(url) {
    const res = normalizeSourceUrl(url);
    if (res.empty) return { ok: false, error: 'empty' };
    if (!res.ok) { toast(res.error); return { ok: false, error: 'invalid' }; }
    const out = await PV.openExternal(res.url);
    if (out && out.ok) toast(`已用默认浏览器打开来源：${res.url}`, { ms: 3200 });
    else toast(`打不开来源链接：${(out && out.error) || '未知原因'}`);
    return out || { ok: false };
  }
  function openSourceFromInput(input) {
    const res = normalizeSourceUrl(input ? input.value : '');
    if (res.empty) { toast('先填来源链接，再点右边图标打开来源页面'); if (input) input.focus(); return Promise.resolve({ ok: false, error: 'empty' }); }
    if (!res.ok) { toast(res.error); if (input) input.focus(); return Promise.resolve({ ok: false, error: 'invalid' }); }
    if (input) input.value = res.url; // 把补全后的规范链接写回输入框，保存时存的就是同一串
    return openSourceUrl(res.url);
  }
  $$('.source-fld').forEach((fld) => {
    const input = fld.querySelector('.source-input');
    const btn = fld.querySelector('.source-open');
    if (btn) btn.addEventListener('click', () => { openSourceFromInput(input); });
    if (input) input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); openSourceFromInput(input); }
    });
  });

  function loadEditRound(r) {
    const l = r ? lineById(r.line_id) : null;
    if (!l) return;
    ed.lineId = l.id;
    ed.roundId = r.id;
    ed.target = 'out';
    resetKw('ed'); // 换版本 / 重新打开：关键词面板收起并按新提示词重新分析
    ed.outIds = slotsOutIds(r);
    ed.refIds = slotsPoolIds(r);
    ed.tool = TOOLS[r.model] ? r.model : 'jimeng';
    ed.extraFiles = (Array.isArray(r.extraFiles) ? r.extraFiles : []).map((f) => ({ ...f }));
    $('#edMPos').value = r.pos || '';
    $('#edMNeg').value = r.neg || '';
    resetTaSize($('#edMPos'));
    resetTaSize($('#edMNeg'));
    $('#edMParams').value = r.paramsText || '';
    $('#edMSeed').value = r.seed == null ? '' : String(r.seed);
    $('#edMNote').value = r.note || '';
    renderExtraTextBoxes('ed', extraTextSplit(r.extraText));
    $('#edMSource').value = r.sourceUrl || '';
    hidePoolPreview();
    renderEditExtra();
    renderEditVersions(l, r);
    renderEditCallbar(l, r);
    renderEditDiff(r);
    renderCapPools('edit');
  }

  function openEditModal(lineId, roundId) {
    const l = lineById(lineId);
    if (!l) return;
    const rs = roundsOf(lineId);
    if (!rs.length) { toast('这条素材包还没有素材轮次，先去草稿暂存转为素材包'); return; }
    let r = roundId ? roundById(roundId) : null;
    if (!r || r.line_id !== lineId) r = rs[rs.length - 1];
    const fromOtherView = state.view === 'inbox' || state.view === 'trash';
    // 从 Inbox / 回收站点进来时回到全部列表，并清掉搜索条件，避免背景详情选中别的筛选结果
    if (fromOtherView) { state.view = 'all'; state.folder = null; state.tag = null; state.query = ''; searchInput.value = ''; }
    const changed = state.lineId !== l.id || state.roundId !== r.id || fromOtherView;
    state.lineId = l.id;
    state.roundId = r.id;
    renderAll({ forceTop: changed });
    loadEditRound(r);
    loadEditMeta(lineById(l.id) || l);
    const bodyEl = $('#editMask .ed-body');
    if (bodyEl) bodyEl.scrollTop = 0;
    $('#editMask').hidden = false;
  }

  async function saveEditNewRound() {
    if (editBusy) return;
    const l = lineById(ed.lineId), r = roundById(ed.roundId);
    if (!l || !r) return;
    const o = editOverride();
    if (!o.pos) { toast('正向提示词不能为空'); $('#edMPos').focus(); return; }
    const srcRes = normalizeSourceUrl(editVal('#edMSource'));
    if (!srcRes.ok) { toast(srcRes.error); $('#edMSource').focus(); return; }
    const model = $('#edToolSel') ? $('#edToolSel').value : ed.tool;
    const sameSeed = String(o.seed) === String(r.seed == null ? '' : r.seed);
    const samePools = sameIds(ed.outIds, slotsOutIds(r)) && sameIds(ed.refIds, slotsPoolIds(r));
    const extraText = extraTextJoin(extraTextBoxValues('ed'));
    const extraFiles = ed.extraFiles.map((f) => ({ ...f }));
    const sameExtra = extraText === extraTextCanon(r.extraText) && sameExtraFiles(extraFiles, Array.isArray(r.extraFiles) ? r.extraFiles : []) &&
      srcRes.url === String(r.sourceUrl || '');
    const sameNote = editVal('#edMNote').trim() === String(r.note || '');
    const roundSame = o.pos === r.pos && o.neg === r.neg && o.paramsText === r.paramsText && sameSeed && model === r.model && samePools && sameExtra && sameNote;
    const metaDirty = isMetaDirty(l);
    if (roundSame && !metaDirty) {
      toast('内容没变：改一处再存，才能生成对比');
      return;
    }
    const payload = {
      pos: o.pos, neg: o.neg, paramsText: o.paramsText, seed: o.seed,
      note: editVal('#edMNote').trim(),
      model: TOOLS[model] ? model : r.model,
      parentId: r.id,
      extraText, extraFiles,
      sourceUrl: srcRes.url,
      pools: { outputIds: ed.outIds.slice(), poolIds: ed.refIds.slice() },
    };
    editBusy = true;
    try {
      if (metaDirty) {
        const mr = await saveEditMetaIfDirty(l);
        if (!mr.ok) return;
      }
      if (roundSame) {
        // 只改了归属（标题 / 文件夹 / 标签）：存好即可，不生成新轮次
        renderAll({ forceTop: true });
        toast('已保存归属信息（标题 / 文件夹 / 标签）· 提示词没变，不生成新轮次');
        return;
      }
      const res = await PV.roundAdd(l.id, payload);
      if (!res || !res.roundId) { toast('保存没成功：请检查磁盘空间后重试'); return; }
      setDB(res.db);
      state.lineId = l.id;
      state.roundId = res.roundId;
      state.toolForLine[l.id] = payload.model;
      state.detailOutIdx = 0;
      renderAll({ forceTop: true });
      const nr = roundById(res.roundId);
      if (nr) loadEditRound(nr);
      toast(nr && nr.diff && nr.diff.items.length ? `已存为 R${nr.n} · 自动比对：${nr.diff.summary}` : `已存为 R${nr ? nr.n : ''}`);
    } finally {
      editBusy = false;
    }
  }

  async function saveEditCurrentRound() {
    if (editBusy) return;
    const r = roundById(ed.roundId);
    if (!r) return;
    const l = lineById(r.line_id);
    const o = editOverride();
    if (!o.pos) { toast('正向提示词不能为空'); $('#edMPos').focus(); return; }
    const srcRes = normalizeSourceUrl(editVal('#edMSource'));
    if (!srcRes.ok) { toast(srcRes.error); $('#edMSource').focus(); return; }
    const model = $('#edToolSel') ? $('#edToolSel').value : ed.tool;
    const sameSeed = String(o.seed) === String(r.seed == null ? '' : r.seed);
    const samePools = sameIds(ed.outIds, slotsOutIds(r)) && sameIds(ed.refIds, slotsPoolIds(r));
    const note = editVal('#edMNote').trim();
    const extraText = extraTextJoin(extraTextBoxValues('ed'));
    const extraFiles = ed.extraFiles.map((f) => ({ ...f }));
    const sameExtra = extraText === extraTextCanon(r.extraText) && sameExtraFiles(extraFiles, Array.isArray(r.extraFiles) ? r.extraFiles : []) &&
      srcRes.url === String(r.sourceUrl || '');
    const roundSame = o.pos === r.pos && o.neg === r.neg && o.paramsText === r.paramsText && sameSeed && model === r.model && note === (r.note || '') && samePools && sameExtra;
    const metaDirty = isMetaDirty(l);
    if (roundSame && !metaDirty) {
      toast('没有改动，无需保存');
      return;
    }
    const paint = { outputIds: ed.outIds.slice(), poolIds: ed.refIds.slice() };
    editBusy = true;
    try {
      if (metaDirty) {
        const mr = await saveEditMetaIfDirty(l);
        if (!mr.ok) return;
      }
      if (roundSame) {
        renderAll();
        toast('已保存归属信息（标题 / 文件夹 / 标签）');
        return;
      }
      const res = await PV.roundUpdate(r.id, {
        pos: o.pos, neg: o.neg, paramsText: o.paramsText, seed: o.seed, note,
        model: TOOLS[model] ? model : r.model,
        extraText, extraFiles,
        sourceUrl: srcRes.url,
        pools: paint,
      });
      if (!res || !Array.isArray(res.lines)) { toast('保存没成功：请检查磁盘空间后重试'); return; }
      setDB(res);
      renderAll();
      const nr = roundById(r.id);
      if (nr) loadEditRound(nr);
      toast(nr && nr.diff ? `R${r.n} 已更新 · ${nr.diff.summary}` : `R${r.n} 已更新`);
    } finally {
      editBusy = false;
    }
  }

  /* 补充文件：选文件 / 拖入 / 更换 / 移除（编辑弹窗与快速捕获共用；which: 'ed' | 'cap'） */
  const extraStore = {
    ed: { files: () => ed.extraFiles, render: renderEditExtra },
    cap: { files: () => state.capExtraFiles, render: renderCapExtra },
  };
  const getExtra = (which) => extraStore[which === 'cap' ? 'cap' : 'ed'];

  /* v0.7.1 补充文件「全部下载」：选一个文件夹，一次把这一组补充文件各存一份进去（库里副本不动） */
  async function saveAllExtra(which) {
    const st = getExtra(which);
    const files = st.files();
    if (!files.length) { toast('还没有补充文件：先点格子选文件 / 把文件拖进来，再点「全部下载」'); return; }
    try {
      const r = await PV.extraSaveAll(files.map((f) => ({ id: f.id, name: f.name })));
      if (r && r.ok) {
        const miss = Array.isArray(r.missing) ? r.missing.length : 0;
        const fail = Array.isArray(r.failed) ? r.failed.length : 0;
        let msg = `已全部下载 ${r.saved.length} 个文件到：${r.dir}`;
        if (miss) msg += `（另有 ${miss} 个在库里的副本丢失，没下成）`;
        if (fail) msg += `（另有 ${fail} 个写入失败）`;
        toast(msg, { ms: 3800 });
      } else if (r && r.canceled) { /* 用户取消选文件夹：不提示 */ }
      else if (r && r.selfTest) toast('自检模式不弹文件夹选择框');
      else if (r && r.error === 'empty') toast('还没有补充文件可以下载');
      else if (r && r.error === 'missing') toast('补充文件在库里的副本都丢失了，无法下载');
      else toast((r && r.error) || '全部下载失败，请再试一次');
    } catch (_) { toast('全部下载失败，请再试一次'); }
  }

  function applyExtraImport(res, replaceIdx, which) {
    const st = getExtra(which);
    const list = st.files();
    const files = res && Array.isArray(res.files) ? res.files : [];
    const skipped = res && Array.isArray(res.skipped) ? res.skipped : [];
    if (!files.length && !skipped.length) return;
    if (files.length) {
      if (replaceIdx != null && replaceIdx >= 0 && replaceIdx < list.length) {
        list.splice(replaceIdx, 1, files[0]);
      } else {
        files.forEach((f) => { if (list.length < MAX_EXTRA) list.push(f); });
      }
      st.render();
    }
    if (skipped.length) {
      const why = skipped.slice(0, 2).map((x) => `${x.name}（${x.reason}）`).join('；');
      const head = files.length ? `已加入 ${files.length} 个文件，跳过 ${skipped.length} 个：` : `没加入文件（跳过 ${skipped.length} 个）：`;
      toast(head + why + (skipped.length > 2 ? '…' : ''));
    } else if (files.length) {
      toast(replaceIdx != null ? `已更换补充文件：${files[0].name}` : `已加入补充文件 ${files.length} 个（已复制进库里）`);
    }
  }
  async function pickExtraFiles(replaceIdx, which) {
    const st = getExtra(which), list = st.files();
    replaceIdx = replaceIdx == null || isNaN(Number(replaceIdx)) ? null : Number(replaceIdx);
    const rest = list.filter((_, i) => i !== replaceIdx);
    const limit = replaceIdx == null ? Math.max(0, MAX_EXTRA - list.length) : 1;
    if (limit <= 0) { toast('补充文件数量已达上限'); return; }
    const res = await PV.extraPick({ existing: rest.map((f) => f.name), limit });
    if (!res || res.canceled) return;
    applyExtraImport(res, replaceIdx, which);
  }
  async function dropExtraFiles(filePaths, replaceIdx, which) {
    const st = getExtra(which), list = st.files();
    replaceIdx = replaceIdx == null || isNaN(Number(replaceIdx)) ? null : Number(replaceIdx);
    const rest = list.filter((_, i) => i !== replaceIdx);
    const limit = replaceIdx == null ? Math.max(0, MAX_EXTRA - list.length) : 1;
    if (limit <= 0 && replaceIdx == null) { toast('补充文件数量已达上限'); return; }
    const res = await PV.extraImport(filePaths, { existing: rest.map((f) => f.name), limit: Math.max(1, limit) });
    applyExtraImport(res, replaceIdx, which);
  }
  function bindExtraPool(el, which) {
    if (!el) return;
    el.addEventListener('click', async (e) => {
      // v0.7.0：⤓ 下载（打开另存为窗口，把库里这份补充文件另存一份；库里的副本不动）
      const dl = e.target.closest('[data-act="extra-save"]');
      if (dl) {
        e.stopPropagation();
        const st = getExtra(which);
        const f = st.files()[Number(dl.dataset.idx)];
        if (!f) return;
        try {
          const r = await PV.extraSaveAs(f.id);
          if (r && r.ok) toast('已另存为：' + (r.path || f.name));
          else if (r && r.canceled) { /* 用户取消另存：不提示 */ }
          else if (r && r.selfTest) toast('自检模式不弹另存窗口');
          else if (r && r.error === 'missing') toast('这份文件在库里的副本已丢失，无法下载');
          else if (r && r.error === 'notfound') toast('找不到这份补充文件记录');
          else toast((r && r.error) || '另存失败，请再试一次');
        } catch (_) { toast('另存失败，请再试一次'); }
        return;
      }
      const del = e.target.closest('[data-act="extra-del"]');
      if (del) {
        e.stopPropagation();
        const st = getExtra(which);
        st.files().splice(Number(del.dataset.idx), 1);
        st.render();
        toast('已删除所选文件（库里副本会在关闭弹窗后清理）');
        return;
      }
      const slot = e.target.closest('.extra-slot');
      if (!slot) return;
      const filled = slot.classList.contains('filled');
      pickExtraFiles(filled ? Number(slot.dataset.idx) : null, which);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const slot = e.target.closest('.extra-slot.filled');
      if (!slot) return;
      e.preventDefault();
      pickExtraFiles(Number(slot.dataset.idx), which);
    });
    el.addEventListener('dragover', (e) => {
      if (!e.dataTransfer) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      el.classList.add('dragging');
    });
    el.addEventListener('dragleave', (e) => {
      if (e.relatedTarget && el.contains(e.relatedTarget)) return;
      el.classList.remove('dragging');
    });
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove('dragging');
      const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
      if (!files.length) return;
      const filePaths = files.map((f) => { try { return PV.pathForFile(f); } catch (_) { return ''; } }).filter(Boolean);
      if (!filePaths.length) { toast('没有拿到拖入文件的路径，请点格子选文件'); return; }
      const slot = e.target && e.target.closest ? e.target.closest('.extra-slot.filled') : null;
      dropExtraFiles(filePaths, slot ? Number(slot.dataset.idx) : null, which);
    });
  }
  bindExtraPool($('#edExtraPool'), 'ed');
  bindExtraPool($('#capExtraPool'), 'cap');
  $$('[data-extra-all]').forEach((btn) => btn.addEventListener('click', () => { saveAllExtra(btn.dataset.extraAll); }));

  $('#edSaveNew').addEventListener('click', saveEditNewRound);
  $('#edSaveEdit').addEventListener('click', saveEditCurrentRound);

  /* ---------- 分享快照 ---------- */
  async function doShare() {
    const r = curRound();
    if (!r) return;
    const res = await PV.shareExportHtml(r.id);
    if (res && res.ok) toast(`已导出只读 HTML（锁定 R${r.n} · 内嵌 ${res.images || 0} 张图）→ ${res.path}`);
    else if (res && res.canceled) return;
    else toast('导出失败：请确认保存位置可写后重试');
  }

  async function doExportPack() {
    const l = curLine();
    if (!l) return;
    const res = await PV.exportPack(l.id);
    if (res && res.ok) toast(`已导出 ${res.rounds} 轮 / ${res.files} 个文件 → ${res.dir}`);
    else if (res && res.canceled) return;
    else toast('导出失败：请确认导出文件夹可写后重试');
  }

  /* ---------- 依次粘贴（文本队列） ---------- */
  let queueBusy = false; // 「下一条」正在复制时锁住，防止连点重复复制 / 跳项
  async function startQueue(roundArg, toolArg, override) {
    const l = curLine();
    const r = roundArg || curRound();
    if (!l || !r) return;
    const tool = toolArg || ($('#toolSel') ? $('#toolSel').value : toolFor(l, r));
    const raw = await PV.pkgQueue(r.id, tool, override || null);
    const items = Array.isArray(raw) ? raw.filter((it) => it && typeof it.text === 'string' && it.text) : [];
    if (!items.length) { toast('没有可粘贴的内容'); return; }
    state.queue = { items, idx: 0, tool };
    $('#queueBar').hidden = false;
    await queueNext();
  }
  async function queueNext() {
    const q = state.queue;
    if (!q || queueBusy) return;
    if (!Array.isArray(q.items) || q.idx >= q.items.length) { endQueue(); return; }
    const it = q.items[q.idx];
    if (!it || typeof it.text !== 'string' || !it.text) { endQueue(); return; }
    queueBusy = true;
    try {
      await PV.copy(it.text);
      if (state.queue !== q) return; // 复制期间用户已点「结束 / 关闭」：放弃后续进度与提示
      q.idx++;
      if (q.idx >= q.items.length) {
        toast(`已复制 ${it.label || '内容'}（${q.items.length}/${q.items.length}）· 全部完成`);
        endQueue();
        return;
      }
      toast(`已复制 ${it.label || '内容'}（${q.idx}/${q.items.length}）· 去目标软件粘贴`);
      $('#queueLabel').textContent = q.items[q.idx].label || '内容';
      $('#queueProg').textContent = `${q.idx + 1}/${q.items.length}`;
    } finally {
      queueBusy = false;
    }
  }
  function endQueue() {
    state.queue = null;
    const bar = $('#queueBar');
    if (bar) bar.hidden = true;
  }
  $('#queueNext').addEventListener('click', () => queueNext());
  $('#queueEnd').addEventListener('click', () => endQueue());

  /* ---------- 图片池（快速捕获弹窗 + 编辑轮次弹窗共用） ----------
     每行 8 格；填满当前行最后一格时自动追加下一行 8 格空位（v0.4.1）：
       成品图池（每行 8 格：第 1 张为主成品图，其余为候选，最多 8 行 64 张）
       附图片池（每行 8 格：第 1 张编辑图，第 2 张起为参考图，最多 8 行 64 张）
     scope='cap' 用于快速捕获 / 编辑暂存；scope='edit' 用于编辑轮次弹窗 ---------- */
  const POOL_ROW = 8;
  const POOL_MAX = 64; // 最多 8 行；与 store.js 的 MAX_INBOX_POOL / MAX_OUTPUTS 对齐
  const CAP_POOLS = { out: { max: POOL_MAX, where: '成品图池' }, ref: { max: POOL_MAX, where: '附图片池' } };
  /** 当前已放 n 张时该渲染多少格：至少一行 8 格；放满一行后自动再加一行（到上限为止） */
  function poolSlotCount(n, max) {
    const rows = Math.max(1, Math.ceil((Math.max(0, n) + 1) / POOL_ROW));
    return Math.min(max, rows * POOL_ROW);
  }
  const POOL_IDS = {
    cap: {
      out: { pool: '#capOutPool', tip: '#capOutTip', tag: '#capOutPasteTag', fld: '#capOutFld' },
      ref: { pool: '#capPool', tip: '#capPoolTip', tag: '#capRefPasteTag', fld: '#capRefFld' },
    },
    edit: {
      out: { pool: '#edOutPool', tip: '#edOutTip', tag: '#edOutPasteTag', fld: '#edOutFld' },
      ref: { pool: '#edRefPool', tip: '#edRefTip', tag: '#edRefPasteTag', fld: '#edRefFld' },
    },
  };
  const poolRole = (idx) => (idx === 0 ? '编辑图' : '参考图');
  const capPoolRole = (kind, idx) => (kind === 'out' ? '成品图' : poolRole(idx));
  const poolIdsOf = (scope, kind) => (scope === 'edit'
    ? (kind === 'out' ? ed.outIds : ed.refIds)
    : (kind === 'out' ? state.capOutAssets : state.capAssets));
  const poolTargetOf = (scope) => (scope === 'edit' ? ed.target : state.capTarget);
  const poolElOf = (scope, kind) => $((POOL_IDS[scope] || POOL_IDS.cap)[kind].pool);

  function capPoolTipHTML(kind, n) {
    if (kind === 'out') {
      if (!n) return '<b>还没成品图：</b>把生成好的图用「剪贴板」贴进来或「选文件」；点空格也能选。';
      if (n === 1) return '<b>已加 1 张成品图：</b>第 1 张作为主成品图。';
      return `<b>已加 ${n} 张成品图：</b>第 1 张作为主成品图，其余 ${n - 1} 张作为候选。`;
    }
    if (!n) return '<b>还没附图：</b>第 1 张会作为「编辑图」，第 2 张起作为「参考图」（产品图也算参考图）。';
    if (n === 1) return '<b>已加 1 张：编辑图 ✓</b>（再加的图会依次作为参考图）。';
    return `<b>已加 ${n} 张：编辑图 1 张 + 参考图 ${n - 1} 张。</b>`;
  }

  function renderCapPool(kind, scope) {
    scope = scope || 'cap';
    const el = poolElOf(scope, kind);
    if (!el) return;
    const cfg = CAP_POOLS[kind];
    const ids = poolIdsOf(scope, kind);
    const slots = poolSlotCount(ids.length, cfg.max);
    let html = '';
    for (let i = 0; i < slots; i++) {
      const a = ids[i] ? assetById(ids[i]) : null;
      const role = capPoolRole(kind, i);
      const first = i === 0 ? 'first' : '';
      if (a) {
        html += `<div class="pool-slot filled ${first}" data-pool="${kind}" data-scope="${scope}" data-idx="${i}" title="${role}：${esc(a.name)}">
          <img src="${esc(a.thumbUrl)}" alt="" draggable="false">
          <span class="pool-role-tag">${role}</span>
          <button type="button" class="pool-x" data-act="pool-del" data-pool="${kind}" data-scope="${scope}" data-idx="${i}" title="移除这张">✕</button>
        </div>`;
      } else {
        html += `<div class="pool-slot empty ${first}" data-act="pool-add" data-pool="${kind}" data-scope="${scope}" data-idx="${i}" title="第 ${i + 1} 格 · ${role}：点击选图（可多选）">
          <span class="pool-plus">＋</span><span class="pool-role">${role}</span>
        </div>`;
      }
    }
    el.innerHTML = html;
    const tip = $((POOL_IDS[scope] || POOL_IDS.cap)[kind].tip);
    if (tip) tip.innerHTML = capPoolTipHTML(kind, ids.length) + ' <span class="tip-ops">✕ 移除 · 悬停放大预览</span>';
  }

  function renderCapTarget(scope) {
    scope = scope || 'cap';
    const cfg = (POOL_IDS[scope] || POOL_IDS.cap);
    const t = poolTargetOf(scope);
    const ot = $(cfg.out.tag), rt = $(cfg.ref.tag), of = $(cfg.out.fld), rf = $(cfg.ref.fld);
    if (ot) ot.classList.toggle('on', t === 'out');
    if (rt) rt.classList.toggle('on', t === 'ref');
    if (of) of.classList.toggle('target', t === 'out');
    if (rf) rf.classList.toggle('target', t === 'ref');
  }

  function renderCapPools(scope) {
    scope = scope || 'cap';
    renderCapPool('out', scope);
    renderCapPool('ref', scope);
    renderCapTarget(scope);
  }

  function setPoolTarget(scope, kind) {
    if (poolTargetOf(scope) === kind) return;
    if (scope === 'edit') ed.target = kind;
    else state.capTarget = kind;
    renderCapTarget(scope);
  }
  function capAddAssets(kind, ids, scope) {
    scope = scope || 'cap';
    const cfg = CAP_POOLS[kind];
    const arr = poolIdsOf(scope, kind);
    const before = arr.length;
    let added = 0, dup = 0, full = 0;
    (ids || []).forEach((id) => {
      if (!id || !assetById(id)) return;
      if (arr.includes(id)) { dup++; return; }
      if (arr.length >= cfg.max) { full++; return; }
      arr.push(id); added++;
    });
    renderCapPool(kind, scope);
    if (full) toast(`${cfg.where}已到上限：最多 ${cfg.max} 张（${cfg.max / POOL_ROW} 行 × ${POOL_ROW} 格），这次只加入了 ${added} 张`);
    else if (dup && !added) toast(`这张图已经在${cfg.where}里了`);
    else if (added) {
      // v0.4.1：刚好填满一行（第 8 / 16 / 24… 张）且没到上限 → 自动多出一行 8 格空位
      const fullRows = Math.floor(arr.length / POOL_ROW), beforeRows = Math.floor(before / POOL_ROW);
      const grew = arr.length < cfg.max && fullRows > beforeRows;
      toast(`已加入${cfg.where} ${added} 张${grew ? `（已满 ${fullRows} 行，自动新增一行 ${POOL_ROW} 格）` : ''}${dup ? `（跳过重复 ${dup} 张）` : ''}`);
    }
  }

  let poolBusy = false; // v0.2.24：选图 / 粘贴导入期间互斥，连点不会重复弹选择框或重复导入
  async function capAddClip(kind, scope) {
    if (poolBusy) return;
    scope = scope || 'cap';
    kind = kind || poolTargetOf(scope);
    setPoolTarget(scope, kind);
    const cfg = CAP_POOLS[kind];
    // 先看池子是否已满：满了就不必把剪贴板图片复制进库，避免留下无引用的素材文件
    if (poolIdsOf(scope, kind).length >= cfg.max) { toast(`${cfg.where}已到上限：最多 ${cfg.max} 张（${cfg.max / POOL_ROW} 行）`); return; }
    poolBusy = true;
    try {
      const res = await PV.assetClip({});
      if (!res || res.empty) { toast('剪贴板里没有图片'); return; }
      setDB(res.db);
      capAddAssets(kind, [res.assetId], scope);
    } catch (err) {
      toast('粘贴失败：' + ((err && err.message) || err));
    } finally {
      poolBusy = false;
    }
  }

  async function capPickFiles(kind, scope) {
    if (poolBusy) return;
    scope = scope || 'cap';
    kind = kind || poolTargetOf(scope);
    setPoolTarget(scope, kind);
    const cfg = CAP_POOLS[kind];
    const remain = cfg.max - poolIdsOf(scope, kind).length;
    if (remain <= 0) { toast(`${cfg.where}已到上限：最多 ${cfg.max} 张（${cfg.max / POOL_ROW} 行）`); return; }
    poolBusy = true;
    try {
      // limit：只导入池子剩余的格数，多选超出的文件不复制进库
      const res = await PV.assetPick({ multi: true, limit: remain });
      if (!res) return;
      if (res.db) setDB(res.db);
      const ids = Array.isArray(res.assetIds) ? res.assetIds : [];
      const skipped = Number(res.skipped) || 0;
      if (ids.length) capAddAssets(kind, ids, scope);
      if (skipped) {
        toast(ids.length
          ? `已加入${cfg.where} ${ids.length} 张，超出图片池上限（${cfg.max} 张）的 ${skipped} 张已跳过`
          : `${cfg.where}只剩 ${remain} 格：多选的 ${skipped} 张已跳过`);
      } else if (!ids.length && res.failed) {
        toast(`选的图导入失败（${res.failed} 张），请确认文件还在、不是超大图`);
      }
    } catch (err) {
      toast('选图失败：' + ((err && err.message) || err));
    } finally {
      poolBusy = false;
    }
  }

  /* 悬停放大预览 */
  function positionPoolPreview(el) {
    const pv = $('#poolPreview');
    if (!pv || pv.hidden || !el) return;
    const r = el.getBoundingClientRect();
    const pw = pv.offsetWidth || 272;
    const ph = pv.offsetHeight || 290;
    const gap = 10, vw = window.innerWidth, vh = window.innerHeight;
    let left, top;
    // 优先放到格子左侧（弹窗外），其次右侧，最后才盖在上方/下方
    if (r.left - pw - gap >= 8) {
      left = r.left - pw - gap;
      top = r.top + r.height / 2 - ph / 2;
    } else if (r.right + pw + gap <= vw - 8) {
      left = r.right + gap;
      top = r.top + r.height / 2 - ph / 2;
    } else {
      left = r.left + r.width / 2 - pw / 2;
      top = r.top - ph - gap;
      if (top < 8) top = r.bottom + gap;
    }
    left = Math.max(8, Math.min(left, vw - pw - 8));
    top = Math.max(8, Math.min(top, vh - ph - 8));
    pv.style.left = Math.round(left) + 'px';
    pv.style.top = Math.round(top) + 'px';
  }
  function showPoolPreview(el) {
    const kind = el.dataset.pool === 'out' ? 'out' : 'ref';
    const scope = el.dataset.scope === 'edit' ? 'edit' : 'cap';
    const idx = Number(el.dataset.idx);
    const a = assetById(poolIdsOf(scope, kind)[idx]);
    if (!a) return;
    const pv = $('#poolPreview'), img = $('#poolPreviewImg'), cap = $('#poolPreviewCap');
    if (!pv || !img) return;
    img.onload = () => positionPoolPreview(el);
    img.src = a.url || a.thumbUrl;
    cap.textContent = `${capPoolRole(kind, idx)} · ${a.name}${a.w ? ` · ${a.w}×${a.h}` : ''}`;
    pv.hidden = false;
    positionPoolPreview(el);
    setTimeout(() => positionPoolPreview(el), 60);
  }
  function hidePoolPreview() { const pv = $('#poolPreview'); if (pv) pv.hidden = true; }

  /* 右侧详情 · 预览大图浮层
     v0.4.7：左右箭头（及键盘 ← →）对「本轮最终图」循环预览；在「编辑图」页签打开时也能一键切到最终图。
     切换时同步右侧详情的页签与选中成品图，关掉浮层后详情就停在最后看的那张。
     v0.4.8：按当前图片实际显示范围，把图片左右两侧空白自动划为上一张 / 下一张热区，
     窄图两侧热区更宽、宽图不超出可视范围，且始终留安全间距不压图片。
     v0.4.9：只能通过右上角 ✕ 或 Esc 关闭（点遮罩空白 / 说明文字不再关闭）。 */
  let lbNav = null; // { ids: 本轮最终图 id 列表, idx: 当前显示下标（编辑图为 -1） }
  let lbHotRaf = 0;
  const LB_HOT_GAP = 10; // 热区与图片边缘的安全间距（px），避免点到图片边缘误翻页
  const LB_HOT_MIN = 12; // 单侧空白不足这个宽度就不启用热区，避免极窄误触
  /* v0.6.0 悬浮工具栏状态：
     - lbEdit：预览里的临时编辑（旋转 / 裁切结果，PNG dataURL）；不写回库，null = 显示原图
     - lbView：缩放视图，mode='fit'（适合窗口）/ 'actual'（原始像素 1:1），zoom 相对当前布局尺寸，tx/ty 平移
     - lbCrop：裁切模式 { rect:{x,y,w,h} 原图像素坐标, drag }；null = 不在裁切 */
  let lbAssetId = ''; // 当前大图显示的素材 id
  let lbEdit = null;
  let lbView = { mode: 'fit', zoom: 1, tx: 0, ty: 0 };
  let lbCrop = null;
  let lbDrag = null;
  let lbBusy = false; // 旋转 / 裁切 / 另存 进行中
  let lbOcrBusy = false; // OCR 进行中
  const clampLb = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function lbHotEls() {
    return {
      box: $('#imgLightbox'), img: $('#imgLightboxImg'),
      prev: $('#imgLightboxHotPrev'), next: $('#imgLightboxHotNext'),
    };
  }

  function hideLightboxHot() {
    const { prev, next } = lbHotEls();
    if (prev) prev.classList.remove('is-on');
    if (next) next.classList.remove('is-on');
  }

  /** v0.4.8：按当前图片实际显示位置 / 尺寸重算左右空白热区（不覆盖图片、不超出浮层） */
  function layoutLightboxHot() {
    lbHotRaf = 0;
    const { box, img, prev, next } = lbHotEls();
    if (!box || !img || !prev || !next) return;
    if (box.hidden || !lbNav || lbNav.ids.length <= 1) { hideLightboxHot(); return; }
    // v0.6.0：裁切中 / 放大后 / 1:1 原始像素时左右热区让位（此时要拖拽平移或框选，不能误翻页）
    if (lbCrop || lbView.mode !== 'fit' || Math.abs(lbView.zoom - 1) > 0.0005) { hideLightboxHot(); return; }
    const br = box.getBoundingClientRect();
    const ir = img.getBoundingClientRect();
    if (!ir.width || !ir.height || !br.width) { hideLightboxHot(); return; }
    const leftW = Math.max(0, Math.floor(ir.left - br.left - LB_HOT_GAP));
    const rightW = Math.max(0, Math.floor(br.right - ir.right - LB_HOT_GAP));
    if (leftW >= LB_HOT_MIN) {
      prev.style.width = leftW + 'px';
      prev.classList.add('is-on');
    } else prev.classList.remove('is-on');
    if (rightW >= LB_HOT_MIN) {
      next.style.width = rightW + 'px';
      next.classList.add('is-on');
    } else next.classList.remove('is-on');
  }

  function scheduleLightboxHot() {
    if (lbHotRaf) cancelAnimationFrame(lbHotRaf);
    // 等两帧：第一帧等布局稳定，第二帧拿到图片按新尺寸排好的实际位置
    lbHotRaf = requestAnimationFrame(() => {
      lbHotRaf = requestAnimationFrame(layoutLightboxHot);
    });
  }

  function lbOutIds(r) {
    return slotsOutIds(r).filter((id) => assetById(id));
  }

  /* ============================================================
     v0.6.0 大图预览悬浮工具栏：旋转 / 裁切 / 缩放（缩小 · 百分比 · 放大 · 适合 · 1:1）/ 另存为 / OCR / 打开位置
     - 旋转、裁切只在预览里生效（主进程用 nativeImage 处理，结果回 PNG dataURL），库里原图不动；
       需要保留就点「另存为」写到用户选择的位置。
     - 缩放在渲染层用 CSS transform 完成：滚轮以光标为锚点、放大后可按住拖拽平移、双击在「适合 ↔ 1:1」切换。
     - 裁切：整屏压暗 + 选框（四角手柄缩放 / 框内移动 / 空白处重新框选），确认后写回预览。 */
  function lbCurAsset() { return lbAssetId ? assetById(lbAssetId) : null; }

  /** 限制平移范围：图片边缘之外不能拖出空白（放大内容小于视口时不允许平移） */
  function lbClampView() {
    const img = $('#imgLightboxImg'), box = $('#imgLightbox');
    if (!img || !box) return;
    const bw = box.clientWidth || 1, bh = box.clientHeight || 1;
    const w = (img.offsetWidth || 0) * lbView.zoom, h = (img.offsetHeight || 0) * lbView.zoom;
    const mx = Math.max(0, (w - bw) / 2), my = Math.max(0, (h - bh) / 2);
    lbView.tx = clampLb(lbView.tx || 0, -mx, mx);
    lbView.ty = clampLb(lbView.ty || 0, -my, my);
  }

  function lbCanPan() {
    const img = $('#imgLightboxImg'), box = $('#imgLightbox');
    if (!img || !box) return false;
    const w = (img.offsetWidth || 0) * lbView.zoom, h = (img.offsetHeight || 0) * lbView.zoom;
    return w > box.clientWidth + 1 || h > box.clientHeight + 1;
  }

  /** 当前显示比例（%）：适合窗口时可能小于 100，1:1 时以真实像素为基准 */
  function lbPct() {
    const img = $('#imgLightboxImg');
    if (!img || !img.naturalWidth) return 100;
    return Math.round((img.clientWidth || img.naturalWidth) / img.naturalWidth * lbView.zoom * 100);
  }

  /** 把缩放 / 平移 / 原始像素类名应用到图片，并同步工具栏百分比、还原按钮、左右热区 */
  function applyLbView() {
    const img = $('#imgLightboxImg'), box = $('#imgLightbox');
    if (!img || !box) return;
    const actual = lbView.mode === 'actual';
    if (img.classList.contains('is-actual') !== actual) img.classList.toggle('is-actual', actual);
    lbClampView();
    const parts = [];
    if (Math.abs(lbView.tx) > 0.05 || Math.abs(lbView.ty) > 0.05) parts.push(`translate(${lbView.tx.toFixed(1)}px, ${lbView.ty.toFixed(1)}px)`);
    if (Math.abs(lbView.zoom - 1) > 0.0005) parts.push(`scale(${lbView.zoom.toFixed(4)})`);
    img.style.transform = parts.join(' ');
    const pctEl = $('#lbZoomPct');
    if (pctEl) pctEl.textContent = lbPct() + '%';
    img.classList.toggle('is-pannable', lbCanPan());
    const resetBtn = $('#lbReset');
    if (resetBtn) resetBtn.hidden = !(lbEdit && lbEdit.dataUrl);
    if (box.hidden) return;
    const free = lbView.mode !== 'fit' || Math.abs(lbView.zoom - 1) > 0.0005;
    if (lbCrop || free || lbDrag) hideLightboxHot(); else scheduleLightboxHot();
  }

  function lbSetView(mode) {
    if (lbCrop) return; // 裁切中不切缩放，保证选框坐标和屏幕一致
    lbView = { mode: mode === 'actual' ? 'actual' : 'fit', zoom: 1, tx: 0, ty: 0 };
    applyLbView();
  }

  /** 以屏幕坐标 (cx, cy) 为锚点缩放；不传坐标则围绕画面中心。绝对比例限制在 10%–800% */
  function lbZoomTo(nextZoom, cx, cy) {
    const img = $('#imgLightboxImg'), box = $('#imgLightbox');
    if (!img || !box || !img.naturalWidth || lbCrop) return;
    const base = ((img.clientWidth || img.naturalWidth) / img.naturalWidth) || 1;
    const minZ = 0.1 / base, maxZ = 8 / base;
    nextZoom = Math.min(maxZ, Math.max(minZ, nextZoom));
    const k = nextZoom / lbView.zoom;
    if (!isFinite(k) || Math.abs(k - 1) < 0.0005) return;
    const br = box.getBoundingClientRect();
    const ox = cx == null ? br.left + br.width / 2 : cx;
    const oy = cy == null ? br.top + br.height / 2 : cy;
    const dx = ox - (br.left + br.width / 2), dy = oy - (br.top + br.height / 2);
    lbView.tx = k * lbView.tx - (k - 1) * dx;
    lbView.ty = k * lbView.ty - (k - 1) * dy;
    lbView.zoom = nextZoom;
    applyLbView();
  }

  function lbResetViewOnly() {
    lbView = { mode: 'fit', zoom: 1, tx: 0, ty: 0 };
    lbDrag = null;
  }

  /** 关闭 / 换图时把预览里的一切临时状态清干净（不写库，不影响原图） */
  function lbResetAll() {
    lbEdit = null;
    lbAssetId = '';
    lbResetViewOnly();
    if (lbCrop) endLbCrop();
    const img = $('#imgLightboxImg');
    if (img) {
      img.classList.remove('is-actual', 'is-pannable', 'is-dragging');
      img.style.transform = '';
    }
    const resetBtn = $('#lbReset');
    if (resetBtn) resetBtn.hidden = true;
  }

  /* ---------- 裁切：选框坐标一律存原图像素（rect.x/y/w/h），显示时按图片当前屏幕矩形换算 ---------- */
  function lbImgRect() {
    const img = $('#imgLightboxImg');
    if (!img || !img.naturalWidth) return null;
    const r = img.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }

  function renderLbCropBox() {
    const boxEl = $('#imgLightboxCropBox'), sizeEl = $('#imgLightboxCropSize'), img = $('#imgLightboxImg');
    if (!boxEl || !lbCrop || !img || !img.naturalWidth) return;
    const ir = lbImgRect();
    if (!ir) return;
    const r = lbCrop.rect;
    const sx = ir.width / img.naturalWidth, sy = ir.height / img.naturalHeight;
    boxEl.style.left = (ir.left + r.x * sx).toFixed(1) + 'px';
    boxEl.style.top = (ir.top + r.y * sy).toFixed(1) + 'px';
    boxEl.style.width = Math.max(0, r.w * sx).toFixed(1) + 'px';
    boxEl.style.height = Math.max(0, r.h * sy).toFixed(1) + 'px';
    if (sizeEl) sizeEl.textContent = `${Math.max(0, Math.round(r.w))} × ${Math.max(0, Math.round(r.h))}`;
  }

  function startLbCrop() {
    const box = $('#imgLightbox'), img = $('#imgLightboxImg');
    if (!img || !img.naturalWidth) { toast('图片还在加载，稍等一下'); return; }
    if (lbCrop || lbBusy) return;
    // 进入裁切先回到「适合窗口」，选框和屏幕坐标一对一，不会错位
    lbCrop = { rect: { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight }, drag: null };
    lbResetViewOnly();
    box.classList.add('is-crop');
    const layer = $('#imgLightboxCropLayer'), bar = $('#imgLightboxCropBar');
    if (layer) layer.hidden = false;
    if (bar) bar.hidden = false;
    hideLightboxHot();
    applyLbView();
    renderLbCropBox();
  }

  function endLbCrop() {
    lbCrop = null;
    const box = $('#imgLightbox');
    if (box) box.classList.remove('is-crop');
    const layer = $('#imgLightboxCropLayer'), bar = $('#imgLightboxCropBar'), b = $('#imgLightboxCropBox');
    if (layer) layer.hidden = true;
    if (bar) bar.hidden = true;
    if (b) { b.style.left = '0px'; b.style.top = '0px'; b.style.width = '0px'; b.style.height = '0px'; }
    if (box && !box.hidden) applyLbView();
  }

  function lbCropDown(e) {
    if (!lbCrop || !lbCrop.rect || e.button !== 0) return;
    const img = $('#imgLightboxImg'), layer = $('#imgLightboxCropLayer');
    const ir = lbImgRect();
    if (!img || !ir) return;
    const sx = ir.width / img.naturalWidth, sy = ir.height / img.naturalHeight;
    const el = e.target;
    const handle = el && el.closest ? el.closest('.lb-crop-h') : null;
    const inBox = el && el.closest ? el.closest('#imgLightboxCropBox') : null;
    // 选框还是整张图时，在图上任意位置按下都视为「重新框选」；框小了以后才区分框内移动（框外空白重新框选）
    const cur = lbCrop.rect;
    const isFull = cur.x <= 0.5 && cur.y <= 0.5 && cur.w >= img.naturalWidth - 0.5 && cur.h >= img.naturalHeight - 0.5;
    if (handle) {
      lbCrop.drag = { mode: 'resize', dir: handle.dataset.h || 'se', orig: Object.assign({}, cur), sx, sy, ir };
    } else if (inBox && !isFull) {
      lbCrop.drag = { mode: 'move', orig: Object.assign({}, cur), startX: e.clientX, startY: e.clientY, sx, sy };
    } else {
      const nx = (e.clientX - ir.left) / sx, ny = (e.clientY - ir.top) / sy;
      if (nx < 0 || ny < 0 || nx > img.naturalWidth || ny > img.naturalHeight) return; // 点在图片外面：不开始框选
      const p = { x: clampLb(nx, 0, img.naturalWidth), y: clampLb(ny, 0, img.naturalHeight) };
      lbCrop.drag = { mode: 'new', sx, sy, ir, start: p };
      lbCrop.rect = { x: p.x, y: p.y, w: 0, h: 0 };
      renderLbCropBox();
    }
    try { layer.setPointerCapture(e.pointerId); } catch (_) { /* 合成事件没有真实指针，忽略 */ }
    e.preventDefault();
    e.stopPropagation();
  }

  function lbCropMove(e) {
    if (!lbCrop || !lbCrop.drag) return;
    const img = $('#imgLightboxImg');
    if (!img || !img.naturalWidth) return;
    const d = lbCrop.drag, nw = img.naturalWidth, nh = img.naturalHeight;
    const MIN = 16; // 最小裁切边长（原图像素）
    const px = clampLb((e.clientX - d.ir.left) / d.sx, 0, nw);
    const py = clampLb((e.clientY - d.ir.top) / d.sy, 0, nh);
    if (d.mode === 'new') {
      lbCrop.rect = { x: Math.min(d.start.x, px), y: Math.min(d.start.y, py), w: Math.abs(px - d.start.x), h: Math.abs(py - d.start.y) };
    } else if (d.mode === 'move') {
      const nx = clampLb(d.orig.x + (e.clientX - d.startX) / d.sx, 0, Math.max(0, nw - d.orig.w));
      const ny = clampLb(d.orig.y + (e.clientY - d.startY) / d.sy, 0, Math.max(0, nh - d.orig.h));
      lbCrop.rect = { x: nx, y: ny, w: d.orig.w, h: d.orig.h };
    } else {
      const o = d.orig, dir = d.dir;
      let l = o.x, t = o.y, r = o.x + o.w, b = o.y + o.h;
      if (dir.indexOf('w') >= 0) l = clampLb(px, 0, r - MIN);
      if (dir.indexOf('e') >= 0) r = clampLb(px, l + MIN, nw);
      if (dir.indexOf('n') >= 0) t = clampLb(py, 0, b - MIN);
      if (dir.indexOf('s') >= 0) b = clampLb(py, t + MIN, nh);
      lbCrop.rect = { x: l, y: t, w: r - l, h: b - t };
    }
    renderLbCropBox();
    e.preventDefault();
  }

  function lbCropUp(e) {
    if (!lbCrop || !lbCrop.drag) return;
    const d = lbCrop.drag;
    lbCrop.drag = null;
    const layer = $('#imgLightboxCropLayer');
    try { if (layer) layer.releasePointerCapture(e.pointerId); } catch (_) {}
    if (d.mode === 'new' && (lbCrop.rect.w < 16 || lbCrop.rect.h < 16)) {
      // 只点了一下没拖出有效区域：恢复成全图，避免留一个 0×0 的选框
      const img = $('#imgLightboxImg');
      if (img && img.naturalWidth) lbCrop.rect = { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight };
      renderLbCropBox();
    }
  }

  /* ---------- 工具栏动作 ---------- */
  async function lbRotate() {
    const a = lbCurAsset();
    if (!a || lbBusy || lbCrop) return;
    lbBusy = true;
    try {
      const res = await PV.lbRotate({ assetId: a.id, dataUrl: (lbEdit && lbEdit.dataUrl) || '' });
      if (!res || !res.ok) { toast('旋转失败：' + ((res && res.error) || '未知原因')); return; }
      const rot = ((lbEdit && lbEdit.rot) || 0) + 1;
      const cropped = !!(lbEdit && lbEdit.cropped);
      if (rot % 4 === 0 && !cropped) lbEdit = null; // 转满一圈正好回到原图方向：直接还原成原图显示
      else lbEdit = { assetId: a.id, dataUrl: res.dataUrl, w: res.w, h: res.h, rot, cropped };
      lbResetViewOnly();
      lightboxRender();
      toast((rot % 4 === 0 && !cropped) ? '已旋转回原图方向' : '已顺时针旋转 90°（点「另存为」才会存成文件）');
    } catch (err) {
      toast('旋转失败：' + ((err && err.message) || err));
    } finally { lbBusy = false; }
  }

  async function lbConfirmCrop() {
    const a = lbCurAsset();
    if (!a || !lbCrop || lbBusy) return;
    const img = $('#imgLightboxImg');
    if (!img || !img.naturalWidth) return;
    const nw = img.naturalWidth, nh = img.naturalHeight;
    const r = lbCrop.rect;
    const rect = {
      x: Math.round(clampLb(r.x, 0, nw)), y: Math.round(clampLb(r.y, 0, nh)),
      w: Math.round(r.w), h: Math.round(r.h),
    };
    rect.w = Math.min(rect.w, nw - rect.x);
    rect.h = Math.min(rect.h, nh - rect.y);
    if (rect.w < 8 || rect.h < 8) { toast('裁切区域太小了，请拖大一点或重新框选'); return; }
    if (rect.x === 0 && rect.y === 0 && rect.w === nw && rect.h === nh) { endLbCrop(); toast('没有框选新区域，已退出裁切'); return; }
    lbBusy = true;
    try {
      const res = await PV.lbCrop({ assetId: a.id, dataUrl: (lbEdit && lbEdit.dataUrl) || '', rect });
      if (!res || !res.ok) { toast('裁切失败：' + ((res && res.error) || '未知原因')); return; }
      lbEdit = { assetId: a.id, dataUrl: res.dataUrl, w: res.w, h: res.h, rot: (lbEdit && lbEdit.rot) || 0, cropped: true };
      lbResetViewOnly();
      endLbCrop();
      lightboxRender();
      toast(`已裁切为 ${res.w} × ${res.h}（点「另存为」才会存成文件）`);
    } catch (err) {
      toast('裁切失败：' + ((err && err.message) || err));
    } finally { lbBusy = false; }
  }

  async function lbSaveAs() {
    const a = lbCurAsset();
    if (!a || lbBusy) return;
    if (lbCrop) { toast('请先点「确认裁切」或「取消」退出裁切'); return; }
    lbBusy = true;
    try {
      let res;
      if (lbEdit && lbEdit.dataUrl) {
        const base = String(a.name || 'image').replace(/\.[^.]+$/, '') || 'image';
        const suffix = lbEdit.cropped && (lbEdit.rot % 4) ? '-裁切旋转' : (lbEdit.cropped ? '-裁切' : '-旋转');
        res = await PV.lbSaveEdited({ dataUrl: lbEdit.dataUrl, name: base + suffix + '.png' });
      } else {
        res = await PV.assetSaveAs(a.id);
      }
      if (res && res.ok) toast(`已另存为：${res.path}`);
      else if (res && res.canceled) toast('已取消另存');
      else toast(`另存失败：${(res && res.error === 'missing') ? '库里的图片文件不在了' : ((res && res.error) || '未知原因')}`);
    } catch (err) {
      toast('另存失败：' + ((err && err.message) || err));
    } finally { lbBusy = false; }
  }

  async function lbReveal() {
    const a = lbCurAsset();
    if (!a) return;
    const ok = await PV.assetReveal(a.id);
    toast(ok ? `已在资源管理器里定位：${a.name || '图片'}` : '库里这张图的文件不在了');
  }

  /** OCR（文字识别）：识别当前预览图（如有旋转 / 裁切则识别编辑后的图）里的文字，主进程识别完直接写剪贴板 */
  async function lbOcr() {
    const a = lbCurAsset();
    if (!a || lbOcrBusy) return;
    if (lbCrop) { toast('请先点「确认裁切」或「取消」退出裁切'); return; }
    lbOcrBusy = true;
    const btn = $('#imgLightboxTools [data-lb="ocr"]');
    const label = btn ? btn.querySelector('span') : null;
    const oldLabel = label ? label.textContent : '';
    if (btn) btn.classList.add('is-busy');
    if (label) label.textContent = '识别中…';
    try {
      const res = await PV.lbOcr({ assetId: a.id, dataUrl: (lbEdit && lbEdit.dataUrl) || '' });
      if (res && res.ok) {
        if (res.lines > 0) {
          toast(`OCR 完成：识别 ${res.lines} 行文字，已复制到剪贴板`);
        } else {
          toast('OCR 完成，但图里没有识别到文字');
        }
      } else {
        toast(`OCR 识别失败：${(res && res.error) || '未知原因'}`);
      }
    } catch (err) {
      toast('OCR 识别失败：' + ((err && err.message) || err));
    } finally {
      lbOcrBusy = false;
      if (btn) btn.classList.remove('is-busy');
      if (label) label.textContent = oldLabel;
    }
  }

  function lbResetEdits() {
    if (!lbEdit) { toast('当前就是原图'); return; }
    lbEdit = null;
    lbResetViewOnly();
    lightboxRender();
    toast('已还原为原图');
  }

  function lbToolAct(act) {
    switch (act) {
      case 'rotate': lbRotate(); break;
      case 'crop': startLbCrop(); break;
      case 'crop-cancel': if (lbCrop) endLbCrop(); break;
      case 'crop-ok': lbConfirmCrop(); break;
      case 'zoom-in': lbZoomTo(lbView.zoom * 1.25); break;
      case 'zoom-out': lbZoomTo(lbView.zoom / 1.25); break;
      case 'zoom-reset': case 'fit': lbSetView('fit'); break;
      case 'one': lbSetView('actual'); break;
      case 'save': lbSaveAs(); break;
      case 'ocr': lbOcr(); break;
      case 'reveal': lbReveal(); break;
      case 'reset': lbResetEdits(); break;
      default: break;
    }
  }

  function lightboxRender() {
    const r = curRound();
    const box = $('#imgLightbox'), img = $('#imgLightboxImg'), cap = $('#imgLightboxCap');
    if (!box || !img || !lbNav) return;
    const total = lbNav.ids.length;
    const idx = lbNav.idx;
    let a = null, role = '';
    if (idx >= 0 && total) {
      a = assetById(lbNav.ids[idx]);
      role = `最终图 ${idx + 1} / ${total}${idx === 0 ? ' · 主图' : ''}`;
    } else if (r) {
      a = assetById(r.slots && r.slots.product);
      role = '编辑图';
    }
    if (!a) { closeLightbox(); return; }
    lbAssetId = a.id;
    const edited = !!(lbEdit && lbEdit.dataUrl);
    const src = edited ? lbEdit.dataUrl : (a.url || a.thumbUrl || '');
    if (img.getAttribute('src') !== src) img.src = src;
    img.alt = a.name || '';
    if (cap) {
      let txt = `${role} · ${a.name || '图片'}${a.w ? ` · ${a.w}×${a.h}` : ''}`;
      if (edited) {
        const what = [lbEdit.cropped ? '已裁切' : '', (lbEdit.rot % 4) ? '已旋转' : ''].filter(Boolean).join('、');
        txt += ` · ${what}（点「另存为」保存）`;
      }
      cap.textContent = txt;
    }
    const showNav = total > 1;
    const prev = $('#imgLightboxPrev'), next = $('#imgLightboxNext');
    if (prev) prev.hidden = !showNav;
    if (next) next.hidden = !showNav;
    box.hidden = false;
    applyLbView(); // 同步缩放百分比 / 还原按钮 / 左右热区（适合且 100% 才显示热区）
  }

  function openLightbox() {
    const r = curRound();
    const a = currentPreviewAsset(r);
    if (!a) { toast('当前页签没有图可预览'); return; }
    const ids = lbOutIds(r);
    let idx = -1;
    if (state.detailTab !== 'edit' && ids.length) {
      idx = Math.min(Math.max(0, Number(state.detailOutIdx) || 0), ids.length - 1);
    }
    if (lbCrop) endLbCrop();
    lbEdit = null;
    lbResetViewOnly();
    lbNav = { ids, idx };
    lightboxRender();
  }

  /** 循环翻看本轮最终图：步长 +1（下一张）/ -1（上一张）；到头自动回到另一端。换图会丢弃上一张的临时旋转 / 裁切 */
  function lightboxStep(step) {
    const r = curRound();
    if (!r || !lbNav) return;
    if (lbCrop) return; // 裁切中不切图（先确认或取消）
    const total = lbNav.ids.length;
    if (!total) return;
    if (lbNav.idx < 0) {
      // 从「编辑图」出发：下一张从第 1 张开始，上一张从最后一张开始
      lbNav.idx = step > 0 ? 0 : total - 1;
    } else if (total > 1) {
      lbNav.idx = (lbNav.idx + step + total) % total;
    } else {
      return; // 只有 1 张最终图，没有可切换的
    }
    lbEdit = null;
    lbResetViewOnly();
    state.detailTab = 'out';
    state.detailOutIdx = lbNav.idx;
    lightboxRender();
    // 只重绘右侧详情，浮层背后同步停在正在看的那张（不动画廊列表，切换不闪）
    const detail = $('#detail');
    if (detail) {
      const keep = detail.scrollTop;
      detail.innerHTML = detailHTML();
      detail.scrollTop = keep;
    }
  }

  function closeLightbox() {
    const box = $('#imgLightbox'), img = $('#imgLightboxImg');
    if (lbHotRaf) { cancelAnimationFrame(lbHotRaf); lbHotRaf = 0; }
    if (box) box.hidden = true;
    lbResetAll();
    hideLightboxHot();
    if (img) img.removeAttribute('src');
    lbNav = null;
  }
  /* 大图预览关闭规则（v0.4.9）：只能点右上角 ✕ 或按 Esc 关闭；
     点击遮罩空白、底部说明文字、图片等都不会关闭，避免误触丢失正在看的图。
     v0.6.0：工具栏按钮点击由 lbToolAct 处理；裁切中 Esc 先取消裁切、不直接关大图。 */
  const lightboxEl = $('#imgLightbox');
  if (lightboxEl) lightboxEl.addEventListener('click', (e) => {
    const tool = e.target.closest ? e.target.closest('[data-lb]') : null;
    if (tool) { e.preventDefault(); lbToolAct(tool.dataset.lb); return; }
    if (e.target.closest('#imgLightboxPrev') || e.target.closest('#imgLightboxHotPrev')) { lightboxStep(-1); return; }
    if (e.target.closest('#imgLightboxNext') || e.target.closest('#imgLightboxHotNext')) { lightboxStep(1); return; }
    if (e.target.closest('#imgLightboxClose')) { closeLightbox(); return; }
  });
  // 图片加载完成 / 窗口尺寸变化时重新量图片实际位置，动态适配左右热区；悬停热区时高亮对应的箭头按钮
  (function bindLightboxHot() {
    [['#imgLightboxHotPrev', '#imgLightboxPrev'], ['#imgLightboxHotNext', '#imgLightboxNext']].forEach(([hotSel, btnSel]) => {
      const hot = $(hotSel), btn = $(btnSel);
      if (!hot || !btn) return;
      hot.addEventListener('mouseenter', () => btn.classList.add('is-hot'));
      hot.addEventListener('mouseleave', () => btn.classList.remove('is-hot'));
    });
    const img = $('#imgLightboxImg');
    if (img) {
      // 新图加载完（含旋转 / 裁切后的编辑图）再按真实尺寸算缩放读数、热区、裁切选框
      const afterLoad = () => { applyLbView(); if (lbCrop) renderLbCropBox(); };
      img.addEventListener('load', afterLoad);
      img.addEventListener('error', afterLoad);
      // 双击图片：在「适合窗口 ↔ 原始像素 1:1」之间切换
      img.addEventListener('dblclick', () => {
        if (lbCrop || !img.naturalWidth) return;
        lbSetView(lbView.mode === 'fit' && Math.abs(lbView.zoom - 1) < 0.0005 ? 'actual' : 'fit');
      });
      // 放大后按住拖拽平移（移动距离 < 4px 视为点击，不干扰双击等操作）
      img.addEventListener('pointerdown', (e) => {
        if (lbCrop || e.button !== 0 || !lbCanPan()) return;
        lbDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: lbView.tx, ty: lbView.ty, moved: false };
        try { img.setPointerCapture(e.pointerId); } catch (_) {}
        e.preventDefault();
      });
      img.addEventListener('pointermove', (e) => {
        if (!lbDrag || e.pointerId !== lbDrag.id) return;
        const dx = e.clientX - lbDrag.x, dy = e.clientY - lbDrag.y;
        if (!lbDrag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
        lbDrag.moved = true;
        img.classList.add('is-dragging');
        lbView.tx = lbDrag.tx + dx;
        lbView.ty = lbDrag.ty + dy;
        applyLbView();
        e.preventDefault();
      });
      const endDrag = (e) => {
        if (!lbDrag || (e && e.pointerId !== undefined && e.pointerId !== lbDrag.id)) return;
        const d = lbDrag;
        lbDrag = null;
        img.classList.remove('is-dragging');
        try { img.releasePointerCapture(d.id); } catch (_) {}
        applyLbView();
      };
      img.addEventListener('pointerup', endDrag);
      img.addEventListener('pointercancel', endDrag);
    }
    // 滚轮缩放：以光标为锚点，图片跟着光标下的点走
    if (lightboxEl) {
      lightboxEl.addEventListener('wheel', (e) => {
        if (lightboxEl.hidden || lbCrop || !img || !img.naturalWidth) return;
        e.preventDefault();
        const stepK = Math.min(1.25, Math.max(0.8, Math.pow(1.0015, -e.deltaY)));
        lbZoomTo(lbView.zoom * stepK, e.clientX, e.clientY);
      }, { passive: false });
    }
    // 裁切层：按下开始框选 / 移动 / 拉手柄；移动与松开在 document 之外也收得到（指针捕获）
    const layer = $('#imgLightboxCropLayer');
    if (layer) {
      layer.addEventListener('pointerdown', lbCropDown);
      layer.addEventListener('pointermove', lbCropMove);
      layer.addEventListener('pointerup', lbCropUp);
      layer.addEventListener('pointercancel', lbCropUp);
    }
    window.addEventListener('resize', () => {
      const box = $('#imgLightbox');
      if (box && !box.hidden) { applyLbView(); if (lbCrop) renderLbCropBox(); }
    });
  })();

  /* ============================================================
     v0.4.5 快捷收录：剪贴板盒子池（v0.4.6：图片池按行自动扩容）
     - 标题栏「快捷收录」打开；只在盒子池打开时让主进程轮询剪贴板
     - 第 1 行成品图池：每行 8 格 + 末尾「完成」；第 8 张自动加第 2 行（9–16），第 16 张加第 3 行……
       点完成前图片进成品图池，点完成后图片进第 2 行附图片池（同样每 8 张自动加一行）
     - 两个图片池最多各 8 行 64 格（与快速捕获图片池一致）；删图后多出来的空行自动收回
     - 第 3 行文字池 3 格（正向 / 负向 / 文字补充，复制顺序 / 空位优先）
     - 第 4 行链接池 1 格（整段网址才进这里，对应「来源」）
     - 录入词库：先把盒子池图片存进素材库，再打开快速捕获并填入对应框；快速捕获存入草稿 成功后清空盒子池
     ============================================================ */
  const COLLECT_ROLES = ['正向提示词', '负向提示词', '文字补充'];
  const COLLECT_MAPS = ['→ 快速捕获 · 正向', '→ 快速捕获 · 负向', '→ 补充 · 文字补充'];
  const COL_CHECK = '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.4 8.4l3 3 6.2-6.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function collectSetLive(state) {
    const el = $('#collectLive'), tx = $('#collectLiveText');
    if (!el) return;
    el.className = 'collect-live ' + (state === 'on' ? 'is-on' : state === 'wait' ? 'is-wait' : 'is-off');
    if (tx) tx.textContent = state === 'on' ? '正在监听剪贴板' : state === 'wait' ? '准备监听…' : '监听已暂停';
  }

  function collectSetChip(el, cls, text) {
    if (!el) return;
    el.className = 'collect-chip' + (cls ? ' ' + cls : '');
    el.textContent = text;
  }

  function collectFilledSlot(kind, i, dataUrl) {
    const where = kind === 'out' ? '成品图' : '附图片';
    return `<div class="collect-islot filled"><img src="${esc(dataUrl)}" alt="" draggable="false"><span class="collect-ino">${i + 1}</span><button type="button" class="collect-ix" data-collect-clear="${kind}:${i}" title="移除这张" aria-label="移除${where}池第 ${i + 1} 张">✕</button></div>`;
  }
  function collectEmptySlot(i, locked) {
    return `<div class="collect-islot empty${locked ? ' locked' : ''}"><span>${i + 1}</span></div>`;
  }

  /** 图片池行尾提示格（与图格同高，撑满第 9 列，保证网格按 9 列自动换行） */
  function collectRowHint(html) {
    return `<div class="collect-rhint collect-rowcue">${html}</div>`;
  }
  /** 新增行滚入视野（最多 8 行，弹窗超高时也能马上看到新加的空行） */
  function collectRevealLastRow(kind) {
    const el = kind === 'out' ? $('#collectOutGrid') : $('#collectRefGrid');
    const cue = el && el.lastElementChild;
    if (!cue || typeof cue.scrollIntoView !== 'function') return;
    try { cue.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (_) {/* 老内核忽略 smooth 参数 */}
  }

  function collectRenderOut() {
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

  function collectRenderRef() {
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

  function collectRenderTexts() {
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

  function collectSyncLinkUI() {
    const clear = $('#collectLinkClear');
    if (clear) clear.hidden = !collect.link;
    const has = !!collect.link.trim();
    collectSetChip($('#collectChipLink'), has ? 'is-ok' : '', has ? '已填 1/1' : '待复制');
    collectRenderSum();
  }

  function collectRenderLink() {
    const inp = $('#collectLink'), clear = $('#collectLinkClear');
    if (!inp) return;
    if (inp.value !== collect.link) inp.value = collect.link;
    if (clear) clear.hidden = !collect.link;
  }

  function collectRenderSum() {
    const el = $('#collectSum');
    if (!el) return;
    const oc = collect.out.length, rc = collect.ref.length, nt = collect.texts.filter(Boolean).length, lk = collect.link.trim() ? 1 : 0;
    el.innerHTML = `成品图 <b>${oc}</b> 张 · 附图片 <b>${rc}</b> 张 · 文字 <b>${nt}</b>/3 · 链接 <b>${lk}</b>/1`;
  }

  function renderCollectPool() {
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

  function collectToggleFinish() {
    collect.finished = !collect.finished;
    renderCollectPool();
    if (collect.finished) toast('已点「完成」：成品图池封口；之后再复制的图片会进第 2 行附图片池');
    else toast('已把「已完成」改回「完成」：可以继续往成品图池收图；附图片池已有的图保留');
  }

  function collectAddImage(dataUrl) {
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

  function collectAddText(text) {
    if (!COLLECT) return;
    const s = COLLECT.cleanText(text);
    if (!s) return;
    const idx = COLLECT.firstEmptyTextSlot(collect.texts);
    if (idx < 0) { toast('文字池 3/3 已满：先点某个文字框右边的 ✕ 清空一格，再复制文字就会补进那一格'); return; }
    collect.texts[idx] = s;
    renderCollectPool();
    toast(`识别为文字 → 放进文字池第 ${idx + 1} 格（对应「${COLLECT_ROLES[idx]}」）`, { ms: 1700 });
  }

  function collectSetLinkText(text) {
    if (!COLLECT) return;
    const s = COLLECT.cleanText(text);
    if (!s) return;
    const had = !!collect.link.trim();
    collect.link = s.slice(0, COLLECT.LINK_MAX);
    renderCollectPool();
    toast(had ? '识别为链接 → 覆盖链接池（只有 1 格，保留最新一条）' : '识别为链接 → 填进链接池（对应快速捕获的「来源」）', { ms: 1700 });
  }

  function collectClear(kind, idx) {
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

  function handleCollectClipboard(payload) {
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

  function stopCollectWatch() {
    collect.watching = false;
    collectSetLive('off');
    if (PV.collectWatchStop) {
      try { const p = PV.collectWatchStop(); if (p && p.catch) p.catch(() => {}); } catch (_) {}
    }
  }

  async function openCollectPool() {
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

  function clearCollectState() {
    collect.out = [];
    collect.ref = [];
    collect.texts = [null, null, null];
    collect.link = '';
    collect.finished = false;
    collect.handoff = false;
    renderCollectPool();
  }

  async function collectHandoffToCapture() {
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

  const btnCollectEl = $('#btnCollect');
  if (btnCollectEl) btnCollectEl.addEventListener('click', () => { openCollectPool(); });
  const collectMaskEl = $('#collectMask');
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
  const collectLinkEl = $('#collectLink');
  if (collectLinkEl) {
    collectLinkEl.addEventListener('input', (e) => {
      collect.link = e.target.value;
      collectSyncLinkUI();
    });
  }
  const collectSubmitEl = $('#collectSubmit');
  if (collectSubmitEl) collectSubmitEl.addEventListener('click', () => { collectHandoffToCapture(); });
  if (PV.onCollectClipboard) PV.onCollectClipboard((p) => handleCollectClipboard(p));

  function setCapMode(editId) {
    state.capEditId = editId || null;
    const titleEl = $('#capModalTitle'), saveEl = $('#capSave'), subEl = $('#capModalSub');
    if (titleEl) titleEl.textContent = state.capEditId ? '编辑暂存' : '快速捕获';
    if (subEl) subEl.textContent = '先存进草稿：成品图 / 编辑图 / 参考图分池记录 · 目标 ≤30 秒';
    if (saveEl) saveEl.textContent = state.capEditId ? '保存修改' : '存入草稿';
  }
  let lastCapFolder = '';
  function setCapFolder(folder) {
    const fsel = $('#capFolder');
    if (!fsel) return;
    const f = folder || UNCLASSIFIED;
    fillFolderSelect(fsel, f);
    if (fsel.value !== '__new__') lastCapFolder = fsel.value;
  }
  function refreshCapFolderKeep() {
    const fsel = $('#capFolder');
    if (!fsel) return;
    const list = folderList();
    const want = (lastCapFolder && (list.includes(lastCapFolder) || lastCapFolder === UNCLASSIFIED)) ? lastCapFolder : (list[0] || UNCLASSIFIED);
    fillFolderSelect(fsel, want);
    lastCapFolder = fsel.value;
  }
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
  function openCapture() {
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
  function openCaptureEdit(id) {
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
  let capShakeTimer = null;
  let capTitleFlashTimer = null;
  function shakeCapModal(msg) {
    const m = document.querySelector('#captureMask .capture-modal');
    if (!m) return;
    m.classList.remove('shake');
    void m.offsetWidth; // 强制重排：连续点空白也能重新播放抖动动画
    m.classList.add('shake');
    clearTimeout(capShakeTimer);
    capShakeTimer = setTimeout(() => m.classList.remove('shake'), 560);
    toast(msg || '快速捕获窗口不会因点空白关闭：请点右上角 ✕ 关闭（内容还在）', { ms: 2400 });
  }
  function flashCapTitle() {
    const el = $('#capTitle');
    if (!el) return;
    el.classList.remove('flash-empty');
    void el.offsetWidth; // 强制重排：连续点保存也能重新闪 5 次
    el.classList.add('flash-empty');
    clearTimeout(capTitleFlashTimer);
    capTitleFlashTimer = setTimeout(() => el.classList.remove('flash-empty'), 1450);
  }
  function closeModal(id) {
    const m = $('#' + id);
    if (m) m.hidden = true;
    if (id === 'dlgMask') { dlgCfg = null; dlgArmed = false; dlgSugClose(); dlgSuggest = null; if ($('#dlgCheck')) $('#dlgCheck').checked = false; if ($('#dlgTypeInput')) $('#dlgTypeInput').value = ''; }
    if (id === 'editMask') { splitterTarget = null; resetKw('ed'); }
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
  $$('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.close)));
  $$('.modal-mask').forEach((m) => m.addEventListener('mousedown', (e) => {
    if (e.target !== m) return;
    // v0.4.1：快速捕获点窗口外空白只抖动警告、不关闭；其它弹窗保持点遮罩关闭
    if (m.id === 'captureMask') { shakeCapModal(); return; }
    closeModal(m.id);
  }));

  // 图片池交互（快速捕获 + 编辑轮次共用；点击哪一格/哪个池，Ctrl+V 与「剪贴板」就贴到哪个池）
  function bindPoolScope(scope) {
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
  // v0.4.4：智能填充按钮挪到标题栏右侧，点一下按正向提示词给标题做智能填充（捕获 / 编辑各一个）
  const capTitleSmartBtn = $('#capTitleSmart');
  if (capTitleSmartBtn) capTitleSmartBtn.addEventListener('click', () => { smartFillTitle('cap'); });
  const edTitleSmartBtn = $('#edTitleSmart');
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
        editBusy = true;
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
          editBusy = false;
        }
        break;
      }
      case 'ed-final': {
        editBusy = true;
        try {
          setDB(await PV.roundFinal(r.id));
          renderAll();
          loadEditRound(roundById(r.id) || r);
          toast(`已把 R${r.n} 设为最终定稿`);
        } finally {
          editBusy = false;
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

  let capBusy = false; // 保存 草稿暂存时锁住，防止连点生成两条重复记录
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

  /* ---------- 轮次对比弹窗 ---------- */
  function openCompare() {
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

  $('#compareGrid').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pick-final]');
    if (!b) return;
    const id = b.dataset.pickFinal;
    setDB(await PV.roundFinal(id));
    closeModal('compareMask');
    renderAll();
    const nr = roundById(id);
    if (nr) toast(`已把 R${nr.n} 设为最终定稿`);
  });

  /* ---------- 顶栏与快捷键 ---------- */
  let hideTimer = null;
  function hideWithAnim() {
    appEl.classList.remove('enter');
    appEl.classList.add('exit');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      hideTimer = null;
      PV.hide();
      appEl.classList.remove('exit');
    }, 125);
  }
  $('#btnHide').addEventListener('click', hideWithAnim);
  $('#btnQuit').addEventListener('click', () => PV.quit());

  // 常用变量快捷条：静态条（快速捕获弹窗）填充按钮；按下时 preventDefault 保住提示词框里的选区
  $$('.var-bar[data-target]').forEach((bar) => { bar.innerHTML = varChipsHTML(); });
  document.addEventListener('mousedown', (e) => {
    if (e.target.closest('.var-chip')) e.preventDefault();
  });
  document.addEventListener('click', (e) => {
    const chip = e.target.closest('.var-chip');
    if (chip) applyVarChip(chip);
  });

  /* ---------- 正 / 负向提示词框折叠（快速捕获 + 编辑轮次弹窗，共四处） ---------- */
  const promptFoldState = {}; // 本次会话内记住每个框是否折叠；折叠只隐藏文本框，内容不动
  const PROMPT_FOLD_IDS = ['capPos', 'capNeg', 'edMPos', 'edMNeg'];
  function applyPromptFold(targetId, collapsed) {
    const ta = $('#' + targetId);
    if (!ta) return;
    const fld = ta.closest('.fld') || document.querySelector(`[data-prompt-fld="${targetId}"]`);
    if (fld) fld.classList.toggle('prompt-folded', !!collapsed);
    const btn = document.querySelector(`.fold-btn[data-fold="${targetId}"]`);
    if (btn) {
      btn.textContent = collapsed ? '展开' : '折叠';
      btn.setAttribute('aria-expanded', String(!collapsed));
      btn.classList.toggle('is-collapsed', !!collapsed);
      btn.title = collapsed ? '展开这个提示词文本框（内容保留）' : '折叠这个提示词文本框（内容保留，可随时展开）';
    }
    promptFoldState[targetId] = !!collapsed;
  }
  function syncPromptFolds() {
    PROMPT_FOLD_IDS.forEach((id) => {
      if (promptFoldState[id] != null) applyPromptFold(id, promptFoldState[id]);
    });
  }
  document.addEventListener('click', (e) => {
    const fold = e.target.closest('.fold-btn[data-fold]');
    if (!fold) return;
    e.preventDefault();
    const id = fold.dataset.fold;
    applyPromptFold(id, !promptFoldState[id]);
  });
  syncPromptFolds();

  /* ---------- v0.3.10 正 / 负向提示词：剪贴板粘贴（折叠前按钮）+ 右下角缩放把手 ---------- */
  const TA_MIN_H = 64, TA_MAX_H = 1200;
  function resetTaSize(ta) {
    if (!ta) return;
    ta.style.height = '';
    ta.style.minHeight = '';
  }
  /** 单击把手：按文字实际高度贴合（先 auto 再量 scrollHeight，加上下边框；折叠/隐藏时保持原样） */
  function taAutoFit(ta) {
    if (!ta) return;
    const prevH = ta.style.height, prevMin = ta.style.minHeight;
    // 先临时去掉 min-height（默认 350px），否则 scrollHeight 会被撑到 350，量不到文字真实高度
    ta.style.minHeight = '0px';
    ta.style.height = 'auto';
    const sh = ta.scrollHeight;
    if (!sh) { ta.style.height = prevH; ta.style.minHeight = prevMin; return; } // 折叠 / 隐藏时保持原样
    const cs = getComputedStyle(ta);
    const border = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    const h = Math.min(TA_MAX_H, Math.max(TA_MIN_H, Math.ceil(sh + border)));
    ta.style.minHeight = TA_MIN_H + 'px';
    ta.style.height = h + 'px';
  }
  /** 剪贴板按钮：读系统剪贴板文字贴进对应提示词框（有选区替换选区，否则接在末尾；末尾追加自动补换行） */
  async function pasteClipInto(id) {
    const ta = $('#' + id);
    if (!ta) return;
    let text = '';
    try { text = String((await (PV.readClipboard ? PV.readClipboard() : '')) || ''); } catch (_) { text = ''; }
    if (!text) { toast('剪贴板里没有文字可粘贴'); return; }
    const cur = String(ta.value || '');
    const focused = document.activeElement === ta;
    let start = cur.length, end = cur.length;
    if (focused && typeof ta.selectionStart === 'number' && typeof ta.selectionEnd === 'number') {
      start = Math.min(cur.length, Math.max(0, ta.selectionStart));
      end = Math.min(cur.length, Math.max(start, ta.selectionEnd));
    }
    const before = cur.slice(0, start), after = cur.slice(end);
    let ins = text;
    if (start === cur.length && before && !/\s$/.test(before) && !/^\s/.test(ins)) ins = '\n' + ins;
    ta.value = before + ins + after;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    const caret = before.length + ins.length;
    try { ta.focus(); ta.setSelectionRange(caret, caret); } catch (_) {}
    toast(id.indexOf('Neg') >= 0 ? '已把剪贴板文字粘贴进负向提示词' : '已把剪贴板文字粘贴进正向提示词');
  }
  document.addEventListener('click', (e) => {
    const clip = e.target.closest('[data-clip]');
    if (clip) { pasteClipInto(clip.dataset.clip); return; }
    // 快速捕获弹窗：标签栏 ✕ 移除 / 关键词点击加入或移除（编辑弹窗走 #editMask 自己的点击委托）
    const capTagEl = e.target.closest('#captureMask [data-act]');
    if (!capTagEl) return;
    if (capTagEl.dataset.act === 'tag-del') delTag('cap', capTagEl.dataset.tag);
    else if (capTagEl.dataset.act === 'kw-add') toggleKwTag('cap', capTagEl.dataset.kw);
  });
  let taDrag = null;
  document.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.ta-resize');
    if (!h) return;
    const ta = $('#' + h.dataset.resize);
    if (!ta) return;
    e.preventDefault();
    e.stopPropagation();
    taDrag = { h, ta, id: e.pointerId, startY: e.clientY, startH: ta.getBoundingClientRect().height, moved: false };
    try { h.setPointerCapture(e.pointerId); } catch (_) {}
    h.classList.add('dragging');
  });
  document.addEventListener('pointermove', (e) => {
    if (!taDrag || e.pointerId !== taDrag.id) return;
    const dy = e.clientY - taDrag.startY;
    if (!taDrag.moved && Math.abs(dy) < 4) return; // 小抖动不算拖动，松手仍按「单击自动贴合」处理
    taDrag.moved = true;
    const next = Math.min(TA_MAX_H, Math.max(TA_MIN_H, Math.round(taDrag.startH + dy)));
    taDrag.ta.style.minHeight = TA_MIN_H + 'px';
    taDrag.ta.style.height = next + 'px';
  });
  function endTaDrag(e) {
    if (!taDrag || (e && e.pointerId !== undefined && e.pointerId !== taDrag.id)) return;
    const d = taDrag;
    taDrag = null;
    d.h.classList.remove('dragging');
    try { d.h.releasePointerCapture(d.id); } catch (_) {}
    if (!d.moved) taAutoFit(d.ta);
  }
  document.addEventListener('pointerup', endTaDrag);
  document.addEventListener('pointercancel', endTaDrag);

  document.addEventListener('keydown', (e) => {
    const k = (e.key || '').toLowerCase(); // v0.3.7：个别输入法/合成事件的 key 可能为空，避免调 toLowerCase 抛错
    if (e.key === 'Escape') {
      if (cardMenuFor) return closeCardMenu();
      if (!$('#imgLightbox').hidden) {
        if (lbCrop) return endLbCrop(); // v0.6.0：裁切中按 Esc 先取消裁切，不直接关大图
        return closeLightbox();
      }
      if (dlgSugOpen) return dlgSugClose(); // v0.4.10 下拉开着时 Esc 先收下拉，再按一次才关弹窗
      if (!$('#dlgMask').hidden) return closeModal('dlgMask');
      if (!$('#hotkeyMask').hidden) return closeModal('hotkeyMask');
      if (!$('#teamMask').hidden) return closeModal('teamMask'); // v0.7.0 团队协作面板
      if (!$('#tagRuleMask').hidden) return closeModal('tagRuleMask');
      if (!$('#settingsMask').hidden) return closeModal('settingsMask');
      if (!$('#collectMask').hidden) return closeModal('collectMask'); // v0.4.5：Esc 收起盒子池并暂停监听（内容保留）
      if (!$('#delMask').hidden) return closeDelDialog();
      if (!$('#editMask').hidden) return closeModal('editMask');
      if (!$('#captureMask').hidden) { shakeCapModal(); return; } // v0.4.1：快速捕获不能用 Esc 关闭，只抖动提醒
      if (!$('#compareMask').hidden) return closeModal('compareMask');
      if (multiOn) return setMulti(false);
      if (state.queue) return endQueue();
      return hideWithAnim();
    }
    // v0.4.7 大图预览打开时：← → 循环翻看本轮最终图，其他单键快捷键不再触发
    // v0.6.0 追加：+ / - 缩放、0 适合窗口、1 原始像素、R 旋转、C 裁切、Enter 确认裁切（裁切中 Esc 已在上方处理）
    const lb = $('#imgLightbox');
    if (lb && !lb.hidden) {
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          if (!lbCrop) lightboxStep(e.key === 'ArrowRight' ? 1 : -1);
        } else if (e.key === '+' || e.key === '=') { e.preventDefault(); lbToolAct('zoom-in'); }
        else if (e.key === '-' || e.key === '_') { e.preventDefault(); lbToolAct('zoom-out'); }
        else if (e.key === '0') { e.preventDefault(); lbToolAct('fit'); }
        else if (e.key === '1') { e.preventDefault(); lbToolAct('one'); }
        else if (k === 'r') { e.preventDefault(); lbToolAct('rotate'); }
        else if (k === 'c') { e.preventDefault(); lbToolAct('crop'); }
        else if (e.key === 'Enter' && lbCrop) { e.preventDefault(); lbToolAct('crop-ok'); }
      }
      return;
    }
    // v0.4 单键快捷键：N 新建捕获、/ 聚焦搜索、1–4 切视图、F 当前条设定稿、M 多选、? 速查
    // 只在「没开弹窗、没在输入框打字、没在拆解台 / 依次粘贴」时生效；带 Ctrl / Alt 的组合键不受影响
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      const te = e.target || {};
      const tag = String(te.tagName || '').toLowerCase();
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || !!te.isContentEditable;
      const anyModal = $$('.modal-mask').some((m) => !m.hidden);
      if (e.key === '?' && !typing && !anyModal) { e.preventDefault(); openHotkeys(); return; }
      if (!typing && !anyModal && state.view !== 'splitter' && !state.queue) {
        if (k === 'n') { e.preventDefault(); openCapture(); return; }
        if (e.key === '/') { e.preventDefault(); searchInput.focus(); searchInput.select(); return; }
        // F（设定稿）/ M（多选）只对画廊视图（全部素材包 / 定稿）有意义，避免在 Inbox / 回收站里误改素材
        const galleryView = state.view === 'all' || state.view === 'final';
        if (k === 'm') { if (galleryView) { e.preventDefault(); setMulti(!multiOn); } return; }
        if (k === 'f') { if (galleryView && state.lineId) { e.preventDefault(); finalizeLine(state.lineId); } return; }
        const viewKey = { '1': 'all', '2': 'final', '3': 'inbox', '4': 'trash' }[e.key];
        if (viewKey) {
          e.preventDefault();
          resetMulti();
          state.view = viewKey; state.folder = null; state.tag = null;
          renderAll({ forceTop: true });
          return;
        }
      }
    }
    if ((e.ctrlKey || e.metaKey) && k === 'k') { e.preventDefault(); searchInput.focus(); searchInput.select(); }
    if ((e.ctrlKey || e.metaKey) && k === 'enter') {
      const em = $('#editMask'), cm = $('#captureMask');
      if (em && !em.hidden && ed.kw.open) { e.preventDefault(); runKwAnalyze('ed'); }
      else if (cm && !cm.hidden && cap.kw.open) { e.preventDefault(); runKwAnalyze('cap'); }
    }
    if ((e.ctrlKey || e.metaKey) && k === 'n') { e.preventDefault(); openCapture(); }
    if ((e.ctrlKey || e.metaKey) && k === 'v') {
      const em = $('#editMask');
      if (em && !em.hidden) {
        const t = e.target || {};
        const tag = String(t.tagName || '').toLowerCase();
        const editing = tag === 'input' || tag === 'textarea' || t.isContentEditable;
        if (!editing) { e.preventDefault(); capAddClip(ed.target, 'edit'); }
      } else {
        const mask = $('#captureMask');
        if (mask && !mask.hidden) {
          const t = e.target || {};
          const tag = String(t.tagName || '').toLowerCase();
          const editing = tag === 'input' || tag === 'textarea' || t.isContentEditable;
          if (!editing) { e.preventDefault(); capAddClip(state.capTarget, 'cap'); }
        }
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && k === 'v' && state.queue) {
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'textarea' || tag === 'input') return;
      e.preventDefault();
      queueNext();
    }
  });

  // 剪贴板里是图片时，焦点即使停在文字框里也直接把图加进图片池（截图后 Ctrl+V 即可）
  // 编辑轮次弹窗、快速捕获弹窗都支持：贴进当前「粘贴目标」池
  // 拖文件进窗口时别让 Chromium 直接导航成打开文件；编辑弹窗的补充文件池自己处理 drop
  document.addEventListener('dragover', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault();
  });
  document.addEventListener('drop', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault();
  });

  document.addEventListener('paste', (e) => {
    const em = $('#editMask'), cm = $('#captureMask');
    const scope = em && !em.hidden ? 'edit' : (cm && !cm.hidden ? 'cap' : null);
    if (!scope) return;
    const t = e.target || {};
    const tag = String(t.tagName || '').toLowerCase();
    const editing = tag === 'input' || tag === 'textarea' || t.isContentEditable;
    const cd = e.clipboardData;
    const hasImg = !!(cd && Array.from(cd.items || []).some((it) => it.type && it.type.indexOf('image/') === 0));
    if (!hasImg) {
      if (editing) return; // 纯文字照常粘进输入框
      e.preventDefault();
      capAddClip(poolTargetOf(scope), scope);
      return;
    }
    e.preventDefault();
    capAddClip(poolTargetOf(scope), scope);
  });

  const onUiState = (s) => {
    if (s === 'shown') {
      // 取消尚未执行的隐藏动画，避免“刚唤起又被 125ms 前的定时器收起”的竞态
      clearTimeout(hideTimer);
      hideTimer = null;
      appEl.classList.remove('exit', 'enter');
      void appEl.offsetWidth;
      appEl.classList.add('enter');
    } else if (s === 'hiding') hideWithAnim();
  };
  PV.onUiState(onUiState);

  /* ---------- v0.3.11 更新说明（每个版本第一次启动提示一次；inbox 里的「更新说明」也可随时重看） ---------- */
  const APP_VERSION = '0.7.2';
  const WHATS_NEW = {
    '0.3.11': ['每日自动备份 data.json（保留 7 天）', 'data.json 损坏时自动从备份恢复', '升级到 Electron 45 内核（安全修复）', '卡片小按钮点击区域放大到 28px'],
    '0.4.0': ['搜索新增「模糊」模式：记不全、漏字也能搜到', '新增筛选：出图工具 / 成图比例 / 近 7·30 天，侧栏新增本周统计', '多选可批量打标签 / 移文件夹 / 设定稿 / 复制提示词', '卡片次要按钮收进「⋯」菜单，详情底部新增「相似素材包」', '新增单键快捷键：N 捕获、/ 搜、1-4 切视图、F 定稿、M 多选、? 速查'],
    '0.4.1': ['快速捕获只能点右上角 ✕ 关闭：点窗口外空白不关闭、改为抖动警告', '成品图 / 附图图片池改为每行 8 格：填满最后一格自动加一行 8 格（最多 8 行 64 张）'],
    '0.4.2': ['快速捕获 / 编辑弹窗「文字补充」前新增「来源」链接：点最右图标用默认浏览器打开来源页面', '来源随暂存 / 每轮素材包保存，详情与 Inbox 卡片都能直接点开'],
    '0.4.3': ['快速捕获标题改为必填：为空保存时窗口抖动 + 标题框灰底闪 5 次提示', '标签栏新增「智能填充」：按 品牌-品类-主体-视觉符号 自动组合标签，去重去近似（每个 ≤ 8 字）', '没识别到可组合的关键词时会提示手动输入；快速捕获与编辑轮次弹窗都可用'],
    '0.4.4': ['「智能填充」按钮从标签栏移到标题栏右侧，改为按正向提示词智能填充标题（≤20 字）', '标题已有内容时不覆盖，自动用「 · 」把新标题追加在后面；标签栏不再有智能填充按钮'],
    '0.4.5': ['标题栏新增「分组收集」入口：打开剪贴板盒子池，在任意页面正常复制就会自动收进对应格（收起即暂停监听）', '盒子池四行：成品图池 8 格 +「完成」、附图片池 8 格、文字池 3 格（正向 / 负向 / 文字补充）、链接池 1 格（来源）', '点「完成」后图片改收进附图片池（可再点撤回）；「录入词库」把盒子池内容原样带进快速捕获对应框，存入 Inbox 后才清空'],
    '0.4.6': ['分组收集图片池自动扩容：成品图池 / 附图片池收到第 8 张时自动多开一行 8 格，第 16 张再开一行，依此类推直到 8 行 64 格', '新增的续行编号顺延（9–16、17–24…），右侧标注行号与格号；删图后多出来的空行自动收回', '两个图片池的计数改为「N 张」；录入词库可把超过 8 张的成品图 / 附图片按顺序带进快速捕获并存入 Inbox'],
    '0.4.7': ['大图预览浮层左右新增上一张 / 下一张按钮：对本轮最终图循环翻看，首尾自动相接', '支持键盘 ← → 切换，底部标注「最终图 3 / 9」；切图时右侧详情同步选中对应成品图', '只有 1 张最终图时不显示切换按钮；在「编辑图」页签打开后点箭头可直接切到最终图'],
    '0.4.8': ['大图预览切换热区扩大：图片左右两侧的空白区域都能点击翻页（左侧上一张 / 右侧下一张），不再只能点小圆钮', '按图片实际显示尺寸动态适配：图片越窄两侧热区越宽，图片再宽也不超出预览窗口、不压住图片本身（留安全间距防误触）', '鼠标移到热区上会高亮对应箭头并显示淡淡渐变提示，窗口缩放 / 切换不同尺寸图片后热区自动重算'],
    '0.4.9': ['大图预览只能点右上角 ✕ 或按 Esc 关闭，点遮罩空白 / 说明文字不再误关', '遮罩空白处的鼠标指针恢复默认箭头，不再暗示可点击关闭；左右热区翻页、键盘 ← →、右侧详情联动保持不变', '关闭后仍会清掉图片地址并收回热区，再次打开从当前选中的最终图继续看'],
    '0.4.10': ['「把所选素材包移到文件夹」点目标文件夹输入框，会下拉列出全部已有文件夹 + 未分类 +「+ 新建分类…」', '点哪项就填入哪项，也可边打字边筛选；↑↓ 键盘选、回车确认、Esc 先收下拉', '点「+ 新建分类…」收起列表并保留已打的新名字，直接输入新文件夹名即可；弹窗关掉或点别处下拉自动收起'],
    '0.5.0': ['数据更安全：正文没写上盘时不再偷改索引、也不再清理原文件，界面会明说「没存上」并可重试', '每日备份现在连素材包正文一起备份，恢复前先校验；损坏或缺失的包只读展示、不会被空壳覆盖', '修掉「明明失败却提示成功」：写入失败统一提示，变量自动保存失败会真正重试，关窗前把没存的变量同步写完', '所见即所得：只切选中卡片 / 切详情页签时不再重画整面画廊卡片，减少闪烁'],
    '0.5.1': ['关闭主窗口（右上角 ✕、Alt+F4、任务栏关闭）现在会彻底退出：悬浮球、托盘图标、定时同步与剪贴板监听一起关闭，不再留在后台', '「收起到桌面悬浮球」（标题栏 — / Esc / 托盘切换）保持不变：只藏界面，后台常驻', '退出时主动销毁托盘图标并停掉同步 / 剪贴板定时器，避免退出瞬间残留托盘或后台任务'],
    '0.5.2': ['桌面悬浮球整体缩小：球体 68 → 48px，外环与星标同步缩小，参照豆包悬浮图标的大小量级，不再挡住画面', '悬浮球窗口同步收窄，悬停放大、角标、拖拽吸边与“打开提示词库”提示都按新尺寸重排', '升级后保留原来的悬浮球位置（按球心换算），不会跳到别处'],
    '0.5.3': ['运行文件全部收在程序目录内：缓存、会话、日志、崩溃转储显式固定在 PromptVault-data，不再写系统 AppData / 临时目录', '首次启动读取旧版数据改为只读复制，不再给旧目录改名或写标记；另存 / 导出对话框默认落在程序目录的 exports 里', '分发改为免安装目录版（不再用每次自解压到系统 TEMP 的单文件便携 EXE），真正做到零外部残留'],
    '0.7.0': ['新增「团队协作」面板：底栏「团队」入口，可改我的署名、看共享位置、立即收取 / 立即发送我的改动 / 打开共享文件夹，还能看到发送回执与团队动态', '同事共享来的素材包会标出来源（卡片「同事共享 · 署名」+ 详情「来自 谁 · 时间 同步」）；对方版本不比本地新但内容不同时，只提示「版本不一致，已保留你的版本」，不覆盖也不自动合并', '收到同事的包会在共享目录 acks/ 写一张签收条，发件人能在面板看到「已送达 X 人」；新增「导出团队看板」：导出只读网页（内嵌缩略图、成员贡献、素材墙、团队动态）', '补充文件不限个数：每行 4 格，填满自动加一行；单个文件上限放宽到 2048 MB；文件格右上角新增「⤓ 下载（另存为窗口）」与「✕ 删除所选文件」两个小按钮', '草稿暂存转素材包时的备注统一改为「来自草稿暂存捕获…」，清掉残留的 Inbox 旧叫法；内置《操作手册》同步更新到 v0.7.0'],
    '0.7.1': ['编辑 / 快速捕获弹窗「文字补充」右侧新增「＋ 添加补充」：点一下就在第一个文本框后面再加一个文本框，可以加多个；第 2 个起每个框都带「✕ 删除」按钮（第一个框始终保留）', '多个文字补充框保存时按顺序用「空一行」隔开（详情、分享快照、团队同步照旧是整段文字，老数据自动按空行拆回多个文本框）', '「补充文件」标题右侧新增「⤓ 全部下载」：选一个文件夹，一次把这一轮全部补充文件各存一份进去（重名自动加 (2)，不删库里副本）；快速捕获弹窗同样可用', '详情只读补充区同步：文字补充按段分开展示；补充文件提示里的旧文案「最多 4 个」改为「进「编辑」弹窗可添加」'],
    '0.7.2': ['参数设置里三项行间距（素材包 / 最终定稿 / 草稿暂存）默认都改成 10px，「恢复默认」也回到 10px', '参数设置弹窗里的「恢复默认 / 提示 / 完成」这一行上移到「团队同步 · 共享文件夹」上面，紧跟在三根滑块之后', '以前从没调过滑块（本机记忆正好是旧默认 100 / 100 / 10）的电脑会自动跟到新默认 10px；自己调过的数值保留','团队协作面板的「自动同步」说明与底栏「同步开 / 同步关」开关联动：面板里直接显示同一个开关（点它等于点底栏开关），开关关掉时不再自动收取 / 上传（只存本机，手动「立即收取」「立即发送」仍可用），说明文字也随开关实时变化'],
    '0.6.4': ['界面改名：顶栏「分组收集」改为「快捷收录」，左侧栏「草稿暂存」「全部收集」「最终定稿」，按钮提示、弹窗标题与内置操作手册同步更新', '卡片封面更干净：不再显示左上角出图工具角标（即梦 / SD 等）和右上角「定」标记，是否定稿改看封面左下「★ 最终定稿 Rn」标记和卡片下方按钮', '内置《操作手册》同步更新到 v0.6.4，帮助窗口离线可看'],
    '0.6.3': ['团队同步的共享文件夹位置改成可配置：顶栏「参数设置」→「团队同步 · 共享文件夹」里填写，或点「选择…」用系统弹框挑文件夹', '不再写死任何共享路径；留空就是「未设置」，软件只在本机使用、不参与同步，本地功能全部照常', '保存后立刻按新位置检测：连得上就变绿「已更新」，共享里已有同事的新素材会变红提示「数据更新」点一下就收', '底栏状态行在没设置时显示「未设置共享位置 · 点此设置」，点一下直接打开设置里的这一栏'],
    '0.6.2': ['参数设置弹窗底部新增开发者信息：开发者 jimmy-白石 · 版本号 · GitHub 主页入口（点击用默认浏览器打开）', '托盘右键菜单新增「关于 PromptVault」：显示版本、开发者、联系方式与 MIT 许可，可一键访问开发者主页', '使用说明、EXE 右键属性版权栏、README 与 LICENSE 同步标注开发者 jimmy-白石（https://github.com/h270009877/）'],
    '0.6.1': ['顶栏新增「帮助」按钮：点开在独立窗口里看《操作手册》，离线内置、不联网、跟程序一起走', '手册内容自动跟着版本更新：快捷键总表、大图工具栏按钮都从源码解析生成，不怕过时', '重复点「帮助」只会把已打开的手册窗口提到最前面，不会越开越多'],
    '0.6.0': ['大图预览顶部新增悬浮工具栏：旋转（每次顺时针 90°）、裁切（拖框选区域，四角手柄可调）、缩小 / 放大 / 适合 / 1:1、另存为、OCR 识别、打开位置', '旋转与裁切只在预览里生效（库里原图不动），改完点「另存为」选位置保存；工具栏会按状态出现「还原」按钮回到原图', '缩放支持滚轮以光标为中心放大、放大后按住拖拽平移、双击图片在「适合窗口 ↔ 1:1」切换，顶部实时显示百分比', 'OCR 文字识别用 RapidOCR 离线模型（随程序内置，不联网）：识别图片里的文字并自动复制到剪贴板，点一次即可粘贴'],
  };
  let noticeShown = false;
  function showWhatsNew(force) {
    const items = WHATS_NEW[APP_VERSION] || [];
    if (!items.length) return false;
    if (!force) {
      if (uiPrefs.lastSeenVersion === APP_VERSION) return false;
      if (PV.selfTest) { uiPrefs.lastSeenVersion = APP_VERSION; saveUiPrefs(); return false; } // 自检不弹，避免遮挡断言
    }
    uiPrefs.lastSeenVersion = APP_VERSION;
    saveUiPrefs();
    toast(`已更新到 v${APP_VERSION}：${items.join(' · ')}`, { ms: 9000 });
    return true;
  }
  /** 数据保险：主进程从每日备份恢复后，启动时明确告诉用户 */
  function maybeShowDataNotice() {
    if (noticeShown) return;
    const n = DB && DB.notice;
    if (!n) return;
    if (n.type === 'restored') {
      noticeShown = true;
      const extraPack = n.packFiles ? `；同时从备份快照恢复了 ${n.packFiles} 个素材包正文` : '';
      const still = n.damagedCount ? `；但仍检测到 ${n.damagedCount} 个素材包正文损坏或缺失，无法自动恢复，请从 backup 备份里手动找回` : '';
      toast(`data.json 读取失败，已自动从每日备份恢复（${n.file}）；原损坏文件已另存为 .corrupt 留档` + extraPack + still, { ms: 12000 });
      return;
    }
    if (n.type === 'damaged') {
      noticeShown = true;
      const packs = Number(n.packs) || 0, trash = Number(n.trash) || 0;
      toast(`检测到 ${Number(n.count) || packs + trash} 个素材包的正文文件损坏或丢失（主线 ${packs} 个、回收站 ${trash} 个）。为保护数据，它们暂时不能修改或删除，原文件已保留；请从数据目录的 backup 备份里恢复，其它数据仍可正常使用`, { ms: 12000 });
    }
  }

  /* ---------- v0.2.30 参数设置：素材包 / 定稿 / Inbox 暂存 行间距（本机记忆，不同步） ---------- */
  const UI_PREF_KEY = 'pv_ui_prefs_v1';
  // v0.7.2：三项行间距默认统一为 10px
  const UI_PREF_DEF = { gapPack: 10, gapFinal: 10, gapInbox: 10 };
  const UI_PREF_MAX = 300;
  const UI_PREF_FIELDS = [
    { key: 'gapPack', range: '#setGapPackRange', input: '#setGapPack', cssVar: '--gap-pack' },
    { key: 'gapFinal', range: '#setGapFinalRange', input: '#setGapFinal', cssVar: '--gap-final' },
    { key: 'gapInbox', range: '#setGapInboxRange', input: '#setGapInbox', cssVar: '--gap-inbox' },
  ];
  let uiPrefs = Object.assign({}, UI_PREF_DEF);
  function clampGap(v, dft) {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return dft;
    return Math.max(0, Math.min(UI_PREF_MAX, n));
  }
  function applyUiPrefs() {
    const root = document.documentElement;
    UI_PREF_FIELDS.forEach((f) => root.style.setProperty(f.cssVar, uiPrefs[f.key] + 'px'));
  }
  function saveUiPrefs() {
    // v0.7.2 修复：只要本机落过一次盘，就记下「已经是新默认口径」的标记，
    // 否则用户主动把三项调成 100 / 100 / 10 后，下次启动会被误当成旧默认再次改回 10
    uiPrefs.gapDefaults10 = true;
    try { localStorage.setItem(UI_PREF_KEY, JSON.stringify(uiPrefs)); } catch (_) {}
  }
  function loadUiPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem(UI_PREF_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        // v0.7.2：默认行间距统一改成 10px；从没动过滑块（正好是旧默认 100 / 100 / 10）的本机记忆跟着新默认走
        const legacyDefault = !raw.gapDefaults10 && Number(raw.gapPack) === 100 && Number(raw.gapFinal) === 100 && Number(raw.gapInbox) === 10;
        UI_PREF_FIELDS.forEach((f) => { uiPrefs[f.key] = clampGap(raw[f.key], UI_PREF_DEF[f.key]); });
        // 先接上「已看过更新说明的版本」，再写回迁移结果；否则迁移这一次保存会把 lastSeenVersion 丢掉
        if (typeof raw.lastSeenVersion === 'string') uiPrefs.lastSeenVersion = raw.lastSeenVersion; // v0.3.11：上次看过更新说明的版本
        if (legacyDefault) {
          uiPrefs.gapPack = 10; uiPrefs.gapFinal = 10; uiPrefs.gapInbox = 10;
          uiPrefs.gapDefaults10 = true;
          saveUiPrefs();
        }
      }
    } catch (_) {}
    applyUiPrefs();
  }
  function syncSettingsInputs(skip) {
    UI_PREF_FIELDS.forEach((f) => {
      const r = $(f.range), i = $(f.input);
      if (r && skip !== f.key + ':range') r.value = uiPrefs[f.key];
      if (i && skip !== f.key + ':input') i.value = uiPrefs[f.key];
    });
  }
  function setGapPref(key, raw, from) {
    const f = UI_PREF_FIELDS.find((x) => x.key === key);
    if (!f) return;
    const v = clampGap(raw, uiPrefs[key]);
    uiPrefs[key] = v;
    applyUiPrefs();
    saveUiPrefs();
    syncSettingsInputs(key + ':' + from);
  }
  UI_PREF_FIELDS.forEach((f) => {
    const r = $(f.range), i = $(f.input);
    if (r) r.addEventListener('input', () => setGapPref(f.key, r.value, 'range'));
    if (i) {
      i.addEventListener('input', () => {
        if (String(i.value).trim() === '') return; // 允许先清空再重打，不强行填回
        setGapPref(f.key, i.value, 'input');
        // 超范围 / 非数字：立刻把输入框夹回 0~300，不让框里停在 999 这种无效值
        const shown = Number(i.value);
        if (!Number.isFinite(shown) || Math.round(shown) !== uiPrefs[f.key]) i.value = uiPrefs[f.key];
      });
      i.addEventListener('change', () => { i.value = uiPrefs[f.key]; });
      i.addEventListener('blur', () => { i.value = uiPrefs[f.key]; });
      i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); i.blur(); } });
    }
  });
  /* v0.6.2 开发者信息：设置弹窗底部版本号跟随 APP_VERSION；点 GitHub 用默认浏览器打开开发者主页 */
  const aboutVerEl = $('#aboutVer');
  if (aboutVerEl) aboutVerEl.textContent = 'v' + APP_VERSION;
  const aboutLinkEl = $('#aboutLink');
  if (aboutLinkEl) aboutLinkEl.addEventListener('click', async () => {
    try {
      const r = await PV.openExternal('https://github.com/h270009877/');
      if (!r || !r.ok) toast('打不开开发者主页：' + ((r && r.error) || '未知错误'), { ms: 5000 });
    } catch (e) {
      toast('打不开开发者主页：' + ((e && e.message) || '未知错误'), { ms: 5000 });
    }
  });
  $('#setReset').addEventListener('click', () => {
    const seen = uiPrefs.lastSeenVersion; // 重置行间距不该顺手清掉「已看过更新说明」的版本记录
    uiPrefs = Object.assign({}, UI_PREF_DEF);
    if (seen) uiPrefs.lastSeenVersion = seen;
    applyUiPrefs();
    saveUiPrefs();
    syncSettingsInputs();
    toast('已恢复默认行间距');
  });
  /* v0.6.3 团队同步 · 共享文件夹：保存（留空＝清除）/ 选择…（系统文件夹选择框，选好自动保存）/ 回车保存 */
  async function saveSyncDir() {
    const input = $('#setSyncDir');
    const btn = $('#setSyncSave');
    if (!input || (btn && btn.disabled)) return;
    if (btn) btn.disabled = true;
    try {
      const r = await PV.syncSetDir(input.value);
      syncHintSticky = ''; // 这次保存有结果了，先清掉上一次的失败提示
      if (r && r.state) renderSyncState(r.state);
      if (!r || !r.ok) {
        const msg = (r && r.error) || '保存失败';
        setSyncHint(msg, 'warn', true);
        toast('共享位置没保存：' + msg, { ms: 6000 });
        return;
      }
      input.value = r.dir || '';
      if (r.changed) toast(r.dir ? '共享位置已保存' : '已清空共享位置：本机只做本地使用，不再参与团队同步');
      else if (r.dir) toast('共享位置没有变化');
    } catch (e) {
      toast('保存共享位置失败：' + ((e && e.message) || '未知错误'), { ms: 6000 });
    } finally { if (btn) btn.disabled = false; }
  }
  const setSyncSaveBtn = $('#setSyncSave');
  if (setSyncSaveBtn) setSyncSaveBtn.addEventListener('click', saveSyncDir);
  const setSyncInputEl = $('#setSyncDir');
  if (setSyncInputEl) {
    setSyncInputEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveSyncDir(); } });
    // 用户改了输入框：上一次的失败提示作废，提示行回到当前状态说明
    setSyncInputEl.addEventListener('input', () => { if (syncHintSticky) { syncHintSticky = ''; paintSyncSettings(syncStateCache); } });
  }
  const setSyncPickBtn = $('#setSyncPick');
  if (setSyncPickBtn) setSyncPickBtn.addEventListener('click', async () => {
    if (setSyncPickBtn.disabled) return;
    setSyncPickBtn.disabled = true;
    try {
      const r = await PV.syncPickDir();
      if (!r || !r.ok) {
        if (r && r.error) toast(r.error); // 用户点「取消」：什么都不做
        return;
      }
      if (setSyncInputEl) setSyncInputEl.value = r.path || '';
      await saveSyncDir(); // 选好文件夹直接保存，不用再点一次
    } catch (e) {
      toast('打不开文件夹选择框：' + ((e && e.message) || '未知错误'));
    } finally { setSyncPickBtn.disabled = false; }
  });

  /* v0.6.1 帮助：主进程开独立窗口加载离线操作手册；已开着就提到最前面（重复点不会多开） */
  $('#btnHelp').addEventListener('click', async () => {
    const btn = $('#btnHelp');
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      const r = await PV.openHelp();
      if (!r || !r.ok) toast('打不开操作手册：' + ((r && r.error) || '手册文件缺失'), { ms: 6000 });
    } catch (e) {
      toast('打不开操作手册：' + ((e && e.message) || '未知错误'), { ms: 6000 });
    } finally { btn.disabled = false; }
  });
  $('#btnSettings').addEventListener('click', () => {
    syncSettingsInputs();
    // v0.6.3：每次打开设置都把当前生效的共享位置回填到输入框，并按当前状态刷新提示
    const cfg = syncStateCache || {};
    const sd = $('#setSyncDir');
    if (sd) sd.value = cfg.dir || '';
    syncHintSticky = '';
    paintSyncSettings(cfg);
    $('#settingsMask').hidden = false;
  });

  /* ---------- 启动 ---------- */
  async function boot() {
    loadUiPrefs(); // 先把本机记住的行间距参数铺到 CSS 变量，再渲染列表
    $('#capModel').innerHTML = TOOL_ORDER.map((k) => `<option value="${k}">${TOOLS[k].name}</option>`).join('');
    try {
      setDB(await PV.getDB());
    } catch (e) {
      console.error('getDB failed', e);
    }
    const list = getList();
    if (list.length) selectLine(list[0].id);
    else if (DB.lines.length) selectLine(DB.lines[0].id);
    renderAll({ forceTop: true });
    appEl.classList.add('enter');
    maybeShowDataNotice();          // 今天从备份恢复过：先告诉用户
    showWhatsNew(false);            // 新版本第一次打开：提示本次更新要点（自检时自动跳过）
    refreshSyncState();
  }
  // 自检用调试接口（仅挂在 window 上，不参与业务）
  window.__pvDebug = { showWhatsNew: (f) => showWhatsNew(f !== false), APP_VERSION, WHATS_NEW };
  boot();
})();
