#!/usr/bin/env node
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/**
 * 自动生成《PromptVault 操作手册》单文件 HTML（可离线打开、可 Ctrl+P 打印为 PDF）。
 *
 * 用法：node tools/gen-manual.mjs   （或 npm run manual）
 * 输出：docs/PromptVault-操作手册.html
 *
 * 「自动」的部分（改代码后重新生成即同步，不用手改文档）：
 *   - 版本号：取自 package.json 的 version
 *   - 快捷键速查表：从 src/renderer/index.html 的 #hkBody 弹窗内容解析
 *   - 大图预览悬浮工具栏按钮：从 #imgLightboxTools 的按钮 title（含快捷键提示）解析
 * 其余操作说明为人工撰写的正文，随功能改动维护本脚本里的模板即可。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', 'PromptVault-操作手册.html');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const indexHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
const VERSION = pkg.version;
const DATE = new Date();
const DATE_CN = `${DATE.getFullYear()} 年 ${DATE.getMonth() + 1} 月 ${DATE.getDate()} 日`;

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* ---------- 1) 解析快捷键速查（#hkBody 里的 hk-group / hk-row） ---------- */
function parseHotkeys(html) {
  const start = html.indexOf('id="hkBody"');
  if (start < 0) throw new Error('未找到 #hkBody（快捷键速查弹窗）');
  const end = html.indexOf('class="modal-foot"', start);
  const block = html.slice(start, end > start ? end : undefined);
  const groups = [];
  for (const part of block.split('<div class="hk-group">').slice(1)) {
    const title = (part.match(/<div class="hk-title">([\s\S]*?)<\/div>/) || [])[1] || '其它';
    const rows = [];
    for (const row of part.split('<div class="hk-row">').slice(1)) {
      const seg = row.slice(0, row.indexOf('</div>') + 6);
      const kbds = [];
      const kRe = /<kbd>([\s\S]*?)<\/kbd>/g;
      let m;
      while ((m = kRe.exec(seg))) kbds.push(m[1].replace(/<[^>]+>/g, '').trim());
      const desc = (seg.match(/<\/kbd>\s*<span>([\s\S]*?)<\/span>/) || [])[1] || '';
      if (kbds.length && desc) rows.push({ keys: kbds, desc: desc.replace(/<[^>]+>/g, '').trim() });
    }
    if (rows.length) groups.push({ title: title.replace(/<[^>]+>/g, '').trim(), rows });
  }
  return groups;
}

/* ---------- 2) 解析大图预览工具栏按钮（data-lb + title） ---------- */
function parseToolbar(html) {
  const start = html.indexOf('id="imgLightboxTools"');
  if (start < 0) throw new Error('未找到 #imgLightboxTools（图片悬浮工具栏）');
  const end = html.indexOf('id="imgLightboxCropBar"', start);
  const block = html.slice(start, end > start ? end : undefined);
  const out = [];
  for (const btn of block.split('<button').slice(1)) {
    const seg = btn.slice(0, btn.indexOf('>') + 1);
    const act = (seg.match(/data-lb="([^"]+)"/) || [])[1];
    const title = (seg.match(/title="([^"]+)"/) || [])[1];
    if (act && title) out.push({ act, title });
  }
  return out;
}

const hotkeyGroups = parseHotkeys(indexHtml);
const toolbarBtns = parseToolbar(indexHtml);

const kbds = (arr) => arr.map((k) => `<kbd>${esc(k)}</kbd>`).join(' ');

/* ---------- 3) 组装自动表格 ---------- */
const hotkeyHtml = hotkeyGroups.map((g) => `
<h3>${esc(g.title)}</h3>
<table class="t">
  <thead><tr><th style="width:190px">按键</th><th>作用</th></tr></thead>
  <tbody>
    ${g.rows.map((r) => `<tr><td>${kbds(r.keys)}</td><td>${esc(r.desc)}</td></tr>`).join('\n    ')}
  </tbody>
</table>`).join('\n');

const LB_LABEL = {
  rotate: '旋转', crop: '裁切', 'zoom-out': '缩小', 'zoom-reset': '缩放百分比', 'zoom-in': '放大',
  fit: '适合窗口', one: '1:1 原始像素', save: '另存为', ocr: 'OCR 文字识别', reveal: '打开位置', reset: '还原',
};
const LB_NOTE = {
  'zoom-reset': '按钮中间显示当前缩放比例（如 100%），点一下回到「适合窗口」',
  reset: '只有做过旋转或裁切后才出现',
};
const toolbarHtml = `
<table class="t">
  <thead><tr><th style="width:170px">按钮</th><th>作用</th><th style="width:220px">说明</th></tr></thead>
  <tbody>
    ${toolbarBtns.map((b) => {
      const name = LB_LABEL[b.act] || b.act;
      return `<tr><td><b>${esc(name)}</b></td><td>${esc(b.title)}</td><td>${esc(LB_NOTE[b.act] || '')}</td></tr>`;
    }).join('\n    ')}
  </tbody>
</table>`;

/* ---------- 4) 页面样式 ---------- */
const CSS = `
:root{--bg:#eef2f7;--card:#fff;--ink:#1f2937;--sub:#4b5563;--muted:#6b7280;--line:#e5e7eb;--accent:#2563eb;--accent-2:#eff6ff;--warn:#b45309;--warn-bg:#fffbeb;--ok:#047857;--ok-bg:#ecfdf5;--code-bg:#f3f4f6}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.75 "Segoe UI","Microsoft YaHei","PingFang SC","Hiragino Sans GB",sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
.layout{max-width:1200px;margin:0 auto;padding:28px 20px 60px;display:grid;grid-template-columns:240px minmax(0,1fr);gap:24px;align-items:start}
.toc{position:sticky;top:20px;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 14px;max-height:calc(100vh - 40px);overflow:auto;font-size:13.5px}
.toc b{display:block;font-size:12px;letter-spacing:.12em;color:var(--muted);margin:2px 6px 8px}
.toc a{display:block;color:var(--sub);padding:5px 8px;border-radius:8px;line-height:1.45}
.toc a:hover{background:var(--accent-2);color:var(--accent);text-decoration:none}
.content{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:40px 44px;min-width:0}
.hero{background:linear-gradient(135deg,#1e3a8a 0%,#2563eb 55%,#3b82f6 100%);color:#fff;border-radius:14px;padding:30px 32px;margin-bottom:34px}
.hero .v{display:inline-block;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.3);border-radius:999px;padding:2px 12px;font-size:12.5px;letter-spacing:.04em}
.hero h1{margin:12px 0 6px;font-size:30px;line-height:1.3;letter-spacing:.01em}
.hero p{margin:0;opacity:.92;font-size:14.5px}
.hero .meta{margin-top:16px;font-size:12.5px;opacity:.82}
h2{font-size:21px;margin:44px 0 14px;padding-left:12px;border-left:4px solid var(--accent);line-height:1.35;scroll-margin-top:16px}
h2:first-of-type{margin-top:0}
h3{font-size:16px;margin:24px 0 8px;color:#111827}
p{margin:8px 0}
ul,ol{margin:8px 0;padding-left:22px}
li{margin:4px 0}
kbd{display:inline-block;font:12px/1.5 Consolas,"Courier New",monospace;background:#fff;border:1px solid #d1d5db;border-bottom-width:2px;border-radius:6px;padding:1px 7px;margin:0 2px;color:#111827;white-space:nowrap}
code{font:13px/1.5 Consolas,"Courier New",monospace;background:var(--code-bg);padding:1px 5px;border-radius:4px}
table.t{width:100%;border-collapse:collapse;margin:10px 0 16px;font-size:14px}
table.t th{background:#f8fafc;text-align:left;font-weight:600;color:#334155;padding:8px 10px;border:1px solid var(--line);white-space:nowrap}
table.t td{padding:8px 10px;border:1px solid var(--line);vertical-align:top}
table.t tr:nth-child(even) td{background:#fcfdff}
.tip,.warn,.ok{border-radius:10px;padding:10px 14px;margin:12px 0;font-size:14px}
.tip{background:var(--accent-2);border:1px solid #bfdbfe;color:#1e40af}
.warn{background:var(--warn-bg);border:1px solid #fde68a;color:#92400e}
.ok{background:var(--ok-bg);border:1px solid #a7f3d0;color:#065f46}
.steps{counter-reset:st;list-style:none;padding-left:0}
.steps li{counter-increment:st;position:relative;padding-left:34px;margin:10px 0}
.steps li:before{content:counter(st);position:absolute;left:0;top:2px;width:22px;height:22px;border-radius:50%;background:var(--accent);color:#fff;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.card{border:1px solid var(--line);border-radius:10px;padding:12px 14px;background:#fbfdff}
.card b{display:block;margin-bottom:2px}
.card span{font-size:13.5px;color:var(--sub)}
.footer{margin-top:46px;padding-top:16px;border-top:1px solid var(--line);color:var(--muted);font-size:12.5px}
.gen{font-size:12px;color:var(--muted);margin-top:6px}
@media (max-width:900px){.layout{grid-template-columns:1fr}.toc{position:static;max-height:none}.content{padding:26px 20px}.grid2{grid-template-columns:1fr}}
@media print{
  body{background:#fff;font-size:11.5pt}
  .layout{display:block;max-width:none;padding:0}
  .toc{display:none}
  .content{border:none;border-radius:0;padding:0}
  .hero{border-radius:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  h2{break-after:avoid;page-break-after:avoid}
  table.t,tr,.card,.tip,.warn,.ok{break-inside:avoid;page-break-inside:avoid}
  a{color:inherit}
}
`;

/* ---------- 5) 正文 ---------- */
const BODY = `
<div class="hero">
  <span class="v">适用版本 v${esc(VERSION)}</span>
  <h1>PromptVault 提示词库 · 操作手册</h1>
  <p>从捕获一条提示词、整理素材库，到大图预览里的旋转、裁切、缩放与离线 OCR，一份手册讲清日常怎么用。</p>
  <div class="meta">手册生成日期：${esc(DATE_CN)} · 本页可直接用浏览器 Ctrl+P 打印或存为 PDF</div>
</div>

<h2 id="s1">1. 一分钟上手</h2>
<p>PromptVault 是一个<strong>本地优先</strong>的电商提示词素材库：不联网、不要账号，所有数据都存在程序目录里的 <code>PromptVault-data</code> 文件夹。</p>
<ol class="steps">
  <li><b>解压后运行</b>：把整个 <code>PromptVault-${esc(VERSION)}-免安装目录版</code> 文件夹解压到可写位置（例如 D 盘或桌面），双击里面的 <code>PromptVault.exe</code>。不要只单独拖走 EXE，它需要同目录的 <code>resources</code> 等文件。</li>
  <li><b>首次运行提示</b>：若 Windows 弹出「已保护你的电脑」，点「更多信息 → 仍要运行」即可（程序未购买签名证书，属正常提示）。</li>
  <li><b>唤出主界面</b>：启动后桌面右侧出现一个 48px 的悬浮球，<b>单击</b>它弹出主界面；窗口可拖动、靠近屏幕边缘会自动吸附。</li>
  <li><b>只保留一个实例（v0.8.2）</b>：开发目录、不同解压副本与便携版共用同一把单实例锁。已有实例时再次双击不会启动分身，而是直接唤醒原实例的主窗口；更新后请用 v0.8.2 的快捷方式启动，旧版本不参与这把共用的锁。</li>
  <li><b>日常使用</b>：主界面里左边选视图，中间浏览卡片，右边看详情与复制提示词；按 <kbd>Ctrl</kbd> <kbd>N</kbd> 随时记一条新提示词。</li>
  <li><b>退出</b>：标题栏右上角的「退出」按钮，或托盘右键「退出 PromptVault」。按 <kbd>Esc</kbd> 或点「收起」只是缩回悬浮球，仍在后台常驻。</li>
</ol>
<div class="tip">第一次打开建议先按 <kbd>?</kbd> 看一眼快捷键速查。全手册里的单键快捷键只在列表页生效；正在输入框里打字时不会误触，<kbd>Ctrl</kbd> 组合键随时可用。</div>

<h2 id="s2">2. 界面总览</h2>
<table class="t">
  <thead><tr><th style="width:130px">区域</th><th>里面有什么</th></tr></thead>
  <tbody>
    <tr><td><b>顶栏</b></td><td>左侧品牌与版本号；中间状态提示「本地 JSON 已落盘 · 图片复制入库 · 每次修改自动比对」；右侧依次是 <b>快捷收录</b>（开剪贴板盒子池）、<kbd>Ctrl+Alt+Space</kbd> 唤起提示、<b>帮助</b>（打开本手册）、<b>快捷键速查</b>（?，直达偏好设置的快捷键页）、<b>偏好设置</b>（参数设置 / 快捷键速查 / 团队协作三合一）、<b>收起</b>（Esc）、<b>退出</b>。</td></tr>
    <tr><td><b>左侧栏</b></td><td>顶部是「提示词拆解」入口和「快速捕获」大按钮（Ctrl N）；中间是四个视图：<b>草稿暂存</b>、<b>全部收集</b>、<b>最终定稿</b>、<b>回收站</b>（带数量角标）；往下是「本周」统计（新增素材包 / 轮次 / 图片）、<b>文件夹</b>（＋ 新建）、<b>标签</b>（「规则」按钮）。</td></tr>
    <tr><td><b>中间画廊</b></td><td>标题与条数；<b>搜索框</b>（关键词 / 语义 / 模糊三档）；<b>筛选</b>（出图工具、成图比例、最近更新时间）与「清除」；<b>排序</b>（最近更新 / 评分）；<b>多选</b>按钮；下方是素材包卡片网格。</td></tr>
    <tr><td><b>右侧详情</b></td><td>选中素材包后显示：轮次页签、当前轮的成品图预览、「复制整包 / 复制正向词 / 复制负向词 / 复制参数」、依次粘贴、最终定稿、编辑、与上一轮对比、导出分享 HTML、导出素材包、回滚到此版等。</td></tr>
    <tr><td><b>底部状态栏</b></td><td>保存状态、数据统计、「打开数据目录」按钮、<b>团队</b>入口（v0.7.0：打开团队协作面板；有待收更新或版本不一致时右上角亮小红点），以及团队同步的开关与状态灯（未设置共享位置时显示灰点「未设置共享位置 · 点此设置」）。</td></tr>
  </tbody>
</table>
<div class="tip"><b>帮助</b>：点顶栏的「帮助」按钮，会在独立窗口里打开这份《操作手册》（离线内置，随程序一起分发，不联网就能看）；关掉手册窗口不影响主界面。手册左侧有目录，点章节名可直接跳到对应段落。</div>

<h2 id="s3">3. 核心概念（看懂这一节，其它都会用）</h2>
<div class="grid2">
  <div class="card"><b>素材包</b><span>一条提示词记录（一条「主线」）：有标题、标签、文件夹，下面挂着若干轮次。</span></div>
  <div class="card"><b>轮次</b><span>对这个素材包的每一次尝试/迭代。每轮有自己的正向词、负向词、参数、图片与备注。改动越多，轮次越多。</span></div>
  <div class="card"><b>最终定稿</b><span>把某一轮（通常是最后一轮）标记为最终结果。按 <kbd>F</kbd> 或点卡片/详情里的最终定稿按钮；「最终定稿」视图只看有最终定稿的素材包。</span></div>
  <div class="card"><b>草稿暂存</b><span>还没想好的草稿先存这里，不占素材库计数；之后点「转为素材包」才正式入库，点「丢弃」则删掉。</span></div>
  <div class="card"><b>回收站</b><span>删除的素材包先进回收站，可「恢复」或「彻底删除」；彻底删除后不可找回。「清空回收站」会全部清掉。</span></div>
  <div class="card"><b>图片分池</b><span>每轮图片分为：<b>成品图</b>（出图结果，第 1 张是主成品图）、<b>附图片</b>（第 1 张是编辑图，第 2 张起是参考图）。图片池每行 8 格，填满自动加一行。</span></div>
  <div class="card"><b>变量模板</b><span>提示词里可写 <code>{{产品}}</code> 这样的变量，在变量栏填入实际值；复制时按已填值替换。</span></div>
  <div class="card"><b>文件夹与标签</b><span>文件夹用于大类分组（每条素材包归属一个）；标签用于细粒度筛选，可在左侧点选，也可在顶栏/自动生成。</span></div>
</div>

<h2 id="s4">4. 快速捕获：记一条新提示词</h2>
<ol class="steps">
  <li>点左上「<b>快速捕获</b>」按钮，或按 <kbd>Ctrl</kbd> <kbd>N</kbd>（列表页也可直接按 <kbd>N</kbd>），弹窗打开后光标就在正向提示词框。</li>
  <li><b>标题</b>：可手写，也可点标题旁的「智能」按钮——从正向提示词里提取主体和场景，自动生成 20 字以内的标题（已有内容时追加在后面）。</li>
  <li><b>标签</b>：在标签栏输入后回车添加；也可以点「分析」展开 <b>16 类关键词面板</b>，点蓝底关键词直接加到标签栏，再点一次移除。可切换「提取程度」后点「重新提取」（<kbd>Ctrl</kbd> <kbd>Enter</kbd>）；下方还有「结构 / 重复 / 矛盾 / 缺失」等分析项可勾选。</li>
  <li><b>成品图</b>：点空位选文件，或点「剪贴板」把刚复制的图贴进来，或从「快捷收录」的盒子池拿图；第 1 张即主成品图。</li>
  <li><b>正向提示词 / 负向提示词</b>：直接粘贴。文本框上方有折叠按钮、剪贴板按钮；变量栏可把选中的词替换成 <code>{{变量}}</code>。</li>
  <li><b>出图工具 / 归属文件夹</b>：下拉选择；出图工具用于筛选与调用模板。</li>
  <li><b>附图片</b>：第 1 张是编辑图（送进改图模型的那张），第 2 张起是参考图 / 产品图。</li>
  <li><b>补充</b>（可选）：「来源」填链接，点右侧图标可用浏览器打开；「文字补充」记拍摄脚本、客户反馈等，点右侧「<b>＋ 添加补充</b>」会在第一个文本框后面再加一个文本框（可以加多个，第 2 个起每个框上方有「✕ 删除」；多个框保存时中间空一行，详情里按段分开显示）；「补充文件」<b>不限数量</b>（每行 4 格，填满自动加一行，可以有第三行、第四行…）、单个 ≤ 2048 MB，可点选或把文件拖进去。鼠标移到已添加的文件格上，右上角会出现两个小按钮：<b>⤓ 下载</b>（打开另存为窗口，把这份文件另存一份）和 <b>✕ 删除</b>（删除所选文件，从这一轮移除）。「补充文件」标题右侧还有「<b>⤓ 全部下载</b>」：选一个文件夹，一次把这一轮全部补充文件各存一份进去（重名自动加 (2)，库里副本不动）。</li>
  <li>点底部「<b>存入草稿</b>」保存。之后到「草稿暂存」里点「转为素材包」正式入库（也可在草稿暂存里继续「编辑」或「丢弃」）。</li>
</ol>
<div class="tip"><b>弹窗防意外退出（v0.8.5 模块）</b>：所有弹窗（快速捕获、编辑轮次、偏好设置 / 快捷键速查 / 团队协作、剪贴板盒子池、新建文件夹、轮次对比、删除确认、标签规则，以及拆解台里的历史版本等弹窗）都<b>不会因为点窗口外空白而关闭</b>；点到空白时弹窗会连续<b>抖动警示 5 秒</b>并弹出提示。要退出弹窗请用明确动作：右上角 <b>✕</b>、弹窗内的「取消 / 完成 / 知道了」按钮，或按 <kbd>Esc</kbd>；整个程序仍可用窗口右上角 ✕、<kbd>Alt</kbd> <kbd>F4</kbd> 或任务栏关闭。关闭前确认已保存。</div>

<h2 id="s5">5. 查找、筛选与管理</h2>
<h3>搜索（三档）</h3>
<table class="t">
  <thead><tr><th style="width:120px">模式</th><th>怎么匹配</th></tr></thead>
  <tbody>
    <tr><td><b>关键词</b></td><td>在标题、正负向词、变量与标签里精确匹配，多个词是「且」的关系。</td></tr>
    <tr><td><b>语义</b></td><td>同义词表 + 命中打分：搜「暖光」也能找到「温暖灯光」这类近义表达（不是向量检索）。</td></tr>
    <tr><td><b>模糊</b></td><td>字按先后顺序出现就算命中，记不全、漏字也能搜到。</td></tr>
  </tbody>
</table>
<p>按 <kbd>/</kbd> 聚焦搜索框并全选；任何时候按 <kbd>Ctrl</kbd> <kbd>K</kbd> 也能聚焦搜索框。</p>

<h3>筛选、排序、视图</h3>
<ul>
  <li><b>筛选</b>：按「出图工具」（看最新一轮的模型）、「成图比例」（看最新一轮参数里的比例）、「最近更新时间」过滤；点「清除」恢复全部。</li>
  <li><b>排序</b>：最近更新 / 评分。</li>
  <li><b>视图切换</b>：数字键 <kbd>1</kbd> 全部收集、<kbd>2</kbd> 最终定稿、<kbd>3</kbd> 草稿暂存、<kbd>4</kbd> 回收站。</li>
  <li><b>文件夹与标签</b>：左侧「文件夹」点 ＋ 新建；「标签」旁的「规则」可查看标签生成规则、词库与全部标签。点击左侧文件夹/标签即可过滤列表。</li>
</ul>

<h3>卡片上的快捷操作</h3>
<ul>
  <li>直接点卡片看右侧详情；详情里可切「轮次页签」，看每一轮的成品图、编辑图与说明。</li>
  <li>卡片封面：左上角不显示出图工具角标、右上角不显示「定」标记（v0.6.4 起，让画面更干净）；是否已定稿看封面左下方的「★ 最终定稿 Rn」标记，以及卡片下方信息行的「最终定稿」按钮（已定稿为蓝底「已最终定稿」）。</li>
  <li>同事共享来的素材包：卡片信息行会多一个浅蓝小标「<b>同事共享 · 署名</b>」（v0.7.0），点开详情在标题下方显示「同事共享 · 来自 谁 · 时间 同步（新增 / 更新了这条）」。</li>
  <li>其它快捷按钮：<b>收藏</b>（☆/★）、<b>编辑</b>（✎）、<b>删除</b>（进回收站）、<b>⋯ 更多</b>（编辑 / 收藏 / 复制正向提示词 / 复制整包 / 删除），鼠标移到卡片右上角即可见。</li>
  <li>卡片下方常驻「复制提示词」「复制整包」两个快捷按钮，悬停即可用。</li>
</ul>

<h3>多选与批量操作</h3>
<ol class="steps">
  <li>点工具栏「多选」或按 <kbd>M</kbd> 进入多选模式，勾选要处理的素材包（可「全选当前筛选结果」/「取消全部勾选」）。</li>
  <li>底部批量条可：统一追加标签、移到某个文件夹、各自最新一轮设为最终定稿、把正向提示词合并复制到剪贴板、一起移入回收站。</li>
  <li>再按 <kbd>M</kbd> 或点「退出多选」结束。</li>
</ol>

<h3>删除与防误删</h3>
<ul>
  <li>单条删除会弹出确认框，要求输入「<b>删除</b>」两字才能确认，防止手滑。</li>
  <li>删除后素材包进入「回收站」，在回收站里可「恢复」回原列表（所有轮次、变量、收藏一起回来），或「彻底删除」/「清空回收站」。</li>
</ul>

<h2 id="s6">6. 右侧详情：复制、对比、编辑、导出</h2>
<table class="t">
  <thead><tr><th style="width:150px">操作</th><th>说明</th></tr></thead>
  <tbody>
    <tr><td><b>复制整包</b></td><td>把这一轮的正向词 + 负向词 + 参数一次复制到剪贴板（变量按已填值替换）。</td></tr>
    <tr><td><b>复制正向词 / 负向词 / 参数</b></td><td>分别只复制其中一项；参数不含 seed。</td></tr>
    <tr><td><b>依次粘贴</b></td><td>点「依次粘贴」后，用 <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>V</kbd> 一项一项粘贴到其它软件：每按一次给下一项，首尾自动相接。按 <kbd>Esc</kbd> 结束。</td></tr>
    <tr><td><b>设为最终定稿</b></td><td>把这一轮标记为最终定稿；已是最终定稿会提示，不重复计数。</td></tr>
    <tr><td><b>⇄ 与上一轮对比</b></td><td>并排看两轮提示词与成品图，改动处高亮；没有上一轮时为禁用。编辑弹窗里也有同样的对比按钮。</td></tr>
    <tr><td><b>✎ 编辑 R1</b></td><td>打开「编辑轮次」弹窗：改图片池、提示词、参数、备注等。底部两个按钮：「仅保存本轮修改」或「存为新轮次（自动对比）」。</td></tr>
    <tr><td><b>回滚到此版</b></td><td>看旧轮次时可把当前内容恢复成那一版（非最新轮才可点）。</td></tr>
    <tr><td><b>导出单文件 HTML</b></td><td>生成只读分享快照（图片内嵌、变量已替换），发给别人用浏览器就能看，不需要安装软件。</td></tr>
    <tr><td><b>导出素材包</b></td><td>把这一条导出成素材包文件，便于备份或转交。</td></tr>
    <tr><td><b>导出工作流</b></td><td>出图工具是 ComfyUI 时出现：导出对应的 ComfyUI 工作流。</td></tr>
    <tr><td><b>✂ 送去拆解</b></td><td>把这一轮正向提示词送进内嵌的「提示词拆解」工具（保留 <code>{{变量}}</code> 原文）。</td></tr>
  </tbody>
</table>
<p>预览区右上角还有一排小工具：<b>切换成品图/编辑图页签</b>、<b>预览大图</b>、<b>另存大图</b>（复制到自选位置，库里原图不动）、<b>打开位置</b>（在资源管理器中定位库里这张图）。</p>

<h2 id="s7">7. 大图预览与悬浮工具栏（v${esc(VERSION)} 重点）</h2>
<p>在右侧详情点「<b>预览大图</b>」即可打开全屏预览。预览时：</p>
<ul>
  <li>用 <kbd>←</kbd> <kbd>→</kbd> 或屏幕两侧热区，可循环翻看本轮的多张最终图；</li>
  <li>点右上角 <b>✕</b> 或按 <kbd>Esc</kbd> 关闭预览（最外层）；</li>
  <li>图片正上方悬浮一条胶囊形工具栏，鼠标悬停每个按钮都有文字提示。</li>
</ul>
<h3>工具栏按钮</h3>
${toolbarHtml}
<h3>旋转</h3>
<ul>
  <li>每点一次<b>顺时针旋转 90°</b>（快捷键 <kbd>R</kbd>）；可连续点，转过 4 次回到原图方向。</li>
  <li>只影响预览里的临时副本，<b>不写回素材库、不改原图</b>。</li>
</ul>
<h3>裁切</h3>
<ol class="steps">
  <li>点「裁切」或按 <kbd>C</kbd> 进入裁切模式：整屏压暗，顶部换成裁切浮条，左右翻页和缩放暂停。</li>
  <li>在图上<b>按住拖出</b>要保留的区域；拖<b>四角手柄</b>调整大小；在框内拖动可移动选框；右下角实时显示选框的原始像素尺寸。</li>
  <li>点「<b>确认裁切</b>」或按 <kbd>Enter</kbd> 生效；点「取消」或按 <kbd>Esc</kbd> 退出裁切（只取消裁切，不会关掉大图）。</li>
</ol>
<h3>缩放三件套</h3>
<ul>
  <li><b>缩小 / 放大</b>：点 <b>−</b> / <b>＋</b>（快捷键 <kbd>-</kbd> / <kbd>+</kbd>）；中间显示当前缩放百分比，点它回到「适合窗口」。</li>
  <li><b>适合</b>（快捷键 <kbd>0</kbd>）：整张图完整显示在窗口内；<b>1:1</b>（快捷键 <kbd>1</kbd>）：按图片原始像素显示。</li>
  <li><b>滚轮缩放</b>：以鼠标所在位置为锚点放大/缩小；<b>双击图片</b>在「适合」与「1:1」之间切换。</li>
  <li><b>拖拽平移</b>：放大到超出窗口后，按住图片拖动即可移动查看。</li>
  <li>非「适合 100%」状态时，左右翻页热区会自动让位，避免误触翻图（仍可点左右箭头）。</li>
</ul>
<h3>另存为</h3>
<ul>
  <li>弹出系统保存窗口，自己选位置和文件名；默认落在 <code>PromptVault-data\\exports</code>，格式按扩展名（PNG / JPEG，默认 PNG）。</li>
  <li><b>旋转、裁切的结果只有点「另存为」才会落盘成文件</b>；库里的原图永远不动。文件名默认带后缀（如 <code>原名-裁切旋转.png</code>）。</li>
</ul>
<h3>OCR 文字识别（离线）</h3>
<ul>
  <li>点「OCR 识别」：识别<b>当前画面</b>里的文字（做过旋转或裁切就识别当前画面，否则识别原图），识别完成后<b>自动把文字复制到剪贴板</b>，并提示识别了几行。</li>
  <li>识别中按钮变灰并显示「识别中…」；首次使用需加载模型，约 2–3 秒，之后通常 1 秒内出结果。</li>
  <li>完全离线：识别引擎与模型随程序内置，不联网、不上传图片；识别结果只写剪贴板，不写入数据库。</li>
  <li>手写体、艺术字、复杂排版识别率会下降；图里没有文字时会提示「没有识别到文字」。</li>
</ul>
<h3>打开位置与还原</h3>
<ul>
  <li><b>打开位置</b>：在资源管理器中打开这张图所在文件夹并选中它。</li>
  <li><b>还原</b>：放弃当前的旋转/裁切（以及缩放），恢复成库里原图；只有做过编辑后才出现这个按钮。</li>
</ul>
<div class="warn">切记：预览里的旋转/裁切是「临时编辑」。关掉预览后再打开，看到的是原图；想保留结果请先「另存为」。</div>

<h2 id="s8">8. 快捷收录：剪贴板盒子池</h2>
<p>做竞品调研或批量摘素材时，不想来回切换窗口，就用顶栏的「<b>快捷收录</b>」：</p>
<ol class="steps">
  <li>点顶栏「快捷收录」，打开「剪贴板盒子池」窗口。窗口开着时，你在任意页面正常复制（Ctrl+C），软件会自动识别是<b>图片 / 文字 / 链接</b>并按顺序放好。</li>
  <li><b>成品图</b>池：收集中，每行 8 格，收满 8 张自动加一行；每行末格是「完成」——点「完成」后，后续复制的图片进入「附图片」池。</li>
  <li><b>文字</b>：按复制顺序依次填入正向提示词 / 负向提示词 / 文字补充；<b>链接</b>：自动填入「来源」框。</li>
  <li>收够了点「<b>录入词库</b>」，把收集到的内容一次性填进「快速捕获」弹窗，核对后存入即可。</li>
  <li>点右上角 ✕ 收起并暂停监听（已收集的内容先留着，不会丢）。</li>
</ol>

<h2 id="s9">9. 提示词拆解</h2>
<p>左侧栏顶部「<b>提示词拆解</b>」会打开内嵌的拆解台（本地页面，<code>pvsplitter://</code> 协议，不联网、无端口）。适合把一大段提示词拆成可编辑的小片段，逐段改写或替换，再<b>合并回填</b>。详情里每轮的「✂ 送去拆解」直接把该轮正向提示词送过去。</p>

<h2 id="s10">10. 团队同步（可选、共享盘）</h2>
<ul>
  <li>同步只读写你们指定的<b>共享文件夹</b>（局域网共享或网盘同步盘），不经过任何服务器、不联网；本机平时照常落盘。</li>
  <li><b>先设置共享位置</b>（v0.6.3 起可配置，不再写死）：顶栏「偏好设置」→ 左侧「<b>参数设置</b>」→「<b>团队同步 · 共享文件夹</b>」里填路径（例如 <code>\\服务器名\共享文件夹</code> 或 <code>D://共享文件夹</code>），或点「<b>选择…</b>」在系统弹框里挑文件夹，选好会自动保存；<b>留空＝未设置</b>，软件只在本机使用、不参与同步。</li>
  <li>底栏开关（<b>同步开 / 同步关</b>）控制「<b>自动同步</b>」：开着＝每 60 分钟自动收取 + 每天 12:00 / 19:30 自动上传；关掉＝只存本机、不自动收取也不自动上传（仍可手动点状态行「立即收取」，或到团队面板点「立即收取」「立即发送我的改动」）。团队协作面板里也有同一个开关（<code>同步开 / 同步关</code>），两处状态始终一致（v0.7.2）；状态灯可看出同步状态：<b>灰点「未设置共享位置 · 点此设置」</b>（点一下直接打开设置里的这一栏）、<b>绿点「已更新 时间」</b>、<b>红点「数据更新 时间」</b>、<b>红点「共享地址连不上 · 点此重试」</b>；点状态可<b>现在检测共享是否有更新</b>。</li>
  <li>自动收件：约每 60 分钟一次（启动后约 8 秒先跑一次），只在同步开关为开时执行；连不上共享会静默跳过，状态显示离线。</li>
  <li>自动上传：每天 <b>12:00</b> 与 <b>19:30</b> 各一次，只在同步开关为开时执行。</li>
  <li>不需要同步的同事保持「未设置」即可，不影响本地全部功能。</li>
</ul>
<h3>团队协作面板（v0.8.2：点底栏「团队」，直达偏好设置的团队协作页）</h3>
<ul>
  <li><b>我的署名</b>：填 1–24 个字（默认用电脑用户名），点「保存署名」或回车；同事收到你的素材包时看到的就是这个名字。</li>
  <li><b>共享位置</b>：这里只读显示当前路径；要改到左侧「参数设置」页的「团队同步 · 共享文件夹」。「打开共享文件夹」直接用资源管理器打开该文件夹。</li>
  <li><b>自动同步开关</b>（v0.7.2）：面板里「立即收取」下方那颗 <code>同步开 / 同步关</code> 和底栏状态栏那颗是同一个开关，点哪边都一样，旁边说明文字跟着开关实时变化：开着＝每 60 分钟自动收取、每天 12:00 / 19:30 自动上传；关着＝不会自动收取 / 上传，只存本机。</li>
  <li><b>立即收取</b>：马上去共享文件夹把同事的新素材收回来（不用等每 60 分钟的自动收取）；<b>立即发送我的改动</b>：把自己改过的素材包立刻打包发到共享文件夹（不用等 12:00 / 19:30）；「没有新改动需要发送」说明当前都已发出。</li>
  <li><b>版本不一致提示</b>：如果同事的某个素材包和你本地那条<b>内容不一样、但对方更新时间不比你新</b>，软件不会覆盖你的版本，而是在这里列出「N 条与同事版本不一致，已保留你的版本」，需要时和同事对一下；之后收到更新的版本会自动从列表消掉（最多记 20 条）。</li>
  <li><b>我的发送回执</b>：你发出的每个包（最近 30 个）下面会显示「已送达 X 人：张三、李四」或「等待同事收取」——同事的软件收到包后会在共享目录的 <code>acks/</code> 子文件夹里留一张签收条（<code>包名__对方的标识.json</code>），写不进去也不影响收发。</li>
  <li><b>团队动态</b>：最近 20 条收发记录（发出几条、收取新增 / 更新几条、几条不一致）。</li>
  <li><b>导出团队看板</b>：在数据目录的 <code>exports/</code> 生成一张只读网页 <code>团队看板-日期-时间.html</code>，内嵌缩略图，含团队成员与各自贡献的素材包数量、同事共享的素材墙、最近团队动态，并用默认浏览器打开；纯本地静态文件，不联网。</li>
</ul>

<h2 id="s11">11. 偏好设置（v0.8.2：参数 · 快捷键 · 团队三合一）</h2>
<p>原来的「参数设置」「快捷键速查」「团队协作」三个独立弹窗，现在合在一个<b>偏好设置</b>窗口：左侧是分类导航（参数设置 / 快捷键速查 / 团队协作），右侧只显示当前分类。顶栏设置按钮打开时默认停在「参数设置」；顶栏快捷键按钮或按 <kbd>?</kbd> 直达「快捷键速查」；底栏「团队」直达「团队协作」。鼠标点左侧分类，或让焦点停在分类上按 <kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd> 循环切换、<kbd>Home</kbd>/<kbd>End</kbd> 到首尾；右上角 ✕、底部「完成」或 <kbd>Esc</kbd> 都会关闭整个偏好设置窗口。</p>
<p><b>参数设置页</b>：三项行距——<b>素材包行间距、最终定稿行间距、草稿暂存行间距</b>——拖动滑块或输入数字立即生效；三项默认都是 <b>10px</b>（v0.7.2 起；以前是 100 / 100 / 10），「恢复默认」也回到 10px，这些只保存在这台电脑，不同步给同事。同一页下方是「<b>团队同步 · 共享文件夹</b>」（v0.6.3 起）：在输入框里填共享位置（局域网共享或本机/同步盘文件夹都行），点「<b>保存</b>」或按回车生效；点「<b>选择…</b>」会弹出系统文件夹选择框，选好自动保存；把输入框清空再保存＝取消共享位置。保存后下方小字会显示「已连接：路径」或「已保存：路径（当前打不开…）」，旁边状态字对应「未设置 / 已连接 / 连不上」。共享位置记在数据目录的 <code>sync-config.json</code> 里，换电脑不会带过去，需要各自填一次。页底常驻开发者信息：<b>开发者：jimmy-白石</b> · 当前版本号 · <b>GitHub：h270009877</b>；点 GitHub 会用默认浏览器打开开发者主页。<b>检查更新</b>（v0.8.3）只读查询 GitHub 正式版，发现新版后可点「打开发布页」手动下载；<b>下载并更新</b>（v0.8.4）出现后会再弹确认框：确认后下载官方更新包（约 209 MB）、校验 SHA-256 并自动重启替换程序文件，<code>PromptVault-data</code> 数据保留；下载中可点「取消」。</p>
<p><b>快捷键速查页</b>：四组快捷键分成左右两栏（常用 / 对当前选中素材包，切视图 / 弹窗与其它），键盘操作、范围与禁用条件全部保留，内容多时可在本页内滚动查看。</p>
<p><b>团队协作页</b>：保留完整团队面板——我的署名、共享位置只读状态、立即收取 / 立即发送我的改动 / 导出团队看板、自动同步开关、版本不一致提示、我的发送回执与团队动态（详见第 10 节）。内容多时本页独立滚动；调整共享文件夹仍到左侧「参数设置」页。</p>

<h2 id="s12">12. 快捷键总表</h2>
<p>下表由界面里的「快捷键速查」自动同步生成（<kbd>?</kbd> 随时打开偏好设置的快捷键页）。</p>
${hotkeyHtml}
<h3>大图预览里的按键（见第 7 节）</h3>
<table class="t">
  <thead><tr><th style="width:190px">按键</th><th>作用</th></tr></thead>
  <tbody>
    <tr><td>${kbds(['←', '→'])}</td><td>上一张 / 下一张最终图（裁切模式中不翻页）</td></tr>
    <tr><td>${kbds(['R'])}</td><td>顺时针旋转 90°</td></tr>
    <tr><td>${kbds(['C'])}</td><td>进入裁切模式</td></tr>
    <tr><td>${kbds(['+'])} / ${kbds(['-'])}</td><td>放大 / 缩小</td></tr>
    <tr><td>${kbds(['0'])} / ${kbds(['1'])}</td><td>适合窗口 / 1:1 原始像素</td></tr>
    <tr><td>${kbds(['Enter'])}</td><td>裁切模式下确认裁切</td></tr>
    <tr><td>${kbds(['Esc'])}</td><td>裁切中：先取消裁切；未裁切：关闭大图预览</td></tr>
  </tbody>
</table>

<h2 id="s13">13. 数据、备份与隐私</h2>
<ul>
  <li><b>数据在哪</b>：程序目录下的 <code>PromptVault-data</code> 文件夹（与 <code>PromptVault.exe</code> 同级）。全部数据、图片、日志、缓存都在这里，程序目录外不写文件。</li>
  <li><b>备份</b>：先退出软件，再把整个 <code>PromptVault-data</code> 文件夹复制到 U 盘或网盘即可；恢复时覆盖回来再启动。</li>
  <li><b>自动备份</b>：程序每天会做一次备份（保留最近 7 份），位于 <code>PromptVault-data\\backup</code>。</li>
  <li><b>换电脑 / 挪位置</b>：把整个程序文件夹（含 <code>PromptVault-data</code>）一起拷过去，双击 EXE 即可。</li>
  <li><b>隐私</b>：不联网、无账号、无遥测；除了你主动点「打开来源链接」会调用默认浏览器，以及开启了团队同步会读写共享盘之外，软件不向外发任何数据。</li>
  <li><b>另存与导出</b>：你在系统对话框里选的保存位置由你决定；不选时默认都落在 <code>PromptVault-data\\exports</code>。</li>
</ul>

<h2 id="s14">14. 常见问题</h2>
<h3>Q：首次启动 Windows 提示「已保护你的电脑」？</h3>
<p>程序未做代码签名。点「更多信息 → 仍要运行」即可；从 U 盘或共享盘直接拷过来的文件通常不会触发这个提示。</p>
<h3>Q：提示写入失败 / 软件启动后异常？</h3>
<p>确认整个文件夹放在可写位置（不要放进 <code>C:\\Program Files</code> 或只读盘），把文件夹复制到 D 盘或桌面再运行。</p>
<h3>Q：旋转、裁切以后，素材库里的图变了吗？</h3>
<p>没变。所有编辑只在预览的内存副本里，关闭预览就恢复；要保留就点「另存为」。</p>
<h3>Q：OCR 需要联网吗？为什么第一次慢？</h3>
<p>不需要，模型内置在程序里。第一次要加载模型（约 2–3 秒），之后约 1 秒内。</p>
<h3>Q：剪贴板里的文字被什么覆盖了？</h3>
<p>OCR 完成后会把识别文字写进剪贴板，这是设计行为；若剪贴板里有重要内容请先粘贴到别处。</p>
<h3>Q：误删了怎么办？</h3>
<p>到「回收站」找到它，点「恢复」；回收站里的轮次、变量、收藏都会一起回来。</p>
<h3>Q：悬浮球不见了？</h3>
<p>托盘图标右键 →「显示 / 隐藏悬浮球」；托盘菜单里还可以「打开提示词库」「打开数据目录」「关于 PromptVault（开发者：jimmy-白石）」（弹出关于框，可一键访问开发者主页）。</p>
<h3>Q：窗口关闭后后台还在吗？</h3>
<p>主窗口的关闭 / 退出会彻底退出整个程序（同步定时器、悬浮球、托盘一起结束）；按 <kbd>Esc</kbd> 或点「收起」才缩回悬浮球继续后台常驻。</p>

<h2 id="s15">15. 版本、许可与致谢</h2>
<ul>
  <li><b>当前版本</b>：v${esc(VERSION)}。主要更新记录见仓库根目录 <code>CHANGELOG.md</code>。</li>
  <li><b>开发者</b>：jimmy-白石 · 联系方式：<code>https://github.com/h270009877/</code>（GitHub）。设置弹窗底部与托盘「关于 PromptVault」里也能看到。</li>
  <li><b>本软件许可</b>：MIT（见 <code>LICENSE</code>），可自由使用、修改与分发。</li>
  <li><b>用到的开源代码</b>：OCR 使用 RapidOCR 的 Node.js 实现 <code>rapidocr-node</code> 与 PP-OCRv4 模型（Apache-2.0）；推理引擎 onnxruntime-node（MIT）；图像预处理 sharp / libvips（Apache-2.0 / LGPL-3.0-or-later）；桌面框架 Electron（MIT）。逐项版权与仓库见 <code>THIRD-PARTY-CODE.md</code>，完整依赖清单见 <code>THIRD-PARTY-NOTICES.md</code>。</li>
  <li><b>版权声明文件</b>：随程序放在 <code>resources/app.asar.unpacked/src/ocr-models/</code> 下，含各项目许可原文。</li>
</ul>
<div class="footer">
  本手册由 <code>tools/gen-manual.mjs</code> 自动生成（版本、快捷键表、工具栏按钮均取自程序源码），重新生成请运行 <code>npm run manual</code>。<br>
  PromptVault 提示词库 · v${esc(VERSION)} · 开发者：jimmy-白石（https://github.com/h270009877/） · 生成于 ${esc(DATE_CN)}
</div>`;

const toc = [
  ['s1', '1. 一分钟上手'], ['s2', '2. 界面总览'], ['s3', '3. 核心概念'], ['s4', '4. 快速捕获'],
  ['s5', '5. 查找、筛选与管理'], ['s6', '6. 右侧详情：复制/对比/编辑/导出'], ['s7', '7. 大图预览与悬浮工具栏'],
  ['s8', '8. 快捷收录（剪贴板盒子池）'], ['s9', '9. 提示词拆解'], ['s10', '10. 团队同步'],
  ['s11', '11. 偏好设置'], ['s12', '12. 快捷键总表'], ['s13', '13. 数据、备份与隐私'],
  ['s14', '14. 常见问题'], ['s15', '15. 版本、许可与致谢'],
].map(([id, t]) => `<a href="#${id}">${esc(t)}</a>`).join('\n  ');

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>PromptVault 提示词库 · 操作手册 v${esc(VERSION)}</title>
<style>${CSS}</style>
</head>
<body>
<div class="layout">
  <nav class="toc" aria-label="目录">
    <b>目录</b>
    ${toc}
  </nav>
  <main class="content">
    ${BODY}
  </main>
</div>
</body>
</html>
`;

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html, 'utf8');
const rel = path.relative(ROOT, OUT).replace(/\\/g, '/');
console.log(`生成完成：${rel}（${html.length} 字符 · 版本 v${VERSION} · 快捷键 ${hotkeyGroups.reduce((n, g) => n + g.rows.length, 0)} 条 · 工具栏 ${toolbarBtns.length} 个按钮）`);
