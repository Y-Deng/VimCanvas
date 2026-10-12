local function find_clangd()
  local candidates = {}

  if vim.fn.has("win32") == 1 then
    -- The official Windows LLVM installer uses clangd.exe without a version
    -- suffix and does not always add its bin directory to PATH.
    for _, root in ipairs({ vim.env.ProgramFiles, vim.env["ProgramFiles(x86)"] }) do
      if root and root ~= "" then
        candidates[#candidates + 1] = vim.fs.joinpath(root, "LLVM", "bin", "clangd.exe")
      end
    end
  end

  -- Keep the configuration portable for machines that expose clangd in PATH,
  -- including the source profile's Linux-style clangd-18 executable name.
  vim.list_extend(candidates, { "clangd", "clangd-18" })
  for _, candidate in ipairs(candidates) do
    if vim.fn.executable(candidate) == 1 then
      return candidate
    end
  end
end

return {
  {
    "neovim/nvim-lspconfig",
    opts = function(_, opts)
      local clangd = find_clangd()
      if clangd then
        opts.servers = opts.servers or {}
        opts.servers.clangd = vim.tbl_deep_extend("force", opts.servers.clangd or {}, {
          cmd = { clangd },
          mason = false,
        })
      end
    end,
  },
}
