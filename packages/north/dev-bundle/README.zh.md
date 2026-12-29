---
description: "North 开发能力层：开发工具、编程预设和模型请求头。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-north-dev-bundle

[English](README.md) | 中文

## 概述

North 的开发层提供终端、插件设置、编程预设、请求头和内置开发技能。

## 目录

- [使用本包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延后工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

桌面版开发环境默认使用编程预设，外网和内网默认使用办公预设。聊天预设使用诺思（North）身份和当前模型名称。

本地一次性命令通过 `DSH_WORKSPACE` 读取工作区路径。启用隔离的可写会话还提供 `DSH_WORK`。办公命令默认在临时目录运行，编程命令保留项目目录。办公预设的 `write` 检查根目录新建的典型临时文件和分析脚本名称。显式指定的命令路径和补丁操作仍遵循原有文件权限。用户要求的脚本检查后再保存到工作区。`present` 拒绝交付受管缓存或活跃沙箱临时目录中的文件。

在「设置 → 临时文件」管理隔离和保留天数。Windows 工作区写入模式复用沙箱私有目录，保留期由沙箱决定。其他本地会话使用 `<DSH_HOME>/cache/north-work`。启动或手动归档时，宿主两次核对已结束、过期且与宿主记录匹配的目录树。发现变化则保留原位。其余目录及记录移至同级 recovery-* 文件夹，最后一次检查后的写入也可从中取回。设置页单独统计归档中的普通文件，包括归属记录。归档不释放磁盘空间。缺少结束记录的异常会话、含链接或 `.keep`、`KEEP` 的目录受保护。宿主不扫描工作区查找可删除文件。 工作区路径缺失时，仍可归档与之无关的目录。办公预设检查工作区下 write 和 apply_patch 新建的典型过程文件。开启隔离时，宿主对比首个本地工具执行前和回合结束时的工作区根目录名称，在设置页分别提示各工作区最近一次完成对比时新增的脚本、缓存等候选项，不修改文件。归档缺失或不可读时会提示统计不完整。每个工作区最多保留 25 条提示，总计最多 100 条，优先淘汰最早的一组。会话结束时清除其提示，刷新设置页时清除已移除或重新注册的工作区提示。

North 创建临时目录前解析已有父目录的实际路径，拒绝将受管目录本身设为软链接。设置无法读取时，暂停隔离和自动归档，本地工具仍可用。设置格式损坏时，所有者可恢复默认设置，开启隔离并保留 7 天。其他读取错误不提供重置入口。

桌面 profile 在 North 配置包后列出本包。它最多注册 `north-lan`、`north-lan-2`、`north-lan-3` 和 `north-lan-4` 四条内网模型线路。只有设置了对应的 `NORTH_LLM{,2,3,4}_BASE_URL`，线路才会显示。第四条读取 `NORTH_LLM4_` 变量，模型标识和显示名的回退值为 `north-default-4` 和 `内网模型 4`。NORTH_LLM_HEADERS、NORTH_LLM2_HEADERS、NORTH_LLM3_HEADERS 和 NORTH_LLM4_HEADERS 是字符串值的 JSON 对象。桌面环境加载器在 Cordis 解析补丁前展开 NORTH_ 占位符。占位符缺失或 JSON 无效会阻止启动。某条线路未设置请求头变量时，该提供者收到空请求头对象。

Windows 外网仅使用官方模型。内网配置两条固定线路，默认第二条。开发环境配置三条固定线路，默认第三条。缺少工号或网卡信息时停用前两条。模型和网关必须与启动配置匹配。

每个内置代理预设都为独立的压缩后端配置四条线路的精确策略。未注册线路的策略不会匹配任何模型，因此不会生效。每条策略读取对应的 `NORTH_LLM*_MODEL` 和 `NORTH_LLM*_MAX_TOKENS`，模型标识与输出上限的回退值和提供者一致。小上下文模型的输出上限设置合理时，压缩余量会随之缩小；若配置更大的输出上限，仍需提供足够大的上下文窗口。

本包还装载自身的 `north-dev-session-headers` 插件。必填的 `headers` 列表指定写入当前 Session id 的 HTTP 头名；发行配置使用 `X-Session-Id` 与 `x-session-affinity`。模型调用没有 Session id 时，每次调用新建一个随机 UUID，并写入所有配置的头名。已有的模型配置请求头和其他插件贡献的请求头继续保留。

-----

<a id="understand-the-implementation"></a>
## 了解实现

每个目标条目都会替换前一层的完整配置，因此模型提供者条目重写 North 提供者的全部字段。根层的 `compaction-basic` 条目已禁用，配置补丁也无法直接修改预设中的嵌套插件条目，因此各预设声明需要完整覆盖。内置技能使用独立的注册表提供者，并复用现有的用户技能根目录。Session 请求头插件通过 `ctx.on()` 监听 `llm-pi-ai/request-headers` 并调用 `next()`；仅装载本配置包时生效。

-----

<a id="further-exploration"></a>
## 延伸阅读

- [North 运维说明](../../../NORTH.md)
- [开发技能](../skill-dev/README.zh.md)

-----

<a id="dev-note"></a>
## 开发备注

组合测试核对恢复的条目、权限预设、模型选择、精确压缩策略、请求头表达式及 Session 请求头插件配置。

<a id="model-experience"></a>
## 模型体验

本配置层通过系统提示词、模型提供者和预设条目间接影响模型输入。

#### KV Cache effect

同一部署中的提示词与预设定义稳定；模型结果追加到会话历史。

## 已知限制与延后工作

<a id="known-limitations-and-deferred-work"></a>

- 自定义请求头能否被网关接受取决于部署的网关，需要安装后验证。

-----
