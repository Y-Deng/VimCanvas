# VimCanvas：macOS 开发交接

更新时间：2026-10-14。本文交给在 **Mac 本机、已 clone 的项目根目录**工作的 Codex。

## RC6 论文预览修复（2026-10-14）

在 RC5 macOS 分支上修复公式 label/mbox、纯文本及多行段落、按实际宽度/
字体测量预览高度；新增固定 PDF.js 6.4.299 的离线 PDF 插图第一页预览。
不修改用户论文，不安装 TeX/LSP/新编辑器插件。原路径限制、隔离配置、
禁网与禁脚本策略保持；第三方字体/CMap 许可随包。仍不是完整 REVTeX 或
BibTeX 编译器，引用显示键名，未支持结构保留源码。独立分支为
codex/latex-preview-rc6；构建提交 68f82ef 已通过后台 21/21、GUI 9/9、
最终包及 DMG/安装后 GUI，已更新 /Applications，系统仅保留一个注册版本。
31 个用户配置/显示设置/恢复文件内容与 mtime 未变；具体构建/安装/验证
事实见 MACOS_VALIDATION.md。
下面 RC5/RC4 内容为历史批次，不把旧哈希和测试记录当作 RC6 验收。

## RC5 整合（2026-10-14）

macOS 分支已整合 main 的 `2c81dbd` 补全／浮窗局部遮挡修复、`3b3ab64`
缩放测试时序修正及 `9e95b8a` Windows CI 交付记录。版本为 1.0.0-rc.5；
保留 RC4 的原生运行时、Command 输入和生命周期适配。构建提交 `554fce2`
已通过本机诊断 11/11、后台 21/21、核心与 Mac GUI 8/8、最终包校验、
DMG 实际复制应用与 `/Applications` 更新后的真实 GUI 复验。现只保留一个
已安装 RC5，测试应用副本已注销并移入废纸篓，用户资料及宿主配置不变。
RC5 的实际 Mac 验收单独记录在 MACOS_VALIDATION.md，不沿用下面 RC4 的
通过数字和哈希；未公证、干净机器／其他架构／人工输入法等边界仍保留。

## macOS 实施进度（2026-10-14 本机接手后）

已在 macOS 27.0.1 / arm64 上实现原生运行时恢复、平台路径、离线首启、
Command 菜单/输入、早期 open-file 队列和关闭/重开生命周期，以及 .app、
DMG、ZIP 的构建入口。默认配置仍完全隔离，版本保持 1.0.0-rc.4。
本机诊断 11/11、后台 21/21、核心与 Mac GUI 8/8、最终包签名／哈希／
禁网首启及从 DMG 复制出的真实应用 GUI 复验已通过。紧邻 $$ 的 Markdown
公式解析也已补回归；失败重试记录和未测项保存在独立验收报告。
macOS 构建为 ad-hoc 签名、未公证；仅原生 Apple Silicon 候选包。
可复现命令见 README.md，安装说明见 MACOS_GUIDE.txt；每项实际验收、
产物和未测项目以 MACOS_VALIDATION.md 及 work/ 当前回执为准。
下文保留原始交接要求和接手前事实（包括“命令尚不存在”等历史描述），
不作为接手后实现状态。Windows workflow 未移除，远端 CI 尚未触发。

## 0. 先读这一页

**任务：在现有 VimCanvas 上完成 macOS 适配，交付小范围测试用 `.app`、DMG 和 ZIP；保留 Windows 功能和默认隔离配置策略。不是重写编辑器，也不是立即发布稳定版。**

- 仓库：<https://github.com/Y-Deng/VimCanvas>；此前确认是 Private，接手后如需操作远端，重新确认权限与可见性。
- 本文核对的代码基线：`6a7f349e1c348af5ffe989739d9257e75294f0ae`，本地 `main` 与 `origin/main` 一致；这是编写时的本地状态，不保证接手时仍是最新远端状态。
- `package.json`：`vimcanvas` / `1.0.0-rc.5` / `UNLICENSED`；产品名 `VimCanvas`，app ID `io.vimcanvas.editor`。
- **macOS 尚未实现完整安装包，尚无 Mac 实机通过记录。** 本文是基于源码的交接方案，不是已完成的 Mac 功能说明。
- Mac 的 CPU 架构、系统版本、签名证书目前未知。先检查本机；优先完成本机原生架构，不默认 Intel、Rosetta 或 Universal。
- 用户目前只做小范围测试。默认不新增第三方插件，不购买证书，不公开仓库，不发公开 Release，不创建稳定 `v1.0.0` 标签；这些决策须另行确认。
- `Handoff.md` 顶部是 Windows RC5 状态，下半部分保留 RC4/RC3 历史。**本次 Mac 工作以本文和当前代码为入口，不照搬旧文档中的 Windows 命令、旧 Git 状态和旧恢复流程。**

本次 Windows 侧只新增交接文档、添加入口，没有实现 Mac 代码，也没有运行 Mac 测试。本文的创建不代表已提交或推送；若 clone 中没有本文，请用户把它复制到项目根目录。

## 1. 产品是什么，哪些行为不能破坏

VimCanvas 使用真正的 `nvim --embed`，不是浏览器编辑器上的 Vim 键位模拟器。

```text
键鼠/输入法 → Electron Renderer → Preload → Main → Neovim RPC / LazyVim
                                                     ↓
                         UI ext_linegrid + buffer snapshot / delta
                                                     ↓
                       Canvas 字符网格 + DOM 原位富内容覆盖层
```

已有功能：真实 Normal/Insert/Visual/Select 模式、LazyVim 键位和插件；Markdown/KaTeX/Mermaid/本地图片；LaTeX 章节、公式、图片原位预览 Beta；字体/字号/行高设置、界面缩放；打开文件/目录、保存、最近项目、剪贴板、恢复副本和后端重连。

必须保留：

1. **Neovim 是编辑状态唯一来源。** 不另建前端 Vim 状态机，不让前端猜模式覆盖 RPC 状态。
2. 光标进入富内容块时显露源码，移出再渲染；预览不得修改源文件、缓冲区文本或行数。复杂弹窗/分屏可安全回退原生网格。
3. Canvas、光标、DOM 覆盖层按同一已完成的 UI 版本提交；保留增量数据、缓存和脏行更新，避免光标移动闪烁。
4. 保留 `2cc3a39` 的物理像素边界对齐修复：相邻行裁剪/背景共享按 DPR 对齐的边界，不能改回分数像素边缘反复叠加。
5. 默认内置 Neovim + 隔离 LazyVim；**不能读取、覆盖、升级宿主 `~/.config/nvim` 或其插件/缓存**。`VIMCANVAS_PROFILE=user` 是明确选择的高级模式，不能作为自动兜底。
6. GUI 默认隔离启动设置 `g:vimcanvas_release=1`，禁用隐式 Mason、Treesitter、Blink 原生组件下载；不因迁移平台重新开启首次启动自动下载。
7. 更新/修复保留用户键位、显示设置、恢复副本；恢复到未保存缓冲区，不自动覆盖原文件。
8. 保留 context isolation、IPC 校验、DOM 清理和本地图片真实路径/目录/类型/大小校验；不要为预览开启任意文件访问或执行不可信代码。
9. LaTeX 是原位预览，不是 TeX/PDF 编译器；Org 预览、Linux 发行、在线插件市场不在本次范围。

## 2. 接手时的最小检查

从用户已经 clone 的根目录运行；不要使用原 Windows 绝对路径，也不要重新克隆覆盖现有目录。

```bash
pwd
git status --short --branch
git log -5 --oneline --decorate
git remote -v
sw_vers
uname -m
node --version
npm --version
git --version
xcode-select -p
```

这些命令只用于检查。工具缺失时先报告并解释所需安装，不无提示安装 Homebrew、修改全局 PATH 或宿主 Neovim 配置。不要打印全部环境变量、凭据或私钥。

有 Node 后检查进程架构：

```bash
node -p 'JSON.stringify({platform:process.platform,arch:process.arch})'
```

Apple Silicon 上须留意终端/Node 是否运行在 Rosetta 下。构建目标、Electron、Neovim、辅助工具必须架构一致；不能只根据 `process.arch` 就推断物理硬件和另一架构已验证。

先读 `MACOS_HANDOFF.md`、`package.json`、`electron-builder.yml`，再读以下文件：

- `Handoff.md` 的 RC4 最新部分、`RELEASE_RC4.txt`：Windows 基线证据。
- `src/backend-launch.cjs`、`src/backend-profile.cjs`、`src/packaged-runtime.cjs`：运行时与隔离边界。
- `scripts/stage-runtime.cjs`、`scripts/after-pack.cjs`、`scripts/build-release.cjs`：目前的打包链。
- `.github/workflows/windows.yml`、`scripts/test-all.cjs`、`scripts/test-gui-all.cjs`：现有测试入口。
- `PREVIEW_PLUGINS.txt`：只在修改预览接口时深入阅读。

修改前查看当前仓库适用的 `AGENTS.md`；保护已有用户改动。可以在干净状态、没有既有适配分支时建议使用 `macos-support` 分支；不要硬重置、强推或重写旧标签。提交/推送按当前用户授权处理。

## 3. 依赖与 clone 的边界

以下是仓库锁定版本，不是要求“升级到最新版”：

| 组件 | 当前基线 |
|---|---|
| Node.js | `engines >=22.12.0`；Windows CI 使用 `24.19.0` |
| Electron / electron-builder / esbuild | `44.7.0` / `26.15.3` / `0.28.2` |
| Neovim 二进制 | `0.12.6`，与 npm 包 `neovim@5.5.0` 不同 |
| Markdown / 公式 / 图 | `marked@18.1.0`、`katex@0.18.10`、`mermaid@12.1.0` |
| LazyVim 插件 | 32 个锁定检出，以 `config/lazyvim/lazy-lock.json` 为准 |
| 插件来源 | `config/plugin-sources.json` |
| 辅助工具 | `fd@10.5.0`、`rg@15.2.0`、`fzf@0.74.5`、`lazygit@0.66.0`、`tree-sitter@0.27.1` |

普通 clone **不包含** `node_modules/`、`vendor/`、`dist/`、`work/`、`backups/`、生成的 renderer bundle 和分发清单。它包含应用源码、锁文件、配置快照、示例、字体、测试脚本和说明，**不是已安装好 Neovim/LazyVim 的运行环境**。

获得必要网络权限、确认 Node 环境后，下面是现有的开发依赖准备入口：

```bash
npm ci
node node_modules/electron/install.js
node scripts/restore-lazyvim-config.cjs
npm run build
```

注意：

- 在 Mac 上重新安装依赖；不要从 Windows 复制 `node_modules`、`.exe`、缓存、编译器产物或整个 `vendor`。
- 恢复配置脚本在已有配置不同的情况下拒绝覆盖；先比较并保留差异，不删除配置以强迫它成功。
- **以上只完成 npm/配置/前端准备，并不保证 `npm start` 已能运行。** Neovim 与插件恢复仍须完成第 4 节的适配。
- 不要直接运行 Windows 的 `install-nvim.ps1`、`install-tools.ps1`、`.cmd` 启动器，也不要把 PowerShell 作为 Mac 产品运行前提。
- `bootstrap-pinned-plugins.cjs` 目前写死 `nvim-data`，修复之前不把它当作 Mac 插件安装完成的证明。
- `lazyvim-cli.cjs` 本身没有 GUI 那套 `g:vimcanvas_release=1` 注入；不要盲目执行旧文档的 `+Lazy! restore` 并允许插件首启下载。优先适配锁定源码恢复，离线验证显式带 release 标志。
- 若锁定版本缺少可用 Mac 资产或不支持目标系统，记录官方来源和错误，再提出最小版本调整；不要静默更换所有依赖或重写锁文件。

## 4. 已在源码确认的 macOS 缺口

下表是优先修改地图，不代表每个模块都必须重写。

| 位置 | 当前事实 | Mac 处理要求 |
|---|---|---|
| `scripts/install-nvim.ps1` | 只下载 `nvim-win64.zip` | 增加按平台/架构下载、锁版本、校验 SHA-256 的入口；从官方 release 核对真实 Mac 资产名，不编造 URL/哈希 |
| `scripts/install-tools.ps1` | Windows ZIP/GZ 与 `.exe` | 恢复对应架构工具，带许可证、来源和校验；明确哪些操作依赖宿主 Git，不把 GUI 能启动说成所有开发工具已内置 |
| `src/backend-launch.cjs` | 非 Windows 候选已有 `vendor/nvim/bin/nvim` | 对齐新目录约定，保留完整 Neovim runtime，不只复制 `bin/nvim`；缺失时明确报错，不偷偷使用系统配置 |
| `scripts/bootstrap-pinned-plugins.cjs` | 写死 `vendor/lazyvim/data/nvim-data/lazy` | 对齐 macOS Neovim `stdpath('data')`；通常应在隔离 `data/nvim/lazy`，以真实后端探针确认 |
| `scripts/stage-runtime.cjs` | 显式拒绝非 `win32/x64`；写死 Windows 二进制和插件路径 | 参数化平台/目标架构和目录；逐个检查插件 commit、脏修改、许可证与运行时内容 |
| `scripts/build-release.cjs` | 固定 `Platform.WINDOWS` / `Arch.x64` | 新增明确 Mac 入口，保留 Windows 入口；不可把现有 `package:win` 偷换成当前平台 |
| `electron-builder.yml` | 只有 NSIS/ZIP Windows 目标 | 增加 Mac `.app`/DMG/ZIP 配置、最低系统版本、图标与架构策略；保持 app ID |
| `scripts/after-pack.cjs` | 复制到 `appOutDir/resources/runtime` | Mac 应用资源须进入 `VimCanvas.app/Contents/Resources`，对应运行时 `process.resourcesPath`；声明和指南也须实际随包可读 |
| `src/packaged-runtime.cjs` | 版本化播种数据、保留配置；仅校验清单 schema/id 格式 | 核对平台/架构、权限和完整性处理；不能声称现有函数每次启动都会验所有文件哈希（逐文件哈希目前在发布测试中） |
| `scripts/run-electron.cjs` | 非 Windows 直接候选为 `dist/electron`，找不到时回退 Electron CLI | 核对 Mac 的 `.app/Contents/MacOS/Electron` 入口；CLI 回退未必失败，不能仅凭路径分支判定已坏；统一开发/测试启动解析 |
| `scripts/check-demo.cjs` | 非 Windows Electron 存在检查直接视为真 | 补真实可执行文件、版本、架构和后端启动诊断 |
| `main.cjs` | 菜单写死 `Ctrl`；已有 `activate`/`window-all-closed` 分支；未监听原生 `app.on('open-file')` | 补 Mac 菜单与快捷键、早期文件打开事件排队、关闭/重开/退出状态测试，不能仅复用 `second-instance` |
| `src/ui-zoom.cjs` | 已有 Darwin Command 缩放逻辑 | 是已有实现，不是 Mac 实测；复核 `Cmd +/-/0`、输入框焦点和 Retina 点击坐标 |
| `scripts/release-smoke.cjs` | 固定 `win-unpacked`、`.exe`、Windows 最小 PATH、ZIP 内路径 | 增加 Mac 真正的发布包验证，不把断言删除或全部 skip 来获得通过 |
| `scripts/release-checksums.cjs` | 只收 `.exe`/`.zip` | 纳入 DMG，并区分平台/架构/批次，避免同版本历史文件混入当前校验和 |
| `scripts/license-inventory.cjs`、`scripts/third-party-notices.cjs` | 插件路径、工具后缀、许可证位置/说明是 Windows 布局 | 按实际 Mac 随包内容生成，不能沿用 Windows 文件哈希和不存在的许可路径 |
| `scripts/startup-smoke.cjs`、`scripts/runtime-lifecycle-smoke.cjs` 等 | 有 Windows `nvim-data` fixture 和路径假设 | 区分必须参数化的共享逻辑、仅 Windows 的测试，以及新的 Mac 专项；继续保留 Windows 覆盖 |

建议建立一个小的共享平台/运行时路径模块，供下载、启动、插件恢复、stage、许可清单、发布验证使用，避免每个文件各自猜路径。先做本机架构，再按需要加另一架构；Universal 不只是把 Electron 目标改成 universal，内置 Neovim/工具也必须处理两种架构。

### 4.1 隔离配置与离线首启

- `backend-profile.cjs` 已通过 XDG 变量、`NVIM_APPNAME`、显式 `-u` 和清理注入变量实施隔离，保留其语义。
- Mac 打包用户数据目标为 Electron `appData` 下的 `VimCanvas`，通常是 `~/Library/Application Support/VimCanvas`；使用 API 获取，不能硬编码用户名。源码开发模式与打包模式的数据位置可能不同，要在报告中写实际路径。
- `.app` 内为只读资源种子；配置、恢复、可写插件数据放用户目录。不在 `/Applications/VimCanvas.app` 或挂载 DMG 内写设置。
- `config/lazyvim/lua/config/lazy.lua` 在 `lazy.nvim` 缺失时仍存在 bootstrap clone 分支；Mac 插件目录放错会误触发它。验证真正离线首启；发行路径缺失资源时应给明确诊断，不能依赖临时联网“修复”。
- 不复制开发机 Mason、Treesitter `site` 缓存或绝对符号链接；保持锁定内置解析器和插件源码策略。额外 LSP/解析器/插件须用户批准。
- 保留宿主已有配置的内容和时间戳，验证隔离进程的 `stdpath('config'/'data'/'state'/'cache')`；不要把输出宿主私人配置全文当作诊断。

### 4.2 可执行文件、权限、签名与清单

- 检查 `file` / `otool -L`，避免携带 Windows 二进制，或依赖仅开发机存在的 Homebrew 绝对路径。完整保留 Neovim 的运行时文件与必要库。
- 在下载、stage、`.app`、ZIP 解压后的每个环节检查可执行位；涉及符号链接时验证目标仍在允许的包内范围，不做宽泛 `chmod -R 777`。
- 不要把宿主 CPU 架构误写成与其不同的构建目标；运行时清单应反映实际随包架构，并在启动/验证时检查匹配。
- 签名会修改原生二进制字节。设计清单生成与签名顺序，确保验证的是最终分发内容；不要先记录哈希、后改二进制却仍使用旧清单。
- 首轮不要求购买 Developer ID。选择合适的本地/ad-hoc 测试签名策略，并如实标注未公证、可能被 Gatekeeper 拦截；本机能运行不等于另一台 Mac 能运行。
- 要实现面向更多用户的顺畅发行，再单独接入 Developer ID、公证和 stapling。证书/密码仅通过批准的钥匙串或 secrets 管理，不进 Git、不在聊天中粘贴。
- 不全局关闭 Gatekeeper/SIP，不对整个用户目录移除隔离标记，不为打包把应用的安全边界一并关闭。

### 4.3 输入、窗口与原位渲染

- 区分 Mac GUI 的 `Cmd` 操作和 Neovim 的 `Ctrl` 映射；不能把所有 Ctrl 输入机械替换成 Cmd。
- 菜单快捷键和 Renderer 输入桥应避免同一次复制/粘贴触发两次。图形设置输入框仍须可正常选中/编辑文字。
- `src/renderer.js` 已有 composition 事件处理和 `metaKey → D` 映射，需要实测中文 IME/Option 输入，而不是推断支持。
- Finder/Dock 打开文件的 `open-file` 事件可能早于 ready，应早注册并在后端就绪后消费队列；文件类型关联需明确声明，不擅自改系统默认编辑器。[Electron 事件文档](https://www.electronjs.org/docs/latest/api/app#event-open-file-macos)
- 覆盖红色关闭按钮、Dock 重开、`Cmd+Q`、取消退出、多未保存 buffer、无窗口时再次打开文件。重点检查 `closeApproved`、`shuttingDown`、RPC/定时器是否正确重置，不能复用一次退出后的陈旧状态。
- 图片路径测试包含空格、中文、Unicode、符号链接越界和大小写边界；不得为 Mac 路径“兼容”放宽本地图片读取安全策略。

## 5. 实施顺序与阶段验收

### A. 先让源码在本机原生运行

完成平台路径、锁定 Neovim/工具下载、插件恢复、诊断和启动入口。让 `npm start`、`npm start -- examples/welcome.md`、`npm start -- examples/welcome.tex` 和带空格的项目目录可以运行。

验收：真实 LazyVim 已加载；插件位于隔离数据目录；未触碰宿主配置；首启不隐式下载；源码与预览、模式、光标可用。

### B. 补桌面行为与自动化

完成 Mac 菜单、快捷键、Finder 打开和生命周期；修正跨平台测试假设，新增针对平台差异的断言。不要只为使测试变绿而降低内容、输入、恢复或像素一致性断言。

### C. 先 `.app`，再 DMG / ZIP

新增清晰的 package/test 入口，例如 `package:mac`、`package:mac:dir`、`test:release:mac`。**这些命令当前不存在，是待实现接口，不要直接让用户执行。**

验证应用实际资源布局、用户目录播种、离线首启、升级/修复、许可与校验和，然后在目标架构 Mac 生成候选包。版本命名和最低 macOS 版本需明确；不要无验证声称所有 Intel/M 系列和旧系统均兼容。

### D. 回归 Windows，再接 CI

共享模块变更后运行 Windows CI；新增独立 Mac workflow，保存报告、截图和产物，明确原生架构与 runner。保留现有 Windows workflow，不自动发公开 Release。启用远端工作流/推送以及可能消耗账户额度的运行，按当时用户授权处理。

## 6. 测试入口、已知证据与验收表

### 6.1 可以复用的入口

依赖和运行时适配完成后再执行完整 `npm test`。当前共 20 组，混合纯逻辑、真实 Neovim 和 Windows fixture；它不是“在任意平台无需准备即可运行”的纯 JS 单测。

纯逻辑可先选择已检查不依赖后端的项，例如 `npm run test:zoom`、`npm run test:settings`、`npm run test:inline`、`npm run test:cache`、`npm run test:renderer-state`，但仍应核对脚本本身与本机结果。

核心 GUI 的现有聚合入口（完成运行时适配后）：

```bash
npm run build
node scripts/test-gui-all.cjs performance-gui gui-smoke image-gui-smoke latex-gui-smoke ui-zoom-gui-smoke settings-gui-smoke desktop-gui-smoke
```

`npm run test:gui-all` 还会包含 `lazyvim-gui-smoke`，该完整场景含 LuaLS/补全等额外前提。核心产品无需这些附加下载；先报告所需资产，让用户决定，不偷偷安装额外插件。

自动测试用新临时 profile 和测试文件，不操作用户打开的文档，不要求用户不停关闭自动弹出的窗口。`scripts/gui-test-result.cjs` 会将意外弹窗视为失败；聚合器要求测试入口回执、完成状态和成功退出码同时成立。

报告路径（都是生成文件，普通 clone 中可能没有）：

- `work/test-report.json`：后台测试。
- `work/gui-suite-report.json`：GUI 汇总与 run ID。
- `work/gui-suite-runs/<runId>/`：每项 receipt、日志、截图。
- `work/release-report.json`：现有 Windows 发布验证；Mac 应增加清晰平台标识或独立报告，避免互相冒充。

Windows 曾在本地代理环境中发生 Electron 在测试入口前退出，而普通桌面及 Windows CI 能运行。这是历史环境边界，不是 Mac 必然失败的证据。先自行尝试批准范围内的本机测试；受权限阻挡时保留错误、说明所需权限或最小人工步骤，不反复要求用户重跑同一个无诊断脚本。

### 6.2 Windows 基线：只对对应代码有效

- 应用代码的最近一次变更：`2cc3a39d6add73912952cb0e765a546a7515bca9`，非整数缩放重绘修复。
- 测试/打包提交：`83d769d6475f940c2b1bb37d9177b073b04d7d0f`。
- Windows CI：<https://github.com/Y-Deng/VimCanvas/actions/runs/38498853869>；已存记录为后台 20/20、核心 GUI 7/7、NSIS/ZIP 和发布包验证通过。
- 本次编写时读取的本地云端回执：GUI run ID `c986cb3f-e54f-45d5-b973-df345ffc5629`，`2026-10-14T02:03:45.856Z`，expected 7 / passed true。
- 用户 Windows 桌面基线曾为 8/8，但早于上述重绘修复，不能代替新代码回归。
- 云端 7 项不包含完整 LazyVim/LuaLS GUI、原生 IME、多屏物理 DPI 或实际安装/卸载验收。
- DOM/解码断言和截图是不同证据。新 Mac 截图应等待字体加载、图片 decode 和必要合成帧，再检查完整内容，不能把过早截图或进程成功退出当作像素验收。
- `RELEASE_RC4.txt` 保存历史 Windows 哈希、备份位置与风险；这些生成产物不会随 clone 出现，Windows 哈希也不可用于 Mac 包。

### 6.3 Mac 首个候选包的完成标准

所有项目以实际结果填 PASS / FAIL / 未测 / 不适用，记录提交、架构、macOS/Node/Electron/Neovim 版本；不适用须说明理由。

- [ ] 原生架构启动，`.app` 内 Neovim 与工具架构/版本/权限正确，无开发机专属动态库依赖。
- [ ] 干净用户环境、无宿主 Node/Neovim/LazyVim、离线首启通过；不能用已安装完整开发依赖的用户账户代替这项验收。
- [ ] 宿主 nvim 配置不变；应用配置/缓存/恢复都在隔离目录；无首次隐式网络下载。
- [ ] Markdown 和 LaTeX 示例、新建 `.md`/`.tex`、标题、行内/块公式、Mermaid、本地图片显示正确；前句紧邻 `$$` 的场景不回归。
- [ ] 光标进入显示完整源码，移出恢复预览；中文不截半、光标明显、移动不闪；Normal/Insert/Visual/Select、撤销和粘贴正常。
- [ ] LazyVim Explorer、`Space u z` 禅模式正常；弹窗/分屏的预览回退不遮挡源码。
- [ ] `Cmd` 菜单/保存/复制粘贴/缩放无重复输入，不破坏 Neovim Ctrl 键；字体设置、Retina、非整数缩放和鼠标命中一致。
- [ ] 真实中文 IME 候选、提交/取消、标点与模式切换；物理外接屏项目单独记录，未测不能宣称通过。
- [ ] Finder 冷/热打开文件、Dock 拖入、命令行打开文件夹、带空格/中文路径、窗口关闭/重开、`Cmd+Q` 正常。
- [ ] 多 buffer 未保存退出可取消；测试后端崩溃可恢复；无 EPIPE、陈旧 RPC 或后台残留进程。
- [ ] 同一 app ID 的覆盖升级、运行时修复保留键位/设置/恢复；移除应用不主动删除用户资料。
- [ ] DMG 实际挂载后拖入 Applications（或明确的用户可写应用目录）可启动；ZIP 解压后仍可执行；不同 Mac 的分发安全提示有真实记录。
- [ ] 包内源码/运行时与当前提交一致、最终校验和正确、第三方许可齐全；签名/公证状态如实报告。
- [ ] 受影响 Windows 后台/GUI/打包回归有对应结果；Mac 通过不自动算 Windows 通过。

## 7. 交付与范围控制

目标交付物：

- 当前架构的 `.app`、DMG、ZIP 与同批次 SHA-256 校验和。
- 可重复恢复依赖和构建的脚本；记录平台、架构、固定版本及下载校验，不依赖开发者 `vendor` 快照。
- Mac 用户安装/首次打开/打开文件与目录/配置位置/备份和卸载说明。
- Mac 验收报告：自动与人工分开，未测项目明确，列出已知限制。
- 保留 Windows 工作流，并更新 `README.md`、相关打包说明和本交接文档中的实施进度。

候选包可能尚未公证；不要叫它“已完成跨平台正式版”。现有 Windows 版本也仍是 RC5。历史依赖审计记录有 2 个 low（Mermaid 间接 KaTeX），不是本轮新扫描，更不是安全/法律审计结论；升级依赖应另做验证。原创代码 `UNLICENSED` 不替代第三方许可证，Mac 分发也要保留相应许可和源码材料。

本机可先完成适配，不要求另建仓库或复制一份分叉工程。修改不要触及物理机器的私人文档、系统 nvim、全局安全开关。Git 提交/推送/创建 PR/远端 CI 按当前授权执行；本交接文件不是远端发布授权。

每次结束向用户说明：修改内容、实际测试、产物路径/哈希、仍未完成的事项。如果缺少权限/另一架构机器/证书，说明具体影响，不用“全部支持”替代验证。

## 8. 给 Mac 上 Codex 的启动消息

用户可以直接粘贴：

> 请先完整阅读项目根目录的 MACOS_HANDOFF.md，并核对当前 Git 状态、本机 macOS 版本和 CPU/Node 架构。以仓库现有实现为基础，为 VimCanvas 完成当前 Mac 原生架构的小范围测试版适配与打包。先修复运行时/插件恢复和路径问题，再验证真实 Neovim + LazyVim、原位预览、输入/窗口行为，最后生成 .app、DMG、ZIP 和测试报告。保留 Windows 功能、默认隔离与离线首启策略，不覆盖我的系统 Neovim/LazyVim 配置。不要安装未经我审核的额外插件，不公开仓库、不发布稳定版本。请自行执行权限允许范围内的构建与测试，确有权限或人工验收需要时再明确告诉我；未运行的测试不得标为通过。先给出当前状态与简短实施顺序，然后开始工作。

## 9. 官方核对入口

这些资料用于核对平台行为，不代表本项目已经完成相应实现。实施时检查文档是否与锁定版本相符，尤其不要把 electron-builder 新主版本配置直接套到 `26.15.3`。

- [electron-builder v26 macOS：架构、应用包与签名配置](https://www.electron.build/v26/docs/mac/)
- [Electron app：Mac 文件打开事件、生命周期和应用数据路径](https://www.electronjs.org/docs/latest/api/app)
- [Neovim standard-path：隔离目录的实际展开](https://neovim.io/doc/user/starting/#standard-path)
- [Apple Developer ID：对外分发签名和公证](https://developer.apple.com/developer-id/)
- [Apple：安全打开 Mac 应用与单个应用的允许入口](https://support.apple.com/en-gb/102445)
