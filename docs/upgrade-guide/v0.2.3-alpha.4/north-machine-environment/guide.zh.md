---
kind: upgrade-guide
description: "North 桌面版改用全机唯一配置选择模型线路，原个人设置和分版安装包不再决定模型来源。"
---

# North 桌面版每台电脑共用一个环境

[English](guide.md) | 中文

## 变更

North 和 North Dev 共用一个安装包。原先在应用内或个人 `north.env` 中配置了内网线路的管理员，应在首次启动新版前迁移配置。缺少系统文件时默认使用外网。North 继续使用 `~/.north`，原 `~/.north-dev` 数据保留。

## 迁移

1. 让所有用户退出两款应用。备份旧应用和配置，只安装 North。本机构建时取消设置 `NORTH_DEV_BUILD` 和 `NORTH_ENV_PATH`。
2. macOS 使用 `/Library/Application Support/North/north.env`，Windows 使用 `C:\ProgramData\North\north.env`。目录和文件只允许管理员写入，使用者可读。macOS 使用 root 所有者，Windows 使用 Administrators 所有者。使用普通文件，禁止链接。外网和开发环境请清空自定义 DeepSeek Base URL。
3. 内网部署运行 `node scripts/north-local-env.mjs internal`，设置 `NORTH_ENVIRONMENT=internal` 和 `NORTH_LAN_ONLY=1`。在生成的本机模板中填写批准的网关和匹配的固定地址，移除未用线路。个人凭据不要写进共享文件。
4. 外网或开发环境只需填写 `NORTH_ENVIRONMENT=external` 或 `NORTH_ENVIRONMENT=development`，另起一行填写 `NORTH_LAN_ONLY=0`。
5. 新建会话，确认开发环境默认编程助手，其他环境默认办公助手。内网会话选择已批准的网关，外网和开发环境会话选择官方模型。
