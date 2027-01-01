#!/usr/bin/env node
// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/**
 * Windows 发布签名就绪检查（只读，不申请证书、不改信任库、不输出密钥）。
 *
 * electron-builder 在检测到 CSC_LINK / WIN_CSC_LINK 与 CSC_KEY_PASSWORD /
 * WIN_CSC_KEY_PASSWORD 时会调用 signtool 签 EXE。这里只判断变量是否存在，
 * 真实验签应使用 tools/verify-signature.ps1 检查产物的 Authenticode 状态。
 *
 * 用法：node tools/signing-readiness.mjs [--require] [--json]
 *   --require  缺少签名凭据时退出码 1（用于正式发布门禁）
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ready:boolean, certificate:boolean, password:boolean, source:string, message:string}}
 */
export function signingReadiness(env = process.env) {
  const certValue = String(env.WIN_CSC_LINK || env.CSC_LINK || '').trim();
  const passwordValue = String(env.WIN_CSC_KEY_PASSWORD || env.CSC_KEY_PASSWORD || '');
  const certificate = certificateName(certValue);
  const password = passwordValue.length > 0;
  const ready = certificate !== '' && password;
  let message;
  if (ready) message = `签名凭据已配置（证书：${certificate}）；构建后请用 tools/verify-signature.ps1 验证 Authenticode 状态。`;
  else if (!certificate) message = '未配置签名证书：请设置 WIN_CSC_LINK（PFX 文件路径、URL 或 base64）及 WIN_CSC_KEY_PASSWORD。';
  else message = '已配置签名证书但缺少密码：请设置 WIN_CSC_KEY_PASSWORD（无密码 PFX 也请显式提供非空占位）。';
  return { ready, certificate: certificate !== '', password, source: certificate, message };
}

/**
 * 只返回来源类型，绝不回显完整环境变量值。
 * @param {string} value
 */
export function certificateName(value) {
  if (!value) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    try {
      const u = new URL(value);
      return `远程地址 ${u.protocol}//${u.hostname}${u.pathname}`;
    } catch (_) {
      return '远程地址（格式待检查）';
    }
  }
  if (/^[a-z]:[\\/]|^\\\\/.test(value) || value.endsWith('.pfx') || value.endsWith('.p12')) {
    return `本地文件 ${path.basename(value.replace(/\\/g, '/'))}`;
  }
  return `内联数据（${value.length} 字符）`;
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectRun) {
  const args = new Set(process.argv.slice(2));
  const result = signingReadiness(process.env);
  if (args.has('--json')) console.log(JSON.stringify(result));
  else console.log(result.message);
  if (args.has('--require') && !result.ready) {
    console.error('signing-readiness: FAIL（正式发布需要代码签名凭据；未签名构建不能冒充已签名）');
    process.exit(1);
  }
}
