'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// Write beside the destination, flush, then replace. A interrupted write never
// truncates the previous complete recovery record.
function atomicJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.' + crypto.randomUUID() + '.tmp';
  const fd = fs.openSync(temporary, 'wx', 0o600);
  try { fs.writeFileSync(fd, JSON.stringify(value), 'utf8'); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
  try { fs.renameSync(temporary, file); }
  catch (error) { fs.rmSync(temporary, { force: true }); throw error; }
}

class SessionStore {
  constructor(directory) {
    this.directory = directory;
    this.file = path.join(directory, 'desktop.json');
    this.recoveryDir = path.join(directory, 'recovery');
    this.session = crypto.randomUUID();
    this.settings = { recent: [], zoom: 100 };
    this.buffers = new Map();
    this.pending = new Set();
    this.timer = null;
    this.onError = () => {};
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.settings.recent = (Array.isArray(saved.recent) ? saved.recent : [])
        .filter(x => typeof x.path === 'string' && ['file', 'folder'].includes(x.kind)).slice(0, 20);
      this.settings.zoom = Math.max(50, Math.min(200, Number(saved.zoom) || 100));
    } catch (error) { if (error.code !== 'ENOENT') this.loadError = error.message; }
  }
  save() { atomicJson(this.file, this.settings); }
  recent(file, kind) {
    this.settings.recent = [{ path: file, kind }, ...this.settings.recent.filter(x => x.path !== file)].slice(0, 20);
    this.save();
  }
  record(event) {
    const id = Number(event.bufferId);
    if (!Number.isInteger(id) || id < 1) return;
    let buffer = this.buffers.get(id);
    if (event.type === 'full') {
      buffer = { ...event, lines: [...event.lines] };
      this.buffers.set(id, buffer);
    } else if (event.type === 'lines' && buffer) {
      buffer.lines = buffer.lines.slice(0, event.first).concat(event.lines, buffer.lines.slice(event.last));
      Object.assign(buffer, { changedtick: event.changedtick, modified: true });
    } else if (event.type === 'meta' && buffer) {
      Object.assign(buffer, event);
    } else return;
    this.pending.add(id);
    // A deadline, not a debounce: continuous typing must still reach disk.
    if (!this.timer) this.timer = setTimeout(() => {
      this.timer = null;
      try { this.flush(); } catch (error) { this.onError(error); }
    }, 500);
  }
  flush() {
    clearTimeout(this.timer); this.timer = null;
    for (const id of this.pending) {
      const buffer = this.buffers.get(id);
      const file = path.join(this.recoveryDir, `${this.session}-${id}.json`);
      if (buffer.modified) {
        atomicJson(file, { schema: 1, originalPath: buffer.filePath || '', filetype: buffer.filetype || '',
          lines: buffer.lines, changedtick: buffer.changedtick, fileformat: buffer.fileformat,
          fileencoding: buffer.fileencoding, endofline: buffer.endofline, bomb: buffer.bomb,
          timestamp: new Date().toISOString() });
      } else fs.rmSync(file, { force: true });
      this.pending.delete(id);
    }
  }
  candidates() {
    if (!fs.existsSync(this.recoveryDir)) return [];
    const result = [];
    for (const name of fs.readdirSync(this.recoveryDir)) {
      if (!/^[a-f0-9-]+-\d+\.json$/.test(name)) continue;
      try {
        const file = path.join(this.recoveryDir, name);
        if (fs.statSync(file).size > 64 * 1024 * 1024) continue;
        const record = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (record.schema === 1 && typeof record.originalPath === 'string' && Array.isArray(record.lines)
          && record.lines.every(x => typeof x === 'string')) result.push({ ...record, id: name });
      } catch { /* Leave corrupt records on disk for manual inspection. */ }
    }
    return result;
  }
  dismiss(id) {
    if (!/^[a-f0-9-]+-\d+\.json$/.test(id)) throw new Error('Invalid recovery record');
    fs.rmSync(path.join(this.recoveryDir, id), { force: true });
  }
  discardCurrent() {
    clearTimeout(this.timer); this.timer = null; this.pending.clear();
    for (const id of this.buffers.keys()) this.dismiss(`${this.session}-${id}.json`);
  }
  log(message) {
    try {
      fs.mkdirSync(this.directory, { recursive: true });
      const file = path.join(this.directory, 'diagnostic.log');
      if (fs.existsSync(file) && fs.statSync(file).size > 1024 * 1024) fs.renameSync(file, file + '.previous');
      fs.appendFileSync(file, `${new Date().toISOString()} ${String(message).slice(0, 8000)}\n`);
    } catch { /* Diagnostics must not mask the original failure. */ }
  }
}
module.exports = { SessionStore, atomicJson };
