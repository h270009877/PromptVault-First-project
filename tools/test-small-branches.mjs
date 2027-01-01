// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* diagnostics.js 的错误摘要/深度限制/失败路径与 datadir.js 的数据目录规划边界。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { errorFields, plainValue, createDiagnostics } = require('../src/diagnostics.js');
const D = require('../src/datadir.js');
let passed = 0;
let failed = 0;
/** @param {string} name @param {() => unknown} fn */
function test(name, fn) {
  try {
    const detail = fn();
    passed++;
    console.log('PASS', name, detail === undefined ? '' : JSON.stringify(detail));
  } catch (err) {
    failed++;
    console.log('FAIL', name, err && err.stack ? err.stack : err);
  }
}

test('ERROR_FIELDS_FALLBACK_AND_NUMERIC_CODE', () => {
  const inherited = errorFields({ name: 5, constructor: null, message: undefined, code: 42 });
  assert.equal(inherited.name, 'Error');
  assert.equal(inherited.message, '[object Object]');
  assert.equal(inherited.code, '42');
  const ctorName = errorFields({ constructor: { name: 'WeirdError' }, message: 'm' });
  assert.equal(ctorName.name, 'WeirdError');
  const plain = errorFields({ name: 'E', message: 'x', code: { bad: true } });
  assert.equal(plain.name, 'E');
  assert.equal(plain.code, undefined);
  assert.equal(errorFields(undefined).message, 'undefined');
  return { name: inherited.name, code: inherited.code };
});

test('PLAIN_VALUE_DEPTH_SPECIAL_AND_PROTOTYPE_KEYS', () => {
  assert.equal(plainValue(null), null);
  assert.equal(plainValue(true), true);
  assert.equal(plainValue(12), 12);
  assert.equal(plainValue('x'.repeat(1200)).length, 1000);
  assert.equal(plainValue(Array.from({ length: 40 }, () => 'a')).length, 30);
  const deep = { a: { b: { c: 1 } } };
  assert.equal(plainValue(deep).a.b, '[object Object]');
  assert.equal(plainValue(Symbol('s')), 'Symbol(s)');
  assert.equal(plainValue(10n), '10');
  const unsafe = JSON.parse('{"__proto__":"bad","constructor":"bad","prototype":"bad","ok":1}');
  const clean = plainValue(unsafe);
  assert.equal(clean.ok, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(clean, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(clean, 'constructor'), false);
  return { keys: Object.keys(clean) };
});

test('DIAGNOSTICS_OPTION_DEFAULTS_AND_INIT_FAILURE', () => {
  const bad = createDiagnostics({ dir: '', maxBytes: 1, maxFiles: -1, appVersion: undefined, now: undefined });
  assert.equal(bad.init(), false);
  assert.equal(bad.record('', undefined), false);
  assert.equal(bad.maxBytes, 256);
  assert.equal(bad.maxFiles, 0);
  const made = createDiagnostics({ dir: '', maxBytes: 'abc', maxFiles: 1.5 });
  assert.equal(made.maxBytes, 1024 * 1024);
  assert.equal(made.maxFiles, 3);
  return { bytes: bad.maxBytes, files: bad.maxFiles };
});

test('DATADIR_PLAN_SELF_TEST_FALLBACKS_AND_STAMP', () => {
  assert.equal(D.planDataDir(null), null);
  assert.equal(D.planDataDir({ selfTest: true, isPackaged: true }), null);
  assert.equal(D.planDataDir({ isPackaged: true }), null);
  assert.equal(D.planDataDir({ isPackaged: false }), null);
  const portable = D.planDataDir({ isPackaged: true, portableDir: 'C:/portable', exeDir: 'C:/exe', legacyUserData: 'C:/old' });
  assert.match(portable.target.replace(/\\/g, '/'), /C:\/portable\/PromptVault-data$/);
  assert.equal(portable.legacy.replace(/\\/g, '/'), 'C:/old');
  const exeOnly = D.planDataDir({ isPackaged: true, exeDir: 'C:/exe' });
  assert.match(exeOnly.target.replace(/\\/g, '/'), /C:\/exe\/PromptVault-data$/);
  const target = 'C:/a/PromptVault-data';
  assert.equal(D.planDataDir({ isPackaged: false, projectDir: 'C:/a', legacyUserData: target }), null);
  assert.match(D.stamp(new Date(2026, 0, 2, 3, 4, 5)), /^20260102-030405$/);
  assert.match(D.stamp(), /^\d{8}-\d{6}$/);
  return { portable: portable.target };
});

test('DATADIR_PREPARE_INVALID_AND_FRESH_TARGET', () => {
  assert.deepEqual(D.prepareDataDir(null), { ok: false, error: 'no-target' });
  const os = require('node:os');
  const fs = require('node:fs');
  const path = require('node:path');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-small-'));
  try {
    const plan = D.planDataDir({ isPackaged: false, projectDir: base });
    const created = D.prepareDataDir(plan);
    assert.equal(created.ok, true);
    assert.equal(created.migrated, false);
    assert.equal(fs.existsSync(path.join(base, 'PromptVault-data')), true);
    const missingLegacy = D.prepareDataDir({ ...plan, legacy: path.join(base, 'none') });
    assert.equal(missingLegacy.ok, true);
    assert.equal(missingLegacy.migrated, false);
    assert.deepEqual(D.prepareDataDir({ target: '' }), { ok: false, error: 'no-target' });
    return { fresh: true };
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

console.log('SUMMARY', JSON.stringify({ passed, failed }));
if (failed) process.exit(1);
