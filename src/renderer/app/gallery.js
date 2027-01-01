// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 主界面 · gallery.js
 * 筛选/排序、画廊与回收站渲染、多选、卡片操作菜单。
 * 由原 src/renderer/app.js（单文件 IIFE）按功能拆出的原生 ES Module，无需打包器。
 * 顶层声明均为模块级绑定；跨模块只读引用走 ESM live binding，跨模块重新赋值走本模块导出的 __set_* 函数。
 * 本文件由拆分脚本保留原始语句与注释（仅补充 export / setter / import）。
 */
import { $, $$, DB, GALLERY_PAGE, PV, SEARCH, TOOLS, TOOL_ORDER, assetById, curLine, curRound, currentList, esc, filledText, galleryHtmlCache, galleryKey, galleryShown, index, latestRound, lineById, multiOn, multiSel, roundById, roundsOf, setDB, state, syncSplitterPane, timeAgo, toast, toolFor, toolName, trashList } from './core.js';
import { UNCLASSIFIED, folderList, normTag } from './dialogs.js';
import { syncWhenText } from './sync.js';
import { galleryBusy, openDelDialog } from './browsing.js';
import { extTag, fmtSize, openEditModal, slotsOutIds } from './editor.js';
import { __set_currentList, __set_galleryHtmlCache, __set_galleryKey, __set_galleryShown, __set_multiOn } from './core.js';
import { __set_galleryBusy } from './browsing.js';

export function fieldsOf(l) {
    const c = index();
    let f = c.fieldsMap.get(l.id);
    if (f !== undefined) return f;
    f = SEARCH.buildFields(l, roundsOf(l.id), toolName);
    c.fieldsMap.set(l.id, f);
    return f;
  }
  export function hay(l) {
    const c = index();
    let h = c.hayMap.get(l.id);
    if (h !== undefined) return h;
    h = SEARCH.hayOf(fieldsOf(l));
    c.hayMap.set(l.id, h);
    return h;
  }
  export function getList() {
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
  export function arOfRound(r) {
    if (!r) return '';
    if (r.ar) return String(r.ar);
    return SEARCH.deriveAr(r.paramsText);
  }
  /** 本周起点（周一 00:00，本机时间）：周统计用 */
  export function weekStartTs(nowMs) {
    const d = new Date(nowMs == null ? Date.now() : nowMs);
    const back = (d.getDay() + 6) % 7; // 周一 = 0，周日 = 6
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - back);
    return d.getTime();
  }

  /* ---------------- 渲染：左侧栏 ---------------- */
  export function renderSidebar() {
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
  export function renderWeekStats() {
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
  export function arOptions() {
    const map = new Map();
    (DB.rounds || []).forEach((r) => {
      const ar = arOfRound(r);
      if (ar && /^\d+:\d+$/.test(ar)) map.set(ar, (map.get(ar) || 0) + 1);
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }
  export function refreshFilterUI() {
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
  export let simCache = { db: null, items: [], byId: new Map() };
  export function similarLines(l, n) {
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
  export function cardHTML(l) {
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

  export function inboxAssetIds(it) {
    if (!it) return [];
    if (Array.isArray(it.assetIds)) return it.assetIds.filter(Boolean);
    return it.assetId ? [it.assetId] : [];
  }
  export function inboxOutputIds(it) {
    return it && Array.isArray(it.outputIds) ? it.outputIds.filter(Boolean) : [];
  }
  export function inboxMetaText(it) {
    const outN = inboxOutputIds(it).length;
    const poolN = inboxAssetIds(it).length;
    if (!outN && !poolN) return '未附图片';
    const parts = [];
    if (outN) parts.push(`成品图 ${outN} 张`);
    if (poolN) parts.push(poolN === 1 ? '编辑图 1 张' : `编辑图 1 张 + 参考图 ${poolN - 1} 张`);
    return `已附图片：${parts.join(' · ')}`;
  }
  export function inboxThumbsHTML(it) {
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

  export function renderInboxList() {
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

  export function inboxDetailHTML() {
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
  export function trashCoverId(t) {
    const rs = (t.rounds || []).slice().sort((a, b) => a.n - b.n);
    const latest = rs[rs.length - 1];
    const finalR = rs.slice().reverse().find((r) => r.status === 'final');
    return (latest && latest.slots && latest.slots.output) || (finalR && finalR.slots && finalR.slots.output) || null;
  }
  export function renderTrashList() {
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
  export function trashDetailHTML() {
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
  export function diffItemsHTML(d) {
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
  export function callbarHTML(l, r, tool, selId) {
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

  export function detailHTML() {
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

  export function updateCallbar() {
    const l = curLine(), r = curRound();
    const wrap = $('#callbarWrap');
    if (!l || !r || !wrap) return;
    wrap.innerHTML = callbarHTML(l, r, toolFor(l, r));
  }

  /* ---------------- 总渲染 ---------------- */
  /* 画廊分页：一次只画 GALLERY_PAGE 张，滚到底部自动加载下一批；点「加载更多」也行 */
  export function galleryHTML(list) {
    const shown = list.slice(0, galleryShown);
    let html = shown.map(cardHTML).join('');
    if (list.length > shown.length) {
      html += `<div class="gallery-more" id="galleryMore"><button type="button" class="ghost-btn sm" data-act="gallery-more">加载更多（已显示 ${shown.length} / ${list.length}）</button></div>`;
    }
    return html;
  }
  export function appendGalleryPage() {
    const galleryEl = $('#gallery');
    if (!galleryEl || galleryEl.hidden) return;
    const list = getList();
    if (galleryShown >= list.length) return;
    __set_currentList(list);
    const from = galleryShown;
    const next = Math.min(from + GALLERY_PAGE, list.length);
    const more = $('#galleryMore');
    if (more) more.remove();
    galleryEl.insertAdjacentHTML('beforeend', list.slice(from, next).map(cardHTML).join(''));
    __set_galleryShown(next);
    __set_galleryHtmlCache(null); // 已直接追加了 DOM，旧缓存不能再代表当前画廊
    if (galleryShown < list.length) {
      galleryEl.insertAdjacentHTML('beforeend', `<div class="gallery-more" id="galleryMore"><button type="button" class="ghost-btn sm" data-act="gallery-more">加载更多（已显示 ${galleryShown} / ${list.length}）</button></div>`);
    }
    paintMulti();
  }

  /* ---------------- v0.3.1 多选（勾选多条素材包 → 一起移入回收站） ---------------- */
  export function resetMulti() { __set_multiOn(false); multiSel.clear(); }
  export function pruneMultiSel() {
    const alive = new Set(DB.lines.map((l) => l.id));
    Array.from(multiSel).forEach((id) => { if (!alive.has(id)) multiSel.delete(id); });
  }
  export function paintMulti() {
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
  export function setMulti(on) {
    __set_multiOn(!!on);
    if (!multiOn) multiSel.clear();
    renderAll();
  }
  export function togglePick(id) {
    if (!lineById(id)) return;
    if (multiSel.has(id)) multiSel.delete(id); else multiSel.add(id);
    paintMulti();
  }
  export const multiIds = () => Array.from(multiSel).filter((id) => lineById(id));
  export function parseTagInput(val) {
    const out = [];
    String(val == null ? '' : val).split(/[\s,，、;；]+/).forEach((raw) => {
      const n = normTag(raw);
      if (n && !out.includes(n)) out.push(n);
    });
    return out;
  }

  /* ---------------- v0.4 卡片动作（卡片按钮、⋯ 菜单、快捷键 F、批量设定稿共用同一套逻辑） ---------------- */
  export async function finalizeLine(id) {
    if (galleryBusy) return;
    const fl = lineById(id);
    if (!fl) return;
    const latest = latestRound(fl.id);
    if (!latest) { toast('这条还没有素材轮次，先去草稿暂存转为素材包'); return; }
    const curFin = roundsOf(fl.id).slice().reverse().find((r) => r.status === 'final');
    if (curFin && curFin.id === latest.id) { toast(`「${fl.title || '未命名'}」R${latest.n} 已是最终定稿`); return; }
    __set_galleryBusy(true);
    try {
      setDB(await PV.roundFinal(latest.id));
      renderAll();
      toast(`已把「${fl.title || '未命名'}」R${latest.n} 设为最终定稿`);
    } catch (err) {
      toast('设为最终定稿失败：' + ((err && err.message) || err));
    } finally {
      __set_galleryBusy(false);
    }
  }
  export async function doLineAction(act, id) {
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
  export let cardMenuFor = null;
  export function closeCardMenu() {
    const menu = $('#cardMenu');
    if (menu) menu.hidden = true;
    if (cardMenuFor) {
      $$('#gallery .more-btn.on').forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-expanded', 'false'); });
    }
    cardMenuFor = null;
  }
  export function toggleCardMenu(btn) {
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
  export const CARD_MENU_ACT = { edit: 'edit-line', star: 'star', 'copy-prompt': 'quick-prompt', 'copy-pack': 'quick-pack', del: 'del-line' };

  export function renderAll(opts) {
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
    __set_currentList(list);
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
    if (resetGallery) { __set_galleryKey(gkey); __set_galleryShown(GALLERY_PAGE); }
    if (galleryShown < GALLERY_PAGE) __set_galleryShown(GALLERY_PAGE);
    const galleryEl = $('#gallery');
    const prevGalleryTop = resetGallery ? 0 : galleryEl.scrollTop;
    // cardHTML 还会用到 multiOn（决定是否渲染勾选框）；选中高亮不重建节点，命中缓存后只改 class
    const gHtmlKey = gkey + '\u0002' + galleryShown + '\u0002' + (multiOn ? '1' : '0');
    if (galleryHtmlCache && galleryHtmlCache.db === DB && galleryHtmlCache.key === gHtmlKey) {
      // 命中：DOM 里还是同一份卡片，保留节点（滚动位置、图片都不动），只同步「当前选中」高亮
      $$('#gallery .card').forEach((c) => c.classList.toggle('selected', c.dataset.id === state.lineId));
    } else {
      __set_galleryHtmlCache({ db: DB, key: gHtmlKey, html: galleryHTML(list) });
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

  export function selectLine(id) {
    state.lineId = id;
    const rs = roundsOf(id);
    state.roundId = rs.length ? rs[rs.length - 1].id : null;
    state.detailTab = 'out';
    state.detailOutIdx = 0;
  }
