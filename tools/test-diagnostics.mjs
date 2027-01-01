/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.7.2：本地诊断日志纯函数/轮转/容错回归（不启动 Electron，不联网、不上传）。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createDiagnostics, errorFields, plainValue } = require('../src/diagnostics.js');
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS ' + name); }
  else { failed++; console.log('FAIL ' + name + (extra === undefined ? '' : ' ' + JSON.stringify(extra))); }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-diag-test-'));
try {
  const longErr = new Error('x'.repeat(3000));
  longErr.name = 'N'.repeat(300);
  longErr.stack = 's'.repeat(9000);
  const fields = errorFields(longErr);
  check('ERROR_NAME_TRUNCATED', fields.name.length === 80);
  check('ERROR_MESSAGE_TRUNCATED', fields.message.length === 1000);
  check('ERROR_STACK_TRUNCATED', typeof fields.stack === 'string' && fields.stack.length === 6000);
  check('ERROR_FIELDS_NULL_SAFE', errorFields(null).message === 'null');
  const withCode = Object.assign(new Error('bad'), { code: 'E_TEST' });
  check('ERROR_FIELDS_KEEP_CODE', errorFields(withCode).code === 'E_TEST');

  const unsafe = JSON.parse('{"__proto__":{"polluted":true},"ok":"' + 'y'.repeat(2000) + '","nested":{"__proto__":{"bad":1},"a":[1,2]}}');
  const safe = plainValue(unsafe);
  check('PLAIN_VALUE_DROPS_PROTO_KEY', !Object.prototype.hasOwnProperty.call(safe, '__proto__'));
  check('PLAIN_VALUE_DOES_NOT_POLLUTE', ({}).polluted === undefined && ({}).bad === undefined);
  check('PLAIN_VALUE_TRUNCATES_STRING', safe.ok.length === 1000);
  check('PLAIN_VALUE_NESTED_ARRAY', Array.isArray(safe.nested.a) && safe.nested.a.length === 2);

  const fixedNow = () => new Date('2027-01-01T00:00:00.000Z');
  const dir = path.join(tmp, 'logs');
  const d = createDiagnostics({ dir, appVersion: '0.7.2', maxBytes: 400, maxFiles: 2, now: fixedNow });
  check('INIT_CREATES_DIR', d.init() === true && fs.existsSync(dir));
  check('INIT_IDEMPOTENT', d.init() === true);
  check('RECORD_WRITES_LINE', d.record('test:event name\n', { n: 7, nested: { s: 'ok' }, error: errorFields(new Error('tiny')) }) === true);
  const firstLines = fs.readFileSync(d.logPath, 'utf8').trim().split('\n');
  const first = JSON.parse(firstLines[0]);
  check('RECORD_HAS_ISO_TIME', first.time === '2027-01-01T00:00:00.000Z');
  check('RECORD_HAS_EVENT_VERSION_PID', first.event === 'test:event_name_' && first.app === '0.7.2' && typeof first.pid === 'number');
  check('RECORD_PRESERVES_DETAIL_FIELDS', first.n === 7 && first.nested.s === 'ok' && first.error.code === undefined);

  for (let i = 0; i < 25; i++) d.record('rotate-event-' + i, { payload: 'p'.repeat(60) });
  const files = fs.readdirSync(dir).filter((f) => f.startsWith('diagnostics.log'));
  check('ROTATION_FILE_COUNT', files.length === 3, files);
  check('ROTATION_RETAINS_BACKUPS', files.includes('diagnostics.log.1') && files.includes('diagnostics.log.2') && !files.includes('diagnostics.log.3'));
  check('ROTATION_BOUNDS_EACH_FILE', files.every((f) => fs.statSync(path.join(dir, f)).size <= 400));
  const retained = files.flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n')).map((l) => JSON.parse(l));
  check('ROTATION_ALL_JSON_LINES', retained.length >= 4 && retained.every((x) => typeof x.event === 'string'));
  check('ROTATION_LAST_EVENT_PRESENT', retained.some((x) => x.event === 'rotate-event-24'));

  const blocker = path.join(tmp, 'not-a-dir.txt');
  fs.writeFileSync(blocker, 'x');
  const bad = createDiagnostics({ dir: blocker, appVersion: '0.7.2' });
  let threw = false;
  let badRecord = true;
  try { badRecord = bad.record('should-not-throw'); } catch (_) { threw = true; }
  check('UNWRITABLE_INIT_FAILS_FALSE', bad.init() === false);
  check('UNWRITABLE_RECORD_RETURNS_FALSE_WITHOUT_THROW', !threw && badRecord === false);
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
}

console.log('RESULT passed=' + passed + ' failed=' + failed);
if (failed) process.exit(1);
