# VimCanvas Demo

这是一个**真实 Neovim 后端**驱动的 Web GUI，而不是 Vim 键位模拟器。

> 每次按键都会送入 `nvim --embed`；Web 富内容直接覆盖在对应源码行上。光标进入内容块时显示原始 Markdown，移出后恢复 Web 渲染。

## 现在就试试

1. 用 `hjkl` 或方向键移动光标；鼠标点击也会移动 Neovim 光标。
2. 在 Normal 模式进入标题、公式、表格或 Mermaid 块时，当前块会在原位置显示源码并保持光标可见。
3. 按 `i` 进入 Insert 模式后直接编辑当前源码；按 `Esc` 后移出该块即可恢复渲染。
4. 按 `Esc` 返回 Normal 模式，继续使用 `dd`、`u`、搜索等原生操作。
5. 如果本机已有 LazyVim 配置，插件和快捷键也由同一个 Neovim 实例加载。

## KaTeX 数学公式

行内公式：$E^2 = p^2c^2 + m^2c^4$。

块级公式：

$$
\psi(x, \boldsymbol{k}_\perp)
= \frac{\bar u(k)\,\Gamma\,v(P-k)}
       {M^2-\mathcal{M}_0^2+i\epsilon}
$$

## Mermaid 图

```mermaid
flowchart LR
    K[键盘/鼠标] --> N[真实 Neovim + LazyVim]
    N --> U[UI Protocol / ext_linegrid]
    U --> C[Canvas 编辑器]
    N --> B[当前 Buffer]
    B --> W[Markdown + KaTeX + Mermaid]
```

## 表格

| 层 | 本 Demo 的实现 |
|---|---|
| 编辑语义 | Neovim / LazyVim |
| 屏幕协议 | Msgpack-RPC + `ext_linegrid` |
| 编辑区 | Canvas 2D |
| 富内容 | 浏览器 DOM、KaTeX、Mermaid |

```lua
-- 你仍然可以使用原来的 init.lua 和插件配置
vim.keymap.set("n", "<leader>pv", vim.cmd.Ex)
```

## 本地图片

图片放在 Markdown 同目录或子目录中。点击图片或用 `j/k` 进入图片行即可编辑链接，移开光标恢复预览。

![VimCanvas：Markdown、Neovim 与 Web 显示层](./images/vimcanvas-layers.svg "本地 SVG 图片 · 点击进入源码")

支持 PNG、JPEG、GIF、WebP、SVG；使用 `![说明](./images/图片.png)` 插入自己的图片。网络图片暂不自动加载。


