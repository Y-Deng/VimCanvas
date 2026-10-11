-- Run after Lazy! sync, inside the isolated portable profile.
require("lazy").load({ plugins = { "nvim-treesitter", "mason.nvim", "mason-lspconfig.nvim", "blink.cmp" } })
local plugins = require("lazy.core.config").plugins
local languages = require("lazy.core.plugin").values(plugins["nvim-treesitter"], "opts", false).ensure_installed
require("nvim-treesitter").install(languages):wait(300000)
local registry = require("mason-registry")
local done = false
registry.refresh(function()
  local package = registry.get_package("lua-language-server")
  if package:is_installed() then done = true; return end
  package:install(nil, function() done = true end)
end)
vim.wait(180000, function() return done end, 100)
print("Installed parsers: " .. table.concat(require("nvim-treesitter").get_installed(), ", "))
print("lua-language-server installed: " .. tostring(registry.get_package("lua-language-server"):is_installed()))
