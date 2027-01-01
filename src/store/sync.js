// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 本地存储 · sync.js
 * 团队同步：共享文件夹配置、收件/发件、冲突合并、签收与团队看板。
 * v0.7.2 起由 src/store.js 按职责拆出的原生 ES Module（无需打包器）；由 CJS 门面通过 require(esm) 加载。
 * 跨模块只读引用走 ESM live binding；可变运行态集中在 state.js，通过其 __set_* 函数受控回写。
 */
import { __set_syncCfg, __set_syncLast, db, paths, syncCfg, syncLast } from './state.js';
import { MAX_ASSET_BYTES, MAX_OUTPUTS, MAX_REFS, MAX_TAG_LEN, MAX_TITLE_LEN, SYNC_MANIFEST_FORMAT, app, diff, fs, isSafeKey, now, os, path, safeModel, safeName, uid } from './base.js';
import { isSeedAsset, markLineDirty, normExt, persist, writeFileAtomic } from './persistence.js';
import { assetIdSet, deriveAr, getAssetRaw, getLine, lineRounds, storeBuffer } from './library.js';
import { cleanExtraText, cleanSourceUrl, cleanTagName, normalizeFolder, poolAddTags, roundOutputs, roundRefs } from './catalog.js';

/* ================= v0.2.25 团队同步：共享文件夹回收同事素材（不联网 · 不开端口） =================
   同事端「发送我的素材」把自己库里的素材包写成 <共享文件夹>/pv_<署名>_<时间>_<随机>/：
     bundle.json  { format:'pv-sync', version:1, sender, installId, createdAt, lines:[{line, rounds}] }
     images/      <assetId>.<ext>  轮次里引用的图片（内置示例图不打包，双方软件自带）
   我的端「现在收一次」/ 每 5 分钟自动扫共享文件夹：新包合并进本库，新增的素材包统一放进「团队同步」文件夹。
   合并规则：同一条记录（按 id）比较 updated_at，保留更新时间较新的一侧；
             新增 = 直接收进来；更新 = 对方更新才覆盖内容，但我本地的文件夹归类 / 收藏 / 统计保持不动；
             删除不传播（我删掉的不会被再次塞回；对方删掉的不会从我这里删）。
   防重复：本机 sync-config.json 记住已处理的包名与每条素材上次发送的 updated_at；同一个包扫两遍、发两遍都不会翻倍。 */
export const SYNC_FOLDER = '团队同步';
export const SYNC_FORMAT = 'pv-sync';
export const SYNC_MAX_SCAN = 30;
/* v0.6.3：共享位置不再写死，改为可配置 —— 用户在「参数设置 → 团队同步 · 共享文件夹」里填写，
   保存在本机 sync-config.json 的 dir 字段；留空＝未设置（只本机使用、不参与同步）。
   不联网、不开端口；自检 / 自动化仍可用环境变量 PV_SYNC_DIR 直接指定（优先级最高，不写配置）。 */
export function syncDirClean(v) {
  let s = String(v == null ? '' : v).trim().replace(/^["']+|["']+$/g, '').trim();
  if (s.length > 400) s = s.slice(0, 400);
  return s;
}
export function syncShareDir() {
  const env = process.env && typeof process.env.PV_SYNC_DIR === 'string' ? process.env.PV_SYNC_DIR.trim() : '';
  if (env) return env;
  if (syncCfg) return syncDirClean(syncCfg.dir);
  // 配置还没加载时只读文件里的 dir，不在这里创建 syncCfg（首次落盘交给 syncCfgReady，保证 installId 只生成一次并写盘）
  if (!paths) return '';
  try { const raw = JSON.parse(fs.readFileSync(syncCfgFile(), 'utf8')); return syncDirClean(raw && raw.dir); } catch (_) { return ''; }
}

export function syncNameClean(v) {
  return String(v == null ? '' : v).replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24);
}
export function defaultSyncName() {
  try {
    const u = syncNameClean(os.userInfo().username || '');
    if (u) return u;
  } catch (_) {}
  return '我';
}
export function syncCfgFile() { return path.join(paths.root, 'sync-config.json'); }
export function syncStamp(d) {
  const t = d instanceof Date ? d : new Date();
  const p = (x) => String(x).padStart(2, '0');
  return `${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}-${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}`;
}
/* v0.7.0 团队化：sync-config.json 新增的可选字段（旧版本程序会直接忽略这些字段，不影响收发） */
export function syncCleanBundleList(list) {
  const out = [];
  const seen = new Set();
  (Array.isArray(list) ? list : []).forEach((b) => {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return;
    const name = typeof b.name === 'string' && /^pv_/i.test(b.name) && b.name.length <= 160 && !/[\\/]/.test(b.name) ? b.name : '';
    if (!name || seen.has(name) || out.length >= 30) return;
    seen.add(name);
    out.push({ name, at: Math.max(0, Number(b.at) || 0), lines: Math.max(0, Math.floor(Number(b.lines) || 0)) });
  });
  return out;
}
export function syncCleanConflictList(list) {
  const out = [];
  const seen = new Set();
  (Array.isArray(list) ? list : []).forEach((x) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return;
    const id = typeof x.id === 'string' && /^l_[a-z0-9_]+$/i.test(x.id) ? x.id : '';
    if (!id || seen.has(id) || out.length >= 20) return;
    seen.add(id);
    out.push({
      id, title: String(x.title == null ? '' : x.title).slice(0, 100), sender: syncNameClean(x.sender) || '同事',
      at: Math.max(0, Number(x.at) || 0), theirs: Math.max(0, Number(x.theirs) || 0), mine: Math.max(0, Number(x.mine) || 0),
    });
  });
  return out;
}
export function syncCleanDyn(list) {
  const out = [];
  (Array.isArray(list) ? list : []).forEach((x) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return;
    const text = String(x.text == null ? '' : x.text).trim().slice(0, 160);
    if (!text || out.length >= 20) return;
    out.push({ at: Math.max(0, Number(x.at) || 0), kind: ['send', 'recv', 'ack', 'conflict'].includes(x.kind) ? x.kind : 'recv', text });
  });
  return out;
}
export function loadSyncCfg() {
  let raw = null;
  try { raw = JSON.parse(fs.readFileSync(syncCfgFile(), 'utf8')); } catch (_) { raw = null; }
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const cleanMap = (m) => {
    const out = {};
    if (m && typeof m === 'object' && !Array.isArray(m)) Object.keys(m).forEach((k) => { if (isSafeKey(k)) out[k] = m[k]; });
    return out;
  };
  const installId = typeof obj.installId === 'string' && /^pv_[a-z0-9]+$/i.test(obj.installId) ? obj.installId : uid('pv');
  return {
    dir: syncDirClean(obj.dir), // v0.6.3：共享位置可配置（老配置里即使有旧值也按用户填的来；留空＝未设置）
    name: syncNameClean(obj.name),
    upload: obj.upload !== false,
    installId,
    sent: cleanMap(obj.sent),
    done: cleanMap(obj.done),
    lastSyncAt: Math.max(0, Number(obj.lastSyncAt) || 0),
    lastUploadSlot: Math.max(0, Math.floor(Number(obj.lastUploadSlot) || 0)),
    lastSendAt: Math.max(0, Number(obj.lastSendAt) || 0),
    lastSendCount: Math.max(0, Math.floor(Number(obj.lastSendCount) || 0)),
    myBundles: syncCleanBundleList(obj.myBundles),
    conflicts: syncCleanConflictList(obj.conflicts),
    dyn: syncCleanDyn(obj.dyn),
  };
}
export function saveSyncCfg() {
  if (!syncCfg || !paths) return;
  try { writeFileAtomic(syncCfgFile(), JSON.stringify(syncCfg)); } catch (e) { console.error('[pv] sync config save failed', e && e.message); }
}
export function syncCfgReady() {
  if (!syncCfg) { __set_syncCfg(loadSyncCfg()); saveSyncCfg(); }
  return syncCfg;
}
/** v0.6.3：保存共享文件夹位置（留空＝清除＝不参与同步）；返回 { ok, dir, exists, changed } 或 { ok:false, error }
 *  校验只做「像不像一个完整路径」：局域网共享（两个反斜杠开头）或本机盘符（如 D://文件夹）或 / 开头；能不能打开由 exists 告诉界面（离线共享盘也允许先保存） */
export function syncSetDir(raw) {
  const c = syncCfgReady();
  const next = syncDirClean(raw);
  const winAbs = /^\\\\[^\\/\s]+\\[^\\/\s]/.test(next) || /^[A-Za-z]:[\\/]/.test(next);
  const posixAbs = /^\/(?:[^\/\s]+)/.test(next);
  if (next && !winAbs && !posixAbs) return { ok: false, error: '请填写完整路径：局域网共享写成 \\\\服务器名\\共享文件夹，本机文件夹写成 D:\\文件夹名' };
  if (/[\r\n\t]/.test(next)) return { ok: false, error: '路径里不能有换行或制表符' };
  const prev = syncDirClean(c.dir);
  const changed = prev !== next;
  c.dir = next;
  // 换了共享位置：上一个位置记着的「已发送 / 已处理」作废，新位置从头收发（否则新文件夹里收不到新东西、也不会再上传）
  // v0.7.0：上一个位置的发送回执（myBundles）与版本不一致记录（conflicts）也一起清掉，避免串到新位置
  if (changed) { c.sent = {}; c.done = {}; c.myBundles = []; c.conflicts = []; }
  saveSyncCfg();
  return { ok: true, dir: next, exists: syncDirOk(next), changed };
}
/** v0.7.0：保存「我的署名」（1–24 字；同事收到素材包时看到的就是这个名字） */
export function syncSetName(raw) {
  const c = syncCfgReady();
  const next = syncNameClean(raw);
  if (!next) return { ok: false, error: '署名不能为空：请填 1–24 个字，不要只写符号' };
  const changed = next !== c.name;
  c.name = next;
  if (changed) saveSyncCfg();
  return { ok: true, name: next, changed };
}
export function syncDirOk(dir) {
  try { return !!dir && fs.existsSync(dir) && fs.statSync(dir).isDirectory(); } catch (_) { return false; }
}
/** 回收站里的素材包 id 集合：同事包再扫到这些 id 时不自动收回来（尊重本机删除） */
export function trashLineIdSet() {
  const s = new Set();
  (db.trash || []).forEach((t) => { if (t && t.line && t.line.id) s.add(t.line.id); });
  return s;
}
/** 同事清单 / 同步包里的一条记录是否比本地新：本地没有（且不在回收站）或对方 updatedAt 更大 */
export function syncEntryIsFresh(id, updatedAt, trashIds) {
  if (typeof id !== 'string' || !id) return false;
  const local = getLine(id);
  if (!local) return !trashIds.has(id);
  return (Number(updatedAt) || 0) > (Number(local.updated_at) || 0);
}
/** 共享里还有没有没处理过的同事包（只读 peek：不写库、不标已处理；坏包 / 写一半的包不算）
 *  v0.3.0：优先读包内小清单 manifest.json，且只统计「确实比本地新」的包（全是旧内容不亮红点） */
export function syncPendingInfo() {
  const c = syncCfgReady();
  const dir = syncShareDir();
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return { online: false, hasUpdate: false, updateAt: 0, pending: 0 }; }
  const trashIds = trashLineIdSet();
  let hasUpdate = false, updateAt = 0, pending = 0;
  for (const ent of entries) {
    if (!ent.isDirectory() || !/^pv_/i.test(ent.name) || c.done[ent.name]) continue;
    const bfile = path.join(dir, ent.name, 'bundle.json');
    let st;
    try {
      st = fs.statSync(bfile);
      if (!st.isFile()) continue; // 还没写完的包（bundle.json 最后落盘，是完成标记）
    } catch (_) { continue; }
    let head = null;
    try {
      const mfile = path.join(dir, ent.name, 'manifest.json');
      if (fs.existsSync(mfile)) {
        const mh = readSharedJson(mfile, 8 * 1024 * 1024);
        if (mh && mh.format === SYNC_MANIFEST_FORMAT && Array.isArray(mh.lines)) {
          head = { installId: mh.installId, createdAt: mh.createdAt, lines: mh.lines.map((x) => ({ id: x && x.id, updatedAt: Number(x && x.updatedAt) || 0 })) };
        }
      }
    } catch (_) { head = null; }
    try {
      if (!head) {
        const b = readSharedJson(bfile);
        if (!b || b.format !== SYNC_FORMAT || !Array.isArray(b.lines)) continue;
        head = {
          installId: b.installId, createdAt: b.createdAt,
          lines: b.lines.map((e) => ({ id: e && e.line && e.line.id, updatedAt: Number(e && e.line && e.line.updated_at) || 0 })),
        };
      }
      if (head.installId && head.installId === c.installId) continue; // 自己发的包不算
      const fresh = (head.lines || []).some((x) => x && syncEntryIsFresh(x.id, x.updatedAt, trashIds));
      if (!fresh) continue; // 包内没有比本地新的内容（下次扫描会静默标已处理，不打扰）
      pending++;
      let t = Number(st.mtimeMs) || 0;
      const ct = Number(head.createdAt) || 0;
      if (ct > t && ct < Date.now() + 60000) t = ct;
      if (t > updateAt) updateAt = t;
      hasUpdate = true;
    } catch (_) { /* 坏包 / 写一半：交给 syncScan 记一次跳过，状态里不当作更新 */ }
  }
  return { online: true, hasUpdate, updateAt, pending };
}
/** 同步状态：在线与否可由主进程用带超时的异步检测传入（避免离线共享盘卡住界面） */
export function syncState(onlineOverride) {
  if (!paths) return null;
  const c = syncCfgReady();
  const dir = syncShareDir();
  const out = {
    dir, configured: !!dir, upload: c.upload !== false, name: c.name || defaultSyncName(), lastSyncAt: c.lastSyncAt || 0,
    lastSendAt: c.lastSendAt || 0, conflicts: (c.conflicts || []).length,
    online: false, hasUpdate: false, updateAt: 0, pending: 0,
  };
  if (!dir) return out; // v0.6.3：还没设置共享位置 —— 算离线，不去读目录
  const online = typeof onlineOverride === 'boolean' ? onlineOverride : syncDirOk(dir);
  if (!online) return out;
  const p = syncPendingInfo();
  out.online = p.online;
  out.hasUpdate = p.hasUpdate;
  out.updateAt = p.updateAt;
  out.pending = p.pending;
  return out;
}
/** 左上角同步开关：true = 绿（每 60 分钟自动收取 + 每天 12:00 / 19:30 自动上传），false = 红（只存本地，不自动收发） */
export function syncSetUpload(on) {
  const c = syncCfgReady();
  c.upload = !!on;
  saveSyncCfg();
  return { ok: true, upload: c.upload };
}
/** 定时上传判断：过了 12:00 或 19:30 对应的今天时间点且还没处理过 → due */
/** v0.7.2：同步开关是否打开（底栏「同步开/关」和团队面板里的开关是同一个）；关掉时后台不自动收、也不自动上传 */
export function syncAutoOn() { return syncCfgReady().upload !== false; }
export function syncUploadTick(d) {
  const c = syncCfgReady();
  const nowD = d instanceof Date ? d : new Date();
  const dayStart = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate()).getTime();
  const dayIdx = Math.floor(dayStart / 60000);
  const minOfDay = nowD.getHours() * 60 + nowD.getMinutes();
  const slots = [[720, dayIdx * 1440 + 720], [1170, dayIdx * 1440 + 1170]];
  let dueRank = 0;
  slots.forEach(([m, rank]) => { if (minOfDay >= m && (c.lastUploadSlot || 0) < rank) dueRank = Math.max(dueRank, rank); });
  if (!dueRank) return { due: false };
  if (c.upload === false) { c.lastUploadSlot = dueRank; saveSyncCfg(); return { due: false, skipped: 'off' }; }
  return { due: true, rank: dueRank };
}
export function syncUploadDone(rank) {
  const c = syncCfgReady();
  const n = Math.max(0, Math.floor(Number(rank) || 0));
  if (n > (c.lastUploadSlot || 0)) { c.lastUploadSlot = n; saveSyncCfg(); }
}

/** 把我的素材包写到共享文件夹；默认只发有改动（上次发送后 updated_at 变了）的，opts.all=true 全量重发 */
export function syncSend(opts) {
  const c = syncCfgReady();
  const all = !!(opts && opts.all);
  const dir = syncShareDir();
  if (!dir) return { ok: false, error: '还没设置共享文件夹（打开「偏好设置 → 参数设置 → 团队同步 · 共享文件夹」填写）' };
  if (!syncDirOk(dir)) return { ok: false, error: '共享文件夹打不开（共享盘没连上 / 没权限？）' };
  if (!c.name) { c.name = defaultSyncName(); saveSyncCfg(); }
  const dirty = db.lines.filter((l) => normalizeFolder(l.folder) !== SYNC_FOLDER && (all || c.sent[l.id] !== l.updated_at));
  if (!dirty.length) {
    __set_syncLast({ type: 'send', at: now(), sent: 0, images: 0, msg: '没有新改动需要发送' });
    return { ok: true, sent: 0, images: 0, msg: syncLast.msg };
  }
  const bundleName = `pv_${safeName(c.name)}_${syncStamp()}_${Math.random().toString(36).slice(2, 6)}`;
  const bdir = path.join(dir, bundleName);
  const imgDir = path.join(bdir, 'images');
  try {
    fs.mkdirSync(imgDir, { recursive: true });
    const sentImages = new Set();
    const payloadLines = [];
    dirty.forEach((l) => {
      const rounds = lineRounds(l.id).map((r) => {
        const out = JSON.parse(JSON.stringify(r));
        if (Array.isArray(out.extraFiles) && out.extraFiles.length) out.extraFiles = []; // 补充文件是本机副本，不随包走
        const ids = roundOutputs(r).concat(roundRefs(r));
        if (r.slots && r.slots.product) ids.push(r.slots.product);
        ids.forEach((id) => {
          if (!id || isSeedAsset(id) || sentImages.has(id)) return;
          const a = getAssetRaw(id);
          if (!a || typeof a.file !== 'string' || !a.file || !fs.existsSync(a.file)) return;
          const ext = normExt(path.extname(a.file));
          try { fs.copyFileSync(a.file, path.join(imgDir, `${id}${ext}`)); sentImages.add(id); } catch (_) {}
        });
        return out;
      });
      payloadLines.push({ line: JSON.parse(JSON.stringify(l)), rounds });
    });
    const bundle = {
      format: SYNC_FORMAT, version: 1, sender: c.name, installId: c.installId, createdAt: now(),
      appVersion: (function () { try { return app.getVersion(); } catch (_) { return ''; } })(),
      lines: payloadLines,
    };
    // v0.3.0：先写一份小清单 manifest.json（对方扫一眼就知道有没有比自己新的包，不必解析整包）
    try {
      const manifestDoc = {
        format: SYNC_MANIFEST_FORMAT, version: 1, sender: c.name, installId: c.installId, createdAt: now(),
        lines: payloadLines.map((e) => ({ id: e.line.id, updatedAt: Number(e.line.updated_at) || 0, rounds: (e.rounds || []).length })),
      };
      const mtmp = path.join(bdir, 'manifest.json.part');
      fs.writeFileSync(mtmp, JSON.stringify(manifestDoc), 'utf8');
      fs.renameSync(mtmp, path.join(bdir, 'manifest.json'));
    } catch (_) {}
    const tmp = path.join(bdir, 'bundle.json.part');
    fs.writeFileSync(tmp, JSON.stringify(bundle), 'utf8');
    fs.renameSync(tmp, path.join(bdir, 'bundle.json')); // 最后落下 bundle.json：别人扫到它就代表包已写完
    if (!sentImages.size) { try { fs.rmSync(imgDir, { recursive: true, force: true }); } catch (_) {} }
    const alive = new Set(db.lines.map((l) => l.id));
    Object.keys(c.sent).forEach((k) => { if (!alive.has(k)) delete c.sent[k]; });
    dirty.forEach((l) => { c.sent[l.id] = l.updated_at; });
    c.done[bundleName] = now(); // 自己的包标记处理过，不再参与待收更新统计
    const sentAt = now();
    c.lastSyncAt = sentAt;
    c.lastSendAt = sentAt;
    c.lastSendCount = dirty.length;
    // v0.7.0：记下我发出的包（最近 30 个），用于在团队面板核对同事的签收回执
    c.myBundles = [{ name: bundleName, at: sentAt, lines: dirty.length }].concat(Array.isArray(c.myBundles) ? c.myBundles : []).slice(0, 30);
    c.dyn = [{ at: sentAt, kind: 'send', text: `发出 ${dirty.length} 条素材包（图片 ${sentImages.size} 张）` }].concat(Array.isArray(c.dyn) ? c.dyn : []).slice(0, 20);
    saveSyncCfg();
    __set_syncLast({ type: 'send', at: sentAt, sent: dirty.length, images: sentImages.size });
    return { ok: true, sent: dirty.length, images: sentImages.size, dir: bdir, bundle: bundleName };
  } catch (e) {
    try { fs.rmSync(bdir, { recursive: true, force: true }); } catch (_) {}
    return { ok: false, error: '写共享文件夹失败：' + (e && e.message ? e.message : '未知错误') };
  }
}

export function syncCleanLine(inc, folder) {
  const tags = [];
  (Array.isArray(inc.tags) ? inc.tags : []).forEach((t) => {
    const g = cleanTagName(t).slice(0, MAX_TAG_LEN);
    if (g && !tags.includes(g)) tags.push(g);
  });
  const vars = {};
  const src = inc.vars && typeof inc.vars === 'object' && !Array.isArray(inc.vars) ? inc.vars : {};
  Object.keys(src).forEach((k) => { if (isSafeKey(k) && Object.keys(vars).length < 40) vars[k] = String(src[k] == null ? '' : src[k]); });
  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const created = num(inc.created_at, now());
  const updated = Math.max(created, num(inc.updated_at, created));
  return {
    id: inc.id,
    title: String(inc.title == null ? '' : inc.title).slice(0, MAX_TITLE_LEN),
    folder,
    tags, vars,
    starred: false,
    uses: Math.max(0, num(inc.uses, 0)),
    adopt: Math.max(0, num(inc.adopt, 0)),
    rating: Math.min(5, Math.max(0, num(inc.rating, 0))),
    created_at: created, updated_at: updated,
  };
}
export function syncCleanRound(r, lineId, assetSet) {
  const s = r.slots && typeof r.slots === 'object' && !Array.isArray(r.slots) ? r.slots : {};
  const pick = (list, max) => {
    const out = [];
    (Array.isArray(list) ? list : []).forEach((id) => {
      if (typeof id === 'string' && assetSet.has(id) && !out.includes(id) && out.length < max) out.push(id);
    });
    return out;
  };
  const outputs = pick(s.outputs || (s.output ? [s.output] : []), MAX_OUTPUTS);
  const refs = pick(s.refs || (s.ref ? [s.ref] : []), MAX_REFS);
  const product = typeof s.product === 'string' && assetSet.has(s.product) ? s.product : null;
  const paramsText = String(r.paramsText == null ? '' : r.paramsText);
  let seed = null;
  if (r.seed != null && r.seed !== '') { const n = Number(r.seed); if (Number.isFinite(n)) seed = n; }
  return {
    id: r.id, line_id: lineId, n: Math.max(1, Number(r.n) || 1),
    parent_id: typeof r.parent_id === 'string' && r.parent_id ? r.parent_id : null,
    kind: ['base', 'edit', 'rollback'].includes(r.kind) ? r.kind : 'edit',
    status: r.status === 'final' ? 'final' : 'draft',
    verdict: r.verdict === 'up' || r.verdict === 'down' ? r.verdict : null,
    model: safeModel(r.model, 'jimeng'),
    paramsText, seed,
    ar: typeof r.ar === 'string' && /^\d+:\d+$/.test(r.ar) ? r.ar : deriveAr(paramsText),
    note: String(r.note == null ? '' : r.note).slice(0, 200),
    pos: String(r.pos == null ? '' : r.pos),
    neg: String(r.neg == null ? '' : r.neg),
    extraText: cleanExtraText(r.extraText || ''),
    extraFiles: [],
    sourceUrl: cleanSourceUrl(r.sourceUrl || ''),
    slots: { ref: refs[0] || null, refs, product, output: outputs[0] || null, outputs },
    created_at: Number(r.created_at) || now(),
    diff: null,
  };
}
/** 合并进来的轮次重算「与上一轮的变化」摘要（对方包里的 diff 不带过来） */
export function syncRecomputeDiffs(lineId, onlyIds) {
  const rounds = lineRounds(lineId);
  rounds.forEach((r, i) => {
    if (onlyIds && !onlyIds.has(r.id)) return;
    const prev = i > 0 ? rounds[i - 1] : null;
    try { r.diff = prev ? diff.computeDiff(prev, r) : null; } catch (_) { r.diff = null; }
  });
}

/** v0.7.0：判断「同一素材包内容是否不同」时只看内容字段，忽略文件夹 / 收藏 / 使用统计 / syncFrom 等本地专属字段 */
export function syncNormRound(r) {
  const sl = (r && r.slots) || {};
  return {
    id: r.id, n: r.n, parent_id: r.parent_id || null, kind: r.kind, status: r.status, verdict: r.verdict || null,
    model: r.model, paramsText: r.paramsText || '', seed: r.seed == null ? null : r.seed, ar: r.ar || '',
    note: r.note || '', pos: r.pos || '', neg: r.neg || '',
    extraText: r.extraText || '', sourceUrl: r.sourceUrl || '',
    slots: {
      ref: sl.ref || null, refs: Array.isArray(sl.refs) ? sl.refs : [], product: sl.product || null,
      output: sl.output || null, outputs: Array.isArray(sl.outputs) ? sl.outputs : [],
    },
  };
}
export function syncContentKey(lineLike, rounds) {
  const vars = {};
  Object.keys(lineLike.vars || {}).sort().forEach((k) => { vars[k] = lineLike.vars[k]; });
  const part = {
    title: String(lineLike.title || ''),
    tags: (Array.isArray(lineLike.tags) ? lineLike.tags : []).slice().sort(),
    vars,
  };
  const rs = (rounds || []).map(syncNormRound).sort((a, b) => (a.n - b.n) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return JSON.stringify({ line: part, rounds: rs });
}

export function syncMergeEntry(entry, meta) {
  const res = { added: 0, updated: 0, skipped: 0, conflict: null };
  if (!entry || typeof entry !== 'object' || !entry.line || typeof entry.line !== 'object' || Array.isArray(entry.line)) { res.skipped = 1; return res; }
  const inc = entry.line;
  if (typeof inc.id !== 'string' || !/^l_[a-z0-9_]+$/i.test(inc.id)) { res.skipped = 1; return res; }
  // v0.7.0：来源信息（同事署名 / 安装标识 / 包名）——随包带过来，记进素材包的 syncFrom 字段
  const from = {
    name: syncNameClean(meta && meta.name) || '同事',
    installId: meta && typeof meta.installId === 'string' && /^pv_[a-z0-9]+$/i.test(meta.installId) ? meta.installId : '',
  };
  const fromTag = (action) => ({ name: from.name, installId: from.installId, at: now(), action });
  const inRounds = [];
  const seen = new Set();
  (Array.isArray(entry.rounds) ? entry.rounds : []).forEach((r) => {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !/^r_[a-z0-9_]+$/i.test(r.id)) return;
    if (r.line_id !== inc.id || seen.has(r.id)) return;
    seen.add(r.id);
    inRounds.push(r);
  });
  const inTs = Number(inc.updated_at) || 0;
  const local = getLine(inc.id);
  const assetSet = assetIdSet();
  if (!local) {
    // 我删过的（在回收站里）不自动塞回来：尊重我在本机做的删除（回收站记录是 { id:'t_…', line:{ id:'l_…' } }）
    if ((db.trash || []).some((t) => t && (t.id === inc.id || (t.line && t.line.id === inc.id)))) { res.skipped = 1; return res; }
    const line = syncCleanLine(inc, SYNC_FOLDER);
    line.syncFrom = fromTag('added');
    const rounds = inRounds.map((r) => syncCleanRound(r, line.id, assetSet));
    poolAddTags(line.tags);
    db.lines.unshift(line);
    rounds.forEach((r) => db.rounds.push(r));
    syncRecomputeDiffs(line.id, new Set(rounds.map((r) => r.id)));
    if (!Array.isArray(db.folders)) db.folders = [];
    if (!db.folders.includes(SYNC_FOLDER)) db.folders.push(SYNC_FOLDER);
    markLineDirty(line.id);
    res.added = 1;
    return res;
  }
  const myTs = Number(local.updated_at) || 0;
  const clean = syncCleanLine(inc, local.folder || SYNC_FOLDER);
  if (inTs <= myTs) {
    // v0.7.0：对方版本不比本地新 —— 仍然保留本地版本不覆盖；但若内容确实不同，记一条冲突提示（不自动合并）
    try {
      const theirRounds = inRounds.map((r) => syncCleanRound(r, local.id, assetSet));
      if (syncContentKey(clean, theirRounds) !== syncContentKey(local, lineRounds(local.id))) {
        res.conflict = {
          id: local.id, title: String(local.title || '未命名').slice(0, 100), sender: from.name, at: now(),
          theirs: inTs, mine: myTs,
        };
      }
    } catch (_) {}
    res.skipped = 1;
    return res;
  }
  // 对方更新：文字内容 / 标签 / 变量跟着更新；我本地的文件夹归类、收藏、使用统计保持不动
  local.title = clean.title;
  local.tags = clean.tags;
  poolAddTags(clean.tags);
  local.vars = clean.vars;
  local.updated_at = clean.updated_at;
  local.syncFrom = fromTag('updated');
  if (!Number(local.created_at)) local.created_at = clean.created_at;
  // 轮次按 id 合并：同 id 的用对方的覆盖；我本地多出来的轮次保留，不丢我这边的东西
  const touched = new Set();
  inRounds.forEach((ir) => {
    const cleanR = syncCleanRound(ir, local.id, assetSet);
    touched.add(cleanR.id);
    const idx = db.rounds.findIndex((x) => x.id === cleanR.id);
    if (idx >= 0) db.rounds[idx] = cleanR; else db.rounds.push(cleanR);
  });
  if (touched.size) syncRecomputeDiffs(local.id, touched);
  markLineDirty(local.id);
  res.updated = 1;
  return res;
}

/** v0.7.2 安全加固：共享文件夹里的 JSON（manifest / bundle / 签收条）先看大小再读。
    坏文件或恶作剧的超大文件直接当作坏包跳过，不会把主进程内存读爆、也不会让自动收件卡住 */
export const SYNC_MAX_BUNDLE_BYTES = 64 * 1024 * 1024;
export function readSharedJson(file, maxBytes) {
  const st = fs.statSync(file);
  if (!st.isFile() || st.size <= 0 || st.size > (maxBytes || SYNC_MAX_BUNDLE_BYTES)) throw new Error('bad json size');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/* v0.7.0 签收回执：每收到一个同事的包，就在共享目录 acks/ 下写一张签收条 <包名>__<我的installId>.json
   （单独子目录 + 自己的文件名前缀，旧版程序只扫 pv_ 目录，完全不受影响）；写不进去就静默跳过，绝不阻塞收取 */
export function syncWriteAck(dir, bundleName, c) {
  try {
    if (!bundleName || !/^pv_/i.test(bundleName)) return false;
    const ackDir = path.join(dir, 'acks');
    fs.mkdirSync(ackDir, { recursive: true });
    const file = path.join(ackDir, `${bundleName}__${c.installId}.json`);
    if (fs.existsSync(file)) return true; // 已经签收过
    const doc = {
      format: 'pv-ack', version: 1, bundle: bundleName,
      by: { name: c.name || defaultSyncName(), installId: c.installId },
      at: now(),
    };
    const tmp = file + '.part';
    fs.writeFileSync(tmp, JSON.stringify(doc), 'utf8');
    fs.renameSync(tmp, file);
    return true;
  } catch (_) { return false; }
}
/** 读共享目录 acks/ 下的全部签收条：{ 包名: [{name, installId, at}] } */
export function syncReadAcks(dir) {
  const out = {};
  try {
    if (!dir) return out;
    const ackDir = path.join(dir, 'acks');
    const files = fs.readdirSync(ackDir).filter((f) => /\.json$/i.test(f)).slice(0, 800);
    files.forEach((f) => {
      try {
        const doc = readSharedJson(path.join(ackDir, f), 1024 * 1024);
        if (!doc || doc.format !== 'pv-ack' || typeof doc.bundle !== 'string' || !/^pv_/i.test(doc.bundle)) return;
        const by = doc.by && typeof doc.by === 'object' ? doc.by : {};
        const item = {
          name: syncNameClean(by.name) || '同事',
          installId: typeof by.installId === 'string' && /^pv_[a-z0-9]+$/i.test(by.installId) ? by.installId : '',
          at: Math.max(0, Number(doc.at) || 0),
        };
        if (!out[doc.bundle]) out[doc.bundle] = [];
        if (!out[doc.bundle].some((x) => (item.installId && x.installId === item.installId) || (!item.installId && x.name === item.name))) out[doc.bundle].push(item);
      } catch (_) {}
    });
  } catch (_) {}
  return out;
}

/** 扫共享文件夹：把没处理过的包合并进本库；坏包只记一次不反复报错 */
export function syncScan() {
  const c = syncCfgReady();
  const dir = syncShareDir();
  if (!dir) return { ok: false, error: '还没设置共享文件夹（打开「偏好设置 → 参数设置 → 团队同步 · 共享文件夹」填写）' };
  if (!syncDirOk(dir)) return { ok: false, error: '共享文件夹打不开（共享盘没连上 / 没权限？）' };
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return { ok: false, error: '读共享文件夹失败：' + (e && e.message ? e.message : '') }; }
  const stat = { added: 0, updated: 0, skipped: 0, images: 0, bundles: 0, bad: 0, conflicts: 0, changed: false };
  let handled = 0;
  for (const ent of entries) {
    if (!ent.isDirectory() || !/^pv_/i.test(ent.name)) continue;
    if (c.done[ent.name]) continue;
    if (handled >= SYNC_MAX_SCAN) break;
    const bdir = path.join(dir, ent.name);
    const bfile = path.join(bdir, 'bundle.json');
    if (!fs.existsSync(bfile)) continue; // 正在写、还没写完的包：下次再来
    handled++;
    // v0.3.0：清单预判——manifest.json 里没有比本地新的素材包时直接标已处理，不解析整包 bundle.json
    // v0.7.0：如果包里有「本地已存在的同 id 素材包」，仍要解析一遍，才能发现「对方不比本地新但内容不同」的冲突
    try {
      const mfile = path.join(bdir, 'manifest.json');
      if (fs.existsSync(mfile)) {
        const mh = readSharedJson(mfile, 8 * 1024 * 1024);
        if (mh && mh.format === SYNC_MANIFEST_FORMAT && Array.isArray(mh.lines)) {
          if (mh.installId && mh.installId === c.installId) { c.done[ent.name] = now(); continue; } // 自己发的包
          const trashIds = trashLineIdSet();
          const hasNewer = mh.lines.some((x) => x && syncEntryIsFresh(x.id, x.updatedAt, trashIds));
          if (!hasNewer) {
            const anyLocal = mh.lines.some((x) => x && typeof x.id === 'string' && !!getLine(x.id));
            if (!anyLocal) {
              c.done[ent.name] = now(); stat.skipped++;
              syncWriteAck(dir, ent.name, c); // v0.7.0：虽无新内容，也签收一下，发件人能看到已送达
              continue;
            }
          }
        }
      }
    } catch (_) { /* 清单坏了就照常解析 bundle.json */ }
    try {
      const bundle = readSharedJson(bfile);
      if (!bundle || bundle.format !== SYNC_FORMAT || !Array.isArray(bundle.lines)) throw new Error('bad bundle');
      if (bundle.installId && bundle.installId === c.installId) { c.done[ent.name] = now(); continue; } // 自己发的包
      const senderName = syncNameClean(bundle.sender) || '同事';
      // 1) 包里的图片先入库：素材 id 是内容哈希，和对方一致，轮次里的引用不用改
      const imgDir = path.join(bdir, 'images');
      if (fs.existsSync(imgDir)) {
        fs.readdirSync(imgDir).forEach((f) => {
          const m = /^(a_[a-z0-9]+)\.(png|jpe?g|webp|gif|bmp)$/i.exec(f);
          if (!m) return;
          try {
            if (assetIdSet().has(m[1])) return;
            const imgPath = path.join(imgDir, f);
            const st = fs.statSync(imgPath);
            // 共享目录里的文件不可全信：非普通文件 / 超大文件直接跳过，别把内存读爆
            if (!st.isFile() || st.size <= 0 || st.size > MAX_ASSET_BYTES) return;
            const r = storeBuffer(fs.readFileSync(imgPath), '.' + m[2].toLowerCase(), f);
            if (r && r.isNew) { stat.images++; stat.changed = true; }
          } catch (_) {}
        });
      }
      // 2) 逐条素材包合并（v0.7.0：带上来源信息，记 syncFrom 与冲突）
      bundle.lines.forEach((entry) => {
        try {
          const r = syncMergeEntry(entry, { name: senderName, installId: bundle.installId });
          stat.added += r.added; stat.updated += r.updated; stat.skipped += r.skipped;
          if (r.added || r.updated) stat.changed = true;
          const eid = entry && entry.line && typeof entry.line.id === 'string' ? entry.line.id : '';
          if (r.conflict && eid) {
            stat.conflicts++;
            // 冲突记录最多留 20 条，同一条素材包只留最新一次
            c.conflicts = [r.conflict].concat((Array.isArray(c.conflicts) ? c.conflicts : []).filter((x) => x && x.id !== eid)).slice(0, 20);
          } else if ((r.added || r.updated) && eid) {
            // 这次收到了更新的版本：这条素材包之前记的冲突自动消掉
            if (Array.isArray(c.conflicts) && c.conflicts.some((x) => x && x.id === eid)) c.conflicts = c.conflicts.filter((x) => x && x.id !== eid);
          }
        } catch (_) { stat.skipped++; }
      });
      stat.bundles++;
      c.done[ent.name] = now();
      syncWriteAck(dir, ent.name, c); // v0.7.0：签收条（写失败静默跳过）
    } catch (_) {
      stat.bad++;
      c.done[ent.name] = now(); // 坏包只跳过，不每次扫描都刷屏
    }
  }
  if (stat.changed) { try { persist(); } catch (e) { console.error('[pv] sync persist failed', e && e.message); } }
  const at = now();
  c.lastSyncAt = at; // 哪怕这次没有新内容，也把「已更新」时间往前推
  // v0.7.0：团队动态（最近 20 条）
  {
    const parts = [];
    if (stat.added) parts.push(`新增 ${stat.added} 条`);
    if (stat.updated) parts.push(`更新 ${stat.updated} 条`);
    if (stat.conflicts) parts.push(`与同事版本不一致 ${stat.conflicts} 条`);
    if (parts.length) c.dyn = [{ at, kind: stat.added || stat.updated ? 'recv' : 'conflict', text: `收取同事共享：${parts.join('、')}` }].concat(Array.isArray(c.dyn) ? c.dyn : []).slice(0, 20);
  }
  // v0.3.2：共享里已经不存在的同事包，从 done 表里清掉，避免 sync-config.json 只增不减
  try {
    const alive = new Set();
    entries.forEach((ent) => { if (ent.isDirectory() && /^pv_/i.test(ent.name)) alive.add(ent.name); });
    Object.keys(c.done).forEach((name) => { if (!alive.has(name)) delete c.done[name]; });
  } catch (_) {}
  saveSyncCfg();
  if (handled) __set_syncLast(Object.assign({ type: 'scan', at }, stat));
  else __set_syncLast({ type: 'scan', at, added: 0, updated: 0, skipped: 0, images: 0, bundles: 0, bad: 0, conflicts: 0, msg: '没有新内容' });
  return Object.assign({ ok: true, at }, stat);
}

/** v0.7.0 团队面板数据：署名 / 共享位置 / 最近收发 / 冲突提示 / 我的发送回执 / 团队动态 / 成员汇总 */
export function syncPanel(onlineOverride) {
  const c = syncCfgReady();
  /** @type {NonNullable<ReturnType<typeof syncState>>} */
  const st = syncState(onlineOverride) || /** @type {any} */ ({});
  const dir = syncShareDir();
  const acks = (dir && st.online) ? syncReadAcks(dir) : {};
  const myBundles = (Array.isArray(c.myBundles) ? c.myBundles : []).map((b) => ({
    name: b.name, at: b.at || 0, lines: b.lines || 0,
    acks: (acks[b.name] || []).slice().sort((a, b2) => a.at - b2.at),
  }));
  // 成员汇总：别人 = 给我共享过素材包的同事 + 签收过我包的同事
  const members = new Map();
  const member = (name, installId) => {
    const key = installId || ('n:' + name);
    if (!members.has(key)) members.set(key, { name: name || '同事', installId: installId || '', packs: 0, acks: 0, lastAt: 0 });
    return members.get(key);
  };
  (db.lines || []).forEach((l) => {
    const f = l && l.syncFrom;
    if (!f || !f.name) return;
    const m = member(syncNameClean(f.name) || '同事', f.installId);
    m.packs++;
    if ((Number(f.at) || 0) > m.lastAt) m.lastAt = Number(f.at) || 0;
  });
  Object.keys(acks).forEach((bn) => acks[bn].forEach((a) => {
    const m = member(a.name, a.installId);
    m.acks++;
    if (a.at > m.lastAt) m.lastAt = a.at;
  }));
  const memberList = Array.from(members.values()).sort((a, b) => (b.lastAt - a.lastAt));
  return Object.assign({}, st, {
    name: c.name || defaultSyncName(), installId: c.installId,
    upload: c.upload !== false, lastSendAt: c.lastSendAt || 0, lastSendCount: c.lastSendCount || 0,
    conflicts: (Array.isArray(c.conflicts) ? c.conflicts : []).slice(0, 20),
    myBundles, dyn: (Array.isArray(c.dyn) ? c.dyn : []).slice(0, 20), members: memberList,
    localPacks: (db.lines || []).length,
  });
}

/** v0.7.0 团队看板：导出一张纯静态、内嵌缩略图的只读网页（exports/团队看板-YYYYMMDD-HHmm.html） */
export function teamBoardEsc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
export function teamBoardThumb(lineLike) {
  try {
    const rounds = lineRounds(lineLike.id);
    if (!rounds.length) return '';
    const latest = rounds[rounds.length - 1];
    const finalR = rounds.slice().reverse().find((r) => r.status === 'final');
    const id = (latest && latest.slots && latest.slots.output) || (finalR && finalR.slots && finalR.slots.output) || null;
    if (!id) return '';
    const a = (db.assets || []).find((x) => x && x.id === id);
    if (!a) return '';
    const fp = a.thumb && fs.existsSync(a.thumb) ? a.thumb : (a.file && fs.existsSync(a.file) ? a.file : '');
    if (!fp) return '';
    const st = fs.statSync(fp);
    if (!st.isFile() || st.size <= 0 || st.size > 160 * 1024) return '';
    const ext = path.extname(fp).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/jpeg';
    return `data:${mime};base64,${fs.readFileSync(fp).toString('base64')}`;
  } catch (_) { return ''; }
}
export function teamBoardTime(ts) {
  if (!ts) return '';
  try {
    const d = new Date(Number(ts));
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  } catch (_) { return ''; }
}
export function exportTeamBoard() {
  try {
    if (!paths || !paths.exports) return { ok: false, error: '找不到导出目录' };
    const c = syncCfgReady();
    const d = new Date();
    const p2 = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
    const fname = `团队看板-${stamp}.html`;
    const file = path.join(paths.exports, fname);
    const meName = c.name || defaultSyncName();
    // 成员：我（本机素材包总数）+ 给我共享过素材包的同事 + 签收过我包的同事
    const memMap = new Map();
    const mem = (name, installId) => {
      const key = installId || ('n:' + name);
      if (!memMap.has(key)) memMap.set(key, { name: name || '同事', installId: installId || '', packs: 0, acks: 0, lastAt: 0, me: false });
      return memMap.get(key);
    };
    const me = mem(meName, c.installId);
    me.me = true;
    me.packs = (db.lines || []).filter((l) => normalizeFolder(l.folder) !== SYNC_FOLDER).length;
    const wall = [];
    (db.lines || []).forEach((l) => {
      const f = l && l.syncFrom;
      if (!f || !f.name) return;
      const m = mem(syncNameClean(f.name) || '同事', f.installId);
      m.packs++;
      m.lastAt = Math.max(m.lastAt, Number(f.at) || 0);
      wall.push(l);
    });
    const acks = syncReadAcks(syncShareDir());
    let myAckCount = 0;
    (Array.isArray(c.myBundles) ? c.myBundles : []).forEach((b) => {
      (acks[b.name] || []).forEach((a) => {
        myAckCount++;
        const m = mem(a.name, a.installId);
        m.acks++;
        m.lastAt = Math.max(m.lastAt, a.at || 0);
      });
    });
    me.acks = myAckCount;
    me.lastAt = c.lastSendAt || 0;
    const members = Array.from(memMap.values()).sort((a, b) => (b.me ? 1 : 0) - (a.me ? 1 : 0) || (b.packs - a.packs));
    wall.sort((a, b) => (Number(b.syncFrom && b.syncFrom.at) || 0) - (Number(a.syncFrom && a.syncFrom.at) || 0));
    const shownWall = wall.slice(0, 24);
    const dyn = Array.isArray(c.dyn) ? c.dyn.slice(0, 20) : [];
    const memberCards = members.map((m) => `<div class="mem${m.me ? ' me' : ''}">
      <div class="mem-name">${teamBoardEsc(m.name)}${m.me ? ' <i>我</i>' : ''}</div>
      <div class="mem-num">${m.packs} <small>个素材包</small></div>
      <div class="mem-sub">签收我发出的包 ${m.acks} 次${m.lastAt ? ` · 最近 ${teamBoardEsc(teamBoardTime(m.lastAt))}` : ''}</div>
    </div>`).join('');
    const wallCards = shownWall.length ? shownWall.map((l) => {
      const f = l.syncFrom || {};
      const th = teamBoardThumb(l);
      return `<div class="wall-card">
        <div class="wall-img">${th ? `<img src="${th}" alt="">` : '<span>无封面</span>'}</div>
        <div class="wall-title">${teamBoardEsc(l.title || '未命名')}</div>
        <div class="wall-meta">来自 <b>${teamBoardEsc(f.name || '同事')}</b> · ${teamBoardEsc(teamBoardTime(f.at))} · ${f.action === 'updated' ? '更新' : '新增'}</div>
      </div>`;
    }).join('') : '<div class="empty">还没有从同事那里收到过素材包。</div>';
    const dynRows = dyn.length ? dyn.map((x) => `<li><span class="dyn-t">${teamBoardEsc(teamBoardTime(x.at))}</span><span class="dyn-k dyn-${teamBoardEsc(x.kind)}">${x.kind === 'send' ? '发出' : x.kind === 'conflict' ? '不一致' : '收取'}</span>${teamBoardEsc(x.text)}</li>`).join('') : '<li class="empty">还没有收发记录。</li>';
    const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>PromptVault 团队看板 · ${teamBoardEsc(stamp)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f4f1;color:#1b1b1b;font:14px/1.6 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif}
.wrap{max-width:1040px;margin:0 auto;padding:28px 22px 48px}
h1{margin:0 0 4px;font-size:22px}.sub{color:#777;font-size:12px;margin-bottom:20px}
h2{font-size:15px;margin:26px 0 10px;padding-left:9px;border-left:3px solid #1b1b1b}
.mems{display:grid;grid-template-columns:repeat(auto-fill,minmax(215px,1fr));gap:10px}
.mem{background:#fff;border:1px solid #e3e3df;border-radius:10px;padding:12px 14px}
.mem.me{border-color:#1b1b1b}.mem-name{font-weight:700;font-size:14px}.mem-name i{font-style:normal;font-size:10px;background:#1b1b1b;color:#fff;border-radius:8px;padding:1px 6px;margin-left:4px}
.mem-num{font-size:21px;font-weight:700;margin:4px 0 2px}.mem-num small{font-size:11px;color:#777;font-weight:400}
.mem-sub{font-size:11px;color:#777}
.wall{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:12px}
.wall-card{background:#fff;border:1px solid #e3e3df;border-radius:10px;overflow:hidden}
.wall-img{height:120px;background:#ececea;display:flex;align-items:center;justify-content:center;color:#aaa;font-size:12px}
.wall-img img{width:100%;height:100%;object-fit:cover;display:block}
.wall-title{padding:8px 10px 0;font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wall-meta{padding:2px 10px 10px;font-size:11px;color:#888}
.dyn{list-style:none;margin:0;padding:0;background:#fff;border:1px solid #e3e3df;border-radius:10px}
.dyn li{display:flex;gap:8px;align-items:center;padding:8px 12px;border-bottom:1px solid #f0f0ed;font-size:12.5px}
.dyn li:last-child{border-bottom:0}.dyn-t{color:#999;font-size:11px;flex:none;width:118px}
.dyn-k{flex:none;font-size:10.5px;border-radius:8px;padding:1px 7px;background:#eee;color:#555}.dyn-send{background:#e8f1ff;color:#2458a6}.dyn-conflict{background:#fff0e8;color:#a6542a}
.empty{color:#999;font-size:12px;padding:10px}
.foot{margin-top:30px;color:#999;font-size:11px}
</style></head><body><div class="wrap">
<h1>PromptVault 团队看板</h1>
<div class="sub">生成时间 ${teamBoardEsc(teamBoardTime(Date.now()))} · 我的署名：${teamBoardEsc(meName)} · 本机素材包 ${(db.lines || []).length} 条 · 纯本地只读网页（不联网）</div>
<h2>团队成员与贡献</h2><div class="mems">${memberCards}</div>
<h2>同事共享的素材墙${wall.length > shownWall.length ? `（最近 ${shownWall.length} / 共 ${wall.length} 条）` : ''}</h2><div class="wall">${wallCards}</div>
<h2>最近团队动态</h2><ul class="dyn">${dynRows}</ul>
<div class="foot">由 PromptVault 导出 · 只读看板，工整展示给同事 / 领导看；数据只来自本机与共享文件夹的收发记录</div>
</div></body></html>`;
    fs.mkdirSync(paths.exports, { recursive: true });
    writeFileAtomic(file, html);
    return { ok: true, file, name: fname };
  } catch (e) {
    return { ok: false, error: (e && e.message) || '导出团队看板失败' };
  }
}
