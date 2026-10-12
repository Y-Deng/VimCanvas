'use strict';
const fs = require('node:fs');
const path = require('node:path');
function commandLineTargets(argv, packaged = false, cwd = process.cwd()) {
  return argv.slice(packaged ? 1 : 2).filter(value => value !== '--' && !value.startsWith('-'))
    .map(value => resolveTarget(value, cwd).path);
}
function resolveTarget(value, cwd = process.cwd()) {
  if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f]/.test(value)) throw new Error('文件路径无效');
  // Quoting belongs to the shell. Do not delete ^ characters from real paths.
  const resolved = path.resolve(cwd, value);
  let stat;
  try { stat = fs.statSync(resolved); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const kind = stat?.isDirectory() ? 'folder' : 'file';
  if (stat && !stat.isDirectory() && !stat.isFile()) throw new Error('请选择普通文件或文件夹');
  if (!stat && !fs.statSync(path.dirname(resolved)).isDirectory()) throw new Error('文件所在目录不存在');
  return { path: resolved, kind, exists: Boolean(stat), cwd: kind === 'folder' ? resolved : path.dirname(resolved) };
}
module.exports = { commandLineTargets, resolveTarget };
