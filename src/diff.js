/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* ============================================================
   PromptVault · 提示词差异比对引擎（片段级 + 优化方向）
   中文无空格：先按停顿标点切成"片段"，片段内不再细碎切字；
   相邻的 删除/新增 自动配对成「调整」。
   ============================================================ */
'use strict';

const DIRS = [
  { label: '材质', words: ['拉丝', '磨砂', '金属', '不锈钢', '玻璃', '塑料', '陶瓷', '纹理', '质感', '细腻', '反光', '光泽', '哑光', '铬', '通透', '折射', '凝露', '杯壁', '机身', '材质', '合金', '胡桃木', '木质'] },
  { label: '光线', words: ['光', '灯', '影', '曝光', '提亮', '压暗', '晕', '棚拍', '晨', '夕', '高光', '轮廓', '柔光', '逆光'] },
  { label: '色彩', words: ['调', '色', '饱和', '奶油', '莫兰迪', '墨绿', '灰蓝', '陶土', '对比度', '配色', '明度', '暖黄', '冷白'] },
  { label: '构图', words: ['构图', '视角', '俯拍', '平拍', '仰拍', '特写', '中景', '近景', '机位', '角度', '留白', '居中', '占比', '对称', '45°', '全景', '局部'] },
  { label: '背景', words: ['背景', '台面', '桌面', '墙', '场景', '环境', '道具', '虚化', '书', '地面', '白底', '厨房', '吧台', '书房', '书架', '陈列'] },
  { label: '风格', words: ['风', '高级感', '杂志', '极简', '写实', '电影感', '插画', '复古', '工业', '清新', '商业摄影', '静物摄影', '生活场景', '氛围', '大片'] },
  { label: '主体', words: ['产品', '主体', '完整', '露出', '壶', '锅', '杯', '机', '灯', '吐司', '薯条', '果汁', '蒸汽', '电器'] },
];
const NEG_WORDS = ['水印', '文字', 'logo', '变形', '畸变', '过曝', '杂乱', '塑料感', '低清', '模糊', '多余', '手指', '脏', '死黑', '暗沉', '裁切', '气泡', '指纹', '缺失'];

function classify(text, field) {
  const s = String(text || '');
  if (field === 'neg') return '规避项';
  for (const r of DIRS) if (r.words.some((w) => s.includes(w))) return r.label;
  if (NEG_WORDS.some((w) => s.includes(w))) return '规避项';
  return '其他';
}

/** 按标点切片段；整段无标点的长句再按 的/和/与/并/以及 二次切分 */
function splitSegments(text) {
  const s = String(text == null ? '' : text).trim();
  if (!s) return [];
  let segs = s.split(/[，,、。；;！!？?\n]+/).map((x) => x.trim()).filter(Boolean);
  if (segs.length <= 1 && s.length > 30) {
    try {
      const parts = s.split(/(?<=的|和|与|并|以及)/).map((x) => x.trim()).filter(Boolean);
      if (parts.length > 1) segs = parts;
    } catch (_) {}
  }
  return segs;
}

/** 片段数组的 LCS diff，返回 eq / add / del / rep（相邻删+增配对为调整） */
function tokenOps(a, b) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const raw = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { raw.push({ t: 'eq', o: i, n: j }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { raw.push({ t: 'del', o: i, n: null }); i++; }
    else { raw.push({ t: 'add', o: null, n: j }); j++; }
  }
  while (i < n) { raw.push({ t: 'del', o: i, n: null }); i++; }
  while (j < m) { raw.push({ t: 'add', o: null, n: j }); j++; }

  const out = [];
  let k = 0;
  while (k < raw.length) {
    if (raw[k].t === 'eq') { out.push(raw[k]); k++; continue; }
    const dels = [], adds = [];
    while (k < raw.length && raw[k].t !== 'eq') {
      (raw[k].t === 'del' ? dels : adds).push(raw[k]);
      k++;
    }
    const pairs = Math.min(dels.length, adds.length);
    for (let p = 0; p < pairs; p++) out.push({ t: 'rep', o: dels[p].o, n: adds[p].n });
    for (let p = pairs; p < dels.length; p++) out.push(dels[p]);
    for (let p = pairs; p < adds.length; p++) out.push(adds[p]);
  }
  return out;
}

function fieldDiff(oldText, newText, field) {
  const oldSegs = splitSegments(oldText);
  const newSegs = splitSegments(newText);
  // 正常提示词只有几十个片段；万一贴进几万字段落，LCS 表格会占满内存并卡住界面。
  // 超过安全阈值时退化为“整段替换”，保证不崩、不卡（结果仍是可读的改动记录）。
  if (oldSegs.length * newSegs.length > 360000) {
    const oldAll = oldSegs.join('，');
    const newAll = newSegs.join('，');
    const same = oldAll === newAll;
    const items = same ? [] : [{ field, kind: 'rep', oldText: oldAll, newText: newAll, dir: classify(newAll, field) }];
    return { ops: same ? [] : [{ t: 'rep', o: null, n: null }], oldSegs: [oldAll], newSegs: [newAll], items };
  }
  const ops = tokenOps(oldSegs, newSegs);
  const items = [];
  ops.forEach((op) => {
    if (op.t === 'add') {
      items.push({ field, kind: 'add', oldText: '', newText: newSegs[op.n], dir: classify(newSegs[op.n], field) });
    } else if (op.t === 'del') {
      items.push({ field, kind: 'del', oldText: oldSegs[op.o], newText: '', dir: classify(oldSegs[op.o], field) });
    } else if (op.t === 'rep') {
      const d = classify(newSegs[op.n], field);
      items.push({
        field, kind: 'rep', oldText: oldSegs[op.o], newText: newSegs[op.n],
        dir: d === '其他' ? classify(oldSegs[op.o], field) : d,
      });
    }
  });
  return { ops, oldSegs, newSegs, items };
}

function splitParams(text) {
  return String(text || '').split(/\s*(?:·|--)\s*/).map((s) => s.trim()).filter(Boolean);
}
function paramKey(tok) {
  return String(tok || '').split(/\s+/)[0].toLowerCase();
}
function paramDiff(oldText, newText) {
  const a = splitParams(oldText), b = splitParams(newText);
  const mapA = new Map(a.map((t) => [paramKey(t), t]));
  const mapB = new Map(b.map((t) => [paramKey(t), t]));
  const items = [];
  b.forEach((t) => {
    const k = paramKey(t);
    if (!mapA.has(k)) items.push({ field: 'params', kind: 'add', oldText: '', newText: t, dir: '参数' });
    else if (mapA.get(k) !== t) items.push({ field: 'params', kind: 'rep', oldText: mapA.get(k), newText: t, dir: '参数' });
  });
  a.forEach((t) => {
    const k = paramKey(t);
    if (!mapB.has(k)) items.push({ field: 'params', kind: 'del', oldText: t, newText: '', dir: '参数' });
  });
  return { items, oldSegs: a, newSegs: b };
}

/** 对比两轮：返回可直接落库并渲染的 diff_record */
function computeDiff(oldRound, newRound) {
  const a = oldRound || {};
  const b = newRound || {};
  const pos = fieldDiff(a.pos, b.pos, 'pos');
  const neg = fieldDiff(a.neg, b.neg, 'neg');
  const params = paramDiff(a.paramsText, b.paramsText);
  const items = [...pos.items, ...neg.items, ...params.items];

  const byDir = {};
  let add = 0, del = 0, rep = 0;
  items.forEach((it) => {
    if (it.kind === 'add') add++; else if (it.kind === 'del') del++; else rep++;
    byDir[it.dir] = (byDir[it.dir] || 0) + 1;
  });
  const dirText = Object.keys(byDir).map((k) => `${k} ${byDir[k]}`).join(' · ');
  const parts = [];
  if (add) parts.push(`＋${add}`);
  if (del) parts.push(`－${del}`);
  if (rep) parts.push(`～${rep}`);
  const summary = items.length
    ? `改动 ${items.length} 处（${parts.join(' ')}）· ${dirText}`
    : '与上一轮内容完全相同';

  return {
    fields: {
      pos: { ops: pos.ops, oldSegs: pos.oldSegs, newSegs: pos.newSegs },
      neg: { ops: neg.ops, oldSegs: neg.oldSegs, newSegs: neg.newSegs },
    },
    items, add, del, rep, byDir, summary,
  };
}

module.exports = { splitSegments, tokenOps, computeDiff, classify, splitParams, paramDiff, fieldDiff };
