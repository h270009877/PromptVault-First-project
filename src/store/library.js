// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 本地存储 · library.js
 * 素材库读取与入库：种子数据、publicDB()、图片/剪贴板导入、Inbox 草稿。
 * v0.7.2 起由 src/store.js 按职责拆出的原生 ES Module（无需打包器）；由 CJS 门面通过 require(esm) 加载。
 * 跨模块只读引用走 ESM live binding；可变运行态集中在 state.js，通过其 __set_* 函数受控回写。
 */
import { __set_assetSetCache, assetSetCache, db, paths, startupNotice } from './state.js';
import { DAY, DB_VERSION, DEFAULT_FOLDERS, MAX_ASSET_BYTES, MAX_INBOX_OUT, MAX_INBOX_POOL, SEED_FILES, clipboard, crypto, diff, fs, hasOwn, isSafeKey, nativeImage, now, path, pathToFileURL, safeModel, uid } from './base.js';
import { assetFilePath, assetThumbPath, normExt, persist, writeFileAtomic } from './persistence.js';
import { cleanExtraFiles, cleanExtraText, cleanSourceUrl, cleanTags } from './catalog.js';
import { cleanupOrphanFiles } from './rounds.js';

/* ---------------- 种子数据 ---------------- */
export function deriveAr(paramsText) {
  const m = String(paramsText || '').match(/--ar\s+([\d:]+)/) || String(paramsText || '').match(/比例\s*[:：]?\s*([\d:]+)/);
  return m ? m[1] : '3:4';
}

export function buildSeed() {
  const t = now();
  const assets = Object.keys(SEED_FILES).map((id) => ({
    id, name: SEED_FILES[id] + '.png', file: '', thumb: '', w: 1728, h: 2368, source: 'seed', created_at: t,
  }));

  const seedLines = [
    {
      id: 'l_kettle', title: '不锈钢电水壶 · 暖光厨房', folder: '家电 · 主图',
      tags: ['不锈钢质感', '暖光', '高转化'], starred: true, uses: 12, adopt: 83, rating: 4.8,
      vars: { '产品': '不锈钢电水壶 1.7L', '台面': '浅色岩板台面', '光感': '清晨侧逆暖光' },
      rounds: [
        {
          model: 'mj', note: '首版：白底初稿，氛围偏弱', seed: 2777, daysAgo: 12, verdict: 'down',
          paramsText: '--ar 3:4 --v 6.1 --seed 2777 --no text, watermark',
          pos: '{{产品}} 置于 {{台面}}，{{光感}}，不锈钢电水壶，产品图',
          neg: '水印，文字，变形',
          slots: { ref: null, product: null, output: 'a_kettle_v1' },
        },
        {
          model: 'mj', note: '改侧逆光、加蒸汽、强调拉丝质感', seed: 2841, daysAgo: 2, status: 'final', verdict: 'up',
          paramsText: '--ar 3:4 --stylize 250 --v 7 --seed 2841 --no text, watermark',
          pos: '{{产品}} 置于 {{台面}} 上，{{光感}}，不锈钢机身呈现细腻拉丝纹理与高光过渡，壶嘴有轻微蒸汽，浅景深，商业产品摄影，8k，极致细节',
          neg: '塑料感，变形，文字，水印，杂乱背景，过曝，低清晰度',
          slots: { ref: null, product: null, output: 'a_kettle_v2' },
        },
      ],
    },
    {
      id: 'l_airfryer', title: '空气炸锅 · 墨绿静物', folder: '家电 · 主图',
      tags: ['暗调', '哑光黑', '场景感'], starred: false, uses: 9, adopt: 78, rating: 4.6,
      vars: { '产品': '哑光黑空气炸锅 5L', '台面': '胡桃木台面', '光感': '左侧暖色轮廓光' },
      rounds: [
        {
          model: 'jimeng', note: '首版：正面平视，光线偏平', seed: 8801, daysAgo: 11,
          paramsText: '比例 3:4 · 精细度 中 · 风格强度 低 · seed 8801',
          pos: '{{产品}} 放在 {{台面}}，{{光感}}，空气炸锅，墨绿背景，静物摄影',
          neg: '过曝，文字，水印，畸变',
          slots: { ref: null, product: null, output: null },
        },
        {
          model: 'jimeng', note: '压暗背景、抽屉半开露出薯条、加高级质感', seed: 8842, daysAgo: 2, status: 'final', verdict: 'up',
          paramsText: '比例 3:4 · 精细度 高 · 风格强度 中 · seed 8842',
          pos: '{{产品}} 静置于 {{台面}}，{{光感}}，哑光黑机身，墨绿色背景，抽屉半开露出金黄薯条一角，商业静物摄影，高级质感，细节锐利',
          neg: '过曝，塑料反光，文字，logo，水印，脏污，畸变',
          slots: { ref: null, product: null, output: 'a_airfryer' },
        },
      ],
    },
    {
      id: 'l_coffee', title: '意式咖啡机 · 晨光吧台', folder: '家电 · 主图',
      tags: ['奶油风', '暖光', '高转化'], starred: false, uses: 6, adopt: 67, rating: 4.5,
      vars: { '产品': '意式半自动咖啡机', '台面': '米白石材吧台', '光感': '右侧清晨柔光' },
      rounds: [
        {
          model: 'gpt', note: '首版：机位偏低，杯体偏小', seed: 7640, daysAgo: 8,
          paramsText: '比例 3:4 · seed 7640',
          pos: '{{产品}} 置于 {{台面}}，{{光感}}，奶油色墙面，咖啡流入白瓷杯，产品摄影',
          neg: '杂乱，过曝，文字，水印，变形',
          slots: { ref: null, product: null, output: null },
        },
        {
          model: 'gpt', note: '换 35mm 机位，奶油色墙面更干净', seed: 7719, daysAgo: 3, status: 'final', verdict: 'up',
          paramsText: '比例 3:4 · seed 7719',
          pos: '{{产品}} 置于 {{台面}}，{{光感}}，奶油色墙面，机身金属与哑光黑拼接，浓缩咖啡流入白瓷杯，蒸汽轻盈，浅景深，杂志感产品摄影',
          neg: '杂乱，过曝，文字，水印，多余手指，变形',
          slots: { ref: null, product: null, output: 'a_coffee' },
        },
      ],
    },
    {
      id: 'l_lamp', title: '氛围台灯 · 深夜书房', folder: '家电 · 场景图',
      tags: ['暗调', '暖光', '高转化'], starred: true, uses: 15, adopt: 88, rating: 4.9,
      vars: { '产品': '胡桃木底座氛围台灯', '台面': '深色实木书桌', '光感': '2700K 暖黄灯晕' },
      rounds: [
        {
          model: 'jimeng', note: '首版：纯暗背景，仅台灯发光', seed: 8960, daysAgo: 7,
          paramsText: '比例 3:4 · 精细度 中 · 风格强度 中 · seed 8960',
          pos: '{{产品}} 在 {{台面}} 上点亮，{{光感}}，深夜书房，暖黄光晕，场景摄影',
          neg: '过曝，死黑，文字，水印',
          slots: { ref: null, product: null, output: null },
        },
        {
          model: 'jimeng', note: '光晕收敛，桌面加书与瓷杯，氛围更聚焦', seed: 9017, daysAgo: 1, status: 'final', verdict: 'up',
          paramsText: '比例 3:4 · 精细度 高 · 风格强度 高 · seed 9017',
          pos: '{{产品}} 在 {{台面}} 上点亮，{{光感}}，深夜书房，暖黄光晕铺开，桌面有书与瓷杯，静谧氛围，电影感布光，商业场景摄影',
          neg: '过曝，死黑，文字，水印，杂乱，畸变',
          slots: { ref: null, product: null, output: 'a_lamp' },
        },
      ],
    },
    {
      id: 'l_blender', title: '破壁料理机 · 冷调玻璃感', folder: '小家电 · 白底',
      tags: ['冷调', '通透感'], starred: false, uses: 2, adopt: 50, rating: 3.9,
      vars: { '产品': '破壁料理机 1.5L', '台面': '冷白岩板台面', '光感': '左侧冷调柔光' },
      rounds: [
        {
          model: 'liblib', note: '首版草稿：冷调玻璃质感，待定风格', seed: 5510, daysAgo: 1,
          paramsText: 'steps 32 · CFG 6.5 · sampler DPM++ 2M Karras · 1536×2048 · seed 5510',
          pos: '{{产品}} 置于 {{台面}}，{{光感}}，冷调灰蓝背景，透明杯体折射，橙黄色果汁，杯壁凝露，清爽通透，商业产品摄影',
          neg: '指纹，气泡，文字，水印，过暗，变形',
          slots: { ref: null, product: null, output: 'a_blender' },
        },
      ],
    },
  ];

  const lines = [];
  const rounds = [];
  seedLines.forEach((L) => {
    const { rounds: rs, ...lineRest } = L;
    lines.push({ ...lineRest, created_at: t, updated_at: t });
    let prev = null;
    rs.forEach((r, idx) => {
      const n = idx + 1;
      const slot = { ref: r.slots.ref || null, product: r.slots.product || null, output: r.slots.output || null };
      const round = {
        id: `r_${L.id}_${n}`, line_id: L.id, n, parent_id: prev ? prev.id : null,
        kind: 'base', status: r.status || 'draft', verdict: r.verdict || null,
        model: r.model, paramsText: r.paramsText, seed: r.seed, ar: deriveAr(r.paramsText),
        note: r.note, pos: r.pos, neg: r.neg,
        slots: {
          ref: slot.ref, refs: slot.ref ? [slot.ref] : [],
          product: slot.product,
          output: slot.output, outputs: slot.output ? [slot.output] : [],
        },
        created_at: t - r.daysAgo * DAY, diff: null,
      };
      if (prev) round.diff = diff.computeDiff(prev, round);
      rounds.push(round);
      prev = round;
    });
  });

  const inbox = [
    {
      id: 'ib_seed_1', title: '复古烤面包机 · 陶土色',
      raw: '{{产品}} 置于 {{台面}}，{{光感}}，陶土色背景，两片吐司刚好弹出，复古铬合金质感，暖调生活场景，商业产品摄影，细节丰富',
      neg: '过曝，文字，水印，杂乱，变形，低清晰度',
      model: 'mj', folder: '家电 · 场景图', assetIds: [], assetId: null, outputIds: [], createdAt: t - 3 * 3600000, done: false,
    },
    {
      id: 'ib_seed_2', title: '手持挂烫机 · 白底主图',
      raw: '{{产品}} 平铺于纯白背景，柔和顶光，金属面板高光克制，蒸汽轻盈，电商白底主图，干净通透，细节锐利',
      neg: '阴影过重，水印，文字，变形',
      model: 'jimeng', folder: '小家电 · 白底', assetIds: [], assetId: null, outputIds: [], createdAt: t - 26 * 3600000, done: false,
    },
  ];

  return { version: DB_VERSION, lines, rounds, assets, inbox, shares: [], trash: [], folders: DEFAULT_FOLDERS.slice() };
}

/* ---------------- 对外：读取 ---------------- */
export function fileUrl(p) {
  try { return p ? pathToFileURL(p).href : ''; } catch (_) { return ''; }
}

export function publicDB() {
  return {
    lines: db.lines,
    rounds: db.rounds,
    inbox: db.inbox.filter((i) => !i.done),
    assets: db.assets.map((a) => ({
      id: a.id, name: a.name, w: a.w, h: a.h, source: a.source,
      created_at: a.created_at || 0,
      url: fileUrl(a.file),
      thumbUrl: fileUrl(a.thumb || a.file),
    })),
    shares: db.shares.map((s) => ({ token: s.token, roundId: s.roundId, title: s.snapshot.title, createdAt: s.createdAt })),
    trash: db.trash.map((t) => ({ id: t.id, deleted_at: t.deleted_at, line: t.line, rounds: t.rounds || [] })),
    folders: (db.folders || []).slice(),
    tagIndex: (db.tagIndex || []).slice(),
    paths: { root: paths.root, exports: paths.exports, backup: paths.backup },
    notice: startupNotice ? Object.assign({}, startupNotice) : null,
  };
}

export function getAssetRaw(id) {
  if (!id) return null;
  return assetCache().byId.get(id) || null;
}
/**
 * v0.2.24 素材索引缓存：同一份 assets 数组（引用 + 长度不变）只构建一次 Set / id 表 / hash 表。
 * 导入 / 改轮次槽位时每次都要判断「图在不在库里」，原来每次都整张表重建（或线性 find）。
 * 素材数组只有 push（长度变）、原位替换同 id 记录、或整体换新数组三种改法，按引用 + 长度失效是安全的。
 */
export function assetCache() {
  const arr = db.assets;
  if (assetSetCache.arr !== arr || assetSetCache.len !== arr.length) {
    const set = new Set(), byId = new Map(), byHash = new Map();
    arr.forEach((a) => {
      if (!a) return;
      if (a.id != null) set.add(a.id);
      if (typeof a.id === 'string' && !byId.has(a.id)) byId.set(a.id, a);
      if (typeof a.hash === 'string' && a.hash && !byHash.has(a.hash)) byHash.set(a.hash, a);
    });
    __set_assetSetCache({ arr, len: arr.length, set, byId, byHash });
  }
  return assetSetCache;
}
export function assetIdSet() { return assetCache().set; }
export function getRound(id) { return db.rounds.find((r) => r.id === id) || null; }
export function getLine(id) { return db.lines.find((l) => l.id === id) || null; }
export function lineRounds(lineId) {
  return db.rounds.filter((r) => r.line_id === lineId).sort((a, b) => a.n - b.n);
}
export function inboxPending() { return db.inbox.filter((i) => !i.done).length; }
export function touchLine(lineId) {
  const line = getLine(lineId);
  if (line) line.updated_at = now();
}

/* ---------------- 素材入库（复制进库） ---------------- */
export function makeThumb(file, thumbPath) {
  try {
    const img = nativeImage.createFromPath(file);
    if (img.isEmpty()) return null;
    const size = img.getSize();
    const t = img.resize({ width: Math.min(640, size.width), quality: 'good' });
    fs.mkdirSync(path.dirname(thumbPath), { recursive: true });
    fs.writeFileSync(thumbPath, t.toJPEG(84));
    return size;
  } catch (_) { return null; }
}

/**
 * 统一入库：直接从内存 Buffer 落盘（导入文件与剪贴板共用），同 hash 自动去重。
 * 返回 { asset, isNew }；不写 data.json（由调用方批量结束后统一 persist）
 */
export function storeBuffer(buf, ext, name) {
  if (!buf || !buf.length || buf.length > MAX_ASSET_BYTES) return null; // 统一入口兜底上限（同步包里的图也走这里）
  const cleanExt = normExt(ext);
  const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
  const id = 'a_' + hash;
  const exist = assetCache().byHash.get(hash) || null;

  if (exist && fs.existsSync(exist.file)) {
    // 原图还在；缩略图若缺失顺手补一张
    const th = assetThumbPath(id);
    if (!exist.thumb || !fs.existsSync(exist.thumb)) {
      const size = makeThumb(exist.file, th);
      if (size && fs.existsSync(th)) {
        exist.thumb = th;
        persist(); // 缩略图路径变了要落盘；素材本身早已存在，仍按非新增返回
      }
    }
    return { asset: exist, isNew: false };
  }

  const file = assetFilePath(id, cleanExt);
  const thumb = assetThumbPath(id);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(path.dirname(thumb), { recursive: true });
  writeFileAtomic(file, buf); // 原子写入 + 改名重试：避免杀软/索引占用时落下半截图片
  const size = makeThumb(file, thumb) || { width: 0, height: 0 };
  const hasThumb = fs.existsSync(thumb);
  const asset = {
    id, name: name || (exist && exist.name) || ('image' + cleanExt), file,
    thumb: hasThumb ? thumb : file, hash,
    w: size.width || (exist && exist.w) || 0, h: size.height || (exist && exist.h) || 0,
    source: (exist && exist.source) || 'import',
    created_at: (exist && exist.created_at) || now(), deleted_at: null,
  };
  const idx = db.assets.findIndex((a) => a.id === id);
  if (idx >= 0) db.assets[idx] = asset; else db.assets.push(asset);
  return { asset, isNew: true };
}

export function importAsset(srcPath, name) {
  try {
    const st = fs.statSync(srcPath);
    if (!st.isFile() || st.size <= 0 || st.size > MAX_ASSET_BYTES) return null;
    const buf = fs.readFileSync(srcPath);
    const ext = path.extname(srcPath) || '.png';
    const r = storeBuffer(buf, ext, name || path.basename(srcPath));
    if (!r) return null;
    if (r.isNew) persist();
    return r.asset;
  } catch (_) { return null; }
}

/**
 * 批量导入：逐张容错（坏文件 / 超大文件 / 非文件跳过），全部结束后只写盘一次。
 * limit：最多导入几张（图片池剩余格数）；超出的文件直接跳过、不复制进库，避免留下无引用的孤儿素材
 */
export function importAssets(srcPaths, limit) {
  const list = Array.isArray(srcPaths) ? srcPaths : [];
  const cap = limit == null ? Infinity : Math.max(0, Math.min(64, Math.floor(Number(limit)) || 0));
  const assets = [];
  let failed = 0;
  let skipped = 0;
  for (const fp of list) {
    if (assets.length >= cap) { skipped++; continue; }
    try {
      const st = fs.statSync(fp);
      if (!st.isFile() || st.size <= 0 || st.size > MAX_ASSET_BYTES) { failed++; continue; }
      const buf = fs.readFileSync(fp);
      if (!buf.length) { failed++; continue; }
      const ext = path.extname(fp) || '.png';
      const r = storeBuffer(buf, ext, path.basename(fp));
      if (r) assets.push(r.asset); else failed++;
    } catch (_) { failed++; }
  }
  if (assets.length) persist();
  return { assets, failed, skipped };
}

/**
 * 把系统剪贴板里的图片存进素材库。
 * v0.3.11 适配 Electron 45：clipboard.readImage() 已移除，cliboard.read() 返回 ClipboardItem[]（每个条目用 getType(mime) 取 Blob）；
 * 旧版 Electron（有 readImage）仍走旧路径，两边都兼容。改成了 async，调用方（main.js 的 IPC handle）需要 await。
 */
export async function importClipboardImage() {
  try {
    let png = null;
    if (typeof clipboard.read === 'function') {
      const items = (await clipboard.read()) || [];
      for (const it of items) {
        const types = (it && it.types) || [];
        const mime = types.find((t) => /^image\/png$/i.test(t)) || types.find((t) => /^image\//i.test(t));
        if (!mime) continue;
        const blob = await it.getType(mime);
        if (!blob) continue;
        if (/^image\/png$/i.test(mime)) {
          png = Buffer.from(await blob.arrayBuffer());
        } else {
          const img = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()));
          if (img && !img.isEmpty()) png = img.toPNG();
        }
        if (png && png.length) break;
      }
    } else if (typeof clipboard.readImage === 'function') {
      const img = clipboard.readImage();
      if (img && !img.isEmpty()) png = img.toPNG();
    }
    if (!png || !png.length || png.length > MAX_ASSET_BYTES) return null;
    const r = storeBuffer(png, '.png', '剪贴板图片.png');
    if (!r) return null;
    if (r.isNew) persist();
    return r.asset;
  } catch (_) { return null; }
}

export function dataUrlToImage(dataUrl) {
  const m = /^data:image\/(png|jpe?g|webp|gif|bmp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(dataUrl || ''));
  if (!m) return null;
  const mime = m[1].toLowerCase();
  const ext = mime === 'jpeg' || mime === 'jpg' ? '.jpg' : '.' + mime;
  let buf;
  try { buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64'); } catch (_) { return null; }
  if (!buf || !buf.length || buf.length > MAX_ASSET_BYTES) return null;
  return { buf, ext };
}

/**
 * v0.4.5 分组收集「录入词库」：把盒子池里暂存的剪贴板图片（dataURL）批量存进素材库。
 * 顺序与输入一一对应，失败位置返回 null（调用方按顺序拆到成品图池 / 附图片池）；同 hash 自动复用已有素材。
 * 只写一次 data.json；不直接写暂存 / 轮次，真正入库仍由快速捕获的「存入 Inbox」完成。
 */
export function importImageDataUrls(list) {
  // v0.4.6 图片池自动扩容后最多 64 + 64 = 128 张（每池 8 行 64 格）
  const arr = Array.isArray(list) ? list.slice(0, MAX_INBOX_OUT + MAX_INBOX_POOL) : [];
  const ids = [];
  let failed = 0, changed = false;
  arr.forEach((du, i) => {
    const p = dataUrlToImage(du);
    if (!p) { ids.push(null); failed++; return; }
    try {
      const r = storeBuffer(p.buf, p.ext, `分组收集-${i + 1}${p.ext}`);
      if (!r || !r.asset) { ids.push(null); failed++; return; }
      ids.push(r.asset.id);
      if (r.isNew) changed = true;
    } catch (_) { ids.push(null); failed++; }
  });
  if (changed) persist();
  return { ids, failed };
}

/* ---------------- Inbox ---------------- */
export function extractVars(text) {
  const out = {};
  String(text || '').replace(/\{\{\s*([^}]+?)\s*\}\}/g, (m, n) => {
    if (isSafeKey(n) && !hasOwn(out, n)) out[n] = '';
    return m;
  });
  return out;
}

/** 把提示词里出现的新变量登记到主线（只在 line.vars 里补空值，不覆盖已填内容） */
export function registerLineVars(line, ...texts) {
  if (!line) return;
  if (!line.vars || typeof line.vars !== 'object' || Array.isArray(line.vars)) line.vars = {};
  texts.forEach((t) => {
    Object.keys(extractVars(t)).forEach((k) => {
      if (!hasOwn(line.vars, k)) line.vars[k] = '';
    });
  });
}

export function defaultParams(model, seed) {
  switch (model) {
    case 'mj': return `--ar 3:4 --stylize 200 --v 7 --seed ${seed} --no text, watermark`;
    case 'jimeng': return `比例 3:4 · 精细度 中 · 风格强度 中 · seed ${seed}`;
    case 'liblib':
    case 'sd': return `steps 28 · CFG 7 · sampler DPM++ 2M Karras · 768×1024 · seed ${seed}`;
    case 'comfyui': return `steps 24 · CFG 7 · sampler euler · 768×1024 · seed ${seed}`;
    default: return `比例 3:4 · seed ${seed}`;
  }
}

/** 清洗去重：只保留库里存在、未重复的 id，最多 max 张 */
export function cleanIds(ids, max, assetSet) {
  const out = [];
  (Array.isArray(ids) ? ids : []).forEach((id) => {
    if (!id || out.includes(id) || !assetSet.has(id)) return;
    if (out.length < max) out.push(id);
  });
  return out;
}

export function addInbox(p) {
  if (!p || typeof p !== 'object') return publicDB();
  const raw = String(p.pos == null ? '' : p.pos).trim();
  if (!raw) return publicDB();
  const assetSet = assetIdSet();
  const ids = cleanIds(Array.isArray(p.assetIds) ? p.assetIds : (p.assetId ? [p.assetId] : []), MAX_INBOX_POOL, assetSet);
  const outIds = cleanIds(p.outputIds, MAX_INBOX_OUT, assetSet);
  db.inbox.unshift({
    id: uid('ib'), title: String(p.title == null ? '' : p.title).trim(), raw,
    neg: String(p.neg == null ? '' : p.neg).trim(),
    model: safeModel(p.model, 'jimeng'), folder: String(p.folder == null ? '' : p.folder).trim() || '未分类',
    assetIds: ids, assetId: ids[0] || null,
    outputIds: outIds, tags: cleanTags(p.tags),
    extraText: cleanExtraText(p.extraText), extraFiles: cleanExtraFiles(p.extraFiles),
    sourceUrl: cleanSourceUrl(p.sourceUrl),
    createdAt: now(), done: false,
  });
  persist();
  return publicDB();
}

export function inboxRemove(id) {
  const it = db.inbox.find((i) => i.id === id && !i.done);
  if (!it) return publicDB();
  it.done = true;
  it.removed = true;
  persist();
  cleanupOrphanFiles(); // 移除暂存后，它带的补充文件副本若无其他引用就清理掉
  return publicDB();
}

// 编辑一条待处理的暂存（不改 id / createdAt，不重复新增）；图片池重新按上限与素材库校验过滤
export function updateInbox(id, p) {
  const it = db.inbox.find((i) => i.id === id && !i.done);
  if (!it || !p) return publicDB();
  const raw = String(p.pos != null ? p.pos : it.raw || '').trim();
  if (!raw) return publicDB();
  const assetSet = assetIdSet();
  const ids = cleanIds(Array.isArray(p.assetIds) ? p.assetIds : (p.assetId ? [p.assetId] : []), MAX_INBOX_POOL, assetSet);
  const outIds = cleanIds(p.outputIds, MAX_INBOX_OUT, assetSet);
  it.title = String(p.title != null ? p.title : it.title || '').trim();
  it.raw = raw;
  it.neg = String(p.neg != null ? p.neg : it.neg || '').trim();
  it.model = safeModel(p.model, safeModel(it.model, 'jimeng'));
  it.folder = String(p.folder != null ? p.folder : it.folder || '').trim() || '未分类';
  it.assetIds = ids;
  it.assetId = ids[0] || null;
  it.outputIds = outIds;
  it.tags = p.tags != null ? cleanTags(p.tags) : cleanTags(it.tags || []);
  it.extraText = p.extraText != null ? cleanExtraText(p.extraText) : cleanExtraText(it.extraText || '');
  it.extraFiles = p.extraFiles != null ? cleanExtraFiles(p.extraFiles) : cleanExtraFiles(it.extraFiles || []);
  it.sourceUrl = p.sourceUrl != null ? cleanSourceUrl(p.sourceUrl) : cleanSourceUrl(it.sourceUrl || '');
  it.updatedAt = now();
  persist();
  return publicDB();
}
