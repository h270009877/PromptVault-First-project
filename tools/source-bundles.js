/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 源码聚合读取：渲染层 app.js 与持久层 store.js 自 v0.7.2 起拆成多个原生 ES Module。
   静态回归测试关心的是「整份源码里有没有某段实现」，所以统一通过这里读取：
   入口文件 + 拆分后的模块文件，按固定顺序拼回一份文本（只用于文本断言，不参与运行）。 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function moduleFiles(dir, exts) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && exts.includes(path.extname(d.name)))
    .map((d) => path.join(dir, d.name))
    .sort((a, b) => a.localeCompare(b, 'en'));
}

function appSourceFiles() {
  return [path.join(ROOT, 'src', 'renderer', 'app.js'), ...moduleFiles(path.join(ROOT, 'src', 'renderer', 'app'), ['.js'])];
}

function storeSourceFiles() {
  return [path.join(ROOT, 'src', 'store.js'), ...moduleFiles(path.join(ROOT, 'src', 'store'), ['.js', '.mjs']), ...moduleFiles(path.join(ROOT, 'src', 'store', 'sync'), ['.js', '.mjs'])];
}

function bundle(files) {
  return files.map((file) => fs.readFileSync(file, 'utf8')).join('\n');
}

function readAppSource() { return bundle(appSourceFiles()); }
function readStoreSource() { return bundle(storeSourceFiles()); }

/** 相对仓库根、以 / 分隔的路径，供打包产物逐文件核对。 */
function relPaths(files) { return files.map((file) => path.relative(ROOT, file).split(path.sep).join('/')); }

module.exports = { ROOT, appSourceFiles, storeSourceFiles, readAppSource, readStoreSource, relPaths };
