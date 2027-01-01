// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 本地存储 · state.js — 运行时可变状态（模块级 live binding）
 * 由原 src/store.js 顶部散落的 let 声明集中迁移而来。ESM 的导入绑定只读，
 * 所有写入统一走下方 __set_* 函数（返回写入后的值，便于 ++x / x = y 这类表达式替换）。
 * 其它模块只 import 它们实际用到的那几个绑定，不产生运行时对象包装。
 */

export let db = null;
export let paths = null;
/* v0.3.0 库结构 v5 运行态：文件夹登记表（ID ↔ 显示名）、待重写的包 / 回收站包、清单缓存 */
export let folderReg = [];        // [{ id:'f_xxx', name:'家电 · 主图' }]
export let dirtyPacks = new Set();    // 需要重写 pack.json 的素材包 id
export let dirtyTrash = new Set();    // 需要重写回收站包（按 trash 条目 id）
export let dirtyAllPacks = false;     // 首次迁移 / 启动修正：全部重写
export let dirtyAllTrash = false;
export let manifestCache = '';
/* v0.5.0 数据保护运行态：损坏/缺失的包绝不当空壳覆盖写回，也不参与目录清理 */
export let damagedPacks = new Set();          // 启动时 pack.json 缺失/损坏的主线 id
export let damagedPackSummaries = new Map();  // 这些主线在索引里原本的摘要（原样写回，不丢记录）
export let damagedTrashRaw = [];              // 启动时读不出的回收站索引条目（原样保留在索引里）
export let lastPersistResult = { ok: true, error: '', failedPacks: [], failedTrash: [], damaged: [], seq: 0 };
export let persistSeq = 0;
/** v0.3.11 数据保险：最近一次启动的备份恢复提示（供界面提示用户） */
export let startupNotice = null;
/** 原子写盘 / 备份临时目录名用的递增序号 */
export let atomicTmpSeq = 0;
/** v0.2.24 素材索引缓存（按 assets 数组引用 + 长度失效） */
export let assetSetCache = { arr: null, len: -1, set: null, byId: null, byHash: null };
/** v0.7.1：本次运行里刚导入、还没保存进轮次 / 草稿的补充文件（弹窗里刚选完就点 ⤓ 下载 / ⤓ 全部下载时也能找到） */
export const pendingExtras = new Map();
/** v0.2.25 团队同步配置缓存与最近一次同步/收件结果缓存 */
export let syncCfg = null;
export let syncLast = null;

/* ---- 受控写入入口（函数声明提升，模块求值顺序无关） ---- */
/** @param {any} v @returns {any} */
export function __set_assetSetCache(v) { assetSetCache = v; return v; }
/** @param {any} v @returns {any} */
export function __set_atomicTmpSeq(v) { atomicTmpSeq = v; return v; }
/** @param {any} v @returns {any} */
export function __set_damagedPackSummaries(v) { damagedPackSummaries = v; return v; }
/** @param {any} v @returns {any} */
export function __set_damagedPacks(v) { damagedPacks = v; return v; }
/** @param {any} v @returns {any} */
export function __set_damagedTrashRaw(v) { damagedTrashRaw = v; return v; }
/** @param {any} v @returns {any} */
export function __set_db(v) { db = v; return v; }
/** @param {any} v @returns {any} */
export function __set_dirtyAllPacks(v) { dirtyAllPacks = v; return v; }
/** @param {any} v @returns {any} */
export function __set_dirtyAllTrash(v) { dirtyAllTrash = v; return v; }
/** @param {any} v @returns {any} */
export function __set_dirtyPacks(v) { dirtyPacks = v; return v; }
/** @param {any} v @returns {any} */
export function __set_dirtyTrash(v) { dirtyTrash = v; return v; }
/** @param {any} v @returns {any} */
export function __set_folderReg(v) { folderReg = v; return v; }
/** @param {any} v @returns {any} */
export function __set_lastPersistResult(v) { lastPersistResult = v; return v; }
/** @param {any} v @returns {any} */
export function __set_manifestCache(v) { manifestCache = v; return v; }
/** @param {any} v @returns {any} */
export function __set_paths(v) { paths = v; return v; }
/** @param {any} v @returns {any} */
export function __set_persistSeq(v) { persistSeq = v; return v; }
/** @param {any} v @returns {any} */
export function __set_startupNotice(v) { startupNotice = v; return v; }
/** @param {any} v @returns {any} */
export function __set_syncCfg(v) { syncCfg = v; return v; }
/** @param {any} v @returns {any} */
export function __set_syncLast(v) { syncLast = v; return v; }
