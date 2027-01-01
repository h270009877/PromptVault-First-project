// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 本地崩溃/异常诊断日志（v0.7.2 稳定性加固）。
   - 只写本机：PromptVault-data/logs/diagnostics/diagnostics.log，绝不上传；
   - 一行一个 JSON，记录时间、事件、进程与错误摘要，不记录用户素材/剪贴板内容；
   - 写满 maxBytes 后按 .1/.2/... 轮转，最多保留 maxFiles 份旧日志，避免长期运行占满磁盘；
   - 同步落盘并吞掉自身异常：诊断记录失败绝不能影响主流程。 */
'use strict';
const fs = require('fs');
const path = require('path');

/**
 * @typedef {object} DiagnosticsOptions
 * @property {string} dir 日志目录
 * @property {string} [appVersion]
 * @property {number} [maxBytes] 单个日志文件上限，默认 1 MiB
 * @property {number} [maxFiles] 历史文件保留份数，默认 3
 * @property {() => Date} [now] 测试可注入时钟
 */

/**
 * 把未知错误整理成可 JSON 序列化、长度受控的摘要。
 * @param {any} err
 * @returns {{ name: string, message: string, stack?: string, code?: string }}
 */
function errorFields(err) {
  if (err == null) return { name: 'Error', message: String(err) };
  const name = typeof err.name === 'string' ? err.name : (err.constructor && err.constructor.name) || 'Error';
  const rawMessage = err.message != null ? err.message : String(err);
  /** @type {{ name: string, message: string, stack?: string, code?: string }} */
  const out = { name: String(name).slice(0, 80), message: String(rawMessage).slice(0, 1000) };
  if (typeof err.stack === 'string') out.stack = err.stack.slice(0, 6000);
  if (typeof err.code === 'string' || typeof err.code === 'number') out.code = String(err.code).slice(0, 80);
  return out;
}

/**
 * @param {any} value
 * @param {number} [depth]
 * @returns {any}
 */
function plainValue(value, depth = 0) {
  if (value == null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return typeof value === 'string' ? value.slice(0, 1000) : value;
  }
  if (Array.isArray(value)) return value.slice(0, 30).map((v) => plainValue(v, depth + 1));
  if (depth >= 2) return String(value).slice(0, 500);
  if (typeof value === 'object') {
    /** @type {Record<string, any>} */
    const out = {};
    for (const key of Object.keys(value).slice(0, 30)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) continue;
      out[key] = plainValue(value[key], depth + 1);
    }
    return out;
  }
  return String(value).slice(0, 500);
}

/**
 * @param {DiagnosticsOptions} options
 */
function createDiagnostics(options) {
  const dir = String(options.dir || '');
  const appVersion = String(options.appVersion || '');
  const maxBytes = Math.max(256, Number(options.maxBytes) || 1024 * 1024);
  const maxFiles = Math.max(0, Number.isInteger(options.maxFiles) ? Number(options.maxFiles) : 3);
  const clock = typeof options.now === 'function' ? options.now : () => new Date();
  const logPath = path.join(dir, 'diagnostics.log');
  let initialized = false;

  function init() {
    if (initialized) return true;
    try {
      fs.mkdirSync(dir, { recursive: true });
      initialized = true;
      return true;
    } catch (_) {
      initialized = false;
      return false;
    }
  }

  /** @param {number} incomingBytes */
  function rotateIfNeeded(incomingBytes) {
    let size = 0;
    try { size = fs.statSync(logPath).size; } catch (_) { return; }
    if (size + incomingBytes <= maxBytes) return;
    try { fs.rmSync(logPath + '.' + (maxFiles + 1), { force: true }); } catch (_) {}
    for (let i = maxFiles; i >= 1; i--) {
      const src = i === 1 ? logPath : logPath + '.' + (i - 1);
      const dst = logPath + '.' + i;
      try {
        if (!fs.existsSync(src)) continue;
        fs.rmSync(dst, { force: true });
        fs.renameSync(src, dst);
      } catch (_) {}
    }
  }

  /**
   * @param {string} event
   * @param {Record<string, any>} [details]
   * @returns {boolean}
   */
  function record(event, details) {
    if (!initialized && !init()) return false;
    try {
      // 只保留单行事件名；details 统一转成有限深度、有限长度的普通对象
      const safeEvent = String(event || 'unknown').replace(/[^\w:./-]/g, '_').slice(0, 100);
      const entry = {
        time: clock().toISOString(),
        event: safeEvent,
        app: appVersion,
        pid: process.pid,
        ...plainValue(details || {}, 0),
      };
      const line = JSON.stringify(entry) + '\n';
      rotateIfNeeded(Buffer.byteLength(line));
      fs.appendFileSync(logPath, line, { encoding: 'utf8' });
      return true;
    } catch (_) {
      return false;
    }
  }

  return { init, record, logPath, dir, maxBytes, maxFiles };
}

module.exports = { createDiagnostics, errorFields, plainValue };
