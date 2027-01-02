// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/**
 * v0.8.4 · 免安装目录版自动更新核心（仅在用户明确确认后执行）。
 *
 * 流程：检查最新正式版 → 用户确认 → 下载官方 zip 到临时阶段目录 → 强制 SHA-256 校验 →
 * 校验 zip 条目（无穿越/绝对路径/链接）并解压 → 生成 PowerShell 替换脚本 → 主进程退出 →
 * 脚本等待退出、把旧程序文件移入备份、把新版本移入原目录（保留 PromptVault-data）→ 启动新版。
 *
 * 安全边界：
 *  - 只接受固定官方仓库 releases/download 前缀的 https 地址，且文件名与版本一致；
 *  - 校验值优先取 GitHub API 的 digest（sha256:…），其次取官方 .sha256 资产；两者都没有则拒绝自动更新；
 *  - 下载大小上限 400 MiB；zip 解压前检查条目清单，只允许单一顶层目录下的普通文件/目录；
 *  - 替换脚本只操作软件目录内「除 PromptVault-data 以外」的顶层项，失败自动回滚并重启旧版。
 *  - 本模块不自行联网，不自动执行；所有网络/进程启动均由 main.js 在用户确认后调用。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');

const RELEASE_DOWNLOAD_PREFIX = 'https://github.com/h270009877/PromptVault-First-project/releases/download/';
const ZIP_NAME_RE = /^PromptVault-(\d+\.\d+\.\d+)-win-x64-portable\.zip$/;
const ALLOWED_DOWNLOAD_HOSTS = Object.freeze([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);
const MIN_ZIP_BYTES = 1024 * 1024;
const MAX_ZIP_BYTES = 400 * 1024 * 1024;
const MAX_SHA_TEXT_CHARS = 8192;
const DEFAULT_DOWNLOAD_TIMEOUT_MS = 15 * 60 * 1000;
const DEFAULT_SHA_TIMEOUT_MS = 8000;
const TOP_EXE = 'PromptVault.exe';
const TOP_ASAR = 'resources/app.asar';
const DATA_DIR_NAME = 'PromptVault-data';

/* ---------- 纯函数：URL / 版本 / 校验值 ---------- */

/**
 * @param {unknown} raw
 * @returns {string|null}
 */
function normalizeSha256(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim().toLowerCase().replace(/^sha256:/, '');
  return /^[0-9a-f]{64}$/.test(text) ? text : null;
}

/**
 * 只接受官方仓库 releases/download 下的 https 地址，且文件名符合格式。
 * @param {unknown} rawUrl
 * @param {'zip'|'sha256'} kind
 * @returns {boolean}
 */
function isOfficialDownloadUrl(rawUrl, kind) {
  if (typeof rawUrl !== 'string' || !rawUrl.startsWith(RELEASE_DOWNLOAD_PREFIX)) return false;
  /** @type {URL} */
  let u;
  try { u = new URL(rawUrl); } catch (_) { return false; }
  if (u.protocol !== 'https:' || u.hostname !== 'github.com') return false;
  if (u.username || u.password || u.search || u.hash) return false;
  if (!u.pathname.startsWith('/h270009877/PromptVault-First-project/releases/download/')) return false;
  const name = u.pathname.split('/').pop() || '';
  const isSha = name.endsWith('.sha256');
  if (kind === 'zip' && isSha) return false;
  if (kind === 'sha256' && !isSha) return false;
  return ZIP_NAME_RE.test(isSha ? name.slice(0, -'.sha256'.length) : name);
}

/**
 * @param {unknown} rawUrl
 * @returns {boolean}
 */
function isAllowedFinalHost(rawUrl) {
  try {
    const u = new URL(String(rawUrl));
    return u.protocol === 'https:' && ALLOWED_DOWNLOAD_HOSTS.includes(u.hostname);
  } catch (_) {
    return false;
  }
}

/**
 * 从官方 .sha256 文本里取出 64 位十六进制校验值；若文本中出现别的文件名则判为不匹配。
 * @param {unknown} rawText
 * @param {string} assetName
 * @returns {string|null}
 */
function parseSha256Text(rawText, assetName) {
  if (typeof rawText !== 'string') return null;
  if (rawText.length > MAX_SHA_TEXT_CHARS) return null;
  const m = /\b([0-9a-fA-F]{64})\b/.exec(rawText);
  if (!m) return null;
  const zipMention = /[A-Za-z0-9._-]+\.zip\b/.exec(rawText);
  if (zipMention && zipMention[0] !== assetName) return null;
  return m[1].toLowerCase();
}

/**
 * 校验 checkForUpdate 返回的 release 是否具备自动更新条件。
 * @param {any} release
 * @param {{ version:string, appDir:string, isPackaged:boolean, platform?:string }} ctx
 * @returns {any}
 */
function planUpdate(release, ctx) {
  const fail = (/** @type {string} */ code, /** @type {string} */ error) => ({ ok: false, code, error });
  if (!ctx || ctx.isPackaged !== true) return fail('dev', '自动更新仅支持免安装目录版；开发/自检模式请手动更新');
  const platform = ctx.platform || process.platform;
  if (platform !== 'win32') return fail('platform', '自动更新当前仅支持 Windows x64 免安装目录版');
  if (!ctx.appDir || !path.isAbsolute(ctx.appDir)) return fail('bad-dir', '无法定位软件所在目录');
  if (!fs.existsSync(path.join(ctx.appDir, TOP_EXE))) return fail('not-dir-edition', '当前程序不在免安装目录版内，无法自动更新');
  if (!release || !release.ok) return fail('check-failed', (release && release.error) || '检查更新失败');
  if (release.status !== 'available') return fail('no-update', '当前已是最新版本');
  const version = String(release.latest || '');
  if (!/^\d+\.\d+\.\d+$/.test(version)) return fail('bad-version', '新版本号格式无法识别');
  const asset = release.asset;
  if (!asset || typeof asset !== 'object') return fail('no-asset', '公开版本未提供免安装包，请到发布页手动下载');
  if (!isOfficialDownloadUrl(asset.downloadUrl, 'zip')) return fail('bad-url', '更新包地址不在官方发布域名内，已拒绝自动更新');
  const m = ZIP_NAME_RE.exec(String(asset.name || ''));
  if (!m || m[1] !== version) return fail('bad-asset', '更新包文件名与版本号不匹配，已拒绝自动更新');
  const size = Number(asset.size);
  if (!Number.isFinite(size) || size < MIN_ZIP_BYTES || size > MAX_ZIP_BYTES) return fail('bad-size', '更新包大小异常，已拒绝自动更新');
  const digestSha256 = normalizeSha256(asset.digest);
  const sha256Url = asset.sha256Url && isOfficialDownloadUrl(asset.sha256Url, 'sha256') ? asset.sha256Url : null;
  if (!digestSha256 && !sha256Url) return fail('no-hash', '发布页缺少更新包校验值，为安全起见请到发布页手动下载');
  return {
    ok: true,
    version,
    assetName: String(asset.name),
    size,
    downloadUrl: String(asset.downloadUrl),
    sha256Url,
    digestSha256,
    appDir: ctx.appDir,
  };
}

/* ---------- 文件与目录辅助 ---------- */

/**
 * @param {string} dir
 * @returns {{ ok:boolean, code?:string, error?:string }}
 */
function checkDirWritable(dir) {
  const probe = path.join(dir, '.pv-update-write-test-' + process.pid);
  try {
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return { ok: true };
  } catch (_) {
    return { ok: false, code: 'not-writable', error: '软件目录不可写（可能位于只读位置或权限不足）；请把软件放到可写目录，或到发布页手动下载' };
  }
}

/**
 * 阶段目录与软件目录同级（同盘 rename 才快且可回滚）。
 * @param {string} appDir
 * @param {string} version
 * @returns {string}
 */
function stageDirFor(appDir, version) {
  return path.join(path.dirname(appDir), '.promptvault-update-' + String(version).replace(/[^\d.]/g, ''));
}

/** @param {string} dir */
function resetStage(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  fs.mkdirSync(dir, { recursive: true });
}

/**
 * 更新脚本日志放到系统临时目录（不会随阶段目录被清理）。
 * @returns {string}
 */
function updateLogPath() {
  return path.join(os.tmpdir(), 'PromptVault-update.log');
}

/* ---------- 校验与解压 ---------- */

/**
 * @param {string} file
 * @returns {Promise<string>}
 */
function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(file);
    rs.on('error', reject);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * 检查 zip 条目清单：单一顶层目录、无绝对路径/上跳段/NUL，必须包含主程序与 app.asar。
 * @param {unknown} listText
 * @param {string} topDir
 * @returns {{ ok:boolean, entries?:number, reason?:string }}
 */
function validateZipEntries(listText, topDir) {
  if (typeof listText !== 'string' || !topDir) return { ok: false, reason: 'empty' };
  const lines = listText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (lines.length < 2) return { ok: false, reason: 'too-few' };
  let hasExe = false;
  let hasAsar = false;
  for (const raw of lines) {
    const name = raw.replace(/\\/g, '/');
    if (!name || name.startsWith('/') || /^[A-Za-z]:/.test(name)) return { ok: false, reason: 'absolute' };
    if (name.includes('\0')) return { ok: false, reason: 'nul' };
    const segs = name.split('/');
    if (segs[segs.length - 1] === '') segs.pop();
    if (!segs.length || segs.some((s) => s === '' || s === '.' || s === '..')) return { ok: false, reason: 'traversal' };
    if (segs[0] !== topDir) return { ok: false, reason: 'top-dir' };
    const rel = segs.slice(1).join('/');
    if (rel === TOP_EXE) hasExe = true;
    if (rel === TOP_ASAR) hasAsar = true;
  }
  if (!hasExe || !hasAsar) return { ok: false, reason: 'missing-files' };
  return { ok: true, entries: lines.length };
}

/**
 * `tar -tvf` 输出检查：拒绝符号链接/硬链接（只看类型字符，不解析文件名，避免编码差异误判）。
 * @param {unknown} verboseText
 * @returns {{ ok:boolean, reason?:string }}
 */
function validateZipTypes(verboseText) {
  const lines = String(verboseText || '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { ok: false, reason: 'empty' };
  for (const line of lines) {
    const c = line.trim().charAt(0);
    if (c === 'l' || c === 'h') return { ok: false, reason: 'link' };
  }
  return { ok: true };
}

/**
 * @returns {string}
 */
function resolveTarExe() {
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  const p = path.join(root, 'System32', 'tar.exe');
  return fs.existsSync(p) ? p : 'tar';
}

/**
 * @param {string[]} args
 * @param {any} [execFileImpl]
 * @returns {Promise<{ ok:boolean, stdout:string, code?:string, error?:string }>}
 */
function runTar(args, execFileImpl) {
  const runner = execFileImpl || execFile;
  return new Promise((resolve) => {
    try {
      runner(resolveTarExe(), args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true, timeout: 120000 }, (/** @type {any} */ err, /** @type {any} */ stdout) => {
        if (err) resolve({ ok: false, stdout: '', code: 'tar-failed', error: String(err.message || err) });
        else resolve({ ok: true, stdout: String(stdout || '') });
      });
    } catch (err) {
      resolve({ ok: false, stdout: '', code: 'tar-failed', error: String((err && /** @type {any} */ (err).message) || err) });
    }
  });
}

/**
 * 列出 → 校验 → 解压到阶段目录，返回新版本目录。
 * @param {string} zipPath
 * @param {string} extractRoot
 * @param {{ execFileImpl?:any }} [opts]
 * @returns {Promise<any>}
 */
async function safeExtractZip(zipPath, extractRoot, opts) {
  const fail = (/** @type {string} */ code, /** @type {string} */ error) => ({ ok: false, code, error });
  const execImpl = opts && opts.execFileImpl;
  const list = await runTar(['-tf', zipPath], execImpl);
  if (!list.ok) return fail('zip-list', '无法读取更新包（解压工具失败）');
  const lines = list.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (!lines.length) return fail('zip-empty', '更新包为空');
  // 所有条目必须共享同一个顶层目录。注意：Windows tar 的清单输出是本地代码页编码（中文可能显示为乱码），
  // 因此这里只用它做结构校验与 ASCII 文件名识别；真实目录名在解压后通过文件系统读取（Unicode 正确）。
  const firstSegs = lines.map((l) => l.replace(/\\/g, '/').split('/')[0]);
  const topDir = firstSegs[0];
  if (!topDir || firstSegs.some((s) => s !== topDir)) return fail('zip-layout', '更新包必须只有单一顶层目录');
  const entries = validateZipEntries(list.stdout, topDir);
  if (!entries.ok) return fail('zip-unsafe', '更新包条目未通过安全检查（' + entries.reason + '）');
  const types = await runTar(['-tvf', zipPath], execImpl);
  if (!types.ok) return fail('zip-list', '无法读取更新包条目类型');
  const typeCheck = validateZipTypes(types.stdout);
  if (!typeCheck.ok) return fail('zip-unsafe', '更新包内含链接类条目，已拒绝解压（' + typeCheck.reason + '）');
  try { fs.mkdirSync(extractRoot, { recursive: true }); } catch (_) { return fail('mkdir', '无法创建临时解压目录'); }
  const ex = await runTar(['-xf', zipPath, '-C', extractRoot], execImpl);
  if (!ex.ok) return fail('zip-extract', '更新包解压失败');
  /** @type {string[]} */
  let topDirs = [];
  try {
    topDirs = fs.readdirSync(extractRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch (_) { return fail('zip-extract', '无法读取解压结果'); }
  if (topDirs.length !== 1) return fail('zip-layout', '解压结果不是单一顶层目录');
  const newDir = path.join(extractRoot, topDirs[0]);
  try {
    const exeStat = fs.statSync(path.join(newDir, TOP_EXE));
    const asarStat = fs.statSync(path.join(newDir, 'resources', 'app.asar'));
    if (!exeStat.isFile() || exeStat.size < 1024 * 1024 || !asarStat.isFile() || asarStat.size < 1024 * 1024) {
      return fail('zip-missing', '解压后的更新包缺少主程序或核心文件');
    }
  } catch (_) {
    return fail('zip-missing', '解压后的更新包缺少主程序或核心文件');
  }
  return { ok: true, topDir, newDir, entries: entries.entries };
}

/* ---------- 网络：读取官方校验值 / 下载更新包 ---------- */

/**
 * @param {{ url:string, assetName:string, fetchImpl?:any, timeoutMs?:number }} options
 * @returns {Promise<{ ok:boolean, sha256?:string, code?:string, error?:string }>}
 */
async function fetchSha256(options) {
  const fail = (/** @type {string} */ code, /** @type {string} */ error) => ({ ok: false, code, error });
  if (!isOfficialDownloadUrl(options.url, 'sha256')) return fail('bad-url', '校验文件地址不在官方发布域名内');
  const fetchImpl = 'fetchImpl' in options ? options.fetchImpl : globalThis.fetch;
  if (typeof fetchImpl !== 'function') return fail('unsupported', '当前环境不支持联网');
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Math.max(50, Math.min(15000, Number(options.timeoutMs))) : DEFAULT_SHA_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(options.url, { method: 'GET', redirect: 'follow', signal: controller.signal, headers: { 'User-Agent': 'PromptVault-updater' } });
    if (!res || !res.ok) return fail('http', '读取校验值失败');
    if (res.url && !isAllowedFinalHost(res.url)) return fail('bad-redirect', '校验值地址跳转到非官方域名');
    const text = await res.text();
    if (typeof text !== 'string' || text.length > MAX_SHA_TEXT_CHARS) return fail('too-large', '校验值文件内容异常');
    const sha = parseSha256Text(text, options.assetName);
    if (!sha) return fail('bad-hash', '校验值文件内容无法识别');
    return { ok: true, sha256: sha };
  } catch (err) {
    const name = err && /** @type {any} */ (err).name;
    return name === 'AbortError' ? fail('timeout', '读取校验值超时') : fail('network', '读取校验值失败（请检查网络）');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 解析最终可用的 SHA-256：优先 GitHub API digest，其次官方 .sha256 文件。
 * @param {any} plan
 * @param {{ fetchImpl?:any, timeoutMs?:number }} [opts]
 * @returns {Promise<{ ok:boolean, sha256?:string, source?:string, code?:string, error?:string }>}
 */
async function resolveExpectedSha256(plan, opts) {
  if (plan && plan.digestSha256) {
    const sha = normalizeSha256(plan.digestSha256);
    if (sha) return { ok: true, sha256: sha, source: 'digest' };
  }
  if (!plan || !plan.sha256Url) return { ok: false, code: 'no-hash', error: '发布页缺少更新包校验值，请到发布页手动下载' };
  const r = await fetchSha256({ url: plan.sha256Url, assetName: plan.assetName, fetchImpl: opts && opts.fetchImpl, timeoutMs: opts && opts.timeoutMs });
  return r.ok ? { ok: true, sha256: r.sha256, source: 'sha256-file' } : r;
}

/**
 * @param {string} file
 */
function unlinkQuiet(file) {
  try { fs.unlinkSync(file); } catch (_) {}
}

/**
 * 流式下载官方更新包到本地并强制校验 SHA-256；失败时清理未完成的文件。
 * @param {{ url:string, destFile:string, expectedSha256:string, expectedSize?:number, onProgress?:(received:number,total:number)=>void, signal?:AbortSignal, timeoutMs?:number, fetchImpl?:any, maxBytes?:number }} options
 * @returns {Promise<{ ok:boolean, bytes?:number, sha256?:string, code?:string, error?:string }>}
 */
async function httpDownload(options) {
  const fail = (/** @type {string} */ code, /** @type {string} */ error) => ({ ok: false, code, error });
  if (!isOfficialDownloadUrl(options.url, 'zip')) return fail('bad-url', '更新包地址不是官方发布地址');
  const expected = normalizeSha256(options.expectedSha256);
  if (!expected) return fail('no-hash', '缺少更新包校验值，已停止下载');
  const fetchImpl = 'fetchImpl' in options ? options.fetchImpl : globalThis.fetch;
  if (typeof fetchImpl !== 'function') return fail('unsupported', '当前环境不支持下载');
  const total = Number(options.expectedSize);
  const expectedTotal = Number.isFinite(total) && total >= MIN_ZIP_BYTES ? total : 0;
  const maxBytes = Math.min(Number.isFinite(Number(options.maxBytes)) ? Number(options.maxBytes) : MAX_ZIP_BYTES, MAX_ZIP_BYTES);
  if (expectedTotal > maxBytes) return fail('too-large', '更新包大小超出上限');
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Math.max(1000, Math.min(60 * 60 * 1000, Number(options.timeoutMs))) : DEFAULT_DOWNLOAD_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  const onAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', onAbort);
  }
  /** @type {any} */
  let fh = null;
  let ok = false;
  try {
    const res = await fetchImpl(options.url, { method: 'GET', redirect: 'follow', signal: controller.signal, headers: { 'User-Agent': 'PromptVault-updater' } });
    if (!res || !res.ok) {
      const http = res && Number(res.status);
      return fail('http', '下载更新包失败' + (http ? `（HTTP ${http}）` : ''));
    }
    if (res.url && !isAllowedFinalHost(res.url)) return fail('bad-redirect', '下载地址跳转到非官方域名，已中止');
    const body = /** @type {any} */ (res.body);
    if (!body || typeof body.getReader !== 'function') return fail('no-body', '当前环境无法读取下载内容');
    const reader = body.getReader();
    fh = await fs.promises.open(options.destFile, 'w');
    let received = 0;
    for (;;) {
      const step = await reader.read();
      if (step.done) break;
      const buf = Buffer.from(step.value);
      received += buf.length;
      if (received > maxBytes || (expectedTotal > 0 && received > expectedTotal)) {
        try { await reader.cancel(); } catch (_) {}
        return fail('too-large', '更新包超出预期大小，已中止下载');
      }
      await fh.write(buf);
      if (typeof options.onProgress === 'function') {
        try { options.onProgress(received, expectedTotal); } catch (_) {}
      }
    }
    await fh.close();
    fh = null;
    if (expectedTotal > 0 && received !== expectedTotal) return fail('size-mismatch', '下载不完整（大小与发布信息不一致）');
    if (received < MIN_ZIP_BYTES) return fail('too-small', '下载内容异常偏小');
    const sha = await sha256File(options.destFile);
    if (sha !== expected) return fail('hash-mismatch', '更新包校验失败（SHA-256 不一致），已删除下载文件');
    ok = true;
    return { ok: true, bytes: received, sha256: sha };
  } catch (err) {
    if (timedOut) return fail('timeout', '下载超时，请稍后重试');
    const name = err && /** @type {any} */ (err).name;
    if (name === 'AbortError') return fail('aborted', '已取消更新');
    return fail('network', '下载失败（请检查网络后重试）');
  } finally {
    clearTimeout(timer);
    if (options.signal) { try { options.signal.removeEventListener('abort', onAbort); } catch (_) {} }
    if (fh) { try { await fh.close(); } catch (_) {} }
    if (!ok) unlinkQuiet(options.destFile);
  }
}

/* ---------- 替换脚本（PowerShell） ---------- */

/**
 * 生成实际执行替换的 PowerShell 脚本文本（不含 BOM；写入时加 BOM 供 Windows PowerShell 5.1 正确识别中文路径/消息）。
 * @returns {string}
 */
function buildApplyScript() {
  return [
    'param(',
    '  [Parameter(Mandatory=$true)][string]$AppDir,',
    '  [Parameter(Mandatory=$true)][string]$NewDir,',
    '  [Parameter(Mandatory=$true)][string]$StageDir,',
    '  [int]$WaitPid = 0,',
    '  [Parameter(Mandatory=$true)][string]$LogFile,',
    '  [switch]$NoLaunch',
    ')',
    "$ErrorActionPreference = 'Stop'",
    'function Write-Log([string]$m) {',
    '  try { Add-Content -LiteralPath $LogFile -Value ("[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $m) -Encoding UTF8 } catch {}',
    '}',
    'function Get-ExePath([string]$dir) { Join-Path $dir "PromptVault.exe" }',
    'Write-Log ("start app=" + $AppDir + " new=" + $NewDir + " pid=" + $WaitPid)',
    'try {',
    '  if ($WaitPid -gt 0) {',
    '    $deadline = (Get-Date).AddSeconds(90)',
    '    while ((Get-Date) -lt $deadline) {',
    '      if (-not (Get-Process -Id $WaitPid -ErrorAction SilentlyContinue)) { break }',
    '      Start-Sleep -Milliseconds 300',
    '    }',
    '    if (Get-Process -Id $WaitPid -ErrorAction SilentlyContinue) { throw "old process did not exit in 90s" }',
    '    Start-Sleep -Milliseconds 1200',
    '  }',
    '  if (-not (Test-Path -LiteralPath (Get-ExePath $AppDir))) { throw "current dir missing PromptVault.exe" }',
    '  if (-not (Test-Path -LiteralPath (Get-ExePath $NewDir))) { throw "new dir missing PromptVault.exe" }',
    '  $backup = Join-Path $StageDir "old"',
    '  if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Recurse -Force }',
    '  New-Item -ItemType Directory -Path $backup -Force | Out-Null',
    '  $moved = 0',
    '  try {',
    '    Get-ChildItem -LiteralPath $AppDir -Force | ForEach-Object {',
    '      if ($_.Name -eq "PromptVault-data") { return }',
    '      Move-Item -LiteralPath $_.FullName -Destination (Join-Path $backup $_.Name) -Force',
    '      $script:moved = $script:moved + 1',
    '    }',
    '    Write-Log ("moved-old=" + $moved)',
    '    Get-ChildItem -LiteralPath $NewDir -Force | ForEach-Object {',
    '      Move-Item -LiteralPath $_.FullName -Destination (Join-Path $AppDir $_.Name) -Force',
    '    }',
    '    Write-Log "replaced=ok"',
    '  } catch {',
    '    Write-Log ("replace-failed=" + $_.Exception.Message)',
    '    try {',
    '      Get-ChildItem -LiteralPath $AppDir -Force | ForEach-Object {',
    '        if ($_.Name -eq "PromptVault-data") { return }',
    '        Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue',
    '      }',
    '      Get-ChildItem -LiteralPath $backup -Force | ForEach-Object {',
    '        Move-Item -LiteralPath $_.FullName -Destination (Join-Path $AppDir $_.Name) -Force',
    '      }',
    '      Write-Log "rollback=ok"',
    '    } catch { Write-Log ("rollback-failed=" + $_.Exception.Message) }',
    '    if (-not $NoLaunch) { try { Start-Process -FilePath (Get-ExePath $AppDir) -WorkingDirectory $AppDir } catch {} }',
    '    exit 1',
    '  }',
    '  if (-not $NoLaunch) {',
    '    Start-Process -FilePath (Get-ExePath $AppDir) -WorkingDirectory $AppDir',
    '    Write-Log "launched=ok"',
    '  } else { Write-Log "launch-skipped=test" }',
    '  Remove-Item -LiteralPath $StageDir -Recurse -Force -ErrorAction SilentlyContinue',
    '  Write-Log "done"',
    '  exit 0',
    '} catch {',
    '  Write-Log ("fatal=" + $_.Exception.Message)',
    '  if (-not $NoLaunch) { try { if (Test-Path -LiteralPath (Get-ExePath $AppDir)) { Start-Process -FilePath (Get-ExePath $AppDir) -WorkingDirectory $AppDir } } catch {} }',
    '  exit 2',
    '}',
    '',
  ].join('\r\n');
}

/**
 * 写入替换脚本（UTF-8 BOM + CRLF），Windows PowerShell 5.1 才能正确读取含中文的路径与消息。
 * @param {string} file
 * @returns {string} 写入的脚本路径
 */
function writeApplyScript(file) {
  fs.writeFileSync(file, '\uFEFF' + buildApplyScript(), 'utf8');
  return file;
}

/**
 * 启动替换脚本（脱离父进程，主进程退出后继续执行）。
 * @param {string} scriptPath
 * @param {{ appDir:string, newDir:string, stageDir:string, waitPid:number, logFile:string, noLaunch?:boolean }} params
 * @param {any} [spawnImpl]
 * @returns {{ ok:boolean, pid?:number, code?:string, error?:string }}
 */
function launchApplyScript(scriptPath, params, spawnImpl) {
  if (process.platform !== 'win32' && !spawnImpl) return { ok: false, code: 'platform', error: '自动更新替换脚本仅支持 Windows' };
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  const psExe = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const exe = fs.existsSync(psExe) ? psExe : 'powershell.exe';
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath,
    '-AppDir', params.appDir, '-NewDir', params.newDir, '-StageDir', params.stageDir,
    '-WaitPid', String(params.waitPid || 0), '-LogFile', params.logFile];
  if (params.noLaunch) args.push('-NoLaunch');
  try {
    const runner = spawnImpl || spawn;
    const child = runner(exe, args, { detached: true, stdio: 'ignore', windowsHide: true });
    if (child && typeof child.unref === 'function') child.unref();
    return { ok: true, pid: Number(child && child.pid) || 0 };
  } catch (err) {
    return { ok: false, code: 'spawn', error: String((err && /** @type {any} */ (err).message) || err) };
  }
}

module.exports = {
  RELEASE_DOWNLOAD_PREFIX,
  ALLOWED_DOWNLOAD_HOSTS,
  MIN_ZIP_BYTES,
  MAX_ZIP_BYTES,
  DATA_DIR_NAME,
  normalizeSha256,
  isOfficialDownloadUrl,
  isAllowedFinalHost,
  parseSha256Text,
  planUpdate,
  checkDirWritable,
  stageDirFor,
  resetStage,
  updateLogPath,
  sha256File,
  validateZipEntries,
  validateZipTypes,
  safeExtractZip,
  fetchSha256,
  resolveExpectedSha256,
  httpDownload,
  buildApplyScript,
  writeApplyScript,
  launchApplyScript,
};
