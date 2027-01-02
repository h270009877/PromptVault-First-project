/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

/* v0.5.0 统一 IPC 调用：主进程把「未真正保存」的操作以 { __pvError, pvCode } 失败信封返回，
   这里转成带 [PV:code] 前缀的 Error 抛给渲染层（contextBridge 只保留 Error.message，所以错误码放在消息前缀里），
   这样调用方 / 全局兜底提示才能知道这是写入失败或数据损坏，而不是假装成功。 */
const invoke = async (channel, ...args) => {
  const res = await ipcRenderer.invoke(channel, ...args);
  if (res && typeof res === 'object' && typeof res.__pvError === 'string') {
    const code = typeof res.pvCode === 'string' && res.pvCode ? res.pvCode : 'ipc';
    throw new Error('[PV:' + code + '] ' + (res.__pvError || '操作失败'));
  }
  return res;
};

contextBridge.exposeInMainWorld('pv', {
  // v0.3.11：自检脚本启动时主进程会带 --pv-selftest 参数；界面据此跳过「更新说明」提示，避免干扰自动化断言
  selfTest: process.argv.includes('--pv-selftest'),
  // 悬浮球
  ballDragStart: () => ipcRenderer.send('ball:drag-start'),
  ballDragEnd: () => ipcRenderer.send('ball:drag-end'),
  onBadge: (cb) => {
    const handler = (_e, n) => cb(n);
    ipcRenderer.on('badge', handler);
    return () => ipcRenderer.removeListener('badge', handler);
  },
  // 主窗口
  hide: () => ipcRenderer.send('win:hide'),
  quit: () => ipcRenderer.send('win:quit'),
  copy: (text) => invoke('clipboard:write', text),
  readClipboard: () => invoke('clipboard:read'),
  // v0.4.5 分组收集：剪贴板盒子池（只在盒子池打开时监听；保存盒子池图片到素材库 + 收取新复制内容）
  collectWatchStart: () => invoke('collect:watch-start'),
  collectWatchStop: () => invoke('collect:watch-stop'),
  collectSaveImages: (dataUrls) => invoke('collect:saveImages', Array.isArray(dataUrls) ? dataUrls : []),
  onCollectClipboard: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('collect:clipboard', handler);
    return () => ipcRenderer.removeListener('collect:clipboard', handler);
  },
  // 显隐状态（进出场动画）
  onUiState: (cb) => {
    const handler = (_e, state) => cb(state);
    ipcRenderer.on('ui:state', handler);
    return () => ipcRenderer.removeListener('ui:state', handler);
  },

  // ---------- 本地数据（JSON 持久化） ----------
  getDB: () => invoke('db:get'),
  inboxAdd: (p) => invoke('inbox:add', p),
  inboxUpdate: (id, p) => invoke('inbox:update', id, p),
  inboxRemove: (id) => invoke('inbox:remove', id),
  inboxPromote: (id) => invoke('inbox:promote', id),

  roundAdd: (lineId, payload) => invoke('round:add', lineId, payload),
  roundUpdate: (id, patch) => invoke('round:update', id, patch),
  roundFinal: (id) => invoke('round:final', id),
  roundVerdict: (id, v) => invoke('round:verdict', id, v),
  roundRollback: (id) => invoke('round:rollback', id),
  roundSlot: (roundId, slot, assetId) => invoke('round:slot', roundId, slot, assetId),
  roundSetPools: (roundId, pools) => invoke('round:setPools', roundId, pools),
  roundAddRefs: (roundId, assetIds) => invoke('round:addRefs', roundId, assetIds),
  roundAddOutputs: (roundId, assetIds) => invoke('round:addOutputs', roundId, assetIds),

  lineVars: (lineId, vars) => invoke('line:vars', lineId, vars),
  /* v0.5.0 关窗兜底：同步保存还没落盘的变量（sendSync 在页面卸载前仍能等主进程写完），返回 {} 或失败信息 */
  flushVarsSync: (items) => {
    try { return ipcRenderer.sendSync('line:vars-sync', Array.isArray(items) ? items : []); } catch (_) { return { ok: false, error: 'sync ipc failed' }; }
  },
  lineStar: (lineId, starred) => invoke('line:star', lineId, starred),
  lineMeta: (lineId, patch) => invoke('line:meta', lineId, patch),
  tagRules: () => invoke('tag:rules'),
  folderCreate: (name) => invoke('folder:create', name),
  folderRename: (from, to) => invoke('folder:rename', from, to),
  folderDelete: (name) => invoke('folder:delete', name),
  tagRename: (from, to) => invoke('tag:rename', from, to),
  tagDelete: (name) => invoke('tag:delete', name),
  folderRestore: (name, lineIds, inboxIds) => invoke('folder:restore', name, lineIds, inboxIds),
  tagRestore: (name, lineIds) => invoke('tag:restore', name, lineIds),
  lineDelete: (lineId) => invoke('line:delete', lineId),
  linesDelete: (lineIds) => invoke('line:delete-many', lineIds || []),
  trashRestore: (id) => invoke('trash:restore', id),
  trashPurge: (id) => invoke('trash:purge', id),
  trashEmpty: () => invoke('trash:empty'),

  pkgBuild: (roundId, tool, override) => invoke('pkg:build', roundId, tool, override),
  pkgQueue: (roundId, tool, override) => invoke('pkg:queue', roundId, tool, override),

  assetPick: (opts) => invoke('asset:pick', opts || {}),
  assetClip: (opts) => invoke('asset:clip', opts || {}),
  dragAsset: (id) => ipcRenderer.send('asset:drag', id),
  assetSaveAs: (assetId) => invoke('asset:saveAs', assetId),
  assetReveal: (assetId) => invoke('asset:reveal', assetId),
  // v0.6.0 大图预览悬浮工具栏：旋转 / 裁切 / 编辑后另存 / OCR 文字识别（原图不改，编辑只在预览里）
  lbRotate: (payload) => invoke('lb:rotate', payload || {}),
  lbCrop: (payload) => invoke('lb:crop', payload || {}),
  lbSaveEdited: (payload) => invoke('lb:saveEdited', payload || {}),
  lbOcr: (payload) => invoke('lb:ocr', payload || {}),

  extraPick: (opts) => invoke('extra:pick', opts || {}),
  extraImport: (filePaths, opts) => invoke('extra:import', filePaths || [], opts || {}),
  extraOpen: (fileId) => invoke('extra:open', fileId),
  extraGc: () => invoke('extra:gc'),
  pathForFile: (file) => { try { return webUtils.getPathForFile(file) || ''; } catch (_) { return ''; } },

  shareCreate: (roundId) => invoke('share:create', roundId),
  shareGet: (token) => invoke('share:get', token),
  shareOpen: (token) => invoke('share:open', token),
  shareExportHtml: (roundId) => invoke('share:exportHtml', roundId),

  exportPack: (lineId) => invoke('export:pack', lineId),
  exportComfy: (roundId) => invoke('export:comfy', roundId),
  openData: () => invoke('app:openData'),
  // v0.6.1 帮助：打开离线内置的操作手册独立窗口（已打开则提到最前面）
  openHelp: () => invoke('app:help'),
  // v0.4.2：来源链接用系统默认浏览器打开（主进程校验只放行 http / https）
  openExternal: (url) => invoke('app:openExternal', String(url == null ? '' : url)),
  // v0.8.3：只在用户点击「检查更新」时调用；主进程固定查询官方 Releases，不接收任意 URL/脚本。
  checkUpdate: () => invoke('app:checkUpdate'),
  // v0.8.4：用户点击「下载并更新」后由主进程确认、下载官方 zip、校验 SHA-256、解压并重启替换。
  installUpdate: () => invoke('app:installUpdate'),
  cancelUpdate: () => invoke('app:cancelUpdate'),
  onUpdateProgress: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('update:progress', handler);
    return () => ipcRenderer.removeListener('update:progress', handler);
  },

  // ---------- v0.2.26 团队同步（共享位置 v0.6.3 起可配置 + 同步开关 + 状态检测） ----------
  syncState: () => invoke('sync:state'),
  syncSetUpload: (on) => invoke('sync:setUpload', !!on),
  syncSetDir: (dir) => invoke('sync:setDir', String(dir == null ? '' : dir)),
  syncPickDir: () => invoke('sync:pickDir'),
  /* v0.7.0 团队化：署名 / 立即发送 / 打开共享文件夹 / 团队面板 / 导出看板 */
  syncSetName: (name) => invoke('sync:setName', String(name == null ? '' : name)),
  syncSendNow: () => invoke('sync:sendNow'),
  syncOpenShare: () => invoke('sync:openShare'),
  syncPanel: () => invoke('sync:panel'),
  syncExportBoard: () => invoke('sync:exportBoard'),
  extraSaveAs: (fileId) => invoke('extra:saveAs', String(fileId == null ? '' : fileId)),
  extraSaveAll: (files) => invoke('extra:saveAll', Array.isArray(files) ? files.map((f) => ({ id: String((f && f.id) || ''), name: String((f && f.name) || '') })) : []),
  syncScan: () => invoke('sync:scan'),
  onSyncState: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('sync:state', handler);
    return () => ipcRenderer.removeListener('sync:state', handler);
  },
});
