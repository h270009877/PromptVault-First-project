# 贡献指南（Contributing）

感谢你愿意改进 PromptVault！这份文档说明如何搭建开发环境、跑测试、写代码和提交改动。第一次参与开源也没关系，照着做即可。

## 一、行为准则

参与本项目即表示同意遵守 [行为准则（Code of Conduct）](CODE_OF_CONDUCT.md)。有安全问题请按 [安全策略（Security Policy）](SECURITY.md) 私下报告，不要公开 Issue。

## 二、开发环境

| 项目 | 要求 |
| --- | --- |
| 操作系统 | Windows 10 / 11（x64）——当前发布目标只有 Windows x64，其他平台未验证 |
| Node.js（运行时） | 22 或更高（`node -v` 查看） |
| npm（包管理器） | 随 Node.js 安装（`npm -v` 查看） |
| 磁盘 | 依赖安装后约 1 GB（含 Electron 与 OCR 运行时） |

## 三、本地起步

```bash
git clone https://github.com/h270009877/PromptVault-First-project.git prompt-vault
cd prompt-vault
npm ci            # 严格按 package-lock.json 安装依赖（首次约 2–5 分钟，含 Electron 与 OCR 原生模块）
npm start         # 启动软件（等价于 electron .）
npm run dev       # 开发模式启动
```

> 说明：本项目的渲染层（界面层）没有打包器（bundler），`src/renderer/` 下的脚本由 Electron 页面按 `<script>` 顺序直接加载；因此修改界面代码后重启软件即可生效，不需要编译。

## 四、常用脚本

| 命令 | 作用 |
| --- | --- |
| `npm start` | 启动软件 |
| `npm run lint` | ESLint（代码静态检查），提交前必须通过 |
| `npm run test:unit` | 纯 Node 单元测试（`tools/unit-core.mjs` 等），几秒出结果 |
| `npm test` | 全量自检（Electron 真实窗口 + Node 单测，约 15 分钟） |
| `npm test -- v060` | 只跑文件名含 `v060` 的自检 |
| `npm run notices` | 依赖变化后重新生成 `THIRD-PARTY-NOTICES.md` |
| `npm run dist` | 打包 Windows x64 免安装目录版到 `dist/`（输出体积约 800 MB，耗时数分钟） |

## 五、测试怎么写

自检脚本按文件名自动发现，无需手工注册：

- `tools/test-*.js`：由 Electron 启动真实窗口执行，通过 `mw.webContents.executeJavaScript(...)` 操作界面并断言；运行时使用临时 `userData` 目录（`tools/_testdir.js`），**不会碰你正在用的 PromptVault-data**。
- `tools/unit-*.mjs`、`tools/test-*.mjs`：由 Node 直接执行的纯函数测试（见 `tools/unit-core.mjs`）。
- 每个脚本输出 `PASS 名称 详情` / `FAIL 名称 详情`，退出码 0 表示通过；`npm test` 会汇总所有脚本并把完整日志写到 `tools/_run-all.log`。

约定：

1. 新增功能或修复缺陷时，在 `tools/test-<主题>.js` 补充断言；一个脚本内尽量覆盖主流程与边界。
2. 不要在测试里写死真实磁盘路径；需要用户目录、对话框、剪贴板的地方按现有脚本方式打桩（stub）。
3. 不要为了通过测试修改既有断言的预期，除非需求确实变了并在 PR 里说明原因。

## 六、代码约定

- **模块体系**：主进程、预加载脚本（`src/preload.js`、`src/share-preload.js`）与 `src/store.js` 等使用 CommonJS（`require` / `module.exports`）；渲染层（`src/renderer/`）是普通浏览器脚本，没有打包器，**不能使用 `import`**，也**不要写内联脚本**（页面内容安全策略 CSP 为 `script-src 'self'`）。
- **风格**：2 空格缩进、单引号、语句结尾带分号、使用 `const`/`let`、字符串模板拼接；每个源文件顶部保留职责说明注释；许可证标识为 MIT（SPDX：`MIT`）。
- **中文注释**：本项目面向中文用户，注释与界面文案用中文；允许保留通用英文术语（如 IPC、asar）。
- **安全红线**：
  - 渲染层只能通过 `preload` 暴露的白名单接口访问主进程能力，不开放 `nodeIntegration`，不关闭 `contextIsolation`；
  - 新开窗口 / 外部跳转 / 权限申请一律拒绝，外链只放行 `http` / `https`；
  - 读写本地文件必须走 `store.js` / 主进程的路径校验，不接受渲染层传入的任意路径；
  - 不往程序目录以外偷偷写文件（v0.5.3 约束）；图片旋转、裁切只在内存生效，不改素材库原图；
  - 运行期不联网下载模型或依赖：OCR 模型内置在 `src/ocr-models/`，禁止打开 `autoDownloadModels` 等自动下载开关。
- **第三方代码与许可**：不要把 GitHub 上的代码 / 模型直接拷进仓库。确需引入时，先确认许可证允许免费商用（如 MIT、Apache-2.0、BSD、ISC、LGPL 等且与本项目 MIT 兼容），在 [THIRD-PARTY-CODE.md](THIRD-PARTY-CODE.md) 登记「项目、仓库地址、版本、许可证、版权行原文、引入方式、是否修改、许可证副本位置」，在引用处源码文件头加归属注释，并把对方的许可证 / NOTICE 原样放进仓库（如 `src/ocr-models/`）；依赖发生变化后执行 `npm run notices`。
- **不要做的事**：不提交 `dist/`、`PromptVault-data/`、`node_modules/`、`*.log`、`*.miora`；不提交个人数据、密钥或证书。

## 七、提交信息与 Pull Request

提交信息建议使用 Conventional Commits（约定式提交）格式，前缀如下：

| 前缀 | 含义 |
| --- | --- |
| `feat:` | 新功能 |
| `fix:` | 缺陷修复 |
| `refactor:` | 重构（不改行为） |
| `docs:` | 文档 |
| `test:` | 测试 |
| `chore:` | 构建、依赖、杂项 |

示例：`fix(lightbox): 裁切手柄随图片旋转后方向正确`

提出 PR 前请确认：

- [ ] `npm run lint` 通过
- [ ] `npm run test:unit` 通过；涉及的 Electron 自检（`npm test -- <关键字>`）通过
- [ ] 依赖有增减时已运行 `npm run notices`
- [ ] 行为变化已更新 `README.md` / `CHANGELOG.md`
- [ ] 没有提交 `dist/`、运行数据、日志等无关文件

## 八、目录速览

详细架构见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。简要：

```
src/                    主进程与渲染层源码（见 README「目录结构」）
tools/                  自检脚本、验证脚本、测试夹具
assets/                 图标与演示种子素材
preview/                界面截图
docs/                   架构等开发文档
```
