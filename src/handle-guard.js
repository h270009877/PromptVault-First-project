// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* Windows 句柄自愈守护（v0.7.2 稳定性补丁）。
   背景：部分机器的第三方输入法（已定位到万能五笔 wnTSF 注入模块）会在 GUI 进程启动约 25 秒后，
   持续向进程句柄表泄漏成对的 Process(GrantedAccess=0x1400) 与 Token(GrantedAccess=0x8) 句柄，
   长时间运行可积累到数万个。这里在主进程内只清理“确认是自身泄漏指纹、且连续存活超过最小年龄”的句柄：
   - 只查询当前进程，不需要管理员权限，不打开/修改其它进程；
   - 先动态探测本机 Process / Token 的对象类型索引并校验类型名，不硬编码索引；
   - 两类泄漏句柄须同时达到最小数量才清理，单个新句柄有老化观察期，避免误关正常句柄；
   - 每轮限量、每轮失败只记录一次诊断；任何初始化/查询失败都静默停用，绝不影响主流程；
   - 可用环境变量 PROMPTVAULT_DISABLE_HANDLE_GUARD=1 关闭。非 Windows 直接不启用。 */
'use strict';

const DEFAULTS = Object.freeze({
  intervalMs: 30000,
  minAgeMs: 45000,
  minCandidates: 64,
  maxPerSweep: 2048,
  maxBufferBytes: 16 * 1024 * 1024,
});

const ACCESS_PROCESS_LEAK = 0x1400; // PROCESS_QUERY_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION
const ACCESS_TOKEN_LEAK = 0x8; // TOKEN_QUERY
const STATUS_INFO_LENGTH_MISMATCH = -1073741820; // 0xC0000004

/**
 * @typedef {{ handle: bigint, typeIndex: number, access: number }} RawHandle
 * @typedef {{ handle: bigint, kind: 'process' | 'token' }} LeakCandidate
 * @typedef {{ handle: bigint, kind: 'process' | 'token', firstSeen: number }} TrackedCandidate
 */

/**
 * 仅按已核实的泄漏指纹识别候选：Process 必须是 0x1400，Token 必须是 0x8。
 * @param {string} typeName
 * @param {number} access
 * @returns {'process' | 'token' | null}
 */
function leakKind(typeName, access) {
  if (typeName === 'Process' && access === ACCESS_PROCESS_LEAK) return 'process';
  if (typeName === 'Token' && access === ACCESS_TOKEN_LEAK) return 'token';
  return null;
}

/**
 * 有老化观察期的泄漏句柄追踪器（纯逻辑，便于无 Electron 的单元测试）。
 * 句柄一旦从快照中消失就忘记其年龄，防止句柄值复用后把新句柄误当旧泄漏。
 * @param {{ minAgeMs?: number, minCandidates?: number }} [options]
 */
function createTracker(options = {}) {
  const minAgeMs = options.minAgeMs == null ? DEFAULTS.minAgeMs : Number(options.minAgeMs);
  const minCandidates = options.minCandidates == null ? DEFAULTS.minCandidates : Number(options.minCandidates);
  /** @type {Map<bigint, TrackedCandidate>} */
  const seen = new Map();
  /** 启动时已经存在的句柄必须永久保护；它们可能是 Chromium 正常持有的查询句柄。 */
  const protectedHandles = new Set();
  let primed = false;
  return {
    /**
     * 以当前快照为安全基线：基线里的句柄只观察、永不关闭。
     * 泄漏在启动约 25 秒后才出现，因此应用就绪时建立的基线不含泄漏句柄。
     * @param {LeakCandidate[]} candidates
     * @param {number} now
     */
    prime(candidates, now) {
      if (primed) return;
      primed = true;
      for (const c of candidates) {
        protectedHandles.add(c.handle);
        seen.set(c.handle, { handle: c.handle, kind: c.kind, firstSeen: now });
      }
      return protectedHandles.size;
    },
    /**
     * @param {LeakCandidate[]} candidates
     * @param {number} now
     * @returns {LeakCandidate[]} 本轮允许关闭的句柄
     */
    observe(candidates, now) {
      if (!primed) {
        // 未显式调用 prime 时也把第一次观察当作基线，宁可不清理也不能误关已有句柄。
        this.prime(candidates, now);
        return [];
      }
      /** @type {Map<bigint, TrackedCandidate>} */
      const next = new Map();
      for (const c of candidates) {
        const old = seen.get(c.handle);
        next.set(c.handle, {
          handle: c.handle,
          kind: c.kind,
          firstSeen: old && old.kind === c.kind ? old.firstSeen : now,
        });
      }
      seen.clear();
      for (const [key, value] of next) seen.set(key, value);
      const processCount = candidates.filter((c) => c.kind === 'process').length;
      const tokenCount = candidates.length - processCount;
      if (processCount < minCandidates || tokenCount < minCandidates) return [];
      /** @type {LeakCandidate[]} */
      const eligible = [];
      for (const c of seen.values()) {
        if (!protectedHandles.has(c.handle) && now - c.firstSeen >= minAgeMs) {
          eligible.push({ handle: c.handle, kind: c.kind });
        }
      }
      const processEligible = eligible.filter((c) => c.kind === 'process').length;
      if (processEligible < minCandidates || eligible.length - processEligible < minCandidates) return [];
      return eligible;
    },
    reset() { seen.clear(); protectedHandles.clear(); primed = false; },
    /** 关闭成功后立刻忘记该句柄；即使系统很快把同一句柄值复用于正常对象，也不会继承旧年龄。 */
    forget(handle) { seen.delete(handle); },
    size() { return seen.size; },
    protectedCount() { return protectedHandles.size; },
  };
}

/**
 * 加载 Windows 原生查询接口。只有真正启用守护时才 require('koffi')。
 * 失败由调用方捕获并吞掉，不能影响主流程。
 */
function loadNative() {
  const koffi = require('koffi');
  const ntdll = koffi.load('ntdll.dll');
  const kernel32 = koffi.load('kernel32.dll');
  const advapi32 = koffi.load('advapi32.dll');
  const GetCurrentProcess = kernel32.func('void* __stdcall GetCurrentProcess()');
  const OpenProcess = kernel32.func('void* __stdcall OpenProcess(uint32 access, int inherit, uint32 pid)');
  const OpenProcessToken = advapi32.func('int __stdcall OpenProcessToken(void* h, uint32 access, _Out_ void **token)');
  const CloseHandle = kernel32.func('int __stdcall CloseHandle(uintptr_t h)');
  const NtQueryInformationProcess = ntdll.func('int32_t __stdcall NtQueryInformationProcess(void* proc, int32_t cls, void* buf, uint32_t len, _Out_ uint32_t* ret)');
  const NtQueryObject = ntdll.func('int32_t __stdcall NtQueryObject(uintptr_t handle, int32_t cls, void* buf, uint32_t len, _Out_ uint32_t* ret)');
  const current = GetCurrentProcess();
  /**
   * @param {any} pointer
   * @returns {bigint | null}
   */
  function pointerToBigInt(pointer) {
    if (pointer == null || pointer === 0 || pointer === 0n) return null;
    if (typeof pointer === 'bigint') return pointer;
    if (typeof pointer === 'number') return BigInt(Math.trunc(pointer));
    try { return koffi.address(pointer); } catch (_) { return null; }
  }

  /**
   * 查询当前进程的句柄表快照（ProcessHandleInformation=51）。
   * @param {number} maxBufferBytes
   * @returns {RawHandle[]}
   */
  function snapshot(maxBufferBytes) {
    let size = 64 * 1024;
    /** @type {any} */ let buf = Buffer.allocUnsafe(size);
    /** @type {any} */ let out = [0];
    let status = 0;
    for (let attempt = 0; attempt < 4; attempt++) {
      out = [0];
      status = NtQueryInformationProcess(current, 51, buf, size, out);
      if (status === 0) break;
      if (status !== STATUS_INFO_LENGTH_MISMATCH && !(status > 0 && out[0] > size)) break;
      const next = Math.max(Number(out[0]) || 0, size * 2);
      if (next > maxBufferBytes) throw new Error(`handle snapshot too large: ${next}`);
      size = next;
      buf = Buffer.allocUnsafe(size);
    }
    if (status !== 0) throw new Error(`NtQueryInformationProcess(51) failed: ${status}`);
    const count = Number(buf.readBigUInt64LE(0));
    if (!Number.isSafeInteger(count) || count < 0 || 16 + count * 40 > size) {
      throw new Error(`invalid handle snapshot count: ${count}`);
    }
    /** @type {RawHandle[]} */
    const list = [];
    for (let i = 0; i < count; i++) {
      const o = 16 + i * 40;
      list.push({
        handle: buf.readBigUInt64LE(o),
        access: buf.readUInt32LE(o + 24),
        typeIndex: buf.readUInt32LE(o + 28),
      });
    }
    return list;
  }

  /**
   * 读取指定句柄的对象类型名（OBJECT_TYPE_INFORMATION 的 UNICODE_STRING）。
   * @param {number} handle
   * @returns {string}
   */
  function typeName(handle) {
    let size = 2048;
    /** @type {any} */ let buf = Buffer.allocUnsafe(size);
    let out = [0];
    let status = NtQueryObject(handle, 2, buf, size, out);
    if ((status === STATUS_INFO_LENGTH_MISMATCH || out[0] > size) && out[0] + 1024 <= 1024 * 1024) {
      size = out[0] + 1024;
      buf = Buffer.allocUnsafe(size);
      out = [0];
      status = NtQueryObject(handle, 2, buf, size, out);
    }
    if (status !== 0) throw new Error(`NtQueryObject(2) failed: ${status}`);
    const bytes = buf.readUInt16LE(0);
    const pointer = buf.readBigUInt64LE(8);
    return koffi.decode(pointer, 'char16_t', bytes / 2);
  }

  return {
    koffi,
    current,
    snapshot,
    typeName,
    /** 正常访问掩码的探测句柄，只用于解析对象类型索引。 */
    openProcessProbe() { return pointerToBigInt(OpenProcess(0x1000, 0, process.pid)); },
    /** @returns {bigint | null} */
    openTokenProbe() {
      /** @type {any[]} */ const out = [null];
      return OpenProcessToken(current, 8, out) && out[0] ? pointerToBigInt(out[0]) : null;
    },
    /** @param {bigint} handle */
    closeHandle(handle) { return !!CloseHandle(Number(handle)); },
  };
}

/**
 * 动态确认本机 Process / Token 对象类型索引：各打开一个带正常访问掩码的探测句柄，
 * 在前后快照差集中读取其类型名；查询完立即关闭探测句柄。
 * @param {ReturnType<typeof loadNative>} api
 */
function resolveTypeIndexes(api) {
  const before = new Set(api.snapshot(DEFAULTS.maxBufferBytes).map((e) => e.handle));
  /** @type {bigint | null} */ let processProbe = null;
  /** @type {bigint | null} */ let tokenProbe = null;
  try {
    processProbe = api.openProcessProbe();
    tokenProbe = api.openTokenProbe();
    const after = api.snapshot(DEFAULTS.maxBufferBytes);
    /** @type {number | null} */ let processIndex = null;
    /** @type {number | null} */ let tokenIndex = null;
    for (const e of after) {
      if (before.has(e.handle)) continue;
      const name = api.typeName(Number(e.handle));
      if (name === 'Process' && processIndex == null) processIndex = e.typeIndex;
      if (name === 'Token' && tokenIndex == null) tokenIndex = e.typeIndex;
    }
    if (processIndex == null || tokenIndex == null) throw new Error('cannot resolve Process/Token type indexes');
    return { processIndex, tokenIndex };
  } finally {
    if (processProbe) api.closeHandle(processProbe);
    if (tokenProbe) api.closeHandle(tokenProbe);
  }
}

/**
 * 创建句柄守护。不调用 start() 不会加载原生模块，也不会创建定时器。
 * @param {{
 *   intervalMs?: number, minAgeMs?: number, minCandidates?: number, maxPerSweep?: number,
 *   onEvent?: (event: string, details?: Record<string, any>) => void,
 *   env?: Record<string, string | undefined>, platform?: string,
 * }} [options]
 */
function createHandleGuard(options = {}) {
  const intervalMs = options.intervalMs == null ? DEFAULTS.intervalMs : Math.max(50, Number(options.intervalMs) || DEFAULTS.intervalMs);
  const minAgeMs = options.minAgeMs == null ? DEFAULTS.minAgeMs : Math.max(0, Number(options.minAgeMs) || 0);
  const minCandidates = options.minCandidates == null ? DEFAULTS.minCandidates : Math.max(0, Number(options.minCandidates) || 0);
  const maxPerSweep = options.maxPerSweep == null ? DEFAULTS.maxPerSweep : Math.max(1, Number(options.maxPerSweep) || DEFAULTS.maxPerSweep);
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const disabled = platform !== 'win32' || env.PROMPTVAULT_DISABLE_HANDLE_GUARD === '1';
  const tracker = createTracker({ minAgeMs, minCandidates });
  /** @type {ReturnType<typeof setTimeout> | null} */ let timer = null;
  /** @type {ReturnType<typeof loadNative> | null} */ let api = null;
  /** @type {{ processIndex: number, tokenIndex: number } | null} */ let indexes = null;
  let errorLogged = false;
  let stopped = false;

  /**
   * @param {RawHandle[]} entries
   * @param {{ processIndex: number, tokenIndex: number }} idx
   * @returns {LeakCandidate[]}
   */
  function collectCandidates(entries, idx) {
    /** @type {LeakCandidate[]} */
    const out = [];
    for (const e of entries) {
      if (e.typeIndex === idx.processIndex && e.access === ACCESS_PROCESS_LEAK) {
        out.push({ handle: e.handle, kind: 'process' });
      } else if (e.typeIndex === idx.tokenIndex && e.access === ACCESS_TOKEN_LEAK) {
        out.push({ handle: e.handle, kind: 'token' });
      }
    }
    return out;
  }

  function safeError(err) {
    return { name: (err && err.name) || 'Error', message: String((err && err.message) || err).slice(0, 300) };
  }

  /** 启用：解析类型索引并启动周期清理。不支持/失败时返回 false，不抛异常。 */
  function start() {
    if (timer) return true;
    if (disabled) return false;
    try {
      if (!api) api = loadNative();
      if (!indexes) indexes = resolveTypeIndexes(api);
      // 记录启动基线的同指纹句柄并永久豁免，防止把 Chromium/系统组件的正常句柄当泄漏关闭。
      const baseline = collectCandidates(api.snapshot(DEFAULTS.maxBufferBytes), indexes);
      tracker.prime(baseline, Date.now());
      stopped = false;
      timer = setInterval(() => { try { sweep(); } catch (_) {} }, intervalMs);
      if (typeof timer.unref === 'function') timer.unref();
      onEvent('handle-guard-started', { intervalMs, minAgeMs, minCandidates, maxPerSweep, baselineProtected: tracker.protectedCount() });
      return true;
    } catch (err) {
      api = null;
      indexes = null;
      if (!errorLogged) {
        errorLogged = true;
        onEvent('handle-guard-disabled', { error: safeError(err) });
      }
      return false;
    }
  }

  /** 停止周期清理（退出前调用）；不会动已经关闭的原生库。 */
  function stop() {
    stopped = true;
    if (timer) clearInterval(timer);
    timer = null;
    tracker.reset();
  }

  /**
   * 执行一轮：快照 → 过滤严格指纹 → 老化筛选 → 限量 CloseHandle。
   * @returns {{ supported: boolean, totalHandles: number, processLeaks: number, tokenLeaks: number, eligible: number, closed: number, failed: number }}
   */
  function sweep() {
    /** @type {ReturnType<typeof sweep>} */
    const result = { supported: false, totalHandles: 0, processLeaks: 0, tokenLeaks: 0, eligible: 0, closed: 0, failed: 0 };
    if (disabled || stopped) return result;
    try {
      if (!api) api = loadNative();
      if (!indexes) indexes = resolveTypeIndexes(api);
      const entries = api.snapshot(DEFAULTS.maxBufferBytes);
      result.supported = true;
      result.totalHandles = entries.length;
      const candidates = collectCandidates(entries, indexes);
      result.processLeaks = candidates.filter((c) => c.kind === 'process').length;
      result.tokenLeaks = candidates.length - result.processLeaks;
      const eligible = tracker.observe(candidates, Date.now());
      result.eligible = eligible.length;
      const batch = eligible.slice(0, maxPerSweep);
      if (batch.length) {
        onEvent('handle-guard-closing', { eligible: eligible.length, batch: batch.length, totalHandles: result.totalHandles });
      }
      for (const c of batch) {
        if (api.closeHandle(c.handle)) {
          result.closed++;
          tracker.forget(c.handle);
        } else result.failed++;
        if ((result.closed + result.failed) % 128 === 0) {
          onEvent('handle-guard-progress', { closed: result.closed, failed: result.failed, eligible: result.eligible });
        }
      }
      if (result.closed > 0 || result.failed > 0) {
        onEvent('handle-guard-cleaned', {
          totalHandles: result.totalHandles,
          processLeaks: result.processLeaks,
          tokenLeaks: result.tokenLeaks,
          eligible: result.eligible,
          closed: result.closed,
          failed: result.failed,
        });
      }
    } catch (err) {
      if (!errorLogged) {
        errorLogged = true;
        onEvent('handle-guard-error', { error: safeError(err) });
      }
    }
    return result;
  }

  return { start, stop, sweep };
}

module.exports = {
  DEFAULTS,
  ACCESS_PROCESS_LEAK,
  ACCESS_TOKEN_LEAK,
  leakKind,
  createTracker,
  createHandleGuard,
};
