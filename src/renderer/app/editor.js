// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 主界面 · editor.js
 * 编辑弹窗、标签与关键词、文字补充、来源链接、复制整包 / 分享 / 导出。
 * 由原 src/renderer/app.js（单文件 IIFE）按功能拆出的原生 ES Module，无需打包器。
 * 顶层声明均为模块级绑定；跨模块只读引用走 ESM live binding，跨模块重新赋值走本模块导出的 __set_* 函数。
 * 本文件由拆分脚本保留原始语句与注释（仅补充 export / setter / import）。
 */
import { $, $$, EXTRA_COLS, KW, MAX_EXTRA, PV, TOOLS, assetById, cap, ed, editBusy, esc, latestRound, lineById, roundById, roundsOf, setDB, state, toast, toolName } from './core.js';
import { callbarHTML, diffItemsHTML, renderAll } from './gallery.js';
import { UNCLASSIFIED, fillFolderSelect, normTag, tagNameErr } from './dialogs.js';
import { searchInput } from './browsing.js';
import { hidePoolPreview, renderCapPools } from './media.js';
import { resetTaSize } from './shell.js';
import { __set_editBusy } from './core.js';

export async function copyPackAs(round, tool, override) {
    const text = await PV.pkgBuild(round.id, tool, override || null);
    await PV.copy(text);
    toast(`已复制 ${toolName(tool)} 整包 · 直接粘贴即可`);
  }

  /* ---------- 编辑轮次弹窗（完整编辑：图片池 + 提示词 + 参数 + 调用 + 对比） ---------- */
  export function sameIds(a, b) {
    return a.length === b.length && a.every((x, i) => x === b[i]);
  }
  export function slotsOutIds(r) {
    const s = (r && r.slots) || {};
    return Array.isArray(s.outputs) && s.outputs.length ? s.outputs.filter(Boolean) : (s.output ? [s.output] : []);
  }
  export function slotsPoolIds(r) {
    const s = (r && r.slots) || {};
    const refsRaw = Array.isArray(s.refs) && s.refs.length ? s.refs.filter(Boolean) : (s.ref ? [s.ref] : []);
    const out = [];
    if (s.product) out.push(s.product);
    refsRaw.forEach((id) => { if (id && !out.includes(id)) out.push(id); });
    return out;
  }
  export function editVal(id) { const el = $(id); return el ? el.value : ''; }
  export function fmtSize(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  }
  export function extTag(ext) {
    const s = String(ext || '').replace(/^\./, '').slice(0, 4).toUpperCase();
    return s || 'FILE';
  }
  export function sameExtraFiles(a, b) {
    return a.length === b.length && a.every((f, i) => f.id === b[i].id && f.name === b[i].name && (Number(f.size) || 0) === (Number(b[i].size) || 0));
  }
  /** 右侧详情当前正在看的那张图（最终图页签看小图条选中的成品图；编辑图页签看编辑图） */
  export function currentPreviewAsset(r) {
    if (!r) return null;
    if (state.detailTab === 'edit') return assetById(r.slots && r.slots.product);
    const outIds = slotsOutIds(r).filter((id) => assetById(id));
    if (!outIds.length) return null;
    const idx = Math.min(Math.max(0, Number(state.detailOutIdx) || 0), outIds.length - 1);
    return assetById(outIds[idx]);
  }
  export function editOverride() {
    return {
      pos: editVal('#edMPos').trim(),
      neg: editVal('#edMNeg').trim(),
      paramsText: editVal('#edMParams').trim(),
      seed: editVal('#edMSeed').trim(),
    };
  }
  export function metaOverride() {
    const fsel = $('#edFolder');
    const f = fsel && fsel.value && fsel.value !== '__new__' ? fsel.value : UNCLASSIFIED;
    return { title: editVal('#edTitle').trim(), folder: f, tags: ed.tags.slice() };
  }
  export function isMetaDirty(l) {
    if (!l) return false;
    const m = metaOverride();
    const tags = Array.isArray(l.tags) ? l.tags : [];
    return m.title !== String(l.title || '') ||
      m.folder !== (l.folder || UNCLASSIFIED) ||
      m.tags.length !== tags.length || m.tags.some((t, i) => t !== tags[i]);
  }
  /* ---------- v0.3.10 标签栏 + 关键词提取（编辑弹窗 ed / 快速捕获 cap 共用同一套逻辑） ---------- */
  export const TAG_SCOPES = {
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
  export const tagStateOf = (scope) => (scope === 'cap' ? cap : ed);
  export const scopeEl = (scope, key) => $(TAG_SCOPES[scope][key]);

  export function renderTags(scope) {
    const wrap = scopeEl(scope, 'tags');
    if (!wrap) return;
    const s = tagStateOf(scope);
    wrap.innerHTML = s.tags.length
      ? s.tags.map((t) => `<span class="ed-tag"># ${esc(t)}<button type="button" class="ed-tag-x" data-act="tag-del" data-tag="${esc(t)}" title="移除这个标签">✕</button></span>`).join('')
      : '<span class="ed-tags-empty">还没有标签，可在下面输入添加</span>';
    markKwUsed(scope);
  }
  export function loadEditMeta(l) {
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
  export function addTagFromInput(scope) {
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
  export function delTag(scope, name) {
    const s = tagStateOf(scope);
    const next = s.tags.filter((t) => t !== name);
    if (next.length === s.tags.length) return false;
    s.tags = next;
    renderTags(scope);
    return true;
  }
  /** 点关键词字段：还没加 → 加进上方标签栏；已在标签栏 → 再点一次从标签栏移除（v0.3.10） */
  export function toggleKwTag(scope, w) {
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
  export function smartFillTitle(scope) {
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
  export function kwOpts(scope) {
    return {
      level: tagStateOf(scope).kw.level,
      structure: scopeEl(scope, 'optStructure') ? scopeEl(scope, 'optStructure').checked : true,
      dup: scopeEl(scope, 'optDup') ? scopeEl(scope, 'optDup').checked : true,
      contra: scopeEl(scope, 'optContra') ? scopeEl(scope, 'optContra').checked : true,
      missing: scopeEl(scope, 'optMissing') ? scopeEl(scope, 'optMissing').checked : true,
    };
  }
  export function resetKw(scope) {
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
  export function markKwUsed(scope) {
    const panel = scopeEl(scope, 'panel');
    if (!panel) return;
    const s = tagStateOf(scope);
    $$('.kw-chip', panel).forEach((c) => {
      const on = s.tags.includes(c.dataset.kw);
      c.classList.toggle('used', on);
      c.title = on ? '已在标签栏里（再点一次移除）' : '点击加到上方标签栏；已在标签栏时再点一次移除';
    });
  }
  export function renderKwResult(scope) {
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
  export function renderKwGrid(scope) {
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
  export function runKwAnalyze(scope) {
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
  export function openKwPanel(scope) {
    const p = scopeEl(scope, 'panel'); if (!p) return;
    const kw = tagStateOf(scope).kw;
    kw.open = true;
    p.hidden = false;
    const btn = scopeEl(scope, 'analyze'); if (btn) { btn.textContent = '收起'; btn.setAttribute('aria-expanded', 'true'); }
    if (!kw.done) runKwAnalyze(scope); else renderKwGrid(scope);
  }
  export function closeKwPanel(scope) {
    const kw = tagStateOf(scope).kw;
    kw.open = false;
    const p = scopeEl(scope, 'panel'); if (p) p.hidden = true;
    const btn = scopeEl(scope, 'analyze'); if (btn) { btn.textContent = '分析'; btn.setAttribute('aria-expanded', 'false'); }
  }
  export function bindTagScope(scope) {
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
  export async function saveEditMetaIfDirty(l) {
    if (!l || !isMetaDirty(l)) return { ok: true, changed: false };
    const m = metaOverride();
    if (!m.title) { toast('素材包标题不能为空'); $('#edTitle').focus(); return { ok: false, changed: false }; }
    const res = await PV.lineMeta(l.id, m);
    if (!res || !res.ok) { toast((res && res.error) || '归属信息保存失败'); return { ok: false, changed: false }; }
    setDB(res.db);
    loadEditMeta(lineById(l.id));
    return { ok: true, changed: true };
  }
  export function isEditDirty() {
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

  export function renderEditVersions(l, r) {
    const rs = roundsOf(l.id);
    const tabs = $('#edVerTabs');
    if (tabs) {
      tabs.innerHTML = rs.map((x) => `<button class="rtab ${x.id === r.id ? 'on' : ''} ${x.status === 'final' ? 'final' : ''}" data-act="ed-pick-round" data-id="${x.id}" title="${esc(x.note)}">R${x.n}${x.status === 'final' ? ' ★' : ''}${x.verdict === 'up' ? '<i class="vd up">↑</i>' : x.verdict === 'down' ? '<i class="vd down">↓</i>' : ''}</button>`).join('');
    }
    const t = $('#edModalTitle'), s = $('#edModalSub');
    if (t) t.textContent = `编辑轮次 · R${r.n}`;
    if (s) s.textContent = `${l.title || '未命名'} · ${l.folder || '未分类'} · 共 ${rs.length} 轮`;
  }
  export function renderEditCallbar(l, r) {
    const wrap = $('#edCallbar');
    if (wrap) wrap.innerHTML = callbarHTML(l, r, ed.tool, 'edToolSel');
  }
  export function renderEditDiff(r) {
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
  export function extraSlotsHTML(files) {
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
  export function extraTipHTML(files) {
    return files.length
      ? `已附 <b>${files.length}</b> 个文件 · 已复制进库里 files 文件夹，原处文件不动 · 点格子可更换，右上角 ⤓ 下载（另存为）/ ✕ 删除所选文件`
      : '文件会复制一份进库里的 files 文件夹保存，你电脑上的原文件不动（任意格式，单个 ≤ 2048 MB，不限个数：每行 4 格，填满自动加一行）。';
  }
  export function renderExtraPool(pool, tip, files) {
    if (!pool) return;
    pool.innerHTML = extraSlotsHTML(files);
    if (tip) tip.innerHTML = extraTipHTML(files);
  }
  export function renderEditExtra() { renderExtraPool($('#edExtraPool'), $('#edExtraTip'), ed.extraFiles); }
  export function renderCapExtra() { renderExtraPool($('#capExtraPool'), $('#capExtraTip'), state.capExtraFiles); }

  /* ---------- v0.7.1 文字补充：多个文本框（编辑弹窗 + 快速捕获共用） ----------
     保存时：各框内容去首尾空白、丢掉空框，再用「空一行」(\n\n) 拼成原来的 extraText 字符串；
     读取时：按空行把 extraText 拆回多个文本框。旧数据不用迁移，详情 / 分享快照 / 团队同步照旧用整段文字。 */
  export const EXTRA_TEXT_MAX = 20; // 兜底上限：正常够用，防止误点加到几百个
  export const EXTRA_TEXT_PH1 = '例如：这一轮顺手记下拍摄脚本 / 客户反馈 / 后续想试的方向…';
  export const EXTRA_TEXT_PH2 = '继续补充：参考资料 / 客户反馈 / 下一轮想试的方向…';
  export const extraTextStore = {
    ed: { list: () => $('#edExtraTextList'), firstId: 'edMExtraText' },
    cap: { list: () => $('#capExtraTextList'), firstId: 'capMExtraText' },
  };
  export function extraTextBoxEls(which) {
    const c = extraTextStore[which === 'cap' ? 'cap' : 'ed'];
    const list = c ? c.list() : null;
    return list ? Array.from(list.querySelectorAll('textarea')) : [];
  }
  export function extraTextBoxValues(which) { return extraTextBoxEls(which).map((t) => t.value); }
  export function extraTextJoin(vals) {
    return (Array.isArray(vals) ? vals : []).map((v) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim()).filter(Boolean).join('\n\n');
  }
  export function extraTextSplit(text) {
    const raw = String(text == null ? '' : text).replace(/\r\n/g, '\n').trim();
    if (!raw) return [''];
    const parts = raw.split(/\n[ \t]*\n+/).map((x) => x.trim()).filter(Boolean);
    return parts.length ? parts : [''];
  }
  export function extraTextCanon(text) { return extraTextSplit(text).filter(Boolean).join('\n\n'); }
  export function renderExtraTextBoxes(which, values) {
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
  export function extraTextBoxAdd(which) {
    const w = which === 'cap' ? 'cap' : 'ed';
    const vals = extraTextBoxValues(w);
    if (vals.length >= EXTRA_TEXT_MAX) { toast(`文字补充最多 ${EXTRA_TEXT_MAX} 个文本框，已够用`); return; }
    vals.push('');
    renderExtraTextBoxes(w, vals);
    const els = extraTextBoxEls(w);
    const last = els[els.length - 1];
    if (last) { try { last.focus(); if (last.scrollIntoView) last.scrollIntoView({ block: 'nearest' }); } catch (_) {} }
  }
  export function extraTextBoxDel(which, idx) {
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

  /* ---------- v0.4.2 来源链接：规范化 + 用默认浏览器打开（快速捕获 / 编辑弹窗 / 详情共用） ---------- */
  export function normalizeSourceUrl(raw) {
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
  export async function openSourceUrl(url) {
    const res = normalizeSourceUrl(url);
    if (res.empty) return { ok: false, error: 'empty' };
    if (!res.ok) { toast(res.error); return { ok: false, error: 'invalid' }; }
    const out = await PV.openExternal(res.url);
    if (out && out.ok) toast(`已用默认浏览器打开来源：${res.url}`, { ms: 3200 });
    else toast(`打不开来源链接：${(out && out.error) || '未知原因'}`);
    return out || { ok: false };
  }
  export function openSourceFromInput(input) {
    const res = normalizeSourceUrl(input ? input.value : '');
    if (res.empty) { toast('先填来源链接，再点右边图标打开来源页面'); if (input) input.focus(); return Promise.resolve({ ok: false, error: 'empty' }); }
    if (!res.ok) { toast(res.error); if (input) input.focus(); return Promise.resolve({ ok: false, error: 'invalid' }); }
    if (input) input.value = res.url; // 把补全后的规范链接写回输入框，保存时存的就是同一串
    return openSourceUrl(res.url);
  }

  export function loadEditRound(r) {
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

  export function openEditModal(lineId, roundId) {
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

  export async function saveEditNewRound() {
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
    __set_editBusy(true);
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
      __set_editBusy(false);
    }
  }

  export async function saveEditCurrentRound() {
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
    __set_editBusy(true);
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
      __set_editBusy(false);
    }
  }

  /* 补充文件：选文件 / 拖入 / 更换 / 移除（编辑弹窗与快速捕获共用；which: 'ed' | 'cap'） */
  export const extraStore = {
    ed: { files: () => ed.extraFiles, render: renderEditExtra },
    cap: { files: () => state.capExtraFiles, render: renderCapExtra },
  };
  export const getExtra = (which) => extraStore[which === 'cap' ? 'cap' : 'ed'];

  /* v0.7.1 补充文件「全部下载」：选一个文件夹，一次把这一组补充文件各存一份进去（库里副本不动） */
  export async function saveAllExtra(which) {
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

  export function applyExtraImport(res, replaceIdx, which) {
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
  export async function pickExtraFiles(replaceIdx, which) {
    const st = getExtra(which), list = st.files();
    replaceIdx = replaceIdx == null || isNaN(Number(replaceIdx)) ? null : Number(replaceIdx);
    const rest = list.filter((_, i) => i !== replaceIdx);
    const limit = replaceIdx == null ? Math.max(0, MAX_EXTRA - list.length) : 1;
    if (limit <= 0) { toast('补充文件数量已达上限'); return; }
    const res = await PV.extraPick({ existing: rest.map((f) => f.name), limit });
    if (!res || res.canceled) return;
    applyExtraImport(res, replaceIdx, which);
  }
  export async function dropExtraFiles(filePaths, replaceIdx, which) {
    const st = getExtra(which), list = st.files();
    replaceIdx = replaceIdx == null || isNaN(Number(replaceIdx)) ? null : Number(replaceIdx);
    const rest = list.filter((_, i) => i !== replaceIdx);
    const limit = replaceIdx == null ? Math.max(0, MAX_EXTRA - list.length) : 1;
    if (limit <= 0 && replaceIdx == null) { toast('补充文件数量已达上限'); return; }
    const res = await PV.extraImport(filePaths, { existing: rest.map((f) => f.name), limit: Math.max(1, limit) });
    applyExtraImport(res, replaceIdx, which);
  }
  export function bindExtraPool(el, which) {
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

/* v0.7.2 模块化：以下顶层副作用（事件注册 / 订阅 / DOM 初始化）集中在 initEditor()。
   模块之间存在循环引用，入口会在全部模块求值完成后按原顺序调用各 init*，避免访问尚未初始化的 const（TDZ）。 */
export function initEditor() {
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
  $$('.source-fld').forEach((fld) => {
    const input = fld.querySelector('.source-input');
    const btn = fld.querySelector('.source-open');
    if (btn) btn.addEventListener('click', () => { openSourceFromInput(input); });
    if (input) input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); openSourceFromInput(input); }
    });
  });
  bindExtraPool($('#edExtraPool'), 'ed');
  bindExtraPool($('#capExtraPool'), 'cap');
  $$('[data-extra-all]').forEach((btn) => btn.addEventListener('click', () => { saveAllExtra(btn.dataset.extraAll); }));
  $('#edSaveNew').addEventListener('click', saveEditNewRound);
  $('#edSaveEdit').addEventListener('click', saveEditCurrentRound);
}
