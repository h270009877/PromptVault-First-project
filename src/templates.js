/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* ============================================================
   PromptVault · 多出图工具模板（豆包 / GPT/CODEX / 即梦 / LIBLIB / ComfyUI / SD / MJ）
   统一出口：一条素材包 → 目标工具能直接粘贴的格式
   ============================================================ */
'use strict';

const TOOLS = {
  doubao: { name: '豆包', chip: '豆包', hint: '合并成一段对话式描述，正负向与参数都在里面' },
  gpt: { name: 'GPT/CODEX', chip: 'GPT', hint: '自然语言指令 + 参数说明，适合对话式出图' },
  jimeng: { name: '即梦', chip: '即梦', hint: '正向 / 负向 / 参数分开，可逐格粘贴' },
  liblib: { name: 'LIBLIB', chip: 'LIBLIB', hint: 'SD 格式：Prompt / Negative prompt / 参数行' },
  comfyui: { name: 'ComfyUI', chip: 'ComfyUI', hint: '导出工作流 JSON（自动复制到剪贴板，可直接粘贴进画布）' },
  sd: { name: 'SD', chip: 'SD', hint: 'SD WebUI 格式：Prompt / Negative prompt / 参数行' },
  mj: { name: 'MJ', chip: 'MJ', hint: '提示词 + 参数串，负向并入 --no' },
};
const ORDER = ['doubao', 'gpt', 'jimeng', 'liblib', 'comfyui', 'sd', 'mj'];

const hasOwn = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);

/** 变量替换：只认对象自身的键，避免 {{constructor}} / {{toString}} 被原型链上的函数顶替 */
function fillVars(text, vars) {
  return String(text == null ? '' : text).replace(/\{\{\s*([^}]+?)\s*\}\}/g, (m, name) => {
    if (!hasOwn(vars, name)) return m;
    const v = String(vars[name] == null ? '' : vars[name]).trim();
    return v || m;
  });
}

function arSize(ar) {
  const map = { '3:4': [768, 1024], '4:3': [1024, 768], '1:1': [1024, 1024], '9:16': [720, 1280], '16:9': [1280, 720], '2:3': [768, 1152], '3:2': [1152, 768] };
  return map[ar] || [768, 1024];
}

function parseParams(paramsText, round) {
  const s = String(paramsText || '');
  // seed 允许为 0（0 是合法 seed），只有 null/undefined 才算没填
  const p = { ar: '3:4', steps: 28, cfg: 7, sampler: 'euler', seed: (round && round.seed != null ? round.seed : null), stylize: null, w: null, h: null };
  let m;
  if ((m = s.match(/--ar\s+([\d:]+)/))) p.ar = m[1];
  if ((m = s.match(/比例\s*[:：]?\s*([\d:]+)/))) p.ar = m[1];
  if ((m = s.match(/stylize\s+(\d+)/i))) p.stylize = Number(m[1]);
  if ((m = s.match(/steps\s*[:：]?\s*(\d+)/i))) p.steps = Number(m[1]);
  if ((m = s.match(/CFG\s*(?:scale)?\s*[:：]?\s*([\d.]+)/i))) p.cfg = Number(m[1]);
  if ((m = s.match(/guidance\s*[:：]?\s*([\d.]+)/i))) p.cfg = Number(m[1]);
  // sampler 名字里可以有空格（DPM++ 2M Karras），遇到 · / 换行 / 下一个参数键 / 结尾才停
  if ((m = s.match(/sampler\s+([^·\n]+?)(?=\s*(?:·|$|\b(?:seed|steps|cfg|guidance|stylize|size)\b|--))/i))) p.sampler = m[1].trim();
  if ((m = s.match(/seed\s*[:：]?\s*(\d+)/i))) p.seed = Number(m[1]);
  if ((m = s.match(/(\d{3,4})\s*[×x]\s*(\d{3,4})/))) { p.w = Number(m[1]); p.h = Number(m[2]); }
  if (!p.w || !p.h) { const sz = arSize(p.ar); p.w = sz[0]; p.h = sz[1]; }
  return p;
}

function paramLine(p) {
  const bits = [`比例 ${p.ar}`];
  if (p.stylize) bits.push(`stylize ${p.stylize}`);
  if (p.steps) bits.push(`steps ${p.steps}`);
  if (p.cfg) bits.push(`CFG ${p.cfg}`);
  if (p.seed != null && p.seed !== '') bits.push(`seed ${p.seed}`);
  return bits.join(' · ');
}

function sdFormat(pos, neg, p, round) {
  const seed = p.seed != null ? p.seed : (round && round.seed != null ? round.seed : '-');
  return [
    `Prompt: ${pos}`,
    `Negative prompt: ${neg || '无'}`,
    `Steps: ${p.steps}, CFG scale: ${p.cfg}, Sampler: ${p.sampler}, Size: ${p.w}x${p.h}, Seed: ${seed}`,
  ].join('\n');
}

function mjFormat(pos, neg, round) {
  let params = String((round && round.paramsText) || '').trim();
  if (!/--no\s/.test(params) && neg) {
    const no = neg.split(/[，,]/).map((s) => s.trim()).filter(Boolean).join(', ');
    if (no && !/^无$/.test(no)) params += ` --no ${no}`;
  }
  return `${pos}${params ? ' ' + params : ''}`;
}

function buildPackage(tool, round, line) {
  const pos = fillVars(round.pos, line && line.vars);
  const neg = fillVars(round.neg, line && line.vars);
  const p = parseParams(round.paramsText, round);
  const pl = paramLine(p);
  switch (tool) {
    case 'doubao':
      return `请帮我生成一张电商产品图。\n\n画面描述：\n${pos}\n\n不要出现：\n${neg || '无'}\n\n要求：${pl}`;
    case 'gpt':
      return `请生成一张电商产品图，不要添加任何文字与 Logo。\n\n画面：${pos}\n\n避免：${neg || '无'}\n\n参数：${pl}`;
    case 'jimeng':
      return `正向提示词：\n${pos}\n\n负向提示词：\n${neg || '无'}\n\n参数：${pl}`;
    case 'liblib':
      return `${sdFormat(pos, neg, p, round)}\n\n（LIBLIB 在线生图：模型自选，参数按上面一行填）`;
    case 'sd':
      return sdFormat(pos, neg, p, round);
    case 'mj':
      return mjFormat(pos, neg, round);
    case 'comfyui':
      return `正向词：\n${pos}\n\n负向词：\n${neg || '无'}\n\n参数：${pl}\n\n（ComfyUI 请用「导出工作流」，自动写入 JSON 并复制到剪贴板）`;
    default:
      return `${pos}\n\n${neg}\n\n${pl}`;
  }
}

/** 依次粘贴用的文本片段队列（图片类素材走"拖出"，不进文本队列） */
function buildQueue(tool, round, line) {
  const pos = fillVars(round.pos, line && line.vars);
  const neg = fillVars(round.neg, line && line.vars);
  const p = parseParams(round.paramsText, round);
  const pl = paramLine(p);
  switch (tool) {
    case 'doubao':
    case 'gpt':
    case 'mj':
      return [{ label: '整包（提示词 + 参数）', text: buildPackage(tool, round, line) }];
    case 'jimeng':
      return [
        { label: '正向提示词', text: pos },
        { label: '负向提示词', text: neg || '无' },
        { label: '参数', text: pl },
      ];
    case 'liblib':
    case 'sd':
      return [
        { label: 'Prompt（正向）', text: pos },
        { label: 'Negative prompt（负向）', text: neg || '无' },
        { label: '参数行', text: `Steps: ${p.steps}, CFG scale: ${p.cfg}, Sampler: ${p.sampler}, Size: ${p.w}x${p.h}, Seed: ${p.seed != null ? p.seed : (round.seed != null ? round.seed : '-')}` },
      ];
    case 'comfyui':
      return [
        { label: '正向词（贴 CLIPTextEncode）', text: pos },
        { label: '负向词（贴 CLIPTextEncode）', text: neg || '无' },
        { label: '参数', text: pl },
      ];
    default:
      return [{ label: '整包', text: buildPackage(tool, round, line) }];
  }
}

/** ComfyUI UI 格式工作流（文本到图最小可跑模板；模型节点需换成自己常用的） */
function buildComfyWorkflow(round, line) {
  const p = parseParams(round.paramsText, round);
  const pos = fillVars(round.pos, line && line.vars);
  const neg = fillVars(round.neg, line && line.vars) || 'text, watermark';
  // v0.2.24 修复：seed 0 是合法值（见 parseParams 注释），原来 `p.seed || round.seed || 1` 会把 0 当成没填，
  // 悄悄换成上一轮 seed 或 1，导出的 ComfyUI 工作流种子就和参数里写的不一样了
  const rawSeed = p.seed != null ? p.seed : round.seed;
  const seedNum = rawSeed == null || rawSeed === '' ? NaN : Number(rawSeed);
  const seed = Number.isFinite(seedNum) ? seedNum : 1;
  const safeTitle = String((line && line.title) || 'pv').replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
  const width = p.w, height = p.h;

  const nodes = [
    {
      id: 4, type: 'CheckpointLoaderSimple', pos: [40, 60], size: [320, 98], flags: {}, order: 0, mode: 0,
      outputs: [{ name: 'MODEL', type: 'MODEL', links: [1] }, { name: 'CLIP', type: 'CLIP', links: [2, 3] }, { name: 'VAE', type: 'VAE', links: [8] }],
      properties: { 'Node name for S&R': 'CheckpointLoaderSimple' },
      widgets_values: ['v1-5-pruned-emaonly-fp16.safetensors'],
    },
    {
      id: 6, type: 'CLIPTextEncode', pos: [400, 40], size: [440, 200], flags: {}, order: 2, mode: 0,
      inputs: [{ name: 'clip', type: 'CLIP', link: 2 }],
      outputs: [{ name: 'CONDITIONING', type: 'CONDITIONING', links: [4] }],
      properties: { 'Node name for S&R': 'CLIPTextEncode' },
      title: '正向提示词',
      widgets_values: [pos],
    },
    {
      id: 7, type: 'CLIPTextEncode', pos: [400, 280], size: [440, 200], flags: {}, order: 3, mode: 0,
      inputs: [{ name: 'clip', type: 'CLIP', link: 3 }],
      outputs: [{ name: 'CONDITIONING', type: 'CONDITIONING', links: [6] }],
      properties: { 'Node name for S&R': 'CLIPTextEncode' },
      title: '负向提示词',
      widgets_values: [neg],
    },
    {
      id: 5, type: 'EmptyLatentImage', pos: [40, 280], size: [320, 106], flags: {}, order: 1, mode: 0,
      outputs: [{ name: 'LATENT', type: 'LATENT', links: [5] }],
      properties: { 'Node name for S&R': 'EmptyLatentImage' },
      widgets_values: [width, height, 1],
    },
    {
      id: 3, type: 'KSampler', pos: [900, 60], size: [320, 262], flags: {}, order: 4, mode: 0,
      inputs: [
        { name: 'model', type: 'MODEL', link: 1 }, { name: 'positive', type: 'CONDITIONING', link: 4 },
        { name: 'negative', type: 'CONDITIONING', link: 6 }, { name: 'latent_image', type: 'LATENT', link: 5 },
      ],
      outputs: [{ name: 'LATENT', type: 'LATENT', links: [7] }],
      properties: { 'Node name for S&R': 'KSampler' },
      widgets_values: [seed, 'fixed', Math.round(p.steps) || 20, p.cfg || 7, p.sampler && /^(euler|dpmpp|ddim|uni_pc|heun|ng|res_multistep)/i.test(p.sampler) ? p.sampler : 'euler', 'normal', 1],
    },
    {
      id: 8, type: 'VAEDecode', pos: [1260, 60], size: [210, 46], flags: {}, order: 5, mode: 0,
      inputs: [{ name: 'samples', type: 'LATENT', link: 7 }, { name: 'vae', type: 'VAE', link: 8 }],
      outputs: [{ name: 'IMAGE', type: 'IMAGE', links: [9] }],
      properties: { 'Node name for S&R': 'VAEDecode' },
      widgets_values: [],
    },
    {
      id: 9, type: 'SaveImage', pos: [1260, 160], size: [420, 460], flags: {}, order: 6, mode: 0,
      inputs: [{ name: 'images', type: 'IMAGE', link: 9 }],
      outputs: [],
      properties: {},
      widgets_values: [`pv_${safeTitle}_R${round.n || 1}`],
    },
  ];
  const links = [
    [1, 4, 0, 3, 0, 'MODEL'], [2, 4, 1, 6, 0, 'CLIP'], [3, 4, 1, 7, 0, 'CLIP'],
    [4, 6, 0, 3, 1, 'CONDITIONING'], [5, 5, 0, 3, 3, 'LATENT'], [6, 7, 0, 3, 2, 'CONDITIONING'],
    [7, 3, 0, 8, 0, 'LATENT'], [8, 4, 2, 8, 1, 'VAE'], [9, 8, 0, 9, 0, 'IMAGE'],
  ];
  return { last_node_id: 9, last_link_id: 9, nodes, links, groups: [], config: {}, extra: { ds: { scale: 1.05, offset: [0, 0] } }, version: 0.4 };
}

module.exports = { TOOLS, ORDER, fillVars, parseParams, paramLine, buildPackage, buildQueue, buildComfyWorkflow };
