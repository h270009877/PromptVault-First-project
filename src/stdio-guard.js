// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* v0.8.2：主进程标准输出断管保护。
   Electron 主进程往已关闭的 stdout/stderr 管道里 console.log 时会异步抛出 EPIPE，
   没有监听器就升级成未捕获异常，弹出「A JavaScript error occurred in the main process」
   模态框，卡住本来已经跑完的界面/自检流程。日志出口断开不是业务异常：
   这里只吞掉两条标准流上的 EPIPE，其它错误仍按原行为抛出。 */
'use strict';

/** @type {WeakSet<object>} */
const guarded = new WeakSet();

/**
 * 为一个可写流安装 EPIPE 容错；重复调用不会叠加监听器。
 * @param {any} stream
 * @returns {boolean} 流可用并已受保护时返回 true
 */
function guardBrokenPipe(stream) {
  if (!stream || typeof stream.on !== 'function') return false;
  if (guarded.has(stream)) return true;
  guarded.add(stream);
  stream.on('error', (/** @type {any} */ err) => {
    if (err && err.code === 'EPIPE') return;
    throw err;
  });
  return true;
}

module.exports = { guardBrokenPipe };
