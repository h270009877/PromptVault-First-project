/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.3.6：标签索引池（左侧「标签」区去重合并）+ 自动标签词库 16 类
   1) 左侧标签区 = 持久化标签池 tagIndex：保存标签时与池比对，同名只留一个，新标签追加进池；池标签删素材包/移除后仍保留，可手动删除或改名
   2) 自动标签词库与关键词提取同一套 16 类；每类最多取 1 个，按关键词在「标题 + 正向提示词」中出现的先后取满 autoMax 个 */
const { app } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const UD_A = tempDir('test-tagpool-a');
const UD_B = tempDir('test-tagpool-b');
const SYNC = tempDir('test-tagpool-sync');
const rm = (p) => { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} };
rm(UD_A); rm(UD_B); rm(SYNC);
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC;
app.setPath('userData', UD_A);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 120000);

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('PASS ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
}
const readJ = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const noDup = (arr) => Array.isArray(arr) && new Set(arr).size === arr.length;

app.whenReady().then(async () => {
  try {
    const store = require('../src/store.js');
    const KW = require('../src/renderer/keywords.js');

    /* ================= A. 初始化：标签池从已有素材包标签补齐 ================= */
    store.init();
    const P = store.getPaths();
    let db = store.publicDB();
    const allLineTags = new Set();
    db.lines.forEach((l) => (l.tags || []).forEach((t) => allLineTags.add(t)));
    ok(Array.isArray(db.tagIndex) && noDup(db.tagIndex) && db.tagIndex.length >= 5, 'POOL_INITIALIZED_FROM_LINES', { n: db.tagIndex.length, tags: db.tagIndex });
    ok([...allLineTags].every((t) => db.tagIndex.includes(t)) && db.tagIndex.includes('暖光') && db.tagIndex.includes('暗调'), 'POOL_COVERS_ALL_LINE_TAGS');
    const idx0 = readJ(P.db);
    ok(idx0.format === 'pv-index' && Array.isArray(idx0.tagIndex) && idx0.tagIndex.length === db.tagIndex.length, 'INDEX_PERSISTS_TAGINDEX', { n: idx0.tagIndex && idx0.tagIndex.length });

    /* ================= B. 保存标签：与池去重合并 + 追加新标签 ================= */
    const kettle = store.getLine('l_kettle');
    const blenderBefore = (store.getLine('l_blender').tags || []).slice();
    const r1 = store.updateLineMeta(kettle.id, { tags: ['暖光', '池标签甲', '池标签乙'] });
    db = r1.db;
    ok(r1.ok && noDup(db.tagIndex) && db.tagIndex.filter((t) => t === '暖光').length === 1 && db.tagIndex.includes('池标签甲') && db.tagIndex.includes('池标签乙'), 'SAVE_MERGES_POOL_DEDUP', { pool: db.tagIndex });
    ok(JSON.stringify((db.lines.find((l) => l.id === kettle.id) || {}).tags) === JSON.stringify(['暖光', '池标签甲', '池标签乙']), 'SAVE_TAGS_KEPT_IN_ORDER', (db.lines.find((l) => l.id === kettle.id) || {}).tags);
    ok(JSON.stringify((db.lines.find((l) => l.id === 'l_blender') || {}).tags) === JSON.stringify(blenderBefore), 'SAVE_DOES_NOT_TOUCH_OTHER_LINES');
    const idx1 = readJ(P.db);
    ok(Array.isArray(idx1.tagIndex) && idx1.tagIndex.includes('池标签甲') && idx1.tagIndex.includes('池标签乙') && new Set(idx1.tagIndex).size === idx1.tagIndex.length, 'INDEX_WRITTEN_AFTER_SAVE');

    // 另一条素材包也保存相同标签：池里不重复出现
    const r2 = store.updateLineMeta('l_blender', { tags: ['池标签甲', '暖光', '通透感'] });
    db = r2.db;
    ok(r2.ok && noDup(db.tagIndex) && db.tagIndex.filter((t) => t === '池标签甲').length === 1 && db.tagIndex.filter((t) => t === '暖光').length === 1 && db.tagIndex.filter((t) => t === '通透感').length === 1, 'CROSS_LINE_DEDUP_IN_POOL', { pool: db.tagIndex });

    /* ================= C. 池标签独立保留：素材包不用了也还在左侧；0 使用也能改名/删除 ================= */
    const r3 = store.updateLineMeta(kettle.id, { tags: ['暖光'] });
    db = r3.db;
    const usedNow = new Set();
    db.lines.forEach((l) => (l.tags || []).forEach((t) => usedNow.add(t)));
    ok(r3.ok && db.tagIndex.includes('池标签乙') && !usedNow.has('池标签乙') && noDup(db.tagIndex), 'POOL_KEEPS_UNUSED_TAG', { pool: db.tagIndex });

    const delUnused = store.deleteTag('池标签乙');
    ok(delUnused.ok && !delUnused.db.tagIndex.includes('池标签乙') && delUnused.moved === 0, 'DELETE_UNUSED_POOL_TAG', { moved: delUnused.moved });
    const undoUnused = store.restoreTag('池标签乙', [kettle.id]);
    ok(undoUnused.ok && undoUnused.db.tagIndex.includes('池标签乙') && (undoUnused.db.lines.find((l) => l.id === kettle.id).tags || []).includes('池标签乙'), 'RESTORE_TAG_RETURNS_TO_POOL');

    // 再次从素材包上摘掉「池标签乙」，池里保留；对 0 使用的池标签改名 → 重命名为新名字
    store.updateLineMeta(kettle.id, { tags: ['暖光'] });
    const renUnused = store.renameTag('池标签乙', '池标签丙');
    ok(renUnused.ok && renUnused.moved === 0 && renUnused.db.tagIndex.includes('池标签丙') && !renUnused.db.tagIndex.includes('池标签乙') && noDup(renUnused.db.tagIndex), 'RENAME_UNUSED_POOL_TAG', { moved: renUnused.moved });
    // 改成池里已有的名字 → 合并（只留一个）
    const renMerge = store.renameTag('池标签丙', '暖光');
    ok(renMerge.ok && renMerge.merged === true && noDup(renMerge.db.tagIndex) && renMerge.db.tagIndex.filter((t) => t === '暖光').length === 1 && !renMerge.db.tagIndex.includes('池标签丙'), 'RENAME_MERGE_IN_POOL');

    // 留一个 0 使用标签用于验证重启后仍在池里
    store.updateLineMeta(kettle.id, { tags: ['暖光', '常驻标签'] });
    store.updateLineMeta(kettle.id, { tags: ['暖光'] });
    db = store.publicDB();
    ok(db.tagIndex.includes('常驻标签') && !db.lines.some((l) => (l.tags || []).includes('常驻标签')), 'UNUSED_TAG_BEFORE_RELOAD');

    /* ================= D. 自动标签词库：16 类 + 位置优先 ================= */
    const rules = store.tagRules();
    ok(rules.categories.length === 16 && JSON.stringify(rules.categories.map((c) => c.name)) === JSON.stringify(KW.CATEGORIES), 'RULES_16_CATEGORIES', { names: rules.categories.map((c) => c.name) });
    const allTagsInRules = [];
    rules.categories.forEach((c) => (c.words || []).forEach((w) => allTagsInRules.push(w.tag)));
    ok(allTagsInRules.length >= 120 && noDup(allTagsInRules) && allTagsInRules.every((t) => t && Array.from(t).length <= 8), 'RULES_TAGS_UNIQUE_AND_SHORT', { n: allTagsInRules.length });
    ok(rules.autoMax === 3 && rules.defaults.includes('待整理'), 'RULES_DEFAULTS');

    ok(JSON.stringify(store.autoTagsFor('不锈钢电水壶 · 暖光厨房', '不锈钢机身呈现细腻拉丝纹理，暖光，场景图')) === JSON.stringify(['不锈钢', '电水壶', '暖光']), 'AUTO_TAGS_TEXT_ORDER', store.autoTagsFor('不锈钢电水壶 · 暖光厨房', '不锈钢机身呈现细腻拉丝纹理，暖光，场景图'));
    ok(JSON.stringify(store.autoTagsFor('白色 不锈钢 暖光 极简 模特 厨房', '')) === JSON.stringify(['白色', '不锈钢', '暖光']), 'AUTO_TAGS_MAX_THREE_BY_POSITION', store.autoTagsFor('白色 不锈钢 暖光 极简 模特 厨房', ''));
    ok(JSON.stringify(store.autoTagsFor('暖光 冷调 暗调', '')) === JSON.stringify(['暖光']), 'AUTO_TAGS_ONE_PER_CATEGORY', store.autoTagsFor('暖光 冷调 暗调', ''));
    ok(store.autoTagsFor('', '').length === 0, 'AUTO_TAGS_EMPTY_TEXT', store.autoTagsFor('', ''));

    /* ================= E. Inbox 转素材包：自动标签并入标签池 ================= */
    const dbIn = store.addInbox({ pos: '白色桌面上的便携榨汁机，暖光，水花四溅，场景图', title: '便携榨汁机' });
    const ib = dbIn.inbox.find((i) => i.title === '便携榨汁机');
    const pr = store.promoteInbox(ib.id);
    const line = pr.db.lines.find((l) => l.id === pr.lineId);
    ok(line && JSON.stringify(line.tags) === JSON.stringify(['待整理', '便携', '榨汁机', '白色']), 'PROMOTE_AUTO_TAGS_16CAT', line && line.tags);
    ok(pr.db.tagIndex.includes('待整理') && line.tags.every((t) => pr.db.tagIndex.includes(t)) && noDup(pr.db.tagIndex), 'PROMOTE_TAGS_ADDED_TO_POOL', { poolHas: pr.db.tagIndex.length });

    /* ================= F. 重启后：池从索引恢复（含 0 使用标签） ================= */
    store.init();
    const dbReload = store.publicDB();
    ok(noDup(dbReload.tagIndex) && dbReload.tagIndex.includes('常驻标签') && dbReload.tagIndex.includes('池标签甲') && dbReload.tagIndex.includes('待整理'), 'POOL_PERSISTS_AFTER_RELOAD', { pool: dbReload.tagIndex });

    /* ================= G. 旧库（索引里没有 tagIndex）：启动自动补齐并写回 ================= */
    // v0.5.0：缺包的索引会进入只读保护（不再自动写回），所以这里模拟「完整的旧库」——索引 + 对应的正文包一起迁移
    fs.mkdirSync(UD_B, { recursive: true });
    fs.cpSync(P.library, path.join(UD_B, 'library'), { recursive: true });
    const legacyIdx = JSON.parse(JSON.stringify(readJ(P.db)));
    delete legacyIdx.tagIndex;
    fs.writeFileSync(path.join(UD_B, 'data.json'), JSON.stringify(legacyIdx), 'utf8');
    app.setPath('userData', UD_B);
    store.init();
    const dbOld = store.publicDB();
    const idxB = readJ(path.join(UD_B, 'data.json'));
    ok(Array.isArray(dbOld.tagIndex) && noDup(dbOld.tagIndex) && dbOld.tagIndex.includes('暖光') && dbOld.tagIndex.includes('池标签甲') && dbOld.tagIndex.includes('通透感'), 'LEGACY_BACKFILL_POOL', { n: dbOld.tagIndex.length });
    ok(Array.isArray(idxB.tagIndex) && idxB.tagIndex.length === dbOld.tagIndex.length, 'LEGACY_POOL_WRITTEN_BACK');

    console.log(`RESULT passed=${pass} failed=${fail}`);
    app.exit(fail ? 1 : 0);
  } catch (e) {
    console.log('ERROR', e && e.stack ? e.stack : e);
    app.exit(2);
  }
});
