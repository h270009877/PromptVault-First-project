# 第三方开源组件声明（Third-Party Notices）

> 适用于 PromptVault v0.7.2 及后续版本。本文件由 `node tools/gen-third-party-notices.mjs` 依据 `package-lock.json` 自动生成，请勿手工编辑；升级依赖后重新生成。

PromptVault 本身以 MIT 许可证发布（见 [LICENSE](LICENSE)）。程序运行与构建过程中使用了以下第三方开源组件，其版权归各自作者所有，并分别遵循各自的许可证。

> 按功能列出的 GitHub 开源代码 / 模型来源、版权声明原文与我们的履行方式，见 [THIRD-PARTY-CODE.md](THIRD-PARTY-CODE.md)。

## 一、随产品分发的第三方组件（运行时依赖）

以下组件由 `dependencies` 引入，打包时进入 `resources/app.asar` 或 `resources/app.asar.unpacked`：

| 组件 | 版本 | 许可证 | 作者 | 主页 |
| --- | --- | --- | --- | --- |
| @emnapi/runtime | 1.11.3 | MIT | - | - |
| @fastify/ajv-compiler | 4.0.9 | MIT | Manuel Spigolon | <https://github.com/fastify/ajv-compiler#readme> |
| @fastify/busboy | 3.2.7 | MIT | Brian White | <https://github.com/fastify/busboy#readme> |
| @fastify/deepmerge | 3.2.4 | MIT | Aras Abbasi | <https://github.com/fastify/deepmerge#readme> |
| @fastify/error | 4.3.0 | MIT | Tomas Della Vedova | <https://github.com/fastify/fastify-error#readme> |
| @fastify/fast-json-stringify-compiler | 5.2.0 | MIT | Manuel Spigolon | <https://github.com/fastify/fast-json-stringify-compiler#readme> |
| @fastify/forwarded | 3.1.2 | MIT | Douglas Christopher Wilson | <https://github.com/fastify/forwarded#readme> |
| @fastify/merge-json-schemas | 0.2.2 | MIT | Ivan Tymoshenko | <https://github.com/fastify/merge-json-schemas#readme> |
| @fastify/multipart | 10.1.3 | MIT | Matteo Collina | <https://github.com/fastify/fastify-multipart#readme> |
| @fastify/proxy-addr | 5.1.3 | MIT | Douglas Christopher Wilson | <https://github.com/fastify/proxy-addr#readme> |
| @img/colour | 1.1.0 | MIT | - | <https://github.com/lovell/colour> |
| @img/sharp-win32-x64 | 0.35.5 | Apache-2.0 AND LGPL-3.0-or-later | Lovell Fuller | <https://sharp.pixelplumbing.com> |
| @koromix/koffi-android-arm64 | 3.6.0 | MIT | - | - |
| @koromix/koffi-android-x64 | 3.6.0 | MIT | - | - |
| @koromix/koffi-darwin-arm64 | 3.6.0 | MIT | - | - |
| @koromix/koffi-darwin-x64 | 3.6.0 | MIT | - | - |
| @koromix/koffi-freebsd-arm64 | 3.6.0 | MIT | - | - |
| @koromix/koffi-freebsd-ia32 | 3.6.0 | MIT | - | - |
| @koromix/koffi-freebsd-x64 | 3.6.0 | MIT | - | - |
| @koromix/koffi-linux-arm | 3.6.0 | MIT | - | - |
| @koromix/koffi-linux-arm64 | 3.6.0 | MIT | - | - |
| @koromix/koffi-linux-ia32 | 3.6.0 | MIT | - | - |
| @koromix/koffi-linux-loong64 | 3.6.0 | MIT | - | - |
| @koromix/koffi-linux-ppc64 | 3.6.0 | MIT | - | - |
| @koromix/koffi-linux-riscv64 | 3.6.0 | MIT | - | - |
| @koromix/koffi-linux-x64 | 3.6.0 | MIT | - | - |
| @koromix/koffi-openbsd-arm64 | 3.6.0 | MIT | - | - |
| @koromix/koffi-openbsd-ia32 | 3.6.0 | MIT | - | - |
| @koromix/koffi-openbsd-x64 | 3.6.0 | MIT | - | - |
| @koromix/koffi-win32-arm64 | 3.6.0 | MIT | - | - |
| @koromix/koffi-win32-ia32 | 3.6.0 | MIT | - | - |
| @koromix/koffi-win32-x64 | 3.6.0 | MIT | Niels Martignène | <https://koffi.dev/> |
| @pinojs/redact | 0.4.0 | MIT | Matteo Collina | <https://github.com/pinojs/redact#readme> |
| @techstark/opencv-js | 5.0.0-release.1 | Apache-2.0 | Wilson | <https://github.com/TechStark/opencv-js#readme> |
| abstract-logging | 2.0.1 | MIT | James Sumners | <https://github.com/jsumners/abstract-logging#readme> |
| adm-zip | 0.6.3 | MIT | Nasca Iacob | <https://github.com/cthackers/adm-zip> |
| ajv | 8.20.0 | MIT | Evgeny Poberezkin | <https://ajv.js.org> |
| ajv-formats | 3.0.1 | MIT | Evgeny Poberezkin | <https://github.com/ajv-validator/ajv-formats#readme> |
| atomic-sleep | 1.0.0 | MIT | David Mark Clements | <https://github.com/davidmarkclements/atomic-sleep#readme> |
| avvio | 9.3.1 | MIT | Matteo Collina | <https://github.com/fastify/avvio#readme> |
| bidi-js | 1.1.0 | MIT | Jason Johnston | <https://github.com/lojjic/bidi-js> |
| clipper-lib | 6.4.2 | BSL | - | <git://github.com/junmer/clipper-lib> |
| commander | 14.0.3 | MIT | TJ Holowaychuk | <https://github.com/tj/commander.js> |
| cookie | 2.0.2 | MIT | Roman Shtylman | <jshttp/cookie> |
| define-data-property | 1.1.4 | MIT | Jordan Harband | <https://github.com/ljharb/define-data-property#readme> |
| define-properties | 1.2.1 | MIT | Jordan Harband | <git://github.com/ljharb/define-properties> |
| dequal | 2.0.3 | MIT | Luke Edwards | <lukeed/dequal> |
| detect-libc | 2.1.2 | Apache-2.0 | Lovell Fuller | <git://github.com/lovell/detect-libc> |
| es-define-property | 1.0.1 | MIT | Jordan Harband | <https://github.com/ljharb/es-define-property#readme> |
| es-errors | 1.3.0 | MIT | Jordan Harband | <https://github.com/ljharb/es-errors#readme> |
| escape-string-regexp | 4.0.0 | MIT | Sindre Sorhus | <sindresorhus/escape-string-regexp> |
| fast-decode-uri-component | 1.0.1 | MIT | Tomas Della Vedova - @delvedor | <https://github.com/delvedor/fast-decode-uri-component#readme> |
| fast-deep-equal | 3.1.3 | MIT | Evgeny Poberezkin | <https://github.com/epoberezkin/fast-deep-equal#readme> |
| fast-json-stringify | 7.4.3 | MIT | Matteo Collina | <https://github.com/fastify/fast-json-stringify#readme> |
| fast-querystring | 1.1.2 | MIT | Yagiz Nizipli | <https://github.com/anonrig/fast-querystring> |
| fast-uri | 4.2.4 | BSD-3-Clause | Vincent Le Goff | <https://github.com/fastify/fast-uri> |
| fast-uri | 4.2.4 | BSD-3-Clause | Vincent Le Goff | <https://github.com/fastify/fast-uri> |
| fast-uri | 3.1.9 | BSD-3-Clause | Vincent Le Goff | <https://github.com/fastify/fast-uri> |
| fastify | 5.12.10 | MIT | Matteo Collina | <https://fastify.dev/> |
| fastify-plugin | 6.0.1 | MIT | Tomas Della Vedova - @delvedor | <https://github.com/fastify/fastify-plugin#readme> |
| fastq | 1.20.5 | ISC | Matteo Collina | <https://github.com/mcollina/fastq#readme> |
| find-my-way | 9.11.0 | MIT | Tomas Della Vedova - @delvedor | <https://github.com/delvedor/find-my-way#readme> |
| global-agent | 4.1.11 | BSD-3-Clause | Gajus Kuizinas | <https://github.com/gajus/global-agent> |
| globalthis | 1.0.4 | MIT | Jordan Harband | <git://github.com/ljharb/System.global> |
| gopd | 1.2.0 | MIT | Jordan Harband | <https://github.com/ljharb/gopd#readme> |
| has-property-descriptors | 1.0.2 | MIT | Jordan Harband | <https://github.com/inspect-js/has-property-descriptors#readme> |
| ipaddr.js | 2.5.0 | MIT | whitequark | <https://github.com/whitequark/ipaddr.js> |
| is-network-error | 1.3.2 | MIT | Sindre Sorhus | <sindresorhus/is-network-error> |
| json-schema-ref-resolver | 3.0.1 | MIT | Ivan Tymoshenko | <https://github.com/fastify/json-schema-ref-resolver#readme> |
| json-schema-traverse | 1.0.0 | MIT | Evgeny Poberezkin | <https://github.com/epoberezkin/json-schema-traverse#readme> |
| koffi | 3.6.0 | MIT | Niels Martignène | <https://koffi.dev/> |
| light-my-request | 6.8.4 | BSD-3-Clause | Tomas Della Vedova - @delvedor | <https://github.com/fastify/light-my-request#readme> |
| matcher | 4.0.0 | MIT | Sindre Sorhus | <sindresorhus/matcher> |
| object-keys | 1.1.1 | MIT | Jordan Harband | <git://github.com/ljharb/object-keys> |
| on-exit-leak-free | 2.1.2 | MIT | Matteo Collina | <https://github.com/mcollina/on-exit-or-gc#readme> |
| onnxruntime-common | 1.30.0 | MIT | fs-eire | <https://github.com/Microsoft/onnxruntime> |
| onnxruntime-node | 1.30.0 | MIT | fs-eire | <https://github.com/Microsoft/onnxruntime> |
| p-retry | 8.0.1 | MIT | Sindre Sorhus | <sindresorhus/p-retry> |
| pino | 10.4.0 | MIT | Matteo Collina | <https://getpino.io> |
| pino-abstract-transport | 3.0.0 | MIT | Matteo Collina | <https://github.com/pinojs/pino-abstract-transport#readme> |
| pino-std-serializers | 7.1.0 | MIT | James Sumners | <https://github.com/pinojs/pino-std-serializers#readme> |
| process-warning | 5.1.1 | MIT | Tomas Della Vedova | <https://github.com/fastify/fastify-warning#readme> |
| quick-format-unescaped | 4.0.4 | MIT | David Mark Clements | <https://github.com/davidmarkclements/quick-format#readme> |
| rapidocr-node | 0.3.4 | Apache-2.0 | OSpoon | <https://github.com/OSpoon/RapidOCRNode#readme> |
| real-require | 1.0.0 | MIT | Paolo Insogna | <https://github.com/pinojs/real-require> |
| require-from-string | 2.0.2 | MIT | Vsevolod Strukchinsky | <floatdrop/require-from-string> |
| ret | 0.5.1 | MIT | fent | <git://github.com/fent/ret.js> |
| reusify | 1.1.0 | MIT | Matteo Collina | <https://github.com/mcollina/reusify#readme> |
| rfdc | 1.4.1 | MIT | David Mark Clements | <https://github.com/davidmarkclements/rfdc#readme> |
| safe-regex2 | 5.1.2 | MIT | James Halliday | <https://github.com/fastify/safe-regex2> |
| safe-stable-stringify | 2.5.0 | MIT | Ruben Bridgewater | <https://github.com/BridgeAR/safe-stable-stringify#readme> |
| secure-json-parse | 4.1.1 | BSD-3-Clause | Eran Hammer | <https://github.com/fastify/secure-json-parse#readme> |
| semver | 7.8.6 | ISC | GitHub Inc. | <https://github.com/npm/node-semver> |
| serialize-error | 8.1.0 | MIT | Sindre Sorhus | <sindresorhus/serialize-error> |
| set-cookie-parser | 4.1.1 | MIT | Nathan Friedly | <https://github.com/nfriedly/set-cookie-parser> |
| sharp | 0.35.5 | Apache-2.0 | Lovell Fuller | <https://sharp.pixelplumbing.com> |
| sonic-boom | 4.2.1 | MIT | Matteo Collina | <https://github.com/pinojs/sonic-boom#readme> |
| split2 | 4.2.0 | ISC | Matteo Collina | <https://github.com/mcollina/split2> |
| thread-stream | 4.2.1 | MIT | Matteo Collina | <https://github.com/mcollina/thread-stream#readme> |
| toad-cache | 3.7.4 | MIT | Igor Savin | <https://github.com/kibertoad/toad-cache> |
| tslib | 2.9.1 | 0BSD | Microsoft Corp. | <https://www.typescriptlang.org/> |
| type-fest | 0.20.2 | (MIT OR CC0-1.0) | Sindre Sorhus | <sindresorhus/type-fest> |
| yaml | 2.9.1 | ISC | Eemeli Aro | <https://eemeli.org/yaml/> |
| zod | 4.6.7 | MIT | Colin McDonnell | <https://zod.dev> |

### 需要特别说明的组件

- **RapidOCR 与 PP-OCRv4 mobile 模型**：文字识别（OCR）使用 `rapidocr-node`（Apache-2.0）。内嵌的检测 / 方向分类 / 识别模型与字典来自 RapidOCR v3.10.0 发布的 PP-OCRv4 mobile 模型（Apache-2.0，版权归 PaddleOCR / RapidOCR 及其权利人），位于 `src/ocr-models/`，随附许可证全文见该目录下的 `LICENSE-RapidOCR.txt`、`LICENSE-rapidocr-node.md`、`NOTICE-rapidocr-node.md`、`MODEL-LICENSES-rapidocr-node.md`。
- **Electron**：桌面运行时框架，MIT 许可证，版权归 OpenJS Foundation 与 Electron 贡献者；其内置的 Chromium、Node.js 等组件声明见发布包内 `LICENSE.electron.txt` 与 `LICENSES.chromium.html`。
- **sharp 与预编译 libvips（`@img/sharp-win32-x64`）**：sharp 本身为 Apache-2.0；其 Windows 预编译包内含 libvips，libvips 采用 LGPL-3.0-or-later。本产品未修改 sharp 与 libvips，仅以动态库方式随包分发；对应源码可从 <https://github.com/lovell/sharp> 与 <https://github.com/libvips/libvips> 获取。
- **onnxruntime-node**：MIT 许可证（`Copyright (c) Microsoft Corporation`），用于在本地推理 ONNX 模型；其原生库已解包到 `resources/app.asar.unpacked`。该 npm 包本身未随附 LICENSE 文件，本项目按 MIT 要求在 `src/ocr-models/LICENSE-onnxruntime-node.txt` 补齐了许可全文。

## 二、仅开发 / 构建期使用的组件（不随产品分发）

`devDependencies` 中的 Electron 开发工具链、electron-builder 等只用于开发调试与打包，不进入最终用户安装目录，其许可证以各自 npm 包为准（`node_modules/<包名>/LICENSE`）。

## 三、许可证全文与获取方式

- 各 npm 包完整许可证文本位于 `node_modules/<包名>/LICENSE*`，或执行 `npm install` 后查看。
- 直接用于功能的开源代码 / 模型与版权声明原文：见 [THIRD-PARTY-CODE.md](THIRD-PARTY-CODE.md)。
- OCR 相关许可与 NOTICE 副本：`src/ocr-models/LICENSE-*.txt`、`LICENSE-*.md`、`NOTICE-*.md`（随包分发）。
- Apache-2.0 许可证全文：<https://www.apache.org/licenses/LICENSE-2.0>
- LGPL-3.0 许可证全文：<https://www.gnu.org/licenses/lgpl-3.0.html>
- 如需某组件对应的完整源码或本声明遗漏的组件，请通过仓库 Issue 联系我们。
