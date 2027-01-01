// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 本地存储 · index.js — 存储层公共 API 汇总（默认导出对象，字段与原 module.exports 完全一致） */
import { damagedPacks, lastPersistResult, paths } from './state.js';
import { init } from './persistence.js';
import { addInbox, defaultParams, getAssetRaw, getLine, getRound, importAsset, importAssets, importClipboardImage, importImageDataUrls, inboxPending, inboxRemove, lineRounds, publicDB, updateInbox } from './library.js';
import { autoTagsFor, cleanSourceUrl, createFolder, deleteFolder, deleteTag, importExtraFiles, promoteInbox, renameFolder, renameTag, restoreFolder, restoreTag, tagRules, updateLineMeta } from './catalog.js';
import { addOutputs, addRefs, addRound, cleanupOrphanFiles, findExtraFile, rollbackRound, setFinal, setRoundPools, setSlot, setStar, setVars, setVerdict, shareCreate, shareGet, trashEmpty, trashLine, trashLines, trashPurge, trashRestore, updateRound } from './rounds.js';
import { buildPackage, buildQueue, comfyExport, exportPackTo, exportShareHtml, shareHtmlName } from './sharing.js';
import { exportTeamBoard, syncAutoOn, syncDirClean, syncPanel, syncPendingInfo, syncReadAcks, syncScan, syncSend, syncSetDir, syncSetName, syncSetUpload, syncShareDir, syncState, syncUploadDone, syncUploadTick } from './sync.js';

const api =  {
  init, publicDB, getAssetRaw, getRound, getLine, lineRounds, inboxPending,
  importAsset, importAssets, importClipboardImage, importImageDataUrls,
  addInbox, updateInbox, inboxRemove, promoteInbox,
  addRound, updateRound, setFinal, setVerdict, rollbackRound, setSlot, setRoundPools, addRefs, addOutputs, setVars, setStar,
  importExtraFiles, findExtraFile, cleanupOrphanFiles,
  tagRules, autoTagsFor, createFolder, renameFolder, deleteFolder, renameTag, deleteTag, updateLineMeta, restoreFolder, restoreTag,
  trashLine, trashLines, trashRestore, trashPurge, trashEmpty,
  shareCreate, shareGet, exportShareHtml, shareHtmlName, exportPackTo, comfyExport, buildPackage, buildQueue,
  syncShareDir, syncDirClean, syncSetDir, syncSetName, syncState, syncSetUpload, syncSend, syncScan, syncAutoOn, syncUploadTick, syncUploadDone, syncPendingInfo,
  syncPanel, syncReadAcks, exportTeamBoard,
  getPaths: () => paths,
  getPersistStatus: () => Object.assign({}, lastPersistResult, {
    failedPacks: lastPersistResult.failedPacks.slice(),
    failedTrash: lastPersistResult.failedTrash.slice(),
    damaged: lastPersistResult.damaged.slice(),
  }),
  isDamagedLine: (id) => damagedPacks.has(id),
  defaultParams, cleanSourceUrl,
};

export default api;
