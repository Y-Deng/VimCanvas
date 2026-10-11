'use strict';

const { Buffer: NvimBuffer, Window: NvimWindow, Tabpage: NvimTabpage } = require('neovim');

// The Node client decodes MessagePack EXT handles into API objects containing
// transports, functions and cycles. Electron cannot structured-clone them.
// A single Window in win_viewport otherwise drops the entire redraw packet.
function toIpcValue(value) {
  if (value instanceof NvimBuffer || value instanceof NvimWindow || value instanceof NvimTabpage) {
    return value.id;
  }
  if (Array.isArray(value)) return value.map(toIpcValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toIpcValue(item)]));
  }
  return value;
}

module.exports = { toIpcValue };
