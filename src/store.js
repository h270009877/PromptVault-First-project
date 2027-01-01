/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* ============================================================
   PromptVault · 本地存储（v0.3.0 库结构 v5）
   userData/
     data.json                     瘦身总账/索引：文件夹登记表（ID+名字）、素材包摘要、assets、inbox、shares、回收站指针
     library/
       manifest.json               轻量清单：各素材包 id/标题/文件夹ID/更新时间/轮次与图片数（给同步扫描快速比对）
       packs/<素材包ID>/
         pack.json                 单包完整档案：标题、标签、变量、轮次、图片清单、folderId
         images/<素材ID>.<ext>     本包用到的原图（与 assets/ 里原图做硬链接，不占双份空间；跨盘退化复制）
         thumbs/<素材ID>.jpg       缩略图（同上）
       trash/<素材包ID>/
         pack.json + images/ + thumbs/   回收站里的包：pack.json 带 deleted_at 已删标记（可恢复）
     assets/images|thumbs|seed/    全局素材原件池（按内容 hash 去重，v0.2.13 起 256 桶）
     files/                        补充文件副本 · exports/ 导出 · tmp/ 临时
   旧版（v4，整库都在 data.json）启动自动迁移：先把旧 data.json 备份成
   data.json.v4-backup-<时间戳>，再拆包写 library/，之后 data.json 只留索引。
   团队同步包 <共享>/pv_<署名>_<时间>_<随机>/{manifest.json, bundle.json, images/}
   bundle.json 仍最后落盘作为完成标记；manifest.json 是给新版本快速判断有没有更新的小清单。
   ============================================================ */
'use strict';

const { app, nativeImage, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const { pathToFileURL } = require('url');
const diff = require('./diff');
const tpl = require('./templates');

const DB_VERSION = 5;
const LIB_VERSION = 1;
const INDEX_FORMAT = 'pv-index';      // data.json：总账 / 索引
const PACK_FORMAT = 'pv-pack';        // library/packs/<id>/pack.json：单包完整档案
const MANIFEST_FORMAT = 'pv-manifest';// library/manifest.json：轻量清单
const SYNC_MANIFEST_FORMAT = 'pv-sync-manifest';
// v0.4.1：图片池按「每行 8 格、填满自动加一行」展示，上限放宽到 8 行（64 张）
const MAX_INBOX_POOL = 64; // Inbox 图片池：1 张编辑图 + 最多 63 张参考图
const MAX_INBOX_OUT = 64;  // Inbox 成品图池
const MAX_REFS = 63;       // 一轮的参考图（不含编辑图）
const MAX_OUTPUTS = 64;    // 一轮的成品图
/* v0.7.0：补充文件不再限制 4 个（界面每行 4 格，满了自动加行）；这里只留一个防误操作的兜底上限 */
const MAX_EXTRA_FILES = 200;
const MAX_EXTRA_FILE = 2048 * 1024 * 1024; // v0.7.0：单个补充文件上限由 50MB 放宽到 2048MB
const MAX_ASSET_BYTES = 80 * 1024 * 1024; // 单张图片入库上限，防止误选超大文件把内存读爆
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const hasOwn = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const isSafeKey = (k) => typeof k === 'string' && k.length > 0 && k.length <= 120 && !RESERVED_KEYS.has(k);
const safeModel = (m, fallback) => (typeof m === 'string' && hasOwn(tpl.TOOLS, m) ? m : fallback);

/* ---------------- v0.2.22 文件夹 / 标签（自动打标签规则 + 重命名） ---------------- */
const UNCLASSIFIED = '未分类';
const DEFAULT_FOLDERS = ['家电 · 主图', '家电 · 场景图', '小家电 · 白底', '小家电 · 场景图', '详情页 · 卖点'];
const MAX_FOLDER_LEN = 16;
const MAX_TAG_LEN = 8;
const MAX_TITLE_LEN = 60;
// 自动标签规则：只用本地词库匹配（标题 + 正向提示词），不联网、不调 AI；每类最多取 1 个，合计最多 autoMax 个
const TAG_RULES = {
  version: 2,
  defaults: ['待整理'],
  autoMax: 3,
  maxTagLen: MAX_TAG_LEN,
  where: '只在「Inbox → 转为素材包」那一刻打一次；之后以你手动加减为准，删掉的自动标签不会再被加回',
  categories: [
    { key: 'subject', name: '主体', words: [
      { tag: '模特', kw: ['模特', '女主播', '男主播', '主播'] },
      { tag: '手模', kw: ['手模', '双手', '手持产品'] },
      { tag: '厨师', kw: ['厨师', '大厨', '主厨'] },
      { tag: '女性', kw: ['女性', '女生', '女子', '女人'] },
      { tag: '男性', kw: ['男性', '男生', '男子', '男人'] },
      { tag: '儿童', kw: ['儿童', '宝宝', '婴儿', '孩子', '小朋友'] },
      { tag: '宠物', kw: ['宠物', '猫咪', '小猫', '狗狗', '小狗'] },
      { tag: '水果', kw: ['水果', '橙子', '柠檬', '草莓', '蓝莓', '西瓜', '苹果', '香蕉', '葡萄'] },
      { tag: '美食', kw: ['美食', '蛋糕', '面包', '牛排', '沙拉'] },
    ] },
    { key: 'product', name: '产品', words: [
      { tag: '电水壶', kw: ['电水壶', '烧水壶', '电热水壶'] },
      { tag: '榨汁机', kw: ['榨汁机', '原汁机'] },
      { tag: '空气炸锅', kw: ['空气炸锅', '炸锅'] },
      { tag: '咖啡机', kw: ['咖啡机'] },
      { tag: '破壁机', kw: ['破壁机', '料理机', '豆浆机'] },
      { tag: '吸尘器', kw: ['吸尘器', '扫地机器人', '洗地机'] },
      { tag: '吹风机', kw: ['吹风机', '卷发棒', '直发器'] },
      { tag: '台灯', kw: ['台灯', '落地灯', '氛围灯'] },
      { tag: '保温杯', kw: ['保温杯', '水杯', '茶杯', '咖啡杯'] },
      { tag: '手机', kw: ['手机', '平板', '笔记本'] },
      { tag: '耳机', kw: ['耳机', '音箱', '蓝牙音箱'] },
      { tag: '锅具', kw: ['炒锅', '煎锅', '汤锅', '锅具'] },
      { tag: '加湿器', kw: ['加湿器', '除湿机', '空气净化器'] },
      { tag: '电风扇', kw: ['电风扇', '循环扇', '风扇'] },
      { tag: '取暖器', kw: ['取暖器', '暖风机'] },
      { tag: '净水器', kw: ['净水器', '饮水机'] },
    ] },
    { key: 'feature', name: '功能', words: [
      { tag: '一键启动', kw: ['一键启动', '一键操作', '一键开启'] },
      { tag: '免洗', kw: ['免洗', '自清洁', '自动清洗'] },
      { tag: '易清洗', kw: ['易清洗', '易清洁', '可水洗', '可机洗'] },
      { tag: '静音', kw: ['静音', '低噪', '降噪'] },
      { tag: '便携', kw: ['便携', '便携式', '轻便', '随身'] },
      { tag: '无线', kw: ['无线', '无线充电', '无线使用'] },
      { tag: '快充', kw: ['快充', '快速充电', '充电快'] },
      { tag: '长续航', kw: ['长续航', '续航', '超长续航'] },
      { tag: '保温', kw: ['保温', '恒温'] },
      { tag: '防干烧', kw: ['防干烧', '过热保护', '自动断电'] },
      { tag: '大容量', kw: ['大容量', '超大容量'] },
      { tag: '多功能', kw: ['多功能', '一机多用'] },
      { tag: '智能控制', kw: ['智能控制', '语音控制', '远程控制', '智能联网'] },
      { tag: '定时预约', kw: ['定时', '预约', '定时预约'] },
      { tag: '除菌', kw: ['除菌', '杀菌', '消毒', '抗菌'] },
      { tag: '强动力', kw: ['大功率', '强劲动力', '高速'] },
    ] },
    { key: 'color', name: '颜色', words: [
      { tag: '白色', kw: ['白色', '纯白', '奶白', '米白', '雪白', '乳白'] },
      { tag: '黑色', kw: ['黑色', '纯黑', '哑光黑', '磨砂黑', '炭黑'] },
      { tag: '灰色', kw: ['灰色', '浅灰', '深灰', '高级灰', '银灰'] },
      { tag: '银色', kw: ['银色', '金属银', '银色反光'] },
      { tag: '金色', kw: ['金色', '香槟金', '玫瑰金', '流光金'] },
      { tag: '绿色', kw: ['绿色', '墨绿', '浅绿', '深绿', '薄荷绿', '牛油果绿', '抹茶绿', '祖母绿'] },
      { tag: '蓝色', kw: ['蓝色', '天蓝', '浅蓝', '深蓝', '雾霾蓝', '克莱因蓝', '宝石蓝'] },
      { tag: '粉色', kw: ['粉色', '浅粉', '樱花粉', '蜜桃粉', '裸粉'] },
      { tag: '黄色', kw: ['黄色', '暖黄', '鹅黄', '柠檬黄', '姜黄'] },
      { tag: '红色', kw: ['红色', '正红', '酒红', '砖红', '中国红'] },
      { tag: '橙色', kw: ['橙色', '橘色', '橘红', '爱马仕橙'] },
      { tag: '棕色', kw: ['棕色', '咖啡色', '焦糖色', '驼色', '卡其色', '奶茶色'] },
      { tag: '透明', kw: ['透明', '半透明', '无色'] },
      { tag: '原木色', kw: ['原木色', '木色'] },
      { tag: '撞色', kw: ['撞色'] },
      { tag: '渐变色', kw: ['渐变色', '渐变'] },
    ] },
    { key: 'tone', name: '色调', words: [
      { tag: '暖光', kw: ['暖光', '暖调', '暖色', '暖色调'] },
      { tag: '冷调', kw: ['冷调', '冷色', '冷光', '冷白', '蓝调'] },
      { tag: '暗调', kw: ['暗调', '暗光', '低光', '暗背景', '黑背景', '低调光'] },
      { tag: '通透感', kw: ['通透', '清透', '通透感', '清澈'] },
      { tag: '柔光', kw: ['柔光', '柔和光', '柔光箱'] },
      { tag: '自然光', kw: ['自然光', '阳光', '日光', '窗光'] },
      { tag: '逆光', kw: ['逆光', '侧逆光'] },
      { tag: '高饱和', kw: ['高饱和', '鲜艳', '色彩鲜艳'] },
      { tag: '低饱和', kw: ['低饱和', '莫兰迪'] },
      { tag: '高对比', kw: ['高对比', '明暗对比'] },
      { tag: '晨光', kw: ['晨光', '清晨光', '朝阳', '晨曦'] },
      { tag: '影棚光', kw: ['影棚光', '影棚', '布光'] },
      { tag: '氛围光', kw: ['氛围光', '霓虹光', '轮廓光', '灯光', '光效'] },
    ] },
    { key: 'style', name: '风格', words: [
      { tag: '极简', kw: ['极简', '极简主义'] },
      { tag: '北欧', kw: ['北欧', '北欧风'] },
      { tag: '日式', kw: ['日式', '日系', '无印风'] },
      { tag: '复古', kw: ['复古', '怀旧', '复古风'] },
      { tag: '工业风', kw: ['工业风'] },
      { tag: '奶油风', kw: ['奶油风', '奶油色', '奶油感'] },
      { tag: '轻奢', kw: ['轻奢', '轻奢感'] },
      { tag: '高级感', kw: ['高级感', '大片感', '杂志感'] },
      { tag: '电影感', kw: ['电影感', '胶片感'] },
      { tag: '写实摄影', kw: ['写实摄影', '写实', '超写实', '产品摄影', '静物摄影', '场景摄影'] },
      { tag: '插画', kw: ['插画', '手绘', '水彩', '油画', '素描'] },
      { tag: 'C4D', kw: ['c4d', '3d渲染', '三维渲染'] },
      { tag: '国潮', kw: ['国潮', '新中式'] },
      { tag: '侘寂风', kw: ['侘寂', '侘寂风'] },
      { tag: '田园', kw: ['田园', '森系'] },
      { tag: '科技感', kw: ['科技感', '未来感'] },
    ] },
    { key: 'attr', name: '属性', words: [
      { tag: '不锈钢', kw: ['不锈钢', '304不锈钢', '不锈钢机身'] },
      { tag: '玻璃', kw: ['玻璃', '高硼硅玻璃', '透明杯体'] },
      { tag: '陶瓷', kw: ['陶瓷'] },
      { tag: '木质', kw: ['木质', '实木', '原木'] },
      { tag: '金属感', kw: ['金属感', '金属', '镀铬', '金属拉丝', '拉丝金属'] },
      { tag: '哑光', kw: ['哑光', '磨砂'] },
      { tag: '拉丝', kw: ['拉丝', '拉丝纹理', '拉丝工艺'] },
      { tag: '镜面', kw: ['镜面', '钢琴烤漆', '亮面'] },
      { tag: '食品级', kw: ['食品级', '母婴级', '食品接触级'] },
      { tag: '防滑', kw: ['防滑', '防滑底座'] },
      { tag: '防烫', kw: ['防烫', '防烫手柄', '隔热'] },
      { tag: '可折叠', kw: ['可折叠', '折叠'] },
      { tag: '人体工学', kw: ['人体工学'] },
      { tag: '数显', kw: ['数显', '液晶屏', 'led屏', '触控屏'] },
      { tag: '磁吸', kw: ['磁吸', '磁吸式'] },
      { tag: '卡扣', kw: ['卡扣', '卡扣式', '上扣式'] },
    ] },
    { key: 'crowd', name: '人群', words: [
      { tag: '上班族', kw: ['上班族', '白领', '职场人士'] },
      { tag: '宝妈', kw: ['宝妈', '全职妈妈', '职场妈妈', '新手妈妈'] },
      { tag: '学生', kw: ['学生', '大学生', '中学生'] },
      { tag: '健身人群', kw: ['健身人群', '健身爱好者', '运动人群', '瑜伽爱好者', '减肥人群', '跑步爱好者'] },
      { tag: '情侣', kw: ['情侣', '夫妻', '新婚夫妻'] },
      { tag: '家庭', kw: ['家庭', '一家人', '三口之家'] },
      { tag: '亲子', kw: ['亲子', '亲子家庭', '母婴人群'] },
      { tag: '老人', kw: ['老人', '长辈', '父母', '中老年', '银发族'] },
      { tag: '宠物主', kw: ['宠物主', '铲屎官', '养宠家庭', '养宠'] },
      { tag: '租房族', kw: ['租房族', '租房', '租房人群'] },
      { tag: '厨房新手', kw: ['厨房新手', '下厨人群', '料理达人', '美食爱好者'] },
      { tag: '咖啡爱好者', kw: ['咖啡爱好者', '咖啡控'] },
      { tag: '露营人群', kw: ['露营人群', '露营爱好者', '户外爱好者', '驴友'] },
      { tag: '敏感肌', kw: ['敏感肌', '敏感肌人群', '油皮', '干皮'] },
      { tag: '熬夜党', kw: ['熬夜党', '加班族'] },
    ] },
    { key: 'adj', name: '形容词', words: [
      { tag: '高级', kw: ['高级', '高端', '高端质感'] },
      { tag: '精致', kw: ['精致', '精美', '细腻'] },
      { tag: '清新', kw: ['清新', '清爽', '小清新'] },
      { tag: '明亮', kw: ['明亮', '通透明亮', '明亮通透'] },
      { tag: '柔和', kw: ['柔和', '柔和感', '柔美'] },
      { tag: '干净', kw: ['干净', '整洁', '画面干净'] },
      { tag: '质感', kw: ['质感', '品质感', '质感细腻'] },
      { tag: '温馨', kw: ['温馨', '温暖', '温暖感'] },
      { tag: '治愈', kw: ['治愈', '治愈感'] },
      { tag: '简约', kw: ['简约', '简洁', '干净利落'] },
      { tag: '大气', kw: ['大气', '稳重'] },
      { tag: '小巧', kw: ['小巧', '迷你', '轻巧'] },
      { tag: '可爱', kw: ['可爱', '萌趣'] },
      { tag: '真实', kw: ['真实', '逼真', '真实感'] },
      { tag: '高清', kw: ['高清', '超清', '4k', '8k', '极致细节'] },
      { tag: '有食欲', kw: ['有食欲', '诱人', '美味', '多汁'] },
      { tag: '百搭', kw: ['百搭', '实用', '好用'] },
    ] },
    { key: 'kind', name: '分类', words: [
      { tag: '主图', kw: ['主图', '电商主图', '商品展示图', '首图'] },
      { tag: '场景图', kw: ['场景图', '使用场景图', '使用场景'] },
      { tag: '白底图', kw: ['白底图', '白底', '纯白背景', '白背景'] },
      { tag: '详情页', kw: ['详情页', '详情图'] },
      { tag: '海报', kw: ['海报', '宣传图', '活动图'] },
      { tag: '横幅', kw: ['横幅', 'banner'] },
      { tag: '种草图', kw: ['种草图', '小红书'] },
      { tag: '礼盒图', kw: ['礼盒图'] },
      { tag: '对比图', kw: ['对比图', '对比展示'] },
      { tag: '测评图', kw: ['测评图', '测评'] },
      { tag: '俯拍', kw: ['俯拍', '俯视', '45度角'] },
      { tag: '特写', kw: ['特写', '微距', '局部特写'] },
      { tag: '留白', kw: ['留白'] },
      { tag: '竖构图', kw: ['竖构图', '竖版'] },
      { tag: '九宫格', kw: ['九宫格', '拼图', '多宫格'] },
      { tag: '爆炸图', kw: ['爆炸图', '结构图', '拆解图'] },
    ] },
    { key: 'use', name: '用途', words: [
      { tag: '商品展示', kw: ['商品展示', '产品展示'] },
      { tag: '卖点展示', kw: ['卖点展示', '卖点图', '卖点提炼', '总结卖点'] },
      { tag: '写详情页', kw: ['写详情页', '详情页文案', '详情页卖点'] },
      { tag: '活动宣传', kw: ['活动宣传', '活动海报', '促销活动'] },
      { tag: '节日促销', kw: ['节日促销', '节日活动', '限时秒杀'] },
      { tag: '种草', kw: ['种草', '种草文案'] },
      { tag: '直播背景', kw: ['直播背景', '直播', '直播间'] },
      { tag: '新品发布', kw: ['新品发布', '新品', '上新'] },
      { tag: '开箱测评', kw: ['开箱测评', '开箱', '测评文案'] },
      { tag: '送礼', kw: ['送礼', '礼品', '礼物'] },
      { tag: '品牌宣传', kw: ['品牌宣传', '品牌曝光', '品牌故事'] },
      { tag: '参数展示', kw: ['参数展示', '规格展示', '参数图'] },
      { tag: '功能演示', kw: ['功能演示', '使用演示', '功能展示'] },
      { tag: '爆款推荐', kw: ['爆款推荐', '爆款', '网红同款', '明星同款'] },
      { tag: '节日限定', kw: ['节日限定', '限量款', '限量'] },
    ] },
    { key: 'brand', name: '品牌', words: [
      { tag: '戴森', kw: ['戴森', 'dyson'] },
      { tag: '小米', kw: ['小米'] },
      { tag: '美的', kw: ['美的'] },
      { tag: '九阳', kw: ['九阳'] },
      { tag: '苏泊尔', kw: ['苏泊尔'] },
      { tag: '飞利浦', kw: ['飞利浦', 'philips'] },
      { tag: '松下', kw: ['松下'] },
      { tag: '摩飞', kw: ['摩飞'] },
      { tag: '小熊', kw: ['小熊'] },
      { tag: '北鼎', kw: ['北鼎'] },
      { tag: '徕芬', kw: ['徕芬'] },
      { tag: '海尔', kw: ['海尔'] },
      { tag: '格力', kw: ['格力'] },
      { tag: '华为', kw: ['华为'] },
      { tag: '方太', kw: ['方太'] },
      { tag: '追觅', kw: ['追觅'] },
      { tag: '添可', kw: ['添可'] },
      { tag: '科沃斯', kw: ['科沃斯'] },
    ] },
    { key: 'class', name: '品类', words: [
      { tag: '小家电', kw: ['小家电'] },
      { tag: '大家电', kw: ['大家电'] },
      { tag: '厨房小电', kw: ['厨房小电', '厨房电器'] },
      { tag: '厨具', kw: ['厨具', '餐具'] },
      { tag: '家居用品', kw: ['家居用品', '家居好物'] },
      { tag: '家纺', kw: ['家纺', '床品'] },
      { tag: '美妆个护', kw: ['美妆个护', '美妆', '护肤', '彩妆'] },
      { tag: '数码产品', kw: ['数码产品', '数码配件'] },
      { tag: '智能家居', kw: ['智能家居'] },
      { tag: '母婴用品', kw: ['母婴用品', '母婴'] },
      { tag: '宠物用品', kw: ['宠物用品', '宠物食品'] },
      { tag: '运动器材', kw: ['运动器材', '健身器材'] },
      { tag: '户外装备', kw: ['户外装备', '露营装备'] },
      { tag: '食品饮料', kw: ['食品饮料', '食品', '饮料', '零食'] },
      { tag: '灯具', kw: ['灯具', '灯具照明'] },
      { tag: '收纳用品', kw: ['收纳用品', '收纳'] },
    ] },
    { key: 'mood', name: '氛围', words: [
      { tag: '居家', kw: ['居家', '家居感', '居家感', '生活感'] },
      { tag: '厨房', kw: ['厨房'] },
      { tag: '客厅', kw: ['客厅'] },
      { tag: '卧室', kw: ['卧室', '床头'] },
      { tag: '书房', kw: ['书房'] },
      { tag: '餐厅', kw: ['餐厅', '餐桌'] },
      { tag: '办公室', kw: ['办公室', '办公桌', '工位', '办公'] },
      { tag: '咖啡厅', kw: ['咖啡厅', '咖啡馆'] },
      { tag: '户外', kw: ['户外', '室外'] },
      { tag: '露营', kw: ['露营', '营地'] },
      { tag: '节日', kw: ['节日', '喜庆', '春节', '圣诞', '新年'] },
      { tag: '浪漫', kw: ['浪漫', '甜蜜'] },
      { tag: '商务', kw: ['商务'] },
      { tag: '慵懒', kw: ['慵懒', '惬意'] },
      { tag: '烟火气', kw: ['烟火气'] },
      { tag: '仪式感', kw: ['仪式感'] },
    ] },
    { key: 'emotion', name: '情感', words: [
      { tag: '愉悦', kw: ['愉悦', '开心', '快乐'] },
      { tag: '安心', kw: ['安心', '放心', '安全感'] },
      { tag: '惊喜', kw: ['惊喜', '惊艳'] },
      { tag: '幸福', kw: ['幸福', '幸福感'] },
      { tag: '放松', kw: ['放松', '轻松', '松弛'] },
      { tag: '信任', kw: ['信任', '信赖', '靠谱'] },
      { tag: '期待', kw: ['期待', '向往'] },
      { tag: '活力', kw: ['活力', '动感', '热情'] },
      { tag: '陪伴', kw: ['陪伴', '关怀', '守护'] },
      { tag: '满足', kw: ['满足', '满足感', '成就感'] },
      { tag: '感动', kw: ['感动', '心动'] },
      { tag: '趣味', kw: ['趣味', '童趣', '幽默'] },
    ] },
    { key: 'symbol', name: '视觉符号', words: [
      { tag: '水花', kw: ['水花', '水花四溅', '飞溅'] },
      { tag: '水滴', kw: ['水滴', '露珠', '水珠'] },
      { tag: '冰块', kw: ['冰块', '冰粒'] },
      { tag: '蒸汽', kw: ['蒸汽', '热气'] },
      { tag: '雾气', kw: ['雾气', '烟雾', '薄雾'] },
      { tag: '光斑', kw: ['光斑', '光晕', '星光'] },
      { tag: '倒影', kw: ['倒影', '反光', '镜面反射'] },
      { tag: '木纹', kw: ['木纹', '木纹肌理'] },
      { tag: '绿植', kw: ['绿植', '植物', '盆栽', '叶片', '树叶'] },
      { tag: '鲜花', kw: ['鲜花', '花朵', '花束'] },
      { tag: '包装盒', kw: ['包装盒', '包装', '瓶身', '瓶盖'] },
      { tag: '丝带', kw: ['丝带', '缎带'] },
      { tag: '展台', kw: ['展台', '展架', '圆台', '底座'] },
      { tag: '气泡', kw: ['气泡', '泡泡'] },
      { tag: '文字', kw: ['文字', '标题', '水印'] },
      { tag: '图标', kw: ['图标', 'logo', '徽章'] },
      { tag: '边框', kw: ['边框', '框架', '角标'] },
      { tag: '托盘', kw: ['托盘', '餐垫', '桌布'] },
      { tag: '蜡烛', kw: ['蜡烛', '烛光'] },
      { tag: '大理石纹', kw: ['大理石纹', '大理石', '纹理'] },
    ] },
  ],
};

const SEED_DIR = path.join(__dirname, '..', 'assets', 'seed');
const SEED_FILES = {
  a_kettle_v1: 'kettle-v1',
  a_kettle_v2: 'kettle-v2',
  a_airfryer: 'airfryer',
  a_coffee: 'coffee',
  a_lamp: 'lamp',
  a_blender: 'blender',
};

let db = null;
let paths = null;
/* v0.3.0 库结构 v5 运行态：文件夹登记表（ID ↔ 显示名）、待重写的包 / 回收站包、清单缓存 */
let folderReg = [];        // [{ id:'f_xxx', name:'家电 · 主图' }]
let dirtyPacks = new Set();    // 需要重写 pack.json 的素材包 id
let dirtyTrash = new Set();    // 需要重写回收站包（按 trash 条目 id）
let dirtyAllPacks = false;     // 首次迁移 / 启动修正：全部重写
let dirtyAllTrash = false;
let manifestCache = '';
/* v0.5.0 数据保护运行态：损坏/缺失的包绝不当空壳覆盖写回，也不参与目录清理 */
let damagedPacks = new Set();          // 启动时 pack.json 缺失/损坏的主线 id
let damagedPackSummaries = new Map();  // 这些主线在索引里原本的摘要（原样写回，不丢记录）
let damagedTrashRaw = [];              // 启动时读不出的回收站索引条目（原样保留在索引里）
let lastPersistResult = { ok: true, error: '', failedPacks: [], failedTrash: [], damaged: [], seq: 0 };
let persistSeq = 0;

const uid = (p) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const now = () => Date.now();
const DAY = 86400000;
const safeName = (s) => String(s || '未命名').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);

/* ---------------- 素材目录布局（v0.2.13 分桶；旧平铺路径自动迁移） ---------------- */
function normExt(ext) {
  let e = String(ext || '.png').toLowerCase().replace(/[^.a-z0-9]/g, '');
  if (!e || e === '.') e = '.png';
  if (e[0] !== '.') e = '.' + e;
  return e;
}
/** 256 个桶：固定按 id 的 md5 前 2 位，文件名怎么变都不会换桶 */
function assetBucket(id) {
  return crypto.createHash('md5').update(String(id || '')).digest('hex').slice(0, 2);
}
function isSeedAsset(id) { return typeof id === 'string' && hasOwn(SEED_FILES, id); }
function assetFilePath(id, ext) {
  if (isSeedAsset(id)) return path.join(paths.seed, SEED_FILES[id] + '.png');
  return path.join(paths.images, assetBucket(id), String(id) + normExt(ext));
}
function assetThumbPath(id) {
  return path.join(paths.thumb, assetBucket(id), String(id) + '.jpg');
}

/* ---------------- 初始化（兼容 v4 旧结构：自动备份 + 拆包迁移） ---------------- */
// v0.3.11 数据保险：每日首次落盘前把 data.json 快照到 backup/data-YYYYMMDD.json（保留最近 7 份）；
// 启动时 data.json 缺失/损坏则自动回退到最近一份可解析的备份，并记下 startupNotice 供界面提示用户。
const BACKUP_KEEP = 7;
const BACKUP_RE = /^data-\d{8}\.json$/;
const BACKUP_LIB_RE = /^lib-\d{8}$/;
let startupNotice = null;
function dayStamp(d) {
  const x = d || new Date();
  return `${x.getFullYear()}${String(x.getMonth() + 1).padStart(2, '0')}${String(x.getDate()).padStart(2, '0')}`;
}
/** 把当前 library/packs 与 library/trash 里每个包的 pack.json（正文）快照到 backup/lib-YYYYMMDD/；失败返回 false 不抛错 */
function writeLibSnapshot(day) {
  const finalDir = path.join(paths.backup, 'lib-' + day);
  if (fs.existsSync(finalDir)) return true;
  const tmpDir = `${finalDir}.${process.pid}.${++atomicTmpSeq}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    fs.mkdirSync(path.join(tmpDir, 'packs'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'trash'), { recursive: true });
    [['packs', paths.packs], ['trash', paths.trashPacks]].forEach(([sub, srcRoot]) => {
      let ents = [];
      try { ents = fs.readdirSync(srcRoot, { withFileTypes: true }); } catch (_) { ents = []; }
      ents.forEach((ent) => {
        if (!ent || !ent.isDirectory()) return;
        const src = path.join(srcRoot, ent.name, 'pack.json');
        if (!fs.existsSync(src)) return;
        const dst = path.join(tmpDir, sub, ent.name, 'pack.json');
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.writeFileSync(dst, fs.readFileSync(src));
      });
    });
    try { fs.renameSync(tmpDir, finalDir); } catch (e) { if (!fs.existsSync(finalDir)) throw e; }
    return true;
  } catch (e) {
    console.error('[pv] daily library snapshot failed:', e && e.message);
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    return false;
  }
}
/** 从 backup/lib-YYYYMMDD/ 把 pack.json 恢复到 library；恢复前把现场损坏文件另存 .corrupt-<ts>；返回恢复的文件数 */
function restoreLibSnapshot(day) {
  const base = path.join(paths.backup, 'lib-' + day);
  if (!fs.existsSync(base)) return 0;
  let copied = 0;
  const ts = now();
  [['packs', paths.packs], ['trash', paths.trashPacks]].forEach(([sub, destRoot]) => {
    let ents = [];
    try { ents = fs.readdirSync(path.join(base, sub), { withFileTypes: true }); } catch (_) { ents = []; }
    ents.forEach((ent) => {
      if (!ent || !ent.isDirectory()) return;
      let buf = null;
      try { buf = fs.readFileSync(path.join(base, sub, ent.name, 'pack.json')); } catch (_) { return; }
      try { const p = JSON.parse(buf.toString('utf8')); if (!p || p.format !== PACK_FORMAT || !Array.isArray(p.rounds)) return; } catch (_) { return; }
      const destDir = path.join(destRoot, ent.name);
      const dest = path.join(destDir, 'pack.json');
      try {
        let old = null;
        try { old = fs.readFileSync(dest); } catch (_) {}
        if (old && old.equals(buf)) { copied++; return; }
        fs.mkdirSync(destDir, { recursive: true });
        if (old) { try { fs.writeFileSync(dest + '.corrupt-' + ts, old); } catch (_) {} }
        writeFileAtomic(dest, buf);
        copied++;
      } catch (e) { console.error('[pv] restore pack failed:', ent.name, e && e.message); }
    });
  });
  return copied;
}
/** 每日备份：data.json（索引）+ 各包 pack.json 正文；各自按日期保留最近 BACKUP_KEEP 份；失败不抛错 */
function dailyBackup() {
  try {
    if (!paths || !paths.backup || !fs.existsSync(paths.db)) return false;
    const day = dayStamp();
    fs.mkdirSync(paths.backup, { recursive: true });
    const dest = path.join(paths.backup, `data-${day}.json`);
    let files = fs.readdirSync(paths.backup).filter((f) => BACKUP_RE.test(f)).sort();
    if (!files.includes(`data-${day}.json`)) {
      writeFileAtomic(dest, fs.readFileSync(paths.db, 'utf8'));
      files.push(`data-${day}.json`);
      files.sort();
    }
    while (files.length > BACKUP_KEEP) {
      const old = files.shift();
      if (old === `data-${day}.json`) break; // 永不删当天这一份
      try { fs.unlinkSync(path.join(paths.backup, old)); } catch (_) {}
      try { fs.rmSync(path.join(paths.backup, 'lib-' + old.slice(5, -5)), { recursive: true, force: true }); } catch (_) {}
    }
    // 正文快照：与索引备份同一天一份；data.json 备份成功但正文快照失败时，下次写盘仍会重试
    const libOk = writeLibSnapshot(day);
    // 清掉超出保留窗口的正文快照（含旧版本遗留的孤立目录）
    try {
      const keepDays = new Set(files.map((f) => f.slice(5, -5)));
      fs.readdirSync(paths.backup).forEach((f) => {
        if (BACKUP_LIB_RE.test(f) && !keepDays.has(f.slice(4))) {
          try { fs.rmSync(path.join(paths.backup, f), { recursive: true, force: true }); } catch (_) {}
        }
      });
    } catch (_) {}
    if (!libOk) return false;
    return true;
  } catch (_) { return false; }
}
/** 找到最近一份能正常解析的备份（新→旧） */
function latestGoodBackup() {
  try {
    if (!paths || !paths.backup || !fs.existsSync(paths.backup)) return null;
    const files = fs.readdirSync(paths.backup).filter((f) => BACKUP_RE.test(f)).sort().reverse();
    for (const f of files) {
      try {
        const data = JSON.parse(fs.readFileSync(path.join(paths.backup, f), 'utf8'));
        if (isIndexDoc(data) || (data && typeof data === 'object' && Array.isArray(data.lines))) return { file: f, data };
      } catch (_) { /* 这份也坏了，试更早的 */ }
    }
  } catch (_) {}
  return null;
}

function init() {
  const root = app.getPath('userData');
  paths = {
    root,
    db: path.join(root, 'data.json'),
    backup: path.join(root, 'backup'),
    library: path.join(root, 'library'),
    packs: path.join(root, 'library', 'packs'),
    trashPacks: path.join(root, 'library', 'trash'),
    manifest: path.join(root, 'library', 'manifest.json'),
    assets: path.join(root, 'assets'),
    images: path.join(root, 'assets', 'images'),
    seed: path.join(root, 'assets', 'seed'),
    thumb: path.join(root, 'assets', 'thumbs'),
    files: path.join(root, 'files'),
    exports: path.join(root, 'exports'),
    tmp: path.join(root, 'tmp'),
  };
  [paths.assets, paths.images, paths.seed, paths.thumb, paths.files, paths.exports, paths.tmp, paths.backup,
    paths.library, paths.packs, paths.trashPacks].forEach((d) => fs.mkdirSync(d, { recursive: true }));

  folderReg = [];
  dirtyPacks = new Set();
  dirtyTrash = new Set();
  dirtyAllPacks = false;
  dirtyAllTrash = false;
  manifestCache = '';
  assetSetCache = { arr: null, len: -1, set: null, byId: null, byHash: null };
  startupNotice = null;
  damagedPacks = new Set();
  damagedPackSummaries = new Map();
  damagedTrashRaw = [];
  lastPersistResult = { ok: true, error: '', failedPacks: [], failedTrash: [], damaged: [], seq: persistSeq };

  let seeded = false;
  let legacyLoaded = false;
  const backupCorrupt = () => {
    try { fs.copyFileSync(paths.db, paths.db + '.corrupt-' + now()); } catch (_) {}
  };
  // v0.3.11：data.json 读不动时，先尝试用最近一份好备份恢复；没有备份才退回种子数据
  let restoredFromBackup = false;
  const restoreFromBackup = () => {
    const b = latestGoodBackup();
    if (!b) return false;
    // 若这份备份有配套的正文快照（v0.5.0+），先把 pack.json 从快照恢复到 library，再加载索引；
    // 现场损坏的包会另存 .corrupt-<ts>，不会被直接覆盖丢掉。
    let restoredPackFiles = 0;
    const mday = /^data-(\d{8})\.json$/.exec(b.file || '');
    if (mday) { try { restoredPackFiles = restoreLibSnapshot(mday[1]); } catch (_) { restoredPackFiles = 0; } }
    backupCorrupt();
    if (isIndexDoc(b.data)) { db = loadIndexDoc(b.data); legacyLoaded = false; }
    else { db = b.data; legacyLoaded = true; }
    seeded = false;
    restoredFromBackup = true;
    startupNotice = { type: 'restored', file: b.file, packFiles: restoredPackFiles };
    return true;
  };
  if (fs.existsSync(paths.db)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(paths.db, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid db shape');
      if (isIndexDoc(parsed)) {
        db = loadIndexDoc(parsed);
      } else if (Array.isArray(parsed.lines)) {
        db = parsed; // v4 旧版整库：下面 normalize 后一次性拆包迁移
        legacyLoaded = true;
      } else {
        // 结构不合法（不是半截 JSON，但缺 lines 数组）：先备份再尝试从每日备份恢复，最后才重建
        if (!restoreFromBackup()) { backupCorrupt(); db = buildSeed(); seeded = true; }
      }
    } catch (e) {
      // 数据文件损坏：优先用每日备份恢复；连备份都没有才留档后以种子数据启动，避免反复崩溃
      if (!restoreFromBackup()) { backupCorrupt(); db = buildSeed(); seeded = true; }
    }
  } else {
    // data.json 被误删：如果存在每日备份，优先恢复；否则按新库初始化
    if (!fs.existsSync(paths.db) && !restoreFromBackup()) { db = buildSeed(); seeded = true; }
  }

  let normalized = false;
  let migrated = false;
  let seededAssets = false;
  let expiredTrash = false;
  try {
    normalized = normalizeDB();
  } catch (e) {
    console.error('[pv] normalizeDB failed, rebuild from seed:', e && e.message);
    backupCorrupt();
    db = buildSeed();
    seeded = true;
    legacyLoaded = true;
    normalized = true;
  }
  folderRegSync(); // 旧数据只有文件夹名字：补登记表（ID 稳定派生自名字）
  try { migrated = migrateAssetLayout(); } catch (_) { migrated = false; } // 旧版平铺素材 → 分桶目录（只迁一次）
  try { seededAssets = ensureSeedAssets(); } catch (_) { seededAssets = false; }
  try { expiredTrash = trashExpire(); } catch (_) { expiredTrash = false; }
  try { cleanupOrphanFiles(); } catch (_) {} // 清理上次异常退出 / 取消弹窗留下的补充文件副本

  // v0.5.0：只要启动时发现包缺失/损坏，就绝不自动 persist（否则会用索引摘要造出的空壳覆盖原包），
  // 只把损坏情况记到 startupNotice 提示用户；原索引与损坏文件原样保留。
  const damagedAtBoot = damagedPacks.size > 0 || damagedTrashRaw.length > 0;
  if (damagedAtBoot) {
    if (!startupNotice || startupNotice.type !== 'restored') {
      startupNotice = {
        type: 'damaged',
        count: damagedPacks.size + damagedTrashRaw.length,
        packs: damagedPacks.size,
        trash: damagedTrashRaw.length,
      };
    } else {
      // 刚恢复过索引，但正文快照没能救回所有包：把损坏数量附在恢复通知里一起告诉用户
      startupNotice.damagedCount = damagedPacks.size + damagedTrashRaw.length;
      startupNotice.packs = damagedPacks.size;
      startupNotice.trash = damagedTrashRaw.length;
    }
    console.warn('[pv] 检测到损坏/缺失的素材包，已跳过启动自动修复写盘：', damagedPacks.size, '个主线包，', damagedTrashRaw.length, '个回收站包');
  } else if (legacyLoaded || seeded) {
    // 旧版整库（或首次启动）：先把老 data.json 原样备份一份当退路，再把全部包写进 library/packs、data.json 改写成索引
    if (legacyLoaded && !seeded && fs.existsSync(paths.db)) {
      try { fs.copyFileSync(paths.db, paths.db + '.v4-backup-' + now()); } catch (_) {}
    }
    dirtyAllPacks = true;
    dirtyAllTrash = true;
    persist();
  } else if (normalized || migrated || seededAssets || expiredTrash || restoredFromBackup || dirtyPacks.size || dirtyTrash.size) {
    // 启动阶段有修正（含从 v5 索引自愈）：写一次盘；normalize 改动过字段时全部包也刷一遍。
    // v0.3.2 修复：loadIndexDoc 发现 pack.json 缺失 / 损坏时会标脏 dirtyPacks，但原来这里没把它算进条件，
    // 其它字段都正常时启动不落盘，缺失的包要等到用户下一次写操作才会重建。
    if (normalized) { dirtyAllPacks = true; dirtyAllTrash = true; }
    persist();
  }
  return publicDB();
}

/** 兼容旧数据并补齐缺省字段；返回是否发生了改动（不直接写盘，由调用方决定） */
function normalizeDB() {
  if (!db || typeof db !== 'object' || Array.isArray(db)) { db = buildSeed(); return true; }
  let changed = false;
  ['lines', 'rounds', 'assets', 'inbox', 'shares', 'trash'].forEach((k) => {
    if (!Array.isArray(db[k])) { db[k] = []; changed = true; }
  });
  if (db.version !== DB_VERSION) { db.version = DB_VERSION; changed = true; }

  // 逐类丢掉 null / 非对象 / 缺主键的脏记录，后续 forEach 不再有崩溃点
  const dropInvalid = (key, ok) => {
    const arr = db[key];
    const kept = arr.filter((x) => x && typeof x === 'object' && !Array.isArray(x) && ok(x));
    if (kept.length !== arr.length) { db[key] = kept; changed = true; }
  };
  dropInvalid('lines', (l) => typeof l.id === 'string' && l.id);
  dropInvalid('assets', (a) => typeof a.id === 'string' && a.id);
  dropInvalid('rounds', (r) => typeof r.id === 'string' && r.id && typeof r.line_id === 'string' && r.line_id);
  dropInvalid('inbox', (i) => typeof i.id === 'string' && i.id);
  dropInvalid('shares', (x) => typeof x.token === 'string' && x.token && x.snapshot && typeof x.snapshot === 'object');
  dropInvalid('trash', (t) => t.line && typeof t.line === 'object' && typeof t.line.id === 'string' && t.line.id);

  // 回收站条目：补齐派生字段
  db.trash.forEach((t) => {
    if (!Array.isArray(t.rounds)) { t.rounds = []; changed = true; }
    if (!Array.isArray(t.shares)) { t.shares = []; changed = true; }
    if (!t.id) { t.id = uid('t'); changed = true; }
    if (!t.deleted_at) { t.deleted_at = now(); changed = true; }
  });

  db.lines.forEach((l) => {
    if (!Array.isArray(l.tags)) { l.tags = []; changed = true; }
    if (!l.vars || typeof l.vars !== 'object' || Array.isArray(l.vars)) { l.vars = {}; changed = true; }
    // v0.7.0：同事共享来源标记（可选字段；老数据没有、坏值统一清掉）
    if (l.syncFrom !== undefined) {
      const f = l.syncFrom;
      const okF = f && typeof f === 'object' && !Array.isArray(f) && typeof f.name === 'string' && f.name.trim();
      if (!okF) { delete l.syncFrom; changed = true; }
    }
    // v0.2.24 标题 / 文件夹统一成字符串：老数据或手改的 data.json 里是数字 / null 时，界面拼接与筛选不再出现 "undefined" / 类型混淆
    if (typeof l.title !== 'string') { l.title = l.title == null ? '' : String(l.title); changed = true; }
    if (typeof l.folder !== 'string') { l.folder = l.folder == null ? '' : String(l.folder); changed = true; }
  });

  // v0.3.6 标签索引池：独立登记全部标签并去重；旧库首次升级时把各素材包已有的标签补进来
  if (!Array.isArray(db.tagIndex)) { db.tagIndex = []; changed = true; }
  {
    const pool = [], seenPool = new Set();
    const pushPool = (t) => { const n = cleanTagName(t); if (n && !seenPool.has(n)) { seenPool.add(n); pool.push(n); } };
    db.tagIndex.forEach(pushPool);
    db.lines.forEach((l) => (l.tags || []).forEach(pushPool));
    if (pool.length !== db.tagIndex.length || pool.some((t, i) => t !== db.tagIndex[i])) { db.tagIndex = pool; changed = true; }
  }

  // v0.2.22 文件夹登记表：老数据没有这一项时，补上预设的 5 个分类 + 老数据里已在用的自定义分类（之后删掉的不会再被补回）
  if (!Array.isArray(db.folders)) {
    const init = DEFAULT_FOLDERS.slice();
    db.lines.forEach((l) => {
      const f = normalizeFolder(l.folder);
      if (f && f !== UNCLASSIFIED && !init.includes(f)) init.push(f);
    });
    db.folders = init;
    changed = true;
  } else {
    const clean = [];
    db.folders.forEach((f) => {
      const n = normalizeFolder(f);
      if (n && n !== UNCLASSIFIED && !clean.includes(n)) clean.push(n);
    });
    if (JSON.stringify(clean) !== JSON.stringify(db.folders)) { db.folders = clean; changed = true; }
  }

  db.rounds.forEach((r) => {
    if (!r.slots || typeof r.slots !== 'object' || Array.isArray(r.slots)) { r.slots = {}; changed = true; }
    const s = r.slots;
    if (!Array.isArray(s.refs)) {
      s.refs = s.ref ? [s.ref] : [];
      changed = true;
    }
    if (s.ref !== (s.refs[0] || null)) { s.ref = s.refs[0] || null; changed = true; }
    if (!Array.isArray(s.outputs)) {
      s.outputs = s.output ? [s.output] : [];
      changed = true;
    }
    if (s.output !== (s.outputs[0] || null)) { s.output = s.outputs[0] || null; changed = true; }
    if (s.product === undefined) { s.product = null; changed = true; }
    // 文本字段统一成字符串，坏数据（undefined / 数字 / null）导出或 diff 时不会再抛错
    ['pos', 'neg', 'paramsText', 'note'].forEach((k) => {
      if (typeof r[k] !== 'string') { r[k] = r[k] == null ? '' : String(r[k]); changed = true; }
    });
    if (!hasOwn(tpl.TOOLS, r.model)) { r.model = 'jimeng'; changed = true; }
    if (typeof r.extraText !== 'string') { r.extraText = r.extraText == null ? '' : String(r.extraText); changed = true; }
    if (!Array.isArray(r.extraFiles)) { r.extraFiles = []; changed = true; }
    // v0.4.2：来源链接（旧数据没有该字段补空串；非法值统一清洗成空串）
    const rSource = cleanSourceUrl(r.sourceUrl);
    if (typeof r.sourceUrl !== 'string' || r.sourceUrl !== rSource) { r.sourceUrl = rSource; changed = true; }
  });

  db.inbox.forEach((it) => {
    if (!Array.isArray(it.assetIds)) {
      it.assetIds = it.assetId ? [it.assetId] : [];
      changed = true;
    }
    if (it.assetId !== (it.assetIds[0] || null)) { it.assetId = it.assetIds[0] || null; changed = true; }
    if (!Array.isArray(it.outputIds)) { it.outputIds = []; changed = true; }
    if (!hasOwn(tpl.TOOLS, it.model)) { it.model = 'jimeng'; changed = true; }
    if (typeof it.raw !== 'string') { it.raw = it.raw == null ? '' : String(it.raw); changed = true; }
    if (typeof it.title !== 'string') { it.title = it.title == null ? '' : String(it.title); changed = true; }
    if (typeof it.neg !== 'string') { it.neg = it.neg == null ? '' : String(it.neg); changed = true; }
    if (typeof it.folder !== 'string' || !it.folder) { it.folder = '未分类'; changed = true; }
    if (typeof it.extraText !== 'string') { it.extraText = it.extraText == null ? '' : String(it.extraText); changed = true; }
    const itSource = cleanSourceUrl(it.sourceUrl);
    if (typeof it.sourceUrl !== 'string' || it.sourceUrl !== itSource) { it.sourceUrl = itSource; changed = true; }
    const itags = cleanTags(it.tags);
    if (!Array.isArray(it.tags) || itags.length !== it.tags.length || itags.some((t, i) => t !== it.tags[i])) { it.tags = itags; changed = true; }
    const ef = cleanExtraFiles(it.extraFiles);
    if (!Array.isArray(it.extraFiles) || ef.length !== it.extraFiles.length || ef.some((f, i) => {
      const o = it.extraFiles[i];
      return !o || f.id !== o.id || f.name !== o.name || f.ext !== o.ext || f.size !== o.size;
    })) { it.extraFiles = ef; changed = true; }
  });

  db.assets.forEach((a) => {
    // 缩略图文件若丢失（旧数据 / 生成失败），回落用原图，避免 publicDB 每次探测磁盘
    if (typeof a.file !== 'string') { a.file = a.file ? String(a.file) : ''; changed = true; }
    if (typeof a.thumb !== 'string') { a.thumb = a.thumb ? String(a.thumb) : ''; changed = true; }
    if (a.thumb && a.file && !fs.existsSync(a.thumb) && fs.existsSync(a.file)) {
      a.thumb = a.file;
      changed = true;
    }
  });
  return changed;
}

/** 旧版平铺素材（assets/<id>.png、assets/thumbs/<id>.jpg）迁移到分桶目录；只挪 userData/assets 内的文件，外部原处文件不动 */
function migrateAssetLayout() {
  if (!paths || !db || !Array.isArray(db.assets)) return false;
  let changed = false;
  const assetsRoot = path.resolve(paths.assets);
  const underAssets = (p) => {
    const rel = path.relative(assetsRoot, path.resolve(p));
    return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
  };
  const moveInto = (from, to) => {
    try {
      if (!from || !to) return false;
      const a = path.resolve(from), b = path.resolve(to);
      if (a === b || !underAssets(a)) return false;
      if (!fs.existsSync(a)) return false;
      fs.mkdirSync(path.dirname(b), { recursive: true });
      if (!fs.existsSync(b)) {
        try { fs.renameSync(a, b); }
        catch (_) { fs.copyFileSync(a, b); try { fs.unlinkSync(a); } catch (_) {} }
      } else {
        try { fs.unlinkSync(a); } catch (_) {} // 新位置已有同图，清掉旧副本
      }
      return true;
    } catch (_) { return false; }
  };
  db.assets.forEach((a) => {
    if (!a || typeof a.id !== 'string' || !a.id) return;
    const oldFile = typeof a.file === 'string' ? a.file : '';
    const oldThumb = typeof a.thumb === 'string' ? a.thumb : '';
    const ext = path.extname(oldFile || a.name || '') || '.png';
    const wantFile = assetFilePath(a.id, ext);
    const wantThumb = assetThumbPath(a.id);
    if (oldFile && path.resolve(oldFile) !== path.resolve(wantFile)) moveInto(oldFile, wantFile);
    const thumbWasFile = !!oldFile && !!oldThumb && path.resolve(oldThumb) === path.resolve(oldFile);
    if (!thumbWasFile && oldThumb && path.resolve(oldThumb) !== path.resolve(wantThumb)) moveInto(oldThumb, wantThumb);
    if (fs.existsSync(wantFile)) {
      if (a.file !== wantFile) { a.file = wantFile; changed = true; }
      let nextThumb = a.thumb;
      if (fs.existsSync(wantThumb)) nextThumb = wantThumb;
      else if (thumbWasFile) nextThumb = wantFile;
      if (a.thumb !== nextThumb) { a.thumb = nextThumb; changed = true; }
    } else if (oldThumb && fs.existsSync(wantThumb)) {
      // 极旧数据：file 路径失效但缩略图还在，至少把缩略图路径修到新位置
      if (a.thumb !== wantThumb) { a.thumb = wantThumb; changed = true; }
    }
  });
  return changed;
}

/** 种子素材补文件；返回是否改动（不写盘） */
function ensureSeedAssets() {
  if (!fs.existsSync(SEED_DIR)) return false;
  let changed = false;
  db.assets.forEach((a) => {
    const base = SEED_FILES[a.id];
    if (!base) return;
    const srcFile = path.join(SEED_DIR, base + '.png');
    const srcThumb = path.join(SEED_DIR, 'thumbs', base + '.jpg');
    const file = assetFilePath(a.id, '.png');
    const thumb = assetThumbPath(a.id);
    try {
      if (!fs.existsSync(file) && fs.existsSync(srcFile)) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.copyFileSync(srcFile, file);
        changed = true;
      }
      if (!fs.existsSync(thumb) && fs.existsSync(srcThumb)) {
        fs.mkdirSync(path.dirname(thumb), { recursive: true });
        fs.copyFileSync(srcThumb, thumb);
        changed = true;
      }
    } catch (_) { /* 单个种子文件失败不影响整体启动 */ }
    if (a.file !== file && fs.existsSync(file)) { a.file = file; changed = true; }
    if (a.thumb !== thumb && fs.existsSync(thumb)) { a.thumb = thumb; changed = true; }
  });
  return changed;
}

/** 原子写盘：写临时文件 → 同目录原子重命名覆盖；失败自动重试，仍失败就抛错（绝不再降级为截断式直写，
 *  否则目标文件可能被写坏一半，连旧内容都保不住；调用方会保留脏标记与旧索引，下次重试）
 *  临时文件名带 pid + 递增序号 + 随机串：避免不同写入（或上次崩溃残留的 .tmp）互相覆盖 */
let atomicTmpSeq = 0;
function writeFileAtomic(target, content) {
  const tmp = `${target}.${process.pid}.${++atomicTmpSeq}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    fs.writeFileSync(tmp, content, 'utf8');
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    throw e;
  }
  let lastErr = null;
  for (let i = 0; i < 3; i++) {
    try { fs.renameSync(tmp, target); return; } catch (e) { lastErr = e; /* 杀软/索引占用时重试 */ }
  }
  try { fs.unlinkSync(tmp); } catch (_) {}
  throw lastErr || new Error('atomic rename failed: ' + target);
}

/* ================= v0.3.0 库结构 v5：素材包文件夹 / 文件夹 ID 登记表 / 清单 / 回收站已删标记 ================= */
function markLineDirty(lineId) { if (typeof lineId === 'string' && lineId) dirtyPacks.add(lineId); }
function markTrashDirty(trashId) { if (typeof trashId === 'string' && trashId) dirtyTrash.add(trashId); }
/** 包目录名：正常 id 直接用；万一遇到奇怪 id 用哈希兜底，避免路径穿越 / 非法字符 */
function packDirOf(lineId) {
  const id = String(lineId || '');
  if (/^[A-Za-z0-9_-]{1,80}$/.test(id)) return id;
  return 'x_' + crypto.createHash('sha1').update(id).digest('hex').slice(0, 16);
}
function folderIdHash(name) {
  return 'f_' + crypto.createHash('sha1').update(String(name)).digest('hex').slice(0, 8);
}
/** 文件夹显示名 → 稳定 ID（「未分类」与空 = null）；新名字自动登记 */
function folderIdFor(name) {
  const n = normalizeFolder(name);
  if (!n || n === UNCLASSIFIED) return null;
  let f = folderReg.find((x) => x.name === n);
  if (!f) {
    let id = folderIdHash(n);
    let k = 1;
    while (folderReg.some((x) => x.id === id)) { k++; id = folderIdHash(n + '#' + k); }
    f = { id, name: n };
    folderReg.push(f);
  }
  return f.id;
}
function folderNameFor(id) {
  if (!id) return UNCLASSIFIED;
  const f = folderReg.find((x) => x.id === id);
  return f ? f.name : '';
}
/** 让登记表与当前文件夹名对齐：保留已有 ID（改名不换 ID），删掉不再存在的，补齐新出现的 */
function folderRegSync() {
  if (!db) return;
  const alive = [];
  const addAlive = (n) => {
    const x = normalizeFolder(n);
    if (x && x !== UNCLASSIFIED && !alive.includes(x)) alive.push(x);
  };
  (db.folders || []).forEach(addAlive);
  (db.lines || []).forEach((l) => { if (l) addAlive(l.folder); });
  (db.inbox || []).forEach((it) => { if (it && !it.done) addAlive(it.folder); });
  // 先按 id 去重、再按名字去重
  const seenId = new Set(), seenName = new Set(), kept = [];
  folderReg.forEach((f) => {
    if (!f || typeof f.id !== 'string' || !f.id || typeof f.name !== 'string') return;
    const name = normalizeFolder(f.name);
    if (!name || !alive.includes(name) || seenId.has(f.id) || seenName.has(name)) return;
    seenId.add(f.id); seenName.add(name);
    kept.push({ id: f.id, name });
  });
  folderReg = kept;
  alive.forEach((name) => {
    if (!seenName.has(name)) folderIdFor(name);
  });
}
/* -------- 素材包文档（pack.json 内容，也是单包自描述档案） -------- */
function roundAssetIdsOf(r) {
  const ids = [];
  const s = (r && r.slots) || {};
  const push = (id) => { if (id && !ids.includes(id)) ids.push(id); };
  (Array.isArray(s.outputs) ? s.outputs : []).forEach(push); push(s.output);
  push(s.product);
  (Array.isArray(s.refs) ? s.refs : []).forEach(push); push(s.ref);
  return ids;
}
function packAssetsOfRounds(rounds) {
  const ids = [];
  (rounds || []).forEach((r) => roundAssetIdsOf(r).forEach((id) => { if (!ids.includes(id)) ids.push(id); }));
  return ids;
}
function buildPackDoc(line, rounds, extra) {
  const src = Object.assign({}, line);
  delete src.folder;
  delete src.folderId;
  const rs = Array.isArray(rounds) ? rounds : [];
  const doc = {
    format: PACK_FORMAT, version: LIB_VERSION,
    id: line.id,
    title: typeof src.title === 'string' ? src.title : '',
    folderId: folderIdFor(line.folder),
    tags: Array.isArray(src.tags) ? src.tags.slice() : [],
    vars: src.vars && typeof src.vars === 'object' && !Array.isArray(src.vars) ? src.vars : {},
    starred: !!src.starred,
    uses: Number(src.uses) || 0,
    adopt: Number(src.adopt) || 0,
    rating: Number(src.rating) || 0,
    created_at: Number(src.created_at) || 0,
    updated_at: Number(src.updated_at) || 0,
    assets: packAssetsOfRounds(rs).filter((id) => !isSeedAsset(id)), // 包目录里实际带上的用户图（内置示例图双方自带，不入包）
    rounds: rs,
  };
  // 未知 / 旧字段原样保留，避免升级丢字段
  Object.keys(src).forEach((k) => { if (!(k in doc)) doc[k] = src[k]; });
  if (extra) Object.assign(doc, extra);
  return doc;
}
function buildTrashPackDoc(t) {
  return buildPackDoc(t.line, t.rounds || [], { trashId: t.id, deleted_at: t.deleted_at });
}
function indexLineSummary(line, doc) {
  return {
    id: line.id, title: doc.title, folderId: doc.folderId, tags: doc.tags.slice(),
    starred: doc.starred, uses: doc.uses, adopt: doc.adopt, rating: doc.rating,
    created_at: doc.created_at, updated_at: doc.updated_at,
    rounds: (doc.rounds || []).length, assets: (doc.assets || []).length,
  };
}
/** 把包用到的原图 / 缩略图镜像进包目录：同盘硬链接（不占双份空间），失败退化复制；多余链接顺手清掉 */
function syncPackImages(dir, assetIds) {
  const wanted = new Map(); // 'images'|'thumbs' → Map<文件名, 源路径>
  const wantImg = new Map(), wantTh = new Map();
  (Array.isArray(assetIds) ? assetIds : []).forEach((id) => {
    if (isSeedAsset(id)) return; // 内置示例图双方自带，不入包（与同步包一致）
    const a = getAssetRaw(id);
    if (!a || typeof a.file !== 'string' || !a.file) return;
    try {
      if (fs.existsSync(a.file)) wantImg.set(id + normExt(path.extname(a.file)), a.file);
      if (a.thumb && a.thumb !== a.file && fs.existsSync(a.thumb)) wantTh.set(id + '.jpg', a.thumb);
    } catch (_) {}
  });
  wanted.set('images', wantImg); wanted.set('thumbs', wantTh);
  wanted.forEach((want, sub) => {
    const sd = path.join(dir, sub);
    if (!want.size) {
      // v0.3.2 修复：原来用 rmdirSync，目录里若还留着已移除素材的旧图（非空）会删不掉而被静默忽略。
      // 这里只删包目录内部的 images / thumbs 子目录，路径由 writePackDir 固定，安全。
      try { if (fs.existsSync(sd)) fs.rmSync(sd, { recursive: true, force: true }); } catch (_) {}
      return;
    }
    fs.mkdirSync(sd, { recursive: true });
    want.forEach((src, name) => {
      const dst = path.join(sd, name);
      if (fs.existsSync(dst)) return;
      try { fs.linkSync(src, dst); } catch (_) {
        try { fs.copyFileSync(src, dst); } catch (_) {}
      }
    });
    try {
      fs.readdirSync(sd).forEach((name) => {
        if (want.has(name)) return;
        try { fs.unlinkSync(path.join(sd, name)); } catch (_) {}
      });
    } catch (_) {}
  });
}
function writePackDir(dir, doc) {
  fs.mkdirSync(dir, { recursive: true });
  writeFileAtomic(path.join(dir, 'pack.json'), JSON.stringify(doc));
  try { syncPackImages(dir, doc.assets || []); } catch (e) { console.warn('[pv] pack images sync failed:', e && e.message); }
}
function cleanupPackDirs(dir, keep) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
  ents.forEach((ent) => {
    if (!ent.isDirectory() || keep.has(ent.name)) return;
    try { fs.rmSync(path.join(dir, ent.name), { recursive: true, force: true }); } catch (_) {}
  });
}
function isIndexDoc(x) {
  return !!x && typeof x === 'object' && !Array.isArray(x) && x.format === INDEX_FORMAT && Array.isArray(x.lines);
}
function packDocToLine(pack, fallbackEntry) {
  const line = {};
  Object.keys(pack || {}).forEach((k) => {
    if (['format', 'version', 'folderId', 'rounds', 'assets', 'deleted_at', 'trashId'].includes(k)) return;
    line[k] = pack[k];
  });
  if (typeof line.id !== 'string' || !line.id) line.id = fallbackEntry && fallbackEntry.id;
  const fname = folderNameFor(pack && pack.folderId) || (fallbackEntry && folderNameFor(fallbackEntry.folderId));
  line.folder = fname || UNCLASSIFIED;
  if (typeof line.title !== 'string') line.title = line.title == null ? '' : String(line.title);
  if (!Array.isArray(line.tags)) line.tags = [];
  if (!line.vars || typeof line.vars !== 'object' || Array.isArray(line.vars)) line.vars = {};
  return line;
}
/** 读 v5 索引 + 各包 pack.json，还原成内存整库（对外接口 / 界面完全不变） */
function loadIndexDoc(idx) {
  folderReg = [];
  (Array.isArray(idx.folders) ? idx.folders : []).forEach((f) => {
    if (!f || typeof f.id !== 'string' || !f.id || typeof f.name !== 'string') return;
    const name = normalizeFolder(f.name);
    if (!name || name === UNCLASSIFIED) return;
    if (folderReg.some((x) => x.id === f.id || x.name === name)) return;
    folderReg.push({ id: f.id, name });
  });
  const dbx = {
    version: DB_VERSION,
    lines: [], rounds: [],
    assets: Array.isArray(idx.assets) ? idx.assets : [],
    inbox: Array.isArray(idx.inbox) ? idx.inbox : [],
    shares: Array.isArray(idx.shares) ? idx.shares : [],
    trash: [],
    tagIndex: Array.isArray(idx.tagIndex) ? idx.tagIndex.slice() : [],
    folders: folderReg.map((f) => f.name),
  };
  const usedRoundIds = new Set();
  (Array.isArray(idx.lines) ? idx.lines : []).forEach((e) => {
    if (!e || typeof e.id !== 'string' || !e.id) return;
    let pack = null;
    try {
      const pf = path.join(paths.packs, packDirOf(e.id), 'pack.json');
      pack = JSON.parse(fs.readFileSync(pf, 'utf8'));
    } catch (_) { pack = null; }
    let line, rounds = [];
    if (pack && pack.format === PACK_FORMAT && pack.id === e.id && Array.isArray(pack.rounds)) {
      line = packDocToLine(pack, e);
      rounds = pack.rounds;
    } else {
      // v0.5.0 包文件缺失 / 损坏：只用索引摘要兜底保住列表，绝不标记重写（不再拿空壳覆盖原包）
      damagedPacks.add(e.id);
      if (!damagedPackSummaries.has(e.id)) damagedPackSummaries.set(e.id, Object.assign({}, e));
      line = packDocToLine({
        id: e.id, title: e.title, folderId: e.folderId, tags: e.tags, vars: {},
        starred: e.starred, uses: e.uses, adopt: e.adopt, rating: e.rating,
        created_at: e.created_at, updated_at: e.updated_at,
      }, e);
    }
    dbx.lines.push(line);
    rounds.forEach((r) => {
      if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id || r.line_id !== line.id) return;
      if (usedRoundIds.has(r.id)) return;
      usedRoundIds.add(r.id);
      dbx.rounds.push(r);
    });
  });
  const trashIds = new Set();
  (Array.isArray(idx.trash) ? idx.trash : []).forEach((t) => {
    if (!t || typeof t.lineId !== 'string' || !t.lineId) return;
    let pack = null;
    try {
      const pf = path.join(paths.trashPacks, packDirOf(t.lineId), 'pack.json');
      pack = JSON.parse(fs.readFileSync(pf, 'utf8'));
    } catch (_) { pack = null; }
    if (!pack || pack.format !== PACK_FORMAT || !Array.isArray(pack.rounds)) {
      // 回收站包读不出：索引条目原样保留、包目录不清理，等用户/备份恢复
      damagedTrashRaw.push(Object.assign({}, t));
      return;
    }
    const line = packDocToLine(pack, { id: t.lineId });
    const item = {
      id: typeof t.id === 'string' && t.id ? t.id : ('t_' + t.lineId),
      deleted_at: Number(t.deleted_at) || Number(pack.deleted_at) || 0,
      line, rounds: pack.rounds.filter((r) => r && typeof r === 'object' && typeof r.id === 'string' && r.id),
      shares: Array.isArray(t.shares) ? t.shares : [],
    };
    if (!trashIds.has(item.id)) { trashIds.add(item.id); dbx.trash.push(item); }
  });
  return dbx;
}

function persist() {
  if (!db || !paths) return { ok: false, error: '数据库尚未初始化', failedPacks: [], failedTrash: [], damaged: [], seq: persistSeq };
  folderRegSync();
  const indexLines = [];
  const activeDirs = new Set();
  const failedPacks = new Set();
  const skippedDamaged = [];
  // v0.3.7 性能：先把轮次按主线分组一次（O(n log n)），避免每条主线都全表 filter + sort（O(n²)）
  const roundsByLine = new Map();
  db.rounds.forEach((r) => {
    if (!r || typeof r.line_id !== 'string' || !r.line_id) return;
    let arr = roundsByLine.get(r.line_id);
    if (!arr) { arr = []; roundsByLine.set(r.line_id, arr); }
    arr.push(r);
  });
  roundsByLine.forEach((arr) => { if (arr.length > 1) arr.sort((a, b) => a.n - b.n); });
  db.lines.forEach((line) => {
    if (!line || typeof line.id !== 'string' || !line.id) return;
    const dirName = packDirOf(line.id);
    activeDirs.add(dirName);
    if (damagedPacks.has(line.id)) {
      // 损坏/缺失的包：不重写 pack.json，索引里沿用原摘要，等文件修复或从备份恢复
      skippedDamaged.push(line.id);
      const old = damagedPackSummaries.get(line.id);
      if (old) indexLines.push(Object.assign({}, old));
      return;
    }
    const doc = buildPackDoc(line, roundsByLine.get(line.id) || []);
    indexLines.push(indexLineSummary(line, doc));
    if (dirtyAllPacks || dirtyPacks.has(line.id)) {
      try {
        writePackDir(path.join(paths.packs, dirName), doc);
      } catch (e) {
        console.error('[pv] pack write failed', line.id, e && e.message);
        failedPacks.add(line.id);
      }
    }
  });
  const trashIndex = [];
  const trashDirs = new Set();
  const failedTrash = new Set();
  db.trash.forEach((t) => {
    if (!t || !t.line || typeof t.line.id !== 'string' || !t.line.id) return;
    const dirName = packDirOf(t.line.id);
    trashDirs.add(dirName);
    trashIndex.push({ id: t.id, lineId: t.line.id, deleted_at: t.deleted_at, shares: Array.isArray(t.shares) ? t.shares : [] });
    if (dirtyAllTrash || dirtyTrash.has(t.id)) {
      try {
        writePackDir(path.join(paths.trashPacks, dirName), buildTrashPackDoc(t));
      } catch (e) {
        console.error('[pv] trash pack write failed', t.id, e && e.message);
        failedTrash.add(t.id);
      }
    }
  });
  // 读不出的回收站条目在索引里原样保留（不能让其它写入顺手把它们从总账里抹掉）
  damagedTrashRaw.forEach((t) => { if (!trashIndex.some((x) => x.id === t.id)) trashIndex.push(Object.assign({}, t)); });
  // 这些条目的包目录同样不能被 cleanupPackDirs 当成「没人要的孤儿」删掉
  damagedTrashRaw.forEach((t) => { if (t && typeof t.lineId === 'string' && t.lineId) trashDirs.add(packDirOf(t.lineId)); });
  // 1) 包里只留自己的东西：索引（总账）最后写；索引是瘦身版，不含 rounds / 正文
  // v0.5.0：任何包没写成功 → 不写索引、不写清单、不清理目录、不清脏标记（下次写操作重试）。
  const bumpAndSave = (result) => {
    persistSeq++;
    lastPersistResult = Object.assign({ seq: persistSeq }, result);
    return lastPersistResult;
  };
  if (failedPacks.size || failedTrash.size) {
    failedPacks.forEach((id) => dirtyPacks.add(id));
    failedTrash.forEach((id) => dirtyTrash.add(id));
    const error = '素材包写入失败，索引未更新（改动仍在内存，稍后会重试）';
    console.error('[pv] persist aborted: pack write failed', Array.from(failedPacks), Array.from(failedTrash));
    return bumpAndSave({ ok: false, error, failedPacks: Array.from(failedPacks), failedTrash: Array.from(failedTrash), damaged: skippedDamaged.slice() });
  }
  const idx = {
    format: INDEX_FORMAT, version: DB_VERSION, updatedAt: now(),
    folders: folderReg.map((f) => ({ id: f.id, name: f.name })),
    tagIndex: Array.isArray(db.tagIndex) ? db.tagIndex.slice() : [],
    lines: indexLines,
    assets: db.assets,
    inbox: db.inbox,
    shares: db.shares,
    trash: trashIndex,
  };
  try {
    writeFileAtomic(paths.db, JSON.stringify(idx));
  } catch (e) {
    const error = '索引文件写入失败：' + ((e && e.message) || e);
    console.error('[pv] persist failed: index write', e && e.message);
    return bumpAndSave({ ok: false, error, failedPacks: [], failedTrash: [], damaged: skippedDamaged.slice() });
  }
  // v0.3.11 数据保险：每次写盘后检查一次每日快照（当天已有则只做「保留最近 7 份」的清理，读一个 7 行的小目录，开销可忽略）
  try { dailyBackup(); } catch (_) {}
  // 2) 轻量清单：给同步 / 工具快速看每个包有没有变
  const manifest = {
    format: MANIFEST_FORMAT, version: LIB_VERSION, updatedAt: idx.updatedAt,
    folders: idx.folders,
    packs: indexLines.map((e) => ({
      id: e.id, title: e.title, folderId: e.folderId, updatedAt: e.updated_at,
      rounds: e.rounds, assets: e.assets, pack: 'packs/' + packDirOf(e.id) + '/pack.json',
    })),
    trash: trashIndex.map((t) => ({ lineId: t.lineId, deletedAt: t.deleted_at, pack: 'trash/' + packDirOf(t.lineId) + '/pack.json' })),
  };
  const mj = JSON.stringify(manifest);
  if (mj !== manifestCache) {
    try { writeFileAtomic(paths.manifest, mj); manifestCache = mj; } catch (_) {}
  }
  // 3) 清理：仅当索引已成功落盘才清理；删掉的包 / 已恢复的回收站包 / 彻底删除的回收站包，对应目录一并移除
  cleanupPackDirs(paths.packs, activeDirs);
  cleanupPackDirs(paths.trashPacks, trashDirs);
  // 成功的清掉脏标记；损坏的包保留脏标记（等修复后重写）
  dirtyPacks.clear();
  skippedDamaged.forEach((id) => dirtyPacks.add(id));
  dirtyAllPacks = false;
  dirtyTrash.clear();
  damagedTrashRaw.forEach((t) => { if (t && t.id) dirtyTrash.add(t.id); });
  dirtyAllTrash = false;
  return bumpAndSave({ ok: true, error: '', failedPacks: [], failedTrash: [], damaged: skippedDamaged.slice() });
}

/* ---------------- 种子数据 ---------------- */
function deriveAr(paramsText) {
  const m = String(paramsText || '').match(/--ar\s+([\d:]+)/) || String(paramsText || '').match(/比例\s*[:：]?\s*([\d:]+)/);
  return m ? m[1] : '3:4';
}

function buildSeed() {
  const t = now();
  const assets = Object.keys(SEED_FILES).map((id) => ({
    id, name: SEED_FILES[id] + '.png', file: '', thumb: '', w: 1728, h: 2368, source: 'seed', created_at: t,
  }));

  const seedLines = [
    {
      id: 'l_kettle', title: '不锈钢电水壶 · 暖光厨房', folder: '家电 · 主图',
      tags: ['不锈钢质感', '暖光', '高转化'], starred: true, uses: 12, adopt: 83, rating: 4.8,
      vars: { '产品': '不锈钢电水壶 1.7L', '台面': '浅色岩板台面', '光感': '清晨侧逆暖光' },
      rounds: [
        {
          model: 'mj', note: '首版：白底初稿，氛围偏弱', seed: 2777, daysAgo: 12, verdict: 'down',
          paramsText: '--ar 3:4 --v 6.1 --seed 2777 --no text, watermark',
          pos: '{{产品}} 置于 {{台面}}，{{光感}}，不锈钢电水壶，产品图',
          neg: '水印，文字，变形',
          slots: { ref: null, product: null, output: 'a_kettle_v1' },
        },
        {
          model: 'mj', note: '改侧逆光、加蒸汽、强调拉丝质感', seed: 2841, daysAgo: 2, status: 'final', verdict: 'up',
          paramsText: '--ar 3:4 --stylize 250 --v 7 --seed 2841 --no text, watermark',
          pos: '{{产品}} 置于 {{台面}} 上，{{光感}}，不锈钢机身呈现细腻拉丝纹理与高光过渡，壶嘴有轻微蒸汽，浅景深，商业产品摄影，8k，极致细节',
          neg: '塑料感，变形，文字，水印，杂乱背景，过曝，低清晰度',
          slots: { ref: null, product: null, output: 'a_kettle_v2' },
        },
      ],
    },
    {
      id: 'l_airfryer', title: '空气炸锅 · 墨绿静物', folder: '家电 · 主图',
      tags: ['暗调', '哑光黑', '场景感'], starred: false, uses: 9, adopt: 78, rating: 4.6,
      vars: { '产品': '哑光黑空气炸锅 5L', '台面': '胡桃木台面', '光感': '左侧暖色轮廓光' },
      rounds: [
        {
          model: 'jimeng', note: '首版：正面平视，光线偏平', seed: 8801, daysAgo: 11,
          paramsText: '比例 3:4 · 精细度 中 · 风格强度 低 · seed 8801',
          pos: '{{产品}} 放在 {{台面}}，{{光感}}，空气炸锅，墨绿背景，静物摄影',
          neg: '过曝，文字，水印，畸变',
          slots: { ref: null, product: null, output: null },
        },
        {
          model: 'jimeng', note: '压暗背景、抽屉半开露出薯条、加高级质感', seed: 8842, daysAgo: 2, status: 'final', verdict: 'up',
          paramsText: '比例 3:4 · 精细度 高 · 风格强度 中 · seed 8842',
          pos: '{{产品}} 静置于 {{台面}}，{{光感}}，哑光黑机身，墨绿色背景，抽屉半开露出金黄薯条一角，商业静物摄影，高级质感，细节锐利',
          neg: '过曝，塑料反光，文字，logo，水印，脏污，畸变',
          slots: { ref: null, product: null, output: 'a_airfryer' },
        },
      ],
    },
    {
      id: 'l_coffee', title: '意式咖啡机 · 晨光吧台', folder: '家电 · 主图',
      tags: ['奶油风', '暖光', '高转化'], starred: false, uses: 6, adopt: 67, rating: 4.5,
      vars: { '产品': '意式半自动咖啡机', '台面': '米白石材吧台', '光感': '右侧清晨柔光' },
      rounds: [
        {
          model: 'gpt', note: '首版：机位偏低，杯体偏小', seed: 7640, daysAgo: 8,
          paramsText: '比例 3:4 · seed 7640',
          pos: '{{产品}} 置于 {{台面}}，{{光感}}，奶油色墙面，咖啡流入白瓷杯，产品摄影',
          neg: '杂乱，过曝，文字，水印，变形',
          slots: { ref: null, product: null, output: null },
        },
        {
          model: 'gpt', note: '换 35mm 机位，奶油色墙面更干净', seed: 7719, daysAgo: 3, status: 'final', verdict: 'up',
          paramsText: '比例 3:4 · seed 7719',
          pos: '{{产品}} 置于 {{台面}}，{{光感}}，奶油色墙面，机身金属与哑光黑拼接，浓缩咖啡流入白瓷杯，蒸汽轻盈，浅景深，杂志感产品摄影',
          neg: '杂乱，过曝，文字，水印，多余手指，变形',
          slots: { ref: null, product: null, output: 'a_coffee' },
        },
      ],
    },
    {
      id: 'l_lamp', title: '氛围台灯 · 深夜书房', folder: '家电 · 场景图',
      tags: ['暗调', '暖光', '高转化'], starred: true, uses: 15, adopt: 88, rating: 4.9,
      vars: { '产品': '胡桃木底座氛围台灯', '台面': '深色实木书桌', '光感': '2700K 暖黄灯晕' },
      rounds: [
        {
          model: 'jimeng', note: '首版：纯暗背景，仅台灯发光', seed: 8960, daysAgo: 7,
          paramsText: '比例 3:4 · 精细度 中 · 风格强度 中 · seed 8960',
          pos: '{{产品}} 在 {{台面}} 上点亮，{{光感}}，深夜书房，暖黄光晕，场景摄影',
          neg: '过曝，死黑，文字，水印',
          slots: { ref: null, product: null, output: null },
        },
        {
          model: 'jimeng', note: '光晕收敛，桌面加书与瓷杯，氛围更聚焦', seed: 9017, daysAgo: 1, status: 'final', verdict: 'up',
          paramsText: '比例 3:4 · 精细度 高 · 风格强度 高 · seed 9017',
          pos: '{{产品}} 在 {{台面}} 上点亮，{{光感}}，深夜书房，暖黄光晕铺开，桌面有书与瓷杯，静谧氛围，电影感布光，商业场景摄影',
          neg: '过曝，死黑，文字，水印，杂乱，畸变',
          slots: { ref: null, product: null, output: 'a_lamp' },
        },
      ],
    },
    {
      id: 'l_blender', title: '破壁料理机 · 冷调玻璃感', folder: '小家电 · 白底',
      tags: ['冷调', '通透感'], starred: false, uses: 2, adopt: 50, rating: 3.9,
      vars: { '产品': '破壁料理机 1.5L', '台面': '冷白岩板台面', '光感': '左侧冷调柔光' },
      rounds: [
        {
          model: 'liblib', note: '首版草稿：冷调玻璃质感，待定风格', seed: 5510, daysAgo: 1,
          paramsText: 'steps 32 · CFG 6.5 · sampler DPM++ 2M Karras · 1536×2048 · seed 5510',
          pos: '{{产品}} 置于 {{台面}}，{{光感}}，冷调灰蓝背景，透明杯体折射，橙黄色果汁，杯壁凝露，清爽通透，商业产品摄影',
          neg: '指纹，气泡，文字，水印，过暗，变形',
          slots: { ref: null, product: null, output: 'a_blender' },
        },
      ],
    },
  ];

  const lines = [];
  const rounds = [];
  seedLines.forEach((L) => {
    const { rounds: rs, ...lineRest } = L;
    lines.push({ ...lineRest, created_at: t, updated_at: t });
    let prev = null;
    rs.forEach((r, idx) => {
      const n = idx + 1;
      const slot = { ref: r.slots.ref || null, product: r.slots.product || null, output: r.slots.output || null };
      const round = {
        id: `r_${L.id}_${n}`, line_id: L.id, n, parent_id: prev ? prev.id : null,
        kind: 'base', status: r.status || 'draft', verdict: r.verdict || null,
        model: r.model, paramsText: r.paramsText, seed: r.seed, ar: deriveAr(r.paramsText),
        note: r.note, pos: r.pos, neg: r.neg,
        slots: {
          ref: slot.ref, refs: slot.ref ? [slot.ref] : [],
          product: slot.product,
          output: slot.output, outputs: slot.output ? [slot.output] : [],
        },
        created_at: t - r.daysAgo * DAY, diff: null,
      };
      if (prev) round.diff = diff.computeDiff(prev, round);
      rounds.push(round);
      prev = round;
    });
  });

  const inbox = [
    {
      id: 'ib_seed_1', title: '复古烤面包机 · 陶土色',
      raw: '{{产品}} 置于 {{台面}}，{{光感}}，陶土色背景，两片吐司刚好弹出，复古铬合金质感，暖调生活场景，商业产品摄影，细节丰富',
      neg: '过曝，文字，水印，杂乱，变形，低清晰度',
      model: 'mj', folder: '家电 · 场景图', assetIds: [], assetId: null, outputIds: [], createdAt: t - 3 * 3600000, done: false,
    },
    {
      id: 'ib_seed_2', title: '手持挂烫机 · 白底主图',
      raw: '{{产品}} 平铺于纯白背景，柔和顶光，金属面板高光克制，蒸汽轻盈，电商白底主图，干净通透，细节锐利',
      neg: '阴影过重，水印，文字，变形',
      model: 'jimeng', folder: '小家电 · 白底', assetIds: [], assetId: null, outputIds: [], createdAt: t - 26 * 3600000, done: false,
    },
  ];

  return { version: DB_VERSION, lines, rounds, assets, inbox, shares: [], trash: [], folders: DEFAULT_FOLDERS.slice() };
}

/* ---------------- 对外：读取 ---------------- */
function fileUrl(p) {
  try { return p ? pathToFileURL(p).href : ''; } catch (_) { return ''; }
}

function publicDB() {
  return {
    lines: db.lines,
    rounds: db.rounds,
    inbox: db.inbox.filter((i) => !i.done),
    assets: db.assets.map((a) => ({
      id: a.id, name: a.name, w: a.w, h: a.h, source: a.source,
      created_at: a.created_at || 0,
      url: fileUrl(a.file),
      thumbUrl: fileUrl(a.thumb || a.file),
    })),
    shares: db.shares.map((s) => ({ token: s.token, roundId: s.roundId, title: s.snapshot.title, createdAt: s.createdAt })),
    trash: db.trash.map((t) => ({ id: t.id, deleted_at: t.deleted_at, line: t.line, rounds: t.rounds || [] })),
    folders: (db.folders || []).slice(),
    tagIndex: (db.tagIndex || []).slice(),
    paths: { root: paths.root, exports: paths.exports, backup: paths.backup },
    notice: startupNotice ? Object.assign({}, startupNotice) : null,
  };
}

function getAssetRaw(id) {
  if (!id) return null;
  return assetCache().byId.get(id) || null;
}
/**
 * v0.2.24 素材索引缓存：同一份 assets 数组（引用 + 长度不变）只构建一次 Set / id 表 / hash 表。
 * 导入 / 改轮次槽位时每次都要判断「图在不在库里」，原来每次都整张表重建（或线性 find）。
 * 素材数组只有 push（长度变）、原位替换同 id 记录、或整体换新数组三种改法，按引用 + 长度失效是安全的。
 */
let assetSetCache = { arr: null, len: -1, set: null, byId: null, byHash: null };
function assetCache() {
  const arr = db.assets;
  if (assetSetCache.arr !== arr || assetSetCache.len !== arr.length) {
    const set = new Set(), byId = new Map(), byHash = new Map();
    arr.forEach((a) => {
      if (!a) return;
      if (a.id != null) set.add(a.id);
      if (typeof a.id === 'string' && !byId.has(a.id)) byId.set(a.id, a);
      if (typeof a.hash === 'string' && a.hash && !byHash.has(a.hash)) byHash.set(a.hash, a);
    });
    assetSetCache = { arr, len: arr.length, set, byId, byHash };
  }
  return assetSetCache;
}
function assetIdSet() { return assetCache().set; }
function getRound(id) { return db.rounds.find((r) => r.id === id) || null; }
function getLine(id) { return db.lines.find((l) => l.id === id) || null; }
function lineRounds(lineId) {
  return db.rounds.filter((r) => r.line_id === lineId).sort((a, b) => a.n - b.n);
}
function inboxPending() { return db.inbox.filter((i) => !i.done).length; }
function touchLine(lineId) {
  const line = getLine(lineId);
  if (line) line.updated_at = now();
}

/* ---------------- 素材入库（复制进库） ---------------- */
function makeThumb(file, thumbPath) {
  try {
    const img = nativeImage.createFromPath(file);
    if (img.isEmpty()) return null;
    const size = img.getSize();
    const t = img.resize({ width: Math.min(640, size.width), quality: 'good' });
    fs.mkdirSync(path.dirname(thumbPath), { recursive: true });
    fs.writeFileSync(thumbPath, t.toJPEG(84));
    return size;
  } catch (_) { return null; }
}

/**
 * 统一入库：直接从内存 Buffer 落盘（导入文件与剪贴板共用），同 hash 自动去重。
 * 返回 { asset, isNew }；不写 data.json（由调用方批量结束后统一 persist）
 */
function storeBuffer(buf, ext, name) {
  if (!buf || !buf.length || buf.length > MAX_ASSET_BYTES) return null; // 统一入口兜底上限（同步包里的图也走这里）
  const cleanExt = normExt(ext);
  const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
  const id = 'a_' + hash;
  const exist = assetCache().byHash.get(hash) || null;

  if (exist && fs.existsSync(exist.file)) {
    // 原图还在；缩略图若缺失顺手补一张
    const th = assetThumbPath(id);
    if (!exist.thumb || !fs.existsSync(exist.thumb)) {
      const size = makeThumb(exist.file, th);
      if (size && fs.existsSync(th)) {
        exist.thumb = th;
        persist(); // 缩略图路径变了要落盘；素材本身早已存在，仍按非新增返回
      }
    }
    return { asset: exist, isNew: false };
  }

  const file = assetFilePath(id, cleanExt);
  const thumb = assetThumbPath(id);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(path.dirname(thumb), { recursive: true });
  writeFileAtomic(file, buf); // 原子写入 + 改名重试：避免杀软/索引占用时落下半截图片
  const size = makeThumb(file, thumb) || { width: 0, height: 0 };
  const hasThumb = fs.existsSync(thumb);
  const asset = {
    id, name: name || (exist && exist.name) || ('image' + cleanExt), file,
    thumb: hasThumb ? thumb : file, hash,
    w: size.width || (exist && exist.w) || 0, h: size.height || (exist && exist.h) || 0,
    source: (exist && exist.source) || 'import',
    created_at: (exist && exist.created_at) || now(), deleted_at: null,
  };
  const idx = db.assets.findIndex((a) => a.id === id);
  if (idx >= 0) db.assets[idx] = asset; else db.assets.push(asset);
  return { asset, isNew: true };
}

function importAsset(srcPath, name) {
  try {
    const st = fs.statSync(srcPath);
    if (!st.isFile() || st.size <= 0 || st.size > MAX_ASSET_BYTES) return null;
    const buf = fs.readFileSync(srcPath);
    const ext = path.extname(srcPath) || '.png';
    const r = storeBuffer(buf, ext, name || path.basename(srcPath));
    if (!r) return null;
    if (r.isNew) persist();
    return r.asset;
  } catch (_) { return null; }
}

/**
 * 批量导入：逐张容错（坏文件 / 超大文件 / 非文件跳过），全部结束后只写盘一次。
 * limit：最多导入几张（图片池剩余格数）；超出的文件直接跳过、不复制进库，避免留下无引用的孤儿素材
 */
function importAssets(srcPaths, limit) {
  const list = Array.isArray(srcPaths) ? srcPaths : [];
  const cap = limit == null ? Infinity : Math.max(0, Math.min(64, Math.floor(Number(limit)) || 0));
  const assets = [];
  let failed = 0;
  let skipped = 0;
  for (const fp of list) {
    if (assets.length >= cap) { skipped++; continue; }
    try {
      const st = fs.statSync(fp);
      if (!st.isFile() || st.size <= 0 || st.size > MAX_ASSET_BYTES) { failed++; continue; }
      const buf = fs.readFileSync(fp);
      if (!buf.length) { failed++; continue; }
      const ext = path.extname(fp) || '.png';
      const r = storeBuffer(buf, ext, path.basename(fp));
      if (r) assets.push(r.asset); else failed++;
    } catch (_) { failed++; }
  }
  if (assets.length) persist();
  return { assets, failed, skipped };
}

/**
 * 把系统剪贴板里的图片存进素材库。
 * v0.3.11 适配 Electron 45：clipboard.readImage() 已移除，cliboard.read() 返回 ClipboardItem[]（每个条目用 getType(mime) 取 Blob）；
 * 旧版 Electron（有 readImage）仍走旧路径，两边都兼容。改成了 async，调用方（main.js 的 IPC handle）需要 await。
 */
async function importClipboardImage() {
  try {
    let png = null;
    if (typeof clipboard.read === 'function') {
      const items = (await clipboard.read()) || [];
      for (const it of items) {
        const types = (it && it.types) || [];
        const mime = types.find((t) => /^image\/png$/i.test(t)) || types.find((t) => /^image\//i.test(t));
        if (!mime) continue;
        const blob = await it.getType(mime);
        if (!blob) continue;
        if (/^image\/png$/i.test(mime)) {
          png = Buffer.from(await blob.arrayBuffer());
        } else {
          const img = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()));
          if (img && !img.isEmpty()) png = img.toPNG();
        }
        if (png && png.length) break;
      }
    } else if (typeof clipboard.readImage === 'function') {
      const img = clipboard.readImage();
      if (img && !img.isEmpty()) png = img.toPNG();
    }
    if (!png || !png.length || png.length > MAX_ASSET_BYTES) return null;
    const r = storeBuffer(png, '.png', '剪贴板图片.png');
    if (!r) return null;
    if (r.isNew) persist();
    return r.asset;
  } catch (_) { return null; }
}

function dataUrlToImage(dataUrl) {
  const m = /^data:image\/(png|jpe?g|webp|gif|bmp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(dataUrl || ''));
  if (!m) return null;
  const mime = m[1].toLowerCase();
  const ext = mime === 'jpeg' || mime === 'jpg' ? '.jpg' : '.' + mime;
  let buf;
  try { buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64'); } catch (_) { return null; }
  if (!buf || !buf.length || buf.length > MAX_ASSET_BYTES) return null;
  return { buf, ext };
}

/**
 * v0.4.5 分组收集「录入词库」：把盒子池里暂存的剪贴板图片（dataURL）批量存进素材库。
 * 顺序与输入一一对应，失败位置返回 null（调用方按顺序拆到成品图池 / 附图片池）；同 hash 自动复用已有素材。
 * 只写一次 data.json；不直接写暂存 / 轮次，真正入库仍由快速捕获的「存入 Inbox」完成。
 */
function importImageDataUrls(list) {
  // v0.4.6 图片池自动扩容后最多 64 + 64 = 128 张（每池 8 行 64 格）
  const arr = Array.isArray(list) ? list.slice(0, MAX_INBOX_OUT + MAX_INBOX_POOL) : [];
  const ids = [];
  let failed = 0, changed = false;
  arr.forEach((du, i) => {
    const p = dataUrlToImage(du);
    if (!p) { ids.push(null); failed++; return; }
    try {
      const r = storeBuffer(p.buf, p.ext, `分组收集-${i + 1}${p.ext}`);
      if (!r || !r.asset) { ids.push(null); failed++; return; }
      ids.push(r.asset.id);
      if (r.isNew) changed = true;
    } catch (_) { ids.push(null); failed++; }
  });
  if (changed) persist();
  return { ids, failed };
}

/* ---------------- Inbox ---------------- */
function extractVars(text) {
  const out = {};
  String(text || '').replace(/\{\{\s*([^}]+?)\s*\}\}/g, (m, n) => {
    if (isSafeKey(n) && !hasOwn(out, n)) out[n] = '';
    return m;
  });
  return out;
}

/** 把提示词里出现的新变量登记到主线（只在 line.vars 里补空值，不覆盖已填内容） */
function registerLineVars(line, ...texts) {
  if (!line) return;
  if (!line.vars || typeof line.vars !== 'object' || Array.isArray(line.vars)) line.vars = {};
  texts.forEach((t) => {
    Object.keys(extractVars(t)).forEach((k) => {
      if (!hasOwn(line.vars, k)) line.vars[k] = '';
    });
  });
}

function defaultParams(model, seed) {
  switch (model) {
    case 'mj': return `--ar 3:4 --stylize 200 --v 7 --seed ${seed} --no text, watermark`;
    case 'jimeng': return `比例 3:4 · 精细度 中 · 风格强度 中 · seed ${seed}`;
    case 'liblib':
    case 'sd': return `steps 28 · CFG 7 · sampler DPM++ 2M Karras · 768×1024 · seed ${seed}`;
    case 'comfyui': return `steps 24 · CFG 7 · sampler euler · 768×1024 · seed ${seed}`;
    default: return `比例 3:4 · seed ${seed}`;
  }
}

/** 清洗去重：只保留库里存在、未重复的 id，最多 max 张 */
function cleanIds(ids, max, assetSet) {
  const out = [];
  (Array.isArray(ids) ? ids : []).forEach((id) => {
    if (!id || out.includes(id) || !assetSet.has(id)) return;
    if (out.length < max) out.push(id);
  });
  return out;
}

function addInbox(p) {
  if (!p || typeof p !== 'object') return publicDB();
  const raw = String(p.pos == null ? '' : p.pos).trim();
  if (!raw) return publicDB();
  const assetSet = assetIdSet();
  const ids = cleanIds(Array.isArray(p.assetIds) ? p.assetIds : (p.assetId ? [p.assetId] : []), MAX_INBOX_POOL, assetSet);
  const outIds = cleanIds(p.outputIds, MAX_INBOX_OUT, assetSet);
  db.inbox.unshift({
    id: uid('ib'), title: String(p.title == null ? '' : p.title).trim(), raw,
    neg: String(p.neg == null ? '' : p.neg).trim(),
    model: safeModel(p.model, 'jimeng'), folder: String(p.folder == null ? '' : p.folder).trim() || '未分类',
    assetIds: ids, assetId: ids[0] || null,
    outputIds: outIds, tags: cleanTags(p.tags),
    extraText: cleanExtraText(p.extraText), extraFiles: cleanExtraFiles(p.extraFiles),
    sourceUrl: cleanSourceUrl(p.sourceUrl),
    createdAt: now(), done: false,
  });
  persist();
  return publicDB();
}

function inboxRemove(id) {
  const it = db.inbox.find((i) => i.id === id && !i.done);
  if (!it) return publicDB();
  it.done = true;
  it.removed = true;
  persist();
  cleanupOrphanFiles(); // 移除暂存后，它带的补充文件副本若无其他引用就清理掉
  return publicDB();
}

// 编辑一条待处理的暂存（不改 id / createdAt，不重复新增）；图片池重新按上限与素材库校验过滤
function updateInbox(id, p) {
  const it = db.inbox.find((i) => i.id === id && !i.done);
  if (!it || !p) return publicDB();
  const raw = String(p.pos != null ? p.pos : it.raw || '').trim();
  if (!raw) return publicDB();
  const assetSet = assetIdSet();
  const ids = cleanIds(Array.isArray(p.assetIds) ? p.assetIds : (p.assetId ? [p.assetId] : []), MAX_INBOX_POOL, assetSet);
  const outIds = cleanIds(p.outputIds, MAX_INBOX_OUT, assetSet);
  it.title = String(p.title != null ? p.title : it.title || '').trim();
  it.raw = raw;
  it.neg = String(p.neg != null ? p.neg : it.neg || '').trim();
  it.model = safeModel(p.model, safeModel(it.model, 'jimeng'));
  it.folder = String(p.folder != null ? p.folder : it.folder || '').trim() || '未分类';
  it.assetIds = ids;
  it.assetId = ids[0] || null;
  it.outputIds = outIds;
  it.tags = p.tags != null ? cleanTags(p.tags) : cleanTags(it.tags || []);
  it.extraText = p.extraText != null ? cleanExtraText(p.extraText) : cleanExtraText(it.extraText || '');
  it.extraFiles = p.extraFiles != null ? cleanExtraFiles(p.extraFiles) : cleanExtraFiles(it.extraFiles || []);
  it.sourceUrl = p.sourceUrl != null ? cleanSourceUrl(p.sourceUrl) : cleanSourceUrl(it.sourceUrl || '');
  it.updatedAt = now();
  persist();
  return publicDB();
}

/* ---------------- v0.2.22 标签规则 + 文件夹 / 标签 / 标题管理 ---------------- */
function normLabel(v) {
  return String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function normalizeFolder(v) { return normLabel(v); }
function cleanTagName(v) {
  return normLabel(String(v == null ? '' : v).replace(/^[#＃]+/, ''));
}
const hasWordChar = (s) => /[A-Za-z0-9\u3400-\u9fff\uf900-\ufaff]/.test(s);
function folderNameError(n) {
  if (!n) return '名称不能为空';
  if (Array.from(n).length > MAX_FOLDER_LEN) return `名称最多 ${MAX_FOLDER_LEN} 个字`;
  if (!hasWordChar(n)) return '名称里至少要有一个文字或数字';
  if (n === UNCLASSIFIED) return '「未分类」是系统保留名，不能使用';
  return '';
}
function tagNameError(n) {
  if (!n) return '标签不能为空';
  if (Array.from(n).length > MAX_TAG_LEN) return `标签最多 ${MAX_TAG_LEN} 个字`;
  if (!hasWordChar(n)) return '标签里至少要有一个文字或数字';
  return '';
}
/* v0.3.10 标签清洗去重：非法名（空 / 超 8 字 / 无文字数字）直接丢弃，重复只留一个 */
function cleanTags(list) {
  const out = [];
  const seen = new Set();
  (Array.isArray(list) ? list : []).forEach((t) => {
    const n = cleanTagName(t);
    if (!n || seen.has(n) || tagNameError(n)) return;
    seen.add(n);
    out.push(n);
  });
  return out;
}
/* v0.3.6 标签索引池（左侧「标签」区）：保存时把标签并进池——已有同名的不重复添加，没有的追加；返回池里采用的写法 */
function poolAddTag(name) {
  const n = cleanTagName(name);
  if (!n) return '';
  if (!Array.isArray(db.tagIndex)) db.tagIndex = [];
  if (!db.tagIndex.includes(n)) db.tagIndex.push(n);
  return n;
}
function poolAddTags(list) {
  let changed = false;
  if (!Array.isArray(db.tagIndex)) db.tagIndex = [];
  const items = Array.isArray(list) ? list : [];
  if (!items.length) return false;
  // v0.3.7 性能：用 Set 做存在性判断，批量保存标签时从 O(n²) 降到 O(n)
  const have = new Set(db.tagIndex);
  items.forEach((t) => {
    const n = cleanTagName(t);
    if (!n) return;
    if (!have.has(n)) { have.add(n); db.tagIndex.push(n); changed = true; }
  });
  return changed;
}
function poolDropTag(name) {
  const n = cleanTagName(name);
  if (!n || !Array.isArray(db.tagIndex)) return false;
  const next = db.tagIndex.filter((t) => t !== n);
  if (next.length === db.tagIndex.length) return false;
  db.tagIndex = next;
  return true;
}
/** 自动打标签（v0.3.6）：16 类词库匹配「标题 + 正向提示词」，每类最多 1 个，按关键词在文本里出现的先后顺序取满 autoMax 个 */
function autoTagsFor(title, pos) {
  const text = `${title || ''} ${pos || ''}`.toLowerCase();
  if (!text.trim()) return [];
  const hits = [];
  TAG_RULES.categories.forEach((cat, ci) => {
    (cat.words || []).forEach((w) => {
      let at = -1, len = 0;
      (w.kw || []).forEach((k) => {
        const kw = String(k || '').toLowerCase();
        if (!kw) return;
        const i = text.indexOf(kw);
        if (i >= 0 && (at < 0 || i < at || (i === at && kw.length > len))) { at = i; len = kw.length; }
      });
      if (at >= 0) hits.push({ tag: w.tag, key: cat.key || cat.name, ci, at, len });
    });
  });
  hits.sort((a, b) => (a.at - b.at) || (b.len - a.len) || (a.ci - b.ci));
  const out = [];
  const outSet = new Set();
  const usedCat = new Set();
  for (const h of hits) {
    if (usedCat.has(h.key)) continue;
    usedCat.add(h.key);
    if (!outSet.has(h.tag)) { outSet.add(h.tag); out.push(h.tag); }
    if (out.length >= TAG_RULES.autoMax) break;
  }
  return out;
}
/** 库里登记过的文件夹（不含「未分类」）：登记表在前，老数据里只在素材包上出现的补在后面 */
function folderNamesOf(lines, registered) {
  const out = [];
  (Array.isArray(registered) ? registered : []).forEach((f) => {
    const n = normalizeFolder(f);
    if (n && n !== UNCLASSIFIED && !out.includes(n)) out.push(n);
  });
  (Array.isArray(lines) ? lines : []).forEach((l) => {
    const n = normalizeFolder(l && l.folder);
    if (n && n !== UNCLASSIFIED && !out.includes(n)) out.push(n);
  });
  return out;
}
function folderExists(name) {
  return folderNamesOf(db.lines, db.folders).includes(name);
}

function tagRules() {
  return JSON.parse(JSON.stringify(TAG_RULES));
}

/** 新建文件夹（只是先在登记表里占个位，素材包下拉立刻能选到） */
function createFolder(name) {
  const n = normalizeFolder(name);
  const err = folderNameError(n);
  if (err) return { ok: false, error: err, db: publicDB() };
  if (folderExists(n)) return { ok: false, error: `已存在同名文件夹「${n}」`, db: publicDB() };
  db.folders = (db.folders || []).concat([n]);
  persist();
  return { ok: true, folder: n, db: publicDB() };
}

/** 重命名文件夹：底下所有素材包 / 待处理暂存跟着改；改成已有名字即合并（两边的包归到一起） */
function renameFolder(oldName, newName) {
  const from = normalizeFolder(oldName), to = normalizeFolder(newName);
  if (from === UNCLASSIFIED) return { ok: false, error: '「未分类」不能重命名', db: publicDB() };
  if (!folderExists(from)) return { ok: false, error: '文件夹不存在（可能已被改名或删除）', db: publicDB() };
  const err = folderNameError(to);
  if (err) return { ok: false, error: err, db: publicDB() };
  if (to === from) return { ok: true, unchanged: true, merged: false, moved: 0, folder: to, db: publicDB() };
  const merged = folderExists(to);
  const regFrom = folderReg.find((f) => f.name === from);
  let moved = 0;
  db.lines.forEach((l) => {
    if ((normalizeFolder(l.folder) || UNCLASSIFIED) === from) {
      l.folder = to;
      // v0.3.0：文件夹只改登记表里显示名（改名不换 ID）→ 包不用重写；只有合并到另一个已有文件夹才需要改包里的 folderId
      if (merged) markLineDirty(l.id);
      moved++;
    }
  });
  db.inbox.forEach((it) => {
    if (it && !it.done && (normalizeFolder(it.folder) || UNCLASSIFIED) === from) it.folder = to;
  });
  if (merged) folderReg = folderReg.filter((f) => f.name !== from); // 合并：原文件夹 ID 注销，包归到目标 ID
  else if (regFrom) regFrom.name = to;                             // 纯改名：保留原 ID（packs 里的 folderId 不变）
  db.folders = (db.folders || []).filter((f) => f !== from);
  if (!db.folders.includes(to)) db.folders.push(to);
  persist();
  return { ok: true, unchanged: false, merged, moved, folder: to, db: publicDB() };
}

/** 删除文件夹：里面的素材包 / 待处理暂存移到「未分类」，绝不删除素材包本身 */
function deleteFolder(name) {
  const from = normalizeFolder(name);
  if (from === UNCLASSIFIED) return { ok: false, error: '「未分类」不能删除', db: publicDB() };
  if (!folderExists(from)) return { ok: false, error: '文件夹不存在（可能已被改名或删除）', db: publicDB() };
  folderReg = folderReg.filter((f) => f.name !== from);
  let moved = 0;
  const lineIds = [], inboxIds = [];
  db.lines.forEach((l) => {
    if ((normalizeFolder(l.folder) || UNCLASSIFIED) === from) {
      l.folder = UNCLASSIFIED; markLineDirty(l.id); moved++; lineIds.push(l.id);
    }
  });
  db.inbox.forEach((it) => {
    if (it && !it.done && (normalizeFolder(it.folder) || UNCLASSIFIED) === from) { it.folder = UNCLASSIFIED; inboxIds.push(it.id); }
  });
  db.folders = (db.folders || []).filter((f) => f !== from);
  persist();
  return { ok: true, moved, to: UNCLASSIFIED, lineIds, inboxIds, db: publicDB() };
}

/** 撤销删除文件夹（v0.2.23）：文件夹名重新登记，当时被移到「未分类」的素材包 / 暂存归位；之后已被挪走的尊重现状不再拉回 */
function restoreFolder(name, lineIds, inboxIds) {
  const n = normalizeFolder(name);
  const err = folderNameError(n);
  if (err) return { ok: false, error: err, db: publicDB() };
  const ids = new Set(Array.isArray(lineIds) ? lineIds : []);
  const iids = new Set(Array.isArray(inboxIds) ? inboxIds : []);
  if (!folderReg.some((f) => f.name === n)) { const fid = folderIdFor(n); if (fid && !folderReg.some((f) => f.name === n)) folderReg.push({ id: fid, name: n }); }
  let moved = 0;
  db.lines.forEach((l) => {
    if (ids.has(l.id) && (normalizeFolder(l.folder) || UNCLASSIFIED) === UNCLASSIFIED) { l.folder = n; markLineDirty(l.id); moved++; }
  });
  db.inbox.forEach((it) => {
    if (it && !it.done && iids.has(it.id) && (normalizeFolder(it.folder) || UNCLASSIFIED) === UNCLASSIFIED) it.folder = n;
  });
  if (!(db.folders || []).includes(n)) db.folders = (db.folders || []).concat([n]);
  persist();
  return { ok: true, moved, folder: n, db: publicDB() };
}

/** 重命名标签：所有素材包上的同名标签一起改；改成已有标签即合并（同一条里重复的自动去重） */
function renameTag(oldName, newName) {
  const from = cleanTagName(oldName), to = cleanTagName(newName);
  if (!from) return { ok: false, error: '标签不存在', db: publicDB() };
  const err = tagNameError(to);
  if (err) return { ok: false, error: err, db: publicDB() };
  const hit = db.lines.filter((l) => (l.tags || []).includes(from));
  const inPool = Array.isArray(db.tagIndex) && db.tagIndex.includes(from);
  if (!hit.length && !inPool) return { ok: false, error: '标签不存在（可能已被改名或删除）', db: publicDB() };
  if (to === from) return { ok: true, unchanged: true, merged: false, moved: 0, tag: to, db: publicDB() };
  const merged = db.lines.some((l) => (l.tags || []).includes(to)) || (Array.isArray(db.tagIndex) && db.tagIndex.includes(to));
  hit.forEach((l) => {
    const next = [];
    (l.tags || []).forEach((t) => {
      const n = t === from ? to : t;
      if (n && !next.includes(n)) next.push(n);
    });
    l.tags = next;
    l.updated_at = now();
    markLineDirty(l.id);
  });
  // 标签索引池同步改名：池里已有新名字时合并，只保留一个
  const nextPool = [];
  (Array.isArray(db.tagIndex) ? db.tagIndex : []).forEach((t) => {
    const n = t === from ? to : t;
    if (n && !nextPool.includes(n)) nextPool.push(n);
  });
  if (!nextPool.includes(to)) nextPool.push(to);
  db.tagIndex = nextPool;
  persist();
  return { ok: true, unchanged: false, merged, moved: hit.length, tag: to, db: publicDB() };
}

/** 删除标签：只从所有素材包上摘掉，不影响素材包本身 */
function deleteTag(name) {
  const from = cleanTagName(name);
  let moved = 0;
  const lineIds = [];
  db.lines.forEach((l) => {
    if ((l.tags || []).includes(from)) {
      l.tags = (l.tags || []).filter((t) => t !== from);
      l.updated_at = now();
      markLineDirty(l.id);
      moved++;
      lineIds.push(l.id);
    }
  });
  const poolDropped = poolDropTag(from);
  if (!moved && !poolDropped) return { ok: false, error: '标签不存在（可能已被改名或删除）', db: publicDB() };
  persist();
  return { ok: true, moved, lineIds, db: publicDB() };
}

/** 撤销删除标签（v0.2.23）：把标签加回当时被摘掉的素材包；已经被手动加回的不重复（v0.3.5 起不限标签数量） */
function restoreTag(name, lineIds) {
  const n = cleanTagName(name);
  const err = tagNameError(n);
  if (err) return { ok: false, error: err, db: publicDB() };
  const ids = new Set(Array.isArray(lineIds) ? lineIds : []);
  let moved = 0;
  db.lines.forEach((l) => {
    if (!ids.has(l.id)) return;
    const tags = Array.isArray(l.tags) ? l.tags : [];
    if (tags.includes(n)) return;
    l.tags = tags.concat([n]);
    l.updated_at = now();
    markLineDirty(l.id);
    moved++;
  });
  poolAddTag(n);
  persist();
  return { ok: true, moved, skipped: 0, tag: n, db: publicDB() };
}

/** 改单条素材包的归属信息：标题 / 文件夹 / 标签（不影响轮次、提示词、图片） */
function updateLineMeta(lineId, p) {
  const line = getLine(lineId);
  if (!line || !p || typeof p !== 'object') return { ok: false, error: '素材包不存在', db: publicDB() };
  let title = line.title;
  if (p.title !== undefined) {
    title = normLabel(p.title);
    if (!title) return { ok: false, error: '素材包标题不能为空', db: publicDB() };
    if (Array.from(title).length > MAX_TITLE_LEN) return { ok: false, error: `标题最多 ${MAX_TITLE_LEN} 个字`, db: publicDB() };
  }
  let folder = normalizeFolder(line.folder) || UNCLASSIFIED;
  let registerFolder = '';
  if (p.folder !== undefined) {
    const f = normalizeFolder(p.folder);
    if (f && f !== UNCLASSIFIED) {
      const err = folderNameError(f);
      if (err) return { ok: false, error: err, db: publicDB() };
      registerFolder = f;
    }
    folder = f || UNCLASSIFIED;
  }
  let tags = (line.tags || []).slice();
  if (p.tags !== undefined) {
    if (!Array.isArray(p.tags)) return { ok: false, error: '标签格式不对', db: publicDB() };
    const uniq = [];
    for (const raw of p.tags) {
      const n = cleanTagName(raw);
      if (!n) continue;
      const err = tagNameError(n);
      if (err) return { ok: false, error: err, db: publicDB() };
      if (!uniq.includes(n)) uniq.push(n);
    }
    tags = uniq;
  }
  // 保存前与左侧标签索引池比对：同名的合并（不重复添加），没有的全部追加进池
  const poolChanged = p.tags !== undefined ? poolAddTags(tags) : false;
  // 校验全部通过后才落盘；v0.3.0：只有标题/标签变了才推 updated_at（文件夹是本地归类，不触发同步重发）
  const prevTitle = line.title, prevFolder = line.folder;
  const prevTagsKey = (Array.isArray(line.tags) ? line.tags : []).join('\u0001');
  line.title = title;
  line.folder = folder;
  line.tags = tags;
  const metaChanged = line.title !== prevTitle || tags.join('\u0001') !== prevTagsKey;
  const folderChanged = line.folder !== prevFolder;
  const regChanged = !!(registerFolder && !(db.folders || []).includes(registerFolder));
  if (metaChanged) line.updated_at = now();
  if (metaChanged || folderChanged) markLineDirty(line.id);
  if (regChanged) db.folders = (db.folders || []).concat([registerFolder]);
  // 什么都没变就不写盘（原来每次都重写一遍索引）
  if (metaChanged || folderChanged || regChanged || poolChanged) persist();
  return { ok: true, db: publicDB() };
}

function promoteInbox(id) {
  const it = db.inbox.find((i) => i.id === id && !i.done);
  if (!it) return { db: publicDB(), lineId: null };
  const seed = Math.floor(1000 + Math.random() * 9000);
  const raw = String(it.raw || '').trim();
  const title = it.title || (raw.replace(/\{\{\s*|\s*\}\}/g, '').slice(0, 14) + (raw.length > 14 ? '…' : ''));
  const lineId = uid('l');
  const t = now();
  const assetSet = assetIdSet();
  const poolIds = cleanIds(it.assetIds || (it.assetId ? [it.assetId] : []), MAX_INBOX_POOL, assetSet);
  const poolRefs = poolIds.slice(1, MAX_INBOX_POOL);
  const outIds = cleanIds(it.outputIds, MAX_OUTPUTS, assetSet);
  const model = safeModel(it.model, 'jimeng');
  const autoTags = [];
  // v0.3.10：快速捕获里手动 / 关键词选好的标签随暂存一起转成主线标签；没选过才走自动打标（待整理 + 16 类词库）
  const pickedTags = cleanTags(it.tags);
  const baseTags = pickedTags.length ? pickedTags : ['待整理'].concat(autoTagsFor(title, raw));
  baseTags.forEach((t) => { const std = poolAddTag(t); if (std && !autoTags.includes(std)) autoTags.push(std); });
  db.lines.unshift({
    id: lineId, title, folder: String(it.folder || '').trim() || '未分类', tags: autoTags, vars: extractVars(raw),
    starred: false, uses: 0, adopt: 0, rating: 0, created_at: t, updated_at: t,
  });
  db.rounds.push({
    id: uid('r'), line_id: lineId, n: 1, parent_id: null, kind: 'base', status: 'draft', verdict: null,
    model, paramsText: defaultParams(model, seed), seed, ar: '3:4',
    note: outIds.length ? '来自草稿暂存捕获（已附成品图）' : '来自草稿暂存捕获，待补成品图 / 参考图',
    pos: raw,
    neg: it.neg || '水印，文字，变形，低清晰度',
    extraText: cleanExtraText(it.extraText || ''),
    extraFiles: cleanExtraFiles(it.extraFiles || []),
    sourceUrl: cleanSourceUrl(it.sourceUrl || ''),
    slots: { ref: poolRefs[0] || null, refs: poolRefs, product: poolIds[0] || null, output: outIds[0] || null, outputs: outIds },
    created_at: t, diff: null,
  });
  it.done = true;
  markLineDirty(lineId);
  persist();
  return { db: publicDB(), lineId };
}

/* ---------------- 轮次（素材包） ---------------- */
function roundRefs(r) {
  const s = (r && r.slots) || {};
  return Array.isArray(s.refs) ? s.refs.filter(Boolean) : (s.ref ? [s.ref] : []);
}
function roundOutputs(r) {
  const s = (r && r.slots) || {};
  return Array.isArray(s.outputs) ? s.outputs.filter(Boolean) : (s.output ? [s.output] : []);
}

function inheritSlots(parent) {
  const s = (parent && parent.slots) || {};
  const refs = roundRefs(parent).slice(0, MAX_REFS);
  const outputs = roundOutputs(parent).slice(0, MAX_OUTPUTS);
  return { ref: refs[0] || null, refs, product: s.product || null, output: outputs[0] || null, outputs };
}

/** 把「成品图池 + 附图片池」写进一轮槽位；去重/过滤不存在/截断上限；返回是否有变化 */
function applyPools(r, p, assetSet) {
  if (!r || !p || typeof p !== 'object') return false;
  const outIds = cleanIds(p.outputIds, MAX_OUTPUTS, assetSet);
  const poolIds = cleanIds(p.poolIds, MAX_INBOX_POOL, assetSet);
  const refs = poolIds.slice(1);
  const product = poolIds[0] || null;
  const s = r.slots || (r.slots = {});
  if (!Array.isArray(s.outputs)) s.outputs = roundOutputs(r);
  if (!Array.isArray(s.refs)) s.refs = roundRefs(r);
  const same =
    s.product === product &&
    s.output === (outIds[0] || null) &&
    s.outputs.length === outIds.length && s.outputs.every((id, i) => id === outIds[i]) &&
    s.refs.length === refs.length && s.refs.every((id, i) => id === refs[i]) &&
    s.ref === (refs[0] || null);
  if (same) return false;
  s.refs = refs;
  s.ref = refs[0] || null;
  s.product = product;
  s.outputs = outIds;
  s.output = outIds[0] || null;
  return true;
}

/** seed 统一转成有限数字，非法输入回落默认值（避免 NaN 落盘变成 null） */
function toSeed(v, fallback) {
  if (v == null || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** 补充文字：统一换行、去掉首尾空白；补充文件：只保留 4 个以内合法记录 */
function cleanExtraText(v) {
  return String(v == null ? '' : v).replace(/\r\n/g, '\n').trim();
}
/** 来源链接（v0.4.2）：去首尾空白；没写协议按 https:// 补全；只接受 http/https（其它如 javascript: / file: 一律丢弃）；最长 2048 */
function cleanSourceUrl(v) {
  let s = String(v == null ? '' : v).trim();
  if (!s || s.length > 2048) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    // 形如 javascript: / mailto: / data: / file: 的协议（冒号后不是端口数字）原样交给 URL 校验 → 下面会被拒
    if (!/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s)) s = 'https://' + s;
  }
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (!u.hostname) return '';
    return u.href.slice(0, 2048);
  } catch (_) { return ''; }
}
function cleanExtraFiles(list) {
  const out = [];
  const seen = new Set();
  (Array.isArray(list) ? list : []).forEach((f) => {
    if (!f || typeof f !== 'object') return;
    const id = String(f.id || '');
    if (!/^f_[a-z0-9]+$/.test(id) || seen.has(id)) return;
    if (out.length >= MAX_EXTRA_FILES) return;
    const extRaw = String(f.ext || '').toLowerCase();
    const ext = /^\.[a-z0-9]{1,10}$/.test(extRaw) ? extRaw : '.dat';
    const name = String(f.name || '').slice(0, 160) || ('文件' + ext);
    const sizeNum = Number(f.size);
    const size = Number.isFinite(sizeNum) && sizeNum > 0 ? Math.min(sizeNum, MAX_EXTRA_FILE) : 0;
    seen.add(id);
    out.push({ id, name, ext, size });
  });
  return out;
}
function sameExtraFiles(a, b) {
  return a.length === b.length && a.every((f, i) => f.id === b[i].id && f.name === b[i].name && f.size === b[i].size);
}

/** 把用户选的文件 / 拖入的文件复制一份到 userData/files/（原处文件不动）；不写 data.json */
function importExtraFiles(srcPaths, opts) {
  opts = opts || {};
  const limRaw = opts.limit == null ? MAX_EXTRA_FILES : Number(opts.limit);
  const limit = Math.max(0, Math.min(MAX_EXTRA_FILES, Number.isFinite(limRaw) ? limRaw : MAX_EXTRA_FILES));
  const names = new Set((Array.isArray(opts.existing) ? opts.existing : []).map((n) => String(n || '').toLowerCase()));
  const files = [];
  const skipped = [];
  const maxMB = Math.round(MAX_EXTRA_FILE / 1048576);
  const splitName = (n) => { const i = n.lastIndexOf('.'); return i > 0 ? [n.slice(0, i), n.slice(i)] : [n, '']; };
  (Array.isArray(srcPaths) ? srcPaths : []).forEach((fp) => {
    const base = path.basename(String(fp || '')) || '文件';
    if (files.length >= limit) {
      skipped.push({ name: base, reason: limit <= 0 ? `最多 ${MAX_EXTRA_FILES} 个` : `最多只能再加 ${limit} 个` });
      return;
    }
    let dest = '';
    try {
      const st = fs.statSync(fp);
      if (!st.isFile()) { skipped.push({ name: base, reason: '不是文件' }); return; }
      if (st.size > MAX_EXTRA_FILE) { skipped.push({ name: base, reason: `超过 ${maxMB} MB` }); return; }
      const extRaw = path.extname(fp).toLowerCase();
      const ext = /^\.[a-z0-9]{1,10}$/.test(extRaw) ? extRaw : '.dat';
      const id = uid('f');
      dest = path.join(paths.files, id + ext);
      fs.copyFileSync(fp, dest);
      let name = base;
      let k = 2;
      while (names.has(name.toLowerCase())) {
        const [stem, suffix] = splitName(base);
        name = `${stem} (${k})${suffix}`;
        k++;
      }
      names.add(name.toLowerCase());
      files.push({ id, name, ext, size: st.size });
      pendingExtras.set(id, { id, name, ext, size: st.size });
      if (pendingExtras.size > 2000) { const oldest = pendingExtras.keys().next().value; pendingExtras.delete(oldest); }
    } catch (_) {
      if (dest) { try { fs.unlinkSync(dest); } catch (__) {} } // 复制中断不留半个副本
      skipped.push({ name: base, reason: '读取失败' });
    }
  });
  return { files, skipped, max: MAX_EXTRA_FILES, maxMB };
}

/** v0.7.1：本次运行里刚导入、还没保存进轮次 / 草稿的补充文件（弹窗里刚选完就点 ⤓ 下载 / ⤓ 全部下载时也能找到） */
const pendingExtras = new Map();

/** 按文件 id 在轮次（含回收站）、草稿、或刚导入未保存的补充文件里找记录与磁盘路径 */
function findExtraFile(id) {
  const fid = String(id || '');
  if (!/^f_[a-z0-9]+$/.test(fid)) return null;
  const scan = (rs) => {
    for (const r of rs || []) {
      const f = (r && Array.isArray(r.extraFiles) ? r.extraFiles : []).find((x) => x && x.id === fid);
      if (f) return f;
    }
    return null;
  };
  let f = scan(db.rounds);
  if (!f) {
    for (const ib of db.inbox || []) {
      const x = (ib && Array.isArray(ib.extraFiles) ? ib.extraFiles : []).find((y) => y && y.id === fid);
      if (x) { f = x; break; }
    }
  }
  if (!f) {
    for (const t of db.trash || []) { f = scan(t && t.rounds); if (f) break; }
  }
  if (!f) {
    const pe = pendingExtras.get(fid);
    if (pe) return { id: pe.id, name: pe.name || ('文件' + pe.ext), ext: pe.ext, size: Number(pe.size) || 0, file: path.join(paths.files, pe.id + pe.ext) };
  }
  if (!f) return null;
  const extRaw = String(f.ext || '').toLowerCase();
  const ext = /^\.[a-z0-9]{1,10}$/.test(extRaw) ? extRaw : '.dat';
  return { id: f.id, name: f.name || ('文件' + ext), ext, size: Number(f.size) || 0, file: path.join(paths.files, f.id + ext) };
}

/** 清理 files/ 里已不再被任何轮次（含回收站）引用的补充文件副本 */
function cleanupOrphanFiles() {
  try {
    if (!paths || !paths.files || !fs.existsSync(paths.files)) return 0;
    const keep = new Set();
    const addKeep = (f) => {
      if (!f || !f.id) return;
      const extRaw = String(f.ext || '').toLowerCase();
      const ext = /^\.[a-z0-9]{1,10}$/.test(extRaw) ? extRaw : '.dat';
      keep.add(f.id + ext);
    };
    const scan = (rs) => (rs || []).forEach((r) => {
      (r && Array.isArray(r.extraFiles) ? r.extraFiles : []).forEach(addKeep);
    });
    scan(db.rounds);
    // 待处理的 Inbox 暂存（快速捕获 / 编辑暂存）也引用着补充文件，不能当孤儿删掉
    (db.inbox || []).forEach((it) => {
      if (!it || it.done || it.removed) return;
      (Array.isArray(it.extraFiles) ? it.extraFiles : []).forEach(addKeep);
    });
    (db.trash || []).forEach((t) => scan(t && t.rounds));
    let removed = 0;
    fs.readdirSync(paths.files).forEach((name) => {
      if (keep.has(name)) return;
      try { fs.unlinkSync(path.join(paths.files, name)); removed++; } catch (_) {}
    });
    return removed;
  } catch (_) { return 0; }
}

function addRound(lineId, payload) {
  payload = payload || {};
  const line = getLine(lineId);
  if (!line) return { db: publicDB(), roundId: null };
  const rounds = lineRounds(lineId);
  const last = rounds[rounds.length - 1] || null;
  // v0.2.24 修复：payload.parentId 失效（已被删 / 属于别的线 / 是脏数据）时回退到最新一轮，
  // 原来会直接返回 roundId:null，表现为「点了保存却没生成轮次」
  let parent = (payload.parentId && getRound(payload.parentId)) || last;
  if (parent && parent.line_id !== lineId) parent = last; // 防止跨主线挂错父轮次
  if (!parent) return { db: publicDB(), roundId: null };
  const n = (last ? last.n : 0) + 1;
  // seed 显式传空字符串表示“清空 seed”；不传 / 传 null 才沿用上一轮
  const seed = payload.seed === '' ? null : toSeed(payload.seed, parent.seed);
  const paramsText = payload.paramsText != null ? String(payload.paramsText) : parent.paramsText;
  const round = {
    id: uid('r'), line_id: lineId, n, parent_id: parent.id, kind: 'edit', status: 'draft', verdict: null,
    model: safeModel(payload.model, safeModel(parent.model, 'jimeng')),
    paramsText,
    seed, ar: deriveAr(paramsText),
    note: (payload.note || '').trim() || `第 ${n} 轮修改`,
    pos: String(payload.pos != null ? payload.pos : parent.pos),
    neg: String(payload.neg != null ? payload.neg : parent.neg),
    extraText: payload.extraText != null ? cleanExtraText(payload.extraText) : cleanExtraText(parent.extraText || ''),
    extraFiles: payload.extraFiles != null ? cleanExtraFiles(payload.extraFiles) : cleanExtraFiles(parent.extraFiles || []),
    sourceUrl: payload.sourceUrl != null ? cleanSourceUrl(payload.sourceUrl) : cleanSourceUrl(parent.sourceUrl || ''),
    slots: inheritSlots(parent),
    created_at: now(), diff: null,
  };
  // 编辑弹窗保存新轮次：直接带上弹窗里改好的两个图片池；未传则沿用上一轮槽位
  if (payload.pools && typeof payload.pools === 'object') {
    const assetSet = assetIdSet();
    applyPools(round, payload.pools, assetSet);
  }
  round.diff = diff.computeDiff(parent, round);
  db.rounds.push(round);
  const t = now();
  line.updated_at = t;
  registerLineVars(line, round.pos, round.neg);
  markLineDirty(lineId);
  persist();
  return { db: publicDB(), roundId: round.id };
}

function updateRound(id, patch) {
  const r = getRound(id);
  if (!r) return publicDB();
  patch = patch || {};
  let changed = false;
  ['pos', 'neg', 'paramsText', 'note'].forEach((k) => {
    if (patch[k] != null) {
      const val = String(patch[k]);
      if (r[k] !== val) { r[k] = val; changed = true; }
    }
  });
  if (patch.model != null) {
    const nm = safeModel(patch.model, r.model);
    if (r.model !== nm) { r.model = nm; changed = true; }
  }
  // seed：'' 表示清空为 null；其它非法输入回落原值
  if (patch.seed !== undefined) {
    const ns = patch.seed === '' ? null : toSeed(patch.seed, r.seed);
    if (ns !== r.seed) { r.seed = ns; changed = true; }
  }
  if (patch.extraText != null) {
    const nt = cleanExtraText(patch.extraText);
    if (cleanExtraText(r.extraText || '') !== nt) { r.extraText = nt; changed = true; }
  }
  if (patch.extraFiles != null) {
    const nf = cleanExtraFiles(patch.extraFiles);
    const of = cleanExtraFiles(r.extraFiles || []);
    if (!sameExtraFiles(of, nf)) { r.extraFiles = nf; changed = true; }
  }
  if (patch.sourceUrl != null) {
    const ns = cleanSourceUrl(patch.sourceUrl);
    if (cleanSourceUrl(r.sourceUrl || '') !== ns) { r.sourceUrl = ns; changed = true; }
  }
  // 同一轮也能在编辑弹窗里一起改两个图片池：文本 + 图片池合并成一次写盘
  if (patch.pools && typeof patch.pools === 'object') {
    const assetSet = assetIdSet();
    if (applyPools(r, patch.pools, assetSet)) changed = true;
  }
  if (!changed) return publicDB();
  const ar = deriveAr(r.paramsText);
  if (r.ar !== ar) r.ar = ar;
  const parent = r.parent_id ? getRound(r.parent_id) : null;
  r.diff = parent ? diff.computeDiff(parent, r) : null;
  // 子轮的 diff 依赖本轮的文本：同步刷新
  db.rounds.forEach((c) => {
    if (c.parent_id === r.id) {
      const p = getRound(c.parent_id);
      c.diff = p ? diff.computeDiff(p, c) : null;
    }
  });
  // 本轮改了正向 / 负向词（如点变量插入 {{编辑图}}）也要把新变量登记到主线，变量填充面板才会出现
  if (patch.pos != null || patch.neg != null) registerLineVars(getLine(r.line_id), r.pos, r.neg);
  touchLine(r.line_id);
  markLineDirty(r.line_id);
  persist();
  return publicDB();
}

function setFinal(id) {
  const r = getRound(id);
  if (!r) return publicDB();
  const rounds = lineRounds(r.line_id);
  // 已经是唯一一轮定稿：重复点击不再累加 uses / 重复写盘
  if (r.status === 'final' && !rounds.some((x) => x.id !== id && x.status === 'final')) return publicDB();
  rounds.forEach((x) => {
    if (x.id === id) x.status = 'final';
    else if (x.status === 'final') x.status = 'draft';
  });
  const line = getLine(r.line_id);
  if (line) { line.updated_at = now(); line.uses = (line.uses || 0) + 1; }
  markLineDirty(r.line_id);
  persist();
  return publicDB();
}

function setVerdict(id, v) {
  const r = getRound(id);
  if (!r || (v !== 'up' && v !== 'down')) return publicDB();
  const nv = r.verdict === v ? null : v;
  if (nv === r.verdict) return publicDB();
  r.verdict = nv;
  markLineDirty(r.line_id);
  persist();
  return publicDB();
}

/** 回滚：把目标轮的内容与素材复制成一个新轮次（保留全部历史，不覆盖） */
function rollbackRound(id) {
  const target = getRound(id);
  if (!target) return { db: publicDB(), roundId: null };
  const rounds = lineRounds(target.line_id);
  const last = rounds[rounds.length - 1];
  if (!last || last.id === target.id) return { db: publicDB(), roundId: target.id };
  const round = {
    id: uid('r'), line_id: target.line_id, n: last.n + 1, parent_id: last.id, kind: 'rollback', status: 'draft', verdict: null,
    model: target.model, paramsText: target.paramsText, seed: target.seed, ar: target.ar,
    note: `回滚自 R${target.n}（${target.note}）`,
    pos: target.pos, neg: target.neg,
    extraText: target.extraText || '',
    extraFiles: (Array.isArray(target.extraFiles) ? target.extraFiles : []).map((f) => ({ ...f })),
    sourceUrl: cleanSourceUrl(target.sourceUrl || ''),
    slots: inheritSlots(target),
    created_at: now(), diff: null,
  };
  round.diff = diff.computeDiff(last, round);
  db.rounds.push(round);
  touchLine(target.line_id);
  markLineDirty(target.line_id);
  persist();
  return { db: publicDB(), roundId: round.id };
}

function setSlot(roundId, slot, assetId) {
  const r = getRound(roundId);
  if (!r || !['ref', 'product', 'output'].includes(slot)) return publicDB();
  const s = r.slots;
  const id = assetId || null;
  if (id && !assetIdSet().has(id)) return publicDB(); // 不写入库里不存在的素材 id
  s.refs = roundRefs(r);
  s.outputs = roundOutputs(r);
  s.ref = s.refs[0] || null;
  s.output = s.outputs[0] || null;
  let changed = false;
  if (slot === 'ref') {
    const next = id ? [id] : [];
    if (s.refs.length !== next.length || s.refs[0] !== next[0]) { s.refs = next; s.ref = id; changed = true; }
  } else if (slot === 'output') {
    const next = id ? [id] : [];
    if (s.outputs.length !== next.length || s.outputs[0] !== next[0]) { s.outputs = next; s.output = id; changed = true; }
  } else {
    if (s.product !== id) { s.product = id; changed = true; }
  }
  if (!changed) return publicDB();
  touchLine(r.line_id);
  markLineDirty(r.line_id);
  persist();
  return publicDB();
}

/** 追加参考图（最多 MAX_REFS 张 + 1 张编辑图，v0.4.1 起为 63 张），自动去重；无新增时不写盘 */
function addRefs(roundId, assetIds) {
  const r = getRound(roundId);
  if (!r) return publicDB();
  const s = r.slots;
  if (!Array.isArray(s.refs)) s.refs = roundRefs(r);
  const ids = Array.isArray(assetIds) ? assetIds : [assetIds];
  const assetSet = assetIdSet();
  let added = false;
  ids.forEach((id) => {
    if (!id || s.refs.includes(id) || !assetSet.has(id) || s.refs.length >= MAX_REFS) return;
    s.refs.push(id);
    added = true;
  });
  if (!added) { s.ref = s.refs[0] || null; return publicDB(); }
  s.ref = s.refs[0] || null;
  touchLine(r.line_id);
  markLineDirty(r.line_id);
  persist();
  return publicDB();
}

/** 追加成品图（最多 MAX_OUTPUTS 张，v0.4.1 起为 64 张，第 1 张为主成品图 output），自动去重；无新增时不写盘 */
function addOutputs(roundId, assetIds) {
  const r = getRound(roundId);
  if (!r) return publicDB();
  const s = r.slots;
  if (!Array.isArray(s.outputs)) s.outputs = roundOutputs(r);
  const ids = Array.isArray(assetIds) ? assetIds : [assetIds];
  const assetSet = assetIdSet();
  let added = false;
  ids.forEach((id) => {
    if (!id || s.outputs.includes(id) || !assetSet.has(id) || s.outputs.length >= MAX_OUTPUTS) return;
    s.outputs.push(id);
    added = true;
  });
  if (!added) { s.output = s.outputs[0] || null; return publicDB(); }
  s.output = s.outputs[0] || null;
  touchLine(r.line_id);
  markLineDirty(r.line_id);
  persist();
  return publicDB();
}

/** 整体替换一轮的图片池：成品图池 outputIds[]、附图片池 poolIds[]=[编辑图, ...参考图]；内容没变不写盘 */
function setRoundPools(roundId, p) {
  const r = getRound(roundId);
  if (!r || !p || typeof p !== 'object') return publicDB();
  const assetSet = assetIdSet();
  if (!applyPools(r, p, assetSet)) return publicDB();
  touchLine(r.line_id);
  markLineDirty(r.line_id);
  persist();
  return publicDB();
}

function setVars(lineId, vars) {
  const line = getLine(lineId);
  if (!line || !vars || typeof vars !== 'object' || Array.isArray(vars)) return publicDB();
  const next = {};
  Object.keys(line.vars || {}).forEach((k) => { if (isSafeKey(k)) next[k] = String(line.vars[k] == null ? '' : line.vars[k]); });
  let changed = false;
  Object.keys(vars).forEach((k) => {
    if (!isSafeKey(k)) return;
    const v = vars[k] == null ? '' : String(vars[k]);
    if (next[k] !== v) { next[k] = v; changed = true; }
  });
  if (!changed) return publicDB(); // 内容没变不重复写盘
  line.vars = next;
  line.updated_at = now();
  markLineDirty(lineId);
  persist();
  return publicDB();
}

function setStar(lineId, starred) {
  const line = getLine(lineId);
  if (!line) return publicDB();
  const nv = !!starred;
  if (line.starred === nv) return publicDB();
  line.starred = nv;
  markLineDirty(lineId);
  persist();
  return publicDB();
}

/* ---------------- 回收站（防误删：整条移入回收站 → 可恢复 / 彻底删除） ---------------- */
const TRASH_TTL = 30 * DAY;

/** 收集全部仍在使用的素材 id（主线轮次、Inbox、回收站待恢复条目都算） */
function usedAssetIds() {
  const used = new Set();
  const add = (id) => { if (id) used.add(id); };
  const scanRound = (r) => {
    if (!r || !r.slots) return;
    (r.slots.refs || []).forEach(add);
    if (r.slots.ref) add(r.slots.ref);
    (r.slots.outputs || []).forEach(add);
    if (r.slots.output) add(r.slots.output);
    if (r.slots.product) add(r.slots.product);
  };
  db.rounds.forEach(scanRound);
  db.inbox.forEach((it) => {
    if (!it || it.done) return; // 已处理（转过素材包 / 丢弃）的暂存不再占用素材
    (it.assetIds || []).forEach(add);
    if (it.assetId) add(it.assetId);
    (it.outputIds || []).forEach(add);
  });
  db.trash.forEach((t) => { if (t && Array.isArray(t.rounds)) t.rounds.forEach(scanRound); });
  // 只读分享快照里还展示着的图片也算“在用”，彻底删除/清理孤儿素材时不能把快照图删裂。
  // v0.3.2 修复：原正则只认 /assets/a_xxx.，而实际路径是 /assets/images/<桶>/a_xxx.ext
  // 或 /assets/thumbs/<桶>/a_xxx.jpg，旧分享记录（没有 assetIds 字段）因此漏算被当孤儿清理。
  // 现在允许 assets/ 下任意层子目录，再取 a_ 开头的素材 id。
  const addUrlAsset = (u) => {
    const m = String(u || '').match(/\/assets\/(?:[^/]+\/)*(a_[A-Za-z0-9_-]+)\.[A-Za-z0-9]+(?:[?#]|$)/);
    if (m) add(m[1]);
  };
  db.shares.forEach((sh) => {
    if (!sh || typeof sh !== 'object') return;
    (Array.isArray(sh.assetIds) ? sh.assetIds : []).forEach(add);
    const im = (sh.snapshot && sh.snapshot.images) || {};
    addUrlAsset(im.output); addUrlAsset(im.product); addUrlAsset(im.ref);
    (Array.isArray(im.outputs) ? im.outputs : []).forEach(addUrlAsset);
    (Array.isArray(im.refs) ? im.refs : []).forEach(addUrlAsset);
  });
  return used;
}

/** 只清理「库里」无人再引用的素材副本（assets/ 与 thumbs/）；用户导入前的原处文件从不触碰 */
function cleanupOrphanAssets() {
  const used = usedAssetIds();
  const keep = [];
  const orphan = [];
  db.assets.forEach((a) => { if (used.has(a.id)) keep.push(a); else orphan.push(a); });
  if (!orphan.length) return 0;
  db.assets = keep;
  orphan.forEach((a) => {
    try { if (a.file && fs.existsSync(a.file)) fs.unlinkSync(a.file); } catch (_) {}
    try { if (a.thumb && a.thumb !== a.file && fs.existsSync(a.thumb)) fs.unlinkSync(a.thumb); } catch (_) {}
  });
  return orphan.length;
}

function trashLineCore(lineId) {
  const line = getLine(lineId);
  if (!line) return null;
  // v0.5.0：包文件缺失/损坏的主线只有索引摘要，绝不能拿这份空壳写进回收站（那样会覆盖/清掉原包目录）
  if (damagedPacks.has(lineId)) return null;
  const rounds = lineRounds(lineId);
  const rset = new Set(rounds.map((r) => r.id));
  const keepShare = (s) => s && s.lineId !== lineId && !rset.has(s.roundId);
  const shares = db.shares.filter((s) => !keepShare(s));
  db.lines = db.lines.filter((l) => l.id !== lineId);
  db.rounds = db.rounds.filter((r) => r.line_id !== lineId);
  db.shares = db.shares.filter(keepShare);
  const t = { id: uid('t'), deleted_at: now(), line, rounds, shares };
  db.trash.unshift(t); // v0.3.0：回收站包在 library/trash/<包ID>/pack.json 里写 deleted_at 已删标记
  markTrashDirty(t.id);
  return { line, rounds };
}

/** 删除整条素材包：主线 + 全部轮次 + 关联分享快照移入回收站（可恢复；库内图片暂留到彻底删除） */
function trashLine(lineId) {
  if (!trashLineCore(lineId)) return publicDB();
  persist();
  return publicDB();
}

/** v0.3.1 多选批量删除：多条素材包一次落盘移入回收站（每条仍各自生成回收站记录与已删标记） */
function trashLines(lineIds) {
  const ids = Array.from(new Set((Array.isArray(lineIds) ? lineIds : []).filter(Boolean)));
  let n = 0;
  ids.forEach((id) => { if (trashLineCore(id)) n++; });
  if (n) persist();
  return publicDB();
}

function trashRestore(trashId) {
  const idx = db.trash.findIndex((t) => t && t.id === trashId);
  if (idx < 0) return { db: publicDB(), lineId: null };
  const item = db.trash[idx];
  const line = { ...item.line };
  let lineId = line.id;
  if (getLine(lineId)) lineId = uid('l'); // 极端情况：同 id 已存在，换新 id 避免互相覆盖
  line.id = lineId;
  const rounds = (item.rounds || []).map((r) => ({
    ...r, line_id: lineId,
    extraText: typeof r.extraText === 'string' ? r.extraText : '',
    extraFiles: Array.isArray(r.extraFiles) ? r.extraFiles : [],
    sourceUrl: cleanSourceUrl(r.sourceUrl || ''),
  }));
  const shares = (item.shares || []).map((s) => ({ ...s, lineId }));
  db.lines.unshift(line);
  rounds.forEach((r) => db.rounds.push(r));
  shares.forEach((s) => db.shares.push(s));
  db.trash.splice(idx, 1);
  markLineDirty(lineId); // 恢复出来的包按新包重写回 library/packs
  persist();
  return { db: publicDB(), lineId };
}

function trashPurge(trashId) {
  const idx = db.trash.findIndex((t) => t && t.id === trashId);
  if (idx < 0) return { db: publicDB(), removedAssets: 0 };
  db.trash.splice(idx, 1);
  const removedAssets = cleanupOrphanAssets();
  cleanupOrphanFiles();
  persist();
  return { db: publicDB(), removedAssets };
}

function trashEmpty() {
  if (!db.trash.length) return { db: publicDB(), removedAssets: 0 };
  db.trash = [];
  const removedAssets = cleanupOrphanAssets();
  cleanupOrphanFiles();
  persist();
  return { db: publicDB(), removedAssets };
}

/** 回收站保留 30 天，超期自动彻底清理（启动时执行，不打断启动） */
function trashExpire() {
  const cutoff = now() - TRASH_TTL;
  const before = db.trash.length;
  db.trash = db.trash.filter((t) => t && Number(t.deleted_at || 0) > cutoff);
  if (db.trash.length === before) return false;
  cleanupOrphanAssets();
  cleanupOrphanFiles();
  return true;
}

/* ---------------- 分享快照（冻结，不随源变化） ---------------- */
function assetUrlById(id) {
  const a = getAssetRaw(id);
  if (!a) return '';
  return fileUrl(a.thumb || a.file);
}

/** 冻结一份轮次快照（分享窗口与导出只读 HTML 共用；images 由调用方决定是本地 URL 还是内嵌 data URL） */
function buildShareSnapshot(r, line, images) {
  return {
    title: line.title, folder: line.folder, tags: (line.tags || []).slice(), vars: { ...(line.vars || {}) },
    model: r.model, toolName: (tpl.TOOLS[r.model] || {}).name || r.model,
    n: r.n, note: r.note, pos: r.pos, neg: r.neg, paramsText: r.paramsText, seed: r.seed, ar: r.ar,
    status: r.status, verdict: r.verdict || null,
    images,
    diff: r.diff ? { summary: r.diff.summary, items: r.diff.items } : null,
    createdAt: now(),
  };
}

function shareCreate(roundId) {
  const r = getRound(roundId);
  if (!r) return null;
  const line = getLine(r.line_id);
  if (!line) return null;
  // v0.2.24：token 查重循环写成「抽到不重复为止」（最多 8 次），不再出现循环结束后仍撞车的情况
  let token = '';
  for (let i = 0; i < 8; i++) {
    token = crypto.randomBytes(5).toString('hex');
    if (!db.shares.some((x) => x && x.token === token)) break;
  }
  const assetIds = Array.from(new Set([
    ...roundOutputs(r), ...(r.slots && r.slots.product ? [r.slots.product] : []), ...roundRefs(r),
  ]));
  const refs = roundRefs(r).map((id) => assetUrlById(id)).filter(Boolean);
  const outputs = roundOutputs(r).map((id) => assetUrlById(id)).filter(Boolean);
  const snapshot = buildShareSnapshot(r, line, {
    output: outputs[0] || '', outputs, product: assetUrlById(r.slots.product), ref: refs[0] || '', refs,
  });
  db.shares.unshift({ token, roundId, lineId: line.id, assetIds, createdAt: now(), snapshot });
  persist();
  return { token, snapshot };
}

function shareGet(token) {
  if (typeof token !== 'string' || !token) return null; // v0.3.7：非字符串 token 直接判空，避免对脏数据做全表匹配
  const s = db.shares.find((x) => x && x.token === token);
  return s ? s.snapshot : null;
}

/* ---------------- 导出只读 HTML（单文件、图片内嵌，可直接发给别人用浏览器打开） ---------------- */
const SHARE_HTML_MAX_W = 1600;
const escHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function fmtDateTime(ts) {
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
function fillVarsHtml(text, vars) {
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
function embedAssetDataUrl(assetId, maxW) {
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
function renderShareHtml(s, r) {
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
function shareHtmlName(roundId) {
  const r = getRound(roundId);
  const line = r && getLine(r.line_id);
  if (!r || !line) return 'PV_只读分享.html';
  return `PV_只读分享_${safeName(line.title)}_R${r.n}.html`;
}
function exportShareHtml(roundId, destPath) {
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
function copyAssetFile(assetId, dir, base) {
  const a = getAssetRaw(assetId);
  if (!a || typeof a.file !== 'string' || !a.file || !fs.existsSync(a.file)) return false;
  const ext = path.extname(a.file) || '.png';
  fs.copyFileSync(a.file, path.join(dir, base + ext));
  return true;
}

function toolNameOf(model) {
  return (tpl.TOOLS[model] && tpl.TOOLS[model].name) || model || '未知工具';
}

function exportPackTo(lineId, destRoot) {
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

function comfyExport(roundId) {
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
function roundWithOverride(roundId, override) {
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
function buildPackage(roundId, tool, override) {
  const r = roundWithOverride(roundId, override);
  const line = r && getLine(r.line_id);
  if (!r || !line) return '';
  return tpl.buildPackage(tool, r, line);
}
function buildQueue(roundId, tool, override) {
  const r = roundWithOverride(roundId, override);
  const line = r && getLine(r.line_id);
  if (!r || !line) return [];
  return tpl.buildQueue(tool, r, line);
}

/* ================= v0.2.25 团队同步：共享文件夹回收同事素材（不联网 · 不开端口） =================
   同事端「发送我的素材」把自己库里的素材包写成 <共享文件夹>/pv_<署名>_<时间>_<随机>/：
     bundle.json  { format:'pv-sync', version:1, sender, installId, createdAt, lines:[{line, rounds}] }
     images/      <assetId>.<ext>  轮次里引用的图片（内置示例图不打包，双方软件自带）
   我的端「现在收一次」/ 每 5 分钟自动扫共享文件夹：新包合并进本库，新增的素材包统一放进「团队同步」文件夹。
   合并规则：同一条记录（按 id）比较 updated_at，保留更新时间较新的一侧；
             新增 = 直接收进来；更新 = 对方更新才覆盖内容，但我本地的文件夹归类 / 收藏 / 统计保持不动；
             删除不传播（我删掉的不会被再次塞回；对方删掉的不会从我这里删）。
   防重复：本机 sync-config.json 记住已处理的包名与每条素材上次发送的 updated_at；同一个包扫两遍、发两遍都不会翻倍。 */
const SYNC_FOLDER = '团队同步';
const SYNC_FORMAT = 'pv-sync';
const SYNC_MAX_SCAN = 30;
/* v0.6.3：共享位置不再写死，改为可配置 —— 用户在「参数设置 → 团队同步 · 共享文件夹」里填写，
   保存在本机 sync-config.json 的 dir 字段；留空＝未设置（只本机使用、不参与同步）。
   不联网、不开端口；自检 / 自动化仍可用环境变量 PV_SYNC_DIR 直接指定（优先级最高，不写配置）。 */
function syncDirClean(v) {
  let s = String(v == null ? '' : v).trim().replace(/^["']+|["']+$/g, '').trim();
  if (s.length > 400) s = s.slice(0, 400);
  return s;
}
function syncShareDir() {
  const env = process.env && typeof process.env.PV_SYNC_DIR === 'string' ? process.env.PV_SYNC_DIR.trim() : '';
  if (env) return env;
  if (syncCfg) return syncDirClean(syncCfg.dir);
  // 配置还没加载时只读文件里的 dir，不在这里创建 syncCfg（首次落盘交给 syncCfgReady，保证 installId 只生成一次并写盘）
  if (!paths) return '';
  try { const raw = JSON.parse(fs.readFileSync(syncCfgFile(), 'utf8')); return syncDirClean(raw && raw.dir); } catch (_) { return ''; }
}
let syncCfg = null;
let syncLast = null;

function syncNameClean(v) {
  return String(v == null ? '' : v).replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24);
}
function defaultSyncName() {
  try {
    const u = syncNameClean(os.userInfo().username || '');
    if (u) return u;
  } catch (_) {}
  return '我';
}
function syncCfgFile() { return path.join(paths.root, 'sync-config.json'); }
function syncStamp(d) {
  const t = d instanceof Date ? d : new Date();
  const p = (x) => String(x).padStart(2, '0');
  return `${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}-${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}`;
}
/* v0.7.0 团队化：sync-config.json 新增的可选字段（旧版本程序会直接忽略这些字段，不影响收发） */
function syncCleanBundleList(list) {
  const out = [];
  const seen = new Set();
  (Array.isArray(list) ? list : []).forEach((b) => {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return;
    const name = typeof b.name === 'string' && /^pv_/i.test(b.name) && b.name.length <= 160 && !/[\\/]/.test(b.name) ? b.name : '';
    if (!name || seen.has(name) || out.length >= 30) return;
    seen.add(name);
    out.push({ name, at: Math.max(0, Number(b.at) || 0), lines: Math.max(0, Math.floor(Number(b.lines) || 0)) });
  });
  return out;
}
function syncCleanConflictList(list) {
  const out = [];
  const seen = new Set();
  (Array.isArray(list) ? list : []).forEach((x) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return;
    const id = typeof x.id === 'string' && /^l_[a-z0-9_]+$/i.test(x.id) ? x.id : '';
    if (!id || seen.has(id) || out.length >= 20) return;
    seen.add(id);
    out.push({
      id, title: String(x.title == null ? '' : x.title).slice(0, 100), sender: syncNameClean(x.sender) || '同事',
      at: Math.max(0, Number(x.at) || 0), theirs: Math.max(0, Number(x.theirs) || 0), mine: Math.max(0, Number(x.mine) || 0),
    });
  });
  return out;
}
function syncCleanDyn(list) {
  const out = [];
  (Array.isArray(list) ? list : []).forEach((x) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return;
    const text = String(x.text == null ? '' : x.text).trim().slice(0, 160);
    if (!text || out.length >= 20) return;
    out.push({ at: Math.max(0, Number(x.at) || 0), kind: ['send', 'recv', 'ack', 'conflict'].includes(x.kind) ? x.kind : 'recv', text });
  });
  return out;
}
function loadSyncCfg() {
  let raw = null;
  try { raw = JSON.parse(fs.readFileSync(syncCfgFile(), 'utf8')); } catch (_) { raw = null; }
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const cleanMap = (m) => {
    const out = {};
    if (m && typeof m === 'object' && !Array.isArray(m)) Object.keys(m).forEach((k) => { if (isSafeKey(k)) out[k] = m[k]; });
    return out;
  };
  const installId = typeof obj.installId === 'string' && /^pv_[a-z0-9]+$/i.test(obj.installId) ? obj.installId : uid('pv');
  return {
    dir: syncDirClean(obj.dir), // v0.6.3：共享位置可配置（老配置里即使有旧值也按用户填的来；留空＝未设置）
    name: syncNameClean(obj.name),
    upload: obj.upload !== false,
    installId,
    sent: cleanMap(obj.sent),
    done: cleanMap(obj.done),
    lastSyncAt: Math.max(0, Number(obj.lastSyncAt) || 0),
    lastUploadSlot: Math.max(0, Math.floor(Number(obj.lastUploadSlot) || 0)),
    lastSendAt: Math.max(0, Number(obj.lastSendAt) || 0),
    lastSendCount: Math.max(0, Math.floor(Number(obj.lastSendCount) || 0)),
    myBundles: syncCleanBundleList(obj.myBundles),
    conflicts: syncCleanConflictList(obj.conflicts),
    dyn: syncCleanDyn(obj.dyn),
  };
}
function saveSyncCfg() {
  if (!syncCfg || !paths) return;
  try { writeFileAtomic(syncCfgFile(), JSON.stringify(syncCfg)); } catch (e) { console.error('[pv] sync config save failed', e && e.message); }
}
function syncCfgReady() {
  if (!syncCfg) { syncCfg = loadSyncCfg(); saveSyncCfg(); }
  return syncCfg;
}
/** v0.6.3：保存共享文件夹位置（留空＝清除＝不参与同步）；返回 { ok, dir, exists, changed } 或 { ok:false, error }
 *  校验只做「像不像一个完整路径」：局域网共享（两个反斜杠开头）或本机盘符（如 D://文件夹）或 / 开头；能不能打开由 exists 告诉界面（离线共享盘也允许先保存） */
function syncSetDir(raw) {
  const c = syncCfgReady();
  const next = syncDirClean(raw);
  const winAbs = /^\\\\[^\\/\s]+\\[^\\/\s]/.test(next) || /^[A-Za-z]:[\\/]/.test(next);
  const posixAbs = /^\/(?:[^\/\s]+)/.test(next);
  if (next && !winAbs && !posixAbs) return { ok: false, error: '请填写完整路径：局域网共享写成 \\\\服务器名\\共享文件夹，本机文件夹写成 D:\\文件夹名' };
  if (/[\r\n\t]/.test(next)) return { ok: false, error: '路径里不能有换行或制表符' };
  const prev = syncDirClean(c.dir);
  const changed = prev !== next;
  c.dir = next;
  // 换了共享位置：上一个位置记着的「已发送 / 已处理」作废，新位置从头收发（否则新文件夹里收不到新东西、也不会再上传）
  // v0.7.0：上一个位置的发送回执（myBundles）与版本不一致记录（conflicts）也一起清掉，避免串到新位置
  if (changed) { c.sent = {}; c.done = {}; c.myBundles = []; c.conflicts = []; }
  saveSyncCfg();
  return { ok: true, dir: next, exists: syncDirOk(next), changed };
}
/** v0.7.0：保存「我的署名」（1–24 字；同事收到素材包时看到的就是这个名字） */
function syncSetName(raw) {
  const c = syncCfgReady();
  const next = syncNameClean(raw);
  if (!next) return { ok: false, error: '署名不能为空：请填 1–24 个字，不要只写符号' };
  const changed = next !== c.name;
  c.name = next;
  if (changed) saveSyncCfg();
  return { ok: true, name: next, changed };
}
function syncDirOk(dir) {
  try { return !!dir && fs.existsSync(dir) && fs.statSync(dir).isDirectory(); } catch (_) { return false; }
}
/** 回收站里的素材包 id 集合：同事包再扫到这些 id 时不自动收回来（尊重本机删除） */
function trashLineIdSet() {
  const s = new Set();
  (db.trash || []).forEach((t) => { if (t && t.line && t.line.id) s.add(t.line.id); });
  return s;
}
/** 同事清单 / 同步包里的一条记录是否比本地新：本地没有（且不在回收站）或对方 updatedAt 更大 */
function syncEntryIsFresh(id, updatedAt, trashIds) {
  if (typeof id !== 'string' || !id) return false;
  const local = getLine(id);
  if (!local) return !trashIds.has(id);
  return (Number(updatedAt) || 0) > (Number(local.updated_at) || 0);
}
/** 共享里还有没有没处理过的同事包（只读 peek：不写库、不标已处理；坏包 / 写一半的包不算）
 *  v0.3.0：优先读包内小清单 manifest.json，且只统计「确实比本地新」的包（全是旧内容不亮红点） */
function syncPendingInfo() {
  const c = syncCfgReady();
  const dir = syncShareDir();
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return { online: false, hasUpdate: false, updateAt: 0, pending: 0 }; }
  const trashIds = trashLineIdSet();
  let hasUpdate = false, updateAt = 0, pending = 0;
  for (const ent of entries) {
    if (!ent.isDirectory() || !/^pv_/i.test(ent.name) || c.done[ent.name]) continue;
    const bfile = path.join(dir, ent.name, 'bundle.json');
    let st;
    try {
      st = fs.statSync(bfile);
      if (!st.isFile()) continue; // 还没写完的包（bundle.json 最后落盘，是完成标记）
    } catch (_) { continue; }
    let head = null;
    try {
      const mfile = path.join(dir, ent.name, 'manifest.json');
      if (fs.existsSync(mfile)) {
        const mh = readSharedJson(mfile, 8 * 1024 * 1024);
        if (mh && mh.format === SYNC_MANIFEST_FORMAT && Array.isArray(mh.lines)) {
          head = { installId: mh.installId, createdAt: mh.createdAt, lines: mh.lines.map((x) => ({ id: x && x.id, updatedAt: Number(x && x.updatedAt) || 0 })) };
        }
      }
    } catch (_) { head = null; }
    try {
      if (!head) {
        const b = readSharedJson(bfile);
        if (!b || b.format !== SYNC_FORMAT || !Array.isArray(b.lines)) continue;
        head = {
          installId: b.installId, createdAt: b.createdAt,
          lines: b.lines.map((e) => ({ id: e && e.line && e.line.id, updatedAt: Number(e && e.line && e.line.updated_at) || 0 })),
        };
      }
      if (head.installId && head.installId === c.installId) continue; // 自己发的包不算
      const fresh = (head.lines || []).some((x) => x && syncEntryIsFresh(x.id, x.updatedAt, trashIds));
      if (!fresh) continue; // 包内没有比本地新的内容（下次扫描会静默标已处理，不打扰）
      pending++;
      let t = Number(st.mtimeMs) || 0;
      const ct = Number(head.createdAt) || 0;
      if (ct > t && ct < Date.now() + 60000) t = ct;
      if (t > updateAt) updateAt = t;
      hasUpdate = true;
    } catch (_) { /* 坏包 / 写一半：交给 syncScan 记一次跳过，状态里不当作更新 */ }
  }
  return { online: true, hasUpdate, updateAt, pending };
}
/** 同步状态：在线与否可由主进程用带超时的异步检测传入（避免离线共享盘卡住界面） */
function syncState(onlineOverride) {
  if (!paths) return null;
  const c = syncCfgReady();
  const dir = syncShareDir();
  const out = {
    dir, configured: !!dir, upload: c.upload !== false, name: c.name || defaultSyncName(), lastSyncAt: c.lastSyncAt || 0,
    lastSendAt: c.lastSendAt || 0, conflicts: (c.conflicts || []).length,
    online: false, hasUpdate: false, updateAt: 0, pending: 0,
  };
  if (!dir) return out; // v0.6.3：还没设置共享位置 —— 算离线，不去读目录
  const online = typeof onlineOverride === 'boolean' ? onlineOverride : syncDirOk(dir);
  if (!online) return out;
  const p = syncPendingInfo();
  out.online = p.online;
  out.hasUpdate = p.hasUpdate;
  out.updateAt = p.updateAt;
  out.pending = p.pending;
  return out;
}
/** 左上角同步开关：true = 绿（每 60 分钟自动收取 + 每天 12:00 / 19:30 自动上传），false = 红（只存本地，不自动收发） */
function syncSetUpload(on) {
  const c = syncCfgReady();
  c.upload = !!on;
  saveSyncCfg();
  return { ok: true, upload: c.upload };
}
/** 定时上传判断：过了 12:00 或 19:30 对应的今天时间点且还没处理过 → due */
/** v0.7.2：同步开关是否打开（底栏「同步开/关」和团队面板里的开关是同一个）；关掉时后台不自动收、也不自动上传 */
function syncAutoOn() { return syncCfgReady().upload !== false; }
function syncUploadTick(d) {
  const c = syncCfgReady();
  const nowD = d instanceof Date ? d : new Date();
  const dayStart = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate()).getTime();
  const dayIdx = Math.floor(dayStart / 60000);
  const minOfDay = nowD.getHours() * 60 + nowD.getMinutes();
  const slots = [[720, dayIdx * 1440 + 720], [1170, dayIdx * 1440 + 1170]];
  let dueRank = 0;
  slots.forEach(([m, rank]) => { if (minOfDay >= m && (c.lastUploadSlot || 0) < rank) dueRank = Math.max(dueRank, rank); });
  if (!dueRank) return { due: false };
  if (c.upload === false) { c.lastUploadSlot = dueRank; saveSyncCfg(); return { due: false, skipped: 'off' }; }
  return { due: true, rank: dueRank };
}
function syncUploadDone(rank) {
  const c = syncCfgReady();
  const n = Math.max(0, Math.floor(Number(rank) || 0));
  if (n > (c.lastUploadSlot || 0)) { c.lastUploadSlot = n; saveSyncCfg(); }
}

/** 把我的素材包写到共享文件夹；默认只发有改动（上次发送后 updated_at 变了）的，opts.all=true 全量重发 */
function syncSend(opts) {
  const c = syncCfgReady();
  const all = !!(opts && opts.all);
  const dir = syncShareDir();
  if (!dir) return { ok: false, error: '还没设置共享文件夹（到「参数设置 → 团队同步」里填写）' };
  if (!syncDirOk(dir)) return { ok: false, error: '共享文件夹打不开（共享盘没连上 / 没权限？）' };
  if (!c.name) { c.name = defaultSyncName(); saveSyncCfg(); }
  const dirty = db.lines.filter((l) => normalizeFolder(l.folder) !== SYNC_FOLDER && (all || c.sent[l.id] !== l.updated_at));
  if (!dirty.length) {
    syncLast = { type: 'send', at: now(), sent: 0, images: 0, msg: '没有新改动需要发送' };
    return { ok: true, sent: 0, images: 0, msg: syncLast.msg };
  }
  const bundleName = `pv_${safeName(c.name)}_${syncStamp()}_${Math.random().toString(36).slice(2, 6)}`;
  const bdir = path.join(dir, bundleName);
  const imgDir = path.join(bdir, 'images');
  try {
    fs.mkdirSync(imgDir, { recursive: true });
    const sentImages = new Set();
    const payloadLines = [];
    dirty.forEach((l) => {
      const rounds = lineRounds(l.id).map((r) => {
        const out = JSON.parse(JSON.stringify(r));
        if (Array.isArray(out.extraFiles) && out.extraFiles.length) out.extraFiles = []; // 补充文件是本机副本，不随包走
        const ids = roundOutputs(r).concat(roundRefs(r));
        if (r.slots && r.slots.product) ids.push(r.slots.product);
        ids.forEach((id) => {
          if (!id || isSeedAsset(id) || sentImages.has(id)) return;
          const a = getAssetRaw(id);
          if (!a || typeof a.file !== 'string' || !a.file || !fs.existsSync(a.file)) return;
          const ext = normExt(path.extname(a.file));
          try { fs.copyFileSync(a.file, path.join(imgDir, `${id}${ext}`)); sentImages.add(id); } catch (_) {}
        });
        return out;
      });
      payloadLines.push({ line: JSON.parse(JSON.stringify(l)), rounds });
    });
    const bundle = {
      format: SYNC_FORMAT, version: 1, sender: c.name, installId: c.installId, createdAt: now(),
      appVersion: (function () { try { return app.getVersion(); } catch (_) { return ''; } })(),
      lines: payloadLines,
    };
    // v0.3.0：先写一份小清单 manifest.json（对方扫一眼就知道有没有比自己新的包，不必解析整包）
    try {
      const manifestDoc = {
        format: SYNC_MANIFEST_FORMAT, version: 1, sender: c.name, installId: c.installId, createdAt: now(),
        lines: payloadLines.map((e) => ({ id: e.line.id, updatedAt: Number(e.line.updated_at) || 0, rounds: (e.rounds || []).length })),
      };
      const mtmp = path.join(bdir, 'manifest.json.part');
      fs.writeFileSync(mtmp, JSON.stringify(manifestDoc), 'utf8');
      fs.renameSync(mtmp, path.join(bdir, 'manifest.json'));
    } catch (_) {}
    const tmp = path.join(bdir, 'bundle.json.part');
    fs.writeFileSync(tmp, JSON.stringify(bundle), 'utf8');
    fs.renameSync(tmp, path.join(bdir, 'bundle.json')); // 最后落下 bundle.json：别人扫到它就代表包已写完
    if (!sentImages.size) { try { fs.rmSync(imgDir, { recursive: true, force: true }); } catch (_) {} }
    const alive = new Set(db.lines.map((l) => l.id));
    Object.keys(c.sent).forEach((k) => { if (!alive.has(k)) delete c.sent[k]; });
    dirty.forEach((l) => { c.sent[l.id] = l.updated_at; });
    c.done[bundleName] = now(); // 自己的包标记处理过，不再参与待收更新统计
    const sentAt = now();
    c.lastSyncAt = sentAt;
    c.lastSendAt = sentAt;
    c.lastSendCount = dirty.length;
    // v0.7.0：记下我发出的包（最近 30 个），用于在团队面板核对同事的签收回执
    c.myBundles = [{ name: bundleName, at: sentAt, lines: dirty.length }].concat(Array.isArray(c.myBundles) ? c.myBundles : []).slice(0, 30);
    c.dyn = [{ at: sentAt, kind: 'send', text: `发出 ${dirty.length} 条素材包（图片 ${sentImages.size} 张）` }].concat(Array.isArray(c.dyn) ? c.dyn : []).slice(0, 20);
    saveSyncCfg();
    syncLast = { type: 'send', at: sentAt, sent: dirty.length, images: sentImages.size };
    return { ok: true, sent: dirty.length, images: sentImages.size, dir: bdir, bundle: bundleName };
  } catch (e) {
    try { fs.rmSync(bdir, { recursive: true, force: true }); } catch (_) {}
    return { ok: false, error: '写共享文件夹失败：' + (e && e.message ? e.message : '未知错误') };
  }
}

function syncCleanLine(inc, folder) {
  const tags = [];
  (Array.isArray(inc.tags) ? inc.tags : []).forEach((t) => {
    const g = cleanTagName(t).slice(0, MAX_TAG_LEN);
    if (g && !tags.includes(g)) tags.push(g);
  });
  const vars = {};
  const src = inc.vars && typeof inc.vars === 'object' && !Array.isArray(inc.vars) ? inc.vars : {};
  Object.keys(src).forEach((k) => { if (isSafeKey(k) && Object.keys(vars).length < 40) vars[k] = String(src[k] == null ? '' : src[k]); });
  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const created = num(inc.created_at, now());
  const updated = Math.max(created, num(inc.updated_at, created));
  return {
    id: inc.id,
    title: String(inc.title == null ? '' : inc.title).slice(0, MAX_TITLE_LEN),
    folder,
    tags, vars,
    starred: false,
    uses: Math.max(0, num(inc.uses, 0)),
    adopt: Math.max(0, num(inc.adopt, 0)),
    rating: Math.min(5, Math.max(0, num(inc.rating, 0))),
    created_at: created, updated_at: updated,
  };
}
function syncCleanRound(r, lineId, assetSet) {
  const s = r.slots && typeof r.slots === 'object' && !Array.isArray(r.slots) ? r.slots : {};
  const pick = (list, max) => {
    const out = [];
    (Array.isArray(list) ? list : []).forEach((id) => {
      if (typeof id === 'string' && assetSet.has(id) && !out.includes(id) && out.length < max) out.push(id);
    });
    return out;
  };
  const outputs = pick(s.outputs || (s.output ? [s.output] : []), MAX_OUTPUTS);
  const refs = pick(s.refs || (s.ref ? [s.ref] : []), MAX_REFS);
  const product = typeof s.product === 'string' && assetSet.has(s.product) ? s.product : null;
  const paramsText = String(r.paramsText == null ? '' : r.paramsText);
  let seed = null;
  if (r.seed != null && r.seed !== '') { const n = Number(r.seed); if (Number.isFinite(n)) seed = n; }
  return {
    id: r.id, line_id: lineId, n: Math.max(1, Number(r.n) || 1),
    parent_id: typeof r.parent_id === 'string' && r.parent_id ? r.parent_id : null,
    kind: ['base', 'edit', 'rollback'].includes(r.kind) ? r.kind : 'edit',
    status: r.status === 'final' ? 'final' : 'draft',
    verdict: r.verdict === 'up' || r.verdict === 'down' ? r.verdict : null,
    model: safeModel(r.model, 'jimeng'),
    paramsText, seed,
    ar: typeof r.ar === 'string' && /^\d+:\d+$/.test(r.ar) ? r.ar : deriveAr(paramsText),
    note: String(r.note == null ? '' : r.note).slice(0, 200),
    pos: String(r.pos == null ? '' : r.pos),
    neg: String(r.neg == null ? '' : r.neg),
    extraText: cleanExtraText(r.extraText || ''),
    extraFiles: [],
    sourceUrl: cleanSourceUrl(r.sourceUrl || ''),
    slots: { ref: refs[0] || null, refs, product, output: outputs[0] || null, outputs },
    created_at: Number(r.created_at) || now(),
    diff: null,
  };
}
/** 合并进来的轮次重算「与上一轮的变化」摘要（对方包里的 diff 不带过来） */
function syncRecomputeDiffs(lineId, onlyIds) {
  const rounds = lineRounds(lineId);
  rounds.forEach((r, i) => {
    if (onlyIds && !onlyIds.has(r.id)) return;
    const prev = i > 0 ? rounds[i - 1] : null;
    try { r.diff = prev ? diff.computeDiff(prev, r) : null; } catch (_) { r.diff = null; }
  });
}

/** v0.7.0：判断「同一素材包内容是否不同」时只看内容字段，忽略文件夹 / 收藏 / 使用统计 / syncFrom 等本地专属字段 */
function syncNormRound(r) {
  const sl = (r && r.slots) || {};
  return {
    id: r.id, n: r.n, parent_id: r.parent_id || null, kind: r.kind, status: r.status, verdict: r.verdict || null,
    model: r.model, paramsText: r.paramsText || '', seed: r.seed == null ? null : r.seed, ar: r.ar || '',
    note: r.note || '', pos: r.pos || '', neg: r.neg || '',
    extraText: r.extraText || '', sourceUrl: r.sourceUrl || '',
    slots: {
      ref: sl.ref || null, refs: Array.isArray(sl.refs) ? sl.refs : [], product: sl.product || null,
      output: sl.output || null, outputs: Array.isArray(sl.outputs) ? sl.outputs : [],
    },
  };
}
function syncContentKey(lineLike, rounds) {
  const vars = {};
  Object.keys(lineLike.vars || {}).sort().forEach((k) => { vars[k] = lineLike.vars[k]; });
  const part = {
    title: String(lineLike.title || ''),
    tags: (Array.isArray(lineLike.tags) ? lineLike.tags : []).slice().sort(),
    vars,
  };
  const rs = (rounds || []).map(syncNormRound).sort((a, b) => (a.n - b.n) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return JSON.stringify({ line: part, rounds: rs });
}

function syncMergeEntry(entry, meta) {
  const res = { added: 0, updated: 0, skipped: 0, conflict: null };
  if (!entry || typeof entry !== 'object' || !entry.line || typeof entry.line !== 'object' || Array.isArray(entry.line)) { res.skipped = 1; return res; }
  const inc = entry.line;
  if (typeof inc.id !== 'string' || !/^l_[a-z0-9_]+$/i.test(inc.id)) { res.skipped = 1; return res; }
  // v0.7.0：来源信息（同事署名 / 安装标识 / 包名）——随包带过来，记进素材包的 syncFrom 字段
  const from = {
    name: syncNameClean(meta && meta.name) || '同事',
    installId: meta && typeof meta.installId === 'string' && /^pv_[a-z0-9]+$/i.test(meta.installId) ? meta.installId : '',
  };
  const fromTag = (action) => ({ name: from.name, installId: from.installId, at: now(), action });
  const inRounds = [];
  const seen = new Set();
  (Array.isArray(entry.rounds) ? entry.rounds : []).forEach((r) => {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !/^r_[a-z0-9_]+$/i.test(r.id)) return;
    if (r.line_id !== inc.id || seen.has(r.id)) return;
    seen.add(r.id);
    inRounds.push(r);
  });
  const inTs = Number(inc.updated_at) || 0;
  const local = getLine(inc.id);
  const assetSet = assetIdSet();
  if (!local) {
    // 我删过的（在回收站里）不自动塞回来：尊重我在本机做的删除（回收站记录是 { id:'t_…', line:{ id:'l_…' } }）
    if ((db.trash || []).some((t) => t && (t.id === inc.id || (t.line && t.line.id === inc.id)))) { res.skipped = 1; return res; }
    const line = syncCleanLine(inc, SYNC_FOLDER);
    line.syncFrom = fromTag('added');
    const rounds = inRounds.map((r) => syncCleanRound(r, line.id, assetSet));
    poolAddTags(line.tags);
    db.lines.unshift(line);
    rounds.forEach((r) => db.rounds.push(r));
    syncRecomputeDiffs(line.id, new Set(rounds.map((r) => r.id)));
    if (!Array.isArray(db.folders)) db.folders = [];
    if (!db.folders.includes(SYNC_FOLDER)) db.folders.push(SYNC_FOLDER);
    markLineDirty(line.id);
    res.added = 1;
    return res;
  }
  const myTs = Number(local.updated_at) || 0;
  const clean = syncCleanLine(inc, local.folder || SYNC_FOLDER);
  if (inTs <= myTs) {
    // v0.7.0：对方版本不比本地新 —— 仍然保留本地版本不覆盖；但若内容确实不同，记一条冲突提示（不自动合并）
    try {
      const theirRounds = inRounds.map((r) => syncCleanRound(r, local.id, assetSet));
      if (syncContentKey(clean, theirRounds) !== syncContentKey(local, lineRounds(local.id))) {
        res.conflict = {
          id: local.id, title: String(local.title || '未命名').slice(0, 100), sender: from.name, at: now(),
          theirs: inTs, mine: myTs,
        };
      }
    } catch (_) {}
    res.skipped = 1;
    return res;
  }
  // 对方更新：文字内容 / 标签 / 变量跟着更新；我本地的文件夹归类、收藏、使用统计保持不动
  local.title = clean.title;
  local.tags = clean.tags;
  poolAddTags(clean.tags);
  local.vars = clean.vars;
  local.updated_at = clean.updated_at;
  local.syncFrom = fromTag('updated');
  if (!Number(local.created_at)) local.created_at = clean.created_at;
  // 轮次按 id 合并：同 id 的用对方的覆盖；我本地多出来的轮次保留，不丢我这边的东西
  const touched = new Set();
  inRounds.forEach((ir) => {
    const cleanR = syncCleanRound(ir, local.id, assetSet);
    touched.add(cleanR.id);
    const idx = db.rounds.findIndex((x) => x.id === cleanR.id);
    if (idx >= 0) db.rounds[idx] = cleanR; else db.rounds.push(cleanR);
  });
  if (touched.size) syncRecomputeDiffs(local.id, touched);
  markLineDirty(local.id);
  res.updated = 1;
  return res;
}

/** v0.7.2 安全加固：共享文件夹里的 JSON（manifest / bundle / 签收条）先看大小再读。
    坏文件或恶作剧的超大文件直接当作坏包跳过，不会把主进程内存读爆、也不会让自动收件卡住 */
const SYNC_MAX_BUNDLE_BYTES = 64 * 1024 * 1024;
function readSharedJson(file, maxBytes) {
  const st = fs.statSync(file);
  if (!st.isFile() || st.size <= 0 || st.size > (maxBytes || SYNC_MAX_BUNDLE_BYTES)) throw new Error('bad json size');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/* v0.7.0 签收回执：每收到一个同事的包，就在共享目录 acks/ 下写一张签收条 <包名>__<我的installId>.json
   （单独子目录 + 自己的文件名前缀，旧版程序只扫 pv_ 目录，完全不受影响）；写不进去就静默跳过，绝不阻塞收取 */
function syncWriteAck(dir, bundleName, c) {
  try {
    if (!bundleName || !/^pv_/i.test(bundleName)) return false;
    const ackDir = path.join(dir, 'acks');
    fs.mkdirSync(ackDir, { recursive: true });
    const file = path.join(ackDir, `${bundleName}__${c.installId}.json`);
    if (fs.existsSync(file)) return true; // 已经签收过
    const doc = {
      format: 'pv-ack', version: 1, bundle: bundleName,
      by: { name: c.name || defaultSyncName(), installId: c.installId },
      at: now(),
    };
    const tmp = file + '.part';
    fs.writeFileSync(tmp, JSON.stringify(doc), 'utf8');
    fs.renameSync(tmp, file);
    return true;
  } catch (_) { return false; }
}
/** 读共享目录 acks/ 下的全部签收条：{ 包名: [{name, installId, at}] } */
function syncReadAcks(dir) {
  const out = {};
  try {
    if (!dir) return out;
    const ackDir = path.join(dir, 'acks');
    const files = fs.readdirSync(ackDir).filter((f) => /\.json$/i.test(f)).slice(0, 800);
    files.forEach((f) => {
      try {
        const doc = readSharedJson(path.join(ackDir, f), 1024 * 1024);
        if (!doc || doc.format !== 'pv-ack' || typeof doc.bundle !== 'string' || !/^pv_/i.test(doc.bundle)) return;
        const by = doc.by && typeof doc.by === 'object' ? doc.by : {};
        const item = {
          name: syncNameClean(by.name) || '同事',
          installId: typeof by.installId === 'string' && /^pv_[a-z0-9]+$/i.test(by.installId) ? by.installId : '',
          at: Math.max(0, Number(doc.at) || 0),
        };
        if (!out[doc.bundle]) out[doc.bundle] = [];
        if (!out[doc.bundle].some((x) => (item.installId && x.installId === item.installId) || (!item.installId && x.name === item.name))) out[doc.bundle].push(item);
      } catch (_) {}
    });
  } catch (_) {}
  return out;
}

/** 扫共享文件夹：把没处理过的包合并进本库；坏包只记一次不反复报错 */
function syncScan() {
  const c = syncCfgReady();
  const dir = syncShareDir();
  if (!dir) return { ok: false, error: '还没设置共享文件夹（到「参数设置 → 团队同步」里填写）' };
  if (!syncDirOk(dir)) return { ok: false, error: '共享文件夹打不开（共享盘没连上 / 没权限？）' };
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return { ok: false, error: '读共享文件夹失败：' + (e && e.message ? e.message : '') }; }
  const stat = { added: 0, updated: 0, skipped: 0, images: 0, bundles: 0, bad: 0, conflicts: 0, changed: false };
  let handled = 0;
  for (const ent of entries) {
    if (!ent.isDirectory() || !/^pv_/i.test(ent.name)) continue;
    if (c.done[ent.name]) continue;
    if (handled >= SYNC_MAX_SCAN) break;
    const bdir = path.join(dir, ent.name);
    const bfile = path.join(bdir, 'bundle.json');
    if (!fs.existsSync(bfile)) continue; // 正在写、还没写完的包：下次再来
    handled++;
    // v0.3.0：清单预判——manifest.json 里没有比本地新的素材包时直接标已处理，不解析整包 bundle.json
    // v0.7.0：如果包里有「本地已存在的同 id 素材包」，仍要解析一遍，才能发现「对方不比本地新但内容不同」的冲突
    try {
      const mfile = path.join(bdir, 'manifest.json');
      if (fs.existsSync(mfile)) {
        const mh = readSharedJson(mfile, 8 * 1024 * 1024);
        if (mh && mh.format === SYNC_MANIFEST_FORMAT && Array.isArray(mh.lines)) {
          if (mh.installId && mh.installId === c.installId) { c.done[ent.name] = now(); continue; } // 自己发的包
          const trashIds = trashLineIdSet();
          const hasNewer = mh.lines.some((x) => x && syncEntryIsFresh(x.id, x.updatedAt, trashIds));
          if (!hasNewer) {
            const anyLocal = mh.lines.some((x) => x && typeof x.id === 'string' && !!getLine(x.id));
            if (!anyLocal) {
              c.done[ent.name] = now(); stat.skipped++;
              syncWriteAck(dir, ent.name, c); // v0.7.0：虽无新内容，也签收一下，发件人能看到已送达
              continue;
            }
          }
        }
      }
    } catch (_) { /* 清单坏了就照常解析 bundle.json */ }
    try {
      const bundle = readSharedJson(bfile);
      if (!bundle || bundle.format !== SYNC_FORMAT || !Array.isArray(bundle.lines)) throw new Error('bad bundle');
      if (bundle.installId && bundle.installId === c.installId) { c.done[ent.name] = now(); continue; } // 自己发的包
      const senderName = syncNameClean(bundle.sender) || '同事';
      // 1) 包里的图片先入库：素材 id 是内容哈希，和对方一致，轮次里的引用不用改
      const imgDir = path.join(bdir, 'images');
      if (fs.existsSync(imgDir)) {
        fs.readdirSync(imgDir).forEach((f) => {
          const m = /^(a_[a-z0-9]+)\.(png|jpe?g|webp|gif|bmp)$/i.exec(f);
          if (!m) return;
          try {
            if (assetIdSet().has(m[1])) return;
            const imgPath = path.join(imgDir, f);
            const st = fs.statSync(imgPath);
            // 共享目录里的文件不可全信：非普通文件 / 超大文件直接跳过，别把内存读爆
            if (!st.isFile() || st.size <= 0 || st.size > MAX_ASSET_BYTES) return;
            const r = storeBuffer(fs.readFileSync(imgPath), '.' + m[2].toLowerCase(), f);
            if (r && r.isNew) { stat.images++; stat.changed = true; }
          } catch (_) {}
        });
      }
      // 2) 逐条素材包合并（v0.7.0：带上来源信息，记 syncFrom 与冲突）
      bundle.lines.forEach((entry) => {
        try {
          const r = syncMergeEntry(entry, { name: senderName, installId: bundle.installId });
          stat.added += r.added; stat.updated += r.updated; stat.skipped += r.skipped;
          if (r.added || r.updated) stat.changed = true;
          const eid = entry && entry.line && typeof entry.line.id === 'string' ? entry.line.id : '';
          if (r.conflict && eid) {
            stat.conflicts++;
            // 冲突记录最多留 20 条，同一条素材包只留最新一次
            c.conflicts = [r.conflict].concat((Array.isArray(c.conflicts) ? c.conflicts : []).filter((x) => x && x.id !== eid)).slice(0, 20);
          } else if ((r.added || r.updated) && eid) {
            // 这次收到了更新的版本：这条素材包之前记的冲突自动消掉
            if (Array.isArray(c.conflicts) && c.conflicts.some((x) => x && x.id === eid)) c.conflicts = c.conflicts.filter((x) => x && x.id !== eid);
          }
        } catch (_) { stat.skipped++; }
      });
      stat.bundles++;
      c.done[ent.name] = now();
      syncWriteAck(dir, ent.name, c); // v0.7.0：签收条（写失败静默跳过）
    } catch (_) {
      stat.bad++;
      c.done[ent.name] = now(); // 坏包只跳过，不每次扫描都刷屏
    }
  }
  if (stat.changed) { try { persist(); } catch (e) { console.error('[pv] sync persist failed', e && e.message); } }
  const at = now();
  c.lastSyncAt = at; // 哪怕这次没有新内容，也把「已更新」时间往前推
  // v0.7.0：团队动态（最近 20 条）
  {
    const parts = [];
    if (stat.added) parts.push(`新增 ${stat.added} 条`);
    if (stat.updated) parts.push(`更新 ${stat.updated} 条`);
    if (stat.conflicts) parts.push(`与同事版本不一致 ${stat.conflicts} 条`);
    if (parts.length) c.dyn = [{ at, kind: stat.added || stat.updated ? 'recv' : 'conflict', text: `收取同事共享：${parts.join('、')}` }].concat(Array.isArray(c.dyn) ? c.dyn : []).slice(0, 20);
  }
  // v0.3.2：共享里已经不存在的同事包，从 done 表里清掉，避免 sync-config.json 只增不减
  try {
    const alive = new Set();
    entries.forEach((ent) => { if (ent.isDirectory() && /^pv_/i.test(ent.name)) alive.add(ent.name); });
    Object.keys(c.done).forEach((name) => { if (!alive.has(name)) delete c.done[name]; });
  } catch (_) {}
  saveSyncCfg();
  if (handled) syncLast = Object.assign({ type: 'scan', at }, stat);
  else syncLast = { type: 'scan', at, added: 0, updated: 0, skipped: 0, images: 0, bundles: 0, bad: 0, conflicts: 0, msg: '没有新内容' };
  return Object.assign({ ok: true, at }, stat);
}

/** v0.7.0 团队面板数据：署名 / 共享位置 / 最近收发 / 冲突提示 / 我的发送回执 / 团队动态 / 成员汇总 */
function syncPanel(onlineOverride) {
  const c = syncCfgReady();
  const st = syncState(onlineOverride) || {};
  const dir = syncShareDir();
  const acks = (dir && st.online) ? syncReadAcks(dir) : {};
  const myBundles = (Array.isArray(c.myBundles) ? c.myBundles : []).map((b) => ({
    name: b.name, at: b.at || 0, lines: b.lines || 0,
    acks: (acks[b.name] || []).slice().sort((a, b2) => a.at - b2.at),
  }));
  // 成员汇总：别人 = 给我共享过素材包的同事 + 签收过我包的同事
  const members = new Map();
  const member = (name, installId) => {
    const key = installId || ('n:' + name);
    if (!members.has(key)) members.set(key, { name: name || '同事', installId: installId || '', packs: 0, acks: 0, lastAt: 0 });
    return members.get(key);
  };
  (db.lines || []).forEach((l) => {
    const f = l && l.syncFrom;
    if (!f || !f.name) return;
    const m = member(syncNameClean(f.name) || '同事', f.installId);
    m.packs++;
    if ((Number(f.at) || 0) > m.lastAt) m.lastAt = Number(f.at) || 0;
  });
  Object.keys(acks).forEach((bn) => acks[bn].forEach((a) => {
    const m = member(a.name, a.installId);
    m.acks++;
    if (a.at > m.lastAt) m.lastAt = a.at;
  }));
  const memberList = Array.from(members.values()).sort((a, b) => (b.lastAt - a.lastAt));
  return Object.assign({}, st, {
    name: c.name || defaultSyncName(), installId: c.installId,
    upload: c.upload !== false, lastSendAt: c.lastSendAt || 0, lastSendCount: c.lastSendCount || 0,
    conflicts: (Array.isArray(c.conflicts) ? c.conflicts : []).slice(0, 20),
    myBundles, dyn: (Array.isArray(c.dyn) ? c.dyn : []).slice(0, 20), members: memberList,
    localPacks: (db.lines || []).length,
  });
}

/** v0.7.0 团队看板：导出一张纯静态、内嵌缩略图的只读网页（exports/团队看板-YYYYMMDD-HHmm.html） */
function teamBoardEsc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function teamBoardThumb(lineLike) {
  try {
    const rounds = lineRounds(lineLike.id);
    if (!rounds.length) return '';
    const latest = rounds[rounds.length - 1];
    const finalR = rounds.slice().reverse().find((r) => r.status === 'final');
    const id = (latest && latest.slots && latest.slots.output) || (finalR && finalR.slots && finalR.slots.output) || null;
    if (!id) return '';
    const a = (db.assets || []).find((x) => x && x.id === id);
    if (!a) return '';
    const fp = a.thumb && fs.existsSync(a.thumb) ? a.thumb : (a.file && fs.existsSync(a.file) ? a.file : '');
    if (!fp) return '';
    const st = fs.statSync(fp);
    if (!st.isFile() || st.size <= 0 || st.size > 160 * 1024) return '';
    const ext = path.extname(fp).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/jpeg';
    return `data:${mime};base64,${fs.readFileSync(fp).toString('base64')}`;
  } catch (_) { return ''; }
}
function teamBoardTime(ts) {
  if (!ts) return '';
  try {
    const d = new Date(Number(ts));
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  } catch (_) { return ''; }
}
function exportTeamBoard() {
  try {
    if (!paths || !paths.exports) return { ok: false, error: '找不到导出目录' };
    const c = syncCfgReady();
    const d = new Date();
    const p2 = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
    const fname = `团队看板-${stamp}.html`;
    const file = path.join(paths.exports, fname);
    const meName = c.name || defaultSyncName();
    // 成员：我（本机素材包总数）+ 给我共享过素材包的同事 + 签收过我包的同事
    const memMap = new Map();
    const mem = (name, installId) => {
      const key = installId || ('n:' + name);
      if (!memMap.has(key)) memMap.set(key, { name: name || '同事', installId: installId || '', packs: 0, acks: 0, lastAt: 0, me: false });
      return memMap.get(key);
    };
    const me = mem(meName, c.installId);
    me.me = true;
    me.packs = (db.lines || []).filter((l) => normalizeFolder(l.folder) !== SYNC_FOLDER).length;
    const wall = [];
    (db.lines || []).forEach((l) => {
      const f = l && l.syncFrom;
      if (!f || !f.name) return;
      const m = mem(syncNameClean(f.name) || '同事', f.installId);
      m.packs++;
      m.lastAt = Math.max(m.lastAt, Number(f.at) || 0);
      wall.push(l);
    });
    const acks = syncReadAcks(syncShareDir());
    let myAckCount = 0;
    (Array.isArray(c.myBundles) ? c.myBundles : []).forEach((b) => {
      (acks[b.name] || []).forEach((a) => {
        myAckCount++;
        const m = mem(a.name, a.installId);
        m.acks++;
        m.lastAt = Math.max(m.lastAt, a.at || 0);
      });
    });
    me.acks = myAckCount;
    me.lastAt = c.lastSendAt || 0;
    const members = Array.from(memMap.values()).sort((a, b) => (b.me ? 1 : 0) - (a.me ? 1 : 0) || (b.packs - a.packs));
    wall.sort((a, b) => (Number(b.syncFrom && b.syncFrom.at) || 0) - (Number(a.syncFrom && a.syncFrom.at) || 0));
    const shownWall = wall.slice(0, 24);
    const dyn = Array.isArray(c.dyn) ? c.dyn.slice(0, 20) : [];
    const memberCards = members.map((m) => `<div class="mem${m.me ? ' me' : ''}">
      <div class="mem-name">${teamBoardEsc(m.name)}${m.me ? ' <i>我</i>' : ''}</div>
      <div class="mem-num">${m.packs} <small>个素材包</small></div>
      <div class="mem-sub">签收我发出的包 ${m.acks} 次${m.lastAt ? ` · 最近 ${teamBoardEsc(teamBoardTime(m.lastAt))}` : ''}</div>
    </div>`).join('');
    const wallCards = shownWall.length ? shownWall.map((l) => {
      const f = l.syncFrom || {};
      const th = teamBoardThumb(l);
      return `<div class="wall-card">
        <div class="wall-img">${th ? `<img src="${th}" alt="">` : '<span>无封面</span>'}</div>
        <div class="wall-title">${teamBoardEsc(l.title || '未命名')}</div>
        <div class="wall-meta">来自 <b>${teamBoardEsc(f.name || '同事')}</b> · ${teamBoardEsc(teamBoardTime(f.at))} · ${f.action === 'updated' ? '更新' : '新增'}</div>
      </div>`;
    }).join('') : '<div class="empty">还没有从同事那里收到过素材包。</div>';
    const dynRows = dyn.length ? dyn.map((x) => `<li><span class="dyn-t">${teamBoardEsc(teamBoardTime(x.at))}</span><span class="dyn-k dyn-${teamBoardEsc(x.kind)}">${x.kind === 'send' ? '发出' : x.kind === 'conflict' ? '不一致' : '收取'}</span>${teamBoardEsc(x.text)}</li>`).join('') : '<li class="empty">还没有收发记录。</li>';
    const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>PromptVault 团队看板 · ${teamBoardEsc(stamp)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f4f1;color:#1b1b1b;font:14px/1.6 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif}
.wrap{max-width:1040px;margin:0 auto;padding:28px 22px 48px}
h1{margin:0 0 4px;font-size:22px}.sub{color:#777;font-size:12px;margin-bottom:20px}
h2{font-size:15px;margin:26px 0 10px;padding-left:9px;border-left:3px solid #1b1b1b}
.mems{display:grid;grid-template-columns:repeat(auto-fill,minmax(215px,1fr));gap:10px}
.mem{background:#fff;border:1px solid #e3e3df;border-radius:10px;padding:12px 14px}
.mem.me{border-color:#1b1b1b}.mem-name{font-weight:700;font-size:14px}.mem-name i{font-style:normal;font-size:10px;background:#1b1b1b;color:#fff;border-radius:8px;padding:1px 6px;margin-left:4px}
.mem-num{font-size:21px;font-weight:700;margin:4px 0 2px}.mem-num small{font-size:11px;color:#777;font-weight:400}
.mem-sub{font-size:11px;color:#777}
.wall{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:12px}
.wall-card{background:#fff;border:1px solid #e3e3df;border-radius:10px;overflow:hidden}
.wall-img{height:120px;background:#ececea;display:flex;align-items:center;justify-content:center;color:#aaa;font-size:12px}
.wall-img img{width:100%;height:100%;object-fit:cover;display:block}
.wall-title{padding:8px 10px 0;font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wall-meta{padding:2px 10px 10px;font-size:11px;color:#888}
.dyn{list-style:none;margin:0;padding:0;background:#fff;border:1px solid #e3e3df;border-radius:10px}
.dyn li{display:flex;gap:8px;align-items:center;padding:8px 12px;border-bottom:1px solid #f0f0ed;font-size:12.5px}
.dyn li:last-child{border-bottom:0}.dyn-t{color:#999;font-size:11px;flex:none;width:118px}
.dyn-k{flex:none;font-size:10.5px;border-radius:8px;padding:1px 7px;background:#eee;color:#555}.dyn-send{background:#e8f1ff;color:#2458a6}.dyn-conflict{background:#fff0e8;color:#a6542a}
.empty{color:#999;font-size:12px;padding:10px}
.foot{margin-top:30px;color:#999;font-size:11px}
</style></head><body><div class="wrap">
<h1>PromptVault 团队看板</h1>
<div class="sub">生成时间 ${teamBoardEsc(teamBoardTime(Date.now()))} · 我的署名：${teamBoardEsc(meName)} · 本机素材包 ${(db.lines || []).length} 条 · 纯本地只读网页（不联网）</div>
<h2>团队成员与贡献</h2><div class="mems">${memberCards}</div>
<h2>同事共享的素材墙${wall.length > shownWall.length ? `（最近 ${shownWall.length} / 共 ${wall.length} 条）` : ''}</h2><div class="wall">${wallCards}</div>
<h2>最近团队动态</h2><ul class="dyn">${dynRows}</ul>
<div class="foot">由 PromptVault 导出 · 只读看板，工整展示给同事 / 领导看；数据只来自本机与共享文件夹的收发记录</div>
</div></body></html>`;
    fs.mkdirSync(paths.exports, { recursive: true });
    writeFileAtomic(file, html);
    return { ok: true, file, name: fname };
  } catch (e) {
    return { ok: false, error: (e && e.message) || '导出团队看板失败' };
  }
}

module.exports = {
  init, publicDB, getAssetRaw, getRound, getLine, lineRounds, inboxPending,
  importAsset, importAssets, importClipboardImage, importImageDataUrls,
  addInbox, updateInbox, inboxRemove, promoteInbox,
  addRound, updateRound, setFinal, setVerdict, rollbackRound, setSlot, setRoundPools, addRefs, addOutputs, setVars, setStar,
  importExtraFiles, findExtraFile, cleanupOrphanFiles,
  tagRules, autoTagsFor, createFolder, renameFolder, deleteFolder, renameTag, deleteTag, updateLineMeta, restoreFolder, restoreTag,
  trashLine, trashLines, trashRestore, trashPurge, trashEmpty,
  shareCreate, shareGet, exportShareHtml, shareHtmlName, exportPackTo, comfyExport, buildPackage, buildQueue,
  syncShareDir, syncDirClean, syncSetDir, syncSetName, syncState, syncSetUpload, syncSend, syncScan, syncAutoOn, syncUploadTick, syncUploadDone, syncPendingInfo,
  syncPanel, syncReadAcks, exportTeamBoard,
  getPaths: () => paths,
  getPersistStatus: () => Object.assign({}, lastPersistResult, {
    failedPacks: lastPersistResult.failedPacks.slice(),
    failedTrash: lastPersistResult.failedTrash.slice(),
    damaged: lastPersistResult.damaged.slice(),
  }),
  isDamagedLine: (id) => damagedPacks.has(id),
  defaultParams, cleanSourceUrl,
};
