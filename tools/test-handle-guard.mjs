// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* Windows 句柄守护纯逻辑 + 真实 NtQueryInformationProcess 回归（纯 Node，不启动 Electron）。
   在 Windows 上故意打开 80 对与泄漏完全相同的自身 Process/Token 句柄，验证能识别、老化并关闭。 */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { leakKind, createTracker, createHandleGuard, DEFAULTS } = require('../src/handle-guard.js');
let passed = 0;
let failed = 0;
/** @param {string} name @param {() => any | Promise<any>} fn */
async function test(name, fn) {
  try {
    const detail = await fn();
    passed++;
    console.log('PASS', name, detail === undefined ? '' : JSON.stringify(detail));
  } catch (err) {
    failed++;
    console.log('FAIL', name, err && err.stack ? err.stack : err);
  }
}

await test('HANDLE_FINGERPRINT_IS_EXACT', () => {
  assert.equal(leakKind('Process', 0x1400), 'process');
  assert.equal(leakKind('Token', 0x8), 'token');
  assert.equal(leakKind('Process', 0x1fffff), null);
  assert.equal(leakKind('Process', 0x1000), null);
  assert.equal(leakKind('Token', 0x8 | 0x1), null);
  assert.equal(leakKind('Thread', 0x1400), null);
  return { process: '0x1400', token: '0x8' };
});

await test('HANDLE_TRACKER_AGING', () => {
  const tracker = createTracker({ minAgeMs: 45000, minCandidates: 1 });
  const a = { handle: 0x1001n, kind: /** @type {const} */ ('process') };
  const b = { handle: 0x1002n, kind: /** @type {const} */ ('token') };
  tracker.prime([], 0);
  assert.deepEqual(tracker.observe([a, b], 0), []);
  assert.deepEqual(tracker.observe([a, b], 30000), []);
  const ready = tracker.observe([a, b], 45000).map((c) => c.handle);
  assert.deepEqual(ready, [a.handle, b.handle]);
  tracker.forget(a.handle);
  // 刚关闭的 a 即使号码被复用也必须从 0 重新老化：此时只有 token 够老，Process 侧未达标，整对都不清。
  assert.deepEqual(tracker.observe([a, b], 46000), []);
  assert.equal(tracker.observe([a, b], 46000 + 45000).length, 2);
  return { eligibleAfterMs: 45000 };
});

await test('HANDLE_TRACKER_THRESHOLD_AND_REUSE', () => {
  const tracker = createTracker({ minAgeMs: 10, minCandidates: 2 });
  const a = { handle: 0x2001n, kind: /** @type {const} */ ('process') };
  const b = { handle: 0x2002n, kind: /** @type {const} */ ('process') };
  const c = { handle: 0x2003n, kind: /** @type {const} */ ('token') };
  const d = { handle: 0x2004n, kind: /** @type {const} */ ('token') };
  tracker.prime([], 0);
  // Process 已够数但 Token 不足（且 d 还没过老化期）：两类必须成对同时达标，不能只清一类。
  assert.deepEqual(tracker.observe([a, b, c], 0), []);
  assert.deepEqual(tracker.observe([a, b, c, d], 10), []);
  assert.equal(tracker.observe([a, b, c, d], 20).length, 4);
  // 句柄值消失后复用：必须重新从 0 计时，不能沿用旧句柄的年龄
  tracker.observe([c, d], 1000); // a/b 消失后被忘记；c/d 的年龄保留
  assert.deepEqual(tracker.observe([a, b, c, d], 1000), []);
  assert.equal(tracker.observe([a, b, c, d], 1010).length, 4);
  return { resetOnReuse: true };
});

await test('HANDLE_TRACKER_BASELINE_PROTECTED', () => {
  const tracker = createTracker({ minAgeMs: 0, minCandidates: 1 });
  const oldP = { handle: 0x3001n, kind: /** @type {const} */ ('process') };
  const oldT = { handle: 0x3002n, kind: /** @type {const} */ ('token') };
  const newP = { handle: 0x3003n, kind: /** @type {const} */ ('process') };
  const newT = { handle: 0x3004n, kind: /** @type {const} */ ('token') };
  assert.equal(tracker.prime([oldP, oldT], 0), 2);
  const eligible = tracker.observe([oldP, oldT, newP, newT], 100).map((c) => c.handle);
  assert.deepEqual(eligible, [newP.handle, newT.handle]);
  tracker.reset();
  // reset 清空保护集；新的第一次观察会重新建立基线，不直接清理任何已有句柄
  assert.deepEqual(tracker.observe([newP, newT], 200), []);
  return { protectedCount: tracker.protectedCount() };
});

if (process.platform === 'win32') {
  await test('HANDLE_GUARD_NATIVE_CLOSES_SYNTHETIC_LEAKS', () => {
    const koffi = require('koffi');
    const kernel32 = koffi.load('kernel32.dll');
    const advapi32 = koffi.load('advapi32.dll');
    const GetCurrentProcess = kernel32.func('void* __stdcall GetCurrentProcess()');
    const OpenProcess = kernel32.func('void* __stdcall OpenProcess(uint32 access, int inherit, uint32 pid)');
    const OpenProcessToken = advapi32.func('int __stdcall OpenProcessToken(void* h, uint32 access, _Out_ void **token)');
    const CloseHandle = kernel32.func('int __stdcall CloseHandle(uintptr_t h)');
    const current = GetCurrentProcess();
    /** @type {any[]} */ const opened = [];
    const events = [];
    const guard = createHandleGuard({
      intervalMs: 600000, minAgeMs: 0, minCandidates: 64, onEvent: (e, d) => events.push([e, d]), env: {},
    });
    try {
      // start() 在任何合成句柄出现前建立启动基线，避免把自己的测试句柄当基线永久豁免。
      assert.equal(guard.start(), true);
      for (let i = 0; i < 80; i++) opened.push(koffi.address(OpenProcess(0x1400, 0, process.pid)));
      for (let i = 0; i < 80; i++) {
        /** @type {any[]} */ const out = [null];
        assert.ok(OpenProcessToken(current, 8, out));
        opened.push(koffi.address(out[0]));
      }
      const first = guard.sweep();
      assert.equal(first.supported, true);
      assert.ok(first.processLeaks >= 80, `processLeaks=${first.processLeaks}`);
      assert.ok(first.tokenLeaks >= 80, `tokenLeaks=${first.tokenLeaks}`);
      assert.equal(first.failed, 0);
      assert.ok(first.closed >= 160, `closed=${first.closed}`);
      assert.ok(events.some(([name]) => name === 'handle-guard-cleaned'));
      const second = guard.sweep();
      assert.equal(second.processLeaks, 0, `after processLeaks=${second.processLeaks}`);
      assert.equal(second.tokenLeaks, 0, `after tokenLeaks=${second.tokenLeaks}`);
      return { opened: opened.length, closed: first.closed, totalHandles: first.totalHandles, event: 'handle-guard-cleaned', events: events.map((x) => x[0]) };
    } finally {
      guard.stop();
      for (const h of opened) { try { CloseHandle(h); } catch (_) {} }
    }
  });

  await test('HANDLE_GUARD_DISABLE_SWITCH', () => {
    const events = [];
    const guard = createHandleGuard({ onEvent: (e) => events.push(e), env: { PROMPTVAULT_DISABLE_HANDLE_GUARD: '1' } });
    assert.equal(guard.start(), false);
    const r = guard.sweep();
    assert.equal(r.supported, false);
    assert.deepEqual(events, []);
    return { disabled: true };
  });
} else {
  console.log('SKIP HANDLE_GUARD_NATIVE Windows only');
}

console.log('SUMMARY', JSON.stringify({ passed, failed, defaults: DEFAULTS }));
if (failed) process.exit(1);
