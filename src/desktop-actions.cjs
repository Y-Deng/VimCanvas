'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { resolveTarget } = require('./open-target.cjs');

class DesktopActions {
  constructor({ client, window, dialog, shell, store, notify, isNative }) {
    Object.assign(this, { client, window, dialog, shell, store, notify, isNative });
  }
  rpc(method, args) {
    const nvim = this.client();
    if (!nvim) throw new Error('编辑器尚未连接，请使用“重新连接”');
    return nvim.request(method, args);
  }
  lua(code, args = []) { return this.rpc('nvim_exec_lua', [code, args]); }
  native() { if (!this.isNative()) throw new Error('这些本地文件操作暂不支持 WSL；请使用 Neovim 文件命令'); }
  async active() {
    return this.lua(`
      local b = vim.api.nvim_get_current_buf()
      if vim.bo[b].buftype ~= '' then
        for _, w in ipairs(vim.api.nvim_tabpage_list_wins(0)) do
          local candidate = vim.api.nvim_win_get_buf(w)
          if vim.bo[candidate].buftype == '' then vim.api.nvim_set_current_win(w); b = candidate; break end
        end
      end
      if vim.bo[b].buftype ~= '' then error('请先选择文件编辑区') end
      return { id = b, name = vim.api.nvim_buf_get_name(b), modified = vim.bo[b].modified,
        suggested = vim.b[b].vimcanvas_recovery_path or '' }`);
  }
  async open(values) {
    this.native();
    if (!Array.isArray(values) || values.length > 32) throw new Error('一次最多打开 32 个文件');
    for (const value of values) {
      const target = resolveTarget(value);
      await this.lua(`
        local target = ...
        vim.opt.hidden = true
        if target.kind == 'folder' then
          vim.api.nvim_set_current_dir(target.path)
          if _G.Snacks and Snacks.explorer then Snacks.explorer({ cwd = target.path })
          else vim.api.nvim_cmd({cmd='edit', args={target.path}}, {}) end
        else
          local b = vim.fn.bufadd(target.path)
          vim.fn.bufload(b)
          local win = vim.api.nvim_get_current_win()
          for _, w in ipairs(vim.api.nvim_tabpage_list_wins(0)) do
            if vim.bo[vim.api.nvim_win_get_buf(w)].buftype == '' then win = w; break end
          end
          vim.api.nvim_set_current_win(win)
          vim.api.nvim_win_set_buf(win, b)
        end`, [target]);
      this.store.recent(target.path, target.kind);
    }
    this.notify();
  }
  async chooseOpen(folder = false) {
    this.native();
    const result = await this.dialog.showOpenDialog(this.window(), {
      title: folder ? '打开项目文件夹' : '打开文件',
      properties: folder ? ['openDirectory'] : ['openFile', 'multiSelections'],
    });
    if (!result.canceled) await this.open(result.filePaths);
  }
  async newFile() {
    await this.lua(`vim.opt.hidden = true; vim.api.nvim_set_current_buf(vim.api.nvim_create_buf(true, false))`);
  }
  async saveBuffer(buffer, saveAs = false) {
    this.native();
    let destination = buffer.name;
    if (!destination || saveAs) {
      const result = await this.dialog.showSaveDialog(this.window(), {
        title: saveAs ? '另存为' : '保存文件', defaultPath: buffer.name || buffer.suggested || 'untitled.md',
      });
      if (result.canceled || !result.filePath) return false;
      destination = result.filePath;
      // Electron confirms replacement, but also check buffers to avoid replacing
      // another loaded document behind its editor.
      await this.lua(`local id, name = ...; local b = vim.fn.bufnr(name)
        if b ~= -1 and b ~= id then error('目标文件已在另一个缓冲区打开') end`, [buffer.id, destination]);
    }
    await this.lua(`
      local id, name, rename = ...
      vim.api.nvim_buf_call(id, function()
        vim.api.nvim_cmd({ cmd = rename and 'saveas' or 'write', args = rename and {name} or {}, bang = rename }, {})
      end)`, [buffer.id, destination, destination !== buffer.name]);
    this.store.recent(destination, 'file'); this.notify(); return true;
  }
  async save(saveAs = false) { return this.saveBuffer(await this.active(), saveAs); }
  async saveAll() {
    const buffers = await this.lua(`local result = {}; for _, b in ipairs(vim.api.nvim_list_bufs()) do
      if vim.api.nvim_buf_is_loaded(b) and vim.bo[b].buftype == '' and vim.bo[b].modified then
        result[#result+1] = {id=b, name=vim.api.nvim_buf_get_name(b), suggested=vim.b[b].vimcanvas_recovery_path or ''}
      end end; return result`);
    for (const buffer of buffers) if (!await this.saveBuffer(buffer)) return false;
    return true;
  }
  async rename() {
    this.native();
    const buffer = await this.active();
    if (!buffer.name || !fs.existsSync(buffer.name)) return this.saveBuffer(buffer, true);
    if (buffer.modified && !await this.saveBuffer(buffer)) return false;
    const result = await this.dialog.showSaveDialog(this.window(), { title: '重命名文件', defaultPath: buffer.name });
    if (result.canceled || !result.filePath || result.filePath === buffer.name) return false;
    if (fs.existsSync(result.filePath)) throw new Error('重命名不覆盖已有文件，请选择新的名称');
    await this.lua(`local name = ...; if vim.fn.bufnr(name) ~= -1 then error('目标文件已在编辑器打开') end`, [result.filePath]);
    // Exclusive copy works across volumes and on systems without hard-link
    // privileges; keep the original until Neovim accepts the new name.
    const before = fs.statSync(buffer.name);
    fs.copyFileSync(buffer.name, result.filePath, fs.constants.COPYFILE_EXCL);
    try {
      await this.rpc('nvim_buf_set_name', [buffer.id, result.filePath]);
      const after = fs.statSync(buffer.name);
      if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) throw new Error('原文件被其他程序修改，已取消重命名');
      fs.unlinkSync(buffer.name);
    } catch (error) {
      await this.rpc('nvim_buf_set_name', [buffer.id, buffer.name]).catch(() => {});
      fs.unlinkSync(result.filePath); throw error;
    }
    this.store.recent(result.filePath, 'file'); this.notify(); return true;
  }
  async trash() {
    this.native();
    const buffer = await this.active();
    if (!buffer.name || !fs.existsSync(buffer.name)) throw new Error('此文件尚未保存到磁盘');
    if (buffer.modified) throw new Error('请先保存当前修改，再将文件移入回收站');
    const result = await this.dialog.showMessageBox(this.window(), {
      type: 'question', title: '移入回收站', message: '将此文件移入系统回收站？', detail: buffer.name,
      buttons: ['移入回收站', '取消'], defaultId: 1, cancelId: 1, noLink: true,
    });
    if (result.response !== 0) return false;
    await this.shell.trashItem(buffer.name);
    await this.rpc('nvim_buf_delete', [buffer.id, { force: false }]);
    this.notify(); return true;
  }
  async recover() {
    const records = this.store.candidates();
    if (!records.length) return 0;
    const result = await this.dialog.showMessageBox(this.window(), {
      type: 'question', title: '恢复未保存内容', message: `找到 ${records.length} 份未保存的恢复副本`,
      detail: '恢复后以新的未保存缓冲区打开，不覆盖磁盘原文件。\n\n' + records.map(x => `${x.originalPath || '[未命名]'} · ${x.timestamp}`).join('\n'),
      buttons: ['恢复副本', '下次再说', '丢弃这些副本'], defaultId: 0, cancelId: 1, noLink: true,
    });
    if (result.response === 1) return 0;
    if (result.response === 2) {
      const confirm = await this.dialog.showMessageBox(this.window(), { type: 'warning', title: '丢弃恢复副本',
        message: '丢弃后无法通过 VimCanvas 恢复这些未保存内容。', buttons: ['取消', '确认丢弃'], defaultId: 0, cancelId: 0 });
      if (confirm.response === 1) for (const record of records) this.store.dismiss(record.id);
      return 0;
    }
    for (const record of records) {
      await this.lua(`local r = ...; local b = vim.api.nvim_create_buf(true, false)
        vim.b[b].vimcanvas_recovery_path = r.originalPath
        vim.api.nvim_set_current_buf(b)
        vim.api.nvim_buf_set_lines(b, 0, -1, true, r.lines)
        vim.bo[b].filetype = r.filetype
        if r.fileformat then vim.bo[b].fileformat = r.fileformat end
        if r.fileencoding then vim.bo[b].fileencoding = r.fileencoding end
        if type(r.endofline) == 'boolean' then vim.bo[b].endofline = r.endofline end
        if type(r.bomb) == 'boolean' then vim.bo[b].bomb = r.bomb end
        vim.bo[b].modified = true
        _G.vimcanvas_session.capture()`, [record]);
      // Flush the new buffer's snapshot before dropping the old recovery copy.
      this.store.flush();
      this.store.dismiss(record.id);
    }
    this.notify(); return records.length;
  }
}
module.exports = { DesktopActions };
