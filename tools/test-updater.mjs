// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* v0.8.4 自动更新器：URL/校验值/计划校验、流式下载与 SHA-256、zip 条目安全、真实解压与真实 PowerShell 替换（-NoLaunch）。
   全程不触网（下载用注入 fetch 的 ReadableStream 假响应）；替换测试在临时目录内进行，不触碰真实软件目录。 */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const U = require('../src/updater.js');

const REPO = 'h270009877/PromptVault-First-project';
const PREFIX = `https://github.com/${REPO}/releases/download/`;
const ASSET = 'PromptVault-0.9.0-win-x64-portable.zip';
const ZIP_URL = `${PREFIX}v0.9.0/${ASSET}`;
const SHA_URL = `${ZIP_URL}.sha256`;
const SHA = 'a'.repeat(64);
const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-updater-test-'));
const passed = [];
const failed = [];
/** @type {Array<[string, () => any]>} */
const tests = [];
/** @param {string} name @param {() => any} fn */
function test(name, fn) { tests.push([name, fn]); }
const rm = (/** @type {string} */ p) => { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} };

function makeAppDir(/** @type {string} */ name) {
  const dir = path.join(TMP_ROOT, name);
  rm(dir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'PromptVault.exe'), 'MZ-stub');
  return dir;
}
/** @param {string} name @returns {any} */
function goodRelease(name = ASSET) {
  return {
    ok: true, status: 'available', current: '0.8.4', latest: '0.9.0',
    asset: { name, size: 200 * 1024 * 1024, downloadUrl: ZIP_URL, sha256Url: SHA_URL, digest: 'sha256:' + SHA },
  };
}

/* ---------- 1. 纯函数：校验值与 URL ---------- */
test('SHA_AND_URL_GUARDS', () => {
  assert.equal(U.normalizeSha256('sha256:' + SHA), SHA);
  assert.equal(U.normalizeSha256(SHA.toUpperCase()), SHA);
  assert.equal(U.normalizeSha256('sha256:' + 'g'.repeat(64)), null);
  assert.equal(U.normalizeSha256('abc'), null);
  assert.equal(U.normalizeSha256(null), null);
  assert.equal(U.isOfficialDownloadUrl(ZIP_URL, 'zip'), true);
  assert.equal(U.isOfficialDownloadUrl(SHA_URL, 'sha256'), true);
  assert.equal(U.isOfficialDownloadUrl(SHA_URL, 'zip'), false);
  assert.equal(U.isOfficialDownloadUrl(ZIP_URL, 'sha256'), false);
  assert.equal(U.isOfficialDownloadUrl(ZIP_URL.replace('https:', 'http:'), 'zip'), false);
  assert.equal(U.isOfficialDownloadUrl(ZIP_URL.replace('github.com', 'github.com.evil.example'), 'zip'), false);
  assert.equal(U.isOfficialDownloadUrl(`${PREFIX}v0.9.0/${ASSET}?x=1`, 'zip'), false);
  assert.equal(U.isOfficialDownloadUrl(`${PREFIX}v0.9.0/${ASSET}#frag`, 'zip'), false);
  assert.equal(U.isOfficialDownloadUrl(`${PREFIX}v0.9.0/Other-0.9.0-win-x64-portable.zip`, 'zip'), false);
  assert.equal(U.isOfficialDownloadUrl(`${PREFIX}v0.9.0/PromptVault-0.9-win-x64-portable.zip`, 'zip'), false);
  assert.equal(U.isOfficialDownloadUrl('https://evil.example/PromptVault-0.9.0-win-x64-portable.zip', 'zip'), false);
  assert.equal(U.isOfficialDownloadUrl(42, 'zip'), false);
  assert.equal(U.isAllowedFinalHost('https://github.com/x'), true);
  assert.equal(U.isAllowedFinalHost('https://objects.githubusercontent.com/x'), true);
  assert.equal(U.isAllowedFinalHost('https://release-assets.githubusercontent.com/x'), true);
  assert.equal(U.isAllowedFinalHost('https://evil.example/x'), false);
  assert.equal(U.isAllowedFinalHost('http://github.com/x'), false);
  assert.equal(U.parseSha256Text(`${SHA}  ${ASSET}\n`, ASSET), SHA);
  assert.equal(U.parseSha256Text(`${SHA.toUpperCase()} *${ASSET}`, ASSET), SHA);
  assert.equal(U.parseSha256Text(`${SHA}  PromptVault-0.8.0-win-x64-portable.zip`, ASSET), null);
  assert.equal(U.parseSha256Text('no hex here', ASSET), null);
  assert.equal(U.parseSha256Text('x'.repeat(9000) + SHA, ASSET), null);
  return { urlGuards: 17 };
});

/* ---------- 2. planUpdate ---------- */
test('PLAN_UPDATE_GUARDS', () => {
  const appDir = makeAppDir('plan-app');
  const ctx = { version: '0.8.4', appDir, isPackaged: true, platform: 'win32' };
  const ok = U.planUpdate(goodRelease(), ctx);
  assert.equal(ok.ok, true);
  assert.equal(ok.version, '0.9.0');
  assert.equal(ok.digestSha256, SHA);
  assert.equal(ok.sha256Url, SHA_URL);
  assert.equal(U.planUpdate(goodRelease(), { ...ctx, isPackaged: false }).code, 'dev');
  assert.equal(U.planUpdate(goodRelease(), { ...ctx, platform: 'linux' }).code, 'platform');
  assert.equal(U.planUpdate(goodRelease(), { ...ctx, appDir: path.join(TMP_ROOT, 'missing-dir') }).code, 'not-dir-edition');
  assert.equal(U.planUpdate({ ...goodRelease(), ok: false, error: '网络失败' }, ctx).code, 'check-failed');
  assert.equal(U.planUpdate({ ...goodRelease(), status: 'current' }, ctx).code, 'no-update');
  const badName = goodRelease('PromptVault-0.9.1-win-x64-portable.zip');
  assert.equal(U.planUpdate(badName, ctx).code, 'bad-asset');
  const noAsset = { ...goodRelease(), asset: null };
  assert.equal(U.planUpdate(noAsset, ctx).code, 'no-asset');
  const badUrl = goodRelease();
  badUrl.asset.downloadUrl = 'https://evil.example/' + ASSET;
  assert.equal(U.planUpdate(badUrl, ctx).code, 'bad-url');
  const small = goodRelease();
  small.asset.size = 10;
  assert.equal(U.planUpdate(small, ctx).code, 'bad-size');
  const huge = goodRelease();
  huge.asset.size = 900 * 1024 * 1024;
  assert.equal(U.planUpdate(huge, ctx).code, 'bad-size');
  const noHash = goodRelease();
  noHash.asset.digest = 'md5:abc';
  noHash.asset.sha256Url = 'https://evil.example/x.sha256';
  assert.equal(U.planUpdate(noHash, ctx).code, 'no-hash');
  const onlySha = goodRelease();
  onlySha.asset.digest = null;
  const r2 = U.planUpdate(onlySha, ctx);
  assert.equal(r2.ok, true);
  assert.equal(r2.digestSha256, null);
  assert.equal(U.planUpdate({ ...goodRelease(), latest: 'next' }, ctx).code, 'bad-version');
  return { planGuards: 13 };
});

/* ---------- 3. 校验值解析优先级 ---------- */
test('RESOLVE_SHA_PREFERS_DIGEST_THEN_SHA_FILE', async () => {
  const plan = U.planUpdate(goodRelease(), { version: '0.8.4', appDir: makeAppDir('sha-app'), isPackaged: true, platform: 'win32' });
  let fetched = 0;
  const r1 = await U.resolveExpectedSha256(plan, { fetchImpl: async () => { fetched++; return new Response(SHA); } });
  assert.equal(r1.ok, true);
  assert.equal(r1.source, 'digest');
  assert.equal(fetched, 0);
  const p2 = { ...plan, digestSha256: null };
  const r2 = await U.resolveExpectedSha256(p2, { fetchImpl: async () => new Response(`${SHA}  ${ASSET}\n`) });
  assert.equal(r2.ok, true);
  assert.equal(r2.source, 'sha256-file');
  const r3 = await U.resolveExpectedSha256(p2, { fetchImpl: async () => new Response('bad', { status: 404 }) });
  assert.equal(r3.code, 'http');
  const r4 = await U.resolveExpectedSha256(p2, { fetchImpl: async () => new Response(`${'b'.repeat(64)}  PromptVault-0.8.0-win-x64-portable.zip`) });
  assert.equal(r4.code, 'bad-hash');
  const r5 = await U.resolveExpectedSha256({ ...plan, digestSha256: null, sha256Url: 'https://evil.example/x.sha256' }, {});
  assert.equal(r5.code, 'bad-url');
  return { digestFirst: true, fallback: 'sha256-file' };
});

/* ---------- 4. 流式下载 ---------- */
/**
 * @param {Buffer} data
 * @param {any} [extra]
 */
function fakeResponse(data, extra = {}) {
  let offset = 0;
  const signal = extra.signal;
  /** @type {any} */
  const opts = extra.options || {};
  const stream = new ReadableStream({
    pull(controller) {
      if (signal && signal.aborted) {
        const e = new Error('aborted');
        e.name = 'AbortError';
        controller.error(e);
        return;
      }
      if (offset >= data.length) { controller.close(); return; }
      const chunk = data.subarray(offset, offset + 64 * 1024);
      offset += chunk.length;
      controller.enqueue(new Uint8Array(chunk));
    },
  });
  void opts;
  return new Response(stream, { status: extra.status || 200, headers: { 'content-type': 'application/octet-stream' } });
}
const PAYLOAD = Buffer.alloc(U.MIN_ZIP_BYTES + 512, 0x41);
const PAYLOAD_SHA = crypto.createHash('sha256').update(PAYLOAD).digest('hex');

test('HTTP_DOWNLOAD_STREAM_VERIFY_PROGRESS', async () => {
  const dest = path.join(TMP_ROOT, 'dl-ok.zip');
  const progress = [];
  let seenSignal = null;
  const r = await U.httpDownload({
    url: ZIP_URL, destFile: dest, expectedSha256: PAYLOAD_SHA, expectedSize: PAYLOAD.length,
    onProgress: (received, total) => progress.push([received, total]),
    fetchImpl: async (/** @type {string} */ _url, /** @type {any} */ options) => { seenSignal = options.signal; return fakeResponse(PAYLOAD, { signal: options.signal, options }); },
  });
  assert.equal(r.ok, true);
  assert.equal(r.bytes, PAYLOAD.length);
  assert.equal(r.sha256, PAYLOAD_SHA);
  assert.equal(fs.statSync(dest).size, PAYLOAD.length);
  assert.ok(progress.length >= 2);
  assert.equal(progress[progress.length - 1][1], PAYLOAD.length);
  assert.ok(seenSignal instanceof AbortSignal);
  return { chunks: progress.length };
});

test('HTTP_DOWNLOAD_REJECTIONS_CLEAN_FAILED_FILE', async () => {
  const mk = (/** @type {string} */ n) => path.join(TMP_ROOT, n);
  const run = async (/** @type {any} */ opts) => U.httpDownload({ url: ZIP_URL, destFile: mk('dl-reject.zip'), onProgress: () => {}, ...opts });
  const noHash = await run({ expectedSha256: 'bad' });
  assert.equal(noHash.code, 'no-hash');
  const badUrl = await U.httpDownload({ url: 'https://evil.example/x.zip', destFile: mk('dl-badurl.zip'), expectedSha256: PAYLOAD_SHA });
  assert.equal(badUrl.code, 'bad-url');
  const badSha = await run({ expectedSha256: 'b'.repeat(64), expectedSize: PAYLOAD.length, fetchImpl: async () => new Response(PAYLOAD) });
  assert.equal(badSha.code, 'hash-mismatch');
  assert.equal(fs.existsSync(mk('dl-reject.zip')), false);
  const tooLarge = await run({ expectedSha256: PAYLOAD_SHA, expectedSize: 0, maxBytes: 1024, fetchImpl: async () => new Response(PAYLOAD) });
  assert.equal(tooLarge.code, 'too-large');
  const mismatch = await run({ expectedSha256: PAYLOAD_SHA, expectedSize: PAYLOAD.length + 100, fetchImpl: async () => new Response(PAYLOAD) });
  assert.equal(mismatch.code, 'size-mismatch');
  const tiny = await run({ expectedSha256: PAYLOAD_SHA, expectedSize: 0, fetchImpl: async () => new Response(Buffer.alloc(16, 1)) });
  assert.equal(tiny.code, 'too-small');
  const http404 = await run({ expectedSha256: PAYLOAD_SHA, expectedSize: PAYLOAD.length, fetchImpl: async () => new Response('nope', { status: 404 }) });
  assert.equal(http404.code, 'http');
  const badRedirect = await run({
    expectedSha256: PAYLOAD_SHA, expectedSize: PAYLOAD.length,
    fetchImpl: async () => { const res = new Response(PAYLOAD); Object.defineProperty(res, 'url', { value: 'https://evil.example/file.zip' }); return res; },
  });
  assert.equal(badRedirect.code, 'bad-redirect');
  const net = await run({ expectedSha256: PAYLOAD_SHA, expectedSize: PAYLOAD.length, fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(net.code, 'network');
  const unsupported = await U.httpDownload({ url: ZIP_URL, destFile: mk('dl-unsup.zip'), expectedSha256: PAYLOAD_SHA, fetchImpl: 0 });
  assert.equal(unsupported.code, 'unsupported');
  const noBody = await run({ expectedSha256: PAYLOAD_SHA, expectedSize: PAYLOAD.length, fetchImpl: async () => ({ ok: true, status: 200, body: null }) });
  assert.equal(noBody.code, 'no-body');
  const preAbort = new AbortController();
  preAbort.abort();
  const aborted = await run({ expectedSha256: PAYLOAD_SHA, expectedSize: PAYLOAD.length, signal: preAbort.signal, fetchImpl: async (/** @type {any} */ _u, /** @type {any} */ o) => fakeResponse(PAYLOAD, { signal: o.signal, options: o }) });
  assert.equal(aborted.code, 'aborted');
  return { rejections: 12 };
});

/* ---------- 5. zip 条目安全（纯函数） ---------- */
test('ZIP_ENTRY_AND_TYPE_VALIDATION', () => {
  const top = 'PromptVault-0.9.0-免安装目录版-精简版';
  const good = [
    `${top}/`,
    `${top}/PromptVault.exe`,
    `${top}/resources/app.asar`,
    `${top}/resources/`,
    `${top}/使用说明.txt`,
  ].join('\n');
  const ok = U.validateZipEntries(good, top);
  assert.equal(ok.ok, true);
  assert.equal(ok.entries, 5);
  assert.equal(U.validateZipEntries(good.replace(`${top}/使用说明.txt`, `${top}/../evil.txt`), top).reason, 'traversal');
  assert.equal(U.validateZipEntries(`/etc/passwd\n${good}`, top).reason, 'absolute');
  assert.equal(U.validateZipEntries(`C:\\Windows\\x\n${good}`, top).reason, 'absolute');
  assert.equal(U.validateZipEntries(good.replace(top, 'OtherTop'), top).reason, 'top-dir');
  assert.equal(U.validateZipEntries(good.replace(`${top}/PromptVault.exe\n`, ''), top).reason, 'missing-files');
  assert.equal(U.validateZipEntries(good.replace(`${top}/resources/app.asar\n`, ''), top).reason, 'missing-files');
  assert.equal(U.validateZipEntries('x', top).reason, 'too-few');
  assert.equal(U.validateZipEntries(null, top).reason, 'empty');
  assert.equal(U.validateZipEntries(good.replace('使用说明.txt', 'a\0b.txt'), top).reason, 'nul');
  assert.equal(U.validateZipTypes('-rw-r--r--  0 u g 10 Jan 1 a\n drwxr-xr-x  0 u g 0 Jan 1 dir/\n').ok, true);
  assert.equal(U.validateZipTypes('lrwxrwxrwx  0 u g 4 Jan 1 link -> /etc').reason, 'link');
  assert.equal(U.validateZipTypes('hrw-r--r--  0 u g 4 Jan 1 hard').reason, 'link');
  assert.equal(U.validateZipTypes('').reason, 'empty');
  return { entries: 5, badReasons: 8 };
});

/* ---------- 6. 真实 zip 解压 ---------- */
function makeZip(/** @type {string} */ rootDir, /** @type {string} */ topDir, /** @type {string} */ zipPath, /** @type {Array<[string, number|string]>} */ files) {
  rm(rootDir); rm(zipPath);
  fs.mkdirSync(path.join(rootDir, topDir, 'resources'), { recursive: true });
  for (const [rel, content] of files) {
    const p = path.join(rootDir, topDir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    if (typeof content === 'number') fs.writeFileSync(p, Buffer.alloc(content, 0x5a));
    else fs.writeFileSync(p, content);
  }
  execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-c', '-f', zipPath, '-C', rootDir, topDir], { encoding: 'utf8', windowsHide: true });
}

test('SAFE_EXTRACT_REAL_ZIP_AND_LAYOUT_REJECTION', async () => {
  const root = path.join(TMP_ROOT, 'zip-src');
  const zipPath = path.join(TMP_ROOT, 'good.zip');
  const topDir = 'PromptVault-0.9.0-免安装目录版-精简版';
  makeZip(root, topDir, zipPath, [['PromptVault.exe', U.MIN_ZIP_BYTES + 10], ['resources/app.asar', U.MIN_ZIP_BYTES + 20], ['使用说明.txt', '说明']]);
  const out1 = path.join(TMP_ROOT, 'extract-ok');
  rm(out1);
  const r = await U.safeExtractZip(zipPath, out1);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(path.basename(r.newDir), topDir);
  assert.equal(r.entries >= 4, true);
  assert.equal(fs.statSync(path.join(r.newDir, 'PromptVault.exe')).size, U.MIN_ZIP_BYTES + 10);
  assert.equal(fs.existsSync(path.join(r.newDir, 'resources', 'app.asar')), true);
  // 顶层结构不对（把文件直接放 zip 根）→ 拒绝
  const badRoot = path.join(TMP_ROOT, 'zip-bad');
  const badZip = path.join(TMP_ROOT, 'bad-layout.zip');
  rm(badRoot); rm(badZip);
  fs.mkdirSync(badRoot, { recursive: true });
  fs.writeFileSync(path.join(badRoot, 'loose.txt'), 'x');
  execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-c', '-f', badZip, '-C', badRoot, 'loose.txt'], { encoding: 'utf8', windowsHide: true });
  const rBad = await U.safeExtractZip(badZip, path.join(TMP_ROOT, 'extract-bad'));
  assert.equal(rBad.ok, false);
  // 缺少主程序 → 拒绝
  const missRoot = path.join(TMP_ROOT, 'zip-miss');
  const missZip = path.join(TMP_ROOT, 'missing-exe.zip');
  makeZip(missRoot, 'PromptVault-0.9.0-test', missZip, [['resources/app.asar', U.MIN_ZIP_BYTES + 5]]);
  const rMiss = await U.safeExtractZip(missZip, path.join(TMP_ROOT, 'extract-miss'));
  assert.equal(rMiss.ok, false);
  assert.equal(rMiss.code, 'zip-unsafe');
  // 不是 zip → 失败但不崩
  const junk = path.join(TMP_ROOT, 'junk.zip');
  fs.writeFileSync(junk, 'not a zip at all');
  const rJunk = await U.safeExtractZip(junk, path.join(TMP_ROOT, 'extract-junk'));
  assert.equal(rJunk.ok, false);
  return { extracted: r.entries, rejected: true };
});

/* ---------- 7. 真实 PowerShell 替换（NoLaunch）与回滚 ---------- */
test('POWERSHELL_APPLY_REPLACES_PROGRAM_KEEPS_DATA', () => {
  const base = path.join(TMP_ROOT, 'apply');
  rm(base);
  const appDir = path.join(base, 'PromptVault-0.8.4-免安装目录版-精简版');
  const stage = path.join(base, '.promptvault-update-0.9.0');
  const topDir = 'PromptVault-0.9.0-免安装目录版-精简版';
  const newDir = path.join(stage, 'extract', topDir);
  fs.mkdirSync(path.join(appDir, 'resources'), { recursive: true });
  fs.mkdirSync(path.join(appDir, 'PromptVault-data'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'PromptVault.exe'), 'OLD-EXE');
  fs.writeFileSync(path.join(appDir, 'resources', 'app.asar'), 'OLD-ASAR');
  fs.writeFileSync(path.join(appDir, 'old-only.txt'), 'old');
  fs.writeFileSync(path.join(appDir, 'PromptVault-data', 'keep.db'), 'KEEP-DATA');
  fs.mkdirSync(path.join(newDir, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(newDir, 'PromptVault.exe'), 'NEW-EXE');
  fs.writeFileSync(path.join(newDir, 'resources', 'app.asar'), 'NEW-ASAR');
  fs.writeFileSync(path.join(newDir, 'new-only.txt'), 'new');
  const script = U.writeApplyScript(path.join(stage, 'apply-update.ps1'));
  const head = fs.readFileSync(script);
  assert.equal(head[0], 0xef); assert.equal(head[1], 0xbb); assert.equal(head[2], 0xbf);
  const logFile = path.join(TMP_ROOT, 'apply-ok.log');
  rm(logFile);
  const psExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const rr = spawnSync(psExe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
    '-AppDir', appDir, '-NewDir', newDir, '-StageDir', stage, '-WaitPid', '0', '-LogFile', logFile, '-NoLaunch'], { encoding: 'utf8', timeout: 120000, windowsHide: true });
  assert.equal(rr.status, 0, String(rr.stderr || rr.stdout));
  assert.equal(fs.readFileSync(path.join(appDir, 'PromptVault.exe'), 'utf8'), 'NEW-EXE');
  assert.equal(fs.readFileSync(path.join(appDir, 'resources', 'app.asar'), 'utf8'), 'NEW-ASAR');
  assert.equal(fs.readFileSync(path.join(appDir, 'new-only.txt'), 'utf8'), 'new');
  assert.equal(fs.existsSync(path.join(appDir, 'old-only.txt')), false);
  assert.equal(fs.readFileSync(path.join(appDir, 'PromptVault-data', 'keep.db'), 'utf8'), 'KEEP-DATA');
  assert.equal(fs.existsSync(stage), false, '阶段目录应被清理');
  const log = fs.readFileSync(logFile, 'utf8');
  assert.ok(log.includes('replaced=ok'));
  assert.ok(log.includes('launch-skipped=test'));
  assert.ok(log.includes('done'));
  return { replaced: true, dataKept: true };
});

test('POWERSHELL_APPLY_MISSING_NEW_EXE_DOES_NOT_TOUCH_OLD', () => {
  const base = path.join(TMP_ROOT, 'apply-fail');
  rm(base);
  const appDir = path.join(base, 'app');
  const stage = path.join(base, '.promptvault-update-0.9.0');
  const newDir = path.join(stage, 'extract', 'new');
  fs.mkdirSync(path.join(appDir, 'resources'), { recursive: true });
  fs.mkdirSync(path.join(appDir, 'PromptVault-data'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'PromptVault.exe'), 'OLD-EXE');
  fs.writeFileSync(path.join(appDir, 'resources', 'app.asar'), 'OLD-ASAR');
  fs.writeFileSync(path.join(appDir, 'PromptVault-data', 'keep.db'), 'KEEP-DATA');
  fs.mkdirSync(path.join(newDir, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(newDir, 'resources', 'app.asar'), 'NEW-ASAR');
  const script = U.writeApplyScript(path.join(stage, 'apply-update.ps1'));
  const logFile = path.join(TMP_ROOT, 'apply-fail.log');
  rm(logFile);
  const psExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const rr = spawnSync(psExe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
    '-AppDir', appDir, '-NewDir', newDir, '-StageDir', stage, '-WaitPid', '0', '-LogFile', logFile, '-NoLaunch'], { encoding: 'utf8', timeout: 120000, windowsHide: true });
  assert.equal(rr.status, 2, String(rr.stderr || rr.stdout));
  assert.equal(fs.readFileSync(path.join(appDir, 'PromptVault.exe'), 'utf8'), 'OLD-EXE');
  assert.equal(fs.readFileSync(path.join(appDir, 'resources', 'app.asar'), 'utf8'), 'OLD-ASAR');
  assert.equal(fs.readFileSync(path.join(appDir, 'PromptVault-data', 'keep.db'), 'utf8'), 'KEEP-DATA');
  assert.ok(fs.readFileSync(logFile, 'utf8').includes('new dir missing PromptVault.exe'));
  return { fatalNoDamage: true };
});

test('HELPERS_AND_SCRIPT_TEXT', () => {
  const dir = makeAppDir('writable-app');
  assert.equal(U.checkDirWritable(dir).ok, true);
  assert.equal(U.checkDirWritable(path.join(TMP_ROOT, 'no-such-dir')).ok, false);
  const stage = U.stageDirFor('C:\\Apps\\PromptVault-0.8.4', '0.9.0');
  assert.equal(path.basename(stage), '.promptvault-update-0.9.0');
  const script = U.buildApplyScript();
  assert.ok(script.includes('PromptVault-data'));
  assert.ok(script.includes('$WaitPid'));
  const fakeSpawn = (/** @type {string} */ exe, /** @type {string[]} */ args) => {
    assert.ok(args.includes('-NoLaunch'));
    assert.ok(args.includes('-ExecutionPolicy'));
    assert.ok(args.includes('Bypass'));
    return { pid: 4321, unref() {} };
  };
  const launched = U.launchApplyScript('C:\\x\\apply.ps1', { appDir: 'C:\\App', newDir: 'C:\\New', stageDir: 'C:\\Stage', waitPid: 0, logFile: 'C:\\log.txt', noLaunch: true }, fakeSpawn);
  assert.equal(launched.ok, true);
  assert.equal(launched.pid, 4321);
  return { stage: '.promptvault-update-0.9.0' };
});

for (const [name, fn] of tests) {
  try {
    const detail = await fn();
    passed.push(name);
    console.log('PASS', name, detail === undefined ? '' : JSON.stringify(detail));
  } catch (err) {
    failed.push(name);
    console.log('FAIL', name, err && /** @type {any} */ (err).stack ? /** @type {any} */ (err).stack : err);
  }
}
rm(TMP_ROOT);
console.log(`updater: ${passed.length} passed, ${failed.length} failed`);
process.exitCode = failed.length ? 1 : 0;
