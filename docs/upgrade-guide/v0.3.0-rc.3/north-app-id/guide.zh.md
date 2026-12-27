---
kind: upgrade-guide
description: "North 安装包要求专用应用标识，Windows 检测到旧版 North 注册记录时会停止安装。"
---

# North 桌面应用标识

[English](guide.md) | 中文

## 变更

各环境统一使用 `io.github.1nfinix.north`。使用旧标识 `com.deepseek.harness` 的安装包与 DeepSeek Harness 共用注册项。Windows 检测到该注册项的名称为 North 时会停止安装。

## 迁移

1. 退出 North 并备份应用及 `~/.north`，保留原系统配置。
2. 如需自行打包，请在选用的打包预设或平台配置文件中设置 `DSH_DESKTOP_APP_ID=io.github.1nfinix.north`。签名时使用同一标识。
3. Windows 如有提示，请在旧版 North 的安装目录打开 PowerShell，执行 `& '.\Uninstall North.exe' /KEEP_APP_DATA` 保留用户数据，等待卸载完成后重新安装。无需卸载 DeepSeek Harness。macOS 在原目录替换 `North.app`。
4. 启动 North，核对原有会话和部署环境。确认 Windows 应用列表只有一个 North，或 macOS 应用的 `CFBundleIdentifier` 为新标识。
