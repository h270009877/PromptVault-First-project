/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* ============================================================
   PromptVault v0.4.6 · 分组收集纯函数（剪贴板盒子池）
   - isUrlText：整段内容是一条网址才当链接（http/https、www. 或 域名.tld，不含空白）
   - classifyClip：剪贴板内容优先判图片，其次链接，最后普通文字
   - firstEmptyTextSlot：文字池按第 1 / 2 / 3 格找第一个空位（清空哪格，下段文字就补哪格）
   - poolRows / poolSlots：图片池每行 8 格；第 8 张起自动加第二行 8 格，第 16 张起加第三行……
     依此类推，最多 8 行 64 格（与快速捕获图片池上限一致）
   不碰 DOM，可在 Node 里直接 require 单测；渲染层通过 window.PVCollect 使用
   ============================================================ */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.PVCollect = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const ROW_SIZE = 8;       // 图片池每行 8 格
  const MAX_ROWS = 8;       // 最多 8 行（与快速捕获 / Inbox 的 64 张上限对齐）
  const MAX_OUT = ROW_SIZE * MAX_ROWS; // 第 1 行成品图池：最多 8 行 64 格
  const MAX_REF = ROW_SIZE * MAX_ROWS; // 第 2 行附图片池：最多 8 行 64 格
  const TEXT_SLOTS = 3;     // 第 3 行文字池：正向 / 负向 / 文字补充
  const LINK_MAX = 2048;    // 与快速捕获「来源」输入框一致
  const ROLES = ['正向提示词', '负向提示词', '文字补充'];

  /** 去掉首尾空白、统一换行（保留中间换行，供文字池原样保存） */
  function cleanText(v) {
    return String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim();
  }

  /**
   * 判断整段文字是否是一条网址：
   * - 支持 http://、https://、www. 开头，或直接以域名（如 xiaohongshu.com/explore/…）开头
   * - 整段不能含空白 / 换行（避免把正文里提到的网址误当来源）
   * - 必须有带字母后缀的域名（排除 v1.2 这类版本号）
   */
  function isUrlText(input) {
    const s = cleanText(input);
    if (!s || s.length > LINK_MAX) return false;
    if (/\s/.test(s)) return false;
    const hasScheme = /^https?:\/\//i.test(s);
    const hasWww = /^www\./i.test(s);
    let rest = s;
    if (hasScheme) rest = s.replace(/^https?:\/\//i, '');
    else if (hasWww) rest = s.replace(/^www\./i, '');
    if (!rest) return false;
    const host = rest.split(/[/?#]/)[0] || '';
    if (!host) return false;
    const hostNoPort = host.replace(/:\d{1,5}$/, '');
    if (!hostNoPort || hostNoPort.length > 253) return false;
    if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(hostNoPort)) {
      return hostNoPort.split('.').every((n) => Number(n) <= 255);
    }
    const labels = hostNoPort.split('.');
    if (labels.length < 2) return false;
    const tld = labels[labels.length - 1];
    if (!/^[a-z]{2,24}$/i.test(tld)) return false; // 排除 1.2、abc.123 这类
    if (!/^[A-Za-z0-9\u00a1-\uffff-]+$/.test(hostNoPort.replace(/\./g, ''))) return false;
    if (labels.some((p) => !p || p.length > 63 || p[0] === '-' || p[p.length - 1] === '-')) return false;
    return true;
  }

  /** 剪贴板分流：图片优先（网页复制图片常同时附带文字），其次整段网址，最后普通文字 */
  function classifyClip(src) {
    const o = src || {};
    if (o.hasImage) return 'image';
    const s = cleanText(o.text);
    if (!s) return 'none';
    return isUrlText(s) ? 'link' : 'text';
  }

  /** 文字池第一个空位下标（0 正向 / 1 负向 / 2 文字补充）；全满返回 -1 */
  function firstEmptyTextSlot(slots) {
    const arr = Array.isArray(slots) ? slots : [];
    for (let i = 0; i < TEXT_SLOTS; i++) {
      if (!cleanText(arr[i])) return i;
    }
    return -1;
  }

  /**
   * 已收 n 张图时需要展示多少行：
   * 至少 1 行；到第 8 张（count=8）自动开第 2 行，第 16 张开第 3 行……
   * 到达上限（8 行 64 格）后不再加行。删除图片后行数随之收回。
   */
  function poolRows(n, max) {
    const cap = Math.max(1, Math.floor(Number(max == null ? MAX_OUT : max) || 0));
    const maxRows = Math.max(1, Math.ceil(cap / ROW_SIZE));
    const count = Math.max(0, Math.floor(Number(n) || 0));
    return Math.min(maxRows, Math.floor(count / ROW_SIZE) + 1);
  }

  /** 当前应渲染的占位格总数（行数 × 每行 8 格） */
  function poolSlots(n, max) {
    return poolRows(n, max) * ROW_SIZE;
  }

  return {
    ROW_SIZE, MAX_ROWS, MAX_OUT, MAX_REF, TEXT_SLOTS, LINK_MAX, ROLES,
    cleanText, isUrlText, classifyClip, firstEmptyTextSlot, poolRows, poolSlots,
  };
});
