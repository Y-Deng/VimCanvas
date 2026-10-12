local channel = ...
local state = { attached = {}, history = {}, protocol = 1 }
_G.vimcanvas_session = state
local function notify(payload) vim.rpcnotify(channel, 'vimcanvas:change', payload) end
local function ordinary(b) return vim.api.nvim_buf_is_valid(b) and vim.api.nvim_buf_is_loaded(b) and vim.bo[b].buftype == '' end
local function metadata(b)
  return { type = 'meta', bufferId = b, filePath = vim.b[b].vimcanvas_recovery_path or vim.api.nvim_buf_get_name(b),
    filetype = vim.bo[b].filetype, modified = vim.bo[b].modified,
    fileformat = vim.bo[b].fileformat, fileencoding = vim.bo[b].fileencoding,
    endofline = vim.bo[b].endofline, bomb = vim.bo[b].bomb,
    changedtick = vim.api.nvim_buf_get_changedtick(b) }
end
local function attach(b)
  if not ordinary(b) or state.attached[b] then return end
  state.attached[b] = true
  state.history[b] = {}
  local full = metadata(b)
  full.type = 'full'
  full.lines = vim.api.nvim_buf_get_lines(b, 0, -1, true)
  notify(full)
  vim.api.nvim_buf_attach(b, false, {
    on_lines = function(_, buf, tick, first, last, new_last)
      if not ordinary(buf) then return end
      local change = { type = 'lines', bufferId = buf, changedtick = tick, first = first, last = last,
        lines = vim.api.nvim_buf_get_lines(buf, first, new_last, true) }
      local history = state.history[buf]
      history[#history + 1] = change
      if #history > 128 then table.remove(history, 1) end
      notify(change)
    end,
    on_detach = function(_, buf) state.attached[buf] = nil; state.history[buf] = nil end,
  })
end
function state.delta(b, tick)
  local result = {}
  local history = state.history[b] or {}
  local wanted = tick + 1
  for _, change in ipairs(history) do
    if change.changedtick >= wanted then
      if change.changedtick ~= wanted then return nil end
      result[#result + 1] = change
      wanted = wanted + 1
    end
  end
  if wanted - 1 ~= vim.api.nvim_buf_get_changedtick(b) then return nil end
  return result
end
function state.capture()
  for _, b in ipairs(vim.api.nvim_list_bufs()) do
    attach(b)
    if ordinary(b) then notify(metadata(b)) end
  end
end
local group = vim.api.nvim_create_augroup('VimCanvasSession', { clear = true })
vim.api.nvim_create_autocmd('ModeChanged', { group = group, callback = function()
  -- Snippet expansion can change Insert -> Select using queued feedkeys while
  -- plugin floats are closing. Complete the native UI frame before publishing
  -- the new mode; otherwise a partial redraw can leave the GUI on INSERT.
  vim.schedule(function()
    vim.cmd.redraw()
    vim.rpcnotify(channel, 'vimcanvas:state-changed', {})
  end)
end })
vim.api.nvim_create_autocmd({ 'BufEnter', 'BufReadPost', 'BufNewFile' }, { group = group, callback = function(args) attach(args.buf) end })
vim.api.nvim_create_autocmd({ 'BufWritePost', 'BufFilePost', 'FileType', 'BufModifiedSet' }, {
  group = group, callback = function(args)
    if args.event == 'BufFilePost' and vim.api.nvim_buf_get_name(args.buf) ~= '' then
      vim.b[args.buf].vimcanvas_recovery_path = nil
    end
    if ordinary(args.buf) then attach(args.buf); notify(metadata(args.buf)) end
  end,
})
-- checktime reloads an unmodified buffer; with local edits Neovim asks how to
-- resolve the conflict. It never silently overwrites unsaved text.
vim.api.nvim_create_autocmd({ 'FocusGained', 'BufEnter' }, { group = group, callback = function()
  vim.schedule(function() pcall(vim.cmd.checktime) end)
end })
vim.opt.mouse = 'a'
vim.g.clipboard = {
  name = 'VimCanvas system clipboard', cache_enabled = 0,
  copy = {
    ['+'] = function(lines, regtype) vim.rpcnotify(channel, 'vimcanvas:clipboard', lines, regtype) end,
    ['*'] = function(lines, regtype) vim.rpcnotify(channel, 'vimcanvas:clipboard', lines, regtype) end,
  },
  paste = {
    ['+'] = function() return vim.rpcrequest(channel, 'vimcanvas:clipboard-read') end,
    ['*'] = function() return vim.rpcrequest(channel, 'vimcanvas:clipboard-read') end,
  },
}
state.capture()
return { protocol = 1 }
