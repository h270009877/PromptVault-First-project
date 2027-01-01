// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 本地存储 · rounds.js
 * 轮次与回收站：素材包轮次/槽位/变量/收藏、补充文件查询、回收站与分享快照。
 * v0.7.2 起由 src/store.js 按职责拆出的原生 ES Module（无需打包器）；由 CJS 门面通过 require(esm) 加载。
 * 跨模块只读引用走 ESM live binding；可变运行态集中在 state.js，通过其 __set_* 函数受控回写。
 */
import { damagedPacks, db, paths, pendingExtras } from './state.js';
import { DAY, MAX_OUTPUTS, MAX_REFS, crypto, diff, fs, isSafeKey, now, path, safeModel, tpl, uid } from './base.js';
import { markLineDirty, markTrashDirty, persist } from './persistence.js';
import { assetIdSet, deriveAr, fileUrl, getAssetRaw, getLine, getRound, lineRounds, publicDB, registerLineVars, touchLine } from './library.js';
import { applyPools, cleanExtraFiles, cleanExtraText, cleanSourceUrl, inheritSlots, roundOutputs, roundRefs, sameExtraFiles, toSeed } from './catalog.js';

/** 按文件 id 在轮次（含回收站）、草稿、或刚导入未保存的补充文件里找记录与磁盘路径 */
export function findExtraFile(id) {
  const fid = String(id || '');
  if (!/^f_[a-z0-9]+$/.test(fid)) return null;
  const scan = (rs) => {
    for (const r of rs || []) {
      const f = (r && Array.isArray(r.extraFiles) ? r.extraFiles : []).find((x) => x && x.id === fid);
      if (f) return f;
    }
    return null;
  };
  let f = scan(db.rounds);
  if (!f) {
    for (const ib of db.inbox || []) {
      const x = (ib && Array.isArray(ib.extraFiles) ? ib.extraFiles : []).find((y) => y && y.id === fid);
      if (x) { f = x; break; }
    }
  }
  if (!f) {
    for (const t of db.trash || []) { f = scan(t && t.rounds); if (f) break; }
  }
  if (!f) {
    const pe = pendingExtras.get(fid);
    if (pe) return { id: pe.id, name: pe.name || ('文件' + pe.ext), ext: pe.ext, size: Number(pe.size) || 0, file: path.join(paths.files, pe.id + pe.ext) };
  }
  if (!f) return null;
  const extRaw = String(f.ext || '').toLowerCase();
  const ext = /^\.[a-z0-9]{1,10}$/.test(extRaw) ? extRaw : '.dat';
  return { id: f.id, name: f.name || ('文件' + ext), ext, size: Number(f.size) || 0, file: path.join(paths.files, f.id + ext) };
}

/** 清理 files/ 里已不再被任何轮次（含回收站）引用的补充文件副本 */
export function cleanupOrphanFiles() {
  try {
    if (!paths || !paths.files || !fs.existsSync(paths.files)) return 0;
    const keep = new Set();
    const addKeep = (f) => {
      if (!f || !f.id) return;
      const extRaw = String(f.ext || '').toLowerCase();
      const ext = /^\.[a-z0-9]{1,10}$/.test(extRaw) ? extRaw : '.dat';
      keep.add(f.id + ext);
    };
    const scan = (rs) => (rs || []).forEach((r) => {
      (r && Array.isArray(r.extraFiles) ? r.extraFiles : []).forEach(addKeep);
    });
    scan(db.rounds);
    // 待处理的 Inbox 暂存（快速捕获 / 编辑暂存）也引用着补充文件，不能当孤儿删掉
    (db.inbox || []).forEach((it) => {
      if (!it || it.done || it.removed) return;
      (Array.isArray(it.extraFiles) ? it.extraFiles : []).forEach(addKeep);
    });
    (db.trash || []).forEach((t) => scan(t && t.rounds));
    let removed = 0;
    fs.readdirSync(paths.files).forEach((name) => {
      if (keep.has(name)) return;
      try { fs.unlinkSync(path.join(paths.files, name)); removed++; } catch (_) {}
    });
    return removed;
  } catch (_) { return 0; }
}

export function addRound(lineId, payload) {
  payload = payload || {};
  const line = getLine(lineId);
  if (!line) return { db: publicDB(), roundId: null };
  const rounds = lineRounds(lineId);
  const last = rounds[rounds.length - 1] || null;
  // v0.2.24 修复：payload.parentId 失效（已被删 / 属于别的线 / 是脏数据）时回退到最新一轮，
  // 原来会直接返回 roundId:null，表现为「点了保存却没生成轮次」
  let parent = (payload.parentId && getRound(payload.parentId)) || last;
  if (parent && parent.line_id !== lineId) parent = last; // 防止跨主线挂错父轮次
  if (!parent) return { db: publicDB(), roundId: null };
  const n = (last ? last.n : 0) + 1;
  // seed 显式传空字符串表示“清空 seed”；不传 / 传 null 才沿用上一轮
  const seed = payload.seed === '' ? null : toSeed(payload.seed, parent.seed);
  const paramsText = payload.paramsText != null ? String(payload.paramsText) : parent.paramsText;
  const round = {
    id: uid('r'), line_id: lineId, n, parent_id: parent.id, kind: 'edit', status: 'draft', verdict: null,
    model: safeModel(payload.model, safeModel(parent.model, 'jimeng')),
    paramsText,
    seed, ar: deriveAr(paramsText),
    note: (payload.note || '').trim() || `第 ${n} 轮修改`,
    pos: String(payload.pos != null ? payload.pos : parent.pos),
    neg: String(payload.neg != null ? payload.neg : parent.neg),
    extraText: payload.extraText != null ? cleanExtraText(payload.extraText) : cleanExtraText(parent.extraText || ''),
    extraFiles: payload.extraFiles != null ? cleanExtraFiles(payload.extraFiles) : cleanExtraFiles(parent.extraFiles || []),
    sourceUrl: payload.sourceUrl != null ? cleanSourceUrl(payload.sourceUrl) : cleanSourceUrl(parent.sourceUrl || ''),
    slots: inheritSlots(parent),
    created_at: now(), diff: null,
  };
  // 编辑弹窗保存新轮次：直接带上弹窗里改好的两个图片池；未传则沿用上一轮槽位
  if (payload.pools && typeof payload.pools === 'object') {
    const assetSet = assetIdSet();
    applyPools(round, payload.pools, assetSet);
  }
  round.diff = diff.computeDiff(parent, round);
  db.rounds.push(round);
  const t = now();
  line.updated_at = t;
  registerLineVars(line, round.pos, round.neg);
  markLineDirty(lineId);
  persist();
  return { db: publicDB(), roundId: round.id };
}

export function updateRound(id, patch) {
  const r = getRound(id);
  if (!r) return publicDB();
  patch = patch || {};
  let changed = false;
  ['pos', 'neg', 'paramsText', 'note'].forEach((k) => {
    if (patch[k] != null) {
      const val = String(patch[k]);
      if (r[k] !== val) { r[k] = val; changed = true; }
    }
  });
  if (patch.model != null) {
    const nm = safeModel(patch.model, r.model);
    if (r.model !== nm) { r.model = nm; changed = true; }
  }
  // seed：'' 表示清空为 null；其它非法输入回落原值
  if (patch.seed !== undefined) {
    const ns = patch.seed === '' ? null : toSeed(patch.seed, r.seed);
    if (ns !== r.seed) { r.seed = ns; changed = true; }
  }
  if (patch.extraText != null) {
    const nt = cleanExtraText(patch.extraText);
    if (cleanExtraText(r.extraText || '') !== nt) { r.extraText = nt; changed = true; }
  }
  if (patch.extraFiles != null) {
    const nf = cleanExtraFiles(patch.extraFiles);
    const of = cleanExtraFiles(r.extraFiles || []);
    if (!sameExtraFiles(of, nf)) { r.extraFiles = nf; changed = true; }
  }
  if (patch.sourceUrl != null) {
    const ns = cleanSourceUrl(patch.sourceUrl);
    if (cleanSourceUrl(r.sourceUrl || '') !== ns) { r.sourceUrl = ns; changed = true; }
  }
  // 同一轮也能在编辑弹窗里一起改两个图片池：文本 + 图片池合并成一次写盘
  if (patch.pools && typeof patch.pools === 'object') {
    const assetSet = assetIdSet();
    if (applyPools(r, patch.pools, assetSet)) changed = true;
  }
  if (!changed) return publicDB();
  const ar = deriveAr(r.paramsText);
  if (r.ar !== ar) r.ar = ar;
  const parent = r.parent_id ? getRound(r.parent_id) : null;
  r.diff = parent ? diff.computeDiff(parent, r) : null;
  // 子轮的 diff 依赖本轮的文本：同步刷新
  db.rounds.forEach((c) => {
    if (c.parent_id === r.id) {
      const p = getRound(c.parent_id);
      c.diff = p ? diff.computeDiff(p, c) : null;
    }
  });
  // 本轮改了正向 / 负向词（如点变量插入 {{编辑图}}）也要把新变量登记到主线，变量填充面板才会出现
  if (patch.pos != null || patch.neg != null) registerLineVars(getLine(r.line_id), r.pos, r.neg);
  touchLine(r.line_id);
  markLineDirty(r.line_id);
  persist();
  return publicDB();
}

export function setFinal(id) {
  const r = getRound(id);
  if (!r) return publicDB();
  const rounds = lineRounds(r.line_id);
  // 已经是唯一一轮定稿：重复点击不再累加 uses / 重复写盘
  if (r.status === 'final' && !rounds.some((x) => x.id !== id && x.status === 'final')) return publicDB();
  rounds.forEach((x) => {
    if (x.id === id) x.status = 'final';
    else if (x.status === 'final') x.status = 'draft';
  });
  const line = getLine(r.line_id);
  if (line) { line.updated_at = now(); line.uses = (line.uses || 0) + 1; }
  markLineDirty(r.line_id);
  persist();
  return publicDB();
}

export function setVerdict(id, v) {
  const r = getRound(id);
  if (!r || (v !== 'up' && v !== 'down')) return publicDB();
  const nv = r.verdict === v ? null : v;
  if (nv === r.verdict) return publicDB();
  r.verdict = nv;
  markLineDirty(r.line_id);
  persist();
  return publicDB();
}

/** 回滚：把目标轮的内容与素材复制成一个新轮次（保留全部历史，不覆盖） */
export function rollbackRound(id) {
  const target = getRound(id);
  if (!target) return { db: publicDB(), roundId: null };
  const rounds = lineRounds(target.line_id);
  const last = rounds[rounds.length - 1];
  if (!last || last.id === target.id) return { db: publicDB(), roundId: target.id };
  const round = {
    id: uid('r'), line_id: target.line_id, n: last.n + 1, parent_id: last.id, kind: 'rollback', status: 'draft', verdict: null,
    model: target.model, paramsText: target.paramsText, seed: target.seed, ar: target.ar,
    note: `回滚自 R${target.n}（${target.note}）`,
    pos: target.pos, neg: target.neg,
    extraText: target.extraText || '',
    extraFiles: (Array.isArray(target.extraFiles) ? target.extraFiles : []).map((f) => ({ ...f })),
    sourceUrl: cleanSourceUrl(target.sourceUrl || ''),
    slots: inheritSlots(target),
    created_at: now(), diff: null,
  };
  round.diff = diff.computeDiff(last, round);
  db.rounds.push(round);
  touchLine(target.line_id);
  markLineDirty(target.line_id);
  persist();
  return { db: publicDB(), roundId: round.id };
}

export function setSlot(roundId, slot, assetId) {
  const r = getRound(roundId);
  if (!r || !['ref', 'product', 'output'].includes(slot)) return publicDB();
  const s = r.slots;
  const id = assetId || null;
  if (id && !assetIdSet().has(id)) return publicDB(); // 不写入库里不存在的素材 id
  s.refs = roundRefs(r);
  s.outputs = roundOutputs(r);
  s.ref = s.refs[0] || null;
  s.output = s.outputs[0] || null;
  let changed = false;
  if (slot === 'ref') {
    const next = id ? [id] : [];
    if (s.refs.length !== next.length || s.refs[0] !== next[0]) { s.refs = next; s.ref = id; changed = true; }
  } else if (slot === 'output') {
    const next = id ? [id] : [];
    if (s.outputs.length !== next.length || s.outputs[0] !== next[0]) { s.outputs = next; s.output = id; changed = true; }
  } else {
    if (s.product !== id) { s.product = id; changed = true; }
  }
  if (!changed) return publicDB();
  touchLine(r.line_id);
  markLineDirty(r.line_id);
  persist();
  return publicDB();
}

/** 追加参考图（最多 MAX_REFS 张 + 1 张编辑图，v0.4.1 起为 63 张），自动去重；无新增时不写盘 */
export function addRefs(roundId, assetIds) {
  const r = getRound(roundId);
  if (!r) return publicDB();
  const s = r.slots;
  if (!Array.isArray(s.refs)) s.refs = roundRefs(r);
  const ids = Array.isArray(assetIds) ? assetIds : [assetIds];
  const assetSet = assetIdSet();
  let added = false;
  ids.forEach((id) => {
    if (!id || s.refs.includes(id) || !assetSet.has(id) || s.refs.length >= MAX_REFS) return;
    s.refs.push(id);
    added = true;
  });
  if (!added) { s.ref = s.refs[0] || null; return publicDB(); }
  s.ref = s.refs[0] || null;
  touchLine(r.line_id);
  markLineDirty(r.line_id);
  persist();
  return publicDB();
}

/** 追加成品图（最多 MAX_OUTPUTS 张，v0.4.1 起为 64 张，第 1 张为主成品图 output），自动去重；无新增时不写盘 */
export function addOutputs(roundId, assetIds) {
  const r = getRound(roundId);
  if (!r) return publicDB();
  const s = r.slots;
  if (!Array.isArray(s.outputs)) s.outputs = roundOutputs(r);
  const ids = Array.isArray(assetIds) ? assetIds : [assetIds];
  const assetSet = assetIdSet();
  let added = false;
  ids.forEach((id) => {
    if (!id || s.outputs.includes(id) || !assetSet.has(id) || s.outputs.length >= MAX_OUTPUTS) return;
    s.outputs.push(id);
    added = true;
  });
  if (!added) { s.output = s.outputs[0] || null; return publicDB(); }
  s.output = s.outputs[0] || null;
  touchLine(r.line_id);
  markLineDirty(r.line_id);
  persist();
  return publicDB();
}

/** 整体替换一轮的图片池：成品图池 outputIds[]、附图片池 poolIds[]=[编辑图, ...参考图]；内容没变不写盘 */
export function setRoundPools(roundId, p) {
  const r = getRound(roundId);
  if (!r || !p || typeof p !== 'object') return publicDB();
  const assetSet = assetIdSet();
  if (!applyPools(r, p, assetSet)) return publicDB();
  touchLine(r.line_id);
  markLineDirty(r.line_id);
  persist();
  return publicDB();
}

export function setVars(lineId, vars) {
  const line = getLine(lineId);
  if (!line || !vars || typeof vars !== 'object' || Array.isArray(vars)) return publicDB();
  const next = {};
  Object.keys(line.vars || {}).forEach((k) => { if (isSafeKey(k)) next[k] = String(line.vars[k] == null ? '' : line.vars[k]); });
  let changed = false;
  Object.keys(vars).forEach((k) => {
    if (!isSafeKey(k)) return;
    const v = vars[k] == null ? '' : String(vars[k]);
    if (next[k] !== v) { next[k] = v; changed = true; }
  });
  if (!changed) return publicDB(); // 内容没变不重复写盘
  line.vars = next;
  line.updated_at = now();
  markLineDirty(lineId);
  persist();
  return publicDB();
}

export function setStar(lineId, starred) {
  const line = getLine(lineId);
  if (!line) return publicDB();
  const nv = !!starred;
  if (line.starred === nv) return publicDB();
  line.starred = nv;
  markLineDirty(lineId);
  persist();
  return publicDB();
}

/* ---------------- 回收站（防误删：整条移入回收站 → 可恢复 / 彻底删除） ---------------- */
export const TRASH_TTL = 30 * DAY;

/** 收集全部仍在使用的素材 id（主线轮次、Inbox、回收站待恢复条目都算） */
export function usedAssetIds() {
  const used = new Set();
  const add = (id) => { if (id) used.add(id); };
  const scanRound = (r) => {
    if (!r || !r.slots) return;
    (r.slots.refs || []).forEach(add);
    if (r.slots.ref) add(r.slots.ref);
    (r.slots.outputs || []).forEach(add);
    if (r.slots.output) add(r.slots.output);
    if (r.slots.product) add(r.slots.product);
  };
  db.rounds.forEach(scanRound);
  db.inbox.forEach((it) => {
    if (!it || it.done) return; // 已处理（转过素材包 / 丢弃）的暂存不再占用素材
    (it.assetIds || []).forEach(add);
    if (it.assetId) add(it.assetId);
    (it.outputIds || []).forEach(add);
  });
  db.trash.forEach((t) => { if (t && Array.isArray(t.rounds)) t.rounds.forEach(scanRound); });
  // 只读分享快照里还展示着的图片也算“在用”，彻底删除/清理孤儿素材时不能把快照图删裂。
  // v0.3.2 修复：原正则只认 /assets/a_xxx.，而实际路径是 /assets/images/<桶>/a_xxx.ext
  // 或 /assets/thumbs/<桶>/a_xxx.jpg，旧分享记录（没有 assetIds 字段）因此漏算被当孤儿清理。
  // 现在允许 assets/ 下任意层子目录，再取 a_ 开头的素材 id。
  const addUrlAsset = (u) => {
    const m = String(u || '').match(/\/assets\/(?:[^/]+\/)*(a_[A-Za-z0-9_-]+)\.[A-Za-z0-9]+(?:[?#]|$)/);
    if (m) add(m[1]);
  };
  db.shares.forEach((sh) => {
    if (!sh || typeof sh !== 'object') return;
    (Array.isArray(sh.assetIds) ? sh.assetIds : []).forEach(add);
    const im = (sh.snapshot && sh.snapshot.images) || {};
    addUrlAsset(im.output); addUrlAsset(im.product); addUrlAsset(im.ref);
    (Array.isArray(im.outputs) ? im.outputs : []).forEach(addUrlAsset);
    (Array.isArray(im.refs) ? im.refs : []).forEach(addUrlAsset);
  });
  return used;
}

/** 只清理「库里」无人再引用的素材副本（assets/ 与 thumbs/）；用户导入前的原处文件从不触碰 */
export function cleanupOrphanAssets() {
  const used = usedAssetIds();
  const keep = [];
  const orphan = [];
  db.assets.forEach((a) => { if (used.has(a.id)) keep.push(a); else orphan.push(a); });
  if (!orphan.length) return 0;
  db.assets = keep;
  orphan.forEach((a) => {
    try { if (a.file && fs.existsSync(a.file)) fs.unlinkSync(a.file); } catch (_) {}
    try { if (a.thumb && a.thumb !== a.file && fs.existsSync(a.thumb)) fs.unlinkSync(a.thumb); } catch (_) {}
  });
  return orphan.length;
}

export function trashLineCore(lineId) {
  const line = getLine(lineId);
  if (!line) return null;
  // v0.5.0：包文件缺失/损坏的主线只有索引摘要，绝不能拿这份空壳写进回收站（那样会覆盖/清掉原包目录）
  if (damagedPacks.has(lineId)) return null;
  const rounds = lineRounds(lineId);
  const rset = new Set(rounds.map((r) => r.id));
  const keepShare = (s) => s && s.lineId !== lineId && !rset.has(s.roundId);
  const shares = db.shares.filter((s) => !keepShare(s));
  db.lines = db.lines.filter((l) => l.id !== lineId);
  db.rounds = db.rounds.filter((r) => r.line_id !== lineId);
  db.shares = db.shares.filter(keepShare);
  const t = { id: uid('t'), deleted_at: now(), line, rounds, shares };
  db.trash.unshift(t); // v0.3.0：回收站包在 library/trash/<包ID>/pack.json 里写 deleted_at 已删标记
  markTrashDirty(t.id);
  return { line, rounds };
}

/** 删除整条素材包：主线 + 全部轮次 + 关联分享快照移入回收站（可恢复；库内图片暂留到彻底删除） */
export function trashLine(lineId) {
  if (!trashLineCore(lineId)) return publicDB();
  persist();
  return publicDB();
}

/** v0.3.1 多选批量删除：多条素材包一次落盘移入回收站（每条仍各自生成回收站记录与已删标记） */
export function trashLines(lineIds) {
  const ids = Array.from(new Set((Array.isArray(lineIds) ? lineIds : []).filter(Boolean)));
  let n = 0;
  ids.forEach((id) => { if (trashLineCore(id)) n++; });
  if (n) persist();
  return publicDB();
}

export function trashRestore(trashId) {
  const idx = db.trash.findIndex((t) => t && t.id === trashId);
  if (idx < 0) return { db: publicDB(), lineId: null };
  const item = db.trash[idx];
  const line = { ...item.line };
  let lineId = line.id;
  if (getLine(lineId)) lineId = uid('l'); // 极端情况：同 id 已存在，换新 id 避免互相覆盖
  line.id = lineId;
  const rounds = (item.rounds || []).map((r) => ({
    ...r, line_id: lineId,
    extraText: typeof r.extraText === 'string' ? r.extraText : '',
    extraFiles: Array.isArray(r.extraFiles) ? r.extraFiles : [],
    sourceUrl: cleanSourceUrl(r.sourceUrl || ''),
  }));
  const shares = (item.shares || []).map((s) => ({ ...s, lineId }));
  db.lines.unshift(line);
  rounds.forEach((r) => db.rounds.push(r));
  shares.forEach((s) => db.shares.push(s));
  db.trash.splice(idx, 1);
  markLineDirty(lineId); // 恢复出来的包按新包重写回 library/packs
  persist();
  return { db: publicDB(), lineId };
}

export function trashPurge(trashId) {
  const idx = db.trash.findIndex((t) => t && t.id === trashId);
  if (idx < 0) return { db: publicDB(), removedAssets: 0 };
  db.trash.splice(idx, 1);
  const removedAssets = cleanupOrphanAssets();
  cleanupOrphanFiles();
  persist();
  return { db: publicDB(), removedAssets };
}

export function trashEmpty() {
  if (!db.trash.length) return { db: publicDB(), removedAssets: 0 };
  db.trash = [];
  const removedAssets = cleanupOrphanAssets();
  cleanupOrphanFiles();
  persist();
  return { db: publicDB(), removedAssets };
}

/** 回收站保留 30 天，超期自动彻底清理（启动时执行，不打断启动） */
export function trashExpire() {
  const cutoff = now() - TRASH_TTL;
  const before = db.trash.length;
  db.trash = db.trash.filter((t) => t && Number(t.deleted_at || 0) > cutoff);
  if (db.trash.length === before) return false;
  cleanupOrphanAssets();
  cleanupOrphanFiles();
  return true;
}

/* ---------------- 分享快照（冻结，不随源变化） ---------------- */
export function assetUrlById(id) {
  const a = getAssetRaw(id);
  if (!a) return '';
  return fileUrl(a.thumb || a.file);
}

/** 冻结一份轮次快照（分享窗口与导出只读 HTML 共用；images 由调用方决定是本地 URL 还是内嵌 data URL） */
export function buildShareSnapshot(r, line, images) {
  return {
    title: line.title, folder: line.folder, tags: (line.tags || []).slice(), vars: { ...(line.vars || {}) },
    model: r.model, toolName: (tpl.TOOLS[r.model] || {}).name || r.model,
    n: r.n, note: r.note, pos: r.pos, neg: r.neg, paramsText: r.paramsText, seed: r.seed, ar: r.ar,
    status: r.status, verdict: r.verdict || null,
    images,
    diff: r.diff ? { summary: r.diff.summary, items: r.diff.items } : null,
    createdAt: now(),
  };
}

export function shareCreate(roundId) {
  const r = getRound(roundId);
  if (!r) return null;
  const line = getLine(r.line_id);
  if (!line) return null;
  // v0.2.24：token 查重循环写成「抽到不重复为止」（最多 8 次），不再出现循环结束后仍撞车的情况
  let token = '';
  for (let i = 0; i < 8; i++) {
    token = crypto.randomBytes(5).toString('hex');
    if (!db.shares.some((x) => x && x.token === token)) break;
  }
  const assetIds = Array.from(new Set([
    ...roundOutputs(r), ...(r.slots && r.slots.product ? [r.slots.product] : []), ...roundRefs(r),
  ]));
  const refs = roundRefs(r).map((id) => assetUrlById(id)).filter(Boolean);
  const outputs = roundOutputs(r).map((id) => assetUrlById(id)).filter(Boolean);
  const snapshot = buildShareSnapshot(r, line, {
    output: outputs[0] || '', outputs, product: assetUrlById(r.slots.product), ref: refs[0] || '', refs,
  });
  db.shares.unshift({ token, roundId, lineId: line.id, assetIds, createdAt: now(), snapshot });
  persist();
  return { token, snapshot };
}

export function shareGet(token) {
  if (typeof token !== 'string' || !token) return null; // v0.3.7：非字符串 token 直接判空，避免对脏数据做全表匹配
  const s = db.shares.find((x) => x && x.token === token);
  return s ? s.snapshot : null;
}
