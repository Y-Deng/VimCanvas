# VimCanvas 1.0.0-rc.7

当前为 RC7 私密小范围测试候选版，不是稳定 `v1.0.0`。RC7 修复 Windows NSIS 安装器遗漏超长插件测试快照、导致首次启动完整性校验失败的问题；发布流水线现在会真正静默安装 EXE，并逐个复核已安装运行时文件和哈希。RC6 的 LaTeX 论文命令兼容、段落合并、动态高度及离线 PDF 插图第一页预览均保留。Windows x64 交付说明见 [RELEASE_RC7.txt](RELEASE_RC7.txt)。macOS 安装说明见 [MACOS_GUIDE.txt](MACOS_GUIDE.txt)，各批次实际验收及限制见 [MACOS_VALIDATION.md](MACOS_VALIDATION.md)；Mac 包仍为 ad-hoc 签名且未公证。

macOS 源码恢复、测试与打包（Node.js >=22.13，Git、Command Line Tools）：

```sh
npm ci
node node_modules/electron/install.js
npm run setup:runtime
npm run build
npm run check
npm start -- examples/welcome.md
# 或 npm start -- examples/welcome.tex
npm test
node scripts/test-gui-all.cjs performance-gui gui-smoke image-gui-smoke latex-gui-smoke ui-zoom-gui-smoke settings-gui-smoke desktop-gui-smoke macos-gui-smoke
npm run package:mac
npm run test:release:mac
npm run test:packaged-gui:mac
```

`setup:runtime` 按官方资产 SHA-256 恢复固定 Neovim/工具，并检出 32 个锁定插件；已有不同配置或修改的下载内容会保留并报错。`.app`、DMG、ZIP 和 `SHA256SUMS-mac-arm64.txt` 写入 `dist/`；只构建目录可用 `npm run package:mac:dir`。macOS 安装版无需宿主 Node/Neovim/LazyVim，Git 操作仍需要宿主 Git。默认无隐式插件、解析器或 LSP 下载；`Cmd` 操作不会替换 Neovim `Ctrl` 映射。

Mac 数据默认在 Electron appData 下的 `VimCanvas`；可显式使用 `--user-data-dir=/absolute/path` 创建独立试用 profile，该入口不迁移真实用户数据。运行时资源只读，可写插件、配置、设置与恢复副本在用户目录。构建仅使用本机原生架构，不把 Electron 改为 Universal 来混装不同架构运行时。

独立 macOS workflow 使用 `macos-15` arm64 并在运行时检查架构，仅提供手动 dispatch，不自动发布。Windows workflow 保留。本地 Mac 结果不代替 Windows CI、真实中文 IME、混合 DPI 或另一台干净机器验收。

以下 Windows 记录及后续原型说明不能替代本次 Mac 报告。核心 Electron 回归已接入 GitHub Windows CI；原生输入法、多屏 DPI 和真实安装体验仍需实机确认。

本轮面向 Windows 11 x64 小范围测试，分发说明见 `TESTING_GUIDE.txt`。无需购买签名证书或配置自动更新，暂保留 RC 标签。默认内置环境（包括开发启动和系统模式失败后的显式回退）统一禁止首次启动时自动下载解析器/工具，修复干净机器启动卡在“按 Enter 继续”的问题。

新增无缓存首次启动、升级/修复数据保留回归；便携包使用 `npm run package:zip` 构建并验证。第三方组件证据清单由 `npm run audit:distribution` 生成，随包保留。

当前为 Windows x64 发布候选版。正式 v1.0 标签须等待桌面 GUI、真实中文输入法、多 DPI 和干净机器验收，不能将后台测试视为已完成这些检查。

RC5 修复补全菜单与插件浮窗出现时整篇文档退回源码的问题。渲染开启后，光标所在块继续显示源码；下拉菜单只局部让出实际重叠的原生网格区域，其他 Markdown、公式、图片和 Mermaid 块保持渲染。

本次完成工程级重命名：npm 包、应用 ID、IPC/RPC 命名空间、浏览器 API、Neovim Lua 标识、环境变量、字体和测试产物都使用 VimCanvas。首次启动安装包会从旧数据目录复制用户配置、显示设置和恢复副本，新数据优先且旧目录保留；详见 `MIGRATION_VIMCANVAS.txt`。

- 文件菜单和“文件与项目”入口支持新建、打开文件/文件夹、最近记录、保存/另存为、重命名与回收站；再次启动传入的文件会交给当前窗口。
- 剪贴板通过 Neovim `+` / `*` 寄存器与系统连接；支持鼠标拖选。GUI 保留的快捷键见 `USER_GUIDE.txt`。
- 未保存的普通文件缓冲区以 500 ms 为目标间隔写入本机恢复副本（系统繁忙或磁盘慢时可能延迟）；后端意外退出可重新连接并恢复为新的未保存缓冲区。突然断电/强制结束仍可能丢失近期输入。
- 编辑通过行变化增量传输，普通单行段落可局部解析；结构性 Markdown 修改仍使用完整解析器保证正确性。图片文件变化会刷新；缩放与格式开关跨启动保留。
- 安装包使用随包 Neovim 和锁定的 LazyVim 插件，配置、缓存和恢复文件放在用户数据目录。更新保留已有配置；内置运行时可修复，修复前保留旧数据。
- Windows 安装包和 ZIP 构建：`npm run package:win`。普通用户运行包内 `VimCanvas.exe`，无需 Node.js 或系统 Neovim。安装包目前未签名。
- `npm test` 执行后台回归；`npm run test:release` 校验打包运行时；双击 `RUN_DESKTOP_TESTS.cmd` 执行桌面测试。
- `USER_GUIDE.txt` 为操作说明，`RELEASE_PLAN.txt` 与 `RELEASE_VALIDATION.txt` 记录完成范围和验收状态。

以下保留原型架构说明和历史版本记录。带有 0.x 版本号的验证结论仅适用于对应历史版本。

这是一个可运行的垂直切片：**真实 Neovim/LazyVim 负责编辑语义，Electron + Canvas 负责字符网格，浏览器 DOM 把 Markdown 或 LaTeX 公式/图片直接渲染到对应源码行上**。

它不是 Monaco/CodeMirror 加 Vim 键位模拟。画面来自 Neovim UI protocol 的 `ext_linegrid`，键盘和鼠标事件会回送给同一个 `nvim --embed` 进程。光标在 Normal、Insert 或 Replace 模式进入富内容块时，该块会隐藏 Web 覆盖层并显示未 conceal 的原始源码；光标移出后恢复行内渲染。

## 0.3.2 界面缩放

- `Ctrl + +` 或 `Ctrl + =` 放大，`Ctrl + -` 缩小，`Ctrl + 0` 恢复 100%；支持数字小键盘的加/减。macOS 同时支持 `Command` 组合键。
- 每次调整 10 个百分点，范围 50%–200%，底栏显示当前比例。缩放整个应用内容（工具栏、编辑网格、光标、公式及图片），不改变文档内容或宿主 Neovim 配置，也不缩放系统标题栏。
- Normal/Insert 模式均可用；这些组合键保留给 GUI，不发送给 Neovim。普通 `+`、`-` 输入不受影响，其他 Neovim `Ctrl` 键位保持原样。
- 当前仅在本窗口会话内保留比例；重新启动默认 100%。缩放后会按浏览器像素密度重绘 Canvas 并重新计算网格，不是拉伸旧截图。

验证命令：`npm run test:zoom`、`npm run test:renderer-state`、`npm run test:startup`。实机 GUI 验证入口：`npm run test:zoom-gui`。本环境 Electron 在加载测试程序前退出，桌面画面仍须实机验证，详见 [UI_ZOOM.txt](UI_ZOOM.txt)。

## 图形化显示设置

顶栏右侧“显示设置”可修改源码等宽字体、源码字号/行高，以及 Markdown/LaTeX 预览字体和字号。输入或拖动时实时预览；取消会恢复打开面板前的值，保存后下次启动继续使用，也可一键恢复默认值。字体设置会重算 Canvas 网格、光标和鼠标坐标，不修改文档、系统字体或 Neovim 配置；源码字体会同时影响 Explorer 和插件窗口。详细边界与测试见 [DISPLAY_SETTINGS.txt](DISPLAY_SETTINGS.txt)。

## 0.3.1 隔离启动与启动恢复

默认仅使用项目内 Neovim 与隔离的 LazyVim 配置，不回退到宿主配置。`START_DEMO.cmd` 清除影响启动的遗留环境覆盖；高级用户可显式选择 `START_SYSTEM_NVIM.cmd` 使用宿主程序/配置。系统程序不存在时，错误对话框提供“使用内置隔离环境”，只有用户选择后才重试。

验证：`npm run check`、`npm run test:isolation`、`npm run test:startup`。启动测试包括真实 Windows 启动脚本、嵌入式 Neovim 和隔离配置；Electron 窗口使用测试替身，不等同于桌面视觉验收。

## 0.3.0 LaTeX 原位预览与可插拔格式

先保存内容并关闭旧窗口，再双击 `START_LATEX_DEMO.cmd`，打开 `examples/welcome.tex`。也可在项目目录执行 `npm start -- examples/welcome.tex`，或在现有窗口中用 `:edit examples/welcome.tex` 打开示例（新代码仍须重启加载）。

- 支持 `$...$`、`\(...\)` 行内公式，独立的 `$$...$$`、`\[...\]` 公式块，以及 `equation`、`align`、`gather` 和对应星号环境。不模拟整篇文档的自动编号。
- `\part`、`\chapter`、`\section`、`\subsection`、`\subsubsection`、`\paragraph`、`\subparagraph` 标题加粗并区分字号；支持星号、可选短标题、多行标题和尾随 `\label`，预览显示完整标题，不生成编号。标题内简单行内公式也可预览；进入标题块恢复源码。
- 支持导言区中简单的 `\newcommand{\name}{...}` 以及 `\newcommand{\name}[1]{...#1...}` 宏。宏改变会使公式缓存失效。复杂 TeX 宏展开、跨文件定义和引用不在本轮范围。
- `\includegraphics[width=\textwidth]{images/result.png}` 复用安全的本地图片加载器；目前要写完整图片扩展名，图片放在当前 `.tex` 同目录或子目录。宽高选项暂不用于 TeX 排版，图片按预览区域等比缩放。SVG 可在浏览器预览，但不代表普通 TeX 引擎能直接编译 SVG。
- 光标进入公式整行/块时立即恢复源码，按 `i` 编辑，按 `Esc` 后移出该块恢复预览。点击公式或图片定位到其源码起始行，不将排版后的字符位置误当作 TeX 列号。
- 不支持或不完整的公式保留原生源码；底栏提示保留源码的数量，悬停查看首个诊断。注释、verbatim/minted/lstlisting 等区域不渲染。
- Markdown 与 LaTeX 已注册为独立格式提供器，共享光标显隐、缓存、图片安全桥接和 Neovim 虚拟行布局。插件接口、启停方式与限制见 [PREVIEW_PLUGINS.txt](PREVIEW_PLUGINS.txt)。这是开发者级可插拔接口，不是在线插件市场。

RC6 按空行/结构边界合并连续正文，支持纯文本、常用文本样式、`\cite`/`\ref`/`\eqref` 的显式键名和公式内 `\label`/`\mbox`。预览高度根据实际字体和窗口宽度测量，修改预览字号也会重新布局。PDF 插图通过固定版本 PDF.js 在隔离 renderer/worker 中只绘制第一页，字体和编码数据全部随包，不需要 TeX、Poppler 或联网，不执行 PDF 脚本或链接。

这仍不是完整 TeX 排版：不编译整篇 PDF、不执行 `\input`、shell 命令或 TikZ，不生成 BibTeX 文献编号或交叉引用编号；引用显示键名。REVTeX 的作者/浮动体/图注/参考文献等未支持命令保留源码。正文段落上限 16 KiB，测量超过 128 行的块保留源码，全文最多为前 256 个候选块预留高度。PDF 限制和安全边界见 [IMAGE_SUPPORT.txt](IMAGE_SUPPORT.txt)。

验证命令：`npm run test:latex`、`npm run test:latex-lazyvim`、`npm run test:renderer-state`、`npm run test:latex-gui`、`npm run test:paper-gui`。论文级 GUI 测试包含长段落、20/28px 字号、宽窄窗口/缩放、PDF 像素、坏文件回退和脚本不执行；使用独立 profile 和临时副本。Mac 实际结果见验收报告；不再沿用早期 Windows GUI 无法启动的历史结论。

## 0.2.4 本地图片

已加入 Markdown 图片的原位预览。默认 `examples/welcome.md` 末尾有“本地图片”示例：按 `G` 到文末查看，点击图片或移动到图片源码行即可编辑，移出该段落恢复图片。

```markdown
![实验结果](./images/result.png "可选标题")
![中文文件名](<./images/实验 结果.png>)

![引用式图片][figure]

[figure]: ./images/result.svg
```

- 图片按当前 Markdown 文件的位置解析，而非程序安装位置。请先保存文档，并把图片放在文档同目录或子目录；推荐一张图片独占一个段落。
- 支持 PNG、JPEG、GIF、WebP、SVG；单文件上限 8 MiB，SVG 上限 512 KiB。PNG 另有 3200 万像素上限。文件损坏、丢失或路径不允许时显示错误提示，不显示空白块。
- Neovim extmark 的虚拟行预留图片高度（最多额外 11 屏幕行），图片等比适配；不插入空行、不改变源码行号、不产生未保存修改。图片很大时会缩小，不提供全尺寸弹窗。
- 光标进入图片段落即撤去覆盖层与预留高度；按 `i` 编辑链接、`Esc` 返回 Normal。Visual、关闭行内渲染和普通分屏会恢复原生网格。图片点击定位到对应源码行。
- 已加载的图片复用 DOM，不因每次移动光标重新加载；路径或引用定义改变会重新解析。主进程缓存上限 32 项/32 MiB，前端额外限制离屏图片保留量。外部图片文件的自动监听尚未实现，替换图片后可重新打开文档/重启窗口。
- 首版支持段落中的标准 Markdown 图片和引用式图片；每段最多 8 张，每文档最多 256 个图片段落。列表/表格/引用内的嵌套图片、原始 HTML 图片、拖放和剪贴板粘贴图片尚未实现。
- 只支持本机后端的本地图片。网络 URL、UNC/SMB、越出文档目录的路径和子目录中的符号链接/联接均不加载；WSL 后端的图片文件桥接仍待实现。原生 Linux 路径已实现，但本轮未实机验证。

图片经主进程校验后以 data URL 交给 `<img>`，不会把 SVG 当作 HTML 注入。仍保留 sandbox/contextIsolation，CSP 的图片来源仅允许 `data:`，未开放网络连接。浏览器 SVG 图片上下文的限制参见 [MDN](https://developer.mozilla.org/en-US/docs/Web/SVG/Guides/SVG_as_an_image)。

实现与验证范围见 [IMAGE_SUPPORT.txt](IMAGE_SUPPORT.txt)。当前自动化环境的 Electron 在载入应用前退出；图片 GUI 回归脚本已提供，但不能把状态机/协议测试视为桌面显示验证。

## 0.2.3 光标移动闪烁修复

修复了将 UI protocol 的 `win_viewport.botline` 与 Lua `line('w$')` 混为同一范围的错误。真实 Neovim 测试中，同一画面的底边分别返回 25 和 24；旧代码因此在未滚动时也清空整层预览，随后又恢复。

现在两路坐标独立记录；Canvas、光标和富内容在同一动画帧提交。真实滚动时暂存上一完整画面，收到当前版本的布局后一起更新；如果快照迟迟不到，80 ms 后回退到原生网格，避免插件提示卡住界面。编辑时也不再提前清空未变化的内容块。

光标进入某个块时，该块切换为源码仍是预期行为；其他内容块不应跟着闪动。已新增“快照与协议底边不同”“延迟快照”“逐帧节点连续性”回归检查。状态机测试通过，当前自动化环境仍无法启动 Electron，桌面逐帧视觉回归尚未完成。

## 0.2.2 引入的渲染优化

- 内容同步按 `bufferId + changedtick` 判断：纯光标移动、模式切换和滚动只发送元数据；编辑、切换 buffer 或主动刷新才发送全文。
- Markdown 解析结果按内容版本缓存；可视块使用二分定位。仅移动光标不重复解析整篇文档。
- 未变化的富内容块复用 DOM，光标进入时脱离页面、离开时复用；最多保留 256 个块节点（当前可见节点优先）。
- Mermaid 按内容缓存 SVG、合并相同的渲染任务，各图独立完成，不再阻塞整屏公式和文本。过期任务不会把光标所在块重新盖住。
- Canvas 按脏行重画：同一行左右移动只更新独立光标，上下移动更新新旧光标行；滚动更新受影响的区域。更换主题、缩放等情况仍完整重画。
- 在 Neovim `flush` 后按浏览器动画帧统一绘制，不显示跨 RPC 通知的半帧。原有中文双宽绘制、源码显隐和禅模式定位规则保留。

本轮已完成缓存、绘制状态机和真实 Neovim 协议测试；自动化环境无法启动 Electron，因此 **0.2.2 的桌面像素级和 LazyVim GUI 全流程回归仍待在正常桌面执行**。用户已确认桌面启动器可以正常打开。耗时数据及验证边界见 [PERFORMANCE_RESULTS.txt](PERFORMANCE_RESULTS.txt)。

保存未写入的内容后关闭旧窗口，再运行 `START_DEMO.cmd`，顶栏应显示 `DEMO 0.3.2`。单实例保护会激活旧窗口；不重启不会替换已加载的渲染代码。

## 编辑方式

- 用 `hjkl`、方向键或鼠标定位：光标所在内容块立即显示源码，不必先按 `i`。
- `i` 进入插入模式；`Esc` 返回普通模式；`u` 撤销；`:w` 回车保存。
- 普通模式是金色方框光标，插入模式是青色竖线；底栏显示完整模式名、当前行列。
- Visual 选区期间暂时显示全部源码，避免 Web 内容挡住选区。退出 Visual 后恢复渲染。
- 顶栏 `●` 和窗口标题“未保存”表示有修改。关闭窗口会询问保存、放弃或取消；保存失败不会关闭。
- 右上角“行内渲染”可以随时切换为纯源码显示。

0.1.1 修复了一个传输层问题：Neovim Node 客户端把窗口句柄解码为 API 对象，无法直接通过 Electron IPC，曾导致整批重绘消息丢失。现在统一转换为可序列化的句柄，并用真实重绘消息检查 IPC 克隆；源码网格、光标、模式和行内层按同一版本同步。中文字符使用先画背景、再画字形的双阶段绘制，避免后一个单元格遮住汉字右半边。

## Windows 快速启动

要求：Node.js 22.13 或更新版本（覆盖 Electron 44 与 PDF.js 构建依赖要求）。

直接双击 `START_DEMO.cmd`。首次运行会：

1. 安装锁定在 `package-lock.json` 中的 npm 依赖；
2. 下载官方 Windows 便携版 Neovim 到 `vendor/nvim`；
3. 将 Electron 运行时缓存到项目自己的 `vendor/electron-cache`；
4. 打开 `examples/welcome.md`。

默认严格使用项目内 Neovim 和隔离 LazyVim。首次从 Git 克隆后，须先按 `BACKUP_RESTORE.txt` 恢复配置和插件；缺少配置会显示修复命令，缺少运行时会提示安装，不会自动回退到系统 Neovim 或用户配置。`npm run check` 与 GUI 使用同一套选择逻辑，显式指定的程序不可用时也不会换用其他程序。

`START_DEMO.cmd` 和 `START_LATEX_DEMO.cmd` 固定选择内置隔离环境，并在本次启动内清除旧的后端、可执行文件和额外启动参数覆盖。它们不受终端中遗留的 `VIMCANVAS_PROFILE=user` 等设置影响。高级环境变量配置请直接用 `npm start`；系统模式专用入口为 `START_SYSTEM_NVIM.cmd`。

命令行启动：

```powershell
npm install
powershell -ExecutionPolicy Bypass -File scripts/install-nvim.ps1
npm start
```

打开指定文件：

```powershell
npm start -- C:\path\to\notes.md
```

## 已安装的 LazyVim

本项目已安装真实 **LazyVim 16.0.1**（32 个锁定插件），Windows 本机启动默认加载此配置。底栏连接信息会显示 `[lazyvim · 隔离环境]`。安装使用 [官方 starter](https://github.com/LazyVim/starter)，未改动 `%LOCALAPPDATA%\nvim` 或系统 PATH。

- 配置：`vendor/lazyvim/config/nvim`；插件：`vendor/lazyvim/data/nvim-data/lazy`。
- `lazy-lock.json` 固定本轮验证的插件提交；不要在回归前无差别升级全部插件。
- `Space`：which-key；`Space f f`：文件搜索；`Space e`：文件树；`:Lazy`：插件管理。
- Lua LSP、Blink 补全及 Treesitter 已安装；其他语言的 LSP 可通过 `:Mason` / `:LazyExtras` 按需配置。
- 首次打开 Lua 文件需等待几秒建立索引；`Ctrl+Space` 触发补全，`Ctrl+n/p` 选择，`Ctrl+y` 接受。函数参数片段会进入 `SELECT` 模式，直接输入即可替换占位符。
- `vendor/tools/bin` 包含 fd、ripgrep、tree-sitter、fzf、lazygit，仅注入 Demo 子进程 PATH。
- 内置 Nerd Symbols 字体只用于 Demo，不安装到系统。
- 已从另一套 LazyVim 配置迁移不需要新增插件的选项、键位及现有插件覆盖；待审核插件与兼容性说明见 [LAZYVIM_CONFIG_IMPORT_REVIEW.txt](LAZYVIM_CONFIG_IMPORT_REVIEW.txt)。

`Space u z` 打开的 Snacks 禅模式支持原位 Markdown、KaTeX 和 Mermaid 渲染；光标进入内容块显示源码，鼠标点击和窗口缩放按居中编辑区域定位。0.2.1 修复了把禅模式误认为普通浮窗而禁用渲染，以及鼠标点击误落到底层窗口的问题。

在右侧文件编辑区操作时，左侧 Explorer 及其内部输入框、列表不会关闭预览；新建且尚未保存的 `.md` 文件也直接根据缓冲区内容渲染。光标所在块显示源码，移出该块后恢复预览。

两个文件编辑窗口的普通分屏，或覆盖编辑区的插件菜单出现时，Web 覆盖层仍会暂时隐藏，显示 Neovim 原生网格。禅模式的父窗口和背景层不触发此回退；位于禅窗口上方的 which-key、补全、通知等仍受遮挡保护。这不是通用多窗口富文本合成。

默认隔离策略：

- 配置、数据、插件、状态和缓存保留在 `vendor/lazyvim`；`NVIM_APPNAME=nvim` 是此私有 XDG 根目录内的子目录名，不会因此访问系统的 `nvim` 目录。
- 清除子进程继承的 `VIM`、`VIMRUNTIME`、`VIMINIT`、`EXINIT`、`MYVIMRC`、Lua 搜索/初始化变量、日志/远程插件路径，并覆盖 XDG 目录及 `NVIM_APPNAME`；`XDG_CONFIG_DIRS`/`XDG_DATA_DIRS` 也指向隔离目录，防止加载系统级配置或插件。
- 使用绝对路径指定项目 `init.lua`；项目配置缺失时停止启动。恢复命令不会覆盖已有的不同配置。
- `clean` 排查模式使用独立的 `vendor/clean` 状态和缓存；所有模式都清除从父 Neovim 继承的 RPC 地址。
- 这是 Neovim 配置与运行数据隔离，不是文件系统沙箱。打开的文档、用户显式执行的命令以及 Git 等工具仍可访问系统；`user` 模式按用户配置正常加载和更新插件。

高级选项：双击 `START_SYSTEM_NVIM.cmd`，或在 PowerShell 手动切换配置（先关闭已有 Demo 窗口，单实例保护不会重启已运行的后端）：

```powershell
$env:VIMCANVAS_PROFILE = "lazyvim" # 默认：项目内 Neovim + 隔离配置
# $env:VIMCANVAS_PROFILE = "user"  # 手动启用：PATH 中的 Neovim + 宿主机配置
# $env:VIMCANVAS_PROFILE = "clean" # 项目内 Neovim + 独立无插件排查环境
npm start
```

`user` 模式底栏显示 `[user · 宿主机配置]`，需要系统 PATH 中确有 Neovim，或用 `VIMCANVAS_NVIM` 明确指定。该模式不下载项目内 Neovim，也不注入项目插件/工具目录。`START_SYSTEM_NVIM.cmd` 的选择仅对本次启动有效；PowerShell 中设置的变量则在当前终端保留。恢复默认可运行 `Remove-Item Env:VIMCANVAS_PROFILE, Env:VIMCANVAS_BACKEND, Env:VIMCANVAS_NVIM -ErrorAction SilentlyContinue` 后重新启动。

如果看到 `spawn nvim.exe ENOENT`，说明所选系统程序无法启动，不代表项目内 Neovim 缺失。错误提示会说明当前模式和程序路径；可点“使用内置隔离环境”重新连接，或关闭窗口后使用 `START_DEMO.cmd`。选择“取消”不会自动切换环境。

命令行维护同一个隔离环境：`npm run lazyvim -- --headless "+Lazy! restore" +qa`；`npm run lazyvim -- --headless "+checkhealth lazyvim" +qa`。

当前 Demo 默认向 Neovim 传递 `-n`，不创建交换文件，避免嵌入式进程异常退出后下次启动被 `E325` 恢复提示占满。`:w` 保存文件不受影响；如果希望启用 Neovim 原生 swap 恢复，可在启动前设置 `$env:VIMCANVAS_USE_SWAP = "1"`。正式版本应由 GUI 提供独立的崩溃恢复界面。

显式指定另一个 Neovim 可执行程序（仅更换程序，默认仍使用项目隔离配置；设置 `VIMCANVAS_PROFILE=user` 才加载宿主配置）：

```powershell
$env:VIMCANVAS_NVIM = "C:\tools\nvim\bin\nvim.exe"
npm start -- C:\path\to\file.md
```

使用 WSL2 中的 Neovim/LazyVim：

```powershell
$env:VIMCANVAS_BACKEND = "wsl"
$env:VIMCANVAS_PROFILE = "user" # 必须明确同意加载 WSL 用户配置
$env:VIMCANVAS_WSL_DISTRO = "Ubuntu"
$env:VIMCANVAS_NVIM = "nvim"
npm start -- C:\path\to\file.md
```

WSL 模式会用 `wsl.exe --exec nvim --embed` 连接标准输入输出，并把 `C:\...` 文件路径转换为 `/mnt/c/...`。如果 WSL 中的 Neovim 不在 PATH，可把 `VIMCANVAS_NVIM` 设为其 Linux 绝对路径。WSL 使用它自己的用户配置；当前没有 WSL 隔离运行时，未显式设置 `VIMCANVAS_PROFILE=user` 会拒绝启动。本次 Windows 项目内的安装不会自动安装到 WSL。

传递额外 Neovim 参数时使用 JSON 字符串数组。它属于高级覆盖入口，`-u`、`--cmd` 等可以改变上述配置行为，仅在有意覆盖默认值时使用：

```powershell
$env:VIMCANVAS_NVIM_ARGS_JSON = '["--clean"]'
npm start
```

## 当前可用功能

- 真实 Normal/Insert/Visual/Command-line 等 Neovim 模式和快捷键；
- `ext_linegrid` 的颜色、粗体、斜体、下划线、光标和滚动；
- 键盘、中文 IME、点击定位、滚轮；
- 当前未保存 buffer 的 Markdown 原位实时渲染；
- 标题、行内样式、KaTeX 公式、Mermaid 图、表格、引用和图片块；
- Normal/Visual 模式直接按键通道，以及 Insert/Command 模式的 IME 通道；
- 基于 Neovim 实际屏幕位置的软换行、行号栏对齐；
- 未保存状态提示及关闭前的保存确认；
- Windows 本机、Windows→WSL2、原生 Linux 三种后端路径；
- `contextIsolation`、sandbox、IPC 白名单和严格 CSP。

## Demo 边界

这是第一阶段原型，还不是完整替代 Neovide/VS Code 的发行版：

- 目前只实现单网格，浮动窗口仍绘制在 Neovim 的主合成网格中；
- 尚未实现系统剪贴板桥、Windows 原生文件对话框、拖放、多标签 Web GUI、LSP 专用 Web 面板；LazyVim 的原生文件选择器、bufferline 和 LSP 浮窗可用；
- 当前编辑区的行内层按 `screenpos` / `nvim_win_text_height` 定位，支持 Explorer 侧栏，软换行不再假定一源码行等于一屏幕行；
- 两个文件编辑窗口的分屏、覆盖编辑区的插件浮窗或补全弹窗出现时暂时使用原生字符网格；Snacks 禅模式已单独适配。折叠或只有部分可见的块保留源码，尚未实现通用多窗口 Web 合成；
- Neovim 网格行高固定，较大的 Mermaid/公式会缩放到原源码块占用的行高内；
- 光标移动已复用内容缓存，但每次文本编辑仍发送、解析整个 buffer；超大文档连续输入仍需后续增量文本同步和增量 AST；
- 鼠标拖选和所有稀有 UI protocol 事件还需要补齐；
- Windows 与 WSL 的剪贴板、路径、文件监听需要产品化适配。

本轮实际验证的是 Windows 本机 Neovim；Linux / WSL2 启动路径已实现，但尚未完成实机回归。未对全部 LazyVim 插件组合承诺兼容。默认禁用 swap 意味着异常崩溃仍可能丢失未保存修改，请及时 `:w`。

## 版本备份与恢复

`v0.3.2` 为加入整页缩放的开发者 Alpha 备份快照，`v0.3.1` 保留添加缩放前的隔离启动版本。它不是安装包或通过完整 GUI 验收的稳定版；历史标签和备份保留。备份不自动保证 GitHub 同步，具体提交、校验值与上传结果以项目旁历史文件 `lazyweb-v0.3.2-backup.txt` 为准。

源码仓库保留 `config/lazyvim` 配置快照和插件锁文件；运行环境仍使用 `vendor/lazyvim/config/nvim`。`vendor`、`node_modules`、缓存和编译产物不纳入 Git。新机器恢复步骤见 [BACKUP_RESTORE.txt](BACKUP_RESTORE.txt)，已有配置不会被恢复脚本覆盖。修改运行配置后，请同步配置快照并执行 `node scripts/restore-lazyvim-config.cjs --check`，再提交备份。

## 诊断与测试

```powershell
npm run build
npm run check
npm run test:isolation
npm run test:startup
npm run test:protocol
npm run test:preview
npm run test:inline
npm run test:markdown
npm run test:cache
npm run test:renderer-state
npm run test:images
npm run test:images-gui
npm run test:gui
npm run test:lazyvim
npm run test:performance
```

`test:gui` 打开独立测试窗口，用真实键盘事件驱动 Electron → IPC → Neovim，再检查缓冲区和界面；只编辑测试副本，不修改示例文件。覆盖进入源码、公式/Mermaid、模式切换、换行与撤销、Visual、命令行、分屏回退、窄窗口软换行、中文文本提交、`:w`、取消关闭、保存退出。输出报告和截图默认在工作区 `work/vimcanvas-qa`，可以用 `VIMCANVAS_QA_OUTPUT` 指定其他目录。中文提交测试不等同于覆盖所有系统输入法候选窗行为。

`test:isolation` 在项目 `work` 下构造模拟宿主配置，验证缺失时停止启动、显式系统/WSL 选择和环境变量清理；用真实 Neovim 检查默认/clean 的配置、数据、缓存、日志、运行时/插件搜索目录，以及显式 user 模式确实加载模拟宿主配置。测试不读取或修改真实宿主 Neovim 配置。

`test:startup` 在 Windows 实际执行三个 `.cmd` 入口的测试副本，检查继承旧设置时的模式选择。另用 Electron 外壳替身执行生产 `main.cjs`，验证系统程序缺失后的取消，以及用户选择恢复后加载真实内置 Neovim/LazyVim；不等同于原生窗口视觉验收。

`test:markdown` 使用真实 LazyVim，验证从空白、从未保存的 Markdown 缓冲区开始输入，Explorer 打开时的预览许可与坐标、行内及块级 KaTeX、光标显示源码与恢复、虚拟行及弹窗保护；测试不会写入用户文件。`test:renderer-state` 另覆盖逐字符输入后的 DOM 生成及解析失败后的自动恢复。

`test:gui` 固定使用无插件配置；`test:lazyvim` 使用真实 LazyVim，独立测试 which-key、Snacks 搜索与 Explorer、Lua LSP、Blink、Noice、Lazy 管理器和 Markdown 富渲染。也覆盖禅模式进出、点击公式显示源码、插入/撤销、上层菜单遮挡保护和窄窗口缩放。结果见 `LAZYVIM_COMPATIBILITY.txt` 和 `qa-lazyvim`。所有测试编辑仅限工作区副本。

`test:cache` 验证缓存并运行万行文档的热态微基准（不是 GUI 帧率）。`test:renderer-state` 执行生产渲染代码，以 DOM/Canvas 替身验证脏行、flush、宽字符绘制顺序、缓存生命周期和不同消息间的显示连续性；不能代替真实浏览器像素验证。`test:gui` 新增局部/完整重画的像素一致性断言，以及逐帧检查无关 Mermaid 块始终存在、没有被移除后重新插入。`test:performance` 在独立 Electron 窗口中打开万行测试副本，预热后执行 30 次导航，统计全文传输、解析、DOM 创建及 Canvas 调用；结果默认写入工作区 `work/vimcanvas-performance`，其总时长包含固定等待，不能当作输入延迟。

`test:images` 验证加载、路径边界、解析缓存及真实 Neovim 的虚拟行布局。`test:images-gui` 在独立窗口验证 SVG/PNG 实际解码、点击进入源码、模式切换、节点复用、错误提示与缩放；只操作工作区测试副本。报告输出到 `work/vimcanvas-images-gui`，请先关闭其他 Demo 窗口以免单实例保护拦截测试。

已安装项目内 LazyVim 时，还可运行 `node scripts/image-protocol-smoke.cjs --lazyvim`：已通过真实 LazyVim/Snacks 禅模式的图片虚拟行和上层弹窗保护测试；这不代替 Electron 画面检查。

`LAZYVIM_COMPATIBILITY.txt` 与现有截图记录的是 0.2.1 的历史验证，不代表后续版本（含 0.3.0）已重新通过全部 GUI 测试。

若窗口能打开但没有编辑画面，先查看底部状态栏，再在终端运行 `npm run check`。LazyVim 首次启动可能会安装插件，需要等待网络下载完成。

## 目录结构

```text
main.cjs                 Electron 主进程、Neovim 生命周期、RPC/IPC
preload.cjs              最小权限 IPC 桥
src/renderer.js          ext_linegrid 状态机、Canvas 输入输出、富预览
src/render-cache.cjs      内容快照合并、块解析缓存、稳定节点 ID 和可视范围检索
src/image-loader.cjs      有界本地图片加载、路径验证和 data URL 缓存
runtime/images.lua        图片展示虚拟行、光标/模式联动（不修改源码）
renderer/index.html      应用外壳
renderer/app.css         GUI 与 Markdown 样式
examples/welcome.md      默认可编辑示例
scripts/install-nvim.ps1 Windows 便携 Neovim 安装器
scripts/check-demo.cjs   环境自检
```

