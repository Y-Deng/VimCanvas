'use strict';
// Electron's before-input-event precedes both the renderer and menu dispatch.
// Consuming here gives one route for a native Command key, including the hidden
// IME textarea, while leaving every Neovim Control mapping untouched.
function macShortcut(input) {
  if (!input.meta || input.control || input.alt || input.isComposing) return null;
  const key = input.key?.toLowerCase();
  const plain = { n: 'new', o: 'open-file', s: 'save', c: 'copy', x: 'cut', v: 'paste', a: 'select-all', z: 'undo', q: 'quit', w: 'close' };
  const shifted = { o: 'open-folder', s: 'save-as', z: 'redo' };
  return (input.shift ? shifted : plain)[key] || null;
}
function installMacShortcuts(contents, dispatch) {
  const held = new Set();
  contents.on('before-input-event', (event, input) => {
    const id = input.code || input.key;
    const action = macShortcut(input);
    if (input.type === 'keyUp') {
      if (held.delete(id) || action) event.preventDefault();
    } else if (input.type === 'keyDown' && action) {
      event.preventDefault(); held.add(id); dispatch(action);
    }
  });
}
module.exports = { macShortcut, installMacShortcuts };
