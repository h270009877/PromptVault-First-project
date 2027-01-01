# v0.8.2 交付记录：偏好设置三合一 · 全局单实例

> 对应需求：软件只能启动一个版本、不能运行分身副本；将原「参数设置」「快捷键速查」「团队协作」三个独立弹窗合入一个带分类标签的偏好设置窗口（参考图 4）。数据格式不变。

## 1. 用户可见结果

- 顶栏设置按钮、`?`、底栏「团队」进入同一个「偏好设置」窗口的对应分类；左侧为图标 + 标题 + 说明三项，右侧一次只显示一个面板。
- 三个分类支持鼠标与方向键切换；右上角 ✕、当前页「完成」与 Esc 都关闭整个窗口。
- 原三项行间距、共享文件夹配置、开发者信息与四个帮助入口；原快捷键表四组内容；原团队署名、收发 / 导出、自动同步开关、版本差异、回执与动态全部保留，原控件 id、存储键、IPC 与业务逻辑不变。
- 正式运行共用系统临时目录的 `PromptVault-single-instance-lock` 单实例命名空间。开发目录、不同安装 / 解压目录或多个副本重复启动时，仅首个实例存活，后启动的进程退出并唤醒首个主窗口；后启动的副本不会初始化自己的数据目录。
- 自检使用独立临时 userData，仍可并行；不改变正式数据的存放位置。

## 2. 实现要点

- `src/main.js`：启动时先安装 `src/stdio-guard.js`（仅吞 stdout/stderr `EPIPE`）；正式实例先在共用锁目录取得 Electron 单实例锁，成功后才把业务目录切换到各自 `PromptVault-data`。`second-instance` 只唤醒原实例。
- `src/renderer/index.html`、`src/renderer/app.css`：统一 `settings-hub` 外壳；原设置、快捷键、团队面板保留自身 DOM 与 id，追加分类标签、对话框式页脚、窄屏响应式与滚动布局。
- `src/renderer/app/sync.js`、`shell.js`、`browsing.js`、`capture.js`：统一打开 / 切换 / 关闭逻辑与焦点漫游；保留设置默认值、行距即时生效、选择共享目录与团队业务行为；全部引导文案改为新路径。
- `tools/gen-manual.mjs`：内置手册同步 v0.8.2 与三合一、单实例说明；README、CHANGELOG、架构文档、第三方声明、SBOM 同步到 v0.8.2。

## 3. 验证

- 静态门禁：`tsc --pretty false` 0 error；`eslint .` 0 error / 0 warning；`check-tools.js` 82 个脚本 0 语法错误；SBOM 最新（129 个生产组件 / 130 条关系）。
- 新增 / 更新回归：`test-v082.js` 31/31（三 tab、三入口、关闭与键盘、参数即时生效、团队核心操作、引导文案、真实共享目录）；`test-single-instance.mjs` 7/7（两个真实 Electron 进程跨目录，后发退出、前发被唤醒、后发不初始化数据、前发正常退出）；`test-stdio-guard.mjs` 8/8；`test-v072.js` 19/19、`test-containment.mjs` 23/23 等适配全部通过。
- 本机全量 `run-all.js`：65/66 项通过，用时 1236 秒。唯一失败为 `test-v043.js` 的 `TITLE_EMPTY_BLOCKS_SAVE_AND_SHAKES`：界面已抖动、标题框闪烁、记录未写入，但 toast 文本被通用遮罩提示占用，属时序性断言；独立立即重跑 22/22 全通过。该断言涉及的标题校验与保存分支未改动。
- 打包产物：`electron-builder --win dir --x64` 成功，未签名（与既有发布一致）。`dist/win-unpacked` 230 文件 / 490,776,132 字节；补充使用说明后的分发目录 231 文件 / 490,796,380 字节。压缩包 218,973,059 字节、231 文件，CRC 校验通过，解压后无附带运行数据。
- 从 ZIP 独立解压出来的真实 `PromptVault.exe` 复验：`verify-ocr-packaged.js` 18/18（模型、许可、Windows x64 原生库、真实 OCR）；`verify-help-packaged.js` 7/7（打包后的离线手册页面与版本）；真实打包 EXE 双启动：首实例持有锁持续运行，次实例 exit 0，首实例数据初始化成功。

## 4. 交付物

- 分发目录：`dist/PromptVault-0.8.2-免安装目录版-精简版/`
- 压缩包：`dist/PromptVault-0.8.2-免安装目录版-精简版.zip`
- 校验文件：`dist/PromptVault-0.8.2-免安装目录版-精简版.zip.sha256`
- SHA-256：`da8634991870e3831e3cb46030cb62f4ba7bedce03f0465411d354c4c9bc7bef`
- 界面预览：`preview/v0.8.2-preview-general.png`、`preview/v0.8.2-preview-hotkey.png`、`preview/v0.8.2-preview-team.png`

## 5. 边界

- v0.8.2 之前的旧版本用自己的数据目录作单实例命名空间，因此不可能被新版的事后锁约束。用户升级时先退出旧进程，之后只从 v0.8.2 启动；不要把旧版与新版同时运行来实测。应用不提供自动更新（未签名离线分发）。
- 三合一仅调整信息架构与入口，不增删参数或团队同步语义；共享文件夹仍由各机自行设置，不随包携带。
