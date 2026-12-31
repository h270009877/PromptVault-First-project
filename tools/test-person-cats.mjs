/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检：人物 / 模特提示词的四类子级归并规则
   五官表情 / 发型 / 服装 / 姿态 —— 解析、属性拆分、合并结果不丢字、旧槽位兼容。 */
import { parsePrompt } from '../src/renderer/splitter/src/core/parser.js';
import { compilePrompt } from '../src/renderer/splitter/src/core/compiler.js';
import { isValidDocument } from '../src/renderer/splitter/src/core/validate.js';
import { getSlot, CHILD_SLOTS, TEMPLATES } from '../src/renderer/splitter/src/core/templates.js';

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed += 1; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed += 1; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
function childrenOf(doc) {
  const s = doc.fragments.find((f) => f.type === 'subject');
  return s ? s.children || [] : [];
}
function compiledFresh(doc) {
  const copy = JSON.parse(JSON.stringify(doc));
  delete copy._baselineSig;
  return compilePrompt(copy).positive;
}
const NAME = { 'p.face': '五官表情', 'p.hair': '发型', 'p.outfit': '服装', 'p.pose': '姿态' };

// 1) 四类槽位与旧细分槽位兼容
check('SLOT_NAMES_FOUR', CHILD_SLOTS['p.face'].name === '五官表情' && CHILD_SLOTS['p.hair'].name === '发型' &&
  CHILD_SLOTS['p.outfit'].name === '服装' && CHILD_SLOTS['p.pose'].name === '姿态', Object.keys(CHILD_SLOTS).slice(0, 4));
check('PERSON_SLOT_ORDER_FOUR', TEMPLATES.person.slotOrder.join(',') === 'p.face,p.hair,p.outfit,p.pose', TEMPLATES.person.slotOrder);
const legacyOk = ['p.accessory', 'p.top', 'p.bottom', 'p.dress', 'p.shoes', 'p.hat', 'p.scarf', 'p.bag', 'p.necklace']
  .every((id) => (getSlot(id) || {}).id === 'p.outfit' && getSlot(id).name === '服装');
check('LEGACY_SLOTS_MAP_TO_OUTFIT', legacyOk);

// 2) 五官表情
{
  const doc = parsePrompt('一位年轻女子，面带微笑，眼神温柔，皮肤白皙，淡妆，唇红齿白，五官精致');
  const kids = childrenOf(doc);
  const face = kids.filter((c) => c.slotId === 'p.face');
  const nonFace = kids.filter((c) => c.slotId !== 'p.face');
  const text = face.map((c) => c.text).join('，');
  check('FACE_RULES', doc.templateId === 'person' && face.length >= 1 && nonFace.length === 0 &&
    face.every((c) => c.name === '五官表情') &&
    ['面带微笑', '眼神温柔', '皮肤白皙', '淡妆', '唇红齿白', '五官精致'].every((w) => text.includes(w)),
    { template: doc.templateId, kids: kids.map((c) => `${c.slotId}:${c.text}`) });
}

// 3) 发型
{
  const doc = parsePrompt('一位女孩，长发及腰，黑色长直发，齐刘海，高马尾，微卷');
  const kids = childrenOf(doc);
  const hair = kids.filter((c) => c.slotId === 'p.hair');
  const other = kids.filter((c) => c.slotId !== 'p.hair');
  check('HAIR_RULES', hair.length === 5 && other.length === 0 && hair.every((c) => c.name === '发型') &&
    hair.map((c) => c.text).join('|') === '长发及腰|黑色长直发|齐刘海|高马尾|微卷',
    { kids: kids.map((c) => `${c.slotId}:${c.text}`) });
  const first = hair[0];
  check('HAIR_ATTRS', first.attrs.length === 1 && first.attrs[0].label === '发型' && first.attrs[0].value === '长发及腰', first.attrs);
}

// 4) 服装
{
  const doc = parsePrompt('一位模特，穿着白色衬衫，搭配黑色西装外套，穿休闲装，戴一顶贝雷帽，围着丝巾，脚踩红色高跟鞋，手提包，戴眼镜，发带');
  const kids = childrenOf(doc);
  const outfit = kids.filter((c) => c.slotId === 'p.outfit');
  const other = kids.filter((c) => c.slotId !== 'p.outfit');
  const text = outfit.map((c) => c.text).join('|');
  const hasWords = ['白色衬衫', '黑色西装外套', '休闲装', '贝雷帽', '丝巾', '红色高跟鞋', '手提包', '眼镜', '发带'].every((w) => text.includes(w));
  check('OUTFIT_RULES', other.length === 0 && outfit.length >= 6 && hasWords && outfit.every((c) => c.name === '服装'),
    { kids: kids.map((c) => `${c.slotId}:${c.text}`) });
  const shirt = outfit.find((c) => c.text === '白色衬衫');
  const shoe = outfit.find((c) => c.text === '红色高跟鞋');
  check('OUTFIT_ATTRS', shirt && shirt.attrs.some((a) => a.label === '颜色' && a.value === '白色') &&
    shirt.attrs.some((a) => a.label === '款式') && shoe && shoe.attrs.some((a) => a.label === '颜色' && a.value === '红色'),
    { shirt: shirt && shirt.attrs, shoe: shoe && shoe.attrs });
}

// 5) 姿态
{
  const doc = parsePrompt('一位女孩，坐在窗边，双手托腮，侧身站立，一条腿微微弯曲，回眸，赤脚，一只手托着下巴');
  const kids = childrenOf(doc);
  const pose = kids.filter((c) => c.slotId === 'p.pose');
  const other = kids.filter((c) => c.slotId !== 'p.pose');
  const text = pose.map((c) => c.text).join('|');
  const hasWords = ['坐在窗边', '双手托腮', '侧身站立', '一条腿微微弯曲', '回眸', '赤脚', '一只手托着下巴'].every((w) => text.includes(w));
  check('POSE_RULES', other.length === 0 && pose.length >= 5 && hasWords && pose.every((c) => c.name === '姿态'),
    { kids: kids.map((c) => `${c.slotId}:${c.text}`) });
  const sit = pose.find((c) => c.text === '坐在窗边');
  check('POSE_ATTRS', sit && sit.attrs.length === 1 && sit.attrs[0].label === '姿态' && sit.attrs[0].value === '坐在窗边', sit && sit.attrs);
}

// 6) 四类同句 + 编译不丢字（完整人物样例）
{
  const input = '一位留着栗色长卷发的年轻女子，琥珀色眼睛，淡妆，面带微笑，戴着细金框眼镜，穿米白色针织开衫和浅蓝色直筒牛仔裤，脚踩白色帆布鞋，坐在窗边，双手托腮，雨后的老街背景，柔和的晨光，35mm 人像摄影';
  const doc = parsePrompt(input);
  const kids = childrenOf(doc);
  const types = [...new Set(kids.map((c) => c.slotId))];
  const out = compiledFresh(doc);
  check('MIXED_FOUR_CATEGORIES', doc.templateId === 'person' && ['p.face', 'p.hair', 'p.outfit', 'p.pose'].every((t) => types.includes(t)) &&
    kids.every((c) => NAME[c.slotId] === c.name), { types, kids: kids.map((c) => `${c.name}:${c.text}`) });
  // 内联修饰提取会把“一位留着…的年轻女子”改写为“一位年轻女子，留着…”（去掉结构助词“的”、补分隔符），内容词须一个不少。
  const stripPunct = (t) => [...t.replace(/[，,。；;、\s]/g, '').replace(/的/g, '')].sort().join('');
  const sameChars = stripPunct(out) === stripPunct(input);
  const phrases = ['一位年轻女子', '栗色长卷发', '琥珀色眼睛', '淡妆', '面带微笑', '细金框眼镜', '米白色针织开衫',
    '浅蓝色直筒牛仔裤', '白色帆布鞋', '坐在窗边', '双手托腮', '雨后的老街背景', '柔和的晨光', '35mm 人像摄影'];
  check('MIXED_COMPILES_WITHOUT_LOSS', sameChars && phrases.every((w) => out.includes(w)) && out.split('一位').length === 2,
    { sameChars, out });
  check('MIXED_DOC_VALID', isValidDocument(doc));
}

// 7) 发型与发饰区分、镜头/风格类不被误抢
{
  const doc = parsePrompt('一位女孩，戴发带，留着短发，戴眼镜');
  const kids = childrenOf(doc);
  check('HAIR_VS_HAIRBAND', kids.some((c) => c.slotId === 'p.outfit' && c.text.includes('发带')) &&
    kids.some((c) => c.slotId === 'p.hair' && c.text === '短发') &&
    kids.some((c) => c.slotId === 'p.outfit' && c.text.includes('眼镜')),
    kids.map((c) => `${c.slotId}:${c.text}`));
}
{
  const doc = parsePrompt('一位长发女孩，背景是车站，远处有绿色的树林，柔和的晨光，胶片摄影风格');
  const kids = childrenOf(doc);
  const stolen = kids.filter((c) => /车站|树林|晨光|胶片/.test(c.text));
  check('SCENE_NOT_STOLEN_BY_PERSON_RULES', stolen.length === 0, { kids: kids.map((c) => `${c.slotId}:${c.text}`) });
}

// 8) 姿态与五官同时出现时按更具体的动作归类，且“微笑”不会被误判成场景
{
  const doc = parsePrompt('一位女孩，微笑着看向镜头，双手叉腰');
  const kids = childrenOf(doc);
  check('SMILE_LOOK_IS_POSE', kids.some((c) => c.slotId === 'p.pose' && c.text.includes('微笑着看向镜头')) &&
    kids.some((c) => c.slotId === 'p.pose' && c.text === '双手叉腰'), kids.map((c) => `${c.slotId}:${c.text}`));
}

console.log('RESULT passed=' + passed + ' failed=' + failed);
if (failed) process.exit(1);
