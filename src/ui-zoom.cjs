'use strict';

const MIN_ZOOM = 50;
const MAX_ZOOM = 200;
const ZOOM_STEP = 10;

function zoomAction(input, platform = process.platform) {
  if (input.alt || input.isComposing) return null;
  const modifier = (input.control && !input.meta)
    || (platform === 'darwin' && input.meta && !input.control);
  if (!modifier) return null;
  if (['+', '=', 'Add'].includes(input.key)) return 'in';
  if (['-', 'Subtract'].includes(input.key)) return 'out';
  if (input.key === '0') return 'reset';
  return null;
}

// Handle these before the page receives keyboard events: neither Neovim nor
// the hidden Insert-mode textarea should ever receive a zoom shortcut.
function installUiZoom(contents, platform = process.platform, options = {}) {
  let percent = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, options.initial || 100));
  const heldKeys = new Set();
  const publish = () => contents.send('ui:zoom', { percent });
  contents.on('did-finish-load', () => {
    contents.setZoomFactor(percent / 100);
    publish();
  });
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' && input.type !== 'keyUp') return;
    const keyId = input.code || input.key;
    const action = zoomAction(input, platform);
    if (input.type === 'keyUp') {
      // Also swallow release if Ctrl/Shift was released before the zoom key.
      if (heldKeys.delete(keyId) || action) event.preventDefault();
      return;
    }
    if (!action) return;
    event.preventDefault();
    heldKeys.add(keyId);
    const next = action === 'reset' ? 100
      : Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, percent + (action === 'in' ? ZOOM_STEP : -ZOOM_STEP)));
    if (next === percent) return;
    percent = next;
    options.onChange?.(percent);
    contents.setZoomFactor(percent / 100);
    publish();
  });
}

module.exports = { MIN_ZOOM, MAX_ZOOM, ZOOM_STEP, zoomAction, installUiZoom };
