/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.2.19：拆解台人物 / 模特四类子级（五官表情 / 发型 / 服装 / 姿态）真实界面验证 */
const electron = require('electron');
const { app } = electron;
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata-personui');
const OUT = path.join(__dirname, '..', 'preview');
function cleanDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    try { if (e.isDirectory()) { cleanDir(p); fs.rmdirSync(p); } else fs.unlinkSync(p); } catch (_) {}
  }
}
cleanDir(TEST_UD);
app.setPath('userData', TEST_UD);
process.env.PV_SYNC_DIR = tempPath('test-sync-iso-absent'); // 自检隔离：不让启动 8 秒后的自动收件去扫真实共享目录
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 180000);

const mainMod = require('../src/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
fs.mkdirSync(OUT, { recursive: true });

app.whenReady().then(async () => {
  try {
    await sleep(1800);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    const consoleErrors = [];
    mw.webContents.on('console-message', (__ce, line, src) => { let level = !__ce ? 2 : (__ce.level === 'error' ? 3 : __ce.level === 'warning' ? 2 : __ce.level === 'info' ? 1 : (typeof __ce.level === 'number' ? __ce.level : 0)); let msg = __ce && __ce.message !== undefined ? __ce.message : ''; /* v0.3.11 兼容 Electron 45 新签名 */
      if (level >= 3) consoleErrors.push({ msg: String(msg).slice(0, 300), src, line });
    });
    mainMod.showMain();
    await sleep(700);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1200);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    const getFrame = () => mw.webContents.mainFrame.frames.find((f) => f.url.startsWith('pvsplitter://app/'));
    const fjs = async (code) => {
      const f = getFrame();
      if (!f) throw new Error('splitter frame not found');
      return f.executeJavaScript(code, true);
    };

    await js(`document.getElementById('btnSplitter').click()`);
    // 全量并行跑时机器较慢：轮询等切图窗口加载完成（最多 15 秒），避免固定等待偶发误报
    let frameApiReady = false;
    for (let i = 0; i < 60; i++) {
      try {
        const f = getFrame();
        if (f && await f.executeJavaScript('!!window.PV_SPLITTER_API', true)) { frameApiReady = true; break; }
      } catch (e) { /* 页面还在加载，稍后重试 */ }
      await sleep(250);
    }
    if (!frameApiReady) await sleep(500);
    const frameReady = await fjs(`({ api: !!window.PV_SPLITTER_API, title: document.title })`);
    check('SPLITTER_FRAME_READY', frameReady.api === true, frameReady);

    const input = '一位留着栗色长卷发的年轻女子，琥珀色眼睛，淡妆，面带微笑，戴着细金框眼镜，穿米白色针织开衫和浅蓝色直筒牛仔裤，脚踩白色帆布鞋，坐在窗边，双手托腮，雨后的老街背景，柔和的晨光，35mm 人像摄影';
    await fjs(`window.PV_SPLITTER_API.loadText(${JSON.stringify(input)})`);
    await sleep(900);
    const view = await fjs(`(() => {
      const tags = Array.from(document.querySelectorAll('.child-tag')).map((t) => t.textContent);
      const rows = Array.from(document.querySelectorAll('.child-row')).map((r) => ({
        tag: (r.querySelector('.child-tag') || {}).textContent || '',
        attrs: Array.from(r.querySelectorAll('.attr-label')).map((a) => a.textContent),
        values: Array.from(r.querySelectorAll('.attr-input')).map((i) => i.value),
      }));
      const panel = document.querySelector('.children-panel');
      return {
        tags, rows,
        done: (document.querySelector('.children-panel .suggest-done') || {}).textContent || '',
        chips: Array.from(document.querySelectorAll('.children-panel .suggest-chip')).map((c) => c.textContent),
        merged: window.PV_SPLITTER_API.getMergedText(),
        hasPanel: !!panel,
        title: document.title,
      };
    })()`);
    const four = ['五官表情', '发型', '服装', '姿态'];
    check('UI_SHOWS_FOUR_CATEGORY_TAGS', view.hasPanel && four.every((n) => view.tags.includes(n)) && view.tags.length === 8 &&
      view.tags.filter((t) => t === '五官表情').length === 1 && view.tags.filter((t) => t === '发型').length === 1 &&
      view.tags.filter((t) => t === '服装').length === 4 && view.tags.filter((t) => t === '姿态').length === 2,
      { tags: view.tags });
    check('UI_ALL_SLOTS_PRESENT_NO_CHIPS', view.chips.length === 0 && view.done.includes('模板槽位已全部拆出'), { done: view.done, chips: view.chips });
    check('UI_MERGED_EQUALS_SOURCE', view.merged === input, { same: view.merged === input });
    const hairRow = view.rows.find((r) => r.tag === '发型');
    const poseRow = view.rows.find((r) => r.tag === '姿态');
    check('UI_ATTRS_RENDERED', hairRow && hairRow.attrs.join(',') === '颜色,发型' && hairRow.values.join(',') === '栗色,长卷发' &&
      poseRow && poseRow.attrs.join(',') === '姿态' && poseRow.values[0] === '坐在窗边', { hairRow, poseRow });
    const img = await mw.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, '47-人物四类规则-拆解结果.png'), img.toPNG());
    console.log('shot', '47-人物四类规则-拆解结果.png', JSON.stringify(img.getSize()));

    // 原地改发型颜色：合并结果实时替换对应短语，其余内容不动
    const edited = await fjs(`(() => {
      const row = Array.from(document.querySelectorAll('.child-row')).find((r) => (r.querySelector('.child-tag') || {}).textContent === '发型');
      const input = row.querySelectorAll('.attr-input')[0];
      input.value = '乌黑';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return { merged: window.PV_SPLITTER_API.getMergedText(), rowText: input.value };
    })()`);
    check('UI_EDIT_HAIR_COLOR_LIVE', edited.merged.includes('乌黑长卷发') && !edited.merged.includes('栗色') &&
      edited.merged.includes('坐在窗边') && edited.merged.includes('细金框眼镜'), { ok: edited.merged.includes('乌黑长卷发') });
    await sleep(350);
    const img2 = await mw.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, '48-人物四类规则-改发型颜色回填.png'), img2.toPNG());
    console.log('shot', '48-人物四类规则-改发型颜色回填.png', JSON.stringify(img2.getSize()));

    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));
    console.log('RESULT passed=' + passed + ' failed=' + failed);
    console.log('DONE');
  } catch (e) {
    console.log('ERR', (e && e.stack) || e);
  }
  app.exit(0);
});
