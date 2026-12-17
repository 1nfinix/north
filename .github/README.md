# North 诺思

North 是一款面向日常办公和软件开发的 AI 桌面助手，基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（MIT）构建。同一平台和架构使用统一安装包，默认连接 DeepSeek 官方模型。管理员可按机器部署内网或开发环境。

[下载安装包](https://github.com/1nfinix/north/releases/latest) · [更新记录](../NORTH-CHANGELOG.md) · [维护说明](../NORTH.md)

## 能做什么

- **写作**：周报、会议纪要、公文、邮件、翻译、长文总结。
- **汇报 PPT**：按大纲生成汇报 PPT，可以套用单位自己的模板，也可以把 Word、Excel 转成 PPT。
- **文档处理**：读取、编辑和转换 Word、Excel、PowerPoint 与 PDF 文件。
- **图表与网页**：生成图表，制作简单网页，检查网页显示效果。
- **开发**：在 Agent 预设里选编程预设，使用终端、插件管理、代码评审、排错、单元测试、接口文档等能力；新会话默认仍是「办公助手」。
- **自定义技能**：把包含 `SKILL.md` 的文件夹放进 `%USERPROFILE%\.north\skills` 即可新增技能，输入 `/` 调用，不需要重启。

内置办公技能：周报 `/weekly-report`、会议纪要 `/meeting-minutes`、公文写作 `/official-notice`、邮件 `/email-draft`、翻译 `/translation`、长文总结 `/long-summary`、图表 `/chart`、网页检查 `/browser-check`、网页制作 `/frontend-page`、技能创建 `/skill-creator`、汇报 PPT `/ppt-report`。

内置开发技能：`/code-review`、`/git-commit`、`/debugging`、`/unit-test`、`/code-explain`、`/sql-review`、`/api-doc`、`/script-helper`。

## 安全与隐私

- 默认在工作区内读写文件，执行有风险的操作前会先征求同意；用户可自行选择「完全权限」。终端和插件管理对所有用户开放。
- 关闭遥测，不向开发者上报使用数据。
- 安装包不含任何模型地址或密钥。真实配置由管理员放在每台电脑的用户目录，只保存在本机。

## 安装

### Windows

1. 从 [Releases](https://github.com/1nfinix/north/releases/latest) 下载 `north-<版本>-win-x64-unsigned.exe`，可以用 PowerShell 的 `Get-FileHash` 核对发布说明里的 SHA-256。
2. 默认使用外网。其他环境请管理员先部署系统配置。
3. 双击安装包。安装包未签名，如出现「Windows 已保护你的电脑」，点「更多信息」→「仍要运行」。
4. 打开 North，新建会话发一条消息，确认模型能回复。

升级时直接运行新安装包，用户目录里的配置和会话不会被覆盖。

### macOS

1. 从 [Releases](https://github.com/1nfinix/north/releases/latest) 下载与芯片对应的 DMG：Apple Silicon 选 `arm64`，Intel 选 `x64`。
2. 打开 DMG，把应用拖入「应用程序」。
3. 未签名应用首次打开时，在「系统设置 → 隐私与安全性」点「仍要打开」；也可在终端执行以下命令，再打开应用。当前打包配置的 `productName` 是 `North`，更名后须使用实际应用名。

```sh
xattr -dr com.apple.quarantine "/Applications/North.app"
```

macOS 上按 [NORTH.md](../NORTH.md#管理员模型设置) 所述行为填写 `DEEPSEEK_API_KEY`，有 key 时新会话默认使用 DeepSeek 官方模型。升级时替换应用，`~/.north/north.env` 和会话保留。

## 配置模型

安装包使用外网默认配置。外网与开发环境只使用官方模型，内网只连接管理员指定的网关。每台电脑只使用一份系统配置。个人密钥在应用设置中填写。部署路径、权限和本地生成步骤见 [管理员说明](../NORTH.md#管理员模型设置)。

## 从源码构建

使用仓库 `.node-version` 指定的 Node.js 版本和锁定的 pnpm。

```sh
pnpm install
pnpm run build:artifacts
pnpm run package:desktop:win:x64:unsigned
```

本地构建和 GitHub Actions 均只嵌入外网默认配置。参见 [Windows](workflows/north-windows-desktop.yml) 与 [macOS](workflows/north-macos-desktop.yml) 打包流程。

## 许可

North 沿用上游 DeepSeek Harness 的 [MIT 许可](../LICENSE)，第三方依赖许可见 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。上游项目的说明见 [README.md](../README.md)。
