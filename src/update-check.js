// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/**
 * v0.8.3 · 主动检查 GitHub 正式版（只读、无静默网络、无自动安装）。
 *
 * 核心写作/OCR/团队同步完全不依赖本模块。只有用户在设置里点击「检查更新」时，
 * 主进程才向固定仓库的公开 Releases API 发一次 GET；结果经严格归一化后交给
 * 界面显示。应用不下载、不解压、不执行远端文件，也不改动用户数据。
 */
'use strict';

const RELEASE_REPO = 'h270009877/PromptVault-First-project';
const RELEASE_PAGE = `https://github.com/${RELEASE_REPO}/releases/latest`;
const RELEASE_API = `https://api.github.com/repos/${RELEASE_REPO}/releases/latest`;
const RELEASE_DOWNLOAD_PREFIX = `https://github.com/${RELEASE_REPO}/releases/download/`;
const MAX_RESPONSE_CHARS = 512 * 1024;

/**
 * @typedef {{ major:number, minor:number, patch:number, pre:string[] }} Semver
 * @typedef {{ ok:true, status:'available'|'current'|'ahead', current:string, latest:string,
 *   title:string, notes:string, publishedAt:string|null, releaseUrl:string,
 *   asset:{name:string,size:number,downloadUrl:string,sha256Url:string|null,digest:string|null}|null }} UpdateOk
 * @typedef {{ ok:false, code:string, error:string }} UpdateFailure
 */

/**
 * 解析常见 SemVer（允许 v 前缀、预发布标记和 +build 元数据）。
 * @param {unknown} raw
 * @returns {Semver|null}
 */
function parseSemver(raw) {
  if (typeof raw !== 'string') return null;
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(raw.trim());
  if (!m) return null;
  const parts = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (parts.some((n) => !Number.isSafeInteger(n) || n < 0)) return null;
  return { major: parts[0], minor: parts[1], patch: parts[2], pre: m[4] ? m[4].split('.') : [] };
}

/**
 * @param {Semver} left
 * @param {Semver} right
 */
function compareParsed(left, right) {
  for (const key of /** @type {const} */ (['major', 'minor', 'patch'])) {
    if (left[key] !== right[key]) return left[key] > right[key] ? 1 : -1;
  }
  if (!left.pre.length && !right.pre.length) return 0;
  if (!left.pre.length) return 1;
  if (!right.pre.length) return -1;
  const n = Math.max(left.pre.length, right.pre.length);
  for (let i = 0; i < n; i++) {
    const a = left.pre[i];
    const b = right.pre[i];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    if (a === b) continue;
    const an = /^\d+$/.test(a);
    const bn = /^\d+$/.test(b);
    if (an && bn) return Number(a) > Number(b) ? 1 : -1;
    if (an !== bn) return an ? -1 : 1;
    return a > b ? 1 : -1;
  }
  return 0;
}

/**
 * @param {unknown} a
 * @param {unknown} b
 * @returns {number|null} 无效版本号返回 null
 */
function compareSemver(a, b) {
  const left = parseSemver(a);
  const right = parseSemver(b);
  if (!left || !right) return null;
  return compareParsed(left, right);
}

/**
 * @param {unknown} value
 * @param {number} max
 */
function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
}

/**
 * @param {unknown} value
 * @returns {string|null}
 */
function safeDownloadUrl(value) {
  if (typeof value !== 'string' || !value.startsWith(RELEASE_DOWNLOAD_PREFIX)) return null;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && u.hostname === 'github.com' && u.pathname.startsWith(`/${RELEASE_REPO}/releases/download/`) ? u.href : null;
  } catch (_) {
    return null;
  }
}

/**
 * 把 GitHub Releases API 的不可信 JSON 归一化成最小、可序列化的界面数据。
 * @param {any} payload
 * @param {unknown} currentVersion
 * @returns {UpdateOk|UpdateFailure}
 */
function normalizeRelease(payload, currentVersion) {
  const current = parseSemver(currentVersion);
  if (!current) return { ok: false, code: 'invalid-current', error: '当前版本号无效' };
  if (!payload || typeof payload !== 'object' || payload.draft === true || payload.prerelease === true) {
    return { ok: false, code: 'invalid-release', error: '公开渠道暂未返回正式版本' };
  }
  const latest = parseSemver(payload.tag_name);
  if (!latest) return { ok: false, code: 'invalid-release', error: '公开版本号格式无法识别' };
  const currentText = String(currentVersion).trim();
  const latestText = String(payload.tag_name).trim();
  const cmp = compareParsed(latest, current);
  /** @type {'available'|'current'|'ahead'} */
  const status = cmp > 0 ? 'available' : cmp === 0 ? 'current' : 'ahead';
  const assets = Array.isArray(payload.assets) ? payload.assets : [];
  const zip = assets.find((a) => a && typeof a.name === 'string' && /^PromptVault-\d+\.\d+\.\d+-win-x64-portable\.zip$/.test(a.name));
  let asset = null;
  if (zip) {
    const downloadUrl = safeDownloadUrl(zip.browser_download_url);
    if (downloadUrl) {
      const m = /^PromptVault-\d+\.\d+\.\d+-win-x64-portable\.zip/.exec(zip.name);
      const shaName = m ? m[0] + '.sha256' : '';
      const sha = assets.find((a) => a && a.name === shaName);
      asset = {
        name: cleanText(zip.name, 120),
        size: Number.isFinite(Number(zip.size)) && Number(zip.size) >= 0 ? Number(zip.size) : 0,
        downloadUrl,
        sha256Url: sha ? safeDownloadUrl(sha.browser_download_url) : null,
        // v0.8.4：GitHub Release 资产的 SHA-256 摘要（"sha256:<64 hex>"）；不是合法格式时置 null，
        // 由 updater 回退读取官方 .sha256 文件；两者都没有则拒绝自动更新。
        digest: typeof zip.digest === 'string' && /^sha256:[0-9a-f]{64}$/i.test(zip.digest) ? zip.digest.toLowerCase() : null,
      };
    }
  }
  const published = typeof payload.published_at === 'string' && !Number.isNaN(Date.parse(payload.published_at))
    ? new Date(payload.published_at).toISOString() : null;
  return {
    ok: true,
    status,
    current: currentText.replace(/^v/, ''),
    latest: latestText.replace(/^v/, ''),
    title: cleanText(payload.name, 120) || latestText,
    notes: cleanText(payload.body, 6000),
    publishedAt: published,
    releaseUrl: `https://github.com/${RELEASE_REPO}/releases/tag/${encodeURIComponent(latestText)}`,
    asset,
  };
}

/**
 * @param {string} code
 * @param {string} error
 * @returns {UpdateFailure}
 */
function failure(code, error) { return { ok: false, code, error }; }

/**
 * 仅由主进程用固定仓库调用；fetchImpl 可注入是为了可重复纯函数测试。
 * @param {{ currentVersion:unknown, fetchImpl?:any, timeoutMs?:number, apiUrl?:string }} options
 * @returns {Promise<UpdateOk|UpdateFailure>}
 */
async function checkForUpdate(options) {
  const currentVersion = options.currentVersion;
  if (!parseSemver(currentVersion)) return failure('invalid-current', '当前版本号无效');
  const fetchImpl = 'fetchImpl' in options ? options.fetchImpl : globalThis.fetch;
  if (typeof fetchImpl !== 'function') return failure('unsupported', '当前环境不支持联网检查');
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Math.max(10, Math.min(15000, Number(options.timeoutMs))) : 8000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(options.apiUrl || RELEASE_API, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'PromptVault/' + String(currentVersion).replace(/^v/, '') },
      signal: controller.signal,
      redirect: 'follow',
    });
    if (!res || !res.ok) {
      const http = res && Number(res.status);
      if (http === 404) return failure('no-release', '公开渠道暂未发布正式版本');
      return failure(http === 403 || http === 429 ? 'rate-limited' : 'http', 'GitHub 暂时无法访问' + (http ? `（HTTP ${http}）` : ''));
    }
    const text = await res.text();
    if (typeof text !== 'string') return failure('invalid-response', 'GitHub 返回了无法识别的内容');
    if (text.length > MAX_RESPONSE_CHARS) return failure('too-large', 'GitHub 返回内容异常偏大，已停止解析');
    let payload;
    try { payload = JSON.parse(text); } catch (_) { return failure('invalid-response', 'GitHub 返回了无法识别的内容'); }
    return normalizeRelease(payload, currentVersion);
  } catch (err) {
    if (err && /** @type {any} */ (err).name === 'AbortError') return failure('timeout', '检查超时，请稍后再试');
    return failure('network', '联网检查失败（请检查网络或 GitHub 是否可达）');
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  RELEASE_REPO,
  RELEASE_PAGE,
  RELEASE_API,
  RELEASE_DOWNLOAD_PREFIX,
  MAX_RESPONSE_CHARS,
  parseSemver,
  compareSemver,
  normalizeRelease,
  checkForUpdate,
};
