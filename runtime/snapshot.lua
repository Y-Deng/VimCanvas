local imageRows = _G.vimcanvas_images and _G.vimcanvas_images.refresh() or {}
local window = vim.api.nvim_get_current_win()
local buffer = vim.api.nvim_win_get_buf(window)
local known = (...) or {}
local changedtick = vim.api.nvim_buf_get_changedtick(buffer)
local text = nil
local edits = nil
-- The caller acknowledges only snapshots actually delivered to the renderer.
-- Cursor/mode/viewport changes must not copy and serialize the entire buffer.
if known.bufferId ~= buffer or known.changedtick ~= changedtick then
  if known.bufferId == buffer and known.changedtick and _G.vimcanvas_session then
    edits = _G.vimcanvas_session.delta(buffer, known.changedtick)
  end
  if not edits then text = table.concat(vim.api.nvim_buf_get_lines(buffer, 0, -1, true), '\n') end
end
local cursor = vim.api.nvim_win_get_cursor(window)
local screen = vim.fn.screenpos(window, cursor[1], cursor[2] + 1)
local visible = screen.row > 0 and screen.col > 0
local info = vim.fn.getwininfo(window)[1]
local top = vim.fn.line('w0')
local bottom = vim.fn.line('w$')
-- Use the same window policy for overlays and virtual-row allocation. This
-- includes an editor beside Explorer, and the real Snacks Zen editor.
local inlineAllowed
if _G.vimcanvas_images then
  inlineAllowed = _G.vimcanvas_images.allowed(window)
else
  -- Standalone protocol clients may request snapshots before layout setup.
  inlineAllowed = #vim.api.nvim_tabpage_list_wins(0) == 1
    and vim.api.nvim_win_get_config(window).relative == ''
end
-- Plugin floats and Insert completion are drawn into Neovim's composed grid.
-- Keep every unaffected rich block and expose only the native cells below
-- these rectangles. Without the shared layout module, report the built-in PUM.
local occlusions = _G.vimcanvas_images and inlineAllowed
  and _G.vimcanvas_images.occlusions(window) or {}
if not _G.vimcanvas_images and vim.fn.pumvisible() ~= 0 then
  local popup = vim.fn.pum_getpos()
  if type(popup) == 'table' and type(popup.row) == 'number' and type(popup.col) == 'number'
      and type(popup.width) == 'number' and type(popup.height) == 'number'
      and popup.width > 0 and popup.height > 0 then
    occlusions[#occlusions + 1] = { kind = 'popupmenu', row = popup.row, column = popup.col,
      width = popup.width, height = popup.height }
  end
end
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
          fullEndRow = pos.row - 1 + height.all + (imageRows[tostring(lnum - 1)] or 0),
          endRow = math.min(screenBottom, pos.row - 1 + height.all + (imageRows[tostring(lnum - 1)] or 0))}
      end
    end
    lnum = lnum + 1
  end
end
return {
  protocol = 1,
  text = text,
  edits = edits,
  baseTick = edits and known.changedtick or nil,
  recoveryFrom = vim.b[buffer].vimcanvas_recovery_path,
  bufferId = buffer,
  changedtick = changedtick,
  filePath = vim.api.nvim_buf_get_name(buffer),
  filetype = vim.bo[buffer].filetype,
  modified = vim.bo[buffer].modified,
  -- One active editing surface; overlapping native popups are local occlusions.
  inlineAllowed = inlineAllowed,
  occlusions = occlusions,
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
