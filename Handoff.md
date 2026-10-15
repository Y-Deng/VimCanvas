# VimCanvas 项目交接（Handoff）

## macOS 接手入口（2026-10-14）

在 Mac 上继续适配与打包，请优先完整阅读 [`MACOS_HANDOFF.md`](MACOS_HANDOFF.md)。
它记录了当前代码基线、已确认的平台缺口、Mac 环境恢复顺序和验收标准。
macOS 原生 Apple Silicon 安装包入口及 RC4 本机验证已实现；RC5 已整合上游
补全／浮窗修复，逐批验收见 `MACOS_VALIDATION.md`。下面的 Windows RC5/RC4
历史记录不能当作对应 Mac 批次已通过的证据。

## 最新接手信息：2026-10-14 RC5

当前版本为 `1.0.0-rc.5`。RC5 将补全菜单和插件浮窗从“全局关闭 Web
预览”改为基于 Neovim 屏幕网格矩形的局部遮挡：光标块显示源码，只有与原生
浮层相交的富内容块暂时让出，其他 Markdown/LaTeX 预览保持挂载。后台回归
20/20 通过；受限代理中的完整 Electron+LazyVim GUI 仍在入口前退出，不能据此
声称桌面像素验收通过。交付细节与本地部署方式见 `RELEASE_RC5.txt`。
本机已用验证后的 `win-unpacked` 内容原位更新到 `%LOCALAPPDATA%\Programs\VimCanvas`；
已安装应用内部版本为 RC5，8403/8403 运行时文件哈希通过，原卸载程序、快捷
方式和用户数据保留。本机 NSIS 编译器因系统 DLL 重定位错误不可执行，RC5
安装器应由 Windows CI 构建，不能把此次原位更新写成 NSIS 覆盖升级已验收。
Windows CI `38534499288`（源码 `3b3ab64`）随后完整通过后台 20/20、核心
Electron GUI 7/7、许可清单、NSIS/ZIP 和发布包验证；artifact `11879803353`
保存到 2027-01-12。云端成功构建不等于本机已执行 NSIS 覆盖升级。

下面的 RC4/RC3 内容保留为历史基线，不要用其中版本号和哈希覆盖 RC5。

## 最新接手信息：2026-10-14 RC4

用户选择先做 Windows 小范围测试，不要求签名/自动更新。版本已推进到 `1.0.0-rc.4`，仍须区分小范围测试与稳定版发行。

交付文件、哈希及最终打包结果以 `RELEASE_RC4.txt` 为准。应用代码最后一次
变更是 `2cc3a39`（非整数缩放的 Canvas 重绘修复）；后续提交完善 CI 测试。
`83d769d` 的 GitHub Windows 运行 `38498853869` 已通过后台 20/20 和核心 GUI 7/7。
整条工作流 success，NSIS/ZIP 与发布包验证通过；最新批次保存在
`dist/ci-38498853869/dist`，对应回执/截图在同级 `work`，外层归档备份见 `RELEASE_RC4.txt`。
不要再把此前失败的 CI 或 `dist/ci-38495579045` 历史安装器当作最新交付。
普通源码恢复见 `BACKUP_RESTORE.txt` 顶部，包含显式 Electron 运行时下载。
当前 GitHub 连接器可以直接写入私密仓库；本地凭据助手不可用不等于无法上传。
远端提交采用 expected-SHA 非强制更新，并逐字导入对应 Git commit 对象，保持
本地 main/origin/main 与远端一致；修改前仍须重新确认状态。

- 默认内置 LazyVim（开发启动也包括在内）统一设置 `g:vimcanvas_release=1`，禁用首次启动自动下载，修复全新配置上 Treesitter 日志导致 `Press ENTER` 卡住的问题；显式系统 `user` 模式保持用户配置语义。
- `npm test` 本轮 20/20；增加 `scripts/runtime-lifecycle-smoke.cjs` 和无解析器/Mason缓存的首次启动测试。
- `npm run package:zip` 构建 ZIP、哈希并执行发布验证。`work/release-report.json` 记录当前产物结果；不要复用历史版本哈希。
- `npm run audit:distribution` 生成 `DISTRIBUTION_INVENTORY.json`（构建产物，不提交），覆盖 152 npm 包、32 插件、5 工具及字体。补齐 npm 未带的 node-client 许可证，出处是 5.5.0 对应 gitHead。
- `TESTING_GUIDE.txt` 随包分发，包含测试步骤、数据位置、反馈格式和真实人工验收表。
- RC4 桌面 GUI 基线在用户普通 Windows 会话通过 8/8：`e05b4642-c4d3-45cd-ae77-84ea96732917`，`2026-10-13T12:14:29.907Z`，见 `work/gui-suite-report.json`。此报告早于非整数缩放修复；后续核心 GUI 以云端 7/7 为准。RC3 历史报告保留在 `work/gui-suite-rc3-confirmed.json`。
- 打包不再复制开发机 `site` 缓存（含改名前绝对路径 junction 和未锁定解析器）；保留锁定 Neovim 自带解析器与插件源码，额外语言解析器由用户明确选择安装，与干净 CI 一致。
- Canvas 各行的裁剪/背景使用按 DPR 对齐的共同物理像素边界，修复非整数缩放反复重绘边缘变深；真实 Chromium 部分/全屏重绘逐像素一致。不要恢复为非整数裁剪边缘。
- CI 使用 `windows-2022` 执行 7 项核心 GUI；每项独立临时配置，统一保存回执、报告、截图。CI 小屏幕测试使用 65% 页面缩放，原生注入点击需乘 `getZoomFactor()`，`zt` 明确驱动滚动；不能删除断言来掩盖失败。
- 尚需干净 Windows 11 的安装/覆盖升级/卸载、原生中文 IME、多屏 DPI 和长时间编辑验收。自动 GUI 不等于这些项目已通过。
- `npm audit --omit=dev` 仍有 2 个 low（Mermaid 间接 KaTeX，GHSA-238p-pmpm-9mq7）；无 critical/high/moderate。不要说已完成全面安全/法律审计。
- 当前打包 `signAndEditExecutable: false`，PE 文件属性仍为 Electron 44.7.0；应用内版本和窗口标题正确。签名和产品元数据完善仍属正式发行前工作，不把该候选包称为品牌包装已完全完成。

下面是 RC3 交接基线；其版本、Git ahead 状态、包哈希与验证时间只用于历史参考。接手前必须重新核对 `git status` 和最新报告。

更新时间：2026-10-13  
当前版本：`1.0.0-rc.3`  
当前状态：Windows x64 发布候选版；核心功能和自动化回归已通过，但尚未达到稳定版 `v1.0.0` 的发行标准。

## 1. 接手时先做什么

项目根目录：

```text
C:\Users\DengYongjie\Documents\Codex\2026-10-10\zai\outputs\VimCanvas
```

GitHub 私有仓库：<https://github.com/Y-Deng/VimCanvas>

建议新对话首先依次执行：

```powershell
$project = "C:\Users\DengYongjie\Documents\Codex\2026-10-10\zai\outputs\VimCanvas"
git -C $project status --short --branch
git -C $project log -5 --oneline --decorate
Set-Location $project
npm test
```

然后阅读：

1. 本文件 `Handoff.md`；
2. `README.md`：功能、启动方式和历史设计说明；
3. `RELEASE_VALIDATION.txt`：已经完成的验证和正式版缺口；
4. `RELEASE_PLAN.txt`：发布计划；
5. `MIGRATION_VIMCANVAS.txt`：从旧产品名迁移的兼容边界；
6. `USER_GUIDE.txt`：用户操作说明；
7. `PREVIEW_PLUGINS.txt`：预览提供器接口。

不要假定工作区一定干净。修改前先检查 `git status`，保留所有不属于当前任务的用户改动，不要使用 `git reset --hard` 或覆盖式检出。

## 2. 产品目标与技术边界

VimCanvas 是一个由真实 Neovim/LazyVim 驱动的 Electron GUI 编辑器：

```text
键盘/鼠标
   ↓
Electron Renderer / Preload / Main
   ↓ Neovim RPC + UI protocol
随包或用户选择的 nvim --embed
   ↓ ext_linegrid + buffer snapshot/delta
Canvas 原生字符网格 + DOM 富内容覆盖层
   ↓
Markdown / KaTeX / Mermaid / 图片 / LaTeX 原位预览
```

它不是 Monaco/CodeMirror 上的 Vim 键位模拟器。Normal、Insert、Visual、命令、插件和 LazyVim 键位都由真实 Neovim 处理；浏览器层负责 GUI、字符网格和富内容显示。

必须长期保持的设计约束：

- Neovim 是编辑状态的唯一权威来源，前端不能另造一套 Vim 状态机。
- 富预览不得修改源码、行数或缓冲区；光标进入内容块时必须恢复可编辑源码。
- Canvas、光标和 DOM 覆盖层应在同一个已完成的 UI 版本/帧提交，避免移动光标时闪烁。
- 默认使用随包 Neovim 与隔离 LazyVim，不能读取、覆盖或升级宿主机配置。
- `user` profile 只能由高级用户显式选择；此时才使用系统 Neovim/用户配置。
- 更新和迁移不得静默覆盖用户设置、恢复记录或 LazyVim 配置。
- 本地图片读取必须继续经过主进程白名单、目录边界、大小和类型校验；不要给渲染进程任意文件访问能力。
- 预览接口是本地开发者级可插拔接口，不是在线插件市场；当前应用不应执行不可信预览代码或任意网络内容。

## 3. 当前实现状态

已完成的主要能力：

- 真实 Neovim `--embed` 和 LazyVim 16.0.1，32 个锁定插件。
- Windows 默认完全隔离的 Neovim/LazyVim 运行时；高级用户可选系统配置。
- `ext_linegrid` Canvas 渲染、明显的 Normal/Insert 光标、中文双宽字符绘制。
- Markdown 原位预览：标题、段落、表格、代码、KaTeX、Mermaid、本地图片。
- LaTeX 原位预览 Beta：常用公式环境、章节标题、简单宏和本地图片。
- 可插拔 preview provider 注册、版本化协议和共享缓存。
- 文件/文件夹打开、新建、保存、另存为、最近项目、重命名、回收站。
- 命令行目标、第二实例转交、拖放、系统剪贴板。
- 多缓冲区未保存内容恢复、后端崩溃后重连、版本化可写运行时修复。
- 图形化显示设置、字体/字号/行高、50%–200% 界面缩放。
- 增量行传输、Markdown 保守局部解析、DOM/KaTeX/Mermaid 缓存和脏行 Canvas 重绘。
- ZIP/NSIS 构建流程、第三方声明、运行时哈希、GitHub Actions Windows 工作流。
- 从旧产品名到 VimCanvas 的工程级重命名和一次兼容迁移。

当前并非完整 TeX IDE。LaTeX 预览不编译 PDF，不执行 `\input`、shell、TikZ，不完整支持参考文献、交叉引用和复杂宏。复杂分屏/弹窗仍会安全回退到 Neovim 原生网格，尚不是通用 multigrid 富文本合成。可选语言服务器也没有全部随包提供。

## 4. 关键文件和模块

| 文件 | 职责 |
|---|---|
| `main.cjs` | Electron 主进程、窗口、IPC、单实例、后端启动及生命周期 |
| `preload.cjs` | context-isolated 安全桥，公开 `window.vimcanvas` / `window.vimcanvasPreview` |
| `src/renderer.js` | Neovim UI 状态、Canvas、光标、富预览调度和前端交互主入口 |
| `src/backend-launch.cjs` | 创建嵌入式 Neovim 进程和环境 |
| `src/backend-profile.cjs` | `lazyvim` / `user` / `clean` profile 选择与隔离策略 |
| `src/rpc-session.cjs` | RPC 生命周期、请求结算、退出/EPIPE 防护 |
| `runtime/session.lua` | Neovim 侧会话、通知、模式和 buffer 数据接口 |
| `runtime/snapshot.lua` | 版本化缓冲区快照与增量数据 |
| `runtime/images.lua` | 图片预览需要的 Neovim 虚拟行/布局协作 |
| `src/preview-registry.cjs` | 可插拔预览提供器注册和选择 |
| `src/preview-providers.cjs` | 内置 Markdown/LaTeX provider 组装 |
| `src/inline-blocks.cjs` | Markdown 内容块解析和原位布局数据 |
| `src/latex-preview.cjs` | LaTeX Beta 解析与预览模型 |
| `src/render-cache.cjs` | 解析、DOM 和异步渲染缓存 |
| `src/image-loader.cjs` | 安全本地图片解析、校验和缓存 |
| `src/session-store.cjs` | 未保存缓冲区恢复记录 |
| `src/desktop-actions.cjs` / `src/desktop-ui.js` | 文件操作和桌面 GUI |
| `src/display-settings.cjs` / `src/ui-zoom.cjs` | 显示设置和缩放 |
| `src/packaged-runtime.cjs` | 随包运行时定位、校验、播种和修复 |
| `src/brand-compat.cjs` | 旧环境变量的一代只读兼容别名 |
| `src/brand-migration.cjs` | 旧用户数据到 VimCanvas 的非覆盖式迁移 |
| `scripts/test-all.cjs` | 后台测试聚合器，写入 `work/test-report.json` |
| `scripts/test-gui-all.cjs` | 8 组真实 Electron 桌面测试聚合器 |
| `scripts/stage-runtime.cjs` | 准备打包运行时 |
| `scripts/build-release.cjs` | Windows ZIP/NSIS 构建入口 |
| `scripts/release-smoke.cjs` | 对打包产物、运行时哈希和隔离性做验证 |
| `electron-builder.yml` | Windows 安装包/ZIP 配置 |
| `.github/workflows/windows.yml` | Windows CI；不会自动发 Release 或稳定标签 |

## 5. 启动、开发和打开目标

开发环境要求 Node.js 22.12 或更新版本。首次检出须恢复/安装锁定运行时，详情见 `README.md` 和 `BACKUP_RESTORE.txt`。

常用入口：

```powershell
# 默认示例和隔离 LazyVim
.\START_DEMO.cmd

# 开发启动
npm start

# 打开指定文件或项目目录
npm start -- "C:\path\to\notes.md"
npm start -- "C:\path\to\project"

# 显式使用宿主机 Neovim/配置
.\START_SYSTEM_NVIM.cmd
```

构建后的 `VimCanvas.exe` 不要求目标机器安装 Node.js、Neovim 或 LazyVim。不要把开发启动要求和便携包/安装包要求混为一谈。

## 6. 测试、验收和已知证据

任何涉及代码或随包运行时的修改，最低验证顺序：

```powershell
npm run build
npm test
npm run package:win
npm run test:release
```

真实桌面回归必须在普通 Windows 登录桌面运行：

```powershell
.\RUN_DESKTOP_TESTS.cmd
```

不要仅凭进程退出码认定 GUI 通过；必须读取 `work/gui-suite-report.json`，确认 `passed: true`、期望项目数一致且每项有完成 receipt。自动化测试期间不要手动输入或关闭测试窗口。

当前 RC3 的确认结果：

- 后台测试：`work/test-report.json`，`1.0.0-rc.3`，19/19 通过，时间 `2026-10-12T13:42:20.381Z`。
- 桌面 GUI：`work/gui-suite-report.json`，run ID `34d158a8-719a-4bf1-8941-da816aaff72e`，8/8 通过，完成时间 `2026-10-12T13:59:40.194Z`。
- GUI 范围包括性能/大文档导航、基本编辑、图片、LaTeX、缩放、显示设置、桌面文件与恢复、真实 LazyVim。
- 便携包：`dist/VimCanvas-1.0.0-rc.3-win-x64.zip`。
- ZIP SHA-256：`4dffb34f0587c6b1643fcb67d14af734b00e1f4e3ed3fb000e22f38cfe782736`。
- 发布验证已确认随包 Neovim/LazyVim 离线启动、8,551 个运行时文件哈希、27 个应用源文件、用户配置保留和 ZIP 完整性。

测试结果只对对应代码/产物有效。修改后必须重跑相关测试，不能沿用 RC3 报告。

## 7. 打包与发行边界

构建：

```powershell
npm run package:win
```

这会构建 renderer、准备随包运行时、生成 Windows 产物和校验和。开发机上的 `dist/` 和大体积 runtime 是生成/恢复产物，不应在未检查 `.gitignore` 和许可证边界前直接提交。

当前受限的代理执行环境不能可靠启动 NSIS 编译器；在普通 Windows 会话双击 `BUILD_INSTALLER.cmd`，然后运行发布验证。安装器尚未签名，也没有自动更新或公开 Release。

正式 `v1.0.0` 前仍须完成：

1. 在没有 Node、Neovim、LazyVim 和开发工具的干净 Windows 用户/虚拟机测试 ZIP 和安装器；
2. 验证离线首次启动、非管理员安装、升级、修复、卸载且保留用户数据；
3. 真实中文输入法的候选、提交、取消和标点测试；
4. 混合 DPI/多显示器移动；
5. 原生文件对话框、真实剪贴板/拖放、第二实例、外部文件冲突和真实回收站；
6. 长时间编辑/崩溃恢复 soak、大文档响应性；
7. 可分发依赖许可证审计、支持的 Windows 最低版本；
8. 代码签名和发布流程决策。

macOS 目前没有打包和实机验证。WSL2 可作为高级使用场景，但没有随包的隔离 WSL 后端，WSL 文件图片桥接也未完成，不应宣称正式支持。

## 8. VimCanvas 重命名与兼容策略

当前标识：

- npm package：`vimcanvas`
- Electron app ID：`io.vimcanvas.editor`
- 产品名：`VimCanvas`
- renderer API：`window.vimcanvas` / `window.vimcanvasPreview`
- Neovim RPC 前缀：`vimcanvas:`
- 环境变量前缀：`VIMCANVAS_`
- Windows 用户数据目录：`%APPDATA%\VimCanvas`

`src/brand-compat.cjs` 暂时读取旧 `LAZYWEB_*` 环境变量，新的变量优先。`src/brand-migration.cjs` 在首次打包启动时，从旧目录复制用户拥有的显示设置、配置、恢复记录和 welcome 副本；已有 VimCanvas 数据绝不覆盖，旧目录也保留用于回滚。大体积旧运行时不会复制。

由于 app ID 已改变，Windows 可能同时显示旧应用与 VimCanvas。用户应先启动 VimCanvas、确认配置和恢复数据，再卸载旧应用。历史 Git tag、验证快照和旧备份文件名不要重写，否则会破坏可追溯性。

## 9. Git 当前状态与备份

生成本文件前的状态：

```text
main...origin/main [ahead 2]
402f2a5 (HEAD -> main, tag: v1.0.0-rc.3) Complete VimCanvas engineering rename
67f75f2 Rebrand user-facing product as VimCanvas
8891033 (origin/main) Prepare 1.0.0-rc.1...
```

远端已经改名为：

```text
https://github.com/Y-Deng/VimCanvas.git
```

代理环境当前无法使用用户的 GitHub 凭据，因此不要把“本地已提交”误写成“远端已备份”。用户可在自己的 PowerShell 中推送：

```powershell
git -C "C:\Users\DengYongjie\Documents\Codex\2026-10-10\zai\outputs\VimCanvas" push --atomic -u origin main v1.0.0-rc.3
```

推送前再次运行 `git status` 和 `git log`，确认本交接文件是否已提交。不要 force-push；仓库应继续保持 Private，除非用户明确改变决定。

## 10. 推荐的下一阶段任务

优先收敛正式版，而不是继续扩展功能：

1. 提交本交接文件和更新后的 `RELEASE_VALIDATION.txt`，推送 `main` 与 `v1.0.0-rc.3`。
2. 在正常 Windows 环境生成 NSIS 安装器，记录哈希并运行 `npm run test:release`。
3. 在干净 Windows VM 完成安装、离线首启、升级、修复和卸载验收。
4. 完成真实中文 IME 与混合 DPI 测试；把结果写入 `RELEASE_VALIDATION.txt`。
5. 在 GitHub Actions 手动或推送触发 Windows workflow，保存远端 CI 证据。
6. 做依赖许可证和随包二进制审计，明确是否可以分发每个组件。
7. 修复验收中发现的问题后发布新的 RC；只有正式版清单全部闭合时才创建 `v1.0.0`。

若继续开发预览能力，应通过 `preview-registry` 增加 provider，复用光标显隐、虚拟行、缓存、图片安全桥接和版本化协议，不要把新格式直接硬编码到 Markdown 分支。

## 11. 给下一位代理的完成标准

每轮修改的交付至少应包含：

- 清楚说明修改了什么、未修改什么；
- 列出实际运行的测试及其结果，不把未运行的 GUI 检查写成通过；
- 如果触及用户界面，检查真实渲染结果和光标/源码切换，而不只检查 parser 输出；
- 如果触及后端生命周期，覆盖正常退出、崩溃、强制结束、EPIPE、过期 RPC 和恢复；
- 如果触及打包运行时，重新运行 `prepare:runtime`、打包和 `test:release`；
- 同步更新 `README.md`、`USER_GUIDE.txt`、`RELEASE_VALIDATION.txt` 等受影响文档；
- 提交前运行 `git diff --check`，查看 `git diff`，避免提交 `work/`、临时日志或无关文件；
- 保持项目私有和 `UNLICENSED` 状态，除非用户明确要求改变许可证或公开仓库。

本交接记录的是 `v1.0.0-rc.3` 基线。后续代码、报告或打包产物变化时，应同步更新本文件中的版本、测试证据、哈希和剩余风险。
