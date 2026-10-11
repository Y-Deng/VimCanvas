local imageRows = _G.lazyweb_images and _G.lazyweb_images.refresh() or {}
local window = vim.api.nvim_get_current_win()
local buffer = vim.api.nvim_win_get_buf(window)
local known = (...) or {}
local changedtick = vim.api.nvim_buf_get_changedtick(buffer)
local text = nil
-- The caller acknowledges only snapshots actually delivered to the renderer.
-- Cursor/mode/viewport changes must not copy and serialize the entire buffer.
if known.bufferId ~= buffer or known.changedtick ~= changedtick then
  text = table.concat(vim.api.nvim_buf_get_lines(buffer, 0, -1, true), '\n')
end
local cursor = vim.api.nvim_win_get_cursor(window)
local screen = vim.fn.screenpos(window, cursor[1], cursor[2] + 1)
local visible = screen.row > 0 and screen.col > 0
local info = vim.fn.getwininfo(window)[1]
local top = vim.fn.line('w0')
local bottom = vim.fn.line('w$')
local windows = vim.api.nvim_tabpage_list_wins(0)
local inlineAllowed = #windows == 1
-- Snacks Zen uses a real floating editing window above its parent/backdrop.
-- Only permit that specific active editor, not arbitrary Markdown popups.
-- Do not require the plugin here: snapshots must not trigger lazy loading.
local zen = package.loaded['snacks.zen']
local config = vim.api.nvim_win_get_config(window)
if zen and zen.win and zen.win.win == window and config.relative ~= '' then
  inlineAllowed = true
  for _, other in ipairs(windows) do
    if other ~= window then
      local otherConfig = vim.api.nvim_win_get_config(other)
      -- Lower layers are the obscured parent/backdrop. Higher/equal floats
      -- (which-key, completion, notifications, etc.) must remain unobscured.
      if otherConfig.relative ~= '' and not otherConfig.hide
          and (otherConfig.zindex or 50) >= (config.zindex or 50) then
        inlineAllowed = false
        break
      end
    end
  end
end
inlineAllowed = inlineAllowed and vim.fn.pumvisible() == 0
local layout = {}
local lnum = top
local screenBottom = info.winrow - 1 + info.winbar + info.height
while lnum <= bottom do
  local foldEnd = vim.fn.foldclosedend(lnum)
  if foldEnd >= lnum then
    lnum = foldEnd + 1
  else
    local pos = vim.fn.screenpos(window, lnum, 1)
    if pos.row > 0 then
      -- start_vcol excludes filler above this source line. Our own image
      -- padding is below the line and is added explicitly (also at EOF).
      local height = vim.api.nvim_win_text_height(window, {start_row = lnum - 1, start_vcol = 0, end_row = lnum - 1})
      if height.fill == 0 then
        layout[#layout + 1] = {line = lnum - 1, row = pos.row - 1,
          endRow = math.min(screenBottom, pos.row - 1 + height.all + (imageRows[tostring(lnum - 1)] or 0))}
      end
    end
    lnum = lnum + 1
  end
end
return {
  text = text,
  bufferId = buffer,
  changedtick = changedtick,
  filePath = vim.api.nvim_buf_get_name(buffer),
  filetype = vim.bo[buffer].filetype,
  modified = vim.bo[buffer].modified,
  -- One active surface, including Snacks Zen; never draw over plugin popups.
  inlineAllowed = inlineAllowed,
  lineLayout = layout,
  imageRows = imageRows,
  previewRows = imageRows,
  windowId = window,
  mode = vim.api.nvim_get_mode().mode,
  cursorLine = cursor[1] - 1,
  cursorColumn = cursor[2],
  cursorScreenRow = visible and (screen.row - 1) or vim.NIL,
  cursorScreenColumn = visible and (screen.curscol - 1) or vim.NIL,
  cursorScreenEndColumn = visible and (screen.endcol - 1) or vim.NIL,
  viewport = {
    windowId = window,
    topLine = top - 1,
    bottomLine = bottom,
    leftColumn = info.wincol - 1 + info.textoff,
    width = info.width - info.textoff,
  },
}
