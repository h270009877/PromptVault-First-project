/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
'use strict';
/* 只读快照窗口专用 preload：只暴露「读快照 + 复制文本」两个能力，不暴露任何写入 / 文件接口 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pv', {
  shareGet: (token) => ipcRenderer.invoke('share:get', token),
  copy: (text) => ipcRenderer.invoke('clipboard:write', text),
});
