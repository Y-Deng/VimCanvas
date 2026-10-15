# macOS arm64 RC6 论文预览修复验收

日期：2026-10-14。版本 `1.0.0-rc.6`，独立分支 `codex/latex-preview-rc6`，
基于 RC5 `0b71af2`。本机仍为 macOS 27.0.1 / arm64。最终 DMG/ZIP、
DMG 复制应用和 `/Applications` 安装后 GUI 均通过，现只保留一个已安装 RC6。

## 最终包与安装

- 构建源码提交 `68f82ef4d7a0e8dac43433c5679e0f5fb0474566`，工作区干净；
  构建完成 `2026-10-14T12:45:19.362Z`。后续提交只补充 Markdown 验收记录。
- 最终包验证 PASS：8,347 个运行时文件哈希/权限、37 个当前应用源文件
  （包含 PDF worker）、13 个 arm64 Mach-O、深度签名、ZIP/DMG 一致性、
  最小 PATH/系统禁网首启、运行时修复和用户键位保留。
  回执 `work/release-report-mac.json`，完成 `2026-10-14T12:46:03.832Z`。
- DMG 实际复制应用 GUI PASS：冷/热打开中文及空格路径、Markdown/LaTeX、
  20px 长段落、离线 PDF worker/字体/图形解码、不执行 PDF 脚本、系统退出。
  回执 `work/packaged-gui-dmg-report-rc6.json`，截图 `work/packaged-gui-1SfbSS/`。
- 更新 `/Applications/VimCanvas.app` 于 `2026-10-14T12:47:48Z`，用户确认
  保存退出后执行；31 个 config/recovery/desktop/welcome/Local Storage/
  Preferences 文件的内容及 mtime 保持不变，包含真实字体/预览设置。
  回执 `work/installed-rc6-mac.json`。安装后再次核验全部 8,347 个运行时文件。
- 已安装路径 GUI 复验 PASS：上述长段落/PDF/冷热打开/退出场景再次通过，
  使用临时 user-data-dir，不修改日常用户配置；回执
  `work/packaged-gui-report-mac.json`，截图 `work/packaged-gui-XasomN/`。
- 旧 RC5 以及 `work/release-test-sqeeIB/` 的 DMG/ZIP 两份测试 `.app` 已
  注销并移入废纸篓，可恢复；staging `.app` 已移入 Applications，不留重复。
  系统 LaunchServices 查询只有 `/Applications/VimCanvas.app`。隔离沙箱内
  查询曾返回空列表，系统上下文复核返回唯一正确路径，不将空列表当作通过。
- 许可证清单含 PDF.js、Adobe CMap、Foxit/Liberation 字体；检查 ASAR 确认
  没有 pdfjs-dist 的可选 Node/native Canvas 模块。

产物（ad-hoc 签名，未公证，Apple Silicon）：

```text
e789f4a0d546e63a6a45a919e4fa584a3d55b4defe6dbff59062cd729795b8f5  VimCanvas-1.0.0-rc.6-mac-arm64.dmg
44abce4ec963b2202a3dc713393fcd2effb246dfbfd864e89edf65395235576c  VimCanvas-1.0.0-rc.6-mac-arm64.zip
```

DMG 235,645,478 bytes；ZIP 239,022,615 bytes，均在 `dist/`；当前校验和文件
`dist/SHA256SUMS-mac-arm64.txt`。应用 ASAR SHA-256：
`4a3eae4522acd37b3e92a33af944bfbea7420a3be6b747350b2ff1f02a37f17f`。
运行时 ID `bbddb496572bcf98ada6db81` 未变，manifest SHA-256：
`b035897cdcf63f11a97094f158092a15fe14ad15589cdc849c4a98f6a88a522d`。
RC5 后台/发布/安装回执及旧校验和另存 `backups/RC5-macos-validation/`，
RC5/RC4 DMG/ZIP 和原 GUI run 目录保留。包和私人论文副本不加入 Git，
不创建 Release 或覆盖 main；只推送独立修复分支。

## 修复与开发验证

- 公式片段安全处理平衡的 `label`，兼容 `mbox`；不删除或改写源文件命令。
- 普通正文和相邻物理行按完整段落预览，常用样式及引用键名可读；未知命令
  保留源码，不伪造 BibTeX/交叉引用编号。
- 实际 HTML 高度测量、字体/宽度失效和 Neovim 原生换行补偿；额外高度
  不再固定两行。超过 128 行仍保守回退，避免无限虚拟行。
- 固定 PDF.js 6.4.299 及字体/CMap 随包，独立 worker 只绘制第一页；
  保留目录、符号链接、容量和 CSP 禁网限制，无 PDF 脚本/链接/附件执行。
- RC6 后台 21/21，核心加论文及 Mac GUI 9/9；最终 GUI run ID
  `152036f5-2ded-41ce-b975-6afd8c2a7eff`，包括渲染、编辑/撤销/保存、
  补全局部遮挡、缩放/设置、应用生命周期。真实 LazyVim LaTeX/图片协议通过。
- 真实论文只在本地忽略目录内复制测试，未入 Git：33 个独立公式、19 张
  PDF 插图在 Chromium 全部通过；77 个正文块、20 个标题被解析，公式诊断
  从 18 处降为 0。20/28px、80%/100% 缩放、宽窄窗口及原生 wrap 测试通过。
  回执 run ID `0a05afcd-d601-4ab5-af0d-3e986bdadec8`（开发验证时版本号尚为 RC5，
  最终 RC6 的合成论文回归另在上述 9 项 GUI 中执行）。原论文/19 张图的
  SHA-256 与 mtime 未变；宿主 nvim 15 个配置文件内容/mtime 未变。
- 截图检查：实际 PDF 矢量图形与文字、合成图红色像素、完整正文与公式。
  没有依赖宿主 Poppler 或 TeX；PDF 检查通过实际应用渲染路径完成。

## 失败与重试

首轮 GUI 汇总 `b2808093-ed99-48c8-9684-09c9f3e7ec8e` 在保存撤销后的
测试副本时超时（此前 Markdown、补全、渲染、撤销均通过）；失败截图和状态
保留。单项复跑 `b25eb4e5-2056-48ed-97ba-985fdf1b572b` 通过。键盘测试原先
只等待固定 15ms 跨越命令模式/焦点变化，现在等待真实模式/焦点并核对
Neovim 收到 `w` 后再提交，同时增加磁盘原文断言。没有降低保存断言、
忽略失败或把旧批次当作最终 GUI 验收。

## 依赖与边界

现有锁定依赖版本未改动；仅新增 PDF.js 构建依赖及其可选开发依赖。
最终产品不需要 Node/native Canvas 模块；字体/CMap 独立许可证纳入清单。
本次 npm audit：0 high/critical，2 low（原有 Mermaid 间接 KaTeX），
8 moderate（原有 electron-builder/global-agent/roarr/sprintf-js 链）；
没有 PDF.js 条目。未执行 force 升级，这不是全面安全审计结论。
源码构建最低 Node 要求提高到 22.13，已安装应用不要求用户安装 Node。

REVTeX 作者/浮动体/图注、完整文献编号和全文排版仍不支持；未支持命令
保留源码。多页 PDF 只显示第一页并标页数。跨屏幕/折叠/部分可见多行块
仍遵循保守原生源码回退，不声称等同于编译后的论文 PDF。
未测 Windows RC6、Intel/Universal、macOS 13、其他干净 Mac 或人工 IME；
保留 ad-hoc / 未公证、小范围测试定位，不创建稳定标签或公开 Release。

# macOS arm64 RC5 本机验收报告（历史）

日期：2026-10-14（Asia/Shanghai）。版本：`1.0.0-rc.5`；本机 macOS 27.0.1
（26A434）／arm64，Node 26.7.0、npm 11.19.0。仍是 ad-hoc 签名、未公证的
Apple Silicon 小范围候选包，不是稳定版或全平台验收。

## RC5 源码与构建身份

- 在 `codex/macos-arm64-rc5` 保留 macOS RC4 提交 `2dfcf9a`，合并最新
  `main` 的 `9e95b8a3d06a49a6df282f81487596fe22535239`。
- 包含 `2c81dbd` 的补全／浮窗局部遮挡修复、`3b3ab64` 的缩放 Canvas
  分配等待，以及上游 RC5 交付文档；未重新实现或撤回这些修复。
- 新增核心真实 GUI 回归：调用 Neovim 内置补全，核对未遮挡 DOM 持续挂载、
  遮挡区域让出、关闭菜单恢复原节点、源码不变且没有额外解析／DOM 创建。
  不要求额外 LuaLS 或原生补全组件。
- 构建源码提交：`554fce26ea006fdb3856c89251f23c07655918e8`，构建时工作区干净。
  后续只补充 Markdown 验收记录，不改变已校验的应用字节。
- 构建完成于 `2026-10-14T10:32:20.035Z`，回执为
  `work/release-build-darwin-arm64.json`。依赖、32 个插件和运行时未升级；
  runtime ID 仍是 `bbddb496572bcf98ada6db81`。

## RC5 实际验证

| 项目 | 结果与证据 |
|---|---|
| 原生诊断 | PASS 11/11，真实隔离 LazyVim 首启、版本和架构 |
| 后台回归 | PASS 21/21；`work/test-report.json`，`2026-10-14T10:29:02.729Z` |
| 核心 GUI + Mac 生命周期 | PASS 8/8；run ID `7836dd88-74f7-45b8-b997-1541258db507`，逐项进入回执、完成及退出码均通过 |
| 补全修复实机 GUI | PASS；上述 GUI 的 `gui-smoke-output/02a-completion-local-occlusion.png` 已检查，补全菜单与其他公式／Mermaid 同时显示 |
| LazyVim 额外协议 | PASS；`npm run test:latex-lazyvim`、`node scripts/image-protocol-smoke.cjs --lazyvim`，验证 Zen 与浮窗局部遮挡 |
| 最终包完整性 | PASS；8,347 个运行时文件哈希／权限、35 个当前应用源文件、13 个 arm64 Mach-O、深度签名、许可证、ZIP／DMG 一致性；安装后再次核对全部 8,347 个运行时文件 |
| 禁网首启／修复 | PASS；系统 sandbox 禁网、最小 PATH、新 profile 的真实内置后端启动和保留用户键位的修复 |
| DMG 真实复制应用 GUI | PASS；`work/packaged-gui-dmg-report-rc5.json`，截图在 `work/packaged-gui-O6P61v/` |
| `/Applications` 升级后 GUI | PASS；`work/packaged-gui-report-mac.json`，`2026-10-14T10:36:34.895Z`，截图在 `work/packaged-gui-CQ5kvL/` |
| 用户资料保护 | PASS；应用退出后更新，24 个配置／设置／恢复／welcome 文件内容及修改时间保持不变；本地回执 `work/installed-rc5-mac.json` |
| 宿主 Neovim 配置 | PASS；15 个文件内容及 mtime 与原基线一致，`work/host-nvim-config.json` |
| 单一安装版本 | PASS；系统应用查询只返回 `/Applications/VimCanvas.app`，内部版本与 ASAR 哈希均为本批 RC5 |

两次真实包 GUI 均由 LaunchServices 冷／热打开中文及空格路径测试文件，检查
Markdown／LaTeX 渲染、隔离路径并正常退出。使用临时 `--user-data-dir`，
没有打开或修改真实用户文档；Command-Q 由独立 Mac GUI 套件验证。
本轮列出的测试首次执行均通过，没有将未执行项记为通过。

## RC5 产物与安装结果

- 当前应用：`/Applications/VimCanvas.app`。安装完成于 `2026-10-14T10:36:14Z`。
- DMG：`dist/VimCanvas-1.0.0-rc.5-mac-arm64.dmg`，233,410,876 bytes。
- ZIP：`dist/VimCanvas-1.0.0-rc.5-mac-arm64.zip`，236,783,678 bytes。
- 同批次校验和：`dist/SHA256SUMS-mac-arm64.txt`。

```text
adf1e3e5439025ae4281cb35c1bd34b237b6560d47ba76e0ede4f8ed9ed38c33  VimCanvas-1.0.0-rc.5-mac-arm64.dmg
95e5f22a8468e02b479a1bdf27db4a5165993522a33d60084beafec6df7be905  VimCanvas-1.0.0-rc.5-mac-arm64.zip
```

应用 ASAR SHA-256：`5e11e9a990f9e766f234e4b8940144675ea06798aad8f9a61362b2a8974f6509`。
运行时 manifest SHA-256：`b035897cdcf63f11a97094f158092a15fe14ad15589cdc849c4a98f6a88a522d`。

确认旧应用退出后，将已验包的 staging `.app` 移入 `/Applications`；旧 RC4
应用与 `work/release-test-VoYbfR/` 内的两份 RC5 测试应用已注销并移入废纸篓，
可恢复，未清空废纸篓。`dist/mac-arm64/VimCanvas.app` 因安装而不再留副本，
避免系统搜索重复图标。DMG/ZIP、测试报告及截图仍保留；正常重建会再次生成
staging 应用，后续验包应同样清理 `.app` 副本，不删除用户数据或测试证据。

RC4 原有 DMG/ZIP 未覆盖；其汇总回执和校验和另存
`backups/RC4-macos-validation/`。以下 RC4 章节是历史事实，其中旧 `.app`
测试位置已清理，不能据此宣称现在仍存在这些安装副本。

## RC5 边界与未测项目

未运行完整 LuaLS／LazyVim GUI 场景，未下载新插件、解析器或语言服务器。
未测 Intel、Rosetta、Universal、macOS 13、另一台无开发依赖的干净 Mac、
原生 IME／Option、外接屏、手工 Finder/Dock 拖放及长时间编辑。当前机器的
自动化覆盖升级不等于另一台机器的 Gatekeeper、人工拖拽安装／卸载全流程验收。
没有 Developer ID／公证、全局关闭安全机制、创建稳定标签或公开 Release。
上游 Windows RC5 CI 证据保留在 `RELEASE_RC5.txt`；本次合并后代码未在
Windows 实机或远端 CI 重跑，不能用上游 CI 冒充合并后跨平台通过。

# macOS arm64 RC4 本机验收报告（历史）

日期：2026-10-14（Asia/Shanghai）。版本：`1.0.0-rc.4`，app ID：`io.vimcanvas.editor`。

本报告对应当前工作区的 macOS 小范围测试候选包，不是跨平台正式版验收。后台 21/21、核心与 Mac GUI 8/8、最终发布包及真实安装包 GUI 均通过。自动化、截图检查与待人工验收项目分开记录。

## 环境与仓库

| 项目 | 实际值 |
|---|---|
| 系统 | macOS 27.0.1，build 26A434 |
| 本机／Node／Electron／随包运行时 | arm64，未使用 Rosetta 或 Universal |
| Node／npm | 26.7.0／11.19.0 |
| Git／CLT | Apple Git 2.54.0；`/Library/Developer/CommandLineTools` |
| Electron／electron-builder／esbuild | 44.7.0／26.15.3／0.28.2 |
| Neovim／LazyVim | 0.12.6／16.0.1，32 个锁定插件源码 |
| 辅助工具 | fd 10.5.0、rg 15.2.0、fzf 0.74.5、lazygit 0.66.0、tree-sitter 0.27.1 |
| Git 基线 | `main`，`6a7f349e1c348af5ffe989739d9257e75294f0ae` |
| 工作区状态（构建时） | 在基线上增加未提交适配；接手时原有未跟踪 `MACOS_HANDOFF.md` 已保留 |
| 远端（后续提交前复核） | `https://github.com/Y-Deng/VimCanvas.git`；Private，默认分支 main，远端 main 仍为上述基线 |
| 系统范围 | 包声明最低 macOS 13.0；只有上述本机版本完成实测 |

本机构建／验收阶段未改锁文件、版本号或 Windows workflow，也未提交、推送、创建 PR、运行远端 CI、公开发布或购买证书。新增 Mac workflow 仅手动触发。Intel 的下载元数据／路径分支不代表 Intel 已验收。

后续版本管理（2026-10-14）：用户已授权提交到 GitHub。本轮源码、测试、恢复／打包脚本、许可和验收文档统一纳入 `codex/macos-arm64-rc4` 分支；不修改 main、不创建标签／Release、不主动触发 CI。具体提交以该分支 Git 记录为准。`dist/`、`work/`、`vendor/`、依赖和测试 profile 保持忽略，安装包未作为 Git 对象上传。上面的构建基线与下文哈希保持原始事实，不把构建时未提交的包改写成新提交后重建的包。

## 实施内容

- 共享平台布局用于恢复、诊断、启动、暂存、许可证及发布测试；Mac 插件实际位于隔离 `data/nvim/lazy`，不再套用 Windows 的 `nvim-data`。
- 官方固定资产及 SHA-256 写入 `config/runtime-downloads.cjs`；完整 Neovim runtime、工具来源回执和许可证随包保留。插件逐个核对 commit，脏内容／不符配置拒绝覆盖。
- 默认 GUI 与 CLI 注入 release 标志，禁止隐式 Mason、Treesitter 和 Blink 下载；缺失 lazy.nvim 时明确报错，不在线 bootstrap。没有安装 LuaLS 或额外解析器。
- Finder 早期 open-file 队列、热打开、无窗口再开、单实例文件夹转发、红色关闭／Dock 重开、退出取消、RPC／后台定时器回收均已适配。
- Command 操作与 Neovim Control 输入分流；设置输入框使用原生文字编辑；修复行选择剪贴板多一个换行的问题。Option／dead-key 按 Mac 文本输入方式处理，但真实键盘布局仍未人工验收。
- 修复交接清单要求的“前句紧邻 `$$`”解析缺口：仅补充 Marked 词法起点，不改源文档；完整／不完整公式、LF／CRLF、围栏代码与逐字符输入均有回归。
- 13 个 Mach-O 文件（Neovim、7 个内置 parser、5 个工具）先 ad-hoc 签名，再生成运行时清单。应用签名排除这些已签名字节，发布测试核对最终内容。
- 安装版数据用 Electron appData 定位；明确 `--user-data-dir=/absolute/path` 时使用临时测试目录，不迁移真实用户资料。

## 实际测试证据

| 测试 | 结果／证据 |
|---|---|
| `npm run check` | PASS，11/11：真实 Electron、Neovim、LazyVim 与四个隔离 stdpath |
| `npm test` | PASS，21/21；`work/test-report.json`，2026-10-14T05:28:43.007Z |
| 核心 GUI + Mac 桌面 | PASS，8/8；run ID `5f31c4e3-b5b4-43e8-acbe-33b515d68c79`，每项进入回执、完成状态与退出码均核对 |
| 补充真实 LazyVim 协议 | PASS，`npm run test:latex-lazyvim` 与 `node scripts/image-protocol-smoke.cjs --lazyvim`，包括 Zen 与上层弹窗遮挡／恢复 |
| 最终发布包 | PASS；`work/release-report-mac.json`，2026-10-14T05:31:51.634Z：8,347 个运行时文件、35 个当前源码文件、13 个 Mach-O、深度签名、ZIP、DMG、禁网首启及保留键位的修复 |
| 从 DMG 复制出的真实 .app GUI | PASS；`work/packaged-gui-report-mac.json`，2026-10-14T05:37:12.040Z；临时 profile、最小 PATH、LaunchServices 冷／热打开和系统退出 |
| 宿主 nvim 配置保护 | PASS，15 个文件内容哈希与 mtime 不变；`work/host-nvim-config.json` |

GUI 八组为 performance、核心编辑、图片、LaTeX、缩放、设置、桌面恢复与 Mac 专项。Mac 专项包含原生 `sendInputEvent` 的 Cmd+S/A/C/V/Q、粘贴不重复、设置焦点、多未保存 buffer 取消退出、红色关闭后后台 PID 消失、Dock 重开与关闭状态重置。Dock 生命周期事件由自动测试触发，不冒充手工拖入 Dock。

21/21 中 Windows 专属 `.cmd` 启动验证在 Mac 上明确跳过；这不是 Windows 全覆盖。完整 `lazyvim-gui-smoke` 涉及额外 LuaLS／补全资产，没有运行或偷偷补装。

截图检查：真实安装包 Markdown 的中文、公式和 Mermaid，以及 LaTeX 标题和公式均已检查；LaTeX 专项截图中的本地图片已解码。缩放测试包含 Normal／Insert 的 110% 与增量 Canvas 对全量重绘的像素比较。不将 DOM 正确等同于物理外接屏验收。

## 交接清单逐项结论

| # | 交接要求 | 状态与边界 |
|---|---|---|
| 1 | 原生运行时、权限、动态库 | PASS：arm64，13 个 Mach-O，仅系统动态库；完整包与 ZIP 解压复核 |
| 2 | 无宿主开发依赖的干净 Mac 离线首启 | 未测：已做新 profile、最小 PATH、系统 sandbox 禁网的真实后端首启，但本机仍是开发机 |
| 3 | 隔离、宿主配置与隐式下载 | PASS（限定证据）：四个 stdpath 隔离；15 文件哈希／mtime 保护；缺资源失败关闭；禁网后端首启 |
| 4 | Markdown／LaTeX／新文档／紧邻公式／图片 | PASS 自动化与样例截图：新未保存 buffer、原位预览、Mermaid、标题、公式和图片；不支持的 TeX 命令仍回退源码 |
| 5 | 源码显隐、模式、撤销／粘贴、闪烁 | PASS 自动化：Normal／Insert／Visual／Select、源码行映射、DOM 保留、增量像素一致；真实 IME 见第 8 项 |
| 6 | Explorer、Zen、分屏／弹窗 | 部分 PASS：真实 LazyVim Explorer、Snacks Zen 与遮挡逻辑通过；完整 GUI LuaLS 场景未运行 |
| 7 | Command、Control、设置、缩放和命中 | PASS 本机自动化：原生 Command 事件、剪贴板、设置文字焦点、Retina／110% 像素和坐标；多显示器另测 |
| 8 | 原生中文 IME、Option、外接屏 | 未测：候选窗、提交／取消、标点、物理 Option/dead-key 与混合 DPI 必须人工操作 |
| 9 | 文件打开、Dock、文件夹、关闭重开 | 部分 PASS：真实 LaunchServices 冷／热文件打开，中文／空格路径；Dock 重开、无窗口 open-file、文件夹转发由自动化事件覆盖；手工 Finder/Dock 拖放未测 |
| 10 | 多 buffer 退出取消、崩溃恢复、RPC 清理 | PASS：保存／取消、恢复到新 buffer、不覆盖原文档、12 次真实崩溃周期、旧 RPC 失效与正常窗口关闭 PID 退出 |
| 11 | 覆盖升级／修复／卸载保留数据 | 部分 PASS：真实 runtime 修复与版本化升级 fixture 保留键位／设置／恢复；真实旧版到新版覆盖安装及卸载未做 |
| 12 | DMG 安装、ZIP、跨 Mac 安全提示 | 部分 PASS：只读挂载 DMG、ditto 复制到仓库内明确可写 Applications 测试目录并启动；ZIP 解压签名／权限正确；另一台 Mac 的 Gatekeeper 提示未测 |
| 13 | 当前源码、运行时、校验和、许可 | PASS：当前工作区而非纯 Git HEAD 构建；最终发布测试对 ASAR 源码和清单逐项比对；无缺失许可记录；ad-hoc、未公证 |
| 14 | 受影响 Windows 后台／GUI／打包回归 | 未测：保留原 workflow，未获本轮 Windows 实机或远端 CI 结果；历史 RC4 结果不计入本轮 |

## 产物与同批次哈希

构建完成：2026-10-14T05:29:38.940Z。构建回执：`work/release-build-darwin-arm64.json`。运行时 ID：`bbddb496572bcf98ada6db81`。

仓库绝对路径：`/Users/dengyongjie/Desktop/VimCanvas`。产物：

- 应用：`dist/mac-arm64/VimCanvas.app`，约 664 MiB 磁盘占用。
- DMG：`dist/VimCanvas-1.0.0-rc.4-mac-arm64.dmg`，233,404,128 bytes。
- ZIP：`dist/VimCanvas-1.0.0-rc.4-mac-arm64.zip`，236,781,886 bytes。
- 同批次校验和：`dist/SHA256SUMS-mac-arm64.txt`，仅含当前构建回执中的两个交付归档。

```text
d75d31362354c9115820e2acd06859d06762b2e80782f3fcd143b56693977dc8  VimCanvas-1.0.0-rc.4-mac-arm64.dmg
456d5693144431d56a3a9d37444d8937cde702c5890122b829c3ceb58904ea41  VimCanvas-1.0.0-rc.4-mac-arm64.zip
```

`.app` 是目录，不冒充单文件哈希；其 `Contents/Resources/app.asar` SHA-256 为 `41bf95f024765c79657c52e9a692a896a54b3c495bd570e878d3947ad7bc2e95`，`runtime/manifest.json` SHA-256 为 `b035897cdcf63f11a97094f158092a15fe14ad15589cdc849c4a98f6a88a522d`。发布验证已逐个核对清单文件与可执行权限，并验证整个包的签名。

真实安装测试位置：`work/release-test-arRFE9/Applications/VimCanvas.app`，来自最终 DMG 的只读挂载复制，不是直接启动源码 Electron。截图：`work/packaged-gui-Yxhxpy/markdown.png`、`latex.png`；源代码 GUI 截图和回执在 `work/gui-suite-runs/5f31c4e3-b5b4-43e8-acbe-33b515d68c79/`。最终检查没有这些测试应用或脚本的残留进程。

安装操作见 [MACOS_GUIDE.txt](MACOS_GUIDE.txt)。未将测试包放入系统 `/Applications`，也没有改变系统默认文件关联。

## 隔离和分发说明

源码模式：`vendor/lazyvim/config/nvim`、`vendor/lazyvim/data/nvim`、`vendor/lazyvim/state/nvim`、`vendor/lazyvim/cache/nvim`。安装默认：Electron appData 下 `VimCanvas`，通常为 `~/Library/Application Support/VimCanvas`；配置／设置／恢复与版本化插件数据均在其中，`.app` 内只作资源种子。

宿主配置哈希基线记录于 2026-10-14T04:45:21.073Z，只证明从这个记录时点至最终复验区间的 15 个文件不变，不伪称对任务开始之前所有宿主插件／缓存都做过快照。

开发配置 `vendor/lazyvim/config/nvim/lazyvim.json` 在启动后产生了 LazyVim `news` 元数据差异。已比较并保留；恢复脚本会拒绝覆盖不同配置，这是保护机制。发布配置来自仓库快照，关闭首次 news 提示，避免首个按键被弹窗截获。

许可证清单覆盖 152 个生产 npm 包、32 个插件、5 个工具和字体，缺失 notice 为 0；另有 Electron／Chromium、Neovim 许可证与插件完整源码。清单不是法律或安全审计。`npm ci` 当时返回 10 个漏洞（2 low、8 moderate，包含开发依赖）；没有使用 `audit fix` 静默升级锁定版本。

首次分发安全性：ad-hoc 本地签名不是 Developer ID，未公证、未 stapling；没有关闭 Gatekeeper／SIP 或批量删除隔离属性。其他 Mac 可能阻止运行，按 [Apple 单应用放行说明](https://support.apple.com/en-gb/102445)处理，并记录真实提示。最低系统声明不代表 macOS 13 已实测。

失败过程证据保留在 `work/`：故意缺图的测试曾被截图辅助函数错误要求解码，已改为只解码实际 src；首轮包 GUI 用 CDP 模拟 Cmd+Q 未经过原生快捷键路径，退出断言失败，已改为原生 GUI 事件测 Command-Q、实际安装包测系统 quit AppleEvent。前述失败没有记作通过。紧邻公式修复也经过逐字符未完成公式测试后才进入最终包。

最终包首轮 GUI 复验曾在 `Runtime.evaluate` 等待超时（`work/packaged-gui-LoM7qT/report.json`）。测试原先可能在页面导航完成前连接，也没有强制确认清理用 PID；超时的完整根因未被证明。已改为等待真实页面 URL、兼容进程类型大小写并显式核对 PID、增加有界超时与失败退出；终止确认属于本次测试的卡住进程后，用新 profile 完整复验通过。这个失败与最终通过回执均保留，首次启动稳定性仍应在独立机器验收，不能保证其他机器首次启动耗时。

排查时 UI 工具按应用名称解析到上一批测试包并短暂打开其默认应用 profile，随后用原生 Command-Q 关闭；不计作最终包验收。可能生成的 `VimCanvas` 应用数据保留，没有为清理测试而删除用户数据目录，宿主 Neovim 的 15 文件保护检查仍通过。

## 重现入口与剩余验收

从干净 clone 按 README 执行依赖／运行时恢复，再运行后台、核心 GUI、`package:mac`、`test:release:mac` 和 `test:packaged-gui:mac`。测试目录和旧回执保留，便于复核；没有覆盖用户文档。

剩余工作需对应环境或授权：Windows 回归、另一台无开发依赖的干净 Apple Silicon Mac、macOS 13、真实 IME／Option／多屏、人工 Finder/Dock 拖放、真实覆盖升级／卸载。更广范围分发另需 Developer ID／公证。没有将这些项目标为已完成。
