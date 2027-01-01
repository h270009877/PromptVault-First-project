# src/ocr-models — 离线 OCR 模型与第三方许可

本目录随程序一起分发（`build.asarUnpack` → `resources/app.asar.unpacked/src/ocr-models/`），**运行时只读本地文件，不联网、不下载**。字典与许可文件保持上游原样；三个 `.onnx` 权重由 `tools/quantize-ocr-models.py` 在原版基础上做了动态 INT8 量化（只改数值精度，不改模型结构/来源/许可），详见下文「量化说明」。

## 模型与字典文件

| 文件 | 大小 | 用途 | 上游来源（RapidOCR v3.10.0 模型资源） | 许可证 |
| --- | --- | --- | --- | --- |
| `ch_PP-OCRv4_det_mobile.onnx` | 约 1.27 MB（量化前 4.7 MB） | 文本检测（PP-OCRv4 mobile） | `https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv4/det/ch_PP-OCRv4_det_mobile.onnx` | Apache-2.0 |
| `ch_PP-OCRv4_rec_mobile.onnx` | 约 7.78 MB（量化前 10.9 MB） | 文本识别（PP-OCRv4 mobile） | `https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv4/rec/ch_PP-OCRv4_rec_mobile.onnx` | Apache-2.0 |
| `ch_ppocr_mobile_v2.0_cls_mobile.onnx` | 约 0.23 MB（量化前 0.6 MB） | 方向分类（PP-OCR mobile） | `https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv4/cls/ch_ppocr_mobile_v2.0_cls_mobile.onnx` | Apache-2.0 |
| `ch_PP-OCRv4_rec_mobile-dictionary.txt` | 约 26 KB | 识别字典 | RapidOCR v3.10.0 模型资源中的 `PP-OCRv4` 中文字典 | Apache-2.0 |

- PP-OCRv4 模型由 **PaddleOCR** 项目训练与发布：<https://github.com/PaddlePaddle/PaddleOCR>
  版权行：`Copyright (c) 2016 PaddlePaddle Authors. All Rights Reserved.`
- 本目录中的模型文件经 **RapidOCR** 项目发布：<https://github.com/RapidAI/RapidOCR>
  版权行：`Copyright (c) 2021 RapidOCR Authors. All rights reserved.`
- 上游说明：RapidOCR 将 PP-OCR 模型资源标注为 Apache-2.0，并说明模型权利归模型原始权利人及相关 PaddleOCR 权利方所有（详见 `MODEL-LICENSES-rapidocr-node.md` 英文原文）。本项目仅原样内置，不主张对模型文件的任何权利。

## 量化说明（v0.7.2 体积优化）

- 用 `onnxruntime.quantization.quantize_dynamic` 做动态 INT8（权重 UINT8、激活动态量化）；先 `quant_pre_process` 把上游导出在 `Constant` 节点里的权重折叠成 initializer。复现脚本：`tools/quantize-ocr-models.py`（需 `pip install onnx onnxruntime`，不参与运行时/打包）。
- **det / cls**：全部可量化算子 `per_channel=True`。
- **rec**：只量化 `MatMul`（`op_types_to_quantize=['MatMul']`）。实测把识别模型的 `Conv` 也量化会让夹具图掉字、错字（「悬浮工具栏」→「浮工栏」、「OCR」→「CR」）；只量化 MatMul 后 5 行结果与 FP32 原版逐字符一致，所以 rec 的 Conv 保留 FP32。
- 三个模型合计约 15.5 MB → 9.0 MB（-40%）。100% 量化 rec 全模型或 S8 权重的方案精度不达标，未采用。
- 运行端 `src/ocr.js` 只请求 `executionProviders: ['cpu']`，不依赖 DirectML；发行包因此裁掉了 `DirectML.dll` / `dxcompiler.dll` / `dxil.dll`。
- 量化后必须回归：`node tools/_ocr-probe.js`（开发态）与 `node tools/verify-ocr-packaged.js <打包 EXE>`（发行态）——夹具图 5 行文本必须逐字一致。

## 许可与声明文件

| 文件 | 来源 | 版权行 / 说明 |
| --- | --- | --- |
| `LICENSE-rapidocr-node.md` | 原样拷贝自 npm 包 `rapidocr-node@0.3.4` 的 `LICENSE.md` | **rapidocr-node**（<https://github.com/OSpoon/RapidOCRNode>），Apache-2.0；版权行见 `NOTICE-rapidocr-node.md` |
| `NOTICE-rapidocr-node.md` | 原样拷贝自 `rapidocr-node@0.3.4` 的 `NOTICE.md` | `Copyright (c) 2021 RapidOCR Authors. All rights reserved.` / `Copyright (c) 2026 OSpoon. All rights reserved.` |
| `MODEL-LICENSES-rapidocr-node.md` | 原样拷贝自 `rapidocr-node@0.3.4` 的 `MODEL-LICENSES.md` | 模型及资源的许可与归属说明 |
| `LICENSE-RapidOCR.txt` | 原样拷贝自 RapidOCR v3.10.0 的 `LICENSE` | Apache-2.0；`Copyright (c) 2021 RapidOCR Authors. All rights reserved.` |
| `LICENSE-onnxruntime-node.txt` | **本项目补充**（`onnxruntime-node@1.30.0` 的 npm 包未随附 LICENSE 文件） | **ONNX Runtime**（<https://github.com/microsoft/onnxruntime>），MIT；`Copyright (c) Microsoft Corporation` |

`sharp` 与预编译 `libvips` 的许可文本不在此目录：它们随 npm 包位于 `node_modules/sharp/LICENSE`、`node_modules/@img/sharp-win32-x64/LICENSE`，打包后在 `resources/app.asar.unpacked/node_modules/` 下。

完整的功能对应关系、版权声明原文与履行方式见仓库根目录 [THIRD-PARTY-CODE.md](../../THIRD-PARTY-CODE.md) 与 [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md)。
