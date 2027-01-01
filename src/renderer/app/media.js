// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 主界面 · media.js
 * 图片队列与图片池、灯箱预览、灯箱编辑 / 裁切 / OCR / 悬浮工具条。
 * 由原 src/renderer/app.js（单文件 IIFE）按功能拆出的原生 ES Module，无需打包器。
 * 顶层声明均为模块级绑定；跨模块只读引用走 ESM live binding，跨模块重新赋值走本模块导出的 __set_* 函数。
 * 本文件由拆分脚本保留原始语句与注释（仅补充 export / setter / import）。
 */
import { $, PV, assetById, curLine, curRound, ed, esc, setDB, state, toast, toolFor } from './core.js';
import { detailHTML } from './gallery.js';
import { currentPreviewAsset, slotsOutIds } from './editor.js';

export async function doShare() {
    const r = curRound();
    if (!r) return;
    const res = await PV.shareExportHtml(r.id);
    if (res && res.ok) toast(`已导出只读 HTML（锁定 R${r.n} · 内嵌 ${res.images || 0} 张图）→ ${res.path}`);
    else if (res && res.canceled) return;
    else toast('导出失败：请确认保存位置可写后重试');
  }

  export async function doExportPack() {
    const l = curLine();
    if (!l) return;
    const res = await PV.exportPack(l.id);
    if (res && res.ok) toast(`已导出 ${res.rounds} 轮 / ${res.files} 个文件 → ${res.dir}`);
    else if (res && res.canceled) return;
    else toast('导出失败：请确认导出文件夹可写后重试');
  }

  /* ---------- 依次粘贴（文本队列） ---------- */
  export let queueBusy = false; // 「下一条」正在复制时锁住，防止连点重复复制 / 跳项
  export async function startQueue(roundArg, toolArg, override) {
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
  export async function queueNext() {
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
  export function endQueue() {
    state.queue = null;
    const bar = $('#queueBar');
    if (bar) bar.hidden = true;
  }

  /* ---------- 图片池（快速捕获弹窗 + 编辑轮次弹窗共用） ----------
     每行 8 格；填满当前行最后一格时自动追加下一行 8 格空位（v0.4.1）：
       成品图池（每行 8 格：第 1 张为主成品图，其余为候选，最多 8 行 64 张）
       附图片池（每行 8 格：第 1 张编辑图，第 2 张起为参考图，最多 8 行 64 张）
     scope='cap' 用于快速捕获 / 编辑暂存；scope='edit' 用于编辑轮次弹窗 ---------- */
  export const POOL_ROW = 8;
  export const POOL_MAX = 64; // 最多 8 行；与 store.js 的 MAX_INBOX_POOL / MAX_OUTPUTS 对齐
  export const CAP_POOLS = { out: { max: POOL_MAX, where: '成品图池' }, ref: { max: POOL_MAX, where: '附图片池' } };
  /** 当前已放 n 张时该渲染多少格：至少一行 8 格；放满一行后自动再加一行（到上限为止） */
  export function poolSlotCount(n, max) {
    const rows = Math.max(1, Math.ceil((Math.max(0, n) + 1) / POOL_ROW));
    return Math.min(max, rows * POOL_ROW);
  }
  export const POOL_IDS = {
    cap: {
      out: { pool: '#capOutPool', tip: '#capOutTip', tag: '#capOutPasteTag', fld: '#capOutFld' },
      ref: { pool: '#capPool', tip: '#capPoolTip', tag: '#capRefPasteTag', fld: '#capRefFld' },
    },
    edit: {
      out: { pool: '#edOutPool', tip: '#edOutTip', tag: '#edOutPasteTag', fld: '#edOutFld' },
      ref: { pool: '#edRefPool', tip: '#edRefTip', tag: '#edRefPasteTag', fld: '#edRefFld' },
    },
  };
  export const poolRole = (idx) => (idx === 0 ? '编辑图' : '参考图');
  export const capPoolRole = (kind, idx) => (kind === 'out' ? '成品图' : poolRole(idx));
  export const poolIdsOf = (scope, kind) => (scope === 'edit'
    ? (kind === 'out' ? ed.outIds : ed.refIds)
    : (kind === 'out' ? state.capOutAssets : state.capAssets));
  export const poolTargetOf = (scope) => (scope === 'edit' ? ed.target : state.capTarget);
  export const poolElOf = (scope, kind) => $((POOL_IDS[scope] || POOL_IDS.cap)[kind].pool);

  export function capPoolTipHTML(kind, n) {
    if (kind === 'out') {
      if (!n) return '<b>还没成品图：</b>把生成好的图用「剪贴板」贴进来或「选文件」；点空格也能选。';
      if (n === 1) return '<b>已加 1 张成品图：</b>第 1 张作为主成品图。';
      return `<b>已加 ${n} 张成品图：</b>第 1 张作为主成品图，其余 ${n - 1} 张作为候选。`;
    }
    if (!n) return '<b>还没附图：</b>第 1 张会作为「编辑图」，第 2 张起作为「参考图」（产品图也算参考图）。';
    if (n === 1) return '<b>已加 1 张：编辑图 ✓</b>（再加的图会依次作为参考图）。';
    return `<b>已加 ${n} 张：编辑图 1 张 + 参考图 ${n - 1} 张。</b>`;
  }

  export function renderCapPool(kind, scope) {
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

  export function renderCapTarget(scope) {
    scope = scope || 'cap';
    const cfg = (POOL_IDS[scope] || POOL_IDS.cap);
    const t = poolTargetOf(scope);
    const ot = $(cfg.out.tag), rt = $(cfg.ref.tag), of = $(cfg.out.fld), rf = $(cfg.ref.fld);
    if (ot) ot.classList.toggle('on', t === 'out');
    if (rt) rt.classList.toggle('on', t === 'ref');
    if (of) of.classList.toggle('target', t === 'out');
    if (rf) rf.classList.toggle('target', t === 'ref');
  }

  export function renderCapPools(scope) {
    scope = scope || 'cap';
    renderCapPool('out', scope);
    renderCapPool('ref', scope);
    renderCapTarget(scope);
  }

  export function setPoolTarget(scope, kind) {
    if (poolTargetOf(scope) === kind) return;
    if (scope === 'edit') ed.target = kind;
    else state.capTarget = kind;
    renderCapTarget(scope);
  }
  export function capAddAssets(kind, ids, scope) {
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

  export let poolBusy = false; // v0.2.24：选图 / 粘贴导入期间互斥，连点不会重复弹选择框或重复导入
  export async function capAddClip(kind, scope) {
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

  export async function capPickFiles(kind, scope) {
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
  export function positionPoolPreview(el) {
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
  export function showPoolPreview(el) {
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
  export function hidePoolPreview() { const pv = $('#poolPreview'); if (pv) pv.hidden = true; }

  /* 右侧详情 · 预览大图浮层
     v0.4.7：左右箭头（及键盘 ← →）对「本轮最终图」循环预览；在「编辑图」页签打开时也能一键切到最终图。
     切换时同步右侧详情的页签与选中成品图，关掉浮层后详情就停在最后看的那张。
     v0.4.8：按当前图片实际显示范围，把图片左右两侧空白自动划为上一张 / 下一张热区，
     窄图两侧热区更宽、宽图不超出可视范围，且始终留安全间距不压图片。
     v0.4.9：只能通过右上角 ✕ 或 Esc 关闭（点遮罩空白 / 说明文字不再关闭）。 */
  export let lbNav = null; // { ids: 本轮最终图 id 列表, idx: 当前显示下标（编辑图为 -1） }
  export let lbHotRaf = 0;
  export const LB_HOT_GAP = 10; // 热区与图片边缘的安全间距（px），避免点到图片边缘误翻页
  export const LB_HOT_MIN = 12; // 单侧空白不足这个宽度就不启用热区，避免极窄误触
  /* v0.6.0 悬浮工具栏状态：
     - lbEdit：预览里的临时编辑（旋转 / 裁切结果，PNG dataURL）；不写回库，null = 显示原图
     - lbView：缩放视图，mode='fit'（适合窗口）/ 'actual'（原始像素 1:1），zoom 相对当前布局尺寸，tx/ty 平移
     - lbCrop：裁切模式 { rect:{x,y,w,h} 原图像素坐标, drag }；null = 不在裁切 */
  export let lbAssetId = ''; // 当前大图显示的素材 id
  export let lbEdit = null;
  export let lbView = { mode: 'fit', zoom: 1, tx: 0, ty: 0 };
  export let lbCrop = null;
  export let lbDrag = null;
  export let lbBusy = false; // 旋转 / 裁切 / 另存 进行中
  export let lbOcrBusy = false; // OCR 进行中
  export const clampLb = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  export function lbHotEls() {
    return {
      box: $('#imgLightbox'), img: $('#imgLightboxImg'),
      prev: $('#imgLightboxHotPrev'), next: $('#imgLightboxHotNext'),
    };
  }

  export function hideLightboxHot() {
    const { prev, next } = lbHotEls();
    if (prev) prev.classList.remove('is-on');
    if (next) next.classList.remove('is-on');
  }

  /** v0.4.8：按当前图片实际显示位置 / 尺寸重算左右空白热区（不覆盖图片、不超出浮层） */
  export function layoutLightboxHot() {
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

  export function scheduleLightboxHot() {
    if (lbHotRaf) cancelAnimationFrame(lbHotRaf);
    // 等两帧：第一帧等布局稳定，第二帧拿到图片按新尺寸排好的实际位置
    lbHotRaf = requestAnimationFrame(() => {
      lbHotRaf = requestAnimationFrame(layoutLightboxHot);
    });
  }

  export function lbOutIds(r) {
    return slotsOutIds(r).filter((id) => assetById(id));
  }

  /* ============================================================
     v0.6.0 大图预览悬浮工具栏：旋转 / 裁切 / 缩放（缩小 · 百分比 · 放大 · 适合 · 1:1）/ 另存为 / OCR / 打开位置
     - 旋转、裁切只在预览里生效（主进程用 nativeImage 处理，结果回 PNG dataURL），库里原图不动；
       需要保留就点「另存为」写到用户选择的位置。
     - 缩放在渲染层用 CSS transform 完成：滚轮以光标为锚点、放大后可按住拖拽平移、双击在「适合 ↔ 1:1」切换。
     - 裁切：整屏压暗 + 选框（四角手柄缩放 / 框内移动 / 空白处重新框选），确认后写回预览。 */
  export function lbCurAsset() { return lbAssetId ? assetById(lbAssetId) : null; }

  /** 限制平移范围：图片边缘之外不能拖出空白（放大内容小于视口时不允许平移） */
  export function lbClampView() {
    const img = $('#imgLightboxImg'), box = $('#imgLightbox');
    if (!img || !box) return;
    const bw = box.clientWidth || 1, bh = box.clientHeight || 1;
    const w = (img.offsetWidth || 0) * lbView.zoom, h = (img.offsetHeight || 0) * lbView.zoom;
    const mx = Math.max(0, (w - bw) / 2), my = Math.max(0, (h - bh) / 2);
    lbView.tx = clampLb(lbView.tx || 0, -mx, mx);
    lbView.ty = clampLb(lbView.ty || 0, -my, my);
  }

  export function lbCanPan() {
    const img = $('#imgLightboxImg'), box = $('#imgLightbox');
    if (!img || !box) return false;
    const w = (img.offsetWidth || 0) * lbView.zoom, h = (img.offsetHeight || 0) * lbView.zoom;
    return w > box.clientWidth + 1 || h > box.clientHeight + 1;
  }

  /** 当前显示比例（%）：适合窗口时可能小于 100，1:1 时以真实像素为基准 */
  export function lbPct() {
    const img = $('#imgLightboxImg');
    if (!img || !img.naturalWidth) return 100;
    return Math.round((img.clientWidth || img.naturalWidth) / img.naturalWidth * lbView.zoom * 100);
  }

  /** 把缩放 / 平移 / 原始像素类名应用到图片，并同步工具栏百分比、还原按钮、左右热区 */
  export function applyLbView() {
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

  export function lbSetView(mode) {
    if (lbCrop) return; // 裁切中不切缩放，保证选框坐标和屏幕一致
    lbView = { mode: mode === 'actual' ? 'actual' : 'fit', zoom: 1, tx: 0, ty: 0 };
    applyLbView();
  }

  /** 以屏幕坐标 (cx, cy) 为锚点缩放；不传坐标则围绕画面中心。绝对比例限制在 10%–800% */
  export function lbZoomTo(nextZoom, cx, cy) {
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

  export function lbResetViewOnly() {
    lbView = { mode: 'fit', zoom: 1, tx: 0, ty: 0 };
    lbDrag = null;
  }

  /** 关闭 / 换图时把预览里的一切临时状态清干净（不写库，不影响原图） */
  export function lbResetAll() {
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
  export function lbImgRect() {
    const img = $('#imgLightboxImg');
    if (!img || !img.naturalWidth) return null;
    const r = img.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }

  export function renderLbCropBox() {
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

  export function startLbCrop() {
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

  export function endLbCrop() {
    lbCrop = null;
    const box = $('#imgLightbox');
    if (box) box.classList.remove('is-crop');
    const layer = $('#imgLightboxCropLayer'), bar = $('#imgLightboxCropBar'), b = $('#imgLightboxCropBox');
    if (layer) layer.hidden = true;
    if (bar) bar.hidden = true;
    if (b) { b.style.left = '0px'; b.style.top = '0px'; b.style.width = '0px'; b.style.height = '0px'; }
    if (box && !box.hidden) applyLbView();
  }

  export function lbCropDown(e) {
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

  export function lbCropMove(e) {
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

  export function lbCropUp(e) {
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
  export async function lbRotate() {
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

  export async function lbConfirmCrop() {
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

  export async function lbSaveAs() {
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

  export async function lbReveal() {
    const a = lbCurAsset();
    if (!a) return;
    const ok = await PV.assetReveal(a.id);
    toast(ok ? `已在资源管理器里定位：${a.name || '图片'}` : '库里这张图的文件不在了');
  }

  /** OCR（文字识别）：识别当前预览图（如有旋转 / 裁切则识别编辑后的图）里的文字，主进程识别完直接写剪贴板 */
  export async function lbOcr() {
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

  export function lbResetEdits() {
    if (!lbEdit) { toast('当前就是原图'); return; }
    lbEdit = null;
    lbResetViewOnly();
    lightboxRender();
    toast('已还原为原图');
  }

  export function lbToolAct(act) {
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

  export function lightboxRender() {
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

  export function openLightbox() {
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
  export function lightboxStep(step) {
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

  export function closeLightbox() {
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
  export const lightboxEl = $('#imgLightbox');

/* v0.7.2 模块化：以下顶层副作用（事件注册 / 订阅 / DOM 初始化）集中在 initMedia()。
   模块之间存在循环引用，入口会在全部模块求值完成后按原顺序调用各 init*，避免访问尚未初始化的 const（TDZ）。 */
export function initMedia() {
  $('#queueNext').addEventListener('click', () => queueNext());
  $('#queueEnd').addEventListener('click', () => endQueue());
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
}
