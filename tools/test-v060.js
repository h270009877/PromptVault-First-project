/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.6.0：大图预览悬浮工具栏（旋转 / 裁切 / 缩放 / 另存为 / OCR / 打开位置）
   覆盖：
   A. imgedit 纯函数：BGRA 位图顺时针旋转 90° 映射、真实 PNG 旋转 / 裁切的结果尺寸与像素
   B. 版本同步（package.json / APP_VERSION / 页面品牌 / WHATS_NEW）
   C. 工具栏：顶部居中、不压图片、按钮齐全、初始「还原」隐藏、关闭规则不变
   D. 缩放：放大 / 缩小 / 百分比读数 / 1:1 原始像素 / 适合 / 滚轮以光标为锚 / 双击切换 / 放大后拖拽平移 / 放大时左右热区让位
   E. 旋转：每次顺时针 90°（尺寸互换）、转 4 次自动回原图、「还原」按钮出现与消失
   F. 裁切：进入裁切（工具栏让位 / 裁切浮条 / 左右箭头禁用）、拖框选、四角手柄、确认裁切缩小图片、Esc 取消、取消按钮、未框选不裁
   G. 另存为：编辑后另存 PNG / JPEG（按扩展名编码）、取消另存、还原为原图、未编辑直接拷贝原图、打开位置
   H. OCR：离线 RapidOCR 识别夹具图中的中文并写入剪贴板；裁切后的图（dataURL）同样能识别
   所有数据都在系统临时目录里（tools/_testdir），不碰真实数据目录。 */
const { app, clipboard, nativeImage, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const PKG = require('../package.json');

const ROOT = path.join(__dirname, '..');
const TEST_UD = tempDir('test-v060-ud');
const SYNC = tempDir('test-v060-sync');
const SAVE_DIR = tempDir('test-v060-save');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD); rm(SYNC);
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC;
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 300000);

// 系统对话框 / 打开位置 打桩：记录调用参数、返回测试指定路径，不真的弹系统窗口
let saveReply = { canceled: true };
const saveCalls = [];
dialog.showSaveDialog = async (...args) => { saveCalls.push(args[args.length - 1]); return saveReply; };
const revealCalls = [];
shell.showItemInFolder = (p) => { revealCalls.push(p); };

const mainMod = require('../src/main.js');
const store = require('../src/store.js');
const imgedit = require('../src/imgedit.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}

const FIXTURE = path.join(__dirname, 'fixtures', 'ocr-sample.png');
async function shoot(win, name) {
  for (let i = 0; i < 6; i++) {
    try {
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(ROOT, 'preview', name), img.toPNG());
      console.log('shot', name, JSON.stringify(img.getSize()));
      return;
    } catch (e) {
      if (i === 5) { console.log('shot-skip', name, (e && e.message) || e); return; }
      await sleep(320);
    }
  }
}
const rgb = (b) => [b[2], b[1], b[0]]; // BGRA -> RGB
const sameRgb = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

app.whenReady().then(async () => {
  try {
    // ---------- A. imgedit 纯函数 ----------
    // 4×2 已知颜色（RGB）：第 1 行 红 绿 蓝 黄；第 2 行 青 品红 白 黑
    const cols = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 255, 255], [255, 0, 255], [255, 255, 255], [0, 0, 0]];
    const bmp = Buffer.alloc(4 * 2 * 4);
    cols.forEach((c, i) => { bmp[i * 4] = c[2]; bmp[i * 4 + 1] = c[1]; bmp[i * 4 + 2] = c[0]; bmp[i * 4 + 3] = 255; });
    const rot = imgedit.rotateBitmapCW(bmp, 4, 2);
    const px = (buf, w, x, y) => rgb(buf.subarray((y * w + x) * 4, (y * w + x) * 4 + 3));
    const rotOk = rot.width === 2 && rot.height === 4
      && sameRgb(px(rot.bmp, 2, 0, 0), [0, 255, 255]) && sameRgb(px(rot.bmp, 2, 1, 0), [255, 0, 0])
      && sameRgb(px(rot.bmp, 2, 0, 1), [255, 0, 255]) && sameRgb(px(rot.bmp, 2, 1, 1), [0, 255, 0])
      && sameRgb(px(rot.bmp, 2, 1, 3), [255, 255, 0]);
    check('IMEDIT_ROTATE_BITMAP_CW_MAPPING', rotOk, { w: rot.width, h: rot.height, tl: px(rot.bmp, 2, 0, 0), br: px(rot.bmp, 2, 1, 3) });

    // 真实 PNG：nativeImage 写出 4×2 → 主进程 rotateCW / crop → 尺寸与像素
    const tinyPng = path.join(SAVE_DIR, 'tiny.png');
    fs.writeFileSync(tinyPng, nativeImage.createFromBitmap(bmp, { width: 4, height: 2 }).toPNG());
    const rFile = imgedit.rotateCW({ file: tinyPng });
    const rImg = nativeImage.createFromBuffer(Buffer.from(rFile.dataUrl.split(',')[1], 'base64'));
    const rBmp = rImg.toBitmap();
    const cFile = imgedit.crop({ file: tinyPng }, { x: 1, y: 0, w: 2, h: 2 });
    const cImg = nativeImage.createFromBuffer(Buffer.from(cFile.dataUrl.split(',')[1], 'base64'));
    const cBmp = cImg.toBitmap();
    check('IMEDIT_ROTATE_CROP_REAL_PNG', rFile.w === 2 && rFile.h === 4 && rImg.getSize().width === 2 && rImg.getSize().height === 4
      && sameRgb(rgb(rBmp.subarray(0, 3)), [0, 255, 255])
      && cFile.w === 2 && cFile.h === 2 && cImg.getSize().width === 2 && cImg.getSize().height === 2
      && sameRgb(rgb(cBmp.subarray(0, 3)), [0, 255, 0]),
      { rot: [rFile.w, rFile.h], rotTl: rgb(rBmp.subarray(0, 3)), crop: [cFile.w, cFile.h], cropTl: rgb(cBmp.subarray(0, 3)) });

    const ocrMod = require('../src/ocr.js');
    check('OCR_MODELS_BUNDLED', ocrMod.modelsReady() && fs.existsSync(path.join(ROOT, 'src', 'ocr-models', 'ch_PP-OCRv4_det_mobile.onnx')) && fs.existsSync(path.join(ROOT, 'src', 'ocr-models', 'LICENSE-RapidOCR.txt')) && fs.statSync(path.join(ROOT, 'src', 'ocr-models', 'ch_PP-OCRv4_rec_mobile.onnx')).size > 5e6, ocrMod.modelPaths().dir);

    // ---------- 准备数据：把中文测试图挂到 l_kettle 最新轮的成品图里（第 2 张 = 主图后面） ----------
    const fixtureDataUrl = 'data:image/png;base64,' + fs.readFileSync(FIXTURE).toString('base64');
    const imp = store.importImageDataUrls([fixtureDataUrl]);
    const ocrAssetId = imp && imp.ids && imp.ids[0];
    const dbNow = store.publicDB();
    const kettleRounds = dbNow.rounds.filter((r) => r.line_id === 'l_kettle').sort((a, b) => a.n - b.n);
    const kettleLast = kettleRounds[kettleRounds.length - 1];
    if (ocrAssetId && kettleLast) store.addOutputs(kettleLast.id, [ocrAssetId]);
    check('FIXTURE_ATTACHED_TO_KETTLE_ROUND', !!ocrAssetId && !!kettleLast, { ocrAssetId, roundId: kettleLast && kettleLast.id });

    await sleep(1600);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mainMod.showMain();
    await sleep(600);
    // 数据是在页面加载后写进 store 的：重载页面拿到最新 DB
    const loaded = new Promise((res) => mw.webContents.once('did-finish-load', res));
    mw.webContents.reload();
    await loaded;
    await sleep(1700);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    async function waitFor(expr, timeout = 6000) {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        try { const v = await js(expr); if (v) return v; } catch (_) { /* 页面重绘间隙忽略 */ }
        await sleep(130);
      }
      return false;
    }

    // ---------- B. 版本同步 ----------
    const srcApp = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.js'), 'utf8');
    const srcHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
    check('VERSION_SYNCED', /^\d+\.\d+\.\d+$/.test(PKG.version) && srcApp.includes("const APP_VERSION = '" + PKG.version + "'")
      && srcApp.includes("'" + PKG.version + "': [") && srcHtml.includes('提示词库 v' + PKG.version)
      && PKG.dependencies && PKG.dependencies['rapidocr-node'] === '0.3.4' && Array.isArray(PKG.build.asarUnpack) && PKG.build.asarUnpack.indexOf('src/ocr-models/**') >= 0,
      { pkg: PKG.version, deps: PKG.dependencies });

    // ---------- C. 打开大图预览（l_kettle 最新轮第 1 张） ----------
    await js(`document.querySelector('#gallery .card[data-id="l_kettle"]').click()`);
    const detailReady = await waitFor(`!!document.querySelector('#detail [data-act="d-zoom"]:not([disabled])')`, 6000);
    await sleep(350);
    await js(`document.querySelector('#detail [data-act="d-zoom"]').click()`);
    const lbOpen = await waitFor(`!document.getElementById('imgLightbox').hidden && document.getElementById('imgLightboxImg').complete && document.getElementById('imgLightboxImg').naturalWidth > 0`, 6000);
    await sleep(450);
    check('LIGHTBOX_OPENED', lbOpen, null);

    const t0State = await js(`(() => {
      const box = document.getElementById('imgLightbox'), img = document.getElementById('imgLightboxImg');
      const tools = document.getElementById('imgLightboxTools'), cap = document.getElementById('imgLightboxCap');
      const tr = tools.getBoundingClientRect(), ir = img.getBoundingClientRect(), br = box.getBoundingClientRect();
      const btns = Array.from(tools.querySelectorAll('[data-lb]'));
      return {
        cap: cap.textContent, natW: img.naturalWidth, natH: img.naturalHeight,
        toolTop: Math.round(tr.top), toolBottom: Math.round(tr.bottom), toolCx: Math.round(tr.left + tr.width / 2), winCx: Math.round(window.innerWidth / 2),
        imgTop: Math.round(ir.top), imgLeft: Math.round(ir.left), imgRight: Math.round(ir.right), imgBottom: Math.round(ir.bottom), boxH: Math.round(br.height),
        acts: btns.map((b) => b.dataset.lb), labels: btns.map((b) => b.textContent.replace(/\\s+/g, ' ').trim()),
        resetHidden: document.getElementById('lbReset').hidden,
        pct: document.getElementById('lbZoomPct').textContent,
        prevHidden: document.getElementById('imgLightboxPrev').hidden, nextHidden: document.getElementById('imgLightboxNext').hidden,
        offsetParentOk: tools.offsetParent !== null,
        overflowY: box.scrollHeight > box.clientHeight + 1,
      };
    })()`);
    check('TOOLBAR_TOP_CENTER_AND_CLEAR_OF_IMAGE', t0State.toolCx === t0State.winCx && t0State.toolTop >= 4 && t0State.toolTop <= 20
      && t0State.toolBottom < t0State.imgTop && t0State.offsetParentOk && !t0State.overflowY,
      { top: t0State.toolTop, bottom: t0State.toolBottom, imgTop: t0State.imgTop, cx: t0State.toolCx, winCx: t0State.winCx });
    check('TOOLBAR_BUTTONS_COMPLETE', t0State.acts.join(',') === 'rotate,crop,zoom-out,zoom-reset,zoom-in,fit,one,save,ocr,reveal,reset', { acts: t0State.acts });
    const hasAllLabels = ['旋转', '裁切', '缩小', '放大', '适合', '1:1', '另存为', 'OCR 识别', '打开位置', '还原'].every((need) => {
      if (need === '缩小' || need === '放大') return !!t0State.acts.includes(need === '缩小' ? 'zoom-out' : 'zoom-in');
      return t0State.labels.some((x) => x.indexOf(need) >= 0);
    });
    check('TOOLBAR_LABELS', hasAllLabels && t0State.resetHidden === true && /最终图 1 \/ 2/.test(t0State.cap) && t0State.prevHidden === false && t0State.nextHidden === false, { cap: t0State.cap, labels: t0State.labels, resetHidden: t0State.resetHidden });
    const hotOn0 = await waitFor(`document.getElementById('imgLightboxHotPrev').classList.contains('is-on') && document.getElementById('imgLightboxHotNext').classList.contains('is-on')`, 2500);
    const P0 = parseInt(t0State.pct, 10);
    check('FIT_STATE_AND_HOTZONES', hotOn0 && P0 > 0 && P0 < 100, { pct: t0State.pct });
    await shoot(mw, 'v0.6.0-01-toolbar.png');

    // ---------- D. 缩放 ----------
    await js(`document.querySelector('#imgLightboxTools [data-lb="zoom-in"]').click()`);
    await sleep(220);
    const z1 = await js(`(() => { const img = document.getElementById('imgLightboxImg'); return {
      pct: document.getElementById('lbZoomPct').textContent, tf: img.style.transform, actual: img.classList.contains('is-actual'),
      pannable: img.classList.contains('is-pannable'), w: Math.round(img.getBoundingClientRect().width),
      hotOn: document.getElementById('imgLightboxHotPrev').classList.contains('is-on'),
    }; })()`);
    check('ZOOM_IN_BUTTON', parseInt(z1.pct, 10) > P0 && /scale\(/.test(z1.tf) && !z1.actual && z1.pannable && z1.hotOn === false, z1);

    await js(`document.querySelector('#imgLightboxTools [data-lb="one"]').click()`);
    await sleep(220);
    const zOne = await js(`(() => { const img = document.getElementById('imgLightboxImg'); return {
      pct: document.getElementById('lbZoomPct').textContent, actual: img.classList.contains('is-actual'),
      w: Math.round(img.getBoundingClientRect().width), h: Math.round(img.getBoundingClientRect().height), natW: img.naturalWidth, natH: img.naturalHeight,
      pannable: img.classList.contains('is-pannable'), hotOn: document.getElementById('imgLightboxHotPrev').classList.contains('is-on'),
      tf: img.style.transform,
    }; })()`);
    check('ONE_TO_ONE_NATURAL_PIXELS', zOne.pct === '100%' && zOne.actual && zOne.w === zOne.natW && zOne.h === zOne.natH && zOne.pannable && zOne.hotOn === false && zOne.tf === '', zOne);

    // 1:1 下按住拖拽平移（指针事件：中心点往左上拖 40, 30）
    const panOk = await js(`(() => {
      const img = document.getElementById('imgLightboxImg');
      const r = img.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const ev = (type, x, y, buttons) => new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons, pointerId: 11, pointerType: 'mouse', isPrimary: true });
      img.dispatchEvent(ev('pointerdown', cx, cy, 1));
      img.dispatchEvent(ev('pointermove', cx - 40, cy - 30, 1));
      img.dispatchEvent(ev('pointerup', cx - 40, cy - 30, 0));
      return img.style.transform;
    })()`);
    check('PAN_DRAG_WHEN_ZOOMED', /translate\(-40(?:\.\d+)?px, -30(?:\.\d+)?px\)/.test(panOk), { tf: panOk });

    await js(`document.querySelector('#imgLightboxTools [data-lb="fit"]').click()`);
    await sleep(260);
    const zFit = await js(`(() => { const img = document.getElementById('imgLightboxImg'); return {
      pct: document.getElementById('lbZoomPct').textContent, tf: img.style.transform, actual: img.classList.contains('is-actual'),
      pannable: img.classList.contains('is-pannable'), hotOn: document.getElementById('imgLightboxHotPrev').classList.contains('is-on'),
    }; })()`);
    check('FIT_RESTORES_AND_HOTZONES_BACK', parseInt(zFit.pct, 10) === P0 && zFit.tf === '' && !zFit.actual && !zFit.pannable && zFit.hotOn === true, zFit);

    // 滚轮以光标为锚点放大：光标在图片左上区域，放大后平移量应为负（图片跟着光标下点走），且百分比变大
    const wheelRes = await js(`(() => {
      const box = document.getElementById('imgLightbox'), img = document.getElementById('imgLightboxImg');
      const r = img.getBoundingClientRect();
      const ev = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -150, clientX: r.left + 40, clientY: r.top + 40 });
      box.dispatchEvent(ev);
      return { pct: document.getElementById('lbZoomPct').textContent, tf: img.style.transform, prevented: ev.defaultPrevented };
    })()`);
    const tyM = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(wheelRes.tf || '');
    check('WHEEL_ZOOM_ANCHORED_AT_CURSOR', parseInt(wheelRes.pct, 10) > P0 && /scale\(/.test(wheelRes.tf) && wheelRes.prevented && !!tyM && parseFloat(tyM[1]) === 0 && parseFloat(tyM[2]) > 0, wheelRes);

    // 双击：非「适合且 100%」→ 回适合；再双击 → 1:1；再双击 → 回适合
    const dbl = await js(`(async () => {
      const img = document.getElementById('imgLightboxImg');
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const fire = () => img.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      const read = () => ({ pct: document.getElementById('lbZoomPct').textContent, actual: img.classList.contains('is-actual'), tf: img.style.transform });
      fire(); await sleep(120); const a = read();
      fire(); await sleep(120); const b = read();
      fire(); await sleep(120); const c = read();
      return { a, b, c };
    })()`);
    check('DOUBLE_CLICK_TOGGLES_FIT_AND_1TO1', parseInt(dbl.a.pct, 10) === P0 && !dbl.a.actual && dbl.a.tf === '' && dbl.b.pct === '100%' && dbl.b.actual && dbl.c.pct === String(P0) + '%' && !dbl.c.actual, dbl);

    // ---------- E. 旋转（每次顺时针 90°，4 次回原图） ----------
    const nat0 = t0State.natW + 'x' + t0State.natH;
    await js(`document.querySelector('#imgLightboxTools [data-lb="rotate"]').click()`);
    const rotDone = await waitFor(`(() => { const i = document.getElementById('imgLightboxImg'); const c = document.getElementById('imgLightboxCap').textContent; return i.complete && i.naturalWidth === ${t0State.natH} && i.naturalHeight === ${t0State.natW} && c.indexOf('已旋转') >= 0; })()`, 10000);
    await sleep(200);
    const rot1 = await js(`(() => { const img = document.getElementById('imgLightboxImg'); return {
      w: img.naturalWidth, h: img.naturalHeight, cap: document.getElementById('imgLightboxCap').textContent,
      resetHidden: document.getElementById('lbReset').hidden, toast: document.getElementById('toast').textContent,
      tf: img.style.transform, pct: document.getElementById('lbZoomPct').textContent,
    }; })()`);
    check('ROTATE_90_CW_SWAPS_DIMENSIONS', rotDone && rot1.w === t0State.natH && rot1.h === t0State.natW && rot1.cap.indexOf('已旋转（点「另存为」保存）') >= 0
      && rot1.resetHidden === false && /顺时针旋转 90°/.test(rot1.toast) && rot1.tf === '', { from: nat0, to: rot1.w + 'x' + rot1.h, cap: rot1.cap, resetHidden: rot1.resetHidden });

    const rotSeq = [];
    for (let i = 0; i < 3; i++) {
      await js(`document.querySelector('#imgLightboxTools [data-lb="rotate"]').click()`);
      const expW = (i % 2 === 0) ? t0State.natW : t0State.natH; // 第 2 次回竖图、第 3 次横图、第 4 次回竖图
      const expH = (i % 2 === 0) ? t0State.natH : t0State.natW;
      await waitFor(`(() => { const i = document.getElementById('imgLightboxImg'); return i.complete && i.naturalWidth === ${expW} && i.naturalHeight === ${expH}; })()`, 10000);
      await sleep(260);
      rotSeq.push(await js(`(() => { const img = document.getElementById('imgLightboxImg'); return { w: img.naturalWidth, h: img.naturalHeight, cap: document.getElementById('imgLightboxCap').textContent, resetHidden: document.getElementById('lbReset').hidden }; })()`));
    }
    const rot4 = rotSeq[2];
    check('ROTATE_FOUR_TIMES_BACK_TO_ORIGINAL', rot4.w === t0State.natW && rot4.h === t0State.natH && rot4.cap.indexOf('已旋转') < 0 && rot4.resetHidden === true && rotSeq[1].w === t0State.natH, { rot1: rot1.w + 'x' + rot1.h, seq: rotSeq.map((x) => x.w + 'x' + x.h), cap4: rot4.cap });

    // 再转 1 次（横图 2368×1728）留着做裁切 + 另存测试
    await js(`document.querySelector('#imgLightboxTools [data-lb="rotate"]').click()`);
    const rotAgain = await waitFor(`(() => { const i = document.getElementById('imgLightboxImg'); return i.complete && i.naturalWidth === ${t0State.natH} && i.naturalHeight === ${t0State.natW} && document.getElementById('imgLightboxCap').textContent.indexOf('已旋转') >= 0; })()`, 10000);
    await sleep(200);
    check('ROTATE_AGAIN_FOR_CROP', !!rotAgain, null);

    // ---------- F. 裁切 ----------
    const W0 = t0State.natH, H0 = t0State.natW; // 当前（旋转后）横图的尺寸
    await js(`document.querySelector('#imgLightboxTools [data-lb="crop"]').click()`);
    const cropOn = await waitFor(`document.getElementById('imgLightbox').classList.contains('is-crop') && !document.getElementById('imgLightboxCropBar').hidden && !document.getElementById('imgLightboxCropLayer').hidden`, 2500);
    await sleep(180);
    const cropState = await js(`(() => {
      const tools = document.getElementById('imgLightboxTools'), bar = document.getElementById('imgLightboxCropBar');
      const prev = document.getElementById('imgLightboxPrev'), next = document.getElementById('imgLightboxNext');
      const img = document.getElementById('imgLightboxImg'), boxEl = document.getElementById('imgLightboxCropBox');
      const ir = img.getBoundingClientRect(), cr = boxEl.getBoundingClientRect();
      return {
        toolsDisplay: getComputedStyle(tools).display, barDisplay: getComputedStyle(bar).display,
        prevDisplay: getComputedStyle(prev).display, nextDisplay: getComputedStyle(next).display,
        sizeText: document.getElementById('imgLightboxCropSize').textContent,
        boxCoversImage: Math.abs(cr.left - ir.left) <= 2 && Math.abs(cr.top - ir.top) <= 2 && Math.abs(cr.width - ir.width) <= 2 && Math.abs(cr.height - ir.height) <= 2,
        cap: document.getElementById('imgLightboxCap').textContent,
        tf: img.style.transform,
      };
    })()`);
    check('CROP_MODE_UI', cropOn && cropState.toolsDisplay === 'none' && cropState.barDisplay === 'flex' && cropState.prevDisplay === 'none' && cropState.nextDisplay === 'none'
      && cropState.boxCoversImage && cropState.sizeText === W0 + ' × ' + H0 && cropState.tf === '', cropState);

    // 裁切中按 → 不应切图
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))`);
    await sleep(250);
    const cropArrowCap = await js(`({ cap: document.getElementById('imgLightboxCap').textContent, still: document.getElementById('imgLightbox').classList.contains('is-crop') })`);
    check('CROP_BLOCKS_ARROW_NAVIGATION', cropArrowCap.still && cropArrowCap.cap === cropState.cap, cropArrowCap);

    // 在图上拖出 40% × 30% 的框选
    const dragCrop = await js(`(() => {
      const layer = document.getElementById('imgLightboxCropLayer');
      const img = document.getElementById('imgLightboxImg');
      const ir = img.getBoundingClientRect();
      const x1 = ir.left + ir.width * 0.1, y1 = ir.top + ir.height * 0.1;
      const x2 = ir.left + ir.width * 0.5, y2 = ir.top + ir.height * 0.4;
      const ev = (type, x, y, buttons) => new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons, pointerId: 21, pointerType: 'mouse', isPrimary: true });
      const hit = document.elementFromPoint(x1, y1) || document.getElementById('imgLightboxCropBox');
      hit.dispatchEvent(ev('pointerdown', x1, y1, 1));
      layer.dispatchEvent(ev('pointermove', x2, y2, 1));
      layer.dispatchEvent(ev('pointerup', x2, y2, 0));
      return { sizeText: document.getElementById('imgLightboxCropSize').textContent };
    })()`);
    const expCropW = Math.round(W0 * 0.4), expCropH = Math.round(H0 * 0.3);
    const dragOk = dragCrop.sizeText === expCropW + ' × ' + expCropH;
    check('CROP_DRAG_SELECTS_AREA', dragOk, { got: dragCrop.sizeText, expect: expCropW + ' × ' + expCropH });
    await sleep(120);
    await shoot(mw, 'v0.6.0-02-crop.png');

    // 拉右上角手柄（ne）：往右下拖时「右边右移（变宽）+ 上边下移（变矮）」，与常见修图软件裁切手柄一致
    const handleRes = await js(`(() => {
      const layer = document.getElementById('imgLightboxCropLayer');
      const h = document.querySelector('#imgLightboxCropBox .lb-crop-h.h-ne');
      const hr = h.getBoundingClientRect();
      const ev = (type, x, y, buttons) => new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons, pointerId: 22, pointerType: 'mouse', isPrimary: true });
      const hx = hr.left + hr.width / 2, hy = hr.top + hr.height / 2;
      h.dispatchEvent(ev('pointerdown', hx, hy, 1));
      layer.dispatchEvent(ev('pointermove', hx + 20, hy + 20, 1));
      layer.dispatchEvent(ev('pointerup', hx + 20, hy + 20, 0));
      return document.getElementById('imgLightboxCropSize').textContent;
    })()`);
    const handleNums = handleRes.split('×').map((s) => parseInt(s.trim(), 10));
    check('CROP_CORNER_HANDLE_RESIZES', handleNums[0] > expCropW && handleNums[1] < expCropH, { before: dragCrop.sizeText, after: handleRes });

    // 确认裁切
    const finalCropRect = await js(`document.getElementById('imgLightboxCropSize').textContent`);
    const [fW, fH] = finalCropRect.split('×').map((s) => parseInt(s.trim(), 10));
    await js(`document.querySelector('#imgLightboxCropBar [data-lb="crop-ok"]').click()`);
    const cropped = await waitFor(`(() => { const i = document.getElementById('imgLightboxImg'); const c = document.getElementById('imgLightboxCap').textContent; return i.complete && Math.abs(i.naturalWidth - ${fW}) <= 3 && Math.abs(i.naturalHeight - ${fH}) <= 3 && c.indexOf('已裁切') >= 0; })()`, 10000);
    await sleep(260);
    const cropAfter = await js(`(() => { const i = document.getElementById('imgLightboxImg'); const box = document.getElementById('imgLightbox'); return {
      w: i.naturalWidth, h: i.naturalHeight, cap: document.getElementById('imgLightboxCap').textContent,
      isCrop: box.classList.contains('is-crop'), barHidden: document.getElementById('imgLightboxCropBar').hidden,
      toolsDisplay: getComputedStyle(document.getElementById('imgLightboxTools')).display,
      resetHidden: document.getElementById('lbReset').hidden, toast: document.getElementById('toast').textContent,
      tf: i.style.transform, pct: document.getElementById('lbZoomPct').textContent,
    }; })()`);
    check('CROP_CONFIRM_SHRINKS_IMAGE', cropped && Math.abs(cropAfter.w - fW) <= 3 && Math.abs(cropAfter.h - fH) <= 3 && cropAfter.cap.indexOf('已裁切') >= 0
      && cropAfter.cap.indexOf('已旋转') >= 0 && !cropAfter.isCrop && cropAfter.barHidden && cropAfter.toolsDisplay === 'flex'
      && cropAfter.resetHidden === false && /已裁切为/.test(cropAfter.toast) && cropAfter.tf === '',
      { size: cropAfter.w + 'x' + cropAfter.h, expect: fW + 'x' + fH, cap: cropAfter.cap, toast: cropAfter.toast });

    // Esc 取消裁切（不关大图）；取消按钮同样只退出裁切；未框选直接确认不裁
    await js(`document.querySelector('#imgLightboxTools [data-lb="crop"]').click()`);
    await waitFor(`document.getElementById('imgLightbox').classList.contains('is-crop')`, 2000);
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
    await sleep(240);
    const escCrop = await js(`({ isCrop: document.getElementById('imgLightbox').classList.contains('is-crop'), lbHidden: document.getElementById('imgLightbox').hidden, cap: document.getElementById('imgLightboxCap').textContent })`);
    check('CROP_ESC_CANCELS_WITHOUT_CLOSING', !escCrop.isCrop && !escCrop.lbHidden && escCrop.cap === cropAfter.cap, escCrop);

    await js(`document.querySelector('#imgLightboxTools [data-lb="crop"]').click()`);
    await waitFor(`document.getElementById('imgLightbox').classList.contains('is-crop')`, 2000);
    await js(`document.querySelector('#imgLightboxCropBar [data-lb="crop-ok"]').click()`);
    await sleep(300);
    const noSel = await js(`({ isCrop: document.getElementById('imgLightbox').classList.contains('is-crop'), toast: document.getElementById('toast').textContent, w: document.getElementById('imgLightboxImg').naturalWidth, cap: document.getElementById('imgLightboxCap').textContent })`);
    check('CROP_CONFIRM_WITHOUT_SELECTION_IS_NOOP', !noSel.isCrop && /没有框选新区域/.test(noSel.toast) && noSel.w === cropAfter.w && noSel.cap === cropAfter.cap, noSel);

    await js(`document.querySelector('#imgLightboxTools [data-lb="crop"]').click()`);
    await waitFor(`document.getElementById('imgLightbox').classList.contains('is-crop')`, 2000);
    await js(`document.querySelector('#imgLightboxCropBar [data-lb="crop-cancel"]').click()`);
    await sleep(240);
    const cancelCrop = await js(`({ isCrop: document.getElementById('imgLightbox').classList.contains('is-crop'), barHidden: document.getElementById('imgLightboxCropBar').hidden, toolsDisplay: getComputedStyle(document.getElementById('imgLightboxTools')).display })`);
    check('CROP_CANCEL_BUTTON_EXITS', !cancelCrop.isCrop && cancelCrop.barHidden && cancelCrop.toolsDisplay === 'flex', cancelCrop);

    // ---------- G. 另存为 / 打开位置 ----------
    const origKettleFile = store.getAssetRaw('a_kettle_v2').file;
    const origKettleBuf = fs.readFileSync(origKettleFile);
    const editedPng = path.join(SAVE_DIR, 'toolbar-edited.png');
    const editedJpg = path.join(SAVE_DIR, 'toolbar-edited.jpg');
    const plainPng = path.join(SAVE_DIR, 'plain-copy.png');
    saveCalls.length = 0;
    saveReply = { canceled: false, filePath: editedPng };
    await js(`document.querySelector('#imgLightboxTools [data-lb="save"]').click()`);
    const savedPng = await waitFor(`document.getElementById('toast').textContent.indexOf('已另存为') >= 0`, 5000);
    await sleep(150);
    const pngBuf = fs.existsSync(editedPng) ? fs.readFileSync(editedPng) : Buffer.alloc(0);
    const pngImg = pngBuf.length ? nativeImage.createFromBuffer(pngBuf) : null;
    const sOpts1 = saveCalls[0] || {};
    check('SAVE_EDITED_AS_PNG', savedPng && pngBuf.length > 1000 && pngBuf[0] === 0x89 && pngBuf[1] === 0x50 && pngImg && pngImg.getSize().width === cropAfter.w && pngImg.getSize().height === cropAfter.h
      && /另存为/.test(sOpts1.title || '') && /exports/i.test(String(sOpts1.defaultPath || '')) && /-裁切旋转\.png$/.test(String(sOpts1.defaultPath || ''))
      && Array.isArray(sOpts1.filters) && sOpts1.filters[1].extensions.indexOf('jpg') >= 0,
      { bytes: pngBuf.length, size: pngImg && pngImg.getSize(), defaultPath: sOpts1.defaultPath, title: sOpts1.title });

    saveReply = { canceled: false, filePath: editedJpg };
    await js(`document.getElementById('toast').textContent = ''`);
    await js(`document.querySelector('#imgLightboxTools [data-lb="save"]').click()`);
    const savedJpg = await waitFor(`document.getElementById('toast').textContent.indexOf('已另存为') >= 0`, 5000);
    await sleep(150);
    const jpgBuf = fs.existsSync(editedJpg) ? fs.readFileSync(editedJpg) : Buffer.alloc(0);
    const jpgImg = jpgBuf.length ? nativeImage.createFromBuffer(jpgBuf) : null;
    check('SAVE_EDITED_AS_JPEG_BY_EXTENSION', savedJpg && jpgBuf.length > 800 && jpgBuf[0] === 0xFF && jpgBuf[1] === 0xD8 && jpgImg && jpgImg.getSize().width === cropAfter.w && jpgImg.getSize().height === cropAfter.h, { bytes: jpgBuf.length, size: jpgImg && jpgImg.getSize() });

    saveReply = { canceled: true };
    await js(`document.getElementById('toast').textContent = ''`);
    await js(`document.querySelector('#imgLightboxTools [data-lb="save"]').click()`);
    const canceledToast = await waitFor(`document.getElementById('toast').textContent === '已取消另存'`, 4000);
    check('SAVE_CANCEL_TOAST', !!canceledToast, null);

    // 还原：回到原图（未编辑状态）
    await js(`document.querySelector('#imgLightboxTools [data-lb="reset"]').click()`);
    const resetDone = await waitFor(`(() => { const i = document.getElementById('imgLightboxImg'); const c = document.getElementById('imgLightboxCap').textContent; return i.complete && i.naturalWidth === ${t0State.natW} && i.naturalHeight === ${t0State.natH} && c.indexOf('已裁切') < 0 && c.indexOf('已旋转') < 0; })()`, 6000);
    await sleep(220);
    const afterReset = await js(`({ cap: document.getElementById('imgLightboxCap').textContent, resetHidden: document.getElementById('lbReset').hidden, toast: document.getElementById('toast').textContent, pct: document.getElementById('lbZoomPct').textContent })`);
    check('RESET_RESTORES_ORIGINAL', resetDone && afterReset.resetHidden === true && /已还原为原图/.test(afterReset.toast) && parseInt(afterReset.pct, 10) === P0, afterReset);

    // 未编辑「另存为」= 直接拷贝库里原图（字节一致），走 asset:saveAs
    saveReply = { canceled: false, filePath: plainPng };
    saveCalls.length = 0;
    await js(`document.getElementById('toast').textContent = ''`);
    await js(`document.querySelector('#imgLightboxTools [data-lb="save"]').click()`);
    const savedPlain = await waitFor(`document.getElementById('toast').textContent.indexOf('已另存为') >= 0`, 5000);
    await sleep(150);
    const plainBuf = fs.existsSync(plainPng) ? fs.readFileSync(plainPng) : Buffer.alloc(0);
    const sOpts2 = saveCalls[0] || {};
    check('SAVE_UNEDITED_COPIES_ORIGINAL', savedPlain && plainBuf.length === origKettleBuf.length && plainBuf.equals(origKettleBuf) && /另存大图/.test(sOpts2.title || ''), { bytes: plainBuf.length, orig: origKettleBuf.length, title: sOpts2.title });

    // 打开位置
    revealCalls.length = 0;
    await js(`document.getElementById('toast').textContent = ''`);
    await js(`document.querySelector('#imgLightboxTools [data-lb="reveal"]').click()`);
    const revealed = await waitFor(`document.getElementById('toast').textContent.indexOf('资源管理器') >= 0`, 3000);
    check('REVEAL_OPENS_FOLDER', revealed && revealCalls.length === 1 && revealCalls[0] === origKettleFile, { revealCalls });

    // ---------- H. OCR 文字识别（切到第 2 张 = 中文夹具图） ----------
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))`);
    const onFixture = await waitFor(`(() => { const i = document.getElementById('imgLightboxImg'); const c = document.getElementById('imgLightboxCap').textContent; return i.complete && i.naturalWidth === 960 && i.naturalHeight === 360 && c.indexOf('最终图 2 / 2') >= 0; })()`, 6000);
    await sleep(300);
    const fState = await js(`(() => { const img = document.getElementById('imgLightboxImg'); return { cap: document.getElementById('imgLightboxCap').textContent, resetHidden: document.getElementById('lbReset').hidden, pct: document.getElementById('lbZoomPct').textContent, actual: img.classList.contains('is-actual') }; })()`);
    check('ARROW_SWITCHES_TO_FIXTURE_AND_RESETS_EDITS', onFixture && fState.resetHidden === true && !fState.actual, { cap: fState.cap, pct: fState.pct });

    clipboard.writeText('__before_ocr__');
    await js(`document.getElementById('toast').textContent = ''`);
    await js(`document.querySelector('#imgLightboxTools [data-lb="ocr"]').click()`);
    await sleep(90);
    const busyState = await js(`(() => { const b = document.querySelector('#imgLightboxTools [data-lb="ocr"]'); return { busy: b.classList.contains('is-busy'), label: b.textContent.trim() }; })()`);
    check('OCR_BUSY_STATE', busyState.busy && busyState.label === '识别中…', busyState);
    const ocrDone = await waitFor(`document.getElementById('toast').textContent.indexOf('OCR 完成') >= 0`, 60000);
    await sleep(200);
    const ocrText = await clipboard.readText();
    const ocrUi = await js(`(() => { const b = document.querySelector('#imgLightboxTools [data-lb="ocr"]'); return { toast: document.getElementById('toast').textContent, label: b.textContent.trim(), busy: b.classList.contains('is-busy') }; })()`);
    const ocrLines = parseInt((ocrUi.toast.match(/识别 (\d+) 行/) || [])[1] || '0', 10);
    check('OCR_RECOGNIZES_CHINESE_AND_COPIES', ocrDone && ocrLines >= 3 && ocrUi.label === 'OCR 识别' && !ocrUi.busy
      && ocrText.indexOf('悬浮工具栏') >= 0 && ocrText.indexOf('剪贴板') >= 0 && ocrText.indexOf('文字识别') >= 0,
      { lines: ocrLines, toast: ocrUi.toast, text: ocrText.slice(0, 120) });

    // 裁切（用编辑后的 dataURL）后再 OCR：验证走 dataUrl 分支同样能识别
    await js(`document.querySelector('#imgLightboxTools [data-lb="crop"]').click()`);
    await waitFor(`document.getElementById('imgLightbox').classList.contains('is-crop')`, 2000);
    await js(`(() => {
      const layer = document.getElementById('imgLightboxCropLayer'), img = document.getElementById('imgLightboxImg');
      const ir = img.getBoundingClientRect();
      const x1 = ir.left + 10, y1 = ir.top + 10, x2 = ir.left + ir.width * 0.78, y2 = ir.top + ir.height * 0.27;
      const ev = (type, x, y, buttons) => new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons, pointerId: 31, pointerType: 'mouse', isPrimary: true });
      const hit = document.elementFromPoint(x1, y1) || document.getElementById('imgLightboxCropBox');
      hit.dispatchEvent(ev('pointerdown', x1, y1, 1));
      layer.dispatchEvent(ev('pointermove', x2, y2, 1));
      layer.dispatchEvent(ev('pointerup', x2, y2, 0));
      return document.getElementById('imgLightboxCropSize').textContent;
    })()`);
    await js(`document.querySelector('#imgLightboxCropBar [data-lb="crop-ok"]').click()`);
    const crop2 = await waitFor(`(() => { const i = document.getElementById('imgLightboxImg'); return i.complete && i.naturalWidth > 600 && i.naturalWidth < 800 && i.naturalHeight > 60 && i.naturalHeight < 110 && document.getElementById('imgLightboxCap').textContent.indexOf('已裁切') >= 0; })()`, 8000);
    await sleep(200);
    clipboard.writeText('__before_ocr2__');
    await js(`document.getElementById('toast').textContent = ''`);
    await js(`document.querySelector('#imgLightboxTools [data-lb="ocr"]').click()`);
    const ocrDone2 = await waitFor(`document.getElementById('toast').textContent.indexOf('OCR 完成') >= 0`, 40000);
    await sleep(200);
    const ocrText2 = await clipboard.readText();
    check('OCR_ON_CROPPED_EDITED_IMAGE', crop2 && ocrDone2 && /PromptVault|悬浮|图片/i.test(ocrText2), { text: ocrText2.slice(0, 80), crop2: !!crop2 });

    // 关闭大图：清空临时编辑、恢复原图、隐藏工具栏状态；再打开回到干净状态
    await js(`document.getElementById('imgLightboxClose').click()`);
    await sleep(280);
    const closed = await js(`(() => { const box = document.getElementById('imgLightbox'), img = document.getElementById('imgLightboxImg'); return {
      hidden: box.hidden, src: img.getAttribute('src'), tf: img.style.transform, actual: img.classList.contains('is-actual'),
      isCrop: box.classList.contains('is-crop'), resetHidden: document.getElementById('lbReset').hidden, barHidden: document.getElementById('imgLightboxCropBar').hidden,
    }; })()`);
    check('CLOSE_CLEANS_EVERYTHING', closed.hidden && closed.src === null && closed.tf === '' && !closed.actual && !closed.isCrop && closed.resetHidden && closed.barHidden, closed);

    // 再打开（右侧详情此时停在第 2 张夹具图；之前裁切过，重新打开应是未编辑、适合窗口）
    await js(`document.querySelector('#detail [data-act="d-zoom"]').click()`);
    const reopened = await waitFor(`!document.getElementById('imgLightbox').hidden && document.getElementById('imgLightboxImg').complete && document.getElementById('imgLightboxImg').naturalWidth > 0`, 5000);
    await sleep(300);
    const reState = await js(`(() => { const img = document.getElementById('imgLightboxImg'); return { cap: document.getElementById('imgLightboxCap').textContent, w: img.naturalWidth, h: img.naturalHeight, tf: img.style.transform, resetHidden: document.getElementById('lbReset').hidden, pct: document.getElementById('lbZoomPct').textContent }; })()`);
    check('REOPEN_STARTS_CLEAN', reopened && reState.w === 960 && reState.h === 360 && reState.tf === '' && reState.resetHidden && reState.cap.indexOf('已裁切') < 0, reState);

    // Esc 关闭（未裁切时仍是关大图）
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
    await sleep(220);
    const escClosed = await js(`document.getElementById('imgLightbox').hidden`);
    check('ESC_CLOSES_LIGHTBOX', !!escClosed, null);

    console.log(`DONE ${passed}/${passed + failed}`);
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.log('EXCEPTION', (e && e.stack) || e);
    app.exit(1);
  }
});
