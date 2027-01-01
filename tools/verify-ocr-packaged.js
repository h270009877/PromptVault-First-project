/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 打包产物端到端核查（v0.6.0 起，v0.6.1 增加离线手册检查）：确认「免安装目录版」里离线 OCR、图片旋转与随包手册都在
   用法：node tools/verify-ocr-packaged.js [exePath]
   默认 exePath = dist/win-unpacked/PromptVault.exe
   做法：
   1) 静态：app.asar.unpacked 里有 src/ocr-models 的 4 个模型文件、onnxruntime-node / sharp / @img 的 win32-x64 原生模块；
      app.asar 里没有打进非 win32-x64 平台的 onnxruntime 目录；
   2) 动态：用打包后的 PromptVault.exe 以 ELECTRON_RUN_AS_NODE=1（Electron 自带 Node 24）直接 require 包内
      resources/app.asar/src/ocr.js 与 imgedit.js，对夹具图跑一次真实 OCR + 旋转，核对识别出中文文字。
   全部打印 PASS / FAIL，退出码 0 / 1。 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const { appSourceFiles, storeSourceFiles, relPaths } = require('./source-bundles');
const EXE = path.resolve(process.argv[2] || path.join(ROOT, 'dist', 'win-unpacked', 'PromptVault.exe'));
if (!fs.existsSync(EXE)) { console.error('EXE 不存在：' + EXE); process.exit(2); }
const RES = path.join(path.dirname(EXE), 'resources');
const ASAR = path.join(RES, 'app.asar');
const UNPACKED = path.join(RES, 'app.asar.unpacked');
const FIXTURE = path.join(ROOT, 'tools', 'fixtures', 'ocr-sample.png');
const EXPECT = ['PromptVault', '旋转', '裁切', '缩放', 'OCR', '文字识别', '识别结果自动复制到剪贴板', '打开位置', '另存为'];

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
}

// 1) 静态检查
const models = ['ch_PP-OCRv4_det_mobile.onnx', 'ch_PP-OCRv4_rec_mobile.onnx', 'ch_ppocr_mobile_v2.0_cls_mobile.onnx', 'ch_PP-OCRv4_rec_mobile-dictionary.txt'];
const modelDir = path.join(UNPACKED, 'src', 'ocr-models');
const mSizes = models.map((f) => (fs.existsSync(path.join(modelDir, f)) ? fs.statSync(path.join(modelDir, f)).size : -1));
ok(mSizes.every((n) => n > 1000), 'UNPACKED_OCR_MODELS', mSizes);
ok(fs.existsSync(path.join(UNPACKED, 'src', 'ocr-models', 'LICENSE-RapidOCR.txt')), 'UNPACKED_OCR_LICENSE');
ok(['LICENSE-rapidocr-node.md', 'NOTICE-rapidocr-node.md', 'MODEL-LICENSES-rapidocr-node.md', 'LICENSE-RapidOCR.txt', 'LICENSE-onnxruntime-node.txt', 'README.md']
  .every((f) => fs.existsSync(path.join(modelDir, f))), 'UNPACKED_OCR_LICENSES_ALL', fs.existsSync(modelDir) ? fs.readdirSync(modelDir).filter((f) => /LICEN|NOTICE|MODEL|README/i.test(f)) : []);

const ortDir = path.join(UNPACKED, 'node_modules', 'onnxruntime-node', 'bin', 'napi-v6');
const platforms = fs.existsSync(ortDir) ? fs.readdirSync(ortDir) : [];
ok(platforms.includes('win32') && !platforms.some((p) => p === 'darwin' || p === 'linux' || p === 'arm64'),
  'ONNXRUNTIME_ONLY_WIN32_X64', platforms);
const winBind = path.join(ortDir, 'win32', 'x64');
ok(fs.existsSync(winBind) && fs.readdirSync(winBind).some((f) => f.endsWith('.node') || f.endsWith('.dll')), 'ONNXRUNTIME_WIN32_X64_BINARY',
  fs.existsSync(winBind) ? fs.readdirSync(winBind).slice(0, 8) : []);
const imgDir = path.join(UNPACKED, 'node_modules', '@img');
ok(fs.existsSync(imgDir) && fs.readdirSync(imgDir).some((n) => /win32/.test(n)), 'SHARP_WIN32_BINARY', fs.existsSync(imgDir) ? fs.readdirSync(imgDir) : []);
ok(fs.existsSync(path.join(UNPACKED, 'node_modules', 'sharp')), 'SHARP_UNPACKED');

let asarFiles = [];
let asar = null;
try {
  asar = require(path.join(ROOT, 'node_modules', '@electron', 'asar'));
  asarFiles = asar.listPackage(ASAR);
} catch (e) {
  console.log('WARN 读 asar 清单失败：' + (e && e.message));
}
if (asarFiles.length) {
  const has = (re) => asarFiles.some((f) => re.test(f));
  ok(has(/^[\\/]src[\\/]ocr\.js$/) && has(/^[\\/]src[\\/]imgedit\.js$/) && has(/^[\\/]src[\\/]main\.js$/), 'ASAR_HAS_OCR_AND_IMAGEDIT');
  ok(!has(/^[\\/]tools[\\/]/) && !has(/^[\\/]preview[\\/]/), 'ASAR_EXCLUDES_TOOLS_AND_PREVIEW');
  ok(!has(/onnxruntime-node[\\/]bin[\\/]napi-v6[\\/](darwin|linux|arm64)/) && !has(/sharp-wasm32/), 'ASAR_NO_FOREIGN_PLATFORM_BINARIES');
  let pkg = null;
  try { pkg = JSON.parse(asar.extractFile(ASAR, 'package.json').toString('utf8')); } catch (e) { console.log('WARN 读包内 package.json 失败：' + (e && e.message)); }
  ok(!!pkg && pkg.version === require(path.join(ROOT, 'package.json')).version && pkg.dependencies && pkg.dependencies['rapidocr-node'] === '0.3.4',
    'ASAR_PACKAGE_VERSION_AND_OCR_DEP', pkg ? { v: pkg.version, dep: pkg.dependencies && pkg.dependencies['rapidocr-node'] } : null);
  const crypto = require('crypto');
  const h = (b) => crypto.createHash('sha256').update(b).digest('hex');
  const same = (rel) => { try { return h(asar.extractFile(ASAR, rel.split('/').join(path.sep))) === h(fs.readFileSync(path.join(ROOT, rel))); } catch (_) { return false; } };
  const mirrored = ['src/ocr.js', 'src/imgedit.js', 'src/main.js', 'src/preload.js', 'src/renderer/index.html', 'src/renderer/app.css',
    ...relPaths(appSourceFiles()), ...relPaths(storeSourceFiles())];
  const drifted = mirrored.filter((rel) => !same(rel));
  ok(drifted.length === 0, 'ASAR_SRC_MATCHES_WORKTREE', drifted.length ? drifted : undefined);
  // v0.6.1：离线操作手册随包分发（app.asar 内 docs/PromptVault-操作手册.html），且与仓库版本逐字节一致
  const manualRel = path.join('docs', 'PromptVault-操作手册.html');
  ok(has(/^[\\/]docs[\\/]PromptVault-操作手册\.html$/) && same(manualRel.split('/').join(path.sep)) && same('src/main.js'),
    'ASAR_HAS_HELP_MANUAL');
  let ocrInside = '';
  try { ocrInside = asar.extractFile(ASAR, path.join('src', 'ocr.js')).toString('utf8'); } catch (_) {}
  ok(ocrInside.includes('Copyright (c) 2026 OSpoon') && ocrInside.includes('Copyright (c) 2021 RapidOCR Authors')
    && ocrInside.includes('Copyright (c) 2016 PaddlePaddle Authors') && ocrInside.includes('Copyright (c) Microsoft Corporation'),
    'ASAR_OCR_SOURCE_KEEPS_COPYRIGHT');
}

// 2) 动态检查：用打包后的 EXE 当 Node 跑包内模块
ok(fs.existsSync(FIXTURE), 'FIXTURE_EXISTS', FIXTURE);
// 说明：旋转 / 裁切用的 electron.nativeImage 只能在 Electron 主进程里用，不能在这种「当 Node 用」的方式下跑；
// 那部分由 tools/test-v060.js 在真实 Electron 窗口里验证，这里改为核对包内 imgedit.js 与源码逐字节一致（见上 ASAR_SRC_MATCHES_WORKTREE）。
const code = `
const fs = require('fs');
const path = require('path');
const root = process.env.PV_ASAR_ROOT;
const ocr = require(path.join(root, 'src', 'ocr.js'));
(async () => {
  const buf = fs.readFileSync(process.env.PV_FIXTURE);
  const t0 = Date.now();
  const r = await ocr.recognizeBuffer(buf);
  console.log('OCR_JSON ' + JSON.stringify({ text: r.text, lines: r.lines, ms: r.ms, totalMs: Date.now() - t0, modelDir: ocr.modelPaths().dir, modelsReady: ocr.modelsReady() }));
  try { ocr.closeEngine(); } catch (_) {}
  process.exit(0);
})().catch((e) => { console.error('OCR_ERR ' + (e && e.stack || e)); process.exit(1); });
`;
const env = Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1', PV_ASAR_ROOT: ASAR, PV_FIXTURE: FIXTURE });
const t0 = Date.now();
const r = spawnSync(EXE, ['-e', code], { cwd: path.dirname(EXE), env, encoding: 'utf8', timeout: 120000, windowsHide: true });
const out = String(r.stdout || '') + '\n' + String(r.stderr || '');
const m = /OCR_JSON (\{.*\})/.exec(out);
let j = null;
try { j = m ? JSON.parse(m[1]) : null; } catch (_) {}
ok(r.status === 0 && !!j && j.modelsReady === true, 'PACKAGED_OCR_RUNS', { status: r.status, tail: out.trim().split(/\r?\n/).slice(-4).join(' | ').slice(0, 600) });
if (j) {
  const found = EXPECT.filter((k) => j.text.includes(k));
  ok(found.length >= EXPECT.length - 1, 'PACKAGED_OCR_RECOGNIZES_CHINESE', { found: found.length + '/' + EXPECT.length, missing: EXPECT.filter((k) => !j.text.includes(k)), ms: j.totalMs });
  ok(/app\.asar\.unpacked/.test(j.modelDir) && fs.existsSync(j.modelDir), 'PACKAGED_OCR_MODELS_FROM_UNPACKED', j.modelDir);
  console.log('  OCR 识别耗时 ' + j.totalMs + ' ms，识别 ' + j.lines + ' 行');
  console.log('  OCR 文本：' + j.text.replace(/\n/g, ' / '));
}
console.log('\nRESULT ' + pass + ' passed, ' + fail + ' failed  (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fail ? 1 : 0);
