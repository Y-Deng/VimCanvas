local function expect(condition, message)
  if not condition then
    error(message, 0)
  end
end

-- Headless Neovim has no UIEnter event, so LazyVim does not emit VeryLazy on
-- its own. Reproduce the event that the Electron UI receives during startup.
vim.api.nvim_exec_autocmds("User", { pattern = "VeryLazy" })

expect(vim.wait(5000, function()
  return vim.fn.maparg("kj", "i") ~= ""
end, 20), "custom keymaps did not load")

expect(vim.o.expandtab, "expandtab was not imported")
expect(vim.o.tabstop == 2, "tabstop is not 2")
expect(vim.o.shiftwidth == 2, "shiftwidth is not 2")
expect(vim.o.softtabstop == 2, "softtabstop is not 2")
expect(vim.o.autoindent, "autoindent was not enabled")
expect(not vim.o.smartindent, "smartindent was not disabled")
expect(not vim.o.cindent, "cindent was not disabled")

local expected_maps = {
  { "i", "kj", "Exit insert mode" },
  { "n", "<leader>o", "Jump backward" },
  { "n", "<leader>i", "Jump forward" },
  { "n", "V", "Visual block mode" },
  { "n", "gh", "Goto first non-blank character" },
  { "n", "gl", "Goto end of line" },
  { "n", "<leader>ft", "Open floating terminal" },
  { "n", "<leader>y", "Yank to system clipboard" },
  { "n", "<leader>p", "Paste from system clipboard after cursor" },
  { "n", "<leader>P", "Paste from system clipboard before cursor" },
}

for _, item in ipairs(expected_maps) do
  local mapping = vim.fn.maparg(item[2], item[1], false, true)
  expect(type(mapping) == "table" and mapping.desc == item[3], "missing keymap: " .. item[2])
end

local lazy_config = require("lazy.core.config")
local lazy_plugin = require("lazy.core.plugin")

local blink_spec = lazy_config.plugins["blink.cmp"]
expect(blink_spec ~= nil, "blink.cmp is not available")
local blink_opts = lazy_plugin.values(blink_spec, "opts", false)
expect(type(blink_opts.keymap["<Tab>"]) == "table", "Blink Tab customization was not merged")
expect(type(blink_opts.keymap["<S-Tab>"]) == "table", "Blink Shift-Tab customization was not merged")

local treesitter_spec = lazy_config.plugins["nvim-treesitter"]
expect(treesitter_spec ~= nil, "nvim-treesitter is not available")
local treesitter_opts = lazy_plugin.values(treesitter_spec, "opts", false)
expect(treesitter_opts.indent and treesitter_opts.indent.enable == false, "Treesitter indent is not disabled")

local lsp_spec = lazy_config.plugins["nvim-lspconfig"]
expect(lsp_spec ~= nil, "nvim-lspconfig is not available")
local lsp_opts = lazy_plugin.values(lsp_spec, "opts", false)
local clangd = lsp_opts.servers and lsp_opts.servers.clangd
if vim.fn.has("win32") == 1 then
  local system_clangd = vim.fs.joinpath(vim.env.ProgramFiles, "LLVM", "bin", "clangd.exe")
  if vim.fn.executable(system_clangd) == 1 then
    expect(clangd and clangd.cmd and clangd.cmd[1] == system_clangd, "Windows LLVM clangd was not selected")
    expect(clangd.mason == false, "system clangd must not trigger a Mason installation")

    local cpp = vim.fs.joinpath(vim.fn.getcwd(), "work", "clangd-smoke-" .. vim.uv.os_getpid() .. ".cpp")
    vim.fn.mkdir(vim.fs.dirname(cpp), "p")
    vim.fn.writefile({ "int main() { return 0; }" }, cpp)
    vim.cmd.edit(vim.fn.fnameescape(cpp))
    expect(vim.wait(10000, function()
      return #vim.lsp.get_clients({ bufnr = 0, name = "clangd" }) > 0
    end, 50), "system clangd did not attach to a C++ buffer")

    local client = vim.lsp.get_clients({ bufnr = 0, name = "clangd" })[1]
    expect(
      vim.fs.normalize(client.config.cmd[1]) == vim.fs.normalize(system_clangd),
      "attached clangd used an unexpected executable"
    )
    client:stop()
    vim.wait(5000, function()
      return #vim.lsp.get_clients({ name = "clangd" }) == 0
    end, 50)
    vim.fn.delete(cpp)
  end
end

io.stdout:write("LazyVim imported configuration smoke test passed\n")
io.stdout:flush()
