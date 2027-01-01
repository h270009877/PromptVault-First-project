/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 渲染层由 preload / 传统脚本挂到 window 的桥接对象；页面脚本不使用打包器，类型在此集中声明。 */
interface Window {
  /** 主进程 preload 暴露的固定 API 桥（具体签名由 preload.js 的 contextBridge 定义）。 */
  pv: any;
  /** keywords.js：本地关键词提取纯函数。 */
  PVKeywords: any;
  /** collect-core.js：剪贴板分组收集纯函数。 */
  PVCollect: any;
  /** search-core.js：本地搜索 / 相似度纯函数。 */
  PVSearch: any;
  /** 仅开发/自检使用的调试入口，生产构建不会暴露。 */
  __pvDebug?: any;
  /** 拆解台同窗口嵌入桥（宿主页面与 pvsplitter 页面各有一份实现/调用方）。 */
  PV_SPLITTER_API?: {
    loadText(text: unknown): boolean;
    getMergedText(): string;
    hasDoc(): boolean;
  };
}
