// @ts-check
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault 本地存储 · sharing.js
 * 导出：只读 HTML 分享页、成品包导出、ComfyUI 导出、调用包/队列构建。
 * v0.7.2 起由 src/store.js 按职责拆出的原生 ES Module（无需打包器）；由 CJS 门面通过 require(esm) 加载。
 * 跨模块只读引用走 ESM live binding；可变运行态集中在 state.js，通过其 __set_* 函数受控回写。
 */
import { paths } from './state.js';
import { fs, hasOwn, nativeImage, now, path, safeName, tpl } from './base.js';
import { getAssetRaw, getLine, getRound, lineRounds } from './library.js';
import { roundOutputs, roundRefs, toSeed } from './catalog.js';
import { buildShareSnapshot } from './rounds.js';

/* ---------------- 导出只读 HTML（单文件、图片内嵌，可直接发给别人用浏览器打开） ---------------- */
export const SHARE_HTML_MAX_W = 1600;
export const escHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function fmtDateTime(ts) {
  const d = new Date(Number(ts) || 0);
  if (isNaN(d.getTime())) return '未知时间';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
/**
 * 变量替换成带 <span class="vhl"> 的 HTML。
 * v0.2.24 修复：原来先 escHtml 整段文本、再在转义后的串上匹配 {{变量}}，
 * 变量名里带 & < > " ' 时会被转成 &amp; 之类，和 vars 的键对不上 → 该变量在导出 HTML 里永远填不上。
 * 现在按原文切段：普通文字逐段转义，变量名按原文匹配，值再单独转义。
 */
export function fillVarsHtml(text, vars) {
  const src = String(text == null ? '' : text);
  const re = /\{\{\s*([^}]+?)\s*\}\}/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = re.exec(src))) {
    out += escHtml(src.slice(last, m.index));
    const name = m[1];
    const raw = hasOwn(vars, name) ? vars[name] : '';
    const v = String(raw == null ? '' : raw).trim();
    out += v ? `<span class="vhl">${escHtml(v)}</span>` : `<span class="vhl empty">{{${escHtml(name)}}}</span>`;
    last = m.index + m[0].length;
  }
  out += escHtml(src.slice(last));
  return out;
}
/** 把库里一张图压到不超过 maxW 宽再转 JPEG data URL，避免 HTML 体积过大；失败返回空串 */
export function embedAssetDataUrl(assetId, maxW) {
  if (!assetId) return '';
  const a = getAssetRaw(assetId);
  if (!a) return '';
  const file = (typeof a.file === 'string' && a.file && fs.existsSync(a.file)) ? a.file
    : (typeof a.thumb === 'string' && a.thumb && fs.existsSync(a.thumb) ? a.thumb : '');
  if (!file) return '';
  try {
    let img = nativeImage.createFromPath(file);
    if (img.isEmpty()) return '';
    const size = img.getSize();
    if (size.width > maxW) img = img.resize({ width: maxW, quality: 'good' });
    const buf = img.toJPEG(82);
    if (!buf || !buf.length) return '';
    return 'data:image/jpeg;base64,' + buf.toString('base64');
  } catch (_) { return ''; }
}
export function renderShareHtml(s, r) {
  const images = s.images || {};
  const outs = Array.isArray(images.outputs) ? images.outputs : (images.output ? [images.output] : []);
  const refs = Array.isArray(images.refs) ? images.refs : (images.ref ? [images.ref] : []);
  const extraText = String((r && r.extraText) || '').trim();
  const extraFiles = (r && Array.isArray(r.extraFiles)) ? r.extraFiles : [];
  const thumbs = [];
  outs.slice(1).forEach((u, i) => thumbs.push(`<div class="thumb"><img src="${escHtml(u)}" alt=""><em>成品图 ${i + 2}</em></div>`));
  if (images.product) thumbs.push(`<div class="thumb"><img src="${escHtml(images.product)}" alt=""><em>编辑图</em></div>`);
  refs.forEach((u, i) => thumbs.push(`<div class="thumb"><img src="${escHtml(u)}" alt=""><em>参考图${refs.length > 1 ? ' ' + (i + 1) : ''}</em></div>`));
  const meta = [
    s.folder, s.toolName, s.ar, (s.seed === 0 || s.seed) ? `seed ${s.seed}` : '',
    s.verdict === 'up' ? '↑ 有效' : s.verdict === 'down' ? '↓ 无效' : '',
    ...(Array.isArray(s.tags) ? s.tags : []).map((t) => `# ${t}`),
  ].filter(Boolean).map((t) => `<span>${escHtml(t)}</span>`).join('');
  let diffHtml = '';
  if (s.diff && Array.isArray(s.diff.items) && s.diff.items.length) {
    const rows = s.diff.items.map((it) => {
      const k = it.kind === 'add' || it.kind === 'del' ? it.kind : 'rep';
      const sym = k === 'add' ? '＋' : k === 'del' ? '－' : '～';
      let txt;
      if (k === 'add') txt = `<span class="dt-add">${escHtml(it.newText)}</span>`;
      else if (k === 'del') txt = `<span class="dt-del">${escHtml(it.oldText)}</span>`;
      else txt = `<span class="dt-del">${escHtml(it.oldText)}</span> → <span class="dt-add">${escHtml(it.newText)}</span>`;
      return `<div class="ditem ${k}"><span class="dk">${sym}</span><div class="dtext">${txt}</div><span class="dtag">${escHtml(it.dir || '')}</span></div>`;
    }).join('');
    diffHtml = `<div class="blk"><h3>改动清单 <small>导出时已冻结</small></h3><div class="diff-sum">${escHtml(s.diff.summary || '')}</div>${rows}</div>`;
  }
  const extraHtml = (extraText || extraFiles.length)
    ? `<div class="blk"><h3>补充</h3>${extraText ? `<div class="txt">${escHtml(extraText)}</div>` : ''}${extraFiles.length ? `<div class="params">补充文件（未随 HTML 打包，仅列清单）：${extraFiles.map((f) => escHtml((f && f.name) || '未命名')).join('、')}</div>` : ''}</div>`
    : '';
  const seedTxt = (s.seed === 0 || s.seed) ? String(s.seed) : '（未填）';
  const paramsTxt = String(s.paramsText == null ? '' : s.paramsText).trim();
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escHtml(s.title)} · R${escHtml(s.n)} · PromptVault 只读分享</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: #F3EEE6; color: #2B2620; font-family: "Microsoft YaHei", "PingFang SC", "Segoe UI", sans-serif; font-size: 13px; -webkit-font-smoothing: antialiased; }
  .wrap { max-width: 680px; margin: 0 auto; padding: 22px 18px 40px; }
  .top { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; font-size: 11px; color: #8B8175; }
  .lock { width: 22px; height: 22px; border-radius: 7px; background: #FBE6DC; color: #B8421C; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; flex: none; }
  .card { background: #FFFDFA; border: 1px solid #E7DFD3; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 30px rgba(70, 45, 20, .08); }
  .hero { position: relative; background: #E9E2D6; aspect-ratio: 4 / 3; }
  .hero img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .hero .ph { height: 100%; display: flex; align-items: center; justify-content: center; color: #A79C8E; font-size: 13px; }
  .badge { position: absolute; left: 12px; bottom: 12px; background: rgba(24, 20, 16, .72); color: #FFF6EC; font-size: 11px; padding: 3px 10px; border-radius: 999px; }
  .body { padding: 16px 18px 18px; display: flex; flex-direction: column; gap: 12px; }
  h1 { margin: 0; font-size: 19px; font-weight: 600; letter-spacing: .2px; }
  .meta { display: flex; flex-wrap: wrap; gap: 6px; font-size: 11px; color: #6B6055; }
  .meta span { background: #F1EBE1; border-radius: 999px; padding: 2px 9px; }
  .note { font-size: 12px; color: #5A5045; line-height: 1.6; }
  .blk { border: 1px solid #E7DFD3; border-radius: 12px; padding: 10px 12px; background: #FFFDFA; }
  .blk h3 { margin: 0 0 6px; font-size: 12px; font-weight: 600; display: flex; align-items: baseline; gap: 6px; }
  .blk h3 small { font-weight: 400; font-size: 10.5px; color: #A79C8E; }
  .txt { font-size: 13px; line-height: 1.9; color: #332C25; word-break: break-word; }
  .txt.neg { color: #8A4B42; }
  .params { font-size: 11.5px; color: #5A5045; line-height: 1.7; word-break: break-word; font-family: ui-monospace, Consolas, monospace; }
  .vhl { background: #FBE6DC; color: #9A3A1B; border-radius: 3px; padding: 0 2px; }
  .vhl.empty { background: #EFE8DD; color: #6B6055; }
  .diff-sum { font-size: 12px; color: #4A4038; background: #F3EEE6; border-radius: 8px; padding: 6px 8px; margin-bottom: 6px; line-height: 1.5; }
  .ditem { display: flex; gap: 6px; font-size: 11.5px; line-height: 1.6; padding: 5px 6px; border-radius: 7px; background: #FBF8F3; margin-top: 4px; }
  .ditem.add { background: #F1F8F3; } .ditem.del { background: #FDF1EF; } .ditem.rep { background: #FDF7EC; }
  .dk { width: 13px; flex: none; text-align: center; font-weight: 700; }
  .ditem.add .dk { color: #2F8F5B; } .ditem.del .dk { color: #C6382B; } .ditem.rep .dk { color: #B27515; }
  .dtext { flex: 1; min-width: 0; word-break: break-word; }
  .dt-del { color: #B0392E; text-decoration: line-through; } .dt-add { color: #24754A; font-weight: 600; }
  .dtag { margin-left: auto; flex: none; font-size: 10px; padding: 1px 7px; border-radius: 999px; background: #EFE8DD; color: #6B6055; align-self: flex-start; }
  .thumbs { display: flex; gap: 8px; flex-wrap: wrap; }
  .thumb { width: 84px; }
  .thumb img { width: 84px; height: 104px; object-fit: cover; border-radius: 8px; border: 1px solid #E7DFD3; display: block; }
  .thumb em { display: block; font-style: normal; font-size: 10px; color: #A79C8E; text-align: center; margin-top: 3px; }
  .foot { margin-top: 4px; font-size: 10.5px; color: #A79C8E; line-height: 1.6; }
  @media print { body { background: #fff; } .card { box-shadow: none; } .wrap { max-width: none; padding: 0; } }
</style>
</head>
<body>
<div class="wrap">
  <div class="top"><span class="lock">◉</span>PromptVault 只读分享 · 内容已冻结，不随源数据变化 · 不可编辑</div>
  <div class="card">
    <div class="hero">
      ${images.output ? `<img src="${escHtml(images.output)}" alt="">` : '<div class="ph">导出时未附成品图</div>'}
      <span class="badge">R${escHtml(s.n)} · ${s.status === 'final' ? '★ 最终定稿' : '备选'} · ${escHtml(s.toolName)}</span>
    </div>
    <div class="body">
      <h1>${escHtml(s.title)}</h1>
      <div class="meta">${meta}</div>
      ${s.note ? `<div class="note">${escHtml(s.note)}</div>` : ''}
      ${thumbs.length ? `<div class="thumbs">${thumbs.join('')}</div>` : ''}
      <div class="blk"><h3>正向提示词 <small>变量已按导出时填好的值替换</small></h3><div class="txt">${fillVarsHtml(s.pos, s.vars || {}) || '（没有正向提示词）'}</div></div>
      <div class="blk"><h3>负向提示词</h3><div class="txt neg">${fillVarsHtml(s.neg, s.vars || {}) || '（没有负向提示词）'}</div></div>
      <div class="blk"><h3>参数</h3><div class="params">${paramsTxt ? escHtml(paramsTxt) : '（这一轮没填参数）'}</div><div class="params">seed ${escHtml(seedTxt)}</div></div>
      ${extraHtml}
      ${diffHtml}
      <div class="foot">快照生成于 ${fmtDateTime(s.createdAt)} · 由 PromptVault 导出 · 单文件（图片已内嵌），不依赖原电脑</div>
    </div>
  </div>
</div>
</body>
</html>`;
}
export function shareHtmlName(roundId) {
  const r = getRound(roundId);
  const line = r && getLine(r.line_id);
  if (!r || !line) return 'PV_只读分享.html';
  return `PV_只读分享_${safeName(line.title)}_R${r.n}.html`;
}
export function exportShareHtml(roundId, destPath) {
  const r = getRound(roundId);
  const line = r && getLine(r.line_id);
  if (!r || !line) return { ok: false, error: 'notfound' };
  if (typeof destPath !== 'string' || !destPath) return { ok: false, error: 'badpath' };
  const outputs = roundOutputs(r).map((id) => embedAssetDataUrl(id, SHARE_HTML_MAX_W)).filter(Boolean);
  const product = embedAssetDataUrl(r.slots && r.slots.product, SHARE_HTML_MAX_W);
  const refs = roundRefs(r).map((id) => embedAssetDataUrl(id, SHARE_HTML_MAX_W)).filter(Boolean);
  const snap = buildShareSnapshot(r, line, { output: outputs[0] || '', outputs, product, ref: refs[0] || '', refs });
  const html = renderShareHtml(snap, r);
  try {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, html, 'utf8');
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'write' };
  }
  return { ok: true, path: destPath, bytes: Buffer.byteLength(html, 'utf8'), images: outputs.length + (product ? 1 : 0) + refs.length };
}

/* ---------------- 导出 ---------------- */
export function copyAssetFile(assetId, dir, base) {
  const a = getAssetRaw(assetId);
  if (!a || typeof a.file !== 'string' || !a.file || !fs.existsSync(a.file)) return false;
  const ext = path.extname(a.file) || '.png';
  fs.copyFileSync(a.file, path.join(dir, base + ext));
  return true;
}

export function toolNameOf(model) {
  return (tpl.TOOLS[model] && tpl.TOOLS[model].name) || model || '未知工具';
}

export function exportPackTo(lineId, destRoot) {
  try {
    const line = getLine(lineId);
    if (!line) return { ok: false };
    const rounds = lineRounds(lineId);
    const dir = path.join(destRoot, `PV_${safeName(line.title)}`);
    fs.mkdirSync(dir, { recursive: true });
    let files = 0;
    rounds.forEach((r) => {
      const rd = path.join(dir, `R${r.n}`);
      fs.mkdirSync(rd, { recursive: true });
      const posText = String(r.pos == null ? '' : r.pos);
      const negText = String(r.neg == null ? '' : r.neg);
      const paramsText = String(r.paramsText == null ? '' : r.paramsText);
      fs.writeFileSync(path.join(rd, 'prompt.txt'), tpl.fillVars(posText, line.vars), 'utf8');
      fs.writeFileSync(path.join(rd, 'negative.txt'), tpl.fillVars(negText, line.vars), 'utf8');
      fs.writeFileSync(path.join(rd, 'params.txt'), paramsText, 'utf8');
      fs.writeFileSync(path.join(rd, '调用包.txt'), `${toolNameOf(r.model)} 格式\n\n` + tpl.buildPackage(r.model, r, line), 'utf8');
      fs.writeFileSync(path.join(rd, 'meta.json'), JSON.stringify({
        n: r.n, model: r.model, tool: toolNameOf(r.model), seed: r.seed, ar: r.ar, note: String(r.note == null ? '' : r.note),
        status: r.status, verdict: r.verdict, createdAt: r.created_at,
        diff: r.diff ? { summary: r.diff.summary, items: r.diff.items } : null,
      }, null, 2), 'utf8');
      files += 4;
      roundOutputs(r).forEach((id, i) => {
        if (copyAssetFile(id, rd, i === 0 ? 'output' : 'output-' + (i + 1))) files++;
      });
      if (copyAssetFile(r.slots && r.slots.product, rd, 'product')) files++;
      roundRefs(r).forEach((id, i) => {
        if (copyAssetFile(id, rd, i === 0 ? 'ref' : 'ref-' + (i + 1))) files++;
      });
    });
    fs.writeFileSync(path.join(dir, 'line.json'), JSON.stringify({ exportedAt: now(), line, rounds }, null, 2), 'utf8');
    files++;
    return { ok: true, dir, files, rounds: rounds.length };
  } catch (e) {
    // v0.3.7：磁盘写满 / 目标不可写 / 路径过长时不再把异常抛到界面卡住，统一回 ok:false 由界面提示
    console.error('[pv] export pack failed', e && e.message);
    return { ok: false, error: (e && e.message) || true };
  }
}

export function comfyExport(roundId) {
  try {
    const r = getRound(roundId);
    const line = r && getLine(r.line_id);
    if (!r || !line) return null;
    const wf = tpl.buildComfyWorkflow(r, line);
    const json = JSON.stringify(wf, null, 2);
    const file = path.join(paths.exports, `comfy_${safeName(line.title)}_R${r.n}.json`);
    fs.writeFileSync(file, json, 'utf8');
    return { path: file, json };
  } catch (e) {
    console.error('[pv] comfy export failed', e && e.message);
    return null;
  }
}

/* ---------------- 构建调用包 ---------------- */
/** 编辑弹窗里还没保存的内容也能直接复制整包 / 依次粘贴：用 override 覆盖已存轮次的文本字段 */
export function roundWithOverride(roundId, override) {
  const r = getRound(roundId);
  if (!r) return null;
  if (!override || typeof override !== 'object') return r;
  // 弹窗里还没保存的 seed：显式空字符串代表“已清空”，其它情况才沿用已存 seed
  const seed = override.seed === undefined ? r.seed
    : (override.seed === null || override.seed === '' ? null : toSeed(override.seed, r.seed));
  return Object.assign({}, r, {
    pos: override.pos != null ? String(override.pos) : r.pos,
    neg: override.neg != null ? String(override.neg) : r.neg,
    paramsText: override.paramsText != null ? String(override.paramsText) : r.paramsText,
    seed,
  });
}
export function buildPackage(roundId, tool, override) {
  const r = roundWithOverride(roundId, override);
  const line = r && getLine(r.line_id);
  if (!r || !line) return '';
  return tpl.buildPackage(tool, r, line);
}
export function buildQueue(roundId, tool, override) {
  const r = roundWithOverride(roundId, override);
  const line = r && getLine(r.line_id);
  if (!r || !line) return [];
  return tpl.buildQueue(tool, r, line);
}
