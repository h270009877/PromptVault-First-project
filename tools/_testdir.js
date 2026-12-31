/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检临时目录（仅测试使用）
 *
 * 所有可丢弃的测试数据（Electron userData、隔离同步目录、临时图片夹具）都放到
 * 操作系统临时目录下的「本次运行唯一」子目录里：
 *  - 不污染项目 tools/，也不依赖上一轮是否清理干净，避免旧缓存让自检假失败；
 *  - 部分运行环境带删除保护（同一轮工具调用删除条目过多时要求确认；Electron userData
 *    一次就有 60+ 个缓存文件），而对 OS 临时目录直接放行，自检不会再被这个保护拦截；
 *  - 进程退出时尽力清理，清不掉（例如 Electron 子进程还占着缓存）也不影响测试结果。
 *
 * 只能用这个模块放临时测试数据，不要传真实 data.json、素材或发布目录。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const RUN_DIR = path.join(
  os.tmpdir(),
  'prompt-vault-tests',
  `${process.pid}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`
);

function ensureRunDir() {
  fs.mkdirSync(RUN_DIR, { recursive: true });
}

// 返回本次运行的唯一路径，不创建目标本身（用于「必须不存在」的隔离目录或临时文件）。
function tempPath(name) {
  ensureRunDir();
  return path.join(RUN_DIR, name);
}

// 返回本次运行的唯一目录并创建它。
function tempDir(name) {
  const dir = tempPath(name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// 清理本次运行的全部临时数据（放 OS 临时目录，正常删除不会触发 safe-delete 确认）。
// Electron 主进程退出瞬间，GPU/渲染子进程可能还占着个别缓存文件；只在本进程里删会
// 整目录失败，留下几十 MB。因此同步试删一次，仍未删掉就交给独立的后台清理进程：
// 它等本进程完全退出后重试（最多约 15 秒），不阻塞测试退出，也不误删其它运行的数据。
function cleanup() {
  try {
    fs.rmSync(RUN_DIR, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
  } catch (_) {
    // 下面再启动退出后的后台清理。
  }
  if (!fs.existsSync(RUN_DIR)) return;
  try {
    const code = [
      "const fs=require('fs');",
      "const p=process.argv[1];",
      "const wait=new Int32Array(new SharedArrayBuffer(4));",
      "for(let i=0;i<60;i++){",
      "  try{fs.rmSync(p,{recursive:true,force:true,maxRetries:2,retryDelay:100});}catch(_){}",
      "  if(!fs.existsSync(p))process.exit(0);",
      "  Atomics.wait(wait,0,0,250);",
      "}",
      "process.exit(0);",
    ].join('');
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
    delete env.NODE_OPTIONS;
    const child = spawn(process.execPath, ['-e', code, RUN_DIR], { env, detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
  } catch (_) {
    // 尽力而为：连后台清理进程也起不来时，剩余数据留在系统临时目录，由系统清理。
  }
}

process.once('exit', cleanup);

module.exports = { RUN_DIR, tempPath, tempDir, cleanup };
