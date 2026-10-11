-- These core plugins do not need Git submodule recursion on Windows.
-- Avoid invoking Git's MSYS shell during portable-profile installation.
local specs = {}
for _, name in ipairs({
  "LazyVim", "lazy.nvim", "snacks.nvim", "blink.cmp", "bufferline.nvim", "catppuccin",
  "conform.nvim", "flash.nvim", "friendly-snippets", "gitsigns.nvim", "grug-far.nvim",
  "lazydev.nvim", "lualine.nvim", "mason-lspconfig.nvim", "mason.nvim", "mini.ai",
  "mini.icons", "mini.pairs", "noice.nvim", "nui.nvim", "nvim-lint", "nvim-lspconfig",
  "nvim-treesitter", "nvim-treesitter-textobjects", "nvim-ts-autotag", "persistence.nvim",
  "plenary.nvim", "todo-comments.nvim", "tokyonight.nvim", "trouble.nvim", "ts-comments.nvim", "which-key.nvim",
}) do
  specs[#specs + 1] = { name, submodules = false }
end
if vim.fn.has("win32") == 1 then
  -- Invoke the native server directly, avoiding Windows .cmd launcher nesting.
  specs[#specs + 1] = {
    "neovim/nvim-lspconfig",
    opts = { servers = { lua_ls = { cmd = {
      vim.fn.stdpath("data") .. "/mason/packages/lua-language-server/bin/lua-language-server.exe",
    } } } },
  }
end
return specs
