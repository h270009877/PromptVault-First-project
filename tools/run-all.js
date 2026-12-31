/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 一条命令跑完全部自检（v0.3.11 工程化）：
     npm run test:all              → 跑全部
     npm run test:all -- v0310     → 只跑文件名里含 v0310 的
   - tools/test-*.js   → 用 Electron 跑真实窗口自检
   - tools/*.mjs       → 用 Node 直接跑纯函数单测（tools/unit-core.mjs、tools/test-person-cats.mjs）
   每项单独计时、单独超时（默认 240 秒，环境变量 PV_TEST_TIMEOUT 可调），结尾输出汇总表；
   任何一项失败（退出码非 0 / 输出里有 FAIL / 超时 / 0 项断言）整体退出码为 1。
   完整输出写到 tools/_run-all.log，方便回看失败原因。 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TOOLS = __dirname;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
const filters = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const TIMEOUT = Number(process.env.PV_TEST_TIMEOUT || 240000);

if (!fs.existsSync(ELECTRON)) {
  console.error('找不到 Electron 可执行文件：' + ELECTRON + '\n请先在项目目录执行 npm install');
  process.exit(1);
}
const files = fs.readdirSync(TOOLS)
  .filter((f) => /^(test|unit)-[A-Za-z0-9_-]+\.(js|mjs|cjs)$/.test(f))
  .filter((f) => !filters.length || filters.some((k) => f.includes(k)))
  .sort();

if (!files.length) { console.error('没有匹配的自检脚本'); process.exit(1); }

const env = Object.assign({}, process.env);
delete env.ELECTRON_RUN_AS_NODE; // 命令行若设过它，Electron 会退化成普通 Node，自检全部失效

const results = [];
const logParts = [];
const tAll = Date.now();
for (let i = 0; i < files.length; i++) {
  const file = files[i];
  const full = path.join(TOOLS, file);
  const useNode = /\.(mjs|cjs)$/.test(file);
  const cmd = useNode ? process.execPath : ELECTRON;
  const t0 = Date.now();
  const r = spawnSync(cmd, [full], { cwd: ROOT, env, encoding: 'utf8', timeout: TIMEOUT, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  const ms = Date.now() - t0;
  const out = String(r.stdout || '');
  const err = String(r.stderr || '');
  const pass = (out.match(/^PASS /gm) || []).length;
  const fail = (out.match(/^FAIL /gm) || []).length;
  const timedOut = !!(r.error && r.error.code === 'ETIMEDOUT') || /^TIMEOUT/m.test(out);
  const ok = !r.error && r.status === 0 && fail === 0 && !timedOut && (pass > 0 || /DONE/.test(out));
  results.push({ file, ok, pass, fail, ms, note: timedOut ? '超时' : (r.error ? String(r.error.message || r.error) : '') });
  logParts.push(`===== ${file} (${ok ? 'OK' : 'FAIL'}) exit=${r.status} pass=${pass} fail=${fail} ${(ms / 1000).toFixed(1)}s =====\n${out}${err ? '\n--- stderr ---\n' + err : ''}\n`);
  const stat = pass || fail ? `${pass}/${pass + fail}` : (ok ? 'DONE' : 'ERROR');
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${file.padEnd(30)} ${stat.padEnd(10)} ${(ms / 1000).toFixed(1)}s${results[results.length - 1].note ? '  ' + results[results.length - 1].note : ''}`);
  // 失败时顺手把最后几行输出打出来，不用翻日志
  if (!ok) {
    const tail = out.trim().split(/\r?\n/).filter((l) => /^FAIL |TIMEOUT|Error|ERR/.test(l)).slice(0, 6);
    tail.forEach((l) => console.log('       ' + l));
  }
}
try { fs.writeFileSync(path.join(TOOLS, '_run-all.log'), logParts.join('\n'), 'utf8'); } catch (_) {}
const okN = results.filter((x) => x.ok).length;
const bad = results.filter((x) => !x.ok);
console.log('\n汇总：' + okN + '/' + results.length + ' 项通过，用时 ' + ((Date.now() - tAll) / 1000).toFixed(0) + ' 秒' + (bad.length ? '；失败：' + bad.map((b) => b.file).join('、') : ''));
process.exit(bad.length ? 1 : 0);
