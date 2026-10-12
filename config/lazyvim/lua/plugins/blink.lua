return {
  {
    "saghen/blink.cmp",
    opts = function(_, opts)
      opts.keymap = opts.keymap or {}

      opts.keymap["<Tab>"] = {
        function(cmp)
          if cmp.is_menu_visible() then
            return cmp.select_next()
          end

          local col = vim.fn.col(".")
          local line = vim.fn.getline(".")
          local next_char = line:sub(col, col)
          if next_char:match("[%]%)}>'\"`;]") then
            vim.api.nvim_feedkeys(vim.api.nvim_replace_termcodes("<Right>", true, false, true), "n", false)
            return true
          end
          return false
        end,
        "snippet_forward",
        "fallback",
      }

      opts.keymap["<S-Tab>"] = {
        function(cmp)
          if cmp.is_menu_visible() then
            return cmp.select_prev()
          end
          return false
        end,
        "snippet_backward",
        "fallback",
      }
    end,
  },
}
