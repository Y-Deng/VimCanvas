'use strict';
const path = require('node:path');

// Leave enough room for the per-user NSIS installation root.  Runtime source
// files with very long relative names can exist in a build directory but be
// silently omitted when the installer writes them below %LOCALAPPDATA%.
const MAX_WINDOWS_RUNTIME_RELATIVE_PATH = 140;

function shouldCopyRuntimePath(sourceRoot, candidate, { plugin = false } = {}) {
  const relative = path.relative(sourceRoot, candidate);
  if (!relative) return true;
  const parts = relative.split(path.sep);
  if (parts.some(part => ['.git', '.github', 'node_modules'].includes(part))) return false;
  // Plugin test fixtures are not loaded by Neovim.  Some screenshot names are
  // long enough to cross the legacy Windows installer path boundary.
  if (plugin && ['test', 'tests'].includes(parts[0])) return false;
  return !/\.(?:log|swp|swo|zip|gz)$/i.test(candidate);
}

function validateRuntimePaths(files, platform = process.platform) {
  if (platform !== 'win32') return;
  const unsafe = files.find(file => file.path.length > MAX_WINDOWS_RUNTIME_RELATIVE_PATH);
  if (unsafe) {
    throw new Error(`Windows runtime path is too long (${unsafe.path.length} > ${MAX_WINDOWS_RUNTIME_RELATIVE_PATH}): ${unsafe.path}`);
  }
}

module.exports = { MAX_WINDOWS_RUNTIME_RELATIVE_PATH, shouldCopyRuntimePath, validateRuntimePaths };

