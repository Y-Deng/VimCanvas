-- Keymaps are automatically loaded on the VeryLazy event
-- Default keymaps that are always set: https://github.com/LazyVim/LazyVim/blob/main/lua/lazyvim/config/keymaps.lua
-- Add any additional keymaps here

local map = vim.keymap.set

map("i", "kj", "<Esc>", { desc = "Exit insert mode" })

map("n", "<leader>o", "<C-o>", { desc = "Jump backward" })
map("n", "<leader>i", "<C-i>", { desc = "Jump forward" })

-- Match the source profile: Shift+V enters blockwise Visual mode.
map("n", "V", "<C-v>", { desc = "Visual block mode" })

map({ "n", "x", "o" }, "gh", "^", { desc = "Goto first non-blank character" })
map({ "n", "x", "o" }, "gl", "$", { desc = "Goto end of line" })

map("n", "gd", vim.lsp.buf.definition, { desc = "Goto definition" })
map("n", "gD", vim.lsp.buf.declaration, { desc = "Goto declaration" })
map("n", "gr", vim.lsp.buf.references, { desc = "References" })
map("n", "gi", vim.lsp.buf.implementation, { desc = "Goto implementation" })
map("n", "K", vim.lsp.buf.hover, { desc = "Hover" })

map("n", "<leader>ft", function()
  local buf = vim.api.nvim_create_buf(false, true)
  local width = math.max(1, math.floor(vim.o.columns * 0.8))
  local height = math.max(1, math.floor(vim.o.lines * 0.7))
  local row = math.max(0, math.floor((vim.o.lines - height) / 2))
  local col = math.max(0, math.floor((vim.o.columns - width) / 2))

  vim.api.nvim_open_win(buf, true, {
    relative = "editor",
    width = width,
    height = height,
    row = row,
    col = col,
    style = "minimal",
    border = "rounded",
  })
  vim.cmd("terminal")
  vim.cmd("startinsert")
end, { desc = "Open floating terminal" })

map({ "n", "v" }, "<leader>y", '"+y', { desc = "Yank to system clipboard" })
map({ "n", "v" }, "<leader>p", '"+p', { desc = "Paste from system clipboard after cursor" })
map({ "n", "v" }, "<leader>P", '"+P', { desc = "Paste from system clipboard before cursor" })
