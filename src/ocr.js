/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* PromptVault v0.6.0 离线 OCR（文字识别）——RapidOCR
   - OCR 引擎：rapidocr-node（npm 包，Apache-2.0，RapidOCR 流程的 Node.js 实现）
   - 模型：RapidOCR v3.10.0 的 PP-OCRv4 mobile（检测 / 方向分类 / 识别 + 字典，Apache-2.0）
   - 模型文件随程序一起分发（src/ocr-models），不联网下载；autoDownloadModels / autoDownloadFonts 全部关掉
   - 打包后（asar）模型和原生模块都被解到 app.asar.unpacked，这里统一换成真实磁盘路径
   - 懒加载：第一次点 OCR 才加载模型；同一时间只跑一个识别任务

   ------------------------------------------------------------------
   第三方开源代码与模型版权声明（本文件是 PromptVault 自写的封装代码，
   没有复制也没有修改下列项目的源码，只通过 npm 依赖调用）：
   - rapidocr-node 0.3.4 — github.com/OSpoon/RapidOCRNode
     Copyright (c) 2026 OSpoon. Licensed under the Apache License, Version 2.0.
     许可证与 NOTICE 见 ./ocr-models/LICENSE-rapidocr-node.md、NOTICE-rapidocr-node.md
   - RapidOCR（流程与模型发布源，v3.10.0）— github.com/RapidAI/RapidOCR
     Copyright (c) 2021 RapidOCR Authors. Licensed under the Apache License, Version 2.0.
     许可证全文见 ./ocr-models/LICENSE-RapidOCR.txt
   - PP-OCRv4 mobile 模型（PaddleOCR）— github.com/PaddlePaddle/PaddleOCR
     Copyright (c) 2016 PaddlePaddle Authors. Licensed under the Apache License, Version 2.0.
     模型与字典文件见 ./ocr-models/，来源说明见 ./ocr-models/README.md
   - onnxruntime-node 1.30.0（rapidocr-node 的推理引擎）— github.com/microsoft/onnxruntime
     Copyright (c) Microsoft Corporation. Licensed under the MIT License.
     许可证全文见 ./ocr-models/LICENSE-onnxruntime-node.txt
   - sharp 0.35.5（含预编译 libvips；rapidocr-node 的图像预处理依赖）
     — github.com/lovell/sharp、github.com/libvips/libvips
     Licensed under the Apache License, Version 2.0; libvips under LGPL-3.0-or-later.
     许可证见发布包内 node_modules/sharp/LICENSE 与 node_modules/@img/sharp-win32-x64/LICENSE
   完整清单、版权声明原文与履行方式：仓库根目录 THIRD-PARTY-CODE.md、THIRD-PARTY-NOTICES.md
   ------------------------------------------------------------------ */
'use strict';
const fs = require('fs');
const path = require('path');

const MODEL_DIR = path.join(__dirname, 'ocr-models');
const MODELS = {
  det: 'ch_PP-OCRv4_det_mobile.onnx',
  rec: 'ch_PP-OCRv4_rec_mobile.onnx',
  cls: 'ch_ppocr_mobile_v2.0_cls_mobile.onnx',
  dict: 'ch_PP-OCRv4_rec_mobile-dictionary.txt',
};
const MAX_INPUT_BYTES = 80 * 1024 * 1024;

/** 打包进 asar 后，被 asarUnpack 解出来的文件在 app.asar.unpacked 下；开发运行原样返回 */
function unpackedPath(p) {
  return String(p || '').replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2');
}

function modelPaths() {
  const dir = unpackedPath(MODEL_DIR);
  return {
    dir,
    detectionModelPath: path.join(dir, MODELS.det),
    recognitionModelPath: path.join(dir, MODELS.rec),
    classifierModelPath: path.join(dir, MODELS.cls),
    dictionaryPath: path.join(dir, MODELS.dict),
  };
}

function modelsReady() {
  const p = modelPaths();
  return [p.detectionModelPath, p.recognitionModelPath, p.classifierModelPath, p.dictionaryPath].every((f) => fs.existsSync(f));
}

let enginePromise = null;
let busy = false;

async function createEngine() {
  const p = modelPaths();
  if (!modelsReady()) throw new Error('OCR 模型文件缺失（src/ocr-models）');
  const mod = await import('rapidocr-node');
  return mod.RapidOCR.create({
    detectionModelPath: p.detectionModelPath,
    recognitionModelPath: p.recognitionModelPath,
    classifierModelPath: p.classifierModelPath,
    dictionaryPath: p.dictionaryPath,
    autoDownloadModels: false,
    autoDownloadFonts: false,
    // 只走 CPU 执行后端：发行包裁掉了 DirectML / DX 编译器 DLL（约 38 MB），离线 OCR 不依赖显卡。
    executionProviders: ['cpu'],
    logLevel: 'error',
  });
}

function getEngine() {
  if (!enginePromise) {
    enginePromise = createEngine().catch((err) => { enginePromise = null; throw err; });
  }
  return enginePromise;
}

/** 识别一张图片（Buffer）：返回 { text, lines, ms }；text 为按行用 \n 连接的文字 */
async function recognizeBuffer(buf) {
  if (!buf || !buf.length) throw new Error('没有图片数据');
  if (buf.length > MAX_INPUT_BYTES) throw new Error('图片太大，无法识别');
  if (busy) throw new Error('上一次 OCR 还在识别中，请稍候');
  busy = true;
  const t0 = Date.now();
  try {
    const ocr = await getEngine();
    const res = await ocr.recognize(buf);
    const lines = res && res.type === 'ocr' && Array.isArray(res.txts)
      ? res.txts.map((s) => String(s)).filter((s) => s.trim())
      : [];
    return { text: lines.join('\n'), lines: lines.length, ms: Date.now() - t0 };
  } finally {
    busy = false;
  }
}

async function closeEngine() {
  const p = enginePromise;
  enginePromise = null;
  if (!p) return;
  try { const ocr = await p; await ocr.close(); } catch (_) { /* 退出时释放失败不影响程序结束 */ }
}

module.exports = { MODELS, modelPaths, modelsReady, recognizeBuffer, closeEngine, unpackedPath, isBusy: () => busy };
