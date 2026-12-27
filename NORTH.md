# North（诺思）发行版维护说明

North 是基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（MIT）的桌面应用，面向日常办公和软件开发。所有用户都能在 Agent 预设中选择编程预设；内网和外网新会话默认使用「办公助手」（`office`），开发环境默认使用「编程助手」（`standard`）。North 连接已配置的局域网 vLLM / OpenAI 兼容网关，也可在有网络与密钥时使用 DeepSeek 官方模型。

- 稳定分支为 `main`。本版本开发基线为上游 dsh v0.3.0-rc.3，上游远程名为 `upstream`。
- North 技能与品牌代码位于 `packages/north/`；对上游文件的改动见下方清单，合并上游时逐项检查。
- 保留 `LICENSE` 与 `THIRD_PARTY_NOTICES.md`；关于页写明「基于 DeepSeek Harness (MIT)」。
- North 与原 North Dev 共用一个桌面应用和安装包。旧 `~/.north-dev/` 数据保留，统一版默认使用 `~/.north/`。

## 维护规则

- **不含单位信息**：项目计划开源，定位为通用的 AI 办公工具。仓库内的代码、技能、文档、测试、快照和提交信息都不得出现任何单位名称、地区与机构层级、内网地址与网段、内部系统名称或人员信息；需要举例时用「××」或通用说法。部署时真实配置放在每台机器的系统配置目录，不进入公开构建产物。本机敏感词钩子（`.git/info/north-sensitive-patterns`）和 `verify-north-addresses` 门禁负责拦截。
- **记录每次迭代**：每次迭代合并进 `main` 时，在 [NORTH-CHANGELOG.md](NORTH-CHANGELOG.md) 顶部追加一节，写明日期和新增、变更、修复、安全四类内容。

## 新增包


| 包 | 作用 |
|---|---|
| `packages/north/ui-brand`（`@deepseek-ai/dsh-north-ui-brand`） | 侧栏与新会话首屏的罗盘标志和「North 诺思」；保存原始 logo 和图标生成脚本 |
| `packages/north/skill-writing`（`@deepseek-ai/dsh-north-skill-writing`） | 十一个内置技能：周报（`weekly-report`）、会议纪要（`meeting-minutes`）、公文写作（`official-notice`）、邮件（`email-draft`）、翻译（`translation`）、长文总结（`long-summary`）、图表（`chart`）、网页检查（`browser-check`）、网页制作（`frontend-page`）、技能创建（`skill-creator`）、汇报 PPT（`ppt-report`）；「设置 → 技能」分区按 `/` 菜单读取的同一份注册表视图列出当前生效的技能（含来源），单独列出用户技能文件夹 `~/.north/skills` 中无法使用或被覆盖的条目，并能打开该文件夹 |
| `packages/north/bundle`（`@deepseek-ai/dsh-north-bundle`） | 基础配置层：品牌、按地址配置才显示的前两条局域网模型与 DeepSeek 官方模型（完整发行版由开发能力层覆盖模型选择逻辑）、DeepSeek 网页搜索与 HTTP 抓取、预装 Playwright 浏览器工具（路径由桌面启动时探测或 `NORTH_BROWSER_PATH` 指定）、办公助手预设、在基础层去掉完全权限、默认工作区建在 `<文稿>/North/default-workspace`、在基础层禁用终端服务 `terminal-controller`、在基础层禁用「设置 → 插件管理」入口（`ui-plugin-manager`）、关闭遥测、预装第三方侧边栏 `dsh-better-sidebar`（版本锁定在其 `package.json`；其文件接口不限于工作区，属于用户本人在界面上的操作，不给它打补丁） |
| `packages/north/dev-bundle`（`@deepseek-ai/dsh-north-dev-bundle`） | 开发能力层：启用终端、插件管理、编程与 PTC 等预设、可选完全权限、四条模型线路、压缩策略和按会话请求头；在办公配置包之后应用，根据部署环境选择默认预设 |
| `packages/north/skill-dev`（`@deepseek-ai/dsh-north-skill-dev`） | 八个内置开发技能，供所有用户使用 |

包名必须以 `@deepseek-ai/` 开头且不能设为 private，否则不会进入桌面版运行时。合并上游时，五个 North 包的版本须与 `apps/desktop/package.json` 一致，打包时由 `scripts/release/families.ts` 校验。

## 对上游文件的改动清单

- `apps/desktop/src/north-env.ts` 统一管理部署环境，`packages/north/dev-bundle` 选择默认助手并校验模型来源。

- `apps/desktop-publisher/src/{desktop-rollout,publish-desktop-rollout-ci,desktop-website-installer}.ts` 与桌面打包、上传脚本统一使用 North 文件名。合并上游后复跑发布、回滚、分阶段更新及网站安装包测试，核对文件名、大小和哈希。
- `scripts/plugin-entry-existing-exports.ts` 记录上游引入插件入口检查前已有的 `parseSkillFrontmatter` 导出，供 North 的写作与开发技能共用。上游提供独立解析入口后移除该项。

- `packages/subprocess/subprocess/src/index.ts` 的共享子进程环境过滤规则排除 `NORTH_*`，避免展开后的模型请求头和身份信息被隐式继承。合并上游后运行该包的 `tests/egress.spec.ts` 及 North 办公集成测试。
- `packages/sandbox/{sandbox,sandbox-local}` 提供 Windows 会话私有临时目录，`packages/shell/{tool-bash,tool-pwsh}` 支持办公预设选择临时目录。仅这四个上游包提供可选接口，默认行为不变。合并后用 `apps/web/tests/north-distribution.e2e.ts` 对照办公和编程预设。North 的注册、授权释放和交付检查位于 [workspace-hygiene.ts](packages/north/dev-bundle/src/workspace-hygiene.ts)，行为见[开发能力包说明](packages/north/dev-bundle/README.zh.md)。

**依赖安全升级**

改动文件：
- `package.json`
- `apps/desktop/package.json`
- `apps/web/package.json`
- `benchmarks/package.json`
- `pnpm-workspace.yaml`
- `pnpm-lock.yaml`
- `THIRD_PARTY_NOTICES.md`（依赖许可清单重新生成）。
- `packages/subagent/subagent-claude-code/tests/subagent-claude-code.spec.ts`、`packages/typert/generator/tests/type-model.spec.ts`（版本断言与 Zod 声明的 `URL` 编译环境）。
- `packages/api/` 下的 `account-controller`, `gateway`, `job-controller`, `remote-access`, `remotes`, `session-controller`, `settings-controller`, `terminal-controller`, `workspace-controller`, `workspace-files` 的 `package.json`。
- `packages/boot/` 下的 `plugin-manager`, `plugin-market` 的 `package.json`。
- `packages/client/` 下的 `connection`, `file-upload`, `product-analytics`, `ui-conversation`, `ui-plugin-manager`, `ui-sidebar-documentpreview`, `ui-sidebar-right`, `ui-trajectory`, `web` 的 `package.json`。
- `packages/context/` 下的 `harness-dev-context`, `session-reference`, `time-context`, `tmux-context` 的 `package.json`。
- `packages/core/` 下的 `agent-loop`, `agent` 的 `package.json`。
- `packages/credentials/` 下的 `deepseek-account-platform` 的 `package.json`。
- `packages/document/` 下的 `office-to-pdf` 的 `package.json`。
- `packages/experimental/` 下的 `action-cards`, `agent-team`, `api-speech-to-text`, `browser-use-stagehand-native`, `claude-code-mods`, `client-ui-cot-translation`, `client-ui-creation-recommendations`, `client-ui-forge`, `client-ui-plugin-recommendations`, `computer-use-cua-driver-native`, `creation-recommendations`, `cua-macos`, `cua`, `forge-github`, `forge-session`, `liveshare`, `plugin-recommendations`, `speech-to-text-sensevoice`, `subagent-oar` 的 `package.json`。
- `packages/extensions/` 下的 `cordis-host-runner` 的 `package.json`。
- `packages/feedback/` 下的 `command-feedback`, `message-feedback` 的 `package.json`。
- `packages/goal/` 下的 `goal` 的 `package.json`。
- `packages/host/` 下的 `plugin-inventory` 的 `package.json`。
- `packages/interaction/` 下的 `commands`, `permission-presets`, `user-approval`, `user-questions` 的 `package.json`。
- `packages/llm/` 下的 `llm-retry`, `llm`, `token-meter` 的 `package.json`。
- `packages/mcp/` 下的 `mcp-client` 的 `package.json`。
- `packages/plan/` 下的 `plan-mode` 的 `package.json`。
- `packages/preset/` 下的 `agent-preset-registry` 的 `package.json`。
- `packages/sandbox/` 下的 `sandbox-policy` 的 `package.json`。
- `packages/schedule/` 下的 `schedule` 的 `package.json`。
- `packages/session/` 下的 `session-projection-cache`, `session-projection`, `session-stats`, `session-title`, `session-turn-outline`, `working-directory` 的 `package.json`。
- `packages/session-query/` 下的 `session-log-export` 的 `package.json`。
- `packages/ssh/` 下的 `fs-ssh`, `sandbox-ssh`, `ssh`, `subprocess-ssh` 的 `package.json`。
- `packages/storage/` 下的 `storage-domain` 的 `package.json`。
- `packages/subagent/` 下的 `subagent-claude-code`, `subagent`, `tool-subagent` 的 `package.json`。
- `packages/todo/` 下的 `tool-todo` 的 `package.json`。
- `packages/typert/` 下的 `generator`, `loader`, `protocol`, `registry` 的 `package.json`。
- `packages/util/` 下的 `chunked-list`, `http-proxy` 的 `package.json`。
- `packages/web/` 下的 `web-fetch-http` 的 `package.json`。
- `packages/workspace/` 下的 `workspace` 的 `package.json`。

- 直接依赖：`zod` 4.4.3 / ^4.4.3 → 4.6.7 / ^4.6.7；`undici` 8.10.2 / 8.11.2 → 8.12.3；`@modelcontextprotocol/client` 2.2.0 → 2.4.0；`@modelcontextprotocol/sdk` ^1.31.0 → ^1.32.2；`dompurify` ^3.4.16 → ^3.4.17；`fflate` ^0.8.2 → ^0.8.3。
- 传递依赖覆盖：`express>body-parser` 2.3.0 → 2.4.0（高危漏洞）；`hono@4.13.7` → 4.13.14（中危漏洞，MCP 相关依赖）；`ajv>fast-uri` 3.1.8 → 3.1.9（中危漏洞）；`express-rate-limit>ip-address` 10.7.1 → 10.7.4（中危漏洞）；`qs@6.16.0` → 6.16.1（中危漏洞，多个上层依赖）。
- 传递副本对齐：`@modelcontextprotocol/sdk@1.31.0` → 1.32.2（测试服务器固定版本）；`zod@4.4.3` → 4.6.7、`node-gyp>undici` 6.28.1 → 6.29.1、`@electron/get>undici` / `@yao-pkg/pkg-fetch>undici` / `jsdom>undici` 7.29.1 → 7.30.1（各自主版本的高危漏洞修复）、`undici@8.10.2` → 8.12.3、`dompurify@3.4.16` → 3.4.17、`fflate@0.8.2` → 0.8.3（上层仍引用旧版）。
- `electron` 保持 44.7.0：`node-addon-require-builtin@0.1.9` 只识别该版本的 Node/V8 指纹，待原生插件支持 44.9.1+ 后再升级。`katex@0.16.47` 由 `micromark-extension-math@3.1.0` 的 `^0.16.0` 和 `mermaid@11.17.2` 的 `^0.16.47` 引入，未跨越上层版本范围强制覆盖。`http-cache-semantics@4.2.0` 的公告已撤回，未处理。

**pwsh 持久会话竞态**
- `packages/shell/tool-pwsh-persistent/src/index.ts`、`tests/{tools,loader-composition}.spec.ts`、`README{,.zh}.md`、`README.i18n.yaml`：stdin 等待后先复读 scrollback 捕获迟到的结束标记，未完成才用延续发送区分新输出与持续无输出的交互等待；假终端测试覆盖前后命令的输出归属，真实 pwsh 用例按命令检查最终结算原因，并拒绝超时和静默结算。`docs/config-catalog{,.zh}.md` 中该包的源码行号随之重新生成。

**组合接入**
- `apps/cli/package.json`：依赖 `@deepseek-ai/dsh-north-bundle`。
- `apps/desktop/src/project-manager.ts`：`DESKTOP_BUNDLES` 在 Web 模板后追加 North 配置包（初始化与恢复都用它）。
- `apps/desktop/src/north-machine.ts` 检查系统配置的所有者和访问权限。`packages/llm/llm-deepseek-api-key/src/index.ts` 在模型准入与凭据授权时检查 North 官方端点。
- `apps/desktop/src/main.ts` 在启动 Host 前加载系统配置，保留登录 Shell 变量，按系统配置确定模型路由。
- `apps/desktop/scripts/north-env-source.mjs` 只允许打包 `resources/north.env.external`。
- `tsconfig.base.json`（手写别名）、`tsconfig.host.json`、`tsconfig.client.json`：登记新包。
- `packages/north/bundle/cordis.patch.yml` 覆盖的插件 id 都须是上游实际存在的插件；dsh 0.2.2-alpha.2 删除了 `ui-deepseek-model-label-1017`，其禁用行已随之移除。

- `.gitignore`、`apps/desktop/tests/{north-env,north-env-source}.spec.ts`、`scripts/{verify-north-addresses,north-sensitive-hook}{,.spec}.ts`、`package.json`、`scripts/run-gates{,.spec}.ts`、`lefthook.yml`：示例配置、地址门禁与本机敏感词钩子。两套桌面打包工作流在构建前运行地址门禁，检查 North 文件中的网络地址和部署配置，拒绝跟踪真实环境文件。pre-commit 检查暂存新增行。pre-push 检查待推送提交的新增行与提交信息，合并提交与第一父提交比较。
- `.github/workflows/north-windows-desktop.yml` 与 `scripts/north-ci-workflow.spec.ts`：用外网默认配置打包，不向安装包写入真实配置，并限制安装包保留时间。
- `.github/workflows/north-macos-desktop.yml`：在 GitHub 托管机器上原生构建 arm64（`macos-latest`）与 x64（`macos-15-intel`）未签名 DMG；用外网默认配置打包，安装包保留 7 天，打包日志保留 14 天。
- `apps/desktop/tests/{installer-packaging,macos-signature,macos-disk-image-signature,shell-file-selection,packaged-runtime-verification,windows-asar-unpack,windows-update-publisher,installed-update-builder}.spec.ts`：测试打包显式允许示例配置。
- `apps/desktop/README{,.zh}.md` 与 `README.i18n.yaml`：本机配置及打包说明。

**品牌文案**
- `apps/desktop/installer/pages.nsh` 在首页显示目录输入框和选择按钮，浏览时按需追加产品子目录。`apps/desktop/scripts/electron-builder-config.mjs` 在 Mac 镜像标题上提示可拖入自选文件夹。
- `apps/desktop/src/locale.ts`（八种语言；关于页的「基于 DeepSeek Harness (MIT)」各语言都保留）、`apps/desktop/installer/locales/*.json`（八种语言的安装器文案）、`apps/desktop/installer/extract-report.h`。
- 上游新增的日、西、法、德、俄、葡六种界面语言同样换成诺思文案：`packages/client/locale/src/locales/*.ts` 的 `brand.localBuild`、`ui-conversation` 的首屏标题/徽标/输入框提示、`ui-settings-models` 的试用说明正文；`packages/north/*` 的字典和 `locale/*.json` 也补齐八种语言（`check:i18n` 要求）。
- `apps/desktop/tests/installer-packaging.spec.ts`：版权行与卸载显示名随产品名改为 North；`packages/client/ui-chat/tests/running-status.client.spec.tsx`（「处理中」）、`packages/client/ui-sidebar/tests/sidebar-root.client.spec.tsx`（`brand.localBuild`）、`scripts/client-build-environment.client.spec.ts`（官方构建标题）同理。
- `apps/desktop/src/main.ts`：关于面板 `applicationName`。
- `apps/desktop/scripts/electron-builder-config.mjs`：`productName: 'North'`、协议显示名、麦克风说明。协议仍是 `dsh://`。
- `apps/desktop/cli/dsh`、`apps/desktop/cli/dsh.cmd`、`apps/desktop/scripts/smoke-packaged-runtime.ts`、`apps/desktop/scripts/package-macos.ts`、`apps/desktop/scripts/package-target.ts`、`apps/desktop/scripts/verify-retained-desktop.ts`、`apps/desktop/tests/package-target-stages.spec.ts`、`apps/desktop/scripts/development-app.ts`：可执行文件名 `North`。
- `packages/client/ui-conversation/src/client/locales.ts`：首屏标题「让工作不偏航 / Keep work on course.」、徽标「内部版」、输入框提示。
- `packages/client/locale/src/locales/{zh,en}.ts`：`brand.localBuild`。
- `scripts/client-build-environment.ts`（`DSH_CLIENT_TITLE: 'North'`）、`apps/web/vite.config.ts`、`apps/web/index.html`、`apps/web/public/manifest.webmanifest`。
- `packages/client/ui-chat/src/client/chat/RunningWhaleTail.tsx`：静态指示图形。

**品牌图片**（由 `packages/north/ui-brand/scripts/render-assets.py` 生成，合并冲突时保留我方版本后重新生成）
- `apps/web/public/favicon.svg`、`favicon-dark.svg`
- `apps/web/public/icon-192.png`、`icon-512.png`、`icon-maskable-512.png`、`apple-touch-icon.png`：网页安装图标，由上游的 `apps/web/scripts/render-app-icons.ts` 从 `apps/desktop/resources/icon.svg` 生成（`pnpm --filter @deepseek-ai/dsh-web-frontend run render:app-icons`）。该脚本按两个分组标记裁切和缩放图块，North 把标记改为罗盘图块的 `<g filter="url(#tile-shadow)">` 与 `<g id="tile-artwork">`（`render-assets.py` 为 `icon.svg` 输出该 id），`tests/app-icons.spec.ts` 随之更新。重新生成 `icon.svg` 后需重跑此脚本。
- `apps/desktop/resources/icon{,-macos,-windows}.{svg,png}`、`tray-windows.ico`
- `apps/desktop/renderer/assets/welcome-brand.svg`
- `apps/desktop/installer/assets/brand{,-2x,-dark,-dark-2x}.png`、`uninstaller-sidebar.png`
- `packages/client/ui-chat/src/client/assets/running-whale@2x.png`

- `packages/client/ui-chat/src/client/locale.ts`：思考状态「深度求索中」改为「处理中」（「深度求索」是 DeepSeek 的中文公司名）。
- `packages/client/ui-chat/src/client/locale.ts`：中断提示 `message.failure.interrupted` 的「DSH 进程」改为「应用」，并提示先检查工作区文件再决定是否重新发起；同步 `README{,.zh}.md`、`tests/chat-view.client.spec.tsx`、`apps/web/tests/interrupted-turn.e2e.ts` 与 `snapshots/web/interrupted-turn/ui.expected.md`。
- `apps/web/tests/` 与 `snapshots/web/` 中写死的首屏标题、徽标和输入框提示改为诺思文案（14 个测试文件、6 个快照）。
- `apps/web/tests/pwa-manifest.e2e.ts`（应用名与罗盘 favicon 颜色）、`apps/web/tests/built-boot.expected.e2e.ts`（侧栏 `brand.localBuild` 文案）、`scripts/client-build-environment.client.spec.ts`（官方构建标题）随产品名更新。
- `packages/client/ui-settings-models/src/client/locales.ts`：首次启动「预览版说明」正文改为诺思内部试用说明（标题不变）；`src/onboarding-copy.ts` 的 `WELCOME_NOTICE_VERSION` 改为 `2026-10-23.1`，已确认旧说明的用户会再看到一次。对应测试：`tests/welcome-notice.client.spec.tsx`、`apps/web/tests/scaffold.ts`、`apps/web/tests/expected/onboarding-deepseek-config/welcome.expected.md`。

**离线图表构建与分发**
- `.gitignore`：忽略从 ECharts 依赖复制的 `assets/chart/echarts.min.js`，不提交生成文件。
- `pnpm-lock.yaml`：锁定 `echarts@5.6.0` 及其传递依赖。
- `scripts/clean.ts`：`pnpm run clean` 删除生成的 ECharts 文件。
- `scripts/clean.spec.ts`：核验清理仅移除生成文件，保留 `SKILL.md`。
- `scripts/gen-third-party-notices.ts`：在生成的许可清单中保留 Anthropic frontend-design 改编说明。
- `scripts/build.ts`：`build:check` 检查已构建的 North 技能包；完整 `build` 等待 Client bundle 后执行。
- `scripts/build.spec.ts`：核验产物检查在构建图中的执行顺序。
- `scripts/verify-north-skill-package.ts`（新文件）：检查 ECharts 生成文件非空，并核对 npm 包包含技能正文、`official-notice/references/` 的两个文件和许可文件。
- `scripts/check-workspace-constraints.ts` 与 `scripts/verify-north-skill-package.ts`：登记并核对汇报 PPT 的脚本、两份参考和默认模板随包分发。
- `package.json`：登记 North 技能包的构建后检查命令。

**技能校验**
- `packages/skill/skill/src/index.ts`、`packages/api/session-controller/src/skill-catalog.ts`、`packages/skill/tool-skill/src/index.ts`：设置页刷新、新会话技能菜单与首次模型目录显式重新发现；保留后续步骤的缓存。同步 `docs/subsystems/skills{,.zh}.md` 与 `skills.i18n.yaml`（`SkillViewOptions.refresh`、技能名称规则）。
- `packages/api/remotes/src/remote-events.ts`（及 `package.json`、`tests/remote-events.host.spec.ts`）：把技能注册表的 `skills/change` 事件转发给 Client，磁盘上增删改技能文件后 `/` 菜单随之更新。
- `packages/client/ui-workspace/src/client/navigation.ts`：新增 `newSessionWorkspace()`（新会话将打开的工作区），`startSession()` 改用它；「设置 → 技能」据此列出该工作区的技能。同步 `README{,.zh}.md`、`README.i18n.yaml` 与 `tests/workspaces-service.client.spec.ts`。
- `packages/skill/skill/src/index.ts`、`packages/skill/skill-filesystem/src/index.ts`：技能名称允许最多 64 个 Unicode 文字或数字，并以单个连字符分隔；文件系统解析与注册表统一校验。
- `packages/skill/tool-skill/src/index.ts`、`packages/client/ui-skill/src/client/user-text-rules.ts`、`packages/client/ui-conversation/src/client/input/decorations.ts`：识别 `/周报` 等中文技能命令。
- `packages/skill/skill-filesystem/src/index.ts`：把技能文件的 frontmatter 规则抽成导出函数 `parseSkillFrontmatter`（加载器的告警文本不变），供「设置 → 技能」复用；README 中英文「Skill format」一节随之说明。

**默认工作区目录**
- `packages/api/workspace-controller/src/{default-directory,index,default-workspace}.ts`：上游把 `<Documents>/deepseek-harness` 写死；改为配置项 `documentsSubdirectory`（默认值仍是 `deepseek-harness`，加载时校验为单个路径片段），North 配置包设为 `North`。同步 `README{,.zh}.md` 与 `tests/{default-directory,workspace-controller}.host.spec.ts`。

**`/` 菜单搜索**
- `packages/client/ui-skill/src/client/index.ts`：技能候选在名字匹配之后，追加描述中包含查询文字（不区分大小写的连续子串）的技能，因此输入 `/周报` 能找到 `weekly-report`。同步 `README{,.zh}.md` 与 `tests/browser-plugin.client.spec.ts`。

**仓库门禁**（让新包通过上游检查）
- `scripts/check-workspace-constraints.ts`：`packageFileExtras` 登记写作技能包的 `assets`。
- `scripts/verify-config-source-ownership.ts`：拒绝 `baseURL: !!js` 等普通内联地址写法；North 配置包在 `providers` 表达式中按 `NORTH_LLM_BASE_URL` 和 `NORTH_LLM2_BASE_URL` 决定是否注册线路。
- `scripts/verify-package-readme-model-experience.ts`：登记三个新包的模型体验说明。
- `apps/desktop/src/project-manager.ts` 与 `scripts/verify-product-use.ts`：North 配置包写在字面量 `DESKTOP_DISTRIBUTION_BUNDLES` 里，门禁把「Web 模板 + 该列表」当作桌面版默认组合，三个 North 包因此计入产品运行时使用。
- `scripts/package-dependency-policy.ts`：`SAFE_HOST_DEPENDENCY_EXPORTS` 登记 `parseSkillFrontmatter`（2026-10-23 维护者人工审核批准），`RUNTIME_ASSET_DEPENDENCIES` 登记作为离线资源分发的 ECharts。
- `scripts/verify-package-dependencies.ts`：把已登记的运行时资源依赖保留在 `dependencies`，其余 Client 构建输入仍按原规则分类。
- `scripts/verify-package-dependencies.spec.ts`：验证 ECharts 运行时依赖、普通浏览器依赖及缺失声明的反例。
- `scripts/verify-default-product-isolation.ts` 与其 spec：仅允许 North 配置包挂载 Playwright MCP 提供者及其运行时依赖；其他实验包与其他 bundle 仍被门禁拒绝。
- `scripts/release/installed-product-isolation.ts` 与其 spec：发布前的已安装依赖检查同样只放行「North 配置包 → Playwright MCP 提供者 → 其运行时」这两条边。
- `scripts/check-workspace-constraints.ts` 与其 spec：仅允许 North 配置包以运行时依赖声明 Playwright MCP 提供者。
- `scripts/product-package-policy.ts`：移除浏览器服务包的“仅可选”分类；North 已将其挂入默认运行时。
- `scripts/verify-repository-references.ts`：纯十进制数字不再当作提交短哈希；此修复已由上游实现，North 不再维护单独补丁。
- 重新生成的文档：`docs/module-graph{,.zh}.md`、`THIRD_PARTY_NOTICES.md`（预装侧栏 `dsh-better-sidebar`、ECharts 与 Anthropic 改编说明）、`docs/config-catalog{,.zh}.md`、`packages/extensions/cordis-client-runner/src/client/{slot-catalog,api-catalog}.ts`、`packages/extensions/tool-cordis/src/api-catalog.ts`、`packages/preset/agent-preset/skills/cordis-composition-reference/references/packages.md`。

**持续集成**
- `.github/workflows/north-ci.yml`（新文件）：向 `north` 开 PR 或手动触发时（推送不自动触发，以节省私有仓库的 Actions 免费额度），在 GitHub 托管机器上运行 `check:ci:static`、`check:ci:coverage`、`check:ci:windows-blocking` 和 `check:ci:north-web`。`north-web` 任务只安装 Chromium。
- `scripts/run-gates.ts` 的 `ci-north-web` 聚合与 `package.json` 的 `check:ci:north-web`、`test:web:north`：先 `build:artifacts`，再以 `DSH_SNAPSHOT=replay` 运行 `north-distribution.e2e.ts` 和 `north-theme.e2e.ts`；`scripts/north-ci-workflow.spec.ts` 校验从工作流到这两个测试文件的完整链路。PR 上的归档门禁与 PR 基准提交比较。static 任务设 `NODE_OPTIONS=--max-old-space-size=6144`：可选依赖导入、文档图等门禁要为整个仓库建 TypeScript 程序，峰值超过托管机器默认的 2 GB 堆上限。上游工作流依赖上游组织的运行机器、secret、Issue 配置或 PyPI 发布，对 North 不适用，已在仓库设置中停用（`gh workflow disable`，不改文件，可用 `gh workflow enable` 恢复）：CI、CI Python、CI Windows、E2E、Build PR preview、Issue lifecycle、Issue policy、weighted-approval、Release (dsh)、Release (vendor)。合并上游后如出现新的上游工作流，同样停用。
- `.github/workflows/north-windows-desktop.yml`（新文件）：手动触发，或在推送改动了该工作流或其缩放脚本时触发（GitHub 只通过推送触发登记默认分支以外的工作流），在 GitHub 托管的 `windows-latest` 上构建未签名的 win-x64 安装包，再运行 `test:installer`（中英文安装界面）、`test:updates:local`（本地更新流程），以及 `apps/desktop/scripts/north-windows-scaling.mjs`：静默安装后以 1、1.25、1.5、2 倍缩放启动已安装的应用。外网默认环境遇到欢迎页时进入 API 密钥页并选择「稍后配置」，等主窗口可见后检查主窗口和技能设置页没有横向溢出、设置对话框不超出窗口，截图后静默卸载。上游的 `windows-package.yml` 依赖本仓库没有的自托管运行机器。证据只作为该次运行的 artifact 保留，不发布、不上传；`scripts/north-ci-workflow.spec.ts` 校验其触发方式、运行机器和步骤顺序。
- `.github/workflows/north-macos-desktop.yml`：手动触发，或在推送改动该文件到 `north`、`main` 时触发；arm64 在 `macos-latest`、x64 在 `macos-15-intel` 上原生执行未签名打包，作业先核对机器架构；在 Apple Silicon 上经 Rosetta 构建 x64 时，打包后的运行时冒烟中 LibreOffice 转换会超时。两个架构各自上传 DMG 和打包日志，不签名、公证或发布到 Releases；`scripts/north-ci-workflow.spec.ts` 校验触发、矩阵、外网配置和归档规则。

**打包**
- `apps/desktop/scripts/desktop-package-environment.mjs`、`electron-builder-config.mjs`：未签名构建在所有平台跳过强制更新策略地址（上游只对 macOS 跳过）。
- `apps/desktop/packaging/README{,.zh}.md`：DMG 文件名随产品名改为 `north-<version>-mac-<arch>-unsigned.dmg`。

**Windows 命令执行**
- `packages/sandbox/sandbox-windows-acl/src/{runner,ffi,win32-abi}.ts`：没有控制台的沙箱运行器改为附加到一个不可见控制台（由短暂运行的 System32 `cmd.exe` 以 `CREATE_NO_WINDOW` 创建），Windows 10 1809 上执行命令不再闪出控制台窗口。同步 `README{,.zh}.md`、`README.i18n.yaml` 与 `tests/runner.spec.ts`。
- `packages/shell/pwsh-local/src/index.ts`：`ENV_OVERRIDES` 增加 `PYTHONIOENCODING=utf-8`，中文 Windows 上 Python 输出不再因 ANSI 代码页（GBK）而乱码。同步 `README{,.zh}.md`、`README.i18n.yaml` 与 `tests/executor.spec.ts`。

**减少动态效果**
- `packages/client/web/src/boot-page.module.css`、`packages/client/ui-input-trigger/src/client/MenuView.module.css`、`packages/client/ui-conversation/src/client/skeleton/InputBar.module.css`、`packages/client/ui-sidebar-terminal/src/client/terminal.module.css`：系统开启「减少动态效果」时，启动转圈、菜单骨架、输入框等待点和终端光标闪烁停在静态画面。

**主题配色**（配色表见下方「主题配色」）
- `packages/client/ui-theme/src/styles/design-platform.css`：新增 `--dsw-alias-button-send-{fill,hover,label}`，默认值等于信息按钮蓝底与白色箭头。
- `packages/client/ui-conversation/src/client/skeleton/InputBar.module.css`：发送按钮改读上述 send token。
- `packages/client/ui-theme/README{,.zh}.md`、`README.i18n.yaml`：「注册主题」一节说明 send token。
- 更新窗口（`apps/desktop/renderer/update-dialog.*`、`mandatory-update.css`）：上游 rc.3 起通过 `shell-theme.js` 读取设计平台 token 并自带深色模式，North 原有的 `--update-*` 配色已撤回，直接使用上游版本。
- `apps/web/tests/north-theme.e2e.ts`、`north-theme.overlay.yml`（新文件）与 `snapshots/web/north-theme/`（新目录）：浏览器配色验收；`apps/web/tsconfig.json` 排除、`tsconfig.host.json` 登记该 e2e。

**发行版回归**
- `apps/web/tests/north-distribution.e2e.ts`（新文件）：把两个 North bundle 作为已启用的 profile bundle 装载完整组合，验收品牌标题、预装侧栏标签、界面上的终端入口和「插件管理」中的内置插件配置，以及技能设置页：服务启动目录与新会话所在工作区分属不同项目，生效技能来自该工作区的项目 `.dsh/skills`（启动目录中的技能不出现）、`~/.agents/skills`、技能文件夹（含点文件）和内置技能，其 `/` 命令与新会话 `/` 菜单的技能项一致（含 `chart`、`browser-check`、`frontend-page`、`skill-creator`、`ppt-report`），并创建会话核对 Playwright MCP 工具目录；文件夹诊断列出异常条目和被覆盖条目；`apps/web/tsconfig.json` 排除、`tsconfig.host.json` 登记该 e2e。
- `apps/web/tests/expected/north-distribution/skills.expected.md`：记录办公和开发内置技能在设置页中的可见名称、命令和描述。

**测试可靠性**（上游文件，与 North 功能无关）
- `packages/experimental/ptc-runtime-python/py/bootstrap.py`：完成值检查 `_check_done_value` 与编码 `_encode_json_plain` 在游标内直接处理标量子元素，`_dump_scalar` 对精确的 `int`、`bool`、`None` 直接格式化（与 `json.dumps` 逐字节一致）。内存仍是 O(深度)；600 万元素列表的检查加编码从约 28.6 秒降到约 4 秒，覆盖率分区并发时不再触发运行时的 60 秒墙钟上限。
- `packages/boot/plugin-market/tests/repository-cache.spec.ts`：「Git 无法运行」一例原先用 1 毫秒超时，快的机器上 `git --version` 能在 1 毫秒内返回，超时落到之后的 `git init`，North CI 覆盖率任务因此反复失败；改为在 PATH 上放一个不应答的 `git` 替身；PATH 只含替身目录，Linux 的 `/bin/sh` 找不到 `sleep`，所以替身自己用 `/usr/bin:/bin` 调用 `sleep`。
- `apps/desktop/tests/fixtures/update-dialogs.mjs`：验收窗口被遮挡时仍渲染动画，等字体和有限时长的动画完成后截图，拒绝空图。
- `apps/desktop/tests/fixtures/local-updater.mjs`：Windows 上强制更新界面是父窗口里的框架，没有 `capturePage()`；两处截图改为在 Windows 上截父窗口页面（上游 rc.3 的第二处截图在 Windows 上直接报错）。
- `scripts/rescope-vendor.ts`：上游的 `listRescopeFiles` 已将 `git ls-files -z` 的输出缓冲区设为 16 MiB，North 不再维护单独补丁。
- `scripts/persistence-epoch-header.spec.ts`：改读已提交的 `docs/persistence-schema.json`（`verify-persistence-changes` 保证它与重新提取的结果一致），不再为读取一个请求头节点重新编译全部 Host 源码。

**测试快照**：`apps/desktop/tests/expected/*` 等随产品名更新。

## 主题配色

品牌客户端通过主题服务的 `overrideTokens()` 注册浅深色覆盖，颜色表位于 `packages/north/ui-brand/src/client/theme.ts`；卸载时恢复原主题，不修改用户外观偏好。说明文字档 `--dsw-alias-label-caption`（含输入框提示）在两种配色下对所有诺思表面都保持 4.5∶1 以上，由 `tests/browser-plugin.client.spec.tsx` 的对比度测试约束。桌面更新窗口使用上游的设计平台配色，不套用诺思配色。菜单透明材质、状态色、代码高亮与文档预览保持共享主题定义。

## 项目 Node 版本

`.node-version` 固定 North 的开发、CI 和桌面打包版本。更新上游后若根 `package.json` 的 Node 24 最低版本提高，同步更新此文件并运行 `scripts/north-ci-workflow.spec.ts`。macOS 和 Linux 可用 `scripts/north-pnpm` 代替 `pnpm`，例如 `scripts/north-pnpm exec node -v`。入口优先使用已安装的 `~/.local/share/north/node-v<版本>-<系统>-<架构>/bin`，否则检查当前 Node。版本不符会退出，不安装软件，也不改变当前终端。Windows 在运行 pnpm 前用本地版本管理器选择文件指定的版本。

## 开发检查

本机推送新分支时，仅当 `origin` 指向公开库 `1nfinix/north` 才排除其已跟踪的提交。其他远端的历史仍须检查。

从 `develop` 创建主题分支，通过 PR 合入。推送到 `develop` 或向三个长期分支提出 PR 时会运行 North CI。`North public files` 独立检查 Git 索引中的部署文件和工作流。推送和手动运行还会只读获取上游 master，在任务摘要列出差异统计，完整路径清单保存在日志中。提交和推送钩子逐行读取 Git 输出，本机敏感词列表位于 Git 公共目录下的 `info/north-sensitive-patterns`，未配置时仅跳过本机词表检查。

## 合并上游

以 `main` 为稳定分支，`develop` 集成开发变更，`upstream-sync` 用于合并公开上游。首次克隆请用 `git remote add upstream https://github.com/deepseek-ai/deepseek-harness.git` 登记上游。合并前先将同步分支快进至当前稳定版本。合并后把上游工作流的变更移入 `.github/upstream-workflows/`，只在 `.github/workflows/` 跟踪 North CI 和两个桌面打包工作流。检查 `git diff --cached --name-status`，避免无意启用上游发布和定时任务。本地执行上游测试前先在干净检出中运行 `node scripts/north-prepare-workflows.mjs`，冲突时先核对文件内容。通过合并请求将已验收的变更送入开发分支，再合入稳定分支。

用 `node scripts/north-upstream.ts` 只读比较当前工作区与本地 `upstream/master` 的共同基线。可指定其他 Git 引用，或加 `--list` 查看逐文件清单。脚本包括未提交和未忽略的新文件，按路径区分 North 自有代码、运行时代码、测试、生成文件、文档及其他配置。双方改动同一路径时单列，合并前优先检查这些文件。同路径不代表一定冲突。脚本不联网，未获取最新上游时只能反映本地引用。

```bash
git fetch upstream
git switch upstream-sync
node scripts/north-upstream.ts --list
git merge upstream/master
```

然后：
1. 解决冲突：文案文件保留上游新增的键，再套用上面的替换；图片冲突保留我方版本。
2. `pnpm install`，然后 `pnpm run gen-tsconfig-paths`。
3. `pnpm exec vitest run packages/north` 确认 North 配置层覆盖的条目在上游仍然存在。
4. `pnpm run build` 和 `pnpm test:expected:refresh`，检查快照差异。

## 管理员：模型设置

安装时可以选择应用目录。更改应用目录不会改变系统配置和用户数据的路径，也不会切换环境。

- Windows 安装首页直接显示安装目录，可编辑路径或点击「选择」。例如选择 `D:\Apps` 会安装到 `D:\Apps\North`。已选中名为 `North` 的文件夹时不会重复追加。新安装目录须为空，不能直接使用磁盘根目录。
- macOS 打开 DMG 后，在访达中打开目标文件夹，把 `North.app` 拖入即可。需要从应用内管理 `dsh` 命令时，建议使用「应用程序」目录。移动已有应用前先退出，避免在多个目录保留可运行的副本。

每个平台和架构只构建一个安装包。本机和 GitHub 工作流均嵌入 `apps/desktop/resources/north.env.external`，只含外网默认项。`NORTH_ENV_PATH` 如有指定，内容必须与外网默认项一致。请勿上传本机部署文件、网关或凭据。

| 配置来源 | 环境 | 模型来源 | 新会话默认助手 |
| --- | --- | --- | --- |
| `apps/desktop/resources/north.env.external` | `external` | 仅官方外网 | 办公助手 |
| `~/.config/north-private/internal/north.env` | `internal` | 仅配置的内网线路 | 办公助手 |
| `~/.config/north-private/development/north.env` | `development` | 仅官方外网 | 编程助手 |

在仓库根目录运行 `node scripts/north-local-env.mjs internal` 或 `node scripts/north-local-env.mjs development`，只在本机创建对应文件。已有文件不会被覆盖。内网模板需要管理员填写后才能使用。

切换前退出所有用户的 North。管理员创建系统目录，确保目录和配置只允许管理员写入、使用者可读。只复制一份文件到 macOS 的 `/Library/Application Support/North/north.env` 或 Windows 的 `C:\ProgramData\North\north.env`。备份旧配置后替换，再启动 North。不要将个人密钥写进共享文件。

管理员首次部署时使用可信的 `north.env` 原件。不要从个人目录移动文件来保留其原权限。目录和文件不能是链接，文件不能有多个硬链接。发现不可信的现有目录或配置时，启动会停止。先核对来源并备份，不要直接给未知内容提权。

- macOS 使用 root 所有的目录和文件，建议权限分别为 `755` 和 `644`。上级目录也须由 root 所有，除 admin 组外不得向组或其他用户开放写入。检查并移除额外的 ACL 允许项。
- Windows 在管理员 Windows PowerShell 5.1 中从仓库根目录运行 `.\apps\desktop\scripts\north-provision.ps1 -Source "$HOME\.config\north-private\development\north.env"`，按需替换来源目录。脚本只用于首次部署，目标已存在时拒绝覆盖。目录和文件由 Administrators、SYSTEM 或 TrustedInstaller 所有，只允许这些主体写入或替换。普通用户需有读取权限。系统无法读取 ACL 时停止启动。

外网和开发环境只接受 `https://api.deepseek.com/anthropic`，允许一个末尾斜杠。若旧设置保存了其他地址，请在模型设置中清空自定义 Base URL。内网模型仍使用已批准的网关。

没有系统文件时默认外网。外网和开发环境配置文件分别设置 `NORTH_ENVIRONMENT=external` 或 `NORTH_ENVIRONMENT=development`，均需 `NORTH_LAN_ONLY=0`，不能包含内网模型配置。内网文件使用本机生成的模板，填写网关和匹配的固定地址，至少配置一条线路。重复键、无效环境或混合模型配置会阻止启动。 新版会将旧配置值 `test` 识别为 `development`。升级应用后再分发新版开发环境配置。

从旧版升级时，先将原内网线路移至系统配置。个人 `~/.north/north.env` 和登录 Shell 可提供凭据与浏览器偏好，不能选择部署环境或替换网关。

- 代理：North 启动时检查本机 IPv4 地址，有以 `NORTH_PROXY_NETWORK` 开头的地址就把 `HTTP_PROXY`/`HTTPS_PROXY` 设为 `NORTH_PROXY`，模型和网页请求都走代理；生产网电脑直连。电脑上已设置 `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY` 时以其为准。
- 浏览器：桌面版在读取 `north.env` 后优先使用已有的 `NORTH_BROWSER_PATH`，否则按系统位置探测 Edge 或 Chrome；Windows 先查系统安装目录，再查用户安装目录，macOS 先查 `/Applications`，再查 `~/Applications`。已安装但仍报找不到浏览器时，在 `north.env` 中设置 `NORTH_BROWSER_PATH` 为程序的完整路径并重启；都找不到时只有浏览器工具调用报错。
- 内网环境按编号选择首条已配置的线路。旧会话保存的模型若不在允许范围内，须重新选择。网关限制只覆盖内置模型初始请求，代理、重定向、浏览器及其他工具需单独管理。
- 用户数据在 `%USERPROFILE%\.north`，与原版 DeepSeek Harness 的 `~/.dsh` 互不影响。
- 推理模型（Qwen3、DeepSeek V4 等）需要在 `packages/north/bundle/cordis.patch.yml` 的 `north-lan` 模型条目里补 `reasoningEfforts` 和 `compat.thinkingFormat`，见 `docs/user/guide/providers.md`。

## Windows 打包（需要 Windows 11 x64 机器）

打包脚本拒绝在 macOS 上交叉构建 Windows 安装包。

1. 安装 Node 24、Git、Python 3、Visual Studio C++ Build Tools 与 Windows SDK；`corepack enable`。
2. 克隆本仓库并切到 `main` 分支，运行 `pnpm install --frozen-lockfile`。
3. 复制 `apps/desktop/.env.windows.example` 为 `apps/desktop/.env.windows`，设置 `DSH_DESKTOP_APP_ID=io.github.1nfinix.north`。
4. 检查配置：`pnpm --dir apps/desktop run check:package`。
5. 打包：`pnpm --dir apps/desktop run package:win:x64:unsigned`，产物在 `apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/`。
6. 把安装包改名为 `North-<版本>-win-x64-setup.exe`，记录 SHA-256（`certutil -hashfile <文件> SHA256`）。

未签名安装包首次运行会出现 SmartScreen「未知发布者」提示，选择「更多信息 → 仍要运行」。

### 安装后验收

- 开始菜单、任务栏、托盘、安装器都显示罗盘图标；关于页显示「基于 DeepSeek Harness (MIT)」。
- 确认新会话的默认助手与系统配置对应，终端和插件页可用。
- 改 `north.env` 后重启能切换网关；写作技能可用；能生成 docx / xlsx / pptx 并导出 PDF。
- 抓包 30 分钟（启动、对话、办公任务、空闲），DNS 中不出现 `deepseek`、`deepseeksvc`、`myqcloud`；连接只指向本机回环地址、vLLM 主机，以及管理网电脑上的代理。
- 无法抓包时，先在管理员 PowerShell 执行 `ipconfig /flushdns`，再按上述场景使用 30 分钟，每 5–10 分钟执行一次 `Get-DnsClientCache | Where-Object { $_.Entry -match 'deepseek|myqcloud' }`（应无输出）和 `Get-NetTCPConnection -State Established | Where-Object { (Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).ProcessName -like '*North*' } | Select-Object RemoteAddress, RemotePort -Unique`（只应出现上述地址）。缓存条目会过期，需多次检查；此方法不覆盖 UDP。出口防火墙日志可替代。

## macOS 打包（未签名）

Apple Silicon 本机运行 `pnpm run package:desktop:mac:arm64:unsigned`。

本机验收后，将需要保留的统一版 DMG 原件移至仓库根目录的 `.north-releases/`，在 `03-output/` 建立同名绝对软链接。使用 `North-<版本>-mac-<架构>-unified.dmg`，同一提交修订时追加版本号。核对 SHA-256 后再清理构建目录。两个交付路径由 Git 忽略，`pnpm run clean` 会移除 `apps/desktop/.desktop-build/`。

在公开仓库手动触发 `north-macos-desktop.yml`，或推送该工作流文件到 `north`、`main`。`macos-latest`（Apple Silicon）执行 `package:desktop:mac:arm64:unsigned`，`macos-15-intel` 执行 `package:desktop:mac:x64:unsigned`；两者使用锁定的 pnpm 依赖和外网默认配置，不读取 `.env.macos`，也不需要 Apple 签名或公证凭据。每个目标的 DMG 位于 Actions artifact `north-macos-<arch>-unsigned-<run_id>-<run_attempt>`，保留 7 天；打包日志保留 14 天。未签名打包目前不生成 ZIP，工作流仍会收集将来可能产出的 ZIP。发布时把 DMG 上传到公开库的 Releases。

下载对应芯片的 DMG。先退出并备份旧 North 和 North Dev，保留用户目录，再将 `North.app` 拖到选定的安装目录。
