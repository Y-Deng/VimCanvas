-- Options are automatically loaded before lazy.nvim startup
-- Default options that are always set: https://github.com/LazyVim/LazyVim/blob/main/lua/lazyvim/config/options.lua
-- Add any additional options here

-- Imported from the user's existing LazyVim profile.
vim.opt.expandtab = true
vim.opt.tabstop = 2
vim.opt.shiftwidth = 2
vim.opt.softtabstop = 2
vim.opt.autoindent = true
vim.opt.smartindent = false
vim.opt.cindent = false

-- Keep the source profile's UTF-8 Windows clipboard bridge available when this
-- isolated configuration is run inside WSL. Native Windows must keep Neovim's
-- own clipboard provider, so this override is deliberately platform-guarded.
if vim.fn.has("wsl") == 1 and vim.fn.executable("powershell.exe") == 1 then
  local wsl_clip = vim.fn.stdpath("config") .. "/usr_tools/wsl-clip"
  if vim.fn.filereadable(wsl_clip) == 1 then
    local ps_paste = {
      "powershell.exe",
      "-NoProfile",
      "-Command",
      "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-Clipboard -Raw",
    }
    vim.g.clipboard = {
      name = "wsl-clip",
      copy = {
        ["+"] = { "bash", wsl_clip },
        ["*"] = { "bash", wsl_clip },
      },
      paste = {
        ["+"] = ps_paste,
        ["*"] = ps_paste,
      },
      cache_enabled = 0,
    }
  end
end
