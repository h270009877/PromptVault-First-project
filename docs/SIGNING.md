# Windows 发布签名与升级边界

> 适用版本：v0.8.3 起。目标是把「准备好可验签的发布流程」与「本机是否真的持有可信证书」分开，不用自签名冒充已签名，也不把未签名产物称为可自动静默更新。

## 当前真实状态

- 本项目未购买 / 未配置可信代码签名证书，公开发布的 EXE **未签名**。Windows SmartScreen 首次提示可能仍然出现，这是分发信任问题，不是程序逻辑缺陷。
- v0.8.3 提供的是**手动检查更新**：用户点击设置脚注的「检查更新」→ 只读查询官方 GitHub 最新正式版 → 有新版本时用户再点击、用默认浏览器打开发布页。应用不下载、不执行、不安装更新，也不保存更新包。
- 不具备代码签名凭据时，不启用后台静默下载或自动安装；也不建议用自签名证书冒充可消除 SmartScreen 的正式签名。

## 发布前就绪检查（只读）

```powershell
# 只报告是否就绪、凭据来源类别；不输出密钥值，也不修改证书库
npm run release:sign-check
node tools/signing-readiness.mjs --json

# 正式发布流水线可加硬门禁：缺少证书/密码时非零退出
npm run release:sign-require
```

electron-builder 读取环境变量：

| 变量 | 含义 |
| --- | --- |
| `WIN_CSC_LINK` 或 `CSC_LINK` | PFX / P12 文件路径、HTTPS URL 或 base64；建议优先使用受保护的 CI Secret 注入的 URL/文件，勿把私钥提交到仓库 |
| `WIN_CSC_KEY_PASSWORD` 或 `CSC_KEY_PASSWORD` | 对应证书密码；即使无密码 PFX 也请显式提供非空占位 |

`tools/signing-readiness.mjs` 只判断是否存在可用的来源与非空密码，并返回「本地文件名 / 远程主机 / 内联数据长度」类别，不会回显变量内容。它**不会验证证书确实可签名、未过期或受信任**；真正可信度必须在有凭据的构建机上实签后验签。纯 Node 单测 `tools/test-update-check.mjs` 已验证就绪检查不会泄漏 secret。

## 构建后真实验签

将证书和密码安全地提供给构建环境后，在干净工作树执行 `npm run dist -- --win dir --x64`（或 CI 对应构建步骤），然后对生成的 `PromptVault.exe` 或最终 zip 做只读 Authenticode 验证：

```powershell
# 验开发目录或解压后的 EXE；仅报告状态
powershell -NoProfile -ExecutionPolicy Bypass -File tools/verify-signature.ps1 -Path dist/PromptVault-0.8.3-免安装目录版-精简版/PromptVault.exe

# 发布门禁：不是 Valid 则非零退出
powershell -NoProfile -ExecutionPolicy Bypass -File tools/verify-signature.ps1 -Path dist/PromptVault-0.8.3-免安装目录版-精简版/PromptVault.exe -RequireValid
```

`tools/verify-signature.ps1` 使用 Windows `Get-AuthenticodeSignature` 读取 `Status / StatusMessage / SignerCertificate`，不会修改 PE 文件或信任库。**未配置真实可信证书、且没有经过实签与验签时，本项目的交付状态仍是未签名。**

## 为什么没有启用静默自动更新

- 静默自动安装需要签名密钥、受保护的发布通道与稳定更新源，还要处理权限、回滚、原子替换和供应链风险；本项目没有这些付费/托管前提，也不应伪造能力。
- 手动更新提示已经实现：固定官方 GitHub API、语义化版本比较、只接受正式版、响应限长、超时、拒绝非官方下载链接；自检模式完全不触网。详情见 [RELEASE-0.8.3-2027-01-02.md](RELEASE-0.8.3-2027-01-02.md)。
- 升级方式仍是下载新版包、退出旧程序、保留 `PromptVault-data/` 替换程序文件。发布前必须重跑签名就绪检查、最终验签、全量自检、OCR 与帮助冒烟，并按实际结果更新报告；缺失凭据时不得把发布门禁写成通过。
