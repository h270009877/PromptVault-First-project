#!/usr/bin/env node
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 生成 THIRD-PARTY-NOTICES.md（第三方开源组件声明）。
   - 数据来源：package-lock.json（生产依赖，devDependencies 不随产品分发）与 node_modules 内的 author/homepage
   - 只列 Windows x64 发布包实际打包进去的平台相关依赖（sharp / libvips 的其他平台包不列）
   - 用法：node tools/gen-third-party-notices.mjs          → 生成 THIRD-PARTY-NOTICES.md
          node tools/gen-third-party-notices.mjs --check  → 只核对现有文件是否与依赖一致（CI 用，不写文件）
   纯 Node 脚本，不依赖 Electron。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'THIRD-PARTY-NOTICES.md');
const CHECK = process.argv.includes('--check');

// 非 win32-x64 平台的预编译包不进入 Windows 发布包，也不计入声明
// （sharp 的平台包为 @img/sharp-<平台>，libvips 为 @img/sharp-libvips-<平台>，koffi 为 @koromix/koffi-<平台>）
// 注意：可选依赖是否被 npm 实际安装随 npm/Node 版本不同而不同，声明必须只由 lockfile 决定；
// 否则同一提交在本地与 CI 会因可选平台包解包差异而生成不同文本。
const OTHER_PLATFORM = /^@img\/sharp-(?!win32-x64$)/;
const OTHER_LIBVIPS = /^@img\/sharp-libvips-(?!win32-x64$)/;
const OTHER_KOFFI = /^@koromix\/koffi-(?!win32-x64$)/;
/** @param {any} meta @param {string} name */
function notShippedOptional(meta, name) {
  if (OTHER_PLATFORM.test(name) || OTHER_LIBVIPS.test(name) || OTHER_KOFFI.test(name)) return true;
  if (!meta.optional) return false;
  // 没有声明 win32/x64 的可选包（如 wasm 用的 @emnapi/runtime、其他平台二进制）不会进入 Windows x64 目录版。
  const os = Array.isArray(meta.os) ? meta.os : [];
  const cpu = Array.isArray(meta.cpu) ? meta.cpu : [];
  return !(os.includes('win32') && cpu.includes('x64'));
}

const lockPath = path.join(ROOT, 'package-lock.json');
if (!fs.existsSync(lockPath)) {
  console.error('找不到 package-lock.json，请在项目根目录执行');
  process.exit(1);
}
const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
const pkgs = lock.packages || {};

const nameOf = (key) => key.replace(/^.*node_modules\//, '');
const rows = [];
for (const [key, meta] of Object.entries(pkgs)) {
  if (!key || meta.dev) continue; // 只列生产依赖
  const name = nameOf(key);
  if (notShippedOptional(meta, name)) continue;
  let author = '';
  let homepage = '';
  const pj = path.join(ROOT, 'node_modules', name, 'package.json');
  try {
    const j = JSON.parse(fs.readFileSync(pj, 'utf8'));
    author = typeof j.author === 'string' ? j.author : (j.author && j.author.name) || '';
    homepage = (typeof j.homepage === 'string' && j.homepage) || (j.repository && (j.repository.url || j.repository)) || '';
  } catch (_) { /* node_modules 未安装时退化：只列名字与许可证 */ }
  rows.push({
    name,
    version: meta.version || '',
    license: meta.license || 'UNKNOWN',
    author: String(author).replace(/\s*<[^>]*>/g, '').replace(/\s*\(.*?\)\s*/g, ' ').trim(),
    homepage: String(homepage).replace(/^git\+/, '').replace(/\.git$/, ''),
  });
}
rows.sort((a, b) => a.name.localeCompare(b.name));

const appPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const lines = [];
lines.push('# 第三方开源组件声明（Third-Party Notices）');
lines.push('');
lines.push(`> 适用于 PromptVault v${appPkg.version} 及后续版本。本文件由 \`node tools/gen-third-party-notices.mjs\` 依据 \`package-lock.json\` 自动生成，请勿手工编辑；升级依赖后重新生成。`);
lines.push('');
lines.push('PromptVault 本身以 MIT 许可证发布（见 [LICENSE](LICENSE)）。程序运行与构建过程中使用了以下第三方开源组件，其版权归各自作者所有，并分别遵循各自的许可证。');
lines.push('');
lines.push('> 按功能列出的 GitHub 开源代码 / 模型来源、版权声明原文与我们的履行方式，见 [THIRD-PARTY-CODE.md](THIRD-PARTY-CODE.md)。');
lines.push('');
lines.push('## 一、随产品分发的第三方组件（运行时依赖）');
lines.push('');
lines.push('以下组件由 `dependencies` 引入，打包时进入 `resources/app.asar` 或 `resources/app.asar.unpacked`：');
lines.push('');
lines.push('| 组件 | 版本 | 许可证 | 作者 | 主页 |');
lines.push('| --- | --- | --- | --- | --- |');
for (const r of rows) {
  lines.push(`| ${r.name} | ${r.version} | ${r.license} | ${r.author || '-'} | ${r.homepage ? `<${r.homepage}>` : '-'} |`);
}
lines.push('');
lines.push('### 需要特别说明的组件');
lines.push('');
lines.push('- **RapidOCR 与 PP-OCRv4 mobile 模型**：文字识别（OCR）使用 `rapidocr-node`（Apache-2.0）。内嵌的检测 / 方向分类 / 识别模型与字典来自 RapidOCR v3.10.0 发布的 PP-OCRv4 mobile 模型（Apache-2.0，版权归 PaddleOCR / RapidOCR 及其权利人），位于 `src/ocr-models/`，随附许可证全文见该目录下的 `LICENSE-RapidOCR.txt`、`LICENSE-rapidocr-node.md`、`NOTICE-rapidocr-node.md`、`MODEL-LICENSES-rapidocr-node.md`。');
lines.push('- **Electron**：桌面运行时框架，MIT 许可证，版权归 OpenJS Foundation 与 Electron 贡献者；其内置的 Chromium、Node.js 等组件声明见发布包内 `LICENSE.electron.txt` 与 `LICENSES.chromium.html`。');
lines.push('- **sharp 与预编译 libvips（`@img/sharp-win32-x64`）**：sharp 本身为 Apache-2.0；其 Windows 预编译包内含 libvips，libvips 采用 LGPL-3.0-or-later。本产品未修改 sharp 与 libvips，仅以动态库方式随包分发；对应源码可从 <https://github.com/lovell/sharp> 与 <https://github.com/libvips/libvips> 获取。');
lines.push('- **onnxruntime-node**：MIT 许可证（`Copyright (c) Microsoft Corporation`），用于在本地推理 ONNX 模型；其原生库已解包到 `resources/app.asar.unpacked`。该 npm 包本身未随附 LICENSE 文件，本项目按 MIT 要求在 `src/ocr-models/LICENSE-onnxruntime-node.txt` 补齐了许可全文。');
lines.push('');
lines.push('## 二、仅开发 / 构建期使用的组件（不随产品分发）');
lines.push('');
lines.push('`devDependencies` 中的 Electron 开发工具链、electron-builder 等只用于开发调试与打包，不进入最终用户安装目录，其许可证以各自 npm 包为准（`node_modules/<包名>/LICENSE`）。');
lines.push('');
lines.push('## 三、许可证全文与获取方式');
lines.push('');
lines.push('- 各 npm 包完整许可证文本位于 `node_modules/<包名>/LICENSE*`，或执行 `npm install` 后查看。');
lines.push('- 直接用于功能的开源代码 / 模型与版权声明原文：见 [THIRD-PARTY-CODE.md](THIRD-PARTY-CODE.md)。');
lines.push('- OCR 相关许可与 NOTICE 副本：`src/ocr-models/LICENSE-*.txt`、`LICENSE-*.md`、`NOTICE-*.md`（随包分发）。');
lines.push('- Apache-2.0 许可证全文：<https://www.apache.org/licenses/LICENSE-2.0>');
lines.push('- LGPL-3.0 许可证全文：<https://www.gnu.org/licenses/lgpl-3.0.html>');
lines.push('- 如需某组件对应的完整源码或本声明遗漏的组件，请通过仓库 Issue 联系我们。');
lines.push('');

const content = lines.join('\n');
if (CHECK) {
  // Windows 上的编辑器/检出工具可能把工作区文本转成 CRLF；生成器固定输出 LF，比较前统一换行。
  const old = (fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '').replace(/\r\n/g, '\n');
  if (old !== content) {
    console.error('THIRD-PARTY-NOTICES.md 与当前依赖不一致，请执行：node tools/gen-third-party-notices.mjs');
    process.exit(1);
  }
  console.log('THIRD-PARTY-NOTICES.md 与依赖一致（' + rows.length + ' 个运行时组件）');
  process.exit(0);
}
fs.writeFileSync(OUT, content, 'utf8');
console.log('已生成 THIRD-PARTY-NOTICES.md：' + rows.length + ' 个运行时组件');
