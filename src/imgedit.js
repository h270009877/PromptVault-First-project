/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* PromptVault v0.6.0 大图预览「旋转 / 裁切 / 另存」用到的图像处理（主进程，不依赖第三方图像库）
   - 只用 Electron 自带的 nativeImage：
     * rotateCW：读 BGRA 位图，按 90° 顺时针重排像素（Uint32 整像素搬运），宽高互换；
     * crop：nativeImage.crop（整数矩形）；
     * 输出统一 PNG dataURL（无损），另存时再按目标扩展名编码 PNG / JPEG。
   - 库里原图永远不改：所有编辑都在内存里完成，用户点「另存为」才写到用户选择的位置。 */
'use strict';
const fs = require('fs');
const path = require('path');
const { nativeImage } = require('electron');

const MAX_DATAURL_LEN = 96 * 1024 * 1024; // 约 72MB 图片，挡住误传的超大字符串
const MAX_PIXELS = 1e8; // 1 亿像素上限，避免超大图旋转时内存爆掉

function pngDataUrl(img) {
  const png = img.toPNG();
  if (!png || !png.length) throw new Error('图片编码失败');
  return 'data:image/png;base64,' + png.toString('base64');
}

function dataUrlToBuffer(dataUrl) {
  const s = String(dataUrl || '');
  if (!s) throw new Error('没有图片数据');
  if (s.length > MAX_DATAURL_LEN) throw new Error('图片数据太大');
  const m = /^data:image\/[a-z0-9.+-]+;base64,(.+)$/i.exec(s);
  if (!m) throw new Error('图片数据格式不对');
  const buf = Buffer.from(m[1], 'base64');
  if (!buf.length) throw new Error('图片数据为空');
  return buf;
}

function loadImage(input) {
  const src = input || {};
  let img;
  if (typeof src.dataUrl === 'string' && src.dataUrl) {
    img = nativeImage.createFromBuffer(dataUrlToBuffer(src.dataUrl));
  } else if (typeof src.file === 'string' && src.file) {
    if (!fs.existsSync(src.file)) throw new Error('图片文件不在了');
    img = nativeImage.createFromPath(src.file);
  } else {
    throw new Error('没有可处理的图片');
  }
  if (!img || img.isEmpty()) throw new Error('图片解码失败');
  const size = img.getSize();
  if (!size.width || !size.height) throw new Error('图片尺寸异常');
  return img;
}

/** 把 BGRA 位图顺时针旋转 90°：新图宽 = 原高，新图高 = 原宽；dst(H-1-y, x) = src(x, y) */
function rotateBitmapCW(bmp, width, height) {
  const nW = height, nH = width;
  const out = Buffer.allocUnsafe(bmp.length);
  let fast = null;
  try {
    if ((bmp.byteOffset % 4) === 0 && (out.byteOffset % 4) === 0) {
      fast = {
        s: new Uint32Array(bmp.buffer, bmp.byteOffset, width * height),
        d: new Uint32Array(out.buffer, out.byteOffset, width * height),
      };
    }
  } catch (_) { fast = null; }
  if (fast) {
    const s = fast.s, d = fast.d;
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) d[x * nW + (height - 1 - y)] = s[row + x];
    }
  } else {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        bmp.copy(out, (x * nW + (height - 1 - y)) * 4, (y * width + x) * 4, (y * width + x) * 4 + 4);
      }
    }
  }
  return { bmp: out, width: nW, height: nH };
}

function rotateCW(input) {
  const img = loadImage(input);
  const { width, height } = img.getSize();
  if (width * height > MAX_PIXELS) throw new Error('图片太大，无法旋转');
  const bmp = img.toBitmap();
  if (!bmp || bmp.length < width * height * 4) throw new Error('图片解码异常');
  const r = rotateBitmapCW(bmp, width, height);
  const out = nativeImage.createFromBitmap(r.bmp, { width: r.width, height: r.height });
  if (!out || out.isEmpty()) throw new Error('旋转失败');
  return { dataUrl: pngDataUrl(out), w: r.width, h: r.height };
}

function crop(input, rect) {
  const img = loadImage(input);
  const { width, height } = img.getSize();
  const r = rect || {};
  let x = Math.round(Number(r.x) || 0), y = Math.round(Number(r.y) || 0);
  let w = Math.round(Number(r.w) || 0), h = Math.round(Number(r.h) || 0);
  x = Math.max(0, Math.min(width - 1, x));
  y = Math.max(0, Math.min(height - 1, y));
  w = Math.max(1, Math.min(width - x, w));
  h = Math.max(1, Math.min(height - y, h));
  const out = img.crop({ x, y, width: w, height: h });
  if (!out || out.isEmpty()) throw new Error('裁切失败');
  return { dataUrl: pngDataUrl(out), w, h };
}

/** 按目标文件扩展名编码：.jpg/.jpeg → JPEG(92)；其余 → PNG */
function encodeForFile(img, filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return img.toJPEG(92);
  return img.toPNG();
}

module.exports = { dataUrlToBuffer, loadImage, rotateBitmapCW, rotateCW, crop, pngDataUrl, encodeForFile };
