'use strict';

const STORAGE_KEY = 'vimcanvas.display-settings.v1';
const LEGACY_STORAGE_KEY = 'lazyweb.display-settings.v1';
const DEFAULT_DISPLAY_SETTINGS = Object.freeze({
  editorFontFamily: 'Cascadia Mono',
  editorFontSize: 14,
  editorLineHeight: 19,
  previewFontFamily: 'Segoe UI',
  previewFontSize: 13,
});

const LIMITS = Object.freeze({
  editorFontSize: [10, 28],
  editorLineHeight: [14, 44],
  previewFontSize: [10, 28],
});

function boundedInteger(value, [minimum, maximum], fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(minimum, Math.min(maximum, Math.round(number)));
}

function sanitizeFontFamily(value, fallback) {
  const family = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f"'`\\;,{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return family || fallback;
}

function normalizeDisplaySettings(value = {}) {
  const editorFontSize = boundedInteger(
    value.editorFontSize,
    LIMITS.editorFontSize,
    DEFAULT_DISPLAY_SETTINGS.editorFontSize,
  );
  const requestedLineHeight = boundedInteger(
    value.editorLineHeight,
    LIMITS.editorLineHeight,
    DEFAULT_DISPLAY_SETTINGS.editorLineHeight,
  );
  const previewFontSize = boundedInteger(
    value.previewFontSize,
    LIMITS.previewFontSize,
    DEFAULT_DISPLAY_SETTINGS.previewFontSize,
  );
  return {
    editorFontFamily: sanitizeFontFamily(value.editorFontFamily, DEFAULT_DISPLAY_SETTINGS.editorFontFamily),
    editorFontSize,
    editorLineHeight: Math.max(editorFontSize + 2, previewFontSize + 2, requestedLineHeight),
    previewFontFamily: sanitizeFontFamily(value.previewFontFamily, DEFAULT_DISPLAY_SETTINGS.previewFontFamily),
    previewFontSize,
  };
}

function loadDisplaySettings(storage) {
  try {
    const saved = storage?.getItem(STORAGE_KEY) ?? storage?.getItem(LEGACY_STORAGE_KEY);
    const normalized = normalizeDisplaySettings(saved ? JSON.parse(saved) : DEFAULT_DISPLAY_SETTINGS);
    if (saved && storage?.getItem(STORAGE_KEY) === null) storage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    return normalized;
  } catch {
    return { ...DEFAULT_DISPLAY_SETTINGS };
  }
}

function saveDisplaySettings(storage, settings) {
  const normalized = normalizeDisplaySettings(settings);
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // A read-only or unavailable Web Storage must not break the editor.
  }
  return normalized;
}

function fontFamilyStack(primary, fallbacks = []) {
  const generic = new Set(['monospace', 'sans-serif', 'serif', 'system-ui']);
  return [sanitizeFontFamily(primary, 'monospace'), ...fallbacks]
    .map(name => generic.has(name) ? name : `"${sanitizeFontFamily(name, 'monospace')}"`)
    .join(', ');
}

module.exports = {
  DEFAULT_DISPLAY_SETTINGS,
  LIMITS,
  LEGACY_STORAGE_KEY,
  STORAGE_KEY,
  fontFamilyStack,
  loadDisplaySettings,
  normalizeDisplaySettings,
  saveDisplaySettings,
};
