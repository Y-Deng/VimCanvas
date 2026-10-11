# LazyWeb GUI Demo 0.2.1

这是一个可运行的垂直切片：**真实 Neovim/LazyVim 负责编辑语义，Electron + Canvas 负责字符网格，浏览器 DOM 把 Markdown/KaTeX/Mermaid 直接渲染到对应源码行上**。

它不是 Monaco/CodeMirror 加 Vim 键位模拟。画面来自 Neovim UI protocol 的 `ext_linegrid`，键盘和鼠标事件会回送给同一个 `nvim --embed` 进程。光标在 Normal、Insert 或 Replace 模式进入富内容块时，该块会隐藏 Web 覆盖层并显示未 conceal 的原始 Markdown；光标移出后恢复行内渲染。

## 编辑方式

- 用 `hjkl`、方向键或鼠标定位：光标所在内容块立即显示源码，不必先按 `i`。
- `i` 进入插入模式；`Esc` 返回普通模式；`u` 撤销；`:w` 回车保存。
- 普通模式是金色方框光标，插入模式是青色竖线；底栏显示完整模式名、当前行列。
- Visual 选区期间暂时显示全部源码，避免 Web 内容挡住选区。退出 Visual 后恢复渲染。
- 顶栏 `●` 和窗口标题“未保存”表示有修改。关闭窗口会询问保存、放弃或取消；保存失败不会关闭。
- 右上角“行内渲染”可以随时切换为纯源码显示。

0.1.1 修复了一个传输层问题：Neovim Node 客户端把窗口句柄解码为 API 对象，无法直接通过 Electron IPC，曾导致整批重绘消息丢失。现在统一转换为可序列化的句柄，并用真实重绘消息检查 IPC 克隆；源码网格、光标、模式和行内层按同一版本同步。中文字符使用先画背景、再画字形的双阶段绘制，避免后一个单元格遮住汉字右半边。

## Windows 快速启动

要求：Node.js 22.12 或更新版本（当前锁定的 Electron 44 要求）。

直接双击 `START_DEMO.cmd`。首次运行会：

1. 安装锁定在 `package-lock.json` 中的 npm 依赖；
2. 下载官方 Windows 便携版 Neovim 到 `vendor/nvim`；
3. 将 Electron 运行时缓存到项目自己的 `vendor/electron-cache`；
4. 打开 `examples/welcome.md`。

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

本项目已安装真实 **LazyVim 16.0.1**（32 个锁定插件），Windows 本机启动默认加载此配置。底栏连接信息会显示 `[lazyvim]`。安装使用 [官方 starter](https://github.com/LazyVim/starter)，未改动 `%LOCALAPPDATA%\nvim` 或系统 PATH。

- 配置：`vendor/lazyvim/config/nvim`；插件：`vendor/lazyvim/data/nvim-data/lazy`。
- `lazy-lock.json` 固定本轮验证的插件提交；不要在回归前无差别升级全部插件。
- `Space`：which-key；`Space f f`：文件搜索；`Space e`：文件树；`:Lazy`：插件管理。
- Lua LSP、Blink 补全及 Treesitter 已安装；其他语言的 LSP 可通过 `:Mason` / `:LazyExtras` 按需配置。
- 首次打开 Lua 文件需等待几秒建立索引；`Ctrl+Space` 触发补全，`Ctrl+n/p` 选择，`Ctrl+y` 接受。函数参数片段会进入 `SELECT` 模式，直接输入即可替换占位符。
- `vendor/tools/bin` 包含 fd、ripgrep、tree-sitter、fzf、lazygit，仅注入 Demo 子进程 PATH。
- 内置 Nerd Symbols 字体只用于 Demo，不安装到系统。

`Space u z` 打开的 Snacks 禅模式支持原位 Markdown、KaTeX 和 Mermaid 渲染；光标进入内容块显示源码，鼠标点击和窗口缩放按居中编辑区域定位。0.2.1 修复了把禅模式误认为普通浮窗而禁用渲染，以及鼠标点击误落到底层窗口的问题。

普通分屏或插件菜单出现时 Web 覆盖层仍会暂时隐藏，显示 Neovim 原生网格，避免遮住菜单。禅模式的父窗口和背景层不再触发此回退；但位于禅窗口上方的 which-key、补全、通知等仍受遮挡保护。这不是通用多窗口富文本合成。

切换配置：

```powershell
$env:LAZYWEB_PROFILE = "lazyvim" # 项目内配置（安装后默认）
# $env:LAZYWEB_PROFILE = "user"  # 使用你自己的标准 Neovim 配置
# $env:LAZYWEB_PROFILE = "clean" # 无插件，排查 GUI 基础问题
npm start
```

命令行维护同一个隔离环境：`npm run lazyvim -- --headless "+Lazy! restore" +qa`；`npm run lazyvim -- --headless "+checkhealth lazyvim" +qa`。

当前 Demo 默认向 Neovim 传递 `-n`，不创建交换文件，避免嵌入式进程异常退出后下次启动被 `E325` 恢复提示占满。`:w` 保存文件不受影响；如果希望启用 Neovim 原生 swap 恢复，可在启动前设置 `$env:LAZYWEB_USE_SWAP = "1"`。正式版本应由 GUI 提供独立的崩溃恢复界面。

指定另一个 Neovim：

```powershell
$env:LAZYWEB_NVIM = "C:\tools\nvim\bin\nvim.exe"
npm start -- C:\path\to\file.md
```

使用 WSL2 中的 Neovim/LazyVim：

```powershell
$env:LAZYWEB_BACKEND = "wsl"
$env:LAZYWEB_WSL_DISTRO = "Ubuntu"
$env:LAZYWEB_NVIM = "nvim"
npm start -- C:\path\to\file.md
```

WSL 模式会用 `wsl.exe --exec nvim --embed` 连接标准输入输出，并把 `C:\...` 文件路径转换为 `/mnt/c/...`。如果 WSL 中的 Neovim 不在 PATH，可把 `LAZYWEB_NVIM` 设为其 Linux 绝对路径。WSL 使用它自己的用户配置；本次 Windows 项目内的安装不会自动安装到 WSL。

传递额外 Neovim 参数时使用 JSON 数组，避免 shell 字符串解析：

```powershell
$env:LAZYWEB_NVIM_ARGS_JSON = '["--clean"]'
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
- 单窗口行内层按 `screenpos` / `nvim_win_text_height` 定位，软换行不再假定一源码行等于一屏幕行；
- 普通分屏、插件浮窗、补全弹窗出现时暂时使用原生字符网格；Snacks 禅模式已单独适配。折叠或只有部分可见的块保留源码，尚未实现通用多窗口 Web 合成；
- Neovim 网格行高固定，较大的 Mermaid/公式会缩放到原源码块占用的行高内；
- 行内层当前以整个 buffer 节流解析，超大文档后续应改为增量 AST；
- 鼠标拖选和所有稀有 UI protocol 事件还需要补齐；
- Windows 与 WSL 的剪贴板、路径、文件监听需要产品化适配。

本轮实际验证的是 Windows 本机 Neovim；Linux / WSL2 启动路径已实现，但尚未完成实机回归。未对全部 LazyVim 插件组合承诺兼容。默认禁用 swap 意味着异常崩溃仍可能丢失未保存修改，请及时 `:w`。

## 版本备份与恢复

源码仓库保留 `config/lazyvim` 配置快照和插件锁文件；运行环境仍使用 `vendor/lazyvim/config/nvim`。`vendor`、`node_modules`、缓存和编译产物不纳入 Git。新机器恢复步骤见 [BACKUP_RESTORE.txt](BACKUP_RESTORE.txt)，已有配置不会被恢复脚本覆盖。修改运行配置后，请同步配置快照并执行 `node scripts/restore-lazyvim-config.cjs --check`，再提交备份。

## 诊断与测试

```powershell
npm run build
npm run check
npm run test:protocol
npm run test:preview
npm run test:inline
npm run test:gui
npm run test:lazyvim
```

`test:gui` 打开独立测试窗口，用真实键盘事件驱动 Electron → IPC → Neovim，再检查缓冲区和界面；只编辑测试副本，不修改示例文件。覆盖进入源码、公式/Mermaid、模式切换、换行与撤销、Visual、命令行、分屏回退、窄窗口软换行、中文文本提交、`:w`、取消关闭、保存退出。输出报告和截图默认在工作区 `work/lazyweb-qa`，可以用 `LAZYWEB_QA_OUTPUT` 指定其他目录。中文提交测试不等同于覆盖所有系统输入法候选窗行为。

`test:gui` 固定使用无插件配置；`test:lazyvim` 使用真实 LazyVim，独立测试 which-key、Snacks 搜索与 Explorer、Lua LSP、Blink、Noice、Lazy 管理器和 Markdown 富渲染。也覆盖禅模式进出、点击公式显示源码、插入/撤销、上层菜单遮挡保护和窄窗口缩放。结果见 `LAZYVIM_COMPATIBILITY.txt` 和 `qa-lazyvim`。所有测试编辑仅限工作区副本。

若窗口能打开但没有编辑画面，先查看底部状态栏，再在终端运行 `npm run check`。LazyVim 首次启动可能会安装插件，需要等待网络下载完成。

## 目录结构

```text
main.cjs                 Electron 主进程、Neovim 生命周期、RPC/IPC
preload.cjs              最小权限 IPC 桥
src/renderer.js          ext_linegrid 状态机、Canvas 输入输出、富预览
renderer/index.html      应用外壳
renderer/app.css         GUI 与 Markdown 样式
examples/welcome.md      默认可编辑示例
scripts/install-nvim.ps1 Windows 便携 Neovim 安装器
scripts/check-demo.cjs   环境自检
```
