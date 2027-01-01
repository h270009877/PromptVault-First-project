// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 本地存储 · catalog.js
 * 分类与补充文件：标签规则、文件夹/标签/标题管理、补充文件导入。
 * v0.7.2 起由 src/store.js 按职责拆出的原生 ES Module（无需打包器）；由 CJS 门面通过 require(esm) 加载。
 * 跨模块只读引用走 ESM live binding；可变运行态集中在 state.js，通过其 __set_* 函数受控回写。
 */
import { __set_folderReg, db, folderReg, paths, pendingExtras } from './state.js';
import { MAX_EXTRA_FILE, MAX_EXTRA_FILES, MAX_FOLDER_LEN, MAX_INBOX_POOL, MAX_OUTPUTS, MAX_REFS, MAX_TAG_LEN, MAX_TITLE_LEN, TAG_RULES, UNCLASSIFIED, fs, now, path, safeModel, uid } from './base.js';
import { folderIdFor, markLineDirty, persist } from './persistence.js';
import { assetIdSet, cleanIds, defaultParams, extractVars, getLine, publicDB } from './library.js';

/* ---------------- v0.2.22 标签规则 + 文件夹 / 标签 / 标题管理 ---------------- */
export function normLabel(v) {
  return String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
}
export function normalizeFolder(v) { return normLabel(v); }
export function cleanTagName(v) {
  return normLabel(String(v == null ? '' : v).replace(/^[#＃]+/, ''));
}
export const hasWordChar = (s) => /[A-Za-z0-9\u3400-\u9fff\uf900-\ufaff]/.test(s);
export function folderNameError(n) {
  if (!n) return '名称不能为空';
  if (Array.from(n).length > MAX_FOLDER_LEN) return `名称最多 ${MAX_FOLDER_LEN} 个字`;
  if (!hasWordChar(n)) return '名称里至少要有一个文字或数字';
  if (n === UNCLASSIFIED) return '「未分类」是系统保留名，不能使用';
  return '';
}
export function tagNameError(n) {
  if (!n) return '标签不能为空';
  if (Array.from(n).length > MAX_TAG_LEN) return `标签最多 ${MAX_TAG_LEN} 个字`;
  if (!hasWordChar(n)) return '标签里至少要有一个文字或数字';
  return '';
}
/* v0.3.10 标签清洗去重：非法名（空 / 超 8 字 / 无文字数字）直接丢弃，重复只留一个 */
export function cleanTags(list) {
  const out = [];
  const seen = new Set();
  (Array.isArray(list) ? list : []).forEach((t) => {
    const n = cleanTagName(t);
    if (!n || seen.has(n) || tagNameError(n)) return;
    seen.add(n);
    out.push(n);
  });
  return out;
}
/* v0.3.6 标签索引池（左侧「标签」区）：保存时把标签并进池——已有同名的不重复添加，没有的追加；返回池里采用的写法 */
export function poolAddTag(name) {
  const n = cleanTagName(name);
  if (!n) return '';
  if (!Array.isArray(db.tagIndex)) db.tagIndex = [];
  if (!db.tagIndex.includes(n)) db.tagIndex.push(n);
  return n;
}
export function poolAddTags(list) {
  let changed = false;
  if (!Array.isArray(db.tagIndex)) db.tagIndex = [];
  const items = Array.isArray(list) ? list : [];
  if (!items.length) return false;
  // v0.3.7 性能：用 Set 做存在性判断，批量保存标签时从 O(n²) 降到 O(n)
  const have = new Set(db.tagIndex);
  items.forEach((t) => {
    const n = cleanTagName(t);
    if (!n) return;
    if (!have.has(n)) { have.add(n); db.tagIndex.push(n); changed = true; }
  });
  return changed;
}
export function poolDropTag(name) {
  const n = cleanTagName(name);
  if (!n || !Array.isArray(db.tagIndex)) return false;
  const next = db.tagIndex.filter((t) => t !== n);
  if (next.length === db.tagIndex.length) return false;
  db.tagIndex = next;
  return true;
}
/** 自动打标签（v0.3.6）：16 类词库匹配「标题 + 正向提示词」，每类最多 1 个，按关键词在文本里出现的先后顺序取满 autoMax 个 */
export function autoTagsFor(title, pos) {
  const text = `${title || ''} ${pos || ''}`.toLowerCase();
  if (!text.trim()) return [];
  const hits = [];
  TAG_RULES.categories.forEach((cat, ci) => {
    (cat.words || []).forEach((w) => {
      let at = -1, len = 0;
      (w.kw || []).forEach((k) => {
        const kw = String(k || '').toLowerCase();
        if (!kw) return;
        const i = text.indexOf(kw);
        if (i >= 0 && (at < 0 || i < at || (i === at && kw.length > len))) { at = i; len = kw.length; }
      });
      if (at >= 0) hits.push({ tag: w.tag, key: cat.key || cat.name, ci, at, len });
    });
  });
  hits.sort((a, b) => (a.at - b.at) || (b.len - a.len) || (a.ci - b.ci));
  const out = [];
  const outSet = new Set();
  const usedCat = new Set();
  for (const h of hits) {
    if (usedCat.has(h.key)) continue;
    usedCat.add(h.key);
    if (!outSet.has(h.tag)) { outSet.add(h.tag); out.push(h.tag); }
    if (out.length >= TAG_RULES.autoMax) break;
  }
  return out;
}
/** 库里登记过的文件夹（不含「未分类」）：登记表在前，老数据里只在素材包上出现的补在后面 */
export function folderNamesOf(lines, registered) {
  const out = [];
  (Array.isArray(registered) ? registered : []).forEach((f) => {
    const n = normalizeFolder(f);
    if (n && n !== UNCLASSIFIED && !out.includes(n)) out.push(n);
  });
  (Array.isArray(lines) ? lines : []).forEach((l) => {
    const n = normalizeFolder(l && l.folder);
    if (n && n !== UNCLASSIFIED && !out.includes(n)) out.push(n);
  });
  return out;
}
export function folderExists(name) {
  return folderNamesOf(db.lines, db.folders).includes(name);
}

export function tagRules() {
  return JSON.parse(JSON.stringify(TAG_RULES));
}

/** 新建文件夹（只是先在登记表里占个位，素材包下拉立刻能选到） */
export function createFolder(name) {
  const n = normalizeFolder(name);
  const err = folderNameError(n);
  if (err) return { ok: false, error: err, db: publicDB() };
  if (folderExists(n)) return { ok: false, error: `已存在同名文件夹「${n}」`, db: publicDB() };
  db.folders = (db.folders || []).concat([n]);
  persist();
  return { ok: true, folder: n, db: publicDB() };
}

/** 重命名文件夹：底下所有素材包 / 待处理暂存跟着改；改成已有名字即合并（两边的包归到一起） */
export function renameFolder(oldName, newName) {
  const from = normalizeFolder(oldName), to = normalizeFolder(newName);
  if (from === UNCLASSIFIED) return { ok: false, error: '「未分类」不能重命名', db: publicDB() };
  if (!folderExists(from)) return { ok: false, error: '文件夹不存在（可能已被改名或删除）', db: publicDB() };
  const err = folderNameError(to);
  if (err) return { ok: false, error: err, db: publicDB() };
  if (to === from) return { ok: true, unchanged: true, merged: false, moved: 0, folder: to, db: publicDB() };
  const merged = folderExists(to);
  const regFrom = folderReg.find((f) => f.name === from);
  let moved = 0;
  db.lines.forEach((l) => {
    if ((normalizeFolder(l.folder) || UNCLASSIFIED) === from) {
      l.folder = to;
      // v0.3.0：文件夹只改登记表里显示名（改名不换 ID）→ 包不用重写；只有合并到另一个已有文件夹才需要改包里的 folderId
      if (merged) markLineDirty(l.id);
      moved++;
    }
  });
  db.inbox.forEach((it) => {
    if (it && !it.done && (normalizeFolder(it.folder) || UNCLASSIFIED) === from) it.folder = to;
  });
  if (merged) __set_folderReg(folderReg.filter((f) => f.name !== from)); // 合并：原文件夹 ID 注销，包归到目标 ID
  else if (regFrom) regFrom.name = to;                             // 纯改名：保留原 ID（packs 里的 folderId 不变）
  db.folders = (db.folders || []).filter((f) => f !== from);
  if (!db.folders.includes(to)) db.folders.push(to);
  persist();
  return { ok: true, unchanged: false, merged, moved, folder: to, db: publicDB() };
}

/** 删除文件夹：里面的素材包 / 待处理暂存移到「未分类」，绝不删除素材包本身 */
export function deleteFolder(name) {
  const from = normalizeFolder(name);
  if (from === UNCLASSIFIED) return { ok: false, error: '「未分类」不能删除', db: publicDB() };
  if (!folderExists(from)) return { ok: false, error: '文件夹不存在（可能已被改名或删除）', db: publicDB() };
  __set_folderReg(folderReg.filter((f) => f.name !== from));
  let moved = 0;
  const lineIds = [], inboxIds = [];
  db.lines.forEach((l) => {
    if ((normalizeFolder(l.folder) || UNCLASSIFIED) === from) {
      l.folder = UNCLASSIFIED; markLineDirty(l.id); moved++; lineIds.push(l.id);
    }
  });
  db.inbox.forEach((it) => {
    if (it && !it.done && (normalizeFolder(it.folder) || UNCLASSIFIED) === from) { it.folder = UNCLASSIFIED; inboxIds.push(it.id); }
  });
  db.folders = (db.folders || []).filter((f) => f !== from);
  persist();
  return { ok: true, moved, to: UNCLASSIFIED, lineIds, inboxIds, db: publicDB() };
}

/** 撤销删除文件夹（v0.2.23）：文件夹名重新登记，当时被移到「未分类」的素材包 / 暂存归位；之后已被挪走的尊重现状不再拉回 */
export function restoreFolder(name, lineIds, inboxIds) {
  const n = normalizeFolder(name);
  const err = folderNameError(n);
  if (err) return { ok: false, error: err, db: publicDB() };
  const ids = new Set(Array.isArray(lineIds) ? lineIds : []);
  const iids = new Set(Array.isArray(inboxIds) ? inboxIds : []);
  if (!folderReg.some((f) => f.name === n)) { const fid = folderIdFor(n); if (fid && !folderReg.some((f) => f.name === n)) folderReg.push({ id: fid, name: n }); }
  let moved = 0;
  db.lines.forEach((l) => {
    if (ids.has(l.id) && (normalizeFolder(l.folder) || UNCLASSIFIED) === UNCLASSIFIED) { l.folder = n; markLineDirty(l.id); moved++; }
  });
  db.inbox.forEach((it) => {
    if (it && !it.done && iids.has(it.id) && (normalizeFolder(it.folder) || UNCLASSIFIED) === UNCLASSIFIED) it.folder = n;
  });
  if (!(db.folders || []).includes(n)) db.folders = (db.folders || []).concat([n]);
  persist();
  return { ok: true, moved, folder: n, db: publicDB() };
}

/** 重命名标签：所有素材包上的同名标签一起改；改成已有标签即合并（同一条里重复的自动去重） */
export function renameTag(oldName, newName) {
  const from = cleanTagName(oldName), to = cleanTagName(newName);
  if (!from) return { ok: false, error: '标签不存在', db: publicDB() };
  const err = tagNameError(to);
  if (err) return { ok: false, error: err, db: publicDB() };
  const hit = db.lines.filter((l) => (l.tags || []).includes(from));
  const inPool = Array.isArray(db.tagIndex) && db.tagIndex.includes(from);
  if (!hit.length && !inPool) return { ok: false, error: '标签不存在（可能已被改名或删除）', db: publicDB() };
  if (to === from) return { ok: true, unchanged: true, merged: false, moved: 0, tag: to, db: publicDB() };
  const merged = db.lines.some((l) => (l.tags || []).includes(to)) || (Array.isArray(db.tagIndex) && db.tagIndex.includes(to));
  hit.forEach((l) => {
    const next = [];
    (l.tags || []).forEach((t) => {
      const n = t === from ? to : t;
      if (n && !next.includes(n)) next.push(n);
    });
    l.tags = next;
    l.updated_at = now();
    markLineDirty(l.id);
  });
  // 标签索引池同步改名：池里已有新名字时合并，只保留一个
  const nextPool = [];
  (Array.isArray(db.tagIndex) ? db.tagIndex : []).forEach((t) => {
    const n = t === from ? to : t;
    if (n && !nextPool.includes(n)) nextPool.push(n);
  });
  if (!nextPool.includes(to)) nextPool.push(to);
  db.tagIndex = nextPool;
  persist();
  return { ok: true, unchanged: false, merged, moved: hit.length, tag: to, db: publicDB() };
}

/** 删除标签：只从所有素材包上摘掉，不影响素材包本身 */
export function deleteTag(name) {
  const from = cleanTagName(name);
  let moved = 0;
  const lineIds = [];
  db.lines.forEach((l) => {
    if ((l.tags || []).includes(from)) {
      l.tags = (l.tags || []).filter((t) => t !== from);
      l.updated_at = now();
      markLineDirty(l.id);
      moved++;
      lineIds.push(l.id);
    }
  });
  const poolDropped = poolDropTag(from);
  if (!moved && !poolDropped) return { ok: false, error: '标签不存在（可能已被改名或删除）', db: publicDB() };
  persist();
  return { ok: true, moved, lineIds, db: publicDB() };
}

/** 撤销删除标签（v0.2.23）：把标签加回当时被摘掉的素材包；已经被手动加回的不重复（v0.3.5 起不限标签数量） */
export function restoreTag(name, lineIds) {
  const n = cleanTagName(name);
  const err = tagNameError(n);
  if (err) return { ok: false, error: err, db: publicDB() };
  const ids = new Set(Array.isArray(lineIds) ? lineIds : []);
  let moved = 0;
  db.lines.forEach((l) => {
    if (!ids.has(l.id)) return;
    const tags = Array.isArray(l.tags) ? l.tags : [];
    if (tags.includes(n)) return;
    l.tags = tags.concat([n]);
    l.updated_at = now();
    markLineDirty(l.id);
    moved++;
  });
  poolAddTag(n);
  persist();
  return { ok: true, moved, skipped: 0, tag: n, db: publicDB() };
}

/** 改单条素材包的归属信息：标题 / 文件夹 / 标签（不影响轮次、提示词、图片） */
export function updateLineMeta(lineId, p) {
  const line = getLine(lineId);
  if (!line || !p || typeof p !== 'object') return { ok: false, error: '素材包不存在', db: publicDB() };
  let title = line.title;
  if (p.title !== undefined) {
    title = normLabel(p.title);
    if (!title) return { ok: false, error: '素材包标题不能为空', db: publicDB() };
    if (Array.from(title).length > MAX_TITLE_LEN) return { ok: false, error: `标题最多 ${MAX_TITLE_LEN} 个字`, db: publicDB() };
  }
  let folder = normalizeFolder(line.folder) || UNCLASSIFIED;
  let registerFolder = '';
  if (p.folder !== undefined) {
    const f = normalizeFolder(p.folder);
    if (f && f !== UNCLASSIFIED) {
      const err = folderNameError(f);
      if (err) return { ok: false, error: err, db: publicDB() };
      registerFolder = f;
    }
    folder = f || UNCLASSIFIED;
  }
  let tags = (line.tags || []).slice();
  if (p.tags !== undefined) {
    if (!Array.isArray(p.tags)) return { ok: false, error: '标签格式不对', db: publicDB() };
    const uniq = [];
    for (const raw of p.tags) {
      const n = cleanTagName(raw);
      if (!n) continue;
      const err = tagNameError(n);
      if (err) return { ok: false, error: err, db: publicDB() };
      if (!uniq.includes(n)) uniq.push(n);
    }
    tags = uniq;
  }
  // 保存前与左侧标签索引池比对：同名的合并（不重复添加），没有的全部追加进池
  const poolChanged = p.tags !== undefined ? poolAddTags(tags) : false;
  // 校验全部通过后才落盘；v0.3.0：只有标题/标签变了才推 updated_at（文件夹是本地归类，不触发同步重发）
  const prevTitle = line.title, prevFolder = line.folder;
  const prevTagsKey = (Array.isArray(line.tags) ? line.tags : []).join('\u0001');
  line.title = title;
  line.folder = folder;
  line.tags = tags;
  const metaChanged = line.title !== prevTitle || tags.join('\u0001') !== prevTagsKey;
  const folderChanged = line.folder !== prevFolder;
  const regChanged = !!(registerFolder && !(db.folders || []).includes(registerFolder));
  if (metaChanged) line.updated_at = now();
  if (metaChanged || folderChanged) markLineDirty(line.id);
  if (regChanged) db.folders = (db.folders || []).concat([registerFolder]);
  // 什么都没变就不写盘（原来每次都重写一遍索引）
  if (metaChanged || folderChanged || regChanged || poolChanged) persist();
  return { ok: true, db: publicDB() };
}

export function promoteInbox(id) {
  const it = db.inbox.find((i) => i.id === id && !i.done);
  if (!it) return { db: publicDB(), lineId: null };
  const seed = Math.floor(1000 + Math.random() * 9000);
  const raw = String(it.raw || '').trim();
  const title = it.title || (raw.replace(/\{\{\s*|\s*\}\}/g, '').slice(0, 14) + (raw.length > 14 ? '…' : ''));
  const lineId = uid('l');
  const t = now();
  const assetSet = assetIdSet();
  const poolIds = cleanIds(it.assetIds || (it.assetId ? [it.assetId] : []), MAX_INBOX_POOL, assetSet);
  const poolRefs = poolIds.slice(1, MAX_INBOX_POOL);
  const outIds = cleanIds(it.outputIds, MAX_OUTPUTS, assetSet);
  const model = safeModel(it.model, 'jimeng');
  const autoTags = [];
  // v0.3.10：快速捕获里手动 / 关键词选好的标签随暂存一起转成主线标签；没选过才走自动打标（待整理 + 16 类词库）
  const pickedTags = cleanTags(it.tags);
  const baseTags = pickedTags.length ? pickedTags : ['待整理'].concat(autoTagsFor(title, raw));
  baseTags.forEach((t) => { const std = poolAddTag(t); if (std && !autoTags.includes(std)) autoTags.push(std); });
  db.lines.unshift({
    id: lineId, title, folder: String(it.folder || '').trim() || '未分类', tags: autoTags, vars: extractVars(raw),
    starred: false, uses: 0, adopt: 0, rating: 0, created_at: t, updated_at: t,
  });
  db.rounds.push({
    id: uid('r'), line_id: lineId, n: 1, parent_id: null, kind: 'base', status: 'draft', verdict: null,
    model, paramsText: defaultParams(model, seed), seed, ar: '3:4',
    note: outIds.length ? '来自草稿暂存捕获（已附成品图）' : '来自草稿暂存捕获，待补成品图 / 参考图',
    pos: raw,
    neg: it.neg || '水印，文字，变形，低清晰度',
    extraText: cleanExtraText(it.extraText || ''),
    extraFiles: cleanExtraFiles(it.extraFiles || []),
    sourceUrl: cleanSourceUrl(it.sourceUrl || ''),
    slots: { ref: poolRefs[0] || null, refs: poolRefs, product: poolIds[0] || null, output: outIds[0] || null, outputs: outIds },
    created_at: t, diff: null,
  });
  it.done = true;
  markLineDirty(lineId);
  persist();
  return { db: publicDB(), lineId };
}

/* ---------------- 轮次（素材包） ---------------- */
export function roundRefs(r) {
  const s = (r && r.slots) || {};
  return Array.isArray(s.refs) ? s.refs.filter(Boolean) : (s.ref ? [s.ref] : []);
}
export function roundOutputs(r) {
  const s = (r && r.slots) || {};
  return Array.isArray(s.outputs) ? s.outputs.filter(Boolean) : (s.output ? [s.output] : []);
}

export function inheritSlots(parent) {
  const s = (parent && parent.slots) || {};
  const refs = roundRefs(parent).slice(0, MAX_REFS);
  const outputs = roundOutputs(parent).slice(0, MAX_OUTPUTS);
  return { ref: refs[0] || null, refs, product: s.product || null, output: outputs[0] || null, outputs };
}

/** 把「成品图池 + 附图片池」写进一轮槽位；去重/过滤不存在/截断上限；返回是否有变化 */
export function applyPools(r, p, assetSet) {
  if (!r || !p || typeof p !== 'object') return false;
  const outIds = cleanIds(p.outputIds, MAX_OUTPUTS, assetSet);
  const poolIds = cleanIds(p.poolIds, MAX_INBOX_POOL, assetSet);
  const refs = poolIds.slice(1);
  const product = poolIds[0] || null;
  const s = r.slots || (r.slots = {});
  if (!Array.isArray(s.outputs)) s.outputs = roundOutputs(r);
  if (!Array.isArray(s.refs)) s.refs = roundRefs(r);
  const same =
    s.product === product &&
    s.output === (outIds[0] || null) &&
    s.outputs.length === outIds.length && s.outputs.every((id, i) => id === outIds[i]) &&
    s.refs.length === refs.length && s.refs.every((id, i) => id === refs[i]) &&
    s.ref === (refs[0] || null);
  if (same) return false;
  s.refs = refs;
  s.ref = refs[0] || null;
  s.product = product;
  s.outputs = outIds;
  s.output = outIds[0] || null;
  return true;
}

/** seed 统一转成有限数字，非法输入回落默认值（避免 NaN 落盘变成 null） */
export function toSeed(v, fallback) {
  if (v == null || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** 补充文字：统一换行、去掉首尾空白；补充文件：只保留 4 个以内合法记录 */
export function cleanExtraText(v) {
  return String(v == null ? '' : v).replace(/\r\n/g, '\n').trim();
}
/** 来源链接（v0.4.2）：去首尾空白；没写协议按 https:// 补全；只接受 http/https（其它如 javascript: / file: 一律丢弃）；最长 2048 */
export function cleanSourceUrl(v) {
  let s = String(v == null ? '' : v).trim();
  if (!s || s.length > 2048) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    // 形如 javascript: / mailto: / data: / file: 的协议（冒号后不是端口数字）原样交给 URL 校验 → 下面会被拒
    if (!/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s)) s = 'https://' + s;
  }
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (!u.hostname) return '';
    return u.href.slice(0, 2048);
  } catch (_) { return ''; }
}
export function cleanExtraFiles(list) {
  const out = [];
  const seen = new Set();
  (Array.isArray(list) ? list : []).forEach((f) => {
    if (!f || typeof f !== 'object') return;
    const id = String(f.id || '');
    if (!/^f_[a-z0-9]+$/.test(id) || seen.has(id)) return;
    if (out.length >= MAX_EXTRA_FILES) return;
    const extRaw = String(f.ext || '').toLowerCase();
    const ext = /^\.[a-z0-9]{1,10}$/.test(extRaw) ? extRaw : '.dat';
    const name = String(f.name || '').slice(0, 160) || ('文件' + ext);
    const sizeNum = Number(f.size);
    const size = Number.isFinite(sizeNum) && sizeNum > 0 ? Math.min(sizeNum, MAX_EXTRA_FILE) : 0;
    seen.add(id);
    out.push({ id, name, ext, size });
  });
  return out;
}
export function sameExtraFiles(a, b) {
  return a.length === b.length && a.every((f, i) => f.id === b[i].id && f.name === b[i].name && f.size === b[i].size);
}

/** 把用户选的文件 / 拖入的文件复制一份到 userData/files/（原处文件不动）；不写 data.json */
export function importExtraFiles(srcPaths, opts) {
  opts = opts || {};
  const limRaw = opts.limit == null ? MAX_EXTRA_FILES : Number(opts.limit);
  const limit = Math.max(0, Math.min(MAX_EXTRA_FILES, Number.isFinite(limRaw) ? limRaw : MAX_EXTRA_FILES));
  const names = new Set((Array.isArray(opts.existing) ? opts.existing : []).map((n) => String(n || '').toLowerCase()));
  const files = [];
  const skipped = [];
  const maxMB = Math.round(MAX_EXTRA_FILE / 1048576);
  const splitName = (n) => { const i = n.lastIndexOf('.'); return i > 0 ? [n.slice(0, i), n.slice(i)] : [n, '']; };
  (Array.isArray(srcPaths) ? srcPaths : []).forEach((fp) => {
    const base = path.basename(String(fp || '')) || '文件';
    if (files.length >= limit) {
      skipped.push({ name: base, reason: limit <= 0 ? `最多 ${MAX_EXTRA_FILES} 个` : `最多只能再加 ${limit} 个` });
      return;
    }
    let dest = '';
    try {
      const st = fs.statSync(fp);
      if (!st.isFile()) { skipped.push({ name: base, reason: '不是文件' }); return; }
      if (st.size > MAX_EXTRA_FILE) { skipped.push({ name: base, reason: `超过 ${maxMB} MB` }); return; }
      const extRaw = path.extname(fp).toLowerCase();
      const ext = /^\.[a-z0-9]{1,10}$/.test(extRaw) ? extRaw : '.dat';
      const id = uid('f');
      dest = path.join(paths.files, id + ext);
      fs.copyFileSync(fp, dest);
      let name = base;
      let k = 2;
      while (names.has(name.toLowerCase())) {
        const [stem, suffix] = splitName(base);
        name = `${stem} (${k})${suffix}`;
        k++;
      }
      names.add(name.toLowerCase());
      files.push({ id, name, ext, size: st.size });
      pendingExtras.set(id, { id, name, ext, size: st.size });
      if (pendingExtras.size > 2000) { const oldest = pendingExtras.keys().next().value; pendingExtras.delete(oldest); }
    } catch (_) {
      if (dest) { try { fs.unlinkSync(dest); } catch (__) {} } // 复制中断不留半个副本
      skipped.push({ name: base, reason: '读取失败' });
    }
  });
  return { files, skipped, max: MAX_EXTRA_FILES, maxMB };
}
