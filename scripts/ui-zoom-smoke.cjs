'use strict';
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { zoomAction, installUiZoom } = require('../src/ui-zoom.cjs');

for (const platform of ['win32', 'linux', 'darwin']) {
  for (const key of ['+', '=', 'Add']) assert.equal(zoomAction({ control: true, key }, platform), 'in');
  for (const key of ['-', 'Subtract']) assert.equal(zoomAction({ control: true, key }, platform), 'out');
  assert.equal(zoomAction({ control: true, key: '0' }, platform), 'reset');
  for (const input of [{ key: '+' }, { key: 'j' }, { control: true, key: 'a' },
    { control: true, alt: true, key: '+' }, { control: true, isComposing: true, key: '+' },
    { control: true, meta: true, key: '+' }, { control: true, key: 'Insert', code: 'Numpad0' }]) {
    assert.equal(zoomAction(input, platform), null);
  }
  assert.equal(zoomAction({ meta: true, key: '+' }, platform), platform === 'darwin' ? 'in' : null);
}
console.log('PASS Ctrl plus/equal/minus/reset, numpad, macOS Command; preserve typing, AltGr and composition');

const contents = new EventEmitter();
const factors = [], messages = [];
contents.setZoomFactor = factor => factors.push(factor);
contents.send = (channel, payload) => messages.push({ channel, payload });
installUiZoom(contents, 'win32');
contents.emit('did-finish-load');
assert.equal(factors.at(-1), 1);
const emit = input => {
  let prevented = false;
  contents.emit('before-input-event', { preventDefault() { prevented = true; } }, input);
  return prevented;
};
const press = (key, code = key) => {
  assert(emit({ type: 'keyDown', control: true, key, code }));
  assert(emit({ type: 'keyUp', control: true, key, code }));
};
press('+', 'Equal'); assert.equal(factors.at(-1), 1.1);
press('='); assert.equal(factors.at(-1), 1.2);
press('-'); assert.equal(factors.at(-1), 1.1);
press('0'); assert.equal(factors.at(-1), 1);
for (let i = 0; i < 30; i++) press('+');
assert.equal(factors.at(-1), 2);
const atMax = factors.length; press('+'); assert.equal(factors.length, atMax);
for (let i = 0; i < 30; i++) press('-');
assert.equal(factors.at(-1), .5);
const atMin = factors.length; press('-'); assert.equal(factors.length, atMin);
press('0'); assert.equal(factors.at(-1), 1);
assert(emit({ type: 'keyDown', control: true, shift: true, key: '+', code: 'Equal', isAutoRepeat: true }));
assert.equal(factors.at(-1), 1.1);
assert(emit({ type: 'keyUp', key: '=', code: 'Equal' }), 'release after Ctrl/Shift is still consumed');
assert(!emit({ type: 'keyDown', key: '+' }), 'literal + remains available in Insert');
assert(!emit({ type: 'keyDown', control: true, key: 'a' }), 'other Neovim Ctrl bindings remain available');
contents.emit('did-finish-load'); assert.equal(factors.at(-1), 1.1);
assert.equal(messages.at(-1).channel, 'ui:zoom');
assert.deepEqual(messages.at(-1).payload, { percent: 110 });
const other = new EventEmitter(); other.send = () => {};
let otherFactor; other.setZoomFactor = factor => { otherFactor = factor; };
installUiZoom(other); other.emit('did-finish-load'); assert.equal(otherFactor, 1);
console.log('PASS per-window zoom state, reload, 10% steps, 50%-200% bounds and keyup interception');

// Exercise the actual isolated preload bridge, not a duplicate implementation.
let bridge;
const ipc = new EventEmitter();
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../preload.cjs'), 'utf8'), {
  process: { env: {} }, require: name => {
    assert.equal(name, 'electron');
    return { ipcRenderer: ipc, contextBridge: { exposeInMainWorld(name, value) { assert.equal(name, 'vimcanvas'); bridge = value; } } };
  },
});
let received;
const unsubscribe = bridge.onZoom(value => { received = value; });
ipc.emit('ui:zoom', {}, { percent: 140 });
assert.equal(received.percent, 140);
unsubscribe(); assert.equal(ipc.listenerCount('ui:zoom'), 0);
assert(Object.isFrozen(bridge));
console.log('PASS production preload forwards zoom status and removes subscriptions');
