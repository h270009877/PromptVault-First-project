// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 本地存储 · persistence.js
 * 持久化：目录布局与备份、init/迁移、包文档构建、索引读写、原子写盘与 persist()。
 * v0.7.2 起由 src/store.js 按职责拆出的原生 ES Module（无需打包器）；由 CJS 门面通过 require(esm) 加载。
 * 跨模块只读引用走 ESM live binding；可变运行态集中在 state.js，通过其 __set_* 函数受控回写。
 */
import { __set_assetSetCache, __set_atomicTmpSeq, __set_damagedPackSummaries, __set_damagedPacks, __set_damagedTrashRaw, __set_db, __set_dirtyAllPacks, __set_dirtyAllTrash, __set_dirtyPacks, __set_dirtyTrash, __set_folderReg, __set_lastPersistResult, __set_manifestCache, __set_paths, __set_persistSeq, __set_startupNotice, atomicTmpSeq, damagedPackSummaries, damagedPacks, damagedTrashRaw, db, dirtyAllPacks, dirtyAllTrash, dirtyPacks, dirtyTrash, folderReg, lastPersistResult, manifestCache, paths, persistSeq, startupNotice } from './state.js';
import { DB_VERSION, DEFAULT_FOLDERS, INDEX_FORMAT, LIB_VERSION, MANIFEST_FORMAT, PACK_FORMAT, SEED_DIR, SEED_FILES, UNCLASSIFIED, app, crypto, fs, hasOwn, now, path, tpl, uid } from './base.js';
import { buildSeed, getAssetRaw, publicDB } from './library.js';
import { cleanExtraFiles, cleanSourceUrl, cleanTagName, cleanTags, normalizeFolder } from './catalog.js';
import { cleanupOrphanFiles, trashExpire } from './rounds.js';

/* ---------------- 素材目录布局（v0.2.13 分桶；旧平铺路径自动迁移） ---------------- */
export function normExt(ext) {
  let e = String(ext || '.png').toLowerCase().replace(/[^.a-z0-9]/g, '');
  if (!e || e === '.') e = '.png';
  if (e[0] !== '.') e = '.' + e;
  return e;
}
/** 256 个桶：固定按 id 的 md5 前 2 位，文件名怎么变都不会换桶 */
export function assetBucket(id) {
  return crypto.createHash('md5').update(String(id || '')).digest('hex').slice(0, 2);
}
export function isSeedAsset(id) { return typeof id === 'string' && hasOwn(SEED_FILES, id); }
export function assetFilePath(id, ext) {
  if (isSeedAsset(id)) return path.join(paths.seed, SEED_FILES[id] + '.png');
  return path.join(paths.images, assetBucket(id), String(id) + normExt(ext));
}
export function assetThumbPath(id) {
  return path.join(paths.thumb, assetBucket(id), String(id) + '.jpg');
}

/* ---------------- 初始化（兼容 v4 旧结构：自动备份 + 拆包迁移） ---------------- */
// v0.3.11 数据保险：每日首次落盘前把 data.json 快照到 backup/data-YYYYMMDD.json（保留最近 7 份）；
// 启动时 data.json 缺失/损坏则自动回退到最近一份可解析的备份，并记下 startupNotice 供界面提示用户。
export const BACKUP_KEEP = 7;
export const BACKUP_RE = /^data-\d{8}\.json$/;
export const BACKUP_LIB_RE = /^lib-\d{8}$/;
export function dayStamp(d) {
  const x = d || new Date();
  return `${x.getFullYear()}${String(x.getMonth() + 1).padStart(2, '0')}${String(x.getDate()).padStart(2, '0')}`;
}
/** 把当前 library/packs 与 library/trash 里每个包的 pack.json（正文）快照到 backup/lib-YYYYMMDD/；失败返回 false 不抛错 */
export function writeLibSnapshot(day) {
  const finalDir = path.join(paths.backup, 'lib-' + day);
  if (fs.existsSync(finalDir)) return true;
  const tmpDir = `${finalDir}.${process.pid}.${__set_atomicTmpSeq(atomicTmpSeq + 1)}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    fs.mkdirSync(path.join(tmpDir, 'packs'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'trash'), { recursive: true });
    [['packs', paths.packs], ['trash', paths.trashPacks]].forEach(([sub, srcRoot]) => {
      let ents = [];
      try { ents = fs.readdirSync(srcRoot, { withFileTypes: true }); } catch (_) { ents = []; }
      ents.forEach((ent) => {
        if (!ent || !ent.isDirectory()) return;
        const src = path.join(srcRoot, ent.name, 'pack.json');
        if (!fs.existsSync(src)) return;
        const dst = path.join(tmpDir, sub, ent.name, 'pack.json');
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.writeFileSync(dst, fs.readFileSync(src));
      });
    });
    try { fs.renameSync(tmpDir, finalDir); } catch (e) { if (!fs.existsSync(finalDir)) throw e; }
    return true;
  } catch (e) {
    console.error('[pv] daily library snapshot failed:', e && e.message);
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    return false;
  }
}
/** 从 backup/lib-YYYYMMDD/ 把 pack.json 恢复到 library；恢复前把现场损坏文件另存 .corrupt-<ts>；返回恢复的文件数 */
export function restoreLibSnapshot(day) {
  const base = path.join(paths.backup, 'lib-' + day);
  if (!fs.existsSync(base)) return 0;
  let copied = 0;
  const ts = now();
  [['packs', paths.packs], ['trash', paths.trashPacks]].forEach(([sub, destRoot]) => {
    let ents = [];
    try { ents = fs.readdirSync(path.join(base, sub), { withFileTypes: true }); } catch (_) { ents = []; }
    ents.forEach((ent) => {
      if (!ent || !ent.isDirectory()) return;
      let buf = null;
      try { buf = fs.readFileSync(path.join(base, sub, ent.name, 'pack.json')); } catch (_) { return; }
      try { const p = JSON.parse(buf.toString('utf8')); if (!p || p.format !== PACK_FORMAT || !Array.isArray(p.rounds)) return; } catch (_) { return; }
      const destDir = path.join(destRoot, ent.name);
      const dest = path.join(destDir, 'pack.json');
      try {
        let old = null;
        try { old = fs.readFileSync(dest); } catch (_) {}
        if (old && old.equals(buf)) { copied++; return; }
        fs.mkdirSync(destDir, { recursive: true });
        if (old) { try { fs.writeFileSync(dest + '.corrupt-' + ts, old); } catch (_) {} }
        writeFileAtomic(dest, buf);
        copied++;
      } catch (e) { console.error('[pv] restore pack failed:', ent.name, e && e.message); }
    });
  });
  return copied;
}
/** 每日备份：data.json（索引）+ 各包 pack.json 正文；各自按日期保留最近 BACKUP_KEEP 份；失败不抛错 */
export function dailyBackup() {
  try {
    if (!paths || !paths.backup || !fs.existsSync(paths.db)) return false;
    const day = dayStamp();
    fs.mkdirSync(paths.backup, { recursive: true });
    const dest = path.join(paths.backup, `data-${day}.json`);
    let files = fs.readdirSync(paths.backup).filter((f) => BACKUP_RE.test(f)).sort();
    if (!files.includes(`data-${day}.json`)) {
      writeFileAtomic(dest, fs.readFileSync(paths.db, 'utf8'));
      files.push(`data-${day}.json`);
      files.sort();
    }
    while (files.length > BACKUP_KEEP) {
      const old = files.shift();
      if (old === `data-${day}.json`) break; // 永不删当天这一份
      try { fs.unlinkSync(path.join(paths.backup, old)); } catch (_) {}
      try { fs.rmSync(path.join(paths.backup, 'lib-' + old.slice(5, -5)), { recursive: true, force: true }); } catch (_) {}
    }
    // 正文快照：与索引备份同一天一份；data.json 备份成功但正文快照失败时，下次写盘仍会重试
    const libOk = writeLibSnapshot(day);
    // 清掉超出保留窗口的正文快照（含旧版本遗留的孤立目录）
    try {
      const keepDays = new Set(files.map((f) => f.slice(5, -5)));
      fs.readdirSync(paths.backup).forEach((f) => {
        if (BACKUP_LIB_RE.test(f) && !keepDays.has(f.slice(4))) {
          try { fs.rmSync(path.join(paths.backup, f), { recursive: true, force: true }); } catch (_) {}
        }
      });
    } catch (_) {}
    if (!libOk) return false;
    return true;
  } catch (_) { return false; }
}
/** 找到最近一份能正常解析的备份（新→旧） */
export function latestGoodBackup() {
  try {
    if (!paths || !paths.backup || !fs.existsSync(paths.backup)) return null;
    const files = fs.readdirSync(paths.backup).filter((f) => BACKUP_RE.test(f)).sort().reverse();
    for (const f of files) {
      try {
        const data = JSON.parse(fs.readFileSync(path.join(paths.backup, f), 'utf8'));
        if (isIndexDoc(data) || (data && typeof data === 'object' && Array.isArray(data.lines))) return { file: f, data };
      } catch (_) { /* 这份也坏了，试更早的 */ }
    }
  } catch (_) {}
  return null;
}

export function init() {
  const root = app.getPath('userData');
  __set_paths({
    root,
    db: path.join(root, 'data.json'),
    backup: path.join(root, 'backup'),
    library: path.join(root, 'library'),
    packs: path.join(root, 'library', 'packs'),
    trashPacks: path.join(root, 'library', 'trash'),
    manifest: path.join(root, 'library', 'manifest.json'),
    assets: path.join(root, 'assets'),
    images: path.join(root, 'assets', 'images'),
    seed: path.join(root, 'assets', 'seed'),
    thumb: path.join(root, 'assets', 'thumbs'),
    files: path.join(root, 'files'),
    exports: path.join(root, 'exports'),
    tmp: path.join(root, 'tmp'),
  });
  [paths.assets, paths.images, paths.seed, paths.thumb, paths.files, paths.exports, paths.tmp, paths.backup,
    paths.library, paths.packs, paths.trashPacks].forEach((d) => fs.mkdirSync(d, { recursive: true }));

  __set_folderReg([]);
  __set_dirtyPacks(new Set());
  __set_dirtyTrash(new Set());
  __set_dirtyAllPacks(false);
  __set_dirtyAllTrash(false);
  __set_manifestCache('');
  __set_assetSetCache({ arr: null, len: -1, set: null, byId: null, byHash: null });
  __set_startupNotice(null);
  __set_damagedPacks(new Set());
  __set_damagedPackSummaries(new Map());
  __set_damagedTrashRaw([]);
  __set_lastPersistResult({ ok: true, error: '', failedPacks: [], failedTrash: [], damaged: [], seq: persistSeq });

  let seeded = false;
  let legacyLoaded = false;
  const backupCorrupt = () => {
    try { fs.copyFileSync(paths.db, paths.db + '.corrupt-' + now()); } catch (_) {}
  };
  // v0.3.11：data.json 读不动时，先尝试用最近一份好备份恢复；没有备份才退回种子数据
  let restoredFromBackup = false;
  const restoreFromBackup = () => {
    const b = latestGoodBackup();
    if (!b) return false;
    // 若这份备份有配套的正文快照（v0.5.0+），先把 pack.json 从快照恢复到 library，再加载索引；
    // 现场损坏的包会另存 .corrupt-<ts>，不会被直接覆盖丢掉。
    let restoredPackFiles = 0;
    const mday = /^data-(\d{8})\.json$/.exec(b.file || '');
    if (mday) { try { restoredPackFiles = restoreLibSnapshot(mday[1]); } catch (_) { restoredPackFiles = 0; } }
    backupCorrupt();
    if (isIndexDoc(b.data)) { __set_db(loadIndexDoc(b.data)); legacyLoaded = false; }
    else { __set_db(b.data); legacyLoaded = true; }
    seeded = false;
    restoredFromBackup = true;
    __set_startupNotice({ type: 'restored', file: b.file, packFiles: restoredPackFiles });
    return true;
  };
  if (fs.existsSync(paths.db)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(paths.db, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid db shape');
      if (isIndexDoc(parsed)) {
        __set_db(loadIndexDoc(parsed));
      } else if (Array.isArray(parsed.lines)) {
        __set_db(parsed); // v4 旧版整库：下面 normalize 后一次性拆包迁移
        legacyLoaded = true;
      } else {
        // 结构不合法（不是半截 JSON，但缺 lines 数组）：先备份再尝试从每日备份恢复，最后才重建
        if (!restoreFromBackup()) { backupCorrupt(); __set_db(buildSeed()); seeded = true; }
      }
    } catch (e) {
      // 数据文件损坏：优先用每日备份恢复；连备份都没有才留档后以种子数据启动，避免反复崩溃
      if (!restoreFromBackup()) { backupCorrupt(); __set_db(buildSeed()); seeded = true; }
    }
  } else {
    // data.json 被误删：如果存在每日备份，优先恢复；否则按新库初始化
    if (!fs.existsSync(paths.db) && !restoreFromBackup()) { __set_db(buildSeed()); seeded = true; }
  }

  let normalized = false;
  let migrated = false;
  let seededAssets = false;
  let expiredTrash = false;
  try {
    normalized = normalizeDB();
  } catch (e) {
    console.error('[pv] normalizeDB failed, rebuild from seed:', e && e.message);
    backupCorrupt();
    __set_db(buildSeed());
    seeded = true;
    legacyLoaded = true;
    normalized = true;
  }
  folderRegSync(); // 旧数据只有文件夹名字：补登记表（ID 稳定派生自名字）
  try { migrated = migrateAssetLayout(); } catch (_) { migrated = false; } // 旧版平铺素材 → 分桶目录（只迁一次）
  try { seededAssets = ensureSeedAssets(); } catch (_) { seededAssets = false; }
  try { expiredTrash = trashExpire(); } catch (_) { expiredTrash = false; }
  try { cleanupOrphanFiles(); } catch (_) {} // 清理上次异常退出 / 取消弹窗留下的补充文件副本

  // v0.5.0：只要启动时发现包缺失/损坏，就绝不自动 persist（否则会用索引摘要造出的空壳覆盖原包），
  // 只把损坏情况记到 startupNotice 提示用户；原索引与损坏文件原样保留。
  const damagedAtBoot = damagedPacks.size > 0 || damagedTrashRaw.length > 0;
  if (damagedAtBoot) {
    if (!startupNotice || startupNotice.type !== 'restored') {
      __set_startupNotice({
        type: 'damaged',
        count: damagedPacks.size + damagedTrashRaw.length,
        packs: damagedPacks.size,
        trash: damagedTrashRaw.length,
      });
    } else {
      // 刚恢复过索引，但正文快照没能救回所有包：把损坏数量附在恢复通知里一起告诉用户
      startupNotice.damagedCount = damagedPacks.size + damagedTrashRaw.length;
      startupNotice.packs = damagedPacks.size;
      startupNotice.trash = damagedTrashRaw.length;
    }
    console.warn('[pv] 检测到损坏/缺失的素材包，已跳过启动自动修复写盘：', damagedPacks.size, '个主线包，', damagedTrashRaw.length, '个回收站包');
  } else if (legacyLoaded || seeded) {
    // 旧版整库（或首次启动）：先把老 data.json 原样备份一份当退路，再把全部包写进 library/packs、data.json 改写成索引
    if (legacyLoaded && !seeded && fs.existsSync(paths.db)) {
      try { fs.copyFileSync(paths.db, paths.db + '.v4-backup-' + now()); } catch (_) {}
    }
    __set_dirtyAllPacks(true);
    __set_dirtyAllTrash(true);
    persist();
  } else if (normalized || migrated || seededAssets || expiredTrash || restoredFromBackup || dirtyPacks.size || dirtyTrash.size) {
    // 启动阶段有修正（含从 v5 索引自愈）：写一次盘；normalize 改动过字段时全部包也刷一遍。
    // v0.3.2 修复：loadIndexDoc 发现 pack.json 缺失 / 损坏时会标脏 dirtyPacks，但原来这里没把它算进条件，
    // 其它字段都正常时启动不落盘，缺失的包要等到用户下一次写操作才会重建。
    if (normalized) { __set_dirtyAllPacks(true); __set_dirtyAllTrash(true); }
    persist();
  }
  return publicDB();
}

/** 兼容旧数据并补齐缺省字段；返回是否发生了改动（不直接写盘，由调用方决定） */
export function normalizeDB() {
  if (!db || typeof db !== 'object' || Array.isArray(db)) { __set_db(buildSeed()); return true; }
  let changed = false;
  ['lines', 'rounds', 'assets', 'inbox', 'shares', 'trash'].forEach((k) => {
    if (!Array.isArray(db[k])) { db[k] = []; changed = true; }
  });
  if (db.version !== DB_VERSION) { db.version = DB_VERSION; changed = true; }

  // 逐类丢掉 null / 非对象 / 缺主键的脏记录，后续 forEach 不再有崩溃点
  const dropInvalid = (key, ok) => {
    const arr = db[key];
    const kept = arr.filter((x) => x && typeof x === 'object' && !Array.isArray(x) && ok(x));
    if (kept.length !== arr.length) { db[key] = kept; changed = true; }
  };
  dropInvalid('lines', (l) => typeof l.id === 'string' && l.id);
  dropInvalid('assets', (a) => typeof a.id === 'string' && a.id);
  dropInvalid('rounds', (r) => typeof r.id === 'string' && r.id && typeof r.line_id === 'string' && r.line_id);
  dropInvalid('inbox', (i) => typeof i.id === 'string' && i.id);
  dropInvalid('shares', (x) => typeof x.token === 'string' && x.token && x.snapshot && typeof x.snapshot === 'object');
  dropInvalid('trash', (t) => t.line && typeof t.line === 'object' && typeof t.line.id === 'string' && t.line.id);

  // 回收站条目：补齐派生字段
  db.trash.forEach((t) => {
    if (!Array.isArray(t.rounds)) { t.rounds = []; changed = true; }
    if (!Array.isArray(t.shares)) { t.shares = []; changed = true; }
    if (!t.id) { t.id = uid('t'); changed = true; }
    if (!t.deleted_at) { t.deleted_at = now(); changed = true; }
  });

  db.lines.forEach((l) => {
    if (!Array.isArray(l.tags)) { l.tags = []; changed = true; }
    if (!l.vars || typeof l.vars !== 'object' || Array.isArray(l.vars)) { l.vars = {}; changed = true; }
    // v0.7.0：同事共享来源标记（可选字段；老数据没有、坏值统一清掉）
    if (l.syncFrom !== undefined) {
      const f = l.syncFrom;
      const okF = f && typeof f === 'object' && !Array.isArray(f) && typeof f.name === 'string' && f.name.trim();
      if (!okF) { delete l.syncFrom; changed = true; }
    }
    // v0.2.24 标题 / 文件夹统一成字符串：老数据或手改的 data.json 里是数字 / null 时，界面拼接与筛选不再出现 "undefined" / 类型混淆
    if (typeof l.title !== 'string') { l.title = l.title == null ? '' : String(l.title); changed = true; }
    if (typeof l.folder !== 'string') { l.folder = l.folder == null ? '' : String(l.folder); changed = true; }
  });

  // v0.3.6 标签索引池：独立登记全部标签并去重；旧库首次升级时把各素材包已有的标签补进来
  if (!Array.isArray(db.tagIndex)) { db.tagIndex = []; changed = true; }
  {
    const pool = [], seenPool = new Set();
    const pushPool = (t) => { const n = cleanTagName(t); if (n && !seenPool.has(n)) { seenPool.add(n); pool.push(n); } };
    db.tagIndex.forEach(pushPool);
    db.lines.forEach((l) => (l.tags || []).forEach(pushPool));
    if (pool.length !== db.tagIndex.length || pool.some((t, i) => t !== db.tagIndex[i])) { db.tagIndex = pool; changed = true; }
  }

  // v0.2.22 文件夹登记表：老数据没有这一项时，补上预设的 5 个分类 + 老数据里已在用的自定义分类（之后删掉的不会再被补回）
  if (!Array.isArray(db.folders)) {
    const init = DEFAULT_FOLDERS.slice();
    db.lines.forEach((l) => {
      const f = normalizeFolder(l.folder);
      if (f && f !== UNCLASSIFIED && !init.includes(f)) init.push(f);
    });
    db.folders = init;
    changed = true;
  } else {
    const clean = [];
    db.folders.forEach((f) => {
      const n = normalizeFolder(f);
      if (n && n !== UNCLASSIFIED && !clean.includes(n)) clean.push(n);
    });
    if (JSON.stringify(clean) !== JSON.stringify(db.folders)) { db.folders = clean; changed = true; }
  }

  db.rounds.forEach((r) => {
    if (!r.slots || typeof r.slots !== 'object' || Array.isArray(r.slots)) { r.slots = {}; changed = true; }
    const s = r.slots;
    if (!Array.isArray(s.refs)) {
      s.refs = s.ref ? [s.ref] : [];
      changed = true;
    }
    if (s.ref !== (s.refs[0] || null)) { s.ref = s.refs[0] || null; changed = true; }
    if (!Array.isArray(s.outputs)) {
      s.outputs = s.output ? [s.output] : [];
      changed = true;
    }
    if (s.output !== (s.outputs[0] || null)) { s.output = s.outputs[0] || null; changed = true; }
    if (s.product === undefined) { s.product = null; changed = true; }
    // 文本字段统一成字符串，坏数据（undefined / 数字 / null）导出或 diff 时不会再抛错
    ['pos', 'neg', 'paramsText', 'note'].forEach((k) => {
      if (typeof r[k] !== 'string') { r[k] = r[k] == null ? '' : String(r[k]); changed = true; }
    });
    if (!hasOwn(tpl.TOOLS, r.model)) { r.model = 'jimeng'; changed = true; }
    if (typeof r.extraText !== 'string') { r.extraText = r.extraText == null ? '' : String(r.extraText); changed = true; }
    if (!Array.isArray(r.extraFiles)) { r.extraFiles = []; changed = true; }
    // v0.4.2：来源链接（旧数据没有该字段补空串；非法值统一清洗成空串）
    const rSource = cleanSourceUrl(r.sourceUrl);
    if (typeof r.sourceUrl !== 'string' || r.sourceUrl !== rSource) { r.sourceUrl = rSource; changed = true; }
  });

  db.inbox.forEach((it) => {
    if (!Array.isArray(it.assetIds)) {
      it.assetIds = it.assetId ? [it.assetId] : [];
      changed = true;
    }
    if (it.assetId !== (it.assetIds[0] || null)) { it.assetId = it.assetIds[0] || null; changed = true; }
    if (!Array.isArray(it.outputIds)) { it.outputIds = []; changed = true; }
    if (!hasOwn(tpl.TOOLS, it.model)) { it.model = 'jimeng'; changed = true; }
    if (typeof it.raw !== 'string') { it.raw = it.raw == null ? '' : String(it.raw); changed = true; }
    if (typeof it.title !== 'string') { it.title = it.title == null ? '' : String(it.title); changed = true; }
    if (typeof it.neg !== 'string') { it.neg = it.neg == null ? '' : String(it.neg); changed = true; }
    if (typeof it.folder !== 'string' || !it.folder) { it.folder = '未分类'; changed = true; }
    if (typeof it.extraText !== 'string') { it.extraText = it.extraText == null ? '' : String(it.extraText); changed = true; }
    const itSource = cleanSourceUrl(it.sourceUrl);
    if (typeof it.sourceUrl !== 'string' || it.sourceUrl !== itSource) { it.sourceUrl = itSource; changed = true; }
    const itags = cleanTags(it.tags);
    if (!Array.isArray(it.tags) || itags.length !== it.tags.length || itags.some((t, i) => t !== it.tags[i])) { it.tags = itags; changed = true; }
    const ef = cleanExtraFiles(it.extraFiles);
    if (!Array.isArray(it.extraFiles) || ef.length !== it.extraFiles.length || ef.some((f, i) => {
      const o = it.extraFiles[i];
      return !o || f.id !== o.id || f.name !== o.name || f.ext !== o.ext || f.size !== o.size;
    })) { it.extraFiles = ef; changed = true; }
  });

  db.assets.forEach((a) => {
    // 缩略图文件若丢失（旧数据 / 生成失败），回落用原图，避免 publicDB 每次探测磁盘
    if (typeof a.file !== 'string') { a.file = a.file ? String(a.file) : ''; changed = true; }
    if (typeof a.thumb !== 'string') { a.thumb = a.thumb ? String(a.thumb) : ''; changed = true; }
    if (a.thumb && a.file && !fs.existsSync(a.thumb) && fs.existsSync(a.file)) {
      a.thumb = a.file;
      changed = true;
    }
  });
  return changed;
}

/** 旧版平铺素材（assets/<id>.png、assets/thumbs/<id>.jpg）迁移到分桶目录；只挪 userData/assets 内的文件，外部原处文件不动 */
export function migrateAssetLayout() {
  if (!paths || !db || !Array.isArray(db.assets)) return false;
  let changed = false;
  const assetsRoot = path.resolve(paths.assets);
  const underAssets = (p) => {
    const rel = path.relative(assetsRoot, path.resolve(p));
    return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
  };
  const moveInto = (from, to) => {
    try {
      if (!from || !to) return false;
      const a = path.resolve(from), b = path.resolve(to);
      if (a === b || !underAssets(a)) return false;
      if (!fs.existsSync(a)) return false;
      fs.mkdirSync(path.dirname(b), { recursive: true });
      if (!fs.existsSync(b)) {
        try { fs.renameSync(a, b); }
        catch (_) { fs.copyFileSync(a, b); try { fs.unlinkSync(a); } catch (_) {} }
      } else {
        try { fs.unlinkSync(a); } catch (_) {} // 新位置已有同图，清掉旧副本
      }
      return true;
    } catch (_) { return false; }
  };
  db.assets.forEach((a) => {
    if (!a || typeof a.id !== 'string' || !a.id) return;
    const oldFile = typeof a.file === 'string' ? a.file : '';
    const oldThumb = typeof a.thumb === 'string' ? a.thumb : '';
    const ext = path.extname(oldFile || a.name || '') || '.png';
    const wantFile = assetFilePath(a.id, ext);
    const wantThumb = assetThumbPath(a.id);
    if (oldFile && path.resolve(oldFile) !== path.resolve(wantFile)) moveInto(oldFile, wantFile);
    const thumbWasFile = !!oldFile && !!oldThumb && path.resolve(oldThumb) === path.resolve(oldFile);
    if (!thumbWasFile && oldThumb && path.resolve(oldThumb) !== path.resolve(wantThumb)) moveInto(oldThumb, wantThumb);
    if (fs.existsSync(wantFile)) {
      if (a.file !== wantFile) { a.file = wantFile; changed = true; }
      let nextThumb = a.thumb;
      if (fs.existsSync(wantThumb)) nextThumb = wantThumb;
      else if (thumbWasFile) nextThumb = wantFile;
      if (a.thumb !== nextThumb) { a.thumb = nextThumb; changed = true; }
    } else if (oldThumb && fs.existsSync(wantThumb)) {
      // 极旧数据：file 路径失效但缩略图还在，至少把缩略图路径修到新位置
      if (a.thumb !== wantThumb) { a.thumb = wantThumb; changed = true; }
    }
  });
  return changed;
}

/** 种子素材补文件；返回是否改动（不写盘） */
export function ensureSeedAssets() {
  if (!fs.existsSync(SEED_DIR)) return false;
  let changed = false;
  db.assets.forEach((a) => {
    const base = SEED_FILES[a.id];
    if (!base) return;
    const srcFile = path.join(SEED_DIR, base + '.png');
    const srcThumb = path.join(SEED_DIR, 'thumbs', base + '.jpg');
    const file = assetFilePath(a.id, '.png');
    const thumb = assetThumbPath(a.id);
    try {
      if (!fs.existsSync(file) && fs.existsSync(srcFile)) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.copyFileSync(srcFile, file);
        changed = true;
      }
      if (!fs.existsSync(thumb) && fs.existsSync(srcThumb)) {
        fs.mkdirSync(path.dirname(thumb), { recursive: true });
        fs.copyFileSync(srcThumb, thumb);
        changed = true;
      }
    } catch (_) { /* 单个种子文件失败不影响整体启动 */ }
    if (a.file !== file && fs.existsSync(file)) { a.file = file; changed = true; }
    if (a.thumb !== thumb && fs.existsSync(thumb)) { a.thumb = thumb; changed = true; }
  });
  return changed;
}

/** 原子写盘：写临时文件 → 同目录原子重命名覆盖；失败自动重试，仍失败就抛错（绝不再降级为截断式直写，
 *  否则目标文件可能被写坏一半，连旧内容都保不住；调用方会保留脏标记与旧索引，下次重试）
 *  临时文件名带 pid + 递增序号 + 随机串：避免不同写入（或上次崩溃残留的 .tmp）互相覆盖 */
export function writeFileAtomic(target, content) {
  const tmp = `${target}.${process.pid}.${__set_atomicTmpSeq(atomicTmpSeq + 1)}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    fs.writeFileSync(tmp, content, 'utf8');
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    throw e;
  }
  let lastErr = null;
  for (let i = 0; i < 3; i++) {
    try { fs.renameSync(tmp, target); return; } catch (e) { lastErr = e; /* 杀软/索引占用时重试 */ }
  }
  try { fs.unlinkSync(tmp); } catch (_) {}
  throw lastErr || new Error('atomic rename failed: ' + target);
}

/* ================= v0.3.0 库结构 v5：素材包文件夹 / 文件夹 ID 登记表 / 清单 / 回收站已删标记 ================= */
export function markLineDirty(lineId) { if (typeof lineId === 'string' && lineId) dirtyPacks.add(lineId); }
export function markTrashDirty(trashId) { if (typeof trashId === 'string' && trashId) dirtyTrash.add(trashId); }
/** 包目录名：正常 id 直接用；万一遇到奇怪 id 用哈希兜底，避免路径穿越 / 非法字符 */
export function packDirOf(lineId) {
  const id = String(lineId || '');
  if (/^[A-Za-z0-9_-]{1,80}$/.test(id)) return id;
  return 'x_' + crypto.createHash('sha1').update(id).digest('hex').slice(0, 16);
}
export function folderIdHash(name) {
  return 'f_' + crypto.createHash('sha1').update(String(name)).digest('hex').slice(0, 8);
}
/** 文件夹显示名 → 稳定 ID（「未分类」与空 = null）；新名字自动登记 */
export function folderIdFor(name) {
  const n = normalizeFolder(name);
  if (!n || n === UNCLASSIFIED) return null;
  let f = folderReg.find((x) => x.name === n);
  if (!f) {
    let id = folderIdHash(n);
    let k = 1;
    while (folderReg.some((x) => x.id === id)) { k++; id = folderIdHash(n + '#' + k); }
    f = { id, name: n };
    folderReg.push(f);
  }
  return f.id;
}
export function folderNameFor(id) {
  if (!id) return UNCLASSIFIED;
  const f = folderReg.find((x) => x.id === id);
  return f ? f.name : '';
}
/** 让登记表与当前文件夹名对齐：保留已有 ID（改名不换 ID），删掉不再存在的，补齐新出现的 */
export function folderRegSync() {
  if (!db) return;
  const alive = [];
  const addAlive = (n) => {
    const x = normalizeFolder(n);
    if (x && x !== UNCLASSIFIED && !alive.includes(x)) alive.push(x);
  };
  (db.folders || []).forEach(addAlive);
  (db.lines || []).forEach((l) => { if (l) addAlive(l.folder); });
  (db.inbox || []).forEach((it) => { if (it && !it.done) addAlive(it.folder); });
  // 先按 id 去重、再按名字去重
  const seenId = new Set(), seenName = new Set(), kept = [];
  folderReg.forEach((f) => {
    if (!f || typeof f.id !== 'string' || !f.id || typeof f.name !== 'string') return;
    const name = normalizeFolder(f.name);
    if (!name || !alive.includes(name) || seenId.has(f.id) || seenName.has(name)) return;
    seenId.add(f.id); seenName.add(name);
    kept.push({ id: f.id, name });
  });
  __set_folderReg(kept);
  alive.forEach((name) => {
    if (!seenName.has(name)) folderIdFor(name);
  });
}
/* -------- 素材包文档（pack.json 内容，也是单包自描述档案） -------- */
export function roundAssetIdsOf(r) {
  const ids = [];
  const s = (r && r.slots) || {};
  const push = (id) => { if (id && !ids.includes(id)) ids.push(id); };
  (Array.isArray(s.outputs) ? s.outputs : []).forEach(push); push(s.output);
  push(s.product);
  (Array.isArray(s.refs) ? s.refs : []).forEach(push); push(s.ref);
  return ids;
}
export function packAssetsOfRounds(rounds) {
  const ids = [];
  (rounds || []).forEach((r) => roundAssetIdsOf(r).forEach((id) => { if (!ids.includes(id)) ids.push(id); }));
  return ids;
}
export function buildPackDoc(line, rounds, extra) {
  const src = Object.assign({}, line);
  delete src.folder;
  delete src.folderId;
  const rs = Array.isArray(rounds) ? rounds : [];
  const doc = {
    format: PACK_FORMAT, version: LIB_VERSION,
    id: line.id,
    title: typeof src.title === 'string' ? src.title : '',
    folderId: folderIdFor(line.folder),
    tags: Array.isArray(src.tags) ? src.tags.slice() : [],
    vars: src.vars && typeof src.vars === 'object' && !Array.isArray(src.vars) ? src.vars : {},
    starred: !!src.starred,
    uses: Number(src.uses) || 0,
    adopt: Number(src.adopt) || 0,
    rating: Number(src.rating) || 0,
    created_at: Number(src.created_at) || 0,
    updated_at: Number(src.updated_at) || 0,
    assets: packAssetsOfRounds(rs).filter((id) => !isSeedAsset(id)), // 包目录里实际带上的用户图（内置示例图双方自带，不入包）
    rounds: rs,
  };
  // 未知 / 旧字段原样保留，避免升级丢字段
  Object.keys(src).forEach((k) => { if (!(k in doc)) doc[k] = src[k]; });
  if (extra) Object.assign(doc, extra);
  return doc;
}
export function buildTrashPackDoc(t) {
  return buildPackDoc(t.line, t.rounds || [], { trashId: t.id, deleted_at: t.deleted_at });
}
export function indexLineSummary(line, doc) {
  return {
    id: line.id, title: doc.title, folderId: doc.folderId, tags: doc.tags.slice(),
    starred: doc.starred, uses: doc.uses, adopt: doc.adopt, rating: doc.rating,
    created_at: doc.created_at, updated_at: doc.updated_at,
    rounds: (doc.rounds || []).length, assets: (doc.assets || []).length,
  };
}
/** 把包用到的原图 / 缩略图镜像进包目录：同盘硬链接（不占双份空间），失败退化复制；多余链接顺手清掉 */
export function syncPackImages(dir, assetIds) {
  const wanted = new Map(); // 'images'|'thumbs' → Map<文件名, 源路径>
  const wantImg = new Map(), wantTh = new Map();
  (Array.isArray(assetIds) ? assetIds : []).forEach((id) => {
    if (isSeedAsset(id)) return; // 内置示例图双方自带，不入包（与同步包一致）
    const a = getAssetRaw(id);
    if (!a || typeof a.file !== 'string' || !a.file) return;
    try {
      if (fs.existsSync(a.file)) wantImg.set(id + normExt(path.extname(a.file)), a.file);
      if (a.thumb && a.thumb !== a.file && fs.existsSync(a.thumb)) wantTh.set(id + '.jpg', a.thumb);
    } catch (_) {}
  });
  wanted.set('images', wantImg); wanted.set('thumbs', wantTh);
  wanted.forEach((want, sub) => {
    const sd = path.join(dir, sub);
    if (!want.size) {
      // v0.3.2 修复：原来用 rmdirSync，目录里若还留着已移除素材的旧图（非空）会删不掉而被静默忽略。
      // 这里只删包目录内部的 images / thumbs 子目录，路径由 writePackDir 固定，安全。
      try { if (fs.existsSync(sd)) fs.rmSync(sd, { recursive: true, force: true }); } catch (_) {}
      return;
    }
    fs.mkdirSync(sd, { recursive: true });
    want.forEach((src, name) => {
      const dst = path.join(sd, name);
      if (fs.existsSync(dst)) return;
      try { fs.linkSync(src, dst); } catch (_) {
        try { fs.copyFileSync(src, dst); } catch (_) {}
      }
    });
    try {
      fs.readdirSync(sd).forEach((name) => {
        if (want.has(name)) return;
        try { fs.unlinkSync(path.join(sd, name)); } catch (_) {}
      });
    } catch (_) {}
  });
}
export function writePackDir(dir, doc) {
  fs.mkdirSync(dir, { recursive: true });
  writeFileAtomic(path.join(dir, 'pack.json'), JSON.stringify(doc));
  try { syncPackImages(dir, doc.assets || []); } catch (e) { console.warn('[pv] pack images sync failed:', e && e.message); }
}
export function cleanupPackDirs(dir, keep) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
  ents.forEach((ent) => {
    if (!ent.isDirectory() || keep.has(ent.name)) return;
    try { fs.rmSync(path.join(dir, ent.name), { recursive: true, force: true }); } catch (_) {}
  });
}
export function isIndexDoc(x) {
  return !!x && typeof x === 'object' && !Array.isArray(x) && x.format === INDEX_FORMAT && Array.isArray(x.lines);
}
export function packDocToLine(pack, fallbackEntry) {
  const line = {};
  Object.keys(pack || {}).forEach((k) => {
    if (['format', 'version', 'folderId', 'rounds', 'assets', 'deleted_at', 'trashId'].includes(k)) return;
    line[k] = pack[k];
  });
  if (typeof line.id !== 'string' || !line.id) line.id = fallbackEntry && fallbackEntry.id;
  const fname = folderNameFor(pack && pack.folderId) || (fallbackEntry && folderNameFor(fallbackEntry.folderId));
  line.folder = fname || UNCLASSIFIED;
  if (typeof line.title !== 'string') line.title = line.title == null ? '' : String(line.title);
  if (!Array.isArray(line.tags)) line.tags = [];
  if (!line.vars || typeof line.vars !== 'object' || Array.isArray(line.vars)) line.vars = {};
  return line;
}
/** 读 v5 索引 + 各包 pack.json，还原成内存整库（对外接口 / 界面完全不变） */
export function loadIndexDoc(idx) {
  __set_folderReg([]);
  (Array.isArray(idx.folders) ? idx.folders : []).forEach((f) => {
    if (!f || typeof f.id !== 'string' || !f.id || typeof f.name !== 'string') return;
    const name = normalizeFolder(f.name);
    if (!name || name === UNCLASSIFIED) return;
    if (folderReg.some((x) => x.id === f.id || x.name === name)) return;
    folderReg.push({ id: f.id, name });
  });
  const dbx = {
    version: DB_VERSION,
    lines: [], rounds: [],
    assets: Array.isArray(idx.assets) ? idx.assets : [],
    inbox: Array.isArray(idx.inbox) ? idx.inbox : [],
    shares: Array.isArray(idx.shares) ? idx.shares : [],
    trash: [],
    tagIndex: Array.isArray(idx.tagIndex) ? idx.tagIndex.slice() : [],
    folders: folderReg.map((f) => f.name),
  };
  const usedRoundIds = new Set();
  (Array.isArray(idx.lines) ? idx.lines : []).forEach((e) => {
    if (!e || typeof e.id !== 'string' || !e.id) return;
    let pack = null;
    try {
      const pf = path.join(paths.packs, packDirOf(e.id), 'pack.json');
      pack = JSON.parse(fs.readFileSync(pf, 'utf8'));
    } catch (_) { pack = null; }
    let line, rounds = [];
    if (pack && pack.format === PACK_FORMAT && pack.id === e.id && Array.isArray(pack.rounds)) {
      line = packDocToLine(pack, e);
      rounds = pack.rounds;
    } else {
      // v0.5.0 包文件缺失 / 损坏：只用索引摘要兜底保住列表，绝不标记重写（不再拿空壳覆盖原包）
      damagedPacks.add(e.id);
      if (!damagedPackSummaries.has(e.id)) damagedPackSummaries.set(e.id, Object.assign({}, e));
      line = packDocToLine({
        id: e.id, title: e.title, folderId: e.folderId, tags: e.tags, vars: {},
        starred: e.starred, uses: e.uses, adopt: e.adopt, rating: e.rating,
        created_at: e.created_at, updated_at: e.updated_at,
      }, e);
    }
    dbx.lines.push(line);
    rounds.forEach((r) => {
      if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id || r.line_id !== line.id) return;
      if (usedRoundIds.has(r.id)) return;
      usedRoundIds.add(r.id);
      dbx.rounds.push(r);
    });
  });
  const trashIds = new Set();
  (Array.isArray(idx.trash) ? idx.trash : []).forEach((t) => {
    if (!t || typeof t.lineId !== 'string' || !t.lineId) return;
    let pack = null;
    try {
      const pf = path.join(paths.trashPacks, packDirOf(t.lineId), 'pack.json');
      pack = JSON.parse(fs.readFileSync(pf, 'utf8'));
    } catch (_) { pack = null; }
    if (!pack || pack.format !== PACK_FORMAT || !Array.isArray(pack.rounds)) {
      // 回收站包读不出：索引条目原样保留、包目录不清理，等用户/备份恢复
      damagedTrashRaw.push(Object.assign({}, t));
      return;
    }
    const line = packDocToLine(pack, { id: t.lineId });
    const item = {
      id: typeof t.id === 'string' && t.id ? t.id : ('t_' + t.lineId),
      deleted_at: Number(t.deleted_at) || Number(pack.deleted_at) || 0,
      line, rounds: pack.rounds.filter((r) => r && typeof r === 'object' && typeof r.id === 'string' && r.id),
      shares: Array.isArray(t.shares) ? t.shares : [],
    };
    if (!trashIds.has(item.id)) { trashIds.add(item.id); dbx.trash.push(item); }
  });
  return dbx;
}

export function persist() {
  if (!db || !paths) return { ok: false, error: '数据库尚未初始化', failedPacks: [], failedTrash: [], damaged: [], seq: persistSeq };
  folderRegSync();
  const indexLines = [];
  const activeDirs = new Set();
  const failedPacks = new Set();
  const skippedDamaged = [];
  // v0.3.7 性能：先把轮次按主线分组一次（O(n log n)），避免每条主线都全表 filter + sort（O(n²)）
  const roundsByLine = new Map();
  db.rounds.forEach((r) => {
    if (!r || typeof r.line_id !== 'string' || !r.line_id) return;
    let arr = roundsByLine.get(r.line_id);
    if (!arr) { arr = []; roundsByLine.set(r.line_id, arr); }
    arr.push(r);
  });
  roundsByLine.forEach((arr) => { if (arr.length > 1) arr.sort((a, b) => a.n - b.n); });
  db.lines.forEach((line) => {
    if (!line || typeof line.id !== 'string' || !line.id) return;
    const dirName = packDirOf(line.id);
    activeDirs.add(dirName);
    if (damagedPacks.has(line.id)) {
      // 损坏/缺失的包：不重写 pack.json，索引里沿用原摘要，等文件修复或从备份恢复
      skippedDamaged.push(line.id);
      const old = damagedPackSummaries.get(line.id);
      if (old) indexLines.push(Object.assign({}, old));
      return;
    }
    const doc = buildPackDoc(line, roundsByLine.get(line.id) || []);
    indexLines.push(indexLineSummary(line, doc));
    if (dirtyAllPacks || dirtyPacks.has(line.id)) {
      try {
        writePackDir(path.join(paths.packs, dirName), doc);
      } catch (e) {
        console.error('[pv] pack write failed', line.id, e && e.message);
        failedPacks.add(line.id);
      }
    }
  });
  const trashIndex = [];
  const trashDirs = new Set();
  const failedTrash = new Set();
  db.trash.forEach((t) => {
    if (!t || !t.line || typeof t.line.id !== 'string' || !t.line.id) return;
    const dirName = packDirOf(t.line.id);
    trashDirs.add(dirName);
    trashIndex.push({ id: t.id, lineId: t.line.id, deleted_at: t.deleted_at, shares: Array.isArray(t.shares) ? t.shares : [] });
    if (dirtyAllTrash || dirtyTrash.has(t.id)) {
      try {
        writePackDir(path.join(paths.trashPacks, dirName), buildTrashPackDoc(t));
      } catch (e) {
        console.error('[pv] trash pack write failed', t.id, e && e.message);
        failedTrash.add(t.id);
      }
    }
  });
  // 读不出的回收站条目在索引里原样保留（不能让其它写入顺手把它们从总账里抹掉）
  damagedTrashRaw.forEach((t) => { if (!trashIndex.some((x) => x.id === t.id)) trashIndex.push(Object.assign({}, t)); });
  // 这些条目的包目录同样不能被 cleanupPackDirs 当成「没人要的孤儿」删掉
  damagedTrashRaw.forEach((t) => { if (t && typeof t.lineId === 'string' && t.lineId) trashDirs.add(packDirOf(t.lineId)); });
  // 1) 包里只留自己的东西：索引（总账）最后写；索引是瘦身版，不含 rounds / 正文
  // v0.5.0：任何包没写成功 → 不写索引、不写清单、不清理目录、不清脏标记（下次写操作重试）。
  const bumpAndSave = (result) => {
    (__set_persistSeq(persistSeq + 1) - 1);
    __set_lastPersistResult(Object.assign({ seq: persistSeq }, result));
    return lastPersistResult;
  };
  if (failedPacks.size || failedTrash.size) {
    failedPacks.forEach((id) => dirtyPacks.add(id));
    failedTrash.forEach((id) => dirtyTrash.add(id));
    const error = '素材包写入失败，索引未更新（改动仍在内存，稍后会重试）';
    console.error('[pv] persist aborted: pack write failed', Array.from(failedPacks), Array.from(failedTrash));
    return bumpAndSave({ ok: false, error, failedPacks: Array.from(failedPacks), failedTrash: Array.from(failedTrash), damaged: skippedDamaged.slice() });
  }
  const idx = {
    format: INDEX_FORMAT, version: DB_VERSION, updatedAt: now(),
    folders: folderReg.map((f) => ({ id: f.id, name: f.name })),
    tagIndex: Array.isArray(db.tagIndex) ? db.tagIndex.slice() : [],
    lines: indexLines,
    assets: db.assets,
    inbox: db.inbox,
    shares: db.shares,
    trash: trashIndex,
  };
  try {
    writeFileAtomic(paths.db, JSON.stringify(idx));
  } catch (e) {
    const error = '索引文件写入失败：' + ((e && e.message) || e);
    console.error('[pv] persist failed: index write', e && e.message);
    return bumpAndSave({ ok: false, error, failedPacks: [], failedTrash: [], damaged: skippedDamaged.slice() });
  }
  // v0.3.11 数据保险：每次写盘后检查一次每日快照（当天已有则只做「保留最近 7 份」的清理，读一个 7 行的小目录，开销可忽略）
  try { dailyBackup(); } catch (_) {}
  // 2) 轻量清单：给同步 / 工具快速看每个包有没有变
  const manifest = {
    format: MANIFEST_FORMAT, version: LIB_VERSION, updatedAt: idx.updatedAt,
    folders: idx.folders,
    packs: indexLines.map((e) => ({
      id: e.id, title: e.title, folderId: e.folderId, updatedAt: e.updated_at,
      rounds: e.rounds, assets: e.assets, pack: 'packs/' + packDirOf(e.id) + '/pack.json',
    })),
    trash: trashIndex.map((t) => ({ lineId: t.lineId, deletedAt: t.deleted_at, pack: 'trash/' + packDirOf(t.lineId) + '/pack.json' })),
  };
  const mj = JSON.stringify(manifest);
  if (mj !== manifestCache) {
    try { writeFileAtomic(paths.manifest, mj); __set_manifestCache(mj); } catch (_) {}
  }
  // 3) 清理：仅当索引已成功落盘才清理；删掉的包 / 已恢复的回收站包 / 彻底删除的回收站包，对应目录一并移除
  cleanupPackDirs(paths.packs, activeDirs);
  cleanupPackDirs(paths.trashPacks, trashDirs);
  // 成功的清掉脏标记；损坏的包保留脏标记（等修复后重写）
  dirtyPacks.clear();
  skippedDamaged.forEach((id) => dirtyPacks.add(id));
  __set_dirtyAllPacks(false);
  dirtyTrash.clear();
  damagedTrashRaw.forEach((t) => { if (t && t.id) dirtyTrash.add(t.id); });
  __set_dirtyAllTrash(false);
  return bumpAndSave({ ok: true, error: '', failedPacks: [], failedTrash: [], damaged: skippedDamaged.slice() });
}
