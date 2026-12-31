# 第三方开源代码与资产清单（Third-Party Code & Assets）

> 本文件回答一个问题：**PromptVault 的哪些功能用了从 GitHub 获得的免费商用开源代码 / 模型？对方要求保留的版权声明原文是什么、我们保留在了哪里？**
>
> 相关文件：[LICENSE](LICENSE)（本项目 MIT 许可证）、[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)（按 `package-lock.json` 自动生成的运行时 npm 组件表，共 83 项）。本文件为手工维护，新增或升级第三方代码 / 模型时请同步更新。

## 一、按功能列出的开源代码来源

| 功能 / 模块 | 开源项目 | GitHub 仓库 | 引入方式 | 版本 | 许可证 | 是否修改 |
| --- | --- | --- | --- | --- | --- | --- |
| 大图预览 →「OCR 识别」（离线文字识别并复制到剪贴板） | **rapidocr-node**（RapidOCR 的 Node.js 实现） | <https://github.com/OSpoon/RapidOCRNode> · [npm](https://www.npmjs.com/package/rapidocr-node) | npm 依赖（`dependencies`），由 `src/ocr.js` 用 `await import('rapidocr-node')` 调用 | 0.3.4 | Apache-2.0 | 否 |
| 上述 OCR 的模型与识别流程上游 | **RapidOCR** | <https://github.com/RapidAI/RapidOCR> | 模型发布源：RapidOCR v3.10.0 的模型资源（ModelScope `RapidAI/RapidOCR`），下载后内置到 `src/ocr-models/` | v3.10.0（PP-OCRv4 mobile） | Apache-2.0 | 否 |
| 上述 OCR 的 PP-OCRv4 模型（检测 / 方向分类 / 识别 + 字典） | **PaddleOCR** | <https://github.com/PaddlePaddle/PaddleOCR> | 模型资产随程序内置（`src/ocr-models/`，4 个文件，约 16 MB） | PP-OCRv4 mobile | Apache-2.0 | 否 |
| 上述 OCR 的本地推理引擎 | **ONNX Runtime**（`onnxruntime-node`） | <https://github.com/microsoft/onnxruntime> | `rapidocr-node` 的运行时依赖，解包到 `resources/app.asar.unpacked` | 1.30.0 | MIT | 否 |
| 上述 OCR 的图像预处理 | **sharp** / **libvips** | <https://github.com/lovell/sharp> · <https://github.com/libvips/libvips> | `rapidocr-node` 的运行时依赖（`sharp` 与 `@img/sharp-win32-x64`、`@img/colour`），解包到 `resources/app.asar.unpacked` | sharp 0.35.5 | sharp：Apache-2.0；libvips：LGPL-3.0-or-later | 否 |
| 整个桌面程序的运行框架 | **Electron**（内置 Chromium / Node.js） | <https://github.com/electron/electron> · <https://github.com/chromium/chromium> | 运行时框架（`devDependencies` 安装、打包进 `PromptVault.exe` 与 `resources/`） | Electron 45.8.2 | MIT；Chromium 等组件见 `LICENSES.chromium.html` | 否 |

**除上表以外，其余功能全部是 PromptVault 自写代码，没有从 GitHub 复制第三方实现**，包括：本地 JSON 库存取 / 每日备份 / 自愈 / 回收站、团队同步、中文片段级对比、各工具调用模板、分组收集、悬浮球、标签与关键词、只读分享页、提示词拆解台与规则库，以及大图预览里的**旋转、裁切、缩放三件套、另存为、打开位置、还原**（这几项只用 Electron 自带的 `nativeImage`，见 `src/imgedit.js`，未引入第三方图像库）。

另外，`rapidocr-node` 还有一批通过 npm 自动安装的传递依赖（fastify、commander、yaml、zod、@techstark/opencv-js、clipper-lib、tslib 等）。它们随包分发，但只是被 `rapidocr-node` 间接引用，完整清单与各自许可证见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

## 二、版权声明原文（按各许可证要求保留）

### 1. rapidocr-node 0.3.4 — Apache License 2.0

- 来源：<https://github.com/OSpoon/RapidOCRNode>（npm 包 `rapidocr-node@0.3.4`）
- 版权行（引自该包 `NOTICE.md` 原文）：

  ```text
  Copyright (c) 2026 OSpoon. All rights reserved.
  ```

- 该项目声明它是 RapidOCR 流程的独立 Node.js 实现，并非 RapidOCR 官方发布，也不代表 RapidOCR 作者背书。
- 我们的使用方式：**未复制、未修改其源码**，仅作为 npm 依赖安装，在 `src/ocr.js` 中调用。
- 许可证与 NOTICE 副本（从 npm 包原样拷贝，随程序与源码仓库一起分发）：
  - `src/ocr-models/LICENSE-rapidocr-node.md`（Apache-2.0 全文，与 `node_modules/rapidocr-node/LICENSE.md` 逐字节一致）
  - `src/ocr-models/NOTICE-rapidocr-node.md`（与包内 `NOTICE.md` 逐字节一致）
  - `src/ocr-models/MODEL-LICENSES-rapidocr-node.md`（模型许可说明，与包内 `MODEL-LICENSES.md` 一致）

### 2. RapidOCR v3.10.0 — Apache License 2.0

- 来源：<https://github.com/RapidAI/RapidOCR>
- 版权行（引自其 `LICENSE` 原文）：

  ```text
  Copyright (c) 2021 RapidOCR Authors. All rights reserved.
  ```

- 许可证全文：`src/ocr-models/LICENSE-RapidOCR.txt`。
- 模型文件取自 RapidOCR v3.10.0 发布的模型资源（`https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv4/...`），下载后原样内置，未改动文件内容；运行时不联网、不再下载。

### 3. PaddleOCR（PP-OCRv4 mobile 模型）— Apache License 2.0

- 来源：<https://github.com/PaddlePaddle/PaddleOCR>
- 版权行（引自 PaddleOCR `LICENSE` 附录原文）：

  ```text
  Copyright (c) 2016 PaddlePaddle Authors. All Rights Reserved.
  ```

- 说明：RapidOCR 上游把 PP-OCR 模型资源标注为 Apache-2.0，并说明模型权利归模型原始权利人及相关 PaddleOCR 权利方所有（见 `src/ocr-models/MODEL-LICENSES-rapidocr-node.md`）。本项目只以未修改的模型文件形式随程序分发，不主张对模型本身的任何权利。

### 4. ONNX Runtime（onnxruntime-node 1.30.0）— MIT License

- 来源：<https://github.com/microsoft/onnxruntime>
- 版权行（引自其 `LICENSE` 原文）：

  ```text
  Copyright (c) Microsoft Corporation
  ```

- 为什么单独补一份许可：`onnxruntime-node@1.30.0` 的 npm 包里**没有随附 LICENSE 文件**。为满足 MIT 许可证「在副本中保留版权声明和许可声明」的要求，我们把它的 MIT 许可全文（含版权行）补在了：
  - `src/ocr-models/LICENSE-onnxruntime-node.txt`
- 该文件经 `build.asarUnpack` 解包，随程序位于 `resources/app.asar.unpacked/src/ocr-models/`。

### 5. sharp 0.35.5 / libvips — Apache-2.0 / LGPL-3.0-or-later

- 来源：<https://github.com/lovell/sharp>（作者 Lovell Fuller 等）；其 Windows 预编译包 `@img/sharp-win32-x64` 内含 libvips（<https://github.com/libvips/libvips>，LGPL-3.0-or-later）。
- 版权声明：sharp 的 `package.json` 标注作者为 Lovell Fuller，`LICENSE` 为 Apache-2.0 全文（该文件本身未另写版权行，以包元数据为准）；libvips 版权归 libvips 贡献者所有。
- 许可证副本：`node_modules/sharp/LICENSE`、`node_modules/@img/sharp-win32-x64/LICENSE`、`node_modules/@img/colour/LICENSE.md`，打包后位于 `resources/app.asar.unpacked/node_modules/...`（sharp 与 libvips 被 `asarUnpack` 解包）。
- 未修改 sharp 与 libvips；它们以动态库（`.dll` / `.node`）方式随包分发，未与 PromptVault 自有代码静态链接，用户可自行替换 `resources/app.asar.unpacked/node_modules/@img/sharp-win32-x64/lib` 下的库文件。

### 6. Electron 45.8.2 / Chromium — MIT / BSD 类许可

- 来源：<https://github.com/electron/electron>
- 版权行（发布包根目录 `LICENSE.electron.txt` 原文开头）：

  ```text
  Copyright (c) Electron contributors
  Copyright (c) 2013-2020 GitHub Inc.
  ```

- 随发布包分发的许可文件：`LICENSE.electron.txt`（Electron / Node.js 等 MIT 声明）、`LICENSES.chromium.html`（Chromium 及其内置组件的各项许可）。两者位于免安装目录版根目录，由 electron-builder 自动带入。

## 三、各类许可证的要求与我们的做法对照

| 许可证 | 许可证要求 | 我们的做法 |
| --- | --- | --- |
| Apache-2.0（rapidocr-node、RapidOCR、PP-OCRv4 模型、sharp） | ① 向接收者提供许可证副本；② 保留源码中的版权、专利、商标与归属声明；③ 若带 NOTICE 文件，再分发时须一并保留其中的归属声明；④ 修改过的文件须带显著修改说明 | ① 许可证全文放在 `src/ocr-models/`（rapidocr-node / RapidOCR）与 `node_modules/sharp/LICENSE`、`node_modules/@img/sharp-win32-x64/LICENSE`，随包分发；② 版权行写入 `src/ocr.js` 文件头与本文；③ `NOTICE-rapidocr-node.md` 原样保留；④ 我们未修改任何第三方文件 |
| MIT（onnxruntime-node、Electron） | 在软件副本中保留版权声明与许可声明 | onnxruntime：补 `src/ocr-models/LICENSE-onnxruntime-node.txt` 并写入 `src/ocr.js` 头；Electron：`LICENSE.electron.txt` 随包 |
| LGPL-3.0-or-later（libvips） | 提供许可副本；允许用户替换库；说明获取源码的途径 | 许可副本随包；动态库可替换；源码地址 <https://github.com/libvips/libvips> 已写入 `THIRD-PARTY-NOTICES.md` |

## 四、源码里的位置速查

| 第三方项目 | 代码中标注位置 | 许可文本 / NOTICE 位置（源码仓库） | 打包后可见位置（免安装目录版） |
| --- | --- | --- | --- |
| rapidocr-node 0.3.4 | `src/ocr.js` 顶部声明块 | `src/ocr-models/LICENSE-rapidocr-node.md`、`NOTICE-rapidocr-node.md`、`MODEL-LICENSES-rapidocr-node.md` | `resources/app.asar.unpacked/src/ocr-models/` |
| RapidOCR v3.10.0 | `src/ocr.js` 顶部声明块 | `src/ocr-models/LICENSE-RapidOCR.txt` | 同上 |
| PaddleOCR PP-OCRv4 模型 | `src/ocr.js` 顶部声明块、`src/ocr-models/README.md` | `src/ocr-models/MODEL-LICENSES-rapidocr-node.md` | 同上 |
| onnxruntime-node 1.30.0 | `src/ocr.js` 顶部声明块 | `src/ocr-models/LICENSE-onnxruntime-node.txt` | 同上 |
| sharp / libvips | `src/ocr.js` 顶部声明块 | `node_modules/sharp/LICENSE`、`node_modules/@img/sharp-win32-x64/LICENSE`（`npm install` 后即有） | `resources/app.asar.unpacked/node_modules/sharp/LICENSE`、`.../@img/sharp-win32-x64/LICENSE` |
| Electron / Chromium | （运行时框架，不嵌入源码） | 发布包自动生成 | 根目录 `LICENSE.electron.txt`、`LICENSES.chromium.html` |

## 五、维护约定

1. 以后新增任何来自 GitHub / npm 的开源代码、模型或资产：先在本文件按「项目、仓库、版本、许可证、版权行原文、引入方式、是否修改、许可副本位置」登记，再在引用处（源码文件头）加归属注释。
2. 升级 `rapidocr-node` 或更换模型后：同步替换 `src/ocr-models/` 内的许可与 NOTICE 文件，更新本文件，并执行 `npm run notices` 重新生成 `THIRD-PARTY-NOTICES.md`。
3. 不要删除 `src/ocr-models/` 下的任何 `LICENSE*` / `NOTICE*` / `MODEL-LICENSES*` 文件；`tools/test-containment.mjs` 会对它们做存在性校验。
4. 不要移除发布包根目录的 `LICENSE.electron.txt` 与 `LICENSES.chromium.html`。
