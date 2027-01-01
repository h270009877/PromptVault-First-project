/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 把 c8 的 coverage/coverage-summary.json 转成 GitHub Actions Summary 的 Markdown 表格（v0.7.2 工程优化批） */
'use strict';
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', 'coverage', 'coverage-summary.json');
if (!fs.existsSync(file)) {
  console.log('未找到 coverage/coverage-summary.json，跳过覆盖率摘要。');
  process.exit(0);
}
const sum = JSON.parse(fs.readFileSync(file, 'utf8'));
const pct = (m) => (m && typeof m.pct === 'number' ? m.pct.toFixed(2) + '%' : '-');
console.log('### Electron 端到端子集覆盖率（V8 → c8）\n');
console.log('| 文件 | 语句 | 分支 | 函数 | 行 |');
console.log('| --- | ---: | ---: | ---: | ---: |');
for (const [name, m] of Object.entries(sum)) {
  if (name === 'total') continue;
  const label = path.relative(path.join(__dirname, '..'), name).replace(/\\/g, '/');
  console.log(`| ${label} | ${pct(m.statements)} | ${pct(m.branches)} | ${pct(m.functions)} | ${pct(m.lines)} |`);
}
const t = sum.total || {};
console.log(`| **合计** | **${pct(t.statements)}** | **${pct(t.branches)}** | **${pct(t.functions)}** | **${pct(t.lines)}** |`);
console.log('\n> 覆盖率仅统计本次夜间/手动触发的 E2E 子集实际加载到的 src 文件；详细 HTML 见构建产物的 coverage/ 目录。');
