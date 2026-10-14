-- The distributed editor works offline; users explicitly install extra tools.
if not vim.g.vimcanvas_release then return {} end
return {
  -- A new isolated profile must open the requested document, not a changelog
  -- floating window that captures the first keystrokes.
  { "LazyVim/LazyVim", opts = { news = { lazyvim = false, neovim = false } } },
  { "saghen/blink.cmp", opts = { fuzzy = { implementation = "lua" } } },
  { "nvim-treesitter/nvim-treesitter", opts = function(_, opts) opts.ensure_installed = {} end },
  { "mason-org/mason.nvim", opts = function(_, opts) opts.ensure_installed = {} end,
    config = function(_, opts) require("mason").setup(opts) end },
  { "mason-org/mason-lspconfig.nvim", enabled = false },
  { "neovim/nvim-lspconfig", opts = function(_, opts)
    for _, server in pairs(opts.servers or {}) do
      if type(server) == "table" then server.mason = false end
    end
  end },
}
