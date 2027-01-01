/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* npm run lint:tools —— 逐文件 node --check，确认全部测试/工具脚本语法可解析（v0.7.2 工程优化批） */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const files = fs.readdirSync(__dirname)
  .filter((f) => /\.(js|cjs|mjs)$/.test(f) && !f.startsWith('_'))
  .sort();
let bad = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', path.join(__dirname, f)], { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) {
    bad++;
    console.log('FAIL ' + f + '\n' + (r.stderr || r.stdout || '').trim());
  }
}
console.log(`lint:tools 检查 ${files.length} 个脚本，${bad} 个语法错误`);
process.exit(bad ? 1 : 0);
