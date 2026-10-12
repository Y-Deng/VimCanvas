'use strict';
const assert = require('node:assert/strict');
const {
  DEFAULT_DISPLAY_SETTINGS,
  LEGACY_STORAGE_KEY,
  STORAGE_KEY,
  fontFamilyStack,
  loadDisplaySettings,
  normalizeDisplaySettings,
  saveDisplaySettings,
} = require('../src/display-settings.cjs');

const memory = new Map();
const storage = {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value),
};

assert.deepEqual(loadDisplaySettings(storage), DEFAULT_DISPLAY_SETTINGS);
memory.set(LEGACY_STORAGE_KEY, JSON.stringify({ editorFontSize: 17 }));
assert.equal(loadDisplaySettings(storage).editorFontSize, 17);
assert.equal(JSON.parse(memory.get(STORAGE_KEY)).editorFontSize, 17);
memory.clear();

const normalized = normalizeDisplaySettings({
  editorFontFamily: '  JetBrains Mono; color:red  ',
  editorFontSize: 99,
  editorLineHeight: 2,
  previewFontFamily: 'Microsoft YaHei UI',
  previewFontSize: 9,
});
assert.equal(normalized.editorFontFamily, 'JetBrains Mono color:red');
assert.equal(normalized.editorFontSize, 28);
assert.equal(normalized.editorLineHeight, 30);
assert.equal(normalized.previewFontFamily, 'Microsoft YaHei UI');
assert.equal(normalized.previewFontSize, 10);

const saved = saveDisplaySettings(storage, {
  editorFontFamily: 'Consolas', editorFontSize: 16, editorLineHeight: 22,
  previewFontFamily: 'Segoe UI', previewFontSize: 15,
});
assert.deepEqual(loadDisplaySettings(storage), saved);
assert.equal(JSON.parse(memory.get(STORAGE_KEY)).editorFontSize, 16);

memory.set(STORAGE_KEY, '{broken');
assert.deepEqual(loadDisplaySettings(storage), DEFAULT_DISPLAY_SETTINGS);
assert.doesNotThrow(() => saveDisplaySettings({ setItem() { throw new Error('read only'); } }, saved));

const stack = fontFamilyStack('Cascadia Mono";background:red', ['VimCanvas Symbols', 'monospace']);
assert.equal(stack, '"Cascadia Monobackground:red", "VimCanvas Symbols", monospace');
console.log('PASS display setting defaults, validation, safe font stacks and persistence');
