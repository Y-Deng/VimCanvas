-- Shared preview layout (legacy filename retained for 0.2.x protocol tests).
-- Formula/image height is presentation-only; the source buffer is never edited.
local M = { ns = vim.api.nvim_create_namespace('vimcanvas.images'), rows = {}, plan = nil }
local signature = ''
local marked_buffer = nil

local function overlaps(window, other, config)
  local pos = vim.api.nvim_win_get_position(window)
  local other_pos = vim.api.nvim_win_get_position(other)
  -- Floating window positions include the outer border, dimensions do not.
  -- A conservative border bound also covers picker titles and footers.
  local border = config.border
  local padding = border and border ~= 'none' and border ~= '' and 2 or 0
  return pos[1] < other_pos[1] + vim.api.nvim_win_get_height(other) + padding
    and other_pos[1] < pos[1] + vim.api.nvim_win_get_height(window)
    and pos[2] < other_pos[2] + vim.api.nvim_win_get_width(other) + padding
    and other_pos[2] < pos[2] + vim.api.nvim_win_get_width(window)
end

function M.allowed(window)
  local windows = vim.api.nvim_tabpage_list_wins(0)
  local allowed = false
  local zen = package.loaded['snacks.zen']
  local config = vim.api.nvim_win_get_config(window)
  if config.relative == '' and vim.bo[vim.api.nvim_win_get_buf(window)].buftype == '' then
    -- Explorer is a side split with input/list floats inside it. Those windows
    -- do not cover the editor and must not disable all document previews.
    allowed = true
    for _, other in ipairs(windows) do
      if other ~= window then
        local other_config = vim.api.nvim_win_get_config(other)
        if not other_config.hide then
          local other_buf = vim.api.nvim_win_get_buf(other)
          -- Buffer-global virtual rows still cannot represent two file editors.
          -- Floating plugin windows are reported as local occlusions below;
          -- they no longer disable every preview in the document.
          if other_config.relative == '' and vim.bo[other_buf].buftype == '' then allowed = false end
        end
      end
    end
  elseif zen and zen.win and zen.win.win == window and config.relative ~= '' then
    allowed = true
  end
  local mode = vim.api.nvim_get_mode().mode:sub(1, 1)
  -- The Insert completion menu is part of the composed screen grid. Keep the
  -- document layout stable while it is visible; snapshot.lua reports its
  -- rectangle so the renderer can expose only the native cells underneath it.
  return allowed
    and not (mode == 'v' or mode == 'V' or mode == '\22' or mode == 's' or mode == 'S' or mode == '\19')
end

function M.occlusions(window)
  local result = {}
  local config = vim.api.nvim_win_get_config(window)
  local current_is_float = config.relative ~= ''
  for _, other in ipairs(vim.api.nvim_tabpage_list_wins(0)) do
    if other ~= window then
      local other_config = vim.api.nvim_win_get_config(other)
      local above = not current_is_float
        or (other_config.zindex or 50) >= (config.zindex or 50)
      if other_config.relative ~= '' and not other_config.hide and above
          and overlaps(window, other, other_config) then
        local pos = vim.api.nvim_win_get_position(other)
        local border = other_config.border
        local padding = border and border ~= 'none' and border ~= '' and 2 or 0
        result[#result + 1] = {
          kind = 'floating-window', row = pos[1], column = pos[2],
          width = vim.api.nvim_win_get_width(other) + padding,
          height = vim.api.nvim_win_get_height(other) + padding,
          windowId = other,
        }
      end
    end
  end
  if vim.fn.pumvisible() ~= 0 then
    local popup = vim.fn.pum_getpos()
    if type(popup) == 'table' and type(popup.row) == 'number' and type(popup.col) == 'number'
        and type(popup.width) == 'number' and type(popup.height) == 'number'
        and popup.width > 0 and popup.height > 0 then
      result[#result + 1] = {
        kind = 'popupmenu', row = popup.row, column = popup.col,
        width = popup.width, height = popup.height,
      }
    end
  end
  return result
end

function M.refresh()
  local win = vim.api.nvim_get_current_win()
  local buf = vim.api.nvim_win_get_buf(win)
  local wanted = {}
  local rows = {}
  local p = M.plan
  if p and p.enabled and p.bufferId == buf
      and p.changedtick == vim.api.nvim_buf_get_changedtick(buf) and M.allowed(win) then
    local cursor = vim.api.nvim_win_get_cursor(win)[1] - 1
    for _, range in ipairs(p.ranges) do
      if cursor < range.start or cursor > range['end'] then
        local count
        if range.heightRows then
          -- Subtract native wrapped source rows, not our previous filler.
          -- Measuring total DOM height in the renderer avoids a resize loop.
          local native = vim.api.nvim_win_text_height(win, {
            start_row = range.start, start_vcol = 0, end_row = range['end'],
          })
          count = math.max(1, range.heightRows - (native.all - native.fill))
        else
          count = math.max(1, math.min(range.extraRows or 11, math.floor(vim.api.nvim_win_get_height(win) / 2)))
        end
        wanted[#wanted + 1] = { range['end'], count }
        rows[tostring(range['end'])] = count
      end
    end
  end
  local next_signature = tostring(buf) .. ':' .. vim.json.encode(wanted)
  if signature ~= next_signature then
    if marked_buffer and vim.api.nvim_buf_is_valid(marked_buffer) then
      vim.api.nvim_buf_clear_namespace(marked_buffer, M.ns, 0, -1)
    end
    for _, item in ipairs(wanted) do
      local lines = {}
      for _ = 1, item[2] do lines[#lines + 1] = {{' ', 'Normal'}} end
      vim.api.nvim_buf_set_extmark(buf, M.ns, item[1], 0, { virt_lines = lines })
    end
    signature = next_signature
    marked_buffer = buf
  end
  M.rows = rows
  return rows
end

function M.set_plan(p)
  local buf = vim.api.nvim_get_current_buf()
  if type(p) ~= 'table' or p.bufferId ~= buf
      or p.changedtick ~= vim.api.nvim_buf_get_changedtick(buf) then return false end
  if type(p.enabled) ~= 'boolean' then return false end
  if type(p.ranges) ~= 'table' or #p.ranges > 256 then return false end
  local last = -1
  local length = vim.api.nvim_buf_line_count(buf)
  for _, r in ipairs(p.ranges) do
    if type(r) ~= 'table' or type(r.start) ~= 'number' or type(r['end']) ~= 'number'
      or r.start % 1 ~= 0 or r['end'] % 1 ~= 0 or r.start <= last
      or r['end'] < r.start or r['end'] >= length then return false end
    if r.extraRows ~= nil and (type(r.extraRows) ~= 'number' or r.extraRows % 1 ~= 0
        or r.extraRows < 1 or r.extraRows > 11) then return false end
    if r.heightRows ~= nil and (type(r.heightRows) ~= 'number' or r.heightRows % 1 ~= 0
        or r.heightRows < 1 or r.heightRows > 128) then return false end
    last = r['end']
  end
  M.plan = p
  M.refresh()
  return true
end

local group = vim.api.nvim_create_augroup('VimCanvasImages', { clear = true })
vim.api.nvim_create_autocmd({ 'CursorMoved', 'CursorMovedI', 'ModeChanged', 'TextChanged',
  'TextChangedI', 'BufEnter', 'WinEnter', 'WinResized' }, { group = group, callback = function()
    -- A truthy callback result removes the autocmd. refresh returns a table,
    -- so do not return its result from this persistent subscription.
    M.refresh()
  end })
_G.vimcanvas_images = M
_G.vimcanvas_preview = M
return true
