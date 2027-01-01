// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* v0.8.3 主动版本检查、SemVer、不可信发布元数据边界 + 签名就绪检查（零真实网络）。 */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { signingReadiness, certificateName } from './signing-readiness.mjs';

const require = createRequire(import.meta.url);
const U = require('../src/update-check.js');
const passed = [];
const failed = [];
const tests = [];
/** @param {string} name @param {() => any} fn */
function test(name, fn) { tests.push([name, fn]); }

// 与发布无关的纯边界测试：不访问 GitHub，不打开浏览器，不写磁盘。
test('SEMVER_COMPARE', () => {
  assert.deepEqual(U.parseSemver('v1.2.3-rc.1+build.9'), { major: 1, minor: 2, patch: 3, pre: ['rc', '1'] });
  assert.equal(U.parseSemver('1.2'), null);
  assert.equal(U.parseSemver(null), null);
  assert.equal(U.parseSemver('9007199254740993.0.0'), null);
  assert.equal(U.compareSemver('v0.9.0', '0.8.3'), 1);
  assert.equal(U.compareSemver('1.0.0', '1.0.0'), 0);
  assert.equal(U.compareSemver('0.8.3', '0.8.3'), 0);
  assert.equal(U.compareSemver('1.2.9', '1.3.0'), -1);
  assert.equal(U.compareSemver('0.8.3', 'invalid'), null);
  assert.equal(U.compareSemver('1.0.0-rc.1', '1.0.0'), -1);
  assert.equal(U.compareSemver('1.0.0', '1.0.0-rc.1'), 1);
  assert.equal(U.compareSemver('1.0.0-alpha', '1.0.0-alpha.1'), -1);
  assert.equal(U.compareSemver('1.0.0-alpha.1', '1.0.0-alpha'), 1);
  assert.equal(U.compareSemver('1.0.0-1', '1.0.0-alpha'), -1);
  assert.equal(U.compareSemver('1.0.0-alpha', '1.0.0-1'), 1);
  assert.equal(U.compareSemver('1.0.0-2', '1.0.0-10'), -1);
  assert.equal(U.compareSemver('1.0.0-10', '1.0.0-2'), 1);
  assert.equal(U.compareSemver('1.0.0-alpha', '1.0.0-beta'), -1);
  assert.equal(U.compareSemver('1.0.0-beta', '1.0.0-alpha'), 1);
  assert.equal(U.compareSemver('1.0.0-alpha.1', '1.0.0-alpha.1'), 0);
  return { cases: 19 };
});

const release = {
  tag_name: 'v0.9.0',
  name: 'PromptVault\x00 v0.9.0',
  body: '更新说明\x01\x1f',
  draft: false,
  prerelease: false,
  published_at: '2027-01-02T00:00:00Z',
  assets: [
    { name: 'PromptVault-0.9.0-win-x64-portable.zip.sha256', browser_download_url: `https://github.com/${U.RELEASE_REPO}/releases/download/v0.9.0/PromptVault-0.9.0-win-x64-portable.zip.sha256` },
    { name: 'PromptVault-0.9.0-win-x64-portable.zip', size: 123456, browser_download_url: `https://github.com/${U.RELEASE_REPO}/releases/download/v0.9.0/PromptVault-0.9.0-win-x64-portable.zip` },
    { name: 'other.txt', browser_download_url: 'https://example.invalid/other.txt' },
  ],
};

test('NORMALIZE_AVAILABLE_AND_CLEAN_METADATA', () => {
  const r = U.normalizeRelease(release, '0.8.3');
  assert.equal(r.ok, true);
  assert.equal(r.status, 'available');
  assert.equal(r.current, '0.8.3');
  assert.equal(r.latest, '0.9.0');
  assert.equal(r.title, 'PromptVault v0.9.0');
  assert.equal(r.notes, '更新说明');
  assert.equal(r.publishedAt, '2027-01-02T00:00:00.000Z');
  assert.equal(r.releaseUrl, `https://github.com/${U.RELEASE_REPO}/releases/tag/v0.9.0`);
  assert.equal(r.asset.name, 'PromptVault-0.9.0-win-x64-portable.zip');
  assert.equal(r.asset.size, 123456);
  assert.equal(r.asset.downloadUrl, release.assets[1].browser_download_url);
  assert.equal(r.asset.sha256Url, release.assets[0].browser_download_url);
  return { status: r.status, asset: r.asset.name };
});

test('NORMALIZE_CURRENT_AHEAD_AND_REJECT_BAD_RELEASES', () => {
  assert.equal(U.normalizeRelease({ ...release, name: '', assets: [], body: null, published_at: 'not-a-date' }, '0.9.0').status, 'current');
  const ahead = U.normalizeRelease({ ...release, tag_name: 'v0.8.1', name: 123, body: null, assets: 'not-array', published_at: 123 }, '0.8.3-rc.1');
  assert.equal(ahead.status, 'ahead');
  assert.equal(ahead.title, 'v0.8.1');
  assert.equal(ahead.notes, '');
  assert.equal(ahead.publishedAt, null);
  assert.equal(ahead.asset, null);
  assert.equal(U.normalizeRelease(release, 'bad').code, 'invalid-current');
  for (const payload of [null, 42, { ...release, draft: true }, { ...release, prerelease: true }, { ...release, tag_name: 'next' }]) {
    assert.equal(U.normalizeRelease(payload, '0.8.3').code, 'invalid-release');
  }
  return { statuses: ['current', 'ahead'], invalid: 6 };
});

test('NORMALIZE_UNTRUSTED_ASSET_LINKS_AND_DEFAULTS', () => {
  const base = { ...release, assets: [{ name: release.assets[1].name, browser_download_url: 'https://attacker.example/a.zip', size: -5 }] };
  assert.equal(U.normalizeRelease(base, '0.8.3').asset, null);
  const noSha = { ...release, assets: [{ name: release.assets[1].name, browser_download_url: release.assets[1].browser_download_url, size: '9000' }, { name: 'PromptVault-0.9.0-win-x64-portable.zip.sha256', browser_download_url: 'https://attacker.example/sha' }] };
  const r = U.normalizeRelease(noSha, '0.8.3');
  assert.equal(r.asset.size, 9000);
  assert.equal(r.asset.sha256Url, null);
  const odd = { ...release, assets: [{ name: release.assets[1].name, browser_download_url: release.assets[1].browser_download_url }, { name: 'PromptVault-0.9.0-win-x64-portable.zip.sha256', browser_download_url: `http://github.com/${U.RELEASE_REPO}/releases/download/v0.9.0/x.sha256` }, { name: 'PromptVault-0.9.0-win-x64-portable.zip.sha256', browser_download_url: 123 }] };
  const r2 = U.normalizeRelease(odd, '0.8.3');
  assert.equal(r2.asset.size, 0);
  assert.equal(r2.asset.sha256Url, null);
  assert.equal(U.normalizeRelease({ ...release, assets: [null, { name: 42 }] }, '0.8.3').asset, null);
  return { maliciousAssetDropped: true };
});

const mockResponse = (/** @type {any} */ status, /** @type {any} */ body) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});

test('CHECK_REQUESTS_FIXED_API_ONLY_WHEN_CALLED', async () => {
  let seen = null;
  const r = await U.checkForUpdate({
    currentVersion: '0.8.3',
    fetchImpl: async (/** @type {string} */ url, /** @type {any} */ options) => {
      seen = { url, options };
      return mockResponse(200, release);
    },
  });
  assert.equal(r.status, 'available');
  assert.equal(seen.url, U.RELEASE_API);
  assert.equal(seen.options.method, 'GET');
  assert.equal(seen.options.redirect, 'follow');
  assert.equal(seen.options.headers.Accept, 'application/vnd.github+json');
  assert.equal(seen.options.headers['User-Agent'], 'PromptVault/0.8.3');
  assert.ok(seen.options.signal instanceof AbortSignal);
  return { endpoint: seen.url };
});

test('CHECK_HTTP_AND_INVALID_RESPONSE_FAILURES_ARE_SAFE', async () => {
  const run = (/** @type {() => any} */ fetchImpl, /** @type {any} */ extra = {}) => U.checkForUpdate({ currentVersion: '0.8.3', fetchImpl, ...extra });
  assert.equal((await run(async () => mockResponse(404, { message: 'Not Found' }))).code, 'no-release');
  assert.equal((await run(async () => mockResponse(403, {}))).code, 'rate-limited');
  assert.equal((await run(async () => mockResponse(429, {}))).code, 'rate-limited');
  assert.equal((await run(async () => mockResponse(503, {}))).code, 'http');
  assert.equal((await run(async () => null)).code, 'http');
  assert.equal((await run(async () => ({ ok: true, status: 200, text: async () => 123 }))).code, 'invalid-response');
  assert.equal((await run(async () => mockResponse(200, '{bad json'))).code, 'invalid-response');
  assert.equal((await run(async () => mockResponse(200, 'x'.repeat(U.MAX_RESPONSE_CHARS + 1)))).code, 'too-large');
  assert.equal((await run(async () => ({ ok: true, status: 200, text: async () => 'x'.repeat(U.MAX_RESPONSE_CHARS) }))).code, 'invalid-response');
  return { branches: 9 };
});

test('CHECK_ERRORS_TIMEOUT_AND_INPUT_GUARDS', async () => {
  let called = 0;
  const invalid = await U.checkForUpdate({ currentVersion: 'not-a-version', fetchImpl: async () => { called++; return mockResponse(200, release); } });
  assert.equal(invalid.code, 'invalid-current');
  assert.equal(called, 0);
  assert.equal((await U.checkForUpdate({ currentVersion: '0.8.3', fetchImpl: 0 })).code, 'unsupported');
  assert.equal((await U.checkForUpdate({ currentVersion: '0.8.3', fetchImpl: async () => { throw new Error('offline'); } })).code, 'network');
  assert.equal((await U.checkForUpdate({ currentVersion: '0.8.3', fetchImpl: async () => { const e = new Error('aborted'); e.name = 'AbortError'; throw e; } })).code, 'timeout');
  const slow = await U.checkForUpdate({
    currentVersion: '0.8.3', timeoutMs: 10,
    fetchImpl: (/** @type {string} */ _url, /** @type {any} */ opts) => new Promise((_resolve, reject) => {
      opts.signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; reject(e); });
    }),
  });
  assert.equal(slow.code, 'timeout');
  const clamped = await U.checkForUpdate({ currentVersion: '0.8.3', timeoutMs: 'bad', fetchImpl: async () => mockResponse(200, release) });
  assert.equal(clamped.ok, true);
  return { networkNeverNeeded: true };
});

test('SIGNING_READINESS_NEVER_ECHOES_SECRETS', () => {
  assert.equal(signingReadiness({}).ready, false);
  assert.equal(signingReadiness({ WIN_CSC_LINK: 'C:\\keys\\release.pfx' }).ready, false);
  assert.equal(signingReadiness({ WIN_CSC_LINK: 'C:\\keys\\release.pfx', WIN_CSC_KEY_PASSWORD: 'top-secret' }).ready, true);
  assert.equal(signingReadiness({ CSC_LINK: 'release.p12', CSC_KEY_PASSWORD: 'x' }).ready, true);
  const remote = signingReadiness({ WIN_CSC_LINK: 'https://keys.example/release.pfx?sig=SECRET', WIN_CSC_KEY_PASSWORD: 'x' });
  assert.equal(remote.ready, true);
  assert.equal(remote.source.includes('SECRET'), false);
  assert.equal(certificateName('http://[bad'), '远程地址（格式待检查）');
  assert.equal(certificateName('not-a-path'), '内联数据（10 字符）');
  assert.equal(certificateName(''), '');
  return { ready: true, secretLeaked: false };
});

for (const [name, fn] of tests) {
  try {
    const detail = await fn();
    passed.push(name);
    console.log('PASS', name, detail === undefined ? '' : JSON.stringify(detail));
  } catch (err) {
    failed.push(name);
    console.log('FAIL', name, err && err.stack ? err.stack : err);
  }
}
console.log(`update-check: ${passed.length} passed, ${failed.length} failed`);
process.exitCode = failed.length ? 1 : 0;
