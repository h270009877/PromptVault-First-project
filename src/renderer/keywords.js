/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* ============================================================
   PromptVault · 标签关键词提取（本地词库 + 轻量规则，不联网、不调 AI）
   给「编辑轮次」弹窗的标签区用：把正向提示词拆成 16 类关键词，
   点击蓝底关键词即可加到上方标签栏（每个 ≤ 8 字，数量不限）。
   同时支持 Node 直接 require（tools/test-keywords.js 自检）。
   ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.PVKeywords = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  /* 16 类（顺序与界面三列排布一致：主体/产品/功能、颜色/色调/风格、属性/人群/形容词、分类/用途/品牌、品类/氛围/情感、视觉符号） */
  const CATEGORIES = ['主体', '产品', '功能', '颜色', '色调', '风格', '属性', '人群', '形容词', '分类', '用途', '品牌', '品类', '氛围', '情感', '视觉符号'];
  const LIGHT_CATS = new Set(['主体', '产品', '功能', '颜色', '风格', '品类']);
  const MAX_LEN = 8;
  const LEVELS = {
    light: { name: '轻度', limit: 2 },
    std: { name: '标准', limit: 5 },
    strong: { name: '强力', limit: 9 },
  };

  /* 常见产品名词（用于识别「主体 / 产品 / 品类」，并自动带上前面的修饰词，如 便携+榨汁机=便携榨汁机） */
  const PRODUCT_CAT = {
    '榨汁机': '小家电', '破壁机': '小家电', '料理机': '小家电', '豆浆机': '小家电', '电水壶': '小家电', '烧水壶': '小家电',
    '养生壶': '小家电', '咖啡机': '小家电', '空气炸锅': '小家电', '电饭煲': '小家电', '电压力锅': '小家电', '微波炉': '小家电',
    '电磁炉': '小家电', '电烤箱': '小家电', '烤箱': '小家电', '洗碗机': '小家电', '消毒柜': '小家电', '油烟机': '小家电',
    '燃气灶': '小家电', '净水器': '小家电', '加湿器': '小家电', '除湿机': '小家电', '空气净化器': '小家电', '电风扇': '小家电',
    '循环扇': '小家电', '取暖器': '小家电', '暖风机': '小家电', '挂烫机': '小家电', '熨斗': '小家电', '吸尘器': '小家电',
    '扫地机器人': '小家电', '洗地机': '小家电', '吹风机': '个护小电', '剃须刀': '个护小电', '电动牙刷': '个护小电',
    '冲牙器': '个护小电', '美容仪': '个护小电', '按摩仪': '个护小电', '筋膜枪': '个护小电', '台灯': '灯具', '落地灯': '灯具',
    '氛围灯': '灯具', '投影仪': '数码产品', '蓝牙音箱': '数码产品', '手机': '数码产品', '平板': '数码产品', '笔记本': '数码产品',
    '显示器': '数码产品', '键盘': '数码产品', '鼠标': '数码产品', '相机': '数码产品', '摄像机': '数码产品', '智能手表': '数码产品',
    '耳机': '数码产品', '音箱': '数码产品', '充电宝': '数码产品', '数据线': '数码产品', '充电器': '数码产品', '路由器': '数码产品',
    '摄像头': '数码产品', '保温杯': '家居用品', '水杯': '家居用品', '茶杯': '家居用品', '咖啡杯': '家居用品', '奶瓶': '家居用品',
    '饭盒': '家居用品', '锅具': '家居用品', '炒锅': '家居用品', '煎锅': '家居用品', '汤锅': '家居用品', '刀具': '家居用品',
    '砧板': '家居用品', '餐具': '家居用品', '收纳盒': '家居用品', '置物架': '家居用品', '衣架': '家居用品', '垃圾桶': '家居用品',
    '香薰机': '家居用品', '口红': '美妆个护', '面霜': '美妆个护', '精华': '美妆个护', '洗发水': '美妆个护', '沐浴露': '美妆个护',
    '化妆镜': '美妆个护', '化妆刷': '美妆个护', '卷发棒': '美妆个护', '直发器': '美妆个护', '脱毛仪': '美妆个护', '猫粮': '宠物用品',
    '狗粮': '宠物用品', '咖啡豆': '食品饮料',
  };
  const PRODUCT_NOUNS = Object.keys(PRODUCT_CAT).sort((a, b) => b.length - a.length);
  const MODIFIERS = ('不锈钢 高硼硅 便携式 充电式 插电式 多功能 全自动 半自动 大容量 小容量 大功率 小功率 可折叠 可拆卸 ' +
    '无线 智能 便携 迷你 家用 手持 台式 立式 卧式 静音 高速 可视 双层 新款 网红 同款 复古 奶油风 极简 高颜值 可爱 折叠 轻便 超薄 ' +
    '玻璃 透明 陶瓷 大号 小号 一键 家用型').split(' ').sort((a, b) => b.length - a.length);

  const SUBJECT_EXTRA = ('模特 女主播 男主播 主播 厨师 妈妈 爸爸 婴儿 宝宝 儿童 女孩 男孩 女生 男生 女性 男性 情侣 家庭 一家人 上班族 ' +
    '健身教练 运动员 瑜伽教练 理发师 医生 护士 双手 手 猫 狗 宠物 猫咪 小狗 橙子 柠檬 草莓 蓝莓 牛油果 西瓜 苹果 香蕉 葡萄 番茄 ' +
    '咖啡豆 冰块 水花 牛奶 面包 蛋糕 牛排 沙拉').split(' ');

  const DICTS = {
    '功能': ('榨汁 搅拌 破壁 研磨 打粉 绞肉 切菜 切丝 切片 剁馅 和面 打蛋 发泡 打奶泡 萃取 冲泡 滴漏 冷萃 意式 煮 蒸 炖 焖 煲汤 煮饭 煮粥 ' +
      '烘焙 烘烤 烤 炸 煎 炒 加热 保温 恒温 控温 制冷 制冰 冷藏 冷冻 解冻 发酵 杀菌 消毒 除菌 除螨 除湿 加湿 净化 除尘 吸尘 拖地 洗地 ' +
      '自清洁 清洗 烘干 风干 甩干 脱水 送风 摇头 扫风 定时 预约 调速 变速 变频 快充 充电 无线充 续航 蓝牙 联网 语音控制 智能控制 远程控制 ' +
      '一键启动 一键操作 一键清洗 自动清洗 自动断电 过热保护 防干烧 防滑 防烫 防水 防尘 防漏 防霉 防锈 易清洗 易清洁 可拆卸 可折叠 ' +
      '静音 降噪 低噪 出汁 出汁率高 省时 省力 一机多用 多功能 锁鲜 保鲜 真空 喷雾 蒸汽 榨油 刨冰 碎冰 制奶昔 做果汁 做豆浆 做辅食 煮茶 ' +
      '泡茶 烧水').split(' '),
    '颜色': ('白色 纯白 米白 奶白 象牙白 雪白 亮白 乳白 灰白 黑色 纯黑 哑光黑 磨砂黑 亮黑 炭黑 灰色 浅灰 深灰 高级灰 银灰 冷灰 暖灰 ' +
      '银色 金属银 金色 香槟金 玫瑰金 流光金 古铜色 红色 正红 酒红 砖红 中国红 朱砂红 珊瑚红 橘红 番茄红 粉色 浅粉 裸粉 樱花粉 蜜桃粉 ' +
      '珊瑚粉 芭比粉 玫瑰粉 蓝色 天蓝 浅蓝 深蓝 雾霾蓝 雾蓝 湖蓝 藏蓝 宝石蓝 克莱因蓝 牛仔蓝 婴儿蓝 绿色 墨绿 浅绿 深绿 牛油果绿 薄荷绿 ' +
      '草绿 橄榄绿 苹果绿 抹茶绿 祖母绿 军绿 豆绿 黄色 暖黄 鹅黄 姜黄 柠檬黄 明黄 杏黄 土黄 橙色 橘色 爱马仕橙 紫色 香芋紫 淡紫 薰衣草紫 ' +
      '棕色 深棕 浅棕 咖啡色 焦糖色 巧克力色 驼色 杏色 卡其色 米色 燕麦色 奶茶色 原木色 木色 裸色 透明 半透明 无色 彩色 多色 撞色 渐变色 纯色 奶油色').split(' '),
    '色调': ('暖色调 冷色调 暖调 冷调 暖色系 冷色系 中性色 中性色调 暖黄调 冷蓝调 奶油色调 莫兰迪色调 复古色调 胶片色调 电影色调 低饱和 高饱和 ' +
      '低对比 高对比 柔和 明亮 暗调 高调 低调 通透 清透 冷暖对比 暖光 冷光 自然光 柔和光 柔光 硬光 逆光 侧逆光 侧光 顶光 底光 顺光 窗光 ' +
      '阳光 晨光 夕阳光 黄昏光 灯光 氛围光 影棚光 布光 霓虹光 高光 光影 明暗 光影感 光感').split(' '),
    '风格': ('极简 极简主义 简约 现代 现代简约 北欧 北欧风 日式 日系 中式 新中式 国潮 复古 复古风 工业风 轻奢 法式 法式奶油 韩系 韩式 ins风 ' +
      '网红风 奶油风 侘寂风 原木风 田园风 森系 甜美 可爱风 暗黑风 赛博朋克 蒸汽波 波普 未来感 科技感 机械感 高级感 氛围感 电影感 杂志感 ' +
      '杂志风 大片感 商业摄影 产品摄影 静物摄影 场景摄影 人像摄影 写实 写实摄影 超写实 摄影 3D渲染 C4D 插画 手绘 水彩 油画 素描 扁平插画 ' +
      '像素风 极繁 巴洛克 古典 宜家风 无印风 性冷淡风').split(' '),
    '属性': ('便携 无线 智能 大容量 小容量 多功能 可拆卸 可折叠 一键操作 上扣式 隐藏式 一体式 分体式 食品级 母婴级 304不锈钢 不锈钢 高硼硅玻璃 ' +
      '玻璃 透明杯体 塑料 金属 木质 陶瓷 硅胶 皮革 布艺 磨砂 哑光 拉丝 镜面 烤漆 电镀 喷涂 钢琴烤漆 超薄 轻量化 人体工学 防滑底座 防烫手柄 ' +
      '静音 低噪 防水 耐用 易清洁 大功率 小功率 长续航 快充 Type-C 充电式 插电式 台式 手持 立式 卧式 迷你 大号 小号 双层 可视 全自动 半自动 ' +
      '高速 恒温 变频 无油 少油 免洗 免安装 可水洗 可机洗 防指纹 防刮 耐磨 耐高温 折叠 伸缩 旋转 升降 磁吸 卡扣 旋钮 触控 按键 数显 液晶屏 ' +
      'LED屏 语音 遥控 蓝牙 双档 多档 三档 无级变速').split(' '),
    '人群': ('上班族 白领 学生 大学生 中学生 宝妈 全职妈妈 职场妈妈 孕妇 婴儿 宝宝 儿童 幼儿 青少年 年轻人 女生 男生 女孩 男孩 女性 男性 情侣 ' +
      '新婚夫妻 夫妻 家庭 一家人 三口之家 独居青年 单身 租房族 健身人群 健身爱好者 运动人群 减肥人群 瑜伽爱好者 跑步爱好者 户外爱好者 露营人群 ' +
      '驴友 司机 车主 商务人士 中产 精致女性 爱美女性 宠物主 铲屎官 养宠家庭 咖啡爱好者 茶友 美食爱好者 下厨人群 厨房新手 料理达人 老人 长辈 ' +
      '父母 主妇 家庭主妇 自由职业者 设计师 摄影师 摄影爱好者 游戏玩家 数码控 极客 旅行者 游客 敏感肌人群 油皮 干皮 混油皮 痘痘肌 熬夜党 加班族 ' +
      '考研党 备考人群 母婴人群 亲子家庭 小户型家庭 租房人群 宿舍党 独居女性 独居男性 新手妈妈 新手爸妈 银发族 中老年 中老年人群').split(' '),
    '形容词': ('高级 精致 精美 小巧 迷你 轻盈 轻薄 超薄 柔软 柔和 自然 清新 清爽 通透 清透 清澈 细腻 光滑 圆润 饱满 鲜艳 明亮 干净 整洁 有序 ' +
      '整齐 对称 均衡 协调 统一 温馨 温暖 治愈 舒适 惬意 放松 安静 静谧 热闹 活泼 可爱 酷炫 帅气 优雅 大方 时尚 潮流 复古 怀旧 浪漫 梦幻 ' +
      '真实 逼真 鲜活 新鲜 美味 诱人 有食欲 多汁 酥脆 香浓 浓郁 丝滑 绵密 蓬松 立体 锐利 清晰 高清 超清 4K 8K 极致 极致细节 丰富 多样 ' +
      '简洁 干练 利落 大气 稳重 专业 现代感 柔和感 通透感 空气感 松弛感 唯美 清新自然 自然真实 写实感 细节丰富 层次分明 通透明亮 ' +
      '干净利落 高级质感 质感 品质感 质感细腻 明亮通透 鲜艳饱满 色彩丰富 构图饱满 画面干净 极简高级 低调奢华 奢华 朴素 质朴 ' +
      '自然质朴 温和 百搭 实用 好用 便捷 方便 轻松 高效 稳定 安全 健康 环保 节能 省钱 省心 耐用').split(' '),
    '分类': ('电商主图 主图 白底图 场景图 详情页 海报 横幅 Banner 种草图 宣传图 商品展示图 静物图 人像图 首图 轮播图 活动图 促销图 上新图 新品图 ' +
      '礼盒图 对比图 测评图 开箱图 教程图 使用场景图 微距 特写 浅景深 大光圈 长焦 广角 鱼眼 俯拍 俯视 平视 仰拍 45度角 正面 侧面 背面 局部特写 ' +
      '全景 留白 对称构图 居中构图 三分法构图 对角线构图 黄金分割 竖构图 横构图 方形构图 中心构图 框架构图').split(' '),
    '用途': ('商品展示 产品展示 展示细节 细节展示 卖点展示 卖点提炼 卖点传达 总结卖点 写详情页 详情页卖点 主图展示 首图吸睛 轮播展示 活动宣传 ' +
      '品牌宣传 品牌曝光 种草 带货 直播背景 节日促销 促销 上新 新品发布 测评 教程 开箱 包装展示 礼品赠送 节日送礼 送礼 自用 家用 办公用 户外用 ' +
      '旅行携带 随身携带 母婴使用 健身使用 厨房使用 清洁使用 个护使用 提升点击率 点击率 提升转化 转化率 增加信任 建立信任 突出卖点 突出主体 ' +
      '强调功能 展示使用场景 使用演示 对比展示 效果对比 功能演示 成分展示 参数展示 规格展示 材质展示 工艺展示 品牌故事 用户口碑 好评展示 ' +
      '销量展示 售后保障 正品保障 品质保障 安全认证 权威认证 获奖展示 新品推荐 爆款推荐 网红同款 明星同款 节日限定 限量款 礼盒装 组合装 ' +
      '套装展示 赠品展示 价格展示 优惠信息 满减活动 限时秒杀 预售 种草文案 朋友圈文案 小红书文案 抖音文案 电商详情页文案 详情页文案 主图文案 ' +
      '卖点文案 广告文案 宣传文案 吸睛标题 视频封面 短视频封面 直播间贴片 公众号配图 海报设计 包装设计 产品说明 使用说明 说明书 菜谱 食谱 ' +
      '教程步骤 步骤图 流程图 信息图 数据可视化 九宫格 拼图 多角度展示 360度展示 爆炸图 结构图 剖面图 内部结构 拆解图').split(' '),
    '品牌': ('戴森 小米 华为 荣耀 OPPO vivo 一加 美的 九阳 苏泊尔 格兰仕 飞利浦 松下 西门子 博世 摩飞 小熊 北鼎 德尔玛 追觅 石头 科沃斯 添可 ' +
      '徕芬 海尔 容声 格力 奥克斯 志高 长虹 康佳 TCL 创维 方太 老板 华帝 万和 林内 史密斯 3M 霍尼韦尔 飞科 超人 奔腾 荣事达 半球 新飞 澳柯玛 ' +
      '安吉尔 沁园 怡口 碧然德 象印 虎牌 膳魔师 乐扣乐扣 特百惠 双立人 爱仕达 炊大皇 张小泉 王麻子 云南白药 佳洁士 高露洁 舒适达 欧莱雅 ' +
      '雅诗兰黛 兰蔻 资生堂 珀莱雅 薇诺娜 完美日记 花西子 自然堂 百雀羚 相宜本草 蜂花 阿道夫 海飞丝 飘柔 潘婷 沙宣 清扬 力士 多芬 舒肤佳 ' +
      '蓝月亮 立白 雕牌 威露士 滴露 花王 帮宝适 好奇 尤妮佳 贝亲 新安怡 惠氏 爱他美 美赞臣 飞鹤 伊利 蒙牛 农夫山泉 元气森林 可口可乐 百事 雀巢').split(' '),
    '品类': ('小家电 大家电 厨房小电 厨房电器 生活电器 个护电器 个护小电 清洁电器 环境电器 数码产品 数码配件 手机配件 电脑配件 影音设备 智能家居 ' +
      '家居用品 家居好物 家纺 厨具 餐具 水具 杯壶 保温杯 收纳用品 清洁用品 个护美妆 美妆 护肤 彩妆 香水 洗护 个人护理 服饰 女装 男装 童装 ' +
      '内衣 鞋靴 箱包 配饰 珠宝 钟表 眼镜 食品 饮料 零食 生鲜 水果 酒水 茶叶 咖啡 母婴用品 玩具 童车 宠物用品 宠物食品 办公用品 文具 运动器材 ' +
      '健身器材 户外装备 露营装备 汽车用品 车载电器 医疗保健 保健用品 医疗器械 家装建材 灯具 家具 文创 礼品').split(' '),
    '氛围': ('温馨 温暖 治愈 居家 家居感 生活感 烟火气 高级感 轻奢感 科技感 未来感 专业感 品质感 仪式感 松弛感 氛围感 呼吸感 通透感 层次感 ' +
      '空间感 立体感 细节感 精致感 清新 清爽 自然 森系 田园 阳光 明媚 慵懒 惬意 舒适 安静 静谧 宁静 热闹 喜庆 节日 节日氛围 浪漫 梦幻 电影感 ' +
      '胶片感 复古感 怀旧 甜美 可爱 活力 动感 现代 都市 商务 高端 奢华 朴素 厨房 客厅 卧室 餐厅 书房 阳台 ' +
      '浴室 咖啡厅 办公室 沙滩 户外 露营 森林 海边 山野 庭院 花园 街拍 室内 室外 白天 夜晚 清晨 黄昏 傍晚 深夜 夏日 冬日 春季 秋季 圣诞 新年 ' +
      '春节 中秋 情人节 婚礼 派对 野餐 下午茶 早餐 午餐 晚餐 健身房 瑜伽室 游泳池 教室 图书馆 商场 店铺 市集 农场 工厂 实验室 摄影棚 影棚 ' +
      '纯色背景 渐变背景 虚化背景 浅色背景 深色背景').split(' '),
    '情感': ('愉悦 开心 快乐 幸福 满足 满意 温暖 温馨 治愈 放松 轻松 自在 安心 信任 信赖 放心 惊喜 惊艳 期待 向往 亲切 友好 真诚 热情 活力 ' +
      '自信 从容 优雅 浪漫 甜蜜 怀旧 思念 归属感 幸福感 获得感 安全感 专业 靠谱 有情绪价值 情绪价值 轻松愉悦 健康 安心感 ' +
      '舒心 惬意 感动 心动 喜爱 热爱 喜悦 兴奋 激动 平静 宁静 安逸 满足感 成就感 尊贵 奢华感 亲和力 趣味 趣味性 幽默 童趣 少女心 治愈感 ' +
      '松弛 松弛感 温暖感 温馨感 温情 关怀 陪伴 守护 贴心 用心 诚意 诚意感 节日气氛 喜庆感 团圆 祝福 感恩 ' +
      '怀旧感 年代感 故事感').split(' '),
    '视觉符号': ('水花 水滴 水珠 冰块 蒸汽 热气 烟雾 雾气 光斑 光晕 星光 闪光 反光 倒影 投影 阴影 光效 高光 木纹 大理石纹 纹理 绿植 植物 鲜花 ' +
      '花朵 叶片 树叶 水果 橙子 柠檬 草莓 蓝莓 牛油果 西瓜 苹果 香蕉 葡萄 番茄 咖啡豆 牛奶 面包 蛋糕 牛排 沙拉 logo 品牌logo 图标 标签 贴纸 ' +
      '边框 箭头 数字 文字 标题 水印 徽章 印章 丝带 礼盒 包装 包装盒 瓶身 瓶盖 杯身 杯盖 把手 旋钮 按键 屏幕 数显 指示灯 灯带 线条 波浪 气泡 ' +
      '星星 爱心 圆点 格子 条纹 彩虹 火焰 闪电 几何图形 三角形 圆形 方形 矩形 菱形 多边形 渐变色块 色块 底板 展台 圆台 底座 支架 背景板 道具 ' +
      '布景 桌布 餐垫 托盘 餐具 杯垫 蜡烛 花束 绿植盆栽 窗帘 百叶窗 纱帘 桌旗 木托盘 石台 水泥墙 白砖墙 瓷砖 人字纹 鱼骨纹 网格 网格线 参考线 ' +
      '分屏 拼贴 多宫格 圆形构图 画中画 标签贴 气泡框 对话框 横幅条 顶部标题 底部信息栏 角标 销量标签 价格标签 卖点标签 参数标签 放大镜 局部放大 ' +
      '细节放大 箭头指示 指示线 标注线 手绘箭头 手写体 字体 英文字体 书法字体').split(' '),
  };

  /* 显式标签（结构识别用）：如「主体：便携榨汁机，场景：白色厨房」 */
  const LABEL_CAT = {
    '主体': '主体', '产品': '产品', '功能': '功能', '卖点': '功能', '颜色': '颜色', '色调': '色调', '光线': '色调', '光影': '色调',
    '风格': '风格', '属性': '属性', '材质': '属性', '规格': '属性', '人群': '人群', '人物': '人群', '形容词': '形容词', '分类': '分类',
    '画面类型': '分类', '构图': '分类', '视角': '分类', '镜头': '分类', '用途': '用途', '目标': '用途', '品牌': '品牌', '品类': '品类',
    '氛围': '氛围', '场景': '氛围', '背景': '氛围', '情感': '情感', '情绪': '情感', '视觉符号': '视觉符号', '道具': '视觉符号',
    '元素': '视觉符号', '装饰': '视觉符号', '符号': '视觉符号',
  };
  /* 前后矛盾：同一画面里同时出现相反的两组词才提示（保守，只列真冲突的） */
  const CONTRA = [
    ['暖色调', '冷色调'], ['暖调', '冷调'], ['暖光', '冷光'], ['暖色系', '冷色系'], ['高饱和', '低饱和'], ['高对比', '低对比'],
    ['极简', '极繁'], ['白天', '夜晚'], ['白天', '深夜'], ['白色', '黑色'], ['写实', '插画'], ['室内', '户外'], ['正面', '背面'],
  ];
  const FILLERS = ['非常', '十分', '特别', '超级', '极其', '相当', '比较', '稍微', '有点', '一点点', '真的', '简直', '完全', '绝对', '更加', '更为', '尤为', '格外', '分外'];
  const STOP_COLOR = new Set(['颜色', '配色', '底色', '出色', '角色', '特色', '原色', '同色', '异色', '浅色', '深色', '亮色', '暗色', '暖色', '冷色', '填色', '上色', '着色', '染色', '褪色', '变色', '单色']);
  const STOP_STYLE = new Set(['风格', '微风', '作风', '台风', '屏风', '风扇', '风道', '风口', '风冷', '风干', '风机', '风罩', '风量', '风速', '风感', '风叶', '风轮', '风暖', '风幕', '暖风', '冷风', '送风', '出风', '进风', '风压', '风味', '风景', '风光', '风俗', '风靡']);
  const STOP_ATTR = new Set(['方式', '模式', '形式', '款式', '样式', '格式', '正式', '仪式', '公式', '等式', '算式', '句式', '程式', '版式', '体式', '中式', '西式', '日式', '美式', '欧式', '法式', '韩式', '意式', '英式', '德式', '泰式', '港式', '台式', '开放式', '半开放式']);

  function norm(s) { return String(s == null ? '' : s); }
  function low(s) { return /[A-Za-z]/.test(s) ? s.toLowerCase() : s; }
  function wordLen(w) { return Array.from(w).length; }
  function cleanWord(w) {
    const x = norm(w).replace(/[\s,，。.、;；:：!！?？()（）\[\]【】"“”'‘’]+/g, '');
    if (!x) return '';
    if (wordLen(x) > MAX_LEN) return '';
    if (!/[A-Za-z0-9\u3400-\u9fff]/.test(x)) return '';
    return x;
  }

  /* 在文本里找词（英文不分大小写；返回所有出现位置） */
  function findPositions(hayLow, word) {
    const w = low(word);
    const out = [];
    if (!w) return out;
    let from = 0;
    while (from <= hayLow.length - w.length) {
      const i = hayLow.indexOf(w, from);
      if (i < 0) break;
      out.push(i);
      from = i + w.length;
    }
    return out;
  }

  /* 同一类内去掉互相重叠/重复的词：长词优先（如「写实摄影」优先于「写实」），同词只留一个，按出现顺序排 */
  function resolveHits(hits) {
    const sorted = hits.slice().sort((a, b) => (b.len - a.len) || (a.pos - b.pos));
    const kept = [];
    const seen = new Set();
    for (const h of sorted) {
      if (!h.w || seen.has(h.w)) continue;
      const a = h.pos, b = h.pos + h.len;
      let overlap = false;
      for (const k of kept) {
        if (a < k.pos + k.len && b > k.pos) { overlap = true; break; }
      }
      if (overlap) continue;
      seen.add(h.w);
      kept.push(h);
    }
    kept.sort((a, b) => a.pos - b.pos || b.len - a.len);
    return kept;
  }

  function dictHits(cat, textLow, list) {
    const hits = [];
    const words = list || DICTS[cat] || [];
    for (const w of words) {
      const cw = cleanWord(w);
      if (!cw) continue;
      const pos = findPositions(textLow, cw);
      if (!pos.length) continue;
      // 颜色/风格/属性里的单字「色/风/式」由扩展规则处理，这里只按词库整词匹配
      hits.push({ w: cw, pos: pos[0], len: low(w).length });
    }
    return resolveHits(hits);
  }

  /* 主体 / 产品 / 品类：识别产品名词（含前面的修饰词，如 便携+榨汁机），自动推品类（如 榨汁机→小家电） */
  function findProducts(text, textLow) {
    const raw = [];
    for (const noun of PRODUCT_NOUNS) {
      const npos = findPositions(textLow, noun);
      for (const i of npos) {
        let mod = '';
        const pre = text.slice(Math.max(0, i - 4), i);
        for (const m of MODIFIERS) {
          if (pre.endsWith(m)) { mod = m; break; }
        }
        let phrase = mod + noun;
        if (mod && mod.endsWith(noun.slice(0, 1)) && wordLen(phrase) > MAX_LEN) phrase = noun;
        if (wordLen(phrase) > MAX_LEN) { mod = ''; phrase = noun; }
        raw.push({ w: phrase, pos: i - mod.length, len: wordLen(phrase), base: noun, nounPos: i, cat: PRODUCT_CAT[noun] || '小家电' });
      }
    }
    // 重叠时保留长者（「电烤箱」优先于「烤箱」；「便携榨汁机」优先于「榨汁机」）
    raw.sort((a, b) => (b.len - a.len) || (a.pos - b.pos));
    const kept = [];
    for (const h of raw) {
      if (kept.some((k) => h.pos < k.pos + k.len && h.pos + h.len > k.pos)) continue;
      kept.push(h);
    }
    kept.sort((a, b) => a.pos - b.pos);
    // 同一短语只留一次
    const uniq = [];
    const seen = new Set();
    for (const k of kept) {
      if (seen.has(k.w)) continue;
      seen.add(k.w);
      uniq.push(k);
    }
    return uniq;
  }

  function cleanText(raw) {
    return norm(raw)
      .replace(/\{\{[^{}]*\}\}/g, ' ')            // 去掉 {{变量}} 占位符，避免把变量名当关键词
      .replace(/--[A-Za-z]+(?:\s+[^\s,，;；]+)?/g, ' ') // 去掉 --ar 3:4 这类的工具参数
      .replace(/[（(]\s*([^()（）]+?)\s*[:：]\s*[\d.]+\s*[)）]/g, '$1') // (word:1.2) 权重写法只留词
      .replace(/[（(]/g, '，').replace(/[)）]/g, '，')
      .replace(/\r?\n+/g, '，');
  }

  /* 结构识别：显式「标签：内容」抽取（如 主体：便携榨汁机，场景：白色厨房） */
  function parseStructure(text) {
    const map = {};
    const order = [];
    const re = /(?:^|[，。；;,.\n])\s*([\u4e00-\u9fa5]{2,4})\s*[：:]\s*([^，。；;,\n]+)/g;
    let m;
    while ((m = re.exec(text))) {
      const cat = LABEL_CAT[m[1]];
      if (!cat) continue;
      if (!order.includes(cat)) order.push(cat);
      if (!map[cat]) map[cat] = [];
      for (const seg of m[2].split(/[、/|｜,，\s]+|(?:与|和|及|或)(?=[\u4e00-\u9fa5A-Za-z])/)) {
        const w = cleanWord(seg);
        if (w && !map[cat].includes(w)) map[cat].push(w);
      }
    }
    return { map, order };
  }

  /* 强力模式扩展：X色 / X风 / X式（词库没覆盖到的写法按规则兜底） */
  function extraRegexHits(cat, text) {
    const out = [];
    // 只在「词的开头」匹配（前面不能紧跟文字），避免从「洛丽塔风」「暖色调与冷色调」中间截出错词
    if (cat === '颜色') {
      const re = /(?<![A-Za-z0-9\u4e00-\u9fa5])([\u4e00-\u9fa5]{1,2}色)(?![调彩系])/g;
      let m;
      while ((m = re.exec(text))) {
        const w = m[1];
        if (STOP_COLOR.has(w) || w.length < 2 || /^[与和及或的为是偏带呈有含着以于在用配加变到成]/.test(w)) continue;
        out.push({ w, pos: m.index, len: low(w).length });
      }
    } else if (cat === '风格') {
      const re = /(?<![A-Za-z0-9\u4e00-\u9fa5])([\u4e00-\u9fa5]{1,2}风)/g;
      let m;
      while ((m = re.exec(text))) {
        const w = m[1];
        if (STOP_STYLE.has(w)) continue;
        out.push({ w, pos: m.index, len: low(w).length });
      }
    } else if (cat === '属性') {
      const re = /(?<![A-Za-z0-9\u4e00-\u9fa5])([\u4e00-\u9fa5A-Za-z]{1,3}式)/g;
      let m;
      while ((m = re.exec(text))) {
        const w = m[1];
        if (STOP_ATTR.has(w)) continue;
        out.push({ w, pos: m.index, len: low(w).length });
      }
    }
    return out;
  }

  function countOccur(textLow, w) {
    return findPositions(textLow, w).length;
  }

  /**
   * 提取关键词
   * @param {string} raw 正向提示词（或标题）
   * @param {object} opts { level:'light'|'std'|'strong', structure, dup, contra, missing }
   * @returns {{level, byCat, has, missing, missCats, notes, contradictions, dups, fillers, structure, empty: boolean}}
   */
  function extract(raw, opts) {
    const o = Object.assign({ level: 'std', structure: true, dup: true, contra: true, missing: true }, opts || {});
    const level = LEVELS[o.level] ? o.level : 'std';
    const limit = LEVELS[level].limit;
    const rawText = norm(raw);
    const text = cleanText(rawText);
    const textLow = low(text);
    const structure = o.structure ? parseStructure(text) : { map: {}, order: [] };
    const products = findProducts(text, textLow);

    const byCat = {};
    for (const cat of CATEGORIES) {
      if (level === 'light' && !LIGHT_CATS.has(cat)) { byCat[cat] = []; continue; }
      let hits = [];
      if (cat === '主体') {
        if (products.length) hits = products.map((p) => ({ w: p.w, pos: p.pos, len: p.len }));
        else hits = dictHits('主体', textLow, SUBJECT_EXTRA);
      } else if (cat === '产品') {
        hits = products.map((p) => ({ w: p.w, pos: p.pos, len: p.len }));
      } else if (cat === '品类') {
        const bases = products.map((p) => ({ w: p.base, pos: p.nounPos, len: low(p.base).length }));
        const cats = [];
        const seenCat = new Set();
        for (const p of products) {
          if (p.cat && !seenCat.has(p.cat)) { seenCat.add(p.cat); cats.push({ w: p.cat, pos: p.nounPos + p.base.length, len: low(p.cat).length }); }
        }
        const dict = dictHits(cat, textLow);
        // 品类 = 产品基础名词 + 推断品类 + 词库显式词；同一词去重
        const all = bases.concat(cats, dict);
        const seenW = new Set();
        hits = all.filter((h) => { const k = h.w; if (seenW.has(k)) return false; seenW.add(k); return true; })
          .sort((a, b) => a.pos - b.pos || b.len - a.len);
      } else {
        hits = dictHits(cat, textLow);
      }
      if (level === 'strong') hits = resolveHits(hits.concat(extraRegexHits(cat, text)));

      // 结构识别：显式标签值优先放前面
      const explicit = (structure.map[cat] || []).map((w, i) => ({ w, pos: -1000 + i, len: low(w).length }));
      const merged = explicit.concat(hits);
      const seenW = new Set();
      const clean = [];
      for (const h of merged) {
        const w = cleanWord(h.w);
        if (!w || seenW.has(w)) continue;
        seenW.add(w);
        clean.push({ w, pos: h.pos, len: low(w).length });
      }
      byCat[cat] = clean.slice(0, limit).map((h) => h.w);
    }

    const has = CATEGORIES.filter((c) => byCat[c].length).length;
    const missCats = CATEGORIES.filter((c) => !byCat[c].length);
    const notes = [];

    // 前后矛盾：整段提示词里同时出现相反词
    let contradictions = [];
    if (o.contra) {
      for (const [a, b] of CONTRA) {
        if (findPositions(textLow, a).length && findPositions(textLow, b).length) contradictions.push(`${a} ↔ ${b}`);
      }
      if (contradictions.length) notes.push({ k: 'warn', text: `前后矛盾：${contradictions.join('；')}，请确认要保留哪一个` });
    }

    // 重复与废话
    let dups = [], fillers = [];
    if (o.dup) {
      const words = new Set();
      CATEGORIES.forEach((c) => (byCat[c] || []).forEach((w) => words.add(w)));
      words.forEach((w) => { if (countOccur(textLow, w) > 1) dups.push(w); });
      FILLERS.forEach((f) => {
        const n = countOccur(textLow, f);
        if (n > 0) fillers.push(`${f}×${n}`);
      });
      if (dups.length || fillers.length) {
        const bits = [];
        if (dups.length) bits.push(`合并重复词 ${dups.slice(0, 5).join('、')}${dups.length > 5 ? ' 等' : ''}`);
        if (fillers.length) bits.push(`忽略程度词 ${fillers.slice(0, 4).join('、')}${fillers.length > 4 ? ' 等' : ''}`);
        notes.push({ k: 'info', text: `重复与废话：${bits.join('；')}（每个词只保留一个）` });
      }
    }

    // 结构识别结果
    if (o.structure) {
      if (structure.order.length) notes.push({ k: 'info', text: `结构：${structure.order.join(' → ')}` });
      else notes.push({ k: 'info', text: '结构：没有「主体：…」这类显式标签，按普通句式提取' });
    }

    // 缺失信息
    if (o.missing && missCats.length) {
      notes.push({ k: 'info', text: `缺失信息：${missCats.slice(0, 6).join('、')}${missCats.length > 6 ? ` 等 ${missCats.length} 类` : ''}未提及` });
    }

    return {
      level, byCat,
      has, missing: missCats.length, missCats,
      notes, contradictions, dups, fillers,
      structure: structure.order,
      empty: !text.trim(),
    };
  }

  /* ============================================================
     v0.4.3 智能填充：分析正向提示词里的 品牌 / 品类 / 主体 / 视觉符号 / 整体画面类型，
     按「品牌-品类-主体-视觉符号」顺序组合成标签（每个 ≤ 8 字 · 自动去重 / 去近似），
     没有命中任何一类时返回 reason='no-keywords'，由界面提示手动输入。
     ============================================================ */
  const SMART_DIMS = [
    { key: 'brand', cat: '品牌' },
    { key: 'category', cat: '品类' },
    { key: 'subject', cat: '主体' },
    { key: 'visual', cat: '视觉符号' },
    { key: 'scene', cat: '分类' }, // 整体画面类型（电商主图 / 白底图 / 海报 / 场景图…）
  ];
  /* 近似意思分组：同一组里只保留先出现的那个词（组合前再去重一次） */
  const SMART_SYN = [
    ['水花', '水珠', '水滴'], ['蒸汽', '热气', '雾气'], ['光斑', '光晕', '光效'],
    ['绿植', '植物', '绿植盆栽', '盆栽'], ['鲜花', '花朵', '花束'], ['冰块', '冰'],
    ['电商主图', '主图', '商品主图', '首图'], ['白底图', '白底'], ['场景图', '使用场景图'],
    ['详情页', '详情页图', '详情图'], ['海报', '海报设计', '宣传海报'], ['种草图', '种草主图'],
    ['小家电', '厨房小电', '厨房电器', '生活电器'], ['数码产品', '数码配件'],
  ];
  const SMART_SYN_KEY = (() => {
    const m = new Map();
    SMART_SYN.forEach((g, i) => {
      g.forEach((w) => { m.set(w, 'syn' + i); m.set(low(w), 'syn' + i); });
    });
    return m;
  })();
  const smartKey = (w) => SMART_SYN_KEY.get(w) || SMART_SYN_KEY.get(low(w)) || low(w);
  const smartLen = (w) => Array.from(w).length;
  /* 近似 / 重复：完全相同、同义词组，或一个包含另一个（「便携榨汁机」≈「榨汁机」） */
  function smartNear(a, b) {
    if (!a || !b) return false;
    if (a === b || smartKey(a) === smartKey(b)) return true;
    return smartLen(a) >= 2 && smartLen(b) >= 2 && (a.includes(b) || b.includes(a));
  }

  function smartFill(raw) {
    const rawText = norm(raw).trim();
    if (!rawText) return { ok: false, reason: 'empty', dims: {}, tags: [] };
    const r = extract(rawText, { level: 'strong', structure: true, dup: true, contra: false, missing: false });
    const pool = [];
    for (const d of SMART_DIMS) {
      for (const w0 of (r.byCat[d.cat] || [])) {
        const w = cleanWord(w0);
        if (!w || smartLen(w) > MAX_LEN) continue;
        let hit = -1;
        for (let i = 0; i < pool.length; i++) {
          if (smartNear(pool[i].w, w)) { hit = i; break; }
        }
        if (hit < 0) { pool.push({ w, dim: d.key }); continue; }
        // 近似 / 重复：保留更长、更具体的词；等长保留靠前维度（品牌→品类→主体→视觉符号→画面类型）
        if (smartLen(w) > smartLen(pool[hit].w)) pool[hit] = { w, dim: d.key };
      }
    }
    const dims = { brand: [], category: [], subject: [], visual: [], scene: [] };
    for (const it of pool) dims[it.dim].push(it.w);
    dims.brand = dims.brand.slice(0, 2);
    dims.category = dims.category.slice(0, 2);
    dims.subject = dims.subject.slice(0, 2);
    dims.visual = dims.visual.slice(0, 3);
    dims.scene = dims.scene.slice(0, 2);
    const totalWords = Object.values(dims).reduce((n, a) => n + a.length, 0);
    if (!totalWords) return { ok: false, reason: 'no-keywords', dims, tags: [] };

    const order = SMART_DIMS.map((d) => d.key);
    const chain = order.map((k) => ({ k, w: dims[k][0] })).filter((x) => x.w);
    const tags = [];
    const addTag = (words) => {
      if (!words || !words.length) return false;
      const t = words.join('-');
      if (!t || smartLen(t) > MAX_LEN) return false;
      if (!/^[A-Za-z0-9\u3400-\u9fff-]+$/.test(t)) return false;
      if (tags.includes(t)) return false;
      tags.push(t);
      return true;
    };

    // 1) 主链路 [品牌, 品类, 主体, 视觉符号, 画面类型] 的连续组合：品牌优先 → 覆盖维度多优先
    const combos = [];
    for (let len = 4; len >= 2; len--) {
      for (let i = 0; i + len <= chain.length; i++) {
        const part = chain.slice(i, i + len);
        const t = part.map((x) => x.w).join('-');
        if (smartLen(t) <= MAX_LEN) combos.push({ i, len, t, part });
      }
    }
    combos.sort((a, b) => {
      const ab = a.part.some((x) => x.k === 'brand') ? 0 : 1;
      const bb = b.part.some((x) => x.k === 'brand') ? 0 : 1;
      return ab - bb || b.len - a.len || a.i - b.i || smartLen(a.t) - smartLen(b.t);
    });
    combos.slice(0, 4).forEach((c) => addTag(c.part.map((x) => x.w)));

    // 2) 其他视觉符号（第 2 个起）分别和相邻的主体 / 品类 / 品牌 或 画面类型 组合
    const vIdx = chain.findIndex((x) => x.k === 'visual');
    if (vIdx >= 0 && dims.visual.length > 1) {
      const prev = vIdx > 0 ? chain[vIdx - 1] : null;
      const next = chain[vIdx + 1] || null;
      dims.visual.slice(1).forEach((v) => {
        if (prev) addTag([prev.w, v]);
        if (next) addTag([v, next.w]);
      });
    }

    // 3) 只有单一维度、或词太长拼不进 8 字：退回单个关键词（已经过去重 / 近似）
    if (!tags.length) {
      order.forEach((k) => {
        dims[k].forEach((w) => { if (tags.length < 4) addTag([w]); });
      });
    } else if (dims.scene[0] && !tags.some((t) => t.indexOf(dims.scene[0]) >= 0) && tags.length < 5) {
      // 画面类型没进任何组合时单独补上，方便按 主图 / 海报 / 详情页 检索
      addTag([dims.scene[0]]);
    }

    const out = tags.slice(0, 5);
    return { ok: out.length > 0, reason: out.length ? '' : 'no-keywords', dims, tags: out };
  }

  /* v0.4.4 标题智能填充：取正向提示词里最靠前的两段（主体 + 一个修饰/场景），用「 · 」拼成标题，默认最多 20 字。
     跳过纯背景 / 出图类型 / 泛泛质量词（白色背景、电商主图、高清、高级感…）；标题已有内容时由界面层追加在后面。 */
  const TITLE_MAX = 20;
  const TITLE_SEP = ' · ';
  const TITLE_SKIP = /^(?:(?:纯白|纯黑|哑光黑|亮白|奶白|米白|浅灰|深灰|高级灰|浅色|深色|纯色|单色|彩色|透明|白色|灰色|黑色|渐变)?背景(?:图|墙)?|(?:电商)?主图|详情页(?:图)?|场景图|产品图|产品展示|白底图?|3D渲染|C4D|超高清?|高清|4K|8K|16K|高细节|细节丰富|精细|高级感|高级质感|质感|极简风格|简约风格)$/i;
  function cleanTitlePart(s) {
    return norm(s)
      .replace(/^[\s"'“”‘’「」『』()（）\[\]【】#＃]+|[\s"'“”‘’「」『』()（）\[\]【】#＃]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function smartTitle(raw, maxLen) {
    const cap = Number.isFinite(Number(maxLen)) && Number(maxLen) >= 4 ? Math.floor(Number(maxLen)) : TITLE_MAX;
    const text = norm(raw).trim();
    if (!text) return { ok: false, reason: 'empty', title: '', base: '', desc: '', clauses: [] };
    let parts = text.split(/[，,。；;、\r\n|]+/).map(cleanTitlePart).filter(Boolean);
    // 没写逗号/分号时（如空格分隔的词组）再按空白拆
    if (parts.length <= 1) parts = text.split(/\s+/).map(cleanTitlePart).filter(Boolean);
    parts = parts.filter((p) => /[A-Za-z0-9\u3400-\u9fff]/.test(p));
    if (!parts.length) return { ok: false, reason: 'no-text', title: '', base: '', desc: '', clauses: [] };
    const cut = (s) => (smartLen(s) <= cap ? s : Array.from(s).slice(0, cap).join('').trim());
    // 主体：跳过纯背景/出图类型/泛泛质量词，取靠前的有效段；全是这类词时退回第一段
    const hit = parts.findIndex((p) => !TITLE_SKIP.test(p));
    const baseIdx = hit >= 0 ? hit : 0;
    const base = cut(parts[baseIdx]);
    // 修饰/场景：按原顺序找第一个能塞进字数上限、又不和主体重复/近似的描述，最多补 1 个
    let desc = '';
    for (let i = 0; i < parts.length; i++) {
      if (i === baseIdx) continue;
      const w = parts[i];
      if (!w || TITLE_SKIP.test(w)) continue;
      if (smartNear(base, w)) continue;
      if (smartLen(base + TITLE_SEP + w) > cap) continue;
      desc = w;
      break;
    }
    const title = desc ? base + TITLE_SEP + desc : base;
    return { ok: true, reason: '', title, base, desc, clauses: parts };
  }

  return { CATEGORIES, LEVELS, MAX_LEN, extract, smartFill, TITLE_MAX, smartTitle };
});
