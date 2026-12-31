/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/**
 * 第一版的规则库：8 类画面模板 + 主体子级槽位。
 * 这里是数据驱动的核心，后续加词、加类型、调权重只需要改这张表。
 */

const T = (terms, weight = 1) => Object.fromEntries(terms.map((term) => [term, weight]));
const merge = (...parts) => Object.assign({}, ...parts);

/* ------------------------------ 通用字段规则 ------------------------------ */

export const FIELD_RULES = {
  pose: {
    terms: merge(
      T(["姿势", "姿态", "动作", "站姿", "坐姿", "回眸", "侧身", "侧脸", "正面", "背影", "仰望", "抬头", "低头", "眺望", "倚靠", "靠着", "坐在", "站在", "躺着", "倚在", "蹲着", "回望", "挥手", "奔跑", "行走", "漫步", "起舞", "跳跃", "拥抱"], 1.4),
      T(["sitting", "standing", "walking", "running", "posing", "looking at camera", "side profile", "back view", "full body", "upper body", "from behind"], 1.5),
    ),
  },
  action: {
    terms: merge(
      T(["动作", "正在", "正在做", "奔跑", "行走", "漫步", "骑行", "跳舞", "飞翔", "游动", "嬉戏", "进食", "发呆", "看向", "望向", "仰头", "低头", "伸手", "举起", "抱着", "骑", "行走在", "走在", "站在", "坐在", "飞翔在"], 1.4),
      T(["running", "walking", "flying", "jumping", "sitting", "standing", "riding", "swimming", "looking at", "posing"], 1.5),
    ),
  },
  light: {
    terms: merge(
      T(["光线", "灯光", "照明", "布光", "晨光", "朝阳", "夕阳", "余晖", "落日余晖", "日光", "月光", "星光", "阳光", "暖光", "冷光", "柔光", "硬光", "顶光", "侧光", "逆光", "顺光", "轮廓光", "边缘光", "补光", "自然光", "霓虹", "霓虹灯", "烛光", "光晕", "光斑", "光影", "阴影", "丁达尔", "丁达尔效应", "聚光灯", "舞台灯", "窗光", "金色时刻", "蓝调时刻"], 1.5),
      T(["daylight", "sunlight", "moonlight", "soft light", "soft lighting", "hard light", "rim light", "backlight", "backlighting", "neon light", "neon lights", "studio lighting", "dramatic lighting", "cinematic lighting", "volumetric lighting", "golden hour", "blue hour", "lamp light", "candlelight", "glow", "glowing", "morning light", "evening light", "warm light", "golden light", "soft golden light"], 1.6),
    ),
  },
  background: {
    terms: merge(
      T(["背景", "环境是", "周围环境", "场景是", "街道", "街景", "城市", "老街", "小巷", "窗外", "室内", "室外", "户外", "远处是", "身后是", "房间", "咖啡馆", "咖啡店", "书店", "花园", "公园", "操场", "车站", "地铁站", "码头", "市场", "商场", "庭院", "阳台", "客厅", "卧室", "厨房"], 1.4),
      T(["background", "in the background", "street", "city", "outdoors", "indoors", "room", "cafe", "park", "garden", "forest background", "setting"], 1.5),
    ),
  },
  lens: {
    terms: merge(
      T(["镜头", "焦段", "光圈", "景深", "浅景深", "深景深", "大光圈", "虚化", "背景虚化", "微距", "广角", "超广角", "长焦", "鱼眼", "俯拍", "仰拍", "平视", "俯视", "仰视", "特写", "全景", "中景", "近景", "远景", "低角度", "高角度", "低机位", "高机位", "视角", "构图", "三分法", "对称构图", "居中构图", "引导线构图", "留白", "黄金分割", "对焦", "散景", "透视", "俯视角", "等距视角", "横向构图", "竖向构图"], 1.5),
      T(["35mm", "50mm", "85mm", "24mm", "70-200mm", "macro", "wide angle", "wide-angle", "ultra wide", "telephoto", "bokeh", "depth of field", "shallow depth of field", "close-up", "closeup", "full shot", "medium shot", "low angle", "high angle", "bird's-eye view", "top-down view", "isometric", "rule of thirds", "symmetrical composition", "centered composition", "from above", "fisheye"], 1.6),
    ),
  },
  style: {
    terms: merge(
      T(["风格", "摄影", "写真", "人像摄影", "风光摄影", "胶片摄影", "电影感", "电影级", "电影质感", "胶片感", "胶片色调", "色调", "色彩", "撞色", "低饱和", "高饱和", "莫兰迪色", "复古", "日系", "韩系", "国风", "古风", "新中式", "油画", "水墨", "水彩", "粉彩", "插画", "绘本", "动漫", "二次元", "赛博朋克", "蒸汽波", "极简", "极简主义", "写实", "超写实", "照片级", "像素风", "像素艺术", "波普艺术", "浮世绘", "印象派", "超现实主义", "工业风", "侘寂风", "奶油风", "原木风", "北欧风", "中古风", "法式复古", "美式复古", "时尚大片", "杂志封面", "商业摄影", "产品摄影", "纪实", "街头摄影"], 1.5),
      T(["photorealistic", "photo-realistic", "realistic", "cinematic", "filmic", "film look", "film grain", "35mm film", "editorial", "fashion editorial", "fashion photography", "portrait photography", "street photography", "product photography", "still life", "illustration", "anime", "manga style", "oil painting", "watercolor", "cyberpunk", "minimalist", "minimalism", "vintage", "retro style", "pop art", "impressionism", "surrealism", "pixel art", "industrial style", "japandi", "nordic style", "wabi-sabi"], 1.6),
    ),
  },
  detail: {
    terms: merge(
      T(["细节", "质感", "纹理", "高清", "超高清", "清晰", "锐利", "丰富", "细腻", "精致", "真实感", "毛发细节", "皮肤纹理", "颗粒感", "颗粒", "层次", "层次感", "高画质", "画质", "质量", "杰作", "精品"], 1.4),
      T(["high detail", "highly detailed", "ultra detailed", "detailed", "intricate", "fine details", "sharp focus", "crisp", "8k", "4k", "8K", "4K", "UHD", "HDR", "RAW photo", "masterpiece", "best quality", "high quality", "high resolution"], 1.6),
    ),
  },
  mood: {
    terms: merge(
      T(["氛围", "情绪", "宁静", "安静", "静谧", "温馨", "温暖", "神秘", "浪漫", "压抑", "梦幻", "治愈", "孤独", "苍凉", "史诗", "紧张", "欢乐", "喜悦", "怀旧", "慵懒", "松弛", "故事感", "烟火气", "氛围感", "空灵", "冷清", "热闹", "热烈"], 1.4),
      T(["atmospheric", "moody", "serene", "dreamy", "romantic", "cozy", "dramatic mood", "epic", "lonely", "nostalgic", "peaceful", "calm atmosphere", "cinematic mood", "vibe"], 1.5),
    ),
  },
  material: {
    terms: merge(
      T(["材质", "贴图", "纹理", "表面", "玻璃", "金属", "黄铜", "不锈钢", "铝合金", "木质", "木材", "原木", "胡桃木", "橡木", "混凝土", "水泥", "陶瓷", "瓷砖", "大理石", "磨砂", "哑光", "亮面", "透明", "半透明", "拉丝", "镜面", "粗糙", "光滑", "树脂", "亚克力", "皮革", "布艺", "丝绒", "黄铜质感", "金属质感", "质感"], 1.3),
      T(["pbr", "subsurface scattering", "roughness", "glossy", "matte", "metallic", "translucent", "transparent", "glass", "concrete", "ceramic", "wooden texture", "wood texture", "fabric texture", "material"], 1.6),
    ),
  },
  renderer: {
    terms: merge(
      T(["Octane", "Octane Render", "Redshift", "Blender", "Cinema 4D", "C4D", "3ds Max", "Maya", "V-Ray", "Vray", "VRay", "Corona", "Cycles", "Unreal Engine", "UE5", "UE4", "D5 Render", "D5", "KeyShot", "Arnold", "渲染器", "渲染引擎", "光线追踪"], 2.2),
    ),
  },
  quality: {
    terms: merge(
      T(["8K", "8k", "4K", "4k", "超高清", "UHD", "HDR", "最高画质", "大师级", "高精度", "高细节", "超高分辨率", "超高细节", "最佳画质", "杰作", "masterpiece", "best quality", "ultra detailed", "ultra-detailed", "highly detailed", "high detail", "high resolution", "8k resolution", "4k resolution", "octane render"], 1.8),
    ),
  },
  layout: {
    terms: merge(
      T(["布局", "动线", "户型", "分区", "方正", "紧凑", "通透", "开放式", "干湿分离", "对称布局", "收纳", "功能分区", "洄游动线", "餐客一体", "客餐厅一体", "南北通透", "动静分区"], 1.8),
      T(["layout", "open plan", "open-plan", "floor plan", "zoning", "flow", "storage"], 1.6),
    ),
  },
  furniture: {
    terms: merge(
      T(["家具", "陈设", "沙发", "茶几", "餐桌", "餐椅", "椅子", "书桌", "办公桌", "床", "床头", "柜子", "橱柜", "衣柜", "书架", "电视柜", "边几", "吊灯", "台灯", "壁灯", "绿植", "盆栽", "花艺", "挂画", "装饰画", "抱枕", "窗帘", "地毯", "摆件", "餐桌上的", "壁炉"], 1.6),
      T(["sofa", "couch", "coffee table", "dining table", "chair", "desk", "bed", "cabinet", "wardrobe", "bookshelf", "tv stand", "side table", "chandelier", "table lamp", "floor lamp", "wall lamp", "potted plant", "rug", "carpet", "curtain", "cushion", "shelf"], 1.6),
    ),
  },
};

const common = {
  person: ["pose", "light", "background", "lens", "style", "detail", "mood"],
  landscape: ["light", "lens", "style", "detail", "mood", "background"],
  animal: ["pose", "action", "light", "background", "lens", "style", "detail", "mood"],
  product: ["material", "light", "background", "lens", "style", "detail", "mood"],
  scene: ["action", "light", "background", "lens", "style", "detail", "mood"],
  render: ["material", "light", "renderer", "quality", "lens", "background", "style", "detail", "mood"],
  space: ["layout", "furniture", "material", "light", "lens", "style", "detail", "mood"],
  generic: ["action", "light", "background", "lens", "style", "detail", "mood"],
};

/* ------------------------------ 主体子级槽位 ------------------------------ */

export const CHILD_SLOTS = {
  // 人物 / 模特主体子级：按「五官表情 / 发型 / 服装 / 姿态」四类归纳。
  "p.face": { id: "p.face", module: "person", name: "五官表情", addPrefix: "", accent: "coral" },
  "p.hair": { id: "p.hair", module: "person", name: "发型", addPrefix: "留着", accent: "mauve" },
  "p.outfit": { id: "p.outfit", module: "person", name: "服装", addPrefix: "穿着", accent: "rose" },
  "p.pose": { id: "p.pose", module: "person", name: "姿态", addPrefix: "", accent: "teal" },

  "l.sky": { id: "l.sky", module: "landscape", name: "天空", addPrefix: "", accent: "sky" },
  "l.ground": { id: "l.ground", module: "landscape", name: "地面", addPrefix: "", accent: "earth" },
  "l.buildings": { id: "l.buildings", module: "landscape", name: "建筑", addPrefix: "", accent: "slate" },
  "l.mountains": { id: "l.mountains", module: "landscape", name: "山体", addPrefix: "", accent: "mint" },
  "l.forest": { id: "l.forest", module: "landscape", name: "森林", addPrefix: "", accent: "forest" },
  "l.green": { id: "l.green", module: "landscape", name: "绿植", addPrefix: "", accent: "lime" },
  "l.people": { id: "l.people", module: "landscape", name: "人物", addPrefix: "", accent: "peach" },
  "l.water": { id: "l.water", module: "landscape", name: "水面", addPrefix: "", accent: "aqua" },
  "l.rocks": { id: "l.rocks", module: "landscape", name: "岩石", addPrefix: "", accent: "stone" },
  "l.path": { id: "l.path", module: "landscape", name: "山路", addPrefix: "", accent: "sand" },
  "l.animals": { id: "l.animals", module: "landscape", name: "动物", addPrefix: "", accent: "amber" },
};

/* ------------------------------ 模板定义 ------------------------------ */

const fields = (labels, keys) => keys.map((key) => ({ key, label: labels[key] || key, ruleKey: key }));

export const TEMPLATES = {
  person: {
    id: "person",
    name: "人物摄影",
    icon: "person",
    accent: "#985573",
    soft: "#F8EAF0",
    description: "人像 · 写真 · 时尚大片",
    keywords: merge(
      T(["女孩", "女子", "女人", "女生", "少女", "女性", "美女", "女神", "新娘", "女孩儿", "小男孩", "女孩纸", "女童", "女人味", "女士", "女王", "公主", "仙女"], 4),
      T(["男孩", "男子", "男人", "男生", "少年", "男性", "帅哥", "男士", "男孩儿", "小男孩", "男童", "绅士", "王子", "老先生", "大叔"], 4),
      T(["人像", "肖像", "写真", "人物", "主角", "年轻人", "青年", "老人", "老者", "奶奶", "爷爷", "孩子", "儿童", "婴儿", "宝宝", "小孩", "人物特写", "人像特写"], 2.6),
      T(["模特", "男模", "女模", "时装模特", "平面模特", "穿搭", "街拍穿搭", "服装展示", "模特展示"], 3.2),
      T(["长发", "短发", "卷发", "直发", "黑发", "金发", "银发", "白发", "红发", "发型", "刘海", "马尾", "麻花辫", "丸子头", "波浪发", "盘发", "低盘发", "高盘发", "发髻", "双马尾", "公主头", "大波浪"], 1.8),
      T(["眼睛", "眼眸", "瞳孔", "双眼", "眼瞳", "淡妆", "浓妆", "妆容", "素颜", "红唇", "口红", "微笑", "浅笑", "笑容", "笑意", "表情", "神情", "脸色", "面色", "肤色", "皮肤", "肌肤", "五官", "脸庞", "面庞", "面庞", "神情冷峻", "冷峻", "冷俊", "温柔", "甜美"], 1.0),
      T(["上衣", "衬衫", "开衫", "毛衣", "外套", "大衣", "夹克", "卫衣", "T恤", "t恤", "背心", "针织衫", "西装", "风衣", "羽绒服", "马甲", "吊带", "礼服", "裙装", "连衣裙", "长裙", "短裙", "半身裙", "婚纱", "旗袍", "汉服", "牛仔裤", "长裤", "短裤", "阔腿裤", "运动裤", "帆布鞋", "高跟鞋", "单鞋", "运动鞋", "靴子", "帽子", "眼镜", "墨镜", "项链", "耳环", "耳饰", "手链", "手镯", "围巾", "丝巾", "背包", "手提包", "单肩包", "穿搭", "服装", "服饰", "衣品", "休闲装", "时装", "内衣", "正装", "职业装", "着装"], 1.6),
      T(["girl", "woman", "women", "lady", "ladies", "female", "man", "men", "male", "boy", "portrait", "self-portrait", "model", "bride", "groom", "person", "people", "human", "character", "fashion model", "young woman", "young man", "old man", "old woman"], 3.5),
      T(["long hair", "short hair", "curly hair", "straight hair", "blonde hair", "black hair", "hair", "hairstyle", "bangs", "ponytail", "braid", "makeup", "lipstick", "eyes", "eyelashes", "freckles", "dress", "gown", "shirt", "blouse", "jacket", "coat", "sweater", "hoodie", "jeans", "trousers", "skirt", "heels", "boots", "sneakers", "glasses", "sunglasses", "hat", "scarf", "necklace", "earrings", "handbag"], 1.3),
    ),
    fieldLabels: { subject: "主体", pose: "姿态", light: "光线", background: "背景", lens: "镜头", style: "风格", detail: "细节", mood: "氛围", ratio: "比例" },
    ruleKeys: common.person,
    slotOrder: ["p.face", "p.hair", "p.outfit", "p.pose"],
    addonsAllowed: ["landscape"],
  },
  landscape: {
    id: "landscape",
    name: "风景",
    icon: "mountain",
    accent: "#216558",
    soft: "#E5F1EC",
    description: "自然风光 · 城市风光 · 季节氛围",
    keywords: merge(
      T(["风景", "风光", "自然风光", "山水", "风景照", "风景画", "自然景观", "景观", "景色", "风景摄影", "风光摄影", "大自然"], 3.2),
      T(["雪山", "雪峰", "山峰", "山脉", "山峦", "群山", "山谷", "峡谷", "悬崖", "火山", "丘陵", "高原", "冰川", "山坡", "山野", "青山", "高山"], 2.8),
      T(["湖泊", "湖面", "湖水", "湖光", "湖", "大海", "海面", "海滩", "海边", "海洋", "海岸", "沙滩", "河流", "河水", "小溪", "溪流", "溪水", "瀑布", "池塘", "水面", "港湾", "运河", "江河", "礁石", "浪花", "水潭", "泉眼", "湿地"], 2.6),
      T(["天空", "蓝天", "晴空", "云端", "云朵", "薄云", "白云", "乌云", "朝霞", "晚霞", "霞光", "星空", "银河", "星辰", "云海", "极光", "星云", "天幕"], 1.8),
      T(["森林", "树林", "针叶林", "阔叶林", "雨林", "竹林", "松林", "白桦林", "红树林", "枫林", "林海", "丛林", "草甸", "草原", "草地", "绿植", "灌木", "绿洲", "花海", "花丛", "野花", "苔藓", "芦苇", "荷叶", "薰衣草", "向日葵", "油菜花"], 1.9),
      T(["岩石", "巨石", "礁石", "鹅卵石", "石堆", "岩壁", "石壁", "碎石", "沙石", "沙漠", "戈壁", "石林", "栈道", "木栈道", "山路", "小径", "小路", "步道", "石阶", "台阶", "山谷", "梯田", "田野", "麦田", "稻田", "果园", "牧场", "公路", "道路"], 1.4),
      T(["日出", "日落", "夕阳", "黄昏", "黎明", "清晨", "早晨", "傍晚", "夜晚", "星空", "春天", "夏天", "秋天", "冬天", "春季", "夏季", "秋季", "冬季", "雨后", "薄雾", "晨雾", "云雾", "雾气", "晴天", "多云", "下雪", "雪景"], 0.9),
      T(["landscape", "scenery", "scenic", "nature", "natural scenery", "mountains", "mountain", "snowy mountains", "snow peaks", "lake", "lakes", "river", "stream", "waterfall", "ocean", "sea", "beach", "shore", "coast", "sky", "clouds", "sunset", "sunrise", "sunrise landscape", "forest", "woods", "meadow", "grassland", "field", "desert", "valley", "canyon", "hill", "hills", "island", "glacier", "waterfall", "pond", "trail", "path in the mountains", "wilderness", "natural landscape"], 2.6),
    ),
    fieldLabels: { subject: "主体", light: "光线", background: "背景", lens: "镜头", style: "风格", detail: "细节", mood: "氛围", ratio: "比例" },
    ruleKeys: common.landscape,
    slotOrder: ["l.sky", "l.ground", "l.buildings", "l.mountains", "l.forest", "l.green", "l.people", "l.water", "l.rocks", "l.path", "l.animals"],
    addonsAllowed: ["person"],
  },
  animal: {
    id: "animal",
    name: "动物摄影",
    icon: "paw",
    accent: "#9B6A2E",
    soft: "#FBF0DD",
    description: "宠物 · 野生动物 · 生态特写",
    keywords: merge(
      T(["猫咪", "小猫", "猫", "橘猫", "黑猫", "白猫", "狸花猫", "布偶猫", "英短", "美短", "缅因猫", "小狗", "狗狗", "狗", "柯基", "柴犬", "金毛", "拉布拉多", "哈士奇", "萨摩耶", "泰迪", "比熊", "法斗", "边牧", "德牧"], 4),
      T(["动物", "野生动物", "宠物", "萌宠", "鸟", "小鸟", "飞鸟", "老鹰", "猫头鹰", "鹦鹉", "鸽子", "天鹅", "仙鹤", "孔雀", "火烈鸟", "兔子", "小兔", "仓鼠", "龙猫", "松鼠", "狐狸", "白狐", "狼", "老虎", "狮子", "豹", "熊", "熊猫", "大熊猫", "大象", "长颈鹿", "斑马", "河马", "犀牛", "猴子", "猩猩", "鹿", "梅花鹿", "驯鹿", "羊", "绵羊", "山羊", "牛", "马", "骏马", "骆驼", "考拉", "树懒", "海豚", "鲸鱼", "海豹", "企鹅", "乌龟", "蜥蜴", "变色龙", "青蛙", "金鱼", "锦鲤", "热带鱼", "昆虫", "蝴蝶", "蜜蜂", "蜻蜓", "蜘蛛"], 3.4),
      T(["cat", "cats", "kitten", "dog", "puppy", "corgi", "shiba", "golden retriever", "husky", "poodle", "bulldog", "animal", "animals", "wildlife", "pet", "pets", "bird", "birds", "eagle", "owl", "parrot", "swan", "peacock", "rabbit", "bunny", "hamster", "squirrel", "fox", "wolf", "tiger", "lion", "leopard", "bear", "panda", "elephant", "giraffe", "zebra", "monkey", "gorilla", "deer", "reindeer", "sheep", "goat", "cow", "horse", "camel", "koala", "sloth", "dolphin", "whale", "seal", "penguin", "turtle", "lizard", "chameleon", "frog", "goldfish", "koi", "fish", "butterfly", "bee", "spider"], 3.6),
    ),
    fieldLabels: { subject: "动物主体", pose: "姿态", action: "动作", light: "光线", background: "背景", lens: "镜头", style: "风格", detail: "细节", mood: "氛围", ratio: "比例" },
    ruleKeys: common.animal,
    slotOrder: [],
  },
  product: {
    id: "product",
    name: "产品图",
    icon: "cube",
    accent: "#4E648C",
    soft: "#EAF0FA",
    description: "电商主图 · 静物广告 · 包装展示",
    keywords: merge(
      T(["产品", "产品图", "产品摄影", "商品", "商品图", "电商主图", "主图", "包装", "包装盒", "礼盒", "香水瓶", "香水", "口红", "唇釉", "粉底液", "面霜", "精华液", "护肤品", "化妆品", "饮料瓶", "易拉罐", "咖啡杯", "马克杯", "保温杯", "手表", "腕表", "耳机", "蓝牙耳机", "手机", "相机", "运动鞋", "跑鞋", "皮包", "钱包", "首饰", "戒指", "手镯", "项链吊坠", "蜡烛", "香薰", "摆件", "茶杯", "茶壶", "酒瓶", "瓶装", "罐装", "产品展示"], 3.4),
      T(["product", "product photography", "product shot", "commercial product", "packshot", "packaging", "bottle", "perfume", "cosmetic", "cosmetics", "skincare", "lipstick", "cream jar", "sneaker", "shoe product", "watch", "headphones", "smartphone", "camera product", "mug", "candle", "jewelry", "still life", "e-commerce", "ecommerce"], 3.2),
    ),
    fieldLabels: { subject: "产品主体", material: "材质/工艺", light: "光线", background: "背景", lens: "镜头", style: "视觉风格", detail: "细节", mood: "氛围", ratio: "比例" },
    ruleKeys: common.product,
    slotOrder: [],
  },
  scene: {
    id: "scene",
    name: "场景摄影",
    icon: "camera",
    accent: "#8A5A37",
    soft: "#F8EEE3",
    description: "街拍 · 活动 · 环境叙事",
    keywords: merge(
      T(["街头", "街拍", "街景", "市集", "集市", "夜市", "菜市场", "嘉年华", "游乐园", "游园会", "节日", "庙会", "婚礼", "活动", "派对", "音乐会", "演唱会", "舞台", "演出", "庆典", "运动会", "比赛", "餐厅", "食堂", "咖啡馆", "咖啡店", "书店", "花店", "面包店", "车站", "火车站", "地铁", "地铁站", "机场", "码头", "教室", "校园", "操场", "办公室", "实验室", "医院", "超市", "商场", "街头摄影", "纪实摄影", "环境人像", "人文摄影", "抓拍", "故事感", "烟火气"], 2.8),
      T(["street scene", "street photography", "street photo", "market", "night market", "carnival", "festival", "wedding", "party", "concert", "stage", "performance", "event", "restaurant", "cafe interior", "coffee shop", "bookstore", "flower shop", "train station", "subway", "airport", "classroom", "campus", "office", "supermarket", "shopping mall", "documentary photography", "candid", "storytelling"], 3.0),
    ),
    fieldLabels: { subject: "场景主体", action: "人物/活动", light: "光线", background: "环境/背景", lens: "镜头", style: "风格", detail: "细节", mood: "氛围", ratio: "比例" },
    ruleKeys: common.scene,
    slotOrder: [],
  },
  render: {
    id: "render",
    name: "渲染场景",
    icon: "sparkle",
    accent: "#64538E",
    soft: "#EEEAF9",
    description: "3D 渲染 · 建筑效果图 · 产品渲染",
    keywords: merge(
      T(["3D", "3d", "3D渲染", "3d渲染", "三维", "C4D", "Cinema 4D", "Blender", "Octane", "Octane Render", "Redshift", "V-Ray", "Vray", "VRay", "Corona", "Cycles", "Unreal Engine", "UE5", "UE4", "D5", "D5 Render", "KeyShot", "Arnold", "渲染器", "渲染引擎", "产品渲染", "建筑效果图", "室内效果图", "效果图", "白模", "粘土渲染", "粘土风格", "黏土", "等距视角", "isometric", "3D模型", "建模", "光线追踪", "PBR", "pbr", "subsurface scattering", "clay render", "claymorphism", "blender render", "c4d render", "octane render", "redshift render", "3d render", "rendering", "render", "unreal engine"], 3.6),
    ),
    fieldLabels: { subject: "主体模型/资产", material: "材质/贴图", light: "灯光", renderer: "渲染器", quality: "输出质量", background: "环境", lens: "镜头/视角", style: "风格", detail: "细节", mood: "氛围", ratio: "比例" },
    ruleKeys: common.render,
    slotOrder: [],
  },
  space: {
    id: "space",
    name: "空间描述",
    icon: "layout",
    accent: "#216B70",
    soft: "#E4F2F2",
    description: "室内 · 建筑 · 功能布局",
    keywords: merge(
      T(["室内", "室内设计", "空间", "空间设计", "客厅", "卧室", "主卧", "次卧", "儿童房", "书房", "厨房", "卫生间", "浴室", "洗手间", "餐厅", "玄关", "阳台", "露台", "衣帽间", "储物间", "房间", "公寓", "住宅", "酒店", "别墅", "民宿", "店铺", "商业空间", "办公室", "会议室", "店铺设计", "装修", "家装", "软装", "硬装", "户型", "布局", "动线", "墙面", "地板", "天花板", "吊顶", "沙发", "茶几", "橱柜", "衣柜", "餐桌", "电视墙", "背景墙", "落地窗", "室内空间", "建筑空间", "极简客厅", "原木风客厅"], 3.0),
      T(["interior", "interior design", "living room", "bedroom", "kitchen", "bathroom", "restroom", "dining room", "study room", "home office", "apartment", "house interior", "hotel", "villa", "residence", "retail store", "office interior", "meeting room", "floor plan", "layout", "renovation", "furniture layout", "space design", "indoor"], 3.1),
    ),
    fieldLabels: { subject: "空间主体", layout: "布局/动线", material: "墙面/地面", light: "采光/灯光", furniture: "家具/陈设", lens: "视角/构图", style: "风格", detail: "细节", mood: "氛围", ratio: "比例" },
    ruleKeys: common.space,
    slotOrder: [],
  },
  generic: {
    id: "generic",
    name: "通用画面描述",
    icon: "sparkle",
    accent: "#5A6B66",
    soft: "#EBF1EE",
    description: "插画 · 概念设计 · 通用叙事",
    keywords: {},
    fieldLabels: { subject: "主体", action: "动作", light: "光线", background: "环境/背景", lens: "镜头", style: "风格", detail: "细节", mood: "氛围", ratio: "比例" },
    ruleKeys: common.generic,
    slotOrder: [],
    addonsAllowed: [],
  },
  delimiter: {
    id: "delimiter",
    name: "仅按分隔符",
    icon: "scissors",
    accent: "#5A6B66",
    soft: "#EBF1EE",
    description: "只按标点切开，不做归类和子级推断",
    keywords: {},
    fieldLabels: { plain: "片段" },
    ruleKeys: [],
    slotOrder: [],
    addonsAllowed: [],
  },
};

export const TEMPLATE_ORDER = ["person", "landscape", "animal", "product", "scene", "render", "space", "generic"];
export const ADDON_CAPABLE = ["person", "landscape"];

export function getTemplate(id) {
  return TEMPLATES[id] || TEMPLATES.generic;
}

export const LEGACY_SLOT_ALIASES = {
  "p.accessory": "p.outfit",
  "p.top": "p.outfit",
  "p.bottom": "p.outfit",
  "p.dress": "p.outfit",
  "p.shoes": "p.outfit",
  "p.hat": "p.outfit",
  "p.scarf": "p.outfit",
  "p.bag": "p.outfit",
  "p.necklace": "p.outfit",
};

export function getSlot(slotId) {
  const id = LEGACY_SLOT_ALIASES[slotId] || slotId;
  return CHILD_SLOTS[id] || null;
}

export function getFieldDefinitions(templateId) {
  const tpl = getTemplate(templateId);
  return fields(tpl.fieldLabels, Object.keys(tpl.fieldLabels));
}

export function getRulesForTemplate(templateId) {
  const tpl = getTemplate(templateId);
  return (tpl.ruleKeys || []).map((key) => ({ key, ...FIELD_RULES[key] })).filter((rule) => rule.terms);
}

export function getSlotOrderForModules(modules) {
  const order = [];
  for (const moduleId of modules) {
    for (const slotId of getTemplate(moduleId).slotOrder || []) {
      if (!order.includes(slotId)) order.push(slotId);
    }
  }
  return order;
}

/** 给界面用：字段标签颜色分组。 */
export const FIELD_ACCENTS = {
  subject: "subject",
  pose: "pose",
  action: "action",
  light: "light",
  background: "background",
  lens: "lens",
  style: "style",
  detail: "detail",
  mood: "mood",
  material: "material",
  renderer: "renderer",
  quality: "quality",
  layout: "layout",
  furniture: "furniture",
  ratio: "neutral",
  plain: "plain",
};

/* ------------------------------ 示例提示词 ------------------------------ */

export const SAMPLES = [
  {
    id: "person",
    name: "人物 · 街拍",
    hint: "人物摄影",
    text: "一位留着栗色长卷发的年轻女子，琥珀色眼睛，淡妆，戴着细金框眼镜，穿米白色针织开衫和浅蓝色直筒牛仔裤，脚踩白色帆布鞋，雨后的老街背景，柔和的晨光，35mm 人像摄影",
  },
  {
    id: "landscape",
    name: "风景 · 雪山湖泊",
    hint: "风景",
    text: "清晨的雪山湖泊，湛蓝天空飘着薄云，远处是雪白的连绵山峰，山脚是深绿的针叶林和翠绿的高山草甸，岸边是褐色泥土，散落着灰色岩石，湖泊水面平静如镜，一条木栈道通向湖边，远处有徒步的旅人，35mm 风光摄影",
  },
  {
    id: "mixed",
    name: "混搭 · 人物 + 风景",
    hint: "主模板 + 附加模块",
    text: "一位长发女孩站在湖边，穿着红色长裙，戴着草帽，微笑，远处是雪山，湛蓝天空飘着薄云，清澈的湖水，柔和的晨光，85mm 人像摄影",
  },
  {
    id: "product",
    name: "产品 · 香水",
    hint: "产品图",
    text: "一瓶琥珀色玻璃香水，黄铜瓶盖，极简磨砂台面，柔和的侧逆光，浅灰色背景，静物产品摄影，微距镜头，高级质感，8K 高清",
  },
  {
    id: "animal",
    name: "动物 · 橘猫",
    hint: "动物摄影",
    text: "一只毛茸茸的橘猫，端坐在木质窗台上，望着窗外的雨景，温暖的午后阳光，浅景深，胶片摄影，毛发细节丰富，安静治愈",
  },
  {
    id: "weighted",
    name: "权重 · 括号保护",
    hint: "整组保护",
    text: "(一位戴着红色围巾的橘猫:1.2)，雨后坐在窗台上，柔和的晨光，虚化的城市街道背景，(胶片摄影:1.1)，浅景深，<lora:cat_style:0.8> --ar 16:9",
  },
  {
    id: "english",
    name: "English · 英文提示词",
    hint: "英文逗号风格",
    text: "a young woman in a red wool coat, soft golden morning light, blurred city street background, 35mm film photography, shallow depth of field, cinematic color grading",
  },
];

export function getSample(id) {
  return SAMPLES.find((s) => s.id === id) || SAMPLES[0];
}
