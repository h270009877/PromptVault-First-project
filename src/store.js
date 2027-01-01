/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* ============================================================
   PromptVault · 本地存储（v0.3.0 库结构 v5）
   userData/
     data.json                     瘦身总账/索引：文件夹登记表（ID+名字）、素材包摘要、assets、inbox、shares、回收站指针
     library/
       manifest.json               轻量清单：各素材包 id/标题/文件夹ID/更新时间/轮次与图片数（给同步扫描快速比对）
       packs/<素材包ID>/
         pack.json                 单包完整档案：标题、标签、变量、轮次、图片清单、folderId
         images/<素材ID>.<ext>     本包用到的原图（与 assets/ 里原图做硬链接，不占双份空间；跨盘退化复制）
         thumbs/<素材ID>.jpg       缩略图（同上）
       trash/<素材包ID>/
         pack.json + images/ + thumbs/   回收站里的包：pack.json 带 deleted_at 已删标记（可恢复）
     assets/images|thumbs|seed/    全局素材原件池（按内容 hash 去重，v0.2.13 起 256 桶）
     files/                        补充文件副本 · exports/ 导出 · tmp/ 临时
   旧版（v4，整库都在 data.json）启动自动迁移：先把旧 data.json 备份成
   data.json.v4-backup-<时间戳>，再拆包写 library/，之后 data.json 只留索引。
   团队同步包 <共享>/pv_<署名>_<时间>_<随机>/{manifest.json, bundle.json, images/}
   bundle.json 仍最后落盘作为完成标记；manifest.json 是给新版本快速判断有没有更新的小清单。
   ============================================================ */
'use strict';

/* v0.7.2 模块化：原 3900 行单文件已拆到 src/store/*.js（原生 ES Module，无需打包器）。
 * 本文件保留为 CommonJS 兼容门面——主进程 main.js 与既有工具仍用 require('./src/store.js') 同步拿同一套 API。
 * Electron 45 内置 Node 24.24：支持 require() 同步加载无顶层 await 的 ESM；模块图内没有顶层 await。
 * 新增存储逻辑请改 src/store/ 下对应领域模块，公共导出在 src/store/index.js 维护。 */
module.exports = require('./store/index.js').default;
