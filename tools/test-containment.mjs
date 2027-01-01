/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.5.3：运行文件收拢在程序目录内（不往程序目录外写文件）
   覆盖：
   A. 版本同步
   B. 主进程把 userData / sessionData / logs / crashDumps 全部显式指向程序目录里的 PromptVault-data
   C. 主进程 / 存储层不再把业务数据默认指向 下载 / 文档 / 桌面 / 系统临时目录；另存与导出默认落在 PromptVault-data\exports
      v0.8.2 唯一例外：正式运行的单实例锁固定放在系统临时目录 PromptVault-single-instance-lock（跨安装目录共用，非业务数据）
   D. 旧版 AppData 数据只读复制：不改名旧目录、不写 .pv-migrated、不在外部生成任何新文件
   E. 打包默认目标为免安装目录版（dir），不再默认打单文件便携 EXE（运行时会自解压到系统 TEMP）
   运行：node tools/test-containment.mjs */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const require = createRequire(import.meta.url);
const { readAppSource, readStoreSource } = require('./source-bundles');
const PKG = require('../package.json');
const dd = require('../src/datadir.js');

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
}

const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
const storeSrc = readStoreSource();
const preloadSrc = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
const datadirSrc = fs.readFileSync(path.join(ROOT, 'src', 'datadir.js'), 'utf8');
const appSrc = readAppSource();
const htmlSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');

// A. 版本
ok(/^\d+\.\d+\.\d+$/.test(PKG.version) && appSrc.includes(`const APP_VERSION = '${PKG.version}'`) && appSrc.includes(`'${PKG.version}': [`) && htmlSrc.includes('提示词库 v' + PKG.version),
  'VERSION_SYNCED', { pkg: PKG.version });

// B. 所有 Electron 可写运行目录都钉在程序目录的数据目录内
ok(mainSrc.includes("app.setPath('userData', res.target)") && mainSrc.includes("app.setPath('sessionData', res.target)"),
  'USER_AND_SESSION_DATA_IN_PROGRAM_DIR');
ok(/const logsDir = path\.join\(res\.target, 'logs'\)/.test(mainSrc) && mainSrc.includes("app.setPath('logs', logsDir)") && /const crashDir = path\.join\(res\.target, 'Crashpad'\)/.test(mainSrc) && mainSrc.includes("app.setPath('crashDumps', crashDir)"),
  'LOGS_AND_CRASH_DUMP_IN_PROGRAM_DIR');

// C. 不再把业务数据写到程序目录外的默认目录；另存 / 导出对话框默认落在 exports。
//    v0.8.2 单实例锁是唯一获准例外：只允许读 temp 来构造固定锁目录，不能用作业务数据目录。
const LOCK_DIR_LINE = "const SINGLE_INSTANCE_LOCK_DIR = path.join(app.getPath('temp'), 'PromptVault-single-instance-lock');";
const mainWithoutLockDir = mainSrc.replace(LOCK_DIR_LINE, '');
ok(mainWithoutLockDir !== mainSrc && mainSrc.split("getPath('temp')").length === 2
  && !/getPath\('(?:downloads|documents|desktop|recent|temp)'\)/.test(mainWithoutLockDir)
  && !/getPath\('(?:downloads|documents|desktop|recent|temp)'\)/.test(storeSrc),
  'NO_EXTERNAL_DEFAULT_DIRS', { main: (mainWithoutLockDir.match(/getPath\('[a-zA-Z]+'\)/g) || []), store: (storeSrc.match(/getPath\('[a-zA-Z]+'\)/g) || []) });
ok(/function exportsDir\(\)[\s\S]{0,200}getPaths\(\)[\s\S]{0,100}\.exports/.test(mainSrc) && (mainSrc.match(/exportsDir\(\)/g) || []).length >= 4,
  'EXPORT_DIALOG_DEFAULT_IN_DATA_DIR', { uses: (mainSrc.match(/exportsDir\(\)/g) || []).length });
ok(storeSrc.includes("const root = app.getPath('userData')") && (storeSrc.match(/app\.getPath\(/g) || []).length === 1,
  'STORE_ROOT_IS_ONLY_USER_DATA');
ok(!/os\.tmpdir\(|process\.env\.TEMP|process\.env\.TMP|APPDATA/.test(mainSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')) && !/os\.tmpdir\(/.test(storeSrc) && !/os\.tmpdir\(/.test(preloadSrc) && !/os\.tmpdir\(/.test(appSrc),
  'NO_SYSTEM_TEMP_USAGE_IN_APP_CODE');

// D. 旧版数据迁移严格只读：不改名、不新增旧目录里的任何文件
ok(!/renameSync\(plan\.legacy/.test(datadirSrc) && !/writeFileSync\(path\.join\(plan\.legacy/.test(datadirSrc) && !/已迁移备份/.test(datadirSrc),
  'LEGACY_MIGRATION_IS_READ_ONLY_IN_CODE');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-containment-'));
try {
  const base = path.join(tmp, 'app');
  const legacy = path.join(tmp, 'legacy');
  fs.mkdirSync(path.join(legacy, 'library', 'packs', 'l_1'), { recursive: true });
  fs.mkdirSync(path.join(legacy, 'Cache'), { recursive: true });
  fs.writeFileSync(path.join(legacy, 'data.json'), '{"format":"pv-index","version":5,"lines":[]}');
  fs.writeFileSync(path.join(legacy, 'library', 'packs', 'l_1', 'pack.json'), '{"id":"l_1"}');
  fs.writeFileSync(path.join(legacy, 'Cache', 'c'), 'x');
  const before = [];
  const snap = (dir, rel = '') => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, e.name);
      const r = rel ? rel + '/' + e.name : e.name;
      before.push(r);
      if (e.isDirectory()) snap(p, r); else before.push('  ' + fs.statSync(p).size + ':' + fs.readFileSync(p, 'utf8'));
    }
  };
  snap(legacy);
  const plan = dd.planDataDir({ isPackaged: true, exeDir: base, legacyUserData: legacy });
  const res = dd.prepareDataDir(plan);
  const after = [];
  const snap2 = (dir, rel = '') => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, e.name);
      const r = rel ? rel + '/' + e.name : e.name;
      after.push(r);
      if (e.isDirectory()) snap2(p, r); else after.push('  ' + fs.statSync(p).size + ':' + fs.readFileSync(p, 'utf8'));
    }
  };
  snap2(legacy);
  const target = path.join(base, 'PromptVault-data');
  ok(res.ok && res.migrated === true && fs.existsSync(path.join(target, 'data.json')) && fs.existsSync(path.join(target, 'library', 'packs', 'l_1', 'pack.json')),
    'MIGRATION_COPIES_DATA_INTO_PROGRAM_DIR', { res, target });
  ok(JSON.stringify(before) === JSON.stringify(after), 'MIGRATION_LEAVES_LEGACY_DIR_UNTOUCHED', { before: before.length, after: after.length });
  ok(!fs.existsSync(path.join(legacy, '.pv-migrated')) && !fs.existsSync(path.join(target, 'Cache')), 'MIGRATION_NO_MARKER_NO_CACHE');
  const stray = fs.readdirSync(tmp).filter((n) => n !== 'app' && n !== 'legacy');
  ok(stray.length === 0, 'MIGRATION_NO_FILES_OUTSIDE_PROGRAM_DIR', stray);
  const staged = fs.readdirSync(base).filter((n) => n.includes('.migrating-'));
  ok(staged.length === 0, 'MIGRATION_NO_STAGING_LEFTOVER', staged);
} catch (e) {
  ok(false, 'MIGRATION_TEST_EXCEPTION', String(e && e.stack || e));
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 2 }); } catch (_) {}
}

// E. 打包配置：默认输出免安装目录版，不再默认 portable（自解压到 TEMP）
ok(String(PKG.scripts.dist).includes('--win dir') && String(PKG.scripts['dist:dir']).includes('--win dir'), 'DIST_SCRIPT_BUILDS_DIRECTORY_VERSION', PKG.scripts.dist);
ok(Array.isArray(PKG.build?.win?.target) && PKG.build.win.target[0]?.target === 'dir', 'BUILD_TARGET_IS_DIR_NOT_PORTABLE', PKG.build?.win?.target);

// E2. v0.6.0 OCR：完全离线（模型内置、不下载）、许可为 Apache-2.0 免费商用、打包时原生模块与模型解出 asar
const ocrSrc = fs.existsSync(path.join(ROOT, 'src', 'ocr.js')) ? fs.readFileSync(path.join(ROOT, 'src', 'ocr.js'), 'utf8') : '';
const imgeditSrc = fs.existsSync(path.join(ROOT, 'src', 'imgedit.js')) ? fs.readFileSync(path.join(ROOT, 'src', 'imgedit.js'), 'utf8') : '';
const modelDir = path.join(ROOT, 'src', 'ocr-models');
const modelFiles = ['ch_PP-OCRv4_det_mobile.onnx', 'ch_PP-OCRv4_rec_mobile.onnx', 'ch_ppocr_mobile_v2.0_cls_mobile.onnx', 'ch_PP-OCRv4_rec_mobile-dictionary.txt'];
ok(modelFiles.every((f) => fs.existsSync(path.join(modelDir, f)) && fs.statSync(path.join(modelDir, f)).size > 1000)
  && fs.existsSync(path.join(modelDir, 'LICENSE-RapidOCR.txt')) && fs.readFileSync(path.join(modelDir, 'LICENSE-RapidOCR.txt'), 'utf8').includes('Apache License'),
  'OCR_MODELS_BUNDLED_WITH_APACHE_LICENSE', modelFiles.map((f) => fs.existsSync(path.join(modelDir, f)) ? fs.statSync(path.join(modelDir, f)).size : -1));
ok(ocrSrc.includes('autoDownloadModels: false') && ocrSrc.includes('autoDownloadFonts: false') && ocrSrc.includes("path.join(__dirname, 'ocr-models')")
  && !/https?:\/\/|fetch\(|net\.request|https\.request|http\.request|downloadFile/.test(ocrSrc),
  'OCR_ENGINE_OFFLINE_NO_DOWNLOAD');
ok(ocrSrc.includes("replace(/([\\\\/])app\\.asar([\\\\/])/, '$1app.asar.unpacked$2')") && ocrSrc.includes("await import('rapidocr-node')")
  && imgeditSrc && !/https?:\/\/|fetch\(/.test(imgeditSrc),
  'OCR_ASAR_UNPACKED_PATH_AND_LOCAL_EDIT');
ok(String(PKG.dependencies?.['rapidocr-node'] || '') === '0.3.4' && Array.isArray(PKG.build.asarUnpack)
  && ['node_modules/onnxruntime-node/**', 'node_modules/sharp/**', 'node_modules/@img/**', 'src/ocr-models/**'].every((g) => PKG.build.asarUnpack.includes(g)),
  'OCR_NATIVE_MODULES_AND_MODELS_UNPACKED', { dep: PKG.dependencies?.['rapidocr-node'], unpack: PKG.build.asarUnpack });
ok(mainSrc.includes("ipcMain.handle('lb:ocr'") && /clipboard\.writeText\(r\.text\)/.test(mainSrc)
  && /lbOcr:\s*\(payload\)\s*=>\s*invoke\('lb:ocr'/.test(preloadSrc) && appSrc.includes('PV.lbOcr(') && htmlSrc.includes('data-lb="ocr"'),
  'OCR_RESULT_WRITTEN_TO_CLIPBOARD');

// E3. v0.6.0 开源合规：功能用到的 GitHub 开源代码 / 模型，其版权行写入源码，许可与声明文件齐全
const thirdCode = fs.existsSync(path.join(ROOT, 'THIRD-PARTY-CODE.md')) ? fs.readFileSync(path.join(ROOT, 'THIRD-PARTY-CODE.md'), 'utf8') : '';
ok(ocrSrc.includes('Copyright (c) 2026 OSpoon') && ocrSrc.includes('Copyright (c) 2021 RapidOCR Authors')
  && ocrSrc.includes('Copyright (c) 2016 PaddlePaddle Authors') && ocrSrc.includes('Copyright (c) Microsoft Corporation'),
  'OCR_SOURCE_HAS_THIRD_PARTY_COPYRIGHTS');
ok(thirdCode.includes('https://github.com/OSpoon/RapidOCRNode') && thirdCode.includes('https://github.com/RapidAI/RapidOCR')
  && thirdCode.includes('https://github.com/PaddlePaddle/PaddleOCR') && thirdCode.includes('https://github.com/microsoft/onnxruntime')
  && thirdCode.includes('https://github.com/lovell/sharp') && thirdCode.includes('https://github.com/electron/electron')
  && thirdCode.includes('Apache-2.0') && thirdCode.includes('MIT') && thirdCode.includes('LGPL-3.0-or-later'),
  'THIRD_PARTY_CODE_DECLARATION_LISTED');
ok(['LICENSE-rapidocr-node.md', 'NOTICE-rapidocr-node.md', 'MODEL-LICENSES-rapidocr-node.md', 'LICENSE-RapidOCR.txt', 'LICENSE-onnxruntime-node.txt', 'README.md']
  .every((f) => fs.existsSync(path.join(modelDir, f)) && fs.statSync(path.join(modelDir, f)).size > 100)
  && fs.readFileSync(path.join(modelDir, 'LICENSE-onnxruntime-node.txt'), 'utf8').includes('Copyright (c) Microsoft Corporation'),
  'OCR_MODELS_DIR_HAS_ALL_LICENSES');

console.log(`\nRESULT ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
