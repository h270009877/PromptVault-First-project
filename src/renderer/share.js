/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* PromptVault · 只读快照页（纯读取 db.shares 的冻结快照，不碰当前数据） */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const hasOwn = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
  // v0.2.24 修复：按原文切分变量再逐段转义（原来先 esc 整段再匹配，变量名含 & < > " ' 时对不上键、填不进值）
  function fill(text, vars) {
    const src = String(text == null ? '' : text);
    const re = /\{\{\s*([^}]+?)\s*\}\}/g;
    let out = '', last = 0, m;
    while ((m = re.exec(src))) {
      out += esc(src.slice(last, m.index));
      const name = m[1];
      const raw = hasOwn(vars, name) ? vars[name] : '';
      const v = String(raw == null ? '' : raw).trim();
      out += v ? `<span class="vhl">${esc(v)}</span>` : `<span class="vhl">${esc(name)}</span>`;
      last = m.index + m[0].length;
    }
    out += esc(src.slice(last));
    return out;
  }
  function fmt(ts) {
    const d = new Date(ts);
    if (isNaN(d.getTime())) return '未知时间';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  let toastTimer = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2000);
  }

  function diffBlock(d) {
    if (!d || !d.items || !d.items.length) return '';
    const rows = d.items.map((it) => {
      const sym = it.kind === 'add' ? '＋' : it.kind === 'del' ? '－' : '～';
      let txt;
      if (it.kind === 'add') txt = `<span class="dt-add">${esc(it.newText)}</span>`;
      else if (it.kind === 'del') txt = `<span class="dt-del">${esc(it.oldText)}</span>`;
      else txt = `<span class="dt-del">${esc(it.oldText)}</span> → <span class="dt-add">${esc(it.newText)}</span>`;
      return `<div class="ditem ${it.kind}"><span class="dk">${sym}</span><div style="flex:1;min-width:0;word-break:break-word">${txt}</div><span class="dtag">${esc(it.dir)}</span></div>`;
    }).join('');
    return `<div class="blk"><h3>改动清单 <small>发布时已冻结</small></h3><div class="diff-sum">${esc(d.summary)}</div>${rows}</div>`;
  }

  async function boot() {
    const token = new URLSearchParams(location.search).get('token') || '';
    let s = null;
    try { s = await window.pv.shareGet(token); } catch (_) {}
    if (!s) {
      $('#wrap').innerHTML = '<div class="missing">没有找到这份快照。<br>可能链接不完整，或数据目录被清空。</div>';
      return;
    }
    const images = s.images || {};
    const imgs = [];
    const outs = Array.isArray(images.outputs) ? images.outputs : (images.output ? [images.output] : []);
    outs.slice(1).forEach((u, i) => imgs.push(`<div class="thumb"><img src="${esc(u)}" alt=""><em>成品图 ${i + 2}</em></div>`));
    if (images.product) imgs.push(`<div class="thumb"><img src="${esc(images.product)}" alt=""><em>编辑图</em></div>`);
    const refImgs = Array.isArray(images.refs) ? images.refs : (images.ref ? [images.ref] : []);
    refImgs.forEach((u, i) => imgs.push(`<div class="thumb"><img src="${esc(u)}" alt=""><em>参考图${refImgs.length > 1 ? ' ' + (i + 1) : ''}</em></div>`));

    $('#wrap').innerHTML = `
      <div class="top"><span class="lock">◉</span>PromptVault 只读快照 · 发布后不随源数据变化 · 不可编辑</div>
      <div class="card">
        <div class="hero">
          ${images.output ? `<img src="${esc(images.output)}" alt="">` : '<div class="ph">发布时未附成品图</div>'}
          <span class="badge">R${esc(s.n)} · ${s.status === 'final' ? '★ 定稿' : '备选'} · ${esc(s.toolName)}</span>
        </div>
        <div class="body">
          <h1>${esc(s.title)}</h1>
          <div class="meta">
            <span>${esc(s.folder)}</span><span>${esc(s.toolName)}</span><span>${esc(s.ar)}</span><span>seed ${esc(s.seed)}</span>
            ${(s.tags || []).map((t) => `<span># ${esc(t)}</span>`).join('')}
          </div>
          <div class="note">${esc(s.note)}</div>
          ${imgs.length ? `<div class="thumbs">${imgs.join('')}</div>` : ''}
          <div class="blk">
            <h3>正向提示词 <small>变量已按发布时的值填好</small></h3>
            <div class="txt" id="posText">${fill(s.pos, s.vars)}</div>
          </div>
          <div class="blk">
            <h3>负向提示词</h3>
            <div class="txt neg" id="negText">${fill(s.neg, s.vars)}</div>
          </div>
          <div class="blk">
            <h3>参数</h3>
            <div class="params">${esc(s.paramsText)}</div>
          </div>
          ${diffBlock(s.diff)}
          <div class="foot">
            <button class="btn primary" id="cpPos">复制正向词</button>
            <button class="btn" id="cpAll">复制整包</button>
            <small>快照生成于 ${fmt(s.createdAt)} · no.${esc(token)}</small>
          </div>
        </div>
      </div>`;

    const copyText = async (text, okMsg) => {
      try {
        const ok = await window.pv.copy(text);
        toast(ok === false ? '复制失败：剪贴板不可用，请手动选中文字复制' : okMsg);
      } catch (_) {
        toast('复制失败：剪贴板不可用，请手动选中文字复制');
      }
    };
    $('#cpPos').addEventListener('click', () => { copyText($('#posText').innerText, '已复制正向词'); });
    $('#cpAll').addEventListener('click', () => {
      const txt = `正向：${$('#posText').innerText}\n\n负向：${$('#negText').innerText}\n\n参数：${s.paramsText}`;
      copyText(txt, '已复制整包');
    });
  }
  boot().catch(() => {
    const w = $('#wrap');
    if (w) w.innerHTML = '快照页加载失败，请关闭窗口后重新打开。';
  });
})();
